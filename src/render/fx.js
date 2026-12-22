// Juice: floating sticker popups, grind sparks, craft bursts.
import * as THREE from 'three';
import { FLAVORS, ITEMS } from '../config.js';

const texCache = new Map();
const FONT = '"Stardos Stencil", Impact, sans-serif';
const INK = '#1b1230';
const PAPER = '#fff6e0';

const luma = (css) => {
  const c = new THREE.Color();
  try { c.setStyle(css); } catch { return 1; }
  return c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
};

/** Slanted JSR-style sticker: hard ink drop, paper keyline, bright face, ink lettering. */
function popTexture(text, color) {
  const key = text + color;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = 320; c.height = 72;
  const g = c.getContext('2d');
  g.font = `700 34px ${FONT}`;
  const w = Math.min(296, g.measureText(text).width + 40);
  const sk = 9; // italic slant
  const shape = (x0, y0, x1, y1, ox = 0, oy = 0) => {
    g.beginPath();
    g.moveTo(x0 + sk + ox, y0 + oy);
    g.lineTo(x1 + sk + ox, y0 + oy);
    g.lineTo(x1 - sk + ox, y1 + oy);
    g.lineTo(x0 - sk + ox, y1 + oy);
    g.closePath();
  };
  g.save();
  g.translate(156, 34);
  g.rotate(-0.05);
  const hw = w / 2;
  g.fillStyle = INK; shape(-hw, -22, hw, 22, 6, 6); g.fill();          // hard offset drop
  g.fillStyle = PAPER; shape(-hw - 4, -26, hw + 4, 26); g.fill();      // paper die-cut edge
  g.fillStyle = INK; shape(-hw, -22, hw, 22); g.fill();                // ink keyline
  g.fillStyle = color; shape(-hw + 4, -18, hw - 4, 18); g.fill();      // face
  g.fillStyle = 'rgba(255,255,255,0.3)'; shape(-hw + 10, -15, hw - 10, -9); g.fill(); // gloss
  // accent slashes on the right edge
  g.fillStyle = luma(color) < 0.45 ? '#ffd624' : INK;
  for (const dx of [0, 8]) { g.beginPath(); g.moveTo(hw - 18 + dx + 6, -18); g.lineTo(hw - 14 + dx + 6, -18); g.lineTo(hw - 14 + dx - 6, 18); g.lineTo(hw - 18 + dx - 6, 18); g.fill(); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const dark = luma(color) < 0.45, tx = -6, maxW = w - 40;
  if (dark) {
    g.lineWidth = 6; g.strokeStyle = INK; g.lineJoin = 'round';
    g.strokeText(text, tx, 1, maxW);
    g.fillStyle = PAPER;
  } else {
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillText(text, tx + 2, 3, maxW);
    g.fillStyle = INK;
  }
  g.fillText(text, tx, 1, maxW);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (texCache.size > 200) texCache.clear();
  // Don't pin a fallback-font render: retry once the stencil face has loaded.
  if (document.fonts?.check?.(`700 34px ${FONT}`) !== false) texCache.set(key, t);
  else t.userData.transient = true;
  return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.pops = [];
    this.ghostPopsEnabled = true;
    this.playerSink = null; // (text, color, item, flavor) => void — player popups route here when set
    this.density = 1; // spark density (graphics Effects setting)
    // Spark particles: CPU-simulated, drawn as one instanced draw of small camera-facing quads.
    // (They were GL_POINTS: 0.22 m world-sized HDR x2 squares with no size cap, so a spark near the lens was a
    // 100+ px square that GL clipped whole by its centre at the screen edge, and that blinked out at the end of
    // its life; bloom turned each one into a round halo popping in and out — very visible while grinding the
    // ore pit rim with the pit off to the side of the frame. Quads clip per pixel, are capped in screen size
    // and fade out over their last moments.)
    this.sparkN = 400;
    this.sp = new Float32Array(this.sparkN * 3);
    this.sv = new Float32Array(this.sparkN * 3);
    this.sl = new Float32Array(this.sparkN);
    this.sl0 = new Float32Array(this.sparkN).fill(1);
    this.sf = new Float32Array(this.sparkN);
    this.sc = new Float32Array(this.sparkN * 3);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const inst = (arr, n) => new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', inst(this.sp, 3));
    geo.setAttribute('aCol', inst(this.sc, 3));
    geo.setAttribute('aFade', inst(this.sf, 1));
    geo.instanceCount = this.sparkN;
    this.points = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec3 aPos; attribute vec3 aCol; attribute float aFade; varying vec3 vCol; varying float vA; varying vec2 vQ;
        void main() {
          vA = aFade; vCol = aCol; vQ = position.xy;
          vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
          float dist = max(0.05, -mv.z), pxPerM = projectionMatrix[1][1] * 540.0 / dist;
          float hs = 0.06;
          hs = min(hs, 9.0 / pxPerM);                                       // never wider than ~18 px
          if (hs * pxPerM < 0.75) { float k = hs * pxPerM / 0.75; vA *= k * k; hs = 0.75 / pxPerM; }
          vA *= smoothstep(0.6, 1.6, dist);                                 // no lens-filling sparks
          mv.xy += position.xy * hs;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec3 vCol; varying float vA; varying vec2 vQ;
        void main() { float d = dot(vQ, vQ); if (d > 1.0 || vA <= 0.0) discard;
          float k = (1.0 - d) * (1.0 - d);
          gl_FragColor = vec4(vCol * k, vA * k); }`,
    }));
    this.points.name = 'grindSparks';
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.sparkIdx = 0;
    for (let i = 0; i < this.sparkN; i++) this.sp[i * 3 + 1] = -999;
  }

  pop(x, y, z, text, color, isGhost = false, item = null, flavor = null) {
    if (isGhost && !this.ghostPopsEnabled) return;
    const col = color ?? (item ? ITEMS[item]?.css : flavor ? FLAVORS[flavor]?.color : null) ?? '#ffd624';
    // Player popups become screen-space stickers that ride the skater's head and fly into the HUD
    // (main.js wires this to hud.popEvent); ghost popups stay world-space sprites so you can watch the crew.
    if (!isGhost && this.playerSink) { this.playerSink(text, col, item, flavor); return; }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTexture(text, col), transparent: true, depthWrite: false, depthTest: false }));
    const sc = isGhost ? 1.6 : 2.4;
    s.scale.set(sc, sc * (72 / 320), 1);
    s.position.set(x, y, z);
    s.renderOrder = 20;
    this.scene.add(s);
    this.pops.push({ s, t: 0, life: isGhost ? 0.9 : 1.3 });
  }

  sparks(x, y, z, color = 0xffd624, n = 4, speed = 3) {
    // graphics Effects setting: thin the burst, keeping at least an occasional spark
    if (this.density < 1) { n *= this.density; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); if (!n) return; }
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.sparkIdx++ % this.sparkN;
      this.sp.set([x, y, z], i * 3);
      this.sv.set([(Math.random() - 0.5) * speed, Math.random() * speed * 0.9, (Math.random() - 0.5) * speed], i * 3);
      this.sc.set([c.r * 1.6, c.g * 1.6, c.b * 1.6], i * 3);
      this.sl[i] = this.sl0[i] = 0.35 + Math.random() * 0.35;
      this.sf[i] = 1;
    }
  }

  machineFlash(p) { if (p.machine) p.machine.pulse = 1; }

  /** Finished item: burst over the hall's side Output Bay (`pos`) when it has one, else over the hall. */
  craftBurst(p, pos = null) {
    if (pos) {
      this.sparks(pos.x, pos.y + 0.9, pos.z, 0x5cffd0, 14, 5);
      this.sparks(pos.x, pos.y + 0.9, pos.z, 0xffd624, 8, 4);
      return;
    }
    this.sparks(p.cx, 2.2, p.cz, 0xffd624, 12, 6);
    this.sparks(p.cx, 2.2, p.cz, 0x18d8ff, 6, 5);
  }

  update(dt) {
    for (let k = this.pops.length - 1; k >= 0; k--) {
      const p = this.pops[k];
      p.t += dt;
      p.s.position.y += dt * 1.4;
      const a = 1 - Math.max(0, (p.t - p.life * 0.6) / (p.life * 0.4));
      p.s.material.opacity = a;
      if (p.t >= p.life) { this.scene.remove(p.s); if (p.s.material.map?.userData.transient) p.s.material.map.dispose(); p.s.material.dispose(); this.pops.splice(k, 1); }
    }
    for (let i = 0; i < this.sparkN; i++) {
      if (this.sl[i] <= 0) continue;
      this.sl[i] -= dt;
      const o = i * 3;
      this.sv[o + 1] -= 14 * dt;
      this.sp[o] += this.sv[o] * dt; this.sp[o + 1] += this.sv[o + 1] * dt; this.sp[o + 2] += this.sv[o + 2] * dt;
      // fade over the last 40% of the life instead of blinking out
      this.sf[i] = Math.max(0, Math.min(1, this.sl[i] / (this.sl0[i] * 0.4)));
      if (this.sl[i] <= 0) { this.sp[o + 1] = -999; this.sf[i] = 0; }
    }
    const a = this.points.geometry.attributes;
    a.aPos.needsUpdate = true; a.aCol.needsUpdate = true; a.aFade.needsUpdate = true;
  }
}
