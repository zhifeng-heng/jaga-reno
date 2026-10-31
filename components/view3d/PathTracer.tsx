"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GenerateMeshBVHWorker } from "three-mesh-bvh/worker";
import { WebGLPathTracer } from "three-gpu-pathtracer";
import { PhotoDenoiser } from "./denoise";

// "Photo" mode: a physically based path tracer running on the GPU in the browser (free, no cloud).
// Light bounces around the room, comes in through the windows and spills off surfaces, so the image
// converges towards a photo-real render. Samples accumulate while the camera stays still, and the
// render stops by itself once the image has stopped visibly changing.

export type PhotoQuality = "draft" | "standard" | "high";

interface Preset {
  label: string;
  hint: string;
  pixels: number; // render resolution budget (the canvas is upscaled from this)
  bounces: number;
  minSamples: number;
  maxSamples: number;
  stopAt: number; // average per-pixel change between checks (display units) that counts as "clean"
  smooth: number; // how much lighting variation the denoiser may smooth over at the end (lower = crisper)
}

export const PHOTO_PRESETS: Record<PhotoQuality, Preset> = {
  draft: { label: "Draft", hint: "Quick look, about 20–40 s", pixels: 0.45e6, bounces: 3, minSamples: 32, maxSamples: 120, stopAt: 0.013, smooth: 0.28 },
  standard: { label: "Standard", hint: "Balanced, about 1–2 min", pixels: 0.9e6, bounces: 4, minSamples: 64, maxSamples: 280, stopAt: 0.0062, smooth: 0.2 },
  high: { label: "High", hint: "Sharpest, for your report: a few minutes", pixels: 1.6e6, bounces: 5, minSamples: 128, maxSamples: 700, stopAt: 0.0026, smooth: 0.14 },
};

export interface PhotoProgress {
  progress: number; // 0..1
  done: boolean;
  ready: boolean;
}

const CHECK_EVERY = 16; // samples between convergence checks
const PATCH = 24; // px, 3×3 patches spread over the image

