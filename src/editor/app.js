// GRINDWORKS Level Designer Console (editor.html). Dev tool: inspect, place, move, rotate, duplicate, delete and save the
// permanent level placements in src/world/level-layout.json, rendered with the game's own renderer, environment, terrain,
// kit art, post-process and world (statics are real world pieces, so collision + grind lines are live).
//
// Live model: the editor mutates the LEVEL arrays in place (they are the very arrays terrain.js / map.js export), then
// re-derives what depends on them: kit art instances, skate furniture (benches / wing ledges), terrain scenery collision
// + grind lines, world statics and the rail graph. Only the planter / ring-pylon plinths baked into the terrain
// heightfield need a "rebake" (a seamless reload that re-imports the game with the draft layout).
import * as THREE from 'three';
import { LEVEL, LEVEL_BUNDLED } from '../world/levelLayout.js';
import { buildEnvironment, applyRenderSettings, loadHarborKit, placeKitAsset, kitPoseMatrix, buildSkateFurnitureMesh } from '../render/environment.js';
import { createPostPipeline } from '../render/postprocess.js';
import { QualityController } from '../render/quality.js';
import { FX } from '../render/fx.js';
import { createSkater, applyPose, loadRiderAsset, loadSkaterAnims } from '../render/skaterModel.js';
import * as Gfx from '../game/graphics.js';
import { Actor } from '../game/actor.js';
import { Skater } from '../game/skater.js';
import { Input } from '../input.js';
import { World } from '../world/world.js';
import { MAP, zoneIdAtCell } from '../world/map.js';
import { PIECES, buildPieceMesh } from '../world/pieces.js';
import { pieceYaw } from '../world/snap.js';
import { getTerrain, rebuildSkateFurniture, kioskGround, LAYOUT, PLANTER_HX, WATER_Y } from '../world/terrain.js';
import { CELL, HALF_W, HALF_H, GRID_W, GRID_H } from '../config.js';
import { buildResourceVisuals } from '../world/pieces/ore.js';
import { formatLayout, validateLayout, cleanNum, SCENERY_LISTS, STATIC_LISTS, FEATURE_LISTS, KICKER_HIGH, STARTER_TYPES } from './layoutSchema.js';
import { SCENERY_KINDS, STATIC_KINDS, PALETTE_GROUPS, DISTRICTS, SNAP_MODES, STARTER_COLOR } from './catalog.js';
import { FEATURE_KINDS, featureKind, featurePose, featureBox, featureMoveTo, featureTranslate, featureRotate, featureSize, featureResize, featureTemplate, takenIds } from './features.js';
import { DRAFT_KEY, BASE_KEY, STATE_KEY, CAM_KEY } from './keys.js';

const DEV = !!import.meta.env?.DEV;
const SCENERY_LIST_NAMES = Object.keys(SCENERY_LISTS);
const ALL_ZONES_OPEN = Object.fromEntries(MAP.zones.map((z) => [z.id, true]));
const EDITABLE_KIT = new Set(Object.values(SCENERY_KINDS).map((k) => k.kit));
const UNDO_MAX = 80;
const DEG = 180 / Math.PI;
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 2) => (Number.isFinite(v) ? (+v.toFixed(d)).toString() : '—');
// Lists by edit model: scenery (free kit art, world m + ry), grid (cells i, j + rot: statics, scrapPiles and the starter
// skate kit) and features (ore pits, terrain kickers, resource nodes: per-kind data math in features.js).
const GRID_LISTS = [...STATIC_LISTS, 'starter'];
const isScen = (list) => list in SCENERY_LISTS;
const isGrid = (list) => GRID_LISTS.includes(list);
const isFeat = (list) => FEATURE_LISTS.includes(list) && list !== 'starter';
const listArr = (list) => (isScen(list) ? LEVEL.scenery[list] : LEVEL[list]);
const entryOf = (ref) => (ref ? listArr(ref.list)?.[ref.index] : undefined);
const sameRef = (a, b) => !!a && !!b && a.list === b.list && a.index === b.index;
const clone = (o) => JSON.parse(JSON.stringify(o));
const wrapAngle = (a) => { a = Math.atan2(Math.sin(a), Math.cos(a)); return Math.abs(a + Math.PI) < 1e-9 ? Math.PI : a; };
const staticName = (type) => PIECES[type]?.name ?? type;
/** Palette spec of a placed entry: scenery { list }, statics { type }, starter / resources { list, type }, ore / kickers { list }. */
const specOfRef = (ref) => {
  const e = entryOf(ref);
  if (isScen(ref.list) || ref.list === 'ore' || ref.list === 'kickers') return { list: ref.list };
  if (STATIC_LISTS.includes(ref.list)) return { type: e?.type };
  return { list: ref.list, type: e?.type };
};
const specKey = (s) => `${s?.list ?? ''}|${s?.type ?? ''}`;
const featSpecKind = (s) => FEATURE_KINDS[s.list === 'resources' ? s.type : s.list];
const specLabel = (s) => (s.list in SCENERY_KINDS ? SCENERY_KINDS[s.list].label : isFeat(s.list) ? featSpecKind(s)?.label ?? s.list : staticName(s.type));
const specColor = (s) => (s.list in SCENERY_KINDS ? SCENERY_KINDS[s.list].color : s.list === 'starter' ? STARTER_COLOR
  : isFeat(s.list) ? featSpecKind(s)?.color ?? '#fff' : STATIC_KINDS[s.type]?.color ?? '#ff7a4d');
const kindLabel = (ref) => specLabel(specOfRef(ref));
const kindColor = (ref) => specColor(specOfRef(ref));
/** applyLive scope touched by edits to a list. */
const scopeOf = (list) => (isScen(list) ? { scenery: true } : STATIC_LISTS.includes(list) ? { statics: true } : { [list]: true });
const ALL_SCOPE = { scenery: true, statics: true, starter: true, ore: true, resources: true, kickers: true };

export async function startEditor() {
  const ed = new Editor();
  window.editor = ed;
  await ed.ready;
  return ed;
}

class Editor {
  constructor() {
    this.restored = readState();
    this.snap = SNAP_MODES.some((m) => m.id === this.restored.snap) ? this.restored.snap : 'rail';
    this.autoY = this.restored.autoY ?? true;
    this.overlays = { footprints: true, collision: false, grinds: false, ...(this.restored.overlays ?? {}) };
    this.undoStack = this.restored.undo ?? [];
    this.redoStack = this.restored.redo ?? [];
    this.sel = null;
    this.hover = null;
    this.tool = null;          // { list, type? } armed palette entry
    this.toolRy = 0;           // scenery placement yaw
    this.toolRot = 0;          // static placement rot
    this.mode = 'edit';
    this.items = [];           // pickable records { ref, pose, box, mat, inv }
    this.cursor = null;        // ground hit under the mouse { x, y, z }
    this.drag = null;
    this.filter = '';
    this.savedText = sessionStorage.getItem(BASE_KEY) ?? formatLayout(LEVEL_BUNDLED);
    this.bakedPlinthSig = plinthSig(LEVEL);
    this.ready = this.init();
  }

