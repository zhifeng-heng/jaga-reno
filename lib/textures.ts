"use client";

import * as THREE from "three";
import type { Material } from "./types";

// Procedural textures drawn on a canvas — no image downloads needed.
// Each surface gets a colour map plus a height canvas; the height canvas becomes the normal and
// roughness maps, so grout, plank joints and grain catch the light and break up reflections.

const PX = 1024;

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shade(hex: string, amt: number) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext("2d")! };
}

// White = surface, black = recessed (joints, grout, pores).
function heightCanvas(w = PX) {
  const h = canvas(w);
  h.ctx.fillStyle = "#fff";
  h.ctx.fillRect(0, 0, w, w);
  return h;
}

export interface SurfaceMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  sizeM: number; // one texture tile covers this many metres
}

function toTexture(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// All UVs in the 3D view are in metres, so one tile spans sizeM.
function scaled(out: SurfaceMaps) {
  for (const t of [out.map, out.normalMap, out.roughnessMap]) t?.repeat.set(1 / out.sizeM, 1 / out.sizeM);
  return out;
}

// Normal map (tangent space, OpenGL convention) and roughness map from a height canvas.
function detailMaps(h: HTMLCanvasElement, strength: number, baseRough: number, seamRough: number) {
  const W = h.width;
  const H = h.height;
  const src = h.getContext("2d")!.getImageData(0, 0, W, H).data;
  const n = canvas(W, H);
  const r = canvas(W, H);
  const nImg = n.ctx.createImageData(W, H);
  const rImg = r.ctx.createImageData(W, H);
  const at = (x: number, y: number) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * W + x) * 4;
      nImg.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      nImg.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      nImg.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      nImg.data[i + 3] = 255;
      const rough = baseRough + (1 - at(x, y)) * (seamRough - baseRough);
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = Math.round(Math.min(1, Math.max(0.02, rough)) * 255);
      rImg.data[i + 3] = 255;
    }
  }
  n.ctx.putImageData(nImg, 0, 0);
  r.ctx.putImageData(rImg, 0, 0);
  return { normalMap: toTexture(n.c, false), roughnessMap: toTexture(r.c, false) };
}

type Ctx = CanvasRenderingContext2D;

function drawWood(ctx: Ctx, hc: Ctx, m: Material, r: () => number, sizeMm: number) {
  const plankW = m.tile ?? 180;
  const rows = Math.max(1, Math.round(sizeMm / plankW));
  const rowH = PX / rows;
  const plankLenPx = (1220 / sizeMm) * PX;
  for (let i = 0; i < rows; i++) {
    let x = -r() * plankLenPx;
    while (x < PX) {
      const len = plankLenPx * (0.7 + r() * 0.5);
      ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.07);
      ctx.fillRect(x, i * rowH, len, rowH);
      // grain
      ctx.strokeStyle = m.color2 ?? shade(m.color, -0.2);
      hc.strokeStyle = "#000";
      for (let g = 0; g < 9; g++) {
        const gy = i * rowH + r() * rowH;
        const w = 0.6 + r() * 1.4;
        const a = (r() - 0.5) * 6;
        const b = (r() - 0.5) * 6;
        for (const [c, alpha] of [
          [ctx, 0.18],
          [hc, 0.1],
        ] as const) {
          c.globalAlpha = alpha;
          c.lineWidth = w;
          c.beginPath();
          c.moveTo(x, gy);
          c.bezierCurveTo(x + len * 0.3, gy + a, x + len * 0.7, gy + b, x + len, gy);
          c.stroke();
        }
      }
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = shade(m.color2 ?? m.color, -0.25);
      ctx.fillRect(x, i * rowH, 1.5, rowH);
      hc.globalAlpha = 1;
      hc.fillStyle = "#000";
      hc.fillRect(x - 1, i * rowH, 2.5, rowH);
      ctx.globalAlpha = 1;
      x += len;
    }
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = shade(m.color2 ?? m.color, -0.25);
    ctx.fillRect(0, i * rowH, PX, 1.5);
    hc.fillStyle = "#000";
    hc.fillRect(0, i * rowH - 1, PX, 2.5);
    ctx.globalAlpha = 1;
  }
  hc.globalAlpha = 1;
}

