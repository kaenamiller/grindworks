// Headless checks and camera poses for the F4 skate pieces / overlay / unlock shots.
import * as THREE from 'three';
import { CELL, RAIL_Y } from '../config.js';
import { SKATE_PIECES } from './pieces/skate.js';
import { MAP } from './map.js';
import { CRAFT_HALLS, MQ } from './pieces/factory-kit.js';
import { Actor } from '../game/actor.js';
import { OUT_CAP } from '../game/machines.js';

const TYPES = ['spine', 'hubba', 'kinkRail', 'rainbowRail', 'manualPad'];

function hideTitle() {
  document.getElementById('title')?.classList.add('hidden');
  document.getElementById('start-btn')?.click();
}

function findCell(world, type, rot = 0) {
  const i0 = MAP.spawn.i, j0 = MAP.spawn.j;
  for (let r = 1; r < 24; r++) {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const i = i0 + di, j = j0 + dj;
      if (world.canPlace(type, i, j, rot)) return { i, j, rot };
    }
  }
  return null;
}

function place(world, type, rot = 0) {
  const cell = findCell(world, type, rot);
  if (!cell) return null;
  return world.place(type, cell.i, cell.j, cell.rot);
}

function near(a, b, eps = 0.04) { return Math.abs(a - b) <= eps; }

function grindAsserts(world) {
  const fails = [], placed = {};
  const rainbow = SKATE_PIECES.rainbowRail.grind[0].pts;
  const apex = rainbow.reduce((m, p) => Math.max(m, p[2]), 0);
  if (!near(rainbow[0][2], RAIL_Y) || !near(rainbow.at(-1)[2], RAIL_Y)) fails.push('rainbow ends must sit at RAIL_Y');
  if (!near(apex, 1.6, 0.02)) fails.push(`rainbow apex ${apex} expected 1.6`);
  const hubba = SKATE_PIECES.hubba.grind[0].pts;
  if (hubba[0][2] !== 1.5 || hubba.at(-1)[2] !== .6) fails.push('hubba grind must run 1.5 → 0.6');
  if (SKATE_PIECES.hubba.grind[0].kind !== 'ledge') fails.push('hubba kind ledge');
  const kink = SKATE_PIECES.kinkRail.grind[0];
  if (kink.kind !== 'rail') fails.push('kinkRail kind rail');
  if (!near(kink.pts[0][2], 1.6) || !near(kink.pts.at(-1)[2], RAIL_Y)) fails.push('kinkRail flat-down-flat heights');
  if (SKATE_PIECES.spine.vert !== true) fails.push('spine needs vert: true');
  if (!near(SKATE_PIECES.spine.height(CELL, CELL), SKATE_PIECES.spine.grind[0].pts[0][2])) fails.push('spine mesh/grind crest mismatch');
  if (SKATE_PIECES.manualPad.height(0, 0) !== .35) fails.push('manualPad height 0.35');

  for (const type of TYPES) {
    const p = place(world, type);
    if (!p) fails.push(`could not place ${type}`);
    else placed[type] = p;
  }

  const rb = placed.rainbowRail;
  if (rb) {
    const south = { i: rb.i, j: rb.j - 1 }, north = { i: rb.i, j: rb.j + 4 };
    const rails = [];
    if (world.canPlace('rail', south.i, south.j, 0)) rails.push(world.place('rail', south.i, south.j, 0, { axis: 'z' }));
    if (world.canPlace('rail', north.i, north.j, 0)) rails.push(world.place('rail', north.i, north.j, 0, { axis: 'z' }));
    world.rebuildGraph();
    const rainbowEdges = world.graph.edges.filter(e => e.piece === rb);
    const hi = Math.max(...rainbowEdges.map(e => Math.max(world.graph.nodes[e.a].p.y, world.graph.nodes[e.b].p.y))) - (rb.y0 ?? 0);
    if (!near(hi, 1.6, 0.05)) fails.push(`graph rainbow apex ${hi}`);
    for (const rail of rails.filter(Boolean)) {
      const welded = world.graph.nodes.some(n => {
        const owners = new Set(n.edges.map(k => world.graph.edges[k].piece?.id));
        return owners.has(rb.id) && owners.has(rail.id);
      });
      if (!welded) fails.push(`rainbow did not weld to rail ${rail.id}`);
    }
  } else world.rebuildGraph();

  const kr = placed.kinkRail;
  if (kr) {
    const pts = kr.def.grind[0].pts.map(([u, v, y]) => {
      const w = world.toWorld(kr, u, v); return { ...w, y };
    });
    const mid = pts[1].y > pts[2].y && pts[2].y >= pts[3].y - 1e-6;
    if (!mid) fails.push('kinkRail slope should drop on the middle span');
    const end = { i: kr.i, j: kr.j + 5 };
    if (world.canPlace('rail', end.i, end.j, 0)) {
      const rail = world.place('rail', end.i, end.j, 0, { axis: 'z' });
      world.rebuildGraph();
      const welded = world.graph.nodes.some(n => {
        const owners = new Set(n.edges.map(k => world.graph.edges[k].piece?.id));
        return owners.has(kr.id) && owners.has(rail.id);
      });
      if (!welded) fails.push('kinkRail low end did not weld to a straight rail');
    }
  }

  return { ok: !fails.length, fails, placed };
}

