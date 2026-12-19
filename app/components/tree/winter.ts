import * as THREE from "three";
import { random, tau } from "./layout";

// Paint the distant landscape once, outside the animation loop. The middle
// of the clearing stays registered to the trunk as the viewport changes.
export function winter() {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 3200),
    h = (canvas.height = 1440);
  const ctx = canvas.getContext("2d")!;

  function haze(x: number, y: number, rx: number, ry: number, color: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, color);
    fade.addColorStop(1, color.slice(0, 7) + "00");
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#060e20");
  sky.addColorStop(0.41, "#0b223c");
  sky.addColorStop(0.74, "#42647a");
  sky.addColorStop(1, "#081326");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  haze(1600, 810, 1220, 830, "#398192b0");
  haze(1600, 420, 650, 530, "#28537875");
  // Distant ribbons of colour behind the ridge.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let x = 0; x < w; x += 2) {
    const y = 482 + 144 * Math.sin(x * 0.0043) + 72 * Math.cos(x * 0.007);
    const rise = 240 + 65 * Math.cos(x * 0.032) + 35 * Math.sin(x * 0.11);
    const glow = ctx.createLinearGradient(x, y - rise, x, y + 92);
    glow.addColorStop(0, "#2265ce00");
    glow.addColorStop(0.72, "#3896df15");
    glow.addColorStop(0.8, "#30dfc31e");
    glow.addColorStop(1, "#36e7be00");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y - rise, 2, rise + 92);
  }
  ctx.restore();
  for (let i = 0; i < 2350; i++) {
    const x = random() * w,
      y = random() * 1070,
      size = 0.3 + random() ** 6 * 1.8;
    ctx.fillStyle = i % 4 ? "#b3e3ff97" : "#fce0a4a1";
    ctx.beginPath();
    ctx.arc(x, y, size, 0, tau);
    ctx.fill();
    if (size > 1.72) haze(x, y, 10, 10, "#81cfff69");
  }

  function pine(
    x: number,
    y: number,
    height: number,
    color: string,
    frost: string,
  ) {
    const width = height * (0.11 + random() * 0.11);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - height);
    ctx.lineTo(x - width * 0.05, y);
    ctx.lineTo(x + width * 0.05, y);
    ctx.fill();
    for (let j = 0; j < 27; j++) {
      const t = (j + 1) / 28;
      const top = y - height * (1 - t);
      for (const side of [-1, 1]) {
        const reach = side * width * t ** 0.84 * (0.54 + random() * 0.68);
        const dy = height * (0.035 + random() * 0.085);
        const end = top + dy;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, top - height * 0.049);
        for (let k = 1; k <= 10; k++) {
          const u = k / 10;
          ctx.lineTo(x + reach * u, top + dy * (u + random() * 0.27 - 0.32));
          ctx.lineTo(x + reach * (u + 0.05), top + dy * (u - 0.39));
        }
        ctx.lineTo(x + reach, end);
        for (let k = 9; k >= 0; k--) {
          ctx.lineTo(x + (reach * k) / 10, end + height * random() * 0.044);
        }
        ctx.fill();
        if (height < 185) continue;
        ctx.fillStyle = frost;
        ctx.beginPath();
        ctx.moveTo(x, top - 0.02 * height);
        ctx.lineTo(x + reach * 0.89, end - dy * 0.29);
        ctx.quadraticCurveTo(
          x + reach * 0.43,
          top + dy * 0.73,
          x,
          top - 0.02 * height,
        );
        ctx.fill();
      }
    }
  }

  const layers = [
    ["#30536a", "#60809a62"],
    ["#1c394e", "#7191a559"],
    ["#0d283e", "#426581b8"],
    ["#081a2c", "#284463af"],
  ];
  for (let layer = 0; layer < 4; layer++) {
    const [color, frost] = layers[layer];
    for (let x = 0; x < w; x += 5 + layer * 7 + random() * 18) {
      const edge = Math.min(1, Math.abs(x - 1600) / 1150);
      const base = 1095 + layer * 22 + 33 * Math.sin(x * 0.009 + layer);
      const height =
        (105 + 47 * layer + edge ** 2 * (105 + layer * 161)) *
        (0.52 + random() * 0.77);
      pine(x, base, height, color, frost);
    }
    haze(1600, 1060, 1700, 230, "#608ca972");
  }
  for (let i = 0; i < 245; i++) {
    const x = random() * w;
    const y = 1040 + random() * 63 + Math.sin(0.018 * x) * 14;
    const r = 1 + random() ** 4 * 5;
    haze(x, y, 6 * r, 6 * r, "#ff9e439e");
    haze(x, y, 1.5 * r, 1.5 * r, "#ffdda1ff");
  }
  ctx.save();
  ctx.filter = "blur(4px)";
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();

  const snow = ctx.createLinearGradient(0, 1080, 0, h);
  snow.addColorStop(0, "#537488");
  snow.addColorStop(0.38, "#203955");
  snow.addColorStop(1, "#091322");
  ctx.fillStyle = snow;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4)
    ctx.lineTo(x, 1092 + 13 * Math.sin(x * 0.012) + 16 * Math.cos(x * 0.005));
  ctx.lineTo(w, h);
  ctx.fill();
  haze(1600, 1192, 920, 209, "#7faad58a");
  for (let i = 0; i < 15000; i++) {
    const x = random() * w,
      y = 1122 + random() * 320;
    const s = random() ** 6;
    ctx.fillStyle = i % 25 ? "#c4e2ff24" : "#fff4d2bd";
    ctx.fillRect(x, y, 2 + s * 5, 0.5 + s * 1.5);
  }
  const vignette = ctx.createRadialGradient(1600, 745, 450, 1600, 745, 1460);
  vignette.addColorStop(0, "#02071400");
  vignette.addColorStop(1, "#020714df");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, "#050d1d");
  fade.addColorStop(0.055, "#050d1d00");
  fade.addColorStop(0.94, "#050d1d00");
  fade.addColorStop(1, "#050d1d");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
