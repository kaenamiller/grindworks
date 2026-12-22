// "Next stop" guidance resolver: decides which building (or ore seam) the player should skate to next,
// from the bag, the active contracts and machine state. Shared by the HUD tags (ui/hud.js) and the
// in-world highlight (render/guideFx.js).
//
// Called ~4 Hz from main.js. It writes into one reusable state object (fixed slots, preallocated
// bottleneck pool) and reads machine buffers directly (inBufs / outBuf / starve) instead of the
// allocating machines.js helpers, so steady-state guidance makes no per-frame garbage.
//
// Priority (first match wins for the primary slot):
//   0. tutorial step has a world target   -> defer to the tutorial marker entirely
//   1. build mode                         -> no skate tags; bottleneck badges on stuck machines
//   2. bag holds X, a built machine takes X with input room   -> DROP n X   (best machine, 25% hysteresis)
//   3. bag holds finished goods / contract ship items         -> SHIP n X   (dispatch)
//   4. a machine has output waiting, bag has room             -> PICK UP n X at its side OUTPUT BAY
//                                                                 (secondary, or primary when nothing else)
//   5. machine starved on trick energy the player is carrying -> FEED HEAT  (secondary, or primary if free)
//   6. bag empty, nothing ready           -> nearest raw source the active contract needs: an ore seam
//                                            (GRIND ORE) or a trick-gated MAP.resources node
//                                            (VERT GRAB COPPER / MANUAL CARBON / FLIP GAP RESIN)
//   7. bag holds X but no machine for X is built              -> HUD chip only ("Build a Foundry for CARBON")
import { ITEMS, GRID_W, BAG_CAP, CELL, HALF_W, HALF_H } from '../config.js';
import { RECIPES, IN_CAP, OUT_CAP, isFinishedGood } from './machines.js';
import { CONTRACTS } from './progression.js';
import { MAP, RESOURCE_PROMPT, resourceCenter } from '../world/map.js';

const HYSTERESIS = 0.75;      // a new machine must score 25% better to steal the tag
const STARVED_BONUS = 8;      // metres of preference for a machine already waiting on this item
const NEAR_FULL_PENALTY = 10; // metres of penalty when the input buffer is nearly full
const BNECK_MAX = 12;
const BNECK_MIN_SECONDS = 2;  // only flag machines that have been stuck for a moment

const ENERGY_LABEL = { heat: 'HEAT', spin: 'SPIN', lift: 'LIFT', pressure: 'PRESS' };

// item -> crafting machine kinds that accept it, and raw seam types an item ultimately needs
const CONSUMERS = {};
for (const [kind, r] of Object.entries(RECIPES)) for (const it of Object.keys(r.inputs)) (CONSUMERS[it] ??= []).push(kind);
const PRODUCER = {};
for (const [kind, r] of Object.entries(RECIPES)) PRODUCER[r.output] = kind;
const RAW = new Set(['ore', 'copper', 'carbon', 'resin']);
const RAW_FOR = {};
function rawsOf(it, out = new Set()) {
  if (RAW.has(it)) { out.add(it); return out; }
  const k = PRODUCER[it];
  if (k) for (const i of Object.keys(RECIPES[k].inputs)) rawsOf(i, out);
  return out;
}
for (const it of Object.keys(ITEMS)) RAW_FOR[it] = [...rawsOf(it)];
const MACHINE_NAME = { ship: 'Dispatch', stash: 'Stash' };
for (const [k, r] of Object.entries(RECIPES)) MACHINE_NAME[k] = r.name;

function slot() {
  return { active: false, kind: '', piece: null, item: '', n: 0, verb: '', name: '', x: 0, y: 0, z: 0, dist: 0, key: '' };
}

