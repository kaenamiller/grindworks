import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, RAIL_Y } from '../../config.js';
import { toon } from '../../render/toon.js';
import { onFontsReady } from '../../render/labels.js';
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
// Direction G street-port art kit: sunlit warm-cream poured concrete with expansion joints and
// wheel scuffs, slate-charcoal / matte-white side panels with coral or cyan racing stripes,
// brushed-steel coping and glossy amber/cyan roundstock. Restrained, graphic, architectural.
// Everything below is cached at module level (one texture / material per look).
// ---------------------------------------------------------------------------------------
const INK = '#1b2038';
const G = {
  ink: INK, cream: '#efe2c8', creamD: '#e2d4b8', white: '#f0efea', slate: '#2c3548', navy: '#252d40',
  slateBlue: '#7488ad', coral: '#f06438', amber: '#f2b430', cyan: '#24c8f0', steel: '#dce7f2',
  teal: '#2fb5c4', blue: '#3a5a9c',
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

/** Sunlit warm-cream poured concrete: soft trowel mottling, fine aggregate, wheel scuff streaks. */
function concreteBase(g, w, h, seed) {
  const r = rng(seed);
  g.fillStyle = G.cream; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 12; k++) {
    const x = r() * w, y = r() * h, rad = 40 + r() * 110, grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, r() < .55 ? 'rgba(255,250,238,.28)' : 'rgba(214,198,168,.22)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let k = 0; k < w * h / 110; k++) {
    g.fillStyle = r() < .5 ? 'rgba(37,45,64,.06)' : 'rgba(255,252,244,.3)';
    g.fillRect(r() * w, r() * h, 1 + r() * 1.4, 1 + r() * 1.4);
  }
  // Skate-wheel scuffs: long faint streaks running down the deck (roll direction = canvas y).
  g.lineCap = 'round';
  for (let k = 0; k < 7; k++) {
    const x = w * (.12 + r() * .76), y = r() * h * .7, len = h * (.15 + r() * .35), bend = (r() - .5) * w * .08;
    g.strokeStyle = `rgba(37,45,64,${(.05 + r() * .05).toFixed(3)})`; g.lineWidth = 1.5 + r() * 2.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + bend, y + len / 2, x + bend * .4, y + len); g.stroke();
    g.beginPath(); g.moveTo(x + 7, y + 4); g.quadraticCurveTo(x + 7 + bend, y + len / 2, x + 7 + bend * .4, y + len * .9); g.stroke();
  }
}

/** Crisp tooled expansion joints: dark groove + sunlit lip. */
function joints(g, w, h, { cols = 0, rows = 0 } = {}) {
  const line = (x0, y0, x1, y1) => {
    g.strokeStyle = 'rgba(44,53,72,.42)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = 'rgba(255,252,244,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0 + 1.6, y0 + 1.6); g.lineTo(x1 + 1.6, y1 + 1.6); g.stroke();
  };
  for (let k = 1; k < cols; k++) line(k * w / cols, 0, k * w / cols, h);
  for (let k = 1; k < rows; k++) line(0, k * h / rows, w, k * h / rows);
}

