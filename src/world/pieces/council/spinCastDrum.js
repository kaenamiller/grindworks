import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, sweep } from '../geometry.js';

// Local frame: x = u - 8, z = v - 7. The drum axis runs along v (z).
// Ring angle t is measured from the trough (t = 0, bottom) toward +x (east):
//   x = r sin t, y = cy - r cos t.
const fw = 8, fd = 7, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const uc = 8, cy = 4.05, R = 3.85, RO = 4.15, v0 = 2, v1 = 12;
const wall = 3.6, deckY = 2.6, bandV0 = 4.5, bandV1 = 9.5;
const deg = Math.PI / 180;
// Tap Out cut: the east wall opens from the catwalk deck up to the lintel.
const tapA = Math.acos((cy - deckY) / R), tapB = 115 * deg;
const tapX = R * Math.sin(tapA); // 3.567 m: the floor meets the deck here
const lip = Math.asin(wall / R); // mouth coping arc half-angle
const zCut = (bandV1 - bandV0) / 2;
const saddles = [2.8, 11.2], saddleHalf = .45, saddleX = 4.6, saddleY = 2.2;
const ledgeY = .85, ledgeHalf = .3;
const westLedge = [[2.5, v0, v1]];
const eastLedge = [[13.5, v0, 4.3], [13.5, 9.7, v1]];

const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', shell = '#3a4560', slate = '#7488ad';
const steelWall = '#c9d3e0', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', steel = '#dce7f2';
const smooth = t => t * t * (3 - 2 * t);

const floorY = x => cy - Math.sqrt(R * R - x * x);

function height(u, v) {
  const x = u - uc, ax = Math.abs(x);
  if (v >= bandV0 && v <= bandV1 && x >= 0) {
    // East wall is cut at the catwalk: the floor rolls straight onto the deck.
    return x <= tapX ? floorY(x) : deckY;
  }
  if (v < v0 || v > v1) {
    if (ax > wall) return 0;
    const t = v < v0 ? v / v0 : (fd * CELL - v) / (fd * CELL - v1);
    return floorY(x) * smooth(Math.max(0, t));
  }
  if (ax <= wall) return floorY(x);
  // Heavy shell band: walls from inside, crown if you land on it.
  if (ax <= RO) return cy + Math.sqrt(RO * RO - x * x);
  if (ax <= saddleX && saddles.some(s => Math.abs(v - s) <= saddleHalf)) return saddleY;
  for (const [lu, a, b] of [...westLedge, ...eastLedge]) {
    if (Math.abs(u - lu) <= ledgeHalf && v >= a && v <= b) return ledgeY;
  }
  return 0;
}

// ---- grind paths (u, v, y) ----
const arc = Array.from({ length: 17 }, (_, i) => -lip + 2 * lip * i / 16);
const grind = [v0, v1].map(v => ({
  kind: 'coping', pts: arc.map(t => [uc + R * Math.sin(t), v, cy - R * Math.cos(t)]),
}));
for (const [u, a, b] of [...westLedge, ...eastLedge]) {
  grind.push({ kind: 'ledge', pts: [[u, a, ledgeY], [u, b, ledgeY]] });
}
for (const v of [5, 9]) grind.push({ kind: 'rail', pts: [[12, v, deckY], [16, v, deckY]] });

const drumLoop = {
  uCenter: uc, v0, v1, cy, radius: R,
  minSpeed: 10.5, label: 'SPIN-CAST LOOP!',
  tapOut: { uMin: 11.4, v0: 5.0, v1: 9.0, y: deckY, label: 'TAP OUT!' },
};

// ---- geometry helpers ----
const ringPt = (r, t, z) => [r * Math.sin(t), cy - r * Math.cos(t), z];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Shared ring angles: 5° steps plus every colour / cut break, so adjacent
// strips share vertices (no T-junction cracks along the barrel).
const ANG = (() => {
  const set = new Set();
  for (let d = -75; d <= 290; d += 5) set.add(+(d * deg).toFixed(9));
  for (const a of [-72 * deg, 72 * deg, 288 * deg, tapA, tapB, -lip, lip]) set.add(+a.toFixed(9));
  return [...set].sort((a, b) => a - b);
})();
const angles = (a, b) => {
  const list = ANG.filter(t => t > a + 1e-6 && t < b - 1e-6);
  return [a, ...list, b];
};

