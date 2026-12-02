// foundry hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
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
// 5. ALLOY FOUNDRY HALL — 7×5 cells (14 m × 10 m, ~12.5 m tall) · "Tilting Crucible Pour"
//    Odd width so the centre rail (u = 7) sits on a cell middle. Hero face = v = D. Left → right:
//      u 0–4.6   giant riveted egg crucible on trunnion A-frames; tilts (while busy) and pours a
//                molten stream into a row of glowing ingot molds; black coal belt feeds its mouth
//      u 4.6–10  red riveted foundry block, cream beveled drive-through portal with the glowing
//                center grind rail (u = 7) running out onto the plaza; red/white striped stack + ducts
//      u 10–14   raised red deck → stair set + concrete bank toward the plaza, two hot pipe rails
//                on lane middles (u = 11 down the stairs, u = 13 along the bank)
// ---------------------------------------------------------------------------------------------
const FN_W = 7 * CELL, FN_D = 5 * CELL; // 14m × 10m
const T0 = 5.5, T1 = 8.5, MOUTH = 4.2, MCH = .55;       // tunnel walls + mouth
const B0 = 4.6, B1 = 10.0, BF = 5.75, BTOP = 5.4;         // main block extents (u) · front face (v) · roof
const CU = 2.1, CY = 3.2, CV = 7.4, CS = 1.12;                      // crucible trunnion axis (runs along v)
const LB = 4.6, LF = 5.4;                                // left wing (behind the crucible): roof · front face
const REST = .45, POUR = 1.05;                            // crucible tilt (rad): idle · pouring
const DK = 1.4, DK0 = 1.6, DK1 = 3.2, DK2 = 6.8;         // right deck height · back wall · stair top · stair foot
const ST0 = 11.05, ST1 = 12.4;                           // stair set (u) · inner cheek wall (ST0-.1..ST0+.02) carries the u=11 pipe
const TC = (T0 + T1) / 2;                                // tunnel / centre-rail axis (u = FN_W / 2 = 7)
const PIPE_IN = 11, PIPE_OUT = 13;                       // hot pipe rails (cell middles)
const MOLD_V = CV, MOLD_Y = .62, MOLDS = [4.22, 4.82, 5.42];
const FNK = {
  red: { color: '#e0483a' }, redPanel: { color: '#e0483a', trim: 'panel', scale: .5 }, redRiv: { color: '#d4423a', trim: 'rivets', scale: .5 },
  redDeep: { color: '#a8322a' }, cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 },
  white: { color: '#f2efe7' }, whiteLouver: { color: '#f2efe7', trim: 'louver', scale: .5 },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 }, slateDeep: { color: '#5b6d8b' },
  steel: { color: '#4f5a6c' }, vessel: { color: '#8c97aa', trim: 'rivets', scale: .5 }, stand: { color: '#6a7890' }, steelRiv: { color: '#6b7588', trim: 'rivets', scale: .5 }, gun: { color: '#3a4456' },
  liner: { color: '#262b36' }, coal: { color: '#23262d' }, coalHi: { color: '#3b404b' }, concrete: { color: '#d8cdb6' },
  hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 }, tread: { color: '#8f98a8', trim: 'tread', scale: .5 },
  molten: { color: '#ff7a1a', glow: 3 }, ember: { color: '#ffb040', glow: 2.5 }, hot: { color: '#ff5a1e', glow: 2 },
  crate: { color: COPPER }, smoke: { color: '#dfe2e8', glow: .35 }, haze: { color: '#ffb27a', glow: .6 }, hazeDim: { color: '#f0c4a4', glow: .4 }, smokeDark: { color: '#b4bac6', glow: .25 },
};
const hidden = s => ({ ...s, hidden: true }); // physics-only surface; bespoke geometry draws it
const DECK = [[DK0, DK], [DK1, DK], [DK2, 0]];
const deckY = v => (v >= DK2 ? 0 : top({ profile: DECK }, v));
const foundryTerrain = [
  hidden(slab(.3, .3, B0, LF, LB)),                    // left foundry wing behind the crucible
  hidden(slab(0, LF, 3.8, 9.5, 4.6)),                 // crucible pit: A-frames + vessel (solid)
  hidden(slab(3.8, CV - .5, 5.7, CV + .5, MOLD_Y)),  // ingot mold row (low block)
  hidden(slab(B0, .3, T0, BF, BTOP)),                  // foundry block — left tunnel wall
  hidden(slab(T1, .3, B1, BF, BTOP)),                  // foundry block — right tunnel wall
  hidden(slab(B1, 0, FN_W, DK0, 3.4)),                 // right back block under the storage rack
  hidden(bank(B1, DK0, FN_W, DK2, DECK)),              // raised deck → stair set + bank down to the plaza
];
const foundryGrind = [
  // Stair handrail (hot pipe) down the stair set, running on along the plaza
  path([[PIPE_IN, DK0 + .25, DK + .85], [PIPE_IN, DK1, DK + .85], [PIPE_IN, DK2, .85], [PIPE_IN, FN_D - .25, .85]], 'pipe'),
  // Outer-edge hot pipe coping along the bank
  path([[PIPE_OUT, DK0 + .25, DK + .55], [PIPE_OUT, DK1, DK + .55], [PIPE_OUT, DK2, .55], [PIPE_OUT, FN_D - .25, .55]], 'pipe'),
  // Primary glowing center rail through the drive-through bay and out onto the plaza
  centerRail([], FN_W / 2, FN_D),
];

