// winder hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { chamferBox, helix, trapezoid } from '../geometry.js';

import {
  INK, HAZARD_AMBER, cachedTex, canvas2d, canvasTex, glowDecal, path, slab, bank,
  machine, L, AXIS_ROT, part, box, cbox, tube, glow, glowGeo, mover, flat, spanMatrix, Z_FWD, Y_UP, kindOf,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 8. MOTOR & COIL PLANT — 6×5 cells (12 m × 10 m)   [GRAB hall]
//    "Giant Electric Motor Housing": an open-front vert bay. A flat approach deck (v 0..4.8) curves
//    up a 7.2 m wide, 3.2 m true-vert quarter pipe (v 4.8..9.0) with steel coping and a glowing Grab Target Halo
//    above the lip. Beside it (low u) a colossal finned lime motor lies on a riveted plinth, its
//    copper-wound rotor spinning behind a cutaway window, shaft + V-belt pulley on the far end and
//    fat cables arcing from the terminal box down to a transformer. Cream portal wing with the
//    control tower and a wire-spool winder on the other flank.
// ---------------------------------------------------------------------------------------------
const WI_W = 6 * CELL, WI_D = 5 * CELL; // 12m × 10m
const WI_LIP = 3.2, WI_Q0 = 4.8, WI_Q1 = 9.0;           // lip on cell-middle v=9 (keeps the 3.2 m quarter shape)
const WI_QU0 = 4.0, WI_QU1 = WI_QU0 + 7.2;   // full 7.2 m quarter-pipe width (u)
const WI_WING = 6.2;                        // cream wing / portal jamb height
// Motor: axis along u, centre (MO_V, MO_Y), casing radius MO_R, body u MO_U0..MO_U1.
const MO_R = 2.22, MO_V = 6.8, MO_PL = 1.4, MO_Y = MO_PL + .3 + MO_R, MO_U0 = .9, MO_U1 = 3.82;
const MO_TOP = MO_Y + MO_R + .1;
const quarterProfile = (() => {
  const run = WI_Q1 - WI_Q0, pts = [[WI_Q0, 0]];
  for (let k = 1; k <= 30; k++) {
    const x = run * Math.sin(k / 30 * Math.PI / 2);
    pts.push([WI_Q0 + x, WI_LIP * (1 - Math.sqrt(Math.max(0, 1 - (x / run) ** 2)))]);
  }
  pts.push([WI_D, WI_LIP]);
  return pts.map(([v, h]) => [+v.toFixed(4), +h.toFixed(4)]);
})();
const hidden = s => ({ ...s, hidden: true }); // physics-only surface; bespoke geometry draws it
const QP_KIND = { color: '#cfd2cf', trim: 'panel', scale: 1 };
const winderTerrain = [
  bank(WI_QU0, WI_Q0, WI_QU1, WI_D, quarterProfile, QP_KIND),
  hidden(slab(0, 3.4, WI_QU0, WI_D, MO_PL)),                         // motor plinth
  hidden(slab(.4, MO_V - 2.0, WI_QU0, MO_V + 2.0, MO_TOP)),          // motor casing
  hidden(slab(.15, .5, 1.85, 2.7, 1.8)),                             // transformer
  hidden(slab(WI_QU1, 3.6, WI_W, WI_D, WI_WING)),                    // cream wing / portal jamb
  hidden(slab(WI_W - 1.3, .25, WI_W, 3.2, 2.5)),                            // wire-spool winder
  hidden(slab(WI_QU0, 9.75, WI_QU1, WI_D, 5.4)),                     // back wall behind the coping deck
];
const winderGrind = [
  path([[WI_QU0 + .12, WI_Q1, WI_LIP], [WI_QU1 - .12, WI_Q1, WI_LIP]], 'coping'),
];

// Palette: smelter cream / slate / gunmetal family + this hall's lime + cyan.
const K = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 },
  slateDeep: { color: '#5b6d8b' }, steel: { color: '#4f5a6c' }, steelRiv: { color: '#606b7e', trim: 'rivets', scale: .5 },
  liner: { color: '#262b36' }, dark: { color: '#33394a' }, belt: { color: '#2a2f3c' },
  lime: { color: '#aad94a' }, limeHi: { color: '#c8ec6c' }, limeDeep: { color: '#7fae38' }, limeRiv: { color: '#aad94a', trim: 'rivets', scale: .5 },
  copper: { color: '#e3904a' }, copperDeep: { color: '#b8642c' }, copperHi: { color: '#f5b070' },
  cyan: { color: '#28c8f0' }, cyanGlow: { color: '#28d8ff', glow: 1.5 }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 },
  chrome: { color: '#aab8ca' }, louver: { color: '#4f5a6c', trim: 'louver', scale: .5 },
  insul: { color: '#f2efe7' }, ink: { color: INK },
};
const LIME_GLOW = '#b4ff5c', CYAN = '#28d8ff';

