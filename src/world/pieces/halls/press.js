// press hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { chamferBox, lathe } from '../geometry.js';

import {
  INK, CHROME, HAZARD_AMBER, DG, canvas2d, canvasTex, cachedTex, glowDecal, slab, bank,
  hallZone, machine, kindOf, L, part, box, cbox, sign, hazard, tube, ring, glow, glowGeo, mover, flat,
  Y_UP, spanMatrix, conveyorBelt, profileAlong, surfaceMesh, RUNWAY_DECK, RUNWAY_RAMP, RUNWAY_BELT,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 3. HYDRAULIC PRESS HALL — 6×5 cells (12 m × 10 m, ~12 m tall to the silo gauges)   [MANUAL hall]
//    "Twin-Ram Stamping Gantry": a squat, wide riveted 4-column steel H-frame straddles a
//    completely unobstructed raised Manual Conveyor Runway (2.5 m belt on a 0.3 m deck with
//    gentle entry/exit ramps, low banked side curbs). Two big chrome hydraulic rams with glowing
//    amber cylinders hang over the runway edges and stroke down onto flush anvil plates set in the
//    press beds either side — the middle bay between the dies is left open as the skate path.
//    Rooftop: twin accumulator silos with pressure gauges + cyan-windowed control booth.
//    Hero face = v = D (PRESS plaque). Ground: control console front-left, plate stack (out)
//    front-right, ingot cart (in) back-left, hydraulic pump unit back-right (runway mouths clear).
// ---------------------------------------------------------------------------------------------
const PR_FW = 6, PR_FD = 5;
const PR_W = PR_FW * CELL, PR_D = PR_FD * CELL; // 12m × 10m
const PR_U = PR_W / 2;                                   // runway centre line
const PR_DK0 = PR_U - 1.55, PR_DK1 = PR_U + 1.55;        // raised deck (belt 2.5 m + 0.3 m deck lips)
const PR_CB = .45, PR_CURB = .5;                         // banked side curb width / height
const PR_CV = [2.4, 7.6], PR_CU = [1.0, PR_W - 1.0];     // gantry column centres
const PR_PL = 1.0, PR_PLW = 1.5, PR_COLW = 1.1;          // concrete plinth height / width, column width
const PR_BED = .5, PR_BV = [PR_CV[0] + PR_PLW / 2, PR_CV[1] - PR_PLW / 2]; // press bed top + v extent
const PR_RU = [PR_U - 2.6, PR_U + 2.6], PR_RV = 5.0;     // ram axes (dies overhang the curb edges)
const PR_XB = 6.9, PR_XT = 8.15;                         // crown (head) beam bottom / top
const PR_CV0 = 1.55, PR_CV1 = 8.45;                      // crown v extent
const PR_STROKE = .45;                                   // ram travel; die bottom 4.69 rest → 4.24 full

const PK = {
  steel: { color: '#b9c3d1' }, steelRiv: { color: '#b9c3d1', trim: 'rivets', scale: .5 },
  steelPanel: { color: '#b9c3d1', trim: 'panel', scale: .5 },
  slate: { color: '#8b9ab1' }, slateDeep: { color: '#5f6f8a' }, gun: { color: '#46536a' },
  navy: { color: '#1e2a44' }, liner: { color: '#232835' },
  concrete: { color: '#d8cdb6' }, concreteDeep: { color: '#bcb199' }, deck: { color: '#c3c8d0' }, deckEdge: { color: '#a9b0bc' },
  cream: { color: '#ece2cc' }, white: { color: '#f2efe7' },
  amber: { color: '#ffc23a', glow: .35 }, amberDeep: { color: '#d8920f' }, hazard: { color: '#f2b430', trim: 'hazard', scale: .5 },
  amberGlow: { color: '#ffcf4a', glow: 1.6 },
  louver: { color: '#4f5a6c', trim: 'louver', scale: .5 }, chrome: { color: CHROME }, ink: { color: INK },
  hot: { color: '#ff7a1a', glow: 3 }, dieHot: { color: '#ff5a0a', glow: 1.1 }, ember: { color: '#ffb040', glow: 2 }, plate: { color: '#a8b4c6' },
  gauge: { color: '#f6f2e6' },
};
const hidden = (s, kind) => ({ ...s, hidden: true, look: kind }); // physics surface; drawn bespoke below

const runwayProfile = [[0, 0], [RUNWAY_RAMP, RUNWAY_DECK], [PR_D - RUNWAY_RAMP, RUNWAY_DECK], [PR_D, 0]];
const curbProfile = [[.2, 0], [1.4, PR_CURB], [PR_D - 1.4, PR_CURB], [PR_D - .2, 0]];
const PR_PUMP = [PR_W - 3.0, .1, PR_W - .1, 1.55];       // pump unit rect (back-right)
const pressTerrain = [
  // Manual runway deck + low banked side curbs
  hidden(bank(PR_DK0, 0, PR_DK1, PR_D, runwayProfile), PK.deck),
  hidden(bank(PR_DK0 - PR_CB, 0, PR_DK0, PR_D, curbProfile), PK.concrete),
  hidden(bank(PR_DK1, 0, PR_DK1 + PR_CB, PR_D, curbProfile), PK.concrete),
  // Raised press beds under the two rams (flush anvil plates on top), plinth line out to the curbs
  hidden(slab(.25, PR_BV[0], PR_DK0 - PR_CB, PR_BV[1], PR_BED), PK.slate),
  hidden(slab(PR_DK1 + PR_CB, PR_BV[0], PR_W - .25, PR_BV[1], PR_BED), PK.slate),
  // Concrete column plinths + the steel columns themselves (solid walls; outer pipes included)
  ...PR_CU.flatMap(u => PR_CV.flatMap(v => [
    hidden(slab(u - PR_PLW / 2, v - PR_PLW / 2, u + PR_PLW / 2, v + PR_PLW / 2, PR_PL), PK.concrete),
    hidden(slab(u < PR_U ? 0 : u - PR_COLW / 2, v - PR_COLW / 2, u < PR_U ? u + PR_COLW / 2 : PR_W, v + PR_COLW / 2, PR_XB), PK.steel),
  ])),
  // Ground kit: pump unit (back-right), control console (front-left), ingot cart (back-left), plate stack (front-right)
  hidden(slab(...PR_PUMP, 1.6), PK.gun),
  hidden(slab(.4, 8.55, 1.9, 9.9, .9), PK.gun),
  hidden(slab(.4, .15, 2.1, 1.55, .62), PK.gun),
  hidden(slab(PR_W - 2.0, 8.55, PR_W - .4, 9.9, .62), PK.gun),
];
const pressGrind = []; // manual hall: nothing on the runway, no rail anywhere on the skate line

function pressPlateTexture() {
  return cachedTex('plate:PRESS-gantry', () => {
    const { c, g } = canvas2d(512, 160);
    g.fillStyle = INK; g.fillRect(0, 0, 512, 160);
    g.fillStyle = '#5b6d8b'; g.fillRect(6, 6, 500, 148);
    g.fillStyle = '#7d8ea8'; g.fillRect(18, 18, 476, 124);
    g.fillStyle = '#9fb0c8'; g.fillRect(18, 18, 476, 5);
    g.fillStyle = '#4d5c76'; g.fillRect(18, 137, 476, 5);
    for (const [x, y] of [[34, 34], [478, 34], [34, 126], [478, 126]]) {
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#c8d2e0'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    g.font = '900 104px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = INK; g.strokeText('PRESS', 256, 86, 410);
    g.fillStyle = '#e4e9f0'; g.fillText('PRESS', 256, 86, 410);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(70, 52, 372, 4);
    return canvasTex(c);
  });
}
function gaugeTexture() {
  return cachedTex('gauge:press', () => {
    const { c, g } = canvas2d(128, 128);
    g.fillStyle = INK; g.beginPath(); g.arc(64, 64, 63, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f6f2e6'; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#e0483a'; g.lineWidth = 10; g.beginPath(); g.arc(64, 64, 42, -.2, .6); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 4;
    for (let k = 0; k <= 8; k++) { const a = Math.PI * .75 + k / 8 * Math.PI * 1.5; g.beginPath(); g.moveTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); g.lineTo(64 + Math.cos(a) * 36, 64 + Math.sin(a) * 36); g.stroke(); }
    g.lineWidth = 6; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(-.45) * 40, 64 + Math.sin(-.45) * 40); g.stroke();
    g.fillStyle = INK; g.beginPath(); g.arc(64, 64, 8, 0, Math.PI * 2); g.fill();
    return canvasTex(c);
  });
}
/** Geometry (long axis +Y) spanning two [u, y, v] points. */
function prSpan(c, geo, a, b, kind, kit = c.kit) {
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
/** Flat textured disc/plate facing +v (or -v) at [u, y, v]. */
function prDecal(c, tex, w, h, u, y, v, back = false) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  m.position.set(...L(c, u, y, v)); m.rotation.y = back ? Math.PI : 0; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
  return m;
}
/** Polyline pipe through [u, y, v] points with ball joints + flange collars. */
function prPipe(c, pts, r, kind = PK.chrome, flange = PK.slateDeep) {
  for (let k = 1; k < pts.length; k++) prSpan(c, new THREE.CylinderGeometry(r, r, 1, 14), pts[k - 1], pts[k], kind);
  for (const q of pts.slice(1, -1)) c.kit.add(new THREE.SphereGeometry(r * 1.12, 14, 10), { ...kind, at: L(c, ...q) });
  for (const q of [pts[0], pts.at(-1)]) c.kit.add(new THREE.SphereGeometry(r * 1.0, 10, 8), { ...kind, at: L(c, ...q) });
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    for (const t of [.12, .88]) {
      const p = a.map((x, i) => x + (b[i] - x) * t), p2 = a.map((x, i) => x + (b[i] - x) * (t + .02));
      prSpan(c, new THREE.CylinderGeometry(r * 1.32, r * 1.32, 1, 14), p, p2, flange);
    }
  }
}

