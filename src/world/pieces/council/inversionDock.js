import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, iBeam } from '../geometry.js';

// 18 x 32 m footprint. Local build space is centred: x = u - 9, z = v - 16.
const W = 9 * CELL, D = 16 * CELL, hw = W / 2, hd = D / 2;
const cream = '#efe2c8', navy = '#252d40', slate = '#7488ad', steel = '#dce7f2';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', grate = '#a9bcd1';

// Suspended hull-assembly cradle: skate on it, or straight underneath it.
const DECK = { u0: 5, u1: 13, v0: 10, v1: 22, top: 4, under: 3.45 };
// Rotisserie rings: open-bottomed arcs at the cradle's two ends.
const RING = { y: 4.3, r: 5, tube: .22, spread: .3, legX: 5, vs: [10, 22] };
const RAIL_R = .06, LEDGE_R = .055, LOW = .75;

const smooth = t => t * t * (3 - 2 * t);

// Horseshoe: straight flank, 180 deg arc, short stub onto the deck edge. Height
// eases by arc length from 0.75 m to the 4.0 m deck with level ends.
function horseshoe(flip) {
  const plan = [];
  for (let i = 0; i <= 8; i++) plan.push([2, 16 - i]);                      // west flank, v 16 -> 8
  for (let i = 1; i <= 24; i++) {                                            // north arc around (7.5, 8)
    const a = Math.PI + Math.PI * i / 24;
    plan.push([7.5 + 5.5 * Math.cos(a), 8 + 5.5 * Math.sin(a)]);
  }
  plan.push([13, 9], [13, 10]);                                              // stub onto the east edge
  let total = 0;
  const run = plan.map((p, i) => (total += i ? Math.hypot(p[0] - plan[i - 1][0], p[1] - plan[i - 1][1]) : 0));
  return plan.map(([u, v], i) => {
    const y = +(LOW + (DECK.top - LOW) * smooth(run[i] / total)).toFixed(4);
    const [pu, pv] = flip ? [W - u, D - v] : [u, v];
    return [+pu.toFixed(4), +pv.toFixed(4), y];
  });
}
const north = horseshoe(false), south = horseshoe(true);
// Ensure exact 0.5 m aligned endpoints (arc trig roundoff).
north[north.length - 1] = [13, 10, DECK.top]; south[south.length - 1] = [5, 22, DECK.top];

const grind = [
  { kind: 'rail', pts: north },
  { kind: 'rail', pts: south },
  { kind: 'ledge', pts: [[DECK.u1, DECK.v0, DECK.top], [DECK.u1, DECK.v1, DECK.top]] },
  { kind: 'ledge', pts: [[DECK.u0, DECK.v1, DECK.top], [DECK.u0, DECK.v0, DECK.top]] },
];

// Ground-floor bank kickers at v = 6 (launching north) and v = 26 (launching south).
const KICK = { h: .7, run: 2 };
const kickers = [
  { u0: 5.5, u1: 9.5, v0: 5, v1: 7, t: v => (7 - v) / 2 },
  { u0: 8.5, u1: 12.5, v0: 25, v1: 27, t: v => (v - 25) / 2 },
];
function height(u, v) {
  for (const k of kickers) {
    if (u >= k.u0 && u <= k.u1 && v >= k.v0 && v <= k.v1) return KICK.h * k.t(v) ** 2;
  }
  return 0;
}

// Rail support posts: every third station, skipping the deck-level tail.
const posts = [north, south].flatMap(path => path
  .filter((p, i) => i % 3 === 1 && i < path.length - 1)
  .map(([u, v, y]) => ({ u, v, top: y - RAIL_R - .015 })));

