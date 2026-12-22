// Player skater: arcade THPS-style physics, tricks, combos and trick energy.
import * as THREE from 'three';
import { PHYS, CELL, BALANCE, WALK, WALK_POSE, GRIND_SWITCH, REVERT, BONELESS } from '../config.js';
import { POSE, FLAG } from './frame.js';
import { Balance } from './balance.js';

const TAU = Math.PI * 2;
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const WALL = { probes: 16, radius: 0.75, height: 1, minSpeed: 6, rideMinSpeed: 3, minAngle: 8 * Math.PI / 180,
  maxAngle: 65 * Math.PI / 180, plantAngle: 55 * Math.PI / 180, plantRadius: 1,
  gravity: 0.35, kick: 2.4, duration: 1.3, drag: 0.8, gap: 0.32, liftEvery: 0.3,
  walliePop: 1.05, plantPop: 1.08, plantFreeze: 0.12, cooldown: 0.25, turnRate: 12 };
const GRIND = { junctionAngle: 25 * Math.PI / 180, maxTurnAngle: 85 * Math.PI / 180, drag: 0.5, endPop: 3.2, maxTransitions: 4096, rebuildSnap: 0.35 };
const LIP = { duration: 1.5, minSpeed: 3, snapBelow: 0.8, tick: 0.3, dropSpeed: 0.65 };
const TRANSFER = { airTime: 0.6, points: 180 };
const PUMP = { accel: 5, minSlope: 0.1, crestSlope: 0.18, crestSpeed: 4 };
const COYOTE_TIME = 0.16;
const JUMP_BUFFER_TIME = 0.16;
const LANDING = { step: 0.04, horizon: 2, refinements: 5, sideHeight: 0.55 };
const RAIL_ASSIST = { probes: [0.1, 0.2], minSpeed: 2.5, minAlignment: 0.5, gain: 3, maxLateralSpeed: 4.5 };
// Cruise auto-grind. Grind is always "held" in the air, so the catch itself has to be picky:
// loose on the way down, tight on the way up (only a rail right overhead), no lip stalls or coping catches while
// launching, and the rail you just hopped off (steering) or rolled off the end of stays off-limits for `relatch` s.
const CRUISE_GRIND = { falling: 1.0, rising: 0.4, risingAbove: 0.15, relatch: 1.0, hopTurn: 0.45, sideHop: 0.3 };
const SPECIAL = { points: 3600, drain: 0.025, duration: 12, doubleTap: 0.32, inputWindow: 0.45 };
const SPECIALS = {
  flip: ['Kickflip Underflip', 'Hardflip Late Flip', 'Casper Flip'],
  grab: ['Christ Air', 'Madonna', 'Judo'],
  grind: ['Darkslide', 'Hurricane', 'Rocket Grind'],
};
const DRAFT = { topSpeed: 1.18, balance: 0.78, bonusAfter: 0.75, bonusCd: 4.0, points: 120 };
const BOOST = { topSpeed: 1.25, accel: 14, linger: 1.4, ease: 0.6, cooldown: 0.6 };
const SPUR = { grindSpeed: 1.35 };
// Tier 2/3 council hooks: Hawser uphill induction, Spin-Cast Drum full-pipe loop, Walking Beam kinetic launch.
const HAWSER = { points: 220 };
const DRUM = { wallX: 2.2, align: 0.5, drag: 1.2, axialDamp: 0.6, troughExit: 0.5, cooldown: 0.8, maxTime: 4,
  loopPoints: 450, tapPoints: 300, exitSpeedMult: 1.05, ollie: 0.55 };
const BEAM = { minDy: 0.35, gain: 2.2, base: 2.2, points: 350 };
const QUENCH = { duration: 10, minCarve: 0.1 };
const GAP = { points: 320, mult: 2, energy: 2 };
/** Skyline Spine Transfer landmark bonus (CRED is paid by Stats#noteSkylineSpine via the onSkylineSpine hook). */
const SKYLINE = { points: 750, mult: 2, special: 0.3, cooldown: 4, clear: 0.25 };
const LANDMARKS = ['starterSpot', 'ladle', 'coolingPond', 'crusherRow', 'theSpur', 'skylineSpine'];
/** Flow State level-up perk (formerly the Zine deck). */
const ZINE = { specialDuration: 1.5, comboGrace: 1.5 };
const RAMPS = new Set(['bank', 'funbox', 'kicker', 'quarter', 'spine', 'manualPad', 'ladle', 'coolingPond', 'skylineSpine',
  'quarterCornerIn', 'quarterCornerOut', 'pyramidHip', 'rollIn', 'euroGap', 'impellerHub', 'slipwayWays']);
/** Launch pads name their own trick: def.launchPad.trick, else the label in title case ('IRIS LAUNCH!' -> 'Iris Launch'). */
export const launchTrickName = (pad) => pad?.trick ?? (pad?.label
  ? pad.label.replace(/!+$/, '').toLowerCase().replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()) : 'Mag-Lift');
const samePiece = (a, b) => !!a && !!b && (a === b || (a.id != null && a.id === b.id));

const FLIPS = { n: 'Kickflip', u: 'Impossible', d: 'Pop Shove-It', l: 'Heelflip', r: 'Varial Kickflip' };
const FLIP_KIND = { n: 0, l: 1, d: 2, r: 3, u: 4 };
const GRABS = { n: 'Indy', u: 'Nosegrab', d: 'Tailgrab', l: 'Melon', r: 'Method' };
const GRINDS = { n: '50-50', u: 'Nosegrind', d: '5-0', l: 'Boardslide', r: 'Lipslide' };
const LEDGE_GRINDS = { n: '50-50', u: 'Crooked', d: 'Smith', l: 'Feeble', r: 'Bluntslide' };
const COPING_GRINDS = { n: 'Coping 50-50', u: 'Coping Smith', d: 'Coping Smith', l: 'Coping Boardslide', r: 'Coping Lipslide' };
const STALLS = { n: 'Rock to Fakie', u: 'Axle Stall', d: 'Axle Stall', l: 'Disaster', r: 'Disaster' };
const DOUBLE_FLIPS = { n: 'Double Kickflip', l: 'Double Heelflip', d: '360 Flip', r: '360 Hardflip', u: 'Laser Flip' };
const TWEAK_GRABS = { n: 'Japan Air', u: 'Christ Air', d: 'Benihana', l: 'Rocket Air', r: 'Stalefish Tweak' };
const MANUAL_EXT = {
  flip: [['Casper', 150, Math.PI * 0.08, Math.PI], ['Anti-Casper', 160, -Math.PI * 0.08, Math.PI]],
  grab: [['Handstand', 180, 0, 0], ['Pogo', 140, Math.PI * 0.12, 0.35]],
  grind: [['Primo', 150, Math.PI / 2, Math.PI / 2], ['Truckstand', 170, Math.PI * 0.45, Math.PI * 0.4]],
};
const GRIND_EXT = {
  flip: [['Darkslide', 160, Math.PI / 2, true], ['Boardslide', 130, Math.PI / 2, false], ['Salad Grind', 150, Math.PI * 0.16, false]],
  grab: [['Smith Grind', 140, -Math.PI * 0.18, false], ['Crooked', 140, Math.PI * 0.16, false], ['Nosegrind', 130, 0, false]],
  grind: [['50-50', 120, 0, false], ['5-0', 125, 0, false], ['Nosegrind', 130, 0, false], ['Boardslide', 130, Math.PI / 2, false]],
};
const SPINE_TRANSFER = { reach: 5.2, points: 400 };
const ACID_DROP = { minHeight: 1.2, reach: 3.0, minSlope: 0.40, acidSlope: 0.85, acidPts: 350, bankPts: 250, pullVy: -12 };
const AIR_OUT = { points: 150, minSpeed: 6.5, speedFrac: 0.76, vyFrac: 0.9, nudge: 0.35 };

const _tiltAxis = new THREE.Vector3();
const _tiltTarget = new THREE.Quaternion();
const _tiltIdentity = new THREE.Quaternion();

export class Skater {
  constructor(world, actor, hooks = {}) {
    this.world = world;
    this.actor = actor;
    this.hooks = hooks;
    this.mods = { pop: 1, balance: 1, wallride: 1, speed: 1 };
    this.special = { value: 0, ready: false, remaining: 0 };
    this.specialTap = { dir: 'n', t: -Infinity };
    this.specialInput = { dir: 'n', until: -Infinity };
    this.lastInputDir = 'n';
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.bodyYaw = 0;
    this.yawOffset = 0;
    this.surfaceTilt = new THREE.Quaternion();
    this.speed = 0;
    this.vy = 0;
    this.mode = 'ground';
    this.fakie = false;
    this.nollie = false;
    this.flip = null;
    this.grab = null;
    this.grind = null;
    this.lip = null;
    this.manualExt = null;
    this.manualExtCd = 0;
    this.manualExtIdx = 0;
    this.spineSafe = false;
    this.spineDone = false;
    this.dropDone = false;
    this.acidDrop = null;
    this.lastGrab = null;
    this.lastFlip = null;
    this.launchPiece = null;
    this.launchSlope = 0;
    this.transferAwarded = false;
    this.skyline = null;          // { piece, side, done } while airborne off the Skyline Spine
    this.skylineCd = -Infinity;   // repeat cooldown (s, skater clock)
    this.magLiftCd = -Infinity;   // Mag-Lift pad re-fire cooldown (s, skater clock)
    this.drum = null;             // Spin-Cast Drum full-pipe ride (mode 'drum'): cylinder lock state
    this.drumCd = 0;              // re-entry cooldown after leaving the drum (s)
    this.manual = false;
    this.manualT = 0;
    this.manualQueued = null; // manual pressed in the air: land into it
    this.walking = false;     // THUG off-board mode (mode stays 'ground')
    this.hop = null;          // visual hop { t, dur, h } (walk hop / dismount / remount)
    this.walkLift = 0;
    this.sketchyT = 0;
    this.balance = new Balance();
    this.assist = false;      // Cruise controls: self-balancing grinds / manuals, auto specials, auto revert
    this.pushing = false;
    this.airTime = 0;
    this.liftT = 0;
    this.spinAccum = 0;
    this.spinAwarded = 0;
    // Trick-gated resource latches (see trickState()): generous per-jump flags so extraction feels fair.
    this.comboKinds = new Set(); // 'grind' | 'manual' | 'flip' | 'grab' | 'lip' | 'wall' in the current combo
    this.airFlipped = false;     // a flip started, or |spin| >= ~145°, during this air (until landing)
    this.airGrabbed = false;     // holding a grab, or released one < 0.35 s ago, during this air
    this.grabReleaseT = 0;
    this.vert = null;
    this.wall = null;
    this.plant = null;
    this.plantUsed = false;
    this.noWallT = 0;
    this.airHeading = null;
    this.revertPressedAt = this.vertLandedAt = -Infinity;
    this.revert = null;
    this.revertLinkUntil = null;
    this.bailT = 0;
    this.noGrindT = 0;
    this.grindBuffer = 0;
    this.coyoteT = 0;
    this.jumpBufferT = 0;
    this.ollieHeld = false;
    this.walking = false; this.hop = null; this.walkLift = 0; this.sketchyT = 0;
    this.steerSmooth = 0;
    this.isCarving = 0;
    this.isBraking = false;
    this.landImpact = 0;
    this.predictedLanding = null;
    this.bonelessT = 0;
    this.charging = false;
    this.charge = 0;
    this.release = null;
    this.boardYaw = 0;
    this.t = 0;
    this.score = 0;
    this.bestCombo = 0;
    this.combo = { active: false, points: 0, mult: 0, names: [], grace: 0, balanceT: 0, special: false, specialCredited: 0 };
    this.stats = { grindDist: 0, airTime: 0 };
    this.spawnPoint = { x: 0, z: 0, heading: 0 };
    // crew / landmark / perk state
    this.drafting = false;
    this.draftT = 0;
    this.draftBonusCd = 0;
    this.draftMix = 0;
    this.quenchedT = 0;
    this.boostT = 0;
    this.boostCd = 0;
    this.onBooster = false;
    this.curPiece = null;
    this.flowState = false; // Flow State level-up perk (upgrades.js)
  }

  spawn(x, z, heading) {
    this.endWall();
    this.endLip();
    this.bankPendingRevert();
    this.spawnPoint = { x, z, heading };
    this.pos.set(x, this.world.heightAt(x, z), z);
    this.heading = heading;
    this.bodyYaw = heading;
    this.speed = 0;
    this.vy = 0;
    this.mode = 'ground';
    this.grind = this.flip = this.grab = null;
    this.manualExt = null; this.manualExtCd = 0; this.manualExtIdx = 0;
    this.spineSafe = false; this.spineDone = false; this.dropDone = false; this.acidDrop = null;
    this.lastGrab = null; this.lastFlip = null;
    this.drum = null; this.drumCd = 0;
    this.vert = null;
    this.launchPiece = null;
    this.skyline = null;
    this.plant = this.revert = null;
    this.plantUsed = false;
    this.airHeading = null;
    this.revertPressedAt = this.vertLandedAt = -Infinity;
    this.noWallT = this.noGrindT = this.grindBuffer = 0;
    this.coyoteT = this.jumpBufferT = 0;
    this.ollieHeld = false;
    this.steerSmooth = this.isCarving = this.landImpact = 0;
    this.isBraking = false;
    this.predictedLanding = null;
    this.charging = false; this.charge = 0; this.release = null;
    this.yawOffset = this.boardYaw = 0;
    this.surfaceTilt.identity();
    this.fakie = false;
    this.nollie = false;
    this.endManual();
    this.balance.stop();
    this.specialTap.t = this.specialInput.until = -Infinity;
    this.lastInputDir = 'n';
  }

  respawn() { const s = this.spawnPoint; this.endCombo(true); this.spawn(s.x, s.z, s.heading); }

