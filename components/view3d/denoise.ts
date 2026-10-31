import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// Clean-up for photo mode (an edge-aware "à-trous" denoiser guided by surface normals and depth). The path tracer's image is lighting × surface colour plus noise. We capture,
// once (the camera doesn't move), each pixel's surface normal, distance and plain material colour, then:
//   1. divide the colour out, leaving just the lighting (so wood grain and fabric weave stay sharp),
//   2. clamp lone bright "fireflies" to their neighbours,
//   3. smooth the lighting with an edge-aware à-trous filter that stops at corners, depth jumps and
//      shadow edges (4 passes at growing spacing ≈ a 30 px reach across flat walls),
//   4. multiply the colour back, tone-map, and draw.

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const NEUTRAL = /* glsl */ `
  uniform float exposure;
  // Khronos PBR Neutral, the same curve as the live view.
  vec3 neutral(vec3 color) {
    const float start = 0.8 - 0.04;
    const float desat = 0.15;
    color *= exposure;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < start) return clamp(color, 0.0, 1.0);
    float d = 1.0 - start;
    float newPeak = 1.0 - d * d / (peak + d - start);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desat * (peak - newPeak) + 1.0);
    return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
  }
  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

// View-space normal (rgb) and distance (a); background stays alpha 0.
const gbufferMaterial = new THREE.ShaderMaterial({
  vertexShader: /* glsl */ `
    varying vec3 vN;
    varying float vZ;
    void main() {
      vN = normalize(normalMatrix * normal);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vZ = -mv.z;
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vN;
    varying float vZ;
    void main() {
      vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
      gl_FragColor = vec4(n, vZ);
    }
  `,
  side: THREE.DoubleSide,
});

const prepMaterial = new THREE.ShaderMaterial({
  uniforms: { raw: { value: null }, albedo: { value: null }, texel: { value: new THREE.Vector2() } },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D raw;
    uniform sampler2D albedo;
    uniform vec2 texel;
    varying vec2 vUv;
    float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    vec3 light(vec2 uv) { return texture2D(raw, uv).rgb / max(texture2D(albedo, uv).rgb, vec3(0.04)); }
    void main() {
      vec3 c = light(vUv);
      float top = 0.0;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          if (x == 0 && y == 0) continue;
          top = max(top, lum(light(vUv + vec2(float(x), float(y)) * texel)));
        }
      }
      float l = lum(c);
      if (l > top && l > 0.0) c *= top / l;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
  depthTest: false,
  depthWrite: false,
});

const atrousMaterial = new THREE.ShaderMaterial({
  uniforms: {
    src: { value: null },
    gbuf: { value: null },
    albedo: { value: null },
    texel: { value: new THREE.Vector2() },
    stepSize: { value: 1 },
    sigmaL: { value: 0.3 },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D src;
    uniform sampler2D gbuf;
    uniform sampler2D albedo;
    uniform vec2 texel;
    uniform float stepSize;
    uniform float sigmaL;
    varying vec2 vUv;
    float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main() {
      vec4 g = texture2D(gbuf, vUv);
      vec3 c = texture2D(src, vUv).rgb;
      // Background and mirror-like surfaces (albedo alpha < 1) are left as traced.
      if (g.a <= 0.0 || texture2D(albedo, vUv).a < 0.75) { gl_FragColor = vec4(c, 1.0); return; }
      float l = lum(c);
      float k[3] = float[3](0.375, 0.25, 0.0625);
      vec3 sum = vec3(0.0);
      float wsum = 0.0;
      for (int y = -2; y <= 2; y++) {
        for (int x = -2; x <= 2; x++) {
          vec2 uv = vUv + vec2(float(x), float(y)) * texel * stepSize;
          vec4 q = texture2D(gbuf, uv);
          if (q.a <= 0.0) continue;
          vec3 cq = texture2D(src, uv).rgb;
          float wn = pow(max(0.0, dot(g.xyz, q.xyz)), 64.0);
          float wz = exp(-abs(g.a - q.a) / (0.012 * g.a * stepSize + 0.002));
          float wl = exp(-abs(l - lum(cq)) / (sigmaL * (l + lum(cq)) + 0.002));
          float w = k[abs(x)] * k[abs(y)] * wn * wz * wl;
          sum += cq * w;
          wsum += w;
        }
      }
      gl_FragColor = vec4(wsum > 0.0 ? sum / wsum : c, 1.0);
    }
  `,
  depthTest: false,
  depthWrite: false,
});

