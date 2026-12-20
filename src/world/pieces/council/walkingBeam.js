import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox } from '../geometry.js';

// The Walking Beam: a 13.6 m sluice-gate balance beam seesawing on a tide clock.
// Local frame: x = u - 7, z = v - 3. The beam pivots about its own deck surface
// at (0, PIVOT_Y, 0), so the riding plane always passes through the axle line.
const fw = 7, fd = 3, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const cream = '#efe2c8', navy = '#252d40', ink = '#1a1e28', slate = '#7488ad', steel = '#dce7f2';
const coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', bronze = '#ad5826';
const smooth = t => t * t * (3 - 2 * t);

const SEESAW = {
  uCenter: 7.0, halfLen: 6.8, v0: 1.4, v1: 4.6,
  pivotY: 1.65, maxAngle: 0.22, omega: 0.85,
  launchBoost: 4.5, label: "BOTTOM'S UP!",
};
const { halfLen: HALF, pivotY: PIVOT_Y } = SEESAW;
const DECK = 1.6, FLANK = 1.75, LIP = 6.2, LIP_DROP = .12;

const angleAt = (t = 0) => SEESAW.maxAngle * Math.sin(t * SEESAW.omega);

// Beam section in its own frame: flat deck with a short nose lip at each end,
// fish-belly girder below (deep at the axle, thin at the touchdown noses).
function deckTop(x) {
  const a = Math.abs(x);
  return a <= LIP ? 0 : -LIP_DROP * smooth(Math.min(1, (a - LIP) / (HALF - LIP)));
}
const belly = x => -(.13 + .6 * (1 - (x / HALF) ** 2));

// Static ground features that share the footprint with the beam.
const PLINTH = { u0: 5, u1: 9, top: .73, bands: [[.42, 1.2], [4.8, 5.58]] };
const PAD_TOP = .02;
function groundH(u, v) {
  if (u >= PLINTH.u0 && u <= PLINTH.u1) {
    for (const [a, b] of PLINTH.bands) if (v >= a && v <= b) return PLINTH.top;
  }
  if ((u <= 1.2 || u >= 12.8) && v >= 3 - 2 && v <= 3 + 2) return PAD_TOP;
  return 0;
}

/** Deck surface height of the tilted beam at world-local x, or null off the beam. */
function beamTop(x, theta) {
  const c = Math.cos(theta), s = Math.sin(theta);
  let xl = x / c;
  // One fixed-point step folds the lip drop back into the rotation (sub-mm error).
  xl = (x + deckTop(xl) * s) / c;
  if (Math.abs(xl) > HALF) return null;
  return PIVOT_Y + xl * s + deckTop(xl) * c;
}

function heightAtTime(u, v, t = 0) {
  const g = groundH(u, v);
  if (v < SEESAW.v0 || v > SEESAW.v1) return g;
  const y = beamTop(u - SEESAW.uCenter, angleAt(t));
  return y == null ? g : Math.max(g, y);
}

/** Vertical velocity (m/s) of the beam surface under (u, v) at time t; 0 off the beam. */
function dyAtTime(u, v, t = 0) {
  if (v < SEESAW.v0 || v > SEESAW.v1) return 0;
  const x = u - SEESAW.uCenter, e = 1e-3;
  if (beamTop(x, angleAt(t)) == null) return 0;
  const clampTop = th => beamTop(x, th) ?? beamTop(Math.sign(x) * HALF * Math.cos(th) * .999, th);
  return (clampTop(angleAt(t + e)) - clampTop(angleAt(t - e))) / (2 * e);
}

const height = (u, v) => heightAtTime(u, v, 0);

/**
 * Live position of a point riding on the beam (a `dynamicSeesaw` grind node authored at rest, t = 0).
 * Mirrors build(): the arm pivots at (uCenter, PIVOT_Y) and `beamGroup.rotation.z = angleAt(t)`, so a
 * beam-frame point (x, yl) lands at (x cos a - yl sin a, x sin a + yl cos a). Returns piece-local
 * { u, y } plus their time derivatives { du, dy } (m/s); v is unchanged (rotation is about local z).
 */
