// GRINDWORKS save store (v3). One autosave + three manual slots, each a self-contained record
// `{ v: 3, meta, snapshot }` under its own localStorage key. Pure module: no DOM, no three.js —
// the storage backend is injectable (`setStorage`) so Node tests can drive it with a fake.
//
//   grindworks-v3:slot:auto     AUTOSAVE (periodic timer + world-change saveSoon; never touches manual slots)
//   grindworks-v3:slot:slot-1   manual slots, written / overwritten / deleted only by the player
//   grindworks-v3:slot:slot-2
//   grindworks-v3:slot:slot-3
//
// Every read is wrapped: a corrupt or foreign record degrades to an empty/`corrupt` slot summary
// instead of throwing into the menu.

export const SAVE_VERSION = 3;
export const SAVE_PREFIX = 'grindworks-v3:slot:';
export const AUTO_SLOT = 'auto';
export const MANUAL_SLOTS = ['slot-1', 'slot-2', 'slot-3'];
export const SLOT_IDS = [AUTO_SLOT, ...MANUAL_SLOTS];
const DEFAULT_LABELS = { auto: 'AUTOSAVE', 'slot-1': 'SLOT 1', 'slot-2': 'SLOT 2', 'slot-3': 'SLOT 3' };
/** Pre-overhaul keys. Anything matching is deleted on startup (user-approved wipe). */
const LEGACY_KEYS = ['grindworks-save', 'grindworks-save-v1', 'grindworks-save-v2', 'grindworks-saves-v2'];
const LEGACY_RE = /^grindworks-save(s)?(-v[0-2])?$/;

