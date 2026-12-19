import { receiveFrames, sendFrames } from "./cameraRelay";

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    {
      urls: [
        "stun:stun.chat.bilibili.com:3478",
        "stun:stun.cloudflare.com:3478",
        "stun:stun.l.google.com:19302",
      ],
    },
  ];
  const turnUrl = import.meta.env.VITE_TURN_URL?.trim();
  if (turnUrl) {
    const turn: RTCIceServer = { urls: turnUrl.split(",").map((u: string) => u.trim()).filter(Boolean) };
    if (import.meta.env.VITE_TURN_USERNAME) turn.username = import.meta.env.VITE_TURN_USERNAME;
    if (import.meta.env.VITE_TURN_CREDENTIAL) turn.credential = import.meta.env.VITE_TURN_CREDENTIAL;
    servers.push(turn);
  }
  return servers;
}

const config: RTCConfiguration = {
  iceServers: buildIceServers(),
};

function signal(ws: WebSocket, type: string, payload = {}) {
  if (ws.readyState === WebSocket.OPEN)
    ws.send(JSON.stringify({ ...payload, type }));
}

// Serialize the asynchronous SDP and candidate operations in wire order.
function listen(
  ws: WebSocket,
  handle: (data: any) => Promise<void>,
  error: (err: Error) => void,
) {
  ws.binaryType = "arraybuffer";
  let queue = Promise.resolve();
  ws.onmessage = ({ data }) => {
    queue = queue
      .then(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        await handle(typeof data === "string" ? JSON.parse(data) : data);
      })
      .catch(error);
  };
}

function peer(ws: WebSocket) {
  const pc = new RTCPeerConnection(config);
  const pending: RTCIceCandidateInit[] = [];
  let announced = false;
  const outgoing: RTCIceCandidate[] = [];
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate) return;
    if (!announced) outgoing.push(candidate);
    else signal(ws, "ice-candidate", { candidate });
  };
  return {
    pc,
    async announce(description: RTCSessionDescriptionInit) {
      await pc.setLocalDescription(description);
      if (pc.signalingState === "closed") return;
      signal(ws, description.type, { sdp: description.sdp });
      announced = true;
      for (const candidate of outgoing.splice(0))
        signal(ws, "ice-candidate", { candidate });
    },
    async describe(description: RTCSessionDescriptionInit) {
      await pc.setRemoteDescription(description);
      for (const candidate of pending.splice(0))
        await pc.addIceCandidate(candidate);
    },
    async candidate(candidate: RTCIceCandidateInit) {
      if (!pc.remoteDescription) pending.push(candidate);
      else await pc.addIceCandidate(candidate);
    },
    close() {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
    },
  };
}

export function receiveCamera(
  ws: WebSocket,
  token: string,
  video: HTMLVideoElement,
  connected: () => void,
  disconnected: () => void,
) {
  let direct: ReturnType<typeof peer> | undefined;
  let relay: ReturnType<typeof receiveFrames> | undefined;
  let closed = false;
  let playing = false;

  let detachVideoListeners: (() => void) | undefined;

  function display(stream: MediaStream, mode: "direct" | "relay") {
    if (closed) return;
    detachVideoListeners?.();

    const checkLive = () => {
      if (closed || video.srcObject !== stream || playing) return;
      if (video.videoWidth > 0 && video.readyState >= 2) {
        playing = true;
        connected();
        signal(ws, "video-live", { mode });
        detachVideoListeners?.();
      }
    };

    const events = ["playing", "loadedmetadata", "loadeddata", "canplay", "resize"] as const;
    for (const evt of events) video.addEventListener(evt, checkLive);
    const poll = window.setInterval(checkLive, 150);
    detachVideoListeners = () => {
      for (const evt of events) video.removeEventListener(evt, checkLive);
      clearInterval(poll);
      detachVideoListeners = undefined;
    };

    video.srcObject = stream;
    video
      .play()
      .then(checkLive)
      .catch(() => {
        if (!closed && !relay) signal(ws, "relay-request");
      });
  }
  function reset() {
    detachVideoListeners?.();
    direct?.close();
    direct = undefined;
    relay?.close();
    relay = undefined;
    video.srcObject = null;
    if (playing && !closed) disconnected();
    playing = false;
  }
  listen(
    ws,
    async (data) => {
      if (closed) return;
      if (data instanceof ArrayBuffer) {
        if (!relay) {
          relay = receiveFrames(token, (stream) => {
            direct?.close();
            direct = undefined;
            display(stream, "relay");
          });
        }
        await relay.draw(data);
        signal(ws, "frame-ack");
      } else if (data.type === "peer-left") {
        reset();
      } else if (data.type === "phone-ready") {
        reset();
        signal(ws, "desktop-ready");
      } else if (data.type === "offer") {
        reset();
        const link = (direct = peer(ws));
        const pc = link.pc;
        pc.ontrack = (event) => {
          // A track is announced during SDP negotiation, even if ICE later
          // fails. Only video.onplaying confirms that the phone is visible.
          display(event.streams[0] ?? new MediaStream([event.track]), "direct");
        };
        const checkFailed = () => {
          if (
            pc.iceConnectionState === "failed" ||
            pc.connectionState === "failed"
          ) {
            signal(ws, "relay-request");
          }
        };
        pc.oniceconnectionstatechange = checkFailed;
        pc.onconnectionstatechange = checkFailed;
        await link.describe(data);
        await link.announce(await pc.createAnswer());
      } else if (data.type === "ice-candidate" && direct) {
        await direct.candidate(data.candidate);
      }
    },
    (err) => {
      if (closed) return;
      console.warn("Camera negotiation:", err.name);
      if (!relay) signal(ws, "relay-request");
    },
  );
  return () => {
    closed = true;
    ws.onmessage = null;
    reset();
  };
}

