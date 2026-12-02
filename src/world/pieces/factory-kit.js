// Shared factory-hall helpers (split out of factory.js so each hall can live in its own module).
import * as THREE from 'three';
import { CELL, LEDGE_Y, RAIL_Y, ITEMS } from '../../config.js';
import { neon, toon } from '../../render/toon.js';
import { Kit, packKit, kitMaterial, kitGlowMaterial, nextInkId, chamferBox, tiers, lathe, sweep, helix, iBeam, trapezoid, extrude, bladeRing } from './geometry.js';


export const INK = '#1b2038', CHROME = '#aab8ca';
export const GUN = '#2c384b', GUN_DEEP = '#1e2736', GUN_LIGHT = '#394860', HAZARD_AMBER = '#ffbf1f';
export const CREAM = GUN;
export const DG = { white: GUN, grey: GUN_LIGHT, navy: GUN_DEEP, coral: '#f06438', amber: HAZARD_AMBER, cyan: '#28d8ff', warm: '#ff9f2e' };
export const signAtlases = new Map();

export const PALETTES = {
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

export function canvas2d(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}
export function canvasTex(c, wrap = false) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export const texCache = new Map();
export const cachedTex = (key, fn) => { if (!texCache.has(key)) texCache.set(key, fn()); return texCache.get(key); };
export const luma = hex => { const c = new THREE.Color(hex); return .299 * c.r + .587 * c.g + .114 * c.b; };

export function plateTexture(text, color, accent) {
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

export function chevronTexture(colors, count = 3) {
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
export const glowMats = new Map();
export function glowDecal(colors, count, intensity = 1.35) {
  const key = `${colors.join(',')}:${count}:${intensity}`;
  if (!glowMats.has(key)) {
    const m = new THREE.MeshBasicMaterial({ map: chevronTexture(colors, count), transparent: true, depthWrite: false, toneMapped: false });
    m.color.setScalar(intensity); glowMats.set(key, m);
  }
  return glowMats.get(key);
}

export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const path = (pts, kind = 'rail') => ({ pts, kind });
export const slab = (u0, v0, u1, v1, h, kind = 'metal') => ({ rect: [u0, v0, u1, v1], profile: [[v0, h], [v1, h]], kind });
export const bank = (u0, v0, u1, v1, profile, kind = 'metal') => ({ rect: [u0, v0, u1, v1], profile, kind });
export function top(surface, v) {
  const p = surface.profile;
  for (let k = 1; k < p.length; k++) if (v <= p[k][0]) {
    const t = clamp((v - p[k - 1][0]) / (p[k][0] - p[k - 1][0]), 0, 1);
    return p[k - 1][1] + t * (p[k][1] - p[k - 1][1]);
  }
  return p.at(-1)[1];
}
export function terrainHeight(surfaces, u, v) {
  let h = 0;
  for (const s of surfaces) if (u >= s.rect[0] && v >= s.rect[1] && u <= s.rect[2] && v <= s.rect[3]) h = Math.max(h, top(s, v));
  return h;
}
export const hallZone = (fw, fd, y1 = 4.6) => ({ u0: -0.25, u1: fw * CELL + 0.25, v0: -0.25, v1: fd * CELL + 0.25, y0: -1, y1 });
export function machine(name, id, fw, fd, color, terrain, grind, zone, decorate, extra = {}) {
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
export const COPPER = '#e3904a', GLASS = '#bfe6f5';
export const kindCache = new Map();
export function kinds(id, fallback) {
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
export const kindOf = (c, kind) => (typeof kind === 'string' ? c.kinds[kind] : kind) ?? c.kinds.metal;
export const L = (c, u, y, v) => [u - c.w / 2, y, v - c.d / 2];
export const AXIS_ROT = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };

export function part(c, geo, u, y, v, kind = 'metal', o = {}) {
  const kit = o.kit ?? c.kit;
  return kit.add(geo, { ...kindOf(c, kind), ...o.k, ink: o.ink, at: o.local ? [u, y, v] : L(c, u, y, v), rot: o.rot });
}
export function box(c, w, h, d, u, y, v, kind = 'metal', o = {}) { return part(c, new THREE.BoxGeometry(w, h, d), u, y, v, kind, o); }
export function cbox(c, w, h, d, u, y, v, kind = 'metal', ch = .12, o = {}) { return part(c, chamferBox(w, h, d, ch), u, y, v, kind, o); }
export function tube(c, r, length, u, y, v, axis = 'y', kind = 'chrome', o = {}) {
  return part(c, new THREE.CylinderGeometry(r, r, length, o.seg ?? 14), u, y, v, kind, { ...o, rot: AXIS_ROT[axis] });
}
export function ring(c, r, t, u, y, v, axis = 'y', kind = 'ink', o = {}) {
  const rot = { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] }[axis];
  return part(c, new THREE.TorusGeometry(r, t, 6, 28), u, y, v, kind, { ...o, rot });
}
export function glow(c, name, u, y, v, w, h, d = .04, color = c.color) {
  c.glowKit.add(new THREE.BoxGeometry(w, h, d), { color, glow: 1, at: L(c, u, y, v) });
}
export function glowGeo(c, geo, u, y, v, color = c.color, rot) { c.glowKit.add(geo, { color, glow: 1, at: L(c, u, y, v), rot }); }
export function mover(c, name, motion, u, y, v, parent = c.root) {
  const g = new THREE.Group(); g.position.set(...(parent === c.root ? L(c, u, y, v) : [u, y, v])); parent.add(g);
  if (motion.kind === 'stroke') motion.base = g.position[motion.axis];
  g.name = name; g.userData.machineMotion = motion;
  const m = { g, kit: new Kit() }; c.movers.push(m); return m;
}
export function rotor(c, name, u, y, v, radius, axis = 'z', kind = 'chrome', spokeKind = 'chrome', blades = 0) {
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
export function hazard(c, u, y, v, w, h = .16, d = .05) { return box(c, w, h, d, u, y, v, 'hazard'); }
export function sign(c, text, u, y, v, w, accent = false, rotY = 0) {
  const texture = plateTexture(text, c.color, accent);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, w / 4, .04), new THREE.MeshBasicMaterial({ map: texture }));
  m.position.set(...L(c, u, y, v)); m.rotation.y = rotY; c.root.add(m);
  m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = true; return m;
}
export const flat = m => { m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = false; };

/** Structural riveted steel column with amber collar bands. */
export function col(c, u, v, y0, y1, w = .52, d = w, kind = 'rust') {
  const id = nextInkId();
  cbox(c, w, y1 - y0, d, u, (y0 + y1) / 2, v, kind, .07, { ink: id });
  for (let y = y0 + .7; y < y1 - .4; y += 1.4) box(c, w + .08, .12, d + .08, u, y, v, 'trim', { ink: id });
}

/** Open-web Warren truss spanning u0..u1 at depth v, centre height y. */
export function truss(c, u0, u1, v, y, h, kind = 'trim') {
  const id = nextInkId(), n = Math.max(3, Math.round((u1 - u0) / h)), seg = (u1 - u0) / n, len = Math.hypot(seg, h), ang = Math.atan2(h, seg);
  box(c, u1 - u0, .16, .22, (u0 + u1) / 2, y + h / 2, v, kind, { ink: id });
  box(c, u1 - u0, .16, .22, (u0 + u1) / 2, y - h / 2, v, kind, { ink: id });
  for (let i = 0; i < n; i++) box(c, len, .09, .12, u0 + seg * (i + .5), y, v, 'rust', { ink: id, rot: [0, 0, (i % 2 ? -1 : 1) * ang] });
}

/** Industrial control booth with glowing cyan observation windows on front and back. */
export function booth(c, u, y, v, w = 2.0, h = 1.5, d = 1.6) {
  cbox(c, w, h, d, u, y + h / 2, v, 'metal', .12);
  box(c, w + .14, .16, d + .14, u, y + h + .08, v, 'accent');
  for (const s of [-1, 1]) {
    box(c, w * .82, h * .5, .06, u, y + h * .58, v + s * (d / 2 + .01), 'ink');
    glow(c, 'booth', u, y + h * .58, v + s * (d / 2 + .05), w * .72, h * .38, .03, DG.cyan);
  }
}

/** Illuminated beacon tower mast. */
export function beacon(c, u, y, v, h, color = DG.warm) {
  tube(c, .09, h, u, y + h / 2, v, 'y', 'ink');
  cbox(c, .48, .18, .48, u, y + h, v, 'rust', .05);
  glowGeo(c, new THREE.SphereGeometry(.28, 12, 8), u, y + h + .28, v, color);
  tube(c, .06, .45, u, y + h + .68, v, 'y', 'chrome');
}

/** Tapered industrial refractory smokestack with amber collars and glowing rim. */
export function smokestack(c, u, y0, v, rBase, h, glowCol) {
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
export function visualRailV(c, u, v0, v1, y, yFloor = 0, kind = 'chrome') {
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
export function pipeRunV(c, u, v0, v1, y, r = .14) {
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
export const BELT_TILE = 1.0; // metres of belt per texture repeat (two chevrons per tile)
export const SIG_ABOVE = RAIL_Y; // center rail grind height above the tunnel floor (matches placed rails)
export const sigColor = hex => { const k = new THREE.Color(hex), hsl = {}; k.getHSL(hsl); return '#' + k.setHSL(hsl.h, Math.min(1, hsl.s * 1.08 + .04), Math.max(hsl.l, .58)).getHexString(); };

/** Piecewise-linear floor profile [[v, h]] along a lane at `u`, from the hall's own terrain. */
export function profileAlong(terrain, u, v0, v1) {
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
export const centerRail = (terrain, u, d, inset = .2) => path(profileAlong(terrain, u, inset, d - inset).map(([v, h]) => [u, v, h + SIG_ABOVE]), 'rail');

export function beltTexture(a, b) {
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

export const _sq = new THREE.Quaternion(), _sv = new THREE.Vector3(), _sd = new THREE.Vector3(), _ss = new THREE.Vector3(1, 1, 1);
export const Y_UP = new THREE.Vector3(0, 1, 0), Z_FWD = new THREE.Vector3(0, 0, 1);
/** Transform that centres `geo` between local points a,b with its `axis` along b-a. */
export function spanMatrix(c, a, b, axis, drop = 0) {
  const pa = L(c, a[0], a[2] - drop, a[1]), pb = L(c, b[0], b[2] - drop, b[1]);
  _sd.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]); const len = _sd.length(); _sd.normalize();
  _sq.setFromUnitVectors(axis, _sd); _sv.set((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2);
  return { m: new THREE.Matrix4().compose(_sv, _sq, _ss), len };
}
export const pathLength = pts => pts.reduce((s, q, k) => s + (k ? Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1], q[2] - pts[k - 1][2]) : 0), 0);
export function pointAt(pts, s) {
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
export function signatureRail(c, pts, { brace = 0, floor = () => 0, color = c.sig, along = 'v' } = {}) {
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
export function conveyorBelt(c, pts, width, { colors = [c.sig, c.sig], idle = .55, busy = 2.6, glowIdle = 1.25, glowBusy = 2.0, curbs = true, lift = .022 } = {}) {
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
export function tunnelSignature(c, rail, width, terrain = c.def.terrain) {
  const u = rail.pts[0][0];
  conveyorBelt(c, profileAlong(terrain, u, .05, c.d - .05).map(([v, h]) => [u, v, h]), width);
  signatureRail(c, rail.pts, { brace: width / 2 + .1, floor: (uu, v) => terrainHeight(terrain, uu, v) });
}

// ---------------------------------------------------------------------------------------------
// TRICK HALL KIT — each hall's skate obstacle matches the trick its recipe needs to deposit:
// grind = center rail · manual = wide conveyor runway · flip = kicker-to-landing gap over a pit
// · grab = vert quarter-pipe bay · combo = open-roof bowl + center spine.
// ---------------------------------------------------------------------------------------------
/** Smooth skateable height field over [u0,u1]×[v0,v1] (local m) with skirts to y = 0. `us`/`vs` = sample lists. */
export function fieldSurface(c, fn, us, vs, kind = 'metal', { skirts = true } = {}) {
  const pos = [], idx = [], col = us.length;
  for (const v of vs) for (const u of us) pos.push(u - c.w / 2, fn(u, v), v - c.d / 2);
  for (let iv = 0; iv < vs.length - 1; iv++) for (let iu = 0; iu < us.length - 1; iu++) {
    const a = iv * col + iu, b = a + 1, d = a + col, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  if (skirts) {
    const edge = (list) => {
      for (let k = 0; k < list.length - 1; k++) {
        const a = list[k], b = list[k + 1], i = pos.length / 3;
        pos.push(pos[a * 3], 0, pos[a * 3 + 2], pos[b * 3], 0, pos[b * 3 + 2]);
        idx.push(a, i, b, b, i, i + 1);
      }
    };
    const nu = us.length - 1, nv = vs.length - 1, at = (iu, iv) => iv * col + iu;
    edge(Array.from({ length: nu + 1 }, (_, k) => at(k, 0)));
    edge(Array.from({ length: nv + 1 }, (_, k) => at(nu, k)));
    edge(Array.from({ length: nu + 1 }, (_, k) => at(nu - k, nv)));
    edge(Array.from({ length: nv + 1 }, (_, k) => at(0, nv - k)));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  c.kit.add(geo, { ...kindOf(c, kind) });
}
export const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, k) => a + (b - a) * k / n);

/** Manual hall signature: wide animated chevron runway on the raised deck + glowing pressure curbs. */
export function manualRunway(c, terrain, u, width) {
  conveyorBelt(c, profileAlong(terrain, u, .05, c.d - .05).map(([v, h]) => [u, v, h]), width,
    { colors: [HAZARD_AMBER, c.sig], idle: .7, busy: 2.4, glowIdle: 1.4, glowBusy: 2.1 });
  const deck = profileAlong(terrain, u, .05, c.d - .05), top = Math.max(...deck.map(q => q[1]));
  const flatV = deck.filter(q => q[1] >= top - 1e-3).map(q => q[0]), v0 = Math.min(...flatV), v1 = Math.max(...flatV);
  for (const s of [-1, 1]) {
    const e = u + s * (width / 2 + .28);
    // Pressure curb: bright amber light bar + gunmetal plinth framing the runway deck.
    box(c, .2, .14, v1 - v0, e, top + .07, (v0 + v1) / 2, 'rust');
    glow(c, 'pressureCurb', e, top + .16, (v0 + v1) / 2, .1, .05, v1 - v0 - .2, HAZARD_AMBER);
    for (let v = v0 + .6; v < v1 - .3; v += 1.4) glow(c, 'curbStud', e + s * .12, top + .08, v, .04, .08, .5, c.sig);
  }
  // Painted MANUAL arrows at both runway mouths.
  const arrows = glowDecal([HAZARD_AMBER, c.sig], 3, 1.6);
  for (const [v, ry] of [[v0 + .5, 0], [v1 - .5, Math.PI]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width * .7, .9), arrows);
    m.position.set(...L(c, u, top + .03, v)); m.rotation.set(-Math.PI / 2, 0, ry + Math.PI / 2); flat(m); c.root.add(m);
  }
}

// Flip-gap profile along v: kicker → glowing pit → landing bank, mirrored so the gap works both ways.
export const GAP_LIP = 1.05, GAP_SPAN = 3.2, GAP_TOE = .15, GAP_FACE = .14;
export function gapProfile(D) {
  const lipA = D / 2 - GAP_SPAN / 2, run = lipA - GAP_TOE, half = [[0, 0], [GAP_TOE, 0]];
  for (let k = 1; k <= 14; k++) { const t = k / 14; half.push([GAP_TOE + run * t, GAP_LIP * Math.pow(t, 1.6)]); }
  half.push([lipA + GAP_FACE, 0]);
  return [...half, ...half.slice().reverse().map(([v, h]) => [D - v, h])].map(([v, h]) => [+v.toFixed(4), h]);
}
/** Flip hall signature: kicker/landing gap over a lit pit, side exit lanes with belts, target arch overhead. */
export function flipGap(c, u0, u1, lanes, [t0, t1]) {
  const D = c.d, mid = D / 2, lipA = mid - GAP_SPAN / 2, lipB = mid + GAP_SPAN / 2, uc = (u0 + u1) / 2, w = u1 - u0;
  // Lit pit: dark liner, glowing grid + lip edges ("coping" light bars on both kicker lips).
  box(c, w - .1, .02, GAP_SPAN - 2 * GAP_FACE - .06, uc, .011, mid, 'ink');
  for (const v of [lipA + .5, mid, lipB - .5]) glow(c, 'pitGrid', uc, .03, v, w - .5, .02, .06, c.sig);
  for (const du of [-w / 4, w / 4]) glow(c, 'pitGrid', uc + du, .03, mid, .06, .02, GAP_SPAN - .6, c.sig);
  for (const v of [lipA, lipB]) {
    glow(c, 'lipEdge', uc, GAP_LIP + .02, v, w - .1, .05, .1, HAZARD_AMBER);
    tube(c, .06, w - .1, uc, GAP_LIP, v + (v < mid ? -.04 : .04), 'x', 'chrome');
    glow(c, 'pitWall', uc, GAP_LIP * .5, v + (v < mid ? .09 : -.09), w - .4, .06, .02, c.sig);
  }
  // Exit lanes beside the gap: flat floor belts so a slow roll-in is never trapped in the pit.
  for (const [lu, lw] of lanes) conveyorBelt(c, [[lu, .05, 0], [lu, D - .05, 0]], lw, { colors: [c.sig, HAZARD_AMBER], idle: .9, busy: 2.6, glowIdle: 1.2, curbs: false });
  // Flip-Gap target arch + hanging chevrons, well above the jump.
  const r = (t1 - t0) / 2 - .22, ac = (t0 + t1) / 2;
  glowGeo(c, new THREE.TorusGeometry(r, .09, 6, 40, Math.PI), ac, 2.3, mid, c.sig);
  part(c, new THREE.TorusGeometry(r + .16, .07, 6, 40, Math.PI), ac, 2.3, mid, 'trim');
  for (const s of [-1, 1]) {
    tube(c, .11, 2.3, ac + s * (r + .08), 1.15, mid, 'y', 'rust');
    box(c, .3, .1, .3, ac + s * (r + .08), .05, mid, 'ink');
  }
  const target = glowDecal([c.sig, HAZARD_AMBER], 3, 1.7);
  for (const [dv, ry] of [[-.06, Math.PI], [.06, 0]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .5), target);
    m.position.set(...L(c, ac, 2.3 + r - .55, mid + dv)); m.rotation.set(0, ry, -Math.PI / 2); flat(m); c.root.add(m);
  }
}

/** Monumental factory portal arch spanning across the drive-through hall with front + back signage. */
export function portalBridge(c, u0, u1, v, yBeam, hBeam, dBeam, title) {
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
export function wingFacade(c, u, v0, v1, y0, y1, side = 1) {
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

export function rollerBank(c, u0, u1, v0, v1, y) {
  const positions = [];
  for (let v = v0; v <= v1 + .01; v += .5) positions.push([(u0 + u1) / 2 - c.w / 2, y - .1, v - c.d / 2]);
  const geometry = packKit(new THREE.CylinderGeometry(.11, .11, u1 - u0, 14).rotateZ(Math.PI / 2), { ...c.kinds.chrome, ink: nextInkId() });
  const bankMesh = new THREE.InstancedMesh(geometry, kitMaterial(), positions.length), matrix = new THREE.Matrix4();
  positions.forEach((p, k) => bankMesh.setMatrixAt(k, matrix.makeTranslation(...p)));
  bankMesh.castShadow = bankMesh.receiveShadow = true; bankMesh.userData.noOutline = true;
  bankMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); c.root.add(bankMesh);
  bankMesh.name = 'roller'; bankMesh.userData.machineMotion = { kind: 'rollers', positions, angle: 0, speed: 6 };
}

export function surfaceMesh(c, surface) {
  if (surface.hidden) return; // physics-only surface (bespoke geometry draws it)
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

export function atlasSigns(root) {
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

export function buildMachine(def, decorate) {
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


export function haloTexture() {
  return cachedTex('halo:soft', () => {
    const { c, g } = canvas2d(128, 128), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(.4, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return canvasTex(c);
  });
}
export const RUNWAY_DECK = .3, RUNWAY_RAMP = 1.3, RUNWAY_BELT = 2.5;
