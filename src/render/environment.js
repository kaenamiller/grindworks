// Sun-drenched cyber-plaza yard + bright district skyline. Procedural canvas textures, JSR-style daylight.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H } from '../config.js';
import { toon, celUniforms } from './toon.js';
import { PostComposer } from './postprocess.js';
import { getTerrain, buildTerrainMeshes, waterRects, shoreSegments, WATER_Y, SEABED, RIM_Y, PLANTERS, RING_PYLONS, LAYOUT, PADS, WEAR, QUAY_RAILS, QUAY_RAIL_H, QUAY_RAIL_POST_GAP,
  WALL_BAYS, WALL_RAILS, WALL_RAIL_H, SCENERY, SIGNS, BOARDS, VIADUCT, kioskPoses, stairRailPath,
  WALL_QUARTERS, WQ_SKIN_X0, WQ_LIP, WQ_TOE, WQ_TAPER, WQ_RUN, HUB_QUARTERS, hubQuarterWorld, hubCopingSpan, hubCheeks, COLORS, evalSurface,
  SKATE_FURNITURE, KICKERS, kickerT, NW_STATION } from '../world/terrain.js';
import { graffitiTag, poster, smokePuff, rippleRing, paintTag, drawNeon } from './textures.js';

const _d = new THREE.Object3D();
const _c = new THREE.Color();

