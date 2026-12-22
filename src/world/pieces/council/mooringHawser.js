import * as THREE from 'three';
import { CELL, RAIL_Y } from '../../../config.js';
import { toon } from '../../../render/toon.js';
import { Kit, chamferBox, kitGlowMaterial } from '../geometry.js';

const fw = 1, fd = 8, halfW = fw * CELL / 2, halfD = fd * CELL / 2;
const deck = 2.6, span = fd * CELL, lane = halfW;
const navy = '#252d40', charcoal = '#1c2130', slate = '#7488ad', steel = '#dce7f2', sheen = '#a9bcd1';
const white = '#f2f1ec', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0', hazard = '#f5c518';
const R = .07;  // hawser radius

// True catenary y = c + a·cosh((v − v0) / a) through both anchors. A large `a`
// keeps the sag shallow (~0.4 m) so the climb never dips below the entry.
const A = 80;
const v0 = (() => {
  let lo = -200, hi = span;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const rise = A * (Math.cosh((span - mid) / A) - Math.cosh(-mid / A));
    if (rise > deck - RAIL_Y) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
})();
const C = RAIL_Y - A * Math.cosh(-v0 / A);
const sagAt = v => v <= 0 ? RAIL_Y : v >= span ? deck : C + A * Math.cosh((v - v0) / A);
const slopeAt = v => Math.sinh((v - v0) / A);

const hawser = Array.from({ length: 17 }, (_, i) => [lane, i, sagAt(i)]);
const grind = [{
  pts: hawser, kind: 'rail',
  hawserBoost: { dir: 1, speed: 14.5, accel: 18, label: 'HAWSER PULL!' },
}];

// Only the winch base and the stanchion footings block; the 13 m span is open.
const solids = [
  { u0: .22, u1: 1.78, v0: .08, v1: 1.18, top: .56 },
  { u0: .26, u1: .4, v0: .1, v1: 1.16, top: .92 },
  { u0: 1.6, u1: 1.74, v0: .1, v1: 1.16, top: .92 },
  { u0: 1.8, u1: 1.98, v0: .5, v1: .95, top: .5 },
  { u0: .05, u1: .35, v0: 14.8, v1: 16, top: 3.6 },
  { u0: 1.65, u1: 1.95, v0: 14.8, v1: 16, top: 3.6 },
];

const Z = v => v - halfD;

// Braided steel: ten flat strands laid with a slow twist, lit tones on the
// upper faces like the baked highlight on skate.js rails.
function cable(k) {
  const radial = 10, rings = [];
  for (let i = 0; i <= 48; i++) {
    const v = span * i / 48, y = sagAt(v), s = slopeAt(v), n = Math.hypot(1, s);
    // Ring basis: x across, (−s, 1)/n is the normal in the y/z plane.
    rings.push(Array.from({ length: radial }, (_, j) => {
      const a = 2 * Math.PI * (j + i * .5) / radial;
      const cx = Math.cos(a) * R, cy = Math.sin(a) * R;
      return [cx, y + cy / n, Z(v) - cy * s / n];
    }));
  }
  const strands = new Map();
  for (let i = 1; i < rings.length; i++) {
    const p = rings[i - 1], q = rings[i];
    for (let j = 0; j < radial; j++) {
      const nj = (j + 1) % radial;
      const up = Math.sin(2 * Math.PI * (j + .5 + i * .5) / radial);
      const color = up > .55 ? white : up > -.2 ? (j % 2 ? steel : sheen) : slate;
      if (!strands.has(color)) strands.set(color, []);
      strands.get(color).push(...p[j], ...p[nj], ...q[nj], ...p[j], ...q[nj], ...q[j]);
    }
  }
  for (const [color, verts] of strands) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    k.add(geo, { color });
  }
}

// Diagonal yellow bars on a charcoal backer: the stripe faces stand 3.5 cm off
// the cheek and 1.5 cm off the backer, so nothing is coplanar.
function hazardBand(k, x, y, z, length, height, side) {
  k.box(.02, height, length, x + side * .01, y, z, { color: charcoal });
  for (let i = 0; i < 4; i++) {
    k.box(.02, height * .9, .07, x + side * .025, y, z + (i - 1.5) * length / 4,
      { color: hazard, rot: [.6, 0, 0] });
  }
}

function winch(k) {
  const z = Z(.64);
  k.add(chamferBox(1.62, .08, 1.18, .12), { at: [0, .04, z], color: navy });
  k.box(1.38, .18, .9, 0, .17, z, { color: charcoal });
  // Drum with flanges and three bands of spooled hawser.
  const drum = [0, 0, Math.PI / 2];
  k.cyl(.23, .23, .96, 0, .36, z, { color: navy, seg: 12, rot: drum });
  for (const x of [-.2, 0, .2]) k.cyl(.245, .245, .17, x, .36, z, { color: sheen, seg: 12, rot: drum });
  for (const s of [-1, 1]) {
    k.cyl(.3, .3, .05, s * .5, .36, z, { color: hazard, seg: 12, rot: drum });
    k.cyl(.07, .07, .2, s * .6, .36, z, { color: steel, seg: 6, rot: drum });
  }
  // Cheek plates with bolted heads and stripes on their outer faces.
  for (const s of [-1, 1]) {
    k.add(chamferBox(.12, .8, 1.04, .06), { at: [s * .67, .48, z], color: charcoal });
    k.box(.14, .06, 1.08, s * .67, .88, z, { color: navy });
    hazardBand(k, s * .73, .5, z, .72, .22, s);
    for (const dz of [-.4, .4]) k.cyl(.035, .035, .04, s * .745, .74, z + dz, { color: steel, seg: 6, rot: drum });
  }
  // Brake motor outboard of the right cheek, inside the footprint.
  k.box(.16, .3, .4, .9, .3, z + .1, { color: coral });
  k.cyl(.075, .075, .14, .9, .3, z - .17, { color: navy, seg: 8, rot: [Math.PI / 2, 0, 0] });
  k.box(.18, .03, .42, .9, .465, z + .1, { color: hazard });
}

