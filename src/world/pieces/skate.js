import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, RAIL_Y } from '../../config.js';
import { toon } from '../../render/toon.js';
import { ramp } from './geometry.js';

const clamp = (v, max) => Math.max(0, Math.min(v, max));
const KICK_LEN = 2 * CELL, QP_LEN = 2 * CELL, QP_R = 4.25;
const kickerH = v => 1.4 * Math.pow(clamp(v, KICK_LEN) / KICK_LEN, 1.7);
const qpH = v => QP_R - Math.sqrt(Math.max(0.0001, QP_R ** 2 - clamp(v, QP_LEN) ** 2));
const funH = v => Math.max(0, Math.min(1, v / CELL, (4 * CELL - v) / CELL));
const curvePts = Array.from({ length: 13 }, (_, k) => {
  const a = k / 12 * Math.PI / 2, r = CELL * 1.5;
  return [r * Math.cos(a), 2 * CELL - r * Math.sin(a), RAIL_Y];
});
const SPINE_R = 2.13, SPINE_STEPS = 48;
const spineProfile = v => SPINE_R - Math.sqrt(SPINE_R ** 2 - Math.min(CELL, clamp(v, 2 * CELL), 2 * CELL - clamp(v, 2 * CELL)) ** 2);
// Physics and artwork use the same sampled surface, including the narrow crest.
const spinePts = Array.from({ length: SPINE_STEPS + 1 }, (_, k) => [k * 2 * CELL / SPINE_STEPS, spineProfile(k * 2 * CELL / SPINE_STEPS)]);
const profileH = (pts, v) => {
  v = clamp(v, pts.at(-1)[0]);
  for (let k = 1; k < pts.length; k++) if (v <= pts[k][0]) {
    const [a, h] = pts[k - 1], [b, j] = pts[k]; return h + (j - h) * (v - a) / (b - a);
  }
  return pts.at(-1)[1];
};
const spineH = v => profileH(spinePts, v), hubbaLip = v => 1.5 - .9 * clamp(v, 4 * CELL) / (4 * CELL);
const hubbaSteps = [[0, 4 * CELL / 3, 1.5], [4 * CELL / 3, 8 * CELL / 3, 1], [8 * CELL / 3, 4 * CELL, .5]];
const kinkSteps = [[0, CELL, .9], [CELL, 2 * CELL, .6], [2 * CELL, 3 * CELL, .3]];
const stepH = (steps, v) => steps.find(([a, b]) => v >= a && v < b)?.[2] ?? 0;
const rainbowPts = Array.from({ length: 25 }, (_, k) => [CELL / 2, k * 4 * CELL / 24, RAIL_Y + (1.6 - RAIL_Y) * Math.sin(k * Math.PI / 24)]);
const sideRails = (w, d, y, inset = 0.13, kind = 'ledge') => [inset, w - inset].map(u => ({ pts: [[u, 0, y], [u, d, y]], kind }));

// ---------------------------------------------------------------------------------------
// Street-plaza art kit: sunlit concrete decks, painted side panels, glossy rails, wildstyle
// slaps. Everything below is cached at module level (one texture / material per look).
// ---------------------------------------------------------------------------------------
const INK = '#1b1230';
const POP = {
  cyan: '#18d8ff', yellow: '#ffd624', coral: '#ff3b7f', lime: '#a6f226', cobalt: '#2e6bff',
  tangerine: '#ff7a1a', violet: '#8a4bff', mint: '#3ee0b0', white: '#f4f1ea', slate: '#5a6a90',
};
const memo = new Map();
const cached = (key, fn) => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function canvasTex(w, h, draw, { wrap = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Clean, sun-bleached skatepark concrete. */
function concreteBase(g, w, h, seed) {
  const r = rng(seed);
  g.fillStyle = '#e2ddd2'; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 14; k++) {
    const x = r() * w, y = r() * h, rad = 30 + r() * 90, grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, r() < .6 ? 'rgba(255,255,255,.22)' : 'rgba(214,210,200,.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let k = 0; k < w * h / 90; k++) {
    g.fillStyle = r() < .55 ? 'rgba(27,18,48,.07)' : 'rgba(255,255,255,.28)';
    g.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1 + r() * 1.5);
  }
}

