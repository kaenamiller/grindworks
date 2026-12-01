// Renders real 3D thumbnails (96x72 PNG data URLs) of every buildable piece.
// Usage (for hud.js hotbar wiring):
//   import { getPieceIcon, getPieceIcons, warmPieceIcons } from './pieceIcons.js';
//   img.src = getPieceIcon('rail');   // data URL, or '' if unavailable
// The offscreen renderer and all temp GPU resources are disposed after generation.
import * as THREE from 'three';
import { buildPieceMesh, PIECES, PIECE_ORDER } from '../world/pieces.js';

const W = 96, H = 72;
let cache = null;

function disposeTree(root) {
  // Only dispose geometries; materials/textures may be shared with the main scene's WebGL context,
  // and renderer.dispose() + forceContextLoss() releases all offscreen GL allocations safely.
  root.traverse((o) => {
    o.geometry?.dispose?.();
  });
}

export function getPieceIcons() {
  if (cache) return cache;
  cache = {};
  let renderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    renderer.setClearColor(0x000000, 0);
  } catch (e) {
    console.warn('pieceIcons: WebGL unavailable', e);
    return cache;
  }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x4a4036, 1.1));
  const key = new THREE.DirectionalLight(0xfff2dd, 2.4); key.position.set(4, 8, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 0.9); rim.position.set(-6, 3, -5); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 500);
  const types = [...new Set([...PIECE_ORDER, ...Object.keys(PIECES)])].filter((t) => PIECES[t]);
  const dir = new THREE.Vector3(1, 0.8, 1).normalize(); // isometric 3/4 view
  for (const type of types) {
    let mesh;
    try {
      mesh = buildPieceMesh(type);
      scene.add(mesh);
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      if (box.isEmpty()) continue;
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const c = sphere.center;
      // Fit by projecting all 8 box corners on the camera basis, then scale distance.
      cam.position.copy(c).addScaledVector(dir, sphere.radius * 4);
      cam.lookAt(c);
      cam.updateMatrixWorld(true);
      let dist = sphere.radius * 4;
      const inv = cam.matrixWorldInverse;
      const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), tanH = tanV * cam.aspect;
      let need = 0;
      for (let i = 0; i < 8; i++) {
        const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv);
        const depthFromCenter = -p.z - dist; // + means farther than center
        need = Math.max(need, Math.abs(p.x) / tanH + depthFromCenter, Math.abs(p.y) / tanV + depthFromCenter);
      }
      dist = need * 1.08;
      cam.position.copy(c).addScaledVector(dir, dist);
      cam.lookAt(c);
      renderer.render(scene, cam);
      cache[type] = renderer.domElement.toDataURL('image/png');
    } catch (e) {
      console.warn('pieceIcons: failed for', type, e);
    } finally {
      if (mesh) { scene.remove(mesh); disposeTree(mesh); }
    }
  }
  renderer.dispose();
  renderer.domElement.width = 0;
  renderer.domElement.height = 0;
  return cache;
}

export function getPieceIcon(type) {
  return getPieceIcons()[type] || '';
}

/** Generate during idle time so the first Build Mode open has no hitch. */
export function warmPieceIcons() {
  if (cache) return;
  const run = () => { try { getPieceIcons(); } catch (e) { console.warn(e); } };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 500);
}
