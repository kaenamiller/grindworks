// Contracts (assigned tasks) + piece/zone unlocks. Data-driven tiers; 2–4 active at a time.
import { PIECES } from '../world/pieces.js';
import { SCRAP_SITES } from '../world/map.js';

/** Junk Cartographer payout: ~5 bounties' worth, most of a Gold deck (see shop.js prices). */
export const CARTOGRAPHER_CRED = 400;

// No 'ledge': the Dispatch Terminals are fixed world statics (MAP.statics), not buildable pieces.
/** Drydock skate kit: unlocked from the first minute on new games, and granted to existing saves in load(). */
export const DRYDOCK_PIECES = [
  'magLift', 'quarterCornerIn', 'quarterCornerOut', 'catwalkRail', 'pyramidHip', 'rollIn', 'curvedWall', 'euroGap',
  'riggersHarp', 'tailshaftHelix', 'impellerHub', 'hullStitcher', 'slipwayWays',
  'mooringHawser',
];
export const STARTING_PIECES = ['rail', 'kicker', 'quarter', 'smelter', ...DRYDOCK_PIECES];

/** Display fallback until the world agent registers `stash` on PIECES. */
export const STASH_META = {
  name: 'Stash Crate',
  color: 0x8a6a42,
  category: 'factory',
  machine: 'stash',
  blurb: 'Grind the lip to drop your bag, roll through to grab: hand cargo between Ghost lines.',
};

export function pieceLook(type) {
  if (PIECES[type]) return PIECES[type];
  if (type === 'stash') return STASH_META;
  return null;
}

const ZONE_LABELS = {
  dock: 'Harbor Plaza',
  smelt_hall: 'Upper Foundry',
  east_bay: 'Sunken Bowl Yard',
  scrapyard: 'Scrap Terraces',
  rail_spur: 'Overpass Deck',
};

function reqsMet(reqs, stats, haveFn) {
  return reqs.every((r, i) => (haveFn ? haveFn(r, i) : readReq(r, stats)) >= r.n);
}

function readReq(r, stats) {
  if (r.trick) return stats.tricks?.[r.trick] || 0;
  if (r.item) return stats.count?.(r.stat, r.item) ?? (stats[r.stat]?.[r.item] || 0);
  return stats.count?.(r.stat) ?? (typeof stats[r.stat] === 'number' ? stats[r.stat] : 0);
}

function reqLabel(r) {
  if (r.label) return r.label;
  if (r.trick) return r.trick;
  if (r.item) return `${r.verb || r.stat} ${r.n} ${r.item}`;
  return `${r.verb || r.stat} ${r.n}`;
}

function contract(id, tier, title, text, reqs, pieces, zones = [], extra = {}) {
  return { id, tier, title, text, reqs, pieces, zones, ...extra };
}