function concreteTile() {
  return cached('tex:concrete', () => canvasTex(256, 256, (g, w, h) => {
    concreteBase(g, w, h, 6);
    g.strokeStyle = 'rgba(90,106,144,.3)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  }, { wrap: true }));
}

function chevronRow(g, x0, x1, y, size, step, color, dir = 1) {
  g.fillStyle = color;
  for (let x = x0; x < x1; x += step) {
    const t = size * .45 * dir;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + size / 2, y + t); g.lineTo(x + size, y);
    g.lineTo(x + size, y + t * .8); g.lineTo(x + size / 2, y + t * 1.8); g.lineTo(x, y + t * .8); g.closePath(); g.fill();
  }
}

/** One big outlined chevron pointing along +y (dir 1) or -y (dir -1). */
function bigChevron(g, cx, cy, w, h, color, dir = 1) {
  const t = h * .45 * dir;
  g.beginPath();
  g.moveTo(cx - w / 2, cy - h / 2 * dir); g.lineTo(cx, cy - h / 2 * dir + t); g.lineTo(cx + w / 2, cy - h / 2 * dir);
  g.lineTo(cx + w / 2, cy + h / 2 * dir - t); g.lineTo(cx, cy + h / 2 * dir); g.lineTo(cx - w / 2, cy + h / 2 * dir - t);
  g.closePath(); g.fillStyle = color; g.fill(); g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
}

function sparkle(g, x, y, r, color) {
  g.beginPath();
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = k % 2 ? r * .32 : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.closePath(); g.fillStyle = color; g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
}

function stripeBand(g, x, w, y0, y1, colors) {
  const step = (y1 - y0) / colors.length;
  colors.forEach((c, k) => { g.fillStyle = c; g.fillRect(x, y0 + k * step, w, step + .5); });
  g.fillStyle = INK; g.fillRect(x, y0 - 2, w, 3); g.fillRect(x, y1 - 1, w, 3);
}

/**
 * Deck art spans the whole ramp top once (normalized UVs): canvas top = entry end (v=0),
 * canvas bottom = the coping / far end.
 */
const DECKS = {
  kicker: [256, 512, (g, w, h) => {
    g.save(); g.translate(w / 2, h * .48); g.rotate(-.5);
    stripeBand(g, -w, w * 2, -70, 70, [POP.tangerine, POP.yellow, POP.white, POP.tangerine]);
    g.restore();
    bigChevron(g, w / 2, h * .78, 120, 60, POP.lime, 1);
    stripeBand(g, 0, w, h - 46, h, [POP.yellow, POP.tangerine]);
    chevronRow(g, 6, w, h - 38, 28, 40, INK, 1);
  }],
  quarter: [512, 512, (g, w, h) => {
    g.fillStyle = 'rgba(24,216,255,.18)'; g.fillRect(w * .18, 0, w * .64, h);
    for (const [y, c] of [[h * .3, POP.cyan], [h * .5, POP.coral], [h * .7, POP.cyan]]) bigChevron(g, w / 2, y, 220, 90, c, 1);
    for (let k = 0; k < 9; k++) { g.fillStyle = k % 2 ? POP.yellow : POP.coral; g.beginPath(); g.arc(40 + k * 54, h * .1, 9, 0, Math.PI * 2); g.fill(); }
    stripeBand(g, 0, w, h - 54, h, [POP.coral, POP.white, POP.coral]);
    sparkle(g, w * .12, h * .62, 26, POP.yellow); sparkle(g, w * .88, h * .38, 20, POP.lime);
  }],
  bank: [512, 512, (g, w, h) => {
    g.save(); g.translate(w * .3, h * .5); g.rotate(.62);
    stripeBand(g, -w, w * 2, -90, 90, [POP.violet, POP.cobalt, POP.cyan]);
    g.restore();
    g.fillStyle = POP.yellow;
    for (let k = 0; k < 6; k++) { const x = 300 + (k % 3) * 60, y = 90 + Math.floor(k / 3) * 60; g.fillRect(x - 14, y - 4, 28, 8); g.fillRect(x - 4, y - 14, 8, 28); }
    stripeBand(g, 0, w, h - 44, h, [POP.yellow, POP.yellow]);
    chevronRow(g, 10, w, h - 36, 30, 46, INK, 1);
  }],
  funbox: [256, 512, (g, w, h) => {
    for (const y of [h * .06, h * .14]) chevronRow(g, 28, w - 40, y, 30, 52, POP.coral, 1);
    for (const y of [h * .86, h * .94]) chevronRow(g, 28, w - 40, y, 30, 52, POP.coral, -1);
    stripeBand(g, 0, w, h * .25 - 8, h * .25 + 8, [POP.yellow]);
    stripeBand(g, 0, w, h * .75 - 8, h * .75 + 8, [POP.yellow]);
    for (const x of [6, w - 22]) { g.fillStyle = POP.lime; g.fillRect(x, h * .25, 16, h * .5); g.fillStyle = INK; g.fillRect(x + (x < w / 2 ? 16 : -3), h * .25, 3, h * .5); }
    const cx = w / 2, cy = h / 2;
    for (const [r, c] of [[74, INK], [68, POP.cobalt], [50, POP.white], [32, POP.coral], [14, POP.yellow]]) { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); }
    sparkle(g, cx + 62, cy - 70, 18, POP.mint);
  }],
  spine: [512, 512, (g, w, h) => {
    for (let k = 0; k < 3; k++) {
      bigChevron(g, w / 2, h * (.12 + k * .11), 200 - k * 30, 60, k % 2 ? POP.cyan : POP.cobalt, 1);
      bigChevron(g, w / 2, h * (.88 - k * .11), 200 - k * 30, 60, k % 2 ? POP.cyan : POP.cobalt, -1);
    }
    stripeBand(g, 0, w, h / 2 - 26, h / 2 + 26, [POP.yellow, INK, POP.yellow]);
    for (let k = 0; k < 10; k++) { g.fillStyle = POP.mint; g.beginPath(); g.arc(24 + k * 52, h / 2 + (k % 2 ? 54 : -54), 7, 0, Math.PI * 2); g.fill(); }
  }],
  hubba: [64, 512, (g, w, h) => {
    g.fillStyle = POP.lime; g.fillRect(w - 18, 0, 18, h); g.fillStyle = INK; g.fillRect(w - 21, 0, 3, h);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3;
    for (let y = 30; y < h; y += 70) { g.beginPath(); g.moveTo(w - 30, y); g.lineTo(w - 4, y + 40); g.stroke(); }
  }],
  padDeck: [256, 208, (g, w, h) => {
    g.fillStyle = POP.violet; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.rotate(-.35);
    stripeBand(g, -w, w * 2, -26, 26, [POP.yellow, POP.coral]);
    g.restore();
    sparkle(g, w * .2, h * .25, 22, POP.cyan); sparkle(g, w * .8, h * .75, 18, POP.lime);
    g.lineWidth = 8; g.strokeStyle = INK; g.strokeRect(4, 4, w - 8, h - 8);
  }],
};

function deckMaterial(name) {
  return cached(`deck:${name}`, () => {
    const [w, h, art] = DECKS[name];
    const map = canvasTex(w, h, (g, W, H) => { concreteBase(g, W, H, name.length * 7 + W); art(g, W, H); });
    return toon(0xffffff, { map, roughness: .9, grime: .04, wear: 0 });
  });
}

/**
 * Painted side panel, tileable; side UVs are world-scaled (0.25/unit) so one tile = 4 units
 * and the kick plate / pinstripe / accent band sit at the same heights on every piece.
 */
function sideMaterial(base, accent) {
  return cached(`side:${base}:${accent}`, () => {
    const map = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const y = u => h - u * 64; // world height -> canvas row
      g.fillStyle = INK; g.fillRect(0, y(.16), w, .16 * 64);
      g.fillStyle = POP.white; g.fillRect(0, y(.34), w, 6);
      g.fillStyle = accent; g.fillRect(0, y(.62), w, .24 * 64);
      chevronRow(g, 0, w, y(.58), 14, 32, POP.white, 1);
      g.fillStyle = 'rgba(255,255,255,.22)';
      for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, y(1.6)); g.lineTo(x + 26, y(1.6)); g.lineTo(x + 6, y(.9)); g.lineTo(x - 20, y(.9)); g.closePath(); g.fill(); }
      g.fillStyle = 'rgba(27,18,48,.18)'; g.fillRect(0, y(2.4), w, 3);
    }, { wrap: true });
    return toon(0xffffff, { map, roughness: .5, grime: .03, wear: 0 });
  });
}

