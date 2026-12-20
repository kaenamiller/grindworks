// drawer hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { nextInkId, chamferBox, extrude, trapezoid } from '../geometry.js';

import {
  INK, HAZARD_AMBER, DG, canvas2d, canvasTex, cachedTex, COPPER,
  slab, bank, path, machine, hallZone, kindOf, L, part, box, cbox, tube, ring, glow, glowGeo, mover, hazard, flat,
  spanMatrix, Y_UP, manualRunway, booth, beacon, RUNWAY_BELT,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 6. WIRE DRAW MILL — 5×4 cells (10 m × 8 m, ~9.5 m tall)   [MANUAL hall]
//    "Pay-Off Reel & Capstan Tower": a giant copper pay-off reel and a stacked capstan drum tower
//    on a teal lattice frame (left), three glowing copper draw-die arches straddling a wide raised
//    manual runway, a cream die-house tunnel at the front mouth, bright copper wire strands running
//    overhead through the dies to a huge take-up spool on a cream A-frame (right). Low ledge alongside.
//      u 0–2.4   machine bed: pay-off reel (front) + capstan tower (back), teal lattice towers
//      u 2.4–6.3 raised manual runway deck; die arches at v 2.0/3.25/4.5, die-house tunnel v 5.3–7.7
//      u 6.3–7.04 low skate ledge (grind at u=7 grid line)    u 7.9–10  take-up spool + level-wind tower
// ---------------------------------------------------------------------------------------------
const DR_W = 5 * CELL, DR_D = 4 * CELL, DR_C = 4.6;          // runway centre line (u)
const WY = 6.45;                                              // overhead wire height (through the dies)
const ARCH_V = [3.0, 4.4, 5.8], ARCH_A = 1.31, ARCH_T = .34, ARCH_LEG = 5.0, DECK = .28; // right face DR_C+A+T = 6.25, ≥0.75 m from the u=7 lip
const HS_V0 = .3, HS_V1 = 1.9, HS_U0 = 2.45, HS_IN0 = 2.85, HS_IN1 = DR_C + ARCH_A, HS_U1 = 6.25, HS_TOP = 4.6, HS_MOUTH = 4.0, HS_CH = .5;
const REEL = [1.25, 4.2, 5.6], CAP = [1.25, 1.5], SPOOL = [8.9, WY - 1.45, 5.0];
const S1 = [4.1, 1.1], S2 = [5.1, 6.75], S3 = [9.4, 7.4], S3C = [9.78, 7.4];      // horizontal guide sheaves (u, v), r .5
const LEDGE = [6.3, 7.04, .55];                         // grind lip at u=7.0 (LEDGE[1] - .04)
const DRK = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 }, concrete: { color: '#d8cdb6' },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 }, slateDeep: { color: '#5b6d8b' },
  steel: { color: '#4f5a6c' }, steelRiv: { color: '#606b7e', trim: 'rivets', scale: .5 }, louver: { color: '#4f5a6c', trim: 'louver', scale: .5 },
  liner: { color: '#262b36' }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 }, amber: { color: HAZARD_AMBER },
  teal: { color: '#2fbfa5' }, tealDeep: { color: '#1f8f7c' },
  copper: { color: COPPER }, copperDark: { color: '#b4622c' }, copperLit: { color: '#ffb46a', glow: .5 },
};
const hidden = s => ({ ...s, hidden: true }); // physics-only surface; bespoke geometry draws it