const ENV = {
  skyTop: 0x1f7ae0,   // rich cerulean / cobalt zenith
  skyMid: 0x58b8ff,   // vivid sky blue
  skyLow: 0xffe9b8,   // warm sunlit cream-gold horizon
  fog: 0xb8dcff,      // soft bright cyan-lavender distance haze
  sun: 0xfff4d6,      // warm bright sunlight
  hemiSky: 0xd8efff,
  hemiGnd: 0x7488ad,  // Direction G cool slate-blue bounce (matches the cel shadow band)
  ambient: 0xd4def0,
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
// Direction G ("Vertical Skyway Drydock") master palette: sunlit cream concrete, cool slate/charcoal
// structure, matte white titanium, restrained safety-coral + ochre accents, turquoise harbor water.
const G = {
  cream: '#efe2c8', cream2: '#e5d8be', white: '#f2f0ea', white2: '#e2e0da', conc: '#d9d3c6',
  slate: '#3b465e', char: '#283044', slateM: '#4a5672', slateL: '#5a6b88', slateB: '#9fb0cc', haze: '#c9d3e6',
  coral: '#f06438', ochre: '#f2b830', turq: '#22b5c8', steel: '#4e6a9a', glass: '#7f9cc8',
};
const SUN_V = new THREE.Vector3(-90, 72, 48).normalize();
// Baked shadow side for unlit MeshBasic scenery: read straight from toon.js so it always matches the
// live cel shadow band (Direction G cool slate-blue #7488AD family).
const CEL_SHADE = (() => { const v = celUniforms.uCelShadow.value; return new THREE.Color().setRGB(v.x, v.y, v.z); })();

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

// Mural atlas (1024²): 4 wide murals 512×256, 8 tags 256×128, 5 gig posters 204×256.
const MU = 1024;
const MURALS = [
  ['GRIND', G.coral, [G.turq, G.ochre, '#7a5cc8']],
  ['FLOW', G.turq, [G.coral, G.ochre, G.steel]],
  ['CYBER', G.ochre, ['#7a5cc8', G.turq, G.coral]],
  ['WORKS', G.ochre, [G.steel, G.coral, G.turq]],
];
const TAGS = [
  ['SCAB', G.coral], ['NULL', G.turq], ['GG', G.ochre], ['NOBOSS', '#9ad94a'],
  ['SHIFT', G.coral], ['JAM', '#9a7cf0'], ['RIDE', G.turq], ['ZOOM', G.ochre],
];
const muralRect = (i) => [(i % 2) * 512 + 2, Math.floor(i / 2) * 256 + 2, 508, 252];
const tagRect = (i) => [(i % 4) * 256, 512 + Math.floor(i / 4) * 128, 256, 128];
const posterRect = (i) => [i * 204 + 2, 768, 200, 254];

/** Full-bleed rectangular wall piece (sized for the recessed TerraceWallBay alcoves). */
function drawMural(g, x, y, w, h, text, color, bgs, seed) {
  const r = rand(seed * 7 + 3);
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = bgs[0]; g.fillRect(x, y, w, h);
  // bold diagonal colour slabs, a sun disc, a halftone field and speed bars
  g.fillStyle = bgs[1];
  g.beginPath(); g.moveTo(x, y + h * 0.78); g.lineTo(x + w * 0.5, y); g.lineTo(x + w * 0.74, y); g.lineTo(x + w * 0.22, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
  g.fillStyle = bgs[2];
  g.beginPath(); g.arc(x + w * (0.74 + r() * 0.08), y + h * 0.46, h * 0.36, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let k = 0; k < 90; k++) { const px = x + w * 0.04 + (k % 15) * w * 0.022, py = y + h * 0.1 + Math.floor(k / 15) * h * 0.06; g.beginPath(); g.arc(px, py, 1.5 + (k % 15) * 0.25, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(40,48,68,0.35)';
  for (let k = 0; k < 5; k++) g.fillRect(x + w * (0.55 + k * 0.07), y + h * 0.82, w * 0.05, h * 0.1);
  g.restore();
  g.save();
  g.translate(x + w / 2, y + h / 2 + 6);
  g.rotate((r() - 0.5) * 0.1);
  g.font = '900 120px Impact, "Arial Black", sans-serif';
  const tw = g.measureText(text).width;
  paintTag(g, text, { size: Math.min(128, 128 * (w * 0.78) / Math.max(1, tw)), color, seed, accent: bgs[2] === color ? G.ochre : bgs[2] });
  g.restore();
  // crisp charcoal border so the panel reads as a framed architectural insert
  g.strokeStyle = G.char; g.lineWidth = 6; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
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

// ---------------------------------------------------------------------------------------------
// Full-wall wildstyle murals. Atlas 2048² = four 2048×512 (4:1) full-bleed pieces: diagonal colour
// fields, ink-outlined geometric shards, bubbles, halftone, arrows, then a huge slanted 3D wildstyle
// word with drips + sparkles. Walls map the strip's height to their own full height and crop along u
// (never stretched), so a 12 m terrace wall and a 6 m bay both read as one continuous piece.
// ---------------------------------------------------------------------------------------------
const WS_W = 2048, WS_H = 512;
const PINK = '#ff4f8b', VIOLET = '#9a5cf0', LIME = '#a6f226', ICE = '#3fe6ff';
const WILD = [
  { word: 'GRINDWORKS', bg: '#2b2f63', pal: [PINK, G.turq, G.ochre, VIOLET, G.coral, LIME, ICE], fill: G.ochre, accent: PINK },
  { word: 'SKYWAY', bg: '#0f6f7c', pal: [G.ochre, PINK, VIOLET, G.coral, '#f2f0ea', LIME, ICE], fill: PINK, accent: G.ochre },
  { word: 'DRYDOCK', bg: '#5b2c7a', pal: [G.turq, G.ochre, PINK, LIME, G.coral, ICE, '#f2f0ea'], fill: LIME, accent: G.turq },
  { word: 'NOBOSS', bg: '#c94a28', pal: ['#2b2f63', G.turq, G.ochre, VIOLET, LIME, '#f2f0ea', PINK], fill: ICE, accent: '#2b2f63' },
];
const WILD_N = WILD.length;

function drawWildstyle(g, y0, spec, seed) {
  const r = rand(seed * 977 + 13), W = WS_W, H = WS_H, P = spec.pal;
  const pick = () => P[Math.floor(r() * P.length)];
  g.save();
  g.beginPath(); g.rect(0, y0, W, H); g.clip();
  g.translate(0, y0);
  g.lineJoin = 'miter'; g.miterLimit = 3;
  g.fillStyle = spec.bg; g.fillRect(0, 0, W, H);
  // 1. raking diagonal colour fields
  for (let i = 0; i < 11; i++) {
    const x = (i / 11) * W * 1.1 - 80 + (r() - 0.5) * 120, w = 120 + r() * 240;
    g.fillStyle = pick(); g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(x, H + 10); g.lineTo(x + w * 0.55, -10); g.lineTo(x + w * 0.55 + w * (0.25 + r() * 0.35), -10); g.lineTo(x + w * 0.8, H + 10); g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
  // 2. sunburst + bubbles
  for (let k = 0; k < 2; k++) {
    const cx = W * (0.15 + 0.7 * r()), cy = H * (0.3 + 0.4 * r()), R = H * (0.7 + r() * 0.4);
    g.fillStyle = 'rgba(255,255,255,0.13)';
    for (let a = 0; a < 24; a += 2) {
      const a0 = (a / 24) * Math.PI * 2, a1 = ((a + 1) / 24) * Math.PI * 2;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R); g.lineTo(cx + Math.cos(a1) * R, cy + Math.sin(a1) * R); g.closePath(); g.fill();
    }
  }
  for (let i = 0; i < 7; i++) {
    const cx = r() * W, cy = r() * H, R = 30 + r() * 90;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = pick(); g.fill();
    g.lineWidth = 8; g.strokeStyle = INK; g.stroke();
    g.beginPath(); g.arc(cx - R * 0.25, cy - R * 0.25, R * 0.62, Math.PI * 1.05, Math.PI * 1.55); g.lineWidth = R * 0.12; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke();
  }
  // 3. ink-outlined geometric shards
  for (let i = 0; i < 30; i++) {
    const cx = r() * W, cy = r() * H, s = 36 + r() * 110, n = 3 + Math.floor(r() * 3);
    g.beginPath();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r() * 0.8, rr = s * (0.45 + r() * 0.8);
      g[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr * 1.7, cy + Math.sin(a) * rr);
    }
    g.closePath(); g.fillStyle = pick(); g.fill(); g.lineWidth = 7; g.strokeStyle = INK; g.stroke();
    if (r() < 0.5) { g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.stroke(); }
  }
  // 4. halftone fields + speed bars
  for (let k = 0; k < 3; k++) {
    const x0 = r() * W * 0.85, y0b = r() * H * 0.7, col = r() < 0.5 ? 'rgba(255,255,255,0.75)' : 'rgba(27,18,48,0.5)';
    g.fillStyle = col;
    for (let i = 0; i < 14; i++) for (let j = 0; j < 7; j++) {
      g.beginPath(); g.arc(x0 + i * 18 + (j & 1) * 9, y0b + j * 16, 1.5 + i * 0.45, 0, Math.PI * 2); g.fill();
    }
  }
  for (let k = 0; k < 4; k++) {
    const y = H * (0.12 + r() * 0.76), x = r() * W * 0.8, w = 200 + r() * 400, col = pick();
    for (let j = 0; j < 3; j++) { g.fillStyle = INK; g.fillRect(x + j * 30 - 4, y + j * 22 - 4, w - j * 60 + 8, 16); g.fillStyle = col; g.fillRect(x + j * 30, y + j * 22, w - j * 60, 8); }
  }
  // 5. wildstyle arrows (ink stroke under a colour stroke, chunky heads)
  const arrow = (pts, col, wd) => {
    for (const [lw, c] of [[wd + 16, INK], [wd, col]]) {
      g.lineWidth = lw; g.strokeStyle = c; g.lineCap = 'butt';
      g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.stroke();
    }
    const [x1, y1] = pts[pts.length - 1], [x0, y0a] = pts[pts.length - 2], a = Math.atan2(y1 - y0a, x1 - x0), h = wd * 2.4;
    g.beginPath(); g.moveTo(x1 + Math.cos(a) * h, y1 + Math.sin(a) * h);
    g.lineTo(x1 + Math.cos(a + 2.2) * h, y1 + Math.sin(a + 2.2) * h); g.lineTo(x1 + Math.cos(a - 2.2) * h, y1 + Math.sin(a - 2.2) * h); g.closePath();
    g.fillStyle = col; g.fill(); g.lineWidth = 8; g.strokeStyle = INK; g.stroke();
  };
  for (let i = 0; i < 7; i++) {
    const x = r() * W, y = r() * H, n = 3 + Math.floor(r() * 2), pts = [[x, y]];
    for (let k = 1; k < n; k++) pts.push([pts[k - 1][0] + 60 + r() * 160, pts[k - 1][1] + (r() - 0.5) * 220]);
    arrow(pts, pick(), 16 + r() * 14);
  }
  // 6. the piece: a huge slanted 3D word
  g.save();
  g.font = '900 100px Impact, "Arial Black", sans-serif';
  const tw = [...spec.word].reduce((a, ch) => a + g.measureText(ch).width * 0.92, 0);
  const size = Math.min(430, 100 * (W * 0.84) / Math.max(1, tw));
  g.translate(W / 2 + 30, H * 0.5 + size * 0.26);
  g.transform(1, 0, -0.2, 1, 0, 0);
  paintTag(g, spec.word, { size, color: spec.fill, accent: spec.accent, fill2: '#ffffff', seed: seed + 3 });
  g.restore();
  // 7. drips, sparkles, splatter
  for (let i = 0; i < 26; i++) {
    const x = r() * W, y = H * (0.55 + r() * 0.25), l = 20 + r() * 90, w = 5 + r() * 7, col = r() < 0.5 ? spec.fill : pick();
    g.fillStyle = col; g.fillRect(x - w / 2, y, w, l);
    g.beginPath(); g.arc(x, y + l, w * 0.75, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 14; i++) {
    const x = r() * W, y = r() * H, s = 10 + r() * 22;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.22, y - s * 0.22); g.lineTo(x + s, y); g.lineTo(x + s * 0.22, y + s * 0.22);
    g.lineTo(x, y + s); g.lineTo(x - s * 0.22, y + s * 0.22); g.lineTo(x - s, y); g.lineTo(x - s * 0.22, y - s * 0.22); g.closePath(); g.fill();
  }
  for (let i = 0; i < 160; i++) { g.fillStyle = pick(); g.beginPath(); g.arc(r() * W, r() * H, 1 + r() * 4, 0, Math.PI * 2); g.fill(); }
  g.restore();
}

let _wildAtlas = null, _wildMat = null;
function wildAtlas() {
  if (_wildAtlas) return _wildAtlas;
  const c = document.createElement('canvas');
  c.width = WS_W; c.height = WS_H * WILD_N;
  const g = c.getContext('2d');
  WILD.forEach((spec, i) => drawWildstyle(g, i * WS_H, spec, i + 1));
  _wildAtlas = atlasTex(c);
  _wildAtlas.anisotropy = 8;
  return _wildAtlas;
}
/** Cel mural material: atlas x baked contact AO in vertex colours; pulled toward the camera so it never z-fights. */
function wildMat() {
  if (_wildMat) return _wildMat;
  _wildMat = toon(0xffffff, { map: wildAtlas(), vertexColors: true, roughness: 0.9, wear: 0, grime: 0, noCache: true });
  _wildMat.polygonOffset = true; _wildMat.polygonOffsetFactor = -1; _wildMat.polygonOffsetUnits = -2;
  return _wildMat;
}
/** u (0..1 along a strip) + v (0..1 up the wall) -> atlas UV for wildstyle strip i. */
const wildUV = (i, u, v) => [u, 1 - (((i % WILD_N) + 1) - v) / WILD_N];
// contact AO baked into the mural vertices: dark at the wall foot, soft shadow under the coping lip
function muralAO(y, foot, top) {
  const a = y - foot, b = top - y;
  const lo = a < 0.35 ? 0.6 + (a / 0.35) * 0.26 : a < 1.0 ? 0.86 + ((a - 0.35) / 0.65) * 0.14 : 1;
  const hi = b < 0.3 ? 0.8 + (b / 0.3) * 0.18 : 0.98;
  return Math.min(lo, hi);
}

/**
 * Conforming full-wall mural along one retaining-wall run. run = [x0, z0, x1, z1, nx, nz, strip], with
 * (nx, nz) pointing to the low side. Columns follow the wall foot (ramps, banks) and the coping (stair
 * cheeks step down), the strip's height spans the wall's full height and long walls split into several
 * pieces cycling the four strips. Returns geometry pieces.
 */
function muralRunGeos(terrain, run, seed) {
  const [x0, z0, x1, z1, nx, nz, strip] = run;
  const L = Math.hypot(x1 - x0, z1 - z0), ax = (x1 - x0) / L, az = (z1 - z0) / L;
  const n = Math.max(1, Math.round(L / 0.5)), du = L / n;
  const cols = [];
  let yLo = Infinity, yHi = -Infinity;
  for (let i = 0; i < n; i++) {
    let foot = -Infinity, top = Infinity;
    for (const f of [0.06, 0.5, 0.94]) {
      const s = (i + f) * du, px = x0 + ax * s, pz = z0 + az * s;
      foot = Math.max(foot, terrain.heightAt(px + nx * 0.25, pz + nz * 0.25));
      top = Math.min(top, terrain.heightAt(px - nx * 0.25, pz - nz * 0.25));
    }
    const t = top - 0.34;
    const ok = t - foot > 0.45;
    cols.push(ok ? [foot, t] : null);
    if (ok) { yLo = Math.min(yLo, foot); yHi = Math.max(yHi, t); }
  }
  if (!(yHi > yLo)) return [];
  const Hm = yHi - yLo, aspect = WS_W / WS_H, ratio = L / (Hm * aspect);
  // one piece per ~4:1 of wall: a piece may stretch up to ~1.45x (wildstyle tolerates wide letters) so
  // a terrace wall shows one whole word; shorter walls crop round the word's centre
  const pieces = Math.max(1, Math.round(ratio / 1.2)), Lp = L / pieces, rp = ratio / pieces;
  const r = rand(seed * 131 + 7);
  const span = rp >= 0.8 ? 1 : rp;
  const u0s = [...Array(pieces)].map(() => span >= 1 ? 0 : Math.max(0, Math.min(1 - span, 0.5 - span / 2 + (r() - 0.5) * 0.3)));
  const pos = [], nor = [], uv = [], col = [];
  const flip = (-az * nx + ax * nz) < 0;   // (along x up) . n
  const off = 0.035;
  for (let i = 0; i < n; i++) {
    const c = cols[i];
    if (!c) continue;
    const [foot, top] = c;
    const p = Math.min(pieces - 1, Math.floor((i * du + du * 0.5) / Lp)), si = strip + p;
    const sA = i * du, sB = (i + 1) * du;
    // the piece must read left -> right for someone facing the wall: walk u backwards on mirrored runs
    const uOf = (s) => { const t = flip ? (p + 1) * Lp - s : s - p * Lp; return Math.min(1, u0s[p] + (t / Lp) * span); };
    const rows = [foot, foot + 0.35, foot + 1.0, top - 0.3, top].filter((y, k, a) => y >= foot && y <= top && (k === 0 || y > a[k - 1] + 0.02));
    for (let k = 0; k + 1 < rows.length; k++) {
      const ya = rows[k], yb = rows[k + 1];
      const V = [[sA, ya], [sB, ya], [sB, yb], [sA, yb]];
      const order = flip ? [0, 3, 1, 1, 3, 2] : [0, 1, 3, 1, 2, 3];
      for (const q of order) {
        const [s, y] = V[q];
        pos.push(x0 + ax * s + nx * off, y, z0 + az * s + nz * off);
        nor.push(nx, 0, nz);
        uv.push(...wildUV(si, uOf(s), (y - yLo) / Hm));
        const a = muralAO(y, foot, top);
        col.push(a, a, a);
      }
    }
  }
  if (!pos.length) return [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return [g];
}

// Neon atlas (1024×768): glowing tube lettering + solid LED strip swatches (+ two full-width station rows at y 512..768).
const NE_W = 1024, NE_H = 768;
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
  nwTerminus: [0, 512, 1024, 128],
  track02: [0, 640, 1024, 128],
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
  n('nwTerminus', NW_STATION.marquee, PAL.cyan);
  n('track02', NW_STATION.portal.text, PAL.coral);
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
const LAND = '#ddd5c4';   // outer city paving at the berm rim (slightly cooler than the plaza cream)
const SHADOW_HALF = 70, SHADOW_DIST = 170;

function addLights(scene) {
  const hemi = new THREE.HemisphereLight(ENV.hemiSky, ENV.hemiGnd, ENV.hemiI);
  scene.add(hemi);
  const fill = new THREE.AmbientLight(ENV.ambient, ENV.ambI);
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
  // crisp graphic-novel cast shadows: minimal PCF kernel, tight biases (toon.js quantizes the edge)
  sun.shadow.radius = 1;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.022;
  scene.add(sun);
  scene.add(sun.target);
  return sun;
}

/**
 * Poured-concrete deck map: one 16 m tile (64 px/m) of 4 m slabs laid in running bond (odd rows offset 2 m,
 * the same layout terrain.js tints per slab), crisp expansion joints with a sunlit lip, sparse saw-cut control
 * joints, a 0.5 m paver header band, faint form-tie dots, mottling and hairline cracks. Replaces the uniform
 * 2 m grid that read as a checkerboard.
 */
function slabTexture() {
  const S = 1024, PX = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), r = rand(731);
  // world (x, z) metres in the tile -> canvas (u, v) px (UV v runs up the canvas, flipY)
  const Y = (zm) => S - zm * PX;
  g.fillStyle = '#e6e0d4'; g.fillRect(0, 0, S, S);
  const slabs = [];
  for (let row = 0; row < 4; row++) {
    const off = (row & 1) * 2;
    for (let k = -1; k < 4; k++) slabs.push([k * 4 + off, row * 4]);
  }
  for (const [x0, z0] of slabs) {
    const v = 226 + Math.floor(r() * 12);
    g.fillStyle = `rgb(${v},${v - 5},${v - 14})`;
    g.fillRect(x0 * PX, Y(z0 + 4), 4 * PX, 4 * PX);
    const grd = g.createLinearGradient(x0 * PX, Y(z0 + 4), (x0 + 4) * PX, Y(z0));
    grd.addColorStop(0, 'rgba(255,253,246,0.14)'); grd.addColorStop(1, 'rgba(255,253,246,0)');
    g.fillStyle = grd; g.fillRect(x0 * PX, Y(z0 + 4), 4 * PX, 4 * PX);
  }
  // fine aggregate speckle + soft tonal mottling (never dark)
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = ['rgba(255,255,255,0.22)', 'rgba(110,124,160,0.09)', 'rgba(205,190,160,0.12)'][i % 3];
    g.fillRect(r() * S, r() * S, 2, 2);
  }
  for (let i = 0; i < 14; i++) {
    const x = r() * S, y = r() * S, rad = 60 + r() * 140, cool = r() < 0.5;
    const grd = g.createRadialGradient(x, y, 4, x, y, rad);
    grd.addColorStop(0, cool ? 'rgba(150,164,200,0.07)' : 'rgba(255,246,222,0.12)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // 0.5 m paver header band across the bottom slab row (breaks the slab rhythm every 16 m)
  for (let x = 0; x < 16; x += 0.5) {
    g.fillStyle = (x * 2) & 1 ? 'rgba(90,106,144,0.08)' : 'rgba(255,255,255,0.07)';
    g.fillRect(x * PX, Y(0.5), 0.5 * PX, 0.5 * PX);
    g.fillStyle = 'rgba(90,106,144,0.32)'; g.fillRect(x * PX, Y(0.5), 1, 0.5 * PX);
  }
  g.fillStyle = 'rgba(90,106,144,0.4)'; g.fillRect(0, Y(0.5), S, 2);
  // saw-cut control joints on roughly half the slabs (some split long-ways, some across, a few diagonal)
  g.strokeStyle = 'rgba(90,106,144,0.2)'; g.lineWidth = 1.2;
  slabs.forEach(([x0, z0], i) => {
    const kind = (i * 7 + 3) % 5;
    g.beginPath();
    if (kind === 0) { g.moveTo((x0 + 2) * PX, Y(z0)); g.lineTo((x0 + 2) * PX, Y(z0 + 4)); }
    else if (kind === 1) { g.moveTo(x0 * PX, Y(z0 + 2)); g.lineTo((x0 + 4) * PX, Y(z0 + 2)); }
    else if (kind === 2) { g.moveTo(x0 * PX, Y(z0)); g.lineTo((x0 + 4) * PX, Y(z0 + 4)); }
    g.stroke();
  });
  // form-tie dots near slab corners
  g.fillStyle = 'rgba(90,106,144,0.18)';
  for (const [x0, z0] of slabs) for (const [dx, dz] of [[0.35, 0.35], [3.65, 0.35], [0.35, 3.65], [3.65, 3.65]]) {
    g.beginPath(); g.arc((x0 + dx) * PX, Y(z0 + dz), 2.2, 0, Math.PI * 2); g.fill();
  }
  // hairline cracks
  g.strokeStyle = 'rgba(90,106,144,0.15)'; g.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 46; y += (r() - 0.5) * 46; g.lineTo(x, y); }
    g.stroke();
  }
  // expansion joints: slab edges (running bond) with a sunlit lip; the 16 m tile edge is a wider sealed joint
  const joint = (x, y, w, h, a) => { g.fillStyle = `rgba(78,92,128,${a})`; g.fillRect(x, y, w, h); };
  for (let row = 0; row < 4; row++) {
    const y = Y(row * 4 + 4), off = (row & 1) * 2;
    joint(0, y - 1, S, 3, row === 3 ? 0.55 : 0.42);
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(0, y + 2, S, 1);
    for (let k = 0; k <= 4; k++) {
      const x = ((k * 4 + off) % 16) * PX;
      joint(x - 1, y, 3, 4 * PX, off === 0 && k === 0 ? 0.55 : 0.42);
      g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 2, y, 1, 4 * PX);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(0.5, 0.5);               // terrain UVs are world / 8 -> one tile per 16 m
  return t;
}

function groundMaterial() {
  return toon(0xffffff, { map: slabTexture(), vertexColors: true, roughness: 0.92, metalness: 0.02, wear: 0, grime: 0.08 });
}

function waterMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uRain: { value: 0 },
    cDeep: { value: new THREE.Color(0x1590ae) }, cShallow: { value: new THREE.Color(0x22b5c8) },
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
  // Ground draws first so the ore-pit depth mask (renderOrder -8, world/pieces/ore.js) can open holes in it.
  ground.traverse((o) => { if (o.isMesh) o.renderOrder = -9; });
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
    // upper city terraces at the berm rim: warm cream paving, slate sea walls
    vc(planeXZ(-OUTER, -OUTER, OUTER, -HALF_H, RIM_Y), LAND),
    vc(planeXZ(-OUTER, -HALF_H, -HALF_W, 118, RIM_Y), LAND),
    vc(planeXZ(HALF_W, -HALF_H, OUTER, -70, RIM_Y), LAND),
    vBox(OUTER - HALF_W, RIM_Y - SEABED, 2, -(OUTER + HALF_W) / 2, (RIM_Y + SEABED) / 2, 117, G.slateM, true),
    vBox(OUTER - HALF_W, RIM_Y - SEABED, 2, (OUTER + HALF_W) / 2, (RIM_Y + SEABED) / 2, -71, G.slateM, true),
    vBox(OUTER - HALF_W, 0.5, 2.4, -(OUTER + HALF_W) / 2, RIM_Y + 0.05, 117, G.cream, true),
    vBox(OUTER - HALF_W, 0.5, 2.4, (OUTER + HALF_W) / 2, RIM_Y + 0.05, -71, G.cream, true),
    // far shores across the bay (cities stand on these)
    vc(planeXZ(-OUTER, 640, OUTER, OUTER, 0.6), '#d8d4c8'),
    vc(planeXZ(660, -70, OUTER, 640, 0.6), '#d8d4c8'),
  ];
  add(scene, meshOf(land, vcFlatMat()));

  // rain ripple spots on the harbor plaza (the old translucent puddle decals are gone; ripples only show in rain)
  const r = rand(3);
  const puddleSpots = [];
  for (let i = 0; i < 6; i++) {
    const rad = 1.2 + r() * 2.2;
    const x = -30 + r() * 80, z = 18 + r() * 40;
    if (x > 38 && x < 62) continue;
    puddleSpots.push({ x, z, rad, y: terrain.heightAt(x, z) });
  }
  return { ground, walls, water, waterMat, puddleSpots, terrain };
}

/** Neon signage + the giant framed murals on the 10 m foundry cliff (wall-bay murals arrive with the kit). */
function addWallArt(scene) {
  const mu = [], ne = [], decor = [];
  const onZ = (x, y, z, w, h, rect, face = 1) => mu.push(atlasPlane(w, h, rect, MU, MU, x, y, z + face * 0.12, face > 0 ? 0 : Math.PI));
  // giant murals on the foundry cliff over the sunken bowl yard, set into charcoal + coral frames
  // (sat 0.9 m low so the wall bays hanging off the +10 rim clear the frames)
  for (const [x, i] of [[76, 1], [92, 0]]) {
    onZ(x, 3.7, -70, 12.5, 6.1, muralRect(i));
    decor.push(vBox(13.3, 0.4, 0.3, x, 6.95, -69.85, G.char), vBox(13.3, 0.4, 0.3, x, 0.45, -69.85, G.char));
    decor.push(vBox(0.4, 6.9, 0.3, x - 6.45, 3.7, -69.85, G.char), vBox(0.4, 6.9, 0.3, x + 6.45, 3.7, -69.85, G.char));
    decor.push(vBox(13.3, 0.16, 0.34, x, 0.2, -69.83, G.coral));
  }
  const muM = meshOf(mu, toon(0xffffff, { map: muralAtlas(), alphaTest: 0.35, roughness: 0.9, wear: 0, grime: 0 }));
  if (muM) { muM.receiveShadow = true; muM.userData.noOutline = true; scene.add(muM); }

  // arrows up the long climb, FLOW over the Foundry Drop, PLAZA over the pier
  // (the hero GRINDWORKS neon now lives on the Harbor Steps portal lintel, see placeHarborKit)
  // (boards, sign panels and posts come from terrain.js BOARDS / SIGNS, which also give them their collision)
  for (const b of BOARDS) {
    const cy = (b.y0 + b.y1) / 2;
    decor.push(vBox(b.w, b.y1 - b.y0, b.d, b.x, cy, b.z, G.char));
    ne.push(neonPlane('arrows', 4.8, 1.15, b.x + Math.sin(b.ry) * 0.2, cy, b.z, b.ry));
  }
  for (const sg of SIGNS) {
    const cy = (sg.y0 + sg.y1) / 2, face = sg.face ?? (sg.z > 0 ? -1 : 1);   // explicit face, else back toward the map
    decor.push(vBox(sg.w, sg.y1 - sg.y0, sg.d, sg.x, cy, sg.z, G.char));
    ne.push(neonPlane(sg.neon, sg.neonW ?? sg.w - 0.6, sg.y1 - sg.y0 - 0.3, sg.x, cy, sg.z + face * 0.2, face < 0 ? Math.PI : 0));
    for (const [px, pz] of sg.posts) decor.push(vBox(sg.postW, sg.postY1 - sg.postY0, sg.postW, px, (sg.postY0 + sg.postY1) / 2, pz, G.slateM));
  }
  add(scene, neonMesh(ne));
  const decorM = meshOf(decor, vcToonMat());
  if (decorM) { decorM.castShadow = true; decorM.receiveShadow = true; scene.add(decorM); }
}

/**
 * Dressing for the tiered skate architecture: conforming full-wall wildstyle murals over every bare
 * retaining-wall run in MURAL_RUNS (launch terraces, roll-in terrace, Harbor Steps cheeks, plaza walls)
 * and steel handrails down every stair set that lists rail lines in terrain.js.
 */
function addSkateDressing(scene, terrain) {
  const art = [], steel = [];
  MURAL_RUNS.forEach((run, i) => art.push(...muralRunGeos(terrain, run, i + 1)));
  // handrails: straight rail parallel to the nose line, flat 0.4 m extensions, three posts
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const st of LAYOUT.STAIRS) for (const lat of st.rail ?? []) {
    const { at, uEnd, railY } = stairRailPath(terrain, st, lat);
    const pts = [-0.45, 0, uEnd, uEnd + 0.45].map(u => { const [px, pz] = at(u); return V3(px, railY(u), pz); });
    for (let i = 0; i < 3; i++) steel.push(vc(rodGeo(pts[i], pts[i + 1], 0.048, 6), '#aeb6c6'));
    for (const u of [-0.3, uEnd / 2, uEnd + 0.3]) {
      const [px, pz] = at(u), gy = terrain.heightAt(px, pz);
      steel.push(vc(rodGeo(V3(px, gy - 0.05, pz), V3(px, railY(u), pz), 0.04, 6), '#aeb6c6'));
      steel.push(vBox(0.2, 0.06, 0.2, px, gy + 0.03, pz, G.char));
    }
  }
  // waterfront guardrails + wall-bay deck handrails (terrain.js QUAY_RAILS / WALL_RAILS drive the collision wall + grind
  // rail, so the steel can never drift from the physics)
  const guardrail = (r, H, gap) => {
    const len = Math.hypot(r.x1 - r.x0, r.z1 - r.z0), n = Math.max(1, Math.round(len / gap));
    const at = (i, y) => V3(r.x0 + (r.x1 - r.x0) * i / n, r.y + y, r.z0 + (r.z1 - r.z0) * i / n);
    steel.push(vc(rodGeo(at(0, H), at(n, H), 0.05, 6), '#aeb6c6'));
    steel.push(vc(rodGeo(at(0, H * 0.5), at(n, H * 0.5), 0.035, 6), '#8f99ac'));
    for (let i = 0; i <= n; i++) { const b = at(i, 0), t = at(i, H); steel.push(vc(rodGeo(b, t, 0.045, 6), '#aeb6c6')); steel.push(vBox(0.2, 0.06, 0.2, b.x, b.y + 0.03, b.z, G.char)); }
  };
  for (const r of QUAY_RAILS) guardrail(r, QUAY_RAIL_H, QUAY_RAIL_POST_GAP);
  for (const r of WALL_RAILS) guardrail(r, WALL_RAIL_H, 2);
  const artM = meshOf(art, wildMat());
  if (artM) { artM.receiveShadow = true; artM.userData.noOutline = true; artM.name = 'skateWallArt'; scene.add(artM); }
  const body = meshOf(steel, vcToonMat());
  if (body) { body.castShadow = true; body.receiveShadow = true; body.name = 'skateDressing'; scene.add(body); }
}

// ---------- west-wall vert quarter pipes: smooth poured transition skin, steel coping, painted trim ----------
// The 1 m terrain mesh can't hold a tight 4.8 m radius, so terrain.js sinks its quads 0.4 m under each quarter and
// this skin (sampled straight from evalSurface, i.e. exactly the physics surface + 1 cm) is what the rider sees.
function addWallQuarters(scene) {
  const skin = [], steel = [];
  const o = {}, lift = 0.01;
  const S = (x, z) => evalSurface(x, z, o) + lift;
  const cols = COLORS.map(c => new THREE.Color(c));
  // x stations: 0.5 m over the berm + deck, 7.5 cm down the transition (dense where the curve is tight)
  const xs = [];
  for (let x = WQ_SKIN_X0; x < WQ_LIP - 1e-6; x += 0.5) xs.push(x);
  for (let x = WQ_LIP; x < WQ_TOE - 1e-6; x += 0.075) xs.push(x);
  xs.push(WQ_TOE);
  for (const q of WALL_QUARTERS) {
    const pos = [], nor = [], col = [], uv = [];
    const zs = [];
    for (let z = q.z0; z < q.z1 - 1e-6; z += 0.5) zs.push(z);
    zs.push(q.z1 - 1e-4);
    const nrm = (x, z) => {
      const e = 0.05, xa = Math.max(WQ_SKIN_X0 + 1e-4, x - e), xb = Math.min(WQ_TOE - 1e-4, x + e);
      const gx = (S(xb, z) - S(xa, z)) / (xb - xa), gz = (S(x, Math.min(q.z1 - 1e-4, z + e)) - S(x, Math.max(q.z0, z - e))) / (2 * e);
      return new THREE.Vector3(-gx, 1, -gz).normalize();
    };
    for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
      const x0 = Math.max(xs[i], WQ_SKIN_X0 + 1e-4), x1 = Math.min(xs[i + 1], WQ_TOE - 1e-4), z0 = zs[j], z1 = zs[j + 1];
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      evalSurface(cx, cz, o);
      // same palette as the terrain: 25 transition face, 19 lip band, 18/20 hatched deck, 12 berm
      const c = cols[o.col] ?? cols[25];
      const v = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => ({ x, z, y: S(x, z), n: nrm(x, z) }));
      for (const k of [0, 2, 1, 1, 2, 3]) {
        const p = v[k];
        pos.push(p.x, p.y, p.z); nor.push(p.n.x, p.n.y, p.n.z); col.push(c.r, c.g, c.b); uv.push(p.x / 8, p.z / 8);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    skin.push(g);
    // steel coping pipe over the full-height lip (the grind line in terrain.js), charcoal end caps
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    const za = q.z0 + WQ_TAPER, zb = q.z1 - WQ_TAPER, n = Math.ceil((zb - za) / 1);
    for (let k = 0; k < n; k++) {
      const z0 = za + (zb - za) * k / n, z1 = za + (zb - za) * (k + 1) / n;
      steel.push(vc(rodGeo(V3(WQ_LIP + 0.02, S(WQ_LIP, z0) - 0.03, z0), V3(WQ_LIP + 0.02, S(WQ_LIP, z1) - 0.03, z1), 0.065, 10), '#aeb6c6'));
    }
    for (const z of [za, zb]) steel.push(vBox(0.2, 0.16, 0.08, WQ_LIP + 0.02, S(WQ_LIP, z) - 0.05, z, G.char));
  }
  // dispatch-hub backstop quarters: same skin + coping, laid out in each quarter's own (v along the rise, a lateral) frame
  for (const q of HUB_QUARTERS) {
    const pos = [], nor = [], col = [], uv = [];
    const vs = [];
    for (let v = 0; v < WQ_RUN - 1e-6; v += 0.075) vs.push(v);
    for (let v = WQ_RUN; v < q.skin - 1e-6; v += 0.5) vs.push(v);
    vs.push(q.skin);
    const as = [];
    for (let a = q.a0; a < q.a1 - 1e-6; a += 0.5) as.push(a);
    as.push(q.a1 - 1e-4);
    const W = (v, a) => hubQuarterWorld(q, Math.min(Math.max(v, 1e-4), q.skin - 1e-4), a);
    const nrm = (x, z) => {
      const e = 0.05;
      const gx = (S(x + e, z) - S(x - e, z)) / (2 * e), gz = (S(x, z + e) - S(x, z - e)) / (2 * e);
      return new THREE.Vector3(-gx, 1, -gz).normalize();
    };
    for (let j = 0; j + 1 < as.length; j++) for (let i = 0; i + 1 < vs.length; i++) {
      const p0 = W(vs[i], as[j]), p1 = W(vs[i + 1], as[j + 1]);
      const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x), z0 = Math.min(p0.z, p1.z), z1 = Math.max(p0.z, p1.z);
      // pull the normal samples just inside the quarter so the finite difference never reads the floor past the toe
      const ins = (x, z) => { const c = W((vs[i] + vs[i + 1]) / 2, (as[j] + as[j + 1]) / 2); return { x: x + (c.x - x) * 0.02, z: z + (c.z - z) * 0.02 }; };
      evalSurface((x0 + x1) / 2, (z0 + z1) / 2, o);
      const c = cols[o.col] ?? cols[25];
      const v = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => { const n = ins(x, z); return { x, z, y: S(x, z), n: nrm(n.x, n.z) }; });
      for (const k of [0, 2, 1, 1, 2, 3]) {
        const p = v[k];
        pos.push(p.x, p.y, p.z); nor.push(p.n.x, p.n.y, p.n.z); col.push(c.r, c.g, c.b); uv.push(p.x / 8, p.z / 8);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    skin.push(g);
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    // coping pipe hugs the lip, 2 cm in toward the toe (as the west-wall quarters)
    const L = (a) => { const w = hubQuarterWorld(q, WQ_RUN - 0.02, a); return V3(w.x, S(w.x, w.z) - 0.03, w.z); };
    const [aa, ab] = hubCopingSpan(q), n = Math.ceil((ab - aa) / 1);
    for (let k = 0; k < n; k++) steel.push(vc(rodGeo(L(aa + (ab - aa) * k / n), L(aa + (ab - aa) * (k + 1) / n), 0.065, 10), '#aeb6c6'));
    const alongX = q.rise[1] === 'x';
    if (!q.cheeks) for (const a of [aa, ab]) { const p = L(a); steel.push(vBox(alongX ? 0.08 : 0.2, 0.16, alongX ? 0.2 : 0.08, p.x, p.y - 0.02, p.z, G.char)); }
    // sealed (water-backed) quarters: poured cheek walls from the floor to 1 m over the deck, coral safety cap + charcoal
    // base band (terrain.js hubCheeks gives them their collision)
    for (const c of hubCheeks(q)) {
      const w = c.x1 - c.x0, d = c.z1 - c.z0, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2, h = c.top - c.y0;
      steel.push(vBox(w, h - 0.12, d, cx, c.y0 + (h - 0.12) / 2, cz, G.conc));
      steel.push(vBox(w + 0.06, 0.12, d + 0.06, cx, c.top - 0.06, cz, G.coral));
      steel.push(vBox(w + 0.02, 0.35, d + 0.02, cx, c.y0 + 0.175, cz, G.char));
    }
  }
  const m = new THREE.Mesh(merge(skin), groundMaterial());
  m.name = 'wallQuarters'; m.receiveShadow = true; m.renderOrder = -9;
  scene.add(m);
  const body = meshOf(steel, vcToonMat());
  if (body) { body.castShadow = true; body.receiveShadow = true; body.name = 'wallQuarterCoping'; scene.add(body); }
}

// ---------- skate furniture: long canopy benches, planter wing ledges, launch kickers ----------
// Everything is drawn from terrain.js SKATE_FURNITURE / KICKERS, the same lists that give the collision blocks, the
// kicker heightfield and the grind lines, so the art, the physics and the coping can never drift apart.
const STEEL_LIP = '#aeb6c6';
function addSkateFurniture(scene) {
  const body = buildSkateFurnitureMesh();
  if (body) scene.add(body);
}
/** Skate furniture + kicker art as one merged mesh, built from the current SKATE_FURNITURE / KICKERS (null if empty). */
export function buildSkateFurnitureMesh() {
  const parts = [];
  for (const f of SKATE_FURNITURE) {
    const c = Math.cos(f.ry), n = Math.sin(f.ry), L = f.len, D = f.dep, T = f.top, fz = f.front * D / 2;
    // local (ox, oz) box -> world, rotated with the furniture
    const B = (w, h, d, ox, y, oz, color) => parts.push(vBox(w, h, d, f.cx + ox * c + oz * n, f.y + y, f.cz - ox * n + oz * c, color, false, f.ry));
    if (f.kind === 'bench') {
      // poured transit-platform skate bench: charcoal kick plate, warm concrete body, cream slab top slightly proud,
      // ochre end caps, coral paint stripe along the back, steel angle coping on the open front edge (the grind line)
      B(L, 0.1, D - 0.04, 0, 0.05, 0, G.char);
      B(L - 0.02, T - 0.18, D - 0.08, 0, 0.1 + (T - 0.18) / 2, 0, G.conc);
      B(L, 0.08, D + 0.04, 0, T - 0.04, 0, G.cream);
      for (const sx of [-1, 1]) B(0.14, T - 0.1, D - 0.02, sx * (L / 2 - 0.07), 0.1 + (T - 0.1) / 2 - 0.005, 0, G.ochre);
      B(L - 0.3, 0.012, 0.1, 0, T + 0.004, -fz * 0.72, G.coral);
      B(L, 0.06, 0.06, 0, T - 0.025, fz + f.front * 0.01, STEEL_LIP);
      // every 4 m a slate seat divider (low, sits behind the coping, never on the grind line)
      for (let x = -L / 2 + 2; x < L / 2 - 1; x += 4) B(0.08, 0.05, D * 0.42, x, T + 0.025, -fz * 0.45, G.slateM);
    } else {
      // planter wing ledge: same build-up as the kit planter (slate kick plate, concrete body, coral inlay band,
      // cream rim cap) so it reads as one long sculpted planter, plus steel angle on the outer coping line
      B(L, 0.12, D - 0.04, 0, 0.06, 0, G.slateM);
      B(L, 0.5, D - 0.06, 0, 0.37, 0, G.conc);
      B(L + 0.004, 0.06, D - 0.02, 0, 0.47, 0, G.coral);
      B(L, 0.12, D + 0.02, 0, T - 0.06, 0, G.cream);
      B(L, 0.05, 0.05, 0, T - 0.02, fz + f.front * 0.012, STEEL_LIP);
      // charcoal end cap on the free end (away from the planter)
      B(0.08, T - 0.14, D - 0.03, f.end * (L / 2 - 0.035), 0.12 + (T - 0.14) / 2 - 0.005, 0, G.char);
    }
  }
  // kickers: smooth skin sampled straight from the physics surface (+1 cm), sheer sides + back, hazard band at the lip
  const o = {}, lift = 0.012;
  const face = [], band = [], sides = [], trim = [], steel = [];
  for (const k of KICKERS) {
    const alongX = k.high[1] === 'x', sgn = k.high[0] === '+' ? 1 : -1;
    const u0 = alongX ? (sgn > 0 ? k.x0 : k.x1) : (sgn > 0 ? k.z0 : k.z1), run = alongX ? k.x1 - k.x0 : k.z1 - k.z0;
    const a0 = alongX ? k.z0 : k.x0, a1 = alongX ? k.z1 : k.x1;
    const W = (u, a) => { const along = u0 + sgn * Math.min(Math.max(u, 0.002), run - 0.002); return alongX ? [along, a] : [a, along]; };
    const base = evalSurface(...(alongX ? [u0 - sgn * 0.6, (a0 + a1) / 2] : [(a0 + a1) / 2, u0 - sgn * 0.6]), o);
    const S = (u, a) => { const [x, z] = W(u, Math.min(Math.max(a, Math.min(a0, a1) + 0.002), Math.max(a0, a1) - 0.002)); return evalSurface(x, z, o) + lift; };
    const N = 20, us = Array.from({ length: N + 1 }, (_, i) => run * i / N);
    const nrm = (u) => { const t = u / run, g = 2 * k.h * t / run; const d = alongX ? [-sgn * g, 1, 0] : [0, 1, -sgn * g]; const l = Math.hypot(...d); return d.map(v => v / l); };
    const pos = (u, a, y) => { const [x, z] = W(u, a); return [x, y, z]; };
    const tri = (arr, P, Nn) => { for (const i of [0, 1, 2, 2, 1, 3]) arr.push([P[i], Nn[i]]); };
    for (let i = 0; i < N; i++) {
      const ua = us[i], ub = us[i + 1], tgt = kickerT(k, ...W((ua + ub) / 2, (a0 + a1) / 2)) > 0.88 ? band : face;
      const P = [pos(ua, a0, S(ua, a0)), pos(ub, a0, S(ub, a0)), pos(ua, a1, S(ua, a1)), pos(ub, a1, S(ub, a1))];
      tri(tgt, P, [nrm(ua), nrm(ub), nrm(ua), nrm(ub)]);
      // coral edge trim along both face edges (2 mm over the skin)
      if (tgt === face) for (const [a, b] of [[a0, a0 + Math.sign(a1 - a0) * 0.14], [a1, a1 - Math.sign(a1 - a0) * 0.14]]) {
        tri(trim, [pos(ua, a, S(ua, a) + 0.003), pos(ub, a, S(ub, a) + 0.003), pos(ua, b, S(ua, b) + 0.003), pos(ub, b, S(ub, b) + 0.003)], [nrm(ua), nrm(ub), nrm(ua), nrm(ub)]);
      }
      // side cheeks, pushed 1.5 cm out past the footprint (the sunk terrain walls hide inside)
      for (const [a, out] of [[a0, -1], [a1, 1]]) {
        const sgnA = (a1 > a0 ? 1 : -1) * out, ap = a + sgnA * 0.015;
        const Q = [pos(ua, ap, base), pos(ub, ap, base), pos(ua, ap, S(ua, a) + 0.002), pos(ub, ap, S(ub, a) + 0.002)];
        const sn = alongX ? [0, 0, sgnA] : [sgnA, 0, 0];
        tri(sides, Q, [sn, sn, sn, sn]);
      }
    }
    // sheer back under the lip
    const ul = run + 0.015, top = S(run, a0);
    const bn = alongX ? [sgn, 0, 0] : [0, 0, sgn];
    tri(sides, [pos(ul, a0, base), pos(ul, a1, base), pos(ul, a0, top), pos(ul, a1, top)], [bn, bn, bn, bn]);
    // steel lip angle along the drop edge + charcoal end blocks
    const V3 = (p) => new THREE.Vector3(...p);
    steel.push(vc(rodGeo(V3(pos(run - 0.03, a0, top - 0.035)), V3(pos(run - 0.03, a1, top - 0.035)), 0.05, 8), STEEL_LIP));
    for (const a of [a0, a1]) { const [x, y, z] = pos(run - 0.06, a, top - 0.06); steel.push(vBox(0.14, 0.14, 0.14, x, y, z, G.char)); }
  }
  const toGeo = (list, color) => {
    if (!list.length) return null;
    const g = new THREE.BufferGeometry(), P = [], Nn = [];
    // fix winding so every triangle faces along its normal
    for (let i = 0; i < list.length; i += 3) {
      const [a, b, c2] = [list[i], list[i + 1], list[i + 2]];
      const e1 = [b[0][0] - a[0][0], b[0][1] - a[0][1], b[0][2] - a[0][2]], e2 = [c2[0][0] - a[0][0], c2[0][1] - a[0][1], c2[0][2] - a[0][2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const fwd = cr[0] * a[1][0] + cr[1] * a[1][1] + cr[2] * a[1][2] >= 0;
      for (const v of fwd ? [a, b, c2] : [a, c2, b]) { P.push(...v[0]); Nn.push(...v[1]); }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    return vc(g, color);
  };
  parts.push(toGeo(face, G.cream2), toGeo(band, G.ochre), toGeo(trim, G.coral), toGeo(sides, G.slateM), ...steel);
  const body = meshOf(parts, vcToonMat());
  if (body) { body.castShadow = true; body.receiveShadow = true; body.name = 'skateFurniture'; }
  return body;
}

// ---------- lived-in ground: multiply-blended grime decals + painted directional chevrons ----------
// Grime atlas (1024×512, linear multiply factors, white = untouched): 8 cells of 256².
const GR = { rect: 0, lpatch: 1, strip: 2, round: 3, oil: 4, crack: 5, scuff: 6, white: 7 };
const grimeCell = (k) => [(k % 4) * 256, Math.floor(k / 4) * 256, 256, 256];
let _grimeAtlas = null;
function grimeAtlas() {
  if (_grimeAtlas) return _grimeAtlas;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d'), r = rand(4711);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 512);
  const grey = (v, a = 1) => `rgba(${v},${v},${Math.min(255, v + 6)},${a})`;
  const speckle = (x, y, w, h, n, lo, hi) => {
    for (let i = 0; i < n; i++) { const v = lo + r() * (hi - lo); g.fillStyle = grey(v | 0, 0.7); g.fillRect(x + r() * w, y + r() * h, 2, 2); }
  };
  // poured repair patches: slightly darker cooler fill, darker sealant border, trowel marks + speckle
  const patch = (k, path) => {
    const [x, y] = grimeCell(k);
    g.save(); g.translate(x, y);
    g.beginPath(); path(); g.closePath();
    g.fillStyle = grey(214); g.fill();
    g.save(); g.clip(); speckle(0, 0, 256, 256, 900, 170, 235);
    g.strokeStyle = grey(200, 0.6); g.lineWidth = 2;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(40 + r() * 170, 40 + r() * 170, 30 + r() * 50, r() * 3, r() * 3 + 1.2); g.stroke(); }
    g.restore();
    g.lineWidth = 7; g.strokeStyle = grey(150); g.stroke();
    g.lineWidth = 2; g.strokeStyle = grey(245); g.translate(2, 2); g.stroke();
    g.restore();
  };
  patch(GR.rect, () => g.rect(14, 14, 228, 228));
  patch(GR.lpatch, () => { g.moveTo(14, 14); g.lineTo(242, 14); g.lineTo(242, 120); g.lineTo(130, 120); g.lineTo(130, 242); g.lineTo(14, 242); });
  patch(GR.strip, () => g.rect(14, 92, 228, 72));
  patch(GR.round, () => g.arc(128, 128, 112, 0, Math.PI * 2));
  { // oil stain: soft blotchy radial
    const [x, y] = grimeCell(GR.oil);
    for (let i = 0; i < 9; i++) {
      const cx = x + 128 + (r() - 0.5) * 90, cy = y + 128 + (r() - 0.5) * 90, rad = 40 + r() * 70;
      const grd = g.createRadialGradient(cx, cy, 2, cx, cy, rad);
      grd.addColorStop(0, grey(120, 0.55)); grd.addColorStop(1, grey(255, 0));
      g.fillStyle = grd; g.fillRect(x, y, 256, 256);
    }
  }
  { // crack sealant squiggles
    const [x, y] = grimeCell(GR.crack);
    g.strokeStyle = grey(150); g.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      let px = x + 20 + r() * 40, py = y + 60 + r() * 130; g.lineWidth = 2.5 + r() * 1.5; g.beginPath(); g.moveTo(px, py);
      for (let i = 0; i < 9; i++) { px += 20 + r() * 8; py += (r() - 0.5) * 40; g.lineTo(px, Math.max(y + 8, Math.min(y + 248, py))); }
      g.stroke();
    }
  }
  { // skate scuffs: wheel-arc slide marks
    const [x, y] = grimeCell(GR.scuff);
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = grey(150 + r() * 50, 0.5); g.lineWidth = 1.5 + r() * 2.5;
      g.beginPath(); g.arc(x + 128 + (r() - 0.5) * 60, y + 300 + r() * 60, 150 + r() * 80, -2.2 + r() * 0.4, -1.0 + r() * 0.3); g.stroke();
    }
  }
  _grimeAtlas = atlasTex(c, { srgb: false });
  return _grimeAtlas;
}
let _streakTex = null;
function streakTex() {
  if (_streakTex) return _streakTex;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 32;
  const g = c.getContext('2d'), r = rand(99);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 32);
  // a broken rubber-wear line: dense in the middle, frayed + gappy at the edges
  for (let i = 0; i < 900; i++) {
    const y = 16 + (r() + r() + r() - 1.5) * 12, x = r() * 512, l = 6 + r() * 40, v = 120 + r() * 90;
    g.fillStyle = `rgba(${v},${v},${v + 8},0.5)`; g.fillRect(x, y, l, 1.5);
  }
  for (let k = 0; k < 9; k++) { const x = r() * 512, w = 10 + r() * 40; g.fillStyle = 'rgba(255,255,255,0.65)'; g.fillRect(x, 0, w, 32); }
  _streakTex = new THREE.CanvasTexture(c);
  _streakTex.colorSpace = THREE.NoColorSpace;
  _streakTex.wrapS = THREE.RepeatWrapping; _streakTex.wrapT = THREE.ClampToEdgeWrapping;
  _streakTex.anisotropy = 8;
  return _streakTex;
}
let _chevTex = null;
function chevronTex() {
  if (_chevTex) return _chevTex;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 768;
  const g = c.getContext('2d'), r = rand(5150);
  g.clearRect(0, 0, 512, 768);
  // row 3: solid worn ochre safety stripe (ramp / lane edges)
  g.fillStyle = G.ochre; g.fillRect(0, 520, 512, 240);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(0,0,0,1)'; g.fillRect(r() * 512, 520 + r() * 240, 2 + r() * 8, 2 + r() * 3); }
  g.globalCompositeOperation = 'source-over';
  // two rows: ochre double chevron (top), coral double chevron (bottom); pointing +u
  [[G.ochre, 0], [G.coral, 256]].forEach(([col, y0]) => {
    g.fillStyle = col;
    for (const x0 of [40, 250]) {
      g.beginPath(); g.moveTo(x0, y0 + 24); g.lineTo(x0 + 110, y0 + 24); g.lineTo(x0 + 220, y0 + 128); g.lineTo(x0 + 110, y0 + 232);
      g.lineTo(x0, y0 + 232); g.lineTo(x0 + 110, y0 + 128); g.closePath(); g.fill();
    }
    // worn paint: knock wheel-scuffed holes + a scuffed band through the middle
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(0,0,0,${0.5 + r() * 0.5})`; g.fillRect(r() * 512, y0 + 100 + (r() - 0.5) * 120 * r(), 2 + r() * 6, 2 + r() * 2); }
    for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(0,0,0,1)'; g.fillRect(r() * 512, y0 + r() * 256, 2 + r() * 3, 2); }
    g.globalCompositeOperation = 'source-over';
  });
  _chevTex = atlasTex(c);
  return _chevTex;
}
function multiplyMat(map) {
  return new THREE.MeshBasicMaterial({
    map, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}

/** Geometry builder for ground-hugging decals (heights sampled from the terrain per vertex). */
function decalBuilder(terrain, lift = 0.018) {
  const pos = [], uv = [], col = [];
  const H = (x, z) => terrain.heightAt(x, z) + lift;
  /** Oriented rect: centre, along-axis yaw (0 = +x), length l (along), width w, atlas uv rect [u0,v0,u1,v1], subdivisions. */
  function rect(cx, cz, yaw, l, w, uvr, shade = 1, nu = 1, nv = 1) {
    const ax = Math.cos(yaw), az = -Math.sin(yaw), bx = Math.sin(yaw), bz = Math.cos(yaw);
    const P = (i, j) => {
      const a = (i / nu - 0.5) * l, b = (j / nv - 0.5) * w, x = cx + ax * a + bx * b, z = cz + az * a + bz * b;
      return [x, H(x, z), z, uvr[0] + (uvr[2] - uvr[0]) * i / nu, uvr[1] + (uvr[3] - uvr[1]) * j / nv];
    };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
      for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(q[k][0], q[k][1], q[k][2]); uv.push(q[k][3], q[k][4]); col.push(shade, shade, shade); }
    }
  }
  /** Free quad with explicit corner [x, z, u, v, shade] (CCW from above). */
  function quad(c) {
    for (const k of [0, 2, 1, 0, 3, 2]) { const [x, z, u, v, s] = c[k]; pos.push(x, H(x, z), z); uv.push(u, v); col.push(s, s, s); }
  }
  function geo() {
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }
  return { rect, quad, geo, H };
}
const cellUV = (k) => { const [x, y, w, h] = grimeCell(k); return [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512]; };

// Painted directional chevrons: [x, z, yaw the arrows point along (0 = +x), length, width, 0 ochre | 1 coral]
const CHEVRONS = [
  // roll-in speed lane, pointing downhill into the plaza (reads straight down the barrel from spawn)
  [-53, 75, 0, 3.4, 3.6, 0], [-45, 75, 0, 3.4, 3.6, 1], [-37, 75, 0, 3.4, 3.6, 0], [-29, 75, 0, 3.4, 3.6, 1], [-21, 75, 0, 3.4, 3.6, 0],
  // Harbor Steps runout + up the steps ramp itself, pointing up toward the portal
  [-2, 30, Math.PI / 2, 2.8, 3.4, 1], [-2, 25, Math.PI / 2, 2.8, 3.4, 0], [-2, 20.5, Math.PI / 2, 2.8, 3.4, 1],
  [-2, 10, Math.PI / 2, 2.6, 4.2, 0], [-2, 6.2, Math.PI / 2, 2.6, 4.2, 1], [-2, 2.4, Math.PI / 2, 2.6, 4.2, 0],
  // east lane, pointing up the Long Climb
  [50.5, 98, Math.PI / 2, 2.8, 4.4, 0], [50.5, 82, Math.PI / 2, 2.8, 4.4, 1], [50.5, 66, Math.PI / 2, 2.8, 4.4, 0], [50.5, 50, Math.PI / 2, 2.8, 4.4, 1],
  // overlook launch apron, pointing into the roll-in
  [-62, 81, 0, 2.2, 3.0, 1],
];

// Painted shipping lanes into the two fixed Dispatch Terminals (DISPATCH_HUBS): [lane start x, z, travel dir (dx, dz),
// length]. Each lane gets a "DISPATCH" stencil (read from the approach), cyan/cream chevrons pointing at the terminal
// and dashed cyan lane edges. Purely visual (no collision); both run over flat decks clear of the pier hump.
const DISPATCH_LANES = [
  { name: 'harborPier', x: 13, z: 105.5, dx: 0, dz: 1, len: 16 },     // y 0: south off the plaza apron, through the portal
  { name: 'scrapHigh', x: -105, z: -82, dx: 0, dz: -1, len: 36 },    // y +6: north up Track 2 into the terminal mouth (z -118)
];
let _laneTex = null;
function dispatchLaneTex() {
  if (_laneTex) return _laneTex;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 768;
  const g = c.getContext('2d'), r = rand(7311);
  g.clearRect(0, 0, 1024, 768);
  // row 0 (y 0..256): "DISPATCH" stencil, cyan fill + heavy ink outline, stencil bridges cut through the letters
  g.font = '900 196px Impact, "Arial Black", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 26; g.strokeStyle = G.char; g.strokeText('DISPATCH', 512, 132, 980);
  g.fillStyle = G.turq; g.fillText('DISPATCH', 512, 132, 980);
  g.fillStyle = G.char;
  for (let x = 70; x < 1000; x += 118) g.fillRect(x, 40, 6, 184);           // stencil bridges
  // row 1 (y 256..512): left half cyan double chevron, right half cream double chevron; pointing +u
  [[G.turq, 0], [G.white, 512]].forEach(([col, x00]) => {
    for (const x0 of [x00 + 40, x00 + 250]) {
      const y0 = 256;
      g.beginPath(); g.moveTo(x0, y0 + 24); g.lineTo(x0 + 110, y0 + 24); g.lineTo(x0 + 220, y0 + 128); g.lineTo(x0 + 110, y0 + 232);
      g.lineTo(x0, y0 + 232); g.lineTo(x0 + 110, y0 + 128); g.closePath();
      g.lineWidth = 14; g.strokeStyle = G.char; g.stroke(); g.fillStyle = col; g.fill();
    }
  });
  // row 2 (y 512..768): dashed cyan lane edge (4 dashes across u)
  for (let k = 0; k < 4; k++) { g.fillStyle = G.char; g.fillRect(k * 256 + 20, 560, 176, 160); g.fillStyle = G.turq; g.fillRect(k * 256 + 30, 572, 156, 136); }
  // light wheel wear everywhere
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.5 + r() * 0.5})`; g.fillRect(r() * 1024, r() * 768, 2 + r() * 6, 2 + r() * 2); }
  g.globalCompositeOperation = 'source-over';
  _laneTex = atlasTex(c);
  return _laneTex;
}
/** Deck paint for the two dispatch lanes (opaque cut-out cel paint, lifted + polygon-offset above every other decal). */
function addDispatchLanes(scene, terrain) {
  const b = decalBuilder(terrain, 0.03);
  // oriented quad on the deck: centre, travel dir t, `along` length (u or v axis per `uAlong`), `across` width, uv rect.
  // uAlong: texture u runs along travel (chevrons / stripes); otherwise u runs across (stencil text read from the approach).
  const piece = (cx, cz, tx, tz, along, across, [u0, v0, u1, v1], uAlong, nA = 4, nC = 6) => {
    const rx = -tz, rz = tx;   // rider's right
    const P = (a, c) => {      // a in [0,1] along travel (near -> far), c in [0,1] across (left -> right)
      const x = cx + tx * (a - 0.5) * along + rx * (c - 0.5) * across, z = cz + tz * (a - 0.5) * along + rz * (c - 0.5) * across;
      return uAlong ? [x, z, u0 + (u1 - u0) * a, v0 + (v1 - v0) * c, 1] : [x, z, u0 + (u1 - u0) * c, v0 + (v1 - v0) * a, 1];
    };
    for (let i = 0; i < nA; i++) for (let j = 0; j < nC; j++) {
      const q = [P(i / nA, j / nC), P((i + 1) / nA, j / nC), P((i + 1) / nA, (j + 1) / nC), P(i / nA, (j + 1) / nC)];
      // decalBuilder.quad emits (0,2,1)(0,3,2): flip the corner order when it would face down
      const cr = (q[1][0] - q[0][0]) * (q[3][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[3][0] - q[0][0]);
      b.quad(cr > 0 ? q : [q[0], q[3], q[2], q[1]]);
    }
  };
  const ROW = (k) => [0, 1 - (k + 1) / 3, 1, 1 - k / 3];
  for (const L of DISPATCH_LANES) {
    const at = (s) => [L.x + L.dx * s, L.z + L.dz * s];
    // stencil first (closest to the approach), then chevrons stepping into the terminal mouth
    const [sx, sz] = at(2.2);
    piece(sx, sz, L.dx, L.dz, 3.0, 7.6, ROW(0), false, 2, 8);
    let k = 0;
    for (let s = 6.4; s <= L.len - 1.2; s += 3.4, k++) {
      const [x, z] = at(s), half = k % 2 ? [0.5, 1 - 2 / 3, 1, 1 - 1 / 3] : [0, 1 - 2 / 3, 0.5, 1 - 1 / 3];
      piece(x, z, L.dx, L.dz, 2.4, 3.6, half, true);
    }
    // dashed edges at +-3.4 m across the lane (one 4-dash texture repeat per ~16 m so long lanes keep the dash rhythm)
    const nSeg = Math.max(1, Math.round(L.len / 16)), segL = L.len / nSeg;
    for (const off of [-3.4, 3.4]) for (let i = 0; i < nSeg; i++) {
      const rx = -L.dz, rz = L.dx, [mx, mz] = at((i + 0.5) * segL);
      piece(mx + rx * off, mz + rz * off, L.dx, L.dz, segL, 0.28, ROW(2), true, Math.max(8, Math.ceil(segL)), 1);
    }
  }
  const geo = b.geo();
  if (!geo) return null;
  const m = toon(0xffffff, { map: dispatchLaneTex(), alphaTest: 0.5, roughness: 0.85, wear: 0, grime: 0, noCache: true });
  m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -8;
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'dispatchLanes'; mesh.userData.noOutline = true; mesh.renderOrder = 0; mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// DRYDOCK FREIGHT — NORTH TERMINAL: monumental riveted train shed over the Scrap High Dispatch Terminal.
// Pure art: the piers, buffer stops and signal cab get their collision from terrain.js buildSolids (NW_STATION).
// Clearance rule: between x -125.5 and -78.5 nothing hangs below y 16 (riders + the ~15.8 m dispatch gantry),
// apart from the piers themselves and the signal cab on its deck.
// ---------------------------------------------------------------------------------------------
const NW_RED = '#e2363c', NW_CYAN_GLASS = '#8fe9f5', NW_AMBER = new THREE.Color(2.6, 1.35, 0.2), NW_AMBER_OFF = new THREE.Color(0.32, 0.17, 0.04);
/** Box member from point a to point b ([x, y, z]); `t` is the cross-section along local x, `d` along local z. */
function nwMember(list, a, b, t, d, color, ext = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
  if (L < 1e-4) return;
  const g = new THREE.BoxGeometry(t, L + ext, d);
  g.applyQuaternion(_q.setFromUnitVectors(_Y, new THREE.Vector3(dx / L, dy / L, dz / L)));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  list.push(vc(g, color));
}
/** Flat x-y polygon (outline [[x, y], ...]) extruded `depth` along z, centred on zc. */
function nwPlate(list, pts, zc, depth, color) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, zc - depth / 2);
  list.push(vc(g, color));
}
function addNwFreightStation(scene, terrain) {
  const S = NW_STATION;
  const steel = [], glow = [], glass = [], cabGlass = [], ne = [];
  // ---- arch geometry: elliptical bowstring truss (tangent vertical at the spring so the legs hug the piers) ----
  const cx = (S.pierW + S.pierE) / 2, a = (S.pierE - S.pierW) / 2, b = S.apexY - S.springY;
  const aIn = a - 1.2, yIn0 = S.springY + 3, bIn = S.apexY - 1.3 - yIn0;   // inner chord springs at y 16, x ±23.8
  const outer = (p) => [cx - a * Math.cos(p), S.springY + b * Math.sin(p)];
  const inner = (p) => [cx - aIn * Math.cos(p), yIn0 + bIn * Math.sin(p)];
  const nrm = (p, A, B) => { const nx = -Math.cos(p) / A, ny = Math.sin(p) / B, l = Math.hypot(nx, ny); return [nx / l, ny / l]; };
  const off = (pt, n, k) => [pt[0] + n[0] * k, pt[1] + n[1] * k];
  const N = 20, phi = (k) => (k / N) * Math.PI;
  const z0 = S.arches[0], z1 = S.arches[S.arches.length - 1];
  const zA = Math.min(z0, z1), zB = Math.max(z0, z1);
  const RIB_T = 0.55, RIB_D = 0.7;

  for (const z of S.arches) {
    // piers (footprint ±pierHalf, deck → spring) with plinth, coral head band and charcoal cap
    for (const px of [S.pierW, S.pierE]) {
      const w = S.pierHalf * 2, gy = Math.max(S.deckY - 4, Math.min(S.deckY, terrain.heightAt(px, z))) - 0.3;
      steel.push(vBox(w, 0.9, w, px, gy + 0.45, z, G.conc));
      steel.push(vBox(w, S.springY - gy - 0.9, w, px, (gy + 0.9 + S.springY) / 2, z, G.slateM));
      steel.push(vBox(w + 0.08, 0.45, w + 0.08, px, S.springY - 0.75, z, G.coral));
      steel.push(vBox(w + 0.08, 0.14, w + 0.08, px, S.springY - 1.25, z, G.coral));
      steel.push(vBox(w + 0.16, 0.3, w + 0.16, px, S.springY - 0.15, z, G.char));
    }
    for (let k = 0; k < N; k++) {
      const p0 = phi(k), p1 = phi(k + 1);
      const o0 = outer(p0), o1 = outer(p1), i0 = inner(p0), i1 = inner(p1);
      // matte white outer rib + charcoal-navy inner chord (segments overlap a touch so the curve reads continuous)
      nwMember(steel, [o0[0], o0[1], z], [o1[0], o1[1], z], RIB_T, RIB_D, G.white, 0.3);
      nwMember(steel, [i0[0], i0[1], z], [i1[0], i1[1], z], 0.4, 0.5, G.char, 0.2);
      // truss web: radial posts + Pratt diagonals (mirrored about the apex)
      if (k > 0) nwMember(steel, [o0[0], o0[1], z], [i0[0], i0[1], z], 0.18, 0.3, G.slate);
      const [da, db] = k < N / 2 ? [o0, i1] : [o1, i0];
      nwMember(steel, [da[0], da[1], z], [db[0], db[1], z], 0.14, 0.26, G.slate);
      // rivet rows on both faces of the rib
      const n = nrm((p0 + p1) / 2, a, b), m = [(o0[0] + o1[0]) / 2, (o0[1] + o1[1]) / 2];
      for (const s of [-0.16, 0.16]) for (const f of [-1, 1]) {
        const r = off(m, n, s);
        steel.push(vBox(0.09, 0.09, 0.06, r[0], r[1], z + f * (RIB_D / 2 + 0.02), G.slateL));
      }
      // gusset plates at the outer nodes
      if (k > 0) for (const f of [-1, 1]) {
        const g = vBox(0.7, 0.7, 0.04, o0[0], o0[1], z + f * (RIB_D / 2 + 0.03), G.slateB);
        steel.push(g);
      }
    }
    // riveted haunch plates fill the truss between rib and chord over each pier head (all x < -125.5 / > -78.5)
    const h1 = phi(1);
    for (const mir of [false, true]) {
      const pts = [outer(0), outer(h1 * 0.5), outer(h1), inner(h1), inner(0)];
      const P = mir ? pts.map(([x, y]) => [2 * cx - x, y]).reverse() : pts;
      nwPlate(steel, P, z, 0.36, G.char);
      const top = mir ? 2 * cx - outer(0)[0] : outer(0)[0];
      steel.push(vBox(0.9, 0.22, 0.8, top, S.springY + 0.11, z, G.coral));
    }
    // cyan LED strips under the inner chord, spring → ~2/3 up each haunch
    const LED0 = 0.04, LED1 = 1.05, nL = 8;
    for (const mir of [false, true]) for (let k = 0; k < nL; k++) {
      const p0 = LED0 + (LED1 - LED0) * (k / nL), p1 = LED0 + (LED1 - LED0) * ((k + 1) / nL);
      const q0 = off(inner(p0), nrm(p0, aIn, bIn), -0.24), q1 = off(inner(p1), nrm(p1, aIn, bIn), -0.24);
      const A = mir ? [2 * cx - q0[0], q0[1]] : q0, B = mir ? [2 * cx - q1[0], q1[1]] : q1;
      nwMember(glow, [A[0], A[1], z], [B[0], B[1], z], 0.08, 0.34, PAL.cyan, 0.04);
    }
  }

  // ---- longitudinal ties: eave beams over the piers, purlins on the rib backs, apex bottom-chord tie ----
  const zLo = zA - RIB_D / 2, zHi = zB + RIB_D / 2;
  for (const px of [S.pierW, S.pierE]) {
    steel.push(vBox(0.8, 0.55, zHi - zLo, px, S.springY + 0.25, (zLo + zHi) / 2, G.char));
    steel.push(vBox(0.84, 0.12, zHi - zLo, px, S.springY - 0.04, (zLo + zHi) / 2, G.coral));
  }
  const PURLIN_K = [2, 4, 6, 8, 10, 12, 14, 16, 18];
  for (const k of PURLIN_K) {
    const p = phi(k), q = off(outer(p), nrm(p, a, b), 0.45);
    nwMember(steel, [q[0], q[1], zLo], [q[0], q[1], zHi], 0.3, 0.4, k === 10 ? G.white : G.slateM);
  }
  { const q = inner(Math.PI / 2); nwMember(steel, [q[0], q[1] - 0.1, zLo], [q[0], q[1] - 0.1, zHi], 0.3, 0.3, G.char); }
  // X wind bracing in each bay's crown (well above the clearance line)
  for (let i = 0; i + 1 < S.arches.length; i++) {
    const za = S.arches[i], zb = S.arches[i + 1];
    for (const [ka, kb] of [[7, 9], [11, 13]]) {
      const A = off(outer(phi(ka)), nrm(phi(ka), a, b), 0.3), B = off(outer(phi(kb)), nrm(phi(kb), a, b), 0.3);
      nwMember(steel, [A[0], A[1], za], [B[0], B[1], zb], 0.1, 0.1, G.slate);
      nwMember(steel, [B[0], B[1], za], [A[0], A[1], zb], 0.1, 0.1, G.slate);
    }
  }

  // ---- frosted cyan skylight wings over the outer bays (sky-slot over Track 2 left open) ----
  const GL_OFF = 0.68, nW = 12;
  for (const [wx0, wx1] of S.roofWings) {
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const pA = Math.acos(cl((cx - wx0) / a)), pB = Math.acos(cl((cx - wx1) / a));
    const pts = [];
    for (let k = 0; k <= nW; k++) { const p = pA + (pB - pA) * (k / nW); pts.push(off(outer(p), nrm(p, a, b), GL_OFF)); }
    const pos = [], nor = [];
    for (let k = 0; k < nW; k++) {
      const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
      const ex = x1 - x0, ey = y1 - y0, l = Math.hypot(ex, ey) || 1, nx = -ey / l, ny = ex / l;
      const s = ny < 0 ? -1 : 1;   // normal pointing up/out
      const quad = [[x0, y0, zLo], [x1, y1, zLo], [x1, y1, zHi], [x0, y0, zLo], [x1, y1, zHi], [x0, y0, zHi]];
      for (const v of quad) { pos.push(...v); nor.push(nx * s, ny * s, 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    glass.push(g);
    // white glazing bars along z + gutters on the wing edges, and curved transoms mid-bay
    for (let k = 0; k <= nW; k += 2) {
      const [x, y] = pts[k];
      nwMember(steel, [x, y + 0.05, zLo], [x, y + 0.05, zHi], k === 0 || k === nW ? 0.28 : 0.1, k === 0 || k === nW ? 0.22 : 0.1, G.white);
    }
    for (let i = 0; i + 1 < S.arches.length; i++) {
      const zm = (S.arches[i] + S.arches[i + 1]) / 2;
      for (let k = 0; k < nW; k++) nwMember(steel, [pts[k][0], pts[k][1] + 0.05, zm], [pts[k + 1][0], pts[k + 1][1] + 0.05, zm], 0.1, 0.1, G.white, 0.05);
    }
  }

  // ---- south portal header fascia on the z -90 arch: charcoal band (bottom y 17.2) + TRACK 02 neon facing south ----
  {
    const zf = S.portal.z, FD = 0.5, yb = 17.2, yt = 20.4;
    const xIn = (y) => aIn * Math.cos(Math.asin(Math.max(0, Math.min(1, (y - yIn0) / bIn))));   // inner-chord half width at y
    const left = [], right = [];
    for (let k = 0; k <= 6; k++) { const y = yb + (yt - yb) * (k / 6), hw = xIn(y) - 0.15; left.push([cx - hw, y]); right.push([cx + hw, y]); }
    nwPlate(steel, [...right, ...left.reverse()], zf, FD, G.char);
    const hwb = xIn(yb) - 0.15, hwt = xIn(yt) - 0.15;
    steel.push(vBox(2 * hwb - 0.4, 0.22, 0.12, cx, yb + 0.16, zf + FD / 2 + 0.06, G.coral));
    steel.push(vBox(2 * hwt - 0.4, 0.14, 0.12, cx, yt - 0.12, zf + FD / 2 + 0.06, G.white));
    // raking hangers from the fascia's top edge back up into the arch's inner chord
    const zArch = S.arches.reduce((m, z) => (Math.abs(z - zf) < Math.abs(m - zf) ? z : m), S.arches[0]);
    for (const dx of [-16, -8, 0, 8, 16]) {
      const yc = yIn0 + bIn * Math.sqrt(Math.max(0, 1 - (dx / aIn) ** 2)) - 0.2;
      nwMember(steel, [cx + dx, yt - 0.2, zf - FD / 2], [cx + dx, yc, zArch], 0.22, 0.22, G.slate);
    }
    ne.push(neonPlane('track02', Math.min(26, 2 * hwt - 3), 2.2, cx, (yb + yt) / 2 + 0.05, zf + FD / 2 + 0.08, 0));
  }

  // ---- Control Signal Cab on the signal box deck ----
  let beaconM = null;
  {
    const C = S.cab, y0 = S.signalBox.y, H = C.h, w = C.x1 - C.x0, d = C.z1 - C.z0, mx = (C.x0 + C.x1) / 2, mz = (C.z0 + C.z1) / 2;
    const yG0 = y0 + 1.0, yG1 = y0 + 2.9, yF1 = y0 + 3.2, yTop = y0 + H;
    steel.push(vBox(w, yG0 - y0, d, mx, (y0 + yG0) / 2, mz, G.ochre));                     // ochre base
    steel.push(vBox(w + 0.06, 0.16, d + 0.06, mx, yG0 - 0.08, mz, G.char));                 // sill
    steel.push(vBox(w, yF1 - yG1, d, mx, (yG1 + yF1) / 2, mz, G.ochre));                    // head frame
    const pH = yG1 - yG0, py = (yG0 + yG1) / 2;
    for (const [x, z] of [[C.x0, C.z0], [C.x1, C.z0], [C.x0, C.z1], [C.x1, C.z1]]) steel.push(vBox(0.26, pH, 0.26, x + (x < mx ? 0.13 : -0.13), py, z + (z < mz ? 0.13 : -0.13), G.ochre));
    for (const z of [C.z0 + d / 4, mz, C.z0 + 3 * d / 4]) for (const x of [C.x0 + 0.05, C.x1 - 0.05]) steel.push(vBox(0.1, pH, 0.12, x, py, z, G.ochre));
    for (const z of [C.z0 + 0.05, C.z1 - 0.05]) steel.push(vBox(0.12, pH, 0.1, mx, py, z, G.ochre));
    cabGlass.push(vc(xfBox(w - 0.1, pH, d - 0.1, mx, py, mz), '#ffffff'));
    // charcoal roof with overhang + coral fascia trim
    steel.push(vBox(w + 0.9, yTop - yF1, d + 0.9, mx, (yF1 + yTop) / 2, mz, G.char));
    steel.push(vBox(w + 0.94, 0.08, d + 0.94, mx, yF1 + 0.06, mz, G.coral));
    // lever frame along the west window: frame bed + a rank of coloured levers, block shelf over it
    steel.push(vBox(0.7, 0.55, d - 1.6, C.x0 + 0.9, yG0 + 0.275, mz, G.char));
    const LEV = [NW_RED, NW_RED, G.ochre, G.white, PAL.cobalt, NW_RED, G.white, G.ochre, NW_RED, PAL.cobalt];
    for (let i = 0; i < LEV.length; i++) {
      const z = C.z0 + 1.0 + (i + 0.5) * ((d - 2.0) / LEV.length), tilt = (i % 3 === 1) ? 0.45 : -0.15;
      nwMember(steel, [C.x0 + 0.9, yG0 + 0.55, z], [C.x0 + 0.9 + Math.sin(tilt) * 0.9, yG0 + 0.55 + Math.cos(tilt) * 0.9, z], 0.07, 0.07, LEV[i]);
      steel.push(vBox(0.1, 0.12, 0.1, C.x0 + 0.9 + Math.sin(tilt) * 0.9, yG0 + 0.55 + Math.cos(tilt) * 0.9, z, LEV[i]));
    }
    steel.push(vBox(0.35, 0.45, d - 1.6, C.x0 + 0.3, yG1 - 0.45, mz, G.slateM));          // block-instrument shelf
    // roof beacon: base + blinking amber lens
    steel.push(vBox(0.6, 0.12, 0.6, mx, yTop + 0.06, mz, G.slate));
    const lensG = new THREE.CylinderGeometry(0.2, 0.24, 0.38, 10).translate(mx, yTop + 0.31, mz);
    const capG = new THREE.CylinderGeometry(0.12, 0.2, 0.08, 10).translate(mx, yTop + 0.54, mz);
    steel.push(vc(capG, G.char));
    const beaconMat = new THREE.MeshBasicMaterial({ color: NW_AMBER.clone(), toneMapped: false, fog: true });
    beaconM = new THREE.Mesh(lensG, beaconMat);
    beaconM.name = 'nwCabBeacon'; beaconM.userData.noOutline = true;
    beaconM.onBeforeRender = () => {
      const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
      beaconMat.color.copy((t % 1.1) < 0.45 ? NW_AMBER : NW_AMBER_OFF);
    };
  }

  // ---- hydraulic buffer stops on the terminus deck (front faces at z1, seated on the local ground) ----
  for (const B of S.buffers) {
    const gy = terrain.heightAt(B.x, B.z1 - 0.05), top = gy + B.h, dep = B.z1 - B.z0;
    const zHead = B.z1, yBuf = gy + 1.05, zStock0 = zHead - 1.48, zStock1 = zHead - 0.98;
    steel.push(vBox(B.w, 0.35, dep, B.x, gy + 0.175 - 0.05, (B.z0 + B.z1) / 2 - 0.1, G.char));        // base sill (back buried)
    // red/white striped headstock beam
    const nS = 8, sw = B.w / nS;
    for (let i = 0; i < nS; i++) steel.push(vBox(sw, 0.7, zStock1 - zStock0, B.x - B.w / 2 + (i + 0.5) * sw, gy + 1.1, (zStock0 + zStock1) / 2, i % 2 ? G.white : NW_RED));
    steel.push(vBox(B.w + 0.1, 0.1, zStock1 - zStock0 + 0.1, B.x, gy + 1.5, (zStock0 + zStock1) / 2, G.char));
    // twin hydraulic buffers: body, chrome plunger, round head
    for (const s of [-1, 1]) {
      const bx = B.x + s * 0.95;
      steel.push(vc(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 12).rotateX(Math.PI / 2).translate(bx, yBuf, zHead - 0.68), G.char));
      steel.push(vc(new THREE.CylinderGeometry(0.14, 0.14, 0.3, 10).rotateX(Math.PI / 2).translate(bx, yBuf, zHead - 0.23), PAL.silver));
      steel.push(vc(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 16).rotateX(Math.PI / 2).translate(bx, yBuf, zHead - 0.04), G.ochre));
      // raking strut from the headstock back down to the sill
      nwMember(steel, [bx, gy + 1.3, zStock0], [bx, gy + 0.2, B.z0 + 0.15], 0.24, 0.24, G.slateM);
    }
    // rear posts + red stop lamp on top (reaches the full h)
    for (const s of [-1, 1]) steel.push(vBox(0.24, top - gy - 0.2, 0.24, B.x + s * (B.w / 2 - 0.15), (gy + top - 0.2) / 2, zStock0 - 0.12, G.slateM));
    steel.push(vBox(0.5, 0.2, 0.3, B.x, top - 0.1, (zStock0 + zStock1) / 2, G.char));
    glow.push(vBox(0.3, 0.12, 0.06, B.x, top - 0.1, (zStock0 + zStock1) / 2 + 0.17, NW_RED));
  }

  // ---- meshes: steel (one draw), LED glow, frosted skylight glass, cab glass, beacon, TRACK 02 neon ----
  const steelM = meshOf(steel, vcToonMat());
  if (steelM) { steelM.name = 'nwStationSteel'; steelM.castShadow = true; steelM.receiveShadow = true; scene.add(steelM); }
  const glowM = meshOf(glow, kitGlowMat());
  if (glowM) { glowM.name = 'nwStationLed'; glowM.userData.noOutline = true; scene.add(glowM); }
  const roofMat = toon(NW_CYAN_GLASS, { transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, roughness: 0.25, metalness: 0.1, emissive: 0x1e7f92, emissiveIntensity: 0.35, wear: 0, grime: 0, noCache: true });
  const roofM = meshOf(glass, roofMat);
  if (roofM) { roofM.name = 'nwStationSkylight'; roofM.userData.noOutline = true; roofM.renderOrder = 1; scene.add(roofM); }
  const cabMat = toon(0xffffff, { vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.15, metalness: 0.3, emissive: 0x2a5fa8, emissiveIntensity: 0.45, wear: 0, grime: 0, noCache: true });
  cabMat.color.set(PAL.glass);
  const cabM = meshOf(cabGlass, cabMat);
  if (cabM) { cabM.name = 'nwCabGlass'; cabM.userData.noOutline = true; cabM.renderOrder = 1; scene.add(cabM); }
  if (beaconM) scene.add(beaconM);
  add(scene, neonMesh(ne));
}

// Worn ochre safety stripes painted along both edges of the Harbor Steps ramp: [x, z0, z1]
const RAMP_EDGES = [[-9.3, 0.3, 11.8], [5.3, 0.3, 11.8]];   // inboard of the cheek cells (heightAt goes stepped there)

function addGroundDecals(scene, terrain) {
  const grime = decalBuilder(terrain), streaks = decalBuilder(terrain), paint = decalBuilder(terrain);
  const h = (x, z) => terrain.heightAt(x, z);
  const white = cellUV(GR.white), wu = (white[0] + white[2]) / 2, wv = (white[1] + white[3]) / 2;
  const LIM = HALF_W - 2;
  // 1. contact creases: a crisp dark band on the low side of every wall / riser / kerb foot
  const crease = (x0, z0, x1, z1, nx, nz) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L));
    const ax = (x1 - x0) / L, az = (z1 - z0) / L;
    const rows = [[0.02, 0.5], [0.28, 0.8], [0.8, 1]];
    for (let i = 0; i < n; i++) {
      const sA = (i / n) * L, sB = ((i + 1) / n) * L;
      for (let k = 0; k + 1 < rows.length; k++) {
        const [da, ca] = rows[k], [db, cb] = rows[k + 1];
        const c = [[sA, da, ca], [sB, da, ca], [sB, db, cb], [sA, db, cb]].map(([s, d, sh]) => [x0 + ax * s + nx * d, z0 + az * s + nz * d, wu, wv, sh]);
        // CCW from above: the quad's winding depends on which side the low ground is
        quad((ax * nz - az * nx) > 0 ? c : [c[0], c[3], c[2], c[1]]);
      }
    }
  };
  for (const axis of ['x', 'z']) for (let c = -LIM; c <= LIM; c++) {
    let run = null;
    const flush = () => { if (run && run.u1 - run.u0 >= 1) {
      const [x0, z0, x1, z1] = axis === 'x' ? [c, run.u0, c, run.u1] : [run.u0, c, run.u1, c];
      crease(x0, z0, x1, z1, axis === 'x' ? run.face : 0, axis === 'z' ? run.face : 0);
    } run = null; };
    for (let u = -LIM; u < LIM; u++) {
      const m = u + 0.5;
      const at = (d) => axis === 'x' ? h(c + d, m) : h(m, c + d);
      const a = at(-0.3), b = at(0.3);
      const dh = a - b, face = dh > 0 ? 1 : -1, low = Math.min(a, b);
      // a true step (wall / riser / kerb): big jump across the line, flat-ish ground either side
      // (steep but continuous banks, bowls and chute shoulders don't qualify)
      if (Math.abs(dh) >= 0.42 && Math.abs(at(-0.6) - a) < 0.2 && Math.abs(at(0.6) - b) < 0.2 && low > WATER_Y + 0.2) {
        if (run && run.face === face && run.u1 === u) run.u1 = u + 1;
        else { flush(); run = { face, u0: u, u1: u + 1 }; }
      } else flush();
    }
    flush();
  }
  function quad(c) { grime.quad(c); }
  // 2. skate-wheel wear: bundles of thin broken rubber lines along the worn lines riders carve
  const r = rand(8086);
  for (const [x0, z0, x1, z1, w] of WEAR) {
    const L = Math.hypot(x1 - x0, z1 - z0), ax = (x1 - x0) / L, az = (z1 - z0) / L, bx = -az, bz = ax;
    const lines = 4 + Math.floor(r() * 3);
    for (let k = 0; k < lines; k++) {
      const off = (r() - 0.5) * 2 * w * 0.85, hw = 0.02 + r() * 0.035, shade = 0.8 + r() * 0.1, u0 = r() * 10;
      let s = r() * 3, prev = null;
      const n = Math.ceil(L);
      for (let i = 0; i <= n; i++) {
        const t = Math.min(L, s + i), x = x0 + ax * t + bx * off, z = z0 + az * t + bz * off, y = h(x, z);
        const cur = { x, z, y, t };
        if (prev && Math.abs(y - prev.y) < 0.6 && t > prev.t) {
          const e = (q) => Math.min(1, Math.min(q.t, L - q.t) / 3);   // fade in / out over 3 m
          const sh = (q) => 1 - (1 - shade) * e(q);
          streaks.quad([
            [prev.x - bx * hw, prev.z - bz * hw, u0 + prev.t / 6, 0, sh(prev)], [x - bx * hw, z - bz * hw, u0 + t / 6, 0, sh(cur)],
            [x + bx * hw, z + bz * hw, u0 + t / 6, 1, sh(cur)], [prev.x + bx * hw, prev.z + bz * hw, u0 + prev.t / 6, 1, sh(prev)],
          ]);
        }
        prev = cur;
      }
    }
  }
  // 3. repairs + stains on flat decks (never on the build pads, water or slopes)
  const onPad = (x, z) => PADS.some(p => x > p.x0 - 1 && x < p.x1 + 1 && z > p.z0 - 1 && z < p.z1 + 1);
  const flatAt = (x, z, rx, rz) => {
    const y = h(x, z);
    for (const [dx, dz] of [[-rx, -rz], [rx, -rz], [rx, rz], [-rx, rz], [0, rz], [rx, 0], [0, -rz], [-rx, 0]]) if (Math.abs(h(x + dx, z + dz) - y) > 0.02) return false;
    return y > WATER_Y + 0.5;
  };
  const kinds = [GR.rect, GR.rect, GR.lpatch, GR.strip, GR.round, GR.oil, GR.oil, GR.crack, GR.crack, GR.scuff, GR.scuff];
  let placed = 0;
  for (let n = 0; n < 3200 && placed < 300; n++) {
    const kind = kinds[Math.floor(r() * kinds.length)];
    const big = kind === GR.oil ? 1.2 + r() * 1.6 : kind === GR.crack ? 1.4 + r() * 1.6 : kind === GR.scuff ? 1.4 + r() * 1.4 : 0.9 + r() * 1.8;
    const l = kind === GR.strip ? big * 2.2 : big, w = big;
    // ~60 % land in the hero district (plaza, roll-in, overlook, overpass deck), the rest anywhere
    const hero = r() < 0.6;
    const cx = Math.round((hero ? -70 + r() * 130 : (r() * 2 - 1) * 150) * 2) / 2, cz = Math.round((hero ? -40 + r() * 158 : (r() * 2 - 1) * 150) * 2) / 2;
    if (onPad(cx, cz) || !flatAt(cx, cz, l / 2 + 0.1, w / 2 + 0.1)) continue;
    const yaw = kind === GR.oil || kind === GR.scuff || kind === GR.crack ? r() * Math.PI * 2 : (r() < 0.5 ? 0 : Math.PI / 2);
    grime.rect(cx, cz, yaw, l, w, cellUV(kind), 1);
    placed++;
  }
  // 4. painted chevrons (opaque cel paint, worn by wheels)
  const row = (k) => [0, 1 - (k + 1) / 3, 1, 1 - k / 3];   // 0 ochre chevron, 1 coral chevron, 2 ochre stripe
  for (const [x, z, yaw, l, w, v] of CHEVRONS) paint.rect(x, z, yaw, l, w, row(v), 1, 6, 4);
  for (const [x, z0, z1] of RAMP_EDGES) paint.rect(x, (z0 + z1) / 2, Math.PI / 2, z1 - z0, 0.3, row(2), 1, Math.ceil(z1 - z0), 1);

  const grimeG = grime.geo(), streakG = streaks.geo(), paintG = paint.geo();
  const mk = (g, mat, name, order) => { if (!g) return; const m = new THREE.Mesh(g, mat); m.name = name; m.userData.noOutline = true; m.renderOrder = order; scene.add(m); return m; };
  mk(grimeG, multiplyMat(grimeAtlas()), 'groundGrime', 1);
  mk(streakG, multiplyMat(streakTex()), 'wheelWear', 1);
  const pm = toon(0xffffff, { map: chevronTex(), alphaTest: 0.5, roughness: 0.85, wear: 0, grime: 0, noCache: true });
  pm.polygonOffset = true; pm.polygonOffsetFactor = -3; pm.polygonOffsetUnits = -6;
  const pmesh = mk(paintG, pm, 'paintedChevrons', 0);
  if (pmesh) pmesh.receiveShadow = true;
}

