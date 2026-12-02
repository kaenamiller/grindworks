// Hybrid Freeform Building helpers: OBB geometry, smart magnetic snapping, and auto-foundation plinths.
import * as THREE from 'three';
import { CELL, HALF_H, HALF_W, RAIL_Y } from '../config.js';
import { PIECES } from './pieces.js';
import { toon } from '../render/toon.js';

const TAU = Math.PI * 2;
export const SNAP_EDGE_DIST = 0.95;
export const SNAP_ALIGN_DIST = 0.5;
export const SNAP_ANGLE_TOL = 0.34; // ~19.5 deg
export const SNAP_RAIL_DIST = 1.15;
export const PLINTH_MIN_RANGE = 0.04;
export const PLINTH_MAX_STEP = 2.4;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** ~1° — yaw is treated as a 90° multiple for world-grid quantization. */
const CARDINAL_ANG = Math.PI / 180;

/** Quarter-turn index 0..3 if yaw is within 1° of a 90° multiple, else null. */
function cardinalQuarter(yaw) {
  const k = Math.round(yaw / (Math.PI / 2));
  if (Math.abs(wrapAngle(yaw - k * (Math.PI / 2))) > CARDINAL_ANG) return null;
  return ((k % 4) + 4) % 4;
}

/** Snap a centre so the footprint corner sits on a world grid line. */
function snapFootprintCenter(def, rawX, rawZ, yaw) {
  const k = cardinalQuarter(yaw);
  if (k == null) return { x: rawX, z: rawZ };
  const odd = k % 2 === 1;
  const W = odd ? def.fd : def.fw;
  const D = odd ? def.fw : def.fd;
  const i = Math.round((rawX + HALF_W) / CELL - W / 2);
  const j = Math.round((rawZ + HALF_H) / CELL - D / 2);
  return {
    x: -HALF_W + (i + W / 2) * CELL,
    z: -HALF_H + (j + D / 2) * CELL,
  };
}

/** Whole-cell offset of a child centre along a neighbour's local axis, relative to the neighbour's corner. */
function gridStepAlong(qHalf, childHalf, raw) {
  const origin = -qHalf + childHalf;
  return origin + Math.round((raw - origin) / CELL) * CELL;
}

/** Neighbour centreline (parity-adjusted) plus edge-matching rows — not every lattice step. */
function alignRowTargets(qHalf, childHalf, sameParity, bothCardinal) {
  const centre = (sameParity || !bothCardinal) ? 0 : gridStepAlong(qHalf, childHalf, 0);
  if (!bothCardinal) return [centre];
  return [centre, qHalf - childHalf, -(qHalf - childHalf), qHalf + childHalf, -(qHalf + childHalf)];
}

export function normalizeAngle(a) {
  a = a % TAU;
  return a < 0 ? a + TAU : a;
}

export function pieceYaw(p) {
  return p.yaw ?? (((p.rot ?? 0) * Math.PI) / 2);
}

export function makeOBB(type, cx, cz, yaw) {
  const def = PIECES[type];
  const hw = (def ? def.fw : 1) * CELL * 0.5;
  const hd = (def ? def.fd : 1) * CELL * 0.5;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    cx, cz, hw, hd, yaw,
    // Three.js rotation.y = yaw maps local +X -> (cos, -sin), local +Z -> (sin, cos)
    uxx: c, uxz: -s,
    uzx: s, uzz: c,
  };
}

export function obbAABB(obb, pad = 0) {
  const ex = Math.abs(obb.uxx) * obb.hw + Math.abs(obb.uzx) * obb.hd + pad;
  const ez = Math.abs(obb.uxz) * obb.hw + Math.abs(obb.uzz) * obb.hd + pad;
  return { minX: obb.cx - ex, maxX: obb.cx + ex, minZ: obb.cz - ez, maxZ: obb.cz + ez };
}

export function polylineAABB(pts, pad = 0.45) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minZ) minZ = pt.z;
    if (pt.z > maxZ) maxZ = pt.z;
  }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

