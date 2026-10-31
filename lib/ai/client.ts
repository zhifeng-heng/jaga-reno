"use client";

import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";
import { getCatalog } from "@/lib/catalog";
import { MATERIALS } from "@/lib/materials";
import { distToSegment, effectiveOpenings, effectiveWalls, fitArch, projectOnWall, settleItems, uid, wallLength } from "@/lib/geometry";
import { newDesign } from "@/lib/seed/hdb4room";
import type { Decision, Design, HouseholdProfile, Item, Opening, Plan, Room, Rot, Underlay, Wall } from "@/lib/types";
import { underlayUrl } from "../media";

const MATERIALS_BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

// Browser-side wrappers around the /api/ai routes, plus converters from model output to app data.

export interface Usage {
  spent: number;
  cap: number;
  model: string;
  keyConfigured: boolean;
}

export const useUsageStore = create<{ usage: Usage | null; set: (u: Partial<Usage>) => void }>((set) => ({
  usage: null,
  set: (u) => set((s) => ({ usage: { ...(s.usage ?? { spent: 0, cap: 20, model: "", keyConfigured: false }), ...u } })),
}));

let inflight: Promise<void> | null = null;

export function useUsage() {
  const usage = useUsageStore((s) => s.usage);
  const refresh = useCallback(() => {
    inflight ??= fetch("/api/ai/usage", { cache: "no-store" })
      .then(async (r) => {
        if (r.ok) useUsageStore.getState().set(await r.json());
      })
      .catch(() => undefined) // offline — leave as is
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }, []);
  useEffect(() => {
    if (!useUsageStore.getState().usage) refresh();
  }, [refresh]);
  return { usage, refresh };
}

async function post<T>(url: string, body: unknown): Promise<T & { usd: number; spent: number; cap: number }> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({ error: `Request failed (${r.status})` }));
  if (!r.ok) {
    // A cut-off or declined answer still cost money: refresh the spend shown in the top bar.
    fetch("/api/ai/usage", { cache: "no-store" })
      .then(async (u) => u.ok && useUsageStore.getState().set(await u.json()))
      .catch(() => undefined);
    throw new Error(data.error ?? `Request failed (${r.status})`);
  }
  useUsageStore.getState().set({ spent: data.spent, cap: data.cap });
  return data;
}

export function useAiCall<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A) => {
      setBusy(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [fn],
  );
  return { run, busy, error, setError };
}

// ---------------------------------------------------------------- concept → design

interface ConceptOut {
  name: string;
  summary: string;
  themeId: string;
  cabinetMaterial: string;
  counterMaterial: string;
  floors: { roomId: string; materialId: string }[];
  hackWallIds: string[];
  glassPartitions: { ax: number; ay: number; bx: number; by: number }[];
  items: { catalogId: string; x: number; y: number; rot: number; w: number; d: number; why: string }[];
  decisions: Decision[];
}

export async function requestConcept(args: {
  plan: Plan;
  design: Design;
  profile: HouseholdProfile;
  themeId?: string;
  brief?: string;
}) {
  const data = await post<{ concept: ConceptOut }>("/api/ai/concept", args);
  return { design: conceptToDesign(data.concept, args.plan), usd: data.usd };
}

export function conceptToDesign(c: ConceptOut, plan: Plan): Design {
  const items: Item[] = [];
  for (const it of c.items ?? []) {
    const cat = getCatalog(it.catalogId);
    if (!cat) continue;
    const rot = ([0, 90, 180, 270].includes(it.rot) ? it.rot : 0) as Rot;
    const w = cat.resizable && it.w > 150 && it.w < 8000 ? Math.round(it.w) : cat.w;
    const d = cat.resizable && it.d > 10 && it.d < 4000 ? Math.round(it.d) : cat.d;
    items.push({
      id: uid("it"),
      catalogId: cat.id,
      x: Math.round(it.x),
      y: Math.round(it.y),
      rot,
      w,
      d,
      h: cat.h,
      elevation: cat.elevation,
      why: it.why,
    });
  }
  const design = newDesign(c.name || "AI concept", c.themeId, items, "ai");
  design.summary = c.summary;
  design.decisions = c.decisions;
  design.cabinetMaterial = c.cabinetMaterial;
  design.counterMaterial = c.counterMaterial;
  for (const f of c.floors ?? []) {
    if (plan.rooms.some((r) => r.id === f.roomId)) design.finishes[f.roomId] = { floor: f.materialId };
  }
  design.hackedWallIds = (c.hackWallIds ?? []).filter((id) => {
    const w = plan.walls.find((x) => x.id === id);
    return w && w.kind === "partition" && !w.wet;
  });
  for (const g of c.glassPartitions ?? []) {
    const wall: Wall = { id: uid("w"), a: { x: g.ax, y: g.ay }, b: { x: g.bx, y: g.by }, thickness: 50, kind: "glass" };
    const L = wallLength(wall);
    if (L < 400 || L > 8000) continue;
    design.extraWalls.push(wall);
    const width = Math.min(1200, Math.round(L * 0.5));
    design.extraOpenings.push({ id: uid("o"), wallId: wall.id, type: "sliding", offset: L / 2, width, sill: 0, height: 2100, swing: 1 });
  }
  design.items = settle(design, plan);
  return design;
}