function buildPress(c) {
  const W = c.w, D = c.d, K = PK;
  // ---- Ground surfaces (physics surfaces drawn with bespoke palette) --------------------------
  for (const s of pressTerrain) if (s.profile.length > 2) surfaceMesh(c, { ...s, hidden: false, kind: s.look });
  // ---- MANUAL RUNWAY: animated chevron belt over the full deck (incl. ramps) ------------------
  const lane = profileAlong(pressTerrain, PR_U, .05, D - .05).map(([v, h]) => [PR_U, v, h]);
  conveyorBelt(c, lane, RUNWAY_BELT, { colors: [HAZARD_AMBER, c.sig], idle: .7, busy: 2.4, glowIdle: 1.4, glowBusy: 2.1, curbs: false });
  const v0 = RUNWAY_RAMP, v1 = D - RUNWAY_RAMP;
  for (const s of [-1, 1]) {
    const e = PR_U + s * (PR_DK1 - PR_U);
    // pressure light set into the curb's inner face (no lip on the riding surface)
    glow(c, 'pressureCurb', e + s * .012, RUNWAY_DECK + .1, D / 2, .02, .07, v1 - v0 - .4, HAZARD_AMBER);
    box(c, .03, .04, v1 - v0 - .2, e + s * .015, RUNWAY_DECK + .18, D / 2, K.navy);
    const cu = e + s * PR_CB / 2;
    box(c, .03, PR_CURB - .06, PR_D - 3.2, cu + s * (PR_CB / 2 + .005), PR_CURB / 2, D / 2, K.navy);
    for (const vv of [.2, D - .2]) box(c, PR_CB, .08, .05, cu, .04, vv, K.hazard);
  }
  const arrows = glowDecal([HAZARD_AMBER, c.sig], 3, 1.6);
  for (const [v, ry] of [[v0 + .5, 0], [v1 - .5, Math.PI]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY_BELT * .7, .9), arrows);
    m.position.set(...L(c, PR_U, RUNWAY_DECK + .03, v)); m.rotation.set(-Math.PI / 2, 0, ry + Math.PI / 2); flat(m); c.root.add(m);
  }
  for (const v of [PR_CV[0] - .55, PR_CV[1] + .55]) glow(c, 'bayLine', PR_U, RUNWAY_DECK + .026, v, RUNWAY_BELT + .3, .01, .1, HAZARD_AMBER);

  // ---- PRESS BEDS + flush anvil plates with glowing ingots ------------------------------------
  for (const u of PR_RU) {
    const bu0 = u < PR_U ? .25 : PR_DK1 + PR_CB, bu1 = u < PR_U ? PR_DK0 - PR_CB : W - .25, bc = (bu0 + bu1) / 2;
    cbox(c, bu1 - bu0, PR_BED, PR_BV[1] - PR_BV[0], bc, PR_BED / 2, PR_RV, K.slate, .05);
    for (const v of PR_BV) box(c, bu1 - bu0 - .1, .14, .04, bc, .3, v + (v < PR_RV ? -.005 : .005), K.hazard);
    box(c, bu1 - bu0 - .04, .05, PR_BV[1] - PR_BV[0] - .04, bc, PR_BED - .02, PR_RV, K.slateDeep);
    const au = u + (u < PR_U ? -.25 : .25);                                           // anvil centred on the bed side of the die
    box(c, 1.9, .02, 2.0, au, PR_BED + .01, PR_RV, K.liner);                            // anvil plate (flush)
    glow(c, 'anvilRim', au, PR_BED + .012, PR_RV, 1.98, .012, 2.08, DG.warm);
    box(c, 1.76, .024, 1.86, au, PR_BED + .014, PR_RV, K.gun);
    glow(c, 'ingot', au, PR_BED + .05, PR_RV, 1.15, .07, .62, '#ff8a22');              // glowing ingot on the anvil
    glow(c, 'ingotCore', au, PR_BED + .09, PR_RV, .9, .02, .42, '#ffd070');
  }

  // ---- GANTRY: concrete plinths + riveted steel columns + knee braces --------------------------
  for (const u of PR_CU) for (const v of PR_CV) {
    const out = u < PR_U ? -1 : 1, iv = v > PR_RV ? -1 : 1;
    cbox(c, PR_PLW, PR_PL, PR_PLW, u, PR_PL / 2, v, K.concrete, .1);
    box(c, PR_PLW - .55, .5, .06, u - out * .05, .35, v - iv * (PR_PLW / 2 + .01), K.concreteDeep); // notch
    cbox(c, PR_PLW - .2, .1, PR_PLW - .2, u, PR_PL + .05, v, K.slateDeep, .03);           // base plate
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tube(c, .05, .08, u + du * .55, PR_PL + .14, v + dv * .55, 'y', K.ink);
    cbox(c, PR_COLW, PR_XB - PR_PL - .1, PR_COLW, u, (PR_XB + PR_PL + .1) / 2, v, K.steelRiv, .06);
    for (const y of [PR_PL + .5, PR_XB - .4]) cbox(c, PR_COLW + .12, .16, PR_COLW + .12, u, y, v, K.slateDeep, .04);
    box(c, .06, PR_XB - PR_PL - 1.3, .03, u, (PR_XB + PR_PL) / 2, v - iv * (PR_COLW / 2 + .005), K.slate);
    // knee braces: toward the runway (u) and toward the ram bay (v)
    prSpan(c, new THREE.BoxGeometry(.3, 1, .3), [u - out * .5, PR_XB - 1.5, v], [u - out * 1.9, PR_XB - .02, v], K.steel);
    prSpan(c, new THREE.BoxGeometry(.24, 1, .24), [u, PR_XB - 1.0, v + iv * .5], [u, PR_XB - .02, v + iv * 1.05], K.steel);
  }
  // ---- CROWN: wide, deep riveted box head with stiffeners, PRESS plaque, open middle bay -------
  const XC = (PR_XB + PR_XT) / 2, XH = PR_XT - PR_XB, XD = PR_CV1 - PR_CV0, XV = (PR_CV0 + PR_CV1) / 2;
  cbox(c, W, XH, XD, W / 2, XC, XV, K.steelRiv, .1);
  cbox(c, W + .16, .18, XD + .16, W / 2, PR_XT + .09, XV, K.slateDeep, .06);
  cbox(c, W + .12, .14, XD + .12, W / 2, PR_XB - .02, XV, K.slateDeep, .05);
  for (const [v, s] of [[PR_CV1, 1], [PR_CV0, -1]]) {
    for (const u of [.12, PR_CU[0], PR_RU[0], PR_U - 2.6 + 5.2 * 0, PR_RU[1], PR_CU[1], W - .12]) if (Math.abs(u - PR_U) > .1) box(c, .16, XH - .2, .08, u, XC, v + s * .03, K.slate);
    box(c, W - .3, .06, .06, W / 2, PR_XB + .28, v + s * .04, K.navy);
    box(c, 3.6, .16, .05, W / 2, PR_XB + .14, v + s * .05, K.hazard);              // hazard band over the open bay
  }
  for (const u of [.04, W - .04]) for (const v of [3.4, 5, 6.6]) if (v !== 5) box(c, .06, XH - .3, .16, u, XC, v, K.slate);
  // cross I-beams under the crown spanning the open middle bay (≈ 6 m clear over the deck)
  for (const v of [PR_CV[0] + .9, PR_RV, PR_CV[1] - .9]) {
    box(c, PR_DK1 - PR_DK0 + .8, .3, .1, PR_U, PR_XB - .15, v, K.slate);
    box(c, PR_DK1 - PR_DK0 + .8, .06, .34, PR_U, PR_XB - .3, v, K.slateDeep);
  }
  for (const du of [-1.1, 1.1]) {
    box(c, .22, .1, XD - .8, W / 2 + du, PR_XB - .07, PR_RV, K.navy);
    glow(c, 'bayLight', W / 2 + du, PR_XB - .13, PR_RV, .1, .03, XD - 1.2, '#ffd27a');
  }
  // PRESS plaque: raised bolted plate proud of the front face, riding above the crown line
  const plaque = (u, v, ry) => {
    const g = new THREE.Group(); g.position.set(...L(c, u, PR_XT + .05, v)); g.rotation.y = ry; c.root.add(g);
    const mt = new THREE.Matrix4().makeRotationY(ry).setPosition(...L(c, u, PR_XT + .05, v));
    c.kit.add(chamferBox(4.9, 1.7, .24, .09).translate(0, 0, .13), { ...K.slateDeep, matrix: mt });
    const m = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.44, .04), new THREE.MeshBasicMaterial({ map: pressPlateTexture() }));
    m.position.set(0, 0, .265); flat(m); m.userData.ownedMaterial = true; g.add(m);
  };
  plaque(W / 2, PR_CV1, 0); plaque(W / 2, PR_CV0, Math.PI);
  for (const [u, ry] of [[W + .05, Math.PI / 2], [-.05, -Math.PI / 2]]) {
    cbox(c, .1, .74, 3.2, u - Math.sign(ry) * .02, XC + .05, PR_RV, K.navy, .03);
    sign(c, 'HYDRAULIC', u + Math.sign(ry) * .03, XC + .05, PR_RV, 3.0, true, ry);
  }

  // ---- TWIN HYDRAULIC RAMS (middle ram removed → open skate bay) -------------------------------
  // Static: bolted mounting block + chrome collar. Moving: chrome rod (up into the collar), big
  // glowing amber cylinder, lower rod, die holder and hot die. Die bottom: 4.69 at rest, 4.24 at
  // full stroke (≥ 3.7 m above the press bed / curb — nothing reaches a skater).
  PR_RU.forEach((u, i) => {
    cbox(c, 2.3, .3, 2.3, u, PR_XB - .15, PR_RV, K.slateDeep, .08);
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tube(c, .07, .1, u + du * .95, PR_XB - .34, PR_RV + dv * .95, 'y', K.ink);
    tube(c, .72, .1, u, PR_XB - .35, PR_RV, 'y', K.slate);
    tube(c, .64, .16, u, PR_XB - .43, PR_RV, 'y', K.chrome);
    for (const s of [-1, 1]) {
      const hp = [[u + s * 1.05, PR_XB - .02, PR_RV + .75], [u + s * 1.15, PR_XB - .3, PR_RV + .8], [u + s * .95, PR_XB - .45, PR_RV + .55], [u + s * .62, PR_XB - .44, PR_RV + .3]];
      for (let k = 1; k < hp.length; k++) prSpan(c, new THREE.CylinderGeometry(.075, .075, 1, 8), hp[k - 1], hp[k], K.navy);
      for (const q of hp.slice(1, -1)) c.kit.add(new THREE.SphereGeometry(.08, 8, 6), { ...K.navy, at: L(c, ...q) });
    }
    const ram = mover(c, `pressRam${i}`, { kind: 'stroke', axis: 'y', travel: -PR_STROKE, speed: 3.4 + i * .5 }, u, 0, PR_RV), rk = ram.kit;
    const at = y => [0, y, 0], Y = PR_XB - .56;                                                     // Y = amber cylinder top at rest
    rk.add(new THREE.CylinderGeometry(.5, .5, .6, 18), { ...K.chrome, at: at(Y + .3) });            // rod rising into the collar
    rk.add(new THREE.CylinderGeometry(1.04, 1.04, .1, 28), { ...K.navy, at: at(Y - .03) });
    rk.add(new THREE.CylinderGeometry(1.0, 1.0, 1.0, 28), { ...K.amber, at: at(Y - .58) });          // big amber hydraulic cylinder
    for (const y of [Y - .3, Y - .86]) rk.add(new THREE.CylinderGeometry(1.025, 1.025, .05, 28), { ...K.amberGlow, at: at(y) });
    rk.add(new THREE.CylinderGeometry(1.04, 1.04, .1, 28), { ...K.navy, at: at(Y - 1.12) });
    rk.add(new THREE.CylinderGeometry(.55, .55, .14, 18), { ...K.chrome, at: at(Y - 1.24) });
    rk.add(chamferBox(1.85, .24, 1.85, .06), { ...K.slateDeep, at: at(Y - 1.43) });                 // die holder
    for (const [x, z, w, d] of [[0, .93, 1.87, .04], [0, -.93, 1.87, .04], [.93, 0, .04, 1.87], [-.93, 0, .04, 1.87]]) rk.add(new THREE.BoxGeometry(w, .09, d), { ...K.hazard, at: [x, Y - 1.43, z] });
    rk.add(new THREE.BoxGeometry(1.6, .08, 1.6), { ...K.gun, at: at(Y - 1.59) });
    rk.add(new THREE.BoxGeometry(1.1, .03, 1.1), { ...K.dieHot, at: at(Y - 1.635) });               // hot die face, bottom = Y - 1.65
  });

  // ---- ROOF: big twin accumulator silos with gauges, railing deck, cyan control booth ---------
  const RY = PR_XT + .18;
  cbox(c, 4.2, .45, 2.3, 2.35, RY + .22, 6.95, K.slateDeep, .08);
  hazard(c, 2.35, RY + .22, 8.11, 4.0, .15, .04);
  for (const [u, v] of [[1.3, 6.95], [3.4, 6.95]]) {
    const SY = RY + .45, R = .9, H = 3.4;
    part(c, lathe([[.001, 0], [R * .7, .06], [R, .45], [R, H - .45], [R * .7, H - .06], [.001, H]], 22), u, SY, v, K.steel);
    for (const y of [.85, H - .85]) ring(c, R + .01, .07, u, SY + y, v, 'y', K.slateDeep);
    ring(c, R + .01, .06, u, SY + H / 2, v, 'y', K.amber);
    tube(c, R + .1, .16, u, SY + .08, v, 'y', K.slateDeep);
    // gauge on a stem over the dome + body gauge facing the front
    tube(c, .05, .55, u, SY + H + .25, v, 'y', K.chrome);
    tube(c, .3, .12, u, SY + H + .78, v, 'z', K.slateDeep);
    ring(c, .3, .04, u, SY + H + .78, v + .06, 'z', K.chrome);
    prDecal(c, gaugeTexture(), .5, .5, u, SY + H + .78, v + .071);
    prDecal(c, gaugeTexture(), .5, .5, u, SY + H + .78, v - .071, true);
    tube(c, .22, .08, u, SY + H / 2 + .35, v + R, 'z', K.slateDeep);
    prDecal(c, gaugeTexture(), .36, .36, u, SY + H / 2 + .35, v + R + .045);
  }
  // accumulator → ram supply lines down the left side of the crown
  prPipe(c, [[1.3, RY + .2, 5.85], [1.3, RY + .2, 5.4], [-.06, RY + .2, 5.4], [-.06, PR_XB + .2, 5.4], [-.06, PR_XB + .2, PR_CV[0] + .35], [-.06, PR_PL + .3, PR_CV[0] + .35]], .11);
  prPipe(c, [[3.4, RY + .25, 5.85], [3.4, RY + .25, 5.4], [2.2, RY + .25, 5.4]], .1);
  // perimeter railing (front right, right edge, back edge, back-left)
  const railSeg = (a, b) => { for (const dy of [.5, .95]) prSpan(c, new THREE.CylinderGeometry(.035, .035, 1, 8), [a[0], RY + dy, a[1]], [b[0], RY + dy, b[1]], K.chrome); };
  const railPts = [[PR_U + 2.55, PR_CV1 - .12], [W - .12, PR_CV1 - .12], [W - .12, PR_CV0 + .12], [.12, PR_CV0 + .12], [.12, 5.2]];
  for (let k = 1; k < railPts.length; k++) {
    railSeg(railPts[k - 1], railPts[k]);
    const [a, b] = [railPts[k - 1], railPts[k]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.3));
    for (let j = 0; j <= n; j++) tube(c, .04, .95, a[0] + (b[0] - a[0]) * j / n, RY + .475, a[1] + (b[1] - a[1]) * j / n, 'y', K.chrome);
  }
  box(c, .8, .04, 2.2, PR_U, RY + .02, 3.3, K.louver); // roof hatch grating
  // Control booth (right, raised on a plinth) with cyan observation windows
  const BU = W - 2.1, BV = 4.6, BY = RY + .3, BW = 2.6, BH = 1.95, BD = 2.3;
  cbox(c, BW + .4, .3, BD + .4, BU, RY + .15, BV, K.slateDeep, .06);
  cbox(c, BW, BH, BD, BU, BY + BH / 2, BV, K.steelPanel, .12);
  cbox(c, BW + .36, .2, BD + .34, BU, BY + BH + .1, BV, K.slateDeep, .07);
  cbox(c, 1.5, .36, 1.3, BU - .2, BY + BH + .38, BV - .2, K.steel, .07);
  for (const s of [-.62, .62]) {                                           // twin front windows
    box(c, 1.05, .86, .05, BU + s, BY + 1.22, BV + BD / 2 + .01, K.ink);
    glow(c, 'boothWin', BU + s, BY + 1.22, BV + BD / 2 + .035, .9, .72, .02, DG.cyan);
  }
  box(c, .05, .86, 1.6, BU + BW / 2 + .01, BY + 1.22, BV, K.ink);
  glow(c, 'boothWin', BU + BW / 2 + .035, BY + 1.22, BV, .02, .72, 1.44, DG.cyan);
  box(c, BW + .02, .12, .05, BU, BY + .62, BV + BD / 2 + .01, K.amber);
  box(c, .05, .12, BD + .02, BU + BW / 2 + .01, BY + .62, BV, K.amber);
  tube(c, .08, .9, BU - .7, BY + BH + .65, BV - .5, 'y', K.ink);
  glowGeo(c, new THREE.SphereGeometry(.22, 10, 8), BU - .7, BY + BH + 1.2, BV - .5, DG.warm);

  // ---- GROUND KIT ------------------------------------------------------------------------------
  // Hydraulic pump unit (back-right, clear of both runway mouths): finned motor drum, outlet
  // elbows, hazard cabinet; supply pipe climbs the back-right column to the crown.
  const [PU0, PV0, PU1, PV1] = PR_PUMP, PVC = (PV0 + PV1) / 2;
  cbox(c, PU1 - PU0, .28, PV1 - PV0, (PU0 + PU1) / 2, .14, PVC, K.slateDeep, .05);
  const DY = .96, DU0 = PU0 + .15, DU1 = PU1 - 1.0;                         // drum axis along u
  tube(c, .62, DU1 - DU0, (DU0 + DU1) / 2, DY, PVC, 'x', K.steel);
  for (let u = DU0 + .15; u <= DU1 - .1; u += .2) tube(c, .68, .07, u, DY, PVC, 'x', K.slate);
  tube(c, .48, .1, DU0 - .02, DY, PVC, 'x', K.slateDeep);
  tube(c, .28, .12, DU0 - .08, DY, PVC, 'x', K.chrome);
  for (const s of [-1, 1]) box(c, .5, .5, .2, (DU0 + DU1) / 2, .45, PVC + s * .45, K.gun);
  prPipe(c, [[DU0 + .4, DY + .55, PVC], [DU0 + .4, 1.75, PVC], [DU0 - .1, 1.75, PVC]], .1);
  cbox(c, .9, 1.35, PV1 - PV0 - .1, PU1 - .5, .95, PVC, K.hazard, .06);
  box(c, .9, .5, .05, PU1 - .5, 1.05, PV1 - .03, K.liner);
  glow(c, 'pumpScreen', PU1 - .5, 1.12, PV1 - .01, .7, .28, .02, DG.cyan);
  prPipe(c, [[W - 2.6, RY + .2, 3.0], [W - 2.6, RY + .55, 3.0], [W + .03, RY + .55, 3.0], [W + .03, RY + .55, PR_CV[0]], [W + .03, 1.25, PR_CV[0]], [W - .55, 1.25, PR_CV[0] - .9], [W - .55, 1.25, PV1 - .2]], .19);
  // Control console (front-left): hazard-striped pedestal + cyan screen + big red button
  const CU = 1.15, CV = 9.225;
  cbox(c, 1.5, .9, 1.35, CU, .45, CV, K.slateDeep, .08);
  for (const s of [-1, 1]) box(c, 1.52, .16, .04, CU, .62, CV + s * .68, K.hazard);
  cbox(c, 1.1, .1, 1.0, CU, .95, CV, K.gun, .04);
  glow(c, 'console', CU, 1.005, CV - .1, .8, .01, .5, DG.cyan);
  glowGeo(c, new THREE.CylinderGeometry(.09, .09, .06, 12), CU + .35, 1.03, CV + .32, '#ff4040');
  // Ingot cart (back-left, INPUT): tray of glowing ingots, flush with the cart top
  const IU = 1.25, IV = .85;
  cbox(c, 1.7, .55, 1.4, IU, .3, IV, K.slateDeep, .06);
  box(c, 1.55, .04, 1.25, IU, .6, IV, K.liner);
  for (const dv of [-.4, 0, .4]) glow(c, 'cartIngot', IU, .63, IV + dv, 1.2, .04, .3, '#ff8a22');
  for (const s of [-1, 1]) box(c, 1.72, .1, .04, IU, .45, IV + s * .71, K.hazard);
  // Plate stack (front-right, OUTPUT): stamped steel plates on a pallet
  const SU = W - 1.2, SV = 9.225;
  cbox(c, 1.6, .16, 1.35, SU, .08, SV, K.navy, .04);
  for (let k = 0; k < 4; k++) box(c, 1.45 - (k % 2) * .06, .1, 1.2 - (k % 2) * .04, SU, .21 + k * .1, SV, k % 2 ? K.plate : K.steel);
  for (const s of [-1, 1]) box(c, .06, .5, 1.25, SU + s * .76, .4, SV, K.amberDeep);
}

// Registered in FACTORY_PIECES (factory.js).
export const pressHall = machine('Hydraulic Press Hall', 'press', PR_FW, PR_FD, '#f2b430', pressTerrain, pressGrind, hallZone(PR_FW, PR_FD), buildPress,
  { key: '5', blurb: '12×10 m Twin-Ram Stamping Gantry: MANUAL the open conveyor runway through the middle bay to deposit INGOT → PLATE. Manuals also pump PRESSURE.', labelY: 13.6, labelW: 5.4 });
