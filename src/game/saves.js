// GRINDWORKS save store (v3). One separate AUTOSAVE + unlimited player-named saves, each a
// self-contained record `{ v: 3, meta, snapshot }` under its own localStorage key. Pure module:
// no DOM, no three.js — the storage backend is injectable (`setStorage`) so Node tests can drive it.
//
//   grindworks-v3:slot:auto       AUTOSAVE (periodic timer + world-change saveSoon; never touches named saves)
//   grindworks-v3:slot:<id>       player-named saves, written / overwritten / deleted only by the player
//
// Every read is wrapped: a corrupt or foreign record degrades to an unreadable (`corrupt`) entry
// instead of throwing into the menu.

// Early v3 recordings stored the start offset in seconds, before loops had a wait segment.
export function ghostTiming(record) {
  const offset = num(record.offset);
  const duration = num(record.duration);
  return {
    offset: record.offsetUnit === 'cycle' ? offset : duration > 0 ? offset / duration : 0,
    waitDelay: num(record.waitDelay),
  };
}

export const SAVE_VERSION = 3;
export const SAVE_PREFIX = 'grindworks-v3:slot:';
export const AUTO_SLOT = 'auto';
export const MAX_LABEL_LEN = 32;
const VALID_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const LEGACY_LABELS = { auto: 'AUTOSAVE', 'slot-1': 'SLOT 1', 'slot-2': 'SLOT 2', 'slot-3': 'SLOT 3' };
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

export function isSlotId(id) { return typeof id === 'string' && VALID_ID_RE.test(id); }
export function isAutoSlot(id) { return id === AUTO_SLOT; }
export function defaultLabel(id) {
  if (id === AUTO_SLOT) return 'AUTOSAVE';
  if (LEGACY_LABELS[id]) return LEGACY_LABELS[id];
  return String(id ?? '').replace(/[-_]+/g, ' ').trim().toUpperCase() || 'SAVE';
}
export function slotKey(id) { return SAVE_PREFIX + id; }