function concreteTile() {
  return cached('tex:concrete', () => canvasTex(256, 256, (g, w, h) => {
    concreteBase(g, w, h, 6);
    g.strokeStyle = 'rgba(44,53,72,.32)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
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

/** One crisp directional chevron pointing along +y (dir 1) or -y (dir -1), thin ink keyline. */
function bigChevron(g, cx, cy, w, h, color, dir = 1) {
  const t = h * .45 * dir;
  g.beginPath();
  g.moveTo(cx - w / 2, cy - h / 2 * dir); g.lineTo(cx, cy - h / 2 * dir + t); g.lineTo(cx + w / 2, cy - h / 2 * dir);
  g.lineTo(cx + w / 2, cy + h / 2 * dir - t); g.lineTo(cx, cy + h / 2 * dir); g.lineTo(cx - w / 2, cy + h / 2 * dir - t);
  g.closePath(); g.fillStyle = color; g.fill(); g.lineJoin = 'miter'; g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
}

function sparkle(g, x, y, r, color) {
  g.beginPath();
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, d = k % 2 ? r * .32 : r; g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.closePath(); g.fillStyle = color; g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
}

function stripeBand(g, x, w, y0, y1, colors) {
  const step = (y1 - y0) / colors.length;
  colors.forEach((c, k) => { g.fillStyle = c; g.fillRect(x, y0 + k * step, w, step + .5); });
  g.fillStyle = INK; g.fillRect(x, y0 - 1, w, 2); g.fillRect(x, y1 - 1, w, 2);
}

/** Lip band under the coping: dark-indigo field with crisp slanted safety bars. */
function lipBand(g, w, y0, y1, color) {
  const hh = y1 - y0, bar = hh * .55;
  g.fillStyle = INK; g.fillRect(0, y0, w, hh);
  g.save(); g.beginPath(); g.rect(0, y0 + hh * .22, w, hh * .56); g.clip();
  g.fillStyle = color;
  for (let x = -hh; x < w + hh; x += bar * 2.6) {
    g.beginPath(); g.moveTo(x, y1); g.lineTo(x + bar, y1); g.lineTo(x + bar + hh, y0); g.lineTo(x + hh, y0); g.closePath(); g.fill();
  }
  g.restore();
  g.fillStyle = G.cream; g.fillRect(0, y0 - 4, w, 2);
}

/**
 * Deck art spans the whole ramp top once (normalized UVs): canvas top = entry end (v=0),
 * canvas bottom = the coping / far end.
 */
const DECKS = {
  kicker: [256, 512, (g, w, h) => {
    joints(g, w, h, { cols: 2, rows: 3 });
    g.globalAlpha = .9; bigChevron(g, w / 2, h * .62, 104, 46, G.coral, 1); g.globalAlpha = 1;
    bigChevron(g, w / 2, h * .74, 104, 46, INK, 1);
    lipBand(g, w, h - 40, h, G.amber);
  }],
  quarter: [512, 512, (g, w, h) => {
    joints(g, w, h, { cols: 4, rows: 4 });
    for (const [y, c] of [[h * .4, INK], [h * .55, G.coral], [h * .7, INK]]) bigChevron(g, w / 2, y, 150, 56, c, 1);
    g.fillStyle = G.cyan; g.fillRect(w * .08, 0, 6, h * .86); g.fillRect(w * .92 - 6, 0, 6, h * .86);
    lipBand(g, w, h - 48, h, G.coral);
  }],
  bank: [512, 512, (g, w, h) => {
    joints(g, w, h, { cols: 4, rows: 4 });
    g.save(); g.translate(w * .3, h * .5); g.rotate(.62);
    g.fillStyle = G.slate; g.fillRect(-w, -34, w * 2, 22); g.fillStyle = G.coral; g.fillRect(-w, -8, w * 2, 10);
    g.restore();
    lipBand(g, w, h - 42, h, G.amber);
  }],
  funbox: [256, 512, (g, w, h) => {
    joints(g, w, h, { cols: 2, rows: 4 });
    for (const y of [h * .08]) chevronRow(g, 36, w - 40, y, 28, 56, INK, 1);
    for (const y of [h * .92]) chevronRow(g, 36, w - 40, y, 28, 56, INK, -1);
    stripeBand(g, 0, w, h * .25 - 7, h * .25 + 7, [G.amber]);
    stripeBand(g, 0, w, h * .75 - 7, h * .75 + 7, [G.amber]);
    const cx = w / 2, cy = h / 2;
    for (const [r, c] of [[60, INK], [55, G.white], [40, G.coral], [26, G.white], [12, INK]]) { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); }
  }],
  spine: [512, 512, (g, w, h) => {
    joints(g, w, h, { cols: 4, rows: 4 });
    for (let k = 0; k < 2; k++) {
      bigChevron(g, w / 2, h * (.18 + k * .12), 150 - k * 30, 50, k % 2 ? G.coral : INK, 1);
      bigChevron(g, w / 2, h * (.82 - k * .12), 150 - k * 30, 50, k % 2 ? G.coral : INK, -1);
    }
    stripeBand(g, 0, w, h / 2 - 22, h / 2 + 22, [G.amber, INK, G.amber]);
  }],
  hubba: [64, 512, (g, w, h) => {
    g.fillStyle = G.steel; g.fillRect(w - 16, 0, 16, h); g.fillStyle = INK; g.fillRect(w - 18, 0, 2, h);
    joints(g, w, h, { rows: 6 });
  }],
  rollIn: [256, 512, (g, w, h) => {
    // Steel slipway ribbing + hazard drop-in lip at the top (v = 0), chevrons pointing down the run.
    g.fillStyle = 'rgba(44,53,72,.18)';
    for (let y = h * .2; y < h; y += 28) { g.fillRect(0, y, w, 5); g.fillStyle = 'rgba(255,252,244,.4)'; g.fillRect(0, y + 5, w, 1.5); g.fillStyle = 'rgba(44,53,72,.18)'; }
    stripeBand(g, 0, w, 0, h * .06, [G.amber]);
    g.save(); g.beginPath(); g.rect(0, 0, w, h * .06); g.clip(); g.fillStyle = INK;
    for (let x = -40; x < w + 40; x += 28) { g.beginPath(); g.moveTo(x, h * .06); g.lineTo(x + 12, h * .06); g.lineTo(x + 12 + 30, 0); g.lineTo(x + 30, 0); g.closePath(); g.fill(); }
    g.restore();
    for (const [y, c] of [[h * .34, INK], [h * .46, G.coral], [h * .58, INK]]) bigChevron(g, w / 2, y, 110, 44, c, 1);
    g.fillStyle = G.cyan; g.fillRect(w * .07, h * .08, 5, h * .9); g.fillRect(w * .93 - 5, h * .08, 5, h * .9);
  }],
  padDeck: [256, 208, (g, w, h) => {
    g.fillStyle = G.slate; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.rotate(-.35);
    g.fillStyle = G.coral; g.fillRect(-w, -14, w * 2, 18); g.fillStyle = G.white; g.fillRect(-w, 10, w * 2, 5);
    g.restore();
    g.lineWidth = 6; g.strokeStyle = G.white; g.strokeRect(5, 5, w - 10, h - 10);
  }],
};

/** Subtle concrete edge wear along the deck's long sides: grime falloff + small chipped arrises. */
function edgeWear(g, w, h, seed) {
  const r = rng(seed), band = Math.max(10, w * .06);
  for (const [x0, dir] of [[0, 1], [w, -1]]) {
    const grad = g.createLinearGradient(x0, 0, x0 + band * dir, 0);
    grad.addColorStop(0, 'rgba(44,53,72,.16)'); grad.addColorStop(1, 'rgba(44,53,72,0)');
    g.fillStyle = grad; g.fillRect(Math.min(x0, x0 + band * dir), 0, band, h);
    for (let k = 0; k < 14; k++) {
      const y = r() * h, len = 4 + r() * 14, d = 1.5 + r() * 3;
      g.fillStyle = 'rgba(37,45,64,.22)'; g.fillRect(dir > 0 ? x0 : x0 - d, y, d, len);
      g.fillStyle = 'rgba(255,252,244,.35)'; g.fillRect(dir > 0 ? x0 + d : x0 - d - 1, y, 1, len);
    }
  }
}

function deckMaterial(name) {
  return cached(`deck:${name}`, () => {
    const [w, h, art] = DECKS[name];
    const wear = name !== 'hubba' && name !== 'padDeck';
    const map = canvasTex(w, h, (g, W, H) => { concreteBase(g, W, H, name.length * 7 + W); art(g, W, H); if (wear) edgeWear(g, W, H, name.length * 13); });
    return toon(0xffffff, { map, roughness: .9, grime: .04, wear: 0 });
  });
}

/**
 * Painted side panel, tileable; side UVs are world-scaled (0.25/unit) so one tile = 4 units
 * and the kick plate / pinstripe / racing stripe sit at the same heights on every piece.
 * Bases: slate-charcoal or matte architectural white; accents: safety coral / amber / cyan.
 */
function sideMaterial(base, accent) {
  return cached(`side:${base}:${accent}`, () => {
    const map = canvasTex(256, 256, (g, w, h) => {
      const dark = new THREE.Color(base).getHSL({}).l < .4;
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const y = u => h - u * 64; // world height -> canvas row
      // Kick plate + pinstripe.
      g.fillStyle = dark ? '#161b2b' : G.navy; g.fillRect(0, y(.16), w, .16 * 64);
      g.fillStyle = dark ? G.white : G.slateBlue; g.fillRect(0, y(.3), w, 3);
      // Racing stripe: one bold band and a thin companion line.
      g.fillStyle = accent; g.fillRect(0, y(.62), w, .2 * 64);
      g.fillRect(0, y(.72), w, 4);
      // Clean stencil registration marks + panel seams every 2 m.
      g.fillStyle = dark ? 'rgba(240,239,234,.55)' : 'rgba(27,32,56,.55)';
      for (let x = 24; x < w; x += 128) { g.fillRect(x, y(1.05), 22, 4); g.fillRect(x, y(1.05) - 9, 4, 13); }
      g.fillStyle = dark ? 'rgba(0,0,0,.22)' : 'rgba(44,53,72,.16)';
      for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 2, y(.3));
      g.fillStyle = dark ? 'rgba(255,255,255,.07)' : 'rgba(44,53,72,.12)'; g.fillRect(0, y(2.4), w, 3);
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
      const lite = col.clone().lerp(new THREE.Color(0xffffff), .72).getStyle(), dark = col.clone().lerp(new THREE.Color(INK), .2).getStyle();
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, c); grad.addColorStop(.16, lite); grad.addColorStop(.26, c); grad.addColorStop(.62, dark); grad.addColorStop(1, c);
      g.fillStyle = grad; g.fillRect(0, y0, w, y1 - y0 + 1);
    });
  }));
}

const glossy = (color, rows) => cached(`glossMat:${color}:${rows ? rows.join() : ''}`, () =>
  toon(0xffffff, { map: glossMap(color, rows), roughness: .2, metalness: .3, grime: 0, wear: 0 }));

/** Brushed bright steel: fine horizontal grain + a soft baked highlight. */
function brushedMap() {
  return cached('brushed', () => canvasTex(64, 64, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0), c = new THREE.Color(G.steel);
    grad.addColorStop(0, G.steel); grad.addColorStop(.18, '#ffffff'); grad.addColorStop(.3, G.steel);
    grad.addColorStop(.66, c.clone().lerp(new THREE.Color(G.slateBlue), .35).getStyle()); grad.addColorStop(1, G.steel);
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    const r = rng(23);
    for (let k = 0; k < 90; k++) { g.fillStyle = r() < .5 ? 'rgba(255,255,255,.25)' : 'rgba(44,53,72,.08)'; g.fillRect(r() * w, 0, 1, h); }
  }, { wrap: true }));
}

