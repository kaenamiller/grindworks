// mill hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
import * as THREE from 'three';
import { CELL } from '../../../config.js';
import { nextInkId, chamferBox, tiers, lathe, extrude, bladeRing } from '../geometry.js';
import {
  CHROME, HAZARD_AMBER, INK, DG, cachedTex, canvas2d, canvasTex, haloTexture, flat,
  path, slab, bank, hallZone, machine, L, part, box, cbox, tube, ring, glow, glowGeo, mover,
  spanMatrix, Y_UP, Z_FWD, kindOf, conveyorBelt, gapProfile, GAP_LIP, GAP_SPAN, GAP_FACE, beacon, top,
} from '../factory-kit.js';

// ---------------------------------------------------------------------------------------------
// 4. SPIN MILL HOUSE — 5×4 cells (10 m × 8 m)   [FLIP hall]
//    Two riveted turbine houses, each carrying a huge cyan-shrouded turbine (intake wheel on the
//    front gable, exhaust wheel on the back gable; the two houses counter-rotate). The FLIP GAP
//    runs THROUGH the hall between them: a clad 1.05 m kicker launches over the open, lit Spin
//    Turbine Pit (3.2 m, swirling cyan spin energy + meshing gears) onto a matching landing bank,
//    with flat exit-lane belts either side. Twin portal bridges span the tunnel mouths.
// ---------------------------------------------------------------------------------------------
const MI_W = 5 * CELL, MI_D = 4 * CELL;               // 10m × 8m
const MI_T0 = 2.6, MI_T1 = 7.4, MI_G0 = 3.5, MI_G1 = 6.5; // tunnel walls + gap deck (exit lanes 0.9 m each side)
const MI_H = 5.2, MI_CH = .95;                         // turbine-house roof + front/back roof chamfer
const MI_NV = .95;                                     // nacelle zone depth (house bodies span v NV..D-NV)
const MI_TY = 2.72, MI_TR = 1.24;                      // turbine axis height + shroud radius
const MI_TU = [1.33, MI_W - 1.33];                     // turbine axes (left / right house)
const MI_LEDGE = 1.0, MI_LH = .5, MI_LIP = .1;          // 1 m skirt; grind on outer grid lines (u=0.1 / 9.9), ≥0.9 m from the house wall
const MI_BB = 4.1, MI_BT = 5.45;                       // portal bridge underside / top
const MI_LIPA = MI_D / 2 - GAP_SPAN / 2, MI_LIPB = MI_D / 2 + GAP_SPAN / 2;
const hidden = s => ({ ...s, hidden: true });           // physics-only surface; bespoke geometry draws it

const millTerrain = [
  hidden(slab(MI_LEDGE, MI_NV, MI_T0, MI_D - MI_NV, MI_H)),            // left turbine house
  hidden(slab(MI_T1, MI_NV, MI_W - MI_LEDGE, MI_D - MI_NV, MI_H)),     // right turbine house
  hidden(slab(0, MI_NV, MI_LEDGE, MI_D - MI_NV, MI_LH)),               // skirting ledges (grind)
  hidden(slab(MI_W - MI_LEDGE, MI_NV, MI_W, MI_D - MI_NV, MI_LH)),
  ...[.3, MI_D - MI_NV].flatMap(v0 => MI_TU.map(u => hidden(slab(u - MI_TR - .02, v0, u + MI_TR + .02, v0 + MI_NV - .3, MI_TY + MI_TR)))), // turbine nacelles
  hidden(bank(MI_G0, 0, MI_G1, MI_D, gapProfile(MI_D), 'metal')),      // kicker → pit → landing bank
];

const millGrind = [
  path([[MI_LIP, MI_NV + .15, MI_LH], [MI_LIP, MI_D - MI_NV - .15, MI_LH]], 'ledge'),
  path([[MI_W - MI_LIP, MI_NV + .15, MI_LH], [MI_W - MI_LIP, MI_D - MI_NV - .15, MI_LH]], 'ledge'),
];

