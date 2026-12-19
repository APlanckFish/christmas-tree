import { useEffect, useRef, useState } from "react";
import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { fetchWithProgress, formatMB, supportsWasmSimd } from "~/services/preload";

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
  const [engineReady, setEngineReady] = useState(false);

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
          // 下载占 0 -> 0.85，模型初始化占 0.85 -> 1
          report(
            ratio * 0.85,
            `下载 AI 手势引擎 (${formatMB(loaded)} / ${formatMB(total)})`,
            false,
          );
        };

        report(0.02, "准备加载 AI 手势识别引擎…", false);

        // 并行下载 WASM（预热浏览器缓存）与手势模型（直接内存传入）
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
        report(0.88, "正在初始化手势视觉引擎…", false);

        const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
        if (!mounted) return;

        report(0.94, "正在编译手势识别模型…", false);

        const createLandmarker = (delegate: "GPU" | "CPU") =>
          HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              // 传入副本，防止 GPU 失败后 buffer 被转移/消耗导致 CPU 回退失败
              modelAssetBuffer: new Uint8Array(modelBuffer),
              delegate,
            },
            runningMode: "VIDEO",
            numHands: 1,
          });

        try {
          landmarker = await createLandmarker("GPU");
        } catch (gpuError) {
          console.warn(
            "[MediaPipe] GPU delegate failed, falling back to CPU:",
            gpuError,
          );
          landmarker = await createLandmarker("CPU");
        }

        if (!mounted) {
          landmarker.close();
          return;
        }

        handLandmarkerRef.current = landmarker;
        setEngineReady(true);
        console.log("✅ MediaPipe Hand Landmarker preloaded & ready");
        report(1, "AI 手势识别已就绪", true);
      } catch (error) {
        console.error("Failed to initialize MediaPipe:", error);
        if (!mounted) return;
        // 即使极端浏览器不支持 WASM，也不阻塞主页面展示
        setEngineReady(true);
        report(1, "手势引擎已降级跳过", true);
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
      if (landmarker && landmarker !== handLandmarkerRef.current) {
        try {
          landmarker.close();
        } catch {}
      }
    };
  }, []);

  // 2. 摄像头就绪且引擎就绪后，立即启动手势检测循环（切换摄像头无需重建引擎）
  useEffect(() => {
    if (!enabled || !engineReady || !videoElement || !handLandmarkerRef.current) {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = undefined;
      }
      return;
    }

    let cancelled = false;
    let needsRotation = false;
    let rotationCanvas: HTMLCanvasElement | null = null;
    let rotationCtx: CanvasRenderingContext2D | null = null;
    lastVideoTimeRef.current = -1;

    const processGestures = (result: HandLandmarkerResult) => {
      if (result.landmarks && result.landmarks.length > 0) {
        const lm = result.landmarks[0];

        const x = (lm[9].x - 0.5) * 2;
        const y = (lm[9].y - 0.5) * 2;

        const thumb = lm[4];
        const index = lm[8];
        const wrist = lm[0];

        const pinchDist = Math.hypot(thumb.x - index.x, thumb.y - index.y);
        const tips = [lm[8], lm[12], lm[16], lm[20]];
        let avgDist = 0;
        tips.forEach((t) => {
          avgDist += Math.hypot(t.x - wrist.x, t.y - wrist.y);
        });
        avgDist /= 4;

        let mode: GestureMode;
        if (pinchDist < 0.05) {
          mode = "FOCUS";
        } else if (avgDist < 0.25) {
          mode = "TREE";
        } else {
          mode = "SCATTER";
        }

        setHandState({ detected: true, x, y, mode });
      } else {
        setHandState((prev) => ({
          ...prev,
          detected: false,
          mode: "TREE",
        }));
      }
    };

    const detectHands = () => {
      if (cancelled || !handLandmarkerRef.current) return;

      const isVideoReady =
        videoElement.readyState >= 2 &&
        videoElement.videoWidth > 0 &&
        videoElement.videoHeight > 0 &&
        !videoElement.paused;

      if (!isVideoReady) {
        animationFrameRef.current = requestAnimationFrame(detectHands);
        return;
      }

      const isPortrait = videoElement.videoHeight > videoElement.videoWidth;
      if (isPortrait) {
        if (
          !rotationCanvas ||
          rotationCanvas.width !== videoElement.videoHeight ||
          rotationCanvas.height !== videoElement.videoWidth
        ) {
          rotationCanvas = document.createElement("canvas");
          rotationCtx = rotationCanvas.getContext("2d");
          if (!rotationCtx) return;
          rotationCanvas.width = videoElement.videoHeight;
          rotationCanvas.height = videoElement.videoWidth;
        }
        needsRotation = true;
      } else {
        needsRotation = false;
      }

      if (videoElement.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = videoElement.currentTime;

        try {
          let videoToProcess: HTMLVideoElement | HTMLCanvasElement = videoElement;

          if (needsRotation && rotationCanvas && rotationCtx) {
            rotationCtx.clearRect(
              0,
              0,
              rotationCanvas.width,
              rotationCanvas.height,
            );
            rotationCtx.save();
            rotationCtx.translate(
              rotationCanvas.width / 2,
              rotationCanvas.height / 2,
            );
            rotationCtx.rotate(Math.PI / 2);
            rotationCtx.drawImage(
              videoElement,
              -videoElement.videoWidth / 2,
              -videoElement.videoHeight / 2,
              videoElement.videoWidth,
              videoElement.videoHeight,
            );
            rotationCtx.restore();
            videoToProcess = rotationCanvas;
          }

          const result = handLandmarkerRef.current.detectForVideo(
            videoToProcess,
            performance.now(),
          );
          processGestures(result);
        } catch (error) {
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
  }, [videoElement, enabled, engineReady]);

  return handState;
}