// ---- graffiti (wall murals) & stencil plates (ramp signage) -----------------------------
function drawWild(g, text, w, h, { fill, drop, glow, seed }) {
  const r = rng(seed);
  g.lineJoin = 'round'; g.lineCap = 'round';
  // swoosh arrow behind the letters
  g.save(); g.translate(w / 2, h / 2);
  g.beginPath(); g.moveTo(-w * .44, h * .22); g.quadraticCurveTo(0, -h * .5, w * .4, h * .02);
  g.lineWidth = 30; g.strokeStyle = INK; g.stroke(); g.lineWidth = 20; g.strokeStyle = glow; g.stroke();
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
    g.translate(x + cw / 2, h * .7 + (r() - .5) * 26); g.rotate((r() - .5) * .38); g.scale(scale * (.9 + r() * .22), scale * (.95 + r() * .26));
    g.textAlign = 'center';
    g.lineWidth = 24; g.strokeStyle = INK; g.strokeText(ch, 8, 8);
    g.fillStyle = drop; for (let d = 1; d <= 8; d++) g.fillText(ch, d, d);
    g.lineWidth = 14; g.strokeStyle = INK; g.strokeText(ch, 0, 0);
    const grad = g.createLinearGradient(0, -size * .7, 0, 0);
    grad.addColorStop(0, fill[0]); grad.addColorStop(.55, fill[0]); grad.addColorStop(.56, fill[1]); grad.addColorStop(1, fill[1]);
    g.fillStyle = grad; g.fillText(ch, 0, 0);
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.8)'; g.strokeText(ch, -4, -5);
    g.restore();
    x += cw;
  });
  sparkle(g, w * .1, h * .22, 18, G.white);
}

// Mural schemes follow Direction G's harbour graffiti: teal / coral / amber / slate-violet.
const SLAP_SCHEMES = [
  { fill: [G.amber, G.coral], drop: G.navy, glow: G.cyan, tab: G.coral },
  { fill: [G.cyan, G.teal], drop: G.navy, glow: G.coral, tab: G.cyan },
  { fill: [G.coral, '#d9524a'], drop: G.navy, glow: G.amber, tab: G.amber },
  { fill: [G.white, G.slateBlue], drop: G.navy, glow: G.coral, tab: G.cyan },
];

