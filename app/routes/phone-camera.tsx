import type { LinksFunction, MetaFunction } from "react-router";
import { useState, useRef, useEffect } from "react";
import { useSearchParams } from "react-router";
import { sendCamera } from "~/services/cameraLink";
import phoneStyles from "./phone-camera.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: phoneStyles },
];

export const meta: MetaFunction = () => {
  return [
    { title: "手机摄像头 · 圣诞树" },
    { name: "viewport", content: "width=device-width, initial-scale=1" },
  ];
};

export default function PhoneCamera() {
  const [searchParams] = useSearchParams();
  const roomId = searchParams.get("room");

  const [status, setStatus] = useState("正在初始化…");
  const [error, setError] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>("new");
  const [iceConnectionState, setIceConnectionState] = useState<RTCIceConnectionState>("new");

  const videoRef = useRef<HTMLVideoElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const stopSending = useRef<(() => void) | null>(null);
  const active = useRef(0);
  const [relaying, setRelaying] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);


  useEffect(() => {
    if (!roomId) {
      setError("缺少房间号，请重新扫描电脑上的二维码。");
      return;
    }

    initializeCamera();

    return () => {
      cleanup();
    };
  }, [roomId]);

  async function initializeCamera() {
    cleanup();
    const attempt = active.current;
    setError("");
    setRelaying(false);
    setIsStreaming(false);
    setConnectionState("new");
    setIceConnectionState("new");
    try {
      setStatus("正在请求摄像头权限…");

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      if (attempt !== active.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }

      setStatus("摄像头已就绪，正在连接电脑…");
      await setupConnection();
    } catch (err: any) {
      if (attempt !== active.current) return;
      console.error("Camera error:", err);
      let errorMsg = "无法启动摄像头，请检查浏览器权限后重试。";

      if (err.name === "NotAllowedError") {
        errorMsg = "摄像头权限已被拒绝，请在浏览器设置中允许访问摄像头。";
      } else if (err.name === "NotFoundError") {
        errorMsg = "未检测到摄像头。";
      } else if (err.name === "NotReadableError") {
        errorMsg = "摄像头可能被其他应用占用，请关闭相关应用后重试。";
      }

      setError(errorMsg);
    }
  }

  async function setupConnection() {
    // WebSocket 协议：根据页面协议选择（HTTPS 页面必须使用 WSS）
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    
    // 使用 hostname，如果是 localhost 则尝试使用当前 host
    let host = window.location.hostname;
    
    // 如果 hostname 是 localhost 或 127.0.0.1，尝试从 URL 参数获取服务器 IP
    const urlParams = new URLSearchParams(window.location.search);
    const serverIP = urlParams.get('server');
    if (serverIP) {
      host = serverIP;
      console.log('[Phone Camera] Using server IP from URL:', host);
    }
    
    // 端口配置：从环境变量读取，开发者配置
    const isDev = import.meta.env.DEV;
    const isProduction = !isDev && window.location.protocol === "https:";
    
    // 如果是生产环境（HTTPS），通过 Nginx 反向代理，不需要端口号
    // 如果是开发环境或 HTTP，需要端口号
    const wsPort = isProduction 
      ? "" 
      : (import.meta.env.VITE_WS_PORT || (isDev ? "8081" : (window.location.port || "8080")));
    
    // 生产环境：wss://domain.com/ws
    // 开发环境：ws://ip:port/ws
    const wsUrl = wsPort 
      ? `${protocol}://${host}:${wsPort}/ws?room=${roomId}`
      : `${protocol}://${host}/ws?room=${roomId}`;
    console.log('[Phone Camera] Connecting to WebSocket:', wsUrl);
    console.log('[Phone Camera] Hostname:', host, 'Port:', wsPort || 'none (via Nginx)', 'Protocol:', protocol);
    console.log('[Phone Camera] Production mode:', isProduction);
    
    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      function failure(reason: string) {
        if (wsRef.current !== ws) return;
        cleanup();
        setError(reason);
        setRelaying(false);
        setIsStreaming(false);
        setConnectionState("failed");
      }
      ws.onopen = () => {
        if (wsRef.current !== ws || !streamRef.current || !videoRef.current) return;
        setStatus("已连接服务器，正在建立视频连接…");
        const token = new URLSearchParams(window.location.hash.slice(1)).get("key") ?? "";
        stopSending.current = sendCamera(ws, streamRef.current, videoRef.current, token, {
          state(state, ice) {
            setConnectionState(state);
            setIceConnectionState(ice);
            if (ice === "failed") setStatus("正在尝试加密视频中继…");
          },
          live(relay) {
            setError("");
            setRelaying(relay);
            setConnectionState("connected");
            setIsStreaming(true);
            setStatus(relay ? "✅ 已通过加密中继传输视频" : "✅ 已连接电脑，正在传输画面…");
          },
          failure,
        });
      };
      ws.onerror = () => failure("无法连接服务器，请检查网络后重试。");
      ws.onclose = () => failure("连接已断开，请重试。");
    } catch (error) {
      cleanup();
      setError("无法建立连接，请重新扫码。");
    }
  }

  function cleanup() {
    active.current++;
    stopSending.current?.();
    stopSending.current = null;
    const ws = wsRef.current;
    wsRef.current = null;
    ws?.close();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function stopStreaming() {
    cleanup();
    setRelaying(false);
    setConnectionState("closed");
    setIceConnectionState("closed");
    setStatus("已停止传输画面");
    setIsStreaming(false);

    const attempt = active.current;
    setTimeout(() => {
      if (attempt === active.current && confirm("要重新传输摄像头画面吗？")) {
        initializeCamera();
      }
    }, 1000);
  }

  return (
    <div className="phone-camera-container">
      <h2>🎄 圣诞树摄像头 🎄</h2>

      {/* 连接状态信息 */}
      <div className="connection-info">
        <div className="info-item">
          <span className="info-label">房间号</span>
          <span className="info-value">{roomId || "暂无"}</span>
        </div>
        <div className="info-item">
          <span className="info-label">连接状态</span>
          <span className={`info-value status-${connectionState}`}>
            {connectionState === "new" && "等待连接"}
            {connectionState === "connecting" && "🔄 连接中"}
            {connectionState === "connected" && "✅ 已连接"}
            {connectionState === "disconnected" && "❌ 已断开"}
            {connectionState === "failed" && "❌ 连接失败"}
            {connectionState === "closed" && "🔒 已关闭"}
          </span>
        </div>
        <div className="info-item">
          <span className="info-label">直连状态</span>
          <span className={`info-value status-${relaying ? "connected" : iceConnectionState}`}>
            {iceConnectionState === "new" && "等待连接"}
            {iceConnectionState === "checking" && "🔍 检查中"}
            {iceConnectionState === "connected" && "✅ 已连接"}
            {iceConnectionState === "completed" && "✅ 完成"}
            {iceConnectionState === "failed" && (relaying ? "已切换中继" : "直连失败")}
            {iceConnectionState === "disconnected" && "❌ 断开"}
            {iceConnectionState === "closed" && "🔒 关闭"}
          </span>
        </div>
      </div>

      {/* 视频小窗 */}
      <div className="video-wrapper">
        <video ref={videoRef} autoPlay playsInline muted />
        <div className="video-overlay">
          <div className="room-badge">房间号：{roomId}</div>
          <div className={`connection-indicator ${isStreaming ? 'connected' : ''}`}>
            {isStreaming ? '📡' : '⏳'}
          </div>
        </div>
      </div>

      {/* 状态消息 */}
      {error ? (
        <div className="error-box">{error}</div>
      ) : (
        <div className="status-box">{status}</div>
      )}

      {/* 控制按钮 */}
      <div className="controls">
        {isStreaming && (
          <button onClick={stopStreaming} className="control-btn">
            停止传输
          </button>
        )}
        {error && (
          <button onClick={initializeCamera} className="control-btn retry">
            🔄 重试
          </button>
        )}
      </div>
    </div>
  );
}
