// Level Designer Console: data helpers for the "feature" lists of level-layout.json that aren't kit art or grid statics:
// ore pits (`ore`, inclusive cell rects), terrain-baked launch kickers (`kickers`, world-metre rects) and the
// trick-gated resource nodes (`resources`: copper wall conduits, carbon blast grates, resin flip-pod clusters).
// Pure data math (no scene access): pose / pick box / move / rotate / translate / new-entry templates. The editor
// (app.js) owns the live rebuilds.
import { CELL, HALF_W, HALF_H, GRID_W, GRID_H } from '../config.js';
import { KICKER_HIGH } from './layoutSchema.js';
import { cleanNum } from './layoutSchema.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => cleanNum(Math.round(v * 100) / 100);

/** Palette / inspector metadata. Keyed by list ('ore', 'kickers') or resource type. */
export const FEATURE_KINDS = {
  ore: { list: 'ore', label: 'Ore Pit', plural: 'Ore Pits', color: '#ff3bd0',
    blurb: 'Sunken iron ore excavation (inclusive cell rect): steel containment box, grindable rim coping, guard barriers. ore[0] is the tutorial seam.' },
  kickers: { list: 'kickers', label: 'Terrain Kicker', plural: 'Terrain Kickers', color: '#e8d84a',
    blurb: 'Smooth launch wedge baked into the terrain heightfield (world-metre footprint, snaps like everything else), rising h metres toward the `high` lip edge. Needs a rebake (B) after edits.' },
  copper: { list: 'resources', type: 'copper', label: 'Copper Conduit', plural: 'Copper Conduits', color: '#ff8c42', trick: 'grab',
    blurb: 'Trick-gated copper node: conduit bolted up a wall, harvested with a vert grab. (nx, nz) = outward wall normal.' },
  carbon: { list: 'resources', type: 'carbon', label: 'Carbon Blast Grate', plural: 'Carbon Blast Grates', color: '#9aa7b8', trick: 'manual',
    blurb: 'Trick-gated carbon node: flush steaming blast grate, manual its full length (`axis`) to vent carbon.' },
  resin: { list: 'resources', type: 'resin', label: 'Resin Flip-Pods', plural: 'Resin Flip-Pods', color: '#7df07a', trick: 'flip',
    blurb: 'Trick-gated resin node: pod cluster hanging over a lip / runway; kick, flip or spin through it.' },
};
export const featureKind = (list, e) => FEATURE_KINDS[list === 'resources' ? e?.type : list];

// ---------------------------------------------------------------------------------------------- ore (cells)
export const oreWorldRect = ([i0, j0, i1, j1]) => ({ x0: -HALF_W + i0 * CELL, z0: -HALF_H + j0 * CELL, x1: -HALF_W + (i1 + 1) * CELL, z1: -HALF_H + (j1 + 1) * CELL });
function oreAt(W, D, cx, cz) {
  const i0 = clamp(Math.round((cx + HALF_W) / CELL - W / 2), 0, GRID_W - W), j0 = clamp(Math.round((cz + HALF_H) / CELL - D / 2), 0, GRID_H - D);
  return [i0, j0, i0 + W - 1, j0 + D - 1];
}

// ---------------------------------------------------------------------------------------------- generic rect helpers
const rectOf = (list, e) => (list === 'ore' ? oreWorldRect(e.rect) : e);
const center = (r) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });

/** World pose { x, y, z, ry, s } (pick box + overlays are in this frame). */
export function featurePose(list, e, groundAt) {
  if (list === 'ore' || list === 'kickers' || e.type === 'carbon') {
    const r = rectOf(list, e), c = center(r);
    let y = e.type === 'carbon' ? e.y : groundAt(c.x, c.z);
    if (list === 'kickers') {
      // the deck at the toe, just outside the wedge (the baked heightfield under it already carries the ramp)
      const t = { '+x': [r.x0 - 0.6, c.z], '-x': [r.x1 + 0.6, c.z], '+z': [c.x, r.z0 - 0.6], '-z': [c.x, r.z1 + 0.6] }[e.high] ?? [c.x, c.z];
      y = groundAt(t[0], t[1]);
    }
    return { x: c.x, y, z: c.z, ry: 0, s: 1 };
  }
  if (e.type === 'copper') return { x: e.x, y: e.y, z: e.z, ry: Math.atan2(e.nx ?? 1, e.nz ?? 0), s: 1 };
  return { x: e.x, y: e.y, z: e.z, ry: e.axis === 'z' ? Math.PI / 2 : 0, s: 1 };   // resin: local X runs along `axis`
}