const drawerTerrain = [
  hidden(slab(0, .3, 2.4, DR_D - .3, .9)),                                   // left machine plinth
  hidden(slab(.1, .3, 2.4, 2.7, 8.85)),                                      // capstan drum tower
  hidden(slab(.1, 2.95, 2.35, 3.55, 8.3)),                                   // lattice tower behind the reel
  hidden(slab(.4, 3.65, 2.1, 7.55, 4.2)),                                    // pay-off reel + cradle
  hidden(slab(HS_U0, HS_V0, HS_IN0, HS_V1, HS_TOP)),                         // die-house left wall
  hidden(slab(HS_IN1, HS_V0, HS_U1, HS_V1, HS_TOP)),                         // die-house right wall (outer face 6.25)
  ...ARCH_V.flatMap(v => [
    hidden(slab(DR_C - ARCH_A - ARCH_T, v - .35, DR_C - ARCH_A, v + .35, ARCH_LEG)),
    hidden(slab(DR_C + ARCH_A, v - .35, DR_C + ARCH_A + ARCH_T, v + .35, ARCH_LEG)),
  ]),
  bank(2.4, 0, LEDGE[0], DR_D, [[0, 0], [1.1, DECK], [DR_D - 1.1, DECK], [DR_D, 0]], 'corrugated'), // raised manual runway deck
  bank(LEDGE[0], 0, LEDGE[1], DR_D, [[0, 0], [1.0, LEDGE[2]], [DR_D - 1.0, LEDGE[2]], [DR_D, 0]], DRK.concrete), // low ledge
  hidden(slab(7.9, 3.2, DR_W, 6.8, 5.0)),                                    // take-up spool A-frames
  hidden(slab(9.5, 7.1, DR_W, 7.7, 6.2)),
  hidden(slab(8.0, 2.4, 9.8, 3.0, 7.2)),                                     // teal lattice behind the spool                                 // level-wind sheave column
  hidden(slab(8.0, .4, 9.8, 2.2, 2.3)),                                      // control booth
];
const ledgeY = v => Math.min(LEDGE[2], LEDGE[2] * Math.min(v, DR_D - v) / 1.0);
const drawerGrind = [
  path([.25, 1.0, DR_D - 1.0, DR_D - .25].map(v => [LEDGE[1] - .04, v, ledgeY(v)]), 'ledge'),
];

function wireDrawPlate() {
  return cachedTex('plate:WIRE-DRAW', () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#4a5b74'; g.fillRect(6, 6, 500, 116);
    g.fillStyle = '#34435a'; g.fillRect(16, 16, 480, 96);
    g.fillStyle = '#6c809e'; g.fillRect(16, 16, 480, 4);
    for (const [x, y] of [[30, 30], [482, 30], [30, 98], [482, 98]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b8c4d4'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 74px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = INK; g.strokeText('WIRE DRAW', 256, 68, 430);
    g.fillStyle = '#efe6d2'; g.fillText('WIRE DRAW', 256, 68, 430);
    return canvasTex(c);
  });
}

/** Geometry (long axis +Y, unit length) spanning two [u, y, v] points. */
function span(c, geo, a, b, kind, kit = c.kit, ink) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m, ink });
}
function glowSpan(c, r, a, b, color) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  c.glowKit.add(new THREE.CylinderGeometry(r, r, len, 6), { color, glow: 1, matrix: m });
}

/** Teal open-lattice tower: corner posts, girts every `step` m and X-bracing on all four faces. */
function lattice(c, u0, u1, v0, v1, y0, y1, kind = DRK.teal, step = 1.25, faces = [1, 1, 1, 1]) {
  const id = nextInkId(), h = y1 - y0, n = Math.max(1, Math.round(h / step)), s = h / n;
  for (const u of [u0, u1]) for (const v of [v0, v1]) box(c, .17, h, .17, u, y0 + h / 2, v, kind, { ink: id });
  for (let i = 0; i <= n; i++) {
    const y = y0 + i * s;
    for (const v of [v0, v1]) box(c, u1 - u0, .11, .11, (u0 + u1) / 2, y, v, kind, { ink: id });
    for (const u of [u0, u1]) box(c, .11, .11, v1 - v0, u, y, (v0 + v1) / 2, kind, { ink: id });
  }
  const br = () => new THREE.BoxGeometry(.07, 1, .07);
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * s, yb = ya + s;
    if (faces[0]) { span(c, br(), [u0, ya, v0], [u1, yb, v0], DRK.tealDeep, c.kit, id); span(c, br(), [u1, ya, v0], [u0, yb, v0], DRK.tealDeep, c.kit, id); }
    if (faces[1]) { span(c, br(), [u0, ya, v1], [u1, yb, v1], DRK.tealDeep, c.kit, id); span(c, br(), [u1, ya, v1], [u0, yb, v1], DRK.tealDeep, c.kit, id); }
    if (faces[2]) { span(c, br(), [u0, ya, v0], [u0, yb, v1], DRK.tealDeep, c.kit, id); span(c, br(), [u0, ya, v1], [u0, yb, v0], DRK.tealDeep, c.kit, id); }
    if (faces[3]) { span(c, br(), [u1, ya, v0], [u1, yb, v1], DRK.tealDeep, c.kit, id); span(c, br(), [u1, ya, v1], [u1, yb, v0], DRK.tealDeep, c.kit, id); }
  }
}