/** Clean stencil plate: matte-white field, slanted accent tab with chevrons, ink stencil type. */
function drawStencilPlate(g, text, w, h, { tab }) {
  g.clearRect(0, 0, w, h);
  const x0 = 10, y0 = 46, pw = w - 20, ph = h - 92;
  g.fillStyle = G.white; g.fillRect(x0, y0, pw, ph);
  g.fillStyle = tab; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + 110, y0); g.lineTo(x0 + 80, y0 + ph); g.lineTo(x0, y0 + ph); g.closePath(); g.fill();
  g.lineWidth = 9; g.strokeStyle = INK; g.lineJoin = 'miter';
  for (const dx of [0, 30]) { g.beginPath(); g.moveTo(x0 + 22 + dx, y0 + ph * .28); g.lineTo(x0 + 44 + dx, y0 + ph * .5); g.lineTo(x0 + 22 + dx, y0 + ph * .72); g.stroke(); }
  g.fillStyle = INK; g.fillRect(x0, y0, pw, 5); g.fillRect(x0, y0 + ph - 5, pw, 5);
  g.font = `700 ${Math.round(ph * .62)}px "Stardos Stencil", "Arial Narrow", Impact, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = INK; g.fillText(text, x0 + 110 + (pw - 120) / 2, y0 + ph / 2 + 4, pw - 140);
}

function slapMaterial(text, scheme, seed) {
  return cached(`slap:${text}:${scheme}:${seed}`, () => {
    const draw = (g, w, h) => drawStencilPlate(g, text, w, h, SLAP_SCHEMES[scheme]);
    const map = canvasTex(512, 256, draw);
    // Redraw once the stencil display face has loaded.
    onFontsReady(() => { draw(map.image.getContext('2d'), 512, 256); map.needsUpdate = true; });
    const m = toon(0xffffff, { map, transparent: true, alphaTest: .05, roughness: .9, wear: 0, grime: 0 });
    m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;   // 12 mm off its face
    return m;
  });
}

function drawMural(g, w, h) {
  // Harbour-wall mural: slate-blue to navy field, soft teal/coral blocks, crisp wildstyle.
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#8fa3c6'); bg.addColorStop(.5, G.slateBlue); bg.addColorStop(.5, G.slate); bg.addColorStop(1, G.navy);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(47,181,196,.35)';
  for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(90 + k * 170, 90 + (k % 2) * 300, 42 + (k % 3) * 16, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(240,100,56,.3)';
  for (let k = 0; k < 4; k++) { g.save(); g.translate(150 + k * 240, h * .5); g.rotate(.5); g.fillRect(-18, -h, 36, h * 2); g.restore(); }
  stripeBand(g, 0, w, h - 50, h, [G.amber, INK]);
  stripeBand(g, 0, w, 0, 20, [G.coral]);
  g.save(); g.translate(0, 20); drawWild(g, 'GRIND', w, h - 60, { ...SLAP_SCHEMES[0], seed: 31 }); g.restore();
}

// Rainbow rail, Direction G edition: coral → amber → cream → teal → cyan → harbour blue.
const RAINBOW = [G.coral, '#f58a3a', G.amber, '#f4dc8c', '#8fd3b6', G.teal, G.cyan, G.blue];

const M = {
  concrete: toon(0xffffff, { map: concreteTile(), roughness: .92, grime: .05, wear: 0 }),
  coping: toon(0xffffff, { map: brushedMap(), roughness: .2, metalness: .6, grime: 0, wear: 0 }),
  post: toon(G.slate, { roughness: .4, grime: .03 }),
  plate: toon('#d8d4ca', { roughness: .3, grime: .02 }),
  cap: toon(G.cyan, { grime: 0 }),
  yellow: toon(G.amber, { grime: .02 }),
  cobalt: toon(G.navy, { grime: .02 }),
  coral: toon(G.coral, { grime: .02 }),
  railCyan: glossy(G.cyan),
  railCoral: glossy(G.coral),
  railLime: glossy(G.cyan),
  railTangerine: glossy(G.coral),
  railRainbow: glossy('rainbow', RAINBOW),
  mural: toon(0xffffff, { map: canvasTex(1024, 512, drawMural), roughness: .6, grime: .03, wear: 0 }),
  flange: toon('#2a3142', { roughness: .45, metalness: .5, grime: .04 }),
};

/** Glossy safety-amber roundstock. World.js drag-rails should use this. */
export function railMaterial() {
  return cached('rail', () => glossy(G.amber));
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

// ---- grounding: beveled dark-charcoal steel base flange (contact apron) -------------------------
const FLANGE_H = .1, FLANGE_OUT = .09, FLANGE_MIN = .02;
/**
 * One flange run along a polyline at the piece's base. pts = [[x, z, h], ...] in piece-local
 * coords on the footprint edge; (ox, oz) = outward unit direction. Profile (inner → outer): flat
 * cap at height h, 45°-ish bevel, thin toe lip at the floor; both ends capped. Purely visual —
 * the piece's footprint, height() and grind paths are unchanged.
 */
function flangeRun(out, pts, ox, oz, reach = FLANGE_OUT) {
  const prof = ([x, z, h]) => {
    h = Math.max(FLANGE_MIN, h);
    const at = (d, y) => [x + ox * d, y, z + oz * d];
    return [at(-.002, 0), at(-.002, h), at(reach * .32, h), at(reach * .92, .016), at(reach, 0)];
  };
  const tri = (a, b, c, ex, ey, ez) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * ex + ny * ey + nz * ez < 0) out.push(...a, ...c, ...b); else out.push(...a, ...b, ...c);
  };
  const quad = (a, b, c, d, e) => { tri(a, b, c, ...e); tri(a, c, d, ...e); };
  const P = pts.map(prof);
  for (let k = 1; k < P.length; k++) {
    const A = P[k - 1], B = P[k];
    quad(A[1], A[2], B[2], B[1], [0, 1, 0]);              // flat cap
    quad(A[2], A[3], B[3], B[2], [ox, 1, oz]);            // bevel
    quad(A[3], A[4], B[4], B[3], [ox, .1, oz]);           // toe lip
  }
  const tx = pts.at(-1)[0] - pts[0][0], tz = pts.at(-1)[1] - pts[0][1], tl = Math.hypot(tx, tz) || 1;
  for (const [Q, sg] of [[P[0], -1], [P.at(-1), 1]]) {
    const e = [sg * tx / tl, 0, sg * tz / tl];
    for (let i = 1; i < 4; i++) tri(Q[0], Q[i], Q[i + 1], ...e);
  }
}

/**
 * Ground a piece: flange along each requested footprint edge ('L' = -x, 'R' = +x, 'F' = -z entry,
 * 'B' = +z far end). hL/hR sample the side height along v (0..depth); front/back use hF/hB.
 * Side runs extend past the corners so adjoining runs meet cleanly.
 */
function addFlange(g, width, depth, { edges = 'LRB', hSide = () => FLANGE_H, hEnd = FLANGE_H, segs = 1, reach = FLANGE_OUT } = {}) {
  const hw = width / 2, hd = depth / 2, out = [];
  const sideH = v => Math.min(FLANGE_H, hSide(v));
  for (const [edge, sx] of [['L', -1], ['R', 1]]) if (edges.includes(edge)) {
    const pts = [];
    const z0 = edges.includes('F') ? -hd - reach : -hd, z1 = edges.includes('B') ? hd + reach : hd;
    for (let k = 0; k <= segs; k++) {
      const v = depth * k / segs;
      pts.push([sx * hw, k === 0 ? z0 : k === segs ? z1 : v - hd, sideH(v)]);
    }
    flangeRun(out, pts, sx, 0, reach);
  }
  for (const [edge, sz] of [['F', -1], ['B', 1]]) if (edges.includes(edge)) {
    flangeRun(out, [[-hw, sz * hd, Math.min(FLANGE_H, hEnd)], [hw, sz * hd, Math.min(FLANGE_H, hEnd)]], 0, sz, reach);
  }
  if (!out.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, M.flange); m.receiveShadow = true; m.castShadow = false;
  m.name = 'groundFlange'; g.add(m);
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

// ---------------------------------------------------------------------------------------
// Drydock kit: futuristic harbour-yard pieces in the same Direction G language. Riveted hull
// plate, slate tread-plate decks, amber/ink hazard trim and glowing cyan mag-lev emitters.
// Surfaces below are built from the exact height(u, v) the physics reads.
// ---------------------------------------------------------------------------------------
const DD_W = 2 * CELL;
const smoother = t => { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (6 * t - 15) + 10); };

/** Riveted hull plate: pale steel panels with seams, rivet rows and soft weld streaks (1 tile = 4 m). */
function hullMap() {
  return cached('tex:hull', () => canvasTex(256, 256, (g, w, h) => {
    const r = rng(41);
    g.fillStyle = '#c3ceda'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 4; k++) for (let j = 0; j < 2; j++) {
      const x = j * w / 2, y = k * h / 4 + (j ? h / 8 : 0);
      g.fillStyle = `rgba(${r() < .5 ? '255,255,255' : '116,136,173'},${(.06 + r() * .1).toFixed(3)})`;
      g.fillRect(x, y, w / 2, h / 4);
    }
    g.fillStyle = 'rgba(37,45,64,.45)';
    for (let k = 0; k <= 4; k++) g.fillRect(0, k * h / 4 - 1, w, 2);
    g.fillRect(w / 2 - 1, 0, 2, h); g.fillRect(0, 0, 2, h);
    for (let k = 0; k <= 4; k++) for (let x = 8; x < w; x += 16) {
      g.fillStyle = 'rgba(37,45,64,.5)'; g.beginPath(); g.arc(x, k * h / 4 + 6, 2.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(x - 1.5, k * h / 4 + 4, 1.5, 1.5);
    }
    for (let y = 8; y < h; y += 16) for (const x of [6, w / 2 + 6]) {
      g.fillStyle = 'rgba(37,45,64,.5)'; g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
    }
    for (let k = 0; k < 6; k++) {
      g.fillStyle = 'rgba(44,53,72,.08)'; g.fillRect(r() * w, r() * h, 2 + r() * 3, 20 + r() * 50);
    }
  }, { wrap: true }));
}

/** Slate diamond tread plate for decks and pads (1 tile = 2 m). */
function treadMap() {
  return cached('tex:tread', () => canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#4a5570'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < w; x += 16) {
      g.save(); g.translate(x + 4, y + 4); g.rotate(((x + y) / 16) % 2 ? .7 : -.7);
      g.fillStyle = 'rgba(220,231,242,.35)'; g.fillRect(-5, -1.3, 10, 2.6);
      g.fillStyle = 'rgba(20,24,40,.35)'; g.fillRect(-5, 1.3, 10, 1);
      g.restore();
    }
    g.strokeStyle = 'rgba(20,24,40,.5)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  }, { wrap: true }));
}

/** Amber / ink 45° hazard stripes (tileable). */
function hazardMap() {
  return cached('tex:hazard', () => canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = INK; g.fillRect(0, 0, w, h); g.fillStyle = G.amber;
    for (let x = -w; x < w * 2; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
  }, { wrap: true }));
}

/** Mag-lev emitter disc: navy plate, cyan chevron fan and stencil LIFT type. */
function emitterMap() {
  return cached('tex:emitter', () => canvasTex(256, 256, (g, w, h) => {
    const cx = w / 2, cy = h / 2;
    g.fillStyle = G.navy; g.fillRect(0, 0, w, h);
    for (const [r, c] of [[124, INK], [118, '#1e3a58'], [70, G.navy]]) { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); }
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(cx, cy); g.rotate(k * Math.PI / 2);
      for (let j = 0; j < 3; j++) bigChevron(g, 0, -78 - j * 14, 54 - j * 10, 18, j ? G.teal : G.cyan, -1);
      g.restore();
    }
    g.fillStyle = G.cyan; g.font = '900 34px "Arial Narrow", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('LIFT', cx, cy);
  }));
}

const DD = {
  hull: toon(0xffffff, { map: hullMap(), roughness: .42, metalness: .35, grime: .05, wear: 0 }),
  tread: toon(0xffffff, { map: treadMap(), roughness: .5, metalness: .4, grime: .04, wear: 0 }),
  hazard: toon(0xffffff, { map: hazardMap(), roughness: .6, grime: .03, wear: 0 }),
  emitter: toon(0xffffff, { map: emitterMap(), roughness: .3, grime: 0, wear: 0, emissive: 0x0b4a63, emissiveIntensity: .6 }),
  glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(G.cyan).multiplyScalar(1.9), toneMapped: false }),
  glowCoral: new THREE.MeshBasicMaterial({ color: new THREE.Color(G.coral).multiplyScalar(1.4), toneMapped: false }),
  frame: toon('#3a4458', { roughness: .4, metalness: .5, grime: .04 }),
};

/**
 * Overlay/decal variant of a surface material: pulled toward the camera with polygonOffset so a tread plate,
 * hazard strip or deck pad that rests a couple of centimetres above its base surface never z-fights at range
 * (24-bit depth with near 0.25 m resolves only ~d²/4.2e6 m — 4 mm is lost beyond ~130 m).
 * Always pair with >= 1.5 cm of real separation.
 */
const _decals = new Map();
function decal(mat) {
  let d = _decals.get(mat);
  if (!d) {
    d = mat.clone();
    d.polygonOffset = true; d.polygonOffsetFactor = -2; d.polygonOffsetUnits = -2;
    _decals.set(mat, d);
  }
  return d;
}

/** Unlit glow parts never cast shadows or get ink outlines. */
function glowPart(m) { m.castShadow = m.receiveShadow = false; m.userData.noOutline = true; return m; }

/** Triangle with winding chosen so its normal faces (ex, ey, ez). */
function pushTri(out, a, b, c, ex, ey, ez) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * ex + ny * ey + nz * ez < 0) out.push(...a, ...c, ...b); else out.push(...a, ...b, ...c);
}

function triMesh(pos, uv, mat) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m;
}

/**
 * Smooth heightfield piece: top grid sampled from the physics height(u, v) (world-scaled UVs,
 * `S` per metre) plus painted skirts down to the ground on all four footprint edges.
 */
function surfacePiece(width, depth, height, nu, nv, topMat, sideMat, S = .25) {
  const hw = width / 2, hd = depth / 2, P = (u, v) => [u - hw, height(u, v), v - hd];
  const top = [], topUv = [];
  for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) {
    const u0 = iu * width / nu, u1 = (iu + 1) * width / nu, v0 = iv * depth / nv, v1 = (iv + 1) * depth / nv;
    const a = P(u0, v0), b = P(u1, v0), c = P(u0, v1), d = P(u1, v1);
    if (Math.max(a[1], b[1], c[1], d[1]) < .002) continue;   // flush with the floor: let the ground show (no z-fighting)
    // Split each quad along whichever diagonal keeps the surface closest to height() (crisp ridges / creases).
    const alt = Math.abs(height((u0 + u1) / 2, (v0 + v1) / 2) - (a[1] + d[1]) / 2) > Math.abs(height((u0 + u1) / 2, (v0 + v1) / 2) - (b[1] + c[1]) / 2);
    const tris = alt ? [[a, c, b], [b, c, d]] : [[a, c, d], [a, d, b]];
    for (const t of tris) {
      const pre = top.length; pushTri(top, ...t, 0, 1, 0);
      for (let k = pre; k < top.length; k += 3) topUv.push((top[k] + hw) * S, (top[k + 2] + hd) * S);
    }
  }
  const side = [], sideUv = [];
  const edge = (pts, ox, oz) => {
    for (let k = 1; k < pts.length; k++) {
      const A = pts[k - 1], B = pts[k];
      if (A[1] < .002 && B[1] < .002) continue;
      const a0 = [A[0], 0, A[2]], b0 = [B[0], 0, B[2]];
      const pre = side.length;
      pushTri(side, a0, b0, B, ox, 0, oz); pushTri(side, a0, B, A, ox, 0, oz);
      for (let j = pre; j < side.length; j += 3) sideUv.push((ox ? side[j + 2] : side[j]) * S, side[j + 1] * S);
    }
  };
  const run = (n, f) => Array.from({ length: n + 1 }, (_, k) => f(k / n));
  edge(run(nu, t => P(t * width, 0)), 0, -1);
  edge(run(nu, t => P(t * width, depth)), 0, 1);
  edge(run(nv, t => P(0, t * depth)), -1, 0);
  edge(run(nv, t => P(width, t * depth)), 1, 0);
  const grp = new THREE.Group();
  grp.add(triMesh(top, topUv, topMat));
  if (side.length) grp.add(triMesh(side, sideUv, sideMat));
  return grp;
}

/** Merged tube run through local [u, v, y] points (visual only). */
function tubeAlong(g, def, pts, radius, mat, glow = false) {
  const geos = [];
  for (let k = 1; k < pts.length; k++) geos.push(railSegmentGeometry(localPt(def, ...pts[k - 1]), localPt(def, ...pts[k]), radius));
  const m = new THREE.Mesh(mergeGeometries(geos), mat); geos.forEach(x => x.dispose());
  m.castShadow = !glow; m.receiveShadow = !glow;
  if (glow) glowPart(m);
  g.add(m); return m;
}

const arcPts = (cu, cv, r, a0, a1, y, n = 12) => Array.from({ length: n + 1 }, (_, k) => {
  const a = a0 + (a1 - a0) * k / n; return [cu + r * Math.cos(a), cv + r * Math.sin(a), typeof y === 'function' ? y(a) : y];
});

// ---- Drydock profiles (shared by physics, grind paths and artwork) ----
const QP_TOP = qpH(QP_LEN);
const cornerInH = (u, v) => qpH(Math.hypot(u, v));
const OUT_RC = .1;   // outside corner: tiny bollard-capped coping radius so it welds to both neighbours' coping (GRIND_JOIN)
const cornerOutH = (u, v) => qpH(QP_LEN - Math.hypot(u, QP_LEN - v));
const MAG_H = .22, MAG_CH = .5;
const magH = (u, v) => MAG_H * Math.min(1, Math.max(0, Math.min(u, v, DD_W - u, DD_W - v)) / MAG_CH);
const PYR_W = 3 * CELL, PYR_TOP = 1.4, PYR_FLAT = 1, PYR_RUN = PYR_W / 2 - PYR_FLAT;
const pyrH = (u, v) => PYR_TOP * Math.max(0, Math.min(1, (PYR_W / 2 - Math.max(Math.abs(u - PYR_W / 2), Math.abs(v - PYR_W / 2))) / PYR_RUN));
const ROLL_D = 3 * CELL, ROLL_TOP = 2.6, ROLL_FLAT = 1;
const rollH = v => v <= ROLL_FLAT ? ROLL_TOP : ROLL_TOP * (1 - smoother((v - ROLL_FLAT) / (ROLL_D - ROLL_FLAT)));
const CW_D = 4 * CELL, CW_Y = 2.6, CW_T = .26, CW_RAIL = 3.25;
const CW_LEG = [[.1, .4], [CELL - .4, CELL - .1]];
const CW_END = [[.1, .55], [CW_D - .55, CW_D - .1]];
const WALL_R0 = 3.5, WALL_R1 = 3.98, WALL_H = 3.0, KICK_R = 2.95, KICK_H = .35;
const curvedWallH = (u, v) => {
  const r = Math.hypot(u, v);
  if (r >= WALL_R0 && r <= WALL_R1) return WALL_H;
  if (r > KICK_R && r < WALL_R0) return KICK_H * ((r - KICK_R) / (WALL_R0 - KICK_R)) ** 2;
  return 0;
};
const EG_BANK = 1.5 * CELL, EG_GAP = 2.2 * CELL, EG_D = 4 * CELL, EG_LIP = 1.1, EG_DECK = 1.25;
const euroH = v => v < EG_BANK ? EG_LIP * clamp(v, EG_BANK) / EG_BANK : v < EG_GAP ? 0 : EG_DECK;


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
      g.add(paintedRamp(CELL, KICK_LEN, kickerH, 14, deckMaterial('kicker'), sideMaterial(G.slate, G.coral)));
      addFlange(g, CELL, KICK_LEN, { edges: 'LRB', hSide: kickerH, segs: 14 });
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
      g.add(paintedRamp(2 * CELL, QP_LEN, qpH, 24, deckMaterial('quarter'), sideMaterial(G.white, G.cyan)));
      addFlange(g, 2 * CELL, QP_LEN, { edges: 'LRB', hSide: qpH, segs: 24, reach: .11 });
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
      g.add(paintedRamp(2 * CELL, 2 * CELL, v => v / (2 * CELL) * 1.2, 1, deckMaterial('bank'), sideMaterial(G.slate, G.amber)));
      addFlange(g, 2 * CELL, 2 * CELL, { edges: 'LRB', hSide: v => v / (2 * CELL) * 1.2, segs: 8, reach: .1 });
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
      g.add(paintedRamp(2 * CELL, 4 * CELL, funH, 4, deckMaterial('funbox'), sideMaterial(G.white, G.coral)));
      addFlange(g, 2 * CELL, 4 * CELL, { edges: 'LR', hSide: funH, segs: 16, reach: .1 });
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
      g.add(paintedRamp(2 * CELL, 2 * CELL, spineH, SPINE_STEPS, deckMaterial('spine'), sideMaterial(G.slate, G.cyan)));
      addFlange(g, 2 * CELL, 2 * CELL, { edges: 'LR', hSide: spineH, segs: SPINE_STEPS, reach: .1 });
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
      const ledge = paintedRamp(.48, 4 * CELL, hubbaLip, 1, deckMaterial('hubba'), sideMaterial(G.white, G.coral));
      ledge.position.x = CELL / 2 - .24; g.add(ledge);
      addFlange(g, CELL, 4 * CELL, { edges: 'LRFB', hEnd: .5, segs: 1 });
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
      // Painted skirt: a thin slate-charcoal shell just outside the concrete faces.
      const skirt = sideMaterial(G.slate, G.coral);
      for (const s of [1, -1]) {
        const a = paintedRamp(.01, 3 * CELL, () => .33, 1, skirt, skirt); a.position.x = s * (CELL + .016); g.add(a);
        const b = paintedRamp(2 * CELL, .01, () => .33, 1, skirt, skirt); b.position.z = s * (1.5 * CELL + .016); g.add(b);
      }
      add(g, new THREE.BoxGeometry(1.1, .04, .9), decal(deckMaterial('padDeck')), -.45, .345, -.4);   // top 1.5 cm proud (was coplanar)
      edgeRails(g, def, M.coping, .035);
      addFlange(g, 2 * CELL + .022, 3 * CELL + .022, { edges: 'LRFB', reach: .07 });
      sticker(g, 'PAD', 0, .9, .21, 1.5 * CELL + .03, 0, 8, .56);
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

  // ===================== Drydock kit =====================
  magLift: {
    name: 'Mag-Lift Launch Pad', fw: 2, fd: 2, category: 'skate', color: '#24c8f0',
    blurb: 'Roll onto the glowing coil: a mag-lev kick fires you straight up for big LIFT.',
    height: magH, grind: [],
    // Rolling over the emitter (within `radius` of the pad centre) fires a vertical launch (skater.js updatePieceEffects).
    launchPad: { vy: 13.5, liftEnergy: 3, radius: 1.45, cooldown: .45, minSpeed: .8, points: 150 },
    build() {
      const g = new THREE.Group();
      g.add(surfacePiece(DD_W, DD_W, magH, 16, 16, DD.tread, DD.frame, .5));
      // Hazard trim around the chamfer crest, glowing coil ring and chevron emitter plate (all flush, purely visual).
      const y = MAG_H + .016, t = .14, L = DD_W - 2 * MAG_CH;
      for (const [x, z, w, d] of [[0, -L / 2 - t / 2, L + 2 * t, t], [0, L / 2 + t / 2, L + 2 * t, t], [-L / 2 - t / 2, 0, t, L], [L / 2 + t / 2, 0, t, L]]) {
        const m = add(g, new THREE.PlaneGeometry(w, d).rotateX(-HALF_PI), decal(DD.hazard), x, y, z); m.castShadow = false;
      }
      const disc = add(g, new THREE.CircleGeometry(1.05, 40).rotateX(-HALF_PI), decal(DD.emitter), 0, y, 0); disc.castShadow = false;
      glowPart(add(g, new THREE.TorusGeometry(1.18, .06, 8, 48).rotateX(HALF_PI), DD.glow, 0, y + .01, 0));
      glowPart(add(g, new THREE.TorusGeometry(.42, .03, 6, 32).rotateX(HALF_PI), DD.glow, 0, y + .008, 0));
      for (let k = 0; k < 4; k++) {
        const a = k * HALF_PI + Math.PI / 4;
        add(g, new THREE.CylinderGeometry(.09, .11, .06, 10), M.coping, Math.cos(a) * 1.38, y + .02, Math.sin(a) * 1.38);
        glowPart(add(g, new THREE.CylinderGeometry(.05, .05, .02, 10), DD.glow, Math.cos(a) * 1.38, y + .055, Math.sin(a) * 1.38));
      }
      addFlange(g, DD_W, DD_W, { edges: 'LRFB', hSide: () => .02, hEnd: .02, reach: .06 });
      return g;
    },
  },
  quarterCornerIn: {
    name: 'Inside Corner Quarter', fw: 2, fd: 2, category: 'skate', color: '#8fa3c6', vert: true,
    blurb: 'Bowl corner: joins two perpendicular quarter pipes with one curved coping lip.',
    height: cornerInH,
    grind: [{ pts: arcPts(0, 0, QP_LEN, HALF_PI, 0, QP_TOP, 16), kind: 'coping' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.quarterCornerIn;
      g.add(surfacePiece(DD_W, DD_W, cornerInH, 36, 36, DD.hull, sideMaterial(G.white, G.cyan)));
      addFlange(g, DD_W, DD_W, { edges: 'RB', reach: .11 });
      paintedRailAlong(g, def, .08, M.coping);
      tubeAlong(g, def, arcPts(0, 0, QP_LEN - .02, 0, HALF_PI, QP_TOP - .13, 24), .07, M.coral);
      // Cyan pinstripe painted around the transition, flush on the deck.
      tubeAlong(g, def, arcPts(0, 0, 1.6, 0, HALF_PI, cornerInH(1.6, 0) + .02, 16), .03, DD.glow, true);
      sticker(g, 'BOWL', 1, CELL + .012, 1.1, 0, HALF_PI, 21, 1.1);
      sticker(g, 'DRYDOCK', 3, 0, 1.1, CELL + .012, 0, 22, 1.3);
      return g;
    },
  },
  quarterCornerOut: {
    name: 'Outside Corner Quarter', fw: 2, fd: 2, category: 'skate', color: '#8fa3c6', vert: true,
    blurb: 'Convex hip corner: wraps two quarter pipes around a box corner, coping welds through.',
    height: cornerOutH,
    grind: [{ pts: arcPts(0, QP_LEN, OUT_RC, -HALF_PI, 0, cornerOutH(0, QP_LEN - OUT_RC), 4), kind: 'coping' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.quarterCornerOut;
      g.add(surfacePiece(DD_W, DD_W, cornerOutH, 40, 40, DD.hull, sideMaterial(G.white, G.cyan)));
      addFlange(g, DD_W, DD_W, { edges: 'LB', reach: .11 });
      paintedRailAlong(g, def, .08, M.coping);
      // Mooring-bollard coping cap over the apex + coral collar.
      const px = -CELL, pz = CELL;
      add(g, new THREE.CylinderGeometry(.16, .18, .3, 14), M.coping, px, QP_TOP - .08, pz);
      add(g, new THREE.CylinderGeometry(.185, .185, .08, 14), M.coral, px, QP_TOP - .27, pz);
      // Concentric cyan guide stripes following the transition.
      for (const r of [1.4, 2.6]) tubeAlong(g, def, arcPts(0, QP_LEN, r, -HALF_PI, 0, cornerOutH(r, QP_LEN) + .02, 16), .028, DD.glow, true);
      sticker(g, 'HIP', 2, -CELL - .012, .8, CELL - 1.2, -HALF_PI, 23, .9);
      return g;
    },
  },
  catwalkRail: {
    name: 'Mag-Rail Catwalk', fw: 1, fd: 4, category: 'skate', color: '#7488ad',
    blurb: 'Elevated gantry: skate underneath, or get up top (roll-in / Mag-Lift) and grind its twin rails.',
    height: () => 0,
    // The deck is a raised slab (counts as floor only when you're on it); the four end legs are solid.
    solids: [
      ...CW_LEG.flatMap(([u0, u1]) => CW_END.map(([v0, v1]) => ({ u0, u1, v0, v1, top: CW_Y }))),
      { u0: .05, u1: CELL - .05, v0: 0, v1: CW_D, top: CW_Y, bottom: CW_Y - CW_T },
    ],
    grind: [.25, CELL - .25].map(u => ({ pts: [[u, 0, CW_RAIL], [u, CW_D, CW_RAIL]], kind: 'rail' })),
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.catwalkRail;
      const hw = CELL / 2, hd = CW_D / 2, deckW = CELL - .1;
      // Deck: tread-plate top, slate box girder underneath, cyan mag strips along both edges.
      add(g, new THREE.BoxGeometry(deckW, CW_T, CW_D), DD.frame, 0, CW_Y - CW_T / 2, 0);
      add(g, new THREE.PlaneGeometry(deckW - .08, CW_D - .04).rotateX(-HALF_PI), decal(DD.tread), 0, CW_Y + .016, 0).castShadow = false;
      for (const s of [-1, 1]) {
        glowPart(add(g, new THREE.BoxGeometry(.05, .05, CW_D - .1), DD.glow, s * (deckW / 2 - .04), CW_Y + .02, 0));
        glowPart(add(g, new THREE.BoxGeometry(.04, .04, CW_D), DD.glow, s * (deckW / 2 - .2), CW_Y - CW_T - .02, 0));
        add(g, new THREE.BoxGeometry(.06, .12, CW_D), DD.hazard, s * (deckW / 2 + .005), CW_Y - .08, 0).castShadow = false;
      }
      // End pylons: twin legs, cross-brace, base plates and hazard collars.
      for (const [v0, v1] of CW_END) {
        const z = (v0 + v1) / 2 - hd, d = v1 - v0;
        for (const [u0, u1] of CW_LEG) {
          const x = (u0 + u1) / 2 - hw, w = u1 - u0;
          add(g, new THREE.BoxGeometry(w, CW_Y - CW_T, d), M.post, x, (CW_Y - CW_T) / 2, z);
          add(g, new THREE.BoxGeometry(w + .02, .3, d + .02), DD.hazard, x, .45, z).castShadow = false;
          add(g, new THREE.BoxGeometry(w + .2, .05, d + .2), M.plate, x, .025, z);
        }
        add(g, new THREE.BoxGeometry(CELL - .5, .14, .14), M.post, 0, CW_Y - CW_T - .5, z);
      }
      // Side trusses: the handrails are the top chord, Warren diagonals down to the deck edge.
      for (const { pts: [[u]] } of def.grind) {
        const x = u - hw, pts = [];
        for (let k = 0; k <= 8; k++) pts.push(new THREE.Vector3(x, k % 2 ? CW_RAIL - .06 : CW_Y + .02, (k / 8 - .5) * (CW_D - .1)));
        const geos = [];
        for (let k = 1; k < pts.length; k++) geos.push(railSegmentGeometry(pts[k - 1], pts[k], .035));
        for (const z of [.05 - hd, hd - .05]) geos.push(railSegmentGeometry(new THREE.Vector3(x, CW_Y, z), new THREE.Vector3(x, CW_RAIL, z), .045));
        const m = new THREE.Mesh(mergeGeometries(geos), M.post); geos.forEach(q => q.dispose()); m.castShadow = true; g.add(m);
        // Straight, flush ends avoid the overlap used for angled rail joints.
        add(g, railTubeGeometry(CW_D, .07), M.railCyan, x, CW_RAIL, 0, HALF_PI);
        glowPart(add(g, new THREE.BoxGeometry(.02, .02, CW_D), DD.glow, x, CW_RAIL - .085, 0));
      }
      sticker(g, 'MAG RAIL', 1, CW_LEG[0][0] - hw - .012, 1.5, (CW_END[0][0] + CW_END[0][1]) / 2 - hd, -HALF_PI, 24, .44);
      return g;
    },
  },
  pyramidHip: {
    name: 'Drydock Pyramid', fw: 3, fd: 3, category: 'skate', color: '#929080',
    blurb: 'Four-sided mooring plinth: banks up from every side to a steel-edged manual pad.',
    height: pyrH,
    grind: [
      { pts: [[PYR_RUN, PYR_RUN, PYR_TOP], [PYR_W - PYR_RUN, PYR_RUN, PYR_TOP], [PYR_W - PYR_RUN, PYR_W - PYR_RUN, PYR_TOP], [PYR_RUN, PYR_W - PYR_RUN, PYR_TOP], [PYR_RUN, PYR_RUN, PYR_TOP]], kind: 'ledge' },
      ...[[0, 0], [PYR_W, 0], [PYR_W, PYR_W], [0, PYR_W]].map(([u, v]) => ({
        pts: [[u + Math.sign(PYR_W / 2 - u) * .3, v + Math.sign(PYR_W / 2 - v) * .3, PYR_TOP * .3 / PYR_RUN], [u + Math.sign(PYR_W / 2 - u) * PYR_RUN, v + Math.sign(PYR_W / 2 - v) * PYR_RUN, PYR_TOP]], kind: 'ledge',
      })),
    ],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.pyramidHip;
      g.add(surfacePiece(PYR_W, PYR_W, pyrH, 24, 24, M.concrete, sideMaterial(G.slate, G.coral)));
      edgeRails(g, def, M.coping, .05);
      const pad = add(g, new THREE.PlaneGeometry(2 * PYR_FLAT - .2, 2 * PYR_FLAT - .2).rotateX(-HALF_PI), decal(deckMaterial('padDeck')), 0, PYR_TOP + .016, 0);
      pad.castShadow = false;
      // Hazard toe strips along each base edge.
      // Laid on the slope (they used to be flat at y .03 and mostly buried in the ramp face), 1.6 cm proud.
      const slope = Math.atan2(PYR_TOP, PYR_RUN), toeY = PYR_TOP * .12 / PYR_RUN + .016 / Math.cos(slope);
      for (const [x, z, ry] of [[0, -PYR_W / 2 + .12, 0], [0, PYR_W / 2 - .12, Math.PI], [-PYR_W / 2 + .12, 0, HALF_PI], [PYR_W / 2 - .12, 0, -HALF_PI]]) {
        const m = add(g, new THREE.PlaneGeometry(PYR_W - .6, .16).rotateX(-HALF_PI).rotateX(-slope), decal(DD.hazard), x, toeY, z, 0, ry, 0); m.castShadow = false;
      }
      return g;
    },
  },
  rollIn: {
    name: 'Drydock Roll-In', fw: 2, fd: 3, category: 'skate', color: '#a1855a',
    blurb: 'Tall slipway drop-in: 2.6 m deck (meets the Catwalk) sweeping down to the floor.',
    height: (u, v) => rollH(v),
    grind: [
      ...[.1, DD_W - .1].map(u => ({ pts: Array.from({ length: 19 }, (_, k) => [u, k * ROLL_D / 18, rollH(k * ROLL_D / 18)]), kind: 'ledge' })),
      { pts: [[0, .04, ROLL_TOP], [DD_W, .04, ROLL_TOP]], kind: 'coping' },
    ],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.rollIn;
      g.add(paintedRamp(DD_W, ROLL_D, rollH, 30, deckMaterial('rollIn'), sideMaterial(G.slate, G.amber)));
      addFlange(g, DD_W, ROLL_D, { edges: 'LRF', hSide: rollH, hEnd: ROLL_TOP, segs: 30, reach: .1 });
      edgeRails(g, def, M.coping, .055);
      for (const s of [1, -1]) {
        sticker(g, 'DROP IN', 0, s * (CELL + .012), 1.7, -ROLL_D / 2 + 1.4, s * HALF_PI, 25, 1.1);
        glowPart(add(g, new THREE.BoxGeometry(.03, .05, .9), DD.glow, s * (CELL + .02), ROLL_TOP - .25, -ROLL_D / 2 + .5));
      }
      add(g, new THREE.BoxGeometry(DD_W, .3, .03), DD.hazard, 0, ROLL_TOP - .2, -ROLL_D / 2 - .016).castShadow = false;
      return g;
    },
  },
  curvedWall: {
    name: 'Banked Hull Wall', fw: 2, fd: 2, category: 'skate', color: '#9a865b', wallride: true,
    blurb: 'Curved 3 m ship-hull bulkhead with a banked kick: carve or wallride round the corner.',
    height: curvedWallH,
    grind: [{ pts: arcPts(0, 0, (WALL_R0 + WALL_R1) / 2, 0, HALF_PI, WALL_H, 16), kind: 'coping' }],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.curvedWall;
      const hw = CELL, shape = new THREE.Shape();
      shape.absarc(0, 0, WALL_R1, 0, HALF_PI, false); shape.absarc(0, 0, WALL_R0, HALF_PI, 0, true);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: WALL_H, bevelEnabled: false, curveSegments: 32 });
      geo.rotateX(HALF_PI); geo.translate(-hw, WALL_H, -hw);
      const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .25, uv.getY(i) * .25);
      geo.computeVertexNormals();
      add(g, geo, DD.hull, 0, 0, 0);
      // Banked kick: polar strip sampled from the same profile.
      const pos = [], tuv = [], NR = 6, NA = 32;
      const P = (r, a) => [r * Math.cos(a) - hw, curvedWallH(r * Math.cos(a), r * Math.sin(a)), r * Math.sin(a) - hw];
      for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
        const r0 = KICK_R + (WALL_R0 - .001 - KICK_R) * i / NR, r1 = KICK_R + (WALL_R0 - .001 - KICK_R) * (i + 1) / NR;
        const a0 = HALF_PI * j / NA, a1 = HALF_PI * (j + 1) / NA;
        const pre = pos.length;
        pushTri(pos, P(r0, a0), P(r1, a0), P(r1, a1), 0, 1, 0); pushTri(pos, P(r0, a0), P(r1, a1), P(r0, a1), 0, 1, 0);
        for (let k = pre; k < pos.length; k += 3) tuv.push(pos[k] * .25, pos[k + 2] * .25);
      }
      g.add(triMesh(pos, tuv, M.concrete));
      paintedRailAlong(g, def, .075, M.coping);
      // Coral hazard band at the top, cyan mag strip at the base of the inner face.
      tubeAlong(g, def, arcPts(0, 0, WALL_R0 - .02, 0, HALF_PI, WALL_H - .25, 24), .05, M.coral);
      tubeAlong(g, def, arcPts(0, 0, WALL_R0 - .02, 0, HALF_PI, KICK_H + .25, 24), .03, DD.glow, true);
      const a = Math.PI / 4, r = WALL_R0 - .015;
      sticker(g, 'HULL RIDE', 1, r * Math.cos(a) - hw, 1.6, r * Math.sin(a) - hw, -3 * Math.PI / 4, 26, 1.2);
      return g;
    },
  },
  euroGap: {
    name: 'Euro Gap', fw: 2, fd: 4, category: 'skate', color: '#929080',
    blurb: 'Bank up, clear the glowing cable trench, land on the raised steel-edged manual deck.',
    height: (u, v) => euroH(v),
    grind: [
      { pts: [[0, EG_BANK, EG_LIP], [DD_W, EG_BANK, EG_LIP]], kind: 'ledge' },
      ...[.08, DD_W - .08].map(u => ({ pts: [[u, EG_GAP, EG_DECK], [u, EG_D, EG_DECK]], kind: 'ledge' })),
    ],
    build() {
      const g = new THREE.Group(), def = SKATE_PIECES.euroGap, hd = EG_D / 2;
      const bank = paintedRamp(DD_W, EG_BANK, v => EG_LIP * v / EG_BANK, 1, deckMaterial('bank'), sideMaterial(G.slate, G.amber));
      bank.position.z = EG_BANK / 2 - hd; g.add(bank);
      const deckD = EG_D - EG_GAP;
      const deck = paintedRamp(DD_W, deckD, () => EG_DECK, 1, M.concrete, sideMaterial(G.white, G.coral));
      deck.position.z = EG_GAP + deckD / 2 - hd; g.add(deck);
      // Tread plate: a real 2 cm steel plate on the deck (was a plane 4 mm over it that z-fought at range).
      const treadSide = decal(DD.frame), tread = decal(DD.tread);
      add(g, new THREE.BoxGeometry(DD_W - .5, .02, deckD - .6), [treadSide, treadSide, tread, treadSide, treadSide, treadSide], 0, EG_DECK + .01, EG_GAP + deckD / 2 - hd).castShadow = false;
      edgeRails(g, def, M.coping, .055);
      // Cable trench: dark channel, glowing cyan conduits and hazard lips.
      const gapZ = (EG_BANK + EG_GAP) / 2 - hd, gapD = EG_GAP - EG_BANK;
      add(g, new THREE.PlaneGeometry(DD_W, gapD).rotateX(-HALF_PI), decal(DD.frame), 0, .018, gapZ).castShadow = false;
      for (const dz of [-.35, 0, .35]) glowPart(add(g, new THREE.CylinderGeometry(.05, .05, DD_W - .1, 8).rotateZ(HALF_PI), DD.glow, 0, .05, gapZ + dz * gapD / 1.4));
      for (const z of [EG_BANK - hd + .1, EG_GAP - hd - .1]) add(g, new THREE.PlaneGeometry(DD_W, .2).rotateX(-HALF_PI), decal(DD.hazard), 0, .036, z).castShadow = false;
      addFlange(g, DD_W, EG_D, { edges: 'LRB', hSide: euroH, segs: 40, reach: .1 });
      for (const s of [1, -1]) sticker(g, 'EURO', s > 0 ? 0 : 2, s * (CELL + .012), .62, EG_GAP + deckD / 2 - hd, s * HALF_PI, 27 + s, .9);
      return g;
    },
  },
};
