"use client";

import { useFrame, useThree } from "@react-three/fiber";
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
const WALK = 0.7; // cruising speed, m/s (an unhurried indoor stroll)
const RAMP = 1.4; // seconds to speed up from standstill, and to slow down again
// Default pause at each kind of stop, before narration is taken into account.
export const DWELL = { entrance: 4, room: 7, peek: 4 } as const;

export interface TourStop {
  title: string;
  subtitle: string;
  kind: "entrance" | "room" | "peek";
  roomId?: string;
}

type Seg =
  | { kind: "move"; curve: THREE.CatmullRomCurve3; length: number; duration: number; stop: number; startYaw: number; endYaw: number }
  | { kind: "look"; pos: THREE.Vector3; fromYaw: number; toYaw: number; duration: number; stop: number };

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

const PASSABLE_KINDS = new Set<FurnitureKind>(["rug", "rugRound", "curtain", "pendant", "ceilingFan", "tv", "archFrame"]);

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

  type Want = { title: string; subtitle: string; focus: Pt; stand?: Pt; room?: Room; frontOf?: Item; look: "room" | "peek" | "entrance" };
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
      room: roomAt(plan.rooms, entry),
      look: "entrance",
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
    wants.push({ title, subtitle: `${area(l.bath)} · seen from the doorway`, focus: labelPoint(l.bath.poly), stand: out, room: l.bath, look: "peek" });
  };
  const bedTitle = (r: Room) => r.name || "Bedroom";
  const bedSubtitle = (r: Room) => {
    const bed = itemsIn(r).find((it) => kindOf(it) === "bed" || kindOf(it) === "platformBed");
    const name = bed ? getCatalog(bed.catalogId)?.name : undefined;
    return name ? `${area(r)} · ${name.toLowerCase()}` : area(r);
  };
  // A glimpse of the en-suite first, then the bedroom itself, so the tour ends on a room, not a door.
  const bedroomStop = (r: Room) => {
    const ens = ensuiteOf(r);
    if (ens) peek(ens, "En-suite bathroom");
    const bed = itemsIn(r).find((it) => kindOf(it) === "bed" || kindOf(it) === "platformBed");
    wants.push({ title: bedTitle(r), subtitle: bedSubtitle(r), focus: bed ?? labelPoint(r.poly), room: r, frontOf: bed, look: "room" });
  };
  for (const r of ordered) bedroomStop(r);
  for (const c of common) peek(c, "Common bathroom");
  for (const r of masters) bedroomStop(r);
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
        if (w.room && w.look !== "peek" && !pointInPolygon(p, w.room.poly)) continue;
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
    let arrive: number | null = null; // heading as we walk in
    if (here) {
      const path = grid.route(here, stand, grid.free) ?? grid.route(here, stand, grid.open);
      if (!path) continue;
      if (path.length >= 2 && Math.hypot(stand.x - here.x, stand.y - here.y) > 200) {
        const curve = new THREE.CatmullRomCurve3(path.map(toV), false, "centripetal", 0.5);
        const length = curve.getLength();
        segments.push({ kind: "move", curve, length, duration: walkSeconds(length), stop, startYaw: 0, endYaw: 0 });
        const tail = curve.getPointAt(Math.max(0, 1 - 1.2 / length));
        arrive = Math.atan2(-(stand.x * M - tail.x), -(stand.y * M - tail.z));
      }
    }
    stops.push({ title: w.title, subtitle: w.subtitle, kind: w.look, roomId: w.room?.id });
    // One slow pan across the room, starting on the side we walked in from (so there's no swing back).
    const f = yawTo(stand, w.focus);
    const a = w.look === "room" ? 0.42 : w.look === "peek" ? 0.2 : 0.25;
    const side = arrive === null ? 1 : Math.sign(wrap(arrive - f)) || 1;
    segments.push({ kind: "look", pos: toV(stand), fromYaw: f + side * a, toYaw: f - side * a, duration: DWELL[w.look], stop });
    here = stand;
  }
  if (!segments.length) return null;
  // Join the headings: each walk starts facing where the last pan ended and ends facing where the
  // next pan begins, so the view never jumps between segments.
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s.kind !== "move") continue;
    const prev = segments[i - 1];
    const next = segments[i + 1];
    const startDir = s.curve.getPointAt(Math.min(1, 1 / s.length)).sub(s.curve.getPointAt(0));
    s.startYaw = prev?.kind === "look" ? prev.toYaw : Math.atan2(-startDir.x, -startDir.z);
    s.endYaw = next?.kind === "look" ? next.fromYaw : s.startYaw;
  }
  return { segments, stops, duration: segments.reduce((s, x) => s + x.duration, 0) };
}

