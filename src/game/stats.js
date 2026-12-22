// Factory-wide counters + THPS-style goal list (kept as a shim until main.js is rewired to contracts).
import { ITEMS } from '../config.js';
import { stokeFactor } from './machines.js';
import { SCRAP_SITES, SCRAP_SITE_ZONE } from '../world/map.js';

export const RUSH_DURATION = 75, RUSH_JACKPOT = 150, RUSH_TOKENS_MAX = 3, RUSH_TOKEN_EVERY = 12;
export const SKYLINE_CRED = 50; // Skyline Spine Transfer landmark bonus
const idleRush = () => ({ active: false, timeLeft: 0, duration: RUSH_DURATION, shipped: 0, target: 10, bonusPaid: false });

const ZERO_ITEMS = () => ({
  ore: 0, scrap: 0, copper: 0, carbon: 0, resin: 0, ingot: 0, plate: 0, gear: 0,
  steel: 0, wire: 0, bearing: 0, motor: 0, truck: 0,
});

export class Stats {
  constructor() {
    this.reset();
  }
  reset() {
    this.mined = 0;
    this.minedItems = ZERO_ITEMS();
    this.scavenged = 0;
    this.crafted = ZERO_ITEMS();
    this.shipped = ZERO_ITEMS();
    this.tricks = {};
    this.trickPieces = {};
    this.grindByType = {};
    this.grindPipe = 0;
    this.stallByType = {};
    this.gateHits = 0;
    this.cred = 0;
    this.shipLog = [];
    this.itemLog = {};
    this.gearLog = [];
    this.grindCells = 0;
    this.ghostsRecorded = 0;
    this.maxGhosts = 0;
    this.bestMult = 0;
    this.now = 0;
    // Freight Rush tokens + Factory Supercharge counters.
    this.rushTokens = 1;
    this.rushProgress = 0;
    this.rushCompleted = 0;
    this.rush = idleRush();
    this.ghostShipped = 0;
    this.redlines = 0;
    this.hotCircuits = 0;
    this.bestCircuit = 0;
    this.gapsFound = 0;
    this.gapIds = [];
    this.crewSyncs = 0;
    this.scrapSitesFound = []; // site keys (world/map.js scrapSiteKey) the player has ground scrap out of
    this.onEvent ??= null; // keep the game's listener across Reset Yard
  }
  /** `it` may be an item id; an Actor passed from older call sites counts as ore. */
  mine(it, actor) {
    const item = typeof it === 'string' ? it : 'ore';
    this.mined++;
    this.minedItems[item] = (this.minedItems[item] || 0) + 1;
    this.onEvent?.('mine', item, actor);
  }
  scavenge(it, n = 1, actor) {
    if (typeof n === 'object') { actor = n; n = 1; }
    this.scavenged += n;
    this.onEvent?.('scavenge', it, n, actor);
  }
  /**
   * The player ground scrap out of site `key` for the first time. Each site counts once, ever
   * (refills don't re-count). Returns { key, zone, found, total, zoneFound, zoneTotal } or null.
   */
  findScrapSite(key) {
    if (!Array.isArray(this.scrapSitesFound)) this.scrapSitesFound = [];
    if (!SCRAP_SITE_ZONE.has(key) || this.scrapSitesFound.includes(key)) return null;
    this.scrapSitesFound.push(key);
    const zone = SCRAP_SITE_ZONE.get(key), f = this.scrapFound;
    const info = {
      key, zone, found: f.all, total: SCRAP_SITES.length,
      zoneFound: f[zone] || 0, zoneTotal: SCRAP_SITES.filter((s) => s.zone === zone).length,
    };
    this.onEvent?.('scrapFound', info);
    return info;
  }
  /** Derived from the found-set: { all, <zoneId>: n }. Only keys still on the map count. */
  get scrapFound() {
    const out = { all: 0 };
    for (const key of this.scrapSitesFound || []) {
      const zone = SCRAP_SITE_ZONE.get(key);
      if (zone === undefined) continue;
      out.all++;
      if (zone) out[zone] = (out[zone] || 0) + 1;
    }
    return out;
  }
  trick(name, pieceType) {
    if (!name) return;
    this.tricks[name] = (this.tricks[name] || 0) + 1;
    if (pieceType) {
      const k = `${name}@${pieceType}`;
      this.trickPieces[k] = (this.trickPieces[k] || 0) + 1;
    }
    this.onEvent?.('trick', name, pieceType);
  }
  trickOnPiece(name, pieceType) { this.trick(name, pieceType); }
  grindOn(type, kind) {
    if (type) this.grindByType[type] = (this.grindByType[type] || 0) + 1;
    if (type === 'spine' || kind === 'coping' || kind === 'pipe') this.grindPipe++;
    this.onEvent?.('grindOn', type, kind);
  }
  lipStall(pieceType) {
    const t = pieceType || 'unknown';
    this.stallByType[t] = (this.stallByType[t] || 0) + 1;
    this.trick('Lip Stall', pieceType);
  }
  gateCombo(mult) {
    if (mult >= 6) { this.gateHits++; this.onEvent?.('gate', mult); }
  }
  craft(it) { this.crafted[it] = (this.crafted[it] || 0) + 1; this.onEvent?.('craft', it); }
  /**
   * Ship `n` of `it`. opts: { masterworkN, spurExpress }.
   * Masterwork ✦ items count 2× toward shipped totals and pay 3× CRED; Freight Rush pays 2.5×;
   * Spur Express pays 1.5×; Golden Stoke (level-up perk) at ×4+ pays 1.25×.
   */
  ship(it, n, actor, opts = {}) {
    opts = opts || {};
    const mw = Math.max(0, Math.min(n, opts.masterworkN || 0));
    const counted = n + mw;
    this.shipped[it] = (this.shipped[it] || 0) + counted;
    if (actor) actor.shippedTotal = (actor.shippedTotal || 0) + n;
    const log = this.itemLog[it] || (this.itemLog[it] = []);
    for (let k = 0; k < counted; k++) {
      this.shipLog.push(this.now);
      log.push(this.now);
      if (it === 'gear') this.gearLog.push(this.now);
    }
    const value = ITEMS[it]?.value ?? 1;
    let bonus = stokeFactor(actor?.mult ?? 1, actor?.stokeCap ?? 4);
    const rushing = this.isRushActive();
    if (rushing) { bonus *= 2.5; this.rush.shipped += n; }
    if (opts.spurExpress) bonus *= 1.5;
    if (actor?.goldenStoke && (actor.mult || 1) >= 4) bonus *= 1.25;
    const cred = Math.round(value * ((n - mw) + mw * 3) * bonus);
    this.cred = (this.cred || 0) + cred;
    if (actor?.isGhost) this.ghostShipped = (this.ghostShipped || 0) + n;
    // Earn a Freight Rush token every 12 shipped items (outside of an active Rush).
    if (!rushing) {
      this.rushProgress = (this.rushProgress || 0) + n;
      while (this.rushProgress >= RUSH_TOKEN_EVERY) {
        this.rushProgress -= RUSH_TOKEN_EVERY;
        if (this.rushTokens < RUSH_TOKENS_MAX) { this.rushTokens++; this.onEvent?.('rushToken', this.rushTokens); }
      }
    }
    this.onEvent?.('ship', it, counted, actor, { masterworkN: mw, spurExpress: !!opts.spurExpress, rush: rushing });
    this.onEvent?.('cred', cred, actor);
    return cred;
  }