const NO_SETTLE = new Set(["rug", "rugRound", "ceilingFan", "pendant", "curtain", "archFrame"]);
function settle(d: Design, plan: Plan) {
  const walls = effectiveWalls(plan, d);
  const openings = effectiveOpenings(plan, d);
  // Arches go inside a doorway; the AI's coordinates are close but not exact.
  const items = d.items.map((it) => (getCatalog(it.catalogId)?.kind === "archFrame" ? fitArch(it, walls, openings) : it));
  return settleItems(items, walls, (it) => NO_SETTLE.has(getCatalog(it.catalogId)?.kind ?? ""));
}

// ---------------------------------------------------------------- ask

export async function askQuestion(args: {
  plan: Plan;
  design: Design;
  profile: HouseholdProfile;
  question: string;
  focus?: string;
  history?: { q: string; a: string }[];
}) {
  const data = await post<{ answer: string }>("/api/ai/ask", args);
  return { answer: data.answer, usd: data.usd };
}

// ---------------------------------------------------------------- digitise

interface DigitiseOut {
  walls: { ax: number; ay: number; bx: number; by: number; thickness: number; kind: Wall["kind"] }[];
  openings: { type: Opening["type"]; ax: number; ay: number; bx: number; by: number }[];
  rooms: { name: string; type: Room["type"]; points: { x: number; y: number }[] }[];
  notes: string;
}

export async function requestDigitise(underlay: Underlay, hint?: string) {
  const src = await underlayUrl(underlay);
  if (!src) throw new Error("The uploaded plan image is missing. Upload it again.");
  const { dataUrl, width, height } = await downscale(src, 1568);
  const data = await post<{ result: DigitiseOut }>("/api/ai/digitise", { image: dataUrl, width, height, hint });
  return { ...digitiseToPlan(data.result, underlay, width), usd: data.usd };
}

function digitiseToPlan(r: DigitiseOut, u: Underlay, sentW: number) {
  const k = (u.widthPx / sentW) * u.mmPerPx;
  const P = (x: number, y: number) => ({ x: Math.round(u.x + x * k), y: Math.round(u.y + y * k) });
  const walls: Wall[] = (r.walls ?? []).map((w) => ({
    id: uid("w"),
    a: P(w.ax, w.ay),
    b: P(w.bx, w.by),
    thickness: Math.max(80, Math.min(350, Math.round((w.thickness || 10) * k))),
    kind: w.kind,
  }));
  const openings: Opening[] = [];
  for (const o of r.openings ?? []) {
    const a = P(o.ax, o.ay);
    const b = P(o.bx, o.by);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let best: Wall | null = null;
    let bd = 600;
    for (const w of walls) {
      const d = distToSegment(mid, w.a, w.b);
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    if (!best) continue;
    const width = Math.max(500, Math.min(3000, Math.hypot(b.x - a.x, b.y - a.y)));
    const L = wallLength(best);
    const offset = Math.min(L - width / 2, Math.max(width / 2, projectOnWall(best, mid)));
    openings.push({
      id: uid("o"),
      wallId: best.id,
      type: o.type,
      offset,
      width: Math.round(width),
      sill: o.type === "window" ? 900 : 0,
      height: o.type === "window" ? 2200 : 2100,
      swing: 1,
      hinge: "a",
    });
  }
  const rooms: Room[] = (r.rooms ?? [])
    .filter((x) => x.points?.length >= 3)
    .map((x) => ({ id: uid("r"), name: x.name, type: x.type, poly: x.points.map((p) => P(p.x, p.y)) }));
  return { walls, openings, rooms, notes: r.notes };
}

export function downscale(dataUrl: string, maxEdge: number): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const width = Math.round(img.width * s);
      const height = Math.round(img.height * s);
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("Canvas unavailable"));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve({ dataUrl: c.toDataURL("image/png"), width, height });
    };
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = dataUrl;
  });
}

