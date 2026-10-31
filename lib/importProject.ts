import { z } from "zod";
import { DEFAULT_PROFILE } from "./seed/hdb4room";
import type { Project } from "./types";

// Checks a backup file before it is loaded, and fills in anything an older backup may lack, so a bad
// or outdated file can never leave the app unable to open.

const pt = z.object({ x: z.number(), y: z.number() });
const wall = z.object({ id: z.string(), a: pt, b: pt, thickness: z.number(), kind: z.string() }).passthrough();
const opening = z.object({ id: z.string(), wallId: z.string(), type: z.string(), offset: z.number(), width: z.number(), height: z.number(), sill: z.number() }).passthrough();
const room = z.object({ id: z.string(), name: z.string(), type: z.string(), poly: z.array(pt).min(3) }).passthrough();
const item = z.object({ id: z.string(), catalogId: z.string(), x: z.number(), y: z.number(), w: z.number(), d: z.number(), h: z.number(), rot: z.number() }).passthrough();

const design = z
  .object({
    id: z.string(),
    name: z.string().default("Design"),
    themeId: z.string().default("japandi"),
    items: z.array(item).default([]),
    finishes: z.record(z.string(), z.any()).default({}),
    hackedWallIds: z.array(z.string()).default([]),
    extraWalls: z.array(wall).default([]),
    extraOpenings: z.array(opening).default([]),
    source: z.enum(["starter", "ai", "manual"]).default("manual"),
    createdAt: z.number().default(() => Date.now()),
  })
  .passthrough();

const project = z
  .object({
    id: z.string(),
    name: z.string().default("Imported project"),
    createdAt: z.number().default(() => Date.now()),
    updatedAt: z.number().default(() => Date.now()),
    plan: z.object({ walls: z.array(wall).default([]), openings: z.array(opening).default([]), rooms: z.array(room).default([]), ceiling: z.number().default(2600) }).passthrough(),
    designs: z.array(design).min(1),
    activeDesignId: z.string().optional(),
    underlay: z.any().optional(),
    profile: z.any().optional(),
    snapshots: z.array(z.any()).default([]),
  })
  .passthrough();

const chatMsg = z
  .object({ id: z.string(), role: z.enum(["user", "assistant"]), mode: z.enum(["new", "edit", "ask"]), text: z.string(), at: z.number() })
  .passthrough();

// The AI conversation saved with a backup (older backups have none).
export function parseBackupChat(text: string) {
  try {
    const raw = JSON.parse(text) as { chat?: unknown };
    const r = z.array(chatMsg).safeParse(raw.chat ?? []);
    return r.success ? (r.data as unknown as import("./assistant").ChatMsg[]) : [];
  } catch {
    return [];
  }
}

export function parseProjectFile(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Reno Studio backup. Choose a file saved with Export → Back up project.");
  }
  const r = project.safeParse(raw);
  if (!r.success) {
    console.warn("Backup check failed:", r.error.issues);
    throw new Error("That file isn't a Reno Studio backup, or it's damaged. Choose a file saved with Export → Back up project.");
  }
  const p = r.data;
  const activeDesignId = p.designs.some((d) => d.id === p.activeDesignId) ? p.activeDesignId! : p.designs[0].id;
  const { chat: _chat, ...rest } = p as typeof p & { chat?: unknown };
  void _chat; // restored separately (parseBackupChat), not part of the project data
  return { ...rest, activeDesignId, profile: { ...DEFAULT_PROFILE, ...(p.profile ?? {}) } } as unknown as Project;
}
