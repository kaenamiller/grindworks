import * as THREE from 'three';
import { CELL, RAIL_Y } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit } from '../geometry.js';

const half = CELL, deck = 2.6, top = 4.6;
const navy = '#252d40', slate = '#7488ad', steel = '#dce7f2', coral = '#f06438';
const cyan = '#24c8f0', bronze = '#ad5826', amber = '#f2b430';
const tau = 2 * Math.PI;

// One full turn, then an elliptical quarter turn tangent to the +u exit.
function thread() {
  const pts = [[1, 0, RAIL_Y], [1, half, .78]];
  const ease = t => t * t * (3 - 2 * t);
  for (let i = 1; i <= 32; i++) {
    const a = Math.PI - tau * i / 32;
    // Stay low under the deck, then flare past the entry on the upper flight.
    const r = i <= 16 ? 1 - .15 * ease(i / 16) : .85 + .65 * ease((i - 16) / 16);
    const y = i <= 16 ? .78 + .5 * i / 16 : 1.28 + 1.04 * (i - 16) / 16;
    pts.push([half + r * Math.cos(a), half + r * Math.sin(a), y]);
  }
  for (let i = 1; i <= 8; i++) {
    const t = i / 8, a = t * Math.PI / 2;
    pts.push([2.25 - 1.75 * Math.cos(a), half + 1.5 * Math.sin(a), deck - .28 * (1 - t) ** 2]);
  }
  pts.push([2 * half, 3.5, deck]);
  return pts;
}

const rail = thread();
const rim = [[2, 3.94, deck], [3.82, 3.94, deck], [3.94, 3.82, deck], [3.94, 2, deck]];

// solidTop accepts rectangles. Mirror the shaft's circular section in thin
// slices, leaving the entire rest of the footprint open at ground level.
const solids = Array.from({ length: 16 }, (_, i) => {
  const z = i / 16 - .5, x = Math.sqrt(.25 - (z + 1 / 32) ** 2);
  return { u0: half - x, u1: half + x, v0: half + z, v1: half + z + 1 / 16, top };
});
solids.push({ u0: half, u1: 2 * half, v0: half, v1: 2 * half, bottom: deck - .26, top: deck });

function surface(k, vertices, color, glow = 0) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  k.add(geo, { color, glow });
}

function grindStock(k) {
  // Section in outward offset and height. Share the bisector at each joint
  // across all faces, including the two edges of the luminous crown.
  const profile = [
    [-.11, -.17, navy], [.08, -.17, navy], [.13, -.12, coral],
    [.13, -.012, coral], [.095, .008, steel], [.028, .008, cyan],
    [-.028, .008, steel], [-.09, .008, slate], [-.11, -.01, navy],
  ];
  const rings = rail.map(([u, v, y], i) => {
    const [a, b] = rail[Math.max(i - 1, 0)], [c, d] = rail[Math.min(i + 1, rail.length - 1)];
    const len = Math.hypot(c - a, d - b);
    return profile.map(([r, h]) => [u - half + r * (b - d) / len, y + h, v - half + r * (c - a) / len]);
  });
  profile.forEach(([, , color], j) => {
    const next = (j + 1) % profile.length, verts = [];
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1], b = rings[i];
      verts.push(...a[j], ...b[j], ...b[next], ...a[j], ...b[next], ...a[next]);
    }
    surface(k, verts, color, color === cyan ? 1.5 : 0);
  });
  for (const end of [rings[0], rings.at(-1).slice().reverse()]) {
    const cap = [];
    for (let j = 1; j < end.length - 1; j++) cap.push(...end[0], ...end[j], ...end[j + 1]);
    surface(k, cap, navy);
  }

  k.box(.13, .55, .13, -1, .275, -1.64, { color: navy });
  k.box(.28, .06, .28, -1, .03, -1.64, { color: steel });
  k.box(.18, .1, .18, -1, .49, -1.64, { color: coral });
  for (let i = 1; i < rail.length - 2; i += 4) {
    const [u, v, y] = rail[i], x = u - half, z = v - half;
    // Keep radial brackets out of the approach lane and the deck.
    if ((x < 0 && z < 0 && y > 1.6) || (x >= 0 && z >= 0 && y > 2)) continue;
    const span = Math.hypot(x, z) - .4, angle = Math.atan2(z, x);
    k.box(span, .1, .12, x - span / 2 * Math.cos(angle), y - .16, z - span / 2 * Math.sin(angle),
      { color: navy, rot: [0, -angle, .2] });
  }
}

function collar(k, r, bottom, height, color, glow = 0, taper = r) {
  k.cyl(taper, r, height, 0, bottom + height / 2, 0, { color, glow, seg: 20 });
}

function bolts(k, radius, y, size, count) {
  for (let i = 0; i < count; i++) {
    const a = tau * i / count;
    k.cyl(size, size, .046, radius * Math.cos(a), y + .023, radius * Math.sin(a), { color: steel, seg: 6 });
  }
}

