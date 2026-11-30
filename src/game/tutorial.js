// First-session coach: walks a new yard through the core loop one step at a time —
// lay a rail over ore, mine it, build + feed a Smelter, ship off a Dispatch Ledge, then record a Ghost
// to run that line on its own. Advances on real events / world state; only the closing tips use timers.
import * as THREE from 'three';
import { MAP } from '../world/map.js';
import { GRID_W } from '../config.js';

const _p = new THREE.Vector3();

// Each step: `kb`/`pad` = what to do, `why` = how it fits the loop. `target` drives the world marker.
// `dwell` (s) = read-only tip that auto-advances. `hint` (+ `hintAfter` s) = fallback copy if the player stalls.
export const STEPS = [
  { id: 'push', title: 'Push out',
    kb: 'Hold <b>W</b> · steer with <b>A/D</b>', pad: 'Hold <b>LS</b> up to push · steer left/right',
    why: 'This yard is your factory. You run it by skating.' },
  { id: 'ollie', title: 'Ollie',
    kb: 'Hold <b>SPACE</b> to crouch, release to pop', pad: 'Hold <b>A</b> to crouch, release to pop' },
  { id: 'rail', title: 'Lay a rail over the ore',
    kb: '<b>TAB</b> into build, pick <b>Rail</b>, then <b>LMB</b>-drag a rail across the pink crystals',
    pad: '<b>SELECT</b> into build, pick <b>Rail</b>, then hold <b>A</b> and drag across the pink crystals',
    why: 'Ore seams are mined by grinding — but only along a rail laid over them.',
    target: 'ore' },
  { id: 'mine', title: 'Grind for ore',
    kb: '<b>TAB</b> back to skate · ollie onto your rail and hold <b>L</b> to grind the seam',
    pad: '<b>SELECT</b> back to skate · ollie onto your rail and hold <b>Y</b> to grind the seam',
    why: 'Every crystal you grind over drops 1 ORE into your bag. Grab 3.',
    target: 'ore', count: 3 },
  { id: 'smelter', title: 'Build a Smelter',
    kb: '<b>TAB</b> into build · <b>C</b> for Factory · place a <b>Smelter</b> near your rail',
    pad: '<b>SELECT</b> into build · <b>LS</b> click for Factory · place a <b>Smelter</b> near your rail',
    why: 'Machines turn raw goods into products. The Smelter turns ORE into INGOTS.',
    target: 'ore' },
  { id: 'smelt', title: 'Feed the Smelter',
    kb: 'Grind to build <b>HEAT</b>, then roll through the Smelter gate with ore in your bag',
    pad: 'Grind to build <b>HEAT</b>, then roll through the Smelter gate with ore in your bag',
    why: 'Machines run on trick energy. Grinds make HEAT; the Smelter takes it with your ore.',
    hint: 'No ingot yet? Grind a rail first so your combo carries HEAT, then hit the gate again.', hintAfter: 25,
    target: 'smelter' },
  { id: 'ingot', title: 'Grab the ingot',
    kb: 'Roll through the Smelter again to pick up the <b>INGOT</b>', pad: 'Roll through the Smelter again to pick up the <b>INGOT</b>',
    why: 'Finished goods wait inside the machine until someone skates through to collect them.',
    target: 'smelter' },
  { id: 'ledge', title: 'Build a Dispatch Ledge',
    kb: '<b>TAB</b> into build · <b>C</b> for Factory · place a <b>Dispatch Ledge</b>',
    pad: '<b>SELECT</b> into build · <b>LS</b> click for Factory · place a <b>Dispatch Ledge</b>',
    why: 'The ledge is where goods leave the yard. Shipping pays CRED and fills contracts.',
    target: 'smelter' },
  { id: 'ship', title: 'Ship it',
    kb: 'Grind or roll across the <b>Dispatch Ledge</b> with the ingot in your bag',
    pad: 'Grind or roll across the <b>Dispatch Ledge</b> with the ingot in your bag',
    why: 'Rail → Smelter → Ledge. That’s a full production line.',
    target: 'ledge' },
  { id: 'ghost', title: 'Record a Ghost',
    kb: 'Press <b>R</b>, skate one lap: <b>rail → Smelter → Ledge</b>, then <b>R</b> again at the pink ring',
    pad: 'Press <b>START</b>, skate one lap: <b>rail → Smelter → Ledge</b>, then <b>START</b> at the pink ring',
    why: 'A Ghost replays your lap on loop and works the machines just like you do.',
    target: 'ring' },
  { id: 'crew', title: 'Your crew at work',
    kb: 'Watch your Ghost run the line — it’ll ship on its own', pad: 'Watch your Ghost run the line — it’ll ship on its own',
    why: 'Each Ghost is a worker. Stack more laps and machines to grow the factory.',
    hint: 'Not shipping? Re-record a lap that grinds the seam, hits the Smelter twice and crosses the Ledge.', hintAfter: 30,
    target: 'ledge' },
  { id: 'contract', title: 'Contracts unlock pieces',
    kb: 'Jobs in the tracker pay out new machines — the Press is next', pad: 'Jobs in the tracker pay out new machines — the Press is next',
    why: 'Each new machine takes the last one’s output. Keep chaining.',
    hud: 'goals', dwell: 9 },
  { id: 'shop', title: 'CRED & the shop',
    kb: 'Shipping earns CRED. Press <b>G</b> for the Skate Shop', pad: 'Shipping earns CRED. Open pause → <b>SKATE SHOP</b>',
    why: 'Spend it on board upgrades and decks. That’s the tour — the yard is yours.',
    hud: 'cred', dwell: 14 },
];

const IDX = Object.fromEntries(STEPS.map((s, i) => [s.id, i]));
// Pre-rework save indices → the closest step in the current list.
const LEGACY_IDS = ['push', 'ollie', 'rail', 'smelt', 'ingot', 'ship', 'ghost', 'contract', 'contract', 'shop', null, null];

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
    this._contractN = null;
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
    if (d.stepId && IDX[d.stepId] != null) this.step = IDX[d.stepId];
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
    const p = findPiece(w, step.target);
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
    if (id === 'ledge' && findPiece(w, 'ledge')) return this._advance();
    if (id === 'ingot' && game.actor?.bag?.includes('ingot')) return this._advance();

    if (id === 'ghost') {
      const n = game.stats?.ghostsRecorded || 0;
      if (this._ghosts == null) this._ghosts = n;
      else if (n > this._ghosts) return this._advance();
    }
    if (id === 'contract') {
      const n = game.progression?.done?.size || 0;
      if (this._contractN == null) this._contractN = n;
      else if (n > this._contractN) return this._advance();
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
