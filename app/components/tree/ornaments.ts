import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  batch,
  crown,
  place,
  polar,
  random,
  tau,
  type Placement,
} from "./layout";
import { lights, type Bulb } from "./lights";

export const gilt = () =>
  new THREE.MeshStandardMaterial({
    color: 0xffc35c,
    metalness: 0.93,
    roughness: 0.2,
    envMapIntensity: 1.55,
  });

function enamel(base: string, pattern: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#ffda7d";
  if (pattern) {
    for (const y of [97, 103, 150, 156]) ctx.fillRect(0, y, 512, 3);
    for (let x = 0; x < 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 16, 107);
      ctx.lineTo(x + 29, 128);
      ctx.lineTo(x + 16, 149);
      ctx.lineTo(x + 3, 128);
      ctx.fill();
    }
  }
  // Reserve the pole for the brass socket and hanging loop.
  ctx.fillRect(0, 0, 512, 21);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshPhysicalMaterial({
    map,
    metalness: 0.58,
    roughness: 0.22,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.36,
  });
}

function bauble() {
  const cap = new THREE.CylinderGeometry(0.23, 0.27, 0.22, 12).translate(
    0,
    1.03,
    0,
  );
  const ring = new THREE.TorusGeometry(0.136, 0.034, 5, 12).translate(
    0,
    1.25,
    0,
  );
  for (const part of [cap, ring]) {
    const uv = part.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 0.96);
  }
  return mergeGeometries([new THREE.SphereGeometry(1, 24, 16), cap, ring]);
}

function candyCanes(parent: THREE.Group, stems: Placement[]) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.2, -0.86, 0),
    new THREE.Vector3(-0.2, 0.32, 0),
    new THREE.Vector3(-0.135, 0.57, 0),
    new THREE.Vector3(0.12, 0.67, 0),
    new THREE.Vector3(0.36, 0.53, 0),
    new THREE.Vector3(0.4, 0.27, 0),
  ]);
  const shape = new THREE.TubeGeometry(curve, 40, 0.096, 9, false);
  const map = new THREE.DataTexture(
    new Uint8Array([
      156, 4, 12, 255, 240, 9, 4, 255, 255, 238, 196, 255, 255, 249, 228, 255,
    ]),
    4,
    1,
  );
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;
  const uv = shape.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 8 + uv.getY(i));
  return batch(
    parent,
    shape,
    new THREE.MeshStandardMaterial({ map, roughness: 0.33 }),
    stems,
  );
}

