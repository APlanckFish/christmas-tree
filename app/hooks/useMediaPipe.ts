import { useEffect, useRef, useState } from "react";
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { fetchWithProgress, supportsWasmSimd } from "~/services/preload";

export type GestureMode = "TREE" | "SCATTER" | "FOCUS";

export interface HandState {
  detected: boolean;
  x: number;
  y: number;
  mode: GestureMode;
}

export interface MediaPipeLoadStatus {
  progress: number; // 0..1
  ready: boolean;
  detail: string;
}

// 切模式需要连续稳定确认的时长（ms），防止单帧误检造成树体剧烈抖动
const MODE_CONFIRM_MS = 180;
// 丢手容忍时长（ms），防止快速挥手模糊导致瞬间切回默认态
const LOST_HAND_GRACE_MS = 400;
// 手掌坐标指数平滑系数
const POS_SMOOTH_ALPHA = 0.25;

// 四根手指的 [指尖, PIP 关节, MCP 指根] 关键点索引
const FINGERS: ReadonlyArray<readonly [number, number, number]> = [
  [8, 6, 5],   // 食指
  [12, 10, 9], // 中指
  [16, 14, 13],// 无名指
  [20, 18, 17],// 小指
];

function dist2D(
  a: { x: number; y: number },
  b: { x: number; y: number },
  aspect: number,
): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * 基于手掌尺度和画面宽高比归一化的手势分类，并带迟滞区间（Schmitt Trigger）：
 * - 不受手离摄像头远近、画面 16:9 / 竖屏比例影响
 * - 握拳时大拇指贴近食指不会误判为 FOCUS
 * - 在 TREE / SCATTER / FOCUS 边界留出明显回差，避免临界抖动
 */
function classifyGesture(
  lm: Array<{ x: number; y: number }>,
  aspect: number,
  currentMode: GestureMode,
): GestureMode {
  const wrist = lm[0];
  const indexMcp = lm[5];
  const middleMcp = lm[9];
  const pinkyMcp = lm[17];

  // 手掌基准尺度：取手腕到中指根与掌宽的较大值，避免手掌侧倾时尺度塌缩
  const palmLength = dist2D(wrist, middleMcp, aspect);
  const palmWidth = dist2D(indexMcp, pinkyMcp, aspect);
  const palmScale = Math.max(palmLength, palmWidth * 1.15, 0.04);

  // 逐指计算：1) 指尖到手腕的归一化距离；2) 指尖是否伸出到 PIP 关节之外
  let avgTipRatio = 0;
  let extendedCount = 0;
  let curledCount = 0;
  let otherThreeExtended = 0;

  FINGERS.forEach(([tipIdx, pipIdx], i) => {
    const tipDist = dist2D(lm[tipIdx], wrist, aspect);
    const pipDist = dist2D(lm[pipIdx], wrist, aspect);
    const tipRatio = tipDist / palmScale;
    avgTipRatio += tipRatio;

    const isExtended = tipDist > pipDist * 1.18 && tipRatio > 1.38;
    const isCurled = tipDist < pipDist * 1.08 || tipRatio < 1.15;

    if (isExtended) {
      extendedCount++;
      if (i > 0) otherThreeExtended++;
    }
    if (isCurled) {
      curledCount++;
    }
  });
  avgTipRatio /= FINGERS.length;

  // 捏合距离（拇指尖 vs 食指尖），按手掌尺度归一化
  const pinchRatio = dist2D(lm[4], lm[8], aspect) / palmScale;

  // 握拳判定（优先级最高，彻底杜绝握拳时因拇指贴近食指误触 FOCUS 或临界抖成 SCATTER）
  if (curledCount >= 3 && avgTipRatio < (currentMode === "TREE" ? 1.35 : 1.22)) {
    return "TREE";
  }

  // FOCUS（捏合）判定：必须大拇指与食指捏合，且其余三指不能全部握紧（至少 1 根舒展或整体未握拳）
  const enterFocus = pinchRatio < 0.36 && (otherThreeExtended >= 1 || avgTipRatio > 1.28);
  const stayFocus = pinchRatio < 0.5 && (otherThreeExtended >= 1 || avgTipRatio > 1.2);
  if (currentMode === "FOCUS" ? stayFocus : enterFocus) {
    return "FOCUS";
  }

  // TREE <-> SCATTER 迟滞区间
  if (currentMode === "SCATTER") {
    // 已经张开时，必须明显收拢才切回 TREE
    if (avgTipRatio < 1.26 && extendedCount <= 1) return "TREE";
    return "SCATTER";
  }

  // 当前是 TREE 或刚从 FOCUS 退出：必须明显张开（至少 3 根手指伸展且伸展比足够高）才切 SCATTER
  if (extendedCount >= 3 && avgTipRatio > 1.52) {
    return "SCATTER";
  }

  return "TREE";
}

