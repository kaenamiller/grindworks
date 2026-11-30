// Multi-tier open-air waterfront terrain.
//
// Authored as analytic primitives (plateaus, eased ramps, banks, stair sets, a curved roller chute,
// carved bowls, water and boundary berms), baked once into a 0.5 m Float32 heightfield plus kind /
// colour byte grids. heightAt() is bilinear on smooth ground and falls back to the exact analytic
// surface wherever a 0.5 m cell spans more than 0.6 m, so retaining walls stay perfectly vertical
// (and therefore wallrideable / bounce-able by the existing skater wall probes).
import * as THREE from 'three';
import { HALF_W, HALF_H } from '../config.js';

export const KIND = { FLAT: 0, SLOPE: 1, BANK: 2, ROLLER: 3, BOWL: 4, WATER: 5, BERM: 6, STAIRS: 7, PAD: 8 };
const RAMP_KINDS = new Set([KIND.BANK, KIND.ROLLER, KIND.BOWL, KIND.BERM]);

export const WATER_Y = -1.1;       // sea / canal surface
export const SEABED = -3.5;
export const RIM_Y = 18;           // berms climb to this height at the world edge (outer land sits here)
const BERM_W = 16, BERM_START = HALF_W - BERM_W;
const RES = 0.5;                   // bake spacing (m)
const NX = Math.round((HALF_W * 2) / RES) + 1, NZ = Math.round((HALF_H * 2) / RES) + 1;
const CLIFF_SPAN = 0.6;

// ---------- palette (vertex colours, JSR sunny cel) ----------
export const COLORS = [
  '#efe6d4', // 0 harbor plaza concrete
  '#ffd6e4', // 1 spawn overlook (pink slabs)
  '#f1cf9f', // 2 scrap low (sand)
  '#e5b383', // 3 scrap high (rust sand)
  '#cfd7ee', // 4 overpass deck (cool grey)
  '#cbc1ea', // 5 upper foundry (lavender)
  '#a8e5dc', // 6 bowl yard (mint)
  '#ff7aa2', // 7 ramp lane (coral)
  '#ffd624', // 8 lane stripe (yellow)
  '#5ccfff', // 9 bank (cyan)
  '#ff9b3d', // 10 roller chute (orange)
  '#86d8ff', // 11 bowl (sky)
  '#8fdc6a', // 12 berm grass
  '#f6f2ff', // 13 stairs (white)
  '#1d86a6', // 14 seabed
  '#e4f3ff', // 15 factory terrace pad
  '#19e6ff', // 16 pad border (cyan)
  '#f7f4ec', // 17 seawall / quay
];
// retaining-wall colour for the higher side's surface
const WALL_OF = ['#6f6aa8', '#c0578a', '#b0784a', '#a3653d', '#5d6aa6', '#5a4f9c', '#3f8f8c', '#c0476f', '#c0476f',
  '#2f7fb0', '#c0612a', '#3f86b0', '#5f9a48', '#8a86b8', '#145f78', '#5d6aa6', '#5d6aa6', '#8a86b8'];
const CAP = '#ffd624';

// ---------- layout ----------
const P = (id, x0, z0, x1, z1, y, col, kind = KIND.FLAT) => ({ id, x0, z0, x1, z1, y, col, kind });
// later entries win
const PLATEAUS = [
  P('sea', -HALF_W, 118, HALF_W, HALF_H, SEABED, 14, KIND.WATER),
  P('plaza', -40, 0, 60, 118, 0, 0),
  P('overlook', -HALF_W, 40, -58, 110, 3, 1),
  P('scrapLow', -HALF_W, -36, -40, 40, 3, 2),
  P('scrapHigh', -HALF_W, -HALF_H, -40, -36, 6, 3),
  P('overpass', -40, -70, 60, 0, 6, 4),
  P('foundry', -40, -HALF_H, HALF_W, -70, 10, 5),
  P('bowlYard', 60, -70, 150, 118, -3, 6),
  P('bay', 150, -70, HALF_W, 118, SEABED, 14, KIND.WATER),
  P('canal', 60, 20, 72, 116, SEABED, 14, KIND.WATER),
  P('seawallCanal', 72, 18, 74, 116, 0, 17),
  P('seawallNorth', 60, 18, 74, 20, 0, 17),
  P('seawallBay', 148, -70, 150, 118, 0, 17),
  P('seawallSea', 60, 116, 150, 118, 0, 17),
  P('bridge', 56, 74, 76, 86, 0, 17),
  P('pier', 6, 116, 22, 148, 0, 0),
];