// Spin Mill material family: smelter slate/cream/hazard with bright cyan accent + white trim.
const MK = {
  slate: { color: '#8f9db4' }, slateRiv: { color: '#8f9db4', trim: 'rivets', scale: .5 },
  panel: { color: '#a4b0c3', trim: 'panel', scale: .5 }, frame: { color: '#4f5a6c' }, frameRiv: { color: '#56627a', trim: 'rivets', scale: .5 },
  deep: { color: '#3a4457' }, liner: { color: '#1c2232' }, white: { color: '#eef3f8' },
  cyan: { color: '#28c8f0' }, cyanDeep: { color: '#1692c4' }, chrome: { color: CHROME },
  louver: { color: '#56627a', trim: 'louver', scale: .5 }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 },
  deck: { color: '#b6c0cf', trim: 'tread', scale: .5 }, steel: { color: '#5d687b' },
  hub: { color: '#28c8f0', glow: 1 }, smoke: { color: '#dfe2e8', glow: .35 }, smokeDark: { color: '#b4bac6', glow: .25 },
};

function mspan(c, geo, a, b, kind, kit = c.kit) { // geo along +Y stretched between [u,y,v] points
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Y_UP);
  geo.scale(1, len, 1); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}
function zspan(c, geo, a, b, kind, kit = c.kit) { // geo along +Z (length 1) between [u,y,v] points
  const { m, len } = spanMatrix(c, [a[0], a[2], a[1]], [b[0], b[2], b[1]], Z_FWD);
  geo.scale(1, 1, len); return kit.add(geo, { ...kindOf(c, kind), matrix: m });
}

function signTexture() {
  return cachedTex('mill:sign', () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = '#3a4457'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#56627a'; g.fillRect(10, 10, 492, 108);
    g.strokeStyle = INK; g.lineWidth = 6; g.strokeRect(10, 10, 492, 108);
    g.fillStyle = '#28c8f0'; g.fillRect(16, 104, 480, 8);
    g.fillStyle = '#c3ccd9'; for (const [x, y] of [[24, 24], [488, 24], [24, 96], [488, 96]]) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
    g.font = '900 84px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = INK; g.strokeText('SPIN MILL', 256, 62, 440);
    g.fillStyle = '#1c2232'; g.fillText('SPIN MILL', 259, 66, 440);
    g.fillStyle = '#e9eef5'; g.fillText('SPIN MILL', 256, 62, 440);
    return canvasTex(c);
  });
}
function blurTexture() { // motion-blurred blade smear for the spinning turbine wheels
  return cachedTex('mill:blur', () => {
    const { c, g } = canvas2d(256, 256);
    g.translate(128, 128);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2;
      for (let s = 0; s < 10; s++) {
        g.fillStyle = `rgba(235,248,255,${.05 + .02 * (10 - s)})`;
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 124, a - s * .045, a - s * .045 + .2); g.closePath(); g.fill();
      }
    }
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, 30, 0, Math.PI * 2); g.fill();
    return canvasTex(c);
  });
}
function swirlTexture() { // spiral spin-energy vortex for the pit floor
  return cachedTex('mill:swirl', () => {
    const { c, g } = canvas2d(256, 256);
    g.translate(128, 128); g.lineCap = 'round';
    for (let arm = 0; arm < 4; arm++) for (let k = 0; k < 3; k++) {
      g.beginPath();
      for (let t = 0; t <= 1.001; t += .02) {
        const r = 14 + t * 108, a = arm / 4 * Math.PI * 2 + t * 3.6 + k * .14;
        t ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.strokeStyle = k === 1 ? 'rgba(230,252,255,.95)' : 'rgba(40,216,255,.75)'; g.lineWidth = k === 1 ? 5 : 12; g.stroke();
    }
    const gr = g.createRadialGradient(0, 0, 4, 0, 0, 126);
    gr.addColorStop(0, 'rgba(160,240,255,.7)'); gr.addColorStop(.5, 'rgba(40,200,240,.25)'); gr.addColorStop(1, 'rgba(40,200,240,0)');
    g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
    return canvasTex(c);
  });
}
function streakTexture() { // rising diagonal spin-energy streaks, fading upward (wraps around a cylinder)
  return cachedTex('mill:streak', () => {
    const { c, g } = canvas2d(512, 128);
    for (let k = 0; k < 14; k++) {
      const x = k / 14 * 512;
      for (const [w, col] of [[16, 'rgba(40,216,255,.55)'], [5, 'rgba(225,252,255,.95)']]) {
        g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, 124); g.bezierCurveTo(x + 30, 90, x + 70, 50, x + 120 + (k % 3) * 20, 6 + (k % 4) * 10); g.stroke();
        g.beginPath(); g.moveTo(x - 512, 124); g.bezierCurveTo(x - 482, 90, x - 442, 50, x - 392 + (k % 3) * 20, 6 + (k % 4) * 10); g.stroke();
      }
    }
    g.globalCompositeOperation = 'destination-in';
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.55, 'rgba(0,0,0,.7)'); gr.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 128);
    return canvasTex(c);
  });
}
function decal(c, tex, geo, u, y, v, rot, parent = c.root, opacity = 1, additive = false) {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  m.position.set(...(parent === c.root ? L(c, u, y, v) : [u, y, v])); if (rot) m.rotation.set(...rot);
  flat(m); m.userData.ownedMaterial = true; parent.add(m); return m;
}