/** Spinning wire reel about local X: riveted flanges + spokes, copper winding with wound-strand bands. */
function reelKit(kit, R, rw, half, flange = DRK.steelRiv) {
  const X = g => g.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    kit.add(X(new THREE.CylinderGeometry(R, R, .14, 36)), { ...flange, at: [s * half, 0, 0] });
    kit.add(new THREE.TorusGeometry(R - .03, .08, 6, 36).rotateY(Math.PI / 2), { ...DRK.slateDeep, at: [s * (half + .04), 0, 0] });
    kit.add(new THREE.TorusGeometry(R * .55, .06, 6, 28).rotateY(Math.PI / 2), { ...DRK.teal, at: [s * (half + .09), 0, 0] });
    for (let k = 0; k < 6; k++) {
      const sp = new THREE.BoxGeometry(.09, R * 1.9, .2); sp.rotateX(k * Math.PI / 3);
      kit.add(sp, { ...DRK.slate, at: [s * (half + .1), 0, 0] });
    }
    kit.add(X(new THREE.CylinderGeometry(.42, .42, .3, 18)), { ...DRK.teal, at: [s * (half + .18), 0, 0] });
  }
  kit.add(X(new THREE.CylinderGeometry(rw, rw, half * 2 - .12, 36)), { ...DRK.copper });
  for (let x = -half + .14; x < half - .08; x += .15) kit.add(X(new THREE.CylinderGeometry(rw + .018, rw + .018, .035, 36)), { ...DRK.copperDark, at: [x, 0, 0] });
  kit.add(X(new THREE.CylinderGeometry(.16, .16, half * 2 + .7, 12)), { ...DRK.steel });
  kit.add(new THREE.SphereGeometry(.17, 10, 8), { color: DG.cyan, glow: 1, at: [half + .36, 0, 0] });
  kit.add(new THREE.SphereGeometry(.17, 10, 8), { color: DG.cyan, glow: 1, at: [-half - .36, 0, 0] });
}

/** Copper arch "U" section (shape x = u offset, y up from the deck): inner half-width a, thickness t. */
function archShape(a, t, legTop) {
  const s = new THREE.Shape();
  s.moveTo(-a - t, 0); s.lineTo(-a - t, legTop); s.absarc(0, legTop, a + t, Math.PI, 0, true);
  s.lineTo(a + t, 0); s.lineTo(a, 0); s.lineTo(a, legTop); s.absarc(0, legTop, a, 0, Math.PI, false);
  s.lineTo(-a, 0); s.closePath(); return s;
}
/** Die-house section (absolute u, y): outer block with a chamfered drive-through tunnel. */
function houseShape(g0, outer) {
  const a = HS_IN0 - g0, b = HS_IN1 + g0, h = HS_MOUTH + g0, ch = HS_CH + g0 * .4, s = new THREE.Shape();
  const [o0, o1, ot] = outer ?? [a - .32, b + .32, h + .32];
  s.moveTo(o0, 0); s.lineTo(o0, ot); s.lineTo(o1, ot); s.lineTo(o1, 0);
  s.lineTo(b, 0); s.lineTo(b, h - ch); s.lineTo(b - ch, h); s.lineTo(a + ch, h); s.lineTo(a, h - ch); s.lineTo(a, 0);
  s.closePath(); return s;
}

