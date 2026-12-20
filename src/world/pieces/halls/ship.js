// ship hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL, LEDGE_Y, RAIL_Y, ITEMS } from '../../../config.js';
import { neon, toon } from '../../../render/toon.js';
import { Kit, packKit, kitMaterial, kitGlowMaterial, nextInkId, chamferBox, tiers, lathe, sweep, helix, iBeam, trapezoid, extrude, bladeRing } from '../geometry.js';

import {
  INK, CHROME, GUN, GUN_DEEP, GUN_LIGHT, HAZARD_AMBER, CREAM, DG,
  signAtlases, PALETTES, canvas2d, canvasTex, texCache, cachedTex, luma, plateTexture,
  chevronTexture, glowMats, glowDecal, clamp, path, slab, bank, top,
  terrainHeight, hallZone, machine, COPPER, GLASS, kindCache, kinds, kindOf,
  L, AXIS_ROT, part, box, cbox, tube, ring, glow,
  glowGeo, mover, rotor, hazard, sign, flat, col, truss,
  booth, beacon, smokestack, visualRailV, pipeRunV, BELT_TILE, SIG_ABOVE, sigColor,
  profileAlong, centerRail, beltTexture, _sq, _sv, _sd, _ss, Y_UP,
  Z_FWD, spanMatrix, pathLength, pointAt, signatureRail, conveyorBelt, tunnelSignature, fieldSurface,
  steps, manualRunway, GAP_LIP, GAP_SPAN, GAP_TOE, GAP_FACE, gapProfile, flipGap,
  portalBridge, wingFacade, rollerBank, surfaceMesh, atlasSigns, buildMachine, haloTexture, RUNWAY_DECK,
  RUNWAY_RAMP, RUNWAY_BELT,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 2. DISPATCH TERMINAL — "Container Gantry Terminal" — 5×7 cells (10 m × 14 m, ~13 m tall)
//    u 3.5–6.5   ONE 14 m raised roller-conveyor dock deck (banked entry + exit) with a single
//                glowing center grind rail riding its full length at u = 5 (a cell middle).
//    u ≈ 1.1     dispatch control tower (left wall)
//    v 0.1–1.4   DISPATCH scanner portal (cream casing, cyan neon mouth, amber scan glow)
//    v 12.8–13.7 CARGO IN scanner arch (design coords; the hall is turned 180° at build time)
//    v 3.6/7.75/11.9 three riveted freight gantry frames + crane runway; traveling container hoist
//    u ≈ 8.95    container stacks (right wall); tower has cyan cab, radar, sweeping harbor beacon
// ---------------------------------------------------------------------------------------------
const SH_W = 5 * CELL, SH_D = 7 * CELL; // 10m × 14m (odd width → centre rail on a cell middle)
const SH_UC = SH_W / 2;                                           // hall / deck / rail centre line (u = 5)
const SH_D0 = SH_UC - 1.5, SH_D1 = SH_UC + 1.5;                                   // conveyor dock deck span (u)
const SH_DECK = [[0, 0], [1.6, LEDGE_Y], [SH_D - 1.6, LEDGE_Y], [SH_D, 0]];
const SH_GV = [3.6, 7.75, 11.9], SH_CU = [.4, SH_W - .4];        // gantry frame depths · column lines
const SH_GTOP = 9.8, SH_GBEAM = .85, SH_COL = .56;                 // gantry crossbeam top · depth · column size
const SH_PA = [SH_UC - 1.75, SH_UC + 1.75], SH_PH = 5.3, SH_PCH = .7;              // scanner mouth (u0, u1) · height · chamfer
const SH_TU = 1.12, SH_TV = 9.825, SH_PV = 2.25;                    // control tower axis (u, v) · near portal depth
const SH_PO = [SH_UC - 3.15, SH_UC + 3.15], SH_AO = [SH_UC - 2.35, SH_UC + 2.35]; // portal / arch casing outer u
const SH_BU = SH_W - 1.05;                                         // container stack axis (u)
const SHK = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 },
  slateDeep: { color: '#5b6d8b' }, steel: { color: '#4f5a6c' }, steelRiv: { color: '#7c8698', trim: 'rivets', scale: .5 }, girder: { color: '#7c8698', trim: 'rivets', scale: 1 },
  steelDark: { color: '#3d4658' }, tread: { color: '#4f5a6c', trim: 'tread', scale: .5 },
  hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 }, amber: { color: HAZARD_AMBER }, liner: { color: '#262b36' },
  cyan: { color: '#24c8f0' }, scan: { color: '#ff9a3a', glow: 2.2 }, scanDeep: { color: '#c9560e', glow: 1.4 }, scanWall: { color: '#c85a20', glow: .6 },
};
const SH_BOX = ['#24c8f0', '#e0583a', '#e8a23a', '#2f9c8f', '#3f62a8', '#6a9a5a', '#c9b48a', '#c8443c'];
const hidden = s => ({ ...s, hidden: true }); // physics-only surface; bespoke geometry draws it
// The hall is authored in "design" coords (DISPATCH portal near v = 0) and then turned 180° so the
// DISPATCH portal faces +v (the sunlit hero side). FL = hidden physics slab in the turned frame.
const FL = (u0, v0, u1, v1, h) => hidden(slab(SH_W - u1, SH_D - v1, SH_W - u0, SH_D - v0, h));
/** Turn every authored part 180° about the hall centre (kits, signs, belts, rollers, movers). */
function shTurn(c) {
  const m = new THREE.Matrix4().makeRotationY(Math.PI);
  for (const k of [c.kit, c.glowKit, c.railKit]) for (const g of k.parts) g.applyMatrix4(m);
  for (const ch of [...c.root.children]) {
    if (ch === c.body) continue;
    ch.applyMatrix4(m);
    const mm = ch.userData.machineMotion;
    if (mm?.kind === 'stroke') { mm.base = ch.position[mm.axis]; mm.travel = -mm.travel; }
  }
}
const shipTerrain = [
  // ONE 12 m roller-conveyor dock deck (banked entry + exit, skateable and grindable)
  bank(SH_D0, 0, SH_D1, SH_D, SH_DECK, SHK.steel),
  // DISPATCH scanner portal casing (near) + outbound scanner arch (far)
  FL(SH_PO[0], SH_PV - .65, SH_PA[0], SH_PV + .65, 6.4), FL(SH_PA[1], SH_PV - .65, SH_PO[1], SH_PV + .65, 6.4),
  FL(SH_AO[0], SH_D - 1.2, SH_PA[0], SH_D - .3, 6.2), FL(SH_PA[1], SH_D - 1.2, SH_AO[1], SH_D - .3, 6.2),
  // Gantry columns
  ...SH_GV.flatMap(v => SH_CU.map(u => FL(u - SH_COL / 2, v - SH_COL / 2, u + SH_COL / 2, v + SH_COL / 2, SH_GTOP))),
  // Dispatch control tower base
  FL(SH_TU - .85, SH_TV - .85, SH_TU + .85, SH_TV + .85, 10.9),
  // Container stacks (skateable box tops)
  FL(SH_BU - 1, 4.175, SH_BU + 1, 7.175, 2.5), FL(SH_BU - .8, 4.775, SH_BU + .8, 6.575, 3.75),
  FL(SH_BU - 1, 8.325, SH_BU + 1, 11.325, 2.5),
];
const shipGrind = [
  // The ONE 12 m glowing center dispatch rail down the conveyor dock
  centerRail(shipTerrain, SH_UC, SH_D),
];

