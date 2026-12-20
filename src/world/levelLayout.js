// Permanent level placements (scenery kit poses + static props / landmarks), authored in level-layout.json and edited
// with the Level Designer Console (editor.html). Bundled statically: zero runtime fetch, identical to the old inline lists.
// The editor (and only the editor) may hand in a draft layout through globalThis.__GW_LEVEL_LAYOUT__ before any game
// module loads; the game itself never sets it.
import DATA from './level-layout.json' with { type: 'json' };

const OVERRIDE = typeof globalThis !== 'undefined' ? globalThis.__GW_LEVEL_LAYOUT__ : undefined;
/** The live layout object. Its arrays are shared by reference with terrain.js / map.js. */
export const LEVEL = OVERRIDE ?? DATA;
/** The layout as bundled from level-layout.json (the last saved state). */
export const LEVEL_BUNDLED = DATA;
