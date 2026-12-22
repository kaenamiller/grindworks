// Headless checks and cameras for F5 landmarks.
import * as THREE from 'three';
import { CELL, GRID_W, HALF_W, HALF_H } from '../config.js';
import { MAP } from './map.js';
import { PIECES } from './pieces.js';
import { gridAlignIssues } from './gridAlign.js';
import { dispatchChecks, hubPiece } from './dispatchHubs.js';
import { DISPATCH_HUBS } from './map.js';
import { ladleH, pondH, crushH, spurH, skylineSpineH, SKYLINE } from './pieces/landmarks.js';

const MARKS = ['starterSpot', 'ladle', 'coolingPond', 'crusherRow', 'theSpur', 'skylineSpine'];
const LADLE_D = 10 * CELL;
const HUB_SHOTS = { dispatchPier: { k: 0 }, dispatchScrap: { k: 1 } };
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
      const hub = HUB_SHOTS[type];
      if (hub) {
        // Dispatch hubs: from behind the rider's approach, over the terminal toward the backstop quarter
        const p = hubPiece(world, DISPATCH_HUBS[hub.k]);
        if (p) {
          const y0 = p.y0 ?? 0, a = world.toWorld(p, 5, 12 + (high ? 2 : 16)), b = world.toWorld(p, 5, -4);
          const side = world.toWorld(p, high ? 5 : 13, 12 + (high ? 2 : 16));
          this.position.set(side.x, y0 + (high ? 26 : 7), side.z);
          this.lookAt((a.x + b.x) / 2 * 0.3 + b.x * 0.7, y0 + 1.5, (a.z + b.z) / 2 * 0.3 + b.z * 0.7);
        }
        return orig.call(this, force);
      }
      const p = find(world, MARKS.includes(type) ? type : 'ladle');
      if (p) {
        if (type === 'ladle') {
          const y = p.y0 ?? 0;
          this.position.set(p.cx + 24, y + (high ? 24 : 11), p.cz + 11);
          this.lookAt(p.cx, y + 5.5, p.cz);
        } else if (high) lookAt(this, p.cx, 1.2, p.cz, 6, 28);
        else if (type === 'theSpur') lookAt(this, p.cx, 1.2, p.cz, 16, 7);
        else if (type === 'crusherRow') lookAt(this, p.cx, 1.1, p.cz, 14, 6);
        else if (type === 'coolingPond') lookAt(this, p.cx, 1.3, p.cz, 14, 6.5);
        else if (type === 'skylineSpine') {
          // side-on to the transfer line (along the crest) so both faces + the arch read in profile
          const along = p.rot % 2 ? [0, 1] : [1, 0], y0 = p.y0 ?? 0;
          this.position.set(p.cx + along[0] * 15 + along[1] * 5, y0 + 4.8, p.cz + along[1] * 15 + along[0] * 5);
          this.lookAt(p.cx, y0 + 2.4, p.cz);
        }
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
    // copper is a wall-conduit resource node now (MAP.resources): its runway cell must stay clear of the pond
    for (const r of MAP.resources) if (r.type === 'copper') {
      const i = Math.floor((r.x + (r.nx || 0) * 2 + HALF_W) / CELL), j = Math.floor((r.z + (r.nz || 0) * 2 + HALF_H) / CELL);
      if (world.occ.get(i + j * GRID_W) === pond.id) fails.push(`pond covers copper ${r.id}`);
    }
  }
  return fails;
}