// ---------------------------------------------------------------- prompt edits

interface EditOut {
  summary: string;
  themeId: string;
  cabinetMaterial: string;
  counterMaterial: string;
  floors: { roomId: string; materialId: string }[];
  wallPaints: { roomId: string; paintId: string }[];
  remove: string[];
  update: { itemId: string; x: number; y: number; rot: number; w: number; d: number; why: string }[];
  add: ConceptOut["items"];
  hackWallIds: string[];
  restoreWallIds: string[];
  glassPartitions: ConceptOut["glassPartitions"];
  decisions: Decision[];
}

export async function requestEdit(args: { plan: Plan; design: Design; profile: HouseholdProfile; instruction: string }) {
  const data = await post<{ edit: EditOut }>("/api/ai/edit", args);
  const result = applyEdit(args.design, data.edit, args.plan);
  return { ...result, usd: data.usd };
}

// The edit itself, unapplied: the caller applies it to whatever the design looks like by the time
// the answer arrives (edits work on item ids, so changes made meanwhile are kept).
export async function requestEditRaw(args: { plan: Plan; design: Design; profile: HouseholdProfile; instruction: string }) {
  const data = await post<{ edit: EditOut }>("/api/ai/edit", args);
  return { edit: data.edit, usd: data.usd };
}

const ROT = (r: number) => ([0, 90, 180, 270].includes(r) ? r : 0) as Rot;

export function applyEdit(design: Design, e: EditOut, plan: Plan) {
  const d: Design = structuredClone(design);
  let changes = 0;
  if (e.themeId && e.themeId !== "keep") {
    d.themeId = e.themeId;
    changes++;
  }
  if (e.cabinetMaterial && e.cabinetMaterial !== "keep") {
    d.cabinetMaterial = e.cabinetMaterial;
    changes++;
  }
  if (e.counterMaterial && e.counterMaterial !== "keep") {
    d.counterMaterial = e.counterMaterial;
    changes++;
  }
  for (const f of e.floors ?? []) {
    if (!plan.rooms.some((r) => r.id === f.roomId)) continue;
    d.finishes[f.roomId] = { ...d.finishes[f.roomId], floor: f.materialId };
    changes++;
  }
  for (const w of e.wallPaints ?? []) {
    const paint = getMaterialSafe(w.paintId);
    if (!paint || !plan.rooms.some((r) => r.id === w.roomId)) continue;
    d.finishes[w.roomId] = { ...d.finishes[w.roomId], wallColor: paint.color };
    changes++;
  }
  const removeSet = new Set(e.remove ?? []);
  if (removeSet.size) {
    const before = d.items.length;
    d.items = d.items.filter((it) => !removeSet.has(it.id));
    changes += before - d.items.length;
  }
  for (const u of e.update ?? []) {
    const it = d.items.find((x) => x.id === u.itemId);
    if (!it) continue;
    const cat = getCatalog(it.catalogId);
    it.x = Math.round(u.x);
    it.y = Math.round(u.y);
    it.rot = ROT(u.rot);
    if (cat?.resizable || u.w !== it.w) it.w = u.w > 150 && u.w < 8000 ? Math.round(u.w) : it.w;
    if (cat?.resizable || u.d !== it.d) it.d = u.d > 10 && u.d < 4000 ? Math.round(u.d) : it.d;
    if (u.why) it.why = u.why;
    changes++;
  }
  const added = conceptToDesign(
    { name: "", summary: "", themeId: d.themeId, cabinetMaterial: "", counterMaterial: "", floors: [], hackWallIds: [], glassPartitions: e.glassPartitions ?? [], items: e.add ?? [], decisions: [] },
    plan,
  );
  d.items.push(...added.items);
  d.extraWalls.push(...added.extraWalls);
  d.extraOpenings.push(...added.extraOpenings);
  changes += added.items.length + added.extraWalls.length;
  for (const id of e.hackWallIds ?? []) {
    const w = plan.walls.find((x) => x.id === id);
    if (w && w.kind === "partition" && !w.wet && !d.hackedWallIds.includes(id)) {
      d.hackedWallIds.push(id);
      changes++;
    }
  }
  if (e.restoreWallIds?.length) {
    d.hackedWallIds = d.hackedWallIds.filter((id) => !e.restoreWallIds.includes(id));
    changes++;
  }
  if (e.decisions?.length) d.decisions = [...e.decisions, ...(d.decisions ?? [])].slice(0, 12);
  d.items = settle(d, plan);
  return { design: d, summary: e.summary, changes };
}

function getMaterialSafe(id: string) {
  return MATERIALS_BY_ID.get(id);
}