function shipPlateTexture(text) {
  return cachedTex(`plate:SHIP-${text}`, () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#4a5b74'; g.fillRect(6, 6, 500, 116);
    g.fillStyle = '#34435a'; g.fillRect(16, 16, 480, 96);
    g.fillStyle = '#6c809e'; g.fillRect(16, 16, 480, 4);
    for (const [x, y] of [[30, 30], [482, 30], [30, 98], [482, 98]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b8c4d4'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 76px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = INK; g.strokeText(text, 256, 68, 420);
    g.fillStyle = '#efe6d2'; g.fillText(text, 256, 68, 420);
    return canvasTex(c);
  });
}
/** Geometry `geo` (long axis +Y) spanning two [u, y, v] points. */
function shSpan(c, geo, a, b, kind, kit = c.kit) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Octagonal-top scanner mouth outline grown by `g`, open polyline from left foot to right foot. */
function shMouth(g = 0, y0 = 0) {
  const a = SH_PA[0] - g, b = SH_PA[1] + g, h = SH_PH + g, ch = SH_PCH + g * .4;
  return [[a, y0], [a, h - ch], [a + ch, h], [b - ch, h], [b, h - ch], [b, y0]];
}
/** Band between mouth grown by gIn and an outer (grown mouth, or [u0, u1, top] rectangle with chamfered top corners). */
function shArch(gIn, outer) {
  const inner = shMouth(gIn), s = new THREE.Shape();
  const out = Array.isArray(outer)
    ? [[outer[0], 0], [outer[0], outer[2] - outer[3]], [outer[0] + outer[3], outer[2]], [outer[1] - outer[3], outer[2]], [outer[1], outer[2] - outer[3]], [outer[1], 0]]
    : shMouth(outer);
  s.moveTo(...out[0]); for (const q of out.slice(1)) s.lineTo(...q);
  for (const q of inner.slice().reverse()) s.lineTo(...q);
  s.closePath(); return s;
}
/** Neon tube tracing the scanner mouth at depth v. */
function shNeon(c, v, g, r, color, y0 = .25) {
  const pts = shMouth(g, y0).map(([u, y]) => L(c, u, y, v));
  c.glowKit.add(sweep(pts, r, 6), { color, glow: 1 });
}
/** Ribbed shipping container (length along u when `alongU`, else along v), bottom at y. */
function shContainer(c, u, y, v, len, color, alongU = false, h = 1.25, w = 2.0, kit = null, local = false) {
  const lu = alongU ? len : w, lv = alongU ? w : len, o = kit ? { kit, local } : {};
  const id = nextInkId();
  part(c, new THREE.BoxGeometry(lu - .1, h - .12, lv - .1), u, y + h / 2, v, { color, trim: 'ribs', scale: .5 }, { ...o, ink: id });
  const frame = { color: new THREE.Color(color).multiplyScalar(.62).getStyle() };
  for (const yy of [y + .05, y + h - .05]) part(c, new THREE.BoxGeometry(lu, .1, lv), u, yy, v, frame, { ...o, ink: id });
  for (const du of [-1, 1]) for (const dv of [-1, 1]) part(c, new THREE.BoxGeometry(.12, h, .12), u + du * (lu / 2 - .06), y + h / 2, v + dv * (lv / 2 - .06), frame, { ...o, ink: id });
  // Door-end locking bars
  const endU = alongU ? u + lu / 2 - .02 : u, endV = alongU ? v : v + lv / 2 - .02;
  for (const k of [-.3, -.1, .1, .3]) {
    const off = k * (alongU ? lv : lu);
    part(c, new THREE.BoxGeometry(alongU ? .05 : .04, h - .3, alongU ? .04 : .05), endU + (alongU ? 0 : off), y + h / 2, endV + (alongU ? off : 0), frame, { ...o, ink: id });
  }
}

function buildShip(c) {
  const W = c.w, D = c.d, K = SHK, UC = SH_UC;
  c.sig = '#3fdcff';
  const deckY = v => top({ profile: SH_DECK }, v);

  // ---- SKATE FEATURE: ONE long raised roller-conveyor dock deck ---------------------------------
  tunnelSignature(c, shipGrind[0], .9, shipTerrain);
  for (const [u0, u1] of [[SH_D0 + .12, UC - .58], [UC + .58, SH_D1 - .12]]) rollerBank(c, u0, u1, 1.75, D - 1.75, LEDGE_Y);
  // Deck coping: amber-capped steel curbs on the flat + glowing amber ramp edge lines
  for (const s of [-1, 1]) {
    const u = UC + s * 1.47;
    for (let k = 1; k < SH_DECK.length; k++) {
      const [v0, h0] = SH_DECK[k - 1], [v1, h1] = SH_DECK[k];
      shSpan(c, new THREE.BoxGeometry(.06, 1, .1), [u, h0 + .02, v0], [u, h1 + .02, v1], K.amber);
    }
    // ramp inset light bars
    for (const [a, b] of [[.15, 1.45], [D - 1.45, D - .15]]) {
      const uu = UC + s * 1.1, ha = deckY(a), hb = deckY(b);
      shSpan(c, new THREE.BoxGeometry(.12, 1, .05), [uu, ha + .02, a], [uu, hb + .02, b], { color: HAZARD_AMBER, glow: 1.2 });
    }
    // Side skirt: dark recessed band + support legs + hazard foot stripe
    const fu = s < 0 ? SH_D0 - .03 : SH_D1 + .03;
    box(c, .04, .42, D - 3.4, fu, .45, D / 2, K.liner);
    for (let v = 1.9; v <= D - 1.85; v += 1.4) box(c, .12, LEDGE_Y - .06, .16, fu + s * .04, (LEDGE_Y - .06) / 2, v, K.slateDeep);
    box(c, .06, .14, D - 3.3, fu + s * .03, LEDGE_Y - .06, D / 2, K.slate);
  }

  // ---- DISPATCH scanner portal (near, v 0.1–1.4) ----------------------------------------------
  const PV = SH_PV, PD = 1.3, PO = [...SH_PO, 6.4, .6];
  part(c, extrude(shArch(0, PO), PD), 0, 0, PV, K.cream);
  cbox(c, PO[1] - PO[0] - 1.0, .2, PD + .1, W / 2, PO[2] + .1, PV, K.slate, .08);           // roof cornice
  for (const v of [PV - PD / 2 - .04, PV + PD / 2 + .04]) {
    part(c, extrude(shArch(0, .25), .14), 0, 0, v, K.slateRiv);                        // riveted mouth frame
    part(c, extrude(shArch(-.01, .08), .2), 0, 0, v, K.steel);
    shNeon(c, v + (v < PV ? -.08 : .08), .16, .065, DG.cyan);
    for (const u of [UC - 2.55, UC + 2.55]) hazard(c, u, .3, v + (v < PV ? -.03 : .03), .6, .5, .06); // hazard feet
  }
  // Scanner tunnel: dark liner + warm amber scan glow + ceiling scan bar
  for (const [u, s] of [[SH_PA[0] + .025, 1], [SH_PA[1] - .025, -1]]) {
    box(c, .05, SH_PH - SH_PCH - .2, PD - .1, u, (SH_PH - SH_PCH) / 2 + .1, PV, K.liner);
    box(c, .03, 3.6, PD - .35, u + s * .035, 2.5, PV, K.scanWall);
    for (const dv of [-.32, 0, .32]) glow(c, 'scanStrip', u + s * .055, 2.5, PV + dv, .03, 3.3, .07, K.scan.color);
    glow(c, 'scanLine', u + s * .06, 1.35, PV, .03, .06, PD - .4, '#ffd27a');
    shSpan(c, new THREE.BoxGeometry(.05, 1, PD - .1), [u, SH_PH - SH_PCH, PV], [u + s * SH_PCH, SH_PH - .03, PV], K.liner);
  }
  box(c, SH_PA[1] - SH_PA[0] - 2 * SH_PCH, .05, PD - .1, UC, SH_PH - .025, PV, K.liner);
  glow(c, 'scanBar', UC, SH_PH - .07, PV, SH_PA[1] - SH_PA[0] - 1.6, .04, .16, K.scan.color);
  // DISPATCH nameplate on a bolted slate backer
  for (const s of [-1, 1]) {
    const v = PV + s * PD / 2;
    cbox(c, 3.3, .8, .1, UC, 5.98, v + s * .05, K.slateDeep, .04);
    const m = new THREE.Mesh(new THREE.BoxGeometry(3.1, .68, .04), new THREE.MeshBasicMaterial({ map: shipPlateTexture('DISPATCH') }));
    m.position.set(...L(c, UC, 5.98, v + s * .12)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  }
  // Scanner status lamps on the portal shoulders
  for (const u of [PO[0] + .6, PO[1] - .6]) for (const s of [-1, 1]) {
    const v = PV + s * (PD / 2 + .02);
    box(c, .5, .3, .05, u, 5.0, v, K.liner);
    glow(c, 'scanLamp', u, 5.0, v + s * .03, .36, .16, .02, DG.cyan);
  }

  // ---- CARGO IN scanner arch (far, v D-1.2..D-.3) ----------------------------------------------
  const AV = SH_D - .75, AD = .9, AO = [...SH_AO, 6.2, .8];
  part(c, extrude(shArch(0, AO), AD), 0, 0, AV, K.cream);
  cbox(c, AO[1] - AO[0] - 1.6, .18, AD + .1, W / 2, AO[2] + .09, AV, K.slate, .08);
  for (const v of [AV - AD / 2 - .04, AV + AD / 2 + .04]) {
    part(c, extrude(shArch(0, .26), .12), 0, 0, v, K.slateRiv);
    shNeon(c, v + (v < AV ? -.07 : .07), .14, .06, DG.cyan);
  }
  for (const [u, s] of [[SH_PA[0] + .025, 1], [SH_PA[1] - .025, -1]]) {
    box(c, .05, SH_PH - SH_PCH - .2, AD - .1, u, (SH_PH - SH_PCH) / 2 + .1, AV, K.liner);
    glow(c, 'scanWall', u + s * .04, 2.4, AV, .03, 3.2, .3, DG.cyan);
  }
  for (const [v, s] of [[AV + AD / 2 + .12, 1], [AV - AD / 2 - .12, -1]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.1, .5, .04), new THREE.MeshBasicMaterial({ map: shipPlateTexture('CARGO IN') }));
    m.position.set(...L(c, UC, 5.85, v)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  }

  // ---- THREE riveted freight gantry frames + crane runway -------------------------------------
  const CB = SH_GTOP - SH_GBEAM; // crossbeam underside
  for (const gv of SH_GV) {
    const id = nextInkId();
    for (const u of SH_CU) {
      cbox(c, SH_COL, CB, SH_COL, u, CB / 2, gv, K.girder, .05, { ink: id });
      cbox(c, SH_COL + .3, .22, SH_COL + .3, u, .11, gv, K.steelDark, .08);
      box(c, SH_COL + .04, .5, SH_COL + .04, u, .48, gv, K.hazard);
      for (const y of [2.6, 5.4]) box(c, SH_COL + .06, .1, SH_COL + .06, u, y, gv, K.steel, { ink: id });
    }
    cbox(c, W + .3, SH_GBEAM, SH_COL + .06, W / 2, SH_GTOP - SH_GBEAM / 2, gv, K.girder, .05, { ink: id });
    box(c, W - .02, .12, SH_COL + .06, W / 2, SH_GTOP + .06, gv, K.steel);
    box(c, W - 1.0, .1, SH_COL + .02, W / 2, CB - .05, gv, K.steelDark);
    // Knee braces at the inner corners
    for (const s of [-1, 1]) {
      const u0 = W / 2 + s * (W / 2 - .45 - SH_COL / 2);
      shSpan(c, new THREE.BoxGeometry(.32, 1, .42), [u0, CB - 1.35, gv], [u0 - s * 1.35, CB, gv], K.steelRiv);
    }
  }
  // Longitudinal top ties along both column lines (right tie frames into the control tower)
  for (const u of SH_CU) {
    const segs = u < W / 2 ? [[SH_GV[0], SH_TV - .6], [SH_TV + .6, SH_GV[2]]] : [[SH_GV[0], SH_GV[2]]];
    for (const [a, b] of segs) {
      cbox(c, .5, .55, b - a, u, SH_GTOP - .3, (a + b) / 2, K.steelRiv, .05);
      box(c, .54, .06, b - a, u, SH_GTOP + .02, (a + b) / 2, K.steel);
    }
  }
  // Crane runway: twin I-beam tracks hung under the crossbeams
  const RU = [UC - 1.7, UC + 1.7], RY = CB - .45;
  for (const u of RU) {
    part(c, iBeam(SH_GV[2] - SH_GV[0] + .5, .42, .34, .07), u, RY, (SH_GV[0] + SH_GV[2]) / 2, K.slateDeep);
    for (const gv of SH_GV) box(c, .16, .3, .3, u, CB - .12, gv, K.steel);
    glow(c, 'runwayLamp', u, RY - .24, (SH_GV[0] + SH_GV[2]) / 2, .04, .03, SH_GV[2] - SH_GV[0] - .4, DG.cyan);
  }
  // Traveling container hoist: trolley between the runway tracks, spreader + cyan container
  const HV0 = 4.4, HV1 = 11.1;
  const hoist = mover(c, 'hoist', { kind: 'stroke', axis: 'z', travel: HV1 - HV0, speed: .55 }, UC, 0, HV0), hk = hoist.kit;
  hk.add(chamferBox(RU[1] - RU[0] - .3, .38, 1.3, .06), { ...K.hazard, at: [0, RY, 0] });
  hk.add(chamferBox(1.5, .55, .9, .06), { ...K.steelRiv, at: [0, RY - .4, 0] });
  for (const s of [-1, 1]) for (const dv of [-.45, .45]) hk.add(new THREE.CylinderGeometry(.12, .12, .1, 12).rotateZ(Math.PI / 2), { ...K.steelDark, at: [s * (RU[1] - RU[0] - .3) / 2, RY + .12, dv] });
  const SY = 7.35; // spreader centre
  for (const dx of [-.55, .55]) for (const dz of [-.18, .18]) hk.add(new THREE.CylinderGeometry(.025, .025, RY - .65 - SY, 6), { ...c.kinds.chrome, at: [dx, (RY - .65 + SY) / 2, dz] });
  hk.add(chamferBox(2.9, .2, 1.35, .05), { ...K.amber, at: [0, SY, 0] });
  hk.add(new THREE.BoxGeometry(1.5, .22, .5), { ...K.steel, at: [0, SY + .2, 0] });
  for (const dx of [-1.35, 1.35]) hk.add(new THREE.BoxGeometry(.1, .3, 1.3), { ...K.steelDark, at: [dx, SY - .2, 0] });
  shContainer(c, 0, SY - 1.32, 0, 2.7, '#24c8f0', true, 1.25, 1.3, hk, true);
  hk.add(new THREE.BoxGeometry(2.66, .06, 1.26), { color: '#7ff0ff', glow: 1.6, at: [0, SY - 1.34, 0] });

  // ---- Dispatch control tower + radar + sweeping harbor beacon --------------------------------
  const TU = SH_TU, TV = SH_TV, oct = (rt, rb, h) => new THREE.CylinderGeometry(rt, rb, h, 8).rotateY(Math.PI / 8);
  part(c, oct(1.12, 1.15, .35), TU, .175, TV, K.slateDeep);
  part(c, oct(.8, 1.02, 10.55), TU, .35 + 5.275, TV, K.creamPanel);
  part(c, oct(1.06, 1.06, .35), TU, .55, TV, K.hazard);
  part(c, oct(.86, .86, .3), TU, 10.45, TV, K.hazard);
  part(c, oct(1.1, 1.1, .62), TU, SH_GTOP - .3, TV, K.steelRiv); // tie collar
  // Glowing vertical cyan slot windows (front + side)
  for (const [du, dv, ry] of [[0, -1, 0], [-1, 0, Math.PI / 2]]) {
    const r = .855;
    part(c, new THREE.BoxGeometry(.4, 5.2, .06), TU + du * r, 5.4, TV + dv * r, K.liner, { rot: [0, ry, 0] });
    glowGeo(c, new THREE.BoxGeometry(.24, 4.9, .04), TU + du * (r + .03), 5.4, TV + dv * (r + .03), DG.cyan, [0, ry, 0]);
  }
  box(c, .8, 1.5, .06, TU, .75 + .4, TV - 1.04, K.liner); // service door
  box(c, .94, .1, .08, TU, 1.95, TV - 1.06, K.slate);
  // Cab: overhanging deck ring, flared cyan glazing, white frame, slate roof
  const CY = 10.9;
  part(c, oct(1.3, 1.0, .35), TU, CY + .175, TV, K.slate);
  part(c, oct(1.26, 1.26, .12), TU, CY + .41, TV, K.steel);
  const cabH = 1.35, cab = oct(1.3, 1.08, cabH);
  part(c, oct(1.24, 1.03, cabH), TU, CY + .47 + cabH / 2, TV, K.liner);
  glowGeo(c, cab, TU, CY + .47 + cabH / 2, TV, '#1bb8d8');
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    shSpan(c, new THREE.BoxGeometry(.09, 1, .09), [TU + ca * 1.1, CY + .47, TV + sa * 1.1], [TU + ca * 1.33, CY + .47 + cabH, TV + sa * 1.33], K.cream);
  }
  part(c, oct(1.42, 1.38, .2), TU, CY + .55 + cabH, TV, K.cream);
  part(c, oct(1.5, 1.5, .18), TU, CY + .74 + cabH, TV, K.slateDeep);
  part(c, oct(.8, 1.0, .35), TU, CY + 1.0 + cabH, TV, K.cream);
  part(c, oct(.86, .86, .1), TU, CY + 1.2 + cabH, TV, K.amber);
  const RT = CY + 1.25 + cabH; // roof top ≈ 11.5
  // Rotating radar bar
  const radar = mover(c, 'radar', { kind: 'rotate', axis: 'y', speed: 2.4, idle: .8 }, TU, RT, TV);
  radar.kit.add(new THREE.CylinderGeometry(.1, .14, .5, 10), { ...K.steel, at: [0, .25, 0] });
  radar.kit.add(chamferBox(2.1, .22, .26, .06), { ...K.cream, at: [0, .58, 0] });
  radar.kit.add(new THREE.BoxGeometry(2.0, .08, .04), { ...K.liner, at: [0, .58, -.14] });
  // Antenna mast + sweeping harbor beacon
  tube(c, .05, 1.6, TU + .55, RT + .8, TV + .45, 'y', 'ink');
  for (const [y, w] of [[RT + .7, .5], [RT + 1.2, .3]]) box(c, w, .04, .04, TU + .55, y, TV + .45, 'ink');
  glowGeo(c, new THREE.SphereGeometry(.09, 10, 8), TU + .55, RT + 1.65, TV + .45, '#ff4040');
  cbox(c, .5, .14, .5, TU - .45, RT + .07, TV - .4, K.steel, .05);
  glowGeo(c, new THREE.CylinderGeometry(.2, .2, .32, 12), TU - .45, RT + .3, TV - .4, DG.warm);
  const sweepLamp = mover(c, 'beaconSweep', { kind: 'rotate', axis: 'y', speed: 3, idle: 1 }, TU - .45, RT + .3, TV - .4);
  for (const s of [-1, 1]) sweepLamp.kit.add(new THREE.ConeGeometry(.16, .9, 10), { color: DG.warm, glow: 2.2, at: [s * .5, 0, 0], rot: [0, 0, -s * Math.PI / 2] });

  // ---- Container stacks beside the dock ------------------------------------------------------
  shContainer(c, SH_BU, 0, 5.675, 3.0, SH_BOX[1]);
  shContainer(c, SH_BU, 1.25, 5.675, 3.0, SH_BOX[4]);
  shContainer(c, SH_BU, 2.5, 5.675, 1.8, SH_BOX[2], false, 1.25, 1.6);
  shContainer(c, SH_BU, 0, 9.825, 3.0, SH_BOX[3]);
  shContainer(c, SH_BU, 1.25, 9.825, 3.0, SH_BOX[0]);
  shTurn(c);
}

// Registered in FACTORY_PIECES (factory.js).
export const ledgeHall = machine('Dispatch Terminal', 'ship', 5, 7, '#24c8f0', shipTerrain, shipGrind, hallZone(5, 7), buildShip,
  // fixed: world-owned — two stand on the map (MAP.statics: Harbor Pier + NW Freight Station); it is not in the build crate.
  { fixed: true, blurb: '10×14 m Container Gantry Terminal: grind the one long 14 m glowing dock rail through the scanners to ship your entire bag!', labelY: 14.6, labelW: 6.8 });