// Gives each stop its own pause length (e.g. long enough for its narration).
export function retimeTour(tour: Tour, dwell: (stop: number) => number): Tour {
  const segments = tour.segments.map((s) => (s.kind === "look" ? { ...s, duration: Math.max(1.5, dwell(s.stop)) } : s));
  return { ...tour, segments, duration: segments.reduce((a, x) => a + x.duration, 0) };
}

// Walking time for a stretch: ease in, cruise, ease out (velocity is a smooth curve, no jolts).
function walkSeconds(length: number) {
  const ramp = Math.min(RAMP, length / WALK); // short hops never reach full speed
  return length / WALK + ramp;
}

// Distance covered after t seconds of a walk of `length` metres lasting `total` seconds.
function walkDistance(t: number, length: number, total: number): number {
  const ramp = Math.min(RAMP, total / 2);
  const v = length / (total - ramp); // cruising speed that makes the numbers add up
  const rampDist = (v * ramp) / 2;
  if (t <= 0) return 0;
  if (t >= total) return length;
  if (t < ramp) return (v / 2) * (t - (ramp / Math.PI) * Math.sin((Math.PI * t) / ramp));
  if (t > total - ramp) return length - walkDistance(total - t, length, total);
  return rampDist + v * (t - ramp);
}

// ---------------------------------------------------------------- playback

function wrap(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
const lerpAngle = (a: number, b: number, t: number) => a + wrap(b - a) * t;
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10); // zero speed and acceleration at both ends
const easeSine = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface Pose {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  stop: number;
  kind: "move" | "look";
  end: number; // when this segment ends (s)
}

const PITCH_WALK = -0.03;
const PITCH_LOOK = -0.07;

function pose(tour: Tour, t: number): Pose {
  let acc = 0;
  for (const seg of tour.segments) {
    const last = seg === tour.segments[tour.segments.length - 1];
    if (t <= acc + seg.duration || last) {
      const local = Math.min(seg.duration, Math.max(0, t - acc));
      const end = acc + seg.duration;
      if (seg.kind === "look") {
        // One continuous pan, slow at both ends.
        const u = easeSine(local / seg.duration);
        return { pos: seg.pos.clone(), yaw: lerpAngle(seg.fromYaw, seg.toYaw, u), pitch: PITCH_LOOK, stop: seg.stop, kind: "look", end };
      }
      const d = walkDistance(local, seg.length, seg.duration);
      const p = seg.curve.getPointAt(Math.min(1, d / seg.length));
      // Look where we're going (1.6 m ahead), easing in from the last view and out into the next one.
      const ahead = seg.curve.getPointAt(Math.min(1, (d + 1.6) / seg.length));
      const dx = ahead.x - p.x;
      const dz = ahead.z - p.z;
      const walkYaw = Math.hypot(dx, dz) > 0.05 ? Math.atan2(-dx, -dz) : seg.endYaw;
      const inLen = Math.min(1.8, seg.length * 0.4);
      const outLen = Math.min(2.2, seg.length * 0.45);
      const wIn = smoother(clamp01(d / inLen));
      const wOut = smoother(clamp01((d - (seg.length - outLen)) / outLen));
      const yaw = lerpAngle(lerpAngle(seg.startYaw, walkYaw, wIn), seg.endYaw, wOut);
      const pitch = PITCH_LOOK + (PITCH_WALK - PITCH_LOOK) * wIn * (1 - wOut);
      return { pos: p, yaw, pitch, stop: seg.stop, kind: "move", end };
    }
    acc += seg.duration;
  }
  const lastSeg = tour.segments[tour.segments.length - 1];
  return { pos: lastSeg.kind === "look" ? lastSeg.pos.clone() : lastSeg.curve.getPointAt(1), yaw: 0, pitch: 0, stop: lastSeg.stop, kind: lastSeg.kind, end: tour.duration };
}

