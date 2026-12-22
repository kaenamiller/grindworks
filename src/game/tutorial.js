// First-session coach: walks a new yard through the core loop one step at a time —
// lay a rail over ore, mine it, build a Smelter, learn Trick Energy (materials + energy power halls), feed it, ship at the Harbor Pier Dispatch Terminal, then record a Ghost
// to run that line on its own. Advances on real events / world state; only the closing tip uses a timer.
// The contracts panel stays hidden until the tutorial ends (see HUD.renderCoach).
import * as THREE from 'three';
import { MAP } from '../world/map.js';
import { GRID_W } from '../config.js';

const _p = new THREE.Vector3();

// Each step: `kb`/`pad` = what to do (`touch` = the Cruise touchscreen wording, when it differs), `why` = how it fits the loop. `target` drives the world marker.
// `dwell` (s) = read-only tip that auto-advances. `hint` (+ `hintAfter` s) = fallback copy if the player stalls.
export const STEPS = [
  { id: 'push', title: 'Push out',
    touch: 'Touch and hold the <b>left side</b> to roll · slide your thumb to steer',
    kb: 'Hold <b>W</b> · steer with <b>A/D</b>', pad: 'Hold <b>LS</b> up to push · steer left/right',
    why: 'This yard is your factory. You run it by skating.' },
  { id: 'ollie', title: 'Ollie',
    touch: '<b>Tap</b> the right side to jump · tap again in the air for a flip',
    kb: 'Hold <b>SPACE</b> to crouch, release to pop', pad: 'Hold <b>A</b> to crouch, release to pop' },
  { id: 'rail', title: 'Lay a rail over the ore',
    touch: 'Tap <b>BUILD</b>, pick <b>Rail</b>, then tap both ends of a rail across the pink crystals',
    kb: '<b>TAB</b> into build, pick <b>Rail</b>, then <b>LMB</b>-drag a rail across the pink crystals',
    pad: '<b>SELECT</b> into build, pick <b>Rail</b>, then hold <b>A</b> and drag across the pink crystals',
    why: 'Ore seams are mined by grinding — but only along a rail laid over them.',
    target: 'ore' },
  { id: 'mine', title: 'Grind for ore',
    touch: 'Tap <b>SKATE</b> · jump onto your rail and you\u2019ll lock on and grind the seam',
    kb: '<b>TAB</b> back to skate · ollie onto your rail and hold <b>L</b> to grind the seam',
    pad: '<b>SELECT</b> back to skate · ollie onto your rail and hold <b>Y</b> to grind the seam',
    why: 'Every crystal you grind over drops 1 ORE into your bag. Grab 3.',
    target: 'ore', count: 3 },
  { id: 'smelter', title: 'Build a Smelter',
    touch: 'Tap <b>BUILD</b> · pick <b>MACHINES</b> · place a <b>Smelter</b> near your rail',
    kb: '<b>TAB</b> into build · <b>C</b> for machine tools · place a <b>Smelter</b> near your rail',
    pad: '<b>SELECT</b> into build · <b>LS</b> click for machine tools · place a <b>Smelter</b> near your rail',
    why: 'Machines turn raw goods into products. The Smelter turns ORE into INGOTS.',
    target: 'ore' },
  { id: 'energy', title: 'Trick Energy powers machines',
    kb: 'Land tricks to fill the energy bar under your Trick Meter: <b>Grinds → HEAT</b> · <b>Flips → SPIN</b> · <b>Grabs → LIFT</b> · <b>Manuals → PRESS</b>',
    pad: 'Land tricks to fill the energy bar under your Trick Meter: <b>Grinds → HEAT</b> · <b>Flips → SPIN</b> · <b>Grabs → LIFT</b> · <b>Manuals → PRESS</b>',
    why: 'Halls need materials AND Trick Energy — the Smelter board shows ORE + HEAT 0/4. Grind anything to charge HEAT, then grind its rail to pour it in. Bigger combos supercharge a hall: ×4 → 1.5× OVERDRIVE, ×8 → 2.25× REDLINE.',
    hint: 'Grind any rail or ledge — the HEAT pips under the Trick Meter fill up. Then head into the Smelter.', hintAfter: 14,
    hud: 'tally', target: 'smelter', dwell: 18 },
  { id: 'smelt', title: 'Feed the Smelter',
    touch: 'With ore in your bag, jump onto the Smelter\u2019s glowing <b>center rail</b> to grind through',
    kb: 'With ore in your bag, ollie onto the Smelter\u2019s glowing <b>center rail</b> and hold <b>L</b> to grind through',
    pad: 'With ore in your bag, ollie onto the Smelter\u2019s glowing <b>center rail</b> and hold <b>Y</b> to grind through',
    why: 'The Smelter only takes ore while you GRIND its center rail (the front intake). Grinds also make the HEAT it burns. Watch the overhead board: ORE loaded → COOKING bar fills.',
    hint: 'No ingot yet? You have to GRIND the center rail inside the Smelter \u2014 rolling through won\u2019t drop the ore.', hintAfter: 20,
    target: 'smelter' },
  { id: 'ingot', title: 'Grab the ingot',
    touch: 'Wait a beat while it cooks, then roll over the glowing <b>OUTPUT BAY</b> on the Smelter\u2019s side to pick up your <b>INGOT</b>',
    kb: 'Wait a beat while it cooks, then roll over the glowing <b>OUTPUT BAY</b> pad on the Smelter\u2019s side to pick up your <b>INGOT</b> \u2014 no trick needed',
    pad: 'Wait a beat while it cooks, then roll over the glowing <b>OUTPUT BAY</b> pad on the Smelter\u2019s side to pick up your <b>INGOT</b> \u2014 no trick needed',
    why: 'Split flow: you FEED a hall through its front intake with its trick, and finished goods drop onto the mint side Output Bay. Just roll across it to scoop them up.',
    hint: 'The center rail never hands out ingots \u2014 roll across the mint OUT pad beside the Smelter.', hintAfter: 18,
    target: 'smelterBay' },
  { id: 'ship', title: 'Ship it',
    touch: 'Skate south onto the <b>Harbor Pier</b> and jump onto the <b>Dispatch Terminal</b>\u2019s glowing <b>center rail</b> with the ingot in your bag',
    kb: 'Skate south onto the <b>Harbor Pier</b> · ollie onto the <b>Dispatch Terminal</b>\u2019s glowing <b>center rail</b> and hold <b>L</b> to grind it with the ingot in your bag',
    pad: 'Skate south onto the <b>Harbor Pier</b> · ollie onto the <b>Dispatch Terminal</b>\u2019s glowing <b>center rail</b> and hold <b>Y</b> to grind it with the ingot in your bag',
    why: 'Cargo only ships while you GRIND a Dispatch Terminal\u2019s center rail. Rail → Smelter → Dispatch: a full production line. Ride the quarter pipe past it to turn back.',
    hint: 'Not shipping? Rolling past won\u2019t do it \u2014 GRIND the Dispatch Terminal\u2019s center rail out on the pier.', hintAfter: 20,
    target: 'dispatch' },
  { id: 'ghost', title: 'Record a Ghost',
    touch: 'Tap <b>REC</b>, skate one lap: <b>grind seam → grind Smelter rail → roll its side Output Bay → grind Dispatch rail</b>, then roll back through the pink ring',
    kb: 'Press <b>R</b>, skate one lap: <b>grind seam → grind Smelter rail → roll its side Output Bay → grind Dispatch rail</b>, then <b>R</b> again at the pink ring',
    pad: 'Press <b>LS+RS</b>, skate one lap: <b>grind seam → grind Smelter rail → roll its side Output Bay → grind Dispatch rail</b>, then <b>LS+RS</b> at the pink ring',
    why: 'A Ghost replays your lap on loop and works the machines just like you do — and every trick & combo you land while recording feeds Trick Energy on every lap. Grind and combo hard on the take: it powers the Smelter and pushes it into OVERDRIVE 1.5× / REDLINE 2.25×.',
    target: 'ring' },
  { id: 'crew', title: 'Your crew at work',
    touch: 'Watch your Ghost ship — or tap <b>REC</b> to record a Ghost that rolls over the Smelter’s side <b>Output Bay</b> to grab ingots and grinds the <b>Dispatch Terminal</b> rail to ship them',
    kb: 'Watch your Ghost ship — or press <b>R</b> to record a Ghost that grabs ingots from the Smelter’s side <b>Output Bay</b> and grinds the <b>Dispatch Terminal</b> rail to ship them',
    pad: 'Watch your Ghost ship — or press <b>LS+RS</b> to record a Ghost that grabs ingots from the Smelter’s side <b>Output Bay</b> and grinds the <b>Dispatch Terminal</b> rail to ship them',
    why: 'Each Ghost replays your lap on loop and ships automatically. Grind and combo hard while recording to push the Smelter into OVERDRIVE 1.5× / REDLINE 2.25×.',
    hint: 'Not shipping? Record a Ghost that grabs ingots from the Smelter’s side Output Bay and grinds the Dispatch Terminal’s center rail.', hintAfter: 25,
    target: 'dispatch' },
  { id: 'shop', title: 'CRED, XP & the shop',
    touch: 'Shipping & Bounties earn <b>CRED</b>. Pause → <b>SKATE SHOP</b> for Decks & Spark Trails',
    kb: 'Shipping & Bounties earn <b>CRED</b>. Press <b>G</b> for the Skate Shop: Decks & Spark Trails', pad: 'Shipping & Bounties earn <b>CRED</b>. Open pause → <b>SKATE SHOP</b> for Decks & Spark Trails',
    why: 'CRED buys cosmetic Decks & Grind Spark Trails. Jobs earn <b>XP</b> instead: every Level-Up lets you pick 1 of 3 upgrades (speed, pop, +1 Ghost Slot…). Next up: Jobs.',
    hud: 'cred', dwell: 14 },
];

