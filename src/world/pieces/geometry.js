import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL } from '../../config.js';
import { toon } from '../../render/toon.js';
import { trimSheet, TRIM } from '../../render/textures.js';

export function block(g, w, h, d, x, y, z, color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toon(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m);
  return m;
}

export function cylinder(g, r, h, x, y, z, color, axis = 'y') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), toon(color));
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m);
  return m;
}

/** Indexed (u,v) surface whose vertices are exactly `height(u,v)` — same fn as physics. */
export function heightField(width, depth, height, nu = 24, nv = 24, mat = null, skirts = true) {
  const pos = [], uv = [], idx = [], hw = width / 2, hd = depth / 2, col = nu + 1;
  for (let iv = 0; iv <= nv; iv++) for (let iu = 0; iu <= nu; iu++) {
    const u = iu * width / nu, v = iv * depth / nv;
    pos.push(u - hw, height(u, v), v - hd); uv.push(u * 0.22, v * 0.22);
  }
  for (let iv = 0; iv < nv; iv++) for (let iu = 0; iu < nu; iu++) {
    const a = iv * col + iu, b = a + 1, c = a + col, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  if (skirts) {
    const skirt = (iu0, iv0, iu1, iv1) => {
      const steps = Math.max(Math.abs(iu1 - iu0), Math.abs(iv1 - iv0));
      for (let k = 0; k < steps; k++) {
        const a = (iv0 + (iv1 - iv0) * k / steps) * col + (iu0 + (iu1 - iu0) * k / steps);
        const b = (iv0 + (iv1 - iv0) * (k + 1) / steps) * col + (iu0 + (iu1 - iu0) * (k + 1) / steps);
        const i = pos.length / 3;
        pos.push(pos[a * 3], 0, pos[a * 3 + 2], pos[b * 3], 0, pos[b * 3 + 2]);
        uv.push(uv[a * 2], uv[a * 2 + 1], uv[b * 2], uv[b * 2 + 1]);
        idx.push(a, i, b, b, i, i + 1);
      }
    };
    skirt(0, 0, nu, 0); skirt(nu, 0, nu, nv); skirt(nu, nv, 0, nv); skirt(0, nv, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat ?? toon(0x777267)); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function ramp(width, depth, height, segments = 16, color = 0x777267) {
  const verts = [], hw = width / 2, hd = depth / 2;
  const tri = (a, b, c) => verts.push(...a, ...b, ...c);
  for (let k = 0; k < segments; k++) {
    const z0 = depth * k / segments, z1 = depth * (k + 1) / segments;
    const h0 = height(z0), h1 = height(z1);
    const a = [-hw, h0, z0 - hd], b = [hw, h0, z0 - hd];
    const c = [-hw, h1, z1 - hd], d = [hw, h1, z1 - hd];
    tri(a, c, b); tri(b, c, d);
    tri([-hw, 0, z0 - hd], c, a); tri([-hw, 0, z0 - hd], [-hw, 0, z1 - hd], c);
    tri([hw, 0, z0 - hd], b, d); tri([hw, 0, z0 - hd], d, [hw, 0, z1 - hd]);
  }
  for (const [z, h, reverse] of [[-hd, height(0), false], [hd, height(depth), true]]) {
    const a = [-hw, 0, z], b = [hw, 0, z], c = [-hw, h, z], d = [hw, h, z];
    if (reverse) { tri(a, b, c); tri(b, d, c); } else { tri(a, c, b); tri(b, c, d); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, toon(color)); m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Meshes use the same local polylines as the graph, including slopes. */
export function grindMesh(def, radius = 0.075, color = 0x8b8170) {
  const geos = [], up = new THREE.Vector3(0, 1, 0);
  for (const path of def.grind ?? []) for (let k = 1; k < path.pts.length; k++) {
    const [u0, v0, y0] = path.pts[k - 1], [u1, v1, y1] = path.pts[k];
    const a = new THREE.Vector3(u0 - def.fw * CELL / 2, y0, v0 - def.fd * CELL / 2);
    const b = new THREE.Vector3(u1 - def.fw * CELL / 2, y1, v1 - def.fd * CELL / 2);
    const len = a.distanceTo(b); if (len < 0.001) continue;
    const geo = new THREE.CylinderGeometry(radius, radius, len + 0.03, 8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); geos.push(geo);
  }
  if (!geos.length) return null;
  const m = new THREE.Mesh(mergeGeometries(geos), toon(color)); geos.forEach(g => g.dispose());
  m.castShadow = true; return m;
}

/** Batch static detail by material before outlining; container ribs cost no extra draws. */
export function batchMeshes(root) {
  const batches = new Map(); root.updateMatrixWorld(true);
  root.traverse(m => {
    if (!m.isMesh || Array.isArray(m.material)) return;
    if (!batches.has(m.material)) batches.set(m.material, []);
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
    // Ramp tops have no UVs; their plain material can share a batch with boxes.
    if (!geo.getAttribute('uv')) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(geo.getAttribute('position').count * 2).fill(0), 2));
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (flat !== geo) geo.dispose();
    batches.get(m.material).push(flat);
  });
  root.traverse(m => { if (m.isMesh) m.geometry.dispose(); }); root.clear();
  for (const [material, geos] of batches) {
    const m = new THREE.Mesh(mergeGeometries(geos), material); geos.forEach(g => g.dispose());
    m.castShadow = true; m.receiveShadow = true; root.add(m);
  }
  return root;
}

export function graffiti(text = 'NO FUTURE') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#77705c'; g.fillRect(0, 0, 512, 256);
  for (let k = 0; k < 80; k++) {
    g.fillStyle = k % 2 ? '#514b3b' : '#948971';
    g.fillRect((k * 97) % 512, (k * 43) % 256, 1 + k % 4, 20 + k % 40);
  }
  g.save(); g.translate(256, 128); g.rotate(-0.08);
  g.font = 'italic 900 55px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#232722';
  g.fillText(text, 0, 8, 450); g.strokeStyle = '#aa5338'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(-200, 38); g.lineTo(190, 19); g.stroke(); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------------------------------------
// Kit pipeline: merged, palette-coloured, Surface-ID-inked geometry on ONE shared cel material.
// Colour / ink id / glow / trim tile are packed into `uv` (see toon.js GW_KIT) so the data
// survives world/batching.js, which keeps only position/normal/uv. Every static kit part in the
// world can therefore merge into a single draw.
// ---------------------------------------------------------------------------------------------
let inkCounter = 2;
/** Next Surface-ID (2..2000, wraps). Adjacent parts with different ids get an ink line. */
export function nextInkId() {
  const id = inkCounter;
  inkCounter = inkCounter >= 2000 ? 2 : inkCounter + 1;
  return id;
}

const _kc = new THREE.Color();
function scaleIndex(s) { return Math.max(0, Math.min(3, Math.round(Math.log2(Math.max(0.5, s) / 0.5)))); }
/** Pack kit attributes into a non-indexed position/normal/uv geometry (consumes `geo`). */
export function packKit(geo, { color = 0xffffff, ink = 1, glow = 0, trim = 0, scale = 1 } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  g.clearGroups();
  const rgb = _kc.set(color).getHex();
  const t = typeof trim === 'string' ? (TRIM[trim] ?? 0) : trim;
  const meta = Math.round(ink) % 2048 + 2048 * Math.max(0, Math.min(7, Math.round(glow * 2))) + 16384 * t + 1048576 * scaleIndex(scale);
  const n = g.attributes.position.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = rgb; uv[i * 2 + 1] = meta; }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

let kitMat = null;
/** Shared kit material: one program, one draw for every static kit mesh it batches with. */
export function kitMaterial() {
  return kitMat ??= toon(0xffffff, { kit: true, trimMap: trimSheet(), emissive: 0xffffff, emissiveIntensity: 1, grime: 0.05, roughness: 0.4 });
}
/** Per-mesh kit material for animated glow parts (world.js drives `emissiveIntensity`). */
export function kitGlowMaterial(intensity = 0.65) {
  return toon(0xffffff, { kit: true, trimMap: trimSheet(), emissive: 0xffffff, emissiveIntensity: intensity, grime: 0, noCache: true });
}

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
/** Collects packed parts in a local space; `.mesh()` merges them into one draw. */
export class Kit {
  constructor() { this.parts = []; }
  get size() { return this.parts.length; }
  /** Add any geometry; `at` = [x,y,z], `rot` = [rx,ry,rz]. Returns the ink id used. */
  add(geo, o = {}) {
    const ink = o.ink ?? nextInkId();
    if (o.at || o.rot || o.scl) {
      _e.set(...(o.rot ?? [0, 0, 0])); _q.setFromEuler(_e);
      _v.set(...(o.at ?? [0, 0, 0])); _s.set(...(o.scl ?? [1, 1, 1]));
      geo.applyMatrix4(_m4.compose(_v, _q, _s));
    }
    if (o.matrix) geo.applyMatrix4(o.matrix);
    this.parts.push(packKit(geo, { ...o, ink }));
    return ink;
  }
  box(w, h, d, x, y, z, o = {}) { return this.add(new THREE.BoxGeometry(w, h, d), { ...o, at: [x, y, z] }); }
  cyl(rt, rb, h, x, y, z, o = {}) { return this.add(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 14, 1, !!o.open), { ...o, at: [x, y, z] }); }
  merge(other) { this.parts.push(...other.parts); other.parts = []; return this; }
  geometry() {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts); this.parts.forEach(p => p.dispose()); this.parts = [];
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  mesh(material = kitMaterial(), { cast = true, receive = true } = {}) {
    const g = this.geometry(); if (!g) return null;
    const m = new THREE.Mesh(g, material); m.castShadow = cast; m.receiveShadow = receive;
    return m;
  }
}

// ---- shape helpers (plain BufferGeometry, centred; feed them to Kit.add) ----
/** Box whose vertical edges are chamfered by `c` (plan octagon), height along +Y, centred. */
export function chamferBox(w, h, d, c = 0.15) {
  c = Math.min(c, w / 2 - 1e-3, d / 2 - 1e-3);
  const hw = w / 2, hd = d / 2, s = new THREE.Shape();
  s.moveTo(-hw + c, -hd); s.lineTo(hw - c, -hd); s.lineTo(hw, -hd + c); s.lineTo(hw, hd - c);
  s.lineTo(hw - c, hd); s.lineTo(-hw + c, hd); s.lineTo(-hw, hd - c); s.lineTo(-hw, -hd + c); s.closePath();
  return prism(s, h);
}
/** Extrude a plan shape upward by h, centred on y. Shape (x, y) maps to world (x, -z). */
export function prism(shape, h) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); g.translate(0, -h / 2, 0);
  return g;
}
/** Extrude a section shape (x, y) along +Z by `len`, centred. */
export function extrude(shape, len) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2); return g;
}
/** Revolve a profile [[r, y], ...] about +Y. */
export function lathe(profile, seg = 16) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-3), y)), seg);
}
/** Stepped tiers [[radius, height], ...] stacked upward from y = 0 (crisp setbacks, flat tops). */
export function tiers(list, seg = 16) {
  const pts = []; let y = 0;
  for (const [r, h] of list) { pts.push([r, y], [r, y + h]); y += h; }
  pts.push([0.001, y]); pts.unshift([0.001, 0]);
  return lathe(pts, seg);
}
/** Swept pipe through points with mitred-looking tight bends. */
export function sweep(points, radius = 0.1, radial = 8) {
  const v = points.map(p => (p.isVector3 ? p : new THREE.Vector3(...p)));
  const path = new THREE.CurvePath();
  for (let k = 1; k < v.length; k++) path.add(new THREE.LineCurve3(v[k - 1], v[k]));
  return new THREE.TubeGeometry(path, Math.max(2, (v.length - 1) * 2), radius, radial, false);
}
/** Helical coil about +Y: radius r, `turns`, total height h, wire radius t. */
export function helix(r, turns, h, t = 0.05, radial = 6) {
  const N = Math.ceil(turns * 24), pts = [];
  for (let i = 0; i <= N; i++) { const a = (i / N) * turns * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, (i / N) * h - h / 2, Math.sin(a) * r)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N, t, radial, false);
}
/** I-beam section (height h, flange width w, thickness t) extruded along Z. */
export function iBeam(len, h = 0.4, w = 0.3, t = 0.07) {
  const s = new THREE.Shape(), hw = w / 2, hh = h / 2, ht = t / 2;
  s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, -hh + t); s.lineTo(ht, -hh + t); s.lineTo(ht, hh - t);
  s.lineTo(hw, hh - t); s.lineTo(hw, hh); s.lineTo(-hw, hh); s.lineTo(-hw, hh - t); s.lineTo(-ht, hh - t);
  s.lineTo(-ht, -hh + t); s.lineTo(-hw, -hh + t); s.closePath();
  return extrude(s, len);
}
/** Trapezoid section (bottom width b, top width t, height h) extruded along Z — A-frames, gussets. */
export function trapezoid(len, b, t, h, offset = 0) {
  const s = new THREE.Shape();
  s.moveTo(-b / 2, 0); s.lineTo(b / 2, 0); s.lineTo(t / 2 + offset, h); s.lineTo(-t / 2 + offset, h); s.closePath();
  return extrude(s, len);
}
/** Turbine/fan blade ring: n twisted boxes around +Y in the XZ plane. */
export function bladeRing(n, rIn, rOut, chord = 0.22, thick = 0.05, pitch = 0.45) {
  const list = [];
  for (let k = 0; k < n; k++) {
    const g = new THREE.BoxGeometry(rOut - rIn, thick, chord);
    g.rotateX(pitch); g.translate((rIn + rOut) / 2, 0, 0); g.rotateY((k / n) * Math.PI * 2);
    list.push(g.toNonIndexed());
  }
  const g = mergeGeometries(list); list.forEach(x => x.dispose()); return g;
}
