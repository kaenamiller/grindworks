import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit } from '../geometry.js';

const half = 2 * CELL, hub = 1.15, rim = 3.85, tip = 3.8, deck = 1.2;
const quarter = Math.PI / 2;
const cream = '#efe2c8', navy = '#252d40', slate = '#7488ad', steel = '#dce7f2';
const bronze = '#ad5826', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';

// Looking down, +X to +Z is clockwise. Each blade ends at its numbered seam.
// A logarithmic spiral keeps the crossing angle constant through the carve.
const twist = r => -.72 * Math.log(r / hub);
const smooth = t => t * t * (3 - 2 * t);
const toe = (rim - tip) / (rim - hub);
// Solve the high edge's falloff for 80 mm of steel at the last grind station.
const falloff = ((1 - toe) ** 2 / (1 - .08 / deck) - 1) / toe;

function bank(r, across) {
  const t = (rim - r) / (rim - hub);
  const low = smooth(t), high = 1 - (1 - t) ** 2 / (1 + falloff * t);
  return deck * (low + (high - low) * smooth(across));
}

function height(u, v) {
  const x = u - half, z = v - half, r = Math.hypot(x, z);
  if (r <= hub) return deck;
  if (r >= rim - 1e-12) return 0;
  const sector = (Math.atan2(z, x) - twist(r)) / quarter;
  const across = sector - Math.floor(sector);
  // Let the lip own the discontinuity, including roundoff from the UV offset.
  return bank(r, across < 1e-12 ? 1 : across);
}

const polar = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
const local = ([x, y, z]) => [x + half, z + half, y];
const coping = Array.from({ length: 20 }, (_, i) => polar(hub, i * quarter / 5, deck));
const grind = [{ kind: 'coping', pts: [...coping, coping[0]].map(local) }];
const radii = Array.from({ length: 21 }, (_, i) => hub + (tip - hub) * i / 20);
radii.push(rim);
function bladePoint(i, r, s) {
  return polar(r, (i + s - 1) * quarter + twist(r), bank(r, s));
}
for (let i = 0; i < 4; i++) {
  grind.push({ kind: 'ledge', pts: radii.slice(0, -1).map(r => local(bladePoint(i, r, 1))) });
}

function faces(k, vertices, color, glow = 0, ink) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return k.add(geo, { color, glow, ink });
}

function quad(out, a, b, c, d) {
  out.push(...a, ...b, ...c, ...a, ...c, ...d);
}

