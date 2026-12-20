import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL } from '../../config.js';
import { toon, neon } from '../../render/toon.js';
import { material } from '../../render/textures.js';
import { onFontsReady } from '../../render/labels.js';
import { heightField, Kit, nextInkId, chamferBox, tiers, lathe, sweep } from './geometry.js';
import { railSegmentGeometry } from './skate.js';

const path = (pts, kind = 'ledge') => ({ pts, kind });
const LADLE_W = 6 * CELL, LADLE_D = 10 * CELL, LADLE_R = 3.5, LADLE_LIP = 3.5;
const POND_W = 10 * CELL, POND_D = 8 * CELL;
const CRUSH_W = 8 * CELL, CRUSH_D = 10 * CELL;
const SPUR_W = 6 * CELL, SPUR_D = 18 * CELL, TRACK_Y = 0.25, CAR_Y = 3.2;
// Derailed boxcars on The Spur: footprint centre (u, v), physics yaw (rotBox / roofEdges convention), body length.
// The hull collision box adds the roof trim / door-rail overhang so the body never clips; roof rails run the roof.
const SPUR_CARS = [{ u: 8.4, v: 11.2, ang: 0.28 }, { u: 9.6, v: 15.4, ang: -0.22 }];
const CAR_LEN = 8, CAR_W = 2.3, CAR_HULL_W = 2.44, CAR_HULL_LEN = 8.16;
const CARS = [
  { u0: 0.4, v0: 0.4, u1: 3.1, v1: 3.2, h: 0.45 },
  { u0: 0.5, v0: 3.5, u1: 3.2, v1: 6.4, h: 0.95 },
  { u0: 0.35, v0: 6.7, u1: 3.3, v1: 9.6, h: 1.45 },
  { u0: 0.5, v0: 9.9, u1: 3.15, v1: 12.8, h: 1.9 },
  { u0: 0.45, v0: 13.1, u1: 3.2, v1: 16.2, h: 1.15 },
];
const BOOM = { u0: 4.2, v0: 1.2, y0: 0.22, u1: CRUSH_W - 0.6, v1: CRUSH_D - 0.8, y1: 2.5 };
// Skyline Spine Transfer: 10 × 12 m mega-spine, 2.8 m crest. Each face is a circular transition whose slope at
// the crest is SKY_CREST_SLOPE (steep "near-vert" but < the skater's 1.6 vert-launch threshold), so a crest pop
// carries you forward over the spine into a transfer instead of turning you around.
const SKY_W = 5 * CELL, SKY_D = 6 * CELL, SKY_CREST = 2.8, SKY_CREST_SLOPE = 1.4;
const SKY_R = SKY_CREST / (1 - 1 / Math.hypot(1, SKY_CREST_SLOPE));
const SKY_RUN = SKY_CREST_SLOPE * SKY_R / Math.hypot(1, SKY_CREST_SLOPE);
const SKY_U0 = 0.75, SKY_U1 = SKY_W - 0.75, SKY_V = SKY_D / 2;
const SKY_PILLARS = [{ u: 0.36, v: SKY_V }, { u: SKY_W - 0.36, v: SKY_V }];
/** Geometry the skater's transfer detection reads (piece.def.skyline). Ring = the hanging Transfer Ring. */
export const SKYLINE = { width: SKY_W, depth: SKY_D, crestV: SKY_V, crestH: SKY_CREST, u0: SKY_U0, u1: SKY_U1, ring: { u: SKY_W / 2, y: 4.4, r: 0.9 }, archY: SKY_CREST + 2.4 };
export function skylineSpineH(u, v) {
  for (const p of SKY_PILLARS) if (Math.abs(u - p.u) <= 0.3 && Math.abs(v - p.v) <= 0.3) return 6.0;
  if (u < SKY_U0 || u > SKY_U1) return 0;
  const x = SKY_RUN - Math.abs(v - SKY_V);
  if (x <= 0) return 0;
  return Math.min(SKY_CREST, SKY_R - Math.sqrt(Math.max(0, SKY_R * SKY_R - x * x)));
}

// ---------- Direction G (Vertical Skyway Drydock) architectural palette ----------
// Warm-cream concrete, matte architectural white, charcoal-navy structure, slate-blue shade,
// restrained safety coral / industrial amber and crisp harbour cyan / teal. Legacy keys kept.
const P = {
  white: '#f2f1ec', cream: '#efe2c8', slate: '#7488ad', slateD: '#4a5878', ink: '#1b2038', paper: '#f7f2e6',
  cyan: '#24c8f0', yellow: '#f2b430', coral: '#f06438', lime: '#8fbf4a', cobalt: '#34529a',
  tang: '#f58a3a', violet: '#6a72d8', turq: '#2fb5c4', navy: '#252d40', grey: '#d8d4ca',
};
const DISPLAY = '"Stardos Stencil", Impact, sans-serif';

const M = {
  concrete: material('concrete', { seed: 3 }),
  white: toon(P.white, { grime: 0.08 }),
  cream: toon(P.cream, { grime: 0.1 }),
  slate: toon(P.slate, { grime: 0.08 }),
  slateD: toon(P.slateD, { grime: 0.08 }),
  navy: toon(P.navy, { grime: 0.04 }),
  ink: toon(P.ink, { grime: 0 }),
  chrome: toon('#dce7f2', { grime: 0.03 }),
  coral: toon(P.coral, { grime: 0.05 }),
  yellow: toon(P.yellow, { grime: 0.05 }),
  cobalt: toon(P.cobalt, { grime: 0.05 }),
  tang: toon(P.tang, { grime: 0.05 }),
  cyan: toon(P.cyan, { grime: 0.05 }),
  lime: toon(P.lime, { grime: 0.05 }),
};

// Unlit, tone-map-exempt accents that catch the bloom pass ("glowing rim" LEDs).
const glowCache = new Map();
function glow(color, k = 1.7) {
  const key = `${color}|${k}`;
  if (!glowCache.has(key)) glowCache.set(key, neon(color, k));
  return glowCache.get(key);
}

const texCache = new Map();
function canvasTex(key, w, h, draw, { wrap = true, repeat = null } = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  texCache.set(key, t);
  return t;
}
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function shade(hex, k) {
  return new THREE.Color(hex).offsetHSL(0, 0, k).getStyle();
}
/** Seamless 45° supergraphic stripes on a square tile. */
function diagStripes(g, S, stripes) {
  g.lineCap = 'butt';
  for (const s of stripes) {
    g.strokeStyle = s.color; g.lineWidth = s.width;
    for (const shift of [-S, 0, S, 2 * S]) {
      const k = s.at + shift;
      g.beginPath(); g.moveTo(k + S, -S); g.lineTo(k - 2 * S, 2 * S); g.stroke();
    }
  }
}