/** Spur gear in the XY plane (axis +Z) added to `kit` at local `at`. */
function gearZ(kit, r, n, t, at, kind, toothKind = kind) {
  kit.add(new THREE.CylinderGeometry(r * .84, r * .84, t, 28), { ...kind, at, rot: [Math.PI / 2, 0, 0] });
  for (let k = 0; k < n; k++) {
    const g = new THREE.BoxGeometry(r * .22, r * .26, t * .9); g.translate(0, r * .9, 0); g.rotateZ(k / n * Math.PI * 2);
    kit.add(g, { ...toothKind, at });
  }
  kit.add(new THREE.CylinderGeometry(r * .3, r * .3, t + .04, 16), { ...MK.white, at, rot: [Math.PI / 2, 0, 0] });
  for (let k = 0; k < 4; k++) {
    const g = new THREE.CylinderGeometry(r * .13, r * .13, t + .02, 10); g.rotateX(Math.PI / 2); g.translate(Math.cos(k * Math.PI / 2 + .78) * r * .56, Math.sin(k * Math.PI / 2 + .78) * r * .56, 0);
    kit.add(g, { ...MK.liner, at });
  }
}

/** One cyan-shrouded turbine wheel: shroud drum + white rim + spinning blades + blur disc + nose. dir = +1 faces +v. */
function turbineWheel(c, name, u, dir, spin) {
  const dep = MI_NV - .32, vc = dir > 0 ? MI_D - .3 - dep / 2 : .3 + dep / 2, y = MI_TY, R = MI_TR;
  const rot = [dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0];
  const id = nextInkId();
  part(c, lathe([[R - .2, -dep / 2], [R, -dep / 2], [R, dep / 2 - .05], [R - .05, dep / 2], [R - .2, dep / 2], [R - .2, -dep / 2]], 44), u, y, vc, MK.cyan, { rot, ink: id });
  ring(c, R - .1, .075, u, y, vc + dir * (dep / 2 - .02), 'z', MK.white);
  ring(c, R + .01, .05, u, y, vc - dir * (dep / 2 - .14), 'z', MK.white);
  part(c, new THREE.CylinderGeometry(R - .19, R - .19, .06, 40), u, y, vc - dir * (dep / 2 - .04), MK.liner, { rot });
  glowGeo(c, new THREE.TorusGeometry(R - .23, .028, 6, 40), u, y, vc - dir * (dep / 2 - .09), DG.cyan);
  // stator ribs on the back plate
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2;
    part(c, new THREE.BoxGeometry(.06, R - .45, .05), u + Math.cos(a) * (R * .55), y + Math.sin(a) * (R * .55), vc - dir * (dep / 2 - .1), MK.frame, { rot: [0, 0, a - Math.PI / 2] });
  }
  const m = mover(c, name, { kind: 'rotate', axis: 'z', speed: 7 * spin, idle: 1.6 * spin }, u, y, vc + dir * .02);
  const blades = bladeRing(7, .3, R - .25, .62, .05, .62 * dir * Math.sign(spin)); blades.rotateX(Math.PI / 2);
  m.kit.add(blades, { ...MK.slate });
  m.kit.add(new THREE.CylinderGeometry(.34, .34, .18, 20), { ...MK.frame, rot: [Math.PI / 2, 0, 0] });
  const nose = new THREE.ConeGeometry(.3, .42, 20); nose.rotateX(dir * Math.PI / 2); nose.translate(0, 0, dir * .3);
  m.kit.add(nose, { ...MK.white });
  m.kit.add(new THREE.TorusGeometry(.31, .035, 6, 20), { ...MK.cyan, at: [0, 0, dir * .1] });
  decal(c, blurTexture(), new THREE.CircleGeometry(R - .24, 48), 0, 0, dir * .1, dir > 0 ? null : [0, Math.PI, 0], m.g, .8);
  return m;
}