/** Paint with a baked specular streak so tubes read glossy under 2-tone shading. */
function glossMap(color, rows = null) {
  return cached(`gloss:${color}:${rows ? rows.join() : ''}`, () => canvasTex(64, rows ? 256 : 4, (g, w, h) => {
    const bands = rows ?? [color];
    bands.forEach((c, k) => {
      const y0 = k * h / bands.length, y1 = (k + 1) * h / bands.length, col = new THREE.Color(c);
      const lite = col.clone().lerp(new THREE.Color(0xffffff), .72).getStyle(), dark = col.clone().lerp(new THREE.Color(0x1b1230), .18).getStyle();
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, c); grad.addColorStop(.16, lite); grad.addColorStop(.26, c); grad.addColorStop(.62, dark); grad.addColorStop(1, c);
      g.fillStyle = grad; g.fillRect(0, y0, w, y1 - y0 + 1);
    });
  }));
}

const glossy = (color, rows) => cached(`glossMat:${color}:${rows ? rows.join() : ''}`, () =>
  toon(0xffffff, { map: glossMap(color, rows), roughness: .2, metalness: .3, grime: 0, wear: 0 }));

// ---- wildstyle graffiti slaps ----------------------------------------------------------
function drawWild(g, text, w, h, { fill, drop, glow, seed }) {
  const r = rng(seed);
  g.lineJoin = 'round'; g.lineCap = 'round';
  // swoosh arrow behind the letters
  g.save(); g.translate(w / 2, h / 2);
  g.beginPath(); g.moveTo(-w * .44, h * .22); g.quadraticCurveTo(0, -h * .5, w * .4, h * .02);
  g.lineWidth = 34; g.strokeStyle = INK; g.stroke(); g.lineWidth = 22; g.strokeStyle = glow; g.stroke();
  g.beginPath(); g.moveTo(w * .34, -h * .14); g.lineTo(w * .47, h * .06); g.lineTo(w * .3, h * .14); g.closePath();
  g.fillStyle = glow; g.fill(); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
  g.restore();
  const size = 150;
  g.font = `italic 900 ${size}px Impact, "Arial Black", sans-serif`;
  const widths = [...text].map(ch => g.measureText(ch).width * .84);
  const total = widths.reduce((a, b) => a + b, 0), scale = Math.min(1.1, (w - 70) / total);
  let x = (w - total * scale) / 2;
  [...text].forEach((ch, k) => {
    const cw = widths[k] * scale;
    g.save();
    g.translate(x + cw / 2, h * .7 + (r() - .5) * 30); g.rotate((r() - .5) * .45); g.scale(scale * (.9 + r() * .25), scale * (.95 + r() * .3));
    g.textAlign = 'center';
    g.lineWidth = 26; g.strokeStyle = INK; g.strokeText(ch, 9, 9);
    g.fillStyle = drop; for (let d = 1; d <= 9; d++) g.fillText(ch, d, d);
    g.lineWidth = 16; g.strokeStyle = INK; g.strokeText(ch, 0, 0);
    const grad = g.createLinearGradient(0, -size * .7, 0, 0);
    grad.addColorStop(0, fill[0]); grad.addColorStop(.55, fill[0]); grad.addColorStop(.56, fill[1]); grad.addColorStop(1, fill[1]);
    g.fillStyle = grad; g.fillText(ch, 0, 0);
    g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(ch, -4, -5);
    g.restore();
    x += cw;
  });
  sparkle(g, w * .1, h * .22, 22, POP.white); sparkle(g, w * .9, h * .78, 16, fill[0]);
  // drips
  g.fillStyle = drop;
  for (let k = 0; k < 4; k++) { const dx = w * (.25 + r() * .5), len = 10 + r() * 24; g.fillRect(dx, h * .78, 5, len); g.beginPath(); g.arc(dx + 2.5, h * .78 + len, 4.5, 0, Math.PI * 2); g.fill(); }
}

