// Mineable Iron Ore seams: each contiguous cluster of ore cells becomes ONE excavation — a torn
// concrete opening (jagged cream slab plates, ink cracks radiating over the plaza, stepped terracotta
// earth walls, rubble) around a single bolted steel containment box packed wall-to-wall with chunky
// faceted hot-pink ore boulders, plus utility pipes / flex hoses bridging the trench, a little grating
// bridge, soft rising pink haze wisps and sparkles.
//
// The pit geometry is visual (heightAt keeps the plaza flat), but each cluster also reports gameplay data on
// oreGroup.userData (and on the returned array):
//   orePits:      [{ x0, x1, z0, z1, y, poly }]  world-space excavation opening (jagged lip polygon + its AABB);
//                 Purely informational now: a skateable steel floor grate (grateGeometry) is bolted flush over
//                 the whole opening, so the skater rides / ollies / lands across it at plaza height (no bail).
//   oreRimGrinds: [{ id, kind: 'rail', pts: [[x, y, z], [x, y, z]] }]  four straight grind lines along the top
//                 coping of each steel containment box (N / S / E / W), trimmed at the corners so a grind pops off
//                 the corner instead of wrapping 90°. world.rebuildGraph() merges them as scenery edges.
// The opening is "cut" into the ground with a depth-reset mask: the terrain ground renders first
// (renderOrder -9, environment.js), then the mask (renderOrder -8, colorWrite off, depthFunc Always)
// pushes depth back to the far plane over the opening so the sunken pit geometry draws with real depth
// (correct ink outlines) while everything else renders normally afterwards.
//
// Wiring in world.js:
//   buildOreVisuals() { buildOreVisuals(this.ore, baseHeightAt, cellCenter, this.oreGroup, { blocked }); }
//   this.oreGroup.userData.oreGlow?.update(this.time, this);   // pulse + dim cells once a rail covers them
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, GRID_W } from '../../config.js';
import { toon } from '../../render/toon.js';
import { material } from '../../render/textures.js';

// Signature resource magenta — not snap-guide cyan (#18d8ff) and not UI gold.
const ORE = 0xff3bd0;
const ORE_COL = new THREE.Color(ORE);
const PALETTE = { ore: {}, copper: {}, scrap: {} };
// Shared with the trick-gated resource nodes below.
const GUN = new THREE.Color(0x1e2736), GUN_HI = new THREE.Color(0x394860), STEEL = new THREE.Color(0xaab8ca);
const BLACK = new THREE.Color(0x14171f);

const C = (h) => new THREE.Color(h);
const PIT = {
  slab: C(0xe2d4b6), slabHi: C(0xeadfc6), slabB: C(0xcdbf9f), slabEdge: C(0xa4947a), slabUnder: C(0x6e6152),
  earthA: C(0xb4613a), earthB: C(0x9a4e2e), earthC: C(0x7f3f25), ochre: C(0xc98d55), ochreB: C(0xb07444),
  floor: C(0x75402a), floorB: C(0x61331f),
  steelTop: C(0xc9d1db), steelHi: C(0xe6ebf0), steelSide: C(0xb2bcc8), steelDark: C(0x8a95a3), seam: C(0x39414e),
  bracket: C(0x98a3b0), bolt: C(0xe4e9ef), hazY: C(0xffc81f), hazK: C(0x1b2038),
  pipe: C(0x4e5967), pipeHi: C(0x6a7686), hose: C(0xe8775c), hoseRib: C(0xb9503d), bed: C(0x5a1240),
  rubble: C(0xd8ccb4), rubbleB: C(0xb0a38a),
};
const PINK = { hi: C(0xffc2ea), hi2: C(0xff8fd6), mid: C(0xff4fc0), mid2: C(0xf5359f), low: C(0xc81f86), deep: C(0x7d1050) };
const INK = 0x1b2038;

const RIM_W = 0.34, RIM_TOP = 0.04, BOX_PAD = 0.1, TRENCH_Y = -0.72, BED_Y = -0.46;
const SLAB_TOP = 0.03;
const N_TILE_VARIANTS = 4, SPARK_PER = 6, SPARK_DIM = 0.22;
const _cFull = new THREE.Color(1, 1, 1);
const _cDimRock = new THREE.Color(0.55, 0.55, 0.55);
const _cDimGlow = new THREE.Color(0.25, 0.25, 0.25);

const tint = (geo, c) => {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  geo.deleteAttribute('uv');
  return geo.index ? geo.toNonIndexed() : geo;
};
const boxAt = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

/** Flat-shaded triangle soup with per-face colour; `hint` fixes the winding to face that way. */
class Tris {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col, hint) {
    if (hint) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { const t = b; b = c; c = t; }
    }
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b);
  }
  quad(a, b, c, d, col, hint) { this.tri(a, b, c, col, hint); this.tri(a, c, d, col, hint); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    return g;
  }
}
const vary = (col, rnd, k = 0.07) => col.clone().multiplyScalar(1 - k + rnd() * k * 2);

function disposeOwned(obj) {
  obj.traverse(o => {
    o.geometry?.dispose?.();
    if (o.material?.userData?.ownedMaterial) o.material.dispose();
  });
}

/** Group ore cells into 4-connected clusters of the same type → bounding rects in cell space. */
function clusterCells(ore) {
  const seen = new Set(), out = [];
  for (const [ci, type] of ore) {
    if (seen.has(ci)) continue;
    const cells = [], stack = [ci];
    seen.add(ci);
    while (stack.length) {
      const c = stack.pop();
      cells.push(c);
      const i = c % GRID_W, j = Math.floor(c / GRID_W);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || ni >= GRID_W || nj < 0) continue;
        const n = nj * GRID_W + ni;
        if (!seen.has(n) && ore.get(n) === type) { seen.add(n); stack.push(n); }
      }
    }
    let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
    for (const c of cells) { const i = c % GRID_W, j = Math.floor(c / GRID_W); i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    out.push({ type, cells, i0, i1, j0, j1 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Excavation outline: samples around the steel box perimeter, each pushed out by a jagged margin.
// ---------------------------------------------------------------------------------------------
function outline(hx, hz, rnd, blocked) {
  const corners = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  const normals = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const S = [];
  let s = 0;
  for (let e = 0; e < 4; e++) {
    const a = corners[e], b = corners[(e + 1) % 4], n = normals[e], pn = normals[(e + 3) % 4];
    for (const f of [0.25, 0.5, 0.75]) {           // rounded corner fan
      const ang0 = Math.atan2(pn[1], pn[0]), ang1 = Math.atan2(n[1], n[0]);
      let d = ang1 - ang0; d = Math.atan2(Math.sin(d), Math.cos(d));
      const ang = ang0 + d * f;
      S.push({ p: [a[0], a[1]], n: [Math.cos(ang), Math.sin(ang)], s, edge: e, corner: true });
    }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), nSeg = Math.max(3, Math.round(len / 0.42));
    for (let k = 0; k < nSeg; k++) {
      const t = k / nSeg;
      S.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], n: [n[0], n[1]], s: s + len * t, edge: e, corner: false, t });
    }
    s += len;
  }
  const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  for (let k = 0; k < S.length; k++) {
    const q = S[k];
    const wob = 0.5 * Math.sin(q.s * 0.55 + ph[0]) + 0.3 * Math.sin(q.s * 1.3 + ph[1]) + 0.2 * Math.sin(q.s * 2.9 + ph[2]);
    const long = q.edge % 2 ? hz >= hx : hx > hz;
    const base = (long ? 1.35 : 1.85) * (q.corner ? 1.1 : 1);
    q.m = base + wob * 0.45 + (k % 2 ? 0.2 : -0.1) * rnd();
    // keep clear of statics / terrain steps: march out along the normal
    if (blocked) {
      for (let d = 0.05; d <= q.m + 0.95; d += 0.12) {
        if (blocked(q.p[0] + q.n[0] * d, q.p[1] + q.n[1] * d)) { q.m = Math.min(q.m, d - 0.8); break; }
      }
    }
    q.m = Math.max(0.16, q.m);
  }
  for (let it = 0; it < 3; it++) for (let k = 0; k < S.length; k++) {   // no single-sample spikes next to a clamp
    const a = S[(k + S.length - 1) % S.length].m, b = S[(k + 1) % S.length].m;
    S[k].m = Math.min(S[k].m, Math.min(a, b) + 0.42);
  }
  for (const q of S) q.o = [q.p[0] + q.n[0] * q.m, q.p[1] + q.n[1] * q.m];
  return S;
}

const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Depth-reset mask covering box + opening. */
function cutterGeometry(S, hx, hz, y) {
  const T = new Tris(), up = [0, 1, 0];
  T.quad([-hx, y, -hz], [hx, y, -hz], [hx, y, hz], [-hx, y, hz], _cFull, up);
  for (let k = 0; k < S.length; k++) {
    const a = S[k], b = S[(k + 1) % S.length];
    T.quad([a.p[0], y, a.p[1]], [b.p[0], y, b.p[1]], [b.o[0], y, b.o[1]], [a.o[0], y, a.o[1]], _cFull, up);
  }
  const g = T.geo(); g.deleteAttribute('color');
  return g;
}

/**
 * Pass 1 of the pit opening cut: depth-tested against foreground terrain; stamps stencil=1 only where visible.
 * The cutter lies only 4 mm above the deck, which the depth buffer cannot separate from the deck at range
 * (24-bit depth: ~d²/(near·2²⁴) per step → ≥ 4 mm beyond ~60–80 m, sooner at grazing angles). The test then
 * failed on a noisy, frame-varying subset of pixels and the pit "popped" between open hole and flat deck.
 * Pull the cutter toward the eye along its own view ray by a fixed FRACTION of its distance: the covered
 * pixels are identical (x/z, y/z unchanged) but the depth bias now grows with distance (2 cm at 10 m,
 * 60 cm at 300 m), far beyond depth quantisation yet far smaller than any terrain berm that should hide the pit.
 */
