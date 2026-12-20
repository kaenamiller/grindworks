// Vertical Skyway Drydock • standard scenery props (dev-only kit).
// Local paths use [u, v, y]; build space is centred: x = u - W/2, z = v - D/2. Grind y = top of the rail surface.
import * as THREE from 'three';
import { CELL } from '../../config.js';
import { Kit, chamferBox, extrude, lathe, sweep, nextInkId } from './geometry.js';

const cream = '#efe2c8', white = '#f2f1ec', navy = '#252d40', slate = '#7488ad';
const shadow = '#4a5878', coral = '#f06438', amber = '#f2b430', cyan = '#24c8f0';
const steel = '#c8d7e2', timber = '#b9824a', rubber = '#192332';

/** Bind a footprint so helpers can place parts in [u, v, y]. */
const frame = (W, D) => (u, v, y) => [u - W / 2, y, v - D / 2];

/** Straight box strut between two build-space points. */
function strut(k, a, b, w, d, color, o = {}) {
  const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const geo = new THREE.BoxGeometry(w, dir.length(), d);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  k.add(geo, { ...o, color, at: a.map((n, i) => (n + b[i]) / 2) });
}
/** Cylinder between two build-space points. */
function rod(k, a, b, r, color, o = {}) {
  const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const geo = new THREE.CylinderGeometry(r, r, dir.length(), o.seg ?? 10, 1, false);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  k.add(geo, { ...o, color, at: a.map((n, i) => (n + b[i]) / 2) });
}
/** Extrude a side profile [[v, y], ...] across u ∈ [u0, u1] (one planar slab, hard breaks). */
function profileSlab(k, P, profile, u0, u1, o) {
  const s = new THREE.Shape(profile.map(([v, y]) => new THREE.Vector2(v, y)));
  const geo = extrude(s, u1 - u0).rotateY(-Math.PI / 2);   // shape x → +z (v), extrusion → x (u)
  const [x, , z] = P((u0 + u1) / 2, 0, 0);
  k.add(geo.translate(x, 0, z), o);
}
/** Extrude a section profile [[u, y], ...] along v ∈ [v0, v1]. */
function sectionSlab(k, P, profile, v0, v1, o) {
  const s = new THREE.Shape(profile.map(([u, y]) => new THREE.Vector2(u, y)));
  const geo = extrude(s, v1 - v0);
  const [x, , z] = P(0, (v0 + v1) / 2, 0);
  k.add(geo.translate(x, 0, z), o);
}
const done = (name, k) => { const g = new THREE.Group(); g.name = name; g.add(k.mesh()); return g; };

// ---------------------------------------------------------------------------------------------
// 1. Keel blocks & hull cradle ribs — 4 × 12 m
// ---------------------------------------------------------------------------------------------
const KB = { W: 2 * CELL, D: 6 * CELL, blockH: .55, u0: .55, u1: 2.55, cradle0: 3.2, crest: 3.78, cradleH: 1.45, copeR: .055 };
KB.blocks = [[.5, 2.3], [3.6, 5.4], [6.6, 8.4], [9.7, 11.5]];
// Concave cradle face: rises from the floor at u = 3.2 to the crest at u = 3.78, flat cap to the back edge.
const cradleY = u => u <= KB.cradle0 ? 0 : u >= KB.crest ? KB.cradleH : KB.cradleH * ((u - KB.cradle0) / (KB.crest - KB.cradle0)) ** 2;

function keelHeight(u, v) {
  if (u < 0 || u > KB.W || v < 0 || v > KB.D) return 0;
  if (u > KB.cradle0 && v >= .05 && v <= KB.D - .05) return cradleY(u);
  if (u >= KB.u0 && u <= KB.u1) for (const [a, b] of KB.blocks) if (v >= a && v <= b) return KB.blockH;
  return 0;
}

