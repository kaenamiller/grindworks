import * as THREE from 'three';
import { fencePanels, fenceGeometry, frameMaterial } from './zones.js';

const FALL_TIME = 1.2, OVERLAY_LIFT = .14;
const KIND_COLORS = { rail: 0xffdf54, ledge: 0xf4f0db, coping: 0x57e1ec, pipe: 0xffa64a };
const BOLD_KIND_COLORS = { rail: 0xffe03a, ledge: 0x5cff96, coping: 0x2ef2ff, pipe: 0xff8c32 };
const overlayMaterial = new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: .95, depthWrite: false });
const matrix = new THREE.Matrix4(), hinge = new THREE.Object3D();
let dustTexture;
function dustMap() {
  if (dustTexture) return dustTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gradient = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(204,186,151,.55)'); gradient.addColorStop(.4, 'rgba(171,153,124,.3)'); gradient.addColorStop(1, 'rgba(151,133,105,0)');
  g.fillStyle = gradient; g.fillRect(0, 0, 64, 64);
  dustTexture = new THREE.CanvasTexture(c); dustTexture.colorSpace = THREE.SRGBColorSpace; return dustTexture;
}

/** Sink the emptied prop while dust spreads from its footprint. */
export function scrapCollapse(mesh) {
  const root = new THREE.Group(); root.name = 'Scrap collapse';
  mesh.parent.add(root); root.add(mesh);
  const { x, y, z } = mesh.position;
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array(7 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', points);
  const dust = new THREE.Points(geometry, new THREE.PointsMaterial({ map: dustMap(), color: 0xe0bf96, size: 1, transparent: true, opacity: 0, depthWrite: false }));
  dust.userData.ownedMaterial = true; dust.frustumCulled = false; root.add(dust);
  let t = 0;
  return { root, update(dt) {
    t += dt;
    const f = Math.min(1, t / .65), sink = Math.min(1, f * 1.35);
    mesh.scale.setScalar(1 - sink); mesh.position.y = y - sink * .55;
    for (let k = 0; k < points.count; k++) {
      const a = k * 2.4, r = (.35 + f * 1.45) * (k % 2 ? .65 : 1);
      points.setXYZ(k, x + Math.cos(a) * r, y + .12 + f * (.5 + k % 3 * .18), z + Math.sin(a) * r);
    }
    points.needsUpdate = true;
    dust.material.size = .8 + f * 2.3; dust.material.opacity = Math.sin(Math.PI * f) * .9;
    return f >= 1;
  } };
}

/** One vertex-colored draw for paths, sparks and welded-node rings (or bold 3D tubes in the Level Editor). */
export function grindOverlay(graph, { bold = false } = {}) {
  const { nodes, edges } = graph;
  if (bold) {
    const root = new THREE.Group();
    root.name = 'Grind paths (editor bold)';
    if (!edges.length) return root;
    const lift = 0.08;
    const tubeGeo = new THREE.CylinderGeometry(0.068, 0.068, 1, 6, 1, false);
    const xrayGeo = new THREE.CylinderGeometry(0.048, 0.048, 1, 6, 1, false);
    const solidMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    const xrayMat = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false });
    const solidMesh = new THREE.InstancedMesh(tubeGeo, solidMat, edges.length);
    const xrayMesh = new THREE.InstancedMesh(xrayGeo, xrayMat, edges.length);
    solidMesh.renderOrder = 10; xrayMesh.renderOrder = 9;
    solidMesh.raycast = () => {}; xrayMesh.raycast = () => {};
    solidMesh.userData.ownedMaterial = true; xrayMesh.userData.ownedMaterial = true;
    solidMesh.frustumCulled = false; xrayMesh.frustumCulled = false;

    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), mid = new THREE.Vector3();
    const quat = new THREE.Quaternion(), scale = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      const a = nodes[edge.a].p, b = nodes[edge.b].p;
      const scrap = edge.piece?.def?.yields === 'scrap';
      col.setHex(scrap ? 0xff5c6c : BOLD_KIND_COLORS[edge.kind] ?? BOLD_KIND_COLORS.ledge);
      dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
      const len = dir.length();
      mid.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + lift, (a.z + b.z) * 0.5);
      if (len > 1e-4) quat.setFromUnitVectors(up, dir.multiplyScalar(1 / len)); else quat.identity();
      scale.set(1, Math.max(len, 0.01), 1);
      matrix.compose(mid, quat, scale);
      solidMesh.setMatrixAt(i, matrix);
      xrayMesh.setMatrixAt(i, matrix);
      solidMesh.setColorAt(i, col);
      xrayMesh.setColorAt(i, col);
    }
    solidMesh.instanceMatrix.needsUpdate = true; xrayMesh.instanceMatrix.needsUpdate = true;
    if (solidMesh.instanceColor) solidMesh.instanceColor.needsUpdate = true;
    if (xrayMesh.instanceColor) xrayMesh.instanceColor.needsUpdate = true;
    root.add(xrayMesh, solidMesh);

    // Endpoint caps & welded cross-piece junction markers
    const markers = [];
    for (const node of nodes) {
      if (!node.edges.length) continue;
      const welded = new Set(node.edges.map(k => edges[k].piece?.id)).size >= 2;
      if (welded || node.isEnd) markers.push({ p: node.p, welded, edge: edges[node.edges[0]] });
    }
    if (markers.length) {
      const dotGeo = new THREE.SphereGeometry(1, 8, 6);
      const dotMat = new THREE.MeshBasicMaterial({ toneMapped: false, depthTest: false, depthWrite: false, transparent: true, opacity: 0.92 });
      const dots = new THREE.InstancedMesh(dotGeo, dotMat, markers.length);
      dots.renderOrder = 11; dots.raycast = () => {}; dots.userData.ownedMaterial = true; dots.frustumCulled = false;
      quat.identity();
      for (let i = 0; i < markers.length; i++) {
        const m = markers[i];
        const r = m.welded ? 0.16 : 0.105;
        mid.set(m.p.x, m.p.y + lift, m.p.z);
        scale.set(r, r, r);
        matrix.compose(mid, quat, scale);
        dots.setMatrixAt(i, matrix);
        col.setHex(m.welded ? 0xc8ff54 : (m.edge?.piece?.def?.yields === 'scrap' ? 0xff5c6c : BOLD_KIND_COLORS[m.edge?.kind] ?? BOLD_KIND_COLORS.ledge));
        dots.setColorAt(i, col);
      }
      dots.instanceMatrix.needsUpdate = true;
      if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
      root.add(dots);
    }
    return root;
  }

  const positions = [], colors = [];
  const line = (a, b, color) => { positions.push(...a, ...b); colors.push(color.r, color.g, color.b, color.r, color.g, color.b); };
  edges.forEach((edge, k) => {
    const a = nodes[edge.a].p, b = nodes[edge.b].p, scrap = edge.piece?.def?.yields === 'scrap';
    const color = new THREE.Color(scrap ? 0xf27951 : KIND_COLORS[edge.kind] ?? KIND_COLORS.ledge).multiplyScalar(1.25);
    const at = t => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + OVERLAY_LIFT, a.z + (b.z - a.z) * t];
    for (let d = 0; d < edge.len; d += .38) line(at(d / edge.len), at(Math.min(d + .25, edge.len) / edge.len), color);
    if (scrap) for (let d = .6; d < edge.len; d += 1.7) {
      const p = at(d / edge.len), sign = k % 2 ? 1 : -1;
      line(p, [p[0] + .12 * sign, p[1] + .23, p[2] + .08], color);
      line(p, [p[0] - .09 * sign, p[1] + .12, p[2] - .15], color);
    }
  });
  for (const node of nodes) {
    if (new Set(node.edges.map(k => edges[k].piece?.id)).size < 2) continue;
    const color = new THREE.Color(0xc8ff88).multiplyScalar(1.2), p = node.p;
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6, b = (k + 1) * Math.PI / 6;
      line([p.x + Math.cos(a) * .18, p.y + OVERLAY_LIFT, p.z + Math.sin(a) * .18], [p.x + Math.cos(b) * .18, p.y + OVERLAY_LIFT, p.z + Math.sin(b) * .18], color);
    }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geometry.computeBoundingSphere();
  const mesh = new THREE.LineSegments(geometry, overlayMaterial); mesh.name = 'Grind paths and welded junctions'; mesh.raycast = () => {}; return mesh;
}