function drawHerringbone(ctx: Ctx, hc: Ctx, m: Material, r: () => number) {
  const cols = 4;
  const colW = PX / cols;
  const step = colW / 2;
  for (let c = 0; c < cols; c++) {
    for (const k of [ctx, hc]) {
      k.save();
      k.beginPath();
      k.rect(c * colW, 0, colW, PX);
      k.clip();
    }
    const dir = c % 2 === 0 ? 1 : -1;
    for (let y = -colW * 2; y < PX + colW * 2; y += step) {
      const x0 = c * colW;
      const x1 = x0 + colW;
      const path = (k: Ctx) => {
        k.beginPath();
        k.moveTo(x0, y);
        k.lineTo(x1, y + dir * colW);
        k.lineTo(x1, y + dir * colW + step);
        k.lineTo(x0, y + step);
        k.closePath();
      };
      ctx.fillStyle = shade(m.color, (r() - 0.5) * 0.08);
      path(ctx);
      ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = shade(m.color2 ?? m.color, -0.25);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
      path(hc);
      hc.strokeStyle = "#000";
      hc.lineWidth = 2.5;
      hc.stroke();
    }
    ctx.restore();
    hc.restore();
  }
}

function grout(ctx: Ctx, hc: Ctx, m: Material, n: number) {
  ctx.fillStyle = m.color2 ?? shade(m.color, -0.12);
  hc.fillStyle = "#000";
  const s = PX / n;
  for (let i = 0; i <= n; i++) {
    ctx.fillRect(i * s - 1.5, 0, 3, PX);
    ctx.fillRect(0, i * s - 1.5, PX, 3);
    hc.fillRect(i * s - 3, 0, 6, PX);
    hc.fillRect(0, i * s - 3, PX, 6);
  }
}

