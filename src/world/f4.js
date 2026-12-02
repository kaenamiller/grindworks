// Headless checks and camera poses for the F4 skate pieces / overlay / unlock shots.
import * as THREE from 'three';
import { CELL, RAIL_Y } from '../config.js';
import { SKATE_PIECES } from './pieces/skate.js';
import { MAP } from './map.js';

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
        const [k, side, back, height, ly] = HALL_SHOTS[shot].cam, p = hallPieces[k], y0 = p.y0 ?? 0;
        const D = p.def.fd * CELL, W = p.def.fw * CELL;
        const eye = world.toWorld(p, W / 2 + side, -back), at = world.toWorld(p, W / 2, D * .45);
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
};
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
    const keep = () => { for (const p of world.machinePieces) if (p.machine?.recipe) { p.machine.busy = true; p.machine.progress = .4; if (p.machine.bowlCharge != null) { p.machine.bowlCharge = .72; p.machine.bowlIdle = 0; } } };
    setInterval(keep, 200);
  }
  installPose(kind, world, result.placed);
  report(result);
}