function keelBuild() {
  const { W, D } = KB, P = frame(W, D), k = new Kit();
  const um = (KB.u0 + KB.u1) / 2, uw = KB.u1 - KB.u0;
  // Rhythm line of chamfered concrete blocks with timber caps, steel shoe plates and a cyan register stripe.
  for (const [a, b] of KB.blocks) {
    const vm = (a + b) / 2, len = b - a;
    k.add(chamferBox(uw + .14, .06, len + .14, .08), { color: shadow, at: P(um, vm, .03) });
    k.add(chamferBox(uw, .37, len, .12), { color: cream, trim: 'panel', scale: .5, at: P(um, vm, .06 + .185) });
    k.box(uw + .01, .05, len + .01, ...P(um, vm, .34), { color: cyan, glow: 1.5 });
    // Timber cap: three planks with ink seams, top flush at blockH.
    k.box(uw - .04, .02, len - .04, ...P(um, vm, .375), { color: navy });
    for (let i = 0; i < 3; i++) {
      const pu = KB.u0 + .04 + (uw - .08) * (i + .5) / 3;
      k.box((uw - .08) / 3, .16, len - .06, ...P(pu, vm, KB.blockH - .08), { color: timber, trim: 'ribs', scale: .5, ink: nextInkId() });
    }
    // Hazard nose plates on the approach faces (skaters pop off these edges).
    for (const e of [a, b]) k.box(uw - .1, .08, .02, ...P(um, e + (e === a ? -.005 : .005), .2), { color: amber, trim: 'hazard' });
  }
  // Floor track the blocks sit on.
  for (const u of [KB.u0 + .25, KB.u1 - .25]) k.box(.14, .03, D - .4, ...P(u, D / 2, .015), { color: steel });

  // Cradle: continuous curved steel skin extruded along v, ribs proud of the skin every ~1.65 m.
  const curve = [];
  for (let i = 0; i <= 8; i++) { const u = KB.cradle0 + (KB.crest - KB.cradle0) * i / 8; curve.push([u, cradleY(u)]); }
  const skin = [...curve, [KB.W - .02, KB.cradleH], [KB.W - .02, 0]];
  sectionSlab(k, P, skin, .05, D - .05, { color: slate, trim: 'rivets', scale: .5 });
  // Back face fascia and kick plate.
  k.box(.03, .9, D - .2, ...P(KB.W - .01, D / 2, .6), { color: navy, trim: 'louver', scale: .5 });
  k.box(.03, .12, D - .1, ...P(KB.W - .01, D / 2, .06), { color: amber, trim: 'hazard' });
  const ribs = 8;
  for (let i = 0; i < ribs; i++) {
    const v = .35 + (D - .7) * i / (ribs - 1);
    const rib = [];
    for (let j = 0; j <= 8; j++) { const u = KB.cradle0 - .03 + (KB.crest - KB.cradle0 + .03) * j / 8; rib.push([u, Math.min(cradleY(u + .03) + .03, KB.cradleH - .07)]); }
    rib.push([KB.crest + .14, KB.cradleH - .06], [KB.crest + .14, 0]);
    sectionSlab(k, P, rib, v - .06, v + .06, { color: navy });
    // Cyan status lamp on every other rib foot.
    if (i % 2 === 0) k.box(.06, .06, .14, ...P(KB.cradle0 + .1, v, .08), { color: cyan, glow: 2 });
  }
  // Coping stringer + continuous steel pipe along the crest (pipe top = grind height).
  k.cyl(KB.copeR, KB.copeR, D - .1, ...P(KB.crest, D / 2, KB.cradleH + .02 - KB.copeR), { color: steel, seg: 10, rot: [Math.PI / 2, 0, 0] });
  // End caps of the pipe.
  for (const v of [.05, D - .05]) k.box(.16, .16, .03, ...P(KB.crest + .02, v, KB.cradleH - .06), { color: coral });
  return done('Drydock Keel Blocks', k);
}

// ---------------------------------------------------------------------------------------------
// 2. Bollard line & mooring tension cable — 2 × 10 m
// ---------------------------------------------------------------------------------------------
const BL = { W: CELL, D: 5 * CELL, u: 1, posts: [.8, 5, 9.2], end: .72, mid: 1.15, cableR: .045, ends: [.3, 9.7] };
// Taut arched catenary approximation through 0.72 → 1.15 → 0.72 at the three bollards.
const cableY = v => BL.end + (BL.mid - BL.end) * (1 - ((v - 5) / 4.2) ** 2);
const bollardTop = v => cableY(v) - 2 * BL.cableR;            // the cable rests in the head saddle

