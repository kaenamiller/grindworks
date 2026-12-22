// Skate Shop (pure cosmetics, bought with CRED from Shipping & Bounties) and the rotating bounty board.
// Performance upgrades live in ./upgrades.js and are earned through Jobs → XP → Level-Ups.
import * as SkaterModel from '../render/skaterModel.js';

/** Board decks: 100% cosmetic underside graphics. */
export const DECKS = [
  { id: 'stock', name: 'Stock', cost: 0, blurb: 'Raw maple factory blank with a stamped GRINDWORKS logo.', swatch: '#634832' },
  { id: 'hazard', name: 'Hazard', cost: 60, blurb: 'Black-and-amber caution stripes, straight off the forklift lane.', swatch: '#d08a32' },
  { id: 'cyan', name: 'Drydock Cyan', cost: 80, blurb: 'Harbor cyan with white waterline bands and a rivet grid.', swatch: '#24c8f0' },
  { id: 'zine', name: 'Zine', cost: 120, blurb: 'Photocopied punk collage: torn scraps, red tape, NO SHIFT.', swatch: '#282a27' },
  { id: 'ember', name: 'Foundry Ember', cost: 160, blurb: 'Molten orange pour fading into a glowing cinder base.', swatch: '#f06438' },
  { id: 'rust', name: 'Rust', cost: 200, blurb: 'Yard oxide blooms over bare steel with chrome rivets.', swatch: '#79492e' },
  { id: 'chrome', name: 'Skyway Chrome', cost: 320, blurb: 'Brushed chrome with a cyan skyline glint across the deck.', swatch: '#dce7f2' },
  { id: 'gold', name: 'Gold', cost: 450, blurb: 'Show-off gold leaf, hammered and flaking at the edges.', swatch: '#c5a44f' },
].map((d) => ({ ...d, img: deckImg(d.id) }));

/** Illustrated deck art, relative to the Vite base (public/textures/decks/<id>.webp). */
export function deckImg(id) { return `textures/decks/${id}.webp`; }

/** Price of any rider you didn't pick as your starting skater. */
export const RIDER_COST = 250;
/** Unlockable skaters: the rigged roster from skaterModel (portrait thumbs live in public/models/riders/). */
export const RIDERS = SkaterModel.RIDERS.map((r) => ({ id: r.id, name: r.name, blurb: r.tagline, cost: RIDER_COST,
  img: r.thumb, accent: r.accent }));

/** Grind Spark Trails: tint the player's grind sparks (`hex` is 0xRRGGBB; prism cycles hue). */
export const TRAILS = [
  { id: 'gold', name: 'Classic Gold', cost: 0, blurb: 'Hot yellow factory sparks.', swatch: '#ffd23b', hex: 0xffd23b },
  { id: 'cyan', name: 'Arc Cyan', cost: 75, blurb: 'Electric arc-welder blue.', swatch: '#24e8ff', hex: 0x24e8ff },
  { id: 'magenta', name: 'Ore Plasma', cost: 140, blurb: 'Pink ore-seam plasma.', swatch: '#ff4fd8', hex: 0xff4fd8 },
  { id: 'coral', name: 'Foundry Spark', cost: 180, blurb: 'Coral slag off the pour.', swatch: '#ff6a3d', hex: 0xff6a3d },
  { id: 'mint', name: 'Overdrive Mint', cost: 240, blurb: 'Overdrive-green coolant flash.', swatch: '#4dffb4', hex: 0x4dffb4 },
  { id: 'prism', name: 'Prismatic', cost: 400, blurb: 'Full rainbow, cycling as you grind.', prism: true,
    swatch: 'linear-gradient(135deg,#ff4f6a,#ffd23b,#4dffb4,#24c8f0,#b48cff)', hex: 0xffffff },
];

const DECK_IDS = new Set(DECKS.map((d) => d.id));
const TRAIL_IDS = new Set(TRAILS.map((t) => t.id));
const RIDER_IDS = new Set(RIDERS.map((r) => r.id));

