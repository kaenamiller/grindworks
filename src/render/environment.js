// Sun-drenched cyber-plaza yard + bright district skyline. Procedural canvas textures, JSR-style daylight.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H } from '../config.js';
import { toon } from './toon.js';
import { PostComposer } from './postprocess.js';
import { getTerrain, buildTerrainMeshes, waterRects, shoreSegments, WATER_Y, SEABED, RIM_Y } from '../world/terrain.js';
import {
  concrete, graffitiTag, poster, chainLink, material, flat, corrugated,
  smokePuff, rippleRing, paintTag, drawBillboard, drawNeon,
} from './textures.js';

const _d = new THREE.Object3D();
const _c = new THREE.Color();

const ENV = {
  skyTop: 0x1f7ae0,   // rich cerulean / cobalt zenith
  skyMid: 0x58b8ff,   // vivid sky blue
  skyLow: 0xffe9b8,   // warm sunlit cream-gold horizon
  fog: 0xb8dcff,      // soft bright cyan-lavender distance haze
  sun: 0xfff4d6,      // warm bright sunlight
  hemiSky: 0xd8efff,
  hemiGnd: 0x6e7898,
  sodium: 0xffb024,
  sunI: 2.2,
  hemiI: 1.85,
  ambI: 0.35,
};


function rand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function xfBox(w, h, d, x, y, z, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function merge(geos) {
  const list = geos.filter(Boolean);
  if (!list.length) return null;
  return mergeGeometries(list, false);
}

function add(scene, mesh, { cast = false, receive = false } = {}) {
  if (!mesh) return null;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  scene.add(mesh);
  return mesh;
}

function meshOf(geos, mat) {
  const g = merge(geos);
  return g ? new THREE.Mesh(g, mat) : null;
}

function instanced(geo, mat, poses, { shadows = true } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, poses.length);
  const d = new THREE.Object3D();
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i];
    d.position.set(p.x, p.y, p.z);
    d.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
    d.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (p.color) mesh.setColorAt(i, p.color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// Vertex-colour + atlas helpers: lets whole districts of coloured decor collapse into one draw call.
// ---------------------------------------------------------------------------------------------
const INK = '#1b1230';
const PAL = {
  white: '#f4f1ea', cream: '#e2ddd2', cream2: '#d6d2c8', slate: '#7f8fb0', slateD: '#5a6a90', ink: INK,
  cyan: '#18d8ff', yellow: '#ffd624', coral: '#ff3b7f', lime: '#a6f226', cobalt: '#2e6bff',
  tangerine: '#ff7a1a', violet: '#8a4bff', mint: '#3ee0b0', silver: '#c9d2e0', glass: '#6f9fe0',
  sky: '#a8d8ff', pcoral: '#ff9ab4', pmint: '#a6f0d6', plav: '#c4b8ff', pyellow: '#fff0a0',
};
const SUN_V = new THREE.Vector3(-90, 72, 48).normalize();
const CEL_SHADE = new THREE.Color().setRGB(0.608, 0.659, 0.847); // matches toon.js uCelShadow

/**
 * Tag a geometry with a flat vertex colour. With `bake`, faces turned away from the sun get the
 * periwinkle cel shadow baked in (for unlit MeshBasic scenery). Returns a non-indexed geometry.
 */
function vc(geo, color, bake = false) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const n = g.attributes.normal;
  const cnt = g.attributes.position.count;
  const arr = new Float32Array(cnt * 3);
  const base = new THREE.Color(color);
  const dark = base.clone().multiply(CEL_SHADE);
  const top = base.clone().lerp(new THREE.Color(1, 1, 1), 0.06);
  for (let i = 0; i < cnt; i++) {
    let c = base;
    if (bake) {
      const ny = n.getY(i);
      const dot = n.getX(i) * SUN_V.x + ny * SUN_V.y + n.getZ(i) * SUN_V.z;
      c = ny > 0.6 ? top : (dot > 0.08 ? base : dark);
    }
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.clearGroups();
  return g;
}

function vBox(w, h, d, x, y, z, color, bake = false, ry = 0) {
  return vc(xfBox(w, h, d, x, y, z, ry), color, bake);
}

let _vcFlat = null, _vcToon = null;
function vcFlatMat() {
  if (!_vcFlat) _vcFlat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
  return _vcFlat;
}
function vcToonMat() {
  if (!_vcToon) _vcToon = toon(0xffffff, { vertexColors: true, roughness: 0.55, metalness: 0.2, wear: 0, grime: 0.05 });
  return _vcToon;
}

/** Box whose UVs repeat every `tile` world units (so tileable canvas maps don't smear). */
function tiledBox(w, h, d, x, y, z, tile, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
    }
  }
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/** Plane mapped to a pixel rect of an atlas canvas (W×H), facing +Z then rotated by ry. */
function atlasPlane(w, h, rect, W, H, x, y, z, ry = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  const [px, py, pw, ph] = rect;
  const u0 = px / W, u1 = (px + pw) / W, v1 = 1 - py / H, v0 = 1 - (py + ph) / H;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) < 0.5 ? u0 : u1, uv.getY(i) < 0.5 ? v0 : v1);
  }
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function atlasTex(c, { srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const faceOrigin = (x, z) => Math.atan2(-x, -z);

// Billboard atlas: 2 × 5 panels of 512×192 (rooftop boards, banners, viaduct hangers).
const BB_W = 1024, BB_H = 1024, BB_PW = 512, BB_PH = 192;
const BB_PANELS = [
  ['GRIND', { bg: PAL.cobalt, fg: '#ffffff', accent: PAL.yellow }],
  ['FLOW', { bg: PAL.coral, fg: '#ffffff', accent: PAL.cyan }],
  ['CYBER', { bg: INK, fg: PAL.cyan, accent: PAL.coral }],
  ['WORKS', { bg: PAL.yellow, fg: '#ffffff', accent: PAL.coral }],
  ['', { bg: PAL.yellow, accent: INK, style: 'chevron' }],
  ['', { bg: '#ffffff', accent: PAL.cobalt, fg: PAL.yellow, style: 'stripes' }],
  ['GRINDWORKS', { bg: PAL.mint, fg: '#ffffff', accent: PAL.violet }],
  ['', { bg: PAL.cyan, accent: '#ffffff', style: 'chevron' }],
  ['PLAZA', { bg: PAL.violet, fg: PAL.yellow, accent: PAL.coral }],
  ['>>>', { bg: PAL.tangerine, fg: '#ffffff', accent: PAL.yellow }],
];
let _bbAtlas = null;
function billboardAtlas() {
  if (_bbAtlas) return _bbAtlas;
  const c = document.createElement('canvas');
  c.width = BB_W; c.height = BB_H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, BB_W, BB_H);
  BB_PANELS.forEach(([text, o], i) => drawBillboard(g, (i % 2) * BB_PW, Math.floor(i / 2) * BB_PH, BB_PW, BB_PH, text, o));
  _bbAtlas = atlasTex(c);
  return _bbAtlas;
}
const bbRect = (i) => [(i % 2) * BB_PW + 3, Math.floor(i / 2) * BB_PH + 3, BB_PW - 6, BB_PH - 6];
function bbPlane(i, w, h, x, y, z, ry) {
  return atlasPlane(w, h, bbRect(i), BB_W, BB_H, x, y, z, ry);
}

// Mural atlas (1024²): 4 wide murals 512×256, 8 tags 256×128, 5 gig posters 204×256.
const MU = 1024;
const MURALS = [
  ['GRIND', PAL.coral, [PAL.cyan, PAL.yellow, PAL.violet]],
  ['FLOW', PAL.cyan, [PAL.coral, PAL.lime, PAL.cobalt]],
  ['CYBER', PAL.lime, [PAL.violet, PAL.cyan, PAL.coral]],
  ['WORKS', PAL.yellow, [PAL.cobalt, PAL.coral, PAL.mint]],
];
const TAGS = [
  ['SCAB', PAL.coral], ['NULL', PAL.cyan], ['GG', PAL.yellow], ['NOBOSS', PAL.lime],
  ['SHIFT', PAL.tangerine], ['JAM', PAL.violet], ['RIDE', PAL.mint], ['ZOOM', PAL.cobalt],
];
const muralRect = (i) => [(i % 2) * 512 + 2, Math.floor(i / 2) * 256 + 2, 508, 252];
const tagRect = (i) => [(i % 4) * 256, 512 + Math.floor(i / 4) * 128, 256, 128];
const posterRect = (i) => [i * 204 + 2, 768, 200, 254];

function drawMural(g, x, y, w, h, text, color, bgs, seed) {
  const r = rand(seed * 7 + 3);
  g.save();
  g.beginPath();
  // blobby wildstyle backdrop with an irregular, painted edge
  const cx = x + w / 2, cy = y + h / 2;
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const rr = 0.86 + r() * 0.12;
    const px = cx + Math.cos(a) * (w / 2 - 6) * rr, py = cy + Math.sin(a) * (h / 2 - 6) * rr;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath();
  g.fillStyle = bgs[0];
  g.fill();
  g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
  g.clip();
  // diagonal colour slabs, sunburst, dots
  g.fillStyle = bgs[1];
  g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.75, y); g.lineTo(x + w * 0.2, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
  g.fillStyle = bgs[2];
  g.beginPath(); g.arc(x + w * (0.72 + r() * 0.1), y + h * 0.42, h * 0.34, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let k = 0; k < 40; k++) { g.beginPath(); g.arc(x + r() * w, y + r() * h, 2 + r() * 5, 0, Math.PI * 2); g.fill(); }
  g.restore();
  g.save();
  g.translate(cx, cy + 6);
  g.rotate((r() - 0.5) * 0.12);
  g.font = '900 120px Impact, "Arial Black", sans-serif';
  const tw = g.measureText(text).width;
  paintTag(g, text, { size: Math.min(128, 128 * (w * 0.78) / Math.max(1, tw)), color, seed, accent: bgs[2] === color ? PAL.yellow : bgs[2] });
  g.restore();
}

let _muAtlas = null;
function muralAtlas() {
  if (_muAtlas) return _muAtlas;
  const c = document.createElement('canvas');
  c.width = c.height = MU;
  const g = c.getContext('2d');
  g.clearRect(0, 0, MU, MU);
  MURALS.forEach(([t, col, bgs], i) => { const [x, y] = muralRect(i); drawMural(g, x - 2, y - 2, 512, 256, t, col, bgs, i + 1); });
  TAGS.forEach(([t, col], i) => { const [x, y, w, h] = tagRect(i); g.drawImage(graffitiTag(t, { color: col, seed: 10 + i }).image, x, y, w, h); });
  for (let i = 0; i < 5; i++) { const [x, y, w, h] = posterRect(i); g.drawImage(poster(i + 1).image, x, y, w, h); }
  _muAtlas = atlasTex(c);
  return _muAtlas;
}

// Neon atlas (1024×512): glowing tube lettering + solid LED strip swatches.
const NE_W = 1024, NE_H = 512;
const NEON = {
  grindworks: [0, 0, 1024, 128],
  arrows: [0, 128, 512, 128],
  flow: [512, 128, 512, 128],
  grind: [0, 256, 512, 128],
  plaza: [512, 256, 512, 128],
  stripCyan: [8, 400, 240, 48],
  stripCoral: [264, 400, 240, 48],
  stripYellow: [520, 400, 240, 48],
  stripLime: [776, 400, 240, 48],
};
let _neAtlas = null;
function neonAtlas() {
  if (_neAtlas) return _neAtlas;
  const c = document.createElement('canvas');
  c.width = NE_W; c.height = NE_H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, NE_W, NE_H);
  const n = (k, text, col) => { const [x, y, w, h] = NEON[k]; drawNeon(g, x, y, w, h, text, col); };
  n('grindworks', 'GRINDWORKS', PAL.cyan);
  n('arrows', '>>>>', PAL.yellow);
  n('flow', 'FLOW', PAL.coral);
  n('grind', 'GRIND', PAL.lime);
  n('plaza', 'PLAZA', PAL.cyan);
  const s = (k, col) => { const [x, y, w, h] = NEON[k]; g.fillStyle = col; g.fillRect(x - 8, y - 16, w + 16, h + 32); };
  s('stripCyan', PAL.cyan); s('stripCoral', PAL.coral); s('stripYellow', PAL.yellow); s('stripLime', PAL.lime);
  _neAtlas = atlasTex(c);
  return _neAtlas;
}
let _neMat = null;
function neonMat() {
  if (!_neMat) {
    _neMat = new THREE.MeshBasicMaterial({
      map: neonAtlas(), color: new THREE.Color(1.7, 1.7, 1.7), toneMapped: false,
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    });
  }
  return _neMat;
}
function neonPlane(k, w, h, x, y, z, ry = 0) {
  return atlasPlane(w, h, NEON[k], NE_W, NE_H, x, y, z, ry);
}
function neonMesh(geos) {
  const m = meshOf(geos, neonMat());
  if (m) { m.userData.noOutline = true; m.renderOrder = 2; }
  return m;
}

