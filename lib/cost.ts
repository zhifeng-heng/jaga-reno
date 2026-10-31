import { getCatalog } from "./catalog";
import { polygonArea, wallLength } from "./geometry";
import { counterMat, roomFloor } from "./resolve";
import type { Design, Plan } from "./types";

// Indicative ranges only (SGD, 2026). Real quotes vary by contractor, finish and scope.

export type CostGroup = "Carpentry" | "Furniture & appliances" | "Flooring" | "Countertop" | "Painting" | "Works";

export interface CostLine {
  group: CostGroup;
  label: string;
  lo: number;
  hi: number;
}

const FT = 304.8;
const PAINT_4RM: [number, number] = [1200, 2200];
const HACK_PER_WALL: [number, number] = [600, 1500];
const GLASS_PER_M: [number, number] = [900, 1400];

export function estimate(plan: Plan, design: Design) {
  const lines: CostLine[] = [];
  const add = (group: CostGroup, label: string, lo: number, hi: number) => {
    const existing = lines.find((l) => l.group === group && l.label === label);
    if (existing) {
      existing.lo += lo;
      existing.hi += hi;
    } else lines.push({ group, label, lo, hi });
  };

  let counterRunMm = 0;
  for (const it of design.items) {
    const c = getCatalog(it.catalogId);
    if (!c?.costSGD) continue;
    const mult = c.costPer === "footRun" ? it.w / FT : 1;
    add(c.carpentry ? "Carpentry" : "Furniture & appliances", c.name, c.costSGD[0] * mult, c.costSGD[1] * mult);
    if (["kitchenBase", "kitchenSink", "kitchenHob", "island"].includes(c.kind)) counterRunMm += it.w;
  }

  const counter = counterMat(design);
  if (counter?.costPerM2 && counterRunMm > 0) {
    const m2 = (counterRunMm / 1000) * 0.6;
    add("Countertop", counter.name, counter.costPerM2[0] * m2, counter.costPerM2[1] * m2);
  }

  for (const room of plan.rooms) {
    const mat = roomFloor(design, room);
    if (!mat?.costPerM2 || (mat.costPerM2[0] === 0 && mat.costPerM2[1] === 0)) continue;
    const m2 = polygonArea(room.poly) / 1e6;
    add("Flooring", `${mat.name} (${room.name})`, mat.costPerM2[0] * m2, mat.costPerM2[1] * m2);
  }

  if (plan.rooms.length) add("Painting", "Whole-flat painting", PAINT_4RM[0], PAINT_4RM[1]);

  for (const id of design.hackedWallIds) {
    if (plan.walls.some((w) => w.id === id)) add("Works", "Wall hacking + making good", HACK_PER_WALL[0], HACK_PER_WALL[1]);
  }
  for (const w of design.extraWalls) {
    const m = wallLength(w) / 1000;
    add("Works", w.kind === "glass" ? "Glass partition" : "New partition wall", GLASS_PER_M[0] * m, GLASS_PER_M[1] * m);
  }

  const round = (v: number) => Math.round(v / 50) * 50;
  for (const l of lines) {
    l.lo = round(l.lo);
    l.hi = round(l.hi);
  }
  const groups = new Map<CostGroup, { lo: number; hi: number }>();
  for (const l of lines) {
    const g = groups.get(l.group) ?? { lo: 0, hi: 0 };
    g.lo += l.lo;
    g.hi += l.hi;
    groups.set(l.group, g);
  }
  const total = lines.reduce((s, l) => ({ lo: s.lo + l.lo, hi: s.hi + l.hi }), { lo: 0, hi: 0 });
  return { lines, groups: [...groups.entries()].map(([group, v]) => ({ group, ...v })), total };
}

export const sgd = (v: number) =>
  `S$${v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "k" : Math.round(v).toLocaleString("en-SG")}`;