/** 2D SAT OBB overlap test with small inward inset so flush-snapped pieces never collide. */
export function obbsOverlap(a, b, inset = 0.08) {
  const ahw = Math.max(0.05, a.hw - inset);
  const ahd = Math.max(0.05, a.hd - inset);
  const bhw = Math.max(0.05, b.hw - inset);
  const bhd = Math.max(0.05, b.hd - inset);
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const axes = [
    [a.uxx, a.uxz],
    [a.uzx, a.uzz],
    [b.uxx, b.uxz],
    [b.uzx, b.uzz],
  ];
  for (let i = 0; i < 4; i++) {
    const nx = axes[i][0], nz = axes[i][1];
    const dist = Math.abs(dx * nx + dz * nz);
    const ra = ahw * Math.abs(a.uxx * nx + a.uxz * nz) + ahd * Math.abs(a.uzx * nx + a.uzz * nz);
    const rb = bhw * Math.abs(b.uxx * nx + b.uxz * nz) + bhd * Math.abs(b.uzx * nx + b.uzz * nz);
    if (dist >= ra + rb) return false;
  }
  return true;
}

/** Distance from 2D point (x, z) to polyline [{x, z}, ...]. */
export function distToPolyline2D(x, z, pts) {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const L2 = abx * abx + abz * abz;
    let t = L2 > 1e-8 ? ((x - a.x) * abx + (z - a.z) * abz) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
    if (d < best) best = d;
  }
  return best;
}

/** Sample 9 footprint points (4 corners, 4 edge mids, center) in world space for an OBB. */
export function obbSamplePoints(obb, shrink = 0.06) {
  const hw = Math.max(0.05, obb.hw - shrink);
  const hd = Math.max(0.05, obb.hd - shrink);
  const out = [];
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 0, 1]) {
      const lx = sx * hw, lz = sz * hd;
      out.push({
        x: obb.cx + lx * obb.uxx + lz * obb.uzx,
        z: obb.cz + lx * obb.uxz + lz * obb.uzz,
      });
    }
  }
  return out;
}

function localToWorldOf(q, lx, lz) {
  const yaw = pieceYaw(q);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: q.cx + lx * c + lz * s, z: q.cz - lx * s + lz * c };
}