// Five districts, one raw resource each:
//   T1 Harbor Plaza (ore) → T2 Sunken Bowl Yard (copper) → T3 Upper Foundry (carbon)
//   → T4 Scrap Terraces (resin) → T5 Overpass Deck (truck finale).
export const CONTRACTS = [
  // ---- Tier 1 · Harbor Plaza · iron ore ----
  contract('fire', 1, 'Fire It Up', 'Smelt 3 ingots at the Smelter Gate.', [
    { stat: 'crafted', item: 'ingot', n: 3, verb: 'smelt', label: 'Smelt 3 ingots' },
  ], ['press', 'railCurve']),
  contract('crew', 1, 'First Crew', 'Record a working Ghost: press R, skate a loop through a machine, then R again at the ring. Any recorded loop counts.', [
    { stat: 'ghostsRecorded', n: 1, verb: 'record', label: 'Record 1 ghost' },
  ], ['railDown', 'bank', 'stash']),
  contract('sheet', 1, 'Sheet Metal', 'Ship 12 plates off Dispatch. Opens the Drawbridge to the Sunken Bowl Yard.', [
    { stat: 'shipped', item: 'plate', n: 12, verb: 'ship', label: 'Ship 12 plates' },
  ], ['mill', 'drawer', 'funbox'], ['east_bay']),

  // ---- Tier 2 · Sunken Bowl Yard · copper ----
  contract('cogs', 2, 'Cogs & Copper', 'Ship 16 gears and mine 8 copper: vert-grab the conduits bolted high on the Bowl Yard cliffs.', [
    { stat: 'shipped', item: 'gear', n: 16, verb: 'ship', label: 'Ship 16 gears' },
    { stat: 'minedItems', item: 'copper', n: 8, verb: 'mine', label: 'Mine 8 copper' },
  ], ['winder', 'wallride']),
  contract('scavenger', 2, 'Scavenger', 'Find 3 scrap piles in Harbor Plaza. Heaps and derelict boilers count; grind one to find it.', [
    { stat: 'scrapFound', item: 'dock', n: 3, verb: 'find', label: 'Find 3 scrap piles', lifetime: true },
  ], ['manualPad']),
  contract('motors', 2, 'Spin Up', 'Ship 10 motors (wire + gear at the Winder). Opens the Long Climb to the Upper Foundry.', [
    { stat: 'shipped', item: 'motor', n: 10, verb: 'ship', label: 'Ship 10 motors' },
  ], ['foundry'], ['smelt_hall']),

  // ---- Tier 3 · Upper Foundry · carbon ----
  contract('carbon-run', 3, 'Carbon Run', 'Harvest 12 carbon: manual across the steaming blast grates on the Upper Foundry.', [
    { stat: 'minedItems', item: 'carbon', n: 12, verb: 'harvest', label: 'Harvest 12 carbon' },
  ], ['hubba', 'kinkRail']),
  contract('steel', 3, 'Steel City', 'Ship 18 steel from the Foundry (ingot + carbon). Opens the Scrap Gate.', [
    { stat: 'shipped', item: 'steel', n: 18, verb: 'ship', label: 'Ship 18 steel' },
  ], ['lathe', 'spine'], ['scrapyard']),

  // ---- Tier 4 · Scrap Terraces · resin ----
  contract('resin-gap', 4, 'Gap Resin', 'Harvest 12 resin: flip or spin through the pods hanging over the Scrap Terraces gaps.', [
    { stat: 'minedItems', item: 'resin', n: 12, verb: 'harvest', label: 'Harvest 12 resin' },
  ], ['rainbowRail', 'railBooster']),
  contract('bearings', 4, 'Bearing Down', 'Ship 15 bearings (steel + resin at the Lathe) and land a 10× combo. Opens the Overpass Deck.', [
    { stat: 'shipped', item: 'bearing', n: 15, verb: 'ship', label: 'Ship 15 bearings' },
    { stat: 'bestMult', n: 10, verb: 'combo', label: 'Land a 10× combo', fresh: true },
  ], ['assembler'], ['rail_spur']),

  // ---- Tier 5 · Overpass Deck · finale ----
  contract('trucks', 5, 'Truck Day', 'Ship 20 skateboard trucks (motor + bearing at the Assembler): the flagship line.', [
    { stat: 'shipped', item: 'truck', n: 20, verb: 'ship', label: 'Ship 20 trucks' },
  ], [], [], { legend: true, flavor: 'GRINDWORKS LEGEND' }),
  // Side contract: never gates a tier, stays open after Legend (sandbox) until finished.
  contract('cartographer', 5, 'Junk Cartographer', `Find every scrap pile hidden across the whole map. Pays ${CARTOGRAPHER_CRED} CRED.`, [
    { stat: 'scrapFound', item: 'all', n: SCRAP_SITES.length, verb: 'find', label: `Find all ${SCRAP_SITES.length} scrap piles`, lifetime: true },
  ], [], [], { optional: true, cred: CARTOGRAPHER_CRED }),
];

const TIER_MAX = 5;
/** Bump when contract ids / tiers are reshuffled so load() can migrate older saves. */
export const PROGRESSION_VERSION = 2;
const CONTRACT_IDS = new Set(CONTRACTS.map((c) => c.id));

function pieceName(type) {
  return pieceLook(type)?.name ?? type;
}

export class Progression {
  constructor() {
    this.tier = 1;
    this.done = new Set();
    this.unlockedPieces = new Set(STARTING_PIECES);
    this.unlockedZones = new Set(['dock']);
    this.sandbox = false;
    this.legend = false;
    this.baselines = {};
    this.comboBest = 0;
    this._cbs = [];
    this.snapshotTier(null, 1);
  }

  /** Most counters are measured from the snapshot taken when this tier opened. */
  progressOf(r, i, c, stats) {
    if (r.stat === 'bestMult' || r.fresh) return this.comboBest || 0;
    const base = r.lifetime ? 0 : this.baselines[c.tier]?.[c.id]?.[i] ?? 0;
    return Math.max(0, readReq(r, stats) - base);
  }