// Hides furniture the camera is about to pass through (a curtain across a doorway, a tall plant on the
// path), and shows it again once we're clear. Works for the tour and for Walk mode.
export function useClearView(active: boolean) {
  const boxes = useRef(new Map<string, THREE.Box3>()); // by object uuid
  const hidden = useRef(new Set<string>());
  const age = useRef(0);
  const getScene = useThree((s) => s.get);
  useEffect(() => {
    const h = hidden.current;
    const b = boxes.current;
    return () => {
      // Put back anything still hidden when the tour/walk ends.
      getScene().scene.traverse((o) => {
        if (h.has(o.uuid)) o.visible = true;
      });
      h.clear();
      b.clear();
    };
  }, [active, getScene]);
  useFrame((state) => {
    if (!active) return;
    // Furniture doesn't move during a tour; re-measure now and then in case the design changes.
    if (age.current++ > 120) {
      age.current = 0;
      boxes.current.clear();
    }
    const c = state.camera.position;
    state.scene.traverse((o) => {
      if (!o.userData?.itemId || o.userData.passThrough) return; // arches stay put as we walk through them
      let box = boxes.current.get(o.uuid);
      if (!box) {
        box = new THREE.Box3().setFromObject(o);
        boxes.current.set(o.uuid, box);
      }
      const near =
        c.y > box.min.y - 0.1 &&
        c.y < box.max.y + 0.25 &&
        c.x > box.min.x - 0.35 &&
        c.x < box.max.x + 0.35 &&
        c.z > box.min.z - 0.35 &&
        c.z < box.max.z + 0.35;
      if (near && o.visible) {
        o.visible = false;
        hidden.current.add(o.uuid);
      } else if (!near && hidden.current.has(o.uuid)) {
        o.visible = true;
        hidden.current.delete(o.uuid);
      }
    });
  });
}

export function TourControls({
  tour,
  playing,
  speed = 1,
  run,
  onStop,
  onArrive,
  hold,
  onProgress,
  onDone,
}: {
  tour: Tour;
  playing: boolean;
  speed?: number; // playback speed (1 = normal)
  run: number;
  onStop: (stop: number) => void;
  onArrive?: (stop: number) => void; // reached a stop and started looking around (narration starts here)
  hold?: (stop: number) => boolean; // keep looking at this stop a little longer (narration still talking)
  onProgress: (t: number) => void;
  onDone: () => void;
}) {
  const t = useRef(0);
  const view = useRef<{ yaw: number; pitch: number } | null>(null);
  const lastStop = useRef(-1);
  const lastArrive = useRef(-1);
  const lastTick = useRef(-1);
  const done = useRef(false);
  const cb = useRef({ onStop, onArrive, hold, onProgress, onDone });
  useEffect(() => {
    cb.current = { onStop, onArrive, hold, onProgress, onDone };
  }, [onStop, onArrive, hold, onProgress, onDone]);
  const started = useRef<{ tour: Tour; run: number } | null>(null);
  useClearView(true);

  useFrame((state, dt) => {
    // A new tour (or a restart) begins here rather than in an effect: effects can land after the
    // first frame, which made the first stop "arrive" twice and its narration start twice.
    if (started.current?.tour !== tour || started.current.run !== run) {
      started.current = { tour, run };
      t.current = 0;
      view.current = null;
      lastStop.current = -1;
      lastArrive.current = -1;
      lastTick.current = -1;
      done.current = false;
    }
    const cam = state.camera as THREE.PerspectiveCamera;
    const step = Math.min(dt, 0.1);
    if (playing && !done.current) {
      let next = Math.min(tour.duration, t.current + step * speed);
      // While the narration for this stop is still talking, linger at the end of its pan.
      const now = pose(tour, t.current);
      if (now.kind === "look" && next >= now.end - 0.02 && cb.current.hold?.(now.stop)) next = Math.max(t.current, now.end - 0.02);
      t.current = next;
    }
    const p = pose(tour, t.current);
    // The path is already smooth; this only irons out uneven frame times.
    if (!view.current) view.current = { yaw: p.yaw, pitch: p.pitch };
    const k = 1 - Math.exp(-step * 14);
    view.current.yaw = lerpAngle(view.current.yaw, p.yaw, k);
    view.current.pitch += (p.pitch - view.current.pitch) * k;
    if (p.kind === "look" && p.stop !== lastArrive.current) {
      lastArrive.current = p.stop;
      cb.current.onArrive?.(p.stop);
    }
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