function tailshaft(k) {
  collar(k, .79, 0, .025, navy);
  collar(k, .68, .025, .018, cyan, 2);
  collar(k, .58, .043, .15, slate, 0, .51);
  bolts(k, .735, .025, .036, 10);
  k.cyl(.45, .45, 3.36, 0, 1.86, 0, { color: slate, seg: 24, open: true, trim: 'ribs', scale: 2 });
  for (const y of [.2, 1.46, 3.13]) {
    collar(k, .55, y, .105, navy);
    collar(k, .525, y + .105, .056, steel);
    bolts(k, .488, y + .161, .034, 8);
  }
  // Draft scales on opposite sides with split metre bars.
  for (const side of [-1, 1]) {
    for (let i = 5; i <= 30; i++) {
      if (i >= 14 && i <= 17) continue;
      const major = i % 5 === 0;
      k.box(major ? .15 : .068, major ? .044 : .018, .02, 0, i / 10, side * .45, { color: steel });
      if (major) k.box(.056, .044, .02, side * .12, i / 10, side * .433, { color: coral });
    }
  }
}

function platform(k) {
  k.box(1.98, .21, 1.98, 1, deck - .155, 1, { color: navy, trim: 'rivets' });
  k.box(2, .05, 2, 1, deck - .025, 1, { color: '#a9bcd1', trim: 'grate', scale: 1 });
  for (const side of [0, 1]) {
    const w = side ? .024 : 1.82, d = side ? 1.82 : .024;
    k.box(w, .045, d, side ? 1.987 : 1, deck - .14, side ? 1 : 1.987, { color: cyan, glow: 1 });
  }
  for (let i = 1; i < rim.length; i++) {
    const [u, v] = rim[i - 1], [a, b] = rim[i];
    k.cyl(.055, .055, Math.hypot(a - u, b - v), (a + u) / 2 - half, deck, (b + v) / 2 - half,
      { color: steel, seg: 10, rot: [Math.PI / 2, 0, -Math.atan2(a - u, b - v)] });
  }
  for (const [y, h, width, color] of [[1.17, 2.34, .12, slate], [.06, .12, .26, navy],
    [.38, .34, .15, coral], [2.2, .28, .23, navy], [2.12, .055, .24, amber]]) {
    k.box(width, h, width, 1.83, y, 1.83, { color });
  }
}

// Loft swept, pitched foil sections. Broad shoulders and rounded tips keep
// the three lobes readable from the build camera.
function propeller(k) {
  collar(k, .46, 3.38, .22, navy, 0, .32);
  collar(k, .34, 3.6, .085, cyan, 2);
  collar(k, .32, 3.685, .47, bronze);
  const sections = [
    // radius, sweep, half-chord, thickness, pitch
    [.22, -.055, .12, .09, .94], [.43, -.065, .215, .088, .82],
    [.62, -.045, .31, .078, .68], [.79, .005, .35, .069, .54],
    [.925, .075, .30, .057, .43], [1.015, .135, .205, .044, .36],
    [1.065, .17, .116, .032, .32], [1.084, .18, .034, .015, .29],
  ];
  for (let blade = 0; blade < 3; blade++) {
    const a = tau * blade / 3 + .28, c = Math.cos(a), s = Math.sin(a);
    const rings = sections.map(([x, sweep, width, thickness, pitch]) =>
      Array.from({ length: 12 }, (_, j) => {
        const t = tau * j / 12, chord = width * Math.cos(t), h = thickness * Math.sin(t);
        const z = sweep + chord * Math.cos(pitch) - h * Math.sin(pitch);
        const y = 3.93 + chord * Math.sin(pitch) + h * Math.cos(pitch);
        return [x * c - z * s, y, x * s + z * c];
      }));
    const face = [], back = [], lip = [];
    for (let i = 1; i < rings.length; i++) {
      const p = rings[i - 1], q = rings[i];
      for (let j = 0; j < p.length; j++) {
        const next = (j + 1) % p.length;
        const verts = i >= 6 || j === 0 ? lip : j < 6 ? face : back;
        verts.push(...p[j], ...q[j], ...q[next], ...p[j], ...q[next], ...p[next]);
      }
    }
    const tip = rings.at(-1);
    for (let j = 1; j < tip.length - 1; j++) lip.push(...tip[0], ...tip[j + 1], ...tip[j]);
    surface(k, face, amber);
    surface(k, back, bronze);
    surface(k, lip, '#ffda79');
  }
  collar(k, .35, 4.15, .085, navy);
  bolts(k, .3, 4.235, .033, 8);
  collar(k, .25, 4.235, .295, amber, 0, .105);
  collar(k, .105, 4.53, .07, steel, 0, .06);
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Tailshaft Helix';
  tailshaft(k);
  grindStock(k);
  platform(k);
  propeller(k);
  // The shared trim atlas requires a canvas, as in Rigger's Harp.
  group.add(k.mesh(typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined));
  return group;
}

export const TAILSHAFT_HELIX = {
  tailshaftHelix: {
    name: 'Tailshaft Helix', fw: 2, fd: 2, category: 'skate', static: true, color: coral,
    blurb: 'Vertical propeller tailshaft wrapped in a screw-thread grind rail climbing from 0.7 m to a 2.6 m Catwalk deck.',
    height: () => 0, solids,
    grind: [{ pts: rail, kind: 'rail' }, { pts: rim, kind: 'coping' }],
    build,
  },
};
