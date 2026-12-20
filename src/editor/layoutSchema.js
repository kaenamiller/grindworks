// Level layout schema shared by the Level Designer Console (src/editor), the dev-server save endpoint
// (vite.config.js `POST /__editor/save`) and the tooling that writes src/world/level-layout.json.
// Pure JS, no imports: it runs in the browser and in Node.

export const LAYOUT_VERSION = 1;
export const GRID = 160;   // MAP grid is 160 x 160 cells of 2 m (config.js GRID_W / GRID_H)

/** Static prop / landmark types that may appear in `statics` / `scrapPiles` (world.placeStatic accepts them). */
export const STATIC_TYPES = [
  'scrapPile', 'boiler', 'container', 'dumpster', 'loadingDock', 'column', 'stairs', 'rubble',
  'keelBlocks', 'bollardLine', 'capacitorBank', 'gangway', 'conduitGantry', 'holoBillboard', 'freightCar',
  'turbineHusk', 'anchorCradle',
  'starterSpot', 'ladle', 'coolingPond', 'crusherRow', 'theSpur', 'skylineSpine',
  'drydockHull', 'gantryCrane', 'caissonGate', 'ledge',
  'inversionDock', 'pressureIris', 'spinCastDrum', 'walkingBeam',
];

/**
 * Scenery lists (free-placed kit art in world metres, `ry` in radians). `fields` = allowed keys:
 * r = required number, n = optional number, p = optional [number, number] pair, s = optional string.
 */
export const SCENERY_LISTS = {
  canopies:    { fields: { x: 'r', y: 'r', z: 'r', ry: 'r', bench: 'p', note: 's' } },
  planters:    { fields: { x: 'r', y: 'r', z: 'r', ry: 'r', wings: 'p', note: 's' } },
  kiosks:      { fields: { x: 'r', y: 'r', z: 'r', ry: 'r', s: 'n', note: 's' } },
  skateKiosks: { fields: { x: 'r', z: 'r', ry: 'r', s: 'n', note: 's' } },        // y resolved from the ground
  ringPylons:  { fields: { x: 'r', y: 'r', z: 'r', ry: 'r', note: 's' } },
  lamps:       { fields: { x: 'r', y: 'r', z: 'r', ry: 'n', note: 's' } },
  // precast wheel stops (kit CurbBumper). `optional`: layouts / editor drafts from before the list existed omit it.
  curbStops:   { fields: { x: 'r', y: 'r', z: 'r', ry: 'r', note: 's' }, optional: true },
};
export const STATIC_LISTS = ['statics', 'scrapPiles'];
const STATIC_FIELDS = { type: 1, i: 1, j: 1, rot: 1, note: 1 };

/** Player-placeable skate pieces (pieces/skate.js, category 'skate') that may seed the starter yard (MAP.starter). */
export const STARTER_TYPES = [
  'rail', 'kicker', 'quarter', 'railCurve', 'railDown', 'bank', 'funbox', 'spine', 'hubba', 'kinkRail', 'rainbowRail',
  'manualPad', 'wallride', 'magLift', 'quarterCornerIn', 'quarterCornerOut', 'catwalkRail', 'pyramidHip', 'rollIn',
  'curvedWall', 'euroGap', 'riggersHarp', 'tailshaftHelix', 'impellerHub', 'hullStitcher', 'slipwayWays',
  'mooringHawser',
];
/** Feature lists (top level): ore pits (MAP.ore), starter skate pieces (MAP.starter), trick-gated resource nodes
 *  (MAP.resources) and terrain-baked launch kickers (terrain.js KICKERS). */
