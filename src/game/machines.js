// Recipes + machine simulation. Machines are fed by actors (player OR ghosts) passing through their zone:
// they deposit matching cargo and donate trick energy in the hall's intake / trick zone, and pick up finished goods
// on the hall's separate side Output Bay (ctx.mode 'in' / 'out'; no mode = legacy single-zone behaviour).
import { BAG_CAP, ECONOMY, ITEMS } from '../config.js';

export const IN_CAP = 12, OUT_CAP = 12, ENERGY_CAP = 60;
export const STASH_CAP = 24;

/**
 * Multi-input recipes (max 2 inputs). `input` is the first input id (compat for world.drawLabel).
 * Raw → finale: ore → ingot → plate → gear; copper → wire; wire + gear → motor; ingot + carbon → steel;
 * steel + resin → bearing; motor + bearing → truck.
 * `depositTrick` (grind | manual | flip | grab | combo) gates depositing inputs (and shipping at Dispatch): see
 * machineTouch. Picking up finished output is never gated.
 */
export const RECIPES = {
  smelter: { name: 'Smelter', inputs: { ore: 1 }, input: 'ore', output: 'ingot', energy: { heat: 4 }, time: 1.4, depositTrick: 'grind' },
  press: { name: 'Press', inputs: { ingot: 1 }, input: 'ingot', output: 'plate', energy: { pressure: 3 }, time: 1.4, depositTrick: 'manual' },
  mill: { name: 'Mill', inputs: { plate: 1 }, input: 'plate', output: 'gear', energy: { spin: 3, lift: 2 }, time: 2.0, depositTrick: 'flip' },
  drawer: { name: 'Drawer', inputs: { copper: 1 }, input: 'copper', output: 'wire', energy: { pressure: 2, heat: 2 }, time: 1.3, depositTrick: 'manual' },
  winder: { name: 'Winder', inputs: { wire: 1, gear: 1 }, input: 'wire', output: 'motor', energy: { lift: 4 }, time: 1.8, depositTrick: 'grab' },
  foundry: { name: 'Foundry', inputs: { ingot: 1, carbon: 1 }, input: 'ingot', output: 'steel', energy: { heat: 6 }, time: 1.8, depositTrick: 'grind' },
  lathe: { name: 'Lathe', inputs: { steel: 1, resin: 1 }, input: 'steel', output: 'bearing', energy: { spin: 5 }, time: 2.2, depositTrick: 'flip' },
  assembler: { name: 'Assembler', inputs: { motor: 1, bearing: 1 }, input: 'motor', output: 'truck', energy: { heat: 2, spin: 2, lift: 2, pressure: 2 }, time: 2.8, depositTrick: 'combo' },
};

export function stokeFactor(mult, cap = 4) {
  const c = Number.isFinite(cap) && cap > 0 ? cap : 4;
  return Math.min(c, 1 + (ECONOMY.stokeBonus ?? 0.25) * Math.max(0, (Number(mult) || 1) - 1));
}

/** Player-facing teaching cue per deposit trick (never shown for Ghosts). */
export const TRICK_HINTS = {
  grind: 'GRIND RAIL TO DEPOSIT!',
  manual: 'MANUAL RUNWAY TO DEPOSIT!',
  flip: 'FLIP / SPIN GAP TO DEPOSIT!',
  grab: 'VERT GRAB TO DEPOSIT!',
  combo: 'COMBO ×3 (2+ TRICKS) TO ASSEMBLE!',
};
export const SHIP_HINT = 'GRIND RAIL TO SHIP!';
const HINT_COLOR = { grind: '#ff9f2e', manual: '#ffd624', flip: '#b6df3b', grab: '#3affd0', combo: '#18d8ff' };
export const HINT_COOLDOWN = 1.8;
export const HINT_GRACE = 0.6; // s inside a machine zone before a teaching cue may show
/** Assembly Bowl: idle seconds before bowlCharge starts to decay, decay rate (per s), charge per combo step. */
export const BOWL = { idleDecayAfter: 6, decay: 0.12, perStep: 0.2, perKind: 0.1, comboMult: 3, comboKinds: 2 };

/**
 * Normalise the trick argument of machineTouch: the unified trickState object, or a legacy boolean (= grinding).
 * @returns {{ grinding:boolean, manual:boolean, flipping:boolean, grabbing:boolean, airborne:boolean,
 *   spinDeg:number, comboMult:number, comboPoints:number, comboKinds:number }}
 */
