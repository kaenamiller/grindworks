// DOM HUD: score, combo, trick energy, bag, contracts, record badge, build-mode panels, recipe book.
import { FLAVORS, ITEMS, BAG_CAP, PHYS } from '../config.js';
import { PIECES, PIECE_ORDER } from '../world/pieces.js';
import { GOALS, RUSH_TOKEN_EVERY } from '../game/stats.js';
import { RECIPES, stokeFactor } from '../game/machines.js';
import { Progression, STARTING_PIECES, ZONE_LABELS, pieceLook, STASH_META } from '../game/progression.js';
import { Shop, BountyBoard, UPGRADES, DECKS, attachShop } from '../game/shop.js';
import { Tutorial, attachTutorial, STEPS } from '../game/tutorial.js';
import * as GhostMod from '../game/ghosts.js';
import { machineLabelInfo } from '../game/machines.js';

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

function cssCol(c) {
  if (typeof c === 'number') return `#${c.toString(16).padStart(6, '0')}`;
  return c || '#8a6a42';
}

function statusText(info) {
  const st = info?.status;
  if (st == null) return '—';
  if (typeof st === 'string') return st;
  return st.label || st.text || st.reason || '—';
}

function starveOf(info) {
  const st = info?.status;
  return (st && typeof st === 'object' && st.starve) || info?.starve || null;
}