// Straight eased ramps. yA at the min coordinate along `axis`, yB at the max.
const R = (id, x0, z0, x1, z1, axis, yA, yB, kind = KIND.SLOPE) => ({ id, x0, z0, x1, z1, axis, yA, yB, kind });
const RAMPS = [
  R('rollIn', -58, 40, -18, 110, 'x', 3, 0),          // spawn overlook → harbor plaza, 7.5%
  R('longClimb', 42, -81, 58, 44, 'z', 10, 0),         // harbor → upper foundry, 8%
  R('deckClimb', 2, -80, 16, -30, 'z', 10, 6),         // overpass deck → foundry, 8%
  R('bridgeDown', 76, 74, 112, 86, 'x', 0, -3),        // drawbridge → sunken bowl yard, 8.3%
  R('scrapBank', -128, -46, -108, -2, 'z', 6, 3),      // scrap low → scrap high, 6.8%
];

// Quadratic banks against walls; `high` names the side that rises.
const B = (id, x0, z0, x1, z1, high, rise) => ({ id, x0, z0, x1, z1, high, rise });
const BANKS = [
  B('harborBank', -38, 0, -14, 8, 'z0', 2.4),          // bank-to-wall under the overpass deck
  B('deckBank', -38, -70, 0, -62, 'z0', 2),            // overpass bank under the foundry wall
  B('yardBank', 62, -70, 104, -61, 'z0', 2.6),         // bowl yard bank under the foundry cliff
];

// Stair sets (1 m treads, 0.5 m risers) descending toward +axis from `top`.
const S = (id, x0, z0, x1, z1, top, bottom) => ({ id, x0, z0, x1, z1, top, bottom });
const STAIRS = [
  S('harborSteps', -10, 0, 6, 12, 6, 0),               // 12-stair down from the overpass deck
  S('scrapSteps', -100, -36, -90, -30, 6, 3),          // 6-stair scrap high → low
];

// Carved bowls (smooth cosine transitions, flat bottom).
const BOWLS = [
  { id: 'yardBowl', cx: 96, cz: -34, rx: 13, rz: 10, depth: 3 },
  { id: 'dockPool', cx: 130, cz: 80, rx: 9, rz: 9, depth: 2.5 },
];

// Curved downhill roller chute: Upper Foundry (+10) → Sunken Bowl Yard (−3), with embankment shoulders.
const SLAG = {
  id: 'slagRun', ctrl: [[132, -84], [134, -50], [128, -16], [112, 10], [92, 24]],
  y0: 10, y1: -3, half: 7, shoulder: 1.0, amp: 0.55, wave: 11,
};

// Flat "Factory Terrace" pads (visual + buildable callouts).
export const PADS = [
  { id: 'harborPad', name: 'HARBOR BUILD PLAZA', x0: -2, z0: 36, x1: 38, z1: 70 },
  { id: 'foundryPad', name: 'UPPER FOUNDRY TERRACE', x0: -28, z0: -140, x1: 44, z1: -88 },
  { id: 'yardPad', name: 'BOWL YARD TERRACE', x0: 80, z0: 92, x1: 140, z1: 112 },
  { id: 'scrapPad', name: 'SCRAP TERRACE', x0: -142, z0: 4, x1: -112, z1: 34 },
  { id: 'deckPad', name: 'OVERPASS DECK', x0: 20, z0: -66, x1: 38, z1: -10 },
];

export const LAYOUT = { PLATEAUS, RAMPS, BANKS, STAIRS, BOWLS, SLAG, PADS };

// ---------- helpers ----------
function ease(t, e = 0.12) {
  // trapezoid velocity profile: linear middle, eased ends, max grade only ~1.14x the average
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const v = 1 / (1 - e);
  if (t < e) return v * t * t / (2 * e);
  if (t > 1 - e) return 1 - v * (1 - t) * (1 - t) / (2 * e);
  return v * (t - e / 2);
}