function bollardHeight(u, v) {
  const du = Math.abs(u - BL.u);
  for (const pv of BL.posts) {
    const dv = Math.abs(v - pv);
    if (du <= .2 && dv <= .2 && du + dv <= .32) return bollardTop(pv);
    if (du <= .23 && dv <= .23) return .21;
  }
  for (const ev of BL.ends) if (du <= .1 && Math.abs(v - ev) <= .1) return bollardTop(ev);
  if (du <= .44 && BL.posts.some(pv => Math.abs(v - pv) <= .44)) return .05;   // deck plates
  return 0;
}

const bollardGrind = (() => {
  const pts = [];
  for (let i = 0; i <= 12; i++) { const v = BL.ends[0] + (BL.ends[1] - BL.ends[0]) * i / 12; pts.push([BL.u, +v.toFixed(3), +cableY(v).toFixed(3)]); }
  return [{ kind: 'rail', pts }];
})();

function bollardBuild() {
  const { W, D } = BL, P = frame(W, D), k = new Kit();
  for (const pv of BL.posts) {
    const top = bollardTop(pv);
    // Steel deck plate with bolt heads and hazard border.
    k.add(chamferBox(.88, .05, .88, .1), { color: shadow, trim: 'tread', scale: .5, at: P(BL.u, pv, .025) });
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.cyl(.04, .04, .04, ...P(BL.u + a * .34, pv + b * .34, .07), { color: steel, seg: 6 });
    k.box(.9, .012, .05, ...P(BL.u, pv - .43, .056), { color: amber, trim: 'hazard' });
    k.box(.9, .012, .05, ...P(BL.u, pv + .43, .056), { color: amber, trim: 'hazard' });
    // Chamfered mushroom bollard: navy base, yellow barrel, ink band, flared head with saddle.
    k.add(chamferBox(.46, .16, .46, .12), { color: navy, at: P(BL.u, pv, .13) });
    k.add(chamferBox(.32, top - .38, .32, .09), { color: amber, at: P(BL.u, pv, .21 + (top - .38) / 2) });
    k.add(chamferBox(.33, .07, .33, .09), { color: navy, at: P(BL.u, pv, .3) });
    k.add(chamferBox(.4, .12, .4, .1), { color: navy, at: P(BL.u, pv, top - .11) });
    k.add(chamferBox(.4, .05, .4, .1), { color: amber, at: P(BL.u, pv, top - .025) });
    // Glowing tension clamp hugging the cable on top of the head.
    const slope = Math.atan(-(BL.mid - BL.end) * 2 * (pv - 5) / 4.2 ** 2);
    k.add(new THREE.CylinderGeometry(.065, .065, .2, 10), { color: cyan, glow: 2, at: P(BL.u, pv, cableY(pv) - BL.cableR), rot: [Math.PI / 2 - slope, 0, 0] });
  }
  // End tie-down eyes (cable terminations).
  for (const ev of BL.ends) {
    const top = bollardTop(ev);
    k.add(chamferBox(.4, .04, .4, .08), { color: shadow, at: P(BL.u, ev, .02) });
    k.add(chamferBox(.18, top, .18, .05), { color: navy, at: P(BL.u, ev, top / 2) });
    k.cyl(.06, .06, .14, ...P(BL.u, ev, cableY(ev) - BL.cableR), { color: coral, seg: 8, rot: [Math.PI / 2, 0, 0] });
  }
  // Taut cable (tube centre sits one radius below the grind line).
  const pts = bollardGrind[0].pts.map(([u, v, y]) => P(u, v, y - BL.cableR));
  k.add(sweep(pts, BL.cableR, 8), { color: steel });
  // Mid-span glowing tension sleeves between bollards.
  for (const v of [2.9, 7.1]) {
    const slope = Math.atan(-(BL.mid - BL.end) * 2 * (v - 5) / 4.2 ** 2);
    k.add(new THREE.CylinderGeometry(.062, .062, .26, 10), { color: cyan, glow: 1.5, at: P(BL.u, v, cableY(v) - BL.cableR), rot: [Math.PI / 2 - slope, 0, 0] });
  }
  return done('Mooring Bollard Line', k);
}

