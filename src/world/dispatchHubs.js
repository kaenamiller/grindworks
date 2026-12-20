// Headless checks for the 2 Dispatch Hubs (Harbor Pier + NW Drydock Freight Station): the two fixed Dispatch Terminals (MAP.statics 'ledge') and their
// HUB_QUARTERS backstops (DISPATCH_BACKSTOPS: the map-wide `backstop: false` vert quarters are skipped). Run from `?f5=test` (f5.js); results land in window.__GW_F5.dispatch.
import { CELL, HALF_W, HALF_H } from '../config.js';
import { MAP, DISPATCH_HUBS, SCRAP_SITES } from './map.js';
import { PIECES } from './pieces.js';
import { DISPATCH_BACKSTOPS, HUB_CHEEK_W, hubQuarterLocal, hubQuarterWorld, WQ_RUN } from './terrain.js';

// Footprint comes from the piece def (fw × fd cells) so a resized terminal keeps every check honest.
const SH_W = PIECES.ledge.fw * CELL, SH_D = PIECES.ledge.fd * CELL;
const blocks = (t, x, z) => t.solidTopAt(x, z) > t.heightAt(x, z) + 0.05;

/** The live static terminal piece for hub `h`. */
export function hubPiece(world, h) {
  for (const p of world.machinePieces) if (p.static && p.type === 'ledge' && p.i === h.i && p.j === h.j) return p;
  return null;
}