function makeSky() {
  const geo = new THREE.SphereGeometry(1100, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(ENV.skyTop) },
      mid: { value: new THREE.Color(ENV.skyMid) },
      low: { value: new THREE.Color(ENV.skyLow) },
      fogC: { value: new THREE.Color(ENV.fog) },
      sunDir: { value: new THREE.Vector3(-0.72, 0.42, 0.35).normalize() },
      sunCol: { value: new THREE.Color(ENV.sun) },
      uTime: { value: 0 },
      uRain: { value: 0 },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 top, mid, low, fogC, sunDir, sunCol; uniform float uTime, uRain; varying vec3 vDir;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * vnoise(p); p = p * 2.07 + vec2(1.7, 9.2); a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = mix(low, mid, smoothstep(-0.02, 0.2, h));
        c = mix(c, top, smoothstep(0.18, 0.75, h));
        // --- geometric cel sun halo (stepped glow bands, rings, hex ring, rays) ---
        float sun = max(0.0, dot(d, sunDir));
        float front = step(0.0, dot(d, sunDir));
        vec3 T = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));
        vec3 B = cross(T, sunDir);
        vec2 sp = vec2(dot(d, T), dot(d, B));
        float rr = length(sp);
        float clear = 1.0 - uRain;
        c += sunCol * front * clear * (step(rr, 0.13) * 0.14 + step(rr, 0.22) * 0.06);
        c += sunCol * front * clear * (1.0 - smoothstep(0.003, 0.006, abs(rr - 0.13))) * 0.28;
        c += sunCol * front * clear * (1.0 - smoothstep(0.0015, 0.0035, abs(rr - 0.22))) * 0.16;
        vec2 ap = abs(sp);
        float hex = max(ap.x * 0.866 + ap.y * 0.5, ap.y);
        c += sunCol * front * clear * (1.0 - smoothstep(0.002, 0.0045, abs(hex - 0.3))) * 0.12;
        float ang = atan(sp.y, sp.x);
        float rays = step(0.86, fract(ang * 1.909859 + 0.25)) * step(0.22, rr) * (1.0 - smoothstep(0.26, 0.5, rr));
        c += sunCol * front * clear * rays * 0.07;
        c += sunCol * pow(sun, 4.0) * 0.08;
        c += sunCol * smoothstep(0.9965, 0.998, sun) * 2.4;   // crisp sun disc (blooms)
        // --- cel cumulus ---
        vec3 cLit = mix(vec3(1.0, 0.995, 0.975), vec3(0.78, 0.8, 0.86), uRain);
        vec3 cShd = mix(mix(vec3(0.80, 0.84, 0.99), mid, 0.14), vec3(0.55, 0.58, 0.68), uRain);
        // horizon band: puffy silhouettes stacked on the skyline
        vec2 hz = normalize(d.xz + vec2(1e-5));
        float bump = fbm(hz * 2.4 + 4.0);
        float puff = vnoise(hz * 19.0) * 0.03 + vnoise(hz * 41.0) * 0.012;
        float topH = -0.04 + bump * 0.32 + puff;
        float band = smoothstep(topH + 0.003, topH - 0.003, h) * smoothstep(-0.06, 0.0, h);
        float shLine = topH * 0.42 + vnoise(hz * 11.0) * 0.025;
        vec3 bandC = mix(cShd, cLit, step(shLine, h));
        bandC = mix(bandC, cLit * 1.04, (1.0 - smoothstep(0.0, 0.012, topH - h)) * 0.6);
        c = mix(c, bandC, band);
        // high drifting puffs on a flattened dome
        vec2 uv = d.xz / (h + 0.22) + vec2(uTime * 0.006, uTime * 0.002);
        float n = fbm(uv * 0.85 + vec2(3.0, 1.0));
        float m = smoothstep(0.585, 0.595, n) * smoothstep(0.05, 0.16, h) * (1.0 - smoothstep(0.34, 0.6, h));
        vec2 sxz = normalize(sunDir.xz);
        float n2 = fbm((uv + sxz * 0.09) * 0.85 + vec2(3.0, 1.0));
        vec3 puffC = mix(cShd, cLit, step(n2, n + 0.02));
        c = mix(c, puffC, m * (1.0 - band));
        float haze = smoothstep(0.1, -0.06, h);
        c = mix(c, fogC, haze * 0.85);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

// ---------- open-air terrain, water, outer land ----------
const OUTER = 1800;
const SHADOW_HALF = 70, SHADOW_DIST = 170;

function addLights(scene) {
  const hemi = new THREE.HemisphereLight(ENV.hemiSky, ENV.hemiGnd, ENV.hemiI);
  scene.add(hemi);
  const fill = new THREE.AmbientLight(0xd8d0ff, ENV.ambI);
  scene.add(fill);
  const sun = new THREE.DirectionalLight(ENV.sun, ENV.sunI);
  sun.position.copy(SUN_V).multiplyScalar(SHADOW_DIST);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // ~140 m frustum that follows the camera (see followShadow in buildEnvironment)
  const sc = sun.shadow.camera;
  sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF;
  sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF;
  sc.near = 1; sc.far = SHADOW_DIST + 160;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);
  return sun;
}