export class Shop {
  constructor() {
    this.ownedDecks = new Set(['stock']);
    this.deck = 'stock';
    this.ownedTrails = new Set(['gold']);
    this.trail = 'gold';
    // the starting skater is free; the rest of the roster unlocks for RIDER_COST each
    this.ownedRiders = new Set([SkaterModel.getRiderId()]);
  }

  trailDef() { return TRAILS.find((t) => t.id === this.trail) || TRAILS[0]; }

  apply(game) {
    if (!game) return;
    SkaterModel.setDeckGraphic?.(game.model, this.deck);
    game.sparkTrail = this.trailDef();
  }

  _buy(list, owned, id, stats) {
    const def = list.find((d) => d.id === id);
    if (!def) return { ok: false, reason: 'unknown' };
    let bought = false;
    if (!owned.has(id)) {
      if (def.cost && !stats?.spend?.(def.cost)) return { ok: false, reason: 'cred', cost: def.cost };
      owned.add(id);
      bought = true;
    }
    return { ok: true, def, bought };
  }

  buyDeck(id, stats, game) {
    const r = this._buy(DECKS, this.ownedDecks, id, stats);
    if (!r.ok) return r;
    this.deck = id;
    this.apply(game);
    game?.saveSoon?.();
    return r;
  }

  buyTrail(id, stats, game) {
    const r = this._buy(TRAILS, this.ownedTrails, id, stats);
    if (!r.ok) return r;
    this.trail = id;
    this.apply(game);
    game?.saveSoon?.();
    return r;
  }

  /** Buy (RIDER_COST) or equip a skater; equipping hot-swaps the live 3D model without touching run state. */
  buyRider(id, stats, game) {
    const r = this._buy(RIDERS, this.ownedRiders, id, stats);
    if (!r.ok) return r;
    if (game?.setRider) game.setRider(id);
    else SkaterModel.setRiderId(id);
    game?.saveSoon?.();
    return r;
  }

  /** The equipped skater lives on the player (`game.riderId` / save `player.rider`); this mirrors it. */
  riderId(game) { return game?.riderId || SkaterModel.getRiderId(); }

  serialize() {
    return { decks: [...this.ownedDecks], deck: this.deck, trails: [...this.ownedTrails], trail: this.trail,
      riders: [...this.ownedRiders] };
  }

  /** `rider` = the save's equipped `player.rider`, always granted so older saves never lock out their skater. */
  load(d, { rider = null } = {}) {
    const equipped = RIDER_IDS.has(rider) ? rider : null;
    if (!d) {
      if (equipped) this.ownedRiders = new Set([equipped]);
      return this;
    }
    if (Array.isArray(d.riders)) this.ownedRiders = new Set(d.riders.filter((id) => RIDER_IDS.has(id)));
    else this.ownedRiders = new Set(); // pre-rider save: only the skater they were already riding
    if (equipped) this.ownedRiders.add(equipped);
    if (!this.ownedRiders.size) this.ownedRiders.add(SkaterModel.DEFAULT_RIDER_ID);
    this.ownedDecks = new Set((Array.isArray(d.decks) ? d.decks : []).filter((id) => DECK_IDS.has(id)));
    this.ownedDecks.add('stock');
    this.deck = this.ownedDecks.has(d.deck) ? d.deck : 'stock';
    this.ownedTrails = new Set((Array.isArray(d.trails) ? d.trails : []).filter((id) => TRAIL_IDS.has(id)));
    this.ownedTrails.add('gold');
    this.trail = this.ownedTrails.has(d.trail) ? d.trail : 'gold';
    // Pre-split saves still carry `levels` (old CRED stat upgrades): kept so main.js can migrate them into Upgrades.
    if (d.levels && typeof d.levels === 'object') this.legacyLevels = { ...d.levels };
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
  game.upgrades?.apply?.(game);
  game.hud?.bindShop?.(shop, bounties);
  return shop;
}
