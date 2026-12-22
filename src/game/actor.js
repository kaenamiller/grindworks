// An Actor is anything that skates through the factory and interacts with it: the player, or a Ghost.
// Both share the exact same interaction rules, which is what makes "your run becomes the machine" work.
import { BAG_CAP, CELL, ITEMS, ECONOMY } from '../config.js';
import { machineTouch, touchTrick, ENERGY_CAP, stokeFactor, isFinishedGood, shipItems, takeMasterwork, masterworkCount } from './machines.js';
import { scrapSiteKey } from '../world/map.js';

/** Trick-gated resource tuning (MAP.resources). */
export const RESOURCE_RULES = {
  copper: { per: 2, cooldown: 1.1, hint: 'HOLD GRAB FOR COPPER!', hintColor: '#3d8a7a', hintCd: 1.5 },
  carbon: { tickDist: 3.0, entryCd: 1.0, hint: 'MANUAL ACROSS FOR CARBON!', hintColor: '#e88a28', hintCd: 2.5 },
  resin: { per: 2, cooldown: 1.1, hint: 'FLIP OR SPIN FOR RESIN!', hintColor: '#b6df3b', hintCd: 1.5 },
};

/**
 * Normalise whatever the caller passed as the trick argument of Actor#interact into the unified
 * trickState shared by the Skater and Ghosts. A bare boolean (legacy) means `grinding`.
 * @returns {{ grinding:boolean, manual:boolean, flipping:boolean, grabbing:boolean, airborne:boolean,
 *   spinDeg:number, comboMult:number, comboPoints:number, comboKinds:number }}
 */
export function normalizeTrickState(t) { return touchTrick(t); }

export class Actor {
  constructor(name, isGhost = false) {
    this.name = name;
    this.isGhost = isGhost;
    this.bag = [];
    this.tally = { heat: 0, spin: 0, lift: 0, pressure: 0 };
    this.mult = 1;
    this.lastOreCell = -1;
    this.inside = new Set();
    this.shippedTotal = 0;
    this.onBagChanged = null;
    this.onTallyChanged = null;
    this.bagCap = ECONOMY.bagStart ?? BAG_CAP;
    this._scavDist = 0;
    this._scavX = null;
    this._scavZ = null;
    this._lastGrindCell = -1;
    this._gateCombo = false;
    // Factory Supercharge state.
    this.masterwork = {};          // { [itemId]: count } of Masterwork ✦ items in bag (bag stays plain ids)
    this.comboMachines = new Set(); // distinct crafting machines fed this unbroken combo (Hot Circuit)
    this.lastMachine = null;        // last crafting machine object fed (for combo-end energy banking)
    // Level-up perks (upgrades.js apply()): Yard Oxide bonus-item chance, Golden Stoke shipment bonus.
    this.bonusItemChance = this.bonusItemChance ?? 0;
    this.goldenStoke = this.goldenStoke ?? false;
    this.lastActivityTime = -Infinity;
    this.lastActivityKind = null;
    this.interactions = 0;
    this._stats = null;
    this.trick = normalizeTrickState(false); // last normalised trickState seen by interact()
    this._resCd = new Map();     // resource id -> { until, air } harvest cooldown / once-per-jump
    this._hintAt = {};           // resource type -> time the last teaching popup may repeat
    this._airSerial = 0;         // increments on each take-off (once-per-jump gating)
    this._wasAir = false;
    this._carbonRun = null;      // { id, dist, x, z } while manualing a blast grate
    this._carbonEntryAt = new Map();
  }

  resetTally() {
    this.tally.heat = this.tally.spin = this.tally.lift = this.tally.pressure = 0;
    this.comboMachines?.clear?.();
    this.onTallyChanged?.();
  }

  /** Record a productive factory interaction (deposit / pickup / stash / ship / mine). Used by Ghost.diagnostic(). */
  noteActivity(kind = 'interact') {
    this.interactions = (this.interactions || 0) + 1;
    this.lastActivityKind = kind;
    this.lastActivityTime = this._stats?.now ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
  }

  /** Seconds since the last productive interaction (Infinity if never). */
  idleTime(now = this._stats?.now) {
    if (!Number.isFinite(this.lastActivityTime) || now == null) return Infinity;
    return Math.max(0, now - this.lastActivityTime);
  }

