import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { crown, polar, scatterPoint } from "./layout";


const remoteUrls = [
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2814%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2818%29.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%282%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2820%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2826%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2828%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2831%29%20%E6%8B%B7%E8%B4%9D.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2834%29.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2837%29.jpg",
  "https://cos-1254079141.cos.ap-shanghai.myqcloud.com/picture/wedding/a_%2838%29%20%E6%8B%B7%E8%B4%9D.jpg",
];

const defaultPhotos = remoteUrls.map(
  (item) => item + "?imageView2/2/w/1920/h/1920/q/92/format/jpg",
);

// Four mitred rails, with the grain running along each edge.
function walnut() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#66351e";
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.translate(512, 512);
  for (let side = 0; side < 4; side++) {
    ctx.rotate(Math.PI / 2);
    ctx.save();
    ctx.translate(-512, -512);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(1024, 0);
    ctx.lineTo(512, 512);
    ctx.clip();
    const bevel = ctx.createLinearGradient(0, 0, 0, 44);
    bevel.addColorStop(0, "#522810");
    bevel.addColorStop(0.19, "#d39159");
    bevel.addColorStop(0.24, "#935028");
    bevel.addColorStop(0.76, "#ac6838");
    bevel.addColorStop(0.85, "#6c3219");
    bevel.addColorStop(0.91, "#c7864d");
    bevel.addColorStop(1, "#592d19");
    ctx.fillStyle = bevel;
    ctx.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 160; i++) {
      const y = Math.random() * 105;
      ctx.strokeStyle = i % 3 ? "#37150544" : "#ffd39a42";
      ctx.lineWidth = 0.4 + Math.random() * 1.7;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(360, y + 12 * Math.sin(y / 9), 680, y - 7, 1024, y + 5 * Math.random());
      ctx.stroke();
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

interface Photo {
  frame: THREE.Group;
  tree: THREE.Vector3;
  end: THREE.Vector3;
  rotation: THREE.Quaternion;
}

export function memories(
  parent: THREE.Group,
  camera: THREE.PerspectiveCamera,
  environment: THREE.Texture,
) {
  // Once a frame clears the entire scatter volume, composite it over a
  // defocused world. No depth prepass or additional work in tree mode.
  const foreground = new THREE.Scene();
  foreground.environment = environment;
  const blur = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      radius: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform vec2 radius;
      void main() {
        vec3 light = vec3(0.);
        for (int i = 0; i < 24; i++) {
          float angle = float(i)*2.39996;
          vec2 offset = vec2(cos(angle),sin(angle))*sqrt(float(i)/24.);
          light += texture2D(tDiffuse, vUv+radius*offset).rgb;
        }
        gl_FragColor = vec4(light/24.,1.);
      }`,
  });
  blur.material.depthTest = blur.material.depthWrite = false;
  blur.clear = true;
  foreground.add(new THREE.HemisphereLight(0xfff1c4, 0xbb7036, 1.3));
  const photos: Photo[] = [];
  let disposed = false;
  let selected: Photo | undefined;
  const loader = new THREE.TextureLoader();
  const wood = walnut();
  const remaining: Photo[] = [];
  const sources = new Set<string>();
  let last: Photo | undefined;
  function drawPhoto() {
    if (!photos.length) return;
    if (!remaining.length) remaining.push(...photos);
    let count = remaining.length;
    // Exclude the last print on the first draw of the next round.
    if (count > 1 && last && remaining.includes(last)) {
      remaining.splice(remaining.indexOf(last), 1);
      remaining.push(last);
      count--;
    }
    const index = Math.floor(Math.random() * count);
    last = remaining.splice(index, 1)[0];
    return last;
  }
  const paper = new THREE.MeshBasicMaterial({ color: 0xfaf7f0, toneMapped: false });
  function load(url: string) {
    if (sources.has(url)) return;
    sources.add(url);
    loader.load(url, (texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      const aspect = texture.image.width / texture.image.height;
      const w = Math.min(1, aspect),
        h = Math.min(1, 1 / aspect);
      const frame = new THREE.Group();
      const backing = new THREE.Mesh(
        new RoundedBoxGeometry(w + 0.16, h + 0.16, 0.054, 2, 0.008),
        wood,
      );
      const mat = new THREE.Mesh(
        new THREE.PlaneGeometry(w + 0.052, h + 0.052),
        paper,
      );
      const print = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
      );
      mat.position.z = 0.03;
      print.position.z = 0.034;
      frame.add(backing, mat, print);
      parent.add(frame);
      const angle = photos.length * 2.39996;
      const y = 6.3 - ((photos.length * 6.18) % 15);
      const tree = polar(angle, y, crown(y) + 0.82);
      const rotation = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-0.12, angle, 0.1 * Math.sin(angle), "YXZ"),
      );
      frame.position.copy(tree);
      frame.quaternion.copy(rotation);
      const photo = { frame, tree, end: scatterPoint(), rotation };
      photos.push(photo);
      remaining.push(photo);
    }, undefined, () => sources.delete(url));
  }
  const upload = (event: Event) => load((event as CustomEvent).detail.imageUrl);
  window.addEventListener("add-photo", upload);
  defaultPhotos.forEach(load);

  const face = new THREE.Quaternion();
  const delta = new THREE.Quaternion();
  const target = new THREE.Vector3();
  return {
    blur,
    // Draw to the sRGB canvas after OutputPass so ACES only grades the scene.
    renderPortrait(renderer: THREE.WebGLRenderer) {
      if (!blur.enabled) return;
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(foreground, camera);
      renderer.autoClear = autoClear;
    },
    update(spread: number, focus: boolean, aspect: number, dt: number) {
      if (!focus) selected = undefined;
      else selected ??= drawPhoto();
      // Compensate for the parent's motion before interpolating toward the
      // lens. Otherwise the enlarged frame trails the centre while rotating.
      delta.copy(face).invert();
      face.copy(parent.quaternion).invert();
      delta.premultiply(face);
      foreground.quaternion.copy(parent.quaternion);
      let defocus = 0;
      const blend = 1 - Math.exp(-dt * 7);
      for (const photo of photos) {
        const { frame, tree, end, rotation } = photo;
        let size = 1.22 + spread * 1.72;
        if (photo === selected) {
          target.set(0, 0, 46).applyQuaternion(face);
          size = 7.55 * Math.max(0.735, Math.min(1, aspect * 1.17));
          frame.position.applyQuaternion(delta);
          frame.quaternion.premultiply(delta).slerp(face, blend);
        } else {
          target.copy(tree).lerp(end, spread);
          if (focus) size = 1.3;
          frame.quaternion.slerp(rotation, blend).slerp(face, spread);
        }
        frame.position.lerp(target, blend);
        frame.scale.setScalar(THREE.MathUtils.lerp(frame.scale.x, size, blend));
        const z = target
          .copy(frame.position)
          .applyQuaternion(parent.quaternion).z;
        if (z > 29) {
          if (frame.parent !== foreground) foreground.add(frame);
          defocus = Math.max(defocus, THREE.MathUtils.smoothstep(z, 29, 46));
        } else if (frame.parent !== parent) parent.add(frame);
      }
      blur.enabled = defocus > 0;
      blur.uniforms.radius.value.set(
        (0.006 * defocus) / aspect,
        0.006 * defocus,
      );
    },
    dispose() {
      disposed = true;
      for (const { frame } of photos)
        if (frame.parent !== parent) parent.add(frame);
      window.removeEventListener("add-photo", upload);
      wood.map?.dispose();
      wood.dispose();
      paper.dispose();
    },
  };
}
