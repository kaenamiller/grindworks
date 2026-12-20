// SETTINGS modal: Graphics / Audio / Gameplay tabs. Every row is a <button> so the existing pad / arrow-key
// focus system can walk it; Left/Right (pad d-pad / stick X) step the focused row's value, A/Enter steps forward.
import { OPTIONS, PRESET_NAMES, describe, MAX_STEP } from '../game/graphics.js';
import { FPS_CAPS, FOV_OPTIONS, UI_SCALES, VOLUME_STEPS, resolveUiScale } from '../game/settings.js';

const UP = (s) => String(s).toUpperCase();
const pct = (v) => `${Math.round(v * 100)}%`;

const GFX_LABEL = {
  renderScale: (v) => (v > 1 ? `${pct(v)} SSAA` : pct(v)),
  shadows: UP, bloom: UP, outlines: UP, effects: UP,
  textures: (v) => ({ low: 'LOW (2x)', high: 'HIGH (8x)', ultra: 'ULTRA (16x)' }[v]),
};
const GFX_ROWS = [
  ['renderScale', 'RESOLUTION', 'Backbuffer size. Above 100% supersamples for cleaner edges; the HUD stays sharp either way.'],
  ['shadows', 'SHADOWS', 'Ultra: 4096 map over a wider area. Low: smaller map, refreshed every other frame.'],
  ['bloom', 'BLOOM', 'Neon glow. Ultra adds a fifth, wider blur level; Low runs from quarter resolution.'],
  ['outlines', 'INK OUTLINES', 'The comic-ink edge pass. Off (with bloom off) skips post-processing entirely.'],
  ['effects', 'EFFECTS', 'Density of sparks, rain, smoke and steam.'],
  ['textures', 'TEXTURE FILTERING', 'Anisotropic filtering: keeps ground textures crisp at grazing angles.'],
];

const QUALITY_LABEL = { auto: 'AUTO', ultra: 'ULTRA', high: 'HIGH', medium: 'MEDIUM', low: 'LOW', lowest: 'LOWEST', custom: 'CUSTOM' };

function cycle(list, cur, d) {
  const i = list.indexOf(cur);
  return list[((i < 0 ? 0 : i) + d + list.length) % list.length];
}
function step(list, cur, d) {
  // volumes / sliders clamp instead of wrapping (except A/Enter, which wraps so it can always move)
  let i = list.findIndex((v) => Math.abs(v - cur) < 1e-6);
  if (i < 0) i = list.length - 1;
  return list[Math.max(0, Math.min(list.length - 1, i + d))];
}

