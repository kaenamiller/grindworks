// Level Designer Console bootstrap. Runs BEFORE any game module: hands the editor's working draft (kept in
// sessionStorage across rebakes / dev-server reloads) to src/world/levelLayout.js through globalThis, then loads the
// editor app. The game at `/` never runs this file, so it always uses the bundled level-layout.json.
import BUNDLED from '../world/level-layout.json' with { type: 'json' };
import { formatLayout, validateLayout, FEATURE_LISTS, SCENERY_LISTS, STATIC_TYPES, STARTER_TYPES } from './layoutSchema.js';

import { DRAFT_KEY, BASE_KEY } from './keys.js';

/** Move any starter entries whose type migrated to STATIC_TYPES (e.g. Council landmarks) into statics. */
function migrateDraft(L) {
  if (!L || typeof L !== 'object') return L;
  if (Array.isArray(L.starter) && Array.isArray(L.statics)) {
    const moved = L.starter.filter((e) => !STARTER_TYPES.includes(e?.type) && STATIC_TYPES.includes(e?.type));
    if (moved.length) {
      L.starter = L.starter.filter((e) => STARTER_TYPES.includes(e?.type) || !STATIC_TYPES.includes(e?.type));
      L.statics.push(...moved);
    }
  }
  return L;
}

function pickDraft() {
  const bundledText = formatLayout(BUNDLED);
  try {
    const draft = migrateDraft(JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'));
    const base = sessionStorage.getItem(BASE_KEY);
    if (draft && !validateLayout(draft).length) {
      // An untouched draft follows the file on disk (git checkout, another editor tab saved...); real edits survive.
      const clean = base != null && formatLayout(draft) === base;
      if (!clean || base === bundledText) return draft;
    }
  } catch { /* corrupt session draft: start from the bundled layout */ }
  sessionStorage.setItem(BASE_KEY, bundledText);
  return JSON.parse(JSON.stringify(BUNDLED));
}

/** Drafts saved before a list moved into level-layout.json (ore, starter, resources, kickers) take the bundled one. */
function withFeatureLists(L) {
  for (const k of FEATURE_LISTS) if (!Array.isArray(L[k])) L[k] = JSON.parse(JSON.stringify(BUNDLED[k] ?? []));
  // ...and likewise scenery lists added later (curbStops)
  L.scenery ??= {};
  for (const k of Object.keys(SCENERY_LISTS)) if (!Array.isArray(L.scenery[k])) L.scenery[k] = JSON.parse(JSON.stringify(BUNDLED.scenery?.[k] ?? []));
  return L;
}

globalThis.__GW_LEVEL_LAYOUT__ = withFeatureLists(pickDraft());
import('./app.js').then((m) => m.startEditor()).catch((err) => {
  console.error('[editor] failed to start', err);
  const el = document.getElementById('ed-boot');
  if (el) el.textContent = `Editor failed to start: ${err?.message ?? err}`;
});