function groundMaterial() {
  const tex = concrete({ seed: 31, stains: true, cracks: true }).clone();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return toon(0xffffff, { map: tex, vertexColors: true, roughness: 0.92, metalness: 0.02, wear: 0, grime: 0.08 });
}

function waterMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uRain: { value: 0 },
    cDeep: { value: new THREE.Color(0x0f9fc4) }, cShallow: { value: new THREE.Color(0x2fe0e6) },
    cFoam: { value: new THREE.Color(0xeafcff) },
  }]);
  return new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: false,
    vertexShader: `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime, uRain; uniform vec3 cDeep, cShallow, cFoam; varying vec3 vW;
      #include <fog_pars_fragment>
      float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main(){
        float w = sin(vW.x * 0.09 + uTime * 0.6) * 0.5 + sin(vW.z * 0.13 - uTime * 0.45 + vW.x * 0.03) * 0.5;
        // thin stylized wave crests instead of blobs; deeper tint far out
        float crest = step(0.93, fract(vW.z * 0.045 + sin(vW.x * 0.035 + uTime * 0.4) * 0.9 + uTime * 0.05));
        float dist = clamp(length(vW.xz) / 900.0, 0.0, 1.0);
        vec3 col = mix(cShallow, cDeep, 0.35 + 0.35 * dist + 0.12 * w);
        col = mix(col, cFoam, crest * 0.28 * (1.0 - dist));
        vec2 cell = floor(vW.xz * 0.7);
        float g = step(0.992, h21(cell + floor(uTime * 1.5)));
        col = mix(col, vec3(1.0), g * 0.8 * (1.0 - uRain));
        col = mix(col, vec3(0.55, 0.62, 0.7), uRain * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}

function planeXZ(x0, z0, x1, z1, y) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

function addGround(scene) {
  const terrain = getTerrain();
  const groundMat = groundMaterial();
  const { ground, walls } = buildTerrainMeshes(terrain, { groundMat, wallMat: groundMat });
  scene.add(ground, walls);

  // water: open sea south, bay east, canal and the dry-dock seawalls
  const waterMat = waterMaterial();
  const water = meshOf(waterRects(OUTER).map(([x0, z0, x1, z1]) => planeXZ(x0, z0, x1, z1, WATER_Y)), waterMat);
  water.name = 'water'; water.userData.noOutline = true; water.receiveShadow = false;
  scene.add(water);

  // shoreline foam strips
  const foam = [];
  for (const [x0, z0, x1, z1, nx, nz] of shoreSegments(terrain)) {
    const w = 0.9;
    const ax = x0 + nx * 0, az = z0 + nz * 0;
    const g = nx !== 0
      ? planeXZ(Math.min(ax, ax - nx * w), z0, Math.max(ax, ax - nx * w), z1, WATER_Y + 0.03)
      : planeXZ(x0, Math.min(az, az - nz * w), x1, Math.max(az, az - nz * w), WATER_Y + 0.03);
    foam.push(g);
  }
  foam.push(planeXZ(-OUTER, 117.1, -HALF_W, 118, WATER_Y + 0.03), planeXZ(HALF_W, -70, OUTER, -69.1, WATER_Y + 0.03));
  const foamM = meshOf(foam, new THREE.MeshBasicMaterial({ color: 0xf2fdff, transparent: true, opacity: 0.8, depthWrite: false, fog: true }));
  if (foamM) { foamM.userData.noOutline = true; foamM.renderOrder = 1; scene.add(foamM); }

  // outer land ring at the berm rim, plus sea cliffs where it meets the water
  const land = [
    vc(planeXZ(-OUTER, -OUTER, OUTER, -HALF_H, RIM_Y), '#9edc7a'),
    vc(planeXZ(-OUTER, -HALF_H, -HALF_W, 118, RIM_Y), '#9edc7a'),
    vc(planeXZ(HALF_W, -HALF_H, OUTER, -70, RIM_Y), '#9edc7a'),
    vBox(OUTER - HALF_W, RIM_Y - SEABED, 2, -(OUTER + HALF_W) / 2, (RIM_Y + SEABED) / 2, 117, '#6f6aa8', true),
    vBox(OUTER - HALF_W, RIM_Y - SEABED, 2, (OUTER + HALF_W) / 2, (RIM_Y + SEABED) / 2, -71, '#6f6aa8', true),
    // far shores across the bay (cities stand on these)
    vc(planeXZ(-OUTER, 640, OUTER, OUTER, 0.6), '#cfe6c4'),
    vc(planeXZ(660, -70, OUTER, 640, 0.6), '#cfe6c4'),
  ];
  add(scene, meshOf(land, vcFlatMat()));

  // puddles on the harbor plaza (ripples key off these in the rain)
  const puddleMat = toon(0x6aa8e8, { roughness: 0.18, metalness: 0.22, wear: 0, grime: 0, transparent: true, opacity: 0.5 });
  const r = rand(3);
  const puddles = [], puddleSpots = [];
  for (let i = 0; i < 6; i++) {
    const rad = 1.2 + r() * 2.2;
    const x = -30 + r() * 80, z = 18 + r() * 40;
    if (x > 38 && x < 62) continue;
    const g = new THREE.CircleGeometry(rad, 8);
    g.rotateX(-Math.PI / 2);
    g.translate(x, terrain.heightAt(x, z) + 0.03, z);
    puddles.push(g); puddleSpots.push({ x, z, rad, y: terrain.heightAt(x, z) });
  }
  const puddleMesh = meshOf(puddles, puddleMat);
  if (puddleMesh) { puddleMesh.receiveShadow = true; puddleMesh.userData.noOutline = true; scene.add(puddleMesh); }
  return { ground, walls, water, waterMat, puddleMat, puddleSpots, terrain };
}

/** Murals, tags and neon on the big retaining walls so every tier reads from across the map. */
function addWallArt(scene) {
  const mu = [], ne = [], decor = [];
  const onZ = (x, y, z, w, h, rect, face = 1) => mu.push(atlasPlane(w, h, rect, MU, MU, x, y, z + face * 0.06, face > 0 ? 0 : Math.PI));
  const onX = (x, y, z, w, h, rect, face = 1) => mu.push(atlasPlane(w, h, rect, MU, MU, x + face * 0.06, y, z, face > 0 ? Math.PI / 2 : -Math.PI / 2));
  // overpass deck wall above the harbor bank (faces the spawn sightline)
  onZ(-32, 4.25, 0, 7.4, 3.6, muralRect(0)); onZ(-21, 4.25, 0, 7.4, 3.6, muralRect(3));
  onZ(28, 3.1, 0, 7.4, 3.6, muralRect(1)); onZ(37, 1.6, 0, 4.2, 2.1, tagRect(2));
  // overlook retaining wall along the promenade
  onZ(-128, 1.5, 110, 5.6, 2.7, muralRect(2)); onZ(-104, 1.5, 110, 5.6, 2.7, muralRect(1)); onZ(-80, 1.4, 110, 4.2, 2.1, tagRect(5));
  // scrap low wall facing the plaza
  onX(-40, 1.5, 14, 5.6, 2.7, muralRect(3)); onX(-40, 1.4, 30, 4.2, 2.1, tagRect(0));
  // foundry face above the overpass deck
  onZ(26, 8.0, -70, 7.4, 3.6, muralRect(2)); onZ(36, 8.0, -70, 4.2, 2.1, tagRect(4));
  // giant mural on the 10 m foundry cliff over the sunken bowl yard
  onZ(76, 4.6, -70, 12.5, 6.1, muralRect(1)); onZ(92, 4.6, -70, 12.5, 6.1, muralRect(0));
  onZ(104, 2.0, -70, 4.2, 2.1, tagRect(7));
  // bowl yard seawall (faces the yard)
  onX(74, -1.6, 40, 5.4, 2.4, muralRect(3)); onX(74, -1.6, 100, 5.4, 2.4, muralRect(2));
  const muM = meshOf(mu, toon(0xffffff, { map: muralAtlas(), alphaTest: 0.35, roughness: 0.9, wear: 0, grime: 0 }));
  if (muM) { muM.receiveShadow = true; muM.userData.noOutline = true; scene.add(muM); }

  // hero neon: GRINDWORKS over the overpass lip, readable from spawn
  decor.push(vBox(17, 2.9, 0.3, -10, 8.2, -1.2, INK));
  decor.push(vBox(17.3, 0.16, 0.36, -10, 9.7, -1.2, PAL.yellow));
  decor.push(vBox(0.4, 2.2, 0.4, -16, 6.6, -1.4, PAL.slateD), vBox(0.4, 2.2, 0.4, -4, 6.6, -1.4, PAL.slateD));
  ne.push(neonPlane('grindworks', 16.2, 2.1, -10, 8.2, -1.0));
  // arrows up the long climb, FLOW over the slag chute, PLAZA over the pier
  decor.push(vBox(0.2, 1.5, 5.4, 42.4, 6.6, -30, INK)); ne.push(neonPlane('arrows', 4.8, 1.15, 42.6, 6.6, -30, Math.PI / 2));
  decor.push(vBox(0.2, 1.5, 5.4, 57.6, 6.6, -30, INK)); ne.push(neonPlane('arrows', 4.8, 1.15, 57.4, 6.6, -30, -Math.PI / 2));
  decor.push(vBox(6.2, 1.6, 0.3, 133, 13.2, -84.5, INK)); ne.push(neonPlane('flow', 5.6, 1.3, 133, 13.2, -84.3));
  for (const sx of [-1, 1]) decor.push(vBox(0.35, 3.4, 0.35, 133 + sx * 2.8, 11.2, -84.6, PAL.slateD));
  decor.push(vBox(7, 1.8, 0.3, 14, 4.6, 147.6, INK)); ne.push(neonPlane('plaza', 6.4, 1.5, 14, 4.6, 147.4, Math.PI));
  for (const sx of [-1, 1]) decor.push(vBox(0.35, 3.8, 0.35, 14 + sx * 3.2, 1.9, 147.6, PAL.slateD));
  add(scene, neonMesh(ne));
  const decorM = meshOf(decor, vcToonMat());
  if (decorM) { decorM.castShadow = true; decorM.receiveShadow = true; scene.add(decorM); }
}

/**
 * Stylized tower: podium, body with window bands, optional setback crown, spire/antenna,
 * corner accent stripe. Pushes baked-shade vertex-coloured parts into `out`; returns roof height.
 */
function tower(out, r, { x, z, w, d, h, body, band, accent, crown = true, spire = 0, ry = 0 }) {
  const rot = (g) => { if (ry) { g.translate(-x, 0, -z); g.rotateY(ry); g.translate(x, 0, z); } return g; };
  const P = (geo, color) => out.push(vc(rot(geo), color, true));
  P(xfBox(w + 1.2, 3, d + 1.2, x, 1.5, z), PAL.cream);
  P(xfBox(w, h, d, x, h / 2, z), body);
  for (let y = 5; y < h - 2; y += 3.2) P(xfBox(w + 0.14, 1.1, d + 0.14, x, y, z), band);
  P(xfBox(0.7, h - 3, 0.7, x + w / 2, 3 + (h - 3) / 2, z + d / 2), accent);
  P(xfBox(w + 0.4, 0.6, d + 0.4, x, h + 0.3, z), accent);
  let top = h + 0.6;
  if (crown) {
    const cw = w * (0.5 + r() * 0.2), cd = d * (0.5 + r() * 0.2), ch = 3 + r() * 5;
    P(xfBox(cw, ch, cd, x - w * 0.12, top + ch / 2, z - d * 0.1), PAL.white);
    P(xfBox(cw + 0.12, 0.8, cd + 0.12, x - w * 0.12, top + ch - 1.2, z - d * 0.1), PAL.cyan);
    top += ch;
  }
  if (spire > 0) {
    P(new THREE.CylinderGeometry(0.25, 0.5, spire, 6).translate(x - w * 0.12, top + spire / 2, z - d * 0.1), PAL.silver);
    P(new THREE.ConeGeometry(0.7, 2.2, 6).translate(x - w * 0.12, top + spire * 0.55, z - d * 0.1), accent);
  } else {
    P(xfBox(0.2, 5 + r() * 4, 0.2, x + w * 0.3, top + 3, z + d * 0.25), PAL.slateD);
    P(xfBox(0.14, 3.5, 0.14, x + w * 0.18, top + 1.75, z + d * 0.3), PAL.slateD);
  }
  return h + 0.6;
}

/**
 * Open-air skyline: foundry stacks + cooling towers on the north rim, harbor gantry crane and
 * lighthouse, an elevated tram viaduct, and a 1.5 km ring of pastel districts / far-shore city.
 * Near scenery is one fogged vertex-colour draw; the far ring bakes its own haze (fog off) so the
 * silhouettes layer instead of vanishing. Billboards share one atlas draw.
 */
function addVista(scene) {
  const r = rand(99);
  const vcG = [], farG = [], bbG = [];
  const V = (geo, color) => vcG.push(vc(geo, color, true));
  const VB = (w, h, d, x, y, z, color, ry = 0) => vcG.push(vBox(w, h, d, x, y, z, color, true, ry));
  const haze = new THREE.Color(ENV.fog);
  const F = (geo, color, dist) => {
    const g = vc(geo, color, true), c = g.attributes.color, k = Math.min(0.78, Math.max(0, (dist - 420) / 1300));
    for (let i = 0; i < c.count; i++) { _c.setRGB(c.getX(i), c.getY(i), c.getZ(i)).lerp(haze, k); c.setXYZ(i, _c.r, _c.g, _c.b); }
    farG.push(g);
  };
  const board = (i, w, h, x, y, z, ry) => {
    const fx = Math.sin(ry), fz = Math.cos(ry);
    VB(w + 0.6, h + 0.6, 0.3, x - fx * 0.2, y, z - fz * 0.2, INK, ry);
    bbG.push(bbPlane(i, w, h, x, y, z, ry));
  };
  const lift = (geos, y) => geos.map(g => g.translate(0, y, 0));

  // --- foundry stacks on the north rim (smoke rises from the middle one) ---
  for (const [sx, h, col] of [[-12, 40, PAL.white], [STACK.x, STACK.y - RIM_Y, PAL.white], [96, 34, PAL.pcoral]]) {
    const sz = STACK.z;
    V(new THREE.CylinderGeometry(3.0, 4.0, h, 14).translate(sx, RIM_Y + h / 2, sz), col);
    for (const [y, c] of [[h - 6, PAL.coral], [h - 8.2, PAL.cyan], [h - 3, PAL.coral]]) {
      V(new THREE.CylinderGeometry(3.15, 3.2, 1.2, 14).translate(sx, RIM_Y + y, sz), c);
    }
    V(new THREE.CylinderGeometry(3.2, 3.2, 0.8, 14).translate(sx, RIM_Y + h - 0.2, sz), PAL.slateD);
  }
  // foundry sheds behind the berm
  for (let i = 0; i < 6; i++) {
    const x = -120 + i * 52 + r() * 10, z = -186 - r() * 20, w = 30 + r() * 14, h = 12 + r() * 10;
    VB(w, h, 22, x, RIM_Y + h / 2, z, i % 2 ? PAL.sky : PAL.white);
    VB(w + 0.3, 1.2, 22.3, x, RIM_Y + h - 2, z, i % 3 ? PAL.cobalt : PAL.coral);
    VB(w * 0.9, 1.4, 4, x, RIM_Y + h + 0.7, z, PAL.slate);
  }
  // cooling towers (lathe hyperboloids)
  const ctProfile = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; ctProfile.push(new THREE.Vector2(20 - 8 * Math.sin(t * Math.PI * 0.85) + 2 * t, t * 52)); }
  for (const [x, z] of [[230, -230], [292, -205]]) {
    V(new THREE.LatheGeometry(ctProfile, 20).translate(x, RIM_Y, z), PAL.white);
    V(new THREE.CylinderGeometry(15.4, 15.4, 2.4, 20, 1, true).translate(x, RIM_Y + 40, z), PAL.coral);
  }

  // --- harbor gantry crane straddling the pier mouth (trolley animated separately) ---
  for (const lx of [CRANE.x - CRANE.span / 2, CRANE.x + CRANE.span / 2]) {
    for (const lz of [CRANE.z - 6, CRANE.z + 6]) VB(1.2, CRANE.y - WATER_Y, 1.2, lx, (CRANE.y + WATER_Y) / 2, lz, PAL.yellow);
    VB(1.4, 1.2, 13.4, lx, CRANE.y - 0.6, CRANE.z, PAL.yellow);
    VB(1.0, 1.0, 12, lx, 8, CRANE.z, PAL.cobalt);
  }
  VB(CRANE.span + 14, 1.6, 2.2, CRANE.x + 4, CRANE.y + 0.9, CRANE.z - 1.6, PAL.yellow);
  VB(CRANE.span + 14, 1.6, 2.2, CRANE.x + 4, CRANE.y + 0.9, CRANE.z + 1.6, PAL.yellow);
  VB(6, 4, 5, CRANE.x - CRANE.span / 2 + 2, CRANE.y + 3.6, CRANE.z, PAL.white);
  VB(6.1, 0.8, 5.1, CRANE.x - CRANE.span / 2 + 2, CRANE.y + 4.2, CRANE.z, PAL.coral);
  // lighthouse on a rock off the pier
  V(new THREE.CylinderGeometry(6, 8, 4, 10).translate(58, WATER_Y + 1, 152), PAL.slate);
  V(new THREE.CylinderGeometry(1.8, 2.4, 16, 12).translate(58, WATER_Y + 11, 152), PAL.white);
  for (const y of [5, 9, 13]) V(new THREE.CylinderGeometry(2.0, 2.1, 1.4, 12).translate(58, WATER_Y + y + 1, 152), PAL.coral);
  V(new THREE.CylinderGeometry(1.4, 1.4, 2, 10).translate(58, WATER_Y + 20, 152), PAL.cyan);
  V(new THREE.ConeGeometry(2.2, 2.4, 10).translate(58, WATER_Y + 22.2, 152), PAL.coral);
  // container ship at anchor
  const sx = -70, sz = 230;
  VB(110, 9, 22, sx, WATER_Y + 3.5, sz, PAL.cobalt);
  VB(110.4, 1.6, 22.4, sx, WATER_Y + 0.4, sz, PAL.coral);
  VB(14, 14, 18, sx + 44, WATER_Y + 15, sz, PAL.white);
  for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) {
    VB(12, 2.6, 6, sx - 36 + i * 12.4, WATER_Y + 9.3 + k * 2.6, sz - 6.5 + (i + k) % 3 * 6.4, [PAL.coral, PAL.yellow, PAL.cyan, PAL.lime, PAL.white][(i * 3 + k) % 5]);
  }

  // --- elevated tram viaduct along the north rim (the freight train runs on it) ---
  VB(900, 1.2, 7, 0, TRACK_Y - 0.6, TRACK_Z, PAL.white);
  VB(900, 0.4, 0.3, 0, TRACK_Y - 0.2, TRACK_Z - 3.6, PAL.cyan);
  VB(900, 0.4, 0.3, 0, TRACK_Y - 0.2, TRACK_Z + 3.6, PAL.coral);
  VB(900, 0.1, 0.14, 0, TRACK_Y + 0.05, TRACK_Z - 0.7, PAL.silver);
  VB(900, 0.1, 0.14, 0, TRACK_Y + 0.05, TRACK_Z + 0.7, PAL.silver);
  for (let x = -420; x <= 420; x += 30) V(new THREE.CylinderGeometry(0.9, 1.3, TRACK_Y - RIM_Y, 8).translate(x, (TRACK_Y + RIM_Y) / 2 - 0.6, TRACK_Z), PAL.white);
  for (const [i, lx] of [[0, -90], [1, -10], [6, 70], [3, 150]]) board(i, 16, 16 * 0.36, lx, TRACK_Y - 3.6, TRACK_Z + 3.9, 0);

  // white & coral transmission pylons on the west rim
  const pylon = merge([
    vc(xfBox(0.5, 18, 0.5, 0, 9, 0), PAL.white, true),
    vc(xfBox(0.56, 1.2, 0.56, 0, 12, 0), PAL.coral, true),
    vc(xfBox(6, 0.2, 0.2, 0, 17.2, 0), PAL.slateD, true),
  ]);
  const pylons = [];
  for (let i = 0; i < 6; i++) pylons.push({ x: -HALF_W - 30, y: RIM_Y, z: -120 + i * 40 });
  scene.add(instanced(pylon, vcFlatMat(), pylons, { shadows: false }));

  // --- near ring (land sectors only): stylized towers with rooftop boards ---
  const onLand = (x, z) => z < -175 || (x < -175 && z < 105) || (x > 175 && z < -85);
  const towerCols = [PAL.white, PAL.sky, PAL.pcoral, PAL.pmint, PAL.cobalt, PAL.white, PAL.plav, PAL.pyellow];
  const towerBands = [PAL.glass, PAL.white, PAL.white, PAL.glass, PAL.cyan, '#8fd8ff', PAL.white, PAL.glass];
  const towerAcc = [PAL.coral, PAL.cobalt, PAL.yellow, PAL.violet, PAL.yellow, PAL.cyan, PAL.coral, PAL.cobalt];
  let placed = 0;
  for (let n = 0; n < 80 && placed < 18; n++) {
    const ang = r() * Math.PI * 2, dist = 270 + r() * 220;
    const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
    if (!onLand(x, z)) continue;
    placed++;
    const w = 14 + r() * 12, d = 14 + r() * 10, h = 34 + r() * 60;
    const ry = faceOrigin(x, z), k = placed % towerCols.length;
    const parts = [];
    const top = tower(parts, r, { x, z, w, d, h, body: towerCols[k], band: towerBands[k], accent: towerAcc[k], crown: placed % 3 !== 1, spire: placed % 4 === 0 ? 12 + r() * 8 : 0, ry });
    vcG.push(...lift(parts, RIM_Y));
    if (placed % 2 === 0) {
      const bw = 18 + r() * 4;
      board((placed / 2) % BB_PANELS.length, bw, bw * 0.36, x + Math.sin(ry) * (d / 2 + 0.6), RIM_Y + top - 4 - bw * 0.18, z + Math.cos(ry) * (d / 2 + 0.6), ry);
    }
  }
  add(scene, meshOf(vcG, vcFlatMat()));

  // --- far ring: district silhouettes on the rim + a pastel city across the bay ---
  const farCols = [PAL.white, PAL.sky, PAL.pmint, PAL.pcoral, PAL.plav, PAL.white, PAL.pyellow];
  for (let i = 0; i < 90; i++) {
    const ang = r() * Math.PI * 2, dist = 560 + r() * 900;
    let x = Math.cos(ang) * dist, z = Math.sin(ang) * dist, base;
    if (onLand(x, z) && dist < 1100) base = RIM_Y;
    else if (z > 660 || x > 680) base = 0.6;
    else continue;
    const h = 20 + r() * (base > 1 ? 70 : 120), w = 12 + r() * 22, d = 10 + r() * 18;
    const g = new THREE.BoxGeometry(w, h, d); g.rotateY(r() * 0.8); g.translate(x, base + h / 2 - 0.5, z);
    F(g, farCols[i % farCols.length], dist);
    if (i % 3 === 0) F(new THREE.BoxGeometry(w * 0.4, 6, d * 0.4).translate(x, base + h + 3, z), PAL.white, dist);
    if (i % 4 === 0) F(new THREE.CylinderGeometry(0.6, 0.6, 14, 4).translate(x, base + h + 7, z), PAL.silver, dist);
  }
  // a long suspension bridge silhouette across the far bay
  for (const bx of [760, 1060]) F(xfBox(6, 120, 6, bx, 60, 860), PAL.coral, 1200);
  F(xfBox(520, 3, 14, 910, 30, 860), PAL.coral, 1200);
  const farMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const farM = meshOf(farG, farMat);
  if (farM) { farM.userData.noOutline = true; scene.add(farM); }
  add(scene, meshOf(bbG, flat(0xffffff, { map: billboardAtlas() })));
}

const TRACK_Z = -HALF_H - 34;     // elevated tram viaduct north of the foundry rim
const TRACK_Y = RIM_Y + 7;
const STACK = { x: 40, y: RIM_Y + 46, z: -HALF_H - 14 };
const VENTS = [
  { x: 35, y: 13.6, z: -117 },      // foundry boiler
  { x: 64, y: 14.5, z: -120 },      // over the Ladle
];
const CRANE = { x: 14, z: 132, y: 21, span: 44 };
const ROOST = { x: CRANE.x - 8, y: CRANE.y + 1.75, z: CRANE.z - 1.6 };
const CAR_GAP = 13.6;
const TRAIN_RUN = 300;
const FOG_NEAR = 170, FOG_FAR = 1000;
const TRAIN_MAX = 15;
const SMOKE_N = 40;
const RAIN_N = 240;
const BIRD_N = 10;
const RIPPLE_N = 8;

function quadField(n) {
  const pos = new Float32Array(n * 6 * 3);
  const uv = new Float32Array(n * 6 * 2);
  const seed = new Float32Array(n * 6);
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, -0.5, 0, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  let p = 0, u = 0, s = 0;
  for (let i = 0; i < n; i++) {
    const sd = (i + 0.37) / n;
    for (let k = 0; k < 6; k++) {
      const c = corners[k];
      pos[p++] = c[0]; pos[p++] = c[1]; pos[p++] = 0;
      uv[u++] = c[2]; uv[u++] = c[3];
      seed[s++] = sd;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 200);
  return g;
}

function puffShader(kind) {
  const isSteam = kind === 'steam';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      map: { value: smokePuff() },
      uTime: { value: 0 },
      uRain: { value: 0 },
      uOrigin: { value: new THREE.Vector3(STACK.x, STACK.y, STACK.z) },
      uOriginB: { value: new THREE.Vector3(VENTS[1].x, VENTS[1].y, VENTS[1].z) },
    },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uRain;
      uniform vec3 uOrigin, uOriginB;
      varying float vA;
      varying vec2 vUv;
      void main(){
        vUv = uv;
        float t = fract(uTime * ${isSteam ? '0.32' : '0.13'} + aSeed);
        vec3 o = ${isSteam ? 'mix(uOrigin, uOriginB, step(0.5, aSeed))' : 'uOrigin'};
        float wind = 3.4 + uRain * 4.0;
        vec3 world = o;
        world.y += t * ${isSteam ? '7.0' : '18.0'};
        world.x += t * wind + sin(aSeed * 40.0 + uTime * 0.45) * (0.8 + t * ${isSteam ? '1.4' : '3.2'});
        world.z += cos(aSeed * 31.0 + uTime * 0.33) * (0.6 + t * ${isSteam ? '1.1' : '2.4'});
        float size = ${isSteam ? '1.4' : '5.0'} + t * ${isSteam ? '3.6' : '13.0'};
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 pos = world + (camRight * position.x + camUp * position.y) * size;
        vA = (1.0 - t) * ${isSteam ? '0.28' : '0.38'} * (0.55 + 0.45 * sin(aSeed * 9.0));
        gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D map; varying float vA; varying vec2 vUv;
      ${isSteam ? 'void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(0.92,0.94,0.96, t.a * vA); }'
                : 'void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(0.96,0.97,1.0, t.a * vA); }'}
    `,
  });
}

