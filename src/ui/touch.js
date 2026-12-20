// On-screen controls for phones and tablets.
//
// Two layouts, picked by the control scheme (main.js isCruise()):
//   CRUISE (default on touch): the left half is a floating stick (hold to roll, steer, pull back to brake) and the
//     right half is one big JUMP surface. Tap = jump (in the air: a flip), hold = charged ollie,
//     swipe down = manual, swipe up = nose manual. Everything else is automatic (see game/cruise.js).
//   PRO: the same stick and JUMP surface (swipes still manual), plus FLIP / GRAB / GRIND buttons that you can swipe
//     to aim a variant. When the special meter is lit, the bolt arms the next trick as the special.
// Pause, Retry, Build and Record sit in the top-left corner; Rush, Walk and Bag live in the pause menu.

const SWIPE = 26;         // px before a drag locks a direction
const JUMP_HOLD = 120;    // ms a still finger waits before the jump becomes a charged hold
const HOLD_RESOLVE = 130; // ms a still finger waits before a grab/grind starts neutral
const STICK_R = 54;
const TIP_KEY = 'gw-cruise-tips';

/** Screen swipe → trick direction. Up is u, matching the stick. */
export function trickDir(dx, dy, threshold = SWIPE) {
  if (dx * dx + dy * dy < threshold * threshold) return 'n';
  if (Math.abs(dy) >= Math.abs(dx)) return dy < 0 ? 'u' : 'd';
  return dx > 0 ? 'r' : 'l';
}

// Mirrors the neutral/directional names in skater.js, shortened to fit a thumb button.
const NAMES = {
  flip: { n: 'Kickflip', u: 'Impossible', d: 'Shove-It', l: 'Heelflip', r: 'Varial' },
  grab: { n: 'Indy', u: 'Nosegrab', d: 'Tailgrab', l: 'Melon', r: 'Method' },
  grind: { n: '50-50', u: 'Nosegrind', d: '5-0', l: 'Boardslide', r: 'Lipslide' },
};

const ROSE = (kind) => {
  const n = NAMES[kind];
  return `<span class="t-rose" aria-hidden="true">
    <i data-dir="u">${n.u}</i><i data-dir="d">${n.d}</i><i data-dir="l">${n.l}</i><i data-dir="r">${n.r}</i><i data-dir="n">${n.n}</i>
  </span>`;
};

const btn = (attrs, label, rose = '') =>
  `<button type="button" class="t-btn" ${attrs}>${rose}<span>${label}</span></button>`;

