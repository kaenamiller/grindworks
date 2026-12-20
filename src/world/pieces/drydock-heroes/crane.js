import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, extrude, iBeam } from '../geometry.js';

const half = 3 * CELL;
const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const steel = '#c8d7e2', glass = '#364f69';

const railX = 5.2, copingX = 4, ledgeRun = 5.5, deckY = .85;
const apronInner = 3.68, apronOuter = copingX - .05, ledgeOuter = 4.57, apronRun = 5.94, rampRun = 1.84;
const truckZ = 3.34, truckHalf = 1.21, truckHalfWidth = .56;
const spreaderRun = 4, spreaderY = 2.65;

function apronHeight(z) {
  return deckY * THREE.MathUtils.clamp((apronRun - Math.abs(z)) / rampRun, 0, 1);
}

function height(u, v) {
  const x = Math.abs(u - half), z = Math.abs(v - half);
  if (x >= apronInner && x < apronOuter) return apronHeight(z);
  if (x >= apronOuter && x <= ledgeOuter && z <= ledgeRun) return deckY;
  const dx = Math.abs(x - railX), dz = Math.abs(z - truckZ);
  if (dx <= .47 && dz <= .49 && dx + dz <= .84) return 1.32;
  if (dx <= truckHalfWidth && dz <= truckHalf) return 1.06;
  if (z <= half && dx <= .065) return .006;
  if (z <= half && dx <= .16) return .003;
  return 0;
}

function lane(x, run, y, kind) {
  return { kind, pts: [[half + x, half - run, y], [half + x, half + run, y]] };
}

const grind = [
  lane(-copingX, ledgeRun, deckY, 'ledge'),
  lane(copingX, ledgeRun, deckY, 'ledge'),
  lane(0, spreaderRun, spreaderY, 'rail'),
];