// ---------- elevated skyway monorail: a curved guideway sweeping round the north rim and out over the bay ----------
const TRACK_Y = 40;               // guideway top (the car rides on it)
// Kit pylons: origin at deck, foot at local y = -46 (world y = -6 at TRACK_Y = 40).
const SKYWAY_PYLON_SY = (TRACK_Y + 6) / 46;
const TRACK_PTS = [[-820, -238], [-300, -228], [120, -222], [292, -176], [366, -52], [380, 140], [334, 360], [226, 620], [160, 900]];
const TRACK = (() => {
  const pts = [TRACK_PTS[0], ...TRACK_PTS, TRACK_PTS[TRACK_PTS.length - 1]];
  const xs = [], zs = [];
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    const n = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 3));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      xs.push(f(p0[0], p1[0], p2[0], p3[0])); zs.push(f(p0[1], p1[1], p2[1], p3[1]));
    }
  }
  const last = TRACK_PTS[TRACK_PTS.length - 1];
  xs.push(last[0]); zs.push(last[1]);
  const s = new Float32Array(xs.length);
  for (let i = 1; i < xs.length; i++) s[i] = s[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  return { xs, zs, s, len: s[s.length - 1] };
})();
/** Position + yaw (model forward = +X) at arc length s along the guideway. */
function trackAt(s, out = {}) {
  const S = TRACK.s, n = S.length;
  s = Math.max(0, Math.min(TRACK.len - 1e-3, s));
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
  const u = (s - S[lo]) / Math.max(1e-6, S[hi] - S[lo]);
  const dx = TRACK.xs[hi] - TRACK.xs[lo], dz = TRACK.zs[hi] - TRACK.zs[lo];
  out.x = TRACK.xs[lo] + dx * u; out.z = TRACK.zs[lo] + dz * u; out.y = TRACK_Y;
  out.yaw = Math.atan2(-dz, dx);
  return out;
}
function trackDist(x, z) {
  let best = Infinity;
  for (let i = 0; i < TRACK.xs.length; i += 4) best = Math.min(best, Math.hypot(TRACK.xs[i] - x, TRACK.zs[i] - z));
  return best;
}
const CABLE_S = (() => { let bs = 0, bd = Infinity; for (let s = 0; s < TRACK.len; s += 2) { const p = trackAt(s); const d = Math.hypot(p.x - 380, p.z - 140); if (d < bd) { bd = d; bs = s; } } return bs; })();
const TRAIN_SHOT_S = (() => { let bs = 0, bd = Infinity; for (let s = 0; s < TRACK.len; s += 2) { const p = trackAt(s); const d = Math.hypot(p.x - 60, p.z + 222); if (d < bd) { bd = d; bs = s; } } return bs; })();