function speckle(ctx: Ctx, base: string, r: () => number, count: number, amt: number, size = PX) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = 0.05 + r() * 0.07;
    ctx.fillStyle = shade(base, (r() - 0.5) * amt);
    const s = 2 + r() * 40;
    ctx.beginPath();
    ctx.arc(r() * size, r() * size, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawStone(ctx: Ctx, m: Material, r: () => number, size = PX) {
  speckle(ctx, m.color, r, 160, 0.06, size);
  ctx.strokeStyle = m.color2 ?? shade(m.color, -0.25);
  for (let v = 0; v < 6; v++) {
    ctx.globalAlpha = 0.2 + r() * 0.25;
    ctx.lineWidth = 0.8 + r() * 2.5;
    ctx.beginPath();
    let x = r() * size;
    let y = 0;
    ctx.moveTo(x, y);
    while (y < size) {
      const nx = x + (r() - 0.45) * 160;
      const ny = y + 60 + r() * 120;
      ctx.quadraticCurveTo(x + (r() - 0.5) * 120, (y + ny) / 2, nx, ny);
      x = nx;
      y = ny;
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawTerrazzo(ctx: Ctx, m: Material, r: () => number) {
  const chips = [m.color2 ?? "#8a8a8a", shade(m.color, -0.25), shade(m.color, 0.12), "#b58b6b", "#7f8c84"];
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = chips[Math.floor(r() * chips.length)];
    ctx.globalAlpha = 0.65 + r() * 0.35;
    const s = 3 + r() * 11;
    ctx.beginPath();
    const cx = r() * PX;
    const cy = r() * PX;
    const sides = 4 + Math.floor(r() * 3);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + r();
      const rr = s * (0.6 + r() * 0.6);
      if (k === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const floorCache = new Map<string, SurfaceMaps>();

// Floors (and tiled walls). UVs are in metres, so set repeat = 1 / sizeM on every map.
export function floorTexture(m: Material): SurfaceMaps | null {
  if (typeof document === "undefined") return null;
  const hit = floorCache.get(m.id);
  if (hit) return hit;
  const { c, ctx } = canvas(PX);
  const { c: hcv, ctx: hc } = heightCanvas();
  const r = rng(m.id);
  ctx.fillStyle = m.color;
  ctx.fillRect(0, 0, PX, PX);
  let sizeMm = 1000;
  let strength = 2.5;
  let seamRough = Math.min(1, m.roughness + 0.35);
  switch (m.pattern) {
    case "wood":
    case "slat":
      sizeMm = (m.tile ?? 180) * 6;
      drawWood(ctx, hc, m, r, sizeMm);
      break;
    case "herringbone":
      sizeMm = (m.tile ?? 120) * 10;
      drawHerringbone(ctx, hc, m, r);
      break;
    case "tile":
      sizeMm = (m.tile ?? 600) * 2;
      speckle(ctx, m.color, r, 120, 0.05);
      grout(ctx, hc, m, 2);
      strength = 3;
      seamRough = 0.95;
      break;
    case "stone":
      sizeMm = (m.tile ?? 600) * 2;
      drawStone(ctx, m, r);
      grout(ctx, hc, { ...m, color2: shade(m.color, -0.08) }, 2);
      strength = 3;
      seamRough = 0.95;
      break;
    case "terrazzo":
      sizeMm = (m.tile ?? 600) * 2;
      drawTerrazzo(ctx, m, r);
      grout(ctx, hc, { ...m, color2: shade(m.color, -0.1) }, 2);
      strength = 3;
      break;
    case "concrete":
      sizeMm = 2000;
      speckle(ctx, m.color, r, 500, 0.08);
      speckle(hc, "#ffffff", r, 300, 0.4);
      strength = 1;
      break;
    default:
      speckle(ctx, m.color, r, 60, 0.03);
  }
  const out: SurfaceMaps = { map: toTexture(c, true), ...detailMaps(hcv, strength, m.roughness, seamRough), sizeM: sizeMm / 1000 };
  scaled(out);
  floorCache.set(m.id, out);
  return out;
}

// ---------------------------------------------------------------- furniture surfaces

const surfCache = new Map<string, SurfaceMaps>();

// Wood veneer / wood-grain laminate. Grain runs along U; waves are periodic so the tile wraps cleanly.
export function woodGrain(color: string, color2?: string): SurfaceMaps | null {
  if (typeof document === "undefined") return null;
  const key = `wood|${color}|${color2 ?? ""}`;
  const hit = surfCache.get(key);
  if (hit) return hit;
  const S = 1024;
  const { c, ctx } = canvas(S);
  const { c: hcv, ctx: hc } = heightCanvas(S);
  const r = rng(key);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  const dark = color2 ?? shade(color, -0.16);
  // broad colour streaks
  for (let i = 0; i < 26; i++) {
    const y = r() * S;
    ctx.globalAlpha = 0.08 + r() * 0.1;
    ctx.fillStyle = r() > 0.5 ? shade(color, 0.05) : dark;
    ctx.fillRect(0, y, S, 6 + r() * 40);
  }
  // fine grain lines
  for (let i = 0; i < 260; i++) {
    const y0 = r() * S;
    const amp = 2 + r() * 9;
    const k = 1 + Math.floor(r() * 3);
    const ph = r() * Math.PI * 2;
    const w = 0.5 + r() * 1.6;
    const tone = r() > 0.25 ? dark : shade(color, 0.08);
    const alpha = 0.12 + r() * 0.28;
    for (const [cx, a, col] of [
      [ctx, alpha, tone],
      [hc, alpha * 0.5, "#000"],
    ] as const) {
      cx.globalAlpha = a;
      cx.strokeStyle = col;
      cx.lineWidth = w;
      cx.beginPath();
      for (let x = 0; x <= S; x += 16) {
        const y = y0 + Math.sin((x / S) * Math.PI * 2 * k + ph) * amp;
        if (x === 0) cx.moveTo(x, y);
        else cx.lineTo(x, y);
      }
      cx.stroke();
    }
  }
  // pores
  for (let i = 0; i < 2600; i++) {
    const x = r() * S;
    const y = r() * S;
    const len = 3 + r() * 14;
    ctx.globalAlpha = 0.12 + r() * 0.15;
    ctx.fillStyle = dark;
    ctx.fillRect(x, y, len, 1);
    hc.globalAlpha = 0.35;
    hc.fillStyle = "#000";
    hc.fillRect(x, y, len, 1);
  }
  ctx.globalAlpha = hc.globalAlpha = 1;
  const out: SurfaceMaps = { map: toTexture(c, true), ...detailMaps(hcv, 1.6, 0.55, 0.75), sizeM: 1.2 };
  scaled(out);
  surfCache.set(key, out);
  return out;
}

// Neutral woven-fabric detail (multiplied with the fabric colour). Tile covers 4 cm.
export function fabricWeave(): SurfaceMaps | null {
  if (typeof document === "undefined") return null;
  const hit = surfCache.get("fabric");
  if (hit) return hit;
  const S = 256;
  const { c, ctx } = canvas(S);
  const { c: hcv, ctx: hc } = heightCanvas(S);
  const r = rng("fabric");
  ctx.fillStyle = "#f2f2f2";
  ctx.fillRect(0, 0, S, S);
  hc.fillStyle = "#000";
  hc.fillRect(0, 0, S, S);
  const n = 32;
  const cell = S / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const over = (x + y) % 2 === 0;
      const v = 0.88 + r() * 0.12;
      ctx.fillStyle = `rgb(${v * 255},${v * 255},${v * 255})`;
      const [w, h] = over ? [cell * 0.92, cell * 0.6] : [cell * 0.6, cell * 0.92];
      ctx.fillRect(x * cell + (cell - w) / 2, y * cell + (cell - h) / 2, w, h);
      const g = hc.createRadialGradient(x * cell + cell / 2, y * cell + cell / 2, 0, x * cell + cell / 2, y * cell + cell / 2, cell * 0.6);
      g.addColorStop(0, "#fff");
      g.addColorStop(1, "#333");
      hc.fillStyle = g;
      hc.fillRect(x * cell + (cell - w) / 2, y * cell + (cell - h) / 2, w, h);
    }
  }
  const out: SurfaceMaps = { map: toTexture(c, true), ...detailMaps(hcv, 1.2, 0.85, 1), sizeM: 0.04 };
  scaled(out);
  surfCache.set("fabric", out);
  return out;
}

// Stone / quartz slab for countertops (no grout).
export function stoneSlab(m: Material): SurfaceMaps | null {
  if (typeof document === "undefined") return null;
  const key = `slab|${m.id}`;
  const hit = surfCache.get(key);
  if (hit) return hit;
  const { c, ctx } = canvas(PX);
  ctx.fillStyle = m.color;
  ctx.fillRect(0, 0, PX, PX);
  drawStone(ctx, m, rng(m.id));
  const out: SurfaceMaps = { map: toTexture(c, true), normalMap: null, roughnessMap: null, sizeM: 1.6 };
  scaled(out);
  surfCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- sky and surroundings

// Equirectangular backdrop: tropical sky, neighbouring HDB blocks, trees and ground far below.
// Canvas row 0 = zenith, row H/2 = horizon (eye level), row H = straight down.
function paintSky(W: number, evening: boolean) {
  const H = W / 2;
  const { c, ctx } = canvas(W, H);
  const r = rng(evening ? "dusk" : "day");
  const hz = H / 2;
  const wrap = (draw: (dx: number) => void) => [-W, 0, W].forEach(draw);

  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  if (evening) {
    sky.addColorStop(0, "#0b1226");
    sky.addColorStop(0.6, "#1f2a4a");
    sky.addColorStop(0.88, "#4b4060");
    sky.addColorStop(1, "#8a6258");
  } else {
    sky.addColorStop(0, "#3d74bd");
    sky.addColorStop(0.55, "#7ea8d6");
    sky.addColorStop(0.88, "#c6d9e9");
    sky.addColorStop(1, "#e2eaf0");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, hz + 2);

  // clouds
  const s = W / 2048;
  for (let i = 0; i < 46; i++) {
    const cx = r() * W;
    const cy = hz * (0.45 + r() * 0.48);
    const n = 6 + Math.floor(r() * 9);
    const spread = (40 + r() * 90) * s;
    for (let k = 0; k < n; k++) {
      const x = cx + (r() - 0.5) * spread * 2;
      const y = cy + (r() - 0.6) * spread * 0.35;
      const rad = (10 + r() * 34) * s * (cy / hz);
      ctx.globalAlpha = evening ? 0.12 : 0.28 + r() * 0.3;
      ctx.fillStyle = evening ? "#6a5c78" : "#ffffff";
      wrap((dx) => {
        ctx.beginPath();
        ctx.ellipse(x + dx, y, rad * 1.6, rad * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }
  ctx.globalAlpha = 1;

  // ground far below (we are several storeys up)
  const ground = ctx.createLinearGradient(0, hz, 0, H);
  if (evening) {
    ground.addColorStop(0, "#1b1d24");
    ground.addColorStop(1, "#0e1013");
  } else {
    ground.addColorStop(0, "#9aa39a");
    ground.addColorStop(0.3, "#7c8a6c");
    ground.addColorStop(1, "#5f665a");
  }
  ctx.fillStyle = ground;
  ctx.fillRect(0, hz, W, H - hz);
  if (evening) {
    for (let i = 0; i < 220; i++) {
      ctx.globalAlpha = 0.5 + r() * 0.5;
      ctx.fillStyle = r() > 0.3 ? "#ffb35c" : "#fff2d0";
      ctx.fillRect(r() * W, hz + 60 * s + r() * (H - hz) * 0.7, 2 * s, 2 * s);
    }
    ctx.globalAlpha = 1;
  }

  // blocks: a hazy far row, then a nearer row with window grids
  const facade = evening ? ["#2b2f38", "#30343d", "#272a31"] : ["#efe9df", "#e6e1d6", "#f3efe6", "#dfe3e2", "#e9dccb", "#d9dfe6"];
  const accents = evening ? ["#3a3440"] : ["#b9846a", "#7f9cb0", "#9bb08a", "#c7a76d", "#a7a1b6"];
  const rows: { top: [number, number]; bottom: number; haze: number; win: number }[] = [
    { top: [hz - 70 * s, hz - 25 * s], bottom: hz + 40 * s, haze: 0.55, win: 0.25 },
    { top: [hz - 150 * s, hz - 60 * s], bottom: hz + 120 * s, haze: 0.12, win: 1 },
  ];
  for (const row of rows) {
    let x = r() * 80 * s;
    while (x < W) {
      const bw = (70 + r() * 170) * s;
      const top = row.top[0] + r() * (row.top[1] - row.top[0]);
      const col = facade[Math.floor(r() * facade.length)];
      const acc = accents[Math.floor(r() * accents.length)];
      const floors = Math.floor((row.bottom - top) / (7 * s));
      wrap((dx) => {
        const bx = x + dx;
        ctx.fillStyle = col;
        ctx.fillRect(bx, top, bw, row.bottom - top);
        ctx.fillStyle = acc;
        ctx.fillRect(bx, top, bw, 6 * s);
        ctx.fillRect(bx + bw * 0.42, top, bw * 0.16, row.bottom - top);
        ctx.fillStyle = evening ? "#1d2027" : shade(col, -0.08);
        ctx.fillRect(bx + bw - 4 * s, top, 4 * s, row.bottom - top);
        for (let f = 1; f < floors; f++) {
          const y = top + f * 7 * s;
          for (let wx = bx + 4 * s; wx < bx + bw - 6 * s; wx += 6 * s) {
            if (wx > bx + bw * 0.42 - 3 * s && wx < bx + bw * 0.58) continue;
            const lit = evening && r() < 0.45;
            ctx.globalAlpha = row.win * (evening ? (lit ? 0.95 : 0.6) : 0.5);
            ctx.fillStyle = lit ? (r() > 0.25 ? "#ffd28f" : "#dfe9ff") : evening ? "#15171c" : "#6d7782";
            ctx.fillRect(wx, y + 1.5 * s, 3.2 * s, 3 * s);
          }
        }
        ctx.globalAlpha = 1;
      });
      x += bw + (20 + r() * 110) * s;
    }
    // atmospheric haze over each row
    ctx.globalAlpha = row.haze;
    ctx.fillStyle = evening ? "#2a2c3c" : "#dfe7ee";
    ctx.fillRect(0, row.top[0] - 10, W, row.bottom - row.top[0] + 10);
    ctx.globalAlpha = 1;
  }

  // tree canopy along the foot of the blocks
  const greens = evening ? ["#10150f", "#141a12"] : ["#4f6b3e", "#5e7d48", "#3f5a33", "#6b8a52"];
  for (let i = 0; i < 1400; i++) {
    const x = r() * W;
    const y = hz + (95 + r() * 70) * s;
    ctx.fillStyle = greens[Math.floor(r() * greens.length)];
    ctx.beginPath();
    ctx.arc(x, y, (5 + r() * 12) * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // horizon haze band
  const haze = ctx.createLinearGradient(0, hz - 60 * s, 0, hz + 60 * s);
  haze.addColorStop(0, "rgba(255,255,255,0)");
  haze.addColorStop(0.5, evening ? "rgba(120,90,100,0.12)" : "rgba(235,240,245,0.28)");
  haze.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, hz - 60 * s, W, 120 * s);
  return c;
}

const skyCache = new Map<string, THREE.Texture>();

// What you see through the windows (8-bit sRGB, sharp).
export function skyBackground(evening: boolean): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const key = `bg|${evening}`;
  let t = skyCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(paintSky(4096, evening));
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    skyCache.set(key, t);
  }
  return t;
}

// The same surroundings as linear half-float light, for image-based lighting (live view and photo mode).
export function skyEnvironment(evening: boolean): THREE.DataTexture | null {
  if (typeof document === "undefined") return null;
  const key = `env|${evening}`;
  const hit = skyCache.get(key) as THREE.DataTexture | undefined;
  if (hit) return hit;
  const W = 1024;
  const H = 512;
  const { ctx } = canvas(W, H);
  ctx.drawImage(paintSky(2048, evening), 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    lut[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  // Light, not scenery: the sky is desaturated (a pure blue sky would tint every wall), and below the
  // horizon becomes a warm neutral, standing in for light bouncing off floors and furniture.
  const below = evening ? [0.03, 0.028, 0.026] : [0.36, 0.33, 0.29];
  const data = new Uint16Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W * 4; // DataTexture row 0 is the bottom (straight down)
    const up = (y - H / 2) / (H / 2); // -1 straight down … 1 zenith
    const ground = Math.min(1, Math.max(0, (0.06 - up) / 0.12));
    // Open sky is much brighter than its 8-bit paint suggests.
    const boost = up > 0.03 ? 1.5 : 1;
    for (let x = 0; x < W * 4; x += 4) {
      const o = y * W * 4 + x;
      const rgb = [lut[px[src + x]], lut[px[src + x + 1]], lut[px[src + x + 2]]];
      const lum = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      for (let k = 0; k < 3; k++) {
        const sky = (rgb[k] * 0.45 + lum * 0.55) * boost;
        data[o + k] = THREE.DataUtils.toHalfFloat(sky * (1 - ground) + below[k] * ground);
      }
      data[o + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  skyCache.set(key, t);
  return t;
}

// Approximate colour of a light source at a given colour temperature (Kelvin).
export function kelvinToHex(k: number) {
  const t = k / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.47 * Math.log(t) - 161.12;
    b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  } else {
    r = 329.7 * Math.pow(t - 60, -0.1332);
    g = 288.12 * Math.pow(t - 60, -0.0755);
    b = 255;
  }
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
  return `#${[r, g, b].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
}