  // ---- Freight Rush ----
  isRushActive() { return !!(this.rush?.active && this.rush.timeLeft > 0); }
  /** Grant a Rush token (e.g. on bounty completion). Returns true if one was added. */
  awardRushToken(n = 1) {
    const before = this.rushTokens || 0;
    this.rushTokens = Math.min(RUSH_TOKENS_MAX, before + n);
    if (this.rushTokens > before) { this.onEvent?.('rushToken', this.rushTokens); return true; }
    return false;
  }
  triggerFreightRush() {
    if ((this.rushTokens || 0) <= 0 || this.isRushActive()) return { ok: false, tokens: this.rushTokens || 0 };
    this.rushTokens--;
    const target = Math.max(8, Math.round(this.rate() * 0.9 + 6));
    this.rush = { active: true, timeLeft: RUSH_DURATION, duration: RUSH_DURATION, shipped: 0, target, bonusPaid: false };
    this.onEvent?.('rushStart', target, RUSH_DURATION);
    return { ok: true, target, duration: RUSH_DURATION };
  }
  /** Tick the Rush. Returns { won, jackpot } the tick the target is hit, { ended, won } when it expires, else null. */
  updateRush(dt) {
    const r = this.rush;
    if (!r?.active) return null;
    r.timeLeft = Math.max(0, r.timeLeft - Math.max(0, dt || 0));
    if (r.shipped >= r.target && !r.bonusPaid) {
      r.bonusPaid = true;
      this.cred = (this.cred || 0) + RUSH_JACKPOT;
      this.rushCompleted = (this.rushCompleted || 0) + 1;
      this.onEvent?.('cred', RUSH_JACKPOT, null);
      this.onEvent?.('rushWon', RUSH_JACKPOT);
      return { won: true, jackpot: RUSH_JACKPOT };
    }
    if (r.timeLeft <= 0) {
      const won = r.bonusPaid;
      r.active = false;
      this.onEvent?.('rushEnd', won);
      return { ended: true, won };
    }
    return null;
  }

