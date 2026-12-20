// assembler hall — terrain, grind lines and decorate. Owned by one agent at a time; shared helpers live in ../factory-kit.js.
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
// 9. TRUCK ASSEMBLY ARENA FINALE — 7×6 cells (14 m × 12 m, open roof)   [COMBO hall]
//    "Robot Assembly Line Arena": an open-roof stadium bowl (2.4 m true-vert walls, grindable
//    chrome perimeter coping, wide roll-in mouth at the front, raised Center Spine) ringed by a
//    blue/cream stadium shell. An overhead assembly line loops the back and both sides carrying
//    MOTORS and BEARINGS to a gallery of orange robot arms; finished chrome TRUCKS hang on a
//    trophy rack; floodlight masts and a big blue scoreboard crown the Drop-In Tower.
//    DROP-IN TOWER SPLINE (back-right corner, in an 8×7-cell footprint): a 7.5 m tower deck with a steep (56°) straight
//    roll-in that runs tangentially into the bowl's corner transition. Ride up its shoulders onto
//    the deck, climb the 6-step service stair, then drop in. Live Combo Charge Ring on the rim.
// ---------------------------------------------------------------------------------------------
const AS_W = 7 * CELL, AS_D = 6 * CELL; // 14m × 12m stadium arena (bowl + shell)
const AS_FW = 8, AS_FD = 7, FP_W = AS_FW * CELL, FP_D = AS_FD * CELL; // 16m × 14m footprint: the extra L holds the Drop-In Tower + its stair
const AS_RIM = 2.4, AS_TR = 2.8, AS_DECK = .6, AS_CORNER = 1.4;
const AS_F = { u0: AS_DECK + AS_TR, u1: AS_W - AS_DECK - AS_TR, v0: AS_DECK + AS_TR, v1: AS_D - AS_DECK - AS_TR };
const AS_MOUTH = { u: AS_W / 2, half: 1.8, blend: 1.2 };
const AS_SPINE = { v: AS_D / 2, half: 1.9, h: 1.3, p: 2.2 }; // crest slope p·h/half ≈ 1.5: steep, still a transfer (< 1.6 vert)
const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Distance (m) outside the rounded-rect bowl floor. */
function bowlFloorDist(u, v) {
  const r = AS_CORNER, cu = clamp(u, AS_F.u0 + r, AS_F.u1 - r), cv = clamp(v, AS_F.v0 + r, AS_F.v1 - r);
  return Math.max(0, Math.hypot(u - cu, v - cv) - r);
}
/** Bowl skate surface (no structural solids): vert walls, open front mouth, center spine. */
function bowlSurfaceH(u, v) {
  const d = bowlFloorDist(u, v);
  let h = d >= AS_TR ? AS_RIM : AS_RIM * (1 - Math.sqrt(Math.max(0, 1 - (d / AS_TR) ** 2)));
  if (v < AS_F.v0) h *= smooth01(AS_MOUTH.half, AS_MOUTH.half + AS_MOUTH.blend, Math.abs(u - AS_MOUTH.u));
  const x = AS_SPINE.half - Math.abs(v - AS_SPINE.v);
  if (x > 0 && u > AS_F.u0 - AS_TR && u < AS_F.u1 + AS_TR) h = Math.max(h, AS_SPINE.h * (x / AS_SPINE.half) ** AS_SPINE.p);
  return h;
}

