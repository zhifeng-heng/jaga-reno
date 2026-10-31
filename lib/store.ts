"use client";

import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";
import { getCatalog } from "./catalog";
import { labelPoint, nextRot, planBounds, rectCenter, uid } from "./geometry";
import { collectGarbage, deleteImages, internaliseImages } from "./media";
import { makeItem, newDesign, seedProject, starterItems } from "./seed/hdb4room";
import type {
  Design,
  HouseholdProfile,
  Item,
  Opening,
  Plan,
  Project,
  Pt,
  Room,
  RoomFinish,
  Snapshot,
  TourScript,
  Underlay,
  Wall,
  WallKind,
} from "./types";

export type Selection = { kind: "item" | "room" | "wall" | "opening"; id: string } | null;
export type View = "2d" | "3d" | "split";
export type Tool = "select" | "wall" | "room" | "door" | "window" | "calibrate";
export type LeftTab = "themes" | "furnish" | "finishes" | "plan";
export type RightTab = "design" | "assistant";
export type AssistantMode = "new" | "edit" | "ask";
// docked: wide window, panels beside the canvas · overlay: medium window, one panel floats over the
// canvas · sheet: phone, panels slide up from the bottom.
export type PanelMode = "docked" | "overlay" | "sheet";

interface State {
  hydrated: boolean;
  projects: Project[];
  activeProjectId: string | null;
  past: Project[];
  future: Project[];
  view: View;
  selection: Selection;
  tool: Tool;
  leftTab: LeftTab;
  leftOpen: boolean; // docked layout only (remembered between visits)
  rightOpen: boolean; // docked layout only (remembered between visits)
  panelMode: PanelMode;
  compactPanel: "left" | "right" | null; // overlay/sheet layouts: the one panel showing
  rightTab: RightTab;
  assistantMode: AssistantMode;
  wallKindDraft: WallKind;
  cutaway: boolean;
  saveError: string | null; // last failure writing to this device's storage
  loadError: string | null; // saved projects couldn't be read at startup

  // app / ui
  setHydrated: () => void;
  openProject: (id: string | null) => void;
  createSeedProject: () => string;
  createUploadProject: (name: string, underlay: Underlay) => string;
  deleteProject: (id: string) => void;
  renameProject: (name: string) => void;
  importProject: (p: Project) => void;
  setView: (v: View) => void;
  select: (s: Selection) => void;
  setTool: (t: Tool) => void;
  setLeftTab: (t: LeftTab) => void;
  setLeftOpen: (v: boolean) => void;
  setRightOpen: (v: boolean) => void;
  setPanelMode: (m: PanelMode) => void;
  setRightTab: (t: RightTab) => void;
  openAssistant: (mode?: AssistantMode) => void;
  setAssistantMode: (m: AssistantMode) => void;
  setWallKindDraft: (k: WallKind) => void;
  setCutaway: (v: boolean) => void;

  // history
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;

  // design
  setTheme: (themeId: string) => void;
  addItem: (catalogId: string, at?: Pt) => string | null;
  updateItem: (id: string, patch: Partial<Item>, history?: boolean) => void;
  deleteItem: (id: string) => void;
  duplicateItem: (id: string) => void;
  rotateItem: (id: string, dir?: 1 | -1) => void;
  setFinish: (roomId: string, patch: RoomFinish) => void;
  setDesignMaterial: (key: "cabinetMaterial" | "counterMaterial", id: string | undefined) => void;
  toggleHack: (wallId: string) => void;
  addDesign: (mode: "duplicate" | "blank" | "starter") => void;
  addDesignObject: (d: Design, activate?: boolean) => void;
  setActiveDesign: (id: string) => void;
  renameDesign: (id: string, name: string) => void;
  deleteDesign: (id: string) => void;
  addExtraWall: (w: Wall) => void;
  replaceDesign: (d: Design) => void;
  setTourScript: (designId: string, script: TourScript) => void;
  tourVoice: boolean;
  tourSubtitles: boolean;
  tourSpeed: number; // 0.75 | 1 | 1.25 | 1.5
  setTourNarration: (patch: { voice?: boolean; subtitles?: boolean; speed?: number }) => void;
  addSnapshot: (s: Snapshot) => void;
  removeSnapshot: (id: string) => void;

