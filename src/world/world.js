// The yard: grid occupancy, pieces, terrain height queries, rail graph, machines.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H, RAIL_Y, FLAVORS, ITEMS } from '../config.js';
import { PIECES, buildPieceMesh } from './pieces.js';
import { mergeStaticMeshes } from './batching.js';
import { railMaterial, railPostMaterial, railSegmentGeometry } from './pieces/skate.js';
import { buildOreVisuals as buildOreVisualsFor, buildResourceVisuals, pointInPit, pitDistance } from './pieces/ore.js';
import { MAP, scrapSiteKey } from './map.js';
import { buildZones, zoneMaterials, activeGates, gateOpenEffect } from './zones.js';
import { grindOverlay, scrapCollapse } from './effects.js';
import { getTerrain, OVERHANG_REACH, OVERHANG_BODY, RING_PYLONS, SCENERY } from './terrain.js';
import { LabelSprite, roundRect } from '../render/labels.js';
import { createMachineState, normalizeMachine, machineUpdate, machineLabelInfo } from '../game/machines.js';
import { updateHallReadout } from './pieces/factory-kit.js';
import { material, concrete, chainLink, stencil, plywood, hazardStripes } from '../render/textures.js';
import { FRAME_SIZE, F, FLAG } from '../game/frame.js';
import {
  makeOBB, obbAABB, polylineAABB, obbsOverlap, distToPolyline2D, obbSamplePoints,
  pieceYaw, findSmartSnap, findRailSnap, buildPlinthMesh, PLINTH_MIN_RANGE, PLINTH_MAX_STEP,
} from './snap.js';

const WALL_H = 99;
const GRIND_JOIN = 0.35, GRIND_BUCKET = CELL * 2;
const PIECE_BUCKET = 4;
const SCRAP_RETRY = 10; // seconds between attempts to place a still-stocked scrap site that a build is blocking
const WALL_SUPPORT_H = .8;
const WALL_SUPPORT_PROBES = [.35, .75, 1].flatMap(r => Array.from({ length: 16 }, (_, k) => {
  const a = k * Math.PI / 8; return [Math.sin(a) * r, Math.cos(a) * r];
}));
const rollerMatrix = new THREE.Matrix4(), rollerRotation = new THREE.Matrix4();
const guideTint = new THREE.Color();

function grindContact(A, B, x, y, z, maxH, yBelow, yAbove) {
  const abx = B.x - A.x, abz = B.z - A.z;
  const L2 = abx * abx + abz * abz;
  const t = THREE.MathUtils.clamp(L2 > 0 ? ((x - A.x) * abx + (z - A.z) * abz) / L2 : 0, 0, 1);
  const px = A.x + abx * t, pz = A.z + abz * t, py = A.y + (B.y - A.y) * t;
  const dist = Math.hypot(x - px, z - pz), dy = y - py;
  if (dist > maxH || dy < -yBelow || dy > yAbove) return null;
  return { t, x: px, y: py, z: pz, dist, dy, score: dist + Math.abs(dy) * 0.3 };
}

/** Factory signature conveyor: eased belt speed + brightness; scrolls its own texture clone (no extra draws). */
/** Per-path grind metadata copied onto every edge of the path (Harp notes, Hawser induction boost). */
function pathExtra(path) {
  let extra = null;
  if (path.harpNote !== undefined) (extra ??= {}).harpNote = path.harpNote;
  if (path.hawserBoost) (extra ??= {}).hawserBoost = path.hawserBoost;
  if (path.dynamicSeesaw) (extra ??= {}).dynamicSeesaw = true;
  return extra;
}

function animateConveyor(part, motion, running, dt) {
  const k = Math.min(1, dt * 2.5);
  motion.speed += ((running ? motion.busy : motion.idle) - motion.speed) * k;
  motion.glow += ((running ? motion.glowBusy : motion.glowIdle) - motion.glow) * k;
  const map = part.material.map;
  map.offset.y = (map.offset.y - dt * motion.speed / motion.tile) % 1;
  part.material.color.setScalar(motion.glow);
}
/**
 * Truck Assembly Combo Charge Ring: dim cyan when empty, brightening and pulsing faster as `bowlCharge`
 * climbs, shifting to hot amber-white at full charge, with a white flash on the deposit burst.
 */
const RING_EMPTY = new THREE.Color('#1e7fb0'), RING_MID = new THREE.Color('#28d8ff'), RING_FULL = new THREE.Color('#ffd23a'), _ringCol = new THREE.Color();
function animateChargeRing(part, motion, m, dt, gh) {
  const ch = Math.max(0, Math.min(1, m.bowlCharge || 0)), burst = m.bowlBurst || 0;
  motion.phase = ((motion.phase || 0) + dt * (1.6 + 10 * ch)) % (Math.PI * 2);
  motion.shown = (motion.shown ?? ch) + (ch - (motion.shown ?? ch)) * Math.min(1, dt * 6);
  const c = motion.shown;
  if (c < .5) _ringCol.copy(RING_EMPTY).lerp(RING_MID, c * 2); else _ringCol.copy(RING_MID).lerp(RING_FULL, (c - .5) * 2);
  const k = .55 + 1.35 * c + (.12 + .5 * c) * Math.sin(motion.phase) + 2.4 * burst + (gh?.boost > 0 ? gh.boost * .5 : 0);
  part.material.color.copy(_ringCol).lerp(_ringWhite, Math.min(1, burst)).multiplyScalar(Math.max(.2, k));
}
const _ringWhite = new THREE.Color('#ffffff');
let fenceBoard = null;
function fenceBoardTexture() {
  if (fenceBoard) return fenceBoard;
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); g.drawImage(plywood().image, 0, 0, 512, 256);
  g.drawImage(stencil('KEEP OUT', { color: '#24281f', seed: 72 }).image, 0, 64, 512, 128);
  fenceBoard = new THREE.CanvasTexture(c); fenceBoard.colorSpace = THREE.SRGBColorSpace;
  return fenceBoard;
}

/** Edge-adjacent cells (works for sub-cell offsets that share the same fractional part, e.g. 72.5 -> 73.5). */
const cellAdjacent = (a, b) => Math.abs(Math.abs(a.i - b.i) + Math.abs(a.j - b.j) - 1) < 1e-6
  && (Math.abs(a.i - b.i) < 1e-6 || Math.abs(a.j - b.j) < 1e-6);