  /** How many Masterwork ✦ items of `it` (or all) are currently in the bag. */
  masterworkHeld(it = null) {
    let total = 0;
    for (const [k, n] of Object.entries(this.masterwork || {})) {
      if (it && k !== it) continue;
      let have = 0; for (const x of this.bag) if (x === k) have++;
      total += Math.min(n, have);
    }
    return total;
  }

  /**
   * Combo end: bank leftover trick energy into the last crafting machine fed (up to ENERGY_CAP, stoked by
   * the current multiplier). Does NOT reset the tally — callers still call resetTally(). Returns popups.
   */
  bankEnergyToLastMachine() {
    const m = this.lastMachine;
    const pops = [];
    if (!m || !m.recipe || !m.energy) return pops;
    const sf = stokeFactor(this.mult, this.stokeCap ?? 4);
    let changed = false;
    for (const f of Object.keys(m.recipe.energy || {})) {
      const amt = this.tally[f];
      if (!(amt > 0)) continue;
      const room = Math.max(0, ENERGY_CAP - (m.energy[f] || 0));
      const use = Math.min(amt, room / sf);
      if (use <= 1e-6) continue;
      const give = use * sf;
      m.energy[f] = Math.min(ENERGY_CAP, (m.energy[f] || 0) + give);
      this.tally[f] = Math.max(0, amt - use);
      if (this.tally[f] < 1e-6) this.tally[f] = 0;
      changed = true;
      pops.push({ text: `BANKED +${give.toFixed(give % 1 ? 1 : 0)} ${f.toUpperCase()}`, flavor: f });
    }
    if (changed) { m.pulse = 1; this.noteActivity('bank'); this.onTallyChanged?.(); }
    return pops;
  }

  /** Remove every finished good from the bag and ship it via The Spur Express (+50% CRED). Returns popups. */
  spurExpressShip(stats) {
    const items = this.bag.filter(isFinishedGood);
    if (!items.length) return [];
    const masterwork = {};
    for (const it of new Set(items)) { const k = takeMasterwork(this, this.bag, it, Infinity); if (k) masterwork[it] = k; }
    for (let i = this.bag.length - 1; i >= 0; i--) if (isFinishedGood(this.bag[i])) this.bag.splice(i, 1);
    const pops = [{ text: 'EXPRESS SHIP +50%!', color: '#ffd624' }];
    shipItems(items, this, stats, { spurExpress: true, masterwork }, pops);
    this.onBagChanged?.();
    this.noteActivity('ship');
    return pops;
  }

  /**
   * Bail penalty: the whole bag (Masterwork ✦ marks included) hits the floor and is gone.
   * Returns what was spilled ({ items, masterwork }) so a VHS rewind can hand it back, or null if the bag was empty.
   */
  spillBag() {
    if (!this.bag.length) return null;
    const items = this.bag.slice(), masterwork = {};
    for (const it of new Set(items)) { const k = takeMasterwork(this, this.bag, it, Infinity); if (k) masterwork[it] = k; }
    this.bag.length = 0;
    this.onBagChanged?.();
    return { items, masterwork };
  }

  /** Undo a spillBag() (rewind): items go back in up to the bag cap, Masterwork marks with them. */
  restoreBag(spill) {
    if (!spill?.items?.length) return 0;
    const cap = this.bagCap ?? BAG_CAP;
    let n = 0;
    for (const it of spill.items) { if (this.bag.length >= cap) break; this.bag.push(it); n++; }
    if (!this.masterwork) this.masterwork = {};
    for (const [it, k] of Object.entries(spill.masterwork || {})) this.masterwork[it] = (this.masterwork[it] || 0) + k;
    for (const it of Object.keys(spill.masterwork || {})) masterworkCount(this, this.bag, it); // clamp to what fit
    this.onBagChanged?.();
    return n;
  }

  /** Rust deck: 35% chance to dig up one extra item on mine/scavenge. */
  _rustBonus() { return this.bonusItemChance > 0 && Math.random() < this.bonusItemChance; }