const solids = [
  // The cradle is a raised slab: a floor only for riders already up there.
  { u0: DECK.u0, u1: DECK.u1, v0: DECK.v0, v1: DECK.v1, bottom: DECK.under, top: DECK.top },
  ...RING.vs.flatMap(v => [-1, 1].flatMap(s => {
    const u = hw + s * RING.legX;
    return [
      { u0: u - .8, u1: u + .8, v0: v - 1, v1: v + 1, top: .7 },             // cream plinth
      { u0: u - .25, u1: u + .25, v0: v - .45, v1: v + .45, top: RING.y },    // navy gantry leg
    ];
  })),
  ...posts.map(p => ({ u0: p.u - .08, u1: p.u + .08, v0: p.v - .08, v1: p.v + .08, top: p.top })),
];

const L = ([u, v, y]) => [u - hw, y, v - hd];

function faces(k, verts, color, o = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return k.add(geo, { color, ...o });
}
const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);

// Tube whose ring centres sit exactly on the grind polyline (no chord cutting).
function tube(k, pts, r, color, sides = 8) {
  const P = pts.map(p => new THREE.Vector3(...p)), up = new THREE.Vector3(0, 1, 0);
  const rings = P.map((p, i) => {
    const t = P[Math.min(i + 1, P.length - 1)].clone().sub(P[Math.max(i - 1, 0)]).normalize();
    const n = new THREE.Vector3().crossVectors(t, up).normalize();
    const b = new THREE.Vector3().crossVectors(n, t).normalize();
    return Array.from({ length: sides }, (_, j) => {
      const a = j / sides * Math.PI * 2;
      return p.clone().addScaledVector(n, r * Math.cos(a)).addScaledVector(b, r * Math.sin(a)).toArray();
    });
  });
  const verts = [];
  for (let i = 1; i < rings.length; i++) for (let j = 0; j < sides; j++) {
    const m = (j + 1) % sides, A = rings[i - 1], B = rings[i];
    quad(verts, A[j], A[m], B[m], B[j]);
  }
  for (const [ring, p, rev] of [[rings[0], P[0], true], [rings.at(-1), P.at(-1), false]]) {
    for (let j = 0; j < sides; j++) {
      const a = ring[j], b = ring[(j + 1) % sides];
      verts.push(...p.toArray(), ...(rev ? b : a), ...(rev ? a : b));
    }
  }
  return faces(k, verts, color);
}

function rails(k) {
  for (const path of [north, south]) tube(k, path.map(L), RAIL_R, steel);
  for (const { pts } of grind.slice(2)) tube(k, pts.map(L), LEDGE_R, steel);
  for (const p of posts) {
    const [x, , z] = L([p.u, p.v, 0]);
    k.box(.3, .05, .3, x, .025, z, { color: steel });
    k.box(.14, p.top - .05, .14, x, .05 + (p.top - .05) / 2, z, { color: navy });
    k.box(.18, .22, .18, x, .4, z, { color: coral });
    k.box(.17, .05, .17, x, p.top - .06, z, { color: cyan, glow: 1 });
  }
}