function member(k, a, b, w, d, color) {
  const axis = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const g = new THREE.BoxGeometry(w, axis.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
  k.add(g, { at: a.map((n, i) => (n + b[i]) / 2), color });
}

function shell(k, x, y, z, w, h, d, color, cut = .12) {
  k.add(chamferBox(w, h, d, cut), { at: [x, y, z], color });
}

function axle(k, x, y, z, radius, length, color, seg = 12) {
  k.cyl(radius, radius, length, x, y, z, { color, rot: [0, 0, Math.PI / 2], seg });
}

function undercarriage(k, side) {
  const x = side * railX;
  // Inlaid steel ribbons sit a few millimeters proud of the paving.
  k.box(.32, .05, 12, x, -.022, 0, { color: shadow });
  k.box(.13, .03, 12, x, -.009, 0, { color: steel });
  for (const end of [-1, 1]) {
    const z = end * truckZ;
    for (const offset of [-.74, .74]) {
      axle(k, x, .39, z + offset, .39, .74, navy);
      for (const face of [-1, 1]) {
        axle(k, x + face * .39, .39, z + offset, .28, .065, slate);
        axle(k, x + face * .44, .39, z + offset, .135, .07, amber, 8);
      }
    }
    shell(k, x, .76, z, .98, .38, 2.21, shadow);
    k.box(2 * truckHalfWidth, .22, 2 * truckHalf, x, .95, z, { color: navy });
    for (const face of [-1, 1]) {
      k.box(.95, .29, .12, x, .81, z + face * 1.13, { color: amber, trim: 'hazard' });
    }
    shell(k, x, 1.19, z, .94, .26, .98, coral);
  }

  // The bright inboard lip stays level. The adjoining apron rises to meet it from either end.
  k.box(ledgeOuter - apronOuter, .77, 2 * ledgeRun, side * (ledgeOuter + apronOuter) / 2, .385, 0, { color: cream });
  k.box(ledgeOuter - apronOuter - .1, .08, 2 * ledgeRun, side * (ledgeOuter + apronOuter + .1) / 2, .81, 0, { color: shadow });
  k.box(.1, .08, 2 * ledgeRun, side * copingX, .81, 0, { color: steel });
  const profile = new THREE.Shape();
  profile.moveTo(-apronRun, 0);
  for (const z of [-apronRun + rampRun, apronRun - rampRun, apronRun]) profile.lineTo(z, apronHeight(z));
  profile.closePath();
  k.add(extrude(profile, apronOuter - apronInner), {
    at: [side * (apronInner + apronOuter) / 2, 0, 0], rot: [0, Math.PI / 2, 0], color: cream,
  });
}

function portal(k, side) {
  const x = side * railX;
  // Each raking leg is a tapered open-web column with a dark inner chord.
  for (const end of [-1, 1]) {
    const at = (t, inner) => [
      x - side * .32 * t,
      1.28 + 8.22 * t,
      end * (truckZ - 2.64 * t + (inner ? -1 : 1) * (.38 + .17 * t)),
    ];
    for (const inner of [false, true]) member(k, at(0, inner), at(1, inner), .42, .22, inner ? navy : amber);
    for (let i = 0; i < 6; i++) {
      member(k, at(i / 6, !!(i % 2)), at((i + 1) / 6, !(i % 2)), .21, .14, slate);
      member(k, at(i / 6, true), at(i / 6, false), .35, .13, shadow);
    }
    axle(k, x, 1.44, end * truckZ, .29, .85, navy);
    axle(k, x + side * .45, 1.44, end * truckZ, .17, .08, steel);
  }
  for (const end of [-1, 1]) {
    member(k, [x - side * .1, 3.65, end * 2.2], [x - side * .19, 6.46, -end * 1.28], .16, .16, shadow);
  }
  shell(k, side * 4.9, 9.44, 0, .96, .44, 2.85, amber);
}

function bridge(k) {
  for (const face of [-1, 1]) {
    const z = face * 1.02;
    k.add(iBeam(11.52, .32, .36, .075), { at: [0, 9.42, z], rot: [0, Math.PI / 2, 0], color: navy });
    k.box(11.52, .24, .38, 0, 10.47, z, { color: amber });
    for (let i = 0; i < 10; i++) {
      const x = -5.66 + i * 1.132;
      member(k, [x, i % 2 ? 10.4 : 9.48, z], [x + 1.132, i % 2 ? 9.48 : 10.4, z], .18, .21, amber);
    }
    for (const x of [-2.24, 2.24]) {
      k.box(.1, .52, .44, x, 10.18, face * 1.21, { color: shadow });
    }
    k.box(5.14, .54, .09, 0, 10.08, face * 1.43, { color: cream });
  }
  for (const x of [-5.35, -3.35, -1.2, 1.2, 3.35, 5.35]) {
    k.box(.25, .23, 2.3, x, 9.44, 0, { color: shadow });
  }
  for (const x of [-5.36, 5.36]) {
    shell(k, x, 10, 0, .78, 1.18, 2.46, amber);
    shell(k, x, 10.65, 0, .7, .12, 2.32, white);
    k.cyl(.105, .14, .16, x, 10.79, -.85, { color: coral, glow: 2, seg: 8 });
  }

  // Short inspection walk over the cab with a toe board and two-tier guard.
  k.box(3.48, .13, .62, -3.52, 9.45, -1.36, { color: slate, trim: 'tread' });
  k.box(3.48, .16, .06, -3.52, 9.56, -1.65, { color: shadow });
  for (const y of [9.91, 10.22]) k.box(3.48, .045, .045, -3.52, y, -1.65, { color: amber });
  for (const x of [-5.24, -4.39, -3.54, -2.69, -1.8]) {
    k.box(.055, .78, .055, x, 9.84, -1.65, { color: navy });
  }

  // A forward-hung cabin breaks the symmetry. Wraparound glazing sits between two white fascias.
  const cx = -3.36, cz = -1.03;
  k.box(.78, .69, .81, cx, 9.14, cz, { color: navy });
  shell(k, cx, 8.78, cz, 1.65, .2, 1.78, white, .23);
  shell(k, cx, 8.28, cz, 1.48, .81, 1.63, glass, .21);
  shell(k, cx, 7.8, cz, 1.53, .27, 1.69, white, .23);
  shell(k, cx, 7.59, cz, 1.17, .16, 1.3, shadow);
  for (const dx of [-.49, .36]) {
    k.box(.065, .79, .055, cx + dx, 8.28, cz - .813, { color: navy });
  }
  for (const s of [-1, 1]) {
    k.box(.04, .77, .06, cx + s * .74, 8.28, cz + .05, { color: slate });
    k.box(.04, .055, 1.15, cx + s * .74, 8.56, cz, { color: slate });
  }
  k.box(1.04, .05, .035, cx, 8.58, cz - .825, { color: cyan, glow: 1 });
  k.box(.88, .09, .04, cx, 7.82, cz - .85, { color: coral });
}

function hoist(k) {
  // Longitudinal trolley carries two outboard winches. Opposite-side lifting ears
  // leave the crown and both approaches free of cable intersections.
  shell(k, 0, 9.83, 0, 2.48, .46, 2.65, coral, .22);
  shell(k, 0, 10.16, 0, 1.78, .22, 2.08, white);
  k.box(1.34, .08, 1.58, 0, 10.3, 0, { color: shadow, trim: 'louver' });
  for (const s of [-1, 1]) {
    const x = s * .96, z = s * 2.56;
    k.add(iBeam(3.15, .31, .28, .07), { at: [x, 9.37, s * 1.51], color: shadow });
    member(k, [x, 9.97, s * 1.14], [x, 9.49, s * 2.92], .14, .16, amber);
    for (const dx of [-.34, .34]) {
      k.box(.12, .63, .55, x + dx, 9.12, z, { color: navy });
      axle(k, x + dx * .78, 8.94, z, .32, .07, coral);
    }
    axle(k, x, 8.94, z, .205, .52, shadow);
    for (const dx of [-.18, -.09, 0, .09, .18]) axle(k, x + dx, 8.94, z, .22, .045, steel);
    const cableZ = z + s * .202;
    member(k, [x, 8.94, cableZ], [x, 2.56, cableZ], .045, .045, navy);
    k.box(1.08, .16, .28, x / 2, 2.4, cableZ, { color: amber });
    axle(k, x, 2.47, cableZ, .15, .18, shadow);
    const tip = s * (spreaderRun - .17);
    shell(k, 0, 2.41, tip, .84, .29, .33, navy, .06);
    for (const face of [-1, 1]) {
      axle(k, face * .44, 2.41, tip, .109, .08, cyan);
      k.box(.024, .095, .13, face * .488, 2.41, tip, { color: cyan, glow: 3 });
    }
  }
  k.add(iBeam(2 * spreaderRun, .32, .4, .07), { at: [0, 2.45, 0], color: amber });
  k.box(.18, .04, 2 * spreaderRun, 0, spreaderY - .02, 0, { color: steel });
}

let lettering;
function stencil() {
  if (lettering) return lettering;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = cream; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = coral;
  for (const x of [12, 41, 70]) {
    ctx.beginPath(); ctx.moveTo(x, 80); ctx.lineTo(x + 15, 80);
    ctx.lineTo(x + 41, 16); ctx.lineTo(x + 26, 16); ctx.fill();
  }
  ctx.fillStyle = navy; ctx.font = 'bold 74px monospace'; ctx.textBaseline = 'middle';
  ctx.fillText('CRANE-04 // HEAVY LIFT', 126, 51, 882);
  // A narrow knockout gives the block lettering its painted stencil bridges.
  ctx.fillStyle = cream; ctx.fillRect(124, 48, 890, 3);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  lettering = toon(0xffffff, { map, grime: 0, wear: 0 });
  return lettering;
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Gantry Crane Track';
  for (const side of [-1, 1]) {
    undercarriage(k, side);
    portal(k, side);
  }
  bridge(k);
  hoist(k);
  group.add(k.mesh());
  for (const face of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(5.05, .49), stencil());
    plate.position.set(0, 10.08, face * 1.478);
    plate.rotation.y = face < 0 ? Math.PI : 0;
    plate.userData.noOutline = true;
    group.add(plate);
  }
  return group;
}

export const GANTRY_CRANE = {
  gantryCrane: {
    name: 'Gantry Crane Track', fw: 6, fd: 6, category: 'prop', static: true, color: amber,
    blurb: 'Ride the bogie coping or catch the suspended heavy-lift beam above the center lane.',
    height, grind, build,
  },
};