function makePuffs(scene, kind, n) {
  const mat = puffShader(kind);
  if (kind === 'steam') mat.uniforms.uOrigin.value.set(VENTS[0].x, VENTS[0].y, VENTS[0].z);
  const mesh = new THREE.Mesh(quadField(n), mat);
  mesh.frustumCulled = false;
  mesh.userData.noOutline = true;
  scene.add(mesh);
  return { mesh, mat };
}

function makeRain(scene) {
  const hw = 70, hh = 70;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uCenter: { value: new THREE.Vector3() } },
    vertexShader: `
      attribute float aSeed; uniform float uTime, uAmt; uniform vec3 uCenter; varying float vA;
      void main(){
        float t = fract(uTime * 0.55 + aSeed);
        float x = mix(${(-hw).toFixed(1)}, ${hw.toFixed(1)}, fract(aSeed * 7.13));
        float z = mix(${(-hh).toFixed(1)}, ${hh.toFixed(1)}, fract(aSeed * 13.27));
        float y = uCenter.y + 30.0 - t * 46.0;
        x += t * (6.0 + uAmt * 5.0);
        vec3 world = vec3(x + uCenter.x, y, z + uCenter.z);
        vec3 pos = position;
        pos.y *= 1.15 + uAmt * 0.5;
        pos.x *= 0.04;
        pos.x += pos.y * 0.16;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        mv.xyz += pos;
        vA = uAmt * 0.42;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.72,0.78,0.82, vA); }`,
  });
  const mesh = new THREE.Mesh(quadField(RAIN_N), mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.noOutline = true;
  scene.add(mesh);
  return { mesh, mat };
}