export function touchTrick(t) {
  if (t == null || typeof t !== 'object') {
    return { grinding: !!t, manual: false, flipping: false, grabbing: false, airborne: false, spinDeg: 0, comboMult: 1, comboPoints: 0, comboKinds: 0 };
  }
  const kinds = t.comboKinds;
  return {
    grinding: !!t.grinding, manual: !!t.manual, flipping: !!t.flipping, grabbing: !!t.grabbing, airborne: !!t.airborne,
    spinDeg: Number.isFinite(t.spinDeg) ? t.spinDeg : 0,
    comboMult: Number.isFinite(t.comboMult) ? Math.max(1, t.comboMult) : 1,
    comboPoints: Number.isFinite(t.comboPoints) ? t.comboPoints : 0,
    comboKinds: typeof kinds === 'number' ? kinds : kinds?.size ?? (Array.isArray(kinds) ? kinds.length : 0),
  };
}
/** A multi-trick combo big enough to assemble a Truck on its own (×3 with 2+ trick kinds). */
export const comboReady = (t) => (t?.comboMult ?? 1) >= BOWL.comboMult && (t?.comboKinds ?? 0) >= BOWL.comboKinds;
/** Does trick state `t` satisfy deposit trick `kind`? (combo also accepts a fully charged bowl, see machineTouch.) */
export function trickMeets(kind, t) {
  switch (kind) {
    case 'grind': return !!t.grinding;
    case 'manual': return !!t.manual;
    case 'flip': return !!t.flipping;
    case 'grab': return !!t.grabbing;
    case 'combo': return comboReady(t);
    default: return true;
  }
}
/** The deposit trick a machine kind requires ('ship' ships on grind). */
export function depositTrickOf(kind) {
  if (kind === 'ship' || kind === 'stash') return 'grind';
  return RECIPES[kind]?.depositTrick ?? null;
}

/** Overclock tiers: 0 = normal, 1 = OVERDRIVE, 2 = REDLINE. */
export const OVERCLOCK_SPEED = [1, 1.5, 2.25];
export const OVERCLOCK_NAMES = ['', 'OVERDRIVE', 'REDLINE'];
export const HOT_CIRCUIT_TIME = 12;
const FINISHED_GOODS = new Set(['bearing', 'motor', 'truck']);
export function isFinishedGood(it) { return FINISHED_GOODS.has(it); }

/** Combined craft speed multiplier for a machine (overclock × hot circuit × freight rush). */
export function machineSpeedMul(m, stats) {
  if (!m) return 1;
  const oc = m.overclockTier === 2 ? 2.25 : m.overclockTier === 1 ? 1.5 : 1;
  return oc * (1 + (m.circuitBonus || 0)) * (stats?.isRushActive?.() ? 1.5 : 1);
}

// ---- Masterwork bookkeeping on actors / stashes: `{ [itemId]: count }`, clamped to what is actually held. ----
function countIn(list, it) { let n = 0; for (const x of list) if (x === it) n++; return n; }
/** How many of `it` held in `list` are Masterwork (clamped to the real count). */
export function masterworkCount(holder, list, it) {
  const mw = holder?.masterwork;
  if (!mw || !mw[it]) return 0;
  const n = Math.min(mw[it], countIn(list, it));
  if (n !== mw[it]) { if (n > 0) mw[it] = n; else delete mw[it]; }
  return n;
}
/** Remove up to `n` Masterwork marks of `it` from `holder`; returns how many were removed. */
export function takeMasterwork(holder, list, it, n) {
  const have = masterworkCount(holder, list, it);
  const k = Math.min(have, Math.max(0, n));
  if (k > 0) { holder.masterwork[it] = have - k; if (!holder.masterwork[it]) delete holder.masterwork[it]; }
  return k;
}
function addMasterwork(holder, it, n) {
  if (!holder || n <= 0) return;
  if (!holder.masterwork) holder.masterwork = {};
  holder.masterwork[it] = (holder.masterwork[it] || 0) + n;
}

function firstInputOf(r) {
  if (!r) return null;
  if (r.input) return r.input;
  const keys = Object.keys(r.inputs || {});
  return keys[0] ?? null;
}

function normalizeRecipe(r) {
  if (!r) return r;
  if (r.inputs) {
    const input = firstInputOf(r);
    return { ...r, input, inputs: r.inputs };
  }
  const input = r.input;
  const inputs = input ? { [input]: 1 } : {};
  return { ...r, input, inputs };
}