  snapshotTier(stats, tier = this.tier) {
    if (this.baselines[tier]) return;
    const snap = {};
    for (const c of this.contractsInTier(tier)) {
      snap[c.id] = c.reqs.map((r) => {
        if (tier === 1 || !stats || r.stat === 'bestMult' || r.fresh || r.lifetime) return 0;
        return readReq(r, stats);
      });
    }
    this.baselines[tier] = snap;
    this.comboBest = 0;
  }

  noteCombo(mult) {
    const m = Number(mult) || 0;
    if (m > this.comboBest) this.comboBest = m;
  }

  onUnlock(cb) { this._cbs.push(cb); return () => { this._cbs = this._cbs.filter((f) => f !== cb); }; }

  isPieceUnlocked(type) {
    if (this.sandbox || PIECES[type]?.fixed) return true;   // fixed world machines (Dispatch Terminals) are always live
    return this.unlockedPieces.has(type);
  }

  isZoneRewarded(id) { return this.unlockedZones.has(id); }

  lockReason(type) {
    if (this.isPieceUnlocked(type)) return null;
    const c = CONTRACTS.find((x) => x.pieces.includes(type));
    return c ? c.title : 'Locked';
  }

  contractsInTier(tier = this.tier) {
    return CONTRACTS.filter((c) => c.tier === tier);
  }

  _view(c, stats) {
    const parts = c.reqs.map((r, i) => {
      const have = stats ? this.progressOf(r, i, c, stats) : 0;
      return { ...r, label: reqLabel(r), have, need: r.n, frac: r.n > 0 ? Math.min(1, have / r.n) : 1 };
    });
    const frac = parts.length ? Math.min(...parts.map((p) => p.frac)) : 0;
    return {
      ...c,
      zoneLabels: (c.zones || []).map((id) => ZONE_LABELS[id] || id),
      pieceNames: (c.pieces || []).map(pieceName),
      parts,
      frac,
      complete: this.done.has(c.id),
    };
  }

  /** Current contracts with progress fractions. */
  /** Side contracts (optional) unlocked by tier, still open; they keep running in sandbox. */
  openSideContracts() {
    return CONTRACTS.filter((c) => c.optional && c.tier <= this.tier && !this.done.has(c.id));
  }

  active(stats) {
    if (this.sandbox) {
      const side = this.openSideContracts().map((c) => this._view(c, stats));
      return [this._view({
        id: 'sandbox', tier: TIER_MAX, title: 'Sandbox',
        text: 'Yard’s yours. Keep shipping trucks.',
        reqs: [{ stat: 'shipped', item: 'truck', n: 1, label: 'Keep shipping' }],
        pieces: [], zones: [], flavor: this.legend ? 'GRINDWORKS LEGEND' : '',
      }, stats), ...side];
    }
    return this.contractsInTier().map((c) => this._view(c, stats));
  }

  applyRewards(c) {
    const gainedP = [];
    const gainedZ = [];
    for (const t of c.pieces || []) {
      if (!this.unlockedPieces.has(t)) { this.unlockedPieces.add(t); gainedP.push(t); }
    }
    for (const z of c.zones || []) {
      if (!this.unlockedZones.has(z)) { this.unlockedZones.add(z); gainedZ.push(z); }
    }
    if (c.legend) {
      this.legend = true;
      this.sandbox = true;
      this.tier = TIER_MAX + 1;
      for (const t of Object.keys(PIECES || {})) {
        if (PIECES[t]?.static || PIECES[t]?.fixed) continue;
        if (!this.unlockedPieces.has(t)) { this.unlockedPieces.add(t); if (!gainedP.includes(t)) gainedP.push(t); }
      }
    }
    return { pieces: gainedP, zones: gainedZ };
  }

  /** Check stats; return newly completed contract views. */
  update(stats) {
    const newly = [];
    const pool = this.sandbox ? this.openSideContracts() : this.contractsInTier();
    for (const c of pool) {
      if (this.done.has(c.id)) continue;
      if (!reqsMet(c.reqs, stats, (r, i) => this.progressOf(r, i, c, stats))) continue;
      this.done.add(c.id);
      const gained = this.applyRewards(c);
      // One-time CRED payout, only here (load() rebuilds rewards without paying again).
      if (c.cred > 0 && stats) {
        stats.cred = (stats.cred || 0) + c.cred;
        stats.onEvent?.('cred', c.cred, null);
      }
      const view = { ...this._view(c, stats), ...gained, complete: true };
      newly.push(view);
      for (const cb of this._cbs) cb({ contract: view, pieces: gained.pieces, zones: gained.zones });
    }
    if (this.sandbox) return newly;
    const here = this.contractsInTier().filter((c) => !c.optional);
    if (here.length && here.every((c) => this.done.has(c.id)) && this.tier < TIER_MAX) {
      this.tier++;
      this.snapshotTier(stats);
    }
    return newly;
  }