function makeRipples(scene, spots) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({
    map: rippleRing(), transparent: true, depthWrite: false, opacity: 0, color: 0xa8c0c8, fog: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, RIPPLE_N);
  mesh.userData.noOutline = true;
  scene.add(mesh);
  const phases = new Float32Array(RIPPLE_N);
  for (let i = 0; i < RIPPLE_N; i++) phases[i] = i / RIPPLE_N;
  return { mesh, mat, spots, phases };
}

/** Side-profile extrusion helper (profile in XY, extruded symmetrically along Z). */
function profileGeo(pts, depth) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Sleek cyber-tram loco: white/silver bullet body, cyan visor, coral + yellow racing stripes. */
function locoGeo() {
  const W = 3.0;
  return merge([
    vc(xfBox(11.0, 0.8, 2.6, -0.2, 0.9, 0), PAL.slateD),                 // bogie skirt
    vc(xfBox(2.2, 0.5, 2.7, -3.4, 0.7, 0), INK),                         // bogies
    vc(xfBox(2.2, 0.5, 2.7, 3.0, 0.7, 0), INK),
    vc(xfBox(9.2, 3.0, W, -1.0, 2.7, 0), PAL.white),                     // main body
    vc(profileGeo([[3.6, 1.2], [5.9, 1.2], [5.9, 2.3], [5.2, 3.2], [3.6, 4.2]], W), PAL.white), // bullet nose
    vc(xfBox(8.4, 0.6, W + 0.05, -1.2, 3.55, 0), PAL.cyan),              // side window band
    vc(profileGeo([[5.035, 3.22], [5.109, 3.34], [3.957, 4.06], [3.883, 3.94]], W - 0.2), PAL.cyan), // visor
    vc(xfBox(9.3, 0.42, W + 0.06, -1.0, 2.25, 0), PAL.coral),            // coral racing stripe
    vc(profileGeo([[3.6, 2.04], [5.92, 2.04], [5.92, 2.3], [5.8, 2.46], [3.6, 2.46]], W + 0.06), PAL.coral),
    vc(xfBox(9.3, 0.16, W + 0.06, -1.0, 1.9, 0), PAL.yellow),            // yellow pinstripe
    vc(profileGeo([[3.6, 1.82], [5.94, 1.82], [5.94, 1.98], [3.6, 1.98]], W + 0.06), PAL.yellow),
    vc(xfBox(6.2, 0.36, 2.2, -2.0, 4.38, 0), PAL.silver),                // roof pod
    vc(xfBox(1.6, 0.5, 0.18, -4.6, 4.7, 0), PAL.cyan),                   // roof fin
    vc(xfBox(0.35, 3.1, W + 0.04, -5.45, 2.7, 0), PAL.slateD),           // rear gangway
  ]);
}

