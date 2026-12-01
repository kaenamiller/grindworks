// Mineable ore deposits: dark bolted foundry collars with a signature hot-magenta resource
// look nothing else uses — HDR crystals, additive ground wash, a thin light shaft, and a
// handful of rising sparkles. Pulse is one shared uTime (onBeforeRender); no per-frame allocs.
//
// Wiring in world.js (replace the method body with one line):
//   import { buildOreVisuals } from './pieces/ore.js';
//   buildOreVisuals() { buildOreVisuals(this.ore, (x, z) => this.baseHeightAt(x, z), (i, j) => this.cellCenter(i, j), this.oreGroup); }
// Optional (dims a cell once a rail sits on it):
//   this.oreGroup.userData.oreGlow?.update(this.time, this);
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, GRID_W } from '../../config.js';
import { material, concrete } from '../../render/textures.js';

// Signature resource magenta — not snap-guide cyan (#18d8ff) and not UI gold.
const ORE = 0xff3bd0;
const ORE_COL = new THREE.Color(ORE);

const PALETTE = {
  ore: { stain: 0x6a3a58, seed: 44 },
  copper: { stain: 0x5a3858, seed: 45 },
  scrap: { stain: 0x5e3a4a, seed: 46 },
};
const GUN = new THREE.Color(0x1e2736), GUN_HI = new THREE.Color(0x394860), STEEL = new THREE.Color(0xaab8ca);
const AMBER = new THREE.Color(0xffbf1f), BLACK = new THREE.Color(0x14171f);

const SPARK_PER = 5;
const _cFull = new THREE.Color(1, 1, 1);
const _cDim = new THREE.Color(0.32, 0.32, 0.32);

const tint = (geo, c) => {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  geo.deleteAttribute('uv');
  return geo.index ? geo.toNonIndexed() : geo;
};
const boxAt = (w, h, d, x, y, z, c) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

function collarGeometry() {
  const G = CELL * 0.9, RIM = 0.17, TOP = 0.12, inner = G - RIM * 2, parts = [];
  for (const sg of [1, -1]) {
    parts.push(boxAt(G, TOP, RIM, 0, TOP / 2, sg * (G - RIM) / 2, GUN));
    parts.push(boxAt(RIM, TOP, inner, sg * (G - RIM) / 2, TOP / 2, 0, GUN));
    parts.push(boxAt(G - 0.02, 0.02, 0.05, 0, TOP + 0.005, sg * (G / 2 - 0.03), STEEL));
  }
  parts.push(boxAt(inner, 0.02, inner, 0, 0.01, 0, BLACK));
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const cx = sx * (G / 2 - 0.12), cz = sz * (G / 2 - 0.12);
    parts.push(boxAt(0.24, 0.05, 0.24, cx, TOP + 0.025, cz, AMBER));
    for (const o of [-0.06, 0.06]) parts.push(boxAt(0.04, 0.056, 0.26, cx + o, TOP + 0.027, cz, BLACK));
    parts.push(tint(new THREE.CylinderGeometry(0.035, 0.04, 0.04, 6).translate(cx, TOP + 0.07, cz), STEEL));
  }
  parts.push(tint(new THREE.CylinderGeometry(0.34, 0.4, 0.1, 8).translate(0, 0.07, 0), GUN_HI));
  const geo = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return geo;
}

