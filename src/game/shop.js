// Skate Shop (CRED upgrades + decks) and rotating bounty board.
import { ECONOMY } from '../config.js';
import * as SkaterModel from '../render/skaterModel.js';

export const UPGRADES = {
  pop: {
    name: 'Pop', blurb: 'Higher ollies and launches.',
    values: [1, 1.08, 1.16, 1.24],
    costs: [20, 100, 240],
  },
  balance: {
    name: 'Balance', blurb: 'The needle fights you less (lower is easier).',
    values: [1, 0.88, 0.76, 0.65],
    costs: [25, 120, 280],
  },
  wallride: {
    name: 'Wallride', blurb: 'Stay on the wall longer.',
    values: [1, 1.25, 1.5, 1.75],
    costs: [25, 110, 250],
  },
  speed: {
    name: 'Top Speed', blurb: 'Push a little faster.',
    values: [1, 1.06, 1.12, 1.18],
    costs: [20, 90, 220],
  },
  bag: {
    name: 'Bigger Bag', blurb: 'Carry more cargo through the gates.',
    values: [ECONOMY.bagStart, ECONOMY.bagStart + 2, ECONOMY.bagStart + 4, ECONOMY.bagMax],
    costs: [30, 100, 240],
  },
  cloning: {
    name: 'Shift Cloning',
    blurb: 'Unlock CLONE in the Crew panel to spawn phase-shifted twins of your best Ghosts (max 1 → 2 per line).',
    values: [0, 1, 2],
    costs: [140, 320],
  },
};

export const DECKS = [
  { id: 'stock', name: 'Stock', cost: 0, blurb: 'Balanced factory blank.', swatch: '#634832' },
  { id: 'hazard', name: 'Hazard', cost: 60, blurb: 'Caution stripes · +40% machine Overclock time.', swatch: '#d08a32' },
  { id: 'zine', name: 'Zine', cost: 120, blurb: 'Punk collage · +50% Special duration & +1.5s combo grace.', swatch: '#282a27' },
  { id: 'rust', name: 'Rust', cost: 200, blurb: 'Yard oxide · 35% chance for +1 bonus mined/scavenged item.', swatch: '#79492e' },
  { id: 'gold', name: 'Gold', cost: 500, blurb: 'Show-off leaf · ×5 stoke cap & +25% CRED on 4×+ shipments.', swatch: '#c5a44f' },
];

export class Shop {
  constructor() {
    this.levels = { pop: 0, balance: 0, wallride: 0, speed: 0, bag: 0, cloning: 0 };
    this.ownedDecks = new Set(['stock']);
    this.deck = 'stock';
  }

  mods() {
    return {
      pop: UPGRADES.pop.values[this.levels.pop] ?? 1,
      balance: UPGRADES.balance.values[this.levels.balance] ?? 1,
      wallride: UPGRADES.wallride.values[this.levels.wallride] ?? 1,
      speed: UPGRADES.speed.values[this.levels.speed] ?? 1,
    };
  }

  bagCap() { return UPGRADES.bag.values[this.levels.bag] ?? ECONOMY.bagStart; }

  apply(game) {
    if (!game) return;
    const mods = this.mods();
    if (game.skater) game.skater.mods = { ...(game.skater.mods || {}), ...mods };
    if (game.actor) game.actor.bagCap = this.bagCap();
    SkaterModel.setDeckGraphic?.(game.model, this.deck);
    game.maxClonesPerGhost = UPGRADES.cloning.values[this.levels.cloning] ?? 0;
    if (game.skater) game.skater.deckPerk = this.deck;
    if (game.actor) {
      game.actor.deckPerk = this.deck;
      game.actor.overclockMul = this.deck === 'hazard' ? 1.4 : 1;
      game.actor.stokeCap = this.deck === 'gold' ? 5 : 4;
    }
  }

  buyUpgrade(id, stats, game) {
    const def = UPGRADES[id];
    if (!def) return { ok: false, reason: 'unknown' };
    const lv = this.levels[id] || 0;
    if (lv >= def.values.length - 1) return { ok: false, reason: 'max' };
    const cost = def.costs[lv];
    if (!stats.spend(cost)) return { ok: false, reason: 'cred', cost };
    this.levels[id] = lv + 1;
    this.apply(game);
    game?.saveSoon?.();
    return { ok: true, cost, level: this.levels[id], value: def.values[this.levels[id]] };
  }

  buyDeck(id, stats, game) {
    const def = DECKS.find((d) => d.id === id);
    if (!def) return { ok: false, reason: 'unknown' };
    if (!this.ownedDecks.has(id)) {
      if (def.cost && !stats.spend(def.cost)) return { ok: false, reason: 'cred', cost: def.cost };
      this.ownedDecks.add(id);
    }
    this.deck = id;
    this.apply(game);
    game?.saveSoon?.();
    return { ok: true };
  }

  serialize() {
    return { levels: { ...this.levels }, decks: [...this.ownedDecks], deck: this.deck };
  }

  load(d) {
    if (!d) return this;
    this.levels = { pop: 0, balance: 0, wallride: 0, speed: 0, bag: 0, cloning: 0, ...(d.levels || {}) };
    this.ownedDecks = new Set(d.decks?.length ? d.decks : ['stock']);
    this.ownedDecks.add('stock');
    this.deck = d.deck || 'stock';
    return this;
  }
}

function pieceOpen(p, type) {
  if (!p) return false;
  return p.sandbox || p.isPieceUnlocked?.(type);
}