function railPointAtTime(u, y, t = 0) {
  const x = u - SEESAW.uCenter, yl = y - PIVOT_Y, a = angleAt(t);
  const c = Math.cos(a), s = Math.sin(a);
  const da = SEESAW.maxAngle * SEESAW.omega * Math.cos(t * SEESAW.omega);
  return {
    u: SEESAW.uCenter + x * c - yl * s, y: PIVOT_Y + x * s + yl * c,
    du: (-x * s - yl * c) * da, dy: (x * c - yl * s) * da,
  };
}

const grind = [
  { kind: 'ledge', pts: [[5, .5, .75], [9, .5, .75]] },
  { kind: 'ledge', pts: [[5, 5.5, .75], [9, 5.5, .75]] },
  { kind: 'rail', dynamicSeesaw: true, pts: [[.5, 1.5, 1.75], [13.5, 1.5, 1.75]] },
  { kind: 'rail', dynamicSeesaw: true, pts: [[.5, 4.5, 1.75], [13.5, 4.5, 1.75]] },
];

// ---------------------------------------------------------------- helpers
function tris(k, verts, color, glow = 0, inkId) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return k.add(geo, { color, glow, ink: inkId });
}
const quad = (out, a, b, c, d) => out.push(...a, ...b, ...c, ...a, ...c, ...d);

// Beam stations: coarse along the flat run, dense across the lips.
const xs = (() => {
  const out = [];
  for (let i = 0; i <= 6; i++) out.push(-HALF + (HALF - LIP) * i / 6);
  for (let i = 1; i < 16; i++) out.push(-LIP + 2 * LIP * i / 16);
  for (let i = 0; i <= 6; i++) out.push(LIP + (HALF - LIP) * i / 6);
  return out;
})();

/** Sweep along x: section(x) -> [[y0, z0], [y1, z1]]; outward normal = x × (p1 - p0). */
function sweepX(k, list, section, color, glow = 0, inkId) {
  const v = [];
  for (let i = 1; i < list.length; i++) {
    const x0 = list[i - 1], x1 = list[i];
    const [[a0, b0], [a1, b1]] = section(x0), [[c0, d0], [c1, d1]] = section(x1);
    quad(v, [x0, a0, b0], [x1, c0, d0], [x1, c1, d1], [x0, a1, b1]);
  }
  return tris(k, v, color, glow, inkId);
}
const range = (a, b) => [a, ...xs.filter(x => x > a + 1e-6 && x < b - 1e-6), b];

// ---------------------------------------------------------------- moving beam
function beamDeck(k) {
  // Riding surface, flank caps, flank webs and the fish-belly soffit.
  sweepX(k, xs, x => [[deckTop(x), DECK], [deckTop(x), -DECK]], cream);
  for (const s of [-1, 1]) {
    const inner = s * DECK, outer = s * FLANK;
    sweepX(k, xs, x => s > 0 ? [[deckTop(x), outer], [deckTop(x), inner]] : [[deckTop(x), inner], [deckTop(x), outer]], navy);
    sweepX(k, xs, x => s > 0 ? [[belly(x), outer], [deckTop(x), outer]] : [[deckTop(x), outer], [belly(x), outer]], navy);
  }
  sweepX(k, xs, x => [[belly(x), -FLANK], [belly(x), FLANK]], slate);
  // Nose plates close each end.
  for (const s of [-1, 1]) {
    const x = s * HALF, yt = deckTop(x), yb = belly(x), v = [];
    const q = [[x, yb, -FLANK], [x, yb, FLANK], [x, yt, FLANK], [x, yt, -FLANK]];
    quad(v, ...(s > 0 ? q.reverse() : q));
    tris(k, v, amber);
  }

  // Painted deck: amber edge lines, cyan tide-scale ticks, axle level bar.
  const paint = (x0, x1, z0, z1, color, glow = 0, lift = .004) =>
    sweepX(k, range(x0, x1), x => [[deckTop(x) + lift, z1], [deckTop(x) + lift, z0]], color, glow);
  for (const s of [-1, 1]) paint(-LIP + .1, LIP - .1, s * 1.26 - .03, s * 1.26 + .03, amber);
  paint(-.05, .05, -1.2, 1.2, cyan, 1.5, .006);
  for (let i = 1; i <= 5; i++) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * i, w = i % 5 ? .22 : .44;
      paint(x - .025, x + .025, sz * 1.2 - (sz > 0 ? w : 0), sz * 1.2 + (sz < 0 ? w : 0), cyan, 1.2, .006);
    }
  }
  // Hazard chevrons on both touchdown noses' flat approach.
  for (const s of [-1, 1]) {
    paint(s > 0 ? LIP - .62 : -LIP + .02, s > 0 ? LIP - .02 : -LIP + .62, -1.15, 1.15, ink, 0, .005);
    const v = [];
    for (let i = -3; i <= 3; i++) {
      const z = i * .32, x = s * (LIP - .32), lift = .009;
      const p = (dx, dz) => [x + s * dx, lift, z + dz];
      const a = p(-.2, -.11), b = p(-.2, .05), c = p(.18, -.03), d = p(.18, .13);
      // Chevron arms: two parallelograms meeting at the tip.
      quad(v, ...(s > 0 ? [a, b, d, c] : [c, d, b, a]));
    }
    tris(k, v, amber);
  }
}