// Roller fairlead where the hawser leaves the winch: twin vertical sheaves
// either side, a horizontal sheave below. Nothing rises over the cable.
function fairlead(k) {
  const v = 1.32, y = sagAt(v), z = Z(v);
  k.box(.6, .07, .16, 0, y - R - .11, z, { color: navy });
  k.cyl(.05, .05, .14, 0, y - R - .05, z, { color: steel, seg: 8, rot: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) {
    k.box(.08, y - R - .14, .14, s * .26, (y - R - .14) / 2, z, { color: charcoal });
    k.cyl(.045, .045, .3, s * (R + .05), y, z, { color: steel, seg: 8 });
    k.box(.1, .03, .12, s * (R + .05), y + .165, z, { color: coral });
  }
}

function stanchion(k, s) {
  const x0 = s * .8, foot = [Z(14.92), Z(15.88)], apex = [s * .76, 3.38, Z(15.5)];
  k.add(chamferBox(.3, .06, 1.18, .08), { at: [x0, .03, Z(15.4)], color: navy });
  for (const zf of foot) {
    k.box(.24, .09, .24, x0, .1, zf, { color: coral });
    const dx = apex[0] - x0, dy = apex[1] - .14, dz = apex[2] - zf, len = Math.hypot(dx, dy, dz);
    const leg = new THREE.BoxGeometry(.13, len, .13);
    leg.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize())));
    k.add(leg, { at: [(x0 + apex[0]) / 2, .14 + dy / 2, (zf + apex[2]) / 2], color: white });
  }
  // Coral bands and a tie bar at knee height.
  k.box(.15, .2, .94, x0, .9, Z(15.4), { color: coral });
  k.box(.15, .14, .38, apex[0], 2.95, apex[2], { color: coral });
  k.add(chamferBox(.26, .16, .3, .06), { at: [apex[0], 3.42, apex[2]], color: navy });
  k.cyl(.07, .1, .16, apex[0], 3.58, apex[2], { color: amber, seg: 8, glow: 2 });
}

// Saddle under the cable between the stanchions; the deck exit stays clear overhead.
function saddle(k) {
  const v = 15.55, y = sagAt(v), z = Z(v);
  k.box(1.5, .12, .16, 0, y - R - .16, z, { color: navy });
  k.box(1.5, .03, .17, 0, y - R - .085, z, { color: coral });
  k.cyl(.06, .06, .3, 0, y - R - .06, z, { color: steel, seg: 8, rot: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) k.box(.05, .14, .1, s * (R + .04), y - .02, z, { color: steel });
}

// Five induction collars and paired chevrons pointing uphill, batched into the
// one pulsing glow mesh.
const collarsAt = [2.5, 5.25, 8, 10.75, 13.5];
function induction(g) {
  for (const v of collarsAt) {
    const s = slopeAt(v);
    g.cyl(R + .028, R + .028, .06, 0, sagAt(v), Z(v), { color: cyan, glow: 3, seg: 12, rot: [Math.atan2(1, s), 0, 0] });
  }
  for (let i = 1; i < collarsAt.length; i++) {
    const mid = (collarsAt[i - 1] + collarsAt[i]) / 2;
    for (const dv of [-.24, .24]) {
      const v = mid + dv, pitch = -Math.atan(slopeAt(v));
      for (const side of [-1, 1]) {
        const x = side * (R + .07), vv = v - .05;
        g.box(.025, .03, .2, x, sagAt(vv), Z(vv), { color: cyan, glow: 2, rot: [pitch, -side * .6, 0] });
      }
    }
  }
}

function build() {
  const group = new THREE.Group(), k = new Kit(), glow = new Kit();
  group.name = 'Mooring Hawser Winch Line';
  winch(k);
  fairlead(k);
  cable(k);
  stanchion(k, -1);
  stanchion(k, 1);
  saddle(k);
  induction(glow);
  const headless = typeof document === 'undefined';
  const body = k.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff }) : undefined);
  const pulse = glow.mesh(headless ? toon(0xffffff, { kit: true, emissive: 0xffffff, noCache: true }) : kitGlowMaterial(.8),
    { cast: false, receive: false });
  pulse.userData.noBatch = pulse.userData.noOutline = pulse.userData.ownedMaterial = true;
  // Quick upbeat throb: telegraphs the uphill induction pull.
  pulse.onBeforeRender = () => {
    const t = performance.now() % 900 / 900;
    pulse.material.emissiveIntensity = .55 + 1.1 * Math.exp(-t * 6);
  };
  group.add(body, pulse);
  return group;
}

export const MOORING_HAWSER = {
  mooringHawser: {
    name: 'Mooring Hawser Winch Line', fw, fd, category: 'skate', static: true, color: cyan,
    blurb: 'Catenary mooring cable climbing from rail height to 2.6 m catwalk decks with an uphill induction pulse.',
    height: () => 0, solids, grind, build,
  },
};
