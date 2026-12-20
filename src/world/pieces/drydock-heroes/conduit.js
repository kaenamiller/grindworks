import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, iBeam, lathe } from '../geometry.js';

const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const steel = '#c8d7e2';
const plinthY = .85, railY = 3.1, postTop = 4.78;
const grind = [
  { kind: 'rail', pts: [[1.4, 2, railY], [10.6, 2, railY]] },
  ...[1.45, 10.55].map(u => ({ kind: 'ledge', pts: [[u, .2, plinthY], [u, 3.8, plinthY]] })),
];

function height(u, v) {
  if (u < 0 || u > 12 || v < 0 || v > 4 || (u >= 1.4 && u <= 10.6)) return 0;
  const dx = Math.abs(Math.min(u, 12 - u) - .7), z = Math.abs(v - 2);
  if (dx + z > .7 + 2 - .2) return 0;
  const dz = Math.abs(z - 1.18);
  if (dx <= .38 && dz <= .43 && dx + dz <= .38 + .43 - .1) return postTop;
  return plinthY;
}

function strut(k, a, b, width, depth, color) {
  const delta = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const geo = new THREE.BoxGeometry(width, delta.length(), depth);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
  k.add(geo, { color, at: a.map((n, i) => (n + b[i]) / 2) });
}

function shell(k, x, y, z, w, h, d, cut, color) {
  k.add(chamferBox(w, h, d, cut), { at: [x, y, z], color });
}

function pipe(k, x, y, z, radius, length, color, seg = 12) {
  k.cyl(radius, radius, length, x, y, z, { color, seg, rot: [0, 0, Math.PI / 2] });
}

function pier(k, side) {
  const x = side * 5.3;
  shell(k, x, .425, 0, 1.4, .85, 4, .2, cream);
  // Flush angle iron projects 50 mm past the concrete on the lane side.
  k.box(.05, .09, 3.6, side * 4.575, plinthY - .045, 0, { color: steel });
  for (const face of [-1, 1]) {
    const z = face * 1.18;
    shell(k, x, (postTop + 2.17) / 2, z, .76, postTop - 2.17, .86, .1, navy);
    shell(k, x, 1.51, z, .76, 1.32, .86, .1, cream);
    // Projecting face plates leave a dark reveal along both edges of the post.
    k.box(.49, 2.31, .05, x, 3.45, face * 1.63, { color: white });
    k.box(.34, .46, .055, x, 2.59, face * 1.66, { color: shadow, trim: 'louver', scale: .5 });
    k.box(.16, .08, .04, x, 2.95, face * 1.665, { color: cyan, glow: 2 });
    strut(k, [x, 3.28, z], [side * 3.76, 4.83, z], .25, .32, shadow);
    pipe(k, x, 3.36, z, .18, .83, slate, 8);
    k.box(.62, .009, .12, x, .85, face * 1.86, { color: amber, trim: 'hazard' });
  }
  shell(k, x, 4.89, 0, 1.04, .32, 3.22, .18, slate);
  shell(k, x, 5.54, 0, .85, 1.08, 2.98, .17, navy);
  shell(k, x, 6.13, 0, 1.04, .14, 3.17, .18, white);
  for (const z of [-.98, 0, .98]) {
    k.box(.04, .62, .64, side * 5.735, 5.58, z, { color: shadow, trim: 'louver' });
  }
}

function bridge(k) {
  for (const face of [-1, 1]) {
    const z = face * 1.18;
    // Rising lower chord gives the rack a shallow camber over the lane.
    const y = x => 4.62 + .28 * (1 - Math.abs(x) / 5.25);
    for (const side of [-1, 1]) {
      strut(k, [side * 5.25, y(5.25), z], [0, y(0), z], .18, .22, navy);
    }
    k.box(10.5, .12, .21, 0, 5.21, z, { color: slate });
    for (let i = 0; i < 10; i++) {
      const x = -5.25 + i * 1.05, end = x + 1.05;
      strut(k, [x, i % 2 ? 5.21 : y(x), z], [end, i % 2 ? y(end) : 5.21, z], .095, .11, slate);
    }
    k.box(4.78, .44, .12, 0, 4.96, face * 1.31, { color: navy });
  }
  for (const x of [-4.6, -2.65, 0, 2.65, 4.6]) {
    k.box(.14, .18, 2.64, x, 5.2, 0, { color: shadow });
    for (const [z, h] of [[.86, .16], [-.86, .28], [0, .46]]) {
      k.box(.2, h, .27, x, 5.28 + h / 2, z, { color: slate });
    }
  }
  // End slings attach to the beam web below the grind surface.
  for (const s of [-1, 1]) {
    for (const face of [-1, 1]) {
      strut(k, [s * 4.72, 5.14, face * .8], [s * 4.68, 2.96, face * .1], .095, .1, navy);
    }
    k.box(.3, .16, .32, s * 4.65, 2.97, 0, { color: amber });
  }
  k.add(iBeam(9.2, .22, .18, .045), { at: [0, railY - .14, 0], rot: [0, Math.PI / 2, 0], color: amber });
  k.box(9.2, .03, .19, 0, railY - .015, 0, { color: steel });
}