// ---------- Signage ----------
let signMat;
const SIGN_LABELS = ['DOCK LEDGE', 'THE LADLE', 'COOLING POND', 'CRUSHER ROW', 'THE SPUR'];
const SKY_LABEL = 'SKYLINE SPINE';
const SIGN_ACCENTS = [P.yellow, P.coral, P.turq, P.tang, P.cyan];
function drawSigns(ctx, W) {
  const H = 256;
  SIGN_LABELS.forEach((t, i) => {
    const y = i * H, acc = SIGN_ACCENTS[i];
    ctx.fillStyle = P.paper; ctx.fillRect(0, y, W, H);
    // Slanted accent tab with chevrons, HUD-style.
    ctx.fillStyle = acc;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(236, y); ctx.lineTo(186, y + H); ctx.lineTo(0, y + H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = P.ink;
    ctx.beginPath(); ctx.moveTo(236, y); ctx.lineTo(252, y); ctx.lineTo(202, y + H); ctx.lineTo(186, y + H); ctx.closePath(); ctx.fill();
    ctx.lineWidth = 18; ctx.strokeStyle = P.ink; ctx.lineJoin = 'miter';
    for (const dx of [0, 54]) {
      ctx.beginPath(); ctx.moveTo(46 + dx, y + 74); ctx.lineTo(92 + dx, y + 128); ctx.lineTo(46 + dx, y + 182); ctx.stroke();
    }
    // Pinstripes top/bottom.
    ctx.fillStyle = P.ink; ctx.fillRect(252, y + 14, W - 252, 6); ctx.fillRect(202, y + H - 20, W - 202, 6);
    ctx.fillStyle = acc; ctx.fillRect(244, y + H - 34, W - 244, 10);
    // Ink title with a hard offset accent drop, like the HUD's --ink-ring titles.
    ctx.font = `700 150px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const cx = 252 + (W - 252) / 2, maxW = W - 310;
    ctx.fillStyle = acc; ctx.fillText(t, cx + 7, y + 132, maxW);
    ctx.fillStyle = P.ink; ctx.fillText(t, cx, y + 125, maxW);
  });
}
function signMaterial() {
  if (signMat) return signMat;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1280;
  const ctx = c.getContext('2d');
  drawSigns(ctx, 1024);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  onFontsReady(() => { ctx.clearRect(0, 0, c.width, c.height); drawSigns(ctx, 1024); tex.needsUpdate = true; });
  signMat = toon(0xffffff, { map: tex, roughness: 0.88, wear: 0, grime: 0 });
  return signMat;
}

const SIGN_W = 8.6, SIGN_H = 2.55, SIGN_POST = 0.42;
/**
 * Collision for a `signBoard(g, i, x, y, z)` (ry = 0) on a landmark with footprint fw × fd cells, as solid boxes in
 * footprint (u, v) metres for world.heightAt. Default: one wall from the deck to the board top across the whole
 * sign width (thick enough that a fast skater can't tunnel it). `overhead`: only the two posts are full-height and
 * the board is a raised slab (rails / track run underneath it).
 */
function signSolids(fw, fd, x, y, z, overhead = false, alongV = false, postHalf = SIGN_W * SIGN_POST) {
  const u = x + fw * CELL / 2, v = z + fd * CELL / 2, top = y + SIGN_H / 2, t = 0.32;
  // alongV: the board is turned ±90° (ry = ±π/2) and runs along the footprint's v axis
  const wall = alongV
    ? { u0: u - t, u1: u + t, v0: v - SIGN_W / 2, v1: v + SIGN_W / 2, top }
    : { u0: u - SIGN_W / 2, u1: u + SIGN_W / 2, v0: v - t, v1: v + t, top };
  if (!overhead) return [wall];
  const px = postHalf, pt = 0.24;
  return [
    { u0: u - px - pt, u1: u - px + pt, v0: v - pt, v1: v + pt, top },
    { u0: u + px - pt, u1: u + px + pt, v0: v - pt, v1: v + pt, top },
    { ...wall, u0: Math.min(wall.u0, u - px), u1: Math.max(wall.u1, u + px), bottom: y - SIGN_H / 2 },
  ];
}
// Sign placements, shared by build() and the collision volumes so art and solids never drift apart.
const STARTER_SIGN = [0, 2.15, 3 * CELL / 2 + 0.6];
// The Ladle's sign is an overhead gateway over the +z mouth: board bottom ≥ 3.1 m, posts outside the shell
// (|x| = 6.75 > rolled shoulder 6.31) so the whole 12 m mouth stays open for rolling in and out.
const LADLE_SIGN = [0, 3.1 + SIGN_H / 2, LADLE_D / 2 + 2.6];
const LADLE_GATE_POST = LADLE_W / 2 + 0.75;
// Rear power pod on the -z mouth rides an elevated cradle between two pylons outside the shell.
const LADLE_POD = { z: -LADLE_D / 2 - 1.15, bottom: 3.0, h: 0.85, pylonX: LADLE_W / 2 + 0.75 };
const POND_SIGN = [0, 2.4, -POND_D / 2 - 1.6];
// Crusher Row: turned to run parallel to the car stack, out on the clear west flank behind the cars (u = -1.4),
// so neither the stair-step manual line nor the boom rail runs into it. Two-sided (readable from the lane and
// from the approach). [x, y, z, ry]
const CRUSH_SIGN = [-CRUSH_W / 2 - 1.4, 2.8, (CARS[0].v0 + CARS.at(-1).v1) / 2 - CRUSH_D / 2, Math.PI / 2];
const SPUR_SIGN = [-1.4, 4.2, 1.2];

function signBoard(g, index, x, y, z, ry = 0, both = false, po = SIGN_W * SIGN_POST) {
  const h = SIGN_H, w = SIGN_W;
  // board-local +x (along the sign) and +z (front face normal), turned by ry
  const ax = Math.cos(ry), az = -Math.sin(ry), nx = Math.sin(ry), nz = Math.cos(ry);
  // Wide gantry: posts stand outside the board, so header + sill beams carry it across.
  if (po > w / 2) for (const dy of [h / 2 - .1, -h / 2 + .1]) add(g, new THREE.BoxGeometry(2 * po, .2, .2), M.navy, x, y + dy, z - nz * .14, 0, ry, 0);
  add(g, new THREE.BoxGeometry(0.2, y + h / 2, 0.2), M.navy, x - ax * po, (y + h / 2) / 2, z - az * po, 0, ry, 0);
  add(g, new THREE.BoxGeometry(0.2, y + h / 2, 0.2), M.navy, x + ax * po, (y + h / 2) / 2, z + az * po, 0, ry, 0);
  add(g, new THREE.BoxGeometry(w, h, 0.16), M.ink, x, y, z, 0, ry, 0);
  const geo = new THREE.PlaneGeometry(w - 0.28, h - 0.32);
  const uv = geo.attributes.uv;
  const n = SIGN_LABELS.length;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (index + 1 - uv.getY(i)) / n);
  const m = add(g, geo, signMaterial(), x + nx * 0.1, y, z + nz * 0.1, 0, ry, 0);
  m.castShadow = false; m.userData.noOutline = true;
  if (both) {
    const back = add(g, geo.clone(), signMaterial(), x - nx * 0.1, y, z - nz * 0.1, 0, ry + Math.PI, 0);
    back.castShadow = false; back.userData.noOutline = true;
  }
}

function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
function addGlow(g, geo, color, x, y, z, rx = 0, ry = 0, rz = 0, k = 1.7) {
  const m = add(g, geo, glow(color, k), x, y, z, rx, ry, rz);
  m.castShadow = false; m.receiveShadow = false; m.userData.noOutline = true;
  return m;
}

/** Merge a kit into the group as one draw on the shared kit cel material (Surface-ID ink). */
function kitDone(g, K) { const m = K.mesh(); if (m) g.add(m); return m; }
/** Rooftop HVAC unit: chamfered casing, louvered side, fan shroud + grille on top. */
function hvac(K, x, y, z, ry = 0, color = P.white) {
  const id = nextInkId(), rot = [0, ry, 0];
  K.add(chamferBox(1.5, .8, 1.0, .12), { color, ink: id, at: [x, y + .4, z], rot });
  K.add(new THREE.BoxGeometry(1.2, .45, .04).translate(0, 0, .52), { color: '#eef1f8', trim: 'louver', scale: .5, ink: id, at: [x, y + .38, z], rot });
  K.add(new THREE.CylinderGeometry(.36, .36, .12, 16).translate(.3, .86, 0), { color: P.slateD, at: [x, y, z], rot });
  K.add(new THREE.CylinderGeometry(.3, .3, .02, 16).translate(.3, .93, 0), { color: P.cream, trim: 'grille', scale: .5, at: [x, y, z], rot });
}
/** Satellite dish on a short mast. */
function dish(K, x, y, z, ry = 0) {
  K.add(new THREE.CylinderGeometry(.06, .06, .7, 8), { color: P.slateD, at: [x, y + .35, z] });
  const d = lathe([[.02, 0], [.3, .05], [.55, .2], [.58, .22]], 18); d.rotateX(-1.0); d.rotateY(ry);
  K.add(d, { color: P.white, at: [x, y + .75, z] });
}

function localPt(def, u, v, y) {
  return new THREE.Vector3(u - def.fw * CELL / 2, y, v - def.fd * CELL / 2);
}

function grindTubes(g, def, mat = M.chrome, radius = 0.07) {
  const geos = [];
  for (const p of def.grind ?? []) for (let k = 1; k < p.pts.length; k++) {
    const [u0, v0, y0] = p.pts[k - 1], [u1, v1, y1] = p.pts[k];
    const a = localPt(def, u0, v0, y0), b = localPt(def, u1, v1, y1);
    if (a.distanceTo(b) < 0.001) continue;
    geos.push(railSegmentGeometry(a, b, radius));
  }
  if (!geos.length) return;
  const m = new THREE.Mesh(mergeGeometries(geos), mat); geos.forEach(x => x.dispose());
  m.castShadow = true; g.add(m);
}

// ---------- The Ladle: white-and-coral half-pipe monument ----------
export function ladleH(u, v) {
  const x = Math.abs(u - LADLE_W / 2), inner = LADLE_W / 2 - LADLE_R;
  if (x <= inner) return 0;
  const t = Math.min(LADLE_R, x - inner);
  return Math.min(LADLE_LIP, LADLE_R - Math.sqrt(Math.max(0, LADLE_R ** 2 - t ** 2)));
}

// Arc samples and analytic normals keep the half-pipe smooth right up to vertical.
function ladleProfile(radius = LADLE_R) {
  const points = [], inner = LADLE_W / 2 - LADLE_R, n = 128;
  for (const side of [-1, 1]) for (let k = 0; k <= n; k++) {
    const a = (side < 0 ? n - k : k) / n * Math.PI / 2;
    points.push({ x: side * (inner + radius * Math.sin(a)), y: LADLE_LIP - radius * Math.cos(a), nx: -side * Math.sin(a), ny: Math.cos(a), arc: a * radius });
  }
  return points;
}
function ladleSurface(profile, outside = false) {
  const pos = [], uv = [], normals = [], idx = [], hd = LADLE_D / 2;
  for (const p of profile) for (const z of [-hd, hd]) {
    pos.push(p.x, p.y, z); uv.push((p.x + p.arc * .25) * .2, (z + hd) * .2);
    normals.push(p.nx * (outside ? -1 : 1), p.ny * (outside ? -1 : 1), 0);
  }
  for (let k = 0; k < profile.length - 1; k++) {
    const a = k * 2, b = a + 2, c = a + 1, d = b + 1;
    idx.push(...(outside ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  return geo;
}
function ladleEnd(inner, outer, z, flip) {
  const pos = [], uv = [], idx = [];
  for (let k = 0; k < inner.length; k++) {
    for (const p of [inner[k], outer[k]]) { pos.push(p.x, p.y, z); uv.push(p.x * .2, p.y * .2); }
  }
  for (let k = 0; k < inner.length - 1; k++) {
    const a = k * 2, b = a + 2, c = a + 1, d = b + 1;
    idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
/** Thin bands that wrap the outside of the U (proud of the shell by a few cm). */
function ladleBands(zs, half, radius) {
  const geos = zs.map(z => {
    const geo = ladleSurface(ladleProfile(radius), true), pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setZ(k, z + (k % 2 ? half : -half));
    return geo;
  });
  const merged = mergeGeometries(geos); geos.forEach(geo => geo.dispose());
  return merged;
}

// Interior skin: clean white panels with a bold coral centre band and cobalt/cyan end bands.
// uv.y spans (z + hd) * .2 = 0..4 over the length, so repeat.y = .25 maps the whole ramp once.
function ladleInteriorTex() {
  return canvasTex('ladle-in', 256, 1024, (g, W, H) => {
    g.fillStyle = P.white; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(127,143,176,.28)';
    for (const x of [0, W / 2]) g.fillRect(x, 0, 3, H);
    for (let y = 0; y < H; y += H / 8) g.fillRect(0, y, W, 2);
    const band = (f0, f1, c) => { g.fillStyle = c; g.fillRect(0, f0 * H, W, (f1 - f0) * H); };
    band(0.425, 0.575, P.coral);
    band(0.405, 0.415, P.yellow); band(0.585, 0.595, P.yellow);
    band(0.455, 0.462, P.white); band(0.538, 0.545, P.white);
    for (const f of [0.1, 0.86]) { band(f, f + 0.035, P.cobalt); band(f + 0.045, f + 0.053, P.cyan); band(f - 0.018, f - 0.01, P.cyan); }
  }, { repeat: [1, 0.25] });
}
function ladleEndTex() {
  return canvasTex('ladle-end', 512, 512, (g, S) => {
    g.fillStyle = P.white; g.fillRect(0, 0, S, S);
    diagStripes(g, S, [
      { at: 120, width: 110, color: P.coral },
      { at: 226, width: 40, color: P.yellow },
      { at: 290, width: 24, color: P.cobalt },
      { at: 330, width: 10, color: P.ink },
    ]);
  });
}

let ladleInterior, ladleEndMat;
function buildLadle(def) {
  const g = new THREE.Group(), hw = LADLE_W / 2, hd = LADLE_D / 2;
  const inner = ladleProfile(), outer = ladleProfile(LADLE_R + .18);
  ladleInterior ??= toon(0xffffff, { map: ladleInteriorTex(), grime: 0.05 });
  ladleEndMat ??= toon(0xffffff, { map: ladleEndTex(), grime: 0.04 });
  const skin = add(g, ladleSurface(inner), ladleInterior, 0, 0, 0);
  skin.name = 'Ladle smooth interior'; skin.userData.ladleInterior = true;
  add(g, ladleSurface(outer, true), M.white, 0, 0, 0);
  // Bold coral hoops with cobalt pinstripes wrap the white shell.
  add(g, ladleBands([-7.2, 0, 7.2], .45, LADLE_R + .22), M.coral, 0, 0, 0);
  add(g, ladleBands([-7.2 - .72, -7.2 + .72, -.72, .72, 7.2 - .72, 7.2 + .72], .07, LADLE_R + .21), M.cobalt, 0, 0, 0);
  add(g, ladleEnd(inner, outer, -hd, false), ladleEndMat, 0, 0, 0);
  add(g, ladleEnd(inner, outer, hd, true), ladleEndMat, 0, 0, 0);
  // Coral rolled shoulders with cyan LED studs and a glowing rim strip outside the coping.
  const studs = [];
  for (const x of [-hw - .13, hw + .13]) {
    const a = new THREE.Vector3(x, LADLE_LIP - .05, -hd), b = new THREE.Vector3(x, LADLE_LIP - .05, hd);
    add(g, railSegmentGeometry(a, b, .18), M.coral, 0, 0, 0);
    for (let k = 0; k < 12; k++) studs.push(new THREE.CylinderGeometry(.05, .05, .07, 6).translate(x, LADLE_LIP + .12, -hd + .7 + k * (LADLE_D - 1.4) / 11));
    const sx = x + Math.sign(x) * .2;
    addGlow(g, new THREE.BoxGeometry(.04, .07, LADLE_D - .3), P.cyan, sx, LADLE_LIP - .1, 0);
    addGlow(g, new THREE.BoxGeometry(.04, .05, LADLE_D - .3), P.coral, sx, LADLE_LIP - .32, 0, 0, 0, 0, 1.5);
  }
  addGlow(g, mergeGeometries(studs), P.cyan, 0, 0, 0); studs.forEach(s => s.dispose());
  grindTubes(g, def, M.chrome, .1);
  // Flush entry decks sit on the existing flat floor; service ladders stay outside the skate surface.
  for (const side of [-1, 1]) {
    const z = side * (hd - .55), x = side * (hw + .24);
    add(g, new THREE.BoxGeometry(3.8, .035, 1.1), M.slate, 0, .0175, z);
    add(g, new THREE.BoxGeometry(3.8, .012, .12), M.yellow, 0, .041, z - side * .48);
    for (const dz of [-.3, .3]) add(g, new THREE.CylinderGeometry(.045, .045, LADLE_LIP + .35, 8), M.slateD, x, (LADLE_LIP + .35) / 2, z + dz);
    for (let k = 0; k < 11; k++) add(g, new THREE.CylinderGeometry(.035, .035, .6, 8), M.yellow, x, .18 + k * .32, z, Math.PI / 2);
    // A small cantilevered maintenance landing on each end of the rolled rim.
    add(g, new THREE.BoxGeometry(.6, .12, 1.1), M.slate, x + side * .24, LADLE_LIP - .06, z);
  }
  // Rear power pod + nozzle, slung overhead on a cradle between two monument pylons with glowing tips. Everything
  // below LADLE_POD.bottom (3.0 m) is open, and the pylons stand outside the shell, so the -z mouth rolls clean.
  const podZ = LADLE_POD.z, podY = LADLE_POD.bottom + .2 + LADLE_POD.h / 2, px = LADLE_POD.pylonX;
  add(g, new THREE.BoxGeometry(3.2, LADLE_POD.h, 1.9), M.white, 0, podY, podZ);
  add(g, new THREE.BoxGeometry(3.24, .2, 1.94), M.coral, 0, podY + .2, podZ);
  add(g, new THREE.CylinderGeometry(.35, 1.05, 2.4, 8), M.cobalt, 0, podY + .55, -hd - 2.2, 0, 0, Math.PI / 2);
  addGlow(g, new THREE.CylinderGeometry(.28, .28, .05, 12), P.cyan, -1.23, podY + .55, -hd - 2.2, 0, 0, Math.PI / 2);
  // Cradle: two cross girders (underside at 3.0 m) spanning pylon to pylon, the pod and nozzle sit on top.
  for (const dz of [-.75, .75, -1.75]) add(g, new THREE.BoxGeometry(2 * px + .4, .2, .3), M.navy, 0, LADLE_POD.bottom + .1, podZ + dz);
  for (const x of [-px, px]) {
    add(g, new THREE.BoxGeometry(.3, .2, 2.85), M.navy, x, LADLE_POD.bottom + .1, podZ - .475);
    add(g, new THREE.BoxGeometry(.62, .5, .62), M.slateD, x, .25, podZ);
    add(g, new THREE.BoxGeometry(.46, 5.6, .46), M.white, x, 3.3, podZ);
    add(g, new THREE.BoxGeometry(.5, .5, .5), M.coral, x, 4.6, podZ);
    add(g, new THREE.BoxGeometry(.5, .14, .5), M.yellow, x, 5.0, podZ);
    addGlow(g, new THREE.BoxGeometry(.5, .4, .5), P.cyan, x, 6.3, podZ);
  }
  // Power-pod detail: rooftop HVAC + dish, chamfered pylon crowns, feed pipes into the shell.
  const K = new Kit();
  hvac(K, -.7, podY + LADLE_POD.h / 2, podZ, 0, P.cream);
  dish(K, .95, podY + LADLE_POD.h / 2, podZ + .3, 0.6);
  for (const x of [-2.6, 2.6]) {
    K.add(chamferBox(.72, .34, .72, .16), { color: P.cobalt, at: [x, 5.82, podZ] });
    K.add(tiers([[.16, .5], [.08, .9]], 8), { color: P.slateD, at: [x, 6.5, podZ] });
  }
  // Feed pipes run overhead from the pod out to the pylons, then down their outer faces (never into the lane).
  for (const [s, r, dz, col] of [[-1, .14, .6, P.slate], [1, .14, .6, P.slate], [1, .1, -.6, P.yellow]]) {
    const y = podY + .1;
    K.add(sweep([[s * 1.6, y, podZ + dz], [s * (px - .3), y, podZ + dz], [s * (px + .35), y - .4, podZ + dz], [s * (px + .35), .3, podZ + dz]], r, 10), { color: col });
  }
  for (const s of [-1, 1]) K.add(new THREE.CylinderGeometry(.2, .2, .1, 12).rotateZ(Math.PI / 2), { color: P.coral, at: [s * 1.62, podY + .1, podZ + .6] });
  kitDone(g, K);
  signBoard(g, 1, ...LADLE_SIGN, 0, true, LADLE_GATE_POST);
  return g;
}

/** Rear pod collision: two pylons outside the shell + the cradle/pod/nozzle as a raised slab (3.0 m clear below). */
function ladlePodSolids() {
  const cu = LADLE_W / 2, v = LADLE_POD.z + LADLE_D / 2, px = LADLE_POD.pylonX, pt = .5;
  const top = LADLE_POD.bottom + 2.25; // nozzle crown / dish tip
  return [
    { u0: cu - px - pt, u1: cu - px + pt, v0: v - pt, v1: v + pt, top: 6.6 },
    { u0: cu + px - pt, u1: cu + px + pt, v0: v - pt, v1: v + pt, top: 6.6 },
    { u0: cu - px, u1: cu + px, v0: v - 2.15, v1: v + .97, top, bottom: LADLE_POD.bottom },
  ];
}

// ---------- Cooling Pond: tiled sunken plaza bowl ----------
export function kidneyE(u, v) {
  const x = u / POND_W, z = v / POND_D;
  return Math.min(Math.hypot((x - 0.37) / 0.34, (z - 0.48) / 0.42), Math.hypot((x - 0.64) / 0.33, (z - 0.52) / 0.40));
}

export function pondWall(v) { return 1.15 + 1.65 * Math.max(0, Math.min(1, v / POND_D)); }

export function pondH(u, v) {
  const e = kidneyE(u, v), inner = 0.52;
  if (e > 1) return pondDeckH(u, v);
  if (e <= inner) return 0;
  const t = (e - inner) / (1 - inner), wall = pondWall(v);
  return wall * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
}

// Outer pool deck: a flat paver ring at coping height running POND_DECK out (radially from the bowl centre) past
// the rim, then a sheer skirt to the plaza — clipped to the piece footprint. pondBowlMesh draws exactly this ring
// from the same table, and pondH returns its height, so the skater rides / bumps into the padding instead of
// skating through it (it used to be collision-free outside the kidney).
const POND_DECK = 1.15, POND_EDGE = 0.04, POND_RAYS = 360;
let _pondRays = null;
function pondRayTable() {
  if (_pondRays) return _pondRays;
  const cx = POND_W / 2, cz = POND_D / 2;
  _pondRays = Array.from({ length: POND_RAYS + 1 }, (_, k) => {
    const a = k / POND_RAYS * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const [u, v] = rayKidney(a, 1), r = Math.hypot(u - cx, v - cz);
    // distance along the ray to the footprint edge (minus a hair so the skirt stays inside the piece)
    const tx = dx > 1e-6 ? (POND_W - POND_EDGE - cx) / dx : dx < -1e-6 ? (POND_EDGE - cx) / dx : Infinity;
    const tz = dz > 1e-6 ? (POND_D - POND_EDGE - cz) / dz : dz < -1e-6 ? (POND_EDGE - cz) / dz : Infinity;
    const deck = Math.max(0, Math.min(POND_DECK, Math.min(tx, tz) - r));
    return { r, deck, h: pondWall(v) };
  });
  return _pondRays;
}
/** Deck ray sample for angle a (radians), linearly interpolated: { r, deck, h }. */
function pondRayAt(a) {
  const T = pondRayTable(), f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * POND_RAYS, k = Math.floor(f), t = f - k;
  const A = T[k], B = T[Math.min(POND_RAYS, k + 1)];
  return { r: A.r + (B.r - A.r) * t, deck: A.deck + (B.deck - A.deck) * t, h: A.h + (B.h - A.h) * t };
}
function pondDeckH(u, v) {
  const cx = POND_W / 2, cz = POND_D / 2, dx = u - cx, dz = v - cz;
  const ray = pondRayAt(Math.atan2(dz, dx)), r = Math.hypot(dx, dz);
  return r <= ray.r + ray.deck + 1e-3 ? ray.h : 0;
}

/** Smallest r along a ray from the piece center where kidneyE >= eTarget (first exit). */
function rayKidney(a, eTarget) {
  const cx = POND_W / 2, cz = POND_D / 2, dx = Math.cos(a), dz = Math.sin(a);
  const eAt = r => kidneyE(cx + dx * r, cz + dz * r);
  const maxR = Math.hypot(POND_W, POND_D);
  let hi = 0.04;
  while (hi < maxR && eAt(hi) < eTarget) hi *= 1.5;
  let lo = hi / 1.5;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (eAt(mid) < eTarget) lo = mid; else hi = mid;
  }
  const r = (lo + hi) / 2;
  return [cx + dx * r, cz + dz * r];
}

function pondRim(n = 48) {
  return Array.from({ length: n + 1 }, (_, k) => {
    const [u, v] = rayKidney(k / n * Math.PI * 2, 1);
    return [u, v, pondWall(v)];
  });
}

const TILE_M = 0.6, WALL_TEX_M = 16 * TILE_M, PAVER_TEX_M = 2.4;
function tileGrid(g, x0, y0, cols, rows, size, colorAt, grout = '#eefaff', gw = 3) {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = x0 + c * size, y = y0 + r * size;
    g.fillStyle = grout; g.fillRect(x, y, size, size);
    g.fillStyle = colorAt(c, r); g.fillRect(x + gw / 2, y + gw / 2, size - gw, size - gw);
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(x + gw / 2 + 3, y + gw / 2 + 3, size - gw - 6, 4);
  }
}
// Wall: rim at canvas top (cobalt waterline mosaic), sky-blue fading to turquoise down the wall.
function pondWallTex() {
  return canvasTex('pond-wall', 256, 1024, (g, W, H) => {
    const r = rng(41), cell = H / 16;
    const sky = new THREE.Color('#8fd6ea'), deep = new THREE.Color('#2fb0c2');
    tileGrid(g, 0, 0, 4, 16, cell, (c, row) => {
      const col = sky.clone().lerp(deep, Math.min(1, row / 7));
      if (r() < 0.07) col.set(P.turq);
      return col.offsetHSL(0, 0, (r() - 0.5) * 0.06).getStyle();
    });
    // waterline course directly under the coping
    tileGrid(g, 0, 0, 16, 2, 16, () => (r() < 0.2 ? '#4a6cb4' : P.cobalt), '#eef6f8', 2);
    g.fillStyle = P.white; g.fillRect(0, 32, W, 5);
    g.fillStyle = P.yellow; g.fillRect(0, 37, W, 3);
  });
}
function pondFloorTex() {
  return canvasTex('pond-floor', 256, 256, (g) => {
    const r = rng(77);
    tileGrid(g, 0, 0, 4, 4, 64, () => shade(r() < 0.12 ? '#5cc6d2' : '#3bb6c6', (r() - 0.5) * 0.05));
  });
}
function pondDeckTex() {
  return canvasTex('pond-deck', 256, 256, (g) => {
    const r = rng(9);
    tileGrid(g, 0, 0, 2, 2, 128, () => shade(P.white, (r() - 0.5) * 0.04), P.slate, 4);
  });
}

/** Polar bowl: each ring is a lerp of first-hit inner/rim samples so the lip is the coping.
 *  Three meshes: flat floor (planar tile UVs), wall (along-surface tile UVs), outer deck. */
function pondBowlMesh(mats, nAng = 72, nRad = 10) {
  const INNER = 0.52, hw = POND_W / 2, hd = POND_D / 2, cx = POND_W / 2, cz = POND_D / 2;
  const inner = [], rim = [];
  for (let j = 0; j <= nAng; j++) {
    const a = j / nAng * Math.PI * 2;
    inner.push(rayKidney(a, INNER));
    rim.push(rayKidney(a, 1));
  }
  const ring = (j, i) => {
    const t = i / nRad;
    const u = inner[j][0] + (rim[j][0] - inner[j][0]) * t;
    const v = inner[j][1] + (rim[j][1] - inner[j][1]) * t;
    if (t <= 0) return [u, v, 0.04];
    if (t >= 1) return [u, v, pondWall(v)];
    const e = Math.min(1, kidneyE(u, v));
    if (e <= INNER) return [u, v, 0.04];
    const te = (e - INNER) / (1 - INNER);
    return [u, v, pondWall(v) * (1 - Math.sqrt(Math.max(0, 1 - te * te)))];
  };
  const G = [];
  for (let j = 0; j <= nAng; j++) {
    const row = [];
    for (let i = 0; i <= nRad; i++) { const [u, v, y] = ring(j, i); row.push([u - hw, i === 0 ? 0.04 : y, v - hd]); }
    G.push(row);
  }
  let perim = 0;
  for (let j = 0; j < nAng; j++) perim += Math.hypot(rim[j + 1][0] - rim[j][0], rim[j + 1][1] - rim[j][1]);
  const NA = Math.max(4, Math.round(perim / (4 * TILE_M)));
  const ND = Math.max(4, Math.round(perim / PAVER_TEX_M));

  const pos = [], uv = [], idx = [], col = nRad + 1;
  // floor fan
  let fcu = 0, fcv = 0;
  for (let j = 0; j < nAng; j++) { fcu += inner[j][0]; fcv += inner[j][1]; }
  fcu /= nAng; fcv /= nAng;
  const F = 4 * TILE_M;
  pos.push(fcu - hw, 0.04, fcv - hd); uv.push(fcu / F, fcv / F);
  for (let j = 0; j <= nAng; j++) { const p = G[j][0]; pos.push(...p); uv.push((p[0] + hw) / F, (p[2] + hd) / F); }
  for (let j = 0; j < nAng; j++) idx.push(0, 1 + j + 1, 1 + j);
  const floorCount = idx.length;
  // walls, UVs measured along the surface down from the rim so tiles never smear
  const w0 = pos.length / 3;
  for (let j = 0; j <= nAng; j++) {
    const d = new Array(col).fill(0);
    for (let i = nRad - 1; i >= 0; i--) {
      const a = G[j][i], b = G[j][i + 1];
      d[i] = d[i + 1] + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    }
    for (let i = 0; i <= nRad; i++) { pos.push(...G[j][i]); uv.push(j / nAng * NA, 1 - d[i] / WALL_TEX_M); }
  }
  for (let j = 0; j < nAng; j++) for (let i = 0; i < nRad; i++) {
    const a = w0 + j * col + i, b = a + 1, c = w0 + (j + 1) * col + i, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const wallCount = idx.length - floorCount;
  // outer deck + skirt: same ray table as pondH (deck width clipped to the footprint), so visual == collision
  const deck0 = pos.length / 3;
  for (let j = 0; j <= nAng; j++) {
    const [u, v] = rim[j], wall = pondWall(v);
    const ox = u - cx, oz = v - cz, ol = Math.hypot(ox, oz) || 1;
    const DECK = pondRayAt(j / nAng * Math.PI * 2).deck;
    const dx = ox / ol * DECK, dz = oz / ol * DECK, su = j / nAng * ND;
    pos.push(u - hw, wall, v - hd, u + dx - hw, wall, v + dz - hd, u + dx - hw, 0.0, v + dz - hd);
    uv.push(su, 0, su, DECK / PAVER_TEX_M, su, (DECK + wall) / PAVER_TEX_M);
  }
  for (let j = 0; j < nAng; j++) {
    const a = deck0 + j * 3, b = a + 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  // Fix winding once (from the floor centre normal), then split into one mesh per material:
  // piece batching (geometry.js batchMeshes) only keeps single-material meshes.
  const probe = new THREE.BufferGeometry();
  probe.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  probe.setIndex(idx.slice(0, floorCount)); probe.computeVertexNormals();
  if (probe.attributes.normal.getY(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = t; }
  }
  probe.dispose();
  const parts = [[0, floorCount], [floorCount, floorCount + wallCount], [floorCount + wallCount, idx.length]];
  const meshes = parts.map(([a, b], k) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx.slice(a, b)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mats[k]); m.castShadow = true; m.receiveShadow = true;
    return m;
  });
  return { meshes, center: [fcu - hw, fcv - hd] };
}

let pondMats, decalMats;
function pondMaterials() {
  pondMats ??= [
    toon(0xffffff, { map: pondFloorTex(), grime: 0.04, side: THREE.DoubleSide }),
    toon(0xffffff, { map: pondWallTex(), grime: 0.04, side: THREE.DoubleSide }),
    toon(0xffffff, { map: pondDeckTex(), grime: 0.06, side: THREE.DoubleSide }),
  ];
  return pondMats;
}
/** Flat painted floor graphics; polygon offset keeps them crisp on the tiles. */
function decalMat(color) {
  decalMats ??= new Map();
  if (!decalMats.has(color)) {
    const m = toon(color, { noCache: true, grime: 0 });
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
    decalMats.set(color, m);
  }
  return decalMats.get(color);
}

// ---------- Crusher Row: stacked retro-futuristic street pods ----------
export function crushH(u, v) {
  let h = 0;
  for (const c of CARS) if (u >= c.u0 && u <= c.u1 && v >= c.v0 && v <= c.v1) h = Math.max(h, c.h);
  return h;
}

function podMaterial(color) {
  const tex = canvasTex(`pod:${color}`, 256, 256, (g, S) => {
    g.fillStyle = color; g.fillRect(0, 0, S, S);
    g.fillStyle = shade(color, 0.12); g.fillRect(0, 0, S, 22);
    g.fillStyle = P.slateD; g.fillRect(0, S - 34, S, 34);
    g.fillStyle = P.ink; g.fillRect(0, S - 40, S, 6);
    g.fillStyle = P.white; g.fillRect(0, S * 0.6, S, 22);
    // rounded porthole window with cyan glare
    const x = 26, y = 44, w = S - 52, h = 78, r = 30;
    g.fillStyle = P.ink;
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
    g.save(); g.clip();
    g.fillStyle = 'rgba(36,200,240,.7)';
    for (const ox of [40, 70]) { g.beginPath(); g.moveTo(x + ox, y); g.lineTo(x + ox + 22, y); g.lineTo(x + ox - 18, y + h); g.lineTo(x + ox - 40, y + h); g.fill(); }
    g.restore();
    g.fillStyle = P.ink;
    for (let k = 0; k < 5; k++) g.fillRect(36 + k * 16, S * 0.6 + 40, 8, 26);
    g.fillStyle = P.yellow; g.beginPath(); g.arc(S - 52, S * 0.6 + 54, 12, 0, Math.PI * 2); g.fill();
  }, { wrap: false });
  return toon(0xffffff, { map: tex, grime: 0.05 });
}
const POD_COLORS = [[P.coral], [P.yellow], [P.navy, P.cyan], [P.slate, P.turq], [P.grey, P.coral]];

function rotBox(u, v, cx, cz, w, d, ang, h) {
  const du = u - cx, dv = v - cz, c = Math.cos(-ang), s = Math.sin(-ang);
  const lu = du * c - dv * s, lv = du * s + dv * c;
  return Math.abs(lu) < w / 2 && Math.abs(lv) < d / 2 ? h : 0;
}

// ---------- The Spur: cyber-transit guideway ----------
const kickLen = 2 * CELL;
const spurKick = v => 1.35 * Math.pow(Math.max(0, Math.min(kickLen, v - (SPUR_D - kickLen))) / kickLen, 1.7);

export function spurH(u, v) {
  const ramp = u > 6.2 && u < SPUR_W - 0.15 && v < 7.5 ? Math.min(CAR_Y, v / 7.5 * CAR_Y) : 0;
  const kick = u > 0.4 && u < 5.4 ? spurKick(v) : 0;
  return Math.max(ramp, kick, ...SPUR_CARS.map(c => rotBox(u, v, c.u, c.v, CAR_HULL_W, CAR_HULL_LEN, c.ang, CAR_Y)));
}

function roofEdges(cx, cz, w, d, ang, y) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lu, lv) => [cx + lu * c - lv * s, cz + lu * s + lv * c, y];
  return [
    path([pt(-w / 2, -d / 2), pt(-w / 2, d / 2)], 'ledge'),
    path([pt(w / 2, -d / 2), pt(w / 2, d / 2)], 'ledge'),
  ];
}

function trackPts(u) {
  const n = 19, pts = [];
  for (let k = 0; k < n; k++) pts.push([u, k * (SPUR_D - kickLen) / (n - 1), TRACK_Y]);
  return pts;
}

/** Transit-car livery as horizontal bands so it reads on every box face. */
function liveryMaterial(main, accent) {
  const tex = canvasTex(`livery:${main}:${accent}`, 512, 256, (g, W, H) => {
    const band = (f0, f1, c) => { g.fillStyle = c; g.fillRect(0, H * (1 - f1), W, H * (f1 - f0)); };
    band(0, 1, P.white);
    band(0, 0.1, P.slateD);
    band(0.1, 0.13, P.ink);
    band(0.3, 0.44, main);
    band(0.44, 0.47, accent);
    // window strip with mullions + glare
    band(0.5, 0.78, P.ink);
    g.save(); g.beginPath(); g.rect(0, H * 0.22, W, H * 0.28); g.clip();
    g.fillStyle = 'rgba(36,200,240,.65)';
    for (let x = 0; x < W; x += 128) { g.beginPath(); g.moveTo(x + 30, H * 0.22); g.lineTo(x + 58, H * 0.22); g.lineTo(x + 26, H * 0.5); g.lineTo(x - 2, H * 0.5); g.fill(); }
    g.restore();
    g.fillStyle = P.white; for (let x = 0; x < W; x += 64) g.fillRect(x, H * 0.22, 6, H * 0.28);
    band(0.82, 0.86, main);
    band(0.86, 0.88, accent);
    // speed chevrons in the lower white field
    g.fillStyle = main;
    for (let x = 24; x < W; x += 170) {
      g.beginPath(); g.moveTo(x, H * 0.75); g.lineTo(x + 26, H * 0.75); g.lineTo(x + 46, H * 0.8); g.lineTo(x + 26, H * 0.85); g.lineTo(x, H * 0.85); g.lineTo(x + 20, H * 0.8); g.fill();
    }
  }, { wrap: false });
  return toon(0xffffff, { map: tex, grime: 0.04 });
}

// ---------- Skyline Spine Transfer: white-and-coral mega-spine under a holographic transfer arch ----------
function skylineDeckTex() {
  return canvasTex('skyline-deck', 256, 1024, (g, W, H) => {
    // v runs 0..SKY_D down the canvas; white panels, slate seams, coral toe bands + an amber crest band.
    g.fillStyle = P.white; g.fillRect(0, 0, W, H);
    const r = rng(31);
    for (let y = 0; y < H; y += 32) { g.fillStyle = shade(P.white, (r() - 0.5) * 0.035); g.fillRect(0, y, W, 32); }
    g.fillStyle = P.slate; for (let y = 0; y < H; y += 64) g.fillRect(0, y, W, 2);
    for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 2, H);
    const vy = (v) => v / SKY_D * H;
    for (const v of [SKY_V - SKY_RUN, SKY_V + SKY_RUN]) { g.fillStyle = P.coral; g.fillRect(0, vy(v) - 10, W, 20); g.fillStyle = P.navy; g.fillRect(0, vy(v) - 13, W, 3); }
    for (const dv of [-1.2, 1.2]) { g.fillStyle = P.coral; g.fillRect(0, vy(SKY_V + dv) - 5, W, 10); }
    g.fillStyle = P.yellow; g.fillRect(0, vy(SKY_V) - 14, W, 28);
    g.fillStyle = P.ink; g.fillRect(0, vy(SKY_V) - 2, W, 4);
  }, { wrap: false });
}
function skylineTitleTex() {
  return canvasTex('skyline-title', 1024, 192, (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(14,20,36,0.82)'; g.fillRect(0, 24, W, H - 48);
    g.fillStyle = P.cyan; g.fillRect(0, 24, W, 8); g.fillRect(0, H - 32, W, 8);
    g.font = `700 112px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = P.coral; g.fillText(SKY_LABEL, W / 2 + 6, H / 2 + 6, W - 60);
    g.fillStyle = '#ffffff'; g.fillText(SKY_LABEL, W / 2, H / 2, W - 60);
  }, { wrap: false });
}
function buildSkylineSpine(def) {
  const g = new THREE.Group(), K = new Kit();
  const wU = SKY_U1 - SKY_U0;
  // Riding surface: analytic profile sampled densely toward the crest, panel texture mapped by (u, v).
  const deckMat = toon(0xffffff, { map: skylineDeckTex(), grime: 0.05, noCache: true });
  const deck = heightField(wU, SKY_D, (u, v) => skylineSpineH(u + SKY_U0, v), 8, 120, deckMat);
  const uv = deck.geometry.attributes.uv, pos = deck.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + wU / 2) / wU, 1 - (pos.getZ(i) + SKY_D / 2) / SKY_D);
  deck.position.set((SKY_U0 + SKY_U1) / 2 - SKY_W / 2, 0, 0); g.add(deck);
  grindTubes(g, def, M.chrome, 0.085);
  // Solid slate side walls under both open flanks (outward-facing, so the spine never reads as a hollow shell).
  for (const [su, out] of [[SKY_U0, -1], [SKY_U1, 1]]) {
    const shape = new THREE.Shape(), n = 96, sx = (v) => out > 0 ? -(v - SKY_D / 2) : v - SKY_D / 2;
    shape.moveTo(sx(SKY_V - SKY_RUN), 0);
    for (let k = 0; k <= n; k++) { const v = SKY_V - SKY_RUN + 2 * SKY_RUN * k / n; shape.lineTo(sx(v), skylineSpineH(SKY_W / 2, v)); }
    shape.lineTo(sx(SKY_V + SKY_RUN), 0);
    const wall = new THREE.ShapeGeometry(shape); wall.rotateY(out * Math.PI / 2); wall.translate(su - SKY_W / 2 + out * 0.005, 0, 0);
    K.add(wall, { color: P.slate });
  }
  // Side girders: slate fascia following the profile + coral truss diagonals on both open flanks.
  const L = (u, v, y) => [u - SKY_W / 2, y, v - SKY_D / 2];
  for (const su of [SKY_U0 - 0.06, SKY_U1 + 0.06]) {
    const id = nextInkId();
    for (let k = 0; k < 24; k++) {
      const va = SKY_V - SKY_RUN + (2 * SKY_RUN) * k / 24, vb = SKY_V - SKY_RUN + (2 * SKY_RUN) * (k + 1) / 24;
      const ha = skylineSpineH(SKY_W / 2, va), hb = skylineSpineH(SKY_W / 2, vb), len = Math.hypot(vb - va, hb - ha);
      K.add(new THREE.BoxGeometry(0.12, 0.22, len + 0.02), { color: P.slateD, ink: id, at: L(su, (va + vb) / 2, (ha + hb) / 2 - 0.1), rot: [-Math.atan2(hb - ha, vb - va), 0, 0] });
    }
    for (let k = 1; k < 8; k++) {
      const v = SKY_V - SKY_RUN + 2 * SKY_RUN * k / 8, h = skylineSpineH(SKY_W / 2, v);
      if (h < 0.5) continue;
      K.add(new THREE.BoxGeometry(0.09, h - 0.25, 0.09), { color: P.white, ink: id, at: L(su, v, (h - 0.25) / 2) });
      const len = Math.hypot(h - 0.3, 2 * SKY_RUN / 8);
      K.add(new THREE.BoxGeometry(0.06, len, 0.06), { color: P.coral, ink: id, at: L(su, v + (v < SKY_V ? 1 : -1) * SKY_RUN / 8, (h - 0.3) / 2), rot: [(v < SKY_V ? 1 : -1) * Math.atan2(2 * SKY_RUN / 8, h - 0.3), 0, 0] });
    }
  }
  // Toe plates + run-up chevrons on both approaches.
  for (const v of [SKY_V - SKY_RUN, SKY_V + SKY_RUN]) K.add(new THREE.BoxGeometry(wU, 0.03, 0.22), { color: P.navy, at: L(SKY_W / 2, v, 0.015) });
  for (const [v, dir] of [[0.3, 1], [SKY_D - 0.3, -1]]) for (const du of [-2.2, 0, 2.2]) {
    for (const s of [-1, 1]) {
      const m = addGlow(g, new THREE.BoxGeometry(0.62, 0.02, 0.13), P.coral, du + s * 0.22, 0.012, v - SKY_D / 2, 0, s * dir * 0.62, 0, 1.4);
      m.receiveShadow = false;
    }
  }
  // Twin pillars (solid in the height field) carrying the holographic Transfer Arch 2.4 m over the crest.
  const archR = (SKY_PILLARS[1].u - SKY_PILLARS[0].u) / 2, archY0 = SKYLINE.archY - archR;
  for (const p of SKY_PILLARS) {
    const id = nextInkId(), [x, , z] = L(p.u, p.v, 0);
    K.add(chamferBox(0.6, archY0 + 0.4, 0.6, 0.08), { color: P.white, ink: id, at: [x, (archY0 + 0.4) / 2, z] });
    for (const y of [0.5, 2.0, 3.5]) K.add(new THREE.BoxGeometry(0.64, 0.14, 0.64), { color: P.coral, ink: id, at: [x, y, z] });
    K.add(new THREE.BoxGeometry(0.7, 0.18, 0.7), { color: P.navy, ink: id, at: [x, 0.09, z] });
    for (const y of [1.25, 2.75]) addGlow(g, new THREE.BoxGeometry(0.62, 0.05, 0.62), P.cyan, x, y, z, 0, 0, 0, 1.5);
  }
  if (archY0 > 0.05) for (const p of SKY_PILLARS) { const [x, , z] = L(p.u, p.v, 0); K.add(new THREE.CylinderGeometry(0.16, 0.2, archY0, 10), { color: P.slate, at: [x, archY0 / 2, z] }); }
  K.add(new THREE.TorusGeometry(archR + 0.16, 0.09, 8, 48, Math.PI), { color: P.white, at: [0, archY0, 0] });
  addGlow(g, new THREE.TorusGeometry(archR, 0.07, 8, 56, Math.PI), P.cyan, 0, archY0, 0, 0, 0, 0, 2.0);
  addGlow(g, new THREE.TorusGeometry(archR - 0.22, 0.035, 6, 56, Math.PI), P.yellow, 0, archY0, 0, 0, 0, 0, 1.6);
  // Hanging Transfer Ring: fly through it over the crest.
  const ring = SKYLINE.ring, [rx, , rz] = L(ring.u, SKY_V, 0);
  addGlow(g, new THREE.TorusGeometry(ring.r, 0.07, 8, 40), P.yellow, rx, ring.y, rz, 0, 0, 0, 2.1);
  addGlow(g, new THREE.TorusGeometry(ring.r - 0.16, 0.03, 6, 40), P.cyan, rx, ring.y, rz, 0, 0, 0, 1.8);
  K.add(new THREE.TorusGeometry(ring.r + 0.1, 0.045, 6, 40), { color: P.white, at: [rx, ring.y, rz] });
  for (const du of [-0.55, 0.55]) K.add(new THREE.CylinderGeometry(0.02, 0.02, SKYLINE.archY - ring.y - ring.r * 0.8, 6), { color: P.slateD, at: [rx + du, (SKYLINE.archY + ring.y + ring.r * 0.8) / 2, rz] });
  // Title plate riding on top of the arch (both faces).
  const title = new THREE.MeshBasicMaterial({ map: skylineTitleTex(), transparent: true, toneMapped: false, side: THREE.DoubleSide });
  const plate = add(g, new THREE.PlaneGeometry(4.4, 0.82), title, 0, SKYLINE.archY + 0.75, 0);
  plate.castShadow = false; plate.receiveShadow = false; plate.userData.noOutline = true;
  kitDone(g, K);
  return g;
}