function worldToLocalOf(q, x, z) {
  const yaw = pieceYaw(q);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const dx = x - q.cx, dz = z - q.cz;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

/**
 * Smart magnetic snapping for placing non-rail pieces in Hybrid Freeform mode.
 * Snaps flush to nearby placed pieces' edges, corners, and centerlines. When the
 * yaw is a 90° multiple, positions stay on the 2 m world grid (no magnet →
 * footprint-corner quantize; flush along-edge → whole-cell steps).
 */
export function findSmartSnap(world, type, rawX, rawZ, rawYaw) {
  const def = PIECES[type];
  if (!def) return { x: rawX, z: rawZ, yaw: rawYaw, snapped: false, guides: [] };
  const chw = def.fw * CELL * 0.5;
  const chd = def.fd * CELL * 0.5;
  const searchR = Math.max(chw, chd) + 8;
  const rawCardinal = cardinalQuarter(rawYaw) != null;

  const candidates = [];
  for (const q of world.pieces.values()) {
    if (q.type === 'rail') continue;
    const qhw = q.def.fw * CELL * 0.5;
    const qhd = q.def.fd * CELL * 0.5;
    const maxR = searchR + Math.max(qhw, qhd);
    if (Math.abs(q.cx - rawX) > maxR || Math.abs(q.cz - rawZ) > maxR) continue;

    const qYaw = pieceYaw(q);
    const dYaw = wrapAngle(rawYaw - qYaw);
    const k = Math.round(dYaw / (Math.PI / 2));
    const angErr = Math.abs(wrapAngle(dYaw - k * (Math.PI / 2)));
    if (angErr > SNAP_ANGLE_TOL) continue;

    const syaw = normalizeAngle(qYaw + k * (Math.PI / 2));
    const odd = Math.abs(k) % 2 === 1;
    const lhx = odd ? chd : chw;
    const lhz = odd ? chw : chd;
    const cNx = odd ? def.fd : def.fw;
    const cNz = odd ? def.fw : def.fd;
    const { lx, lz } = worldToLocalOf(q, rawX, rawZ);
    const bothCardinal = cardinalQuarter(qYaw) != null && cardinalQuarter(syaw) != null;
    const sameParityX = (q.def.fw % 2) === (cNx % 2);
    const sameParityZ = (q.def.fd % 2) === (cNz % 2);

    // 1. Flush X edges: left/right of neighbor q
    for (const side of [-1, 1]) {
      const targetX = side * (qhw + lhx);
      const ex = Math.abs(lx - targetX);
      if (ex <= SNAP_EDGE_DIST && Math.abs(lz) <= qhd + lhz + SNAP_EDGE_DIST) {
        let targetZ = bothCardinal ? gridStepAlong(qhd, lhz, lz) : lz;
        let ez = Math.abs(lz - targetZ);
        let zAligned = false;
        const zTargets = [qhd - lhz, -(qhd - lhz), qhd + lhz, -(qhd + lhz)];
        if (sameParityZ || !bothCardinal) zTargets.unshift(0);
        else zTargets.unshift(gridStepAlong(qhd, lhz, 0));
        let bestZErr = SNAP_ALIGN_DIST;
        for (const zt of zTargets) {
          const err = Math.abs(lz - zt);
          if (err < bestZErr) { bestZErr = err; targetZ = zt; ez = err; zAligned = true; }
        }
        const pos = localToWorldOf(q, targetX, targetZ);
        const seamX = side * qhw;
        const spanZ = Math.max(qhd, lhz) + 1.2;
        const ga = localToWorldOf(q, seamX, targetZ - spanZ);
        const gb = localToWorldOf(q, seamX, targetZ + spanZ);
        const y = (q.y0 ?? 0) + 0.08;
        const guides = [{ a: [ga.x, y, ga.z], b: [gb.x, y, gb.z], kind: 'edge' }];
        if (zAligned) {
          const ax = localToWorldOf(q, -qhw - 1, targetZ);
          const bx = localToWorldOf(q, targetX + lhx + 1, targetZ);
          guides.push({ a: [ax.x, y, ax.z], b: [bx.x, y, bx.z], kind: 'align' });
        }
        candidates.push({
          x: pos.x, z: pos.z, yaw: syaw,
          score: ex + ez * 0.45 + angErr * 0.4 - (zAligned ? 0.18 : 0),
          guides, label: 'EDGE SNAP',
        });
      }
    }

    // 2. Flush Z edges: front/back of neighbor q
    for (const side of [-1, 1]) {
      const targetZ = side * (qhd + lhz);
      const ez = Math.abs(lz - targetZ);
      if (ez <= SNAP_EDGE_DIST && Math.abs(lx) <= qhw + lhx + SNAP_EDGE_DIST) {
        let targetX = bothCardinal ? gridStepAlong(qhw, lhx, lx) : lx;
        let ex = Math.abs(lx - targetX);
        let xAligned = false;
        const xTargets = [qhw - lhx, -(qhw - lhx), qhw + lhx, -(qhw + lhx)];
        if (sameParityX || !bothCardinal) xTargets.unshift(0);
        else xTargets.unshift(gridStepAlong(qhw, lhx, 0));
        let bestXErr = SNAP_ALIGN_DIST;
        for (const xt of xTargets) {
          const err = Math.abs(lx - xt);
          if (err < bestXErr) { bestXErr = err; targetX = xt; ex = err; xAligned = true; }
        }
        const pos = localToWorldOf(q, targetX, targetZ);
        const seamZ = side * qhd;
        const spanX = Math.max(qhw, lhx) + 1.2;
        const ga = localToWorldOf(q, targetX - spanX, seamZ);
        const gb = localToWorldOf(q, targetX + spanX, seamZ);
        const y = (q.y0 ?? 0) + 0.08;
        const guides = [{ a: [ga.x, y, ga.z], b: [gb.x, y, gb.z], kind: 'edge' }];
        if (xAligned) {
          const az = localToWorldOf(q, targetX, -qhd - 1);
          const bz = localToWorldOf(q, targetX, targetZ + lhz + 1);
          guides.push({ a: [az.x, y, az.z], b: [bz.x, y, bz.z], kind: 'align' });
        }
        candidates.push({
          x: pos.x, z: pos.z, yaw: syaw,
          score: ez + ex * 0.45 + angErr * 0.4 - (xAligned ? 0.18 : 0),
          guides, label: 'EDGE SNAP',
        });
      }
    }

    // 3. Row alignment (centerline / edge rows when spaced away from neighbor)
    const dist = Math.hypot(lx, lz);
    if (dist > Math.max(qhw + lhx, qhd + lhz) && dist <= 10) {
      const xRows = alignRowTargets(qhw, lhx, sameParityX, bothCardinal);
      const zRows = alignRowTargets(qhd, lhz, sameParityZ, bothCardinal);
      let ax = null, xErr = SNAP_ALIGN_DIST;
      for (const xt of xRows) {
        const err = Math.abs(lx - xt);
        if (err < xErr) { xErr = err; ax = xt; }
      }
      let az = null, zErr = SNAP_ALIGN_DIST;
      for (const zt of zRows) {
        const err = Math.abs(lz - zt);
        if (err < zErr) { zErr = err; az = zt; }
      }
      if (ax != null) {
        const alongZ = bothCardinal ? gridStepAlong(qhd, lhz, lz) : lz;
        const pos = localToWorldOf(q, ax, alongZ);
        const y = (q.y0 ?? 0) + 0.08;
        const ga = localToWorldOf(q, ax, Math.min(-qhd, alongZ - lhz));
        const gb = localToWorldOf(q, ax, Math.max(qhd, alongZ + lhz));
        candidates.push({
          x: pos.x, z: pos.z, yaw: syaw,
          score: xErr + 0.55 + angErr * 0.4,
          guides: [{ a: [ga.x, y, ga.z], b: [gb.x, y, gb.z], kind: 'align' }],
          label: 'ALIGN',
        });
      }
      if (az != null) {
        const alongX = bothCardinal ? gridStepAlong(qhw, lhx, lx) : lx;
        const pos = localToWorldOf(q, alongX, az);
        const y = (q.y0 ?? 0) + 0.08;
        const ga = localToWorldOf(q, Math.min(-qhw, alongX - lhx), az);
        const gb = localToWorldOf(q, Math.max(qhw, alongX + lhx), az);
        candidates.push({
          x: pos.x, z: pos.z, yaw: syaw,
          score: zErr + 0.55 + angErr * 0.4,
          guides: [{ a: [ga.x, y, ga.z], b: [gb.x, y, gb.z], kind: 'align' }],
          label: 'ALIGN',
        });
      }
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  for (const cand of candidates) {
    if (world.evaluatePlacement(type, cand.x, cand.z, cand.yaw).ok) {
      return { x: cand.x, z: cand.z, yaw: cand.yaw, snapped: true, guides: cand.guides, label: cand.label };
    }
  }
  if (rawCardinal) {
    const kYaw = Math.round(rawYaw / (Math.PI / 2)) * (Math.PI / 2);
    const free = snapFootprintCenter(def, rawX, rawZ, kYaw);
    if (world.evaluatePlacement(type, free.x, free.z, kYaw).ok) {
      return { x: free.x, z: free.z, yaw: kYaw, snapped: false, guides: [] };
    }
    if (world.evaluatePlacement(type, rawX, rawZ, rawYaw).ok) {
      return { x: rawX, z: rawZ, yaw: rawYaw, snapped: false, guides: [] };
    }
    return { x: free.x, z: free.z, yaw: kYaw, snapped: false, guides: [] };
  }
  return { x: rawX, z: rawZ, yaw: rawYaw, snapped: false, guides: [] };
}

/** Snap a rail anchor point to the nearest open grind endpoint (rail ends, machine pipes, ramp coping). */
export function findRailSnap(world, x, z, radius = SNAP_RAIL_DIST) {
  world.ensureGraph();
  const { nodes } = world.graph;
  let best = null;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const d = Math.hypot(n.p.x - x, n.p.z - z);
    if (d > radius) continue;
    // Prefer open endpoints (degree < 2) over interior junctions
    const score = d - (n.isEnd ? 0.35 : 0);
    if (!best || score < best.score) {
      best = { x: n.p.x, y: n.p.y, z: n.p.z, dist: d, score, isEnd: n.isEnd, snapped: true };
    }
  }
  if (best) return best;
  return { x, y: world.baseHeightAt(x, z) + RAIL_Y, z, dist: 0, isEnd: false, snapped: false };
}

/** Build a terrain-following rail polyline between two 3D endpoints. */
export function sampleFreeRailPoints(world, start, end, step = 2.0) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const horiz = Math.hypot(dx, dz);
  if (horiz < 0.4) {
    // Single-click short rail stub aligned along end.yaw
    const yaw = end.yaw ?? 0;
    const hx = Math.sin(yaw) * (CELL * 0.5);
    const hz = Math.cos(yaw) * (CELL * 0.5);
    const ax = start.x - hx, az = start.z - hz;
    const bx = start.x + hx, bz = start.z + hz;
    return [
      { x: ax, y: world.baseHeightAt(ax, az) + RAIL_Y, z: az },
      { x: bx, y: world.baseHeightAt(bx, bz) + RAIL_Y, z: bz },
    ];
  }
  const segs = Math.max(1, Math.ceil(horiz / step));
  const pts = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const x = start.x + dx * t;
    const z = start.z + dz * t;
    const interpY = start.y + (end.y - start.y) * t;
    const groundY = world.baseHeightAt(x, z) + RAIL_Y;
    // Keep exact endpoint Y at ends so 3D welding hits existing elevated rails; hug terrain in the middle.
    const y = (k === 0 || k === segs) ? interpY : Math.max(groundY, interpY);
    pts.push({ x, y, z });
  }
  return pts;
}