export const FEATURE_LISTS = ['ore', 'starter', 'resources', 'kickers'];
export const KICKER_HIGH = ['+x', '+z', '-x', '-z'];
export const RESOURCE_KINDS = ['copper', 'carbon', 'resin'];
/** Resource node fields per type (same codes as SCENERY_LISTS). */
export const RESOURCE_FIELDS = {
  copper: { id: 's!', type: 's!', zone: 's!', trick: 's!', x: 'r', y: 'r', z: 'r', nx: 'r', nz: 'r', w: 'r', h: 'r', floorY: 'r', note: 's' },
  carbon: { id: 's!', type: 's!', zone: 's!', trick: 's!', x0: 'r', z0: 'r', x1: 'r', z1: 'r', y: 'r', axis: 'a', note: 's' },
  resin: { id: 's!', type: 's!', zone: 's!', trick: 's!', x: 'r', y: 'r', z: 'r', radius: 'r', span: 'r', axis: 'a', floorY: 'r', dropY: 'n', note: 's' },
};
const KICKER_FIELDS = { id: 's!', x0: 'r', z0: 'r', x1: 'r', z1: 'r', high: 's!', h: 'r', aim: 's', note: 's' };

/** Validate a layout object. Returns an array of human-readable errors (empty = valid). */
export function validateLayout(L) {
  const err = [];
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  if (!L || typeof L !== 'object' || Array.isArray(L)) return ['layout must be a JSON object'];
  if (L.version !== LAYOUT_VERSION) err.push(`version must be ${LAYOUT_VERSION}`);
  for (const k of Object.keys(L)) if (!['version', 'about', 'scenery', ...STATIC_LISTS, ...FEATURE_LISTS].includes(k)) err.push(`unknown top-level key "${k}"`);
  if (L.about != null && typeof L.about !== 'string') err.push('about must be a string');
  const sc = L.scenery;
  if (!sc || typeof sc !== 'object' || Array.isArray(sc)) err.push('scenery must be an object');
  else {
    for (const k of Object.keys(sc)) if (!SCENERY_LISTS[k]) err.push(`unknown scenery list "${k}"`);
    for (const [name, { fields, optional }] of Object.entries(SCENERY_LISTS)) {
      const list = sc[name];
      if (list === undefined && optional) continue;
      if (!Array.isArray(list)) { err.push(`scenery.${name} must be an array`); continue; }
      list.forEach((e, n) => {
        const at = `scenery.${name}[${n}]`;
        if (!e || typeof e !== 'object' || Array.isArray(e)) { err.push(`${at} must be an object`); return; }
        for (const k of Object.keys(e)) if (!fields[k]) err.push(`${at}: unknown key "${k}"`);
        for (const [k, kind] of Object.entries(fields)) {
          const v = e[k];
          if (kind === 'r' && !isNum(v)) err.push(`${at}.${k} must be a finite number`);
          if (kind === 'n' && v !== undefined && !isNum(v)) err.push(`${at}.${k} must be a finite number`);
          if (kind === 'p' && v !== undefined && !(Array.isArray(v) && v.length === 2 && v.every(isNum))) err.push(`${at}.${k} must be [number, number]`);
          if (kind === 's' && v !== undefined && typeof v !== 'string') err.push(`${at}.${k} must be a string`);
        }
        if (isNum(e.x) && Math.abs(e.x) > 400) err.push(`${at}.x out of range`);
        if (isNum(e.z) && Math.abs(e.z) > 400) err.push(`${at}.z out of range`);
        if (e.s !== undefined && isNum(e.s) && !(e.s > 0.1 && e.s < 4)) err.push(`${at}.s out of range (0.1..4)`);
        if (name === 'planters' && Array.isArray(e.wings) && e.wings.some((w) => w < 0 || w > 12)) err.push(`${at}.wings must be 0..12`);
      });
    }
  }
  for (const name of STATIC_LISTS) {
    const list = L[name];
    if (!Array.isArray(list)) { err.push(`${name} must be an array`); continue; }
    list.forEach((e, n) => {
      const at = `${name}[${n}]`;
      if (!e || typeof e !== 'object' || Array.isArray(e)) { err.push(`${at} must be an object`); return; }
      for (const k of Object.keys(e)) if (!STATIC_FIELDS[k]) err.push(`${at}: unknown key "${k}"`);
      if (!STATIC_TYPES.includes(e.type)) err.push(`${at}.type "${e.type}" is not a static type`);
      for (const k of ['i', 'j']) if (!isNum(e[k]) || e[k] < 0 || e[k] >= GRID) err.push(`${at}.${k} must be a number 0 <= ${k} < ${GRID} (fractional = sub-cell offset)`);
      if (!Number.isInteger(e.rot) || e.rot < 0 || e.rot > 3) err.push(`${at}.rot must be 0..3`);
      if (e.note !== undefined && typeof e.note !== 'string') err.push(`${at}.note must be a string`);
    });
  }
  // ---- feature lists (optional for older layouts; normalizeLayout always writes them)
  const objList = (name, fn) => {
    const list = L[name];
    if (list === undefined) return;
    if (!Array.isArray(list)) { err.push(`${name} must be an array`); return; }
    list.forEach((e, n) => {
      const at = `${name}[${n}]`;
      if (!e || typeof e !== 'object' || Array.isArray(e)) { err.push(`${at} must be an object`); return; }
      if (e.note !== undefined && typeof e.note !== 'string') err.push(`${at}.note must be a string`);
      fn(e, at);
    });
  };
  const checkFields = (e, at, fields) => {
    for (const k of Object.keys(e)) if (!fields[k]) err.push(`${at}: unknown key "${k}"`);
    for (const [k, kind] of Object.entries(fields)) {
      const v = e[k];
      if (kind === 'r' && !isNum(v)) err.push(`${at}.${k} must be a finite number`);
      if (kind === 'n' && v !== undefined && !isNum(v)) err.push(`${at}.${k} must be a finite number`);
      if (kind === 's!' && !(typeof v === 'string' && v)) err.push(`${at}.${k} must be a non-empty string`);
      if (kind === 's' && v !== undefined && typeof v !== 'string') err.push(`${at}.${k} must be a string`);
      if (kind === 'a' && v !== 'x' && v !== 'z') err.push(`${at}.${k} must be "x" or "z"`);
    }
  };
  const inRange = (e, at, keys, lim = 400) => { for (const k of keys) if (isNum(e[k]) && Math.abs(e[k]) > lim) err.push(`${at}.${k} out of range`); };
  objList('ore', (e, at) => {
    for (const k of Object.keys(e)) if (!['type', 'rect', 'note'].includes(k)) err.push(`${at}: unknown key "${k}"`);
    if (e.type !== 'ore') err.push(`${at}.type must be "ore"`);
    const r = e.rect;
    if (!(Array.isArray(r) && r.length === 4 && r.every((v) => Number.isInteger(v) && v >= 0 && v < GRID))) err.push(`${at}.rect must be [i0, j0, i1, j1] integers 0..${GRID - 1}`);
    else if (r[2] < r[0] || r[3] < r[1]) err.push(`${at}.rect must have i0 <= i1 and j0 <= j1`);
  });
  objList('starter', (e, at) => {
    for (const k of Object.keys(e)) if (!STATIC_FIELDS[k]) err.push(`${at}: unknown key "${k}"`);
    if (!STARTER_TYPES.includes(e.type)) err.push(`${at}.type "${e.type}" is not a placeable skate piece`);
    for (const k of ['i', 'j']) if (!isNum(e[k]) || e[k] < 0 || e[k] >= GRID) err.push(`${at}.${k} must be a number 0 <= ${k} < ${GRID} (fractional = sub-cell offset)`);
    if (!Number.isInteger(e.rot) || e.rot < 0 || e.rot > 3) err.push(`${at}.rot must be 0..3`);
  });
  const ids = new Set();
  const uniqueId = (e, at) => { if (typeof e.id === 'string') { if (ids.has(e.id)) err.push(`${at}.id "${e.id}" is not unique`); ids.add(e.id); } };
  objList('resources', (e, at) => {
    const fields = RESOURCE_FIELDS[e.type];
    if (!fields) { err.push(`${at}.type "${e.type}" must be one of ${RESOURCE_KINDS.join(', ')}`); return; }
    checkFields(e, at, fields);
    uniqueId(e, at);
    inRange(e, at, ['x', 'z', 'x0', 'z0', 'x1', 'z1']);
    if (e.type === 'carbon' && isNum(e.x0) && isNum(e.x1) && isNum(e.z0) && isNum(e.z1) && (e.x1 <= e.x0 || e.z1 <= e.z0)) err.push(`${at} needs x0 < x1 and z0 < z1`);
    for (const k of ['w', 'h', 'radius', 'span']) if (isNum(e[k]) && !(e[k] > 0)) err.push(`${at}.${k} must be > 0`);
  });
  ids.clear();
  objList('kickers', (e, at) => {
    checkFields(e, at, KICKER_FIELDS);
    uniqueId(e, at);
    inRange(e, at, ['x0', 'z0', 'x1', 'z1']);
    if (!KICKER_HIGH.includes(e.high)) err.push(`${at}.high must be one of ${KICKER_HIGH.join(', ')}`);
    if (isNum(e.x0) && isNum(e.x1) && isNum(e.z0) && isNum(e.z1) && (e.x1 <= e.x0 || e.z1 <= e.z0)) err.push(`${at} needs x0 < x1 and z0 < z1`);
    if (isNum(e.h) && !(e.h > 0 && e.h <= 4)) err.push(`${at}.h must be 0..4`);
  });
  return err;
}