function lookAt(camera, x, y, z, dist = 9, height = 4.2) {
  camera.position.set(x + dist * .4, height, z + dist);
  camera.lookAt(x, y, z);
}

function installPose(shot, world, placed) {
  const orig = THREE.PerspectiveCamera.prototype.updateMatrixWorld;
  THREE.PerspectiveCamera.prototype.updateMatrixWorld = function (force) {
    if (this.fov > 28 && this.fov < 110) {
      if (shot === 'overlay') {
        const c = world.cellCenter(MAP.spawn.i + 6, MAP.spawn.j);
        lookAt(this, c.x, .8, c.z, 14, 8);
      } else if (shot === 'unlock') {
        // the Long Climb gate between the harbor plaza and the upper foundry
        const g = MAP.gates.find(q => q.zone === 'smelt_hall');
        const y = world.baseHeightAt(g.x, g.z + 2);
        lookAt(this, g.x, y + 1.6, g.z, 14, y + 6);
      } else if (HALL_SHOTS[shot] && hallPieces[HALL_SHOTS[shot].cam[0]]) {
        const [k, side, back, height, ly, lu = 0, lv = .45] = HALL_SHOTS[shot].cam, p = hallPieces[k], y0 = p.y0 ?? 0;
        const D = p.def.fd * CELL, W = p.def.fw * CELL;
        const eye = world.toWorld(p, W / 2 + side, -back), at = world.toWorld(p, W / 2 + lu, D * lv);
        this.position.set(eye.x, y0 + height, eye.z);
        this.lookAt(at.x, y0 + ly, at.z);
      } else if (placed[shot]) {
        const p = placed[shot];
        lookAt(this, p.cx, 1.1, p.cz, shot === 'kinkRail' || shot === 'hubba' ? 11 : 7.5, 4.2);
      } else if (placed.spine) {
        const p = placed.spine;
        lookAt(this, p.cx, 1.1, p.cz, 8, 4.6);
      }
    }
    return orig.call(this, force);
  };
}