/** Bullet cargo pod: white body, silver roof cap, slate underframe. Accent livery is a separate mesh. */
function carGeoLive() {
  return merge([
    vc(xfBox(11.6, 0.8, 2.6, 0, 0.9, 0), PAL.slateD),
    vc(xfBox(2.0, 0.5, 2.7, -4.2, 0.7, 0), INK),
    vc(xfBox(2.0, 0.5, 2.7, 4.2, 0.7, 0), INK),
    vc(xfBox(12.2, 3.2, 3.05, 0, 2.7, 0), PAL.white),
    vc(xfBox(12.4, 0.22, 3.15, 0, 4.36, 0), PAL.silver),
    vc(xfBox(12.24, 0.14, 3.09, 0, 1.86, 0), PAL.yellow),
    vc(xfBox(11.4, 0.22, 3.09, 0, 3.98, 0), PAL.cyan),
  ]);
}

function carLiveryGeo() {
  return merge([
    xfBox(12.26, 0.5, 3.1, 0, 2.3, 0),
    xfBox(0.5, 1.6, 3.1, -4.6, 3.1, 0),
    xfBox(0.5, 1.6, 3.1, -3.7, 3.1, 0),
  ]);
}

function makeTrain(scene) {
  const group = new THREE.Group();
  group.name = 'freight';
  const bodyMat = vcToonMat();
  group.add(new THREE.Mesh(locoGeo(), bodyMat));
  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.3, 2.2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.cyan).multiplyScalar(2.2), toneMapped: false }),
  );
  lamp.position.set(5.6, 2.7, 0);
  lamp.userData.noOutline = true;
  group.add(lamp);
  const cars = new THREE.InstancedMesh(carGeoLive(), bodyMat, TRAIN_MAX - 1);
  const livery = new THREE.InstancedMesh(carLiveryGeo(), toon(0xffffff, { roughness: 0.5, wear: 0, grime: 0 }), TRAIN_MAX - 1);
  cars.count = 10;
  livery.count = 10;
  group.add(cars);
  group.add(livery);
  const pops = [PAL.coral, PAL.cyan, PAL.yellow, PAL.lime, PAL.violet, PAL.tangerine, PAL.cobalt, PAL.mint];
  for (let i = 0; i < TRAIN_MAX - 1; i++) {
    _d.position.set(-(i + 1) * CAR_GAP, 0, 0);
    _d.rotation.set(0, 0, 0);
    _d.scale.set(1, 1, 1);
    _d.updateMatrix();
    cars.setMatrixAt(i, _d.matrix);
    livery.setMatrixAt(i, _d.matrix);
    livery.setColorAt(i, _c.set(pops[i % pops.length]));
  }
  cars.instanceMatrix.needsUpdate = true;
  livery.instanceMatrix.needsUpdate = true;
  if (livery.instanceColor) livery.instanceColor.needsUpdate = true;
  const setCars = (n) => { cars.count = n; livery.count = n; };
  group.visible = false;
  scene.add(group);
  return { group, cars, livery, lamp, setCars };
}

function makeCrane(scene) {
  const y = CRANE.y - 0.55, z = CRANE.z;
  const steel = toon(0xffd624, { roughness: 0.4, metalness: 0.62, wear: 0.1, grime: 0.04 });
  const cableM = toon(0x2a2f55, { roughness: 0.6, wear: 0, grime: 0 });
  const magM = toon(0x2e6bff, { roughness: 0.45, metalness: 0.5, wear: 0.05, grime: 0.04 });
  const trolley = new THREE.Mesh(merge([
    xfBox(3.8, 0.55, 1.7, 0, 0, 0),
    xfBox(0.18, 0.7, 1.9, -1.7, -0.1, 0),
    xfBox(0.18, 0.7, 1.9, 1.7, -0.1, 0),
  ]), steel);
  trolley.position.set(0, y, z);
  scene.add(trolley);
  const hook = new THREE.Group();
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 5), cableM);
  cable.position.y = -0.5;
  hook.add(cable);
  const mag = new THREE.Mesh(merge([
    new THREE.CylinderGeometry(0.55, 0.62, 0.38, 10),
    xfBox(0.12, 0.5, 0.12, 0, 0.4, 0),
  ]), magM);
  mag.position.y = -1.15;
  hook.add(mag);
  hook.position.set(0, y, z);
  scene.add(hook);
  return { trolley, hook, cable, mag };
}