export function ornaments(parent: THREE.Group) {
  const gold = gilt();
  const balls = [[], [], [], []] as Placement[][];
  const canes: Placement[] = [],
    beads: Placement[] = [],
    taken: Placement[] = [];
  const bulbs: Bulb[] = [];
  const light = (position: THREE.Vector3, size: number, flare = 0) => {
    const color = new THREE.Color(random() < 0.69 ? 0xff9b39 : 0xffda86);
    bulbs.push({
      position,
      size: size * 0.91,
      color: color.multiplyScalar(1.34),
      flare,
    });
  };

  // A double strand of beads and fairy lights in scallops around the crown.
  for (let turn = 0; turn < 6; turn++) {
    const count = 3 + turn;
    const offset = turn * 2.4;
    const y = 9.28 - turn * 3.35;
    const steps = Math.ceil((tau * (crown(y) + 0.5)) / 0.173);
    for (let i = 0; i < steps; i++) {
      const angle = (i * tau) / steps;
      const sag = Math.sin((angle * count) / 2) ** 2;
      const h = y - (0.94 + turn * 0.12) * sag;
      const point = polar(angle + offset, h, crown(h) + 0.45);
      beads.push(place(point, i % 4 ? 0.066 : 0.102));
      if (i % 4 === 0) light(point, 1.52 + random(), i % 12 ? 0 : 0.82);
      const lower = h - 0.54 * sag;
      beads.push(
        place(polar(angle + offset, lower, crown(lower) + 0.44), 0.048),
      );
    }
  }
  for (let i = 0; i < 710; i++) {
    const y = 10.9 - 21.4 * Math.sqrt(random());
    light(
      polar(random() * tau, y, crown(y) * (0.78 + random() * 0.24)),
      0.76 + random() ** 2 * 2.2,
      i % 14 ? 0 : 0.86,
    );
  }

  // Place the large ornaments first, leaving space for smaller ones in the gaps.
  for (let i = 0; i < 680; i++) {
    const y = 10.25 - 20.35 * Math.sqrt(random());
    const angle = random() * tau;
    const radius =
      (0.24 + 0.38 * (1 - i / 680) ** 3) *
      (0.8 + random() * 0.35) *
      (y > 7 ? 0.76 : 1);
    const center = polar(angle, y, crown(y) + 0.19);
    if (
      taken.some(
        (p) =>
          p.position.distanceToSquared(center) < (radius + p.scale + 0.28) ** 2,
      )
    )
      continue;
    const item = place(center, radius, angle, 0, random() * 0.5 - 0.25);
    if (radius > 0.43 && random() < 0.16) {
      item.scale = 0.94;
      item.rotation.multiply(
        new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 0, 1),
          0.42,
        ),
      );
      canes.push(item);
    } else {
      const type = random();
      balls[type < 0.34 ? 0 : type < 0.63 ? 1 : type < 0.83 ? 2 : 3].push(item);
    }
    taken.push(item);
  }
  const shape = bauble();
  const pearls = gilt();
  pearls.emissive.setRGB(0.47, 0.18, 0.026);
  const updates = [
    batch(parent, shape, gold, balls[0]),
    batch(parent, shape, enamel("#d30819", false), balls[1]),
    batch(parent, shape, enamel("#9d001b", true), balls[2]),
    batch(parent, shape, enamel("#ffebc4", true), balls[3]),
    batch(parent, new THREE.IcosahedronGeometry(1, 0), pearls, beads, 0.73),
    candyCanes(parent, canes),
  ];
  const illuminate = lights(parent, bulbs);
  return (
    spread: number,
    time: number,
    dt: number,
    height: number,
    focus: number,
  ) => {
    for (const update of updates) update(spread, dt);
    illuminate(time, spread, height, 1 - focus * 0.8);
  };
}

export function topper(scene: THREE.Scene) {
  const group = new THREE.Group();
  group.position.y = 12.18;
  scene.add(group);
  const vertices = [],
    colors = [];
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5;
    return new THREE.Vector3(Math.sin(a), Math.cos(a), 0).multiplyScalar(
      i % 2 ? 0.72 : 1.78,
    );
  });
  for (let i = 0; i < 10; i++) {
    const a = points[i],
      b = points[(i + 1) % 10];
    vertices.push(0, 0, 0.69, ...b.toArray(), ...a.toArray());
    const color = new THREE.Color(i % 2 ? 0xff9123 : 0xffe495).multiplyScalar(
      i % 2 ? 0.64 : 2.25,
    );
    colors.push(2.4, 1.1, 0.29, ...color.toArray(), ...color.toArray());
  }
  const facets = new THREE.BufferGeometry();
  facets.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  facets.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  group.add(
    new THREE.Mesh(facets, new THREE.MeshBasicMaterial({ vertexColors: true })),
  );
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: new THREE.Color(3, 1.6, 0.38) }),
  );
  outline.scale.setScalar(1.13);
  group.add(outline);
  const glow = lights(group, [
    {
      position: new THREE.Vector3(0, 0, 0.72),
      color: new THREE.Color(1.7, 0.86, 0.26),
      size: 7,
      flare: 1,
    },
    ...points
      .filter((_, i) => i % 2 === 0)
      .map((position) => ({
        position,
        color: new THREE.Color(1, 0.59, 0.15),
        size: 1.4,
        flare: 0.92,
      })),
  ]);
  return (spread: number, time: number, height: number) => {
    group.scale.setScalar(1 - spread);
    group.visible = spread < 1;
    group.rotation.y = 0.36 * Math.sin(time * 1.24);
    glow(time, 0, height, 1 - spread);
  };
}
