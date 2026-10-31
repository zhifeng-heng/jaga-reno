import * as THREE from "three";

// Captures for the AI photo: the rendered view (downscaled) and a depth map of the same view
// (white = near, black = far, as the image model's depth guide expects).

const depthMaterial = new THREE.ShaderMaterial({
  vertexShader: /* glsl */ `
    varying float vZ;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vZ = -mv.z;
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    varying float vZ;
    void main() { gl_FragColor = vec4(vZ, 1.0, 0.0, 1.0); }
  `,
  side: THREE.DoubleSide,
});

// Output size: about `pixels` in total, sides multiples of 64 (what the image model wants).
export function photoSize(srcW: number, srcH: number, pixels = 0.85e6) {
  // One scale for both sides, so the image keeps the view's aspect ratio (only rounding to 64 differs).
  let s = Math.sqrt(pixels / (srcW * srcH));
  s = Math.min(s, 1344 / srcW, 1344 / srcH);
  s = Math.max(s, 512 / srcW, 512 / srcH);
  const w = Math.max(512, Math.min(1344, Math.round((srcW * s) / 64) * 64));
  const h = Math.max(512, Math.min(1344, Math.round((srcH * s) / 64) * 64));
  return { w, h };
}

export function captureImage(canvas: HTMLCanvasElement, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.92);
}

export function captureDepth(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const hidden: THREE.Object3D[] = [];
  scene.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    const line = o as THREE.Line;
    if (line.isLine || (o as THREE.Points).isPoints) hidden.push(o);
    else if (mesh.isMesh) {
      const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
      if (m.transparent && m.opacity < 0.5) hidden.push(mesh); // see through glass
    }
  });
  for (const o of hidden) o.visible = false;
  const background = scene.background;
  const override = scene.overrideMaterial;
  const prevTarget = gl.getRenderTarget();
  const clear = gl.getClearColor(new THREE.Color());
  const clearAlpha = gl.getClearAlpha();
  scene.background = null;
  scene.overrideMaterial = depthMaterial;
  gl.setClearColor(0x000000, 0);
  gl.setRenderTarget(target);
  gl.clear();
  gl.render(scene, camera);
  const px = new Uint16Array(w * h * 4);
  gl.readRenderTargetPixels(target, 0, 0, w, h, px);
  gl.setRenderTarget(prevTarget);
  gl.setClearColor(clear, clearAlpha);
  scene.overrideMaterial = override;
  scene.background = background;
  for (const o of hidden) o.visible = true;
  target.dispose();

  const depth = new Float32Array(w * h);
  let zMin = Infinity;
  let zMax = 0;
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (px[i * 4 + 3] === 0 || px[i * 4 + 1] === 0) continue;
    const z = THREE.DataUtils.fromHalfFloat(px[i * 4]);
    if (z <= 0) continue;
    depth[i] = z;
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
    n++;
  }
  // Trim the extreme 0.2% / 0.5% with a histogram (no sorting of a million values on the UI thread).
  let near = 0.5;
  let far = 10;
  if (n > 0) {
    const BINS = 2048;
    const hist = new Uint32Array(BINS);
    const span = Math.max(1e-6, zMax - zMin);
    for (let i = 0; i < depth.length; i++) if (depth[i] > 0) hist[Math.min(BINS - 1, Math.floor(((depth[i] - zMin) / span) * BINS))]++;
    let acc = 0;
    let lo = 0;
    while (lo < BINS - 1 && acc + hist[lo] < n * 0.002) acc += hist[lo++];
    acc = 0;
    let hi = BINS - 1;
    while (hi > 0 && acc + hist[hi] < n * 0.005) acc += hist[hi--];
    near = zMin + (lo / BINS) * span;
    far = Math.max(near + 0.05, zMin + ((hi + 1) / BINS) * span);
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const z = depth[(h - 1 - y) * w + x]; // GPU rows are bottom-up
      // Inverse depth (like the model's training data): nearby detail gets more range.
      const v = z ? Math.round(255 * Math.min(1, Math.max(0, (1 / z - 1 / far) / (1 / near - 1 / far)))) : 0;
      const o = (y * w + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}
