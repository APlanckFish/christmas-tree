// Fallback for networks where ICE cannot establish a media path. The QR
// fragment is shared by the two browsers and is never sent in HTTP/WS URLs.
export function cameraToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function frameKey(token: string, usage: "encrypt" | "decrypt") {
  if (!crypto.subtle || !/^[0-9a-f]{64}$/.test(token)) {
    throw new Error("请用系统浏览器重新扫描电脑上的最新二维码");
  }
  const bytes = Uint8Array.from(token.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [usage]);
}

export function sendFrames(
  ws: WebSocket,
  video: HTMLVideoElement,
  token: string,
  failure: (reason: string) => void,
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  let stopped = false;
  let timer: number;
  let sent = 0;
  let acknowledged = 0;
  let lastReply = performance.now();

  async function start() {
    const key = await frameKey(token, "encrypt");
    async function capture() {
      if (stopped || ws.readyState !== WebSocket.OPEN) return;
      if (performance.now() - lastReply > 12000) {
        failure("电脑未收到中继画面，请刷新电脑页面后重新扫码");
        return;
      }
      // Keep the queue short on cellular links. Encode only the latest frame.
      if (
        video.readyState >= 2 &&
        video.videoWidth &&
        ws.bufferedAmount < 48000 &&
        sent - acknowledged < 3
      ) {
        const scale = Math.min(
          1,
          480 / Math.max(video.videoWidth, video.videoHeight),
        );
        const w = Math.round(video.videoWidth * scale);
        const h = Math.round(video.videoHeight * scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        ctx.drawImage(video, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.62),
        );
        if (blob && blob.size < 120000) {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            key,
            await blob.arrayBuffer(),
          );
          if (stopped || ws.readyState !== WebSocket.OPEN) return;
          ws.send(new Blob([iv, encrypted]));
          sent++;
        }
      }
      timer = window.setTimeout(() => capture().catch(report), 85);
    }
    await capture();
  }
  function report(error: Error) {
    if (stopped) return;
    console.warn("[Camera] Relay failed:", error);
    failure("视频中继失败，请用系统浏览器重新扫描电脑上的二维码。");
  }
  start().catch(report);
  return {
    acknowledge() {
      if (acknowledged < sent) acknowledged++;
      lastReply = performance.now();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

export function receiveFrames(
  token: string,
  firstFrame: (stream: MediaStream) => void,
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const key = frameKey(token, "decrypt");
  let stream: MediaStream | undefined;
  let closed = false;
  return {
    async draw(packet: ArrayBuffer) {
      if (closed || packet.byteLength < 29 || packet.byteLength > 128 * 1024)
        return;
      const iv = new Uint8Array(packet, 0, 12);
      const jpeg = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        await key,
        new Uint8Array(packet, 12),
      );
      const frame = await createImageBitmap(
        new Blob([jpeg], { type: "image/jpeg" }),
      );
      try {
        if (closed) return;
        if (canvas.width !== frame.width || canvas.height !== frame.height) {
          canvas.width = frame.width;
          canvas.height = frame.height;
        }
        ctx.drawImage(frame, 0, 0);
        if (!stream) {
          stream = canvas.captureStream(15);
          firstFrame(stream);
        }
      } finally {
        frame.close();
      }
    },
    close() {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    },
  };
}