  // plan
  addWall: (w: Wall) => void;
  updateWall: (id: string, patch: Partial<Wall>) => void;
  deleteWall: (id: string) => void;
  addOpening: (o: Opening) => void;
  updateOpening: (id: string, patch: Partial<Opening>) => void;
  deleteOpening: (id: string) => void;
  addRoom: (r: Room) => void;
  updateRoom: (id: string, patch: Partial<Room>) => void;
  deleteRoom: (id: string) => void;
  replacePlan: (plan: Plan) => void;
  setUnderlay: (patch: Partial<Underlay> | null) => void; // full Underlay creates one
  setProfile: (patch: Partial<HouseholdProfile>) => void;
}

// What gets saved to this device (IndexedDB). Everything else is session-only.
const partialize = (s: State) => ({
  projects: s.projects,
  activeProjectId: s.activeProjectId,
  view: s.view,
  cutaway: s.cutaway,
  leftOpen: s.leftOpen,
  rightOpen: s.rightOpen,
  rightTab: s.rightTab,
  tourVoice: s.tourVoice,
  tourSubtitles: s.tourSubtitles,
  tourSpeed: s.tourSpeed,
});
type Persisted = ReturnType<typeof partialize>;
type Stored = { state: Persisted; version?: number };

// Writes are coalesced: a drag produces dozens of state changes a second, and each would otherwise
// serialise every project (snapshots included) and open a storage transaction. The latest value is
// written 400 ms after the last change, and immediately when the tab is hidden or closed.
let pendingWrite: { name: string; value: Stored } | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
async function flushWrite() {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  const w = pendingWrite;
  pendingWrite = null;
  if (!w) return;
  try {
    await idbSet(w.name, JSON.stringify(w.value));
    if (useStore.getState().saveError) useStore.setState({ saveError: null });
  } catch (e) {
    useStore.setState({ saveError: e instanceof Error ? e.message : String(e) });
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => void flushWrite());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushWrite();
  });
}

const idbStorage: PersistStorage<Persisted> = {
  getItem: async (name) => {
    const raw = await idbGet<string>(name);
    return raw ? (JSON.parse(raw) as Stored) : null;
  },
  setItem: async (name, value) => {
    pendingWrite = { name, value: value as Stored };
    writeTimer ??= setTimeout(() => void flushWrite(), 400);
  },
  removeItem: async (name) => {
    pendingWrite = null;
    await idbDel(name);
  },
};