let store = null;
/** Swap the storage backend (tests). `null` restores the browser's localStorage. */
export function setStorage(s) { store = s; }
function ls() {
  if (store) return store;
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function isSlotId(id) { return SLOT_IDS.includes(id); }
export function defaultLabel(id) { return DEFAULT_LABELS[id] ?? String(id).toUpperCase(); }
export function slotKey(id) { return SAVE_PREFIX + id; }

export function cleanLabel(label, id) {
  const s = String(label ?? '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
  return s || defaultLabel(id);
}

/** Delete every pre-v3 GRINDWORKS save. Returns the keys removed. Never throws. */
export function purgeLegacySaves() {
  const s = ls();
  const removed = [];
  if (!s) return removed;
  try {
    const keys = new Set(LEGACY_KEYS);
    for (let i = 0; i < (s.length ?? 0); i++) {
      const k = s.key(i);
      if (k && LEGACY_RE.test(k)) keys.add(k);
    }
    for (const k of keys) {
      if (s.getItem(k) != null) { s.removeItem(k); removed.push(k); }
    }
  } catch (err) {
    console.warn('[GW saves] legacy purge failed', err);
  }
  return removed;
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * Build the card summary for a snapshot. `extra` may supply `zonesTotal`, `label`, `savedAt`.
 * Tier is 1..5, or 'LEGEND' once the Legend contract is done.
 */
export function summarize(snapshot, extra = {}) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const obj = (v) => (v && typeof v === 'object' ? v : {});
  const prog = obj(snap.progression);
  const stats = obj(snap.stats);
  const world = obj(snap.world);
  const pieces = Array.isArray(world.pieces) ? world.pieces : [];
  const zonesOpen = new Set(Array.isArray(prog.zones) ? prog.zones : ['dock']);
  for (const z of Array.isArray(world.zones) ? world.zones : []) if (z?.unlocked) zonesOpen.add(z.id);
  const zonesTotal = num(extra.zonesTotal, Array.isArray(world.zones) && world.zones.length ? world.zones.length : zonesOpen.size);
  const tierN = Math.max(1, Math.min(5, num(prog.tier, 1)));
  return {
    tier: prog.legend ? 'LEGEND' : tierN,
    cred: Math.round(num(stats.cred)),
    score: Math.round(num(snap.score)),
    ghosts: Array.isArray(snap.ghosts) ? snap.ghosts.length : 0,
    machines: pieces.filter((p) => p?.machine && p.machine.kind !== 'stash').length,
    zones: { unlocked: zonesOpen.size, total: Math.max(zonesTotal, zonesOpen.size) },
    bag: Array.isArray(snap.player?.bag) ? snap.player.bag.length : 0,
  };
}

function parseRecord(id, raw) {
  if (raw == null) return null;
  let rec;
  try { rec = JSON.parse(raw); } catch { return { corrupt: true }; }
  if (!rec || typeof rec !== 'object' || rec.v !== SAVE_VERSION || !rec.snapshot || typeof rec.snapshot !== 'object') return { corrupt: true };
  return rec;
}

/** Full record `{ v, meta, snapshot }` for a slot, or null if empty / unreadable. */
export function readSlot(id) {
  if (!isSlotId(id)) return null;
  const s = ls();
  if (!s) return null;
  try {
    const rec = parseRecord(id, s.getItem(slotKey(id)));
    if (!rec || rec.corrupt) return null;
    return { v: rec.v, meta: { ...summarize(rec.snapshot), ...(rec.meta || {}), id, label: cleanLabel(rec.meta?.label, id) }, snapshot: rec.snapshot };
  } catch (err) {
    console.warn('[GW saves] read failed', id, err);
    return null;
  }
}

/**
 * Write a snapshot into a slot. `meta` may carry `label` and `zonesTotal`; the rest of the card summary
 * is derived from the snapshot. Returns `{ ok, meta }` or `{ ok: false, reason: 'quota'|'invalid'|'storage' }`.
 */
export function writeSlot(id, snapshot, meta = {}) {
  if (!isSlotId(id) || !snapshot || typeof snapshot !== 'object') return { ok: false, reason: 'invalid' };
  const s = ls();
  if (!s) return { ok: false, reason: 'storage' };
  const prev = id === AUTO_SLOT ? null : peekMeta(id);
  const savedAt = num(meta.savedAt, Date.now());
  const label = id === AUTO_SLOT ? defaultLabel(id) : cleanLabel(meta.label ?? prev?.label, id);
  const full = { id, label, savedAt, ...summarize(snapshot, meta) };
  try {
    s.setItem(slotKey(id), JSON.stringify({ v: SAVE_VERSION, meta: full, snapshot: { ...snapshot, v: SAVE_VERSION } }));
    return { ok: true, meta: full };
  } catch (err) {
    const quota = err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014 || /quota/i.test(String(err.message)));
    console.warn('[GW saves] write failed', id, err);
    return { ok: false, reason: quota ? 'quota' : 'storage' };
  }
}

function peekMeta(id) {
  try { const rec = parseRecord(id, ls()?.getItem(slotKey(id))); return rec && !rec.corrupt ? rec.meta : null; } catch { return null; }
}

export function deleteSlot(id) {
  if (!isSlotId(id)) return false;
  try { ls()?.removeItem(slotKey(id)); return true; } catch (err) { console.warn('[GW saves] delete failed', id, err); return false; }
}

/**
 * Card summaries for all four slots, autosave first. Empty slots: `{ id, label, empty: true }`.
 * Unreadable slots: `{ id, label, empty: true, corrupt: true }` (deletable, never loadable).
 */
export function listSlots() {
  const s = ls();
  return SLOT_IDS.map((id) => {
    const base = { id, label: defaultLabel(id), auto: id === AUTO_SLOT };
    let raw = null;
    try { raw = s?.getItem(slotKey(id)) ?? null; } catch { raw = null; }
    const rec = parseRecord(id, raw);
    if (!rec) return { ...base, empty: true };
    if (rec.corrupt) return { ...base, empty: true, corrupt: true };
    let sum;
    try { sum = summarize(rec.snapshot); } catch { return { ...base, empty: true, corrupt: true }; }
    return { ...base, ...sum, ...(rec.meta || {}), id, auto: id === AUTO_SLOT, label: cleanLabel(rec.meta?.label, id), savedAt: num(rec.meta?.savedAt), empty: false };
  });
}

/** Most recently written loadable slot summary, or null. */
export function latestSlot() {
  let best = null;
  for (const sl of listSlots()) if (!sl.empty && (!best || sl.savedAt > best.savedAt)) best = sl;
  return best;
}

export function hasAnySave() { return listSlots().some((sl) => !sl.empty); }

/** `Dec 1, 7:55 AM` */
export function formatSavedAt(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try {
    return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch { return new Date(ms).toISOString(); }
}
