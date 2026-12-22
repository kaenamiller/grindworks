import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox } from '../geometry.js';

const fw = 3, fd = 10, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', steel = '#dce7f2';

const jaws = [
  [1.5, 5.0, 2.8], [4, 7.5, 3.1], [6.5, 10, 3.4],
  [9, 12.5, 3.7], [11.5, 15, 4], [14, 17.5, 4.3],
].map(([start, end, top], i) => ({ start, end, top, side: i % 2 ? -1 : 1 }));

function height(u, v) {
  // The two shared boundaries belong to the open lane.
  const side = u > 4.5 && u <= 5.1 ? 1 : u >= .9 && u < 1.5 ? -1 : 0;
  if (side) for (const jaw of jaws) {
    if (jaw.side === side && v >= jaw.start && v <= jaw.end) return jaw.top;
  }
  return 0;
}

const grind = jaws.map(({ start, end, top, side }) => {
  const u = side > 0 ? 4.5 : 1.5;
  return { kind: 'coping', pts: [[u, start, top], [u, end, top]] };
});
grind.push({ kind: 'rail', pts: [[3, .5, .55], [3, 19.5, .55]] });

// Broken stencil strokes, drawn as flat ink on the inward face. Local right is side * Z.
const glyphs = ['abefg', 'g', 'abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg'];
function stencil(k, side, y, z, index) {
  const ink = k.box(.016, .56, 1.32, side * 1.5, y, z, { color: navy });
  for (const [i, glyph] of [0, 1, 2, index + 3].entries()) {
    for (const stroke of glyphs[glyph]) {
      const row = 'agd'.indexOf(stroke);
      const dx = row >= 0 ? 0 : 'fe'.includes(stroke) ? -.098 : .098;
      const dy = row >= 0 ? (1 - row) * .184 : 'fb'.includes(stroke) ? .092 : -.092;
      k.add(new THREE.PlaneGeometry(row >= 0 ? .176 : .048, row >= 0 ? .048 : .138), {
        at: [side * 1.489, y + dy, z + side * ((i - 1.5) * .295 + dx)],
        rot: [0, -side * Math.PI / 2, 0], color: white, ink,
      });
    }
  }
}

function linkage(k, side, z, top) {
  const x = side * 2.54;
  k.add(chamferBox(.9, .24, 2.86, .15), { at: [side * 2.55, .12, z], color: navy });
  k.box(.72, .2, 2.44, x, .33, z, { color: slate });

  // Folding boom and telescoping ram in the vertical plane of the bed.
  const heel = [-.93, .43], knee = [.64, top * .56], wrist = [-.38, top - .55];
  function link([a, b], [c, d], width, depth, color) {
    k.box(width, Math.hypot(c - a, d - b), depth, x, (b + d) / 2, z + side * (a + c) / 2,
      { color, rot: [Math.atan2(side * (c - a), d - b), 0, 0] });
  }
  link(heel, knee, .44, .38, navy);
  link(knee, wrist, .42, .32, navy);
  const foot = [1.03, .39], collar = foot.map((value, i) => (value + knee[i]) / 2);
  link(foot, knee, .17, .17, steel);
  link(foot, collar, .31, .31, coral);
  k.box(.46, .52, .82, side * 2.25, wrist[1], z + side * wrist[0], { color: navy });
  for (const [offset, y] of [heel, knee, wrist]) {
    for (const [r, length, pos, color] of [[.245, .59, 2.54, coral], [.153, .07, 2.86, navy], [.074, .04, 2.91, steel]]) {
      k.cyl(r, r, length, side * pos, y, z + side * offset, { color, seg: 8, rot: [0, 0, Math.PI / 2] });
    }
  }
}

function shield(k, { start, end, top, side }, index) {
  const z = (start + end) / 2 - halfD, span = end - start;
  const mid = (top + .22) / 2;
  linkage(k, side, z, top);
  // Rotate the chamfers into the elevation. A dark reveal separates the two ceramic tiles.
  function plate(x, thickness, width, height, offset, cut, color) {
    k.add(chamferBox(height, thickness, width, cut), {
      at: [side * x, mid, z + side * offset], rot: [0, 0, Math.PI / 2], color,
    });
  }
  plate(1.94, .32, span, top - .22, 0, .23, navy);
  plate(1.75, .23, span - .025, top - .27, 0, .22, coral);
  plate(1.635, .15, span - .16, top - .48, 0, .19, navy);
  plate(1.56, .12, 2.04, top - .57, -.55, .145, cream);
  plate(1.56, .12, .94, top - .57, 1.1, .145, white);
  stencil(k, side, top - .81, z - side * .72, index);

  // Hot root with a narrow bright core and a transverse scanner below it.
  k.box(.09, top - .69, .115, side * 1.544, mid, z + side * .55, { color: coral, glow: .5 });
  k.box(.02, top - .76, .055, side * 1.49, mid, z + side * .55, { color: amber, glow: 2 });
  k.box(.04, .155, 2.88, side * 1.49, .8, z, { color: navy });
  k.box(.02, .059, 2.76, side * 1.465, .8, z, { color: cyan, glow: 1.5 });
  for (let i = 0; i < 3; i++) {
    k.box(.015, .28, .105, side * 1.497, top - .77, z + side * (.88 + .21 * i),
      { color: coral, rot: [side * .4, 0, 0] });
  }
  for (const sign of [-1, 1]) {
    k.box(.34, top - .93, .105, side * 1.8, mid, z + sign * 1.655, { color: coral });
    k.box(.35, .18, .36, side * 1.67, top - .1, z + sign * 1.28, { color: navy });
  }
  k.box(.25, .14, 2.86, side * 1.63, top - .09, z, { color: coral });
}

function bed(k) {
  k.add(chamferBox(6, .08, 20, .18), { at: [0, -.037, 0], color: cream });
  for (const side of [-1, 1]) {
    k.box(.79, .008, 19.5, side * 2.54, .007, 0, { color: slate });
    k.box(.065, .006, 19.5, side * 1.63, .006, 0, { color: coral });
    for (const z of [-9.4, 9.4]) {
      k.add(chamferBox(.42, .12, 1.2, .1), { at: [side * 1.86, .06, z], color: navy });
      k.box(.16, .012, .92, side * 1.86, .126, z, { color: cyan, glow: .5 });
    }
  }
  k.box(.34, .008, 19, 0, .008, 0, { color: navy });
  k.box(.074, .006, 19, 0, .015, 0, { color: amber, glow: 1 });
  for (let z = -9; z <= 9; z += 2.25) {
    k.box(.22, .1, .35, 0, .06, z, { color: coral });
    k.box(.105, .4, .15, 0, .3, z, { color: navy });
  }
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Hull Stitcher';
  bed(k);
  jaws.forEach((jaw, i) => shield(k, jaw, i));
  for (const { pts: [[u, start, y], [, end]], kind } of grind) {
    const r = kind === 'rail' ? .079 : .07;
    k.cyl(r, r, end - start, u - halfW, y, (start + end) / 2 - halfD,
      { color: steel, seg: 10, rot: [Math.PI / 2, 0, 0] });
  }
  // The shared trim sheet uses a browser canvas.
  const headless = typeof document === 'undefined';
  group.add(k.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined));
  return group;
}

export const HULL_STITCHER = {
  hullStitcher: {
    name: 'Hull Stitcher', fw, fd, category: 'skate', static: true, wallride: true, color: coral,
    blurb: 'Automated hull-welding corridor — six staggered rising wallride shields with top coping rails and a central recovery seam.',
    height, grind, build,
  },
};
