// Unified keyboard + gamepad input. Actions expose held / pressed (edge) state per frame.
// Gamepad uses the W3C "standard" mapping (Xbox / PlayStation layouts).

import { MANUAL_TAP, GRIND_SWITCH, BONELESS } from './config.js';

const KEYMAP = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  ollie: ['Space'],
  flip: ['KeyJ'],
  grab: ['KeyK'],
  grind: ['KeyL'],
  manual: ['ShiftLeft', 'ShiftRight', 'KeyI'],
  revert: ['KeyO'],  // switch stance · Revert on a vert landing (pad LT/RT)
  record: ['KeyR'],
  cancel: ['Backspace', 'KeyC'],
  mode: ['Tab'],
  rotate: ['KeyR'],
  rotCamL: ['KeyQ'],
  rotCamR: ['KeyE'],
  del: ['KeyX', 'Delete'],
  menu: ['Escape'],
  help: ['KeyH'],
  respawn: ['KeyT'],
  shop: ['KeyG'],
  goals: ['Backquote'],
  rewind: ['KeyZ'],  // 1.5s VHS rewind while recording
  rush: ['KeyF'],    // skate: trigger banked Freight Rush · build: filter Stash Crate
  undo: ['KeyU'],    // build mode undo
  dismount: ['KeyV'], // THUG: hop off the board into Walk / Caveman mode (press again to hop back on)
  nollie: ['KeyN'],   // toggle Nollie / Fakie stance
  spinL: ['KeyQ'],    // dedicated air-spin left (without drifting flight vector)
  spinR: ['KeyE'],    // dedicated air-spin right (without drifting flight vector)
};

// standard mapping indices
const PAD = {
  ollie: [0],      // A / Cross
  grab: [1],       // B / Circle
  flip: [2],       // X / Square
  grind: [3],      // Y / Triangle
  revert: [6, 7],  // LT / RT
  mode: [8],       // Back / Select / Share
  rotate: [3],
  rotCamL: [4],    // LB
  rotCamR: [5],
  spinL: [4],      // LB (air-spin)
  spinR: [5],      // RB (air-spin)
  del: [1],
  menu: [9, 16],   // Start / Options (plus Guide fallback)
  factory: [11], // RS click (LS + RS is reserved for recording)
  rewind: [4],     // LB while recording
  rush: [10],      // left-stick click in skate mode
};
// Chords: all listed buttons must be down. THPS4/THUG layout recap:
//   A Ollie, X Flip, B Grab, Y Grind, LT/RT switch stance (Revert on a vert landing),
//   stick Up-Down Manual / Down-Up Nose Manual, LB/RB camera + spin, Start pause menu,
//   LS + RS together = Record Ghost, LB + RB together = dismount (Walk / Caveman).
// Recording (handled in main): tap LB = 1.5s rewind, hold LB ~1s = cancel take.
const PAD_CHORDS = {
  dismount: [[4, 5]],
  record: [[10, 11]],
  nollie: [[6, 7]],
};
export const BINDINGS = { KEYMAP, PAD, PAD_CHORDS };