export function createGuideState() {
  const bneck = [];
  for (let i = 0; i < BNECK_MAX; i++) bneck.push({ piece: null, text: '', tone: '', x: 0, y: 0, z: 0 });
  return {
    mode: 'off',            // 'off' | 'tutorial' | 'skate' | 'build'
    primary: slot(),
    secondary: slot(),
    chip: '',               // rule 7 HUD chip text ('' = hidden)
    bneck, bneckN: 0,
    version: 0,             // bumps whenever the primary/secondary target or its text changes
    _counts: {},            // scratch: bag item counts
    _wanted: new Set(),     // scratch: items the active contracts want shipped
    _raws: new Set(),       // scratch: raw seam types the active contracts need
  };
}

function setSlot(s, kind, piece, item, n, verb, name, x, y, z, dist) {
  s.active = true; s.kind = kind; s.piece = piece; s.item = item; s.n = n; s.verb = verb; s.name = name;
  s.x = x; s.y = y; s.z = z; s.dist = dist; s.ringR = undefined;
}
function clearSlot(s) { s.active = false; s.piece = null; s.kind = ''; s.item = ''; }

const anchorY = (p) => (p.y0 ?? 0) + (p.def?.labelY ?? 4.8) + 1.9;
const BAY_TAG_Y = 3.0;    // world tag height over a side Output Bay pad
const INTAKE_TAG_Y = 3.4; // world tag height over a hall's front intake mouth

/** Refresh the contract-derived scratch sets (wanted ship items + raw seam types). */
function readContracts(progression, st) {
  const wanted = st._wanted, raws = st._raws;
  wanted.clear(); raws.clear();
  if (!progression) { raws.add('ore'); return; }
  const tier = progression.tier;
  for (const c of CONTRACTS) {
    if (c.tier !== tier || progression.done?.has(c.id)) continue;
    for (const r of c.reqs) {
      if (r.stat === 'scavenged' || r.stat === 'scrapFound') continue;
      else if (r.stat === 'minedItems' && RAW.has(r.item)) raws.add(r.item);
      else if (r.item) { if (r.stat === 'shipped') wanted.add(r.item); for (const raw of RAW_FOR[r.item] ?? []) raws.add(raw); }
    }
  }
  if (!raws.size) raws.add('ore');
}

/** Score a crafting machine as a drop target for `it` (lower is better); Infinity = can't take it. */
function dropScore(p, it, sx, sz) {
  const m = p.machine;
  const have = m.inBufs?.[it];
  if (have == null || have >= IN_CAP) return Infinity;
  let s = Math.hypot(p.cx - sx, p.cz - sz);
  if (m.starve?.kind === 'input' && m.starve.items?.includes(it)) s -= STARVED_BONUS;
  if (have >= IN_CAP - 2) s += NEAR_FULL_PENALTY;
  return Math.max(0.5, s);
}

/**
 * Resolve guidance into `st`. `game` = { world, actor, skater, progression, tutorial, mode }.
 * Returns `st`.
 */