/** Sanitize a player-entered save name. Returns '' if blank when `id` is omitted. */
export function sanitizeLabel(label) {
  return String(label ?? '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LEN);
}

export function cleanLabel(label, id) {
  if (id === AUTO_SLOT) return 'AUTOSAVE';
  const s = sanitizeLabel(label);
  return s || defaultLabel(id);
}

/** True if the name collides with the reserved AUTOSAVE file. */
export function isReservedName(label) {
  const s = sanitizeLabel(label).toLowerCase();
  return s === 'autosave' || s === 'auto';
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

function parseRecord(raw) {
  if (raw == null) return null;
  let rec;
  try { rec = JSON.parse(raw); } catch { return { corrupt: true }; }
  if (!rec || typeof rec !== 'object' || rec.v !== SAVE_VERSION || !rec.snapshot || typeof rec.snapshot !== 'object') return { corrupt: true };
  return rec;
}

function allStoredIds() {
  const s = ls();
  if (!s) return [];
  const ids = [];
  try {
    for (let i = 0; i < (s.length ?? 0); i++) {
      const k = s.key(i);
      if (k && k.startsWith(SAVE_PREFIX)) {
        const id = k.slice(SAVE_PREFIX.length);
        if (isSlotId(id)) ids.push(id);
      }
    }
  } catch (err) {
    console.warn('[GW saves] list keys failed', err);
  }
  return ids;
}

/** Generate a unique storage id for a new named save (never `'auto'`). */
export function makeSaveId(label) {
  const existing = new Set(allStoredIds());
  let slug = sanitizeLabel(label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (!slug || slug === AUTO_SLOT) slug = 'save';
  if (!existing.has(slug)) return slug;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${slug}-${i}`;
    if (!existing.has(candidate)) return candidate;
  }
  return `save-${Date.now().toString(36)}`;
}

/** Find an existing named (non-auto) save matching `label` case-insensitively, or null. */
export function findByLabel(label) {
  const target = sanitizeLabel(label).toLowerCase();
  if (!target) return null;
  return listSlots().find((sl) => !sl.auto && !sl.empty && sl.label.toLowerCase() === target) ?? null;
}

/** Suggest the next unused default name (`Save 1`, `Save 2`, ...). */
export function suggestSaveName() {
  const taken = new Set(listSlots().filter((sl) => !sl.auto && !sl.empty).map((sl) => sl.label.toLowerCase()));
  for (let i = 1; i < 10000; i++) {
    const name = `Save ${i}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
  return `Save ${Date.now().toString(36)}`;
}

/** Full record `{ v, meta, snapshot }` for a save id, or null if missing / unreadable. */
export function readSlot(id) {
  if (!isSlotId(id)) return null;
  const s = ls();
  if (!s) return null;
  try {
    const rec = parseRecord(s.getItem(slotKey(id)));
    if (!rec || rec.corrupt) return null;
    return {
      v: rec.v,
      meta: { ...summarize(rec.snapshot), ...(rec.meta || {}), id, auto: id === AUTO_SLOT, label: cleanLabel(rec.meta?.label, id) },
      snapshot: rec.snapshot,
    };
  } catch (err) {
    console.warn('[GW saves] read failed', id, err);
    return null;
  }
}

/**
 * Write a snapshot into a save id. `meta` may carry `label` and `zonesTotal`; the rest of the card
 * summary is derived from the snapshot. Returns `{ ok, meta }` or `{ ok: false, reason }`.
 */
export function writeSlot(id, snapshot, meta = {}) {
  if (!isSlotId(id) || !snapshot || typeof snapshot !== 'object') return { ok: false, reason: 'invalid' };
  const s = ls();
  if (!s) return { ok: false, reason: 'storage' };
  const prev = id === AUTO_SLOT ? null : peekMeta(id);
  const savedAt = num(meta.savedAt, Date.now());
  const label = id === AUTO_SLOT ? 'AUTOSAVE' : cleanLabel(meta.label ?? prev?.label, id);
  const full = { id, auto: id === AUTO_SLOT, label, savedAt, ...summarize(snapshot, meta) };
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
  try { const rec = parseRecord(ls()?.getItem(slotKey(id))); return rec && !rec.corrupt ? rec.meta : null; } catch { return null; }
}

export function deleteSlot(id) {
  if (!isSlotId(id)) return false;
  const s = ls();
  if (!s) return false;
  try {
    if (s.getItem(slotKey(id)) == null) return false;
    s.removeItem(slotKey(id));
    return true;
  } catch (err) {
    console.warn('[GW saves] delete failed', id, err);
    return false;
  }
}

/**
 * Summaries for every stored save (autosave + all named saves), sorted most recently modified first.
 * Unreadable saves are kept at the end with `{ empty: true, corrupt: true }` so the player can delete them.
 */
export function listSlots() {
  const s = ls();
  if (!s) return [];
  const out = [];
  for (const id of allStoredIds()) {
    const auto = id === AUTO_SLOT;
    const base = { id, label: defaultLabel(id), auto };
    let raw = null;
    try { raw = s.getItem(slotKey(id)); } catch { raw = null; }
    const rec = parseRecord(raw);
    if (!rec) continue;
    if (rec.corrupt) { out.push({ ...base, empty: true, corrupt: true, savedAt: 0 }); continue; }
    let sum;
    try { sum = summarize(rec.snapshot); } catch { out.push({ ...base, empty: true, corrupt: true, savedAt: 0 }); continue; }
    out.push({
      ...base,
      ...sum,
      ...(rec.meta || {}),
      id,
      auto,
      label: cleanLabel(rec.meta?.label, id),
      savedAt: num(rec.meta?.savedAt),
      empty: false,
    });
  }
  out.sort((a, b) => {
    if (!!a.corrupt !== !!b.corrupt) return a.corrupt ? 1 : -1;
    if (b.savedAt !== a.savedAt) return b.savedAt - a.savedAt;
    if (a.auto !== b.auto) return a.auto ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
  return out;
}

/** Most recently modified loadable save summary across autosave + all named saves, or null. */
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