function mathChecks() {
  const fails = [];
  if (Math.abs(ladleH(0, 10) - 3.1) > 0.05 || ladleH(8, 10) > 0.05) fails.push('ladle U profile');
  const lip = ladleH(14.4, 10), back = ladleH(14.15, 10);
  if ((lip - back) / 0.25 < 2.5) fails.push(`ladle lip slope ${(lip - back) / 0.25}`);
  if (pondH(10, 8) > 0.2) fails.push('pond floor should be flat');
  if (crushH(1.5, 8) < 1) fails.push('car stack height');
  if (Math.abs(spurH(8.4, 11.2) - 3.2) > 0.05) fails.push('boxcar roof height');
  if (Math.abs(skylineSpineH(SKYLINE.width / 2, SKYLINE.crestV) - SKYLINE.crestH) > 0.02) fails.push('skyline crest height');
  const crestSlope = (skylineSpineH(5, SKYLINE.crestV) - skylineSpineH(5, SKYLINE.crestV - 0.25)) / 0.25;
  if (crestSlope >= 1.6 || crestSlope < 1.0) fails.push(`skyline crest slope ${crestSlope.toFixed(2)} must stay a transfer (< 1.6)`);
  if (skylineSpineH(5, 0.2) > 0.01 || skylineSpineH(5, SKYLINE.depth - 0.2) > 0.01) fails.push('skyline toes must meet the deck');
  for (const it of gridAlignIssues(PIECES)) if (!it.static) fails.push(`grid align: ${it.type} ${it.msg}`);
  return fails;
}

const POND_MID = 10; // 10*CELL/2 wait POND_W/2 = 10

function physics(world, game) {
  const fails = [];
  for (const z of world.zones) if (!z.unlocked) world.unlockZone(z.id);
  world.rebuildGraph();
  const ladle = find(world, 'ladle');
  if (ladle && game?.skater) {
    const w = world.toWorld(ladle, 8, LADLE_D / 2);
    const sk = game.skater;
    sk.pos.set(w.x, world.heightAt(w.x, w.z), w.z);
    sk.heading = sk.bodyYaw = Math.PI / 2 + ladle.rot * Math.PI / 2;
    sk.speed = 16; sk.mode = 'ground'; sk.vy = 0; sk.vert = null;
    let air = 0;
    for (let k = 0; k < 180; k++) {
      sk.update(1 / 60, idle);
      if (sk.mode === 'air') air = Math.max(air, sk.airTime);
      if (sk.mode === 'air' && sk.airTime > 0.05 && sk.vy < 0 && world.heightAt(sk.pos.x, sk.pos.z) >= sk.pos.y - 0.05) break;
    }
    if (air < 0.6) fails.push(`ladle airtime ${air.toFixed(2)}s`);
    sk.vert = null;
    const cope = world.toWorld(ladle, 1.6, LADLE_D / 2);
    sk.pos.set(cope.x, ladleH(1.6, 10) + .05 + (ladle.y0 ?? 0), cope.z); // landmarks now sit on their terrain tier
    sk.mode = 'air'; sk.speed = 12; sk.vy = 0; sk.heading = ladle.rot * Math.PI / 2;
    const snapped = sk.tryGrind(idle, false);
    if (!snapped || sk.mode !== 'grind') fails.push('coping did not snap');
  }
  const sky = find(world, 'skylineSpine');
  if (sky && game?.skater) {
    const sk = game.skater, c = world.toWorld(sky, SKYLINE.width / 2, SKYLINE.crestV);
    sk.pos.set(c.x, SKYLINE.crestH + 0.05 + (sky.y0 ?? 0), c.z);
    sk.mode = 'air'; sk.speed = 10; sk.vy = 0; sk.heading = sky.rot % 2 ? 0 : Math.PI / 2; sk.noGrindT = 0;
    if (!sk.tryGrind(idle, false) || sk.mode !== 'grind') fails.push('skyline coping did not snap');
    sk.mode = 'ground';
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
    const dispatch = dispatchChecks(world, game);
    fails.push(...dispatch.fails);
    report({ ok: !fails.length, fails, dispatch });
    return;
  }
  for (const z of world.zones) if (!z.unlocked) world.unlockZone(z.id);
  for (const e of world.zoneFalls) { e.root.removeFromParent(); }
  world.zoneFalls.length = 0;
  world.rebuildZoneVisuals();
  installPose(kind, world);
  report({ ok: true, fails: [] });
}
