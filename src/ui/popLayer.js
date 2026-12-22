// Player event stickers: screen-space JSR die-cut stickers that pop over the skater's head (tracked every
// frame, so they never get left behind at speed), coalesce rapid repeats, then arc into the HUD panel they
// affected and pulse it. Ghost popups stay 3D world sprites (render/fx.js).
//
// Only `transform` + `opacity` are animated; #pop-layer is position:fixed at the viewport origin with no
// zoom/scale, so getBoundingClientRect() coordinates map 1:1 regardless of the HUD's --ui scale.

const INK = '#1b1230';
const PAPER = '#fff6e0';
const HOLD = 1.05;         // phase 1: pop & hold over the head (readable at speed)
const REFRESH = 0.30;      // hold time added back when a repeat coalesces in
const FLY = 0.38;          // phase 2: arc into the HUD panel
const RISE = 0.42;         // phase 2 (no target): rise ~28 px & fade in place
const INTRO = 0.16;        // pop-in overshoot
const BOUNCE = 0.2;        // coalesce bounce 1.18 → 1.0
const GAP = 38;            // vertical stacking px
const MAX_HOLD = 4;        // simultaneous holding stickers
const MARGIN = 10;         // viewport clamp

const INV_RE = /(^|[^A-Z-])(ORE|INGOT|PLATE|GEAR|COPPER|WIRE|MOTOR|CARBON|STEEL|RESIN|BEARING|TRUCK|SCRAP|BAG|SPILLED|STASH)S?(?![A-Z-])/;
const NRG_RE = /(^|[^A-Z-])(HEAT|SPIN|LIFT|PRESS|PRESSURE|OVERDRIVE|REDLINE|POWER)(?![A-Z-])/;
const CRED_RE = /CRED|SHIP/;

/** Which HUD panel an event lands in: 'cred' | 'bag' | 'energy' | null (pure stunt, no fly-away). */
export function popTargetKind(text, item = null, flavor = null) {
  const t = String(text).toUpperCase();
  if (CRED_RE.test(t)) return 'cred';
  if (item || INV_RE.test(t)) return 'bag';
  if (flavor || NRG_RE.test(t)) return 'energy';
  return null;
}

/** `+3 ORE` → { n: 3, rest: 'ORE', pre: '' }; `BANKED +4 HEAT` → { n: 4, rest: 'HEAT', pre: 'BANKED ' }. */
export function parseCount(text) {
  const m = /^(.*?)\+(\d+(?:\.\d+)?)\s+(.+)$/.exec(String(text));
  return m ? { pre: m[1], n: Number(m[2]), rest: m[3] } : null;
}

function luma(css) {
  let r = 1, g = 1, b = 1;
  const s = String(css).trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    r = parseInt(h.slice(0, 2), 16) / 255; g = parseInt(h.slice(2, 4), 16) / 255; b = parseInt(h.slice(4, 6), 16) / 255;
  } else if ((m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s))) {
    r = m[1] / 255; g = m[2] / 255; b = m[3] / 255;
  }
  return r * 0.299 + g * 0.587 + b * 0.114;
}