/** Animate only boundary cells which disappear. Remaining locked wings keep their fences. */
export function fallingFences(before, after, materials) {
  const removed = new Map();
  for (const [key, cells] of before) {
    const lost = new Set([...cells].filter(k => !after.get(key)?.has(k)));
    if (lost.size) removed.set(key, lost);
  }
  const panels = fencePanels(removed), root = new THREE.Group(), batches = [], owned = [];
  const key = p => `${p.axis}:${p.line}:${p.start}:${p.end}`;
  const oldBoards = new Set(fencePanels(before).filter(p => p.board).map(key));
  for (const p of panels) p.board = oldBoards.has(key(p));
  const fade = m => { const clone = m.clone(); clone.transparent = true; clone.depthWrite = false; clone.alphaTest = .01; owned.push(clone); return clone; };
  const mats = { chain: fade(materials.chain), frame: fade(frameMaterial), board: fade(materials.board) };
  for (const len of new Set(panels.map(p => p.len))) {
    const geometry = fenceGeometry(len), same = panels.filter(p => p.len === len);
    for (const kind of ['chain', 'frame', 'board']) {
      const source = kind === 'board' ? same.filter(p => p.board) : same;
      if (!source.length) { geometry[kind].dispose(); continue; }
      const mesh = new THREE.InstancedMesh(geometry[kind], mats[kind], source.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.userData.ownedMaterial = true;
      root.add(mesh); batches.push({ mesh, panels: source });
    }
  }
  for (const m of owned) if (!batches.some(b => b.mesh.material === m)) m.dispose();
  // Points are camera-facing billboard sprites, in one draw rather than one Sprite per puff.
  const puffCount = Math.min(18, panels.length), positions = new Float32Array(puffCount * 3), origins = [];
  for (let k = 0; k < puffCount; k++) { const p = panels[Math.floor(k * panels.length / puffCount)]; origins.push([p.x, .12, p.z]); }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  const dust = new THREE.Points(geometry, new THREE.PointsMaterial({ map: dustMap(), color: 0xbcab8b, size: 1, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  dust.userData.ownedMaterial = true; dust.frustumCulled = false; root.add(dust);
  const effect = { root, t: 0, duration: FALL_TIME, update(dt) {
    this.t = Math.min(FALL_TIME, this.t + dt); const f = this.t / FALL_TIME;
    for (const batch of batches) {
      batch.panels.forEach((p, k) => {
        const stagger = ((p.start + p.line) % 5) * .018, t = Math.max(0, Math.min(1, (f - stagger) / (1 - stagger)));
        const ease = t * t * (3 - 2 * t), yaw = p.axis === 'x' ? Math.PI / 2 : 0;
        hinge.position.set(p.x, .02, p.z); hinge.rotation.set(0, yaw, 0); hinge.rotateX(ease * Math.PI * .52);
        hinge.updateMatrix(); matrix.copy(hinge.matrix); batch.mesh.setMatrixAt(k, matrix);
      }); batch.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const mat of owned) mat.opacity = 1 - Math.max(0, (f - .45) / .55);
    const a = dust.geometry.attributes.position;
    origins.forEach(([x, y, z], k) => { a.setXYZ(k, x + Math.sin(k * 13) * f * .7, y + f * .85, z + Math.cos(k * 7) * f * .7); }); a.needsUpdate = true;
    dust.material.size = 1 + f * 3.4; dust.material.opacity = Math.sin(Math.PI * f) * .8;
    return f >= 1;
  } };
  effect.update(0); root.name = 'Falling factory boundary'; return effect;
}
