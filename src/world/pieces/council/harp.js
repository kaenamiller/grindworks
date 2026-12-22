import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox } from '../geometry.js';

const fw = 4, fd = 6, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', steel = '#dce7f2';

const startV = 1, endV = 11, spacing = 1.5;
const socketV = startV - .4, pegV = endV + .41;
const grind = [
  [4, 1.35], [3.45, 1.2], [2.9, 1.05], [2.35, .9], [1.8, .75],
].map(([top, bottom], harpNote) => {
  const u = halfW + (harpNote - 2) * spacing;
  return { pts: [[u, startV, top], [u, endV, bottom]], kind: 'rail', harpNote };
});

function height(u, v) {
  if (v > socketV + .35 && v < pegV - .36) return 0;
  for (const { pts } of grind) {
    const dx = Math.abs(u - pts[0][0]);
    if (v < startV) {
      const dz = Math.abs(v - socketV);
      if (dx <= .42 && dz <= .35 && dx + dz <= .65) return .18;
    } else {
      const dz = Math.abs(v - pegV);
      if (dx <= .36 * Math.sqrt(3) / 2 && dz + dx / Math.sqrt(3) <= .36) return .16;
    }
  }
  return 0;
}

// Open web below the socket line leaves the tops clear for deck transfers.
function neck(k) {
  const z = socketV + .08 - halfD;
  function beam(x0, y0, x1, y1, width, depth, color) {
    k.box(Math.hypot(x1 - x0, y1 - y0), width, depth, (x0 + x1) / 2, (y0 + y1) / 2, z,
      { color, rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
  }
  const high = grind[0].pts[0][2], low = grind.at(-1).pts[0][2];
  const line = x => high + (low - high) * (x + 3) / (4 * spacing);
  for (const [offset, color] of [[.13, white], [.72, navy]]) {
    beam(-3.65, line(-3.65) - offset, 3.52, line(3.52) - offset, .16, .29, color);
  }
  for (let i = 0; i < 8; i++) {
    const x = (i - 4) * spacing / 2;
    beam(x, line(x) - (i % 2 ? .13 : .72), x + spacing / 2, line(x + spacing / 2) - (i % 2 ? .72 : .13), .105, .14, white);
  }

  // Raked kingpost and beacon, offset outboard of the highest stay.
  beam(-3.28, .12, -3.69, high + .54, .23, .35, white);
  beam(-3.64, high - .16, -3.28, high + .18, .12, .17, navy);
  beam(-3.69, high + .42, -3.2, high - .12, .14, .2, coral);
  k.cyl(.19, .19, .12, -3.69, high + .54, z, { color: navy, seg: 8 });
  k.cyl(.1, .14, .2, -3.69, high + .7, z, { color: amber, glow: 2, seg: 8 });
}

function socket(k, x, top, slope) {
  k.add(chamferBox(.84, .18, .7, .12), { at: [x, .09, socketV - halfD], color: navy });
  k.box(.52, .15, .45, x, .25, socketV - halfD, { color: coral });
  const rise = top - .3;
  k.box(.24, Math.hypot(rise, .22), .24, x, .3 + rise / 2, socketV - .01 - halfD,
    { color: white, rot: [Math.atan2(.22, rise), 0, 0] });
  k.box(.42, .45, .4, x, top - .19, socketV + .05 - halfD, { color: navy });
  for (const [offset, radius, depth, color] of [[-.15, .187, .14, coral], [-.05, .129, .12, steel], [.03, .1, .06, cyan]]) {
    k.cyl(radius, radius, depth, x, top - offset * slope, startV + offset - halfD, { color, seg: 8, rot: [Math.PI / 2 + Math.atan(slope), 0, 0], glow: color === cyan ? 1 : 0 });
  }
}

function peg(k, x, bottom, slope) {
  const z = pegV - halfD;
  const hex = (r, y, h, color, glow = 0) => k.cyl(r, r, h, x, y, z, { color, glow, seg: 6 });
  hex(.36, .08, .16, navy);
  hex(.29, .2, .08, coral);
  hex(.22, bottom / 2 - .01, bottom - .46, navy);
  hex(.26, bottom - .22, .08, cyan, 1.5);
  hex(.31, bottom - .11, .15, navy);
  hex(.32, bottom, .09, coral);
  hex(.155, bottom + .08, .08, steel);
  k.box(.2, .015, .042, x, bottom + .12, z, { color: navy });

  // Open-sided turnbuckle with two hex locknuts, coaxial with the stay.
  const rot = [Math.PI / 2 + Math.atan(slope), 0, 0];
  for (const offset of [-.16, .23]) {
    k.cyl(.12, .12, .11, x, bottom - offset * slope, endV + offset - halfD, { color: steel, seg: 6, rot });
  }
  for (const side of [-1, 1]) {
    k.box(.045, .39, .065, x + side * .09, bottom - .035 * slope, endV + .035 - halfD, { color: navy, rot });
  }
  k.cyl(.069, .069, .38, x, bottom - .19 * slope, endV + .19 - halfD, { color: slate, seg: 8, rot });
}

// Broken strokes in the concrete keep the lane numbers legible without a font or texture.
const digits = ['bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg'];
function soundboard(k) {
  k.add(chamferBox(8, .08, 12, .28), { at: [0, -.037, 0], color: cream });
  for (const z of [-3, 0, 3]) k.box(8, .003, .022, 0, .005, z, { color: '#baa990' });
  for (const x of [-2.25, -.75, .75, 2.25]) k.box(.018, .003, 12, x, .005, 0, { color: '#baa990' });
  for (const { pts, harpNote } of grind) {
    const x = pts[0][0] - halfW;
    for (const [a, b] of [[startV - halfD, 3.7], [4.77, endV - halfD]]) {
      const z = (a + b) / 2, length = b - a;
      k.box(.094, .004, length, x, .008, z, { color: navy });
      k.box(.042, .004, length, x, .012, z, { color: cyan, glow: .5 });
    }
    for (const mark of digits[harpNote]) {
      const horizontal = 'agd'.indexOf(mark);
      const dx = horizontal >= 0 || harpNote === 0 ? 0 : 'fe'.includes(mark) ? -.17 : .17;
      const dz = horizontal >= 0 ? (horizontal - 1) * .32 : 'fb'.includes(mark) ? -.16 : .16;
      k.box(horizontal >= 0 ? .4 : .088, .005, horizontal >= 0 ? .085 : .215,
        x + dx, .009, 4.23 + dz, { color: navy });
    }
    for (const side of [-1, 1]) {
      k.box(.18, .005, .07, x + side * .45, .009, 4.23, { color: coral });
    }
  }
}

// Baked highlight along the roundstock, like the glossy rails in skate.js.
let polished;
function cableMaterial() {
  if (polished) return polished;
  const bands = [0x8698ad, 0xc5d3e3, 0xffffff, 0xb9cada, 0x71859c, 0x8698ad];
  const pixels = new Uint8Array(bands.flatMap(c => [c >> 16, (c >> 8) & 255, c & 255, 255]));
  const map = new THREE.DataTexture(pixels, bands.length, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return polished = toon(0xffffff, { map, grime: 0 });
}

function build() {
  const group = new THREE.Group(), k = new Kit(), tubes = [];
  group.name = "Rigger's Harp";
  soundboard(k);
  neck(k);
  for (const { pts: [[u, start, top], [, end, bottom]] } of grind) {
    const x = u - halfW, run = end - start, drop = top - bottom;
    socket(k, x, top, drop / run);
    peg(k, x, bottom, drop / run);
    // Same ten-sided stock as skate.js, without its import-time canvas setup.
    const tube = new THREE.CylinderGeometry(.079, .079, Math.hypot(run, drop), 10);
    tube.rotateX(Math.PI / 2 + Math.atan2(drop, run));
    tube.translate(x, (top + bottom) / 2, (start + end) / 2 - halfD);
    tubes.push(tube);
  }
  const rails = new THREE.Mesh(mergeGeometries(tubes), cableMaterial());
  tubes.forEach(tube => tube.dispose());
  rails.castShadow = rails.receiveShadow = true;
  // The shared trim atlas needs a canvas. Geometry checks can run without one.
  const headless = typeof document === 'undefined';
  group.add(k.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined), rails);
  return group;
}

export const RIGGERS_HARP = {
  riggersHarp: {
    name: "Rigger's Harp", fw, fd, category: 'skate', static: true, color: cyan,
    blurb: 'Five stepped stay-cable rails — hop across all five strings to play a rising pentatonic arpeggio.',
    height, grind, build,
  },
};