// ---- Drop-In Tower Spline (back-right corner) ------------------------------------------------
// Diagonal band (half-width hw) out of the back-right floor corner. Profile along d (distance from
// the bowl floor): circular transition radius R tangent to the floor, then a straight k = 1.5
// (56°, just under the 1.6 vert threshold) roll-in up to the H = 4.5 m tower deck. Inside the bowl
// the band blends smoothly into the corner wall (no lips); above the deck it stands as a ramp with
// clean vertical side walls.
const SP = (() => {
  const R = 1.5, k = 1.5, H = 7.5, n = Math.hypot(1, k), dA = R * k / n, hA = R * (1 - 1 / n);
  return { cu: AS_F.u1 - AS_CORNER, cv: AS_F.v1 - AS_CORNER, hw: 1.3, bl: 1.0, R, k, H, dA, hA, dRim: dA + (AS_RIM - hA) / k, dP: dA + (H - hA) / k };
})();
const SQ2 = Math.SQRT2;
const spST = (u, v) => { const du = u - SP.cu, dv = v - SP.cv; return [(du + dv) / SQ2, (du - dv) / SQ2]; };
const spUV = (s, t) => [SP.cu + (s + t) / SQ2, SP.cv + (s - t) / SQ2];
const SP_SMAX = (FP_W - SP.cu) * SQ2; // diagonal distance from the corner centre to the footprint corner (FP_D − cv is equal)
function splineProfile(d) {
  if (d <= 0) return 0;
  if (d < SP.dA) return SP.R - Math.sqrt(SP.R * SP.R - d * d);
  return Math.min(SP.H, SP.hA + SP.k * (d - SP.dA));
}
/** Bowl + the in-bowl part of the spline (never above the rim): one smooth field, no lips. */
function innerH(u, v) {
  const b = bowlSurfaceH(u, v), [s, t] = spST(u, v);
  if (s <= 0) return b;
  const w = (1 - smooth01(SP.hw, SP.hw + SP.bl, Math.abs(t))) * smooth01(0, 1, s);
  if (w <= 0) return b;
  const sp = Math.min(splineProfile(bowlFloorDist(u, v)), AS_RIM);
  return b + w * (Math.max(sp, b) - b);
}
/** The tower ramp above the deck (hard side walls), or -Infinity outside it. */
function raisedH(u, v) {
  const [s, t] = spST(u, v);
  if (s <= 0 || Math.abs(t) > SP.hw) return -Infinity;
  const d = bowlFloorDist(u, v);
  return d > SP.dRim ? splineProfile(d) : -Infinity;
}
// Tower stair: from the plaza (outside the arena's right wall) straight up to the 7.5 m tower deck.
// 22 × 0.34 m risers — walkable (and low enough that a rolling board just bumps up them).
const AS_STAIR = { u0: 15.3, u1: FP_W, v0: 2.65, v1: 11.25, landing: 12.2, n: 22 };
function stairH(u, v) {
  const S = AS_STAIR;
  if (u < S.u0 || u > S.u1 || v < S.v0 || v > S.landing) return -Infinity;
  if (v > S.v1) return SP.H; // top landing, meets the tower deck flush
  const k = Math.min(S.n - 1, Math.floor((v - S.v0) / ((S.v1 - S.v0) / S.n)));
  return (k + 1) * SP.H / S.n;
}
// Drop-In Tower frame: two front legs flanking the ramp, back corner pillar, outer walls (roof at 11.8 m).
const TW = { L1: [13.41, 13.74], L2: [14.96, 10.49], top: 11.8 };
// Stadium-shell solids standing on the deck (all ≥ 0.38 m behind the coping line).
const AS_SOLIDS = [
  { u0: 0, u1: .9, v0: 0, v1: .9, h: 3.4 }, { u0: AS_W - .9, u1: AS_W, v0: 0, v1: .9, h: 3.4 },   // front corner bastions
  { u0: 0, u1: .16, v0: .9, v1: 10.7, h: 3.6 },                                                     // left stadium wall
  { u0: 0, u1: 1.3, v0: 10.7, v1: AS_D, h: 6.4 },                                                    // back-left bastion
  { u0: 1.3, u1: 9.8, v0: 11.84, v1: AS_D, h: 9.2 },                                                 // robot backdrop wall
  { u0: 9.3, u1: 9.8, v0: 11.78, v1: AS_D, h: 9.45 },                                                // backdrop end pillar
  { u0: AS_W - .14, u1: AS_W, v0: .9, v1: 6.6, h: 7.4 },                                             // trophy wall
  ...[TW.L1, TW.L2].map(([u, v]) => ({ u0: u - .2, u1: u + .2, v0: v - .2, v1: v + .2, h: TW.top })),    // tower legs
  { u0: FP_W - .5, u1: FP_W, v0: FP_D - .5, v1: FP_D, h: TW.top },                                    // tower corner pillar
  { u0: 13.6, u1: FP_W, v0: FP_D - .14, v1: FP_D, h: TW.top }, { u0: FP_W - .14, u1: FP_W, v0: 12.2, v1: FP_D, h: TW.top }, // tower outer walls
];
// The layout is authored in DESIGN coords (tower back-right) and mirrored in u on placement so the
// built hall matches the concept art (robots back-left, trophy rack + scoreboard tower on the right).
const mirrorU = u => FP_W - u;
function assemblyH(u, v) { return designH(mirrorU(u), v); }
function designH(u, v) {
  let h = u <= AS_W && v <= AS_D ? innerH(u, v) : 0; // arena shell; plaza level in the tower L
  for (const s of AS_SOLIDS) if (u >= s.u0 && u <= s.u1 && v >= s.v0 && v <= s.v1 && s.h > h) h = s.h;
  return Math.max(h, raisedH(u, v), stairH(u, v));
}
/** Rim loop runs (rounded rect `off` m out from the lip) with the mouth and the tower ramp removed. */
function rimRuns(off = 0, y = AS_RIM) {
  const R = AS_CORNER + AS_TR + off, a0 = AS_F.u0 + AS_CORNER, a1 = AS_F.u1 - AS_CORNER, b0 = AS_F.v0 + AS_CORNER, b1 = AS_F.v1 - AS_CORNER;
  const pts = [], arc = (cu, cv, t0, t1) => { for (let k = 0; k <= 18; k++) { const t = t0 + (t1 - t0) * k / 18; pts.push([cu + R * Math.cos(t), cv + R * Math.sin(t)]); } };
  pts.push([AS_W / 2, b0 - R]);
  arc(a1, b0, -Math.PI / 2, 0); arc(a1, b1, 0, Math.PI / 2); arc(a0, b1, Math.PI / 2, Math.PI); arc(a0, b0, Math.PI, Math.PI * 1.5);
  pts.push([AS_W / 2, b0 - R]);
  const gap = AS_MOUTH.half + AS_MOUTH.blend;
  const keep = ([u, v]) => { const [s, t] = spST(u, v); return !(v < AS_F.v0 && Math.abs(u - AS_MOUTH.u) < gap) && !(s > 0 && Math.abs(t) < SP.hw + .14); };
  const runs = []; let cur = [];
  for (const q of pts) {
    if (keep(q)) { const p = [+q[0].toFixed(4), +q[1].toFixed(4), y]; if (!cur.length || Math.hypot(p[0] - cur.at(-1)[0], p[1] - cur.at(-1)[1]) > 1e-3) cur.push(p); }
    else { if (cur.length > 1) runs.push(cur); cur = []; }
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}
/** Grindable chrome coping along the tower deck's drop-in lip. */
const towerLip = () => steps(-SP.hw + .12, SP.hw - .12, 8).map(t => {
  const r = AS_CORNER + SP.dP, [u, v] = spUV(Math.sqrt(r * r - t * t), t); return [+u.toFixed(4), +v.toFixed(4), SP.H];
});
const designGrind = [
  ...rimRuns(0).map(pts => path(pts, 'coping')),
  path([[AS_F.u0, AS_SPINE.v, AS_SPINE.h], [AS_F.u1, AS_SPINE.v, AS_SPINE.h]], 'coping'),
  path(towerLip(), 'coping'),
];
const assemblyGrind = designGrind.map(g => path(g.pts.map(([u, v, y]) => [+mirrorU(u).toFixed(4), v, y]).reverse(), g.kind));

// ---- palette (same gunmetal / cream / hazard family as the smelter; royal-blue accent) ------
const AK = {
  cream: { color: '#ece2cc' }, creamPanel: { color: '#ece2cc', trim: 'panel', scale: .5 },
  blue: { color: '#3a6ad8' }, bluePanel: { color: '#3a6ad8', trim: 'panel', scale: .5 }, blueDeep: { color: '#25479e' },
  slate: { color: '#9aabc4' }, slateRiv: { color: '#9aabc4', trim: 'rivets', scale: .5 }, slateDeep: { color: '#5b6d8b' },
  steel: { color: '#4f5a6c' }, steelRiv: { color: '#606b7e', trim: 'rivets', scale: .5 }, gun: { color: GUN_LIGHT, trim: 'panel', scale: .5 },
  louver: { color: '#4f5a6c', trim: 'louver', scale: .5 }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 },
  tread: { color: '#606b7e', trim: 'tread', scale: .5 }, amber: { color: HAZARD_AMBER }, orange: { color: '#f08a34' }, orangeDeep: { color: '#a9531d' },
  concrete: { color: '#c3ccd8', trim: 'panel', scale: 1 }, spine: { color: '#7d92b6', trim: 'panel', scale: .5 },
  chrome: { color: CHROME }, bright: { color: '#dfe7f2' }, ink: { color: INK }, copper: { color: COPPER },
};