const SLAP_SCHEMES = [
  { fill: [POP.yellow, POP.tangerine], drop: POP.coral, glow: POP.cyan },
  { fill: [POP.cyan, POP.cobalt], drop: POP.violet, glow: POP.lime },
  { fill: [POP.coral, POP.violet], drop: POP.cobalt, glow: POP.yellow },
  { fill: [POP.lime, POP.mint], drop: POP.cobalt, glow: POP.coral },
];

function slapMaterial(text, scheme, seed) {
  return cached(`slap:${text}:${scheme}:${seed}`, () => {
    const map = canvasTex(512, 256, (g, w, h) => drawWild(g, text, w, h, { ...SLAP_SCHEMES[scheme], seed }));
    return toon(0xffffff, { map, transparent: true, alphaTest: .05, roughness: .9, wear: 0, grime: 0 });
  });
}

function drawMural(g, w, h) {
  // sky-to-violet split background with bold geometric blocks
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, POP.cyan); bg.addColorStop(.5, '#7fe9ff'); bg.addColorStop(.5, POP.violet); bg.addColorStop(1, POP.cobalt);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.25)';
  for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(80 + k * 150, 90 + (k % 2) * 300, 40 + (k % 3) * 18, 0, Math.PI * 2); g.fill(); }
  stripeBand(g, 0, w, h - 56, h, [POP.yellow, INK]);
  stripeBand(g, 0, w, 0, 26, [POP.coral]);
  g.save(); g.translate(0, 20); drawWild(g, 'GRIND', w, h - 60, { ...SLAP_SCHEMES[0], seed: 31 }); g.restore();
}

const RAINBOW = ['#ff3b7f', '#ff7a1a', '#ffd624', '#a6f226', '#3ee0b0', '#18d8ff', '#2e6bff', '#8a4bff'];