function cutterStencilMaterial() {
  const m = new THREE.ShaderMaterial({
    vertexShader: `void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.xyz *= 0.998; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `void main(){ gl_FragColor = vec4(0.0); }`,
    colorWrite: false, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    side: THREE.DoubleSide,
  });
  m.userData.ownedMaterial = true;
  return m;
}

/** Pass 2: resets depth to the far plane ONLY where Pass 1 stamped stencil=1 (and clears stencil back to 0). */
function cutterMaterial() {
  const m = new THREE.ShaderMaterial({
    vertexShader: `void main(){ vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); p.z = p.w * 0.999999; gl_Position = p; }`,
    fragmentShader: `void main(){ gl_FragColor = vec4(0.0); }`,
    colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ZeroStencilOp,
    side: THREE.DoubleSide,
  });
  m.userData.ownedMaterial = true;
  return m;
}

/** Stepped terracotta earth cavity from the opening down to the trench floor + rubble. */
function cavityGeometry(S, rnd) {
  const T = new Tris();
  const rings = S.map((q) => {
    const j = () => (rnd() - 0.5) * 0.07;
    return [
      [q.o[0], 0.0, q.o[1]],
      (() => { const p = lerp2(q.o, q.p, 0.2); return [p[0], -0.3 + j(), p[1]]; })(),
      (() => { const p = lerp2(q.o, q.p, 0.42); return [p[0], -0.36 + j(), p[1]]; })(),
      (() => { const p = lerp2(q.o, q.p, 0.6); return [p[0], -0.64 + j(), p[1]]; })(),
      (() => { const p = lerp2(q.o, q.p, 0.78); return [p[0], TRENCH_Y + 0.02 + j() * 0.4, p[1]]; })(),
      [q.p[0] + q.n[0] * 0.01, TRENCH_Y, q.p[1] + q.n[1] * 0.01],
    ];
  });
  const bandCol = [PIT.earthA, PIT.ochre, PIT.earthB, PIT.floor, PIT.floorB];
  const bandAlt = [PIT.earthB, PIT.ochreB, PIT.earthC, PIT.floorB, PIT.floor];
  for (let k = 0; k < S.length; k++) {
    const A = rings[k], B = rings[(k + 1) % S.length], q = S[k];
    const inward = [-q.n[0], 0.6, -q.n[1]];
    for (let r = 0; r < 5; r++) {
      const col = vary(rnd() < 0.5 ? bandCol[r] : bandAlt[r], rnd, 0.08);
      T.quad(A[r], B[r], B[r + 1], A[r + 1], col, r >= 3 ? [0, 1, 0] : inward);
    }
  }
  return T;
}

/** Angular rubble chunk (jittered low-poly solid). */
function chunk(T, x, y, z, r, flat, col, rnd) {
  const g = (rnd() < 0.5 ? new THREE.OctahedronGeometry(r, 0) : new THREE.DodecahedronGeometry(r, 0));
  g.scale(0.8 + rnd() * 0.5, flat, 0.8 + rnd() * 0.5);
  g.rotateY(rnd() * 6.28); g.rotateX((rnd() - 0.5) * 0.6);
  g.translate(x, y, z);
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i += 9) {
    T.tri([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], vary(col, rnd, 0.12));
  }
  g.dispose();
}

function rubble(T, S, rnd, blocked, toWorld) {
  const n = Math.round(S.length * 0.75);
  for (let k = 0; k < n; k++) {
    const q = S[Math.floor(rnd() * S.length)];
    const t = 0.55 + rnd() * 0.4, p = lerp2(q.o, q.p, t);
    const big = rnd() < 0.25;
    const r = big ? 0.14 + rnd() * 0.12 : 0.05 + rnd() * 0.08;
    chunk(T, p[0], TRENCH_Y + r * 0.3, p[1], r, 0.6, rnd() < 0.6 ? PIT.rubble : PIT.earthB, rnd);
  }
  for (let k = 0; k < Math.round(S.length * 0.25); k++) {   // on the upper ledge
    const q = S[Math.floor(rnd() * S.length)], p = lerp2(q.o, q.p, 0.3 + rnd() * 0.08);
    chunk(T, p[0], -0.33, p[1], 0.05 + rnd() * 0.06, 0.6, PIT.rubble, rnd);
  }
  for (let k = 0; k < Math.round(S.length * 0.22); k++) {   // tiny flat pebbles on the plaza (≤ 4 cm high)
    const q = S[Math.floor(rnd() * S.length)];
    const d = q.m + 0.45 + rnd() * 1.1, x = q.p[0] + q.n[0] * d + (rnd() - 0.5) * 0.6, z = q.p[1] + q.n[1] * d + (rnd() - 0.5) * 0.6;
    const w = toWorld(x, z);
    if (blocked?.(w[0], w[1])) continue;
    chunk(T, x, 0.012, z, 0.04 + rnd() * 0.05, 0.42, rnd() < 0.7 ? PIT.rubble : PIT.rubbleB, rnd);
  }
}

/** Broken cream slab plates along the opening (jagged overhang, slight tilt into the pit). */
function slabGeometry(T, S, rnd) {
  const up = [0, 1, 0];
  let k = 0;
  const N = S.length;
  const ov = S.map((q) => Math.min(q.m * 0.4, rnd() < 0.3 ? 0.22 + rnd() * 0.12 : 0.03 + rnd() * 0.12));   // never past the box wall
  const wd = S.map(() => 0.38 + rnd() * 0.36);
  const plates = [];
  while (k < N) {
    const len = 2 + Math.floor(rnd() * 4);
    plates.push([k, Math.min(N, k + len)]);
    k += len;
  }
  for (const [a, b] of plates) {
    const tilt = 0.02 + rnd() * 0.11, colTop = vary(rnd() < 0.5 ? PIT.slab : PIT.slabHi, rnd, 0.04);
    const pts = [];
    for (let i = a; i <= b; i++) {
      const q = S[i % N];
      const qi = [q.o[0] - q.n[0] * ov[i % N], q.o[1] - q.n[1] * ov[i % N]];
      const qo = [q.o[0] + q.n[0] * wd[i % N], q.o[1] + q.n[1] * wd[i % N]];
      const qb = [q.o[0] + q.n[0] * (wd[i % N] + 0.06), q.o[1] + q.n[1] * (wd[i % N] + 0.06)];
      pts.push({ qi, qo, qb, n: q.n });
    }
    const yIn = SLAB_TOP - tilt, yBot = -0.2 - tilt;
    for (let i = 0; i < pts.length - 1; i++) {
      const P = pts[i], Q = pts[i + 1];
      T.quad([P.qi[0], yIn, P.qi[1]], [Q.qi[0], yIn, Q.qi[1]], [Q.qo[0], SLAB_TOP, Q.qo[1]], [P.qo[0], SLAB_TOP, P.qo[1]], colTop, up);
      T.quad([P.qo[0], SLAB_TOP, P.qo[1]], [Q.qo[0], SLAB_TOP, Q.qo[1]], [Q.qb[0], 0.0, Q.qb[1]], [P.qb[0], 0.0, P.qb[1]], PIT.slabB, up);
      const inw = [-P.n[0], 0, -P.n[1]];
      T.quad([P.qi[0], yIn, P.qi[1]], [Q.qi[0], yIn, Q.qi[1]], [Q.qi[0], yBot, Q.qi[1]], [P.qi[0], yBot, P.qi[1]], vary(PIT.slabEdge, rnd, 0.05), inw);
      // underside of the overhang back to the earth wall
      const Po = [P.qi[0] + P.n[0] * 0.3, P.qi[1] + P.n[1] * 0.3], Qo = [Q.qi[0] + Q.n[0] * 0.3, Q.qi[1] + Q.n[1] * 0.3];   // tucks under the lip
      T.quad([P.qi[0], yBot, P.qi[1]], [Q.qi[0], yBot, Q.qi[1]], [Qo[0], yBot + 0.02, Qo[1]], [Po[0], yBot + 0.02, Po[1]], PIT.slabUnder, [0, -1, 0]);
    }
    // broken end faces
    for (const [P, sgn] of [[pts[0], -1], [pts[pts.length - 1], 1]]) {
      const tg = [-P.n[1] * sgn, 0, P.n[0] * sgn];
      T.quad([P.qi[0], yIn, P.qi[1]], [P.qo[0], SLAB_TOP, P.qo[1]], [P.qo[0], yBot, P.qo[1]], [P.qi[0], yBot, P.qi[1]], PIT.slabEdge, tg);
    }
  }
  // a few slab chunks that broke off and dropped onto the upper earth ledge
  for (let k = 0; k < Math.round(N / 14); k++) {
    const q = S[Math.floor(rnd() * N)];
    if (q.m < 0.7) continue;
    const p = lerp2(q.o, q.p, 0.3), w = 0.35 + rnd() * 0.3, d = 0.25 + rnd() * 0.2;
    const g = new THREE.BoxGeometry(w, 0.14, d);
    g.rotateZ((rnd() - 0.5) * 0.6); g.rotateX(0.25 + rnd() * 0.35); g.rotateY(Math.atan2(-q.n[1], q.n[0]) + Math.PI / 2 + (rnd() - 0.5) * 0.6);
    g.translate(p[0], -0.28, p[1]);
    const a = g.toNonIndexed().attributes.position.array, up = [0, 1, 0];
    for (let i = 0; i < a.length; i += 9) {
      const ny = ((a[i + 4] - a[i + 1]) * (a[i + 8] - a[i + 2]) - (a[i + 5] - a[i + 2]) * (a[i + 7] - a[i + 1]));
      T.tri([a[i], a[i + 1], a[i + 2]], [a[i + 3], a[i + 4], a[i + 5]], [a[i + 6], a[i + 7], a[i + 8]], Math.abs(ny) > 0.02 ? PIT.slab : PIT.slabEdge);
    }
    g.dispose();
  }
  return plates.map(([a]) => a);
}

/** Ink crack strips radiating from the opening across the plaza floor. */
function crackGeometry(S, starts, rnd, blocked, toWorld, y) {
  const T = new Tris(), up = [0, 1, 0];
  const strip = (x, z, ang, len, w0) => {
    let px = x, pz = z, a = ang, w = w0, run = 0;
    while (run < len) {
      const segL = 0.3 + rnd() * 0.4;
      a += (rnd() - 0.5) * 0.7;
      const nx = px + Math.cos(a) * segL, nz = pz + Math.sin(a) * segL;
      const wq = toWorld(nx, nz);
      if (blocked?.(wq[0], wq[1])) break;
      const w2 = Math.max(0.018, w * (0.8 + rnd() * 0.08));
      const ox = -Math.sin(a), oz = Math.cos(a);
      T.quad([px + ox * w / 2, y, pz + oz * w / 2], [nx + ox * w2 / 2, y, nz + oz * w2 / 2], [nx - ox * w2 / 2, y, nz - oz * w2 / 2], [px - ox * w / 2, y, pz - oz * w / 2], _cFull, up);
      if (rnd() < 0.14 && len - run > 0.8) strip(nx, nz, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.5), (len - run) * 0.55, w2 * 0.8);
      px = nx; pz = nz; w = w2; run += segL;
    }
  };
  for (const k of starts) {
    const q = S[k], d = q.m + 0.35;
    if (rnd() < 0.35) continue;
    strip(q.p[0] + q.n[0] * d, q.p[1] + q.n[1] * d, Math.atan2(q.n[1], q.n[0]) + (rnd() - 0.5) * 0.8, 1.0 + rnd() * 3.0, 0.1);
  }
  const g = T.geo(); g.deleteAttribute('color');
  return g;
}

// Clip a convex polygon (2D) to an axis-aligned rect — for diagonal hazard stripes.
function clipRect(poly, x0, x1, y0, y1) {
  const planes = [[1, 0, -x0], [-1, 0, x1], [0, 1, -y0], [0, -1, y1]];
  let out = poly;
  for (const [a, b, c] of planes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const P = inp[i], Q = inp[(i + 1) % inp.length];
      const dp = a * P[0] + b * P[1] + c, dq = a * Q[0] + b * Q[1] + c;
      if (dp >= 0) out.push(P);
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
    if (!out.length) break;
  }
  return out;
}
/** Hazard band in a local (u along, v across) frame mapped by `map(u, v) → [x,y,z]`. */
function hazardBand(T, L, W, map, hint, pitch = 0.26) {
  for (let k = -Math.ceil(W / pitch) - 1; k * pitch < L; k++) {
    const u = k * pitch;
    const poly = clipRect([[u, 0], [u + pitch, 0], [u + pitch + W, W], [u + W, W]], 0, L, 0, W);
    if (poly.length < 3) continue;
    const col = (k & 1) ? PIT.hazK : PIT.hazY;
    for (let i = 1; i < poly.length - 1; i++) T.tri(map(...poly[0]), map(...poly[i]), map(...poly[i + 1]), col, hint);
  }
}

const cyl = (r0, r1, h, seg, col, fn) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); fn?.(g); return tint(g, col); };

/** Monumental bolted steel containment box around the whole cluster. */
function boxGeometry(hx, hz, rnd) {
  const T = new Tris(), parts = [];
  const up = [0, 1, 0];
  const rect = (ax, az, y) => [[-ax, y, -az], [ax, y, -az], [ax, y, az], [-ax, y, az]];
  const ring = (A, B, col, hintFn) => {
    for (let e = 0; e < 4; e++) T.quad(A[e], A[(e + 1) % 4], B[(e + 1) % 4], B[e], typeof col === 'function' ? col(e) : col, hintFn(e));
  };
  const outN = (e) => [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]][e];
  const inN = (e) => outN(e).map(v => -v);
  const ix = hx - RIM_W, iz = hz - RIM_W, ch = 0.045;
  const top = RIM_TOP;
  // outer wall, chamfer, top, inner chamfer, inner wall
  ring(rect(hx, hz, TRENCH_Y - 0.04), rect(hx, hz, top - ch), (e) => vary(PIT.steelSide, rnd, 0.03), outN);
  ring(rect(hx, hz, top - ch), rect(hx - ch, hz - ch, top), PIT.steelHi, (e) => { const n = outN(e); return [n[0], 1, n[2]]; });
  ring(rect(hx - ch, hz - ch, top), rect(ix + ch, iz + ch, top), PIT.steelTop, () => up);
  ring(rect(ix + ch, iz + ch, top), rect(ix, iz, top - ch), PIT.steelHi, (e) => { const n = inN(e); return [n[0], 1, n[2]]; });
  ring(rect(ix, iz, top - ch), rect(ix, iz, BED_Y - 0.1), PIT.steelDark, inN);
  // pink-lit bed floor under the boulders
  T.quad([-ix, BED_Y, -iz], [ix, BED_Y, -iz], [ix, BED_Y, iz], [-ix, BED_Y, iz], PIT.bed, up);
  // outer wall: horizontal stiffener band + vertical ribs
  const yB = -0.32;
  ring(rect(hx + 0.035, hz + 0.035, yB - 0.06), rect(hx + 0.035, hz + 0.035, yB + 0.06), PIT.steelDark, outN);
  ring(rect(hx, hz, yB - 0.06), rect(hx + 0.035, hz + 0.035, yB - 0.06), PIT.steelDark, () => [0, -1, 0]);
  ring(rect(hx, hz, yB + 0.06), rect(hx + 0.035, hz + 0.035, yB + 0.06), PIT.steelSide, () => up);
  // top plate seams + raised cover plates with four bolts each, rivet rows along both edges
  const along = (L) => { const n = Math.max(2, Math.round(L / 1.7)); return Array.from({ length: n - 1 }, (_, i) => -L / 2 + L * (i + 1) / n); };
  const midW = (hx - ch + ix + ch) / 2, midD = (hz - ch + iz + ch) / 2;
  // The short-end rims carry the hazard bands (below), so they get no cover plates / bolts poking through them.
  const bandOnX = hx > hz;
  for (const s of [-1, 1]) {
    for (const x of bandOnX ? along(2 * hx) : []) {
      parts.push(boxAt(0.03, 0.012, RIM_W - 0.06, x, top + 0.003, s * midD, PIT.seam));
      parts.push(boxAt(0.26, 0.014, RIM_W - 0.1, x, top + 0.007, s * midD, PIT.steelHi));
      for (const dx of [-0.08, 0.08]) for (const dz of [-0.08, 0.08]) parts.push(cyl(0.022, 0.026, 0.02, 6, PIT.bolt, g => g.translate(x + dx, top + 0.017, s * midD + dz)));
    }
    for (const z of bandOnX ? [] : along(2 * hz)) {
      parts.push(boxAt(RIM_W - 0.06, 0.012, 0.03, s * midW, top + 0.003, z, PIT.seam));
      parts.push(boxAt(RIM_W - 0.1, 0.014, 0.26, s * midW, top + 0.007, z, PIT.steelHi));
      for (const dx of [-0.08, 0.08]) for (const dz of [-0.08, 0.08]) parts.push(cyl(0.022, 0.026, 0.02, 6, PIT.bolt, g => g.translate(s * midW + dx, top + 0.017, z + dz)));
    }
    for (let x = -hx + 0.3; x <= hx - 0.3; x += 0.42) for (const off of [-0.1, 0.1]) parts.push(cyl(0.017, 0.02, 0.016, 6, PIT.steelHi, g => g.translate(x, top + 0.006, s * (midD + off))));
    for (let z = -hz + 0.3; z <= hz - 0.3; z += 0.42) for (const off of [-0.1, 0.1]) parts.push(cyl(0.017, 0.02, 0.016, 6, PIT.steelHi, g => g.translate(s * (midW + off), top + 0.006, z)));
    // outer-wall rivets along the stiffener band
    for (let x = -hx + 0.25; x <= hx - 0.25; x += 0.5) parts.push(cyl(0.02, 0.02, 0.03, 6, PIT.bolt, g => g.rotateX(Math.PI / 2).translate(x, yB, s * (hz + 0.045))));
    for (let z = -hz + 0.25; z <= hz - 0.25; z += 0.5) parts.push(cyl(0.02, 0.02, 0.03, 6, PIT.bolt, g => g.rotateZ(Math.PI / 2).translate(s * (hx + 0.045), yB, z)));
  }
  // corner reinforcement brackets: L plates on top, angle iron down the corner, gussets + bolts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const L = 0.78, H = 0.05;
    parts.push(boxAt(L, H, RIM_W + 0.06, sx * (hx - L / 2 + 0.03), top + H / 2, sz * (hz - RIM_W / 2 + 0.03), PIT.bracket));
    parts.push(boxAt(RIM_W + 0.06, H, L, sx * (hx - RIM_W / 2 + 0.03), top + H / 2, sz * (hz - L / 2 + 0.03), PIT.bracket));
    parts.push(boxAt(0.16, -TRENCH_Y + top + H, 0.16, sx * (hx + 0.0), (TRENCH_Y + top + H) / 2, sz * (hz + 0.0), PIT.steelDark));
    parts.push(boxAt(0.3, 0.05, 0.3, sx * (hx - 0.12), top + 0.075, sz * (hz - 0.12), PIT.steelDark));
    for (const [dx, dz] of [[0.42, 0.08], [0.6, 0.08], [0.08, 0.42], [0.08, 0.6], [0.2, 0.2]]) {
      parts.push(cyl(0.03, 0.034, 0.03, 6, PIT.bolt, g => g.translate(sx * (hx - dx - 0.04), top + H + 0.012, sz * (hz - dz - 0.04))));
    }
  }
  // hazard bulkheads: diagonal yellow/black on the short-end rim tops and the short-end outer walls
  const shortX = hx <= hz;   // short ends face ±x when the box is long in z
  for (const s of [-1, 1]) {
    if (!shortX) {
      const x0 = s * (hx - RIM_W + 0.06), x1 = s * (hx - 0.06), L = 2 * (hz - 0.85), W = Math.abs(x1 - x0);
      hazardBand(T, L, W, (u, v) => [Math.min(x0, x1) + v, top + 0.016, -L / 2 + u], up);
      hazardBand(T, L, 0.3, (u, v) => [s * (hx + 0.003), -0.05 - v, -L / 2 + u], [s, 0, 0]);
    } else {
      const z0 = s * (hz - RIM_W + 0.06), z1 = s * (hz - 0.06), L = 2 * (hx - 0.85), W = Math.abs(z1 - z0);
      hazardBand(T, L, W, (u, v) => [-L / 2 + u, top + 0.016, Math.min(z0, z1) + v], up);
      hazardBand(T, L, 0.3, (u, v) => [-L / 2 + u, -0.05 - v, s * (hz + 0.003)], [0, 0, s]);
    }
  }
  const g = T.geo();
  const out = mergeGeometries([g, ...parts]);
  g.dispose(); parts.forEach(p => p.dispose());
  return out;
}

/** Steel pipes + coral flex hose crossing the trench into the box wall; small grating bridge. */
function servicesGeometry(S, hx, hz, rnd) {
  const parts = [];
  const N = S.length;
  const sideAvg = [0, 1, 2, 3].map(e => { const q = S.filter(s => s.edge === e && !s.corner); return q.reduce((a, b) => a + b.m, 0) / q.length; });
  // bridge: the short end with the most room (falls back to any side)
  const shortEdges = (hx >= hz ? [1, 3] : [0, 2]).sort((a, b) => sideAvg[b] - sideAvg[a]);
  // pipes flank the bridge on the roomiest short end (as in the concept art); one hose + pipe at the far end
  const pEdge = shortEdges[0], fEdge = shortEdges[1];
  const pick = (edge, t) => {
    let best = null, bd = Infinity;
    for (const q of S) if (q.edge === edge && !q.corner && Math.abs(q.t - t) < bd) { bd = Math.abs(q.t - t); best = q; }
    return best;
  };
  // pipes on the long side with the most room, near the bridge end
  const specs = [
    { e: pEdge, t: 0.12, r: 0.11, col: PIT.pipe, hose: false, yIn: -0.3, yWall: -0.2 },
    { e: pEdge, t: 0.24, r: 0.13, col: PIT.hose, hose: true, yIn: -0.4, yWall: -0.42 },
    { e: pEdge, t: 0.76, r: 0.09, col: PIT.pipe, hose: false, yIn: -0.22, yWall: -0.1 },
    { e: pEdge, t: 0.88, r: 0.12, col: PIT.hose, hose: true, yIn: -0.34, yWall: -0.3 },
    { e: fEdge, t: 0.35, r: 0.1, col: PIT.pipe, hose: false, yIn: -0.26, yWall: -0.16 },
    { e: fEdge, t: 0.6, r: 0.12, col: PIT.hose, hose: true, yIn: -0.36, yWall: -0.36 },
  ];
  for (const sp of specs) {
    const q = pick(sp.e, sp.t);
    if (!q || q.m < 0.55) continue;
    const n = q.n, tg = [-n[1], n[0]], sk = (rnd() - 0.5) * 0.5;
    const W = (a, b, y) => new THREE.Vector3(q.p[0] + n[0] * a + tg[0] * b, y, q.p[1] + n[1] * a + tg[1] * b);
    // emerges from the stepped earth wall (below the slab lip), sags / arcs over the trench into the box
    const pts = [W(q.m * 0.95 + 0.3, sk, sp.yIn - 0.05), W(q.m * 0.62, sk * 0.8, sp.yIn), W(q.m * 0.38, sk * 0.4, sp.hose ? TRENCH_Y + sp.r + 0.03 : sp.yIn - 0.1), W(0.22, 0, sp.yWall), W(0.0, 0, sp.yWall)];
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 28, sp.r, 9, false);
    parts.push(tint(tube, sp.col));
    if (sp.hose) {
      for (let k = 1; k < 12; k++) {
        const t = k / 12, p = curve.getPointAt(t), d = curve.getTangentAt(t);
        const ring = new THREE.TorusGeometry(sp.r * 1.06, sp.r * 0.16, 4, 10);
        ring.lookAt(d); ring.translate(p.x, p.y, p.z);
        parts.push(tint(ring, PIT.hoseRib));
      }
    }
    // flange + bolted collar on the box wall, and a clamp collar where it leaves the earth
    const end = W(0.02, 0, sp.yWall), dir = new THREE.Vector3(n[0], 0, n[1]);
    for (const [pt, rr, len, col] of [[end, sp.r * 1.75, 0.06, PIT.steelHi], [W(0.1, 0, sp.yWall), sp.r * 1.3, 0.08, PIT.steelDark], [pts[1], sp.r * 1.35, 0.07, PIT.steelDark]]) {
      const g = new THREE.CylinderGeometry(rr, rr, len, 10);
      g.rotateX(Math.PI / 2); g.lookAt(dir); g.translate(pt.x, pt.y, pt.z);
      parts.push(tint(g, col));
    }
    const plate = new THREE.BoxGeometry(sp.r * 4.2, sp.r * 4.2, 0.03);
    plate.lookAt(dir); plate.translate(end.x - dir.x * 0.005, end.y, end.z - dir.z * 0.005);
    parts.push(tint(plate, PIT.steelDark));
  }
  if (!parts.length) return null;
  const g = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return g;
}

// ---------------------------------------------------------------------------------------------
// Ore boulders: 2 m cell tiles of chunky jittered polyhedra, baked facet colours (hot pink / rose /
// pale highlight / berry crevice), instanced one-per-cell so rails can dim individual cells.
// ---------------------------------------------------------------------------------------------
const KEY = new THREE.Vector3(-0.45, 1, 0.35).normalize();
function boulder(T, x, yTop, z, r, rnd, lim = CELL / 2 - 0.06) {
  const g = rnd() < 0.55 ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position, h = new Map();
  for (let i = 0; i < p.count; i++) {   // jitter shared corners consistently (keeps the solid closed)
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!h.has(key)) h.set(key, [(rnd() - 0.5) * 0.36, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.36]);
    const j = h.get(key);
    p.setXYZ(i, p.getX(i) + j[0], p.getY(i) + j[1], p.getZ(i) + j[2]);
  }
  const sy = 0.62 + rnd() * 0.22;
  g.scale(r * (0.9 + rnd() * 0.3), r * sy, r * (0.9 + rnd() * 0.3));
  g.rotateY(rnd() * 6.28); g.rotateX((rnd() - 0.5) * 0.5); g.rotateZ((rnd() - 0.5) * 0.5);
  g.computeBoundingBox();
  const bb = g.boundingBox;
  // keep every chunk inside its 2 m tile so edge cells never poke through the steel box walls
  const fit = (c, lo, hi) => Math.min(lim - hi, Math.max(-lim - lo, c));
  g.translate(fit(x, bb.min.x, bb.max.x), yTop - bb.max.y, fit(z, bb.min.z, bb.max.z));
  const a = g.attributes.position.array, v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < a.length; i += 9) {
    v0.set(a[i], a[i + 1], a[i + 2]); v1.set(a[i + 3], a[i + 4], a[i + 5]); v2.set(a[i + 6], a[i + 7], a[i + 8]);
    nn.subVectors(v1, v0).cross(v2.clone().sub(v0)).normalize();
    const l = nn.dot(KEY), u = rnd();
    let col;
    if (nn.y > 0.85 && u < 0.6) col = PINK.hi;
    else if (l > 0.55) col = u < 0.45 ? PINK.hi2 : PINK.mid;
    else if (l > 0.15) col = u < 0.6 ? PINK.mid : PINK.mid2;
    else if (l > -0.25) col = PINK.low;
    else col = PINK.deep;
    T.tri([v0.x, v0.y, v0.z], [v1.x, v1.y, v1.z], [v2.x, v2.y, v2.z], vary(col, rnd, 0.05));
  }
  g.dispose();
}
function tileGeometry(rnd) {
  const TA = new Tris(), TB = new Tris(), H = CELL / 2, lim = H - 0.06;
  let n = 0;
  const slots = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [(rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4]];
  for (const [gx, gz] of slots) {
    const T = (n++ % 2) ? TB : TA;
    const r = 0.46 + rnd() * 0.18;
    const x = Math.max(-lim + r * 0.9, Math.min(lim - r * 0.9, gx + (rnd() - 0.5) * 0.24));
    const z = Math.max(-lim + r * 0.9, Math.min(lim - r * 0.9, gz + (rnd() - 0.5) * 0.24));
    boulder(T, x, -0.06 + rnd() * 0.12 + (n === 5 ? 0.05 : 0), z, r, rnd);
  }
  for (let k = 0; k < 4; k++) {   // fillers between the big chunks
    const x = [0, 0, -0.8, 0.8][k] + (rnd() - 0.5) * 0.2, z = [-0.8, 0.8, 0, 0][k] + (rnd() - 0.5) * 0.2;
    boulder(k % 2 ? TA : TB, x, -0.12 + rnd() * 0.08, z, 0.26 + rnd() * 0.12, rnd);
  }
  return [TA.geo(), TB.geo()];
}

// ---------------------------------------------------------------------------------------------
// Glow: soft billboard haze wisps (instanced, one per cell) + rising sparkles.
// ---------------------------------------------------------------------------------------------
function wispMaterial(uTime) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: ORE_COL.clone() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv; varying float vDim; varying float vSeed;
      void main() {
        vUv = uv;
        vDim = 1.0;
        #ifdef USE_INSTANCING_COLOR
          vDim = instanceColor.r;
        #endif
        vec3 c = vec3(0.0); vec2 sz = vec2(1.0);
        #ifdef USE_INSTANCING
          c = instanceMatrix[3].xyz;
          sz = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        #endif
        vSeed = fract(c.x * 0.137 + c.z * 0.291);
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + vec3(1e-4, 0.0, 0.0));
        vec3 p = c + right * position.x * sz.x + vec3(0.0, 1.0, 0.0) * position.y * sz.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uCol; uniform float uTime;
      varying vec2 vUv; varying float vDim; varying float vSeed;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main() {
        float x = abs(vUv.x * 2.0 - 1.0);
        float side = pow(max(0.0, 1.0 - x), 1.6);
        float vert = smoothstep(0.0, 0.18, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.7);
        vec2 q = vec2(vUv.x * 2.2 + vSeed * 9.0, vUv.y * 1.6 - uTime * 0.22);
        float w = n(q) * 0.6 + n(q * 2.3 + vec2(uTime * 0.13, -uTime * 0.3)) * 0.4;
        float k = side * vert * smoothstep(0.25, 0.85, w + 0.2 * (1.0 - vUv.y));
        float pulse = 0.85 + 0.15 * sin(uTime * 1.2 + vSeed * 6.28);
        float a = k * 0.7 * pulse * vDim;
        gl_FragColor = vec4(mix(uCol, vec3(1.0, 0.7, 0.92), 0.2) * 1.6, a);
      }
    `,
  });
  m.userData.ownedMaterial = true;
  return m;
}

