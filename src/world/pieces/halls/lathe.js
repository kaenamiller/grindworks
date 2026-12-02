// lathe hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { nextInkId, chamferBox, extrude } from '../geometry.js';

import {
  INK, HAZARD_AMBER, cachedTex, canvas2d, canvasTex, slab, bank, hallZone, machine, kindOf,
  L, part, box, cbox, tube, glow, glowGeo, mover, hazard, flat, spanMatrix, Y_UP, conveyorBelt, haloTexture,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 7. BEARING WORKS — 6×4 cells (12 m × 8 m) · "Ball-Run Tower"                    [FLIP hall]
//    Hero face = v = D. Left: slender glass tower (u 0.1–2.0) with a violet-lit zig-zag marble
//    run down its front face into a rotating sorting drum. Centre: riveted gunmetal works with a
//    periwinkle-framed drive-through mouth and BEARING WORKS plate. Right: amber resin vats.
//    Skate feature: FLIP GAP. Both the kicker (inside the mouth) and the landing bank (out front)
//    are 45° sectors of a giant cut-away ball bearing standing on edge: the ridden surface is the
//    polished outer raceway (inner face of the ring), the side cheeks carry the chrome ball row and
//    the periwinkle inner race. The lit precision-machining pit between them spins a glowing
//    workpiece on a lathe faceplate; exit lanes with chevron belts run either side.
// ---------------------------------------------------------------------------------------------
const LA_W = 6 * CELL, LA_D = 4 * CELL; // 12m × 8m
const LA_G0 = 3.9, LA_G1 = 8.1;         // ridden ring lane (4.2 m)
const LA_CK = .4;                       // bearing cheek thickness (lane dividers)
const LA_E0 = 2.4, LA_E1 = 9.6;         // exit lanes 2.4–3.5 and 8.5–9.6 (mouth opening)
const LA_TW = 2.0;                      // glass tower u 0.1–2.0
const LA_MH = 5.7, LA_MC = .7, LA_TOP = 8.6, LA_FRONT = 3.3; // mouth height · chamfer · roof · facade plane
// Giant bearing ring geometry (hall-local metres). Raceway radius R, tangent to the floor at the
// hall edge, so the 2.4 m run tops out at a 45° lip just under 1 m tall.
const LA_R = 3.4, LA_LIP = 2.4, LA_TH = Math.asin(LA_LIP / LA_R), LA_H = LA_R - Math.sqrt(LA_R ** 2 - LA_LIP ** 2);
const LA_RI = LA_R - 1.5;               // inner race bore radius (cheek top edge)
const LA_FACE = .06;                    // vertical cut face at each lip
const LA_N = 18;

/** Ride surface profile along v: back ring (kicker) → pit → front ring (landing), mirrored. */
// The skater's 0.25 m look-ahead crest-launches ~0.2 m before the lip, so the last 0.2 m eases off
// the arc (physics lip 5 cm under the visual one): a flip started on the very first air frame clears it.
const LA_EASE = LA_LIP - .21, LA_LIPH = .935;
function laRideProfile() {
  const half = [];
  for (let k = 0; k <= LA_N; k++) {
    const a = LA_TH * k / LA_N, v = LA_R * Math.sin(a);
    if (v < LA_EASE - .01) half.push([v, LA_R * (1 - Math.cos(a))]);
  }
  half.push([LA_EASE, LA_R - Math.sqrt(LA_R ** 2 - LA_EASE ** 2)], [LA_LIP, LA_LIPH]);
  const back = half, front = half.slice().reverse().map(([v, h]) => [LA_D - v, h]);
  return [...back, [LA_LIP + LA_FACE, 0], [LA_D - LA_LIP - LA_FACE, 0], ...front].map(([v, h]) => [+v.toFixed(4), +h.toFixed(4)]);
}
/** Cheek (lane divider) top profile: inner-race bore arc, radial cut down to the lip, vertical face. */
function laCheekTop() {
  const half = [];
  for (let k = 0; k <= LA_N; k++) { const a = LA_TH * k / LA_N; half.push([LA_RI * Math.sin(a), LA_R - LA_RI * Math.cos(a)]); }
  half.push([LA_LIP, LA_H]);
  const back = half, front = half.slice().reverse().map(([v, h]) => [LA_D - v, h]);
  return [...back, [LA_LIP + LA_FACE, 0], [LA_D - LA_LIP - LA_FACE, 0], ...front].map(([v, h]) => [+v.toFixed(4), +h.toFixed(4)]);
}
const hidden = s => ({ ...s, hidden: true }); // physics-only; bespoke geometry draws it
const latheTerrain = [
  hidden(slab(.1, .3, LA_TW, 3.9, 13.2)),                 // glass ball-run tower + front track
  hidden(slab(LA_TW, .2, LA_E0, 3.65, LA_TOP)),           // left mouth jamb
  hidden(slab(LA_E1, .2, LA_W, 3.65, LA_TOP + .2)),       // right works block
  hidden(slab(.1, 3.9, 2.3, 6.7, 2.45)),                 // sorting drum on its A-frame
  hidden(slab(9.75, 3.65, 11.95, 7.3, 4.7)),              // resin vat stand
  hidden(bank(LA_G0 - LA_CK, 0, LA_G0, LA_D, laCheekTop())),  // bearing cheeks (lane dividers)
  hidden(bank(LA_G1, 0, LA_G1 + LA_CK, LA_D, laCheekTop())),
  hidden(bank(LA_G0, 0, LA_G1, LA_D, laRideProfile())),   // kicker ring → pit → landing ring
  hidden(slab(4.1, LA_D / 2 - .42, 5.0, LA_D / 2 + .42, .8)),   // pit lathe: headstock
  hidden(slab(5.0, LA_D / 2 - .36, 7.15, LA_D / 2 + .56, .66)),  //   workpiece + tool carriage
  hidden(slab(7.15, LA_D / 2 - .32, 7.75, LA_D / 2 + .32, .62)), //   tailstock
];
const latheGrind = [];

const LK = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#e6dcc4', trim: 'panel', scale: .5 },
  white: { color: '#f2efe7' }, slate: { color: '#9aabc4' }, slateDeep: { color: '#5b6d8b' },
  gun: { color: '#7d889c' }, gunRiv: { color: '#7d889c', trim: 'rivets', scale: .5 }, gunDeep: { color: '#4a556a' },
  steel: { color: '#4f5a6c' }, liner: { color: '#262b36' }, tunnel: { color: '#3d4660', trim: 'panel', scale: .5 }, louver: { color: '#4f5a6c', trim: 'louver', scale: .5 },
  peri: { color: '#868de6' }, periAcc: { color: '#6a72d8' }, periDeep: { color: '#555cc0' },
  race: { color: '#b1bccf' }, chrome: { color: '#d6deea' }, ball: { color: '#eef3fa' },
  rust: { color: '#c0612f' }, copper: { color: '#e3904a' }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 },
  resin: { color: '#f2952c', glow: .5 }, resinHot: { color: '#ffc04a', glow: 1.5 }, hot: { color: '#ff8a2a', glow: 3 },
  violet: { color: '#a678ff', glow: 2 },
};
const VIOLET = '#6a34d6', PIT = '#4b55cc', RESIN = '#ffab3a'; // glow mesh runs ~2.4× when busy: keep these deep so the hue survives