const M = {
  concrete: toon(0xffffff, { map: concreteTile(), roughness: .92, grime: .05, wear: 0 }),
  coping: glossy('#d9eef7'),
  post: toon(0x4b5a88, { roughness: .4, grime: .03 }),
  plate: toon(0xdfe6ee, { roughness: .3, grime: .02 }),
  cap: toon(0x18d8ff, { grime: 0 }),
  yellow: toon(0xffd624, { grime: .02 }),
  cobalt: toon(0x2e6bff, { grime: .02 }),
  coral: toon(0xff3b7f, { grime: .02 }),
  railCyan: glossy(POP.cyan),
  railCoral: glossy(POP.coral),
  railLime: glossy(POP.lime),
  railTangerine: glossy(POP.tangerine),
  railRainbow: glossy('rainbow', RAINBOW),
  mural: toon(0xffffff, { map: canvasTex(1024, 512, drawMural), roughness: .6, grime: .03, wear: 0 }),
};

/** Glossy hazard-yellow roundstock. World.js drag-rails should use this. */
export function railMaterial() {
  return cached('rail', () => glossy(POP.yellow));
}

export function railPostMaterial() {
  return M.post;
}

export function railTubeGeometry(length = 1, radius = 0.1) {
  return new THREE.CylinderGeometry(radius, radius, length, 10, 1);
}

/** Oriented tube from A→B (THREE.Vector3). Same construction world.buildRailMesh uses. */
export function railSegmentGeometry(A, B, radius = 0.1) {
  const len = A.distanceTo(B);
  const geo = railTubeGeometry(len + 0.06, radius);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  geo.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return geo;
}

// ---------------------------------------------------------------------------------------

function add(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}

/**
 * Same surface as ramp() (and therefore height()), split into a deck mesh with whole-piece
 * normalized UVs and a painted side/back mesh with world-scaled UVs. Two draws per ramp.
 */
function paintedRamp(width, depth, height, segments, topMat, sideMat) {
  const src = ramp(width, depth, height, segments, 0xffffff);
  const pos = src.geometry.attributes.position.array; src.geometry.dispose();
  const hw = width / 2, hd = depth / 2, S = .25;
  const top = [], topUv = [], side = [], sideUv = [];
  for (let t = 0; t < pos.length / 9; t++) {
    const isTop = t < segments * 6 && t % 6 < 2, isEnd = t >= segments * 6;
    for (let i = 0; i < 3; i++) {
      const o = t * 9 + i * 3, x = pos[o], y = pos[o + 1], z = pos[o + 2];
      if (isTop) { top.push(x, y, z); topUv.push((x + hw) / width, 1 - (z + hd) / depth); }
      else { side.push(x, y, z); sideUv.push(((isEnd ? x + hw : z + hd)) * S, y * S); }
    }
  }
  const mesh = (p, uv, mat) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m;
  };
  const grp = new THREE.Group();
  grp.add(mesh(top, topUv, topMat), mesh(side, sideUv, sideMat));
  return grp;
}

function localPt(def, u, v, y) {
  return new THREE.Vector3(u - def.fw * CELL / 2, y, v - def.fd * CELL / 2);
}

function paintedRailAlong(g, def, radius = 0.11, mat = railMaterial(), gradient = false) {
  const geos = [];
  for (const path of def.grind ?? []) {
    const n = path.pts.length - 1;
    for (let k = 1; k < path.pts.length; k++) {
      const [u0, v0, y0] = path.pts[k - 1], [u1, v1, y1] = path.pts[k];
      const geo = railSegmentGeometry(localPt(def, u0, v0, y0), localPt(def, u1, v1, y1), radius);
      if (gradient) { // spread the colour bands along the whole bend
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, (k - 1 + uv.getY(i)) / n);
      }
      geos.push(geo);
    }
  }
  if (!geos.length) return;
  const m = new THREE.Mesh(mergeGeometries(geos), mat); geos.forEach(g => g.dispose());
  m.castShadow = true;
  g.add(m);
}

/** Concrete steps with a painted safety nose on each riser. */
function concreteSteps(g, steps, width, centerX = 0, nose = M.yellow) {
  for (const [a, b, h] of steps) {
    const z = (a + b) / 2 - g.userData.depth / 2;
    add(g, new THREE.BoxGeometry(width, h, b - a), M.concrete, centerX, h / 2, z);
    add(g, new THREE.BoxGeometry(width + .01, .1, .07), nose, centerX, h - .046, b - g.userData.depth / 2 - .025);
  }
}

function edgeRails(g, def, mat = M.coping, radius = .055) {
  const geos = [];
  for (const path of def.grind) for (let k = 1; k < path.pts.length; k++) {
    const [u, v, y] = path.pts[k - 1], [a, b, h] = path.pts[k];
    geos.push(railSegmentGeometry(localPt(def, u, v, y), localPt(def, a, b, h), radius));
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat); geos.forEach(g => g.dispose());
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
}

