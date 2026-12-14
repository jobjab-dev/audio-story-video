// hd2d.js — Flagship HD-2D Cinema Engine v3 (Three.js + HyperFrames)
// Integrates 2D storybook multi-pose cutouts & painterly backdrops into a true cinematic 3D stage:
//   - Custom GLSL Standee Shader: scene-matched exposure/desaturation, directional key/ambient falloff,
//     alpha-edge silhouette rim-light (firelight/moonlight wrap), bottom-up foot grounding AO,
//     organic upper-body living vertex sway/breathing (feet pinned!), and depth fog
//   - Custom GLSL Cyclorama DOF Shader: subtle shallow depth-of-field lens bokeh on close/two-shots
//     + flickering hearth/moon radial light bounce
//   - Soft feathered radial contact shadows + real 3D directional alpha-cutout shadows
//   - Soft feathered volumetric light cones (zero sharp rectangle edges) + near/far 3D bokeh particles
//   - Grounded hero camera framing (feet planted firmly on foreground floor)
//   - 100% deterministic from timeline seconds via HyperFrames `hf-seek` + paused GSAP timeline.

import * as THREE from "three";
import {
  CAMERA_SHOT_PRESETS,
  DEFAULT_POSE_META,
  createRigAnimState,
  createVfxSystem,
  createCameraRig,
  resolveShotCamera,
  buildSceneMacroTimeline
} from "./action-macros.js";

const V3_SHOT_SET = new Set(CAMERA_SHOT_PRESETS);

const STORY = window.STORY_HD2D || { dur: 300, scenes: [] };
const W = 1920, H = 1080;

const canvas = document.getElementById("stage3d");
const titleEl = document.getElementById("title-card");
const fadeEl = document.getElementById("fade-black");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: "high-performance"
});
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090707);

// Dedicated 2.5D Illustrated Action Cutscene Pass (renders behind live 3D particles!)
const cutsceneScene = new THREE.Scene();
const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
const cutsceneUniforms = {
  uMap: { value: null },
  uScale: { value: 1.08 },
  uPan: { value: new THREE.Vector2(0, 0) },
  uTint: { value: new THREE.Color(0xffffff) },
  uGlowColor: { value: new THREE.Color(0xff9a44) },
  uGlowIntensity: { value: 0.06 },
  uFlicker: { value: 1.0 }
};
const cutsceneMat = new THREE.ShaderMaterial({
  uniforms: cutsceneUniforms,
  depthWrite: false,
  depthTest: false,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D uMap;
    uniform float uScale;
    uniform vec2 uPan;
    uniform vec3 uTint;
    uniform vec3 uGlowColor;
    uniform float uGlowIntensity;
    uniform float uFlicker;
    varying vec2 vUv;
    void main() {
      vec2 uv2 = (vUv - 0.5) / uScale + 0.5 + uPan;
      vec3 col = texture2D(uMap, clamp(uv2, 0.001, 0.999)).rgb * uTint;
      float d = length((vUv - vec2(0.5, 0.48)) * vec2(1.1, 1.3));
      col += uGlowColor * smoothstep(0.85, 0.0, d) * uGlowIntensity * uFlicker;
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }
  `
});
const cutsceneMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cutsceneMat);
cutsceneScene.add(cutsceneMesh);

const camera = new THREE.PerspectiveCamera(36, W / H, 0.1, 100);
camera.position.set(0, 1.48, 6.4);

// Overhead/angled directional light strictly for casting real 3D alpha-cutout shadows on floor
const shadowLight = new THREE.DirectionalLight(0xffffff, 1.0);
shadowLight.position.set(4.5, 8.5, 5.0);
shadowLight.castShadow = true;
shadowLight.shadow.mapSize.set(2048, 2048);
shadowLight.shadow.camera.near = 1;
shadowLight.shadow.camera.far = 32;
shadowLight.shadow.camera.left = -9;
shadowLight.shadow.camera.right = 9;
shadowLight.shadow.camera.top = 7;
shadowLight.shadow.camera.bottom = -5;
shadowLight.shadow.bias = -0.0005;
scene.add(shadowLight);

// 3D Floor Shadow-Catcher Plane (receives alpha shadows without covering painted floor!)
const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.44 });
const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 26), shadowFloorMat);
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.position.y = 0;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

// Curved 3D Painterly Cyclorama Backdrop with Subtle Shallow Depth-of-Field + Atmospheric Bounce
const cycGeo = new THREE.CylinderGeometry(20, 20, 13.6, 48, 1, true, Math.PI - 0.78, 1.56);
cycGeo.scale(-1, 1, 1);

const cycUniforms = {
  uMap: { value: null },
  uTint: { value: new THREE.Color(0xffffff) },
  uBlur: { value: 0.0006 },
  uGlowColor: { value: new THREE.Color(0xff9a44) },
  uGlowIntensity: { value: 0.08 },
  uFlicker: { value: 1.0 }
};

const cycMat = new THREE.ShaderMaterial({
  uniforms: cycUniforms,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D uMap;
    uniform vec3 uTint;
    uniform float uBlur;
    uniform vec3 uGlowColor;
    uniform float uGlowIntensity;
    uniform float uFlicker;
    varying vec2 vUv;

    void main() {
      vec2 r = vec2(uBlur, uBlur * 1.777);
      vec3 c = texture2D(uMap, vUv).rgb * 0.24;
      c += texture2D(uMap, clamp(vUv + vec2( r.x,  0.0), 0.001, 0.999)).rgb * 0.12;
      c += texture2D(uMap, clamp(vUv + vec2(-r.x,  0.0), 0.001, 0.999)).rgb * 0.12;
      c += texture2D(uMap, clamp(vUv + vec2( 0.0,  r.y), 0.001, 0.999)).rgb * 0.12;
      c += texture2D(uMap, clamp(vUv + vec2( 0.0, -r.y), 0.001, 0.999)).rgb * 0.12;
      c += texture2D(uMap, clamp(vUv + vec2( r.x,  r.y) * 0.75, 0.001, 0.999)).rgb * 0.07;
      c += texture2D(uMap, clamp(vUv + vec2(-r.x,  r.y) * 0.75, 0.001, 0.999)).rgb * 0.07;
      c += texture2D(uMap, clamp(vUv + vec2( r.x, -r.y) * 0.75, 0.001, 0.999)).rgb * 0.07;
      c += texture2D(uMap, clamp(vUv + vec2(-r.x, -r.y) * 0.75, 0.001, 0.999)).rgb * 0.07;

      c *= uTint;

      // Subtle atmospheric firelight/moonlight breathing centered behind stage
      float d = length((vUv - vec2(0.5, 0.44)) * vec2(1.15, 1.45));
      float glow = smoothstep(0.75, 0.0, d) * uGlowIntensity * uFlicker;
      c += uGlowColor * glow;

      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }
  `
});

const cyclorama = new THREE.Mesh(cycGeo, cycMat);
cyclorama.position.set(0, 1.72, 13.2); // spans y = -5.08 .. +8.52 at z = -6.8 (ZERO black bottom edge + grounded floor!)
cyclorama.visible = false;
scene.add(cyclorama);

// Soft Feathered Volumetric Light Cones (smooth radial/Gaussian falloff to 0 at all 4 edges — ZERO hard rectangle edges!)
function createSoftBeamTexture() {
  const w = 128, h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1); // 0 top .. 1 bottom
    const vFade = Math.sin(Math.PI * ny) * Math.pow(1 - ny * 0.65, 1.2);
    for (let x = 0; x < w; x++) {
      const nx = (x / (w - 1)) * 2 - 1; // -1..1
      const hFade = Math.exp(-nx * nx * 5.2) * Math.max(0, 1 - Math.abs(nx));
      const a = Math.max(0, Math.min(1, vFade * hFade));
      const idx = (y * w + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 232;
      img.data[idx + 2] = 188;
      img.data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const softBeamTex = createSoftBeamTexture();
const beamGroup = new THREE.Group();
const beamMatBase = new THREE.MeshBasicMaterial({
  map: softBeamTex,
  color: 0xffe4a8,
  transparent: true,
  opacity: 0.14,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide
});
[[-2.8, -3.4, 0.28], [1.9, -3.8, 0.24]].forEach(([bx, bz, rot]) => {
  const b = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 8.8), beamMatBase.clone());
  b.position.set(bx, 3.6, bz);
  b.rotation.z = rot;
  beamGroup.add(b);
});
scene.add(beamGroup);

