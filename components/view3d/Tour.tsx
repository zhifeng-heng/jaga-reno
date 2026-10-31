"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { getCatalog } from "@/lib/catalog";
import {
  distToSegment,
  effectiveOpenings,
  effectiveWalls,
  frontDir,
  itemRect,
  labelPoint,
  planBounds,
  pointInPolygon,
  pointOnWall,
  polygonArea,
  roomAt,
  wallLength,
  wallNormal,
} from "@/lib/geometry";
import type { Design, FurnitureKind, Item, Opening, Plan, Pt, Room, Wall } from "@/lib/types";

// Guided tour: walks the flat the way an agent would show it — in through the main door, living and
// dining, kitchen, then each bedroom (peeking into the bathrooms), pausing to look around each room.
// The route is planned on a walkable grid so it goes through doorways and around furniture.

const M = 0.001;
const CELL = 150; // grid resolution, mm
const BODY = 320; // keep this far from walls, mm
const EYE = 1.6; // eye height, m
const PACE = 0.6; // average walking speed, m/s

export interface TourStop {
  title: string;
  subtitle: string;
}

type Seg =
  | { kind: "move"; curve: THREE.CatmullRomCurve3; length: number; duration: number; stop: number; endYaw: number }
  | { kind: "look"; pos: THREE.Vector3; yaws: number[]; duration: number; stop: number };

export interface Tour {
  segments: Seg[];
  stops: TourStop[];
  duration: number;
}

// ---------------------------------------------------------------- walkable grid

interface Span {
  a: Pt;
  b: Pt;
  half: number;
}

const PASSABLE_KINDS = new Set<FurnitureKind>(["rug", "curtain", "pendant", "ceilingFan", "tv"]);

class Grid {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  open: Uint8Array; // inside the flat and clear of walls
  free: Uint8Array; // open and clear of furniture
  clearance: Float32Array; // distance to the nearest wall, mm

  constructor(plan: Plan, design: Design) {
    const b = planBounds(plan);
    this.x0 = b.x0;
    this.y0 = b.y0;
    this.nx = Math.ceil((b.x1 - b.x0) / CELL);
    this.ny = Math.ceil((b.y1 - b.y0) / CELL);
    const n = this.nx * this.ny;
    this.open = new Uint8Array(n);
    this.free = new Uint8Array(n);
    this.clearance = new Float32Array(n);

    const walls = effectiveWalls(plan, design);
    const openings = effectiveOpenings(plan, design);
    const spans: Span[] = [];
    for (const w of walls) {
      const L = wallLength(w);
      const gaps = openings
        .filter((o) => o.wallId === w.id && o.type !== "window")
        .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as const)
        .sort((p, q) => p[0] - q[0]);
      let cur = 0;
      for (const [s, e] of gaps) {
        if (s > cur) spans.push({ a: pointOnWall(w, cur), b: pointOnWall(w, s), half: w.thickness / 2 });
        cur = Math.max(cur, e);
      }
      if (cur < L) spans.push({ a: pointOnWall(w, cur), b: pointOnWall(w, L), half: w.thickness / 2 });
      // Hinged door leaves stand open at 90°: walk around them, not through them.
      for (const o of openings.filter((k) => k.wallId === w.id && (k.type === "door" || k.type === "bifold"))) {
        const nrm = wallNormal(w);
        const side = o.swing ?? 1;
        const leaf = o.type === "bifold" ? o.width / 2 : o.width;
        const h = pointOnWall(w, o.hinge === "b" ? o.offset + o.width / 2 : o.offset - o.width / 2);
        const start = { x: h.x + nrm.x * side * (w.thickness / 2), y: h.y + nrm.y * side * (w.thickness / 2) };
        spans.push({ a: start, b: { x: start.x + nrm.x * side * leaf, y: start.y + nrm.y * side * leaf }, half: 20 });
      }
    }