/** The backstop quarter that sits past a terminal's exit (the -v end), by proximity. */
export function hubQuarterFor(world, p) {
  const exit = world.toWorld(p, SH_W / 2, 0);
  let best = null, bd = Infinity;
  for (const q of DISPATCH_BACKSTOPS) {
    const toe = hubQuarterWorld(q, 0, (q.a0 + q.a1) / 2);
    const d = Math.hypot(toe.x - exit.x, toe.z - exit.z);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

const cellsOf = (i, j, rot, fw, fd) => {
  const W = rot % 2 ? fd : fw, D = rot % 2 ? fw : fd, out = [];
  for (let a = 0; a < W; a++) for (let b = 0; b < D; b++) out.push(`${i + a},${j + b}`);
  return out;
};

export function hubPlacementChecks(world) {
  const fails = [], info = [];
  if (DISPATCH_HUBS.length !== 2) fails.push(`expected 2 dispatch hubs, got ${DISPATCH_HUBS.length}`);
  const t = world.terrain;
  for (const h of DISPATCH_HUBS) {
    const p = hubPiece(world, h);
    const tag = `hub ${h.zone}@${h.i},${h.j}`;
    if (!p) { fails.push(`${tag} not placed (overlap?)`); continue; }
    if (!p.static) fails.push(`${tag} not static`);
    if (p.machine?.kind !== 'ship') fails.push(`${tag} machine ${p.machine?.kind}`);
    if (world.remove(p.id)) fails.push(`${tag} was deletable`);
    if (!world.machinePieces.includes(p)) fails.push(`${tag} missing from machinePieces`);
    // flat, dry, solid-free footprint (0.5 m samples, 0.1 m in from the edges)
    let lo = Infinity, hi = -Infinity;
    for (let u = 0.1; u <= SH_W - 0.1; u += 0.5) for (let v = 0.1; v <= SH_D - 0.1; v += 0.5) {
      const w = world.toWorld(p, u, v), y = t.heightAt(w.x, w.z);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
      if (t.isWaterAt(w.x, w.z)) { fails.push(`${tag} footprint over water at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); u = v = 1e9; }
      if (blocks(t, w.x, w.z)) { fails.push(`${tag} scenery solid at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); u = v = 1e9; }
    }
    if (hi - lo > 0.02) fails.push(`${tag} footprint not flat (${lo.toFixed(2)}..${hi.toFixed(2)})`);
    if (Math.abs((p.y0 ?? 0) - hi) > 0.02) fails.push(`${tag} y0 ${p.y0} vs deck ${hi}`);
    // no scrap site / ore / resource / gate inside or right next to it
    const mine = new Set(cellsOf(h.i, h.j, h.rot, PIECES.ledge.fw, PIECES.ledge.fd));
    for (const s of SCRAP_SITES) {
      for (const c of cellsOf(s.i, s.j, s.rot ?? 0, PIECES[s.type].fw, PIECES[s.type].fd)) if (mine.has(c)) fails.push(`${tag} overlaps scrap site ${s.key}`);
    }
    for (const c of mine) { const [i, j] = c.split(',').map(Number); if (world.oreAt(world.idx(i, j))) fails.push(`${tag} sits on ore`); }
    for (const r of MAP.resources) {
      const x = r.x ?? (r.x0 + r.x1) / 2, z = r.z ?? (r.z0 + r.z1) / 2;
      if (Math.hypot(x - p.cx, z - p.cz) < 16) fails.push(`${tag} within 16 m of resource ${r.id}`);
    }
    for (const g of MAP.gates) if (Math.hypot(g.x - p.cx, g.z - p.cz) < 16) fails.push(`${tag} within 16 m of gate ${g.name}`);
    // backstop quarter: lined up with the rail, past the exit, and clear of pieces / solids / water / ore
    const q = hubQuarterFor(world, p);
    const a = world.toWorld(p, SH_W / 2, SH_D), b = world.toWorld(p, SH_W / 2, 0);
    const la = hubQuarterLocal(q, a.x, a.z), lb = hubQuarterLocal(q, b.x, b.z);
    if (!(lb.v < 0 && lb.v > -8 && la.v < lb.v)) fails.push(`${tag} quarter ${q.id} not past the exit (v ${lb.v.toFixed(1)})`);
    if (Math.abs(la.a - lb.a) > 0.01) fails.push(`${tag} rail not square to quarter ${q.id}`);
    if (lb.a < q.a0 + 3.5 || lb.a > q.a1 - 3.5) fails.push(`${tag} rail line off the full-height lip of ${q.id}`);
    // (inside the quarter's own cheek walls + the 0.5 m guardrail collision band that meets them; the deck-back
    // parapet stands past the last sample)
    const pad = q.cheeks ? HUB_CHEEK_W + 0.6 : 0.5;
    for (let v = lb.v; v < WQ_RUN + Math.min(q.deck, 0.8); v += 0.5) for (let aa = q.a0 + pad; aa <= q.a1 - pad; aa += 0.5) {
      const w = hubQuarterWorld(q, v, aa);
      const pc = world.pieceAt(w.x, w.z);
      if (pc && pc !== p) { fails.push(`${q.id} blocked by ${pc.type} at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); v = 1e9; break; }
      if (blocks(t, w.x, w.z)) { fails.push(`${q.id} scenery solid at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); v = 1e9; break; }
      if (t.isWaterAt(w.x, w.z)) { fails.push(`${q.id} over water at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); v = 1e9; break; }
    }
    // approach lane: 14 m of clear, flat-ish floor in front of the DISPATCH portal along the rail line
    for (let v = SH_D + 0.5; v <= SH_D + 14; v += 0.5) for (const du of [-1, 0, 1]) {
      const w = world.toWorld(p, SH_W / 2 + du, v);
      const pc = world.pieceAt(w.x, w.z);
      if (pc && pc !== p) { fails.push(`${tag} approach blocked by ${pc.type}`); v = 1e9; break; }
      if (blocks(t, w.x, w.z) || t.isWaterAt(w.x, w.z)) { fails.push(`${tag} approach blocked at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); v = 1e9; break; }
      if (Math.abs(t.heightAt(w.x, w.z) - hi) > 0.05) { fails.push(`${tag} approach not flat at ${w.x.toFixed(1)},${w.z.toFixed(1)}`); v = 1e9; break; }
    }
    const rail0 = world.toWorld(p, SH_W / 2, SH_D), rail1 = world.toWorld(p, SH_W / 2, 0);
    info.push({ hub: h.zone, i: h.i, j: h.j, rot: h.rot, center: [p.cx, p.y0, p.cz], railFrom: [rail0.x, rail0.z], railTo: [rail1.x, rail1.z], quarter: q.id });
  }
  return { fails, info };
}

/**
 * Ride a hub for real: roll in along the rail line with an ingot, hold grind to lock the dispatch rail, then let go and
 * carry on up the backstop quarter. Passes when the ingot ships, the vert launch turns the rider, they land rolling
 * back the way they came, and nothing splashes.
 */
export function rideHub(world, game, h, { speed = 11, push = true } = {}) {
  const sk = game.skater, actor = game.actor, stats = game.stats, p = hubPiece(world, h);
  if (!p) return { ok: false, why: 'no piece' };
  const start = world.toWorld(p, SH_W / 2, SH_D + 12), exit = world.toWorld(p, SH_W / 2, 0);
  const dx = exit.x - start.x, dz = exit.z - start.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
  const heading = Math.atan2(ux, uz);
  let phase = 'approach', splashes = 0, near = false, tapped = false;
  const origSplash = sk.splash;
  sk.splash = function () { splashes++; return origSplash.call(this); };
  const input = {
    stick: () => ({ x: 0, y: push ? 1 : 0 }), dirName: () => 'n',
    // a player taps grind as they reach the DISPATCH portal and holds it through the rail
    held: (a) => a === 'grind' && phase !== 'free' && near, pressed: (a) => a === 'grind' && phase === 'approach' && near && !tapped && (tapped = true),
    manualTap: () => null, manualDir: () => null, manualBuffered: () => null, consumeManualTap: () => {},
  };
  // a clean skater (earlier f5 checks leave lip stalls / walls / grinds on it)
  sk.retryAt(start.x, start.z, heading);
  sk.lip = sk.wall = sk.grind = sk.vert = null; sk.noGrindT = 0; sk.walking = false; sk.fakie = false; sk.yawOffset = 0;
  sk.speed = speed;
  actor.bag.length = 0; actor.bag.push('ingot'); actor.inside?.clear?.();
  const cred0 = stats.cred, shipped0 = stats.shipped.ingot || 0;
  let grinded = false, shippedAt = null, vertAt = null, maxAlong = -Infinity, maxY = -Infinity, back = false;
  const dt = 1 / 60;
  for (let k = 0; k < 60 * 14; k++) {
    near = Math.hypot(sk.pos.x - start.x, sk.pos.z - start.z) > 9;
    sk.update(dt, input, 0);
    const s = sk.snapshot();
    actor.interact(world, s.x, s.y, s.z, sk.trickState(), stats, null);
    if (sk.mode === 'grind') { grinded = true; phase = 'grind'; }
    else if (grinded && phase === 'grind') phase = 'free';
    if (shippedAt == null && actor.bag.length === 0) shippedAt = [+s.x.toFixed(1), +s.z.toFixed(1)];
    if (sk.vert && vertAt == null) vertAt = [+s.x.toFixed(1), +s.y.toFixed(2), +s.z.toFixed(1)];
    const along = (s.x - start.x) * ux + (s.z - start.z) * uz;
    maxAlong = Math.max(maxAlong, along); maxY = Math.max(maxY, s.y);
    if (vertAt && sk.mode === 'ground') {
      const d = sk.dir();
      if (d.x * ux + d.z * uz < -0.9 && along < maxAlong - 8) { back = true; break; }
    }
  }
  sk.splash = origSplash;
  const q = hubQuarterFor(world, p), tip = hubQuarterLocal(q, start.x + ux * maxAlong, start.z + uz * maxAlong);
  const res = {
    hub: h.zone, grinded, shipped: shippedAt != null, shippedAt, cred: stats.cred - cred0, ingots: (stats.shipped.ingot || 0) - shipped0,
    vertAt, furthestV: +tip.v.toFixed(2), maxY: +maxY.toFixed(2), back, splashes, end: [+sk.pos.x.toFixed(1), +sk.pos.z.toFixed(1)], mode: sk.mode,
  };
  res.ok = grinded && res.shipped && res.cred > 0 && res.ingots >= 1 && !!vertAt && back && splashes === 0 && tip.v < WQ_RUN + Math.min(q.deck, 1.5);
  return res;
}

export function dispatchChecks(world, game) {
  const { fails, info } = hubPlacementChecks(world);
  const rides = [];
  if (game?.skater && game?.actor) {
    for (const h of DISPATCH_HUBS) {
      const r = rideHub(world, game, h);
      rides.push(r);
      if (!r.ok) fails.push(`ride ${h.zone}: ${JSON.stringify(r)}`);
    }
    game.actor.bag.length = 0;
    game.skater.respawn?.();
  }
  return { fails, info, rides };
}