/** White guideway beam with a charcoal soffit and coral fascia stripe, merged into one draw. */
function guidewayGeo() {
  const geos = [];
  const step = 9, p = {}, q = {};
  for (let s = 0; s < TRACK.len - 0.5; s += step) {
    trackAt(s, p); trackAt(Math.min(TRACK.len, s + step), q);
    const len = Math.hypot(q.x - p.x, q.z - p.z) + 0.35, ry = Math.atan2(-(q.z - p.z), q.x - p.x);
    const cx = (p.x + q.x) / 2, cz = (p.z + q.z) / 2;
    geos.push(vc(xfBox(len, 1.6, 3.2, cx, TRACK_Y - 0.8, cz, ry), G.white, true));
    geos.push(vc(xfBox(len, 0.22, 2.4, cx, TRACK_Y - 1.7, cz, ry), G.char, true));
    geos.push(vc(xfBox(len, 0.24, 3.28, cx, TRACK_Y - 0.42, cz, ry), G.coral, true));
  }
  return merge(geos);
}


// ---------- harbor viaduct: cable-stayed monorail slicing diagonally across the Harbor Plaza ----------
// Straight line from a tunnel portal in the east land cliff, over the bay, the bowl yard and the plaza
// mid-ground, out across the sea to the far shore. Two cable-stayed masts (canal + sea) carry the
// 180 m plaza span, so nothing touches a skateable / buildable surface. Guideway top at VIA_Y.
// Underside (soffit / ribs) is VIA_Y - 2.55, high enough to clear a 13.2 m assembler on plaza (0)
// and overlook (+3) with several metres to spare.
const VIA_Y = VIADUCT.y;
const VIA_P1 = VIADUCT.p1;                  // sea mast off the overlook promenade
const VIA_P2 = VIADUCT.p2;                  // canal mast (north leg lands on the canal head seawall; collision in terrain.js)
const VIA = (() => {
  const dx = VIA_P1.x - VIA_P2.x, dz = VIA_P1.z - VIA_P2.z, L = Math.hypot(dx, dz);
  const ux = dx / L, uz = dz / L;                          // unit vector toward the sea (SW)
  const k = (VIA_P2.z + 70) / uz;                          // back from the canal mast to the cliff face (z = -70)
  const x0 = VIA_P2.x - ux * k, z0 = -70;
  const sOf = (x, z) => (x - x0) * ux + (z - z0) * uz;
  return { x0, z0, ux, uz, nx: -uz, nz: ux, yaw: Math.atan2(-uz, ux), len: 1560, sP1: sOf(VIA_P1.x, VIA_P1.z), sP2: sOf(VIA_P2.x, VIA_P2.z), sOf };
})();
/** Position + yaw (model forward = +X, toward the sea) at arc length s from the tunnel portal. */
function viaAt(s, out = {}) {
  out.x = VIA.x0 + VIA.ux * s; out.z = VIA.z0 + VIA.uz * s; out.y = VIA_Y; out.yaw = VIA.yaw;
  return out;
}
const viaPt = (s, y, across = 0) => new THREE.Vector3(VIA.x0 + VIA.ux * s + VIA.nx * across, y, VIA.z0 + VIA.uz * s + VIA.nz * across);
const isSea = (x, z) => z > 121 || (x > 151 && z > -67) || (x > 61.5 && x < 70.5 && z > 21 && z < 115);
const _Y = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
/** Thin round member from a to b. */
function rodGeo(a, b, r, segs = 5) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, segs, 1);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(_q.setFromUnitVectors(_Y, d.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Deck, guideway, fascia, parapets, soffit ribs, the extra-long stay fans and the tunnel portal. */
function buildViaduct(scene) {
  const body = [], glow = [];
  const s0 = -4, s1 = VIA.len, L = s1 - s0, mid = viaAt((s0 + s1) / 2);
  const lb = (w, h, d, lx, y, lz, col, list = body) =>
    list.push(vc(new THREE.BoxGeometry(w, h, d).translate(lx, y, lz).rotateY(VIA.yaw).translate(mid.x, 0, mid.z), col));
  // run-wise extrusion of an (across, y) profile, laid along the line like `lb`
  const prof = (pts, col, list = body) => {
    const sh = new THREE.Shape(pts.map(([a, y]) => new THREE.Vector2(a, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -L / 2).rotateY(Math.PI / 2).rotateY(VIA.yaw).translate(mid.x, 0, mid.z);
    list.push(vc(g, col));
  };
  const Y0 = VIA_Y;
  // straddle guideway beam with chamfered top corners
  prof([[-1.15, Y0 - 0.9], [1.15, Y0 - 0.9], [1.15, Y0 - 0.12], [0.97, Y0], [-0.97, Y0], [-1.15, Y0 - 0.12]], G.conc);
  // box-girder deck: vertical fascia faces, then a 45-deg-ish beveled soffit so the underside reads as a clean wedge
  prof([[-3.8, Y0 - 0.9], [-3.8, Y0 - 1.95], [-2.75, Y0 - 2.5], [2.75, Y0 - 2.5], [3.8, Y0 - 1.95], [3.8, Y0 - 0.9]].reverse(), G.white);
  lb(L, 0.34, 7.72, 0, Y0 - 1.22, 0, G.coral);                    // coral fascia stripe
  lb(L, 0.1, 4.9, 0, Y0 - 2.53, 0, G.char);                       // charcoal soffit inset
  for (const z of [-3.69, 3.69]) {
    lb(L, 0.75, 0.22, 0, VIA_Y - 0.52, z, G.white2);              // parapets
    lb(L, 0.06, 0.09, 0, VIA_Y - 0.12, z, PAL.cyan, glow);        // LED edge line
  }
  // soffit cross-ribs over the land crossing (rhythm in the cast shadow + from below)
  const local = (s, y, a) => viaPt(s, y, a);
  for (let s = VIA.sP2 - 120; s <= VIA.sP1 + 90; s += 9) {
    const c = local(s, VIA_Y - 2.55, 0);
    body.push(vc(new THREE.BoxGeometry(0.55, 0.3, 4.6).rotateY(VIA.yaw).translate(c.x, c.y - 0.04, c.z), G.slateM));
  }
  // long stay fans from both masts (the kit mast carries the short inner stays)
  const MS = VIADUCT.mastScale;
  for (const sm of [VIA.sP1, VIA.sP2]) {
    for (const side of [-1, 1]) {
      [50, 60, 70, 80].forEach((D, i) => {
        for (const a of [-1, 1]) {
          const top = local(sm + side * 1.0, VIA_Y + MS * (60.5 - i * 2.3), a * 0.9);
          const deck = local(sm + side * D, VIA_Y - 0.3, a * 3.55);
          body.push(vc(rodGeo(top, deck, 0.12, 8), G.white2));
          // chamfered anchor block where each stay lands on the parapet
          const an = local(sm + side * D, VIA_Y - 0.12, a * 3.55);
          body.push(vc(new THREE.CylinderGeometry(0.2, 0.3, 0.36, 8).rotateY(VIA.yaw).translate(an.x, an.y, an.z), G.char));
        }
      });
    }
  }
  const deckM = new THREE.Mesh(merge(body), vcToonMat());
  deckM.name = 'harborViaduct';
  deckM.castShadow = true; deckM.receiveShadow = true;
  // 1.56 km of line: one huge bounding sphere centred far from the camera; never let culling drop it.
  deckM.geometry.computeBoundingSphere();
  deckM.frustumCulled = false;
  const glowM = new THREE.Mesh(merge(glow), kitGlowMat());
  glowM.userData.noOutline = true;
  glowM.frustumCulled = false;
  deckM.add(glowM);
  scene.add(deckM);

  // Cut-and-cover headhouse on the east rim: the raised guideway no longer meets the cliff
  // mid-air. A shed along the approach (deep enough for the tram consist) sits on the terrace
  // and opens through a portal whose piers and sill grow out of the coping.
  const px = VIA.x0, pz = -69.85, pg = [], pgl = [];
  const houseS0 = -102, houseS1 = -0.5, houseLen = houseS1 - houseS0, houseMid = (houseS0 + houseS1) / 2;
  const houseW = 18, houseTop = VIA_Y + 7.6, houseBot = RIM_Y - 0.25;
  const houseH = houseTop - houseBot, houseCy = (houseTop + houseBot) / 2;
  const hb = (s, y, a, w, h, d, col) => {
    const p = viaPt(s, y, a);
    pg.push(vBox(w, h, d, p.x, p.y, p.z, col, false, VIA.yaw));
  };
  hb(houseMid, houseTop - 0.5, 0, houseLen, 1.05, houseW + 0.9, G.white);                 // roof
  hb(houseMid, houseTop - 0.16, 0, houseLen + 0.2, 0.28, houseW + 1.15, G.coral);         // roof fascia
  hb(houseMid, houseCy, houseW / 2 - 0.4, houseLen, houseH, 0.95, G.slateM);              // side walls
  hb(houseMid, houseCy, -(houseW / 2 - 0.4), houseLen, houseH, 0.95, G.slateM);
  hb(houseS0 + 0.55, houseCy, 0, 1.1, houseH, houseW - 0.5, G.char);                      // rear bulkhead
  hb(houseMid, houseTop - 1.2, 0, houseLen - 1.2, 0.22, houseW - 1.8, G.char);            // dark inner soffit
  const sillTop = VIA_Y - 2.45, sillH = sillTop - RIM_Y + 0.2;
  pg.push(vBox(20.5, sillH, 2.8, px, RIM_Y + sillH / 2 - 0.08, pz - 0.35, G.slateM));     // sill: coping → soffit
  pg.push(vBox(15.6, 8.0, 0.4, px, VIA_Y + 1.45, pz - 0.2, G.char));                      // dark mouth
  pg.push(vBox(24.2, 1.5, 2.1, px, VIA_Y + 7.15, pz + 0.4, G.white));                     // lintel
  pg.push(vBox(24.4, 0.36, 2.2, px, VIA_Y + 6.5, pz + 0.4, G.coral));
  const pierTop = VIA_Y + 7.15 - 0.75, pierH = pierTop - houseBot, pierCy = houseBot + pierH / 2;
  for (const sx of [-1, 1]) {
    pg.push(vBox(2.3, pierH, 2.3, px + sx * 11.3, pierCy, pz + 0.4, G.white));            // piers from terrace
    pg.push(vBox(9.0, houseH, 2.6, px + sx * 16.5, houseCy, -71.05, G.slateM));           // cliff wings
  }
  pgl.push(vBox(18.6, 0.14, 0.1, px, VIA_Y + 6.1, pz + 0.2, PAL.cyan));
  const portal = meshOf(pg, vcToonMat());
  portal.castShadow = true; portal.receiveShadow = true;
  portal.frustumCulled = false;
  scene.add(portal);
  const pglM = meshOf(pgl, kitGlowMat());
  pglM.userData.noOutline = true;
  pglM.frustumCulled = false;
  scene.add(pglM);
  return deckM;
}

/** Kit poses for the viaduct: the two cable-stayed masts + T-piers wherever the line is over water. */
function viaductPoses() {
  const masts = [VIA.sP1, VIA.sP2].map(s => { const p = viaAt(s); return { x: p.x, y: VIA_Y, z: p.z, ry: VIA.yaw, s: VIADUCT.mastScale }; });
  const piers = [];
  const pier = (s) => { const p = viaAt(s); if (s > 8 && s < VIA.len - 10 && isSea(p.x, p.z)) piers.push({ x: p.x, y: VIA_Y - 1.05, z: p.z, ry: VIA.yaw }); };
  for (let s = VIA.sP2 - 116; s > 0; s -= 60) pier(s);
  for (let s = VIA.sP1 + 62; s < VIA.len; s += 62) pier(s);
  return { masts, piers };
}

/**
 * Open-air skyline: foundry stacks + cooling towers on the north rim, lighthouse, container ship,
 * the skyway monorail guideway, and a 1.5 km ring of stepped cream / slate-blue / white-glass city.
 * Hero architecture (arches, crane, kiosks, wall bays, mid-rise towers, pylons) streams in from
 * public/models/harbor_kit.glb — see placeHarborKit. Far ring bakes its own haze (fog off).
 */
function addVista(scene) {
  const r = rand(99);
  const vcG = [], farG = [];
  const V = (geo, color) => vcG.push(vc(geo, color, true));
  const VB = (w, h, d, x, y, z, color, ry = 0) => vcG.push(vBox(w, h, d, x, y, z, color, true, ry));
  const haze = new THREE.Color(ENV.fog);
  const F = (geo, color, dist) => {
    const g = vc(geo, color, true), c = g.attributes.color, k = Math.min(0.78, Math.max(0, (dist - 420) / 1300));
    for (let i = 0; i < c.count; i++) { _c.setRGB(c.getX(i), c.getY(i), c.getZ(i)).lerp(haze, k); c.setXYZ(i, _c.r, _c.g, _c.b); }
    farG.push(g);
  };

  // --- foundry stacks on the north rim (smoke rises from the middle one) ---
  for (const [sx, h] of [[-12, 40], [STACK.x, STACK.y - RIM_Y], [96, 34]]) {
    const sz = STACK.z;
    V(new THREE.CylinderGeometry(3.0, 4.0, h, 14).translate(sx, RIM_Y + h / 2, sz), G.white);
    for (const [y, c] of [[h - 6, G.coral], [h - 8.2, G.char], [h - 3, G.coral]]) {
      V(new THREE.CylinderGeometry(3.15, 3.2, 1.2, 14).translate(sx, RIM_Y + y, sz), c);
    }
    V(new THREE.CylinderGeometry(3.2, 3.2, 0.8, 14).translate(sx, RIM_Y + h - 0.2, sz), G.char);
  }
  // foundry sheds behind the berm
  for (let i = 0; i < 6; i++) {
    const x = -120 + i * 52 + r() * 10, z = -194 - r() * 18, w = 30 + r() * 14, h = 12 + r() * 10;
    VB(w, h, 22, x, RIM_Y + h / 2, z, i % 2 ? G.cream2 : G.white);
    VB(w + 0.3, 1.2, 22.3, x, RIM_Y + h - 2, z, i % 3 ? G.slateM : G.coral);
    VB(w * 0.9, 1.4, 4, x, RIM_Y + h + 0.7, z, G.slateL);
  }
  // cooling towers (lathe hyperboloids)
  const ctProfile = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; ctProfile.push(new THREE.Vector2(20 - 8 * Math.sin(t * Math.PI * 0.85) + 2 * t, t * 52)); }
  for (const [x, z] of [[230, -230], [292, -205]]) {
    V(new THREE.LatheGeometry(ctProfile, 20).translate(x, RIM_Y, z), G.white);
    V(new THREE.CylinderGeometry(15.4, 15.4, 2.4, 20, 1, true).translate(x, RIM_Y + 40, z), G.coral);
  }
  // lighthouse on a rock off the pier
  V(new THREE.CylinderGeometry(6, 8, 4, 10).translate(58, WATER_Y + 1, 152), G.slateM);
  V(new THREE.CylinderGeometry(1.8, 2.4, 16, 12).translate(58, WATER_Y + 11, 152), G.white);
  for (const y of [5, 9, 13]) V(new THREE.CylinderGeometry(2.0, 2.1, 1.4, 12).translate(58, WATER_Y + y + 1, 152), G.coral);
  V(new THREE.CylinderGeometry(1.4, 1.4, 2, 10).translate(58, WATER_Y + 20, 152), PAL.cyan);
  V(new THREE.ConeGeometry(2.2, 2.4, 10).translate(58, WATER_Y + 22.2, 152), G.char);
  // container ship at anchor: slate hull, white superstructure, restrained slate / white / coral / ochre boxes
  const sx = -70, sz = 230;
  VB(110, 9, 22, sx, WATER_Y + 3.5, sz, G.slate);
  VB(110.4, 1.6, 22.4, sx, WATER_Y + 0.4, sz, G.coral);
  VB(110.6, 0.5, 22.6, sx, WATER_Y + 8.1, sz, G.white);
  VB(14, 14, 18, sx + 44, WATER_Y + 15, sz, G.white);
  VB(14.2, 1.2, 18.2, sx + 44, WATER_Y + 19.4, sz, G.char);
  VB(4, 6, 4, sx + 46, WATER_Y + 25, sz, G.white2);
  const boxCols = [G.white, G.slateL, G.coral, G.white2, G.ochre, G.slateM, G.steel];
  for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) {
    VB(12, 2.6, 6, sx - 36 + i * 12.4, WATER_Y + 9.3 + k * 2.6, sz - 6.5 + (i + k) % 3 * 6.4, boxCols[(i * 3 + k * 2) % boxCols.length]);
  }

  // white & coral transmission pylons on the west rim
  const pylon = merge([
    vc(xfBox(0.5, 18, 0.5, 0, 9, 0), G.white, true),
    vc(xfBox(0.56, 1.2, 0.56, 0, 12, 0), G.coral, true),
    vc(xfBox(6, 0.2, 0.2, 0, 17.2, 0), G.slateM, true),
  ]);
  const pylons = [];
  for (let i = 0; i < 6; i++) pylons.push({ x: -HALF_W - 170, y: RIM_Y, z: -120 + i * 40 });
  scene.add(instanced(pylon, vcFlatMat(), pylons, { shadows: false }));
  add(scene, meshOf(vcG, vcFlatMat()));

  // skyway guideway (the monorail runs on it; pylons + cable-stayed tower come from the kit)
  const guide = new THREE.Mesh(guidewayGeo(), vcToonMat());
  guide.name = 'skywayGuideway';
  scene.add(guide);

  // --- far ring: stepped district silhouettes on the rim + a cream / slate-blue city across the bay ---
  const farCols = [G.white, G.cream, G.haze, G.slateB, '#e8e2d4', G.white2, '#b8c6dc'];
  for (let i = 0; i < 90; i++) {
    const ang = r() * Math.PI * 2, dist = 560 + r() * 900;
    let x = Math.cos(ang) * dist, z = Math.sin(ang) * dist, base;
    if (onLand(x, z) && dist < 1100) base = RIM_Y;
    else if (z > 660 || x > 680) base = 0.6;
    else continue;
    const h = 20 + r() * (base > 1 ? 70 : 120), w = 12 + r() * 22, d = 10 + r() * 18, ry = r() * 0.8;
    const col = farCols[i % farCols.length];
    F(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, base + h / 2 - 0.5, z), col, dist);
    F(new THREE.BoxGeometry(w + 0.6, 1.2, d + 0.6).rotateY(ry).translate(x, base + h * 0.62, z), i % 3 ? G.slateL : G.coral, dist);
    if (i % 2 === 0) F(new THREE.BoxGeometry(w * 0.62, h * 0.22, d * 0.62).rotateY(ry).translate(x, base + h + h * 0.11 - 0.5, z), col, dist);
    if (i % 4 === 0) F(new THREE.CylinderGeometry(0.6, 0.6, 14, 4).translate(x, base + h * 1.22 + 7, z), G.white2, dist);
  }
  // a long cable-stayed bridge silhouette across the far bay
  for (const bx of [760, 1060]) F(xfBox(6, 120, 6, bx, 60, 860), G.white, 1200);
  F(xfBox(520, 3, 14, 910, 30, 860), G.slateL, 1200);
  const farMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const farM = meshOf(farG, farMat);
  if (farM) { farM.userData.noOutline = true; scene.add(farM); }
}

const onLand = (x, z) => z < -175 || (x < -175 && z < 105) || (x > 175 && z < -85);

// ---------------------------------------------------------------------------------------------
// Direction G hero architecture kit (scripts/build_harbor_kit.py -> public/models/harbor_kit.glb).
// Loaded lazily with the same GLTFLoader + MeshoptDecoder pattern as the rider; every asset is
// instanced, Body primitives get the shared cel material, Glow primitives feed the bloom pass.
// ---------------------------------------------------------------------------------------------
export const HARBOR_KIT_URL = 'models/harbor_kit.glb';
let _kitLoad = null;

/** De-quantize a glTF primitive into plain float position / normal / colour so it can be transformed. */
function floatGeo(src, matrix) {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3]]) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) { arr[i * 3] = a.getX(i); arr[i * 3 + 1] = a.getY(i); arr[i * 3 + 2] = a.getZ(i); }
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  if (src.index) g.setIndex(src.index.clone());
  g.applyMatrix4(matrix);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