/** Indexed grid from rows of points; winding chosen so faces point along `want(p)`. */
function grid(k, rows, want, color, glow = 0, ink) {
  const n = rows[0].length, pos = rows.flat(2), idx = [];
  const [a, b, c] = [rows[0][0], rows[0][1], rows[1][0]];
  const mid = a.map((q, i) => (q + b[i] + c[i]) / 3);
  const flip = dot(cross(sub(b, a), sub(c, a)), want(mid)) < 0;
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < n; j++) {
      const p = (i - 1) * n + j - 1, q = p + 1, r = i * n + j - 1, s = r + 1;
      if (flip) idx.push(p, r, q, q, r, s); else idx.push(p, q, r, q, s, r);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return k.add(geo, { color, glow, ink });
}

/** Flat quad, auto-wound to face `n`. */
function paint(k, pts, n, color, glow = 0, ink) {
  const flip = dot(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])), n) < 0;
  const p = flip ? [...pts].reverse() : pts;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return k.add(geo, { color, glow, ink });
}

const inward = p => [-p[0], cy - p[1], 0];
const outward = p => [p[0], p[1] - cy, 0];

function barrel(k, r, z0, z1, a, b, color, want) {
  const ts = angles(a, b);
  return grid(k, [z0, z1].map(z => ts.map(t => ringPt(r, t, z))), want, color);
}

// ---- parts ----
const Z0 = v0 - halfD, Z1 = v1 - halfD;

function drum(k) {
  const lo = -72 * deg, hi = 72 * deg, top = 288 * deg;
  // Inner riding barrel: cream floor, pale steel walls and ceiling.
  for (const [z0, z1] of [[Z0, -zCut], [zCut, Z1]]) {
    barrel(k, R, z0, z1, lo, hi, cream, inward);
    barrel(k, R, z0, z1, hi, top, steelWall, inward);
    barrel(k, RO, z0, z1, lo, top, shell, outward);
  }
  barrel(k, R, -zCut, zCut, lo, tapA, cream, inward);
  barrel(k, R, -zCut, zCut, tapB, top, steelWall, inward);
  barrel(k, RO, -zCut, zCut, tapB, top, shell, outward);
  barrel(k, RO, -zCut, zCut, lo, tapA, shell, outward);

  // Mouth faces with coral foundry rims.
  const full = angles(lo, top);
  for (const z of [Z0, Z1]) {
    grid(k, [R, RO].map(r => full.map(t => ringPt(r, t, z))), () => [0, 0, Math.sign(z)], coral);
  }
  // Tap Out jambs and lintel.
  const cut = angles(tapA, tapB);
  for (const z of [-zCut, zCut]) {
    grid(k, [R, RO].map(r => cut.map(t => ringPt(r, t, z))), () => [0, 0, -Math.sign(z)], coral);
  }
  grid(k, [R, RO].map(r => [-zCut, zCut].map(z => ringPt(r, tapB, z))), () => [-Math.cos(tapB), -Math.sin(tapB), 0], amber, 1);

  // Charcoal-navy cradle ribs (outer face + both sides; inner face sits in the shell).
  const ribT = angles(lo, top).filter((_, i) => i % 2 === 0);
  if (ribT.at(-1) !== top) ribT.push(top);
  for (const zc of [-4.8, -2.65, 2.65, 4.8]) {
    const z0 = zc - .13, z1 = zc + .13, r0 = RO - .03, r1 = RO + .14;
    grid(k, [z0, z1].map(z => ribT.map(t => ringPt(r1, t, z))), outward, navy);
    for (const z of [z0, z1]) grid(k, [r0, r1].map(r => ribT.map(t => ringPt(r, t, z))), () => [0, 0, z - zc], navy);
  }
  // Bolt heads on the exposed mouth rims.
  for (const z of [Z0, Z1]) {
    for (let d = 90; d <= 270; d += 30) {
      const [x, y] = ringPt((R + RO) / 2, d * deg, 0);
      k.cyl(.05, .05, .08, x, y, z + Math.sign(z) * .04, { color: steel, seg: 6, rot: [Math.PI / 2, 0, 0] });
    }
  }
}

function heatFins(k) {
  // Thin coral annular plates on both shoulders, banked like a foundry radiator.
  const sectors = [[122 * deg, 158 * deg], [202 * deg, 238 * deg]];
  const bays = [[-4.45, -2.95], [-2.25, 2.25], [2.95, 4.45]];
  for (const [b0, b1] of bays) {
    const n = Math.round((b1 - b0) / .3);
    for (let i = 0; i <= n; i++) {
      const zc = b0 + (b1 - b0) * i / n, z0 = zc - .025, z1 = zc + .025;
      for (const [a, b] of sectors) {
        const ts = Array.from({ length: 5 }, (_, j) => a + (b - a) * j / 4);
        const r0 = RO - .03, r1 = RO + .32;
        grid(k, [z0, z1].map(z => ts.map(t => ringPt(r1, t, z))), outward, coral);
        for (const z of [z0, z1]) grid(k, [r0, r1].map(r => ts.map(t => ringPt(r, t, z))), () => [0, 0, z - zc], coral);
        for (const t of [a, b]) {
          const tang = [Math.cos(t), Math.sin(t), 0], sgn = t === a ? -1 : 1;
          grid(k, [r0, r1].map(r => [z0, z1].map(z => ringPt(r, t, z))), () => tang.map(q => q * sgn), coral);
        }
      }
    }
  }
}

