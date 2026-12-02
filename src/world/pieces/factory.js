// Industrial factory buildings — ground-up monumental skate-factory architecture.
// Every interactive building is a substantial multi-cell industrial hall (8–12 m footprint,
// 9–12.5 m tall) with bespoke machinery, dark gunmetal + safety-amber visual identity, and
// long built-in skateable rail/pipe/ledge grind lines so factory structures command the plaza.
import * as THREE from 'three';
import { CELL, LEDGE_Y, RAIL_Y, ITEMS } from '../../config.js';
import { neon, toon } from '../../render/toon.js';
import { Kit, packKit, kitMaterial, kitGlowMaterial, nextInkId, chamferBox, tiers, lathe, sweep, helix, iBeam, trapezoid, extrude, bladeRing } from './geometry.js';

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
} from './factory-kit.js';
import { ledgeHall } from './halls/ship.js';
import { pressHall } from './halls/press.js';
import { millHall } from './halls/mill.js';
import { foundryHall } from './halls/foundry.js';
import { drawerHall } from './halls/drawer.js';
import { latheHall } from './halls/lathe.js';
import { winderHall } from './halls/winder.js';
import { assemblerHall } from './halls/assembler.js';

// ---------------------------------------------------------------------------------------------
// 1. SMELTER HALL — 5×4 cells (10 m × 8 m, ~12 m tall) · "Overhung Ore-Hopper Kiln Tower"
//    Asymmetric silhouette (hero face = v = D mouth):
//      u 0–2.75   buttressed pedestal + riveted conical intake hopper brim-full of glowing pink ore
//      u 2.75–7.25 cream beveled drive-through portal (octagonal 3.5 × 3.95 m mouth), single
//                 glowing center rail over the chevron conveyor, slanted rotary kiln drum overhead
//      u 6.75–8.0 matte-white trapezoid bunker + rooftop cyan control tower + antenna mast
//      u 8.0–10   exterior concrete skate bank with a full-length steel handrail at u = 9 (cell middle,
//                 1 m clear of the bunker wall so wall probes don't shove rail riders)
// ---------------------------------------------------------------------------------------------
const SM_W = 5 * CELL, SM_D = 4 * CELL; // 10m × 8m
const SM_T0 = 3.25, SM_T1 = 6.75, SM_TOP = 5.1, SM_MOUTH = 3.95, SM_CH = .6; // tunnel walls · shell roof · mouth
const SM_BK = 8.0, SM_BANK = [[0, 0], [1.4, 1.05], [3.2, 1.05], [SM_D, 0]];
const SMK = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 },
  white: { color: '#f2efe7' }, whitePanel: { color: '#f2efe7', trim: 'panel', scale: .5 },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 },
  slateDeep: { color: '#5b6d8b' }, steel: { color: '#4f5a6c' }, steelRiv: { color: '#606b7e', trim: 'rivets', scale: .5 },
  louver: { color: '#4f5a6c', trim: 'louver', scale: .5 }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 }, concrete: { color: '#d8cdb6' }, liner: { color: '#262b36' },
  molten: { color: '#ff7a1a', glow: 3 }, ember: { color: '#ffb040', glow: 2 }, furnace: { color: '#ff8a2a', glow: 1.5 },
  ore: { color: '#ff4fb4', glow: 2.5 }, oreHot: { color: '#ff9ad8', glow: 3.5 }, oreDeep: { color: '#d8399a', glow: 1.5 },
  cyan: { color: '#0aa6dc', glow: 2 }, smoke: { color: '#dfe2e8', glow: .35 }, smokeDark: { color: '#b4bac6', glow: .25 },
};
const hidden = s => ({ ...s, hidden: true }); // physics-only surface; bespoke geometry draws it
const smBankY = v => top({ profile: SM_BANK }, v);
const SM_RAIL_U = SM_W - 1; // cell middle (u ≡ 1 mod 2) so it flows into neighbouring rails
const smeltTerrain = [
  hidden(slab(.35, 4.35, 2.85, 6.85, 2.75)),           // hopper pedestal
  hidden(slab(2.2, .45, 2.75, 3.3, 4.0)),             // ore-lift housing beside the portal
  hidden(slab(2.75, 0, SM_T0, SM_D, SM_TOP)),         // portal casing — left tunnel wall
  hidden(slab(SM_T1, 0, SM_BK, SM_D, SM_TOP + .2)),   // portal casing right wall + white bunker
  bank(SM_BK, 0, SM_W, SM_D, SM_BANK, SMK.concrete),  // exterior skate bank (gentle 12° face toward v = D)
];
const smeltGrind = [
  // Exterior bank handrail riding the full bank profile
  path([.35, 1.4, 3.2, SM_D - .35].map(v => [SM_RAIL_U, v, smBankY(v) + .62]), 'rail'),
  // Primary glowing center tunnel rail over the chevron conveyor (ONLY rail inside the tunnel)
  centerRail(smeltTerrain, SM_W / 2, SM_D),
];