export const BOUNTY_DEFS = [
  { id: 'fgap2', title: 'Factory Gap', text: 'Land 2 Factory Gaps between machines or landmarks.', pay: 55,
    raw: (s) => s.gapsCount || s.tricks?.Transfer || 0, need: 2 },
  { id: 'circuit1', title: 'Hot Circuit', text: 'Link 3+ machines in one unbroken combo.', pay: 70,
    raw: (s) => s.hotCircuits || 0, need: 1 },
  { id: 'redline2', title: 'Redline Run', text: 'Trigger Redline (8× or Special) on 2 machines.', pay: 65,
    raw: (s) => s.redlines || 0, need: 2 },
  { id: 'rush1', title: 'Freight Rush', text: 'Trigger and beat a Freight Rush (F).', pay: 80,
    raw: (s) => s.rushCompleted || 0, need: 1,
    needs: (p, s) => (s?.rushTokens || 0) > 0 || (s?.rushCompleted || 0) > 0 },
  { id: 'sync3', title: 'Crew Flow', text: 'Draft or High-Five your Ghosts 3 times.', pay: 50,
    raw: (s) => s.crewSyncs || 0, need: 3,
    needs: (p, s) => (s?.ghostsRecorded || 0) >= 1 },
  { id: 'xfer5', title: 'Gap Day', text: 'Land 5 Transfers.', pay: 45,
    raw: (s) => s.tricks?.Transfer || 0, need: 5 },
  { id: 'spine3', title: 'Hang Time', text: '6 lip stalls on the Spine.', pay: 60,
    raw: (s) => s.stallByType?.spine || 0, need: 6,
    needs: (p) => pieceOpen(p, 'spine') },
  { id: 'pipe40', title: 'Pipe Dream', text: 'Grind 60 cells of pipe.', pay: 45,
    raw: (s) => s.grindPipe || 0, need: 60,
    needs: (p) => pieceOpen(p, 'spine') || pieceOpen(p, 'foundry') || pieceOpen(p, 'mill') || pieceOpen(p, 'winder') },
  { id: 'steel8', title: 'Hot Minute', text: 'Ship 6 steel in one minute.', pay: 65,
    raw: (s, a) => s.shippedInWindow?.('steel', 60, a?.since ?? -Infinity) ?? 0, need: 6, live: true,
    needs: (p) => pieceOpen(p, 'foundry') },
  { id: 'gate6', title: 'Stoked Gate', text: 'Hit a 6× combo through a machine.', pay: 30,
    raw: (s) => s.gateHits || 0, need: 1 },
];

export class BountyBoard {
  constructor() {
    this.active = [];
    this.recent = [];
  }

  ensure(stats, progression) {
    if (progression) this.progression = progression;
    while (this.active.length < 3) {
      const next = this._pick(stats);
      if (!next) break;
      this.active.push(next);
    }
  }

  _ok(def, stats) {
    return !def.needs || def.needs(this.progression, stats);
  }

  _pick(stats) {
    const used = new Set([...this.active.map((a) => a.id), ...this.recent]);
    const eligible = BOUNTY_DEFS.filter((d) => !used.has(d.id) && this._ok(d, stats));
    const src = eligible.length ? eligible : BOUNTY_DEFS.filter((d) => !this.active.some((a) => a.id === d.id) && this._ok(d, stats));
    if (!src.length) return null;
    const def = src[Math.floor(Math.random() * src.length)];
    // live (rolling-window) bounties only count shipments made after they were posted
    if (def.live) return { id: def.id, base: 0, since: stats.now ?? 0 };
    return { id: def.id, base: def.raw(stats) };
  }

  view(stats, progression) {
    this.ensure(stats, progression);
    return this.active.map((a) => {
      const def = BOUNTY_DEFS.find((d) => d.id === a.id);
      if (!def) return null;
      const have = Math.max(0, def.raw(stats, a) - a.base);
      return {
        id: a.id, title: def.title, text: def.text, pay: def.pay,
        have, need: def.need, frac: Math.min(1, have / def.need),
      };
    }).filter(Boolean);
  }

  update(stats, progression) {
    this.ensure(stats, progression);
    const paid = [];
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i];
      const def = BOUNTY_DEFS.find((d) => d.id === a.id);
      if (!def) { this.active.splice(i, 1); continue; }
      if (def.raw(stats, a) - a.base < def.need) continue;
      stats.cred = (stats.cred || 0) + def.pay;
      stats.onEvent?.('cred', def.pay, null);
      stats.onEvent?.('bounty', def.id, def.pay);
      paid.push({ ...def, pay: def.pay });
      this.recent.push(a.id);
      if (this.recent.length > 6) this.recent.shift();
      this.active.splice(i, 1);
    }
    this.ensure(stats, progression);
    return paid;
  }

  serialize() { return { active: this.active, recent: this.recent }; }
  load(d) {
    if (!d) return this;
    // the game clock restarts each session, so rolling windows restart too
    this.active = (d.active || []).filter((a) => BOUNTY_DEFS.some((def) => def.id === a.id)).map((a) => (a.since != null ? { ...a, since: 0 } : a));
    this.recent = (d.recent || []).filter((id) => BOUNTY_DEFS.some((def) => def.id === id));
    return this;
  }
}

/** Apply saved shop + bounties to a Game. Call after load(); re-call after constructing skater/actor. */
export function attachShop(game, existing) {
  const shop = existing instanceof Shop ? existing : (game.shop instanceof Shop ? game.shop : new Shop());
  const bounties = game.bounties instanceof BountyBoard ? game.bounties : new BountyBoard();
  game.shop = shop;
  game.bounties = bounties;
  bounties.progression = game.progression;
  shop.apply(game);
  game.hud?.bindShop?.(shop, bounties);
  return shop;
}