export function resolveGuide(game, st) {
  const prevPiece = st.primary.piece, prevItem = st.primary.item, prevKey = st.primary.key, prevSecKey = st.secondary.key;
  const { world, actor, skater } = game;
  st.chip = '';
  st.bneckN = 0;
  if (!world || !actor || !skater) { st.mode = 'off'; clearSlot(st.primary); clearSlot(st.secondary); return st; }

  // 0. tutorial owns the screen while a step has a world target
  const tut = game.tutorial;
  const step = tut && !tut.done && !tut.skipped ? tut.current?.() : null;
  if (step?.target && game.mode !== 'factory') { st.mode = 'tutorial'; clearSlot(st.primary); clearSlot(st.secondary); bump(st, prevKey, prevSecKey); return st; }

  // 1. build mode: bottleneck badges instead of skate tags
  if (game.mode === 'build' || game.mode === 'factory') {
    st.mode = 'build';
    clearSlot(st.primary); clearSlot(st.secondary);
    for (const p of world.machinePieces) {
      if (st.bneckN >= BNECK_MAX) break;
      const m = p.machine, s = m?.starve;
      if (!s || !(s.seconds >= BNECK_MIN_SECONDS)) continue;
      const b = st.bneck[st.bneckN++];
      b.piece = p; b.x = p.cx; b.y = anchorY(p) - 1.2; b.z = p.cz;
      if (s.kind === 'output') {
        b.text = 'OUTPUT BAY FULL'; b.tone = 'out';
        const bay = world.outputBayCenter?.(p);
        if (bay) { b.x = bay.x; b.y = bay.y + BAY_TAG_Y; b.z = bay.z; }
      }
      else if (s.kind === 'input') { b.text = `NEEDS ${s.items.map(upper).join(' + ')}`; b.tone = 'in'; }
      else { b.text = `NEEDS ${s.flavors.map((f) => ENERGY_LABEL[f] ?? upper(f)).join(' + ')}`; b.tone = 'energy'; }
    }
    bump(st, prevKey, prevSecKey);
    return st;
  }

  st.mode = 'skate';
  readContracts(game.progression, st);
  const sx = skater.pos.x, sz = skater.pos.z;
  const bag = actor.bag;
  const counts = st._counts;
  for (const k in counts) counts[k] = 0;
  for (let i = 0; i < bag.length; i++) { const it = bag[i]; if (it) counts[it] = (counts[it] || 0) + 1; }
  const used = bag.length, cap = actor.bagCap ?? BAG_CAP;

  // ---- primary: drop / ship ----
  let bestP = null, bestScore = Infinity, bestItem = '', bestKind = '', bestRank = -Infinity;
  let shipPiece = null, shipDist = Infinity;
  for (const p of world.machinePieces) {
    if (p.machine?.kind !== 'ship') continue;
    // the fixed hub terminals stand in every district: never send the rider to one behind a locked gate
    if (world.isZoneUnlockedAt && !world.isZoneUnlockedAt(p.cx, p.cz)) continue;
    const d = Math.hypot(p.cx - sx, p.cz - sz);
    if (d < shipDist) { shipDist = d; shipPiece = p; }
  }
  let missingFor = '';
  for (const it in counts) {
    if (!counts[it]) continue;
    const wanted = st._wanted.has(it);
    const ship = isFinishedGood(it) || wanted;
    // rank: contract relevance first, then furthest down the chain (item value)
    const rank = (wanted ? 1000 : 0) + (ITEMS[it]?.value ?? 0);
    if (ship) {
      if (shipPiece && rank > bestRank) { bestRank = rank; bestP = shipPiece; bestScore = shipDist; bestItem = it; bestKind = 'ship'; }
      continue;
    }
    let mp = null, ms = Infinity;
    for (const p of world.machinePieces) {
      const k = p.machine?.kind;
      if (!k || k === 'ship' || k === 'stash' || !p.machine.recipe?.inputs?.[it]) continue;
      let s = dropScore(p, it, sx, sz);
      if (p === prevPiece && it === prevItem && s < Infinity) s *= HYSTERESIS; // sticky: rivals need a 25% better score
      if (s < ms) { ms = s; mp = p; }
    }
    if (!mp) {
      // 7. nothing built consumes it (or every consumer is full)
      if (!missingFor && CONSUMERS[it] && !world.machinePieces.some((p) => p.machine?.kind && CONSUMERS[it].includes(p.machine.kind))) missingFor = it;
      continue;
    }
    if (rank > bestRank) { bestRank = rank; bestP = mp; bestScore = ms; bestItem = it; bestKind = 'drop'; }
  }
  void bestScore;
  if (missingFor && !bestP) st.chip = `Build a ${MACHINE_NAME[CONSUMERS[missingFor][0]] ?? 'machine'} for ${upper(missingFor)} (Tab)`;
  else if (missingFor) st.chip = `No machine takes ${upper(missingFor)} yet — build a ${MACHINE_NAME[CONSUMERS[missingFor][0]] ?? 'machine'} (Tab)`;

  const P = st.primary, S = st.secondary;
  if (bestP) {
    const n = counts[bestItem];
    // Drops point at the hall's front intake mouth; ships at the Dispatch Terminal itself.
    const at = bestKind === 'drop' ? world.intakePoint?.(bestP) : null;
    const tx = at?.x ?? bestP.cx, tz = at?.z ?? bestP.cz;
    setSlot(P, bestKind, bestP, bestItem, n, bestKind === 'ship' ? 'SHIP' : 'DROP', bestKind === 'ship' ? 'DISPATCH' : upper(MACHINE_NAME[bestP.machine.kind] ?? bestP.type),
      tx, at ? at.y + INTAKE_TAG_Y : anchorY(bestP), tz, Math.hypot(tx - sx, tz - sz));
  } else clearSlot(P);

  // ---- secondary: pick up waiting output, else feed starved energy ----
  clearSlot(S);
  if (used < cap) {
    // Finished goods wait on the hall's side Output Bay: point straight at the pad, not the hall.
    let sp = null, sd = Infinity, sx2 = 0, sy2 = 0, sz2 = 0;
    for (const p of world.machinePieces) {
      const m = p.machine;
      if (!m?.recipe || p === P.piece || !(m.outBuf > 0)) continue;
      const bay = world.outputBayCenter?.(p);
      const bx = bay?.x ?? p.cx, bz = bay?.z ?? p.cz;
      const d = Math.hypot(bx - sx, bz - sz);
      if (d < sd) { sd = d; sp = p; sx2 = bx; sz2 = bz; sy2 = bay ? bay.y + BAY_TAG_Y : anchorY(p); }
    }
    // Nothing to drop or ship: the pickup becomes the primary target (ground chevrons + world tag on the bay).
    if (sp) setSlot(P.active ? S : P, 'pickup', sp, sp.machine.recipe.output, Math.min(sp.machine.outBuf, cap - used), 'PICK UP', `${upper(MACHINE_NAME[sp.machine.kind] ?? sp.type)} OUTPUT BAY`, sx2, sy2, sz2, sd);
  }
  if (!S.active || !P.active) {
    let ep = null, ed = Infinity, ef = '';
    for (const p of world.machinePieces) {
      const s = p.machine?.starve;
      if (s?.kind !== 'energy' || p === P.piece || p === S.piece) continue;
      let f = '';
      for (const fl of s.flavors) if ((actor.tally?.[fl] ?? 0) > 0) { f = fl; break; }
      if (!f) continue;
      const d = Math.hypot(p.cx - sx, p.cz - sz);
      if (d < ed) { ed = d; ep = p; ef = f; }
    }
    if (ep && !(P.active && S.active)) setSlot(P.active ? S : P, 'energy', ep, ef, 0, 'FEED', upper(MACHINE_NAME[ep.machine.kind] ?? ep.type), ep.cx, anchorY(ep), ep.cz, ed);
  }

  // 6. empty bag, nothing ready: the nearest raw source the active contract needs
  //    (railed ore seams preferred; trick-gated resource nodes from MAP.resources)
  if (!P.active && !S.active && used === 0) {
    let best = -1, bd = Infinity, bt = '';
    world.ore.forEach((type, cell) => {
      if (!st._raws.has(type)) return;
      const i = cell % GRID_W, j = (cell - i) / GRID_W;
      if (!world.zoneAtCell?.(i, j)?.unlocked) return;
      let d = Math.hypot(-HALF_W + (i + 0.5) * CELL - sx, -HALF_H + (j + 0.5) * CELL - sz);
      if (!world.railAtCell?.(cell)) d += 12; // a seam with a rail over it is actually grindable
      if (d < bd) { bd = d; best = cell; bt = type; }
    });
    let node = null;
    for (const r of MAP.resources) {
      if (!st._raws.has(r.type) || !isZoneOpen(world, r.zone)) continue;
      const c = resourceCenter(r), d = Math.hypot(c.x - sx, c.z - sz);
      if (d < bd) { bd = d; node = r; }
    }
    if (node) {
      const c = resourceCenter(node);
      setSlot(P, 'node', null, node.type, 0, RESOURCE_PROMPT[node.type] ?? 'HARVEST', `${upper(ITEMS[node.type]?.label ?? node.type)} ${node.type === 'carbon' ? 'GRATES' : node.type === 'copper' ? 'CONDUIT' : 'PODS'}`,
        c.x, c.y + 2.4, c.z, Math.hypot(c.x - sx, c.z - sz));
    } else if (best >= 0) {
      let i = best % GRID_W, j = (best - i) / GRID_W, cx = -HALF_W + (i + 0.5) * CELL, cz = -HALF_H + (j + 0.5) * CELL;
      // Anchor on the whole excavation, not the nearest 2 m cell: the nearest cell changes every couple of metres
      // as you skate past a pit, which made the pulsing HDR ground ring / beacon / marker hop from cell to cell
      // over the pit ("circles popping in and out" whenever the pit was off to the side of the screen).
      const pit = world.orePits?.find((p) => cx >= p.x0 && cx <= p.x1 && cz >= p.z0 && cz <= p.z1);
      if (pit) { cx = pit.cx; cz = pit.cz; }
      setSlot(P, 'seam', null, bt, 0, 'GRIND', `${upper(ITEMS[bt]?.label ?? bt)} SEAM`, cx, world.baseHeightAt(cx, cz) + 2.4, cz, Math.hypot(cx - sx, cz - sz));
      if (pit) P.ringR = Math.hypot(pit.x1 - pit.x0, pit.z1 - pit.z0) / 2 + 0.8;   // one steady ring round the opening
    }
  }

  P.key = P.active ? `${P.kind}|${P.piece?.id ?? P.x.toFixed(0)}|${P.item}|${P.n}` : '';
  S.key = S.active ? `${S.kind}|${S.piece?.id}|${S.item}|${S.n}` : '';
  bump(st, prevKey, prevSecKey);
  return st;
}

