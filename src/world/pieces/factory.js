// Industrial factory buildings — ground-up monumental skate-factory architecture.
// Every interactive building is a substantial multi-cell industrial hall (8–12 m footprint,
// 9–12.5 m tall) with bespoke machinery, dark gunmetal + safety-amber visual identity, and
// long built-in skateable rail/pipe/ledge grind lines so factory structures command the plaza.
import * as THREE from 'three';
import { CELL, LEDGE_Y, RAIL_Y, ITEMS } from '../../config.js';
import { neon, toon } from '../../render/toon.js';
import { Kit, packKit, kitMaterial, kitGlowMaterial, nextInkId, chamferBox, tiers, lathe, sweep, helix, iBeam, trapezoid, extrude, bladeRing } from './geometry.js';

const INK = '#1b2038', CHROME = '#aab8ca';
const GUN = '#2c384b', GUN_DEEP = '#1e2736', GUN_LIGHT = '#394860', HAZARD_AMBER = '#ffbf1f';
const CREAM = GUN;
const DG = { white: GUN, grey: GUN_LIGHT, navy: GUN_DEEP, coral: '#f06438', amber: HAZARD_AMBER, cyan: '#28d8ff', warm: '#ff9f2e' };
const signAtlases = new Map();

const PALETTES = {
  smelter: { accent: DG.coral, frame: DG.white, trim: DG.amber, glow: DG.warm },
  press: { accent: DG.amber, trim: DG.navy, glow: DG.warm },
  mill: { accent: '#28c8f0', trim: DG.white, glow: DG.cyan },
  ship: { accent: '#24c8f0', trim: DG.amber, glow: DG.cyan },
  foundry: { accent: '#e0483a', trim: DG.white, glow: DG.warm },
  drawer: { accent: '#2fbfa5', trim: DG.amber, glow: DG.cyan },
  lathe: { accent: '#6a72d8', trim: DG.white, glow: '#9aa4ff' },
  winder: { accent: '#8fbf4a', trim: '#28c8f0', glow: '#b4ff5c' },
  assembler: { accent: '#3a6ad8', trim: DG.amber, glow: DG.cyan },
  stash: { accent: '#2fbfa5', trim: DG.amber, glow: '#3affd0' },
  booster: { accent: '#28c8f0', trim: DG.amber, glow: DG.cyan },
};

function canvas2d(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}
function canvasTex(c, wrap = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const texCache = new Map();
const cachedTex = (key, fn) => { if (!texCache.has(key)) texCache.set(key, fn()); return texCache.get(key); };
const luma = hex => { const c = new THREE.Color(hex); return .299 * c.r + .587 * c.g + .114 * c.b; };

function plateTexture(text, color, accent) {
  return cachedTex(`plate:${text}:${color}:${accent}`, () => {
    const { c, g } = canvas2d(256, 64);
    const bg = accent ? color : '#182130', fg = accent ? (luma(color) > .55 ? INK : '#ffffff') : '#eef5ff';
    g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
    g.fillStyle = INK; g.fillRect(0, 0, 256, 5); g.fillRect(0, 59, 256, 5);
    if (accent) {
      g.fillStyle = fg === INK ? 'rgba(255,255,255,.55)' : 'rgba(27,32,56,.35)';
      for (let k = 0; k < 3; k++) { const x = 222 + k * 10; g.beginPath(); g.moveTo(x, 59); g.lineTo(x + 6, 59); g.lineTo(x + 14, 5); g.lineTo(x + 8, 5); g.fill(); }
    } else {
      g.fillStyle = color; g.fillRect(0, 5, 18, 54);
      g.fillStyle = INK; g.fillRect(18, 5, 3, 54);
    }
    g.font = 'italic 900 34px "Arial Narrow", Impact, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = fg; g.fillText(text, accent ? 120 : 136, 34, accent ? 200 : 214);
    return canvasTex(c);
  });
}

function chevronTexture(colors, count = 3) {
  return cachedTex(`chev:${colors.join(',')}:${count}`, () => {
    const { c, g } = canvas2d(256, 64);
    const step = 256 / count; g.lineJoin = 'miter';
    for (let k = 0; k < count; k++) {
      const x = step * k + step * .22;
      g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 22, 8); g.lineTo(x + 50, 32); g.lineTo(x + 22, 56); g.lineTo(x, 56); g.lineTo(x + 28, 32); g.closePath();
      g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
      g.fillStyle = colors[k % colors.length]; g.fill();
    }
    return canvasTex(c);
  });
}
const glowMats = new Map();
function glowDecal(colors, count, intensity = 1.35) {
  const key = `${colors.join(',')}:${count}:${intensity}`;
  if (!glowMats.has(key)) {
    const m = new THREE.MeshBasicMaterial({ map: chevronTexture(colors, count), transparent: true, depthWrite: false, toneMapped: false });
    m.color.setScalar(intensity); glowMats.set(key, m);
  }
  return glowMats.get(key);
}

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const path = (pts, kind = 'rail') => ({ pts, kind });
const slab = (u0, v0, u1, v1, h, kind = 'metal') => ({ rect: [u0, v0, u1, v1], profile: [[v0, h], [v1, h]], kind });
const bank = (u0, v0, u1, v1, profile, kind = 'metal') => ({ rect: [u0, v0, u1, v1], profile, kind });
function top(surface, v) {
  const p = surface.profile;
  for (let k = 1; k < p.length; k++) if (v <= p[k][0]) {
    const t = clamp((v - p[k - 1][0]) / (p[k][0] - p[k - 1][0]), 0, 1);
    return p[k - 1][1] + t * (p[k][1] - p[k - 1][1]);
  }
  return p.at(-1)[1];
}
function terrainHeight(surfaces, u, v) {
  let h = 0;
  for (const s of surfaces) if (u >= s.rect[0] && v >= s.rect[1] && u <= s.rect[2] && v <= s.rect[3]) h = Math.max(h, top(s, v));
  return h;
}
const hallZone = (fw, fd, y1 = 4.6) => ({ u0: -0.25, u1: fw * CELL + 0.25, v0: -0.25, v1: fd * CELL + 0.25, y0: -1, y1 });
function machine(name, id, fw, fd, color, terrain, grind, zone, decorate, extra = {}) {
  return {
    name, machine: id, fw, fd, color, category: 'factory', terrain, grind, zone,
    height: (u, v) => terrainHeight(terrain, u, v),
    build() { return buildMachine(this, decorate); },
    ...extra,
  };
}

// ---------------------------------------------------------------------------------------------
// Kit pipeline: single batched cel body + single glow mesh + atlased signage + moving pivots.
// ---------------------------------------------------------------------------------------------
const COPPER = '#e3904a', GLASS = '#bfe6f5';
const kindCache = new Map();
function kinds(id, fallback) {
  if (kindCache.has(id)) return kindCache.get(id);
  const p = PALETTES[id] ?? { accent: fallback, trim: CHROME };
  const k = {
    metal: { color: CREAM }, corrugated: { color: DG.grey, trim: 'panel', scale: 1 },
    rust: { color: GUN_DEEP }, accent: { color: p.accent }, trim: { color: HAZARD_AMBER },
    chrome: { color: CHROME }, ink: { color: INK }, hazard: { color: HAZARD_AMBER, trim: 'hazard', scale: .5 },
    louver: { color: GUN_LIGHT, trim: 'louver', scale: .5 }, grille: { color: CREAM, trim: 'grille', scale: .5 },
    tread: { color: DG.grey, trim: 'tread', scale: .5 }, brick: { color: GUN_LIGHT, trim: 'brick', scale: .5 },
    ribs: { color: CREAM, trim: 'ribs', scale: .5 }, rivets: { color: HAZARD_AMBER, trim: 'rivets', scale: .5 },
    copper: { color: COPPER }, glass: { color: GLASS, trim: 'glass', scale: .5 },
    glowc: { color: p.glow ?? p.accent, glow: 1.5 }, hub: { color: p.accent, glow: 1 },
  };
  kindCache.set(id, k); return k;
}
const kindOf = (c, kind) => (typeof kind === 'string' ? c.kinds[kind] : kind) ?? c.kinds.metal;
const L = (c, u, y, v) => [u - c.w / 2, y, v - c.d / 2];
const AXIS_ROT = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };

function part(c, geo, u, y, v, kind = 'metal', o = {}) {
  const kit = o.kit ?? c.kit;
  return kit.add(geo, { ...kindOf(c, kind), ...o.k, ink: o.ink, at: o.local ? [u, y, v] : L(c, u, y, v), rot: o.rot });
}
function box(c, w, h, d, u, y, v, kind = 'metal', o = {}) { return part(c, new THREE.BoxGeometry(w, h, d), u, y, v, kind, o); }
function cbox(c, w, h, d, u, y, v, kind = 'metal', ch = .12, o = {}) { return part(c, chamferBox(w, h, d, ch), u, y, v, kind, o); }
function tube(c, r, length, u, y, v, axis = 'y', kind = 'chrome', o = {}) {
  return part(c, new THREE.CylinderGeometry(r, r, length, o.seg ?? 14), u, y, v, kind, { ...o, rot: AXIS_ROT[axis] });
}
function ring(c, r, t, u, y, v, axis = 'y', kind = 'ink', o = {}) {
  const rot = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] }[axis];
  return part(c, new THREE.TorusGeometry(r, t, 6, 28), u, y, v, kind, { ...o, rot });
}
function glow(c, name, u, y, v, w, h, d = .04, color = c.color) {
  c.glowKit.add(new THREE.BoxGeometry(w, h, d), { color, glow: 1, at: L(c, u, y, v) });
}
function glowGeo(c, geo, u, y, v, color = c.color, rot) { c.glowKit.add(geo, { color, glow: 1, at: L(c, u, y, v), rot }); }
function mover(c, name, motion, u, y, v, parent = c.root) {
  const g = new THREE.Group(); g.position.set(...(parent === c.root ? L(c, u, y, v) : [u, y, v])); parent.add(g);
  if (motion.kind === 'stroke') motion.base = g.position[motion.axis];
  g.name = name; g.userData.machineMotion = motion;
  const m = { g, kit: new Kit() }; c.movers.push(m); return m;
}
function rotor(c, name, u, y, v, radius, axis = 'z', kind = 'chrome', spokeKind = 'chrome', blades = 0) {
  const m = mover(c, name, { kind: 'rotate', axis, speed: 5.2, idle: 0 }, u, y, v);
  const rot = AXIS_ROT[axis];
  m.kit.add(new THREE.CylinderGeometry(radius, radius, .24, 28), { ...kindOf(c, kind), rot });
  m.kit.add(new THREE.TorusGeometry(radius * .97, .07, 6, 28), { ...c.kinds.ink, rot: { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] }[axis] });
  if (blades) {
    const g = bladeRing(blades, radius * .25, radius * .92, radius * .38, .07, .5);
    g.translate(0, -.16, 0); m.kit.add(g, { ...kindOf(c, spokeKind), rot });
  } else {
    for (let k = 0; k < 6; k++) {
      const s = new THREE.BoxGeometry(radius * 1.65, .3, .12); s.rotateY(k * Math.PI / 3);
      m.kit.add(s, { ...kindOf(c, k % 2 ? spokeKind : 'trim'), rot });
    }
  }
  m.kit.add(new THREE.SphereGeometry(.2, 12, 8), { ...c.kinds.hub, at: [0, 0, 0] });
  return m;
}
function hazard(c, u, y, v, w, h = .16, d = .05) { return box(c, w, h, d, u, y, v, 'hazard'); }
function sign(c, text, u, y, v, w, accent = false, rotY = 0) {
  const texture = plateTexture(text, c.color, accent);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, w / 4, .04), new THREE.MeshBasicMaterial({ map: texture }));
  m.position.set(...L(c, u, y, v)); m.rotation.y = rotY; c.root.add(m);
  m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = true; return m;
}
const flat = m => { m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = false; };