function beamRails(k) {
  const rot = [0, 0, Math.PI / 2];
  for (const s of [-1, 1]) {
    const z = s * 1.5;
    k.cyl(.042, .042, 13, 0, .1, z, { color: steel, rot, seg: 8 });
    for (let i = 0; i <= 10; i++) {
      const x = -6.5 + i * 1.3, y = deckTop(x);
      const h = .1 - y - .03;
      k.box(.07, h, .07, x, y + h / 2, z, { color: navy });
    }
    for (const x of [-6.5, 6.5]) k.cyl(.055, .055, .06, x + Math.sign(x) * .03, .1, z, { color: coral, rot, seg: 8 });
  }
}

function beamHardware(k) {
  const zRot = [Math.PI / 2, 0, 0];
  for (const s of [-1, 1]) {
    // Trunnion boss: rotates around the static bronze axle on the same axis.
    k.cyl(.33, .33, .07, 0, 0, s * (FLANK + .035), { color: bronze, rot: zRot, seg: 18 });
    k.cyl(.2, .2, .01, 0, 0, s * (FLANK + .076), { color: amber, rot: zRot, seg: 18, glow: .5 });
    // Damper strikers: kiss the static pistons at the low extreme.
    for (const sx of [-1, 1]) {
      k.box(.36, .22, .7, sx * 3.6, -.17, s * 2.1, { color: navy });
      k.box(.3, .05, .5, sx * 3.6, -.285, s * 2.2, { color: coral });
    }
    // Coral counterweight end-bumpers on both flanks.
    for (const sx of [-1, 1]) {
      k.add(chamferBox(.8, .2, .2, .05), { at: [sx * 5.9, -.12, s * 1.85], color: coral });
      k.box(.8, .04, .21, sx * 5.9, -.12, s * 1.85, { color: ink });
    }
    // Rib stiffeners along the flank web.
    for (const x of [-s * 1.1, -s * 2.4, -s * 4.8]) {
      const h = -belly(x);
      k.box(.08, h - .04, .04, x, -h / 2 - .02, s * (FLANK + .02), { color: slate });
    }
  }
}