/** Repair old single-buffer saves and missing recipe objects. Safe to call every tick. */
export function normalizeMachine(m) {
  if (!m || m.kind === 'ship') return m;
  if (m.kind === 'stash') {
    m.cap = STASH_CAP;
    if (!Array.isArray(m.items)) m.items = [];
    if (m.items.length > m.cap || m.items.some(it => !Object.hasOwn(ITEMS, it))) m.items = m.items.filter(it => Object.hasOwn(ITEMS, it)).slice(0, m.cap);
    if (m.filter === undefined || (m.filter !== null && !Object.hasOwn(ITEMS, m.filter))) m.filter = null;
    if (!m.masterwork || typeof m.masterwork !== 'object') m.masterwork = {};
    return m;
  }
  const rec = RECIPES[m.kind] ? normalizeRecipe(RECIPES[m.kind]) : normalizeRecipe(m.recipe);
  m.recipe = rec;
  if (!m.energy) m.energy = { heat: 0, spin: 0, lift: 0, pressure: 0 };
  for (const f of ['heat', 'spin', 'lift', 'pressure']) if (m.energy[f] == null) m.energy[f] = 0;
  if (!m.inBufs) m.inBufs = {};
  if (rec?.inputs) {
    // Saves from older recipe sets (e.g. Foundry ingot + scrap) carry buffers for inputs this machine no longer takes.
    for (const it of Object.keys(m.inBufs)) if (!(it in rec.inputs)) delete m.inBufs[it];
    for (const it of Object.keys(rec.inputs)) {
      if (m.inBufs[it] == null) m.inBufs[it] = 0;
    }
    const sum = Object.values(m.inBufs).reduce((a, b) => a + (b || 0), 0);
    if (sum === 0 && typeof m.inBuf === 'number' && m.inBuf > 0 && rec.input) {
      m.inBufs[rec.input] = m.inBuf;
    }
  }
  const first = rec?.input;
  if (first) m.inBuf = m.inBufs[first] ?? m.inBuf ?? 0;
  if (!Number.isFinite(m.overclock)) m.overclock = 0;
  if (![0, 1, 2].includes(m.overclockTier)) m.overclockTier = 0;
  if (!Number.isFinite(m.circuitBonus)) m.circuitBonus = 0;
  if (!Number.isFinite(m.circuitTimer)) m.circuitTimer = 0;
  if (!Number.isFinite(m.masterworkOut)) m.masterworkOut = 0;
  m.masterworkOut = Math.max(0, Math.min(m.masterworkOut, m.outBuf || 0));
  if (typeof m.masterworkPending !== 'boolean') m.masterworkPending = false;
  if (m.filter === undefined) m.filter = null;
  if (rec?.depositTrick === 'combo') {
    m.bowlCharge = Number.isFinite(m.bowlCharge) ? Math.max(0, Math.min(1, m.bowlCharge)) : 0;
    if (!Number.isFinite(m.bowlIdle)) m.bowlIdle = 0;
    if (!Number.isFinite(m.bowlBurst)) m.bowlBurst = 0;
  }
  return m;
}

export function createMachineState(kind) {
  if (kind === 'ship') return { kind, shipped: {} };
  if (kind === 'stash') return { kind, items: [], cap: STASH_CAP, filter: null, masterwork: {} };
  const recipe = RECIPES[kind] ? normalizeRecipe(RECIPES[kind]) : null;
  const inBufs = {};
  if (recipe) for (const it of Object.keys(recipe.inputs)) inBufs[it] = 0;
  return {
    kind, recipe, inBufs, inBuf: 0, outBuf: 0,
    energy: { heat: 0, spin: 0, lift: 0, pressure: 0 },
    busy: false, progress: 0, made: 0, pulse: 0, starve: null,
    overclock: 0, overclockTier: 0, circuitBonus: 0, circuitTimer: 0,
    masterworkOut: 0, masterworkPending: false, filter: null,
    ...(recipe?.depositTrick === 'combo' ? { bowlCharge: 0, bowlIdle: 0, bowlBurst: 0 } : {}),
  };
}

function missingInputs(m) {
  const r = m.recipe;
  if (!r?.inputs) return [];
  return Object.entries(r.inputs).filter(([it, n]) => (m.inBufs[it] || 0) < n).map(([it]) => it);
}

function missingEnergy(m) {
  const r = m.recipe;
  if (!r?.energy) return [];
  return Object.entries(r.energy).filter(([f, n]) => (m.energy[f] || 0) < n - 1e-6).map(([f]) => f);
}