/** Structural riveted steel column with amber collar bands. */
function col(c, u, v, y0, y1, w = .52, d = w, kind = 'rust') {
  const id = nextInkId();
  cbox(c, w, y1 - y0, d, u, (y0 + y1) / 2, v, kind, .07, { ink: id });
  for (let y = y0 + .7; y < y1 - .4; y += 1.4) box(c, w + .08, .12, d + .08, u, y, v, 'trim', { ink: id });
}

/** Open-web Warren truss spanning u0..u1 at depth v, centre height y. */
function truss(c, u0, u1, v, y, h, kind = 'trim') {
  const id = nextInkId(), n = Math.max(3, Math.round((u1 - u0) / h)), seg = (u1 - u0) / n, len = Math.hypot(seg, h), ang = Math.atan2(h, seg);
  box(c, u1 - u0, .16, .22, (u0 + u1) / 2, y + h / 2, v, kind, { ink: id });
  box(c, u1 - u0, .16, .22, (u0 + u1) / 2, y - h / 2, v, kind, { ink: id });
  for (let i = 0; i < n; i++) box(c, len, .09, .12, u0 + seg * (i + .5), y, v, 'rust', { ink: id, rot: [0, 0, (i % 2 ? -1 : 1) * ang] });
}

/** Industrial control booth with glowing cyan observation windows on front and back. */
function booth(c, u, y, v, w = 2.0, h = 1.5, d = 1.6) {
  cbox(c, w, h, d, u, y + h / 2, v, 'metal', .12);
  box(c, w + .14, .16, d + .14, u, y + h + .08, v, 'accent');
  for (const s of [-1, 1]) {
    box(c, w * .82, h * .5, .06, u, y + h * .58, v + s * (d / 2 + .01), 'ink');
    glow(c, 'booth', u, y + h * .58, v + s * (d / 2 + .05), w * .72, h * .38, .03, DG.cyan);
  }
}

/** Illuminated beacon tower mast. */
function beacon(c, u, y, v, h, color = DG.warm) {
  tube(c, .09, h, u, y + h / 2, v, 'y', 'ink');
  cbox(c, .48, .18, .48, u, y + h, v, 'rust', .05);
  glowGeo(c, new THREE.SphereGeometry(.28, 12, 8), u, y + h + .28, v, color);
  tube(c, .06, .45, u, y + h + .68, v, 'y', 'chrome');
}

/** Tapered industrial refractory smokestack with amber collars and glowing rim. */
function smokestack(c, u, y0, v, rBase, h, glowCol) {
  part(c, tiers([[rBase, h * .35], [rBase * .84, h * .4], [rBase * .72, h * .25]], 16), u, y0, v, 'brick');
  tube(c, rBase * 1.08, .14, u, y0 + h * .35, v, 'y', 'trim');
  tube(c, rBase * .92, .14, u, y0 + h * .75, v, 'y', 'trim');
  tube(c, rBase * .8, .18, u, y0 + h - .08, v, 'y', 'accent');
  if (glowCol) {
    glowGeo(c, new THREE.TorusGeometry(rBase * .72, .07, 6, 20), u, y0 + h + .04, v, glowCol, [Math.PI / 2, 0, 0]);
    glowGeo(c, new THREE.CylinderGeometry(rBase * .62, rBase * .62, .06, 16), u, y0 + h - .02, v, glowCol);
  }
}

/** Visual steel rail tube + vertical stanchions matching a grindable path along v0..v1. */
function visualRailV(c, u, v0, v1, y, yFloor = 0, kind = 'chrome') {
  const len = v1 - v0;
  tube(c, .065, len, u, y, (v0 + v1) / 2, 'z', kind);
  const n = Math.max(2, Math.round(len / 2.2));
  for (let i = 0; i <= n; i++) {
    const v = v0 + len * i / n;
    tube(c, .05, y - yFloor, u, (y + yFloor) / 2, v, 'y', 'trim');
    box(c, .2, .06, .2, u, yFloor + .03, v, 'ink');
  }
}

/** Twin overhead industrial pipes along v0..v1 with flanged collars. */
function pipeRunV(c, u, v0, v1, y, r = .14) {
  const id = nextInkId(), len = v1 - v0;
  tube(c, r, len, u, y, (v0 + v1) / 2, 'z', 'chrome', { ink: id });
  tube(c, r * .85, len, u, y - r * 2.4, (v0 + v1) / 2, 'z', 'trim', { ink: id });
  const n = Math.max(2, Math.round(len / 2.4));
  for (let i = 0; i <= n; i++) {
    const v = v0 + len * i / n;
    tube(c, r * 1.35, .1, u, y, v, 'z', 'ink');
  }
}

// ---------------------------------------------------------------------------------------------
// FACTORY SIGNATURE — every hall shares one unmistakable spine: a big glowing center tunnel rail
// riding over an animated chevron conveyor belt. Rail + belt follow the tunnel floor profile
// (including entry/exit banks); the belt scrolls in world.js (`machineMotion.kind === 'conveyor'`).
// ---------------------------------------------------------------------------------------------
const BELT_TILE = 1.0; // metres of belt per texture repeat (two chevrons per tile)
const SIG_ABOVE = RAIL_Y; // center rail grind height above the tunnel floor (matches placed rails)
const sigColor = hex => { const k = new THREE.Color(hex), hsl = {}; k.getHSL(hsl); return '#' + k.setHSL(hsl.h, Math.min(1, hsl.s * 1.08 + .04), Math.max(hsl.l, .58)).getHexString(); };

/** Piecewise-linear floor profile [[v, h]] along a lane at `u`, from the hall's own terrain. */
function profileAlong(terrain, u, v0, v1) {
  const vs = [v0, v1];
  for (const s of terrain) if (u >= s.rect[0] && u <= s.rect[2]) for (const v of [s.rect[1], s.rect[3], ...s.profile.map(q => q[0])]) if (v > v0 + .01 && v < v1 - .01) vs.push(v);
  const pts = [...new Set(vs.map(v => +v.toFixed(4)))].sort((a, b) => a - b).map(v => [v, terrainHeight(terrain, u, v)]);
  return pts.filter((q, k) => {
    if (k === 0 || k === pts.length - 1) return true;
    const a = pts[k - 1], b = pts[k + 1];
    return Math.abs(a[1] + (b[1] - a[1]) * (q[0] - a[0]) / (b[0] - a[0]) - q[1]) > 1e-4;
  });
}
/** Grind path for the signature center rail: follows the tunnel floor SIG_ABOVE metres up. */
const centerRail = (terrain, u, d, inset = .2) => path(profileAlong(terrain, u, inset, d - inset).map(([v, h]) => [u, v, h + SIG_ABOVE]), 'rail');

function beltTexture(a, b) {
  return cachedTex(`belt:${a}:${b}`, () => {
    const { c, g } = canvas2d(128, 256);
    g.fillStyle = '#10141c'; g.fillRect(0, 0, 128, 256);
    // Rubber belt slats.
    for (let y = 0; y < 256; y += 32) { g.fillStyle = '#080b11'; g.fillRect(0, y, 128, 3); g.fillStyle = '#1b2230'; g.fillRect(0, y + 3, 128, 1); }
    // Gunmetal belt lips with amber hazard dashes.
    for (const x of [0, 116]) { g.fillStyle = '#273142'; g.fillRect(x, 0, 12, 256); }
    g.fillStyle = HAZARD_AMBER;
    for (let y = 0; y < 256; y += 32) { g.fillRect(3, y + 8, 6, 14); g.fillRect(119, y + 8, 6, 14); }
    // Two crisp luminous chevrons per tile, apex toward +travel (canvas top).
    g.lineJoin = 'miter';
    for (let k = 0; k < 2; k++) {
      const yc = 64 + k * 128;
      g.beginPath(); g.moveTo(64, yc - 40); g.lineTo(108, yc + 6); g.lineTo(108, yc + 32); g.lineTo(64, yc - 14); g.lineTo(20, yc + 32); g.lineTo(20, yc + 6); g.closePath();
      g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
      g.fillStyle = k ? b : a; g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.5)';
      g.beginPath(); g.moveTo(26, yc + 10); g.lineTo(64, yc - 30); g.lineTo(102, yc + 10); g.stroke();
    }
    const t = canvasTex(c, true); t.anisotropy = 8; return t;
  });
}

