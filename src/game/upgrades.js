// Jobs → XP → Level-Ups. Contracts (Jobs) are the ONLY XP source; every level-up queues a pending
// 3-choice pick from the tiered upgrade pool below. Pure data + logic (no DOM): main.js decides when
// the Level-Up modal may open (never mid-combo / mid-air / while recording), hud.js draws it.
import { ECONOMY, MAX_RECORD_SECONDS } from '../config.js';

/** Starting Ghost slots; +1 per `ghostSlots` rank (7 ranks → 10). */
export const BASE_GHOST_SLOTS = 3;
/** Granted instead of an empty modal once every upgrade is maxed. */
export const MAXED_BONUS_CRED = 250;

/** XP per Job, by contract tier. */
export const TIER_XP = { 1: 100, 2: 150, 3: 200, 4: 250, 5: 300 };
export function contractXp(c) {
  if (!c) return 0;
  if (Number.isFinite(c.xp)) return c.xp;
  return TIER_XP[c.tier] ?? 0;
}

/** XP needed to go from level L to L+1 (L starts at 1): 100, 100, 125, 150, … +25 per level. */
export function xpForLevel(level) {
  const l = Math.max(1, Math.floor(level) || 1);
  return l <= 2 ? 100 : 100 + (l - 2) * 25;
}

