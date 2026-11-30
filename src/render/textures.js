/**
 * Procedural canvas texture kit (cached, tileable where noted).
 *
 * Color maps:
 *   concrete({ seed, stains, cracks })   tileable clean sunlit slab
 *   rust({ seed })                       tileable painted cobalt / teal steel (name kept)
 *   brick({ seed })                      tileable modular facade panels (name kept)
 *   corrugated({ color, seed, rust })    tileable clean painted cladding
 *   plywood({ graffiti })                tileable ply sheets
 *   hazardStripes()                      tileable yellow/black
 *   graffitiTag(text, opts)              { color, seed, bg }  not tiled
 *   poster(seed)                         bright gig poster, not tiled
 *   paintTag(ctx, text, opts)            draw wildstyle piece into a 2D context
 *   billboard(text, opts) / drawBillboard(ctx, …)   rooftop billboard panels
 *   drawNeon(ctx, x, y, w, h, text, color)          neon tube lettering
 *   grimeOverlay()                       tileable grey AO/dirt (NoColorSpace)
 *   chainLink()                          tileable alpha fence
 *   stencil(text, opts)                  industrial stencil, not tiled
 *   chippedPaint({ seed, base, under })  tileable chipped enamel
 *   smokePuff()                          soft radial puff (alpha)
 *   rippleRing()                         expanding puddle ring (alpha)
 *
 * Sun-drenched cyber-plaza palette: clean whites / creams, slate-blue, vivid pops, indigo ink.
 *
 * Materials (cel-shaded via toon()):
 *   material(kind, opts)
 *     kind: 'concrete' | 'rust' | 'brick' | 'corrugated' | 'plywood' | 'hazard' | 'metal' | 'asphalt' | 'paint'
 *   flat(color, opts)                    MeshBasicMaterial, cached — for distant scenery
 *     opts forwarded to the generator and to toon() (color, roughness, …)
 */
import * as THREE from 'three';
import { toon } from './toon.js';

const cache = new Map();

function rnd(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}

function tex(c, { wrap = true, srgb = true, nearest = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  if (nearest) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
  }
  t.needsUpdate = true;
  return t;
}

function cached(key, fn) {
  let t = cache.get(key);
  if (t) return t;
  t = fn();
  cache.set(key, t);
  return t;
}

function speckle(g, r, n, cols, size = 2) {
  const { width: W, height: H } = g.canvas;
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.fillRect(r() * W, r() * H, 1 + r() * size, 1 + r() * size);
  }
}

const INK = '#1b1230';
const POPS = ['#18d8ff', '#ffd624', '#ff3b7f', '#a6f226', '#2e6bff', '#ff7a1a', '#8a4bff', '#3ee0b0'];

function hexRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, k) {
  const [r, g, b] = hexRgb(hex);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/** Clean sunlit slabs. `stains` = faint warm/cool tonal variation only; `cracks` = hairline seams. */
export function concrete({ seed = 1, stains = true, cracks = true } = {}) {
  return cached(`con:${seed}:${stains}:${cracks}`, () => {
    const S = 512;
    const { c, g } = canvas(S);
    const r = rnd(seed + 17);
    g.fillStyle = '#e2ddd2';
    g.fillRect(0, 0, S, S);
    // 128px slabs, each a slightly different sun-bleached cream
    for (let y = 0; y < S; y += 128) {
      for (let x = 0; x < S; x += 128) {
        const v = 220 + Math.floor(r() * 16);
        g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        g.fillRect(x, y, 128, 128);
        // soft top-left sun sheen per slab
        const grd = g.createLinearGradient(x, y, x + 128, y + 128);
        grd.addColorStop(0, 'rgba(255,255,250,0.16)');
        grd.addColorStop(1, 'rgba(255,255,250,0)');
        g.fillStyle = grd;
        g.fillRect(x, y, 128, 128);
      }
    }
    speckle(g, r, 4200, ['rgba(255,255,255,0.22)', 'rgba(127,143,176,0.10)', 'rgba(214,200,170,0.12)']);
    if (stains) {
      // gentle tonal mottling — cool slate / warm cream, never dark
      for (let i = 0; i < 8; i++) {
        const x = r() * S, y = r() * S;
        const grd = g.createRadialGradient(x, y, 4, x, y, 50 + r() * 80);
        const cool = r() < 0.5;
        grd.addColorStop(0, cool ? 'rgba(160,172,204,0.08)' : 'rgba(255,246,222,0.14)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.fillRect(x - 140, y - 140, 280, 280);
      }
    }
    // crisp expansion joints with a sunlit lip
    for (let k = 0; k < S; k += 128) {
      g.fillStyle = 'rgba(90,106,144,0.55)';
      g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(k + 2, 0, 1, S); g.fillRect(0, k + 2, S, 1);
    }
    // saw-cut control joints at slab midpoints
    g.fillStyle = 'rgba(90,106,144,0.16)';
    for (let k = 64; k < S; k += 128) { g.fillRect(k, 0, 1, S); g.fillRect(0, k, S, 1); }
    if (cracks) {
      g.strokeStyle = 'rgba(90,106,144,0.16)';
      g.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        let x = r() * S, y = r() * S;
        g.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); }
        g.stroke();
      }
    }
    return tex(c);
  });
}