export const LANDMARK_PIECES = {
  skylineSpine: {
    name: 'Skyline Spine', fw: 5, fd: 6, category: 'skate', static: true, vert: true,
    blurb: 'Mega-spine under a holographic transfer arch. Pop the crest and land the far side for a Skyline Spine Transfer.',
    height: (u, v) => skylineSpineH(u, v),
    skyline: SKYLINE,
    grind: [path([[SKY_U0 + 0.1, SKY_V, SKY_CREST], [SKY_U1 - 0.1, SKY_V, SKY_CREST]], 'coping')],
    build() { return buildSkylineSpine(this); },
  },
  starterSpot: {
    name: 'Dock Manual', fw: 2, fd: 3, category: 'skate', static: true,
    blurb: 'Low pad and a tiny ledge — the first line off spawn.',
    height: (u, v) => u >= 2 * CELL - 0.55 ? 0.55 : 0.32,
    // DOCK LEDGE billboard stands just behind the pad's south nose (clear of the bollards + perimeter grind).
    solids: signSolids(2, 3, ...STARTER_SIGN),
    grind: [
      path([[0.08, 0.08, 0.32], [2 * CELL - 0.62, 0.08, 0.32], [2 * CELL - 0.62, 3 * CELL - 0.08, 0.32], [0.08, 3 * CELL - 0.08, 0.32], [0.08, 0.08, 0.32]]),
      path([[2 * CELL - 0.08, 0.08, 0.55], [2 * CELL - 0.08, 3 * CELL - 0.08, 0.55]]),
    ],
    build() {
      const g = new THREE.Group(), def = LANDMARK_PIECES.starterSpot;
      add(g, new THREE.BoxGeometry(2 * CELL - 0.55, 0.32, 3 * CELL), M.concrete, -0.275, 0.16, 0);
      add(g, new THREE.BoxGeometry(0.55, 0.55, 3 * CELL), M.cream, CELL - 0.275, 0.275, 0);
      add(g, new THREE.BoxGeometry(0.57, 0.1, 3 * CELL + 0.02), M.navy, CELL - 0.275, 0.12, 0);
      grindTubes(g, def, M.chrome, 0.04);
      // Pad trim: tread-plate nosing on the low pad front, glowing kick strip, end bollards.
      const K = new Kit();
      K.add(new THREE.BoxGeometry(2 * CELL - 0.6, 0.05, 0.3), { color: P.cream, trim: 'tread', scale: .5, at: [-0.3, 0.3, -1.5 * CELL + 0.16] });
      K.add(new THREE.BoxGeometry(0.05, 0.06, 3 * CELL - 0.4), { color: P.coral, at: [CELL - 0.58, 0.42, 0] });
      for (const z of [-1.5 * CELL - .35, 1.5 * CELL + .35]) {
        K.add(chamferBox(.26, .8, .26, .07), { color: P.yellow, at: [CELL - .27, .4, z] });
        K.add(new THREE.BoxGeometry(.27, .08, .27), { color: P.ink, at: [CELL - .27, .62, z] });
      }
      kitDone(g, K);
      signBoard(g, 0, ...STARTER_SIGN, 0, true);
      return g;
    },
  },
  ladle: {
    name: 'The Ladle', fw: 6, fd: 10, category: 'skate', static: true, vert: true, wallride: true,
    blurb: 'Cracked steel half-pipe. Vert walls, coping on both lips.',
    height: (u, v) => ladleH(u, v),
    solids: [
      ...signSolids(6, 10, ...LADLE_SIGN, true, false, LADLE_GATE_POST),
      ...ladlePodSolids(),
    ],
    grind: [
      path([[0.1, 0.2, LADLE_LIP], [0.1, LADLE_D - 0.2, LADLE_LIP]], 'coping'),
      path([[LADLE_W - 0.1, 0.2, LADLE_LIP], [LADLE_W - 0.1, LADLE_D - 0.2, LADLE_LIP]], 'coping'),
    ],
    build() { return buildLadle(this); },
  },
  coolingPond: {
    name: 'Cooling Pond', fw: 10, fd: 8, category: 'skate', static: true, vert: true,
    blurb: 'Drained kidney bowl. Shallow to deep, coping all around, a raised paver deck to carve off.',
    height: (u, v) => pondH(u, v),
    solids: signSolids(10, 8, ...POND_SIGN),
    grind: [
      path(pondRim(), 'coping'),
      // (the unsupported coral pipe that floated over the deep end is gone)
    ],
    build() {
      const g = new THREE.Group(), def = LANDMARK_PIECES.coolingPond;
      const { meshes, center } = pondBowlMesh(pondMaterials());
      for (const m of meshes) g.add(m);
      // Painted target on the flat floor (bowl floor sits at y = 0.04; the decal floats 1.6 cm + polygonOffset).
      const ring = add(g, new THREE.RingGeometry(1.25, 1.6, 48), decalMat(P.yellow), center[0], 0.056, center[1], -Math.PI / 2);
      const dot = add(g, new THREE.CircleGeometry(0.55, 32), decalMat(P.coral), center[0], 0.056, center[1], -Math.PI / 2);
      for (const m of [ring, dot]) { m.castShadow = false; m.userData.noOutline = true; }
      grindTubes(g, { ...def, grind: [def.grind[0]] }, M.yellow, 0.08);
      signBoard(g, 2, ...POND_SIGN);
      add(g, new THREE.BoxGeometry(1.1, 0.18, 0.4), M.white, POND_W / 2 - 1.2, 0.1, -POND_D / 2 + 0.6);
      add(g, new THREE.BoxGeometry(1.12, 0.05, 0.42), M.cobalt, POND_W / 2 - 1.2, 0.03, -POND_D / 2 + 0.6);
      // Corner planters with puffy cel shrubs, a pump-house kiosk with roof HVAC, and lamp masts.
      const K = new Kit();
      for (const [x, z] of [[-POND_W / 2 + .7, -POND_D / 2 + .7], [POND_W / 2 - .7, POND_D / 2 - .7]]) {
        K.add(chamferBox(1.0, .5, 1.0, .18), { color: P.white, at: [x, .25, z] });
        K.add(new THREE.BoxGeometry(1.04, .1, 1.04), { color: P.turq, at: [x, .45, z] });
        const leaf = nextInkId();
        for (const [dx, dy, dz, r] of [[0, .78, 0, .42], [.22, .7, .18, .3], [-.2, .68, -.16, .3], [.05, 1.02, -.05, .26]]) {
          K.add(new THREE.IcosahedronGeometry(r, 1), { color: dy > .9 ? '#9ccf7c' : '#5aa86c', ink: leaf, at: [x + dx, dy, z + dz] });
        }
      }
      const kx = -POND_W / 2 + .75, kz = POND_D / 2 - .85;
      K.add(chamferBox(1.2, 1.9, 1.3, .2), { color: P.turq, at: [kx, .95, kz] });
      K.add(new THREE.BoxGeometry(.9, 1.3, .04), { color: '#eef1f8', trim: 'shutter', scale: .5, at: [kx, .75, kz - .67] });
      K.add(new THREE.BoxGeometry(1.5, .12, 1.6), { color: P.white, at: [kx, 1.96, kz] });
      K.add(new THREE.BoxGeometry(1.5, .06, .3), { color: P.yellow, at: [kx, 1.88, kz - .82] });
      hvac(K, kx, 2.02, kz, Math.PI / 2, P.cream);
      for (const [x, z] of [[POND_W / 2 - .45, -POND_D / 2 + .45], [-POND_W / 2 + .45, -POND_D / 2 + .45]]) {
        K.add(new THREE.CylinderGeometry(.07, .1, 4.2, 8), { color: P.white, at: [x, 2.1, z] });
        K.add(new THREE.BoxGeometry(.9, .14, .3), { color: P.slateD, at: [x + Math.sign(-x) * .35, 4.2, z] });
        K.add(new THREE.BoxGeometry(.7, .05, .22), { color: P.cyan, glow: 1.5, at: [x + Math.sign(-x) * .4, 4.11, z] });
      }
      kitDone(g, K);
      return g;
    },
  },
  crusherRow: {
    name: 'Crusher Row', fw: 8, fd: 10, category: 'skate', static: true, yields: 'scrap',
    blurb: 'Cubed cars for manuals, a fallen crane boom for a long slope grind.',
    height: (u, v) => crushH(u, v),
    solids: signSolids(8, 10, CRUSH_SIGN[0], CRUSH_SIGN[1], CRUSH_SIGN[2], false, true),
    grind: [path([[BOOM.u0, BOOM.v0, BOOM.y0], [BOOM.u1, BOOM.v1, BOOM.y1]], 'rail')],
    build() {
      const g = new THREE.Group(), def = LANDMARK_PIECES.crusherRow, K = new Kit();
      CARS.forEach((c, i) => {
        const w = c.u1 - c.u0, d = c.v1 - c.v0, x = c.u0 + w / 2 - CRUSH_W / 2, z = c.v0 + d / 2 - CRUSH_D / 2;
        const cols = POD_COLORS[i % POD_COLORS.length], cap = 0.06, body = c.h - cap;
        const layers = cols.length > 1 ? [body * 0.55, body * 0.45] : [body];
        let y = 0;
        layers.forEach((lh, k) => { add(g, new THREE.BoxGeometry(w, lh, d), podMaterial(cols[k]), x, y + lh / 2, z); y += lh; });
        // White roof cap: its top is exactly crushH() so manuals stay flush.
        add(g, new THREE.BoxGeometry(w, cap, d), M.white, x, c.h - cap / 2, z);
        add(g, new THREE.BoxGeometry(w * 0.7, 0.02, 0.1), M.yellow, x, c.h + 0.01, z);   // 2 cm proud of the cap (no z-fight)
        // Crushed-pod detail on the vertical faces only (tops stay flush manual pads).
        const t = Math.min(0.18, c.h * 0.3);
        K.add(new THREE.BoxGeometry(w * 0.9, t, 0.14), { color: P.ink, at: [x, t / 2 + 0.03, z - d / 2 - 0.05] });
        K.add(new THREE.BoxGeometry(w * 0.9, t, 0.14), { color: P.ink, at: [x, t / 2 + 0.03, z + d / 2 + 0.05] });
        for (const s of [-1, 1]) {
          K.add(new THREE.BoxGeometry(0.18, Math.min(0.12, c.h * .2), 0.04), { color: '#fff3c0', glow: 1.5, at: [x + s * w * 0.32, Math.min(c.h - .1, .3), z - d / 2 - 0.13] });
          for (const dz of [-d * .3, d * .3]) K.add(new THREE.CylinderGeometry(.26, .26, .12, 14).rotateZ(Math.PI / 2), { color: P.slateD, at: [x + s * (w / 2 + .03), .24, z + dz] });
        }
      });
      const A = localPt(def, BOOM.u0, BOOM.v0, BOOM.y0), B = localPt(def, BOOM.u1, BOOM.v1, BOOM.y1);
      const boom = new THREE.Mesh(railSegmentGeometry(A, B, 0.16), M.coral);
      boom.castShadow = true; g.add(boom);
      grindTubes(g, def, M.yellow, 0.08);
      // Yellow hazard sleeves along the painted boom.
      const sleeves = [], at = t => A.clone().lerp(B, t);
      for (let k = 0; k < 9; k++) { const t = 0.06 + k * 0.11; sleeves.push(railSegmentGeometry(at(t), at(t + 0.035), 0.175)); }
      const sl = new THREE.Mesh(mergeGeometries(sleeves), M.yellow); sleeves.forEach(s => s.dispose());
      sl.castShadow = true; g.add(sl);
      for (const t of [0.15, 0.5, 0.85]) {
        const x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t, z = A.z + (B.z - A.z) * t;
        add(g, new THREE.BoxGeometry(0.7, 0.08, 0.18), M.cobalt, x, y + 0.12, z);
      }
      addGlow(g, new THREE.SphereGeometry(0.14, 10, 6), P.coral, B.x, B.y + 0.12, B.z);
      // Fallen crane's cab: the boom rests across its roof near the high end.
      const C = A.clone().lerp(B, 0.82), dir = B.clone().sub(A), yaw = Math.atan2(dir.x, dir.z);
      K.add(chamferBox(1.5, 1.9, 1.7, .25), { color: P.white, at: [C.x, .95, C.z], rot: [0, yaw, 0] });
      K.add(new THREE.BoxGeometry(1.2, .55, .05).translate(0, 0, -.86), { color: P.cyan, trim: 'glass', scale: .5, at: [C.x, 1.3, C.z], rot: [0, yaw, 0] });
      K.add(new THREE.BoxGeometry(1.56, .16, 1.76), { color: P.ink, at: [C.x, .08, C.z], rot: [0, yaw, 0] });
      K.add(new THREE.BoxGeometry(1.6, .14, 1.8), { color: P.yellow, at: [C.x, 1.84, C.z], rot: [0, yaw, 0] });
      kitDone(g, K);
      signBoard(g, 3, ...CRUSH_SIGN, true);
      return g;
    },
  },
  theSpur: {
    name: 'The Spur', fw: 6, fd: 18, category: 'skate', static: true,
    blurb: 'Derailed boxcars, double tracks, and a bumper kicker at the stop.',
    height: (u, v) => spurH(u, v),
    solids: signSolids(6, 18, ...SPUR_SIGN, true), // the board spans the tracks: posts solid, board a raised slab
    grind: [
      path(trackPts(1.35), 'rail'), path(trackPts(3.55), 'rail'),
      ...SPUR_CARS.flatMap(c => roofEdges(c.u, c.v, CAR_W, CAR_LEN, c.ang, CAR_Y)),
      path([[0.2, SPUR_D - 0.05, 1.35], [5.2, SPUR_D - 0.05, 1.35]], 'coping'),
    ],
    build() {
      const g = new THREE.Group(), def = LANDMARK_PIECES.theSpur, K = new Kit();
      const ties = [];
      for (let k = 0; k < 34; k++) {
        const z = -SPUR_D / 2 + 0.4 + k * (SPUR_D - kickLen - 0.6) / 33;
        ties.push(new THREE.BoxGeometry(4.6, 0.12, 0.22).translate(-SPUR_W / 2 + 2.45, 0.06, z));
      }
      const tie = new THREE.Mesh(mergeGeometries(ties), M.white); ties.forEach(x => x.dispose());
      tie.castShadow = tie.receiveShadow = true; g.add(tie);
      // Slate guideway beams carry each rail; a cyan maglev strip runs between them.
      const trackLen = SPUR_D - kickLen, trackZ = -SPUR_D / 2 + trackLen / 2;
      for (const u of [1.35, 3.55]) add(g, new THREE.BoxGeometry(0.16, 0.19, trackLen), M.slateD, u - SPUR_W / 2, 0.095, trackZ);
      addGlow(g, new THREE.BoxGeometry(0.14, 0.02, trackLen - 0.2), P.cyan, 2.45 - SPUR_W / 2, 0.13, trackZ);
      grindTubes(g, { ...def, grind: def.grind.slice(0, 2) }, M.chrome, 0.07);
      const car = ({ u: cx, v: cz, ang: yaw }, mat) => {
        // rotBox / roofEdges turn local (u, v) by +yaw in the footprint plane; three.js rotation.y turns the
        // other way, so the mesh takes -yaw to sit exactly on the collision hull and roof grind rails.
        const x = cx - SPUR_W / 2, z = cz - SPUR_D / 2, ang = -yaw;
        const m = add(g, new THREE.BoxGeometry(CAR_W, CAR_Y, CAR_LEN), mat, x, CAR_Y / 2, z, 0, ang, 0);
        add(g, new THREE.BoxGeometry(2.4, 0.08, 8.1), M.white, x, CAR_Y + 0.02, z, 0, ang, 0);
        addGlow(g, new THREE.BoxGeometry(2.34, 0.06, 8.04), P.cyan, x, 0.36, z, 0, ang, 0);
        // Bogies, end ladders and a sliding-door rail on the car body (vertical faces only).
        const rot = [0, ang, 0];
        for (const dz of [-2.8, 2.8]) K.add(new THREE.BoxGeometry(2.0, .3, 1.4).translate(0, 0, dz), { color: P.slateD, at: [x, .15, z], rot });
        for (const s of [-1, 1]) {
          const ld = nextInkId();
          for (const dx of [-.3, .3]) K.add(new THREE.BoxGeometry(.06, 2.6, .06).translate(dx, 0, s * 4.06), { color: P.yellow, ink: ld, at: [x, 1.6, z], rot });
          for (let k = 0; k < 6; k++) K.add(new THREE.BoxGeometry(.6, .05, .05).translate(0, -1.1 + k * .42, s * 4.06), { color: P.yellow, ink: ld, at: [x, 1.6, z], rot });
          K.add(new THREE.BoxGeometry(.05, .1, 3.2).translate(s * 1.18, 0, 0), { color: P.ink, at: [x, 2.55, z], rot });
        }
        return m;
      };
      car(SPUR_CARS[0], liveryMaterial(P.coral, P.yellow));
      car(SPUR_CARS[1], liveryMaterial(P.navy, P.cyan));
      const ramp = heightField(SPUR_W - 6.2, 7.5, (u, v) => Math.min(CAR_Y, v / 7.5 * CAR_Y), 4, 8, M.cream);
      ramp.position.set(3.1, 0, -SPUR_D / 2 + 3.75); g.add(ramp);
      const kick = heightField(5, kickLen, (u, v) => 1.35 * Math.pow(Math.min(1, v / kickLen), 1.7), 4, 8, M.coral);
      kick.position.set(-SPUR_W / 2 + 2.7, 0, SPUR_D / 2 - kickLen / 2); g.add(kick);
      grindTubes(g, { ...def, grind: def.grind.slice(2) }, M.chrome, 0.06);
      signBoard(g, 4, ...SPUR_SIGN);
      for (const x of [-SPUR_W / 2 + 0.4, -SPUR_W / 2 + 5]) {
        add(g, new THREE.BoxGeometry(0.35, 1.6, 0.35), M.yellow, x, 0.8, SPUR_D / 2 - 0.3);
        addGlow(g, new THREE.BoxGeometry(0.36, 0.12, 0.36), P.coral, x, 1.66, SPUR_D / 2 - 0.3);
      }
      // Signal gantry spanning both tracks: I-section posts, a truss beam and lamp heads.
      const gz = -SPUR_D / 2 + 1.2, gx0 = -SPUR_W / 2 + .12, gx1 = -SPUR_W / 2 + 4.85;
      for (const x of [gx0, gx1]) {
        K.add(chamferBox(.24, 4.6, .24, .06), { color: P.white, at: [x, 2.3, gz] });
        K.add(new THREE.BoxGeometry(.4, .2, .4), { color: P.slateD, at: [x, .1, gz] });
      }
      K.add(new THREE.BoxGeometry(gx1 - gx0 + .3, .3, .36), { color: P.navy, at: [(gx0 + gx1) / 2, 4.55, gz] });
      K.add(new THREE.BoxGeometry(gx1 - gx0 - .2, .1, .2), { color: P.cream, trim: 'grate', scale: .5, at: [(gx0 + gx1) / 2, 4.36, gz] });
      for (const [u, col] of [[1.35, P.turq], [3.55, P.coral]]) {
        K.add(chamferBox(.42, .8, .3, .1), { color: P.ink, at: [u - SPUR_W / 2, 4.0, gz] });
        K.add(new THREE.CylinderGeometry(.11, .11, .05, 12).rotateX(Math.PI / 2), { color: col, glow: 2, at: [u - SPUR_W / 2, 4.15, gz - .17] });
        K.add(new THREE.CylinderGeometry(.11, .11, .05, 12).rotateX(Math.PI / 2), { color: P.yellow, glow: 1, at: [u - SPUR_W / 2, 3.85, gz - .17] });
      }
      kitDone(g, K);
      return g;
    },
  },
};
