import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox } from '../geometry.js';

const fw = 3, fd = 11, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', steel = '#dce7f2';
const smooth = t => t * t * (3 - 2 * t);

// Cubic Hermite spans, with grades in metres per metre. Ease through the
// cradle so even the downhill end of the kick clears the grind lines.
function span(v, a, b, y0, y1, m0, m1) {
  const t = (v - a) / (b - a);
  return y0 + (y1 - y0) * smooth(t) + (b - a) * t * (1 - t) * (m0 * (1 - t) - m1 * t);
}

const apronV = 16.5, lipV = 22, lipY = 1.65;

function slopeH(v) {
  if (v <= 2.4) return 2.6;
  if (v <= 8.2) return span(v, 2.4, 8.2, 2.6, 1.63, 0, -.1);
  if (v <= 11.2) return span(v, 8.2, 11.2, 1.63, 1.46, -.1, -.1);
  if (v < 14.5) return span(v, 11.2, 14.5, 1.46, 0, -.1, 0);
  // Parabolic kicker joins the flat basin at zero grade and exits at 0.6.
  if (v <= apronV) return 0;
  if (v >= lipV) return lipY;
  return lipY * ((v - apronV) / (lipV - apronV)) ** 2;
}

function cradleH(v) {
  if (v < 9.1) return span(v, 8.2, 9.1, 1.63, 1.85, -.1, 0);
  if (v <= 10.6) return 1.85;
  return 1.85 + .11 * ((v - 10.6) / .6) ** 2;
}

function height(u, v) {
  const y = slopeH(v);
  return u >= 1.6 && u <= 4.4 && v >= 8.2 && v <= 11.2 ? Math.max(y, cradleH(v)) : y;
}

const steps = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / n);
const ways = [2, ...steps(2.4, 8.2, 14), ...steps(8.2, 11.2, 6), ...steps(11.2, 14.5, 16), 14.5, 15];
const grind = [2, 4].map(u => ({
  kind: 'rail', pts: ways.map(v => [u, v, slopeH(v) + .55]),
}));
grind.push({ kind: 'coping', pts: [[0, lipV, lipY], [2 * halfW, lipV, lipY]] });