function catmull(ctrl, step = 1.5) {
  const out = [];
  const pts = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

function prepSlag(s) {
  const pts = catmull(s.ctrl);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const reach = s.half + Math.abs(s.y0 - s.y1) / s.shoulder + 1;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { ...s, pts, acc, len: acc[acc.length - 1], aabb: [x0 - reach, z0 - reach, x1 + reach, z1 + reach] };
}
const SLAG_P = prepSlag(SLAG);

function slagHeight(t) {
  // eased overall descent with a roller wave through the middle
  const base = SLAG_P.y0 + (SLAG_P.y1 - SLAG_P.y0) * ease(t, 0.1);
  const win = t < 0.14 || t > 0.86 ? 0 : Math.sin(Math.PI * (t - 0.14) / 0.72);
  return base + SLAG_P.amp * win * Math.sin((t * SLAG_P.len) * 2 * Math.PI / SLAG_P.wave);
}

function nearestOnSlag(x, z) {
  const { pts, acc } = SLAG_P;
  let best = Infinity, bs = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let u = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    u = Math.max(0, Math.min(1, u));
    const px = ax + dx * u, pz = az + dz * u, d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; bs = acc[i] + Math.sqrt(l2) * u; }
  }
  return { d: Math.sqrt(best), s: bs };
}

const inRect = (r, x, z) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

/**
 * Exact analytic surface. Writes { h, kind, col } into `out` and returns h.
 */
export function evalSurface(x, z, out = {}) {
  let h = 0, kind = KIND.FLAT, col = 0;
  for (const p of PLATEAUS) if (inRect(p, x, z)) { h = p.y; kind = p.kind; col = p.col; }
  // bowls carve the floor first so chutes/shoulders can still ride over them
  for (const b of BOWLS) {
    const u = (x - b.cx) / b.rx, v = (z - b.cz) / b.rz, r = Math.sqrt(u * u + v * v);
    if (r < 1) {
      const f = r < 0.55 ? 1 : 0.5 * (1 + Math.cos(Math.PI * (r - 0.55) / 0.45));
      h -= b.depth * f; kind = KIND.BOWL; col = 11;
    }
  }
  for (const bk of BANKS) if (inRect(bk, x, z)) {
    const t = bk.high === 'z0' ? (bk.z1 - z) / (bk.z1 - bk.z0) : bk.high === 'z1' ? (z - bk.z0) / (bk.z1 - bk.z0)
      : bk.high === 'x0' ? (bk.x1 - x) / (bk.x1 - bk.x0) : (x - bk.x0) / (bk.x1 - bk.x0);
    h += bk.rise * t * t; kind = KIND.BANK; col = 9;
  }
  for (const r of RAMPS) if (inRect(r, x, z)) {
    const a = r.axis === 'x' ? (x - r.x0) / (r.x1 - r.x0) : (z - r.z0) / (r.z1 - r.z0);
    h = r.yA + (r.yB - r.yA) * ease(a);
    kind = r.kind;
    const across = r.axis === 'x' ? Math.min(z - r.z0, r.z1 - z) : Math.min(x - r.x0, r.x1 - x);
    col = across < 1 ? 8 : 7;
  }
  for (const s of STAIRS) if (inRect(s, x, z)) {
    const k = Math.floor(z - s.z0) + 1;
    h = Math.max(s.bottom, s.top - 0.5 * k); kind = KIND.STAIRS; col = 13;
  }
  // slag chute + embankment shoulders (only ever raises the ground)
  const sa = SLAG_P.aabb;
  if (x >= sa[0] && x <= sa[2] && z >= sa[1] && z <= sa[3]) {
    const { d, s } = nearestOnSlag(x, z);
    const t = Math.max(0, Math.min(1, s / SLAG_P.len));
    const top = slagHeight(t);
    if (d <= SLAG_P.half) {
      h = top; kind = KIND.ROLLER; col = d > SLAG_P.half - 1 ? 8 : 10;
    } else {
      const sh = top - (d - SLAG_P.half) * SLAG_P.shoulder;
      if (sh > h) { h = sh; kind = KIND.BANK; col = 9; }
    }
  }
  // pads (flat terraces): recolour only
  if (kind === KIND.FLAT) {
    for (const p of PADS) if (inRect(p, x, z)) {
      const edge = Math.min(x - p.x0, p.x1 - x, z - p.z0, p.z1 - z);
      col = edge < 1 ? 16 : 15; kind = KIND.PAD;
    }
  }
  // boundary berms (north, west, and the foundry's east flank) rising to the outer land
  if (kind !== KIND.WATER) {
    let d = Math.max(-BERM_START - x, -BERM_START - z, z < -70 ? x - BERM_START : -1);
    if (d > 0) {
      const t = Math.min(1, d / BERM_W);
      h = h + (RIM_Y - h) * Math.pow(t, 1.6); kind = KIND.BERM; col = 12;
    }
  }
  out.h = h; out.kind = kind; out.col = col;
  return h;
}