function crystalGeometry() {
  // Central spire + shard ring + thin inner veins (same mesh, HDR material does the glow).
  const parts = [], add = (r, h, x, z, tilt, rot, y0 = 0.1) => {
    const g = new THREE.ConeGeometry(r, h, 5).translate(0, h / 2, 0);
    g.rotateY(rot); g.rotateZ(tilt); g.translate(x, y0, z);
    g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(0.2, 1.12, 0, 0, 0, 0.3);
  add(0.07, 1.28, 0.02, -0.03, 0.08, 1.1, 0.12);
  const n = 5;
  for (let k = 0; k < n; k++) {
    const a = k / n * Math.PI * 2 + 0.4, d = 0.34;
    add(0.11, 0.55 + (k % 2) * 0.18, Math.cos(a) * d, Math.sin(a) * d, (k % 2 ? 0.2 : -0.2), k * 1.3);
    add(0.035, 0.72 + (k % 3) * 0.12, Math.cos(a) * (d * 0.55), Math.sin(a) * (d * 0.55), 0.12 * (k % 2 ? 1 : -1), k);
  }
  const geo = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return geo;
}

function glowDiscGeometry() {
  const g = new THREE.CircleGeometry(CELL * 0.62, 20);
  g.rotateX(-Math.PI / 2);
  return g;
}

function shaftGeometry() {
  return new THREE.CylinderGeometry(0.05, 0.22, 2.6, 8, 1, true).translate(0, 1.45, 0);
}

function instancedVS() {
  // instanceMatrix / instanceColor are injected by WebGLProgram for InstancedMesh.
  return `
    varying vec2 vUv;
    varying float vDim;
    varying float vY;
    void main() {
      vUv = uv;
      vY = position.y;
      vDim = 1.0;
      #ifdef USE_INSTANCING_COLOR
        vDim = instanceColor.r;
      #endif
      #ifdef USE_INSTANCING
        vec4 w = instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * w;
      #else
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #endif
    }
  `;
}

function makeGlowMats(uTime) {
  const uCol = { value: ORE_COL.clone() };
  const disc = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol },
    vertexShader: instancedVS(),
    fragmentShader: `
      uniform vec3 uCol; uniform float uTime;
      varying vec2 vUv; varying float vDim;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float pulse = 0.82 + 0.18 * sin(uTime * 1.35);
        float core = smoothstep(1.0, 0.12, r);
        vec3 c = uCol * (1.9 * core * pulse * vDim);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    toneMapped: false,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shaft = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: instancedVS(),
    fragmentShader: `
      uniform vec3 uCol; uniform float uTime;
      varying vec2 vUv; varying float vDim; varying float vY;
      void main() {
        float h = clamp(vY / 2.6, 0.0, 1.0);
        float pulse = 0.7 + 0.3 * sin(uTime * 1.35 + vUv.x * 6.0);
        float a = pow(1.0 - h, 1.35) * (0.22 + 0.18 * pulse) * vDim;
        gl_FragColor = vec4(uCol * 1.7, a);
      }
    `,
  });
  disc.userData.ownedMaterial = true;
  shaft.userData.ownedMaterial = true;
  return { disc, shaft };
}

function makeSparkleMat(uTime) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uCol: { value: ORE_COL.clone() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `
      uniform float uTime;
      attribute float aSeed;
      attribute float aDim;
      varying float vA;
      void main() {
        float t = fract(uTime * 0.32 + aSeed);
        vec3 p = position;
        p.x += sin(uTime * 1.7 + aSeed * 6.28) * 0.07;
        p.z += cos(uTime * 1.3 + aSeed * 4.1) * 0.07;
        p.y += t * 1.55;
        vA = (1.0 - t) * (1.0 - t) * aDim;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (5.0 + vA * 7.0) * (1.4 / -mv.z);
      }
    `,
    fragmentShader: `
      uniform vec3 uCol;
      varying float vA;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = dot(p, p);
        if (d > 1.0) discard;
        float core = exp(-d * 3.2);
        gl_FragColor = vec4(uCol * 2.1 * core, vA * core);
      }
    `,
  });
  mat.userData.ownedMaterial = true;
  return mat;
}

function disposeOwned(obj) {
  obj.traverse(o => {
    o.geometry?.dispose?.();
    if (o.material?.userData?.ownedMaterial) o.material.dispose();
  });
}

const SPARK_DIM = 0.22;

function pulseGlow(state, t) {
  state.uTime.value = t;
  const k = 1.7 + 0.32 * Math.sin(t * 1.35);
  state.crystalMat.color.setRGB(ORE_COL.r * k, ORE_COL.g * k, ORE_COL.b * k);
}

/** Rail occupancy → GPU buffers. Compares Uint8 flags, not Float32 vs JS doubles. */
function syncRailDim(state, world) {
  if (!world?.railAtCell) return;
  for (const set of state.sets) {
    const { cells, meshes, dimmed } = set;
    let dirty = false;
    for (let i = 0; i < cells.length; i++) {
      const next = world.railAtCell(cells[i]) ? 1 : 0;
      if (dimmed[i] === next) continue;
      dimmed[i] = next;
      dirty = true;
      const col = next ? _cDim : _cFull;
      for (const mesh of meshes) mesh.setColorAt(i, col);
    }
    if (dirty) for (const mesh of meshes) mesh.instanceColor.needsUpdate = true;
  }
  const dAttr = state.sparkle?.geometry?.attributes?.aDim;
  if (!dAttr || !state.sparkleCells) return;
  const arr = dAttr.array, flags = state.sparkleDimmed;
  let dirty = false;
  for (let i = 0; i < state.sparkleCells.length; i++) {
    const next = world.railAtCell(state.sparkleCells[i]) ? 1 : 0;
    if (flags[i] === next) continue;
    flags[i] = next;
    arr[i] = next ? SPARK_DIM : 1;
    dirty = true;
  }
  if (dirty) dAttr.needsUpdate = true;
}

/**
 * @param {Map<number,string>} ore  cell index -> 'ore' | 'copper' | 'scrap'
 * @param {(x:number,z:number)=>number} baseHeightAt
 * @param {(i:number,j:number)=>{x:number,z:number}} cellCenter
 * @param {THREE.Group} [oreGroup]  if given, meshes are added to it (existing children are removed + disposed)
 * @returns {THREE.Object3D[]} the meshes created
 */
export function buildOreVisuals(ore, baseHeightAt, cellCenter, oreGroup) {
  if (oreGroup) {
    for (const ch of [...oreGroup.children]) {
      oreGroup.remove(ch);
      disposeOwned(ch);
    }
    oreGroup.userData.oreGlow = null;
  }
  const out = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const flatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), up = new THREE.Vector3(0, 1, 0);
  const collarGeo = collarGeometry(), crystalGeo = crystalGeometry();
  const discGeo = glowDiscGeometry(), shaftGeo = shaftGeometry();
  const frameMat = material('metal', { color: 0xffffff, vertexColors: true, roughness: .55, metalness: .5, grime: .05, wear: 0 });
  const uTime = { value: 0 };
  const glowMats = makeGlowMats(uTime);
  const crystalMat = new THREE.MeshBasicMaterial({ color: ORE_COL.clone().multiplyScalar(1.85), toneMapped: false });
  crystalMat.userData.ownedMaterial = true;
  let seed = 11;
  const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };

  const sets = [];
  const sparkPos = [], sparkSeed = [], sparkDim = [], sparkleCells = [];

  for (const type of Object.keys(PALETTE)) {
    const cells = [...ore].filter(([, t]) => t === type).map(([ci]) => ci);
    if (!cells.length) continue;
    const P = PALETTE[type];
    const frames = new THREE.InstancedMesh(collarGeo.clone(), frameMat, cells.length);
    const crystals = new THREE.InstancedMesh(crystalGeo.clone(), crystalMat, cells.length);
    const glow = new THREE.InstancedMesh(discGeo.clone(), glowMats.disc, cells.length);
    const shafts = new THREE.InstancedMesh(shaftGeo.clone(), glowMats.shaft, cells.length);
    const decals = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(CELL * 0.98, CELL * 0.98),
      new THREE.MeshBasicMaterial({ map: concrete({ seed: P.seed, stains: true, cracks: false }), color: P.stain, transparent: true, opacity: .4, depthWrite: false }),
      cells.length,
    );
    decals.userData.ownedMaterial = true;
    frames.castShadow = true; frames.receiveShadow = true; crystals.castShadow = true;
    glow.renderOrder = 1; shafts.renderOrder = 2;
    const dimmed = new Uint8Array(cells.length);
    let k = 0;
    for (const ci of cells) {
      const i = ci % GRID_W, j = Math.floor(ci / GRID_W), c = cellCenter(i, j), by = baseHeightAt(c.x, c.z);
      m.compose(pos.set(c.x, by + 0.012, c.z), q.copy(flatQ).premultiply(new THREE.Quaternion().setFromAxisAngle(up, Math.floor(rnd() * 4) * Math.PI / 2)), s.set(1, 1, 1));
      decals.setMatrixAt(k, m);
      m.compose(pos.set(c.x, by + 0.03, c.z), q.setFromAxisAngle(up, 0), s);
      glow.setMatrixAt(k, m);
      m.compose(pos.set(c.x, by, c.z), q.setFromAxisAngle(up, (i + j) % 2 ? Math.PI / 2 : 0), s);
      frames.setMatrixAt(k, m);
      m.compose(pos.set(c.x, by, c.z), q.setFromAxisAngle(up, rnd() * Math.PI * 2), s);
      crystals.setMatrixAt(k, m);
      shafts.setMatrixAt(k, m);
      crystals.setColorAt(k, _cFull);
      glow.setColorAt(k, _cFull);
      shafts.setColorAt(k, _cFull);
      for (let p = 0; p < SPARK_PER; p++) {
        sparkPos.push(c.x + (rnd() - 0.5) * 0.55, by + 0.35 + rnd() * 0.35, c.z + (rnd() - 0.5) * 0.55);
        sparkSeed.push(rnd());
        sparkDim.push(1);
        sparkleCells.push(ci);
      }
      k++;
    }
    crystals.instanceColor.needsUpdate = true;
    glow.instanceColor.needsUpdate = true;
    shafts.instanceColor.needsUpdate = true;
    crystals.userData.oreType = type;
    oreGroup?.add(decals, glow, frames, crystals, shafts);
    out.push(decals, glow, frames, crystals, shafts);
    sets.push({ cells, dimmed, meshes: [crystals, glow, shafts] });
  }

  let sparkle = null;
  if (sparkPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(sparkPos, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(sparkSeed, 1));
    geo.setAttribute('aDim', new THREE.Float32BufferAttribute(sparkDim, 1));
    sparkle = new THREE.Points(geo, makeSparkleMat(uTime));
    sparkle.frustumCulled = false;
    sparkle.renderOrder = 3;
    oreGroup?.add(sparkle);
    out.push(sparkle);
  }

  const sparkleDimmed = new Uint8Array(sparkleCells.length);
  const state = { uTime, crystalMat, sets, sparkle, sparkleCells, sparkleDimmed };
  // Pulse + rail dim share World.update's clock (world.js calls oreGlow.update). No onBeforeRender.
  if (oreGroup) {
    oreGroup.userData.oreGlow = {
      update(t, world) {
        pulseGlow(state, t);
        syncRailDim(state, world);
      },
    };
  }

  collarGeo.dispose(); crystalGeo.dispose(); discGeo.dispose(); shaftGeo.dispose();
  return out;
}

/** Call from World.update so rail-on-ore cells dim. Safe no-op if visuals were not built. */
export function updateOreVisuals(oreGroup, time, world) {
  oreGroup?.userData.oreGlow?.update(time, world);
}
