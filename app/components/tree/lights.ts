import * as THREE from "three";
import { random, scatterPoint } from "./layout";

export interface Bulb {
  position: THREE.Vector3;
  size: number;
  color: THREE.Color;
  flare?: number;
}

// Analytic sprites keep subpixel bulbs bright, with a soft halo and diffraction
// rays on the larger lights. All of the falling snow uses a second draw call.
export function lights(
  parent: THREE.Group | THREE.Scene,
  bulbs: Bulb[],
  snow = false,
) {
  const geometry = new THREE.BufferGeometry();
  const positions = [],
    destinations = [],
    colors = [],
    style = [];
  for (const bulb of bulbs) {
    positions.push(...bulb.position.toArray());
    destinations.push(...scatterPoint().toArray());
    colors.push(...bulb.color.toArray());
    style.push(bulb.size, random() * 100, bulb.flare ?? 0);
  }
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute(
    "destination",
    new THREE.Float32BufferAttribute(destinations, 3),
  );
  geometry.setAttribute("tint", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("style", new THREE.Float32BufferAttribute(style, 3));
  const uniforms = {
    elapsed: { value: 0 },
    spread: { value: 0 },
    pixels: { value: 1 },
    brightness: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines: snow ? { SNOW: 1 } : {},
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 destination, tint, style;
      uniform float elapsed, spread, pixels, brightness;
      varying vec3 lightColor;
      varying float flare;
      void main() {
        vec3 p = position;
        float phase = style.y;
        float intensity = .74 + .26*sin(phase + elapsed * (1.3 + fract(phase)*2.));
        float size = style.x;
        #ifdef SNOW
          p.y = mod(p.y - elapsed*(.64 + .74*fract(phase)), 62.) - 31.;
          p.x += .85*sin(phase + .68*elapsed) + .54*cos(p.y*.45+phase);
        #else
          p = mix(p, destination, spread);
          size *= 1. - spread*.48;
          intensity += pow(intensity, 14.) * .65;
        #endif
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        #ifndef SNOW
          // Dim distant points where the strings overlap at the silhouette.
          float depth = (modelMatrix * vec4(p, 1.)).z;
          float angle = depth / max(.1, length(p.xz));
          intensity *= mix(.32, 1., smoothstep(-.18, .6, angle));
        #endif
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(1.5, size * pixels * projectionMatrix[1][1] / (-2.*mv.z));
        lightColor = tint * intensity * brightness;
        flare = style.z;
      }
    `,
    fragmentShader: `
      varying vec3 lightColor;
      varying float flare;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float r = length(p);
        if (r >= 1.) discard;
        #ifdef SNOW
          float falloff = 1. - smoothstep(.02, 1., r);
        #else
          float falloff = 5.*exp(-340.*r*r) + .62*exp(-8.*r) + .064*(1.-r)*(1.-r);
          float ray = min(abs(p.x), abs(p.y));
          falloff += flare * exp(-ray*86.) * pow(1.-r, 3.) * 1.6;
        #endif
        gl_FragColor = vec4(lightColor * falloff, 1.);
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  parent.add(points);
  return (time: number, spread: number, height: number, brightness = 1) => {
    uniforms.elapsed.value = time;
    uniforms.spread.value = spread;
    uniforms.pixels.value = height;
    uniforms.brightness.value = brightness;
  };
}

export function snowfall(scene: THREE.Scene) {
  const flakes: Bulb[] = [];
  for (let i = 0; i < 2500; i++) {
    const z = random() * 83 - 40;
    const near = z > 28;
    flakes.push({
      position: new THREE.Vector3(random() * 102 - 51, random() * 62, z),
      color: new THREE.Color(0xc7e4ff).multiplyScalar(
        (0.1 + random() * 0.73) * (near ? 0.15 : 1),
      ),
      size: (0.045 + random() ** 3 * 0.22) * (near ? 1.85 : 1),
    });
  }
  return lights(scene, flakes, true);
}