function bump(st, prevKey, prevSecKey) {
  if (!st.primary.active) st.primary.key = '';
  if (!st.secondary.active) st.secondary.key = '';
  if (st.primary.key !== prevKey || st.secondary.key !== prevSecKey) st.version++;
}

function upper(s) { return String(s).toUpperCase(); }

/** True when the district with zone id `id` is open (rewarded / unlocked) in this world. */
function isZoneOpen(world, id) {
  const zones = world.zones;
  if (!Array.isArray(zones)) return true;
  for (let k = 0; k < zones.length; k++) if (zones[k].id === id) return !!zones[k].unlocked;
  return false;
}

/** Tag copy for a slot, e.g. "GRIND · DROP 4 ORE", "MANUAL · DROP 3 INGOT", "GRIND · SHIP 3 PLATE", "PICK UP 2 INGOT", "FEED HEAT", "GRIND ORE",
 * "VERT GRAB COPPER", "MANUAL CARBON", "FLIP GAP RESIN". */
const TRICK_TAG = { grind: 'GRIND', manual: 'MANUAL', flip: 'FLIP', grab: 'GRAB', combo: 'COMBO' };
/** Deposit-trick prefix for a drop / ship slot ("GRIND · ", "MANUAL · ", …), '' otherwise. */
function trickTag(s) {
  const t = s.kind === 'ship' ? 'grind' : s.kind === 'drop' ? RECIPES[s.piece?.machine?.kind]?.depositTrick : null;
  return t && TRICK_TAG[t] ? `${TRICK_TAG[t]} · ` : '';
}

export function guideAction(s) {
  if (!s.active) return '';
  if (s.kind === 'drop' || s.kind === 'ship') return `${trickTag(s)}${s.verb} ${s.n} ${upper(ITEMS[s.item]?.label ?? s.item)}`;
  if (s.kind === 'energy') return `FEED ${ENERGY_LABEL[s.item] ?? upper(s.item)}`;
  if (s.kind === 'seam') return `GRIND ${upper(ITEMS[s.item]?.label ?? s.item)}`;
  if (s.kind === 'node') return `${s.verb} ${upper(ITEMS[s.item]?.label ?? s.item)}`;
  return `${s.verb} ${s.n} ${upper(ITEMS[s.item]?.label ?? s.item)}`;
}
export { OUT_CAP };