/** Smart stash crate: filtered dumps, filtered or balanced round-robin grabs. */
function stashTouch(m, actor, grinding, pops) {
  normalizeMachine(m);
  const filter = m.filter;
  let moved = 0;
  if (grinding) {
    let room = m.cap - m.items.length;
    const before = {};
    for (const it of Object.keys(actor.masterwork || {})) before[it] = masterworkCount(actor, actor.bag, it);
    for (let i = 0; i < actor.bag.length && room > 0;) {
      const it = actor.bag[i];
      if (filter && it !== filter) { i++; continue; }
      actor.bag.splice(i, 1);
      m.items.push(it);
      room--; moved++;
    }
    // Masterwork marks the bag can no longer back up travel into the crate.
    if (moved) for (const [it, n] of Object.entries(before)) addMasterwork(m, it, n - masterworkCount(actor, actor.bag, it));
  } else {
    let room = Math.max(0, (actor.bagCap ?? BAG_CAP) - actor.bag.length);
    const grab = (it) => {
      const idx = m.items.indexOf(it);
      if (idx < 0) return false;
      m.items.splice(idx, 1);
      actor.bag.push(it);
      // Masterwork first: if the crate holds marks for this item, the grabbed one carries one.
      if (takeMasterwork(m, m.items.concat(it), it, 1)) addMasterwork(actor, it, 1);
      room--; moved++;
      return true;
    };
    if (filter) {
      while (room > 0 && grab(filter)) { /* keep grabbing */ }
    } else {
      // Round-robin across distinct item types so 2-input machines downstream never starve on one input.
      let progressed = true;
      while (room > 0 && m.items.length && progressed) {
        progressed = false;
        const types = [...new Set(m.items)];
        for (const it of types) {
          if (room <= 0) break;
          if (grab(it)) progressed = true;
        }
      }
    }
  }
  if (moved > 0) {
    actor.onBagChanged?.();
    actor.noteActivity?.('stash');
    pops.push({ text: `+${moved} ${grinding ? 'STASHED' : 'GRABBED'}${filter ? ' ' + filter.toUpperCase() : ''}`, color: '#b8d69c' });
  }
  return pops;
}

/** Ship every item in `items` (array of ids, removed from actor.bag by caller) and push popups. */
export function shipItems(items, actor, stats, opts = {}, pops = []) {
  const counts = {};
  for (const it of items) counts[it] = (counts[it] || 0) + 1;
  for (const [it, n] of Object.entries(counts)) {
    const masterworkN = opts.masterwork?.[it] || 0;
    const cred = stats.ship(it, n, actor, { ...opts, masterworkN });
    pops.push({ text: `SHIPPED ${n} ${it.toUpperCase()}${masterworkN ? ` (✦${masterworkN})` : ''}`, item: it });
    if (cred) pops.push({ text: `+${cred} CRED` });
  }
  return counts;
}

function nowOf(stats) {
  return stats?.now ?? (typeof performance !== 'undefined' ? performance.now() / 1000 : 0);
}

/** Player-only teaching popup, rate-limited per machine (HINT_COOLDOWN s). */
function teach(m, actor, stats, ctx, text, color, pops, cd = HINT_COOLDOWN) {
  if (!actor || actor.isGhost) return;
  // Give the skater a beat to line up the trick after entering the hall before nagging.
  if (Number.isFinite(ctx?.insideFor) && ctx.insideFor < HINT_GRACE) return;
  const now = nowOf(stats), key = ctx?.pieceId ?? m;
  const at = actor._machineHintAt ??= new Map();
  if (now < (at.get(key) ?? -Infinity)) return;
  at.set(key, now + cd);
  pops.push({ text, color, hint: true });
}

/**
 * Assembly Bowl charge: every new combo step / trick kind landed inside the bowl adds charge; a ×3 combo with
 * 2+ trick kinds fills it outright. Returns the charge gained this touch.
 */
function chargeBowl(m, actor, trick, ctx) {
  const st = actor._bowl ??= { key: null, mult: 1, kinds: 0 };
  const key = ctx?.pieceId ?? m;
  if (st.key !== key || ctx?.entered || trick.comboMult < st.mult || trick.comboKinds < st.kinds) {
    // fresh visit (or the combo ended): baseline on what the actor carried in
    st.key = key; st.mult = trick.comboMult; st.kinds = trick.comboKinds;
  }
  const before = m.bowlCharge || 0;
  let gain = BOWL.perStep * Math.max(0, trick.comboMult - st.mult) + BOWL.perKind * Math.max(0, trick.comboKinds - st.kinds);
  st.mult = trick.comboMult; st.kinds = trick.comboKinds;
  if (comboReady(trick)) gain = Math.max(gain, 1 - before);
  if (gain > 0) m.bowlCharge = Math.min(1, before + gain);
  if (gain > 0 || trick.grinding || trick.manual || trick.flipping || trick.grabbing || trick.airborne) m.bowlIdle = 0;
  return (m.bowlCharge || 0) - before;
}