  addItem(it) {
    const cap = this.bagCap ?? BAG_CAP;
    if (this.bag.length >= cap) return false;
    this.bag.push(it);
    this.onBagChanged?.();
    return true;
  }

  /**
   * Per-frame world interaction. `fx` gets popups for feedback.
   * `trickState` is the unified { grinding, manual, flipping, grabbing, airborne, spinDeg, comboMult,
   * comboPoints, comboKinds } object (a bare boolean is still accepted and means `grinding`).
   */
  interact(world, x, y, z, trickState, stats, fx) {
    const trick = normalizeTrickState(trickState);
    const grinding = trick.grinding;
    this.trick = trick;
    this._stats = stats;
    if (!this.masterwork) this.masterwork = {};
    if (!this.comboMachines) this.comboMachines = new Set();
    const cell = world.cellIndexAt(x, z);
    const ore = world.oreAt?.(cell) ?? (world.ore?.has?.(cell) ? 'ore' : null);
    if (grinding && cell >= 0 && ore && world.railAtCell?.(cell)) {
      if (cell !== this.lastOreCell) {
        this.lastOreCell = cell;
        if (this.addItem(ore)) {
          stats.mine(ore, this);
          const col = ITEMS[ore]?.css ?? '#c45a8a';
          let n = 1;
          if (this._rustBonus() && this.addItem(ore)) { stats.mine(ore, this); n++; }
          fx?.pop(x, y + 1.6, z, `+${n > 1 ? n + ' ' : ''}${ore.toUpperCase()}`, col, this.isGhost);
          this.noteActivity('mine');
        }
      }
    } else if (!grinding) {
      this.lastOreCell = -1;
    }

    if (grinding) {
      const hit = world.nearestGrind?.(x, y, z, 0.8, 0.6, 0.6);
      const edge = hit && world.graph?.edges?.[hit.edge];
      const piece = edge?.piece, ptype = piece?.type;
      const yields = piece?.def?.yields ?? (ptype === 'crusherRow' ? 'scrap' : undefined);
      const finite = piece?.scrapRemaining != null;
      // A heap pays as soon as you lock on, then once per cell travelled as before.
      if (finite && (this._scavX == null || this._scavPiece !== piece)) this._scavDist = CELL;
      else if (this._scavX != null) this._scavDist += Math.hypot(x - this._scavX, z - this._scavZ);
      this._scavX = x; this._scavZ = z; this._scavPiece = piece;
      if (cell >= 0 && cell !== this._lastGrindCell) {
        this._lastGrindCell = cell;
        stats.grindOn?.(ptype, edge?.kind);
      }
      if (yields === 'scrap') {
        // Scrap piles are pure collectibles for the contract board — never placed in the player's bag.
        if (finite && !this.isGhost && (piece?.scrapRemaining ?? 0) > 0) {
          const found = stats.findScrapSite?.(scrapSiteKey(piece));
          stats.scavenge?.('scrap', 1, this);
          this.noteActivity('scavenge');
          if (found) fx?.pop(x, y + 2.2, z, `SCRAP PILE ${found.found}/${found.total}`, '#ffd624', false);
          else fx?.pop(x, y + 1.8, z, 'SCRAP COLLECTED', '#a85a32', false);
          world.takeScrap(piece, piece.scrapRemaining);
        }
        this._scavDist = 0;
      } else {
        while (this._scavDist >= CELL) {
          this._scavDist -= CELL;
          const remaining = piece?.scrapRemaining ?? Infinity;
          if (yields && remaining > 0 && this.addItem(yields)) {
            let n = 1;
            if (n < remaining && this._rustBonus() && this.addItem(yields)) n++;
            stats.scavenge?.(yields, n, this);
            const col = ITEMS[yields]?.css ?? '#a85a32';
            fx?.pop(x, y + 1.6, z, `+${n > 1 ? n + ' ' : ''}${yields.toUpperCase()}`, col, this.isGhost);
            this.noteActivity('scavenge');
          }
        }
      }
      // The Spur Express: grinding the Spur ships finished goods straight down the line.
      if (ptype === 'theSpur' && this.bag.some(isFinishedGood)) {
        const pops = this.spurExpressShip(stats);
        let k = 0;
        for (const pp of pops) { fx?.pop(x, y + 1.8 + k * 0.55, z, pp.text, pp.color ?? null, this.isGhost, pp.item, pp.flavor); k++; }
      }
    } else {
      this._scavDist = 0;
      this._scavX = this._scavZ = null;
      this._scavPiece = null;
      this._lastGrindCell = -1;
    }

    const hits = world.machinesAt(x, y, z);
    const nowInside = new Set();
    const now = stats?.now ?? world?.time ?? 0;
    if (!this._enterAt) this._enterAt = new Map();
    for (const p of hits) {
      if (p.machine.kind === 'stash') {
        const zone = grinding ? p.def.depositZone : p.def.pickupZone;
        if (zone) {
          const { u, v } = world.toLocal(p, x, z);
          const ly = y - (p.y0 ?? 0);
          if (u < zone.u0 || u > zone.u1 || v < zone.v0 || v > zone.v1 || ly < zone.y0 || ly > zone.y1) continue;
        }
      }
      nowInside.add(p.id);
      const entered = !this.inside.has(p.id);
      if (entered || !this._enterAt.has(p.id)) this._enterAt.set(p.id, now);
      // Crafting halls with a side Output Bay: the hall itself is intake-only (deposit + trick energy, no pickup).
      const mode = p.def?.outputZone ? 'in' : null;
      const pops = machineTouch(p.machine, this, stats, trick, { pieceId: p.id, entered, insideFor: now - this._enterAt.get(p.id), mode });
      this._machinePops(p, pops, x, y, z, stats, fx);
    }
    // Side Output Bays: free pass-through pickup of finished goods (no trick needed) — couriers sweep these.
    for (const p of world.outputBaysAt?.(x, y, z) ?? []) {
      const key = `${p.id}:out`;
      nowInside.add(key);
      const entered = !this.inside.has(key);
      if (entered || !this._enterAt.has(key)) this._enterAt.set(key, now);
      const pops = machineTouch(p.machine, this, stats, trick, { pieceId: key, entered, insideFor: now - this._enterAt.get(key), mode: 'out' });
      if (pops.length && !this.isGhost) stats?.onEvent?.('pickup', p.type || p.machine?.kind, this);
      this._machinePops(p, pops, x, y, z, stats, fx);
    }
    for (const id of this._enterAt.keys()) if (!nowInside.has(id)) this._enterAt.delete(id);
    this.inside = nowInside;
    this._resourceInteract(world, x, y, z, trick, stats, fx);
    if (nowInside.size && this.mult >= 6 && !this._gateCombo) {
      this._gateCombo = true;
      stats.gateCombo?.(this.mult);
    }
    if (this.mult < 6) this._gateCombo = false;
  }

