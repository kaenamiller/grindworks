// Screen-space ink outlines + dual-filter (Kawase) bloom for the cel look.
//
//   1. scene  -> sceneRT (HalfFloat HDR colour + Float DepthTexture, optional MSAA)
//   2. bloom: threshold + Kawase downsample x4 (1/2 .. 1/16 res), Kawase upsample x3
//   3. composite -> screen: depth/normal + Surface-ID ink outline (distance-attenuated, with a
//      sky-silhouette floor so far skylines keep a crisp edge), + bloom,
//      renderer tone mapping + sRGB output (via ShaderMaterial tonemapping/colorspace chunks)
//
// Surface-ID: opaque cel materials write an integer region id into sceneRT's alpha (exact in
// HalfFloat up to 2048). id <= 1 = legacy surfaces (depth + crease ink, as before); ids >= 2 get
// ink where the id changes plus only strong (> ~68°) creases, so dense merged kit geometry stays
// clean. Transparent materials are switched to alpha-preserving blending so they never smear ids.
//
// The returned `composer` exposes render() / setSize(w, h) like EffectComposer so main.js
// and world/perf.js can drive it unchanged; `bloom.strength` / `bloom.threshold` /
// `bloom.radius` mirror UnrealBloomPass so applyRenderSettings() keeps working.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const BLOOM_LEVELS = 4;

const FS_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

// Dual-filter downsample: centre x4 + 4 diagonal bilinear taps, /8. First level also thresholds.
const DOWN_FRAG = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;

vec3 pick( vec2 uv ) {
	vec3 c = texture2D( tSrc, uv ).rgb;
	#ifdef PREFILTER
		float br = max( c.r, max( c.g, c.b ) );
		float soft = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
		soft = soft * soft / ( 4.0 * uKnee + 1e-4 );
		float w = max( soft, br - uThreshold ) / max( br, 1e-4 );
		c *= w;
		c /= 1.0 + max( c.r, max( c.g, c.b ) ) * 0.25; // tame fireflies
	#endif
	return c;
}