const _sq = new THREE.Quaternion(), _sv = new THREE.Vector3(), _sd = new THREE.Vector3(), _ss = new THREE.Vector3(1, 1, 1);
const Y_UP = new THREE.Vector3(0, 1, 0), Z_FWD = new THREE.Vector3(0, 0, 1);
/** Transform that centres `geo` between local points a,b with its `axis` along b-a. */
function spanMatrix(c, a, b, axis, drop = 0) {
  const pa = L(c, a[0], a[2] - drop, a[1]), pb = L(c, b[0], b[2] - drop, b[1]);
  _sd.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]); const len = _sd.length(); _sd.normalize();
  _sq.setFromUnitVectors(axis, _sd); _sv.set((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2);
  return { m: new THREE.Matrix4().compose(_sv, _sq, _ss), len };
}
const pathLength = pts => pts.reduce((s, q, k) => s + (k ? Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1], q[2] - pts[k - 1][2]) : 0), 0);
function pointAt(pts, s) {
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (s <= l || k === pts.length - 1) { const t = clamp(s / l, 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    s -= l;
  }
  return pts.at(-1);
}

/**
 * Signature center rail visual over grind path `pts` ([u, v, y]): crisp chrome riding bar on a
 * chunky high-emissive core (own glow mesh, brighter than any other glow), glowing end caps and
 * bracket collars. `brace` > 0 straddles the belt with twin posts + crossbar; 0 = single posts.
 */
function signatureRail(c, pts, { brace = 0, floor = () => 0, color = c.sig, along = 'v' } = {}) {
  const rk = c.railKit, core = { color, glow: 1 }, chrome = c.kinds.chrome, ink = c.kinds.ink;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    let { m, len } = spanMatrix(c, a, b, Y_UP);
    c.kit.add(new THREE.CylinderGeometry(.09, .09, len + .02, 16), { ...chrome, matrix: m });
    // Core is wider than the chrome bar so it flares on both sides even from straight above.
    ({ m, len } = spanMatrix(c, a, b, Z_FWD, .17));
    rk.add(new THREE.BoxGeometry(.32, .13, len + .14), { ...core, matrix: m });
    ({ m, len } = spanMatrix(c, a, b, Z_FWD, .272));
    c.kit.add(new THREE.BoxGeometry(.36, .035, len + .14), { ...ink, matrix: m });
  }
  for (const q of pts.slice(1, -1)) c.kit.add(new THREE.SphereGeometry(.092, 14, 10), { ...chrome, at: L(c, q[0], q[2], q[1]) });
  // Glowing end caps + chrome collars.
  for (const [q, n] of [[pts[0], pts[1]], [pts.at(-1), pts.at(-2)]]) {
    rk.add(new THREE.SphereGeometry(.13, 14, 10), { ...core, at: L(c, q[0], q[2], q[1]) });
    const { m } = spanMatrix(c, q, [q[0] + (n[0] - q[0]) * .02, q[1] + (n[1] - q[1]) * .02, q[2] + (n[2] - q[2]) * .02], Y_UP);
    c.kit.add(new THREE.CylinderGeometry(.125, .125, .035, 16).translate(0, .2, 0), { ...c.kinds.trim, matrix: m });
  }
  // Brackets / stanchions with glowing collars.
  const total = pathLength(pts.map(q => [q[0], q[2], q[1]])), n = Math.max(2, Math.round(total / 1.7));
  for (let i = 0; i <= n; i++) {
    const [u, y, v] = pointAt(pts.map(q => [q[0], q[2], q[1]]), .3 + (total - .6) * i / n), top = y - .29;
    const id = nextInkId();
    for (const du of brace ? [-brace, brace] : [0]) {
      const f = floor(u + du, v) + (brace ? .09 : 0), h = top - f; if (h < .04) continue;
      tube(c, .052, h, u + du, f + h / 2, v, 'y', 'rust', { ink: id });
      box(c, .2, .04, .2, u + du, f + .02, v, 'ink', { ink: id });
      glowGeo(c, new THREE.TorusGeometry(.07, .022, 6, 16), u + du, top - .05, v, color, [Math.PI / 2, 0, 0]);
    }
    if (brace) box(c, brace * 2 + .14, .07, .14, u, top - .035, v, 'rust', { ink: id });
    rk.add(new THREE.TorusGeometry(.1, .025, 6, 18), { ...core, at: L(c, u, y, v), rot: along === 'v' ? [0, 0, 0] : [0, Math.PI / 2, 0] });
  }
}

/** Animated chevron conveyor belt (UV v = arc length) along `pts` ([u, v, floorY]) + gunmetal curbs. */
function conveyorBelt(c, pts, width, { colors = [c.sig, c.sig], idle = .55, busy = 2.6, glowIdle = 1.25, glowBusy = 2.0, curbs = true, lift = .022 } = {}) {
  const pos = [], uv = [], idx = [], hw = width / 2;
  let s = 0;
  for (let k = 0; k < pts.length; k++) {
    const q = pts[k], o = pts[Math.min(k + 1, pts.length - 1)], pq = pts[Math.max(k - 1, 0)];
    if (k) s += Math.hypot(q[0] - pq[0], q[1] - pq[1], q[2] - pq[2]);
    let du = o[0] - pq[0], dv = o[1] - pq[1]; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    for (const side of [-1, 1]) {
      const p = L(c, q[0] + side * dv * hw, q[2] + lift, q[1] - side * du * hw);
      pos.push(...p); uv.push(side < 0 ? 0 : 1, s / BELT_TILE);
    }
    if (k) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  // Per-belt texture clone shares the canvas Source (one GPU upload) but scrolls independently.
  const map = beltTexture(...colors).clone(); map.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.color.setScalar(glowIdle);
  const belt = new THREE.Mesh(geo, mat); belt.name = 'conveyor';
  belt.castShadow = belt.receiveShadow = false; belt.userData.noOutline = belt.userData.noBatch = true; belt.userData.ownedMaterial = true;
  belt.userData.machineMotion = { kind: 'conveyor', idle, busy, glowIdle, glowBusy, tile: BELT_TILE, speed: idle, glow: glowIdle };
  c.root.add(belt);
  if (!curbs) return belt;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    let du = b[0] - a[0], dv = b[1] - a[1]; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    for (const side of [-1, 1]) {
      const off = side * (hw + .07), A = [a[0] + dv * off, a[1] - du * off, a[2]], B = [b[0] + dv * off, b[1] - du * off, b[2]];
      let { m, len } = spanMatrix(c, A, B, Z_FWD, -.045);
      c.kit.add(new THREE.BoxGeometry(.14, .09, len + .02), { ...c.kinds.rust, matrix: m });
      ({ m, len } = spanMatrix(c, A, B, Z_FWD, -.095));
      c.kit.add(new THREE.BoxGeometry(.14, .012, len + .02), { ...c.kinds.hazard, matrix: m });
      const inner = side * (hw - .004), IA = [a[0] + dv * inner, a[1] - du * inner, a[2]], IB = [b[0] + dv * inner, b[1] - du * inner, b[2]];
      ({ m, len } = spanMatrix(c, IA, IB, Z_FWD, -.032));
      c.glowKit.add(new THREE.BoxGeometry(.024, .024, len), { color: c.sig, glow: 1, matrix: m });
    }
  }
  return belt;
}

/** Hall signature: full-length conveyor under the tunnel + glowing center rail from `rail` path. */
function tunnelSignature(c, rail, width, terrain = c.def.terrain) {
  const u = rail.pts[0][0];
  conveyorBelt(c, profileAlong(terrain, u, .05, c.d - .05).map(([v, h]) => [u, v, h]), width);
  signatureRail(c, rail.pts, { brace: width / 2 + .1, floor: (uu, v) => terrainHeight(terrain, uu, v) });
}

/** Monumental factory portal arch spanning across the drive-through hall with front + back signage. */
function portalBridge(c, u0, u1, v, yBeam, hBeam, dBeam, title) {
  const mid = (u0 + u1) / 2, span = u1 - u0;
  cbox(c, span, hBeam, dBeam, mid, yBeam, v, 'metal', .12);
  box(c, span + .12, .16, dBeam + .12, mid, yBeam + hBeam / 2 + .06, v, 'trim');
  box(c, span + .12, .14, dBeam + .12, mid, yBeam - hBeam / 2 - .05, v, 'accent');
  for (const s of [-1, 1]) {
    hazard(c, mid, yBeam - hBeam * .28, v + s * (dBeam / 2 + .03), span - .5, .18);
    sign(c, title, mid, yBeam + hBeam * .12, v + s * (dBeam / 2 + .04), Math.min(span * .58, 4.4), true, s > 0 ? 0 : Math.PI);
  }
  glow(c, 'archStrip', mid, yBeam - hBeam / 2 - .14, v, span - 1.2, .08, .18, c.kinds.glowc.color);
}

/** Ribbed architectural bay panels along the side facade of a hall wing. */
function wingFacade(c, u, v0, v1, y0, y1, side = 1) {
  const id = nextInkId(), len = v1 - v0, h = y1 - y0;
  const n = Math.max(2, Math.round(len / 2.2));
  for (let i = 0; i <= n; i++) {
    const v = v0 + len * i / n;
    box(c, .22, h, .24, u + side * .06, (y0 + y1) / 2, v, 'rust', { ink: id });
  }
  box(c, .08, .22, len + .08, u + side * .04, y1 - .28, (v0 + v1) / 2, 'accent');
  box(c, .08, .14, len + .08, u + side * .05, y0 + .22, (v0 + v1) / 2, 'hazard');
  // Glowing clerestory factory windows along upper wall.
  for (let i = 0; i < n; i++) {
    const v = v0 + len * (i + .5) / n;
    box(c, .08, .62, len / n * .64, u + side * .03, y1 - .92, v, 'ink');
    glow(c, 'win', u + side * .07, y1 - .92, v, .04, .48, len / n * .54, c.kinds.glowc.color);
  }
}

function rollerBank(c, u0, u1, v0, v1, y) {
  const positions = [];
  for (let v = v0; v <= v1 + .01; v += .5) positions.push([(u0 + u1) / 2 - c.w / 2, y - .1, v - c.d / 2]);
  const geometry = packKit(new THREE.CylinderGeometry(.11, .11, u1 - u0, 14).rotateZ(Math.PI / 2), { ...c.kinds.chrome, ink: nextInkId() });
  const bankMesh = new THREE.InstancedMesh(geometry, kitMaterial(), positions.length), matrix = new THREE.Matrix4();
  positions.forEach((p, k) => bankMesh.setMatrixAt(k, matrix.makeTranslation(...p)));
  bankMesh.castShadow = bankMesh.receiveShadow = true; bankMesh.userData.noOutline = true;
  bankMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); c.root.add(bankMesh);
  bankMesh.name = 'roller'; bankMesh.userData.machineMotion = { kind: 'rollers', positions, angle: 0, speed: 6 };
}