// Sweep a pair of section points along v. Share normals along the run,
// keeping crisp folds across the flanges and concrete returns.
function strip(k, vs, section, color, glow = 0) {
  const pos = [], idx = [];
  for (const v of vs) {
    const i = pos.length / 3;
    const [[x0, y0], [x1, y1]] = section(v);
    pos.push(x0, y0, v - halfD);
    // The sled side starts at a single point where it meets the slope.
    if (!i && x0 === x1 && y0 === y1) continue;
    pos.push(x1, y1, v - halfD);
    if (i >= 2) idx.push(i - 2, i, i - 1);
    if (i) idx.push(i - 1, i, i + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return k.add(geo, { color, glow });
}

function band(k, vs, x, width, h, color, glow) {
  return strip(k, vs, v => [[x - width / 2, h(v)], [x + width / 2, h(v)]], color, glow);
}

function wall(k, vs, x, bottom, top, color) {
  strip(k, vs, v => x < 0 ? [[x, bottom(v)], [x, top(v)]] : [[x, top(v)], [x, bottom(v)]], color);
}

// Painted quadrilaterals follow the grade without protruding box corners.
function paint(k, points, color, glow = 0, ink) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return k.add(geo, { color, glow, ink });
}

function arrows(k, x, v, width, h, color) {
  for (const s of [-1, 1]) {
    const p = (a, b) => [x + s * a * width, h(b), b - halfD];
    const q = [p(0, v), p(0, v + .09), p(.5, v - .055), p(.5, v - .145)];
    paint(k, s > 0 ? q : q.reverse(), color);
  }
}

function concrete(k) {
  const run = [0, ...ways, apronV], apron = [...steps(apronV, lipV, 22), lipV];
  // Slight reveal over the plaza floor prevents coplanar flicker in the basin.
  const surface = v => slopeH(v) + .004;
  band(k, run, 0, 6, surface, cream);
  band(k, apron, 0, 6, surface, white);
  for (const s of [-1, 1]) {
    wall(k, run, s * 2.97, () => -.04, surface, '#546781');
    wall(k, apron, s * 2.97, () => -.04, surface, slate);
    band(k, run, s * 2.81, .38, v => surface(v) + .005, navy);
    band(k, run, s * 2.54, .045, v => surface(v) + .006, white);
    band(k, apron, s * 2.81, .38, v => surface(v) + .005, navy);
    band(k, apron, s * 2.69, .06, v => surface(v) + .012, cyan, 1.5);
    for (let i = 0; i < 28; i++) {
      const v = .08 + i * .59;
      const p = (a, b) => [s * (2.66 + a), slopeH(b) + .019, b - halfD];
      const q = [p(0, v + .19), p(0, v + .45), p(.3, v + .26), p(.3, v)];
      paint(k, s > 0 ? q : q.reverse(), i < 25 ? amber : cyan);
    }
    // Recessed bulkhead frames seen from adjacent lanes.
    for (const v of [.3, 2.4, 4.5, 6.6, 8.7, 10.8, 12.9, 20.5, 21.7]) {
      const h = Math.min(slopeH(v - .1), slopeH(v + .1));
      k.box(.13, h, .18, s * 2.93, h / 2, v - halfD, { color: navy });
      k.box(.15, .12, .19, s * 2.925, h * .72, v - halfD, { color: v > 18 ? cyan : amber });
    }
  }
  for (const [v, sign] of [[0, 1], [lipV, -1]]) {
    const y = surface(v);
    const z = v - halfD + sign * .02;
    const edge = 2.97 * sign;
    paint(k, [[-edge, 0, z], [-edge, y, z], [edge, y, z], [edge, 0, z]], navy);
    for (let i = -3; i <= 3; i++) {
      k.box(.76, y - .42, .07, i * .84, y / 2, v - halfD + sign * .04, { color: slate });
    }
    k.box(6, .105, .08, 0, y - .13, v - halfD + sign * .04, { color: v ? cyan : amber, glow: .5 });
  }
  for (const v of [2.4, 5.3, 8.2, 11.2, 14.5, apronV]) {
    band(k, [v - .014, v + .014], 0, 5.02, t => surface(t) + .003, '#ac9f8b');
  }
  for (const v of [15.45, 15.9, 16.35]) arrows(k, 0, v, 1.5, () => .015, navy);
  // Tide gauges and paired illuminated slots below the polished lip.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 11; i++) {
      const v = 18.35 + i * .3, w = i % 5 ? .16 : .36;
      band(k, [v, v + .04], s * (2.56 - w / 2), w, t => surface(t) + .014, slate);
    }
  }
  for (const v of [20.16, 21.49]) {
    band(k, [v - .04, v + .1], 0, 5.24, t => surface(t) + .012, navy);
    for (let i = -3; i <= 3; i++) {
      band(k, [v, v + .06], i * .74, .67, t => surface(t) + .015, cyan, 2);
    }
  }
  const rot = [0, 0, Math.PI / 2];
  k.cyl(.05, .05, 2 * halfW - .28, 0, lipY, lipV - halfD, { color: steel, rot, seg: 12, open: true });
  for (const s of [-1, 1]) k.cyl(.05, .05, .14, s * (halfW - .07), lipY, lipV - halfD, { color: coral, rot, seg: 12 });
}

function launchWay(k, x) {
  const top = v => slopeH(v) + .55;
  // Folded steel channel, with a bright grease line between wear strips.
  const profile = [
    [-.045, -.27], [-.045, -.09], [-.16, -.09], [-.16, 0],
    [-.12, 0], [-.048, 0], [.048, 0], [.12, 0], [.16, 0],
    [.16, -.09], [.045, -.09], [.045, -.27], [-.045, -.27],
  ];
  for (let i = 1; i < profile.length; i++) {
    const color = i === 6 ? amber : i === 4 || i === 8 ? steel : navy;
    strip(k, ways, v => [profile[i - 1], profile[i]].map(([dx, dy]) => [x + dx, top(v) + dy]),
      color, color === amber ? 1.5 : 0);
  }
  for (const v of [2.28, 3.65, 5.02, 6.39, 7.76, 9.13, 10.5, 11.87, 13.24, 14.72]) {
    const y = slopeH(v), z = v - halfD;
    k.box(.48, .09, .34, x, y + .045, z, { color: navy });
    k.box(.17, .32, .16, x, y + .21, z, { color: slate });
    k.box(.32, .07, .19, x, y + .3, z, { color: coral });
  }
  for (const v of [ways[0], ways.at(-1)]) {
    const z = v - halfD + (v === ways[0] ? .016 : -.016);
    k.box(.32, .09, .032, x, top(v) - .045, z, { color: amber });
    k.box(.09, .18, .032, x, top(v) - .18, z, { color: navy });
  }
  for (const v of [2.65, 2.96, 3.27, 7.1, 7.41, 7.72, 14.02, 14.33, 14.64]) {
    arrows(k, x, v, .29, t => top(t) + .012, amber);
  }
}