function smelterPlateTexture() {
  return cachedTex('plate:SMELTER-kiln', () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#4a5b74'; g.fillRect(6, 6, 500, 116);
    g.fillStyle = '#34435a'; g.fillRect(16, 16, 480, 96);
    g.fillStyle = '#6c809e'; g.fillRect(16, 16, 480, 4);
    for (const [x, y] of [[30, 30], [482, 30], [30, 98], [482, 98]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b8c4d4'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 78px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = INK; g.strokeText('SMELTER', 256, 68, 420);
    g.fillStyle = '#efe6d2'; g.fillText('SMELTER', 256, 68, 420);
    return canvasTex(c);
  });
}
/** Box/cylinder `geo` (long axis +Y) spanning two [u, y, v] points. */
function smSpan(c, geo, a, b, kind, kit = c.kit) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Mouth arch outline (octagonal top) grown by `g`, as an open polyline from the left foot to the right foot. */
function smMouth(g = 0) {
  const a = SM_T0 - g, b = SM_T1 + g, h = SM_MOUTH + g, ch = SM_CH + g * .4;
  return [[a, 0], [a, h - ch], [a + ch, h], [b - ch, h], [b, h - ch], [b, 0]];
}
/** U-shaped arch band between mouth outlines grown by gIn < gOut (or a rectangle outer = [u0, u1, top]). */
function smArch(gIn, outer) {
  const inner = smMouth(gIn), s = new THREE.Shape();
  const out = Array.isArray(outer) ? [[outer[0], 0], [outer[0], outer[2]], [outer[1], outer[2]], [outer[1], 0]] : smMouth(outer);
  s.moveTo(...out[0]); for (const q of out.slice(1)) s.lineTo(...q);
  for (const q of inner.slice().reverse()) s.lineTo(...q);
  s.closePath(); return s;
}
const SM_HU = 1.6, SM_HV = 5.6;                       // hopper axis
const SM_KV = 3.35, SM_KA = [3.3, 9.0], SM_KB = [7.65, 6.75]; // kiln depth + upper/lower axis ends [u, y]

function buildSmelter(c) {
  const W = c.w, D = c.d, K = SMK;
  // ---- CENTER: cream beveled portal casing with octagonal drive-through tunnel ---------------
  part(c, extrude(smArch(0, [2.75, 7.25, SM_TOP]), D - .5), 0, 0, D / 2, K.cream);
  // Slate roof cornice + base plinth
  cbox(c, 4.7, .2, D - .3, 5, SM_TOP + .1, D / 2, K.slate, .08);
  for (const u of [2.68, 7.32]) box(c, .14, .5, D - .4, u, .25, D / 2, K.slateDeep);
  // Riveted slate bevel rims at both mouths (stepped: outer slate frame + inner dark lip)
  for (const v of [D - .16, .16]) {
    part(c, extrude(smArch(0, .36), .32), 0, 0, v, K.slateRiv);
    part(c, extrude(smArch(0, .09), .36), 0, 0, v + (v > 1 ? .02 : -.02), K.steel);
    // bolted corner gussets
    for (const u of [2.9, 7.1]) cbox(c, .3, .3, .3, u, .15, v, K.slateDeep, .06);
  }
  // Dark furnace liner + warm amber furnace glow washing the inner tunnel walls
  for (const [u, s] of [[SM_T0 + .025, 1], [SM_T1 - .025, -1]]) {
    box(c, .05, SM_MOUTH - SM_CH, D - .6, u, (SM_MOUTH - SM_CH) / 2, D / 2, K.liner);
    glow(c, 'furnaceWall', u + s * .04, 1.75, D / 2, .03, 2.1, D - 1.1, '#c94a08');
    for (let v = .9; v < D - .5; v += 1.05) box(c, .07, 2.3, .12, u + s * .05, 1.75, v, K.steel);
    box(c, .08, .12, D - .9, u + s * .05, 2.86, D / 2, K.steel);
    // dark liner on the upper chamfers
    smSpan(c, new THREE.BoxGeometry(.05, 1, D - .6), [u, SM_MOUTH - SM_CH, D / 2], [u + s * SM_CH, SM_MOUTH - .03, D / 2], K.liner);
    glow(c, 'furnaceSill', u + s * .045, .55, D / 2, .03, .08, D - 1.0, DG.warm);
  }
  box(c, SM_T1 - SM_T0 - 2 * SM_CH, .05, D - .6, 5, SM_MOUTH - .025, D / 2, K.liner);
  glow(c, 'furnaceSlot', 5, SM_MOUTH - .06, D / 2, .55, .03, D - 1.2, '#a8460c');
  box(c, SM_T1 - SM_T0 - .1, .02, D - .1, 5, 0, D / 2, K.liner); // steel floor plate (top at y .01)
  // SMELTER nameplates (bolted slate backer + plate) above both mouths
  for (const [v, s] of [[D - .25, 1], [.25, -1]]) {
    cbox(c, 3.15, .86, .1, 5, 4.64, v + s * .05, K.slateDeep, .04);
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.95, .72, .04), new THREE.MeshBasicMaterial({ map: smelterPlateTexture() }));
    m.position.set(...L(c, 5, 4.64, v + s * .12)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  }
  // ---- LEFT: buttressed pedestal + riveted conical intake hopper + glowing pink ore mound -----
  const HU = SM_HU, HV = SM_HV;
  cbox(c, 2.72, .32, 2.72, HU, .16, HV, K.slateDeep, .55);
  cbox(c, 2.5, 2.4, 2.5, HU, 1.5, HV, K.cream, .5);
  cbox(c, 2.62, .26, 2.62, HU, 2.75, HV, K.slate, .53);
  box(c, .78, 1.45, .06, HU, .98, HV + 1.25, K.liner);                 // service door (front)
  box(c, .96, .12, .08, HU, 1.76, HV + 1.26, K.white);
  for (const s of [-1, 1]) box(c, .1, 1.5, .08, HU + s * .44, .98, HV + 1.26, K.white);
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {   // heavy angled corner buttresses
    smSpan(c, new THREE.BoxGeometry(.36, 1, .36), [HU + du * 1.18, .05, HV + dv * 1.18], [HU + du * .62, 3.8, HV + dv * .62], K.slate);
    cbox(c, .55, .14, .55, HU + du * 1.18, .07, HV + dv * 1.18, K.slateDeep, .1);
  }
  part(c, tiers([[.98, .3], [.86, 1.05]], 20), HU, 2.88, HV, K.slateRiv);
  for (const y of [3.07, 3.6]) ring(c, .9, .07, HU, y, HV, 'y', K.steel);
  const coneH = 3.2, coneY = 4.23, r0 = .84, r1 = 1.6;
  part(c, lathe([[r0, 0], [r1, coneH]], 24), HU, coneY, HV, K.slateRiv);
  part(c, lathe([[r1 - .06, coneH], [r0 - .06, 0]], 24), HU, coneY, HV, K.slateDeep); // inner wall
  ring(c, r1 + .02, .13, HU, coneY + coneH, HV, 'y', K.slate);       // rolled collar rings
  ring(c, r0 + .04, .1, HU, coneY + .02, HV, 'y', K.slate);
  ring(c, r0 + (r1 - r0) * .5 + .04, .07, HU, coneY + coneH * .5, HV, 'y', K.steel);
  for (let k = 0; k < 10; k++) {                                         // steel support ribs
    const a = k / 10 * Math.PI * 2 + .3, ca = Math.cos(a), sa = Math.sin(a);
    smSpan(c, new THREE.BoxGeometry(.12, 1, .12), [HU + ca * (r0 + .05), coneY + .05, HV + sa * (r0 + .05)], [HU + ca * (r1 + .04), coneY + coneH - .1, HV + sa * (r1 + .04)], K.steel);
  }
  // Ore mound: chunky faceted glowing hot-pink boulders heaped above (and spilling over) the rim
  part(c, new THREE.CylinderGeometry(r1 - .08, r1 - .08, .1, 24), HU, coneY + coneH - .12, HV, K.oreDeep);
  const geos = [r => new THREE.IcosahedronGeometry(r, 0), r => new THREE.DodecahedronGeometry(r, 0), r => new THREE.OctahedronGeometry(r, 0)];
  const oreKinds = [K.ore, K.oreHot, K.ore, K.oreDeep];
  let n = 0;
  const rock = (u, y, v, r) => {
    const g = geos[n % 3](r); g.rotateX(n * 1.37); g.rotateY(n * 2.11); g.rotateZ(n * .71); g.scale(1, .82, 1);
    part(c, g, u, y, v, oreKinds[n % 4]); n++;
  };
  const rimY = coneY + coneH;
  for (const [rr, cnt, y, s] of [[1.3, 12, rimY + .14, .4], [.9, 9, rimY + .5, .44], [.45, 6, rimY + .9, .44], [0, 1, rimY + 1.3, .48]]) {
    for (let k = 0; k < cnt; k++) { const a = k / cnt * Math.PI * 2 + rr * 2.3; rock(HU + Math.cos(a) * rr, y + (k % 2) * .08, HV + Math.sin(a) * rr, s * (.85 + (k % 3) * .12)); }
  }
  for (const a of [1.2, 1.75, 2.4]) rock(HU + Math.cos(a) * 1.62, rimY + .02, HV + Math.sin(a) * 1.62, .3); // spill over the front lip
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#ff6cc4', transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.position.set(...L(c, HU, rimY + .7, HV)); halo.scale.set(4.6, 3.0, 1); halo.name = 'oreHalo'; flat(halo); halo.userData.ownedMaterial = true; c.root.add(halo);
  // ---- Ore-lift housing + angled intake chute + bolted arm up into the kiln feed head ---------
  cbox(c, .55, 4.0, 2.85, 2.48, 2.0, 1.88, K.steelRiv, .08);
  box(c, .05, 2.2, 2.2, 2.2, 2.2, 1.88, K.louver);
  hazard(c, 2.48, 4.02, 1.88, .5, .1, 2.86);
  const FH = [2.85, 9.1, SM_KV];                                          // feed head centre [u, y, v]
  cbox(c, 1.4, 2.8, 2.7, FH[0], FH[1], FH[2], K.slateRiv, .2);
  cbox(c, 1.52, .16, 2.82, FH[0], FH[1] + 1.4, FH[2], K.slateDeep, .16);
  smSpan(c, new THREE.BoxGeometry(.78, 1, .78), [HU + .95, coneY + 1.05, HV - .75], [FH[0] - .1, FH[1] - 1.35, FH[2] + .75], K.steelRiv);
  for (const t of [.12, .88]) {
    const p = [HU + .95 + (FH[0] - .1 - HU - .95) * t, coneY + 1.05 + (FH[1] - 1.35 - coneY - 1.05) * t, HV - .75 + (FH[2] + .75 - HV + .75) * t];
    cbox(c, .96, .14, .96, p[0], p[1], p[2], K.slate, .1);
  }
  smSpan(c, new THREE.BoxGeometry(.3, 1, .42), [2.62, 4.0, 1.0], [FH[0] - .3, FH[1] - 1.35, FH[2] - .9], K.slateDeep);   // bolted arm
  col(c, 3.0, SM_KV, SM_TOP + .2, FH[1] - 1.37, .5, .9);
  // ---- OVERHEAD: slanted rotary kiln drum (rotates while running) -----------------------------
  const [ua, ya] = SM_KA, [ub, yb] = SM_KB, len = Math.hypot(ub - ua, yb - ya), ang = Math.atan2(yb - ya, ub - ua);
  const kc = [(ua + ub) / 2, (ya + yb) / 2];
  const tilt = new THREE.Group(); tilt.position.set(...L(c, kc[0], kc[1], SM_KV)); tilt.rotation.z = ang; tilt.name = 'kilnTilt'; c.root.add(tilt);
  c.sig = '#ffa230'; // smelter signature: hot amber rail + chevrons (hall color stays coral for HUD/minimap)
  const kiln = mover(c, 'kilnDrum', { kind: 'rotate', axis: 'x', speed: 1.6, idle: .35 }, 0, 0, 0, tilt), kk = kiln.kit;
  const X = g => g.rotateZ(Math.PI / 2);
  kk.add(X(new THREE.CylinderGeometry(1.2, 1.2, len, 28)), { ...K.steelRiv });
  for (const x of [-.9, .45, 1.75]) kk.add(X(new THREE.CylinderGeometry(1.27, 1.27, .14, 28)), { ...K.steel, at: [x, 0, 0] });
  for (const x of [-1.25, -.5, .8]) {                                   // molten thermal expansion rings
    kk.add(X(new THREE.CylinderGeometry(1.26, 1.26, .22, 28)), { ...K.molten, at: [x, 0, 0] });
    kk.add(X(new THREE.CylinderGeometry(1.3, 1.3, .05, 28)), { ...K.ember, at: [x - .13, 0, 0] });
    kk.add(X(new THREE.CylinderGeometry(1.3, 1.3, .05, 28)), { ...K.ember, at: [x + .13, 0, 0] });
  }
  for (const x of [-1.85, .1]) kk.add(X(new THREE.CylinderGeometry(1.33, 1.33, .3, 28)), { ...K.slate, at: [x, 0, 0] }); // riding tyres
  const gx = 1.3;                                                         // toothed drive ring gear
  kk.add(X(new THREE.CylinderGeometry(1.36, 1.36, .34, 32)), { ...K.slateDeep, at: [gx, 0, 0] });
  for (let k = 0; k < 30; k++) {
    const a = k / 30 * Math.PI * 2, t = new THREE.BoxGeometry(.34, .18, .16);
    t.translate(0, 1.44, 0); t.rotateX(a); kk.add(t, { ...K.steel, at: [gx, 0, 0] });
  }
  kk.add(X(new THREE.CylinderGeometry(.75, .75, len + .1, 18)), { ...K.molten, at: [0, 0, 0] }); // hot bore seen at the ends
  // Static drive pinion + motor on the roof, saddle cradles under the riding tyres
  const axis = x => [kc[0] + Math.cos(ang) * x, kc[1] + Math.sin(ang) * x];
  for (const x of [-1.85, .1]) {
    const [u, y] = axis(x), h = y - 1.33 - SM_TOP;
    cbox(c, .7, h, 1.7, u, SM_TOP + h / 2, SM_KV, K.slate, .12);
    for (const s of [-1, 1]) tube(c, .16, .5, u, y - 1.2, SM_KV + s * .72, 'x', 'chrome');
  }
  const [gu, gy] = axis(gx);
  cbox(c, .7, gy - 1.45 - SM_TOP, .9, gu, (gy - 1.45 + SM_TOP) / 2, SM_KV + 1.45, K.steelRiv, .08);
  tube(c, .34, .34, gu, gy - 1.45, SM_KV + 1.1, 'x', 'trim');
  // Lower discharge hood on the bunker roof + angled exhaust chimney + stylized smoke plume
  const HD = [7.45, 6.95, SM_KV];
  cbox(c, 1.45, 2.8, 2.9, HD[0], HD[1], HD[2], K.slateRiv, .16);
  cbox(c, 1.6, .16, 3.04, HD[0], HD[1] + 1.4, HD[2], K.slateDeep, .16);
  ring(c, 1.32, .1, HD[0] - .74, HD[1] - .02, HD[2], 'x', K.slateDeep);
  box(c, .05, .5, 1.3, HD[0] - .74, HD[1] - 1.05, HD[2] + .62 + 0, K.liner);
  glow(c, 'hoodPeep', HD[0] - .77, HD[1] - 1.05, HD[2] + .62, .03, .34, 1.1, '#ff8a22');
  const C0 = [HD[0] + .05, HD[1] + 1.4, HD[2] - .2], C1 = [HD[0] - .45, HD[1] + 4.0, HD[2] - .7];
  smSpan(c, new THREE.CylinderGeometry(.36, .44, 1, 18), C0, C1, K.steel);
  const cp = t => C0.map((q, k) => q + (C1[k] - q) * t);
  for (const t of [.15, .55]) smSpan(c, new THREE.CylinderGeometry(.47, .47, 1, 18), cp(t), cp(t + .06), K.slate);
  smSpan(c, new THREE.CylinderGeometry(.48, .44, 1, 18), cp(.94), cp(1.04), K.slateDeep);
  glowGeo(c, new THREE.CylinderGeometry(.3, .3, .04, 14), ...cp(1.045), '#ff8a22');
  for (const [k, r] of [[0, .45], [1, .62], [2, .8], [3, .95], [4, 1.05]]) {  // plume drifting back-left
    const [u, y, v] = cp(1.12 + k * .3);
    part(c, new THREE.IcosahedronGeometry(r, 1), u - k * k * .16, y + k * .22, v - k * .12, k % 2 ? K.smokeDark : K.smoke);
  }
  // ---- RIGHT: matte-white trapezoid bunker, hazard service bays, rooftop cyan control tower ---
  const BW = SM_BK - SM_T1, BU = (SM_T1 + SM_BK) / 2;                     // bunker base width / centre
  part(c, trapezoid(D - .6, BW, BW - .4, SM_TOP + .2, -.2), BU, 0, D / 2, K.whitePanel);
  part(c, trapezoid(D - .5, BW + .1, BW + .03, .9, -.035), BU, 0, D / 2, K.slate);
  const BT = SM_TOP + .2;
  cbox(c, BW - .22, .22, D - .45, BU - .2, BT + .1, D / 2, K.slateDeep, .06);
  for (const [v, s] of [[D - .3, 1], [.3, -1]]) {
    part(c, trapezoid(.06, .75, .55, 2.4, -.05), BU + .02, 0, v + s * .02, K.liner);
    hazard(c, BU + .02, 2.66, v + s * .04, .85, .3, .06);
    hazard(c, BU + .02, .09, v + s * .04, 1.1, .14, .06);
    box(c, .62, .26, .05, BU - .2, 4.2, v + s * .03, K.liner);
    glow(c, 'bunkerSlot', BU - .2, 4.2, v + s * .06, .56, .14, .02, DG.cyan);
  }
  // Outer (+u) sloped flank: slate band, louvers, cyan monitor slot, hazard-headed service hatch
  const lean = Math.atan2(.4, SM_TOP + .2), faceU = y => SM_BK - .4 * y / (SM_TOP + .2);
  const flank = (w, h, y, v, kind, out = .03, d = .05) => part(c, new THREE.BoxGeometry(d, h, w), faceU(y) + out, y, v, kind, { rot: [0, 0, lean] });
  flank(D - .7, .3, 3.35, D / 2, K.slate, .04, .08);
  for (const v of [1.4, 2.6]) flank(.9, 1.2, 4.35, v, K.louver);
  flank(1.5, .5, 4.35, D - 1.7, K.liner);
  glowGeo(c, new THREE.BoxGeometry(.03, .3, 1.3), faceU(4.35) + .07, 4.35, D - 1.7, '#22d6f0', [0, 0, lean]);
  flank(1.3, 1.5, 2.1, 4.6, K.liner);
  flank(1.5, .24, 2.98, 4.6, K.hazard, .05);
  // Control tower shack: flared (outward-angled) glowing cyan monitor windows
  const TU = 7.35, TV = 6.1, TY = BT + .21;
  cbox(c, 1.7, .55, 1.8, TU, TY + .27, TV, K.slate, .1);
  const cab = new THREE.CylinderGeometry(1.28, 1.05, 1.15, 4, 1); cab.rotateY(Math.PI / 4);
  part(c, cab.clone().scale(.97, 1, .97), TU, TY + .55 + .575, TV, K.liner);
  glowGeo(c, cab, TU, TY + .55 + .575, TV, '#0ba6b8');
  const frame = (h, rt, rb, y) => { const g = new THREE.CylinderGeometry(rt, rb, h, 4, 1); g.rotateY(Math.PI / 4); part(c, g, TU, y, TV, K.white); };
  frame(.18, 1.08, 1.05, TY + .64);
  frame(.16, 1.3, 1.27, TY + 1.62);
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) smSpan(c, new THREE.BoxGeometry(.1, 1, .1), [TU + du * .74, TY + .56, TV + dv * .74], [TU + du * .9, TY + 1.7, TV + dv * .9], K.white);
  for (const s of [-1, 1]) {
    smSpan(c, new THREE.BoxGeometry(.06, 1, .06), [TU, TY + .56, TV + s * .76], [TU, TY + 1.7, TV + s * .92], K.white);
    smSpan(c, new THREE.BoxGeometry(.06, 1, .06), [TU + s * .76, TY + .56, TV], [TU + s * .92, TY + 1.7, TV], K.white);
  }
  cbox(c, 2.2, .2, 2.2, TU, TY + 1.8, TV, K.slateDeep, .2);
  cbox(c, 1.4, .3, 1.4, TU, TY + 2.05, TV, K.white, .14);
  // Antenna / comms mast + beacon
  tube(c, .06, 2.8, TU + .3, TY + 3.6, TV - .2, 'y', 'ink');
  for (const [y, w] of [[TY + 3.0, .7], [TY + 3.7, .5], [TY + 4.3, .32]]) box(c, w, .05, .05, TU + .3, y, TV - .2, 'ink');
  part(c, new THREE.SphereGeometry(.3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), TU - .2, TY + 2.4, TV + .35, K.white, { rot: [-.9, 0, 0] });
  glowGeo(c, new THREE.SphereGeometry(.12, 10, 8), TU + .3, TY + 5.05, TV - .2, '#ff4040');
  // Roof perimeter railing (front half of the bunker roof)
  const rail = (a, b) => smSpan(c, new THREE.CylinderGeometry(.035, .035, 1, 8), a, b, 'chrome');
  const RY = BT + .21, rv0 = 4.95, rv1 = D - .45, ru0 = 6.82, ru1 = SM_BK - .45;
  for (const [a, b] of [[[ru0, rv1], [ru1, rv1]], [[ru1, rv0], [ru1, rv1]], [[ru0, rv0], [ru0, rv1]]]) {
    rail([a[0], RY + .85, a[1]], [b[0], RY + .85, b[1]]); rail([a[0], RY + .45, a[1]], [b[0], RY + .45, b[1]]);
  }
  for (const [u, v] of [[ru0, rv0], [ru0, rv1], [ru1, rv0], [ru1, rv1], [ru0, (rv0 + rv1) / 2], [ru1, (rv0 + rv1) / 2], [(ru0 + ru1) / 2, rv1]]) rail([u, RY, v], [u, RY + .88, v]);
  // ---- EXTERIOR SKATE BANK: steel coping + full-length handrail on posts ----------------------
  const hr = smeltGrind[0].pts;
  for (let k = 1; k < hr.length; k++) rail([hr[k - 1][0], hr[k - 1][2], hr[k - 1][1]], [hr[k][0], hr[k][2], hr[k][1]]);
  for (const q of hr) c.kit.add(new THREE.SphereGeometry(.05, 10, 8), { ...c.kinds.chrome, at: L(c, q[0], q[2], q[1]) });
  for (let v = .5; v < D - .2; v += 1.25) {
    const y = smBankY(v), ry = y + .62 - .03 * 0;
    const [u] = hr[0];
    const t = ry; tube(c, .04, t - y, u, (y + t) / 2, v, 'y', 'trim'); box(c, .16, .04, .16, u, y + .02, v, 'ink');
  }
  for (let k = 1; k < SM_BANK.length; k++) {
    const [v0, h0] = SM_BANK[k - 1], [v1, h1] = SM_BANK[k];
    smSpan(c, new THREE.BoxGeometry(.08, 1, .08), [SM_BK + .04, h0 + .04, v0], [SM_BK + .04, h1 + .04, v1], 'chrome');
  }
  tunnelSignature(c, smeltGrind.at(-1), 1.5);
}