function utilities(k) {
  // Central insulated main with two corrugated expansion joints between spool sections.
  for (const [a, b] of [[-5.12, -3.48], [-2.82, 2.82], [3.48, 5.12]]) {
    pipe(k, (a + b) / 2, 5.8, 0, .39, b - a, white, 20);
  }
  for (const x of [-3.15, 3.15]) {
    const profile = [[.35, -.33]];
    for (let i = 0; i < 5; i++) profile.push([.418, -.30 + i * .13], [.35, -.235 + i * .13]);
    profile.push([.35, .33]);
    k.add(lathe(profile, 16), { at: [x, 5.8, 0], rot: [0, 0, Math.PI / 2], color: slate });
    for (const dx of [-.35, .35]) pipe(k, x + dx, 5.8, 0, .46, .1, steel, 16);
  }
  pipe(k, 0, 5.61, .86, .225, 10.2, coral, 16);
  for (const x of [-4.55, -3.6, -2.65, -.94, 0, .94, 2.65, 3.6, 4.55]) {
    pipe(k, x, 5.61, .86, .255, .105, coral);
  }
  for (const x of [-1.85, 1.85]) {
    pipe(k, x, 5.61, .86, .29, .48, shadow);
    for (const dx of [-.26, .26]) pipe(k, x + dx, 5.61, .86, .33, .08, coral);
    k.cyl(.09, .12, .48, x, 5.82, .86, { color: steel, seg: 8 });
    k.add(new THREE.TorusGeometry(.245, .039, 6, 14), { at: [x, 6.06, .86], rot: [Math.PI / 2, 0, 0], color: amber });
    for (let i = 0; i < 3; i++) {
      k.box(.47, .045, .042, x, 6.06, .86, { color: amber, rot: [0, i * Math.PI / 3, 0] });
    }
  }

  const busZ = -.86, busY = 5.67;
  k.cyl(.126, .126, 10.2, 0, busY, busZ, { color: cyan, glow: 2, seg: 12, rot: [0, 0, Math.PI / 2] });
  for (const dz of [-.21, .21]) {
    for (const dy of [-.19, .19]) k.box(10.2, .055, .055, 0, busY + dy, busZ + dz, { color: steel });
    for (let i = 0; i < 14; i++) {
      const x = -4.97 + i * .71, dy = i % 2 ? .19 : -.19;
      strut(k, [x, busY + dy, busZ + dz], [x + .71, busY - dy, busZ + dz], .046, .046, slate);
    }
  }
  for (const x of [-4.6, -2.65, 0, 2.65, 4.6]) pipe(k, x, busY, busZ, .23, .14, navy, 8);
}

let signMaterial;
function stencil() {
  if (signMaterial) return signMaterial;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 80;
  const ctx = c.getContext('2d');
  ctx.fillStyle = cream; ctx.fillRect(0, 0, 1024, 80);
  ctx.fillStyle = coral;
  for (const x of [10, 31, 52]) {
    ctx.beginPath(); ctx.moveTo(x, 70); ctx.lineTo(x + 15, 70);
    ctx.lineTo(x + 39, 10); ctx.lineTo(x + 24, 10); ctx.fill();
  }
  ctx.fillStyle = navy; ctx.font = 'bold 54px monospace'; ctx.textBaseline = 'middle';
  ctx.fillText('CONDUIT-09 // COOLANT + PLASMA', 102, 42, 904);
  ctx.fillStyle = cream; ctx.fillRect(102, 38, 904, 2);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  signMaterial = toon(0xffffff, { map, grime: 0, wear: 0 });
  return signMaterial;
}

function build() {
  const group = new THREE.Group(), k = new Kit();
  group.name = 'Conduit Gantry Arch';
  for (const side of [-1, 1]) pier(k, side);
  bridge(k);
  utilities(k);
  group.add(k.mesh());
  const faces = [-1, 1].map(s => new THREE.PlaneGeometry(4.66, .36)
    .rotateY(s < 0 ? Math.PI : 0).translate(0, 4.96, s * 1.372));
  const signs = new THREE.Mesh(mergeGeometries(faces), stencil());
  faces.forEach(g => g.dispose());
  signs.userData.noOutline = true;
  group.add(signs);
  return group;
}

export const CONDUIT_GANTRY = {
  conduitGantry: {
    name: 'Conduit Gantry Arch', fw: 6, fd: 2, category: 'prop', static: true, color: cyan,
    blurb: 'Grind the suspended maintenance beam or skim the pier ledges beneath three live utility lines.',
    height, grind, build,
  },
};