export const useStore = create<State>()(
  persist(
    (set, get) => {
      // Apply an immutable change to the active project, optionally recording undo history.
      const commit = (fn: (p: Project) => Project, history = true) => {
        const { projects, activeProjectId, past } = get();
        const idx = projects.findIndex((p) => p.id === activeProjectId);
        if (idx < 0) return;
        const prev = projects[idx];
        const next = { ...fn(prev), updatedAt: Date.now() };
        const list = projects.slice();
        list[idx] = next;
        set(history ? { projects: list, past: [...past.slice(-99), prev], future: [] } : { projects: list });
      };
      const commitDesign = (fn: (d: Design, p: Project) => Design, history = true) =>
        commit(
          (p) => ({ ...p, designs: p.designs.map((d) => (d.id === p.activeDesignId ? fn(d, p) : d)) }),
          history,
        );
      const commitPlan = (fn: (pl: Plan) => Plan) => commit((p) => ({ ...p, plan: fn(p.plan) }));

      return {
        hydrated: false,
        projects: [],
        activeProjectId: null,
        past: [],
        future: [],
        view: "split",
        selection: null,
        tool: "select",
        leftTab: "themes",
        leftOpen: true,
        rightOpen: true,
        panelMode: "docked",
        compactPanel: null,
        rightTab: "design",
        assistantMode: "new",
        wallKindDraft: "partition",
        cutaway: false,
        saveError: null,
        loadError: null,

        setHydrated: () => {
          // Never seed over data that failed to load: that would overwrite it on the next save.
          if (!get().projects.length && !get().loadError) {
            const p = seedProject();
            set({ projects: [p], activeProjectId: p.id });
          }
          set({ hydrated: true });
          // Tidy image storage once, while there's no undo history that could still point at old images.
          if (!get().loadError) void collectGarbage(get().projects).catch(() => undefined);
        },
        openProject: (id) => set({ activeProjectId: id, selection: null, past: [], future: [], tool: "select" }),
        createSeedProject: () => {
          const p = seedProject();
          set({ projects: [...get().projects, p], activeProjectId: p.id, selection: null, past: [], future: [] });
          return p.id;
        },
        createUploadProject: (name, underlay) => {
          const design = newDesign("Design A", "japandi", []);
          const now = Date.now();
          const p: Project = {
            id: uid("pj"),
            name,
            createdAt: now,
            updatedAt: now,
            plan: { id: uid("pl"), name, ceiling: 2600, walls: [], openings: [], rooms: [] },
            designs: [design],
            activeDesignId: design.id,
            underlay,
            profile: seedProject().profile,
          };
          set({
            projects: [...get().projects, p],
            activeProjectId: p.id,
            selection: null,
            past: [],
            future: [],
            leftTab: "plan",
            view: "2d",
          });
          return p.id;
        },
        deleteProject: (id) => {
          const gone = get().projects.find((p) => p.id === id);
          if (gone) void deleteImages([...(gone.snapshots ?? []).flatMap((x) => (x.imageId ? [x.imageId] : [])), ...(gone.underlay?.imageId ? [gone.underlay.imageId] : [])]);
          const projects = get().projects.filter((p) => p.id !== id);
          set({ projects, activeProjectId: get().activeProjectId === id ? null : get().activeProjectId });
        },
        renameProject: (name) => commit((p) => ({ ...p, name }), false),
        importProject: (p) => {
          const copy = { ...p, id: uid("pj") };
          set({ projects: [...get().projects, copy], activeProjectId: copy.id, past: [], future: [] });
        },
        setView: (view) => set({ view }),
        select: (selection) => set({ selection }),
        setTool: (tool) => set({ tool, selection: null }),
        setLeftTab: (leftTab) => set((s) => (s.panelMode === "docked" ? { leftTab, leftOpen: true } : { leftTab, compactPanel: "left" })),
        setLeftOpen: (v) =>
          set((s) => (s.panelMode === "docked" ? { leftOpen: v } : { compactPanel: v ? "left" : s.compactPanel === "left" ? null : s.compactPanel })),
        setRightOpen: (v) =>
          set((s) => (s.panelMode === "docked" ? { rightOpen: v } : { compactPanel: v ? "right" : s.compactPanel === "right" ? null : s.compactPanel })),
        setRightTab: (rightTab) => set((s) => (s.panelMode === "docked" ? { rightTab, rightOpen: true } : { rightTab, compactPanel: "right" })),
        openAssistant: (mode) =>
          set((s) => ({
            rightTab: "assistant",
            assistantMode: mode ?? s.assistantMode,
            ...(s.panelMode === "docked" ? { rightOpen: true } : { compactPanel: "right" as const }),
          })),
        setPanelMode: (panelMode) => set((s) => (s.panelMode === panelMode ? {} : { panelMode, compactPanel: null })),
        setAssistantMode: (assistantMode) => set({ assistantMode }),
        setWallKindDraft: (wallKindDraft) => set({ wallKindDraft }),
        setCutaway: (cutaway) => set({ cutaway }),

        checkpoint: () => {
          const { projects, activeProjectId, past } = get();
          const p = projects.find((x) => x.id === activeProjectId);
          if (p) set({ past: [...past.slice(-99), p], future: [] });
        },
        undo: () => {
          const { past, future, projects, activeProjectId } = get();
          const prev = past[past.length - 1];
          const cur = projects.find((p) => p.id === activeProjectId);
          if (!prev || !cur) return;
          set({
            projects: projects.map((p) => (p.id === cur.id ? prev : p)),
            past: past.slice(0, -1),
            future: [cur, ...future].slice(0, 100),
          });
        },
        redo: () => {
          const { past, future, projects, activeProjectId } = get();
          const next = future[0];
          const cur = projects.find((p) => p.id === activeProjectId);
          if (!next || !cur) return;
          set({
            projects: projects.map((p) => (p.id === cur.id ? next : p)),
            past: [...past, cur],
            future: future.slice(1),
          });
        },

        setTheme: (themeId) => commitDesign((d) => ({ ...d, themeId })),
        addItem: (catalogId, at) => {
          const p = activeProject(get());
          const c = getCatalog(catalogId);
          if (!p || !c) return null;
          let pos = at;
          if (!pos) {
            const sel = get().selection;
            const selRoom = sel?.kind === "room" ? p.plan.rooms.find((r) => r.id === sel.id) : undefined;
            const room =
              selRoom ??
              p.plan.rooms.find((r) => c.rooms?.includes(r.type)) ??
              p.plan.rooms.find((r) => r.type === "living");
            pos = room ? labelPoint(room.poly) : rectCenter(planBounds(p.plan));
          }
          const item = makeItem(catalogId, Math.round(pos.x), Math.round(pos.y), 0);
          commitDesign((d) => ({ ...d, items: [...d.items, item] }));
          set({ selection: { kind: "item", id: item.id } });
          return item.id;
        },
        updateItem: (id, patch, history = true) =>
          commitDesign((d) => ({ ...d, items: d.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }), history),
        deleteItem: (id) => {
          commitDesign((d) => ({ ...d, items: d.items.filter((it) => it.id !== id) }));
          if (get().selection?.id === id) set({ selection: null });
        },
        duplicateItem: (id) => {
          const d = activeDesign(get());
          const src = d?.items.find((it) => it.id === id);
          if (!src) return;
          const copy = { ...src, id: uid("it"), x: src.x + 200, y: src.y + 200 };
          commitDesign((dd) => ({ ...dd, items: [...dd.items, copy] }));
          set({ selection: { kind: "item", id: copy.id } });
        },
        rotateItem: (id, dir = 1) =>
          commitDesign((d) => ({
            ...d,
            items: d.items.map((it) => (it.id === id ? { ...it, rot: nextRot(it.rot, dir) } : it)),
          })),
        setFinish: (roomId, patch) =>
          commitDesign((d) => ({ ...d, finishes: { ...d.finishes, [roomId]: { ...d.finishes[roomId], ...patch } } })),
        setDesignMaterial: (key, id) => commitDesign((d) => ({ ...d, [key]: id })),
        toggleHack: (wallId) =>
          commitDesign((d, p) => {
            const wall = p.plan.walls.find((w) => w.id === wallId);
            if (!wall || wall.kind === "structural" || wall.kind === "shelter") return d;
            const hacked = d.hackedWallIds.includes(wallId)
              ? d.hackedWallIds.filter((x) => x !== wallId)
              : [...d.hackedWallIds, wallId];
            return { ...d, hackedWallIds: hacked };
          }),
        addDesign: (mode) => {
          const p = activeProject(get());
          const cur = activeDesign(get());
          if (!p) return;
          const letter = String.fromCharCode(65 + (p.designs.length % 26));
          let d: Design;
          if (mode === "duplicate" && cur) {
            d = { ...structuredClone(cur), id: uid("ds"), name: `${cur.name} (copy)`, source: "manual", createdAt: Date.now() };
          } else if (mode === "starter") {
            d = newDesign("HDB suggested layout", cur?.themeId ?? "japandi", starterItems(), "starter");
          } else {
            d = newDesign(`Design ${letter}`, cur?.themeId ?? "japandi", []);
          }
          commit((pp) => ({ ...pp, designs: [...pp.designs, d], activeDesignId: d.id }));
          set({ selection: null });
        },
        addDesignObject: (d, activate = true) => {
          commit((pp) => ({ ...pp, designs: [...pp.designs, d], activeDesignId: activate ? d.id : pp.activeDesignId }));
          if (activate) set({ selection: null });
        },
        setActiveDesign: (id) => {
          commit((p) => ({ ...p, activeDesignId: id }), false);
          set({ selection: null });
        },
        renameDesign: (id, name) =>
          commit((p) => ({ ...p, designs: p.designs.map((d) => (d.id === id ? { ...d, name } : d)) })),
        deleteDesign: (id) =>
          commit((p) => {
            if (p.designs.length <= 1) return p;
            const designs = p.designs.filter((d) => d.id !== id);
            return { ...p, designs, activeDesignId: p.activeDesignId === id ? designs[0].id : p.activeDesignId };
          }),
        addExtraWall: (w) => commitDesign((d) => ({ ...d, extraWalls: [...d.extraWalls, w] })),
        // By id, not "the active design": AI edits take a while and the user may switch tabs meanwhile.
        replaceDesign: (next) => {
          commit((p) => ({ ...p, designs: p.designs.map((d) => (d.id === next.id ? next : d)) }));
          set({ selection: null });
        },
        setTourScript: (designId, script) =>
          commit((p) => ({ ...p, designs: p.designs.map((d) => (d.id === designId ? { ...d, tourScript: script } : d)) }), false),
        tourVoice: true,
        tourSubtitles: true,
        tourSpeed: 1,
        setTourNarration: ({ voice, subtitles, speed }) =>
          set((s) => ({ tourVoice: voice ?? s.tourVoice, tourSubtitles: subtitles ?? s.tourSubtitles, tourSpeed: speed ?? s.tourSpeed })),
        addSnapshot: (snap) => commit((p) => ({ ...p, snapshots: [...(p.snapshots ?? []), snap].slice(-24) }), false),
        removeSnapshot: (id) => {
          const snap = activeProject(get())?.snapshots?.find((x) => x.id === id);
          commit((p) => ({ ...p, snapshots: (p.snapshots ?? []).filter((x) => x.id !== id) }), false);
          if (snap?.imageId) void deleteImages([snap.imageId]);
        },

        addWall: (w) => commitPlan((pl) => ({ ...pl, walls: [...pl.walls, w] })),
        updateWall: (id, patch) => {
          const d = activeDesign(get());
          if (d?.extraWalls.some((w) => w.id === id)) {
            commitDesign((dd) => ({ ...dd, extraWalls: dd.extraWalls.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));
            return;
          }
          commitPlan((pl) => ({ ...pl, walls: pl.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));
        },
        deleteWall: (id) => {
          const d = activeDesign(get());
          if (d?.extraWalls.some((w) => w.id === id)) {
            commitDesign((dd) => ({
              ...dd,
              extraWalls: dd.extraWalls.filter((w) => w.id !== id),
              extraOpenings: dd.extraOpenings.filter((o) => o.wallId !== id),
            }));
          } else {
            commitPlan((pl) => ({
              ...pl,
              walls: pl.walls.filter((w) => w.id !== id),
              openings: pl.openings.filter((o) => o.wallId !== id),
            }));
          }
          set({ selection: null });
        },
        addOpening: (o) => {
          const d = activeDesign(get());
          if (d?.extraWalls.some((w) => w.id === o.wallId)) {
            commitDesign((dd) => ({ ...dd, extraOpenings: [...dd.extraOpenings, o] }));
          } else {
            commitPlan((pl) => ({ ...pl, openings: [...pl.openings, o] }));
          }
        },
        updateOpening: (id, patch) => {
          const d = activeDesign(get());
          if (d?.extraOpenings.some((o) => o.id === id)) {
            commitDesign((dd) => ({
              ...dd,
              extraOpenings: dd.extraOpenings.map((o) => (o.id === id ? { ...o, ...patch } : o)),
            }));
            return;
          }
          commitPlan((pl) => ({ ...pl, openings: pl.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
        },
        deleteOpening: (id) => {
          commitPlan((pl) => ({ ...pl, openings: pl.openings.filter((o) => o.id !== id) }));
          commitDesign((dd) => ({ ...dd, extraOpenings: dd.extraOpenings.filter((o) => o.id !== id) }), false);
          set({ selection: null });
        },
        addRoom: (r) => commitPlan((pl) => ({ ...pl, rooms: [...pl.rooms, r] })),
        updateRoom: (id, patch) =>
          commitPlan((pl) => ({ ...pl, rooms: pl.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
        deleteRoom: (id) => {
          commitPlan((pl) => ({ ...pl, rooms: pl.rooms.filter((r) => r.id !== id) }));
          set({ selection: null });
        },
        replacePlan: (plan) => commit((p) => ({ ...p, plan })),
        setUnderlay: (patch) =>
          commit(
            (p) => ({
              ...p,
              underlay:
                patch === null
                  ? undefined
                  : p.underlay
                    ? { ...p.underlay, ...patch }
                    : patch.imageId || patch.dataUrl
                      ? (patch as Underlay)
                      : undefined,
            }),
            false,
          ),
        setProfile: (patch) => commit((p) => ({ ...p, profile: { ...p.profile, ...patch } }), false),
      };
    },
    {
      name: "reno-studio",
      version: 3,
      // v2: "Starter layout" was renamed "HDB suggested layout" (plain-language label).
      migrate: (persisted, version) => {
        const s = persisted as { projects?: Project[] };
        if (version < 2 && s.projects) {
          s.projects = s.projects.map((p) => ({
            ...p,
            designs: p.designs.map((d) => (d.name.startsWith("Starter layout") ? { ...d, name: d.name.replace("Starter layout", "HDB suggested layout") } : d)),
          }));
        }
        if (version < 3 && s.projects) {
          // v3: images moved out of project data into their own storage (lib/media.ts).
          return Promise.all(s.projects.map((p) => internaliseImages(p))).then((projects) => ({ ...s, projects }) as never);
        }
        return s as never;
      },
      storage: idbStorage,
      skipHydration: true,
      partialize,
      onRehydrateStorage: () => (_state, error) => {
        if (error) useStore.setState({ loadError: error instanceof Error ? error.message : String(error) });
      },
    },
  ),
);

export function activeProject(s: Pick<State, "projects" | "activeProjectId">): Project | undefined {
  return s.projects.find((p) => p.id === s.activeProjectId);
}

export function activeDesign(s: Pick<State, "projects" | "activeProjectId">): Design | undefined {
  const p = activeProject(s);
  const designs = p?.designs ?? [];
  return designs.find((d) => d.id === p?.activeDesignId) ?? designs[0];
}

export const useProject = () => useStore(activeProject);
export const useDesign = () => useStore(activeDesign);

// Whether each side panel is showing, whatever the layout.
export const selectLeftOpen = (s: Pick<State, "panelMode" | "leftOpen" | "compactPanel">) => (s.panelMode === "docked" ? s.leftOpen : s.compactPanel === "left");
export const selectRightOpen = (s: Pick<State, "panelMode" | "rightOpen" | "compactPanel">) => (s.panelMode === "docked" ? s.rightOpen : s.compactPanel === "right");