export function loadHarborKit(src = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL || '/') + HARBOR_KIT_URL) {
  return _kitLoad ??= (async () => {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
    gltf.scene.updateMatrixWorld(true);
    const kit = new Map();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      let top = o;
      while (top.parent && top.parent !== gltf.scene) top = top.parent;
      if (!kit.has(top.name)) kit.set(top.name, []);
      kit.get(top.name).push({ geo: floatGeo(o.geometry, o.matrixWorld), glow: /glow/i.test(o.material?.name ?? '') });
    });
    return kit;
  })().catch((err) => { _kitLoad = null; console.warn('[env] harbor_kit.glb unavailable, keeping procedural fallback:', err?.message ?? err); return null; });
}

let _kitBody = null, _kitGlow = null;
function kitBodyMat() {
  return _kitBody ??= toon(0xffffff, { vertexColors: true, roughness: 0.8, wear: 0, grime: 0.04 });
}
function kitGlowMat() {
  return _kitGlow ??= new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7), toneMapped: false, fog: true });
}
const poseMatrix = (p, m = new THREE.Matrix4()) => {
  _d.position.set(p.x, p.y ?? 0, p.z);
  _d.rotation.set(0, p.ry ?? 0, 0);
  const s = p.s ?? 1;
  _d.scale.set(s * (p.sx ?? 1), s * (p.sy ?? 1), s * (p.sz ?? 1));
  _d.updateMatrix();
  return m.copy(_d.matrix);
};