export class World {
  constructor(scene) {
    this.scene = scene;
    this.pieces = new Map();
    this.occ = new Map();     // cell index -> piece id (legacy grid occupancy)
    this._pieceBuckets = new Map(); // 4m spatial hash -> Set<piece>
    this._freeRailCells = new Set(); // cell indices crossed by freeform rails (for ore mining)
    this.terrain = getTerrain(); // multi-tier open-air heightfield ({ heightAt, isRampAt, isWaterAt })
    this.ore = new Map();     // cell index -> ore type
    this.zones = MAP.zones.map(z => ({ ...z, rect: [...z.rect] }));
    this._zoneGrid = null;
    this.nextStaticId = -1;
    this.nextId = 1;
    this.listeners = [];
    this.root = new THREE.Group();
    scene.add(this.root);
    this.staticGroup = new THREE.Group();
    this.staticGroup.name = 'Baked factory props';
    this.root.add(this.staticGroup);
    this._dirtyStatics = false;
    this.railGroup = new THREE.Group();
    this.root.add(this.railGroup);
    this.oreGroup = new THREE.Group();
    this.root.add(this.oreGroup);
    // Trick-gated resource nodes (MAP.resources): decorative + trigger only, never collision.
    this.resources = MAP.resources.map((r) => ({ ...r }));
    this.resourceGroup = new THREE.Group();
    this.resourceGroup.name = 'Resource nodes';
    this.root.add(this.resourceGroup);
    this._resourceFx = null;
    this.zoneMaterials = zoneMaterials();
    this.zoneGroup = new THREE.Group();
    this.root.add(this.zoneGroup);
    this.zoneFxGroup = new THREE.Group();
    this.root.add(this.zoneFxGroup);
    this.zoneFalls = [];
    this.scrapEffects = [];
    this.scrapDepleted = new Map(); // site key -> { site, ghostSupport }: collected for good, never respawns
    this.scrapPending = new Map(); // site key -> { site, readyAt, remaining }: still-stocked sites waiting for clear ground
    this.grindOverlayGroup = new THREE.Group();
    this.root.add(this.grindOverlayGroup);
    this.grindOverlayOn = false;
    this.rebuildZoneVisuals();
    this.graph = { nodes: [], edges: [] };
    this._grindBuckets = new Map();
    this.machinePieces = [];
    this.motionPieces = []; // non-machine pieces with always-on animation (Motor Booster belt)
    this.animatedPieces = []; // pieces whose def.animate(mesh, time) drives a world-clock motion (Walking Beam)
    this._dirtyRails = true;
    this.time = 0;
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search);
      if (q.has('perf')) queueMicrotask(() => import('./perf.js').then(({ attachPerf }) => attachPerf(window.game)));
      if (q.has('f4')) queueMicrotask(() => import('./f4.js').then(({ runF4 }) => runF4(this, q.get('f4'))));
      if (q.has('f5')) queueMicrotask(() => import('./f5.js').then(({ runF5 }) => runF5(this, q.get('f5'))));
    }
  }

  onChange(fn) { this.listeners.push(fn); }
  emitChange() { for (const f of this.listeners) f(); }

  // ---------- grid ----------
  // Editor-authored statics / starter pieces may sit at fractional cells (e.g. 72.5 = 1 m off the 2 m grid): every
  // cell lookup floors to the integer cell containing that corner.
  idx(i, j) { return Math.floor(i) + Math.floor(j) * GRID_W; }
  inGrid(i, j) { return i >= 0 && j >= 0 && i < GRID_W && j < GRID_H; }
  cellCenter(i, j) { return { x: -HALF_W + (i + 0.5) * CELL, z: -HALF_H + (j + 0.5) * CELL }; }
  cellOf(x, z) { return { i: Math.floor((x + HALF_W) / CELL), j: Math.floor((z + HALF_H) / CELL) }; }
  cellIndexAt(x, z) {
    const { i, j } = this.cellOf(x, z);
    return this.inGrid(i, j) ? this.idx(i, j) : -1;
  }
  railAtCell(c) {
    if (this._freeRailCells.has(c)) return true;
    const p = this.pieces.get(this.occ.get(c));
    return !!p && ['rail', 'railCurve', 'railDown', 'kinkRail', 'rainbowRail'].includes(p.type);
  }
  oreAt(cell) { return this.ore.get(cell) ?? null; }

  // ---------- base terrain & bounds ----------
  setTerrain(terrain) {
    this.terrain = terrain || null;
    this._dirtyRails = true;
    this.emitChange();
  }
  baseHeightAt(x, z) {
    return this.terrain ? this.terrain.heightAt(x, z) : 0;
  }
  /** Terrain banks, rollers, bowls and berms count as ramps for pumping / crest launches. */
  isRampAt(x, z) { return !!this.terrain?.isRampAt?.(x, z); }
  /** Plain road grades (ramps between tiers) and stair sets — not launch surfaces. */
  isSlopeAt(x, z) { return !!this.terrain?.isSlopeAt?.(x, z); }
  isWaterAt(x, z) { return !!this.terrain?.isWaterAt?.(x, z); }
  /**
   * The ore excavation whose dug-out opening contains (x, z) — `{ x0, x1, z0, z1, y, poly }` — or null.
   * `margin` (m) also matches points within that distance of the jagged lip (safe-spot clearance).
   */
  isOrePitAt(x, z, margin = 0) {
    for (const pit of this.orePits ?? []) {
      if (x < pit.x0 - margin || x > pit.x1 + margin || z < pit.z0 - margin || z > pit.z1 + margin) continue;
      if (margin > 0 ? pitDistance(pit, x, z) <= margin : pointInPit(pit, x, z)) return pit;
    }
    return null;
  }
  get waterY() { return this.terrain?.waterY ?? -Infinity; }
  inBounds(x, z) {
    return x >= -HALF_W && x < HALF_W && z >= -HALF_H && z < HALF_H;
  }
  isZoneUnlockedAt(x, z) {
    if (!this.inBounds(x, z)) return false;
    const { i, j } = this.cellOf(x, z);
    return !!this.zoneAtCell(i, j)?.unlocked;
  }

  // ---------- factory wings ----------
  zoneAtCell(i, j) {
    if (!this.inGrid(i, j)) return null;
    if (!this._zoneGrid) this._buildZoneGrid();
    const k = this._zoneGrid[Math.floor(i) + Math.floor(j) * GRID_W];
    return k ? this.zones[k - 1] : null;
  }
  /** Districts are unions of cell rects (`rect` + optional `rects`); first zone listed wins. */
  _buildZoneGrid() {
    const grid = new Uint8Array(GRID_W * GRID_H);
    this.zones.forEach((z, n) => {
      for (const r of [z.rect, ...(z.rects ?? [])]) {
        for (let j = Math.max(0, r[1]); j <= Math.min(GRID_H - 1, r[3]); j++) {
          for (let i = Math.max(0, r[0]); i <= Math.min(GRID_W - 1, r[2]); i++) if (!grid[i + j * GRID_W]) grid[i + j * GRID_W] = n + 1;
        }
      }
    });
    this._zoneGrid = grid;
  }
  isZoneUnlocked(id) { return !!this.zones.find(z => z.id === id)?.unlocked; }
  zoneCenter(id) {
    const zone = this.zones.find(z => z.id === id);
    if (!zone) return null;
    const [i0, j0, i1, j1] = zone.rect;
    return { x: -HALF_W + (i0 + i1 + 1) * CELL / 2, z: -HALF_H + (j0 + j1 + 1) * CELL / 2 };
  }
  unlockZone(id) {
    const zone = this.zones.find(z => z.id === id);
    if (!zone || zone.unlocked) return false;
    const opening = activeGates(this.zones, MAP.gates).filter(g => g.zone === id);
    zone.unlocked = true;
    this.onZoneUnlocked?.(id);
    const effect = gateOpenEffect(opening, this.zoneMaterials, this);
    this.zoneFalls.push(effect); this.zoneFxGroup.add(effect.root);
    this._dirtyRails = true;
    this.rebuildZoneVisuals();
    this.emitChange();
    return true;
  }
  rebuildZoneVisuals() {
    for (const ch of [...this.zoneGroup.children]) { this.zoneGroup.remove(ch); disposeTree(ch); }
    this.zoneGroup.add(mergeStaticMeshes(buildZones(this.zones, this.zoneMaterials, this, MAP.gates)));
  }

  /** Regenerate map content before adding starter or saved player pieces. */
  resetMap(savedZones = null, savedScrap = {}, deferScrapPiles = false) {
    this.clear();
    this.zones = MAP.zones.map(z => ({ ...z, rect: [...z.rect] }));
    this._zoneGrid = null;
    for (const zone of this.zones) {
      const saved = Array.isArray(savedZones) ? savedZones.find(z => z.id === zone.id)?.unlocked : savedZones?.[zone.id];
      if (saved !== undefined) zone.unlocked = zone.unlocked || !!saved;
    }
    for (const p of MAP.statics) {
      if (PIECES[p.type]?.scrapCapacity) this._restoreScrapSite(p, savedScrap);
      else this.placeStatic(p.type, p.i, p.j, p.rot);
    }
    if (!deferScrapPiles) for (const p of MAP.scrapPiles) this._restoreScrapSite(p, savedScrap);
    this.bakeStatics();
    for (const seam of MAP.ore) {
      const [i0, j0, i1, j1] = seam.rect;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.inGrid(i, j)) this.ore.set(this.idx(i, j), seam.type);
    }
    this.buildOreVisuals();
    this.rebuildZoneVisuals();
    this.emitChange();
  }

  // ---------- piece transforms & spatial hash ----------
  dims(type, rot) {
    const d = PIECES[type];
    return rot % 2 === 0 ? { W: d.fw, D: d.fd } : { W: d.fd, D: d.fw };
  }
  /** Integer cells covered by a piece whose min corner sits at (i, j); i / j may be fractional (sub-cell offsets). */
  footprint(type, i, j, rot) {
    const { W, D } = this.dims(type, rot);
    const cells = [];
    const i0 = Math.floor(i), j0 = Math.floor(j), i1 = Math.ceil(i + W - 1e-9) - 1, j1 = Math.ceil(j + D - 1e-9) - 1;
    for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) cells.push({ i: a, j: b });
    return cells;
  }
  pieceCenter(type, i, j, rot) {
    const { W, D } = this.dims(type, rot);
    return { x: -HALF_W + (i + W / 2) * CELL, z: -HALF_H + (j + D / 2) * CELL };
  }
  /** world -> piece local (u,v) using continuous yaw (falls back to rot*90deg). */
  toLocal(p, x, z) {
    const def = PIECES[p.type];
    const phi = pieceYaw(p);
    const c = Math.cos(phi), s = Math.sin(phi);
    const dx = x - p.cx, dz = z - p.cz;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    return { u: lx + (def.fw * CELL) / 2, v: lz + (def.fd * CELL) / 2 };
  }
  toWorld(p, u, v) {
    const def = PIECES[p.type];
    const phi = pieceYaw(p);
    const c = Math.cos(phi), s = Math.sin(phi);
    const lx = u - (def.fw * CELL) / 2, lz = v - (def.fd * CELL) / 2;
    return { x: p.cx + lx * c + lz * s, z: p.cz - lx * s + lz * c };
  }

  _indexPiece(p) {
    if (p.type === 'rail' && p.pts?.length) {
      p._obb = null;
      p._aabb = polylineAABB(p.pts, 0.55);
    } else {
      p._obb = makeOBB(p.type, p.cx, p.cz, pieceYaw(p));
      p._aabb = obbAABB(p._obb, 0.05 + solidReach(p.def ?? PIECES[p.type]));
    }
    const { minX, maxX, minZ, maxZ } = p._aabb;
    for (let bx = Math.floor(minX / PIECE_BUCKET); bx <= Math.floor(maxX / PIECE_BUCKET); bx++) {
      for (let bz = Math.floor(minZ / PIECE_BUCKET); bz <= Math.floor(maxZ / PIECE_BUCKET); bz++) {
        const key = `${bx},${bz}`;
        let set = this._pieceBuckets.get(key);
        if (!set) { set = new Set(); this._pieceBuckets.set(key, set); }
        set.add(p);
      }
    }
  }

  _unindexPiece(p) {
    if (!p._aabb) return;
    const { minX, maxX, minZ, maxZ } = p._aabb;
    for (let bx = Math.floor(minX / PIECE_BUCKET); bx <= Math.floor(maxX / PIECE_BUCKET); bx++) {
      for (let bz = Math.floor(minZ / PIECE_BUCKET); bz <= Math.floor(maxZ / PIECE_BUCKET); bz++) {
        const key = `${bx},${bz}`;
        const set = this._pieceBuckets.get(key);
        if (set) { set.delete(p); if (!set.size) this._pieceBuckets.delete(key); }
      }
    }
  }

  _piecesInAABB(aabb) {
    const out = new Set();
    for (let bx = Math.floor(aabb.minX / PIECE_BUCKET); bx <= Math.floor(aabb.maxX / PIECE_BUCKET); bx++) {
      for (let bz = Math.floor(aabb.minZ / PIECE_BUCKET); bz <= Math.floor(aabb.maxZ / PIECE_BUCKET); bz++) {
        const set = this._pieceBuckets.get(`${bx},${bz}`);
        if (set) for (const p of set) out.add(p);
      }
    }
    return out;
  }

  _rebuildFreeRailCells() {
    this._freeRailCells.clear();
    for (const p of this.pieces.values()) {
      if (p.type !== 'rail' || !p.pts?.length) continue;
      for (let k = 0; k < p.pts.length - 1; k++) {
        const a = p.pts[k], b = p.pts[k + 1];
        const dist = Math.hypot(b.x - a.x, b.z - a.z);
        const steps = Math.max(1, Math.ceil(dist / 0.5));
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const ci = this.cellIndexAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
          if (ci >= 0) this._freeRailCells.add(ci);
        }
      }
    }
  }

  _pointInPiece(p, x, z, railPad = 0.55) {
    if (p.type === 'rail' && p.pts?.length) return distToPolyline2D(x, z, p.pts) <= railPad;
    const { u, v } = this.toLocal(p, x, z);
    return u >= 0 && u <= p.def.fw * CELL && v >= 0 && v <= p.def.fd * CELL;
  }

  /**
   * Evaluate continuous freeform placement: checks bounds, unlocked zones, OBB overlaps,
   * and curved/sloped terrain support for auto-foundation plinths.
   */
  evaluatePlacement(type, x, z, yaw = 0, opts = {}) {
    const def = PIECES[type];
    if (!def || !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) {
      return { ok: false, reason: 'invalid', y0: 0, minH: 0, maxH: 0, range: 0, needsPlinth: false };
    }
    const obb = makeOBB(type, x, z, yaw);
    const samples = obbSamplePoints(obb, 0.06);
    let minH = Infinity, maxH = -Infinity;
    for (const pt of samples) {
      if (!this.inBounds(pt.x, pt.z)) {
        return { ok: false, reason: 'bounds', y0: 0, minH: 0, maxH: 0, range: 0, needsPlinth: false, obb };
      }
      // ignoreLock (authored starter kit): skip only the locked-district test; water / solids / slope / overlap still apply
      if (!opts.ignoreZones && !opts.ignoreLock && !this.isZoneUnlockedAt(pt.x, pt.z)) {
        return { ok: false, reason: 'locked', y0: 0, minH: 0, maxH: 0, range: 0, needsPlinth: false, obb };
      }
      if (!opts.ignoreZones && this.isWaterAt(pt.x, pt.z)) {
        return { ok: false, reason: 'water', y0: 0, minH: 0, maxH: 0, range: 0, needsPlinth: false, obb };
      }
      if (!opts.ignoreZones && (this.terrain?.solidAt?.(pt.x, pt.z) || this.pieceSolidTopAt(pt.x, pt.z) > -Infinity)) {
        return { ok: false, reason: 'overlap', y0: 0, minH: 0, maxH: 0, range: 0, needsPlinth: false, obb };
      }
      const h = this.baseHeightAt(pt.x, pt.z);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    const range = maxH - minH;
    const maxStep = opts.maxStep ?? def.maxPlinthStep ?? PLINTH_MAX_STEP;
    const needsPlinth = !def.static && type !== 'rail' && range > PLINTH_MIN_RANGE;
    const y0 = opts.y0 ?? maxH;
    if (!opts.ignoreSlope && range > maxStep) {
      return { ok: false, reason: 'slope', y0, minH, maxH, range, needsPlinth, obb };
    }
    const aabb = obbAABB(obb, 0.1);
    for (const q of this._piecesInAABB(aabb)) {
      if (opts.ignoreId != null && q.id === opts.ignoreId) continue;
      if (q.type === 'rail' && q.pts?.length) {
        if (type === 'rail') continue;
        // Check if any sample along a freeform rail cuts through this piece footprint
        for (let k = 0; k < q.pts.length - 1; k++) {
          const a = q.pts[k], b = q.pts[k + 1];
          const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.8));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
            const dx = px - obb.cx, dz = pz - obb.cz;
            const lx = dx * obb.uxx + dz * obb.uxz;
            const lz = dx * obb.uzx + dz * obb.uzz;
            if (Math.abs(lx) < obb.hw - 0.12 && Math.abs(lz) < obb.hd - 0.12) {
              return { ok: false, reason: 'overlap', y0, minH, maxH, range, needsPlinth, obb };
            }
          }
        }
        continue;
      }
      if (q._obb && obbsOverlap(obb, q._obb, 0.08)) {
        return { ok: false, reason: 'overlap', y0, minH, maxH, range, needsPlinth, obb };
      }
    }
    return { ok: true, reason: null, y0, minH, maxH, range, needsPlinth, obb };
  }

  canPlaceFree(type, x, z, yaw = 0, opts = {}) {
    return this.evaluatePlacement(type, x, z, yaw, opts).ok;
  }

  findSnap(type, x, z, yaw) { return findSmartSnap(this, type, x, z, yaw); }
  findRailSnap(x, z, radius) { return findRailSnap(this, x, z, radius); }

  canPlace(type, i, j, rot = 0) { return this._canPlace(type, i, j, rot, false); }

  _canPlace(type, i, j, rot, ignoreZones, ignoreLock = false) {
    if (!PIECES[type] || !Number.isFinite(i) || !Number.isFinite(j)) return false;
    // Whole-cell placements (player build mode) keep the strict cell-occupancy test. A sub-cell placement (editor
    // statics / starter at 1 m, 0.5 m, 0.25 m or free offsets) shares border cells with flush neighbours, so cells held
    // by / wanted by a fractional piece defer to the OBB overlap test below (same as placeFree).
    const frac = !Number.isInteger(i) || !Number.isInteger(j);
    for (const c of this.footprint(type, i, j, rot)) {
      if (!this.inGrid(c.i, c.j)) return false;
      if (!ignoreZones && !ignoreLock && !this.zoneAtCell(c.i, c.j)?.unlocked) return false;
      const occId = this.occ.get(this.idx(c.i, c.j));
      if (occId !== undefined && !frac && !this.pieces.get(occId)?.frac) return false;
    }
    const { x: cx, z: cz } = this.pieceCenter(type, i, j, rot);
    const yaw = (rot * Math.PI) / 2;
    return this.evaluatePlacement(type, cx, cz, yaw, { ignoreZones, ignoreSlope: ignoreZones, ignoreLock }).ok;
  }

  _setupPieceVisuals(p, def, opts = {}) {
    if (p.type === 'rail') return;
    p.mesh = buildPieceMesh(p.type);
    p.mesh.position.set(p.cx, p.y0, p.cz);
    p.mesh.rotation.y = pieceYaw(p);
    p.mesh.userData.pieceId = p.id;
    if (p.needsPlinth) {
      p.plinthMesh = buildPlinthMesh(def, p.y0, p.minH);
      p.mesh.add(p.plinthMesh);
    }
    p.animations = [];
    p.mesh.traverse(o => { if (o.userData.machineMotion) p.animations.push(o); });
    // Collectibles need their own meshes so they can disappear without rebaking the yard.
    // Fixed machines (the Dispatch Terminals) keep live meshes: they animate and flash on use.
    // def.animate pieces keep a live mesh so their world-clock motion can drive it every frame.
    const baked = p.static && !def.scrapCapacity && !def.machine && !def.animate;
    (baked ? this.staticGroup : this.root).add(p.mesh);
    if (baked) this._dirtyStatics = true;
    if (def.machine) {
      p.machine = normalizeMachine(opts.machine ?? createMachineState(def.machine));
      def.updateContents?.(p.mesh, p.machine.items ?? []);
      // Crafting halls carry their own overhead marquee (factory-kit buildMarquee) — no floating sign above them.
      if (def.machine !== 'ship' && !def.outputZone) {
        p.label = new LabelSprite(512, 224, def.labelW ?? 3.9);
        p.label.sprite.position.set(p.cx, p.y0 + (def.labelY ?? 4.8), p.cz);
        this.root.add(p.label.sprite);
      }
      this.machinePieces.push(p);
    } else if (p.animations.some(o => o.userData.machineMotion.kind === 'conveyor')) this.motionPieces.push(p);
    if (def.animate) { this.animatedPieces.push(p); def.animate(p.mesh, this.time); }
  }

  place(type, i, j, rot = 0, opts = {}) {
    const def = PIECES[type];
    // `fixed` defs (the Dispatch Terminal) are world-owned when placed from MAP.statics; legacy saves may still hold
    // player-placed copies, which load as ordinary (deletable) pieces.
    const ignoreZones = (!!def?.static || !!def?.fixed) && !!opts.static;
    const ignoreLock = !!opts.ignoreLock;
    if (!def || (def.static && !opts.static) || !this._canPlace(type, i, j, rot, ignoreZones, ignoreLock)) return null;
    const id = opts.id ?? this.nextId++;
    if (this.pieces.has(id)) return null;
    this.nextId = Math.max(this.nextId, id + 1);
    const { x: cx, z: cz } = this.pieceCenter(type, i, j, rot);
    const yaw = (rot * Math.PI) / 2;
    const ev = this.evaluatePlacement(type, cx, cz, yaw, { ignoreZones, ignoreSlope: ignoreZones, ignoreLock, y0: opts.y0 });
    const p = {
      id, type, i, j, rot, cx, cz, yaw, y0: ev.y0, minH: ev.minH, needsPlinth: ev.needsPlinth,
      free: false, def, static: !!def.static || ignoreZones, links: new Set(), axis: opts.axis ?? (rot % 2 === 0 ? 'z' : 'x'),
    };
    const frac = !Number.isInteger(i) || !Number.isInteger(j);
    if (frac) p.frac = true;
    if (def.scrapCapacity) p.scrapRemaining = opts.scrapRemaining ?? def.scrapCapacity;
    // a sub-cell piece only claims border cells nobody holds (whole-cell pieces own their cells outright)
    for (const c of this.footprint(type, i, j, rot)) {
      const k = this.idx(c.i, c.j);
      if (!frac || !this.occ.has(k)) this.occ.set(k, id);
    }
    this.pieces.set(id, p);
    this._indexPiece(p);
    this._setupPieceVisuals(p, def, opts);
    this._dirtyRails = true;
    if (!opts.silent) this.emitChange();
    return p;
  }

  /** Place any non-rail piece at continuous world (x, z, yaw) with automatic terrain foundation. */
  placeFree(type, x, z, yaw = 0, opts = {}) {
    const def = PIECES[type];
    if (!def || type === 'rail' || (def.static && !opts.static)) return null;
    const ignoreZones = !!def.static && !!opts.static;
    const ev = this.evaluatePlacement(type, x, z, yaw, { ignoreZones, ignoreLock: !!opts.ignoreLock, y0: opts.y0 });
    if (!ev.ok) return null;
    const id = opts.id ?? this.nextId++;
    if (this.pieces.has(id)) return null;
    this.nextId = Math.max(this.nextId, id + 1);
    const cell = this.cellOf(x, z);
    const rot = ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4;
    const p = {
      id, type, i: cell.i, j: cell.j, rot, cx: x, cz: z, yaw,
      y0: ev.y0, minH: ev.minH, needsPlinth: ev.needsPlinth,
      free: true, def, static: !!def.static, links: new Set(), axis: rot % 2 === 0 ? 'z' : 'x',
    };
    this.pieces.set(id, p);
    this._indexPiece(p);
    this._setupPieceVisuals(p, def, opts);
    this._dirtyRails = true;
    if (!opts.silent) this.emitChange();
    return p;
  }

  canPlaceFreeRail(pts, opts = {}) {
    if (!Array.isArray(pts) || pts.length < 2) return false;
    for (const raw of pts) {
      const x = Array.isArray(raw) ? raw[0] : raw.x;
      const z = Array.isArray(raw) ? raw[2] : raw.z;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
      if (!this.inBounds(x, z)) return false;
      if (!opts.ignoreZones && !this.isZoneUnlockedAt(x, z)) return false;
    }
    return true;
  }

  /** Place a freeform polyline rail (diagonal, sloped, or terrain-following) that welds into the 3D rail graph. */
  placeFreeRail(pts, opts = {}) {
    if (!this.canPlaceFreeRail(pts, opts)) return null;
    const def = PIECES.rail;
    const norm = pts.map((raw) => Array.isArray(raw)
      ? { x: raw[0], y: raw[1], z: raw[2] }
      : { x: raw.x, y: raw.y ?? (this.baseHeightAt(raw.x, raw.z) + RAIL_Y), z: raw.z });
    const id = opts.id ?? this.nextId++;
    if (this.pieces.has(id)) return null;
    this.nextId = Math.max(this.nextId, id + 1);
    const mid = norm[Math.floor(norm.length / 2)];
    const a = norm[0], b = norm[norm.length - 1];
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const cell = this.cellOf(mid.x, mid.z);
    const p = {
      id, type: 'rail', i: cell.i, j: cell.j, rot: 0,
      cx: mid.x, cz: mid.z, y0: mid.y - RAIL_Y, yaw,
      free: true, pts: norm, def, static: false, links: new Set(), axis: 'free',
    };
    this.pieces.set(id, p);
    this._indexPiece(p);
    this._rebuildFreeRailCells();
    this._dirtyRails = true;
    if (!opts.silent) this.emitChange();
    return p;
  }

  placeStatic(type, i, j, rot = 0, scrapRemaining) {
    if (!PIECES[type]?.static && !PIECES[type]?.fixed) return null;
    const p = this.place(type, i, j, rot, { id: this.nextStaticId, static: true, silent: true, scrapRemaining });
    if (p) { this.nextStaticId--; this.emitChange(); }
    return p;
  }

  _restoreScrapSite(site, savedScrap) {
    const key = scrapSiteKey(site), saved = savedScrap[key];
    const { type, i, j, rot } = site, capacity = PIECES[type].scrapCapacity;
    // Collected sites are gone for good. Older saves stored a refill timer instead of a flag; a timer with no or zero
    // (or a rewritten-to-full) stock also meant the site had been ground out.
    const depleted = saved?.depleted === true || (Number.isFinite(saved?.refillIn) && saved.depleted !== false
      && (saved.remaining == null || saved.remaining === 0 || saved.remaining === capacity));
    if (depleted) { this._markScrapDepleted(site); return; }
    const remaining = Number.isInteger(saved?.remaining) ? Math.max(1, Math.min(capacity, saved.remaining)) : capacity;
    if (!this.placeStatic(type, i, j, rot, remaining)) {
      this.scrapPending.set(key, { site, readyAt: this.time + SCRAP_RETRY, remaining });
    }
  }

  /** Record a site as permanently collected; ghosts keep a phantom of it so recorded runs over it still replay. */
  _markScrapDepleted(site, y0) {
    const { type, i, j, rot } = site, { x: cx, z: cz } = this.pieceCenter(type, i, j, rot);
    const yaw = pieceYaw(site), def = PIECES[type];
    y0 ??= this.evaluatePlacement(type, cx, cz, yaw, { ignoreZones: true, ignoreSlope: true }).y0;
    const piece = { ...site, cx, cz, yaw, y0, def };
    const grinds = def.grind.map(path => ({
      kind: path.kind ?? 'ledge',
      pts: path.pts.map(([u, v, y]) => ({ ...this.toWorld(piece, u, v), y: y0 + y })),
    }));
    const key = scrapSiteKey(site);
    this.scrapPending.delete(key);
    this.scrapDepleted.set(key, { site: { type, i, j, rot }, ghostSupport: { piece, grinds } });
  }

  /** Spend only the stock an actor actually fit in their bag. */
  takeScrap(p, amount) {
    p.scrapRemaining -= amount;
    if (p.scrapRemaining === 0) {
      const { type, i, j, rot, mesh, y0 } = p;
      this._markScrapDepleted({ type, i, j, rot }, y0);
      p.mesh = null; // hand the live mesh to the effect before removing collision and grind paths
      this.scrapEffects.push(scrapCollapse(mesh));
      this._remove(p.id, true, true);
    }
    this.emitChange();
  }

  /** Meshes are disposable views; occupancy, heights and grind paths stay on the pieces. */
  bakeStatics() {
    if (!this._dirtyStatics) return;
    mergeStaticMeshes(this.staticGroup);
    for (const p of this.pieces.values()) if (p.static && !p.def.scrapCapacity && !p.def.machine && !p.def.animate && p.mesh) {
      p.mesh.removeFromParent(); p.mesh = null;
    }
    this._dirtyStatics = false;
  }

  /** Lay a path of rail cells (from a drag), linking consecutive cells. */
  /**
   * Seed the skate-only starter kit (MAP.starter, level-layout.json `starter`). Rails go down as connected paths: list
   * order, split into runs wherever the next rail isn't edge-adjacent (a lone rail keeps its own `rot` axis); every
   * other piece is a normal placement. The kit is authored across every district, so it bypasses the locked-zone test
   * (ignoreLock) while keeping the grid / water / solid / slope / overlap checks. Returns the pieces it placed.
   */
  placeStarter(list = MAP.starter) {
    const before = new Set(this.pieces.keys());
    let run = [];
    const flush = () => { if (run.length) this.placeRailPath(run, { ignoreLock: true }); run = []; };
    for (const p of list) {
      if (p.type !== 'rail') continue;
      const prev = run[run.length - 1];
      if (prev && !cellAdjacent(prev, p)) flush();
      run.push({ i: p.i, j: p.j, axis: p.rot % 2 ? 'x' : 'z' });
    }
    flush();
    for (const p of list) if (p.type !== 'rail') this.place(p.type, p.i, p.j, p.rot, { ignoreLock: true });
    return [...this.pieces.values()].filter((p) => !before.has(p.id));
  }

  placeRailPath(cells, opts = {}) {
    let prev = null, placed = 0;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k];
      if (!this.inGrid(c.i, c.j)) { prev = null; continue; }
      // sub-cell rails (editor starter kit) never merge into whatever holds the integer cell under their corner
      const whole = Number.isInteger(c.i) && Number.isInteger(c.j);
      let p = null;
      const existing = whole ? this.occ.get(this.idx(c.i, c.j)) : undefined;
      if (existing !== undefined) {
        const ep = this.pieces.get(existing);
        if (ep.type === 'rail') p = ep;
      } else {
        const next = cells[k + 1] ?? cells[k - 1];
        const axis = next ? (next.i !== c.i ? 'x' : 'z') : c.axis ?? 'z';
        p = this.place('rail', c.i, c.j, axis === 'x' ? 1 : 0, { axis, silent: true, ignoreLock: !!opts.ignoreLock });
        if (p) placed++;
      }
      if (p && prev) this.linkRails(prev, p);
      prev = p;
    }
    // auto-join path ends to existing open rail ends that line up
    if (cells.length) {
      for (const end of [cells[0], cells[cells.length - 1]]) {
        if (!Number.isInteger(end.i) || !Number.isInteger(end.j)) continue;
        const p = this.pieceAtCell(end.i, end.j);
        if (!p || p.type !== 'rail' || p.links.size >= 2) continue;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const q = this.pieceAtCell(end.i + di, end.j + dj);
          if (!q || q.type !== 'rail' || q === p || p.links.has(q.id)) continue;
          if (q.links.size >= 2) continue;
          const alongP = (di !== 0 ? 'x' : 'z') === p.axis;
          const alongQ = (di !== 0 ? 'x' : 'z') === q.axis;
          if ((alongP || p.links.size === 0) && (alongQ || q.links.size === 0)) { this.linkRails(p, q); break; }
        }
      }
    }
    this._dirtyRails = true;
    this.emitChange();
    return placed;
  }

  linkRails(a, b) {
    if (a === b) return;
    if (!cellAdjacent(a, b)) return;
    a.links.add(b.id); b.links.add(a.id); this._dirtyRails = true;
  }

  pieceAtCell(i, j) {
    if (!this.inGrid(i, j)) return null;
    const id = this.occ.get(this.idx(i, j));
    return id === undefined ? null : this.pieces.get(id);
  }

  piecesAt(x, z, includeRails = true) {
    const bx = Math.floor(x / PIECE_BUCKET), bz = Math.floor(z / PIECE_BUCKET);
    const set = this._pieceBuckets.get(`${bx},${bz}`);
    if (!set) return [];
    const out = [];
    for (const p of set) {
      if (!includeRails && p.type === 'rail') continue;
      if (this._pointInPiece(p, x, z)) out.push(p);
    }
    return out;
  }

  pieceAt(x, z) {
    const hits = this.piecesAt(x, z, true);
    if (hits.length) {
      // Prefer non-rail pieces (machines, ramps, landmarks) over overlapping rails
      let best = null, bestH = -Infinity;
      for (const p of hits) {
        if (p.type === 'rail') continue;
        const { u, v } = this.toLocal(p, x, z);
        const h = (p.y0 ?? 0) + p.def.height(u, v);
        if (!best || h > bestH) { best = p; bestH = h; }
      }
      if (best) return best;
      // Among rails, pick the one closest to the cursor point
      let bestRail = hits[0], bestDist = Infinity;
      for (const r of hits) {
        const d = r.pts?.length ? distToPolyline2D(x, z, r.pts) : Math.hypot(x - r.cx, z - r.cz);
        if (d < bestDist) { bestDist = d; bestRail = r; }
      }
      return bestRail;
    }
    const { i, j } = this.cellOf(x, z);
    return this.pieceAtCell(i, j);
  }

  remove(id, silent = false) { return this._remove(id, silent, false); }

  _remove(id, silent, includeStatic) {
    const p = this.pieces.get(id);
    if (!p || (p.static && !includeStatic)) return false;
    if (!p.free) {
      for (const c of this.footprint(p.type, p.i, p.j, p.rot)) {
        if (this.occ.get(this.idx(c.i, c.j)) === id) this.occ.delete(this.idx(c.i, c.j));
      }
    }
    this._unindexPiece(p);
    if (p.type === 'rail') {
      for (const lid of p.links) this.pieces.get(lid)?.links.delete(id);
      this._dirtyRails = true;
    }
    if (p.mesh) { p.mesh.removeFromParent(); disposeTree(p.mesh); }
    if (p.label) { this.root.remove(p.label.sprite); p.label.tex.dispose(); p.label.sprite.material.dispose(); }
    this.machinePieces = this.machinePieces.filter((m) => m !== p);
    this.motionPieces = this.motionPieces.filter((m) => m !== p);
    this.animatedPieces = this.animatedPieces.filter((m) => m !== p);
    this.pieces.delete(id);
    if (p.pts) this._rebuildFreeRailCells();
    this._dirtyRails = true;
    if (!silent) this.emitChange();
    return true;
  }

  clear() {
    for (const effect of [...this.zoneFalls, ...this.scrapEffects]) { effect.root.removeFromParent(); disposeTree(effect.root); }
    this.zoneFalls.length = 0;
    this.scrapEffects.length = 0;
    this.scrapDepleted.clear();
    this.scrapPending.clear();
    this.clearGrindOverlay();
    for (const id of [...this.pieces.keys()]) this._remove(id, true, true);
    this._pieceBuckets.clear();
    this._freeRailCells.clear();
    this.nextId = 1; this.nextStaticId = -1;
    for (const ch of [...this.staticGroup.children]) { ch.removeFromParent(); disposeTree(ch); }
    this._dirtyStatics = false;
    this.ore.clear();
    this.buildOreVisuals();
    this._dirtyRails = true;
    this.emitChange();
  }

  // ---------- terrain ----------
  /**
   * Walkable height at (x, z). `y` (optional) is the feet height of the body asking: with it, elevated overhangs
   * (canopy roofs, kiosk awnings, pipe-rack decks) count as a floor when the feet are on / just under their top and
   * as a wall when the body would be inside the slab, and stay out of the way of anyone passing underneath.
   */
  heightAt(x, z, y) {
    if (!this.inBounds(x, z)) return WALL_H;
    if (!this.isZoneUnlockedAt(x, z)) return WALL_H;
    let h = this.baseHeightAt(x, z);
    // solid scenery (kiosk piers, canopy columns, planter bodies, lamp masts, ring pylons, rails, rack legs...)
    const sh = this.terrain?.solidTopAt?.(x, z);
    if (sh > h) h = sh;
    if (y !== undefined) {
      const oh = this.terrain?.overhangTopAt?.(x, z, y);
      if (oh > h) h = oh;
    }
    const bx = Math.floor(x / PIECE_BUCKET), bz = Math.floor(z / PIECE_BUCKET);
    const set = this._pieceBuckets.get(`${bx},${bz}`);
    if (set) {
      let solid = -Infinity;
      for (const p of set) {
        if (p.type === 'rail') continue;
        const { u, v } = this.toLocal(p, x, z);
        if (p.def.solids) solid = Math.max(solid, solidTop(p.def.solids, u, v, y === undefined ? undefined : y - (p.y0 ?? 0)) + (p.y0 ?? 0));
        if (u < 0 || u > p.def.fw * CELL || v < 0 || v > p.def.fd * CELL) continue;
        // Moving riding surfaces (Walking Beam) sample their live pose on the world clock.
        const ph = (p.y0 ?? 0) + (p.def.heightAtTime ? p.def.heightAtTime(u, v, this.time) : p.def.height(u, v));
        if (p.def.carve) h = ph;
        else if (ph > h) h = ph;
      }
      if (solid > h) h = solid;
    }
    return h;
  }

  /** Vertical velocity (m/s) of a moving riding surface under (x, z): def.dyAtTime on the world clock, else 0. */
  surfaceVelocityY(x, z) {
    const set = this._pieceBuckets.get(`${Math.floor(x / PIECE_BUCKET)},${Math.floor(z / PIECE_BUCKET)}`);
    if (set) for (const p of set) {
      if (!p.def?.dyAtTime) continue;
      const { u, v } = this.toLocal(p, x, z);
      if (u < 0 || u > p.def.fw * CELL || v < 0 || v > p.def.fd * CELL) continue;
      return p.def.dyAtTime(u, v, this.time);
    }
    return 0;
  }

  /** Top of any piece-owned solid volume (landmark sign posts / boards) covering (x, z), or -Infinity. */
  pieceSolidTopAt(x, z) {
    const set = this._pieceBuckets.get(`${Math.floor(x / PIECE_BUCKET)},${Math.floor(z / PIECE_BUCKET)}`);
    let top = -Infinity;
    if (set) for (const p of set) {
      if (!p.def?.solids) continue;
      const { u, v } = this.toLocal(p, x, z);
      top = Math.max(top, solidTop(p.def.solids, u, v, null) + (p.y0 ?? 0));
    }
    return top;
  }

  /** Height with an extra hypothetical piece (supports both grid and freeform candidates). */
  heightAtWith(x, z, cand, y) {
    if (!this.inBounds(x, z) || !this.isZoneUnlockedAt(x, z)) return WALL_H;
    let h = this.heightAt(x, z, y);
    if (cand && cand.type !== 'rail') {
      const def = PIECES[cand.type];
      if (def) {
        const { u, v } = this.toLocal(cand, x, z);
        if (u >= 0 && u <= def.fw * CELL && v >= 0 && v <= def.fd * CELL) {
          const ph = (cand.y0 ?? 0) + def.height(u, v);
          if (def.carve) h = ph;
          else if (ph > h) h = ph;
        }
      }
    }
    return h;
  }

  /** Crafting halls whose side Output Bay (def.outputZone, outside the footprint on the u < 0 flank) contains (x, y, z). */
  outputBaysAt(x, y, z) {
    const out = [];
    for (const m of this.machinePieces) {
      const zn = m.def.outputZone;
      // 13 m reach: the Truck Assembly bay's far edge sits ~11.3 m from its hall centre.
      if (!zn || Math.abs(m.cx - x) > 13 || Math.abs(m.cz - z) > 13) continue;
      const { u, v } = this.toLocal(m, x, z);
      const ly = y - (m.y0 ?? 0);
      if (u >= zn.u0 && u <= zn.u1 && v >= zn.v0 && v <= zn.v1 && ly >= zn.y0 && ly <= zn.y1) out.push(m);
    }
    return out;
  }

  /** World-space centre of a hall's side Output Bay pad (null for machines without one). */
  outputBayCenter(p) {
    const zn = p?.def?.outputZone;
    if (!zn) return null;
    const w = this.toWorld(p, (zn.u0 + zn.u1) / 2, (zn.v0 + zn.v1) / 2);
    return { x: w.x, y: (p.y0 ?? 0) + .1, z: w.z };
  }

  /** World-space point just outside a hall's front intake mouth (v = 0, on the trick lane). */
  intakePoint(p) {
    const def = p?.def;
    if (!def?.outputZone) return null;
    const w = this.toWorld(p, def.intakeU ?? def.fw * CELL / 2, -1.2);
    return { x: w.x, y: (p.y0 ?? 0) + .1, z: w.z };
  }

  /**
   * Build-mode check for a hall pose: is the side Output Bay pad clear (open ground near the hall's floor height,
   * no other piece on it)? Returns '' when clear, else a short reason.
   */
  outputBayIssue(type, x, z, yaw, y0, ignoreId = null) {
    const def = PIECES[type], zn = def?.outputZone;
    if (!zn) return '';
    const cand = { type, cx: x, cz: z, yaw, rot: ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4 };
    for (const fu of [.1, .5, .9]) for (const fv of [.1, .5, .9]) {
      const w = this.toWorld(cand, zn.u0 + (zn.u1 - zn.u0) * fu, zn.v0 + (zn.v1 - zn.v0) * fv);
      if (!this.inBounds(w.x, w.z) || !this.isZoneUnlockedAt(w.x, w.z)) return 'Output Bay off the map';
      const other = this.pieceAt(w.x, w.z);
      if (other && other.id !== ignoreId && other.type !== 'rail') return `Output Bay blocked by ${other.def?.name ?? other.type}`;
      if (Math.abs(this.baseHeightAt(w.x, w.z) - (y0 ?? 0)) > .6) return 'Output Bay on uneven ground';
    }
    return '';
  }

  machinesAt(x, y, z) {
    const out = [];
    const p = this.pieceAt(x, z);
    // zones can poke slightly out of the footprint (gates), so also test neighbors via machine list when near
    const cand = p && p.machine ? [p] : [];
    for (const m of this.machinePieces) {
      if (m === p) continue;
      // 11 m reach: the 14×12 m Truck Assembly bowl's zone must trigger from anywhere inside it.
      if (Math.abs(m.cx - x) < 11 && Math.abs(m.cz - z) < 11) cand.push(m);
    }
    for (const m of cand) {
      const zn = m.def.zone;
      const { u, v } = this.toLocal(m, x, z);
      const ly = y - (m.y0 ?? 0);
      if (u >= zn.u0 && u <= zn.u1 && v >= zn.v0 && v <= zn.v1 && ly >= zn.y0 && ly <= zn.y1) out.push(m);
    }
    return out;
  }

  // ---------- rail graph ----------
  rebuildGraph() {
    let nodes = [], edges = [];
    const ends = [], centerNode = new Map();
    const available = [...this.pieces.values()].filter(p =>
      p.pts ? this.isZoneUnlockedAt(p.pts[0].x, p.pts[0].z)
        : p.free ? this.isZoneUnlockedAt(p.cx, p.cz)
          : this.zoneAtCell(p.i, p.j)?.unlocked
    );
    const addNode = (x, y, z, cell, owner, endpoint = false) => {
      const id = nodes.length;
      nodes.push({ p: new THREE.Vector3(x, y, z), edges: [], isEnd: endpoint, cell });
      if (endpoint) ends.push({ id, owner });
      return id;
    };
    const addEdge = (a, b, kind, piece, extra = null) => {
      if (a === undefined || b === undefined || a === b) return;
      const len = nodes[a].p.distanceTo(nodes[b].p);
      if (len > 0.001) edges.push(extra ? { a, b, kind, piece, len, ...extra } : { a, b, kind, piece, len });
    };
    const rails = available.filter(p => p.type === 'rail');
    const gridRails = rails.filter(p => !p.pts);
    const freeRails = rails.filter(p => p.pts?.length >= 2);
    for (const r of gridRails) {
      const ry = (r.y0 ?? 0) + RAIL_Y;
      centerNode.set(r.id, addNode(r.cx, ry, r.cz, this.idx(r.i, r.j), r.id));
    }
    for (const r of gridRails) {
      const ry = (r.y0 ?? 0) + RAIL_Y;
      const a = centerNode.get(r.id), links = [...r.links].filter(id => centerNode.has(id));
      for (const lid of links) if (lid > r.id) addEdge(a, centerNode.get(lid), 'rail', r);
      const dirs = links.map(id => { const q = this.pieces.get(id); return [q.i - r.i, q.j - r.j]; });
      const stubs = dirs.length === 0 ? (r.axis === 'x' ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]) : dirs.length === 1 ? [[-dirs[0][0], -dirs[0][1]]] : [];
      for (const [di, dj] of stubs) {
        const b = addNode(r.cx + di * CELL / 2, ry, r.cz + dj * CELL / 2, this.idx(r.i, r.j), r.id, true);
        addEdge(a, b, 'rail', r);
      }
    }
    for (const r of freeRails) {
      let prev;
      for (let k = 0; k < r.pts.length; k++) {
        const pt = r.pts[k];
        const n = addNode(pt.x, pt.y, pt.z, this.cellIndexAt(pt.x, pt.z), r.id, k === 0 || k === r.pts.length - 1);
        if (prev !== undefined) addEdge(prev, n, 'rail', r);
        prev = n;
      }
    }
    for (const p of available) {
      if (p.type === 'rail') continue;
      const y0 = p.y0 ?? 0;
      for (const path of p.def.grind ?? []) {
        let prev;
        // Moving rails (Walking Beam) never weld to neighbours: their nodes are re-posed every frame.
        const dyn = path.dynamicSeesaw && p.def.railPointAtTime;
        for (let k = 0; k < path.pts.length; k++) {
          const [u, v, y] = path.pts[k], w = this.toWorld(p, u, v);
          const n = addNode(w.x, y0 + y, w.z, this.cellIndexAt(w.x, w.z), p.id, !dyn && (k === 0 || k === path.pts.length - 1));
          if (dyn) nodes[n].dyn = { piece: p, u, v, y, vel: new THREE.Vector3() };
          if (prev !== undefined) addEdge(prev, n, path.kind ?? 'ledge', p, pathExtra(path));
          prev = n;
        }
      }
    }
    // Plaza scenery edges (terrace / plinth / planter rims, kiosk awnings, canopy fascias, quarter + west-wall vert
    // coping, stair handrails): fixed world-space paths owned by terrain.js, available once their zone is unlocked.
    for (const path of this.terrain?.grinds ?? []) {
      if (!this.isZoneUnlockedAt(path.pts[0][0], path.pts[0][2])) continue;
      const owner = `scenery:${path.id}`, piece = this._sceneryPiece(path);
      let prev;
      path.pts.forEach(([x, y, z], k) => {
        const n = addNode(x, y, z, this.cellIndexAt(x, z), owner, k === 0 || k === path.pts.length - 1);
        if (prev !== undefined) addEdge(prev, n, path.kind, piece);
        prev = n;
      });
    }
    // Ore pit containment rims: four straight steel coping lines per excavation (ore.js). Built-in scenery, so
    // they never count as a player rail over ore (railAtCell / mining / tutorial stay player-rail only).
    for (const path of this.oreRimGrinds ?? []) {
      if (!this.isZoneUnlockedAt(path.pts[0][0], path.pts[0][2])) continue;
      const owner = `scenery:${path.id}`, piece = this._sceneryPiece(path);
      let prev;
      path.pts.forEach(([x, y, z], k) => {
        const n = addNode(x, y, z, this.cellIndexAt(x, z), owner, k === 0 || k === path.pts.length - 1);
        if (prev !== undefined) addEdge(prev, n, path.kind, piece);
        prev = n;
      });
    }
    // Weld nearby path endpoints in 3D. Interior samples retain their exact curve.
    const parent = nodes.map((_, i) => i), buckets = new Map();
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (const end of ends) {
      const p = nodes[end.id].p, bx = Math.floor(p.x / GRIND_JOIN), by = Math.floor(p.y / GRIND_JOIN), bz = Math.floor(p.z / GRIND_JOIN);
      for (let x = bx - 1; x <= bx + 1; x++) for (let y = by - 1; y <= by + 1; y++) for (let z = bz - 1; z <= bz + 1; z++) {
        for (const q of buckets.get(`${x},${y},${z}`) ?? []) {
          const dist = p.distanceTo(nodes[q.id].p);
          if (dist <= GRIND_JOIN && (q.owner !== end.owner || dist < 0.01)) parent[find(end.id)] = find(q.id);
        }
      }
      const key = `${bx},${by},${bz}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(end);
    }
    const rootIndices = new Map();
    nodes = nodes.filter((_, k) => find(k) === k);
    const oldRoots = parent.map((_, k) => find(k));
    let index = 0;
    for (let k = 0; k < parent.length; k++) if (oldRoots[k] === k) rootIndices.set(k, index++);
    edges = edges.map(e => ({ ...e, a: rootIndices.get(oldRoots[e.a]), b: rootIndices.get(oldRoots[e.b]) })).filter(e => e.a !== e.b);
    nodes.forEach(n => { n.edges = []; });
    edges = edges.filter(e => { e.len = nodes[e.a].p.distanceTo(nodes[e.b].p); return e.len > 0.001; });
    edges.forEach((e, k) => { nodes[e.a].edges.push(k); nodes[e.b].edges.push(k); });
    nodes.forEach(n => { n.isEnd = n.edges.length < 2; });
    this.graph = { nodes, edges };
    this._dynNodes = nodes.filter(n => n.dyn);
    this._grindBuckets.clear();
    edges.forEach((e, k) => {
      const a = nodes[e.a].p, b = nodes[e.b].p;
      // Moving rails sweep a little in plan as they tilt (cos foreshortening), so bucket them with slack.
      const pad = e.dynamicSeesaw ? 0.5 : 0;
      for (let i = Math.floor((Math.min(a.x, b.x) - pad) / GRIND_BUCKET); i <= Math.floor((Math.max(a.x, b.x) + pad) / GRIND_BUCKET); i++) {
        for (let j = Math.floor((Math.min(a.z, b.z) - pad) / GRIND_BUCKET); j <= Math.floor((Math.max(a.z, b.z) + pad) / GRIND_BUCKET); j++) {
          const key = `${i},${j}`;
          if (!this._grindBuckets.has(key)) this._grindBuckets.set(key, []);
          this._grindBuckets.get(key).push(k);
        }
      }
    });
    this.buildRailMesh(rails, edges, nodes);
    this._dirtyRails = false;
    this.updateDynamicRails();
    if (this.grindOverlayOn) this.rebuildGrindOverlay();
  }

  /**
   * Re-pose moving grind nodes (Walking Beam side rails) to the piece's live geometry at world.time, so
   * snapping, grind travel and exit velocity all follow the rendered tube. `node.dyn.vel` = world m/s.
   */
  updateDynamicRails() {
    for (const n of this._dynNodes ?? []) {
      const { piece, u, v, y, vel } = n.dyn;
      const r = piece.def.railPointAtTime(u, y, this.time);
      const w = this.toWorld(piece, r.u, v), w1 = this.toWorld(piece, r.u + r.du, v);
      n.p.set(w.x, (piece.y0 ?? 0) + r.y, w.z);
      vel.set(w1.x - w.x, r.dy, w1.z - w.z);
    }
  }

  /** Live vertical velocity (m/s) of a grind edge at parameter t (0 for static rails). */
  grindEdgeVelocityY(edgeIndex, t) {
    const e = this.graph?.edges[edgeIndex];
    if (!e?.dynamicSeesaw) return 0;
    const A = this.graph.nodes[e.a].dyn, B = this.graph.nodes[e.b].dyn;
    return A && B ? A.vel.y + (B.vel.y - A.vel.y) * t : 0;
  }

  /** Stable pseudo-piece for a terrain-owned scenery edge (graph edges expect `piece.id / type / def`). */
  _sceneryPiece(path) {
    this._sceneryPieces ??= new Map();
    let p = this._sceneryPieces.get(path.id);
    if (!p) {
      p = { id: `scenery:${path.id}`, type: 'scenery', static: true, scenery: true, links: new Set(), def: { name: path.name ?? 'Plaza Edge', category: 'skate', vert: !!path.vert } };
      this._sceneryPieces.set(path.id, p);
    }
    return p;
  }

  ensureGraph() { if (this._dirtyRails) this.rebuildGraph(); }

  /** Nearest point on any grindable edge. */
  nearestGrind(x, y, z, maxH = 1.4, yBelow = 1.4, yAbove = 2.6) {
    return this._nearestGrind(x, y, z, maxH, yBelow, yAbove);
  }

  /**
   * Nearest point-top Natas Spin cap (bollardLine heads, column tops, ringPylons, lamps, and
   * compact scenery bollards/posts whose top is 0.6–5.0 m above ground with footprint <= 1.4 m).
   */
  nearestNatasCap(x, y, z, radius = 1.6) {
    let best = null;
    const consider = (cx, cy, cz, kind, piece = null) => {
      if (!this.inBounds(cx, cz) || !this.isZoneUnlockedAt(cx, cz)) return;
      const hd = Math.hypot(cx - x, cz - z);
      if (hd > radius) return;
      const dy = y - cy;
      if (dy < -1.2 || dy > 1.8) return;
      const score = hd + Math.abs(dy) * 0.25;
      if (!best || score < best.score) best = { x: cx, y: cy, z: cz, dist: hd, score, kind, piece };
    };
    const pad = radius + 2;
    const near = this._piecesInAABB({ minX: x - pad, maxX: x + pad, minZ: z - pad, maxZ: z + pad });
    for (const p of near) {
      if (p.type === 'bollardLine') {
        const y0 = p.y0 ?? 0;
        for (const v of [0.8, 5.0, 9.2]) {
          const cy = y0 + 0.72 + (1.15 - 0.72) * (1 - ((v - 5) / 4.2) ** 2);
          const w = this.toWorld(p, 1, v);
          consider(w.x, cy, w.z, 'bollard', p);
        }
      } else if (p.type === 'column') {
        const w = this.toWorld(p, CELL / 2, CELL / 2);
        consider(w.x, (p.y0 ?? 0) + 6.5, w.z, 'column', p);
      }
    }
    for (const pylon of RING_PYLONS ?? []) {
      consider(pylon.x, pylon.y + 11, pylon.z, 'pylon', null);
    }
    for (const lamp of SCENERY?.LAMPS ?? []) {
      consider(lamp.x, lamp.y + 9.6, lamp.z, 'lamp', null);
    }
    const solids = this.terrain?.solids;
    if (solids) {
      for (const sd of solids) {
        if (Math.abs(sd.cx - x) > radius + 1 || Math.abs(sd.cz - z) > radius + 1) continue;
        if (sd.hu * 2 > 1.4 || sd.hv * 2 > 1.4) continue;
        const relTop = sd.top - this.baseHeightAt(sd.cx, sd.cz);
        if (relTop < 0.6 || relTop > 5.0) continue;
        consider(sd.cx, sd.top, sd.cz, 'post', null);
      }
    }
    return best;
  }

  _nearestGrind(x, y, z, maxH, yBelow, yAbove, kind = null) {
    this.ensureGraph();
    const { nodes, edges } = this.graph;
    let best = null;
    const candidates = new Set();
    for (let i = Math.floor((x - maxH) / GRIND_BUCKET); i <= Math.floor((x + maxH) / GRIND_BUCKET); i++) {
      for (let j = Math.floor((z - maxH) / GRIND_BUCKET); j <= Math.floor((z + maxH) / GRIND_BUCKET); j++) {
        for (const k of this._grindBuckets.get(`${i},${j}`) ?? []) candidates.add(k);
      }
    }
    for (const k of candidates) {
      const e = edges[k];
      if (kind && e.kind !== kind) continue;
      const hit = grindContact(nodes[e.a].p, nodes[e.b].p, x, y, z, maxH, yBelow, yAbove);
      if (hit && (!best || hit.score < best.score)) { hit.edge = k; best = hit; }
    }
    return best;
  }

  // ---------- visuals ----------
  setGrindOverlay(on, opts) {
    this.grindOverlayOn = !!on;
    if (opts !== undefined) this.grindOverlayOpts = opts;
    this.ensureGraph();
    if (this.grindOverlayOn) this.rebuildGrindOverlay(); else this.clearGrindOverlay();
  }
  clearGrindOverlay() {
    for (const ch of [...this.grindOverlayGroup.children]) { ch.removeFromParent(); disposeTree(ch); }
  }
  rebuildGrindOverlay() {
    this.clearGrindOverlay();
    if (this.graph.edges.length) this.grindOverlayGroup.add(grindOverlay(this.graph, this.grindOverlayOpts));
  }

  buildRailMesh(rails, edges, nodes) {
    for (const ch of [...this.railGroup.children]) { this.railGroup.remove(ch); disposeTree(ch); }
    if (!rails.length) return;
    const geos = [];
    for (const e of edges) {
      if (e.piece?.type !== 'rail') continue;
      const A = nodes[e.a].p, B = nodes[e.b].p;
      geos.push(railSegmentGeometry(A, B));
    }
    const postGeos = [];
    const addPost = (x, topY, z) => {
      const baseH = this.baseHeightAt(x, z);
      const h = Math.max(0.15, topY - baseH);
      const g = new THREE.CylinderGeometry(0.06, 0.06, h, 6);
      g.translate(x, baseH + h / 2, z);
      postGeos.push(g);
      const b = new THREE.BoxGeometry(0.4, 0.06, 0.4);
      b.translate(x, baseH + 0.03, z);
      postGeos.push(b);
    };
    for (const r of rails) {
      if (r.pts?.length >= 2) {
        addPost(r.pts[0].x, r.pts[0].y, r.pts[0].z);
        let acc = 0;
        for (let k = 0; k < r.pts.length - 1; k++) {
          const a = r.pts[k], b = r.pts[k + 1];
          const seg = Math.hypot(b.x - a.x, b.z - a.z);
          acc += seg;
          if (acc >= 2.2 && k < r.pts.length - 2) {
            addPost(b.x, b.y, b.z);
            acc = 0;
          }
        }
        const last = r.pts[r.pts.length - 1];
        addPost(last.x, last.y, last.z);
      } else {
        const c = this.cellCenter(r.i, r.j);
        addPost(c.x, (r.y0 ?? 0) + RAIL_Y, c.z);
      }
    }
    const grp = new THREE.Group();
    if (geos.length) {
      const railMesh = new THREE.Mesh(mergeGeometries(geos), railMaterial());
      geos.forEach(g => g.dispose());
      railMesh.castShadow = true;
      grp.add(railMesh);
    }
    if (postGeos.length) {
      const postMesh = new THREE.Mesh(mergeGeometries(postGeos), railPostMaterial());
      postGeos.forEach(g => g.dispose());
      postMesh.castShadow = true;
      grp.add(postMesh);
    }
    if (grp.children.length) this.railGroup.add(grp);
  }

  // ---------- trick-gated resource nodes ----------
  /** A node is harvestable once its owning zone is unlocked. */
  isResourceOpen(r) {
    const zone = r.zone ? this.zones.find((z) => z.id === r.zone) : null;
    if (zone) return !!zone.unlocked;
    const c = r.x0 != null ? { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 } : r;
    return this.isZoneUnlockedAt(c.x, c.z);
  }

  /** Is (x, y, z) inside node r's trigger volume? Pure maths — no collision side effects. */
  inResourceVolume(r, x, y, z) {
    if (r.type === 'copper') {
      const dx = x - r.x, dz = z - r.z;
      const out = dx * r.nx + dz * r.nz, lat = -dx * r.nz + dz * r.nx;
      return out >= -0.6 && out <= 2.6 && Math.abs(lat) <= r.w / 2 + 1.2 && y >= r.y - 1.4 && y <= r.y + 1.6;
    }
    if (r.type === 'carbon') {
      return x >= r.x0 - 0.5 && x <= r.x1 + 0.5 && z >= r.z0 - 0.5 && z <= r.z1 + 0.5 && Math.abs(y - r.y) <= 0.8;
    }
    if (r.type === 'resin') {
      const dx = x - r.x, dz = z - r.z;
      const along = r.axis === 'z' ? dz : dx, cross = r.axis === 'z' ? dx : dz;
      return Math.abs(along) <= r.span / 2 + 1.2 && Math.abs(cross) <= r.radius + 1.4 && y >= r.y - 1.5 && y <= r.y + 1.8;
    }
    return false;
  }

  /** Unlocked resource nodes whose trigger volume contains (x, y, z). */
  resourceNodesAt(x, y, z, includeLocked = false) {
    const out = [];
    for (const r of this.resources) {
      if (!this.inResourceVolume(r, x, y, z)) continue;
      if (!includeLocked && !this.isResourceOpen(r)) continue;
      out.push(r);
    }
    return out;
  }

  /** Visual harvest burst on a node (no-op headless / before visuals exist). */
  flashResource(id, k = 1) { this._resourceFx?.flash(id, k); }

  buildOreVisuals() {
    // The excavation art keeps clear of statics, solid scenery and terrain steps (zone locks ignored:
    // the far seams are built while their districts are still gated).
    const blocked = (x, z) => {
      if (!this.inBounds(x, z)) return true;
      const c = this.cellIndexAt(x, z);
      if (c >= 0 && this.occ.has(c) && !this.ore.has(c)) return true;
      return this.terrain?.solidTopAt?.(x, z) > this.baseHeightAt(x, z) + 0.05;
    };
    const built = buildOreVisualsFor(this.ore, (x, z) => this.baseHeightAt(x, z), (i, j) => this.cellCenter(i, j), this.oreGroup, { blocked });
    this.orePits = built.orePits ?? [];
    this.oreRimGrinds = built.oreRimGrinds ?? [];
    this._dirtyRails = true;
    this._resourceFx = buildResourceVisuals(this.resources, (x, z) => this.baseHeightAt(x, z), this.resourceGroup);
  }

  update(dt, stats, fx) {
    this.time += dt;
    this.oreGroup.userData.oreGlow?.update(this.time, this);
    this._resourceFx?.update(this.time, dt, (r) => this.isResourceOpen(r));
    // Only never-collected sites that were blocked at load are placed here; depleted sites never come back.
    for (const [key, pending] of this.scrapPending) {
      if (this.time < pending.readyAt) continue;
      const { type, i, j, rot } = pending.site;
      if (this.placeStatic(type, i, j, rot, pending.remaining)) this.scrapPending.delete(key);
      else pending.readyAt = this.time + SCRAP_RETRY; // a player build is using the space
    }
    this.bakeStatics();
    this.ensureGraph();
    for (let k = this.scrapEffects.length - 1; k >= 0; k--) if (this.scrapEffects[k].update(dt)) {
      const effect = this.scrapEffects.splice(k, 1)[0]; effect.root.removeFromParent(); disposeTree(effect.root);
    }
    for (let k = this.zoneFalls.length - 1; k >= 0; k--) if (this.zoneFalls[k].update(dt)) {
      const effect = this.zoneFalls.splice(k, 1)[0]; effect.root.removeFromParent(); disposeTree(effect.root);
      this.rebuildZoneVisuals();
    }
    for (const p of this.machinePieces) {
      const m = p.machine;
      if (machineUpdate(m, dt, stats)) fx?.craftBurst(p, this.outputBayCenter(p));
      p.def.updateContents?.(p.mesh, m.items ?? []);
      if (p.def.outputZone) updateHallReadout(p.mesh, p.def, m, dt, this.time, stats);
      if (m.kind === 'ship') m.pulse = Math.max(0, (m.pulse ?? 0) - dt * 2);
      const running = m.busy || (m.kind === 'ship' && m.pulse > .05);
      for (const part of p.animations ?? []) {
        const motion = part.userData.machineMotion;
        if (motion.kind === 'rotate') part.rotation[motion.axis] += dt * (running ? motion.speed : motion.idle ?? 0);
        if (motion.kind === 'stroke') part.position[motion.axis] = motion.base + (running ? motion.travel * (.5 + .5 * Math.sin(this.time * motion.speed)) : 0);
        if (motion.kind === 'glow') {
          // `p.guideHighlight = { boost, color? }` is set externally by the guidance system.
          const gh = p.guideHighlight, mat = part.material, boost = gh?.boost > 0 ? gh.boost : 0;
          // Cooking reads hotter as the craft nears completion; a finished drop flashes the whole hall.
          const cook = running && m.recipe ? .35 * (m.progress || 0) : 0;
          mat.emissiveIntensity = motion.idle + (running ? motion.busy * (.8 + .2 * Math.sin(this.time * 9)) + cook : 0) + (m.pulse ?? 0) * .5 + (m.bayPulse ?? 0) * .8 + boost;
          if (boost && gh.color != null) {
            const base = part.userData._baseEmissive ??= mat.emissive.clone();
            mat.emissive.copy(base).lerp(guideTint.set(gh.color), .65);
          } else if (part.userData._baseEmissive) mat.emissive.copy(part.userData._baseEmissive);
        }
        if (motion.kind === 'conveyor') animateConveyor(part, motion, running, dt);
        if (motion.kind === 'chargeRing') animateChargeRing(part, motion, m, dt, p.guideHighlight);
        if (motion.kind === 'rollers' && running) {
          motion.angle += dt * motion.speed; rollerRotation.makeRotationX(motion.angle);
          motion.positions.forEach((pos, k) => part.setMatrixAt(k, rollerMatrix.makeTranslation(...pos).multiply(rollerRotation)));
          part.instanceMatrix.needsUpdate = true;
        }
      }
      if (p.label) this.drawLabel(p);
    }
    for (const p of this.motionPieces) for (const part of p.animations) if (part.userData.machineMotion.kind === 'conveyor') animateConveyor(part, part.userData.machineMotion, true, dt);
    for (const p of this.animatedPieces) if (p.mesh) p.def.animate(p.mesh, this.time);
    this.updateDynamicRails();
  }

  drawLabel(p) {
    const info = machineLabelInfo(p.machine);
    const starve = info.status.starve;
    const key = `${info.inputs.map(i => `${i.item}:${i.have}/${i.need}`).join('|')}|${info.output.item}:${info.output.have}|${info.energy.map(e => Math.floor(e.have)).join(',')}|${info.busy ? Math.floor(info.progress * 30) : -1}|${info.status.text}|${starve?.kind}:${Math.floor(starve?.seconds ?? 0)}|${info.contents?.map(i => `${i.item}:${i.have}`).join(',')}`;
    p.label.draw(key, (g, w, h) => {
      g.fillStyle = 'rgba(22,28,26,.97)'; roundRect(g, 3, 3, w - 6, h - 6, 5); g.fill();
      g.strokeStyle = '#8d8975'; g.lineWidth = 2; g.stroke();
      g.save(); g.beginPath(); g.rect(8, 8, w - 16, 8); g.clip();
      const pattern = g.createPattern(hazardStripes().image, 'repeat');
      g.fillStyle = pattern ?? '#c2aa64'; g.fillRect(8, 8, w - 16, 8); g.restore();
      // Rivets, a stenciled title, and a quiet dark plate keep the recipe readable.
      g.fillStyle = '#acaa91';
      for (const x of [12, w - 12]) for (const y of [25, h - 13]) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
      g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '900 23px Impact, "Arial Narrow", sans-serif';
      g.fillStyle = p.def.color; g.fillText(p.def.name.toUpperCase(), 22, 34, w - 110);
      g.font = '700 15px monospace'; g.textAlign = 'right'; g.fillStyle = info.busy ? '#a8e89b' : '#a4b99f';
      g.fillText(info.busy ? 'RUNNING' : info.contents ? `${info.fill}/${info.cap}` : 'STANDBY', w - 22, 34); g.textAlign = 'left';
      if (info.contents) {
        g.font = '700 22px "Arial Narrow", sans-serif';
        let x = 22, y = 68;
        for (const c of info.contents) {
          const text = `${c.item.toUpperCase()} ${c.have}`, width = g.measureText(text).width + 22;
          if (x > 22 && x + width > w - 22) { x = 22; y += 27; }
          g.fillStyle = new THREE.Color(ITEMS[c.item]?.color ?? 0xe0d4b6).lerp(new THREE.Color(0xf3ead5), .4).getStyle(); g.fillText(text, x, y); x += width;
        }
        if (!info.fill) { g.fillStyle = '#d1d6bf'; g.fillText('EMPTY — READY FOR CARGO', 22, 76, w - 44); }
        g.fillStyle = '#354038'; g.fillRect(22, 153, w - 44, 12);
        g.fillStyle = info.fill >= info.cap ? '#e6ab68' : p.def.color; g.fillRect(22, 153, (w - 44) * info.fill / info.cap, 12);
        g.font = '700 21px "Arial Narrow", sans-serif'; g.fillStyle = '#e0e0c6';
        g.fillText('GRIND: STASH  /  ROLL: GRAB OLDEST', 22, 190, w - 44);
        return;
      }
      const recipe = `${info.inputs.map(i => `${i.item.toUpperCase()} ${i.have}/${i.need}`).join(' + ')} → ${(info.output.item ?? '—').toUpperCase()} ${info.output.have}`;
      g.font = `700 ${info.inputs.length > 1 ? 23 : 26}px "Arial Narrow", sans-serif`;
      g.fillStyle = '#f0e6cf'; g.fillText(recipe, 22, 73, w - 44);
      const bw = (w - 44) / Math.max(1, info.energy.length);
      info.energy.forEach((e, k) => {
        const x = 22 + k * bw, width = bw - 9;
        g.fillStyle = '#36413a'; g.fillRect(x, 103, width, 10);
        g.fillStyle = FLAVORS[e.f]?.color ?? '#c5b588'; g.fillRect(x, 103, width * Math.min(1, e.have / Math.max(1, e.need * 4)), 10);
        g.font = '700 17px "Arial Narrow", sans-serif'; g.fillStyle = '#dbd8c2';
        g.fillText(`${FLAVORS[e.f]?.label ?? e.f.toUpperCase()} ${Math.floor(e.have)}/${e.need}`, x, 128, width);
      });
      g.fillStyle = '#354038'; g.fillRect(22, 153, w - 44, 9);
      if (info.busy) { g.fillStyle = p.def.color; g.fillRect(22, 153, (w - 44) * Math.min(1, info.progress), 9); }
      let status = info.busy ? 'RUNNING' : info.status.text, color = info.busy ? '#a8e89b' : '#b9bdac';
      if (starve) {
        const seconds = `${Math.floor(starve.seconds)}s`;
        if (starve.kind === 'input') { status = `NEEDS ${starve.items.map(it => it.toUpperCase()).join(' + ')} · ${seconds}`; color = '#ff9b88'; }
        if (starve.kind === 'energy') {
          status = `LOW ${info.energy.filter(e => starve.flavors.includes(e.f)).map(e => `${e.f.toUpperCase()} ${Math.floor(e.have)}/${e.need}`).join(' + ')} · ${seconds}`;
          color = '#ffce7a';
        }
        if (starve.kind === 'output') { status = `OUTPUT FULL — PICK UP · ${seconds}`; color = '#ff9b88'; }
      }
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(17, 171, w - 34, 38);
      g.fillStyle = color; g.font = '900 25px "Arial Narrow", sans-serif'; g.fillText(status, 22, 190, w - 44);
    });
  }

  // ---------- ghost line validation ----------
  /** Returns index of first frame that no longer fits the world, or -1 if the whole line is skateable. */
  validateFrames(frames, cand = null) {
    const n = frames.length / FRAME_SIZE;
    for (let k = 0; k < n; k++) {
      const o = k * FRAME_SIZE;
      const flags = frames[o + F.flags];
      // Brief plants/stalls can fall between the usual every-other-frame samples.
      if (k % 2 && !(flags & (FLAG.wall | FLAG.lip))) continue;
      if (flags & FLAG.blend) continue;
      const x = frames[o + F.x], y = frames[o + F.y], z = frames[o + F.z];
      if (cand && !this._nearCand(x, z, cand)) continue;
      const h = this.heightAtWith(x, z, cand, y);
      if (h >= WALL_H) return k;
      if (flags & FLAG.wall) {
        const supported = WALL_SUPPORT_PROBES.some(([dx, dz]) => this.heightAtWith(x + dx, z + dz, cand, y) >= y + WALL_SUPPORT_H);
        if (!supported) return k;
      }
      if (flags & (FLAG.grinding | FLAG.lip)) {
        if (cand) continue;
        const g = this._nearestGrind(x, y, z, 0.8, 0.6, 0.6, flags & FLAG.lip ? 'coping' : null);
        if (!g && (h > y + 0.45 || !this._matchesDepletedScrap(x, y, z, flags))) return k;
      } else if (flags & FLAG.airborne) {
        if (h > y + 0.45) return k;
      } else if (Math.abs(h - y) > 0.4 && (h > y || !this._matchesDepletedScrap(x, y, z, flags))) {
        return k;
      }
    }
    return -1;
  }

  /** Ghosts can replay their recorded contact with a depleted prop, which is absent from the live graph. */
  _matchesDepletedScrap(x, y, z, flags) {
    for (const { ghostSupport } of this.scrapDepleted.values()) {
      if (!ghostSupport) continue;
      const { piece, grinds } = ghostSupport;
      if (!this.zoneAtCell(piece.i, piece.j)?.unlocked) continue;
      if (flags & (FLAG.grinding | FLAG.lip)) {
        for (const { kind, pts } of grinds) {
          if ((flags & FLAG.lip) && kind !== 'coping') continue;
          for (let k = 1; k < pts.length; k++) {
            if (grindContact(pts[k - 1], pts[k], x, y, z, 0.8, 0.6, 0.6)) return true;
          }
        }
      } else {
        const { u, v } = this.toLocal(piece, x, z), { def, y0 } = piece;
        if (u >= 0 && u <= def.fw * CELL && v >= 0 && v <= def.fd * CELL && Math.abs(y0 + def.height(u, v) - y) <= 0.4) return true;
      }
    }
    return false;
  }

  _nearCand(x, z, cand) {
    const aabb = cand._aabb ?? obbAABB(makeOBB(cand.type, cand.cx, cand.cz, pieceYaw(cand)), 0.15);
    return x >= aabb.minX && x <= aabb.maxX && z >= aabb.minZ && z <= aabb.maxZ;
  }

  // ---------- persistence ----------
  serialize() {
    const scrap = {};
    for (const p of this.pieces.values()) if (p.def.scrapCapacity && p.scrapRemaining < p.def.scrapCapacity) {
      scrap[scrapSiteKey(p)] = { remaining: p.scrapRemaining };
    }
    for (const [key, pending] of this.scrapPending) scrap[key] = { remaining: pending.remaining };
    for (const key of this.scrapDepleted.keys()) scrap[key] = { depleted: true };
    return {
      mapVersion: MAP_VERSION,
      scrap,
      ore: [...this.ore],
      zones: this.zones.map(z => ({ id: z.id, unlocked: z.unlocked })),
      pieces: [...this.pieces.values()].filter(p => !p.static).map((p) => {
        const machine = p.machine ? JSON.parse(JSON.stringify({ ...p.machine, recipe: undefined })) : undefined;
        if (p.type === 'rail' && p.pts?.length) {
          return {
            id: p.id, type: 'rail', free: true,
            pts: p.pts.map((pt) => [pt.x, pt.y, pt.z]),
          };
        }
        if (p.free) {
          return {
            id: p.id, type: p.type, free: true,
            cx: p.cx, cz: p.cz, y0: p.y0 ?? 0, yaw: p.yaw ?? 0,
            i: p.i, j: p.j, rot: p.rot,
            machine,
          };
        }
        return {
          id: p.id, type: p.type, i: p.i, j: p.j, rot: p.rot, axis: p.axis, links: [...p.links],
          y0: p.y0 || undefined,
          machine,
        };
      }),
    };
  }

  load(data) {
    const savedScrap = data.scrap ?? {};
    this.resetMap(data.zones, savedScrap, true);
    // Saves from the old 128 m indoor yard: shift the old Loading Dock onto the Harbor Plaza
    // (same relative starter layout), re-seat heights on the new terrain, and re-seed the ore.
    const legacy = (data.mapVersion ?? 1) < MAP_VERSION;
    if (data.ore && !legacy) this.ore = new Map(data.ore.map(c => Array.isArray(c) ? c : [c, 'ore']));
    this.buildOreVisuals();
    const pieces = legacy ? (data.pieces ?? []).map(migrateLegacyPiece) : (data.pieces ?? []);
    const dropped = [], retry = [];
    for (const s of pieces) {
      let machine;
      if (s.machine) {
        machine = createMachineState(s.machine.kind);
        Object.assign(machine, s.machine);
        if (machine.kind !== 'ship' && machine.kind !== 'stash') machine.recipe = createMachineState(s.machine.kind).recipe;
        normalizeMachine(machine);
      }
      if (s.type === 'rail' && Array.isArray(s.pts) && s.pts.length >= 2) {
        this.placeFreeRail(s.pts, { id: s.id, silent: true });
        continue;
      }
      // saved pieces were legal when saved (incl. the starter kit seeded across still-locked districts): reload them
      // past the locked-zone test (ignoreLock), keeping every other fit check
      if (s.free && Number.isFinite(s.cx) && Number.isFinite(s.cz)) {
        if (!this.placeFree(s.type, s.cx, s.cz, s.yaw ?? 0, { id: s.id, y0: s.y0, machine, silent: true, ignoreLock: true })) retry.push({ s, machine });
        continue;
      }
      const p = this.place(s.type, s.i, s.j, s.rot, { id: s.id, axis: s.axis, y0: s.y0, machine, silent: true, ignoreLock: true });
      if (p) p._links = s.links;
      else retry.push({ s, machine });
    }
    for (const p of MAP.scrapPiles) this._restoreScrapSite(p, savedScrap);
    // Second pass, after every piece that still fits and the scrap sites are down: a piece whose footprint grew since
    // the save (e.g. a resized hall) tries the nearest spots within 4 cells, on a freshly computed foundation, so it
    // can't bump a neighbour that loads later. Grid rail tiles aren't moved.
    for (const { s, machine } of retry) {
      let p = null;
      if (s.type !== 'rail' && PIECES[s.type]) {
        for (const [di, dj] of NUDGES) {
          p = s.free
            ? this.placeFree(s.type, s.cx + di * CELL, s.cz + dj * CELL, s.yaw ?? 0, { id: s.id, machine, silent: true, ignoreLock: true })
            : this.place(s.type, s.i + di, s.j + dj, s.rot, { id: s.id, axis: s.axis, machine, silent: true, ignoreLock: true });
          if (p) break;
        }
      }
      if (!p) dropped.push(s.type);
    }
    if (dropped.length) console.warn('[GW load] pieces that no longer fit were dropped:', dropped);
    this.loadDropped = dropped;
    for (const p of this.pieces.values()) {
      if (p._links) { for (const l of p._links) { const q = this.pieces.get(l); if (p.type === 'rail' && q?.type === 'rail') this.linkRails(p, q); } delete p._links; }
    }
    this._dirtyRails = true;
    this.emitChange();
  }
}

const MAP_VERSION = 2;
/** Load-time fallback offsets (cells) for saved pieces that no longer fit, nearest first. */
const NUDGES = [];
for (let r = 1; r <= 4; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) if (Math.max(Math.abs(di), Math.abs(dj)) === r) NUDGES.push([di, dj]);
NUDGES.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/**
 * Top of a piece's solid boxes at footprint coords (u, v), or -Infinity. Boxes with `bottom` are raised slabs
 * (sign boards over a track): with a feet height `y` they act like terrain overhangs (floor when the feet are near
 * the top, wall when the body would be inside the slab, ignored underneath); `y === undefined` (plain ground probe)
 * ignores them, `y === null` (build check) counts them.
 */
function solidTop(solids, u, v, y) {
  let top = -Infinity;
  for (const b of solids) {
    if (u < b.u0 || u > b.u1 || v < b.v0 || v > b.v1 || b.top <= top) continue;
    if (b.bottom > 0 && y !== null && (y === undefined || !(y >= b.top - OVERHANG_REACH || y + OVERHANG_BODY > b.bottom))) continue;
    top = b.top;
  }
  return top;
}
const _solidReach = new WeakMap();
/** How far (m) a piece's solid boxes stick out past its footprint (pads its spatial-hash AABB). */
function solidReach(def) {
  if (!def?.solids) return 0;
  let r = _solidReach.get(def);
  if (r === undefined) {
    const W = def.fw * CELL, D = def.fd * CELL;
    r = Math.max(0, ...def.solids.flatMap(b => [-b.u0, b.u1 - W, -b.v0, b.v1 - D]));
    _solidReach.set(def, r);
  }
  return r;
}
const LEGACY_DI = 50, LEGACY_DJ = 87;  // old dock (i0 20, j0 24) → harbor starter (70, 111)
function migrateLegacyPiece(s) {
  const dx = LEGACY_DI * CELL, dz = LEGACY_DJ * CELL;
  const out = { ...s, y0: undefined };
  if (Array.isArray(s.pts)) out.pts = s.pts.map(([x, , z]) => ({ x: x + dx, z: z + dz }));
  if (Number.isFinite(s.cx)) { out.cx = s.cx + dx; out.cz = s.cz + dz; }
  if (Number.isInteger(s.i)) { out.i = s.i + LEGACY_DI; out.j = s.j + LEGACY_DJ; }
  return out;
}

export function disposeTree(o) {
  const materials = new Set();
  o.traverse((c) => {
    if ((c.isMesh || c.isLine || c.isPoints) && (!c.userData.isOutline || c.userData.ownedGeometry)) c.geometry?.dispose?.();
    if (c.isInstancedMesh) c.dispose();
    if (c.userData.ownedMaterial) materials.add(c.material);
    if (c.name === 'marquee') c.traverse((q) => { if (!q.material?.userData?.shared) q.material?.map?.dispose?.(); });
  });
  for (const m of materials) m?.dispose?.();
}
