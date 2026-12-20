import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, kitMaterial, kitGlowMaterial } from '../geometry.js';

// The Pressure Iris — a 26 × 26 m eight-petal vacuum hatch set flush into the drydock floor.
// Every riding surface is a polar grid sampled from the same `surface()` the physics reads.
const fw = 13, fd = 13, half = fw * CELL / 2;
const APERTURE = 3, COLLAR = 3.2, TOE = 6.5, LIP = 11.5, BAND = 11.75, DECK = 12.3;
const BASE = .02, TOP = 1.6, RISE = TOP - BASE;
const GATE = 2.25, GATE_EASE = 4.4, SEAM_IN = 4, SEAM_OUT = 11.2, SEAM_H = .25;
const DECAL = .016, TAU = Math.PI * 2, EIGHTH = TAU / 8;
const cream = '#efe2c8', navy = '#252d40', slate = '#7488ad', steel = '#dce7f2';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';

const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// Circular transition with zero grade at the toe: 1.58 m rise over a 5 m run.
const ARC = ((LIP - TOE) ** 2 + RISE ** 2) / (2 * RISE);

/** Full petal section: floor, bank, bulkhead deck, then floor again beyond the back wall. */
function petal(r) {
  if (r <= TOE) return BASE;
  if (r < LIP) { const d = r - TOE; return BASE + ARC - Math.sqrt(ARC * ARC - d * d); }
  return r <= DECK + 1e-9 ? TOP : 0; // tolerate cos/sin roundoff on the deck edge
}
/** Gate section: the hatch plate eases from 2 cm down to the yard floor across the deck ring. */
const gateFloor = r => (r <= LIP ? BASE : BASE * (1 - smooth((r - LIP) / (DECK - LIP))));

const AXES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** 1 inside a cardinal gate corridor, 0 on full petals, C¹ smoothstep across 2.25 → 4.4 m. */
function gate(x, z) {
  let g = 0;
  for (const [dx, dz] of AXES) {
    if (x * dx + z * dz <= 0) continue;
    g = Math.max(g, 1 - smooth((Math.abs(x * dz - z * dx) - GATE) / (GATE_EASE - GATE)));
  }
  return g;
}
function surface(x, z) {
  const r = Math.hypot(x, z), g = gate(x, z);
  return g ? gateFloor(r) * g + petal(r) * (1 - g) : petal(r);
}
const height = (u, v) => surface(u - half, v - half);

const polar = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
const on = (r, a, lift = 0) => { const p = polar(r, a, 0); p[1] = surface(p[0], p[2]) + lift; return p; };

// --- sampling: radii fixed by the section; angles refined until every triangle of every
// polar cell (with its better diagonal) sits within 25 mm of the physics surface.
const BANK = [TOE, 7.25, 8, 8.65, 9.25, 9.8, 10.3, 10.8];
const FLAT = 6; // the hatch plate is dead flat inside this radius, so it keeps the coarse 7.5° grid
const RINGS = [...BANK, LIP, BAND, DECK];
const BARY = [[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6], [.5, .5, 0], [0, .5, .5], [.5, 0, .5]];
function triError(p, q, s) {
  let worst = 0;
  for (const [a, b, c] of BARY) {
    const x = a * p[0] + b * q[0] + c * s[0], z = a * p[2] + b * q[2] + c * s[2];
    worst = Math.max(worst, Math.abs(surface(x, z) - (a * p[1] + b * q[1] + c * s[1])));
  }
  return worst;
}
/** Returns [error, diagonal] for the polar cell r0..r1 × a0..a1 (diagonal 0 = A–D, 1 = B–C). */
function cell(r0, r1, a0, a1) {
  const A = on(r0, a0), B = on(r0, a1), C = on(r1, a0), D = on(r1, a1);
  const e0 = Math.max(triError(A, B, D), triError(A, D, C)), e1 = Math.max(triError(A, B, C), triError(B, D, C));
  return e0 <= e1 ? [e0, 0] : [e1, 1];
}
const ANGLES = [];
for (let i = 0; i < 48; i++) {
  (function refine(a0, a1, depth) {
    let worst = 0;
    for (let j = 1; j < RINGS.length; j++) worst = Math.max(worst, cell(RINGS[j - 1], RINGS[j], a0, a1)[0]);
    if (depth < 5 && worst > .025) {
      const m = (a0 + a1) / 2;
      refine(a0, m, depth + 1); refine(m, a1, depth + 1);
    } else ANGLES.push(a0);
  })(i * TAU / 48, (i + 1) * TAU / 48, 0);
}
ANGLES.push(TAU);
const COARSE = Array.from({ length: 49 }, (_, i) => i * TAU / 48);

const local = ([x, y, z]) => [x + half, z + half, y];