function sticker(g, text, scheme, x, y, z, ry, seed, w = .7) {
  const m = add(g, new THREE.PlaneGeometry(w, w / 2), slapMaterial(text, scheme, seed), x, y, z, 0, ry, 0);
  m.castShadow = false; m.userData.noOutline = true;
}

function railPosts(g, points, w, d) {
  for (const [u, v, y] of points) {
    const x = u - w / 2, z = v - d / 2;
    add(g, new THREE.CylinderGeometry(0.045, 0.05, y, 8), M.post, x, y / 2, z);
    add(g, new THREE.BoxGeometry(0.38, 0.05, 0.38), M.plate, x, 0.03, z);
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8), M.cap, x + 0.12, 0.06, z + 0.12);
  }
}

const HALF_PI = Math.PI / 2;

export const SKATE_PIECES = {
  rail: {
    name: 'Rail', key: '1', fw: 1, fd: 1, category: 'skate', color: '#b7a05a', drag: true,
    blurb: 'Grind for HEAT. Drag rails over ore seams to mine their resources.', height: () => 0,
    grind: [{ pts: [[CELL / 2, 0, RAIL_Y], [CELL / 2, CELL, RAIL_Y]], kind: 'rail' }],
    build() {
      const g = new THREE.Group();
      railPosts(g, [[CELL / 2, CELL / 2, RAIL_Y]], CELL, CELL);
      return g;
    },
  },
  kicker: {
    name: 'Kicker', key: '2', fw: 1, fd: 2, category: 'skate', color: '#aa794a',
    blurb: 'Launch ramp. Air time builds LIFT; aim through a gate.', height: (u, v) => kickerH(v),
    grind: [{ pts: [[0, KICK_LEN, kickerH(KICK_LEN)], [CELL, KICK_LEN, kickerH(KICK_LEN)]], kind: 'coping' }],
    build() {
      const g = new THREE.Group();
      g.add(paintedRamp(CELL, KICK_LEN, kickerH, 14, deckMaterial('kicker'), sideMaterial(POP.tangerine, POP.yellow)));
      const y = kickerH(KICK_LEN);
      add(g, new THREE.CylinderGeometry(0.07, 0.07, CELL, 10), M.coping, 0, y + 0.02, KICK_LEN / 2).rotation.z = HALF_PI;
      for (const s of [1, -1]) sticker(g, 'KICK', 0, s * (CELL / 2 + .012), .5, KICK_LEN / 2 - .65, s * HALF_PI, 3);
      return g;
    },
  },
  quarter: {
    name: 'Quarter Pipe', key: '3', fw: 2, fd: 2, category: 'skate', color: '#889b92', vert: true,
    blurb: 'Vert ramp with grindable coping. Launch for SPIN and LIFT.', height: (u, v) => qpH(v),
    grind: [{ pts: [[0, QP_LEN, qpH(QP_LEN)], [2 * CELL, QP_LEN, qpH(QP_LEN)]], kind: 'coping' }],
    build() {
      const g = new THREE.Group();
      g.add(paintedRamp(2 * CELL, QP_LEN, qpH, 24, deckMaterial('quarter'), sideMaterial(POP.cyan, POP.coral)));
      const y = qpH(QP_LEN);
      add(g, new THREE.CylinderGeometry(0.08, 0.08, 2 * CELL, 10), M.coping, 0, y + 0.02, QP_LEN / 2).rotation.z = HALF_PI;
      add(g, new THREE.BoxGeometry(2 * CELL, 0.18, 0.12), M.coral, 0, y - 0.05, QP_LEN / 2);
      for (const s of [1, -1]) sticker(g, 'VERT', 1, s * (CELL + .012), .8, QP_LEN / 2 - .6, s * HALF_PI, 4, 1.1);
      sticker(g, 'FLY', 2, .5, 2.1, QP_LEN / 2 + .012, 0, 14, 1.4);
      return g;
    },
  },
  railCurve: {
    name: 'Curved Rail', fw: 2, fd: 2, category: 'skate', color: '#b7a05a',
    blurb: 'Quarter-circle rail. Join its cell-edge ends to straight rails.', height: () => 0,
    grind: [{ pts: curvePts, kind: 'rail' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.railCurve;
      railPosts(g, curvePts.filter((_, k) => k % 4 === 0), 2 * CELL, 2 * CELL);
      paintedRailAlong(g, def, 0.11, M.railCyan);
      return g;
    },
  },
  railDown: {
    name: 'Sloped Handrail', fw: 1, fd: 3, category: 'skate', color: '#a1855a',
    blurb: 'Sloped rail: 1.6 high at the front, standard rail height at the far end.', height: () => 0,
    grind: [{ pts: [[CELL / 2, 0, 1.6], [CELL / 2, 3 * CELL, RAIL_Y]], kind: 'rail' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.railDown;
      railPosts(g, [[CELL / 2, 0.15, 1.58], [CELL / 2, 1.5 * CELL, 1.15], [CELL / 2, 3 * CELL - 0.15, 0.73]], CELL, 3 * CELL);
      paintedRailAlong(g, def, 0.11, M.railCoral);
      return g;
    },
  },
  bank: {
    name: 'Bank', fw: 2, fd: 2, category: 'skate', color: '#929080',
    blurb: 'Wide concrete wedge for rolling up and launching.', height: (u, v) => clamp(v, 2 * CELL) / (2 * CELL) * 1.2,
    grind: [{ pts: [[0, 2 * CELL, 1.2], [2 * CELL, 2 * CELL, 1.2]], kind: 'ledge' }],
    build() {
      const g = new THREE.Group();
      g.add(paintedRamp(2 * CELL, 2 * CELL, v => v / (2 * CELL) * 1.2, 1, deckMaterial('bank'), sideMaterial(POP.violet, POP.yellow)));
      add(g, new THREE.BoxGeometry(2 * CELL, 0.08, 0.12), M.coping, 0, 1.22, CELL);
      add(g, new THREE.BoxGeometry(0.1, 1.15, 0.1), M.cobalt, -CELL + 0.08, 0.55, CELL - 0.08);
      add(g, new THREE.BoxGeometry(0.1, 1.15, 0.1), M.cobalt, CELL - 0.08, 0.55, CELL - 0.08);
      for (const s of [1, -1]) sticker(g, 'BANK', 3, s * (CELL + .012), .48, CELL - .6, s * HALF_PI, 5);
      return g;
    },
  },
  funbox: {
    name: 'Funbox', fw: 2, fd: 4, category: 'skate', color: '#858477',
    blurb: 'Ramp up, flat deck, ramp down. Grind either long deck edge.', height: (u, v) => funH(v),
    grind: sideRails(2 * CELL, 4 * CELL, 1).map(gr => ({ ...gr, pts: [[gr.pts[0][0], CELL, 1], [gr.pts[0][0], 3 * CELL, 1]] })),
    build() {
      const g = new THREE.Group();
      g.add(paintedRamp(2 * CELL, 4 * CELL, funH, 4, deckMaterial('funbox'), sideMaterial(POP.coral, POP.lime)));
      for (const x of [-CELL + 0.13, CELL - 0.13]) {
        add(g, new THREE.BoxGeometry(0.1, 0.08, 2 * CELL), M.coping, x, 1.04, 0);
      }
      sticker(g, 'BOX', 0, CELL + .012, .55, 0, HALF_PI, 6, .9);
      sticker(g, 'FUN', 2, -CELL - .012, .55, 0, -HALF_PI, 16, .9);
      return g;
    },
  },
  spine: {
    name: 'Spine', fw: 2, fd: 2, category: 'skate', color: '#aa9068', vert: true,
    blurb: 'Back-to-back plywood quarters. Pop the shared coping or stall on the crest.',
    height: (u, v) => spineH(v),
    grind: [{ pts: [[0, CELL, spineH(CELL)], [2 * CELL, CELL, spineH(CELL)]], kind: 'coping' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.spine;
      g.add(paintedRamp(2 * CELL, 2 * CELL, spineH, SPINE_STEPS, deckMaterial('spine'), sideMaterial(POP.yellow, POP.cobalt)));
      edgeRails(g, def, M.coping, .075);
      // Narrow side braces sit inside the solid profile rather than floating above it.
      for (const x of [-CELL + .07, CELL - .07]) add(g, new THREE.BoxGeometry(.1, spineH(CELL) * .55, .22), M.cobalt, x, spineH(CELL) * .275, 0);
      for (const s of [1, -1]) sticker(g, 'SPINE', 1, s * (CELL + .012), .42, 0, s * HALF_PI, 11);
      return g;
    },
  },
  hubba: {
    name: 'Hubba', fw: 1, fd: 4, category: 'skate', color: '#a19b87',
    blurb: 'Three concrete steps beside a sloping steel-capped ledge: 1.5 down to 0.6.',
    height: (u, v) => u >= CELL - .48 ? hubbaLip(v) : stepH(hubbaSteps, v),
    grind: [{ pts: [[CELL - .06, 0, 1.5], [CELL - .06, 4 * CELL, .6]], kind: 'ledge' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.hubba; g.userData.depth = 4 * CELL;
      concreteSteps(g, hubbaSteps, CELL - .48, -.24, M.yellow);
      const ledge = paintedRamp(.48, 4 * CELL, hubbaLip, 1, deckMaterial('hubba'), sideMaterial(POP.mint, POP.cobalt));
      ledge.position.x = CELL / 2 - .24; g.add(ledge);
      edgeRails(g, def, M.railTangerine, .05);
      sticker(g, 'HUB', 3, -.35, 1.25, -4 * CELL / 6 + .012, 0, 12);
      return g;
    },
  },
  kinkRail: {
    name: 'Kinked Handrail', fw: 1, fd: 5, category: 'skate', color: '#b7a05a',
    blurb: 'Flat, down, flat. A welded handrail over three salvaged concrete steps.',
    height: (u, v) => stepH(kinkSteps, v),
    grind: [{ pts: [[CELL / 2, 0, 1.6], [CELL / 2, CELL, 1.6], [CELL / 2, 3 * CELL, RAIL_Y], [CELL / 2, 5 * CELL, RAIL_Y]], kind: 'rail' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.kinkRail; g.userData.depth = 5 * CELL;
      concreteSteps(g, kinkSteps, CELL, 0, M.coral);
      railPosts(g, [[CELL / 2, .25, 1.6], [CELL / 2, CELL, 1.6], [CELL / 2, 3 * CELL, RAIL_Y], [CELL / 2, 5 * CELL - .25, RAIL_Y]], CELL, 5 * CELL);
      sticker(g, 'KINK', 1, -.45, .76, CELL - 2.5 * CELL + .012, 0, 17, .5);
      paintedRailAlong(g, def, .1, M.railLime); return g;
    },
  },
  rainbowRail: {
    name: 'Rainbow Rail', fw: 1, fd: 4, category: 'skate', color: '#b7a05a',
    blurb: 'Bent roundstock. Standard-height ends, 1.6 at the crown; link to straight rails.',
    height: () => 0, grind: [{ pts: rainbowPts, kind: 'rail' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.rainbowRail;
      railPosts(g, rainbowPts.filter((_, k) => k % 6 === 0), CELL, 4 * CELL);
      paintedRailAlong(g, def, .1, M.railRainbow, true); return g;
    },
  },
  manualPad: {
    name: 'Manual Pad', fw: 2, fd: 3, category: 'skate', color: '#969783',
    blurb: 'Low patched concrete pad. Hold a manual or slide any of its four steel edges.',
    height: () => .35,
    grind: [{ pts: [[0, 0, .35], [2 * CELL, 0, .35], [2 * CELL, 3 * CELL, .35], [0, 3 * CELL, .35], [0, 0, .35]], kind: 'ledge' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.manualPad;
      add(g, new THREE.BoxGeometry(2 * CELL, .35, 3 * CELL), M.concrete, 0, .175, 0);
      // Painted skirt: a thin tangerine shell just outside the concrete faces.
      const skirt = sideMaterial(POP.tangerine, POP.cyan);
      for (const s of [1, -1]) {
        const a = paintedRamp(.01, 3 * CELL, () => .33, 1, skirt, skirt); a.position.x = s * (CELL + .006); g.add(a);
        const b = paintedRamp(2 * CELL, .01, () => .33, 1, skirt, skirt); b.position.z = s * (1.5 * CELL + .006); g.add(b);
      }
      add(g, new THREE.BoxGeometry(1.1, .04, .9), deckMaterial('padDeck'), -.45, .33, -.4);
      edgeRails(g, def, M.coping, .035);
      sticker(g, 'PAD', 0, .9, .18, 1.5 * CELL + .02, 0, 8, .6);
      return g;
    },
  },
  wallride: {
    name: 'Plywood Wall', fw: 1, fd: 3, category: 'skate', color: '#9a865b', wallride: true,
    blurb: 'Tagged plywood wall for wall rides and wall plants.',
    height: u => Math.abs(u - CELL / 2) < 0.24 ? 3.2 : 0,
    grind: [{ pts: [[CELL / 2, 0, 3.2], [CELL / 2, 3 * CELL, 3.2]], kind: 'coping' }],
    build() {
      const g = new THREE.Group();
      add(g, new THREE.BoxGeometry(0.44, 3.2, 3 * CELL), M.mural, 0, 1.6, 0);
      for (const z of [-2.7, 0, 2.7]) add(g, new THREE.BoxGeometry(0.5, 3.2, 0.1), M.yellow, 0, 1.6, z);
      add(g, new THREE.CylinderGeometry(0.06, 0.06, 3 * CELL, 8), M.coping, 0, 3.22, 0).rotation.x = HALF_PI;
      sticker(g, 'RIDE', 2, 0.24, 2.5, 1.4, HALF_PI, 9);
      sticker(g, 'WALL', 3, -0.24, .7, -1.35, -HALF_PI, 19, .9);
      return g;
    },
  },
};