    const rooms = plan.rooms.filter((r) => r.type !== "ledge" && r.type !== "shelter");
    const blocks = design.items
      .filter((it) => (it.elevation ?? 0) < 400 && it.h >= 300 && !PASSABLE_KINDS.has(getCatalog(it.catalogId)?.kind ?? "rug"))
      .map((it) => {
        const r = itemRect(it);
        return { x0: r.x0 - 220, y0: r.y0 - 220, x1: r.x1 + 220, y1: r.y1 + 220 };
      });

    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i;
        const p = this.center(i, j);
        if (!rooms.some((r) => pointInPolygon(p, r.poly))) continue;
        let c = Infinity;
        for (const s of spans) c = Math.min(c, distToSegment(p, s.a, s.b) - s.half);
        this.clearance[k] = c;
        if (c < BODY) continue;
        this.open[k] = 1;
        if (!blocks.some((r) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1)) this.free[k] = 1;
      }
    }
  }

  center(i: number, j: number): Pt {
    return { x: this.x0 + (i + 0.5) * CELL, y: this.y0 + (j + 0.5) * CELL };
  }

  cell(p: Pt): [number, number] {
    return [Math.floor((p.x - this.x0) / CELL), Math.floor((p.y - this.y0) / CELL)];
  }

  ok(i: number, j: number, mask: Uint8Array) {
    return i >= 0 && j >= 0 && i < this.nx && j < this.ny && mask[j * this.nx + i] === 1;
  }

  // Nearest usable cell to p (breadth-first search outwards).
  snap(p: Pt, mask: Uint8Array): Pt | null {
    const [ci, cj] = this.cell(p);
    for (let r = 0; r < 30; r++) {
      let best: Pt | null = null;
      let bd = Infinity;
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || !this.ok(i, j, mask)) continue;
          const c = this.center(i, j);
          const d = Math.hypot(c.x - p.x, c.y - p.y);
          if (d < bd) {
            bd = d;
            best = c;
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  sees(a: Pt, b: Pt, mask: Uint8Array) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / 60));
    for (let k = 0; k <= n; k++) {
      const [i, j] = this.cell({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
      if (!this.ok(i, j, mask)) return false;
    }
    return true;
  }

  // A* over 8-connected cells, then pulled taut so the walk takes straight lines between corners.
  route(from: Pt, to: Pt, mask: Uint8Array): Pt[] | null {
    const [si, sj] = this.cell(from);
    const [ti, tj] = this.cell(to);
    if (!this.ok(si, sj, mask) || !this.ok(ti, tj, mask)) return null;
    const N = this.nx * this.ny;
    const g = new Float32Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const start = sj * this.nx + si;
    const goal = tj * this.nx + ti;
    g[start] = 0;
    const heap: [number, number][] = [[Math.hypot(ti - si, tj - sj), start]];
    while (heap.length) {
      let bi = 0;
      for (let k = 1; k < heap.length; k++) if (heap[k][0] < heap[bi][0]) bi = k;
      const [, cur] = heap.splice(bi, 1)[0];
      if (cur === goal) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % this.nx;
      const cj = Math.floor(cur / this.nx);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di;
          const nj = cj + dj;
          if (!this.ok(ni, nj, mask)) continue;
          if (di && dj && (!this.ok(ci + di, cj, mask) || !this.ok(ci, cj + dj, mask))) continue;
          const nk = nj * this.nx + ni;
          // Prefer the middle of corridors and doorways.
          const hug = Math.max(0, 700 - this.clearance[nk]) / 700;
          const cost = g[cur] + Math.hypot(di, dj) * (1 + hug * 1.5);
          if (cost < g[nk]) {
            g[nk] = cost;
            prev[nk] = cur;
            heap.push([cost + Math.hypot(ti - ni, tj - nj), nk]);
          }
        }
      }
    }
    if (prev[goal] === -1 && goal !== start) return null;
    const cells: Pt[] = [];
    for (let k = goal; k !== -1; k = prev[k]) cells.unshift(this.center(k % this.nx, Math.floor(k / this.nx)));
    cells[0] = from;
    cells[cells.length - 1] = to;
    const taut: Pt[] = [cells[0]];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.sees(cells[i], cells[j], mask)) j--;
      taut.push(cells[j]);
      i = j;
    }
    return taut;
  }
}