interface SenderEvents {
  state: (state: RTCPeerConnectionState, ice: RTCIceConnectionState) => void;
  live: (relay: boolean) => void;
  failure: (reason: string) => void;
}

export function sendCamera(
  ws: WebSocket,
  stream: MediaStream,
  video: HTMLVideoElement,
  token: string,
  events: SenderEvents,
) {
  let direct: ReturnType<typeof peer> | undefined;
  let relay: ReturnType<typeof sendFrames> | undefined;
  let deadline: number;
  let closed = false;
  let started = false;

  function stop() {
    closed = true;
    clearTimeout(deadline);
    direct?.close();
    relay?.stop();
    ws.onmessage = null;
  }
  function fallback() {
    if (closed || relay || ws.readyState !== WebSocket.OPEN) return;
    clearTimeout(deadline);
    direct?.close();
    direct = undefined;
    events.state("connecting", "failed");
    relay = sendFrames(ws, video, token, events.failure);
  }
  async function offer() {
    if (started || closed) return;
    started = true;
    clearTimeout(deadline);
    deadline = window.setTimeout(fallback, 6000);
    const link = (direct = peer(ws));
    const pc = link.pc;
    const change = () => {
      events.state(pc.connectionState, pc.iceConnectionState);
      if (pc.connectionState === "failed" || pc.iceConnectionState === "failed")
        fallback();
      else if (
        pc.connectionState === "disconnected" ||
        pc.iceConnectionState === "disconnected"
      ) {
        clearTimeout(deadline);
        deadline = window.setTimeout(fallback, 3000);
      }
    };
    pc.onconnectionstatechange = change;
    pc.oniceconnectionstatechange = change;
    for (const track of stream.getVideoTracks()) pc.addTrack(track, stream);
    await link.announce(await pc.createOffer());
  }
  listen(
    ws,
    async (data) => {
      if (closed) return;
      if (data.type === "peer-left") {
        stop();
        events.failure("电脑已断开，请重新扫码");
      } else if (data.type === "desktop-ready") {
        await offer();
      } else if (
        data.type === "answer" &&
        direct?.pc.signalingState === "have-local-offer"
      ) {
        await direct.describe(data);
      } else if (data.type === "ice-candidate" && direct) {
        await direct.candidate(data.candidate);
      } else if (
        data.type === "video-live" &&
        (data.mode === "relay") === !!relay
      ) {
        clearTimeout(deadline);
        events.live(!!relay);
      } else if (data.type === "relay-request") {
        fallback();
      } else if (data.type === "frame-ack") {
        relay?.acknowledge();
      }
    },
    (err) => {
      console.warn("Camera negotiation:", err.name);
      fallback();
    },
  );
  signal(ws, "phone-ready");
  // Older desktop pages do not acknowledge phone-ready.
  deadline = window.setTimeout(() => offer().catch(fallback), 1500);
  return stop;
}