function surfaceMesh(c, surface) {
  const [u0, v0, u1, v1] = surface.rect, positions = [];
  const vertex = ([u, y, v]) => positions.push(u - c.w / 2, y, v - c.d / 2);
  const tri = (a, b, d) => { vertex(a); vertex(b); vertex(d); };
  for (let k = 1; k < surface.profile.length; k++) {
    const [a, h0] = surface.profile[k - 1], [b, h1] = surface.profile[k];
    tri([u0, h0, a], [u0, h1, b], [u1, h0, a]); tri([u1, h0, a], [u0, h1, b], [u1, h1, b]);
    tri([u0, 0, a], [u0, h1, b], [u0, h0, a]); tri([u0, 0, a], [u0, 0, b], [u0, h1, b]);
    tri([u1, 0, a], [u1, h0, a], [u1, h1, b]); tri([u1, 0, a], [u1, h1, b], [u1, 0, b]);
  }
  const front = top(surface, v0), back = top(surface, v1);
  tri([u0, 0, v0], [u0, front, v0], [u1, 0, v0]); tri([u1, 0, v0], [u0, front, v0], [u1, front, v0]);
  tri([u0, 0, v1], [u1, 0, v1], [u0, back, v1]); tri([u1, 0, v1], [u1, back, v1], [u0, back, v1]);
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.computeVertexNormals();
  c.kit.add(geometry, { ...kindOf(c, surface.kind) });
}

function atlasSigns(root) {
  const meshes = [], textures = new Map();
  root.traverse(m => {
    if (m.isMesh && m.material.isMeshBasicMaterial && !m.material.transparent && m.material.map && !m.userData.machineMotion) {
      meshes.push(m); textures.set(m.material.map.uuid, m.material.map);
    }
  });
  if (textures.size < 2) return;
  const key = [...textures.keys()].join('|');
  let atlas = signAtlases.get(key);
  if (!atlas) {
    const tiles = new Map(); let y = 2;
    for (const [id, texture] of textures) {
      const image = texture.image, w = Math.min(508, image.width), h = Math.round(image.height * w / image.width);
      tiles.set(id, { x: 2, y, w, h, image }); y += h + 4;
    }
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = THREE.MathUtils.ceilPowerOfTwo(y);
    const ctx = canvas.getContext('2d');
    for (const t of tiles.values()) {
      ctx.drawImage(t.image, t.x, t.y, t.w, t.h);
      ctx.drawImage(t.image, 0, 0, 1, t.image.height, t.x - 2, t.y, 2, t.h);
      ctx.drawImage(t.image, t.image.width - 1, 0, 1, t.image.height, t.x + t.w, t.y, 2, t.h);
      ctx.drawImage(t.image, 0, 0, t.image.width, 1, t.x - 2, t.y - 2, t.w + 4, 2);
      ctx.drawImage(t.image, 0, t.image.height - 1, t.image.width, 1, t.x - 2, t.y + t.h, t.w + 4, 2);
    }
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    atlas = { tiles, material: new THREE.MeshBasicMaterial({ map }), height: canvas.height }; signAtlases.set(key, atlas);
  }
  const obsolete = new Set();
  for (const m of meshes) {
    const t = atlas.tiles.get(m.material.map.uuid), uv = m.geometry.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (t.x + uv.getX(k) * t.w) / 512, 1 - (t.y + (1 - uv.getY(k)) * t.h) / atlas.height);
    obsolete.add(m.material); m.material = atlas.material; m.userData.ownedMaterial = false;
  }
  obsolete.forEach(m => m.dispose());
}

function buildMachine(def, decorate) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const color = typeof def.color === 'string' ? def.color : '#' + new THREE.Color(def.color).getHexString();
  const c = { root, body, def, color, sig: sigColor(color), kinds: kinds(def.machine ?? 'booster', color), w: def.fw * CELL, d: def.fd * CELL, kit: new Kit(), glowKit: new Kit(), railKit: new Kit(), movers: [] };
  for (const s of def.terrain) surfaceMesh(c, s);
  decorate(c);
  const bodyMesh = c.kit.mesh(); if (bodyMesh) { bodyMesh.name = 'machineBody'; body.add(bodyMesh); }
  if (c.glowKit.size) {
    const g = c.glowKit.mesh(kitGlowMaterial(), { cast: false, receive: false });
    g.name = 'glow'; g.userData.ownedMaterial = true; g.userData.noOutline = true;
    g.userData.machineMotion = { kind: 'glow', idle: .65, busy: 2.0 };
    root.add(g);
  }
  // Signature center rail core: own glow mesh so it reads brighter than every other emissive.
  if (c.railKit.size) {
    const g = c.railKit.mesh(kitGlowMaterial(1.7), { cast: false, receive: false });
    g.name = 'centerRailGlow'; g.userData.ownedMaterial = true; g.userData.noOutline = true;
    g.userData.machineMotion = { kind: 'glow', idle: 1.7, busy: 1.3 };
    root.add(g);
  }
  for (const m of c.movers) {
    const mesh = m.kit.mesh(); if (mesh) m.g.add(mesh);
  }
  atlasSigns(root);
  root.userData.machineType = def.machine;
  return root;
}

// ---------------------------------------------------------------------------------------------
// 1. SMELTER HALL — 5×4 cells (10 m × 8 m, 11.6 m tall)
//    Drive-through blast-furnace hall with twin side wings, dual molten crucibles, towering
//    twin smokestacks, sloped intake ramp, and THREE full-length 8 m grindable rail/pipe lines.
// ---------------------------------------------------------------------------------------------
const SM_W = 5 * CELL, SM_D = 4 * CELL; // 10m × 8m
const smeltTerrain = [
  // Left furnace hall wing (solid 4.2m wall) + outer banked ramp apron
  bank(0, 0, 1.3, SM_D, [[0, 0], [1.8, 1.15], [SM_D - 1.8, 1.15], [SM_D, 0]], 'corrugated'),
  slab(1.3, .2, 3.1, SM_D - .2, 4.2, 'metal'),
  // Right ore-bunker wing (solid 3.8m wall) + outer skateable ledge bench
  slab(SM_W - 3.1, .2, SM_W - 1.3, SM_D - .2, 3.8, 'metal'),
  bank(SM_W - 1.3, 0, SM_W, SM_D, [[0, 0], [1.4, .95], [SM_D - 1.4, .95], [SM_D, 0]], 'corrugated'),
];
const smeltGrind = [
  // Outer left elevated pipe rail above the sloped bank + outer right ledge coping
  path([[1.1, .15, 1.45], [1.1, SM_D - .15, 1.45]], 'pipe'),
  path([[SM_W - 1.25, 1.4, .95], [SM_W - 1.25, SM_D - 1.4, .95]], 'ledge'),
  // Primary glowing center tunnel rail over the chevron conveyor
  centerRail(smeltTerrain, SM_W / 2, SM_D),
];

// ---------------------------------------------------------------------------------------------
// 2. DISPATCH TERMINAL — 4×6 cells (8 m × 12 m, 11.4 m tall)
//    Grand 12-meter-long freight terminal: full-length 12 m elevated roller deck with 3 long
//    grind lines, twin monumental portal gantries, traveling overhead freight hoist & beacon.
// ---------------------------------------------------------------------------------------------
const SH_W = 4 * CELL, SH_D = 6 * CELL; // 8m × 12m
const shipTerrain = [
  // Center 12 m express roller-conveyor dock deck (banked entry + exit, skateable or grindable)
  bank(2.5, 0, SH_W - 2.5, SH_D, [[0, 0], [1.6, LEDGE_Y], [SH_D - 1.6, LEDGE_Y], [SH_D, 0]], 'corrugated'),
  // Left freight control hall wing (tall substantial building flank)
  slab(0, 1.0, 1.65, SH_D - 1.0, 4.4, 'metal'),
  // Right loading bay bulkhead wing
  slab(SH_W - 1.65, 1.0, SH_W, SH_D - 1.0, 3.6, 'metal'),
];
const shipGrind = [
  // Primary 12 m glowing center express dispatch rail
  centerRail(shipTerrain, SH_W / 2, SH_D),
];

// ---------------------------------------------------------------------------------------------
// 3. HYDRAULIC PRESS HALL — 4×5 cells (8 m × 10 m, 11.4 m tall)
//    Wide 10-meter stamping hall: central manual conveyor runway, twin 10 m raised side rails,
//    massive H-frame columns, 3 synchronized stroking hydraulic rams & accumulator silos.
// ---------------------------------------------------------------------------------------------
const PR_W = 4 * CELL, PR_D = 5 * CELL; // 8m × 10m
const pressTerrain = [
  bank(1.6, 0, PR_W - 1.6, PR_D, [[0, 0], [1.2, .32], [PR_D - 1.2, .32], [PR_D, 0]], 'metal'),
  bank(1.5, 0, 2.25, PR_D, [[0, 0], [1.6, 1.05], [PR_D - 1.6, 1.05], [PR_D, 0]], 'corrugated'),
  bank(PR_W - 2.25, 0, PR_W - 1.5, PR_D, [[0, 0], [1.6, 1.05], [PR_D - 1.6, 1.05], [PR_D, 0]], 'corrugated'),
  slab(0, .6, 1.5, PR_D - .6, 4.6, 'rust'),
  slab(PR_W - 1.5, .6, PR_W, PR_D - .6, 4.6, 'rust'),
];
const pressGrind = [
  centerRail(pressTerrain, PR_W / 2, PR_D, .25),
];

// ---------------------------------------------------------------------------------------------
// 4. SPIN MILL HOUSE — 5×4 cells (10 m × 8 m, 10.6 m tall)
//    Turbine hall with dual counter-rotating giant cyan turbines, rooftop exhaust fans,
//    pass-through bay, sloped service bank, and 3 long 8 m grind lines.
// ---------------------------------------------------------------------------------------------
const MI_W = 5 * CELL, MI_D = 4 * CELL; // 10m × 8m
const millTerrain = [
  bank(0, 0, 1.5, MI_D, [[0, 0], [1.6, 1.15], [MI_D - 1.6, 1.15], [MI_D, 0]], 'corrugated'),
  slab(1.5, .25, 3.2, MI_D - .25, 4.2, 'metal'),
  slab(MI_W - 3.2, .25, MI_W, MI_D - .25, 4.4, 'metal'),
];
const millGrind = [
  path([[1.3, .2, 1.35], [1.3, MI_D - .2, 1.35]], 'ledge'),
  centerRail(millTerrain, MI_W / 2, MI_D, .15),
];