const easeOutBack = (t) => { const c = 1.9; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const fmtN = (n) => (n % 1 ? n.toFixed(1) : String(n));

export class PopLayer {
  /** @param {{ targets?: Record<string, () => Element|null>, onArrive?: (el: Element, color: string) => void }} o */
  constructor({ targets = {}, onArrive = null, parent = null } = {}) {
    this.targets = targets;
    this.onArrive = onArrive;
    this.items = [];
    this.head = null; // { x, y, visible } in viewport px
    this.enabled = typeof document !== 'undefined';
    if (!this.enabled) return;
    let el = document.getElementById('pop-layer');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pop-layer';
      el.setAttribute('aria-hidden', 'true');
      (parent || document.getElementById('hud') || document.body).appendChild(el);
    }
    this.el = el;
  }

  /** Player event → sticker over the skater's head (coalescing with a matching one still holding). */
  push(text, color = '#ffd624', item = null, flavor = null) {
    if (!this.enabled) return null;
    text = String(text);
    const parsed = parseCount(text);
    const key = parsed ? `n:${parsed.pre}|${parsed.rest}` : `t:${text}`;
    const hit = this.items.find((s) => s.phase === 1 && s.key === key);
    if (hit) {
      if (parsed) { hit.n += parsed.n; this._setText(hit, `${hit.pre}+${fmtN(hit.n)} ${hit.rest}`); }
      hit.hold = Math.min(HOLD + 0.35, hit.hold + REFRESH);
      hit.bounce = BOUNCE;
      return hit;
    }
    const holding = this.items.filter((s) => s.phase === 1);
    if (holding.length >= MAX_HOLD) this._launch(holding[0]); // oldest makes room

    const el = document.createElement('div');
    el.className = 'pop-stk';
    const dark = luma(color) < 0.45;
    el.innerHTML = '<div class="pop-face"><b></b><i class="pop-slash"></i></div>';
    el.style.setProperty('--pc', color);
    el.style.setProperty('--ps', dark ? '#ffd624' : INK);
    if (dark) el.classList.add('dark');
    const s = {
      el, label: el.querySelector('b'), key, color, item, flavor,
      kind: popTargetKind(text, item, flavor),
      n: parsed?.n ?? 0, pre: parsed?.pre ?? '', rest: parsed?.rest ?? '',
      phase: 1, t: 0, hold: HOLD, bounce: 0, slot: holding.length >= MAX_HOLD ? MAX_HOLD - 1 : holding.length, off: null,
      x: 0, y: 0, scale: 0.4, alpha: 0,
    };
    el.dataset.kind = s.kind || 'stunt';
    this._setText(s, text);
    this.el.appendChild(el);
    this.items.push(s);
    this._place(s);
    return s;
  }

  _setText(s, text) { s.text = text; s.label.textContent = text; s.el.dataset.text = text; }

  _target(kind) {
    const get = kind && this.targets[kind];
    const el = get?.();
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
    return { el, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  _launch(s) {
    if (s.phase !== 1) return;
    s.phase = 2; s.t = 0;
    s.tgt = this._target(s.kind);
    s.x0 = s.x; s.y0 = s.y;
    if (s.tgt) {
      const x2 = s.tgt.x, y2 = s.tgt.y;
      // control point: mid-way, kicked up and outward so the path reads as a throw, not a slide
      const dx = x2 - s.x0;
      s.cx = s.x0 + dx * 0.5 + (dx >= 0 ? -1 : 1) * Math.min(90, Math.abs(dx) * 0.25);
      s.cy = Math.min(s.y0, y2) - Math.max(70, Math.abs(y2 - s.y0) * 0.35);
      s.cy = Math.max(MARGIN, s.cy);
      s.el.classList.add('fly');
    } else s.el.classList.add('rise');
  }

  _place(s, dt = 1) {
    const h = this.head;
    const W = window.innerWidth, H = window.innerHeight;
    const hx = Math.max(90, Math.min(W - 90, h ? h.x : W / 2));
    const hy = h ? h.y : H * 0.42;
    // only the stack offset is smoothed (re-stacking as older stickers fly off); the head lock itself is exact
    const want = s.slot * GAP;
    s.off = s.off == null ? want : s.off + (want - s.off) * (1 - Math.exp(-dt * 22));
    s.x = hx;
    // clamp inside the viewport, keeping the stack's spacing at the top edge
    s.y = Math.max(MARGIN + 18 + s.off, Math.min(H - MARGIN - 18, hy - 22 - s.off));
  }

  /** @param {number} dt @param {{x:number,y:number,visible:boolean}|null} head viewport px of the skater's head */
  update(dt, head) {
    if (!this.enabled) return;
    if (head) this.head = head;
    // re-slot holding stickers oldest-first so the stack stays tight as older ones fly off
    let slot = 0;
    for (const s of this.items) if (s.phase === 1) s.slot = slot++;
    for (let k = this.items.length - 1; k >= 0; k--) {
      const s = this.items[k];
      s.t += dt;
      if (s.phase === 1) {
        this._place(s, dt);
        const intro = Math.min(1, s.t / INTRO);
        let sc = 0.4 + 0.6 * easeOutBack(intro);
        if (s.bounce > 0) { s.bounce = Math.max(0, s.bounce - dt); const b = s.bounce / BOUNCE; sc = 1 + 0.18 * b * b; }
        s.scale = sc; s.alpha = Math.min(1, s.t / 0.08);
        if (s.t >= s.hold) this._launch(s);
      } else if (s.tgt) {
        const u = Math.min(1, s.t / FLY), e = easeInOut(u), iu = 1 - e;
        s.x = iu * iu * s.x0 + 2 * iu * e * s.cx + e * e * s.tgt.x;
        s.y = iu * iu * s.y0 + 2 * iu * e * s.cy + e * e * s.tgt.y;
        s.scale = 1 - 0.45 * e;
        s.alpha = u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
        if (u >= 1) { this.onArrive?.(s.tgt.el, s.color, s); this._remove(k); continue; }
      } else {
        // pure stunt / hidden target: keep tracking the head, drift up ~28 px and fade
        this._place(s, dt);
        const u = Math.min(1, s.t / RISE);
        s.y -= 28 * (1 - (1 - u) * (1 - u));
        s.scale = 1;
        s.alpha = 1 - u;
        if (u >= 1) { this._remove(k); continue; }
      }
      s.el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.scale.toFixed(3)})`;
      s.el.style.opacity = s.alpha.toFixed(3);
    }
  }

  _remove(k) { const [s] = this.items.splice(k, 1); s.el.remove(); }

  clear() { for (let k = this.items.length - 1; k >= 0; k--) this._remove(k); }
}