// ---------------------------------------------------------------------------------------------
// 3. Plasma capacitor bank — 4 × 8 m
// ---------------------------------------------------------------------------------------------
const CB = { W: 2 * CELL, D: 4 * CELL, padH: .95, railY: 1.15, rails: [.25, 3.75], railR: .05, edge: .05 };
const capHeight = (u, v) => (u >= CB.edge && u <= CB.W - CB.edge && v >= CB.edge && v <= CB.D - CB.edge ? CB.padH : 0);
const capGrind = CB.rails.map(u => ({ kind: 'rail', pts: [[u, .15, CB.railY], [u, CB.D - .15, CB.railY]] }));

// Finned ceramic cell profile (r, y) about +Y, from 0 to .66.
const cellProfile = (() => {
  const p = [[.22, 0], [.22, .1]];
  for (let i = 0; i < 3; i++) { const y = .16 + i * .15; p.push([.2, y], [.27, y + .02], [.27, y + .06], [.2, y + .08]); }
  p.push([.2, .66]);
  return p;
})();

function capBuild() {
  const { W, D } = CB, P = frame(W, D), k = new Kit(), e = CB.edge;
  // Pad: slate plinth, navy body with recessed bays, cream deck slab (top = padH).
  k.add(chamferBox(W - 2 * e, .12, D - 2 * e, .12), { color: shadow, at: P(W / 2, D / 2, .06) });
  k.box(W - 2 * e - .5, .7, D - 2 * e, ...P(W / 2, D / 2, .12 + .35), { color: navy, trim: 'louver', scale: .5 });
  k.add(chamferBox(W - 2 * e, .13, D - 2 * e, .1), { color: cream, trim: 'grate', scale: .5, at: P(W / 2, D / 2, CB.padH - .065) });
  // Hazard curb strips on the deck nose at each end.
  for (const v of [e + .1, D - e - .1]) k.box(W - 2 * e - .1, .02, .16, ...P(W / 2, v, CB.padH + .01), { color: amber, trim: 'hazard' });   // top 2 cm proud (no z-fight at range)
  // Flush plasma busbar glow lines along the deck centre.
  for (const u of [W / 2 - .35, W / 2 + .35]) k.box(.06, .02, D - .6, ...P(u, D / 2, CB.padH + .01), { color: cyan, glow: 2 });
  // Six finned capacitor cells (three per long side) in the bays, framed by slate pillars.
  const cellV = [1.4, 4, 6.6];
  for (const side of [0, 1]) {
    const uc = side ? W - .36 : .36, face = side ? W - e : e;
    for (const [i, v] of cellV.entries()) {
      k.add(lathe(cellProfile, 8), { color: i === 1 ? slate : white, at: P(uc, v, .12) });
      for (const dv of [-.36, .36]) k.box(.02, .5, .04, ...P(side ? W - .31 : .31, v + dv, .45), { color: cyan, glow: 1.5 });
    }
    // Bay pillars between and around the cells.
    for (const v of [e + .15, 2.7, 5.3, D - e - .15]) k.add(chamferBox(.5, .7, .3, .06), { color: slate, at: P(side ? W - e - .25 : e + .25, v, .47) });
    // Steel busbar rail on stanchions along the deck edge (rail top = railY).
    const ru = CB.rails[side];
    k.box(.07, .07, D - .2, ...P(ru, D / 2, CB.railY - CB.railR - .02), { color: shadow });
    k.cyl(CB.railR, CB.railR, D - .2, ...P(ru, D / 2, CB.railY - CB.railR), { color: steel, seg: 10, rot: [Math.PI / 2, 0, 0] });
    for (let j = 0; j < 5; j++) {
      const v = .4 + (D - .8) * j / 4;
      k.box(.08, CB.railY - CB.padH - .05, .08, ...P(ru, v, (CB.padH + CB.railY - .05) / 2), { color: navy });
      k.box(.12, .04, .12, ...P(ru, v, CB.padH + .02), { color: cyan, glow: 1.5 });
    }
    // Face hazard kick stripe.
    k.box(.012, .1, D - .3, ...P(face, D / 2, .17), { color: amber, trim: 'hazard' });
  }
  // End cap panels with a coral junction box.
  for (const v of [e, D - e]) {
    k.box(W - .6, .7, .02, ...P(W / 2, v, .47), { color: slate, trim: 'panel', scale: .5 });
    k.add(chamferBox(.6, .34, .14, .04), { color: coral, at: P(W / 2, v + (v < 1 ? .03 : -.03), .5) });
  }
  return done('Plasma Capacitor Bank', k);
}