// ---------------------------------------------------------------------------------------------
// 5. ALLOY FOUNDRY HALL — 6×5 cells (12 m × 10 m, 12.2 m tall)
//    Sprawling steel mill with 10 m drive-through ingot bay, twin 10 m molten pipe rails,
//    full-span 12 m traveling bridge crane + molten ladle, twin refractory kiln chimneys.
// ---------------------------------------------------------------------------------------------
const FN_W = 6 * CELL, FN_D = 5 * CELL; // 12m × 10m
const foundryTerrain = [
  bank(0, 0, 1.6, FN_D, [[0, 0], [2.0, 1.25], [FN_D - 2.0, 1.25], [FN_D, 0]], 'rust'),
  slab(1.6, .3, 3.7, FN_D - .3, 4.6, 'metal'),
  slab(FN_W - 3.7, .3, FN_W - 1.6, FN_D - .3, 4.2, 'corrugated'),
  bank(FN_W - 1.6, 0, FN_W, FN_D, [[0, 0], [2.0, 1.1], [FN_D - 2.0, 1.1], [FN_D, 0]], 'metal'),
];
const foundryGrind = [
  path([[.35, .2, 1.4], [.35, FN_D - .2, 1.4]], 'pipe'),
  path([[FN_W - .35, .2, 1.25], [FN_W - .35, FN_D - .2, 1.25]], 'pipe'),
  centerRail(foundryTerrain, FN_W / 2, FN_D),
];

// ---------------------------------------------------------------------------------------------
// 6. WIRE DRAW WORKS — 5×4 cells (10 m × 8 m, 9.8 m tall)
//    Long-span copper drawing plant with giant copper pay-off / take-up reels, capstan tower,
//    and triple 8 m draw-line rails + ledge.
// ---------------------------------------------------------------------------------------------
const DR_W = 5 * CELL, DR_D = 4 * CELL, DR_CENTER = 4.6; // 10m × 8m; tunnel 2.4..6.8
const drawerTerrain = [
  slab(0, .3, 2.4, DR_D - .3, 3.6, 'corrugated'),
  slab(DR_W - 2.2, .3, DR_W, DR_D - .3, 4.0, 'metal'),
  bank(DR_W - 3.2, 0, DR_W - 2.2, DR_D, [[0, 0], [1.8, 1.1], [DR_D - 1.8, 1.1], [DR_D, 0]], 'metal'),
  bank(2.4, 0, DR_W - 3.2, DR_D, [[0, 0], [.9, .22], [DR_D - .9, .22], [DR_D, 0]], 'corrugated'),
];
const drawerGrind = [
  centerRail(drawerTerrain, DR_CENTER, DR_D),
];

// ---------------------------------------------------------------------------------------------
// 7. BEARING MACHINING HALL — 6×4 cells (12 m × 8 m, 10.8 m tall)
//    Heavy machining hall with giant spinning chuck, monumental overhead cutaway ball bearing,
//    stroking carriage bed, and twin 8 m precision rails + banked floor.
// ---------------------------------------------------------------------------------------------
const LA_W = 6 * CELL, LA_D = 4 * CELL; // 12m × 8m
const latheTerrain = [
  slab(0, .2, 2.7, LA_D - .2, 4.2, 'corrugated'),
  slab(LA_W - 2.7, .2, LA_W, LA_D - .2, 4.2, 'metal'),
  bank(2.7, 0, LA_W - 2.7, LA_D, [[0, 0], [1.5, .7], [LA_D - 1.5, .7], [LA_D, 0]], 'metal'),
];
const latheGrind = [
  centerRail(latheTerrain, LA_W / 2, LA_D),
];

// ---------------------------------------------------------------------------------------------
// 8. COIL & MOTOR WORKS — 5×5 cells (10 m × 10 m, 11.4 m tall)
//    High-voltage winding plant with sweeping curved copper coil rail, towering Tesla spire,
//    giant overhead spinning stator drum, and flanking 10 m busbar rails.
// ---------------------------------------------------------------------------------------------
const WI_W = 5 * CELL, WI_D = 5 * CELL; // 10m × 10m
const winderTerrain = [
  slab(0, .3, 2.2, WI_D - .3, 4.0, 'corrugated'),
  slab(WI_W - 2.2, .3, WI_W, WI_D - .3, 4.2, 'metal'),
  bank(2.6, 0, 4.2, 2.6, [[0, 0], [2.6, 1.2]], 'rust'), // coil launch ramp, kept clear of the center lane
];
const coil = Array.from({ length: 19 }, (_, k) => {
  const a = k * Math.PI / 36;
  return [2.7 + 4.4 * (1 - Math.cos(a)), 2.4 + 4.8 * Math.sin(a), 1.22];
});
const winderGrind = [
  path(coil, 'pipe'),
  centerRail(winderTerrain, WI_W / 2, WI_D),
];

// ---------------------------------------------------------------------------------------------
// 9. TRUCK ASSEMBLY MEGAHALL — 6×5 cells (12 m × 10 m, 12.6 m tall)
//    Flagship factory hall: huge 12 m × 10 m assembly plant, 4 sweeping robotic arms,
//    traveling gantry crusher, twin giant interlocking roof gears, rotating Holo-Truck,
//    and 4 full-length 10 m skateable assembly ledges & rails!
// ---------------------------------------------------------------------------------------------
const AS_W = 6 * CELL, AS_D = 5 * CELL; // 12m × 10m
const assemblyTerrain = [
  bank(2.4, 0, AS_W - 2.4, AS_D, [[0, 0], [1.8, 1.05], [AS_D - 1.8, 1.05], [AS_D, 0]], 'corrugated'),
  slab(0, .5, 2.2, AS_D - .5, 4.6, 'metal'),
  slab(AS_W - 2.2, .5, AS_W, AS_D - .5, 4.6, 'rust'),
];
const assemblyGrind = [
  centerRail(assemblyTerrain, AS_W / 2, AS_D),
];

// ---------------------------------------------------------------------------------------------
// 10. STASH TRANSFER BAY — 3×4 cells (6 m × 8 m, 6.8 m tall)
//     Substantial drive-through armored cargo transfer terminal with an 8 m banked steel
//     deposit grind lip, illuminated 24-slot cage, and overhead hoist gantry.
// ---------------------------------------------------------------------------------------------
const ST_W = 3 * CELL, ST_D = 4 * CELL; // 6m × 8m
const STASH_LIP = .95, STASH_SIDE = 1.6, STASH_CENTER = 3.1;
const stashTerrain = [
  bank(0, 0, STASH_SIDE, ST_D, [[0, 0], [1.0, STASH_LIP], [ST_D - 1.0, STASH_LIP], [ST_D, 0]], 'metal'),
  slab(ST_W - 1.35, .3, ST_W, ST_D - .3, 3.2, 'rust'),
];
const STASH_CENTER_RAIL = centerRail(stashTerrain, STASH_CENTER, ST_D, .3);