/** Pink light bleeding up the inside of the steel box walls (vertical band, fades upward). */
function rimGlowGeometry(ix, iz) {
  const pos = [], uv = [], y0 = BED_Y + 0.05, y1 = RIM_TOP + 0.02;
  const P = [[-ix, -iz], [ix, -iz], [ix, iz], [-ix, iz]];
  for (let e = 0; e < 4; e++) {
    const a = P[e], b = P[(e + 1) % 4];
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function rimGlowMaterial(uTime) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: ORE_COL.clone() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uTime; varying vec2 vUv;
      void main(){ float k = pow(max(0.0, 1.0 - vUv.y), 1.4) * (0.85 + 0.15 * sin(uTime * 1.35));
        gl_FragColor = vec4(uCol * 1.4, k * 0.55); }`,
  });
  m.userData.ownedMaterial = true;
  return m;
}

// Camera-facing quad billboards shared by the ore sparkles and resource motes.
// These used to be GL_POINTS sprites. GL clips a point primitive by its CENTRE vertex, so a round
// HDR sprite near the viewport border (pit off to the side of the screen) vanished/appeared as a
// WHOLE disc, and bloom turned each of those pops into a flashing circular halo. The old 7 rad/s
// alpha flicker made it worse. Real triangles clip per-pixel at the screen edge instead.
// Each instance is a 4-vertex quad expanded in view space around its animated centre, sized in
// metres with a ~1 px floor (alpha scaled by the lost area so far motes don't blink), and faded out
// close to the lens.
const BILLBOARD = /* glsl */`
vec4 billboardClip(vec3 centre, float halfM, inout float alpha, out vec2 corner) {
  vec4 mv = modelViewMatrix * vec4(centre, 1.0);
  float dist = max(0.05, -mv.z);
  float pxPerM = projectionMatrix[1][1] * 540.0 / dist;
  float px = halfM * pxPerM;
  if (px < 0.75) { float k = px / 0.75; alpha *= k * k; halfM = 0.75 / pxPerM; }
  alpha *= smoothstep(1.2, 4.0, dist);
  corner = position.xy;
  mv.xy += position.xy * halfM;
  return projectionMatrix * mv;
}
`;

/** Unit quad (corners ±1) instanced over per-point attributes; bounds are irrelevant (frustumCulled off). */
function quadCloudGeometry(pos, attrs) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
  for (const [name, arr] of Object.entries(attrs)) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(arr), 1));
  g.instanceCount = pos.length / 3;
  return g;
}

function makeSparkleMat(uTime) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: ORE_COL.clone() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: `
      uniform float uTime;
      attribute vec3 aPos;
      attribute float aSeed;
      attribute float aDim;
      varying float vA;
      varying vec2 vQ;
      ${BILLBOARD}
      void main() {
        float t = fract(uTime * (0.16 + aSeed * 0.1) + aSeed * 7.0);
        vec3 p = aPos;
        p.x += sin(uTime * 1.1 + aSeed * 6.28) * 0.12 * t;
        p.z += cos(uTime * 0.9 + aSeed * 4.1) * 0.12 * t;
        p.y += t * 1.9;
        // gentle twinkle (was a 7 rad/s strobe)
        vA = sin(t * 3.14159) * aDim * (0.8 + 0.2 * sin(uTime * 1.6 + aSeed * 40.0));
        gl_Position = billboardClip(p, 0.07 + vA * 0.1, vA, vQ);
      }
    `,
    fragmentShader: `
      uniform vec3 uCol;
      varying float vA;
      varying vec2 vQ;
      void main() {
        float d = abs(vQ.x) + abs(vQ.y);          // diamond
        if (d > 1.0) discard;
        float core = exp(-d * d * 7.0);
        float star = max(0.0, 1.0 - abs(vQ.x) * 7.0) * (1.0 - abs(vQ.y)) + max(0.0, 1.0 - abs(vQ.y) * 7.0) * (1.0 - abs(vQ.x));
        float k = core + star * 0.5;
        gl_FragColor = vec4(mix(uCol, vec3(1.0), 0.45) * 1.6 * k, vA * k);
      }
    `,
  });
  mat.userData.ownedMaterial = true;
  return mat;
}

function pulseGlow(state, t) {
  state.uTime.value = t;
  const k = 0.16 + 0.05 * Math.sin(t * 1.35);
  for (const m of state.rockMats) m.emissiveIntensity = k;
}

/** Rail occupancy → GPU buffers. Compares Uint8 flags, not Float32 vs JS doubles. */
function syncRailDim(state, world) {
  if (!world?.railAtCell) return;
  for (const set of state.sets) {
    const { cells, targets, dimmed } = set;
    for (let i = 0; i < cells.length; i++) {
      const next = world.railAtCell(cells[i]) ? 1 : 0;
      if (dimmed[i] === next) continue;
      dimmed[i] = next;
      for (const [mesh, idx, dimCol] of targets[i]) {
        mesh.setColorAt(idx, next ? dimCol : _cFull);
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  const dAttr = state.sparkle?.geometry?.attributes?.aDim;
  if (!dAttr || !state.sparkleCells) return;
  const arr = dAttr.array, flags = state.sparkleDimmed;
  let dirty = false;
  for (let i = 0; i < state.sparkleCells.length; i++) {
    const next = world.railAtCell(state.sparkleCells[i]) ? 1 : 0;
    if (flags[i] === next) continue;
    flags[i] = next;
    arr[i] = next ? SPARK_DIM : 1;
    dirty = true;
  }
  if (dirty) dAttr.needsUpdate = true;
}

/**
 * @param {Map<number,string>} ore  cell index -> 'ore' | 'copper' | 'scrap'
 * @param {(x:number,z:number)=>number} baseHeightAt
 * @param {(i:number,j:number)=>{x:number,z:number}} cellCenter
 * @param {THREE.Group} [oreGroup]  if given, meshes are added to it (existing children are removed + disposed)
 * @param {{ blocked?: (x:number, z:number) => boolean }} [opts]  world-space probe: true where the excavation must not reach
 * @returns {THREE.Object3D[]} the top-level objects created (one group per cluster + sparkles)
 */
export function buildOreVisuals(ore, baseHeightAt, cellCenter, oreGroup, opts = {}) {
  if (oreGroup) {
    for (const ch of [...oreGroup.children]) {
      oreGroup.remove(ch);
      disposeOwned(ch);
    }
    oreGroup.userData.oreGlow = null;
  }
  const out = [];
  const uTime = { value: 0 };
  const pitMat = toon(0xffffff, { vertexColors: true, flatShading: true, grime: 0.05 });
  // matte cool-grey steel: a little grey emissive keeps the shadow side from going navy
  const steelMat = toon(0xffffff, { vertexColors: true, flatShading: true, grime: 0.03, emissive: 0x3c434d, emissiveIntensity: 1 });
  // Lit cel rock (facets + shadows) with a pink emissive floor so the bed always reads as glowing ore.
  // Two ink ids alternate between neighbouring chunks so the Surface-ID pass inks every boulder.
  const rockMats = [1733, 1734].map((inkId) => {
    const m = toon(0xffffff, { vertexColors: true, flatShading: true, grime: 0, emissive: 0xff2fb0, emissiveIntensity: 0.16, inkId, noCache: true });
    m.userData.ownedMaterial = true;
    return m;
  });
  // Floor grate: same cel steel, nudged toward the eye so its tread never fights the slab lips / rim it rests on.
  const grateMat = toon(0xffffff, { vertexColors: true, flatShading: true, grime: 0.04, emissive: 0x2a313c, emissiveIntensity: 1, noCache: true });
  grateMat.polygonOffset = true; grateMat.polygonOffsetFactor = -1; grateMat.polygonOffsetUnits = -2;
  grateMat.userData.ownedMaterial = true;
  const crackMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  crackMat.userData.ownedMaterial = true;
  const cutStencilMat = cutterStencilMaterial();
  const cutMat = cutterMaterial();
  const wispMat = wispMaterial(uTime);
  const rimGlowMat = rimGlowMaterial(uTime);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let seed = 11;
  const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
  const tiles = Array.from({ length: N_TILE_VARIANTS }, () => tileGeometry(rnd));

  const setsByType = new Map();
  const sparkPos = [], sparkSeed = [], sparkDim = [], sparkleCells = [];
  const orePits = [], oreRimGrinds = [];

  for (const cl of clusterCells(ore)) {
    if (!PALETTE[cl.type]) continue;
    const a = cellCenter(cl.i0, cl.j0), b = cellCenter(cl.i1, cl.j1);
    const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
    const hx = (b.x - a.x) / 2 + CELL / 2 + BOX_PAD, hz = (b.z - a.z) / 2 + CELL / 2 + BOX_PAD;
    const by = baseHeightAt(cx, cz);
    if (![cx, cz, hx, hz, by].every(Number.isFinite)) continue;
    const toWorld = (x, z) => [cx + x, cz + z];
    const blocked = opts.blocked
      ? (x, z) => opts.blocked(x, z) || Math.abs(baseHeightAt(x, z) - by) > 0.05
      : (x, z) => Math.abs(baseHeightAt(x, z) - by) > 0.05;
    const blockedLocal = (x, z) => blocked(cx + x, cz + z);
    const g = new THREE.Group();
    g.name = `oreSeam:${cl.i0},${cl.j0}`;
    g.position.set(cx, by, cz);
    g.userData.oreCluster = { type: cl.type, i0: cl.i0, j0: cl.j0, i1: cl.i1, j1: cl.j1, hx, hz };

    const S = outline(hx, hz, rnd, blockedLocal);
    const pitInfo = pitBounds(S, cx, cz, by, cl);
    orePits.push(pitInfo);
    oreRimGrinds.push(...rimGrinds(cx, cz, by, hx, hz, cl));
    const cutterGeo = cutterGeometry(S, hx, hz, 0.004);
    const cutterStencil = new THREE.Mesh(cutterGeo, cutStencilMat);
    cutterStencil.renderOrder = -8;
    cutterStencil.name = 'orePitStencil';
    const cutter = new THREE.Mesh(cutterGeo, cutMat);
    cutter.renderOrder = -7;
    cutter.name = 'orePitMask';
    const T = cavityGeometry(S, rnd);
    const plateStarts = slabGeometry(T, S, rnd);
    rubble(T, S, rnd, blocked, toWorld);
    const pit = new THREE.Mesh(T.geo(), pitMat);
    pit.receiveShadow = true;
    pit.name = 'orePit';
    const cracks = new THREE.Mesh(crackGeometry(S, plateStarts, rnd, blocked, toWorld, 0.012), crackMat);
    cracks.renderOrder = 1;
    const frame = new THREE.Mesh(boxGeometry(hx, hz, rnd), steelMat);
    frame.castShadow = true; frame.receiveShadow = true;
    frame.name = 'oreFrame';
    const grate = new THREE.Mesh(grateGeometry(pitInfo, cx, cz, hx, hz), grateMat);
    grate.castShadow = true; grate.receiveShadow = true;
    grate.name = 'oreGrate';
    g.add(cutterStencil, cutter, pit, cracks, frame, grate);
    const svc = servicesGeometry(S, hx, hz, rnd);
    if (svc) { const sm = new THREE.Mesh(svc, steelMat); sm.castShadow = true; sm.receiveShadow = true; sm.name = 'oreServices'; g.add(sm); }

    // boulder tiles + wisps, one instance per cell
    const nx = cl.i1 - cl.i0 + 1, nz = cl.j1 - cl.j0 + 1;
    const byVar = Array.from({ length: N_TILE_VARIANTS }, () => []);
    for (const ci of cl.cells) byVar[Math.floor(rnd() * N_TILE_VARIANTS)].push(ci);
    let set = setsByType.get(cl.type);
    if (!set) { set = { cells: [], targets: [] }; setsByType.set(cl.type, set); }
    const slot = new Map();
    for (const ci of cl.cells) { slot.set(ci, set.cells.length); set.cells.push(ci); set.targets.push([]); }
    const mound = (i, j) => {
      const u = nx > 1 ? (i - cl.i0 - (nx - 1) / 2) / (nx / 2) : 0, v = nz > 1 ? (j - cl.j0 - (nz - 1) / 2) / (nz / 2) : 0;
      return Math.max(0, 1 - (u * u + v * v) / 2);
    };
    byVar.forEach((list, v) => {
      if (!list.length) return;
      const meshes = tiles[v].map((geo, h) => {
        const rocks = new THREE.InstancedMesh(geo.clone(), rockMats[h], list.length);
        rocks.name = 'oreBoulders';
        rocks.receiveShadow = true;
        rocks.castShadow = true;
        return rocks;
      });
      list.forEach((ci, k) => {
        const i = ci % GRID_W, j = Math.floor(ci / GRID_W), c = cellCenter(i, j);
        const off = -0.3 + 0.16 * mound(i, j);   // tops stay just under the floor grate
        m4.compose(p3.set(c.x - cx, off, c.z - cz), q4.setFromAxisAngle(up, Math.floor(rnd() * 4) * Math.PI / 2), s3.set(1, 1, 1));
        for (const rocks of meshes) {
          rocks.setMatrixAt(k, m4);
          rocks.setColorAt(k, _cFull);
          set.targets[slot.get(ci)].push([rocks, k, _cDimRock]);
        }
      });
      for (const rocks of meshes) { rocks.instanceColor.needsUpdate = true; rocks.computeBoundingSphere(); g.add(rocks); }
    });
    const wisps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), wispMat, cl.cells.length);
    wisps.renderOrder = 2;
    wisps.frustumCulled = false;
    cl.cells.forEach((ci, k) => {
      const i = ci % GRID_W, j = Math.floor(ci / GRID_W), c = cellCenter(i, j);
      m4.compose(p3.set(c.x - cx + (rnd() - 0.5) * 0.6, -0.15, c.z - cz + (rnd() - 0.5) * 0.6), q4.identity(), s3.set(2.4 + rnd() * 0.6, 1.7 + rnd() * 0.9 + 0.5 * mound(i, j), 1));
      wisps.setMatrixAt(k, m4);
      wisps.setColorAt(k, _cFull);
      set.targets[slot.get(ci)].push([wisps, k, _cDimGlow]);
      for (let p = 0; p < SPARK_PER; p++) {
        sparkPos.push(c.x + (rnd() - 0.5) * 1.7, by - 0.05 + rnd() * 0.2, c.z + (rnd() - 0.5) * 1.7);
        sparkSeed.push(rnd());
        sparkDim.push(1);
        sparkleCells.push(ci);
      }
    });
    wisps.instanceColor.needsUpdate = true;
    g.add(wisps);
    const spill = new THREE.Mesh(rimGlowGeometry(hx - RIM_W - 0.005, hz - RIM_W - 0.005), rimGlowMat);
    spill.renderOrder = 2;
    g.add(spill);
    g.userData.bounds = new THREE.Box3().setFromObject(g);
    oreGroup?.add(g);
    out.push(g);
  }
  tiles.flat().forEach(t => t.dispose());

  out.orePits = orePits;
  out.oreRimGrinds = oreRimGrinds;
  if (oreGroup) Object.assign(oreGroup.userData, { orePits, oreRimGrinds });

  const sets = [...setsByType.values()].map(s => ({ ...s, dimmed: new Uint8Array(s.cells.length) }));
  let sparkle = null;
  if (sparkPos.length) {
    const geo = quadCloudGeometry(sparkPos, { aSeed: sparkSeed, aDim: sparkDim });
    sparkle = new THREE.Mesh(geo, makeSparkleMat(uTime));
    sparkle.name = 'oreSparkles';
    sparkle.frustumCulled = false;
    sparkle.renderOrder = 3;
    oreGroup?.add(sparkle);
    out.push(sparkle);
  }

  const sparkleDimmed = new Uint8Array(sparkleCells.length);
  const state = { uTime, rockMats, sets, sparkle, sparkleCells, sparkleDimmed };
  // Pulse + rail dim share World.update's clock (world.js calls oreGlow.update). No onBeforeRender.
  if (oreGroup) {
    oreGroup.userData.oreGlow = {
      update(t, world) {
        pulseGlow(state, t);
        syncRailDim(state, world);
      },
    };
  }
  return out;
}

/** World-space excavation opening of one cluster: the jagged lip polygon (outline samples pushed out) + AABB. */
function pitBounds(S, cx, cz, y, cl) {
  const poly = S.map(q => [cx + q.o[0], cz + q.o[1]]);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { id: `${cl.i0},${cl.j0}`, type: cl.type, x0, x1, z0, z1, y, cx, cz, poly };
}

const RIM_TRIM = 0.3; // corner gap: > world GRIND_JOIN so the four edges stay separate lines (no 90° wrap)
/** The four straight coping lines along the steel box's top rim (centre of the RIM_W-wide wall top). */
function rimGrinds(cx, cz, by, hx, hz, cl) {
  const y = by + RIM_TOP, ex = hx - RIM_W / 2, ez = hz - RIM_W / 2, t = RIM_TRIM, id = `ore:${cl.i0},${cl.j0}`;
  const line = (side, x0, z0, x1, z1) => ({ id: `${id}:${side}`, name: 'Ore Pit Rim', kind: 'rail', pts: [[x0, y, z0], [x1, y, z1]] });
  return [
    line('N', cx - ex + t, cz - ez, cx + ex - t, cz - ez),
    line('S', cx - ex + t, cz + ez, cx + ex - t, cz + ez),
    line('W', cx - ex, cz - ez + t, cx - ex, cz + ez - t),
    line('E', cx + ex, cz - ez + t, cx + ex, cz + ez - t),
  ];
}

/**
 * Skateable heavy steel floor grate bolted flush over an excavation (local to the cluster group).
 *   - inner field: bearing bars spanning the containment box between its rims (tops at +0.028, under the
 *     0.04 rim coping so the coping still reads as the grind edge), cross ties, and I-beam joists below.
 *   - outer ring: four panels from the box wall out to the opening's bounding rect, bearing bars running
 *     box → lip (tops at +0.045, 1.5 cm proud of the slab lips), a bolted angle-iron frame around the rect.
 * Bars are chunky with wide gaps so the glowing ore, cavity and haze stay clearly visible underneath.
 */
const GRATE_PITCH = 0.24, GRATE_BAR = 0.06;
const G_BAR = C(0x5a6880), G_TIE = C(0x343e50), G_BEAM = C(0x232b38), G_FRAME = C(0x414d61), G_FRAME_HI = C(0x8d9bb0);
function grateGeometry(pit, cx, cz, hx, hz) {
  const parts = [];
  const ix = hx - RIM_W, iz = hz - RIM_W;
  // field(x0..x1, z0..z1): bearing bars along `along` ('x' or 'z'), ties across, tops at yTop
  const field = (x0, x1, z0, z1, along, yTop, h, beams) => {
    const W = x1 - x0, D = z1 - z0;
    if (W < 0.05 || D < 0.05) return;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, yc = yTop - h / 2;
    const span = along === 'x' ? W : D, across = along === 'x' ? D : W;
    const n = Math.max(1, Math.round(across / GRATE_PITCH));
    for (let k = 0; k < n; k++) {
      const o = -across / 2 + across * (k + 0.5) / n;
      parts.push(along === 'x' ? boxAt(W, h, GRATE_BAR, mx, yc, mz + o, G_BAR) : boxAt(GRATE_BAR, h, D, mx + o, yc, mz, G_BAR));
    }
    const nt = Math.max(1, Math.round(span / 0.75));
    for (let k = 0; k <= nt; k++) {                          // cross ties (slightly lower top → no coplanar faces)
      const o = -span / 2 + span * k / nt, ty = yTop - 0.006 - (h - 0.012) / 2;
      const c = Math.max(-span / 2 + 0.02, Math.min(span / 2 - 0.02, o));
      parts.push(along === 'x' ? boxAt(0.035, h - 0.012, D, mx + c, ty, mz, G_TIE) : boxAt(W, h - 0.012, 0.035, mx, ty, mz + c, G_TIE));
    }
    if (beams) {                                              // I-beam joists under the field, across the bars
      const nb = Math.max(1, Math.round(span / 1.6));
      for (let k = 0; k < nb; k++) {
        const o = -span / 2 + span * (k + 0.5) / nb, y0 = yTop - h;
        if (along === 'x') {
          parts.push(boxAt(0.12, 0.025, D, mx + o, y0 - 0.0125, mz, G_BEAM));
          parts.push(boxAt(0.035, 0.16, D, mx + o, y0 - 0.105, mz, G_BEAM));
          parts.push(boxAt(0.12, 0.025, D, mx + o, y0 - 0.2, mz, G_BEAM));
        } else {
          parts.push(boxAt(W, 0.025, 0.12, mx, y0 - 0.0125, mz + o, G_BEAM));
          parts.push(boxAt(W, 0.16, 0.035, mx, y0 - 0.105, mz + o, G_BEAM));
          parts.push(boxAt(W, 0.025, 0.12, mx, y0 - 0.2, mz + o, G_BEAM));
        }
      }
    }
  };
  // inner field inside the box rims, bars along the long axis
  field(-ix, ix, -iz, iz, hx >= hz ? 'x' : 'z', 0.028, 0.03, true);
  // outer ring: bars run from the box wall out toward the lip
  const lx0 = pit.x0 - cx - 0.06, lx1 = pit.x1 - cx + 0.06, lz0 = pit.z0 - cz - 0.06, lz1 = pit.z1 - cz + 0.06;
  const OT = 0.045, OH = 0.03;
  field(lx0, lx1, lz0, -hz, 'z', OT, OH, false);
  field(lx0, lx1, hz, lz1, 'z', OT, OH, false);
  field(lx0, -hx, -hz, hz, 'x', OT, OH, false);
  field(hx, lx1, -hz, hz, 'x', OT, OH, false);
  // bolted angle-iron frame around the outer rect (rests on the plaza, top 0.055)
  const fw = 0.1, fy = 0.055, W = lx1 - lx0, D = lz1 - lz0, mx = (lx0 + lx1) / 2, mz = (lz0 + lz1) / 2;
  for (const z of [lz0, lz1]) {
    parts.push(boxAt(W + fw, fy, fw, mx, fy / 2, z, G_FRAME));
    parts.push(boxAt(W + fw, 0.012, 0.025, mx, fy + 0.006, z + (z < 0 ? -fw / 2 + 0.0125 : fw / 2 - 0.0125), G_FRAME_HI));
  }
  for (const x of [lx0, lx1]) {
    parts.push(boxAt(fw, fy, D - fw, x, fy / 2, mz, G_FRAME));
    parts.push(boxAt(0.025, 0.012, D - fw, x + (x < 0 ? -fw / 2 + 0.0125 : fw / 2 - 0.0125), fy + 0.006, mz, G_FRAME_HI));
  }
  const bolt = (x, z) => parts.push(cyl(0.02, 0.024, 0.02, 6, PIT.bolt, g => g.translate(x, fy + 0.01, z)));
  for (let x = lx0 + 0.4; x <= lx1 - 0.4; x += 0.9) { bolt(x, lz0); bolt(x, lz1); }
  for (let z = lz0 + 0.4; z <= lz1 - 0.4; z += 0.9) { bolt(lx0, z); bolt(lx1, z); }
  const geo = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return geo;
}

/** Ray-cast point-in-polygon on a pit's lip polygon. */
export function pointInPit(pit, x, z) {
  if (x < pit.x0 || x > pit.x1 || z < pit.z0 || z > pit.z1) return false;
  const P = pit.poly;
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from (x, z) to a pit's lip polygon edge (0 inside). */
export function pitDistance(pit, x, z) {
  if (pointInPit(pit, x, z)) return 0;
  const P = pit.poly;
  let best = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [ax, az] = P[j], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Call from World.update so rail-on-ore cells dim. Safe no-op if visuals were not built. */
export function updateOreVisuals(oreGroup, time, world) {
  oreGroup?.userData.oreGlow?.update(time, world);
}

// ---------------------------------------------------------------------------------------------
// Trick-gated resource nodes (MAP.resources): Copper wall conduits, Carbon blast grates and Resin
// gap pods. Pure decoration — nothing here feeds heightAt / wall collision. One shared uTime drives
// every shader; per-node glow materials let a harvest flash just that node.
// ---------------------------------------------------------------------------------------------
const RES_COL = {
  copper: new THREE.Color(0xd8792f), copperHot: new THREE.Color(0xffa057),
  turq: new THREE.Color(0x2fe8d2), cyan: new THREE.Color(0x6ff6ff),
  ember: new THREE.Color(0xff7a1a), amber: new THREE.Color(0xffb01f),
  lime: new THREE.Color(0xb6ff3b), gold: new THREE.Color(0xffd84a),
};
const COPPER_METAL = new THREE.Color(0xc87533), COPPER_DARK = new THREE.Color(0x7a3f1c);
const HAZ_A = new THREE.Color(0xffb01f), HAZ_B = new THREE.Color(0x16181f);

const cylAt = (r0, r1, h, seg, c, fn) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); fn?.(g); return tint(g, c); };
function merged(parts) {
  const geo = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return geo;
}
/** HDR unlit glow (blooms); `k` = brightness multiplier set every frame by the node pulse. */
function glowMat(col, opts = {}) {
  const m = new THREE.MeshBasicMaterial({ color: col.clone(), toneMapped: false, ...opts });
  m.userData.ownedMaterial = true;
  m.userData.base = col.clone();
  return m;
}
const setGlow = (m, k) => m.color.setRGB(m.userData.base.r * k, m.userData.base.g * k, m.userData.base.b * k);

/** Downward-marching chevrons (instanced via an aK attribute). */
function chevronMat(uTime, col, speed = 1.6) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: col.clone() }, uBoost: { value: 0 }, uDim: { value: 1 } },
    toneMapped: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `attribute float aK; varying float vK; void main(){ vK = aK; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uTime, uBoost, uDim; varying float vK;
      void main(){ float w = 0.5 + 0.5 * sin(vK * 1.35 + uTime * ${speed.toFixed(2)} * 3.0);
        float k = (0.35 + 1.5 * pow(w, 3.0) + uBoost * 2.5) * uDim;
        gl_FragColor = vec4(uCol * k, 1.0); }`,
  });
  m.userData.ownedMaterial = true;
  return m;
}

/** Rising motes (embers / resin drips upward / copper sparks) in a local box. */
function moteCloud(uTime, col, pts, rise, size = 6) {
  const pos = [], seed = [];
  for (const p of pts) { pos.push(p[0], p[1], p[2]); seed.push(p[3]); }
  const geo = quadCloudGeometry(pos, { aSeed: seed });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: col.clone() }, uBoost: { value: 0 }, uDim: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: `uniform float uTime, uBoost; attribute vec3 aPos; attribute float aSeed; varying float vA; varying vec2 vQ;
      ${BILLBOARD}
      void main(){ float t = fract(uTime * (0.22 + aSeed * 0.18) + aSeed * 7.13); vec3 p = aPos;
        p.x += sin(uTime * 1.9 + aSeed * 31.0) * 0.12; p.z += cos(uTime * 1.4 + aSeed * 17.0) * 0.12;
        p.y += t * ${rise.toFixed(2)} * (1.0 + uBoost);
        vA = sin(t * 3.14159) * (0.7 + uBoost);
        gl_Position = billboardClip(p, ${(size * 0.0075).toFixed(4)} + vA * 0.035, vA, vQ); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uDim; varying float vA; varying vec2 vQ;
      void main(){ float d = dot(vQ, vQ); if (d > 1.0) discard;
        float c = exp(-d * 3.0) * (1.0 - d); gl_FragColor = vec4(uCol * 1.6 * c, vA * c * uDim); }`,
  });
  mat.userData.ownedMaterial = true;
  const cloud = new THREE.Mesh(geo, mat);
  cloud.frustumCulled = false;
  cloud.renderOrder = 3;
  return cloud;
}

/** Chevron "V" pointing -Y, built in the XY plane, tagged with aK. */
function chevronGeo(k, cx, cy, size = 0.36, thick = 0.09) {
  const parts = [];
  for (const s of [1, -1]) {
    const g = new THREE.PlaneGeometry(size, thick);
    g.rotateZ(s * Math.PI / 4);
    g.translate(cx + s * size * 0.34, cy + size * 0.34, 0);
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const geo = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  const n = geo.attributes.position.count;
  geo.setAttribute('aK', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1));
  return geo;
}

// --- Copper: vert-grab wall conduit --------------------------------------------------------------
// Local frame: origin = conduit centre on the cliff face, +Z = outward wall normal, X along the wall.
function buildCopper(r, baseHeightAt, frameMat, uTime, rnd) {
  const g = new THREE.Group();
  // Find the real cliff face behind the conduit so the bracket sits flush.
  const floorY = r.floorY ?? -3;
  let face = 0;
  for (let d = 0; d <= 3; d += 0.05) {
    if (baseHeightAt(r.x - r.nx * d, r.z - r.nz * d) > floorY + 2.5) { face = d; break; }
  }
  const W = r.w, H = r.h;
  const parts = [];
  // Backplate + heavy L brackets + bolts.
  parts.push(boxAt(W + 0.7, H + 0.9, 0.16, 0, 0, 0.08, GUN));
  parts.push(boxAt(W + 0.9, 0.16, 0.34, 0, (H + 0.9) / 2, 0.17, GUN_HI));
  parts.push(boxAt(W + 0.9, 0.16, 0.34, 0, -(H + 0.9) / 2, 0.17, GUN_HI));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    parts.push(cylAt(0.07, 0.07, 0.08, 6, STEEL, c => c.rotateX(Math.PI / 2).translate(sx * (W / 2 + 0.2), sy * (H / 2 + 0.28), 0.2)));
  }
  // Hazard tabs top/bottom.
  for (let k = -3; k <= 3; k++) parts.push(boxAt(0.3, 0.06, 0.02, k * 0.42, (H + 0.9) / 2 - 0.1, 0.35, k % 2 ? HAZ_B : HAZ_A));
  // Twin vertical copper busbars + insulator stand-offs.
  for (const sx of [-1, 1]) {
    parts.push(boxAt(0.18, H + 1.3, 0.16, sx * W * 0.36, 0, 0.32, COPPER_METAL));
    parts.push(boxAt(0.22, 0.06, 0.2, sx * W * 0.36, (H + 1.3) / 2, 0.32, COPPER_DARK));
    for (const sy of [-1, 1]) parts.push(cylAt(0.08, 0.1, 0.16, 8, BLACK, c => c.rotateX(Math.PI / 2).translate(sx * W * 0.36, sy * H * 0.4, 0.2)));
  }
  // Horizontal copper drum between the busbars (coil former).
  parts.push(cylAt(0.24, 0.24, W * 0.62, 12, COPPER_METAL, c => c.rotateZ(Math.PI / 2).translate(0, 0, 0.52)));
  for (const sx of [-1, 1]) parts.push(cylAt(0.32, 0.32, 0.08, 12, GUN_HI, c => c.rotateZ(Math.PI / 2).translate(sx * W * 0.31, 0, 0.52)));
  // Protruding harvest-core housing.
  parts.push(cylAt(0.3, 0.36, 0.42, 8, GUN_HI, c => c.rotateX(Math.PI / 2).translate(0, 0, 0.84)));
  const metal = new THREE.Mesh(merged(parts), frameMat);
  metal.castShadow = true; metal.receiveShadow = true;
  g.add(metal);

  // Glowing turquoise induction coils.
  const coilMat = glowMat(RES_COL.turq);
  const coilParts = [];
  const nCoil = 5;
  for (let k = 0; k < nCoil; k++) {
    const t = new THREE.TorusGeometry(0.29, 0.045, 6, 18);
    t.rotateY(Math.PI / 2); t.translate((k - (nCoil - 1) / 2) * (W * 0.5 / (nCoil - 1)), 0, 0.52);
    t.deleteAttribute('uv'); coilParts.push(t.index ? t.toNonIndexed() : t);
  }
  const coils = new THREE.Mesh(merged(coilParts), coilMat);
  g.add(coils);
  // Harvest core: cyan lens + spinning copper crystal.
  const coreMat = glowMat(RES_COL.cyan);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 16).rotateX(Math.PI / 2).translate(0, 0, 1.07), coreMat);
  const crystalMat = glowMat(RES_COL.copperHot);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), crystalMat);
  crystal.position.set(0, 0, 1.3);
  crystal.scale.set(1, 1, 1.5);
  g.add(lens, crystal);
  // Soft additive halo disc facing outward.
  const haloMat = new THREE.MeshBasicMaterial({ color: RES_COL.turq.clone().multiplyScalar(0.6), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
  haloMat.userData.ownedMaterial = true;
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.4, 1.25, 28).translate(0, 0, 1.0), haloMat);
  halo.renderOrder = 2;
  g.add(halo);

  // Height chevrons down the cliff face to the yard floor + floor line-up strip for the Quarter Pipe.
  const drop = r.y - H / 2 - 0.5 - floorY;
  const chevParts = [];
  const step = 0.62;
  let k = 0;
  for (let yy = -H / 2 - 0.7; yy > -H / 2 - 0.5 - drop + 0.3; yy -= step) chevParts.push(chevronGeo(k++, 0, yy, 0.7, 0.15).translate(0, 0, 0.16));   // proud of the cliff mural
  {   // dark backing strip so the chevrons pop against the mural
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.3, drop).translate(0, -H / 2 - 0.5 - drop / 2, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x101722 }));
    back.material.userData.ownedMaterial = true;
    g.add(back);
  }
  for (const sx of [-1, 1]) {   // twin side rails of the stripe
    const s = new THREE.PlaneGeometry(0.09, drop).translate(sx * 0.55, -H / 2 - 0.5 - drop / 2, 0.16);
    s.deleteAttribute('uv'); s.deleteAttribute('normal');
    const sg = s.index ? s.toNonIndexed() : s;
    sg.setAttribute('aK', new THREE.Float32BufferAttribute(new Float32Array(sg.attributes.position.count).fill(-6), 1));
    chevParts.push(sg);
  }
  // Floor arrows on the yard floor pointing at the wall (line up your Quarter Pipe here).
  for (let a = 0; a < 5; a++) {
    const c = chevronGeo(k++ + 2, 0, 0, 1.0, 0.18);
    c.rotateX(Math.PI / 2);          // lay flat; the V now points -Z (into the wall)
    c.translate(0, floorY + 0.035 - r.y, 1.6 + a * 0.95);
    chevParts.push(c);
  }
  const chevMat = chevronMat(uTime, RES_COL.copperHot);
  const chev = new THREE.Mesh(merged(chevParts), chevMat);
  chev.renderOrder = 1;
  g.add(chev);
  // Copper spark motes drifting up off the core.
  const motes = [];
  for (let i = 0; i < 10; i++) motes.push([(rnd() - 0.5) * W * 0.7, -0.3 + rnd() * 0.4, 0.6 + rnd() * 0.6, rnd()]);
  const mote = moteCloud(uTime, RES_COL.cyan, motes, 1.4, 4);
  g.add(mote);

  g.position.set(r.x - r.nx * face, r.y, r.z - r.nz * face);
  g.rotation.y = Math.atan2(r.nx, r.nz);
  const node = { r, group: g, flash: 0, phase: rnd() * 6.28 };
  node.update = (t, dim) => {
    const f = node.flash, hum = 0.5 + 0.5 * Math.sin(t * 3.2 + node.phase);
    setGlow(coilMat, (1.1 + 0.6 * hum + 2.2 * f) * dim);
    setGlow(coreMat, (1.5 + 0.9 * Math.sin(t * 5.1 + node.phase) ** 2 + 3 * f) * dim);
    setGlow(crystalMat, (1.8 + 0.5 * hum + 3 * f) * dim);
    crystal.rotation.z = t * 1.6 + node.phase;
    crystal.position.z = 1.3 + 0.05 * Math.sin(t * 2.1 + node.phase) + 0.25 * f;
    haloMat.opacity = (0.18 + 0.2 * hum + 0.6 * f) * dim;
    halo.scale.setScalar(1 + 0.08 * hum + 0.5 * f);
    chevMat.uniforms.uBoost.value = f; chevMat.uniforms.uDim.value = dim;
    mote.material.uniforms.uBoost.value = f; mote.material.uniforms.uDim.value = dim;
  };
  return node;
}

// --- Carbon: flush pressurized blast grate -------------------------------------------------------
// Local frame: origin at grate centre on the deck (y = r.y), long (manual) axis = local X.
function buildCarbon(r, baseHeightAt, frameMat, uTime, rnd) {
  const g = new THREE.Group();
  const alongX = r.axis !== 'z';
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
  const L = alongX ? r.x1 - r.x0 : r.z1 - r.z0, D = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
  const parts = [];
  const RIM = 0.22, TOP = 0.055;
  // Recessed frame (flush: never above y + 0.06).
  for (const s of [-1, 1]) {
    parts.push(boxAt(L, TOP - 0.01, RIM, 0, 0.01 + (TOP - 0.01) / 2, s * (D - RIM) / 2, GUN));
    parts.push(boxAt(RIM, TOP - 0.01, D - RIM * 2, s * (L - RIM) / 2, 0.01 + (TOP - 0.01) / 2, 0, GUN));
  }
  // Heavy slats across the manual direction.
  const pitch = 0.5, nS = Math.floor((L - RIM * 2) / pitch);
  for (let i = 0; i <= nS; i++) {
    const x = -L / 2 + RIM + (L - RIM * 2) * i / Math.max(1, nS);
    parts.push(boxAt(0.16, 0.025, D - RIM * 2, x, 0.0325, 0, i % 4 ? GUN_HI : GUN));
  }
  // Longitudinal stringers (every ~1.5 m) + steel bolts at the corners/mid-span.
  const nStr = Math.max(1, Math.round((D - RIM * 2) / 1.5));
  for (let j = 1; j < nStr; j++) parts.push(boxAt(L - RIM * 2, 0.02, 0.08, 0, 0.03, -D / 2 + RIM + (D - RIM * 2) * j / nStr, GUN));
  for (let x = -L / 2 + 0.11; x <= L / 2; x += Math.max(1.5, (L - 0.22) / Math.round(L / 2))) for (const s of [-1, 1]) {
    parts.push(cylAt(0.04, 0.04, 0.01, 6, STEEL, c => c.translate(x, TOP - 0.001, s * (D / 2 - 0.11))));
  }
  // Amber hazard edge trim (alternating blocks) — flush inlay on the rim tops.
  const blk = 0.5;
  for (const s of [-1, 1]) {
    for (let i = 0, x = -L / 2 + blk / 2; x < L / 2; x += blk, i++) parts.push(boxAt(blk * 0.98, 0.005, 0.12, x, TOP + 0.002, s * (D / 2 - RIM / 2), i % 2 ? HAZ_B : HAZ_A));
    for (let i = 0, z = -D / 2 + RIM + blk / 2; z < D / 2 - RIM; z += blk, i++) parts.push(boxAt(0.12, 0.005, blk * 0.98, s * (L / 2 - RIM / 2), TOP + 0.002, z, i % 2 ? HAZ_B : HAZ_A));
  }
  const metal = new THREE.Mesh(merged(parts), frameMat);
  metal.receiveShadow = true;
  g.add(metal);

  // Glowing ember bed under the slats: animated heat shimmer flowing along the manual axis.
  const heatMat = new THREE.ShaderMaterial({
    uniforms: { uTime, uBoost: { value: 0 }, uDim: { value: 1 }, uLen: { value: L }, uA: { value: RES_COL.ember.clone() }, uB: { value: RES_COL.amber.clone() } },
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    vertexShader: `varying vec2 vP; uniform float uLen; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime, uBoost, uDim; uniform vec3 uA, uB; varying vec2 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 p = vP * 1.3; float a = n(p + vec2(-uTime * 0.9, uTime * 0.25)) * 0.6 + n(p * 2.3 + vec2(uTime * 0.5, -uTime * 0.7)) * 0.4;
        float pulse = 0.75 + 0.25 * sin(uTime * 2.2 + vP.x * 0.6);
        float k = (0.35 + 1.6 * a * a * pulse + uBoost * 2.2) * uDim;
        gl_FragColor = vec4(mix(uA, uB, a) * k, 1.0); }`,
  });
  heatMat.userData.ownedMaterial = true;
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(L - RIM * 2, D - RIM * 2).rotateX(-Math.PI / 2).translate(0, 0.02, 0), heatMat);
  bed.renderOrder = 1;
  g.add(bed);
  // Embers rising off the grate.
  const area = (L - RIM * 2) * (D - RIM * 2), motes = [];
  const nM = Math.min(70, Math.max(16, Math.round(area / 2)));
  for (let i = 0; i < nM; i++) motes.push([(rnd() - 0.5) * (L - RIM * 2), 0.06 + rnd() * 0.1, (rnd() - 0.5) * (D - RIM * 2), rnd()]);
  const mote = moteCloud(uTime, RES_COL.amber, motes, 1.6, 4);
  g.add(mote);
  // Arrow chevrons at both ends of the runway pointing along the manual axis.
  const chevParts = [];
  let k = 0;
  for (const s of [-1, 1]) for (let a = 0; a < 3; a++) {
    const c = chevronGeo(k++, 0, 0, 0.8, 0.16);
    c.rotateZ(s > 0 ? -Math.PI / 2 : Math.PI / 2);   // point along ∓X (inward)
    c.rotateX(Math.PI / 2);
    const u = s * (L / 2 + 0.65 + a * 0.75);
    const wx = alongX ? cx + u : cx, wz = alongX ? cz : cz - u;   // rotation.y = π/2 maps local +X to world -Z
    if (Math.abs(baseHeightAt(wx, wz) - r.y) > 0.05) { c.dispose(); continue; }   // only on flat deck
    c.translate(u, 0.03, 0);
    chevParts.push(c);
  }
  const chevMat = chevronMat(uTime, RES_COL.amber, 1.2);
  if (chevParts.length) {
    const chev = new THREE.Mesh(merged(chevParts), chevMat);
    chev.renderOrder = 1;
    g.add(chev);
  }

  g.position.set(cx, r.y, cz);
  if (!alongX) g.rotation.y = Math.PI / 2;
  const node = { r, group: g, flash: 0, phase: rnd() * 6.28 };
  node.update = (t, dim) => {
    heatMat.uniforms.uBoost.value = node.flash; heatMat.uniforms.uDim.value = dim;
    mote.material.uniforms.uBoost.value = node.flash; mote.material.uniforms.uDim.value = dim;
    chevMat.uniforms.uBoost.value = node.flash; chevMat.uniforms.uDim.value = dim;
  };
  return node;
}

// --- Resin: suspended gap pods + target ring ------------------------------------------------------
// Local frame: origin = pod/ring centre (x, y, z); span axis = local X, travel lane = local Z.
function buildResin(r, baseHeightAt, frameMat, uTime, rnd) {
  const g = new THREE.Group();
  const alongX = r.axis !== 'z';
  const S = r.span, R = Math.max(1.1, r.radius);
  const boomY = 3.0;                                    // boom height above the ring centre
  const mastU = S / 2 + 2.4;                            // mast sits off the end of the span, beside the lane
  const toW = (u) => alongX ? { x: r.x + u, z: r.z } : { x: r.x, z: r.z - u };   // rotation.y = π/2: local +X → world -Z
  // Pick the mast side whose ground is closest to the ring (and never a pit).
  let side = 1, best = -Infinity;
  for (const s of [1, -1]) { const w = toW(s * mastU), h = baseHeightAt(w.x, w.z); if (h > best + 0.2) { best = h; side = s; } }
  const baseY = Math.min(best, r.y - 0.5) - r.y;      // local y of the mast foot
  const parts = [];
  const mastH = boomY - baseY;
  // Cantilevered I-beam mast + foot plate + diagonal brace.
  parts.push(boxAt(0.3, mastH, 0.3, side * mastU, baseY + mastH / 2, 0, GUN));
  parts.push(boxAt(0.9, 0.12, 0.9, side * mastU, baseY + 0.06, 0, GUN_HI));
  parts.push(boxAt(0.38, 0.14, 0.38, side * mastU, boomY + 0.07, 0, GUN_HI));
  // Boom from mast across to past the far pod cluster.
  const boomA = side * mastU, boomB = -side * (S / 2 + 0.4), boomL = Math.abs(boomA - boomB);
  parts.push(boxAt(boomL, 0.2, 0.22, (boomA + boomB) / 2, boomY, 0, GUN));
  parts.push(boxAt(boomL, 0.04, 0.26, (boomA + boomB) / 2, boomY + 0.12, 0, HAZ_A));
  const brace = new THREE.BoxGeometry(0.12, 2.2, 0.12);
  brace.rotateZ(side * Math.PI / 4); brace.translate(side * (mastU - 0.75), boomY - 0.75, 0);
  parts.push(tint(brace, GUN_HI));
  // Cable hangers to each pod cluster + ring (thin steel), clamps on top of pods.
  const podU = [-S / 2, S / 2];
  for (const u of podU) {
    parts.push(boxAt(0.035, boomY - 0.75, 0.035, u, (boomY + 0.75) / 2, 0, STEEL));
    parts.push(cylAt(0.26, 0.32, 0.14, 8, GUN_HI, c => c.translate(u, 0.72, 0)));
  }
  for (const s of [-1, 1]) parts.push(boxAt(0.025, boomY - R - 0.05, 0.025, s * 0.35, (boomY + R + 0.05) / 2, 0, STEEL));
  const metal = new THREE.Mesh(merged(parts), frameMat);
  metal.castShadow = true;
  g.add(metal);

  // Pod clusters (translucent lime urethane shells + bright gold cores) — bob on their cables.
  const shellMat = new THREE.MeshBasicMaterial({ color: RES_COL.lime.clone().multiplyScalar(0.9), transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
  shellMat.userData.ownedMaterial = true;
  shellMat.userData.base = RES_COL.lime.clone().multiplyScalar(0.9);
  const coreMat = glowMat(RES_COL.gold);
  const pods = [];
  for (const u of podU) {
    const cl = new THREE.Group();
    cl.position.set(u, 0, 0);
    const shells = [], cores = [];
    const offs = [[0, 0.15, 0, 1], [0.32, -0.15, 0.22, 0.8], [-0.3, -0.2, -0.2, 0.85], [0.05, -0.5, 0.05, 0.7]];
    for (const [ox, oy, oz, sc] of offs) {
      const cap = new THREE.CapsuleGeometry(0.26 * sc, 0.55 * sc, 4, 10).translate(ox, oy, oz);
      cap.deleteAttribute('uv'); shells.push(cap.index ? cap.toNonIndexed() : cap);
      const core = new THREE.SphereGeometry(0.13 * sc, 8, 6).translate(ox, oy, oz);
      core.deleteAttribute('uv'); cores.push(core.index ? core.toNonIndexed() : core);
    }
    const shell = new THREE.Mesh(merged(shells), shellMat);
    shell.renderOrder = 2;
    cl.add(new THREE.Mesh(merged(cores), coreMat), shell);
    g.add(cl);
    pods.push(cl);
  }
  // Floating target ring: notched arc segments + inward chevrons, plane = span × up (you fly along Z).
  const ringMat = glowMat(RES_COL.lime);
  const ring = new THREE.Group();
  const segs = [];
  const nSeg = 8;
  for (let i = 0; i < nSeg; i++) {
    const t = new THREE.TorusGeometry(R + 0.2, 0.07, 6, 10, (Math.PI * 2 / nSeg) * 0.72);
    t.rotateZ(i * Math.PI * 2 / nSeg);
    t.deleteAttribute('uv'); segs.push(t.index ? t.toNonIndexed() : t);
  }
  const ringMesh = new THREE.Mesh(merged(segs), ringMat);
  ring.add(ringMesh);
  const goldMat = glowMat(RES_COL.gold);
  const tri = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.ConeGeometry(0.16, 0.38, 3).rotateZ(Math.PI).translate(0, R + 0.62, 0);   // tip toward centre
    c.rotateZ(i * Math.PI / 2 + Math.PI / 4);
    c.deleteAttribute('uv'); tri.push(c.index ? c.toNonIndexed() : c);
  }
  ring.add(new THREE.Mesh(merged(tri), goldMat));
  const haloMat = new THREE.MeshBasicMaterial({ color: RES_COL.lime.clone().multiplyScalar(0.5), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
  haloMat.userData.ownedMaterial = true;
  const halo = new THREE.Mesh(new THREE.RingGeometry(R - 0.15, R + 0.55, 40), haloMat);
  halo.renderOrder = 2;
  ring.add(halo);
  g.add(ring);
  // Resin droplets glinting upward through the ring.
  const motes = [];
  for (let i = 0; i < 14; i++) { const a = rnd() * 6.28, d = rnd() * (S / 2 + 0.4); motes.push([Math.cos(a) * d * (i % 2 ? 1 : 0.4), -1.2 + rnd() * 0.5, (rnd() - 0.5) * 0.6, rnd()]); }
  const mote = moteCloud(uTime, RES_COL.lime, motes, 2.2, 4);
  g.add(mote);

  g.position.set(r.x, r.y, r.z);
  if (!alongX) g.rotation.y = Math.PI / 2;
  const node = { r, group: g, flash: 0, phase: rnd() * 6.28 };
  node.update = (t, dim) => {
    const f = node.flash, hum = 0.5 + 0.5 * Math.sin(t * 2.4 + node.phase);
    pods.forEach((p, i) => { p.position.y = 0.12 * Math.sin(t * 1.3 + node.phase + i * 1.9); p.rotation.y = 0.25 * Math.sin(t * 0.7 + i * 2.3); });
    ring.rotation.z = t * 0.45 + node.phase;
    ring.position.y = 0.06 * Math.sin(t * 1.1 + node.phase);
    ring.scale.setScalar(1 + 0.03 * hum + 0.18 * f);
    setGlow(ringMat, (1.4 + 0.8 * hum + 3 * f) * dim);
    setGlow(goldMat, (1.6 + 0.6 * hum + 3 * f) * dim);
    setGlow(coreMat, (1.5 + 0.7 * Math.sin(t * 3.3 + node.phase) ** 2 + 3 * f) * dim);
    setGlow(shellMat, (0.9 + 0.3 * hum + 1.2 * f) * dim);
    haloMat.opacity = (0.14 + 0.16 * hum + 0.5 * f) * dim;
    mote.material.uniforms.uBoost.value = f; mote.material.uniforms.uDim.value = dim;
  };
  return node;
}

/**
 * Build all MAP.resources visuals into `group` (children are replaced). Returns the state object
 * (also stored on group.userData.resources): { nodes, byId, update(t, dt, isOpen), flash(id) }.
 * @param {object[]} resources  MAP.resources entries
 * @param {(x:number,z:number)=>number} baseHeightAt
 * @param {THREE.Group} group
 */
export function buildResourceVisuals(resources, baseHeightAt, group) {
  for (const ch of [...group.children]) { group.remove(ch); disposeOwned(ch); }
  const uTime = { value: 0 };
  const frameMat = material('metal', { color: 0xffffff, vertexColors: true, roughness: .5, metalness: .55, grime: .05, wear: 0 });
  let seed = 77;
  const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
  const nodes = [];
  for (const r of resources ?? []) {
    const node = r.type === 'copper' ? buildCopper(r, baseHeightAt, frameMat, uTime, rnd)
      : r.type === 'carbon' ? buildCarbon(r, baseHeightAt, frameMat, uTime, rnd)
      : r.type === 'resin' ? buildResin(r, baseHeightAt, frameMat, uTime, rnd) : null;
    if (!node) continue;
    node.group.name = `resource:${r.id}`;
    node.group.userData.resourceId = r.id;
    node.group.userData.resourceType = r.type;
    group.add(node.group);
    nodes.push(node);
  }
  const byId = new Map(nodes.map(n => [n.r.id, n]));
  const state = {
    nodes, byId, uTime,
    update(t, dt, isOpen) {
      uTime.value = t;
      for (const n of nodes) {
        n.flash = Math.max(0, n.flash - dt * 1.8);
        n.update(t, isOpen && !isOpen(n.r) ? 0.35 : 1);
      }
    },
    flash(id, k = 1) { const n = byId.get(id); if (n) n.flash = Math.max(n.flash, k); },
  };
  group.userData.resources = state;
  return state;
}