/** Local pick box [min, max] in the pose frame. */
export function featureBox(list, e) {
  if (list === 'ore' || list === 'kickers' || e.type === 'carbon') {
    const r = rectOf(list, e), hx = (r.x1 - r.x0) / 2, hz = (r.z1 - r.z0) / 2;
    if (list === 'ore') return [[-hx - 1, -2.6, -hz - 1], [hx + 1, 1.3, hz + 1]];
    if (list === 'kickers') return [[-hx, -0.1, -hz], [hx, e.h + 0.15, hz]];
    return [[-hx, -0.15, -hz], [hx, 0.55, hz]];
  }
  if (e.type === 'copper') return [[-e.w / 2 - 0.2, -e.h / 2 - 0.25, -0.35], [e.w / 2 + 0.2, e.h / 2 + 0.25, 0.9]];
  const a = e.span / 2 + e.radius, c = e.radius + 0.2;
  return [[-a, -c, -c], [a, c, c]];
}

/** Move entry so its pose centre lands on (x, z). `snap(v)` rounds a world coordinate to the editor's snap step. */
export function featureMoveTo(list, e, x, z, snap) {
  if (list === 'ore') {
    const [i0, j0, i1, j1] = e.rect;
    e.rect = oreAt(i1 - i0 + 1, j1 - j0 + 1, x, z);
    return;
  }
  if (list === 'kickers' || e.type === 'carbon') {
    // the rect's min corner snaps to the editor step (2 m / 1 m / 0.5 m / 0.25 m / Free). Whole-metre corners keep
    // every 1 m terrain quad under the wedge sunk beneath its smooth skin; sub-metre corners are allowed for alignment.
    const w = e.x1 - e.x0, d = e.z1 - e.z0;
    e.x0 = snap.v(x - w / 2); e.x1 = cleanNum(e.x0 + w);
    e.z0 = snap.v(z - d / 2); e.z1 = cleanNum(e.z0 + d);
    return;
  }
  e.x = snap.v(x); e.z = snap.v(z);
}

/** Shift by world metres (ore: whole cells). */
export function featureTranslate(list, e, dx, dz) {
  if (list === 'ore') {
    const di = Math.round(dx / CELL), dj = Math.round(dz / CELL), [i0, j0, i1, j1] = e.rect;
    const si = clamp(di, -i0, GRID_W - 1 - i1), sj = clamp(dj, -j0, GRID_H - 1 - j1);
    e.rect = [i0 + si, j0 + sj, i1 + si, j1 + sj];
    return;
  }
  if (list === 'kickers' || e.type === 'carbon') {
    e.x0 = cleanNum(e.x0 + dx); e.x1 = cleanNum(e.x1 + dx); e.z0 = cleanNum(e.z0 + dz); e.z1 = cleanNum(e.z1 + dz);
    return;
  }
  e.x = cleanNum(e.x + dx); e.z = cleanNum(e.z + dz);
}