// ---------------------------------------------------------------------------------------------
// 10. STASH TRANSFER BAY — 3×4 cells (6 m × 8 m, 6.8 m tall)
//     Substantial drive-through armored cargo transfer terminal with an 8 m banked steel
//     deposit grind lip, illuminated 24-slot cage, and overhead hoist gantry.
// ---------------------------------------------------------------------------------------------
const ST_W = 3 * CELL, ST_D = 4 * CELL; // 6m × 8m
const STASH_LIP = .95, STASH_SIDE = 1.0, STASH_CENTER = 3.0; // lip on a grid line, center rail on a cell middle
const stashTerrain = [
  bank(0, 0, STASH_SIDE, ST_D, [[0, 0], [1.0, STASH_LIP], [ST_D - 1.0, STASH_LIP], [ST_D, 0]], 'metal'),
  slab(ST_W - 1.35, .3, ST_W, ST_D - .3, 3.2, 'rust'),
];
const STASH_CENTER_RAIL = centerRail(stashTerrain, STASH_CENTER, ST_D, .3);

let cargoMaterial;
function stashCargo(c) {
  cargoMaterial ??= toon(0xffffff, { roughness: .82, metalness: .15, wear: 0, grime: .12 });
  const cargo = new THREE.InstancedMesh(new THREE.BoxGeometry(.42, .24, .74), cargoMaterial, 24);
  cargo.name = 'stashContents'; cargo.userData.noBatch = cargo.userData.noOutline = true;
  cargo.castShadow = false; cargo.receiveShadow = true; cargo.count = 0;
  const m = new THREE.Matrix4();
  for (let k = 0; k < 24; k++) {
    const layer = Math.floor(k / 8), slot = k % 8;
    cargo.setMatrixAt(k, m.makeTranslation(.26 + (slot % 2) * .48 - c.w / 2, .18 + layer * .27, 1.45 + Math.floor(slot / 2) * 1.65 - c.d / 2));
    cargo.setColorAt(k, new THREE.Color(0xffffff));
  }
  cargo.instanceColor.setUsage(THREE.DynamicDrawUsage); cargo.count = 24; cargo.computeBoundingSphere(); cargo.count = 0; c.root.add(cargo);
}