/** Instance every primitive of a kit asset at `poses`. Returns the created meshes. */
function placeAsset(group, kit, name, poses, { shadows = false, receive = shadows, noCull = false } = {}) {
  const prims = kit.get(name);
  if (!prims || !poses.length) return [];
  return prims.map(({ geo, glow }) => {
    const mesh = new THREE.InstancedMesh(geo, glow ? kitGlowMat() : kitBodyMat(), poses.length);
    const m = new THREE.Matrix4();
    poses.forEach((p, i) => mesh.setMatrixAt(i, poseMatrix(p, m)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.name = `kit:${name}${glow ? ':glow' : ''}`;
    mesh.castShadow = !glow && shadows;
    mesh.receiveShadow = !glow && receive;
    if (glow) mesh.userData.noOutline = true;
    if (noCull) mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
}

// Kit poses (wall bays, kiosks, canopies, lamps, portals, pipe racks, vent clusters, wheel stops) live in terrain.js,
// which also derives their collision volumes, roof overhangs and grind lines from the same numbers.
// Kiosk ground on the tiered skate architecture is resolved against the sloped roll-in (terrain.js kioskPoses: lowest
// point under the bay, so it never floats).
const { CANOPIES, LAMPS, PORTALS, PIPE_RACKS, VENT_CLUSTERS, CURB_STOPS } = SCENERY;
// Full-wall wildstyle mural runs on bare retaining walls: [x0, z0, x1, z1, nx, nz, strip], (nx, nz) toward
// the low side. Runs stop short of kiosks, wall bays, stair sets and vent clusters.
const MURAL_RUNS = [
  // launch terraces flanking the top of the roll-in (all four faces of each)
  [-64, 71, -52, 71, 0, 1, 0], [-52, 60, -52, 71, 1, 0, 1], [-64, 66, -64, 71, -1, 0, 2], [-64, 60, -52, 60, 0, -1, 3],
  [-64, 91, -52, 91, 0, -1, 1], [-52, 91, -52, 102, 1, 0, 2], [-64, 91, -64, 96, -1, 0, 3], [-64, 102, -52, 102, 0, 1, 0],
  // roll-in terrace: lane face (west of the kiosks), east end over the plaza, back wall on the plaza's north edge
  [-51, 47, -39, 47, 0, 1, 2], [-24, 40, -24, 47, 1, 0, 3], [-40, 40, -24, 40, 0, -1, 0],
  // scrap-low kiosk terrace
  [-57, 9, -57, 14, 1, 0, 1], [-68, 14, -57, 14, 0, 1, 2], [-68, 9, -68, 14, -1, 0, 0],
  // overpass deck wall between the tall wall bays, and the Harbor Steps cheek walls
  [-40, 0, -36.35, 0, 0, 1, 3], [-27.65, 0, -25.35, 0, 0, 1, 1], [-16.65, 0, -10, 0, 0, 1, 2],
  [-10, 0, -10, 12, -1, 0, 0], [6, 0, 6, 12, 1, 0, 3],
  // Long Climb ramp cheeks rising out of the plaza
  [42, 8, 42, 19, -1, 0, 1], [58, 0, 58, 19, 1, 0, 2],
  // quarter-bank lip wall along the promenade (either side of its kiosks), scrap-high wall over scrap low
  [-58, 110, -51, 110, 0, 1, 3], [-37.5, 110, -22, 110, 0, 1, 0], [-60, -36, -48.2, -36, 0, 1, 1],
  // bowl-yard cliff under the plaza edge (between the vent clusters)
  [60, -40.6, 60, 0.6, 1, 0, 2], [60, 9.4, 60, 17, 1, 0, 0], [60, -60, 60, -49.4, 1, 0, 3],
];

const MEGA_ARCH = { x: 236, y: WATER_Y - 0.6, z: 14, ry: -Math.PI / 2, s: 1.3 };
/** Alcove art (local to a wall bay) for one bay pose: wildstyle fills the alcove pilaster to pilaster. */
function bayArt(b, m, k) {
  const wild = [], posters = [];
  const [kind, i, j] = b.art ?? [];
  const plane = (w, h, rect, x, y) => posters.push(atlasPlane(w, h, rect, MU, MU, x, y, 0.06).applyMatrix4(m));
  if (kind === 'wild') {
    // alcove: x ±3.5, y ay0..-0.55 (TerraceWallBay ay0 -3.0, TerraceWallBayTall -5.75)
    const y0 = b.tall ? -5.75 : -3.0, y1 = -0.55, w = 7.0, h = y1 - y0;
    const g = new THREE.PlaneGeometry(w, h, 1, 4);
    const span = w / (h * WS_W / WS_H), u0 = rand(k * 53 + 11)() * (1 - span);
    const uv = g.attributes.uv, pos = g.attributes.position, col = [];
    for (let q = 0; q < uv.count; q++) {
      const u = uv.getX(q), v = uv.getY(q);
      uv.setXY(q, ...wildUV(i, u0 + u * span, v));
      const a = muralAO(y0 + v * h, y0, y1 + 0.15) * 0.92 + 0.08;
      col.push(a, a, a);
      pos.setZ(q, 0);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.translate(0, (y0 + y1) / 2, 0.06);
    wild.push(g.applyMatrix4(m));
  } else if (kind === 'posters') { plane(1.8, 2.3, posterRect(i), -1.25, -1.8); plane(1.8, 2.3, posterRect(j), 1.25, -1.8); }
  return { wild, posters };
}

const TOWER_KINDS = ['SkyTowerBlade', 'SkyTowerCantilever', 'SkyTowerTwinCore', 'SkyTowerIndustrial', 'SkyTowerTerraced'];
// footprint along the local X axis (m, unscaled) — used to pack rows without overlaps
const TOWER_SPAN = { SkyTowerBlade: 19, SkyTowerCantilever: 31, SkyTowerTwinCore: 33, SkyTowerIndustrial: 56, SkyTowerTerraced: 35 };

/**
 * The skyline as an intentional waterfront: continuous SeawallPodiumStrip terraces right behind the
 * berm rims (no bare shelf), then layered rows of the five archetypes rising away from the harbor,
 * then a looser seeded mid band. Every tower faces the plaza; adjacent towers never repeat a kind.
 */
function skylineLayout() {
  const r = rand(4242), podiums = [], towers = [];
  const R = RIM_Y - 0.2;
  // podium strips: [front x, front z, normal (toward the plaza), centres along the rim]
  const strips = [
    { n: [1, 0], at: (u) => [-163, u], us: [-138, -98, -58, -18, 22, 62, 97] },                 // west rim
    { n: [0, 1], at: (u) => [u, -163], us: [-140, -100, -60, 14, 68, 128] },                    // north rim (gaps at the stacks)
    { n: [0, 1], at: (u) => [u, -72], us: [182, 290, 330] },                                      // east land, over the bay (portal gap)
    { n: [-1, 0], at: (u) => [163, u], us: [-112, -152] },                                       // east flank
  ];
  for (const st of strips) for (const u of st.us) {
    const [x, z] = st.at(u);
    podiums.push({ x, y: R, z, ry: Math.atan2(st.n[0], st.n[1]) });
  }
  const rows = [
    // west: low waterfront row (warehouses / terraces) then two taller rows
    { n: [1, 0], at: (u, b) => [-160 - b, u], u0: -156, u1: 112, back: 34, pool: [3, 4, 1, 4, 3, 1], sy: [0.8, 1.0] },
    { n: [1, 0], at: (u, b) => [-160 - b, u], u0: -150, u1: 112, back: 74, pool: [2, 1, 4, 0, 1, 2, 3], sy: [1.0, 1.3] },
    { n: [1, 0], at: (u, b) => [-160 - b, u], u0: -160, u1: 100, back: 116, pool: [1, 0, 2, 4, 1, 2], sy: [1.15, 1.45] },
    // north, behind the foundry sheds + the skyway
    { n: [0, 1], at: (u, b) => [u, -160 - b], u0: -170, u1: 180, back: 116, pool: [1, 4, 2, 3, 0, 1], sy: [0.95, 1.3] },
    { n: [0, 1], at: (u, b) => [u, -160 - b], u0: -190, u1: 200, back: 160, pool: [2, 0, 1, 4, 2], sy: [1.1, 1.45] },
    // east land behind the bay podiums
    { n: [0, 1], at: (u, b) => [u, -70 - b], u0: 186, u1: 360, back: 32, pool: [3, 4, 1, 3], sy: [0.85, 1.05] },
    { n: [0, 1], at: (u, b) => [u, -70 - b], u0: 180, u1: 380, back: 70, pool: [2, 0, 1, 4], sy: [1.0, 1.35] },
  ];
  for (const row of rows) {
    let u = row.u0, k = 0, last = -1;
    const base = Math.atan2(row.n[0], row.n[1]);
    while (u < row.u1) {
      let kind = row.pool[k++ % row.pool.length];
      if (kind === last) kind = row.pool[k++ % row.pool.length];
      const name = TOWER_KINDS[kind], s = 0.9 + r() * 0.25, span = TOWER_SPAN[name] * s;
      if (u + span > row.u1 + 6) break;
      const uc = u + span / 2, [x, z] = row.at(uc, row.back + (r() - 0.5) * 8);
      u += span + 5 + r() * 9;
      if (trackDist(x, z) < 32) continue;
      last = kind;
      // the near-symmetric archetypes turn 180 deg on alternate sites so blade fins / sky-bridges swap sides
      const flip = (kind === 0 || kind === 2) && towers.length % 2 ? Math.PI : 0;
      towers.push({ x, y: R, z, ry: base + flip + (r() - 0.5) * 0.22, s, sy: row.sy[0] + r() * (row.sy[1] - row.sy[0]), kind: name });
    }
  }
  // looser seeded mid band further out, clear of the skyway and the explicit rows
  for (let n = 0, c = 0; n < 260 && c < 24; n++) {
    const ang = r() * Math.PI * 2, dist = 300 + r() * 240;
    const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
    if (!onLand(x, z) || trackDist(x, z) < 36) continue;
    if (towers.some(q => Math.hypot(q.x - x, q.z - z) < 40)) continue;
    const name = TOWER_KINDS[[1, 2, 4, 0, 2][c % 5]];
    towers.push({ x, y: R, z, ry: faceOrigin(x, z) + (r() - 0.5) * 0.3, s: 0.95 + r() * 0.35, sy: 1.0 + r() * 0.45, kind: name });
    c++;
  }
  return { podiums, towers };
}

// Level Designer Console (src/editor) hooks: it re-instances the editable kit scenery from the live layout lists.
export { placeAsset as placeKitAsset, poseMatrix as kitPoseMatrix };

/** Drop the kit into the scene (called once the GLB resolves). */
function placeHarborKit(scene, kit, trains) {
  const group = new THREE.Group();
  group.name = 'harborKit';
  const m = new THREE.Matrix4();
  placeAsset(group, kit, 'DrydockPortalArch', PORTALS, { shadows: true });
  placeAsset(group, kit, 'DrydockMegaArch', [MEGA_ARCH]);
  placeAsset(group, kit, 'KioskBay', kioskPoses(getTerrain()), { shadows: true });
  placeAsset(group, kit, 'InductionRingPylon', RING_PYLONS, { shadows: true });
  // harbor plaza street life: transit canopies, planter islands (on their terrain plinths), lamp masts
  placeAsset(group, kit, 'HarborCanopyBay', CANOPIES, { shadows: true });
  placeAsset(group, kit, 'PlanterBenchIsland', PLANTERS, { shadows: true });
  placeAsset(group, kit, 'StreetLampMast', LAMPS, { shadows: true });
  placeAsset(group, kit, 'TerraceWallBay', WALL_BAYS.filter(b => !b.tall), { shadows: true });
  placeAsset(group, kit, 'TerraceWallBayTall', WALL_BAYS.filter(b => b.tall), { shadows: true });
  placeAsset(group, kit, 'LatticeCrane', [{ x: CRANE.x, y: 0, z: CRANE.z }], { shadows: true });
  // industrial dressing: overhead pipe bridges, wall-foot vent clusters, precast wheel stops
  placeAsset(group, kit, 'PipeRack', PIPE_RACKS, { shadows: true });
  placeAsset(group, kit, 'IndustrialVentCluster', VENT_CLUSTERS, { shadows: true });
  placeAsset(group, kit, 'CurbBumper', CURB_STOPS, { shadows: true });
  // grounded skyline: seawall podium strips along the berm rims, five distinct tower archetypes behind
  const sky = skylineLayout();
  placeAsset(group, kit, 'SeawallPodiumStrip', sky.podiums);
  for (const k of TOWER_KINDS) placeAsset(group, kit, k, sky.towers.filter(q => q.kind === k));
  // harbor viaduct: cable-stayed masts + T-piers in the water
  const vp = viaductPoses();
  placeAsset(group, kit, 'CableBridgePylon', vp.masts, { shadows: true, noCull: true });
  placeAsset(group, kit, 'MonorailPylon', vp.piers, { noCull: true });
  // skyway: T-piers every ~48 m, the A-frame cable-stayed tower where it crosses the bay
  const piers = [], p = {};
  for (let s = 20; s < TRACK.len; s += 48) {
    if (Math.abs(s - CABLE_S) < 40) continue;
    trackAt(s, p);
    piers.push({ x: p.x, y: TRACK_Y, z: p.z, ry: p.yaw, sy: SKYWAY_PYLON_SY });
  }
  placeAsset(group, kit, 'MonorailPylon', piers);
  trackAt(CABLE_S, p);
  placeAsset(group, kit, 'CableBridgePylon', [{ x: p.x, y: TRACK_Y, z: p.z, ry: p.yaw, sy: SKYWAY_PYLON_SY }]);
  // recessed alcove art + the hero GRINDWORKS neon on the Harbor Steps portal lintel
  const arts = WALL_BAYS.map((b, k) => bayArt(b, poseMatrix(b, m), k));
  const wildM = meshOf(arts.flatMap(a => a.wild), wildMat());
  if (wildM) { wildM.receiveShadow = true; wildM.userData.noOutline = true; wildM.name = 'bayWildstyle'; group.add(wildM); }
  const artM = meshOf(arts.flatMap(a => a.posters), toon(0xffffff, { map: muralAtlas(), alphaTest: 0.35, roughness: 0.9, wear: 0, grime: 0 }));
  if (artM) { artM.receiveShadow = true; artM.userData.noOutline = true; group.add(artM); }
  const neon = PORTALS.filter(q => q.neon).map(q => neonPlane('grindworks', 15.8, 1.95, 0, 12.5, 1.2).applyMatrix4(poseMatrix(q, m)));
  const neonM = neonMesh(neon);
  if (neonM) group.add(neonM);
  scene.add(group);
  // the bullet trams swap to the authored cars
  const loco = kit.get('MonorailCar'), mid = kit.get('MonorailCarMid');
  if (loco && mid) for (const t of trains) t.setParts(loco, mid);
  return group;
}

const STACK = { x: 40, y: RIM_Y + 46, z: -HALF_H - 14 };
const VENTS = [
  { x: 35, y: 13.6, z: -117 },      // foundry boiler
  { x: 64, y: 14.5, z: -120 },      // over the Ladle
];
const CRANE = { x: 14, z: 132, y: 21, span: 44 };
const ROOST = { x: CRANE.x - 8, y: CRANE.y + 0.95, z: CRANE.z - 1.6 };   // on the boom's top chord
const CAR_GAP = 14.5;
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
  // Instances are re-scaled every frame, but an InstancedMesh caches its bounding sphere from the first
  // frame it renders. Stale bounds culled the whole set of rain rings near the viewport edges, so the
  // circles popped in and out. They are a single cheap draw — never cull.
  mesh.frustumCulled = false;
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

/**
 * Skyway bullet tram. Starts as the procedural loco/cars and swaps to the authored kit cars
 * (MonorailCar nose + MonorailCarMid) once harbor_kit.glb resolves. Every car follows the curved
 * guideway independently, so the consist bends round the corners.
 */
function makeTrain(scene, track = trackAt, name = 'freight', maxCars = TRAIN_MAX) {
  const group = new THREE.Group();
  group.name = name;
  group.visible = false;
  scene.add(group);
  let locoMeshes = [], carMeshes = [], ownedGeos = [], count = 10;
  let lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.3, 2.2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.cyan).multiplyScalar(2.2), toneMapped: false }),
  );
  lamp.position.set(5.6, 2.7, 0);
  lamp.userData.noOutline = true;
  function setParts(loco, car, ownGeos = false) {
    for (const o of locoMeshes) o.removeFromParent();
    for (const o of carMeshes) { o.removeFromParent(); o.dispose?.(); }
    for (const g of ownedGeos) g.dispose();
    ownedGeos = ownGeos ? [...loco, ...car].map(p => p.geo) : [];
    if (!ownGeos && lamp) {
      lamp.removeFromParent();
      lamp.geometry.dispose();
      lamp.material.dispose();
      lamp = null;
    }
    locoMeshes = loco.map(({ geo, glow }) => {
      const mm = new THREE.Mesh(geo, glow ? kitGlowMat() : kitBodyMat());
      if (glow) mm.userData.noOutline = true;
      mm.matrixAutoUpdate = false; mm.frustumCulled = false;
      group.add(mm); return mm;
    });
    carMeshes = car.map(({ geo, glow }) => {
      const mm = new THREE.InstancedMesh(geo, glow ? kitGlowMat() : kitBodyMat(), maxCars - 1);
      mm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (glow) mm.userData.noOutline = true;
      mm.frustumCulled = false; mm.count = count;
      group.add(mm); return mm;
    });
  }
  setParts([{ geo: locoGeo(), glow: false }], [{ geo: carGeoLive(), glow: false }], true);
  locoMeshes[0].add(lamp);
  const p = {}, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const at = (s) => { track(s, p); q.setFromAxisAngle(up, p.yaw); return m.compose(v.set(p.x, p.y, p.z), q, one); };
  /** Place the consist with its nose at arc length s. */
  function pose(s) {
    at(s);
    for (const mm of locoMeshes) { mm.matrix.copy(m); mm.matrixWorldNeedsUpdate = true; }
    for (let i = 0; i < count; i++) {
      at(s - (i + 1) * CAR_GAP);
      for (const mm of carMeshes) mm.setMatrixAt(i, m);
    }
    for (const mm of carMeshes) mm.instanceMatrix.needsUpdate = true;
    track(s, p);
    return p;
  }
  const setCars = (n) => { count = n; for (const mm of carMeshes) mm.count = n; };
  return { group, setParts, setCars, pose };
}

function makeCrane(scene) {
  const y = CRANE.y - 0.55, z = CRANE.z;
  const steel = toon(0xe8e4dc, { roughness: 0.4, metalness: 0.62, wear: 0.1, grime: 0.04 });
  const cableM = toon(0x283044, { roughness: 0.6, wear: 0, grime: 0 });
  const magM = toon(0xf06438, { roughness: 0.45, metalness: 0.5, wear: 0.05, grime: 0.04 });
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
  const p = trackAt(TRAIN_SHOT_S - 20);
  camera.position.set(p.x + 26, TRACK_Y + 8.5, p.z + 24);
  camera.lookAt(p.x, TRACK_Y + 2.6, p.z);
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
  addSkateDressing(scene, floor.terrain);
  addWallQuarters(scene);
  addSkateFurniture(scene);
  addGroundDecals(scene, floor.terrain);
  addDispatchLanes(scene, floor.terrain);
  addNwFreightStation(scene, floor.terrain);
  addVista(scene);
  const smoke = makePuffs(scene, 'smoke', SMOKE_N);
  const steam = makePuffs(scene, 'steam', 18);
  const rain = makeRain(scene);
  const ripples = makeRipples(scene, floor.puddleSpots);
  const train = makeTrain(scene);
  const viaduct = buildViaduct(scene);
  const tram = makeTrain(scene, viaAt, 'harborTram', 8);
  const crane = makeCrane(scene);
  const flock = makeBirds(scene);
  maybeAutostart();
  // Direction G hero architecture streams in asynchronously (procedural scene stays fully usable meanwhile)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    loadHarborKit().then((kit) => { if (kit) placeHarborKit(scene, kit, [train, tram]); });
  }

  let t = 0;
  let weatherMode = SHOT.rain ? 'drizzle' : 'auto';
  let rainAmt = SHOT.rain ? 1 : 0;
  let rainTarget = rainAmt;
  let weatherT = 0;
  let sfx = null;
  const listener = { x: 0, y: 1.5, z: 0 };
  const trainPos = { x: 0, y: TRACK_Y + 2, z: 0 };
  let waitTrain = SHOT.train ? 0 : 8;
  let trainOn = false;
  let trainS = 0;
  let trainCars = 10;
  let trainSpeed = 18;
  let horned = false;
  let circleT = 0;
  // harbor viaduct tram: starts mid-crossing over the plaza so the line always reads as live
  const TRAM_CARS = 5, TRAM_SPEED = 12;
  let tramS = VIA.sOf(-4, 60), tramWait = 0;
  tram.setCars(TRAM_CARS);
  tram.group.visible = true;
  tram.pose(tramS);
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
    trainSpeed = 20 + (trainCars % 5);
    trainS = 0;
    trainOn = true;
    horned = false;
    train.group.visible = true;
    train.pose(trainS);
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
  let shadowHalf = SHADOW_HALF;
  let lastShadowX = 0, lastShadowZ = 60;
  function followShadow(x, z) {
    lastShadowX = x; lastShadowZ = z;
    const gy = floor.terrain.heightAt(x, z);
    const texel = (shadowHalf * 2) / sun.shadow.mapSize.x;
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

  // Graphics settings: shadow map resolution + coverage ('off' | 'low' | 'medium' | 'high' | 'ultra').
  // 'low' also throttles map updates, which the renderer side handles (shadowMap.autoUpdate).
  const SHADOW_Q = { low: [1024, 60], medium: [1024, SHADOW_HALF], high: [2048, SHADOW_HALF], ultra: [4096, 105] };
  function setShadowQuality(q) {
    const cfg = SHADOW_Q[q];
    sun.castShadow = !!cfg;
    if (!cfg) return;
    const [size, half] = cfg;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    if (half !== shadowHalf) {
      shadowHalf = half;
      const sc = sun.shadow.camera;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
      sc.updateProjectionMatrix();
    }
    shadowKey = '';
    followShadow(lastShadowX, lastShadowZ);
  }

  // Effect density ('minimal' | 'reduced' | 'full'): fewer rain streaks / smoke puffs / ripples (transparent overdraw).
  const fxFull = { rain: rain.mesh.geometry.attributes.position.count, smoke: smoke.mesh.geometry.attributes.position.count, steam: steam.mesh.geometry.attributes.position.count };
  let rippleN = RIPPLE_N;
  function setEffects(level) {
    const k = level === 'minimal' ? 0.25 : level === 'reduced' ? 0.5 : 1;
    const quads = (n) => Math.max(6, Math.floor((n / 6) * k) * 6);
    rain.mesh.geometry.setDrawRange(0, quads(fxFull.rain));
    smoke.mesh.geometry.setDrawRange(0, quads(fxFull.smoke));
    steam.mesh.geometry.setDrawRange(0, quads(fxFull.steam));
    rippleN = Math.max(2, Math.round(RIPPLE_N * k));
    ripples.mesh.count = rippleN;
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
    // keep the build pads unobstructed from the overview camera
    viaduct.visible = !buildView;
  }
  // (The old "aerial framing" onBeforeRender hook that hid the deck, stays and tram whenever the camera rose
  // 14 m above the guideway near the line is gone: cinematic / broadcast / big-air cameras crossed that
  // threshold mid-shot and the whole bridge popped in and out. The viaduct now always renders.)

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
    const spots = ripples.spots;
    for (let i = 0; i < rippleN; i++) {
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
      trainS = TRAIN_SHOT_S;
      train.setCars(12);
      train.group.visible = true;
      const p = train.pose(trainS);
      trainPos.x = p.x;
      trainPos.z = p.z;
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
    trainS += trainSpeed * dt;
    const p = train.pose(trainS);
    trainPos.x = p.x;
    trainPos.z = p.z;
    const entering = Math.hypot(p.x, p.z) < 420;
    if (entering && !horned) { horned = true; sfx?.setTrain?.(trainPos, { horn: true }); }
    else sfx?.setTrain?.(trainPos);
    if (trainS - (trainCars + 1) * CAR_GAP > TRACK.len) {
      trainOn = false;
      train.group.visible = false;
      waitTrain = 60 + Math.abs(Math.sin(t * 3.1)) * 50;
      sfx?.setTrain?.(null);
    }
  }

  function updateTram(dt) {
    if (tramWait > 0) {
      tramWait -= dt;
      tram.group.visible = false;
      if (tramWait <= 0) tramS = -12;
      return;
    }
    tramS += TRAM_SPEED * dt;
    tram.pose(tramS);
    tram.group.visible = !buildView;
    if (tramS - (TRAM_CARS + 1) * CAR_GAP > VIA.len) tramWait = 9;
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
    updateTram(dt);
    updateCrane();
    updateBirds(dt);
  }

  if (SHOT.train) spawnTrain();
  if (SHOT.rain) setWeather('drizzle');
  followShadow(0, 60);
  update(0);

  return {
    sun, ground: floor.ground, setBuildView, update,
    setWeather, startle, setListener, bindSfx, setShadowQuality, setEffects,
    get rain() { return rainAmt; },
    get weather() { return weatherMode; },
  };
}

