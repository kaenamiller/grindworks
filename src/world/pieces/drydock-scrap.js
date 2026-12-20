// Direction G "Vertical Skyway Drydock" collectible scrap sites. Like `scrapPile` / `boiler` (props.js) they are static
// grid pieces with `yields: 'scrap'` + `scrapCapacity`: grinding / tricking on them hands out scrap until the stock runs
// out, then world.takeScrap() collapses the live mesh. Each one builds into a single merged Kit mesh.
// Local paths use [u, v, y]; the build is centred, so x = u - fw*CELL/2, z = v - fd*CELL/2.
import * as THREE from 'three';
import { CELL } from '../../config.js';
import { Kit, chamferBox, prism } from './geometry.js';

const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', navyD = '#1b2038', slate = '#7488ad';
const gun = '#4a5568', coral = '#f06438', amber = '#f2b430', steel = '#dce7f2', chain = '#8f9aab';
const copper = '#e3904a', timber = '#8a5a3a', timberD = '#6b4329';

const path = (pts, kind = 'ledge') => ({ pts, kind });

/** A beam of square section (w × h) whose TOP edge runs from a to b (local metres). */
function topBeam(K, a, b, w, h, o) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), dir = B.clone().sub(A), len = dir.length();
  dir.normalize();
  const geo = new THREE.BoxGeometry(w, h, len);
  // Sink the box below the line along the beam's own "up" so the top face carries the grind line.
  const up = new THREE.Vector3(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  geo.applyQuaternion(q);
  const mid = A.add(B).multiplyScalar(0.5).sub(up.multiplyScalar(h / 2));
  geo.translate(mid.x, mid.y, mid.z);
  K.add(geo, o);
}
/** Cylinder between two points. */
function rod(K, a, b, r, o, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  geo.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  K.add(geo, o);
}
/** Loose hex bolt lying on the ground. */
function bolt(K, x, z, a, col = steel) {
  K.add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 6), { color: col, at: [x, 0.025, z], rot: [0, a, 0] });
  K.add(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 5), { color: chain, at: [x + Math.cos(a) * 0.09, 0.03, z + Math.sin(a) * 0.09], rot: [0, -a, Math.PI / 2] });
}
function finish(K) {
  const g = new THREE.Group(), m = K.mesh();
  if (m) g.add(m);
  return g;
}

// ---------------------------------------------------------------- Salvaged Turbine Husk (4 × 4 m)
// A marine turbine shroud lying on its intake face: sloped gunmetal / coral / cream skirt (rides like a low bank),
// a rim torus, bent titanium fan blades over a warm copper stator ring, and a steel spar rail across the mouth.
const T = { rTop: 1.35, rBot: 1.75, lipY: 0.7, faceY: 0.8 };
const turbineH = (u, v) => {
  const r = Math.hypot(u - CELL, v - CELL);
  if (r <= T.rTop) return T.faceY;
  if (r < T.rBot) return T.lipY * (T.rBot - r) / (T.rBot - T.rTop);
  return 0;
};

// ---------------------------------------------------------------- Derelict Anchor & Chain (4 × 6 m)
// Stockless anchor propped on a bolted steel salvage pallet: the shank top is a 0.45 -> 1.25 m sloped rail, the
// pallet deck a flat manual pad, with a coiled heap of stud-link chain and leaning hull plates beside it.
const A = { x0: -1.85, x1: 0.95, z0: -2.0, z1: 2.4, deck: 0.28 };
const shankY = z => 0.45 + 0.8 * (z + 2.5) / 5;   // rail line: v 0.5 -> 5.5 (z -2.5 -> 2.5), y 0.45 -> 1.25
const anchorH = (u, v) => {
  const x = u - CELL, z = v - 1.5 * CELL;
  if (x > A.x0 + 0.05 && x < A.x1 - 0.05 && z > A.z0 + 0.05 && z < A.z1 - 0.05) return A.deck;
  if (x > 1.15 && x < 1.85 && z > -1.35 && z < 1.05) return 0.4;  // chain heap
  return 0;
};

