// Applies a graphics settings object (see game/graphics.js) to the live renderer, post pipeline,
// environment and FX. Every setter is idempotent, so callers can re-apply the whole object freely.

// Supersampling cap: never allocate more than ~1.6x a 4K backbuffer, whatever the scale × DPR says.
const MAX_BACKBUFFER_PX = 3840 * 2160 * 1.6;
const ANISO = { low: 2, high: 8, ultra: 16 };

/** Backbuffer pixel ratio for a render scale. The canvas keeps its CSS size, so HUD and input never move. */
export function pixelRatioFor(scale, w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1) {
  let pr = Math.min(dpr, 2) * scale;
  const px = w * h * pr * pr;
  if (px > MAX_BACKBUFFER_PX) pr = Math.sqrt(MAX_BACKBUFFER_PX / (w * h));
  return Math.max(0.25, pr);
}

export class QualityController {
  constructor({ renderer, post, env, fx, scene }) {
    this.renderer = renderer;
    this.post = post;
    this.env = env;
    this.fx = fx;
    this.scene = scene;
    this.g = null;
    this.directRender = false;   // no post at all (outlines + bloom both off)
    this.shadowThrottle = false; // 'low' shadows refresh the map every other frame
    this._frame = 0;
    this._aniso = 8;
    this._texTimer = 0;
  }

  apply(g) {
    const prev = this.g;
    this.g = { ...g };
    if (!prev || prev.renderScale !== g.renderScale) this.applyResolution();
    if (!prev || prev.shadows !== g.shadows) {
      this.env.setShadowQuality?.(g.shadows);
      this.shadowThrottle = g.shadows === 'low';
      this.renderer.shadowMap.autoUpdate = !this.shadowThrottle;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (!prev || prev.bloom !== g.bloom) this.post.composer.setBloomQuality(g.bloom);
    this.post.outline.enabled = g.outlines === 'on';
    this.directRender = g.outlines !== 'on' && g.bloom === 'off';
    if (!prev || prev.effects !== g.effects) {
      this.env.setEffects?.(g.effects);
      this.fx.density = g.effects === 'minimal' ? 0.3 : g.effects === 'reduced' ? 0.6 : 1;
    }
    if (!prev || prev.textures !== g.textures) {
      this._aniso = Math.min(ANISO[g.textures] ?? 8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
      this.refreshTextures();
    }
  }

  /** Re-derive the backbuffer size (also called on window resize: the supersampling cap depends on it). */
  applyResolution() {
    if (!this.g) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(pixelRatioFor(this.g.renderScale, w, h));
    this.renderer.setSize(w, h);
    this.post.composer.setSize(w, h);
  }

  /** Texture filtering: retarget every opted-in texture (anisotropy > 1 at creation). Cheap; changed ones re-upload. */
  refreshTextures() {
    const target = this._aniso;
    const seen = new Set();
    const fix = (m) => {
      if (!m || seen.has(m)) return;
      seen.add(m);
      for (const k in m) {
        const t = m[k];
        if (!t || !t.isTexture) continue;
        const base = t.userData.gwAniso0 ??= t.anisotropy;
        if (base <= 1) continue;
        const want = Math.max(1, Math.min(target, base >= 8 ? target : Math.min(base, target)));
        if (t.anisotropy !== want) { t.anisotropy = want; t.needsUpdate = true; }
      }
    };
    this.scene.traverse((o) => {
      if (!o.material) return;
      if (Array.isArray(o.material)) o.material.forEach(fix); else fix(o.material);
    });
  }

  /** Per-frame: shadow-map throttling, and a slow sweep so late-streamed kit textures get the filtering setting. */
  frame(dt) {
    this._frame++;
    // Preserve the initial refresh requested by apply(). Three clears the flag after rendering.
    if (this.shadowThrottle && (this._frame & 1) === 0) this.renderer.shadowMap.needsUpdate = true;
    this._texTimer += dt;
    if (this._texTimer > 5) { this._texTimer = 0; this.refreshTextures(); }
  }

  render(scene, camera) {
    if (this.directRender) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
    } else {
      this.post.composer.render();
    }
  }
}

/** Device facts for the Auto guess + fingerprint (GPU string via WEBGL_debug_renderer_info where exposed). */
export function readDeviceEnv(renderer) {
  let webglRenderer = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    webglRenderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch { /* context lost / blocked */ }
  const nav = globalThis.navigator || {};
  return {
    userAgent: nav.userAgent,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    devicePixelRatio: globalThis.devicePixelRatio,
    screenWidth: globalThis.screen?.width,
    screenHeight: globalThis.screen?.height,
    maxTouchPoints: nav.maxTouchPoints,
    coarsePointer: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches,
    webglRenderer,
  };
}