const LED_OFF = new THREE.Color('#2a3148');
let ledMaterial;
function stashLeds(c) {
  ledMaterial ??= new THREE.MeshBasicMaterial({ color: 0xffffff });
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(.06, .14, .18), ledMaterial, 24);
  leds.name = 'stashLeds'; leds.userData.noBatch = leds.userData.noOutline = true; leds.castShadow = false;
  const m = new THREE.Matrix4();
  for (let k = 0; k < 24; k++) {
    leds.setMatrixAt(k, m.makeTranslation(-.04 - c.w / 2, STASH_LIP - .3, 1.1 + k * (c.d - 2.2) / 23 - c.d / 2));
    leds.setColorAt(k, LED_OFF);
  }
  leds.instanceColor.setUsage(THREE.DynamicDrawUsage); c.root.add(leds);
}

export function updateStashContents(root, items) {
  const cargo = root.getObjectByName('stashContents');
  if (!cargo) return;
  const key = items.join('|');
  if (cargo.userData.contentsKey === key) return;
  cargo.userData.contentsKey = key; cargo.count = Math.min(24, items.length);
  for (let k = 0; k < cargo.count; k++) cargo.setColorAt(k, new THREE.Color(ITEMS[items[k]]?.color ?? 0x999184));
  cargo.instanceColor.needsUpdate = true;
  const leds = root.getObjectByName('stashLeds');
  if (leds) {
    for (let k = 0; k < 24; k++) leds.setColorAt(k, k < cargo.count ? new THREE.Color(ITEMS[items[k]]?.color ?? 0x999184).multiplyScalar(1.6) : LED_OFF);
    leds.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------------------------
// 11. MOTOR BOOSTER — 3×2 cells (6 m × 4 m): turbo strip centred in row 0 (v = 1), grind rail
//     centred in row 1 (v = 3) at RAIL_Y so it lines up with neighbouring rails.
// ---------------------------------------------------------------------------------------------
const BOOST_W = 3 * CELL, BOOST_D = 2 * CELL, BOOST_PLATE = .06, BOOST_STRIP_V = CELL / 2, BOOST_RAIL_V = CELL * 1.5, BOOST_RAIL_Y = RAIL_Y;
const BOOST_MOTOR_V = BOOST_RAIL_V + .6; // motor housing sits just behind the rail
const boosterTerrain = [slab(0, 0, BOOST_W, BOOST_D, BOOST_PLATE, 'metal'), slab(1.2, BOOST_RAIL_V + .2, BOOST_W - 1.2, BOOST_D, .58, 'rust')];
/** Turbo strip = the same animated chevron conveyor system as the halls, always at full throttle. */
function boosterChevrons(c) {
  const strip = conveyorBelt(c, [[.15, BOOST_STRIP_V, BOOST_PLATE], [BOOST_W - .15, BOOST_STRIP_V, BOOST_PLATE]], 1.1,
    { colors: [DG.cyan, DG.amber], idle: 2.6, busy: 2.6, glowIdle: 1.6, glowBusy: 1.6, curbs: false, lift: .012 });
  strip.name = 'boostChevrons';
}

// =============================================================================================
// EXPORTED FACTORY PIECES
// =============================================================================================
export const FACTORY_PIECES = {
  smelter: machine('Smelter Hall', 'smelter', 5, 4, '#f06438', smeltTerrain, smeltGrind, hallZone(5, 4), buildSmelter,
    { key: '4', blurb: '10×8 m Ore-Hopper Kiln Tower: ORE + HEAT → INGOT. Grind the glowing center rail through the kiln tunnel, or hit the side bank handrail.', labelY: 13.0, labelW: 5.4 }),

  press: pressHall,

  mill: millHall,

  ledge: ledgeHall,

  foundry: foundryHall,

  drawer: drawerHall,

  lathe: latheHall,

  winder: winderHall,

  assembler: assemblerHall,

  railBooster: {
    name: 'Motor Booster', fw: 3, fd: 2, color: 0x28c8f0, category: 'factory', booster: true,
    terrain: boosterTerrain, height: (u, v) => terrainHeight(boosterTerrain, u, v),
    grind: [path([[.2, BOOST_RAIL_V, BOOST_RAIL_Y], [BOOST_W - .2, BOOST_RAIL_V, BOOST_RAIL_Y]], 'rail')],
    boostZone: { u0: 0, u1: BOOST_W, v0: BOOST_STRIP_V - .9, v1: BOOST_STRIP_V + .65, y0: -.2, y1: 1.4 },
    get zone() { return this.boostZone; },
    boostDir: [1, 0], labelY: 2.4, labelW: 3.8,
    blurb: '6×4 m motor-powered speed strip + full-length grind rail in the next lane. Rockets skaters and Ghosts to full throttle.',
    build() {
      let ctx;
      const root = buildMachine({ ...this, terrain: [] }, c => {
        ctx = c;
        surfaceMesh(c, boosterTerrain[0]);
        for (const v of [BOOST_STRIP_V - .58, BOOST_STRIP_V + .58]) hazard(c, BOOST_W / 2, BOOST_PLATE + .01, v, BOOST_W - .2, .02, .1);
        for (const u of [.2, BOOST_W - .2]) glow(c, 'indicator', u, BOOST_PLATE + .05, BOOST_STRIP_V, .12, .06, .95);
        surfaceMesh(c, boosterTerrain[1]);
        tube(c, .16, BOOST_W - 2.6, BOOST_W / 2, .72, BOOST_MOTOR_V, 'x', 'chrome');
        const fins = nextInkId();
        for (let k = 0; k < 9; k++) box(c, .1, .34, .34, 1.55 + k * .36, .72, BOOST_MOTOR_V, 'trim', { ink: fins });
        signatureRail(c, this.grind[0].pts, { floor: () => BOOST_PLATE, along: 'u' });
        sign(c, 'TURBO BOOST >>>', BOOST_W / 2, .32, BOOST_D + .02, 2.0, true);
      });
      boosterChevrons(ctx);
      return root;
    },
  },

  stash: {
    name: 'Stash Terminal', machine: 'stash', fw: 3, fd: 4, color: '#2fbfa5', category: 'factory',
    terrain: stashTerrain, height: (u, v) => terrainHeight(stashTerrain, u, v),
    grind: [
      path([[STASH_SIDE, .3, STASH_LIP], [STASH_SIDE, ST_D - .3, STASH_LIP]], 'ledge'),
      STASH_CENTER_RAIL,
    ],
    zone: hallZone(3, 4, 2.2),
    depositZone: { u0: STASH_SIDE - .8, u1: STASH_SIDE + .8, v0: .1, v1: ST_D - .1, y0: .45, y1: 1.8 },
    pickupZone: { u0: STASH_SIDE + .1, u1: ST_W - 1.4, v0: -.2, v1: ST_D + .2, y0: -.2, y1: 1.0 },
    labelY: 7.4, labelW: 4.8, updateContents: updateStashContents,
    blurb: '6×8 m Cargo Transfer Bay: Grind the 8 m lip to stash cargo; roll through the bay to grab oldest first (24 max).',
    build() {
      return buildMachine({ ...this, terrain: [] }, c => {
        const W = c.w, D = c.d, teal = '#2fbfa5';
        const left = stashTerrain[0];
        surfaceMesh(c, bank(0, 0, STASH_SIDE, 1.0, left.profile.slice(0, 2)));
        surfaceMesh(c, bank(0, D - 1.0, STASH_SIDE, D, left.profile.slice(2)));
        surfaceMesh(c, stashTerrain[1]);
        // Armored 8 m deposit ledge + visible cargo cage
        box(c, STASH_SIDE, .14, D - 2.0, STASH_SIDE / 2, STASH_LIP - .07, D / 2, 'tread');
        box(c, STASH_SIDE + .06, .08, D - 2.0, STASH_SIDE / 2, STASH_LIP - .18, D / 2, 'accent');
        box(c, STASH_SIDE, .08, D - 2.0, STASH_SIDE / 2, .04, D / 2, 'ink');
        const posts = nextInkId();
        for (const u of [.08, STASH_SIDE - .08]) {
          for (let v = 1.4; v <= D - 1.4; v += 1.3) box(c, .12, .84, .12, u, .45, v, 'rust', { ink: posts });
          box(c, .1, .08, D - 2.2, u, .48, D / 2, 'trim', { ink: posts });
        }
        wingFacade(c, W - 1.35, .3, D - .3, 0, 3.2, -1);
        wingFacade(c, W, .3, D - .3, 0, 3.2, 1);
        // Full 6×8 m overhead hoist gantry frame (up to 6.8 m)
        for (const v of [.75, D - .75]) {
          col(c, .22, v, 0, 5.2, .42);
          col(c, W - .68, v, 3.2, 5.2, .48);
          portalBridge(c, .1, W - .1, v, 5.2, .85, .7, 'STASH BAY');
        }
        for (const u of [.22, W - .68]) cbox(c, .44, .44, D - 1.2, u, 5.45, D / 2, 'rust', .06);
        const h = mover(c, 'hoist', { kind: 'stroke', axis: 'z', travel: 2.0, speed: 1.4 }, W / 2, 4.9, D / 2);
        h.kit.add(chamferBox(W - 1.4, .32, .8, .06), { ...c.kinds.trim });
        h.kit.add(new THREE.CylinderGeometry(.04, .04, 1.2, 8), { ...c.kinds.chrome, at: [0, -.75, 0] });
        h.kit.add(new THREE.BoxGeometry(.9, .6, 1.1), { ...c.kinds.accent, at: [0, -1.65, 0] });
        h.kit.add(new THREE.BoxGeometry(.94, .08, 1.14), { color: teal, glow: 1.8, at: [0, -1.96, 0] });
        beacon(c, W - .68, 5.65, D / 2, 1.2, '#3affd0');
        tunnelSignature(c, STASH_CENTER_RAIL, 1.2, stashTerrain);
        stashCargo(c);
        stashLeds(c);
      });
    },
  },
};