export class Input {
  constructor() {
    this.keys = new Set();
    this.prevKeys = new Set();
    this.pressedKeys = new Set();
    this.pad = null;
    this.padButtons = [];
    this.prevPadButtons = [];
    this.axes = [0, 0, 0, 0];
    this.prevAxes = [0, 0, 0, 0];
    this.prevTrig = [0, 0];
    this._mouseAt = -Infinity;
    this.lastDevice = 'keyboard';
    this.enabled = true;
    this.now = 0;
    // stick-y tap tracking for Up-Down / Down-Up manuals
    this._yState = 0;            // -1 down, 0 neutral, 1 up
    this._lastTap = { dir: 0, t: -Infinity };
    this._manualEvent = null;    // { kind: 'manual'|'nose', t }
    this._manualFrame = null;
    this._upPressT = -Infinity;  // last Up press (Boneless double-tap)
    this._upDouble = -Infinity;  // time of the last Up-Up double-tap
    this._bonelessUntil = -Infinity; // armed (Ollie held) until this time
    this._lastMouse = null;
    this._lastPress = {};        // action -> time of its last press (double-tap tracking)
    this._doubleFrame = new Set();
    this._suppress = new Set();
    // Virtual controls (touch). The touch UI queues these between frames; poll() samples them.
    this._vHeld = new Set();
    this._vPressQ = [];
    this._vFramePress = new Set();
    this._vStick = { x: 0, y: 0, active: false }; // x right+, y up+
    this._vLook = 0;             // pixels of camera drag waiting to be consumed
    this._vDir = null;           // { dir, until } overrides dirName() for a trick gesture
    this._vSpecial = null;       // direction of an armed special, consumed once
    this._vSpecialArmed = 0;     // expiry time (seconds) while the bolt is lit
    this._touchStamp = -Infinity; // last real touch, so the compatibility mouse events it spawns don't count
    const mq = (q) => typeof matchMedia === 'function' && matchMedia(q).matches;
    if (mq('(pointer: coarse)') || (mq('(hover: none)') && (navigator.maxTouchPoints || 0) > 0)) this.lastDevice = 'touch';
    const noteTouch = (e) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      this._touchStamp = performance.now();
      this.lastDevice = 'touch';
    };
    window.addEventListener('pointerdown', noteTouch, true);
    window.addEventListener('pointermove', noteTouch, true);
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressedKeys.add(e.code);
      this.keys.add(e.code);
      this.lastDevice = 'keyboard';
      this._mouseAt = performance.now();
    });
    window.addEventListener('mousedown', (e) => { if (!this.fromTouch(e)) { this.lastDevice = 'keyboard'; this._mouseAt = performance.now(); } });
    window.addEventListener('wheel', (e) => { if (!this.fromTouch(e)) { this.lastDevice = 'keyboard'; this._mouseAt = performance.now(); } }, { passive: true });
    window.addEventListener('mousemove', (e) => {
      if (this.fromTouch(e)) return;
      const m = this._lastMouse, x = e.clientX, y = e.clientY;
      if (!m) { this._lastMouse = { x, y }; return; }
      if (Math.hypot(x - m.x, y - m.y) > 3 || Math.hypot(e.movementX || 0, e.movementY || 0) > 3) {
        this.lastDevice = 'keyboard';
        this._mouseAt = performance.now();
        m.x = x; m.y = y;
      }
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); });
    window.addEventListener('gamepadconnected', (e) => { this.onPad?.(e.gamepad); });
  }

  /** True for a real touch, or for the mouse event a browser synthesizes from one. */
  fromTouch(e) {
    if (e?.pointerType === 'touch' || e?.pointerType === 'pen') return true;
    if (e?.sourceCapabilities?.firesTouchEvents) return true;
    return performance.now() - this._touchStamp < 800;
  }

  changeMode(mode) {
    // Do not carry crew or placement taps into a skate trick on the first frame back.
    this._manualEvent = this._manualFrame = null;
    this._lastTap = { dir: 0, t: -Infinity };
    this._upPressT = this._upDouble = this._bonelessUntil = -Infinity;
    this._lastPress = {};
    this._doubleFrame.clear();
    this.factory = mode === 'factory';
    this.waitForDpad = this.padButtons.slice(12, 16).some(Boolean);
    if (this.waitForDpad) this.axes[0] = this.axes[1] = 0;
    for (const action of ['ollie', 'grab', 'flip', 'grind', 'rotate', 'record', 'spinL', 'spinR', 'rewind', 'rush', 'dismount']) {
      if (this._rawHeld(action) || this.pressed(action)) this.suppress(action);
    }
  }

  /** Call once per frame before reading. */
  poll() {
    this.framePressed = this.pressedKeys;
    this.pressedKeys = new Set();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.pad = null;
    for (const p of pads) if (p && p.connected) { this.pad = p; break; }
    this.prevPadButtons = this.padButtons;
    if (this.pad) {
      this.padButtons = this.pad.buttons.map((b, i) => {
        if (i === 6 || i === 7) return this.prevPadButtons[i] ? b.value >= 0.25 : b.value > 0.5;
        return b.pressed || b.value > 0.5;
      });
      const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
      const rawAxes = [this.pad.axes[0] || 0, this.pad.axes[1] || 0, this.pad.axes[2] || 0, this.pad.axes[3] || 0];
      this.axes = rawAxes.map(dz);
      // d-pad as stick fallback
      const b = this.padButtons;
      if (!b[12] && !b[13] && !b[14] && !b[15]) this.waitForDpad = false;
      if (!this.factory && !this.waitForDpad) {
        if (b[12]) this.axes[1] = -1;
        if (b[13]) this.axes[1] = 1;
        if (b[14]) this.axes[0] = -1;
        if (b[15]) this.axes[0] = 1;
      }
      // Switch to gamepad only on deliberate input (fresh button press, or strong/changing stick or trigger pull)
      // so resting analog stick drift never steals focus back from mouse/keyboard.
      const t6 = this.pad.buttons[6]?.value ?? 0, t7 = this.pad.buttons[7]?.value ?? 0;
      const btnPress = this.padButtons.some((x, i) => x && !this.prevPadButtons[i]);
      const quietMouse = performance.now() - this._mouseAt > 350;
      const stickIntent = rawAxes.some((a, i) => (Math.abs(a) > 0.35 && Math.abs(a - (this.prevAxes[i] || 0)) > 0.06) || (quietMouse && Math.abs(a) > 0.55));
      const trigIntent = (t6 > 0.35 && t6 - this.prevTrig[0] > 0.05) || (t7 > 0.35 && t7 - this.prevTrig[1] > 0.05);
      if (btnPress || stickIntent || trigIntent) this.lastDevice = 'gamepad';
      this.prevAxes = rawAxes;
      this.prevTrig = [t6, t7];
    } else {
      this.padButtons = [];
      this.axes = [0, 0, 0, 0];
      this.prevAxes = [0, 0, 0, 0];
      this.prevTrig = [0, 0];
    }
    this._vFramePress = new Set(this._vPressQ);
    this._vPressQ = [];
    if (this._vStick.active || this._vHeld.size || this._vFramePress.size) this.lastDevice = 'touch';
    const prevY = this._yState;
    this._detectManualTap();
    this._detectUpDoubleTap(prevY);
    this._detectDoubleTaps();
    // release only once the key is up AND its press has been swallowed (a tap can go down+up inside one frame)
    for (const a of [...this._suppress]) {
      const tapped = KEYMAP[a]?.some((k) => this.framePressed?.has(k)) || PAD[a]?.some((i) => this.padButtons[i] && !this.prevPadButtons[i]);
      if (!this._rawHeld(a) && !tapped) this._suppress.delete(a);
    }
  }

  /** Up-Down / Down-Up tap detection on the vertical stick (keys, d-pad, analog). */
  _detectManualTap() {
    const now = performance.now() / 1000;
    this.now = now;
    this._manualFrame = null;
    if (!this.enabled) { this._yState = 0; return; }
    const y = this.stick().y;
    const st = y > MANUAL_TAP.threshold ? 1 : y < -MANUAL_TAP.threshold ? -1 : 0;
    if (st !== 0 && st !== this._yState) {
      const prev = this._lastTap;
      if (prev.dir !== 0 && prev.dir !== st && now - prev.t <= MANUAL_TAP.window) {
        // Up then Down = manual, Down then Up = nose manual
        const kind = st === -1 ? 'manual' : 'nose';
        this._manualEvent = { kind, t: now };
        this._manualFrame = kind;
        this._lastTap = { dir: 0, t: -Infinity };
      } else this._lastTap = { dir: st, t: now };
    }
    this._yState = st;
  }

  /**
   * Boneless: Up, release, Up again within BONELESS.tapWindow (press-to-press, so holding W to push and
   * re-pressing never counts). Arms only with Ollie held (or pressed a beat later) and stays armed for
   * BONELESS.armWindow. Up-Up is not a manual gesture; the following Down won't read as Up-Down either.
   */
  _detectUpDoubleTap(prevY) {
    if (!this.enabled) { this._upPressT = this._upDouble = this._bonelessUntil = -Infinity; return; }
    const now = this.now;
    if (this._yState === 1 && prevY !== 1) {
      if (now - this._upPressT <= BONELESS.tapWindow) {
        this._upDouble = now;
        this._upPressT = -Infinity;
        if (this._lastTap.dir === 1) this._lastTap = { dir: 0, t: -Infinity };
      } else this._upPressT = now;
    }
    // Ollie held at the double-tap, or pressed just after it
    if (this.held('ollie') && now - this._upDouble <= BONELESS.ollieGrace) {
      this._bonelessUntil = this._upDouble + BONELESS.armWindow;
      this._upDouble = -Infinity;
    }
    if (!this.held('ollie') && now > this._bonelessUntil) this._bonelessUntil = -Infinity;
  }

  /** True while a Boneless double-tap is armed (Ollie held, inside the arm window). */
  bonelessReady() { return this.now <= this._bonelessUntil; }

  /** Read and clear the armed Boneless. Call on the Ollie release. */
  consumeBoneless() {
    const ok = this.bonelessReady();
    this._bonelessUntil = -Infinity;
    return ok;
  }

  /** Double-tap tracking for the trick buttons (Flip / Grab / Grind). */
  _detectDoubleTaps() {
    this._doubleFrame.clear();
    for (const a of ['flip', 'grab', 'grind']) {
      if (!this.pressed(a)) continue;
      const last = this._lastPress[a] ?? -Infinity;
      if (this.now - last <= GRIND_SWITCH.window) { this._doubleFrame.add(a); this._lastPress[a] = -Infinity; }
      else this._lastPress[a] = this.now;
    }
  }

  /** True on the frame `action` was pressed a second time within the double-tap window. */
  doubleTap(action) { return this._doubleFrame.has(action); }

  /** Seconds since `action` was last tapped as a first tap (Infinity if none / already doubled). */
  sinceTap(action) { return this.now - (this._lastPress[action] ?? -Infinity); }

  /** True on the frame an Up-Down / Down-Up was completed. */
  manualTap() { return this._manualFrame !== null; }

  /** 'manual' (Up-Down) | 'nose' (Down-Up) on the frame it fired, else null. */
  manualDir() { return this._manualFrame; }

  /** Last tap kind still inside the air-landing buffer window (default 0.35s), else null. */
  manualBuffered(window = MANUAL_TAP.airBuffer) {
    const e = this._manualEvent;
    return e && this.now - e.t <= window ? e.kind : null;
  }

  /** Forget the buffered tap once it has been consumed. */
  consumeManualTap() { this._manualEvent = null; }

  _chord(action, edge) {
    const chords = PAD_CHORDS[action];
    if (!chords) return false;
    return chords.some((c) => c.every((i) => this.padButtons[i]) &&
      (!edge || c.some((i) => !this.prevPadButtons[i])));
  }

  /** Swallow these actions until each is released (overlay close must not leak into skate). */
  suppress(actions) {
    const list = Array.isArray(actions) ? actions : [actions];
    for (const a of list) if (a) this._suppress.add(a);
  }

  _rawHeld(action) {
    if (this._vHeld.has(action)) return true;
    if (KEYMAP[action]?.some((k) => this.keys.has(k))) return true;
    if (PAD[action]?.some((i) => this.padButtons[i])) return true;
    return this._chord(action, false);
  }

  held(action) {
    if (!this.enabled) return false;
    if (this._suppress.has(action)) return false;
    if (this._vHeld.has(action)) return true;
    if (KEYMAP[action]?.some((k) => this.keys.has(k))) return true;
    if (PAD[action]?.some((i) => this.padButtons[i])) return true;
    return this._chord(action, false);
  }

  pressed(action) {
    if (!this.enabled) return false;
    if (this._suppress.has(action)) return false;
    if (this._vFramePress.has(action)) return true;
    if (KEYMAP[action]?.some((k) => this.framePressed?.has(k))) return true;
    if (PAD[action]?.some((i) => this.padButtons[i] && !this.prevPadButtons[i])) return true;
    return this._chord(action, true);
  }

  /** Left stick / WASD as a vector. x: right+, y: up+ */
  stick() {
    let x = 0, y = 0;
    if (this._vStick.active) return { x: this._vStick.x, y: this._vStick.y };
    if (this.held('left')) x -= 1;
    if (this.held('right')) x += 1;
    if (this.held('up')) y += 1;
    if (this.held('down')) y -= 1;
    if (this.axes[0] || this.axes[1]) { x = this.axes[0]; y = -this.axes[1]; }
    return { x, y };
  }

  rightStick() { return { x: this.axes[2], y: -this.axes[3] }; }

  /** Directional modifier for trick variants. A touch swipe overrides the stick for a moment. */
  dirName() {
    const d = this._vDir;
    if (d && performance.now() / 1000 <= d.until) return d.dir;
    const s = this.stick();
    if (Math.abs(s.x) < 0.4 && Math.abs(s.y) < 0.4) return 'n';
    if (Math.abs(s.y) >= Math.abs(s.x)) return s.y > 0 ? 'u' : 'd';
    return s.x > 0 ? 'r' : 'l';
  }

  /** The live touch-swipe direction (n/u/d/l/r), or null once it has expired. */
  swipeDir() {
    const d = this._vDir;
    return d && performance.now() / 1000 <= d.until ? d.dir : null;
  }

  /** Touch UI: analog stick. x right+, y up+. `active` holds the override even inside the deadzone. */
  setStick(x, y, active) {
    this._vStick.x = x;
    this._vStick.y = y;
    this._vStick.active = !!active;
    if (active) this.lastDevice = 'touch';
  }

  /** Hold a virtual button (ollie charge, grab, grind, spin). Press edge fires once on the way down. */
  virtualDown(action) {
    if (!this._vHeld.has(action)) this._vPressQ.push(action);
    this._vHeld.add(action);
    this.lastDevice = 'touch';
  }

  virtualUp(action) { this._vHeld.delete(action); }

  /** One-frame press with no hold (menu, record, revert, manual). */
  virtualPulse(action) {
    this._vPressQ.push(action);
    this.lastDevice = 'touch';
  }

  /** Trick-button swipe. dir is n/u/d/l/r and wins over the stick until it expires. */
  setDir(dir, seconds = 0.16) {
    this._vDir = { dir, until: performance.now() / 1000 + seconds };
  }

  /** Light the bolt. The next Flip / Grab / Grind gesture becomes the special. */
  armSpecial(seconds = 2.5) {
    this._vSpecialArmed = performance.now() / 1000 + seconds;
    this.lastDevice = 'touch';
  }

  specialArmed() { return this._vSpecialArmed > performance.now() / 1000; }

  disarmSpecial() { this._vSpecialArmed = 0; }

  queueSpecial(dir) {
    if (!this.specialArmed()) return false;
    this._vSpecialArmed = 0;
    this._vSpecial = dir;
    return true;
  }

  /** Direction of a touch special, or null. One read per gesture. */
  takeSpecialGesture() {
    const d = this._vSpecial;
    this._vSpecial = null;
    return d;
  }

  /** Horizontal camera drag, in pixels. Consumed by the chase cam. */
  addLookDelta(px) { this._vLook += px; }

  consumeLookDelta() {
    const d = this._vLook;
    this._vLook = 0;
    return d;
  }
}