function chevrons(k) {
  // Glowing centrifugal speed chevrons inset on the barrel wall, pointing round the loop.
  const r = R - .012;
  const at = (s, z) => ringPt(r, s / R, z);
  for (const zc of [-3.75, 3.75]) {
    for (let i = 0; i < 16; i++) {
      const s0 = (i * 22.5 + 6) * deg * R;
      for (const side of [-1, 1]) {
        const p = (a, b) => at(s0 + b, zc + side * a);
        paint(k, [p(0, 0), p(0, .16), p(.42, -.1), p(.42, -.26)], inward(p(0, 0)), cyan, 1.5);
      }
    }
  }
  // Ribbed light bands round the barrel just inside each mouth.
  const ts = angles(-72 * deg, 288 * deg);
  for (const zc of [-4.55, 4.55]) {
    grid(k, [zc - .04, zc + .04].map(z => ts.map(t => ringPt(r, t, z))), inward, cyan, 2);
  }
}

function aprons(k) {
  const xs = Array.from({ length: 25 }, (_, i) => -wall + 2 * wall * i / 24);
  for (const [va, vb] of [[0, v0], [v1, fd * CELL]]) {
    const vs = Array.from({ length: 9 }, (_, i) => va + (vb - va) * i / 8);
    grid(k, vs.map(v => xs.map(x => [x, height(x + uc, v) + .002, v - halfD])), () => [0, 1, 0], cream);
    for (const s of [-1, 1]) {
      grid(k, [0, 1].map(top => vs.map(v => [s * wall, top ? height(s * wall + uc, v) : 0, v - halfD])),
        () => [s, 0, 0], '#546781');
    }
  }
  // Mouth copings, centred on the grind paths.
  for (const path of grind.slice(0, 2)) {
    const pts = path.pts.map(([u, v, y]) => [u - halfW, y, v - halfD]);
    k.add(sweep(pts, .06, 6), { color: steel });
  }
}

function saddleShape() {
  const s = new THREE.Shape(), r = RO - .05;
  const xt = Math.sqrt(r * r - (cy - saddleY) ** 2), a = Math.atan2(saddleY - cy, xt);
  s.moveTo(-saddleX, -.05); s.lineTo(saddleX, -.05); s.lineTo(saddleX, saddleY); s.lineTo(xt, saddleY);
  s.absarc(0, cy, r, a, Math.PI - a, true);
  s.lineTo(-saddleX, saddleY); s.closePath();
  return s;
}

function cradle(k) {
  const shape = saddleShape();
  for (const v of saddles) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 2 * saddleHalf, bevelEnabled: false, curveSegments: 20 });
    g.translate(0, 0, v - halfD - saddleHalf);
    k.add(g, { color: cream });
    for (const s of [-1, 1]) {
      // Navy anchor plinth caps and amber bolt heads on the saddle shoulders.
      k.box(.42, .06, 2 * saddleHalf + .04, s * (saddleX - .25), saddleY + .03, v - halfD, { color: navy });
      for (const dz of [-.25, .25]) {
        k.cyl(.05, .05, .05, s * (saddleX - .25), saddleY + .085, v - halfD + dz, { color: amber, seg: 6 });
      }
    }
  }
  for (const [u, a, b] of [...westLedge, ...eastLedge]) {
    const x = u - halfW, zc = (a + b) / 2 - halfD, len = b - a;
    k.box(2 * ledgeHalf, ledgeY - .03, len, x, (ledgeY - .03) / 2, zc, { color: cream });
    k.box(2 * ledgeHalf + .03, .03, len + .02, x, ledgeY - .015, zc, { color: steel });
    for (const z of [a, b]) k.box(2 * ledgeHalf + .04, .22, .03, x, .2, z - halfD + (z === a ? -.012 : .012), { color: coral });
  }
}