function rotisserie(k) {
  for (const v of RING.vs) {
    const z = v - hd;
    for (const dz of [-RING.spread, RING.spread]) {
      k.add(new THREE.TorusGeometry(RING.r, RING.tube, 6, 32, Math.PI), { at: [0, RING.y, z + dz], color: navy });
    }
    // Magnetic stator coils along the inner arc, cores behind glowing faces.
    for (let i = 1; i <= 13; i++) {
      const a = i * Math.PI / 14, c = Math.cos(a), s = Math.sin(a);
      k.box(.14, .5, .7, 4.76 * c, RING.y + 4.76 * s, z, { color: slate, rot: [0, 0, a] });
      k.box(.2, .38, .5, 4.6 * c, RING.y + 4.6 * s, z, { color: cyan, glow: 1.5, rot: [0, 0, a] });
    }
    // Crown keystone with an amber aircraft beacon.
    k.box(.9, .44, 1.0, 0, RING.y + RING.r, z, { color: navy });
    k.box(.3, .12, .3, 0, RING.y + RING.r + .28, z, { color: amber, glow: 2 });
    for (const s of [-1, 1]) {
      const x = s * RING.legX;
      k.add(chamferBox(1.6, .7, 2, .22), { at: [x, .35, z], color: cream });
      k.box(.5, RING.y - .7, .9, x, (RING.y + .7) / 2, z, { color: navy });
      k.box(.54, .32, .94, x, 1.45, z, { color: coral });
      k.box(.7, .5, 1.0, x, RING.y, z, { color: slate });
      for (const dx of [-.5, .5]) k.cyl(.2, .2, .9, x + dx, .9, z, { color: amber, seg: 10, rot: [Math.PI / 2, 0, 0] });
      // Magnetic clamp arm from leg to the cradle's edge girder (below the coping).
      k.box(Math.abs(x) - 4 - .25, .3, .6, s * (4 + (Math.abs(x) - 4.25) / 2), 3.72, z, { color: slate });
      k.cyl(.24, .24, .12, s * 4.45, 3.72, z, { color: amber, seg: 10, rot: [0, 0, Math.PI / 2] });
    }
  }
  // Gantry spine tying the two crowns.
  k.add(iBeam(RING.vs[1] - RING.vs[0], .36, .3, .06), { at: [0, RING.y + RING.r - .02, 0], color: slate });
}

function cradle(k) {
  const w = DECK.u1 - DECK.u0, d = DECK.v1 - DECK.v0, top = DECK.top;
  k.box(w, .25, d, 0, top - .04 - .125, 0, { color: navy, trim: 'rivets' });
  k.box(w, .04, d, 0, top - .02, 0, { color: grate, trim: 'grate', scale: 1 });
  // Underside girders define the 3.45 m pass-through ceiling.
  for (const x of [-3, 0, 3]) k.add(iBeam(d, .26, .22, .05), { at: [x, DECK.under + .13, 0], color: slate });
  for (const z of [-4.5, -1.5, 1.5, 4.5]) k.box(w - .4, .18, .16, 0, DECK.under + .17, z, { color: navy });
  for (const s of [-1, 1]) {
    k.box(.04, .04, d - .2, s * (w / 2 - .3), DECK.under - .02, 0, { color: cyan, glow: 1 });
    // Coral safety stripes and amber end lips: 1.6 cm proud of the grating.
    k.box(.26, .036, d - .3, s * (w / 2 - .35), top - .002, 0, { color: coral });
    k.box(w - .2, .036, .22, 0, top - .002, s * (d / 2 - .2), { color: amber });
  }
  stencil(k, top + .016);
}

// INVERSION DOCK // ROTISSERIE 04 in cut strokes (4 x 6 grid, row 0 = top).
const GLYPHS = {
  I: ['0040', '2026', '0646'], N: ['06004640'], V: ['002640'], E: ['40000646', '0333'],
  R: ['0600404303', '2346'], S: ['40000343', '444606'], O: ['0040460600'], D: ['00304145360600'],
  C: ['40000646'], K: ['0006', '400346'], T: ['0040', '2026'], '/': ['0640'],
  0: ['0040460600', '4006'], 4: ['000343', '3036'],
};
function stencil(k, y) {
  const s = .1, half = .045, letters = [];
  const lines = [['INVERSION DOCK', .5], ['// ROTISSERIE 04', -.5]];
  for (const [text, row] of lines) {
    let a = -text.length * 6 * s / 2 + s;
    for (const ch of text) {
      for (const path of GLYPHS[ch] ?? []) {
        for (let i = 2; i < path.length; i += 2) {
          // Screen-up from above with +z to the right is +x.
          const p0 = [(3 - +path[i - 1]) * s + row * .85, a + +path[i - 2] * s];
          const p1 = [(3 - +path[i + 1]) * s + row * .85, a + +path[i] * s];
          const dx = p1[0] - p0[0], dz = p1[1] - p0[1], len = Math.hypot(dx, dz);
          const nx = -dz / len * half, nz = dx / len * half, ex = dx / len * half, ez = dz / len * half;
          const P = (q, sx, sz) => [q[0] + sx, y + .006, q[1] + sz];
          quad(letters, P(p0, nx - ex, nz - ez), P(p1, nx + ex, nz + ez), P(p1, -nx + ex, -nz + ez), P(p0, -nx - ex, -nz - ez));
        }
      }
      a += 6 * s;
    }
  }
  const plate = k.box(2.1, .02, 10.2, 0, y - .01, 0, { color: navy });
  // Wind each strip upward regardless of stroke direction.
  for (let i = 0; i < letters.length; i += 9) {
    const ax = letters[i], az = letters[i + 2], bx = letters[i + 3], bz = letters[i + 5], cx = letters[i + 6], cz = letters[i + 8];
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
      for (let j = 0; j < 3; j++) [letters[i + 3 + j], letters[i + 6 + j]] = [letters[i + 6 + j], letters[i + 3 + j]];
    }
  }
  faces(k, letters, cream, { ink: plate });
}

