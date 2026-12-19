import * as THREE from "three";
import {
  batch,
  crown,
  place,
  polar,
  random,
  tau,
  type Placement,
} from "./layout";

// The Cycles bake carries the self-shadowing of the needles. Bend the sprays
// away from the stem and cup their tips so the whorls read from every angle.
export function evergreen(parent: THREE.Group, sprig: THREE.Texture) {
  const shape = new THREE.PlaneGeometry(1, 1, 6, 8).translate(0, 0.5, 0);
  const { position, uv } = shape.attributes;
  const shades = [];
  for (let i = 0; i < position.count; i++) {
    const t = uv.getY(i);
    const x = position.getX(i);
    position.setZ(i, 0.22 * Math.sin(t * Math.PI) + 0.36 * x * x);
    const light = 0.14 + 1.72 * t * t;
    shades.push(light, light, light);
  }
  shape.setAttribute("color", new THREE.Float32BufferAttribute(shades, 3));
  const needles = new THREE.MeshBasicMaterial({
    map: sprig,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.36,
    alphaToCoverage: true,
  });
  const shoots: Placement[] = [];
  for (let level = 0; level < 23; level++) {
    const y = -9.35 + 0.89 * level;
    const radius = crown(y);
    const spokes = Math.ceil(4.1 * radius + 4);
    for (let i = 0; i < spokes; i++) {
      const angle = ((i + random() * 0.65) * tau) / spokes + level * 2.4;
      const reach =
        radius * (0.97 + 0.13 * random()) + (level % 2 ? -0.38 : 0.4);
      const droop = 0.34 - level * 0.026 + (random() - 0.5) * 0.26;
      const length = Math.min(
        reach + 0.65,
        (2.7 + radius * 0.26) * (0.83 + random() * 0.34),
      );
      const base = polar(
        angle,
        y + random() * 0.65,
        Math.max(0.02, reach - length * Math.cos(droop)),
      );
      for (let j = 0; j < 3; j++) {
        const branch = place(
          base,
          length * (1 - 0.09 * j),
          angle + (random() - 0.5) * 0.35,
          Math.PI / 2 + droop - 0.18 * j,
          (j - 1) * 0.94 + (random() - 0.5) * 0.55,
        );
        const occlusion = (0.42 + 0.74 * random()) * (1 - j * 0.17);
        branch.color = new THREE.Color(0.85, 1, 0.91).multiplyScalar(occlusion);
        shoots.push(branch);
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    const tip = place(polar(0, 9.5, 0), 2.15 - i * 0.07, i * 2.4, 0.09 * i);
    tip.color = new THREE.Color(0.8, 1, 0.86);
    shoots.push(tip);
  }
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(7.1, 21, 24),
    new THREE.MeshBasicMaterial({ color: 0x031712 }),
  );
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.86, 3, 12),
    new THREE.MeshStandardMaterial({ color: 0x472518 }),
  );
  trunk.position.y = -11.15;
  parent.add(core, trunk);
  const update = batch(parent, shape, needles, shoots, 0);
  return (spread: number, dt: number) => {
    // Collapse the dark core before the outer branches break apart.
    const growth = Math.max(0, 1 - spread * 3);
    core.scale.setScalar(growth);
    trunk.scale.setScalar(growth);
    core.visible = trunk.visible = growth > 0;
    update(Math.min(1, spread * 1.56), dt);
  };
}