// Phase 3 trick-hall showcase shots (`?f4=hall-press`, `hall-mill`, `hall-winder`, `hall-assembler`, `halls`):
// halls go on the flat Harbor build pad (y 0) so the camera sees each skate obstacle cleanly.
// cam = [focus piece index, side offset (m, +u), back distance (m, in front of the v = 0 mouth), height, look-at y]
const HALL_SHOTS = {
  'hall-press': { place: [['press', 14, 48]], cam: [0, 1.2, 6.5, 2.6, 0.9] },
  'hall-mill': { place: [['mill', 14, 48]], cam: [0, 1.4, 6.0, 2.3, 1.0] },
  'hall-winder': { place: [['winder', 14, 46]], cam: [0, 9.5, 3.5, 7.5, 2.0] },
  'hall-assembler': { place: [['assembler', 12, 44]], cam: [0, 13, 7, 15.5, 1.2] },
  halls: { place: [['press', -8, 52], ['mill', 6, 52], ['winder', 19, 50]], cam: [1, 3, 22, 10, 2.2] },
  // Split input / output showcase: front-right 3/4 view of the v = 0 intake marquee + the +u side Output Bay,
  // hall cooking (busy), one input loaded / one missing, finished goods stacked on the bay, OVERDRIVE.
  'bay-smelter': { place: [['smelter', 14, 48]], cam: [0, -9.5, 8.5, 6.2, 2.4, -3.2, .3], bay: true },
  'bay-winder': { place: [['winder', 14, 46]], cam: [0, -11, 10, 7.4, 2.6, -3.6, .3], bay: true },
  'bay-smelter-close': { place: [['smelter', 14, 48]], cam: [0, -7.5, 4.6, 4.4, 1.8, -4.2, .3], bay: true },
  'bay-foundry': { place: [['foundry', 14, 46]], cam: [0, -11, 10, 7.4, 2.6, -3.6, .3], bay: true },
  // Marquee board showcase (`?f4=mq-smelter|mq-foundry|mq-assembler`): straight-on rider's-eye view of the intake
  // board, each in a representative state (Ghost-fed OVERDRIVE · one input missing + energy short · REDLINE 4-flavor).
  'mq-smelter': { place: [['smelter', 14, 48]], cam: [0, .6, 8.5, 2.6, 4.3, 0, 0], state: (m) => {
    m.busy = true; m.progress = .62; m.outBuf = 5; m.overclockTier = 1; m.overclock = 7; m.lastFeedMult = 5; m.lastStoke = 2; m.lastFeedGhost = true;
    m.inBufs.ore = 4; m.energy.heat = 28;
  } },
  'mq-foundry': { place: [['foundry', 14, 46]], cam: [0, .6, 8.5, 2.6, 4.3, 0, 0], state: (m) => {
    m.busy = false; m.progress = 0; m.outBuf = 0; m.overclockTier = 0; m.overclock = 0; m.lastFeedMult = 2; m.lastStoke = 1.25; m.lastFeedGhost = false;
    m.inBufs.ingot = 2; m.inBufs.carbon = 0; m.energy.heat = 3; m.starve = { kind: 'input', items: ['carbon'] };
  } },
  'mq-assembler': { place: [['assembler', 12, 44]], cam: [0, .6, 8.5, 2.6, 4.3, 0, 0], state: (m) => {
    m.busy = true; m.progress = .35; m.outBuf = 2; m.overclockTier = 2; m.overclock = 8; m.lastFeedMult = 9; m.lastStoke = 3; m.lastFeedGhost = true;
    m.inBufs.motor = 1; m.inBufs.bearing = 0; m.energy.heat = 6; m.energy.spin = 2; m.energy.lift = 1; m.energy.pressure = 0;
    if (m.bowlCharge != null) { m.bowlCharge = .72; m.bowlIdle = 0; }
  } },
};
/** Showcase state for the bay shots (kept alive on an interval so the sim never drains it). */
function bayShowState(m) {
  const inputs = Object.keys(m.recipe.inputs);
  m.busy = true; m.progress = .62; m.outBuf = 7; m.overclockTier = 1; m.overclock = 9; m.lastStoke = 1.75; m.lastFeedGhost = false;
  inputs.forEach((it, k) => { m.inBufs[it] = k === 0 ? 2 : 0; });
  for (const f of Object.keys(m.recipe.energy)) m.energy[f] = m.recipe.energy[f] * .7;
}
const hallPieces = [];
function placeHalls(world, shot) {
  const def = HALL_SHOTS[shot];
  for (const [type, x, z] of def.place) {
    const c = world.cellOf(x, z);
    const p = world.canPlace(type, c.i, c.j, 0) ? world.place(type, c.i, c.j, 0) : null;
    hallPieces.push(p);
    if (p?.machine) {
      p.machine.busy = true; p.machine.progress = .4;
      if (p.machine.bowlCharge != null) { p.machine.bowlCharge = .72; p.machine.bowlIdle = 0; }
    }
  }
  world.rebuildGraph();
}

function report(result) {
  window.__GW_F4 = result;
  let el = document.getElementById('gw-f4');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gw-f4';
    el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;font:700 13px monospace;color:#d6ff4a;background:#000c;padding:8px;max-width:420px';
    document.body.appendChild(el);
  }
  el.textContent = result.ok ? `F4 OK${result.falls != null ? ` falls:${result.falls}` : ''}` : `F4 FAIL ${result.fails.join(' | ')}`;
  console.warn('[F4]', result);
}