/** Formerly rust — now clean painted cobalt / teal steel with panel seams and bolt rows. */
export function rust({ seed = 3 } = {}) {
  return cached(`rust:${seed}`, () => {
    const S = 256;
    const { c, g } = canvas(S);
    const r = rnd(seed);
    const base = seed % 2 ? '#2e6bff' : '#1f9fc4';
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    // broad sunlit sheen bands
    for (let i = 0; i < 4; i++) {
      g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.06})`;
      g.fillRect(0, r() * S, S, 10 + r() * 30);
    }
    // panel seams
    g.fillStyle = 'rgba(27,18,48,0.28)';
    for (let k = 0; k < S; k += 64) { g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2); }
    g.fillStyle = 'rgba(255,255,255,0.28)';
    for (let k = 0; k < S; k += 64) { g.fillRect(k + 2, 0, 1, S); g.fillRect(0, k + 2, S, 1); }
    // bolt rows
    for (let y = 8; y < S; y += 64) {
      for (let x = 8; x < S; x += 16) {
        g.fillStyle = 'rgba(27,18,48,0.25)';
        g.fillRect(x, y, 3, 3);
        g.fillStyle = 'rgba(255,255,255,0.4)';
        g.fillRect(x, y, 2, 2);
      }
    }
    // a few light paint scuffs (pale under-coat, not rust)
    for (let i = 0; i < 10; i++) {
      g.fillStyle = 'rgba(214,232,255,0.35)';
      g.beginPath();
      g.ellipse(r() * S, r() * S, 2 + r() * 6, 1 + r() * 3, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, r, 900, ['rgba(255,255,255,0.10)', 'rgba(27,18,48,0.06)']);
    return tex(c);
  });
}

/** Formerly brick — now clean modular facade panels (white / cream with slate seams + accent tiles). */
export function brick({ seed = 5 } = {}) {
  return cached(`brick:${seed}`, () => {
    const S = 256, pw = 64, ph = 32;
    const { c, g } = canvas(S);
    const r = rnd(seed);
    g.fillStyle = '#9aa6c4';
    g.fillRect(0, 0, S, S);
    for (let y = 0, row = 0; y < S; y += ph, row++) {
      const off = row % 2 ? pw / 2 : 0;
      for (let x = -pw; x < S; x += pw) {
        const v = Math.floor(r() * 10);
        const accent = r() < 0.06;
        g.fillStyle = accent ? POPS[Math.floor(r() * 3) * 2 % POPS.length] : `rgb(${236 + v},${232 + v},${222 + v})`;
        g.fillRect(x + off + 2, y + 2, pw - 4, ph - 4);
        // sunlit top edge, cool lower edge
        g.fillStyle = 'rgba(255,255,255,0.55)';
        g.fillRect(x + off + 2, y + 2, pw - 4, 2);
        g.fillStyle = 'rgba(90,106,144,0.18)';
        g.fillRect(x + off + 2, y + ph - 5, pw - 4, 3);
      }
    }
    speckle(g, r, 600, ['rgba(90,106,144,0.08)', 'rgba(255,255,255,0.18)']);
    return tex(c);
  });
}

/** Clean painted cladding in `color`. `rust` now means light paint scuffs (no orange). */
export function corrugated({ color = '#6e6a62', seed = 9, rust: rusty = 0.35 } = {}) {
  const col = typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color;
  return cached(`corr:${col}:${seed}:${rusty}`, () => {
    const S = 256;
    const { c, g } = canvas(S);
    const r = rnd(seed);
    g.fillStyle = col;
    g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 16) {
      g.fillStyle = 'rgba(255,255,255,0.26)';
      g.fillRect(x, 0, 4, S);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(x + 4, 0, 3, S);
      g.fillStyle = 'rgba(27,18,48,0.14)';
      g.fillRect(x + 10, 0, 4, S);
    }
    // sheet lap seam
    g.fillStyle = 'rgba(27,18,48,0.18)';
    g.fillRect(0, S - 6, S, 3);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(0, S - 3, S, 2);
    for (let i = 0; i < rusty * 10; i++) {
      g.fillStyle = `rgba(255,255,255,${0.10 + r() * 0.12})`;
      g.fillRect(r() * S, r() * S, 3 + r() * 8, 4 + r() * 14);
    }
    speckle(g, r, 500, ['rgba(27,18,48,0.05)', 'rgba(255,255,255,0.1)']);
    return tex(c);
  });
}

export function plywood({ graffiti = true } = {}) {
  return cached(`ply:${graffiti}`, () => {
    const S = 256;
    const { c, g } = canvas(S);
    const r = rnd(44);
    g.fillStyle = '#efc888';
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 2) {
      g.strokeStyle = `rgba(190,130,60,${0.05 + r() * 0.08})`;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x < S; x += 16) g.lineTo(x, y + Math.sin(x * 0.2 + y) * 1.2);
      g.stroke();
    }
    g.strokeStyle = 'rgba(140,90,50,0.4)';
    g.strokeRect(1, 1, S / 2 - 2, S - 2);
    g.strokeRect(S / 2 + 1, 1, S / 2 - 2, S - 2);
    if (graffiti) {
      g.save();
      g.translate(S * 0.5, S * 0.55);
      g.rotate(-0.2);
      paintTag(g, 'NULL', { size: 46, color: '#ff3b7f', seed: 44 });
      g.restore();
    }
    return tex(c);
  });
}

export function hazardStripes() {
  return cached('hazard', () => {
    const S = 128;
    const { c, g } = canvas(S);
    g.fillStyle = '#ffd624';
    g.fillRect(0, 0, S, S);
    g.fillStyle = INK;
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(-Math.PI / 4);
    for (let x = -S; x < S * 2; x += 22) g.fillRect(x, -S, 11, S * 2);
    g.restore();
    return tex(c);
  });
}

/**
 * Paint a bold wildstyle piece centred at the context origin: per-letter jitter, 3D extrude,
 * indigo outline, two-tone fill split, highlight + sparkles. Shared by graffitiTag & murals.
 * opts: { size, color, seed, accent, fill2 }
 */
export function paintTag(g, text, opts = {}) {
  const r = rnd((opts.seed ?? 1) * 31 + text.length);
  const size = opts.size ?? 54;
  const color = opts.color ?? '#ff3b7f';
  const accent = opts.accent ?? POPS[Math.floor(r() * POPS.length)];
  const fill2 = opts.fill2 ?? shade(color, 0.45);
  g.save();
  g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.miterLimit = 2;
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width * 0.92);
  const total = widths.reduce((a, b) => a + b, 0);
  const letters = [];
  let x = -total / 2;
  for (let i = 0; i < chars.length; i++) {
    letters.push({
      ch: chars[i], x: x + widths[i] / 2,
      y: size * 0.34 + (r() - 0.5) * size * 0.22,
      rot: (r() - 0.5) * 0.32, sc: 0.92 + r() * 0.22,
    });
    x += widths[i];
  }
  const each = (fn) => {
    for (const L of letters) {
      g.save();
      g.translate(L.x, L.y);
      g.rotate(L.rot);
      g.scale(L.sc, L.sc);
      fn(L);
      g.restore();
    }
  };
  const ext = size * 0.09;
  // 3D extrude (accent colour) + ink edge
  each((L) => { g.lineWidth = size * 0.3; g.strokeStyle = INK; g.strokeText(L.ch, ext, ext); });
  each((L) => { g.lineWidth = size * 0.18; g.strokeStyle = accent; g.strokeText(L.ch, ext, ext); g.fillStyle = accent; g.fillText(L.ch, ext, ext); });
  // outline
  each((L) => { g.lineWidth = size * 0.2; g.strokeStyle = INK; g.strokeText(L.ch, 0, 0); });
  // two-tone fill: lower half main colour, upper band lighter
  each((L) => {
    const grd = g.createLinearGradient(0, -size * 0.75, 0, size * 0.05);
    grd.addColorStop(0, fill2);
    grd.addColorStop(0.48, fill2);
    grd.addColorStop(0.5, color);
    grd.addColorStop(1, color);
    g.fillStyle = grd;
    g.fillText(L.ch, 0, 0);
  });
  // crisp highlight
  each((L) => { g.lineWidth = Math.max(1.5, size * 0.04); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeText(L.ch, -size * 0.03, -size * 0.04); });
  // sparkles
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 3; i++) {
    const sx = (r() - 0.5) * total * 1.05, sy = -size * (0.2 + r() * 0.6), s = size * (0.06 + r() * 0.06);
    g.beginPath();
    g.moveTo(sx, sy - s); g.lineTo(sx + s * 0.25, sy - s * 0.25); g.lineTo(sx + s, sy);
    g.lineTo(sx + s * 0.25, sy + s * 0.25); g.lineTo(sx, sy + s); g.lineTo(sx - s * 0.25, sy + s * 0.25);
    g.lineTo(sx - s, sy); g.lineTo(sx - s * 0.25, sy - s * 0.25); g.closePath();
    g.fill();
  }
  g.restore();
  return total;
}

export function graffitiTag(text = 'GRIND', opts = {}) {
  const color = opts.color ?? '#ff3b7f';
  const seed = opts.seed ?? 1;
  return cached(`tag:${text}:${color}:${seed}:${opts.bg ?? ''}`, () => {
    const { c, g } = canvas(256, 128);
    const r = rnd(seed);
    if (opts.bg) {
      g.fillStyle = opts.bg;
      g.fillRect(0, 0, 256, 128);
    }
    g.save();
    g.translate(128, 64);
    g.rotate((r() - 0.5) * 0.2);
    // fit long words into the canvas
    g.font = '900 54px Impact, "Arial Black", sans-serif';
    const w = g.measureText(text).width;
    const size = Math.min(56, 56 * 200 / Math.max(1, w));
    paintTag(g, text, { size, color, seed });
    g.restore();
    return tex(c, { wrap: false });
  });
}

/** Bright gig / event poster with bold geometric shapes. */
export function poster(seed = 2) {
  return cached(`poster:${seed}`, () => {
    const { c, g } = canvas(256, 320);
    const r = rnd(seed + 90);
    const bgs = ['#fff6dc', '#e8f8ff', '#fff0f6', '#f1ffe0'];
    const pops = ['#ff3b7f', '#2e6bff', '#ff7a1a', '#3ee0b0', '#8a4bff', '#18d8ff'];
    const p1 = pops[seed % pops.length];
    const p2 = pops[(seed + 2 + Math.floor(r() * 3)) % pops.length];
    g.fillStyle = bgs[seed % bgs.length];
    g.fillRect(0, 0, 256, 320);
    // hero block
    g.fillStyle = p1;
    g.fillRect(12, 12, 232, 170);
    const motif = seed % 3;
    g.save();
    g.beginPath(); g.rect(12, 12, 232, 170); g.clip();
    if (motif === 0) {
      // sun disc + rays
      g.fillStyle = '#ffd624';
      g.beginPath(); g.arc(128, 118, 54, 0, Math.PI * 2); g.fill();
      g.fillStyle = p2;
      for (let i = 0; i < 6; i++) g.fillRect(12, 120 + i * 12, 232, 5);
    } else if (motif === 1) {
      // chevrons
      g.fillStyle = p2;
      for (let i = -2; i < 6; i++) {
        g.beginPath();
        g.moveTo(12, 30 + i * 40); g.lineTo(128, 70 + i * 40); g.lineTo(244, 30 + i * 40);
        g.lineTo(244, 48 + i * 40); g.lineTo(128, 88 + i * 40); g.lineTo(12, 48 + i * 40);
        g.closePath(); g.fill();
      }
    } else {
      // stacked circles / halftone
      for (let y = 20; y < 190; y += 18) {
        for (let x = 20; x < 250; x += 18) {
          g.fillStyle = (x + y) % 36 === 2 ? '#ffffff' : p2;
          g.beginPath(); g.arc(x, y, 3 + ((x * y) % 5), 0, Math.PI * 2); g.fill();
        }
      }
    }
    g.restore();
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.strokeRect(12, 12, 232, 170);
    const titles = ['FLOW STATE', 'GRIND FEST', 'CYBER BEAT', 'SUN SESSION', 'BASS PLAZA', 'NOON RAVE'];
    g.font = '900 34px Impact, sans-serif';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.lineWidth = 8;
    g.strokeStyle = INK;
    const title = titles[seed % titles.length];
    g.strokeText(title, 128, 172);
    g.fillStyle = '#ffffff';
    g.fillText(title, 128, 172);
    g.fillStyle = INK;
    g.font = '700 16px Rubik, sans-serif';
    g.fillText('plaza district · all day', 128, 212);
    g.font = '900 24px Rubik, sans-serif';
    g.fillStyle = p1;
    g.fillText('ALL AGES / FREE', 128, 248);
    // tear-off tabs
    g.fillStyle = INK;
    for (let x = 20; x < 240; x += 22) g.fillRect(x, 272, 2, 40);
    g.strokeStyle = 'rgba(27,18,48,0.5)';
    g.lineWidth = 2;
    g.strokeRect(4, 4, 248, 312);
    return tex(c, { wrap: false });
  });
}

export function grimeOverlay() {
  return cached('grime', () => {
    const S = 256;
    const { c, g } = canvas(S);
    const r = rnd(77);
    g.fillStyle = '#ecebe6';
    g.fillRect(0, 0, S, S);
    speckle(g, r, 3000, ['rgba(127,143,176,0.12)', 'rgba(255,255,255,0.25)']);
    for (let i = 0; i < 8; i++) {
      const x = r() * S, y = r() * S;
      const grd = g.createRadialGradient(x, y, 2, x, y, 30 + r() * 50);
      grd.addColorStop(0, 'rgba(127,143,176,0.10)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(x - 80, y - 80, 160, 160);
    }
    return tex(c, { srgb: false });
  });
}

export function chainLink() {
  return cached('chain', () => {
    const S = 128;
    const { c, g } = canvas(S);
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(214,236,250,0.95)';
    g.lineWidth = 3;
    const step = 16;
    for (let y = -S; y < S * 2; y += step) {
      g.beginPath();
      for (let x = 0; x <= S; x += step) {
        const yy = y + (x / step % 2 ? step / 2 : 0);
        x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy);
      }
      g.stroke();
      g.beginPath();
      for (let x = 0; x <= S; x += step) {
        const yy = y + (x / step % 2 ? 0 : step / 2);
        x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy);
      }
      g.stroke();
    }
    return tex(c);
  });
}

export function stencil(text = 'HAZARD', opts = {}) {
  const seed = opts.seed ?? 0;
  return cached(`stn:${text}:${seed}:${opts.color ?? ''}:${opts.bg ?? ''}`, () => {
    const { c, g } = canvas(256, 64);
    g.fillStyle = opts.bg ?? 'rgba(0,0,0,0)';
    g.fillRect(0, 0, 256, 64);
    g.font = '900 36px "Arial Narrow", Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = opts.color ?? '#f6f1e8';
    g.fillText(text, 128, 34);
    // punch letter counters a bit (deterministic per seed)
    const r = rnd(seed + 5);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    for (const ch of text) {
      if ('ABDOPQR46890'.includes(ch)) g.fillRect(80 + r() * 80, 26, 6, 6);
    }
    return tex(c, { wrap: false });
  });
}

/**
 * Bright rooftop billboard / banner panel. Not tiled.
 * opts: { bg, fg, accent, style: 'text' | 'chevron' | 'stripes', w, h }
 */
export function billboard(text = 'GRIND', opts = {}) {
  const { bg = '#2e6bff', fg = '#ffffff', accent = '#ffd624', style = 'text', w = 512, h = 192 } = opts;
  return cached(`bb:${text}:${bg}:${fg}:${accent}:${style}:${w}:${h}`, () => {
    const { c, g } = canvas(w, h);
    drawBillboard(g, 0, 0, w, h, text, { bg, fg, accent, style });
    return tex(c, { wrap: false });
  });
}

/** Draws a billboard panel into an existing canvas context (used for atlases). */
export function drawBillboard(g, x, y, w, h, text, { bg = '#2e6bff', fg = '#ffffff', accent = '#ffd624', style = 'text' } = {}) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  if (style === 'chevron') {
    g.fillStyle = accent;
    const step = h * 0.7;
    for (let k = -1; k < w / step + 1; k++) {
      const cx = x + k * step;
      g.beginPath();
      g.moveTo(cx, y); g.lineTo(cx + step * 0.45, y); g.lineTo(cx + step * 0.95, y + h / 2);
      g.lineTo(cx + step * 0.45, y + h); g.lineTo(cx, y + h); g.lineTo(cx + step * 0.5, y + h / 2);
      g.closePath(); g.fill();
    }
  } else if (style === 'stripes') {
    const cols = [accent, fg, '#ff3b7f', '#18d8ff'];
    const sw = w / 10;
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.rotate(-0.5);
    for (let k = -12; k < 12; k++) {
      g.fillStyle = cols[(k + 12) % cols.length];
      g.fillRect(k * sw, -w, sw * 0.5, w * 2);
    }
    g.restore();
  } else {
    // diagonal accent slash + bold text
    g.fillStyle = accent;
    g.beginPath();
    g.moveTo(x + w * 0.70, y); g.lineTo(x + w * 0.86, y); g.lineTo(x + w * 0.72, y + h); g.lineTo(x + w * 0.56, y + h);
    g.closePath(); g.fill();
    g.fillRect(x, y + h - h * 0.12, w, h * 0.12);
  }
  if (text) {
    g.font = `900 ${Math.floor(h * 0.62)}px Impact, "Arial Black", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const tw = g.measureText(text).width;
    const k = Math.min(1, (w * 0.86) / Math.max(1, tw));
    g.translate(x + w / 2, y + h * 0.47);
    g.scale(k, 1);
    g.lineWidth = h * 0.09;
    g.strokeStyle = INK;
    g.strokeText(text, h * 0.03, h * 0.03);
    g.strokeText(text, 0, 0);
    g.fillStyle = fg;
    g.fillText(text, 0, 0);
  }
  g.restore();
  g.strokeStyle = INK;
  g.lineWidth = Math.max(3, h * 0.035);
  g.strokeRect(x + g.lineWidth / 2, y + g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
}

/** Glowing neon tube text on transparent ground (use with toneMapped:false, color > 1 for bloom). */
export function drawNeon(g, x, y, w, h, text, color = '#18d8ff') {
  g.save();
  g.font = `900 ${Math.floor(h * 0.6)}px "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const tw = g.measureText(text).width;
  const k = Math.min(1, (w * 0.9) / Math.max(1, tw));
  g.translate(x + w / 2, y + h / 2);
  g.scale(k, 1);
  g.shadowColor = color;
  g.shadowBlur = h * 0.18;
  g.lineWidth = h * 0.11;
  g.strokeStyle = color;
  g.strokeText(text, 0, 0);
  g.shadowBlur = 0;
  g.lineWidth = h * 0.035;
  g.strokeStyle = '#ffffff';
  g.strokeText(text, 0, 0);
  g.restore();
}

/** Soft radial puff for instanced smoke / steam (alpha in RGB). */
export function smokePuff() {
  return cached('smokePuff', () => {
    const S = 64;
    const { c, g } = canvas(S);
    const grd = g.createRadialGradient(32, 32, 3, 32, 32, 30);
    grd.addColorStop(0, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.35, 'rgba(236,240,255,0.45)');
    grd.addColorStop(1, 'rgba(220,228,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return tex(c, { wrap: false });
  });
}

/** Expanding ring for puddle ripples. */
export function rippleRing() {
  return cached('ripple', () => {
    const S = 64;
    const { c, g } = canvas(S);
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(220,230,240,0.85)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(32, 32, 22, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(220,230,240,0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(32, 32, 14, 0, Math.PI * 2);
    g.stroke();
    return tex(c, { wrap: false });
  });
}

/** Tileable glossy enamel with light chips — for rails and painted steel. */
export function chippedPaint({ seed = 1, base = '#ffd21f', under = '#e8e2d4' } = {}) {
  return cached(`chip:${seed}:${base}:${under}`, () => {
    const S = 256;
    const { c, g } = canvas(S);
    const r = rnd(seed + 4);
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 22; i++) {
      g.fillStyle = r() < 0.85 ? under : 'rgba(27,18,48,0.18)';
      g.beginPath();
      g.ellipse(r() * S, r() * S, 4 + r() * 18, 3 + r() * 10, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    speckle(g, r, 1500, ['rgba(255,255,255,0.18)', 'rgba(60,50,90,0.12)']);
    g.fillStyle = 'rgba(40,30,80,0.1)';
    for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 2, S);
    return tex(c);
  });
}

const KINDS = {
  concrete: (o) => toon(o.color ?? 0xffffff, { roughness: 0.92, metalness: 0.02, ...o, map: concrete(o) }),
  rust: (o) => toon(o.color ?? 0xffffff, { roughness: 0.5, metalness: 0.4, ...o, map: rust(o) }),
  brick: (o) => toon(o.color ?? 0xffffff, { roughness: 0.9, ...o, map: brick(o) }),
  // corrugated() already bakes o.color into the texture — don't tint it twice
  corrugated: (o) => toon(0xffffff, { roughness: 0.55, metalness: 0.45, ...o, map: corrugated(o) }),
  plywood: (o) => toon(o.color ?? 0xffffff, { roughness: 0.85, ...o, map: plywood(o) }),
  hazard: (o) => toon(0xffffff, { roughness: 0.7, ...o, map: hazardStripes() }),
  metal: (o) => toon(o.color ?? 0xc9d2dc, { roughness: 0.45, metalness: 0.7, ...o }),
  asphalt: (o) => toon(o.color ?? 0x8a90a0, { roughness: 0.95, ...o, map: concrete({ seed: 22, stains: true, cracks: false }) }),
  paint: (o) => toon(o.color ?? 0xffffff, { roughness: 0.42, metalness: 0.48, ...o, map: chippedPaint(o) }),
};

export function material(kind, opts = {}) {
  const fn = KINDS[kind];
  if (!fn) throw new Error(`textures.material: unknown kind "${kind}"`);
  return fn(opts);
}

/** Unlit fogged material for distant scenery (cheap, no shadows). */
const flatCache = new Map();
export function flat(color, opts = {}) {
  const key = `${color}|${opts.map ? opts.map.uuid : ''}|${opts.side ?? ''}|${opts.alphaTest ?? ''}|${opts.transparent ? opts.opacity : ''}`;
  if (flatCache.has(key)) return flatCache.get(key);
  const m = new THREE.MeshBasicMaterial({
    color,
    map: opts.map ?? null,
    fog: true,
    side: opts.side ?? THREE.FrontSide,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    alphaTest: opts.alphaTest ?? 0,
    depthWrite: opts.depthWrite ?? true,
  });
  flatCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------------------------
// Shared 1024² trim sheet: an 8×8 grid of seamless 128px tiles (120px pattern + 4px wrapped
// gutter) sampled triplanar by the kit cel material. Patterns are near-white so per-vertex
// palette colour multiplies through; dark lines are ink-tinted, never pure black.
// ---------------------------------------------------------------------------------------------
/** Tile index by name. 0 = untextured (shader skips the lookup). */
export const TRIM = {
  none: 0, panel: 1, louver: 2, grille: 3, hazard: 4, shutter: 5, window: 6, tread: 7,
  corrugated: 8, tiles: 9, rivets: 10, glass: 11, grate: 12, brick: 13, ribs: 14, dots: 15, chevron: 16,
};
export const TRIM_GRID = 8, TRIM_TILE = 128, TRIM_PAT = 120, TRIM_GUTTER = 4;

const TRIM_DRAW = {
  panel(g, S) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#eef0f6'; g.fillRect(0, 4, S, 10);
    g.fillStyle = '#aeb7cf'; g.fillRect(0, 0, S, 3); g.fillRect(0, 0, 3, S);
    g.fillStyle = '#d9deea'; g.fillRect(0, 3, S, 1); g.fillRect(3, 0, 1, S);
    g.fillStyle = '#8f9ac0';
    for (const x of [10, S - 10]) for (const y of [10, S - 10]) { g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill(); }
  },
  louver(g, S) {
    g.fillStyle = '#f4f5f9'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 15) {
      g.fillStyle = '#ffffff'; g.fillRect(0, y, S, 4);
      g.fillStyle = '#9aa4c4'; g.fillRect(0, y + 9, S, 4);
      g.fillStyle = '#5a6488'; g.fillRect(0, y + 12, S, 3);
    }
  },
  grille(g, S) {
    g.fillStyle = '#eef0f6'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#4a4470';
    for (let y = 6; y < S; y += 15) for (let x = 4; x < S; x += 20) { g.beginPath(); g.roundRect(x, y, 12, 5, 2.5); g.fill(); }
  },
  hazard(g, S) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#2a2150';
    for (let k = -2; k < 3; k++) {
      const o = k * S / 2;
      g.beginPath(); g.moveTo(o, S); g.lineTo(o + S / 4, S); g.lineTo(o + S / 4 + S, 0); g.lineTo(o + S, 0); g.closePath(); g.fill();
    }
  },
  shutter(g, S) {
    g.fillStyle = '#f2f3f8'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 12) {
      g.fillStyle = '#ffffff'; g.fillRect(0, y, S, 5);
      g.fillStyle = '#b4bcd4'; g.fillRect(0, y + 8, S, 2);
      g.fillStyle = '#7d87ab'; g.fillRect(0, y + 10, S, 2);
    }
  },
  window(g, S) {
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#2a2150'; g.fillRect(8, 8, S - 16, S - 16);
    const grd = g.createLinearGradient(0, 10, 0, S - 10);
    grd.addColorStop(0, '#c8f4ff'); grd.addColorStop(0.45, '#5fc8ff'); grd.addColorStop(1, '#2e7fe0');
    g.fillStyle = grd;
    for (const [x, y] of [[11, 11], [S / 2 + 2, 11], [11, S / 2 + 2], [S / 2 + 2, S / 2 + 2]]) g.fillRect(x, y, S / 2 - 13, S / 2 - 13);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [x, y] of [[11, 11], [S / 2 + 2, S / 2 + 2]]) { g.beginPath(); g.moveTo(x + 4, y + 22); g.lineTo(x + 22, y + 4); g.lineTo(x + 30, y + 4); g.lineTo(x + 4, y + 30); g.closePath(); g.fill(); }
  },
  tread(g, S) {
    g.fillStyle = '#e8ebf2'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#9ea8c6'; g.lineWidth = 2;
    for (let y = 0; y < S; y += 20) for (let x = (y / 20) % 2 ? 10 : 0; x < S + 10; x += 20) {
      g.save(); g.translate(x, y + 10); g.rotate((y / 20) % 2 ? 0.7 : -0.7); g.fillRect(-7, -2.5, 14, 5); g.strokeRect(-7, -2.5, 14, 5); g.restore();
    }
  },
  corrugated(g, S) {
    for (let x = 0; x < S; x++) {
      const t = (Math.sin((x / S) * Math.PI * 2 * 6) + 1) / 2;
      const v = Math.round(200 + t * 55);
      g.fillStyle = `rgb(${v},${v},${Math.min(255, v + 8)})`; g.fillRect(x, 0, 1, S);
    }
  },
  tiles(g, S) {
    g.fillStyle = '#c9d2e6'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#ffffff';
    for (let y = 0; y < S; y += 30) for (let x = 0; x < S; x += 30) g.fillRect(x + 2, y + 2, 26, 26);
  },
  rivets(g, S) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#c3cadc'; g.fillRect(0, S / 2 - 1, S, 2);
    g.fillStyle = '#8590b6';
    for (let x = 10; x < S; x += 20) for (const y of [S / 2 - 18, S / 2 + 18]) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  },
  glass(g, S) {
    const grd = g.createLinearGradient(0, 0, 0, S);
    grd.addColorStop(0, '#d6f6ff'); grd.addColorStop(0.5, '#7fd2fb'); grd.addColorStop(1, '#3f86dc');
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
    g.fillStyle = '#e8ecf6'; g.fillRect(0, 0, S, 6); g.fillRect(0, 0, 6, S);
    g.fillStyle = '#2a2150'; g.fillRect(6, 6, S, 1.5); g.fillRect(6, 6, 1.5, S);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.moveTo(20, 70); g.lineTo(70, 20); g.lineTo(84, 20); g.lineTo(20, 84); g.closePath(); g.fill();
  },
  grate(g, S) {
    g.fillStyle = '#3a3462'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#d6dbea';
    for (let x = 0; x < S; x += 12) g.fillRect(x, 0, 4, S);
    for (let y = 0; y < S; y += 40) g.fillRect(0, y, S, 4);
  },
  brick(g, S) {
    g.fillStyle = '#b9c0d6'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#ffffff';
    for (let r = 0; r < 6; r++) for (let x = (r % 2) * -15; x < S; x += 30) g.fillRect(x + 2, r * 20 + 2, 26, 16);
    g.fillStyle = '#f1f2f8';
    for (let r = 0; r < 6; r++) for (let x = (r % 2) * -15; x < S; x += 30) g.fillRect(x + 2, r * 20 + 2, 26, 4);
  },
  ribs(g, S) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 20) { g.fillStyle = '#c7cee0'; g.fillRect(x + 14, 0, 3, S); g.fillStyle = '#8f99bd'; g.fillRect(x + 17, 0, 3, S); }
  },
  dots(g, S) {
    g.fillStyle = '#f2f4f9'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#5b6590';
    for (let y = 5; y < S; y += 10) for (let x = (y / 10) % 2 ? 10 : 5; x < S; x += 10) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
  },
  chevron(g, S) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#2a2150';
    for (const x of [0, S / 2]) {
      g.beginPath(); g.moveTo(x + 8, 10); g.lineTo(x + 26, 10); g.lineTo(x + 52, S / 2); g.lineTo(x + 26, S - 10); g.lineTo(x + 8, S - 10); g.lineTo(x + 34, S / 2); g.closePath(); g.fill();
    }
  },
};

/**
 * Cached 1024² trim-sheet texture. Tiles are seamless; each cell repeats its pattern into a 4px
 * gutter so mip levels and linear filtering never pick up the neighbouring tile.
 */
export function trimSheet() {
  return cached('trimSheet', () => {
    const W = TRIM_GRID * TRIM_TILE;
    const { c, g } = canvas(W);
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, W);
    const { c: pc, g: pg } = canvas(TRIM_PAT);
    for (const [name, idx] of Object.entries(TRIM)) {
      const draw = TRIM_DRAW[name];
      if (!draw) continue;
      pg.clearRect(0, 0, TRIM_PAT, TRIM_PAT);
      draw(pg, TRIM_PAT);
      const x0 = (idx % TRIM_GRID) * TRIM_TILE, y0 = Math.floor(idx / TRIM_GRID) * TRIM_TILE;
      g.save(); g.beginPath(); g.rect(x0, y0, TRIM_TILE, TRIM_TILE); g.clip();
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        g.drawImage(pc, x0 + TRIM_GUTTER + dx * TRIM_PAT, y0 + TRIM_GUTTER + dy * TRIM_PAT);
      }
      g.restore();
    }
    const t = tex(c, { wrap: false });
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });
}

/** Atlas UV rect [u0, v0, u1, v1] (flipY-aware) of a trim tile's seamless 120px pattern area. */
export function trimRect(name) {
  const idx = typeof name === 'number' ? name : (TRIM[name] ?? 0);
  const W = TRIM_GRID * TRIM_TILE;
  const x0 = (idx % TRIM_GRID) * TRIM_TILE + TRIM_GUTTER, y0 = Math.floor(idx / TRIM_GRID) * TRIM_TILE + TRIM_GUTTER;
  return [x0 / W, 1 - (y0 + TRIM_PAT) / W, (x0 + TRIM_PAT) / W, 1 - y0 / W];
}

/** Remap a geometry's 0..1 UVs (in place) onto a trim tile, so ordinary-map materials can use it. */
export function trimUV(geo, name) {
  const [u0, v0, u1, v1] = trimRect(name), uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (uv.getX(i) % 1) * (u1 - u0), v0 + (uv.getY(i) % 1) * (v1 - v0));
  uv.needsUpdate = true;
  return geo;
}
