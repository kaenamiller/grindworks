// DOM HUD: score, combo, trick energy, bag, contracts, record badge, build-mode panels, recipe book.
import { FLAVORS, FLAVOR_HUD, ITEMS, BAG_CAP, PHYS } from '../config.js';
import { PIECES, PIECE_ORDER } from '../world/pieces.js';
import { GOALS, RUSH_TOKEN_EVERY } from '../game/stats.js';
import { RECIPES, stokeFactor, machineLabelInfo, OVERCLOCK_NAMES, IN_CAP, OUT_CAP } from '../game/machines.js';
import { Progression, STARTING_PIECES, ZONE_LABELS, pieceLook } from '../game/progression.js';
import { Shop, BountyBoard, DECKS, TRAILS, RIDERS as SHOP_RIDERS, attachShop } from '../game/shop.js';
import { preloadDeckArt } from '../render/skaterModel.js';
import { Tutorial, attachTutorial, STEPS } from '../game/tutorial.js';
import * as GhostMod from '../game/ghosts.js';
import { getPieceIcon, warmPieceIcons } from './pieceIcons.js';
import { Vector3 } from 'three';
import { guideAction } from '../game/guide.js';
import { PopLayer } from './popLayer.js';

const $ = (id) => document.getElementById(id);

// Mirrors skater.js SPECIALS (not exported) so special tricks get gold/magenta chips.
const SPECIAL_NAMES = new Set([
  'Kickflip Underflip', 'Hardflip Late Flip', 'Casper Flip',
  'Christ Air', 'Madonna', 'Judo',
  'Darkslide', 'Hurricane', 'Rocket Grind',
]);
const CHIP_MAX = 7;
const ROLL_TIME = 0.35;

