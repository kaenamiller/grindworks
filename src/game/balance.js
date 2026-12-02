// THPS-style balance meter for grinds (left/right) and manuals (nose/tail).
// The needle sits on an unstable point: it tips away from center, gets shoved around by an
// irregular drift, and the player counters with the stick. Sensitivity, drift and kicks all ramp
// up the longer the balance is held. Needle past ±1 = bail.
import { BALANCE as B } from '../config.js';

const rand = (a, b) => a + Math.random() * (b - a);

export class Balance {
  constructor() {
    this.active = false;
    this.value = 0;
    this.vel = 0;
    this.T = 0;
  }

  /** t0: seconds of "already held" difficulty to start from (carried over within a combo). */
  start(t0 = 0) {
    this.active = true;
    this.T = t0;
    this.value = rand(-1, 1) * B.startOffset;
    this.vel = 0;
    this.bias = Math.random() < 0.5 ? -1 : 1;   // the edge the drift leans toward
    this.phase = rand(0, 100);
    this.ph = [rand(0, 6.28), rand(0, 6.28), rand(0, 6.28)];
    this.kickT = rand(0.6, 1.2);
    this.flipT = rand(2, 4);
  }

  stop() { this.active = false; this.value = 0; this.vel = 0; }

  sens() { return Math.min(B.sensMax, 1 + B.sensRamp * this.T); }

  /**
   * axis: stick input along the meter (-1..1), pushes the needle that way. Returns true on bail.
   * assist (Cruise controls): the stick is ignored, a steady hand holds the needle, and it can't bail.
   */
  update(dt, axis, difficulty = 1, assist = false) {
    if (!this.active) return false;
    if (assist) axis = Math.max(-1, Math.min(1, -(this.value * 2.5 + this.vel * 0.8)));
    const strength = Number.isFinite(difficulty) && difficulty > 0 ? difficulty : 1;
    this.T += dt;
    const s = this.sens();
    const k = (s - 1) / (B.sensMax - 1); // 0 → 1 as it gets harder

    // irregular drift: layered sines that speed up, plus a bias toward one edge that sometimes swaps
    this.phase += dt * (1 + 1.4 * k);
    const p = this.phase, ph = this.ph;
    const wobble = Math.sin(p * 1.3 + ph[0]) * 0.55 + Math.sin(p * 2.9 + ph[1]) * 0.3 + Math.sin(p * 6.1 + ph[2]) * 0.2 * (0.4 + k);
    this.flipT -= dt;
    if (this.flipT <= 0) {
      if (Math.random() < 0.3 + 0.4 * k) this.bias = -this.bias;
      this.flipT = rand(1.2, 3.5) * (1 - 0.5 * k);
    }
    const drift = strength * B.drift * (1 + B.driftRamp * this.T) * (wobble + this.bias * B.biasAmt);

    // random kicks, more often and harder as it gets erratic
    this.kickT -= dt;
    if (this.kickT <= 0) {
      const dir = Math.random() < 0.65 ? this.bias : -this.bias;
      this.vel += strength * dir * B.kick * rand(0.5, 1) * Math.sqrt(s);
      this.kickT = rand(0.6, 1.4) * (B.kickEvery[0] + (B.kickEvery[1] - B.kickEvery[0]) * k);
    }

    // unstable equilibrium + drift + player correction (twitchier at high sensitivity) - damping
    const acc = strength * B.tip * s * this.value + drift + B.control * (0.6 + 0.4 * s) * axis - B.damping * this.vel;
    this.vel += acc * dt;
    this.value += this.vel * dt;
    if (assist) {
      if (Math.abs(this.value) > 0.6) { this.value = Math.sign(this.value) * 0.6; this.vel *= -0.3; }
      return false;
    }
    return Math.abs(this.value) >= 1;
  }
}