/** Canonical key order per entry so saved files diff cleanly. */
const ORDER = ['type', 'x', 'y', 'z', 'i', 'j', 'ry', 'rot', 's', 'bench', 'wings', 'note'];
const LIST_ORDER = {
  ore: ['type', 'rect', 'note'],
  resources: ['id', 'type', 'zone', 'trick', 'x', 'x0', 'z0', 'x1', 'z1', 'y', 'z', 'nx', 'nz', 'w', 'h', 'radius', 'span', 'axis', 'floorY', 'dropY', 'note'],
  kickers: ['id', 'x0', 'z0', 'x1', 'z1', 'high', 'h', 'aim', 'note'],
};
function ordered(e, order = ORDER) {
  const out = {};
  for (const k of order) if (e[k] !== undefined) out[k] = e[k];
  for (const k of Object.keys(e)) if (!(k in out) && e[k] !== undefined) out[k] = e[k];
  return out;
}
/** Strip float noise (editor math) without touching exact authored values such as Math.PI / 2. */
export function cleanNum(v) {
  if (typeof v !== 'number' || Number.isInteger(v)) return v;
  for (const k of [Math.PI / 2, Math.PI, Math.PI / 4, Math.PI / 12]) {
    const m = v / k;
    if (Math.abs(m - Math.round(m)) < 1e-9) return Math.round(m) * k;
  }
  return Math.round(v * 1e6) / 1e6;
}

