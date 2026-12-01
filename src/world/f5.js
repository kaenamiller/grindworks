// Headless checks and cameras for F5 landmarks.
import * as THREE from 'three';
import { CELL, GRID_W } from '../config.js';
import { MAP } from './map.js';
import { PIECES } from './pieces.js';
import { ladleH, pondH, crushH, spurH } from './pieces/landmarks.js';

const MARKS = ['starterSpot', 'ladle', 'coolingPond', 'crusherRow', 'theSpur'];
const LADLE_D = 10 * CELL;
const idle = {
  stick: () => ({ x: 0, y: 0 }), held: () => false, pressed: () => false, dirName: () => 'n',
  manualTap: () => null, manualDir: () => null, manualBuffered: () => null, consumeManualTap: () => {},
};

function hideTitle() {
  document.getElementById('title')?.classList.add('hidden');
  document.getElementById('start-btn')?.click();
}

function find(world, type) {
  for (const p of world.pieces.values()) if (p.type === type) return p;
  return null;
}

function lookAt(camera, x, y, z, dist, height) {
  camera.position.set(x + dist * 0.35, height, z + dist);
  camera.lookAt(x, y, z);
}

function installPose(shot, world) {
  const orig = THREE.PerspectiveCamera.prototype.updateMatrixWorld;
  THREE.PerspectiveCamera.prototype.updateMatrixWorld = function (force) {
    if (this.fov > 28 && this.fov < 110) {
      const high = /Hi$/i.test(shot), type = shot.replace(/Hi$/i, '');
      const p = find(world, MARKS.includes(type) ? type : 'ladle');
      if (p) {
        if (high) lookAt(this, p.cx, 1.2, p.cz, 6, 28);
        else if (type === 'theSpur') lookAt(this, p.cx, 1.2, p.cz, 16, 7);
        else if (type === 'crusherRow') lookAt(this, p.cx, 1.1, p.cz, 14, 6);
        else if (type === 'coolingPond') lookAt(this, p.cx, 1.3, p.cz, 14, 6.5);
        else if (type === 'ladle') lookAt(this, p.cx, 1.8, p.cz, 16, 8.5);
        else lookAt(this, p.cx, 0.7, p.cz, 9, 3.8);
      }
    }
    return orig.call(this, force);
  };
}

function occupancy(world) {
  const fails = [];
  const blocked = (i, j, why) => {
    const p = world.pieceAtCell(i, j);
    if (p?.static) fails.push(`${why} blocked by ${p.type} at ${i},${j}`);
  };
  blocked(MAP.spawn.i, MAP.spawn.j, 'spawn');
  for (const s of MAP.starter) {
    const def = PIECES[s.type]; if (!def) continue;
    const W = s.rot % 2 ? def.fd : def.fw, D = s.rot % 2 ? def.fw : def.fd;
    for (let a = 0; a < W; a++) for (let b = 0; b < D; b++) blocked(s.i + a, s.j + b, 'starter');
  }
  for (const z of world.zones) {
    let free = 0;
    const [i0, j0, i1, j1] = z.rect;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!world.pieceAtCell(i, j)) free++;
    if (free < 40) fails.push(`${z.id} only ${free} empty cells`);
  }
  for (const t of MARKS) if (!find(world, t)) fails.push(`missing ${t}`);
  const pond = find(world, 'coolingPond');
  if (pond) {
    for (const [ci, type] of world.ore) if (type === 'copper') {
      const i = ci % GRID_W, j = Math.floor(ci / GRID_W);
      if (world.occ.get(ci) === pond.id) fails.push(`pond covers copper ${i},${j}`);
    }
  }
  return fails;
}

function mathChecks() {
  const fails = [];
  if (Math.abs(ladleH(0, 10) - 3.5) > 0.05 || ladleH(6, 10) > 0.05) fails.push('ladle U profile');
  const lip = ladleH(11.88, 10), back = ladleH(11.63, 10);
  if ((lip - back) / 0.25 < 1.6) fails.push(`ladle lip slope ${(lip - back) / 0.25}`);
  if (pondH(10, 8) > 0.2) fails.push('pond floor should be flat');
  if (crushH(1.5, 8) < 1) fails.push('car stack height');
  if (Math.abs(spurH(8.4, 11.2) - 3.2) > 0.05) fails.push('boxcar roof height');
  return fails;
}