/** Angled roof exhaust fan housing on a chamfer slope; normal tilted by `ang` toward ±v. */
function slopeFan(c, name, u, y, v, ang, spin) {
  const tilt = new THREE.Group(); tilt.position.set(...L(c, u, y, v)); tilt.rotation.x = ang; tilt.name = name + 'Tilt'; c.root.add(tilt);
  const rot = [ang, 0, 0];
  const at = (x, yy, z) => { const p = new THREE.Vector3(x, yy, z).applyEuler(new THREE.Euler(ang, 0, 0)); return [u + p.x, y + p.y, v + p.z]; };
  part(c, chamferBox(1.2, .5, 1.05, .1), ...at(0, .1, 0), MK.frameRiv, { rot });
  part(c, new THREE.BoxGeometry(1.26, .08, 1.11), ...at(0, .36, 0), MK.white, { rot });
  part(c, new THREE.CylinderGeometry(.44, .44, .1, 28), ...at(0, .36, 0), MK.liner, { rot });
  part(c, new THREE.TorusGeometry(.45, .04, 6, 28), ...at(0, .41, 0), MK.cyan, { rot: [ang + Math.PI / 2, 0, 0] });
  const m = mover(c, name, { kind: 'rotate', axis: 'y', speed: 9 * spin, idle: 2 * spin }, 0, .4, 0, tilt);
  m.kit.add(bladeRing(7, .08, .42, .18, .03, .5), { ...MK.chrome });
  m.kit.add(new THREE.SphereGeometry(.08, 10, 6), { ...MK.cyan });
  for (const s of [-1, 0, 1]) part(c, new THREE.BoxGeometry(.9, .03, .04), ...at(0, .45, s * .2), MK.frame, { rot });
}

/** Bespoke skin for the gap bank: tread deck, riveted slate cheeks with white edge trim, dark faces. */
function gapSkin(c, prof) {
  const pos = { deck: [], cheek: [], face: [] };
  const push = (arr, ...pts) => { for (const [u, y, v] of pts) arr.push(u - c.w / 2, y, v - c.d / 2); };
  for (let k = 1; k < prof.length; k++) {
    const [a, h0] = prof[k - 1], [b, h1] = prof[k];
    if (h0 < 1e-4 && h1 < 1e-4) continue;
    const steep = Math.abs(h1 - h0) / Math.max(1e-4, b - a) > 3, arr = steep ? pos.face : pos.deck;
    push(arr, [MI_G0, h0, a], [MI_G0, h1, b], [MI_G1, h0, a], [MI_G1, h0, a], [MI_G0, h1, b], [MI_G1, h1, b]);
    for (const [u, s] of [[MI_G0, -1], [MI_G1, 1]]) {
      if (s < 0) push(pos.cheek, [u, 0, a], [u, h1, b], [u, h0, a], [u, 0, a], [u, 0, b], [u, h1, b]);
      else push(pos.cheek, [u, 0, a], [u, h0, a], [u, h1, b], [u, 0, a], [u, h1, b], [u, 0, b]);
    }
    if (!steep) for (const u of [MI_G0 + .02, MI_G1 - .02]) zspan(c, new THREE.BoxGeometry(.1, .06, 1.02), [u, h0 + .005, a], [u, h1 + .005, b], MK.white);
  }
  for (const [key, kind] of [['deck', MK.deck], ['cheek', MK.frameRiv], ['face', MK.liner]]) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos[key], 3)); g.computeVertexNormals();
    c.kit.add(g, { ...kind });
  }
}