let cargoMaterial;
function stashCargo(c) {
  cargoMaterial ??= toon(0xffffff, { roughness: .82, metalness: .15, wear: 0, grime: .12 });
  const cargo = new THREE.InstancedMesh(new THREE.BoxGeometry(.48, .24, .74), cargoMaterial, 24);
  cargo.name = 'stashContents'; cargo.userData.noBatch = cargo.userData.noOutline = true;
  cargo.castShadow = false; cargo.receiveShadow = true; cargo.count = 0;
  const m = new THREE.Matrix4();
  for (let k = 0; k < 24; k++) {
    const layer = Math.floor(k / 8), slot = k % 8;
    cargo.setMatrixAt(k, m.makeTranslation(.42 + (slot % 2) * .68 - c.w / 2, .18 + layer * .27, 1.45 + Math.floor(slot / 2) * 1.65 - c.d / 2));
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
// 11. MOTOR BOOSTER — 3×1 cells (6 m × 2 m)
// ---------------------------------------------------------------------------------------------
const BOOST_W = 3 * CELL, BOOST_D = CELL, BOOST_PLATE = .06, BOOST_RAIL_V = 1.55, BOOST_RAIL_Y = .78;
const boosterTerrain = [slab(0, 0, BOOST_W, BOOST_D, BOOST_PLATE, 'metal'), slab(1.2, 1.72, BOOST_W - 1.2, BOOST_D, .58, 'rust')];
/** Turbo strip = the same animated chevron conveyor system as the halls, always at full throttle. */
function boosterChevrons(c) {
  const strip = conveyorBelt(c, [[.15, .7, BOOST_PLATE], [BOOST_W - .15, .7, BOOST_PLATE]], 1.1,
    { colors: [DG.cyan, DG.amber], idle: 2.6, busy: 2.6, glowIdle: 1.6, glowBusy: 1.6, curbs: false, lift: .012 });
  strip.name = 'boostChevrons';
}

// =============================================================================================
// EXPORTED FACTORY PIECES
// =============================================================================================
export const FACTORY_PIECES = {
  smelter: machine('Smelter Hall', 'smelter', 5, 4, '#f06438', smeltTerrain, smeltGrind, hallZone(5, 4), c => {
    const W = c.w, D = c.d, gl = c.kinds.glowc.color;
    // Architectural facades on both wings
    wingFacade(c, 1.3, .2, D - .2, 1.15, 4.2, -1);
    wingFacade(c, 3.1, .2, D - .2, 0, 4.2, 1);
    wingFacade(c, W - 3.1, .2, D - .2, 0, 3.8, -1);
    wingFacade(c, W - 1.3, .2, D - .2, .95, 3.8, 1);
    // Glowing molten furnace hearth windows facing into the central skate bay
    for (const v of [2.4, D - 2.4]) {
      box(c, .12, 1.8, 2.2, 3.12, 1.75, v, 'ink');
      glow(c, 'furnace', 3.18, 1.75, v, .06, 1.5, 1.9, gl);
      for (let k = -2; k <= 2; k++) box(c, .08, 1.55, .09, 3.22, 1.75, v + k * .42, 'chrome');
      box(c, .12, 1.4, 2.0, W - 3.12, 1.65, v, 'ink');
      glow(c, 'furnaceR', W - 3.18, 1.65, v, .06, 1.15, 1.7, gl);
    }
    // Exterior elevated pipe rail on the left bank
    visualRailV(c, 1.1, .15, D - .15, 1.45, 1.15, 'trim');
    // Monumental twin portal bridges & upper furnace gallery (height 4.2 → 7.4 m)
    for (const v of [.75, D - .75]) {
      col(c, 2.2, v, 4.2, 7.2, .56);
      col(c, W - 2.2, v, 3.8, 7.2, .56);
      portalBridge(c, 1.3, W - 1.3, v, 5.2, 1.1, .95, 'SMELTER HALL');
    }
    // Full roof deck spanning the central furnace hall with trusses
    cbox(c, W - 2.4, .55, D - 1.0, W / 2, 7.35, D / 2, 'metal', .12);
    box(c, W - 2.2, .14, D - .8, W / 2, 7.66, D / 2, 'trim');
    for (const v of [1.6, D - 1.6]) truss(c, 2.2, W - 2.2, v, 6.6, .8);
    // Twin towering blast-furnace stacks (reaching 11.6 m!) + glowing molten cores
    for (const [u, v] of [[2.2, 2.8], [2.2, D - 2.8]]) {
      cbox(c, 1.8, 1.6, 1.8, u, 5.0, v, 'rust', .1);
      smokestack(c, u, 7.65, v, .78, 3.9, gl);
    }
    // Right wing giant ore intake hopper, exhaust hood, overhead induction coil, and control booth
    part(c, lathe([[.18, 0], [.34, .45], [1.1, 1.8], [1.22, 2.0]], 16), W - 2.2, 7.65, 2.6, 'accent');
    tube(c, 1.28, .12, W - 2.2, 9.6, 2.6, 'y', 'trim');
    booth(c, W - 2.2, 7.65, D - 2.4, 2.1, 1.45, 1.9);
    // Central glowing slag induction ring over the hall roof
    ring(c, 1.25, .14, W / 2, 8.95, D / 2, 'z', 'metal');
    ring(c, 1.02, .08, W / 2, 8.95, D / 2, 'z', 'accent');
    glowGeo(c, new THREE.TorusGeometry(.88, .05, 6, 28), W / 2, 8.95, D / 2, DG.warm);
    pipeRunV(c, 1.15, .5, D - .5, 4.85, .16);
    pipeRunV(c, W - 1.15, .5, D - .5, 4.45, .16);
    beacon(c, W - 2.2, 9.1, D - 2.4, 2.0, DG.warm);
    tunnelSignature(c, smeltGrind.at(-1), 1.5);
  }, { key: '4', blurb: '10×8 m Blast-Furnace Hall: ORE + HEAT → INGOT. Skate the central bay or grind 3 long 8 m rails.', labelY: 12.2, labelW: 5.4 }),

  press: machine('Hydraulic Press Hall', 'press', 4, 5, '#f2b430', pressTerrain, pressGrind, hallZone(4, 5), c => {
    const W = c.w, D = c.d;
    wingFacade(c, 0, .6, D - .6, 0, 4.6, -1);
    wingFacade(c, 1.5, .6, D - .6, 1.05, 4.6, 1);
    wingFacade(c, W - 1.5, .6, D - .6, 1.05, 4.6, -1);
    wingFacade(c, W, .6, D - .6, 0, 4.6, 1);
    // Twin roller lanes flank the signature conveyor + center rail.
    rollerBank(c, 2.45, 3.1, 1.3, D - 1.3, .32);
    rollerBank(c, W - 3.1, W - 2.45, 1.3, D - 1.3, .32);
    tunnelSignature(c, pressGrind.at(-1), 1.4);
    // Monumental 4-column hydraulic gantry superstructure (up to 11.4 m)
    for (const v of [1.8, D / 2, D - 1.8]) {
      for (const u of [.75, W - .75]) col(c, u, v, 4.6, 8.2, .65);
    }
    cbox(c, W + .2, .9, D - 1.2, W / 2, 8.65, D / 2, 'accent', .14);
    box(c, W + .3, .16, D - 1.0, W / 2, 9.15, D / 2, 'trim');
    box(c, W + .3, .14, D - 1.0, W / 2, 8.15, D / 2, 'ink');
    for (const v of [1.2, D - 1.2]) portalBridge(c, .2, W - .2, v, 5.8, 1.0, .85, 'PRESS HALL');
    // 3 synchronized stroking hydraulic stamping rams down the 10 m runway
    for (let i = 0; i < 3; i++) {
      const v = 2.6 + i * 2.4;
      for (const dx of [-.7, .7]) {
        tube(c, .32, 1.8, W / 2 + dx, 9.95, v, 'y', 'chrome');
        tube(c, .38, .16, W / 2 + dx, 10.85, v, 'y', 'trim');
      }
      const ramM = mover(c, `pressRam${i}`, { kind: 'stroke', axis: 'y', travel: -.85, speed: 4.5 + i * .6 }, W / 2, 7.6, v);
      for (const dx of [-.7, .7]) ramM.kit.add(new THREE.CylinderGeometry(.14, .14, 2.8, 12), { ...c.kinds.chrome, at: [dx, -1.2, 0] });
      ramM.kit.add(chamferBox(2.4, .55, 1.3, .09), { ...c.kinds.trim, at: [0, -2.7, 0] });
      ramM.kit.add(new THREE.BoxGeometry(2.25, .14, 1.34), { ...c.kinds.hazard, at: [0, -2.85, 0] });
      glow(c, `die${i}`, W / 2, 4.75, v, 2.1, .06, 1.1, DG.warm);
    }
    // Rooftop hydraulic accumulator silos + control booth
    for (const v of [2.0, D - 2.0]) {
      part(c, lathe([[.001, -.7], [.45, -.62], [.55, -.25], [.55, .25], [.45, .62], [.001, .7]], 16), .85, 9.95, v, 'chrome');
      part(c, lathe([[.001, -.7], [.45, -.62], [.55, -.25], [.55, .25], [.45, .62], [.001, .7]], 16), W - .85, 9.95, v, 'chrome');
    }
    booth(c, W / 2, 9.2, 1.3, 2.2, 1.4, 1.4);
    beacon(c, W / 2, 10.6, 1.3, 1.2, DG.warm);
  }, { key: '5', blurb: '8×10 m Stamping Hall: Manual the 10 m runway for PRESSURE or grind twin 10 m guide rails.', labelY: 12.2, labelW: 5.4 }),

  mill: machine('Spin Mill House', 'mill', 5, 4, '#28c8f0', millTerrain, millGrind, hallZone(5, 4), c => {
    const W = c.w, D = c.d;
    wingFacade(c, 1.5, .25, D - .25, 1.15, 4.2, -1);
    wingFacade(c, 3.2, .25, D - .25, 0, 4.2, 1);
    wingFacade(c, W - 3.2, .25, D - .25, 0, 4.4, -1);
    wingFacade(c, W, .25, D - .25, 0, 4.4, 1);
    visualRailV(c, 1.3, .2, D - .2, 1.35, 1.15, 'chrome');
    // Twin portal bridges + wide mill hall roof deck
    for (const v of [.75, D - .75]) {
      col(c, 2.35, v, 4.2, 7.2, .56);
      col(c, W - 1.6, v, 4.4, 7.2, .56);
      portalBridge(c, 1.5, W - .2, v, 5.2, 1.05, .9, 'SPIN MILL');
    }
    cbox(c, W - 1.7, .55, D - 1.0, W / 2 + .7, 7.35, D / 2, 'metal', .12);
    box(c, W - 1.5, .14, D - .8, W / 2 + .7, 7.66, D / 2, 'accent');
    // TWO huge counter-rotating cyan-shrouded turbine wheels on front and back gables!
    for (const [v, dir] of [[.18, 1], [D - .18, -1]]) {
      const m = rotor(c, `turbine${v > 2 ? 'B' : 'F'}`, W / 2 + .4, 6.2, v, 1.55, 'z', 'accent', 'trim', 11);
      m.g.userData.machineMotion.speed = 5.5 * dir;
      ring(c, 1.68, .14, W / 2 + .4, 6.2, v, 'z', 'trim');
      glowGeo(c, new THREE.TorusGeometry(1.42, .05, 6, 36), W / 2 + .4, 6.2, v - dir * .16, DG.cyan);
    }
    // Twin rooftop turbine exhaust cowls with spinning blades
    for (const v of [2.5, D - 2.5]) {
      part(c, tiers([[.82, .65], [.72, .55]], 18), W - 1.7, 7.65, v, 'brick');
      ring(c, .88, .1, W - 1.7, 8.85, v, 'y', 'accent');
      const fan = mover(c, `roofFan${v}`, { kind: 'rotate', axis: 'y', speed: 7.5, idle: 0 }, W - 1.7, 8.95, v);
      fan.kit.add(bladeRing(7, .16, .78, .3, .06, .55), { ...c.kinds.chrome });
      fan.kit.add(new THREE.SphereGeometry(.16, 10, 6), { ...c.kinds.hub });
    }
    booth(c, 2.4, 7.65, D / 2, 2.0, 1.45, 2.2);
    beacon(c, 2.4, 9.1, D / 2, 1.6, DG.cyan);
    tunnelSignature(c, millGrind.at(-1), 1.5);
  }, { key: '6', blurb: '10×8 m Turbine Mill: PLATE + SPIN + LIFT → GEAR. Three 8 m rails and a full pass-through bay.', labelY: 11.4, labelW: 5.4 }),

  ledge: machine('Dispatch Terminal', 'ship', 4, 6, '#24c8f0', shipTerrain, shipGrind, hallZone(4, 6), c => {
    const W = c.w, D = c.d;
    // Tall architectural freight-terminal flanks along both sides
    wingFacade(c, 0, 1.0, D - 1.0, 0, 4.4, -1);
    wingFacade(c, 1.65, 1.0, D - 1.0, 0, 4.4, 1);
    wingFacade(c, W - 1.65, 1.0, D - 1.0, 0, 3.6, -1);
    wingFacade(c, W, 1.0, D - 1.0, 0, 3.6, 1);
    // 12 m express roller conveyor deck + illuminated glowing dispatch runway chevrons
    rollerBank(c, 2.8, 3.15, 1.8, D - 1.8, LEDGE_Y);
    rollerBank(c, W - 3.15, W - 2.8, 1.8, D - 1.8, LEDGE_Y);
    for (const u of [2.55, W - 2.55]) box(c, .16, .16, D - 3.2, u, LEDGE_Y - .08, D / 2, 'hazard');
    tunnelSignature(c, shipGrind[0], 1.3);
    const arrows = glowDecal([DG.cyan, DG.amber], 5, 1.5);
    for (const v of [2.8, D / 2, D - 2.8]) {
      for (const [u, ry] of [[2.48, -Math.PI / 2], [W - 2.48, Math.PI / 2]]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, .52), arrows);
        m.position.set(...L(c, u, .48, v)); m.rotation.y = ry; if (ry > 0) m.scale.x = -1;
        flat(m); c.root.add(m);
      }
    }
    // THREE monumental freight gantry frames spanning the 12 m terminal up to 8.4 m!
    for (const v of [1.6, D / 2, D - 1.6]) {
      col(c, .82, v, 4.4, 8.2, .62);
      col(c, W - .82, v, 3.6, 8.2, .62);
    }
    for (const v of [1.6, D - 1.6]) {
      portalBridge(c, .2, W - .2, v, 7.8, 1.15, 1.0, 'DISPATCH TERMINAL');
      // Glowing scanner arch framing both terminal portals
      glowGeo(c, new THREE.TorusGeometry(1.7, .09, 6, 28, Math.PI), W / 2, 5.2, v, DG.cyan);
    }
    // Longitudinal overhead crane runway beams along the entire 12 m terminal
    for (const u of [.82, W - .82]) {
      cbox(c, .65, .65, D - 2.4, u, 8.4, D / 2, 'rust', .08);
      truss(c, 1.2, W - 1.2, 1.6, 6.7, .7);
      truss(c, 1.2, W - 1.2, D - 1.6, 6.7, .7);
    }
    // Overhead traveling container hoist riding the 12 m runway
    const hoist = mover(c, 'hoist', { kind: 'stroke', axis: 'z', travel: 3.4, speed: 1.2 }, W / 2, 7.7, D / 2);
    hoist.kit.add(chamferBox(W - 1.8, .48, 1.1, .08), { ...c.kinds.trim });
    for (const dx of [-.65, .65]) hoist.kit.add(new THREE.CylinderGeometry(.045, .045, 1.6, 8), { ...c.kinds.chrome, at: [dx, -1.0, 0] });
    hoist.kit.add(chamferBox(1.8, 1.0, 2.2, .08), { ...c.kinds.accent, at: [0, -2.2, 0] });
    hoist.kit.add(new THREE.BoxGeometry(1.86, .12, 2.26), { color: DG.cyan, glow: 1.8, at: [0, -2.72, 0] });
    // Elevated dispatch control tower + sweeping harbor beacon (11.4 m!)
    booth(c, .85, 8.75, 2.6, 1.9, 1.5, 2.8);
    beacon(c, .85, 10.25, 2.6, 1.1, DG.warm);
    const sweepLamp = mover(c, 'beaconSweep', { kind: 'rotate', axis: 'y', speed: 3, idle: 1 }, .85, 11.4, 2.6);
    for (const s of [-1, 1]) sweepLamp.kit.add(new THREE.ConeGeometry(.18, 1.1, 8), { color: DG.warm, glow: 2.2, at: [s * .65, 0, 0], rot: [0, 0, -s * Math.PI / 2] });
  }, { key: '7', blurb: '8×12 m Freight Terminal: Hit any of 5 long 12 m express grind lines to ship your entire bag!', labelY: 12.4, labelW: 5.8 }),

  foundry: machine('Alloy Foundry Mill', 'foundry', 6, 5, '#e0483a', foundryTerrain, foundryGrind, hallZone(6, 5), c => {
    const W = c.w, D = c.d, gl = c.kinds.glowc.color;
    wingFacade(c, 1.6, .3, D - .3, 1.25, 4.6, -1);
    wingFacade(c, 3.7, .3, D - .3, 0, 4.6, 1);
    wingFacade(c, W - 3.7, .3, D - .3, 0, 4.2, -1);
    wingFacade(c, W - 1.6, .3, D - .3, 1.1, 4.2, 1);
    visualRailV(c, .35, .2, D - .2, 1.4, 1.25, 'trim');
    visualRailV(c, W - .35, .2, D - .2, 1.25, 1.1, 'trim');
    // Massive 4-bay bridge-crane superstructure (up to 12.2 m)
    for (const v of [1.2, D / 2, D - 1.2]) {
      col(c, 2.65, v, 4.6, 8.2, .64);
      col(c, W - 2.65, v, 4.2, 8.2, .64);
    }
    for (const v of [1.2, D - 1.2]) portalBridge(c, 1.6, W - 1.6, v, 7.8, 1.15, 1.0, 'ALLOY FOUNDRY');
    for (const u of [2.65, W - 2.65]) cbox(c, .65, .7, D - 1.8, u, 8.45, D / 2, 'rust', .08);
    // Traveling overhead foundry bridge crane + glowing molten ladle
    const cr = mover(c, 'bridgeCrane', { kind: 'stroke', axis: 'z', travel: 2.8, speed: 1.0 }, W / 2, 7.9, D / 2);
    cr.kit.add(chamferBox(W - 4.4, .55, 1.0, .08), { ...c.kinds.trim });
    cr.kit.add(new THREE.CylinderGeometry(.06, .06, 1.8, 8), { ...c.kinds.chrome, at: [0, -1.1, 0] });
    cr.kit.add(lathe([[.48, 0], [.72, .2], [.8, .85], [.86, 1.02], [.72, 1.08]], 18), { ...c.kinds.rust, at: [0, -2.9, 0] });
    cr.kit.add(new THREE.CylinderGeometry(.72, .72, .06, 18), { color: gl, glow: 2.0, at: [0, -1.9, 0] });
    // Twin towering kiln chimneys (12.2 m) + roof molten crucible + booth
    smokestack(c, W - 2.65, 4.2, 2.5, .75, 8.0, gl);
    smokestack(c, W - 2.65, 4.2, D - 2.5, .65, 6.8, gl);
    booth(c, 2.65, 8.8, D / 2, 2.1, 1.5, 2.6);
    pipeRunV(c, 1.5, .5, D - .5, 5.2, .18);
    pipeRunV(c, W - 1.5, .5, D - .5, 4.8, .18);
    beacon(c, 2.65, 10.3, D / 2, 1.5, gl);
    tunnelSignature(c, foundryGrind.at(-1), 1.6);
  }, { blurb: '12×10 m Steel Mill: INGOT + SCRAP + HEAT → STEEL. Four 10 m grind rails & traveling molten crane.', labelY: 12.8, labelW: 5.8 }),

  drawer: machine('Wire Draw Mill', 'drawer', 5, 4, '#2fbfa5', drawerTerrain, drawerGrind, hallZone(5, 4), c => {
    const W = c.w, D = c.d;
    wingFacade(c, 0, .3, D - .3, 0, 3.6, -1);
    wingFacade(c, 2.4, .3, D - .3, .22, 3.6, 1);
    wingFacade(c, W - 2.2, .3, D - .3, 1.1, 4.0, -1);
    wingFacade(c, W, .3, D - .3, 0, 4.0, 1);
    for (const v of [1.0, D - 1.0]) {
      col(c, 1.2, v, 3.6, 7.2, .54);
      col(c, W - 1.1, v, 4.0, 7.2, .54);
      portalBridge(c, .2, W - .2, v, 6.9, 1.0, .85, 'WIRE DRAW MILL');
    }
    cbox(c, W - .6, .48, D - 1.4, W / 2, 7.45, D / 2, 'metal', .1);
    // Giant spinning copper pay-off reel & capstan drums
    const reel = rotor(c, 'bigReel', W / 2, 5.2, .45, 1.35, 'z', 'trim', 'accent');
    reel.kit.add(new THREE.TorusGeometry(.95, .24, 8, 28), { ...c.kinds.copper, at: [0, 0, -.08] });
    const cap = mover(c, 'capstan', { kind: 'rotate', axis: 'y', speed: 3.5, idle: 0 }, 1.2, 7.7, D / 2);
    [[1.05, .45, 'accent'], [.85, .45, 'trim'], [.65, .45, 'copper']].forEach(([r, h, k], i) => {
      cap.kit.add(new THREE.CylinderGeometry(r, r, h, 20), { ...kindOf(c, k), at: [0, h / 2 + i * h, 0] });
    });
    // Giant overhead copper wire drum + glowing copper runs
    tube(c, .75, 2.6, W - 1.8, 8.65, D / 2, 'z', 'copper');
    for (const dz of [-1.35, 1.35]) tube(c, .95, .12, W - 1.8, 8.65, D / 2 + dz, 'z', 'trim');
    booth(c, 1.4, 7.7, 1.6, 1.9, 1.35, 1.6);
    beacon(c, W - 1.1, 7.7, 1.0, 1.8, DG.cyan);
    tunnelSignature(c, drawerGrind.at(-1), 1.4);
  }, { blurb: '10×8 m Wire Mill: COPPER + PRESSURE + HEAT → WIRE. Triple 8 m copper & rail lines.', labelY: 10.6, labelW: 5.4 }),

  lathe: machine('Bearing Works', 'lathe', 6, 4, '#6a72d8', latheTerrain, latheGrind, hallZone(6, 4), c => {
    const W = c.w, D = c.d;
    wingFacade(c, 0, .2, D - .2, 0, 4.2, -1);
    wingFacade(c, 2.7, .2, D - .2, .7, 4.2, 1);
    wingFacade(c, W - 2.7, .2, D - .2, .7, 4.2, -1);
    wingFacade(c, W, .2, D - .2, 0, 4.2, 1);
    for (const v of [1.0, D - 1.0]) {
      col(c, 1.35, v, 4.2, 7.6, .6);
      col(c, W - 1.35, v, 4.2, 7.6, .6);
      portalBridge(c, .2, W - .2, v, 7.4, 1.05, .95, 'BEARING WORKS');
    }
    cbox(c, W - .8, .55, D - 1.4, W / 2, 7.95, D / 2, 'metal', .12);
    // Monumental spinning cutaway ball-bearing emblem overlooking the plaza!
    const br = mover(c, 'bearing', { kind: 'rotate', axis: 'z', speed: 2.4, idle: 0 }, W / 2, 5.2, .45);
    br.kit.add(new THREE.TorusGeometry(1.65, .24, 8, 32), { ...c.kinds.chrome });
    br.kit.add(new THREE.TorusGeometry(.88, .2, 8, 28), { ...c.kinds.accent });
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; br.kit.add(new THREE.SphereGeometry(.28, 12, 8), { ...c.kinds.trim, at: [Math.cos(a) * 1.26, Math.sin(a) * 1.26, 0] }); }
    glowGeo(c, new THREE.TorusGeometry(1.92, .05, 6, 40), W / 2, 5.2, .25, c.kinds.glowc.color);
    // Overhead giant rotating workpiece + stroking tool carriage
    const ch = rotor(c, 'chuck', 2.8, 5.2, D / 2, .85, 'x', 'trim', 'accent');
    void ch;
    tube(c, .26, W - 5.6, W / 2, 5.2, D / 2, 'x', 'rivets');
    const car = mover(c, 'carriage', { kind: 'stroke', axis: 'x', travel: 2.2, speed: 2.6 }, W / 2, 4.4, D / 2);
    car.kit.add(chamferBox(1.2, .4, .8, .08), { ...c.kinds.trim });
    car.kit.add(new THREE.BoxGeometry(.4, .55, .4), { ...c.kinds.accent, at: [0, .45, 0] });
    for (const [u, sp] of [[2.0, 1], [W - 2.0, -1]]) {
      const g = rotor(c, `gear${u}`, u, 9.2, 1.1, .95, 'z', 'trim', 'accent'); g.g.userData.machineMotion.speed = 4.2 * sp;
    }
    booth(c, W - 1.5, 8.25, D / 2, 2.0, 1.45, 2.2);
    beacon(c, 1.35, 8.25, 1.0, 2.0, c.kinds.glowc.color);
    tunnelSignature(c, latheGrind.at(-1), 1.6);
  }, { blurb: '12×8 m Machining Hall: STEEL + GEAR + SPIN → BEARING. Twin 8 m precision rails over a wide bed.', labelY: 11.4, labelW: 5.8 }),

  winder: machine('Motor & Coil Plant', 'winder', 5, 5, '#8fbf4a', winderTerrain, winderGrind, hallZone(5, 5), c => {
    const W = c.w, D = c.d, gl = c.kinds.trim.color;
    wingFacade(c, 0, .3, D - .3, 0, 4.0, -1);
    wingFacade(c, 2.2, .3, D - .3, 0, 4.0, 1);
    wingFacade(c, W - 2.2, .3, D - .3, 0, 4.2, -1);
    wingFacade(c, W, .3, D - .3, 0, 4.2, 1);
    for (const [u, v] of coil.filter((_, k) => k % 5 === 0)) tube(c, .08, 1.22, u, .61, v, 'y', 'copper');
    for (const v of [1.2, D - 1.2]) {
      col(c, 1.1, v, 4.0, 7.6, .58);
      col(c, W - 1.1, v, 4.2, 7.6, .58);
      portalBridge(c, .2, W - .2, v, 7.4, 1.05, .9, 'MOTOR WORKS');
    }
    // Giant overhead spinning stator drum with copper windings
    const mo = mover(c, 'stator', { kind: 'rotate', axis: 'x', speed: 4, idle: 0 }, W / 2, 5.4, D / 2);
    mo.kit.add(new THREE.CylinderGeometry(1.15, 1.15, 4.0, 24), { ...c.kinds.accent, rot: AXIS_ROT.x });
    for (const x of [-1.6, -.8, 0, .8, 1.6]) mo.kit.add(new THREE.TorusGeometry(1.18, .1, 6, 24), { ...c.kinds.trim, at: [x, 0, 0], rot: [0, Math.PI / 2, 0] });
    mo.kit.add(helix(1.26, 9, 3.0, .07), { ...c.kinds.copper, rot: [0, 0, Math.PI / 2] });
    for (const u of [3.0, W - 3.0]) glowGeo(c, new THREE.TorusGeometry(1.38, .07, 6, 28), u, 5.4, D / 2, gl, [0, Math.PI / 2, 0]);
    // Towering 11.4 m Tesla induction coil spire on left wing
    const tu = 1.1, tv = D / 2;
    tube(c, .16, 6.2, tu, 7.1, tv, 'y', 'chrome');
    part(c, helix(.58, 7, 3.6, .08), tu, 6.8, tv, 'copper');
    for (let k = 0; k < 4; k++) glowGeo(c, new THREE.TorusGeometry(.82 - k * .12, .08, 8, 24), tu, 8.4 + k * .58, tv, gl, [Math.PI / 2, 0, 0]);
    glowGeo(c, new THREE.SphereGeometry(.42, 12, 8), tu, 10.9, tv, c.kinds.glowc.color);
    booth(c, W - 1.1, 7.9, D / 2, 1.9, 1.5, 2.4);
    beacon(c, W - 1.1, 9.4, D / 2, 1.6, c.kinds.glowc.color);
    tunnelSignature(c, winderGrind.at(-1), 1.2);
  }, { blurb: '10×10 m Powerworks: WIRE + GEAR + LIFT → MOTOR. Sweeping copper coil pipe & twin 10 m rails.', labelY: 12.0, labelW: 5.4 }),

  assembler: machine('Truck Assembly Plant', 'assembler', 6, 5, '#3a6ad8', assemblyTerrain, assemblyGrind, hallZone(6, 5), c => {
    const W = c.w, D = c.d, gl = c.kinds.glowc.color;
    wingFacade(c, 0, .5, D - .5, 0, 4.6, -1);
    wingFacade(c, 2.2, .5, D - .5, 1.05, 4.6, 1);
    wingFacade(c, W - 2.2, .5, D - .5, 1.05, 4.6, -1);
    wingFacade(c, W, .5, D - .5, 0, 4.6, 1);
    rollerBank(c, 4.0, 5.05, 2.0, D - 2.0, 1.05);
    rollerBank(c, W - 5.05, W - 4.0, 2.0, D - 2.0, 1.05);
    tunnelSignature(c, assemblyGrind.at(-1), 1.5);
    // Monumental 4-bay steel megahall superstructure (up to 12.6 m!)
    for (const v of [1.2, D / 2, D - 1.2]) {
      col(c, 1.1, v, 4.6, 8.8, .66);
      col(c, W - 1.1, v, 4.6, 8.8, .66);
    }
    for (const v of [1.2, D - 1.2]) {
      portalBridge(c, .2, W - .2, v, 8.4, 1.25, 1.1, 'TRUCK ASSEMBLY');
      truss(c, 1.5, W - 1.5, v, 7.2, .85);
    }
    for (const u of [1.1, W - 1.1]) cbox(c, .7, .75, D - 1.8, u, 9.0, D / 2, 'rust', .08);
    // Traveling gantry crusher + 4 sweeping robotic welder arms
    const trolley = mover(c, 'trolley', { kind: 'stroke', axis: 'x', travel: 2.2, speed: 1.2 }, W / 2, 8.1, D / 2);
    trolley.kit.add(chamferBox(2.8, .38, 1.4, .08), { ...c.kinds.trim });
    const crusher = mover(c, 'crusher', { kind: 'stroke', axis: 'y', travel: -.45, speed: 5.5 }, 0, -.35, 0, trolley.g);
    crusher.kit.add(chamferBox(2.4, .45, 1.0, .08), { ...c.kinds.accent, at: [0, -.35, 0] });
    for (const [u, v, s] of [[1.1, 2.8, 1], [1.1, D - 2.8, 1], [W - 1.1, 2.8, -1], [W - 1.1, D - 2.8, -1]]) {
      const arm = mover(c, `arm_${u}_${v}`, { kind: 'rotate', axis: 'y', speed: 1.4 * s, idle: 0 }, u, 4.7, v);
      arm.kit.add(new THREE.CylinderGeometry(.32, .38, .45, 14), { ...c.kinds.accent, at: [0, .22, 0] });
      const up = new THREE.BoxGeometry(.26, 1.5, .26); up.rotateZ(-s * .55); arm.kit.add(up, { ...c.kinds.trim, at: [s * .4, 1.1, 0] });
      const fore = new THREE.BoxGeometry(.2, 1.15, .2); fore.rotateZ(-s * 2.1); arm.kit.add(fore, { ...c.kinds.accent, at: [s * 1.25, 1.35, 0] });
      arm.kit.add(new THREE.ConeGeometry(.1, .28, 8), { color: DG.warm, glow: 2.2, at: [s * 1.75, 1.05, 0], rot: [Math.PI, 0, 0] });
    }
    // Giant interlocking twin roof gears + rotating Holographic Truck centerpiece (12.6 m!)
    for (const [u, sp] of [[2.2, 1], [W - 2.2, -1]]) {
      const g = rotor(c, `gear${u}`, u, 10.4, 1.2, 1.25, 'z', 'trim', 'accent'); g.g.userData.machineMotion.speed = 3.8 * sp;
    }
    const holo = mover(c, 'hologram', { kind: 'rotate', axis: 'y', speed: 1.1, idle: .45 }, W / 2, 10.4, D / 2);
    const H = { color: DG.cyan, glow: 2.2 };
    holo.kit.add(new THREE.BoxGeometry(2.6, .3, 1.05), { ...H, at: [0, .35, 0] });
    holo.kit.add(new THREE.BoxGeometry(.95, .75, .98), { ...H, at: [.85, .88, 0] });
    for (const x of [-.85, .85]) for (const z of [-.55, .55]) holo.kit.add(new THREE.CylinderGeometry(.3, .3, .18, 12), { color: DG.warm, glow: 2.2, at: [x, 0, z], rot: [Math.PI / 2, 0, 0] });
    holo.kit.add(new THREE.CylinderGeometry(1.75, 1.75, .06, 28), { ...H, at: [0, -.32, 0] });
    booth(c, 1.1, 9.38, D / 2, 1.9, 1.5, 2.6);
    beacon(c, W - 1.1, 9.38, 1.2, 2.2, gl);
    beacon(c, 1.1, 10.88, D / 2, 1.6, DG.cyan);

  }, { blurb: '12×10 m Flagship Megahall: STEEL + BEARING + 4 energies → TRUCK. Four 10 m assembly rails & ledges.', labelY: 13.2, labelW: 6.0 }),

  railBooster: {
    name: 'Motor Booster', fw: 3, fd: 1, color: 0x28c8f0, category: 'factory', booster: true,
    terrain: boosterTerrain, height: (u, v) => terrainHeight(boosterTerrain, u, v),
    grind: [path([[.2, BOOST_RAIL_V, BOOST_RAIL_Y], [BOOST_W - .2, BOOST_RAIL_V, BOOST_RAIL_Y]], 'rail')],
    boostZone: { u0: 0, u1: BOOST_W, v0: .1, v1: 1.35, y0: -.2, y1: 1.4 },
    get zone() { return this.boostZone; },
    boostDir: [1, 0], labelY: 2.4, labelW: 3.8,
    blurb: '6 m motor-powered speed strip + full-length grind rail. Rockets skaters and Ghosts to full throttle.',
    build() {
      let ctx;
      const root = buildMachine({ ...this, terrain: [] }, c => {
        ctx = c;
        surfaceMesh(c, boosterTerrain[0]);
        for (const v of [.12, 1.28]) hazard(c, BOOST_W / 2, BOOST_PLATE + .01, v, BOOST_W - .2, .02, .1);
        for (const u of [.2, BOOST_W - .2]) glow(c, 'indicator', u, BOOST_PLATE + .05, .7, .12, .06, .95);
        surfaceMesh(c, boosterTerrain[1]);
        tube(c, .16, BOOST_W - 2.6, BOOST_W / 2, .72, 1.86, 'x', 'chrome');
        const fins = nextInkId();
        for (let k = 0; k < 9; k++) box(c, .1, .34, .34, 1.55 + k * .36, .72, 1.86, 'trim', { ink: fins });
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