/** Geometry with flipped winding + normals (visible from inside). */
function inward(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of [p, n]) { const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1); a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, x, y, z); }
  }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}
/** Smooth tube through [u, y, v] points (Catmull-Rom). */
function cable(c, pts, r, kind) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([u, y, v]) => new THREE.Vector3(...L(c, u, y, v))));
  c.kit.add(new THREE.TubeGeometry(curve, pts.length * 10, r, 8, false), { ...kindOf(c, kind) });
}
/** Box/cylinder `geo` (long axis +Y) spanning two [u, y, v] points. */
function span(c, geo, a, b, kind) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return c.kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Cylinder about the u axis (motor frame): angle θ measured so y = sinθ, v = cosθ. */
const xCyl = (r, len, t0 = 0, tl = Math.PI * 2, open = false, seg = 40) =>
  new THREE.CylinderGeometry(r, r, len, seg, 1, open, t0, tl).rotateZ(Math.PI / 2);
/** Gear disc in the y/v plane (axis u). */
function gearGeo(r, teeth, w) {
  const g = [new THREE.CylinderGeometry(r, r, w, 24).rotateZ(Math.PI / 2)];
  for (let k = 0; k < teeth; k++) {
    const t = new THREE.BoxGeometry(w, .2, .16); t.translate(0, r + .06, 0); t.rotateX(k / teeth * Math.PI * 2); g.push(t);
  }
  return g;
}

function plateTex(text, sub) {
  return cachedTex(`plate:winder:${text}`, () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#4a5b74'; g.fillRect(6, 6, 500, 116);
    g.fillStyle = '#34435a'; g.fillRect(16, 16, 480, 96);
    g.fillStyle = '#6c809e'; g.fillRect(16, 16, 480, 4);
    for (const [x, y] of [[30, 30], [482, 30], [30, 98], [482, 98]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b8c4d4'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 64px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = INK; g.strokeText(text, 256, sub ? 62 : 68, 430);
    g.fillStyle = '#efe6d2'; g.fillText(text, 256, sub ? 62 : 68, 430);
    return canvasTex(c);
  });
}
function plate(c, text, u, y, v, w, h, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .04), new THREE.MeshBasicMaterial({ map: plateTex(text) }));
  m.position.set(...L(c, u, y, v)); m.rotation.y = rotY; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
}