export function useMediaPipe(
  videoElement: HTMLVideoElement | null,
  enabled: boolean = true,
  onLoadStatus?: (status: MediaPipeLoadStatus) => void,
) {
  const [handState, setHandState] = useState<HandState>({
    detected: false,
    x: 0,
    y: 0,
    mode: "TREE",
  });
  const [engine, setEngine] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState<"idle" | "starting" | "live" | "error">("idle");

  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const animationFrameRef = useRef<number>();
  const onLoadStatusRef = useRef(onLoadStatus);

  useEffect(() => {
    onLoadStatusRef.current = onLoadStatus;
  }, [onLoadStatus]);

  // 1. 页面挂载后立即预加载并初始化 MediaPipe 引擎（不等待摄像头授权）
  useEffect(() => {
    let mounted = true;
    let landmarker: HandLandmarker | null = null;

    const report = (progress: number, detail: string, ready = false) => {
      if (!mounted) return;
      onLoadStatusRef.current?.({
        progress: Math.max(0, Math.min(1, progress)),
        ready,
        detail,
      });
    };

    const initializeEngine = async () => {
      try {
        const wasmFile = supportsWasmSimd()
          ? "/mediapipe/wasm/vision_wasm_internal.wasm"
          : "/mediapipe/wasm/vision_wasm_nosimd_internal.wasm";
        const modelFile = "/mediapipe/hand_landmarker.task";

        let wasmLoaded = 0;
        let wasmTotal = 9.5 * 1024 * 1024;
        let modelLoaded = 0;
        let modelTotal = 7.8 * 1024 * 1024;

        const updateDownloadProgress = () => {
          const total = wasmTotal + modelTotal;
          const loaded = wasmLoaded + modelLoaded;
          const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
          report(
            ratio * 0.85,
            "正在加载手势识别",
            false,
          );
        };

        report(0.02, "正在准备手势识别…", false);

        const [, modelBuffer] = await Promise.all([
          fetchWithProgress(
            wasmFile,
            ({ loaded, total }) => {
              wasmLoaded = loaded;
              if (total > 0) wasmTotal = total;
              updateDownloadProgress();
            },
            { cache: "force-cache" },
          ).catch(() => new Uint8Array(0)),
          fetchWithProgress(
            modelFile,
            ({ loaded, total }) => {
              modelLoaded = loaded;
              if (total > 0) modelTotal = total;
              updateDownloadProgress();
            },
            { cache: "force-cache" },
          ),
        ]);

        if (!mounted) return;
        report(0.88, "正在初始化手势识别", false);

        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        if (!mounted) return;

        report(0.94, "正在准备手势模型", false);

        const isMobileUa =
          /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|XWEB/i.test(
            navigator.userAgent,
          );

        const createLandmarker = async (delegate: "GPU" | "CPU") => {
          const detector = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetBuffer: new Uint8Array(modelBuffer),
              delegate,
            },
            runningMode: "VIDEO",
            numHands: 1,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });

          // Pay the first inference cost before revealing the tree, even without a local camera.
          const sample = document.createElement("canvas");
          sample.width = 640;
          sample.height = 480;
          try {
            if (mounted) detector.detectForVideo(sample, 0);
            return detector;
          } catch (error) {
            detector.close();
            throw error;
          }
        };

        if (isMobileUa) {
          // 移动端 Three.js 已占用 WebGL2，直接使用 WASM SIMD CPU delegate 避免 WebView/GPU 冲突
          landmarker = await createLandmarker("CPU");
        } else {
          try {
            landmarker = await createLandmarker("GPU");
          } catch (gpuError) {
            console.warn(
              "[MediaPipe] GPU delegate failed, falling back to CPU:",
              gpuError,
            );
            landmarker = await createLandmarker("CPU");
          }
        }

        if (!mounted) {
          landmarker.close();
          return;
        }

        handLandmarkerRef.current = landmarker;
        setEngine("ready");
        console.log("✅ MediaPipe Hand Landmarker preloaded & ready");
        report(1, "手势识别已就绪", true);
      } catch (error) {
        console.error("Failed to initialize MediaPipe:", error);
        if (!mounted) return;
        setEngine("error");
        report(1, "手势识别暂时不可用", true);
      }
    };

    initializeEngine();

    return () => {
      mounted = false;
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      handLandmarkerRef.current?.close();
      handLandmarkerRef.current = null;
    };
  }, []);

  // 2. 摄像头就绪且引擎就绪后，立即启动手势检测循环（带时间防抖与平滑）
  useEffect(() => {
    setHandState({ detected: false, x: 0, y: 0, mode: "TREE" });
    setStatus(enabled ? "starting" : "idle");
    if (!enabled || engine !== "ready" || !videoElement || !handLandmarkerRef.current) {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = undefined;
      }
      return;
    }

    let cancelled = false;
    let live = false;
    lastVideoTimeRef.current = -1;
    let lastInferAt = 0;
    let lastTimestampMs = 0;
    const MIN_INFER_INTERVAL_MS = 50; // ~20 FPS，兼顾流畅度与手机发热

    // 稳定的内部状态机（避免每帧直写 React state 造成抖动）
    let committedMode: GestureMode = "TREE";
    let candidateMode: GestureMode = "TREE";
    let candidateSince = 0;
    let lastHandSeenAt = 0;
    let smoothX = 0;
    let smoothY = 0;
    let lastCommittedDetected = false;
    let lastSentX = 0;
    let lastSentY = 0;

    const processGestures = (
      result: HandLandmarkerResult,
      aspect: number,
      now: number,
    ) => {
      if (result.landmarks && result.landmarks.length > 0) {
        const lm = result.landmarks[0];
        lastHandSeenAt = now;

        const rawX = (lm[9].x - 0.5) * 2;
        const rawY = (lm[9].y - 0.5) * 2;
        if (!lastCommittedDetected) {
          smoothX = rawX;
          smoothY = rawY;
        } else {
          smoothX += (rawX - smoothX) * POS_SMOOTH_ALPHA;
          smoothY += (rawY - smoothY) * POS_SMOOTH_ALPHA;
        }

        const rawMode = classifyGesture(lm, aspect, committedMode);
        if (rawMode !== candidateMode) {
          candidateMode = rawMode;
          candidateSince = now;
        } else if (
          rawMode !== committedMode &&
          now - candidateSince >= MODE_CONFIRM_MS
        ) {
          committedMode = rawMode;
        }

        const modeChanged =
          !lastCommittedDetected ||
          Math.abs(smoothX - lastSentX) > 0.015 ||
          Math.abs(smoothY - lastSentY) > 0.015;

        if (modeChanged || rawMode === committedMode) {
          lastCommittedDetected = true;
          lastSentX = smoothX;
          lastSentY = smoothY;
          setHandState((prev) => {
            if (
              prev.detected &&
              prev.mode === committedMode &&
              Math.abs(prev.x - smoothX) < 0.01 &&
              Math.abs(prev.y - smoothY) < 0.01
            ) {
              return prev;
            }
            return {
              detected: true,
              x: smoothX,
              y: smoothY,
              mode: committedMode,
            };
          });
        }
      } else if (lastCommittedDetected && now - lastHandSeenAt > LOST_HAND_GRACE_MS) {
        lastCommittedDetected = false;
        committedMode = "TREE";
        candidateMode = "TREE";
        candidateSince = now;
        setHandState((prev) =>
          !prev.detected && prev.mode === "TREE"
            ? prev
            : { ...prev, detected: false, mode: "TREE" },
        );
      }
    };

    const detectHands = () => {
      if (cancelled || !handLandmarkerRef.current) return;

      const isVideoReady =
        videoElement.readyState >= 2 &&
        videoElement.videoWidth > 0 &&
        videoElement.videoHeight > 0;

      if (!isVideoReady) {
        animationFrameRef.current = requestAnimationFrame(detectHands);
        return;
      }

      if (videoElement.paused) {
        videoElement.play().catch(() => {});
      }

      const now = performance.now();
      const timeAdvanced = videoElement.currentTime !== lastVideoTimeRef.current;
      // 部分移动端 WebView 对实时 MediaStream 不会递增 currentTime，因此按时间节流保底驱动推理
      if (now - lastInferAt >= MIN_INFER_INTERVAL_MS && (timeAdvanced || now - lastInferAt >= 66)) {
        lastVideoTimeRef.current = videoElement.currentTime;
        lastInferAt = now;
        const ts = Math.max(lastTimestampMs + 1, Math.round(now));
        lastTimestampMs = ts;
        const aspect = videoElement.videoWidth / videoElement.videoHeight;

        try {
          const result = handLandmarkerRef.current.detectForVideo(
            videoElement,
            ts,
          );
          if (!live) setStatus("live");
          live = true;
          processGestures(result, aspect, now);
        } catch (error) {
          if (live) {
            lastCommittedDetected = false;
            candidateMode = committedMode = "TREE";
            setHandState({ detected: false, x: 0, y: 0, mode: "TREE" });
          }
          live = false;
          setStatus("error");
          console.warn("[MediaPipe] Detection error:", error);
        }
      }

      animationFrameRef.current = requestAnimationFrame(detectHands);
    };

    detectHands();

    return () => {
      cancelled = true;
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = undefined;
      }
    };
  }, [videoElement, enabled, engine]);

  return { ...handState, status: engine === "error" ? "error" : status };
}
