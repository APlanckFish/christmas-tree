import { WebSocket, type WebSocketServer } from "ws";

// Each QR session has one desktop and one phone. Signalling uses text,
// encrypted camera frames stay binary and are never logged or stored.
export function attachCameraRooms(wss: WebSocketServer) {
  const rooms = new Map<string, Set<WebSocket>>();
  wss.on("connection", (ws, request) => {
    const id = new URL(request.url || "/", "http://localhost").searchParams.get(
      "room",
    );
    if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
      ws.close(1008, "Invalid room");
      return;
    }
    const clients = rooms.get(id) ?? new Set<WebSocket>();
    for (const client of clients) {
      if (client.readyState !== WebSocket.OPEN) clients.delete(client);
    }
    if (clients.size >= 2) {
      ws.close(1008, "Room already paired");
      return;
    }
    rooms.set(id, clients);
    clients.add(ws);
    ws.send(JSON.stringify({ type: "welcome", roomId: id }));
    if (clients.size === 2) console.log("Camera pair joined");
    ws.on("message", (message, binary) => {
      for (const peer of clients) {
        if (peer === ws || peer.readyState !== WebSocket.OPEN) continue;
        if (peer.bufferedAmount > 512 * 1024) {
          // Don't queue a delayed video stream for a stalled peer.
          peer.close(1013, "Connection too slow");
          continue;
        }
        peer.send(message, { binary });
      }
    });
    ws.on("close", () => {
      if (!clients.delete(ws)) return;
      if (!clients.size) rooms.delete(id);
      else {
        for (const peer of clients) {
          if (peer.readyState === WebSocket.OPEN)
            peer.send('{"type":"peer-left"}');
        }
      }
    });
    ws.on("error", (err) => console.warn("Camera socket:", err.name));
  });
}
