import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const movingNames = new Set(['ring', 'piston', 'flywheel', 'spool', 'crusher']);
const movable = o => o.userData.machineMotion || o.userData.noBatch || movingNames.has(o.name);

/** Bake stationary children in root-local space; animated subtrees retain their pivots. */
export function mergeStaticMeshes(root) {
  const batches = new Map(), inverse = new THREE.Matrix4();
  root.updateWorldMatrix(true, true); inverse.copy(root.matrixWorld).invert();
  const visit = (o, moving = false, visible = true) => {
    moving ||= !!movable(o); visible &&= o.visible;
    if (o.isMesh && !o.children.length && !moving && visible && !o.isInstancedMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && !o.userData.isOutline) {
      const key = `${o.material.uuid}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}|${o.layers.mask}|${!!o.userData.noOutline}`;
      if (!batches.has(key)) batches.set(key, { source: o, meshes: [], geos: [] });
      const b = batches.get(key), geo = o.geometry.clone();
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      // Normalize attributes without changing UVs; boxes and procedural ramps can share a draw.
      for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
      if (!geo.attributes.normal) geo.computeVertexNormals();
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      const flat = geo.index ? geo.toNonIndexed() : geo;
      if (flat !== geo) geo.dispose();
      b.geos.push(flat); b.meshes.push(o);
    }
    for (const ch of o.children) visit(ch, moving, visible);
  };
  for (const ch of root.children) visit(ch);
  const originals = new Set(), retained = new Set();
  for (const b of batches.values()) {
    const geometry = mergeGeometries(b.geos); b.geos.forEach(g => g.dispose());
    if (!geometry) continue;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    const m = new THREE.Mesh(geometry, b.source.material);
    m.castShadow = b.source.castShadow; m.receiveShadow = b.source.receiveShadow;
    m.renderOrder = b.source.renderOrder; m.layers.mask = b.source.layers.mask;
    m.userData.noOutline = b.source.userData.noOutline;
    m.userData.ownedMaterial = b.meshes.some(o => o.userData.ownedMaterial);
    m.userData.batchedMeshes = b.meshes.length;
    for (const o of b.meshes) {
      o.removeFromParent(); originals.add(o.geometry);
    }
    root.add(m);
  }
  root.traverse(o => { if (o.isMesh) retained.add(o.geometry); });
  for (const geo of originals) if (!retained.has(geo)) geo.dispose();
  const prune = o => { for (const ch of [...o.children]) { prune(ch); if (ch.isGroup && !ch.children.length && !movable(ch)) ch.removeFromParent(); } };
  prune(root);
  return root;
}