function laPlateTexture() {
  return cachedTex('plate:BEARING-WORKS', () => {
    const { c, g } = canvas2d(512, 112);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 112);
    g.fillStyle = '#6a7894'; g.fillRect(6, 6, 500, 100);
    g.fillStyle = '#4c5870'; g.fillRect(14, 14, 484, 84);
    g.fillStyle = '#8796b2'; g.fillRect(14, 14, 484, 4);
    for (const [x, y] of [[28, 28], [484, 28], [28, 84], [484, 84]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#c4ceda'; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 64px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = INK; g.strokeText('BEARING WORKS', 256, 60, 430);
    g.fillStyle = '#e9eef6'; g.fillText('BEARING WORKS', 256, 60, 430);
    return canvasTex(c);
  });
}
function laGraffitiTexture() {
  return cachedTex('graffiti:bearing', () => {
    const { c, g } = canvas2d(256, 128);
    g.clearRect(0, 0, 256, 128);
    const blob = (x, y, w, h, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, w, h, -.2, 0, Math.PI * 2); g.fill(); };
    blob(70, 70, 60, 34, '#7a5cff'); blob(150, 62, 70, 38, '#2fc7e8'); blob(205, 80, 44, 30, '#ff6fb5');
    g.font = 'italic 900 58px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = INK; g.strokeText('SPIN!', 132, 70);
    g.fillStyle = '#ffe36b'; g.fillText('SPIN!', 132, 70);
    g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.strokeText('SPIN!', 132, 66);
    return canvasTex(c);
  });
}

/** Geometry `geo` (long axis +Y) spanning two [u, y, v] points. */
function laSpan(c, geo, a, b, kind, kit = c.kit) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Extrude a polygon drawn in the (v, y) plane across u0..u1. */
function laVY(c, pts, u0, u1, kind, o = {}) {
  const s = new THREE.Shape(); s.moveTo(...pts[0]); for (const q of pts.slice(1)) s.lineTo(...q); s.closePath();
  return part(c, extrude(s, u1 - u0), (u0 + u1) / 2, 0, 0, kind, { ...o, rot: [0, -Math.PI / 2, 0] });
}
/** Extrude a polygon drawn in the (u, y) plane across depth d centred at v. */
function laUY(c, pts, v, d, kind) {
  const s = new THREE.Shape(); s.moveTo(...pts[0]); for (const q of pts.slice(1)) s.lineTo(...q); s.closePath();
  return part(c, extrude(s, d), 0, 0, v, kind);
}
const laMouth = (g = 0) => {
  const a = LA_E0 - g, b = LA_E1 + g, h = LA_MH + g, ch = LA_MC + g * .4;
  return [[a, 0], [a, h - ch], [a + ch, h], [b - ch, h], [b, h - ch], [b, 0]];
};
const laBand = (gIn, gOut) => [...laMouth(gOut), ...laMouth(gIn).reverse()];

/**
 * One giant cut-away bearing sector. `vc` = ring axis v (on the hall edge), `s` = +1 if the pit lies
 * toward +v. Ridden raceway (radius R) + side cheeks with chrome ball row and periwinkle inner race.
 */
