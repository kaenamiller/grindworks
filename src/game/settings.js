// Player settings (graphics, audio, gameplay), persisted to localStorage. Pure apart from storage access.
import { QUALITY_MODES, normalizeGraphics, presetGraphics } from './graphics.js';
// mirrors CONTROL_SCHEMES in cruise.js (kept local so this module stays importable from node tests)
const CONTROL_SCHEMES = ['auto', 'cruise', 'pro'];

export const SETTINGS_KEY = 'gw-settings-v1';
export const FPS_CAPS = [0, 120, 60, 30];       // 0 = unlimited (display refresh)
export const FOV_OPTIONS = [56, 62, 68, 74];
export const VOLUME_STEPS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

export function defaultSettings() {
  return {
    quality: 'auto',
    custom: presetGraphics('high'),
    fpsCap: 0,
    showFps: false,
    audio: { muted: false, master: 1, music: 1, sfx: 1, voice: 1 },
    controls: 'auto',
    ghostPops: true,
    fov: 62,
  };
}

const clamp01 = (v, d) => (Number.isFinite(+v) ? Math.max(0, Math.min(1, +v)) : d);

export function normalizeSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const a = raw.audio || {};
  return {
    quality: QUALITY_MODES.includes(raw.quality) ? raw.quality : d.quality,
    custom: normalizeGraphics(raw.custom),
    fpsCap: FPS_CAPS.includes(raw.fpsCap) ? raw.fpsCap : d.fpsCap,
    showFps: !!raw.showFps,
    audio: {
      muted: !!a.muted,
      master: clamp01(a.master, 1), music: clamp01(a.music, 1), sfx: clamp01(a.sfx, 1), voice: clamp01(a.voice, 1),
    },
    controls: CONTROL_SCHEMES.includes(raw.controls) ? raw.controls : d.controls,
    ghostPops: raw.ghostPops !== false,
    fov: FOV_OPTIONS.includes(raw.fov) ? raw.fov : d.fov,
  };
}

export function loadSettings(storage = globalThis.localStorage) {
  let raw = null;
  try { raw = JSON.parse(storage?.getItem(SETTINGS_KEY) || 'null'); } catch { raw = null; }
  const s = normalizeSettings(raw);
  // migrate the pre-settings control-style key
  if (!raw) {
    try {
      const old = storage?.getItem('gw-controls');
      if (CONTROL_SCHEMES.includes(old)) s.controls = old;
    } catch { /* private mode */ }
  }
  return s;
}

export function saveSettings(s, storage = globalThis.localStorage) {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* private mode / quota */ }
}

// ---- auto-graphics memory: the settled ladder step per device fingerprint ----
export const AUTO_KEY = 'gw-gfx-auto-v1';

export function loadAutoStep(fp, storage = globalThis.localStorage) {
  try {
    const all = JSON.parse(storage?.getItem(AUTO_KEY) || '{}');
    const e = all?.[fp];
    return e && Number.isInteger(e.step) ? e : null;
  } catch { return null; }
}

export function saveAutoStep(fp, step, fps, storage = globalThis.localStorage) {
  try {
    const all = JSON.parse(storage?.getItem(AUTO_KEY) || '{}') || {};
    all[fp] = { step, fps: Math.round(fps || 0), at: Date.now() };
    storage?.setItem(AUTO_KEY, JSON.stringify(all));
  } catch { /* private mode */ }
}

export function clearAutoStep(fp, storage = globalThis.localStorage) {
  try {
    const all = JSON.parse(storage?.getItem(AUTO_KEY) || '{}') || {};
    delete all[fp];
    storage?.setItem(AUTO_KEY, JSON.stringify(all));
  } catch { /* private mode */ }
}