const IDX = Object.fromEntries(STEPS.map((s, i) => [s.id, i]));
// Pre-rework save indices → the closest step in the current list.
const LEGACY_IDS = ['push', 'ollie', 'rail', 'smelt', 'ingot', 'ship', 'ghost', 'shop', 'shop', 'shop', null, null];
// 'ledge' (Build a Dispatch Ledge) is gone: the Pier Dispatch Terminal is already built, so it resumes at 'ship'.
const RENAMED = { contract: 'shop', ledge: 'ship' };

/** Nearest Dispatch Terminal (live 'ship' machine) in an unlocked district, to (x, z). */
export function nearestDispatch(world, x = 0, z = 0) {
  let best = null, bd = Infinity;
  for (const p of world?.machinePieces ?? []) {
    if (p.machine?.kind !== 'ship') continue;
    if (world.isZoneUnlockedAt && !world.isZoneUnlockedAt(p.cx, p.cz)) continue;
    const d = Math.hypot(p.cx - x, p.cz - z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

function findPiece(world, type) {
  if (!world?.pieces) return null;
  for (const p of world.pieces.values()) if (p.type === type && !p.static) return p;
  return null;
}

/** First ore cell that has a rail over it (grid or freeform), as a world point. */
function railedOre(world) {
  if (!world?.ore) return null;
  for (const [cell, type] of world.ore) {
    if (type !== 'ore' || !world.railAtCell?.(cell)) continue;
    const i = cell % GRID_W, j = Math.floor(cell / GRID_W);
    return world.cellCenter(i, j);
  }
  return null;
}

function seamCenter(world) {
  const seam = MAP.ore?.[0];
  if (!seam?.rect) return null;
  const [i0, j0, i1, j1] = seam.rect;
  return world.cellCenter?.((i0 + i1) / 2, (j0 + j1) / 2) || null;
}

export class Tutorial {
  constructor() {
    this.step = 0;
    this.done = false;
    this.skipped = false;
    this.stashTip = false;
    this._resetStep();
  }

  _resetStep() {
    this.stepT = 0;
    this._count = 0;
    this._air = false;
    this._playerFedSmelter = false;
    this._ghosts = null;
  }

  current() {
    if (this.done || this.skipped) return null;
    return STEPS[this.step] || null;
  }

  /** Copy for the current step: `why` normally, `hint` once the player has been stuck a while. */
  detail(step = this.current()) {
    if (!step) return '';
    if (step.hint && this.stepT >= (step.hintAfter ?? 25)) return step.hint;
    if (step.count) return `${step.why || ''} <b>${Math.min(this._count, step.count)} / ${step.count}</b>`;
    return step.why || '';
  }

  serialize() {
    return { stepId: STEPS[this.step]?.id ?? null, step: this.step, done: this.done, skipped: this.skipped, stashTip: !!this.stashTip };
  }

  load(d) {
    if (!d) return this;
    this.done = !!d.done;
    this.skipped = !!d.skipped;
    this.stashTip = !!d.stashTip;
    const sid = RENAMED[d.stepId] || d.stepId;
    if (sid && IDX[sid] != null) this.step = IDX[sid];
    else if (!this.done && Number.isFinite(d.step)) {
      const id = LEGACY_IDS[d.step];
      if (id) this.step = IDX[id];
      else this.done = true;
    } else this.step = 0;
    if (this.done) this.step = STEPS.length;
    return this;
  }

  skip() {
    this.skipped = true;
    this.done = true;
    this.step = STEPS.length;
    this._saveSoon();
  }

  replay() {
    this.step = 0;
    this.done = false;
    this.skipped = false;
    this.stashTip = false;
    this._resetStep();
    this._saveSoon();
  }

  noteStash(game) {
    if (this.stashTip) return;
    this.stashTip = true;
    const g = game || this._game || globalThis.window?.game || globalThis.game;
    g?.hud?.toast?.('STASH CRATE — grind the lip to dump your bag, roll through to grab. Hand cargo between Ghost lines.', 'info');
    this._saveSoon();
  }

  _saveSoon() {
    (this._game || globalThis.window?.game || globalThis.game)?.saveSoon?.();
  }

  goto(id) {
    const i = typeof id === 'number' ? id : IDX[id];
    if (i == null || i < 0) return;
    this.skipped = false;
    this.done = false;
    this.step = Math.min(i, STEPS.length - 1);
    this._resetStep();
  }

  _advance() {
    if (this.done || this.skipped) return;
    this.step++;
    this._resetStep();
    if (this.step >= STEPS.length) { this.done = true; this.step = STEPS.length; }
    const g = this._game || globalThis.window?.game;
    g?.sfx?.click?.();
    this._saveSoon();
  }

  /** Event from stats.onEvent. Ghost actions only count for the 'crew' step. */
  onEvent(type, a, b, c) {
    if (this.done || this.skipped) return;
    const actor = [c, b, a].find((x) => x && typeof x === 'object' && 'isGhost' in x) || null;
    const id = this.current()?.id;
    if (actor?.isGhost) {
      if (id === 'crew' && type === 'ship') this._advance();
      return;
    }
    if (type === 'mine' && id === 'mine' && actor) {
      if (++this._count >= STEPS[this.step].count) this._advance();
    }
    // Already feeding the Smelter on the Trick Energy tip → move on to 'smelt' with the feed credited.
    if (type === 'deposit' && a === 'smelter' && actor && id === 'energy') { this._advance(); this._playerFedSmelter = true; return; }
    if (type === 'deposit' && a === 'smelter' && actor) this._playerFedSmelter = true;
    if (type === 'craft' && a === 'ingot' && id === 'smelt') {
      const last = (this._game || globalThis.window?.game)?.stats?.lastDepositor;
      if (this._playerFedSmelter || (last && !last.isGhost)) this._advance();
    }
    if (type === 'ship' && id === 'ship' && actor) this._advance();
    if (type === 'cred' && a > 0 && id === 'shop' && actor) this._advance();
    if (type === 'trick' && a === 'Ollie' && id === 'ollie') this._advance();
  }

  note(id) {
    if (this.current()?.id === id) this._advance();
  }

  worldTarget(game) {
    const step = this.current();
    if (!step?.target || !game?.world) return null;
    const w = game.world;
    if (step.target === 'ring') {
      if (game.ring?.visible) return { x: game.ring.position.x, y: game.ring.position.y + 1.4, z: game.ring.position.z };
      return null;
    }
    if (step.target === 'ore') {
      const c = (step.id !== 'rail' && railedOre(w)) || seamCenter(w);
      return c ? { x: c.x, y: w.heightAt?.(c.x, c.z) + 1.4 || 1.4, z: c.z } : null;
    }
    const sk = game.skater?.pos;
    if (step.target === 'smelterBay') {
      const bay = w.outputBayCenter?.(findPiece(w, 'smelter'));
      if (bay) return { x: bay.x, y: bay.y + 2.4, z: bay.z };
    }
    const p = step.target === 'dispatch' ? nearestDispatch(w, sk?.x, sk?.z) : findPiece(w, step.target === 'smelterBay' ? 'smelter' : step.target);
    if (p) return { x: p.cx, y: (p.y0 ?? 0) + (p.def?.labelY ?? 2.4), z: p.cz };
    return null;
  }

  project(game, pos) {
    if (!pos || !game?.camera) return null;
    _p.set(pos.x, pos.y, pos.z).project(game.camera);
    const behind = _p.z > 1;
    return {
      x: (_p.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_p.y * 0.5 + 0.5) * window.innerHeight,
      visible: !behind && _p.z > -1,
    };
  }

  _watchStash(game) {
    if (this.stashTip || !game?.world?.pieces) return;
    for (const p of game.world.pieces.values()) {
      if (p.type === 'stash' || p.def?.machine === 'stash' || p.machine?.kind === 'stash') {
        this.noteStash(game);
        return;
      }
    }
  }

  tick(game) {
    this._watchStash(game);
    // Wall-clock step timer (frame dt is clamped on slow frames); gaps > 0.25 s (pause, tab away) don't count.
    const now = performance.now();
    const dt = this._lastTick ? Math.min(0.25, (now - this._lastTick) / 1000) : 0;
    this._lastTick = now;
    if (!game || this.done || this.skipped) return;
    const step = this.current();
    if (!step) return;
    const id = step.id;
    const sk = game.skater;
    const w = game.world;
    if (!game.paused) this.stepT += dt;

    if (id === 'push' && sk?.speed > 2.2 && sk.mode === 'ground') return this._advance();
    if (id === 'ollie') {
      const air = sk?.mode === 'air';
      if (air && !this._air) return this._advance();
      this._air = air;
    }
    // Build steps are state checks, so replaying on a built-up yard (or an old save) skips straight past them.
    if (id === 'rail' && railedOre(w)) return this._advance();
    if (id === 'smelter' && findPiece(w, 'smelter')) return this._advance();
    if (id === 'ingot' && game.actor?.bag?.includes('ingot')) return this._advance();
    if (id === 'energy' && this.stepT >= 6 && (game.actor?.tally?.heat || 0) >= 4) return this._advance();

    if (id === 'ghost') {
      const n = game.stats?.ghostsRecorded || 0;
      if (this._ghosts == null) this._ghosts = n;
      else if (n > this._ghosts) return this._advance();
    }
    if (step.dwell && this.stepT >= step.dwell) this._advance();
  }
}

/**
 * Chain onto stats.onEvent (audio is installed first in main.js).
 * Safe to call twice; wraps only once.
 */
export function attachTutorial(game, existing) {
  const tut = existing instanceof Tutorial ? existing
    : (game.tutorial instanceof Tutorial ? game.tutorial : new Tutorial());
  game.tutorial = tut;
  tut._game = game;
  if (!game.stats._tutHooked) {
    const prev = game.stats.onEvent;
    game.stats.onEvent = (type, a, b, c) => {
      prev?.(type, a, b, c);
      game.tutorial?.onEvent?.(type, a, b, c);
    };
    game.stats._tutHooked = true;
  }
  const p = game.progression;
  if (p && !p._tutUnlock) {
    p._tutUnlock = true;
    p.onUnlock?.(() => game.tutorial?.note?.('contract'));
  }
  game.hud?.bindTutorial?.(tut);
  return tut;
}