export function runF4(world, shot) {
  hideTitle();
  const kind = shot && shot !== '1' ? shot : 'test';
  const result = grindAsserts(world);
  if (kind === 'overlay' || kind === 'test') world.setGrindOverlay(true);
  if (kind === 'unlock') {
    world.unlockZone('smelt_hall');
    result.falls = world.zoneFalls.reduce((n, e) => n + e.root.children.length, 0);
    for (const effect of world.zoneFalls) effect.update(0.72);
    for (const effect of world.zoneFalls) effect.update = () => false;
  }
  if (HALL_SHOTS[kind]) {
    // keep the machines animated (busy) for the shot; Assembly Bowl ring shown at 72% charge
    placeHalls(world, kind);
    const bay = HALL_SHOTS[kind].bay;
    const keep = () => { for (const p of world.machinePieces) if (p.machine?.recipe) { if (HALL_SHOTS[kind].state) { HALL_SHOTS[kind].state(p.machine); continue; } if (bay) { bayShowState(p.machine); continue; } p.machine.busy = true; p.machine.progress = .4; if (p.machine.bowlCharge != null) { p.machine.bowlCharge = .72; p.machine.bowlIdle = 0; } } };
    keep();
    setInterval(keep, 200);
  }
  if (kind === 'test') {
    // Split input / output gameplay checks need the live Game (skater physics): run once it exists.
    const started = performance.now();
    const go = () => {
      if (!window.game?.skater && performance.now() - started < 8000) { setTimeout(go, 100); return; }
      let bay;
      try { bay = bayAsserts(world, window.game); } catch (e) { bay = { fails: [`bay test threw: ${e?.message}`], log: [String(e?.stack)] }; }
      result.fails.push(...bay.fails); result.ok = !result.fails.length; result.bay = bay.log;
      report(result);
    };
    setTimeout(go, 200);
  }
  installPose(kind, world, result.placed);
  report(result);
}


// ---------------------------------------------------------------------------------------------
// SPLIT INPUT / OUTPUT checks (`?f4=test`): every crafting hall has an intake zone + a separate side Output Bay.
// ---------------------------------------------------------------------------------------------
const noop = {
  stick: () => ({ x: 0, y: 0 }), held: () => false, pressed: () => false, dirName: () => 'n',
  manualTap: () => null, manualDir: () => null, manualBuffered: () => null, consumeManualTap: () => {},
};
const fakeStats = () => ({ now: 0, mine() {}, scavenge() {}, craft() {}, ship() { return 0; }, grindOn() {}, gateCombo() {}, noteRedline() {}, noteHotCircuit() {}, onEvent: null });

function findHallSpot(world, type, used) {
  const c0 = world.cellOf(14, 40);
  for (let r = 0; r < 60; r++) {
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = c0.i + di, j = c0.j + dj;
      if (!world.canPlace(type, i, j, 0)) continue;
      const { x, z } = world.pieceCenter(type, i, j, 0);
      const ev = world.evaluatePlacement(type, x, z, 0, {});
      if (!ev.ok || world.outputBayIssue(type, x, z, 0, ev.y0)) continue;
      // keep every hall's Output Bay clear of the halls placed before it
      const p = world.place(type, i, j, 0, { silent: true });
      if (!p) continue;
      const bays = [p, ...used].map(q => world.outputBayCenter(q));
      const clash = used.some(q => { const b = world.outputBayCenter(q); return world.pieceAt(b.x, b.z); })
        || bays.some((b, k) => bays.some((o, l) => l !== k && Math.hypot(b.x - o.x, b.z - o.z) < 5));
      if (!clash) return p;
      world.remove(p.id, true);
    }
  }
  return null;
}

/** Ride the real skater for `frames` at 60 Hz, feeding the factory through `actor` every frame. */
function ride(world, sk, actor, stats, frames, onFrame) {
  for (let k = 0; k < frames; k++) {
    sk.update(1 / 60, noop);
    actor.interact(world, sk.pos.x, sk.pos.y, sk.pos.z, sk.trickState(), stats, null);
    world.update(1 / 60, stats, null);
    onFrame?.(k);
  }
}