  dir() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }

  /** Ramp pieces, or bare terrain banks / rollers / bowls / berms (pump + crest launch surfaces). */
  onRamp(piece, x, z) {
    if (RAMPS.has(piece?.type) || piece?.def?.ramp) return true; // def.ramp: skateable transitions inside factory halls
    return (!piece || piece.type === 'rail') && !!this.world.isRampAt?.(x, z);
  }

  /** Bare terrain road grade or stair set (never a ramp lip). */
  onRoad(piece) {
    return !piece && !!this.world.isSlopeAt?.(this.pos.x, this.pos.z);
  }

  /**
   * Remember the last calm spot on solid ground; skating off a quay splashes you back there. Ore excavations are
   * covered by a skateable steel floor grate (ore.js), so they are ordinary plaza ground — no bail, no kick-out.
   * Ghosts replay recorded frames and never run this.
   */
  trackSafeGround(dt) {
    const w = this.world, p = this.pos;
    if (!w.isWaterAt) return;
    if (w.isWaterAt(p.x, p.z)) {
      if (this.mode !== 'grind' && p.y < (w.waterY ?? -1.1) + 0.1) this.splash();
      return;
    }
    this.safeT = (this.safeT ?? 0) - dt;
    if (this.mode !== 'ground' || this.safeT > 0 || this.manual) return;
    const h = w.heightAt(p.x, p.z);
    if (h > 50 || Math.abs(h - p.y) > 0.08 || w.isRampAt?.(p.x, p.z) || w.isSlopeAt?.(p.x, p.z) || w.pieceAt?.(p.x, p.z)) return;
    let heading = this.heading;
    const ahead = (d) => {
      const x = p.x + Math.sin(heading) * d, z = p.z + Math.cos(heading) * d;
      return w.isWaterAt(x, z);
    };
    if (ahead(2) || ahead(4) || ahead(8)) heading += Math.PI;
    this.lastSafe = { x: p.x, z: p.z, heading };
    this.safeT = 0.5;
  }

  splash() {
    const s = this.lastSafe ?? this.spawnPoint;
    this.hooks.onSplash?.(this.pos.x, this.pos.z);
    this.hooks.onBump?.();
    this.retryAt(s.x, s.z, s.heading);
    this.safeT = 0.5;
  }

  mod(name) { const value = this.mods?.[name]; return Number.isFinite(value) && value > 0 ? value : 1; }

  // ---------------- speed caps / perks / landmarks ----------------
  /** Top speed including crew draft + rail booster (both ease out instead of snapping). */
  speedCap(extra = 1) {
    const draft = 1 + (DRAFT.topSpeed - 1) * this.draftMix;
    const boost = 1 + (BOOST.topSpeed - 1) * Math.min(1, this.boostT / BOOST.ease);
    return PHYS.maxSpeed * this.mod('speed') * Math.max(draft, boost) * extra;
  }
  pushCap() { return PHYS.maxPushSpeed * this.mod('speed') * (1 + (DRAFT.topSpeed - 1) * this.draftMix); }
  balanceMod() { return this.mod('balance') * (this.drafting ? DRAFT.balance : 1); }
  specialDuration() { return SPECIAL.duration * (this.flowState ? ZINE.specialDuration : 1); }
  comboGrace() { return PHYS.comboGrace + (this.flowState ? ZINE.comboGrace : 0); }
  pieceType(piece = this.curPiece) { return piece?.type ?? null; }
  /** The Ladle: vert airs, spins and lip stalls on it count double. */
  ladleActive() {
    return this.pieceType() === 'ladle' || this.lip?.piece?.type === 'ladle' ||
      (this.mode === 'air' && this.launchPiece?.type === 'ladle');
  }
  isLandmark(piece) { return LANDMARKS.includes(piece?.type); }

  setSpecialState(on) {
    on = !!on;
    const changed = this.actor.special !== on || this.combo.special !== on;
    this.combo.special = on;
    if (!changed) return;
    this.actor.special = on;
    this.hooks.onSpecialState?.(on);
  }

  /** Add raw special meter (0..1 scale) outside the combo credit path. */
  chargeSpecial(amount) {
    const s = this.special;
    if (s.ready || !(amount > 0)) return;
    s.value = Math.min(1, s.value + amount);
    if (s.value >= 1) {
      s.ready = true; s.remaining = this.specialDuration();
      this.specialInput.until = -Infinity;
      this.hooks.onSpecialReady?.();
    }
  }

  // ---------------- state capture (retry / VHS rewind) ----------------
  captureState() {
    return {
      x: this.pos.x, y: this.pos.y, z: this.pos.z,
      heading: this.heading, bodyYaw: this.bodyYaw, yawOffset: this.yawOffset,
      speed: this.speed, vy: this.vy, mode: this.mode, fakie: this.fakie, nollie: !!this.nollie, manual: this.manual, boardYaw: this.boardYaw,
      combo: { ...this.combo, names: [...this.combo.names] },
      comboKinds: [...this.comboKinds],
      revertLinkRemaining: this.revertLinkUntil === null ? null : Math.max(0, this.revertLinkUntil - this.t),
      tally: { ...this.actor.tally },
      mult: this.actor.mult,
      special: { ...this.special },
    };
  }

  restoreState(st) {
    if (!st) return;
    this.endWall();
    this.endLip();
    this.revertLinkUntil = st.revertLinkRemaining == null ? null : this.t + st.revertLinkRemaining;
    this.bailT = 0;
    this.flip = this.grab = this.grind = this.plant = this.revert = this.vert = null;
    this.manualExt = null; this.manualExtCd = 0;
    this.spineSafe = false; this.spineDone = false; this.dropDone = false; this.acidDrop = null;
    this.lastGrab = null; this.lastFlip = null;
    this.drum = null; this.drumCd = 0;
    this.airFlipped = this.airGrabbed = false; this.grabReleaseT = 0;
    this.charging = false; this.charge = 0; this.release = null;
    this.manualQueued = null; this.revertPressedAt = this.vertLandedAt = -Infinity; this.manualT = 0;
    this.walking = false; this.hop = null; this.walkLift = 0;
    this.airHeading = null; this.predictedLanding = null;
    this.coyoteT = this.jumpBufferT = this.grindBuffer = 0;
    this.noGrindT = this.noWallT = 0;
    this.balance.stop();
    this.pos.set(st.x, st.y, st.z);
    this.heading = st.heading; this.bodyYaw = st.bodyYaw; this.yawOffset = st.yawOffset ?? 0;
    this.speed = st.speed; this.vy = st.vy;
    // Grinds and drum rides can't be resumed without their anchor: drop into the air instead.
    this.mode = st.mode === 'bail' ? 'ground' : st.mode === 'grind' || st.mode === 'drum' ? 'air' : st.mode;
    if (this.mode === 'air') {
      this.launchPiece = null; this.transferAwarded = true; this.skyline = null;
      this.airTime = this.liftT = this.spinAccum = this.spinAwarded = 0;
      this.plantUsed = false;
      if (st.mode === 'grind' || st.mode === 'drum') this.vy = 0;
    }
    this.fakie = !!st.fakie;
    this.nollie = !!st.nollie;
    this.boardYaw = st.boardYaw ?? 0;
    this.manual = !!st.manual && this.mode === 'ground';
    if (this.manual) this.startBalance();
    Object.assign(this.combo, st.combo, { names: [...(st.combo?.names ?? [])] });
    this.comboKinds = new Set(this.combo.active ? st.comboKinds ?? [] : []);
    Object.assign(this.actor.tally, st.tally);
    this.actor.onTallyChanged?.();
    this.actor.mult = st.mult;
    this.hooks.onMult?.(st.mult);
    Object.assign(this.special, st.special);
    this.specialTap.t = this.specialInput.until = -Infinity;
    this.actor.special = !!this.combo.special;
    this.hooks.onSpecialState?.(this.actor.special);
  }

  /** Restart a line at a ring/checkpoint: combo ends quietly, ready to push immediately. */
  retryAt(x, z, heading) {
    this.endCombo(true);
    const spawnPoint = this.spawnPoint;
    this.spawn(x, z, heading);
    this.spawnPoint = spawnPoint;
    this.bailT = 0;
    this.speed = 0;
    this.mode = 'ground';
    this.boostT = 0; this.onBooster = false;
  }

  // ---------------- crew ----------------
  applyCrewDraft(active, dt) {
    this.draftBonusCd = Math.max(0, this.draftBonusCd - dt);
    this.drafting = !!active && this.mode !== 'bail';
    if (!this.drafting) { this.draftT = 0; return; }
    this.draftT += dt;
    if (this.draftT >= DRAFT.bonusAfter && this.draftBonusCd <= 0) {
      this.addTrick('Crew Draft', DRAFT.points);
      this.draftBonusCd = DRAFT.bonusCd;
      this.draftT = 0;
      this.hooks.onCrewSync?.('draft');
    }
  }

  onHighFive(ghost) {
    this.combo.grace = 0;
    this.addTrick(`High-Five ${ghost?.name || 'Crew'}`, 140);
    if (!this.special.ready) this.chargeSpecial(0.15);
    this.hooks.onCrewSync?.('highfive');
  }

  // ---------------- Skyline Spine Transfer ----------------
  /** Local spine frame for `piece`: { u, v, y } of the skater + the def's skyline geometry. */
  skylineLocal(piece, x = this.pos.x, z = this.pos.z, y = this.pos.y) {
    const { u, v } = this.world.toLocal(piece, x, z);
    return { u, v, y: y - (piece.y0 ?? 0), g: piece.def.skyline };
  }
  /** On take-off from the Skyline Spine: remember which side of the crest the air started on. */
  skylineLaunch(source) {
    if (source?.type !== 'skylineSpine' || !source.def?.skyline || this.t < this.skylineCd) return null;
    const { u, v, g } = this.skylineLocal(source);
    if (u < -0.5 || u > g.width + 0.5) return null;
    let side = Math.sign(v - g.crestV);
    if (Math.abs(v - g.crestV) < 0.3) {
      // popped right at the crest: the side we came from is opposite the direction of travel
      const { x: dx, z: dz } = this.dir();
      const ahead = this.skylineLocal(source, this.pos.x + dx * 0.2, this.pos.z + dz * 0.2).v;
      side = -Math.sign(ahead - v) || side;
    }
    return side ? { piece: source, side, done: false } : null;
  }
  /** Mid-air: flying through the transfer ring over the crest pays out immediately. */
  updateSkylineAir() {
    const sk = this.skyline;
    if (!sk || sk.done || this.mode !== 'air') return;
    const { u, v, y, g } = this.skylineLocal(sk.piece);
    if (Math.sign(v - g.crestV) !== -sk.side) return;
    const r = g.ring, body = y + 0.9;
    if (Math.abs(v - g.crestV) < 0.6 && Math.hypot(u - r.u, body - r.y) <= r.r + 0.25) this.awardSkyline('ring');
  }
  /** Landing: a clean landing on the far side of the crest is a Skyline Spine Transfer. */
  checkSkylineLanding() {
    const sk = this.skyline;
    this.skyline = null;
    if (!sk || sk.done) return;
    const { u, v, g } = this.skylineLocal(sk.piece);
    if (u < -1 || u > g.width + 1) return;
    if (Math.sign(v - g.crestV) === -sk.side && Math.abs(v - g.crestV) >= SKYLINE.clear) { this.skyline = sk; this.awardSkyline('land'); this.skyline = null; }
  }
  awardSkyline(how) {
    const sk = this.skyline;
    if (!sk || sk.done) return;
    sk.done = true;
    this.skylineCd = this.t + SKYLINE.cooldown;
    this.addTrick('Skyline Spine Transfer', SKYLINE.points, SKYLINE.mult);
    this.gain('lift', 2);
    this.chargeSpecial(SKYLINE.special);
    this.hooks.onSkylineSpine?.(how, sk.piece);
  }

  /** Per-frame landmark + booster effects, run after the mode update. */
  updatePieceEffects(dt) {
    this.updateSkylineAir();
    const piece = this.mode === 'grind' ? this.grind?.piece : this.world.pieceAt?.(this.pos.x, this.pos.z);
    const type = piece?.type;
    if (type === 'coolingPond' && (this.mode === 'grind' || (this.mode === 'ground' && this.isCarving > QUENCH.minCarve))) {
      this.quenchedT = QUENCH.duration;
    }
    const rolling = this.mode === 'ground' || (this.mode === 'grind' && !this.lip);
    const booster = rolling && !!piece?.def?.booster;
    if (booster) {
      this.boostT = BOOST.linger;
      const cap = PHYS.maxSpeed * this.mod('speed') * BOOST.topSpeed;
      if (this.speed < cap) this.speed = Math.min(cap, this.speed + BOOST.accel * dt);
      if (!this.onBooster && this.boostCd <= 0) { this.boostCd = BOOST.cooldown; this.hooks.onBoost?.(); }
    }
    this.onBooster = booster;
    const pad = this.mode === 'ground' && !this.walking ? piece?.def?.launchPad : null;
    if (pad && this.t >= this.magLiftCd && this.speed >= (pad.minSpeed ?? 0)) {
      const { u, v } = this.world.toLocal(piece, this.pos.x, this.pos.z);
      const def = piece.def;
      if (Math.hypot(u - def.fw * CELL / 2, v - def.fd * CELL / 2) <= pad.radius) this.magLift(piece, pad);
    }
  }

  /** Mag-Lift Launch Pad: crisp vertical launch (keeps rolling speed), LIFT energy and a callout. */
  magLift(piece, pad) {
    this.magLiftCd = this.t + (pad.cooldown ?? 0.45);
    this.endManual();
    this.balance.stop();
    this.charging = false; this.charge = 0; this.release = null;
    this.startAir(pad.vy, this.speed, piece);
    this.addTrick(launchTrickName(pad), pad.points ?? 150);
    this.gain('lift', pad.liftEnergy ?? 1);
    this.hooks.onMagLift?.(piece, pad);
  }

  clearSpecial() {
    this.special.value = this.special.remaining = 0; this.special.ready = false;
    this.specialTap.t = this.specialInput.until = -Infinity;
  }

  creditSpecial() {
    const c = this.combo;
    if (!c.active) return;
    const total = c.points * Math.max(1, c.mult), raw = Math.max(0, total - c.specialCredited);
    const delta = raw * (this.ladleActive() ? 2 : 1);
    c.specialCredited = total;
    if (this.special.ready || !delta) return;
    this.special.value = Math.min(1, this.special.value + delta / SPECIAL.points);
    if (this.special.value >= 1) {
      this.special.ready = true; this.special.remaining = this.specialDuration();
      this.specialInput.until = -Infinity;
      this.hooks.onSpecialReady?.();
    }
  }

  updateSpecial(dt, input) {
    const s = this.special;
    if (s.ready) {
      const duration = this.specialDuration();
      s.remaining = Math.max(0, (s.remaining || duration) - dt);
      s.value = Math.min(1, s.remaining / duration);
      if (!s.remaining) { s.ready = false; this.specialInput.until = -Infinity; }
    } else s.value = Math.max(0, s.value - dt * SPECIAL.drain);
    // Touch: the bolt arms a special, and the trick-button swipe picks its variant.
    const gesture = input.takeSpecialGesture?.();
    if (gesture && s.ready) {
      this.specialInput = { dir: gesture, until: this.t + SPECIAL.inputWindow };
      this.specialTap.t = -Infinity;
      this.lastInputDir = gesture;
      return;
    }
    // Cruise: a lit meter turns the next trick into a special without any input.
    if (this.assist) {
      if (s.ready && this.specialInput.until < this.t) this.specialInput = { dir: 'udl'[Math.floor(Math.random() * 3)], until: this.t + SPECIAL.inputWindow };
      return;
    }
    const dir = input.dirName(), action = { u: 'up', d: 'down', l: 'left', r: 'right' }[dir];
    if (dir !== 'n' && (dir !== this.lastInputDir || input.pressed(action))) {
      if (s.ready && this.specialTap.dir === dir && this.t - this.specialTap.t <= SPECIAL.doubleTap) {
        this.specialInput = { dir, until: this.t + SPECIAL.inputWindow };
        this.specialTap.t = -Infinity;
      } else this.specialTap = { dir, t: this.t };
    }
    this.lastInputDir = dir;
  }

  hasSpecialInput() { return this.special.ready && this.specialInput.until >= this.t; }

  takeSpecial(kind) {
    if (!this.hasSpecialInput()) return null;
    const dir = this.specialInput.dir, variant = dir === 'u' ? 0 : dir === 'd' ? 1 : 2;
    const name = SPECIALS[kind][variant];
    this.specialInput.until = -Infinity;
    this.addTrick(name, kind === 'flip' ? 1200 : kind === 'grab' ? 900 : 1000);
    this.noteKind(kind);
    if (kind === 'flip') this.airFlipped = true;
    this.setSpecialState(true);
    this.hooks.onSpecial?.(name);
    return { name, special: variant };
  }

  stanceLabel() {
    if (this.nollie) return this.fakie ? 'FAKIE' : 'NOLLIE';
    return this.fakie ? 'SWITCH' : '';
  }

  stancePrefix() {
    if (!this.nollie) return '';
    return this.fakie ? 'Fakie ' : 'Nollie ';
  }

  stanceBonus(pts) {
    return this.nollie ? Math.round(pts * 1.15) : pts;
  }

  startFlip(direction, out = false) {
    const special = this.takeSpecial('flip');
    const prefix = special ? '' : this.stancePrefix();
    const baseDur = special ? 0.75 : !out && direction === 'r' ? 0.5 : 0.4;
    const remaining = this.predictLanding()?.t;
    const paced = remaining > 0.15 && remaining < baseDur / 0.82;
    const dur = paced ? Math.max(0.22, remaining * 0.88) : baseDur;
    // Preserve the landing tolerance when the animation floor exceeds the time available.
    const landT = 0.8 * (paced ? Math.min(dur, remaining) : dur);
    this.flip = {
      ...(special ?? { name: prefix + FLIPS[direction] }),
      dir: direction, stancePrefix: prefix, doubled: false,
      kind: FLIP_KIND[direction], t: 0, dur, landT, shove: !special && (direction === 'd' || direction === 'r'),
    };
    this.lastFlip = { t: this.t, dir: direction, stancePrefix: prefix };
    if (!special) this.addTrick(this.flip.name + (out ? ' Out' : ''), this.stanceBonus(out ? 120 : 100));
    this.noteKind('flip');
    this.airFlipped = true;
    this.gain('spin', 1);
    this.hooks.onFlip?.();
  }

  // ---------------- combo / energy ----------------
  addTrick(name, pts, multInc = 1) {
    const c = this.combo;
    if (!c.active) { c.active = true; c.points = 0; c.mult = 0; c.names = []; c.balanceT = 0; c.special = false; c.specialCredited = 0; this.comboKinds.clear(); }
    const reps = c.names.filter((n) => n === name).length;
    c.names.push(name);
    c.points += Math.round(pts / (1 + reps * 0.6));
    c.mult += multInc;
    c.grace = 0;
    this.syncMult();
    this.hooks.onTrick?.(name);
  }
  /** Record a trick category in the current combo (see trickState().comboKinds). */
  noteKind(kind) { if (kind) this.comboKinds.add(kind); }

  /**
   * Unified trick state shared with Ghosts and consumed by Actor#interact (resource extraction,
   * Phase 3 finales). Plain data, safe to keep between frames.
   */
  trickState() {
    return {
      grinding: this.mode === 'grind',
      manual: this.mode === 'ground' && !!this.manual,
      flipping: !!this.flip || this.airFlipped,
      grabbing: !!this.grab || this.airGrabbed,
      airborne: this.mode === 'air',
      spinDeg: Math.round(Math.abs(this.spinAccum) * 180 / Math.PI),
      comboMult: this.combo.active ? Math.max(1, this.combo.mult) : 1,
      comboPoints: this.combo.active ? this.combo.points : 0,
      comboKinds: this.comboKinds.size,
    };
  }
  addPoints(p) { if (this.combo.active) this.combo.points += p; }
  gain(f, amt = 1) {
    if (!this.combo.active) { const c = this.combo; c.active = true; c.points = 0; c.mult = 0; c.names = []; c.grace = 0; c.balanceT = 0; c.special = false; c.specialCredited = 0; this.comboKinds.clear(); }
    amt *= this.combo.special ? 2 : 1;
    if ((f === 'spin' || f === 'lift') && this.ladleActive()) amt *= 2;
    this.actor.tally[f] += amt;
    this.hooks.onGain?.(f, amt);
    this.actor.onTallyChanged?.();
  }
  syncMult() {
    const m = Math.max(1, this.combo.mult);
    if (m !== this.actor.mult) { this.actor.mult = m; this.hooks.onMult?.(m); }
  }
  // ---------------- balance (grinds + manuals) ----------------
  // each grind/manual in the same combo starts a bit harder, like THPS
  // Cooling Pond quench: fresh meter every grind/manual while it lasts.
  startBalance() { this.balance.start(this.quenchedT > 0 ? 0 : this.combo.balanceT * BALANCE.carryOver); }

  startManual(name) {
    this.finishRevert();
    this.revertLinkUntil = null;
    this.manual = true;
    this.manualT = 0;
    this.manualQueued = null;
    this.startBalance();
    this.addTrick(name, 60);
    this.noteKind('manual');
  }

  endManual() {
    if (this.manual) this.balance.stop();
    this.manual = false;
    this.manualQueued = null;
    this.manualExt = null;
  }

  /** THPS 4 / THUG flatland manual trick extension (Casper, Primo, Handstand, Pogo, Anti-Casper, Truckstand). */
  triggerManualExt(button) {
    if (!this.manual || this.manualExtCd > 0) return false;
    const pool = MANUAL_EXT[button];
    if (!pool?.length) return false;
    let pick = pool[this.manualExtIdx++ % pool.length];
    if (this.manualExt?.name === pick[0] && pool.length > 1) {
      pick = pool[this.manualExtIdx++ % pool.length];
    }
    const [name, pts, yaw, roll] = pick;
    this.manualExt = { name, yaw, roll, t: this.t };
    this.manualExtCd = 0.35;
    if (button === 'grind') this.grindBuffer = 0;
    this.boardYaw = yaw;
    this.addTrick(name, pts);
    this.gain('pressure', 1);
    this.balance.vel += (Math.random() < 0.5 ? -1 : 1) * 0.45;
    this.balance.value = Math.max(-0.65, Math.min(0.65, this.balance.value));
    return true;
  }

  startPivot() {
    this.revert = { t: 0, offset: wrap(this.bodyYaw - this.heading) };
    this.fakie = !this.fakie;
  }

  startRevert() {
    this.startPivot();
    this.vertLandedAt = -Infinity;
    this.addTrick('Revert', 80);
    this.gain('spin', 1);
    this.revertLinkUntil = this.t + REVERT.manualWindow;
    this.hooks.onRevert?.();
  }

  finishRevert() {
    if (!this.revert) return;
    const visibleYaw = this.bodyYaw + this.yawOffset;
    this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0);
    this.yawOffset = wrap(visibleYaw - this.bodyYaw);
    this.revert = null;
  }

  bankPendingRevert() {
    if (this.revertLinkUntil !== null) this.endCombo();
  }

  endCombo(failed = false) {
    this.revertLinkUntil = null;
    const c = this.combo;
    if (failed) this.clearSpecial();
    if (!c.active) return;
    if (!failed) this.creditSpecial();
    const banked = failed ? 0 : Math.round(c.points * Math.max(1, c.mult));
    this.score += banked;
    this.bestCombo = Math.max(this.bestCombo, failed ? 0 : c.mult);
    this.hooks.onComboEnd?.(banked, failed, c.mult, [...c.names]);
    if (!failed && c.active) this.hooks.onComboBank?.();
    const wasSpecial = c.special;
    c.active = false; c.points = 0; c.mult = 0; c.names = []; c.balanceT = 0; c.special = false; c.specialCredited = 0;
    this.comboKinds.clear();
    if (wasSpecial || this.actor.special) { this.actor.special = false; this.hooks.onSpecialState?.(false); }
    this.actor.resetTally();
    this.syncMult();
  }

  // ---------------- update ----------------
  update(dt, input, camYaw = this.heading) {
    this.t += dt;
    if (this.revertLinkUntil !== null && this.t > this.revertLinkUntil) this.endCombo();
    this._camYaw = Number.isFinite(camYaw) ? camYaw : this.heading;
    this.quenchedT = Math.max(0, this.quenchedT - dt);
    this.boostT = Math.max(0, this.boostT - dt);
    this.boostCd = Math.max(0, this.boostCd - dt);
    this.drumCd = Math.max(0, this.drumCd - dt);
    this.draftMix += ((this.drafting ? 1 : 0) - this.draftMix) * (1 - Math.exp(-3 * dt));
    this.curPiece = this.grind?.piece ?? this.world.pieceAt?.(this.pos.x, this.pos.z) ?? null;
    this.updateSpecial(dt, input);
    this.steerSmooth += (input.stick().x - this.steerSmooth) * (1 - Math.exp(-12 * dt));
    this.isCarving = 0;
    this.isBraking = false;
    this.landImpact = Math.max(0, this.landImpact - dt * 4.5);
    this.coyoteT = Math.max(0, this.coyoteT - dt);
    this.jumpBufferT = Math.max(0, this.jumpBufferT - dt);
    this.noGrindT = Math.max(0, this.noGrindT - dt);
    this.noWallT = Math.max(0, this.noWallT - dt);
    this.manualExtCd = Math.max(0, this.manualExtCd - dt);
    this.grindBuffer = Math.max(0, this.grindBuffer - dt);
    if (input.pressed('grind')) this.grindBuffer = 0.28;
    this.sketchyT = Math.max(0, this.sketchyT - dt);
    this.bonelessT = this.mode === 'air' ? Math.max(0, this.bonelessT - dt) : 0;
    if (input.pressed('dismount') && this.mode === 'ground' && !this.revert) this.toggleWalk();
    if (this.hop) {
      this.hop.t += dt;
      const f = this.hop.t / this.hop.dur;
      this.walkLift = f >= 1 ? 0 : Math.sin(Math.PI * f) * this.hop.h;
      if (f >= 1) this.hop = null;
    } else this.walkLift = 0;
    const ollieHeld = input.held('ollie');
    const olliePressed = input.pressed('ollie');
    const ollieReleased = this.ollieHeld && !ollieHeld;
    this.ollieHeld = ollieHeld;
    // charged ollie: hold to crouch + charge, release to pop
    if ((this.mode === 'ground' && !this.walking) || this.mode === 'grind') {
      if (ollieHeld) {
        this.charging = true;
        this.charge = Math.min(PHYS.chargeTime, this.charge + dt);
      } else if (this.charging || olliePressed) {
        this.charging = false;
        // Boneless: Up-Up double-tap armed while crouched (ground only; grind jump-offs stay plain)
        const b = this.mode === 'ground' && !this.manual && !!input.consumeBoneless?.();
        this.release = { c: Math.max(this.assist ? 0.6 : 0, this.charge / PHYS.chargeTime), t: PHYS.lipWindow, b };
        this.charge = 0;
      }
    } else if (this.coyoteT <= 0) {
      this.charging = false;
      this.charge = 0;
    }
    if (this.release) this.release.t -= dt;
    if (this.balance.active && this.combo.active) this.combo.balanceT += dt;
    this.yawOffset *= Math.max(0, 1 - dt * 5);
    if (this.mode === 'air' && input.manualTap()) {
      this.manualQueued = input.manualDir() === 'nose' ? 'Nose Manual' : 'Manual';
    }
    if (this.mode === 'air' && input.pressed('manual')) {
      this.manualQueued = input.dirName() === 'u' ? 'Nose Manual' : 'Manual';
    }

    // Walking Beam: sample the deck's vertical velocity before the ground step can leave it.
    const beamDy = this.mode === 'ground' && !this.walking && this.curPiece?.def?.seesaw ? this.world.surfaceVelocityY?.(this.pos.x, this.pos.z) ?? 0 : 0;
    const beamPiece = this.curPiece;
    if (this.mode === 'ground') this.updateGround(dt, input);
    else if (this.mode === 'air') this.updateAir(dt, input, olliePressed, ollieReleased);
    else if (this.mode === 'grind') this.updateGrind(dt, input);
    else if (this.mode === 'drum') this.updateDrum(dt, input);
    else if (this.mode === 'bail') this.updateBail(dt);
    if (beamDy > BEAM.minDy && this.mode === 'air') this.bottomsUp(beamPiece, beamDy);
    if (this.mode === 'ground') this.tryDrumEntry();
    if (this.mode !== 'air') { this.airFlipped = this.airGrabbed = false; this.grabReleaseT = 0; }
    this.updatePieceEffects(dt);

    if (this.mode === 'ground' || this.mode === 'grind') this.creditSpecial();

    this.trackSafeGround(dt);
    if (this.world.heightAt(this.pos.x, this.pos.z) > 50 || this.pos.y < -20) this.respawn();
    if (this.mode !== 'air') this.coyoteT = this.jumpBufferT = 0;
    if (this.mode !== 'ground' || this.speed === 0) this.isCarving = 0;
    if (this.mode !== 'ground') this.isBraking = false;
    this.updateSurfaceTilt(dt);
    this.predictedLanding = this.predictLanding();
  }

  /**
   * Smooth world-space tilt quaternion matching ramp transitions on the ground and holding the skater
   * sideways (board perpendicular / 90° to the ground, parallel to the vert wall) during vert air.
   */
  updateSurfaceTilt(dt) {
    if (this.mode === 'drum') { this.surfaceTilt.identity(); return; }
    let rate = 18;
    if (this.mode === 'air' && this.vert) {
      const h = this.vert.heading;
      _tiltAxis.set(Math.cos(h), 0, -Math.sin(h));
      _tiltTarget.setFromAxisAngle(_tiltAxis, -Math.PI / 2);
      rate = 14;
    } else if (this.mode === 'ground' && !this.walking) {
      const sl = this.slopeInfo();
      const raw = Math.atan(sl.slope);
      const pitch = Math.abs(raw) < 0.03 ? 0 : Math.max(-1.4, Math.min(1.4, raw));
      if (pitch !== 0) {
        _tiltAxis.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
        _tiltTarget.setFromAxisAngle(_tiltAxis, -pitch);
      } else {
        _tiltTarget.copy(_tiltIdentity);
      }
      rate = 18;
    } else {
      _tiltTarget.copy(_tiltIdentity);
      rate = this.mode === 'air' ? 9 : 20;
    }
    this.surfaceTilt.slerp(_tiltTarget, Math.min(1, dt * rate));
  }

  slopeInfo() {
    const { x: dx, z: dz } = this.dir();
    const w = this.world, p = this.pos;
    const h0 = w.heightAt(p.x, p.z, p.y);
    const hb = w.heightAt(p.x - dx * 0.25, p.z - dz * 0.25, p.y);
    const hf = w.heightAt(p.x + dx * 0.25, p.z + dz * 0.25, p.y);
    const sb = Math.abs(h0 - hb) < 1.0 ? (h0 - hb) / 0.25 : 0;
    const sf = Math.abs(hf - h0) < 1.0 ? (hf - h0) / 0.25 : sb;
    const slope = (sb + sf) / 2;
    const n = Math.sqrt(1 + slope * slope);
    return { h0, slope, slopeBack: sb, sin: slope / n, cos: 1 / n };
  }

  // ---------------- THUG off-board Walk / Caveman ----------------
  /** Hop off the board into Walk mode, or hop back on. Only from flat ground. */
  toggleWalk() {
    if (this.walking) {
      this.walking = false;
      this.hop = { t: 0, dur: WALK.mountTime, h: 0.4 };
      this.speed = Math.max(this.speed, WALK.mountSpeed);
      this.fakie = false;
    } else {
      if (this.mode !== 'ground') return;
      this.endManual();
      this.balance.stop();
      this.charging = false; this.charge = 0; this.release = null;
      this.grindBuffer = 0;
      if (this.combo.active) this.endCombo(false);
      this.walking = true;
      this.fakie = false;
      this.speed = Math.min(this.speed, WALK.maxSpeed);
      this.hop = { t: 0, dur: WALK.hopTime, h: 0.3 };
    }
    this.hooks.onDismount?.(this.walking);
  }

  /** Swept wall probe along (x0,z0)->(x1,z1) so fast movement never tunnels through thin guardrails or walls. */
  sweptWallHit(x0, z0, x1, z1, h0, maxRise, refY = h0) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / 0.22));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const sx = x0 + (x1 - x0) * f, sz = z0 + (z1 - z0) * f;
      const sh = this.world.heightAt(sx, sz, refY);
      if (sh - h0 > maxRise) return { x: sx, z: sz, h: sh };
    }
    return null;
  }

  updateWalk(dt, input) {
    const s = input.stick();
    this.pushing = false;
    const mag = Math.min(1, Math.hypot(s.x, s.y));
    const camYaw = this._camYaw ?? this.heading;
    let moveX = 0, moveZ = 0;
    if (mag > 0.14) {
      // 3D platformer camera-relative movement: stick pushes directly relative to camera view
      const sinC = Math.sin(camYaw), cosC = Math.cos(camYaw);
      const rawX = sinC * s.y - cosC * s.x;
      const rawZ = cosC * s.y + sinC * s.x;
      const len = Math.hypot(rawX, rawZ) || 1;
      moveX = rawX / len; moveZ = rawZ / len;
      const targetH = Math.atan2(moveX, moveZ);
      this.heading += wrap(targetH - this.heading) * Math.min(1, dt * 18);
    }
    const want = mag > 0.14 ? mag * WALK.maxSpeed : 0;
    this.speed = want > this.speed ? Math.min(want, this.speed + WALK.accel * dt) : want; // instant stop on release
    if (input.pressed('ollie') && !this.hop) this.hop = { t: 0, dur: WALK.hopTime, h: WALK.hopHeight };
    const h0 = this.world.heightAt(this.pos.x, this.pos.z, this.pos.y);
    let nx = this.pos.x + moveX * this.speed * dt, nz = this.pos.z + moveZ * this.speed * dt;
    const reach = WALK.stepUp * (this.hop ? 1.3 : 1);
    const hit = this.sweptWallHit(this.pos.x, this.pos.z, nx, nz, h0, reach);
    if (hit) {
      // slide along whichever axis is open (platformer wall slide)
      const hitX = this.sweptWallHit(this.pos.x, this.pos.z, nx, this.pos.z, h0, reach);
      const hitZ = this.sweptWallHit(this.pos.x, this.pos.z, this.pos.x, nz, h0, reach);
      if (!hitX) nz = this.pos.z;
      else if (!hitZ) nx = this.pos.x;
      else { nx = this.pos.x; nz = this.pos.z; this.speed = 0; }
    } else {
      const hn = this.world.heightAt(nx, nz, this.pos.y);
      if (hn - h0 > PHYS.stepUp && !this.hop) {
        this.hop = { t: 0, dur: WALK.hopTime * 0.8, h: Math.min(0.45, hn - h0 + 0.1) }; // auto step-up hop over curbs / stairs
      }
    }
    {
      const c = this.clearBody(nx, nz, this.pos.y, WALK.stepUp * 1.02);
      nx = c.x; nz = c.z;
    }
    const ny = this.world.heightAt(nx, nz, this.pos.y);
    this.pos.x = nx; this.pos.z = nz;
    this.pos.y += (ny - this.pos.y) * Math.min(1, dt * 22);
    if (Math.abs(ny - this.pos.y) < 0.002) this.pos.y = ny;
    this.isCarving = 0;
    this.bodyYaw += wrap(this.heading - this.bodyYaw) * Math.min(1, dt * 22);
    this.yawOffset = 0;
    this.boardYaw *= Math.max(0, 1 - dt * 10);
    if (this.combo.active) this.endCombo(false);
  }

  updateGround(dt, input) {
    if (this.walking) { this.updateWalk(dt, input); return; }
    if (input.pressed('nollie')) {
      this.nollie = !this.nollie;
      this.hooks.onStance?.(this.stanceLabel());
    }
    if (!this.revert && input.pressed('revert')) {
      this.endManual();
      if (this.t - this.vertLandedAt <= REVERT.window) this.startRevert();
      else this.startPivot();
    }
    if (this.revert) {
      this.revert.t += dt;
      if (this.revert.t >= REVERT.duration) this.finishRevert();
    }
    const s = input.stick();
    const source = this.world.pieceAt?.(this.pos.x, this.pos.z) ?? null;
    const sl = this.slopeInfo();
    const steer = -this.steerSmooth;
    const steerMul = this.charging ? PHYS.chargeSteer : 1;
    this.heading += steer * steerMul * PHYS.turnRate * dt * (0.55 + 0.45 * Math.min(1, this.speed / 10));
    this.pushing = false;
    if (s.y > 0.3 && !this.manual) {
      const pushCap = this.pushCap();
      if (this.speed < pushCap) { this.speed = Math.min(pushCap, this.speed + PHYS.pushAccel * (1 + (DRAFT.topSpeed - 1) * this.draftMix) * dt * s.y); this.pushing = true; }
    } else if (s.y < -0.3 && !this.manual) {
      this.isBraking = this.speed > 0;
      this.speed = Math.max(0, this.speed - PHYS.brake * dt * -s.y);
    }
    this.speed -= PHYS.friction * dt * (this.manual ? 0.4 : 1);
    // Preserve a rolling approach on assisted vert walls. Braking still cancels the climb.
    const vertLip = source?.def?.vertLip;
    const carry = vertLip && sl.sin > 0 && this.speed > PUMP.crestSpeed && s.y >= -.3;
    const gravity = PHYS.gravity * sl.sin * dt;
    this.speed -= carry ? Math.min(gravity, Math.max(0, this.speed - 6)) : gravity;
    if (s.y > 0.3 && !this.manual && this.onRamp(source, this.pos.x, this.pos.z) && sl.sin < -PUMP.minSlope) {
      this.speed += PUMP.accel * -sl.sin * s.y * dt;
    }
    this.speed = Math.min(this.speed, this.speedCap());
    if (this.speed < 0) {
      if (Math.abs(sl.slope) > 0.05) { this.heading += Math.PI; this.speed = -this.speed; this.fakie = !this.fakie; }
      else this.speed = 0;
    }
    this.isCarving = Math.abs(steer) * steerMul * Math.min(1, this.speed / 10);

    // manual: tap to start, ollie out to end. Up/down on the stick keeps it balanced.
    // Up-Down / Down-Up taps (THPS classic) also start one: Up-Down = manual, Down-Up = nose manual.
    const tap = input.manualDir();
    if (!this.manual && (input.pressed('manual') || tap) && this.speed > PHYS.manualMinSpeed) {
      this.startManual(tap ? (tap === 'nose' ? 'Nose Manual' : 'Manual') : input.dirName() === 'u' ? 'Nose Manual' : 'Manual');
      if (tap) input.consumeManualTap();
    }
    if (this.manual) {
      if (this.speed <= PHYS.manualMinSpeed) this.endManual();
      else {
        this.manualT += dt;
        const pressure = source?.type === 'starterSpot' ? 2 : 1; // Dock Manual
        while (this.manualT >= 0.4) { this.manualT -= 0.4; this.gain('pressure', pressure); this.addPoints(25); }
        if (this.manualExtCd <= 0) {
          for (const b of ['flip', 'grab', 'grind']) {
            if (input.pressed(b)) { this.triggerManualExt(b); break; }
          }
        }
        if (this.balance.update(dt, input.stick().y, this.balanceMod(), this.assist)) { this.doBail(); return; }
      }
    }

    // hop onto a nearby rail
    if (this.grindBuffer > 0 && this.tryGrind(input, true)) return;

    // ollie — on a rising ramp face, hold the release briefly so a lip launch can use it
    if (this.release) {
      const onRamp = sl.slopeBack > 0.25 && this.speed > 3;
      if (!onRamp || this.release.t <= 0) {
        // an ollie up a Dispatch backstop face pops as a vert air (never out over the water behind it)
        if (onRamp && this.backstopFace()) { this.launch(sl, input); return; }
        const { c, b } = this.release;
        this.release = null;
        this.popOllie(c, sl, b);
        return;
      }
    }

    // move
    const { x: dx, z: dz } = this.dir();
    const step = this.speed * sl.cos * dt;
    const nx = this.pos.x + dx * step, nz = this.pos.z + dz * step;
    const hn = this.world.heightAt(nx, nz, this.pos.y);
    const next = this.world.pieceAt?.(nx, nz) ?? null;
    const stepSlope = step > 1e-5 ? (hn - sl.h0) / step : sl.slope;
    const crest = this.onRamp(source, this.pos.x, this.pos.z) && sl.slopeBack > PUMP.crestSlope &&
      Math.min(sl.slope, stepSlope) < sl.slopeBack * 0.65 && this.speed > PUMP.crestSpeed;
    const rampRise = this.onRamp(next, nx, nz) && sl.slope > 0.05 &&
      hn - sl.h0 <= Math.max(PHYS.stepUp, step * Math.max(sl.slope, sl.slopeBack) * 1.6 + 0.1);
    const sweptHit = !rampRise ? this.sweptWallHit(this.pos.x, this.pos.z, nx, nz, sl.h0, PHYS.stepUp) : null;
    if (crest || (sl.slopeBack > 1.6 && (hn < sl.h0 - 0.06 || (hn - sl.h0 > PHYS.stepUp && !rampRise)))) {
      // top of a vert ramp (even if it's backed by a wall)
      // An oblique approach or a long frame can put the back sample partly on the deck.
      if (crest && vertLip && Math.abs(sl.h0 - (source.y0 ?? 0) - vertLip) < .4) {
        sl.slopeBack = Math.max(sl.slopeBack, 2.5);
      }
      this.launch(sl, input);
    } else if ((hn - sl.h0 > PHYS.stepUp && !rampRise) || sweptHit) {
      this.bounce(sweptHit ? sweptHit.x : nx, sweptHit ? sweptHit.z : nz, sl.h0, true);
    } else if (hn < sl.h0 - 0.06 && sl.slopeBack > 0.12 && (sl.slopeBack > 0.35 || !this.onRoad(source))) {
      // plain terrain grades between tiers only pop you when they're genuinely steep
      this.launch(sl, input);
    } else if (hn < sl.h0 - 0.45) {
      this.pos.x = nx; this.pos.z = nz;
      this.startAir(0, this.speed, source);
      this.coyoteT = COYOTE_TIME;
    } else {
      let gx = nx, gz = nz;
      if (!this.onRamp(next, nx, nz) && !this.onRamp(source, this.pos.x, this.pos.z)) {
        const c = this.clearBody(nx, nz, hn, 0.5);
        gx = c.x; gz = c.z;
      }
      this.pos.set(gx, gx === nx && gz === nz ? hn : this.world.heightAt(gx, gz, this.pos.y), gz);
    }

    // combo grace on flat ground
    if (this.combo.active && !this.manual) {
      this.combo.grace += dt;
      if (this.combo.grace > this.comboGrace()) this.endCombo(false);
    } else if (this.combo.active) this.combo.grace = 0;

    const target = this.heading + (this.fakie ? Math.PI : 0);
    if (this.revert) {
      const f = Math.min(1, this.revert.t / REVERT.duration);
      this.bodyYaw = this.heading + this.revert.offset + Math.PI * f * f * (3 - 2 * f);
    } else this.bodyYaw += wrap(target - this.bodyYaw) * Math.min(1, dt * 12);
    this.boardYaw *= Math.max(0, 1 - dt * 10);
  }

  /** True while riding up the face of a Dispatch-hub backstop quarter (terrain.js HUB_QUARTERS). */
  backstopFace() {
    const q = this.world.terrain?.backstopAt?.(this.pos.x, this.pos.z);
    if (!q) return false;
    const { x, z } = this.dir(), s = q.rise[0] === '-' ? -1 : 1;
    return (q.rise[1] === 'x' ? x : z) * s > 0.05;
  }

  launch(sl, input = null) {
    this.bankPendingRevert();
    const sb = sl.slopeBack;
    const n = Math.sqrt(1 + sb * sb);
    const sin = sb / n, cos = 1 / n;
    // released right at the lip: charged pop on top of the ramp's launch
    let extra = 0;
    const hadRelease = !!(this.release && this.release.t > 0);
    if (hadRelease) {
      const { b } = this.release;
      const c = b ? Math.max(BONELESS.minCharge, this.release.c) : this.release.c;
      extra = PHYS.ollieVel * PHYS.lipBonus * (0.3 + 0.7 * c);
      if (b) {
        extra = extra * BONELESS.lipMult + PHYS.ollieVel * BONELESS.lipExtra;
        this.awardBoneless();
      } else this.addTrick(this.stancePrefix() + (c > 0.9 ? 'Perfect Ollie' : 'Ollie'), this.stanceBonus(20 + Math.round(c * 60)), 0);
      this.hooks.onOllie?.(b ? 1 : c);
    }
    this.release = null;
    const isBackstop = this.backstopFace();
    const holdingForward = !!(input?.held?.('up'));
    const { x: dx, z: dz } = this.dir();
    const { nx, nz, wallSlope } = this.vertWallNormal(dx, dz);
    const cosA = dx * nx + dz * nz;
    const tx = dx - cosA * nx, tz = dz - cosA * nz;
    const sinA = Math.hypot(tx, tz);
    const isVertSlope = sb > 1.6 || (wallSlope > 1.6 && cosA > 0.35);
    // Quarter-Pipe Air-Out: W + Ollie at the lip of a non-backstop steep ramp launches up and forward over the coping.
    if (isVertSlope && !isBackstop && holdingForward && (hadRelease || input?.pressed?.('ollie'))) {
      const hs = Math.max(this.speed * AIR_OUT.speedFrac, AIR_OUT.minSpeed);
      const vy = (this.speed * sin * AIR_OUT.vyFrac + extra) * this.mod('pop');
      this.pos.x += dx * AIR_OUT.nudge; this.pos.z += dz * AIR_OUT.nudge;
      this.startAir(vy, hs);
      this.addTrick('Air Out', AIR_OUT.points);
      this.gain('lift', 1);
      this.hooks.onLaunch?.(false);
    } else if (isVertSlope || isBackstop) {
      // Vert launch: decompose approach velocity into wall-normal (upward vy) and coping-tangent (lateral arc).
      const oldHeading = this.heading;
      let vx = 0, vz = 0;
      if (sinA >= 0.08) {
        const vLat = Math.min(this.speed * sinA, this.speed * 0.78);
        vx = (tx / sinA) * vLat;
        vz = (tz / sinA) * vLat;
      }
      const wallHeading = Math.atan2(nx, nz);
      // Mirror approach across the wall normal so landing continues along the reflected diagonal.
      const rx = dx - 2 * cosA * nx, rz = dz - 2 * cosA * nz;
      const exitHeading = Math.hypot(rx, rz) > 1e-4 ? Math.atan2(rx, rz) : oldHeading + Math.PI;
      const turn = wrap(exitHeading - oldHeading);
      // Forgiving arcade vert lift: use true wall steepness + modest angle compensation for longer angled climbs
      // (0% change at 0° head-on; keeps 30°–55° angled launches fun and punchy).
      const effSlope = Math.max(sb, wallSlope);
      const vertSin = effSlope / Math.sqrt(1 + effSlope * effSlope);
      const angleLift = 1 + 0.14 * Math.min(1, sinA);
      this.vert = { speed: this.speed, heading: wallHeading, approachHeading: oldHeading, vx, vz };
      this.pos.x -= nx * 0.32; this.pos.z -= nz * 0.32;
      this.startAir((this.speed * vertSin * 1.12 * angleLift + extra) * this.mod('pop'), 0);
      this.heading = exitHeading;
      this.bodyYaw += turn;
      this.yawOffset -= turn;
      this.hooks.onLaunch?.(true);
    } else {
      this.startAir((this.speed * sin * PHYS.launchBoost + extra) * this.mod('pop'), this.speed * cos);
      this.hooks.onLaunch?.(false);
    }
  }

  /** Unit horizontal vector pointing straight up the ramp face + its true steepest slope magnitude. */
  vertWallNormal(dx, dz) {
    const w = this.world, yRef = this.pos.y;
    const sx = this.pos.x - dx * 0.45, sz = this.pos.z - dz * 0.45, e = 0.2;
    const hxp = w.heightAt(sx + e, sz, yRef), hxm = w.heightAt(sx - e, sz, yRef);
    const hzp = w.heightAt(sx, sz + e, yRef), hzm = w.heightAt(sx, sz - e, yRef);
    const gx = Math.abs(hxp - hxm) < 2.2 ? (hxp - hxm) / (2 * e) : 0;
    const gz = Math.abs(hzp - hzm) < 2.2 ? (hzp - hzm) / (2 * e) : 0;
    const mag = Math.hypot(gx, gz);
    const q = this.world.terrain?.backstopAt?.(this.pos.x, this.pos.z);
    if (q) {
      const s = q.rise[0] === '-' ? -1 : 1;
      const nx = q.rise[1] === 'x' ? s : 0, nz = q.rise[1] === 'z' ? s : 0;
      if (nx * dx + nz * dz > 0.05) return { nx, nz, wallSlope: Math.max(mag, 2.5) };
    }
    if (mag > 0.3 && (gx * dx + gz * dz) > 0.05 * mag) return { nx: gx / mag, nz: gz / mag, wallSlope: mag };
    return { nx: dx, nz: dz, wallSlope: 0 };
  }

  popOllie(charge, slope = null, boneless = false) {
    const fromAir = this.mode === 'air';
    if (boneless) charge = Math.max(BONELESS.minCharge, charge);
    const pop = PHYS.ollieVel * (PHYS.ollieMin + (PHYS.ollieMax - PHYS.ollieMin) * charge) * (boneless ? BONELESS.popMult : 1);
    const slopePop = slope ? Math.max(0, slope.sin) * this.speed * 0.7 : 0;
    this.charging = false;
    this.charge = 0;
    this.startAir((pop + slopePop) * this.mod('pop'), this.speed * (slope?.cos ?? 1),
      fromAir ? this.launchPiece : undefined);
    if (boneless) this.awardBoneless();
    else this.addTrick(this.stancePrefix() + 'Ollie', this.stanceBonus(10 + Math.round(charge * 20)), 0);
    this.hooks.onOllie?.(boneless ? 1 : charge);
  }

  /** Boneless trick credit + the brief tucked-grab pose (call after startAir). */
  awardBoneless() {
    this.addTrick('Boneless', BONELESS.points);
    this.bonelessT = BONELESS.poseTime;
  }

  startAir(vy, hSpeed, source = this.grind?.piece ?? this.world.pieceAt?.(this.pos.x, this.pos.z) ?? null) {
    this.bankPendingRevert();
    this.finishRevert();
    this.launchPiece = source;
    this.launchSlope = this.mode === 'ground' ? this.slopeInfo().slopeBack : 0;
    this.transferAwarded = false;
    this.skyline = this.skylineLaunch(source);
    this.mode = 'air';
    this.coyoteT = this.jumpBufferT = 0;
    this.predictedLanding = null;
    this.vy = vy;
    this.speed = hSpeed;
    this.airTime = 0;
    this.liftT = 0;
    this.spinAccum = 0;
    this.spinAwarded = 0;
    this.plantUsed = false;
    this.plant = this.revert = null;
    this.airHeading = null;
    this.revertPressedAt = this.vertLandedAt = -Infinity;
    this.endManual();
    this.balance.stop();
    this.release = null;
    this.pos.y += 0.02;
  }

  bounce(nx, nz, h0, ground) {
    if (this.airHeading !== null) { this.heading = this.airHeading; this.airHeading = null; }
    const p = this.pos, w = this.world;
    const { x: dx, z: dz } = this.dir();
    const okX = w.heightAt(nx, p.z, h0) - h0 <= (ground ? PHYS.stepUp : 0.3);
    const okZ = w.heightAt(p.x, nz, h0) - h0 <= (ground ? PHYS.stepUp : 0.3);
    if (okX && !okZ) { this.heading = Math.atan2(dx, -dz); }
    else if (okZ && !okX) { this.heading = Math.atan2(-dx, dz); }
    else { this.heading += Math.PI; }
    this.speed *= 0.5;
    if (ground) this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0);
    this.hooks.onBump?.();
  }

  /**
   * Body collision: sample a ring of radius `r` around (x,z); any point whose terrain is more than
   * `rise` above `y` is solid, and the skater is pushed back out along the wall normal.
   */
  clearBody(x, z, y, rise, r = WALK.bodyRadius) {
    const w = this.world;
    if (w.heightAt(x, z, y) - y > rise) return { x, z };   // already inside: let the normal logic deal with it
    for (let it = 0; it < 3; it++) {
      let bx = 0, bz = 0, n = 0;
      const hits = [];
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8, dx = Math.sin(a), dz = Math.cos(a);
        if (w.heightAt(x + dx * r, z + dz * r, y) - y <= rise) continue;
        let lo = 0, hi = r;
        for (let k = 0; k < 4; k++) {
          const mid = (lo + hi) / 2;
          if (w.heightAt(x + dx * mid, z + dz * mid, y) - y > rise) hi = mid; else lo = mid;
        }
        hits.push({ dx, dz, pen: r - lo });
        bx -= dx; bz -= dz; n++;
      }
      if (!n) break;
      const len = Math.hypot(bx, bz);
      if (len < 0.05) break;   // walled in on opposite sides: don't fight it
      bx /= len; bz /= len;
      let push = 0;
      for (const h of hits) push = Math.max(push, h.pen * -(h.dx * bx + h.dz * bz));
      push = Math.min(push, r);
      if (push < 0.002) break;
      x += bx * push; z += bz * push;
    }
    return { x, z };
  }

  // The summed blocked ring directions point into the face; normal points back into open air.
  wallAt(radius = WALL.radius, x = this.pos.x, z = this.pos.z, y = this.pos.y) {
    let bx = 0, bz = 0, count = 0;
    for (let i = 0; i < WALL.probes; i++) {
      const a = i * TAU / WALL.probes, dx = Math.sin(a), dz = Math.cos(a);
      if (this.world.heightAt(x + dx * radius, z + dz * radius, y) >= y + WALL.height) {
        bx += dx; bz += dz; count++;
      }
    }
    const len = Math.hypot(bx, bz);
    return count && len > 0.1 ? { nx: -bx / len, nz: -bz / len } : null;
  }

  setAirHeading(angle) {
    const visibleYaw = this.bodyYaw + this.yawOffset;
    this.airHeading = angle;
    this.bodyYaw = angle + (this.fakie ? Math.PI : 0);
    this.yawOffset = wrap(visibleYaw - this.bodyYaw);
  }

  tryWallride(transfer = false) {
    if (this.noWallT > 0 || this.speed < WALL.minSpeed || this.vert) return false;
    if (transfer && (!this.grind || this.lip)) return false;
    const face = this.wallAt();
    if (!face) return false;
    const angle = transfer ? this.grindVelocity(this.world.graph.nodes, this.world.graph.edges).heading : this.airHeading ?? this.heading;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const into = -(dx * face.nx + dz * face.nz);
    const approach = Math.asin(Math.max(-1, Math.min(1, into)));
    if (approach < (transfer ? -WALL.minAngle : WALL.minAngle) || approach > WALL.maxAngle) return false;
    const tx = dx + into * face.nx, tz = dz + into * face.nz, len = Math.hypot(tx, tz);
    if (transfer) {
      const velocity = this.grindVelocity(this.world.graph.nodes, this.world.graph.edges);
      this.startAir(Math.max(1.5, velocity.vy), velocity.speed, this.grind.piece);
      this.grind = null;
      this.noGrindT = 0.3;
      this.charging = false; this.charge = 0;
      this.hooks.onGrindEnd?.();
    }
    this.wall = { ...face, tx: tx / len, tz: tz / len, t: 0, liftT: 0 };
    this.coyoteT = this.jumpBufferT = 0;
    this.speed = Math.max(WALL.minSpeed, this.speed * len);
    this.vy = Math.max(0, this.vy) + WALL.kick * this.mod('pop');
    this.plantUsed = false;
    this.flip = this.grab = null;
    this.airHeading = null;
    this.balance.stop();
    this.addTrick(transfer ? 'Wallride Transfer' : 'Wallride', transfer ? 220 : 150);
    this.noteKind('wall');
    if (transfer) { this.gain('lift', 1); this.hooks.onTransfer?.(); }
    this.combo.grace = 0;
    this.hooks.onWallride?.(true);
    return true;
  }

  endWall() {
    if (!this.wall) return;
    this.wall = null;
    this.noWallT = WALL.cooldown;
    this.hooks.onWallride?.(false);
  }

  updateWallride(dt, input) {
    const wall = this.wall;
    const away = -input.stick().x * (wall.nx * wall.tz - wall.nz * wall.tx);
    if (input.pressed('ollie') || away > 0.35) {
      const wallie = input.pressed('ollie');
      const dx = wall.tx * 0.7 + wall.nx, dz = wall.tz * 0.7 + wall.nz;
      this.setAirHeading(Math.atan2(dx, dz));
      this.pos.x += wall.nx * 0.08; this.pos.z += wall.nz * 0.08;
      this.endWall();
      if (wallie) {
        this.vy = PHYS.ollieVel * WALL.walliePop * this.mod('pop');
        this.addTrick('Wallie', 180);
        this.noteKind('wall');
        this.gain('lift', 1);
        this.hooks.onOllie?.(1);
      }
      return;
    }
    if ((input.held('grind') || this.grindBuffer > 0) && this.tryGrind(input, false)) return;
    wall.t += dt;
    if (wall.t >= WALL.duration * this.mod('wallride') || this.speed < WALL.rideMinSpeed) { this.endWall(); return; }
    this.airTime += dt;
    this.speed = Math.max(0, this.speed - WALL.drag * dt);
    this.vy -= PHYS.gravity * WALL.gravity * dt;
    const nx = this.pos.x + wall.tx * this.speed * dt, nz = this.pos.z + wall.tz * this.speed * dt;
    const ny = this.pos.y + this.vy * dt;
    const face = this.wallAt(WALL.radius, nx, nz, ny);
    if (!face || face.nx * wall.nx + face.nz * wall.nz < 0.4) { this.endWall(); return; }
    const h = this.world.heightAt(nx, nz, Math.max(ny, this.pos.y));
    if (h > ny + 0.55) { this.endWall(); this.bounce(nx, nz, this.pos.y, false); return; }
    wall.nx += (face.nx - wall.nx) * Math.min(1, dt * 10);
    wall.nz += (face.nz - wall.nz) * Math.min(1, dt * 10);
    const nl = Math.hypot(wall.nx, wall.nz); wall.nx /= nl; wall.nz /= nl;
    const sign = wall.tx * wall.nz - wall.tz * wall.nx >= 0 ? 1 : -1;
    wall.tx = wall.nz * sign; wall.tz = -wall.nx * sign;
    this.pos.set(nx, ny, nz);
    // Keep the deck near the face without ever placing feet inside a solid column.
    let lo = 0, hi = WALL.radius;
    if (this.world.heightAt(nx - wall.nx * hi, nz - wall.nz * hi, ny) >= ny + WALL.height) {
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        if (this.world.heightAt(nx - wall.nx * mid, nz - wall.nz * mid, ny) >= ny + WALL.height) hi = mid;
        else lo = mid;
      }
      const correction = Math.max(-dt * 3, Math.min(dt * 3, WALL.gap - hi));
      this.pos.x += wall.nx * correction; this.pos.z += wall.nz * correction;
    }
    const target = Math.atan2(wall.tx, wall.tz);
    this.heading += wrap(target - this.heading) * Math.min(1, dt * WALL.turnRate);
    this.bodyYaw += wrap(target - this.bodyYaw) * Math.min(1, dt * WALL.turnRate);
    wall.liftT += dt;
    while (wall.liftT >= WALL.liftEvery) { wall.liftT -= WALL.liftEvery; this.gain('lift', 1); this.addPoints(40); }
    this.combo.grace = 0;
    const floor = this.world.heightAt(this.pos.x, this.pos.z, this.pos.y - this.vy * dt);
    if (this.pos.y <= floor && this.vy <= 0) { this.pos.y = floor; this.land(input); }
  }

  tryWallplant() {
    if (this.plantUsed || this.speed < 1) return false;
    const face = this.wallAt(WALL.plantRadius);
    if (!face) return false;
    const angle = this.airHeading ?? this.heading;
    const dx = Math.sin(angle), dz = Math.cos(angle), dot = dx * face.nx + dz * face.nz;
    if (-dot < Math.sin(WALL.plantAngle)) return false;
    this.plantUsed = true;
    this.plant = { ...face, t: 0, heading: Math.atan2(dx - 2 * dot * face.nx, dz - 2 * dot * face.nz) };
    this.coyoteT = this.jumpBufferT = 0;
    this.flip = this.grab = null;
    this.vy = 0;
    this.setAirHeading(this.plant.heading);
    this.addTrick('Wallplant', 200);
    this.noteKind('wall');
    this.gain('spin', 1);
    this.combo.grace = 0;
    this.hooks.onWallplant?.();
    return true;
  }

  updatePlant(dt) {
    const plant = this.plant;
    this.airTime += dt;
    plant.t += dt;
    this.heading += wrap(plant.heading - this.heading) * Math.min(1, dt * WALL.turnRate);
    this.combo.grace = 0;
    if (plant.t < WALL.plantFreeze) return;
    this.pos.x += plant.nx * 0.1; this.pos.z += plant.nz * 0.1;
    this.vy = PHYS.ollieVel * WALL.plantPop * this.mod('pop');
    this.speed = Math.max(WALL.minSpeed, this.speed * 0.8);
    this.noWallT = WALL.cooldown;
    this.plant = null;
  }

  flightY(t, vy = this.vy) {
    return this.pos.y + vy * t - 0.5 * PHYS.gravity * t * t;
  }

  predictLanding() {
    if (this.mode !== 'air' || this.wall || this.plant) return null;
    const p = this.pos;
    const angle = this.airHeading ?? this.heading;
    const vx = this.vert ? this.vert.vx : Math.sin(angle) * this.speed;
    const vz = this.vert ? this.vert.vz : Math.cos(angle) * this.speed;
    const { step, horizon, refinements, sideHeight } = LANDING;
    for (let i = 1; i <= horizon / step; i++) {
      let hi = i * step;
      if (this.flightY(hi) > this.world.heightAt(p.x + vx * hi, p.z + vz * hi, this.flightY(hi - step))) continue;
      let lo = hi - step;
      for (let j = 0; j < refinements; j++) {
        const t = (lo + hi) / 2;
        const h = this.world.heightAt(p.x + vx * t, p.z + vz * t, this.flightY(lo));
        if (this.flightY(t) > h) lo = t;
        else hi = t;
      }
      const x = p.x + vx * hi, z = p.z + vz * hi;
      const y = this.world.heightAt(x, z, this.flightY(lo));
      // A tall step deflects the skater and invalidates the current trajectory.
      return y - this.flightY(lo) <= sideHeight ? { x, y, z, t: hi } : null;
    }
    return null;
  }

  railAssist(dt, dx, dz, vy) {
    if (this.vert || this.noGrindT > 0 || this.speed <= RAIL_ASSIST.minSpeed) return 0;
    if (this.assist && vy > 0) return 0;
    const dir = { x: dx, z: dz };
    for (const t of RAIL_ASSIST.probes) {
      const x = this.pos.x + dx * this.speed * t, z = this.pos.z + dz * this.speed * t;
      const rail = this.world.nearestGrind(x, this.flightY(t, vy), z, 2.2, 1.5, 2.4, dir);
      if (!rail) continue;
      if (this.assist) {
        const e = this.world.graph?.edges[rail.edge], exit = this.railExit;
        if (e?.kind === 'coping' || (exit?.block && exit.key === (e?.piece ?? rail.edge) && this.t - exit.t < CRUISE_GRIND.relatch)) continue;
      }
      const rx = rail.x - this.pos.x, rz = rail.z - this.pos.z;
      const forward = rx * dx + rz * dz;
      if (forward <= 0 || forward < RAIL_ASSIST.minAlignment * Math.hypot(rx, rz)) continue;
      const lateral = rx * dz - rz * dx;
      const limit = Math.min(Math.abs(lateral), RAIL_ASSIST.maxLateralSpeed * dt);
      return Math.max(-limit, Math.min(limit, lateral * RAIL_ASSIST.gain * dt));
    }
    return 0;
  }

  updateAir(dt, input, olliePressed, ollieReleased) {
    if (this.wall) { this.updateWallride(dt, input); return; }
    if (this.plant) { this.updatePlant(dt); return; }
    if (this.coyoteT > 0 && !this.vert && (olliePressed || ollieReleased)) {
      this.popOllie(Math.max(this.assist ? 0.6 : 0, this.charge / PHYS.chargeTime), null, ollieReleased && !!input.consumeBoneless?.());
      return;
    }
    if (olliePressed && this.tryWallplant()) return;
    if (olliePressed || (ollieReleased && this.jumpBufferT > 0)) this.jumpBufferT = JUMP_BUFFER_TIME;
    if (this.airHeading !== null) this.heading += wrap(this.airHeading - this.heading) * Math.min(1, dt * WALL.turnRate);
    const s = input.stick();
    this.airTime += dt;
    // dedicated air-spin (LB/RB or Q/E): crisp 1.35x spin without changing flight vector
    const airSpin = Number(input.held('spinR')) - Number(input.held('spinL'));
    const spinRate = airSpin !== 0 ? PHYS.airSpinRate * 1.35 : PHYS.airSpinRate;
    const spin = airSpin !== 0
      ? -airSpin * spinRate * dt
      : -THREE.MathUtils.clamp(s.x, -1, 1) * spinRate * dt;
    this.bodyYaw += spin;
    this.spinAccum += spin;
    const halvesNow = Math.floor((Math.abs(this.spinAccum) + 0.35) / Math.PI);
    while (this.spinAwarded < halvesNow) { this.spinAwarded++; this.gain('spin', 1); }
    if (this.vert) this.speed = 0;

    // Spine Transfer / Acid Drop / Bank Drop / buffered Vert Revert on `O` / `revert` in air
    if (input.pressed('revert')) {
      if (!this.trySpineTransfer()) {
        if (this.vert) this.revertPressedAt = this.t;
        else this.tryAcidOrBankDrop();
      }
    }

    // air time builds LIFT
    this.liftT += dt;
    if (this.liftT >= 0.8) { this.liftT -= 0.8; this.gain('lift', 1); this.addPoints(20); }

    // flips (with THPS double-tap flip upgrade)
    if (this.flip) {
      this.flip.t += dt;
      if (this.flip.t >= this.flip.dur) this.flip = null;
    }
    if (input.pressed('flip')) {
      if (this.flip && !this.flip.doubled && this.flip.special == null && this.flip.t <= 0.35) {
        const d = this.flip.dir ?? input.dirName() ?? 'n';
        const upgraded = (this.flip.stancePrefix ?? '') + (DOUBLE_FLIPS[d] ?? 'Double Kickflip');
        this.flip.doubled = true;
        this.flip.name = upgraded;
        this.flip.dur = Math.min(0.68, this.flip.dur + 0.16);
        this.flip.landT = Math.min(this.flip.dur * 0.78, this.flip.landT + 0.08);
        this.addTrick(upgraded, this.stanceBonus(220));
        this.gain('spin', 1);
        this.hooks.onFlip?.();
      } else if (!this.flip && !this.grab) {
        this.startFlip(input.dirName());
      }
    }
    // grabs (hold, with THPS double-tap tweak upgrade)
    if (input.pressed('grab') && this.grab && !this.grab.tweaked && this.grab.special == null && this.grab.t <= 0.35) {
      const d = this.grab.dir ?? input.dirName() ?? 'n';
      const tweaked = TWEAK_GRABS[d] ?? 'Japan Air';
      this.grab.tweaked = true;
      this.grab.name = tweaked;
      this.grab.variant = (this.grab.variant + 2) % 5;
      if (this.lastGrab) this.lastGrab.tweaked = true;
      this.addTrick(tweaked, 200);
      this.gain('lift', 1);
    } else if ((input.held('grab') || input.pressed('grab')) && !this.flip) {
      if (!this.grab) {
        const d = input.dirName();
        const special = this.takeSpecial('grab');
        const rapidTweak = !special && input.pressed('grab') && this.lastGrab && !this.lastGrab.tweaked && (this.t - this.lastGrab.t <= 0.35);
        if (rapidTweak) {
          const td = this.lastGrab.dir ?? d;
          const tweaked = TWEAK_GRABS[td] ?? 'Japan Air';
          this.grab = { name: tweaked, dir: td, tweaked: true, t: 0, tick: 0, variant: (this.lastGrab.variant + 2) % 5 };
          this.lastGrab.tweaked = true;
          this.addTrick(tweaked, 200);
          this.noteKind('grab');
          this.gain('lift', 1);
        } else {
          const variant = ['n', 'u', 'd', 'l', 'r'].indexOf(d);
          this.grab = { ...(special ?? { name: GRABS[d] }), dir: d, tweaked: false, t: 0, tick: 0, variant };
          this.lastGrab = { t: this.t, dir: d, variant, tweaked: !!special };
          if (!special) this.addTrick(this.grab.name, 100);
          this.noteKind('grab');
          this.gain('lift', 1);
        }
      }
      this.grab.t += dt;
      this.grab.tick += dt;
      if (this.grab.tick >= 0.45) { this.grab.tick -= 0.45; this.gain('lift', 1); this.addPoints(40); }
    } else if (this.grab) {
      this.grab = null;
      this.grabReleaseT = 0.35;
    }
    // Resource latches: stay true for the rest of this air (flip / big spin) or 0.35 s after a grab.
    if (this.flip || Math.abs(this.spinAccum) >= Math.PI * 0.8) this.airFlipped = true;
    if (this.grab) { this.airGrabbed = true; this.grabReleaseT = 0.35; }
    else if (this.grabReleaseT > 0) { this.grabReleaseT = Math.max(0, this.grabReleaseT - dt); this.airGrabbed = this.grabReleaseT > 0; }
    else this.airGrabbed = false;

    const vy = this.vy;
    this.vy -= PHYS.gravity * dt;
    // grind snap
    const wantsGrind = this.grindBuffer > 0 || input.held('grind');
    if (wantsGrind && (this.tryGrind(input, false) || (!this.assist && this.tryWallride()))) return;

    // integrate
    const angle = this.airHeading ?? this.heading;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const lateral = wantsGrind ? this.railAssist(dt, dx, dz, vy) : 0;
    const vx = this.vert ? this.vert.vx : dx * this.speed;
    const vz = this.vert ? this.vert.vz : dz * this.speed;
    const nx = this.pos.x + vx * dt + dz * lateral;
    const nz = this.pos.z + vz * dt - dx * lateral;
    const ny = this.pos.y + this.vy * dt;
    // feet height before this step: a roof we were above (or just landing on) still counts after a fast drop
    const hn = this.world.heightAt(nx, nz, this.pos.y);
    const airHit = hn <= ny ? this.sweptWallHit(this.pos.x, this.pos.z, nx, nz, Math.min(this.pos.y, ny), LANDING.sideHeight, this.pos.y) : null;
    if (airHit && airHit.h > ny + 0.1) {
      this.bounce(airHit.x, airHit.z, this.pos.y, false);
      const py = this.pos.y;
      this.pos.y = ny;
      const hh = this.world.heightAt(this.pos.x, this.pos.z, py);
      if (this.pos.y <= hh) { this.pos.y = hh; this.land(input); }
    } else if (hn > ny) {
      if (hn - this.pos.y > LANDING.sideHeight) {
        // side of something tall: deflect, keep falling
        this.bounce(nx, nz, this.pos.y, false);
        const py = this.pos.y;
        this.pos.y = ny;
        const hh = this.world.heightAt(this.pos.x, this.pos.z, py);
        if (this.pos.y <= hh) { this.pos.y = hh; this.land(input); }
      } else {
        this.pos.set(nx, hn, nz);
        this.land(input);
      }
    } else {
      // On curved vert faces (e.g. The Ladle), side probes would shove the skater off the coping; keep lateral coping arc clean.
      if (this.vert && this.launchPiece?.def?.vertLip && samePiece(this.world.pieceAt?.(nx, nz), this.launchPiece)) {
        this.pos.set(nx, ny, nz);
        return;
      }
      const c = this.clearBody(nx, nz, ny, LANDING.sideHeight);
      this.pos.set(c.x, ny, c.z);
    }
  }

  land(input) {
    const impact = Math.min(1, Math.abs(this.vy) / 16);
    this.landImpact = impact;
    this.predictedLanding = null;
    this.coyoteT = 0;
    this.endWall();
    this.plant = null;
    this.plantUsed = false;
    this.airHeading = null;
    // spins count on landing
    const halves = Math.round(Math.abs(this.spinAccum) / Math.PI);
    const d = wrap(this.bodyYaw - this.heading);
    const off = Math.min(Math.abs(d), Math.PI - Math.abs(d));   // 0 = straight or fakie, PI/2 = fully sideways
    let bail = false, sketchy = false;
    if (this.flip && this.flip.t < this.flip.landT) {
      // landing just as the flip finishes is a wobbly save, only a flip with real rotation left bails
      if ((this.flip.landT - this.flip.t) / this.flip.landT > PHYS.flipSaveWindow) bail = true; else sketchy = true;
    }
    if (off > Math.PI / 2 - PHYS.landYawBail) bail = true;
    else if (off > PHYS.landYawSketchy) sketchy = true;
    const spineSafe = this.spineSafe;
    const acidDrop = this.acidDrop;
    this.spineSafe = false;
    this.spineDone = false;
    this.dropDone = false;
    this.acidDrop = null;
    this.lastGrab = null;
    this.lastFlip = null;
    if (spineSafe || acidDrop) { bail = false; sketchy = false; }
    this.grab = null;
    this.flip = null;
    const vert = this.vert;
    this.vert = null;
    if (bail) { this.skyline = null; this.doBail(); return; }
    this.checkSkylineLanding();
    this.awardTransfer(this.world.pieceAt?.(this.pos.x, this.pos.z));
    if (halves >= 1 && Math.abs(this.spinAccum) > Math.PI * 0.75) { this.addTrick(`${halves * 180}`, 80 * halves); this.noteKind('flip'); }
    if (acidDrop) {
      this.fakie = false;
      this.heading = acidDrop.downHeading;
      this.bodyYaw = acidDrop.downHeading;
      this.yawOffset = 0;
      const converted = Math.sqrt(Math.max(0, acidDrop.dropH) * 2 * PHYS.gravity * 0.55) + 6;
      this.speed = Math.max(this.speed, Math.min(this.speedCap(), converted));
    } else {
      this.fakie = Math.abs(d) > Math.PI / 2;
      this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0) + 0;
      this.yawOffset = wrap(this.yawOffset);
    }
    this.mode = 'ground';
    this.vy = 0;
    if (sketchy) { this.speed *= PHYS.sketchySpeed; this.sketchyT = 0.5; this.landImpact = Math.max(this.landImpact, 1); this.hooks.onSketchy?.(); }
    if (vert) this.speed = Math.max(this.speed, vert.speed * 0.85);
    this.stats.airTime += this.airTime;
    if (this.combo.active) this.combo.grace = 0;
    let queued = this.manualQueued;
    this.manualQueued = null;
    const buffered = input.manualBuffered?.();
    if (buffered) { queued = buffered === 'nose' ? 'Nose Manual' : 'Manual'; input.consumeManualTap(); }
    if (sketchy) queued = null;
    this.vertLandedAt = vert ? this.t : -Infinity;
    if (vert && (this.assist || this.t - this.revertPressedAt <= REVERT.window)) {
      this.startRevert();
      if (queued && this.speed > PHYS.manualMinSpeed) this.startManual(queued);
    } else if (queued && this.speed > PHYS.manualMinSpeed) this.startManual(queued);
    this.revertPressedAt = -Infinity;
    this.hooks.onLand?.(this.airTime, impact);
    this.creditSpecial();
    if (this.jumpBufferT > 0) {
      this.jumpBufferT = 0;
      if (input.held('ollie')) {
        this.charging = true;
        this.charge = 0;
      } else this.popOllie(this.assist ? 0.6 : 0, this.slopeInfo());
    }
  }

  doBail() {
    this.endWall();
    this.endLip();
    this.plant = this.revert = null;
    this.airHeading = null;
    this.mode = 'bail';
    this.coyoteT = this.jumpBufferT = 0;
    this.predictedLanding = null;
    this.bailT = PHYS.bailTime;
    this.grind = this.flip = this.grab = null;
    this.spineSafe = false; this.spineDone = false; this.dropDone = false; this.acidDrop = null;
    this.lastGrab = null; this.lastFlip = null;
    this.endManual();
    this.balance.stop();
    this.vy = 0;
    this.speed *= 0.35;
    this.pos.y = this.world.heightAt(this.pos.x, this.pos.z, this.pos.y);
    this.endCombo(true);
    this.hooks.onBail?.();
  }

  updateBail(dt) {
    this.bailT -= dt;
    this.speed = Math.max(0, this.speed - 10 * dt);
    const { x: dx, z: dz } = this.dir();
    const nx = this.pos.x + dx * this.speed * dt, nz = this.pos.z + dz * this.speed * dt;
    const hn = this.world.heightAt(nx, nz, this.pos.y);
    if (Math.abs(hn - this.pos.y) < 0.5) this.pos.set(nx, hn, nz);
    if (this.bailT <= 0) { this.mode = 'ground'; this.fakie = false; this.bodyYaw = this.heading; }
  }

  // ---------------- grinding ----------------
  awardTransfer(target) {
    if (this.transferAwarded || this.airTime <= TRANSFER.airTime || !this.launchPiece || !target || samePiece(this.launchPiece, target)) return;
    this.transferAwarded = true;
    const from = this.launchPiece;
    const factoryish = (p) => !!p?.def?.machine || this.isLandmark(p);
    if (factoryish(from) || factoryish(target)) {
      // Named Factory Gap: stable id per piece-type pair, big multiplier bump.
      const name = (p) => p?.def?.name ?? p?.type ?? 'Piece';
      const gapId = `${from.type}->${target.type}`;
      const gapName = `${name(from)} → ${name(target)} Gap`;
      this.addTrick(gapName, GAP.points, GAP.mult);
      const energy = !this.isLandmark(target) && target.machine?.recipe?.energy;
      const flavors = energy && typeof energy === 'object' ? Object.keys(energy).filter((f) => f in this.actor.tally) : [];
      if (flavors.length) for (const f of flavors) this.gain(f, GAP.energy);
      else this.gain('lift', GAP.energy);
      this.hooks.onFactoryGap?.(gapId, gapName, target);
    } else {
      this.addTrick('Transfer', TRANSFER.points);
      this.gain('lift', 1);
    }
    this.hooks.onTransfer?.();
  }

  grindStyle(edge, direction = 'n') {
    const kind = edge.kind ?? 'rail', def = edge.piece?.def;
    const machine = def?.category === 'factory' || !!def?.machine;
    let name = (kind === 'ledge' ? LEDGE_GRINDS : kind === 'coping' ? COPING_GRINDS : GRINDS)[direction] ?? GRINDS.n;
    if (machine && kind === 'pipe') {
      if (direction === 'u') name = 'Feeble';
      if (direction === 'd') name = 'Smith';
    }
    if (machine && def.name) name = `${def.name} ${kind === 'coping' ? '' : kind[0].toUpperCase() + kind.slice(1) + ' '}${name}`;
    const boardYaw = /slide/i.test(name) ? Math.PI / 2 : /crooked|feeble/i.test(name) ? Math.PI * 0.15 : /smith/i.test(name) ? -0.15 : 0;
    return { name, boardYaw };
  }

  syncGrindStyle(edge, direction, points = 100) {
    if (this.grind.special != null) return;
    const style = this.grindStyle(edge, direction);
    if (style.name !== this.grind.name) this.addTrick(style.name, points);
    this.grind.name = style.name;
    this.grind.variant = direction;
    this.boardYaw = style.boardYaw;
  }

  /** Mid-grind double-tap: swap the active grind (Flip = slides, Grab = nose/tail grinds, Grind = stick-direction grind). */
  switchGrindTrick(button, input) {
    const g = this.grind;
    if (!g || g.special != null || (g.switchCd ?? 0) > 0) return false;
    const edge = this.world.graph?.edges?.[g.edge];
    if (!edge) return false;
    const d = input.dirName();
    const order = {
      flip: { n: 'l', u: 'l', d: 'r', l: 'l', r: 'r' },   // Boardslide / Lipslide family
      grab: { n: 'u', u: 'u', d: 'd', l: 'l', r: 'r' },   // Nosegrind / 5-0 / Crooked / Smith / Feeble family
      grind: { n: 'n', u: 'u', d: 'd', l: 'l', r: 'r' },
    }[button];
    let dir = order[d];
    let style = this.grindStyle(edge, dir);
    if (style.name === g.name) {
      // same trick as the one underway: rotate through the variants so a double-tap always changes something
      const ring = ['n', 'u', 'd', 'l', 'r'];
      for (let i = 1; i <= ring.length; i++) {
        const cand = ring[(ring.indexOf(dir) + i) % ring.length];
        const st = this.grindStyle(edge, cand);
        if (st.name !== g.name) { dir = cand; style = st; break; }
      }
      if (style.name === g.name) return false;
    }
    g.name = style.name;
    g.variant = dir;
    this.boardYaw = style.boardYaw;
    g.hop = 0.12;
    g.switchCd = 0.22;
    g.switchSafeT = 0.30;
    this.addTrick(style.name, GRIND_SWITCH.points);
    this.gain('heat', 1);
    this.gain('pressure', 1);
    // Keep mid-grind trick switches bail-free: re-center balance slightly instead of kicking it past the bail edge.
    this.balance.value = Math.max(-0.55, Math.min(0.55, this.balance.value * 0.72));
    this.balance.vel *= 0.35;
    this.hooks.onGrindSwitch?.(style.name);
    return true;
  }

  /** Mid-grind trick extension: single-press Flip / Grab / Grind switches across THPS variations. */
  switchGrindExt(button, input) {
    const g = this.grind;
    if (!g || g.special != null || (g.switchCd ?? 0) > 0) return false;
    const pool = GRIND_EXT[button];
    if (!pool?.length) return false;
    const d = input.dirName();
    const dIdx = { n: 0, u: 1, d: 2, l: 1, r: 2 }[d] ?? 0;
    let idx = (g.extIdx ?? dIdx) % pool.length;
    if (pool[idx][0] === g.name && pool.length > 1) idx = (idx + 1) % pool.length;
    // Also check if current g.name is already a variation in the pool, ensure it always rotates
    let pick = pool[idx];
    if (pick[0] === g.name && pool.length > 1) {
      idx = (idx + 1) % pool.length;
      pick = pool[idx];
    }
    const [name, pts, boardYaw, flip] = pick;
    g.extIdx = (idx + 1) % pool.length;
    g.name = name;
    g.grindFlip = !!flip;
    this.boardYaw = boardYaw;
    g.hop = 0.12;
    g.switchCd = 0.35;
    g.switchSafeT = 0.30;
    this.addTrick(name, pts);
    this.gain('heat', 1);
    this.balance.vel += (Math.random() < 0.5 ? -1 : 1) * 0.35;
    this.balance.value = Math.max(-0.65, Math.min(0.65, this.balance.value * 0.8));
    this.hooks.onGrindSwitch?.(name);
    return true;
  }

  /** Detect spine / opposing transition ahead/below and transfer cleanly over the apex on `O` / `revert`. */
  trySpineTransfer() {
    if (this.spineDone || this.wall || this.plant) return false;
    const p = this.pos, w = this.world;
    const headings = this.vert?.heading != null ? [this.vert.heading] : [this.airHeading ?? this.heading];
    let best = null;
    for (const h of headings) {
      const dx = Math.sin(h), dz = Math.cos(h);
      for (let d = 0; d <= SPINE_TRANSFER.reach; d += 0.65) {
        const px = p.x + dx * d, pz = p.z + dz * d;
        const piece = w.pieceAt?.(px, pz) ?? null;
        const isSpinePiece = piece?.type === 'spine' || piece?.type === 'skylineSpine';
        const isRamp = isSpinePiece || this.onRamp(piece, px, pz);
        if (!isRamp) continue;
        const h0 = w.heightAt(px, pz, p.y);
        const hf = w.heightAt(px + dx * 0.45, pz + dz * 0.45, p.y);
        const hb = w.heightAt(px - dx * 0.45, pz - dz * 0.45, p.y);
        if (Math.abs(hf - h0) > 1.2 || Math.abs(h0 - hb) > 1.2) continue;
        const slopeFwd = (hf - h0) / 0.45;
        const slopeBack = (h0 - hb) / 0.45;
        if (isSpinePiece && (d <= SPINE_TRANSFER.reach && h0 <= p.y + 1.8)) {
          const pastCrest = slopeFwd <= -0.15;
          best = { dirHeading: h, px, pz, apexY: Math.max(h0, hb, hf), pastCrest, piece, d, score: d + (pastCrest ? 0 : 1.5) };
          break;
        }
        // Opposing steep ramp / back-to-back quarter pipe: genuine crest (rises up behind, drops steeply ahead)
        // or launching off one vert ramp into a DIFFERENT opposing ramp. Never match the same ramp we launched from.
        const diffPiece = !!piece && (!this.launchPiece || !samePiece(this.launchPiece, piece));
        const isCrest = slopeBack > 0.25 && slopeFwd <= -0.45;
        const isOppositeVert = diffPiece && !!(this.vert || this.launchPiece?.def?.vert) && slopeFwd <= -0.45;
        if ((isCrest || isOppositeVert) && h0 <= p.y + 1.5) {
          best = { dirHeading: h, px, pz, apexY: h0, pastCrest: true, piece, d, score: d };
          break;
        }
      }
      if (best) break;
    }
    if (!best) return false;
    const prevSpeed = this.vert?.speed ?? this.speed;
    this.vert = null;
    this.spineDone = true;
    this.spineSafe = true;
    const dx = Math.sin(best.dirHeading), dz = Math.cos(best.dirHeading);
    const nudge = best.pastCrest ? 0.55 : Math.min(1.4, Math.max(0.65, best.d * 0.6));
    this.pos.x += dx * nudge; this.pos.z += dz * nudge;
    if (this.pos.y < best.apexY + 0.15) this.pos.y = best.apexY + 0.15;
    this.heading = best.dirHeading;
    this.airHeading = best.dirHeading;
    this.bodyYaw = best.dirHeading + (this.fakie ? Math.PI : 0);
    this.yawOffset = 0;
    this.speed = Math.max(prevSpeed, 11.5);
    this.vy = best.pastCrest ? Math.min(this.vy, -5.0) : Math.max(this.vy, 3.0);
    this.addTrick('Spine Transfer', SPINE_TRANSFER.points);
    this.noteKind('flip');
    this.gain('lift', 2);
    this.hooks.onStunt?.('SPINE TRANSFER!', 'spine', best.piece);
    this.hooks.onTransfer?.();
    return true;
  }

  /** Detect steep quarter/bowl/bank below or within ~3 m on `O` / `revert` in air and pull down into it. */
  tryAcidOrBankDrop() {
    if (this.dropDone || this.wall || this.plant) return false;
    const p = this.pos, w = this.world;
    const groundY = w.heightAt(p.x, p.z, p.y);
    if (p.y - groundY <= ACID_DROP.minHeight) return false;
    let best = null;
    const offsets = [[0, 0]];
    for (let r = 1.2; r <= ACID_DROP.reach; r += 1.2) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        offsets.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
    }
    for (const [ox, oz] of offsets) {
      const cx = p.x + ox, cz = p.z + oz;
      const piece = w.pieceAt?.(cx, cz) ?? null;
      if (!this.onRamp(piece, cx, cz)) continue;
      const eps = 0.35;
      const hc = w.heightAt(cx, cz, p.y);
      const hx1 = w.heightAt(cx + eps, cz, p.y), hx0 = w.heightAt(cx - eps, cz, p.y);
      const hz1 = w.heightAt(cx, cz + eps, p.y), hz0 = w.heightAt(cx, cz - eps, p.y);
      if (Math.abs(hx1 - hx0) > 1.8 || Math.abs(hz1 - hz0) > 1.8) continue;
      const gx = (hx1 - hx0) / (2 * eps), gz = (hz1 - hz0) / (2 * eps);
      const mag = Math.hypot(gx, gz);
      if (mag < ACID_DROP.minSlope) continue;
      const dist = Math.hypot(ox, oz);
      const score = mag - dist * 0.08;
      if (!best || score > best.score) best = { cx, cz, hc, gx, gz, mag, dist, piece, score };
    }
    if (!best) return false;
    const isVertish = best.mag >= ACID_DROP.acidSlope || !!best.piece?.def?.vert ||
      ['quarter', 'quarterCornerIn', 'quarterCornerOut', 'ladle', 'coolingPond', 'rollIn'].includes(best.piece?.type);
    const kind = isVertish ? 'acid' : 'bank';
    const downHeading = Math.atan2(-best.gx, -best.gz);
    this.dropDone = true;
    this.acidDrop = { kind, downHeading, dropH: Math.max(0.5, p.y - best.hc), piece: best.piece };
    this.vy = Math.min(this.vy, ACID_DROP.pullVy);
    if (best.dist > 0.25) {
      const pull = Math.min(0.45, best.dist * 0.35) / best.dist;
      this.pos.x += (best.cx - p.x) * pull;
      this.pos.z += (best.cz - p.z) * pull;
    }
    this.heading = downHeading;
    this.airHeading = downHeading;
    this.bodyYaw = downHeading;
    this.yawOffset = 0;
    this.addTrick(kind === 'acid' ? 'Acid Drop' : 'Bank Drop', kind === 'acid' ? ACID_DROP.acidPts : ACID_DROP.bankPts);
    this.noteKind('lift');
    this.gain('lift', 1);
    this.hooks.onStunt?.(kind === 'acid' ? 'ACID DROP!' : 'BANK DROP!', kind, best.piece);
    return true;
  }

  tryLipStall(g, edge, input, fromGround) {
    if (edge.kind !== 'coping' || this.wall || Math.abs(this.pos.y - g.y) > LIP.snapBelow) return false;
    const slope = fromGround ? this.slopeInfo().slopeBack : this.launchSlope;
    const climbing = fromGround ? slope > 0.6 : !!this.vert || (this.vy > 0 && samePiece(this.launchPiece, edge.piece) && slope > 0.6);
    if (!climbing || (!edge.piece?.def?.vert && slope < 1.2)) return false;
    const speed = this.vert?.speed ?? this.speed;
    if (speed < LIP.minSpeed) return false;
    const approach = this.vert?.heading ?? this.airHeading ?? this.heading;
    const dx = Math.sin(approach), dz = Math.cos(approach);
    const A = this.world.graph.nodes[edge.a].p, B = this.world.graph.nodes[edge.b].p;
    const tangent = Math.atan2(B.x - A.x, B.z - A.z);
    if (Math.abs(Math.cos(approach - tangent)) > 0.7) return false;
    let drop = null;
    for (const distance of [0.32, 0.55, 0.85]) {
      const x = g.x - dx * distance, z = g.z - dz * distance;
      const h = this.world.heightAt(x, z, g.y);
      if (h < g.y - 0.08 && h < 50) { drop = { x, z }; break; }
    }
    if (!drop) return false;
    this.bankPendingRevert();
    if (this.mode === 'air') this.awardTransfer(edge.piece);
    const direction = input.dirName(), variant = direction === 'n' ? 0 : direction === 'u' || direction === 'd' ? 1 : 2;
    const visibleYaw = this.bodyYaw + this.yawOffset;
    this.lip = { t: 0, tick: 0, speed, approach, drop, variant, piece: edge.piece };
    this.grind = { graph: this.world.graph, edge: g.edge, t: g.t, dir: 1, name: STALLS[direction] ?? STALLS.n, dist: 0, kind: edge.kind, piece: edge.piece };
    this.mode = 'grind';
    this.pos.set(g.x, g.y, g.z);
    this.speed = this.vy = 0;
    this.heading = this.bodyYaw = approach;
    this.yawOffset = wrap(visibleYaw - approach);
    this.boardYaw = variant === 1 ? wrap(tangent - approach) : variant === 2 ? Math.PI : 0;
    this.flip = this.grab = this.vert = this.plant = this.revert = null;
    this.airHeading = null;
    this.plantUsed = false;
    this.charging = false; this.charge = 0; this.release = null;
    this.grindBuffer = 0;
    this.endManual();
    this.addTrick(this.grind.name, 180);
    this.noteKind('lip');
    this.startBalance();
    this.gain(variant === 2 ? 'spin' : 'lift', 1);
    this.hooks.onLipStall?.(true);
    this.creditSpecial();
    return true;
  }

  endLip() {
    if (!this.lip) return;
    this.lip = null;
    this.hooks.onLipStall?.(false);
  }

  dropLip(ollie = false) {
    const lip = this.lip;
    this.endLip();
    this.grind = null;
    this.vert = null;
    this.fakie = true;
    this.pos.x = lip.drop.x; this.pos.z = lip.drop.z;
    this.startAir(ollie ? 2.4 * this.mod('pop') : -0.8, Math.max(LIP.minSpeed, lip.speed * LIP.dropSpeed), lip.piece);
    this.setAirHeading(lip.approach + Math.PI);
    this.noGrindT = 0.45;
    this.charging = false; this.charge = 0; this.release = null;
    this.combo.grace = 0;
    if (ollie) this.hooks.onOllie?.(0.3);
  }

  updateLip(dt, input) {
    if (!this.refreshGrindGraph()) return;
    const lip = this.lip;
    lip.t += dt;
    if (input.pressed('ollie') || lip.t >= LIP.duration) { this.dropLip(input.pressed('ollie')); return; }
    if (this.balance.update(dt, input.stick().y, this.balanceMod(), this.assist)) { this.noGrindT = 0.5; this.doBail(); return; }
    lip.tick += dt;
    while (lip.tick >= LIP.tick) { lip.tick -= LIP.tick; this.addPoints(30); }
    this.combo.grace = 0;
  }

  tryGrind(input, fromGround) {
    if (this.noGrindT > 0) return false;
    const w = this.world;
    const snapAngle = this.wall ? Math.atan2(this.wall.tx, this.wall.tz) : this.airHeading ?? this.heading;
    const snapDir = { x: Math.sin(snapAngle), z: Math.cos(snapAngle) };
    const g = fromGround
      ? w.nearestGrind(this.pos.x, this.pos.y, this.pos.z, 1.2, 1.6, 1.2, snapDir)
      : w.nearestGrind(this.pos.x, this.pos.y, this.pos.z, PHYS.grindSnapDist, 1.3, 2.4, snapDir);
    if (!g || ![g.x, g.y, g.z, g.t].every(Number.isFinite)) return false;
    const { nodes, edges } = w.graph;
    const e = edges[g.edge];
    if (!e || !nodes[e.a] || !nodes[e.b]) return false;
    const A = nodes[e.a].p, B = nodes[e.b].p;
    if (![A.x, A.y, A.z, B.x, B.y, B.z].every(Number.isFinite)) return false;
    if (this.assist && !fromGround && !this.cruiseCatch(g, e)) return false;
    if (!this.assist && !this.hasSpecialInput() && this.tryLipStall(g, e, input, fromGround)) return true;
    // Buffer an ascending lip attempt until feet reach the coping instead of snapping sideways early.
    if (fromGround && e.kind === 'coping' && e.piece?.def?.vert && g.y - this.pos.y > LIP.snapBelow &&
      this.slopeInfo().slopeBack > 0.6 && Math.abs(Math.cos(this.heading - Math.atan2(B.x - A.x, B.z - A.z))) < 0.7) return false;
    if (!fromGround && this.vy > 4 && g.dy < -0.2) return false; // still rising below the rail
    const ex = B.x - A.x, ez = B.z - A.z;
    const L = Math.hypot(ex, ez) || 1;
    const angle = this.wall ? Math.atan2(this.wall.tx, this.wall.tz) : this.airHeading ?? this.heading;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    let dot = (dx * ex + dz * ez) / L;
    if (this.speed < 0.5) dot = Math.cos(this.bodyYaw - Math.atan2(ex, ez));
    this.bankPendingRevert();
    // spin-to-grind counts
    if (this.mode === 'air') {
      this.awardTransfer(e.piece);
      const halves = Math.round(Math.abs(this.spinAccum) / Math.PI);
      if (halves >= 1 && Math.abs(this.spinAccum) > Math.PI * 0.75) { this.addTrick(`${halves * 180}`, 80 * halves); this.noteKind('flip'); }
    }
    const d = input.dirName();
    const { name, boardYaw } = this.grindStyle(e, d);
    this.grind = { graph: w.graph, edge: g.edge, t: g.t, dir: dot >= 0 ? 1 : -1, name, variant: d, dist: 0, kind: e.kind, piece: e.piece };
    this.boardYaw = boardYaw;
    const railLen = A.distanceTo(B) || 1;
    this.speed = Math.max(PHYS.grindMinSpeed, this.speed * L / railLen + this.vy * (B.y - A.y) * this.grind.dir / railLen);
    this.mode = 'grind';
    this.flip = this.grab = null;
    this.vert = null;
    this.endWall();
    this.plant = this.revert = null;
    this.plantUsed = false;
    this.airHeading = null;
    this.revertPressedAt = this.vertLandedAt = -Infinity;
    this.endManual();
    this.vy = 0;
    this.grindBuffer = 0;
    this.fakie = false;
    this.pos.set(g.x, g.y, g.z);
    const target = Math.atan2(ex * this.grind.dir, ez * this.grind.dir);
    const visibleYaw = this.bodyYaw + this.yawOffset;
    this.heading = this.bodyYaw = target;
    this.yawOffset = wrap(visibleYaw - target);
    const special = this.takeSpecial('grind');
    if (special) { Object.assign(this.grind, special); this.boardYaw = special.special === 0 ? Math.PI / 2 : special.special === 1 ? Math.PI : 0; }
    else this.addTrick(name, 100);
    this.noteKind('grind');
    this.startBalance();
    this.gain('heat', 1);
    this.hooks.onGrindStart?.(e.kind, e);
    this.creditSpecial();
    return true;
  }

  /** Cruise: should auto-grind take this rail right now? */
  cruiseCatch(g, e) {
    if (e.kind === 'coping' && (this.vert || this.vy > 0)) return false;   // launching off a ramp is for air
    const exit = this.railExit;
    if (exit && exit.key === (e.piece ?? g.edge) && this.t - exit.t < CRUISE_GRIND.relatch && (exit.block || this.vy > 0)) return false;
    const hd = Math.hypot(g.x - this.pos.x, g.z - this.pos.z);
    if (this.vy > 0) return hd <= CRUISE_GRIND.rising && g.dy <= CRUISE_GRIND.risingAbove;
    return hd <= CRUISE_GRIND.falling;
  }

  // Build edits replace the graph: an edge index only belongs to the graph we caught.
  refreshGrindGraph() {
    const w = this.world, grind = this.grind;
    w.ensureGraph();
    const graph = w.graph, old = grind.graph;
    if ((!old || old === graph) && graph.edges[grind.edge]) { grind.graph = graph; return true; }
    const edge = old?.edges[grind.edge], A = old?.nodes[edge?.a]?.p, B = old?.nodes[edge?.b]?.p;
    const tangent = A && B ? B.clone().sub(A).multiplyScalar(grind.dir) : new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const velocity = A && B ? this.grindVelocity(old.nodes, old.edges) : { heading: this.heading, speed: this.speed, vy: this.vy };
    const r = GRIND.rebuildSnap, g = w.nearestGrind(this.pos.x, this.pos.y, this.pos.z, r, r, r);
    const next = g && graph.edges[g.edge], a = graph.nodes[next?.a]?.p, b = graph.nodes[next?.b]?.p;
    if (next && a && b && (!this.lip || next.kind === 'coping') && [g.x, g.y, g.z, g.t].every(Number.isFinite) &&
      Math.hypot(g.x - this.pos.x, g.z - this.pos.z) <= r && Math.abs(g.y - this.pos.y) <= r) {
      grind.graph = graph; grind.edge = g.edge; grind.t = g.t;
      grind.dir = b.clone().sub(a).dot(tangent) >= 0 ? 1 : -1;
      grind.kind = next.kind; grind.piece = next.piece;
      if (this.lip) {
        this.lip.drop.x += g.x - this.pos.x; this.lip.drop.z += g.z - this.pos.z;
        this.lip.piece = next.piece;
        if (this.lip.variant === 1) this.boardYaw = wrap(Math.atan2(b.x - a.x, b.z - a.z) - this.lip.approach);
      } else if (grind.special == null) {
        const style = this.grindStyle(next, grind.variant ?? 'n');
        grind.name = style.name; this.boardYaw = style.boardYaw;
      }
      this.pos.set(g.x, g.y, g.z);
      return true;
    }
    const lip = this.lip;
    this.endLip(); this.grind = null; this.vert = null;
    this.noGrindT = 0.25; this.charging = false; this.charge = 0;
    this.startAir(lip ? -0.8 : velocity.vy, lip ? Math.max(LIP.minSpeed, lip.speed * LIP.dropSpeed) : velocity.speed, grind.piece);
    this.setAirHeading(lip ? lip.approach + Math.PI : velocity.heading);
    if (lip) this.fakie = true;
    else this.hooks.onGrindEnd?.();
    this.combo.grace = 0;
    return false;
  }

  updateGrind(dt, input) {
    if (this.lip) { this.updateLip(dt, input); return; }
    if (!this.refreshGrindGraph()) return;
    // the rail we're on; leaving it (off the end, or a steered hop) keeps Cruise from snapping straight back
    this.railExit = { key: this.grind.piece ?? this.grind.edge, t: this.t, block: true };
    const w = this.world;
    const { nodes, edges } = w.graph;
    if (input.pressed('grind') && !this.hasSpecialInput() && this.tryWallride(true)) return;
    // THPS grind trick extensions (single press Flip / Grab / Grind with 0.35s cooldown, never leaves the rail)
    this.grind.switchCd = Math.max(0, (this.grind.switchCd ?? 0) - dt);
    this.grind.switchSafeT = Math.max(0, (this.grind.switchSafeT ?? 0) - dt);
    if (input.pressed('grind') && this.hasSpecialInput()) {
      const special = this.takeSpecial('grind');
      if (special) { Object.assign(this.grind, special); this.boardYaw = special.special === 0 ? Math.PI / 2 : special.special === 1 ? Math.PI : 0; }
    } else if (this.grind.switchCd <= 0) {
      for (const b of ['flip', 'grab', 'grind']) {
        if (input.pressed(b)) { this.switchGrindExt(b, input); break; }
      }
    }
    // Keep double-tap compatible if triggered when cooldown expired
    if (input.doubleTap && this.grind.switchCd <= 0) {
      for (const b of ['flip', 'grab', 'grind']) {
        if (input.doubleTap(b)) { this.switchGrindTrick(b, input); break; }
      }
    }
    // jump off via Ollie (Flip/Grab/Grind stay dedicated to mid-grind transitions so they never cause accidental flip bails)
    if (this.release) {
      const c = this.release.c;
      this.release = null;
      this.charging = false;
      this.charge = 0;
      const velocity = this.grindVelocity(nodes, edges);
      const source = this.grind.piece, railDy = w.grindEdgeVelocityY?.(this.grind.edge, this.grind.t) ?? 0;
      this.grind = null;
      this.noGrindT = 0.3;
      this.pos.y += 0.1;
      this.startAir(PHYS.ollieVel * (0.7 + 0.45 * c) * this.mod('pop') + velocity.vy, velocity.speed, source);
      if (railDy > BEAM.minDy) this.bottomsUp(source, railDy);
      // Cruise: hop off toward the side you're steering; a straight hop may land back on the same rail
      const side = this.assist ? input.stick().x : 0;
      this.railExit.block = Math.abs(side) > CRUISE_GRIND.sideHop;
      this.setAirHeading(velocity.heading - side * CRUISE_GRIND.hopTurn);
      this.hooks.onGrindEnd?.();
      return;
    }
    // balance: left/right on the stick keeps you on the rail
    const balFailed = this.balance.update(dt, input.stick().x, this.balanceMod(), this.assist);
    if (balFailed && (this.grind.switchSafeT ?? 0) > 0) {
      this.balance.value = Math.sign(this.balance.value) * 0.85;
      this.balance.vel = 0;
    } else if (balFailed) {
      // fall off toward the side the needle went (right of travel = +)
      const side = Math.sign(this.balance.value);
      this.pos.x += -Math.cos(this.heading) * side * 0.7;
      this.pos.z += Math.sin(this.heading) * side * 0.7;
      this.noGrindT = 0.6;
      this.doBail();
      this.hooks.onGrindEnd?.();
      return;
    }
    const edge = edges[this.grind.edge];
    const slope = (nodes[edge.b].p.y - nodes[edge.a].p.y) * this.grind.dir / (edge.len || 1);
    const spur = this.grind.piece?.type === 'theSpur';
    if (spur && this.grind.spurPiece !== this.grind.piece) {
      // The Spur: one-shot 1.35× surge per entry, held under the boosted cap.
      this.grind.spurPiece = this.grind.piece;
      this.speed = Math.min(this.speedCap(SPUR.grindSpeed), this.speed * SPUR.grindSpeed);
    } else if (!spur) this.grind.spurPiece = null;
    this.speed = Math.max(PHYS.grindMinSpeed, Math.min(this.speedCap(spur ? SPUR.grindSpeed : 1), this.speed - (GRIND.drag + PHYS.gravity * slope) * dt));
    // Mooring Hawser: riding the cable uphill (path direction = boost.dir) reels you toward boost.speed; never brakes.
    const hawser = edge.hawserBoost;
    if (hawser && this.grind.dir === (hawser.dir ?? 1)) {
      if (this.speed < hawser.speed) this.speed = Math.min(hawser.speed, this.speed + hawser.accel * dt);
      if (!this.grind.hawserAwarded) {
        this.grind.hawserAwarded = true;
        this.addTrick(hawser.trick ?? 'Hawser Pull', hawser.points ?? HAWSER.points);
        this.hooks.onStunt?.(hawser.label ?? 'HAWSER PULL!', 'hawser', this.grind.piece);
      }
    }
    let remaining = this.speed * dt;
    const steerLeft = -input.stick().x;
    let guard = 0;
    while (remaining > 0 && guard++ < GRIND.maxTransitions) {
      const e = edges[this.grind.edge];
      const len = e.len || 0.0001;
      const toEnd = this.grind.dir > 0 ? (1 - this.grind.t) * len : this.grind.t * len;
      if (remaining < toEnd) {
        this.grind.t += (this.grind.dir * remaining) / len;
        this.grind.dist += remaining;
        remaining = 0;
        break;
      }
      remaining -= toEnd;
      this.grind.dist += toEnd;
      this.grind.t = this.grind.dir > 0 ? 1 : 0;
      const nodeIdx = this.grind.dir > 0 ? e.b : e.a;
      const node = nodes[nodeIdx];
      const fromIdx = this.grind.dir > 0 ? e.a : e.b;
      const cur = new THREE.Vector3().subVectors(node.p, nodes[fromIdx].p).setY(0).normalize();
      const minTurnDot = Math.cos(GRIND.maxTurnAngle);
      const choices = [];
      for (const ei of node.edges) {
        if (ei === this.grind.edge) continue;
        const ne = edges[ei];
        const other = ne.a === nodeIdx ? ne.b : ne.a;
        const nd = new THREE.Vector3().subVectors(nodes[other].p, node.p).setY(0).normalize();
        const dot = cur.dot(nd);
        if (dot <= minTurnDot) continue;
        const crossY = cur.z * nd.x - cur.x * nd.z;
        choices.push({ ei, nd, dot, crossY });
      }
      // Balance input cannot derail a continuous curve. Only separated branches use steering.
      const junction = choices.some((a, i) => choices.slice(i + 1).some((b) => a.nd.dot(b.nd) < Math.cos(GRIND.junctionAngle)));
      let best = null, bestScore = -Infinity;
      for (const choice of choices) {
        const score = choice.dot + (junction ? 1.6 * steerLeft * choice.crossY : 0);
        if (score > bestScore) { bestScore = score; best = choice.ei; }
      }
      if (best === null) {
        // off the end
        this.setGrindPos(nodes, edges, dt);
        const velocity = this.grindVelocity(nodes, edges);
        const source = this.grind.piece, railDy = w.grindEdgeVelocityY?.(this.grind.edge, this.grind.t) ?? 0;
        this.awardGrindDistance();
        this.grind = null;
        this.noGrindT = 0.25;
        this.startAir(GRIND.endPop * this.mod('pop') + velocity.vy, velocity.speed, source);
        if (railDy > BEAM.minDy) this.bottomsUp(source, railDy);
        this.setAirHeading(velocity.heading);
        this.hooks.onGrindEnd?.();
        return;
      }
      const ne = edges[best];
      this.grind.edge = best;
      this.grind.dir = ne.a === nodeIdx ? 1 : -1;
      this.grind.t = this.grind.dir > 0 ? 0 : 1;
      this.grind.kind = ne.kind;
      this.grind.piece = ne.piece;
      this.syncGrindStyle(ne, this.grind.variant ?? 'n', 60);
    }
    this.awardGrindDistance();
    this.setGrindPos(nodes, edges, dt);
    this.combo.grace = 0;
  }

  awardGrindDistance() {
    // HEAT per cell of rail
    while (this.grind.dist >= CELL) {
      this.grind.dist -= CELL;
      this.gain('heat', 1);
      this.addPoints(30);
      this.hooks.onGrindCell?.();
    }
  }

  grindVelocity(nodes, edges) {
    const e = edges[this.grind.edge], A = nodes[e.a].p, B = nodes[e.b].p;
    const len = A.distanceTo(B) || 1;
    // Travel uses the exact edge tangent; heading eases for the chase camera.
    const angle = Math.atan2((B.x - A.x) * this.grind.dir, (B.z - A.z) * this.grind.dir);
    return { heading: angle, vy: this.speed * (B.y - A.y) * this.grind.dir / len, speed: this.speed * Math.hypot(B.x - A.x, B.z - A.z) / len };
  }

  setGrindPos(nodes, edges, dt = 1 / 60) {
    const e = edges[this.grind.edge];
    const A = nodes[e.a].p, B = nodes[e.b].p;
    const t = this.grind.t;
    this.pos.set(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, A.z + (B.z - A.z) * t);
    if (this.grind.hop > 0) {   // little pop when a double-tap swaps the trick
      this.pos.y += Math.sin(this.grind.hop / 0.12 * Math.PI) * 0.09;
      this.grind.hop = Math.max(0, this.grind.hop - dt);
    }
    const sx = (B.x - A.x) * this.grind.dir, sz = (B.z - A.z) * this.grind.dir;
    if (Math.abs(sx) + Math.abs(sz) > 1e-4) {
      const target = Math.atan2(sx, sz);
      this.heading += wrap(target - this.heading) * Math.min(1, dt * 18);
      this.bodyYaw += wrap(target - this.bodyYaw) * Math.min(1, dt * 18);
    }
  }

  /**
   * Walking Beam side rails move with the beam. world.update() re-poses their nodes after the skater step,
   * so re-seat the board on the live tube before the frame renders (no one-frame lag at up to ~1.2 m/s).
   */
  followDynamicRail() {
    if (this.mode !== 'grind' || this.lip || !this.grind) return;
    const { nodes, edges } = this.world.graph ?? {};
    const e = edges?.[this.grind.edge];
    if (!e?.dynamicSeesaw || this.grind.graph !== this.world.graph) return;
    const A = nodes[e.a].p, B = nodes[e.b].p, t = this.grind.t;
    const hop = this.grind.hop > 0 ? Math.sin(this.grind.hop / 0.12 * Math.PI) * 0.09 : 0;
    this.pos.set(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t + hop, A.z + (B.z - A.z) * t);
  }

  // ---------------- Walking Beam (seesaw kinetic launch) ----------------
  /** Leaving a rising Walking Beam deck (ollie or rolling off the end) adds the deck's upward velocity. */
  bottomsUp(piece, dy) {
    const saw = piece?.def?.seesaw;
    if (!saw) return;
    this.vy += Math.min(saw.launchBoost ?? 4.5, dy * BEAM.gain + BEAM.base);
    this.addTrick(saw.trick ?? "Bottom's Up!", saw.points ?? BEAM.points);
    this.hooks.onStunt?.(saw.label ?? "BOTTOM'S UP!", 'beam', piece);
  }

  // ---------------- Spin-Cast Drum (360° full-pipe loop) ----------------
  /** World-space unit vectors of a piece's local +u / +v axes. */
  pieceAxes(piece) {
    const a = this.world.toWorld(piece, 0, 0), b = this.world.toWorld(piece, 1, 0), c = this.world.toWorld(piece, 0, 1);
    return { ux: b.x - a.x, uz: b.z - a.z, vx: c.x - a.x, vz: c.z - a.z };
  }

  /** Carving fast up either inner wall of a drumLoop piece locks the skater onto its cylinder. */
  tryDrumEntry() {
    if (this.walking || this.manual || this.drumCd > 0 || this.revert) return false;
    const piece = this.world.pieceAt?.(this.pos.x, this.pos.z), loop = piece?.def?.drumLoop;
    if (!loop || this.speed < loop.minSpeed) return false;
    const { u, v } = this.world.toLocal(piece, this.pos.x, this.pos.z);
    const x = u - loop.uCenter;
    if (v < loop.v0 || v > loop.v1 || Math.abs(x) > loop.radius || Math.abs(x) < DRUM.wallX) return false;
    const ax = this.pieceAxes(piece), { x: dx, z: dz } = this.dir();
    const hu = dx * ax.ux + dz * ax.uz, hv = dx * ax.vx + dz * ax.vz;
    if (Math.sign(hu) !== Math.sign(x) || Math.abs(hu) < DRUM.align) return false;   // must be climbing the wall
    const ly = this.pos.y - (piece.y0 ?? 0);
    const sgn = Math.sign(x);
    this.drum = {
      piece, loop, ax, theta: Math.atan2(x, Math.max(-loop.radius, loop.cy - ly)), v,
      s: sgn * Math.max(this.speed * Math.abs(hu), loop.minSpeed),   // signed tangential speed (+ = theta increasing)
      vAxial: this.speed * hv, entrySpeed: this.speed, crowned: false, loops: 0, t: 0,
    };
    this.mode = 'drum';
    this.endManual(); this.balance.stop();
    this.charging = false; this.charge = 0; this.release = null;
    this.heading = Math.atan2(sgn * ax.ux, sgn * ax.uz);
    this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0);
    this.setDrumPos();
    return true;
  }

  setDrumPos() {
    const d = this.drum, L = d.loop, w = this.world.toWorld(d.piece, L.uCenter + L.radius * Math.sin(d.theta), d.v);
    this.pos.set(w.x, (d.piece.y0 ?? 0) + L.cy - L.radius * Math.cos(d.theta), w.z);
    this.speed = Math.abs(d.s);
    this.vy = d.s * Math.sin(d.theta);
  }

  /** Roll of the skater around the drum axis while riding the cylinder (null otherwise). Axis is a world unit vector. */
  surfaceRoll() {
    const d = this.drum;
    if (this.mode !== 'drum' || !d) return null;
    const n = Math.hypot(d.ax.ux, d.ax.uz) || 1;
    return { axis: { x: -d.ax.uz / n, y: 0, z: d.ax.ux / n }, angle: d.theta };
  }

  updateDrum(dt, input) {
    const d = this.drum;
    if (!d || !d.piece.def?.drumLoop) { this.drum = null; this.mode = 'air'; return; }
    const L = d.loop, R = L.radius, g = PHYS.gravity;
    d.t += dt;
    // Ollie always lets go: pop off the wall along the inward normal.
    if (input.pressed('ollie')) { this.releaseDrum(PHYS.ollieVel * DRUM.ollie); return; }
    const dir = Math.sign(d.s) || 1;
    d.s += -g * Math.sin(d.theta) * dt - dir * DRUM.drag * dt;
    // Entry already met minSpeed: the ride holds at least that much momentum so it always clears the crown.
    if (Math.abs(d.s) < L.minSpeed) d.s = dir * L.minSpeed;
    if (d.s * d.s / R + g * Math.cos(d.theta) < 0) { this.releaseDrum(0); return; }   // can't stay attached: fall
    d.theta += d.s / R * dt;
    d.v += d.vAxial * dt;
    d.vAxial *= Math.exp(-DRUM.axialDamp * dt);
    this.setDrumPos();
    const ly = L.cy - R * Math.cos(d.theta), x = R * Math.sin(d.theta);
    // Crown: once per loop.
    if (!d.crowned && ly > L.cy + R * 0.7) {
      d.crowned = true; d.loops++;
      this.addTrick(L.trick ?? 'Spin-Cast Loop', L.points ?? DRUM.loopPoints);
      this.gain('spin', 1);
      this.hooks.onStunt?.(L.label ?? 'SPIN-CAST LOOP!', 'drum', d.piece);
    }
    const tap = L.tapOut, wrapped = wrap(d.theta);
    if (tap && d.v >= tap.v0 && d.v <= tap.v1 && L.uCenter + x >= tap.uMin && wrapped > 0 && wrapped < Math.PI * 0.75) {
      // Climbing the east wall into the Tap Out spout: roll straight out onto the catwalk.
      if (d.s > 0 && ly >= tap.y - 0.05) { this.tapOut(); return; }
      // Coming down the open cut from above: there is no wall to ride, so fly.
      if (d.s < 0 && ly >= tap.y - 0.05) { this.releaseDrum(0); return; }
    }
    if (d.v < L.v0 || d.v > L.v1 || d.t > DRUM.maxTime) { this.releaseDrum(0); return; }
    // Back down in the trough after the crown: hand over to normal ground physics.
    if (d.crowned && Math.abs(wrapped) < DRUM.troughExit) { this.landDrum(); return; }
    this.combo.grace = 0;
  }

  /** World velocity of the drum ride: tangent along the ring + axial drift. */
  drumVelocity() {
    const d = this.drum, c = d.s * Math.cos(d.theta);
    return { x: c * d.ax.ux + d.vAxial * d.ax.vx, z: c * d.ax.uz + d.vAxial * d.ax.vz, y: d.s * Math.sin(d.theta) };
  }

  /** Let go of the cylinder with true world velocity (+ an optional push off the wall along its inward normal). */
  releaseDrum(pop = 0) {
    const d = this.drum, vel = this.drumVelocity();
    const nx = -Math.sin(d.theta), ny = Math.cos(d.theta);
    vel.x += nx * pop * d.ax.ux; vel.z += nx * pop * d.ax.uz; vel.y += ny * pop;
    this.drum = null; this.drumCd = DRUM.cooldown; this.noGrindT = 0.2;
    const h = Math.hypot(vel.x, vel.z);
    this.mode = 'ground'; // startAir reads the launch slope from ground state
    if (h > 1e-3) { this.heading = Math.atan2(vel.x, vel.z); }
    this.startAir(vel.y, h, d.piece);
    this.setAirHeading(this.heading);
    if (pop) { this.addTrick('Ollie', 10, 0); this.hooks.onOllie?.(0.5); }
  }

  landDrum() {
    const d = this.drum, vel = this.drumVelocity();
    this.drum = null; this.drumCd = DRUM.cooldown;
    this.mode = 'ground'; this.vy = 0;
    if (Math.hypot(vel.x, vel.z) > 1e-3) this.heading = Math.atan2(vel.x, vel.z);
    this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0);
    // No free energy: the loop hands back at most the entry speed.
    this.speed = Math.min(Math.hypot(vel.x, vel.z), Math.max(d.entrySpeed, d.loop.minSpeed) * DRUM.exitSpeedMult);
    this.pos.y = this.world.heightAt(this.pos.x, this.pos.z, this.pos.y);
  }

  tapOut() {
    const d = this.drum, L = d.loop, tap = L.tapOut;
    const ax = d.ax, speed = Math.min(Math.abs(d.s), Math.max(d.entrySpeed, L.minSpeed) * DRUM.exitSpeedMult);
    const u = Math.max(L.uCenter + L.radius * Math.sin(d.theta), tap.uMin) + 0.25;
    const w = this.world.toWorld(d.piece, u, d.v);
    this.drum = null; this.drumCd = DRUM.cooldown;
    this.mode = 'ground'; this.vy = 0;
    this.pos.set(w.x, (d.piece.y0 ?? 0) + tap.y, w.z);
    this.pos.y = Math.max(this.pos.y, this.world.heightAt(w.x, w.z, this.pos.y));
    this.heading = Math.atan2(ax.ux * speed + ax.vx * d.vAxial, ax.uz * speed + ax.vz * d.vAxial);
    this.bodyYaw = this.heading + (this.fakie ? Math.PI : 0);
    this.speed = Math.hypot(speed, d.vAxial);
    this.addTrick(tap.trick ?? 'Tap Out', tap.points ?? DRUM.tapPoints);
    this.hooks.onStunt?.(tap.label ?? 'TAP OUT!', 'tap', d.piece);
  }

  // ---------------- snapshot for rendering + ghost recording ----------------
  snapshot() {
    let pose = POSE.roll, p1 = 0, p2 = 0, flags = 0;
    let boardYaw = this.boardYaw;
    if (this.mode === 'ground' && this.walking) {
      pose = this.speed > 0.3 ? WALK_POSE.walk : WALK_POSE.idleWalk;
      p1 = Math.min(1, this.speed / WALK.maxSpeed);
    } else if (this.mode === 'ground') {
      pose = this.manual ? POSE.manual : this.charging ? POSE.charge : this.pushing ? POSE.push : POSE.roll;
      if (this.charging) p1 = this.charge / PHYS.chargeTime;
      if (this.manual) { flags |= FLAG.manual; p2 = this.balance.value; }
      else if (this.revert) { pose = POSE.revert; p1 = this.revert.t / REVERT.duration; }
    } else if (this.mode === 'air') {
      flags |= FLAG.airborne;
      if (this.wall) {
        pose = POSE.wallride; flags |= FLAG.wall;
        const w = this.wall;
        p1 = -(Math.sign(w.nx * Math.cos(this.bodyYaw) - w.nz * Math.sin(this.bodyYaw)) || 1);
        p2 = Math.PI / 2;
        boardYaw = 0;
      } else if (this.plant) {
        pose = POSE.plant; flags |= FLAG.wall;
        p1 = this.plant.t / WALL.plantFreeze;
        p2 = -(Math.sign(this.plant.nx * Math.cos(this.bodyYaw) - this.plant.nz * Math.sin(this.bodyYaw)) || 1);
        boardYaw = 0;
      } else if (this.flip) {
        pose = POSE.flip;
        const f = this.flip.t / this.flip.dur;
        if (this.flip.special != null) { pose = POSE.specialFlip; p1 = f; p2 = this.flip.special; flags |= FLAG.special; }
        else {
          p1 = Math.min(1, Math.max(0, f));
          p2 = this.flip.kind;
          boardYaw = this.flip.shove ? Math.PI * p1 * p1 * (3 - 2 * p1) : 0;
        }
      } else if (this.grab) {
        pose = POSE.grab; p1 = this.grab.variant;
        if (this.grab.special != null) { pose = POSE.specialGrab; p1 = this.grab.special; p2 = this.grab.t; flags |= FLAG.special; }
      }
      else if (this.bonelessT > 0) { pose = POSE.grab; p1 = 0; } // Boneless: quick front-foot-off tuck
      else pose = POSE.air;
    } else if (this.mode === 'grind') {
      pose = this.lip ? POSE.lip : POSE.grind;
      flags |= FLAG.grinding;
      p2 = this.balance.value;
      if (this.lip) { flags |= FLAG.lip; p1 = this.lip.variant; }
      else if (this.grind.special != null) { pose = POSE.specialGrind; p1 = this.grind.special; flags |= FLAG.special; }
    } else if (this.mode === 'bail') {
      pose = POSE.bail;
    }
    return { x: this.pos.x, y: this.pos.y + this.walkLift, z: this.pos.z, yaw: this.bodyYaw + this.yawOffset, pose, p1, p2, boardYaw, flags };
  }
}