// ---------- bake ----------
export class Terrain {
  constructor() {
    this.res = RES; this.nx = NX; this.nz = NZ;
    this.H = new Float32Array(NX * NZ);
    this.K = new Uint8Array(NX * NZ);
    this.C = new Uint8Array(NX * NZ);
    const o = {};
    for (let j = 0; j < NZ; j++) {
      const z = -HALF_H + j * RES;
      for (let i = 0; i < NX; i++) {
        const x = -HALF_W + i * RES, k = i + j * NX;
        evalSurface(Math.min(x, HALF_W - 1e-3), Math.min(z, HALF_H - 1e-3), o);
        this.H[k] = o.h; this.K[k] = o.kind; this.C[k] = o.col;
      }
    }
    this.layout = LAYOUT;
    this.waterY = WATER_Y;
  }

  /** Fast height: bilinear on smooth ground, exact analytic across cliffs / retaining walls. */
  heightAt(x, z) {
    let fx = (x + HALF_W) / RES, fz = (z + HALF_H) / RES;
    if (fx < 0) fx = 0; else if (fx > NX - 1.001) fx = NX - 1.001;
    if (fz < 0) fz = 0; else if (fz > NZ - 1.001) fz = NZ - 1.001;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = i + j * NX;
    const H = this.H, a = H[k], b = H[k + 1], c = H[k + NX], d = H[k + NX + 1];
    const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
    if (hi - lo > CLIFF_SPAN) return evalSurface(x, z, _o);
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  kindAt(x, z) {
    const i = Math.round((x + HALF_W) / RES), j = Math.round((z + HALF_H) / RES);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return KIND.BERM;
    return this.K[i + j * NX];
  }

  isRampAt(x, z) { return RAMP_KINDS.has(this.kindAt(x, z)); }
  isWaterAt(x, z) { return this.kindAt(x, z) === KIND.WATER; }
  isSlopeAt(x, z) { const k = this.kindAt(x, z); return k === KIND.SLOPE || k === KIND.STAIRS; }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 0.35;
    const h0 = this.heightAt(x, z);
    let hx = this.heightAt(x + e, z) - h0, hz = this.heightAt(x, z + e) - h0;
    if (Math.abs(hx) > CLIFF_SPAN) hx = h0 - this.heightAt(x - e, z);
    if (Math.abs(hz) > CLIFF_SPAN) hz = h0 - this.heightAt(x, z - e);
    return out.set(-hx / e, 1, -hz / e).normalize();
  }
}
const _o = {};

let _terrain = null;
export function getTerrain() {
  if (!_terrain) _terrain = new Terrain();
  return _terrain;
}

// ---------- render mesh ----------
const _cols = COLORS.map(c => new THREE.Color(c));
const _wallCols = WALL_OF.map(c => new THREE.Color(c));
const _cap = new THREE.Color(CAP);

/**
 * Cel terrain mesh in 80 m chunks: greedy-merged flat terraces, smooth-normalled slopes and
 * vertical retaining walls with a yellow cap band. Returns { ground: Group, walls: Group }.
 */
