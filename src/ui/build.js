// Build mode: Hybrid Freeform + Smart Magnetic Snapping + Auto-Foundation placement (mouse or gamepad).
import * as THREE from 'three';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H, RAIL_Y, ITEMS, FLAVORS } from '../config.js';
import { PIECES, PIECE_ORDER, buildPieceMesh } from '../world/pieces.js';
import { railSegmentGeometry } from '../world/pieces/skate.js';
import { machineLabelInfo } from '../game/machines.js';
import { pieceLook, STASH_META } from '../game/progression.js';
import { pieceYaw, normalizeAngle, sampleFreeRailPoints } from '../world/snap.js';

/**
 * Placement-ghost overlay for crafting halls: a big amber INTAKE arrow driving into the v = 0 front mouth and a
 * solid mint OUTPUT BAY pad + outward arrow on the 90° right-hand flank (u < 0; local piece space, rides the preview's yaw).
 */
function hallFlowGuides(def) {
  const g = new THREE.Group(); g.name = 'hallFlow';
  const W = def.fw * CELL, D = def.fd * CELL, z = def.outputZone, at = (u, v) => [u - W / 2, 0.12, v - D / 2];
  const arrowShape = (len, w) => {
    const s = new THREE.Shape();
    s.moveTo(-w * 0.28, 0); s.lineTo(w * 0.28, 0); s.lineTo(w * 0.28, len * 0.55); s.lineTo(w * 0.5, len * 0.55);
    s.lineTo(0, len); s.lineTo(-w * 0.5, len * 0.55); s.lineTo(-w * 0.28, len * 0.55); s.closePath();
    return new THREE.ShapeGeometry(s);
  };
  const flat = (geo, mat, u, v, yaw) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.rotation.set(-Math.PI / 2, 0, yaw); mesh.position.set(...at(u, v));
    mesh.renderOrder = 3; g.add(mesh); return mesh;
  };
  const intakeMat = new THREE.MeshBasicMaterial({ color: 0xffd624, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const padMat = new THREE.MeshBasicMaterial({ color: 0x5cffd0, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  // Shape +Y maps to local -v after the -90° X tilt: yaw π points the intake arrow into the hall (+v).
  flat(arrowShape(3.2, 2.2), intakeMat, def.intakeU ?? W / 2, -3.6, Math.PI);
  flat(new THREE.PlaneGeometry(z.u1 - z.u0, z.v1 - z.v0), padMat, (z.u0 + z.u1) / 2, (z.v0 + z.v1) / 2, 0);
  // Outward arrow from the side wall across the pad (-u: the rider's right when facing the intake).
  flat(arrowShape(2.4, 1.4), intakeMat.clone(), z.u1 + 0.2, (z.v0 + z.v1) / 2, Math.PI / 2).material.color.set(0x5cffd0);
  g.userData.padMat = padMat;
  return g;
}

export function pieceCategory(def) {
  if (!def) return 'skate';
  return def.category ?? (def.machine ? 'factory' : 'skate');
}

function stashContents(m) {
  const bag = m?.items || m?.stash || m?.buf || m?.contents;
  return Array.isArray(bag) ? bag : [];
}

function statusText(info) {
  const st = info?.status;
  if (st == null) return '';
  if (typeof st === 'string') return st;
  return st.label || st.text || st.reason || '';
}

function starveOf(info) {
  const st = info?.status;
  return st?.starve || info?.starve || null;
}

function starveLine(starve) {
  if (!starve) return '';
  const why = starve.kind === 'input' ? (starve.items || []).map((x) => String(x).toUpperCase()).join(' + ') || 'input'
    : starve.kind === 'energy' ? (starve.flavors || []).map((x) => String(x).toUpperCase()).join(' + ') || 'energy'
    : 'output';
  const sec = starve.seconds != null ? ` ${Math.round(starve.seconds)}s` : '';
  return `<br><span class="warn">STARVE ${starve.kind || ''} ${why}${sec}</span>`;
}

const UNDO_MAX = 15;
const SNAP_MODES = ['smart', 'grid', 'free'];
const ANGLE_STEP = Math.PI / 12;      // 15° steps in Smart / Free mode
const FINE_ANGLE_STEP = Math.PI / 36; // 5° fine steps with Shift+Wheel

function cloneMachine(m) {
  if (!m) return null;
  try { return structuredClone({ ...m, recipe: undefined }); }
  catch { return JSON.parse(JSON.stringify({ ...m, recipe: undefined })); }
}

/** Crafting-machine boost tag (OVERDRIVE / REDLINE / HOT CIRCUIT) from machines.js state / machineLabelInfo(m). */
function boostTags(m, info) {
  const tags = [];
  const tier = Number(info?.overclockTier ?? m?.overclockTier ?? 0);
  const mul = Number(info?.speedMul ?? m?.speedMul ?? 1);
  const charge = Number(info?.overclock ?? m?.overclock ?? 0);
  const left = charge > 0 ? ` ${Math.ceil(charge)}s` : '';
  if (tier === 2) tags.push(`<span class="warn">REDLINE 2.25×${left}</span>`);
  else if (tier === 1) tags.push(`<span style="color:#ffb347">OVERDRIVE 1.5×${left}</span>`);
  const cb = Number(info?.circuitBonus ?? m?.circuitBonus ?? 0), ct = Number(info?.circuitTimer ?? m?.circuitTimer ?? 0);
  if (cb > 0 || ct > 0) tags.push(`<span style="color:#ff5a3a">HOT CIRCUIT${cb > 0 ? ` +${Math.round(cb * 100)}%` : ''}${ct > 0 ? ` ${Math.ceil(ct)}s` : ''}</span>`);
  if (mul > 1.01 && tags.length) tags.push(`<span style="color:#ffd624">${mul.toFixed(2)}× SPEED</span>`);
  return tags.length ? `<br>${tags.join(' · ')}` : '';
}

function catalog() {
  const seen = new Set();
  const out = [];
  for (const t of PIECE_ORDER) {
    const def = pieceLook(t);
    if (def && !def.static && !def.fixed) { seen.add(t); out.push(t); }
  }
  for (const t of Object.keys(PIECES)) {
    if (seen.has(t) || PIECES[t].static || PIECES[t].fixed) continue;
    out.push(t);
  }
  if (!seen.has('stash')) out.push('stash');
  return out;
}

export class BuildController {
  constructor(game) {
    this.g = game;
    this.tool = 'rail';
    this.cat = 'skate';
    this.snapMode = 'smart'; // 'smart' | 'grid' | 'free'
    this.placeYaw = Math.PI / 2;
    this.rot = 1;
    // Live rotation telemetry for the HUD: { freeRotating, angleDeg, rotLock }
    this.rotState = { freeRotating: false, angleDeg: 90, rotLock: true };
    this._rotHold = 0;          // seconds the rotate button has been held
    this._rotRaw = this.placeYaw; // unsnapped yaw accumulator while free-rotating
    this._rotShiftAtPress = false;
    this._mouseDX = 0;
    this.altHeld = false;
    this.target = new THREE.Vector3();
    this.dist = 52;
    this.yaw = 0;
    this.yawTarget = 0;
    this.pitch = 0.98;
    this.mouse = new THREE.Vector2();
    this.client = { x: 0, y: 0 };
    this.hover = null;      // { i, j }
    this.hoverPos = null;   // { x, y, z }
    this.dragStart = null;      // { i, j } for grid rail drag
    this.dragRailStart = null;  // { x, y, z, snapped } for freeform rail drag
    this._touches = new Map();  // pointerId → {x, y} while a finger is down (pan / pinch / tap-to-place)
    this._touchMoved = false;
    this._touchRailArmed = false; // tap-1 sets rail start anchor on touch; tap-2 commits after panning
    this._pinchMid = null;
    this._pinch0 = 0;
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.active = false;
    this.padCursor = null;
    this.previewCache = new Map();
    this.undoStack = [];
    this._confirmDel = null;
    this._lastPose = null;
    this._lastRailPts = null;
    this._previewBreaks = [];

    const scene = game.scene;
    this.previewRoot = new THREE.Group();
    scene.add(this.previewRoot);

    // Cursor outline (grid square in GRID mode, reticle ring in SMART/FREE mode)
    const sq = new THREE.EdgesGeometry(new THREE.PlaneGeometry(CELL, CELL));
    this.cursor = new THREE.LineSegments(sq, new THREE.LineBasicMaterial({ color: 0xffd624, toneMapped: false }));
    this.cursor.rotation.x = -Math.PI / 2;
    this.previewRoot.add(this.cursor);

    const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
    this.reticle = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x18d8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    this.reticle.rotation.x = -Math.PI / 2;
    this.previewRoot.add(this.reticle);

    // Footprint fill (uses YXZ order so rotation.y spins cleanly on the XZ plane)
    this.fill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x8a9a3a, transparent: true, opacity: 0.28, depthWrite: false, toneMapped: false }),
    );
    this.fill.rotation.order = 'YXZ';
    this.fill.rotation.x = -Math.PI / 2;
    this.fill.position.y = 0.04;
    this.previewRoot.add(this.fill);

    // Live auto-foundation plinth preview (shown when hovering sloped/curved terrain)
    this.plinthPrev = new THREE.Group();
    const pBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.plinthFill = new THREE.Mesh(pBoxGeo, new THREE.MeshBasicMaterial({ color: 0x18d8ff, transparent: true, opacity: 0.34, depthWrite: false, toneMapped: false }));
    this.plinthWire = new THREE.LineSegments(new THREE.EdgesGeometry(pBoxGeo), new THREE.LineBasicMaterial({ color: 0x7ef3ff, toneMapped: false }));
    this.plinthPrev.add(this.plinthFill, this.plinthWire);
    this.plinthPrev.visible = false;
    this.previewRoot.add(this.plinthPrev);

    // Magnetic snap alignment guide lines
    this.snapLinesGeo = new THREE.BufferGeometry();
    this.snapLinesMat = new THREE.LineBasicMaterial({ color: 0x18d8ff, transparent: true, opacity: 0.9, toneMapped: false });
    this.snapLines = new THREE.LineSegments(this.snapLinesGeo, this.snapLinesMat);
    this.snapLines.frustumCulled = false;
    this.snapLines.visible = false;
    this.previewRoot.add(this.snapLines);

    // Grid rail drag preview pool
    this.railPrev = [];
    this.railPrevMat = new THREE.MeshBasicMaterial({ color: 0xffd624, transparent: true, opacity: 0.65, depthWrite: false, toneMapped: false });

    // Freeform 3D rail preview group + endpoint magnet rings
    this.freeRailPrevGroup = new THREE.Group();
    this.previewRoot.add(this.freeRailPrevGroup);
    this.freeRailPrevMat = new THREE.MeshBasicMaterial({ color: 0xffd624, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false });
    this.railEndRingA = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.42, 20),
      new THREE.MeshBasicMaterial({ color: 0x18d8ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }),
    );
    this.railEndRingA.rotation.x = -Math.PI / 2;
    this.railEndRingB = this.railEndRingA.clone();
    this.railEndRingB.material = this.railEndRingA.material.clone();
    this.railEndRingA.visible = this.railEndRingB.visible = false;
    this.previewRoot.add(this.railEndRingA, this.railEndRingB);

    // Delete highlight line for freeform rails
    this.delRailGeo = new THREE.BufferGeometry();
    this.delRailLine = new THREE.Line(this.delRailGeo, new THREE.LineBasicMaterial({ color: 0xe04248, toneMapped: false }));
    this.delRailLine.frustumCulled = false;
    this.delRailLine.visible = false;
    this.previewRoot.add(this.delRailLine);

    // Grid overlay
    const gridGeo = new THREE.BufferGeometry();
    const gp = [];
    for (let i = 0; i <= GRID_W; i++) gp.push(-HALF_W + i * CELL, 0.02, -HALF_H, -HALF_W + i * CELL, 0.02, HALF_H);
    for (let j = 0; j <= GRID_H; j++) gp.push(-HALF_W, 0.02, -HALF_H + j * CELL, HALF_W, 0.02, -HALF_H + j * CELL);
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    this.gridMat = new THREE.LineBasicMaterial({ color: 0x8a7a62, transparent: true, opacity: 0.22, toneMapped: false });
    this.grid = new THREE.LineSegments(gridGeo, this.gridMat);
    scene.add(this.grid);
    this.previewRoot.visible = false;
    this.grid.visible = false;

    const dom = game.renderer.domElement;
    dom.addEventListener('pointermove', (e) => this.onMove(e));
    dom.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => this.onUp(e));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Alt') this.altHeld = true;
      if (!this.active || e.repeat) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') { e.preventDefault(); this.undo(); }
    });
    window.addEventListener('keyup', (e) => { if (e.key === 'Alt') this.altHeld = false; });
    window.addEventListener('blur', () => { this.altHeld = false; });
    window.addEventListener('mousemove', (e) => { if (this.active) this._mouseDX += e.movementX || 0; });
    dom.addEventListener('wheel', (e) => {
      if (!this.active && game.mode !== 'factory') return;
      if (this.active && e.shiftKey && this.effectiveSnapMode() !== 'grid') {
        this.rotateBy(-Math.sign(e.deltaY) * FINE_ANGLE_STEP, true);
        return;
      }
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + Math.sign(e.deltaY) * 0.1), 14, 190);
    }, { passive: true });
  }

  effectiveSnapMode() {
    return this.altHeld && this.snapMode === 'smart' ? 'free' : this.snapMode;
  }

  cycleSnapMode() {
    const i = SNAP_MODES.indexOf(this.snapMode);
    this.snapMode = SNAP_MODES[(i + 1) % SNAP_MODES.length];
    if (this.snapMode === 'grid') {
      this.rot = ((Math.round(this.placeYaw / (Math.PI / 2)) % 4) + 4) % 4;
      this.placeYaw = (this.rot * Math.PI) / 2;
    }
    this._syncGridVisual();
    this.g.sfx.click();
    const msg = this.snapMode === 'smart' ? 'SNAP: SMART (magnetic + 15° · hold Alt for free)'
      : this.snapMode === 'grid' ? 'SNAP: GRID (2m cells · 90°)'
        : 'SNAP: FREEFORM (no magnet)';
    this.g.hud.toast(msg, 'info');
  }

  rotateBy(delta, silent = false) {
    this.placeYaw = normalizeAngle(this.placeYaw + delta);
    this.rot = ((Math.round(this.placeYaw / (Math.PI / 2)) % 4) + 4) % 4;
    this._syncRotState();
    if (!silent) this.g.sfx.click();
  }

  _syncRotState() {
    const rs = this.rotState;
    rs.angleDeg = ((Math.round((normalizeAngle(this.placeYaw) * 180) / Math.PI * 10) / 10) % 360 + 360) % 360;
    rs.rotLock = this.rotLock !== false;
  }

  /** Hold-to-free-rotate / tap-for-90° handling. Called once per frame from update(). */
  _updateRotate(dt, input, usingPad, held, shift) {
    const rs = this.rotState;
    const mouseDX = this._mouseDX; this._mouseDX = 0;
    if (input.framePressed.has('KeyL') && this.active) {
      this.rotLock = !(this.rotLock !== false);
      this.g.hud.toast(this.rotLock ? 'ROTATE LOCK: 15° detents' : 'ROTATE LOCK: OFF (free angle)', 'info');
    }
    const pressed = held && !this._rotWasHeld;
    const released = !held && this._rotWasHeld;
    this._rotWasHeld = held;
    if (pressed) {
      this._rotHold = 0;
      this._rotShiftAtPress = shift;
      this._rotRaw = this.placeYaw;
    }
    if (held) {
      this._rotHold += dt;
      const rsx = usingPad ? input.rightStick().x : 0;
      const move = usingPad ? rsx : mouseDX;
      if (!rs.freeRotating && (this._rotHold > 0.16 || Math.abs(move) > (usingPad ? 0.25 : 2))) {
        rs.freeRotating = true;
        this._rotRaw = this.placeYaw;
      }
      if (rs.freeRotating) {
        this._rotRaw += usingPad ? -rsx * dt * 3.2 : mouseDX * 0.012;
        const modLock = (this.rotLock !== false) !== (shift || this.altHeld) ; // Shift/Alt inverts lock
        const lock = this.effectiveSnapMode() === 'grid' ? Math.PI / 2 : (modLock ? ANGLE_STEP : 0);
        const yaw = lock ? Math.round(this._rotRaw / lock) * lock : this._rotRaw;
        if (lock && yaw !== this.placeYaw) this.g.sfx.click();
        this.placeYaw = normalizeAngle(yaw);
        this.rot = ((Math.round(this.placeYaw / (Math.PI / 2)) % 4) + 4) % 4;
        rs.rotLock = !!lock;
      }
    }
    if (released) {
      if (!rs.freeRotating) {
        const q = Math.PI / 2, k = Math.round(this.placeYaw / q) + (this._rotShiftAtPress ? -1 : 1);
        this.rotateBy(k * q - this.placeYaw);
      }
      rs.freeRotating = false;
    }
    this._syncRotState();
    if (rs.freeRotating) rs.rotLock = !!(this.effectiveSnapMode() === 'grid' || ((this.rotLock !== false) !== (shift || this.altHeld)));
  }

  snapAngleDeg() {
    return Math.round((normalizeAngle(this.placeYaw) * 180) / Math.PI) % 360;
  }

  _syncGridVisual() {
    if (!this.active) { this.grid.visible = false; return; }
    const eff = this.effectiveSnapMode();
    if (eff === 'grid') { this.grid.visible = true; this.gridMat.opacity = 0.24; }
    else if (eff === 'smart') { this.grid.visible = true; this.gridMat.opacity = 0.08; }
    else { this.grid.visible = false; }
  }

  enter(focus) {
    if (focus) {
      this.target.set(focus.x, 0, focus.z);
      this.yaw = this.yawTarget = Math.round(this.g.camYaw / (Math.PI / 2)) * (Math.PI / 2);
    }
    for (const gh of this.g.ghosts) gh.pathLine.visible = true;
    if (this.g.mode === 'factory') return;
    this.active = true;
    this.previewRoot.visible = true;
    this._syncGridVisual();
    this.padCursor = null;
    this.refreshHotbar();
  }

  exit() {
    this.active = false;
    this.follow = null;
    this._rotWasHeld = this.rotState.freeRotating = false;
    this._mouseDX = 0;
    this.snapLines.visible = this.cursor.visible = this.reticle.visible = false;
    this.dragStart = null;
    this.dragRailStart = null;
    this._touchRailArmed = false;
    this._touches.clear();
    this._pinch0 = 0;
    this._pinchMid = null;
    this.altHeld = false;
    this.previewRoot.visible = false;
    this.grid.visible = false;
    for (const gh of this.g.ghosts) gh.showPath(false);
    this.clearRailPreview();
    this.g.hud.tooltip(null);
  }

  get touchRailPending() {
    return this._touchRailArmed && (!!this.dragStart || !!this.dragRailStart);
  }

  cancelTouchRail() {
    this._touchRailArmed = false;
    this.dragStart = null;
    this.dragRailStart = null;
    this.clearRailPreview();
  }

  refreshPalette() { this.refreshHotbar(); }

  toolsInCat(cat = this.cat) {
    return [...catalog().filter((t) => pieceCategory(pieceLook(t)) === cat), 'delete'];
  }

  isUnlocked(type) {
    if (type === 'delete') return true;
    const p = this.g.progression;
    if (p) return p.isPieceUnlocked(type);
    return true;
  }

  pick(t) {
    if (t !== 'delete' && pieceLook(t) && pieceCategory(pieceLook(t)) !== this.cat) {
      this.cat = pieceCategory(pieceLook(t));
    }
    if (!this.isUnlocked(t)) {
      const why = this.g.progression?.lockReason(t) || 'a later contract';
      this.g.hud.toast(`🔒 Locked — ${why}`, 'warn');
      this.g.sfx.bump();
      this.refreshHotbar();
      return;
    }
    this.tool = t;
    this.dragStart = null;
    this.dragRailStart = null;
    this._touchRailArmed = false;
    this.g.sfx.click();
    this.refreshHotbar();
  }

  setCat(cat) {
    if (cat === this.cat) return;
    this.cat = cat;
    const tools = this.toolsInCat();
    if (!tools.includes(this.tool)) {
      const first = tools.find((t) => t !== 'delete' && this.isUnlocked(t)) || 'delete';
      this.tool = first;
    }
    this.dragStart = null;
    this.dragRailStart = null;
    this._touchRailArmed = false;
    this.g.sfx.click();
    this.refreshHotbar();
  }

  cycleTool(dir) {
    const tools = this.toolsInCat();
    const open = tools.filter((t) => this.isUnlocked(t));
    if (!open.length) return;
    const i = Math.max(0, open.indexOf(this.tool));
    this.pick(open[(i + dir + open.length) % open.length]);
  }

  refreshHotbar() {
    const tools = this.toolsInCat();
    const locked = {}, lockWhy = {};
    for (const t of tools) {
      if (t !== 'delete' && !this.isUnlocked(t)) {
        locked[t] = true;
        lockWhy[t] = this.g.progression?.lockReason(t) || 'Locked';
      }
    }
    this.g.hud.hotbar(this.tool, (t) => this.pick(t), {
      tools, cat: this.cat, locked, lockWhy, onCat: (c) => this.setCat(c),
    });
  }

  cameraPose() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const pos = new THREE.Vector3(
      this.target.x - Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp * this.dist,
      this.target.z - Math.cos(this.yaw) * cp * this.dist,
    );
    return { pos, look: this.target.clone() };
  }

  _pointerToMouse(e) {
    this.client.x = e.clientX; this.client.y = e.clientY;
    const r = this.g.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    if (!this.g.input.fromTouch(e)) {
      this.g.input.lastDevice = 'keyboard';
      this.g.input._mouseAt = performance.now();
    }
  }

  _applyHover(hit) {
    const w = this.g.world;
    this.hover = null;
    this.hoverPos = null;
    if (hit && w.inBounds(hit.x, hit.z)) {
      this.hoverPos = { x: hit.x, y: hit.y, z: hit.z };
      const c = w.cellOf(hit.x, hit.z);
      if (w.inGrid(c.i, c.j)) this.hover = c;
    }
  }

  _pinchDist() {
    const pts = [...this._touches.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  _pinchCenter() {
    const pts = [...this._touches.values()];
    if (pts.length < 2) return null;
    return { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
  }

  _panByPixels(dx, dy) {
    this.follow = null;
    const k = this.dist * 0.0022;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    this.target.x = THREE.MathUtils.clamp(this.target.x + (-rx * dx + fx * dy) * k, -HALF_W, HALF_W);
    this.target.z = THREE.MathUtils.clamp(this.target.z + (-rz * dx + fz * dy) * k, -HALF_H, HALF_H);
  }

  onMove(e) {
    this._pointerToMouse(e);
    if (e.pointerType === 'touch' && this._touches.has(e.pointerId)) {
      this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._touches.size >= 2) {
        const d = this._pinchDist();
        if (this._pinch0 > 0 && d > 0) {
          this.dist = THREE.MathUtils.clamp(this.dist * (this._pinch0 / d), 14, 190);
          this._pinch0 = d;
        }
        const mid = this._pinchCenter();
        if (mid && this._pinchMid) this._panByPixels(mid.x - this._pinchMid.x, mid.y - this._pinchMid.y);
        this._pinchMid = mid;
        this._touchMoved = true;
        return;
      }
      const dx = e.clientX - this._touchX, dy = e.clientY - this._touchY;
      if (!this._touchMoved && Math.hypot(dx, dy) > 10) this._touchMoved = true;
      if (this._touchMoved) {
        this._panByPixels(dx, dy);
        this._touchX = e.clientX;
        this._touchY = e.clientY;
      }
      return;
    }
    if ((this.active && e.buttons & 4) || (this.g.mode === 'factory' && e.buttons & 5)) {
      this._panByPixels(e.movementX, e.movementY);
    }
  }

  onDown(e) {
    if (!this.active && this.g.mode !== 'factory') return;
    if (!this.active && e.pointerType !== 'touch') {
      this.g.renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    if (e.pointerType === 'touch') {
      this._touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._touches.size > 1) {
        this._pinch0 = this._pinchDist();
        this._pinchMid = this._pinchCenter();
        this._touchMoved = true;
        return;
      }
      this._touchMoved = false;
      this._touchX = e.clientX;
      this._touchY = e.clientY;
      if (!this.active) return;
      this._pointerToMouse(e);
      this._applyHover(this._raycastGround());
      return;
    }
    if (!this.hoverPos) return;
    this._touchRailArmed = false;
    this._primaryDown(e);
  }

  _primaryDown(e) {
    if (e.button === 0) {
      if (this.tool === 'rail') {
        if (this.effectiveSnapMode() === 'grid') {
          if (this.hover) this.dragStart = { ...this.hover };
        } else {
          this.dragRailStart = this._railEndpointAt(this.hoverPos, null);
        }
      } else if (this.tool === 'delete') {
        this.deleteAtPoint(this.hoverPos);
      } else {
        this.placeCurrent();
      }
    } else if (e.button === 2) {
      this.deleteAtPoint(this.hoverPos);
    }
  }

  onUp(e) {
    if (e.pointerType === 'touch') {
      if (!this._touches.has(e.pointerId)) return; // Ignore taps on HUD controls.
      const wasPinch = this._touches.size > 1;
      this._touches.delete(e.pointerId);
      if (this._touches.size < 2) { this._pinch0 = 0; this._pinchMid = null; }
      if (this._touches.size === 1) {
        // seamlessly hand remaining finger back to 1-finger pan without jumping
        const [rem] = this._touches.values();
        this._touchX = rem.x;
        this._touchY = rem.y;
        this._touchMoved = true;
      }
      if (this.active && !wasPinch && this._touches.size === 0 && e.type !== 'pointercancel') {
        this._pointerToMouse(e);
        this._applyHover(this._raycastGround());
        if (!this._touchMoved && this.hoverPos) {
          if (this.tool === 'rail') {
            if (!this._touchRailArmed) {
              if (this.effectiveSnapMode() === 'grid') {
                if (this.hover) { this.dragStart = { ...this.hover }; this._touchRailArmed = true; this.g.sfx.click(); }
              } else {
                this.dragRailStart = this._railEndpointAt(this.hoverPos, null);
                this._touchRailArmed = true;
                this.g.sfx.click();
              }
            } else {
              if (this.dragStart && this.hover) this.commitGridRail();
              if (this.dragRailStart && this.hoverPos) this.commitFreeRail();
              this.dragStart = null;
              this.dragRailStart = null;
              this._touchRailArmed = false;
            }
          } else {
            this._primaryDown({ button: 0 });
          }
        }
      }
      return;
    }
    if (!this.active) return;
    if (e.button === 0) {
      if (this.dragStart && this.hover) this.commitGridRail();
      if (this.dragRailStart && this.hoverPos) this.commitFreeRail();
    }
    this.dragStart = null;
    this.dragRailStart = null;
  }

  // ---------- rail building (grid & freeform) ----------
  railPath(a, b) {
    const cells = [];
    const di = Math.sign(b.i - a.i), dj = Math.sign(b.j - a.j);
    const xFirst = Math.abs(b.i - a.i) >= Math.abs(b.j - a.j);
    let i = a.i, j = a.j;
    cells.push({ i, j });
    if (xFirst) {
      while (i !== b.i) { i += di; cells.push({ i, j }); }
      while (j !== b.j) { j += dj; cells.push({ i, j }); }
    } else {
      while (j !== b.j) { j += dj; cells.push({ i, j }); }
      while (i !== b.i) { i += di; cells.push({ i, j }); }
    }
    if (cells.length === 1) cells[0].axis = this.rot % 2 === 0 ? 'z' : 'x';
    return cells;
  }

  commitGridRail() {
    const w = this.g.world;
    const cells = this.railPath(this.dragStart, this.hover).filter((c) => {
      const p = w.pieceAtCell(c.i, c.j);
      return w.inGrid(c.i, c.j) && (!p || p.type === 'rail');
    });
    if (!cells.length) return;
    const before = new Set(cells.map((c) => w.pieceAtCell(c.i, c.j)?.id).filter((id) => id != null));
    const n = w.placeRailPath(cells);
    if (n) {
      const ids = [];
      for (const c of cells) {
        const p = w.pieceAtCell(c.i, c.j);
        if (p?.type === 'rail' && !before.has(p.id) && !ids.includes(p.id)) ids.push(p.id);
      }
      if (ids.length) this.pushUndo({ kind: 'rail', ids });
      this.g.sfx.chime(1);
    }
    this.clearRailPreview();
  }

  _railEndpointAt(pos, startPt) {
    const w = this.g.world;
    const eff = this.effectiveSnapMode();
    // 1. Magnetic endpoint snap to open rail/machine/coping ends in SMART mode
    if (eff === 'smart') {
      const sn = w.findRailSnap(pos.x, pos.z);
      if (sn.snapped) return { x: sn.x, y: sn.y, z: sn.z, snapped: true, yaw: this.placeYaw };
    }
    // 2. While dragging in SMART mode, softly snap rail bearing to 15° steps
    let x = pos.x, z = pos.z;
    let snappedAng = null;
    if (startPt && eff === 'smart') {
      const dx = x - startPt.x, dz = z - startPt.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= 0.4) {
        const ang = Math.atan2(dx, dz);
        snappedAng = Math.round(ang / ANGLE_STEP) * ANGLE_STEP;
        x = startPt.x + Math.sin(snappedAng) * dist;
        z = startPt.z + Math.cos(snappedAng) * dist;
      }
    }
    // 3. SMART: cell-middle the start; for a 0/90° drag, step only the along-bearing axis from startPt.
    if (eff === 'smart') {
      if (!startPt) {
        x = -HALF_W + (Math.round((x + HALF_W) / CELL - 0.5) + 0.5) * CELL;
        z = -HALF_H + (Math.round((z + HALF_H) / CELL - 0.5) + 0.5) * CELL;
      } else if (snappedAng != null) {
        const halfPi = Math.PI / 2;
        const qAng = Math.round(snappedAng / halfPi) * halfPi;
        if (Math.abs(snappedAng - qAng) <= 1e-6) {
          if (Math.abs(Math.sin(qAng)) > 0.5) {
            x = startPt.x + Math.round((x - startPt.x) / CELL) * CELL;
            z = startPt.z;
          } else {
            z = startPt.z + Math.round((z - startPt.z) / CELL) * CELL;
            x = startPt.x;
          }
        }
      }
    }
    return { x, y: w.baseHeightAt(x, z) + RAIL_Y, z, snapped: false, yaw: this.placeYaw };
  }

  commitFreeRail() {
    const w = this.g.world;
    const end = this._railEndpointAt(this.hoverPos, this.dragRailStart);
    const pts = sampleFreeRailPoints(w, this.dragRailStart, end, 2.0);
    if (!w.canPlaceFreeRail(pts)) {
      this.g.sfx.bump();
      this.clearRailPreview();
      return;
    }
    const p = w.placeFreeRail(pts);
    if (p) {
      this.pushUndo({ kind: 'freeRail', id: p.id });
      this.g.sfx.chime(1);
      const mid = pts[Math.floor(pts.length / 2)];
      this.g.fx.sparks(mid.x, mid.y, mid.z, 0xffd624, 10, 4);
    }
    this.clearRailPreview();
  }

  // ---------- piece placement & deletion ----------
  _dims(type, rot) {
    try {
      if (PIECES[type]) return this.g.world.dims(type, rot);
    } catch { /* piece not registered yet */ }
    const fw = 2, fd = 1;
    return rot % 2 === 0 ? { W: fw, D: fd } : { W: fd, D: fw };
  }

  anchor(type, cell, rot) {
    const { W, D } = this._dims(type, rot);
    return { i: cell.i - Math.floor((W - 1) / 2), j: cell.j - Math.floor((D - 1) / 2) };
  }

  /** Compute final snapped/evaluated pose for current tool at hoverPos. */
  resolvePlacementPose() {
    const w = this.g.world;
    if (!this.hoverPos || !PIECES[this.tool] || this.tool === 'rail' || this.tool === 'delete') return null;
    const eff = this.effectiveSnapMode();
    if (eff === 'grid') {
      if (!this.hover) return null;
      const { i, j } = this.anchor(this.tool, this.hover, this.rot);
      const ctr = w.pieceCenter(this.tool, i, j, this.rot);
      const yaw = (this.rot * Math.PI) / 2;
      const ev = w.evaluatePlacement(this.tool, ctr.x, ctr.z, yaw);
      const gridOk = w.canPlace(this.tool, i, j, this.rot);
      return {
        free: false, i, j, rot: this.rot,
        x: ctr.x, z: ctr.z, yaw,
        ev: { ...ev, ok: ev.ok && gridOk },
        snapped: false, guides: [], snapLabel: 'GRID',
      };
    }
    let x = this.hoverPos.x, z = this.hoverPos.z, yaw = this.placeYaw;
    let snapped = false, guides = [], snapLabel = eff === 'free' ? 'FREE' : null;
    if (eff === 'smart') {
      const sn = w.findSnap(this.tool, x, z, yaw);
      x = sn.x; z = sn.z; yaw = sn.yaw;
      if (sn.snapped) {
        snapped = true; guides = sn.guides; snapLabel = sn.label;
      }
    }
    const ev = w.evaluatePlacement(this.tool, x, z, yaw);
    return { free: true, x, z, yaw, ev, snapped, guides, snapLabel };
  }

  placeCurrent() {
    if (!this.isUnlocked(this.tool) || this.tool === 'delete') { this.g.sfx.bump(); return; }
    if (!PIECES[this.tool]) { this.g.hud.toast('That piece is still landing in the yard', 'warn'); this.g.sfx.bump(); return; }
    const w = this.g.world;
    const pose = this.resolvePlacementPose();
    if (!pose || !pose.ev.ok) {
      if (pose?.ev?.reason === 'slope') this.g.hud.toast('Slope too steep for auto-foundation', 'warn');
      else if (pose?.ev?.reason === 'water') this.g.hud.toast("Can't build over water", 'warn');
      else if (pose?.ev?.reason === 'locked') this.g.hud.toast('Zone locked — clear contracts to expand', 'warn');
      this.g.sfx.bump();
      return;
    }
    const breaks = this.ghostsBrokenByPose(this.tool, pose);
    const p = pose.free
      ? w.placeFree(this.tool, pose.x, pose.z, pose.yaw)
      : w.place(this.tool, pose.i, pose.j, pose.rot);
    if (p) {
      this.pushUndo({ kind: 'place', id: p.id, type: p.type, free: !!p.free });
      this.g.sfx.chime(2);
      this.g.fx.sparks(p.cx, (p.y0 ?? 0) + 1, p.cz, p.needsPlinth ? 0x18d8ff : 0xffd624, 14, 5);
      if (breaks.length) this.g.hud.toast(`Heads up: that blocks ${breaks.join(', ')}'s line`, 'warn');
      if (this.tool === 'stash') this.g.tutorial?.noteStash?.(this.g);
    }
  }

  deleteAtPoint(pos) {
    const p = this.g.world.pieceAt(pos.x, pos.z);
    if (!p) return;
    if (p.static || p.def?.static) {
      this.g.hud.toast("Bolted down — can't remove", 'warn');
      this.g.sfx.bump();
      return;
    }
    const bag = stashContents(p.machine);
    if ((p.machine?.kind === 'stash' || p.type === 'stash') && bag.length > 0) {
      const now = performance.now();
      const armed = this._confirmDel && this._confirmDel.id === p.id && now < this._confirmDel.until;
      if (!armed) {
        this._confirmDel = { id: p.id, until: now + 2500 };
        this.g.hud.toast(`Crate holds ${bag.length} items — delete again to remove (Undo restores)`, 'warn');
        this.g.sfx.bump();
        return;
      }
    }
    this._confirmDel = null;
    const snap = {
      kind: 'remove', id: p.id, type: p.type, free: !!p.free,
      cx: p.cx, cz: p.cz, y0: p.y0 ?? 0, yaw: pieceYaw(p),
      i: p.i, j: p.j, rot: p.rot, axis: p.axis,
      pts: p.pts ? p.pts.map((pt) => ({ ...pt })) : null,
      machine: cloneMachine(p.machine),
      links: p.type === 'rail' && !p.pts ? [...p.links] : [],
    };
    const ok = this.g.world.remove(p.id);
    if (ok === false) {
      this.g.hud.toast("Bolted down — can't remove", 'warn');
      this.g.sfx.bump();
      return;
    }
    this.pushUndo(snap);
    this.g.sfx.bump();
  }

  pushUndo(action) {
    this.undoStack.push(action);
    if (this.undoStack.length > UNDO_MAX) this.undoStack.splice(0, this.undoStack.length - UNDO_MAX);
  }

  /** Reverse the most recent build action (place / rail stroke / freeform rail / delete). */
  undo() {
    const w = this.g.world;
    const a = this.undoStack.pop();
    if (!a) { this.g.hud.toast('Nothing to undo', 'info'); this.g.sfx.bump(); return false; }
    let ok = false;
    if (a.kind === 'place') {
      const p = w.pieces.get(a.id);
      if (p && p.type === a.type) ok = w.remove(a.id) !== false;
    } else if (a.kind === 'freeRail') {
      const p = w.pieces.get(a.id);
      if (p && p.type === 'rail') ok = w.remove(a.id) !== false;
    } else if (a.kind === 'rail') {
      const live = a.ids.filter((id) => w.pieces.get(id)?.type === 'rail');
      live.forEach((id, k) => { if (w.remove(id, k < live.length - 1) !== false) ok = true; });
    } else if (a.kind === 'remove') {
      const machine = a.machine ? structuredClone(a.machine) : undefined;
      const opts = { axis: a.axis, machine, y0: a.y0 };
      if (!w.pieces.has(a.id)) opts.id = a.id;
      let p = null;
      if (a.pts?.length >= 2) p = w.placeFreeRail(a.pts, opts);
      else if (a.free) p = w.placeFree(a.type, a.cx, a.cz, a.yaw, opts);
      else p = w.place(a.type, a.i, a.j, a.rot, opts);
      if (p) {
        ok = true;
        if (p.type === 'rail' && !p.pts && a.links?.length) {
          for (const lid of a.links) { const q = w.pieces.get(lid); if (q?.type === 'rail' && !q.pts) w.linkRails(p, q); }
          w.emitChange?.();
        }
        this.g.fx?.sparks?.(p.cx, (p.y0 ?? 0) + 1, p.cz, 0x19e6ff, 10, 4);
      }
    }
    if (!ok) {
      this.g.hud.toast("Can't undo — that spot changed", 'warn');
      this.g.sfx.bump();
      return false;
    }
    this.g.sfx.click();
    this.g.hud.toast('UNDONE', 'info');
    this.g.saveSoon?.();
    return true;
  }

  /** Cycle a Stash Crate's pickup filter: ANY → items inside → every item. */
  cycleStashFilter(p) {
    const m = p.machine;
    const ordered = [];
    for (const it of [...stashContents(m), ...Object.keys(ITEMS)]) if (!ordered.includes(it)) ordered.push(it);
    const opts = [null, ...ordered];
    const k = opts.indexOf(m.filter ?? null);
    m.filter = opts[(k + 1) % opts.length];
    this.g.hud.toast(`Filter: ${m.filter ? m.filter.toUpperCase() : 'ANY (SPLIT-GRAB)'}`, 'info');
    this.g.sfx.click();
    this.g.saveSoon?.();
  }

  ghostsBrokenByPose(type, pose) {
    if (type === 'rail' || !pose) return [];
    const w = this.g.world;
    const cand = { type, cx: pose.x, cz: pose.z, yaw: pose.yaw, y0: pose.ev?.y0 ?? 0 };
    return this.g.ghosts.filter((gh) => gh.broken < 0 && w.validateFrames(gh.frames, cand) >= 0).map((gh) => gh.name);
  }

  getPreview(type) {
    if (!PIECES[type]) {
      if (!this._stashPrev) {
        const g = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: STASH_META.color, transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(CELL * 1.6, 0.9, CELL * 1.2), mat);
        mesh.position.y = 0.45;
        g.add(mesh);
        g.userData.mats = [mat];
        this._stashPrev = g;
      }
      return this._stashPrev;
    }
    let m = this.previewCache.get(type);
    if (!m) {
      m = buildPieceMesh(type);
      const mats = new Map();
      m.traverse((o) => {
        if (o.isMesh || o.isSprite) {
          if (o.userData.isOutline) { o.visible = false; return; }
          if (o.isSprite) { o.visible = false; return; }
          // Output Bay parts keep their own bright mint so the 90° side pickup pad reads in the placement ghost.
          const bay = o.userData.bayPart;
          const mat = new THREE.MeshBasicMaterial({ color: bay ? 0x5cffd0 : 0x8a9a3a, transparent: true, opacity: bay ? 0.8 : 0.45, depthWrite: false, toneMapped: false });
          o.material = mat;
          if (!bay) mats.set(o.uuid, mat);
          o.castShadow = false;
        }
      });
      m.userData.mats = [...mats.values()];
      if (PIECES[type]?.outputZone) m.add(hallFlowGuides(PIECES[type]));
      this.previewCache.set(type, m);
    }
    return m;
  }

  clearRailPreview() {
    for (const r of this.railPrev) r.visible = false;
    while (this.freeRailPrevGroup.children.length) {
      const ch = this.freeRailPrevGroup.children.pop();
      ch.geometry?.dispose?.();
      this.freeRailPrevGroup.remove(ch);
    }
    this.railEndRingA.visible = false;
    this.railEndRingB.visible = false;
  }

  _raycastGround() {
    const w = this.g.world;
    this.ray.setFromCamera(this.mouse, this.g.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    if (w.terrain) {
      // Converge ray intersection onto curved/sloped terrain heightfield
      const o = this.ray.ray.origin, d = this.ray.ray.direction;
      if (Math.abs(d.y) > 1e-4) {
        let y = w.baseHeightAt(p.x, p.z);
        for (let k = 0; k < 5; k++) {
          const t = (y - o.y) / d.y;
          if (t <= 0) break;
          p.set(o.x + d.x * t, y, o.z + d.z * t);
          y = w.baseHeightAt(p.x, p.z);
        }
        p.y = y;
      }
    } else {
      p.y = 0;
    }
    return p;
  }

  updateFactory(dt, input) {
    const { x, y } = input.stick();
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const pan = this.dist * 0.9 * dt;
    if (x || y) {
      this.follow = null;
      this.target.x = THREE.MathUtils.clamp(this.target.x + (fx * y - fz * x) * pan, -HALF_W, HALF_W);
      this.target.z = THREE.MathUtils.clamp(this.target.z + (fz * y + fx * x) * pan, -HALF_H, HALF_H);
    } else if (this.follow) {
      const pos = this.follow.enabled ? this.follow.model.root.position : this.follow.sample(this.follow.t);
      const k = 1 - Math.exp(-6 * dt);
      this.target.x += (pos.x - this.target.x) * k;
      this.target.z += (pos.z - this.target.z) * k;
    }
    this.dist = THREE.MathUtils.clamp(this.dist * (1 - input.rightStick().y * dt * 1.2), 14, 190);
  }

  update(dt, input) {
    const w = this.g.world;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    const pan = this.dist * 0.9 * dt;
    const s = input.stick();
    const usingPad = input.lastDevice === 'gamepad' && input.pad;
    if (!usingPad) {
      this.target.x += (fx * s.y + rx * s.x) * pan;
      this.target.z += (fz * s.y + rz * s.x) * pan;
    }
    if (!usingPad && input.pressed('rotCamL')) this.yawTarget += Math.PI / 2;
    if (!usingPad && input.pressed('rotCamR')) this.yawTarget -= Math.PI / 2;
    this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 8);
    this.target.x = THREE.MathUtils.clamp(this.target.x, -HALF_W - 10, HALF_W + 10);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -HALF_H - 10, HALF_H + 10);

    // Tool hotkeys
    const catTools = this.toolsInCat();
    for (let k = 0; k < Math.min(9, catTools.length); k++) {
      if (input.framePressed.has(`Digit${k + 1}`) || input.framePressed.has(`Numpad${k + 1}`)) this.pick(catTools[k]);
    }
    if (catTools[9] && (input.framePressed.has('Digit0') || input.framePressed.has('Numpad0'))) this.pick(catTools[9]);
    if (input.framePressed.has('KeyX') || input.framePressed.has('Delete')) this.pick('delete');
    if (input.framePressed.has('KeyC') || input.framePressed.has('BracketLeft') || input.framePressed.has('BracketRight')) {
      this.setCat(this.cat === 'skate' ? 'factory' : 'skate');
    }
    if (input.framePressed.has('KeyV') || (usingPad && input.pressed('flip') && input.padButtons[2])) this.cycleSnapMode();

    const shift = input.keys?.has('ShiftLeft') || input.keys?.has('ShiftRight');
    const rotHeld = input.lastDevice !== 'touch' && (input.held('rotate') || input.pressed('rotate'));
    this._updateRotate(dt, input, usingPad, !!rotHeld, !!shift);
    if (input.lastDevice === 'touch' && input.pressed('rotate')) this.rotateBy(Math.PI / 2);

    // Undo: U (Ctrl/Cmd+Z handled by keydown listener)
    const mod = input.keys?.has('ControlLeft') || input.keys?.has('ControlRight') || input.keys?.has('MetaLeft') || input.keys?.has('MetaRight');
    if (!mod && (input.pressed('undo') || input.framePressed.has('KeyU'))) this.undo();

    this._syncGridVisual();

    // Hover point from mouse or gamepad cursor
    let hit = null;
    if (usingPad) {
      if (!this.padCursor) this.padCursor = this.target.clone();
      const sp = 22 * dt;
      this.padCursor.x += (fx * s.y + rx * s.x) * sp;
      this.padCursor.z += (fz * s.y + rz * s.x) * sp;
      this.padCursor.x = THREE.MathUtils.clamp(this.padCursor.x, -HALF_W + 0.1, HALF_W - 0.1);
      this.padCursor.z = THREE.MathUtils.clamp(this.padCursor.z, -HALF_H + 0.1, HALF_H - 0.1);
      this.padCursor.y = w.baseHeightAt(this.padCursor.x, this.padCursor.z);
      this.target.lerp(new THREE.Vector3(this.padCursor.x, 0, this.padCursor.z), Math.min(1, dt * 3));
      const rs = input.rightStick();
      this.dist = THREE.MathUtils.clamp(this.dist * (1 - rs.y * dt * 1.2), 14, 190);
      hit = this.padCursor.clone();
      if (input.pressed('rotCamL')) this.cycleTool(-1);
      if (input.pressed('rotCamR')) this.cycleTool(1);
      if (input.padButtons[10] && !input.prevPadButtons[10]) this.setCat(this.cat === 'skate' ? 'factory' : 'skate');
    } else {
      hit = this._raycastGround();
      if (hit) this.padCursor = hit.clone();
    }

    this._applyHover(hit);

    // F on a Stash Crate: cycle its pickup filter
    if (this.hoverPos && (input.pressed('rush') || input.framePressed.has('KeyF'))) {
      const p = w.pieceAt(this.hoverPos.x, this.hoverPos.z);
      if (p?.machine?.kind === 'stash') this.cycleStashFilter(p);
    }

    // Pad place / delete
    if (usingPad && this.hoverPos) {
      if (input.pressed('ollie')) {
        if (this.tool === 'rail') {
          if (this.effectiveSnapMode() === 'grid' && this.hover) this.dragStart = { ...this.hover };
          else this.dragRailStart = this._railEndpointAt(this.hoverPos, null);
        } else if (this.tool === 'delete') this.deleteAtPoint(this.hoverPos);
        else this.placeCurrent();
      }
      if (!input.held('ollie')) {
        if (this.dragStart && this.hover) { this.commitGridRail(); this.dragStart = null; }
        if (this.dragRailStart) { this.commitFreeRail(); this.dragRailStart = null; }
      }
      if (input.pressed('grab')) this.deleteAtPoint(this.hoverPos);
    }

    this.updatePreview();
    this.updateTooltip();
  }

  _setSnapGuides(guides) {
    if (!guides?.length) { this.snapLines.visible = false; return; }
    const verts = [];
    for (const g of guides) {
      verts.push(g.a[0], g.a[1], g.a[2], g.b[0], g.b[1], g.b[2]);
    }
    this.snapLinesGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    this.snapLinesGeo.computeBoundingSphere();
    this.snapLines.visible = true;
  }

  updatePreview() {
    const w = this.g.world;
    for (const m of this.previewCache.values()) m.visible = false;
    this.fill.visible = false;
    this.plinthPrev.visible = false;
    this.snapLines.visible = false;
    this.delRailLine.visible = false;
    this.clearRailPreview();
    this._lastPose = null;
    this._previewBreaks = [];

    const eff = this.effectiveSnapMode();
    const hasHover = !!this.hoverPos;
    this.cursor.visible = hasHover && eff === 'grid' && !!this.hover;
    this.reticle.visible = hasHover && eff !== 'grid';
    if (!hasHover) return;

    if (this.cursor.visible && this.hover) {
      const c = w.cellCenter(this.hover.i, this.hover.j);
      this.cursor.position.set(c.x, w.baseHeightAt(c.x, c.z) + 0.05, c.z);
    }
    if (this.reticle.visible) {
      this.reticle.position.set(this.hoverPos.x, this.hoverPos.y + 0.06, this.hoverPos.z);
    }

    // Delete preview
    if (this.tool === 'delete') {
      const p = w.pieceAt(this.hoverPos.x, this.hoverPos.z);
      if (p) {
        if (p.type === 'rail' && p.pts?.length >= 2) {
          const verts = [];
          for (const pt of p.pts) verts.push(pt.x, pt.y + 0.08, pt.z);
          this.delRailGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
          this.delRailGeo.computeBoundingSphere();
          this.delRailLine.visible = true;
        } else {
          this.fill.visible = true;
          this.fill.material.color.set(0xe04248);
          this.fill.scale.set(p.def.fw * CELL, p.def.fd * CELL, 1);
          this.fill.rotation.set(-Math.PI / 2, pieceYaw(p), 0);
          this.fill.position.set(p.cx, (p.y0 ?? 0) + 0.05, p.cz);
        }
      }
      return;
    }

    // Rail preview (grid vs freeform)
    if (this.tool === 'rail') {
      if (eff === 'grid') {
        if (!this.hover) return;
        const cells = this.dragStart ? this.railPath(this.dragStart, this.hover) : [this.hover];
        cells.forEach((cc, k) => {
          let m = this.railPrev[k];
          if (!m) { m = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.5, 0.2, CELL * 0.5), this.railPrevMat); this.previewRoot.add(m); this.railPrev[k] = m; }
          const p = w.pieceAtCell(cc.i, cc.j);
          const ok = w.inGrid(cc.i, cc.j) && (!p || p.type === 'rail');
          if (!ok) return;
          const ctr = w.cellCenter(cc.i, cc.j);
          m.visible = true;
          m.position.set(ctr.x, w.baseHeightAt(ctr.x, ctr.z) + RAIL_Y, ctr.z);
          const next = cells[k + 1] ?? cells[k - 1];
          const axis = next ? (next.i !== cc.i ? 'x' : 'z') : this.rot % 2 === 0 ? 'z' : 'x';
          m.scale.set(axis === 'x' ? 2 : 0.4, 1, axis === 'z' ? 2 : 0.4);
        });
        return;
      }

      // Freeform / Smart rail preview
      const startPt = this.dragRailStart ?? this._railEndpointAt(this.hoverPos, null);
      const endPt = this.dragRailStart ? this._railEndpointAt(this.hoverPos, this.dragRailStart) : startPt;
      const pts = sampleFreeRailPoints(w, startPt, endPt, 2.0);
      const ok = w.canPlaceFreeRail(pts);
      this.freeRailPrevMat.color.set(ok ? (startPt.snapped || endPt.snapped ? 0x18d8ff : 0xffd624) : 0xe04248);

      for (let k = 0; k < pts.length - 1; k++) {
        const A = new THREE.Vector3(pts[k].x, pts[k].y, pts[k].z);
        const B = new THREE.Vector3(pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
        if (A.distanceTo(B) < 0.02) continue;
        const seg = new THREE.Mesh(railSegmentGeometry(A, B, 0.11), this.freeRailPrevMat);
        this.freeRailPrevGroup.add(seg);
      }
      this.railEndRingA.visible = true;
      this.railEndRingA.position.set(startPt.x, startPt.y, startPt.z);
      this.railEndRingA.material.color.set(startPt.snapped ? 0x18d8ff : 0xffd624);
      if (this.dragRailStart) {
        this.railEndRingB.visible = true;
        this.railEndRingB.position.set(endPt.x, endPt.y, endPt.z);
        this.railEndRingB.material.color.set(endPt.snapped ? 0x18d8ff : 0xffd624);
      }
      this._lastRailPts = pts;
      return;
    }

    // Standard piece preview (machines, ramps, crates, landmarks)
    const pose = this.resolvePlacementPose();
    this._lastPose = pose;
    if (!pose) return;
    const def = PIECES[this.tool];
    const ok = pose.ev.ok;
    const breaks = ok ? this.ghostsBrokenByPose(this.tool, pose) : [];
    this._previewBreaks = breaks;

    const col = !ok ? 0xe04248
      : breaks.length ? 0xe8822a
        : pose.ev.needsPlinth ? 0x18d8ff
          : pose.snapped ? 0xffd624
            : 0x92c83e;

    const m = this.getPreview(this.tool);
    m.visible = true;
    this._bayIssue = def.outputZone && ok ? this.g.world.outputBayIssue?.(this.tool, pose.x, pose.z, pose.yaw, pose.ev.y0) ?? '' : '';
    const flow = m.getObjectByName('hallFlow');
    if (flow) flow.userData.padMat.color.set(this._bayIssue ? 0xff8a3a : 0x5cffd0);
    m.position.set(pose.x, pose.ev.y0 + 0.02, pose.z);
    m.rotation.y = pose.yaw;
    for (const mat of m.userData.mats) mat.color.set(col);
    if (!m.parent) this.previewRoot.add(m);

    this.fill.visible = true;
    this.fill.material.color.set(col);
    this.fill.scale.set(def.fw * CELL, def.fd * CELL, 1);
    this.fill.rotation.set(-Math.PI / 2, pose.yaw, 0);
    this.fill.position.set(pose.x, pose.ev.y0 + 0.04, pose.z);

    if (pose.ev.needsPlinth) {
      const depth = Math.max(0.24, (pose.ev.y0 - pose.ev.minH) + 0.45);
      this.plinthPrev.visible = true;
      this.plinthPrev.scale.set(def.fw * CELL + 0.14, depth, def.fd * CELL + 0.14);
      this.plinthPrev.position.set(pose.x, pose.ev.y0 - depth * 0.5, pose.z);
      this.plinthPrev.rotation.y = pose.yaw;
      this.plinthFill.material.color.set(ok ? 0x18d8ff : 0xe04248);
      this.plinthWire.material.color.set(ok ? 0x8ef5ff : 0xff8a8e);
    }

    if (pose.snapped && pose.guides?.length) {
      this._setSnapGuides(pose.guides);
    }
  }

  updateTooltip() {
    const w = this.g.world, hud = this.g.hud;
    if (!this.hoverPos) { hud.tooltip(null); return; }
    const p = w.pieceAt(this.hoverPos.x, this.hoverPos.z);
    const ci = this.hover ? w.idx(this.hover.i, this.hover.j) : -1;
    let html = null;
    if (p && (p.machine?.kind === 'stash' || p.type === 'stash')) {
      const bag = stashContents(p.machine);
      html = `<b>${pieceLook(p.type)?.name || 'Stash Crate'}</b><br>Grind lip to dump · roll through to grab<br>Contents: ${bag.length ? bag.map((it) => it.toUpperCase()).join(', ') : 'empty'} (${bag.length}/${p.machine?.cap ?? 24})`;
      const f = p.machine?.filter;
      html += `<br>FILTER: ${f ? `<span style="color:${ITEMS[f]?.css || '#ccc'}">${f.toUpperCase()}</span>` : 'ANY (BALANCED SPLIT)'} · <i>[F] cycle filter</i>`;
      if (this._confirmDel?.id === p.id && performance.now() < this._confirmDel.until) html += '<br><span class="warn">Delete again to remove</span>';
    } else if (p && p.machine && p.machine.kind !== 'ship') {
      const m = p.machine;
      const info = machineLabelInfo(m);
      const st = statusText(info);
      const starve = starveOf(info);
      const inBits = (info.inputs || []).map((x) => `<span style="color:${ITEMS[x.item]?.css || '#ccc'}">${x.item.toUpperCase()} ${x.have}/${x.need}</span>`).join(' · ');
      const out = info.output?.item;
      html = `<b>${p.def?.name || pieceLook(p.type)?.name}</b><br>${st}${starveLine(starve)}<br>` +
        `${inBits} · <span style="color:${ITEMS[out]?.css || '#ccc'}">${(out || '').toUpperCase()} ready: ${info.output?.have ?? 0}</span><br>` +
        (info.energy || []).map((e) => `<span style="color:${FLAVORS[e.f]?.color}">${FLAVORS[e.f]?.label || e.f} ${Number(e.have).toFixed(1)} (needs ${e.need}/craft)</span>`).join(' · ') +
        `<br>Made: ${m.made ?? 0}` + boostTags(m, info);
    } else if (p && p.machine) {
      const sh = p.machine.shipped;
      html = `<b>Ship Ledge</b><br>Grind it to ship your whole bag.<br>Shipped here: ${Object.entries(sh).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing yet'}`;
    } else if (p && p.type === 'rail') {
      html = `<b>${p.pts ? 'Freeform Rail' : 'Rail'}</b>${ci >= 0 && w.ore.has(ci) ? ' <span style="color:#ff3bd0">on ORE seam — mines ore when grinded</span>' : ''}<br>Grinding gives +1 HEAT per cell.`;
    } else if (p) {
      html = `<b>${p.def.name}</b>${p.needsPlinth ? ' <span style="color:#18d8ff">· Auto-Foundation</span>' : ''}<br>${p.def.blurb}`;
    } else if (ci >= 0 && w.ore.has(ci)) {
      html = '<b>Ore seam</b><br>Drag rails over it (any angle!). Grinding those rails mines ORE.';
    }

    // Placement context status (auto-foundation / magnetic snap / slope warning)
    const pose = this._lastPose;
    if (pose && this.tool !== 'delete' && this.tool !== 'rail') {
      const notes = [];
      if (pose.snapped) notes.push(`<span style="color:#ffd624">⚡ ${pose.snapLabel || 'SNAPPED'}</span>`);
      if (pose.ev.needsPlinth && pose.ev.ok) notes.push(`<span style="color:#18d8ff">▣ AUTO-FOUNDATION (+${pose.ev.range.toFixed(1)}m plinth)</span>`);
      if (!pose.ev.ok && pose.ev.reason === 'slope') notes.push(`<span class="warn">✕ Slope too steep (${pose.ev.range.toFixed(1)}m)</span>`);
      if (!pose.ev.ok && pose.ev.reason === 'water') notes.push(`<span class="warn">✕ Over water</span>`);
      if (notes.length) html = (html ? html + '<br>' : '') + notes.join(' · ');
    }
    if (pose && this.tool !== 'delete' && PIECES[this.tool]?.outputZone) {
      html = (html ? html + '<br>' : '') + (this._bayIssue
        ? `<span class="warn">⚠ ${this._bayIssue} — rotate (R) so the side OUT pad lands on open floor</span>`
        : '<span style="color:#ffd624">▲ INTAKE</span> front · <span style="color:#5cffd0">▣ OUTPUT BAY</span> right side (R to rotate it into your courier lane)');
    }
    if (this.tool !== 'delete' && this.tool !== 'rail' && this._previewBreaks?.length) {
      html = (html ? html + '<br>' : '') + `<span class="warn">⚠ Would block ${this._previewBreaks.join(', ')}'s line</span>`;
    }

    if (this.padCursor) {
      const v = this.padCursor.clone().project(this.g.camera);
      hud.tooltip(html, (v.x * 0.5 + 0.5) * window.innerWidth, (-v.y * 0.5 + 0.5) * window.innerHeight);
    } else hud.tooltip(html, this.client.x, this.client.y);
  }
}
