// Ghosts: recorded runs that loop forever and interact with the factory exactly like the player does.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RECORD_HZ, MAX_RECORD_SECONDS, GHOST_COLORS, LOOP_CLOSE_DIST, GHOST_HIT } from '../config.js';
import { FRAME_SIZE, F, FLAG, POSE, sampleFrame } from './frame.js';
import { Actor } from './actor.js';
import { createSkater, applyPose, updateCargo, batchGhostModel, updateGhostModel, GHOST_PALETTE } from '../render/skaterModel.js';

const DT = 1 / RECORD_HZ;
export const GHOST_NAMES = ['Beat', 'Gum', 'Tab', 'Mew', 'Yoyo', 'Combo', 'Cube', 'Soda', 'Rhyth', 'Boogie', 'Slate', 'Jazz', 'Garam', 'Piranha'];
const PHASE_TIME = 0.4, TRAIL_N = 24;
// Auto-close: once the skater has left the start ring behind, touching it again locks the loop (no need to stop).
export const AUTO_CLOSE = { radius: LOOP_CLOSE_DIST + 0.5, arm: 9, minTime: 3, minPath: 16 };
const finitePhase = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const wrap = (t, duration) => t >= 0 ? t % duration : ((t % duration) + duration) % duration;
export const MAX_WAIT_DELAY = 15;
const delaySeconds = value => Math.min(MAX_WAIT_DELAY, Math.max(0, Math.round(finitePhase(value) * 10) / 10));
const GHOST_INK = { paper: 0xded8c8, tint: 0.28, alpha: 0.62, pacerAlpha: 0.35, trailAlpha: 0.12 };
const REWIND = { every: 0.35, keep: 40, uses: 3, minT: 0.5 };
const SYNC = { min: 0.95, max: 2.4, cooldown: 3.5, perLoop: 3 };
const CREW = { highFive: 1.35, highFiveDy: 1.4, highFiveCd: 4, draft: 3.8, draftDy: 1.8, draftSpeed: 4, draftDot: 0.45 };
const peakOf = events => events.reduce((m, e) => (e.type === 'mult' && Number.isFinite(e.m) ? Math.max(m, e.m) : m), 1);

const TAU = Math.PI * 2;
const wrapPi = (a) => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const AIR_POSES = new Set([POSE.air, POSE.grab, POSE.flip, POSE.specialFlip, POSE.specialGrab]);
/** Ghost trick-state tuning: mirrors the Skater's resource latches. */
export const GHOST_TRICK = { grabLatch: 0.35, flipSpin: Math.PI * 0.8, comboRollReset: 0.85, vertSpeed: 1.2, vertDecay: 5 };

/**
 * Derives the unified trickState (see Skater#trickState) from sampled ghost frames — the 9-float
 * recording format is untouched. Same generous latches as the live skater: grab +0.35 s, flip or
 * >= ~145° of real spin latched until landing. Vert airs auto-pivot 180° on screen (yawOffset decay),
 * so that pivot is subtracted before counting spin.
 */
export class GhostTrickTracker {
  constructor() { this.kinds = new Set(); this.reset(); }

  reset() {
    this.air = false; this.airT = 0; this.spin = 0; this.dist = 0; this.yaw = 0; this.x = 0; this.z = 0;
    this.flipped = false; this.grabT = 0; this.spinDeg = 0;
    this.kinds.clear(); this.chain = 0; this.rollT = 0; this.active = new Set();
  }

  /** @param {object} s sampled frame { x, y, z, yaw, pose, flags } @param {number} dt @param {number} mult recorded combo mult */
  step(s, dt, mult = 1) {
    const pose = s.pose | 0, flags = s.flags | 0;
    const grinding = !!(flags & FLAG.grinding) || pose === POSE.grind || pose === POSE.specialGrind || pose === POSE.lip;
    const manual = !grinding && (!!(flags & FLAG.manual) || pose === POSE.manual);
    const airborne = !grinding && (!!(flags & FLAG.airborne) || AIR_POSES.has(pose));
    const grabNow = pose === POSE.grab || pose === POSE.specialGrab;
    const flipNow = pose === POSE.flip || pose === POSE.specialFlip;
    const wall = !!(flags & FLAG.wall) || pose === POSE.wallride || pose === POSE.plant;
    if (airborne) {
      if (!this.air) {
        this.air = true; this.airT = 0; this.spin = 0; this.dist = 0; this.flipped = false; this.grabT = 0;
      } else {
        if (!wall) this.spin += wrapPi(s.yaw - this.yaw);
        this.airT += dt;
        if (this.airT > 0.06) this.dist += Math.hypot(s.x - this.x, s.z - this.z);
      }
      const vert = this.airT > 0.12 && this.dist / (this.airT - 0.06) < GHOST_TRICK.vertSpeed;
      const auto = vert ? Math.PI * (1 - Math.exp(-GHOST_TRICK.vertDecay * this.airT)) : 0;
      const eff = Math.abs(this.spin - auto);
      this.spinDeg = Math.round(eff * 180 / Math.PI);
      if (flipNow || eff >= GHOST_TRICK.flipSpin) this.flipped = true;
      this.grabT = grabNow ? GHOST_TRICK.grabLatch : Math.max(0, this.grabT - dt);
    } else {
      this.air = false; this.flipped = false; this.grabT = 0; this.spinDeg = 0; this.spin = 0;
    }
    this.yaw = s.yaw; this.x = s.x; this.z = s.z;
    const grabbing = airborne && (grabNow || this.grabT > 0);
    const flipping = airborne && (flipNow || this.flipped);

    // Combo chain: kinds landed in an unbroken run; a bail or > 0.85 s of plain rolling ends it.
    if (pose === POSE.bail) { this.kinds.clear(); this.chain = 0; this.active.clear(); this.rollT = 0; }
    else {
      const now = new Set();
      if (grinding) now.add(flags & FLAG.lip || pose === POSE.lip ? 'lip' : 'grind');
      if (manual) now.add('manual');
      if (flipping) now.add('flip');
      if (grabbing) now.add('grab');
      if (wall) now.add('wall');
      for (const k of now) if (!this.active.has(k)) { this.kinds.add(k); this.chain++; }
      this.active = now;
      if (!airborne && !grinding && !manual) {
        this.rollT += dt;
        if (this.rollT > GHOST_TRICK.comboRollReset) { this.kinds.clear(); this.chain = 0; }
      } else this.rollT = 0;
    }
    const recorded = Number.isFinite(mult) ? mult : 1;
    return {
      grinding, manual, flipping, grabbing, airborne,
      spinDeg: airborne ? this.spinDeg : 0,
      comboMult: Math.max(1, recorded > 1 ? recorded : this.chain),
      comboPoints: this.chain * 100,
      comboKinds: this.kinds.size,
    };
  }
}