function birdGeo() {
  return merge([
    xfBox(0.28, 0.1, 0.1, 0, 0, 0),
    xfBox(0.55, 0.025, 0.18, 0, 0.04, 0),
    xfBox(0.08, 0.06, 0.16, 0.14, 0.02, 0),
  ]);
}

function makeBirds(scene) {
  const mesh = new THREE.InstancedMesh(birdGeo(), toon(0x6a7090, { roughness: 0.9, wear: 0.1, grime: 0.2 }), BIRD_N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.noOutline = true;
  scene.add(mesh);
  const birds = [];
  for (let i = 0; i < BIRD_N; i++) {
    birds.push({
      phase: i / BIRD_N, mode: 0, flee: 0,
      x: ROOST.x + (i - BIRD_N / 2) * 1.15, y: ROOST.y, z: ROOST.z + (i % 2) * 0.35,
    });
  }
  return { mesh, birds };
}

function poseTrainShot(camera) {
  camera.position.set(32, TRACK_Y + 8.5, TRACK_Z + 24);
  camera.lookAt(6, TRACK_Y + 2.6, TRACK_Z);
}
function poseRainShot(camera) {
  camera.position.set(-10, 4.4, 18);
  camera.lookAt(6, 0.4, 2);
}
function poseCraneShot(camera) {
  camera.position.set(CRANE.x + 10, 9, CRANE.z - 30);
  camera.lookAt(CRANE.x, CRANE.y - 2, CRANE.z);
}
function posePerfShot(camera) {
  camera.position.set(18, 22, 48);
  camera.lookAt(0, 4, 8);
}

export function applyRenderSettings(renderer, bloomPass) {
  // Neutral tone mapping keeps hues and saturation punchy (ACES/AgX wash bright colours out).
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // crisp edges suit the cel terminator
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (bloomPass) {
    // Only HDR/emissive pixels (neon(), toneMapped:false) should glow.
    bloomPass.strength = 0.35;
    bloomPass.radius = 0.45;
    bloomPass.threshold = 1.0;
  }
  installShotHooks();
}

function cellX(i) { return (i + 0.5) * CELL - HALF_W; }
function cellZ(j) { return (j + 0.5) * CELL - HALF_H; }

const SHOT = { prop: false, perf: false, build: false, train: false, rain: false, crane: false };

function posePropshot(camera) {
  const tx = cellX(80), tz = cellZ(119);
  camera.position.set(tx - 6.5, 3.4, tz + 8.2);
  camera.lookAt(tx + 1.2, 1.05, tz - 0.8);
}

function poseBuildShot(camera) {
  camera.position.set(14, 92, 52);
  camera.lookAt(0, 0, 0);
  if (!camera.userData.__gwPerfFov) {
    camera.fov = 42;
    camera.updateProjectionMatrix();
    camera.userData.__gwPerfFov = true;
  }
}

function installShotHooks() {
  if (installShotHooks.done) return;
  installShotHooks.done = true;
  let q;
  try { q = new URLSearchParams(location.search); } catch { return; }
  SHOT.prop = q.has('propshot');
  SHOT.perf = q.has('perf');
  SHOT.build = q.get('perf') === 'build';
  SHOT.train = q.has('train') || SHOT.perf;
  SHOT.rain = q.has('rain') || SHOT.perf;
  SHOT.crane = q.has('crane');
  const poseCam = SHOT.prop || SHOT.build || SHOT.train || SHOT.rain || SHOT.crane;
  if (poseCam) {
    const origUMW = THREE.PerspectiveCamera.prototype.updateMatrixWorld;
    THREE.PerspectiveCamera.prototype.updateMatrixWorld = function (force) {
      if (SHOT.prop && this.fov > 28 && this.fov < 100) posePropshot(this);
      if (SHOT.build && this.fov > 28 && this.fov < 110) poseBuildShot(this);
      if (SHOT.train && !SHOT.perf && this.fov > 28 && this.fov < 110) poseTrainShot(this);
      if (SHOT.rain && !SHOT.perf && !SHOT.train && this.fov > 28 && this.fov < 110) poseRainShot(this);
      if (SHOT.crane && !SHOT.perf && this.fov > 28 && this.fov < 110) poseCraneShot(this);
      if (SHOT.perf && !SHOT.prop && !SHOT.build && this.fov > 28 && this.fov < 110) posePerfShot(this);
      return origUMW.call(this, force);
    };
  }
  if (SHOT.perf) {
    patchPerfRender(EffectComposer.prototype);
    patchPerfRender(PostComposer.prototype);
  }
}

function patchPerfRender(proto) {
  const orig = proto.render;
  proto.render = function (delta) {
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    const ret = orig.call(this, delta);
    const info = this.renderer.info.render;
    window.__GW_PERF = { calls: info.calls, triangles: info.triangles };
    if (document.body) {
      let el = document.getElementById('gw-perf');
      if (!el) {
        el = document.createElement('div');
        el.id = 'gw-perf';
        el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99999;font:900 18px monospace;color:#d6ff4a;background:#000d;padding:8px 14px;pointer-events:none';
        document.body.appendChild(el);
      }
      el.textContent = `calls ${info.calls}  tris ${info.triangles}`;
      if (!this.renderer.__gwPerfLogged && info.calls > 5) {
        this.renderer.__gwPerfLogged = true;
        console.warn('[GW] PERF', info.calls, info.triangles);
      }
    }
    return ret;
  };
}

function maybeAutostart() {
  try {
    installShotHooks();
    const q = new URLSearchParams(location.search);
    const hide = () => document.getElementById('title')?.classList.add('hidden');
    if (q.has('envshot') || q.has('propshot') || q.has('perf') || q.has('train') || q.has('rain') || q.has('crane')) {
      if (document.readyState === 'complete') hide();
      else window.addEventListener('load', hide);
    }
    if (q.has('autostart') || q.has('propshot') || q.has('perf') || q.has('train') || q.has('rain') || q.has('crane')) {
      const go = () => {
        document.getElementById('start-btn')?.click();
        if (SHOT.build) setTimeout(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true }));
        }, 200);
      };
      if (document.readyState === 'complete') setTimeout(go, 80);
      else window.addEventListener('load', () => setTimeout(go, 80));
    }
  } catch { /* headless / no DOM */ }
}