void main() {
	vec2 o = uSrcTexel;
	vec3 s = pick( vUv ) * 4.0;
	s += pick( vUv + vec2( -o.x, -o.y ) );
	s += pick( vUv + vec2(  o.x, -o.y ) );
	s += pick( vUv + vec2( -o.x,  o.y ) );
	s += pick( vUv + vec2(  o.x,  o.y ) );
	gl_FragColor = vec4( s * 0.125, 1.0 );
}
`;

// Dual-filter upsample (8 taps, tent) from the lower level + this level's downsample.
const UP_FRAG = /* glsl */`
uniform sampler2D tLow;
uniform sampler2D tCur;
uniform vec2 uLowTexel;
uniform float uSpread;
varying vec2 vUv;
void main() {
	vec2 h = uLowTexel * 0.5 * uSpread;
	vec3 s = texture2D( tLow, vUv + vec2( -h.x * 2.0, 0.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( -h.x, h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( 0.0, h.y * 2.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( h.x, h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( h.x * 2.0, 0.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( h.x, -h.y ) ).rgb * 2.0;
	s += texture2D( tLow, vUv + vec2( 0.0, -h.y * 2.0 ) ).rgb;
	s += texture2D( tLow, vUv + vec2( -h.x, -h.y ) ).rgb * 2.0;
	gl_FragColor = vec4( s / 12.0 + texture2D( tCur, vUv ).rgb, 1.0 );
}
`;

const COMPOSITE_FRAG = /* glsl */`
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform vec4 uProj;          // P00, P11, P20, P21
uniform vec3 uInk;
uniform float uInkStrength;
uniform float uThickness;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uDepthSens;
uniform float uNormalSens;
uniform float uBloom;
uniform float uIdStrength;
uniform float uKitCrease;
uniform float uSkyFloor;
varying vec2 vUv;

float viewZ( float d ) { return perspectiveDepthToViewZ( d, uNear, uFar ); }
vec3 viewPos( vec2 uv, float z ) {
	vec2 ndc = uv * 2.0 - 1.0;
	return vec3( ( ndc + uProj.zw ) * ( -z ) / uProj.xy, z );
}

float inkIdOf( vec2 uv ) { return floor( texture2D( tColor, uv ).a + 0.5 ); }
// 1 where the neighbour is another opted-in region with a lower id (one-sided -> 1px line).
float idStep( float idC, float idN, float dN ) { return ( dN < 1.0 && idN > 1.5 && idN < idC - 0.5 ) ? 1.0 : 0.0; }

void main() {
	vec4 cC = texture2D( tColor, vUv );
	vec3 col = cC.rgb;
	float idC = floor( cC.a + 0.5 );
	vec2 o = uTexel * uThickness;
	vec2 uvL = vUv - vec2( o.x, 0.0 ), uvR = vUv + vec2( o.x, 0.0 );
	vec2 uvD = vUv - vec2( 0.0, o.y ), uvU = vUv + vec2( 0.0, o.y );
	float dC = texture2D( tDepth, vUv ).x;
	float dL = texture2D( tDepth, uvL ).x, dR = texture2D( tDepth, uvR ).x;
	float dD = texture2D( tDepth, uvD ).x, dU = texture2D( tDepth, uvU ).x;

	float ink = 0.0;
	if ( dC < 1.0 ) {
		float zC = viewZ( dC ), zL = viewZ( dL ), zR = viewZ( dR ), zD = viewZ( dD ), zU = viewZ( dU );
		// Reciprocal depth is affine in screen space on planes: its Laplacian is ~0 on flat
		// surfaces (even at grazing angles) and spikes at silhouettes.
		float wC = -1.0 / zC;
		float lapX = ( -1.0 / zL ) + ( -1.0 / zR ) - 2.0 * wC;
		float lapY = ( -1.0 / zD ) + ( -1.0 / zU ) - 2.0 * wC;
		// near side only (centre in front of its neighbours) so ink sits on the object
		float nearSide = max( -lapX, -lapY ) / wC;
		float anySide = max( abs( lapX ), abs( lapY ) ) / wC;
		float depthEdge = smoothstep( uDepthSens, uDepthSens * 2.5, nearSide );

		// Normal discontinuities: four quadrant normals around the pixel from reconstructed
		// view-space positions; on a plane they agree, across a crease they don't.
		vec3 pC = viewPos( vUv, zC );
		vec3 pL = viewPos( uvL, zL ) - pC, pR = viewPos( uvR, zR ) - pC;
		vec3 pD = viewPos( uvD, zD ) - pC, pU = viewPos( uvU, zU ) - pC;
		vec3 nA = normalize( cross( pR, pU ) );
		vec3 nB = normalize( cross( pU, pL ) );
		vec3 nC = normalize( cross( pL, pD ) );
		vec3 nD = normalize( cross( pD, pR ) );
		float crease = max( 1.0 - dot( nA, nC ), 1.0 - dot( nB, nD ) );
		crease = max( crease, max( 1.0 - dot( nA, nB ), 1.0 - dot( nC, nD ) ) );
		// Derivative normal (dFdx/dFdy of view position): fade creases at extreme grazing
		// angles where depth precision makes quadrant normals noisy.
		vec3 nDeriv = normalize( cross( dFdx( pC ), dFdy( pC ) ) );
		float facing = abs( dot( nDeriv, normalize( -pC ) ) );
		float continuous = 1.0 - smoothstep( uDepthSens * 0.6, uDepthSens * 1.2, anySide );
		bool kitC = idC > 1.5;
		float nSens = kitC ? uKitCrease : uNormalSens;
		float normalEdge = smoothstep( nSens, nSens * 1.8, crease ) * continuous * smoothstep( 0.04, 0.16, facing );

		float idEdge = 0.0;
		if ( kitC ) {
			idEdge = max( max( idStep( idC, inkIdOf( uvL ), dL ), idStep( idC, inkIdOf( uvR ), dR ) ),
				max( idStep( idC, inkIdOf( uvD ), dD ), idStep( idC, inkIdOf( uvU ), dU ) ) ) * uIdStrength;
		}

		float fade = 1.0 - smoothstep( uFadeNear, uFadeFar, -zC );
		// Silhouettes against the sky keep a minimum ink weight so distant skylines stay crisp.
		float skyN = max( max( step( 1.0, dL ), step( 1.0, dR ) ), max( step( 1.0, dD ), step( 1.0, dU ) ) );
		float depthFade = max( fade, skyN * uSkyFloor );
		ink = max( depthEdge * depthFade, max( normalEdge, idEdge ) * fade ) * uInkStrength;
	}
	col = mix( col, uInk, clamp( ink, 0.0, 1.0 ) );
	col += texture2D( tBloom, vUv ).rgb * uBloom;
	gl_FragColor = vec4( col, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}
`;

function makeTarget(w, h, extra = {}) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
    ...extra,
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

export class PostComposer {
  constructor(renderer, scene, camera, opts = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.passes = [];

    const size = renderer.getSize(new THREE.Vector2());
    this.width = size.x;
    this.height = size.y;
    const pr = renderer.getPixelRatio();
    const W = Math.max(1, Math.floor(size.x * pr)), H = Math.max(1, Math.floor(size.y * pr));
    const samples = opts.samples ?? (pr > 1.4 ? 0 : 4);

    const depthTexture = new THREE.DepthTexture(W, H, THREE.FloatType);
    depthTexture.minFilter = THREE.NearestFilter;
    depthTexture.magFilter = THREE.NearestFilter;
    this.sceneRT = makeTarget(W, H, { depthBuffer: true, stencilBuffer: false, depthTexture, samples });
    this.sceneRT.texture.name = 'GW.scene';

    this.down = [];
    this.up = [];
    for (let i = 0; i < BLOOM_LEVELS; i++) this.down.push(makeTarget(1, 1));
    for (let i = 0; i < BLOOM_LEVELS - 1; i++) this.up.push(makeTarget(1, 1));

    const downUniforms = () => ({
      tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() },
      uThreshold: { value: 1 }, uKnee: { value: 0.25 },
    });
    this.prefilterMat = new THREE.ShaderMaterial({
      name: 'GW.BloomPrefilter', defines: { PREFILTER: 1 }, uniforms: downUniforms(),
      vertexShader: FS_VERT, fragmentShader: DOWN_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.downMat = new THREE.ShaderMaterial({
      name: 'GW.KawaseDown', uniforms: downUniforms(),
      vertexShader: FS_VERT, fragmentShader: DOWN_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.upMat = new THREE.ShaderMaterial({
      name: 'GW.KawaseUp',
      uniforms: { tLow: { value: null }, tCur: { value: null }, uLowTexel: { value: new THREE.Vector2() }, uSpread: { value: 1 } },
      vertexShader: FS_VERT, fragmentShader: UP_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.compositeMat = new THREE.ShaderMaterial({
      name: 'GW.InkComposite',
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: depthTexture },
        tBloom: { value: null },
        uTexel: { value: new THREE.Vector2(1 / W, 1 / H) },
        uNear: { value: 0.1 },
        uFar: { value: 2000 },
        uProj: { value: new THREE.Vector4(1, 1, 0, 0) },
        uInk: { value: new THREE.Color(0x1c1630) },
        uInkStrength: { value: 0.92 },
        uThickness: { value: 1 },
        uFadeNear: { value: 45 },
        uFadeFar: { value: 170 },
        uDepthSens: { value: 0.035 },
        uNormalSens: { value: 0.3 },
        uBloom: { value: 0 },
        uIdStrength: { value: 1 },
        uKitCrease: { value: 0.62 },
        uSkyFloor: { value: 0.35 },
      },
      vertexShader: FS_VERT, fragmentShader: COMPOSITE_FRAG, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(null);
    this._black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this._black.needsUpdate = true;

    const self = this;
    this.bloom = {
      enabled: true,
      strength: 0.35,
      threshold: 1.0,
      radius: 0.45,
      knee: 0.25,
      get pass() { return self; },
    };
    const cu = this.compositeMat.uniforms;
    this.outline = {
      enabled: true,
      strength: 0.92,
      get color() { return cu.uInk.value; },
      get thickness() { return cu.uThickness.value; }, set thickness(v) { cu.uThickness.value = v; },
      get fadeNear() { return cu.uFadeNear.value; }, set fadeNear(v) { cu.uFadeNear.value = v; },
      get fadeFar() { return cu.uFadeFar.value; }, set fadeFar(v) { cu.uFadeFar.value = v; },
      get depthSensitivity() { return cu.uDepthSens.value; }, set depthSensitivity(v) { cu.uDepthSens.value = v; },
      get normalSensitivity() { return cu.uNormalSens.value; }, set normalSensitivity(v) { cu.uNormalSens.value = v; },
      get idStrength() { return cu.uIdStrength.value; }, set idStrength(v) { cu.uIdStrength.value = v; },
      get kitCrease() { return cu.uKitCrease.value; }, set kitCrease(v) { cu.uKitCrease.value = v; },
      get skyFloor() { return cu.uSkyFloor.value; }, set skyFloor(v) { cu.uSkyFloor.value = v; },
    };
    this._alphaSafe = new WeakSet();
    this._frame = 0;
    this.setSize(this.width, this.height);
  }

  setSize(w, h) {
    this.width = w;
    this.height = h;
    const pr = this.renderer.getPixelRatio();
    const W = Math.max(1, Math.floor(w * pr)), H = Math.max(1, Math.floor(h * pr));
    this.sceneRT.setSize(W, H);
    this.compositeMat.uniforms.uTexel.value.set(1 / W, 1 / H);
    // 1px ink at 1080p, proportionally thicker on taller (hi-dpi / 4K) framebuffers
    this.compositeMat.uniforms.uThickness.value = Math.max(1, Math.round(H / 1080));
    let bw = W, bh = H;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
      this.down[i].setSize(bw, bh);
      if (i < BLOOM_LEVELS - 1) this.up[i].setSize(bw, bh);
    }
  }

  setPixelRatio() { this.setSize(this.width, this.height); }

  _blit(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  /**
   * Transparent passes must not touch the Surface-ID alpha. Swap plain Normal/Additive blending for
   * the identical colour equation with alpha factors (0, 1). Rechecked every 30 frames for new objects.
   */
  _protectIds() {
    const done = this._alphaSafe;
    const fix = (m) => {
      if (!m || !m.transparent || done.has(m)) return;
      done.add(m);
      if (m.premultipliedAlpha) return;
      if (m.blending !== THREE.NormalBlending && m.blending !== THREE.AdditiveBlending) return;
      m.blendDst = m.blending === THREE.AdditiveBlending ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendEquation = THREE.AddEquation;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
      m.blendEquationAlpha = THREE.AddEquation;
      m.blending = THREE.CustomBlending;
    };
    this.scene.traverse((o) => {
      if (!o.material) return;
      if (Array.isArray(o.material)) o.material.forEach(fix); else fix(o.material);
    });
  }

  _renderBloom() {
    const b = this.bloom;
    // first downsample (full -> 1/2) with threshold
    const pf = this.prefilterMat.uniforms;
    pf.tSrc.value = this.sceneRT.texture;
    pf.uSrcTexel.value.set(1 / this.sceneRT.width, 1 / this.sceneRT.height);
    pf.uThreshold.value = b.threshold;
    pf.uKnee.value = Math.max(1e-3, b.knee * Math.max(b.threshold, 0.05));
    this._blit(this.prefilterMat, this.down[0]);
    const du = this.downMat.uniforms;
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const src = this.down[i - 1];
      du.tSrc.value = src.texture;
      du.uSrcTexel.value.set(1 / src.width, 1 / src.height);
      this._blit(this.downMat, this.down[i]);
    }
    const uu = this.upMat.uniforms;
    uu.uSpread.value = 1 + b.radius;
    let low = this.down[BLOOM_LEVELS - 1];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      uu.tLow.value = low.texture;
      uu.tCur.value = this.down[i].texture;
      uu.uLowTexel.value.set(1 / low.width, 1 / low.height);
      this._blit(this.upMat, this.up[i]);
      low = this.up[i];
    }
    return this.up[0].texture;
  }

  render() {
    const r = this.renderer, cam = this.camera;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.autoClear = true;

    // 1. scene -> HDR target with depth (alpha = Surface-ID)
    if (this._frame++ % 30 === 0) this._protectIds();
    r.setRenderTarget(this.sceneRT);
    r.render(this.scene, cam);

    // 2. bloom
    const b = this.bloom;
    const bloomOn = b.enabled !== false && b.strength > 0.0001;
    const cu = this.compositeMat.uniforms;
    cu.tBloom.value = bloomOn ? this._renderBloom() : this._black;
    cu.uBloom.value = bloomOn ? b.strength / BLOOM_LEVELS : 0;

    // 3. ink outline + bloom composite + tone map / sRGB to screen
    const p = cam.projectionMatrix.elements;
    cu.uProj.value.set(p[0], p[5], p[8], p[9]);
    cu.uNear.value = cam.near ?? 0.1;
    cu.uFar.value = cam.far ?? 2000;
    cu.uInkStrength.value = this.outline.enabled && cam.isPerspectiveCamera ? this.outline.strength : 0;
    this._blit(this.compositeMat, null);

    r.autoClear = prevAutoClear;
    if (prevTarget) r.setRenderTarget(prevTarget);
  }

  dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    for (const rt of this.down) rt.dispose();
    for (const rt of this.up) rt.dispose();
    this.prefilterMat.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.compositeMat.dispose();
    this._black.dispose();
    this.quad.dispose();
  }
}

/**
 * Build the cel post pipeline.
 * @returns {{ composer: PostComposer, bloom: object, outline: object, render(): void, setSize(w:number,h:number): void, dispose(): void }}
 */
export function createPostPipeline(renderer, scene, camera, opts = {}) {
  const composer = new PostComposer(renderer, scene, camera, opts);
  return {
    composer,
    bloom: composer.bloom,
    outline: composer.outline,
    render: () => composer.render(),
    setSize: (w, h) => composer.setSize(w, h),
    dispose: () => composer.dispose(),
  };
}