  /** Popups, deposit events, bowl bursts and the machine flash for one machine / bay touch. */
  _machinePops(p, pops, x, y, z, stats, fx) {
    {
      if (pops.length) {
        const kind = p.type || p.def?.machine || p.machine?.kind;
        const fed = pops.some((pp) => !pp.hint && !pp.pickup && (pp.flavor || (typeof pp.text === 'string' && / IN$/.test(pp.text))));
        if (fed) {
          this.lastFed = kind;
          stats.lastDepositor = this;
          if (!this.isGhost) stats.onEvent?.('deposit', kind, this);
        }
        let k = 0;
        for (const pp of pops) {
          fx?.pop(x, y + (pp.hint ? 2.0 : 1.8) + k * 0.55, z, pp.text, pp.color ?? null, this.isGhost, pp.item, pp.flavor);
          k++;
        }
        if (pops.some((pp) => pp.burst)) {
          // Assembly Bowl finale: celebratory burst over the bowl.
          fx?.sparks?.(x, y + 1.4, z, 0x18d8ff, 22, 8);
          fx?.sparks?.(x, y + 1.4, z, 0xffd624, 18, 7);
          if (!this.isGhost) stats?.onEvent?.('bowlCharged', kind, this);
        }
        if (pops.some((pp) => !pp.hint)) fx?.machineFlash(p);
      }
    }
  }