function laBearing(c, vc, s, label) {
  const P = (r, a) => [vc + s * r * Math.sin(a), LA_R - r * Math.cos(a)];
  const arc = (r, a0, a1, n = LA_N) => Array.from({ length: n + 1 }, (_, k) => P(r, a0 + (a1 - a0) * k / n));
  const lipV = vc + s * LA_LIP;
  // Raceway body (ridden): polished race steel, solid to the floor, vertical cut face at the lip.
  laVY(c, [...arc(LA_R, 0, LA_TH, 36), [lipV, 0], [vc, 0]], LA_G0, LA_G1, LK.race);
  // Outer race band seen on the cut face + underside skirt (chrome, just proud of the body).
  const rO = LA_R + .42, aO = Math.asin(LA_LIP / rO);
  laVY(c, [[lipV + s * .012, LA_H - .05], [lipV + s * .012, LA_R - Math.sqrt(rO * rO - LA_LIP * LA_LIP)], [lipV + s * .012, -.02], [lipV + s * .045, -.02], [lipV + s * .045, LA_H - .05]],
    LA_G0 + .02, LA_G1 - .02, LK.gunDeep);
  // Periwinkle raceway shoulder stripes + white edge lines either side of the ridden lane.
  for (const [u0, u1, k] of [[LA_G0, LA_G0 + .14, LK.peri], [LA_G1 - .14, LA_G1, LK.peri], [LA_G0 + .14, LA_G0 + .2, LK.white], [LA_G1 - .2, LA_G1 - .14, LK.white]]) {
    laVY(c, [...arc(LA_R - .012, 0, LA_TH, 36), ...arc(LA_R + .06, LA_TH, 0, 36)], u0, u1, k);
  }
  for (const du of [-.95, .95]) laVY(c, [...arc(LA_R - .014, 0, LA_TH, 36), ...arc(LA_R + .05, LA_TH, 0, 36)], (LA_G0 + LA_G1) / 2 + du - .05, (LA_G0 + LA_G1) / 2 + du + .05, LK.periDeep);
  // Lip: chrome coping + hazard strip on the last 30 cm of the face.
  tube(c, .07, LA_G1 - LA_G0 + .02, (LA_G0 + LA_G1) / 2, LA_H - .02, lipV - s * .05, 'x', LK.chrome);
  const ah = LA_TH - .2 / LA_R, ph = P(LA_R - .015, ah);
  box(c, LA_G1 - LA_G0 - .44, .025, .32, (LA_G0 + LA_G1) / 2, ph[1], ph[0], LK.hazard, { rot: [-s * ah, 0, 0] });
  // Cut face: dark inspection skin, lit periwinkle race slots, graffiti panel facing the pit.
  box(c, LA_G1 - LA_G0 - .2, LA_H - .2, .03, (LA_G0 + LA_G1) / 2, LA_H / 2 - .05, lipV + s * .05, LK.liner);
  glow(c, 'raceSlot', (LA_G0 + LA_G1) / 2, LA_H - .22, lipV + s * .07, LA_G1 - LA_G0 - .5, .05, .02, VIOLET);
  if (label) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2 * .6), new THREE.MeshBasicMaterial({ map: laGraffitiTexture(), transparent: true, depthWrite: false }));
    m.position.set(...L(c, (LA_G0 + LA_G1) / 2, LA_H * .42, lipV + s * .075)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  }
  // Cheeks (bearing side plates = lane dividers): full cut-away cross-section on both faces.
  const cheekPoly = [...arc(LA_RI, 0, LA_TH), P(LA_R, LA_TH), [lipV, 0], [vc, 0]];
  for (const [u0, u1] of [[LA_G0 - LA_CK, LA_G0], [LA_G1, LA_G1 + LA_CK]]) {
    const id = nextInkId(), uc = (u0 + u1) / 2;
    laVY(c, cheekPoly, u0, u1, LK.gunDeep, { ink: id });
    // Outer race (chrome) under the raceway, clipped by the lip plane.
    laVY(c, [...arc(LA_R - .02, 0, LA_TH, 30), [lipV, LA_R - Math.sqrt(rO * rO - LA_LIP * LA_LIP)], ...arc(rO, aO, 0, 30)], u0 - .03, u1 + .03, LK.chrome);
    laVY(c, [...arc(rO, 0, aO, 30), [lipV, LA_R - Math.sqrt((rO + .12) ** 2 - LA_LIP * LA_LIP)], ...arc(rO + .12, Math.asin(LA_LIP / (rO + .12)), 0, 30)], u0 - .035, u1 + .035, LK.peri);
    // Ball cage groove (dark) + inner race (periwinkle) + white bore trim.
    laVY(c, [...arc(LA_RI + .58, 0, LA_TH), ...arc(LA_RI, LA_TH, 0)], u0 - .03, u1 + .03, LK.peri);
    laVY(c, [...arc(LA_RI - .005, 0, LA_TH), ...arc(LA_RI + .07, LA_TH, 0)], u0 - .045, u1 + .045, LK.white);
    laVY(c, [P(LA_RI, LA_TH), P(LA_R, LA_TH), P(LA_R, LA_TH - .025), P(LA_RI, LA_TH - .03)], u0 - .045, u1 + .045, LK.white);
    // Chrome balls riding the race, bulging through both faces of the cheek.
    const rb = LA_R - .46, n = 5;
    for (let k = 0; k < n; k++) {
      const a = .12 + (LA_TH - .2) * k / (n - 1), [v, y] = P(rb, a);
      part(c, new THREE.SphereGeometry(.4, 20, 14), uc, y, v, LK.ball);
      for (const su of [-1, 1]) glowGeo(c, new THREE.TorusGeometry(.4, .03, 6, 24), uc + su * (LA_CK / 2 + .005), y, v, VIOLET, [0, Math.PI / 2, 0]);
    }
    // Bolted foot plate where the ring meets the floor.
    box(c, LA_CK + .2, .08, 1.0, uc, .04, vc + s * .5, LK.steel);
  }
}