export function buildEnvironment(scene) {
  scene.background = new THREE.Color(ENV.skyMid);
  scene.fog = new THREE.Fog(ENV.fog, FOG_NEAR, FOG_FAR);
  const sky = makeSky();
  scene.add(sky);
  const sun = addLights(scene);
  const floor = addGround(scene);
  addWallArt(scene);
  addVista(scene);
  const smoke = makePuffs(scene, 'smoke', SMOKE_N);
  const steam = makePuffs(scene, 'steam', 18);
  const rain = makeRain(scene);
  const ripples = makeRipples(scene, floor.puddleSpots);
  const train = makeTrain(scene);
  const crane = makeCrane(scene);
  const flock = makeBirds(scene);
  maybeAutostart();

  let t = 0;
  let weatherMode = SHOT.rain ? 'drizzle' : 'auto';
  let rainAmt = SHOT.rain ? 1 : 0;
  let rainTarget = rainAmt;
  let weatherT = 0;
  let sfx = null;
  const listener = { x: 0, y: 1.5, z: 0 };
  const trainPos = { x: 0, y: TRACK_Y + 2, z: TRACK_Z };
  let waitTrain = SHOT.train ? 0 : 8;
  let trainOn = false;
  let trainX = -TRAIN_RUN;
  let trainCars = 10;
  let trainSpeed = 18;
  let horned = false;
  let circleT = 0;
  const fogClear = ENV.fog;
  const fogRain = 0x9aa6bc;
  const skyTop0 = sky.material.uniforms.top.value.clone();
  const skyMid0 = sky.material.uniforms.mid.value.clone();
  const skyLow0 = sky.material.uniforms.low.value.clone();
  const hemi = scene.children.find((o) => o.isHemisphereLight);

  function layoutTrain(nCars) {
    train.setCars(nCars);
  }
  layoutTrain(10);

  function spawnTrain() {
    trainCars = 8 + ((Math.sin(t * 12.7) * 0.5 + 0.5) * 7 | 0);
    train.setCars(trainCars);
    trainSpeed = 16 + (trainCars % 5);
    trainX = -TRAIN_RUN;
    trainOn = true;
    horned = false;
    train.group.visible = true;
    train.group.position.set(trainX, TRACK_Y, TRACK_Z);
  }

  function setWeather(mode) {
    if (mode !== 'clear' && mode !== 'drizzle' && mode !== 'auto') return;
    weatherMode = mode;
    if (mode === 'clear') rainTarget = 0;
    if (mode === 'drizzle') rainTarget = 1;
  }

  // Camera-following, texel-snapped sun shadow frustum (no shimmer while the camera glides).
  const sL = SUN_V.clone(), sR = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sL).normalize();
  const sU = new THREE.Vector3().crossVectors(sL, sR).normalize();
  const sC = new THREE.Vector3();
  let shadowKey = '';
  function followShadow(x, z) {
    const gy = floor.terrain.heightAt(x, z);
    const texel = (SHADOW_HALF * 2) / sun.shadow.mapSize.x;
    sC.set(x, gy, z);
    const u = Math.round(sC.dot(sR) / texel) * texel, v = Math.round(sC.dot(sU) / texel) * texel, w = sC.dot(sL);
    const key = `${u}|${v}|${Math.round(w)}`;
    if (key === shadowKey) return;
    shadowKey = key;
    sC.copy(sR).multiplyScalar(u).addScaledVector(sU, v).addScaledVector(sL, w);
    sun.target.position.copy(sC);
    sun.position.copy(sC).addScaledVector(sL, SHADOW_DIST);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  }

  function setListener(pos) {
    if (!pos) return;
    listener.x = pos.x ?? pos.X ?? 0;
    listener.y = pos.y ?? 1.5;
    listener.z = pos.z ?? 0;
    followShadow(listener.x, listener.z);
  }

  function bindSfx(s) { sfx = s; }

  function startle(x, z) {
    const dx = (x ?? 0) - ROOST.x, dz = (z ?? 0) - ROOST.z;
    if (dx * dx + dz * dz > 38 * 38) return;
    for (const b of flock.birds) {
      b.mode = 2;
      b.flee = 0;
    }
  }

  let buildView = false;
  function setBuildView(on) {
    // open air: nothing to hide, but push the haze back while the overview camera is up high
    buildView = !!(on || SHOT.build);
  }

  function updateWeather(dt) {
    if (weatherMode === 'auto') {
      weatherT += dt;
      const cycle = 300 + 120; // 5 min clear + 2 min drizzle
      const u = weatherT % cycle;
      rainTarget = u > 300 ? 1 : 0;
    }
    const k = 1 - Math.exp(-dt * 0.45);
    rainAmt += (rainTarget - rainAmt) * k;
    if (rainAmt < 0.01) rainAmt = rainAmt < 0.002 ? 0 : rainAmt;
    rain.mesh.visible = rainAmt > 0.02;
    rain.mat.uniforms.uAmt.value = rainAmt;
    rain.mat.uniforms.uTime.value = t;
    rain.mat.uniforms.uCenter.value.set(listener.x, listener.y, listener.z);
    floor.waterMat.uniforms.uTime.value = t;
    floor.waterMat.uniforms.uRain.value = rainAmt;
    smoke.mat.uniforms.uTime.value = t;
    smoke.mat.uniforms.uRain.value = rainAmt;
    steam.mat.uniforms.uTime.value = t;
    steam.mat.uniforms.uRain.value = rainAmt;
    const w = rainAmt;
    sky.material.uniforms.uTime.value = t;
    sky.material.uniforms.uRain.value = w;
    sky.material.uniforms.top.value.copy(skyTop0).lerp(_c.setHex(0x4a5a7a), w * 0.5);
    sky.material.uniforms.mid.value.copy(skyMid0).lerp(_c.setHex(0x8a98b0), w * 0.45);
    sky.material.uniforms.low.value.copy(skyLow0).lerp(_c.setHex(0xb4bccc), w * 0.4);
    sky.material.uniforms.fogC.value.setHex(w > 0.2 ? fogRain : fogClear);
    scene.fog.color.setHex(w > 0.2 ? fogRain : fogClear);
    scene.fog.near = (buildView ? FOG_NEAR + 80 : FOG_NEAR) - w * 60;
    scene.fog.far = (buildView ? FOG_FAR + 200 : FOG_FAR) - w * 380;
    scene.background.setHex(w > 0.2 ? 0x8a98b0 : ENV.skyMid);
    if (hemi) hemi.intensity = ENV.hemiI - w * 0.35;
    sun.intensity = ENV.sunI - w * 0.8;
    floor.puddleMat.roughness = 0.18 - w * 0.12;
    floor.puddleMat.metalness = 0.22 + w * 0.28;
    floor.puddleMat.opacity = 0.5 + w * 0.25;
    const spots = ripples.spots;
    for (let i = 0; i < RIPPLE_N; i++) {
      const sp = spots[i % spots.length];
      const u = (t * 0.35 + ripples.phases[i]) % 1;
      const s = (0.4 + u * 2.4) * (sp.rad * 1.6);
      _d.position.set(sp.x, (sp.y ?? 0) + 0.045, sp.z);
      _d.rotation.set(-Math.PI / 2, 0, 0);
      _d.scale.set(s, s, 1);
      _d.updateMatrix();
      ripples.mesh.setMatrixAt(i, _d.matrix);
    }
    ripples.mesh.instanceMatrix.needsUpdate = true;
    ripples.mat.opacity = w * 0.35;
    ripples.mesh.visible = w > 0.05;
    sfx?.setRain?.(w);
  }

  function updateTrain(dt) {
    if (SHOT.train) {
      if (!trainOn) spawnTrain();
      trainX = 14;
      train.setCars(12);
      train.group.visible = true;
      train.group.position.set(trainX, TRACK_Y, TRACK_Z);
      trainPos.x = trainX;
      trainPos.z = TRACK_Z;
      if (!horned) { horned = true; sfx?.setTrain?.(trainPos, { horn: true }); }
      else sfx?.setTrain?.(trainPos);
      return;
    }
    if (!trainOn) {
      waitTrain -= dt;
      if (waitTrain <= 0) spawnTrain();
      sfx?.setTrain?.(null);
      return;
    }
    trainX += trainSpeed * dt;
    const tail = trainX - trainCars * CAR_GAP - 14;
    train.group.position.set(trainX, TRACK_Y, TRACK_Z);
    trainPos.x = trainX;
    trainPos.z = TRACK_Z;
    const entering = trainX > -180 && trainX < 60;
    if (entering && !horned) { horned = true; sfx?.setTrain?.(trainPos, { horn: true }); }
    else sfx?.setTrain?.(trainPos);
    if (tail > TRAIN_RUN) {
      trainOn = false;
      train.group.visible = false;
      waitTrain = 90 + Math.abs(Math.sin(t * 3.1)) * 60;
      sfx?.setTrain?.(null);
    }
  }

  function updateCrane() {
    const x = CRANE.x + Math.sin(t * 0.07) * (CRANE.span / 2 - 3) + 4;
    const drop = 9.5 + Math.sin(t * 0.19) * 4;
    crane.trolley.position.x = x;
    crane.hook.position.x = x;
    crane.hook.position.y = CRANE.y - 0.55;
    crane.cable.scale.y = drop;
    crane.cable.position.y = -drop / 2;
    crane.mag.position.y = -drop - 0.15;
    crane.hook.rotation.z = Math.sin(t * 1.35) * 0.14;
    crane.hook.rotation.x = Math.sin(t * 1.12 + 0.6) * 0.1;
  }

  function updateBirds(dt) {
    circleT += dt;
    const mesh = flock.mesh;
    for (let i = 0; i < BIRD_N; i++) {
      const b = flock.birds[i];
      const perchX = ROOST.x + (i - BIRD_N / 2) * 1.15;
      const perchZ = ROOST.z + (i % 2) * 0.35;
      if (b.mode === 0) {
        if ((circleT + i * 1.7) % 28 < dt + 0.05 && i % 3 === (circleT | 0) % 3) b.mode = 1;
        b.x = perchX; b.y = ROOST.y; b.z = perchZ;
        _d.position.set(b.x, b.y, b.z);
        _d.rotation.set(0, i * 0.4, 0);
        _d.scale.set(1, 1, 1);
      } else if (b.mode === 1) {
        const a = t * 0.55 + i * 0.62;
        const r = 6 + (i % 4);
        b.x = ROOST.x + Math.cos(a) * r;
        b.z = ROOST.z + Math.sin(a) * r * 0.7;
        b.y = ROOST.y + 1.2 + Math.sin(a * 2 + i) * 0.6;
        _d.position.set(b.x, b.y, b.z);
        _d.rotation.set(Math.sin(t * 18 + i) * 0.35, -a + Math.PI / 2, 0);
        _d.scale.set(1, 1, 1);
        if ((circleT + i) % 22 < dt) b.mode = 0;
      } else {
        b.flee += dt;
        const a = t * 1.8 + i;
        b.x += Math.cos(a) * 9 * dt;
        b.z += Math.sin(a) * 9 * dt;
        b.y += (12 - b.flee * 2) * dt;
        _d.position.set(b.x, b.y, b.z);
        _d.rotation.set(Math.sin(t * 22 + i) * 0.5, -a, 0);
        _d.scale.set(1, 1, 1);
        if (b.flee > 5) {
          b.mode = 1;
          b.flee = 0;
        }
      }
      _d.updateMatrix();
      mesh.setMatrixAt(i, _d.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  function update(dt) {
    t += dt;
    updateWeather(dt);
    updateTrain(dt);
    updateCrane();
    updateBirds(dt);
  }

  if (SHOT.train) spawnTrain();
  if (SHOT.rain) setWeather('drizzle');
  followShadow(0, 60);
  update(0);

  return {
    sun, ground: floor.ground, setBuildView, update,
    setWeather, startle, setListener, bindSfx,
    get rain() { return rainAmt; },
    get weather() { return weatherMode; },
  };
}