// Soft Radial-Gradient Contact Shadow Texture (grounds feet naturally into stone/dirt floor!)
function createSoftShadowTexture() {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0.0, "rgba(6, 4, 4, 0.88)");
  g.addColorStop(0.45, "rgba(8, 5, 4, 0.56)");
  g.addColorStop(0.78, "rgba(10, 6, 5, 0.18)");
  g.addColorStop(1.0, "rgba(10, 6, 5, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
const softShadowTex = createSoftShadowTexture();

// Shimmering 3D Water Surface Overlay (shown when scene.water === true)
const waterUniforms = {
  uTime: { value: 0 },
  uTint: { value: new THREE.Color(0xffe096) }
};
const waterMat = new THREE.ShaderMaterial({
  uniforms: waterUniforms,
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform vec3 uTint;
    varying vec2 vUv;
    void main() {
      float w1 = sin(vUv.x * 46.0 + uTime * 2.2 + sin(vUv.y * 28.0 - uTime * 1.4));
      float w2 = cos(vUv.y * 34.0 - uTime * 1.8 + cos(vUv.x * 22.0 + uTime));
      float glint = smoothstep(0.72, 0.99, (w1 * 0.5 + w2 * 0.5) * 0.5 + 0.5);
      float mask = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
      gl_FragColor = vec4(uTint, glint * 0.26 * mask);
    }
  `
});
const waterOverlay = new THREE.Mesh(new THREE.PlaneGeometry(22, 6.5), waterMat);
waterOverlay.rotation.x = -Math.PI / 2;
waterOverlay.position.set(0, 0.015, 0.2);
waterOverlay.visible = false;
scene.add(waterOverlay);

const STAGE_GROUP = new THREE.Group();
scene.add(STAGE_GROUP);

const vfxSystem = createVfxSystem(THREE, scene);
const cameraRig = createCameraRig();

const texLoader = new THREE.TextureLoader();
const texCache = new Map();

async function loadTex(url) {
  if (texCache.has(url)) return texCache.get(url);
  return new Promise((resolve) => {
    texLoader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        texCache.set(url, tex);
        resolve(tex);
      },
      undefined,
      () => {
        console.warn("[hd2d] Missing texture:", url);
        resolve(null);
      }
    );
  });
}

const LIGHTING = {
  day: {
    cycTint: 0xf4f0e8, actorTint: 0xf2ece2, crowdTint: 0xd6cfc4,
    exposure: 0.90, sat: 0.88,
    ambientColor: 0x353c48, rimColor: 0xdbe8f8, rimStrength: 0.38, rimDir: [-0.35, 0.72],
    flickerAmp: 0.02, fogColor: 0x9aa4b0, fogDensity: 0.026,
    glowColor: 0xc8daf0, glowIntensity: 0.03, shadowDir: [4.5, 9.0, 5.2]
  },
  warm: {
    cycTint: 0xf7e6cf, actorTint: 0xf5ddc0, crowdTint: 0xd2b99b,
    exposure: 0.83, sat: 0.89,
    ambientColor: 0x261d19, rimColor: 0xff9438, rimStrength: 0.74, rimDir: [-0.28, 0.52],
    flickerAmp: 0.14, fogColor: 0x2a1d14, fogDensity: 0.032,
    glowColor: 0xff8d3a, glowIntensity: 0.09, shadowDir: [-2.5, 7.5, 6.0]
  },
  sunset: {
    cycTint: 0xf4d2b4, actorTint: 0xf2cba8, crowdTint: 0xc9a388,
    exposure: 0.82, sat: 0.88,
    ambientColor: 0x2c1b1d, rimColor: 0xff8c4a, rimStrength: 0.68, rimDir: [-0.45, 0.58],
    flickerAmp: 0.06, fogColor: 0x3c2119, fogDensity: 0.034,
    glowColor: 0xff7b3c, glowIntensity: 0.08, shadowDir: [-4.5, 7.5, 5.5]
  },
  night: {
    cycTint: 0x9cb4d6, actorTint: 0x8ea9d0, crowdTint: 0x6f87ad,
    exposure: 0.74, sat: 0.80,
    ambientColor: 0x101a2e, rimColor: 0x88b8ff, rimStrength: 0.66, rimDir: [0.32, 0.75],
    flickerAmp: 0.03, fogColor: 0x0e1726, fogDensity: 0.044,
    glowColor: 0x6e98d8, glowIntensity: 0.06, shadowDir: [4.0, 9.0, 4.5]
  },
  hot: {
    cycTint: 0xfadcc0, actorTint: 0xf6cfad, crowdTint: 0xd0a788,
    exposure: 0.84, sat: 0.92,
    ambientColor: 0x2c1510, rimColor: 0xff6222, rimStrength: 0.90, rimDir: [-0.52, 0.45],
    flickerAmp: 0.22, fogColor: 0x361b10, fogDensity: 0.034,
    glowColor: 0xff5a1f, glowIntensity: 0.13, shadowDir: [-4.8, 7.0, 5.5]
  },
  storm: {
    cycTint: 0x9eb0c6, actorTint: 0x94a8c0, crowdTint: 0x74879e,
    exposure: 0.76, sat: 0.80,
    ambientColor: 0x151e2b, rimColor: 0x9ec0e0, rimStrength: 0.56, rimDir: [0.25, 0.78],
    flickerAmp: 0.05, fogColor: 0x151e2a, fogDensity: 0.045,
    glowColor: 0x7b98b8, glowIntensity: 0.05, shadowDir: [3.5, 9.5, 5.0]
  },
  underwater: {
    cycTint: 0x94d8d6, actorTint: 0x94d2d0, crowdTint: 0x70aba8,
    exposure: 0.80, sat: 0.86,
    ambientColor: 0x0b2830, rimColor: 0x74f0ec, rimStrength: 0.64, rimDir: [0.0, 0.85],
    flickerAmp: 0.08, fogColor: 0x0b3138, fogDensity: 0.042,
    glowColor: 0x52d6d2, glowIntensity: 0.08, shadowDir: [1.0, 10.0, 4.0]
  }
};

// Create a subdivided, scene-lit, rim-lit, foot-grounded HD-2D standee with organic living motion
function createStandee(tex, heightM = 2.42, opacity = 1.0, lightCfg = LIGHTING.day, opts = {}) {
  const grp = new THREE.Group();
  const img = tex?.image;
  const imgW = (img && img.width) ? img.width : 640;
  const imgH = (img && img.height) ? img.height : 960;
  const aspect = imgW / imgH;
  const wM = heightM * aspect;
  const isProp = Boolean(opts.isProp);
  const isCrowd = Boolean(opts.isCrowd);
  const tintHex = opts.tint ?? (isCrowd ? lightCfg.crowdTint : lightCfg.actorTint);

  const geo = new THREE.PlaneGeometry(wM, heightM, isProp ? 4 : 12, isProp ? 4 : 24);
  // v3 Feet-Baseline normalized cutouts anchor feet cleanly at y=0; legacy v2 keeps 0.45 offset
  const baseYOffset = opts.v3Baseline ? heightM * 0.5 : heightM * 0.45;
  geo.translate(0, baseYOffset, 0);

  const rimDirVec = new THREE.Vector2(lightCfg.rimDir[0], lightCfg.rimDir[1]).normalize();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uTexel: { value: new THREE.Vector2(1 / imgW, 1 / imgH) },
      uOpacity: { value: opacity },
      uTint: { value: new THREE.Color(tintHex) },
      uAmbientColor: { value: new THREE.Color(lightCfg.ambientColor) },
      uRimColor: { value: new THREE.Color(lightCfg.rimColor) },
      uRimStrength: { value: isCrowd ? lightCfg.rimStrength * 0.55 : lightCfg.rimStrength },
      uRimDir: { value: rimDirVec },
      uExposure: { value: isCrowd ? lightCfg.exposure * 0.80 : lightCfg.exposure },
      uSat: { value: isCrowd ? lightCfg.sat * 0.86 : lightCfg.sat },
      uFlicker: { value: 1.0 },
      uTime: { value: 0.0 },
      uPhase: { value: opts.phase || 0.0 },
      uBreathAmp: { value: isProp ? 0.0 : 0.006 },
      uSwayAmp: { value: isProp ? 0.0 : 0.006 },
      uBowAmt: { value: 0.0 },
      uFogColor: { value: new THREE.Color(lightCfg.fogColor) },
      uFogDensity: { value: opts.noFog ? 0.0 : lightCfg.fogDensity },
      uClipY: { value: -999.0 },
      uUseClip: { value: 0.0 },
      uFlipX: { value: 1.0 },
      uIsProp: { value: isProp ? 1.0 : 0.0 }
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPhase;
      uniform float uBreathAmp;
      uniform float uSwayAmp;
      uniform float uBowAmt;
      uniform float uIsProp;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 pos = position;

        if (uIsProp < 0.5) {
          // Anchor feet firmly at uv.y = 0, allow organic upper-body life
          float w = smoothstep(0.06, 0.90, uv.y);
          float chest = sin(clamp((uv.y - 0.25) / 0.55, 0.0, 1.0) * 3.14159);

          // Gentle realistic resting breath (~0.2 Hz) & tiny chest expansion
          pos.y += sin(uTime * 1.25 + uPhase) * uBreathAmp * w;
          pos.x += sign(pos.x) * sin(uTime * 1.25 + uPhase) * 0.003 * chest;

          // Calm organic head/shoulder sway (quadratic weight keeps ankles firmly planted)
          pos.x += sin(uTime * 0.78 + uPhase) * uSwayAmp * w * w;

          // Smooth upper-body bow/lean bend (zero cardboard ankle-tilting)
          pos.x += uBowAmt * 0.14 * w * w;
          pos.y -= abs(uBowAmt) * 0.06 * w;

          // Barely-there cloth/hair micro-breeze
          pos.x += sin(uTime * 1.6 + uv.y * 7.5 + uPhase) * 0.0018 * sin(uv.y * 3.14159);
        }

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec2 uTexel;
      uniform float uOpacity;
      uniform vec3 uTint;
      uniform vec3 uAmbientColor;
      uniform vec3 uRimColor;
      uniform float uRimStrength;
      uniform vec2 uRimDir;
      uniform float uExposure;
      uniform float uSat;
      uniform float uFlicker;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uClipY;
      uniform float uUseClip;
      uniform float uFlipX;
      uniform float uIsProp;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        if (uUseClip > 0.5 && vWorldPos.y < uClipY) discard;

        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.08) discard;

        // Preserve crisp dark charcoal ink outlines
        float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
        float inkMask = smoothstep(0.06, 0.22, luma);

        // Scene-harmonized saturation & exposure (eliminates bright sticker look!)
        vec3 col = mix(vec3(luma), tex.rgb, uSat);
        col *= uTint * uExposure;

        // Soft directional key/shadow falloff across character volume
        vec2 centered = vUv - vec2(0.5, 0.48);
        vec2 localLight = vec2(uRimDir.x * uFlipX, uRimDir.y);
        float dirDot = dot(normalize(centered + vec2(0.0001)), localLight);
        float sideShade = clamp(0.88 + 0.16 * dirDot, 0.78, 1.05);
        vec3 shadowCol = mix(col * 0.76, col * (uAmbientColor * 2.4 + vec3(0.28)), 0.45);
        col = mix(shadowCol, col * sideShade, smoothstep(-0.65, 0.35, dirDot));

        // Bottom-up foot grounding ambient occlusion (melts shoes & hem gently into floor!)
        float footAO = mix(uIsProp > 0.5 ? 0.82 : 0.74, 1.0, smoothstep(0.02, 0.22, vUv.y));
        col *= footAO;

        // True silhouette alpha-edge rim-light (hearth fire / moonlight wrap!)
        vec2 stepDir = localLight * uTexel;
        float a1 = texture2D(uMap, clamp(vUv + stepDir * 4.5, 0.0, 1.0)).a;
        float a2 = texture2D(uMap, clamp(vUv + stepDir * 10.0, 0.0, 1.0)).a;
        float a3 = texture2D(uMap, clamp(vUv + stepDir * 16.0, 0.0, 1.0)).a;
        float edge = clamp(1.0 - (a1 * 0.48 + a2 * 0.34 + a3 * 0.18), 0.0, 1.0);

        // Also subtle top-edge sky/candle wrap
        float aTop = texture2D(uMap, clamp(vUv + vec2(0.0, uTexel.y * 8.0), 0.0, 1.0)).a;
        float topEdge = clamp(1.0 - aTop, 0.0, 1.0) * 0.35;

        float rim = (pow(edge, 1.2) + topEdge) * smoothstep(0.10, 0.42, vUv.y) * inkMask * uRimStrength * uFlicker;
        col += uRimColor * rim * 0.62;

        // Atmospheric distance fog (rear crowds sit naturally in room mist!)
        if (uFogDensity > 0.0001) {
          float dist = length(cameraPosition - vWorldPos);
          float fogF = 1.0 - exp(-pow(max(0.0, dist - 4.2) * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogF * 0.80, 0.0, 0.65));
        }

        gl_FragColor = vec4(col, tex.a * uOpacity);
        #include <colorspace_fragment>
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: tex,
    alphaTest: 0.45
  });
  grp.add(mesh);

  // Lush soft radial-gradient contact grounding shadow directly under feet (zero hard edges!)
  const discMat = new THREE.MeshBasicMaterial({
    map: softShadowTex,
    transparent: true,
    opacity: 0.78 * opacity,
    depthWrite: false
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(wM * 0.96, wM * 0.48), discMat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.008;
  disc.renderOrder = 1;
  grp.add(disc);

  return { grp, mesh, mat, disc, discMat };
}

// Procedural Soft Sprite Textures for 3D Particles (deterministic offscreen canvas, cached by type)
const particleTexCache = new Map();

function getParticleSpriteTex(type) {
  if (particleTexCache.has(type)) return particleTexCache.get(type);
  const w = type === "rain" ? 32 : 64;
  const h = 64;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, w, h);

  if (type === "embers") {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
    g.addColorStop(0.0, "rgba(255,250,224,1.0)");
    g.addColorStop(0.32, "rgba(255,180,82,0.88)");
    g.addColorStop(0.68, "rgba(255,104,28,0.34)");
    g.addColorStop(1.0, "rgba(255,80,10,0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else if (type === "petals") {
    ctx.save();
    ctx.translate(32, 32);
    ctx.rotate(-0.45);
    ctx.scale(1.0, 0.58);
    const g = ctx.createRadialGradient(0, -4, 3, 0, 0, 26);
    g.addColorStop(0.0, "rgba(255,248,250,0.98)");
    g.addColorStop(0.55, "rgba(255,214,226,0.82)");
    g.addColorStop(0.88, "rgba(255,190,210,0.28)");
    g.addColorStop(1.0, "rgba(255,180,204,0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (type === "rain") {
    const g = ctx.createLinearGradient(0, 4, 0, 60);
    g.addColorStop(0.0, "rgba(220,238,255,0.0)");
    g.addColorStop(0.25, "rgba(225,240,255,0.68)");
    g.addColorStop(0.75, "rgba(235,246,255,0.85)");
    g.addColorStop(1.0, "rgba(220,238,255,0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(16, 32, 3.2, 26, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "snow") {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
    g.addColorStop(0.0, "rgba(255,255,255,0.96)");
    g.addColorStop(0.45, "rgba(218,236,255,0.58)");
    g.addColorStop(1.0, "rgba(210,232,255,0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 27);
    g.addColorStop(0.0, "rgba(255,252,235,0.95)");
    g.addColorStop(0.45, "rgba(255,238,184,0.62)");
    g.addColorStop(0.78, "rgba(255,226,152,0.20)");
    g.addColorStop(1.0, "rgba(255,220,140,0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  particleTexCache.set(type, tex);
  return tex;
}

// Deterministic 3D Particles (pass behind AND in front of actors in 3D space!)
let activeParticleType = null;
let particleMesh = null;

function ensureParticles(type) {
  if (activeParticleType === type) return;
  if (particleMesh) {
    scene.remove(particleMesh);
    particleMesh.geometry.dispose();
    particleMesh.material.dispose();
    particleMesh = null;
  }
  activeParticleType = type;
  if (!type || type === "none") return;

  const count = type === "rain" ? 240 : type === "snow" ? 165 : 110;
  const pos = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  let a = 4242;
  const rand = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = (rand() - 0.5) * 14;
    seeds[i * 3 + 1] = rand() * 5.2;
    seeds[i * 3 + 2] = -3.2 + rand() * 6.8; // spans behind AND close in front of actors!
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const color = type === "petals" ? 0xffd2de : type === "embers" ? 0xff9240 : type === "rain" ? 0xcce0f5 : type === "snow" ? 0xf2f7ff : 0xffe6a3;
  const mat = new THREE.PointsMaterial({
    color,
    map: getParticleSpriteTex(type),
    size: type === "rain" ? 0.15 : type === "petals" ? 0.17 : type === "embers" ? 0.16 : type === "snow" ? 0.14 : 0.14,
    transparent: true,
    opacity: type === "motes" ? 0.72 : 0.88,
    alphaTest: 0.01,
    depthWrite: false,
    blending: (type === "embers" || type === "motes") ? THREE.AdditiveBlending : THREE.NormalBlending
  });
  particleMesh = new THREE.Points(geo, mat);
  particleMesh.userData = { seeds, type };
  scene.add(particleMesh);
}

function updateParticles(t) {
  if (!particleMesh) return;
  const pos = particleMesh.geometry.attributes.position.array;
  const { seeds, type } = particleMesh.userData;
  const count = pos.length / 3;
  for (let i = 0; i < count; i++) {
    const sx = seeds[i * 3], sy = seeds[i * 3 + 1], sz = seeds[i * 3 + 2];
    if (type === "embers") {
      pos[i * 3] = sx + Math.sin(t * 1.4 + i) * 0.25;
      pos[i * 3 + 1] = (sy + t * 0.75) % 5.2;
      pos[i * 3 + 2] = sz;
    } else if (type === "rain") {
      pos[i * 3] = sx - ((t * 1.6) % 1.8);
      pos[i * 3 + 1] = 5.5 - ((sy + t * 8.5) % 5.5);
      pos[i * 3 + 2] = sz;
    } else if (type === "petals") {
      pos[i * 3] = sx + Math.sin(t * 0.85 + i * 1.3) * 0.55;
      pos[i * 3 + 1] = 5.2 - ((sy + t * 0.42) % 5.2);
      pos[i * 3 + 2] = sz + Math.cos(t * 0.7 + i) * 0.22;
    } else if (type === "snow") {
      pos[i * 3] = sx + Math.sin(t * 0.7 + i * 1.1) * 0.42;
      pos[i * 3 + 1] = 5.4 - ((sy + t * 0.65) % 5.4);
      pos[i * 3 + 2] = sz + Math.cos(t * 0.5 + i) * 0.18;
    } else {
      pos[i * 3] = sx + Math.sin(t * 0.55 + i) * 0.22;
      pos[i * 3 + 1] = 0.25 + ((sy + Math.sin(t * 0.45 + i) * 0.35 + 5.0) % 4.8);
      pos[i * 3 + 2] = sz;
    }
  }
  particleMesh.geometry.attributes.position.needsUpdate = true;
}

const CROWDS = {
  villagers: [
    { id: "extra-villager-m1", x: -4.1, z: -2.2, sc: 0.92, flip: false },
    { id: "extra-villager-f1", x: -3.2, z: -2.5, sc: 0.88, flip: false },
    { id: "extra-elder-m",     x:  3.3, z: -2.5, sc: 0.88, flip: true },
    { id: "extra-elder-f",     x:  4.2, z: -2.2, sc: 0.92, flip: true }
  ],
  courtiers: [
    { id: "extra-maid",    x: -4.0, z: -2.2, sc: 0.90, flip: false },
    { id: "extra-elder-m", x: -3.1, z: -2.5, sc: 0.88, flip: false },
    { id: "extra-maid",    x:  3.2, z: -2.5, sc: 0.88, flip: true },
    { id: "extra-elder-f", x:  4.1, z: -2.2, sc: 0.90, flip: true }
  ],
  soldiers: [
    { id: "extra-soldier", x: -4.2, z: -2.1, sc: 0.94, flip: false },
    { id: "extra-soldier", x: -3.2, z: -2.5, sc: 0.88, flip: false },
    { id: "extra-soldier", x:  3.2, z: -2.5, sc: 0.88, flip: true },
    { id: "extra-soldier", x:  4.2, z: -2.1, sc: 0.94, flip: true }
  ]
};

const PROP_LAYOUT = {
  "boat-river":        { file: "assets/props/prop-boat-river.png",        h: 1.85, pos: [0.2, 0.02, 0.82], rock: true, noShadow: true },
  "golden-goby":       { file: "assets/props/prop-golden-goby.png",       h: 0.72, pos: [0.25, 0.22, 1.15], bob: true, noShadow: true },
  "eggplant-trees":    { file: "assets/props/prop-eggplant-trees.png",    h: 3.10, pos: [0.0, 0.0, -2.0] },
  "bodhi-silver-gold": { file: "assets/props/prop-bodhi-silver-gold.png", h: 3.55, pos: [0.0, 0.0, -2.1] },
  "boiling-cauldron":  { file: "assets/props/prop-boiling-cauldron.png",  h: 1.35, pos: [0.0, 0.0, 0.65] },
  "parakeet-cage":     { file: "assets/props/prop-parakeet-cage.png",     h: 1.35, pos: [0.0, 1.35, 0.65], rock: true, noShadow: true },
  "fermented-jar":     { file: "assets/props/prop-fermented-jar.png",     h: 0.95, pos: [0.0, 0.0, 0.75] },
  "story-garland":     { file: "assets/props/prop-story-garland.png",     h: 0.82, pos: [0.0, 0.05, 0.78] },
  "offering-tray":     { file: "assets/props/prop-offering-tray.png",     h: 0.88, pos: [0.0, 0.0, 0.75] },
  "treasure":          { file: "assets/props/prop-treasure.png",          h: 1.05, pos: [0.0, 0.0, 0.72] },
  "golden-conch":      { file: "assets/props/prop-golden-conch.png",      h: 0.78, pos: [0.0, 0.0, 0.72] },
  "gold-pond":         { file: "assets/props/prop-gold-pond.png",         h: 1.25, pos: [0.0, 0.0, 0.68], noShadow: true },
  "polo-stick":        { file: "assets/props/prop-polo-stick.png",        h: 0.95, pos: [0.0, 0.05, 0.76], bob: true, noShadow: true },
  "sattaloha-spear":   { file: "assets/props/prop-sattaloha-spear.png",   h: 1.05, pos: [0.0, 0.08, 0.76], bob: true, noShadow: true },
  "water-candle":      { file: "assets/props/prop-water-candle.png",      h: 0.92, pos: [0.0, 0.08, 0.74], bob: true, noShadow: true },
  "crystal-orb":       { file: "assets/props/prop-crystal-orb.png",       h: 1.05, pos: [0.0, 0.25, 0.72], bob: true, noShadow: true }
};

const MERGED_PROPS = { ...PROP_LAYOUT };
if (STORY.props && typeof STORY.props === "object") {
  for (const [k, v] of Object.entries(STORY.props)) {
    MERGED_PROPS[k] = PROP_LAYOUT[k] ? { ...PROP_LAYOUT[k], ...v } : { ...v };
  }
}
const MERGED_CROWDS = { ...CROWDS, ...(STORY.crowds || {}) };

function resolveFgPropFile(fg) {
  if (!fg) return null;
  if (fg.file) return fg.file;
  if (fg.prop && MERGED_PROPS[fg.prop]) return MERGED_PROPS[fg.prop].file || `assets/props/prop-${fg.prop}.png`;
  if (fg.prop) return `assets/props/prop-${fg.prop}.png`;
  return null;
}

function easeIO(u) {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

function findAt(list, t) {
  for (let i = 0; i < list.length; i++) {
    if (t >= list[i].start && (t < list[i].end || i === list.length - 1)) return { item: list[i], idx: i };
  }
  return list.length ? { item: list[0], idx: 0 } : null;
}

// Compute calm, grounded hero camera pose + shallow DOF blur amount
function computeCameraState(cue, s, actorEntries, t) {
  const type = cue?.mode || (s.shot && V3_SHOT_SET.has(s.shot) ? s.shot : "wide");
  if (V3_SHOT_SET.has(type)) {
    return resolveShotCamera(type, s, actorEntries, STAGE_GROUP.userData.propObj, t, THREE);
  }
  const hasCast = (s.cast && s.cast.length > 0);
  let camPos = new THREE.Vector3(0, 1.48, 6.4);
  let lookAt = new THREE.Vector3(0, 1.36, -0.6);
  let fov = 36;
  let dofBlur = hasCast ? 0.0012 : 0.0002;
  let rollZ = 0;

  if (type === "focus-char" && cue.target && actorEntries.has(cue.target)) {
    const a = actorEntries.get(cue.target);
    const ax = a.standee.grp.position.x;
    const az = a.standee.grp.position.z;
    const zDist = cue.zoom === "tight" ? 3.85 : 4.25;
    fov = 35;
    camPos.set(ax * 0.72, 1.42, az + zDist);
    lookAt.set(ax * 0.85, 1.36, az);
    dofBlur = 0.0028;
  } else if (type === "two-shot") {
    camPos.set(cue.panX || 0, 1.44, 5.2);
    lookAt.set(cue.panX || 0, 1.36, 0.0);
    fov = 35;
    dofBlur = 0.0022;
  } else if (type === "focus-prop" && STAGE_GROUP.userData.propObj) {
    const p = STAGE_GROUP.userData.propObj.grp.position;
    camPos.set(p.x * 0.6, Math.max(1.38, p.y + 1.12), p.z + 4.15);
    lookAt.set(p.x * 0.65, Math.max(1.22, p.y + 0.85), p.z - 0.25);
    fov = 35;
    dofBlur = 0.0024;
  } else {
    const wideZ = hasCast ? Math.min(7.0, (cue?.z ? cue.z - 0.75 : 6.4)) : (cue?.z || 7.4);
    camPos.set(cue?.panX || 0, 1.48, wideZ);
    lookAt.set((cue?.panX || 0) * 0.5, 1.36, -0.6);
    fov = 36;
    dofBlur = hasCast ? 0.0012 : 0.0002;
  }

  if (cue?.drift === "in") camPos.z -= 0.42 * easeIO(Math.min(1, (t - cue.at) / Math.max(1, cue.dur || 6)));
  if (cue?.drift === "pan-right") camPos.x += 0.52 * easeIO(Math.min(1, (t - cue.at) / Math.max(1, cue.dur || 6)));
  if (cue?.drift === "pan-left")  camPos.x -= 0.52 * easeIO(Math.min(1, (t - cue.at) / Math.max(1, cue.dur || 6)));

  camPos.z = Math.min(8.0, Math.max(3.75, camPos.z));
  lookAt.y = Math.max(1.18, lookAt.y);

  return { camPos, lookAt, fov, dofBlur, rollZ };
}

let activeSceneIdx = -1;
let activeIsCutscene = false;
let activeIsVideoCutscene = false;
let activeMacroTl = null;
let actorEntries = new Map();
let crowdStandees = [];
let lastRenderedT = -999;
let texturesReady = false;
let latestRequestedT = 0;

function resolveInsertTex(insertId) {
  if (!insertId) return null;
  return (
    texCache.get(`assets/inserts/${insertId}.jpg`) ||
    texCache.get(`assets/inserts/${insertId}.png`) ||
    null
  );
}

function mountScene(s) {
  while (STAGE_GROUP.children.length) STAGE_GROUP.remove(STAGE_GROUP.children[0]);
  actorEntries.clear();
  crowdStandees = [];
  STAGE_GROUP.userData.propObj = null;
  if (activeMacroTl) {
    activeMacroTl.kill();
    activeMacroTl = null;
  }
  cameraRig.reset();

  const lightCfg = LIGHTING[s.light] || LIGHTING.day;
  scene.fog = s.noFog ? null : new THREE.FogExp2(lightCfg.fogColor, lightCfg.fogDensity * 0.45);

  // Flow Video Cutscene slot: ZERO <video> tags in Chromium!
  // If scene also provides s.insert or s.bg, display its keyframe in Studio preview;
  // offline FFmpeg splice-cutscenes.mjs overlays the 1080p60 muted Flow MP4 with zero audio drift.
  activeIsVideoCutscene = Boolean(s.videoCutscene);
  if (activeIsVideoCutscene) {
    const previewIns = resolveInsertTex(s.insert);
    const previewBg = s.bg ? texCache.get(`assets/bgs/${s.bg}.jpg`) : null;
    if (previewIns) {
      activeIsVideoCutscene = false;
      activeIsCutscene = true;
      cyclorama.visible = false;
      shadowFloor.visible = false;
      beamGroup.visible = false;
      waterOverlay.visible = false;
      STAGE_GROUP.visible = false;
      scene.background = null;
      cutsceneUniforms.uMap.value = previewIns;
      cutsceneUniforms.uTint.value.setHex(lightCfg.cycTint);
      cutsceneUniforms.uGlowColor.value.setHex(lightCfg.glowColor);
      cutsceneUniforms.uGlowIntensity.value = lightCfg.glowIntensity * 0.75;
      ensureParticles(s.particles || "motes");
      return;
    }
    activeIsCutscene = false;
    cyclorama.visible = Boolean(previewBg);
    if (previewBg) {
      cycUniforms.uMap.value = previewBg;
      cycUniforms.uTint.value.setHex(lightCfg.cycTint);
      cycUniforms.uGlowColor.value.setHex(lightCfg.glowColor);
      cycUniforms.uGlowIntensity.value = lightCfg.glowIntensity;
      scene.background = new THREE.Color(0x090707);
      ensureParticles(s.particles || "motes");
    } else {
      scene.background = new THREE.Color(0x050303);
      ensureParticles("none");
    }
    shadowFloor.visible = false;
    beamGroup.visible = false;
    waterOverlay.visible = false;
    STAGE_GROUP.visible = false;
    return;
  }

  const csTex = s.cutscene
    ? (texCache.get(`assets/cutscenes/${s.cutscene}.jpg`) || texCache.get(`assets/cutscenes/${s.cutscene}.png`))
    : resolveInsertTex(s.insert);
  activeIsCutscene = Boolean(csTex);

  if (activeIsCutscene) {
    cyclorama.visible = false;
    shadowFloor.visible = false;
    beamGroup.visible = false;
    waterOverlay.visible = false;
    STAGE_GROUP.visible = false;
    scene.background = null;
    cutsceneUniforms.uMap.value = csTex;
    cutsceneUniforms.uTint.value.setHex(lightCfg.cycTint);
    cutsceneUniforms.uGlowColor.value.setHex(lightCfg.glowColor);
    cutsceneUniforms.uGlowIntensity.value = lightCfg.glowIntensity * 0.75;
    ensureParticles(s.particles || "motes");
    if (typeof gsap !== "undefined" && Array.isArray(s.beats) && s.beats.length > 0) {
      activeMacroTl = buildSceneMacroTimeline(gsap, s, {
        getActor: () => null,
        propRig: null,
        vfx: vfxSystem,
        cameraRig
      });
    }
    return;
  }

  scene.background = new THREE.Color(0x090707);
  shadowFloor.visible = true;
  beamGroup.visible = true;
  STAGE_GROUP.visible = true;

  const bgTex = texCache.get(`assets/bgs/${s.bg}.jpg`);
  cyclorama.visible = Boolean(bgTex);
  if (bgTex) {
    cycUniforms.uMap.value = bgTex;
  }
  cycUniforms.uTint.value.setHex(lightCfg.cycTint);
  cycUniforms.uGlowColor.value.setHex(lightCfg.glowColor);
  cycUniforms.uGlowIntensity.value = lightCfg.glowIntensity;

  shadowLight.position.set(...lightCfg.shadowDir);
  beamGroup.children.forEach((b) => b.material.color.setHex(lightCfg.rimColor));

  waterOverlay.visible = !!s.water;
  ensureParticles(s.particles || "motes");

  // Crowds in rear left/right wings (receded with lower exposure + depth fog!)
  if (s.crowd && MERGED_CROWDS[s.crowd]) {
    let ci = 0;
    for (const c of MERGED_CROWDS[s.crowd]) {
      const cUrl = c.file || `assets/chars/${c.id}.png`;
      const t = texCache.get(cUrl);
      if (!t) continue;
      const st = createStandee(t, 2.22 * (c.sc ?? 0.9), c.opacity ?? 0.92, lightCfg, {
        isCrowd: true,
        tint: c.tint,
        noFog: s.noFog === true,
        phase: ci * 1.7
      });
      st.grp.position.set(c.x, c.y || 0, c.z);
      st.mesh.renderOrder = Math.round((c.z + 10) * 100);
      if (c.flip) {
        st.mesh.scale.x = -1;
        st.mat.uniforms.uFlipX.value = -1.0;
      }
      STAGE_GROUP.add(st.grp);
      crowdStandees.push(st);
      ci++;
    }
  }

  // Hero Prop
  if (s.prop && MERGED_PROPS[s.prop]) {
    const cfg = MERGED_PROPS[s.prop];
    const pUrl = cfg.file || `assets/props/prop-${s.prop}.png`;
    const pTex = texCache.get(pUrl);
    if (pTex) {
      const pSt = createStandee(pTex, cfg.h, cfg.opacity ?? 1.0, lightCfg, {
        isProp: true,
        tint: cfg.tint,
        noFog: s.noFog === true
      });
      pSt.grp.position.set(...cfg.pos);
      pSt.mesh.renderOrder = Math.round((cfg.pos[2] + 10) * 100);
      if (cfg.noShadow || cfg.rock || cfg.bob) {
        pSt.disc.visible = false;
        pSt.mesh.castShadow = false;
      }
      STAGE_GROUP.add(pSt.grp);
      STAGE_GROUP.userData.propObj = { ...pSt, cfg };
    }
  }

  // Optional Foreground Parallax Props
  if (Array.isArray(s.fgProps)) {
    for (const fg of s.fgProps) {
      const fgUrl = resolveFgPropFile(fg);
      if (!fgUrl) continue;
      const fgTex = texCache.get(fgUrl);
      if (!fgTex) continue;
      const baseCfg = (fg.prop && MERGED_PROPS[fg.prop]) ? MERGED_PROPS[fg.prop] : {};
      const fgH = fg.h ?? baseCfg.h ?? 1.6;
      const fgPos = fg.pos || baseCfg.pos || [0, 0, 2.0];
      const fgOpacity = fg.opacity ?? 1.0;
      const fgSt = createStandee(fgTex, fgH, fgOpacity, lightCfg, {
        isProp: true,
        tint: fg.tint,
        noFog: s.noFog === true
      });
      fgSt.grp.position.set(fgPos[0], fgPos[1], fgPos[2]);
      fgSt.mesh.renderOrder = Math.round((fgPos[2] + 10) * 100);
      if (fg.flip) {
        fgSt.mesh.scale.x = -1;
        fgSt.mat.uniforms.uFlipX.value = -1.0;
      }
      fgSt.disc.visible = false;
      fgSt.mesh.castShadow = false;
      STAGE_GROUP.add(fgSt.grp);
    }
  }

  // Foreground Cast Standees
  let ai = 0;
  for (const ch of s.cast || []) {
    const key = ch.key || ch.id;
    const baseTex =
      texCache.get(`assets/chars/${ch.id}_idle.png`) ||
      texCache.get(`assets/chars/${ch.id}.png`);
    if (!baseTex) continue;
    const charPoseMeta = (STORY.poseMeta && STORY.poseMeta[ch.id]) || null;
    const hM = ch.h || (ch.scale ? 2.42 * ch.scale : 2.42);
    const st = createStandee(baseTex, hM, 1.0, lightCfg, {
      tint: ch.tint,
      noFog: s.noFog === true,
      phase: ai * 2.1 + 0.5,
      v3Baseline: Boolean(charPoseMeta)
    });
    if (ch.noShadow) { st.disc.visible = false; st.mesh.castShadow = false; }
    const pos = ch.pos || [0, 0, 0.25];
    st.grp.position.set(pos[0], pos[1], pos[2]);
    st.mesh.renderOrder = Math.round((pos[2] + 10) * 100);
    STAGE_GROUP.add(st.grp);
    const animState = createRigAnimState("idle", charPoseMeta || DEFAULT_POSE_META);
    actorEntries.set(key, {
      standee: st,
      spec: ch,
      basePos: pos,
      poseMeta: charPoseMeta || DEFAULT_POSE_META,
      animState,
      hasPose(pName) {
        if (!pName || pName === "default" || pName === "idle") return true;
        return texCache.has(`assets/chars/${ch.id}_${pName}.png`);
      },
      curTexUrl: texCache.has(`assets/chars/${ch.id}_idle.png`) ? `assets/chars/${ch.id}_idle.png` : `assets/chars/${ch.id}.png`
    });
    ai++;
  }

  // Compile v3 beats[] (ACTION_MACROS, swapPose, camera modifiers) into a deterministic GSAP Nested Timeline
  if (typeof gsap !== "undefined" && Array.isArray(s.beats) && s.beats.length > 0) {
    const propObj = STAGE_GROUP.userData.propObj;
    const propRig = propObj
      ? {
          basePos: [...(propObj.cfg?.pos || [0, 0, 0.72])],
          animState: { active: 0, x: propObj.cfg?.pos?.[0] || 0, y: propObj.cfg?.pos?.[1] || 0, z: propObj.cfg?.pos?.[2] || 0.72, rotZ: 0 }
        }
      : null;
    if (propObj && propRig) propObj.animState = propRig.animState;

    activeMacroTl = buildSceneMacroTimeline(gsap, s, {
      getActor(idOrIdx) {
        if (typeof idOrIdx === "number") {
          const vals = [...actorEntries.values()];
          return vals[idOrIdx] || null;
        }
        return actorEntries.get(idOrIdx) || [...actorEntries.values()].find((e) => e.spec.id === idOrIdx) || null;
      },
      propRig,
      vfx: vfxSystem,
      cameraRig
    });
  }
}

function renderAt(rawT, force = false) {
  const t = Math.max(0, Math.min(STORY.dur || 300, Number(rawT) || 0));
  latestRequestedT = t;
  if (!texturesReady) return;
  if (!force && Math.abs(t - lastRenderedT) < 0.0001) return;
  lastRenderedT = t;

  const found = findAt(STORY.scenes || [], t);
  if (!found) return;
  const { item: s, idx } = found;

  if (idx !== activeSceneIdx) {
    activeSceneIdx = idx;
    mountScene(s);
  }

  const lightCfg = LIGHTING[s.light] || LIGHTING.day;
  const flicker = 1.0 + Math.sin(t * 5.7) * lightCfg.flickerAmp * 0.6 + Math.sin(t * 11.3) * lightCfg.flickerAmp * 0.4;
  cycUniforms.uFlicker.value = flicker;

  // Animate 3D Water & Feathered Volumetric Cones deterministically
  waterUniforms.uTime.value = t;
  beamGroup.children.forEach((b, bi) => {
    const baseOp = (s.light === "night" || s.light === "storm" || s.light === "underwater") ? 0.05 : 0.11;
    b.material.opacity = baseOp + Math.sin(t * 0.7 + bi) * 0.025;
  });
  updateParticles(t);

  if (activeMacroTl) {
    activeMacroTl.time(Math.max(0, t - s.start), false);
  }
  vfxSystem.sync();

  if (activeIsVideoCutscene) {
    renderer.clear();
    renderer.render(scene, camera);
    return;
  }

  if (activeIsCutscene) {
    const p = easeIO((t - s.start) / Math.max(0.1, s.end - s.start));
    const camMode = s.cutsceneCam || s.insertCam || "push-in";
    let sc = 1.06 + 0.11 * p;
    let panX = 0;
    let panY = -0.015 * p;
    if (camMode === "pull-out") {
      sc = 1.17 - 0.11 * p;
      panY = -0.015 * (1 - p);
    } else if (camMode === "pan-right") {
      sc = 1.12;
      panX = -0.045 + 0.09 * p;
      panY = 0;
    } else if (camMode === "pan-left") {
      sc = 1.12;
      panX = 0.045 - 0.09 * p;
      panY = 0;
    } else if (camMode === "tilt-down") {
      sc = 1.14;
      panY = 0.038 - 0.076 * p;
    } else if (camMode === "tilt-up") {
      sc = 1.14;
      panY = -0.038 + 0.076 * p;
    } else if (camMode === "ken-burns-left") {
      sc = 1.06 + 0.10 * p;
      panX = 0.035 - 0.07 * p;
      panY = -0.01 * p;
    } else if (camMode === "ken-burns-right") {
      sc = 1.06 + 0.10 * p;
      panX = -0.035 + 0.07 * p;
      panY = -0.01 * p;
    } else if (camMode === "dramatic-zoom") {
      sc = 1.05 + 0.16 * p;
      panY = -0.02 * p;
    }
    const cr = cameraRig.state;
    sc += Math.max(0, -(cr.fovDelta || 0) * 0.015);
    panX += (cr.shakeX || 0) * 0.045;
    panY += (cr.shakeY || 0) * 0.045;
    cutsceneUniforms.uScale.value = sc;
    cutsceneUniforms.uPan.value.set(panX, panY);
    cutsceneUniforms.uFlicker.value = flicker;
    camera.position.set(0, 1.48, 6.4);
    camera.fov = 36;
    camera.updateProjectionMatrix();
    camera.lookAt(0, 1.36, -0.6);
  } else {

  // Update rear crowds' living shader time & flicker
  for (const cSt of crowdStandees) {
    cSt.mat.uniforms.uTime.value = t;
    cSt.mat.uniforms.uFlicker.value = flicker;
  }

  // Animate 3D Hero Prop
  const propObj = STAGE_GROUP.userData.propObj;
  const boatRockY = Math.sin(t * 1.9) * 0.035;
  if (propObj) {
    const { grp, mesh, mat, cfg } = propObj;
    mat.uniforms.uTime.value = t;
    mat.uniforms.uFlicker.value = flicker;
    if (propObj.animState && propObj.animState.active > 0.5) {
      grp.position.set(propObj.animState.x, propObj.animState.y, propObj.animState.z);
      grp.rotation.z = propObj.animState.rotZ || 0;
    } else if (cfg.rock) {
      grp.position.y = cfg.pos[1] + boatRockY;
      grp.rotation.z = Math.sin(t * 1.5) * 0.025;
    } else if (cfg.bob) {
      grp.position.y = cfg.pos[1] + Math.abs(Math.sin(t * 2.5)) * 0.16;
      grp.rotation.z = Math.cos(t * 2.5) * 0.07;
    }
    mesh.renderOrder = Math.round((grp.position.z + 10) * 100);
  }

  // Update Every Cast Member Deterministically
  for (const [, entry] of actorEntries.entries()) {
    const { standee, spec } = entry;
    const u = standee.mat.uniforms;
    u.uTime.value = t;
    u.uFlicker.value = flicker;

    const actions = spec.actions && spec.actions.length ? spec.actions : [{ at: s.start, anim: "idle" }];
    let beat = actions[0];
    for (let i = 0; i < actions.length; i++) {
      if (t >= actions[i].at) beat = actions[i];
    }

    const enterAt = spec.enterAt !== undefined ? spec.enterAt : s.start;
    if (t < enterAt) {
      standee.grp.visible = false;
      continue;
    }
    standee.grp.visible = true;
    const enterAlpha = enterAt > s.start ? Math.min(1, (t - enterAt) / 0.55) : 1;

    // Texture Pose Swap (supports v2 actions[].pose AND v3 swapPose/ACTION_MACROS + auto-fallback to idle)
    const activePose = (entry.animState && entry.animState.pose && entry.animState.pose !== "idle")
      ? entry.animState.pose
      : (beat.pose && beat.pose !== "default" ? beat.pose : null);
    const texFile = activePose
      ? `assets/chars/${spec.id}_${activePose}.png`
      : (texCache.has(`assets/chars/${spec.id}_idle.png`) ? `assets/chars/${spec.id}_idle.png` : `assets/chars/${spec.id}.png`);
    if (entry.curTexUrl !== texFile) {
      const newTex =
        texCache.get(texFile) ||
        texCache.get(`assets/chars/${spec.id}_idle.png`) ||
        texCache.get(`assets/chars/${spec.id}.png`);
      if (newTex) {
        u.uMap.value = newTex;
        const img = newTex.image;
        if (img && img.width && img.height) u.uTexel.value.set(1 / img.width, 1 / img.height);
        standee.mesh.customDepthMaterial.map = newTex;
        standee.mesh.customDepthMaterial.needsUpdate = true;
        entry.curTexUrl = texFile;
      }
    }

    const basePos = spec.pos || [0, 0, 0.25];
    let px = basePos[0], py = basePos[1], pz = basePos[2];
    if (beat.fromPos && beat.toPos) {
      const mDur = Math.max(0.2, beat.moveDur || 3.0);
      const frac = easeIO((t - beat.at) / mDur);
      px = beat.fromPos[0] + (beat.toPos[0] - beat.fromPos[0]) * frac;
      py = beat.fromPos[1] + (beat.toPos[1] - beat.fromPos[1]) * frac;
      pz = beat.fromPos[2] + (beat.toPos[2] - beat.fromPos[2]) * frac;
    } else if (beat.pos) {
      [px, py, pz] = beat.pos;
    }

    // Ride 3D boat/vessel motion if aboard: clip cleanly below keel via shader uniform
    if (spec.onBoat && propObj && (propObj.cfg.clipKeelY !== undefined || s.prop === "boat-river")) {
      const keelY = propObj.cfg.clipKeelY ?? 0.52;
      const deckY = propObj.cfg.deckY ?? 0.42;
      pz = propObj.grp.position.z - 0.22;
      py = deckY + boatRockY;
      standee.disc.visible = false;
      standee.mesh.castShadow = false;
      u.uUseClip.value = 1.0;
      u.uClipY.value = keelY + boatRockY;
    } else {
      standee.disc.visible = !spec.noShadow;
      standee.mesh.castShadow = false;
      u.uUseClip.value = 0.0;
    }

    // Organic Living Motion (vertex-deformed upper body + grounded feet, ZERO rubbery bouncing!)
    const anim = beat.anim || "idle";
    const age = Math.max(0, t - beat.at);
    const beatBlend = easeIO(Math.min(1, age / 0.45));

    let moveEnv = 0;
    if (beat.fromPos && beat.toPos) {
      const mDur = Math.max(0.2, beat.moveDur || 3.0);
      const elapsed = t - beat.at;
      if (elapsed >= 0 && elapsed < mDur) {
        const fadeIn = Math.min(1, elapsed / 0.25);
        const fadeOut = Math.min(1, (mDur - elapsed) / 0.35);
        moveEnv = Math.min(fadeIn, fadeOut);
      }
    } else if (anim === "walk") {
      moveEnv = 1;
    }

    let bobY = 0;
    let scX = 1;
    let scY = 1;
    let rotZ = 0;
    let bowAmt = 0;
    let swayAmp = 0.006;
    let breathAmp = 0.006;

    if (anim === "walk") {
      bobY = (0.5 - 0.5 * Math.cos(t * 4.8)) * 0.018 * moveEnv;
      rotZ = Math.sin(t * 2.4) * 0.010 * moveEnv;
      swayAmp = 0.006 + 0.006 * moveEnv;
      breathAmp = 0.006 + 0.003 * moveEnv;
    } else if (anim === "talk") {
      bobY = 0;
      swayAmp = 0.010;
      breathAmp = 0.009;
      bowAmt = (0.05 + 0.035 * Math.sin(t * 1.4)) * beatBlend;
    } else if (anim === "action") {
      bobY = 0;
      swayAmp = 0.012;
      breathAmp = 0.009;
      bowAmt = (0.10 + 0.045 * Math.sin(t * 1.7)) * beatBlend;
    } else if (anim === "talk-eager") {
      bobY = 0;
      swayAmp = 0.013;
      breathAmp = 0.010;
      bowAmt = (0.12 + 0.05 * Math.sin(t * 1.8)) * beatBlend;
    } else if (anim === "mock-laugh") {
      bobY = 0;
      rotZ = Math.sin(t * 2.1) * 0.011 * beatBlend;
      bowAmt = (-0.07 + 0.04 * Math.sin(t * 2.4)) * beatBlend;
      swayAmp = 0.011;
      breathAmp = 0.009;
    } else if (anim === "recoil") {
      bobY = 0;
      bowAmt = -0.24 * beatBlend;
      swayAmp = 0.008;
      breathAmp = 0.007;
      scY = 1 - 0.02 * beatBlend;
    } else if (anim === "plead") {
      bobY = 0;
      bowAmt = (0.28 + 0.03 * Math.sin(t * 1.3)) * beatBlend;
      swayAmp = 0.008;
      breathAmp = 0.008;
      scY = 1 - 0.025 * beatBlend;
    } else if (anim === "nod") {
      const nodPulse = age < 2.2
        ? Math.pow(Math.max(0, Math.sin(age * Math.PI * 0.95)), 1.6) * Math.max(0, 1 - age / 2.2)
        : 0;
      bobY = 0;
      bowAmt = 0.16 * nodPulse;
      swayAmp = 0.006;
      breathAmp = 0.007;
    } else if (anim === "bow") {
      bobY = 0;
      bowAmt = (0.45 + 0.03 * Math.sin(t * 1.2)) * beatBlend;
      scY = 1 - 0.03 * beatBlend;
      swayAmp = 0.005;
      breathAmp = 0.006;
    }

    const facing = (beat.flip !== undefined ? beat.flip : !!spec.flip) ? -1 : 1;
    const mAnim = entry.animState || { dx: 0, dy: 0, dz: 0, scaleX: 1, scaleY: 1, bowDelta: 0 };
    u.uFlipX.value = facing;
    u.uBowAmt.value = (bowAmt + (mAnim.bowDelta || 0)) * facing;
    u.uSwayAmp.value = swayAmp;
    u.uBreathAmp.value = breathAmp;
    u.uOpacity.value = enterAlpha;

    standee.grp.position.set(px + (mAnim.dx || 0), py + bobY + (mAnim.dy || 0), pz + (mAnim.dz || 0));
    standee.disc.position.y = 0.008 - bobY - (mAnim.dy || 0);
    standee.mesh.renderOrder = Math.round((pz + (mAnim.dz || 0) + 10) * 100);
    standee.mesh.scale.set(facing * scX * (mAnim.scaleX || 1), scY * (mAnim.scaleY || 1), 1);
    standee.mesh.rotation.z = rotZ;
    standee.discMat.opacity = 0.74 * enterAlpha;
  }

  // Calm Context-Synced Camera Glide + v3 Shot Presets + Deterministic CameraRig Modifiers
  const defaultMode = (s.shot && V3_SHOT_SET.has(s.shot)) ? s.shot : "wide";
  const track = s.camTrack && s.camTrack.length ? s.camTrack : [{ at: s.start, mode: defaultMode, drift: "in", dur: s.end - s.start }];
  let prevCue = track[0], curCue = track[0];
  for (let i = 0; i < track.length; i++) {
    if (t >= track[i].at) {
      prevCue = i > 0 ? track[i - 1] : track[i];
      curCue = track[i];
    }
  }
  const glideDur = curCue.cut ? 0.001 : (curCue.glide || 1.45);
  const glideP = easeIO((t - curCue.at) / glideDur);
  const stA = computeCameraState(prevCue, s, actorEntries, curCue.at);
  const stB = computeCameraState(curCue, s, actorEntries, t);

  const cr = cameraRig.state;
  camera.position.lerpVectors(stA.camPos, stB.camPos, glideP);
  camera.position.x += cr.dx;
  camera.position.y += cr.dy;
  camera.position.z = Math.min(8.2, Math.max(3.4, camera.position.z + cr.dz));
  const curLook = new THREE.Vector3().lerpVectors(stA.lookAt, stB.lookAt, glideP);
  curLook.x += cr.lookDx;
  curLook.y = Math.max(1.05, curLook.y + cr.lookDy);
  camera.fov = Math.max(24, Math.min(50, THREE.MathUtils.lerp(stA.fov, stB.fov, glideP) + cr.fovDelta));
  camera.updateProjectionMatrix();
  camera.lookAt(curLook);
  const baseRoll = THREE.MathUtils.lerp(stA.rollZ || 0, stB.rollZ || 0, glideP);
  if (Math.abs(baseRoll + cr.rollZ) > 0.0001) {
    camera.rotation.z += baseRoll + cr.rollZ;
  }
  cycUniforms.uBlur.value = THREE.MathUtils.lerp(stA.dofBlur, stB.dofBlur, glideP);
  }

  // Subtle opening / chapter title card
  if (titleEl) {
    if (s.title && t >= s.start + 0.35 && t <= s.end - 0.35) {
      const parts = String(s.title).split("|");
      if (titleEl.dataset.cur !== s.title) {
        titleEl.dataset.cur = s.title;
        titleEl.innerHTML = `${parts[0]}${parts[1] ? `<small>${parts[1]}</small>` : ""}`;
      }
      const inOp = Math.min(1, (t - (s.start + 0.35)) / 0.85);
      const outOp = Math.min(1, ((s.end - 0.35) - t) / 0.75);
      titleEl.style.opacity = String(Math.max(0, Math.min(inOp, outOp)).toFixed(3));
    } else {
      titleEl.style.opacity = "0";
    }
  }

  // Smooth Scene Fade-in / Fade-out & Dip-to-Black Transitions
  if (fadeEl) {
    let black = 0;
    const scenes = STORY.scenes || [];
    const nextScene = idx + 1 < scenes.length ? scenes[idx + 1] : null;
    if (s.fadeIn && t - s.start < 0.65) {
      black = Math.max(black, 1 - (t - s.start) / 0.65);
    }
    if (s.transition === "dip" && t - s.start < 0.35) {
      black = Math.max(black, 1 - (t - s.start) / 0.35);
    }
    if (s.transition === "crossfade" && t - s.start < 0.25) {
      black = Math.max(black, (1 - (t - s.start) / 0.25) * 0.45);
    }
    if (s.fadeOut && s.end - t < 0.75) {
      black = Math.max(black, 1 - (s.end - t) / 0.75);
    }
    if (nextScene && nextScene.transition === "dip" && s.end - t < 0.28) {
      black = Math.max(black, 1 - (s.end - t) / 0.28);
    }
    if (nextScene && nextScene.transition === "crossfade" && s.end - t < 0.25) {
      black = Math.max(black, (1 - (s.end - t) / 0.25) * 0.45);
    }
    fadeEl.style.opacity = String(Math.max(0, Math.min(1, black)).toFixed(3));
  }

  if (activeIsCutscene) {
    renderer.clear();
    renderer.render(cutsceneScene, orthoCam);
    renderer.clearDepth();
    renderer.render(scene, camera);
  } else {
    renderer.clear();
    renderer.render(scene, camera);
  }
}

// Preload ALL Textures referenced by STORY_HD2D before buildReady resolves
const initPromise = (async () => {
  const urls = new Set();
  for (const s of STORY.scenes || []) {
    if (s.bg) urls.add(`assets/bgs/${s.bg}.jpg`);
    if (s.cutscene) urls.add(`assets/cutscenes/${s.cutscene}.jpg`);
    if (s.insert) {
      urls.add(`assets/inserts/${s.insert}.jpg`);
      urls.add(`assets/inserts/${s.insert}.png`);
    }
    if (s.prop && MERGED_PROPS[s.prop]) {
      urls.add(MERGED_PROPS[s.prop].file || `assets/props/prop-${s.prop}.png`);
    }
    if (s.crowd && MERGED_CROWDS[s.crowd]) {
      for (const c of MERGED_CROWDS[s.crowd]) {
        urls.add(c.file || `assets/chars/${c.id}.png`);
      }
    }
    if (Array.isArray(s.fgProps)) {
      for (const fg of s.fgProps) {
        const fgUrl = resolveFgPropFile(fg);
        if (fgUrl) urls.add(fgUrl);
      }
    }
    for (const ch of s.cast || []) {
      urls.add(`assets/chars/${ch.id}.png`);
      if (STORY.poseMeta && STORY.poseMeta[ch.id]) {
        for (const pName of Object.keys(STORY.poseMeta[ch.id])) {
          urls.add(`assets/chars/${ch.id}_${pName}.png`);
        }
      }
      for (const act of ch.actions || []) {
        if (act.pose && act.pose !== "default") urls.add(`assets/chars/${ch.id}_${act.pose}.png`);
      }
    }
    for (const b of s.beats || []) {
      if (b && b.pose && b.actor) urls.add(`assets/chars/${b.actor}_${b.pose}.png`);
    }
  }
  await Promise.all([...urls].map((u) => loadTex(u)));
  texturesReady = true;
  activeSceneIdx = -1;
  lastRenderedT = -999;
  renderAt(latestRequestedT, true);
})();

window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady["hd2d"] = initPromise;

window.addEventListener("hf-seek", (e) => {
  renderAt(e?.detail?.time ?? 0);
});

if (typeof gsap !== "undefined") {
  const state = { t: 0 };
  const tl = gsap.timeline({ paused: true });
  tl.to(state, { t: STORY.dur || 300, duration: STORY.dur || 300, ease: "none", onUpdate: () => renderAt(state.t) }, 0);
  window.__timelines = window.__timelines || {};
  window.__timelines["main"] = tl;
}