function scoreboardTexture() {
  return cachedTex('asm:scoreboard', () => {
    const { c, g } = canvas2d(512, 256);
    g.fillStyle = '#0b1c46'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#3a6ad8'; g.fillRect(0, 0, 512, 14); g.fillRect(0, 242, 512, 14); g.fillRect(0, 0, 14, 256); g.fillRect(498, 0, 14, 256);
    g.fillStyle = INK; g.fillRect(14, 14, 484, 4); g.fillRect(14, 238, 484, 4);
    g.strokeStyle = '#28d8ff'; g.lineWidth = 3;
    g.strokeRect(28, 30, 456, 196);
    // radar dial
    for (const r of [70, 50, 28]) { g.beginPath(); g.arc(120, 128, r, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(120, 128); g.lineTo(178, 92); g.stroke();
    g.fillStyle = '#28d8ff'; g.beginPath(); g.arc(150, 104, 6, 0, Math.PI * 2); g.fill();
    // headline + bars
    g.font = 'italic 900 34px "Arial Narrow", Impact, sans-serif'; g.textBaseline = 'middle';
    g.fillStyle = '#eaf6ff'; g.fillText('TRUCKS', 222, 56, 120);
    g.fillStyle = '#ffbf1f'; g.fillText('×3 COMBO', 352, 56, 124);
    g.fillStyle = '#28d8ff'; g.font = '700 18px monospace'; g.fillText('MOTOR + BEARING', 224, 94);
    const bars = [30, 46, 38, 62, 52, 74, 68, 86];
    bars.forEach((h, k) => { g.fillStyle = k === 7 ? '#ffbf1f' : '#28d8ff'; g.fillRect(226 + k * 30, 210 - h, 20, h); });
    g.fillStyle = 'rgba(40,216,255,.35)'; g.fillRect(222, 212, 250, 3);
    return canvasTex(c);
  });
}
function titleTexture(text) {
  return cachedTex(`asm:title:${text}`, () => {
    const { c, g } = canvas2d(512, 128);
    g.fillStyle = '#c9d2de'; g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#8f9db1'; g.fillRect(0, 96, 512, 32);
    g.strokeStyle = INK; g.lineWidth = 10; g.strokeRect(5, 5, 502, 118);
    g.fillStyle = '#5b6d8b'; for (const x of [22, 490]) for (const y of [24, 104]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
    g.font = '900 64px Impact, "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 9; g.strokeStyle = INK; g.strokeText(text, 256, 66, 440);
    g.fillStyle = '#e9eef5'; g.fillText(text, 256, 66, 440);
    return canvasTex(c);
  });
}
/** Flat textured board (MeshBasic) centred at (u, y, v) facing yaw `ry` (+z local = front). */
function board(c, tex, w, h, u, y, v, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .04), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.set(...L(c, u, y, v)); m.rotation.y = ry; c.root.add(m);
  m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = true; return m;
}
/** Oriented box spanning a→b ([u, v, y]) with cross-section w × h. */
const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
/** Matrix placing a +z-aligned geometry between a and b with its x axis kept horizontal. */
function beamMatrix(c, a, b, drop = 0) {
  const pa = new THREE.Vector3(...L(c, a[0], a[2] - drop, a[1])), pb = new THREE.Vector3(...L(c, b[0], b[2] - drop, b[1]));
  _bz.subVectors(pb, pa); const len = _bz.length(); _bz.normalize();
  _bx.crossVectors(Y_UP, _bz); if (_bx.lengthSq() < 1e-8) _bx.set(1, 0, 0); _bx.normalize();
  _by.crossVectors(_bz, _bx);
  return { m: new THREE.Matrix4().makeBasis(_bx, _by, _bz).setPosition(pa.add(pb).multiplyScalar(.5)), len };
}
function beamAB(c, a, b, w, h, kind, o = {}) {
  const { m, len } = beamMatrix(c, a, b, o.drop ?? 0);
  (o.kit ?? c.kit).add(new THREE.BoxGeometry(w, h, len + (o.ext ?? 0)), { ...(o.glow ? { color: kind, glow: 1 } : kindOf(c, kind)), matrix: m, ink: o.ink });
}
/** Round bar a→b ([u, v, y]). */
function barAB(c, a, b, r, kind, o = {}) {
  const { m, len } = spanMatrix(c, a, b, Y_UP);
  (o.kit ?? c.kit).add(new THREE.CylinderGeometry(r, r, len + (o.ext ?? .02), o.seg ?? 8), { ...kindOf(c, kind), matrix: m, ink: o.ink });
}
const polyline = (c, pts, fn) => { for (let k = 1; k < pts.length; k++) fn(pts[k - 1], pts[k]); };

/** Transparent decal draped 2.5 cm over the tower ramp on the (s, t) patch; texture x runs downhill. */
function rampDecal(c, mat, s0, s1, t0, t1, reps = 1) {
  const ns = 16, nt = 4, pos = [], uv = [], idx = [];
  for (let i = 0; i <= nt; i++) for (let j = 0; j <= ns; j++) {
    const t = t0 + (t1 - t0) * i / nt, s = s0 + (s1 - s0) * j / ns, [u, v] = spUV(s, t);
    pos.push(...L(c, u, splineProfile(bowlFloorDist(u, v)) + .045, v)); uv.push((s1 - s) / (s1 - s0) * reps, i / nt);
  }
  for (let i = 0; i < nt; i++) for (let j = 0; j < ns; j++) { const a = i * (ns + 1) + j, b = a + ns + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.material.side = THREE.DoubleSide; flat(m); m.userData.mirrorGeo = true; m.renderOrder = 2; c.root.add(m); return m;
}
/** Tower ramp: smooth riding sheet (concrete) + blue side walls and outer end face, down to the deck. */
function splineRamp(c, K) {
  const rRim = AS_CORNER + SP.dRim, rP = AS_CORNER + SP.dP, base = 0, rows = [];
  for (const t of steps(-SP.hw, SP.hw, 14)) {
    const s0 = Math.sqrt(rRim * rRim - t * t), sp = Math.sqrt(rP * rP - t * t), s1 = SP_SMAX - Math.abs(t) - .005;
    rows.push([...steps(s0, sp, 60), ...steps(sp, s1, 6).slice(1)].map(s => { const [u, v] = spUV(s, t); return [u, v, splineProfile(bowlFloorDist(u, v)) + .02]; }));
  }
  const pos = [], idx = [], nc = rows[0].length;
  for (const r of rows) for (const [u, v, y] of r) pos.push(...L(c, u, y, v));
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < nc - 1; j++) { const a = i * nc + j; idx.push(a, a + 1, a + nc, a + 1, a + nc + 1, a + nc); }
  // Wind upward.
  const p = k => new THREE.Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const n = new THREE.Vector3().subVectors(p(idx[1]), p(idx[0])).cross(new THREE.Vector3().subVectors(p(idx[2]), p(idx[0])));
  if (n.y < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const top = new THREE.BufferGeometry(); top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); top.setIndex(idx); top.computeVertexNormals();
  c.kit.add(top, { ...K.concrete });
  // Side walls + end face.
  const side = [], quad = (a, b, d, e, out) => {
    const A = new THREE.Vector3(...L(c, a[0], a[2], a[1])), B = new THREE.Vector3(...L(c, b[0], b[2], b[1])), D = new THREE.Vector3(...L(c, d[0], d[2], d[1])), E = new THREE.Vector3(...L(c, e[0], e[2], e[1]));
    const nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(D, A));
    const tri = nn.x * out[0] + nn.z * out[1] >= 0 ? [A, B, D, A, D, E] : [A, D, B, A, E, D];
    for (const q of tri) side.push(q.x, q.y, q.z);
  };
  const dn = q => [q[0], q[1], base];
  for (const [r, o] of [[rows[0], [-1 / SQ2, 1 / SQ2]], [rows.at(-1), [1 / SQ2, -1 / SQ2]]]) for (let j = 0; j < nc - 1; j++) quad(r[j], r[j + 1], dn(r[j + 1]), dn(r[j]), o);
  for (let i = 0; i < rows.length - 1; i++) { const a = rows[i].at(-1), b = rows[i + 1].at(-1); quad(a, b, dn(b), dn(a), [1 / SQ2, 1 / SQ2]); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); sg.computeVertexNormals();
  c.kit.add(sg, { ...K.bluePanel });
  // Side-wall trim: amber lip band just under the riding edge + cyan neon stripe, both following the slope.
  for (const [r, sgn] of [[rows[0], -1], [rows.at(-1), 1]]) {
    const off = sgn * .035, edge = r.filter((q, k) => k % 3 === 0 || k === r.length - 1).map(([u, v, y]) => [u + off / SQ2, v - off / SQ2, y]);
    polyline(c, edge, (a, b) => beamAB(c, a, b, .05, .12, K.amber, { drop: .08, ext: .02 }));
    const low = edge.filter(q => q[2] > base + .55);
    polyline(c, low, (a, b) => beamAB(c, a, b, .03, .07, DG.cyan, { drop: .42, ext: .02, kit: c.glowKit, glow: true }));
  }
}

/** Orange 6-axis assembly robot on the gallery, reaching back (+v) to the line; its tool plunges + spins when busy. */
function robotArm(c, K, u, v, y0, k) {
  const id = nextInkId();
  cbox(c, .74, .2, .62, u, y0 + .1, v, K.steel, .08, { ink: id });
  tube(c, .34, .2, u, y0 + .3, v, 'y', K.orangeDeep, { ink: id });
  cbox(c, .62, .6, .56, u, y0 + .68, v, K.orange, .14);
  tube(c, .25, .74, u, y0 + .8, v, 'x', K.steel);
  tube(c, .14, .8, u, y0 + .8, v, 'x', K.amber);
  const sx = k % 2 ? 1 : -1, S = [u, v, y0 + .8], E = [u + sx * .5, v - .3, y0 + 2.0], Wr = [u + sx * .05, v + .12, y0 + 1.45];
  beamAB(c, S, E, .42, .4, K.orange, { ext: .16 });
  tube(c, .23, .56, E[0], E[2], E[1], 'x', K.steel);
  tube(c, .12, .62, E[0], E[2], E[1], 'x', K.amber);
  beamAB(c, E, Wr, .32, .32, K.orange, { ext: .14 });
  cbox(c, .38, .36, .38, Wr[0], Wr[2], Wr[1], K.orangeDeep, .07);
  const tool = mover(c, `robotTool${k}`, { kind: 'stroke', axis: 'z', travel: .1, speed: 2.4 + (k % 3) * .55 }, Wr[0], Wr[2], Wr[1] + .2);
  tool.kit.add(new THREE.CylinderGeometry(.09, .12, .22, 12), { ...K.steel, rot: [Math.PI / 2, 0, 0] });
  const chuck = mover(c, `robotChuck${k}`, { kind: 'rotate', axis: 'z', speed: 7 * (k % 2 ? 1 : -1), idle: 0 }, 0, 0, .15, tool.g);
  chuck.kit.add(new THREE.CylinderGeometry(.15, .15, .08, 12), { ...K.chrome, rot: [Math.PI / 2, 0, 0] });
  for (const s of [-1, 1]) chuck.kit.add(new THREE.BoxGeometry(.06, .1, .2), { ...K.amber, at: [s * .1, 0, .1] });
  glowGeo(c, new THREE.SphereGeometry(.07, 8, 6), Wr[0], Wr[2], Wr[1] + .5, DG.warm);
}

/** Chrome skateboard truck trophy mounted on a wall facing −u (axle along v). */
function truckTrophy(c, K, u, y, v) {
  const id = nextInkId();
  box(c, .06, .34, .46, u - .03, y + .08, v, K.amber, { ink: id });                        // trophy hook plate
  box(c, .08, .26, .38, u - .1, y + .08, v, K.chrome, { ink: id });                          // baseplate
  part(c, trapezoid(.12, .5, .22, .22), u - .22, y - .16, v, K.bright, { rot: [0, Math.PI / 2, 0], ink: id }); // hanger
  tube(c, .04, .86, u - .22, y - .12, v, 'z', K.chrome, { ink: id });                        // axle
  for (const s of [-1, 1]) tube(c, .055, .06, u - .22, y - .12, v + s * .44, 'z', K.amber);  // axle nuts
  tube(c, .05, .2, u - .17, y + .02, v, 'y', K.orange);                                       // bushing
  tube(c, .025, .3, u - .17, y + .04, v, 'y', K.chrome);                                      // kingpin
}

/** Lattice floodlight mast with a 3×4 lamp head aimed at the bowl. */
function floodMast(c, K, u, v, y0, y1, name) {
  const id = nextInkId(), a = .2;
  for (const [du, dv] of [[-a, -a], [a, -a], [a, a], [-a, a]]) tube(c, .045, y1 - y0, u + du, (y0 + y1) / 2, v + dv, 'y', K.steel, { ink: id, seg: 6 });
  const faces = [[[-a, -a], [a, -a]], [[a, -a], [a, a]], [[a, a], [-a, a]], [[-a, a], [-a, -a]]];
  for (let y = y0; y < y1 - .4; y += .8) for (const [[u0, v0], [u1, v1]] of faces) {
    barAB(c, [u + u0, v + v0, y], [u + u1, v + v1, y + .8], .022, K.steel, { ink: id, seg: 5 });
    barAB(c, [u + u1, v + v1, y], [u + u0, v + v0, y + .8], .022, K.steel, { ink: id, seg: 5 });
  }
  cbox(c, .7, .12, .7, u, y1, v, K.amber, .04);
  const head = mover(c, name, { kind: 'rotate', axis: 'y', speed: 0, idle: 0 }, u, y1 + .78, v);
  head.g.rotation.set(.32, Math.atan2(AS_W / 2 - u, AS_D / 2 - v), 0, 'YXZ');
  head.kit.add(chamferBox(1.9, .3, 1.4, .08).rotateX(Math.PI / 2), { ...K.steel });
  head.kit.add(new THREE.BoxGeometry(2.0, .1, .34), { ...K.amber, at: [0, .74, 0] });
  for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) {
    const at = [-.66 + q * .44, .42 - r * .42, .16];
    head.kit.add(new THREE.TorusGeometry(.17, .035, 6, 16), { ...K.ink, at });
    head.kit.add(new THREE.CylinderGeometry(.15, .15, .05, 14), { color: '#fff3c4', glow: 2.4, at: [at[0], at[1], .17], rot: [Math.PI / 2, 0, 0] });
  }
  tube(c, .1, .5, u, y1 + .25, v, 'y', K.steel);
}