/** Normalised deep copy: known keys only, canonical order, cleaned numbers. */
export function normalizeLayout(L) {
  const fix = (e, order) => {
    const o = ordered(e, order);
    for (const k of Object.keys(o)) {
      if (typeof o[k] === 'number') o[k] = cleanNum(o[k]);
      else if (Array.isArray(o[k])) o[k] = o[k].map(cleanNum);
      if (k === 'note' && !o[k]) delete o[k];
    }
    return o;
  };
  const out = { version: LAYOUT_VERSION };
  if (L.about) out.about = L.about;
  out.scenery = {};
  for (const name of Object.keys(SCENERY_LISTS)) out.scenery[name] = (L.scenery?.[name] ?? []).map((e) => fix(e));
  for (const name of STATIC_LISTS) out[name] = (L[name] ?? []).map((e) => fix(e));
  for (const name of FEATURE_LISTS) out[name] = (L[name] ?? []).map((e) => fix(e, LIST_ORDER[name]));
  return out;
}

/** Human-readable JSON: one entry per line inside each list. */
export function formatLayout(L) {
  const N = normalizeLayout(L);
  const line = (e) => '{ ' + Object.entries(e).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v)}`).join(', ') + ' }';
  const list = (arr, ind) => arr.length ? `[\n${arr.map((e) => ind + '  ' + line(e)).join(',\n')}\n${ind}]` : '[]';
  const parts = [`  "version": ${N.version}`];
  if (N.about) parts.push(`  "about": ${JSON.stringify(N.about)}`);
  parts.push(`  "scenery": {\n${Object.entries(N.scenery).map(([k, v]) => `    ${JSON.stringify(k)}: ${list(v, '    ')}`).join(',\n')}\n  }`);
  for (const name of [...STATIC_LISTS, ...FEATURE_LISTS]) parts.push(`  ${JSON.stringify(name)}: ${list(N[name], '  ')}`);
  return `{\n${parts.join(',\n')}\n}\n`;
}