// ---------- Auto-Foundation Plinth Visuals ----------
let _plinthMats = null;
function plinthMaterials() {
  if (_plinthMats) return _plinthMats;
  _plinthMats = {
    body: toon(0xd7d2c6, { roughness: 0.9, grime: 0.04, wear: 0 }),
    collar: toon(0x282d52, { roughness: 0.5, grime: 0.02, wear: 0 }),
    pier: toon(0x4a5a8a, { roughness: 0.45, grime: 0.02, wear: 0 }),
    accent: toon(0x18d8ff, { roughness: 0.3, grime: 0, wear: 0 }),
  };
  return _plinthMats;
}

/**
 * Build a cel-shaded architectural concrete & steel auto-foundation plinth underneath a piece
 * placed on sloped or curved terrain. Local origin sits at the piece's base (y = 0) and extends
 * downward by `depth` to ground below `minH`.
 */
export function buildPlinthMesh(def, y0, minH) {
  const depth = Math.max(0.24, (y0 - minH) + 0.45);
  const w = def.fw * CELL + 0.14;
  const d = def.fd * CELL + 0.14;
  const mats = plinthMaterials();
  const grp = new THREE.Group();
  grp.name = 'AutoFoundationPlinth';

  // Main concrete plinth volume
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, depth, d), mats.body);
  body.position.y = -depth * 0.5 - 0.01;
  body.castShadow = body.receiveShadow = true;
  grp.add(body);

  // Top steel deck collar right under the piece base
  const collarH = Math.min(0.18, depth * 0.45);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, collarH, d + 0.1), mats.collar);
  collar.position.y = -collarH * 0.5;
  collar.castShadow = collar.receiveShadow = true;
  grp.add(collar);

  // Subtle cyan trim stripe along the collar
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.045, d + 0.12), mats.accent);
  trim.position.y = -collarH - 0.015;
  grp.add(trim);

  // 4 corner buttress piers
  const pierW = 0.28;
  const pierGeo = new THREE.BoxGeometry(pierW, depth, pierW);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pier = new THREE.Mesh(pierGeo, mats.pier);
      pier.position.set(sx * (w * 0.5 - 0.04), -depth * 0.5 - 0.01, sz * (d * 0.5 - 0.04));
      pier.castShadow = pier.receiveShadow = true;
      grp.add(pier);
    }
  }
  return grp;
}
