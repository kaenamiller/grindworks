// Canvas-texture sprites for floating machine readouts and sticker signs.
// Daylight street-plaza look: deep-indigo ink, bright paper, HUD accent palette (src/style.css).
import * as THREE from 'three';

const FONT = '"Stardos Stencil", "Impact", sans-serif';
const BODY = 'Rubik, "Arial Narrow", system-ui, sans-serif';
const INK = '#1b1230';
const PAPER = '#fff6e0';

export function makeTextTexture(drawFn, w = 256, h = 128) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  drawFn(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, canvas: c, ctx: g };
}

const fontWaiters = [];
let fontsReady = false;
if (document.fonts?.ready) {
  Promise.allSettled([
    document.fonts.load(`700 40px ${FONT}`),
    document.fonts.load(`700 40px ${BODY}`),
    document.fonts.load(`900 40px ${BODY}`),
  ]).finally(() => {
    fontsReady = true;
    for (const f of fontWaiters.splice(0)) f();
  });
}
export function onFontsReady(fn) { if (fontsReady) return; fontWaiters.push(fn); }

const isDark = (hex) => {
  const n = parseInt(String(hex).replace('#', ''), 16);
  if (Number.isNaN(n)) return false;
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 110;
};

function slab(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Clean die-cut sticker: ink keyline + hard offset drop, glossy highlight, accent tab. */
export function stickerTexture(text, bg = '#ffd624', fg = INK, w = 512, h = 192) {
  const draw = (g) => {
    g.clearRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate(-0.035);
    const x = -w / 2 + 14, y = -h / 2 + 16, bw = w - 34, bh = h - 36, r = Math.min(22, bh / 3);
    // hard offset shadow, then ink keyline, then face
    g.fillStyle = INK; slab(g, x + 8, y + 8, bw, bh, r); g.fill();
    g.fillStyle = PAPER; slab(g, x - 5, y - 5, bw + 10, bh + 10, r + 4); g.fill();
    g.fillStyle = INK; slab(g, x, y, bw, bh, r); g.fill();
    g.fillStyle = bg; slab(g, x + 6, y + 6, bw - 12, bh - 12, Math.max(2, r - 5)); g.fill();
    // gloss + accent tab
    g.fillStyle = 'rgba(255,255,255,0.28)';
    slab(g, x + 18, y + 12, bw - 36, Math.max(6, bh * 0.14), 6); g.fill();
    g.fillStyle = isDark(bg) ? '#ffd624' : INK;
    g.beginPath();
    g.moveTo(x + bw - 70, y + 6); g.lineTo(x + bw - 40, y + 6); g.lineTo(x + bw - 64, y + bh - 6); g.lineTo(x + bw - 94, y + bh - 6);
    g.closePath(); g.fill();
    g.font = `700 ${Math.floor(h * 0.42)}px ${FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const maxW = bw - 130, tx = -30;
    const letter = isDark(fg) ? fg : (isDark(bg) ? PAPER : INK);
    if (!isDark(letter)) {
      g.fillStyle = INK; g.fillText(text, tx + 4, 2, maxW);
      g.lineWidth = 7; g.strokeStyle = INK; g.lineJoin = 'round';
      g.strokeText(text, tx, -2, maxW);
    }
    g.fillStyle = letter;
    g.fillText(text, tx, -2, maxW);
    g.restore();
  };
  const r = makeTextTexture(draw, w, h);
  onFontsReady(() => { draw(r.ctx); r.tex.needsUpdate = true; });
  return r.tex;
}

export function roundRect(g, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, 10, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

// ---------- Sign theme ----------
// Machine readouts are drawn by their owners (world.js drawLabel) with a legacy rusty
// palette. The readout canvas remaps those exact legacy styles to the HUD palette, so the
// layout and data stay untouched while the signs read as indigo panels with paper text
// and bright accents. Unknown styles (item/flavor colours, new palettes) pass through.
const STYLE_MAP = new Map(Object.entries({
  'rgba(22,28,26,.97)': 'rgba(27,18,48,.95)', // panel -> ink indigo (HUD --panel)
  '#8d8975': '#18d8ff',  // keyline
  '#acaa91': '#ffd624',  // rivets
  '#a8e89b': '#a6f226',  // RUNNING
  '#a4b99f': '#e6dcff',  // STANDBY
  '#b9bdac': '#e6dcff',  // idle status
  '#f0e6cf': '#fff6e0',  // recipe
  '#dbd8c2': '#e6dcff',  // energy labels
  '#e0e0c6': '#fff6e0',
  '#d1d6bf': '#fff6e0',
  '#354038': '#3a2a5c',  // bar troughs
  '#36413a': '#3a2a5c',
  '#c2aa64': '#ffd624',
  '#c5b588': '#ffd624',
  '#e6ab68': '#ff7a1a',  // stash full
  '#ff9b88': '#ff5f96',  // starved / output full
  '#ffce7a': '#ffd624',  // low energy
  'rgba(0,0,0,.25)': 'rgba(138,75,255,.28)', // status strip -> violet tint
  // Machine accents too dark to read on the indigo panel -> lifted tints of the same hue.
  '#8a4bff': '#c3a2ff',  // Bearing Lathe violet
  '#2e6bff': '#8fb4ff',  // Truck Assembler cobalt
}));
const FONT_MAP = [
  [/Impact,\s*"Arial Narrow",\s*sans-serif/, FONT],
  [/(^|\s)"Arial Narrow",\s*sans-serif/, `$1${BODY}`],
];
const proto = CanvasRenderingContext2D.prototype;
const nativeProp = (name) => Object.getOwnPropertyDescriptor(proto, name);
function themeContext(ctx) {
  for (const name of ['fillStyle', 'strokeStyle']) {
    const d = nativeProp(name);
    if (!d?.set) continue;
    Object.defineProperty(ctx, name, {
      configurable: true,
      get() { return d.get.call(this); },
      set(v) { d.set.call(this, typeof v === 'string' ? (STYLE_MAP.get(v) ?? v) : v); },
    });
  }
  const f = nativeProp('font');
  if (f?.set) {
    Object.defineProperty(ctx, 'font', {
      configurable: true,
      get() { return f.get.call(this); },
      set(v) {
        let s = v;
        if (typeof s === 'string') for (const [re, rep] of FONT_MAP) if (re.test(s)) { s = s.replace(re, rep); break; }
        f.set.call(this, s);
      },
    });
  }
  return ctx;
}

/** A sprite whose canvas can be redrawn cheaply (machine readouts). */
export class LabelSprite {
  constructor(w = 256, h = 128, worldW = 3.2) {
    const { tex, canvas, ctx } = makeTextTexture(() => {}, w, h);
    this.tex = tex; this.canvas = canvas; this.ctx = themeContext(ctx);
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    this.sprite.scale.set(worldW, worldW * (h / w), 1);
    this.sprite.renderOrder = 5;
    this.lastKey = '';
    onFontsReady(() => { this.lastKey = ''; });
  }
  draw(key, fn) {
    if (key === this.lastKey) return;
    this.lastKey = key;
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    fn(g, W, H);
    // Crisp ink keyline + hard offset edge around whatever was drawn (HUD --ink-ring feel).
    g.save();
    g.globalCompositeOperation = 'destination-over';
    g.fillStyle = INK; roundRect(g, 6, 6, W - 6, H - 6, 8); g.fill();
    g.restore();
    this.tex.needsUpdate = true;
  }
}