function catwalk(k) {
  const x0 = tapX, xs = 3.95, x1 = 7.85, top = deckY, th = .2, zw = zCut - .02;
  const deck = (xa, xb, za, zb) => k.box(xb - xa, th, zb - za, (xa + xb) / 2, top - th / 2, (za + zb) / 2, { color: slate });
  deck(x0, xs, -zw, zw);
  deck(xs, x1, -zw, -2.1); deck(xs, x1, -1.9, 1.9); deck(xs, x1, 2.1, zw);
  for (const s of [-1, 1]) {
    // Rail slot liner, posts and the flush steel rail (top exactly at deck height).
    k.box(x1 - xs, .05, .19, (xs + x1) / 2, 2.425, s * 2, { color: coral, glow: .5 });
    for (const x of [4.6, 5.6, 6.6, 7.5]) k.box(.08, .06, .06, x, 2.48, s * 2, { color: navy });
    k.cyl(.05, .05, 4, 6, top - .05, s * 2, { color: steel, seg: 10, rot: [0, 0, Math.PI / 2] });
    // Stringers and columns: the pass-through stays open underneath.
    k.box(x1 - 4.2, .2, .14, (4.2 + x1) / 2, 2.29, s * 2.3, { color: navy });
    for (const x of [5.0, 7.6]) {
      k.box(.22, 2.19, .22, x, 1.095, s * 2.3, { color: navy });
      k.box(.38, .05, .38, x, .025, s * 2.3, { color: coral });
    }
    k.box(.06, Math.hypot(2.6, 2.0), .06, 6.3, 1.12, s * 2.3, { color: slate, rot: [0, 0, Math.atan2(2.6, 2.0)] });
  }
  // Coral-rimmed molten pour channel inlaid down the deck, and the spout beak.
  const y = top + .003, up = [0, 1, 0];
  paint(k, [[4.05, y, -.16], [7.75, y, -.16], [7.75, y, .16], [4.05, y, .16]], up, amber, 2);
  for (const s of [-1, 1]) paint(k, [[4.05, y, s * .16], [7.75, y, s * .16], [7.75, y, s * .25], [4.05, y, s * .25]], up, coral);
  k.box(.15, .34, .7, x1 + .075, top - .19, 0, { color: coral });
  k.box(.14, .08, .36, x1 + .07, top - .38, 0, { color: navy });
  k.cyl(.05, .035, .34, x1 + .07, top - .59, 0, { color: amber, glow: 3, seg: 8 });
  // Hazard ticks at the deck mouth.
  for (let i = -5; i <= 5; i++) {
    if (Math.abs(i * .4) > 1.75 && Math.abs(i * .4) < 2.15) continue;
    const z = i * .4;
    paint(k, [[3.66, y, z - .06], [3.86, y, z + .04], [3.86, y, z + .12], [3.66, y, z + .02]], up, amber);
  }
}

// SPIN-CAST 03 // FULL LOOP in cut strokes along the crown, read from the west.
function stencil(k) {
  const glyphs = {
    S: '400003434606', P: '0600404303', I: '0040 2026 0646', N: '06004640', '-': '1333',
    C: '40000646', A: '062046 1333', T: '0040 2026', 0: '0006464000 0640', 3: '00404606 1343',
    '/': '0640', F: '400006 0333', U: '00064640', L: '000646', O: '0006464000',
  };
  const text = 'SPIN-CAST 03 // FULL LOOP', sx = .034, sy = .055, adv = .2, gap = .12;
  const width = [...text].reduce((w, c) => w + (c === ' ' ? gap : adv), 0) - (adv - 4 * sx);
  const yTop = cy + RO + .0125;
  const ink = k.box(.58, .022, width + .2, 0, yTop - .011, 0, { color: navy });
  let left = -width / 2;
  for (const c of text) {
    if (c === ' ') { left += gap; continue; }
    for (const path of glyphs[c].split(' ')) {
      for (let i = 2; i < path.length; i += 2) {
        const z = left + path[i - 2] * sx, x = -(path[i - 1] - 3) * sy;
        const dz = (path[i] - path[i - 2]) * sx, dx = -(path[i + 1] - path[i - 1]) * sy;
        const w = .017 / Math.hypot(dx, dz);
        const p = (t, s) => [x + dx * t - s * dz * w, yTop + .0015, z + dz * t + s * dx * w];
        paint(k, [p(0, -1), p(0, 1), p(1, 1), p(1, -1)], [0, 1, 0], '03/'.includes(c) ? amber : white, 0, ink);
      }
    }
    left += adv;
  }
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Spin-Cast Drum';
  drum(k);
  heatFins(k);
  chevrons(k);
  aprons(k);
  cradle(k);
  catwalk(k);
  stencil(k);
  group.add(k.mesh(typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined));
  return group;
}

export const SPIN_CAST_DRUM = {
  spinCastDrum: {
    name: 'Spin-Cast Drum', fw, fd, category: 'skate', static: true, ramp: true, color: coral,
    blurb: '16×14 m centrifugal-casting full pipe: carve the 7.7 m barrel all the way round, or TAP OUT the east pour spout onto a 2.6 m railed catwalk.',
    height, grind, drumLoop, build,
  },
};