export function PathTracer({ quality, lightsOn, onProgress }: { quality: PhotoQuality; lightsOn: boolean; onProgress: (p: PhotoProgress) => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const tracer = useRef<WebGLPathTracer | null>(null);
  const pending = useRef<WebGLPathTracer | null>(null);
  const disposed = useRef(new WeakSet<WebGLPathTracer>());
  const hasWorker = useRef(false);
  const report = useRef(onProgress);
  const state = useRef({ progress: 0, done: false, checked: 0, prev: null as Float32Array | null, change: Infinity });
  const denoiser = useRef<PhotoDenoiser | null>(null);
  const dimmed = useRef<[THREE.MeshStandardMaterial, number][]>([]);

  useEffect(() => {
    report.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    const preset = PHOTO_PRESETS[quality];
    const pt = new WebGLPathTracer(gl);
    // Build the ray-tracing acceleration structure in a background worker so the page stays responsive.
    let worker: GenerateMeshBVHWorker | null = null;
    try {
      worker = new GenerateMeshBVHWorker();
      pt.setBVHWorker(worker);
    } catch {
      worker = null; // no workers: build on the main thread instead
    }
    hasWorker.current = !!worker;
    pt.bounces = preset.bounces;
    pt.transmissiveBounces = 3;
    pt.textureSize.set(512, 512);
    pt.filterGlossyFactor = 1; // blurs glossy bounces after the first hit: far fewer sun "fireflies"
    pt.renderDelay = 0;
    pt.fadeDuration = 0;
    pt.minSamples = 1;
    pt.tiles.set(1, 1);
    // Plain per-frame random numbers. The default stratified table can stop advancing on some GPUs,
    // which freezes the noise pattern instead of averaging it away.
    (pt as unknown as { _pathTracer: { material: { setDefine: (k: string, v: number) => void } } })._pathTracer.material.setDefine("RANDOM_TYPE", 0);
    const buf = gl.getDrawingBufferSize(new THREE.Vector2());
    pt.renderScale = Math.min(1, Math.sqrt(preset.pixels / Math.max(1, buf.x * buf.y)));

    const clean = new PhotoDenoiser();
    denoiser.current = clean;
    state.current = { progress: 0, done: false, checked: 0, prev: null, change: Infinity };

    pt.renderToCanvasCallback = (raw, renderer) => {
      clean.capture(renderer, scene, camera, raw.width, raw.height);
      // Strong smoothing early, relaxing towards the preset's final level as the render cleans up.
      clean.render(renderer, raw.texture, renderer.toneMappingExposure, 1 - state.current.progress, preset.smooth);
    };

    // The scene is captured on the next frame, after the parent has switched lighting to photo values.
    pending.current = pt;
    const disposedSet = disposed.current;
    return () => {
      for (const [m, v] of dimmed.current) m.emissiveIntensity = v;
      dimmed.current = [];
      pending.current = null;
      tracer.current = null;
      denoiser.current = null;
      disposedSet.add(pt);
      worker?.dispose();
      clean.dispose();
      pt.dispose();
    };
  }, [gl, scene, camera, quality, lightsOn]);

  // Average change of 9 small patches since the last check. It shrinks as samples add up; once it's
  // below the preset's level the remaining grain is too faint to matter.
  const measure = (renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) => {
    const w = target.width;
    const h = target.height;
    if (w < PATCH * 4 || h < PATCH * 4) return Infinity;
    const out = new Float32Array(9 * PATCH * PATCH);
    const px = new Uint16Array(PATCH * PATCH * 4);
    let k = 0;
    for (const fy of [0.2, 0.5, 0.8]) {
      for (const fx of [0.2, 0.5, 0.8]) {
        renderer.readRenderTargetPixels(target, Math.floor(fx * w - PATCH / 2), Math.floor(fy * h - PATCH / 2), PATCH, PATCH, px);
        for (let i = 0; i < PATCH * PATCH; i++) {
          const r = THREE.DataUtils.fromHalfFloat(px[i * 4]);
          const g = THREE.DataUtils.fromHalfFloat(px[i * 4 + 1]);
          const b = THREE.DataUtils.fromHalfFloat(px[i * 4 + 2]);
          out[k++] = r * 0.2126 + g * 0.7152 + b * 0.0722;
        }
      }
    }
    // A GPU that can't read the pixels back gives all zeros: never treat that as "clean".
    if (!out.some((v) => v > 0)) return Infinity;
    const prev = state.current.prev;
    state.current.prev = out;
    if (!prev) return Infinity;
    let sum = 0;
    for (let i = 0; i < out.length; i++) sum += Math.abs(out[i] - prev[i]);
    return sum / out.length;
  };

  useFrame(() => {
    const next = pending.current;
    if (next) {
      pending.current = null;
      report.current({ progress: 0, done: false, ready: false });
      // Daytime: lamps are off. Small glowing surfaces (downlights, bulbs, LED strips) are only found by
      // chance and leave bright specks, and they'd be switched off in daylight anyway.
      if (!lightsOn) {
        const seen = new Set<THREE.Material>();
        scene.traverseVisible((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            const std = m as THREE.MeshStandardMaterial;
            if (seen.has(m) || !std.emissive || std.emissiveIntensity <= 0 || std.emissive.getHex() === 0) continue;
            seen.add(m);
            dimmed.current.push([std, std.emissiveIntensity]);
            std.emissiveIntensity = 0;
          }
        });
      }
      // Build the scene for ray tracing: in the background worker when there is one, otherwise on the
      // main thread a tick later so the "Preparing…" message is on screen before the page pauses for it.
      const done = () => {
        if (!disposed.current.has(next)) tracer.current = next;
      };
      const syncBuild = () =>
        setTimeout(() => {
          if (disposed.current.has(next)) return;
          next.setScene(scene, camera);
          done();
        }, 40);
      if (hasWorker.current) next.setSceneAsync(scene, camera).then(done, syncBuild);
      else syncBuild();
      return;
    }
    const pt = tracer.current;
    if (!pt) {
      gl.render(scene, camera);
      return;
    }
    const preset = PHOTO_PRESETS[quality];
    const s = state.current;
    pt.pausePathTracing = s.done;
    pt.renderSample();
    const n = Math.floor(pt.samples);
    if (!s.done && n >= s.checked + CHECK_EVERY && denoiser.current) {
      s.checked = n;
      s.change = measure(gl, denoiser.current.display);
      const byCount = n / preset.maxSamples;
      const byClean = Number.isFinite(s.change) ? preset.stopAt / s.change : 0;
      s.done = n >= preset.maxSamples || (n >= preset.minSamples && s.change <= preset.stopAt);
      s.progress = s.done ? 1 : Math.min(0.97, Math.max(s.progress, byCount, byClean));
      report.current({ progress: s.progress, done: s.done, ready: true });
    } else if (n > 0 && s.checked === 0 && s.progress === 0) {
      report.current({ progress: 0.01, done: false, ready: true });
      s.progress = 0.01;
    }
  }, 1);
  return null;
}