export class TouchControls {
  /** @param {import('../input.js').Input} input */
  constructor(input) {
    this.input = input;
    this.gesture = null;   // FLIP / GRAB / GRIND swipe-to-aim (Pro)
    this.jump = null;      // the JUMP surface: { id, x, y, state: 'pending' | 'hold' | 'swipe' }
    this.stickId = null;
    this.lookId = null;
    this.lookX = 0;
    this._timer = 0;
    this._jumpTimer = 0;
    this._flashT = 0;
    this._wasManual = false;
    try { this.tips = Number(localStorage.getItem(TIP_KEY)) || 0; } catch { this.tips = 0; }
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="t-top">
        ${btn('data-pulse="menu" aria-label="Pause"', 'II')}
        ${btn('data-pulse="respawn" aria-label="Retry"', '↺')}
        ${btn('data-pulse="mode"', 'BUILD')}
        ${btn('data-pulse="record" data-role="rec"', 'REC')}
      </div>
      <div class="t-stick-zone" data-zone="stick">
        <div class="t-base" hidden><div class="t-knob"></div></div>
      </div>
      <div class="t-jump-zone" data-zone="jump">
        <div class="t-jump"><span class="t-jump-label">JUMP</span><span class="t-jump-sub">swipe ↓ manual</span></div>
      </div>
      <div class="t-pro">
        ${btn('data-gesture="grind"', 'GRIND', ROSE('grind'))}
        ${btn('data-gesture="flip"', 'FLIP', ROSE('flip'))}
        ${btn('data-gesture="grab"', 'GRAB', ROSE('grab'))}
        ${btn('data-special="1" data-role="special" hidden', '⚡')}
      </div>
      <p class="t-tip" hidden></p>
      <div class="t-build" hidden>
        <p class="t-legend">Drag to pan · pinch to zoom · tap to place</p>
        <div class="t-util">
          ${btn('data-pulse="menu"', 'PAUSE')}
          ${btn('data-pulse="rotate"', '↻ ROTATE')}
          ${btn('data-pulse="rotCamL"', '↺ TURN')}
          ${btn('data-pulse="rotCamR"', 'TURN ↻')}
          ${btn('data-cancel-rail="1" data-role="cancel-rail" hidden', '✕ RAIL')}
          ${btn('data-pulse="undo"', 'UNDO')}
          ${btn('data-pulse="mode"', 'SKATE')}
        </div>
      </div>`;
    document.body.appendChild(this.root);
    const q = (s) => this.root.querySelector(s);
    this.base = q('.t-base');
    this.knob = q('.t-knob');
    this.zone = q('.t-stick-zone');
    this.jumpZone = q('.t-jump-zone');
    this.jumpEl = q('.t-jump');
    this.jumpLabel = q('.t-jump-label');
    this.top = q('.t-top');
    this.pro = q('.t-pro');
    this.tip = q('.t-tip');
    this.buildBar = q('.t-build');
    this.buildLegend = q('.t-legend');
    this.cancelRailBtn = q('[data-role="cancel-rail"]');
    this.specialBtn = q('[data-role="special"]');
    this.recBtn = q('[data-role="rec"]');

    this.zone.addEventListener('pointerdown', (e) => this._stickDown(e));
    this.jumpZone.addEventListener('pointerdown', (e) => this._jumpDown(e));
    this.root.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointerdown', (e) => this._lookStart(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e));
    window.addEventListener('blur', () => this._releaseAll());
  }

  update(game) {
    this.game = game;
    const play = !!(game?.started && !game.paused && !game.broadcast?.active && !game.modalOpen?.()
      && !game.hud?.shopOpen && !game.hud?.bookOpen && !game.hud?.ghostMgrOpen);
    const show = play && this.input.lastDevice === 'touch';
    if (this.root.hidden !== !show) {
      this.root.hidden = !show;
      if (!show) this._releaseAll();
    }
    if (!show) return;
    const build = game.mode === 'build';
    const cruise = !!game.isCruise?.();
    this.root.classList.toggle('is-cruise', cruise);
    this.root.classList.toggle('is-pro', !cruise);
    document.body.classList.toggle('touch-cruise', cruise);
    for (const el of [this.zone, this.jumpZone, this.top]) el.hidden = build;
    this.pro.hidden = build || cruise;
    this.buildBar.hidden = !build;
    if (build && this.buildLegend) {
      const b = game.build;
      const pending = !!b?.touchRailPending;
      if (this.cancelRailBtn) this.cancelRailBtn.hidden = !pending;
      const msg = pending
        ? 'Rail start set — drag to pan · tap end point'
        : b?.tool === 'rail'
          ? 'Drag to pan · pinch to zoom · tap start & end to lay rail'
          : b?.tool === 'delete'
            ? 'Drag to pan · pinch to zoom · tap a piece to delete'
            : 'Drag to pan · pinch to zoom · tap to place';
      if (this.buildLegend.textContent !== msg) this.buildLegend.textContent = msg;
    }
    if (!build) {
      const w = this.top.offsetWidth;
      if (w && w !== this._topW) { this._topW = w; document.body.style.setProperty('--top-w', `${w + 10}px`); }
    }
    const recording = !!game.recorder?.active;
    this.recBtn.textContent = recording ? '■ STOP' : 'REC';
    this.recBtn.classList.toggle('is-rec', recording);

    const ready = !!game.skater?.special?.ready;
    const armed = this.input.specialArmed();
    this.specialBtn.hidden = cruise || (!ready && !armed);
    this.specialBtn.classList.toggle('is-armed', armed);
    this.specialBtn.classList.toggle('is-ready', ready && !armed);
    this.pro.classList.toggle('is-armed', armed);

    // Coaching: a couple of lines for new Cruise players, then the swipe hint when a runway auto-starts a manual.
    const sk = game.skater;
    const manual = !!sk?.manual;
    if (cruise && manual && !this._wasManual && this.tips < 8) this._showTip('Swipe ↓ on the right side to manual anywhere', 3);
    this._wasManual = manual;
    if (cruise && this.tips < 3 && !this._tipUntil && !build) this._showTip('Hold left to roll · tap right to jump · tap again in the air to flip', 6);
    const now = performance.now() / 1000;
    if (this._tipUntil && now > this._tipUntil) { this.tip.hidden = true; this._tipUntil = 0; }
    if (this._flashT && now > this._flashT) { this.jumpLabel.textContent = 'JUMP'; this._flashT = 0; }
  }

  _showTip(text, seconds) {
    this.tip.textContent = text;
    this.tip.hidden = false;
    this._tipUntil = performance.now() / 1000 + seconds;
    this.tips++;
    try { localStorage.setItem(TIP_KEY, String(this.tips)); } catch { /* private mode */ }
  }

  _down(e) {
    const b = e.target.closest?.('.t-btn');
    if (!b || !this.root.contains(b)) return;
    e.preventDefault();
    e.stopPropagation();
    this.input.lastDevice = 'touch';
    if (b.dataset.special) {
      if (this.input.specialArmed()) this.input.disarmSpecial();
      else this.input.armSpecial();
      b.classList.add('is-down');
      return;
    }
    if (b.dataset.cancelRail) {
      this.game?.build?.cancelTouchRail?.();
      b.classList.add('is-down');
      return;
    }
    if (b.dataset.pulse) {
      this.input.virtualPulse(b.dataset.pulse);
      b.classList.add('is-down');
      return;
    }
    if (b.dataset.gesture) this._gestureDown(b, e);
  }

  // ---- JUMP surface: tap = jump, hold = charge, swipe up/down = manual ----
  _jumpDown(e) {
    if (e.target.closest?.('.t-btn') || this.jump) return;
    e.preventDefault();
    e.stopPropagation();
    this.input.lastDevice = 'touch';
    try { this.jumpZone.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    this.jump = { id: e.pointerId, x: e.clientX, y: e.clientY, state: 'pending' };
    this.jumpEl.classList.add('is-down');
    window.clearTimeout(this._jumpTimer);
    this._jumpTimer = window.setTimeout(() => {
      if (this.jump?.state !== 'pending') return;
      this.jump.state = 'hold';
      this.input.virtualDown('ollie');
    }, JUMP_HOLD);
  }

  _jumpMove(e) {
    const j = this.jump;
    if (j.state !== 'pending') return;
    const dir = trickDir(e.clientX - j.x, e.clientY - j.y);
    if (dir !== 'u' && dir !== 'd') return;
    j.state = 'swipe';
    window.clearTimeout(this._jumpTimer);
    this.input.setDir(dir, 0.3);
    this.input.virtualPulse('manual');
    this.jumpLabel.textContent = dir === 'u' ? 'NOSE MANUAL' : 'MANUAL';
    this._flashT = performance.now() / 1000 + 0.6;
  }

  _jumpUp() {
    const j = this.jump;
    window.clearTimeout(this._jumpTimer);
    if (j.state === 'pending') this.input.virtualPulse('ollie');
    else if (j.state === 'hold') this.input.virtualUp('ollie');
    this.jump = null;
    this.jumpEl.classList.remove('is-down');
  }

  // ---- Pro: FLIP / GRAB / GRIND swipe-to-aim ----
  _gestureDown(b, e) {
    this._clearTimer();
    this.gesture = { action: b.dataset.gesture, id: e.pointerId, x: e.clientX, y: e.clientY, resolved: false, el: b };
    b.classList.add('is-down', 'is-aim');
    try { b.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    this._aim(b, 'n');
    if (b.dataset.gesture === 'grab' || b.dataset.gesture === 'grind') {
      this._timer = window.setTimeout(() => {
        if (this.gesture && !this.gesture.resolved) this._resolve('n');
      }, HOLD_RESOLVE);
    }
  }

  _stickDown(e) {
    if (e.target.closest?.('.t-btn') || this.stickId != null) return;
    e.preventDefault();
    e.stopPropagation();
    this.stickId = e.pointerId;
    try { this.zone.setPointerCapture?.(e.pointerId); } catch { /* pointer already gone */ }
    this.base.hidden = false;
    this.base.style.left = `${e.clientX}px`;
    this.base.style.top = `${e.clientY}px`;
    this.knob.style.transform = 'translate(0, 0)';
    this._stickOrigin = { x: e.clientX, y: e.clientY };
    this.input.setStick(0, 0, true);
  }

  _move(e) {
    if (this.stickId === e.pointerId && this._stickOrigin) {
      const dx = e.clientX - this._stickOrigin.x, dy = e.clientY - this._stickOrigin.y;
      const m = Math.hypot(dx, dy) || 1;
      const c = Math.min(STICK_R, m);
      this.knob.style.transform = `translate(${(dx / m) * c}px, ${(dy / m) * c}px)`;
      let x = (dx / m) * c / STICK_R, y = -((dy / m) * c) / STICK_R;
      if (Math.hypot(x, y) < 0.16) { x = 0; y = 0; }
      // Cruise: a resting thumb still means "roll", so keep the stick live inside the deadzone.
      this.input.setStick(x, y, true);
      return;
    }
    if (this.jump && e.pointerId === this.jump.id) { this._jumpMove(e); return; }
    if (this.gesture && e.pointerId === this.gesture.id && !this.gesture.resolved) {
      const dx = e.clientX - this.gesture.x, dy = e.clientY - this.gesture.y;
      const dir = trickDir(dx, dy);
      this._aim(this.gesture.el, dir);
      if (dir !== 'n') this._resolve(dir);
      return;
    }
    if (this.lookId === e.pointerId) {
      this.input.addLookDelta(e.clientX - this.lookX);
      this.lookX = e.clientX;
    }
  }

  _lookStart(e) {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (this.lookId != null) return;
    const game = this.game;
    if (!game?.started || game.paused || game.mode !== 'skate' || game.broadcast?.active) return;
    if (e.target.closest?.('#touch .t-btn, #touch [data-zone], #hud button, #hud a, #title, #menu, #broadcast, a, input, textarea')) return;
    e.preventDefault();
    this.input.lastDevice = 'touch';
    this.lookId = e.pointerId;
    this.lookX = e.clientX;
  }

  _up(e) {
    if (this.stickId === e.pointerId) {
      this.stickId = null;
      this._stickOrigin = null;
      this.base.hidden = true;
      this.input.setStick(0, 0, false);
    }
    if (this.lookId === e.pointerId) this.lookId = null;
    if (this.jump && this.jump.id === e.pointerId) this._jumpUp();
    if (this.gesture?.id === e.pointerId) {
      if (!this.gesture.resolved) {
        const dx = e.clientX - this.gesture.x, dy = e.clientY - this.gesture.y;
        this._resolve(trickDir(dx, dy));
      }
      this.input.virtualUp(this.gesture.action);
      this.gesture.el.classList.remove('is-down', 'is-aim');
      this.gesture = null;
      this._clearTimer();
    }
    this.root.querySelectorAll('.t-btn.is-down:not([data-gesture])').forEach((b) => b.classList.remove('is-down'));
  }

  _resolve(dir) {
    const g = this.gesture;
    if (!g || g.resolved) return;
    g.resolved = true;
    this._clearTimer();
    this.input.setDir(dir, 0.16);
    if (this.input.specialArmed()) {
      const sd = dir === 'd' ? 'd' : (dir === 'l' || dir === 'r') ? 'l' : 'u';
      this.input.queueSpecial(sd);
    }
    this._aim(g.el, dir);
    this.input.virtualDown(g.action);
  }

  _aim(el, dir) {
    el?.querySelectorAll('.t-rose i').forEach((n) => n.classList.toggle('on', n.dataset.dir === dir));
  }

  _clearTimer() {
    if (this._timer) window.clearTimeout(this._timer);
    this._timer = 0;
  }

  _releaseAll() {
    this._clearTimer();
    window.clearTimeout(this._jumpTimer);
    if (this.gesture) this.input.virtualUp(this.gesture.action);
    this.gesture = null;
    this.jump = null;
    this.stickId = null;
    this.lookId = null;
    this.input.setStick(0, 0, false);
    for (const a of [...this.input._vHeld]) this.input.virtualUp(a);
    this.root.querySelectorAll('.is-down, .is-aim').forEach((el) => el.classList.remove('is-down', 'is-aim'));
    this.base.hidden = true;
  }
}