// ---------------------------------------------------------------- stops

const yawTo = (from: Pt, to: Pt) => Math.atan2(-(to.x - from.x), -(to.y - from.y));
const KITCHEN_KINDS = new Set<FurnitureKind>(["kitchenBase", "kitchenSink", "kitchenHob", "kitchenWall", "kitchenTall", "fridge", "island"]);
const LIVING_KINDS = new Set<FurnitureKind>(["sofa", "sofaL", "armchair", "tvConsole", "coffeeTable"]);

function centroid(items: Item[]): Pt | null {
  if (!items.length) return null;
  return { x: items.reduce((s, i) => s + i.x, 0) / items.length, y: items.reduce((s, i) => s + i.y, 0) / items.length };
}

interface DoorLink {
  at: Pt; // centre of the doorway
  into: Pt; // unit normal pointing into the room
}

// Doorways into a room (doors, sliding and bifold openings) and which room is on the other side.
function doorsOf(plan: Plan, walls: Wall[], openings: Opening[], room: Room): (DoorLink & { other?: Room })[] {
  const out: (DoorLink & { other?: Room })[] = [];
  for (const o of openings) {
    if (o.type === "window") continue;
    const w = walls.find((k) => k.id === o.wallId);
    if (!w) continue;
    const n = wallNormal(w);
    const c = pointOnWall(w, o.offset);
    const off = w.thickness / 2 + 300;
    const plus = roomAt(plan.rooms, { x: c.x + n.x * off, y: c.y + n.y * off });
    const minus = roomAt(plan.rooms, { x: c.x - n.x * off, y: c.y - n.y * off });
    if (plus?.id === room.id) out.push({ at: c, into: n, other: minus });
    else if (minus?.id === room.id) out.push({ at: c, into: { x: -n.x, y: -n.y }, other: plus });
  }
  return out;
}

const area = (r: Room) => `${(polygonArea(r.poly) / 1e6).toFixed(1)} m²`;