function sprayMaterial(color) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ink: { value: color }, opacity: { value: GHOST_INK.alpha }, phase: { value: 0 }, clock: { value: 0 },
      bones: { value: Array.from({ length: GHOST_PALETTE }, () => new THREE.Matrix4()) } },
    defines: { GHOST_BONES: GHOST_PALETTE },
    transparent: true, depthWrite: false, toneMapped: false,
    // 4-weight GPU skinning against a fixed bone palette: rigid procedural parts use (part,0,0,0)/(1,0,0,0),
    // the authored GLB uses its real joints/weights, so swapping bodies never recompiles the program.
    vertexShader: `attribute vec4 ghostJoint, ghostWeight; uniform mat4 bones[GHOST_BONES];
      varying vec3 vPaint, vNormal, vView;
      void main() {
        mat4 bone = bones[int(ghostJoint.x)] * ghostWeight.x + bones[int(ghostJoint.y)] * ghostWeight.y
          + bones[int(ghostJoint.z)] * ghostWeight.z + bones[int(ghostJoint.w)] * ghostWeight.w;
        vec4 p = modelViewMatrix * bone * vec4(position, 1.0);
        vPaint = position; vNormal = normalize(normalMatrix * mat3(bone) * normal); vView = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `uniform vec3 ink; uniform float opacity, phase, clock;
      varying vec3 vPaint, vNormal, vView;
      float grain(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        float speck = grain(floor(vPaint * 170.0));
        if (speck < 0.07) discard;
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.6);
        float shimmer = phase * (0.4 + 0.6 * sin(vPaint.y * 45.0 - clock * 30.0));
        gl_FragColor = vec4(ink * (0.82 + 0.18 * speck) + vec3(0.12) * rim + vec3(0.55) * shimmer,
          opacity * (0.58 + 0.42 * rim) * (0.85 + 0.15 * speck));
        #include <colorspace_fragment>
      }`,
  });
  mat.color = mat.uniforms.ink.value;
  return mat;
}

export class Recorder {
  constructor() { this.active = false; this.maxDuration = MAX_RECORD_SECONDS; }

  start(snap, opts = {}) {
    this.active = true;
    this.frames = [];
    this.events = [];
    this.t = 0;
    this.acc = 0;
    this.startPos = { x: snap.x, y: snap.y, z: snap.z };
    this.startHeading = opts.heading ?? snap.yaw ?? 0;
    this.retakeId = opts.retakeId ?? null;
    this.rewindsLeft = REWIND.uses;
    this.checkpoints = [];
    this._lastCpT = -1;
    this.armed = false; this.pathLen = 0; this._prev = { x: snap.x, z: snap.z };
    this.push(snap);
    if (opts.skaterState) this.checkpoint(opts.skaterState);
  }

  checkpoint(state) {
    this.checkpoints.push({ t: this.t, frameLen: this.frames.length, eventLen: this.events.length, state });
    if (this.checkpoints.length > REWIND.keep) this.checkpoints.splice(0, this.checkpoints.length - REWIND.keep);
    this._lastCpT = this.t;
  }

  canRewind() { return !!(this.active && this.rewindsLeft > 0 && this.checkpoints?.length > 0 && this.t > REWIND.minT); }

  /** VHS rewind: drop the last ~minBack seconds and hand back the skater state to restore. */
  rewind(minBack = 1.5) {
    if (!this.canRewind()) return null;
    let k = 0;
    for (let i = this.checkpoints.length - 1; i >= 0; i--) if (this.checkpoints[i].t <= this.t - minBack) { k = i; break; }
    const cp = this.checkpoints[k];
    // bails in the erased stretch never happened: hand their spilled bags back
    const spills = this.events.slice(cp.eventLen).filter((e) => e.type === 'bail' && e.spill).map((e) => e.spill);
    this.frames.length = cp.frameLen;
    this.events.length = cp.eventLen;
    this.t = cp.t; this.acc = 0; this._lastCpT = cp.t;
    this.armed = false; this._prev = null; // re-arm after leaving the ring again
    this.checkpoints.length = k + 1;
    this.rewindsLeft--;
    return { state: cp.state, t: cp.t, rewindsLeft: this.rewindsLeft, spills };
  }

  /** Restart the take from its original start point, keeping the retake link. */
  retry(snap, skaterState = null) {
    const p = this.startPos ?? snap, heading = this.startHeading ?? snap?.yaw ?? 0;
    const base = snap ? { ...snap } : { pose: POSE.roll, p1: 0, p2: 0, boardYaw: 0, flags: 0 };
    base.x = p.x; base.y = p.y; base.z = p.z; base.yaw = heading;
    this.start(base, { heading, retakeId: this.retakeId ?? null, skaterState });
  }

  get peakMult() { return peakOf(this.events ?? []); }

  push(s) { this.frames.push(s.x, s.y, s.z, s.yaw, s.pose, s.p1, s.p2, s.boardYaw, s.flags); }

  event(type, data = {}) { if (this.active) this.events.push({ t: this.t, type, ...data }); }

  update(dt, snap, skaterState = null) {
    if (!this.active) return;
    this.t += dt;
    this.acc += dt;
    while (this.acc >= DT) { this.acc -= DT; this.push(snap); }
    if (skaterState && snap.pose !== POSE.bail && this.t - this._lastCpT >= REWIND.every) this.checkpoint(skaterState);
  }

  get duration() { return this.frames.length / FRAME_SIZE / RECORD_HZ; }
  get tooLong() { return this.t > (this.maxDuration || MAX_RECORD_SECONDS); }
  distToStart(p) { return Math.hypot(p.x - this.startPos.x, p.z - this.startPos.z); }
  canClose(p) { return this.t > 2 && this.distToStart(p) < LOOP_CLOSE_DIST; }

  /** Per-frame: arm once the skater is clear of the ring, then report the instant the ring is touched (swept, so full speed never skips it). */
  checkAutoClose(p) {
    if (!this.active || !p) return false;
    const prev = this._prev ?? { x: p.x, z: p.z }, s = this.startPos;
    if (this._prev) this.pathLen += Math.hypot(p.x - prev.x, p.z - prev.z);
    this._prev = { x: p.x, z: p.z };
    const d = this.distToStart(p);
    if (!this.armed) { if (d > AUTO_CLOSE.arm) this.armed = true; return false; }
    if (this.t < AUTO_CLOSE.minTime || this.pathLen < AUTO_CLOSE.minPath) return false;
    // closest approach of the segment prev→p to the ring centre
    const vx = p.x - prev.x, vz = p.z - prev.z, len2 = vx * vx + vz * vz;
    let u = len2 > 1e-9 ? ((s.x - prev.x) * vx + (s.z - prev.z) * vz) / len2 : 0;
    u = Math.max(0, Math.min(1, u));
    return Math.hypot(prev.x + vx * u - s.x, prev.z + vz * u - s.z) < AUTO_CLOSE.radius;
  }

  /** Finish: blend the tail into the head so the loop is seamless. */
  finish() {
    this.active = false;
    const fr = new Float32Array(this.frames);
    const n = fr.length / FRAME_SIZE;
    const blendN = Math.min(30, Math.floor(n / 3));
    const ex = fr[0] - fr[(n - 1) * FRAME_SIZE], ey = fr[1] - fr[(n - 1) * FRAME_SIZE + 1], ez = fr[2] - fr[(n - 1) * FRAME_SIZE + 2];
    for (let k = 0; k < blendN; k++) {
      const idx = n - blendN + k;
      const w = (k + 1) / blendN;
      const o = idx * FRAME_SIZE;
      fr[o] += ex * w; fr[o + 1] += ey * w; fr[o + 2] += ez * w;
      fr[o + F.flags] = fr[o + F.flags] | FLAG.blend;
    }
    return { frames: fr, events: this.events.map(({ spill, ...e }) => e), duration: n / RECORD_HZ };
  }

  cancel() { this.active = false; this.frames = []; this.events = []; this.checkpoints = []; }
}

// One residue ribbon buffer per scene. Slots and storage change only when the crew changes.
const trailScenes = new WeakMap();
function crewTrails(scene) {
  if (trailScenes.has(scene)) return trailScenes.get(scene);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material); mesh.frustumCulled = false;
  scene.add(mesh);
  const crew = {
    mesh, slots: [], capacity: 0,
    grow(size) {
      const capacity = Math.max(4, this.capacity * 2, size), geo = new THREE.BufferGeometry();
      const pos = new Float32Array(capacity * TRAIL_N * 6), color = new Float32Array(capacity * TRAIL_N * 8), indices = [];
      if (this.capacity) { pos.set(mesh.geometry.attributes.position.array); color.set(mesh.geometry.attributes.color.array); }
      for (let i = 0; i < capacity; i++) for (let k = 0; k < TRAIL_N - 1; k++) {
        const a = (i * TRAIL_N + k) * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(color, 4).setUsage(THREE.DynamicDrawUsage)); geo.setIndex(indices);
      mesh.geometry.dispose(); mesh.geometry = geo; this.capacity = capacity;
    },
    add(g) {
      let slot = this.slots.indexOf(null); if (slot < 0) slot = this.slots.length;
      if (slot >= this.capacity) this.grow(slot + 1);
      this.slots[slot] = g; mesh.visible = true; return slot;
    },
    clear(slot) {
      if (slot == null || !this.capacity) return;
      mesh.geometry.attributes.color.array.fill(0, slot * TRAIL_N * 8, (slot + 1) * TRAIL_N * 8);
      mesh.geometry.attributes.color.needsUpdate = true;
    },
    remove(g) {
      this.clear(g.trailSlot); this.slots[g.trailSlot] = null;
      if (!this.slots.some(Boolean)) { scene.remove(mesh); mesh.geometry.dispose(); material.dispose(); trailScenes.delete(scene); }
    },
    update(g) {
      const geo = mesh.geometry, pos = geo.attributes.position.array, col = geo.attributes.color.array, c = g.mat.color;
      const start = g.trailSlot * TRAIL_N;
      for (let k = 0; k < TRAIL_N; k++) {
        const i = (g.trailHead + Math.min(k, g.trailCount - 1)) % TRAIL_N, p = i * 3;
        const o = (start + k) * 6, q = (start + k) * 8, x = g.trailPts[p], y = g.trailPts[p + 1], z = g.trailPts[p + 2];
        pos[o] = pos[o + 3] = x; pos[o + 1] = y + 0.12; pos[o + 2] = pos[o + 5] = z; pos[o + 4] = y + 0.55;
        const a = g.visible && g.enabled ? (1 - k / TRAIL_N) ** 2 * GHOST_INK.trailAlpha : 0;
        col[q] = col[q + 4] = c.r; col[q + 1] = col[q + 5] = c.g; col[q + 2] = col[q + 6] = c.b; col[q + 3] = a; col[q + 7] = a * 0.15;
      }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    },
  };
  trailScenes.set(scene, crew); return crew;
}

let ghostSeq = 0;
/** New Game / Load: restart crew numbering so names/colours follow the loaded save. */
export function resetGhostSeq() { ghostSeq = 0; }

export class Ghost {
  constructor(scene, data, opts = {}) {
    this.id = opts.id ?? ++ghostSeq;
    ghostSeq = Math.max(ghostSeq, this.id);
    this.name = opts.name ?? GHOST_NAMES[(this.id - 1) % GHOST_NAMES.length];
    this.color = opts.color ?? GHOST_COLORS[(this.id - 1) % GHOST_COLORS.length];
    this.frames = data.frames;
    this.events = data.events ?? [];
    this.duration = data.duration > 0 ? data.duration : this.frames.length / FRAME_SIZE / RECORD_HZ;
    this.n = this.frames.length / FRAME_SIZE;
    this.worldTime = finitePhase(opts.worldTime);
    this._waitDelay = delaySeconds(opts.waitDelay ?? data.waitDelay);
    this._offset = wrap(finitePhase(opts.offset ?? data.offset), 1);
    this._enabled = (opts.enabled ?? data.enabled) !== false;
    this._setCycleTime();
    this.evIdx = 0;
    this.loops = 0;
    this.runTime = 0;
    this.broken = -1;
    this.glitch = 0;      // >0 while glitching out after a ghost collision (seconds left)
    this.glitchAt = 0;    // loop time the collision happened at
    this.grace = 0;       // no-collide window after a reset
    this.sampled = {}; this.phase = 0;
    this.last = null;     // last sampled frame, used for collisions
    this.visible = true;
    this.actor = new Actor(this.name, true);
    this.trick = new GhostTrickTracker();
    const bag = opts.bag ?? data.bag;
    if (Array.isArray(bag)) this.actor.bag = bag.slice();
    this.peakMult = peakOf(this.events);
    this.scene = scene;
    this.pacerMode = false;   // retake pacer: translucent, no collisions, no factory interaction
    this.cloneOf = opts.cloneOf ?? data.cloneOf ?? null;
    this.syncCount = 0; this.lastSyncAt = new Map(); this.highFiveAt = -Infinity;
    this.lastInteractLoop = 0; this.prevInteractions = 0;

    this.tint = new THREE.Color(GHOST_INK.paper).lerp(new THREE.Color(this.color), GHOST_INK.tint);
    this.mat = sprayMaterial(this.tint.clone());
    this.cargoMat = new THREE.MeshBasicMaterial({ color: this.tint, transparent: true, opacity: 0.65, depthWrite: false, toneMapped: false });
    this.model = createSkater({ ghost: this.mat });
    batchGhostModel(this.model, this.mat);
    this.model.root.renderOrder = 3;
    this.model.root.visible = this.enabled;
    scene.add(this.model.root);

    this.trailPts = new Float32Array(TRAIL_N * 3);
    this.trailHead = 0; this.trailCount = 0;
    this.trails = crewTrails(scene); this.trailSlot = this.trails.add(this);
    this.trail = this.trails.mesh; // Shared, owned by the scene crew rather than this ghost.
    this.seekEvents(false);
    updateCargo(this.model, this.actor.bag, this.id, this.cargoMat);

    // path line for build mode
    this.pathLine = null;
    this.buildPath();
  }

  buildPath() {
    if (this.pathLine) { this.scene.remove(this.pathLine); this.pathLine.geometry.dispose(); this.pathLine.material.dispose(); }
    const pts = [];
    const cols = [];
    const c = new THREE.Color(this.color), bad = new THREE.Color(0xff2020);
    for (let k = 0; k < this.n; k += 3) {
      const o = k * FRAME_SIZE;
      pts.push(this.frames[o], this.frames[o + 1] + 0.15, this.frames[o + 2]);
      const cc = this.broken >= 0 && k >= this.broken ? bad : c;
      cols.push(cc.r, cc.g, cc.b);
    }
    pts.push(this.frames[0], this.frames[1] + 0.15, this.frames[2]);
    cols.push(c.r, c.g, c.b);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    this.pathLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, toneMapped: false }));
    let pathVisible = false;
    Object.defineProperty(this.pathLine, 'visible', {
      get: () => pathVisible && (this.enabled || this.pathSelected), set: value => { pathVisible = !!value; },
    });
    this.scene.add(this.pathLine);
  }

  showPath(visible, selected = false, dim = false) {
    this.pathSelected = selected;
    this.pathLine.visible = visible;
    this.pathLine.material.opacity = selected ? 1 : dim ? 0.15 : 0.9;
    this.pathLine.material.depthTest = !selected;
    this.pathLine.renderOrder = selected ? 10 : 0;
  }

  /** Returned object is reused. Pass an output object if the caller retains it. */
  sample(t, out = this.sampled) { return sampleFrame(this.frames, this.n, wrap(t, this.duration), RECORD_HZ, out); }

  get totalCycle() { return this.duration + this._waitDelay; }
  get waiting() { return !this.pacerMode && this.cycleT < this._waitDelay; }
  get waitDelay() { return this._waitDelay; }
  set waitDelay(value) {
    const next = delaySeconds(value);
    if (next === this._waitDelay) return;
    this._waitDelay = next;
    this._retime();
  }

  // Offset is a fraction of the complete cycle. t remains a recording-local time for
  // frame sampling, events and retake pacers, which always skate without a delay.
  get offset() { return this._offset; }
  set offset(value) {
    const next = wrap(finitePhase(value), 1);
    if (next === this._offset) return;
    this._offset = next;
    this._retime();
  }

  _setCycleTime() {
    const cycle = this.totalCycle;
    this.cycleT = wrap(this.worldTime + this.offset * cycle, cycle);
    // Keep exact loop boundaries stable when accumulating fractional frame times.
    if (cycle - this.cycleT < 1e-9) this.cycleT = 0;
    if (Math.abs(this.cycleT - this.waitDelay) < 1e-9) this.cycleT = this.waitDelay;
    this.t = Math.max(0, this.cycleT - this.waitDelay);
  }

  _retime() {
    if (this.pacerMode) return;
    this._setCycleTime();
    this.glitch = 0; this.phase = PHASE_TIME; this.grace = PHASE_TIME;
    this.resetActor(); this.seekEvents(); this.clearTrail(); this.last = null;
    this.snapPhase();
  }

  _playbackPose() {
    const s = this.sample(this.t);
    if (this.waiting) {
      s.pose = POSE.roll;
      s.p1 = s.p2 = s.boardYaw = s.flags = 0;
    }
    return s;
  }

  get enabled() { return this._enabled; }
  set enabled(value) {
    this._enabled = value !== false;
    if (!this.model) return;
    this.model.root.visible = this.enabled && this.visible;
    this.clearTrail(); this.last = null;
    if (this.enabled) {
      if (!this.pacerMode) { this._setCycleTime(); this.seekEvents(); }
      this.phase = PHASE_TIME; this.grace = PHASE_TIME; this.snapPhase();
    }
  }

  snapPhase() {
    const s = this._playbackPose();
    this.model._s = null;
    this.model.root.position.set(s.x, s.y, s.z); this.model.root.rotation.y = s.yaw;
    applyPose(this.model, s.pose, s.p1, s.p2, s.boardYaw, this.runTime + this.id, 1);
    updateCargo(this.model, this.actor.bag, this.runTime + this.id, this.cargoMat);
    updateGhostModel(this.model); this.mat.uniforms.phase.value = 1;
  }

  resetActor() {
    const a = this.actor;
    a.resetTally(); a.mult = 1;
    a.inside.clear(); a.lastOreCell = -1;
    a._scavDist = 0; a._scavX = a._scavZ = null; a._lastGrindCell = -1; a._gateCombo = false;
    a._carbonRun = null; a._wasAir = false;
    this.trick?.reset();
  }

  // A seek advances the cursor only: past gains may already have been donated.
  // Fresh loops retain events exactly at the start phase for the next update.
  seekEvents(skipCurrent = true) {
    this.evIdx = 0;
    if (this.waiting) return;
    while (this.evIdx < this.events.length) {
      const t = this.events[this.evIdx].t;
      if (t > this.t || (!skipCurrent && t === this.t)) break;
      this.evIdx++;
    }
  }

  clearTrail() { this.trailCount = 0; this.trails?.clear(this.trailSlot); }

  applyEvent(e) {
    const a = this.actor;
    if (e.type === 'gain') { a.tally[e.f] += e.amt; }
    else if (e.type === 'mult') { a.mult = e.m; }
    else if (e.type === 'comboEnd') { a.resetTally(); a.mult = 1; }
    else if (e.type === 'special') { a.special = !!e.on; }
    else if (e.type === 'maglift') {
      // Recorded Mag-Lift launch: the frames already carry the flight and the 'gain' event the LIFT; show the kick.
      if (this._fx && this.model?.root.visible) { const p = this.model.root.position; this._fx.sparks(p.x, p.y + 0.3, p.z, 0x28d8ff, 14, 6); }
    }
    else if (e.type === 'bail') {
      const n = a.bag.length;
      a.spillBag();
      a.resetTally(); a.mult = 1;
      if (n && this._fx && this.model?.root.visible) { const p = this.model.root.position; this._fx.pop(p.x, p.y + 2.2, p.z, `SPILLED -${n}`, '#ff5a3b', true); }
    }
  }

  update(dt, world, stats, fx, now = this.worldTime + dt) {
    const jump = Math.abs(now - this.worldTime - dt) > 1e-7;
    this.worldTime = now;
    if (!this.enabled) { this.model.root.visible = false; return; }
    const start = this.pacerMode ? this.t : this.cycleT;
    if (!this.pacerMode) this._setCycleTime();
    // A collision near the finish must not spill into the next parked interval.
    if (this.waiting && this.glitch > 0) {
      this.restart();
      this._needsSeek = true;
    }
    this._fx = fx;
    let s;
    this.phase = Math.max(0, this.phase - dt);
    this.mat.uniforms.phase.value = this.phase / PHASE_TIME; this.mat.uniforms.clock.value = now;
    if (this.broken >= 0) {
      this._needsSeek = true;
      s = this.sample(Math.max(0, (this.broken - 2) / RECORD_HZ));
      this.model.root.visible = this.visible && Math.floor(now * 4) % 2 === 0;
      this.mat.color.set(0xff2a2a);
    } else if (this.glitch > 0) {
      this.glitch -= dt; this.runTime += dt;
      s = this.sample(this.glitchAt);
      s.x += (Math.random() - 0.5) * 0.5; s.y += Math.random() * 0.25; s.z += (Math.random() - 0.5) * 0.5;
      s.yaw += (Math.random() - 0.5) * 0.8;
      this.model.root.visible = this.visible && Math.random() < 0.7;
      this.mat.color.set(Math.random() < 0.5 ? 0xf2e4cc : 0xc67069);
      if (this.glitch <= 0) this.restart();
    } else {
      this.mat.color.copy(this.tint); this.model.root.visible = this.visible;
      this.runTime += dt;
      const period = this.pacerMode ? this.duration : this.totalCycle;
      if (this.pacerMode) this.t = wrap(start + dt, period);
      // Seek rather than awarding events for time skipped during a load or repair.
      if (!this.pacerMode && (jump || this._needsSeek)) {
        this.seekEvents(false);
        this._needsSeek = false;
      } else {
        for (let end = start + dt; end >= period - 1e-9; end -= period) {
          while (this.evIdx < this.events.length) this.applyEvent(this.events[this.evIdx++]);
          this.evIdx = 0; this.loops++; this.syncCount = 0; this.clearTrail();
          this.trick.reset(); this.actor._carbonRun = null; this.actor._wasAir = false;
        }
      }
      if (!this.waiting) {
        while (this.evIdx < this.events.length && this.events[this.evIdx].t <= this.t) this.applyEvent(this.events[this.evIdx++]);
      }
      if (this.grace > 0) this.grace = Math.max(0, this.grace - dt);
      s = this._playbackPose();
      if (!this.pacerMode && !this.waiting) {
        this.actor.interact(world, s.x, s.y, s.z, this.trick.step(s, dt, this.actor.mult), stats, fx);
        const hits = this.actor.interactions || 0;
        if (hits > this.prevInteractions) this.lastInteractLoop = this.loops;
        this.prevInteractions = hits;
      }
    }
    this.mat.uniforms.opacity.value = this.pacerMode || this.waiting ? GHOST_INK.pacerAlpha : GHOST_INK.alpha;
    const P = this.model;
    P.root.position.set(s.x, s.y, s.z); P.root.rotation.y = s.yaw;
    applyPose(P, s.pose, s.p1, s.p2, s.boardYaw, this.runTime + this.id, dt);
    updateCargo(P, this.actor.bag, this.runTime + this.id, this.cargoMat); updateGhostModel(P);
    if (this.waiting) this.last = null;
    else { this.updateTrail(s); this.last = s; }
  }

  get canCollide() { return !this.waiting && !this.pacerMode && this.enabled && this.broken < 0 && this.glitch <= 0 && this.grace <= 0 && this.last !== null; }

  startGlitch() {
    this.glitchAt = this.t;
    this.glitch = GHOST_HIT.glitchTime + Math.random() * GHOST_HIT.glitchJitter;
  }

  // Softer collisions: a glitch rejoins the shared clock but keeps trick energy (tally + mult).
  restart() {
    this.glitch = 0; this._setCycleTime(); this.grace = GHOST_HIT.grace;
    const a = this.actor; a.inside.clear(); a.lastOreCell = -1; a._carbonRun = null; a._wasAir = false;
    this.trick.reset();
    this.clearTrail(); this.seekEvents(false);
  }

  /** Swap in a new take (retake), keeping identity, phase, cargo and clone link. */
  replaceRecording(data) {
    this.frames = data.frames;
    this.events = data.events ?? [];
    this.n = this.frames.length / FRAME_SIZE;
    this.duration = data.duration > 0 ? data.duration : this.n / RECORD_HZ;
    this.peakMult = peakOf(this.events);
    this._setCycleTime();
    this.evIdx = 0; this.broken = -1; this.glitch = 0; this.loops = 0; this.runTime = 0;
    this.syncCount = 0; this.lastInteractLoop = 0; this.prevInteractions = this.actor.interactions || 0;
    this.resetActor(); this.seekEvents(false);
    this.clearTrail(); this.last = null; this.phase = PHASE_TIME; this.grace = PHASE_TIME;
    this.buildPath();
    if (this.model) this.snapPhase();
  }

  startPoint() { const f = this.frames; return { x: f[0], y: f[1], z: f[2], yaw: f[3] }; }

  diagnostic() {
    const a = this.actor;
    if (this.broken >= 0) return { status: 'broken', label: 'BROKEN — path blocked' };
    if (!this.enabled) return { status: 'off', label: 'PAUSED' };
    if (this.events.some((e) => e.type === 'bail')) return { status: 'bails', label: 'BAILS — spills its bag every loop, re-record it' };
    if (a.bag.length >= (a.bagCap ?? 6) && this.loops - this.lastInteractLoop >= 1) return { status: 'jammed', label: 'BAG JAMMED — nowhere to drop' };
    if (this.loops >= 2 && (a.interactions || 0) === 0) return { status: 'idle', label: 'NO CONTACT — misses gates' };
    return { status: 'ok', label: `OK · ×${this.peakMult}` };
  }

  updateTrail(s) {
    this.trailHead = (this.trailHead + TRAIL_N - 1) % TRAIL_N;
    const o = this.trailHead * 3;
    this.trailPts[o] = s.x; this.trailPts[o + 1] = s.y; this.trailPts[o + 2] = s.z;
    this.trailCount = Math.min(TRAIL_N, this.trailCount + 1);
    this.trails.update(this);
  }

  validate(world) {
    const b = world.validateFrames(this.frames);
    if (b !== this.broken) {
      const wasBroken = this.broken >= 0;
      this.broken = b;
      this.buildPath();
      return { changed: true, nowBroken: b >= 0, wasBroken };
    }
    return { changed: false };
  }

  get itemsPerMin() { return this.runTime > 5 ? (this.actor.shippedTotal / this.runTime) * 60 : 0; }

  dispose() {
    this.scene.remove(this.model.root);
    this.trails.remove(this);
    if (this.pathLine) this.scene.remove(this.pathLine);
    // Body geometry is shared across the crew; inventory and ink belong to this ghost.
    this.model.cargoMesh?.geometry.dispose(); this.model.cargoMaterial?.dispose();
    this.mat.dispose();
    for (const material of this.cargoMat.userData.itemMats?.values() ?? []) material.dispose();
    this.cargoMat.dispose();
    this.pathLine?.geometry.dispose();
    this.pathLine?.material.dispose();
  }

  serialize() {
    return {
      id: this.id, name: this.name, color: this.color, offset: this.offset, offsetUnit: 'cycle', waitDelay: this.waitDelay, enabled: this.enabled, duration: this.duration, events: this.events,
      bag: this.actor.bag.slice(), frames: b64FromF32(this.frames), cloneOf: this.cloneOf,
    };
  }
}

export function b64FromF32(f32) {
  const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function f32FromB64(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

const collisionCrew = [];
const sortGhostX = (a, b) => a.last.x - b.last.x;
/** Sweep along X: exact collision cylinder glitches both; a near-miss band sparks a "SYNC!" bonus. */
export function collideGhosts(ghosts, fx, now = performance.now() / 1000) {
  collisionCrew.length = 0;
  for (const g of ghosts) if (g.canCollide && g.enabled !== false) collisionCrew.push(g);
  collisionCrew.sort(sortGhostX);
  const radius = GHOST_HIT.radius, radius2 = radius * radius, reach = Math.max(radius, SYNC.max);
  const syncMin2 = SYNC.min * SYNC.min, syncMax2 = SYNC.max * SYNC.max;
  for (let i = 0; i < collisionCrew.length; i++) {
    const a = collisionCrew[i]; if (!a.canCollide) continue;
    for (let j = i + 1; j < collisionCrew.length; j++) {
      const b = collisionCrew[j], p = a.last, q = b.last, dx = q.x - p.x;
      if (dx > reach) break;
      if (!b.canCollide || Math.abs(p.y - q.y) > GHOST_HIT.height) continue;
      const dz = p.z - q.z, d2 = dx * dx + dz * dz;
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, mz = (p.z + q.z) / 2;
      if (d2 <= radius2) {
        a.startGlitch(); b.startGlitch();
        fx?.sparks(mx, my + 0.8, mz, a.color, 14, 6); fx?.sparks(mx, my + 0.8, mz, b.color, 14, 6);
        fx?.pop(mx, my + 2, mz, 'GLITCH!', '#ff00ff', true); break;
      }
      if (d2 < syncMin2 || d2 > syncMax2) continue;
      if (!a.lastSyncAt || !b.lastSyncAt) continue;
      if ((a.syncCount ?? 0) >= SYNC.perLoop || (b.syncCount ?? 0) >= SYNC.perLoop) continue;
      const last = Math.max(a.lastSyncAt.get(b.id) ?? -Infinity, b.lastSyncAt.get(a.id) ?? -Infinity);
      if (now - last < SYNC.cooldown) continue;
      a.lastSyncAt.set(b.id, now); b.lastSyncAt.set(a.id, now);
      a.syncCount++; b.syncCount++;
      a.actor.mult += 1; b.actor.mult += 1;
      fx?.sparks(mx, my + 1, mz, 0x18d8ff, 10, 4); fx?.sparks(mx, my + 1, mz, 0xffd624, 10, 4);
      fx?.pop(mx, my + 2.1, mz, 'SYNC! +1×', '#18d8ff', true);
    }
  }
}

const crewTravel = {};
/** Player vs crew synergy: high-five on close pass, slipstream draft when riding a ghost's wake. */
export function interactPlayerWithCrew(playerPos, playerHeading, playerSpeed, ghosts, fx, now = performance.now() / 1000) {
  const out = { drafting: false, draftGhost: null, highFive: null };
  if (!playerPos || !ghosts?.length) return out;
  const hx = Math.sin(playerHeading || 0), hz = Math.cos(playerHeading || 0);
  let bestDraft = Infinity;
  for (const g of ghosts) {
    if (!g.enabled || g.broken >= 0 || g.pacerMode || !g.last) continue;
    const s = g.last, dx = s.x - playerPos.x, dz = s.z - playerPos.z, dy = Math.abs(s.y - (playerPos.y ?? 0));
    const dist = Math.hypot(dx, dz);
    if (dist < CREW.highFive && dy < CREW.highFiveDy && now - g.highFiveAt > CREW.highFiveCd && !out.highFive) {
      g.highFiveAt = now; out.highFive = g;
      const mx = (s.x + playerPos.x) / 2, my = (s.y + (playerPos.y ?? s.y)) / 2, mz = (s.z + playerPos.z) / 2;
      fx?.sparks(mx, my + 1.4, mz, 0xffd624, 16, 5); fx?.sparks(mx, my + 1.4, mz, g.color, 8, 4);
      fx?.pop(mx, my + 2.2, mz, 'HIGH-FIVE!', '#ffd624', false);
    }
    if (dist < CREW.draft && dy < CREW.draftDy && playerSpeed > CREW.draftSpeed && dist < bestDraft) {
      // Travel direction from the recorded path (body yaw can be flipped while riding fakie).
      let tx = Math.sin(s.yaw), tz = Math.cos(s.yaw);
      if (g.frames && g.duration > 0 && !(g.glitch > 0)) {
        const ahead = g.sample(g.t + 0.1, crewTravel), vx = ahead.x - s.x, vz = ahead.z - s.z, len = Math.hypot(vx, vz);
        if (len > 0.02) { tx = vx / len; tz = vz / len; }
      }
      if (hx * tx + hz * tz > CREW.draftDot) { bestDraft = dist; out.drafting = true; out.draftGhost = g; }
    }
  }
  return out;
}

const CLONE_NUMERALS = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
// Evenly space the source and its shifts on the shared clock, including parked time.
export function cloneGhost(scene, source, ghosts = []) {
  const siblings = ghosts.filter(g => g.cloneOf === source.id);
  const n = siblings.length, spacing = 1 / (n + 2);
  const name = `${source.name} ${CLONE_NUMERALS[Math.min(n, CLONE_NUMERALS.length - 1)]}`;
  const clone = new Ghost(scene, { frames: new Float32Array(source.frames), events: source.events.slice(), duration: source.duration },
    { name, color: source.color, offset: source.offset + (n + 1) * spacing, cloneOf: source.id,
      waitDelay: source.waitDelay, worldTime: source.worldTime });
  siblings.forEach((g, i) => { g.offset = source.offset + (i + 1) * spacing; });
  return clone;
}

const predictionBounds = new WeakMap();
function bounds(g) {
  let b = predictionBounds.get(g.frames);
  if (b) return b;
  b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < g.frames.length; i += FRAME_SIZE) {
    b.x0 = Math.min(b.x0, g.frames[i]); b.x1 = Math.max(b.x1, g.frames[i]);
    b.y0 = Math.min(b.y0, g.frames[i + 1]); b.y1 = Math.max(b.y1, g.frames[i + 1]);
    b.z0 = Math.min(b.z0, g.frames[i + 2]); b.z1 = Math.max(b.z1, g.frames[i + 2]);
  }
  predictionBounds.set(g.frames, b); return b;
}
const cycleLength = g => g.duration + (g.waitDelay || 0);
const cyclePosition = g => g.cycleT ?? g.t ?? (g.offset || 0) * cycleLength(g);
const predictive = g => !g.pacerMode && g.enabled !== false && !(g.broken >= 0) && g.duration > 0 && g.frames?.length >= FRAME_SIZE;
const gcd = (a, b) => { while (b) { const r = a % b; a = b; b = r; } return a; };
function predictionWindow(ghosts) {
  const cap = 120 * RECORD_HZ;
  let ticks = 1;
  for (const g of ghosts) if (predictive(g)) {
    const n = Math.max(1, Math.round(cycleLength(g) * RECORD_HZ));
    ticks = ticks / gcd(ticks, n) * n; if (ticks >= cap) return 120;
  }
  return Math.min(120, ticks / RECORD_HZ);
}

// Exact swept cylinder intersection between recorded frame boundaries. This catches
// fast crossings that discrete snapshots alone could miss, including vertical separation.
function pairConflict(a, b, horizon, delta = 0) {
  const ab = bounds(a), bb = bounds(b), r = GHOST_HIT.radius, h = GHOST_HIT.height;
  if (ab.x1 + r < bb.x0 || bb.x1 + r < ab.x0 || ab.z1 + r < bb.z0 || bb.z1 + r < ab.z0 || ab.y1 + h < bb.y0 || bb.y1 + h < ab.y0) return null;
  const ap = {}, aq = {}, bp = {}, bq = {};
  const phaseA = cyclePosition(a), phaseB = cyclePosition(b) + delta;
  const cycleA = cycleLength(a), cycleB = cycleLength(b);
  const sample = (g, t, out) => sampleFrame(g.frames, g.frames.length / FRAME_SIZE, t, RECORD_HZ, out);
  let time = 0;
  while (time < horizon) {
    const ta = wrap(phaseA + time, cycleA) - (a.waitDelay || 0);
    const tb = wrap(phaseB + time, cycleB) - (b.waitDelay || 0);
    // A parked ghost has no collision cylinder. Resume the sweep when both can move.
    if (ta < 0 || tb < 0) {
      time += Math.max(1e-8, -ta, -tb);
      continue;
    }
    const nextA = Math.min(a.duration, (Math.floor(ta * RECORD_HZ + 1e-7) + 1) / RECORD_HZ);
    const nextB = Math.min(b.duration, (Math.floor(tb * RECORD_HZ + 1e-7) + 1) / RECORD_HZ);
    const dt = Math.min(nextA - ta, nextB - tb, horizon - time);
    if (dt < 1e-9) { time += 1e-8; continue; }
    sample(a, ta, ap); sample(b, tb, bp);
    // The tail is held through the final recorded interval, just like playback.
    sample(a, Math.min(a.duration - 1e-10, ta + dt), aq); sample(b, Math.min(b.duration - 1e-10, tb + dt), bq);
    const x = ap.x - bp.x, z = ap.z - bp.z, y = ap.y - bp.y;
    const vx = aq.x - bq.x - x, vz = aq.z - bq.z - z, vy = aq.y - bq.y - y;
    const A = vx * vx + vz * vz, B = 2 * (x * vx + z * vz), C = x * x + z * z - r * r;
    let lo = 0, hi = 1;
    if (A < 1e-16) { if (C > 1e-10) { time += dt; continue; } }
    else {
      const discriminant = B * B - 4 * A * C;
      if (discriminant < 0) { time += dt; continue; }
      const root = Math.sqrt(discriminant); lo = Math.max(lo, (-B - root) / (2 * A)); hi = Math.min(hi, (-B + root) / (2 * A));
    }
    if (Math.abs(vy) < 1e-12) { if (Math.abs(y) > h) { time += dt; continue; } }
    else { const u = (-h - y) / vy, v = (h - y) / vy; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v)); }
    if (lo <= hi && hi >= 0 && lo <= 1) {
      lo = Math.max(0, lo);
      return { a: a.id, b: b.id, x: (ap.x + bp.x + (aq.x - ap.x + bq.x - bp.x) * lo) / 2,
        y: (ap.y + bp.y + (aq.y - ap.y + bq.y - bp.y) * lo) / 2, z: (ap.z + bp.z + (aq.z - ap.z + bq.z - bp.z) * lo) / 2, t: time + dt * lo };
    }
    time += dt;
  }
  return null;
}

/** Absolute suggested phase, or null when +/-3 seconds cannot clear this ghost's conflicts. */
export function suggestOffset(ghosts, id) {
  const g = ghosts.find(g => g.id === id);
  if (!g || !predictive(g)) return null;
  const window = predictionWindow(ghosts);
  const clear = delta => ghosts.every(other => other === g || !predictive(other) || !pairConflict(other, g, window, delta));
  if (clear(0)) return g.offset || 0;
  for (let steps = 1; steps <= 12; steps++) for (const sign of [1, -1]) {
    const delta = steps * 0.25 * sign;
    if (clear(delta)) return wrap((g.offset || 0) + delta / cycleLength(g), 1);
  }
  return null;
}

// The crew panel calls this every frame. Reuse a complete-period forecast until
// a phase/state changes or its first hit passes; capped forecasts refresh each second.
const forecastCache = new WeakMap();
function sameForecastState(ghosts, cache) {
  if (ghosts.length !== cache.states.length) return false;
  for (let i = 0; i < ghosts.length; i++) {
    const g = ghosts[i], state = cache.states[i], duration = cycleLength(g) || 1;
    const base = wrap(cyclePosition(g) - (g.runTime || 0), duration);
    const phaseDiff = wrap(base - state.base + duration / 2, duration) - duration / 2;
    if (g !== state.g || g.frames !== state.frames || g.duration !== state.duration || g.waitDelay !== state.waitDelay || g.pacerMode !== state.pacerMode || g.offset !== state.offset || g.enabled !== state.enabled || g.broken !== state.broken || (g.glitch > 0) !== state.glitch || Math.abs(phaseDiff) > 1e-6) return false;
  }
  return true;
}

/** First predicted hit per enabled, valid pair; t is seconds from the current crew phases. */
export function ghostConflicts(ghosts) {
  const cached = forecastCache.get(ghosts), clock = ghosts.find(predictive)?.runTime || 0;
  if (cached && sameForecastState(ghosts, cached)) {
    const age = clock - cached.clock;
    if (age >= -1e-7 && (age === 0 || age < cached.expires)) {
      for (let i = 0; i < cached.list.length; i++) cached.list[i].t = Math.max(0, cached.times[i] - age);
      return cached.list;
    }
  }
  const window = predictionWindow(ghosts), list = [], suggestions = new Map();
  for (let i = 0; i < ghosts.length; i++) {
    const a = ghosts[i]; if (!predictive(a)) continue;
    for (let j = i + 1; j < ghosts.length; j++) {
      const b = ghosts[j]; if (!predictive(b)) continue;
      const hit = pairConflict(a, b, window); if (!hit) continue;
      if (!suggestions.has(b.id)) suggestions.set(b.id, suggestOffset(ghosts, b.id));
      hit.nudge = suggestions.get(b.id); list.push(hit);
    }
  }
  const states = ghosts.map(g => ({ g, frames: g.frames, duration: g.duration, waitDelay: g.waitDelay, pacerMode: g.pacerMode, offset: g.offset, enabled: g.enabled, broken: g.broken,
    glitch: g.glitch > 0, base: wrap(cyclePosition(g) - (g.runTime || 0), cycleLength(g) || 1) }));
  const times = list.map(hit => hit.t);
  forecastCache.set(ghosts, { states, list, times, clock, expires: Math.min(window < 120 ? Infinity : 1, ...times) });
  return list;
}

const conflictScenes = new WeakMap();
/** One instanced hazard mesh, pulsing while rendered; null disposes and clears it. */
export function showGhostConflicts(scene, list) {
  const old = conflictScenes.get(scene);
  if (old) { scene.remove(old); old.geometry.dispose(); old.material.dispose(); conflictScenes.delete(scene); }
  if (!list?.length) return;
  const ring = new THREE.TorusGeometry(1.05, 0.045, 4, 32).rotateX(Math.PI / 2);
  const x1 = new THREE.BoxGeometry(1.25, 0.065, 0.085).rotateY(Math.PI / 4);
  const x2 = new THREE.BoxGeometry(1.25, 0.065, 0.085).rotateY(-Math.PI / 4);
  const geometry = mergeGeometries([ring, x1, x2]); ring.dispose(); x1.dispose(); x2.dispose();
  const material = new THREE.MeshBasicMaterial({ color: 0xff4433, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geometry, material, list.length), matrix = new THREE.Matrix4();
  for (let i = 0; i < list.length; i++) { const p = list[i]; matrix.makeTranslation(p.x, (p.y ?? 0) + 0.12, p.z); mesh.setMatrixAt(i, matrix); }
  mesh.instanceMatrix.needsUpdate = true; mesh.renderOrder = 5;
  mesh.onBeforeRender = () => { material.opacity = 0.52 + Math.sin(performance.now() * 0.007) * 0.25; };
  scene.add(mesh); conflictScenes.set(scene, mesh);
}