// WALKING BEAM // SLUICE 02, cut strokes over a navy flank plate.
const GLYPHS = {
  W: [[[0, 0], [0, 6], [2, 3], [4, 6], [4, 0]]], A: [[[0, 6], [2, 0], [4, 6]], [[1, 3], [3, 3]]],
  L: [[[0, 0], [0, 6], [4, 6]]], K: [[[0, 0], [0, 6]], [[4, 0], [0, 3], [4, 6]]],
  I: [[[0, 0], [4, 0]], [[2, 0], [2, 6]], [[0, 6], [4, 6]]], N: [[[0, 6], [0, 0], [4, 6], [4, 0]]],
  G: [[[4, 0], [0, 0], [0, 6], [4, 6], [4, 3], [2, 3]]],
  B: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[0, 0], [3, 0], [4, 1], [4, 2], [3, 3]]],
  E: [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]], M: [[[0, 6], [0, 0], [2, 3], [4, 0], [4, 6]]],
  '/': [[[0, 6], [4, 0]]], S: [[[4, 0], [0, 0], [0, 3], [4, 3], [4, 6], [0, 6]]],
  U: [[[0, 0], [0, 6], [4, 6], [4, 0]]], C: [[[4, 0], [0, 0], [0, 6], [4, 6]]],
  0: [[[0, 0], [0, 6], [4, 6], [4, 0], [0, 0]]], 2: [[[0, 0], [4, 0], [4, 3], [0, 3], [0, 6], [4, 6]]],
};
function stencil(k) {
  const text = 'WALKING BEAM // SLUICE 02', sx = .022, sy = .03, adv = .125, gap = .08, r = .011;
  const width = [...text].reduce((w, c) => w + (c === ' ' ? gap : adv), 0);
  const x0 = .44, top = -.1;
  for (const s of [-1, 1]) {
    // Plate sits proud of the flank web; letters sit proud of the plate.
    const plate = k.box(width + .12, .26, .024, s * (x0 + width / 2 - .02), top - .09, s * (FLANK + .012), { color: navy });
    const face = s * (FLANK + .026), white = [], gold = [];
    // Each flank reads left-to-right for a viewer standing on that side.
    let left = x0;
    for (const c of text) {
      if (c === ' ') { left += gap; continue; }
      const out = '02/'.includes(c) ? gold : white;
      for (const path of GLYPHS[c]) {
        for (let i = 1; i < path.length; i++) {
          const [c0, r0] = path[i - 1], [c1, r1] = path[i];
          const ax = left + c0 * sx, ay = top - r0 * sy, dx = (c1 - c0) * sx, dy = -(r1 - r0) * sy;
          const n = r / Math.hypot(dx, dy);
          const p = (t, w) => [s * (ax + dx * t - w * dy * n), ay + dy * t + w * dx * n, face];
          const q = [p(0, -1), p(1, -1), p(1, 1), p(0, 1)];
          // Mirroring x on the -z flank also flips the winding, so both faces point outward.
          quad(out, ...q);
        }
      }
      left += adv;
    }
    tris(k, white, cream, 0, plate);
    tris(k, gold, amber, 0, plate);
  }
}

