import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// A strip bent into an open bow. Keep the ribbon wide across the folds.
function loop(width: number, side: number) {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.04, 0),
    new THREE.Vector3(0.17, 0.22, 0.02),
    new THREE.Vector3(0.36, 0.24, 0.06),
    new THREE.Vector3(0.4, 0.14, 0.04),
    new THREE.Vector3(0.31, 0.07, 0),
    new THREE.Vector3(0, 0.03, 0),
  ]);
  const strip = new THREE.PlaneGeometry(1, 1, 1, 24);
  const positions = strip.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const t = Math.floor(i / 2) / 24;
    const point = path.getPoint(t);
    positions.setXYZ(
      i,
      point.x * width * side,
      point.y * width,
      width * (point.z + (i % 2 ? 0.06 : -0.06)),
    );
  }
  strip.computeVertexNormals();
  return strip.toNonIndexed();
}

export function presents(scene: THREE.Scene) {
  const follow = new THREE.Group();
  follow.position.y = -12.55;
  scene.add(follow);
  const parcels: THREE.BufferGeometry[] = [];
  const ribbons: THREE.BufferGeometry[] = [];
  const shadows: THREE.BufferGeometry[] = [];
  shadows.push(new THREE.PlaneGeometry(21, 16).rotateX(-Math.PI / 2));
  const ruby = 0x99051b,
    green = 0x08483a,
    ivory = 0xffd99b;
  // x, depth, width, height, yaw, wrapping and ribbon colours
  const layout = [
    [-8.1, 3, 2.48, 2.12, -0.27, ruby, ivory],
    [-5.9, 5.7, 1.4, 1.62, 0.38, ivory, ruby],
    [-7.4, 6.2, 1.58, 0.86, -0.2, green, ivory],
    [-4.2, 7.3, 2.02, 1.2, -0.28, ruby, ivory],
    [-2.46, 8.9, 1.03, 0.93, 0.21, ivory, ruby],
    [0.26, 8.6, 2.52, 0.83, -0.14, green, ivory],
    [2.32, 8.84, 1.13, 1.36, 0.32, ruby, ivory],
    [4.24, 7.3, 2.16, 0.87, 0.09, ivory, ruby],
    [6.14, 5.28, 1.72, 1.92, -0.29, green, ivory],
    [8.42, 3.61, 2.28, 1.54, 0.34, ruby, ivory],
    [7.34, 6.95, 1.85, 1.04, -0.12, ruby, ivory],
  ];
  for (const [x, z, w, h, angle, paper, ribbon] of layout) {
    function add(part: THREE.BufferGeometry, y: number, silk = false) {
      const color = new THREE.Color(silk ? ribbon : paper);
      const colors = [];
      // Darken the foot of each box and the small recess under its lid.
      const position = part.attributes.position;
      for (let i = 0; i < position.count; i++) {
        const t = (position.getY(i) + y) / h;
        const light = silk ? 0.8 + t * 0.44 : 0.42 + t * 0.67;
        colors.push(color.r * light, color.g * light, color.b * light);
      }
      part.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      part.rotateY(angle).translate(x, y, z);
      (silk ? ribbons : parcels).push(part);
    }
    add(new RoundedBoxGeometry(w, h, w, 1, 0.044), h / 2);
    add(new RoundedBoxGeometry(w + 0.09, 0.17, w + 0.09, 1, 0.033), h - 0.055);
    add(
      new RoundedBoxGeometry(w * 0.138, h + 0.06, w + 0.11, 1, 0.021),
      h / 2 + 0.02,
      true,
    );
    add(
      new RoundedBoxGeometry(w + 0.11, h + 0.074, w * 0.138, 1, 0.021),
      h / 2 + 0.02,
      true,
    );
    add(
      new RoundedBoxGeometry(0.15 * w, 0.11 * w, 0.15 * w, 2, 0.05),
      h + 0.12,
      true,
    );
    for (const side of [-1, 1]) add(loop(w, side), h + 0.04, true);
    shadows.push(
      new THREE.PlaneGeometry(2.3 * w, 2.3 * w)
        .rotateX(-Math.PI / 2)
        .translate(x, 0, z),
    );
  }
  follow.add(
    new THREE.Mesh(
      mergeGeometries(parcels),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.41,
        roughness: 0.38,
        envMapIntensity: 0.68,
      }),
    ),
    new THREE.Mesh(
      mergeGeometries(ribbons),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.8,
        roughness: 0.24,
        side: THREE.DoubleSide,
      }),
    ),
    new THREE.Mesh(
      mergeGeometries(shadows),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
        varying vec2 p;
        void main(){
          p=uv*2.-1.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
        fragmentShader: `
        varying vec2 p;
        void main(){ gl_FragColor=vec4(.001,.002,.005,.9*(1.-smoothstep(.23,1.,length(p)))); }
      `,
      }),
    ),
  );
  return (spread: number) => {
    follow.visible = spread < 1;
    follow.scale.setScalar(1 - spread);
  };
}