  // ---- Supercharge counters ----
  noteRedline() { this.redlines = (this.redlines || 0) + 1; this.onEvent?.('redline'); }
  noteHotCircuit(n) {
    this.hotCircuits = (this.hotCircuits || 0) + 1;
    this.bestCircuit = Math.max(this.bestCircuit || 0, n || 0);
    this.onEvent?.('hotCircuit', n);
  }
  /** Returns true the first time a given gap id is found. */
  noteFactoryGap(id) {
    if (!Array.isArray(this.gapIds)) this.gapIds = [];
    if (id != null && this.gapIds.includes(id)) return false;
    if (id != null) this.gapIds.push(id);
    this.gapsFound = (this.gapsFound || 0) + 1;
    this.onEvent?.('factoryGap', id);
    return true;
  }
  get gapsCount() { return this.gapsFound || 0; }
  /** Skyline Spine Transfer landmark bonus: +SKYLINE_CRED CRED per clean transfer (cooldown lives in the skater). */
  noteSkylineSpine(actor = null) {
    this.skylineTransfers = (this.skylineTransfers || 0) + 1;
    this.cred = (this.cred || 0) + SKYLINE_CRED;
    this.onEvent?.('cred', SKYLINE_CRED, actor);
    this.onEvent?.('skylineSpine', this.skylineTransfers, actor);
    return SKYLINE_CRED;
  }
  noteCrewSync() { this.crewSyncs = (this.crewSyncs || 0) + 1; this.onEvent?.('crewSync'); }
  spend(n) {
    if ((this.cred || 0) < n) return false;
    this.cred -= n;
    this.onEvent?.('spend', n);
    return true;
  }
  shippedInWindow(item, window = 60, since = -Infinity) {
    const log = this.itemLog[item] || [];
    const cut = this.now - window;
    while (log.length && log[0] < cut) log.shift();
    return since > cut ? log.filter((t) => t >= since).length : log.length;
  }
  count(stat, item) {
    const v = this[stat];
    if (v == null) return 0;
    if (item != null && typeof v === 'object') return v[item] || 0;
    if (typeof v === 'number') return v;
    return 0;
  }
  rate(log = this.shipLog, window = 60) {
    const cut = this.now - window;
    while (log.length && log[0] < cut) log.shift();
    return log.length * (60 / window);
  }
  serialize() {
    const {
      mined, minedItems, scavenged, crafted, shipped, tricks, trickPieces,
      grindByType, grindPipe, stallByType, gateHits, cred,
      grindCells, ghostsRecorded, maxGhosts, bestMult,
      rushTokens, rushProgress, rushCompleted, ghostShipped, redlines, hotCircuits, bestCircuit,
      gapsFound, gapIds, crewSyncs, scrapSitesFound, skylineTransfers,
    } = this;
    return {
      mined, minedItems, scavenged, crafted, shipped, tricks, trickPieces,
      grindByType, grindPipe, stallByType, gateHits, cred,
      grindCells, ghostsRecorded, maxGhosts, bestMult,
      rushTokens, rushProgress, rushCompleted, ghostShipped, redlines, hotCircuits, bestCircuit,
      gapsFound, gapIds: [...(gapIds || [])], crewSyncs, skylineTransfers: skylineTransfers || 0,
      scrapSitesFound: [...(scrapSitesFound || [])],
    };
  }
  load(d) {
    if (!d) return;
    const { gapsCount: _gc, scrapFound: _sf, ...rest } = d; void _gc; void _sf; // getters: never assign
    Object.assign(this, rest);
    this.minedItems = { ...ZERO_ITEMS(), ...(d.minedItems || {}) };
    this.crafted = { ...ZERO_ITEMS(), ...(d.crafted || {}) };
    this.shipped = { ...ZERO_ITEMS(), ...(d.shipped || {}) };
    this.tricks = { ...(d.tricks || {}) };
    this.trickPieces = { ...(d.trickPieces || {}) };
    this.grindByType = { ...(d.grindByType || {}) };
    this.stallByType = { ...(d.stallByType || {}) };
    this.itemLog = {};
    this.scavenged = d.scavenged || 0;
    this.cred = d.cred || 0;
    this.grindPipe = d.grindPipe || 0;
    this.gateHits = d.gateHits || 0;
    const num = (v, dflt) => (Number.isFinite(v) ? v : dflt);
    this.rushTokens = Math.max(0, Math.min(RUSH_TOKENS_MAX, num(d.rushTokens, 1)));
    this.rushProgress = Math.max(0, num(d.rushProgress, 0));
    this.rushCompleted = num(d.rushCompleted, 0);
    this.ghostShipped = num(d.ghostShipped, 0);
    this.redlines = num(d.redlines, 0);
    this.hotCircuits = num(d.hotCircuits, 0);
    this.bestCircuit = num(d.bestCircuit, 0);
    this.gapsFound = num(d.gapsFound, 0);
    this.gapIds = Array.isArray(d.gapIds) ? [...d.gapIds] : [];
    this.crewSyncs = num(d.crewSyncs, 0);
    this.skylineTransfers = num(d.skylineTransfers, 0);
    // Older saves have no found-set: start empty (old 'scavenged' totals don't convert to sites).
    this.scrapSitesFound = Array.isArray(d.scrapSitesFound) ? [...new Set(d.scrapSitesFound.filter((k) => typeof k === 'string'))] : [];
    this.rush = idleRush(); // a Rush in progress never survives a reload
  }
}