/** Horizontal (axis-y) wire guide sheave that spins while the line runs, on a gunmetal yoke. */
function sheave(c, name, u, v, yBase) {
  cbox(c, .5, WY - .2 - yBase, .5, u, (WY - .2 + yBase) / 2, v, DRK.slateDeep, .08);
  const m = mover(c, name, { kind: 'rotate', axis: 'y', speed: 4.0, idle: 0 }, u, WY, v);
  m.kit.add(new THREE.CylinderGeometry(.5, .5, .1, 28), { ...DRK.slate, at: [0, -.12, 0] });
  m.kit.add(new THREE.CylinderGeometry(.5, .5, .1, 28), { ...DRK.slate, at: [0, .12, 0] });
  m.kit.add(new THREE.CylinderGeometry(.44, .44, .16, 28), { ...DRK.copperDark });
  for (let k = 0; k < 3; k++) m.kit.add(new THREE.BoxGeometry(.85, .06, .1).rotateY(k * Math.PI / 3), { ...DRK.amber, at: [0, .18, 0] });
  m.kit.add(new THREE.CylinderGeometry(.12, .12, .2, 12), { ...DRK.teal, at: [0, .2, 0] });
}

function buildDrawer(c) {
  const W = c.w, D = c.d, K = DRK;
  c.sig = '#ff9a2e'; // hot copper-orange runway chevrons + curb studs (hall colour stays teal for HUD/minimap)

  // ---- RUNWAY: wide raised manual conveyor deck threaded through the whole hall ---------------
  manualRunway(c, drawerTerrain, DR_C, RUNWAY_BELT);
  for (const u of [2.4, LEDGE[0]]) box(c, .06, .2, D - 2.4, u, .14, D / 2, K.hazard); // deck side skirts

  // ---- THREE GLOWING COPPER DRAW-DIE ARCHES straddling the runway ------------------------------
  const legTop = ARCH_LEG - DECK;
  for (const v of ARCH_V) {
    part(c, extrude(archShape(ARCH_A, ARCH_T, legTop), .46), DR_C, DECK, v, K.copper);
    // rolled copper edge bands + glowing inner face + glowing rim lines on both faces
    for (const dv of [-.25, .25]) part(c, extrude(archShape(ARCH_A + ARCH_T - .02, .09, legTop), .06), DR_C, DECK, v + dv, K.copperDark);
    c.glowKit.add(extrude(archShape(ARCH_A - .05, .07, legTop), .3), { color: '#ffa812', glow: 1, at: L(c, DR_C, DECK, v) });
    for (const dv of [-.24, .24]) c.glowKit.add(extrude(archShape(ARCH_A + .03, .06, legTop), .02), { color: '#ffc23a', glow: 1, at: L(c, DR_C, DECK, v + dv) });
    // gunmetal die clamps at the feet + bolted plinths
    for (const s of [-1, 1]) {
      const u = DR_C + s * (ARCH_A + ARCH_T / 2 + .03);
      cbox(c, .44, 1.0, .7, u, DECK + .5, v, K.steelRiv, .08);
      box(c, .5, .1, .76, u, DECK + 1.02, v, K.amber);
      cbox(c, .5, .3, .62, u, legTop * .62 + DECK, v, K.slateDeep, .06);
    }
    // draw die at the crown: the wire strands pass through its glowing orifice
    cbox(c, .9, .62, .72, DR_C, WY - .02, v, K.steelRiv, .1);
    box(c, .96, .1, .78, DR_C, WY + .3, v, K.slateDeep);
    for (const dv of [-.37, .37]) glowGeo(c, new THREE.TorusGeometry(.17, .05, 6, 18), DR_C, WY, v + dv, '#ffc060');
  }

  // ---- DIE-HOUSE: cream beveled tunnel block over the runway mouth ----------------------------
  const HV = (HS_V0 + HS_V1) / 2, HL = HS_V1 - HS_V0;
  part(c, extrude(houseShape(0, [HS_U0, HS_U1, HS_TOP]), HL), 0, 0, HV, K.creamPanel);
  cbox(c, HS_U1 - HS_U0 + .1, .22, HL + .12, (HS_U0 + HS_U1) / 2, HS_TOP + .11, HV, K.slate, .08);
  for (const [v, s] of [[HS_V1, 1], [HS_V0, -1]]) {
    part(c, extrude(houseShape(0, null), .3), 0, 0, v + s * .1, K.slateRiv);           // riveted portal rim
    part(c, extrude(houseShape(0, [HS_IN0 - .12, HS_IN1 + .12, HS_MOUTH + .12]), .34), 0, 0, v + s * .1, K.steel);
    hazard(c, (HS_U0 + HS_U1) / 2, .12, v + s * .03, HS_U1 - HS_U0 - .1, .16, .06);
    for (const u of [HS_U0 + .2, HS_U1 - .2]) cbox(c, .34, .34, .36, u, .17, v + s * .05, K.slateDeep, .06);
  }
  // dark liner + warm copper glow washing the tunnel walls
  for (const [u, s] of [[HS_IN0 + .025, 1], [HS_IN1 - .025, -1]]) {
    box(c, .05, HS_MOUTH - HS_CH, HL - .7, u, (HS_MOUTH - HS_CH) / 2, HV, K.liner);
    glow(c, 'dieWall', u + s * .04, 2.0, HV, .03, 2.6, HL - .9, '#ff9a10');
    for (let v = HS_V0 + .6; v < HS_V1 - .4; v += .7) box(c, .07, 2.8, .1, u + s * .05, 2.2, v, K.steel);
  }
  box(c, HS_IN1 - HS_IN0 - 2 * HS_CH, .05, HL - .7, DR_C, HS_MOUTH - .025, HV, K.liner);
  glow(c, 'dieSlot', DR_C, HS_MOUTH - .06, HV, .6, .03, HL - 1.0, '#ffa040');
  // WIRE DRAW nameplate on the back mouth (the front one hangs across the front arch)
  for (const [v, s] of [[HS_V0, -1]]) {
    cbox(c, 2.85, .74, .1, DR_C, 4.75, v + s * .3, K.slateDeep, .04);
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.65, .62, .04), new THREE.MeshBasicMaterial({ map: wireDrawPlate() }));
    m.position.set(...L(c, DR_C, 4.75, v + s * .37)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  }
  // roof plant: louvered vent boxes + sheave S2 yoke
  cbox(c, 1.0, .6, 1.0, 5.9, HS_TOP + .3, HV, K.louver, .08);
  
  // ---- LEFT: low plinth, giant pay-off reel on a cradle, stacked capstan drum tower --------
  cbox(c, 2.38, .9, D - .6, 1.2, .45, D / 2, K.steelRiv, .1);
  box(c, 2.46, .12, D - .5, 1.2, .9, D / 2, K.slateDeep);
  hazard(c, .0, .55, D / 2, .05, .22, D - .8);
  hazard(c, 1.2, .78, D - .29, 2.3, .16, .05);
  tube(c, .14, 2.2, 1.2, .38, D - .2, 'x', K.steel);
  for (const u of [.3, 1.2, 2.1]) tube(c, .19, .12, u, .38, D - .2, 'x', K.copper);
  cbox(c, 1.5, 1.4, 2.6, 1.25, 1.6, REEL[2], K.steelRiv, .12);             // reel saddle cradle
  for (const s of [-1, 1]) box(c, 1.56, .14, .3, 1.25, 2.2, REEL[2] + s * 1.15, K.amber);
  // teal lattice tower between the capstan and the reel
  lattice(c, .12, 2.3, 3.05, 3.45, .9, 8.3, DRK.teal, 1.25, [0, 0, 1, 1]);
  // reel bearing pedestals
  for (const u of [.2, 2.3]) {
    part(c, trapezoid(.22, 1.4, .6, REEL[1] - .9), u, .9, REEL[2], K.teal, { rot: [0, Math.PI / 2, 0] });
    tube(c, .26, .3, u, REEL[1], REEL[2], 'x', 'rust');
  }
  const reel = mover(c, 'payoffReel', { kind: 'rotate', axis: 'x', speed: -1.6, idle: 0 }, ...REEL);
  reelKit(reel.kit, 1.95, 1.45, .72);
  // Capstan tower: stacked copper drums on a riveted gunmetal base (spins about y)
  const [CU, CV] = CAP;
  part(c, new THREE.CylinderGeometry(1.14, 1.22, 2.1, 28), CU, 1.95, CV, K.steelRiv);
  ring(c, 1.19, .09, CU, 3.0, CV, 'y', K.teal);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + .3; cbox(c, .22, 1.9, .22, CU + Math.cos(a) * 1.2, 1.9, CV + Math.sin(a) * 1.2, K.slateDeep, .04); }
  const cap = mover(c, 'capstan', { kind: 'rotate', axis: 'y', speed: 2.2, idle: 0 }, CU, 0, CV), ck = cap.kit;
  const cyl = (r, y0, y1, k, seg = 28) => ck.add(new THREE.CylinderGeometry(r, r, y1 - y0, seg), { ...k, at: [0, (y0 + y1) / 2, 0] });
  const drums = [[3.05, 4.6, .98], [4.77, 6.1, .96], [6.27, 7.6, .94], [7.77, 8.4, .84]];
  for (const [y0, y1, r] of drums) {
    cyl(r, y0, y1, K.copper);
    for (let y = y0 + .1; y < y1 - .06; y += .16) cyl(r + .016, y, y + .035, K.copperDark);
    cyl(1.14, y1, y1 + .17, K.slateRiv);
  }
  for (let k = 0; k < 8; k++) ck.add(new THREE.BoxGeometry(.12, 5.4, .1), { ...K.slate, at: [Math.cos(k * Math.PI / 4) * 1.12, 5.75, Math.sin(k * Math.PI / 4) * 1.12], rot: [0, -k * Math.PI / 4, 0] });
  cyl(1.06, 8.4, 8.85, K.steelRiv);
  ck.add(new THREE.CylinderGeometry(.6, .9, .5, 24), { ...K.slate, at: [0, 9.1, 0] });
  ck.add(new THREE.CylinderGeometry(.24, .24, .5, 12), { ...K.teal, at: [0, 9.55, 0] });
  for (let k = 0; k < 4; k++) ck.add(new THREE.BoxGeometry(2.0, .08, .14).rotateY(k * Math.PI / 4), { ...K.amber, at: [0, 8.89, 0] });
  beacon(c, .3, 8.42, 7.8, .9, DG.cyan);

  // ---- RIGHT: take-up spool on cream A-frames, level-wind sheave tower, control booth -------
  const [SU, SY, SV] = SPOOL;
  for (const u of [8.0, 9.8]) {
    part(c, trapezoid(.26, 3.5, 1.05, SY + .45), u, 0, SV, K.creamPanel, { rot: [0, Math.PI / 2, 0] });
    part(c, trapezoid(.16, 3.66, 1.2, SY + .53), u, 0, SV, K.amber, { rot: [0, Math.PI / 2, 0] });
    const s = u < SU ? -1 : 1;
    box(c, .04, 1.4, .7, u + s * .15, .72, SV, K.liner);                // service door
    hazard(c, u + s * .15, .14, SV - 1.15, .04, .26, .9);
    hazard(c, u + s * .15, .14, SV + 1.15, .04, .26, .9);
    tube(c, .3, .34, u, SY, SV, 'x', K.slateDeep);
  }
  cbox(c, 1.5, 2.6, 2.4, SU, 1.3, SV, K.steelRiv, .12);                // drive housing under the spool
  hazard(c, SU, 2.5, SV + 1.22, 1.4, .2, .05);
  const spool = mover(c, 'takeupSpool', { kind: 'rotate', axis: 'x', speed: 1.4, idle: 0 }, SU, SY, SV);
  reelKit(spool.kit, 1.95, 1.45, .66, K.slateRiv);
  cbox(c, .4, WY - .45, .4, S3C[0], (WY - .45) / 2, S3C[1], K.teal, .06);  // level-wind column on the outer edge
  for (let y = 1.2; y < WY - .6; y += 1.4) box(c, .48, .1, .48, S3C[0], y, S3C[1], K.amber);
  cbox(c, .4, .2, .56, S3C[0], .1, S3C[1], K.slateDeep, .06);
  for (const s of [-1, 1]) span(c, new THREE.BoxGeometry(.09, 1, .09), [S3C[0], .2, S3C[1] + s * .26], [S3C[0], 2.4, S3C[1]], K.tealDeep);
  box(c, .5, .2, .3, (S3[0] + S3C[0]) / 2 + .05, WY - .62, S3[1], K.slateDeep);
  lattice(c, 8.1, 9.7, 2.45, 2.95, 0, 7.2, K.teal, 1.2, [0, 0, 1, 1]);
  box(c, 1.8, .26, .7, 8.9, 7.2, 2.7, K.teal);
  beacon(c, 9.6, 7.33, 2.7, .7, DG.cyan);
  booth(c, 8.9, 0, 1.3, 1.8, 2.3, 1.8);
  hazard(c, 8.9, .1, 2.22, 1.7, .2, .05);

  // ---- FRONT GANTRY carrying sheave S2 over the runway mouth; S1 rides the die-house roof ---
  sheave(c, 'sheaveS1', S1[0], S1[1], HS_TOP + .2);
  const fv = ARCH_V.at(-1);
  span(c, new THREE.BoxGeometry(.3, 1, .26), [DR_C, WY - .5, fv + .3], [S2[0], WY - .5, S2[1]], K.slateDeep);
  sheave(c, 'sheaveS2', S2[0], S2[1], WY - .65);
  // WIRE DRAW header plaque slung across the front arch (4.8 m clear above the deck)
  cbox(c, 3.0, .78, .16, DR_C, 5.2, fv + .32, K.slateDeep, .05);
  for (const s of [-1, 1]) box(c, .12, .5, .12, DR_C + s * 1.3, 5.75, fv + .3, K.steel);
  const hp = new THREE.Mesh(new THREE.BoxGeometry(2.8, .64, .04), new THREE.MeshBasicMaterial({ map: wireDrawPlate() }));
  hp.position.set(...L(c, DR_C, 5.2, fv + .42)); flat(hp); hp.userData.ownedMaterial = true; c.root.add(hp);
  sheave(c, 'sheaveS3', S3[0], S3[1], WY - .7);

  // ---- BRIGHT COPPER WIRE STRANDS: reel → capstan → S1 → dies → S2 → S3 → spool -----------
  const RT = REEL[1] + 1.45;
  for (const dy of [-.13, -.045, .045, .13]) glowSpan(c, .028, [REEL[0], RT + dy, REEL[2]], [CU - .97, RT + dy, CV + .2], '#ffa95c');
  const route = [
    [CU, CV - .96], [S1[0], S1[1] - .5], null,                           // capstan → S1
    [S1[0] + .5, S1[1]], [S2[0] - .5, S2[1]], null,                      // straight through the three dies
    [S2[0], S2[1] + .5], [S3[0], S3[1] + .5], null,                      // across to the level-wind sheave
    [S3[0] - .5, S3[1]], [S3[0] - .5, SV],                                       // down onto the take-up spool
  ];
  const strands = [-.13, -.045, .045, .13];
  for (let k = 0; k + 1 < route.length; k++) {
    const a = route[k], b = route[k + 1]; if (!a || !b) continue;
    for (const dy of strands) glowSpan(c, .028, [a[0], WY + dy, a[1]], [b[0], WY + dy, b[1]], '#ffa95c');
  }
}

// Registered in FACTORY_PIECES (factory.js).
export const drawerHall = machine('Wire Draw Mill', 'drawer', 5, 4, '#2fbfa5', drawerTerrain, drawerGrind, hallZone(5, 4), buildDrawer,
  { intakeU: DR_C, blurb: '10×8 m Pay-Off Reel & Capstan Tower: MANUAL the raised copper runway through the three glowing draw-die arches to deposit COPPER → WIRE. Grind the low ledge alongside.', labelY: 10.8, labelW: 5.4 });