  serialize() {
    return {
      v: PROGRESSION_VERSION,
      tier: this.tier,
      done: [...this.done],
      pieces: [...this.unlockedPieces],
      zones: [...this.unlockedZones],
      sandbox: this.sandbox,
      legend: this.legend,
      baselines: this.baselines,
      comboBest: this.comboBest,
    };
  }

  load(d) {
    if (!d) return this;
    // Saves from an older contract layout (no `v`): keep what was earned (pieces, zones, matching contract
    // ids), drop retired ids, re-derive the tier from the done set and re-snapshot baselines from live stats.
    const legacy = d.v !== PROGRESSION_VERSION;
    this.done = new Set((Array.isArray(d.done) ? d.done : []).filter((id) => CONTRACT_IDS.has(id)));
    this.tier = legacy ? 1 : Math.max(1, Math.min(TIER_MAX + 1, Number(d.tier) || 1));
    // older saves listed 'ledge' as a starting piece: fixed world pieces never sit in the build crate
    this.unlockedPieces = new Set([...(Array.isArray(d.pieces) ? d.pieces : STARTING_PIECES)].filter((t) => !PIECES[t]?.fixed));
    for (const t of STARTING_PIECES) this.unlockedPieces.add(t);
    this.unlockedZones = new Set([...(Array.isArray(d.zones) ? d.zones : ['dock'])]);
    this.unlockedZones.add('dock');
    this.sandbox = !!d.sandbox;
    this.legend = !!d.legend;
    this.baselines = legacy || !d.baselines || typeof d.baselines !== 'object' ? {} : d.baselines;
    this.comboBest = Number(d.comboBest) || 0;
    // rebuild full rewards (pieces, zones, legend/sandbox) from completed contracts
    for (const c of CONTRACTS) {
      if (!this.done.has(c.id)) continue;
      this.applyRewards(c);
    }
    if (!this.sandbox && this.tier > TIER_MAX) this.tier = TIER_MAX;
    while (this.tier < TIER_MAX && this.contractsInTier().every((c) => c.optional || this.done.has(c.id))) {
      this.tier++;
    }
    return this;
  }

  /**
   * Snapshot the current tier from live stats when a save had no baselines.
   * Call after stats.load — lifetime counters become the floor, so T3/T4
   * cannot complete from pre-tier shipments.
   */
  ensureBaselines(stats) {
    if (this.sandbox) return this;
    if (!this.baselines[this.tier]) this.snapshotTier(stats, this.tier);
    return this;
  }
}

/**
 * Hook completions into a running Game: unlock zones, toast, refresh palette.
 * `game` is expected to have `{ stats, world, hud, build }` (all optional).
 */
export function attachProgression(game, existing) {
  const p = existing instanceof Progression ? existing : (game.progression instanceof Progression ? game.progression : new Progression());
  game.progression = p;
  // Idempotent: New Game / Load install fresh Progression instances, but re-attaching the same
  // instance must never stack a second unlock listener (double toasts / double zone unlocks).
  if (p._gameHooked !== game) {
    p._gameHooked = game;
    p.onUnlock(({ contract, pieces, zones }) => {
      for (const id of zones) game.world?.unlockZone?.(id);
      game.hud?.celebrateUnlock?.({ contract, pieces, zones });
      const title = contract.legend ? (contract.flavor || 'GRINDWORKS LEGEND') : `CONTRACT ✓ ${contract.title}`;
      game.hud?.toast?.(title);
      if (contract.cred > 0) game.hud?.toast?.(`+${contract.cred} CRED`, 'info');
      game.build?.refreshHotbar?.();
      game.build?.refreshPalette?.();
      if (zones.length) game.queueDistrictBroadcast?.(zones); // GRIND FM stinger after the gate-drop beat
    });
  }
  game.hud?.bindProgression?.(p);
  for (const id of p.unlockedZones) {
    if (id !== 'dock') game.world?.unlockZone?.(id);
  }
  game.build?.refreshHotbar?.();
  return p;
}

export { ZONE_LABELS };
