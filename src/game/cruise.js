// Cruise controls: a one-button scheme for beginners, kids, and touchscreens.
//
// Steer with the stick and press JUMP. Everything else happens for you:
//   - Holding the stick rolls you forward (pull it back to brake).
//   - In the air the skater grabs on their own. Tap JUMP mid-air to throw a flip (each tap chains another).
//   - Rails catch you when you come down near one (only a rail right overhead catches you on the way up), and
//     balance holds itself. No lip stalls: quarterpipes are for air. Steer while jumping off a rail to hop
//     off that side (see CRUISE_GRIND in skater.js).
//   - Swipe the jump side for a manual (down = manual, up = nose manual). Manual-runway machines start
//     one automatically, and flip-gated machines get an automatic flip, so no machine is ever locked out.
//   - Specials fire on their own while the meter is lit, and vert landings revert automatically.
//
// CruiseInput wraps the real Input and rewrites what the skater reads. The skater doesn't know which scheme
// is running beyond `skater.assist`, which balance, ollie pop and specials check directly.

import { depositTrickOf } from './machines.js';

const FLIP_CYCLE = ['n', 'l', 'r', 'd', 'u'];   // Kickflip, Heelflip, Varial, Shove-It, Impossible
const AIR_DIRS = ['n', 'u', 'd', 'l', 'r'];
const T = {
  grabStart: 0.15,    // seconds of air before the auto-grab
  grabNeed: 0.45,     // time-to-land needed to start a grab
  grabLetGo: 0.12,    // let go this close to the ground
  flipNeed: 0.3,      // time-to-land needed to throw a flip (startFlip paces it to fit)
  jumpBuffer: 0.22,   // a tap this close to landing is a re-jump, not a flip
  runwayLook: 1.2,    // metres ahead checked for a manual runway
};

export const CONTROL_SCHEMES = ['auto', 'cruise', 'pro'];

export class CruiseInput {
  /** @param {import('../input.js').Input} input */
  constructor(input) {
    this.raw = input;
    this.skater = null;
    this.world = null;
    this.wasAir = false;
    this.airT = 0;
    this.airDir = 'n';
    this.flipQueue = 0;
    this.flipIdx = 0;
    this.grabbing = false;
    this.swallow = false;      // a mid-air tap became a flip: hide that press/hold from the ollie
    this._flip = false;        // press Flip this frame
    this._flipDir = 'n';
    this._ollie = false;       // pass this frame's ollie press through (coyote / re-jump buffer)
    this._manual = false;      // auto-manual on a runway this frame
  }

  /** Read once per frame, before skater.update. Returns the input the skater should see. */
  frame(dt, skater, world) {
    this.skater = skater;
    this.world = world;
    const sk = skater, raw = this.raw;
    const air = sk.mode === 'air';
    this._flip = this._ollie = this._manual = false;

    if (!raw.held('ollie')) this.swallow = false;
    if (air && !this.wasAir) {
      this.airT = 0;
      this.flipQueue = 0;
      this.grabbing = false;
      this.airDir = AIR_DIRS[Math.floor(Math.random() * AIR_DIRS.length)];
    }
    this.wasAir = air;

    if (air) {
      this.airT += dt;
      const left = sk.predictedLanding?.t ?? Infinity;
      if (raw.pressed('ollie')) {
        if (sk.coyoteT > 0 || sk.wall || sk.plant || left < T.jumpBuffer) this._ollie = true;
        else { this.flipQueue = Math.min(3, this.flipQueue + 1); this.swallow = true; }
      }
      // flip-gated machine under us: make sure a flip happens this air
      if (!sk.airFlipped && !sk.flip && this.flipQueue === 0 && left > T.flipNeed + 0.1 && this.gateAhead('flip')) this.flipQueue = 1;
      if (left < T.flipNeed) this.flipQueue = 0;
      if (this.flipQueue > 0 && !sk.flip) {
        if (sk.grab) this.grabbing = false;   // let go first; the flip starts next frame
        else {
          this._flip = true;
          this._flipDir = FLIP_CYCLE[this.flipIdx++ % FLIP_CYCLE.length];
          this.flipQueue--;
        }
      }
      if (!this.grabbing && !sk.flip && this.flipQueue === 0 && this.airT > T.grabStart && left > T.grabNeed) this.grabbing = true;
      if (this.grabbing && (left < T.grabLetGo || sk.flip || this.flipQueue > 0)) this.grabbing = false;
    } else {
      this.grabbing = false;
      this.flipQueue = 0;
      if (sk.mode === 'ground' && !sk.manual && !sk.walking && !sk.revert && sk.speed > 2 && this.gateAhead('manual')) this._manual = true;
    }
    return this;
  }