  // ---------------- trick-gated resource nodes ----------------
  _resourceInteract(world, x, y, z, trick, stats, fx) {
    const now = stats?.now ?? world?.time ?? 0;
    if (trick.airborne && !this._wasAir) this._airSerial++;
    this._wasAir = trick.airborne;
    const nodes = world?.resourceNodesAt?.(x, y, z) ?? [];
    let carbonNode = null;
    for (const r of nodes) {
      if (r.type === 'copper') this._airHarvest(world, r, trick.airborne && trick.grabbing, trick.airborne, now, x, y, z, stats, fx);
      else if (r.type === 'resin') this._airHarvest(world, r, trick.airborne && trick.flipping, trick.airborne, now, x, y, z, stats, fx);
      else if (r.type === 'carbon' && !carbonNode) carbonNode = r;
    }
    this._carbonTick(world, carbonNode, trick, now, x, y, z, stats, fx);
  }

  /** Copper (airborne Grab) and Resin (airborne Flip / 180°+ Spin): once per jump, 1.1 s cooldown. */
  _airHarvest(world, r, ok, airborne, now, x, y, z, stats, fx) {
    const rule = RESOURCE_RULES[r.type];
    const cd = this._resCd.get(r.id);
    const spent = cd && (now < cd.until || cd.air === this._airSerial);
    if (ok) {
      if (spent) return;
      this._resCd.set(r.id, { until: now + rule.cooldown, air: this._airSerial });
      this._harvest(world, r, rule.per, x, y, z, stats, fx, now);
    } else if (airborne && !spent) this._hint(r.type, now, x, y, z, fx);
  }

  /** Carbon: +1 on the first manual onto a grate, then +1 per 3 m manualled across it. */
  _carbonTick(world, r, trick, now, x, y, z, stats, fx) {
    const rule = RESOURCE_RULES.carbon;
    if (!r || !trick.manual || trick.airborne || trick.grinding) {
      // Just fell / stepped out of a grate manual (bail, balance loss): they know the trick — no nag.
      if (this._carbonRun) this._hintAt.carbon = Math.max(this._hintAt.carbon ?? -Infinity, now + rule.hintCd);
      this._carbonRun = null;
      if (r && !trick.airborne && !trick.grinding && !trick.manual) this._hint('carbon', now, x, y, z, fx);
      return;
    }
    let run = this._carbonRun;
    if (!run || run.id !== r.id) {
      run = this._carbonRun = { id: r.id, dist: 0, x, z };
      const last = this._carbonEntryAt.get(r.id) ?? -Infinity;
      this._carbonEntryAt.set(r.id, now);
      if (now - last >= rule.entryCd) this._harvest(world, r, 1, x, y, z, stats, fx, now);
      return;
    }
    run.dist += Math.hypot(x - run.x, z - run.z);
    run.x = x; run.z = z;
    while (run.dist >= rule.tickDist) {
      run.dist -= rule.tickDist;
      this._harvest(world, r, 1, x, y, z, stats, fx, now);
    }
  }

  _harvest(world, r, want, x, y, z, stats, fx, now) {
    const item = r.type;
    let n = 0;
    for (let k = 0; k < want; k++) if (this.addItem(item)) { stats?.mine?.(item, this); n++; } else break;
    if (n > 0 && this._rustBonus() && this.addItem(item)) { stats?.mine?.(item, this); n++; }
    if (n > 0) {
      const col = ITEMS[item]?.css ?? '#ffffff';
      fx?.pop(x, y + 1.6, z, `+${n > 1 ? n + ' ' : ''}${item.toUpperCase()}`, col, this.isGhost);
      this.noteActivity('mine');
      world?.flashResource?.(r.id, 1);
    } else if (!this.isGhost && now >= (this._hintAt.full ?? -Infinity)) {
      this._hintAt.full = now + 1.5;
      fx?.pop(x, y + 1.6, z, 'BAG FULL', '#9aa3b2', false);
      world?.flashResource?.(r.id, 0.35);
    }
    return n;
  }

  _hint(type, now, x, y, z, fx) {
    if (this.isGhost) return;
    const rule = RESOURCE_RULES[type];
    if (now < (this._hintAt[type] ?? -Infinity)) return;
    this._hintAt[type] = now + rule.hintCd;
    fx?.pop(x, y + 2.0, z, rule.hint, rule.hintColor, false);
  }
}
