import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { P2 } from "@/lib/curves";

// Shared geometry for the 3D view. UVs are in metres so procedural textures keep real-world scale
// (a texture with repeat = 1 / tileSizeM looks the same on a bedside and on a wardrobe).

const cache = new Map<string, THREE.BufferGeometry>();

type Axis = "x" | "y" | "z";
const AXES: Axis[] = ["x", "y", "z"];

// Box-projected UVs: each vertex uses the face its normal points to; U runs along that face's longer edge.
function metreUVs(g: THREE.BufferGeometry, size: Record<Axis, number>) {
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  // Shift the pattern per box size so identical textures don't line up on every panel.
  const shift = ((size.x * 13.7 + size.y * 7.3 + size.z * 3.1) % 1) * 1.1;
  for (let i = 0; i < pos.count; i++) {
    const n = { x: Math.abs(nrm.getX(i)), y: Math.abs(nrm.getY(i)), z: Math.abs(nrm.getZ(i)) };
    const a: Axis = n.x >= n.y && n.x >= n.z ? "x" : n.y >= n.z ? "y" : "z";
    const [b, c] = AXES.filter((k) => k !== a);
    const [u, v] = size[b] >= size[c] ? [b, c] : [c, b];
    const p = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
    uv[i * 2] = p[u] + size[u] / 2 + shift;
    uv[i * 2 + 1] = p[v] + size[v] / 2;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

// Box with softly rounded edges (bevels catch highlights the way real furniture edges do).
export function boxGeometry(w: number, h: number, d: number, radius = 0, segments = 1) {
  const key = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${radius.toFixed(4)}|${segments}`;
  let g = cache.get(key);
  if (!g) {
    g = radius > 0.0005 ? new RoundedBoxGeometry(w, h, d, segments, radius) : new THREE.BoxGeometry(w, h, d);
    metreUVs(g, { x: w, y: h, z: d });
    cache.set(key, g);
  }
  return g;
}

// One face slab of a wall. U follows the wall from its start point and V is height above the floor,
// so tiles and paint texture line up across pieces around doors and windows.
export function wallSlabGeometry(len: number, h: number, t: number, u0: number, v0: number) {
  const g = new THREE.BoxGeometry(len, h, t);
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + len / 2 + u0;
    const y = pos.getY(i) + h / 2 + v0;
    const z = pos.getZ(i);
    if (Math.abs(nrm.getX(i)) > 0.5) {
      uv[i * 2] = z;
      uv[i * 2 + 1] = y;
    } else if (Math.abs(nrm.getY(i)) > 0.5) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = z;
    } else {
      uv[i * 2] = x;
      uv[i * 2 + 1] = y;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

// Pleated curtain: a sheet folded into soft waves along its width.
export function pleatGeometry(w: number, h: number, pitch: number, depth: number) {
  const key = `pleat|${w.toFixed(3)}|${h.toFixed(3)}|${pitch.toFixed(3)}|${depth.toFixed(3)}`;
  let g = cache.get(key);
  if (!g) {
    const segs = Math.max(8, Math.round((w / pitch) * 10));
    g = new THREE.PlaneGeometry(w, h, segs, 1);
    const pos = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, (depth / 2) * Math.sin(((x + w / 2) / pitch) * Math.PI * 2));
      uv.setXY(i, (x + w / 2) * 1.15, pos.getY(i) + h / 2);
    }
    g.computeVertexNormals();
    cache.set(key, g);
  }
  return g;
}

function mulberry(seed: string) {
  let a = 1779033703;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 3432918353);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEAF_GREENS = ["#4f7340", "#5e8549", "#3f6234", "#6a9152", "#56783f"].map((c) => new THREE.Color(c).convertSRGBToLinear());

// Clusters of individual drooping leaves, merged into one mesh with per-leaf colour variation.
// clusters: [x, y, z, radius] in metres.
export function foliageGeometry(seed: string, clusters: [number, number, number, number][], leafLen: number) {
  const key = `leaf|${seed}|${leafLen.toFixed(3)}|${clusters.map((c) => c.map((v) => v.toFixed(3)).join(",")).join(";")}`;
  let g = cache.get(key);
  if (g) return g;
  const r = mulberry(key);
  const pos: number[] = [];
  const col: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const SEG = 5;
  for (const [cx, cy, cz, cr] of clusters) {
    const n = Math.round(16 + (cr / leafLen) * 16);
    for (let i = 0; i < n; i++) {
      const dir = new THREE.Vector3(r() * 2 - 1, r() * 1.5 - 0.35, r() * 2 - 1).normalize();
      const base = new THREE.Vector3(cx, cy, cz).addScaledVector(dir, cr * (0.1 + r() * 0.5));
      const len = leafLen * (0.65 + r() * 0.6);
      const wid = len * (0.3 + r() * 0.14);
      let side = new THREE.Vector3().crossVectors(dir, up);
      if (side.lengthSq() < 1e-4) side = new THREE.Vector3(1, 0, 0);
      side.normalize().applyAxisAngle(dir, (r() - 0.5) * 0.9);
      const face = new THREE.Vector3().crossVectors(side, dir).normalize();
      const droop = 0.15 + r() * 0.35;
      const green = LEAF_GREENS[Math.floor(r() * LEAF_GREENS.length)];
      const ring: THREE.Vector3[][] = [];
      for (let k = 0; k <= SEG; k++) {
        const s = k / SEG;
        const c = base.clone().addScaledVector(dir, len * s).addScaledVector(up, -len * droop * s * s);
        const hw = (wid / 2) * Math.pow(Math.sin(Math.PI * Math.min(0.98, s * 0.92 + 0.04)), 0.8);
        const curl = face.clone().multiplyScalar(hw * 0.35);
        ring.push([c.clone().addScaledVector(side, hw).add(curl), c, c.clone().addScaledVector(side, -hw).add(curl)]);
      }
      for (let k = 0; k < SEG; k++) {
        const [a0, m0, b0] = ring[k];
        const [a1, m1, b1] = ring[k + 1];
        for (const tri of [
          [a0, m0, a1],
          [m0, m1, a1],
          [m0, b0, m1],
          [b0, b1, m1],
        ]) {
          for (const p of tri) {
            pos.push(p.x, p.y, p.z);
            col.push(green.r, green.g, green.b);
          }
        }
      }
    }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  cache.set(key, g);
  return g;
}

const vec = (pts: P2[], flipY: boolean) => pts.map((p) => new THREE.Vector2(p.x, flipY ? -p.y : p.y));

// Extruded outline for the curved pieces, smooth along curves but crisp at corners. `soft` rounds the
// top and bottom edges (cushions, worktops) without changing the overall size.
function extrude(outline: P2[], holes: P2[][], depth: number, flipY: boolean, soft: number) {
  const shape = new THREE.Shape(vec(outline, flipY));
  for (const h of holes) shape.holes.push(new THREE.Path(vec(h, flipY)));
  const b = Math.min(soft, depth * 0.45);
  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(depth - 2 * b, 0.001),
    bevelEnabled: b > 0.0005,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: 3,
    curveSegments: 1,
  });
  raw.translate(0, 0, b);
  const g = toCreasedNormals(raw, Math.PI / 5);
  raw.dispose();
  return g;
}

// A plan outline (x across, y towards the front, metres) raised from the floor to `height`.
export function prismGeometry(key: string, outline: P2[], height: number, soft = 0) {
  const k = `prism|${key}`;
  let g = cache.get(k);
  if (!g) {
    g = extrude(outline, [], height, true, soft).rotateX(-Math.PI / 2);
    cache.set(k, g);
  }
  return g;
}

// A front-view outline (x across, y up, metres), optionally with openings, given `depth` front to back
// and centred on the item's depth.
export function facadeGeometry(key: string, outline: P2[], depth: number, holes: P2[][] = []) {
  const k = `facade|${key}`;
  let g = cache.get(k);
  if (!g) {
    g = extrude(outline, holes, depth, false, 0).translate(0, 0, -depth / 2);
    cache.set(k, g);
  }
  return g;
}