function foundryPlateTexture() {
  return cachedTex('plate:FOUNDRY-pour', () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#7d8aa0'; g.fillRect(6, 6, 500, 116);
    g.fillStyle = '#5d6a80'; g.fillRect(16, 16, 480, 96);
    g.fillStyle = '#a9b6c8'; g.fillRect(16, 16, 480, 4);
    for (const [x, y] of [[30, 30], [482, 30], [30, 98], [482, 98]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d8dee8'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 80px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 12; g.strokeStyle = INK; g.strokeText('FOUNDRY', 256, 68, 430);
    g.fillStyle = '#f2ece0'; g.fillText('FOUNDRY', 256, 68, 430);
    return canvasTex(c);
  });
}
/** Box/cylinder `geo` (long axis +Y) spanning two [u, y, v] points. */
function fnSpan(c, geo, a, b, kind, kit = c.kit) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Mouth outline (octagonal top) grown by `g`, open polyline left foot → right foot. */
function fnMouth(g = 0) {
  const a = T0 - g, b = T1 + g, h = MOUTH + g, ch = MCH + g * .4;
  return [[a, 0], [a, h - ch], [a + ch, h], [b - ch, h], [b, h - ch], [b, 0]];
}
/** U-shaped arch band between mouth outlines grown by gIn < gOut (or a rectangle outer = [u0, u1, top]). */
function fnArch(gIn, outer) {
  const inner = fnMouth(gIn), s = new THREE.Shape();
  const out = Array.isArray(outer) ? [[outer[0], 0], [outer[0], outer[2] - .35], [outer[0] + .35, outer[2]], [outer[1] - .35, outer[2]], [outer[1], outer[2] - .35], [outer[1], 0]] : fnMouth(outer);
  s.moveTo(...out[0]); for (const q of out.slice(1)) s.lineTo(...q);
  for (const q of inner.slice().reverse()) s.lineTo(...q);
  s.closePath(); return s;
}
/** Lip of the crucible spout in hall coords [u, y, v] at tilt `t`. */
const lipAt = t => [CU + CS * (1.4 * Math.sin(t) + 1.32 * Math.cos(t)), CY + CS * (1.4 * Math.cos(t) - 1.32 * Math.sin(t)), CV];

// ---- crucible: egg vessel on trunnions (axis along v), tilts toward +u and pours into the molds ----
function buildCrucible(c) {
  const K = FNK;
  // Static A-frame trunnion stands + bearing blocks + base skids
  for (const s of [-1, 1]) {
    const v = CV + s * 1.55 * CS;
    part(c, trapezoid(.36, 2.8, .7, CY + .1), CU, 0, v, K.stand);
    part(c, trapezoid(.42, 1.5, .28, CY - .9), CU, .2, v, K.liner); // dark lightening cut-out
    cbox(c, .78, .55, .52, CU, CY + .05, v, K.slateDeep, .08);
    tube(c, .36, .1, CU, CY, v + s * .27, 'z', 'trim');
    tube(c, .22, .14, CU, CY, v + s * .33, 'z', K.slate);
    cbox(c, 3.0, .22, .62, CU, .11, v, K.gun, .06);
    for (const du of [-1.2, 1.2]) box(c, .3, .08, .66, CU + du, .24, v, 'hazard');
  }
  // Gear drive housing on the back stand (motor + reducer)
  const gv = CV + 1.55 * CS + .36;
  cbox(c, .95, 1.0, .34, CU + .25, CY - .6, gv, K.redRiv, .08);
  box(c, 1.0, .12, .38, CU + .25, CY - .05, gv, K.white);
  tube(c, .24, .62, CU + .25, CY - 1.4, gv, 'y', K.slate);
  tube(c, .3, .12, CU + .25, CY - 1.75, gv, 'y', K.steel);
  // Pit apron under the vessel
  cbox(c, 3.2, .08, 3.9, CU, .04, CV, K.gun, .1);

  // Tilting vessel group (rotation.z driven by `crucibleDrive` below; −z tips the mouth toward +u)
  const tilt = new THREE.Group(); tilt.name = 'crucibleTilt'; tilt.userData.noBatch = true;
  tilt.position.set(...L(c, CU, CY, CV)); tilt.rotation.z = -REST; tilt.scale.setScalar(CS); c.root.add(tilt);
  const vk = new Kit();
  const egg = [[.01, -1.6], [.5, -1.55], [.88, -1.35], [1.14, -1.0], [1.25, -.5], [1.25, .1], [1.17, .6], [1.03, 1.0], [.95, 1.25], [1.04, 1.32], [1.04, 1.45], [.86, 1.45], [.83, 1.2], [.01, 1.2]];
  vk.add(lathe(egg, 30), { ...K.vessel });
  const hoop = (r, y, kind, t = .07) => vk.add(new THREE.TorusGeometry(r, t, 6, 32), { ...kind, at: [0, y, 0], rot: [Math.PI / 2, 0, 0] });
  hoop(1.27, -.5, K.slateDeep, .08); hoop(1.27, .1, K.slateDeep, .08); hoop(1.06, 1.38, K.slate, .09); hoop(1.01, -1.1, K.slateDeep, .06);
  for (let k = 0; k < 8; k++) {   // riveted vertical straps
    const a = k / 8 * Math.PI * 2 + Math.PI / 8, g = new THREE.BoxGeometry(.16, 1.5, .08);
    g.translate(0, -.2, 1.25); g.rotateY(a); vk.add(g, { ...K.slate });
  }
  // trunnion pins + collars (along z), toothed tilt ring gear on the back side
  vk.add(new THREE.CylinderGeometry(.27, .27, 3.2, 16).rotateX(Math.PI / 2), { ...K.steel });
  for (const s of [-1, 1]) vk.add(new THREE.CylinderGeometry(.42, .42, .16, 18).rotateX(Math.PI / 2), { ...K.slate, at: [0, 0, s * 1.2] });
  vk.add(new THREE.CylinderGeometry(.92, .92, .12, 32).rotateX(Math.PI / 2), { ...K.slateDeep, at: [0, 0, -1.33] });
  for (let k = 0; k < 24; k++) {
    const t = new THREE.BoxGeometry(.14, .12, .12); t.translate(0, .97, 0); t.rotateZ(k / 24 * Math.PI * 2); vk.add(t, { ...K.steel, at: [0, 0, -1.33] });
  }
  // pour spout (trough) on the +x side of the mouth
  const spout = new THREE.Shape(); spout.moveTo(-.34, .2); spout.lineTo(-.24, -.12); spout.lineTo(.24, -.12); spout.lineTo(.34, .2); spout.lineTo(.26, .2); spout.lineTo(.18, -.04); spout.lineTo(-.18, -.04); spout.lineTo(-.26, .2); spout.closePath();
  vk.add(extrude(spout, .55).rotateY(Math.PI / 2), { ...K.vessel, at: [1.08, 1.34, 0] });
  const body = vk.mesh(); body.name = 'crucibleBody'; tilt.add(body);
  // molten bath + spout glow (animated glow material)
  const gk = new Kit();
  gk.add(new THREE.CylinderGeometry(.84, .84, .06, 28), { color: '#ff8000', glow: 2.5, at: [0, 1.27, 0] });
  gk.add(new THREE.CylinderGeometry(.45, .45, .07, 20), { color: '#ffc820', glow: 3, at: [.15, 1.28, 0] });
  gk.add(new THREE.BoxGeometry(.5, .04, .34), { color: '#ff9000', glow: 3, at: [1.1, 1.32, 0] });
  const bath = gk.mesh(kitGlowMaterial(1.4), { cast: false, receive: false });
  bath.name = 'moltenBath'; bath.userData.ownedMaterial = true; bath.userData.noOutline = true;
  bath.userData.machineMotion = { kind: 'glow', idle: 1.0, busy: .9 }; tilt.add(bath);

  // Molten stream (outside the tilt group, re-aimed at the spout lip every frame)
  const sk = new Kit();
  sk.add(new THREE.CylinderGeometry(.17, .26, 1, 14, 1, true).translate(0, -.5, 0), { color: '#ffa800', glow: 3.5 });
  sk.add(new THREE.CylinderGeometry(.09, .13, 1, 10, 1, true).translate(0, -.5, 0), { color: '#fff27a', glow: 3.5 });
  const stream = sk.mesh(kitGlowMaterial(2.2), { cast: false, receive: false });
  stream.name = 'pourStream'; stream.userData.ownedMaterial = true; stream.userData.noOutline = true; stream.userData.noBatch = true;
  stream.userData.machineMotion = { kind: 'glow', idle: 1.3, busy: .5 };
  stream.visible = false; c.root.add(stream);
  const splash = new THREE.Group(); splash.userData.noBatch = true; splash.visible = false; c.root.add(splash);
  const spk = new Kit();
  spk.add(new THREE.CylinderGeometry(.3, .2, .1, 16), { color: '#ff9a20', glow: 3 });
  for (let k = 0; k < 6; k++) { const g = new THREE.OctahedronGeometry(.06, 0); g.translate(Math.cos(k) * .34, .12 + (k % 3) * .08, Math.sin(k * 2.1) * .28); spk.add(g, { color: '#ffb040', glow: 3 }); }
  const spm = spk.mesh(kitGlowMaterial(2.4), { cast: false, receive: false }); spm.userData.ownedMaterial = true; spm.userData.noOutline = true;
  spm.userData.machineMotion = { kind: 'glow', idle: 2.0, busy: .8 }; splash.add(spm);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#ff8a2a', transparent: true, opacity: .3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.position.set(...L(c, 4.1, 2.0, CV + .3)); halo.scale.set(5.2, 5.6, 1); halo.name = 'pourHalo'; flat(halo); halo.userData.ownedMaterial = true; halo.visible = false; c.root.add(halo);

  // Drive: world.js strokes drv.position.y 0..1 while the machine is busy (0 when idle)
  const drv = new THREE.Group(); drv.name = 'crucibleDrive';
  drv.userData.machineMotion = { kind: 'stroke', axis: 'y', travel: 1, speed: .55, base: 0 }; c.root.add(drv);
  const sync = () => {
    const k = THREE.MathUtils.smoothstep(drv.position.y, .05, .4), t = REST + (POUR - REST) * k;
    if (tilt.rotation.z === -t) return;
    tilt.rotation.z = -t; tilt.updateMatrixWorld(true);
    const pour = k > .72, [u, y, v] = lipAt(t);
    stream.visible = splash.visible = pour;
    if (pour) {
      stream.position.set(...L(c, u, y, v)); stream.scale.set(1, Math.max(.1, y - MOLD_Y), 1); stream.updateMatrixWorld(true);
      splash.position.set(...L(c, u, MOLD_Y, v)); splash.updateMatrixWorld(true);
    }
    halo.material.opacity = .3 + .6 * k;
  };
  body.onBeforeRender = sync; bath.onBeforeRender = sync;
}

// ---- ingot molds (row along u from the pour point toward the drive-through) -----------------
function buildMolds(c) {
  const K = FNK;
  cbox(c, 1.9, .2, 1.1, 4.8, .1, MOLD_V, K.gun, .08);
  hazard(c, 4.8, .1, MOLD_V + .57, 1.8, .12, .04);
  c.glowKit.add(new THREE.BoxGeometry(1.75, .04, .06), { color: '#ff6a00', glow: 2.5, at: L(c, 4.8, .205, MOLD_V - .5) });
  MOLDS.forEach((u, k) => {
    const id = nextInkId();
    cbox(c, .54, .26, .92, u, .33, MOLD_V, K.stand, .05, { ink: id });
    cbox(c, .5, .16, .84, u, .54, MOLD_V, K.slate, .05, { ink: id });
    box(c, .36, .04, .64, u, .605, MOLD_V, K.liner);
    c.glowKit.add(new THREE.BoxGeometry(.32, .03, .6), { color: ['#ffb000', '#ff7a00', '#e85000'][k], glow: 3, at: L(c, u, .62, MOLD_V) });
  });
}

// ---- coal feed conveyor: roof hopper → over the crucible mouth -------------------------------
function buildCoalBelt(c) {
  const K = FNK, A = [5.05, 4.4, 7.7], B = [2.6, 7.2, 6.05]; // [u, v, y]
  const at = t => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
  const len = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
  cbox(c, .86, 1.3, 1.2, A[0], BTOP + .22 + .65, 4.2, K.steelRiv, .08);        // head hopper on the roof
  part(c, lathe([[.3, 0], [.62, .55]], 4), A[0], BTOP + .87 + .65, 4.2, K.slateDeep, { rot: [0, Math.PI / 4, 0] });
  conveyorBelt(c, [A, B], .62, { colors: ['#4a505c', '#3a3f4a'], idle: .2, busy: 1.1, glowIdle: .55, glowBusy: .65, curbs: false, lift: .13 });
  let { m } = spanMatrix(c, A, B, Z_FWD, .02); c.kit.add(new THREE.BoxGeometry(.8, .22, 1).scale(1, 1, len), { ...K.coal, matrix: m });
  const d = [B[1] - A[1], -(B[0] - A[0])], dl = Math.hypot(...d);
  for (const s of [-1, 1]) {
    const o = [d[0] / dl * s * .38, d[1] / dl * s * .38];
    ({ m } = spanMatrix(c, [A[0] + o[0], A[1] + o[1], A[2] + .2], [B[0] + o[0], B[1] + o[1], B[2] + .2], Z_FWD));
    c.kit.add(new THREE.BoxGeometry(.06, .22, 1).scale(1, 1, len), { ...K.gun, matrix: m });
  }
  const geos = [r => new THREE.DodecahedronGeometry(r, 0), r => new THREE.IcosahedronGeometry(r, 0)];
  for (let k = 0; k < 16; k++) {
    const t = .06 + k / 16 * .9, j = (k * 7) % 5 / 5 - .4, [u, v, y] = at(t);
    const g = geos[k % 2](.1 + (k % 3) * .03); g.rotateX(k * 1.3); g.rotateY(k * .7);
    part(c, g, u + d[0] / dl * j * .5, y + .22, v + d[1] / dl * j * .5, k % 3 ? K.coal : K.coalHi);
  }
  tube(c, .17, .78, B[0], B[2] - .05, B[1], 'x', K.steel);
  // trestle posts onto the left wing roof + a raking strut under the overhanging tail
  for (const t of [.2, .42]) {
    const [u, v, y] = at(t);
    for (const s of [-1, 1]) fnSpan(c, new THREE.BoxGeometry(.1, 1, .1), [u + d[0] / dl * s * .34, LB + .2, v + d[1] / dl * s * .34], [u + d[0] / dl * s * .34, y - .1, v + d[1] / dl * s * .34], K.steel);
  }
  { const [u, v, y] = at(.82); fnSpan(c, new THREE.BoxGeometry(.14, 1, .14), [u, LB + .1, LF - .15], [u, y - .12, v], K.steel); }
  for (const [dy, dv] of [[-.45, .1], [-.8, .18], [-1.1, .26]]) part(c, new THREE.DodecahedronGeometry(.07, 0), B[0] + dv, B[2] + dy, B[1], K.coal);
}

// ---- foundry block, portal casing, stack + ducts ---------------------------------------------
function buildBlock(c) {
  const K = FNK, D = c.d;
  // Left wing behind the crucible (lower, stepped) with cornice, pilasters, glowing window band + roof rail
  cbox(c, B0 - .3, LB, LF - .3, (B0 + .3) / 2, LB / 2, (LF + .3) / 2, K.redPanel, .04);
  cbox(c, B0 - .3 + .2, .2, LF - .3 + .2, (B0 + .3) / 2, LB + .1, (LF + .3) / 2, K.white, .05);
  for (const u of [.4, 1.5, 2.6, 3.7]) box(c, .3, LB - .1, .14, u, LB / 2, LF + .03, K.steel);
  box(c, B0 - .4, .16, .08, (B0 + .3) / 2, LB - .55, LF + .03, K.white);
  for (const u of [.95, 2.05, 3.15]) { box(c, .86, .9, .06, u, 3.2, LF + .02, K.liner); glow(c, 'wingWin', u, 3.2, LF + .06, .7, .74, .03, '#e86a14'); }
  for (const v of [.4, 2.0, 3.6, LF - .1]) box(c, .14, LB - .1, .3, .25, LB / 2, v, K.steel);
  for (let u = .45; u < B0; u += .75) tube(c, .03, .9, u, LB + .2 + .45, LF - .2, 'y', 'chrome');
  tube(c, .035, B0 - .3, (B0 + .3) / 2, LB + 1.1, LF - .2, 'x', 'chrome');
  // Back facade (v = .3): roll-up door, louvres + glowing slot windows, hazard plinth bands
  box(c, 1.5, 2.4, .06, 2.1, 1.2, .27, K.whiteLouver);
  box(c, 1.66, .14, .08, 2.1, 2.47, .27, K.hazard);
  for (const u of [1.3, 2.9]) box(c, .1, 2.5, .08, u, 1.25, .26, K.steel);
  for (const u of [.7, 3.5]) { box(c, .9, .5, .05, u, 3.6, .27, K.liner); glow(c, 'backWin', u, 3.6, .24, .76, .36, .03, '#e86a14'); }
  for (const [u0, u1] of [[.3, B0], [B0, T0], [T1, B1]]) box(c, u1 - u0 - .05, .16, .06, (u0 + u1) / 2, .35, .27, K.hazard);
  for (const u of [9.25]) { box(c, 1.0, 1.4, .05, u, 2.6, .27, K.whiteLouver); box(c, 1.1, .1, .07, u, 3.35, .27, K.white); }
  // Left wing roof: twin mushroom vents + a low service hatch
  for (const [u, v] of [[.9, 1.2], [.9, 2.6]]) {
    tube(c, .22, .7, u, LB + .2 + .35, v, 'y', K.steel);
    part(c, new THREE.CylinderGeometry(.18, .42, .28, 12), u, LB + .2 + .84, v, K.white);
  }
  cbox(c, 1.0, .35, 1.2, 2.9, LB + .2 + .17, 1.4, K.slateDeep, .06);
  // Wall wings + lintel over the tunnel
  cbox(c, T0 - B0, BTOP, BF - .3, (B0 + T0) / 2, BTOP / 2, (.3 + BF) / 2, K.redPanel, .04);
  cbox(c, B1 - T1, BTOP, BF - .3, (T1 + B1) / 2, BTOP / 2, (.3 + BF) / 2, K.redPanel, .04);
  box(c, T1 - T0, BTOP - MOUTH, BF - .3, TC - .001, (MOUTH + BTOP) / 2, (.3 + BF) / 2, K.red);
  // Roof slab with white cornice + base plinths
  cbox(c, B1 - B0 + .24, .22, BF - .1, (B0 + B1) / 2, BTOP + .11, (.3 + BF) / 2, K.white, .06);
  for (const u of [B0 - .04, B1 + .04]) box(c, .14, .55, BF - .4, u, .275, (.3 + BF) / 2, K.steel);
  // Gunmetal pilasters + rivet bands on the outer faces
  for (const [u, s] of [[B0, -1], [B1, 1]]) {
    for (const v of [.45, 2.2, 3.95, BF - .15]) box(c, .14, BTOP - .2, .3, u + s * .05, BTOP / 2, v, K.steel);
    box(c, .08, .16, BF - .4, u + s * .03, BTOP - .55, (.3 + BF) / 2, K.white);
    box(c, .06, .1, BF - .4, u + s * .02, 1.1, (.3 + BF) / 2, K.hazard);
  }
  // Front faces of the wings (beside the portal) — gunmetal frame
  box(c, B1 - (TC + 2.15), BTOP - .2, .1, (TC + 2.15 + B1) / 2, BTOP / 2, BF + .03, K.redRiv);
  // Tunnel liner + molten glow washing the walls
  for (const [u, s] of [[T0 + .03, 1], [T1 - .03, -1]]) {
    box(c, .05, MOUTH - MCH, BF - .5, u, (MOUTH - MCH) / 2, (.3 + BF) / 2 + .1, K.liner);
    glow(c, 'furnaceWall', u + s * .04, 1.8, (.3 + BF) / 2 + .1, .03, 2.3, BF - 1.0, '#b83406');
    for (let v = .9; v < BF - .2; v += 1.1) box(c, .07, 2.6, .12, u + s * .05, 1.8, v, K.steel);
    box(c, .08, .12, BF - .8, u + s * .05, 3.15, (.3 + BF) / 2 + .1, K.steel);
    fnSpan(c, new THREE.BoxGeometry(.05, 1, BF - .5), [u, MOUTH - MCH, (.3 + BF) / 2 + .1], [u + s * MCH, MOUTH - .03, (.3 + BF) / 2 + .1], K.liner);
    glow(c, 'furnaceSill', u + s * .045, .5, (.3 + BF) / 2 + .1, .03, .08, BF - .8, DG.warm);
  }
  box(c, T1 - T0 - 2 * MCH, .05, BF - .5, TC, MOUTH - .025, (.3 + BF) / 2 + .1, K.liner);
  glow(c, 'furnaceSlot', TC, MOUTH - .06, (.3 + BF) / 2 + .1, .5, .03, BF - 1.2, '#b8500c');
  box(c, T1 - T0 - .1, .02, D - .1 - (D - 6.95), TC, 0, (6.95 + .05) / 2, K.liner);

  // Cream beveled portal casing (front) + slate rims
  part(c, extrude(fnArch(0, [TC - 2.15, TC + 2.15, BTOP]), 1.25), 0, 0, BF + .6, K.creamPanel);
  part(c, extrude(fnArch(0, .3), .3), 0, 0, 6.95, K.slateRiv);
  part(c, extrude(fnArch(0, .08), .34), 0, 0, 6.97, K.steel);
  for (const u of [TC - 2.15, TC + 2.15]) cbox(c, .3, .5, 1.4, u, .25, 6.3, K.slateDeep, .06);
  cbox(c, 3.6, .16, 1.3, TC, BTOP + .08, 6.33, K.slateDeep, .06);
  // FOUNDRY nameplate
  cbox(c, 2.9, .82, .12, TC, 4.85, 7.12, K.slateDeep, .04);
  const pm = new THREE.Mesh(new THREE.BoxGeometry(2.7, .68, .04), new THREE.MeshBasicMaterial({ map: foundryPlateTexture() }));
  pm.position.set(...L(c, TC, 4.85, 7.2)); flat(pm); pm.userData.ownedMaterial = true; c.root.add(pm);
  // Back mouth: slate rim + plate
  part(c, extrude(fnArch(0, .3), .3), 0, 0, .3, K.slateRiv);
  cbox(c, 2.9, .82, .12, TC, 4.85, .1, K.slateDeep, .04);

  // White louvered roof hoods above the portal
  for (const u of [TC - 1, TC + 1.45]) {
    cbox(c, 1.1, 1.2, 1.0, u, BTOP + .22 + .6, BF - .6, K.white, .1);
    box(c, .9, .8, .04, u, BTOP + .22 + .55, BF - .08, K.whiteLouver);
  }
  // Upper foundry house (stepped back) with louvre band + big elbow ducts
  const UH = [TC - .5, B1 - .2, .55, 4.4, BTOP + .22, 8.9]; // u0 u1 v0 v1 y0 y1
  const [u0, u1, v0, v1, y0, y1] = UH;
  cbox(c, u1 - u0, y1 - y0, v1 - v0, (u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2, K.redPanel, .06);
  cbox(c, u1 - u0 + .2, .2, v1 - v0 + .2, (u0 + u1) / 2, y1 + .1, (v0 + v1) / 2, K.white, .08);
  for (const u of [u0, u1]) for (const v of [v0, v1]) box(c, .22, y1 - y0, .22, u, (y0 + y1) / 2, v, K.steel);
  box(c, u1 - u0 - .6, .7, .05, (u0 + u1) / 2, y1 - .8, v1 + .02, K.liner);
  box(c, u1 - u0 - .8, .5, .04, (u0 + u1) / 2, y1 - .8, v1 + .05, K.whiteLouver);
  box(c, u1 - u0 + .04, .14, v1 - v0 + .04, (u0 + u1) / 2, y0 + 1.1, (v0 + v1) / 2, K.white);
  for (const s of [0, 1]) glow(c, 'houseWin', u0 + .9 + s * 1.6, y0 + 2.2, v1 + .03, 1.1, .5, .03, '#e8701a');
  box(c, 1.35 * 2 + .7, .64, .05, u0 + 1.7, y0 + 2.2, v1 + .015, K.liner);
  // elbow ducts: up out of the house roof, over its left edge, down onto the lower roof
  for (const [v, r] of [[2.55, .34], [3.55, .28]]) {
    const ua = u0 + 1.1 + (v - 2.55) * .8, ub = u0 - .55, yt = y1 + 1.0;
    c.kit.add(sweep([[ua, y1 + .1, v], [ua, yt, v], [ub, yt, v], [ub, BTOP + .22, v]].map(p => L(c, p[0], p[1], p[2])), r, 14), { ...K.gun });
    for (const [u, y] of [[ua, y1 + .45], [ub, BTOP + .6], [ub, y1 - .5]]) tube(c, r * 1.22, .12, u, y, v, 'y', K.slateDeep);
    tube(c, r * 1.22, .12, (ua + ub) / 2, yt, v, 'x', K.slateDeep);
  }
  // Red & white striped ventilation stack
  const SU = B0 + .55, SV = 1.4, sy = BTOP + .22;
  cbox(c, 1.4, .5, 1.4, SU, sy + .25, SV, K.steelRiv, .12);
  const bands = 7, sh = 5.0;
  for (let k = 0; k < bands; k++) {
    const r0 = .62 - k * .025, r1 = .62 - (k + 1) * .025;
    part(c, new THREE.CylinderGeometry(r1, r0, sh / bands, 20), SU, sy + .5 + sh / bands * (k + .5), SV, k % 2 ? K.white : K.red);
  }
  ring(c, .64, .06, SU, sy + .5, SV, 'y', K.steel);
  tube(c, .48, .22, SU, sy + .5 + sh + .11, SV, 'y', K.steel);
  glowGeo(c, new THREE.CylinderGeometry(.36, .36, .04, 16), SU, sy + .5 + sh + .2, SV, '#ff8a22');
  for (const [k, r] of [[0, .4], [1, .55], [2, .72], [3, .86]]) {
    part(c, new THREE.IcosahedronGeometry(r, 1), SU - k * .3, sy + sh + 1.0 + k * .55, SV + .2 - k * k * .1, k % 2 ? K.smokeDark : K.smoke);
  }
  // Ladder up the stack
  for (const s of [-1, 1]) tube(c, .025, sh - .3, SU + s * .18, sy + .5 + sh / 2, SV + .72, 'y', 'chrome');
}

// ---- right side: back block + storage rack, deck, stairs, bank, hot pipe rails ---------------
function buildDeck(c) {
  const K = FNK, D = c.d;
  // back block (solid, up to 3.4) + storage scaffold with crates on top
  cbox(c, FN_W - B1, 3.4, DK0, (B1 + FN_W) / 2, 1.7, DK0 / 2, K.redPanel, .04);
  box(c, FN_W - B1 + .1, .18, DK0 + .1, (B1 + FN_W) / 2, 3.49, DK0 / 2, K.white);
  box(c, FN_W - B1 - .2, .12, .05, (B1 + FN_W) / 2, DK + .3, DK0 + .02, K.hazard);
  for (const u of [B1 + .3, FN_W - .3]) for (const v of [.2, DK0 - .2]) box(c, .1, 2.6, .1, u, 3.58 + 1.3, v, K.steel);
  for (const y of [4.6, 5.95]) {
    box(c, FN_W - B1 - .4, .08, DK0 - .2, (B1 + FN_W) / 2, y, DK0 / 2, K.steel);
    box(c, FN_W - B1 - .4, .1, .06, (B1 + FN_W) / 2, y + .55, DK0 - .2, K.steel);
  }
  for (const [u, y, w, h] of [[10.8, 3.58, .9, .7], [11.8, 3.58, .8, .9], [12.6, 3.58, .6, .5], [13.3, 3.58, .6, .7], [10.9, 4.64, .8, .7], [12.1, 4.64, .9, .6], [13.2, 4.64, .7, .5], [11.4, 5.99, 1.0, .6]]) {
    cbox(c, w, h, .9, u, y + h / 2, DK0 / 2, K.crate, .04);
    box(c, w + .02, .06, .92, u, y + h * .6, DK0 / 2, K.steel);
  }
  // Deck walls (outer side profile, red) + top surfaces
  const prof = [[DK0, DK], [DK1, DK], [DK2, 0]];
  const side = new THREE.Shape(); side.moveTo(DK0, 0); for (const [v, h] of prof) side.lineTo(v, h); side.closePath();
  for (const u of [FN_W - .1]) {
    const g = extrude(side, .2); g.rotateY(-Math.PI / 2); // shape x → +v (after rot), extrusion along u
    part(c, g, u, 0, 0, K.redPanel, { rot: [0, 0, 0] });
  }
  // concrete deck top + bank (smooth), surface follows physics exactly
  const quad = (u0, u1, a, b, kind) => {
    const ya = deckY(a), yb = deckY(b), pos = [u0, ya, a, u1, ya, a, u0, yb, b, u1, ya, a, u1, yb, b, u0, yb, b];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((x, i) => i % 3 === 0 ? x - c.w / 2 : i % 3 === 2 ? x - c.d / 2 : x), 3)); g.computeVertexNormals();
    c.kit.add(g, { ...kindOf(c, kind) });
  };
  quad(B1, FN_W - .2, DK0, DK1, K.tread);
  quad(B1, ST0 - .1, DK1, DK2, K.concrete);   // bank strip between the block and the stair cheek
  quad(ST1 + .12, FN_W - .2, DK1, DK2, K.concrete);
  box(c, FN_W - .2 - ST1, .03, .12, (ST1 + FN_W - .2) / 2, .015, DK2 + .06, K.hazard);
  box(c, ST0 - .1 - B1, .03, .12, (B1 + ST0 - .1) / 2, .015, DK2 + .06, K.hazard);
  // coping strip at the deck lip
  box(c, FN_W - B1 - .1, .08, .14, (B1 + FN_W - .1) / 2, DK + .04, DK1 + .02, K.hazard);
  // stair set (treads under the physics nose line)
  const n = 7, run = (DK2 - DK1) / n, rise = DK / n;
  for (let i = 1; i <= n; i++) {
    const h = DK - rise * i, v0 = DK1 + run * (i - 1);
    if (h > .001) box(c, ST1 - ST0, h, run, (ST0 + ST1) / 2, h / 2, v0 + run / 2, K.concrete);
    box(c, ST1 - ST0, .04, .08, (ST0 + ST1) / 2, h + rise - .02, v0 + .04, K.hazard);
  }
  // stair cheek walls (gunmetal)
  const cheek = new THREE.Shape(); cheek.moveTo(DK1, 0); cheek.lineTo(DK1, DK); cheek.lineTo(DK2, 0); cheek.closePath();
  for (const u of [ST0 + .02, ST1 + .06]) {
    const g = extrude(cheek, .12); g.rotateY(-Math.PI / 2);
    part(c, g, u, 0, 0, K.steel);
  }
  // Hot pipe rails: glowing orange tube + dark posts
  const floorAt = (u, v) => (u > ST0 && u < ST1 && v > DK1 && v < DK2) ? DK - rise * Math.ceil((v - DK1) / run - 1e-6) : terrainHeight(foundryTerrain, u, v);
  const hot = (pts, step = 1.4) => {
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], { m, len } = spanMatrix(c, a, b, Y_UP);
      c.glowKit.add(new THREE.CylinderGeometry(.1, .1, len + .02, 12), { color: '#ff6a00', glow: 2.5, matrix: m });
    }
    for (const q of pts) c.glowKit.add(new THREE.SphereGeometry(.1, 12, 8), { color: '#ff6a00', glow: 2.5, at: L(c, q[0], q[2], q[1]) });
    const total = pathLength(pts.map(q => [q[0], q[2], q[1]])), cnt = Math.max(2, Math.round(total / step));
    for (let i = 0; i <= cnt; i++) {
      const [u, y, v] = pointAt(pts.map(q => [q[0], q[2], q[1]]), .15 + (total - .3) * i / cnt), f = floorAt(u, v);
      const id = nextInkId();
      tube(c, .045, y - f - .08, u, (y + f - .08) / 2, v, 'y', K.gun, { ink: id });
      box(c, .18, .04, .18, u, f + .02, v, 'ink', { ink: id });
    }
  };
  hot(foundryGrind[0].pts); hot(foundryGrind[1].pts);
  // Orange process pipes along the right wall of the foundry block
  for (const [y, r] of [[4.85, .1], [5.12, .08]]) {
    c.glowKit.add(new THREE.CylinderGeometry(r, r, BF - DK0 - .4, 12).rotateX(Math.PI / 2), { color: '#ff6000', glow: 2.5, at: L(c, B1 + .14, y, (DK0 + BF) / 2) });
  }
  for (const v of [2.2, 3.6, 5.0]) box(c, .16, .5, .08, B1 + .07, 4.98, v, K.steel);
}

// Registered in FACTORY_PIECES (factory.js).
export const foundryHall = machine('Alloy Foundry Mill', 'foundry', 7, 5, '#e0483a', foundryTerrain, foundryGrind, hallZone(7, 5), c => {
  c.sig = '#ffa230'; // molten signature rail (hall colour stays deep red for HUD/minimap)
  buildBlock(c);
  buildCrucible(c);
  buildMolds(c);
  buildCoalBelt(c);
  buildDeck(c);
  // Center rail: conveyor only inside the bay, rail runs out onto the plaza
  const rail = foundryGrind.at(-1);
  conveyorBelt(c, [[TC, .05, 0], [TC, 6.95, 0]], 1.1);
  signatureRail(c, rail.pts, { brace: .62, floor: () => 0 });
}, { blurb: '14×10 m Tilting Crucible Foundry: INGOT + CARBON + HEAT → STEEL. Grind the glowing center rail through the pour bay, or the hot pipe rails down the stair bank.', labelY: 13.0, labelW: 6.4 });