function kickerParts(k) {
  for (const kk of kickers) {
    const top = [], sides = [], back = [], nv = 8, nu = 4;
    const P = (u, v, y = height(u, v)) => L([u, v, y]);
    const vAt = j => kk.v0 + (kk.v1 - kk.v0) * j / nv;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const u0 = kk.u0 + (kk.u1 - kk.u0) * i / nu, u1 = kk.u0 + (kk.u1 - kk.u0) * (i + 1) / nu;
      quad(top, P(u0, vAt(j)), P(u0, vAt(j + 1)), P(u1, vAt(j + 1)), P(u1, vAt(j)));
    }
    for (let j = 0; j < nv; j++) for (const u of [kk.u0, kk.u1]) {
      quad(sides, P(u, vAt(j), 0), P(u, vAt(j + 1), 0), P(u, vAt(j + 1)), P(u, vAt(j)));
    }
    const vLip = kk.t(kk.v0) > kk.t(kk.v1) ? kk.v0 : kk.v1;
    quad(back, P(kk.u0, vLip, 0), P(kk.u1, vLip, 0), P(kk.u1, vLip, KICK.h), P(kk.u0, vLip, KICK.h));
    // Back-to-back windings keep every wall visible with single-sided materials.
    const twoSided = arr => { const n = arr.length; for (let i = 0; i < n; i += 9) arr.push(...arr.slice(i, i + 3), ...arr.slice(i + 6, i + 9), ...arr.slice(i + 3, i + 6)); return arr; };
    faces(k, twoSided(top), cream);
    faces(k, twoSided(sides), navy);
    faces(k, twoSided(back), navy);
    const [lx, , lz] = L([(kk.u0 + kk.u1) / 2, vLip, 0]);
    k.cyl(.05, .05, kk.u1 - kk.u0, lx, KICK.h - .03, lz + (vLip === kk.v0 ? .05 : -.05), { color: steel, seg: 8, rot: [0, 0, Math.PI / 2] });
    k.box(kk.u1 - kk.u0, .3, .02, lx, KICK.h - .2, lz + (vLip === kk.v0 ? -.012 : .012), { color: coral });
  }
}

function build() {
  const group = new THREE.Group();
  group.name = 'The Inversion Dock';
  const frame = new Kit(), rides = new Kit();
  rotisserie(frame); cradle(frame);
  rails(rides); kickerParts(rides);
  const mat = typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined;
  for (const [kit, name] of [[frame, 'Rotisserie rings and cradle'], [rides, 'Horseshoe rails and kickers']]) {
    const mesh = kit.mesh(mat); mesh.name = name; group.add(mesh);
  }
  return group;
}

export const INVERSION_DOCK = {
  inversionDock: {
    name: 'The Inversion Dock', fw: 9, fd: 16, category: 'skate', static: true, color: '#34529a',
    blurb: 'Ship-section rotisserie: skate under the suspended 4 m cradle, or ride either rising 180° horseshoe rail up onto it.',
    height, solids, grind, build,
  },
};