export const DRYDOCK_SCRAP = {
  turbineHusk: {
    name: 'Salvaged Turbine Husk', fw: 2, fd: 2, category: 'skate', static: true, yields: 'scrap', scrapCapacity: 4, color: '#ff9b6b',
    blurb: 'Cracked marine turbine shroud on timber cribbing: bank up the sloped skirt and grind (or ollie-bonk) the steel spar across the mouth to harvest scrap.',
    height: turbineH,
    grind: [path([[0.5, 2.0, 0.95], [3.5, 2.0, 0.95]], 'rail')],
    build() {
      const K = new Kit(), seg = 28, { rTop, rBot, lipY } = T;
      const rAt = y => rBot + (rTop - rBot) * (y / lipY);
      // Sloped skirt as three stacked frustum bands (same slope, shared rims, only the top one capped).
      const bands = [[0, 0.32, gun], [0.32, 0.44, coral], [0.44, lipY, cream]];
      for (const [y0, y1, col] of bands) {
        const top = y1 === lipY;
        K.add(new THREE.CylinderGeometry(rAt(y1), rAt(y0), y1 - y0, seg, 1, !top), { color: col, trim: col === coral ? 'hazard' : col === gun ? 'rivets' : 'panel', scale: 0.5, at: [0, (y0 + y1) / 2, 0] });
      }
      // Rim torus (gunmetal) and a crack notch through the cream band.
      K.add(new THREE.TorusGeometry(rTop + 0.01, 0.07, 6, 28), { color: gun, at: [0, lipY + 0.06, 0], rot: [Math.PI / 2, 0, 0] });
      for (const [a, h] of [[0.6, 0.34], [2.5, 0.22]]) {
        const r = rAt(lipY - h / 2) + 0.012;
        K.box(0.05, h, 0.05, Math.cos(a) * r, lipY - h / 2 + 0.02, Math.sin(a) * r, { color: navyD, rot: [0, -a, 0.35] });
      }
      // Warm copper stator ring + coil windings sitting on the face.
      K.cyl(1.22, 1.22, 0.04, 0, lipY + 0.02, 0, { color: copper, glow: 1.5, seg: 24 });
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        K.box(0.12, 0.09, 0.2, Math.cos(a) * 1.14, lipY + 0.08, Math.sin(a) * 1.14, { color: copper, glow: k % 2 ? 1 : 2, rot: [0, -a, 0] });
      }
      // Bent titanium fan blades (one missing, three twisted out of true).
      const bent = { 2: 0.5, 5: -0.4, 7: 0.75 };
      for (let k = 0; k < 9; k++) {
        if (k === 4) continue;
        const a = (k / 9) * Math.PI * 2 + 0.2, b = bent[k] ?? 0;
        const geo = new THREE.BoxGeometry(0.72, 0.045, 0.26);
        geo.rotateX(0.42 + b * 0.3); geo.rotateZ(b * 0.18); geo.translate(0.72, 0, 0); geo.rotateY(a);
        K.add(geo, { color: k % 3 ? steel : white, at: [0, T.faceY - 0.03, 0] });
      }
      // Hub: chamfered drum, coral cap, cream nose ring (stays under the spar rail).
      K.cyl(0.36, 0.4, 0.14, 0, lipY + 0.07, 0, { color: gun, seg: 16 });
      K.cyl(0.3, 0.34, 0.03, 0, lipY + 0.155, 0, { color: coral, seg: 16 });
      // Grind spar: chrome rail on two forged stanchions, with amber clamp collars.
      K.add(new THREE.CylinderGeometry(0.05, 0.05, 3.1, 12), { color: steel, at: [0, 0.95, 0], rot: [0, 0, Math.PI / 2] });
      for (const x of [-1.5, 1.5]) {
        K.cyl(0.055, 0.07, 0.62, x, 0.62, 0, { color: navy, seg: 8 });
        K.add(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10), { color: amber, at: [x, 0.95, 0], rot: [0, 0, Math.PI / 2] });
      }
      // Angled timber cribbing under the skirt at the four corners.
      for (let k = 0; k < 4; k++) {
        const a = Math.PI / 4 + k * Math.PI / 2, r = 1.72, x = Math.cos(a) * r, z = Math.sin(a) * r;
        K.box(0.7, 0.12, 0.2, x, 0.06, z, { color: timber, rot: [0, -a + Math.PI / 2, 0] });
        K.box(0.6, 0.11, 0.18, x, 0.17, z, { color: timberD, rot: [0, -a, 0] });
      }
      // Scattered scrap bolts.
      for (const [x, z, a] of [[-1.75, 0.35, 0.4], [1.8, -0.6, 1.9], [0.55, 1.85, 2.6], [-0.4, -1.86, 1.1], [1.86, 1.0, 0.2]]) bolt(K, x, z, a);
      return finish(K);
    },
  },
  anchorCradle: {
    name: 'Derelict Anchor & Chain', fw: 2, fd: 3, category: 'skate', static: true, yields: 'scrap', scrapCapacity: 5, color: '#ff9b6b',
    blurb: 'Stockless ship anchor propped on a bolted salvage pallet: grind the sloped shank, manual the pallet deck, and shake the chain heap for scrap.',
    height: anchorH,
    grind: [
      path([[2.0, 0.5, 0.45], [2.0, 5.5, 1.25]], 'rail'),
      path([[0.25, 1.0, A.deck], [0.25, 5.4, A.deck]]),
    ],
    build() {
      const K = new Kit(), { x0, x1, z0, z1, deck } = A, pw = x1 - x0, pd = z1 - z0, pcx = (x0 + x1) / 2, pcz = (z0 + z1) / 2;
      // Salvage pallet: three skids, chamfered slate deck with hazard-striped edge band, bolt heads.
      for (const x of [x0 + 0.2, pcx, x1 - 0.2]) K.box(0.22, 0.16, pd - 0.1, x, 0.08, pcz, { color: gun });
      K.add(chamferBox(pw, 0.12, pd, 0.08), { color: slate, trim: 'tread', scale: 0.5, at: [pcx, deck - 0.06, pcz] });
      K.box(0.07, 0.05, pd - 0.2, x0 + 0.04, deck + 0.005, pcz, { color: amber, trim: 'hazard', scale: 0.5 });
      for (const x of [x0 + 0.2, x1 - 0.2]) for (const z of [z0 + 0.22, pcz, z1 - 0.22]) K.cyl(0.045, 0.045, 0.03, x, deck + 0.015, z, { color: steel, seg: 6 });
      // Anchor shank: charcoal-navy beam whose top edge is the rail line, chrome wear strip on top.
      const za = -2.8, zb = 2.72;
      topBeam(K, [0, shankY(za) - 0.035, za], [0, shankY(zb) - 0.035, zb], 0.26, 0.24, { color: navy });
      topBeam(K, [0, shankY(za + 0.2), za + 0.2], [0, shankY(zb - 0.1), zb - 0.1], 0.14, 0.06, { color: steel });
      // Weathered coral paint bands on the shank.
      for (const z of [-1.2, 0.9]) topBeam(K, [0, shankY(z) - 0.03, z], [0, shankY(z + 0.35) - 0.03, z + 0.35], 0.28, 0.2, { color: coral });
      // Crown + splayed flukes resting on the ground at the low end.
      K.add(chamferBox(0.6, 0.34, 0.46, 0.1), { color: navy, at: [0, 0.2, -2.72] });
      // Shape (x, y) -> world (x, -z): negate y so the fluke tips point up the shank (+z). ExtrudeGeometry fixes winding.
      const shape = (pts, s) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(s * x, -y)));
      const palm = [[0, -0.18], [0.78, -0.3], [1.05, 0.05], [0.95, 0.55], [0.55, 0.2], [0, 0.18]];
      const tip = [[0.72, -0.22], [1.0, 0.06], [0.92, 0.48], [0.62, 0.14]];
      for (const s of [-1, 1]) {
        K.add(prism(shape(palm, s), 0.12), { color: navy, at: [s * 0.25, 0.13, -2.55] });
        K.add(prism(shape(tip, s), 0.04), { color: coral, at: [s * 0.25, 0.205, -2.55] });
      }
      // Shackle ring at the top end.
      K.add(new THREE.TorusGeometry(0.2, 0.055, 6, 14), { color: gun, at: [0, shankY(zb) - 0.15, 2.77] });
      // A-frame prop stand under the upper shank, standing on the deck.
      const zs = 1.9, ys = shankY(zs) - 0.26;
      for (const s of [-1, 1]) rod(K, [s * 0.55, deck, zs], [s * 0.08, ys, zs], 0.06, { color: amber });
      K.box(0.9, 0.08, 0.12, 0, deck + 0.3, zs, { color: navyD });
      K.box(0.36, 0.08, 0.3, 0, ys - 0.02, zs, { color: gun });
      // Coiled heap of oversized stud-link chain beside the pallet.
      const links = [[1.5, 0.12, -1.0, 0, 0.3], [1.35, 0.12, -0.55, 1.57, 0], [1.62, 0.12, -0.2, 0.2, 0.2], [1.4, 0.12, 0.3, 1.4, 0],
        [1.6, 0.12, 0.72, 0.6, 0.1], [1.48, 0.28, -0.75, 1.2, 0.9], [1.55, 0.3, -0.1, 0.4, 1.2], [1.45, 0.3, 0.45, 2.1, 0.8], [1.52, 0.44, 0.15, 1.0, 1.4]];
      for (const [x, y, z, ry, rx] of links) {
        K.add(new THREE.TorusGeometry(0.17, 0.05, 5, 10), { color: chain, at: [x, y, z], rot: [Math.PI / 2 + rx * 0.4, ry, 0], scl: [1.45, 1, 1] });
      }
      // Trailing chain run up to the shackle.
      for (let k = 0; k < 3; k++) K.add(new THREE.TorusGeometry(0.17, 0.05, 5, 10), { color: chain, at: [1.45 - (k % 2) * 0.1, 0.12, 1.25 + k * 0.38], rot: [Math.PI / 2, 0.8 + (k % 2) * 1.57, 0], scl: [1.45, 1, 1] });
      // Salvaged hull plates leaning against the far edge.
      K.box(1.0, 1.05, 0.06, 1.45, 0.5, 2.55, { color: navyD, trim: 'rivets', scale: 0.5, rot: [-0.28, 0.1, 0] });
      K.box(0.8, 0.85, 0.06, 1.5, 0.42, 2.3, { color: coral, trim: 'panel', scale: 0.5, rot: [-0.3, -0.12, 0] });
      K.box(1.1, 0.06, 0.7, -1.2, 0.03, 2.65, { color: cream, trim: 'rivets', scale: 0.5, rot: [0, 0.2, 0] });
      // Scattered bolts.
      for (const [x, z, a] of [[1.85, -2.2, 0.3], [-1.9, 2.75, 1.4], [0.95, -2.85, 2.2], [-1.92, -2.4, 0.9]]) bolt(K, x, z, a);
      return finish(K);
    },
  },
};