// --- grind graph ------------------------------------------------------------------------
// 72 m closed coping loop on the lip, dipping flush through all four gates.
const grind = [{ kind: 'coping', pts: ANGLES.map(a => local(on(LIP, a))) }];
// Eight radial petal-seam ledges, 25 cm proud of the deck they ride on.
const SEAMS = Array.from({ length: 8 }, (_, k) => EIGHTH / 2 + k * EIGHTH);
const SEAM_R = [SEAM_IN, 5, FLAT, ...BANK, SEAM_OUT];
for (const a of SEAMS) grind.push({ kind: 'ledge', pts: SEAM_R.map(r => local(on(r, a, SEAM_H))) });

// --- geometry helpers -------------------------------------------------------------------
function faces(k, vertices, color, glow = 0) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return k.add(geo, { color, glow });
}
// Counter-clockwise seen from the side the face looks toward (+y for floors, outward for walls).
const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);

/** Smooth-shaded polar strip over `radii` × `angles`, heights from the physics surface. */
function sheet(k, radii, angles, color, ink) {
  const pos = [], idx = [], n = angles.length;
  for (const r of radii) for (const a of angles) pos.push(...on(r, a));
  for (let i = 1; i < radii.length; i++) {
    for (let j = 1; j < n; j++) {
      const a = (i - 1) * n + j - 1, b = a + 1, c = a + n, d = c + 1;
      if (cell(radii[i - 1], radii[i], angles[j - 1], angles[j])[1]) idx.push(a, b, c, b, d, c);
      else idx.push(a, b, d, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return k.add(geo, { color, ink });
}

/** Flat strip stitching a coarse ring (rIn) to a finer one (rOut) without T-junction cracks. */
function zipper(k, rIn, inner, rOut, outer, color, ink) {
  const tris = [];
  for (let i = 0, j = 0; i < inner.length - 1 || j < outer.length - 1;) {
    if (j >= outer.length - 1 || (i < inner.length - 1 && inner[i + 1] <= outer[j + 1])) {
      tris.push(...on(rIn, inner[i]), ...on(rIn, inner[i + 1]), ...on(rOut, outer[j])); i++;
    } else {
      tris.push(...on(rIn, inner[i]), ...on(rOut, outer[j + 1]), ...on(rOut, outer[j])); j++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  geo.computeVertexNormals();
  return k.add(geo, { color, ink });
}

// --- petals, deck and bulkhead wall ----------------------------------------------------
function petals(k) {
  for (let s = 0; s < 8; s++) {
    const a0 = s * EIGHTH - EIGHTH / 2, a1 = a0 + EIGHTH;
    const span = list => [...new Set(list.map(a => (a0 < 0 && a > Math.PI ? a - TAU : a % TAU)))]
      .filter(a => a >= a0 - 1e-9 && a <= a1 + 1e-9).sort((p, q) => p - q);
    // Cardinal petals carry the gates in matte cream; diagonal petals are slate steel.
    // One ink id per petal, so the outline only traces seams, collar and coping.
    const color = s % 2 ? slate : cream, fine = span(ANGLES), coarse = span(COARSE);
    const ink = sheet(k, [COLLAR, FLAT], coarse, color);
    zipper(k, FLAT, coarse, TOE, fine, color, ink);
    sheet(k, [...BANK, LIP], fine, color, ink);
  }
  sheet(k, [APERTURE, COLLAR], COARSE, steel);
  sheet(k, [LIP, BAND], ANGLES, steel);
  sheet(k, [BAND, DECK], ANGLES, navy);

  const wall = [];
  for (let j = 1; j < ANGLES.length; j++) {
    const p = on(DECK, ANGLES[j - 1]), q = on(DECK, ANGLES[j]);
    if (p[1] < .003 && q[1] < .003) continue;
    quad(wall, [q[0], 0, q[2]], [p[0], 0, p[2]], p, q);
  }
  faces(k, wall, slate);
}

function seams(k) {
  const w = .08;
  for (const a of SEAMS) {
    const c = Math.cos(a), s = Math.sin(a);
    const side = (r, o, lift) => { const x = r * c - o * s, z = r * s + o * c; return [x, surface(x, z) + lift, z]; };
    const top = r => surface(r * c, r * s) + SEAM_H;
    const lid = [], flank = [];
    for (let i = 1; i < SEAM_R.length; i++) {
      const r0 = SEAM_R[i - 1], r1 = SEAM_R[i];
      const L0 = [...side(r0, w, 0)], L1 = [...side(r1, w, 0)], R0 = [...side(r0, -w, 0)], R1 = [...side(r1, -w, 0)];
      L0[1] = R0[1] = top(r0); L1[1] = R1[1] = top(r1);
      quad(lid, R0, L0, L1, R1);
      quad(flank, side(r0, w, -.03), side(r1, w, -.03), L1, L0);
      quad(flank, side(r1, -w, -.03), side(r0, -w, -.03), R0, R1);
    }
    for (const [r, dir] of [[SEAM_IN, -1], [SEAM_OUT, 1]]) {
      const L = side(r, w, 0), R = side(r, -w, 0); L[1] = R[1] = top(r);
      const lo = [side(r, w, -.03), side(r, -w, -.03)];
      if (dir > 0) quad(flank, lo[0], lo[1], R, L); else quad(flank, lo[1], lo[0], L, R);
    }
    faces(k, lid, steel);
    faces(k, flank, navy);
  }
}

// --- aperture: navy pressure core, pinwheel shutter blades, glowing rings ------------------
function ring(out, r0, r1, y, count) {
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count, b = (i + 1) * TAU / count;
    quad(out, polar(r0, a, y), polar(r0, b, y), polar(r1, b, y), polar(r1, a, y));
  }
}
function aperture(k, glow) {
  const core = [];
  for (let j = 1; j < COARSE.length; j++) core.push(0, BASE, 0, ...polar(APERTURE, COARSE[j], BASE), ...polar(APERTURE, COARSE[j - 1], BASE));
  faces(k, core, navy);

  const y = BASE + DECAL, blades = [[], []];
  for (let i = 0; i < 8; i++) {
    const out = blades[i % 2], base = i * EIGHTH + .12, rs = [.62, 1.05, 1.5, 1.95, 2.35];
    const twist = r => .42 * (r - .62);
    for (let j = 1; j < rs.length; j++) {
      const a = rs[j - 1], b = rs[j];
      quad(out, polar(a, base + twist(a), y), polar(a, base + twist(a) + .5, y), polar(b, base + twist(b) + .5, y), polar(b, base + twist(b), y));
    }
  }
  faces(k, blades[0], slate);
  faces(k, blades[1], steel);

  const rings = [];
  ring(rings, .34, .5, y, 40);
  ring(rings, 2.48, 2.62, y, 64);
  ring(rings, 2.82, 2.9, y, 64);
  faces(glow, rings, cyan, 1.5);

  // Concentric hazard ring just outside the collar: alternating skewed amber / navy cells.
  const hazard = [[], []], cells = 48;
  for (let i = 0; i < cells; i++) {
    const a = i * TAU / cells, b = (i + 1) * TAU / cells, skew = TAU / cells * .6;
    quad(hazard[i % 2], polar(3.36, a, y), polar(3.36, b, y), polar(3.66, b + skew, y), polar(3.66, a + skew, y));
  }
  faces(k, hazard[0], amber);
  faces(k, hazard[1], navy);
}

// --- gate markings: inbound cyan status chevrons and amber threshold stripes ---------------
function gates(k, glow) {
  const y = BASE + DECAL, chevrons = [], stripes = [];
  for (const [dx, dz] of AXES) {
    const P = (along, lat) => [dx * along - dz * lat, y, dz * along + dx * lat];
    for (const r of [7.6, 8.7, 9.8]) {
      // Points at the aperture: tip toward the centre, arms trailing outward.
      quad(chevrons, P(r, 0), P(r + .26, 0), P(r + .9, 1.15), P(r + .64, 1.15));
      quad(chevrons, P(r + .64, -1.15), P(r + .9, -1.15), P(r + .26, 0), P(r, 0));
    }
    for (let i = 0; i < 9; i++) {
      const l = -2.05 + i * .46;
      quad(stripes, P(10.9, l), P(10.9, l + .22), P(11.3, l + .36), P(11.3, l + .14));
    }
  }
  // Wind every marking upward whichever axis it was laid along.
  faces(glow, upward(chevrons), cyan, 1.5);
  faces(k, upward(stripes), amber);
}
function upward(v) {
  for (let i = 0; i < v.length; i += 9) {
    const ax = v[i + 3] - v[i], az = v[i + 5] - v[i + 2], bx = v[i + 6] - v[i], bz = v[i + 8] - v[i + 2];
    if (az * bx - ax * bz < 0) for (let n = 0; n < 3; n++) [v[i + 3 + n], v[i + 6 + n]] = [v[i + 6 + n], v[i + 3 + n]];
  }
  return v;
}

// --- PRESSURE IRIS // HATCH 08, cut in strokes on the four diagonal bulkhead decks ----------
const GLYPHS = {
  P: ['0600404303'], R: ['0600404303', '2346'], E: ['40000646', '0333'], S: ['400003434606'],
  U: ['00064640'], I: ['0040', '2026', '0646'], H: ['0006', '4046', '0343'], A: ['06004046', '0343'],
  T: ['0040', '2026'], C: ['40000646'], 0: ['0040460600'], 8: ['0040460600', '0343'], '/': ['0640'],
};
function stencil(k) {
  const text = 'PRESSURE IRIS // HATCH 08', rc = (BAND + DECK) / 2, cell = .06, stroke = .024, y = TOP + DECAL;
  let width = 0;
  for (const ch of text) width += ch === ' ' ? .2 : .34;
  width -= .1;
  const letters = [];
  for (let q = 0; q < 4; q++) {
    let s = -width / 2;
    for (const ch of text) {
      if (ch === ' ') { s += .2; continue; }
      for (const path of GLYPHS[ch]) {
        for (let i = 2; i + 1 < path.length; i += 2) {
          // Glyph x runs with increasing angle (reader's right); glyph y=0 is the outboard top line.
          const p = [s + path[i - 2] * cell, (3 - path[i - 1]) * cell], e = [s + path[i] * cell, (3 - path[i + 1]) * cell];
          const dx = e[0] - p[0], dr = e[1] - p[1], len = Math.hypot(dx, dr);
          const ux = dx / len, ur = dr / len;
          const pt = (t, side) => {
            const ss = p[0] + dx * t + ux * stroke * (2 * t - 1) - ur * side * stroke;
            const rr = p[1] + dr * t + ur * stroke * (2 * t - 1) + ux * side * stroke;
            return polar(rc + rr, EIGHTH + q * 2 * EIGHTH + ss / rc, y);
          };
          quad(letters, pt(0, -1), pt(0, 1), pt(1, 1), pt(1, -1));
        }
      }
      s += .34;
    }
  }
  faces(k, upward(letters), cream);
}

// --- bulkhead machinery behind the ring: actuator housings, coral clamp pistons -----------
function machinery(k, glow) {
  const place = (geo, r, a, y, rotZ = 0) => {
    geo.rotateZ(rotZ); geo.rotateY(-a); geo.translate(r * Math.cos(a), y, r * Math.sin(a));
    return geo;
  };
  for (const a of SEAMS) {
    k.add(place(chamferBox(.62, 1.3, 1.1, .12), DECK + .31, a, .65), { color: navy });
    k.add(place(new THREE.BoxGeometry(.06, .12, .5), DECK + .63, a, 1.08), { color: cyan, glow: 1.5 });
    // Ram runs from the housing face down to a floor shoe, inside the 26 m footprint.
    const from = [DECK + .62, .95], to = [13.75, .14], len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const tilt = Math.atan2(to[1] - from[1], to[0] - from[0]) - Math.PI / 2;
    const mid = t => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    const [br, by] = mid(.32), [rr, ry] = mid(.74);
    k.add(place(new THREE.CylinderGeometry(.13, .13, len * .62, 8), br, a, by, tilt), { color: coral });
    k.add(place(new THREE.CylinderGeometry(.06, .06, len * .5, 6), rr, a, ry, tilt), { color: steel });
    k.add(place(new THREE.BoxGeometry(.34, .14, .4), to[0], a, .07), { color: navy });
  }
  // Four monumental corner actuator pods with cyan status strips.
  for (let q = 0; q < 4; q++) {
    const a = EIGHTH + q * 2 * EIGHTH;
    k.add(place(chamferBox(1.7, 1.42, 2.6, .35), 13.6, a, .71), { color: navy });
    k.add(place(chamferBox(1.1, .2, 1.9, .25), 13.75, a, 1.52), { color: slate });
    glow.add(place(new THREE.BoxGeometry(.05, .14, 1.9), 14.47, a, 1.0), { color: cyan, glow: 1.5 });
  }
}

function build() {
  const group = new THREE.Group(), k = new Kit(), glow = new Kit();
  group.name = 'The Pressure Iris';
  petals(k);
  seams(k);
  aperture(k, glow);
  gates(k, glow);
  stencil(k);
  machinery(k, glow);
  const headless = typeof document === 'undefined';
  const body = k.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : kitMaterial());
  const lights = glow.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : kitGlowMaterial(1.2), { cast: false, receive: false });
  body.name = 'pressureIris:body'; lights.name = 'pressureIris:glow';
  group.add(body, lights);
  return group;
}

export const PRESSURE_IRIS = {
  pressureIris: {
    name: 'The Pressure Iris', fw, fd, category: 'skate', color: cyan, static: true, ramp: true,
    blurb: 'Monumental 8-petal vacuum hatch: 72 m closed coping ring, 8 seam ledges, 4 flush gates and a mag-lift aperture that fires you skyward.',
    height, grind, build,
    // Roll through the glowing aperture (within `radius` of the hatch centre) for a vertical launch.
    launchPad: { u0: 10.5, u1: 15.5, v0: 10.5, v1: 15.5, radius: 2.5, vy: 15, liftEnergy: 4, cooldown: .5, minSpeed: .8, points: 250, label: 'IRIS LAUNCH!' },
  },
};