function sled(k) {
  const vs = [...steps(8.2, 9.1, 9), 9.1, ...steps(10.6, 11.2, 6), 11.2];
  band(k, vs, 0, 2.8, cradleH, coral);
  for (const s of [-1, 1]) {
    wall(k, vs, s * 1.4, slopeH, cradleH, '#ba422f');
    band(k, vs, s * 1.27, .075, v => cradleH(v) + .006, cream);
    k.box(.21, .16, 1.44, s * 1.28, 1.745, 9.85 - halfD, { color: navy });
    for (const v of [9.35, 9.85, 10.35]) {
      k.cyl(.063, .063, .08, s * 1.36, 1.74, v - halfD, { color: steel, seg: 6, rot: [0, 0, Math.PI / 2] });
    }
  }
  k.box(2.78, .49, .04, 0, 1.705, .18, { color: coral });
  k.box(2.74, .19, .06, 0, 1.65, .18, { color: navy });
  for (let i = -4; i <= 4; i++) {
    k.box(.14, .13, .025, i * .29, 1.65, .202, { color: amber, rot: [0, 0, -.45] });
  }
  for (const v of [9.62, 9.94, 10.26]) arrows(k, 0, v, 1.04, () => 1.86, cream);
  band(k, [11.13, 11.2], 0, 2.8, v => cradleH(v) + .007, steel);
}

// Cut strokes share the plate's ink ID to keep small counters open.
function stencil(k) {
  const glyphs = {
    S: '400003434606', L: '000646', I: '0040 2026 0646', P: '0600404303',
    W: '0006234640', A: '062046 1333', Y: '002340 2326', 0: '0006464000',
    1: '012026 0646', '/': '0640', U: '00064640', N: '06004640',
    C: '40000646', H: '0006 4046 0343',
  };
  const ink = k.box(4.14, .018, .62, 0, 2.61, 1.13 - halfD, { color: navy });
  let left = -1.93;
  for (const c of 'SLIPWAY 01 // LAUNCH') {
    if (c === ' ') { left += .12; continue; }
    for (const path of glyphs[c].split(' ')) {
      for (let i = 2; i < path.length; i += 2) {
        const x = left + path[i - 2] * .035, z = 1.13 - halfD + (path[i - 1] - 3) * .059;
        const dx = left + path[i] * .035 - x, dz = (path[i + 1] - path[i - 1]) * .059;
        const r = .019 / Math.hypot(dx, dz);
        const p = (t, s) => [x + dx * t - s * dz * r, 2.625, z + dz * t + s * dx * r];
        paint(k, [p(0, -1), p(0, 1), p(1, 1), p(1, -1)], '01/'.includes(c) ? amber : white, 0, ink);
      }
    }
    left += .207;
  }
}

function release(k) {
  const x = .45 - halfW, z = .6 - halfD;
  k.add(chamferBox(.74, .15, .94, .1), { at: [x, 2.68, z], color: navy });
  k.box(.38, .58, .47, x, 3, z, { color: coral });
  k.cyl(.16, .16, .55, x, 3.1, z, { color: navy, seg: 10, rot: [0, 0, Math.PI / 2] });
  k.box(.084, .79, .084, x + .24, 3.41, z + .24, { color: steel, rot: [.66, 0, 0] });
  k.cyl(.08, .08, .34, x + .24, 3.72, z + .48, { color: coral, seg: 8, rot: [0, 0, Math.PI / 2] });
  k.cyl(.065, .065, 1.15, x, 3.32, z - .27, { color: navy, seg: 8 });
  k.cyl(.17, .17, .08, x, 3.91, z - .27, { color: steel, seg: 10 });
  k.cyl(.11, .14, .05, x, 4.17, z - .27, { color: navy, seg: 10 });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(.11, .145, .22, 10),
    toon(amber, { emissive: amber, grime: 0, noCache: true }));
  lamp.position.set(x, 4.05, z - .27);
  lamp.userData.noBatch = lamp.userData.noOutline = lamp.userData.ownedMaterial = true;
  lamp.onBeforeRender = () => {
    lamp.material.emissiveIntensity = performance.now() % 1200 < 320 ? 2.8 : .14;
  };
  return lamp;
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Slipway Launch Ways';
  concrete(k);
  for (const path of grind) if (path.kind === 'rail') launchWay(k, path.pts[0][0] - halfW);
  sled(k);
  stencil(k);
  const lamp = release(k);
  group.add(k.mesh(typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined), lamp);
  return group;
}

export const SLIPWAY_WAYS = {
  slipwayWays: {
    name: 'Slipway Launch Ways', fw, fd, category: 'skate', static: true, ramp: true, color: amber,
    blurb: 'Twin downhill ship-launch rails with a mid-slope keel-cradle manual/kicker and a splash-apron distance kicker.',
    height, grind, build,
  },
};