// ---------------------------------------------------------------------------------------------
// 4. Hydraulic gangway / boarding bridge — 4 × 10 m
// ---------------------------------------------------------------------------------------------
const GW = { W: 2 * CELL, D: 5 * CELL, rampEnd: 7.6, deckH: 2, slab: .22, u0: .1, u1: 3.9, rails: [.2, 3.8], railRise: .72, railR: .04 };
const gwDeck = v => (v <= 0 ? 0 : v >= GW.rampEnd ? GW.deckH : GW.deckH * v / GW.rampEnd);
const gwHeight = (u, v) => (u >= GW.u0 && u <= GW.u1 && v >= 0 && v <= GW.D ? gwDeck(v) : 0);
const gwGrind = GW.rails.map(u => ({
  kind: 'rail',
  pts: [[u, .3, gwDeck(.3) + GW.railRise], [u, GW.rampEnd, GW.deckH + GW.railRise], [u, GW.D - .15, GW.deckH + GW.railRise]],
}));

function gangwayBuild() {
  const { W, D } = GW, P = frame(W, D), k = new Kit();
  const slope = GW.deckH / GW.rampEnd, ang = Math.atan(slope), toe = GW.slab / slope;
  // Deck slab: ramp + landing, constant thickness, extruded across the width.
  const prof = [[0, 0], [GW.rampEnd, GW.deckH], [D, GW.deckH], [D, GW.deckH - GW.slab], [GW.rampEnd, GW.deckH - GW.slab], [toe, 0]];
  profileSlab(k, P, prof, GW.u0, GW.u1, { color: slate });
  // Ribbed steel tread plates on top (flush skins).
  const rampLen = Math.hypot(GW.rampEnd, GW.deckH);
  // (2 cm plates: the old 12 mm skins z-fought the slab top at range)
  k.add(new THREE.BoxGeometry(GW.u1 - GW.u0 - .3, .02, rampLen - .1), {
    color: steel, trim: 'tread', scale: .5, rot: [-ang, 0, 0], at: P(W / 2, GW.rampEnd / 2, GW.deckH / 2 + .01 / Math.cos(ang)),
  });
  k.box(GW.u1 - GW.u0 - .3, .02, D - GW.rampEnd - .1, ...P(W / 2, (GW.rampEnd + D) / 2, GW.deckH + .01), { color: steel, trim: 'tread', scale: .5 });
  // Amber edge stripes along the deck sides and a hazard toe plate / landing lip.
  for (const u of [GW.u0 + .09, GW.u1 - .09]) {
    k.add(new THREE.BoxGeometry(.1, .022, rampLen), { color: amber, rot: [-ang, 0, 0], at: P(u, GW.rampEnd / 2, GW.deckH / 2 + .011 / Math.cos(ang)) });
    k.box(.1, .022, D - GW.rampEnd, ...P(u, (GW.rampEnd + D) / 2, GW.deckH + .011), { color: amber });
  }
  k.box(GW.u1 - GW.u0, .015, .3, ...P(W / 2, .18, .01 + .18 * slope), { color: amber, trim: 'hazard', rot: [-ang, 0, 0] });
  k.box(GW.u1 - GW.u0 - .2, .05, .04, ...P(W / 2, GW.rampEnd, GW.deckH - .04), { color: cyan, glow: 2 });
  k.box(GW.u1 - GW.u0, GW.slab - .04, .03, ...P(W / 2, D - .01, GW.deckH - GW.slab / 2), { color: coral });
  // Landing legs: four chamfered columns with a cross brace and footing pads.
  const legTop = GW.deckH - GW.slab;
  for (const u of [.75, W - .75]) {
    for (const v of [8.05, D - .35]) {
      k.add(chamferBox(.3, legTop, .3, .07), { color: navy, at: P(u, v, legTop / 2) });
      k.add(chamferBox(.5, .08, .5, .1), { color: shadow, at: P(u, v, .04) });
      k.box(.32, .06, .32, ...P(u, v, legTop - .3), { color: amber });
    }
    strut(k, P(u, 8.05, .2), P(u, D - .35, legTop - .1), .08, .08, shadow);
  }
  k.box(W - 1.5, .14, .14, ...P(W / 2, D - .35, legTop - .2), { color: shadow });
  // Twin hydraulic lift cylinders under the ramp: navy barrel, chrome rod, amber clevis blocks.
  for (const u of [1.1, W - 1.1]) {
    const base = P(u, 3.4, .14), top = P(u, 6.1, 1.42 - .02);
    const mid = base.map((n, i) => n + (top[i] - n) * .55);
    k.add(chamferBox(.4, .12, .5, .08), { color: shadow, at: P(u, 3.4, .06) });
    k.box(.22, .18, .22, ...base, { color: amber });
    rod(k, base, mid, .13, navy, { seg: 12 });
    rod(k, mid.map((n, i) => n + (top[i] - mid[i]) * -.04), top, .065, steel, { seg: 10 });
    k.add(new THREE.TorusGeometry(.13, .03, 6, 12).rotateX(Math.PI / 2), { color: cyan, glow: 2, at: mid,
      rot: [Math.atan2(top[2] - base[2], top[1] - base[1]), 0, 0] });
    k.box(.22, .14, .3, ...top, { color: amber });
  }
  // Safety handrails: coral posts, steel top tube (tube top = grind y), mid knee rail.
  for (const [i, u] of GW.rails.entries()) {
    const pts = gwGrind[i].pts;
    k.add(sweep(pts.map(([pu, v, y]) => P(pu, v, y - GW.railR)), GW.railR, 8), { color: steel });
    k.add(sweep(pts.map(([pu, v, y]) => P(pu, v, y - GW.railRise / 2 - .05)), .022, 6), { color: coral });
    for (const v of [.3, 2, 3.9, 5.8, GW.rampEnd, 8.8, D - .15]) {
      const y0 = gwDeck(v), y1 = y0 + GW.railRise - GW.railR;
      k.box(.06, y1 - y0, .06, ...P(u, v, (y0 + y1) / 2), { color: coral });
    }
    // Landing gate-end cap.
    k.cyl(GW.railR + .012, GW.railR + .012, .08, ...P(u, D - .19, GW.deckH + GW.railRise - GW.railR), { color: cyan, glow: 2, seg: 8, rot: [Math.PI / 2, 0, 0] });
  }
  return done('Hydraulic Gangway', k);
}