/**
 * Called every frame an actor is inside a machine zone. Returns a list of {text, color} popups
 * (teaching cues carry `hint: true`).
 * `trick` is the unified trickState ({ grinding, manual, flipping, grabbing, airborne, spinDeg, comboMult,
 * comboPoints, comboKinds }); a bare boolean is still accepted and means `grinding`.
 * Depositing inputs (and shipping at Dispatch) needs the recipe's `depositTrick`; picking up finished
 * output never does. Optional `ctx` = { pieceId, entered } identifies the machine for Hot Circuit tracking,
 * teaching-cue cooldowns and Assembly Bowl visits (falls back to the machine object).
 */
export function machineTouch(m, actor, stats, trickArg = false, ctx = null) {
  const pops = [];
  const trick = touchTrick(trickArg);
  const mode = ctx?.mode ?? null; // 'in' = intake / trick zone only · 'out' = side Output Bay only · null = legacy (both)
  if (m.kind === 'stash') return stashTouch(m, actor, trick.grinding, pops);
  if (m.kind === 'ship') {
    if (actor.bag.length === 0) return pops;
    if (!trick.grinding) { teach(m, actor, stats, ctx, SHIP_HINT, HINT_COLOR.grind, pops); return pops; }
    const items = actor.bag.slice();
    const masterwork = {};
    for (const it of new Set(items)) { const k = takeMasterwork(actor, items, it, Infinity); if (k) masterwork[it] = k; }
    actor.bag.length = 0;
    const counts = shipItems(items, actor, stats, { masterwork }, pops);
    for (const [it, n] of Object.entries(counts)) m.shipped[it] = (m.shipped[it] || 0) + n;
    actor.onBagChanged?.();
    actor.noteActivity?.('ship');
    return pops;
  }
  normalizeMachine(m);
  const r = m.recipe;
  if (!r) return pops;
  if (mode === 'out') return pickupOutput(m, actor, r, pops);
  const need = r.depositTrick ?? null;
  const combo = need === 'combo';
  let chargeCue = false;
  if (combo) {
    const gained = chargeBowl(m, actor, trick, ctx);
    if (gained > 1e-6 && m.bowlCharge < 1 && actor.bag.some((it) => r.inputs?.[it])) {
      const n = pops.length;
      teach(m, actor, stats, { pieceId: `${ctx?.pieceId ?? 'm'}:charge` }, `BOWL CHARGE ${Math.round(m.bowlCharge * 100)}%`, HINT_COLOR.combo, pops, 0.35);
      chargeCue = pops.length > n;
    }
  }
  const allow = combo ? (m.bowlCharge >= 1 - 1e-6 || comboReady(trick)) : (!need || trickMeets(need, trick));
  let dep = 0;
  const deposited = {};
  let wanted = false;
  for (let i = actor.bag.length - 1; i >= 0; i--) {
    const it = actor.bag[i];
    const want = r.inputs?.[it];
    if (!want) continue;
    if ((m.inBufs[it] || 0) >= IN_CAP) continue;
    wanted = true;
    if (!allow) continue;
    actor.bag.splice(i, 1);
    m.inBufs[it] = (m.inBufs[it] || 0) + 1;
    deposited[it] = (deposited[it] || 0) + 1;
    dep++;
  }
  if (wanted && !allow && !chargeCue) {
    const partial = combo && m.bowlCharge > 0.005;
    teach(m, actor, stats, ctx, partial ? `BOWL CHARGE ${Math.round(m.bowlCharge * 100)}%` : TRICK_HINTS[need], HINT_COLOR[need], pops);
  }
  if (combo && dep) {
    pops.push({ text: 'BOWL CHARGED! TRUCK ASSEMBLING!', color: '#18d8ff', burst: true });
    m.bowlCharge = 0; m.bowlIdle = 0; m.bowlBurst = 1;
    if (actor._bowl) { actor._bowl.mult = trick.comboMult; actor._bowl.kinds = trick.comboKinds; }
  }
  // Masterwork inputs are consumed as raw material: drop marks the bag can no longer back up.
  for (const it of Object.keys(deposited)) masterworkCount(actor, actor.bag, it);
  if (r.input) m.inBuf = m.inBufs[r.input] || 0;
  for (const [it, n] of Object.entries(deposited)) pops.push({ text: `+${n} ${it.toUpperCase()} IN`, item: it });

  const energyWasMissing = missingEnergy(m).length > 0;
  const sf = stokeFactor(actor.mult, actor.stokeCap ?? 4);
  let gaveEnergy = false;
  for (const f of Object.keys(r.energy || {})) {
    const amt = actor.tally[f];
    if (amt > 0) {
      const room = Math.max(0, ENERGY_CAP - (m.energy[f] || 0));
      const use = Math.min(amt, room / sf);
      if (use <= 1e-6) continue;
      const give = use * sf;
      m.energy[f] = Math.min(ENERGY_CAP, (m.energy[f] || 0) + give);
      actor.tally[f] = Math.max(0, amt - use);
      if (actor.tally[f] < 1e-6) actor.tally[f] = 0;
      gaveEnergy = true;
      m.lastStoke = sf; m.lastFeedGhost = !!actor.isGhost; m.lastFeedMult = actor.mult || 1;
      pops.push({ text: `+${give.toFixed(give % 1 ? 1 : 0)} ${f.toUpperCase()}`, flavor: f });
      actor.onTallyChanged?.();
    }
  }

  if (dep || gaveEnergy) {
    actor.lastMachine = m;
    const mult = actor.mult || 1;
    // Overclock / Redline.
    const durMul = actor.overclockMul ?? 1;
    if (mult >= 8 || actor.special) {
      const fresh = m.overclockTier !== 2;
      m.overclockTier = 2;
      m.overclock = Math.max(m.overclock || 0, 10 * durMul);
      if (fresh) { pops.push({ text: 'REDLINE 2.25×!', color: '#ff3b7f' }); stats?.noteRedline?.(); }
    } else if (mult >= 4) {
      const fresh = (m.overclockTier || 0) < 1;
      if ((m.overclockTier || 0) < 2) m.overclockTier = 1;
      m.overclock = Math.max(m.overclock || 0, 6 * durMul);
      if (fresh) pops.push({ text: 'OVERDRIVE 1.5×!', color: '#ffd624' });
    }
    // Masterwork: this touch completed the recipe's energy at a big combo.
    if (gaveEnergy && energyWasMissing && !missingEnergy(m).length && (mult >= 6 || actor.special) && !m.masterworkPending) {
      m.masterworkPending = true;
      pops.push({ text: '✦ MASTERWORK READY', color: '#ffd624' });
    }
    // Hot Circuit: distinct crafting machines fed in one unbroken combo.
    const key = ctx?.pieceId ?? m;
    if (!actor.comboMachines) actor.comboMachines = new Set();
    if (!actor.comboMachines.has(key)) {
      actor.comboMachines.add(key);
      const size = actor.comboMachines.size;
      if (size >= 3) {
        m.circuitBonus = Math.min(1.0, (size - 1) * 0.25);
        m.circuitTimer = HOT_CIRCUIT_TIME;
        pops.push({ text: 'HOT CIRCUIT ×' + size + '!', color: '#18d8ff' });
        stats?.noteHotCircuit?.(size);
      }
    }
  }

  // Split flow: the intake / trick zone never hands out finished goods — they wait on the side Output Bay.
  let got = 0;
  if (mode === 'in') {
    if (m.outBuf > 0 && actor.bag.length < (actor.bagCap ?? BAG_CAP)) {
      teach(m, actor, stats, { ...ctx, pieceId: `${ctx?.pieceId ?? 'm'}:bay` }, `${r.output.toUpperCase()} READY · ROLL THE SIDE OUTPUT BAY`, BAY_HINT_COLOR, pops, 4);
    }
  } else got = takeOutput(m, actor, r, pops);
  if (dep || got) { actor.onBagChanged?.(); m.pulse = 1; }
  if (dep || got || gaveEnergy) actor.noteActivity?.(dep || gaveEnergy ? 'deposit' : 'pickup');
  return pops;
}