export function planTour(plan: Plan, design: Design): Tour | null {
  if (!plan.rooms.some((r) => r.type !== "ledge" && r.type !== "shelter")) return null;
  const grid = new Grid(plan, design);
  const walls = effectiveWalls(plan, design);
  const openings = effectiveOpenings(plan, design);
  const itemsIn = (r: Room, kinds?: Set<FurnitureKind>) =>
    design.items.filter((it) => pointInPolygon(it, r.poly) && (!kinds || kinds.has(getCatalog(it.catalogId)?.kind ?? "rug")));
  const kindOf = (it: Item) => getCatalog(it.catalogId)?.kind;

  type Want = { title: string; subtitle: string; focus: Pt; stand?: Pt; room?: Room; frontOf?: Item; look: "room" | "peek" | "hold" };
  const wants: Want[] = [];

  const living = plan.rooms.filter((r) => r.type === "living").sort((a, b) => polygonArea(b.poly) - polygonArea(a.poly))[0];
  const livingFocus = living ? centroid(itemsIn(living, LIVING_KINDS)) ?? labelPoint(living.poly) : null;

  // 1. In through the main door.
  const main = openings.find((o) => o.type === "main");
  const mainWall = main && walls.find((w) => w.id === main.wallId);
  let entry: Pt | null = null;
  if (main && mainWall) {
    const n = wallNormal(mainWall);
    const c = pointOnWall(mainWall, main.offset);
    const off = mainWall.thickness / 2 + 650;
    const plus = roomAt(plan.rooms, { x: c.x + n.x * off, y: c.y + n.y * off });
    const s = plus && plus.type !== "ledge" ? 1 : -1;
    entry = { x: c.x + n.x * s * off, y: c.y + n.y * s * off };
    wants.push({
      title: "Main entrance",
      subtitle: "Step in through the main door",
      focus: livingFocus ?? { x: c.x + n.x * s * 3000, y: c.y + n.y * s * 3000 },
      stand: entry,
      look: "hold",
    });
  }

  // 2. Living and dining.
  if (living && livingFocus) {
    const sofa = itemsIn(living).find((it) => kindOf(it) === "sofa" || kindOf(it) === "sofaL");
    wants.push({ title: "Living room", subtitle: `${area(living)} living and dining space`, focus: livingFocus, room: living, frontOf: sofa, look: "room" });
  }
  const table = design.items.find((it) => kindOf(it) === "diningTable");
  if (table) {
    const chairs = design.items.filter((it) => kindOf(it) === "diningChair" || kindOf(it) === "bench").length;
    const room = roomAt(plan.rooms, table);
    wants.push({ title: "Dining", subtitle: chairs ? `Seats ${chairs}, a few steps from the kitchen` : "Dining area", focus: table, room, look: "room" });
  }

  // 3. Kitchen.
  const kitchen = plan.rooms.find((r) => r.type === "kitchen");
  if (kitchen) {
    const focus = centroid(itemsIn(kitchen, KITCHEN_KINDS)) ?? labelPoint(kitchen.poly);
    wants.push({ title: "Kitchen", subtitle: `${area(kitchen)}`, focus, room: kitchen, look: "room" });
  }

  // 4. Bedrooms (master last), peeking into each bathroom from its doorway.
  const baths = plan.rooms.filter((r) => r.type === "bath");
  const bathLinks = baths.map((b) => ({ bath: b, door: doorsOf(plan, walls, openings, b)[0] }));
  const ensuiteOf = (bed: Room) => bathLinks.find((l) => l.door?.other?.id === bed.id);
  const common = bathLinks.filter((l) => l.door && !["master", "bedroom"].includes(l.door.other?.type ?? ""));
  const bedrooms = plan.rooms.filter((r) => r.type === "bedroom");
  const masters = plan.rooms.filter((r) => r.type === "master");
  let from = wants.length ? wants[wants.length - 1].focus : entry ?? labelPoint(plan.rooms[0].poly);
  const ordered: Room[] = [];
  const left = [...bedrooms];
  while (left.length) {
    left.sort((a, b) => {
      const pa = labelPoint(a.poly);
      const pb = labelPoint(b.poly);
      return Math.hypot(pa.x - from.x, pa.y - from.y) - Math.hypot(pb.x - from.x, pb.y - from.y);
    });
    const r = left.shift()!;
    ordered.push(r);
    from = labelPoint(r.poly);
  }
  const peek = (l: { bath: Room; door?: DoorLink }, title: string) => {
    if (!l.door) return;
    const out = { x: l.door.at.x - l.door.into.x * 750, y: l.door.at.y - l.door.into.y * 750 };
    wants.push({ title, subtitle: `${area(l.bath)} · seen from the doorway`, focus: labelPoint(l.bath.poly), stand: out, look: "peek" });
  };
  const bedTitle = (r: Room) => r.name || "Bedroom";
  const bedSubtitle = (r: Room) => {
    const bed = itemsIn(r).find((it) => kindOf(it) === "bed" || kindOf(it) === "platformBed");
    const name = bed ? getCatalog(bed.catalogId)?.name : undefined;
    return name ? `${area(r)} · ${name.toLowerCase()}` : area(r);
  };
  for (const r of ordered) {
    const bed = itemsIn(r).find((it) => kindOf(it) === "bed" || kindOf(it) === "platformBed");
    wants.push({ title: bedTitle(r), subtitle: bedSubtitle(r), focus: bed ?? labelPoint(r.poly), room: r, frontOf: bed, look: "room" });
    const ens = ensuiteOf(r);
    if (ens) peek(ens, "En-suite bathroom");
  }
  for (const c of common) peek(c, "Common bathroom");
  for (const r of masters) {
    const bed = itemsIn(r).find((it) => kindOf(it) === "bed" || kindOf(it) === "platformBed");
    wants.push({ title: bedTitle(r), subtitle: bedSubtitle(r), focus: bed ?? labelPoint(r.poly), room: r, frontOf: bed, look: "room" });
    const ens = ensuiteOf(r);
    if (ens) peek(ens, "En-suite bathroom");
  }
  if (!wants.length) return null;

  // Where to stand in a room: 1.6–4 m from what we're showing, in clear view, away from walls, ideally
  // in front of it (the foot of the bed, facing the sofa) and not far from where we came in.
  const pickStand = (w: Want, prev: Pt): Pt | null => {
    if (w.stand) return grid.snap(w.stand, grid.free) ?? grid.snap(w.stand, grid.open);
    let best: Pt | null = null;
    let bestScore = -Infinity;
    const front = w.frontOf ? frontDir(w.frontOf.rot) : null;
    for (let j = 0; j < grid.ny; j++) {
      for (let i = 0; i < grid.nx; i++) {
        if (!grid.ok(i, j, grid.free)) continue;
        const p = grid.center(i, j);
        if (w.room && !pointInPolygon(p, w.room.poly)) continue;
        const d = Math.hypot(p.x - w.focus.x, p.y - w.focus.y);
        if (d < 1600 || d > 4200) continue;
        if (!grid.sees(p, w.focus, grid.open) && !grid.sees(p, { x: (p.x + w.focus.x) / 2, y: (p.y + w.focus.y) / 2 }, grid.open)) continue;
        let score = -Math.abs(d - 2700) / 1000 + (Math.min(grid.clearance[j * grid.nx + i], 900) / 900) * 0.6 - Math.hypot(p.x - prev.x, p.y - prev.y) / 9000;
        if (front && ((p.x - w.focus.x) * front.x + (p.y - w.focus.y) * front.y) / d > 0.35) score += 0.8;
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }
    return best ?? grid.snap(w.room ? labelPoint(w.room.poly) : w.focus, grid.free);
  };

  const segments: Seg[] = [];
  const stops: TourStop[] = [];
  let here: Pt | null = null;
  const toV = (p: Pt) => new THREE.Vector3(p.x * M, EYE, p.y * M);
  for (const w of wants) {
    const stand = pickStand(w, here ?? w.focus);
    if (!stand) continue;
    const stop = stops.length;
    if (here) {
      const path = grid.route(here, stand, grid.free) ?? grid.route(here, stand, grid.open);
      if (!path) continue;
      if (path.length >= 2 && Math.hypot(stand.x - here.x, stand.y - here.y) > 200) {
        const curve = new THREE.CatmullRomCurve3(path.map(toV), false, "centripetal", 0.5);
        const length = curve.getLength();
        segments.push({ kind: "move", curve, length, duration: length / PACE + 0.8, stop, endYaw: yawTo(stand, w.focus) });
      }
    }
    stops.push({ title: w.title, subtitle: w.subtitle });
    const f = yawTo(stand, w.focus);
    const yaws = w.look === "room" ? [f, f + 0.55, f - 0.55, f] : w.look === "peek" ? [f, f + 0.25, f - 0.25, f] : [f, f + 0.2, f];
    segments.push({ kind: "look", pos: toV(stand), yaws, duration: w.look === "room" ? 7 : w.look === "peek" ? 3.5 : 3, stop });
    here = stand;
  }
  if (!segments.length) return null;
  return { segments, stops, duration: segments.reduce((s, x) => s + x.duration, 0) };
}

// ---------------------------------------------------------------- playback

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a: number, b: number, t: number) => a + wrap(b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

function pose(tour: Tour, t: number): { pos: THREE.Vector3; yaw: number; pitch: number; stop: number } {
  let acc = 0;
  for (const seg of tour.segments) {
    if (t <= acc + seg.duration || seg === tour.segments[tour.segments.length - 1]) {
      const u = Math.min(1, Math.max(0, (t - acc) / seg.duration));
      if (seg.kind === "look") {
        const n = seg.yaws.length - 1;
        const k = Math.min(n - 1, Math.floor(u * n));
        return { pos: seg.pos.clone(), yaw: lerpAngle(seg.yaws[k], seg.yaws[k + 1], smooth(u * n - k)), pitch: -0.1, stop: seg.stop };
      }
      // Ease in and out of each walk; look a metre ahead, then turn towards what we came to see.
      const e = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
      const d = e * seg.length;
      const p = seg.curve.getPointAt(Math.min(1, d / seg.length));
      const ahead = seg.curve.getPointAt(Math.min(1, (d + 1) / seg.length));
      const dx = ahead.x - p.x;
      const dz = ahead.z - p.z;
      const walkYaw = Math.hypot(dx, dz) > 0.05 ? Math.atan2(-dx, -dz) : seg.endYaw;
      const w = smooth(Math.min(1, Math.max(0, (d - (seg.length - 1.4)) / 1.4)));
      return { pos: p, yaw: lerpAngle(walkYaw, seg.endYaw, w), pitch: -0.05, stop: seg.stop };
    }
    acc += seg.duration;
  }
  const last = tour.segments[tour.segments.length - 1];
  return { pos: last.kind === "look" ? last.pos.clone() : last.curve.getPointAt(1), yaw: 0, pitch: 0, stop: last.stop };
}

export function TourControls({
  tour,
  playing,
  run,
  onStop,
  onProgress,
  onDone,
}: {
  tour: Tour;
  playing: boolean;
  run: number;
  onStop: (stop: number) => void;
  onProgress: (t: number) => void;
  onDone: () => void;
}) {
  const t = useRef(0);
  const view = useRef<{ yaw: number; pitch: number } | null>(null);
  const lastStop = useRef(-1);
  const lastTick = useRef(-1);
  const done = useRef(false);
  const cb = useRef({ onStop, onProgress, onDone });
  useEffect(() => {
    cb.current = { onStop, onProgress, onDone };
  }, [onStop, onProgress, onDone]);
  useEffect(() => {
    t.current = 0;
    view.current = null;
    lastStop.current = -1;
    lastTick.current = -1;
    done.current = false;
  }, [tour, run]);

  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    const step = Math.min(dt, 0.1);
    if (playing && !done.current) t.current = Math.min(tour.duration, t.current + step);
    const p = pose(tour, t.current);
    // Damped head movement: turns ease in rather than snapping at path corners.
    if (!view.current) view.current = { yaw: p.yaw, pitch: p.pitch };
    const k = 1 - Math.exp(-step * 3.2);
    view.current.yaw = lerpAngle(view.current.yaw, p.yaw, k);
    view.current.pitch += (p.pitch - view.current.pitch) * k;
    cam.position.copy(p.pos);
    cam.rotation.set(view.current.pitch, view.current.yaw, 0, "YXZ");
    if (cam.fov !== 66) {
      cam.fov = 66;
      cam.updateProjectionMatrix();
    }
    if (p.stop !== lastStop.current) {
      lastStop.current = p.stop;
      cb.current.onStop(p.stop);
    }
    const tick = Math.floor(t.current * 4); // a few progress updates a second is plenty for the UI
    if (tick !== lastTick.current) {
      lastTick.current = tick;
      cb.current.onProgress(t.current / tour.duration);
    }
    if (t.current >= tour.duration && !done.current) {
      done.current = true;
      cb.current.onDone();
    }
  });
  return null;
}
