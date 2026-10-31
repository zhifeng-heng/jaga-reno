"use client";

import { useAssistant } from "./assistant";
import { getCatalog } from "./catalog";
import { pointInPolygon } from "./geometry";
import { useUsageStore } from "./ai/client";
import type { Design, Project, TourScript } from "./types";
import type { Tour } from "@/components/view3d/Tour";

// Narration script for the guided tour: a free template version that's always available, and an
// AI-written one that relates each room back to what the owner asked for.

export function tourScriptKey(tour: Tour) {
  return tour.stops.map((s) => s.title).join("|");
}

// Internal ids ("(w-b3b)", "o_xnualg9") and symbols read badly aloud.
function speakable(text: string) {
  return text
    .replace(/\s*\((?:[a-z]{1,3}[-_][\w-]+(?:,\s*)?)+\)/gi, "")
    .replace(/\b[a-z]{1,3}[-_][a-z0-9]{3,}\b/gi, "")
    .replace(/m²/g, " square metres")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function firstSentence(text?: string) {
  if (!text) return "";
  const m = text.match(/^.*?[.!?](\s|$)/);
  return speakable((m ? m[0] : text).trim());
}

function itemsInRoom(project: Project, design: Design, roomId?: string) {
  const room = project.plan.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  return design.items.filter((it) => pointInPolygon(it, room.poly));
}

export function fallbackScript(project: Project, design: Design, tour: Tour): TourScript {
  const used = new Set<number>();
  const lines = tour.stops.map((s, i) => {
    if (s.kind === "entrance") {
      const intro = firstSentence(design.summary);
      return `Welcome to ${project.name}. ${intro || "Let's take a walk through your home, starting with the living and dining area."}`;
    }
    if (s.kind === "peek") return `Here's the ${s.title.toLowerCase()}, seen from the doorway.`;
    // Best reason: a design decision that mentions this room, else the main piece's catalogue reason.
    const name = s.title.toLowerCase().replace(/\s*\(.*\)/, "");
    // A design decision about this exact room (each one used once), else the main piece's reason.
    const di = (design.decisions ?? []).findIndex((d, k) => !used.has(k) && `${d.title} ${d.text}`.toLowerCase().includes(name));
    if (di >= 0) used.add(di);
    const decision = di >= 0 ? design.decisions![di] : undefined;
    const items = itemsInRoom(project, design, s.roomId)
      .map((it) => getCatalog(it.catalogId))
      .filter((c) => c && !["rug", "rugRound", "pendant", "ceilingFan", "curtain", "plant"].includes(c.kind));
    const main = items.sort((a, b) => (b!.w * b!.d) - (a!.w * a!.d))[0];
    const why = decision ? firstSentence(decision.text) : speakable(main?.reasons?.[0]?.text ?? "");
    return `${i === 1 ? "First, the" : "Now the"} ${name}. ${why}`.trim();
  });
  return { key: tourScriptKey(tour), lines, outro: "That's the whole flat. Ask the AI assistant if there's anything you'd like to change.", ai: false };
}

// The owner's own words behind this design: the brief that created it and the change requests since.
export function promptsForDesign(projectId: string, designId: string): string[] {
  const thread = useAssistant.getState().threads[projectId] ?? [];
  const out: string[] = [];
  for (let i = 0; i < thread.length - 1; i++) {
    const q = thread[i];
    const a = thread[i + 1];
    if (q.role === "user" && (q.mode === "new" || q.mode === "edit") && a.role === "assistant" && !a.error && a.designId === designId) out.push(q.text);
  }
  return out;
}

export async function requestTourScript(project: Project, design: Design, tour: Tour): Promise<{ script: TourScript; usd: number }> {
  const stops = tour.stops.map((s) => ({
    title: s.title,
    subtitle: s.subtitle,
    kind: s.kind,
    items: itemsInRoom(project, design, s.roomId)
      .map((it) => {
        const c = getCatalog(it.catalogId);
        return c ? `${c.name} ${it.w}×${it.d}` : "";
      })
      .filter(Boolean),
  }));
  const r = await fetch("/api/ai/tour-script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      plan: project.plan,
      design,
      profile: project.profile,
      stops,
      prompts: promptsForDesign(project.id, design.id),
      projectName: project.name,
    }),
  });
  const data = await r.json().catch(() => ({ error: `Request failed (${r.status})` }));
  if (!r.ok) throw new Error(data.error ?? `Request failed (${r.status})`);
  useUsageStore.getState().set({ spent: data.spent, cap: data.cap });
  const fallback = fallbackScript(project, design, tour);
  const lines = tour.stops.map((_, i) => (typeof data.script.lines?.[i] === "string" && data.script.lines[i].trim() ? data.script.lines[i].trim() : fallback.lines[i]));
  return { script: { key: tourScriptKey(tour), lines, outro: String(data.script.outro || fallback.outro), ai: true }, usd: data.usd };
}
