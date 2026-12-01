// An Actor is anything that skates through the factory and interacts with it: the player, or a Ghost.
// Both share the exact same interaction rules, which is what makes "your run becomes the machine" work.
import { BAG_CAP, CELL, ITEMS, ECONOMY } from '../config.js';
import { machineTouch, ENERGY_CAP, stokeFactor, isFinishedGood, shipItems, takeMasterwork } from './machines.js';
import { scrapSiteKey } from '../world/map.js';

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
    this.deckPerk = this.deckPerk ?? null; // 'rust' | 'gold' | 'hazard' … set by the deck/shop layer
    this.lastActivityTime = -Infinity;
    this.lastActivityKind = null;
    this.interactions = 0;
    this._stats = null;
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

  /** Rust deck: 35% chance to dig up one extra item on mine/scavenge. */
  _rustBonus() { return this.deckPerk === 'rust' && Math.random() < 0.35; }

  addItem(it) {
    const cap = this.bagCap ?? BAG_CAP;
    if (this.bag.length >= cap) return false;
    this.bag.push(it);
    this.onBagChanged?.();
    return true;
  }

  /** Per-frame world interaction. `fx` gets popups for feedback. */
  interact(world, x, y, z, grinding, stats, fx) {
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
      while (this._scavDist >= CELL) {
        this._scavDist -= CELL;
        const remaining = piece?.scrapRemaining ?? Infinity;
        if (yields && remaining > 0 && this.addItem(yields)) {
          let n = 1;
          // Crusher Row grinds out double scrap; the Rust deck sometimes digs up one more.
          if (ptype === 'crusherRow' && yields === 'scrap' && n < remaining && this.addItem(yields)) n++;
          if (n < remaining && this._rustBonus() && this.addItem(yields)) n++;
          stats.scavenge?.(yields, n, this);
          const col = ITEMS[yields]?.css ?? '#a85a32';
          fx?.pop(x, y + 1.6, z, `+${n > 1 ? n + ' ' : ''}${yields.toUpperCase()}`, col, this.isGhost);
          this.noteActivity('scavenge');
          // First scrap out of a map site marks it found (player only; refills never re-count).
          const found = finite && !this.isGhost ? stats.findScrapSite?.(scrapSiteKey(piece)) : null;
          if (found) fx?.pop(x, y + 2.4, z, `SCRAP PILE FOUND ${found.found}/${found.total}`, '#ffd624', false);
          if (finite) world.takeScrap(piece, n);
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
      const pops = machineTouch(p.machine, this, stats, grinding, { pieceId: p.id });
      if (pops.length) {
        const kind = p.type || p.def?.machine || p.machine?.kind;
        const fed = pops.some((pp) => pp.flavor || (typeof pp.text === 'string' && pp.text.includes(' IN')));
        if (fed) {
          this.lastFed = kind;
          stats.lastDepositor = this;
          if (!this.isGhost) stats.onEvent?.('deposit', kind, this);
        }
        let k = 0;
        for (const pp of pops) {
          fx?.pop(x, y + 1.8 + k * 0.55, z, pp.text, pp.color ?? null, this.isGhost, pp.item, pp.flavor);
          k++;
        }
        fx?.machineFlash(p);
      }
    }
    this.inside = nowInside;
    if (nowInside.size && this.mult >= 6 && !this._gateCombo) {
      this._gateCombo = true;
      stats.gateCombo?.(this.mult);
    }
    if (this.mult < 6) this._gateCombo = false;
  }
}
