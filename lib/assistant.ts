"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import { applyEdit, askQuestion, requestConcept, requestEditRaw } from "./ai/client";
import { getCatalog } from "./catalog";
import { effectiveWalls, uid } from "./geometry";
import { roomFloor } from "./resolve";
import { activeDesign, activeProject, useStore, type AssistantMode, type Selection } from "./store";
import type { Design, Project } from "./types";

// The AI assistant conversation. It lives outside React components so a request keeps running, and
// its result still lands in the thread, if the user switches panels or design tabs while waiting.

export interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  mode: AssistantMode;
  text: string;
  at: number;
  error?: boolean;
  usd?: number;
  designId?: string; // the design this message created or changed
  designName?: string;
  changes?: number;
  undone?: boolean;
  histLen?: number; // undo-history length right after this change was applied (Undo is only offered while it still matches)
}

interface AssistantState {
  threads: Record<string, ChatMsg[]>; // by project id
  drafts: Record<AssistantMode, string>; // what's typed but not sent, kept across panel switches
  busy: { mode: AssistantMode; since: number; projectId: string } | null;
  setDraft: (mode: AssistantMode, text: string) => void;
  send: (mode: AssistantMode, text: string, opts?: { themeId?: string }) => Promise<void>;
  undo: (msgId: string) => void;
  clear: (projectId: string) => void;
}

// What the user has selected, described for the AI ("the Queen bed (1520x2030mm) at …").
export function selectionFocus(project: Project, design: Design, selection: Selection): string {
  if (selection?.kind === "item") {
    const it = design.items.find((i) => i.id === selection.id);
    if (it) return `the ${getCatalog(it.catalogId)?.name} (${it.w}x${it.d}mm) at (${it.x},${it.y})`;
  } else if (selection?.kind === "room") {
    const r = project.plan.rooms.find((x) => x.id === selection.id);
    if (r) return `the ${r.name} and its finishes (floor: ${roomFloor(design, r)?.name})`;
  } else if (selection?.kind === "wall") {
    const w = effectiveWalls(project.plan, design).find((x) => x.id === selection.id);
    if (w) return `wall ${w.id} (${w.kind}${w.wet ? ", wet area" : ""})`;
  }
  return "";
}

// Plain-language versions of errors a non-technical user may hit.
function friendly(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Can't reach the app. Is it still running in Terminal (npm run dev)?";
  if (/unexpected token|json/i.test(msg)) return "The app gave an unexpected reply. Reload the page and try again.";
  return msg;
}

export const useAssistant = create<AssistantState>()(
  persist(
    (set, get) => {
  const push = (projectId: string, msg: Omit<ChatMsg, "id" | "at">) =>
    set((s) => ({ threads: { ...s.threads, [projectId]: [...(s.threads[projectId] ?? []), { ...msg, id: uid("msg"), at: Date.now() }] } }));

  return {
    threads: {},
    drafts: { new: "", edit: "", ask: "" },
    busy: null,
    setDraft: (mode, text) => set((s) => ({ drafts: { ...s.drafts, [mode]: text } })),

    send: async (mode, text, opts = {}) => {
      const instruction = text.trim();
      const app = useStore.getState();
      const project = activeProject(app);
      const design = activeDesign(app);
      if (!instruction || !project || !design || get().busy) return;
      const pid = project.id;
      push(pid, { role: "user", mode, text: instruction });
      set({ busy: { mode, since: Date.now(), projectId: pid } });
      const stillHere = () => useStore.getState().activeProjectId === pid;
      const startPast = app.past.length;
      try {
        if (mode === "new") {
          const res = await requestConcept({ plan: project.plan, design, profile: project.profile, brief: instruction, themeId: opts.themeId });
          if (!stillHere()) throw new Error("You switched projects while I was working, so the new design wasn't added. Please try again.");
          // Don't yank the canvas away if the user has been working on something else meanwhile.
          const now = useStore.getState();
          const untouched = now.past.length === startPast && activeDesign(now)?.id === design.id;
          useStore.getState().addDesignObject(res.design, untouched);
          push(pid, {
            role: "assistant",
            mode,
            text: (res.design.summary ?? "Here's a new design based on your brief.") + (untouched ? "" : " It's ready in a new tab."),
            usd: res.usd,
            designId: res.design.id,
            designName: res.design.name,
          });
        } else if (mode === "edit") {
          const res = await requestEditRaw({ plan: project.plan, design, profile: project.profile, instruction });
          if (!stillHere()) throw new Error("You switched projects while I was working, so the change wasn't applied. Please try again.");
          // Apply to the design as it is now, so edits made while waiting are kept.
          const current = activeProject(useStore.getState())?.designs.find((d) => d.id === design.id) ?? design;
          const applied = applyEdit(current, res.edit, project.plan);
          useStore.getState().replaceDesign(applied.design);
          push(pid, {
            role: "assistant",
            mode,
            text: applied.summary,
            usd: res.usd,
            designId: design.id,
            designName: design.name,
            changes: applied.changes,
            histLen: useStore.getState().past.length,
          });
        } else {
          const history: { q: string; a: string }[] = [];
          const thread = get().threads[pid] ?? [];
          for (let i = 0; i < thread.length - 1; i++) {
            const q = thread[i];
            const a = thread[i + 1];
            if (q.role === "user" && q.mode === "ask" && a.role === "assistant" && a.mode === "ask" && !a.error) history.push({ q: q.text, a: a.text });
          }
          const focus = selectionFocus(project, design, app.selection);
          const res = await askQuestion({ plan: project.plan, design, profile: project.profile, question: instruction, focus: focus || undefined, history: history.slice(-4) });
          push(pid, { role: "assistant", mode, text: res.answer, usd: res.usd, designId: design.id, designName: design.name });
        }
      } catch (e) {
        push(pid, { role: "assistant", mode, text: friendly(e), error: true });
      } finally {
        set({ busy: null });
      }
    },

    undo: (msgId) => {
      const app = useStore.getState();
      const pid = app.activeProjectId;
      if (!pid) return;
      const msg = (get().threads[pid] ?? []).find((m) => m.id === msgId);
      if (!msg || msg.histLen !== app.past.length) return; // something else changed since; plain Undo would revert that instead
      app.undo();
      set((s) => ({ threads: { ...s.threads, [pid]: (s.threads[pid] ?? []).map((m) => (m.id === msgId ? { ...m, undone: true } : m)) } }));
    },

    clear: (projectId) => set((s) => ({ threads: { ...s.threads, [projectId]: [] } })),
  };
    },
    {
      name: "reno-assistant",
      storage: createJSONStorage(() => ({
        getItem: async (k) => (await idbGet<string>(k)) ?? null,
        setItem: async (k, v) => {
          await idbSet(k, v);
        },
        removeItem: async (k) => {
          await idbDel(k);
        },
      })),
      partialize: (s) => ({ threads: s.threads, drafts: s.drafts }),
    },
  ),
);