export function buildTerrainMeshes(terrain, { groundMat, wallMat, chunk = 80 } = {}) {
  const ground = new THREE.Group(); ground.name = 'terrain';
  const walls = new THREE.Group(); walls.name = 'terrainWalls';
  const N = HALF_W * 2;            // 1 m quads
  const step = 2;                  // bake nodes per metre
  const H = terrain.H, C = terrain.C, NXb = terrain.nx;
  const node = (ix, iz) => H[ix * step + iz * step * NXb];
  const ctr = (ix, iz) => C[(ix * step + 1) + (iz * step + 1) * NXb];
  const o = {};
  // corner heights for quad (qx, qz), coherent with the quad's own surface across cliffs
  const quadCorners = (qx, qz, out) => {
    const a = node(qx, qz), b = node(qx + 1, qz), c = node(qx, qz + 1), d = node(qx + 1, qz + 1);
    const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
    if (hi - lo <= CLIFF_SPAN) { out[0] = a; out[1] = b; out[2] = c; out[3] = d; return false; }
    const X = qx - HALF_W, Z = qz - HALF_H, e = 0.02;
    const pick = (exact, ix, iz) => { const hi2 = evalSurface(ix, iz, o); return Math.abs(hi2 - exact) < 0.15 ? exact : hi2; };
    out[0] = pick(a, X + e, Z + e); out[1] = pick(b, X + 1 - e, Z + e);
    out[2] = pick(c, X + e, Z + 1 - e); out[3] = pick(d, X + 1 - e, Z + 1 - e);
    return true;
  };
  const tint = (col, qx, qz, outC) => {
    outC.copy(_cols[col]);
    // subtle 4 m slab checker on concrete-ish surfaces
    if (col <= 6 || col === 15 || col === 17) { if (((qx >> 2) + (qz >> 2)) & 1) outC.multiplyScalar(0.965); }
    else if (col === 13 && (qz & 1)) outC.multiplyScalar(0.93);
    return outC;
  };
  const corners = new Float32Array(4);
  const tmpC = new THREE.Color();
  const chunks = N / chunk;
  const hAt = (x, z) => terrain.heightAt(x, z);

  for (let cz = 0; cz < chunks; cz++) for (let cx = 0; cx < chunks; cx++) {
    const pos = [], nor = [], colA = [], uv = [];
    const wpos = [], wnor = [], wcol = [], wuv = [];
    const qx0 = cx * chunk, qz0 = cz * chunk;
    // per-quad info for this chunk (+1 ring for wall checks)
    const W = chunk;
    const flat = new Uint8Array(W * W), qh = new Float32Array(W * W * 4), qc = new Uint8Array(W * W);
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const qx = qx0 + lx, qz = qz0 + lz, k = lx + lz * W;
      quadCorners(qx, qz, corners);
      qh.set(corners, k * 4);
      qc[k] = ctr(qx, qz);
      flat[k] = (Math.abs(corners[0] - corners[1]) < 1e-4 && Math.abs(corners[0] - corners[2]) < 1e-4 && Math.abs(corners[0] - corners[3]) < 1e-4) ? 1 : 0;
    }
    const pushV = (arrP, arrN, arrC, arrU, x, y, z, nx, ny, nz, c, u, v) => {
      arrP.push(x, y, z); arrN.push(nx, ny, nz); arrC.push(c.r, c.g, c.b); arrU.push(u, v);
    };
    // greedy flat rects: same height + same tinted colour
    const used = new Uint8Array(W * W);
    const colKey = (lx, lz) => {
      const k = lx + lz * W, qx = qx0 + lx, qz = qz0 + lz;
      const col = qc[k];
      const alt = (col <= 6 || col === 15 || col === 17) ? (((qx >> 2) + (qz >> 2)) & 1) : (col === 13 ? (qz & 1) : 0);
      return col * 2 + alt;
    };
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const k = lx + lz * W;
      if (used[k] || !flat[k]) continue;
      const h = qh[k * 4], key = colKey(lx, lz);
      let w = 1;
      while (lx + w < W) { const k2 = k + w; if (used[k2] || !flat[k2] || qh[k2 * 4] !== h || colKey(lx + w, lz) !== key) break; w++; }
      let d = 1;
      outer: while (lz + d < W) {
        for (let a = 0; a < w; a++) { const k2 = lx + a + (lz + d) * W; if (used[k2] || !flat[k2] || qh[k2 * 4] !== h || colKey(lx + a, lz + d) !== key) break outer; }
        d++;
      }
      for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) used[lx + a + (lz + b) * W] = 1;
      const X0 = qx0 + lx - HALF_W, Z0 = qz0 + lz - HALF_H, X1 = X0 + w, Z1 = Z0 + d;
      const c = tint(qc[k], qx0 + lx, qz0 + lz, tmpC);
      // two CCW (from above) triangles
      pushV(pos, nor, colA, uv, X0, h, Z0, 0, 1, 0, c, X0 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X0, h, Z1, 0, 1, 0, c, X0 / 8, Z1 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z0, 0, 1, 0, c, X1 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z0, 0, 1, 0, c, X1 / 8, Z0 / 8);
      pushV(pos, nor, colA, uv, X0, h, Z1, 0, 1, 0, c, X0 / 8, Z1 / 8);
      pushV(pos, nor, colA, uv, X1, h, Z1, 0, 1, 0, c, X1 / 8, Z1 / 8);
    }
    // sloped quads with smooth normals
    const nrm = new THREE.Vector3();
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const k = lx + lz * W;
      if (flat[k]) continue;
      const X0 = qx0 + lx - HALF_W, Z0 = qz0 + lz - HALF_H;
      const hs = qh.subarray(k * 4, k * 4 + 4);
      const c = tint(qc[k], qx0 + lx, qz0 + lz, tmpC);
      const vtx = [[X0, Z0, hs[0]], [X1(X0), Z0, hs[1]], [X0, Z0 + 1, hs[2]], [X1(X0), Z0 + 1, hs[3]]];
      const ns = vtx.map(([x, z, y]) => {
        const ix = Math.min(Math.max(x, X0 + 0.05), X0 + 0.95), iz = Math.min(Math.max(z, Z0 + 0.05), Z0 + 0.95);
        let gx = hAt(ix + 0.3, iz) - hAt(ix - 0.3, iz), gz = hAt(ix, iz + 0.3) - hAt(ix, iz - 0.3);
        if (Math.abs(gx) > 1.2 || Math.abs(gz) > 1.2) {
          // fall back to this quad's own face gradient across cliffs
          gx = ((hs[1] - hs[0]) + (hs[3] - hs[2])) * 0.3; gz = ((hs[2] - hs[0]) + (hs[3] - hs[1])) * 0.3;
        }
        nrm.set(-gx / 0.6, 1, -gz / 0.6).normalize();
        return [nrm.x, nrm.y, nrm.z];
      });
      for (const vi of [0, 2, 1, 1, 2, 3]) {
        const [x, z, y] = vtx[vi], n = ns[vi];
        pushV(pos, nor, colA, uv, x, y, z, n[0], n[1], n[2], c, x / 8, z / 8);
      }
    }
    // retaining walls between this chunk's quads and their +x / +z neighbours (and chunk seams)
    const getQuad = (qx, qz, out) => {
      if (qx >= qx0 && qx < qx0 + W && qz >= qz0 && qz < qz0 + W) {
        const k = (qx - qx0) + (qz - qz0) * W;
        out[0] = qh[k * 4]; out[1] = qh[k * 4 + 1]; out[2] = qh[k * 4 + 2]; out[3] = qh[k * 4 + 3];
        return qc[k];
      }
      quadCorners(qx, qz, out); return ctr(qx, qz);
    };
    const A = new Float32Array(4), Bq = new Float32Array(4);
    const wall = (x0, z0, x1, z1, la0, la1, lb0, lb1, colHi, nx, nz) => {
      // a: one side's edge heights, b: the other's. Emit the vertical strip between them.
      const top0 = Math.max(la0, lb0), bot0 = Math.min(la0, lb0), top1 = Math.max(la1, lb1), bot1 = Math.min(la1, lb1);
      if (top0 - bot0 < 0.05 && top1 - bot1 < 0.05) return;
      const wc = _wallCols[colHi] ?? _wallCols[0];
      const capH = 0.28;
      const len = Math.hypot(x1 - x0, z1 - z0);
      const strip = (y0a, y1a, y0b, y1b, c) => {
        // quad: (x0, y0a)-(x1, y0b) bottom, (x0, y1a)-(x1, y1b) top; wind so the normal faces (nx, nz)
        const v = [[x0, y0a, z0, 0, y0a], [x1, y0b, z1, len, y0b], [x0, y1a, z0, 0, y1a], [x1, y1b, z1, len, y1b]];
        // decide winding: cross((p1-p0),(p2-p0)) · n
        const ex = x1 - x0, ez = z1 - z0;
        const flip = (ez * 1 * nx - ex * 1 * nz) > 0; // (e × up) · n
        const order = flip ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2];
        for (const i of order) pushV(wpos, wnor, wcol, wuv, v[i][0], v[i][1], v[i][2], nx, 0, nz, c, v[i][3] / 4, v[i][4] / 4);
      };
      const m0 = Math.max(bot0, top0 - capH), m1 = Math.max(bot1, top1 - capH);
      strip(bot0, m0, bot1, m1, wc);
      strip(m0, top0, m1, top1, _cap);
    };
    for (let lz = 0; lz < W; lz++) for (let lx = 0; lx < W; lx++) {
      const qx = qx0 + lx, qz = qz0 + lz;
      const ca = getQuad(qx, qz, A);
      // +x neighbour: shared edge x = X+1, from z to z+1 — A uses corners 1,3; B uses 0,2
      if (qx + 1 < N) {
        const cb = getQuad(qx + 1, qz, Bq);
        const X = qx + 1 - HALF_W, Z = qz - HALF_H;
        const aHigher = (A[1] + A[3]) > (Bq[0] + Bq[2]);
        wall(X, Z, X, Z + 1, A[1], A[3], Bq[0], Bq[2], aHigher ? ca : cb, aHigher ? 1 : -1, 0);
      }
      if (qz + 1 < N) {
        const cb = getQuad(qx, qz + 1, Bq);
        const X = qx - HALF_W, Z = qz + 1 - HALF_H;
        const aHigher = (A[2] + A[3]) > (Bq[0] + Bq[1]);
        wall(X, Z, X + 1, Z, A[2], A[3], Bq[0], Bq[1], aHigher ? ca : cb, 0, aHigher ? 1 : -1);
      }
    }
    // outer-edge skirts so the world edge never shows a seam against the outer land
    const make = (p, n, c, u, mat, name) => {
      if (!p.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, mat); m.name = name; return m;
    };
    const gm = make(pos, nor, colA, uv, groundMat, `terrain_${cx}_${cz}`);
    if (gm) { gm.receiveShadow = true; ground.add(gm); }
    const wm = make(wpos, wnor, wcol, wuv, wallMat ?? groundMat, `terrainWalls_${cx}_${cz}`);
    if (wm) { wm.receiveShadow = true; wm.castShadow = true; walls.add(wm); }
  }
  return { ground, walls };
}
function X1(x) { return x + 1; }