function buildMill(c) {
  const W = c.w, D = c.d, mid = D / 2, uc = (MI_G0 + MI_G1) / 2, gw = MI_G1 - MI_G0;
  c.sig = '#3ad8ff';
  // ---- TWIN TURBINE HOUSES ----------------------------------------------------------------
  const body = new THREE.Shape(); // (v - mid, y) section with chamfered front/back roof edges
  const hv = mid - MI_NV;
  body.moveTo(-hv, 0); body.lineTo(hv, 0); body.lineTo(hv, MI_H - MI_CH); body.lineTo(hv - MI_CH * .85, MI_H);
  body.lineTo(-hv + MI_CH * .85, MI_H); body.lineTo(-hv, MI_H - MI_CH); body.closePath();
  for (const [u0, u1, s] of [[MI_LEDGE, MI_T0, -1], [MI_T1, W - MI_LEDGE, 1]]) {
    const bu = (u0 + u1) / 2, bw = u1 - u0, outer = s < 0 ? u0 : u1, inner = s < 0 ? u1 : u0;
    const g = extrude(body, bw); g.rotateY(Math.PI / 2);
    part(c, g, bu, 0, mid, MK.slateRiv);
    // corner frames (white trim on gable edges) + base plinth band
    for (const v of [MI_NV + .06, D - MI_NV - .06]) for (const u of [u0 + .07, u1 - .07]) box(c, .16, MI_H - MI_CH - .05, .16, u, (MI_H - MI_CH) / 2, v, MK.white);
    box(c, bw + .04, .55, D - 2 * MI_NV + .04, bu, .275, mid, MK.frame);
    // roof cap + cyan roof band
    cbox(c, bw + .1, .12, D - 2 * MI_NV - 2 * MI_CH * .85 + .1, bu, MI_H + .06, mid, MK.frameRiv, .05);
    box(c, bw - .5, .03, D - 2 * MI_NV - 2 * MI_CH * .85 - .4, bu, MI_H + .13, mid, MK.panel);
    box(c, bw + .06, .2, D - 2 * MI_NV + .06, bu, MI_H - MI_CH - .12, mid, MK.cyan);
    box(c, bw + .08, .06, D - 2 * MI_NV + .08, bu, MI_H - MI_CH + .01, mid, MK.white);
    // chamfer slope white ridge lines
    for (const sv of [-1, 1]) {
      zspan(c, new THREE.BoxGeometry(bw + .06, .07, 1), [bu, MI_H - MI_CH, mid + sv * hv], [bu, MI_H, mid + sv * (hv - MI_CH * .85)], MK.white);
    }
    // Outer gable side: cyan stripe, louvers, skirting ledge with hazard face
    box(c, .06, .26, D - 2 * MI_NV - .5, outer + s * .02, 3.5, mid, MK.cyan);
    for (const v of [2.3, mid, D - 2.3]) {
      box(c, .05, 1.0, 1.0, outer + s * .02, 2.2, v, MK.louver);
      glow(c, 'sideVent', outer + s * .05, 1.52, v, .02, .08, .8, DG.cyan);
      box(c, .06, 1.12, .08, outer + s * .03, 2.2, v - .56, MK.white); box(c, .06, 1.12, .08, outer + s * .03, 2.2, v + .56, MK.white);
    }
    const lu = s < 0 ? MI_LEDGE / 2 : W - MI_LEDGE / 2;
    cbox(c, MI_LEDGE, MI_LH, D - 2 * MI_NV, lu, MI_LH / 2, mid, MK.deep, .04);
    box(c, .04, .22, D - 2 * MI_NV - .1, lu + s * (MI_LEDGE / 2 + .01), .24, mid, MK.hazard);
    tube(c, .055, D - 2 * MI_NV - .1, s < 0 ? MI_LIP : W - MI_LIP, MI_LH, mid, 'z', MK.chrome); // steel coping on the outer grind lip
    // Inner tunnel wall: dark liner, ribs and glowing spin-energy slots looking into the house
    const iu = inner - s * .03;
    box(c, .05, 3.7, D - 2 * MI_NV - .3, iu, 1.85 + .55, mid, MK.liner);
    for (let v = MI_NV + .55; v < D - MI_NV - .3; v += 1.25) box(c, .12, 3.9, .16, iu - s * .04, 2.3, v, MK.frame);
    for (const v of [MI_NV + 1.175, mid - .625, mid + .625, D - MI_NV - 1.175]) {
      glow(c, 'slot', iu - s * .04, 2.6, v, .03, 2.2, .3, DG.cyan);
    }
    box(c, .1, .12, D - 2 * MI_NV - .2, iu - s * .05, 4.3, mid, MK.white);
    hazard(c, iu - s * .05, .64, mid, D - 2 * MI_NV - .2);
    // Gable faces above the nacelles: cyan frame + vents, front and back
    for (const sv of [-1, 1]) {
      const fv = mid + sv * (hv + .02);
      box(c, bw - .3, .14, .06, bu, MI_H - MI_CH - .42, fv, MK.white);
      box(c, bw - .5, .5, .05, bu, 4.0, fv + sv * .01, MK.louver);
    }
  }
  function hazard(c2, u, y, v, len) { box(c2, .06, .2, len, u, y, v, MK.hazard); }
  // ---- TURBINES: intake wheels on the front gable, exhaust wheels on the back; houses counter-rotate
  MI_TU.forEach((u, k) => {
    const spin = k ? -1 : 1;
    for (const dir of [1, -1]) {
      turbineWheel(c, `turbine${k ? 'R' : 'L'}${dir > 0 ? 'F' : 'B'}`, u, dir, spin * dir);
      const v0 = dir > 0 ? D - MI_NV : .3, v1 = dir > 0 ? D - .3 : MI_NV, vc = (v0 + v1) / 2;
      // nacelle plinth + cradle under the drum, hazard band on the plinth face
      const py = MI_TY - MI_TR - .05;
      cbox(c, MI_TR * 2 + .04, py, v1 - v0 + .02, u, py / 2, vc, MK.frame, .08);
      box(c, MI_TR * 2 - .1, .24, .04, u, py * .5, dir > 0 ? v1 + .005 : v0 - .005, MK.hazard);
      for (const su of [-1, 1]) mspan(c, new THREE.BoxGeometry(.26, 1, v1 - v0 - .06), [u + su * MI_TR * .55, py - .02, vc], [u + su * MI_TR * .72, MI_TY - .55, vc], MK.slate);
      // gable collar frame where the drum meets the house
      ring(c, MI_TR + .1, .1, u, MI_TY, dir > 0 ? v0 + .04 : v1 - .04, 'z', MK.cyanDeep);
    }
  });
  // ---- TWIN PORTAL BRIDGES over both tunnel mouths, SPIN MILL nameplates ------------------
  for (const [v, s] of [[D - .95, 1], [.95, -1]]) {
    const bh = MI_BT - MI_BB, by = (MI_BB + MI_BT) / 2, span = MI_T1 - MI_T0 + .5;
    cbox(c, span, bh, .7, 5, by, v, MK.slateRiv, .08);
    box(c, span + .1, .12, .8, 5, MI_BT + .06, v, MK.white);
    box(c, span + .1, .14, .8, 5, MI_BB - .02, v, MK.cyan);
    glow(c, 'bridgeUnder', 5, MI_BB - .11, v, span - 1.0, .05, .3, DG.cyan);
    const m = new THREE.Mesh(new THREE.BoxGeometry(3.8, .95, .04), new THREE.MeshBasicMaterial({ map: signTexture() }));
    m.position.set(...L(c, 5, by + .05, v + s * .37)); m.rotation.y = s > 0 ? 0 : Math.PI; flat(m); m.userData.ownedMaterial = true; c.root.add(m);
    box(c, 3.95, 1.08, .06, 5, by + .05, v + s * .34, MK.deep);
    // glazed skybridge windows on the pit-facing side (walkway between the two turbine houses)
    for (let k = 0; k < 5; k++) {
      const wu = MI_T0 + .55 + k * (MI_T1 - MI_T0 - 1.1) / 4;
      box(c, .74, .56, .04, wu, by + .08, v - s * .36, MK.liner);
      glow(c, 'skyWin', wu, by + .08, v - s * .385, .62, .44, .02, DG.cyan);
      box(c, .08, .66, .06, wu + .41, by + .08, v - s * .37, MK.white);
    }
    // hazard pilasters framing the tunnel mouth
    for (const u of [MI_T0 + .1, MI_T1 - .1]) {
      box(c, .2, MI_BB, .2, u, MI_BB / 2, v + s * .12, MK.white);
      box(c, .22, .5, .22, u, .25, v + s * .12, MK.hazard);
    }
  }
  // ---- FLIP GAP through the hall: clad kicker → lit Spin Turbine Pit → clad landing bank -----
  gapSkin(c, gapProfile(D));
  for (const v of [MI_LIPA, MI_LIPB]) {
    const s = v < mid ? 1 : -1;
    glow(c, 'lipEdge', uc, GAP_LIP + .02, v, gw - .1, .05, .1, HAZARD_AMBER);
    tube(c, .065, gw - .06, uc, GAP_LIP, v - s * .04, 'x', MK.chrome);
    const gt = vv => top(millTerrain.at(-1), vv) + .012;           // hazard band hugging the steep kicker deck
    zspan(c, new THREE.BoxGeometry(gw - .24, .02, 1), [uc, gt(v - s * .42), v - s * .42], [uc, gt(v - s * .1), v - s * .1], MK.hazard);
  }
  // pit floor: dark liner, flush hazard + cyan edge strips, spinning gear plate and vortex decal
  const pv0 = MI_LIPA + GAP_FACE + .02, pv1 = MI_LIPB - GAP_FACE - .02;
  box(c, gw - .04, .02, pv1 - pv0, uc, .01, mid, MK.liner);
  for (const u of [MI_G0 + .08, MI_G1 - .08]) {
    box(c, .12, .012, pv1 - pv0, u, .026, mid, MK.hazard);
    glow(c, 'pitEdge', u + (u < uc ? .12 : -.12), .025, mid, .05, .01, pv1 - pv0 - .1, DG.cyan);
  }
  const plate = mover(c, 'pitGear', { kind: 'rotate', axis: 'y', speed: -2.2, idle: -.5 }, uc, .024, mid);
  plate.kit.add(new THREE.CylinderGeometry(1.08, 1.08, .012, 40), { ...MK.steel });
  for (let k = 0; k < 24; k++) { const t = new THREE.BoxGeometry(.13, .012, .16); t.translate(0, 0, 1.12); t.rotateY(k / 24 * Math.PI * 2); plate.kit.add(t, { ...MK.steel }); }
  plate.kit.add(new THREE.TorusGeometry(.7, .03, 4, 32), { ...MK.cyanDeep, rot: [Math.PI / 2, 0, 0], at: [0, .01, 0], scl: [1, 1, .3] });
  const vortex = mover(c, 'pitVortex', { kind: 'rotate', axis: 'y', speed: 5, idle: 1.4 }, uc, .05, mid);
  decal(c, swirlTexture(), new THREE.CircleGeometry(1.45, 48), 0, 0, 0, [-Math.PI / 2, 0, 0], vortex.g, .95, true);
  const vortex2 = mover(c, 'pitVortex2', { kind: 'rotate', axis: 'y', speed: 3.2, idle: .9 }, uc, .07, mid);
  decal(c, swirlTexture(), new THREE.CircleGeometry(1.05, 48), 0, 0, 0, [-Math.PI / 2, 0, 0], vortex2.g, .6, true);
  // swirling spin-energy column rising out of the gear plate (visual only; stays below the 1.05 m lips)
  const column = mover(c, 'pitColumn', { kind: 'rotate', axis: 'y', speed: 4.2, idle: 1.2 }, uc, 0, mid);
  for (const [r, h, op] of [[1.32, .95, .85], [1.05, .7, .6]]) decal(c, streakTexture(), new THREE.CylinderGeometry(r, r * .92, h, 40, 1, true).translate(0, h / 2 + .03, 0), 0, 0, 0, null, column.g, op, true);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#3ad8ff', transparent: true, opacity: .6, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.position.set(...L(c, uc, .7, mid)); halo.scale.set(4.4, 2.4, 1); halo.name = 'pitHalo'; flat(halo); halo.userData.ownedMaterial = true; c.root.add(halo);
  // meshing gear trains turning inside both pit faces (kicker face + landing face)
  for (const v of [MI_LIPA, MI_LIPB]) {
    const s = v < mid ? 1 : -1, fv = y => v + s * (GAP_FACE * (1 - y / GAP_LIP) + .05);
    glow(c, 'pitFace', uc, .1, fv(.1) - s * .01, gw - .3, .05, .02, DG.cyan);
    const lean = s * Math.atan2(GAP_FACE, GAP_LIP);
    for (const [gu, gy, r, n, sp, kind] of [[uc - .85, .52, .4, 14, 1, MK.slate], [uc - .09, .48, .32, 11, -1.25, MK.cyan], [uc + .7, .54, .4, 14, 1, MK.slate]]) {
      const g = mover(c, `pitCog${gu.toFixed(1)}${s}`, { kind: 'rotate', axis: 'z', speed: 3 * sp, idle: .7 * sp }, gu, gy, fv(gy));
      g.g.rotation.x = lean;
      gearZ(g.kit, r, n, .08, [0, 0, 0], kind, kind);
    }
  }
  // exit lanes either side of the pit: flat floor belts so a slow roll-in is never trapped
  for (const lu of [(MI_T0 + MI_G0) / 2, (MI_G1 + MI_T1) / 2]) conveyorBelt(c, [[lu, .05, 0], [lu, D - .05, 0]], .82, { colors: [c.sig, HAZARD_AMBER], idle: .9, busy: 2.6, glowIdle: 1.2, curbs: false });
  // ---- ROOF: angled exhaust fans on the gable chamfers, big spinning cowl, stacks + mast -----
  const ang = Math.atan2(MI_CH, MI_CH * .85);
  for (const [u, spin] of [[(MI_LEDGE + MI_T0) / 2, 1], [(MI_T1 + W - MI_LEDGE) / 2, -1]]) {
    for (const sv of [1, -1]) {
      const v = mid + sv * (mid - MI_NV - MI_CH * .42), y = MI_H - MI_CH / 2;
      slopeFan(c, `slopeFan${u > 5 ? 'R' : 'L'}${sv > 0 ? 'F' : 'B'}`, u, y + .02, v, sv * ang, spin);
    }
  }
  // big round exhaust cowl (left house) with spinning fan and spin-wake rings
  const cu = (MI_LEDGE + MI_T0) / 2, cv = mid - .3, ct = MI_H + .12;
  part(c, tiers([[.95, .5], [.82, .75]], 28), cu, ct, cv, MK.slateRiv);
  ring(c, .97, .08, cu, ct + .5, cv, 'y', MK.white);
  part(c, lathe([[.82, 0], [1.0, .12], [1.0, .34], [.86, .34], [.8, .12]], 32), cu, ct + 1.25, cv, MK.cyan);
  ring(c, 1.0, .06, cu, ct + 1.59, cv, 'y', MK.white);
  part(c, new THREE.CylinderGeometry(.8, .8, .04, 28), cu, ct + 1.26, cv, MK.liner);
  const cf = mover(c, 'cowlFan', { kind: 'rotate', axis: 'y', speed: 10, idle: 2.4 }, cu, ct + 1.36, cv);
  cf.kit.add(bladeRing(8, .12, .76, .26, .04, .55), { ...MK.chrome });
  cf.kit.add(new THREE.SphereGeometry(.13, 12, 8), { ...MK.cyan });
  for (const [r, y, arc] of [[1.25, .28, 4.2], [1.4, .5, 3.4]]) {
    const w = mover(c, `cowlWake${r}`, { kind: 'rotate', axis: 'y', speed: 6, idle: 1.5 }, cu, ct + 1.36 + y, cv);
    w.kit.add(new THREE.TorusGeometry(r, .03, 4, 40, arc), { ...MK.hub, rot: [Math.PI / 2, 0, 0] });
  }
  // right house: twin slim stacks, antenna mast + beacon
  for (const [u, v, h] of [[(MI_T1 + W - MI_LEDGE) / 2 - .3, mid + .45, 2.3], [(MI_T1 + W - MI_LEDGE) / 2 + .35, mid - .35, 1.8]]) {
    part(c, tiers([[.3, h * .7], [.26, h * .3]], 18), u, MI_H + .12, v, MK.frameRiv);
    tube(c, .34, .14, u, MI_H + .12 + h - .07, v, 'y', MK.deep);
    tube(c, .32, .1, u, MI_H + .12 + h * .45, v, 'y', MK.cyan);
  }
  beacon(c, (MI_T1 + W - MI_LEDGE) / 2 + .5, MI_H + .12, D - 2.1, 1.6, DG.cyan);
}

// Registered in FACTORY_PIECES (factory.js).
export const millHall = machine('Spin Mill House', 'mill', 5, 4, '#28c8f0', millTerrain, millGrind, hallZone(5, 4, 6.0), buildMill,
  { key: '6', ramp: true, blurb: '10×8 m Twin-Turbine Mill: kickflip the 3.2 m Turbine Pit gap through the hall to deposit PLATE → GEAR.', labelY: 9.2, labelW: 5.4 });