/** Quarter turn (dir +1 / -1). Rects swap width / depth around their centre. */
export function featureRotate(list, e, dir) {
  if (list === 'ore') {
    const [i0, j0, i1, j1] = e.rect, c = center(oreWorldRect(e.rect));
    e.rect = oreAt(j1 - j0 + 1, i1 - i0 + 1, c.x, c.z);
    return;
  }
  if (list === 'kickers' || e.type === 'carbon') {
    // turn about the exact centre (no whole-metre rounding: a kicker placed on a sub-metre snap stays put)
    const c = center(e), w = e.x1 - e.x0, d = e.z1 - e.z0;
    e.x0 = cleanNum(c.x - d / 2); e.x1 = cleanNum(e.x0 + d);
    e.z0 = cleanNum(c.z - w / 2); e.z1 = cleanNum(e.z0 + w);
    if (list === 'kickers') { const k = KICKER_HIGH.indexOf(e.high); e.high = KICKER_HIGH[(k + (dir > 0 ? 1 : 3)) % 4]; }
    else e.axis = e.axis === 'x' ? 'z' : 'x';
    return;
  }
  if (e.type === 'copper') {
    const a = Math.atan2(e.nx, e.nz) + (dir > 0 ? 1 : -1) * Math.PI / 2;
    e.nx = r2(Math.sin(a)) || 0; e.nz = r2(Math.cos(a)) || 0;
    return;
  }
  e.axis = e.axis === 'x' ? 'z' : 'x';
}

/** Footprint size (world m) shown / edited in the inspector: [w (x), d (z)]. */
export function featureSize(list, e) {
  if (list === 'ore') return [(e.rect[2] - e.rect[0] + 1) * CELL, (e.rect[3] - e.rect[1] + 1) * CELL];
  if (list === 'kickers' || e.type === 'carbon') return [e.x1 - e.x0, e.z1 - e.z0];
  return null;
}
/** Resize around the centre. Ore: cells (w, d >= 1); kickers: whole metres; carbon: free. */
export function featureResize(list, e, w, d) {
  if (list === 'ore') {
    const c = center(oreWorldRect(e.rect));
    e.rect = oreAt(clamp(Math.round(w), 1, 40), clamp(Math.round(d), 1, 40), c.x, c.z);
    return;
  }
  const c = center(e);
  if (list === 'kickers') { w = clamp(Math.round(w), 1, 30); d = clamp(Math.round(d), 1, 30); }
  else { w = clamp(w, 0.5, 80); d = clamp(d, 0.5, 80); }
  e.x0 = cleanNum(c.x - w / 2); e.x1 = cleanNum(e.x0 + w);
  e.z0 = cleanNum(c.z - d / 2); e.z1 = cleanNum(e.z0 + d);
}

/** A fresh entry centred on (x, z) over ground y, turned `rot` quarter turns. `ids` = ids already taken. */
export function featureTemplate(kind, x, z, y, rot, { ids = new Set(), zone = 'dock', snap } = {}) {
  const uid = (base) => { let n = 1; while (ids.has(`${base}-${n}`)) n++; return `${base}-${n}`; };
  let e;
  if (kind === 'ore') e = { type: 'ore', rect: [0, 0, 3, 2] };
  else if (kind === 'kickers') e = { id: uid('kicker'), x0: 0, z0: 0, x1: 4, z1: 4, high: '+x', h: 0.8 };
  else if (kind === 'copper') e = { id: uid('copper'), type: 'copper', zone, trick: 'grab', x: 0, y: r2(y + 4.5), z: 0, nx: 1, nz: 0, w: 3.2, h: 1.4, floorY: r2(y) };
  else if (kind === 'carbon') e = { id: uid('carbon'), type: 'carbon', zone, trick: 'manual', x0: 0, z0: 0, x1: 16, z1: 6, y: r2(y), axis: 'x' };
  else if (kind === 'resin') e = { id: uid('resin'), type: 'resin', zone, trick: 'flip', x: 0, y: r2(y + 3.2), z: 0, radius: 1.3, span: 5, axis: 'x', floorY: r2(y) };
  else return null;
  const list = FEATURE_KINDS[kind].list;
  for (let k = 0; k < ((rot % 4) + 4) % 4; k++) featureRotate(list, e, 1);
  featureMoveTo(list, e, x, z, snap);
  return e;
}

/** Ids in use in a list (resources / kickers). */
export const takenIds = (arr) => new Set((arr ?? []).map((e) => e.id));