const POND_MID = 10; // 10*CELL/2 wait POND_W/2 = 10

function physics(world, game) {
  const fails = [];
  for (const z of world.zones) if (!z.unlocked) world.unlockZone(z.id);
  world.rebuildGraph();
  const ladle = find(world, 'ladle');
  if (ladle && game?.skater) {
    const w = world.toWorld(ladle, 11.82, LADLE_D / 2);
    const sk = game.skater;
    sk.pos.set(w.x, world.heightAt(w.x, w.z), w.z);
    sk.heading = sk.bodyYaw = Math.PI / 2;
    sk.speed = 16; sk.mode = 'ground'; sk.vy = 0; sk.vert = null;
    let air = 0;
    for (let k = 0; k < 180; k++) {
      sk.update(1 / 60, idle);
      if (sk.mode === 'air') air = Math.max(air, sk.airTime);
      if (sk.mode === 'air' && sk.airTime > 0.05 && sk.vy < 0 && world.heightAt(sk.pos.x, sk.pos.z) >= sk.pos.y - 0.05) break;
    }
    if (air < 0.6) fails.push(`ladle airtime ${air.toFixed(2)}s`);
    const cope = world.toWorld(ladle, 0.1, LADLE_D / 2);
    sk.pos.set(cope.x, 3.55 + (ladle.y0 ?? 0), cope.z); // landmarks now sit on their terrain tier
    sk.mode = 'air'; sk.speed = 12; sk.vy = 0; sk.heading = 0;
    const snapped = sk.tryGrind(idle, false);
    if (!snapped || sk.mode !== 'grind') fails.push('coping did not snap');
  }
  const spur = find(world, 'theSpur');
  if (spur) {
    const track = world.graph.edges.filter(e => e.piece === spur && e.kind === 'rail');
    const parent = track.map((_, i) => i), findP = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const nodeOf = new Map();
    track.forEach((e, i) => {
      for (const n of [e.a, e.b]) {
        if (nodeOf.has(n)) parent[findP(i)] = findP(nodeOf.get(n));
        else nodeOf.set(n, i);
      }
    });
    const roots = new Set(track.map((_, i) => findP(i)));
    if (roots.size !== 2) fails.push(`track components ${roots.size} expected 2`);
    const span = Math.max(0, ...track.map(e => Math.abs(world.graph.nodes[e.a].p.z - world.graph.nodes[e.b].p.z)));
    if (span < CELL * 0.8) fails.push('track segments too short to weld along the spur');
  }
  const crush = find(world, 'crusherRow');
  if (crush) {
    const g = crush.def.grind[0].pts;
    if (g[0][2] > 0.4 || Math.abs(g.at(-1)[2] - 2.5) > 0.05) fails.push('crane boom slope ends');
    if (g.at(-1)[2] <= g[0][2]) fails.push('crane boom must rise');
  }
  return fails;
}

function report(result) {
  window.__GW_F5 = result;
  let el = document.getElementById('gw-f5');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gw-f5';
    el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;font:700 13px monospace;color:#d6ff4a;background:#000c;padding:8px;max-width:520px';
    document.body.appendChild(el);
  }
  el.textContent = result.ok ? 'F5 OK' : `F5 FAIL ${result.fails.join(' | ')}`;
  console.warn('[F5]', result);
}

export function runF5(world, shot) {
  hideTitle();
  const game = window.game;
  const kind = shot && shot !== '1' ? shot : 'test';
  if (kind === 'test') {
    const fails = [...mathChecks(), ...occupancy(world), ...physics(world, game)];
    report({ ok: !fails.length, fails });
    return;
  }
  for (const z of world.zones) if (!z.unlocked) world.unlockZone(z.id);
  for (const e of world.zoneFalls) { e.root.removeFromParent(); }
  world.zoneFalls.length = 0;
  world.rebuildZoneVisuals();
  installPose(kind, world);
  report({ ok: true, fails: [] });
}
