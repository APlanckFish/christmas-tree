import type { LinksFunction, MetaFunction } from "react-router";
import { useState, useRef, useEffect, useCallback } from "react";
import { receiveCamera } from "~/services/cameraLink";
import { cameraToken } from "~/services/cameraRelay";
import { fetchWithProgress, formatMB } from "~/services/preload";
import QRCode from "qrcode";
import ChristmasTree from "~/components/ChristmasTree";
import LoadingScreen from "~/components/LoadingScreen";
import { useMediaPipe, type MediaPipeLoadStatus } from "~/hooks/useMediaPipe";
import treeStyles from "~/components/ChristmasTree.css?url";
import homeStyles from "./home.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: treeStyles },
  { rel: "stylesheet", href: homeStyles },
];

export const meta: MetaFunction = () => {
  return [
    { title: "Merry Christmas 🎄" },
    { name: "description", content: "Interactive 3D Christmas Tree with Gesture Control" },
  ];
};

export default function Home() {
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [serverIP, setServerIP] = useState("");
  const [showIPInput, setShowIPInput] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [detectedIP, setDetectedIP] = useState<string>("");
  const [showQRModal, setShowQRModal] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const detachLocalListenersRef = useRef<(() => void) | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const stopReceiving = useRef<(() => void) | null>(null);
  const [pairingKey, setPairingKey] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [hasLocalCamera, setHasLocalCamera] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [isRemoteCamera, setIsRemoteCamera] = useState(false);
  const isRemoteCameraRef = useRef(false); // 用于在闭包中访问最新状态
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const [videoReady, setVideoReady] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgmRef = useRef<HTMLAudioElement>(null);

  // 全资源预加载状态（全部就绪后再揭幕展示页面）
  const [sceneReady, setSceneReady] = useState(false);
  const [bgmProgress, setBgmProgress] = useState(0);
  const [bgmReady, setBgmReady] = useState(false);
  const [bgmDetail, setBgmDetail] = useState("等待缓冲背景音乐…");
  const [bgmUrl, setBgmUrl] = useState<string>("");
  const [mediaPipeStatus, setMediaPipeStatus] = useState<MediaPipeLoadStatus>({
    progress: 0,
    ready: false,
    detail: "准备加载 AI 手势识别引擎…",
  });
  const [loaderFadingOut, setLoaderFadingOut] = useState(false);
  const [loaderMounted, setLoaderMounted] = useState(true);

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

  const handleMediaPipeLoad = useCallback((status: MediaPipeLoadStatus) => {
    setMediaPipeStatus(status);
  }, []);

  const allResourcesReady = sceneReady && bgmReady && mediaPipeStatus.ready;
  const totalProgress = allResourcesReady
    ? 100
    : Math.min(
        99,
        (sceneReady ? 20 : 6) +
          bgmProgress * 20 +
          mediaPipeStatus.progress * 60,
      );

  const loadingStatusText = allResourcesReady
    ? "全部资源已就绪，即将点亮圣诞树 ✨"
    : !sceneReady
      ? "正在构建 3D 圣诞树与针叶光影…"
      : !mediaPipeStatus.ready
        ? mediaPipeStatus.detail
        : bgmDetail;

  const handState = useMediaPipe(
    isRemoteCamera ? remoteVideoRef.current : localVideoRef.current,
    videoReady, // 视频准备好时启用 MediaPipe（引擎已在加载页预先初始化完毕）
    handleMediaPipeLoad,
  );

  // 自动检测服务器地址（优先使用当前访问的域名）
  useEffect(() => {
    async function detectServerAddress() {
      try {
        // 优先使用当前访问的域名（生产环境）
        const currentHost = window.location.hostname;
        const isLocalhost = currentHost === 'localhost' || currentHost === '127.0.0.1';
        
        // 如果是 localhost，才尝试检测局域网 IP（开发环境）
        if (isLocalhost) {
          // 使用 RTCPeerConnection 获取本地 IP
          const pc = new RTCPeerConnection({
            iceServers: [
              { urls: ["stun:stun.chat.bilibili.com:3478", "stun:stun.l.google.com:19302"] },
            ],
          });
          
          pc.createDataChannel("");
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          
          const localIP = await new Promise<string>((resolve) => {
            pc.onicecandidate = (event) => {
              if (event.candidate) {
                const candidate = event.candidate.candidate;
                const ipMatch = candidate.match(/(\d{1,3}\.){3}\d{1,3}/);
                if (ipMatch && !ipMatch[0].startsWith("127.")) {
                  resolve(ipMatch[0]);
                  pc.close();
                }
              }
            };
            
            // 超时后使用 hostname
            setTimeout(() => {
              resolve(currentHost);
              pc.close();
            }, 2000);
          });
          
          console.log('[IP Detection] Detected local IP:', localIP);
          setDetectedIP(localIP);
        } else {
          // 生产环境：使用当前域名
          console.log('[IP Detection] Using current domain:', currentHost);
          setDetectedIP(currentHost);
        }
        
        // 仅在非生产 HTTPS 域名环境下加载本地缓存的手动服务器 IP，避免旧局域网 IP 覆盖线上域名导致 WSS 证书校验失败
        const isProdHttpsDomain =
          !import.meta.env.DEV &&
          window.location.protocol === "https:" &&
          !isLocalhost &&
          !/^(\d{1,3}\.){3}\d{1,3}$/.test(currentHost);
        const savedIP = localStorage.getItem('christmas-tree-server-ip');
        if (savedIP && !isProdHttpsDomain) {
          setServerIP(savedIP);
        }
      } catch (error) {
        console.error('[IP Detection] Failed:', error);
        setDetectedIP(window.location.hostname);
      }
    }
    
    // 区分手机端与桌面端：手机直接调用自身摄像头，不走扫码配对流程
    const mobile =
      /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger/i.test(
        navigator.userAgent,
      ) ||
      (window.matchMedia("(pointer: coarse)").matches &&
        window.innerWidth <= 900);
    setIsMobile(mobile);

    detectServerAddress();

    // 预加载背景音乐（流式进度 + Blob URL，避免播放时二次拉取）
    let cancelled = false;
    let objectUrl: string | null = null;
    fetchWithProgress(
      "/bgm.mp3",
      ({ loaded, total, ratio }) => {
        if (cancelled) return;
        setBgmProgress(ratio);
        setBgmDetail(
          total > 0
            ? `缓冲圣诞背景音乐 (${formatMB(loaded)} / ${formatMB(total)})`
            : "缓冲圣诞背景音乐…",
        );
      },
      { cache: "force-cache" },
    )
      .then((bytes) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(
          new Blob([bytes], { type: "audio/mpeg" }),
        );
        setBgmUrl(objectUrl);
        setBgmProgress(1);
        setBgmDetail("圣诞音乐已就绪");
        setBgmReady(true);
      })
      .catch((err) => {
        console.warn("[BGM] Preload fallback:", err);
        if (cancelled) return;
        setBgmUrl("/bgm.mp3");
        setBgmProgress(1);
        setBgmDetail("圣诞音乐已就绪");
        setBgmReady(true);
      });

    // 键盘快捷键 - H 键隐藏/显示 UI
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h') {
        setUiHidden(hidden => !hidden);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      detachLocalListenersRef.current?.();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      closeConnection();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // 全部资源就绪后再平滑揭幕页面，并启动摄像头与背景音乐
  useEffect(() => {
    if (!allResourcesReady) return;
    startLocalCamera();

    const fadeTimer = window.setTimeout(() => {
      setLoaderFadingOut(true);
    }, 320);
    const unmountTimer = window.setTimeout(() => {
      setLoaderMounted(false);
    }, 1020);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(unmountTimer);
    };
  }, [allResourcesReady]);

  // 音频缓冲完毕后尝试播放（若被浏览器自动播放策略拦截，则在首次点击时无缝起播）
  useEffect(() => {
    if (!allResourcesReady || !bgmUrl || !bgmRef.current) return;
    const audio = bgmRef.current;
    audio.volume = 0.3;
    let playOnClick: (() => void) | null = null;
    audio.play().catch(() => {
      playOnClick = () => {
        audio.play().catch(() => {});
      };
      document.addEventListener("click", playOnClick, { once: true });
    });
    return () => {
      if (playOnClick) document.removeEventListener("click", playOnClick);
    };
  }, [allResourcesReady, bgmUrl]);

  // 生成二维码
  useEffect(() => {
    if (showQRModal && qrCanvasRef.current) {
      // 使用用户输入的 IP，或检测到的 IP，或 hostname
      let ip = serverIP.trim() || detectedIP || window.location.hostname;
      
      // 如果IP是localhost或127.0.0.1，且没有检测到IP，提示用户
      if ((ip === 'localhost' || ip === '127.0.0.1') && !detectedIP) {
        console.warn('[QRCode] Using localhost, phone may not be able to access. Please configure server IP.');
      }
      
      // 端口配置：从环境变量读取，开发者配置
      const isDev = import.meta.env.DEV;
      const isProduction = !isDev && window.location.protocol === "https:";
      
      // 如果是生产环境（HTTPS），通过 Nginx 反向代理，不需要端口号
      // 如果是开发环境或 HTTP，需要端口号
      const httpPort = isProduction 
        ? "" 
        : (window.location.port || import.meta.env.VITE_HTTP_PORT || "8080");
      const protocol = window.location.protocol === "https:" ? "https" : "http";
      
      // 构建完整的URL
      // 同时传递服务器IP给手机端，用于WebSocket连接
      let qrUrl: string;
      if (httpPort) {
        qrUrl = `${protocol}://${ip}:${httpPort}/phone-camera?room=${roomId}&server=${ip}`;
      } else {
        qrUrl = `${protocol}://${ip}/phone-camera?room=${roomId}&server=${ip}`;
      }
      
      qrUrl += "#key=" + pairingKey;
      console.log('[QRCode] IP:', ip, 'Port:', httpPort, 'Protocol:', protocol);
      QRCode.toCanvas(qrCanvasRef.current, qrUrl, { 
        width: 200,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF'
        }
      })
        .then(() => {
          console.log('[QRCode] QR code generated successfully');
        })
        .catch((error) => {
          console.error('[QRCode] Failed to generate QR code:', error);
        });
    }
  }, [showQRModal, serverIP, detectedIP, roomId, pairingKey]);

  async function startLocalCamera(targetFacing: "user" | "environment" = facingMode) {
    if (!navigator.mediaDevices?.getUserMedia) {
      setHasLocalCamera(false);
      return;
    }

    try {
      console.log('[Camera] Starting local camera...', targetFacing);
      detachLocalListenersRef.current?.();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: { ideal: targetFacing },
          },
        });
      } catch {
        // 部分桌面摄像头不支持 facingMode 约束，自动退回默认视频采集
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }

      localStreamRef.current = stream;
      const video = localVideoRef.current;
      if (!video) return;

      const checkLocalReady = () => {
        if (video.srcObject !== stream) return;
        if (video.readyState >= 2 && video.videoWidth > 0) {
          setHasLocalCamera(true);
          if (!isRemoteCameraRef.current) {
            setVideoReady(true);
          }
          detachLocalListenersRef.current?.();
        }
      };

      const events = ["loadedmetadata", "loadeddata", "canplay", "playing"] as const;
      for (const evt of events) video.addEventListener(evt, checkLocalReady);
      const poll = window.setInterval(checkLocalReady, 150);
      detachLocalListenersRef.current = () => {
        for (const evt of events) video.removeEventListener(evt, checkLocalReady);
        clearInterval(poll);
        detachLocalListenersRef.current = null;
      };

      video.srcObject = stream;
      video
        .play()
        .then(checkLocalReady)
        .catch((err) => {
          console.warn('[Camera] Local video autoplay blocked:', err);
          const resumeOnTap = () => {
            video.play().then(checkLocalReady).catch(() => {});
          };
          document.addEventListener('pointerdown', resumeOnTap, { once: true });
          checkLocalReady();
        });
    } catch (error) {
      console.warn("[Camera] Local camera unavailable:", error);
      setHasLocalCamera(false);
      if (!isRemoteCameraRef.current) {
        setVideoReady(false);
      }
    }
  }

  function toggleMobileFacing() {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    startLocalCamera(next);
  }

  function closeConnection() {
    stopReceiving.current?.();
    stopReceiving.current = null;
    const ws = wsRef.current;
    wsRef.current = null;
    ws?.close();
  }

  function cameraAvailable(remote: boolean) {
    setIsConnected(remote);
    setIsConnecting(false);
    setConnectionStatus(remote ? "connected" : "disconnected");
    if (remote) setShowQRModal(false);
    isRemoteCameraRef.current = remote;
    setIsRemoteCamera(remote);
    const video = remote ? remoteVideoRef.current : localVideoRef.current;
    setVideoReady(!!video && video.readyState >= 2 && video.videoWidth > 0);
  }

  function connectPhoneCamera() {
    closeConnection();
    cameraAvailable(false);
    const token = cameraToken();
    setPairingKey(token);
    const room = cameraToken().slice(0, 24);
    setRoomId(room);
    // 保存 IP 到 localStorage
    if (serverIP.trim()) {
      localStorage.setItem('christmas-tree-server-ip', serverIP.trim());
    }
    
    setShowQRModal(true);
    setIsConnecting(true);
    setConnectionStatus("connecting");

    const ip = serverIP.trim() || detectedIP || window.location.hostname;
    
    // WebSocket 协议：根据页面协议选择（HTTPS 页面必须使用 WSS）
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    
    // 端口配置：从环境变量读取，开发者配置
    const isDev = import.meta.env.DEV;
    const isProduction = !isDev && window.location.protocol === "https:";
    
    // 如果是生产环境（HTTPS），通过 Nginx 反向代理，不需要端口号
    // 如果是开发环境或 HTTP，需要端口号
    let wsPort = "";
    let httpPort = "";
    
    if (isProduction) {
      // 生产环境：通过 Nginx，不包含端口
      wsPort = "";
      httpPort = "";
    } else {
      // 开发环境：需要端口
      wsPort = import.meta.env.VITE_WS_PORT || (isDev ? "8081" : (window.location.port || "8080"));
      httpPort = window.location.port || import.meta.env.VITE_HTTP_PORT || "8080";
    }

    console.log('[Connection] Using IP:', ip);
    console.log('[Connection] WebSocket port:', wsPort || 'none (via Nginx)');
    console.log('[Connection] HTTP port:', httpPort || 'none (via Nginx)');
    console.log('[Connection] Protocol:', protocol);
    console.log('[Connection] Production mode:', isProduction);

    try {
      // 连接 WebSocket
      // 生产环境：wss://domain.com/ws
      // 开发环境：ws://ip:port/ws
      const wsUrl = wsPort 
        ? `${protocol}://${ip}:${wsPort}/ws?room=${room}`
        : `${protocol}://${ip}/ws?room=${room}`;
      console.log('[Connection] Connecting to WebSocket:', wsUrl);
      
      // 创建 WebSocket 连接
      // 注意：对于自签名证书，浏览器可能会阻止连接
      // 如果使用自签名证书，需要在浏览器中先访问 https://[IP]:8081 并信任证书
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      
      console.log('[Connection] WebSocket created, readyState:', ws.readyState);

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        console.log("✅ WebSocket connected");
        setConnectionStatus("signaling");
      };

      stopReceiving.current = receiveCamera(ws, token, remoteVideoRef.current!,
        () => cameraAvailable(true), () => cameraAvailable(false));
      ws.onerror = () => {
        if (wsRef.current === ws) setConnectionStatus("error");
      };
      ws.onclose = event => {
        if (wsRef.current !== ws) return;
        closeConnection();
        cameraAvailable(false);
        if (!event.wasClean) setConnectionStatus("error");
      };
    } catch (error) {
      closeConnection();
      console.error("Connection error:", error);
      setIsConnecting(false);
      setConnectionStatus("error");
    }
  }

  function switchCamera() {
    const newIsRemote = !isRemoteCamera;
    console.log('[Camera] Switching camera:', newIsRemote ? 'remote' : 'local');
    
    setVideoReady(false); // 切换时重置状态
    setIsRemoteCamera(newIsRemote);
    isRemoteCameraRef.current = newIsRemote; // 同步更新 ref
    
    // 等待切换完成后重新启用 MediaPipe
    setTimeout(() => {
      const video = newIsRemote ? remoteVideoRef.current : localVideoRef.current;
      console.log('[Camera] Checking video after switch:', {
        isRemote: newIsRemote,
        videoExists: !!video,
        readyState: video?.readyState,
        videoWidth: video?.videoWidth,
        videoHeight: video?.videoHeight
      });
      
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        setVideoReady(true);
        console.log('[Camera] Switched camera, MediaPipe enabled');
      } else {
        console.warn('[Camera] Video not ready after switch, waiting...');
        // 如果视频还没准备好，再等待一下
        setTimeout(() => {
          const checkVideo = newIsRemote ? remoteVideoRef.current : localVideoRef.current;
          if (checkVideo && checkVideo.readyState >= 2 && checkVideo.videoWidth > 0) {
            setVideoReady(true);
            console.log('[Camera] Video ready after retry, MediaPipe enabled');
          }
        }, 500);
      }
    }, 200);
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const imageUrl = event.target?.result as string;
        // 通知 ChristmasTree 组件添加照片
        window.dispatchEvent(new CustomEvent('add-photo', { detail: { imageUrl } }));
      };
      reader.readAsDataURL(file);
    });
    
    // 重置 input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  return (
    <div className="app-container">
      <ChristmasTree 
        mode={handState.mode} 
        handPosition={{ x: handState.x, y: handState.y }}
        handDetected={handState.detected}
        onReady={handleSceneReady}
      />

      {loaderMounted && (
        <LoadingScreen
          progress={totalProgress}
          statusText={loadingStatusText}
          fadingOut={loaderFadingOut}
          steps={[
            { key: "scene", label: "3D 圣诞树", ready: sceneReady },
            { key: "bgm", label: "圣诞音乐", ready: bgmReady },
            { key: "ai", label: "AI 手势引擎", ready: mediaPipeStatus.ready },
          ]}
        />
      )}

      {/* Background Music */}
      <audio ref={bgmRef} src={bgmUrl || undefined} loop />

      {/* Title Overlay */}
      <div className={`ui-layer ${uiHidden || !allResourcesReady ? 'ui-hidden' : ''}`}>
        <h1 className="title">Merry Christmas 小秋秋</h1>
        <div className="gesture-hint">
          {handState.detected ? (
            <span className="gesture-mode">
              {handState.mode === 'TREE' && '🎄 Tree Mode'}
              {handState.mode === 'SCATTER' && '✨ Scatter Mode'}
              {handState.mode === 'FOCUS' && '🔍 Focus Mode'}
            </span>
          ) : (
            <span className="gesture-waiting">Show your hand to control</span>
          )}
        </div>
        
        {/* Upload Button */}
        <div className="upload-wrapper">
          <label className="upload-btn">
            Add Memories
            <input 
              ref={fileInputRef}
              type="file" 
              multiple 
              accept="image/*" 
              onChange={handleImageUpload}
              style={{ display: 'none' }}
            />
          </label>
          <div className="hint-text">Press 'H' to Hide Controls</div>
        </div>
      </div>

      {/* Camera Button - Bottom Floating */}
      <div className={`camera-button-container ${uiHidden || !allResourcesReady ? 'ui-hidden' : ''}`}>
        {isMobile ? (
          hasLocalCamera ? (
            <button className="toggle-control-btn mobile-facing-btn" onClick={toggleMobileFacing}>
              🔄 切换{facingMode === "user" ? "后置" : "前置"}摄像头
            </button>
          ) : (
            <button className="camera-btn-main" onClick={() => startLocalCamera(facingMode)}>
              <span className="camera-icon">📷</span>
              开启手势摄像头
            </button>
          )
        ) : (
          <>
            <button className="camera-btn-main" onClick={connectPhoneCamera}>
              <span className="camera-icon">📱</span>
              {isConnected ? '重新连接手机摄像头' : '连接手机摄像头'}
            </button>
            {isConnected && hasLocalCamera && (
              <div style={{ marginTop: '10px', textAlign: 'center' }}>
                <button
                  onClick={switchCamera}
                  className="toggle-control-btn"
                >
                  切换控制: <span>{isRemoteCamera ? '手机摄像头' : '电脑摄像头'}</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>

          {!isMobile && showQRModal && (
            <div className="qr-modal" onClick={(e) => {
              if (e.target === e.currentTarget) setShowQRModal(false);
            }}>
              <div className="qr-content">
                <h3>Connect Phone Camera</h3>
                
                <div className="connection-status">
                  <div className="status-text">
                    {connectionStatus === "connecting" && "🔄 Waiting for connection..."}
                    {connectionStatus === "signaling" && "📡 Connecting to phone..."}
                    {connectionStatus === "connected" && "✅ Phone connected! 📱"}
                    {connectionStatus === "error" && "❌ Connection failed"}
                  </div>
                  <div className="room-display">{roomId}</div>
                </div>
                
                <div className="ip-config">
                  <label className="ip-label">Server IP Configuration</label>
                  <input
                    type="text"
                    value={serverIP}
                    onChange={(e) => setServerIP(e.target.value)}
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        connectPhoneCamera();
                      }
                    }}
                    className="ip-input"
                    placeholder={detectedIP || "192.168.1.100"}
                  />
                  <div className="ip-hint">Enter your server's IP address. Leave empty to use current host.</div>
                  
                  <button className="update-btn" onClick={connectPhoneCamera}>
                    Update QR Code
                  </button>
                </div>
                
                <div className="qr-code">
                  <canvas ref={qrCanvasRef}></canvas>
                </div>
                <p className="connection-url">
                  <strong>Room Code:</strong> {roomId}<br />
                  <small>
                    Server: {(() => {
                      const ip = serverIP.trim() || detectedIP || window.location.hostname;
                      const httpPort = window.location.port || import.meta.env.VITE_HTTP_PORT || (window.location.protocol === 'https:' ? '443' : '8080');
                      return httpPort && httpPort !== '443' && httpPort !== '80' 
                        ? `${ip}:${httpPort}` 
                        : ip;
                    })()}
                  </small>
                </p>
                <button className="update-btn" onClick={connectPhoneCamera}>
                  🔄 Refresh QR
                </button>
                <button className="close-btn" onClick={() => setShowQRModal(false)}>
                  Close
                </button>
              </div>
            </div>
          )}

      {/* Camera Video Container - 仅在当前激活的摄像头实际可用时展示预览小窗 */}
      <div className={`remote-video-container ${allResourcesReady && (isRemoteCamera ? isConnected : hasLocalCamera) ? 'active' : ''}`}>
        {/* 两路视频各自保留 srcObject；用 opacity 切换而非 display:none，防止浏览器暂停未显示 WebRTC 流的首帧解码 */}
        <video
          ref={localVideoRef}
          style={{
            opacity: isRemoteCamera ? 0 : 1,
            pointerEvents: isRemoteCamera ? 'none' : 'auto',
          }}
          autoPlay
          playsInline
          muted
        />
        <video
          ref={remoteVideoRef}
          style={{
            opacity: isRemoteCamera ? 1 : 0,
            pointerEvents: isRemoteCamera ? 'auto' : 'none',
          }}
          autoPlay
          playsInline
          muted
        />
      </div>
    </div>
  );
}
