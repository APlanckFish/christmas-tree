import { attachCameraRooms } from "./cameraRooms";
/**
 * Standalone WebSocket Server for Development
 * 独立的 WebSocket 服务器（用于开发环境）
 */

import { WebSocketServer } from "ws";
import * as http from "http";
import * as https from "https";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

// ES 模块中获取 __dirname 的替代方法
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 从环境变量读取端口，默认使用 8081（避免网络策略限制）
const WS_PORT = parseInt(process.env.WS_PORT || "8081", 10);

// HTTPS 配置（使用与 Vite 相同的证书，支持 WSS）
// WebRTC 需要 HTTPS，所以 WebSocket 服务器也应该支持 WSS
const keyPath = path.resolve(__dirname, './localhost-key.pem');
const certPath = path.resolve(__dirname, './localhost.pem');

let server: http.Server | https.Server;

if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
  // 使用 HTTPS 支持 WSS（与 Vite 使用相同的证书）
  const httpsOptions = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(certPath),
  };
  server = https.createServer(httpsOptions, (req, res) => {
    res.writeHead(200);
    res.end("WebSocket Server (WSS)");
  });
  console.log('✅ WebSocket server using WSS (HTTPS)');
} else {
  // 回退到 HTTP (WS) - 不推荐，WebRTC 需要 HTTPS
  server = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("WebSocket Server (WS)");
  });
  console.warn('⚠️  HTTPS certificates not found. WebSocket server using WS (HTTP).');
  console.warn('⚠️  WebRTC requires HTTPS. Please run ./generate-cert.sh to generate certificates.');
}

// 创建 WebSocket 服务器
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 128 * 1024 });
attachCameraRooms(wss);

// 服务器错误处理
server.on('error', (error: any) => {
  console.error("❌ Server error:", error);
  if (error.code === 'EADDRINUSE') {
    console.error(`❌ Port ${WS_PORT} is already in use`);
  }
});

wss.on('error', (error) => {
  console.error("❌ WebSocket Server error:", error);
});

// 启动服务器
server.listen(WS_PORT, '0.0.0.0', () => {
  const protocol = fs.existsSync(keyPath) && fs.existsSync(certPath) ? 'wss' : 'ws';
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   🔌 WebSocket Server Running                            ║
║                                                           ║
║   Port:       ${WS_PORT.toString().padEnd(48)}║
║   Endpoint:   ${protocol}://0.0.0.0:${WS_PORT}${" ".repeat(28 - protocol.length)}║
║   Status:     Accepting connections from all interfaces  ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
});