/** Stadium facade skin on an outer face: blue panelled wall following `topAt`, amber cap, cyan tubes, hazard plinth. */
function facadeFront(c, K, u0, u1, topAt, n = 24) {
  const s = new THREE.Shape(), us = steps(u0, u1, n);
  s.moveTo(u0, 0); for (const u of us) s.lineTo(u, Math.max(.3, topAt(u) - .14)); s.lineTo(u1, 0); s.closePath();
  part(c, extrude(s, .08), 0, 0, -.04, K.bluePanel);
  const cap = us.map(u => [u, -.07, topAt(u) - .05]);
  polyline(c, cap, (a, b) => beamAB(c, a, b, .2, .14, K.amber, { ext: .02 }));
}

const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
function mirrorGeo(g) {
  g.applyMatrix4(MIRROR);
  if (g.index) { const a = g.index.array; for (let k = 0; k < a.length; k += 3) { const t = a[k + 1]; a[k + 1] = a[k + 2]; a[k + 2] = t; } g.index.needsUpdate = true; return; }
  for (const name in g.attributes) {
    const at = g.attributes[name], n = at.itemSize, arr = at.array;
    for (let k = 0; k + 2 < at.count; k += 3) for (let j = 0; j < n; j++) { const i1 = (k + 1) * n + j, i2 = (k + 2) * n + j, t = arr[i1]; arr[i1] = arr[i2]; arr[i2] = t; }
    at.needsUpdate = true;
  }
}
/** Mirror everything built so far in local x (u ↦ W − u): kit geometry, movers, boards, ring/belt meshes. */
function mirrorBuild(c, rootBefore) {
  for (const kit of [c.kit, c.glowKit, c.railKit, ...c.movers.map(m => m.kit)]) kit.parts.forEach(mirrorGeo);
  for (const { g } of c.movers) {
    g.position.x *= -1; g.rotation.y *= -1; g.rotation.z *= -1;
    const mm = g.userData.machineMotion;
    if (mm.kind === 'stroke' && mm.axis === 'x') { mm.travel *= -1; mm.base = g.position.x; }
    if (mm.kind === 'rotate' && mm.axis !== 'x') { mm.speed *= -1; mm.idle = -(mm.idle ?? 0); }
  }
  const moverGroups = new Set(c.movers.map(m => m.g));
  for (const o of c.root.children) {
    if (rootBefore.has(o) || moverGroups.has(o)) continue;
    o.position.x *= -1; o.rotation.y *= -1;
    if (o.userData.mirrorGeo) mirrorGeo(o.geometry);
  }
}