  /** A machine whose deposit needs `trick` at (or just ahead of) the skater. */
  gateAhead(trick) {
    const sk = this.skater, w = this.world;
    if (!w?.machinesAt) return false;
    const a = sk.airHeading ?? sk.heading;
    const look = trick === 'manual' ? T.runwayLook : Math.min(3, sk.speed * 0.25);
    for (const d of [0, look]) {
      const x = sk.pos.x + Math.sin(a) * d, z = sk.pos.z + Math.cos(a) * d;
      for (const p of w.machinesAt(x, sk.pos.y, z)) {
        if (depositTrickOf(p.machine?.kind ?? p.def?.machine) === trick) return true;
      }
    }
    return false;
  }

  // ---- the Input surface the skater reads ----

  pressed(action) {
    const sk = this.skater, raw = this.raw;
    switch (action) {
      case 'ollie': return sk?.mode === 'air' ? this._ollie : (!this.swallow && raw.pressed('ollie'));
      case 'flip': return this._flip || raw.pressed('flip');
      case 'grab': return raw.pressed('grab');
      case 'manual': return this._manual || raw.pressed('manual');
      case 'grind': case 'revert': case 'rotCamL': case 'rotCamR': case 'spinL': case 'spinR': return false;
      default: return raw.pressed(action);
    }
  }

  held(action) {
    const sk = this.skater, raw = this.raw;
    switch (action) {
      case 'ollie': return !this.swallow && raw.held('ollie');
      case 'grab': return this.grabbing || raw.held('grab');
      case 'grind': return sk?.mode === 'air' || sk?.mode === 'grind';
      case 'rotCamL': case 'rotCamR': case 'spinL': case 'spinR': return false;
      default: return raw.held(action);
    }
  }

  stick() {
    const sk = this.skater, s = this.raw.stick();
    if (sk?.mode === 'air') return { x: 0, y: 0 };   // no accidental spins into a sideways landing
    // Holding the stick at all rolls you forward; only a clear pull back brakes.
    const touching = !!this.raw._vStick?.active;   // a thumb resting on the touch stick counts
    if (sk?.mode === 'ground' && !sk.walking && !sk.manual && (touching || Math.hypot(s.x, s.y) > 0.15) && s.y > -0.45) return { x: s.x, y: 1 };
    return s;
  }

  dirName() {
    if (this._flip) return this._flipDir;
    const swipe = this.raw.swipeDir?.();
    if (swipe) return swipe;
    if (this.skater?.mode === 'air') return this.airDir;
    return 'n';
  }

  rightStick() { return this.raw.rightStick(); }
  manualTap() { return this.raw.manualTap(); }
  manualDir() { return this.raw.manualDir(); }
  manualBuffered(w) { return this.raw.manualBuffered(w); }
  consumeManualTap() { this.raw.consumeManualTap(); }
  doubleTap() { return false; }
  sinceTap(a) { return this.raw.sinceTap(a); }
  takeSpecialGesture() { return null; }
  get now() { return this.raw.now; }
  get lastDevice() { return this.raw.lastDevice; }
}