const BAY_HINT_COLOR = '#5cffd0';
/** Move finished goods (Masterwork first) from the machine's output buffer into the bag. Returns the count. */
function takeOutput(m, actor, r, pops) {
  let got = 0, gotMw = 0;
  const cap = actor.bagCap ?? BAG_CAP;
  while (m.outBuf > 0 && actor.bag.length < cap) {
    // Masterwork items sit on top of the output buffer and come out first.
    if ((m.masterworkOut || 0) > 0) { m.masterworkOut--; gotMw++; }
    m.outBuf--; actor.bag.push(r.output); got++;
  }
  if (gotMw) addMasterwork(actor, r.output, gotMw);
  if (got) { pops.push({ text: `+${got} ${r.output.toUpperCase()}${gotMw ? ` ✦${gotMw}` : ''}`, item: r.output, pickup: true }); m.bayPulse = 1; }
  return got;
}
/** Side Output Bay touch: free pass-through pickup (no trick), never deposits or takes energy. */
function pickupOutput(m, actor, r, pops) {
  const got = takeOutput(m, actor, r, pops);
  if (got) { actor.onBagChanged?.(); m.pulse = 1; actor.noteActivity?.('pickup'); }
  return pops;
}

/**
 * Live operating readout for the hall marquee: craft speed, overclock tier, trick-energy charge (0..1 of the next
 * craft's energy) and the stoke factor of the last feed (how hard the last skater / Ghost combo pumped energy in).
 */