/** Rectangles (x0,z0,x1,z1) covering the water surface, inside and outside the playable area. */
export function waterRects(far = 1800) {
  return [
    [-far, 118, far, far],                 // open sea south
    [HALF_W, -70, far, 118],               // bay east (outside)
    [150, -70, HALF_W, 118],               // bay strip inside
    [60, 20, 72, 116],                     // canal
  ];
}

/** Shoreline segments (for foam): edges between WATER and land nodes inside the world. */
export function shoreSegments(terrain) {
  const segs = [];
  const N = HALF_W * 2;
  const isW = (qx, qz) => {
    if (qx < 0 || qz < 0 || qx >= N || qz >= N) return true;
    return terrain.C[(qx * 2 + 1) + (qz * 2 + 1) * terrain.nx] === 14;
  };
  for (let qz = 0; qz < N; qz++) for (let qx = 0; qx < N; qx++) {
    if (!isW(qx, qz)) continue;
    const X = qx - HALF_W, Z = qz - HALF_H;
    if (qx + 1 < N && !isW(qx + 1, qz)) segs.push([X + 1, Z, X + 1, Z + 1, -1, 0]);
    if (qx > 0 && !isW(qx - 1, qz)) segs.push([X, Z, X, Z + 1, 1, 0]);
    if (qz + 1 < N && !isW(qx, qz + 1)) segs.push([X, Z + 1, X + 1, Z + 1, 0, -1]);
    if (qz > 0 && !isW(qx, qz - 1)) segs.push([X, Z, X + 1, Z, 0, 1]);
  }
  return segs;
}