function buildWinder(c) {
  const W = c.w, D = c.d;
  const QW = WI_QU1 - WI_QU0, QC = (WI_QU0 + WI_QU1) / 2;

  // ======================= QUARTER PIPE BAY =====================================================
  // Steel coping, hazard lip band, lime edge light rails up the transition, hazard toe plate.
  tube(c, .075, QW - .1, QC, WI_LIP, WI_Q1, 'x', 'chrome');
  glow(c, 'copingGlow', QC, WI_LIP + .02, WI_Q1 + .28, QW - .3, .03, .1, LIME_GLOW);
  box(c, QW, .12, .1, QC, WI_LIP - .1, WI_Q1 + .06, K.hazard);
  for (const u of [WI_QU0 + .2, WI_QU1 - .2]) {
    for (let k = 1; k < quarterProfile.length - 1; k++) {
      const [va, ha] = quarterProfile[k - 1], [vb, hb] = quarterProfile[k];
      const { m, len } = spanMatrix(c, [u, va, ha + .02], [u, vb, hb + .02], Z_FWD);
      c.glowKit.add(new THREE.BoxGeometry(.07, .03, len + .01), { color: LIME_GLOW, glow: 1, matrix: m });
    }
  }
  box(c, QW - .2, .016, .5, QC, .008, WI_Q0 - .35, K.hazard);
  const arrows = glowDecal([LIME_GLOW, CYAN], 3, 1.6);
  for (const v of [1.3, 3.0]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, .85), arrows);
    m.position.set(...L(c, QC, .025, v)); m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); flat(m); c.root.add(m);
  }
  // Back wall behind the coping deck: riveted slate panel, lime cap, VERT GRAB plate.
  cbox(c, QW, 5.4, .25, QC, 2.7, D - .125, K.slateRiv, .06);
  box(c, QW + .1, .18, .34, QC, 5.45, D - .13, K.lime);
  plate(c, 'VERT GRAB', QC, 4.45, D - .27, 2.4, .6, Math.PI);
  // Halo gantry: two posts on the back wall, cross beam, arms out over the coping.
  const hu = QC, hv = WI_Q1 - .4, hy = 5.3, gy = 8.3, HT = Math.PI / 2 - .5;
  for (const u of [WI_QU0 + .3, WI_QU1 - .3]) cbox(c, .3, gy - 5.4, .3, u, (gy + 5.4) / 2, D - .15, K.steel, .05);
  cbox(c, QW - .2, .32, .36, QC, gy, D - .15, K.slateDeep, .06);
  box(c, QW - .1, .08, .4, QC, gy + .2, D - .15, K.hazard);
  for (const du of [-1.55, 1.55]) {
    box(c, .2, .2, D - .15 - hv + .1, hu + du, gy - .05, (D - .15 + hv) / 2, K.steel);
    tube(c, .03, gy - hy, hu + du, (gy + hy) / 2, hv, 'y', 'chrome');
  }
  glowGeo(c, new THREE.TorusGeometry(1.45, .1, 8, 48), hu, hy, hv, LIME_GLOW, [HT, 0, 0]);
  glowGeo(c, new THREE.TorusGeometry(1.12, .05, 6, 44), hu, hy, hv, CYAN, [HT, 0, 0]);
  glowGeo(c, new THREE.TorusGeometry(1.6, .035, 6, 52), hu, hy, hv, LIME_GLOW, [HT, 0, 0]);
  part(c, new THREE.TorusGeometry(1.56, .07, 6, 48), hu, hy, hv, K.ink, { rot: [HT, 0, 0] });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloSprite(), color: LIME_GLOW, transparent: true, opacity: .4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.position.set(...L(c, hu, hy + .1, hv)); halo.scale.set(4.0, 2.4, 1); flat(halo); halo.userData.ownedMaterial = true; c.root.add(halo);

  // ======================= GIANT MOTOR ==========================================================
  const MC = (MO_U0 + MO_U1) / 2, ML = MO_U1 - MO_U0;
  // Riveted slate plinth with dark kick plate + lime feet.
  cbox(c, WI_QU0, MO_PL, D - 3.4, WI_QU0 / 2, MO_PL / 2, (3.4 + D) / 2, K.slateRiv, .08);
  box(c, WI_QU0 + .06, .14, D - 3.34, WI_QU0 / 2, MO_PL + .02, (3.4 + D) / 2, K.slateDeep);
  box(c, WI_QU0 - .3, .3, .06, WI_QU0 / 2, .2, 3.37, K.hazard);
  for (const s of [-1, 1]) {
    part(c, trapezoid(ML - .3, 1.3, .7, 1.0), MC, MO_PL, MO_V + s * 1.35, K.limeDeep, { rot: [0, Math.PI / 2, 0] });
    for (const u of [MO_U0 + .35, MO_U1 - .35]) tube(c, .09, .12, u, MO_PL + .08, MO_V + s * 1.75, 'y', 'chrome');
  }
  // Casing: full rings at both ends, the middle band opened by a big cutaway window.
  const TC = Math.PI - .42, HW = .82, WU0 = MO_U0 + .45, WU1 = MO_U1 - .45;
  part(c, xCyl(MO_R, WU0 - MO_U0), (MO_U0 + WU0) / 2, MO_Y, MO_V, K.lime);
  part(c, xCyl(MO_R, MO_U1 - WU1), (WU1 + MO_U1) / 2, MO_Y, MO_V, K.lime);
  part(c, xCyl(MO_R, WU1 - WU0, TC + HW, Math.PI * 2 - 2 * HW, true), (WU0 + WU1) / 2, MO_Y, MO_V, K.lime);
  part(c, inward(xCyl(MO_R - .02, WU1 - WU0, TC + HW, Math.PI * 2 - 2 * HW, true)), (WU0 + WU1) / 2, MO_Y, MO_V, K.liner);
  part(c, inward(xCyl(MO_R - .3, WU1 - WU0 + .02)), (WU0 + WU1) / 2, MO_Y, MO_V, K.liner);
  // Cutaway window frame: lime sills along u + arc rims, cut faces in deep lime.
  for (const s of [-1, 1]) {
    const t = TC + s * HW;
    box(c, WU1 - WU0 + .1, .32, .18, (WU0 + WU1) / 2, MO_Y + Math.sin(t) * (MO_R - .1), MO_V + Math.cos(t) * (MO_R - .1), K.limeHi, { rot: [Math.PI / 2 - t, 0, 0] });
  }
  for (const u of [WU0, WU1]) {
    part(c, new THREE.TorusGeometry(MO_R - .05, .13, 6, 24, 2 * HW + .1), u, MO_Y, MO_V, K.limeHi, { rot: [0, Math.PI / 2, Math.PI - TC - HW - .05] });
  }
  // Cooling fins: radial plates along the casing, skipping the window sector.
  for (let k = 0; k < 30; k++) {
    const t = k / 30 * Math.PI * 2, d = Math.atan2(Math.sin(t - TC), Math.cos(t - TC));
    if (Math.abs(d) < HW + .12) continue;
    const r = MO_R + .13;
    part(c, new THREE.BoxGeometry(ML - .2, .28, .08), MC, MO_Y + Math.sin(t) * r, MO_V + Math.cos(t) * r, K.lime, { rot: [Math.PI / 2 - t, 0, 0] });
  }
  // Hoop bands at the casing ends.
  for (const u of [MO_U0 + .12, MO_U1 - .12]) part(c, xCyl(MO_R + .3, .16), u, MO_Y, MO_V, K.limeDeep);
  // Electric-lime glow lining the cutaway sills (pulses with the machine).
  for (const sd of [-1, 1]) {
    const t = TC + sd * (HW - .04), r = MO_R - .22;
    glowGeo(c, new THREE.BoxGeometry(WU1 - WU0 - .1, .05, .06), (WU0 + WU1) / 2, MO_Y + Math.sin(t) * r, MO_V + Math.cos(t) * r, LIME_GLOW, [Math.PI / 2 - t, 0, 0]);
  }
  // End bell (far end, low u): fan cowl with radial grille, hub, shaft + V-belt pulley.
  part(c, xCyl(MO_R + .12, .3), MO_U0 - .1, MO_Y, MO_V, K.lime);
  part(c, xCyl(MO_R - .25, .1), MO_U0 - .27, MO_Y, MO_V, K.liner);
  for (let k = 0; k < 18; k++) {
    const t = k / 18 * Math.PI * 2;
    part(c, new THREE.BoxGeometry(.14, (MO_R - .75), .14), MO_U0 - .3, MO_Y + Math.sin(t) * (MO_R + .5) / 2, MO_V + Math.cos(t) * (MO_R + .5) / 2, K.limeHi, { rot: [Math.PI / 2 - t, 0, 0] });
  }
  part(c, xCyl(MO_R - .2, .12, 0, Math.PI * 2, true), MO_U0 - .3, MO_Y, MO_V, K.limeHi);
  part(c, xCyl(.62, .1), MO_U0 - .33, MO_Y, MO_V, K.lime);
  // Near end bell (faces the QP) with bearing boss.
  // (kept inside u <= 4.0 so nothing pokes over the quarter-pipe edge)
  part(c, xCyl(MO_R + .08, .22), MO_U1, MO_Y, MO_V, K.lime);
  part(c, xCyl(MO_R - .3, .06), MO_U1 + .12, MO_Y, MO_V, K.liner);
  for (let k = 0; k < 12; k++) {
    const t = (k + .5) / 12 * Math.PI * 2, rm = (MO_R - .3 + .55) / 2;
    part(c, new THREE.BoxGeometry(.12, MO_R - .85, .16), MO_U1 + .11, MO_Y + Math.sin(t) * rm, MO_V + Math.cos(t) * rm, K.limeHi, { rot: [Math.PI / 2 - t, 0, 0] });
  }
  part(c, new THREE.TorusGeometry(MO_R - .3, .07, 6, 36), MO_U1 + .1, MO_Y, MO_V, K.limeDeep, { rot: [0, Math.PI / 2, 0] });
  part(c, xCyl(.55, .19), MO_U1 + .085, MO_Y, MO_V, K.lime);
  // Spinning parts: rotor (copper-wound), fan, shaft + pulley all on one mover about the axis.
  const rot = mover(c, 'motorRotor', { kind: 'rotate', axis: 'x', speed: 4.5, idle: .25 }, MC, MO_Y, MO_V), rk = rot.kit;
  const RL = WU1 - WU0 - .3, RR = MO_R - .52, NB = 13;
  rk.add(xCyl(RR - .2, RL + .5, 0, Math.PI * 2, false, 24), { ...K.steel });
  // Wound drum: stacked copper bands (alternating tones read as wire wraps) split by dark pole slots.
  for (let k = 0; k < NB; k++) rk.add(xCyl(RR - (k % 2) * .04, RL / NB + .002, 0, Math.PI * 2, false, 28), { ...(k % 2 ? K.copperDeep : K.copper), at: [-RL / 2 + (k + .5) * RL / NB, 0, 0] });
  for (let k = 0; k < 6; k++) {
    const t = k / 6 * Math.PI * 2;
    rk.add(new THREE.BoxGeometry(RL + .04, .14, .16), { ...K.liner, at: [0, Math.sin(t) * (RR - .02), Math.cos(t) * (RR - .02)], rot: [Math.PI / 2 - t, 0, 0] });
  }
  for (const s of [-1, 1]) {
    rk.add(new THREE.TorusGeometry(RR - .22, .2, 8, 30), { ...K.copperHi, at: [s * (RL / 2 + .1), 0, 0], rot: [0, Math.PI / 2, 0] });
    for (let k = 0; k < 6; k++) {
      const t = (k + .5) / 6 * Math.PI * 2;
      rk.add(new THREE.SphereGeometry(.24, 10, 8).scale(.9, 1, 1.4), { ...K.copperHi, at: [s * (RL / 2 + .14), Math.sin(t) * (RR - .25), Math.cos(t) * (RR - .25)], rot: [Math.PI / 2 - t, 0, 0] });
    }
    rk.add(xCyl(.42, .16, 0, Math.PI * 2, false, 18), { ...K.limeDeep, at: [s * (RL / 2 + .3), 0, 0] });
  }
  // Fan blades behind the grille, shaft, pulley (far end).
  const fx = MO_U0 - .2 - MC;
  for (let k = 0; k < 6; k++) { const b = new THREE.BoxGeometry(.04, MO_R - .7, .45); b.translate(0, (MO_R - .3) / 2, 0); b.rotateX(k / 6 * Math.PI * 2); rk.add(b, { ...K.dark, at: [fx, 0, 0] }); }
  rk.add(xCyl(.2, .8, 0, Math.PI * 2, false, 16), { ...K.chrome, at: [MO_U0 - .5 - MC, 0, 0] });
  const px = .3 - MC;
  rk.add(xCyl(.82, .38, 0, Math.PI * 2, false, 32), { ...K.steel, at: [px, 0, 0] });
  for (const dx of [-.1, 0, .1]) rk.add(new THREE.TorusGeometry(.8, .035, 6, 32), { ...K.ink, at: [px + dx, 0, 0], rot: [0, Math.PI / 2, 0] });
  for (let k = 0; k < 5; k++) { const sp = new THREE.BoxGeometry(.5, .14, 1.3); sp.rotateX(k / 5 * Math.PI * 2); rk.add(sp, { ...K.slateDeep, at: [px, 0, 0] }); }
  rk.add(xCyl(.3, .55, 0, Math.PI * 2, false, 16), { ...K.lime, at: [px, 0, 0] });
  // V-belts down to an idler on a belt-guard box on the plinth.
  const iy = MO_PL + .75;
  cbox(c, .6, .5, 1.4, .3, MO_PL + .25, MO_V, K.steelRiv, .06);
  part(c, xCyl(.35, .36), .3, iy, MO_V, K.steel);
  for (const dx of [-.12, 0, .12]) for (const s of [-1, 1]) span(c, new THREE.BoxGeometry(.08, 1, .09), [.3 + dx * .8, iy, MO_V + s * .35], [.3 + dx * .8, MO_Y, MO_V + s * .84], K.belt);
  // Terminal box on top with cyan trim + cable glands toward the far end.
  const TB = [2.45, MO_TOP + .45, MO_V];
  cbox(c, 1.9, 1.0, 2.0, TB[0], TB[1], TB[2], K.limeRiv, .14);
  cbox(c, 2.02, .16, 2.12, TB[0], TB[1] + .55, TB[2], K.limeDeep, .14);
  box(c, 1.96, .07, 2.06, TB[0], TB[1] - .2, TB[2], K.cyan);
  cbox(c, 1.0, .5, 2.3, TB[0], MO_TOP - .1, TB[2], K.limeDeep, .1);
  // Fat cables: from glands on the terminal box, arcing over the far end, down to the transformer.
  const glands = [-.6, -.2, .2, .6];
  glands.forEach((dv, k) => {
    const v = TB[2] + dv, x0 = TB[0] - .95;
    tube(c, .16, .22, x0 - .05, TB[1], v, 'x', K.steel);
    const vt = .9 + k * .3;
    cable(c, [[x0 - .1, TB[1], v], [.5, TB[1] + .2 + k * .05, v], [.15 + k * .05, MO_Y + .9, 4.95 - k * .12], [.12 + k * .05, MO_PL + 1.1, 3.6 - k * .1], [.3 + k * .05, 2.4, 2.9], [.6 + k * .25, 2.05, 1.6 + (k % 2) * .4]], .14, K.belt);
  });
  // Transformer: gunmetal cabinet, cyan radiator fins, cream insulators.
  cbox(c, 1.7, 1.6, 2.2, 1.0, .8, 1.6, K.steelRiv, .1);
  cbox(c, 1.82, .14, 2.32, 1.0, 1.65, 1.6, K.slateDeep, .1);
  for (let k = 0; k < 5; k++) box(c, .32, 1.1, .07, 1.92, .75, .8 + k * .4, K.slate);
  box(c, 1.74, .06, .05, 1.0, 1.42, .48, K.cyan);
  for (let k = 0; k < 4; k++) {
    const u = .6 + k * .25, v = 1.6 + (k % 2) * .4;
    part(c, new THREE.CylinderGeometry(.09, .14, .4, 10), u, 1.9, v, K.insul);
    for (const y of [1.8, 1.92, 2.04]) tube(c, .16, .04, u, y, v, 'y', K.insul);
  }
  plate(c, 'DANGER 11kV', 1.0, 1.0, .47, 1.3, .32, Math.PI);
  box(c, 1.74, .16, .05, 1.0, .25, .48, K.hazard);

  // ======================= CREAM PORTAL WING + WINDER ===========================================
  const WU = (WI_QU1 + W) / 2, WWd = W - WI_QU1;
  cbox(c, WWd, WI_WING, D - 3.6, WU, WI_WING / 2, (3.6 + D) / 2, K.creamPanel, .1);
  box(c, WWd + .12, .2, D - 3.48, WU, WI_WING + .1, (3.6 + D) / 2, K.slateDeep);
  box(c, .08, WI_WING - .6, .3, WI_QU1 - .02, (WI_WING - .6) / 2 + .2, 3.75, K.cyan);
  // Lime accent panel + amber caution chevron on the outer face, service door near the front.
  box(c, .06, 2.2, 1.6, W + .02, 3.6, 5.0, K.lime);
  box(c, .06, 1.9, .9, W + .02, .95, 7.2, K.liner);
  box(c, .07, .12, 1.05, W + .03, 1.95, 7.2, K.slate);
  for (let v = 4.6; v < D; v += 1.8) box(c, .1, WI_WING - .4, .14, W + .03, WI_WING / 2, v, K.slate);
  // Lime jamb panel with amber caution chevron on the wing's front face (beside the QP mouth).
  box(c, WWd - .3, 1.7, .06, WU, 5.0, 3.57, K.lime);
  box(c, WWd - .1, .1, .07, WU, 4.05, 3.56, K.cyan);
  { const ch = new THREE.Shape(); ch.moveTo(-.32, .2); ch.lineTo(.32, .2); ch.lineTo(0, -.18); ch.closePath();
    part(c, new THREE.ExtrudeGeometry(ch, { depth: .05, bevelEnabled: false }), WU, 5.15, 3.49, { color: HAZARD_AMBER }); }
  // Header beam over the bay mouth with the MOTOR & COIL plate on top.
  const HB = 6.6;
  cbox(c, W - WI_QU0 + .1, 1.0, .9, (WI_QU0 + W) / 2, HB, 4.0, K.cream, .08);
  box(c, W - WI_QU0 + .2, .14, 1.02, (WI_QU0 + W) / 2, HB + .56, 4.0, K.slateDeep);
  box(c, W - WI_QU0 - .2, .1, .1, (WI_QU0 + W) / 2, HB - .55, 3.6, K.cyan);
  box(c, W - WI_QU0 + .14, .28, .06, (WI_QU0 + W) / 2, HB - .3, 3.53, K.lime);
  glow(c, 'bayStrip', QC, HB - .58, 4.0, QW - .4, .06, .5, LIME_GLOW);
  cbox(c, .4, HB, .5, WI_QU0 - .02, HB / 2, 3.85, K.cream, .06);
  box(c, .06, HB - .7, .3, WI_QU0 + .2, (HB - .7) / 2 + .2, 3.75, K.cyan);
  box(c, .44, .2, .54, WI_QU0 - .02, .1, 3.85, K.hazard);
  cbox(c, 4.2, 1.15, .22, QC + .3, HB + 1.18, 4.0, K.slateDeep, .06);
  for (const u of [QC - 1.2, QC + 1.8]) box(c, .14, .6, .14, u, HB + .62, 4.0, K.steel);
  plate(c, 'MOTOR & COIL', QC + .3, HB + 1.18, 3.87, 4.0, 1.0, Math.PI);
  // Control tower on the wing.
  const TU = WU, TV = 7.6;
  cbox(c, WWd - .1, 2.0, 1.6, TU, WI_WING + 1.0, TV, K.cream, .12);
  cbox(c, WWd + .3, 1.0, 2.0, TU, WI_WING + 2.5, TV, K.slateDeep, .15);
  box(c, WWd + .34, .7, 1.5, TU, WI_WING + 2.5, TV, K.liner);
  glow(c, 'towerWin', TU - .2, WI_WING + 2.5, TV, WWd + .1, .5, 1.3, CYAN);
  cbox(c, WWd + .4, .2, 2.1, TU, WI_WING + 3.1, TV, K.dark, .15);
  tube(c, .04, 1.0, TU, WI_WING + 3.7, TV, 'y', 'chrome');
  // Stack.
  tube(c, .32, 2.6, TU, WI_WING + 1.3, 9.3, 'y', K.steel);
  tube(c, .38, .2, TU, WI_WING + 2.6, 9.3, 'y', K.slateDeep);
  for (const [k, r] of [[0, .4], [1, .55], [2, .7], [3, .82]]) part(c, new THREE.IcosahedronGeometry(r, 1), TU - k * .35, WI_WING + 3.0 + k * .55, 9.3 + k * k * .12, k % 2 ? { color: '#b4bac6', glow: .25 } : { color: '#dfe2e8', glow: .35 });
  // Wire-spool winder at the front of the wing: riveted block, meshing gears, copper spool, belt.
  cbox(c, 1.3, 2.5, 2.95, WI_W - .65, 1.25, 1.72, K.steelRiv, .1);
  box(c, 1.34, .12, 3.0, WI_W - .65, 2.5, 1.72, K.lime);
  box(c, 1.34, .2, 3.0, WI_W - .65, .1, 1.72, K.hazard);
  box(c, .06, .6, 1.1, W + .02, 2.0, 2.4, K.lime);
  for (const [v, y, r, sp] of [[1.0, 1.5, .55, 2.2], [2.0, 1.0, .4, -3.0], [2.35, 1.85, .3, 4.0]]) {
    const g = mover(c, 'gear', { kind: 'rotate', axis: 'x', speed: sp, idle: sp * .1 }, W + .06, y, v);
    for (const geo of gearGeo(r, Math.round(r * 18), .1)) g.kit.add(geo, { ...K.slate });
    g.kit.add(xCyl(.12, .16), { ...K.lime });
  }
  const sp = mover(c, 'spool', { kind: 'rotate', axis: 'x', speed: 3, idle: .3 }, WI_W - .65, 3.4, 1.72);
  sp.kit.add(xCyl(.7, .9, 0, Math.PI * 2, false, 28), { ...K.copper });
  for (const dx of [-.5, .5]) sp.kit.add(xCyl(1.0, .1, 0, Math.PI * 2, false, 28), { ...K.steel, at: [dx, 0, 0] });
  for (let k = 0; k < 7; k++) sp.kit.add(new THREE.TorusGeometry(.71, .025, 4, 28), { ...K.copperDeep, at: [-.39 + k * .13, 0, 0], rot: [0, Math.PI / 2, 0] });
  sp.kit.add(xCyl(.2, 1.3), { ...K.chrome });
  for (const dx of [-.62, .62]) part(c, trapezoid(.12, 1.2, .3, 1.2), WI_W - .65 + dx, 2.56, 1.72, K.lime, { rot: [0, Math.PI / 2, 0] });
  // Wire feeding from the spool across the bay mouth to the motor's terminal box (overhead, > 6 m).

  // Entry beacons.
  for (const [u, v] of [[W - .2, .35]]) {
    tube(c, .08, 2.2, u, 1.1, v, 'y', K.ink);
    glowGeo(c, new THREE.SphereGeometry(.24, 12, 8), u, 2.4, v, LIME_GLOW);
  }
}

function haloSprite() {
  return cachedTex('halo:soft', () => {
    const { c, g } = canvas2d(128, 128), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return canvasTex(c);
  });
}

// Registered in FACTORY_PIECES (factory.js).
export const winderHall = machine('Motor & Coil Plant', 'winder', 6, 5, '#8fbf4a', winderTerrain, winderGrind,
  { u0: -.25, u1: WI_W + .25, v0: -.25, v1: WI_D + .25, y0: -.2, y1: 9.0 }, buildWinder,
  { vert: true, ramp: true, intakeU: (WI_QU0 + WI_QU1) / 2, blurb: '12×10 m Giant Motor Housing: GRAB out of the 3.2 m vert quarter-pipe through the halo to deposit WIRE + GEAR → MOTOR.', labelY: 12.0, labelW: 5.4 });