  // ======================================================================================== setup
  async init() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    $('#app').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 2400);
    this.post = createPostPipeline(this.renderer, this.scene, this.camera);
    applyRenderSettings(this.renderer, this.post.bloom);
    this.env = buildEnvironment(this.scene);
    this.env.setWeather?.('clear');
    this.fx = new FX(this.scene);
    this.quality = new QualityController({ renderer: this.renderer, post: this.post, env: this.env, fx: this.fx, scene: this.scene });
    this.quality.apply(Gfx.presetGraphics('high'));
    this.terrain = getTerrain();
    this.world = new World(this.scene);
    // Editor: statics keep their own meshes (no merge bake) so single placements can be lifted / re-placed live.
    this.world.bakeStatics = () => {};
    this.world.resetMap(ALL_ZONES_OPEN);
    this.indexStatics();
    // the skate-only starter kit, seeded exactly like a new game (main.js seed -> world.placeStarter)
    this.starterPieces = [];
    this.starterByKey = new Map();
    this.placeStarter();
    // baked heightfield plinths of the editable planters / ring pylons (used to find the bare ground under them)
    this.bakedPlinths = LAYOUT.PLINTHS.filter((p) => p.id.startsWith('planter') || p.id.startsWith('ringPylon'));

    // editor-owned scene layers
    this.kitGroup = new THREE.Group(); this.kitGroup.name = 'editor:kit'; this.scene.add(this.kitGroup);
    this.overlayGroup = new THREE.Group(); this.overlayGroup.name = 'editor:overlays'; this.scene.add(this.overlayGroup);
    this.kitMeshes = {};
    this.kitBoxes = {};
    this.staticBoxes = new Map();
    this.furniture = this.scene.getObjectByName('skateFurniture') ?? null;

    this.initCamera();
    this.buildUi();
    this.bindInput();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pagehide', () => this.persist());

    // the kit streams in: take over the editable kit art from the environment's instanced meshes
    this.kit = await loadHarborKit();
    if (this.kit) {
      const kitRoot = this.scene.getObjectByName('harborKit');
      for (const m of [...(kitRoot?.children ?? [])]) {
        const name = m.name.replace(/^kit:/, '').replace(/:glow$/, '');
        if (m.isInstancedMesh && EDITABLE_KIT.has(name)) m.removeFromParent();
      }
      for (const [list, k] of Object.entries(SCENERY_KINDS)) {
        const box = new THREE.Box3();
        for (const { geo } of this.kit.get(k.kit) ?? []) { geo.computeBoundingBox(); box.union(geo.boundingBox); }
        if (!box.isEmpty()) this.kitBoxes[list] = box;
      }
    }
    this.rebuildKit();
    this.rebuildFurniture();
    this.refreshItems();
    this.rebuildOverlays();
    this.applyOverlayToggles();
    if (this.restored.sel && entryOf(this.restored.sel)) this.select(this.restored.sel, { frame: false });
    this.refreshUi();
    this._last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
    $('#ed-boot')?.classList.add('gone');
    setTimeout(() => $('#ed-boot')?.remove(), 700);
    if (this.restored.toast) this.toast(this.restored.toast.text, this.restored.toast.kind, 5000);
    if (this.restored.mode === 'skate') this.enterSkate(this.restored.skateAt);
    this.persist();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.quality.applyResolution();
  }

  // ======================================================================================== statics <-> world pieces
  indexStatics() {
    this.pieceByKey = new Map();
    for (const p of this.world.pieces.values()) if (p.static && !p.scenery) this.pieceByKey.set(`${p.type}:${p.i}:${p.j}:${p.rot}`, p);
    // world.update() would retry blocked scrap sites forever; in the editor a blocked site is simply reported
    this.world.scrapPending.clear();
  }
  /** Incremental statics rebuild: remove pieces no longer in the layout, place the new / moved ones. */
  syncStatics() {
    const want = new Map();
    for (const list of STATIC_LISTS) for (const e of LEVEL[list]) want.set(`${e.type}:${e.i}:${e.j}:${e.rot}`, e);
    for (const [key, p] of this.pieceByKey) if (!want.has(key)) this.world._remove(p.id, true, true);
    this.indexStatics();
    for (const [key, e] of want) if (!this.pieceByKey.has(key)) this.world.placeStatic(e.type, e.i, e.j, e.rot);
    this.indexStatics();
  }
  pieceOf(ref) {
    const e = entryOf(ref);
    if (!e) return null;
    if (ref.list === 'starter') return this.starterByKey.get(`${e.type}:${e.i}:${e.j}`) ?? null;
    return this.pieceByKey.get(`${e.type}:${e.i}:${e.j}:${e.rot}`) ?? null;
  }
  blockedStatics() {
    const out = [];
    for (const list of GRID_LISTS) LEVEL[list].forEach((e, index) => { if (!this.pieceOf({ list, index })) out.push({ list, index }); });
    return out;
  }

  // ======================================================================================== starter kit / ore / resources
  /** Lift every starter piece out of the world (they are re-seeded as a set: rails link into runs). */
  clearStarter() {
    for (const p of this.starterPieces) if (this.world.pieces.has(p.id)) this.world._remove(p.id, true, true);
    this.starterPieces = [];
    this.starterByKey = new Map();
  }
  placeStarter() {
    this.starterPieces = this.world.placeStarter(LEVEL.starter);
    this.starterByKey = new Map(this.starterPieces.map((p) => [`${p.type}:${p.i}:${p.j}`, p]));
  }
  /** Re-seed the ore cells from LEVEL.ore and rebuild the pits (mesh, stencil cut, rim grinds, barriers, glow). */
  rebuildOre() {
    const w = this.world;
    w.ore.clear();
    for (const seam of LEVEL.ore) {
      const [i0, j0, i1, j1] = seam.rect;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (w.inGrid(i, j)) w.ore.set(w.idx(i, j), seam.type);
    }
    w.buildOreVisuals();   // also rebuilds the resource nodes from w.resources
  }
  rebuildResources() {
    const w = this.world;
    w.resources = LEVEL.resources.map((r) => ({ ...r }));
    w._resourceFx = buildResourceVisuals(w.resources, (x, z) => w.baseHeightAt(x, z), w.resourceGroup);
  }
  /** Live rebuild of the world-owned layers for a scope (statics -> ore -> starter, the game's own seeding order). */
  rebuildWorldLayers(scope) {
    const ore = scope.ore || scope.statics, grid = ore || scope.starter;
    if (grid) this.clearStarter();
    if (scope.statics) this.syncStatics();
    if (scope.resources) this.world.resources = LEVEL.resources.map((r) => ({ ...r }));
    if (ore) this.rebuildOre();
    else if (scope.resources) this.rebuildResources();
    if (grid) this.placeStarter();
  }
  staticBox(type) {
    if (!this.staticBoxes.has(type)) {
      const box = new THREE.Box3();
      try {
        const m = buildPieceMesh(type);
        m.updateMatrixWorld(true);
        box.setFromObject(m);
      } catch { /* fall through to the footprint */ }
      const d = PIECES[type];
      const hw = (d?.fw ?? 1) * CELL / 2, hd = (d?.fd ?? 1) * CELL / 2;
      if (box.isEmpty()) box.set(new THREE.Vector3(-hw, 0, -hd), new THREE.Vector3(hw, 2, hd));
      box.min.x = Math.min(box.min.x, -hw); box.max.x = Math.max(box.max.x, hw);
      box.min.z = Math.min(box.min.z, -hd); box.max.z = Math.max(box.max.z, hd);
      box.min.y = Math.max(box.min.y, -0.5);
      this.staticBoxes.set(type, box);
    }
    return this.staticBoxes.get(type);
  }
  /**
   * Corner cell (i, j) of a static / starter footprint centred nearest (x, z), honouring the active snap step: the
   * footprint's world min corner snaps to the step (2 m = whole cells, 1 m = cell edges + straight-rail centres,
   * 0.5 m / 0.25 m sub-cell, Free = cm) and converts back to (possibly fractional) cells.
   */
  cellFor(type, rot, x, z) {
    const { W, D } = this.world.dims(type, rot);
    const s = this.snapXZ(x - (W * CELL) / 2, z - (D * CELL) / 2);
    return this.clampCell(type, rot, (s.x + HALF_W) / CELL, (s.z + HALF_H) / CELL);
  }
  clampCell(type, rot, i, j) {
    const { W, D } = this.world.dims(type, rot);
    return { i: cleanNum(THREE.MathUtils.clamp(i, 0, GRID_W - W)), j: cleanNum(THREE.MathUtils.clamp(j, 0, GRID_H - D)) };
  }
  /** Active snap step in metres (0 = Free). */
  snapStep() { return SNAP_MODES.find((m) => m.id === this.snap)?.step ?? 0; }
  /** Arrow-key nudge distance (m): the snap step (Free: 0.25 m); Shift = fine 0.25 m (0.1 m at <= 0.25 m steps). */
  nudgeStep(fine) {
    const step = this.snapStep();
    return fine ? (step > 0.25 ? 0.25 : 0.1) : (step || 0.25);
  }
  staticPose(type, i, j, rot) {
    const c = this.world.pieceCenter(type, i, j, rot), yaw = (rot * Math.PI) / 2;
    const ev = this.world.evaluatePlacement(type, c.x, c.z, yaw, { ignoreZones: true, ignoreSlope: true });
    return { x: c.x, y: ev.y0 ?? 0, z: c.z, ry: yaw, s: 1 };
  }

  // ======================================================================================== item geometry
  /** Bare ground at (x, z): terrain without the editable plinths baked under planters / ring pylons. */
  groundAt(x, z) {
    let h = this.terrain.heightAt(x, z);
    for (const p of this.bakedPlinths) if (x >= p.x0 && x < p.x1 && z >= p.z0 && z < p.z1) h -= p.h;
    return h;
  }
  poseOf(ref) {
    const e = entryOf(ref);
    if (!e) return null;
    if (isScen(ref.list)) {
      const y = SCENERY_KINDS[ref.list].autoY ? kioskGround(this.terrain, e) : e.y;
      return { x: e.x, y, z: e.z, ry: e.ry ?? 0, s: e.s ?? 1 };
    }
    if (isFeat(ref.list)) return featurePose(ref.list, e, (x, z) => this.groundAt(x, z));
    const p = this.pieceOf(ref);
    if (p) return { x: p.cx, y: p.y0, z: p.cz, ry: pieceYaw(p), s: 1 };
    return this.staticPose(e.type, e.i, e.j, e.rot);
  }
  boxOf(ref) {
    const e = entryOf(ref);
    if (isFeat(ref.list)) { const [a, b] = featureBox(ref.list, e); return new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b)); }
    if (!isScen(ref.list)) return this.staticBox(e.type);
    const f = SCENERY_KINDS[ref.list].fallback;
    const box = this.kitBoxes[ref.list]?.clone() ?? new THREE.Box3(new THREE.Vector3(f.x0, f.y0, f.z0), new THREE.Vector3(f.x1, f.y1, f.z1));
    if (ref.list === 'planters' && e.wings) {
      box.min.x = Math.min(box.min.x, -(PLANTER_HX + (e.wings[0] || 0)));
      box.max.x = Math.max(box.max.x, PLANTER_HX + (e.wings[1] || 0));
    }
    box.min.y = Math.max(box.min.y, -0.3);
    return box;
  }
  matrixOf(pose, m = new THREE.Matrix4()) {
    return m.compose(new THREE.Vector3(pose.x, pose.y, pose.z), new THREE.Quaternion().setFromAxisAngle(_up, pose.ry), new THREE.Vector3(pose.s, pose.s, pose.s));
  }
  allRefs() {
    const out = [];
    for (const list of SCENERY_LIST_NAMES) LEVEL.scenery[list].forEach((_, index) => out.push({ list, index }));
    for (const list of GRID_LISTS) LEVEL[list].forEach((_, index) => out.push({ list, index }));
    for (const list of ['ore', 'kickers', 'resources']) LEVEL[list].forEach((_, index) => out.push({ list, index }));
    return out;
  }
  makeItem(ref) {
    const pose = this.poseOf(ref), box = this.boxOf(ref), mat = this.matrixOf(pose);
    return { ref, pose, box, mat, inv: mat.clone().invert(), blocked: isGrid(ref.list) && !this.pieceOf(ref) };
  }
  refreshItems() { this.items = this.allRefs().map((ref) => this.makeItem(ref)); }
  itemOf(ref) { return this.items.find((it) => sameRef(it.ref, ref)); }

  // ======================================================================================== kit art + furniture
  scenePoses(list) {
    return LEVEL.scenery[list].map((e) => (SCENERY_KINDS[list].autoY ? { ...e, y: kioskGround(this.terrain, e) } : e));
  }
  rebuildKit(lists = SCENERY_LIST_NAMES) {
    if (!this.kit) return;
    for (const list of lists) {
      for (const m of this.kitMeshes[list] ?? []) { m.removeFromParent(); m.dispose(); }
      this.kitMeshes[list] = placeKitAsset(this.kitGroup, this.kit, SCENERY_KINDS[list].kit, this.scenePoses(list), { shadows: true });
      for (const m of this.kitMeshes[list]) m.frustumCulled = false;
    }
  }
  /** Fast path while dragging: move one kit instance without re-instancing. */
  moveKitInstance(ref) {
    const pose = this.poseOf(ref);
    for (const m of this.kitMeshes[ref.list] ?? []) {
      if (ref.index < m.count) { m.setMatrixAt(ref.index, kitPoseMatrix({ ...pose })); m.instanceMatrix.needsUpdate = true; }
    }
  }
  rebuildFurniture() {
    rebuildSkateFurniture();
    if (this.furniture) { this.furniture.removeFromParent(); this.furniture.geometry?.dispose(); }
    this.furniture = buildSkateFurnitureMesh();
    if (this.furniture) this.scene.add(this.furniture);
  }

  // ======================================================================================== live rebuild
  /** Re-derive everything that depends on the layout. scope: { scenery, statics } (both by default). */
  applyLive(scope = ALL_SCOPE) {
    const t0 = performance.now();
    if (scope.scenery) {
      this.rebuildKit();
      this.terrain._buildScenery();              // collision solids, roof overhangs, scenery grind lines
    }
    if (scope.scenery || scope.kickers) this.rebuildFurniture();   // benches / wing ledges + kicker skins & steel lips
    this.rebuildWorldLayers(scope);
    this.world._dirtyRails = true;
    this.world.ensureGraph();
    this.refreshItems();
    this.rebuildOverlays();
    this.refreshUi();
    this.persist();
    this.lastRebuildMs = performance.now() - t0;
  }
  snapshot() { return JSON.stringify(LEVEL); }
  /** Replace the whole layout in place (the arrays stay the ones terrain.js / map.js hold). */
  replaceLayout(src) {
    LEVEL.version = src.version ?? 1;
    if (src.about != null) LEVEL.about = src.about;
    // optional scenery lists missing from an older layout (curbStops) keep the bundled ones
    for (const list of SCENERY_LIST_NAMES) { const a = LEVEL.scenery[list]; a.length = 0; a.push(...clone(src.scenery?.[list] ?? LEVEL_BUNDLED.scenery?.[list] ?? [])); }
    for (const list of STATIC_LISTS) { const a = LEVEL[list]; a.length = 0; a.push(...clone(src[list] ?? [])); }
    // feature lists: a layout from before they moved into the JSON keeps the bundled ones
    for (const list of FEATURE_LISTS) { const a = LEVEL[list]; a.length = 0; a.push(...clone(src[list] ?? LEVEL_BUNDLED[list] ?? [])); }
  }
  /** Run a mutation as one undoable step. */
  commit(label, fn, scope) {
    const before = this.snapshot();
    const result = fn();
    if (result === false) return false;
    if (this.snapshot() === before) { this.refreshUi(); return false; }
    this.pushUndo(before, label);
    this.applyLive(scope);
    return true;
  }
  pushUndo(before, label) {
    this.undoStack.push({ text: before, label });
    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo() {
    const step = this.undoStack.pop();
    if (!step) return this.toast('Nothing to undo', 'warn');
    this.redoStack.push({ text: this.snapshot(), label: step.label });
    this.replaceLayout(JSON.parse(step.text));
    this.validateSelection();
    this.applyLive();
    this.toast(`Undo · ${step.label}`);
  }
  redo() {
    const step = this.redoStack.pop();
    if (!step) return this.toast('Nothing to redo', 'warn');
    this.undoStack.push({ text: this.snapshot(), label: step.label });
    this.replaceLayout(JSON.parse(step.text));
    this.validateSelection();
    this.applyLive();
    this.toast(`Redo · ${step.label}`);
  }
  validateSelection() { if (this.sel && !entryOf(this.sel)) this.sel = null; }

  // ======================================================================================== overlays
  rebuildOverlays() {
    for (const ch of [...this.overlayGroup.children]) { ch.removeFromParent(); ch.geometry?.dispose(); }
    if (this.overlays.footprints) this.overlayGroup.add(this.boxesLines(this.items.filter((it) => !sameRef(it.ref, this.sel)), { opacity: 0.55, flat: true }));
    if (this.overlays.collision) this.overlayGroup.add(this.collisionLines());
    if (this.sel) {
      const it = this.itemOf(this.sel);
      if (it) {
        this.overlayGroup.add(this.boxesLines([it], { color: it.blocked ? '#ff4d5e' : '#36e2ff', onTop: true }));
        this.overlayGroup.add(this.axesLines(it));
      }
    }
    if (this.hover && !sameRef(this.hover, this.sel)) {
      const it = this.itemOf(this.hover);
      if (it) this.overlayGroup.add(this.boxesLines([it], { color: '#ffffff', onTop: true, opacity: 0.75 }));
    }
    if (this.overlays.grinds) this.world.rebuildGrindOverlay();
  }
  boxesLines(items, { color = null, opacity = 1, onTop = false, flat = false } = {}) {
    const pos = [], col = [], c = new THREE.Color(), v = new THREE.Vector3();
    for (const it of items) {
      c.set(color ?? (it.blocked ? '#ff4d5e' : kindColor(it.ref)));
      const { min: a, max: b } = it.box;
      const y0 = Math.max(a.y, 0) + 0.06, y1 = flat ? y0 : b.y;
      const P = [[a.x, y0, a.z], [b.x, y0, a.z], [b.x, y0, b.z], [a.x, y0, b.z], [a.x, y1, a.z], [b.x, y1, a.z], [b.x, y1, b.z], [a.x, y1, b.z]]
        .map((p) => v.set(...p).applyMatrix4(it.mat).toArray());
      const E = flat ? [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]] : [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      if (flat) E.length = 4;
      for (const [i, j] of E) { pos.push(...P[i], ...P[j]); col.push(c.r, c.g, c.b, c.r, c.g, c.b); }
    }
    return lineMesh(pos, col, { opacity, onTop });
  }
  axesLines(it) {
    const pos = [], col = [], v = new THREE.Vector3();
    const s = it.pose.s, len = Math.max(2.5, (it.box.max.z - it.box.min.z) * 0.6) / s, y = 0.25 / s;
    const add = (p, q, hex) => { const c = new THREE.Color(hex); pos.push(...v.set(...p).applyMatrix4(it.mat).toArray(), ...v.set(...q).applyMatrix4(it.mat).toArray()); col.push(c.r, c.g, c.b, c.r, c.g, c.b); };
    add([0, y, 0], [len * 0.6, y, 0], '#ff4d5e');                      // local +X
    add([0, y, 0], [0, y, len], '#3ae8b0');                            // local +Z (facing)
    add([0, y, len], [-0.5, y, len - 0.8], '#3ae8b0'); add([0, y, len], [0.5, y, len - 0.8], '#3ae8b0');
    add([0, y, 0], [0, y + 3 / s, 0], '#36e2ff');
    const r = Math.max(it.box.max.x - it.box.min.x, it.box.max.z - it.box.min.z) * 0.62;
    for (let k = 0; k < 48; k++) {
      const a0 = (k / 48) * Math.PI * 2, a1 = ((k + 1) / 48) * Math.PI * 2;
      add([Math.cos(a0) * r, y, Math.sin(a0) * r], [Math.cos(a1) * r, y, Math.sin(a1) * r], '#36e2ff');
    }
    return lineMesh(pos, col, { onTop: true, opacity: 0.9 });
  }
  collisionLines() {
    const pos = [], col = [], cS = new THREE.Color('#ff5a6e'), cO = new THREE.Color('#ffb347');
    const box = (sd, y0, y1, c) => {
      const ex = [sd.ux * sd.hu, sd.uz * sd.hu], ez = [-sd.uz * sd.hv, sd.ux * sd.hv];
      const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [sd.cx + ex[0] * a + ez[0] * b, sd.cz + ex[1] * a + ez[1] * b]);
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = P[k], [x1, z1] = P[(k + 1) % 4];
        pos.push(x0, y1, z0, x1, y1, z1, x0, y0, z0, x1, y0, z1, x0, y0, z0, x0, y1, z0);
        for (let n = 0; n < 6; n++) col.push(c.r, c.g, c.b);
      }
    };
    const near = (sd) => Math.abs(sd.cx - this.cam.target.x) < 140 && Math.abs(sd.cz - this.cam.target.z) < 140;
    for (const sd of this.terrain.solids) if (near(sd)) box(sd, this.terrain.heightAt(sd.cx, sd.cz), sd.top, cS);
    for (const sd of this.terrain.overhangs) if (near(sd)) box(sd, sd.top - sd.thick, sd.top, cO);
    return lineMesh(pos, col, { opacity: 0.8 });
  }
  applyOverlayToggles() {
    this.world.setGrindOverlay(!!this.overlays.grinds, { bold: true });
    this.rebuildOverlays();
    this.refreshUi();
  }

  // ======================================================================================== ghost (place / move preview)
  ghostFor(spec, box = null) {
    const key = isFeat(spec.list) ? `f:${specKey(spec)}:${box ? [...box.min.toArray(), ...box.max.toArray()].map((v) => v.toFixed(2)).join(',') : ''}`
      : spec.list in SCENERY_KINDS ? `s:${spec.list}` : `t:${spec.type}`;
    if (this.ghost?.key === key) return this.ghost;
    this.clearGhost();
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x3ae8b0, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false });
    if (isFeat(spec.list)) {
      const b = box ?? new THREE.Box3(new THREE.Vector3(-2, 0, -2), new THREE.Vector3(2, 1, 2)), sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
      const m = new THREE.Mesh(new THREE.BoxGeometry(sz.x, sz.y, sz.z).translate(c.x, c.y, c.z), mat);
      m.userData.ownedGeo = true;
      group.add(m);
    } else if (spec.list in SCENERY_KINDS) {
      for (const { geo } of this.kit?.get(SCENERY_KINDS[spec.list].kit) ?? []) group.add(new THREE.Mesh(geo, mat));
      if (!group.children.length) {
        const f = SCENERY_KINDS[spec.list].fallback;
        const g = new THREE.BoxGeometry(f.x1 - f.x0, f.y1 - f.y0, f.z1 - f.z0).translate((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, (f.z0 + f.z1) / 2);
        group.add(new THREE.Mesh(g, mat));
      }
    } else {
      const m = buildPieceMesh(spec.type);
      m.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = false; } });
      group.add(m);
    }
    group.traverse((o) => { o.renderOrder = 5; o.userData.noOutline = true; o.frustumCulled = false; });
    group.name = 'editor:ghost';
    this.scene.add(group);
    this.ghost = { key, group, mat };
    return this.ghost;
  }
  showGhost(spec, pose, ok = true, box = null) {
    const g = this.ghostFor(spec, box);
    g.group.visible = true;
    g.group.position.set(pose.x, pose.y, pose.z);
    g.group.rotation.set(0, pose.ry, 0);
    g.group.scale.setScalar(pose.s ?? 1);
    g.mat.color.set(ok ? 0x3ae8b0 : 0xff4d5e);
  }
  clearGhost() {
    if (!this.ghost) return;
    this.ghost.group.removeFromParent();
    this.ghost.group.traverse((o) => { if (o.userData.ownedGeo) o.geometry.dispose(); });
    this.ghost.mat.dispose();
    this.ghost = null;
  }

  // ======================================================================================== camera
  initCamera() {
    let r = null;
    try { r = JSON.parse(sessionStorage.getItem(CAM_KEY) || 'null'); } catch { /* fresh camera */ }
    const c = this.world.zoneCenter?.('dock') ?? { x: 0, z: 60 };
    this.cam = {
      target: new THREE.Vector3(r?.x ?? c.x, 0, r?.z ?? c.z), dist: r?.dist ?? 95, yaw: r?.yaw ?? Math.PI, pitch: r?.pitch ?? 0.92,
      goal: null,
    };
    this.cam.goal = { x: this.cam.target.x, z: this.cam.target.z, dist: this.cam.dist, yaw: this.cam.yaw, pitch: this.cam.pitch };
    this.cam.target.y = this.groundAt(this.cam.target.x, this.cam.target.z);
    this.skateCam = { yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false };
  }
  jumpTo(x, z, { dist, instant = true } = {}) {
    const g = this.cam.goal;
    g.x = THREE.MathUtils.clamp(x, -HALF_W - 10, HALF_W + 10);
    g.z = THREE.MathUtils.clamp(z, -HALF_H - 10, HALF_H + 10);
    if (dist) g.dist = dist;
    if (instant) { this.cam.target.x = g.x; this.cam.target.z = g.z; this.cam.target.y = this.groundAt(g.x, g.z); if (dist) this.cam.dist = dist; }
  }
  jumpDistrict(id) {
    const c = this.world.zoneCenter(id);
    const z = MAP.zones.find((q) => q.id === id);
    if (!c) return;
    this.jumpTo(c.x, c.z, { dist: 115 });
    this.toast(`⟶ ${z?.name ?? id}`);
  }
  frameSelection() {
    const it = this.sel && this.itemOf(this.sel);
    if (!it) return;
    const r = Math.max(it.box.max.x - it.box.min.x, it.box.max.z - it.box.min.z) * it.pose.s;
    this.jumpTo(it.pose.x, it.pose.z, { dist: THREE.MathUtils.clamp(r * 2.6 + 14, 22, 120), instant: false });
  }
  updateCamera(dt) {
    const c = this.cam, g = c.goal, k = 1 - Math.exp(-dt * 14);
    const keys = this.keys;
    if (!this.typing()) {
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.6 : 1;
      const f = [Math.sin(c.yaw), Math.cos(c.yaw)], r = [-Math.cos(c.yaw), Math.sin(c.yaw)];
      let mx = 0, mz = 0;
      if (keys.has('KeyW')) mz += 1; if (keys.has('KeyS')) mz -= 1;
      if (keys.has('KeyD')) mx += 1; if (keys.has('KeyA')) mx -= 1;
      if ((mx || mz) && !(keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('MetaLeft'))) {
        const sp = Math.max(18, c.dist * 0.95) * fast * dt;
        g.x += (f[0] * mz + r[0] * mx) * sp;
        g.z += (f[1] * mz + r[1] * mx) * sp;
      }
      if (keys.has('KeyQ')) g.yaw += 1.7 * dt;
      if (keys.has('KeyE')) g.yaw -= 1.7 * dt;
    }
    g.x = THREE.MathUtils.clamp(g.x, -HALF_W - 30, HALF_W + 30);
    g.z = THREE.MathUtils.clamp(g.z, -HALF_H - 30, HALF_H + 30);
    c.target.x += (g.x - c.target.x) * k;
    c.target.z += (g.z - c.target.z) * k;
    c.dist += (g.dist - c.dist) * k;
    c.yaw += (g.yaw - c.yaw) * k;
    c.pitch += (g.pitch - c.pitch) * k;
    const gy = this.surfaceAt(c.target.x, c.target.z);
    c.target.y += (gy - c.target.y) * Math.min(1, dt * 4);
    const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    this.camera.position.set(c.target.x - Math.sin(c.yaw) * cp * c.dist, c.target.y + sp * c.dist, c.target.z - Math.cos(c.yaw) * cp * c.dist);
    this.camera.lookAt(c.target);
    this.env.setBuildView?.(c.dist > 140);
    this.env.setListener?.({ x: c.target.x, y: c.target.y, z: c.target.z });
  }

  // ======================================================================================== picking
  /** Surface height for camera/ray-marching: sea level only over actual water, not dry below-sea-level bowls. */
  surfaceAt(x, z) {
    return this.terrain.isWaterAt(x, z) ? WATER_Y : this.groundAt(x, z);
  }
  ray(e) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    return rc.ray;
  }
  /** March the ray against the terrain heightfield (exact enough for placement, cheap per mouse move). */
  groundHit(ray) {
    const o = ray.origin, d = ray.direction;
    let t = 0, prev = 0;
    const above = (tt) => o.y + d.y * tt - this.surfaceAt(o.x + d.x * tt, o.z + d.z * tt);
    if (above(0) < 0) return null;
    for (let n = 0; n < 900 && t < 2400; n++) {
      const h = above(t);
      if (h < 0) {
        let a = prev, b = t;
        for (let s = 0; s < 22; s++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; }
        const x = o.x + d.x * b, z = o.z + d.z * b;
        return { x, y: this.surfaceAt(x, z), z };
      }
      prev = t;
      t += THREE.MathUtils.clamp(h * 0.6, 0.15, 12);
    }
    return null;
  }
  pick(ray) {
    let best = null, bestD = Infinity;
    const lr = new THREE.Ray(), hit = new THREE.Vector3();
    for (const it of this.items) {
      lr.copy(ray).applyMatrix4(it.inv);
      if (!lr.intersectBox(it.box, hit)) continue;
      const d = hit.applyMatrix4(it.mat).distanceTo(ray.origin);
      // small things (lamps) win ties against the big landmark boxes they stand in
      const vol = (it.box.max.x - it.box.min.x) * (it.box.max.z - it.box.min.z);
      const score = d + Math.min(30, vol * 0.02);
      if (score < bestD) { bestD = score; best = it.ref; }
    }
    const g = this.groundHit(ray);
    if (best && g) {
      const it = this.itemOf(best);
      const dg = g ? Math.hypot(g.x - ray.origin.x, g.y - ray.origin.y, g.z - ray.origin.z) : Infinity;
      lr.copy(ray).applyMatrix4(it.inv);
      lr.intersectBox(it.box, hit);
      if (hit.applyMatrix4(it.mat).distanceTo(ray.origin) > dg + 1.5) best = null;   // the item is behind a hill / wall
    }
    return best;
  }

  // ======================================================================================== input
  typing() {
    const a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
  }
  bindInput() {
    this.keys = new Set();
    const cv = this.canvas;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    cv.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.onKeyDown(e), true);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }
  onPointerDown(e) {
    if (this.mode !== 'edit') return;
    this.canvas.focus();
    if (this.typing()) document.activeElement.blur();
    const ray = this.ray(e);
    this.ptr = { x: e.clientX, y: e.clientY, button: e.button, moved: false, id: e.pointerId };
    this.canvas.setPointerCapture?.(e.pointerId);
    if (e.button === 0) {
      if (this.tool) { this.placeTool(ray, e.shiftKey); this.ptr = null; return; }
      const ref = this.pick(ray);
      if (ref) {
        this.select(ref, { frame: false });
        const g = this.groundHit(ray), pose = this.poseOf(ref);
        this.ptr.dragRef = ref;
        this.ptr.offset = g ? { x: pose.x - g.x, z: pose.z - g.z } : { x: 0, z: 0 };
      } else this.ptr.pan = true;
    }
  }
  onPointerMove(e) {
    if (this.mode !== 'edit') return;
    const p = this.ptr;
    if (p) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 4) {
        p.moved = true;
        if (p.dragRef) this.beginMove(p.dragRef, p.offset);
      }
      if (p.moved) {
        const mx = e.movementX ?? 0, my = e.movementY ?? 0, c = this.cam, g = c.goal;
        if (p.button === 2 || (p.button === 0 && e.altKey && !this.drag)) {
          g.yaw -= mx * 0.006; g.pitch = THREE.MathUtils.clamp(g.pitch + my * 0.004, 0.12, 1.5);
        } else if (p.button === 1 || p.pan) {
          const kk = c.dist * 0.0016, f = [Math.sin(c.yaw), Math.cos(c.yaw)], r = [-Math.cos(c.yaw), Math.sin(c.yaw)];
          g.x += (-r[0] * mx + f[0] * my) * kk; g.z += (-r[1] * mx + f[1] * my) * kk;
        }
      }
    }
    if (e.target !== this.canvas && !this.drag) { this.setHover(null); return; }
    const ray = this.ray(e);
    this.cursor = this.groundHit(ray);
    if (this.drag) this.updateMove();
    else if (this.tool) this.updateToolGhost();
    else if (!p?.moved) this.setHover(this.pick(ray));
    this.updateStatus();
  }
  onPointerUp(e) {
    const p = this.ptr;
    this.ptr = null;
    if (this.mode !== 'edit' || !p) return;
    if (this.drag) { this.endMove(); return; }
    if (!p.moved) {
      if (p.button === 0 && p.pan) this.select(null);
      if (p.button === 2) {
        if (this.tool) this.setTool(null);
        else {
          const ref = this.pick(this.ray(e));
          if (ref) this.deleteRef(ref);
        }
      }
    }
  }
  onWheel(e) {
    if (this.mode !== 'edit') return;
    e.preventDefault();
    if (e.shiftKey && (this.sel || this.tool)) { this.rotate(Math.sign(e.deltaY || e.deltaX) > 0 ? -1 : 1, true); return; }
    const g = this.cam.goal;
    g.dist = THREE.MathUtils.clamp(g.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 6, 300);
  }
  onKeyDown(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.code === 'Tab') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) this.toggleSkate(); return; }
    if (this.mode === 'skate') {
      if (e.code === 'Escape') { e.preventDefault(); this.exitSkate(); }
      return;
    }
    if (this.typing()) {
      if (e.code === 'Escape' || e.code === 'Enter') { document.activeElement.blur(); }
      return;
    }
    if (!$('#ed-help').classList.contains('hidden') && (e.code === 'Escape' || e.code === 'KeyH' || e.key === '?')) { this.toggleHelp(false); e.preventDefault(); return; }
    this.keys.add(e.code);
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl && e.code === 'KeyZ') { handled(); return e.shiftKey ? this.redo() : this.undo(); }
    if (ctrl && e.code === 'KeyY') { handled(); return this.redo(); }
    if (ctrl && e.code === 'KeyD') { handled(); return this.duplicate(); }
    if (ctrl && e.code === 'KeyS') { handled(); return this.saveToProject(); }
    if (ctrl && e.code === 'KeyE') { handled(); return this.exportDownload(); }
    if (ctrl) return;
    if (e.repeat && !['KeyR', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code)) return;
    switch (e.code) {
      case 'Escape': handled(); if (this.drag) this.cancelMove(); else if (this.tool) this.setTool(null); else this.select(null); break;
      case 'Delete': case 'Backspace': handled(); if (this.sel) this.deleteRef(this.sel); break;
      case 'KeyR': handled(); this.rotate(1, e.shiftKey); break;
      case 'KeyF': handled(); this.frameSelection(); break;
      case 'KeyG': handled(); this.cycleSnap(); break;
      case 'KeyY': handled(); this.autoY = !this.autoY; this.toast(`Ground snap ${this.autoY ? 'ON' : 'OFF'}`); this.refreshUi(); break;
      case 'KeyC': handled(); this.toggleOverlay('collision'); break;
      case 'KeyL': handled(); this.toggleOverlay('grinds'); break;
      case 'KeyV': handled(); this.toggleOverlay('footprints'); break;
      case 'KeyB': handled(); this.rebake(); break;
      case 'KeyH': handled(); this.toggleHelp(); break;
      case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight': handled(); this.nudge(e.code, e.shiftKey); break;
      default:
        if (e.key === '?') { handled(); this.toggleHelp(); break; }
        { const d = DISTRICTS.find((q) => q.key === e.key); if (d) { handled(); this.jumpDistrict(d.id); } }
    }
  }

  // ======================================================================================== selection + edits
  setHover(ref) {
    if (sameRef(ref, this.hover) || (!ref && !this.hover)) return;
    this.hover = ref;
    this.canvas.style.cursor = ref ? 'pointer' : '';
    this.rebuildOverlays();
  }
  select(ref, { frame = false } = {}) {
    this.sel = ref && entryOf(ref) ? { list: ref.list, index: ref.index } : null;
    if (this.sel && frame) this.frameSelection();
    this.rebuildOverlays();
    this.refreshUi();
    this.persist();
  }
  cycleSnap() {
    const i = SNAP_MODES.findIndex((m) => m.id === this.snap);
    this.snap = SNAP_MODES[(i + 1) % SNAP_MODES.length].id;
    this.toast(`Snap · ${SNAP_MODES.find((m) => m.id === this.snap).label}`);
    this.refreshUi();
    this.persist();
  }
  snapXZ(x, z) {
    const step = this.snapStep();
    if (!step) return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
    return { x: cleanNum(Math.round(x / step) * step), z: cleanNum(Math.round(z / step) * step) };
  }
  toggleOverlay(k) {
    this.overlays[k] = !this.overlays[k];
    this.toast(`${{ collision: 'Collision', grinds: 'Grind lines', footprints: 'Footprints' }[k]} ${this.overlays[k] ? 'ON' : 'OFF'}`);
    this.applyOverlayToggles();
    this.persist();
  }

  // ----- move (drag)
  beginMove(ref, offset) {
    const e = entryOf(ref);
    if (!e) return;
    this.drag = { ref, offset, before: this.snapshot(), orig: clone(e), ok: true, last: JSON.stringify(e) };
    if (isGrid(ref.list)) {
      const p = this.pieceOf(ref);
      if (p) {
        this.world._remove(p.id, true, true);
        if (ref.list === 'starter') this.starterByKey.delete(`${e.type}:${e.i}:${e.j}`);
        else this.pieceByKey.delete(`${e.type}:${e.i}:${e.j}:${e.rot}`);
      }
      this.ghostFor({ type: e.type });
    }
    this.setHover(null);
  }
  updateMove() {
    const d = this.drag, g = this.cursor;
    if (!d || !g) return;
    const e = entryOf(d.ref);
    const x = g.x + d.offset.x, z = g.z + d.offset.z;
    if (isScen(d.ref.list)) {
      const s = this.snapXZ(x, z);
      e.x = s.x; e.z = s.z;
      if (this.autoY && 'y' in e) e.y = cleanNum(Math.round(this.groundAt(e.x, e.z) * 100) / 100);
      this.moveKitInstance(d.ref);
      const it = this.itemOf(d.ref);
      if (it) Object.assign(it, this.makeItem(d.ref));
    } else if (isFeat(d.ref.list)) {
      featureMoveTo(d.ref.list, e, x, z, this.snapper());
      const now = JSON.stringify(e);
      if (now !== d.last) {
        d.last = now;
        this.liveFeature(d.ref.list);
        const it = this.itemOf(d.ref);
        if (it) Object.assign(it, this.makeItem(d.ref));
      }
    } else {
      const c = this.cellFor(e.type, e.rot, x, z);
      d.cell = c;
      d.ok = this.world._canPlace(e.type, c.i, c.j, e.rot, true);
      this.showGhost({ type: e.type }, this.staticPose(e.type, c.i, c.j, e.rot), d.ok);
    }
    this.rebuildOverlays();
    this.refreshInspectorValues();
  }
  endMove() {
    const d = this.drag;
    this.drag = null;
    this.clearGhost();
    if (!d) return;
    const e = entryOf(d.ref);
    if (isGrid(d.ref.list)) {
      if (d.cell && d.ok) { e.i = d.cell.i; e.j = d.cell.j; }
      else if (d.cell) this.toast(`Blocked — ${staticName(e.type)} can't go there (overlap / bounds)`, 'warn');
    }
    if (this.snapshot() !== d.before) {
      this.pushUndo(d.before, `move ${kindLabel(d.ref)}`);
      this.applyLive(scopeOf(d.ref.list));
    } else if (!isScen(d.ref.list)) this.applyLive(scopeOf(d.ref.list));
  }
  /** Snap helper handed to features.js: { step, v(world coord) }. */
  snapper() {
    const step = this.snapStep();
    return { step, v: (v) => (step ? cleanNum(Math.round(v / step) * step) : Math.round(v * 100) / 100) };
  }
  /** Cheap live rebuild while dragging a feature (no undo / persist): its own visuals only. */
  liveFeature(list) {
    if (list === 'kickers') this.rebuildFurniture();
    else if (list === 'resources') this.rebuildResources();
    else if (list === 'ore') { this.clearStarter(); this.rebuildOre(); this.placeStarter(); this.world._dirtyRails = true; this.world.ensureGraph(); }
    if (list !== 'resources' && this.overlays.grinds) this.world.rebuildGrindOverlay();
  }
  cancelMove() {
    const d = this.drag;
    this.drag = null;
    this.clearGhost();
    if (!d) return;
    this.replaceLayout(JSON.parse(d.before));
    this.applyLive(scopeOf(d.ref.list));
  }
  nudge(code, big) {
    if (!this.sel) return;
    const c = this.cam, f = [Math.sin(c.yaw), Math.cos(c.yaw)], r = [-Math.cos(c.yaw), Math.sin(c.yaw)];
    const v = { ArrowUp: f, ArrowDown: [-f[0], -f[1]], ArrowRight: r, ArrowLeft: [-r[0], -r[1]] }[code];
    // snap to the dominant world axis so nudges stay on the grid
    const ax = Math.abs(v[0]) > Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
    const ref = this.sel, e = entryOf(ref);
    const step = this.nudgeStep(big);   // `big` = Shift held: fine nudge
    if (isScen(ref.list)) {
      this.commit(`nudge ${kindLabel(ref)}`, () => {
        e.x = cleanNum(e.x + ax[0] * step); e.z = cleanNum(e.z + ax[1] * step);
        if (this.autoY && 'y' in e) e.y = cleanNum(Math.round(this.groundAt(e.x, e.z) * 100) / 100);
      }, { scenery: true });
    } else if (isFeat(ref.list)) {
      const d = ref.list === 'ore' ? CELL : step;   // ore pits are cell rects: always one 2 m cell
      this.commit(`nudge ${kindLabel(ref)}`, () => featureTranslate(ref.list, e, ax[0] * d, ax[1] * d), scopeOf(ref.list));
    } else {
      const c = this.clampCell(e.type, e.rot, e.i + (ax[0] * step) / CELL, e.j + (ax[1] * step) / CELL);
      if (c.i === e.i && c.j === e.j) return;
      this.tryStatic(ref, c, `nudge ${staticName(e.type)}`);
    }
  }
  /** Change a static entry's cell / rot, refusing positions the world can't place it at. */
  tryStatic(ref, patch, label) {
    const e = entryOf(ref);
    const next = { ...e, ...patch };
    const p = this.pieceOf(ref);
    if (p) this.world._remove(p.id, true, true);
    const ok = this.world._canPlace(next.type, next.i, next.j, next.rot, true);
    if (!ok) {
      this.applyLive(scopeOf(ref.list));
      this.toast(`Blocked — ${staticName(next.type)} can't go there (overlap / bounds)`, 'warn');
      return false;
    }
    const changed = this.commit(label, () => { Object.assign(e, patch); }, scopeOf(ref.list));
    if (!changed) this.applyLive(scopeOf(ref.list));   // put the piece we lifted back
    return changed;
  }
  rotate(dir, fine) {
    if (this.tool) {
      if (isFeat(this.tool.list)) this.toolRot = (this.toolRot + ((fine ? -dir : dir) > 0 ? 1 : 3)) % 4;
      else if (this.tool.list in SCENERY_KINDS) this.toolRy = cleanNum(wrapAngle(this.toolRy + dir * (fine ? Math.PI / 12 : Math.PI / 2)));
      else this.toolRot = (this.toolRot + ((fine ? -dir : dir) > 0 ? 1 : 3)) % 4;
      this.updateToolGhost();
      return;
    }
    const ref = this.sel, e = entryOf(ref);
    if (!e) return;
    if (!isScen(ref.list) && fine) dir = -dir;   // statics only turn in quarter turns: Shift+R turns them back
    if (isFeat(ref.list)) {
      this.commit(`rotate ${kindLabel(ref)}`, () => featureRotate(ref.list, e, dir), scopeOf(ref.list));
    } else if (isScen(ref.list)) {
      this.commit(`rotate ${kindLabel(ref)}`, () => { e.ry = cleanNum(wrapAngle((e.ry ?? 0) + dir * (fine ? Math.PI / 12 : Math.PI / 2))); }, { scenery: true });
    } else {
      // keep the footprint centred where it was while turning
      const pose = this.poseOf(ref), rot = (e.rot + (dir > 0 ? 1 : 3)) % 4, c = this.cellFor(e.type, rot, pose.x, pose.z);
      this.tryStatic(ref, { rot, i: c.i, j: c.j }, `rotate ${staticName(e.type)}`);
    }
  }
  deleteRef(ref) {
    const e = entryOf(ref);
    if (!e) return;
    const label = kindLabel(ref);
    this.commit(`delete ${label}`, () => { listArr(ref.list).splice(ref.index, 1); }, scopeOf(ref.list));
    if (sameRef(ref, this.sel)) this.sel = null;
    else if (this.sel && this.sel.list === ref.list && this.sel.index > ref.index) this.sel.index--;
    this.hover = null;
    this.rebuildOverlays();
    this.refreshUi();
    this.toast(`Deleted ${label} · Ctrl+Z to undo`);
  }
  duplicate() {
    const ref = this.sel, e = entryOf(ref);
    if (!e) return this.toast('Select something to duplicate', 'warn');
    const c = this.cam, r = [-Math.cos(c.yaw), Math.sin(c.yaw)];
    const ax = Math.abs(r[0]) > Math.abs(r[1]) ? [Math.sign(r[0]), 0] : [0, Math.sign(r[1])];
    if (isFeat(ref.list)) {
      const it = this.itemOf(ref), b = it.box;
      // step past the rotated footprint along the camera-right axis (whole cells for ore, whole metres otherwise)
      const ext = Math.abs(Math.cos(it.pose.ry)) * (ax[0] ? b.max.x - b.min.x : b.max.z - b.min.z) + Math.abs(Math.sin(it.pose.ry)) * (ax[0] ? b.max.z - b.min.z : b.max.x - b.min.x);
      const span = Math.ceil((ext + 1) / 2) * 2;
      const copy = clone(e);
      featureTranslate(ref.list, copy, ax[0] * span, ax[1] * span);
      if (copy.id) { const ids = takenIds(LEVEL[ref.list]); const base = copy.id.replace(/-\d+$/, ''); let n = 2; while (ids.has(`${base}-${n}`)) n++; copy.id = `${base}-${n}`; }
      delete copy.note;
      const list = listArr(ref.list);
      this.commit(`duplicate ${kindLabel(ref)}`, () => { list.push(copy); }, scopeOf(ref.list));
      this.select({ list: ref.list, index: list.length - 1 });
    } else if (isScen(ref.list)) {
      const it = this.itemOf(ref), span = Math.max(4, Math.ceil(((it.box.max.x - it.box.min.x) * it.pose.s + 2) / 2) * 2);
      const copy = clone(e);
      copy.x = cleanNum(e.x + ax[0] * span); copy.z = cleanNum(e.z + ax[1] * span);
      if (this.autoY && 'y' in copy) copy.y = cleanNum(Math.round(this.groundAt(copy.x, copy.z) * 100) / 100);
      delete copy.note;
      const list = listArr(ref.list);
      this.commit(`duplicate ${kindLabel(ref)}`, () => { list.push(copy); }, { scenery: true });
      this.select({ list: ref.list, index: list.length - 1 });
    } else {
      const { W, D } = this.world.dims(e.type, e.rot);
      for (let n = 1; n < 12; n++) {
        const i = e.i + ax[0] * (W + 1) * n, j = e.j + ax[1] * (D + 1) * n;
        if (this.world._canPlace(e.type, i, j, e.rot, true)) {
          const list = listArr(ref.list);
          this.commit(`duplicate ${staticName(e.type)}`, () => { list.push({ type: e.type, i, j, rot: e.rot }); }, scopeOf(ref.list));
          this.select({ list: ref.list, index: list.length - 1 });
          return;
        }
      }
      this.toast('No free spot next to it for a copy', 'warn');
    }
  }

  // ----- place (palette tool)
  setTool(spec) {
    this.tool = spec;
    this.clearGhost();
    if (spec) {
      this.select(null);
      this.toast(`Placing ${specLabel(spec)}${spec.list === 'starter' ? ' (starter kit)' : ''} · click to place · R rotate · RMB / Esc to stop`);
      this.updateToolGhost();
    }
    this.refreshUi();
  }
  toolPose() {
    const g = this.cursor;
    if (!g || !this.tool) return null;
    if (this.tool.list in SCENERY_KINDS) {
      const s = this.snapXZ(g.x, g.z), kind = SCENERY_KINDS[this.tool.list];
      const e = { ...kind.template, x: s.x, z: s.z, ry: this.toolRy };
      const y = kind.autoY ? kioskGround(this.terrain, e) : cleanNum(Math.round(this.groundAt(s.x, s.z) * 100) / 100);
      return { entry: kind.autoY ? e : { ...e, y }, pose: { x: s.x, y, z: s.z, ry: this.toolRy, s: e.s ?? 1 }, ok: !this.terrain.isWaterAt?.(s.x, s.z) };
    }
    if (isFeat(this.tool.list)) {
      const kind = this.tool.list === 'resources' ? this.tool.type : this.tool.list;
      const zone = zoneIdAtCell(Math.floor((g.x + HALF_W) / CELL), Math.floor((g.z + HALF_H) / CELL)) ?? 'dock';
      const entry = featureTemplate(kind, g.x, g.z, this.groundAt(g.x, g.z), this.toolRot, { ids: takenIds(LEVEL[this.tool.list]), zone, snap: this.snapper() });
      const [a, b] = featureBox(this.tool.list, entry);
      const pose = featurePose(this.tool.list, entry, (x, z) => this.groundAt(x, z));
      return { entry, pose, box: new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b)), ok: !this.terrain.isWaterAt?.(pose.x, pose.z) };
    }
    const c = this.cellFor(this.tool.type, this.toolRot, g.x, g.z);
    return { entry: { type: this.tool.type, i: c.i, j: c.j, rot: this.toolRot }, pose: this.staticPose(this.tool.type, c.i, c.j, this.toolRot), ok: this.world._canPlace(this.tool.type, c.i, c.j, this.toolRot, true) };
  }
  updateToolGhost() {
    const t = this.toolPose();
    if (!t) { if (this.ghost) this.ghost.group.visible = false; return; }
    this.showGhost(this.tool, t.pose, t.ok, t.box);
  }
  placeTool(ray, keep) {
    this.cursor = this.groundHit(ray);
    const t = this.toolPose();
    if (!t) return;
    if (!t.ok) return this.toast(spec0IsFree(this.tool) ? 'Can\'t place in the water' : `Blocked — ${staticName(this.tool.type)} overlaps something`, 'warn');
    const spec = this.tool;
    const listName = spec.list ?? STATIC_KINDS[spec.type]?.list ?? 'statics';
    const list = listArr(listName);
    const entry = spec.list in SCENERY_KINDS ? orderedEntry(t.entry) : t.entry;
    this.commit(`place ${specLabel(spec)}`, () => { list.push(entry); }, scopeOf(listName));
    // the tool stays armed (build-mode feel); Esc / RMB disarms
    this.sel = { list: listName, index: list.length - 1 };
    this.rebuildOverlays();
    this.refreshUi();
    this.updateToolGhost();
  }

  // ----- inspector field edits
  setField(field, raw) {
    const ref = this.sel, e = entryOf(ref);
    if (!e) return;
    const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
    if (isFeat(ref.list)) return this.setFeatureField(ref, e, field, raw, num);
    if (isScen(ref.list)) {
      const patch = {};
      if (['x', 'y', 'z', 's'].includes(field)) { const n = num(raw); if (n == null) return this.refreshUi(); patch[field] = cleanNum(field === 's' ? THREE.MathUtils.clamp(n, 0.2, 3) : n); }
      if (field === 'ry') { const n = num(raw); if (n == null) return this.refreshUi(); patch.ry = cleanNum(wrapAngle(n / DEG)); }
      if (field === 'wings0' || field === 'wings1' || field === 'bench0' || field === 'bench1') {
        const n = num(raw), key = field.slice(0, -1), k = +field.slice(-1);
        const cur = e[key] ? [...e[key]] : key === 'wings' ? [0, 0] : [-6.3, 6.3];
        cur[k] = n == null ? cur[k] : cleanNum(key === 'wings' ? THREE.MathUtils.clamp(n, 0, 12) : THREE.MathUtils.clamp(n, -6.3, 6.3));
        patch[key] = cur;
      }
      if (field === 'note') patch.note = String(raw).trim();
      this.commit(`edit ${kindLabel(ref)} ${field.replace(/\d$/, '')}`, () => {
        Object.assign(e, patch);
        if ((field === 'x' || field === 'z') && this.autoY && 'y' in e) e.y = cleanNum(Math.round(this.groundAt(e.x, e.z) * 100) / 100);
        if (e.note === '') delete e.note;
        if (e.wings && e.wings[0] === 0 && e.wings[1] === 0) delete e.wings;
        if (e.bench && e.bench[0] === -6.3 && e.bench[1] === 6.3) delete e.bench;
      }, { scenery: true });
    } else {
      if (field === 'note') { this.commit('edit note', () => { e.note = String(raw).trim(); if (!e.note) delete e.note; }, scopeOf(ref.list)); return; }
      if (field === 'list') {
        const to = raw, from = ref.list;
        if (to === from || !STATIC_LISTS.includes(to)) return;
        this.commit(`move to ${to}`, () => { LEVEL[from].splice(ref.index, 1); LEVEL[to].push(e); }, { statics: true });
        this.select({ list: to, index: LEVEL[to].length - 1 });
        return;
      }
      const patch = {};
      if (field === 'type') { if (ref.list === 'starter' ? !STARTER_TYPES.includes(raw) : !STATIC_KINDS[raw]) return; patch.type = raw; }
      else if (field === 'rot') { const n = parseInt(raw, 10); if (!Number.isInteger(n)) return this.refreshUi(); patch.rot = ((n % 4) + 4) % 4; }
      else if (field === 'i' || field === 'j' || field === 'wx' || field === 'wz') {
        // cells may be fractional (sub-cell offsets); wx / wz = footprint centre in world metres
        const n = num(raw); if (n == null) return this.refreshUi();
        const { W, D } = this.world.dims(e.type, e.rot);
        const i = field === 'i' ? n : field === 'wx' ? (n + HALF_W) / CELL - W / 2 : e.i;
        const j = field === 'j' ? n : field === 'wz' ? (n + HALF_H) / CELL - D / 2 : e.j;
        Object.assign(patch, this.clampCell(e.type, e.rot, i, j));
      } else return;
      if (this.tryStatic(ref, patch, `edit ${staticName(e.type)} ${field}`) === false) this.refreshUi();
    }
  }
  /** Inspector edits of an ore pit / terrain kicker / resource node. Fields: `f:<key>` raw keys, size0 / size1, yaw. */
  setFeatureField(ref, e, field, raw, num) {
    const label = `edit ${kindLabel(ref)} ${field.replace(/^f:/, '')}`;
    const scope = scopeOf(ref.list);
    const bad = () => { this.refreshUi(); return false; };
    if (field === 'note') return this.commit('edit note', () => { e.note = String(raw).trim(); if (!e.note) delete e.note; }, scope);
    if (field === 'size0' || field === 'size1') {
      const n = num(raw); if (n == null || n <= 0) return bad();
      const [w, d] = featureSize(ref.list, e), cell = ref.list === 'ore' ? CELL : 1;
      return this.commit(label, () => featureResize(ref.list, e, field === 'size0' ? n / cell : w / cell, field === 'size1' ? n / cell : d / cell), scope);
    }
    if (field === 'yaw') {   // copper: outward wall normal from a yaw in degrees
      const n = num(raw); if (n == null) return bad();
      const a = n / DEG;
      return this.commit(label, () => { e.nx = cleanNum(Math.round(Math.sin(a) * 1e4) / 1e4) || 0; e.nz = cleanNum(Math.round(Math.cos(a) * 1e4) / 1e4) || 0; }, scope);
    }
    const key = field.slice(2);
    if (['id', 'zone', 'aim', 'high', 'axis'].includes(key)) {
      const v = String(raw).trim();
      if (key === 'id') {
        if (!v || LEVEL[ref.list].some((o, n) => n !== ref.index && o.id === v)) { this.toast(`Id "${v}" is empty or already used`, 'warn'); return bad(); }
      }
      if (key === 'high' && !KICKER_HIGH.includes(v)) return bad();
      if (key === 'axis' && v !== 'x' && v !== 'z') return bad();
      if (key === 'zone' && !MAP.zones.some((z) => z.id === v)) return bad();
      return this.commit(label, () => {
        if (key === 'high' && ((KICKER_HIGH.indexOf(v) - KICKER_HIGH.indexOf(e.high)) & 1)) featureRotate('kickers', e, 1);   // keep run along the lip
        if (key === 'axis' && e.type === 'carbon' && v !== e.axis) featureRotate('resources', e, 1);
        if (key === 'aim' && !v) delete e.aim; else e[key] = v;
      }, scope);
    }
    if (key === 'dropY' && String(raw).trim() === '') return this.commit(label, () => { delete e.dropY; }, scope);
    const n = num(raw);
    if (n == null) return bad();
    if (ref.list === 'ore' && (key === 'i0' || key === 'j0')) {
      const d = Math.round(n) - e.rect[key === 'i0' ? 0 : 1];
      return this.commit(label, () => featureTranslate('ore', e, key === 'i0' ? d * CELL : 0, key === 'j0' ? d * CELL : 0), scope);
    }
    if (key === 'x0' || key === 'z0') {   // rects move, keeping their size
      const dv = n - e[key];
      return this.commit(label, () => featureTranslate(ref.list, e, key === 'x0' ? dv : 0, key === 'z0' ? dv : 0), scope);
    }
    if (['w', 'h', 'radius', 'span'].includes(key) && !(n > 0)) return bad();
    return this.commit(label, () => { e[key] = cleanNum(key === 'h' && ref.list === 'kickers' ? THREE.MathUtils.clamp(n, 0.1, 4) : n); }, scope);
  }
  snapSelectionToGround() {
    const ref = this.sel, e = entryOf(ref);
    if (!e || !isScen(ref.list) || !('y' in e)) return;
    this.commit(`ground ${kindLabel(ref)}`, () => { e.y = cleanNum(Math.round(this.groundAt(e.x, e.z) * 100) / 100); }, { scenery: true });
  }

  // ======================================================================================== save / export / import
  layoutText() { return formatLayout(LEVEL); }
  isDirty() { return this.layoutText() !== this.savedText; }
  async saveToProject() {
    const errors = validateLayout(JSON.parse(JSON.stringify(LEVEL)));
    if (errors.length) { console.warn('[editor] invalid layout', errors); return this.toast(`Can't save: ${errors[0]}`, 'err'); }
    if (!DEV) return this.toast('SAVE TO PROJECT needs the dev server (npm run dev) — use Export JSON', 'warn');
    const blocked = this.blockedStatics();
    const text = this.layoutText();
    // The dev server reloads every page that imports the layout as soon as the file lands, possibly before the response
    // arrives here: record the new saved base first so the reloaded editor comes back clean, with this toast.
    const prevBase = sessionStorage.getItem(BASE_KEY);
    sessionStorage.setItem(BASE_KEY, text);
    this.persist({ toast: { text: '✔ Saved to src/world/level-layout.json — the game reloads with it', kind: 'ok' } });
    try {
      const res = await fetch('/__editor/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(LEVEL) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) throw new Error((body.errors ?? [res.statusText]).join('; '));
      this.savedText = text;
      this.toast(`✔ Saved to src/world/level-layout.json (${(body.bytes / 1024).toFixed(1)} KB)${blocked.length ? ` · ⚠ ${blocked.length} blocked static(s) won't spawn` : ''}`, blocked.length ? 'warn' : 'ok');
      this.refreshUi();
    } catch (err) {
      if (prevBase != null) sessionStorage.setItem(BASE_KEY, prevBase);
      this.persist({ toast: null });
      this.toast(`Save failed: ${err.message}`, 'err');
    }
  }
  exportDownload() {
    const blob = new Blob([this.layoutText()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'level-layout.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    this.toast('Exported level-layout.json', 'ok');
  }
  async exportCopy() {
    const text = this.layoutText();
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
    }
    this.toast('Layout JSON copied to clipboard', 'ok');
  }
  importText(text, label = 'import JSON') {
    let data;
    try { data = JSON.parse(text); } catch (err) { return this.toast(`Import failed: not JSON (${err.message})`, 'err'); }
    const errors = validateLayout(data);
    if (errors.length) { console.warn('[editor] import errors', errors); return this.toast(`Import failed: ${errors[0]}${errors.length > 1 ? ` (+${errors.length - 1} more)` : ''}`, 'err'); }
    const before = this.snapshot();
    this.replaceLayout(data);
    if (this.snapshot() === before) return this.toast('Nothing changed', 'info');
    this.pushUndo(before, label);
    this.validateSelection();
    this.applyLive();
    this.toast(`${label} ✔ (Ctrl+Z to undo)`, 'ok');
  }
  async revertToSaved() {
    let text = this.savedText;
    if (DEV) {
      try { const res = await fetch('/__editor/layout', { cache: 'no-store' }); if (res.ok) text = formatLayout(await res.json()); } catch { /* use last known */ }
    }
    this.savedText = text;
    this.importText(text, 'revert to saved');
    this.refreshUi();
  }
  rebake() {
    this.persist({ toast: { text: '⟳ Rebaked terrain plinths from the draft layout', kind: 'ok' } });
    location.reload();
  }

  // ======================================================================================== test skate
  toggleSkate() { if (this.mode === 'skate') this.exitSkate(); else this.enterSkate(); }
  async enterSkate(at) {
    if (this.drag) this.cancelMove();
    this.setTool(null);
    if (!this.skate) {
      const actor = new Actor('Tester');
      const noop = new Proxy({}, { get: () => () => {} });
      const skater = new Skater(this.world, actor, noop);
      const model = createSkater();
      this.scene.add(model.root);
      this.skate = { actor, skater, model, input: new Input(), time: 0 };
      loadRiderAsset().catch(() => {}); loadSkaterAnims().catch(() => {});
    }
    const s = this.skate, c = this.cam;
    const p = at ?? { x: c.target.x, z: c.target.z, heading: c.yaw };
    s.skater.spawn(p.x, p.z, p.heading);
    s.model.root.visible = true;
    this.skateCam.yaw = p.heading; this.skateCam.init = false;
    this.mode = 'skate';
    this.overlayGroup.visible = false;
    document.body.classList.add('skating');
    const stale = plinthSig(LEVEL) !== this.bakedPlinthSig;
    $('#ed-skatehud').innerHTML = `<span>TEST SKATE</span><span><kbd>TAB</kbd> back to editing</span><span><kbd>T</kbd> respawn</span>${stale ? '<span style="color:var(--yellow)">plinths stale · B to rebake</span>' : ''}`;
    $('#ed-skatehud').classList.remove('hidden');
    this.persist();
  }
  exitSkate() {
    if (this.mode !== 'skate') return;
    const s = this.skate;
    this.mode = 'edit';
    s.model.root.visible = false;
    this.overlayGroup.visible = true;
    document.body.classList.remove('skating');
    $('#ed-skatehud').classList.add('hidden');
    this.jumpTo(s.skater.pos.x, s.skater.pos.z);
    this.cam.goal.yaw = this.cam.yaw = this.skateCam.yaw;
    this.persist();
  }
  skateFrame(dt) {
    const s = this.skate, sk = s.skater, input = s.input;
    s.time += dt;
    input.poll();
    if (input.pressed('respawn')) sk.respawn();
    this.world.ensureGraph();
    sk.update(dt, input, this.skateCam.yaw);
    const snap = sk.snapshot();
    s.model.root.position.set(snap.x, snap.y, snap.z);
    s.model.root.rotation.y = snap.yaw;
    applyPose(s.model, snap.pose, snap.p1, snap.p2, snap.boardYaw, s.time, dt, { steer: sk.steerSmooth, landImpact: sk.landImpact, speed: sk.speed, vy: sk.vy });
    if (sk.mode === 'grind') this.fx.sparks(snap.x, snap.y + 0.05, snap.z, 0xffd23b, 2, 3.5);
    // chase camera (the game's skate cam, minus the menus)
    const sc = this.skateCam;
    let d = sk.heading - sc.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const followRate = sk.mode === 'air' ? (sk.vert ? 0.4 : 1.6) : sk.mode === 'grind' ? 4 : 3.2;
    if (sk.speed > 0.5 || sk.mode !== 'ground') sc.yaw += d * Math.min(1, dt * followRate);
    const dist = 7.2 + Math.min(4, sk.speed * 0.12), height = 3.2 + (sk.mode === 'air' ? 0.6 : 0);
    const pos = new THREE.Vector3(sk.pos.x - Math.sin(sc.yaw) * dist, sk.pos.y + height, sk.pos.z - Math.cos(sc.yaw) * dist);
    const px = sk.pos.x, py = sk.pos.y + 1.6, pz = sk.pos.z;
    let free = 1;
    for (let k = 1; k <= 24; k++) {
      const f = k / 24, x = px + (pos.x - px) * f, y = py + (pos.y - py) * f, z = pz + (pos.z - pz) * f;
      if (this.world.heightAt(x, z, y) > y - 0.35) { free = Math.max(0.18, (k - 1.6) / 24); break; }
    }
    if (free < 1) pos.set(px + (pos.x - px) * free, py + (pos.y - py) * free + (1 - free) * 1.6, pz + (pos.z - pz) * free);
    const gh = this.world.heightAt(pos.x, pos.z, pos.y);
    if (gh < 50) pos.y = Math.max(pos.y, gh + 1.2);
    const look = new THREE.Vector3(sk.pos.x + Math.sin(sc.yaw) * 3, sk.pos.y + 1.3, sk.pos.z + Math.cos(sc.yaw) * 3);
    if (!sc.init) { sc.pos.copy(pos); sc.look.copy(look); sc.init = true; }
    sc.pos.lerp(pos, Math.min(1, dt * 10)); sc.look.lerp(look, Math.min(1, dt * 10));
    this.camera.position.copy(sc.pos);
    this.camera.lookAt(sc.look);
    this.env.setBuildView?.(false);
    this.env.setListener?.(sk.pos);
  }

  // ======================================================================================== frame
  frame() {
    const now = performance.now(), raw = Math.max(0, (now - this._last) / 1000), dt = Math.min(raw, 1 / 30);
    this._last = now;
    this.fpsAcc = (this.fpsAcc ?? 0) + raw; this.fpsN = (this.fpsN ?? 0) + 1;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; this.updateStatus(); }
    if (this.mode === 'skate') this.skateFrame(dt);
    else this.updateCamera(dt);
    this.world.time += dt;
    this.world.oreGroup.userData.oreGlow?.update(this.world.time, this.world);
    this.world._resourceFx?.update(this.world.time, dt, () => true);
    this.fx.update(dt);
    this.env.update(dt);
    this.quality.frame(dt);
    this.quality.render(this.scene, this.camera);
    this._minimapT = (this._minimapT ?? 0) - dt;
    if (this._minimapT <= 0) { this._minimapT = 0.1; this.drawMinimap(); }
    if (this.mode === 'edit' && (this._persistT = (this._persistT ?? 0) - dt) <= 0) { this._persistT = 1.5; this.persistCam(); }
  }

  // ======================================================================================== persistence
  persistCam() {
    try {
      const g = this.cam.goal;
      sessionStorage.setItem(CAM_KEY, JSON.stringify({ x: g.x, z: g.z, dist: g.dist, yaw: g.yaw, pitch: g.pitch }));
    } catch { /* quota */ }
  }
  persist(extra = {}) {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(LEVEL));
      this.persistCam();
      const sk = this.skate?.skater;
      const st = {
        sel: this.sel, snap: this.snap, autoY: this.autoY, overlays: this.overlays,
        undo: this.undoStack, redo: this.redoStack, mode: this.mode,
        skateAt: this.mode === 'skate' && sk ? { x: sk.pos.x, z: sk.pos.z, heading: sk.heading } : null,
        toast: null, ...extra,
      };
      sessionStorage.setItem(STATE_KEY, JSON.stringify(st));
    } catch (err) {
      // undo history is the bulky part: drop the oldest half and retry once
      if (this.undoStack.length > 4) { this.undoStack.splice(0, this.undoStack.length >> 1); return this.persist(extra); }
      console.warn('[editor] could not persist session', err);
    }
  }

  // ======================================================================================== UI
  buildUi() {
    const top = $('#ed-top');
    top.innerHTML = `
      <div class="ed-brand"><b>GRINDWORKS</b><span>LEVEL DESIGNER</span></div>
      <button class="ed-btn" data-act="undo" title="Undo (Ctrl+Z)">↶ Undo</button>
      <button class="ed-btn" data-act="redo" title="Redo (Ctrl+Y)">↷ Redo</button>
      <div class="ed-sep"></div>
      <span class="ed-seg" id="ed-snap">${SNAP_MODES.map((m) => `<button class="ed-btn sm" data-snap="${m.id}" title="Snap mode (G)">${m.label}</button>`).join('')}</span>
      <button class="ed-btn sm" data-act="autoy" title="Snap height to the ground while moving (Y)">⤓ Ground</button>
      <div class="ed-sep"></div>
      <span class="ed-tog">
        <button class="ed-btn sm" data-ov="footprints" title="Footprints of every editable structure (V)">▢ Footprints</button>
        <button class="ed-btn sm" data-ov="collision" title="Collision volumes: solids red, roofs/overhangs amber (C)">▣ Collision</button>
        <button class="ed-btn sm" data-ov="grinds" title="Grind lines (L) — yellow: rail, cyan: coping, green: ledge, orange: pipe">⫽ Grinds</button>
      </span>
      <div class="ed-grow"></div>
      <span class="ed-chip" id="ed-stale" title="Planter / ring-pylon plinths and terrain kickers are baked into the terrain heightfield. Click or press B to rebake.">⟳ REBAKE · B</span>
      <span class="ed-chip" id="ed-dirty"></span>
      <button class="ed-btn" data-act="skate" title="Test-skate at the camera target (TAB)">▶ Skate <kbd>TAB</kbd></button>
      <button class="ed-btn" data-act="help" title="Shortcuts (H)">?</button>
      <div class="ed-menu">
        <button class="ed-btn" data-act="menu">File ▾</button>
        <div class="ed-menu-list ed-glass hidden" id="ed-file-menu">
          <button class="ed-btn" data-act="export">⭳ Export JSON <kbd>Ctrl+E</kbd></button>
          <button class="ed-btn" data-act="copy">⧉ Copy JSON</button>
          <button class="ed-btn" data-act="import">⭱ Import JSON…</button>
          <button class="ed-btn warn" data-act="revert">⟲ Revert to Saved</button>
          <button class="ed-btn" data-act="rebake">⟳ Rebake terrain <kbd>B</kbd></button>
          <button class="ed-btn" data-act="game">▶ Open game ↗</button>
        </div>
      </div>
      <button class="ed-btn primary" data-act="save" title="Write src/world/level-layout.json (Ctrl+S)">💾 Save to project</button>`;
    top.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.snap) { this.snap = b.dataset.snap; this.refreshUi(); this.persist(); return; }
      if (b.dataset.ov) { this.toggleOverlay(b.dataset.ov); return; }
      const menu = $('#ed-file-menu');
      if (b.dataset.act !== 'menu') menu.classList.add('hidden');
      ({
        undo: () => this.undo(), redo: () => this.redo(), skate: () => this.toggleSkate(), help: () => this.toggleHelp(),
        autoy: () => { this.autoY = !this.autoY; this.refreshUi(); this.persist(); },
        menu: () => menu.classList.toggle('hidden'),
        export: () => this.exportDownload(), copy: () => this.exportCopy(), import: () => $('#ed-file').click(),
        revert: () => this.revertToSaved(), rebake: () => this.rebake(), save: () => this.saveToProject(),
        game: () => window.open('/', '_blank'),
      })[b.dataset.act]?.();
    });
    $('#ed-stale').addEventListener('click', () => this.rebake());
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.ed-menu')) $('#ed-file-menu').classList.add('hidden'); });
    $('#ed-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (f) this.importText(await f.text(), `import ${f.name}`);
    });

    // left: districts, minimap, palette
    const left = $('#ed-left');
    left.innerHTML = `
      <div class="ed-sec"><div class="ed-h">Districts <small>1–5</small></div>
        <div class="ed-districts">${DISTRICTS.map((d) => `<button class="ed-btn" data-zone="${d.id}" title="Jump camera (${d.key})">${d.name}</button>`).join('')}</div></div>
      <div class="ed-sec"><canvas id="ed-minimap" width="240" height="240" title="Click / drag to fly the camera"></canvas></div>
      <div class="ed-pal"><input class="ed-filter" id="ed-filter" placeholder="Filter pieces…" spellcheck="false"><div id="ed-palette"></div></div>`;
    left.addEventListener('click', (e) => {
      const z = e.target.closest('[data-zone]');
      if (z) return this.jumpDistrict(z.dataset.zone);
      const cyc = e.target.closest('[data-cyc]');
      if (cyc) { e.stopPropagation(); return this.cycleKind(JSON.parse(cyc.dataset.spec), +cyc.dataset.cyc); }
      const it = e.target.closest('[data-spec]');
      if (it) {
        const spec = JSON.parse(it.dataset.spec);
        const same = this.tool && specKey(this.tool) === specKey(spec);
        this.setTool(same ? null : spec);
      }
    });
    $('#ed-filter').addEventListener('input', (e) => { this.filter = e.target.value.trim().toLowerCase(); this.renderPalette(); });
    this.initMinimap();

    // right: inspector
    $('#ed-right').innerHTML = '<div class="ed-insp" id="ed-insp"></div>';
    $('#ed-insp').addEventListener('change', (e) => { const f = e.target.dataset.field; if (f) this.setField(f, e.target.value); });
    $('#ed-insp').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      ({
        dup: () => this.duplicate(), del: () => this.sel && this.deleteRef(this.sel), frame: () => this.frameSelection(),
        ground: () => this.snapSelectionToGround(), rotL: () => this.rotate(1, false), rotR: () => this.rotate(-1, false),
        fullBench: () => this.setField('bench0', -6.3) || this.setField('bench1', 6.3),
        selBlocked: () => { const b0 = this.blockedStatics()[0]; if (b0) this.select(b0, { frame: true }); },
      })[b.dataset.act]?.();
    });
    $('#ed-status').innerHTML = '<span>cursor <b id="st-xyz">—</b></span><span>cell <b id="st-cell">—</b></span><span id="st-zone">—</span>'
      + '<span class="hint"><span><kbd>WASD</kbd> pan</span><span><kbd>Q</kbd><kbd>E</kbd>/<kbd>RMB</kbd> orbit</span><span><kbd>R</kbd> rotate</span><span><kbd>Ctrl+D</kbd> dup</span><span><kbd>Del</kbd> delete</span><span><kbd>H</kbd> help</span><span id="st-fps"></span></span>';
    $('#ed-help').innerHTML = `<div class="ed-glass"><h2>LEVEL DESIGNER · SHORTCUTS</h2><div class="cols">${[
      ['Pan camera', 'WASD · LMB-drag empty ground · MMB-drag'], ['Fast pan', 'Shift + WASD'], ['Orbit', 'Q / E · RMB-drag · Alt+LMB-drag'],
      ['Zoom', 'Mouse wheel'], ['District jump', '1 – 5 · minimap click'], ['Select', 'LMB on a structure'], ['Move', 'LMB-drag a structure'],
      ['Nudge', 'Arrow keys: one snap step (Free 0.25 m) · Shift fine 0.25 / 0.1 m · ore 1 cell'], ['Rotate 90°', 'R'], ['Fine rotate 15°', 'Shift+R · Shift+wheel (statics: back 90°)'],
      ['Duplicate', 'Ctrl+D'], ['Delete', 'Del / Backspace / RMB-click'], ['Undo / Redo', 'Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z)'],
      ['Snap mode', 'G  (2m · 1m · 0.5m · 0.25m · Free) — every object type'], ['Ground snap Y', 'Y'], ['Frame selection', 'F'], ['Footprints / Collision / Grinds', 'V / C / L'],
      ['Save to project', 'Ctrl+S'], ['Export JSON', 'Ctrl+E'], ['Rebake terrain plinths', 'B'], ['Test skate', 'TAB (T respawn)'], ['Cancel / deselect', 'Esc'],
    ].map(([a, b]) => `<div class="k"><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>
      <p>Edits rebuild the kit art, benches / wing ledges, statics, the starter skate kit, ore pits, resource nodes, collision and grind
      lines live. Planter and ring-pylon plinths and the terrain launch kickers are baked into the
      terrain heightfield: when the <b>⟳ REBAKE</b> chip shows, press <b>B</b> to rebake (a quick reload that keeps your draft, camera
      and undo history). <b>Save to project</b> writes <code>src/world/level-layout.json</code>; the running game reloads with it.</p></div>`;
    $('#ed-help').addEventListener('click', (e) => { if (e.target.id === 'ed-help') this.toggleHelp(false); });
  }
  toggleHelp(on) {
    const el = $('#ed-help');
    el.classList.toggle('hidden', on === undefined ? !el.classList.contains('hidden') : !on);
  }
  cycleKind(spec, dir) {
    const refs = this.allRefs().filter((r) => specKey(specOfRef(r)) === specKey(spec));
    if (!refs.length) return this.toast('None placed yet', 'warn');
    let k = refs.findIndex((r) => sameRef(r, this.sel));
    k = k < 0 ? (dir > 0 ? 0 : refs.length - 1) : (k + dir + refs.length) % refs.length;
    this.setTool(null);
    this.select(refs[k], { frame: true });
  }
  refreshUi() {
    if (!$('#ed-dirty')) return;
    const dirty = this.isDirty();
    const d = $('#ed-dirty');
    d.className = `ed-chip ${dirty ? 'dirty' : 'clean'}`;
    d.textContent = dirty ? '● UNSAVED' : '✔ SAVED';
    $('#ed-stale').className = `ed-chip stale${plinthSig(LEVEL) === this.bakedPlinthSig ? ' hidden' : ''}`;
    for (const b of document.querySelectorAll('[data-snap]')) b.classList.toggle('on', b.dataset.snap === this.snap);
    for (const b of document.querySelectorAll('[data-ov]')) b.classList.toggle('on', !!this.overlays[b.dataset.ov]);
    $('[data-act="autoy"]').classList.toggle('on', this.autoY);
    $('[data-act="undo"]').disabled = !this.undoStack.length;
    $('[data-act="redo"]').disabled = !this.redoStack.length;
    $('[data-act="undo"]').title = this.undoStack.length ? `Undo ${this.undoStack.at(-1).label} (Ctrl+Z)` : 'Undo (Ctrl+Z)';
    $('[data-act="redo"]').title = this.redoStack.length ? `Redo ${this.redoStack.at(-1).label} (Ctrl+Y)` : 'Redo (Ctrl+Y)';
    $('[data-act="save"]').disabled = !DEV;
    if (!DEV) $('[data-act="save"]').title = 'Dev server only (npm run dev) — use File ▸ Export JSON';
    this.renderPalette();
    this.renderInspector();
  }
  renderPalette() {
    const pal = $('#ed-palette');
    if (!pal) return;
    const counts = new Map(), bad = new Map();
    for (const it of this.items) {
      const key = specKey(specOfRef(it.ref));
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (it.blocked) bad.set(key, (bad.get(key) ?? 0) + 1);
    }
    const f = this.filter;
    pal.innerHTML = PALETTE_GROUPS.map((g) => {
      const rows = g.kinds.map((k) => {
        const spec = paletteSpec(k), key = specKey(spec), fk = k.feature ? FEATURE_KINDS[k.feature] : null;
        const name = k.scenery ? SCENERY_KINDS[k.scenery].plural : fk ? fk.plural : staticName(k.type ?? k.starter);
        const sub = k.scenery ? '' : fk ? (fk.type ?? fk.list) : (k.type ?? k.starter);
        if (f && !`${name} ${sub} ${g.title}`.toLowerCase().includes(f)) return '';
        const color = specColor(spec);
        const armed = this.tool && specKey(this.tool) === key;
        const n = counts.get(key) ?? 0, nb = bad.get(key) ?? 0;
        const blurb = k.scenery ? SCENERY_KINDS[k.scenery].blurb : fk ? fk.blurb : (PIECES[k.type ?? k.starter]?.blurb ?? '');
        return `<div class="ed-item${armed ? ' armed' : ''}" data-spec='${JSON.stringify(spec)}' title="${esc(blurb)}${blurb ? '\n' : ''}Click to place · ◀ ▶ cycle placed ones">
          <span class="sw" style="background:${color};color:${color}"></span><span class="nm">${esc(name)}</span>
          <span class="ct${nb ? ' bad' : ''}" title="${nb ? `${nb} blocked (won't spawn)` : 'placed'}">${n}${nb ? '⚠' : ''}</span>
          <button class="cyc" data-cyc="-1" data-spec='${JSON.stringify(spec)}' title="Previous placed">◀</button><button class="cyc" data-cyc="1" data-spec='${JSON.stringify(spec)}' title="Next placed">▶</button></div>`;
      }).join('');
      if (!rows) return '';
      const total = g.kinds.reduce((a, k) => a + (counts.get(specKey(paletteSpec(k))) ?? 0), 0);
      return `<div class="ed-group"><div class="ed-group-t">${g.title}<small>${total}</small></div>${rows}</div>`;
    }).join('') || '<div class="ed-empty">No piece matches the filter.</div>';
  }
  renderInspector() {
    const el = $('#ed-insp');
    if (!el) return;
    const blocked = this.blockedStatics();
    const totals = `${this.items.length} placements · ${LEVEL.statics.length} statics · ${LEVEL.scrapPiles.length} scrap sites<br>${LEVEL.starter.length} starter skate · ${LEVEL.ore.length} ore pits · ${LEVEL.kickers.length} kickers · ${LEVEL.resources.length} resource nodes`;
    const ref = this.sel, e = entryOf(ref);
    if (!e) {
      el.innerHTML = `<div class="ed-sec"><div class="ed-h">Inspector</div><div class="ed-empty">
        <b>Click</b> a structure to select it, <b>drag</b> to move it.<br>Pick a piece in the palette to <b>place</b> new ones.<br><br>${totals}${this.lastRebuildMs ? `<br>last live rebuild ${this.lastRebuildMs.toFixed(0)} ms` : ''}</div>
        ${blocked.length ? `<div class="ed-warn">⚠ ${blocked.length} static placement(s) are blocked (overlap / out of bounds) and won't spawn in the game. <button class="ed-btn sm danger" data-act="selBlocked">Show</button></div>` : ''}</div>
        ${this.tool ? `<div class="ed-sec"><div class="ed-h">Placing</div><div class="ed-empty"><b>${esc(specLabel(this.tool))}</b>${this.tool.list === 'starter' ? ' <em>(starter kit)</em>' : ''}<br>
        Snap: ${SNAP_MODES.find((m) => m.id === this.snap).label}${this.tool.list in SCENERY_KINDS ? ` · yaw ${fmt(this.toolRy * DEG, 1)}°` : ` · rot ${this.toolRot}`}<br><kbd>R</kbd> rotate · <kbd>RMB</kbd>/<kbd>Esc</kbd> stop</div></div>` : ''}`;
      return;
    }
    const it = this.itemOf(ref), pose = it?.pose ?? this.poseOf(ref), scen = isScen(ref.list);
    const cell = { i: Math.floor((pose.x + HALF_W) / CELL), j: Math.floor((pose.z + HALF_H) / CELL) };
    const zone = MAP.zones.find((z) => z.id === zoneIdAtCell(cell.i, cell.j))?.name ?? '—';
    const num = (field, v, step = 0.5, ro = false) => `<input class="ed-in" type="number" step="${step}" data-field="${field}" value="${fmt(v, 3)}"${ro ? ' readonly tabindex="-1"' : ''}>`;
    let fields;
    const feat = isFeat(ref.list), fk = feat ? featureKind(ref.list, e) : null;
    const txt = (field, v, ph = '') => `<input class="ed-in" data-field="${field}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" spellcheck="false">`;
    const pick = (field, v, opts) => `<select class="ed-sel" data-field="${field}">${opts.map(([o, l]) => `<option value="${esc(o)}"${o === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const zoneSel = () => pick('f:zone', e.zone, MAP.zones.map((z) => [z.id, z.name]));
    const zoneHere = feat ? zoneIdAtCell(cell.i, cell.j) : null;
    if (feat) {
      const size = featureSize(ref.list, e);
      if (ref.list === 'ore') {
        fields = `
        <label>Cell i0,j0</label><div class="ed-row2">${num('f:i0', e.rect[0], 1)}${num('f:j0', e.rect[1], 1)}</div>
        <label>Size cells</label><div class="ed-row2">${num('size0', size[0] / CELL, 1)}${num('size1', size[1] / CELL, 1)}</div>
        <label>Rect</label><span class="ed-ro">[${e.rect.join(', ')}]${ref.index === 0 ? ' <em>· tutorial seam</em>' : ''}</span>`;
      } else if (ref.list === 'kickers') {
        fields = `
        <label>Id</label>${txt('f:id', e.id)}
        <label>x0, z0</label><div class="ed-row2">${num('f:x0', e.x0, this.nudgeStep(false))}${num('f:z0', e.z0, this.nudgeStep(false))}</div>
        <label>Size w,d</label><div class="ed-row2">${num('size0', size[0], 1)}${num('size1', size[1], 1)}</div>
        <label>Height h</label>${num('f:h', e.h, 0.1)}
        <label>Lip (high)</label>${pick('f:high', e.high, KICKER_HIGH.map((h) => [h, `${h} edge`]))}
        <label>Aim</label>${txt('f:aim', e.aim, 'what it launches onto')}`;
      } else if (e.type === 'carbon') {
        fields = `
        <label>Id</label>${txt('f:id', e.id)}
        <label>x0, z0</label><div class="ed-row2">${num('f:x0', e.x0, 0.5)}${num('f:z0', e.z0, 0.5)}</div>
        <label>Size w,d</label><div class="ed-row2">${num('size0', size[0], 0.5)}${num('size1', size[1], 0.5)}</div>
        <label>Deck Y</label>${num('f:y', e.y, 0.1)}
        <label>Axis</label>${pick('f:axis', e.axis, [['x', 'x (manual along X)'], ['z', 'z (manual along Z)']])}
        <label>Zone</label>${zoneSel()}`;
      } else if (e.type === 'copper') {
        fields = `
        <label>Id</label>${txt('f:id', e.id)}
        <label>Pos X</label>${num('f:x', e.x, 0.1)}<label>Pos Y</label>${num('f:y', e.y, 0.1)}<label>Pos Z</label>${num('f:z', e.z, 0.1)}
        <label>Facing °</label>${num('yaw', Math.atan2(e.nx, e.nz) * DEG, 15)}
        <label>Size w,h</label><div class="ed-row2">${num('f:w', e.w, 0.1)}${num('f:h', e.h, 0.1)}</div>
        <label>Floor Y</label>${num('f:floorY', e.floorY, 0.5)}
        <label>Zone</label>${zoneSel()}`;
      } else {
        fields = `
        <label>Id</label>${txt('f:id', e.id)}
        <label>Pos X</label>${num('f:x', e.x, 0.1)}<label>Pos Y</label>${num('f:y', e.y, 0.1)}<label>Pos Z</label>${num('f:z', e.z, 0.1)}
        <label>Span, r</label><div class="ed-row2">${num('f:span', e.span, 0.5)}${num('f:radius', e.radius, 0.1)}</div>
        <label>Axis</label>${pick('f:axis', e.axis, [['x', 'x'], ['z', 'z']])}
        <label>Floor Y</label>${num('f:floorY', e.floorY, 0.5)}
        <label>Drop Y</label><input class="ed-in" type="number" step="0.5" data-field="f:dropY" value="${e.dropY != null ? fmt(e.dropY, 3) : ''}" placeholder="— (none)">
        <label>Zone</label>${zoneSel()}`;
      }
      fields += `<label>World</label><span class="ed-ro">${fmt(pose.x, 1)}, ${fmt(pose.y, 2)}, ${fmt(pose.z, 1)} <em>· ${esc(zone)}</em></span>`;
    } else if (scen) {
      const kind = SCENERY_KINDS[ref.list];
      fields = `
        <label>Pos X</label>${num('x', e.x)}
        <label>Pos Y</label>${kind.autoY ? `<input class="ed-in" readonly value="${fmt(pose.y, 2)} (auto)">` : num('y', e.y, 0.1)}
        <label>Pos Z</label>${num('z', e.z)}
        <label>Yaw °</label>${num('ry', (e.ry ?? 0) * DEG, 15)}
        ${'s' in kind.template || e.s != null || ref.list === 'kiosks' ? `<label>Scale</label>${num('s', e.s ?? 1, 0.05)}` : ''}
        ${ref.list === 'planters' ? `<label>Wings</label><div class="ed-row2">${num('wings0', e.wings?.[0] ?? 0, 0.5)}${num('wings1', e.wings?.[1] ?? 0, 0.5)}</div>` : ''}
        ${ref.list === 'canopies' ? `<label>Bench</label><div class="ed-row2">${num('bench0', e.bench?.[0] ?? -6.3, 0.1)}${num('bench1', e.bench?.[1] ?? 6.3, 0.1)}</div>` : ''}
        <label>Cell</label><span class="ed-ro">(${cell.i}, ${cell.j}) <em>· ${esc(zone)}</em></span>`;
    } else {
      const types = ref.list === 'starter' ? STARTER_TYPES : Object.keys(STATIC_KINDS);
      fields = `
        <label>Type</label><select class="ed-sel" data-field="type">${types.map((t) => `<option value="${t}"${t === e.type ? ' selected' : ''}>${esc(staticName(t))}</option>`).join('')}</select>
        <label>Cell i,j</label><div class="ed-row2">${num('i', e.i, 0.125)}${num('j', e.j, 0.125)}</div>
        <label>Centre x,z m</label><div class="ed-row2">${num('wx', pose.x, this.nudgeStep(false))}${num('wz', pose.z, this.nudgeStep(false))}</div>
        <label>Corner x,z m</label><span class="ed-ro" data-ro="corner">${fmt(e.i * CELL - HALF_W, 3)}, ${fmt(e.j * CELL - HALF_H, 3)}</span>
        <label>Rot</label><select class="ed-sel" data-field="rot">${[0, 1, 2, 3].map((r) => `<option value="${r}"${r === e.rot ? ' selected' : ''}>${r} · ${r * 90}°</option>`).join('')}</select>
        <label>World</label><span class="ed-ro">${fmt(pose.x, 3)}, ${fmt(pose.y, 2)}, ${fmt(pose.z, 3)} <em>· ${esc(zone)}</em></span>
        ${ref.list === 'starter' ? '' : `<label>List</label><select class="ed-sel" data-field="list">${STATIC_LISTS.map((l) => `<option value="${l}"${l === ref.list ? ' selected' : ''}>${l}</option>`).join('')}</select>`}`;
    }
    const kindName = kindLabel(ref);
    const blurb = scen ? SCENERY_KINDS[ref.list].blurb : fk ? fk.blurb : PIECES[e.type]?.blurb ?? '';
    const cat = scen ? 'Scenery' : ref.list === 'starter' ? 'Starter Skate' : ref.list === 'ore' ? 'Ore Pit' : ref.list === 'kickers' ? 'Terrain Kicker' : ref.list === 'resources' ? 'Resource Node'
      : { props: 'Static Prop', scrap: 'Collectible Scrap', landmarks: 'Landmark', dispatch: 'Dispatch Terminal' }[STATIC_KINDS[e.type]?.group] ?? 'Static';
    const startZone = ref.list === 'starter' ? MAP.zones.find((z) => z.id === zoneIdAtCell(e.i, e.j)) : null;
    el.innerHTML = `
      <div class="ed-sec">
        <div class="ed-title"><span class="sw" style="background:${kindColor(ref)};color:${kindColor(ref)}"></span><b>${esc(kindName)}</b></div>
        <div class="ed-sub">${cat} · <code>${scen ? `scenery.${ref.list}` : ref.list}[${ref.index}]</code>${scen || !e.type ? '' : ` · <code>${e.type}</code>`}${e.id ? ` · <code>${esc(e.id)}</code>` : ''}</div>
        ${blurb ? `<div class="ed-sub">${esc(blurb)}</div>` : ''}
        ${it?.blocked ? '<div class="ed-warn">⚠ BLOCKED: the world can\'t place this static here (overlap / out of bounds), so it won\'t spawn in the game. Move it.</div>' : ''}
        ${ref.list === 'statics' && e.type === 'ledge' ? '<div class="ed-note">Fixed Dispatch Terminal (2 hubs: Harbor Pier + NW Freight Station): its rail exit is lined up with a HUB_QUARTERS backstop in terrain.js — moving it leaves that backstop behind.</div>' : ''}
        ${(ref.list === 'planters' || ref.list === 'ringPylons') && plinthSig(LEVEL) !== this.bakedPlinthSig ? '<div class="ed-note">Its terrain plinth is baked — press <b>B</b> to rebake after moving.</div>' : ''}
        ${ref.list === 'kickers' ? `<div class="ed-note">${plinthSig(LEVEL) !== this.bakedPlinthSig ? '⟳ Terrain is stale: the wedge is baked into the heightfield — press <b>B</b> to rebake (the skin + steel lip already show the edit).' : 'Baked into the terrain heightfield: edits need a rebake (<b>B</b>).'}</div>` : ''}
        ${startZone && !startZone.unlocked ? `<div class="ed-warn">⚠ ${esc(startZone.name)} is locked on a new game: starter pieces only spawn in unlocked districts (Harbor Plaza).</div>` : ''}
        ${ref.list === 'resources' && zoneHere && zoneHere !== e.zone ? `<div class="ed-note">Sits in <b>${esc(MAP.zones.find((z) => z.id === zoneHere)?.name ?? zoneHere)}</b> but is gated by zone <code>${esc(e.zone)}</code> — set Zone if it moved districts.</div>` : ''}
      </div>
      <div class="ed-sec"><div class="ed-h">Transform <small>${scen ? 'world m · deg' : feat ? (ref.list === 'ore' ? 'grid cells' : 'world m') : 'grid cells (2 m, fractional ok)'}</small></div><div class="ed-grid">${fields}</div></div>
      <div class="ed-sec"><div class="ed-h">Note</div><input class="ed-in" data-field="note" value="${esc(e.note ?? '')}" placeholder="designer note (saved in the JSON)"></div>
      <div class="ed-sec"><div class="ed-acts">
        <button class="ed-btn sm" data-act="rotL" title="R">⟲ 90°</button><button class="ed-btn sm" data-act="rotR" title="Shift+R">⟳ 90°</button>
        ${scen && 'y' in e ? '<button class="ed-btn sm" data-act="ground" title="Snap Y to the ground">⤓ Ground</button>' : ''}
        ${ref.list === 'canopies' && e.bench ? '<button class="ed-btn sm" data-act="fullBench">Full bench</button>' : ''}
        <button class="ed-btn sm" data-act="frame" title="F">◎ Frame</button>
        <button class="ed-btn sm" data-act="dup" title="Ctrl+D">⧉ Duplicate</button>
        <button class="ed-btn sm danger" data-act="del" title="Del">✕ Delete</button></div></div>`;
  }
  refreshInspectorValues() {
    // cheap live update of the transform fields while dragging
    const e = entryOf(this.sel);
    if (!e) return;
    for (const k of ['x', 'y', 'z']) { const inp = document.querySelector(`#ed-insp [data-field="${k}"]`); if (inp && e[k] != null) inp.value = fmt(e[k], 3); }
    for (const k of ['x', 'y', 'z', 'x0', 'z0']) { const inp = document.querySelector(`#ed-insp [data-field="f:${k}"]`); if (inp && e[k] != null) inp.value = fmt(e[k], 3); }
    for (const k of ['i', 'j']) { const inp = document.querySelector(`#ed-insp [data-field="${k}"]`); if (inp && e[k] != null) inp.value = fmt(e[k], 3); }
    if (e.rect) for (const [k, v] of [['i0', e.rect[0]], ['j0', e.rect[1]]]) { const inp = document.querySelector(`#ed-insp [data-field="f:${k}"]`); if (inp) inp.value = v; }
  }
  updateStatus() {
    const g = this.cursor;
    const xyz = $('#st-xyz');
    if (!xyz) return;
    if (g) {
      const i = Math.floor((g.x + HALF_W) / CELL), j = Math.floor((g.z + HALF_H) / CELL);
      xyz.textContent = `${fmt(g.x, 1)}, ${fmt(g.y, 2)}, ${fmt(g.z, 1)}`;
      $('#st-cell').textContent = `${i}, ${j}`;
      $('#st-zone').textContent = MAP.zones.find((z) => z.id === zoneIdAtCell(i, j))?.name ?? 'outside the districts';
    }
    if (this.fps) $('#st-fps').textContent = `${this.fps.toFixed(0)} fps`;
  }
  toast(text, kind = 'info', ms = kind === 'err' ? 5200 : 2600) {
    const box = $('#ed-toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `ed-toast ${kind}`;
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }

  // ======================================================================================== minimap
  initMinimap() {
    const cv = $('#ed-minimap'), N = cv.width;
    this.mm = { cv, ctx: cv.getContext('2d'), N, base: document.createElement('canvas') };
    const base = this.mm.base; base.width = base.height = N;
    const bc = base.getContext('2d'), img = bc.createImageData(N, N);
    const span = HALF_W * 2 + 40, x0 = -HALF_W - 20;
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const x = x0 + (px + 0.5) / N * span, z = x0 + (py + 0.5) / N * span, k = (py * N + px) * 4;
      const inside = Math.abs(x) < HALF_W && Math.abs(z) < HALF_H;
      const h = inside ? this.groundAt(x, z) : 18;
      const water = inside && this.terrain.isWaterAt?.(x, z);
      const shade = (h + 6) / 26;
      const [r, g, b] = water ? [22, 62, 92] : [34 + shade * 70, 46 + shade * 80, 64 + shade * 84];
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    bc.putImageData(img, 0, 0);
    bc.strokeStyle = 'rgba(54,226,255,0.35)'; bc.lineWidth = 1;
    for (const z of MAP.zones) for (const r of [z.rect, ...(z.rects ?? [])]) {
      const [a, b] = this.mmXY(-HALF_W + r[0] * CELL, -HALF_H + r[1] * CELL), [c, d] = this.mmXY(-HALF_W + (r[2] + 1) * CELL, -HALF_H + (r[3] + 1) * CELL);
      bc.strokeRect(a + 0.5, b + 0.5, c - a, d - b);
    }
    const go = (e) => {
      const r = cv.getBoundingClientRect();
      const x = x0 + ((e.clientX - r.left) / r.width) * span, z = x0 + ((e.clientY - r.top) / r.height) * span;
      this.jumpTo(x, z);
    };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); this.mm.down = true; go(e); });
    cv.addEventListener('pointermove', (e) => { if (this.mm.down) go(e); });
    cv.addEventListener('pointerup', () => { this.mm.down = false; });
  }
  mmXY(x, z) {
    const N = this.mm.N, span = HALF_W * 2 + 40, x0 = -HALF_W - 20;
    return [((x - x0) / span) * N, ((z - x0) / span) * N];
  }
  drawMinimap() {
    const mm = this.mm;
    if (!mm) return;
    const { ctx, N } = mm;
    ctx.drawImage(mm.base, 0, 0);
    for (const it of this.items) {
      const [x, y] = this.mmXY(it.pose.x, it.pose.z);
      ctx.fillStyle = it.blocked ? '#ff4d5e' : kindColor(it.ref);
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    const sel = this.sel && this.itemOf(this.sel);
    if (sel) {
      const [x, y] = this.mmXY(sel.pose.x, sel.pose.z);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke();
    }
    // camera: target + view direction wedge
    const c = this.mode === 'skate' && this.skate ? { x: this.skate.skater.pos.x, z: this.skate.skater.pos.z, yaw: this.skateCam.yaw } : { x: this.cam.target.x, z: this.cam.target.z, yaw: this.cam.yaw };
    const [cx, cy] = this.mmXY(c.x, c.z), L = 16;
    ctx.fillStyle = 'rgba(54,226,255,0.22)'; ctx.strokeStyle = '#36e2ff'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(c.yaw - 0.45) * L, cy + Math.cos(c.yaw - 0.45) * L);
    ctx.lineTo(cx + Math.sin(c.yaw + 0.45) * L, cy + Math.cos(c.yaw + 0.45) * L);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(196,218,232,0.75)'; ctx.font = '600 10px Rajdhani, sans-serif'; ctx.fillText('N', N / 2 - 3, 10);
  }
}