function stashBag(m) {
  const bag = m?.items || m?.stash || m?.buf || m?.contents;
  return Array.isArray(bag) ? bag : [];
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

export class HUD {
  constructor() {
    this.el = {
      hud: $('hud'), score: $('score'), shipped: $('shipped'), mode: $('mode-badge'), rec: $('rec'),
      goalList: $('goal-list'), goalsCount: $('goals-count'), goals: $('goals'),
      contracts: $('contract-list') || $('goal-list'),
      combo: $('combo'), comboNames: $('combo-names'), comboScore: $('combo-score'),
      tally: $('tally'), bag: $('bag'), speed: $('speed'), hints: $('hints'), toasts: $('toasts'),
      buildUI: $('build-ui'), hotbar: $('hotbar'), pieceInfo: $('piece-info'), ghostList: $('ghost-list'),
      factoryList: $('factory-list'), crewTabs: $('crew-tabs'), factoryTotals: $('factory-totals'), tooltip: $('tooltip'),
      book: $('recipe-book'), bookBody: $('recipe-book-body'),
      banner: $('unlock-banner'), bannerTitle: $('unlock-banner-title'), bannerName: $('unlock-banner-name'), bannerChips: $('unlock-banner-chips'),
      zoneStamp: $('zone-stamp'),
      cred: $('cred'), credStamp: $('cred-stamp'),
      special: $('special'), specialFill: $('special-fill'), specialLabel: $('special-label'),
      shop: $('skate-shop'), shopBody: $('skate-shop-body'),
      bountyList: $('bounty-list'),
      panelTabs: $('panel-tabs'),
      coach: $('coach'), coachStep: $('coach-step'), coachLine: $('coach-line'), coachKeys: $('coach-keys'), coachWhy: $('coach-why'),
      worldMark: $('world-mark'),
      bagWrap: $('bag-wrap'),
      rush: $('rush-widget'), vhs: $('vhs-rewind'), retake: $('retake-modal'),
    };
    this.cache = {};
    this.flashT = 0;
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
    this.crewTab = 'ghosts';
    this.crewRow = 0;
    this._ghostHandlers = null;
    this._starveSince = new Map();
    this._thru = new Map();
    this._padNow = [];
    this._stickHold = 0;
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
    this.el.crewTabs?.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-crew]')?.dataset?.crew;
      if (tab) this.setCrewTab(tab);
    });
    this.el.shop?.addEventListener('click', (e) => {
      const buy = e.target.closest('[data-buy]');
      const deck = e.target.closest('[data-deck]');
      const g = window.game;
      const shop = g?.shop || this.shop;
      if (buy && shop && g?.stats) {
        const r = shop.buyUpgrade(buy.dataset.buy, g.stats, g);
        if (!r.ok) this.toast(r.reason === 'cred' ? `Need ${r.cost} CRED` : r.reason === 'max' ? 'Maxed' : 'Can\'t buy', 'warn');
        else this.toast(`UPGRADED ${buy.dataset.buy.toUpperCase()}`);
        this.renderShop();
      }
      if (deck && shop && g?.stats) {
        const r = shop.buyDeck(deck.dataset.deck, g.stats, g);
        if (!r.ok) this.toast(r.reason === 'cred' ? `Need ${r.cost} CRED` : 'Can\'t buy', 'warn');
        else this.toast(`DECK: ${deck.dataset.deck.toUpperCase()}`);
        this.renderShop();
      }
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
          window.game?.setMode?.('build');
          this.setMode('build', q.has('pad') ? 'gamepad' : 'keyboard');
          this.setCrewTab(q.has('factory') ? 'factory' : 'ghosts');
          this._seedCrewDemo(window.game);
        }, 400);
      }
    }
  }

  bindProgression(p) { this.progression = p; this.renderContracts(); }
  bindShop(shop, bounties) { this.shop = shop; this.bounties = bounties; if (this.shopOpen) this.renderShop(); }
  bindTutorial(tut) { this.tutorial = tut; this.renderCoach(window.game); }

  show() { this.el.hud.classList.remove('hidden'); }

  set(key, el, html) {
    if (!el) return;
    if (this.cache[key] === html) return;
    this.cache[key] = html;
    el.innerHTML = html;
  }

  buildTally() {
    this.el.tally.innerHTML = Object.entries(FLAVORS)
      .map(([k, f]) => `<span class="chip ${k} zero" id="t-${k}" title="${f.desc}"><span>${f.label}</span><span class="n">0</span></span>`)
      .join('');
    this.tallyEls = {};
    for (const k of Object.keys(FLAVORS)) this.tallyEls[k] = { chip: $(`t-${k}`), n: $(`t-${k}`).querySelector('.n'), v: 0 };
  }

  setMode(mode, device) {
    const pad = device === 'gamepad';
    const html = mode === 'build'
      ? `BUILD MODE <small>${pad ? 'SELECT' : 'TAB'} → skate</small>`
      : `SKATE MODE <small>${pad ? 'SELECT' : 'TAB'} → build</small>`;
    this.el.mode.classList.toggle('build', mode === 'build');
    this.set('mode', this.el.mode, html);
    this.el.buildUI.classList.toggle('hidden', mode !== 'build');
    this.el.combo.style.display = mode === 'build' ? 'none' : '';
    this.el.tally.style.display = mode === 'build' ? 'none' : '';
    this.el.speed.style.display = mode === 'build' ? 'none' : '';
    if (this.el.special) this.el.special.classList.toggle('hidden', mode === 'build');
    if (mode !== 'build') this.tooltip(null);
  }

  hints(mode, device, ctx = {}) {
    const pad = device === 'gamepad';
    const sk = this._skater;
    let ctxLine = '';
    if (mode === 'skate' && sk) {
      if (sk.wall) ctxLine = pad ? `<span class="ctx"><b>A</b> wallie · steer off the wall to drop</span>` : `<span class="ctx"><b>SPACE</b> wallie · steer away to exit</span>`;
      else if (sk.plant) ctxLine = `<span class="ctx">WALLPLANT</span>`;
      else if (sk.revert) ctxLine = pad ? `<span class="ctx">REVERT · tap <b>RT</b> again for a manual</span>` : `<span class="ctx">REVERT · tap <b>SHIFT</b> again for a manual</span>`;
      else if (sk.mode === 'air') ctxLine = pad
        ? `<span class="ctx">hold <b>Y</b> wallride · <b>A</b> wallplant · tap <b>RT</b> to revert</span>`
        : `<span class="ctx">hold <b>L</b> wallride · <b>SPACE</b> wallplant · tap <b>SHIFT</b> to revert</span>`;
      else if (sk.lip) ctxLine = pad ? `<span class="ctx"><b>LS</b> up/down balance · <b>A</b> drop in</span>` : `<span class="ctx"><b>W/S</b> balance · <b>SPACE</b> drop in</span>`;
      else if (sk.mode === 'grind') ctxLine = pad ? `<span class="ctx"><b>LS</b> balance · <b>A</b> ollie off</span>` : `<span class="ctx"><b>A/D</b> balance · <b>SPACE</b> ollie off</span>`;
      else if (sk.manual) ctxLine = pad ? `<span class="ctx"><b>LS</b> Y balance · <b>A</b> ollie out</span>` : `<span class="ctx"><b>W/S</b> balance · <b>SPACE</b> ollie out</span>`;
      else if (sk.special?.ready) ctxLine = pad
        ? `<span class="ctx">SPECIAL · double-tap stick, then flip / grab / grind</span>`
        : `<span class="ctx">SPECIAL · double-tap a direction, then <b>J</b> / <b>K</b> / <b>L</b></span>`;
    }
    let h;
    if (mode === 'skate') {
      h = pad
        ? `${ctxLine}<b>A</b> ollie <b>X</b> flip <b>B</b> grab <b>Y</b> grind <b>RT</b> manual<br><b>START</b> ${ctx.recording ? 'close loop · <b>LB</b> rewind · <b>LT</b> cancel' : 'record'} <b>SELECT</b> build · <b>LS</b> rush${ctx.rushTokens ? ` (${ctx.rushTokens})` : ''}`
        : `${ctxLine}<b>SPACE</b> ollie <b>J</b> flip <b>K</b> grab <b>L</b> grind <b>SHIFT</b> manual<br><b>R</b> ${ctx.recording ? 'close loop · <b>Z</b> rewind · <b>T</b> retry · <b>C</b> cancel' : 'record · <b>T</b> respawn'} · <b>F</b> rush${ctx.rushTokens ? ` (${ctx.rushTokens})` : ''} · <b>TAB</b> build · <b>B</b> recipes · <b>G</b> shop · <b>ESC</b> menu`;
    } else {
      const sm = (ctx.snapMode || 'smart').toUpperCase();
      const deg = ctx.snapDeg != null ? `${ctx.snapDeg}°` : '0°';
      const snapCtx = `<span class="ctx">SNAP: ${sm} · ${deg}</span>`;
      h = pad
        ? `${snapCtx}stick move · <b>A</b> place <b>B</b> delete <b>Y</b> rotate <b>LB/RB</b> piece · <b>LS</b> skate/factory · <b>SELECT</b> skate`
        : `${snapCtx}<b>LMB</b> place (drag rails) <b>RMB</b> delete <b>R</b> rotate · <b>V</b> snap · <b>ALT</b> free · <b>C</b> skate/factory · <b>F</b> filter · <b>U</b>/<b>Ctrl+Z</b> undo<br><b>WASD</b> pan <b>Q/E</b> turn <b>WHEEL</b> zoom (<b>Shift+Wheel</b> fine angle) · <b>B</b> recipes · <b>TAB</b> skate`;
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
    const score = skater.score || 0;
    if (this._scoreTarget != null && score > this._scoreTarget) retrigger(this.el.score, 'roll-bump');
    this._scoreTarget = score;
    rollToward(this._scoreRoll, score, dt);
    this.set('score', this.el.score, Math.round(this._scoreRoll.shown).toLocaleString());
    const cred = stats.cred || 0;
    if (this.el.cred) {
      rollToward(this._credRoll, cred, dt);
      this.set('cred', this.el.cred, Math.round(this._credRoll.shown).toLocaleString());
      if (this._cred == null) this._cred = cred;
      else if (cred > this._cred) { this.stampCred(cred - this._cred); retrigger(this.el.cred, 'roll-bump'); }
      this._cred = cred;
    }
    const sh = stats.shipped;
    const rate = stats.rate();
    const shown = SHIP_SHOW.filter((it) => (sh[it] || 0) > 0 || ['ingot', 'plate', 'gear'].includes(it));
    this.set('shipped', this.el.shipped,
      shown.map((it) => `<span class="it"><span class="dot" style="background:${ITEMS[it].css}"></span>${sh[it] || 0}</span>`).join('') +
      `<span class="rate">⇢ ${rate.toFixed(0)}/min</span>`);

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
        this.set('cs', this.el.comboScore, `${c.points.toLocaleString()} <span class="x">× ${Math.max(1, c.mult)}</span>`);
      } else {
        this._setHeldChip(null);
        this._comboPts = 0;
        if (this.comboHold !== undefined) {
          this.comboHold += state.dt;
          if (this.comboHold > 1.6) { this.clearTrickChips(); this.set('cs', this.el.comboScore, ''); this.comboHold = undefined; }
        }
      }
    }
    const sf = stokeFactor(actor.mult);
    for (const [k, t] of Object.entries(this.tallyEls)) {
      const v = actor.tally[k];
      if (v !== t.v) {
        if (v > t.v) { t.chip.classList.add('bump'); setTimeout(() => t.chip.classList.remove('bump'), 120); }
        t.v = v;
        t.n.textContent = v > 0 && sf > 1 ? `${v}×${sf.toFixed(2).replace(/0$/, '')}` : `${v}`;
        t.chip.classList.toggle('zero', v === 0);
      }
    }
    const cap = actor.bagCap ?? BAG_CAP;
    const bagKey = `${cap}|${actor.bag.join(',')}`;
    if (this.cache.bag !== bagKey) {
      this.cache.bag = bagKey;
      let h = '';
      for (let i = 0; i < cap; i++) {
        const it = actor.bag[i];
        h += it ? `<div class="slot" style="background:${ITEMS[it]?.css || '#888'}">${it.slice(0, 3).toUpperCase()}</div>` : '<div class="slot"></div>';
      }
      this.el.bag.innerHTML = h;
      this._bagQuietT = 0;
      if (this.el.bagWrap) { this.el.bagWrap.classList.remove('bag-quiet'); retrigger(this.el.bagWrap, 'bag-flash'); }
    }
    this._bagQuietT += dt;
    this.el.bagWrap?.classList.toggle('bag-quiet', mode === 'skate' && this._bagQuietT > 2.5);
    if (this.el.hints) {
      const moving = (skater.speed || 0) > 4 || !!c?.active;
      const hasCtx = (this.cache.hints || '').includes('class="ctx"');
      this.el.hints.classList.toggle('tuck', mode === 'skate' && moving && !hasCtx);
    }
    const ch = document.getElementById('charge');
    const cf = skater.charging ? skater.charge / PHYS.chargeTime : 0;
    ch.classList.toggle('on', skater.charging && mode === 'skate');
    ch.classList.toggle('full', cf >= 0.999);
    document.getElementById('charge-fill').style.width = `${Math.min(100, cf * 100)}%`;
    const bal = document.getElementById('balance');
    const bOn = mode === 'skate' && skater.balance.active && (skater.mode === 'grind' || skater.manual);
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

    const spec = skater.special;
    if (this.el.special) {
      const on = mode === 'skate' && spec && typeof spec.value === 'number';
      const armed = on && skater.hasSpecialInput?.();
      this.el.special.classList.toggle('hidden', !on);
      this.el.special.classList.toggle('ready', !!spec?.ready);
      this.el.special.classList.toggle('armed', !!armed);
      if (on && this.el.specialFill) this.el.specialFill.style.width = `${Math.min(100, spec.value * 100)}%`;
      const label = this.el.specialLabel || this.el.special.querySelector('span');
      if (label) label.textContent = armed ? 'GO' : spec?.ready ? 'DOUBLE TAP' : 'SPECIAL';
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
      const time = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      const pad = state.device === 'gamepad';
      const keys = `<small>${pad ? 'LB' : 'Z'} rewind (${recorder.rewindsLeft ?? 0}) · T retry</small>`;
      const rg = recorder.retakeId != null ? g?.ghosts?.find((x) => x.id === recorder.retakeId) : null;
      this.el.rec.classList.toggle('retake', !!rg);
      let line;
      if (rg) {
        const now = recorder.peakMult ?? 1;
        const lead = now > (rg.peakMult ?? 1) ? ' ★' : '';
        line = `${can ? '●' : '<span class="blink">●</span>'} RETAKE ${rg.name} · Old ×${rg.peakMult ?? 1} vs Now ×${now}${lead} · ${time}${can ? ` — ${pad ? 'START' : 'R'} to close` : ` (${d.toFixed(0)}m)`} · ${keys}`;
      } else {
        line = can
          ? `● ${time} — PRESS ${pad ? 'START' : 'R'} TO CLOSE THE LOOP · ${keys}`
          : `<span class="blink">●</span> REC ${time} — loop back to the ring (${d.toFixed(0)}m) · ${keys}`;
      }
      this.set('rec', this.el.rec, line);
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

  /** Render the combo as cutout sticker chips; only newly appended chips get the pop-in class. */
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
      const bars = (c.parts || []).map((p) => `
        <div class="cbar-wrap"><span>${p.label} <b>${Math.min(p.have, p.need)}/${p.need}</b></span>
        <div class="cbar"><div style="width:${Math.round((p.frac || 0) * 100)}%"></div></div></div>`).join('');
      return `<div class="contract ${c.complete ? 'done' : ''} ${c.legend ? 'legend' : ''}">
        <div class="ctitle">${c.title}</div>
        <div class="cdesc">${c.text}</div>
        ${bars || `<div class="cbar"><div style="width:${pct}%"></div></div>`}
        <div class="rew">${chips}</div>
      </div>`;
    }).join('');
    this.set('contracts', list, html);
    if (this.progression) {
      const t = this.progression.sandbox ? '∞' : this.progression.tier;
      this.set('gc', this.el.goalsCount, this.progression.legend ? 'LEGEND' : `T${t}`);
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
    const ups = Object.entries(UPGRADES).map(([id, u], i) => {
      const lv = shop.levels[id] || 0;
      const max = lv >= u.values.length - 1;
      const cost = max ? 'MAX' : `${u.costs[lv]} CRED`;
      const val = u.values[lv];
      return `<article class="bk-card shop-card" data-focus="${i}" data-buy="${id}">
        <header><span class="tape"></span><h3>${u.name}</h3><span class="stamp open">Lv ${lv}/${u.values.length - 1}</span></header>
        <p class="bk-en">${u.blurb} · now <b>${val}</b></p>
        <button type="button" class="shop-buy" data-buy="${id}" ${max ? 'disabled' : ''}>${max ? 'MAXED' : `BUY ${cost}`}</button>
      </article>`;
    }).join('');
    const deckBase = Object.keys(UPGRADES).length;
    const decks = DECKS.map((d, i) => {
      const owned = shop.ownedDecks.has(d.id);
      const on = shop.deck === d.id;
      const label = on ? 'EQUIPPED' : owned ? 'EQUIP' : `${d.cost} CRED`;
      return `<button type="button" class="deck-tile ${on ? 'on' : ''} ${owned ? 'owned' : ''}" data-deck="${d.id}" data-focus="${deckBase + i}">
        <span class="deck-swatch" style="background:${d.swatch || '#634832'}"></span>
        <b>${d.name}</b><small>${d.blurb}</small><span>${label}</span>
      </button>`;
    }).join('');
    this.el.shopBody.innerHTML = `
      <div class="bk-intro"><span class="hazard"></span> SKATE SHOP <span class="hazard"></span>
        <small>${this._uiDevice === 'gamepad' ? 'A buy · B close · D-pad move' : 'G to close'} · ${cred} CRED in the till</small></div>
      <div class="bk-grid">${ups}</div>
      <h3 class="shop-decks-h">DECK GRAPHICS</h3>
      <div class="deck-row">${decks}</div>`;
    this._applyShopFocus();
  }

  renderBounties(stats) {
    const list = this.el.bountyList;
    if (!list || !this.bounties) return;
    const rows = this.bounties.view(stats, this.progression || window.game?.progression);
    const html = rows.map((b) => `
      <div class="contract bounty">
        <div class="ctitle">${b.title} <span class="pay">+${b.pay} CRED</span></div>
        <div class="cdesc">${b.text}</div>
        <div class="cbar-wrap"><span>${Math.min(b.have, b.need)}/${b.need}</span>
        <div class="cbar"><div style="width:${Math.round(b.frac * 100)}%"></div></div></div>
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
    const pad = this._uiDevice === 'gamepad';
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
    const pageHint = pad ? ` · LB/RB page ${this.bookPage + 1}/${pages} · B close` : ' · B to close · stencil the line, feed the gates';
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
    const start = document.getElementById('start-btn');
    if (!ui.pad) {
      start?.classList.remove('pad-focus');
      return;
    }
    const title = document.getElementById('title');
    const onTitle = title && !title.classList.contains('hidden');
    if (onTitle) {
      start?.classList.add('pad-focus');
      return;
    }
    start?.classList.remove('pad-focus');

    if (ui.edge(11)) this.toggleGoals();

    if (g?.paused) {
      this._navMenu(ui);
      return;
    }
    if (this.shopOpen) {
      const n = Object.keys(UPGRADES).length + DECKS.length;
      if (ui.dx || ui.dy) {
        const cols = 3;
        if (ui.dx) this.shopFocus = (this.shopFocus + ui.dx + n) % n;
        if (ui.dy) this.shopFocus = (this.shopFocus + ui.dy * cols + n) % n;
        this._applyShopFocus();
      }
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
    this._crewPad(ui, g);
    if (g?.mode === 'build') return;
    if (ui.edge(4) || ui.edge(5)) {
      this.sideTab = this.sideTab === 'bounties' ? 'contracts' : 'bounties';
      this.el.goals?.classList.toggle('show-bounties', this.sideTab === 'bounties');
      this.el.panelTabs?.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.sideTab));
    }
  }

  _navMenu(ui) {
    const buttons = [...document.querySelectorAll('#menu button[data-act]')];
    if (!buttons.length) return;
    if (ui.dy) this.menuFocus = (this.menuFocus + ui.dy + buttons.length) % buttons.length;
    buttons.forEach((b, i) => b.classList.toggle('pad-focus', i === this.menuFocus));
    if (ui.edge(0)) buttons[this.menuFocus]?.click();
    if (ui.edge(1)) window.game?.toggleMenu?.(false);
  }

  _navKeys(e) {
    const n = Object.keys(UPGRADES).length + DECKS.length;
    if (e.code === 'ArrowRight' || e.code === 'ArrowDown') {
      e.preventDefault(); this.shopFocus = (this.shopFocus + 1) % n; this._applyShopFocus(); return true;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') {
      e.preventDefault(); this.shopFocus = (this.shopFocus - 1 + n) % n; this._applyShopFocus(); return true;
    }
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this._activateShop(); return true; }
    return false;
  }

  _navBookKeys(e) {
    if (e.code === 'ArrowLeft' || e.code === 'PageUp') { e.preventDefault(); this.bookPage--; this.renderBook(); return true; }
    if (e.code === 'ArrowRight' || e.code === 'PageDown') { e.preventDefault(); this.bookPage++; this.renderBook(); return true; }
    return false;
  }

  _applyShopFocus() {
    const els = [...(this.el.shopBody?.querySelectorAll('[data-focus]') || [])];
    els.forEach((el) => el.classList.toggle('pad-focus', Number(el.dataset.focus) === this.shopFocus));
  }

  _activateShop() {
    const el = this.el.shopBody?.querySelector(`[data-focus="${this.shopFocus}"]`);
    const g = window.game;
    const shop = g?.shop || this.shop;
    if (!el || !shop || !g?.stats) return;
    if (el.dataset.buy) {
      const r = shop.buyUpgrade(el.dataset.buy, g.stats, g);
      if (!r.ok) this.toast(r.reason === 'cred' ? `Need ${r.cost} CRED` : r.reason === 'max' ? 'Maxed' : 'Can\'t buy', 'warn');
      else this.toast(`UPGRADED ${el.dataset.buy.toUpperCase()}`);
      this.renderShop();
    }
    if (el.dataset.deck) {
      const r = shop.buyDeck(el.dataset.deck, g.stats, g);
      if (!r.ok) this.toast(r.reason === 'cred' ? `Need ${r.cost} CRED` : 'Can\'t buy', 'warn');
      else this.toast(`DECK: ${el.dataset.deck.toUpperCase()}`);
      this.renderShop();
    }
  }

  renderCoach(game) {
    const tut = game?.tutorial || this.tutorial;
    const step = tut?.current?.();
    const card = this.el.coach;
    const mark = this.el.worldMark;
    if (!card) return;
    if (!step) {
      card.classList.add('hidden');
      mark?.classList.add('hidden');
      this.el.goals?.classList.remove('coach-point');
      this.el.cred?.parentElement?.classList.remove('coach-point');
      return;
    }
    const pad = this._uiDevice === 'gamepad' || game?.input?.lastDevice === 'gamepad';
    const n = (tut.step || 0) + 1;
    this.set('cstep', this.el.coachStep, `${n} / ${STEPS.length}`);
    this.set('cline', this.el.coachLine, step.title);
    this.set('ckeys', this.el.coachKeys, pad ? step.pad : step.kb);
    const why = tut.detail?.(step) || '';
    this.set('cwhy', this.el.coachWhy, why);
    this.el.coachWhy?.classList.toggle('hidden', !why);
    card.classList.remove('hidden');
    this.el.goals?.classList.toggle('coach-point', step.hud === 'goals');
    this.el.cred?.parentElement?.classList.toggle('coach-point', step.hud === 'cred');
    const pos = tut.worldTarget?.(game);
    const scr = pos && tut.project?.(game, pos);
    if (mark) {
      if (scr?.visible) {
        mark.classList.remove('hidden');
        mark.style.left = `${scr.x}px`;
        mark.style.top = `${scr.y}px`;
      } else mark.classList.add('hidden');
    }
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
        <div class="retake-keys">SPACE / A keep new · ESC / B keep old</div>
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
      html = `⚡ RUSH ×${tokens} <b>[F]</b>`;
    } else {
      const prog = Math.min(RUSH_TOKEN_EVERY, Math.floor(stats.rushProgress || 0));
      html = `⚡ ${prog}/${RUSH_TOKEN_EVERY}`;
    }
    el.classList.toggle('active', active);
    el.classList.toggle('ready', !active && tokens > 0);
    el.classList.toggle('empty', !active && tokens <= 0);
    el.title = active ? 'Freight Rush running — ship goods!' : tokens > 0 ? 'Trigger a Freight Rush (F)' : `Ship ${RUSH_TOKEN_EVERY} goods or clear a bounty to earn a Rush token`;
    this.set('rush', el, html);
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
        <button class="cat ${cat === 'factory' ? 'on' : ''}" data-cat="factory">FACTORY</button>
        <span class="cat-hint">C / LS click</span>
      </div>`;
      const items = tools.map((t, i) => {
        const def = pieceLook(t);
        const name = def ? def.name : 'Delete';
        const col = def ? cssCol(def.color) : '#c45a3a';
        const lk = !!locked[t];
        const why = lockWhy[t] || '';
        const k = t === 'delete' ? 'X' : String(i + 1);
        return `<div class="tool ${t === 'delete' ? 'del' : ''} ${lk ? 'locked' : ''}" data-tool="${t}" title="${lk ? name + ' — 🔒 ' + why : name}">
          <span class="k">${k}</span><span class="sw" style="background:${col}"></span>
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
    info += '<div class="pi-keys"><b>V</b> snap · <b>ALT</b> free · <b>R</b> rotate 15° · <b>F</b> filter crate · <b>U</b> / <b>Ctrl+Z</b> undo</div>';
    this.set('pinfo', this.el.pieceInfo, info);
  }

  setCrewTab(tab) {
    this.crewTab = tab === 'factory' ? 'factory' : 'ghosts';
    this.el.ghostList?.classList.toggle('hidden', this.crewTab !== 'ghosts');
    this.el.factoryList?.classList.toggle('hidden', this.crewTab !== 'factory');
    this.el.factoryTotals?.classList.toggle('hidden', this.crewTab !== 'factory');
    this.el.crewTabs?.querySelectorAll('[data-crew]').forEach((b) => b.classList.toggle('on', b.dataset.crew === this.crewTab));
    this._markCrewRow();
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
    this._demoGhosts = [
      { id: 1, name: 'Beat', color: 0xc45a8a, duration: 8.4, offset: 0, enabled: true, broken: -1, glitch: 0, peakMult: 4, itemsPerMin: 3.2, actor: { shippedTotal: 12 } },
      { id: 2, name: 'Gum', color: 0x3a9aab, duration: 8.4, offset: 0.5, enabled: true, broken: -1, glitch: 0, peakMult: 2, itemsPerMin: 1.1, actor: { shippedTotal: 4 } },
    ];
    const list = (g.ghosts && g.ghosts.length) ? g.ghosts : this._demoGhosts;
    this.ghostPanel(list, { del: (id) => g.deleteGhost?.(id), focus: (id) => g.focusGhost?.(id) });
  }

  _conflicts(ghosts) {
    try { return GhostMod['ghostConflicts']?.(ghosts) || []; }
    catch { return []; }
  }

  _wrapOffset(g, t) {
    const dur = Math.max(0.01, g.duration || 1);
    let v = Number(t);
    if (!Number.isFinite(v)) v = 0;
    v = ((v % dur) + dur) % dur;
    g.offset = v;
    return v;
  }

  _ghostChanged() {
    window.game?.onGhostsChanged?.();
  }

  _crewBusy() {
    const root = this.el.ghostList;
    if (!root) return false;
    const ae = document.activeElement;
    if (ae && root.contains(ae)) return true;
    if (root.querySelector('input[type="range"]:active, input:focus, button:focus, button:active')) return true;
    return false;
  }

  _clampCrewRow(n) {
    if (!n || n < 1) { this.crewRow = 0; return; }
    this.crewRow = Math.max(0, Math.min(this.crewRow | 0, n - 1));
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

  ghostPanel(ghosts, handlers) {
    this._ghostHandlers = handlers || this._ghostHandlers;
    const list = (ghosts && ghosts.length) ? ghosts : (this._demoGhosts || []);
    const h = this._ghostHandlers || {};
    this._clampCrewRow(list.length);
    const conflicts = this._conflicts(list);
    const hit = new Set();
    for (const c of conflicts) { if (c.a != null) hit.add(c.a); if (c.b != null) hit.add(c.b); }
    this._conflictIds = hit;
    this._renderFactory(window.game);
    this.el.ghostList?.classList.toggle('hidden', this.crewTab !== 'ghosts');
    this.el.factoryList?.classList.toggle('hidden', this.crewTab !== 'factory');
    this.el.factoryTotals?.classList.toggle('hidden', this.crewTab !== 'factory');
    this.el.crewTabs?.querySelectorAll('[data-crew]').forEach((b) => b.classList.toggle('on', b.dataset.crew === this.crewTab));
    const busy = this._crewBusy();
    const domIds = [...(this.el.ghostList?.querySelectorAll('.ghost-row') || [])].map((r) => r.dataset.id).join(',');
    const nowIds = list.map((g) => String(g.id)).join(',');
    if (busy && domIds === nowIds) {
      this.el.ghostList.querySelectorAll('.ghost-row').forEach((row) => {
        const g = list.find((x) => String(x.id) === row.dataset.id);
        if (!g) return;
        const lab = row.querySelector('.off-val');
        if (lab) lab.textContent = `${(g.offset || 0).toFixed(2)}s`;
        const slider = row.querySelector('input[data-act="offset"]');
        if (slider && document.activeElement !== slider) slider.value = String(g.offset || 0);
      });
      this._markCrewRow();
      return;
    }
    const diagOf = (g) => {
      try { return g.diagnostic?.() || { status: 'ok', label: `OK · ×${g.peakMult ?? 1}` }; }
      catch { return { status: 'ok', label: `OK · ×${g.peakMult ?? 1}` }; }
    };
    const cloneOf = (g) => h.cloneInfo?.(g) || { max: window.game?.maxClonesPerGhost ?? 0, count: 0, cost: 60, cred: 0 };
    const diags = new Map(list.map((g) => [g.id, diagOf(g)]));
    const clones = new Map(list.map((g) => [g.id, cloneOf(g)]));
    const key = `${this.crewTab}|` + list.map((g) => {
      const c = clones.get(g.id);
      return `${g.id}:${g.broken}:${g.enabled !== false}:${(g.offset || 0).toFixed(2)}:${g.glitch > 0}:${g.actor?.shippedTotal}:${Math.floor(g.itemsPerMin || 0)}:${hit.has(g.id) ? 1 : 0}:${diags.get(g.id).status}:${diags.get(g.id).label}:${c.max}:${c.count}:${c.cred >= c.cost}:${!!g.pacerMode}`;
    }).join('|');
    if (this.cache.ghosts === key) {
      this._markCrewRow();
      return;
    }
    this.cache.ghosts = key;
    if (!this.el.ghostList) return;
    if (!list.length) {
      this.el.ghostList.innerHTML = '<div class="ghost-empty">No ghosts yet. In skate mode press <b>R</b>, skate a loop through your machines, and press <b>R</b> again back at the start ring. Your run becomes a worker that loops forever.</div>';
      this._clampCrewRow(0);
      return;
    }
    this.el.ghostList.innerHTML = list.map((g, i) => {
      const on = g.enabled !== false;
      const dur = g.duration || 1;
      const off = g.offset || 0;
      const conflict = hit.has(g.id);
      const dg = diags.get(g.id);
      const short = { ok: dg.label, broken: 'BROKEN', off: 'PAUSED', jammed: 'BAG JAMMED', idle: 'NO CONTACT' }[dg.status] || dg.label;
      const ci = clones.get(g.id);
      const cloneBtn = ci.max === 0
        ? `<button type="button" data-act="clone" class="clone locked" title="Unlock Shift Cloning in the Skate Shop (G)">🔒 CLONE</button>`
        : ci.count >= ci.max
          ? `<button type="button" data-act="clone" class="clone" disabled title="Clone cap reached (${ci.count}/${ci.max})">MAX</button>`
          : `<button type="button" data-act="clone" class="clone ${ci.cred >= ci.cost ? '' : 'poor'}" title="Clone this shift half a loop apart (${ci.count}/${ci.max})">CLONE ${ci.cost}¢</button>`;
      return `<div class="ghost-row ${g.broken >= 0 ? 'broken' : ''} ${on ? '' : 'off'} ${conflict ? 'conflict' : ''} ${i === this.crewRow ? 'pad-focus' : ''}" data-id="${g.id}" data-i="${i}">
        <span class="sw" style="background:${cssCol(g.color)}"></span>
        <span class="nm">${g.name}${g.broken >= 0 ? ' — LINE BROKEN' : g.glitch > 0 ? ' — GLITCHED' : ''}${conflict ? ' <span class="badge-conflict">CLASH</span>' : ''} <span class="diag diag-${dg.status}" title="${dg.label}">${short}</span></span>
        <span class="acts">
          <button type="button" data-act="enable" aria-pressed="${on}">${on ? 'ON' : 'OFF'}</button>
          <button type="button" data-act="focus">FIND</button>
          <button type="button" data-act="del">✕</button>
        </span>
        <span class="acts2">
          <button type="button" data-act="retake" class="retake" title="Re-skate this line against its pacer">RETAKE</button>
          ${cloneBtn}
        </span>
        <span class="meta">${dur.toFixed(1)}s loop · stoke ×${g.peakMult ?? 1} · ${(g.itemsPerMin || 0).toFixed(1)}/min · ${g.actor?.shippedTotal || 0} shipped</span>
        <span class="phase">
          <button type="button" data-act="nudge" data-d="-0.25">−</button>
          <input type="range" min="0" max="${dur}" step="0.05" value="${off}" data-act="offset" />
          <button type="button" data-act="nudge" data-d="0.25">+</button>
          <span class="off-val">${off.toFixed(2)}s</span>
          <button type="button" data-act="autofix">AUTO</button>
        </span>
      </div>`;
    }).join('');
    this.el.ghostList.querySelectorAll('button, input').forEach((b) => {
      const row = b.closest('.ghost-row');
      const id = Number(row?.dataset.id);
      const g = list.find((x) => x.id === id);
      if (!g) return;
      const go = (ev) => {
        ev.stopPropagation();
        this.crewRow = Number(row.dataset.i) || 0;
        const act = b.dataset.act;
        if (act === 'enable') {
          g.enabled = g.enabled === false;
          this._ghostChanged();
          this.cache.ghosts = '';
          this.ghostPanel(list, h);
        } else if (act === 'nudge') {
          this._wrapOffset(g, (g.offset || 0) + Number(b.dataset.d));
          this._ghostChanged();
          this.cache.ghosts = '';
          this.ghostPanel(list, h);
        } else if (act === 'autofix') {
          const next = GhostMod['suggestOffset']?.(list, id);
          if (next != null) this._wrapOffset(g, next);
          this._ghostChanged();
          this.cache.ghosts = '';
          this.ghostPanel(list, h);
        } else if (act === 'focus') h.focus?.(id);
        else if (act === 'retake') h.retake?.(id);
        else if (act === 'clone') {
          if ((window.game?.maxClonesPerGhost ?? 0) === 0) { this.toast('Unlock Shift Cloning in the Skate Shop (G)', 'info'); return; }
          h.clone?.(id);
          this.cache.ghosts = '';
        }
        else if (act === 'del') {
          h.del?.(id);
          this._ghostChanged();
          this.cache.ghosts = '';
          this._clampCrewRow(Math.max(0, list.length - 1));
        }
      };
      if (b.tagName === 'INPUT') {
        b.addEventListener('input', (ev) => {
          ev.stopPropagation();
          this._wrapOffset(g, b.value);
          const lab = row.querySelector('.off-val');
          if (lab) lab.textContent = `${(g.offset || 0).toFixed(2)}s`;
        });
        b.addEventListener('change', (ev) => { ev.stopPropagation(); this._ghostChanged(); });
      } else b.addEventListener('click', go);
    });
  }

  _markCrewRow() {
    this.el.ghostList?.querySelectorAll('.ghost-row').forEach((el, i) => el.classList.toggle('pad-focus', i === this.crewRow && this.crewTab === 'ghosts'));
    this.el.factoryList?.querySelectorAll('.factory-row').forEach((el, i) => el.classList.toggle('pad-focus', i === this.crewRow && this.crewTab === 'factory'));
  }

  _renderFactory(game) {
    if (!this.el.factoryList) return;
    const world = game?.world;
    const stats = game?.stats;
    const now = stats?.now ?? game?.time ?? 0;
    const rows = [];
    if (world?.pieces) {
      for (const p of world.pieces.values()) {
        const m = p.machine;
        if (!m || m.kind === 'ship') continue;
        const info = machineLabelInfo?.(m) || {};
        let starve = starveOf(info);
        const st = statusText(info);
        const starving = !!(starve || /need/i.test(st) || /full/i.test(st));
        if (starving) {
          if (!this._starveSince.has(p.id)) this._starveSince.set(p.id, now);
        } else this._starveSince.delete(p.id);
        const seconds = starve?.seconds ?? (starving ? Math.max(0, now - (this._starveSince.get(p.id) || now)) : 0);
        if (!starve && starving) {
          starve = { kind: /full/i.test(st) ? 'output' : /energy/i.test(st) ? 'energy' : 'input', seconds };
        }
        const rpm = this._sampleThru(p.id, m.made || 0, now);
        const def = p.def || pieceLook(p.type) || STASH_META;
        rows.push({ p, m, info, st, starve, seconds, rpm, def, stash: m.kind === 'stash' || p.type === 'stash' });
      }
    }
    rows.sort((a, b) => (b.seconds || 0) - (a.seconds || 0));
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
      this.el.factoryTotals.innerHTML = `<b>LINE</b> ${shipMin.toFixed(1)} shipped/min · ${credMin.toFixed(0)} CRED/min`;
    }
    const fkey = rows.map((r) => `${r.p.id}:${r.st}:${Math.floor(r.seconds)}:${r.m.made}:${Math.round(r.rpm)}:${stashBag(r.m).join(',')}`).join('|');
    if (this.cache.factory === fkey) { this._markCrewRow(); return; }
    this.cache.factory = fkey;
    this._factoryRows = rows;
    if (this.crewTab === 'factory') this._clampCrewRow(rows.length);
    if (!rows.length) {
      this.el.factoryList.innerHTML = '<div class="ghost-empty">No machines on the floor yet.</div>';
      return;
    }
    this.el.factoryList.innerHTML = rows.map((r, i) => {
      const bag = stashBag(r.m);
      const starveTxt = r.starve
        ? `STARVE ${r.starve.kind || ''}${r.starve.items ? ' ' + r.starve.items.join('+').toUpperCase() : ''}${r.starve.flavors ? ' ' + r.starve.flavors.join('+').toUpperCase() : ''} ${Math.round(r.seconds)}s`
        : r.st;
      const extra = r.stash ? ` · ${bag.length ? bag.map((x) => x.toUpperCase()).join(' ') : 'empty'} (${bag.length}/24)` : ` · ${r.m.made || 0} made · ${r.rpm.toFixed(1)}/min`;
      return `<div class="factory-row ${r.seconds > 0 ? 'starved' : ''} ${i === this.crewRow ? 'pad-focus' : ''}" data-i="${i}" data-pid="${r.p.id}">
        <span class="sw" style="background:${cssCol(r.def.color)}"></span>
        <span class="nm">${r.def.name || r.p.type}</span>
        <span class="st">${starveTxt}</span>
        <span class="meta">${r.st}${extra}</span>
      </div>`;
    }).join('');
    this.el.factoryList.querySelectorAll('.factory-row').forEach((el) => {
      el.addEventListener('click', () => {
        this.crewRow = Number(el.dataset.i) || 0;
        const row = rows[this.crewRow];
        const p = row?.p;
        if (p) window.game?.build && (window.game.build.target.set(p.cx, 0, p.cz));
        this._markCrewRow();
      });
    });
  }

  _crewPad(ui, g) {
    if (g?.mode !== 'build' || this.shopOpen || this.bookOpen) return;
    if (ui.edge(6)) this.setCrewTab(this.crewTab === 'ghosts' ? 'factory' : 'ghosts');
    const ghosts = g?.ghosts || [];
    const n = this.crewTab === 'ghosts' ? ghosts.length : (this._factoryRows?.length || 0);
    this._clampCrewRow(n);
    if (!n) return;
    if (ui.now?.[12] && !ui.prev?.[12]) this.crewRow = (this.crewRow - 1 + n) % n;
    else if (ui.now?.[13] && !ui.prev?.[13]) this.crewRow = (this.crewRow + 1 + n) % n;
    this._markCrewRow();
    if (this.crewTab === 'factory') {
      if (ui.edge(9)) {
        const p = this._factoryRows?.[this.crewRow]?.p;
        if (p && g.build) g.build.target.set(p.cx, 0, p.cz);
      }
      return;
    }
    const gh = ghosts[this.crewRow];
    if (!gh) return;
    if (ui.now?.[14] && !ui.prev?.[14]) { this._wrapOffset(gh, (gh.offset || 0) - 0.25); this._ghostChanged(); this.cache.ghosts = ''; this.ghostPanel(ghosts, this._ghostHandlers); }
    if (ui.now?.[15] && !ui.prev?.[15]) { this._wrapOffset(gh, (gh.offset || 0) + 0.25); this._ghostChanged(); this.cache.ghosts = ''; this.ghostPanel(ghosts, this._ghostHandlers); }
    if (ui.edge(2)) { gh.enabled = gh.enabled === false; this._ghostChanged(); this.cache.ghosts = ''; this.ghostPanel(ghosts, this._ghostHandlers); }
    if (ui.edge(9)) this._ghostHandlers?.focus?.(gh.id);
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