// ---------------------------------------------------------------- static base
function base(k) {
  // Ground footing under the fulcrum and both touchdown pads.
  k.add(chamferBox(5.4, .1, 5.8, .3), { at: [0, .05, 0], color: slate });
  for (const s of [-1, 1]) {
    const x = s * (halfW - .6);
    k.box(1.2, PAD_TOP, 4, x, PAD_TOP / 2, 0, { color: ink });
    const v = [];
    for (let i = -5; i <= 5; i++) {
      const z = i * .36, y = PAD_TOP + .004;
      const p = (dx, dz) => [x + s * dx, y, z + dz];
      const q = [p(-.4, -.13), p(-.4, .05), p(.3, -.04), p(.3, .14)];
      quad(v, ...(s > 0 ? [q[0], q[1], q[3], q[2]] : [q[2], q[3], q[1], q[0]]));
    }
    tris(k, v, amber);
    k.box(1.2, .012, .08, x, PAD_TOP + .006, -1.96, { color: amber });
    k.box(1.2, .012, .08, x, PAD_TOP + .006, 1.96, { color: amber });
  }

  for (const s of [-1, 1]) {
    // Side plinths + steel coping (the low stationary ledges at v = 0.5 / 5.5).
    const [a, b] = s < 0 ? PLINTH.bands[0] : PLINTH.bands[1];
    const z0 = a - halfD, z1 = b - halfD, zc = (z0 + z1) / 2;
    k.box(4, PLINTH.top, z1 - z0, 0, PLINTH.top / 2, zc, { color: cream });
    const edge = s * 2.5; // v = 0.5 / 5.5
    k.box(4.02, .05, .17, 0, .725, edge + s * .005, { color: steel });
    k.box(4.02, .12, .17, 0, .62, edge + s * .005, { color: navy });
    for (let i = 0; i < 9; i++) {
      k.box(.18, .1, .012, -1.8 + i * .45, .4, s * (Math.abs(edge) + .088), { color: i % 2 ? amber : ink, rot: [0, 0, .5] });
    }

    // A-frame pier on the plinth's inner half, holding the axle bearing.
    const zp = s * 2.03, legZ = .34;
    for (const sx of [-1, 1]) {
      const x0 = sx * 1.35, y0 = PLINTH.top, x1 = sx * .22, y1 = 1.5;
      const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
      k.box(len + .1, .26, legZ, (x0 + x1) / 2, (y0 + y1) / 2, zp, { color: navy, rot: [0, 0, ang] });
      k.box(.5, .08, legZ + .06, x0, y0 + .045, zp, { color: slate });
    }
    k.box(1.7, .14, legZ - .04, 0, .98, zp, { color: navy });
    k.box(.84, .26, legZ + .04, 0, 1.36, zp, { color: slate });
    // Pillow block + bronze axle on the pivot line.
    k.cyl(.38, .38, .34, 0, PIVOT_Y, s * 2.03, { color: navy, rot: [Math.PI / 2, 0, 0], seg: 18 });
    k.cyl(.21, .21, .66, 0, PIVOT_Y, s * 2.13, { color: bronze, rot: [Math.PI / 2, 0, 0], seg: 16 });
    k.cyl(.27, .27, .06, 0, PIVOT_Y, s * 2.46, { color: amber, rot: [Math.PI / 2, 0, 0], seg: 16, glow: .6 });
    for (let i = 0; i < 6; i++) {
      const a2 = i * Math.PI / 3;
      k.cyl(.035, .035, .05, .3 * Math.cos(a2), PIVOT_Y + .3 * Math.sin(a2), s * 2.215, { color: steel, rot: [Math.PI / 2, 0, 0], seg: 6 });
    }

    // Tide-gauge board on the outer face: glowing cyan level bars.
    const face = s * (2.03 + legZ / 2);
    k.box(.5, .56, .03, 0, 1.0, face + s * .015, { color: ink });
    for (let i = 0; i < 6; i++) {
      const w = i % 3 ? .18 : .34;
      k.box(w, .045, .016, -.17 + w / 2, .8 + i * .085, face + s * .036, { color: cyan, glow: 1.6 });
    }
    // Hydraulic damper pistons beneath the beam strikers, both ends.
    for (const sx of [-1, 1]) {
      const x = sx * 3.6, z = s * 2.25;
      k.box(.66, .08, .66, x, .04, z, { color: navy });
      k.cyl(.26, .26, .28, x, .22, z, { color: slate, seg: 16 });
      k.cyl(.28, .28, .05, x, .37, z, { color: amber, seg: 16 });
      k.cyl(.09, .09, .1, x, .44, z, { color: steel, seg: 10 });
      k.cyl(.2, .2, .03, x, .505, z, { color: coral, seg: 14 });
      k.cyl(.035, .035, 1.6, x - sx * .8, .16, z, { color: ink, rot: [0, 0, Math.PI / 2], seg: 6 });
    }
  }
}

function build() {
  const group = new THREE.Group();
  group.name = 'The Walking Beam';
  const mat = () => typeof document === 'undefined' ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined;

  const k = new Kit();
  base(k);
  group.add(k.mesh(mat()));

  const beamGroup = new THREE.Group();
  beamGroup.name = 'walkingBeamArm';
  beamGroup.position.set(0, PIVOT_Y, 0);
  beamGroup.userData.machineMotion = true;
  const b = new Kit();
  beamDeck(b);
  beamRails(b);
  beamHardware(b);
  stencil(b);
  beamGroup.add(b.mesh(mat()));
  group.add(beamGroup);
  group.userData.walkingBeamArm = beamGroup;
  return group;
}

function animate(mesh, t = 0) {
  const arm = mesh?.userData?.walkingBeamArm ?? mesh?.getObjectByName?.('walkingBeamArm');
  if (!arm) return 0;
  if (mesh.userData) mesh.userData.walkingBeamArm = arm;
  const a = angleAt(t);
  arm.rotation.z = a;
  return a;
}

export const WALKING_BEAM = {
  walkingBeam: {
    name: 'The Walking Beam', fw, fd, category: 'skate', static: true, ramp: true, color: amber,
    blurb: 'Tide-powered 13.6 m sluice-gate balance beam seesawing on a bronze A-frame fulcrum — ride the low nose up for BOTTOM\'S UP!',
    seesaw: SEESAW,
    angleAtTime: angleAt,
    heightAtTime, dyAtTime, railPointAtTime, animate,
    height, grind, build,
  },
};