export const DRYDOCK_PROPS = {
  keelBlocks: {
    name: 'Drydock Keel Blocks', fw: 2, fd: 6, category: 'prop', static: true, color: '#7488ad',
    blurb: 'Manual-hop the timber-capped keel blocks, then lock into the 12 m steel coping on the hull cradle.',
    height: keelHeight, grind: [{ kind: 'coping', pts: [[KB.crest, .1, KB.cradleH + .02], [KB.crest, KB.D - .1, KB.cradleH + .02]] }], build: keelBuild,
  },
  bollardLine: {
    name: 'Mooring Bollard Line', fw: 1, fd: 5, category: 'prop', static: true, color: '#f2b430',
    blurb: 'Grind the arched mooring cable over three dockside bollards.',
    height: bollardHeight, grind: bollardGrind, build: bollardBuild,
  },
  capacitorBank: {
    name: 'Plasma Capacitor Bank', fw: 2, fd: 4, category: 'prop', static: true, color: '#24c8f0',
    blurb: 'Manual the grated transformer deck or grind either live busbar edge.',
    height: capHeight, grind: capGrind, build: capBuild,
  },
  gangway: {
    name: 'Hydraulic Gangway', fw: 2, fd: 5, category: 'prop', static: true, color: '#f06438',
    blurb: 'Roll up the ribbed boarding ramp to a 2 m landing, or grind the sloped-to-flat handrails.',
    height: gwHeight, grind: gwGrind, build: gangwayBuild,
  },
};