export function machineEfficiency(m, stats) {
  if (!m?.recipe) return { speed: 1, tier: 0, tierName: '', charge: 0, stoke: 1, ghost: false, circuit: 0, rush: false };
  let charge = 1;
  for (const [f, need] of Object.entries(m.recipe.energy || {})) charge = Math.min(charge, (m.energy?.[f] || 0) / Math.max(1e-6, need));
  return {
    speed: machineSpeedMul(m, stats), tier: m.overclockTier || 0, tierName: OVERCLOCK_NAMES[m.overclockTier || 0] || '',
    charge: Math.max(0, Math.min(1, charge)), stoke: Number.isFinite(m.lastStoke) ? m.lastStoke : 1, ghost: !!m.lastFeedGhost,
    circuit: m.circuitBonus || 0, rush: !!stats?.isRushActive?.(),
  };
}

export function canStart(m) {
  normalizeMachine(m);
  if (m.kind === 'ship' || m.kind === 'stash' || m.busy || !m.recipe) return false;
  if (m.outBuf >= OUT_CAP) return false;
  if (missingInputs(m).length) return false;
  if (missingEnergy(m).length) return false;
  return true;
}

/** Returns true when an item finished this tick. */
export function machineUpdate(m, dt, stats) {
  if (m.kind === 'ship' || m.kind === 'stash') return false;
  normalizeMachine(m);
  m.pulse = Math.max(0, m.pulse - dt * 2);
  if (m.bayPulse) m.bayPulse = Math.max(0, m.bayPulse - dt * 1.6);
  if (m.bowlCharge != null) {
    // Assembly Bowl: charge holds while someone is skating it, then bleeds off gently after 6 s idle.
    m.bowlIdle = (m.bowlIdle || 0) + dt;
    if (m.bowlIdle > BOWL.idleDecayAfter && m.bowlCharge > 0) m.bowlCharge = Math.max(0, m.bowlCharge - BOWL.decay * dt);
    m.bowlBurst = Math.max(0, (m.bowlBurst || 0) - dt * 1.5);
  }
  if (m.overclock > 0) { m.overclock = Math.max(0, m.overclock - dt); if (m.overclock <= 0) m.overclockTier = 0; }
  else if (m.overclockTier) m.overclockTier = 0;
  if (m.circuitTimer > 0) { m.circuitTimer = Math.max(0, m.circuitTimer - dt); if (m.circuitTimer <= 0) m.circuitBonus = 0; }
  else if (m.circuitBonus) m.circuitBonus = 0;
  const r = m.recipe;
  if (!r) return false;
  if (!m.busy && canStart(m)) {
    for (const [it, n] of Object.entries(r.inputs)) {
      m.inBufs[it] -= n;
    }
    m.inBuf = m.inBufs[r.input] || 0;
    for (const [f, need] of Object.entries(r.energy)) m.energy[f] -= need;
    m.busy = true;
    m.progress = 0;
  }
  if (m.busy) {
    m.progress += (dt / r.time) * machineSpeedMul(m, stats);
    if (m.progress >= 1) {
      m.busy = false;
      m.progress = 0;
      m.outBuf++;
      m.made++;
      m.bayPulse = 1; m.dropPulse = 1;
      stats?.craft?.(r.output);
      // REDLINE: 25% chance of a free bonus item (never overfills).
      if (m.overclockTier === 2 && Math.random() < 0.25 && m.outBuf < OUT_CAP - 1) {
        m.outBuf++;
        m.made++;
        m.bonusMade = (m.bonusMade || 0) + 1;
        stats?.craft?.(r.output);
      }
      if (m.masterworkPending) {
        m.masterworkPending = false;
        m.masterworkOut = Math.min(m.outBuf, (m.masterworkOut || 0) + 1);
      }
      trackStarve(m, 0);
      return true;
    }
  }
  trackStarve(m, dt);
  return false;
}