export class SettingsPanel {
  /** @param {object} game the Game (owns settings + apply hooks) */
  constructor(game) {
    this.game = game;
    this.tab = 'graphics';
    this.el = document.getElementById('settings-modal');
    this.body = document.getElementById('st-body');
    this.note = document.getElementById('st-note');
    this.el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === this.el || e.target.closest?.('[data-st="close"]')) { this.close(); return; }
      const tab = e.target.closest?.('[data-tab]');
      if (tab) { this.setTab(tab.dataset.tab); return; }
      const row = e.target.closest?.('[data-key]');
      if (!row) return;
      const arrow = e.target.closest?.('[data-dir]');
      this.adjust(row, arrow ? Number(arrow.dataset.dir) : 1, !arrow);
    });
    this.el.addEventListener('pointerover', (e) => {
      const row = e.target.closest?.('[data-key]');
      if (row) this.showHelp(row);
    });
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  open(tab) {
    if (tab) this.tab = tab;
    this.el.classList.remove('hidden');
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.el.classList.add('hidden');
    this.game._navEl = null;
  }

  setTab(tab) {
    this.tab = tab;
    this.render();
    this.game._navEl = null;
  }

  nextTab(d) {
    const tabs = ['graphics', 'audio', 'gameplay', 'dev'];
    this.setTab(cycle(tabs, this.tab, d));
  }

  /** Rows for the current tab: [key, label, value text, help, locked?]. */
  rows() {
    const g = this.game, s = g.settings;
    if (this.tab === 'graphics') {
      const live = g.quality.g;
      const auto = s.quality === 'auto';
      const rows = [['quality', 'QUALITY', QUALITY_LABEL[s.quality],
        auto ? 'Auto starts from a guess for this device, then tunes every option live to hold a smooth frame rate.' : 'Pick a preset, or change any option below for a custom mix.']];
      for (const [k, label, help] of GFX_ROWS) rows.push([`gfx.${k}`, label, GFX_LABEL[k](live[k]), auto ? `${help} (Auto is choosing this; change it to switch to Custom.)` : help]);
      const uiResolved = resolveUiScale(s.uiScale, window.innerWidth, window.innerHeight);
      rows.push(['uiScale', 'UI SCALE', s.uiScale === 'auto' ? `AUTO (${pct(uiResolved)})` : pct(s.uiScale),
        'HUD size. Auto scales down on smaller screens (phones & tablets) and scales up on large monitors.']);
      rows.push(['fpsCap', 'FRAME RATE LIMIT', s.fpsCap ? `${s.fpsCap} FPS` : 'UNLIMITED', 'Cap the frame rate to save battery and heat. Auto tunes to the cap.']);
      rows.push(['showFps', 'SHOW FPS', s.showFps ? 'ON' : 'OFF', 'Corner readout of the current quality and frame rate.']);
      if (auto) rows.push(['recalibrate', 'RE-TUNE AUTO', g.gfxAdapter?.calibrating ? 'TUNING…' : 'RUN', 'Forget what Auto learned on this device and tune again from scratch.']);
      return rows;
    }
    if (this.tab === 'audio') {
      const a = s.audio;
      return [
        ['audio.muted', 'SOUND', a.muted ? 'OFF' : 'ON', 'Mute everything.'],
        ['audio.master', 'MASTER VOLUME', pct(a.master), 'Scales music, effects and the radio together.'],
        ['audio.music', 'MUSIC', pct(a.music), 'Soundtrack volume.'],
        ['audio.sfx', 'EFFECTS', pct(a.sfx), 'Board, grind, machine and world sounds.'],
        ['audio.voice', 'RADIO VOICE', pct(a.voice), 'The Automator: GRIND FM broadcasts and between-song drops.'],
      ];
    }
    if (this.tab === 'dev') {
      const zones = g.world?.zones ?? [];
      const locked = zones.filter((z) => !z.unlocked);
      const rows = [
        ['dev.unlockAll', 'UNLOCK ALL ZONES', locked.length ? `UNLOCK (${locked.length})` : 'ALL OPEN',
          'Open every district gate on the map immediately for testing (drops all fences and unlocks all rails/zones).'],
      ];
      for (const z of zones) {
        if (z.id === 'dock') continue;
        rows.push([`dev.zone.${z.id}`, UP(z.name), z.unlocked ? 'OPEN' : 'UNLOCK',
          z.unlocked ? `${z.name} is already unlocked.` : `Unlock ${z.name} immediately.`]);
      }
      return rows;
    }
    const cs = s.controls;
    return [
      ['controls', 'CONTROL STYLE', cs === 'auto' ? `AUTO (${g.isCruise() ? 'CRUISE' : 'PRO'})` : UP(cs),
        'Pro: full manual tricks. Cruise: one-button play where grinds, grabs and balance happen on their own. Auto picks Cruise on touchscreens.'],
      ['fov', 'FIELD OF VIEW', `${s.fov}°`, 'Skate-camera field of view (it still widens with speed).'],
      ['ghostPops', 'GHOST POPUPS', s.ghostPops ? 'ON' : 'OFF', 'Score popups over your crew Ghosts.'],
    ];
  }

  render() {
    const focusKey = this.body.querySelector('.pad-focus')?.dataset.key;
    this.el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.body.innerHTML = '';
    for (const [key, label, value, help] of this.rows()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-row';
      b.dataset.key = key;
      b.dataset.help = help;
      const isAction = key === 'recalibrate' || key.startsWith('dev.');
      b.innerHTML = `<span class="st-lbl">${label}</span>`
        + (isAction ? `<span class="st-val st-act">${value}</span>`
          : `<span class="st-arrows"><span class="st-arr" data-dir="-1">‹</span><span class="st-val">${value}</span><span class="st-arr" data-dir="1">›</span></span>`);
      if (key.startsWith('gfx.') && this.game.settings.quality === 'auto') b.classList.add('st-auto');
      this.body.appendChild(b);
    }
    if (focusKey) this.body.querySelector(`[data-key="${focusKey}"]`)?.classList.add('pad-focus');
    this.refreshStatus();
    this.showHelp(this.body.querySelector('.pad-focus') || this.body.firstElementChild);
  }

  showHelp(row) {
    if (this.note && row) this.note.textContent = row.dataset.help || '';
  }

  /** Live status line (graphics tab): what Auto is running right now. */
  refreshStatus() {
    const st = document.getElementById('st-status');
    if (!st) return;
    const g = this.game;
    if (this.tab !== 'graphics') { st.textContent = ''; return; }
    const ad = g.gfxAdapter;
    const fps = g.fpsMeter?.fps;
    let txt = describe(g.quality.g, g.settings.quality, fps);
    if (g.settings.quality === 'auto' && ad) txt += ` · STEP ${ad.step}/${MAX_STEP}${ad.calibrating ? ' · TUNING' : ''}`;
    st.textContent = txt;
  }

  /** Change the value on a row. `wrap` (A/Enter/click on the row) cycles; arrows clamp on sliders. */
  adjust(row, d, wrap = false) {
    const key = row.dataset.key;
    const g = this.game, s = g.settings;
    if (key === 'recalibrate') { g.recalibrateGraphics(); this.render(); return; }
    if (key === 'dev.unlockAll') {
      const zones = g.world?.zones ?? [];
      let n = 0;
      for (const z of zones) {
        if (!z.unlocked) {
          g.progression?.unlockedZones?.add?.(z.id);
          if (g.world?.unlockZone?.(z.id)) n++;
        }
      }
      g.world?.ensureGraph?.();
      g.hud?.toast?.(n ? `DEV: Unlocked ${n} district${n === 1 ? '' : 's'}` : 'DEV: All districts already open', 'info');
      g.saveSoon?.();
      this.render();
      return;
    }
    if (key.startsWith('dev.zone.')) {
      const id = key.slice('dev.zone.'.length);
      const z = g.world?.zones?.find((x) => x.id === id);
      if (z && !z.unlocked) {
        g.progression?.unlockedZones?.add?.(id);
        g.world?.unlockZone?.(id);
        g.world?.ensureGraph?.();
        g.hud?.toast?.(`DEV: Unlocked ${z.name}`, 'info');
        g.saveSoon?.();
      }
      this.render();
      return;
    }
    if (key === 'quality') {
      g.setQualityMode(cycle(['auto', ...PRESET_NAMES], s.quality === 'custom' ? 'high' : s.quality, d));
    } else if (key.startsWith('gfx.')) {
      const k = key.slice(4);
      const cur = { ...g.quality.g }, list = OPTIONS[k], i = list.indexOf(cur[k]);
      cur[k] = wrap ? list[(i + d + list.length) % list.length] : list[Math.max(0, Math.min(list.length - 1, i + d))];
      if (cur[k] !== g.quality.g[k]) g.setCustomGraphics(cur);
    } else if (key === 'uiScale') {
      s.uiScale = cycle(UI_SCALES, s.uiScale, d);
      g.applySettings({ hud: true });
    } else if (key === 'fpsCap') {
      // list order is unlimited → 120 → 60 → 30; '›' moves toward lower caps
      s.fpsCap = cycle(FPS_CAPS, s.fpsCap, d);
      g.applySettings({ fpsCap: true });
    } else if (key === 'showFps') {
      s.showFps = !s.showFps; g.applySettings({ hud: true });
    } else if (key === 'audio.muted') {
      s.audio.muted = !s.audio.muted; g.applySettings({ audio: true });
    } else if (key.startsWith('audio.')) {
      const k = key.slice(6);
      s.audio[k] = wrap ? cycle(VOLUME_STEPS, VOLUME_STEPS.reduce((b, v) => (Math.abs(v - s.audio[k]) < Math.abs(b - s.audio[k]) ? v : b), 1), d)
        : step(VOLUME_STEPS, s.audio[k], d);
      g.applySettings({ audio: true });
    } else if (key === 'controls') {
      s.controls = cycle(['auto', 'pro', 'cruise'], s.controls, d); g.applySettings({ controls: true });
    } else if (key === 'fov') {
      s.fov = wrap ? cycle(FOV_OPTIONS, s.fov, d) : step(FOV_OPTIONS, s.fov, d); g.applySettings({ camera: true });
    } else if (key === 'ghostPops') {
      s.ghostPops = !s.ghostPops; g.applySettings({ gameplay: true });
    }
    g.saveSettings();
    this.render();
  }

  /** Pad / arrow-key Left-Right on the focused row. */
  adjustFocused(d) {
    const row = this.body.querySelector('.st-row.pad-focus');
    if (row) this.adjust(row, d, false);
  }
}