export const latheHall = machine('Bearing Works', 'lathe', 6, 4, '#6a72d8', latheTerrain, latheGrind, hallZone(6, 4, 6.0), c => {
  const W = c.w, D = c.d, K = LK;
  c.sig = '#9aa4ff';
  // ---- GIANT BEARING RAMPS + LIT MACHINING PIT -------------------------------------------------
  laBearing(c, 0, 1, false);   // kicker inside the mouth
  laBearing(c, D, -1, true);   // landing bank out front (graffiti on the pit face)
  const pv0 = LA_LIP + LA_FACE, pv1 = D - LA_LIP - LA_FACE, pm = D / 2, uc = (LA_G0 + LA_G1) / 2;
  box(c, LA_G1 - LA_G0, .02, pv1 - pv0, uc, .011, pm, K.liner);
  for (const v of [pv0 + .35, pv1 - .35]) glow(c, 'pitGrid', uc, .03, v, LA_G1 - LA_G0 - .5, .02, .06, PIT);
  for (const u of [LA_G0 + .3, LA_G1 - .3]) glow(c, 'pitGrid', u, .03, pm, .06, .02, pv1 - pv0 - .5, PIT);
  // Horizontal precision lathe across the pit: headstock + spinning faceplate and red-hot
  // workpiece, stroking tool carriage throwing sparks, tailstock. Stays under 0.85 m (has physics).
  cbox(c, 3.6, .18, .7, uc, .09, pm, K.gunDeep, .04);                                   // bed
  for (const dv of [-.2, .2]) box(c, 3.5, .03, .08, uc, .195, pm + dv, K.chrome);       // ways
  cbox(c, .85, .78, .8, 4.55, .39, pm, K.peri, .08);                                     // headstock
  box(c, .87, .1, .82, 4.55, .7, pm, K.white);
  glow(c, 'headLamp', 4.55, .45, pm + .41, .4, .1, .02, PIT);
  const spin = mover(c, 'workSpindle', { kind: 'rotate', axis: 'x', speed: 9, idle: 1.2 }, 5.02, .45, pm);
  const X = g => g.rotateZ(Math.PI / 2);
  spin.kit.add(X(new THREE.CylinderGeometry(.42, .42, .1, 28)), { ...K.slate });
  for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3; spin.kit.add(new THREE.BoxGeometry(.12, .2, .12), { ...K.periAcc, at: [.1, Math.cos(a) * .25, Math.sin(a) * .25] }); }
  spin.kit.add(X(new THREE.CylinderGeometry(.17, .17, 1.9, 18)), { ...K.hot, at: [1.0, 0, 0] });
  for (const x of [.55, 1.25]) spin.kit.add(X(new THREE.CylinderGeometry(.2, .2, .1, 18)), { ...K.resinHot, at: [x, 0, 0] });
  spin.kit.add(X(new THREE.CylinderGeometry(.13, .13, .14, 14)), { ...K.liner, at: [.9, 0, 0] });
  cbox(c, .55, .62, .6, 7.45, .31, pm, K.peri, .06);                                     // tailstock
  part(c, new THREE.ConeGeometry(.1, .25, 12), 7.06, .45, pm, K.chrome, { rot: [0, 0, Math.PI / 2] });
  tube(c, .1, .25, 7.25, .45, pm, 'x', K.steel);
  const car = mover(c, 'toolCarriage', { kind: 'stroke', axis: 'x', travel: 1.1, speed: 1.6 }, 5.55, .2, pm + .38);
  car.kit.add(chamferBox(.5, .28, .32, .04), { ...K.white, at: [0, .14, 0] });
  car.kit.add(new THREE.BoxGeometry(.1, .08, .3), { ...K.steel, at: [0, .28, -.2] });
  for (const [x, y, z] of [[.05, .42, -.32], [.14, .55, -.2], [-.08, .5, -.12], [.2, .38, -.05], [-.15, .62, -.25], [.25, .6, -.1]]) car.kit.add(new THREE.OctahedronGeometry(.05, 0), { color: '#ffd27a', glow: 3, at: [x, y, z] });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#ff9a3c', transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.position.set(...L(c, 6.0, .6, pm)); halo.scale.set(3.4, 1.4, 1); halo.name = 'pitHalo'; flat(halo); halo.userData.ownedMaterial = true; c.root.add(halo);
  // Painted hazard edges where the pit opens onto the exit lanes.
  for (const u of [LA_G0 + .08, LA_G1 - .08]) box(c, .12, .012, pv1 - pv0, u, .022, pm, K.hazard);
  // Exit lanes either side: chevron belts on the floor.
  for (const lu of [(LA_E0 + LA_G0 - LA_CK) / 2, (LA_G1 + LA_CK + LA_E1) / 2]) {
    conveyorBelt(c, [[lu, .05, 0], [lu, D - .05, 0]], .78, { colors: [c.sig, HAZARD_AMBER], idle: .9, busy: 2.6, glowIdle: 1.2, curbs: false });
  }

  // ---- WORKS BLOCK: riveted gunmetal shell with the drive-through mouth --------------------------
  const BV0 = .2, BV1 = LA_FRONT, BD = BV1 - BV0, BC = (BV0 + BV1) / 2;
  laUY(c, [[LA_TW, 0], [LA_TW, LA_TOP], [W, LA_TOP], [W, 0], ...laMouth(0).reverse()], BC, BD, K.gunRiv);
  laUY(c, laBand(-.06, 0), BC, BD - .02, K.tunnel);                        // panelled tunnel liner
  // Cream lower walls on the right block (front, side, back) + hazard base.
  for (const [v, s] of [[BV1, 1], [BV0, -1]]) {
    box(c, W - LA_E1 - .45 - .1, LA_MH - .5, .05, (LA_E1 + .45 + W) / 2 - .05, (LA_MH - .5) / 2 + .1, v + s * .025, K.creamPanel);
    box(c, W - LA_E1 - .45 - .1, .28, .07, (LA_E1 + .45 + W) / 2 - .05, .3, v + s * .04, K.hazard);
  }
  box(c, .05, LA_MH - .5, BD - .1, W + .025, (LA_MH - .5) / 2 + .1, BC, K.creamPanel);
  box(c, .07, .28, BD - .1, W + .04, .3, BC, K.hazard);
  // Side-door on the right flank + vent louvers.
  box(c, .06, 2.2, 1.0, W + .04, 1.25, BC, K.liner);
  box(c, .08, .14, 1.16, W + .05, 2.42, BC, K.peri);
  box(c, .06, 1.1, 2.0, W + .03, 6.6, BC, K.louver);
  // Periwinkle cornice + corner posts + white trim (the reference's violet frame).
  cbox(c, W - LA_TW + .2, .5, BD + .3, (LA_TW + W) / 2, LA_TOP - .05, BC, K.peri, .1);
  box(c, W - LA_TW - .3, .06, BD - .2, (LA_TW + W) / 2, LA_TOP + .22, BC, K.slate);
  box(c, W - LA_TW + .26, .06, BD + .36, (LA_TW + W) / 2, LA_TOP - .3, BC, K.white);
  for (const v of [BV0, BV1]) for (const u of [W - .1]) cbox(c, .34, LA_TOP - .2, .34, u, (LA_TOP - .2) / 2, v, K.peri, .06);
  for (const [v, s] of [[BV1, 1], [BV0, -1]]) {
    // Thick periwinkle mouth frame with white inner lip + dark outer bead.
    laUY(c, laBand(0, .46), v + s * .15, .34, K.peri);
    laUY(c, laBand(-.02, .1), v + s * .17, .36, K.white);
    laUY(c, laBand(.46, .54), v + s * .1, .22, K.periDeep);
    // Hazard bands at the frame feet and along the header.
    for (const u of [LA_E0 - .23, LA_E1 + .23]) box(c, .5, .5, .06, u, .3, v + s * .33, K.hazard);
    hazard(c, (LA_E1 + .54 + W - .3) / 2, LA_MH + .25, v + s * .04, W - .3 - LA_E1 - .54, .26, .06);
    // Riveted nameplate + violet underglow strip.
    cbox(c, 5.5, 1.36, .14, (LA_E0 + LA_E1) / 2, 7.25, v + s * .07, K.peri, .06);
    const m = new THREE.Mesh(new THREE.BoxGeometry(5.2, 5.2 * 112 / 512, .04), new THREE.MeshBasicMaterial({ map: laPlateTexture() }));
    m.position.set(...L(c, (LA_E0 + LA_E1) / 2, 7.25, v + s * .16)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
    glow(c, 'mouthStrip', (LA_E0 + LA_E1) / 2, LA_MH - .1, v - s * .2, LA_E1 - LA_E0 - 1.8, .06, .12, VIOLET);
    // Wall lamp beside the right door.
    glow(c, 'lamp', W - .9, 3.2, v + s * .06, .3, .18, .04, '#fff0c8');
  }
  // Tunnel interior: violet glow strips on both walls + ceiling light bars.
  for (const [u, s] of [[LA_E0 + .03, 1], [LA_E1 - .03, -1]]) {
    glow(c, 'tunnelWall', u, 2.2, BC, .03, .1, BD - .6, VIOLET);
    glow(c, 'tunnelWall', u, 3.6, BC, .03, .1, BD - .6, PIT);
  }
  for (const v of [1.0, 2.5]) glow(c, 'ceiling', (LA_E0 + LA_E1) / 2, LA_MH - .1, v, LA_E1 - LA_E0 - 2, .05, .16, '#e6e9ff');
  // Roof: raised light plant block, louvered vents, beacon.
  cbox(c, 5.0, .9, 2.2, 6.4, LA_TOP + .45 + .15, BC, K.white, .1);
  box(c, 5.06, .14, 2.26, 6.4, LA_TOP + 1.05 + .07, BC, K.peri);
  box(c, 3.4, .5, .05, 6.4, LA_TOP + .6, BC + 1.12, K.louver);
  cbox(c, 1.4, .9, 1.4, 10.6, LA_TOP + .45 + .15, 1.6, K.gun, .08);
  box(c, 1.1, .5, .05, 10.6, LA_TOP + .65, 2.32, K.louver);
  tube(c, .08, 1.4, 3.3, LA_TOP + .85, 1.2, 'y', K.steel);
  glowGeo(c, new THREE.SphereGeometry(.16, 10, 8), 3.3, LA_TOP + 1.65, 1.2, VIOLET);

  // ---- GLASS BALL-RUN TOWER (left) -------------------------------------------------------------
  const TU0 = .1, TU1 = LA_TW, TV0 = .3, TV1 = 3.2, TUc = (TU0 + TU1) / 2, TVc = (TV0 + TV1) / 2, TB = 1.5, TT = 12.0;
  cbox(c, TU1 - TU0 + .1, TB, TV1 - TV0 + .1, TUc, TB / 2, TVc, K.cream, .08);     // cream plinth
  box(c, TU1 - TU0 + .14, .2, TV1 - TV0 + .14, TUc, TB - .1, TVc, K.peri);
  box(c, .7, 1.1, .05, TUc, .6, TV1 + .06, K.liner);                                // service door
  box(c, .84, .1, .07, TUc, 1.2, TV1 + .07, K.white);
  box(c, TU1 - TU0, .2, .06, TUc, .1, TV1 + .07, K.hazard);
  // Core + internal spiral shelves seen through the glass.
  tube(c, .28, TT - TB, TUc, (TB + TT) / 2, TVc, 'y', K.slateDeep);
  for (let k = 0; k < 5; k++) {
    const y = TB + 1.2 + k * 2.0, a = k * 2.2;
    laSpan(c, new THREE.BoxGeometry(.45, 1, .06), [TUc + Math.cos(a) * .5, y, TVc + Math.sin(a) * .5], [TUc + Math.cos(a + 1.3) * .55, y - 1.2, TVc + Math.sin(a + 1.3) * .55], K.slateDeep);
    glowGeo(c, new THREE.SphereGeometry(.1, 10, 8), TUc + Math.cos(a) * .6, y + .1, TVc + Math.sin(a) * .6, VIOLET);
  }
  // Frame: periwinkle corner posts + slate floor rings + white trim.
  for (const u of [TU0 + .1, TU1 - .1]) for (const v of [TV0 + .1, TV1 - .1]) cbox(c, .22, TT - TB, .22, u, (TB + TT) / 2, v, K.peri, .04);
  for (let y = TB + 2.6; y < TT - .5; y += 2.6) {
    box(c, TU1 - TU0 + .04, .14, TV1 - TV0 + .04, TUc, y, TVc, K.slate);
  }
  // Transparent glazing (one draw) + white highlight streaks.
  const glassGeo = [];
  for (const [w, d, u, v] of [[TU1 - TU0 - .2, .03, TUc, TV1 - .1], [TU1 - TU0 - .2, .03, TUc, TV0 + .1], [.03, TV1 - TV0 - .2, TU0 + .1, TVc], [.03, TV1 - TV0 - .2, TU1 - .1, TVc]]) {
    glassGeo.push(new THREE.BoxGeometry(w, TT - TB, d).translate(...L(c, u, (TB + TT) / 2, v)));
  }
  const glass = new THREE.Mesh(mergeGlass(glassGeo), new THREE.MeshBasicMaterial({ color: '#a8dcff', transparent: true, opacity: .4, depthWrite: false }));
  glass.name = 'towerGlass'; flat(glass); glass.userData.ownedMaterial = true; c.root.add(glass);
  for (const [y, h] of [[4.2, 1.6], [7.6, 2.2], [10.4, 1.2]]) {
    part(c, new THREE.BoxGeometry(.07, h, .02), TU0 + .55, y, TV1 - .06, K.white, { rot: [0, 0, -.5] });
    part(c, new THREE.BoxGeometry(.04, h * .7, .02), TU0 + .8, y - .1, TV1 - .06, K.white, { rot: [0, 0, -.5] });
  }
  // Cap: periwinkle crown, white band, roof hat + lift wheel housing.
  cbox(c, TU1 - TU0 + .3, .9, TV1 - TV0 + .3, TUc, TT + .45, TVc, K.peri, .1);
  box(c, TU1 - TU0 + .36, .1, TV1 - TV0 + .36, TUc, TT + .1, TVc, K.white);
  cbox(c, TU1 - TU0 - .2, .35, TV1 - TV0 - .2, TUc, TT + 1.07, TVc, K.slate, .08);
  box(c, TU1 - TU0 - .5, .3, .05, TUc, TT + .5, TV1 + .16, K.liner);
  glow(c, 'crown', TUc, TT + .5, TV1 + .19, TU1 - TU0 - .7, .14, .03, VIOLET);
  // Ball lift wheel spinning inside the top of the glass (feeds the run).
  const lift = mover(c, 'liftWheel', { kind: 'rotate', axis: 'x', speed: 2.2, idle: .4 }, TUc, TT - 1.1, TVc);
  lift.kit.add(new THREE.TorusGeometry(.62, .05, 6, 28), { ...K.chrome, rot: [0, Math.PI / 2, 0] });
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4;
    lift.kit.add(new THREE.SphereGeometry(.11, 10, 8), { ...K.ball, at: [0, Math.cos(a) * .62, Math.sin(a) * .62] });
    lift.kit.add(new THREE.BoxGeometry(.04, .62, .04), { ...K.steel, at: [0, Math.cos(a) * .31, Math.sin(a) * .31], rot: [a, 0, 0] });
  }
  // Exterior zig-zag marble run on the hero face: six violet-lit runs, chrome balls, turn cups.
  const RV = TV1 + .38, ua = TU0 + .2, ubAt = y => (y > 6 ? 2.75 : 1.68), runs = 6, yTop = TT - .5, drop = 1.25, step = 1.5;
  const nodes = [];
  for (let k = 0; k < runs; k++) {
    const y0 = yTop - k * step, [u0, u1] = k % 2 ? [ubAt(y0), ua] : [ua, ubAt(y0 - drop)];
    nodes.push([[u0, y0], [u1, y0 - drop]]);
  }
  const trackId = nextInkId();
  for (const [[u0, y0], [u1, y1]] of nodes) {
    const a = [u0, y0, RV], b = [u1, y1, RV];
    laSpan(c, new THREE.BoxGeometry(.08, 1, .46), [a[0], a[1] - .12, a[2]], [b[0], b[1] - .12, b[2]], K.white, c.kit);
    for (const dv of [-.21, .21]) laSpan(c, new THREE.CylinderGeometry(.04, .04, 1, 8), [a[0], a[1], a[2] + dv], [b[0], b[1], b[2] + dv], K.chrome);
    laSpan(c, new THREE.BoxGeometry(.07, 1, .42), [a[0], a[1] - .2, a[2]], [b[0], b[1] - .2, b[2]], K.periAcc);
    laSpan(c, new THREE.BoxGeometry(.05, 1, .62), [a[0], a[1] - .26, a[2]], [b[0], b[1] - .26, b[2]], { color: VIOLET, glow: 1 }, c.glowKit);
    const len = Math.hypot(u1 - u0, y1 - y0), n = Math.floor(len / .4);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      part(c, new THREE.SphereGeometry(.16, 14, 10), u0 + (u1 - u0) * t, y0 + (y1 - y0) * t + .08, RV, K.ball);
      glowGeo(c, new THREE.SphereGeometry(.07, 8, 6), u0 + (u1 - u0) * t, y0 + (y1 - y0) * t - .1, RV + .24, VIOLET);
    }
    // Brackets back to the glass.
    for (const [u, y] of [[u0, y0], [u1, y1]]) box(c, .08, .08, RV - TV1, Math.min(Math.max(u, TU0 + .15), TU1 - .15), y - .25, (RV + TV1) / 2, K.steel, { ink: trackId });
  }
  for (let k = 0; k < runs; k++) {
    // Turn cups joining run k's low end to run k+1's high end.
    const [u, y] = nodes[k][1], yNext = k + 1 < runs ? nodes[k + 1][0][1] : y;
    part(c, new THREE.CylinderGeometry(.24, .2, Math.max(.3, y - yNext + .3), 16), u, (y + yNext) / 2 - .1, RV, K.peri);
    glowGeo(c, new THREE.TorusGeometry(.25, .035, 6, 20), u, y + .06, RV, VIOLET, [Math.PI / 2, 0, 0]);
    part(c, new THREE.SphereGeometry(.13, 14, 10), u, y + .1, RV, K.ball);
  }
  part(c, new THREE.CylinderGeometry(.24, .2, .5, 16), nodes[0][0][0], nodes[0][0][1] - .1, RV, K.peri);
  // Feed chute from the last cup down into the sorting drum.
  const lastEnd = nodes[runs - 1][1], DU = 1.15, DY = 1.55, DV = 5.1;
  laSpan(c, new THREE.BoxGeometry(.3, 1, .3), [lastEnd[0], lastEnd[1] - .3, RV], [DU - .45, DY + .9, DV - .5], K.white);
  laSpan(c, new THREE.BoxGeometry(.04, 1, .4), [lastEnd[0], lastEnd[1] - .48, RV], [DU - .45, DY + .72, DV - .5], { color: VIOLET, glow: 1 }, c.glowKit);
  for (const t of [.3, .6]) part(c, new THREE.SphereGeometry(.12, 12, 8), lastEnd[0] + (DU - .45 - lastEnd[0]) * t, lastEnd[1] - .1 + (DY + 1.1 - lastEnd[1]) * t, RV + (DV - .5 - RV) * t, K.ball);

  // ---- SORTING DRUM on a rust A-frame ----------------------------------------------------------
  const drum = mover(c, 'sortDrum', { kind: 'rotate', axis: 'x', speed: 2.6, idle: .3 }, DU, DY, DV);
  drum.kit.add(X(new THREE.CylinderGeometry(.78, .78, 1.5, 28)), { ...K.race });
  for (const x of [-.72, .72]) drum.kit.add(X(new THREE.CylinderGeometry(.84, .84, .14, 28)), { ...K.peri, at: [x, 0, 0] });
  drum.kit.add(X(new THREE.CylinderGeometry(.82, .82, .1, 28)), { ...K.gunDeep, at: [0, 0, 0] });
  for (let k = 0; k < 10; k++) {
    const a = k * Math.PI / 5;
    for (const x of [-.36, .36]) drum.kit.add(new THREE.BoxGeometry(.2, .05, .2), { ...K.liner, at: [x, Math.cos(a) * .77, Math.sin(a) * .77], rot: [a, 0, 0] });
  }
  for (const x of [-.86, .86]) drum.kit.add(X(new THREE.CylinderGeometry(.2, .2, .1, 14)), { ...K.chrome, at: [x, 0, 0] });
  for (const s of [-1, 1]) {
    const u = DU + s * .98;
    laSpan(c, new THREE.BoxGeometry(.14, 1, .14), [u, 0, DV - .75], [u, DY, DV], K.rust);
    laSpan(c, new THREE.BoxGeometry(.14, 1, .14), [u, 0, DV + .75], [u, DY, DV], K.rust);
    box(c, .14, .12, 1.4, u, .5, DV, K.rust);
    tube(c, .12, .14, u, DY, DV, 'x', K.chrome);
    box(c, .3, .06, 1.7, u, .03, DV, K.steel);
  }
  // Sorted-bearing hopper at the drum outlet + glowing sort lamps.
  cbox(c, 1.2, .7, .8, DU, .35, DV + 1.1, K.cream, .06);
  box(c, 1.24, .1, .84, DU, .72, DV + 1.1, K.peri);
  for (let k = 0; k < 5; k++) part(c, new THREE.SphereGeometry(.12, 10, 8), DU - .4 + k * .2, .8, DV + 1.05 + (k % 2) * .12, K.ball);
  for (const [k, col] of [[0, VIOLET], [1, '#7cff9a'], [2, RESIN]]) glowGeo(c, new THREE.SphereGeometry(.07, 8, 6), DU - .25 + k * .25, .5, DV + 1.52, col);

  // ---- AMBER RESIN VATS (right) -----------------------------------------------------------------
  cbox(c, 2.2, .4, 3.6, 10.85, .2, 5.45, K.cream, .06);
  box(c, 2.24, .12, 3.64, 10.85, .44, 5.45, K.hazard);
  const vat = (u, v, r, h) => {
    const y0 = .5, id = nextInkId();
    part(c, new THREE.CylinderGeometry(r, r, h, 28), u, y0 + h / 2, v, K.resin, { ink: id });
    part(c, new THREE.CylinderGeometry(r * .985, r * .985, h * .32, 28), u, y0 + h * .82, v, K.resinHot);
    for (const y of [y0 + .12, y0 + h - .1]) part(c, new THREE.CylinderGeometry(r + .05, r + .05, .2, 28), u, y, v, K.steel);
    part(c, new THREE.CylinderGeometry(r + .03, r + .03, .08, 28), u, y0 + h * .55, v, K.gunDeep);
    part(c, new THREE.SphereGeometry(r + .03, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), u, y0 + h, v, K.steel, { k: { trim: 'rivets', scale: .5 } });
    tube(c, .1, .3, u, y0 + h + r * .9 + .05, v, 'y', K.copper);
    part(c, new THREE.BoxGeometry(.06, h * .7, .2), u - r * .72, y0 + h * .5, v + r * .72, K.white, { rot: [0, Math.PI / 4, 0] }); // highlight streak
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) box(c, .12, y0, .12, u + Math.cos(a) * r * .8, y0 / 2 + .02, v + Math.sin(a) * r * .8, K.steel);
    return y0 + h + r * .9 + .2;
  };
  const tallTop = vat(10.95, 4.55, .8, 3.6);
  const lTop = vat(10.3, 6.35, .55, 2.4), rTop = vat(11.4, 6.5, .5, 2.2);
  // Copper feed pipes from each vat crown into the works wall.
  const pipe = (pts, r = .09) => { for (let k = 1; k < pts.length; k++) laSpan(c, new THREE.CylinderGeometry(r, r, 1, 12), pts[k - 1], pts[k], K.copper); for (const q of pts.slice(1, -1)) part(c, new THREE.SphereGeometry(r * 1.25, 10, 8), ...q, K.copper); };
  pipe([[10.95, tallTop - .1, 4.55], [10.95, tallTop + .5, 4.55], [10.95, tallTop + .5, LA_FRONT + .05]], .12);
  pipe([[10.3, lTop - .1, 6.35], [10.3, 5.1, 6.35], [10.3, 5.1, LA_FRONT + .05]]);
  pipe([[11.4, rTop - .1, 6.5], [11.4, 4.6, 6.5], [11.75, 4.6, 6.5], [11.75, 4.6, LA_FRONT + .05]]);
  for (const [u, y] of [[10.95, tallTop + .5], [10.3, 5.1], [11.75, 4.6]]) tube(c, .17, .12, u, y, LA_FRONT + .1, 'z', K.steel);
  // Gauge post + side handrail.
  tube(c, .05, 1.2, 9.95, 1.1, 4.0, 'y', K.steel);
  glowGeo(c, new THREE.CylinderGeometry(.14, .14, .04, 14), 9.95, 1.75, 4.0, RESIN, [Math.PI / 2, 0, 0]);
  const halo2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#ffa640', transparent: true, opacity: .28, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo2.position.set(...L(c, 10.85, 3.0, 5.4)); halo2.scale.set(3.6, 4.2, 1); halo2.name = 'resinHalo'; flat(halo2); halo2.userData.ownedMaterial = true; c.root.add(halo2);
}, { ramp: true, blurb: '12×8 m Ball-Run Tower: FLIP the giant-bearing kicker over the lit lathe pit to deposit STEEL + RESIN → BEARING.', labelY: 14.4, labelW: 5.8 });

function mergeGlass(list) {
  const pos = [];
  for (const g of list) { const n = g.toNonIndexed(); pos.push(...n.attributes.position.array); n.dispose(); g.dispose(); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return geo;
}