const pct = (v) => `${v >= 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;

/**
 * Level-Up pool. `values[rank]` is the live value at that rank (rank 0 = base); `ranks = values.length - 1`.
 * `tier` / `minLevel` gate when a card can be rolled.
 */
export const UPGRADE_POOL = {
  speed: {
    name: 'Top Speed', tier: 1, minLevel: 1, icon: '»', color: '#24c8f0',
    values: [1, 1.06, 1.12, 1.18],
    desc: (v) => `Push faster: ${pct(v)} top speed.`,
  },
  pop: {
    name: 'Ollie Pop', tier: 1, minLevel: 1, icon: '⤒', color: '#3ae8b0',
    values: [1, 1.08, 1.16, 1.24],
    desc: (v) => `Higher ollies and launches: ${pct(v)} pop.`,
  },
  balance: {
    name: 'Balance', tier: 1, minLevel: 1, icon: '⚖', color: '#ffd23b',
    values: [1, 0.88, 0.76, 0.65],
    desc: (v) => `The grind / manual needle fights you less: ${pct(v)} wobble.`,
  },
  bag: {
    name: 'Bigger Bag', tier: 1, minLevel: 1, icon: '▣', color: '#f06438',
    values: [ECONOMY.bagStart, ECONOMY.bagStart + 2, ECONOMY.bagStart + 4, ECONOMY.bagMax],
    desc: (v) => `Carry ${v} cargo (+${v - ECONOMY.bagStart} slots) for you and your whole crew.`,
  },
  wallride: {
    name: 'Wallride', tier: 1, minLevel: 1, icon: '▮', color: '#b48cff',
    values: [1, 1.25, 1.5, 1.75],
    desc: (v) => `Stay on the wall longer: ${pct(v)} wallride time.`,
  },
  ghostSlots: {
    name: '+1 Ghost Slot', tier: 1, minLevel: 1, icon: '◎', color: '#ff4fa3',
    values: [0, 1, 2, 3, 4, 5, 6, 7],
    desc: (v) => `Run up to ${BASE_GHOST_SLOTS + v} Ghosts at once.`,
  },
  ghostTape: {
    name: 'Longer Ghost Tape', tier: 1, minLevel: 2, icon: '⏱', color: '#ff7a3d',
    values: [MAX_RECORD_SECONDS, 60, 80, 100],
    desc: (v) => `Record Ghost loops up to ${v}s long (+20s per rank).`,
  },
  cloning: {
    name: 'Shift Cloning', tier: 2, minLevel: 3, icon: '⧉', color: '#24e8ff',
    values: [0, 1, 2],
    desc: (v) => `CLONE phase-shifted twins of a Ghost line (max ${v} per line, 60 CRED each).`,
  },
  overclock: {
    name: 'Overclock Surge', tier: 2, minLevel: 3, icon: '⚡', color: '#ffb81c',
    values: [1, 1.4],
    desc: () => '+40% machine Overclock / Redline time.',
  },
  flowState: {
    name: 'Flow State', tier: 2, minLevel: 3, icon: '∞', color: '#4dffb4',
    values: [0, 1],
    desc: () => '+50% Special duration and +1.5 s combo grace.',
  },
  yardOxide: {
    name: 'Yard Oxide', tier: 3, minLevel: 5, icon: '✸', color: '#e07a32',
    values: [0, 0.35],
    desc: () => '35% chance for +1 bonus item whenever you mine or scavenge.',
  },
  goldenStoke: {
    name: 'Golden Stoke', tier: 3, minLevel: 5, icon: '★', color: '#f0c43c',
    values: [0, 1],
    desc: () => '×5 stoke cap and +25% CRED on 4×+ shipments.',
  },
};
export const UPGRADE_IDS = Object.keys(UPGRADE_POOL);
export const ranksOf = (id) => (UPGRADE_POOL[id]?.values.length ?? 1) - 1;

const zeroLevels = () => Object.fromEntries(UPGRADE_IDS.map((id) => [id, 0]));

/**
 * Pick up to 3 distinct, non-maxed, level-eligible upgrades.
 * ctx: { level, levels, ghostCount, maxGhosts, exclude, rng }
 */
export function rollChoices({ level = 1, levels = {}, ghostCount = 0, maxGhosts = BASE_GHOST_SLOTS, exclude = [], rng = Math.random, n = 3 } = {}) {
  const pool = UPGRADE_IDS.filter((id) => {
    const u = UPGRADE_POOL[id];
    return u.minLevel <= level && (levels[id] || 0) < ranksOf(id) && !exclude.includes(id);
  });
  const out = [];
  // Near the Ghost cap (at it, or one away): always offer the slot.
  const slotsTight = ghostCount >= maxGhosts - 1;
  if (slotsTight && pool.includes('ghostSlots') && out.length < n) out.push('ghostSlots');
  const weight = (id) => {
    const u = UPGRADE_POOL[id];
    let w = 1;
    if (u.tier >= 2) w += 0.6 * (u.tier - 1);           // mid/late perks show up once unlocked
    if (level - u.minLevel <= 1 && u.tier >= 2) w += 3; // freshly unlocked tier: spotlight it
    if (id === 'ghostSlots') w += slotsTight ? 4 : 0.5;
    return w;
  };
  let left = pool.filter((id) => !out.includes(id));
  while (out.length < n && left.length) {
    const total = left.reduce((s, id) => s + weight(id), 0);
    let r = rng() * total;
    let pick = left[left.length - 1];
    for (const id of left) { r -= weight(id); if (r <= 0) { pick = id; break; } }
    out.push(pick);
    left = left.filter((id) => id !== pick);
  }
  return out;
}

export class Upgrades {
  constructor() {
    this.xp = 0;            // progress toward the next level
    this.totalXp = 0;
    this.level = 1;
    this.levels = zeroLevels();
    this.pending = [];      // [{ level, choices: [id, id, id] }] — oldest first, persisted verbatim
    this.ghostCount = 0;    // live non-clone Ghost count (kept fresh by main.js for slot-aware rolls)
  }

  rank(id) { return this.levels[id] || 0; }
  value(id) { const u = UPGRADE_POOL[id]; return u ? u.values[Math.min(this.rank(id), ranksOf(id))] : 0; }
  xpForNext() { return xpForLevel(this.level); }
  maxGhosts() { return BASE_GHOST_SLOTS + this.rank('ghostSlots'); }
  maxRecordSeconds() { return this.value('ghostTape') || MAX_RECORD_SECONDS; }
  allMaxed() { return UPGRADE_IDS.every((id) => this.rank(id) >= ranksOf(id)); }

  mods() {
    return { pop: this.value('pop'), balance: this.value('balance'), wallride: this.value('wallride'), speed: this.value('speed') };
  }
  bagCap() { return this.value('bag') || ECONOMY.bagStart; }

  /** Push every stat / perk into the live game objects. Safe to call repeatedly. */
  apply(game) {
    if (!game) return;
    if (game.skater) {
      game.skater.mods = { ...(game.skater.mods || {}), ...this.mods() };
      game.skater.flowState = this.rank('flowState') > 0;
    }
    if (game.actor) {
      game.actor.bagCap = this.bagCap();
      game.actor.overclockMul = this.value('overclock') || 1;
      game.actor.stokeCap = this.rank('goldenStoke') > 0 ? 5 : 4;
      game.actor.goldenStoke = this.rank('goldenStoke') > 0;
      game.actor.bonusItemChance = this.value('yardOxide') || 0;
    }
    game.maxClonesPerGhost = this.value('cloning') || 0;
    game.maxGhosts = this.maxGhosts();
    if (game.recorder) game.recorder.maxDuration = this.maxRecordSeconds();
  }

  _roll(level, exclude = []) {
    return rollChoices({ level, levels: this.levels, ghostCount: this.ghostCount, maxGhosts: this.maxGhosts(), exclude });
  }

  /** Award Job XP. Returns the number of level-ups queued. */
  gainXp(n) {
    const amt = Math.max(0, Math.floor(Number(n) || 0));
    if (!amt) return 0;
    this.xp += amt;
    this.totalXp += amt;
    let ups = 0;
    while (this.xp >= this.xpForNext()) {
      this.xp -= this.xpForNext();
      this.level++;
      this.pending.push({ level: this.level, choices: this._roll(this.level) });
      ups++;
    }
    return ups;
  }

  /** The level-up waiting to be picked (choices sanitised against ranks gained since it was rolled). */
  current() {
    const p = this.pending[0];
    if (!p) return null;
    const valid = p.choices.filter((id, i, a) => UPGRADE_POOL[id] && this.rank(id) < ranksOf(id) && a.indexOf(id) === i);
    if (valid.length < Math.min(3, p.choices.length || 3)) {
      for (const id of this._roll(p.level, valid)) if (valid.length < 3) valid.push(id);
    }
    p.choices = valid;
    return p;
  }

  /**
   * Resolve the oldest pending level-up. `pick` is a choice index or upgrade id.
   * Returns { ok, id, rank, level, bonusCred } — bonusCred when every upgrade is already maxed.
   */
  choose(pick, game) {
    const p = this.current();
    if (!p) return { ok: false, reason: 'none' };
    if (!p.choices.length) {
      this.pending.shift();
      if (game?.stats) {
        game.stats.cred = (game.stats.cred || 0) + MAXED_BONUS_CRED;
        game.stats.onEvent?.('cred', MAXED_BONUS_CRED, null);
      }
      return { ok: true, id: null, level: p.level, bonusCred: MAXED_BONUS_CRED };
    }
    const id = typeof pick === 'number' ? p.choices[pick] : (p.choices.includes(pick) ? pick : null);
    if (!id) return { ok: false, reason: 'invalid' };
    this.levels[id] = Math.min(ranksOf(id), this.rank(id) + 1);
    this.pending.shift();
    this.apply(game);
    game?.saveSoon?.();
    return { ok: true, id, rank: this.levels[id], level: p.level };
  }

  /** Old saves: keep at least enough Ghost slots for every recorded (non-clone) Ghost. */
  ensureGhostSlots(n) {
    const need = Math.min(ranksOf('ghostSlots'), Math.max(0, (n | 0) - BASE_GHOST_SLOTS));
    if (this.rank('ghostSlots') < need) this.levels.ghostSlots = need;
    return this;
  }

  serialize() {
    return {
      xp: this.xp, totalXp: this.totalXp, level: this.level,
      levels: { ...this.levels },
      pending: this.pending.map((p) => ({ level: p.level, choices: [...p.choices] })),
    };
  }

  load(d) {
    if (!d || typeof d !== 'object') return this;
    const num = (v, dflt) => (Number.isFinite(Number(v)) ? Number(v) : dflt);
    this.xp = Math.max(0, num(d.xp, 0));
    this.totalXp = Math.max(this.xp, num(d.totalXp, this.xp));
    this.level = Math.max(1, Math.floor(num(d.level, 1)));
    this.levels = zeroLevels();
    for (const id of UPGRADE_IDS) this.levels[id] = Math.max(0, Math.min(ranksOf(id), Math.floor(num(d.levels?.[id], 0))));
    this.pending = (Array.isArray(d.pending) ? d.pending : [])
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({ level: Math.max(2, Math.floor(num(p.level, this.level))), choices: (Array.isArray(p.choices) ? p.choices : []).filter((id) => UPGRADE_POOL[id]).slice(0, 3) }));
    return this;
  }

  /**
   * Pre-split saves: the Skate Shop sold stat upgrades for CRED and decks carried perks. Carry the
   * bought ranks over and grant the equipped deck's old perk so nobody loses what they had.
   */
  migrateLegacyShop(shopData) {
    const lv = shopData?.levels;
    if (lv && typeof lv === 'object') {
      for (const id of ['pop', 'balance', 'wallride', 'speed', 'bag', 'cloning']) {
        const r = Math.max(0, Math.min(ranksOf(id), Math.floor(Number(lv[id]) || 0)));
        if (r > this.rank(id)) this.levels[id] = r;
      }
    }
    const perk = { hazard: 'overclock', zine: 'flowState', rust: 'yardOxide', gold: 'goldenStoke' }[shopData?.deck];
    if (perk && this.rank(perk) < 1) this.levels[perk] = 1;
    return this;
  }
}
