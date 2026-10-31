import type { Design, Item, Opening, Plan, Pt, Room, Rot, Wall } from "./types";

export const uid = (prefix = "id") => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const snap = (v: number, step: number) => Math.round(v / step) * step;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- walls

export function wallLength(w: Wall) {
  return Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
}

export function wallDir(w: Wall): Pt {
  const len = wallLength(w) || 1;
  return { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
}

// Left-hand normal of a→b in plan coordinates. Opening.swing = +1 means this side.
export function wallNormal(w: Wall): Pt {
  const d = wallDir(w);
  return { x: -d.y, y: d.x };
}

export function pointOnWall(w: Wall, t: number): Pt {
  const d = wallDir(w);
  return { x: w.a.x + d.x * t, y: w.a.y + d.y * t };
}

export function isAxisAligned(w: Wall) {
  return Math.abs(w.a.x - w.b.x) < 1 || Math.abs(w.a.y - w.b.y) < 1;
}

// Corner polygon of a wall slab (works for any angle).
export function wallPolygon(w: Wall, from = 0, to = wallLength(w)): Pt[] {
  const n = wallNormal(w);
  const h = w.thickness / 2;
  const p0 = pointOnWall(w, from);
  const p1 = pointOnWall(w, to);
  return [
    { x: p0.x + n.x * h, y: p0.y + n.y * h },
    { x: p1.x + n.x * h, y: p1.y + n.y * h },
    { x: p1.x - n.x * h, y: p1.y - n.y * h },
    { x: p0.x - n.x * h, y: p0.y - n.y * h },
  ];
}

export function wallRect(w: Wall): Rect {
  const poly = wallPolygon(w);
  return bboxOf(poly);
}

export function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function projectOnWall(w: Wall, p: Pt) {
  const d = wallDir(w);
  return (p.x - w.a.x) * d.x + (p.y - w.a.y) * d.y;
}

// Swept area of a door leaf (axis-aligned box covering the arc), for clash checks.
export function openingSwingRect(w: Wall, o: Opening): Rect | null {
  if (o.type === "window" || o.type === "sliding") return null;
  const n = wallNormal(w);
  const side = o.swing ?? 1;
  const depth = (o.type === "bifold" ? o.width / 2 : o.width) + w.thickness / 2;
  const c = pointOnWall(w, o.offset);
  const d = wallDir(w);
  const half = o.width / 2;
  const pts = [
    { x: c.x - d.x * half, y: c.y - d.y * half },
    { x: c.x + d.x * half, y: c.y + d.y * half },
    { x: c.x - d.x * half + n.x * side * depth, y: c.y - d.y * half + n.y * side * depth },
    { x: c.x + d.x * half + n.x * side * depth, y: c.y + d.y * half + n.y * side * depth },
  ];
  return bboxOf(pts);
}

// ---------------------------------------------------------------- polygons

export function bboxOf(pts: Pt[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

export function polygonArea(poly: Pt[]) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
}

export function polygonCentroid(poly: Pt[]): Pt {
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
    a += f;
  }
  if (Math.abs(a) < 1e-6) {
    const b = bboxOf(poly);
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInPolygon(p: Pt, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

// A label point that is guaranteed to sit inside the polygon (centroid if inside, else best interior sample).
export function labelPoint(poly: Pt[]): Pt {
  const c = polygonCentroid(poly);
  if (pointInPolygon(c, poly)) return c;
  const b = bboxOf(poly);
  let best = c;
  let bestScore = -Infinity;
  const steps = 12;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const p = { x: b.x0 + ((b.x1 - b.x0) * i) / steps, y: b.y0 + ((b.y1 - b.y0) * j) / steps };
      if (!pointInPolygon(p, poly)) continue;
      let dmin = Infinity;
      for (let k = 0; k < poly.length; k++) dmin = Math.min(dmin, distToSegment(p, poly[k], poly[(k + 1) % poly.length]));
      if (dmin > bestScore) {
        bestScore = dmin;
        best = p;
      }
    }
  }
  return best;
}

export function roomAt(rooms: Room[], p: Pt): Room | undefined {
  return rooms.find((r) => pointInPolygon(p, r.poly));
}

export function planBounds(plan: Plan): Rect {
  const pts: Pt[] = [];
  for (const w of plan.walls) pts.push(...wallPolygon(w));
  for (const r of plan.rooms) pts.push(...r.poly);
  if (!pts.length) return { x0: 0, y0: 0, x1: 10000, y1: 8000 };
  return bboxOf(pts);
}

// ---------------------------------------------------------------- items

export function footprintSize(item: Pick<Item, "w" | "d" | "rot">) {
  const swap = item.rot === 90 || item.rot === 270;
  return { sx: swap ? item.d : item.w, sy: swap ? item.w : item.d };
}

export function itemRect(item: Pick<Item, "x" | "y" | "w" | "d" | "rot">): Rect {
  const { sx, sy } = footprintSize(item);
  return { x0: item.x - sx / 2, y0: item.y - sy / 2, x1: item.x + sx / 2, y1: item.y + sy / 2 };
}

// Unit vector the front of an item faces.
export function frontDir(rot: Rot): Pt {
  switch (rot) {
    case 0:
      return { x: 0, y: 1 };
    case 90:
      return { x: -1, y: 0 };
    case 180:
      return { x: 0, y: -1 };
    default:
      return { x: 1, y: 0 };
  }
}

export function nextRot(rot: Rot, dir: 1 | -1 = 1): Rot {
  return (((rot + 90 * dir) % 360) + 360) % 360 as Rot;
}

export function rectsOverlap(a: Rect, b: Rect, margin = 0) {
  return a.x0 < b.x1 - margin && a.x1 > b.x0 + margin && a.y0 < b.y1 - margin && a.y1 > b.y0 + margin;
}

export function rectCenter(r: Rect): Pt {
  return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
}

export function inflate(r: Rect, m: number): Rect {
  return { x0: r.x0 - m, y0: r.y0 - m, x1: r.x1 + m, y1: r.y1 + m };
}

// Free distance from a rect edge, travelling in `dir`, until hitting any obstacle rect.
// Only obstacles that overlap the edge's lateral span are considered.
export function freeDistance(r: Rect, dir: Pt, obstacles: Rect[], maxDist = 6000) {
  let best = maxDist;
  for (const o of obstacles) {
    if (dir.x !== 0) {
      if (o.y1 <= r.y0 + 1 || o.y0 >= r.y1 - 1) continue;
      const d = dir.x > 0 ? o.x0 - r.x1 : r.x0 - o.x1;
      if (d >= -1 && d < best) best = Math.max(0, d);
    } else {
      if (o.x1 <= r.x0 + 1 || o.x0 >= r.x1 - 1) continue;
      const d = dir.y > 0 ? o.y0 - r.y1 : r.y0 - o.y1;
      if (d >= -1 && d < best) best = Math.max(0, d);
    }
  }
  return best;
}

// ---------------------------------------------------------------- arches in doorways

// The interior doorway nearest to p, for fitting an arch into it. Skips windows, the main door and the
// household shelter door (HDB doesn't allow changes there).
export function nearestDoorway(p: Pt, walls: Wall[], openings: Opening[], maxDist = 1200) {
  let best: { at: Pt; rot: Rot; width: number; height: number } | null = null;
  let bestD = maxDist;
  for (const o of openings) {
    if (o.type === "window" || o.type === "main") continue;
    const w = walls.find((x) => x.id === o.wallId);
    if (!w || w.kind === "shelter") continue;
    const at = pointOnWall(w, o.offset);
    const dist = Math.hypot(at.x - p.x, at.y - p.y);
    if (dist >= bestD) continue;
    const d = wallDir(w);
    bestD = dist;
    best = { at, rot: (Math.abs(d.x) >= Math.abs(d.y) ? 0 : 90) as Rot, width: o.width, height: o.height };
  }
  return best;
}

// Centre an arch in the nearest doorway, as wide and tall as the opening.
export function fitArch(it: Item, walls: Wall[], openings: Opening[], maxDist = 1200): Item {
  const door = nearestDoorway(it, walls, openings, maxDist);
  if (!door) return it;
  return { ...it, x: Math.round(door.at.x), y: Math.round(door.at.y), rot: door.rot, w: Math.round(door.width), h: Math.max(1800, Math.round(door.height || 2100)) };
}

// ---------------------------------------------------------------- effective plan for a design

export function effectiveWalls(plan: Plan, design: Design): Wall[] {
  const hacked = new Set(design.hackedWallIds);
  return [...plan.walls.filter((w) => !hacked.has(w.id)), ...design.extraWalls];
}

export function effectiveOpenings(plan: Plan, design: Design): Opening[] {
  const hacked = new Set(design.hackedWallIds);
  return [...plan.openings.filter((o) => !hacked.has(o.wallId)), ...design.extraOpenings];
}

export const mm2 = (a: number) => a / 1e6;
export const fmtM = (mm: number) => `${(mm / 1000).toFixed(2)} m`;
export const fmtArea = (mm2v: number) => `${(mm2v / 1e6).toFixed(1)} m²`;

// Push floor items out of walls they slightly overlap (AI output is approximate).
// Only small penetrations (< maxPush) are corrected; anything larger is left for the checks to flag.
export function settleItems(items: Item[], walls: Wall[], skip: (it: Item) => boolean, maxPush = 250): Item[] {
  const rects = walls.map(wallRect);
  return items.map((it) => {
    if (skip(it)) return it;
    let { x, y } = it;
    for (let pass = 0; pass < 3; pass++) {
      const r = itemRect({ ...it, x, y });
      let moved = false;
      for (const w of rects) {
        if (!rectsOverlap(r, w, 1)) continue;
        const pushRight = w.x1 - r.x0;
        const pushLeft = r.x1 - w.x0;
        const pushDown = w.y1 - r.y0;
        const pushUp = r.y1 - w.y0;
        const best = Math.min(pushRight, pushLeft, pushDown, pushUp);
        if (best > maxPush) continue;
        if (best === pushRight) x += pushRight;
        else if (best === pushLeft) x -= pushLeft;
        else if (best === pushDown) y += pushDown;
        else y -= pushUp;
        moved = true;
        break;
      }
      if (!moved) break;
    }
    if (x === it.x && y === it.y) return it;
    // Don't fix a wall clash by creating a clash with another piece.
    const moved = itemRect({ ...it, x, y });
    const before = itemRect(it);
    const others = items.filter((o) => o !== it && !skip(o));
    if (others.some((o) => rectsOverlap(moved, itemRect(o), 20) && !rectsOverlap(before, itemRect(o), 20))) return it;
    return { ...it, x: Math.round(x), y: Math.round(y) };
  });
}