function blade(k, i) {
  // Insert narrow edge courses into the concrete sweep. Separate the wall
  // normals at the lip, but share vertices across the poured riding surface.
  const stops = [0, .055, .071, .1, .2, .3, .4, .5, .6, .7, .8, .9, .952, .98, 1];
  const rows = radii.map(r => stops.map(s => bladePoint(i, r, s)));
  for (const [start, end, color] of [
    [0, 1, navy], [1, 2, slate], [2, 12, cream], [12, 13, bronze], [13, 14, coral],
  ]) {
    const pos = [], idx = [], stride = end - start + 1;
    for (const row of rows) {
      for (let j = start; j <= end; j++) {
        const a = pos.length / 3;
        pos.push(...row[j]);
        if (a >= stride && j > start) idx.push(a - stride - 1, a - stride, a, a - stride - 1, a, a - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    k.add(geo, { color });
  }

  // Vertical web with a bronze return and alternating steel reinforcement.
  const web = rows.map((row, j) => {
    const [x, y, z] = row.at(-1), base = bank(radii[j], 0);
    return [[x, y, z], [x, y - Math.min(.085, (y - base) * .35), z], [x, base, z]];
  });
  const lip = [], wall = [], ribs = [];
  for (let j = 1; j < web.length; j++) {
    const a = web[j - 1], b = web[j];
    for (let n = 0; n < 2; n++) {
      const out = n === 0 ? lip : j % 4 === 0 ? ribs : wall;
      if (j > 1) out.push(...a[n], ...a[n + 1], ...b[n + 1]);
      if (j < web.length - 1) out.push(...a[n], ...b[n + 1], ...b[n]);
    }
  }
  faces(k, lip, bronze);
  faces(k, wall, navy);
  faces(k, ribs, slate);

  // Fill between the 5 straight coping chords and the finer blade root.
  const edge = rows[0], fill = [];
  for (let j = 0; j < 5; j++) {
    const a = stops.indexOf(j / 5), b = stops.indexOf((j + 1) / 5);
    for (let n = a + 1; n < b; n++) fill.push(...edge[a], ...edge[n + 1], ...edge[n]);
  }
  faces(k, fill, steel);
}

function ring(k, inner, outer, y, count, color) {
  const verts = [];
  for (let i = 0; i < count; i++) {
    const a = i * 4 * quarter / count, b = (i + 1) * 4 * quarter / count;
    quad(verts, polar(inner, a, y), polar(inner, b, y), polar(outer, b, y), polar(outer, a, y));
  }
  faces(k, verts, color);
}

function sump(k) {
  ring(k, 3.74, 3.96, .006, 96, navy);
  ring(k, 3.95, 3.995, .018, 96, slate);
  const stripes = [], arrows = [];
  for (let i = 0; i < 8; i++) {
    const a = i * quarter / 2;
    const p = (r, offset) => polar(r, a + offset, .014);
    for (let j = 0; j < 7; j++) {
      const t = j * .066;
      quad(stripes, p(3.841, t), p(3.841, t + .033), p(3.95, t + .059), p(3.95, t + .026));
    }
    for (let j = 0; j < 3; j++) {
      const t = .51 + j * .085;
      for (const r of [3.841, 3.95]) {
        const a = p(r, t), b = p(r, t + .037), c = p(3.895, t + .065), d = p(3.895, t + .028);
        if (r < 3.895) quad(arrows, a, b, c, d);
        else quad(arrows, d, c, b, a);
      }
    }
  }
  faces(k, stripes, amber);
  faces(k, arrows, cyan, 1.5);
}

// PROP 4 // SWIRL in cut strokes, so the lettering survives kit batching.
function stencil(k) {
  const glyphs = {
    P: ['0600404303'], R: ['0600404303', '2346'], O: ['030040460604'],
    4: ['000343', '3036'], '/': ['0640'], S: ['40000343', '444606'],
    W: ['0006234640'], I: ['0040', '2026', '0646'], L: ['000646'],
  };
  const letters = [];
  let left = -.65;
  for (const letter of 'PROP 4 // SWIRL') {
    if (letter === ' ') { left += .04; continue; }
    for (const path of glyphs[letter]) {
      for (let i = 2; i < path.length; i += 2) {
        const x = left + path[i - 2] * .016, z = (path[i - 1] - 3) * .029;
        const dx = left + path[i] * .016 - x, dz = (path[i + 1] - 3) * .029 - z;
        const scale = .009 / Math.hypot(dx, dz);
        const p = (t, side) => [x + t * dx - side * dz * scale, deck, z + t * dz + side * dx * scale];
        quad(letters, p(0, -1), p(0, 1), p(1, 1), p(1, -1));
      }
    }
    left += .099;
  }
  const plate = k.box(1.42, .018, .32, 0, deck - .012, 0, { color: navy });
  faces(k, letters, cream, 0, plate);
}

function boss(k) {
  ring(k, 1.052, hub, deck, coping.length, steel);

  k.cyl(.81, .81, .06, 0, deck - .037, 0, { color: amber, seg: 40 });
  const teeth = [], sockets = [], bolts = [];
  for (let j = 0; j < 20; j++) {
    const a = j * quarter / 5;
    const p = (r, offset) => polar(r, a + offset, deck - .003);
    // Recess the gear face just enough to seat the flush hex heads.
    const root = p(.79, 0), next = p(.79, quarter / 5);
    quad(teeth, root, next, p(1.052, quarter / 5), p(1.052, 0));
    quad(teeth, root, p(.69, .073), p(.69, .21), next);
    if (j % 2) continue;
    const [x, , z] = p(.91, 0);
    const hex = (r, n) => [x + r * Math.cos(n * Math.PI / 3), deck, z + r * Math.sin(n * Math.PI / 3)];
    for (let n = 0; n < 6; n++) {
      quad(sockets, hex(.043, n), hex(.043, n + 1), hex(.068, n + 1), hex(.068, n));
      bolts.push(x, deck, z, ...hex(.043, n + 1), ...hex(.043, n));
    }
  }
  faces(k, teeth, bronze);
  faces(k, sockets, navy);
  faces(k, bolts, steel);
  stencil(k);
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'The Impeller';
  sump(k);
  for (let i = 0; i < 4; i++) blade(k, i);
  boss(k);
  group.add(k.mesh(typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined));
  return group;
}

export const IMPELLER_HUB = {
  impellerHub: {
    name: 'The Impeller', fw: 4, fd: 4, category: 'skate', static: true, color: amber,
    blurb: 'Flush 4-blade propeller hub — curved bank-kicker petals, 1.2 m manual boss cap, and 4 spiral hubba grind lips.',
    height, grind, build,
  },
};