export const GOALS = [
  { id: 'grind', text: 'Grind 10 cells of rail', check: (s) => s.grindCells >= 10 },
  { id: 'ore', text: 'Mine 5 ORE — grind the rail over the pink seam', check: (s) => s.mined >= 5 },
  { id: 'ingot', text: 'Smelt an INGOT — skate through the Smelter with ore + HEAT', check: (s) => (s.crafted.ingot || 0) >= 1 },
  { id: 'ghost', text: 'Record a Ghost — press R, skate a loop, R at the start ring', check: (s) => s.ghostsRecorded >= 1 },
  { id: 'ship', text: 'Ship 10 items at the Ship Ledge', check: (s) => Object.values(s.shipped).reduce((a, b) => a + b, 0) >= 10 },
  { id: 'plate', text: 'Build a Manual Press and make a PLATE', check: (s) => (s.crafted.plate || 0) >= 1 },
  { id: 'gear', text: 'Build a Spin Mill and make a GEAR', check: (s) => (s.crafted.gear || 0) >= 1 },
  { id: 'mult', text: 'Land an 8× combo', check: (s) => s.bestMult >= 8 },
  { id: 'ghosts3', text: 'Run 3 Ghosts at once', check: (s) => s.maxGhosts >= 3 },
  { id: 'gears50', text: 'Ship 50 GEARS — the factory runs itself', check: (s) => (s.shipped.gear || 0) >= 50 },
];