function assemblerDecor(c) {
  const rootBefore = new Set(c.root.children);
  assemblerDesign(c);
  mirrorBuild(c, rootBefore);
}
function assemblerDesign(c) {
  const W = c.w, D = c.d, K = AK, gl = DG.cyan;
  // ---- BOWL: one smooth concrete shell (vert walls, roll-in mouth, spine, spline shoulders) ----
  // (+2 cm visual lift keeps the bowl floor from z-fighting the plaza; physics uses the exact surface)
  fieldSurface(c, (u, v) => innerH(u, v) + .02, steps(0, W, 112), steps(0, D, 96), K.concrete);
  fieldSurface(c, (u, v) => innerH(u, v) + .035, steps(AS_F.u0 - .4, AS_F.u1 + .4, 40), steps(AS_SPINE.v - AS_SPINE.half, AS_SPINE.v + AS_SPINE.half, 24), K.spine, { skirts: false });
  splineRamp(c, K);
  { const r0 = AS_CORNER + SP.dRim + .25, r1 = AS_CORNER + SP.dP - .15;
    rampDecal(c, new THREE.MeshBasicMaterial({ map: chevronTexture([DG.cyan, HAZARD_AMBER], 3), transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }), r0, r1, -.55, .55, 2);
    for (const t of [-1.05, 1.05]) rampDecal(c, new THREE.MeshBasicMaterial({ color: HAZARD_AMBER, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }), AS_CORNER + SP.dRim - .6, r1 + .1, t - .06, t + .06); }
  const copeTube = (pts, r, kind) => polyline(c, pts, (a, b) => {
    const { m, len } = spanMatrix(c, a, b, Y_UP); c.kit.add(new THREE.CylinderGeometry(r, r, len + .02, 12), { ...kindOf(c, kind), matrix: m });
  });
  for (const g of designGrind.slice(0, -2)) copeTube(g.pts, .075, K.chrome);
  copeTube(designGrind.at(-2).pts, .07, K.amber);
  copeTube(designGrind.at(-1).pts, .075, K.chrome);
  for (const sv of [-1, 1]) glow(c, 'spineFoot', W / 2, .03, AS_SPINE.v + sv * (AS_SPINE.half + .05), AS_F.u1 - AS_F.u0 - 2.4, .02, .07, gl);
  glow(c, 'spineCrest', W / 2, AS_SPINE.h - .07, AS_SPINE.v, AS_F.u1 - AS_F.u0 - .2, .04, .22, HAZARD_AMBER);
  for (const run of rimRuns(.18, AS_RIM + .01)) copeTube(run, .03, 'hazard');
  // Tower deck lip: flush hazard band behind the coping.
  const lipBand = steps(-SP.hw + .05, SP.hw - .05, 8).map(t => { const r = AS_CORNER + SP.dP + .25, [u, v] = spUV(Math.sqrt(r * r - t * t), t); return [u, v, SP.H + .022]; });
  polyline(c, lipBand, (a, b) => beamAB(c, a, b, .3, .006, K.hazard, { ext: .02 }));
  // Floor graphics: target rings either side of the spine + mouth chevrons pointing in.
  for (const v of [(AS_F.v0 + AS_SPINE.v - AS_SPINE.half) / 2 + .15, (AS_F.v1 + AS_SPINE.v + AS_SPINE.half) / 2 - .15]) {
    glowGeo(c, new THREE.TorusGeometry(1.0, .04, 6, 40), W / 2, .025, v, gl, [Math.PI / 2, 0, 0]);
    glowGeo(c, new THREE.TorusGeometry(.45, .04, 6, 28), W / 2, .025, v, HAZARD_AMBER, [Math.PI / 2, 0, 0]);
  }
  const arrows = glowDecal([DG.cyan, HAZARD_AMBER], 3, 1.6);
  for (const v of [.9, 2.3]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, .9), arrows);
    m.position.set(...L(c, W / 2, .025, v)); m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); flat(m); c.root.add(m);
  }
  // LIVE Combo Charge Ring around the rim (world.js drives it from machine.bowlCharge).
  rimRuns(.36, AS_RIM + .06).forEach((run, k) => {
    const curve = new THREE.CatmullRomCurve3(run.map(([u, v, y]) => new THREE.Vector3(...L(c, u, y, v))), false, 'centripetal');
    const ringMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, run.length * 6, .1, 6, false), new THREE.MeshBasicMaterial({ color: DG.cyan, toneMapped: false }));
    ringMesh.name = k ? `chargeRing${k}` : 'chargeRing'; ringMesh.castShadow = ringMesh.receiveShadow = false;
    ringMesh.userData.noOutline = ringMesh.userData.noBatch = true; ringMesh.userData.ownedMaterial = true;
    ringMesh.userData.machineMotion = { kind: 'chargeRing' }; ringMesh.userData.mirrorGeo = true;
    c.root.add(ringMesh);
  });

  // ---- STADIUM SHELL -------------------------------------------------------------------------
  const frontTop = u => innerH(u, 0) + .02;
  facadeFront(c, K, .9, W - .9, frontTop, 60);
  for (const [a, b] of [[.9, 4.0], [10.0, W - .9]]) {
    const mid = (a + b) / 2, len = b - a;
    hazard(c, mid, .2, -.06, len - .1, .3, .06);
    for (const y of [1.05, 1.55]) {
      glowGeo(c, new THREE.CylinderGeometry(.06, .06, len - .3, 10), mid, y, -.13, gl, [0, 0, Math.PI / 2]);
      for (let u = a + .4; u < b - .2; u += 1.1) box(c, .08, .16, .12, u, y, -.1, K.chrome);
    }
    for (let u = a + .55; u < b - .3; u += 1.6) box(c, .5, .32, .04, u, .62, -.1, K.louver);
  }
  // Cream pillars along the front (tops follow the wall line; mouth-flank pillars step down).
  for (const u of [2.45, 4.35, 9.65, 11.55]) {
    const h = Math.min(frontTop(u - .3), frontTop(u + .3)) - .02;
    cbox(c, .62, h, .3, u, h / 2, -.1, K.cream, .08);
    box(c, .66, .12, .34, u, h - .08, -.1, K.amber);
    box(c, .3, Math.max(.2, h - .9), .04, u, h / 2, -.27, K.blueDeep);
  }
  // Front corner bastions + left/right stadium walls + back-left bastion.
  for (const u of [.45, W - .45]) {
    cbox(c, .9, 3.4, .9, u, 1.7, .45, K.creamPanel, .14);
    box(c, .96, .16, .96, u, 3.36, .45, K.amber);
    box(c, .5, 2.0, .04, u, 1.6, -.01, K.blue);
    glow(c, 'bastionTube', u, 1.6, -.05, .1, 1.7, .06, gl);
    box(c, .96, .26, .96, u, .13, .45, K.steel);
  }
  // Left wall (outer face seen from the plaza): blue panels, cream pilasters, cyan tubes, amber cap.
  box(c, .16, 3.6, 9.8, .08, 1.8, 5.8, K.bluePanel);
  box(c, .3, .14, 9.8, .1, 3.58, 5.8, K.amber);
  for (const v of [3.2, 5.8, 8.4]) { cbox(c, .3, 3.5, .62, -.05, 1.75, v, K.cream, .08); box(c, .34, .12, .66, -.05, 3.3, v, K.amber); }
  for (const y of [1.2, 1.7]) glowGeo(c, new THREE.CylinderGeometry(.06, .06, 9.6, 10), -.1, y, 5.8, gl, [Math.PI / 2, 0, 0]);
  hazard(c, -.06, .2, 5.8, .06, .3, 9.6);
  for (const v of [2.0, 4.5, 7.1, 9.7]) box(c, .04, .3, .5, -.1, .62, v, K.louver);
  cbox(c, 1.3, 6.4, 1.3, .65, 3.2, D - .65, K.creamPanel, .16);
  box(c, 1.36, .18, 1.36, .65, 6.35, D - .65, K.amber);
  box(c, .04, 3.6, .7, -.01, 3.4, D - .65, K.blue); box(c, .7, 3.6, .04, .65, 3.4, D - 1.31, K.blue);
  glow(c, 'bastionTube', -.05, 3.4, D - .65, .06, 3.0, .1, gl); glow(c, 'bastionTube', .65, 3.4, D - 1.35, .1, 3.0, .06, gl);
  floodMast(c, K, .65, D - .65, 6.44, 11.0, 'floodL');

  // ---- ROBOT BACKDROP + GALLERY ----------------------------------------------------------------
  box(c, 8.5, 8.4, .16, 5.55, 4.2, D - .08, K.steel);
  box(c, 8.4, 2.2, .04, 5.55, 7.2, D - .17, K.slateDeep);                  // recessed bay behind the robots
  // Stadium skybox windows under the robot gallery.
  box(c, 8.4, 2.0, .05, 5.55, 4.25, D - .18, K.ink);
  for (let k = 0; k < 6; k++) {
    const u = 2.05 + k * 1.4;
    glow(c, 'skybox', u, 4.25, D - .21, 1.15, 1.6, .03, '#7fe8ff');
    box(c, .06, 1.6, .05, u, 4.25, D - .23, K.ink);
  }
  for (let k = 0; k <= 6; k++) cbox(c, .26, 3.5, .14, 1.35 + k * 1.4, 4.25, D - .23, K.cream, .04);
  box(c, 8.5, .12, .14, 5.55, 3.2, D - .23, K.amber); box(c, 8.5, .12, .14, 5.55, 5.3, D - .23, K.amber);
  hazard(c, 5.55, 2.7, D - .2, 8.4, .3, .04);
  glow(c, 'bayNeon', 5.55, 5.95, D - .2, 8.2, .1, .04, gl);
  glow(c, 'bayNeon', 5.55, 8.18, D - .2, 8.2, .08, .04, gl);
  cbox(c, 8.9, .8, .5, 5.55, 8.8, D - .25, K.bluePanel, .1);                // top fascia
  box(c, 9.0, .12, .56, 5.55, 9.24, D - .25, K.amber); box(c, 9.0, .1, .56, 5.55, 8.38, D - .25, K.amber);
  // Cantilevered robot gallery (underside 6.1 m: 3.7 m over the back coping).
  cbox(c, 8.5, .3, 1.34, 5.55, 6.25, D - .83, K.steel, .06);
  box(c, 8.5, .02, 1.3, 5.55, 6.41, D - .83, K.tread);
  box(c, 8.54, .1, .06, 5.55, 6.2, D - 1.5, K.hazard);
  glow(c, 'galleryNeon', 5.55, 6.12, D - 1.48, 8.3, .04, .04, gl);
  // Six robot arms reaching up to the overhead line.
  for (let k = 0; k < 6; k++) robotArm(c, K, 1.75 + k * 1.4, D - 1.15, 6.4, k);
  // Title plate on stilts above the fascia.
  for (const u of [2.2, 5.6]) box(c, .14, .5, .14, u, 9.5, D - .2, K.steel);
  board(c, titleTexture('TRUCK ASSEMBLY'), 5.4, 1.35, 3.9, 10.35, D - .22);
  box(c, 5.6, .14, .3, 3.9, 9.62, D - .22, K.amber);
  floodMast(c, K, 7.9, D - .3, 9.3, 11.4, 'floodC');

  // ---- OVERHEAD ASSEMBLY LINE (stadium U-loop: left, back, right) -----------------------------
  const LY = 8.6, LV = D - .75, LU0 = 1.0, LU1 = W - 1.0, LR = 1.0, LF = 1.5, line = [];
  line.push([LU0, LF, LY]);
  for (let k = 0; k <= 8; k++) { const a = Math.PI - k * Math.PI / 16; line.push([LU0 + LR + LR * Math.cos(a), LV - LR + LR * Math.sin(a), LY]); }
  for (let k = 0; k <= 8; k++) { const a = Math.PI / 2 - k * Math.PI / 16; line.push([LU1 - LR + LR * Math.cos(a), LV - LR + LR * Math.sin(a), LY]); }
  line.push([LU1, LF, LY]);
  polyline(c, line, (a, b) => beamAB(c, a, b, .36, .28, K.steel, { ext: .04 }));
  polyline(c, line, (a, b) => beamAB(c, a, b, .4, .06, K.amber, { ext: .04, drop: .17 }));
  conveyorBelt(c, line.map(([u, v, y]) => [u, v, y + .14]), .3, { colors: [gl, HAZARD_AMBER], curbs: false, idle: .5, busy: 2.2 }).userData.mirrorGeo = true;
  for (const v of [LF + .1]) for (const u of [LU0, LU1]) cbox(c, .5, .4, .4, u, LY, v - .05, K.amber, .06); // end bumpers
  // Supports: left wall posts, fascia brackets, trophy-wall posts.
  for (const v of [2.4, 5.4, 8.4]) { box(c, .2, LY + .2 - 3.6, .2, .08, (LY + .2 + 3.6) / 2, v, K.steel); beamAB(c, [.08, v, LY + .2], [LU0, v, LY + .2], .14, .14, K.steel); }
  for (const u of [2.5, 5.5, 8.5]) beamAB(c, [u, D - .5, LY + .1], [u, LV, LY + .1], .14, .14, K.steel);
  for (const v of [2.4, 5.0]) { box(c, .2, LY + .2 - 7.4, .2, W - .07, (LY + .2 + 7.4) / 2, v, K.steel); beamAB(c, [W - .07, v, LY + .2], [LU1, v, LY + .2], .14, .14, K.steel); }
  // Carriers with MOTORS (copper cans) and BEARINGS (chrome rings); the back run indexes when busy.
  const carrier = (kit, x, y, z, k, alongU) => {
    kit.add(new THREE.CylinderGeometry(.03, .03, .4, 6), { ...K.chrome, at: [x, y - .32, z] });
    kit.add(new THREE.BoxGeometry(.3, .06, .14), { ...K.amber, at: [x, y - .52, z], rot: [0, alongU ? 0 : Math.PI / 2, 0] });
    if (k % 2 === 0) {
      kit.add(new THREE.CylinderGeometry(.19, .19, .42, 14), { ...K.copper, at: [x, y - .78, z], rot: alongU ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0] });
      for (const s of [-1, 1]) kit.add(new THREE.CylinderGeometry(.2, .2, .05, 14), { ...K.chrome, at: alongU ? [x + s * .22, y - .78, z] : [x, y - .78, z + s * .22], rot: alongU ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0] });
      kit.add(new THREE.CylinderGeometry(.04, .04, .2, 8), { ...K.chrome, at: alongU ? [x - .3, y - .78, z] : [x, y - .78, z - .3], rot: alongU ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0] });
    } else {
      kit.add(new THREE.TorusGeometry(.2, .07, 8, 18), { ...K.chrome, at: [x, y - .8, z], rot: [0, alongU ? 0 : Math.PI / 2, 0] });
      kit.add(new THREE.TorusGeometry(.1, .035, 6, 14), { ...K.amber, at: [x, y - .8, z], rot: [0, alongU ? 0 : Math.PI / 2, 0] });
    }
  };
  const backRun = mover(c, 'lineIndex', { kind: 'stroke', axis: 'x', travel: .45, speed: 1.3 }, FP_W / 2, 0, FP_D / 2);
  for (let k = 0; k < 13; k++) { const u = 1.75 + k * .7; if (u > 10.6) break; carrier(backRun.kit, ...L(c, u, LY, LV), k, true); }
  for (let k = 0; k < 6; k++) { const v = 2.3 + k * 1.15; carrier(c.kit, ...L(c, LU0, LY, v), k + 1, false); if (v < 8.2) carrier(c.kit, ...L(c, LU1, LY, v), k, false); }

  // ---- TROPHY RACK of finished chrome trucks (trophy-wall inner face, ≥ 4.7 m) ----------------
  box(c, .14, 7.4, 5.7, W - .07, 3.7, 3.75, K.bluePanel);
  box(c, .3, .14, 5.7, W - .1, 7.38, 3.75, K.amber);
  glow(c, 'wallNeon', W - .16, 4.3, 3.75, .04, .08, 5.5, gl);
  box(c, .06, 2.8, 4.9, W - .17, 6.05, 3.75, K.gun);
  for (const y of [4.62, 7.48]) box(c, .1, .12, 5.0, W - .18, y, 3.75, K.amber);
  for (const v of [1.27, 6.23]) box(c, .1, 2.98, .12, W - .18, 6.05, v, K.amber);
  glow(c, 'rackNeon', W - .23, 4.75, 3.75, .03, .05, 4.7, gl);
  for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) truckTrophy(c, K, W - .2, 5.15 + r * .85, 1.95 + q * 1.2);
  box(c, .04, 7.0, 5.6, W + .02, 3.5, 3.75, K.blue);                         // outer face
  for (const v of [1.15, 3.75, 6.35]) { cbox(c, .24, 7.3, .6, W + .06, 3.65, v, K.creamPanel, .08); box(c, .28, .14, .64, W + .06, 7.25, v, K.amber); }
  for (const v of [2.45, 5.05]) { box(c, .06, 1.2, 1.6, W + .04, 5.3, v, K.louver); glow(c, 'outerNeon', W + .08, 6.3, v, .04, .1, 1.7, gl); }
  hazard(c, W + .05, .2, 3.75, .06, .3, 5.5); box(c, .1, .14, 5.7, W + .05, AS_RIM, 3.75, K.amber);
  // Arena outer face between the trophy wall and the tower ramp.
  box(c, .04, 2.3, 3.5, W + .02, 1.15, 8.4, K.bluePanel); box(c, .2, .14, 3.6, W + .06, 2.33, 8.4, K.amber);
  cbox(c, .3, 2.6, .5, W + .1, 1.3, 6.85, K.creamPanel, .08); box(c, .34, .14, .54, W + .1, 2.6, 6.85, K.amber);
  glow(c, 'outerNeon', W + .07, 1.5, 8.4, .04, .1, 3.3, gl); hazard(c, W + .05, .2, 8.4, .06, .3, 3.4);
  for (const y of [1.2, 1.7]) glowGeo(c, new THREE.CylinderGeometry(.06, .06, 5.4, 10), W + .1, y, 3.75, gl, [Math.PI / 2, 0, 0]);

  // ---- DROP-IN TOWER (7.5 m deck): legs, lintel + scoreboard, walls, floodlight, plaza stair ---
  const [A1, A2] = [TW.L1, TW.L2], T = TW.top;
  for (const [u, v] of [A1, A2]) {
    cbox(c, .4, T, .4, u, T / 2, v, K.creamPanel, .08);
    for (let y = 1.4; y < T - .5; y += 1.8) box(c, .46, .12, .46, u, y, v, K.amber);
    glow(c, 'legNeon', u, T / 2, v, .44, T - 1.6, .06, gl); glow(c, 'legNeon', u, T / 2, v, .06, T - 1.6, .44, gl);
  }
  cbox(c, .5, T + .2, .5, FP_W - .25, (T + .2) / 2, FP_D - .25, K.creamPanel, .1);
  box(c, FP_W - 13.6, T, .14, (13.6 + FP_W) / 2, T / 2, FP_D - .07, K.bluePanel);
  box(c, .14, T, FP_D - 12.2, FP_W - .07, T / 2, (12.2 + FP_D) / 2, K.bluePanel);
  for (const [u, v, w, d] of [[(13.6 + FP_W) / 2, FP_D - .1, FP_W - 13.6, .22], [FP_W - .1, (12.2 + FP_D) / 2, .22, FP_D - 12.2]]) {
    box(c, w + .04, .16, d + .04, u, T - .08, v, K.amber);
    box(c, w + .04, .16, d + .04, u, SP.H + .9, v, K.amber);
    glow(c, 'towerNeon', u, SP.H + 2.4, v, Math.max(.04, w - .5), .08, Math.max(.04, d - .5), gl);
  }
  // Roof slab over the deck (≥ 4.3 m clear above it) on the legs + walls.
  const roof = new THREE.Shape([[A1[0] - .3, A1[1] + .2], [A2[0] + .3, A2[1] - .3], [FP_W, 12.2], [FP_W, FP_D], [13.6, FP_D]].map(([u, v]) => new THREE.Vector2(u, v)));
  part(c, extrude(roof, .3).rotateX(Math.PI / 2), 0, T + .15, 0, K.steel, {});
  // Front lintel (bridge between the legs) + big scoreboard + DROP IN plate.
  beamAB(c, [A1[0], A1[1], T - .1], [A2[0], A2[1], T - .1], .44, .6, K.bluePanel, { ext: .4 });
  beamAB(c, [A1[0], A1[1], T + .26], [A2[0], A2[1], T + .26], .5, .1, K.amber, { ext: .46 });
  const du = A1[0] - A2[0], dv = A1[1] - A2[1], ln = Math.hypot(du, dv); // A2→A1 so the faces point at the bowl
  const yaw = Math.atan2(-dv / ln, du / ln), fnu = Math.sin(yaw), fnv = Math.cos(yaw), SB = [(A1[0] + A2[0]) / 2, (A1[1] + A2[1]) / 2];
  const sy = T + 1.85;
  part(c, chamferBox(4.9, 2.7, .34, .1), SB[0], sy, SB[1], K.blueDeep, { rot: [0, yaw, 0] });
  part(c, new THREE.BoxGeometry(5.04, .14, .4), SB[0], sy + 1.36, SB[1], K.amber, { rot: [0, yaw, 0] });
  part(c, new THREE.BoxGeometry(5.04, .12, .4), SB[0], sy - 1.33, SB[1], K.amber, { rot: [0, yaw, 0] });
  board(c, scoreboardTexture(), 4.5, 2.2, SB[0] + fnu * .19, sy, SB[1] + fnv * .19, yaw);
  for (const s of [-1, 1]) part(c, new THREE.BoxGeometry(.16, .9, .16), SB[0] + s * 1.6 * Math.cos(yaw), T + .45, SB[1] - s * 1.6 * Math.sin(yaw), K.steel, { rot: [0, yaw, 0] });
  sign(c, 'DROP IN', SB[0] + fnu * .25, T - .1, SB[1] + fnv * .25, 2.2, true, yaw);
  glowGeo(c, new THREE.BoxGeometry(ln - .4, .07, .05), SB[0] + fnu * .24, T - .45, SB[1] + fnv * .24, gl, [0, yaw, 0]);
  floodMast(c, K, FP_W - .3, FP_D - .3, T + .3, T + 3.6, 'floodR');
  // Plaza stair up the tower's flank (risers + amber nosings + blue stringer + cyan step lights).
  const S = AS_STAIR, run = (S.v1 - S.v0) / S.n;
  for (let k = 0; k < S.n; k++) {
    const h = (k + 1) * SP.H / S.n, v = S.v0 + run * (k + .5);
    box(c, S.u1 - S.u0, h, run, (S.u0 + S.u1) / 2, h / 2, v, K.steel);
    box(c, S.u1 - S.u0 + .02, .03, .07, (S.u0 + S.u1) / 2, h + .015, S.v0 + run * k + .035, K.amber);
  }
  const stringer = new THREE.Shape([[S.v0, 0], [S.v1, SP.H], [S.v1, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
  part(c, extrude(stringer, .06).rotateY(-Math.PI / 2), S.u0 - .03, 0, 0, K.bluePanel);
  for (let k = 2; k < S.n; k += 4) glow(c, 'stepLight', S.u0 - .065, (k + .5) * SP.H / S.n - .12, S.v0 + run * (k + .5), .02, .06, .25, gl);
  // Top landing block (flush with the tower deck).
  box(c, S.u1 - S.u0, SP.H, S.landing - S.v1, (S.u0 + S.u1) / 2, SP.H / 2, (S.v1 + S.landing) / 2, K.bluePanel);
  box(c, S.u1 - S.u0 + .04, .14, S.landing - S.v1 + .04, (S.u0 + S.u1) / 2, SP.H - .07, (S.v1 + S.landing) / 2, K.amber);
}

// Registered in FACTORY_PIECES (factory.js).
export const assemblerHall = machine('Truck Assembly Plant', 'assembler', AS_FW, AS_FD, '#3a6ad8', [], assemblyGrind,
  { u0: -.25, u1: FP_W + .25, v0: -.25, v1: FP_D + .25, y0: -.5, y1: 12.0 }, assemblerDecor,
  { vert: true, ramp: true, height: assemblyH, intakeU: AS_MOUTH.u, blurb: '16×14 m Robot Assembly Arena: open-roof bowl + 7.5 m Drop-In Tower spline. Chain a ×3 COMBO (2+ trick kinds) or charge the bowl to deposit MOTOR + BEARING → TRUCK.', labelY: 17.0, labelW: 6.0 });