function bayAsserts(world, game) {
  const fails = [], log = [];
  const fail = (m) => { fails.push(m); log.push('FAIL ' + m); };
  const halls = {}, used = [];
  for (const type of CRAFT_HALLS) {
    const p = findHallSpot(world, type, used);
    if (!p) { fail(`could not place ${type} with a clear Output Bay`); continue; }
    halls[type] = p; used.push(p);
  }
  world.rebuildGraph();
  const stats = fakeStats();
  // ---- 3. every hall: zones, stack, marquee, cooking bar ----
  for (const [type, p] of Object.entries(halls)) {
    const d = p.def, z = d.outputZone, iz = d.zone, ui = p.mesh.userData.hallUI, m = p.machine;
    if (!z) { fail(`${type}: no outputZone`); continue; }
    const overlap = !(z.u0 > iz.u1 || z.u1 < iz.u0 || z.v0 > iz.v1 || z.v1 < iz.v0);
    if (overlap) fail(`${type}: inputZone and outputZone overlap`);
    if (z.u1 >= 0) fail(`${type}: Output Bay must sit outside the footprint on the right-hand (u < 0) flank`);
    const bc = world.outputBayCenter(p), ic = world.intakePoint(p);
    if (world.outputBaysAt(bc.x, bc.y, bc.z)[0] !== p) fail(`${type}: outputBaysAt misses its own bay`);
    if (world.machinesAt(bc.x, bc.y + .5, bc.z).includes(p)) fail(`${type}: bay centre is inside the intake zone`);
    const mid = world.toWorld(p, d.fw * CELL / 2, d.fd * CELL / 2);
    if (!world.machinesAt(mid.x, (p.y0 ?? 0) + .5, mid.z).includes(p)) fail(`${type}: hall centre not in intake zone`);
    if (world.outputBaysAt(mid.x, (p.y0 ?? 0) + .5, mid.z).includes(p)) fail(`${type}: hall centre inside the Output Bay`);
    if (!ui) { fail(`${type}: no hall readouts`); continue; }
    if (ui.bay.stack.length !== OUT_CAP) fail(`${type}: stack has ${ui.bay.stack.length} slots`);
    let draws = 0; const orig = ui.marquee.tex; void orig;
    const vis = () => ui.bay.stack.filter(o => o.visible).length;
    for (const n of [0, 3, 7, 12]) {
      m.outBuf = n; world.update(1 / 60, stats, null);
      if (vis() !== n) fail(`${type}: outBuf ${n} shows ${vis()} stacked items`);
    }
    m.outBuf = 0; m.busy = true; m.progress = .5; world.update(1 / 60, stats, null);
    const cook = ui.marquee.bars.cook[0], full = cook.userData.full;
    if (Math.abs(cook.scale.x - (m.progress || 0) * full) > .05 * full) fail(`${type}: cook bar ${(cook.scale.x / full).toFixed(2)} vs progress ${m.progress.toFixed(2)}`);
    if (!ui.key) fail(`${type}: marquee never drew`);
    // No canvas thrashing: steady state must not redraw.
    const key0 = ui.key; let redraws = 0;
    const needs = ui.marquee.tex.version;
    m.busy = false; m.progress = 0; world.update(1 / 60, stats, null);
    const v1 = ui.marquee.tex.version;
    for (let k = 0; k < 30; k++) world.update(1 / 60, stats, null);
    redraws = ui.marquee.tex.version - v1;
    if (redraws > 0) fail(`${type}: marquee redrew ${redraws}× in a steady state`);
    void needs; void key0; void draws;
    m.overclockTier = 1; m.overclock = 5; world.update(1 / 60, stats, null);
    if (!/\|1\.50\|1\|/.test(ui.key)) fail(`${type}: marquee key missing OVERDRIVE (${ui.key})`);
    m.overclockTier = 0; m.overclock = 0; m.outBuf = 0;
    for (const it of Object.keys(m.inBufs)) m.inBufs[it] = 0;
    for (const f of Object.keys(m.energy)) m.energy[f] = 0;
    world.update(1 / 60, stats, null);
    log.push(`${type}: bay u ${z.u0.toFixed(2)}–${z.u1.toFixed(2)} v ${z.v0.toFixed(2)}–${z.v1.toFixed(2)} · intake u ${d.intakeU} · ok`);
    void ic;
  }
  const sm = halls.smelter, pr = halls.press, sk = game?.skater;
  if (!sm || !sk) { fail('smelter / skater missing'); return { fails, log }; }
  const ms = sm.machine, y0 = sm.y0 ?? 0, D = sm.def.fd * CELL;
  // ---- 1. grind the Smelter's center rail with ore: deposits + cooks, never picks up waiting ingots ----
  {
    const a = new Actor('test-player');
    a.bagCap = 12; a.bag = ['ore', 'ore', 'ore']; a.tally.heat = 20;
    ms.outBuf = 2;
    const start = world.toWorld(sm, sm.def.fw * CELL / 2, .7);
    sk.pos.set(start.x, y0 + RAIL_Y + .35, start.z); sk.vel?.set?.(0, 0, 0);
    sk.mode = 'air'; sk.speed = 7; sk.vy = 0; sk.heading = sk.bodyYaw = 0; sk.noGrindT = 0; sk.vert = null;
    const snapped = sk.tryGrind(noop, false);
    if (!snapped || sk.mode !== 'grind') fail(`smelter center rail did not snap (mode ${sk.mode})`);
    let grindFrames = 0, ingotSeen = false, cooked = false;
    ride(world, sk, a, stats, 70, () => { if (sk.mode === 'grind') grindFrames++; if (a.bag.includes('ingot')) ingotSeen = true; if (ms.busy) cooked = true; });
    const ore = a.bag.filter(x => x === 'ore').length;
    if (ore >= 3) fail(`grinding the smelter deposited no ore (bag ${a.bag.join(',')})`);
    if (ingotSeen) fail('grinding the smelter intake picked up an ingot');
    if (!cooked && !(ms.made > 0)) fail('smelter never started cooking after the ore deposit');
    if (ms.outBuf < 2) fail(`smelter outBuf dropped to ${ms.outBuf} from the intake`);
    log.push(`1 grind intake: ${grindFrames} grind frames · ore left ${ore} · inBuf ${ms.inBufs.ore} · busy/made ${cooked}/${ms.made} · outBuf ${ms.outBuf} · bag ${a.bag.join(',') || '—'}`);
  }
  // ---- 2. roll (no trick) over the side Output Bay: picks up ingots, never deposits ore ----
  {
    for (let k = 0; k < 200 && ms.busy; k++) world.update(1 / 60, stats, null);
    ms.energy.heat = 0; // no new craft may start mid-roll: any inBuf change would then be a deposit
    const before = ms.outBuf, inBefore = ms.inBufs.ore;
    const a = new Actor('test-roller');
    a.bagCap = 12; a.bag = ['ore']; a.tally.heat = 20;
    const z = sm.def.outputZone, uc = (z.u0 + z.u1) / 2;
    const start = world.toWorld(sm, uc, z.v0 - 2.2); // roll along +v straight across the pad, parallel to the hall
    sk.pos.set(start.x, world.heightAt(start.x, start.z), start.z);
    sk.mode = 'ground'; sk.speed = 8; sk.vy = 0; sk.heading = sk.bodyYaw = 0; sk.vert = null; sk.manual = false;
    let minSpeed = Infinity, onPad = 0, inIntake = 0;
    ride(world, sk, a, stats, 60, () => {
      const t = sk.trickState();
      if (t.grinding || t.manual || t.flipping || t.grabbing) fail('roller performed a trick');
      if (world.outputBaysAt(sk.pos.x, sk.pos.y, sk.pos.z).includes(sm)) onPad++;
      if (world.machinesAt(sk.pos.x, sk.pos.y, sk.pos.z).includes(sm)) inIntake++;
      minSpeed = Math.min(minSpeed, sk.speed);
    });
    const got = a.bag.filter(x => x === 'ingot').length;
    if (!onPad) fail('roller never crossed the Output Bay');
    if (got !== Math.min(before, 11)) fail(`roll over bay picked up ${got} ingot(s), expected ${before}`);
    if (!a.bag.includes('ore')) fail('roll over bay deposited ore');
    if (ms.inBufs.ore !== inBefore) fail('smelter inBuf changed from a bay roll');
    if (sk.mode !== 'ground' || minSpeed < 4) fail(`bay snagged the roller (mode ${sk.mode}, min speed ${minSpeed.toFixed(2)})`);
    if (inIntake) fail('bay roll lane touched the intake zone');
    log.push(`2 roll bay: ${onPad} pad frames · picked ${got}/${before} ingot · ore kept · min speed ${minSpeed.toFixed(2)} · mode ${sk.mode}`);
  }
  // ---- 4. Ghost feeder (intake) + courier (Output Bay → Press intake) relay ----
  if (pr) {
    const mp = pr.machine;
    ms.outBuf = 0; ms.busy = false; ms.progress = 0; ms.inBufs.ore = 0; ms.energy.heat = 0;
    const feeder = new Actor('ghost-feeder', true), courier = new Actor('ghost-courier', true);
    feeder.bag = ['ore', 'ore']; feeder.tally.heat = 20; feeder.bagCap = 12; courier.bagCap = 12;
    const ip = world.toWorld(sm, sm.def.fw * CELL / 2, D / 2);
    feeder.interact(world, ip.x, y0 + RAIL_Y + .05, ip.z, { grinding: true }, stats, null);
    if (feeder.bag.length) fail(`ghost feeder kept ${feeder.bag.length} ore`);
    for (let k = 0; k < 600 && ms.outBuf < 2; k++) world.update(1 / 60, stats, null);
    if (ms.outBuf < 2) fail(`relay: smelter made ${ms.outBuf} ingots`);
    // courier passes the intake first (no pickup there), then sweeps the bay
    courier.interact(world, ip.x, y0 + .3, ip.z, { grinding: true }, stats, null);
    if (courier.bag.length) fail('ghost courier picked up at the intake');
    const bc = world.outputBayCenter(sm);
    courier.interact(world, bc.x, bc.y + .2, bc.z, false, stats, null);
    const carried = courier.bag.filter(x => x === 'ingot').length;
    if (carried !== 2) fail(`ghost courier picked ${carried} ingots at the bay`);
    const pp = world.toWorld(pr, pr.def.intakeU, pr.def.fd * CELL / 2);
    const inB = mp.inBufs.ingot || 0;
    courier.interact(world, pp.x, (pr.y0 ?? 0) + .6, pp.z, { manual: true }, stats, null);
    if ((mp.inBufs.ingot || 0) - inB !== 2 && !(mp.busy)) fail(`press got ${(mp.inBufs.ingot || 0) - inB} ingots from the courier`);
    log.push(`4 relay: smelter → bay (${carried} ingot) → press intake (press inBuf ${mp.inBufs.ingot}, busy ${mp.busy})`);
  } else fail('press missing for relay test');
  // ---- save compatibility: a pre-split save (legacy inBuf / outBuf, no bay fields) round-trips through load() ----
  {
    const snap = world.serialize();
    const sp = snap.pieces.find(q => q.type === 'smelter');
    if (sp) {
      sp.machine = { kind: 'smelter', inBuf: 2, outBuf: 4, energy: { heat: 1 }, busy: false, progress: 0, made: 9 }; // old shape
      world.load(snap);
      const lp = world.machinePieces.find(q => q.type === 'smelter');
      world.update(1 / 60, stats, null);
      const vis = lp?.mesh.userData.hallUI?.bay.stack.filter(o => o.visible).length;
      if (!lp || lp.machine.inBufs.ore !== 2 || lp.machine.outBuf !== 4) fail(`legacy save lost buffers (ore ${lp?.machine.inBufs.ore}, out ${lp?.machine.outBuf})`);
      if (vis !== 4) fail(`legacy save bay shows ${vis} items, expected 4`);
      const placed = world.machinePieces.filter(q => CRAFT_HALLS.includes(q.type)).length;
      if (placed !== Object.keys(halls).length) fail(`reload kept ${placed}/${Object.keys(halls).length} halls`);
      log.push(`5 legacy save: ore ${lp?.machine.inBufs.ore} · out ${lp?.machine.outBuf} · stack ${vis} · halls ${placed}`);
    } else fail('serialize lost the smelter');
  }
  void MQ; void THREE;
  return { fails, log };
}