function starveReason(m) {
  if (m.busy || !m.recipe || m.kind === 'stash' || m.kind === 'ship') return null;
  if (m.outBuf >= OUT_CAP) return { kind: 'output' };
  const items = missingInputs(m);
  if (items.length) return { kind: 'input', items };
  const flavors = missingEnergy(m);
  return flavors.length ? { kind: 'energy', flavors } : null;
}
const starveKey = s => s ? `${s.kind}:${(s.items ?? s.flavors ?? []).join(',')}` : '';
function trackStarve(m, dt) {
  const next = starveReason(m);
  m.starve = next ? { ...next, seconds: (starveKey(next) === starveKey(m.starve) ? Number(m.starve.seconds) || 0 : 0) + Math.max(0, dt) } : null;
}

/** Why isn't it running? Used by the build-mode tooltip. */
export function machineStatus(m) {
  if (!m) return 'Idle';
  if (m.kind === 'ship') return 'Grind the rail to ship cargo';
  if (m.kind === 'stash') {
    normalizeMachine(m);
    return m.filter ? `Filter: ${m.filter.toUpperCase()} · grind to stash · roll through to grab` : 'Grind to stash · roll through to grab';
  }
  normalizeMachine(m);
  if (m.busy) {
    const tags = [];
    if (m.overclockTier) tags.push(`${OVERCLOCK_NAMES[m.overclockTier]} ${OVERCLOCK_SPEED[m.overclockTier]}×`);
    if (m.circuitBonus > 0) tags.push(`HOT CIRCUIT +${Math.round(m.circuitBonus * 100)}%`);
    if (m.masterworkPending) tags.push('✦');
    return tags.length ? `Working… · ${tags.join(' · ')}` : 'Working…';
  }
  if (m.outBuf >= OUT_CAP) return 'Output full — roll the side Output Bay';
  const missIn = missingInputs(m);
  if (missIn.length) {
    const how = { grind: 'grind', manual: 'manual', flip: 'flip/spin', grab: 'grab', combo: 'combo ×3' }[m.recipe?.depositTrick];
    const charge = m.bowlCharge > 0.005 ? ` · bowl ${Math.round(m.bowlCharge * 100)}%` : '';
    return `Needs ${missIn.map((it) => it.toUpperCase()).join(' + ')}${how ? ` (${how} in)` : ''}${charge}`;
  }
  const missE = missingEnergy(m);
  if (missE.length) return `Needs ${missE.map((f) => f.toUpperCase()).join(' + ')} energy`;
  return 'Idle';
}

export function machineLabelInfo(m) {
  normalizeMachine(m);
  const current = m && starveReason(m);
  const starve = current ? { ...current, seconds: starveKey(current) === starveKey(m.starve) ? Number(m.starve?.seconds) || 0 : 0 } : null;
  const status = { text: machineStatus(m), starve };
  if (!m || m.kind === 'ship' || m.kind === 'stash') {
    const counts = {};
    if (m?.kind === 'stash') for (const item of m.items) counts[item] = (counts[item] ?? 0) + 1;
    return { inputs: [], output: { item: null, have: 0 }, energy: [], busy: false, progress: 0, status,
      ...(m?.kind === 'stash' ? { contents: Object.entries(counts).map(([item, have]) => ({ item, have })), fill: m.items.length, cap: m.cap, filter: m.filter ?? null } : {}),
      overclockTier: 0, overclock: 0, circuitBonus: 0, masterworkOut: 0, filter: m?.filter ?? null };
  }
  const r = m.recipe;
  const inputs = r?.inputs
    ? Object.entries(r.inputs).map(([item, need]) => ({ item, have: m.inBufs[item] || 0, need }))
    : [];
  const energy = r?.energy
    ? Object.entries(r.energy).map(([f, need]) => ({ f, have: m.energy[f] || 0, need }))
    : [];
  return {
    inputs,
    output: { item: r?.output ?? null, have: m.outBuf || 0 },
    energy,
    busy: !!m.busy,
    progress: m.progress || 0,
    status,
    overclockTier: m.overclockTier || 0,
    overclock: m.overclock || 0,
    circuitBonus: m.circuitBonus || 0,
    circuitTimer: m.circuitTimer || 0,
    speedMul: machineSpeedMul(m),
    masterworkOut: m.masterworkOut || 0,
    masterworkPending: !!m.masterworkPending,
    filter: m.filter ?? null,
  };
}