// Lighting × colour → tone-mapped. Writes display-referred linear values (for the "clean yet?" check)
// or, with OUTPUT defined, the final sRGB image on the canvas.
function finalMaterial(toCanvas: boolean) {
  return new THREE.ShaderMaterial({
    defines: toCanvas ? { OUTPUT: 1 } : {},
    uniforms: {
      raw: { value: null },
      light: { value: null },
      albedo: { value: null },
      gbuf: { value: null },
      exposure: { value: 1 },
      useLight: { value: 1 },
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D raw;
      uniform sampler2D light;
      uniform sampler2D albedo;
      uniform sampler2D gbuf;
      uniform float useLight;
      varying vec2 vUv;
      ${NEUTRAL}
      void main() {
        vec4 a = texture2D(albedo, vUv);
        bool traced = useLight < 0.5 || texture2D(gbuf, vUv).a <= 0.0 || a.a < 0.75;
        vec3 c = traced ? texture2D(raw, vUv).rgb : texture2D(light, vUv).rgb * max(a.rgb, vec3(0.04));
        gl_FragColor = vec4(neutral(c), 1.0);
        #ifdef OUTPUT
          #include <colorspace_fragment>
        #endif
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  });
}

export class PhotoDenoiser {
  private quad = new FullScreenQuad();
  private gbuf = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  // Linear filtering: Draft renders smaller than the canvas, so colour is upscaled smoothly.
  private albedo = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private ping = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private pong = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  readonly display = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private toDisplay = finalMaterial(false);
  private toCanvas = finalMaterial(true);
  private built = "";

  // Normal / distance and plain-colour passes for the current view. Glass is left out (we want what's
  // behind it); sheer curtains and everything else are included.
  capture(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
    const key = `${w}x${h}`;
    if (this.built === key) return;
    this.built = key;
    for (const t of [this.gbuf, this.albedo, this.ping, this.pong, this.display]) t.setSize(w, h);

    const hidden: THREE.Object3D[] = [];
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const flat = new Map<THREE.Material, THREE.MeshBasicMaterial>();
    scene.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if ((o as THREE.Line).isLine || (o as THREE.Points).isPoints) {
        hidden.push(o);
        return;
      }
      if (!mesh.isMesh) return;
      const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshPhysicalMaterial;
      if (m.transparent && m.opacity < 0.5) {
        hidden.push(mesh);
        return;
      }
      let basic = flat.get(m);
      if (!basic) {
        // True mirrors show a sharp picture of the room; keep those exactly as traced.
        const mirrorLike = (m.metalness ?? 0) >= 0.9 && (m.roughness ?? 1) <= 0.08;
        basic = new THREE.MeshBasicMaterial({
          color: m.color ?? new THREE.Color(1, 1, 1),
          map: m.map ?? null,
          vertexColors: m.vertexColors,
          side: m.side,
          opacity: mirrorLike ? 0.5 : 1,
          blending: THREE.NoBlending,
        });
        flat.set(m, basic);
      }
      swapped.push([mesh, mesh.material]);
      mesh.material = basic;
    });
    for (const o of hidden) o.visible = false;

    const background = scene.background;
    const override = scene.overrideMaterial;
    const clear = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    const prevTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = true;
    scene.background = null;

    renderer.setClearColor(0xffffff, 0);
    renderer.setRenderTarget(this.albedo);
    renderer.render(scene, camera);

    for (const [mesh, mat] of swapped) mesh.material = mat;
    scene.overrideMaterial = gbufferMaterial;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.gbuf);
    renderer.render(scene, camera);

    scene.overrideMaterial = override;
    scene.background = background;
    for (const o of hidden) o.visible = true;
    for (const b of flat.values()) b.dispose();
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(clear, clearAlpha);
    renderer.autoClear = autoClear;
  }

  // strength 1 = early (noisy, smooth hard), 0 = finished (keep detail).
  render(renderer: THREE.WebGLRenderer, raw: THREE.Texture, exposure: number, strength: number, finalSigma: number) {
    const w = this.ping.width;
    const h = this.ping.height;
    const prevTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    const run = (mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
      this.quad.material = mat;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
    };

    prepMaterial.uniforms.raw.value = raw;
    prepMaterial.uniforms.albedo.value = this.albedo.texture;
    prepMaterial.uniforms.texel.value.set(1 / w, 1 / h);
    run(prepMaterial, this.ping);

    let src = this.ping;
    let dst = this.pong;
    atrousMaterial.uniforms.gbuf.value = this.gbuf.texture;
    atrousMaterial.uniforms.albedo.value = this.albedo.texture;
    atrousMaterial.uniforms.texel.value.set(1 / w, 1 / h);
    atrousMaterial.uniforms.sigmaL.value = finalSigma + 0.35 * strength;
    for (const step of [1, 2, 4, 8]) {
      atrousMaterial.uniforms.src.value = src.texture;
      atrousMaterial.uniforms.stepSize.value = step;
      run(atrousMaterial, dst);
      [src, dst] = [dst, src];
    }

    for (const [mat, target] of [
      [this.toDisplay, this.display],
      [this.toCanvas, null],
    ] as const) {
      mat.uniforms.raw.value = raw;
      mat.uniforms.light.value = src.texture;
      mat.uniforms.albedo.value = this.albedo.texture;
      mat.uniforms.gbuf.value = this.gbuf.texture;
      mat.uniforms.exposure.value = exposure;
      // The "clean yet?" check looks at the unfiltered image so the filter can't fool it.
      mat.uniforms.useLight.value = target ? 0 : 1;
      run(mat, target);
    }
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = autoClear;
  }

  dispose() {
    for (const t of [this.gbuf, this.albedo, this.ping, this.pong, this.display]) t.dispose();
    this.toDisplay.dispose();
    this.toCanvas.dispose();
    this.quad.dispose();
  }
}