function escHtml(t) {
  return String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

/** Restart a one-shot CSS animation class on an element. */
function retrigger(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** Rolling counter: eases a displayed number toward its target over ~ROLL_TIME seconds. */
function rollToward(r, target, dt) {
  if (r.shown == null || target < r.shown) { r.shown = target; r.rate = 0; return; }
  if (target !== r.target) { r.target = target; r.rate = Math.max(1, (target - r.shown) / ROLL_TIME); }
  if (r.shown < target) r.shown = Math.min(target, r.shown + r.rate * Math.max(0, dt || 0.016));
}

const SHIP_SHOW = ['ingot', 'plate', 'gear', 'steel', 'wire', 'bearing', 'motor', 'truck'];
const ITEM_CODE = {
  ore: '<svg viewBox="0 0 24 24"><path d="M5 17L3 10l6-5 8 1 4 6-3 6-7 2z"/></svg>',
  scrap: '<svg viewBox="0 0 24 24"><path d="M4 6l8-3 8 5-3 9-9 4-5-6zm5 5v4h6v-4z"/></svg>',
  copper: '<svg viewBox="0 0 24 24"><path d="M6 5h12v3H6zm-1 5h14v3H5zm1 5h12v3H6z"/></svg>',
  carbon: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2l8.7 5v10L12 22l-8.7-5V7zm0 5.2L7.6 9.8v4.4L12 16.8l4.4-2.6V9.8z"/></svg>',
  resin: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2c4.2 5.6 7 9.4 7 13a7 7 0 0 1-14 0c0-3.6 2.8-7.4 7-13zM8.5 14.5a3.5 3.5 0 0 0 3.5 3.5v-2a1.5 1.5 0 0 1-1.5-1.5z"/></svg>',
  ingot: '<svg viewBox="0 0 24 24"><path d="M6 8h12l3 8H3z"/></svg>',
  plate: '<svg viewBox="0 0 24 24"><path d="M3 7h18v10H3zm3 2v2h2V9zm10 0v2h2V9zM6 13v2h2v-2zm10 0v2h2v-2z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M10 2h4l1 3 3 1 2-2 3 3-2 2 1 3 3 1v4l-3 1-1 3 2 2-3 3-2-2-3 1-1 3h-4l-1-3-3-1-2 2-3-3 2-2-1-3-3-1v-4l3-1 1-3-2-2 3-3 2 2 3-1zm2 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg>',
  steel: '<svg viewBox="0 0 24 24"><path d="M4 5h16v3h-6v8h6v3H4v-3h6V8H4z"/></svg>',
  wire: '<svg viewBox="0 0 24 24"><path d="M4 6h16v3H4zm2 4h12v4H6zm-2 5h16v3H4z"/></svg>',
  bearing: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10z"/></svg>',
  motor: '<svg viewBox="0 0 24 24"><path d="M5 7h11v10H5zm12 3h4v4h-4zM7 4h7v2H7z"/></svg>',
  truck: '<svg viewBox="0 0 24 24"><path d="M2 7h20v4H2zm4 5h12v3H6zm-2 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm16 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>',
};
const TALLY_PIPS = 10;
const ARC_SEGS = 18;
const SPARK_N = 48;
const SPARK_EVERY = 2;
const FLAVOR_ICON = Object.fromEntries(Object.entries(FLAVOR_HUD).map(([k, f]) => [k, `<svg viewBox="0 0 24 24"><path d="${f.path}"/></svg>`]));

/** One annular arc segment (angles in degrees from 12 o'clock) for the trick-meter gauge. */
function arcSeg(cx, cy, r0, r1, a0, a1) {
  const pt = (r, a) => {
    const t = (a * Math.PI) / 180;
    return `${(cx + r * Math.sin(t)).toFixed(2)} ${(cy - r * Math.cos(t)).toFixed(2)}`;
  };
  return `M${pt(r1, a0)} A${r1} ${r1} 0 0 1 ${pt(r1, a1)} L${pt(r0, a1)} A${r0} ${r0} 0 0 0 ${pt(r0, a0)}Z`;
}

function mixHex(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}

// ---- input-aware glyphs ----
// Every hotkey is a <kbd data-kb data-pad>. paintKbd() flips its face (and pad colour) the instant the device changes;
// foreign <kbd>s (tutorial, build.js) are annotated by the observer in HUD._watchGlyphs.
let DEV = 'keyboard';
const PAD_OF = {
  TAB: 'Back', SPACE: 'A', J: 'X', K: 'B', L: 'Y', Z: 'LB', O: 'RT', X: 'B', ESC: 'Start', ENTER: 'A',
  LMB: 'A', RMB: 'B', Q: 'LB', E: 'RB', F: 'LS', W: 'LS', S: 'LS', 'W/S': 'LS', 'A/D': 'LS', WASD: 'LS', M: 'RS', N: 'Y', G: '', B: '',
  START: 'Start', SELECT: 'Back', BACK: 'Back', '~': 'RS',
};
const PAD_TOKENS = new Set(['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'LS', 'RS', 'START', 'SELECT', 'BACK', 'D-PAD']);
const TOUCH_OF = {
  SPACE: 'OLLIE', J: 'FLIP', K: 'GRAB', L: 'GRIND', SHIFT: 'MANUAL', O: 'STANCE',
  W: 'STICK', S: 'STICK', A: 'STICK', D: 'STICK', 'A/D': 'STICK', 'W/S': 'STICK', WASD: 'STICK',
  Q: 'SPIN', E: 'SPIN', Z: 'REW', F: 'RUSH', R: 'REC', T: 'RETRY', TAB: 'MODE', ESC: 'PAUSE',
  V: 'WALK', U: 'UNDO', G: 'SHOP', X: 'DEL', C: 'CANCEL', H: 'HELP',
};
const touchLabel = (kb) => TOUCH_OF[String(kb).trim().toUpperCase()] || kb;
const padLabel = (t) => ({ START: 'Start', SELECT: 'Back', BACK: 'Back' })[String(t).toUpperCase()] || t;
function padOf(kb, build) {
  const k = String(kb).trim().toUpperCase();
  if (k === 'R') return build ? 'Y' : 'Start';
  return k in PAD_OF ? PAD_OF[k] : '';
}
function attrEsc(t) { return String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }
/** Dual glyph. pad === undefined → derived from the keyboard key; '' → no pad binding (stays a dim keycap). */
function kbd(kb, pad) {
  const p = pad === undefined ? padOf(kb) : padLabel(pad);
  const shown = DEV === 'gamepad' ? (p || kb) : DEV === 'touch' ? touchLabel(kb) : kb;
  return `<kbd data-kb="${attrEsc(kb)}" data-pad="${attrEsc(p)}"${DEV === 'gamepad' && p ? ` data-pg="${attrEsc(p.toUpperCase())}"` : ''}${DEV === 'gamepad' && !p ? ' class="np"' : ''}>${attrEsc(shown)}</kbd>`;
}
function paintKbd(el, dev) {
  const kb = el.dataset.kb, pad = el.dataset.pad, usePad = dev === 'gamepad';
  const txt = usePad ? (pad || kb) : dev === 'touch' ? touchLabel(kb) : kb;
  if (el.textContent !== txt) el.textContent = txt;
  if (usePad && pad) el.dataset.pg = pad.toUpperCase(); else delete el.dataset.pg;
  el.classList.toggle('np', usePad && !pad);
}
/** Tutorial strings hold <b>KEY</b> tokens; turn the ones that are real glyphs into live <kbd>s. */
const KB_TOKENS = new Set(['W', 'A/D', 'A', 'D', 'S', 'W/S', 'SPACE', 'SHIFT', 'TAB', 'C', 'R', 'L', 'J', 'K', 'T', 'Z', 'F', 'G', 'B', 'LMB', 'RMB', 'X', 'ESC', 'V', 'U', 'Q', 'E', 'O', 'N']);
function glyphify(html, dev, build) {
  return html.replace(/<b>([^<]{1,8})<\/b>/g, (m, tok) => {
    const t = tok.trim();
    if (dev === 'gamepad') {
      if (!PAD_TOKENS.has(t.toUpperCase())) return m;
      return `<kbd data-kb="${attrEsc(t)}" data-pad="${attrEsc(padLabel(t))}" data-pg="${attrEsc(padLabel(t).toUpperCase())}">${attrEsc(padLabel(t))}</kbd>`;
    }
    if (dev === 'touch') {
      if (!KB_TOKENS.has(t.toUpperCase())) return m;
      return `<kbd data-kb="${attrEsc(t)}" data-pad="${attrEsc(padOf(t, build))}">${attrEsc(touchLabel(t))}</kbd>`;
    }
    if (!KB_TOKENS.has(t.toUpperCase())) return m;
    return `<kbd data-kb="${attrEsc(t)}" data-pad="${attrEsc(padOf(t, build))}">${attrEsc(t)}</kbd>`;
  });
}
/** Tokens are 'KEY' or 'KEY|PADGLYPH'. padOnly: tokens are already pad glyphs. */
function pill(keys, label, cls = '', padOnly = false) {
  const ks = (Array.isArray(keys) ? keys : [keys]).map((k) => {
    const [a, b] = String(k).split('|');
    return padOnly ? kbd(padLabel(a), padLabel(a)) : kbd(a, b);
  }).join('');
  return `<div class="hint-pill ${cls}">${ks}<span>${label}</span></div>`;
}
const ppill = (keys, label, cls = '') => pill(keys, label, cls, true);

/** Pad recording hint: tap LB rewinds, hold fills toward cancel. */
function recLbHint(hold) {
  const p = Math.max(0, Math.min(1, hold || 0));
  const fill = p > 0.02
    ? `background:linear-gradient(90deg,rgba(255,90,90,.92) ${(p * 100).toFixed(1)}%,rgba(18,22,32,.72) ${(p * 100).toFixed(1)}%)`
    : '';
  const style = fill ? ` style="${fill}"` : '';
  return `<div class="hint-pill rec"${style}>${kbd('LB', 'LB')}<span>tap rewind · hold cancel</span></div>`;
}

function cssCol(c) {
  if (typeof c === 'number') return `#${c.toString(16).padStart(6, '0')}`;
  return c || '#8a6a42';
}

function timingControl(kind, name) {
  const delay = kind === 'delay';
  const label = delay ? 'Loop wait delay' : 'Loop start offset';
  const step = delay ? '0.5s' : '5%';
  return `<div class="gm-timing gm-${kind}" data-act="${kind}" title="${delay ? 'Wait at the start of each cycle' : 'Stagger starts to avoid collisions. Hatching marks the wait.'}">
    <div class="offset-title">${delay ? 'WAIT' : 'OFFSET'}<output></output></div>
    <div class="gm-stepper">
      <button type="button" data-act="${kind}-minus" aria-label="Decrease ${label} by ${step}">−</button>
      <div class="offset-track">
        ${delay ? '<div class="delay-fill"></div>' : '<div class="wait-segment"></div><div class="offset-peers"></div><i class="offset-head"></i>'}
        <i class="offset-start"></i>
        <input type="range" aria-label="${label} for ${attrEsc(name)}" min="0" max="${delay ? GhostMod.MAX_WAIT_DELAY : 100}" step="${delay ? 0.1 : 1}">
      </div>
      <button type="button" data-act="${kind}-plus" aria-label="Increase ${label} by ${step}">+</button>
    </div>
  </div>`;
}

function timingPanel(name) {
  return `<div class="gm-clock">
    <div class="gm-cycle">
      <span>CYCLE <output></output></span>
      <b class="offset-risk" hidden>COLLISION RISK</b>
      <button type="button" data-act="sync">SYNC CYCLE</button>
    </div>
    ${timingControl('offset', name)}
    ${timingControl('delay', name)}
    <div class="timing-hint"></div>
  </div>`;
}

function machineReadout(machine) {
  const info = machineLabelInfo(machine);
  if (machine.kind === 'stash') {
    const contents = info.contents.map(({ item, have }) => `${item} ×${have}`).join(' · ');
    const full = info.fill >= info.cap;
    return { badge: full ? 'STASH FULL' : 'IDLE', warning: full,
      buffers: `Stored ${info.fill}/${info.cap} · ${contents || 'Empty'} · Filter ${info.filter || 'all'}` };
  }
  const stop = info.status.starve;
  let badge = 'IDLE';
  if (info.busy) badge = OVERCLOCK_NAMES[info.overclockTier] || 'RUNNING';
  else if (stop?.kind === 'output') badge = 'OUTPUT FULL';
  else if (stop) badge = 'NEEDS ' + (stop.items || stop.flavors).join(' + ').toUpperCase();
  const ins = info.inputs.map(({ item, have }) => `${item} ${have}/${IN_CAP}`).join(' · ');
  const { item, have } = info.output;
  return { badge, warning: !!stop, buffers: `IN ${ins}  →  OUT ${item} ${have}/${OUT_CAP}` };
}

function recipeChips(r) {
  if (!r) return '';
  const ins = Object.keys(r.inputs || { [r.input]: 1 }).map((it) => `<span class="chip ${it}">${it.toUpperCase()}</span>`).join(' + ');
  const en = Object.entries(r.energy || {}).map(([f, n]) => `<span class="chip ${f}">${FLAVORS[f]?.label || f}×${n}</span>`).join(' ');
  return ` ${ins} + ${en} → <span class="chip ${r.output}">${r.output.toUpperCase()}</span>`;
}

function qs() {
  try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); }
}
function autostart() { return qs().has('autostart'); }

// ---- guidance projection helpers (shared scratch, no per-frame allocation) ----
const _gv = new Vector3();
const _gp = { x: 0, y: 0, on: false, ang: 0 };
/** World -> CSS px. Off-screen/behind points are clamped onto an inset ellipse; `ang` points toward the target. */
function guideProject(camera, x, y, z, g) {
  _gv.set(x, y, z).project(camera);
  let px = _gv.x, py = _gv.y;
  const behind = _gv.z > 1;
  if (behind) { px = -px; py = -py; }
  _gp.on = !behind && Math.abs(px) < 0.94 && Math.abs(py) < 0.9;
  if (!_gp.on) { const k = 1 / Math.max(1e-4, Math.hypot(px / 0.9, py / 0.62)); px *= k; py *= k; }
  _gp.ang = Math.atan2(-py * g.H, px * g.W);
  _gp.x = (px * 0.5 + 0.5) * g.W; _gp.y = (-py * 0.5 + 0.5) * g.H;
  return _gp;
}
/** True when a projected tag's card (centred on x, sitting `lift` px above y) would overlap any HUD panel rect. */
function cardUnderRects(rects, t, x, y, lift) {
  if (!t.cw && !t.hidden) { t.cw = t.card?.offsetWidth || 0; t.ch = t.card?.offsetHeight || 0; }
  const w = (t.cw || 240) / 2, x0 = x - w, x1 = x + w, y1 = y - lift + 4, y0 = y1 - (t.ch || 48);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (x1 > r.left - 8 && x0 < r.right + 8 && y1 > r.top - 8 && y0 < r.bottom + 8) return true;
  }
  return underRects(rects, x, y);
}
function underRects(rects, x, y) {
  for (let i = 0; i < rects.length; i++) { const r = rects[i]; if (x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12) return true; }
  return false;
}
/** Lift a muted item swatch toward white so it reads as an accent on the dark tag glass. */
function liftHex(css) {
  const n = parseInt(String(css).replace('#', ''), 16);
  if (Number.isNaN(n)) return css;
  const l = (c) => Math.round(c + (255 - c) * 0.3);
  return `rgb(${l((n >> 16) & 255)},${l((n >> 8) & 255)},${l(n & 255)})`;
}

export class HUD {
  constructor() {
    this.el = {
      hud: $('hud'), score: $('score'), shipped: $('shipped'), mode: $('mode-badge'), rec: $('rec'),
      goalList: $('goal-list'), goalsCount: $('goals-count'), goals: $('goals'),
      contracts: $('contract-list') || $('goal-list'),
      combo: $('combo'), comboNames: $('combo-names'), comboScore: $('combo-score'),
      tally: $('tally'), bag: $('bag'), speed: $('speed'), hints: $('hints'), toasts: $('toasts'),
      buildUI: $('build-ui'), hotbar: $('hotbar'), pieceInfo: $('piece-info'),
      factoryList: $('factory-list'), factoryTotals: $('factory-totals'), tooltip: $('tooltip'),
      book: $('recipe-book'), bookBody: $('recipe-book-body'),
      banner: $('unlock-banner'), bannerTitle: $('unlock-banner-title'), bannerName: $('unlock-banner-name'), bannerChips: $('unlock-banner-chips'),
      zoneStamp: $('zone-stamp'),
      cred: $('cred'), credStamp: $('cred-stamp'),
      xpRow: $('xp-row'), xpLvl: $('xp-lvl'), xpFill: $('xp-fill'), xpReady: $('xp-ready'), levelup: $('levelup-modal'),
      gm: $('ghost-panel'), gmList: $('gm-list'), gmSub: $('gm-sub'), gmBtn: $('gm-btn'), gmCount: $('gm-count'), loopLocked: $('loop-locked'),
      special: $('special'), specialFill: $('special-fill'), specialLabel: $('special-label'),
      shop: $('skate-shop'), shopBody: $('skate-shop-body'),
      bountyList: $('bounty-list'),
      panelTabs: $('panel-tabs'),
      coach: $('coach'), coachStep: $('coach-step'), coachLine: $('coach-line'), coachKeys: $('coach-keys'), coachWhy: $('coach-why'),
      worldMark: $('world-mark'),
      bagWrap: $('bag-wrap'),
      rush: $('rush-widget'), vhs: $('vhs-rewind'), retake: $('retake-modal'),
      bagCount: $('bag-count'), scoreCombo: $('score-combo'),
      anEff: $('an-eff-val'), anLine: $('an-line'), anArea: $('an-area'), anRate: $('an-rate'),
      specialFillG: $('special-fill'), specialTrack: $('special-track'),
    };
    this._spark = new Array(SPARK_N).fill(0);
    this._sparkT = SPARK_EVERY;
    this._anT = 0;
    this._eff = null;
    this._arcLit = -1;
    this.cache = {};
    this.flashT = 0;
    // player event stickers: pop over the skater's head, then arc into the panel they changed (ui/popLayer.js)
    this.popLayer = new PopLayer({
      targets: { bag: () => this.el.bagWrap, energy: () => this.el.tally, cred: () => $('cred-row') },
      onArrive: (el, color, item) => { this.pulsePanel(el, color, item?.kind); this.onPopArrive?.(item?.kind); },
    });
    this.progression = null;
    this.shop = null;
    this.bounties = null;
    this.bookOpen = false;
    this.shopOpen = false;
    this.sideTab = 'contracts';
    this.userCollapsed = false;
    this.tutorial = null;
    this.shopFocus = 0;
    this.bookPage = 0;
    this.menuFocus = 0;
    this._thru = new Map();
    this._padNow = [];
    this._stickHold = 0;
    this.device = null; this._mode = 'skate'; this._seenInputDev = null;
    this._gmAction = 'focus';
    this._gmAdjust = false;
    this._timelines = [];
    this.gmRow = 0; this._gmConfirm = null; this._gmKey = ''; this._gmT = 0;
    this._uiDevice = 'keyboard';
    this._cred = null;
    this._hotbarKey = '';
    this._scoreRoll = { shown: null, target: null, rate: 0 };
    this._credRoll = { shown: null, target: null, rate: 0 };
    this._scoreTarget = null;
    this._chipNames = [];
    this._chipKey = '';
    this._heldChip = null;
    this._comboPts = 0;
    this._bagQuietT = 0;
    this._vhsTimer = 0;
    this.el.rush?.addEventListener('click', (e) => { e.stopPropagation(); window.game?.triggerFreightRush?.(); });
    this.buildTally();
    this.buildArc();
    this._watchLayout();
    this._watchGlyphs();
    this._bindFactory();
    this.el.goals?.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]')?.dataset?.tab;
      if (tab) {
        this.sideTab = tab;
        this.el.goals?.classList.toggle('show-bounties', tab === 'bounties');
        this.el.panelTabs?.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
        return;
      }
      if (e.target.closest('.panel-title')) this.el.goals.classList.toggle('collapsed');
    });
    this.el.book?.querySelector('.book-close')?.addEventListener('click', () => this.toggleBook(false));
    this.el.book?.addEventListener('click', (e) => { if (e.target === this.el.book) this.toggleBook(false); });
    this.el.shop?.querySelector('.book-close')?.addEventListener('click', () => this.toggleShop(false));
    this.el.shop?.addEventListener('click', (e) => { if (e.target === this.el.shop) this.toggleShop(false); });
    this.el.shop?.addEventListener('click', (e) => {
      const el = e.target.closest('[data-deck],[data-trail],[data-rider]');
      if (!el) return;
      this.shopFocus = Number(el.dataset.focus) || 0;
      this._buyCosmetic(el);
    });
    this.el.levelup?.addEventListener('click', (e) => {
      const c = e.target.closest('[data-lu]');
      if (c) window.game?.pickLevelUp?.(Number(c.dataset.lu));
    });
    document.getElementById('menu')?.addEventListener('click', (e) => {
      const act = e.target?.dataset?.act;
      if (act === 'shop') {
        window.game?.toggleMenu?.(false);
        this.toggleShop(true);
      }
      if (act === 'skip-tut') {
        window.game?.tutorial?.skip?.();
        this.renderCoach(window.game);
      }
      if (act === 'replay-tut') {
        window.game?.tutorial?.replay?.();
        window.game?.toggleMenu?.(false);
        this.renderCoach(window.game);
      }
    });
    this.el.coach?.addEventListener('click', (e) => {
      if (e.target?.dataset?.coach === 'skip') {
        (window.game?.tutorial || this.tutorial)?.skip?.();
        this.renderCoach(window.game);
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.target?.tagName === 'INPUT') return;
      this._uiDevice = 'keyboard';
      if (window.game?.broadcast?.active) return; // The Automator is on air: main.js owns skip, nothing else opens
      if (this.levelUpOpen) { this._levelUpKeys(e); return; } // Level-Up pick owns the keyboard until resolved
      if (window.game?.modalOpen?.()) return; // save/load + confirm modals own the keyboard
      if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this._gmAllowed()) {
        e.preventDefault(); e.stopPropagation(); this.toggleFactory(); return;
      }
      if (this._mode === 'factory' && this._gmAllowed() && this._gmKeys(e)) return;
      if (e.code === 'Escape' && (this.shopOpen || this.bookOpen)) {
        e.preventDefault();
        e.stopPropagation();
        if (this.shopOpen) this.toggleShop(false);
        else this.toggleBook(false);
        return;
      }
      if (e.code === 'Backquote' && !e.repeat) {
        e.preventDefault();
        this.toggleGoals();
      }
      if (this.shopOpen && this._navKeys(e)) return;
      if (this.bookOpen && this._navBookKeys(e)) return;
      if (e.code === 'KeyB' && !e.repeat) {
        e.preventDefault();
        this.toggleBook();
      }
      if (e.code === 'KeyG' && !e.repeat) {
        e.preventDefault();
        this.toggleShop();
      }
    }, true);
    this._uiLoop = this._uiLoop.bind(this);
    requestAnimationFrame(this._uiLoop);
    const q = qs();
    if (autostart() || q.has('unlock') || q.has('build') || q.has('book') || q.has('shop') || q.has('bounty') || q.has('tut') || q.has('collapse') || q.has('crew') || q.has('factory')) {
      $('title')?.classList.add('hidden');
      this.show();
      this.bindProgression(new Progression());
      if (q.has('book')) this.toggleBook(true);
      if (q.has('collapse')) setTimeout(() => this.toggleGoals(true), 200);
      if (q.has('shop') || q.has('bounty')) {
        setTimeout(() => {
          const g = window.game;
          if (g) {
            g.stats.cred = Math.max(g.stats.cred || 0, 500);
            attachShop(g, g.shop);
            this.bindShop(g.shop, g.bounties);
          } else {
            this.bindShop(new Shop(), new BountyBoard());
          }
          if (q.has('shop')) {
            this._uiDevice = q.has('pad') ? 'gamepad' : this._uiDevice;
            this.toggleShop(true);
            if (q.has('pad')) { this.shopFocus = 0; this._applyShopFocus(); }
          }
          if (q.has('bounty')) {
            this.sideTab = 'bounties';
            this.el.goals?.classList.add('show-bounties');
            this.el.panelTabs?.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'bounties'));
          }
        }, 200);
      }
      if (q.has('tut')) {
        setTimeout(() => {
          const g = window.game;
          if (g) {
            attachTutorial(g, g.tutorial);
            const id = q.get('tut');
            if (id && id !== '1' && id !== '') g.tutorial.goto(id === 'true' ? 0 : id);
            this.bindTutorial(g.tutorial);
          } else {
            this.bindTutorial(new Tutorial());
          }
          this.renderCoach(g);
        }, 200);
      }
      if (q.has('unlock')) {
        this.celebrateUnlock({
          contract: { title: 'Sheet Metal' },
          pieces: ['mill', 'funbox'],
          zones: ['smelt_hall'],
        });
      }
      if (q.has('build')) {
        const applyBuild = () => {
          const locked = {}, lockWhy = {};
          for (const t of PIECE_ORDER) {
            if (!STARTING_PIECES.includes(t) && t !== 'delete') {
              locked[t] = true;
              lockWhy[t] = this.progression?.lockReason(t) || 'Locked';
            }
          }
          const skate = PIECE_ORDER.filter((t) => PIECES[t] && (PIECES[t].category ?? (PIECES[t].machine ? 'factory' : 'skate')) === 'skate');
          this.setMode('build', 'keyboard');
          this.hotbar('rail', () => {}, {
            tools: [...skate, 'delete'], cat: 'skate', locked, lockWhy, onCat: () => {},
          });
          window.game?.setMode?.('build');
        };
        setTimeout(applyBuild, 250);
      }
      if (q.has('crew') || q.has('factory')) {
        setTimeout(() => {
          this._seedCrewDemo(window.game);
          window.game?.setMode('factory');
        }, 400);
      }
    }
  }

  bindProgression(p) { this.progression = p; this.renderContracts(); }
  bindShop(shop, bounties) { this.shop = shop; this.bounties = bounties; if (this.shopOpen) this.renderShop(); }
  bindTutorial(tut) { this.tutorial = tut; this.renderCoach(window.game); }

  // ---------------- next-stop guidance (projected tags · edge pin · build bottlenecks) ----------------
  _guideEls() {
    if (this._gEl !== undefined) return this._gEl;
    const tag = (id) => {
      const root = $(id);
      if (!root) return null;
      return { root, card: root.querySelector('.gt-card'), cw: 0, ch: 0, badge: root.querySelector('.gt-badge'), name: root.querySelector('.gt-name'), act: root.querySelector('.gt-act'), dist: root.querySelector('.gt-dist'), key: '', d: -1, hidden: true };
    };
    const P = tag('guide-primary'), S = tag('guide-secondary'), E = tag('guide-edge');
    this._gEl = P && S && E ? { P, S, E, bneck: $('guide-bneck'), pool: [], chip: $('guide-chip'), chipText: null, rects: [], bandL: [0, 0], bandR: [0, 0], rectT: 99, offT: 0, W: 0, H: 0 } : null;
    return this._gEl;
  }

  _guideFill(t, s) {
    if (t.key === s.key) return;
    t.key = s.key;
    const energy = s.kind === 'energy';
    const col = energy ? (FLAVORS[s.item]?.color ?? '#ff8a4d') : (ITEMS[s.item]?.css ?? '#36e2ff');
    t.root.style.setProperty('--gc', liftHex(col));
    if (t.badge) { t.badge.style.setProperty('--c', col); t.badge.innerHTML = energy ? `<b style="font-size:14px">${FLAVOR_ICON[s.item] || '⚡'}</b>` : (ITEM_CODE[s.item] || ''); }
    if (t.name) t.name.textContent = s.name;
    if (t.act) t.act.textContent = guideAction(s);
    t.d = -1; t.cw = 0; // re-measure the card for HUD-panel avoidance
  }

  _guideShow(t, on) { if (t.hidden === !on) return; t.hidden = !on; t.root.classList.toggle('hidden', !on); }

  _guideRects(g) {
    g.W = window.innerWidth; g.H = window.innerHeight;
    g.rects.length = 0;
    const add = (el) => { const r = el?.getBoundingClientRect(); if (r && r.width && r.height) g.rects.push(r); };
    const lowest = (sel) => { let b = 0; for (const el of document.querySelectorAll(sel)) { const r = el.getBoundingClientRect(); if (r.height) { b = Math.max(b, r.bottom); add(el); } } return b; };
    const tl = lowest('#hud-tl > *');
    // top-right: crew column (factory) and the minimap (skate, a direct #hud child) — whichever reaches lower
    const tr = Math.max(lowest('#hud-tr > *'), lowest('#hud > .minimap:not([hidden])'));
    // bottom-left stack (bag + analytics): per-child rects, top edge bounds the left edge-pin band
    let blTop = g.H;
    for (const el of document.querySelectorAll('#hud-bl > *')) { const r = el.getBoundingClientRect(); if (r.height) { blTop = Math.min(blTop, r.top); add(el); } }
    add($('hud-bc'));
    let hiTop = g.H;
    for (const el of document.querySelectorAll('#hints .hint-pill')) { const r = el.getBoundingClientRect(); if (r.height) { hiTop = Math.min(hiTop, r.top); add(el); } }
    g.bandL[0] = tl + 34; g.bandL[1] = Math.max(g.bandL[0] + 20, blTop - 34);
    g.bandR[0] = tr + 34; g.bandR[1] = Math.max(g.bandR[0] + 20, hiTop - 40);
  }

  /** Called every frame from main.js with the guide state (game/guide.js). Moves tags via transform only. */
  updateGuide(st, game, dt) {
    const g = this._guideEls();
    if (!g) return;
    const { P, S, E } = g;
    g.rectT += dt;
    if (g.rectT > 1 || g.W !== window.innerWidth || g.H !== window.innerHeight) { g.rectT = 0; this._guideRects(g); }
    const skate = st?.mode === 'skate' && game.mode === 'skate';
    // rule 7 chip (bag panel)
    const chip = skate ? st.chip : '';
    if (g.chip && chip !== g.chipText) { g.chipText = chip; g.chip.textContent = chip; g.chip.classList.toggle('hidden', !chip); }
    // Overhead bottleneck badges
    const build = st?.mode === 'build' && game.mode !== 'skate';
    const n = build ? st.bneckN : 0;
    while (g.pool.length < n) {
      const b = document.createElement('div'); b.className = 'gb-badge'; b.innerHTML = '<span></span>';
      g.bneck?.appendChild(b); g.pool.push({ el: b, span: b.firstChild, text: '', tone: '', on: true });
    }
    for (let i = 0; i < g.pool.length; i++) {
      const b = g.pool[i], src = i < n ? st.bneck[i] : null;
      const sp = src && guideProject(game.camera, src.x, src.y, src.z, g);
      const on = !!sp && sp.on && !underRects(g.rects, sp.x, sp.y);
      if (on !== b.on) { b.on = on; b.el.style.display = on ? '' : 'none'; }
      if (!on) continue;
      if (b.text !== src.text) { b.text = src.text; b.span.textContent = src.text; }
      if (b.tone !== src.tone) { b.el.classList.remove(b.tone || 'x'); b.tone = src.tone; if (src.tone) b.el.classList.add(src.tone); }
      b.el.style.transform = `translate3d(${sp.x.toFixed(1)}px,${sp.y.toFixed(1)}px,0)`;
    }
    if (!skate || !st.primary.active) {
      this._guideShow(P, false); this._guideShow(S, false); E.root.classList.remove('show'); g.offT = 0;
      if (!skate) this._guideShow(E, false);
      return;
    }
    const sk = game.skater;
    const busy = sk.mode === 'air' || sk.mode === 'grind' || (sk.combo?.active && sk.combo.mult > 1);
    // primary
    const p = st.primary;
    this._guideFill(P, p);
    const sp = guideProject(game.camera, p.x, p.y, p.z, g);
    const onScreen = sp.on;
    if (P.root.classList.contains('collapsed') !== busy) { P.root.classList.toggle('collapsed', busy); P.cw = 0; }
    // keep the card clear of the top-centre toast row, and the whole card (not just its anchor) off HUD panels
    const pY = Math.max(sp.y, 108);
    const pOn = onScreen && !cardUnderRects(g.rects, P, sp.x, pY, 22);
    this._guideShow(P, pOn);
    if (pOn) {
      P.root.style.transform = `translate3d(${sp.x.toFixed(1)}px,${pY.toFixed(1)}px,0)`;
      const d = Math.round(Math.hypot(p.x - sk.pos.x, p.z - sk.pos.z));
      if (d !== P.d && P.dist) { P.d = d; P.dist.textContent = `${d}m`; }
    }
    // edge pin: only after the target has been off-screen for 0.6 s
    g.offT = onScreen ? 0 : g.offT + dt;
    this._guideFill(E, p);
    if (!onScreen) {
      const band = sp.x > g.W / 2 ? g.bandR : g.bandL;
      const y = Math.max(band[0], Math.min(band[1], sp.y));
      E.root.style.transform = `translate3d(${sp.x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
      E.root.style.setProperty('--ang', `${sp.ang.toFixed(3)}rad`);
      E.root.classList.toggle('lft', sp.x < g.W / 2);
      const d = Math.round(Math.hypot(p.x - sk.pos.x, p.z - sk.pos.z));
      if (d !== E.d && E.act) { E.d = d; E.act.textContent = `${guideAction(p)} · ${d}m`; }
    }
    this._guideShow(E, !onScreen);
    E.root.classList.toggle('show', !onScreen && g.offT > 0.6);
    E.root.classList.toggle('dim', busy);
    // secondary: on-screen only, hidden mid-combo
    const s = st.secondary;
    let sOn = false;
    if (s.active && !busy) {
      this._guideFill(S, s);
      const ss = guideProject(game.camera, s.x, s.y, s.z, g);
      const sY = Math.max(ss.y, 92);
      sOn = ss.on && !cardUnderRects(g.rects, S, ss.x, sY, 12);
      if (sOn) S.root.style.transform = `translate3d(${ss.x.toFixed(1)}px,${sY.toFixed(1)}px,0)`;
    }
    this._guideShow(S, sOn);
  }

  // ---------------- GRIND FM broadcast overlay ----------------
  _bcEls() {
    if (this._bc) return this._bc;
    const root = $('broadcast');
    if (!root) return null;
    const eq = root.querySelector('#bc-eq');
    if (eq && !eq.children.length) eq.innerHTML = '<i></i>'.repeat(16);
    this._bc = { root, eq: eq ? [...eq.children] : [], sub: root.querySelector('#bc-sub'), tag: root.querySelector('#bc-tag'), key: root.querySelector('#bc-skip-key') };
    root.querySelector('#bc-skip')?.addEventListener('click', (e) => { e.stopPropagation(); window.game?.broadcast?.skip?.(); });
    return this._bc;
  }

  /** Show the overlay: letterbox + skip pill + GRIND FM radio card. */
  broadcastShow({ tag = '', device } = {}) {
    const bc = this._bcEls();
    if (!bc) return;
    clearTimeout(this._bcHideT);
    bc.tag.textContent = tag;
    bc.sub.innerHTML = '';
    bc.sub.classList.remove('on');
    this._bcDevice = null;
    this.broadcastDevice(device || this.device);
    bc.root.classList.remove('hidden', 'on');
    void bc.root.offsetWidth; // restart the slide-in
    bc.root.classList.add('on');
  }

  broadcastHide() {
    const bc = this._bcEls();
    if (!bc) return;
    bc.root.classList.remove('on');
    clearTimeout(this._bcHideT);
    this._bcHideT = setTimeout(() => bc.root.classList.add('hidden'), 380);
  }

  /** Skip pill key legend for the current device. */
  broadcastDevice(device) {
    const bc = this._bcEls();
    if (!bc || device === this._bcDevice) return;
    this._bcDevice = device;
    bc.key.textContent = device === 'gamepad' ? 'A / B' : 'SPACE / ESC';
  }

  /** Subtitle line; [a:word] amber, [c:word] cyan. */
  broadcastSub(text) {
    const bc = this._bcEls();
    if (!bc) return;
    const esc = (t) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const html = esc(text || '').replace(/\[(a|c):([^\]]+)\]/g, (_, k, w) => `<b class="hl-${k}">${w}</b>`);
    bc.sub.classList.remove('on');
    if (!html) { bc.sub.innerHTML = ''; return; }
    bc.sub.innerHTML = html;
    void bc.sub.offsetWidth;
    bc.sub.classList.add('on');
  }

  /** 16 EQ bars, values 0..1 (transform-only updates). */
  broadcastBars(bars) {
    const bc = this._bcEls();
    if (!bc) return;
    this.broadcastDevice(this.device || window.game?.input?.lastDevice);
    for (let i = 0; i < bc.eq.length; i++) bc.eq[i].style.transform = `scaleY(${(0.08 + 0.92 * Math.max(0, Math.min(1, bars[i] || 0))).toFixed(3)})`;
  }

  show() { this.el.hud.classList.remove('hidden'); }

  set(key, el, html) {
    if (!el) return;
    if (this.cache[key] === html) return;
    this.cache[key] = html;
    el.innerHTML = html;
  }

  buildTally() {
    const pips = '<i></i>'.repeat(TALLY_PIPS);
    // compact one-row bar under the trick meter: icon · pips · amount per flavor (name lives in the tooltip)
    this.el.tally.setAttribute('aria-label', 'Trick energy');
    this.el.tally.innerHTML = `<span id="t-stoke" class="pt-count"></span>` +
      Object.entries(FLAVORS)
        .map(([k, f]) => `<div class="t-row ${k} zero" id="t-${k}" title="${f.label} — from ${f.desc}">
          <span class="t-ico">${FLAVOR_ICON[k] || ''}</span><span class="t-pips">${pips}</span><span class="n">0</span></div>`)
        .join('');
    this.tallyEls = {};
    for (const k of Object.keys(FLAVORS)) {
      const chip = $(`t-${k}`);
      this.tallyEls[k] = { chip, n: chip.querySelector('.n'), pips: [...chip.querySelectorAll('.t-pips i')], v: 0 };
    }
    this.el.stoke = $('t-stoke');
  }

  /** Curved segmented TRICK METER gauge (special meter). */
  buildArc() {
    const track = this.el.specialTrack, fill = this.el.specialFillG;
    if (!track || !fill) return;
    const span = 34, gap = 0.9;
    const step = (span * 2) / ARC_SEGS;
    let t = '', f = '';
    for (let i = 0; i < ARC_SEGS; i++) {
      const a0 = -span + i * step + gap / 2, a1 = a0 + step - gap;
      const d = arcSeg(180, 300, 262, 290, a0, a1);
      t += `<path d="${d}"/>`;
      f += `<path d="${d}" style="--seg:${mixHex('#36E2FF', '#3AE8B0', i / (ARC_SEGS - 1))}"/>`;
    }
    track.innerHTML = t;
    fill.innerHTML = f;
    this._arcSegs = [...fill.querySelectorAll('path')];
  }

  // ---------- input device (KB/M ↔ controller) ----------
  get _uiDevice() { return this.device; }
  set _uiDevice(v) { this.setDevice(v); }

  setDevice(d) {
    d = d === 'gamepad' || d === 'touch' ? d : 'keyboard';
    if (d === this.device) return;
    this.device = d; DEV = d; this._seenInputDev = d;
    document.body.classList.toggle('dev-pad', d === 'gamepad');
    document.body.classList.toggle('dev-touch', d === 'touch');
    document.body.dataset.dev = d;
    const gi = window.game?.input;
    if (gi && gi.lastDevice !== d) gi.lastDevice = d; // mouse use must also release build.js's pad-cursor mode
    this.refreshGlyphs();
    if (this.el.hud) this.setMode(this._mode, d);
    if (this.shopOpen) this.renderShop();
    if (this.bookOpen) this.renderBook();
    this.cache.hints = null;
  }

  /** Follow Input.lastDevice, but only on change so a later mouse/key switch isn't overridden by a stale value. */
  syncDevice(d) {
    if (!d || d === this._seenInputDev) return;
    this._seenInputDev = d;
    this.setDevice(d);
  }

  refreshGlyphs(root = document) {
    root.querySelectorAll('kbd[data-kb]').forEach((el) => paintKbd(el, this.device));
  }

  _watchGlyphs() {
    const toKb = (e) => { if (!window.game?.input?.fromTouch?.(e)) this._uiDevice = 'keyboard'; };
    window.addEventListener('mousedown', toKb, true);
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') this._uiDevice = 'touch';
      else toKb(e);
    }, true);
    window.addEventListener('wheel', toKb, { capture: true, passive: true });
    window.addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) >= 2) toKb(e); }, { capture: true, passive: true });
    let queued = false;
    const annotate = () => {
      queued = false;
      const fresh = document.querySelectorAll('kbd:not([data-kb])');
      fresh.forEach((el) => {
        const kb = el.textContent.trim();
        if (!kb) return;
        el.dataset.kb = kb; el.dataset.pad = padOf(kb, this._mode === 'build');
        paintKbd(el, this.device);
      });
    };
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(annotate); } })
        .observe(document.body, { childList: true, subtree: true });
    }
  }

  // ---------- LOOP LOCKED banner ----------
  loopLocked(sub = '') {
    const el = this.el.loopLocked;
    if (!el) return;
    el.querySelector('.ll-sub').textContent = sub;
    el.classList.remove('hidden');
    retrigger(el, 'on');
    clearTimeout(this._llT);
    this._llT = setTimeout(() => el.classList.add('hidden'), 1900);
  }

  // ---------- Factory ----------
  _gmAllowed() {
    const g = window.game;
    if (!g?.started || g.paused || g._pendingRetake || g.broadcast?.active || g.modalOpen() || this.levelUpOpen) return false;
    if (this.shopOpen || this.bookOpen) return false;
    return !$('title') || $('title').classList.contains('hidden') || $('title').style.display === 'none';
  }

  _gmGhosts() { return window.game?.ghosts || []; }
  /** Ghost slots: recorded lines (clones ride free) vs the level-up cap. */
  _gmSlots(ghosts = this._gmGhosts()) {
    const used = window.game?.ghostSlotsUsed?.() ?? (ghosts || []).filter((g) => g.cloneOf == null).length;
    return { used, max: window.game?.maxGhosts ?? 3 };
  }
  _gmH() { return window.game?.ghostHandlers?.() || {}; }

  toggleFactory() {
    if (this._gmAllowed()) window.game.setMode(this._mode === 'factory' ? 'build' : 'factory');
  }

  factoryDirty() { this._gmKey = ''; }

  _gmCombo(g) {
    let v = this._gmComboCache?.get(g.events);
    if (v == null) {
      v = 0; let run = 0;
      for (const e of g.events || []) {
        if (e.type === 'gain') { run++; v = Math.max(v, run); } else if (e.type === 'comboEnd') run = 0;
      }
      (this._gmComboCache ??= new WeakMap()).set(g.events, v);
    }
    return v;
  }

  _gmStatus(g) {
    let dg;
    try { dg = g.diagnostic?.() || { status: 'ok', label: 'OK' }; } catch { dg = { status: 'ok', label: 'OK' }; }
    if (g.enabled === false) return { cls: 'off', text: 'PAUSED', why: dg.label };
    if (g.broken < 0 && g.waiting) return { cls: 'waiting', text: 'WAITING', why: 'Parked until the run starts' };
    if (g.broken < 0 && g.glitch > 0) return { cls: 'glitch', text: 'GLITCHED', why: 'Collided with another ghost' };
    const map = { ok: ['ok', 'OK'], idle: ['idle', 'IDLE'], jammed: ['jammed', 'JAMMED'], bails: ['jammed', 'BAILS'], broken: ['broken', 'BROKEN'] };
    const [cls, text] = map[dg.status] || ['ok', 'OK'];
    return { cls, text, why: dg.label };
  }

  factoryTick(ghosts) {
    const slots = this._gmSlots(ghosts);
    const label = `${slots.used}/${slots.max}`;
    if (this.el.gmCount && this.cache.gmN !== label) {
      this.cache.gmN = label;
      this.el.gmCount.textContent = label;
      this.el.gmBtn?.classList.toggle('full', slots.used >= slots.max);
      if (this.el.gmBtn) this.el.gmBtn.title = `Factory · ${label} Ghost slots used (complete Jobs → Level Up for +1 slot)`;
    }
    if (this._mode !== 'factory') return;
    for (const { ghost, head } of this._timelines) {
      head.style.left = `${100 * ghost.cycleT / ghost.totalCycle}%`;
    }
    const now = performance.now();
    if (now - this._gmT < 200) return;
    if (this._gmConfirm && now >= this._gmConfirm.until) this._gmConfirm = null;
    this._gmT = now;
    this._renderFactory(window.game);
    this._gmRender(false);
  }

  _gmRender(force) {
    const el = this.el.gmList;
    if (!el) return;
    const ghosts = this._gmGhosts();
    const n = ghosts.length;
    this.gmRow = Math.max(0, Math.min(this.gmRow, n - 1));
    const rec = !!window.game?.recorder?.active;
    const handlers = this._gmH();
    const rows = ghosts.map((g) => {
      const st = this._gmStatus(g), a = g.actor || {};
      return { g, st, clone: handlers.cloneInfo(g), dur: g.duration || 0, peak: g.peakMult ?? 1, combo: this._gmCombo(g), bag: a.bag?.length ?? 0, cap: a.bagCap ?? 6,
        hits: a.interactions || 0, shipped: a.shippedTotal || 0, ipm: g.itemsPerMin || 0, on: g.enabled !== false };
    });
    const hits = GhostMod.ghostConflicts(ghosts);
    const conflicts = hits.map(hit => `${hit.a}-${hit.b}`).join(',');
    const key = `${conflicts}|${this.device}|${rec}|${window.game?.maxGhosts}|${this.gmRow}|${this._gmConfirm?.id}|` + rows.map((r) =>
      `${r.g.id}:${r.clone.max}:${r.clone.count}:${r.g.offset}:${r.g.waitDelay}:${r.g.name}:${r.st.text}:${r.on}:${r.dur.toFixed(1)}:${r.peak}:${r.combo}:${r.bag}/${r.cap}:${r.hits}:${r.shipped}:${r.ipm.toFixed(1)}`).join('|');
    if (!force && key === this._gmKey) return;
    if (!force && el.querySelector('input:focus, :active')) return;
    const scroll = el.scrollTop;
    ghosts.forEach((g, i) => g.showPath(true, i === this.gmRow, true));
    this._gmKey = key;
    const active = rows.filter((r) => r.on && r.st.cls !== 'broken').length;
    const sl = this._gmSlots(ghosts);
    if (this.el.gmSub) this.el.gmSub.innerHTML = `<span class="gm-slots ${sl.used >= sl.max ? 'full' : ''}">SLOTS ${sl.used}/${sl.max}</span> · ${n} ghost${n === 1 ? '' : 's'} · ${active} working`;
    if (!n) {
      el.innerHTML = `<div class="gm-empty"><b>No ghosts yet.</b><span>Record a loop through your machines and it becomes a worker that runs forever. Skate away from the start ring, then ${this.device === 'gamepad' ? 'cross back through it' : 'skate back through it'} — the loop locks the instant you touch the ring.</span></div>`;
    } else {
      el.innerHTML = rows.map((r, i) => {
        const g = r.g, sel = this.gmRow === i;
        const confirm = this._gmConfirm?.id === g.id;
        const canClone = r.clone.count < r.clone.max;
        return `<div class="gm-row st-${r.st.cls}${r.on ? '' : ' is-off'}${sel ? ' sel' : ''}" data-i="${i}" data-id="${g.id}" style="--c:${cssCol(g.color)}">
          <span class="gm-sw"></span>
          <div class="gm-main">
            <div class="gm-name"><span class="gm-nm">${escHtml(g.name)}</span><span class="gm-st st-${r.st.cls}" title="${attrEsc(r.st.why || '')}">${r.st.text}</span>${g.cloneOf != null ? '<span class="gm-tag">CLONE</span>' : ''}${!sel && hits.some(hit => hit.a === g.id || hit.b === g.id) ? '<b class="offset-risk">RISK</b>' : ''}</div>
            <div class="gm-summary">
              <b>${r.ipm.toFixed(1)} items/min</b>
              <span>Offset <output>${Math.round(g.offset * 100)}%</output></span>
              <span>Wait <output>${g.waitDelay.toFixed(1)}s</output></span>
              <span>Loop ${r.dur.toFixed(1)}s</span>
              <span>Cycle <output>${g.totalCycle.toFixed(1)}s</output></span>
            </div>
            ${sel ? `<div class="gm-stats">
              <span><i>CARGO</i>${r.bag}/${r.cap}</span><span><i>HITS</i>${r.hits}</span><span><i>SHIPPED</i>${r.shipped}</span>
              <span><i>PEAK</i>×${r.peak}</span><span><i>COMBO</i>${r.combo}</span>
            </div>` : ''}
          </div>
          ${sel ? `<div class="gm-acts">
            <button type="button" data-act="focus">FOCUS</button>
            <button type="button" data-act="cycle">CYCLE</button>
            <button type="button" data-act="toggle">${r.on ? 'PAUSE' : 'RESUME'}</button>
            ${r.clone.max ? `<button type="button" data-act="clone" ${canClone ? '' : 'disabled'}>${canClone ? 'CLONE · 60' : 'MAX'}</button>` : ''}
            <button type="button" data-act="retake">RETAKE</button>
            <button type="button" data-act="del" class="danger${confirm ? ' armed' : ''}">${confirm ? 'CONFIRM?' : 'DELETE'}</button>
          </div>
          ${timingPanel(g.name)}` : ''}
        </div>`;
      }).join('');
    }
    const panel = el.querySelector('.gm-clock');
    this._timelines = panel ? [{
      ghost: ghosts[this.gmRow], panel, track: panel.querySelector('.gm-offset'),
      delay: panel.querySelector('.gm-delay'), head: panel.querySelector('.offset-head'),
    }] : [];
    this._syncOffsets(hits);
    const nb = $('gm-new');
    if (nb) nb.disabled = rec;
    if (force) el.querySelector('.gm-row.sel')?.scrollIntoView({ block: 'nearest' });
    else el.scrollTop = scroll;
    this._gmFocus(force);
  }

  _syncOffsets(hits) {
    for (const { ghost: g, panel, track, delay, head } of this._timelines) {
      const percent = 100 * g.offset;
      const [offset, wait, cycle] = panel.closest('.gm-row').querySelectorAll('.gm-summary output');
      offset.textContent = `${Math.round(percent)}%`;
      wait.textContent = `${g.waitDelay.toFixed(1)}s`;
      cycle.textContent = `${g.totalCycle.toFixed(1)}s`;
      const seconds = (g.offset * g.totalCycle).toFixed(g.totalCycle < 10 ? 2 : 1);
      const readout = `+${g.waitDelay.toFixed(1)}s wait · ${g.totalCycle.toFixed(1)}s cycle`;
      delay.querySelector('output').textContent = `+${g.waitDelay.toFixed(1)}s`;
      panel.querySelector('.gm-cycle output').textContent = `${g.totalCycle.toFixed(1)}s`;
      const range = delay.querySelector('input');
      range.value = g.waitDelay;
      range.setAttribute('aria-valuetext', readout);
      const fill = `${100 * g.waitDelay / GhostMod.MAX_WAIT_DELAY}%`;
      delay.querySelector('.delay-fill').style.width = fill;
      delay.querySelector('.offset-start').style.left = fill;
      const extra = this._syncDelay(g);
      const sync = panel.querySelector('[data-act=sync]');
      sync.hidden = extra <= 0;
      sync.title = `Match the longest other cycle · ${(g.duration + extra).toFixed(1)}s`;
      track.querySelector('.wait-segment').style.width = `${100 * g.waitDelay / g.totalCycle}%`;
      const value = `+${seconds}s · ${Math.round(percent)}%`;
      track.querySelector('output').textContent = value;
      const slider = track.querySelector('input');
      slider.value = Math.round(percent);
      slider.setAttribute('aria-valuetext', value);
      track.querySelector('.offset-start').style.left = `${percent}%`;
      head.style.left = `${100 * g.cycleT / g.totalCycle}%`;
      const risks = new Set();
      for (const hit of hits) {
        if (hit.a === g.id) risks.add(hit.b);
        if (hit.b === g.id) risks.add(hit.a);
      }
      panel.querySelector('.offset-risk').hidden = !risks.size;
      track.querySelector('.offset-peers').innerHTML = this._gmGhosts().map(other => {
        if (other === g || !other.enabled || other.broken >= 0) return '';
        const pos = 100 * other.offset;
        return `<i class="offset-peer${risks.has(other.id) ? ' risk' : ''}" style="left:${pos}%;--peer:${cssCol(other.color)}" title="${attrEsc(other.name)} · ${Math.round(pos)}%"></i>`;
      }).join('');
    }
  }

  _syncDelay(g) {
    const longest = this._gmGhosts().reduce((max, other) => other === g ? max : Math.max(max, other.totalCycle), 0);
    return Math.max(0, Math.round((longest - g.duration) * 10) / 10);
  }

  _setTiming(g, kind, value) {
    if (!g) return;
    if (kind === 'delay') g.waitDelay = value;
    else g.offset = value / 100;
    window.game.onGhostsChanged();
    this._syncOffsets(GhostMod.ghostConflicts(this._gmGhosts()));
  }

  _nudgeTiming(dir, fine) {
    const g = this._gmGhosts()[this.gmRow];
    if (!g) return;
    if (this._gmAction.startsWith('delay')) this._setTiming(g, 'delay', g.waitDelay + dir * (fine ? 0.1 : 0.5));
    else this._setTiming(g, 'offset', Math.round(100 * g.offset) + dir * (fine ? 1 : 5));
  }

  _inCycle() {
    return /^(offset|delay|sync)/.test(this._gmAction);
  }

  _cycleBack() {
    this._gmAdjust = false;
    this._gmAction = 'cycle';
    this._gmFocus();
  }

  // Mirror the panel: Sync above two rows of minus / slider / plus.
  _cycleMove(dx, dy) {
    const [field, side] = this._gmAction.split('-');
    const rows = ['offset', 'delay'];
    if (this.el.gmList.querySelector('[data-act=sync]:not([hidden])')) rows.unshift('sync');
    const next = rows[(rows.indexOf(field) + dy + rows.length) % rows.length];
    if (next === 'sync') {
      this._gmAdjust = false;
      this._gmAction = 'sync';
    } else {
      const columns = ['minus', '', 'plus'];
      const column = columns[(columns.indexOf(side || '') + dx + columns.length) % columns.length];
      this._gmAction = column ? `${next}-${column}` : next;
    }
    this._gmFocus();
  }

  _gmFocus(scroll = true) {
    const list = this.el.gmList;
    list.querySelector('.pad-focus')?.classList.remove('pad-focus');
    list.querySelector('.adjusting')?.classList.remove('adjusting');
    const row = list.querySelector('.gm-row.sel');
    if (!row) return;
    const control = row.querySelector(`[data-act="${this._gmAction}"]:not(:disabled, [hidden])`)
      || row.querySelector(this._inCycle() ? '.gm-offset' : '[data-act=focus]');
    if (!control) return;
    this._gmAction = control.dataset.act;
    control.classList.add('pad-focus');
    control.classList.toggle('adjusting', this._gmAdjust);
    const clock = list.querySelector('.gm-clock');
    const timing = control.matches('.gm-timing');
    const rows = this._gmAction === 'offset' && clock.querySelector('[data-act=sync]:not([hidden])')
      ? '↑ Sync · ↓ Wait' : '↑↓ row';
    const pad = this.device === 'gamepad';
    const step = this._gmAction === 'delay' ? '0.5s' : '5%';
    const hint = clock.querySelector('.timing-hint');
    const accept = pad ? 'A' : 'Enter';
    const back = pad ? 'B' : 'Backspace';
    const fine = pad ? 'LB/RB' : 'Shift + ←→';
    if (this._gmAdjust) hint.textContent = `←→ ±${step} · ${fine} fine · ${accept} done · ${back} back`;
    else if (timing) hint.textContent = `${rows} · ←→ −/+ · ${accept} adjust · ${back} back`;
    else if (control.closest('.gm-stepper')) hint.textContent = `↑↓ row · ${accept} step · ${fine} fine · ${back} back`;
    else if (this._gmAction === 'sync') hint.textContent = `${accept} match longest cycle · ↓ Offset · ${back} back`;
    else hint.textContent = 'Select CYCLE to adjust offset and wait';
    if (scroll) (control.closest('.gm-clock') || control).scrollIntoView({ block: 'nearest' });
  }

  _gmHorizontal(dir, fine = false) {
    if (this._gmAdjust || (fine && /^(offset|delay)/.test(this._gmAction))) {
      this._nudgeTiming(dir, fine);
      return;
    }
    if (this._inCycle()) return this._cycleMove(dir, 0);
    const controls = [...this.el.gmList.querySelectorAll('.gm-acts button:enabled')];
    if (!controls.length) return;
    const i = controls.findIndex(el => el.dataset.act === this._gmAction);
    this._gmAction = controls[(i + dir + controls.length) % controls.length].dataset.act;
    if (this._gmConfirm) { this._gmConfirm = null; this._gmRender(true); }
    else this._gmFocus();
  }

  _bindFactory() {
    const root = this.el.gm;
    this.el.factoryList.addEventListener('click', (event) => {
      const row = event.target.closest('.factory-row');
      if (!row) return;
      const { world, build } = window.game;
      const machine = world.pieces.get(Number(row.dataset.pid));
      if (!machine) return;
      build.follow = null;
      build.target.set(machine.cx, 0, machine.cz);
    });
    this.el.gmBtn.addEventListener('click', () => this.toggleFactory());
    this.el.hud.addEventListener('click', (e) => {
      const mode = e.target.closest('[data-view]')?.dataset.view;
      if (mode && this._gmAllowed()) window.game.setMode(mode);
    });
    root.addEventListener('input', (e) => {
      if (!e.target.matches('input[type=range]')) return;
      const row = e.target.closest('.gm-row');
      this._setTiming(this._gmGhosts()[Number(row.dataset.i)], e.target.closest('.gm-timing').dataset.act, Number(e.target.value));
    });
    root.addEventListener('pointerdown', (e) => {
      if (!e.target.matches('input[type=range]')) return;
      const row = e.target.closest('.gm-row');
      this.gmRow = Number(row.dataset.i);
      this._gmAdjust = false;
      this._gmAction = e.target.closest('.gm-timing').dataset.act;
      this._gmConfirm = null;
      root.querySelector('.gm-row.sel')?.classList.remove('sel');
      row.classList.add('sel');
      this._gmGhosts().forEach((g, i) => g.showPath(true, i === this.gmRow, true));
      this._gmH().focus(Number(row.dataset.id));
      this._gmFocus(false);
    });
    root.addEventListener('pointerup', e => {
      if (e.target.matches('input[type=range]')) e.target.blur();
    });
    for (const type of ['mousedown', 'pointerdown', 'wheel', 'contextmenu', 'dblclick']) root.addEventListener(type, (e) => e.stopPropagation());
    root.addEventListener('click', (e) => {
      if (e.target.closest('input, .offset-track')) return;
      if (e.target.closest('#gm-new')) { this._gmAct('new'); return; }
      const row = e.target.closest('.gm-row');
      if (!row) return;
      const action = e.target.closest('[data-act]')?.dataset.act || 'focus';
      if (this.gmRow !== Number(row.dataset.i)) {
        this.gmRow = Number(row.dataset.i);
        this._gmAdjust = false;
        this._gmConfirm = null;
        window.game.build.follow = null;
        this._gmRender(true);
      }
      if (action !== this._gmAction) this._gmAdjust = false;
      this._gmAction = action;
      this._gmAct(this._gmAction);
    });
  }

  _gmAct(act) {
    const ghosts = this._gmGhosts(), h = this._gmH();
    if (act === 'new') { h.record?.(); return; }
    const g = ghosts[this.gmRow];
    if (!g) return;
    const id = g.id;
    if (act !== 'del') this._gmConfirm = null;
    if (act === 'cycle') {
      this._gmAction = 'offset';
      this._gmAdjust = false;
      this._gmFocus();
      return;
    }
    if (act === 'offset' || act === 'delay') {
      this._gmAdjust = !this._gmAdjust;
      this._gmFocus();
      return;
    }
    this._gmAdjust = false;
    if (act.endsWith('-minus') || act.endsWith('-plus')) {
      this._nudgeTiming(act.endsWith('-minus') ? -1 : 1, false);
      this._gmFocus();
      return;
    }
    if (act === 'sync') {
      const delay = this._syncDelay(g);
      this._setTiming(g, 'delay', delay);
      if (delay > GhostMod.MAX_WAIT_DELAY) this.toast('Wait capped at 15s — longest cycle is out of reach', 'warn');
    }
    else if (act === 'toggle') h.toggle(id);
    else if (act === 'retake') { h.retake?.(id); return; }
    else if (act === 'focus') h.focus(id);
    else if (act === 'clone') h.clone(id);
    else if (act === 'del') {
      if (this._gmConfirm?.id === id && performance.now() < this._gmConfirm.until) {
        this._gmAction = 'focus';
        this._gmConfirm = null; h.del(id);
        this.gmRow = Math.min(this.gmRow, Math.max(0, ghosts.length - 1));
        window.game.build.follow = null;
        if (ghosts.length) h.focus(ghosts[this.gmRow].id);
        this.toast(`${g.name} deleted`, 'warn');
      } else {
        this._gmAction = 'del';
        this._gmConfirm = { id, until: performance.now() + 2600 };
      }
    }
    this._gmRender(true);
  }

  _gmMove(dr) {
    if (this._inCycle()) return this._cycleMove(0, dr);
    const n = this._gmGhosts().length;
    if (!n) return;
    this.gmRow = (this.gmRow + dr + n) % n;
    if (this._gmAction !== 'cycle') this._gmAction = 'focus';
    this._gmAct('focus');
  }

  _gmKeys(e) {
    if (e.code === 'Backspace' && this._inCycle()) {
      e.preventDefault();
      this._cycleBack();
      return true;
    }
    const act = { Enter: this._gmAction, NumpadEnter: this._gmAction, Space: 'toggle', Delete: 'del', KeyN: 'new', KeyT: 'retake', KeyY: 'clone' }[e.code];
    const dy = e.code === 'ArrowUp' ? -1 : e.code === 'ArrowDown' ? 1 : 0;
    const dx = e.code === 'ArrowLeft' ? -1 : e.code === 'ArrowRight' ? 1 : 0;
    if (!act && !dy && !dx) return false;
    e.preventDefault();
    e.stopPropagation();
    if (dy) this._gmMove(dy);
    else if (dx) this._gmHorizontal(dx, e.shiftKey);
    else if (!e.repeat) this._gmAct(act);
    return true;
  }

  factoryInput(input) {
    if (input.pressed('factory')) return;
    const edge = (i) => input.padButtons[i] && !input.prevPadButtons[i];
    if (edge(12)) this._gmMove(-1);
    else if (edge(13)) this._gmMove(1);
    else if (edge(14) || edge(15)) this._gmHorizontal(edge(14) ? -1 : 1);
    else if ((edge(4) || edge(5)) && /^(offset|delay)/.test(this._gmAction)) this._nudgeTiming(edge(4) ? -1 : 1, true);
    else if (edge(0)) this._gmAct(this._gmAction);
    else if (edge(1) && this._inCycle()) this._cycleBack();
    else if (edge(2)) this._gmAct('toggle');
    else if (edge(1)) this._gmAct('del');
    else if (edge(3)) {
      const g = this._gmGhosts()[this.gmRow];
      if (!g) return;
      const { max, count } = this._gmH().cloneInfo(g);
      this._gmAct(count < max ? 'clone' : 'retake');
    }
  }

  /** Keep the side columns clear of the bottom panels (#hud-bl bag+analytics stack / hints / build hotbar) at any viewport. */
  _watchLayout() {
    const root = document.documentElement;
    const sync = () => {
      const h = (id) => { const e = $(id); return e && e.offsetParent !== null ? Math.ceil(e.getBoundingClientRect().height) : 0; };
      root.style.setProperty('--bl-h', `${h('hud-bl')}px`);
      root.style.setProperty('--hints-h', `${h('hints')}px`);
      root.style.setProperty('--build-h', `${h('hotbar')}px`);
    };
    this._syncLayout = sync;
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      ['hud-bl', 'bag-wrap', 'analytics', 'hints', 'hotbar'].forEach((id) => { const e = $(id); if (e) ro.observe(e); });
    }
    window.addEventListener('resize', sync);
    sync();
  }

  setMode(mode, device) {
    const changed = mode !== this._mode;
    this._mode = mode;
    for (const view of ['skate', 'build', 'factory']) this.el.hud.classList.toggle(`mode-${view}`, view === mode);
    for (const b of this.el.mode.querySelectorAll('button')) {
      const view = b.dataset.view;
      const active = view === mode;
      b.setAttribute('aria-pressed', String(active));
      const shortcut = view === 'skate' || (view === 'build' && mode === 'skate')
        ? kbd('TAB', 'Back') : kbd('M', 'RS');
      this.set('view-' + view, b, view.toUpperCase() + (active ? '' : shortcut));
    }
    if (changed) {
      if (this.el.hud.contains(document.activeElement)) document.activeElement.blur();
      this._gmAction = 'focus';
      this._gmAdjust = false;
      this._timelines = [];
      this.el.gmList.querySelector('.pad-focus')?.classList.remove('pad-focus', 'adjusting');
      this._gmConfirm = null;
      if (this._gEl) this._gEl.rectT = Infinity;
      if (mode === 'factory') {
        this._gmRender(true);
        this._renderFactory(window.game);
      }
    }
    this.el.buildUI.classList.toggle('hidden', mode !== 'build');
    this.el.combo.style.display = mode !== 'skate' ? 'none' : '';
    this.el.tally.style.display = mode !== 'skate' ? 'none' : '';
    this.el.speed.style.display = mode !== 'skate' ? 'none' : '';
    if (this.el.special) this.el.special.classList.toggle('hidden', mode !== 'skate');
    if (mode !== 'build') this.tooltip(null);
    requestAnimationFrame(() => this._syncLayout?.());
  }

  hints(mode, device, ctx = {}) {
    const pad = this.device === 'gamepad';
    const sk = this._skater;
    let ctxLine = '';
    if (mode === 'skate' && sk) {
      if (sk.wall) ctxLine = pad ? ppill('A', 'Wallie · steer off to drop', 'ctx') : pill('SPACE', 'Wallie · steer away to exit', 'ctx');
      else if (sk.plant) ctxLine = ppill('★', 'Wallplant!', 'ctx');
      else if (sk.revert) ctxLine = pad ? ppill('LS', 'Revert · ↑↓ / ↓↑ for manual', 'ctx') : pill('W/S', 'Revert · ↑↓ / ↓↑ for manual', 'ctx');
      else if (sk.mode === 'air') ctxLine = pad ? ppill(['Y', 'A'], 'Wallride · Wallplant', 'ctx') : pill(['L', 'SPACE'], 'Wallride · Wallplant', 'ctx');
      else if (sk.lip) ctxLine = pad ? ppill(['LS', 'A'], 'Balance · Drop in', 'ctx') : pill(['W/S', 'SPACE'], 'Balance · Drop in', 'ctx');
      else if (sk.mode === 'grind') ctxLine = pad ? ppill(['LS', 'A'], 'Balance · Ollie off', 'ctx') : pill(['A/D', 'SPACE'], 'Balance · Ollie off', 'ctx');
      else if (sk.manual) ctxLine = pad ? ppill(['LS', 'A'], 'Balance · Ollie out', 'ctx') : pill(['W/S', 'SPACE'], 'Balance · Ollie out', 'ctx');
      else if (sk.walking) ctxLine = pad ? ppill(['LB', 'RB'], 'Hop on board · A Hop', 'ctx') : pill('V', 'Hop on board · SPACE Hop', 'ctx');
      else if (sk.special?.ready) ctxLine = pad ? ppill('2×', 'Special · then X / B / Y', 'ctx gold') : pill('2×', 'Special · then J / K / L', 'ctx gold');
    }
    const rush = `Freight Rush${ctx.rushTokens ? ` ×${ctx.rushTokens}` : ''}`;
    let h;
    if (mode === 'skate') {
      if (pad) {
        h = ctxLine + (ctx.recording
          ? ppill(['LS', 'RS'], 'Close Loop', 'rec') + recLbHint(ctx.recCancelHold)
          : ppill('Back', 'Build') + ppill(['LS', 'RS'], 'Record Ghost') + ppill('RS', 'Factory') + ppill('Start', 'Menu')) +
          ppill('LS', rush) + ppill(['X', 'B', 'Y'], 'Flip · Grab · Grind') + ppill('A', 'Ollie');
      } else {
        h = ctxLine + (ctx.recording
          ? pill('R', 'Close Loop', 'rec') + pill('Z', 'Rewind') + pill('T', 'Retry') + pill('C', 'Cancel Take')
          : pill('TAB', 'Build') + pill('M', 'Factory') + pill('B', 'Recipes') + pill('G', 'Skate Shop') + pill('R', 'Record Ghost')) +
          pill('F', rush) + pill(['J', 'K', 'L'], 'Flip · Grab · Grind') + pill('SPACE', 'Ollie');
      }
    } else if (mode === 'factory') {
      if (this._gmAdjust) {
        const delay = this._gmAction === 'delay';
        const step = delay ? 'Wait ±0.5s' : 'Offset ±5%';
        const fine = delay ? '±0.1s' : '±1%';
        h = pad
          ? ppill('D-pad', '↑↓ field · ←→ ' + step) + ppill(['LB', 'RB'], fine) + ppill('A', 'Done') + ppill('B', 'Back to crew')
          : pill('↑↓ field · ←→', step) + pill('Shift + ←→', fine) + pill('Enter', 'Done') + pill('Backspace', 'Back to crew');
      }
      else if (this._inCycle()) h = pad
        ? ppill('D-pad', 'Cycle controls') + ppill('A', 'Activate') + ppill(['LB', 'RB'], 'Fine') + ppill('B', 'Back to crew')
        : pill('↑↓ ←→', 'Cycle controls') + pill('Enter', 'Activate') + pill('Backspace', 'Back to crew');
      else h = pad
        ? ppill('D-pad', 'Select Ghost & Action') + ppill('A', 'Activate') + ppill('LS', 'Pan · right stick zoom') + ppill('X', 'Pause / resume') + ppill('Y', 'Clone or retake') + ppill('B', 'Delete twice') + ppill('RS', 'Build') + ppill('Back', 'Skate')
        : pill('↑↓ ←→', 'Ghost & Action') + pill('WASD', 'Pan · wheel zoom') + pill('Enter', 'Activate') + pill('Space', 'Pause / resume') + pill('Y / T', 'Clone / retake') + pill('Del', 'Delete twice') + pill('M', 'Build') + pill('Tab', 'Skate');
    } else {
      const snap = `${(ctx.snapMode || 'smart').toUpperCase()} · ${ctx.snapDeg ?? 0}°`;
      h = pad
        ? ppill('D-pad', 'Cursor') + ppill('X', snap) + ppill('RS', 'Factory') + ppill('Back', 'Skate')
        : pill('V', snap) + pill('M', 'Factory') + pill('Tab', 'Skate');
    }
    this.set('hints', this.el.hints, h);
  }

  update(state) {
    const { skater, stats, actor, recorder, mode } = state;
    const g = window.game;
    if (g && !g.tutorial) attachTutorial(g, g.tutorial);
    if (g?.shop && this.shop !== g.shop) this.bindShop(g.shop, g.bounties);
    this._skater = skater;
    const dt = state.dt || 0.016;
    if (this.el.score) { // score banner was removed from the HUD; keep the roll alive if a #score element ever returns
      const score = skater.score || 0;
      if (this._scoreTarget != null && score > this._scoreTarget) retrigger(this.el.score, 'roll-bump');
      this._scoreTarget = score;
      rollToward(this._scoreRoll, score, dt);
      this.set('score', this.el.score, Math.round(this._scoreRoll.shown).toLocaleString());
    }
    const cred = stats.cred || 0;
    if (this.el.cred) {
      rollToward(this._credRoll, cred, dt);
      this.set('cred', this.el.cred, Math.round(this._credRoll.shown).toLocaleString());
      this.set('menuCred', $('menu-shop-cred'), `${Math.round(cred).toLocaleString()} CRED`);
      if (this._cred == null) this._cred = cred;
      else if (cred > this._cred) { this.stampCred(cred - this._cred); retrigger(this.el.cred, 'roll-bump'); }
      this._cred = cred;
    }
    this.renderAnalytics(stats, dt);
    if (g?.upgrades) this.renderXp(g.upgrades);

    const c = skater.combo;
    if (mode === 'skate') {
      if (c.active) {
        this.comboHold = 0;
        this._comboMult = c.mult;
        this.el.combo.classList.remove('banked', 'failed');
        const names = c.names.filter((n) => n !== 'Ollie' || c.names.length === 1);
        this.renderTrickChips(names);
        const held = skater.mode === 'grind' || !!skater.manual || !!skater.grab || !!skater.wall || !!skater.lip;
        this._setHeldChip(held ? this.el.comboNames?.querySelector('.trick-seg:last-child .trick-chip') : null);
        if (c.points > this._comboPts) retrigger(this.el.comboScore, 'score-pop');
        this._comboPts = c.points;
        this.set('cs', this.el.comboScore, `${c.points.toLocaleString()} <span class="x">×${Math.max(1, c.mult)}</span>`);
      } else {
        this._setHeldChip(null);
        this._comboPts = 0;
        if (this.comboHold !== undefined) {
          this.comboHold += state.dt;
          if (this.comboHold > 1.6) { this.clearTrickChips(); this.set('cs', this.el.comboScore, ''); this.comboHold = undefined; }
        }
      }
    }
    const comboMult = mode === 'skate' && c?.active ? Math.max(1, c.mult) : 0;
    if (this.el.scoreCombo) {
      this.el.scoreCombo.classList.toggle('hidden', comboMult < 2);
      this.set('scombo', this.el.scoreCombo, `×${comboMult} <small>COMBO</small>`);
    }
    const sf = stokeFactor(actor.mult);
    this.set('stoke', this.el.stoke, sf > 1 ? `STOKE ×${sf.toFixed(2).replace(/0$/, '')}` : '');
    this.el.stoke?.classList.toggle('hot', sf > 1);
    for (const [k, t] of Object.entries(this.tallyEls)) {
      const v = actor.tally[k];
      if (v !== t.v) {
        if (v > t.v) retrigger(t.chip, 'bump');
        t.v = v;
        const shownV = Math.round(v * 10) / 10;
        t.n.textContent = `${shownV}`;
        const lit = Math.min(TALLY_PIPS, Math.ceil(v - 1e-6));
        t.pips.forEach((p, i) => p.classList.toggle('on', i < lit));
        t.chip.classList.toggle('zero', v === 0);
        t.chip.classList.toggle('over', v > TALLY_PIPS);
      }
    }
    const cap = actor.bagCap ?? BAG_CAP;
    const bagKey = `${cap}|${actor.bag.join(',')}`;
    if (this.cache.bag !== bagKey) {
      this.cache.bag = bagKey;
      const counts = new Map();
      for (const it of actor.bag) if (it) counts.set(it, (counts.get(it) || 0) + 1);
      const used = actor.bag.filter(Boolean).length;
      let h = `<div class="bag-cap">${Array.from({ length: cap }, (_, i) => {
        const it = actor.bag.filter(Boolean)[i];
        return `<i${it ? ` class="on" style="--c:${ITEMS[it]?.css || '#888'}"` : ''}></i>`;
      }).join('')}</div>`;
      if (!counts.size) h += '<div class="bag-empty">Empty — grind ore seams, vert copper, manual carbon, flip resin &amp; hunt scrap piles to load up</div>';
      for (const [it, n] of counts) {
        const meta = ITEMS[it] || {};
        h += `<div class="bag-row"><span class="ibadge" style="--c:${meta.css || '#888'}">${ITEM_CODE[it] || it.slice(0, 2).toUpperCase()}</span><span class="bag-nm">${escHtml(meta.label || it)}</span><span class="bag-n">×${n}</span></div>`;
      }
      this.el.bag.innerHTML = h;
      this.set('bagc', this.el.bagCount, `${used} / ${cap}`);
      this.el.bagWrap?.classList.toggle('full', used >= cap);
      this._bagQuietT = 0;
      if (this.el.bagWrap) { this.el.bagWrap.classList.remove('bag-quiet'); retrigger(this.el.bagWrap, 'bag-flash'); }
    }
    this._bagQuietT += dt;
    this.el.bagWrap?.classList.toggle('bag-quiet', mode === 'skate' && this._bagQuietT > 2.5);
    if (this.el.hints) {
      const moving = (skater.speed || 0) > 4 || !!c?.active;
      const hasCtx = (this.cache.hints || '').includes('hint-pill ctx');
      this.el.hints.classList.toggle('tuck', mode === 'skate' && moving && !hasCtx);
    }
    const ch = document.getElementById('charge');
    const cf = skater.charging ? skater.charge / PHYS.chargeTime : 0;
    ch.classList.toggle('on', skater.charging && mode === 'skate');
    ch.classList.toggle('full', cf >= 0.999);
    document.getElementById('charge-fill').style.width = `${Math.min(100, cf * 100)}%`;
    const bal = document.getElementById('balance');
    const bOn = mode === 'skate' && skater.balance.active && !skater.assist && (skater.mode === 'grind' || skater.manual);
    bal.classList.toggle('on', bOn);
    if (bOn) {
      const v = Math.max(-1, Math.min(1, skater.balance.value));
      const grind = skater.mode === 'grind' && !skater.lip;
      bal.classList.toggle('grind', grind);
      bal.classList.toggle('manual', !grind);
      bal.classList.toggle('danger', Math.abs(v) > 0.72);
      const needle = document.getElementById('balance-needle');
      const pct = `${(grind ? 50 + v * 50 : 50 - v * 50).toFixed(1)}%`;
      needle.style.left = grind ? pct : '';
      needle.style.top = grind ? '' : pct;
    }
    this.set('speed', this.el.speed, `${Math.round(skater.speed * 3.6)} KM/H`);
    const stEl = document.getElementById('stance-badge');
    if (stEl) {
      const stLabel = mode === 'skate' ? (skater.stanceLabel?.() ?? (skater.nollie ? (skater.fakie ? 'FAKIE' : 'NOLLIE') : skater.fakie ? 'SWITCH' : '')) : '';
      stEl.classList.toggle('hidden', !stLabel);
      stEl.dataset.stance = stLabel.toLowerCase();
      this.set('stance', stEl, stLabel);
    }

    const spec = skater.special;
    if (this.el.special) {
      const on = mode === 'skate' && spec && typeof spec.value === 'number';
      const armed = on && skater.hasSpecialInput?.();
      this.el.special.classList.toggle('hidden', mode !== 'skate');
      this.el.special.classList.toggle('idle', !on);
      this.el.special.classList.toggle('ready', !!(on && spec?.ready));
      this.el.special.classList.toggle('armed', !!armed);
      const lit = on ? Math.round(Math.min(1, Math.max(0, spec.value)) * ARC_SEGS) : 0;
      if (lit !== this._arcLit && this._arcSegs) {
        this._arcLit = lit;
        this._arcSegs.forEach((p, i) => p.classList.toggle('on', i < lit));
      }
      const label = this.el.specialLabel;
      if (label) this.set('splabel', label, armed ? 'GO!' : on && spec?.ready ? 'SPECIAL READY · DOUBLE TAP' : 'TRICK METER');
    }

    if (skater.lip && !this._lipNoted) {
      this._lipNoted = true;
      stats.lipStall?.(skater.lip.piece?.type);
    }
    if (!skater.lip) this._lipNoted = false;

    if (this.bounties && stats) {
      const paid = this.bounties.update(stats, g?.progression || this.progression);
      for (const b of paid) this.toast(`BOUNTY ✓ ${b.title}  +${b.pay} CRED`);
      this.renderBounties(stats);
    }

    if (recorder.active) {
      this.el.rec.classList.remove('hidden');
      const d = recorder.distToStart(skater.pos);
      const can = recorder.canClose(skater.pos);
      this.el.rec.classList.toggle('close', can);
      const t = recorder.t;
      const maxT = recorder.maxDuration || 30;
      const fmtRec = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
      const time = `${fmtRec(t)} / ${fmtRec(maxT)}`;
      const pad = this.device === 'gamepad';
      const hold = Math.max(0, Math.min(1, state.recCancelHold || 0));
      const keys = pad
        ? `<small>${kbd('Z', 'LB')} tap rewind (${recorder.rewindsLeft ?? 0}) · ${kbd('', 'LB')} hold cancel · ${kbd('R', 'Start')} close</small>`
        : `<small>${kbd('Z', 'LB')} rewind (${recorder.rewindsLeft ?? 0}) · ${kbd('T', '')} retry · ${kbd('C', '')} cancel · ${kbd('R', 'Start')} close</small>`;
      const holdBar = hold > 0.02
        ? `<span style="display:block;height:5px;margin:5px 0 1px;border-radius:3px;background:rgba(0,0,0,.35);overflow:hidden" aria-hidden="true"><span style="display:block;height:100%;width:${(hold * 100).toFixed(1)}%;background:linear-gradient(90deg,#ff6b7a,#ffe08a)"></span></span>`
        : '';
      const tail = recorder.armed ? `touch the ring to LOCK IT (${d.toFixed(0)}m)` : `skate a line, then loop back (${d.toFixed(0)}m)`;
      const rg = recorder.retakeId != null ? g?.ghosts?.find((x) => x.id === recorder.retakeId) : null;
      this.el.rec.classList.toggle('retake', !!rg);
      let line;
      if (rg) {
        const now = recorder.peakMult ?? 1;
        const lead = now > (rg.peakMult ?? 1) ? ' ★' : '';
        line = `${can ? '●' : '<span class="blink">●</span>'} RETAKE ${rg.name} · Old ×${rg.peakMult ?? 1} vs Now ×${now}${lead} · ${time}${can ? ' — hit the ring to LOCK IT' : ` (${d.toFixed(0)}m)`} · ${keys}`;
      } else {
        line = can
          ? `● ${time} — SKATE THROUGH THE RING TO LOCK THE LOOP · ${keys}`
          : `<span class="blink">●</span> REC ${time} — ${tail} · ${keys}`;
      }
      this.set('rec', this.el.rec, line + holdBar);
    } else this.el.rec.classList.add('hidden');
    this.renderRush(stats);

    if (this.progression && stats) this.renderContracts(stats);

    const comboOn = mode === 'skate' && skater.combo?.active;
    this.el.goals?.classList.toggle('combo-hide', !!comboOn);

    const tut = g?.tutorial || this.tutorial;
    if (tut && g) {
      tut.tick(g);
      this.renderCoach(g);
    }
  }

  /** PRODUCTION ANALYTICS: live factory efficiency, per-item shipped/min, and a ~2s throughput sparkline. */
  renderAnalytics(stats, dt) {
    if (!stats) return;
    const g = window.game;
    // efficiency: share of producing machines currently running, smoothed so busy-flicker reads as a steady %
    let total = 0, run = 0;
    for (const p of g?.world?.machinePieces || []) {
      const m = p?.machine;
      if (!m || m.kind === 'ship' || m.kind === 'stash' || !m.recipe) continue;
      total++;
      if (m.busy) run++;
    }
    if (total) {
      const target = run / total;
      this._eff = this._eff == null ? target : this._eff + (target - this._eff) * Math.min(1, dt * 0.9);
    } else this._eff = null;
    this._sparkT += dt;
    if (this._sparkT >= SPARK_EVERY) {
      this._sparkT = 0;
      this._spark.push(stats.rate());
      if (this._spark.length > SPARK_N) this._spark.shift();
      this._drawSpark();
    }
    this._anT -= dt;
    if (this._anT > 0) return;
    this._anT = 0.25;
    const eff = this._eff;
    this.set('aneff', this.el.anEff, eff == null ? 'NO MACHINES' : `${Math.round(eff * 100)}%`);
    this.el.anEff?.classList.toggle('none', eff == null);
    this.el.anEff?.classList.toggle('low', eff != null && eff < 0.35);
    const sh = stats.shipped || {};
    const perMin = (it) => (stats.itemLog ? stats.shippedInWindow(it) : 0);
    const items = SHIP_SHOW
      .map((it) => ({ it, n: sh[it] || 0, pm: perMin(it) }))
      .filter((r) => r.n > 0 || ['ingot', 'plate', 'gear'].includes(r.it))
      .sort((a, b) => (b.pm - a.pm) || (b.n - a.n))
      .slice(0, 4);
    this.set('shipped', this.el.shipped, items.map((r) => `<div class="an-row ${r.pm > 0 ? 'live' : ''}">
        <span class="ibadge" style="--c:${ITEMS[r.it]?.css || '#888'}">${ITEM_CODE[r.it] || ''}</span>
        <span class="an-nm">${ITEMS[r.it]?.label || r.it}<small>/min</small></span>
        <span class="an-tot" title="shipped total">${r.n.toLocaleString()}</span>
        <b>${r.pm.toFixed(1)}</b></div>`).join(''));
    this.set('anrate', this.el.anRate, `${stats.rate().toFixed(0)} shipped/min`);
  }

  _drawSpark() {
    const line = this.el.anLine, area = this.el.anArea;
    if (!line || !area) return;
    const W = 240, H = 46, pad = 4;
    const v = this._spark;
    const max = Math.max(4, ...v) * 1.15;
    const pts = v.map((y, i) => [((i / (v.length - 1)) * W).toFixed(1), (H - pad - (y / max) * (H - pad * 2)).toFixed(1)]);
    const d = 'M' + pts.map((p) => p.join(' ')).join(' L');
    line.setAttribute('d', d);
    area.setAttribute('d', `${d} L${W} ${H} L0 ${H}Z`);
  }

  /** Render the combo as a clean trick chain; only newly appended tricks get the pop-in class. */
  renderTrickChips(names) {
    const el = this.el.comboNames;
    if (!el) return;
    const key = names.join('\u0001');
    if (key === this._chipKey) return;
    const prev = this._chipNames;
    const isPrefix = prev.length <= names.length && prev.every((n, i) => n === names[i]);
    const fresh = isPrefix ? names.length - prev.length : names.length;
    this._chipNames = names.slice();
    this._chipKey = key;
    const offset = Math.max(0, names.length - CHIP_MAX);
    let h = '';
    if (offset > 0) {
      h += `<span class="trick-more">+${offset}</span>`;
      // Filler spans keep nth-child shapes locked to each trick's absolute index as the window slides.
      const fillers = ((offset - 1) % 3 + 3) % 3;
      for (let i = 0; i < fillers; i++) h += '<span class="trick-fill" aria-hidden="true"></span>';
    }
    for (let i = offset; i < names.length; i++) {
      const n = names[i];
      const cls = ['trick-chip'];
      if (SPECIAL_NAMES.has(n) || SPECIAL_NAMES.has(n.replace(/ Out$/, ''))) cls.push('is-special');
      const segCls = i >= names.length - fresh ? 'trick-seg is-new' : 'trick-seg';
      h += `<span class="${segCls}"><span class="${cls.join(' ')}">${escHtml(n)}</span></span>`;
    }
    this._heldChip = null;
    this.cache.cn = h;
    el.innerHTML = h;
  }

  clearTrickChips() {
    this._chipNames = [];
    this._chipKey = '';
    this._heldChip = null;
    this.set('cn', this.el.comboNames, '');
  }

  _setHeldChip(chip) {
    if (this._heldChip === chip) return;
    this._heldChip?.classList.remove('is-held');
    chip?.classList.add('is-held');
    this._heldChip = chip || null;
  }

  comboEnd(banked, failed) {
    // Next combo starts fresh: every chip pops in, even if it repeats the last combo's opener.
    this._chipNames = [];
    this._chipKey = '';
    this._setHeldChip(null);
    this.el.combo.classList.remove('banked', 'failed');
    void this.el.combo.offsetWidth;
    if (failed) {
      this.el.combo.classList.add('failed');
      this.set('cs', this.el.comboScore, 'BAILED!');
    } else if (banked > 0) {
      this.el.combo.classList.add('banked');
      this.set('cs', this.el.comboScore, `+${banked.toLocaleString()}`);
    }
    if (!failed && banked > 0) this.progression?.noteCombo?.(this._comboMult || 0);
    this.comboHold = 0;
  }

  /** Shim: main.js still calls this. If no progression, render GOALS into the contract panel. */
  goals(done) {
    if (this.progression) {
      this.renderContracts();
      return;
    }
    const list = this.el.contracts;
    if (!list) return;
    let first = true;
    const html = GOALS.map((g) => {
      const d = done.has(g.id);
      const cls = d ? 'done' : first ? 'next' : '';
      if (!d) first = false;
      return `<div class="contract ${cls}"><div class="ctitle">${g.text.split(' — ')[0]}</div><div class="cdesc">${g.text}</div></div>`;
    }).join('');
    this.set('contracts', list, html);
    this.set('gc', this.el.goalsCount, `${done.size}/${GOALS.length}`);
    if (this.el.goalList && this.el.goalList !== list) {
      const ul = GOALS.map((g) => `<li class="${done.has(g.id) ? 'done' : ''}">${g.text}</li>`).join('');
      this.set('goals-ul', this.el.goalList, ul);
    }
  }

  contracts(active) {
    this._lastActive = active;
    this.renderContracts(null, active);
  }

  renderContracts(stats, active) {
    const list = this.el.contracts;
    if (!list) return;
    const rows = active || this.progression?.active(stats) || this._lastActive;
    if (!rows) return;
    const html = rows.map((c) => {
      const pct = Math.round((c.frac || 0) * 100);
      const chips = [
        ...(c.pieceNames || c.pieces || []).map((n) => `<span class="rchip piece">${typeof n === 'string' && PIECES[n] ? PIECES[n].name : n}</span>`),
        ...(c.zoneLabels || c.zones || []).map((z) => `<span class="rchip zone">${ZONE_LABELS[z] || z}</span>`),
      ].join('');
      const parts = c.parts || [];
      const bar = (frac) => `<div class="cbar"><div style="width:${Math.round((frac || 0) * 100)}%"></div></div>`;
      const bars = parts.map((p) => `
        <div class="cbar-wrap ${p.frac >= 1 ? 'met' : ''}"><span class="cl">${parts.length > 1 ? escHtml(p.label) : ''}</span><b>${Math.min(p.have, p.need).toLocaleString()} / ${p.need.toLocaleString()}</b>${bar(p.frac)}</div>`).join('');
      return `<div class="contract ${c.complete ? 'done' : ''} ${c.legend ? 'legend' : ''}" title="${escHtml(c.text || '')}">
        <span class="cbox" aria-hidden="true"></span>
        <div class="cbody">
          <div class="ctitle">${escHtml(parts.length === 1 ? parts[0].label || c.title : c.title)}${c.xp > 0 ? ` <span class="xp-pay" title="Jobs pay XP → Level-Ups">+${c.xp} XP</span>` : ''}</div>
          <div class="cdesc">${parts.length === 1 ? `${escHtml(c.title)} · ` : ''}${escHtml(c.text || '')}</div>
          ${bars || `<div class="cbar-wrap"><span class="cl"></span><b>${pct}%</b>${bar(c.frac)}</div>`}
          ${chips ? `<div class="rew">${chips}</div>` : ''}
        </div>
      </div>`;
    }).join('');
    this.set('contracts', list, html);
    if (this.progression) {
      const t = this.progression.sandbox ? '∞' : this.progression.tier;
      const open = rows.filter((r) => !r.complete).length;
      this.set('gc', this.el.goalsCount, this.progression.legend ? 'LEGEND' : `T${t} · ${open}/${rows.length} ACTIVE`);
    }
  }

  celebrateUnlock({ contract, pieces = [], zones = [] }) {
    const b = this.el.banner;
    const names = (zones || []).map((z) => ZONE_LABELS[z] || z);
    if (!b) {
      this.toast(contract?.legend ? 'GRINDWORKS LEGEND' : `UNLOCKED ${contract?.title || ''}`);
      if (names.length) this.toast(`NEW ZONE OPEN: ${names.join(' + ')}`, 'info');
      return;
    }
    const legend = contract?.legend;
    b.classList.toggle('legend', !!legend);
    b.classList.toggle('has-zone', names.length > 0);
    this.el.bannerTitle.textContent = legend ? 'GRINDWORKS LEGEND' : 'UNLOCKED';
    this.el.bannerName.textContent = contract?.title || '';
    if (this.el.zoneStamp) {
      if (names.length) {
        this.el.zoneStamp.textContent = names.length === 1
          ? `NEW ZONE OPEN: ${names[0].toUpperCase()}`
          : `NEW ZONES OPEN: ${names.map((n) => n.toUpperCase()).join(' · ')}`;
        this.el.zoneStamp.classList.remove('hidden');
      } else {
        this.el.zoneStamp.textContent = '';
        this.el.zoneStamp.classList.add('hidden');
      }
    }
    const chips = [
      ...pieces.map((t) => `<span class="rchip piece">${PIECES[t]?.name ?? t}</span>`),
      ...zones.map((z) => `<span class="rchip zone">${ZONE_LABELS[z] || z}</span>`),
    ].join('') || '<span class="rchip">Yard open</span>';
    this.el.bannerChips.innerHTML = chips;
    b.classList.remove('hidden');
    window.game?.tutorial?.note?.('contract');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => b.classList.add('hidden'), qs().has('unlock') ? 120000 : (legend || names.length ? 5200 : 3800));
  }

  toggleBook(force) {
    if (!this.el.book) return;
    const was = this.bookOpen;
    this.bookOpen = force ?? !this.bookOpen;
    if (this.bookOpen) this.toggleShop(false);
    this.el.book.classList.toggle('hidden', !this.bookOpen);
    if (this.bookOpen) { this.bookPage = 0; this.renderBook(); }
    else if (was) this.consumeUntilRelease();
  }

  /** Overlay close must not leak pad B / Esc into skate or pause. */
  consumeUntilRelease() {
    window.game?.input?.suppress?.(['grab', 'menu', 'ollie', 'del']);
  }

  stampCred(n) {
    const el = this.el.credStamp;
    if (!el || n <= 0) return;
    el.textContent = `+${n}`;
    el.classList.remove('hidden', 'pop');
    void el.offsetWidth;
    el.classList.add('pop');
    clearTimeout(this._credT);
    this._credT = setTimeout(() => el.classList.add('hidden'), 900);
  }

  toggleShop(force) {
    if (!this.el.shop) return;
    const was = this.shopOpen;
    this.shopOpen = force ?? !this.shopOpen;
    if (this.shopOpen) this.toggleBook(false);
    this.el.shop.classList.toggle('hidden', !this.shopOpen);
    if (this.shopOpen) {
      this.shopFocus = 0;
      this.renderShop();
      preloadDeckArt(); // warm every deck texture so equipping swaps the 3D board instantly
      window.game?.tutorial?.note?.('shop');
    } else if (was) this.consumeUntilRelease();
  }

  renderShop() {
    const shop = this.shop || window.game?.shop;
    const stats = window.game?.stats;
    const cred = stats?.cred ?? 0;
    if (!this.el.shopBody) return;
    if (!shop) {
      this.el.shopBody.innerHTML = `<div class="bk-intro">SKATE SHOP<small>Wire attachShop(game) in main.js</small></div>`;
      return;
    }
    const base = import.meta.env?.BASE_URL || './';
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const tile = (d, i, kind, owned, on) => {
      const label = on ? 'EQUIPPED' : owned ? 'EQUIP' : `${d.cost} CRED`;
      const afford = owned || cred >= d.cost;
      let sw;
      if (kind === 'trail') {
        sw = `<span class="trail-swatch" style="background:${d.swatch};--glow:${d.prism ? '#fff' : d.swatch}"></span>`;
      } else if (kind === 'deck') {
        // skateboard-shaped preview: maple-ply edge, ink outline, truck bolt dots over the illustrated underside
        sw = `<span class="deck-board" style="--sw:${esc(d.swatch || '#634832')}"><img src="${esc(base + d.img)}" alt="${esc(d.name)} deck" loading="eager" decoding="async" draggable="false">`
          + '<i class="bolts nose"></i><i class="bolts tail"></i></span>';
      } else {
        sw = `<span class="rider-thumb"><img src="${esc(base + d.img)}" alt="${esc(d.name)}" loading="eager" decoding="async" draggable="false"></span>`;
      }
      return `<button type="button" class="deck-tile ${kind}-tile ${on ? 'on' : ''} ${owned ? 'owned' : ''} ${afford ? '' : 'poor'} ${d.prism ? 'prism' : ''}" data-${kind}="${esc(d.id)}" data-focus="${i}"${d.accent ? ` style="--accent:${esc(d.accent)}"` : ''}>
        ${sw}<b>${esc(d.name)}</b><small>${esc(d.blurb)}</small><span class="price">${label}</span>
      </button>`;
    };
    const g = window.game;
    const riderOn = g?.riderId || shop.riderId?.(g);
    const ownedRiders = shop.ownedRiders || new Set([riderOn]);
    const decks = DECKS.map((d, i) => tile(d, i, 'deck', shop.ownedDecks.has(d.id), shop.deck === d.id)).join('');
    const riders = SHOP_RIDERS.map((r, i) => tile(r, DECKS.length + i, 'rider', ownedRiders.has(r.id), riderOn === r.id)).join('');
    const trails = TRAILS.map((t, i) => tile(t, DECKS.length + SHOP_RIDERS.length + i, 'trail', shop.ownedTrails?.has(t.id), shop.trail === t.id)).join('');
    this.el.shopBody.innerHTML = `
      <div class="bk-intro"><span class="hazard"></span> SKATE SHOP <span class="hazard"></span>
        <small>${this.device === 'gamepad' ? `${kbd('A', 'A')} buy / equip · ${kbd('B', 'B')} close · D-pad move` : `${kbd('G', '')} to close · click to buy / equip`} · ${cred} CRED in the till</small></div>
      <p class="shop-note">Pure cosmetics, paid in CRED from <b>Shipping</b> &amp; <b>Bounties</b>. Board upgrades come from <b>Level-Ups</b> — complete Jobs for XP.</p>
      <h3 class="shop-decks-h">BOARD DECKS</h3>
      <div class="deck-row deck-row-boards">${decks}</div>
      <h3 class="shop-decks-h">SKATERS</h3>
      <div class="deck-row deck-row-riders">${riders}</div>
      <h3 class="shop-decks-h">GRIND SPARK TRAILS</h3>
      <div class="deck-row">${trails}</div>`;
    this._applyShopFocus();
  }

  renderBounties(stats) {
    const list = this.el.bountyList;
    if (!list || !this.bounties) return;
    const rows = this.bounties.view(stats, this.progression || window.game?.progression);
    const html = rows.map((b) => `
      <div class="contract bounty ${b.frac >= 1 ? 'done' : ''}" title="${escHtml(b.text || '')}">
        <span class="cbox" aria-hidden="true"></span>
        <div class="cbody">
          <div class="ctitle">${escHtml(b.title)} <span class="pay">+${b.pay} CRED</span></div>
          <div class="cdesc">${escHtml(b.text || '')}</div>
          <div class="cbar-wrap"><span class="cl"></span><b>${Math.min(b.have, b.need)} / ${b.need}</b>
          <div class="cbar"><div style="width:${Math.round(b.frac * 100)}%"></div></div></div>
        </div>
      </div>`).join('');
    this.set('bounties', list, html || '<div class="cdesc">No bounties posted.</div>');
  }

  renderBook() {
    const unlocked = (type) => this.progression?.isPieceUnlocked(type)
      ?? STARTING_PIECES.includes(type);
    const machineUnlocked = (kind) => {
      const type = Object.keys(PIECES).find((t) => PIECES[t].machine === kind) || kind;
      return unlocked(type) || this.progression?.sandbox;
    };
    const itemNode = (it) => `<div class="bk-item" style="--c:${ITEMS[it]?.css || '#888'}">${it.toUpperCase()}</div>`;
    const entries = Object.entries(RECIPES);
    const pad = this.device === 'gamepad';
    const pageSize = pad ? 4 : entries.length;
    const pages = Math.max(1, Math.ceil(entries.length / pageSize));
    this.bookPage = ((this.bookPage % pages) + pages) % pages;
    const slice = entries.slice(this.bookPage * pageSize, this.bookPage * pageSize + pageSize);
    const cards = slice.map(([kind, r]) => {
      const lock = !machineUnlocked(kind);
      const why = this.progression?.lockReason(kind) || this.progression?.lockReason(Object.keys(PIECES).find((t) => PIECES[t].machine === kind) || '');
      const ins = Object.entries(r.inputs).map(([it, n]) => `${n > 1 ? n + '× ' : ''}${it}`).join(' + ');
      const en = Object.entries(r.energy || {}).map(([f, n]) => `${FLAVORS[f]?.label || f}×${n}`).join(' · ');
      return `<article class="bk-card ${lock ? 'locked' : ''}">
        <header><span class="tape"></span><h3>${r.name}</h3>${lock ? `<span class="stamp">🔒 ${why || 'LOCKED'}</span>` : '<span class="stamp open">OPEN</span>'}</header>
        <div class="bk-flow">${Object.keys(r.inputs).map(itemNode).join('<span class="plus">+</span>')}
          <span class="arrow">➜</span>${itemNode(r.output)}</div>
        <p class="bk-en">${ins} · ${en}</p>
      </article>`;
    }).join('');
    const stashLock = !unlocked('stash');
    const stashWhy = this.progression?.lockReason('stash') || 'First Crew';
    const stashCard = `<article class="bk-card stash ${stashLock ? 'locked' : ''}" data-card="stash">
      <header><span class="tape"></span><h3>Stash Crate</h3>${stashLock ? `<span class="stamp">🔒 ${stashWhy}</span>` : '<span class="stamp open">OPEN</span>'}</header>
      <p class="bk-en">Grind the lip to drop your bag, roll through to grab: hand cargo between Ghost lines. Holds 24 mixed items, oldest first.</p>
    </article>`;
    const pageHint = pad ? ` · ${kbd('LB', 'LB')}${kbd('RB', 'RB')} page ${this.bookPage + 1}/${pages} · ${kbd('B', 'B')} close` : ` · ${kbd('B', '')} to close · stencil the line, feed the gates`;
    this.el.bookBody.innerHTML = `<div class="bk-intro"><span class="hazard"></span> RECIPE BOOK <span class="hazard"></span><small>${pageHint}</small></div><div class="bk-grid">${this.bookPage === 0 ? stashCard : ''}${cards}</div>`;
  }

  pollUi(game) { this._handlePad(game || window.game); }

  toggleGoals(force) {
    const el = this.el.goals;
    if (!el) return;
    const on = force ?? !el.classList.contains('collapsed');
    this.userCollapsed = on;
    el.classList.toggle('collapsed', on);
  }

  _uiLoop() {
    this.syncDevice(window.game?.input?.lastDevice);
    this._handlePad(window.game);
    requestAnimationFrame(this._uiLoop);
  }

  _pad() {
    const pads = navigator.getGamepads?.() || [];
    let pad = null;
    for (const p of pads) if (p?.connected) { pad = p; break; }
    const now = pad ? pad.buttons.map((b) => !!(b.pressed || b.value > 0.5)) : [];
    const axes = pad ? [(pad.axes[0] || 0), (pad.axes[1] || 0)] : [0, 0];
    if (now[12]) axes[1] = -1;
    if (now[13]) axes[1] = 1;
    if (now[14]) axes[0] = -1;
    if (now[15]) axes[0] = 1;
    const prev = this._padNow || [];
    const edge = (i) => !!now[i] && !prev[i];
    let dx = 0, dy = 0;
    const t = performance.now();
    const ax = Math.abs(axes[0]) > 0.45 ? Math.sign(axes[0]) : 0;
    const ay = Math.abs(axes[1]) > 0.45 ? Math.sign(axes[1]) : 0;
    if (ax || ay) {
      if (!this._stickHold || t - this._stickHold > 220) {
        this._stickHold = t;
        if (Math.abs(ay) >= Math.abs(ax)) dy = ay;
        else dx = ax;
      }
    } else this._stickHold = 0;
    if (pad && now.some((v, i) => v && !prev[i])) this._uiDevice = 'gamepad';
    this._padNow = now;
    return { pad, edge, dx, dy, now, prev };
  }

  _handlePad(g) {
    const ui = this._pad();
    if (!ui.pad) return;
    if (g?.broadcast?.active) return; // cutscene: A / B / Start skip is handled in main.js
    const title = document.getElementById('title');
    const onTitle = title && !title.classList.contains('hidden');
    // Title / pause menu / save-load + confirm modals: the game owns layered focus (top-most layer wins,
    // B backs out one layer at a time), so A never fires a button hidden behind an open modal.
    if (onTitle || g?.paused || g?.modalOpen?.()) {
      if (g?.menuPad) g.menuPad(ui);
      else if (g?.paused) this._navMenu(ui);
      return;
    }
    if (this.levelUpOpen) { this._levelUpPad(ui, g); return; }
    if (this.shopOpen) {
      if (ui.dx || ui.dy) this._moveShopFocus(Math.sign(ui.dx || 0), ui.dx ? 0 : Math.sign(ui.dy || 0));
      if (ui.edge(0)) this._activateShop();
      if (ui.edge(1)) this.toggleShop(false);
      return;
    }
    if (this.bookOpen) {
      if (ui.edge(4) || ui.dx < 0) { this.bookPage--; this.renderBook(); }
      if (ui.edge(5) || ui.dx > 0) { this.bookPage++; this.renderBook(); }
      if (ui.edge(1)) this.toggleBook(false);
      return;
    }
    if (g?.mode !== 'skate') return;
    if (ui.edge(4) || ui.edge(5)) {
      this.sideTab = this.sideTab === 'bounties' ? 'contracts' : 'bounties';
      this.el.goals?.classList.toggle('show-bounties', this.sideTab === 'bounties');
      this.el.panelTabs?.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.sideTab));
    }
  }

  _navMenu(ui) {
    const buttons = [...document.querySelectorAll('#menu button[data-act]')].filter((b) => b.offsetParent !== null);
    if (!buttons.length) return;
    const step = ui.dy || ui.dx;
    if (step) this.menuFocus = (this.menuFocus + step + buttons.length) % buttons.length;
    if (this.menuFocus >= buttons.length) this.menuFocus = 0;
    buttons.forEach((b, i) => b.classList.toggle('pad-focus', i === this.menuFocus));
    if (ui.edge(0)) buttons[this.menuFocus]?.click();
    if (ui.edge(1)) window.game?.toggleMenu?.(false);
  }

  _navKeys(e) {
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.code];
    if (dir) { e.preventDefault(); this._moveShopFocus(dir[0], dir[1]); return true; }
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this._activateShop(); return true; }
    return false;
  }

  _navBookKeys(e) {
    if (e.code === 'ArrowLeft' || e.code === 'PageUp') { e.preventDefault(); this.bookPage--; this.renderBook(); return true; }
    if (e.code === 'ArrowRight' || e.code === 'PageDown') { e.preventDefault(); this.bookPage++; this.renderBook(); return true; }
    return false;
  }

  _applyShopFocus({ scroll = false } = {}) {
    const els = [...(this.el.shopBody?.querySelectorAll('[data-focus]') || [])];
    els.forEach((el) => el.classList.toggle('pad-focus', Number(el.dataset.focus) === this.shopFocus));
    if (scroll) els.find((el) => Number(el.dataset.focus) === this.shopFocus)?.scrollIntoView?.({ block: 'nearest' });
  }

  /**
   * Spatial D-pad / arrow navigation across the Skate Shop's three grids (Decks, Skaters, Trails): picks the nearest
   * tile in the pressed direction from the on-screen layout, so it works for any column count; wraps at the ends.
   */
  _moveShopFocus(dx, dy) {
    const els = [...(this.el.shopBody?.querySelectorAll('[data-focus]') || [])];
    if (!els.length) return;
    const cur = els.find((el) => Number(el.dataset.focus) === this.shopFocus) || els[0];
    const box = (el) => { const r = el.getBoundingClientRect(); return { el, l: r.left, r: r.right, t: r.top, b: r.bottom, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; };
    const a = box(cur);
    const rest = els.filter((el) => el !== cur).map(box);
    let best = null;
    if (dx) {
      // same visual row first (vertical overlap), else wrap to the next / previous tile in reading order
      const row = rest.filter((o) => o.t < a.b - 4 && o.b > a.t + 4 && Math.sign(o.x - a.x) === dx);
      if (row.length) best = row.sort((p, q) => Math.abs(p.x - a.x) - Math.abs(q.x - a.x))[0];
      else best = { el: els[(els.indexOf(cur) + dx + els.length) % els.length] };
    } else if (dy) {
      const ahead = rest.filter((o) => (dy > 0 ? o.t >= a.b - 4 : o.b <= a.t + 4));
      if (ahead.length) {
        const rowY = dy > 0 ? Math.min(...ahead.map((o) => o.t)) : Math.max(...ahead.map((o) => o.b));
        const row = ahead.filter((o) => (dy > 0 ? o.t - rowY < 12 : rowY - o.b < 12));
        best = row.sort((p, q) => Math.abs(p.x - a.x) - Math.abs(q.x - a.x))[0];
      } else {
        best = { el: dy > 0 ? els[0] : els[els.length - 1] };
      }
    }
    if (!best?.el) return;
    this.shopFocus = Number(best.el.dataset.focus) || 0;
    this._applyShopFocus({ scroll: true });
  }

  _activateShop() {
    const el = this.el.shopBody?.querySelector(`[data-focus="${this.shopFocus}"]`);
    if (el) this._buyCosmetic(el);
  }

  /** Buy-or-equip a cosmetic tile (deck graphic or grind spark trail). */
  _buyCosmetic(el) {
    const g = window.game;
    const shop = g?.shop || this.shop;
    if (!el || !shop || !g?.stats) return;
    const kind = el.dataset.trail ? 'trail' : el.dataset.rider ? 'rider' : 'deck';
    const id = el.dataset[kind];
    const r = kind === 'trail' ? shop.buyTrail(id, g.stats, g)
      : kind === 'rider' ? (shop.buyRider ? shop.buyRider(id, g.stats, g) : { ok: false, reason: 'unknown' })
        : shop.buyDeck(id, g.stats, g);
    if (!r.ok) {
      this.toast(r.reason === 'cred' ? `Need ${r.cost} CRED — ship cargo & clear Bounties` : 'Can\'t buy', 'warn');
      g.sfx?.bump?.();
    } else {
      const what = { trail: 'SPARK TRAIL', rider: 'SKATER', deck: 'DECK' }[kind];
      this.toast(`${r.bought ? 'BOUGHT' : 'EQUIPPED'} ${what}: ${r.def.name.toUpperCase()}`);
      if (r.bought && kind === 'rider') g.sfx?.goal?.(); // new skater unlocked: full chime
      else if (r.bought) g.sfx?.chime?.(2);
      else g.sfx?.click?.();
    }
    this.renderShop();
  }

  // ---------- Level-Up modal (3-choice pick; main.js decides when it opens) ----------
  get levelUpOpen() { return !!this.el.levelup && !this.el.levelup.classList.contains('hidden'); }

  /** Pass a view `{ level, choices: [{ id, name, tier, icon, color, rank, ranks, desc }], queued }` to open, null to close. */
  levelUpModal(v) {
    const el = this.el.levelup;
    if (!el) return;
    clearTimeout(this._luUnlockT);
    if (!v) { el.classList.add('hidden'); el.classList.remove('lu-revealing'); el.innerHTML = ''; this._luUnlockAt = 0; return; }
    this._luN = v.choices.length;
    this._luFocus = 0;
    this._luUnlockAt = performance.now() + 1500;
    const roman = ['', 'I', 'II', 'III'];
    const pad = this.device === 'gamepad';
    const cards = v.choices.map((c, i) => {
      const pips = Array.from({ length: c.ranks }, (_, k) => `<i class="${k < c.rank ? 'on' : k === c.rank ? 'next' : ''}"></i>`).join('');
      const rankTxt = c.ranks > 1 ? `RANK ${c.rank} → <b>${c.rank + 1}</b> / ${c.ranks}` : '<b>NEW PERK</b>';
      return `<button type="button" class="lu-choice" data-lu="${i}" style="--c:${c.color};--lu-i:${i}">
        <span class="lu-num">${pad ? '' : i + 1}</span><span class="lu-tier t${c.tier}">TIER ${roman[c.tier] || c.tier}</span>
        <span class="lu-icon" aria-hidden="true">${escHtml(c.icon || '★')}</span>
        <span class="lu-name">${escHtml(c.name)}</span>
        <span class="lu-pips">${pips}</span>
        <span class="lu-rank">${rankTxt}</span>
        <p class="lu-desc">${escHtml(c.desc)}</p>
      </button>`;
    }).join('');
    const keys = pad ? `${kbd('', 'D-pad')} / stick choose · ${kbd('', 'A')} confirm` : `Click a card or press ${kbd('1', '')} ${kbd('2', '')} ${kbd('3', '')} · ← → + Enter`;
    el.innerHTML = `<div class="lu-card">
        <div class="lu-head">LEVEL UP! <span>· LVL ${v.level}</span></div>
        <div class="lu-sub">Jobs pay XP · pick 1 upgrade${v.queued > 0 ? ` · ${v.queued} more level-up${v.queued > 1 ? 's' : ''} queued` : ''}</div>
        <div class="lu-choices">${cards}</div>
        <div class="lu-keys"><span class="lu-wait">DEALING UPGRADES…</span><span class="lu-ready-keys">${keys}</span></div>
      </div>`;
    el.classList.add('lu-revealing');
    el.classList.remove('hidden');
    this._luUnlockT = setTimeout(() => {
      el.classList.remove('lu-revealing');
      if (this.device === 'gamepad') this._luApplyFocus();
    }, 1500);
  }

  _luLocked() { return performance.now() < (this._luUnlockAt || 0); }

  _luApplyFocus() {
    this.el.levelup?.querySelectorAll('[data-lu]').forEach((b) => b.classList.toggle('pad-focus', Number(b.dataset.lu) === this._luFocus));
  }

  _levelUpKeys(e) {
    const g = window.game;
    const n = this._luN || 0;
    const d = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
    e.preventDefault(); e.stopPropagation();
    if (e.repeat || this._luLocked()) return;
    if (d != null) { if (d < n) g?.pickLevelUp?.(d); return; }
    if (e.code === 'ArrowRight' || e.code === 'ArrowDown') { this._luFocus = ((this._luFocus ?? -1) + 1) % n; this._luApplyFocus(); return; }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') { this._luFocus = ((this._luFocus ?? 0) - 1 + n) % n; this._luApplyFocus(); return; }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && this.el.levelup.querySelector('.pad-focus')) g?.pickLevelUp?.(this._luFocus || 0);
  }

  _levelUpPad(ui, g) {
    const n = this._luN || 0;
    if (!n || this._luLocked()) return;
    const step = ui.dx || ui.dy;
    if (step) { this._luFocus = ((this._luFocus || 0) + step + n) % n; this._luApplyFocus(); }
    if (ui.edge(0)) {
      if (!this.el.levelup.querySelector('.pad-focus')) { this._luApplyFocus(); return; } // first A shows the cursor
      g?.pickLevelUp?.(this._luFocus || 0);
    }
  }

  /** HUD LVL / XP pill. */
  renderXp(up) {
    if (!up || !this.el.xpRow) return;
    const need = up.xpForNext?.() || 100;
    const frac = Math.max(0, Math.min(1, (up.xp || 0) / need));
    const ready = (up.pending?.length || 0) > 0;
    const key = `${up.level}|${Math.round(frac * 200)}|${ready}`;
    if (this.cache.xp === key) return;
    this.cache.xp = key;
    this.el.xpLvl.textContent = String(up.level);
    this.el.xpFill.style.width = `${(frac * 100).toFixed(1)}%`;
    this.el.xpRow.classList.toggle('ready', ready);
    this.el.xpReady?.classList.toggle('hidden', !ready);
    this.el.xpRow.title = `LVL ${up.level} · ${up.xp}/${need} XP to next level${ready ? ' · LEVEL UP READY — land clean to pick' : ''} · Jobs pay XP`;
  }

  xpGain() { if (this.el.xpRow) retrigger(this.el.xpRow, 'gain'); }

  /** Contracts panel is hidden while a tutorial step is up; it pops in (with a pointer toast) when the tutorial finishes. */
  _syncContractsGate(step) {
    const el = this.el.goals;
    if (!el) return;
    const hide = !!step;
    if (hide === el.classList.contains('tut-hidden')) return;
    el.classList.toggle('tut-hidden', hide);
    if (hide) { el.classList.remove('tut-reveal'); return; }
    if (this._gateInit) {
      // live transition out of the tutorial (finished or skipped), not a page load with the tutorial already done
      retrigger(el, 'tut-reveal');
      clearTimeout(this._revealTimer);
      this._revealTimer = setTimeout(() => el.classList.remove('tut-reveal'), 5000);
      this.toast('CONTRACTS — finish jobs here to unlock new machines and zones', 'info');
    }
  }

  renderCoach(game) {
    this._gateInit = this._gateInit || this._gateArmed;
    this._gateArmed = true;
    const tut = game?.tutorial || this.tutorial;
    const step = tut?.current?.();
    const card = this.el.coach;
    const mark = this.el.worldMark;
    if (!card) return;
    this._syncContractsGate(step);
    if (!step) {
      card.classList.add('hidden');
      mark?.classList.add('hidden');
      this.el.cred?.parentElement?.classList.remove('coach-point');
      this.el.tally?.classList.remove('coach-point');
      return;
    }
    const pad = this.device === 'gamepad';
    const n = (tut.step || 0) + 1;
    this.set('cstep', this.el.coachStep, `${n} / ${STEPS.length}`);
    this.set('cline', this.el.coachLine, step.title);
    this.set('ckeys', this.el.coachKeys, glyphify(pad ? step.pad : (this.device === 'touch' && step.touch && window.game?.isCruise?.()) ? step.touch : step.kb, this.device, this._mode === 'build'));
    const why = tut.detail?.(step) || '';
    this.set('cwhy', this.el.coachWhy, why);
    this.el.coachWhy?.classList.toggle('hidden', !why);
    card.classList.remove('hidden');
    this.el.cred?.parentElement?.classList.toggle('coach-point', step.hud === 'cred');
    this.el.tally?.classList.toggle('coach-point', step.hud === 'tally');
    const pos = this._mode !== 'factory' && tut.worldTarget?.(game);
    const scr = pos && tut.project?.(game, pos);
    if (mark) {
      if (scr?.visible) {
        mark.classList.remove('hidden');
        mark.style.left = `${scr.x}px`;
        mark.style.top = `${scr.y}px`;
      } else mark.classList.add('hidden');
    }
  }

  /** Quick full-screen colour flash for big landmark / finale moments (self-contained, no CSS needed). */
  /** Player event sticker (screen-space, skater-tracked). See ui/popLayer.js. */
  popEvent(text, color, item = null, flavor = null) { return this.popLayer.push(text, color, item, flavor); }

  /** Per-frame: `head` is the skater's head in viewport px ({x, y, visible}) or null. */
  popTick(dt, head) { this.popLayer.update(dt, head); }

  /** Colour-matched glow + scale pop on a HUD panel a sticker just landed in (extra plump bump for the bag). */
  pulsePanel(el, color = '#ffd624', kind = '') {
    if (!el) return;
    const cls = kind === 'bag' ? 'pop-pulse-bag' : 'pop-pulse';
    const ms = kind === 'bag' ? 440 : 300;
    el.style.setProperty('--pulse-c', color);
    el.classList.remove('pop-pulse', 'pop-pulse-bag');
    void el.offsetWidth; // restart the animation on rapid arrivals
    el.classList.add(cls);
    clearTimeout(el._popPulseT);
    el._popPulseT = setTimeout(() => el.classList.remove('pop-pulse', 'pop-pulse-bag'), ms);
  }

  screenFlash(color = '#18d8ff', ms = 420) {
    if (typeof document === 'undefined') return;
    let el = this._flashEl;
    if (!el) {
      el = this._flashEl = document.createElement('div');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:fixed;inset:0;z-index:29;pointer-events:none;opacity:0;mix-blend-mode:screen';
      document.body.appendChild(el);
    }
    el.style.background = `radial-gradient(ellipse at 50% 45%, ${color}cc 0%, ${color}55 40%, transparent 75%)`;
    el.style.transition = 'none'; el.style.opacity = '0.9';
    void el.offsetWidth;
    el.style.transition = `opacity ${ms}ms ease-out`; el.style.opacity = '0';
  }

  /** 0.35s VHS scanline / chromatic flash for the recording rewind. */
  vhsRewind() {
    const el = this.el.vhs;
    if (!el) return;
    el.classList.remove('hidden');
    retrigger(el, 'on');
    clearTimeout(this._vhsTimer);
    this._vhsTimer = setTimeout(() => { el.classList.remove('on'); el.classList.add('hidden'); }, 350);
  }

  /** Retake verdict modal: pass a view to open, null to close. */
  retakeModal(v) {
    const el = this.el.retake;
    if (!el) return;
    if (!v) { el.classList.add('hidden'); return; }
    const better = v.newPeak > v.oldPeak || (v.newPeak === v.oldPeak && v.newDur < v.oldDur);
    el.innerHTML = `<div class="retake-card">
        <span class="tape"></span>
        <div class="retake-title">RETAKE · <span style="color:${cssCol(v.color)}">${v.name}</span></div>
        <div class="retake-vs">
          <div class="retake-side old"><div class="lbl">OLD TAKE</div><div class="val">×${v.oldPeak} · ${Number(v.oldDur || 0).toFixed(1)}s</div></div>
          <div class="retake-x">VS</div>
          <div class="retake-side new ${better ? 'better' : ''}"><div class="lbl">NEW TAKE${better ? ' ★' : ''}</div><div class="val">×${v.newPeak} · ${Number(v.newDur || 0).toFixed(1)}s</div></div>
        </div>
        <div class="retake-acts">
          <button type="button" data-retake="new" class="keep-new">KEEP NEW</button>
          <button type="button" data-retake="old" class="keep-old">KEEP OLD</button>
        </div>
        <div class="retake-keys">${kbd('SPACE', 'A')} keep new · ${kbd('ESC', 'B')} keep old</div>
      </div>`;
    el.classList.remove('hidden');
  }

  /** Freight Rush pill: token count when idle, live countdown + progress bar while running. */
  renderRush(stats) {
    const el = this.el.rush;
    if (!el || !stats) return;
    const r = stats.rush;
    const active = !!stats.isRushActive?.();
    const tokens = stats.rushTokens || 0;
    let html;
    if (active) {
      const sec = Math.ceil(r.timeLeft);
      const pct = Math.min(100, (r.shipped / Math.max(1, r.target)) * 100);
      html = `<div class="rush-line">⚡ FREIGHT RUSH · ${sec}s · ${r.shipped}/${r.target}</div>
        <div class="rush-sub">${r.bonusPaid ? 'JACKPOT BANKED!' : '(2.5× CRED · 1.5× SPEED)'}</div>
        <div class="rush-bar"><div class="rush-fill" style="width:${pct.toFixed(1)}%"></div></div>`;
    } else if (tokens > 0) {
      html = `⚡ RUSH ×${tokens} ${kbd('F', 'LS')}`;
    } else {
      const prog = Math.min(RUSH_TOKEN_EVERY, Math.floor(stats.rushProgress || 0));
      html = `⚡ ${prog}/${RUSH_TOKEN_EVERY}`;
    }
    el.classList.toggle('active', active);
    el.classList.toggle('ready', !active && tokens > 0);
    el.classList.toggle('empty', !active && tokens <= 0);
    el.title = active ? `Freight Rush running — ship goods! ${r.bonusPaid ? 'Jackpot banked!' : '2.5× CRED · 1.5× speed'}` : tokens > 0 ? 'Trigger a Freight Rush (F)' : `Ship ${RUSH_TOKEN_EVERY} goods or clear a bounty to earn a Rush token`;
    this.set('rush', el, html);
  }

  /** Slide-in "now playing" card, shown for a few seconds whenever a new BGM track starts. */
  nowPlaying({ title = '', artist = '' } = {}) {
    let el = this.el.nowPlaying || $('now-playing');
    if (!el) return;
    this.el.nowPlaying = el;
    el.querySelector('.np-title').textContent = title;
    el.querySelector('.np-artist').textContent = artist;
    el.querySelector('.np-artist').hidden = !artist;
    el.classList.remove('show');
    void el.offsetWidth; // restart the slide-in if a new track lands while the card is up
    el.classList.add('show');
    clearTimeout(this._npT);
    this._npT = setTimeout(() => el.classList.remove('show'), 5200);
  }

  toast(text, kind = '') {
    const t = document.createElement('div');
    t.className = `toast ${kind}`;
    t.textContent = text;
    this.el.toasts.appendChild(t);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
    setTimeout(() => t.remove(), 3600);
  }

  // ---------- build mode ----------
  hotbar(selected, onPick, opts = {}) {
    const tools = opts.tools || [...PIECE_ORDER, 'delete'];
    const cat = opts.cat || 'skate';
    const locked = opts.locked || {};
    const lockWhy = opts.lockWhy || {};
    const key = tools.join(',') + '|' + cat + '|' + selected + '|' + Object.keys(locked).filter((k) => locked[k]).join(',') + '|nm';
    if (this._hotbarKey !== key) {
      this._hotbarKey = key;
      const tabs = `<div class="hot-cats">
        <button class="cat ${cat === 'skate' ? 'on' : ''}" data-cat="skate">SKATE</button>
        <button class="cat ${cat === 'factory' ? 'on' : ''}" data-cat="factory">MACHINES</button>
        <span class="cat-hint">${kbd('C', 'LS')}</span>
      </div>`;
      const icons = opts.icons || getPieceIcon;
      const items = tools.map((t, i) => {
        const def = pieceLook(t);
        const name = def ? def.name : 'Delete';
        const col = def ? cssCol(def.color) : '#c45a3a';
        const lk = !!locked[t];
        const why = lockWhy[t] || '';
        const k = t === 'delete' ? 'X' : String(i + 1);
        return `<div class="tool ${t === 'delete' ? 'del' : ''} ${lk ? 'locked' : ''}" data-tool="${t}" title="${lk ? name + ' — 🔒 ' + why : name}">
          <span class="k kb-only">${k}</span>${this._swatch(t, col, icons)}
          <span class="nm">${name}</span>
          ${lk ? `<span class="lk">🔒 ${why}</span>` : ''}
        </div>`;
      }).join('');
      this.el.hotbar.innerHTML = tabs + `<div class="hot-tools">${items}</div>`;
      this.el.hotbar.querySelectorAll('.tool').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); onPick(el.dataset.tool); }));
      this.el.hotbar.querySelectorAll('.cat').forEach((el) => el.addEventListener('click', (e) => { e.stopPropagation(); opts.onCat?.(el.dataset.cat); }));
    }
    this.el.hotbar.querySelectorAll('.tool').forEach((el) => el.classList.toggle('sel', el.dataset.tool === selected));
    const def = pieceLook(selected);
    let info;
    if (def) {
      const lk = locked[selected];
      const r = def.machine && RECIPES[def.machine];
      info = `<b>${def.name}</b> — ${lk ? `🔒 Unlocks from <i>${lockWhy[selected] || 'a later contract'}</i>` : def.blurb}${(!lk && r) ? `<div style="margin-top:6px">${recipeChips(r)}</div>` : ''}`;
    } else {
      info = '<b>Delete</b> — click any piece to remove it. Bolted-down props stay put. Removing terrain under a Ghost\'s line breaks that Ghost.';
    }
    info += `<div class="pi-keys"><span class="kb-only">${kbd('LMB')} place · ${kbd('RMB')} delete · ${kbd('R')} rotate 90° (hold: free) · ${kbd('L', '')} angle lock · ${kbd('V', '')} snap · ${kbd('F')} filter crate · ${kbd('U', '')} undo</span>`
      + `<span class="pad-only">${kbd('A', 'A')} place · ${kbd('B', 'B')} delete · ${kbd('Y', 'Y')} rotate 90° (hold+RS: free) · ${kbd('X', 'X')} snap · ${kbd('LB', 'LB')}${kbd('RB', 'RB')} piece · ${kbd('LS', 'LS')} category/filter · ${kbd('Back', 'Back')} skate</span></div>`;
    this.set('pinfo', this.el.pieceInfo, info);
  }

  /** Hotbar swatch: opts.icons (map or fn → data-URL / <img>-able src) shows the real piece icon, else the flat colour chip. */
  _swatch(type, col, icons) {
    const src = typeof icons === 'function' ? icons(type) : icons?.[type];
    const url = typeof src === 'string' ? src : src?.src;
    if (url) return `<span class="sw has-icon"><img src="${attrEsc(url)}" alt="" draggable="false"></span>`;
    return `<span class="sw" style="background:${col}"></span>`;
  }

  _seedCrewDemo(g) {
    if (!g) return;
    const Ghost = GhostMod.Ghost;
    if (Ghost && g.scene && (!g.ghosts || g.ghosts.length < 2)) {
      const src = g.ghosts?.[0];
      const frames = src?.frames || (() => {
        const n = 48, fs = 9;
        const f = new Float32Array(n * fs);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          f[i * fs] = Math.sin(a) * 5;
          f[i * fs + 1] = 0.5;
          f[i * fs + 2] = Math.cos(a) * 5;
        }
        return f;
      })();
      const dur = src?.duration || 0.8;
      const mk = (name, color, offset) => {
        try {
          const gh = new Ghost(g.scene, { frames, events: src?.events || [], duration: dur }, { name, color });
          gh.offset = offset;
          gh.enabled = true;
          g.ghosts.push(gh);
        } catch { /* Ghost ctor may still be mid-wave */ }
      };
      if (!g.ghosts.length) mk('Beat', 0xc45a8a, 0);
      if (g.ghosts.length < 2) mk('Gum', 0x3a9aab, 0.25);
    }
  }

  /** Rolling 60 s crafts/min. First sample is stored immediately so later ticks have a baseline. */
  _sampleThru(id, made, now) {
    const n = Number(made) || 0;
    let rec = this._thru.get(id);
    if (!rec) {
      rec = { log: [{ t: now, made: n }], rpm: 0 };
      this._thru.set(id, rec);
      return 0;
    }
    const last = rec.log[rec.log.length - 1];
    if (n !== last.made || now - last.t >= 0.5) rec.log.push({ t: now, made: n });
    const cut = now - 60;
    while (rec.log.length >= 2 && rec.log[1].t <= cut) rec.log.shift();
    const a = rec.log[0];
    const b = rec.log[rec.log.length - 1];
    const dt = b.t - a.t;
    rec.rpm = dt >= 0.5 ? Math.max(0, (b.made - a.made) / dt * 60) : 0;
    return rec.rpm;
  }

  _renderFactory(game) {
    if (!this.el.factoryList) return;
    const stats = game.stats;
    const machines = game.world.machinePieces.filter(p => p.machine && p.machine.kind !== 'ship');
    const shipMin = stats?.rate?.(stats.shipLog) ?? 0;
    let credMin = 0;
    if (stats?.itemLog) {
      const cut = (stats.now || 0) - 60;
      for (const [it, log] of Object.entries(stats.itemLog)) {
        const n = (log || []).filter((t) => t >= cut).length;
        credMin += n * (ITEMS[it]?.value ?? 1);
      }
    }
    if (this.el.factoryTotals) {
      this.set('factoryTotals', this.el.factoryTotals, `<b>LINE</b> ${shipMin.toFixed(1)} shipped/min · ${credMin.toFixed(0)} CRED/min`);
    }
    const list = this.el.factoryList;
    // Keep rows in build order and update in place so a live change cannot steal a click.
    const key = machines.map(p => `${p.id}:${p.type}`).join('|');
    if (key !== this.cache.factory) {
      this.cache.factory = key;
      list.innerHTML = machines.map(p => {
        const icon = this._swatch(p.type, cssCol(p.def.color), getPieceIcon);
        return `<button type="button" class="factory-row" data-pid="${p.id}">
          ${icon}<span class="nm">${escHtml(p.def.name || p.type)}</span><span class="st"></span>
          <span class="meta"></span><small></small>
        </button>`;
      }).join('') || '<div class="ghost-empty">No machines on the floor yet.</div>';
    }
    machines.forEach((p, i) => {
      const row = list.children[i], m = p.machine;
      const { badge, warning, buffers } = machineReadout(m);
      row.classList.toggle('starved', warning);
      const status = row.querySelector('.st'), meta = row.querySelector('.meta');
      if (status.textContent !== badge) status.textContent = badge;
      if (meta.textContent !== buffers) meta.textContent = buffers;
      if (m.kind !== 'stash') {
        const rpm = this._sampleThru(p.id, m.made || 0, stats.now);
        const summary = `${m.made || 0} made · ${rpm.toFixed(1)}/min`;
        const el = row.querySelector('small');
        if (el.textContent !== summary) el.textContent = summary;
      }
    });
  }

  tooltip(html, x, y) {
    const t = this.el.tooltip;
    if (!html) { t.classList.add('hidden'); return; }
    t.classList.remove('hidden');
    if (this.cache.tt !== html) { this.cache.tt = html; t.innerHTML = html; }
    t.style.left = `${Math.min(window.innerWidth - 280, x + 18)}px`;
    t.style.top = `${Math.min(window.innerHeight - 140, y + 18)}px`;
  }
}
