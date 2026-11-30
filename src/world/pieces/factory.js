// Industrial machines: the same solid profiles drive meshes and skate heights.
// u/v are local world units; machine zones remain independent of the solid terrain.
// Look: clean white/cream retro-futurist enamel housings, each with one bold signature accent
// and a unique sculptural crown above the skate volume (top-40% silhouette rule).
import * as THREE from 'three';
import { CELL, LEDGE_Y, ITEMS } from '../../config.js';
import { neon, toon } from '../../render/toon.js';
import { Kit, packKit, kitMaterial, kitGlowMaterial, nextInkId, chamferBox, tiers, lathe, sweep, helix, iBeam, trapezoid, extrude, bladeRing } from './geometry.js';

const PILLAR = 1.35, GATE_H = 3.7;
const INK = '#1b1230', CREAM = '#f4f1ea', CHROME = '#d5dde9';
const signAtlases = new Map();

// Per-machine palette. Terrain/decor `kind` strings resolve through it:
//   metal → enamel body, corrugated → seamed white panels, rust → signature frame,
//   accent / trim / chrome / ink → explicit detail colours, hazard → signature stripes.
const PALETTES = {
  smelter: { accent: '#ff6a3d', trim: '#ffd624', glow: '#ffa526' },
  press: { accent: '#ffd624', frame: '#2a1f55', trim: '#2a1f55' },
  mill: { accent: '#18d8ff', trim: '#ffffff' },
  ship: { accent: '#18d8ff', trim: '#ffd624', stripe: ['#ffd624', '#ff3b7f'] },
  foundry: { accent: '#ff2d6f', trim: '#eef3fb', glow: '#ff7a3a' },
  drawer: { accent: '#3ee0b0', trim: '#e9a23b' },
  lathe: { accent: '#8a4bff', trim: '#eef2f8' },
  winder: { accent: '#a6f226', trim: '#18d8ff' },
  assembler: { accent: '#2e6bff', trim: '#ffc83a', stripe: ['#ffc83a', INK] },
  stash: { accent: '#3ee0b0', trim: '#ffd624', stripe: ['#ffd624', INK] },
  booster: { accent: '#18d8ff', trim: '#ffd624', stripe: ['#ffd624', INK] },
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

// Machine name plates: accent plates for titles, white plates with an accent tab otherwise.
function plateTexture(text, color, accent) {
  return cachedTex(`plate:${text}:${color}:${accent}`, () => {
    const { c, g } = canvas2d(256, 64);
    const bg = accent ? color : CREAM, fg = accent ? (luma(color) > .55 ? INK : '#ffffff') : INK;
    g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
    g.fillStyle = INK; g.fillRect(0, 0, 256, 5); g.fillRect(0, 59, 256, 5);
    if (accent) {
      g.fillStyle = fg === INK ? 'rgba(255,255,255,.55)' : 'rgba(27,18,48,.35)';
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
// Transparent chevron strip; colours alternate and each arrow gets an ink keyline.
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
const gateZone = () => ({ u0: PILLAR, u1: 3 * CELL - PILLAR, v0: -0.3, v1: CELL + 0.3, y0: -1, y1: GATE_H - 0.2 });
const laneZone = (u0, u1, d, y1 = 2.5) => ({ u0, u1, v0: -0.15, v1: d + 0.15, y0: -1, y1 });
function machine(name, id, fw, fd, color, terrain, grind, zone, decorate, extra = {}) {
  return {
    name, machine: id, fw, fd, color, category: 'factory', terrain, grind, zone,
    height: (u, v) => terrainHeight(terrain, u, v),
    build() { return buildMachine(this, decorate); },
    ...extra,
  };
}

// ---------------------------------------------------------------------------------------------
// Kit pipeline. Every static housing part is packed into ONE merged mesh on the shared kit cel
// material (palette colour + Surface-ID ink + trim tile per part); every animated glow of a
// machine is ONE mesh; each moving assembly is ONE mesh inside its pivot group.
// Draws per machine: body 1 + glow 1 + sign atlas 1 + moving groups (1 each) + floor arrows 1.
// ---------------------------------------------------------------------------------------------
const COPPER = '#e98a3b', GLASS = '#bfefff';
const kindCache = new Map();
function kinds(id, fallback) {
  if (kindCache.has(id)) return kindCache.get(id);
  const p = PALETTES[id] ?? { accent: fallback, trim: CHROME };
  const stripe = p.stripe ?? [p.accent, INK];
  const k = {
    metal: { color: CREAM }, corrugated: { color: '#fbfaf6', trim: 'panel', scale: 1 },
    rust: { color: p.frame ?? p.accent }, accent: { color: p.accent }, trim: { color: p.trim },
    chrome: { color: CHROME }, ink: { color: INK }, hazard: { color: stripe[0], trim: 'hazard', scale: .5 },
    louver: { color: '#eef1f8', trim: 'louver', scale: .5 }, grille: { color: CREAM, trim: 'grille', scale: .5 },
    tread: { color: '#dfe4ef', trim: 'tread', scale: .5 }, brick: { color: '#f3e9e2', trim: 'brick', scale: .5 },
    ribs: { color: CREAM, trim: 'ribs', scale: .5 }, rivets: { color: p.trim, trim: 'rivets', scale: .5 },
    copper: { color: COPPER }, glass: { color: GLASS, trim: 'glass', scale: .5 },
    glowc: { color: p.glow ?? p.accent, glow: 1.5 }, hub: { color: p.accent, glow: 1 },
  };
  kindCache.set(id, k); return k;
}
const kindOf = (c, kind) => (typeof kind === 'string' ? c.kinds[kind] : kind) ?? c.kinds.metal;
const L = (c, u, y, v) => [u - c.w / 2, y, v - c.d / 2];
const AXIS_ROT = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };

/** Add a geometry at local (u, y, v). `o.kit` targets a moving part's kit; `o.ink` shares an id. */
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
/** Animated glow (one merged mesh per machine; world.js pulses its emissiveIntensity). */
function glow(c, name, u, y, v, w, h, d = .04, color = c.color) {
  c.glowKit.add(new THREE.BoxGeometry(w, h, d), { color, glow: 1, at: L(c, u, y, v) });
}
function glowGeo(c, geo, u, y, v, color = c.color, rot) { c.glowKit.add(geo, { color, glow: 1, at: L(c, u, y, v), rot }); }
/** Pivot group for a moving assembly; parts go into `.kit` in the group's local space. */
function mover(c, name, motion, u, y, v, parent = c.root) {
  const g = new THREE.Group(); g.position.set(...(parent === c.root ? L(c, u, y, v) : [u, y, v])); parent.add(g);
  if (motion.kind === 'stroke') motion.base = g.position[motion.axis];
  g.name = name; g.userData.machineMotion = motion;
  const m = { g, kit: new Kit() }; c.movers.push(m); return m;
}
const lp = (m, extra = {}) => ({ kit: m.kit, local: true, ...extra });
function rotor(c, name, u, y, v, radius, axis = 'z', kind = 'chrome', spokeKind = 'chrome', blades = 0) {
  const m = mover(c, name, { kind: 'rotate', axis, speed: 5.2, idle: 0 }, u, y, v);
  const rot = AXIS_ROT[axis];
  m.kit.add(new THREE.CylinderGeometry(radius, radius, .2, 28), { ...kindOf(c, kind), rot });
  m.kit.add(new THREE.TorusGeometry(radius * .97, .06, 6, 28), { ...c.kinds.ink, rot: { x: [0, Math.PI / 2, 0], y: [Math.PI / 2, 0, 0], z: [0, 0, 0] }[axis] });
  if (blades) {
    const g = bladeRing(blades, radius * .25, radius * .92, radius * .38, .06, .5);
    g.translate(0, -.14, 0); m.kit.add(g, { ...kindOf(c, spokeKind), rot });
  } else {
    for (let k = 0; k < 6; k++) {
      const s = new THREE.BoxGeometry(radius * 1.65, .26, .1); s.rotateY(k * Math.PI / 3);
      m.kit.add(s, { ...kindOf(c, k % 2 ? spokeKind : 'trim'), rot });
    }
  }
  m.kit.add(new THREE.SphereGeometry(.16, 12, 8), { ...c.kinds.hub, at: [0, 0, 0] });
  return m;
}
function panel(c, u, y, v, w = .65, h = .6) {
  const id = box(c, w, h, .08, u, y, v, 'corrugated');
  box(c, w + .02, .08, .1, u, y + h / 2 - .04, v - .01, 'accent');
  box(c, w * .6, h * .42, .04, u, y - .06, v - .05, 'louver', { ink: id });
}
function hazard(c, u, y, v, w, h = .14, d = .035) { return box(c, w, h, d, u, y, v, 'hazard'); }
function sign(c, text, u, y, v, w, accent = false) {
  const texture = plateTexture(text, c.color, accent);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, w / 4, .025), new THREE.MeshBasicMaterial({ map: texture }));
  m.position.set(...L(c, u, y, v)); c.root.add(m);
  m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = true; return m;
}
function gauge(c, u, y, v) {
  tube(c, .2, .08, u, y, v, 'z', 'ink');
  const m = new THREE.Mesh(new THREE.CircleGeometry(.17, 24), new THREE.MeshBasicMaterial({ map: gaugeTexture(c.color) }));
  m.position.set(...L(c, u, y, v - .05)); c.root.add(m);
  m.rotation.y = Math.PI; m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = true;
}
function portal(c, y, u0, u1, v, title) {
  const id = cbox(c, u1 - u0, .26, .24, (u0 + u1) / 2, y, v, 'rust', .06);
  box(c, u1 - u0 + .04, .07, .28, (u0 + u1) / 2, y + .13, v, 'trim');
  box(c, u1 - u0 - .3, .06, .2, (u0 + u1) / 2, y - .14, v, 'grille', { ink: id });
  hazard(c, (u0 + u1) / 2, y - .03, v - .125, u1 - u0 - .08, .1);
  sign(c, title, (u0 + u1) / 2, y + .29, v - .13, Math.min(u1 - u0, 2.4), true);
  // Painted arrows on the floor make the feed route readable from both ends.
  const arrows = glowDecal([c.color], 3, 1.15);
  for (const z of [.18, c.d - .18]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.65, .16), arrows);
    m.position.set(...L(c, (u0 + u1) / 2, c.def.height((u0 + u1) / 2, z) + .012, z)); c.root.add(m);
    m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 2; m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = false;
  }
}
function rollerBank(c, u0, u1, v0, v1, y) {
  const positions = [];
  for (let v = v0; v <= v1 + .01; v += .42) positions.push([(u0 + u1) / 2 - c.w / 2, y - .1, v - c.d / 2]);
  const geometry = packKit(new THREE.CylinderGeometry(.1, .1, u1 - u0, 14).rotateZ(Math.PI / 2), { ...c.kinds.chrome, ink: nextInkId() });
  const bank = new THREE.InstancedMesh(geometry, kitMaterial(), positions.length), matrix = new THREE.Matrix4();
  positions.forEach((p, k) => bank.setMatrixAt(k, matrix.makeTranslation(...p)));
  bank.castShadow = bank.receiveShadow = true; bank.userData.noOutline = true;
  bank.instanceMatrix.setUsage(THREE.DynamicDrawUsage); c.root.add(bank);
  bank.name = 'roller'; bank.userData.machineMotion = { kind: 'rollers', positions, angle: 0, speed: 6 };
}
/** Hydraulic ram: static cylinder barrel + collar, moving rod + platen with bellows boot. */
function ram(c, name, u, y, v, w, d, travel, { rods = [0], barrel = 'accent', head = 'trim' } = {}) {
  for (const dx of rods) {
    tube(c, .17, .7, u + dx, y + .95, v, 'y', barrel);
    tube(c, .21, .1, u + dx, y + .62, v, 'y', 'chrome');
    tube(c, .21, .1, u + dx, y + 1.27, v, 'y', 'chrome');
  }
  const m = mover(c, name, { kind: 'stroke', axis: 'y', travel: -travel, speed: 6 }, u, y, v);
  m.kit.add(chamferBox(w, .28, d, .07), { ...kindOf(c, head) });
  m.kit.add(new THREE.BoxGeometry(w * .92, .1, .04), { ...c.kinds.hazard, at: [0, -.02, -d / 2 - .02] });
  for (const dx of rods) {
    m.kit.add(new THREE.CylinderGeometry(.08, .08, 1.1, 12), { ...c.kinds.chrome, at: [dx, .6, 0] });
    const boot = c.kinds.ink, ink = nextInkId();
    for (let k = 0; k < 3; k++) m.kit.add(new THREE.CylinderGeometry(.13 - k * .015, .13 - k * .015, .07, 12), { ...boot, ink, at: [dx, .2 + k * .09, 0] });
  }
  return m;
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

function gaugeTexture(color) {
  return cachedTex(`gauge:${color}`, () => {
    const { c, g } = canvas2d(128, 128);
    g.fillStyle = INK; g.fillRect(0, 0, 128, 128);
    g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fillStyle = '#fbfaf6'; g.fill();
    // Coloured "green zone" arc, then ticks and needle.
    g.lineWidth = 10; g.strokeStyle = color; g.beginPath(); g.arc(64, 64, 44, Math.PI * 1.55, Math.PI * 2.25); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 4;
    for (let k = 0; k < 11; k++) { const a = Math.PI * .75 + k * Math.PI * .15; g.beginPath(); g.moveTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38); g.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); g.stroke(); }
    g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 64); g.lineTo(100, 40); g.stroke();
    g.beginPath(); g.arc(64, 64, 9, 0, Math.PI * 2); g.fillStyle = color; g.fill(); g.lineWidth = 3; g.stroke();
    return canvasTex(c);
  });
}
// Pack each machine's plate/gauge art into one cached atlas material.
function atlasSigns(root) {
  const meshes = [], textures = new Map();
  root.traverse(m => {
    if (m.isMesh && m.material.isMeshBasicMaterial && !m.material.transparent && m.material.map) {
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
      // Duplicate edge pixels into the gutter so linear filtering cannot pick up another plate.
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
  const c = { root, body, def, color, kinds: kinds(def.machine ?? 'booster', color), w: def.fw * CELL, d: def.fd * CELL, kit: new Kit(), glowKit: new Kit(), movers: [] };
  for (const s of def.terrain) surfaceMesh(c, s);
  decorate(c);
  // Riveted service panels on tall housings, clear of the skate paths.
  for (const s of def.terrain.filter(s => s.profile[0][1] > 1.7 && s.rect[2] - s.rect[0] > .55)) {
    const [u0, v0, u1] = s.rect;
    panel(c, (u0 + u1) / 2, .8, v0 - .025, Math.min(.75, u1 - u0 - .06), .62);
    hazard(c, (u0 + u1) / 2, .19, v0 - .03, u1 - u0 - .08);
  }
  // Signature racing band + a cornice lip (just under the skate top, so heights stay exact).
  for (const s of def.terrain) {
    const p = s.profile, h = p[0][1];
    if (p.length !== 2 || p[1][1] !== h || h < 1.7) continue;
    const [u0, v0, u1, v1] = s.rect, band = c.kinds[s.kind] === c.kinds.accent ? 'trim' : 'accent';
    box(c, u1 - u0 + .04, .18, v1 - v0 + .04, (u0 + u1) / 2, h - .32, (v0 + v1) / 2, band);
    if (u1 - u0 > .4 && v1 - v0 > .4) box(c, u1 - u0 + .1, .1, v1 - v0 + .1, (u0 + u1) / 2, h - .1, (v0 + v1) / 2, 'trim');
  }
  const bodyMesh = c.kit.mesh(); if (bodyMesh) { bodyMesh.name = 'machineBody'; body.add(bodyMesh); }
  if (c.glowKit.size) {
    const g = c.glowKit.mesh(kitGlowMaterial(), { cast: false, receive: false });
    g.name = 'glow'; g.userData.ownedMaterial = true; g.userData.noOutline = true;
    g.userData.machineMotion = { kind: 'glow', idle: .65, busy: 2.0 };
    root.add(g);
  }
  for (const m of c.movers) {
    const mesh = m.kit.mesh(); if (mesh) m.g.add(mesh);
  }
  atlasSigns(root);
  root.userData.machineType = def.machine;
  return root;
}

const smeltTerrain = [slab(0, 1.4, .26, CELL, 3.6, 'rust'), slab(3 * CELL - .25, 1.55, 3 * CELL - .01, 1.75, 3.6), slab(3 * CELL - PILLAR, 0, 3 * CELL, CELL, 2.75, 'rust'), bank(.26, 0, PILLAR, CELL, [[0, 0], [CELL, 1.1]], 'corrugated')];
const pressTerrain = [bank(0, 0, CELL, 3 * CELL, [[0, 0], [.8, .28], [3 * CELL - .8, .28], [3 * CELL, 0]]), bank(.18, 0, .4, 3 * CELL, [[0, 0], [1.3, .9], [3 * CELL - 1.3, .9], [3 * CELL, 0]]), bank(CELL - .4, 0, CELL - .18, 3 * CELL, [[0, 0], [1.3, .9], [3 * CELL - 1.3, .9], [3 * CELL, 0]]), slab(0, 2.65, .18, 3.25, 3.625, 'rust'), slab(CELL - .18, 2.65, CELL, 3.25, 3.625, 'rust')];
const millTerrain = [bank(0, 0, PILLAR, CELL, [[0, 0], [.9, 1.1], [CELL, 1.1]], 'corrugated'), slab(3 * CELL - PILLAR, 0, 3 * CELL, CELL, 2.8), slab(0, 1.65, .22, CELL, 3.47, 'rust'), slab(3 * CELL - .25, 1.55, 3 * CELL - .01, 1.75, 3.47)];
const shipTerrain = [bank(CELL / 2 - .62, 0, CELL / 2 + .62, 3 * CELL, [[0, 0], [.8, LEDGE_Y], [3 * CELL - .8, LEDGE_Y], [3 * CELL, 0]], 'corrugated'), slab(0, 2.65, .22, 3.25, 1.8, 'rust')];
const foundryTerrain = [slab(1.22, 5.1, 1.38, 5.3, 4.02), slab(4 * CELL - 1.38, 5.1, 4 * CELL - 1.22, 5.3, 4.02), bank(0, 0, 1, 3 * CELL, [[0, 0], [2.2, 1.2], [3 * CELL, 1.2]], 'rust'), slab(1, .25, 2.4, 3 * CELL - .25, 2.9, 'rust'), slab(4 * CELL - 2.4, .6, 4 * CELL - .8, 3 * CELL - .6, 2.3, 'corrugated'), bank(4 * CELL - .8, 0, 4 * CELL, 3 * CELL, [[0, 0], [2, 1], [3 * CELL, 1]], 'metal')];
const drawerTerrain = [slab(.42, 3.2, .58, 3.4, 2.92), slab(3 * CELL - .58, 3.2, 3 * CELL - .42, 3.4, 2.92), slab(0, .2, 1.6, 2 * CELL - .2, 1.8, 'corrugated'), slab(3 * CELL - 1.2, 0, 3 * CELL, 2 * CELL, 2.3), bank(3 * CELL - 1.95, 0, 3 * CELL - 1.2, 2 * CELL, [[0, 0], [2, 1.05], [2 * CELL, 1.05]]), bank(1.6, 0, 3 * CELL - 1.95, 2 * CELL, [[0, 0], [.5, .18], [2 * CELL - .5, .18], [2 * CELL, 0]], 'corrugated')];
const latheTerrain = [slab(.72, 3.22, .88, 3.42, 3.3), slab(4 * CELL - .88, 3.22, 4 * CELL - .72, 3.42, 3.3), slab(0, 0, 1.6, 2 * CELL, 2.6, 'corrugated'), slab(4 * CELL - 1.6, 0, 4 * CELL, 2 * CELL, 2.7), bank(1.6, 0, 4 * CELL - 1.6, 2 * CELL, [[0, 0], [1.2, .65], [2 * CELL - 1.2, .65], [2 * CELL, 0]])];
const winderTerrain = [slab(.37, 5.4, .53, 5.6, 3.92), slab(3 * CELL - .53, 5.4, 3 * CELL - .37, 5.6, 3.92), slab(0, .4, 1.3, 3 * CELL - .4, 2.2, 'corrugated'), slab(3 * CELL - 1.3, 3.5, 3 * CELL, 5.5, 2.6), bank(1.6, 0, 3.2, 2, [[0, 0], [2, 1.15]], 'rust')];
const assemblyTerrain = [slab(.5, 2.9, .7, 3.1, 3.975), slab(4 * CELL - .7, 2.9, 4 * CELL - .5, 3.1, 3.975), bank(1.2, 0, 4 * CELL - 1.2, 3 * CELL, [[0, 0], [1.5, 1], [3 * CELL - 1.5, 1], [3 * CELL, 0]], 'corrugated'), slab(0, 1.5, 1.05, 3 * CELL - 1.5, 2.65), slab(4 * CELL - 1.05, 1.5, 4 * CELL, 3 * CELL - 1.5, 2.65, 'rust')];
const coil = Array.from({ length: 19 }, (_, k) => { const a = k * Math.PI / 36; return [1.6 + 3 * (1 - Math.cos(a)), 2 + 3 * Math.sin(a), 1.15]; });
const STASH_LIP = .9, STASH_SIDE = 1.05;
const stashTerrain = [bank(0, 0, STASH_SIDE, 2 * CELL, [[0, 0], [.5, STASH_LIP], [2 * CELL - .5, STASH_LIP], [2 * CELL, 0]], 'metal'), slab(2 * CELL - .7, 0, 2 * CELL, 2 * CELL, .35, 'rust')];
let cargoMaterial;
function stashCargo(c) {
  cargoMaterial ??= toon(0xffffff, { roughness: .82, metalness: .15, wear: 0, grime: .12 });
  const cargo = new THREE.InstancedMesh(new THREE.BoxGeometry(.36, .21, .62), cargoMaterial, 24);
  cargo.name = 'stashContents'; cargo.userData.noBatch = cargo.userData.noOutline = true;
  cargo.castShadow = false; cargo.receiveShadow = true; cargo.count = 0;
  const m = new THREE.Matrix4();
  for (let k = 0; k < 24; k++) {
    const layer = Math.floor(k / 8), slot = k % 8;
    cargo.setMatrixAt(k, m.makeTranslation(.27 + (slot % 2) * .48 - c.w / 2, .165 + layer * .24, .82 + Math.floor(slot / 2) * .78 - c.d / 2));
    cargo.setColorAt(k, new THREE.Color(0xffffff));
  }
  cargo.instanceColor.setUsage(THREE.DynamicDrawUsage); cargo.count = 24; cargo.computeBoundingSphere(); cargo.count = 0; c.root.add(cargo);
}
// 24-segment fill gauge along the lip's outer face: one instanced draw, lit with item colours.
const LED_OFF = new THREE.Color('#2a2150');
let ledMaterial;
function stashLeds(c) {
  ledMaterial ??= new THREE.MeshBasicMaterial({ color: 0xffffff });
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(.05, .1, .1), ledMaterial, 24);
  leds.name = 'stashLeds'; leds.userData.noBatch = leds.userData.noOutline = true; leds.castShadow = false;
  const m = new THREE.Matrix4();
  for (let k = 0; k < 24; k++) {
    leds.setMatrixAt(k, m.makeTranslation(-.03 - c.w / 2, STASH_LIP - .27, .62 + k * (c.d - 1.24) / 23 - c.d / 2));
    leds.setColorAt(k, LED_OFF);
  }
  leds.instanceColor.setUsage(THREE.DynamicDrawUsage); c.root.add(leds);
}

/** Instanced item boxes stay separate from the batched crate housing. */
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

// Motor Booster: low plate, scrolling neon chevrons, side motor and a grindable guide rail.
const BOOST_W = 2 * CELL, BOOST_D = CELL, BOOST_PLATE = .06, BOOST_RAIL_V = 1.55, BOOST_RAIL_Y = .72;
const boosterTerrain = [slab(0, 0, BOOST_W, BOOST_D, BOOST_PLATE, 'metal'), slab(1.25, 1.72, BOOST_W - 1.25, BOOST_D, .5, 'rust')];
let boostChevrons;
function boosterChevronMaterial() {
  if (boostChevrons) return boostChevrons;
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
  const g = canvas.getContext('2d'); g.fillStyle = '#1b1230'; g.fillRect(0, 0, 256, 64);
  // Thin white lane edges, then alternating cyan / yellow chevrons with an ink keyline.
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 61, 256, 3);
  g.lineJoin = 'miter';
  for (let k = 0; k < 4; k++) {
    const x = 14 + k * 64;
    g.beginPath(); g.moveTo(x, 8); g.lineTo(x + 14, 8); g.lineTo(x + 38, 32); g.lineTo(x + 14, 56); g.lineTo(x, 56); g.lineTo(x + 24, 32); g.closePath();
    g.fillStyle = k % 2 ? '#ffd624' : '#18d8ff'; g.fill();
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(3, 1);
  const material = neon(0xffffff, 1.6); material.map = map; material.needsUpdate = true;
  boostChevrons = material; return material;
}
function boosterChevrons(c) {
  const material = boosterChevronMaterial();
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(BOOST_W - .3, 1.05), material);
  strip.position.set(...L(c, BOOST_W / 2, BOOST_PLATE + .012, .7)); c.root.add(strip);
  strip.rotation.x = -Math.PI / 2; strip.name = 'boostChevrons';
  strip.castShadow = false; strip.userData.noBatch = strip.userData.noOutline = true; strip.userData.ownedMaterial = false;
  // Self-driven scroll: every booster shares one texture, so a single clock keeps them in sync.
  strip.onBeforeRender = () => { material.map.offset.x = -((performance.now() / 1000) * 1.8 % 1); };
}

export const FACTORY_PIECES = {
  // Smelter: tangerine-coral frame, yellow trim and a warm amber furnace core.
  smelter: machine('Smelter', 'smelter', 3, 1, '#ff6a3d', smeltTerrain, [path([[.32, CELL, 1.1], [PILLAR, CELL, 1.1]], 'coping'), path([[PILLAR, .1, 1.1], [PILLAR, CELL, 1.1]], 'pipe'), path([[3 * CELL - PILLAR - .1, 0, 1.05], [3 * CELL - PILLAR - .1, CELL, 1.05]], 'pipe')], gateZone(), c => {
    const u = c.w - .68;
    // Furnace mouth: ink bezel, yellow lintel, chrome grate bars over the animated glow.
    box(c, 1.18, .85, .08, u, 1.4, .015, 'ink'); box(c, 1.26, .1, .12, u, 1.86, .01, 'trim');
    glow(c, 'furnace', u, 1.4, -.035, .82, .58, .04, c.kinds.glowc.color);
    for (let k = 0; k < 3; k++) box(c, .08, .64, .06, u + (k - 1) * .26, 1.4, -.07, 'chrome');
    gauge(c, u, 2.25, -.04);
    // Induction tower crown: refractory plinth, stepped stack, glowing core in a copper coil.
    const tu = u, tv = 1.0, y0 = 2.75;
    cbox(c, .98, .3, .98, tu, y0 + .15, tv, 'rust', .2);
    part(c, tiers([[.44, .7]], 16), tu, y0 + .3, tv, 'brick');
    tube(c, .48, .1, tu, y0 + 1.05, tv, 'y', 'trim');
    glowGeo(c, new THREE.CylinderGeometry(.3, .3, .6, 16), tu, y0 + 1.4, tv, c.kinds.glowc.color);
    part(c, helix(.36, 4, .52, .045), tu, y0 + 1.4, tv, 'copper');
    tube(c, .48, .1, tu, y0 + 1.75, tv, 'y', 'trim');
    part(c, tiers([[.34, .3], [.42, .1]], 16), tu, y0 + 1.8, tv, 'accent');
    // Feed pipes climb the outer face into the tower plinth.
    for (const [v, top] of [[.45, 3.25], [.75, 3.0]]) {
      part(c, sweep([[.08, -2.5, 0], [.08, top - 2.75, 0], [-.3, top - 2.75, .35]], .09), c.w, 2.75, v, 'trim');
      tube(c, .13, .08, c.w + .08, 1.0, v, 'y', 'accent');
    }
    // Ore funnel capping the left post.
    part(c, lathe([[.08, 0], [.12, .08], [.42, .5], [.46, .56]], 14), .13, 3.6, 1.7, 'accent');
    box(c, 1.03, .1, .1, .81, 1.06, CELL - .04, 'rust');
    portal(c, 3.48, .13, c.w - .13, 1.65, 'SMELTER');
    hazard(c, .81, 1.03, CELL - .03, .96, .1); sign(c, 'ORE / HEAT', u, .5, -.07, 1.1);
  }, { key: '4', blurb: 'Feed ORE + HEAT through the furnace lane. Hopper bank and pipe guards are skateable.', labelY: 5.5 }),
  // Manual press: sunshine-yellow head on an indigo frame.
  press: machine('Hydraulic Press', 'press', 1, 3, '#ffd624', pressTerrain, [.35, CELL - .35].map(u => path([[u, 1.3, .9], [u, 3 * CELL - 1.3, .9]], 'rail')), { u0: 0, u1: CELL, v0: 0, v1: 3 * CELL, y0: -1, y1: 1.6 }, c => {
    // Crosshead: chamfered head, ink seam, A-frame gable crown and a beacon.
    cbox(c, c.w, .4, 1.05, c.w / 2, 3.45, 2.95, 'accent', .14);
    box(c, c.w + .03, .08, 1.08, c.w / 2, 3.22, 2.95, 'ink');
    part(c, trapezoid(1.0, 1.2, .7, .42), c.w / 2, 3.65, 2.95, 'rust');
    box(c, .74, .12, 1.04, c.w / 2, 4.13, 2.95, 'trim');
    glow(c, 'beacon', c.w / 2, 4.3, 2.95, .32, .22, .32, '#ffd624');
    // Twin hydraulic rams with chrome collars and bellows boots; the platen strokes down.
    ram(c, 'piston', c.w / 2, 2.9, 2.95, 1.4, .65, .55, { rods: [-.6, .6], barrel: 'chrome' });
    // Accumulator tanks + hose loops on the outer flanks of the head.
    for (const s of [-1, 1]) {
      const x = c.w / 2 + s * .82;
      part(c, lathe([[.001, -.35], [.16, -.3], [.2, -.15], [.2, .15], [.16, .3], [.001, .35]], 14), x, 4.05, 2.62, 'accent');
      part(c, sweep([[0, .25, 0], [0, .45, .25], [0, .1, .55]], .05), x, 4.0, 2.62, 'ink');
    }
    // Gusset plates brace each frame post at the floor.
    for (const u of [.09, c.w - .09]) {
      const s = new THREE.Shape(); s.moveTo(-.55, 0); s.lineTo(.55, 0); s.lineTo(.3, .9); s.lineTo(-.3, .9); s.closePath();
      part(c, extrude(s, .12), u, 0, 2.95, 'rust', { rot: [0, Math.PI / 2, 0] });
    }
    glow(c, 'indicator', .25, 3.46, 2.39, .14, .14);
    rollerBank(c, .45, c.w - .45, 1.2, c.d - 1.2, .28);
    sign(c, 'PRESS', c.w / 2, 3.5, 2.41, 1.75, true); gauge(c, .1, 2.2, 2.55);
    hazard(c, c.w / 2, .15, .78, 1.75, .07); hazard(c, c.w / 2, .15, c.d - .78, 1.75, .07);
  }, { key: '5', blurb: 'Manual the low conveyor for PRESSURE. Side banks lead into grindable guide rails.', labelY: 5 }),
  // Spin mill: electric-cyan frame with a cyan/white turbine flywheel.
  mill: machine('Spin Mill', 'mill', 3, 1, '#18d8ff', millTerrain, [path([[1.2, .9, 1.1], [1.2, CELL, 1.1]], 'ledge'), path([[.26, .9, 1.1], [1.2, .9, 1.1]], 'coping'), path([[3 * CELL - PILLAR - .1, 0, 1.05], [3 * CELL - PILLAR - .1, CELL, 1.05]], 'pipe')], gateZone(), c => {
    // Front turbine flywheel: 9 twisted blades inside a static ink-and-cyan shroud.
    const fu = c.w - .68;
    rotor(c, 'flywheel', fu, 1.6, -.1, .62, 'z', 'accent', 'trim', 9);
    ring(c, .72, .09, fu, 1.6, -.12, 'z', 'trim'); ring(c, .66, .05, fu, 1.6, -.2, 'z', 'ink');
    cbox(c, .5, .5, .2, fu, 1.6, .02, 'rust', .1);
    // Rooftop exhaust fan crown on the right housing.
    const ru = fu, rv = .85, ry = 2.8;
    part(c, tiers([[.5, .32], [.46, .08]], 18), ru, ry, rv, 'metal');
    ring(c, .62, .07, ru, ry + .52, rv, 'y', 'accent');
    const fan = mover(c, 'spool', { kind: 'rotate', axis: 'y', speed: 7, idle: 0 }, ru, ry + .52, rv);
    fan.kit.add(bladeRing(7, .1, .56, .2, .05, .55), { ...c.kinds.chrome });
    fan.kit.add(new THREE.SphereGeometry(.12, 10, 6), { ...c.kinds.hub });
    // Overhead line shaft with bearing collars across the gate.
    tube(c, .12, c.w - .3, c.w / 2, 3.08, 1.45, 'x');
    for (const x of [.8, c.w / 2, c.w - .8]) cbox(c, .22, .34, .34, x, 3.08, 1.45, 'accent', .07);
    panel(c, fu, 2.45, -.035); glow(c, 'indicator', fu - .39, 2.4, -.095, .14, .14);
    portal(c, 3.35, .11, c.w - .11, 1.65, 'SPIN MILL');
    sign(c, 'OIL DAILY', .72, .7, .92, .8); hazard(c, .7, 1.04, .86, 1.1, .1);
  }, { key: '6', blurb: 'Bring PLATE + SPIN + LIFT through the mill. Service bank, coping and pipe rail.', labelY: 5.3 }),
  // Ship ledge: white/cyan express dock with glowing yellow/coral chevrons down both flanks.
  ledge: machine('Dispatch Ledge', 'ship', 1, 3, '#18d8ff', shipTerrain, [path([[CELL / 2, .8, LEDGE_Y], [CELL / 2, 3 * CELL - .8, LEDGE_Y]], 'ledge'), ...[CELL / 2 - .62, CELL / 2 + .62].map(u => path([[u, .8, LEDGE_Y], [u, 3 * CELL - .8, LEDGE_Y]], 'ledge'))], { u0: -.2, u1: CELL + .2, v0: 0, v1: 3 * CELL, y0: LEDGE_Y - .5, y1: LEDGE_Y + 1.8 }, c => {
    rollerBank(c, .43, c.w - .43, 1.1, c.d - 1.1, LEDGE_Y);
    for (const u of [.24, c.w - .24]) box(c, .1, .14, c.d - 1.6, u, LEDGE_Y - .07, c.d / 2, 'hazard');
    const arrows = glowDecal(['#ffd624', '#ff3b7f'], 4, 1.5);
    for (const [u, ry] of [[CELL / 2 - .62 - .006, -Math.PI / 2], [CELL / 2 + .62 + .006, Math.PI / 2]]) {
      box(c, .03, .08, c.d - 1.8, u + Math.sign(u - c.w / 2) * .006, .2, c.d / 2, 'accent');
      for (const v of [1.9, 4.1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, .42), arrows); m.position.set(...L(c, u, .5, v)); c.root.add(m);
        m.rotation.y = ry; if (ry > 0) m.scale.x = -1; m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = false;
      }
    }
    // Scanner arch over the outfeed: the left leg tops the existing post; a light bar sweeps under it.
    cbox(c, .22, 1.3, .3, .11, 1.8 + .65, 2.95, 'rust', .05);
    cbox(c, .2, 3.1, .3, c.w - .1, 1.55, 2.95, 'rust', .05);
    cbox(c, c.w + .1, .32, .42, c.w / 2, 3.2, 2.95, 'accent', .1);
    box(c, c.w - .3, .08, .3, c.w / 2, 3.0, 2.95, 'grille');
    glow(c, 'scanner', c.w / 2, 2.93, 2.95, c.w - .45, .06, .12, '#ffd624');
    sign(c, 'DISPATCH', .12, 1.85, 2.55, 1.55, true); glow(c, 'indicator', .12, 1.55, 2.55, .12, .13, .04, '#ffd624');
    sign(c, 'SHIP >>>', c.w / 2, .43, .39, 1.04);
  }, { key: '7', blurb: 'Bank onto the outfeed and grind its center or edges to ship every item in your bag.' }),
  // Alloy foundry: hot magenta frame with polished chrome pipework.
  foundry: machine('Alloy Foundry', 'foundry', 4, 3, '#ff2d6f', foundryTerrain, [path([[.22, 0, 1.35], [.22, 3 * CELL, 1.35]], 'pipe'), path([[4 * CELL - .25, 0, 1.15], [4 * CELL - .25, 3 * CELL, 1.15]], 'pipe'), path([[.12, 2.2, 1.2], [.92, 2.2, 1.2]], 'coping')], laneZone(2.4, 4 * CELL - 2.4, 3 * CELL, 3.4), c => {
    // Crucible on trunnions: lathe pot in a yoke, glowing melt pool, pour spout.
    const u = 1.7, cv = 3, cy = 2.9;
    part(c, lathe([[.42, 0], [.62, .12], [.68, .5], [.72, .62], [.6, .66]], 18), u, cy + .08, cv, 'rust');
    ring(c, .7, .06, u, cy + .4, cv, 'y', 'trim');
    glowGeo(c, new THREE.CylinderGeometry(.56, .56, .04, 20), u, cy + .72, cv, c.kinds.glowc.color);
    for (const s of [-1, 1]) {
      cbox(c, .2, .95, .3, u, cy + .47, cv + s * .86, 'trim', .06);
      tube(c, .1, .3, u, cy + .62, cv + s * .72, 'z', 'chrome');
    }
    box(c, .3, .1, .2, u + .7, cy + .66, cv, 'rust');
    glow(c, 'furnace', u, 1.5, .19, .85, .68, .04, c.kinds.glowc.color); box(c, .98, .8, .05, u, 1.5, .22, 'ink');
    gauge(c, u, 2.45, .17);
    for (const v of [.8, 2.5, 4.6]) tube(c, .07, 1.35, .22, .675, v, 'y', 'trim');
    // Kiln chimney crown: banded refractory tiers stepping in toward a cap.
    const ku = c.w - 1.5, kv = 4.9, ky = 2.3;
    part(c, tiers([[.46, .7]], 16), ku, ky, kv, 'brick');
    tube(c, .5, .14, ku, ky + .72, kv, 'y', 'accent');
    part(c, tiers([[.38, 1.0]], 16), ku, ky + .79, kv, 'metal');
    tube(c, .42, .14, ku, ky + 1.5, kv, 'y', 'accent');
    part(c, tiers([[.3, .7], [.38, .12]], 16), ku, ky + 1.79, kv, 'trim');
    // Radiator fin bank on the right housing face.
    const fid = nextInkId();
    for (let k = 0; k < 8; k++) box(c, .1, .6, .24, c.w - 2.25 + k * .16, 1.5, .5, 'chrome', { ink: fid });
    box(c, 1.3, .1, .3, c.w - 1.69, 1.18, .5, 'ink');
    portal(c, 3.9, 1.3, c.w - 1.3, 5.2, 'FOUNDRY');
    sign(c, 'INGOT/SCRAP', c.w / 2, .18, .12, 2.6);
  }, { blurb: 'INGOT + SCRAP + HEAT → STEEL. Long pipe rails and the hopper-side service bank.', labelY: 5.8, labelW: 4.8 }),
  // Wire drawer: mint/turquoise frame and copper-gold coils.
  drawer: machine('Wire Draw Bench', 'drawer', 3, 2, '#3ee0b0', drawerTerrain, [path([[3 * CELL - 1.9, 2, 1.05], [3 * CELL - 1.9, 2 * CELL, 1.05]], 'ledge'), path([[1.65, .2, .75], [1.65, 2 * CELL - .2, .75]], 'rail')], laneZone(1.6, 3 * CELL - 1.2, 2 * CELL, 2), c => {
    // Front pay-off spool: copper winding ring on a spoked reel.
    const sp = rotor(c, 'spool', .8, 1.05, .1, .7, 'z', 'trim', 'accent');
    sp.kit.add(new THREE.TorusGeometry(.48, .12, 8, 28), { ...c.kinds.copper, at: [0, 0, -.06] });
    // Capstan crown: three graduated drums turning on the left housing.
    const cap = mover(c, 'capstan', { kind: 'rotate', axis: 'y', speed: 3, idle: 0 }, .8, 1.8, 2.2);
    [[.62, .26, 'accent'], [.5, .26, 'trim'], [.38, .26, 'copper']].forEach(([r, h, k], i) => {
      cap.kit.add(new THREE.CylinderGeometry(r, r, h, 20), { ...kindOf(c, k), at: [0, h / 2 + i * h, 0] });
    });
    cap.kit.add(new THREE.CylinderGeometry(.12, .12, .25, 10), { ...c.kinds.chrome, at: [0, .9, 0] });
    // Draw head: chamfered die block with a cone die, stroking toward the wire.
    const die = mover(c, 'drawHead', { kind: 'stroke', axis: 'z', travel: .12, speed: 5 }, c.w - .58, 1.3, -.04);
    die.kit.add(chamferBox(.75, .12, .8, .12), { ...c.kinds.accent, rot: [Math.PI / 2, 0, 0] });
    die.kit.add(new THREE.CylinderGeometry(.06, .24, .25, 14), { ...c.kinds.chrome, at: [0, 0, -.16], rot: [-Math.PI / 2, 0, 0] });
    // Take-up coil + tension mast on the right housing.
    part(c, new THREE.CylinderGeometry(.42, .42, .5, 18), c.w - .6, 2.72, 2.4, 'copper', { rot: [0, 0, Math.PI / 2] });
    for (const s of [-1, 1]) tube(c, .5, .06, c.w - .6 + s * .28, 2.72, 2.4, 'x', 'trim');
    tube(c, .07, 1.0, c.w - .6, 2.8, 1.4, 'y', 'ink');
    box(c, .7, .1, .1, c.w - .6, 3.3, 1.4, 'accent');
    glow(c, 'indicator', c.w - .59, 2.07, -.07, .7, .1); gauge(c, c.w - .6, 1.75, -.065);
    portal(c, 2.8, .5, c.w - .5, 3.3, 'WIRE DRAWER'); hazard(c, c.w - 1.57, 1.02, 2.02, .63, .1);
    sign(c, 'COPPER / DRAW', c.w / 2, .1, .12, 2.3);
  }, { blurb: 'COPPER + PRESSURE + HEAT → WIRE. Skate the draw lane or grind the bank and feed rail.', labelY: 4.5 }),
  // Bearing lathe: electric-violet frame with bright silver chuck and carriage.
  lathe: machine('Bearing Lathe', 'lathe', 4, 2, '#8a4bff', latheTerrain, [path([[1.82, .2, 1.2], [1.82, 2 * CELL - .2, 1.2]], 'rail'), path([[4 * CELL - 1.82, .2, 1.2], [4 * CELL - 1.82, 2 * CELL - .2, 1.2]], 'rail')], laneZone(1.6, 4 * CELL - 1.6, 2 * CELL, 2.2), c => {
    // Headstock: chamfered hood with louvers; 3-jaw chuck spins on the spindle.
    const ch = rotor(c, 'chuck', 1.58, 2.62, 2.45, .55, 'x', 'trim', 'accent');
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3, jaw = new THREE.BoxGeometry(.16, .2, .14);
      jaw.translate(.16, Math.cos(a) * .3, Math.sin(a) * .3); ch.kit.add(jaw, { ...c.kinds.ink });
    }
    cbox(c, 1.3, .6, 2.3, .82, 2.9, 1.95, 'metal', .25);
    box(c, 1.34, .14, 2.34, .82, 2.72, 1.95, 'accent');
    box(c, .9, .32, .04, .82, 2.95, .79, 'louver');
    // Workpiece bar between centres, tailstock with quill + handwheel on the right housing.
    tube(c, .16, c.w - 3.2, c.w / 2, 2.62, 2.45, 'x', 'rivets');
    cbox(c, .9, .45, .8, c.w - 1.0, 2.92, 2.45, 'accent', .12);
    tube(c, .11, .6, c.w - 1.7, 2.62, 2.45, 'x', 'chrome');
    ring(c, .22, .04, c.w - .5, 2.92, 2.45, 'x', 'ink');
    // Carriage: saddle + cross-slide + tool post, strokes along the bed.
    const car = mover(c, 'carriage', { kind: 'stroke', axis: 'x', travel: 1.1, speed: 3 }, c.w / 2, 2.55, 3.3);
    car.kit.add(chamferBox(.7, .25, .32, .06), { ...c.kinds.trim });
    car.kit.add(new THREE.BoxGeometry(.36, .14, .5), { ...c.kinds.accent, at: [0, .18, -.12] });
    car.kit.add(new THREE.BoxGeometry(.14, .26, .14), { ...c.kinds.ink, at: [0, .36, -.3] });
    gauge(c, .8, 1.9, -.04);
    glow(c, 'indicator', .8, 2.33, -.04, .6, .09); cbox(c, c.w - 1.3, .16, .2, c.w / 2, 3.22, 3.32, 'rust', .04); sign(c, 'LATHE', c.w / 2, 3.35, 3.21, 3, true);
    box(c, c.w - 1.28, .06, .22, c.w / 2, 3.12, 3.32, 'trim');
    hazard(c, c.w / 2, .6, 1.22, c.w - 3.4, .1); panel(c, c.w - .8, 1.85, -.025, 1.15);
  }, { blurb: 'STEEL + GEAR + SPIN → BEARING. Launch from the bed bank into either long guide rail.', labelY: 5.2, labelW: 4.8 }),
  // Coil winder: acid-lime frame with cyan winding spool and coil posts.
  winder: machine('Coil Winder', 'winder', 3, 3, '#a6f226', winderTerrain, [path(coil, 'pipe'), path([[1.6, 2, 1.15], [3.2, 2, 1.15]], 'coping')], laneZone(1.3, 3 * CELL - 1.3, 3 * CELL, 2.4), c => {
    const sp = rotor(c, 'spool', .67, 1.45, .3, .64, 'z', 'accent', 'trim');
    sp.kit.add(new THREE.TorusGeometry(.42, .1, 8, 28), { ...c.kinds.copper, at: [0, 0, -.06] });
    // Armature cage: two discs, eight bars and a copper winding, spinning on stands.
    const cu = c.w - .66;
    for (const v of [3.6, 5.4]) cbox(c, .34, .5, .22, cu, 2.85, v, 'accent', .06);
    const cage = mover(c, 'windingSpool', { kind: 'rotate', axis: 'z', speed: 7, idle: 0 }, cu, 3.05, 4.5);
    for (const z of [-.78, .78]) cage.kit.add(new THREE.CylinderGeometry(.44, .44, .08, 20), { ...c.kinds.trim, at: [0, 0, z], rot: [Math.PI / 2, 0, 0] });
    const bars = nextInkId();
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      cage.kit.add(new THREE.BoxGeometry(.09, .09, 1.56), { ...c.kinds.chrome, ink: bars, at: [Math.cos(a) * .38, Math.sin(a) * .38, 0] });
    }
    cage.kit.add(helix(.27, 9, 1.3, .05), { ...c.kinds.copper, rot: [Math.PI / 2, 0, 0] });
    cage.kit.add(new THREE.CylinderGeometry(.08, .08, 1.9, 10), { ...c.kinds.chrome, rot: [Math.PI / 2, 0, 0] });
    // Insulator tower crown on the left housing, topped by a glowing corona ring.
    const iu = .65, iv = 4.3, iy = 2.2;
    cbox(c, .56, .2, .56, iu, iy + .1, iv, 'rust', .1);
    const ins = nextInkId();
    for (let k = 0; k < 7; k++) tube(c, k % 2 ? .2 : .3, .14, iu, iy + .27 + k * .16, iv, 'y', k % 2 ? 'metal' : 'trim', { ink: ins });
    tube(c, .08, .3, iu, iy + 1.45, iv, 'y', 'chrome');
    glowGeo(c, new THREE.TorusGeometry(.38, .07, 8, 24), iu, iy + 1.6, iv, c.kinds.trim.color, [Math.PI / 2, 0, 0]);
    for (const [u, v] of coil.filter((_, k) => k % 6 === 0)) tube(c, .06, 1.15, u, .575, v, 'y', 'trim');
    glow(c, 'indicator', .66, 2, .32, .7, .1); gauge(c, .66, 1.85, .32);
    portal(c, 3.8, .45, c.w - .45, 5.5, 'COIL WINDER'); hazard(c, 2.4, 1.05, 2.01, 1.45, .12);
  }, { blurb: 'WIRE + GEAR + LIFT → MOTOR. The feed kicker meets a curved coil rail.', labelY: 5.7, labelW: 4.4 }),
  // Truck assembler (flagship): royal cobalt frame with gold crusher, pinstripes and stripes.
  assembler: machine('Truck Assembly Cell', 'assembler', 4, 3, '#2e6bff', assemblyTerrain, [...[1.2, 4 * CELL - 1.2].map(u => path([[u, 1.5, 1], [u, 3 * CELL - 1.5, 1]], 'ledge')), path([[1.2, 1.5, 1], [4 * CELL - 1.2, 1.5, 1]], 'coping')], laneZone(1.2, 4 * CELL - 1.2, 3 * CELL, 2.4), c => {
    // I-beam gantry with hydraulic posts; a trolley carries the crusher ram along it.
    part(c, iBeam(c.w, .45, .65, .08), c.w / 2, 3.8, 3, 'rust', { rot: [0, Math.PI / 2, 0] });
    for (const u of [.6, c.w - .6]) {
      tube(c, .14, .9, u, 3.05, 3, 'y', 'chrome'); tube(c, .19, .1, u, 3.5, 3, 'y', 'trim');
      glow(c, 'indicator', u, 2.2, 1.44, .65, .12, .04, '#ffc83a');
    }
    const trolley = mover(c, 'trolley', { kind: 'stroke', axis: 'x', travel: .9, speed: 1.3 }, c.w / 2 - .45, 3.45, 3);
    trolley.kit.add(chamferBox(1.9, .22, .8, .08), { ...c.kinds.trim });
    trolley.kit.add(new THREE.BoxGeometry(1.8, .08, .82), { ...c.kinds.hazard, at: [0, -.13, 0] });
    const crusher = mover(c, 'crusher', { kind: 'stroke', axis: 'y', travel: -.25, speed: 6 }, 0, -.22, 0, trolley.g);
    crusher.kit.add(chamferBox(1.7, .3, .6, .08), { ...c.kinds.trim, at: [0, -.15, 0] });
    for (const dx of [-.55, .55]) crusher.kit.add(new THREE.CylinderGeometry(.08, .08, .5, 10), { ...c.kinds.chrome, at: [dx, .15, 0] });
    // Two articulated robot arms on the side blocks: turret sweeps, wrist torch spins.
    for (const [u, v, s] of [[.52, 2.3, 1], [c.w - .52, 3.7, -1]]) {
      cbox(c, .56, .22, .56, u, 2.65 + .11, v, 'ink', .12);
      const arm = mover(c, 'arm', { kind: 'rotate', axis: 'y', speed: 1.4 * s, idle: 0 }, u, 2.87, v);
      const A = arm.kit;
      A.add(new THREE.CylinderGeometry(.22, .26, .3, 14), { ...c.kinds.accent, at: [0, .15, 0] });
      A.add(new THREE.BoxGeometry(.28, .26, .3), { ...c.kinds.trim, at: [0, .4, 0] });
      const up = new THREE.BoxGeometry(.18, .95, .18); up.rotateZ(-s * .55); A.add(up, { ...c.kinds.accent, at: [s * .25, .78, 0] });
      A.add(new THREE.SphereGeometry(.14, 10, 8), { ...c.kinds.ink, at: [s * .5, 1.18, 0] });
      const fore = new THREE.BoxGeometry(.15, .75, .15); fore.rotateZ(-s * 2.1); A.add(fore, { ...c.kinds.trim, at: [s * .82, 1.0, 0] });
      const wrist = mover(c, 'wrist', { kind: 'rotate', axis: 'y', speed: 8, idle: 0 }, s * 1.12, .78, 0, arm.g);
      wrist.kit.add(new THREE.CylinderGeometry(.09, .09, .14, 10), { ...c.kinds.ink });
      wrist.kit.add(new THREE.BoxGeometry(.24, .05, .05), { ...c.kinds.chrome, at: [0, -.08, 0] });
      wrist.kit.add(new THREE.ConeGeometry(.05, .14, 8), { color: '#ffc83a', glow: 2, at: [0, -.17, 0], rot: [Math.PI, 0, 0] });
    }
    // Holographic truck turning above the gantry.
    const holo = mover(c, 'hologram', { kind: 'rotate', axis: 'y', speed: 1.2, idle: .5 }, c.w / 2, 4.5, 3);
    const H = { color: '#18d8ff', glow: 2 };
    holo.kit.add(new THREE.BoxGeometry(.9, .1, .36), { ...H, at: [0, .12, 0] });
    holo.kit.add(new THREE.BoxGeometry(.3, .24, .34), { ...H, at: [.32, .3, 0] });
    for (const x of [-.3, .3]) for (const z of [-.2, .2]) holo.kit.add(new THREE.CylinderGeometry(.1, .1, .06, 12), { color: '#ffc83a', glow: 2, at: [x, 0, z], rot: [Math.PI / 2, 0, 0] });
    holo.kit.add(new THREE.CylinderGeometry(.6, .6, .03, 24), { ...H, at: [0, -.12, 0] });
    rollerBank(c, 1.45, c.w - 1.45, 1.85, c.d - 1.85, 1);
    hazard(c, c.w / 2, .94, 1.51, c.w - 2.55, .11); hazard(c, c.w / 2, .94, c.d - 1.51, c.w - 2.55, .11);
    sign(c, 'ASSEMBLER', c.w / 2, 3.82, 2.65, 3.3, true); sign(c, 'STEEL/BRG', c.w / 2, .26, .4, 2.9);
    panel(c, .6, 1.65, 1.46, .8); panel(c, c.w - .6, 1.65, 1.46, .8);
  }, { blurb: 'STEEL + BEARING + all four energies → TRUCK. A wide assembly funbox with ledges and two banks.', labelY: 5.8, labelW: 4.8 }),
  railBooster: {
    name: 'Motor Booster', fw: 2, fd: 1, color: 0x18d8ff, category: 'factory', booster: true,
    terrain: boosterTerrain, height: (u, v) => terrainHeight(boosterTerrain, u, v),
    grind: [path([[.2, BOOST_RAIL_V, BOOST_RAIL_Y], [BOOST_W - .2, BOOST_RAIL_V, BOOST_RAIL_Y]], 'rail')],
    boostZone: { u0: 0, u1: BOOST_W, v0: .1, v1: 1.3, y0: -.2, y1: 1.2 },
    get zone() { return this.boostZone; },
    boostDir: [1, 0], labelY: 2.2, labelW: 3.2,
    blurb: 'Motor-powered speed strip + side rail. Rockets skaters and Ghosts to full throttle.',
    build() {
      let ctx;
      const root = buildMachine({ ...this, terrain: [] }, c => {
        ctx = c;
        surfaceMesh(c, boosterTerrain[0]);
        // Signature stripe edges frame the launch lane; the strip itself scrolls toward +u.
        for (const v of [.12, 1.28]) hazard(c, BOOST_W / 2, BOOST_PLATE + .01, v, BOOST_W - .2, .02, .1);
        for (const u of [.18, BOOST_W - .18]) glow(c, 'indicator', u, BOOST_PLATE + .05, .7, .1, .06, .9);
        // Compact cyan motor housing tucked behind the guide rail, with yellow cooling fins.
        surfaceMesh(c, boosterTerrain[1]);
        box(c, BOOST_W - 2.5 + .02, .06, BOOST_D - 1.72 + .02, BOOST_W / 2, .44, (1.72 + BOOST_D) / 2, 'ink');
        tube(c, .14, BOOST_W - 2.7, BOOST_W / 2, .64, 1.86, 'x', 'chrome');
        const fins = nextInkId();
        for (let k = 0; k < 5; k++) box(c, .08, .28, .28, 1.45 + k * .275, .64, 1.86, 'trim', { ink: fins });
        tube(c, .09, .16, BOOST_W - 1.27, .64, 1.86, 'x', 'hub');
        box(c, .55, .07, .03, BOOST_W / 2, .38, 1.715, 'hazard');
        glow(c, 'indicator', 1.4, .42, 1.71, .12, .1);
        // Guide-rail posts; the rail tube itself is drawn by grindMesh.
        for (const u of [.35, BOOST_W / 2, BOOST_W - .35]) tube(c, .05, BOOST_RAIL_Y - BOOST_PLATE, u, (BOOST_RAIL_Y + BOOST_PLATE) / 2, BOOST_RAIL_V, 'y', 'ink');
        sign(c, 'BOOST >>>', BOOST_W / 2, .28, BOOST_D + .015, 1.3);
      });
      // Added after the sign atlas pass so the scrolling chevron texture keeps its own UVs.
      boosterChevrons(ctx);
      return root;
    },
  },
  stash: {
    name: 'Stash Crate', machine: 'stash', fw: 2, fd: 2, color: '#3ee0b0', category: 'factory',
    terrain: stashTerrain, height: (u, v) => terrainHeight(stashTerrain, u, v),
    grind: [path([[STASH_SIDE, .5, STASH_LIP], [STASH_SIDE, 2 * CELL - .5, STASH_LIP]], 'ledge')],
    zone: { u0: 0, u1: 2 * CELL, v0: -.15, v1: 2 * CELL + .15, y0: -1, y1: 1.5 },
    depositZone: { u0: STASH_SIDE - .6, u1: STASH_SIDE + .6, v0: .25, v1: 2 * CELL - .25, y0: .45, y1: 1.5 },
    pickupZone: { u0: STASH_SIDE + .12, u1: 2 * CELL - .82, v0: -.15, v1: 2 * CELL + .15, y0: -.2, y1: .4 },
    labelY: 2.6, labelW: 3.9, updateContents: updateStashContents,
    blurb: 'Grind the steel lip to stash cargo. Roll through the open gap to grab oldest first. Holds 24 mixed items.',
    build() {
      // A thin roof covers the visible cage; its two banked ends share the collision profile.
      // Painted modular cyber-crate: white shell, mint frame posts, yellow rails and stripes.
      return buildMachine({ ...this, terrain: [] }, c => {
        const left = stashTerrain[0];
        surfaceMesh(c, bank(0, 0, STASH_SIDE, .5, left.profile.slice(0, 2)));
        surfaceMesh(c, bank(0, c.d - .5, STASH_SIDE, c.d, left.profile.slice(2)));
        surfaceMesh(c, stashTerrain[1]);
        box(c, STASH_SIDE, .12, c.d - 1, STASH_SIDE / 2, STASH_LIP - .06, c.d / 2, 'tread');
        box(c, STASH_SIDE + .04, .06, c.d - 1, STASH_SIDE / 2, STASH_LIP - .15, c.d / 2, 'accent');
        box(c, STASH_SIDE, .08, c.d - 1, STASH_SIDE / 2, .04, c.d / 2, 'ink');
        // Cyber-crate cage: mint posts, yellow rails (all >= 0.08 m so they ink cleanly).
        const posts = nextInkId(), rails = nextInkId();
        for (const u of [.05, STASH_SIDE - .05]) {
          for (const v of [1.3, 2, 2.7]) box(c, .1, .76, .1, u, .44, v, 'rust', { ink: posts });
          for (const y of [.18, .5]) box(c, .08, .08, c.d - 1.2, u, y, c.d / 2, 'trim', { ink: rails });
        }
        // ISO-style corner castings and end frames.
        for (const v of [.55, c.d - .55]) {
          for (const u of [.09, STASH_SIDE - .09]) cbox(c, .18, .84, .18, u, .42, v, 'ink', .05);
          box(c, STASH_SIDE, .09, .12, STASH_SIDE / 2, .76, v, 'hazard');
        }
        sign(c, 'STASH / FIFO', STASH_SIDE / 2, .73, .475, .9, true);
        sign(c, '24 MAX', c.w - .35, .2, -.035, .6);
        // Low cargo-bay hood over the pickup slab: louvered side, mint light strip.
        box(c, .7, .08, c.d - .4, c.w - .35, .39, c.d / 2, 'accent');
        box(c, .04, .2, c.d - .8, c.w - .02, .2, c.d / 2, 'louver');
        const arrows = glowDecal(['#3ee0b0', '#ffd624'], 3, 1.1);
        for (const v of [.2, c.d - .2]) {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, .3), arrows); m.position.set(...L(c, 2.16, .012, v)); c.root.add(m);
          m.rotation.x = -Math.PI / 2; m.castShadow = false; m.userData.noOutline = true; m.userData.ownedMaterial = false;
        }
        stashCargo(c);
        stashLeds(c);
      });
    },
  },
};
