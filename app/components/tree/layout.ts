import * as THREE from "three";

export const tau = 2 * Math.PI;
export const random = () => THREE.MathUtils.seededRandom();
export const polar = (angle: number, y: number, radius: number) =>
  new THREE.Vector3(radius * Math.sin(angle), y, radius * Math.cos(angle));
export const crown = (y: number) =>
  0.38 + 8.1 * Math.pow(Math.max(0, (11 - y) / 22), 0.91);

export function scatterPoint() {
  const y = random() * 2 - 1;
  return polar(tau * random(), y, Math.sqrt(1 - y * y)).multiplyScalar(
    8 + 12 * random(),
  );
}

export interface Placement {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  scale: number;
  color?: THREE.Color;
}

export function place(
  position: THREE.Vector3,
  scale: number,
  yaw = 0,
  tilt = 0,
  roll = 0,
): Placement {
  const rotation = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(tilt, yaw, roll, "YXZ"),
  );
  return { position, rotation, scale };
}

// Keep the individual trajectories while submitting each repeated shape in one draw.
export function batch(
  parent: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: Placement[],
  flyingScale = 1,
) {
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(mesh);
  const target = new THREE.Object3D();
  const spin = new THREE.Quaternion();
  const paths = placements.map((item, index) => {
    if (item.color) mesh.setColorAt(index, item.color);
    return {
      ...item,
      end: scatterPoint(),
      axis: scatterPoint().normalize(),
      speed: random() * 2 + 0.4,
      angle: 0,
    };
  });
  let previous = -1;
  return (spread: number, dt: number) => {
    if (previous === spread && (!spread || !flyingScale)) return;
    const returning = spread < previous;
    const unwind = returning ? spread / previous : 1;
    previous = spread;
    mesh.visible = spread < 1 || flyingScale > 0;
    if (!mesh.visible) return;
    paths.forEach((path, i) => {
      const { position, rotation, scale, end, axis, speed } = path;
      target.position.copy(position).lerp(end, spread);
      target.scale.setScalar(
        scale * THREE.MathUtils.lerp(1, flyingScale, spread),
      );
      target.quaternion.copy(rotation);
      // Unwind by at most one turn, even after a long time in scatter mode.
      path.angle = returning
        ? path.angle * unwind
        : (path.angle + dt * speed * spread) % tau;
      if (spread)
        target.quaternion.multiply(spin.setFromAxisAngle(axis, path.angle));
      target.updateMatrix();
      mesh.setMatrixAt(i, target.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}
