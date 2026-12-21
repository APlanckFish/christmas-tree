import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { GestureMode } from "../../hooks/useMediaPipe";
import { evergreen } from "./evergreen";
import { snowfall } from "./lights";
import { ornaments, topper } from "./ornaments";
import { memories } from "./photos";
import { presents } from "./presents";
import { winter } from "./winter";

export interface TreeControls {
  mode: GestureMode;
  handPosition?: { x: number; y: number };
  handDetected?: boolean;
}

export function createScene(
  container: HTMLElement,
  controls: { current: TreeControls },
  ready: () => void,
) {
  const renderer = new THREE.WebGLRenderer({
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(29, 1, 1, 160);
  camera.position.z = 72;
  const world = new THREE.Group();
  scene.add(world);
  const studio = new RoomEnvironment();
  const generator = new THREE.PMREMGenerator(renderer);
  const reflections = generator.fromScene(studio, 0.025);
  scene.environment = reflections.texture;
  studio.dispose();
  generator.dispose();
  const key = new THREE.DirectionalLight(0xffdeac, 2.4);
  key.position.set(5, 10, 8);
  const rim = new THREE.DirectionalLight(0x94cfff, 3);
  rim.position.set(-5, 6, -6);
  const pool = new THREE.PointLight(0xffb357, 104, 17);
  pool.position.set(-2, -8, 10);
  scene.add(pool, key, rim, new THREE.HemisphereLight(0xfff3dd, 0x624028, 0.5));
  const mist = new THREE.Fog(0x060e21, 38, 180);
  scene.fog = mist;

  const backdrop = winter();
  scene.background = backdrop;
  let textureReady = false;
  const needles = new THREE.TextureLoader().load(
    "/fir.png",
    () => {
      textureReady = true;
    },
    undefined,
    () => {
      textureReady = true;
    },
  );
  needles.colorSpace = THREE.SRGBColorSpace;
  const grow = evergreen(world, needles);
  const decorate = ornaments(world);
  const star = topper(scene);
  const gifts = presents(scene);
  const snow = snowfall(scene);
  const photos = memories(world, camera, reflections.texture);

  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples:
      renderer.capabilities.isWebGL2 && !matchMedia("(pointer: coarse)").matches
        ? 4
        : 0,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.245, 0.24, 1.28);
  if (hdr) composer.addPass(bloom);
  composer.addPass(photos.blur);
  composer.addPass(new OutputPass());

  function resize() {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    const aspect = (camera.aspect = w / h);
    const span = Math.max(36.8, 21.9 / aspect);
    camera.fov = THREE.MathUtils.radToDeg(
      2 * Math.atan(span / (2 * camera.position.z)),
    );
    camera.updateProjectionMatrix();
    backdrop.repeat.set(
      Math.min(1, (((aspect * 1440) / 3200) * span) / 36.8),
      span / 36.8,
    );
    backdrop.offset.set(
      (1 - backdrop.repeat.x) / 2,
      (1 - backdrop.repeat.y) / 2,
    );
    const dpr = Math.min(
      window.devicePixelRatio,
      2,
      Math.sqrt(3300000 / (w * h)),
    );
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setSize(renderer.domElement.width, renderer.domElement.height);
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const clock = new THREE.Clock();
  let spread = 1,
    focus = 0,
    started = false;
  function draw() {
    const dt = Math.min(0.075, clock.getDelta());
    const time = clock.elapsedTime;
    const { mode, handDetected, handPosition } = controls.current;
    const transition = 1 - Math.exp(-3.4 * dt);
    const goal = mode === "TREE" ? 0 : 1;
    spread = THREE.MathUtils.lerp(spread, goal, transition);
    if (Math.abs(goal - spread) < 0.001) spread = goal;
    focus = THREE.MathUtils.lerp(focus, mode === "FOCUS" ? 1 : 0, transition);
    mist.far = THREE.MathUtils.lerp(180, 87, focus);
    mist.near = THREE.MathUtils.lerp(115, 29, focus);
    pool.intensity = 104 * (1 - spread);
    if (mode === "SCATTER" && handDetected && handPosition) {
      const yaw = handPosition.x * Math.PI * 0.9 - world.rotation.y;
      world.rotation.y += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * transition;
      world.rotation.x = THREE.MathUtils.lerp(
        world.rotation.x,
        handPosition.y * Math.PI * 0.25,
        transition,
      );
    } else {
      world.rotation.y += dt * (mode === "TREE" ? 0.16 : 0.1);
      world.rotation.x *= 1 - transition;
    }
    const height = renderer.domElement.height;
    grow(spread, dt);
    decorate(spread, time, dt, height, focus);
    star(spread, time, height);
    gifts(spread);
    snow(time, 0, height, 1 - focus * 0.85);
    photos.update(spread, mode === "FOCUS", camera.aspect, dt);
    scene.backgroundIntensity = 1 - 0.72 * focus;
    composer.render(dt);
    photos.renderPortrait(renderer);
    if (!started && textureReady) {
      started = true;
      ready();
    }
  }
  renderer.setAnimationLoop(draw);
  return () => {
    renderer.setAnimationLoop(null);
    observer.disconnect();
    photos.dispose();
    scene.traverse((object) => {
      if (
        object instanceof THREE.Mesh ||
        object instanceof THREE.Points ||
        object instanceof THREE.Line
      ) {
        if (object instanceof THREE.InstancedMesh) object.dispose();
        object.geometry.dispose();
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
    backdrop.dispose();
    reflections.dispose();
    for (const pass of composer.passes) pass.dispose();
    if (!hdr) bloom.dispose();
    composer.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