// ---------------------------------------------------------------------------------------------- helpers
const _up = new THREE.Vector3(0, 1, 0);
function lineMesh(pos, col, { opacity = 1, onTop = false } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, depthTest: !onTop, depthWrite: false, toneMapped: false, fog: false }));
  m.renderOrder = onTop ? 20 : 10;
  m.frustumCulled = false;
  m.userData.noOutline = true;
  return m;
}
/** Everything baked into the terrain heightfield / mesh: planter + ring-pylon plinths and the launch kickers. */
function plinthSig(L) {
  return JSON.stringify([L.scenery.planters.map((p) => [p.x, p.z, p.ry]), L.scenery.ringPylons.map((p) => [p.x, p.z, p.ry]),
    (L.kickers ?? []).map((k) => [k.x0, k.z0, k.x1, k.z1, k.high, k.h])]);
}
/** Free-placed (water is the only veto) vs grid-placed (overlap veto) palette spec. */
function spec0IsFree(spec) { return spec.list in SCENERY_KINDS || isFeat(spec.list); }
/** Palette catalog entry -> tool spec (see specOfRef). */
function paletteSpec(k) {
  if (k.scenery) return { list: k.scenery };
  if (k.starter) return { list: 'starter', type: k.starter };
  if (k.feature) { const fk = FEATURE_KINDS[k.feature]; return fk.type ? { list: fk.list, type: fk.type } : { list: fk.list }; }
  return { type: k.type };
}
function orderedEntry(e) {
  const out = {};
  for (const k of ['x', 'y', 'z', 'ry', 's', 'bench', 'wings', 'note']) if (e[k] !== undefined) out[k] = e[k];
  return out;
}
function readState() {
  try { return JSON.parse(sessionStorage.getItem(STATE_KEY) || '{}') || {}; } catch { return {}; }
}
