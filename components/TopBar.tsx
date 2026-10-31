"use client";

import {
  Box,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  FileJson,
  FileText,
  ImageDown,
  LayoutGrid,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  Redo2,
  Sheet,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUsage } from "@/lib/ai/client";
import { alertDialog, confirmDialog } from "@/components/dialog";
import { useAssistant } from "@/lib/assistant";
import { parseBackupChat, parseProjectFile } from "@/lib/importProject";
import { externaliseImages, internaliseImages } from "@/lib/media";
import { download3dPng, downloadPlanPng, downloadScheduleCsv, openReport } from "@/lib/report";
import { selectLeftOpen, selectRightOpen, useDesign, useProject, useStore } from "@/lib/store";
import type { Project } from "@/lib/types";
import { Segmented } from "./ui";

export default function TopBar() {
  const project = useProject();
  const design = useDesign();
  const view = useStore((s) => s.view);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const mode = useStore((s) => s.panelMode);
  const st = useStore.getState;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  if (!project || !design) return null;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-stone-200/80 bg-white px-2 md:gap-3 md:px-3">
      <button onClick={() => st().openProject(null)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-stone-100" title="All projects">
        <Logo />
        <span className="hidden whitespace-nowrap text-sm font-semibold tracking-tight text-stone-900 xl:inline">Reno Studio</span>
      </button>
      <span className="hidden h-5 w-px bg-stone-200 md:block" />
      <input
        aria-label="Project name"
        value={project.name}
        onChange={(e) => st().renameProject(e.target.value)}
        className="hidden w-28 truncate rounded-md px-1.5 py-1 text-sm font-medium text-stone-700 md:block lg:w-40 outline-none hover:bg-stone-50 focus:bg-stone-50 focus:ring-1 focus:ring-stone-200"
      />

      {/* Design variants. The "+ New design" menu sits outside the scrolling strip so its dropdown isn't clipped. */}
      {/* Phone: a dropdown instead of tabs. */}
      <div className="flex min-w-0 flex-1 items-center gap-0.5 md:hidden">
        <select
          aria-label="Design"
          value={design.id}
          onChange={(e) => st().setActiveDesign(e.target.value)}
          className="h-8 w-full min-w-[96px] truncate rounded-lg bg-stone-100 px-2 text-xs font-medium text-stone-800 outline-none"
        >
          {project.designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <button
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setTabMenu({ id: design.id, x: r.left - 200, y: r.bottom + 6 });
          }}
          aria-label="Design options"
          className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-stone-100"
        >
          <ChevronDown size={14} />
        </button>
      </div>
      <nav className="hidden min-w-0 items-center gap-1 overflow-x-auto pl-2 md:flex">
        {project.designs.map((d) => {
          const active = d.id === design.id;
          return renaming === d.id ? (
            <input
              key={d.id}
              autoFocus
              defaultValue={d.name}
              onBlur={(e) => {
                st().renameDesign(d.id, e.target.value || d.name);
                setRenaming(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="h-8 w-36 rounded-lg px-2.5 text-xs font-medium ring-1 ring-teal-700 outline-none"
            />
          ) : (
            <div
              key={d.id}
              onContextMenu={(e) => {
                e.preventDefault();
                setTabMenu({ id: d.id, x: e.clientX, y: e.clientY + 6 });
              }}
              className={`flex h-8 shrink-0 items-center rounded-lg text-xs font-medium transition ${active ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"}`}
            >
              <button
                onClick={() => st().setActiveDesign(d.id)}
                onDoubleClick={() => setRenaming(d.id)}
                title="Double-click to rename, right-click for options"
                className={`flex h-8 items-center gap-1.5 ${active ? "pl-3 pr-1" : "px-3"}`}
              >
                {d.source === "ai" && <Sparkles size={12} className={active ? "text-amber-300" : "text-amber-500"} />}
                {d.name}
              </button>
              {active && (
                <button
                  onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setTabMenu({ id: d.id, x: r.left, y: r.bottom + 6 });
                  }}
                  aria-label={`Options for ${d.name}`}
                  title="Rename, duplicate or delete"
                  className="mr-1 grid h-6 w-5 place-items-center rounded text-white/70 hover:bg-white/15 hover:text-white"
                >
                  <ChevronDown size={13} />
                </button>
              )}
            </div>
          );
        })}
      </nav>
      {tabMenu && <TabMenu {...tabMenu} onRename={(id) => setRenaming(id)} onClose={() => setTabMenu(null)} />}
      <NewDesignMenu />
      <div className="hidden flex-1 md:block" />

      <div className="flex items-center gap-1">
        <button disabled={!canUndo} onClick={() => st().undo()} title="Undo (⌘Z)" aria-label="Undo" className="grid h-8 w-8 place-items-center rounded-lg text-stone-600 hover:bg-stone-100 disabled:opacity-30">
          <Undo2 size={16} />
        </button>
        <button disabled={!canRedo} onClick={() => st().redo()} title="Redo (⇧⌘Z)" aria-label="Redo" className="hidden h-8 w-8 place-items-center md:grid rounded-lg text-stone-600 hover:bg-stone-100 disabled:opacity-30">
          <Redo2 size={16} />
        </button>
      </div>
      <Segmented
        value={view}
        onChange={(v) => st().setView(v)}
        options={[
          { value: "2d", label: <><Square size={13} /> 2D</>, title: "2D plan" },
          ...(mode === "sheet" ? [] : [{ value: "split" as const, label: <><Columns2 size={13} /> <span className="hidden lg:inline">Both</span></>, title: "2D plan + 3D view" }]),
          { value: "3d", label: <><Box size={13} /> 3D</>, title: "3D view" },
        ]}
      />
      <PanelToggles />
      <CreditPill />
      <ExportMenu project={project} />
    </header>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#1c1917" />
      <path d="M8 23V13.5L16 8l8 5.5V23" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 23v-5h6v5" fill="none" stroke="#5eead4" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function useClickAway<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", h);
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("mousedown", h);
      window.removeEventListener("keydown", k);
    };
  }, [open, close]);
  return ref;
}

function NewDesignMenu() {
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(open, () => setOpen(false));
  const st = useStore.getState;
  const pick = (fn: () => void) => {
    fn();
    setOpen(false);
  };
  return (
    <div ref={ref} className="relative shrink-0">
      <button onClick={() => setOpen(!open)} className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-stone-500 hover:bg-stone-100" title="Add another design for this flat, to compare ideas side by side">
        <Plus size={14} />
        <span className="hidden md:inline">New design</span>
      </button>
      {open && (
        <div className="absolute left-0 top-10 z-30 w-64 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl">
          <MenuItem icon={<Copy size={14} />} title="Duplicate current" desc="Copy this design to try changes safely" onClick={() => pick(() => st().addDesign("duplicate"))} />
          <MenuItem icon={<LayoutGrid size={14} />} title="HDB suggested layout" desc="Furnished the way HDB's brochure suggests" onClick={() => pick(() => st().addDesign("starter"))} />
          <MenuItem icon={<Square size={14} />} title="Empty plan" desc="Start furnishing from scratch" onClick={() => pick(() => st().addDesign("blank"))} />
          <MenuItem icon={<Sparkles size={14} className="text-amber-500" />} title="Design it with AI…" desc="Describe how you live; the AI designs it" onClick={() => pick(() => st().openAssistant("new"))} />
        </div>
      )}
    </div>
  );
}

// Options for one design tab. Fixed-positioned so the scrolling tab strip can't clip it.
function TabMenu({ id, x, y, onRename, onClose }: { id: string; x: number; y: number; onRename: (id: string) => void; onClose: () => void }) {
  const project = useProject();
  const ref = useClickAway<HTMLDivElement>(true, onClose);
  const st = useStore.getState;
  const d = project?.designs.find((k) => k.id === id);
  if (!project || !d) return null;
  const pick = (fn: () => void) => {
    onClose();
    fn();
  };
  return (
    <div ref={ref} role="menu" style={{ left: Math.min(x, window.innerWidth - 272), top: y }} className="fixed z-50 w-64 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl">
      <MenuItem icon={<Pencil size={14} />} title="Rename" onClick={() => pick(() => onRename(id))} />
      <MenuItem
        icon={<Copy size={14} />}
        title="Duplicate"
        desc="A copy to try changes safely"
        onClick={() =>
          pick(() => {
            st().setActiveDesign(id);
            st().addDesign("duplicate");
          })
        }
      />
      {project.designs.length > 1 && (
        <>
          <div className="my-1 h-px bg-stone-100" />
          <MenuItem
            icon={<Trash2 size={14} className="text-red-600" />}
            title="Delete"
            desc="Removes this design; the others stay"
            onClick={() =>
              pick(async () => {
                const ok = await confirmDialog({ title: `Delete “${d.name}”?`, message: "This design will be removed. You can undo straight after with ⌘Z.", confirmLabel: "Delete", danger: true });
                if (ok) st().deleteDesign(id);
              })
            }
          />
        </>
      )}
    </div>
  );
}

function MenuItem({ icon, title, desc, onClick }: { icon: React.ReactNode; title: string; desc?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-stone-50">
      <span className="mt-0.5 text-stone-500">{icon}</span>
      <span>
        <span className="block text-[13px] font-medium text-stone-800">{title}</span>
        {desc && <span className="block text-[11px] text-stone-500">{desc}</span>}
      </span>
    </button>
  );
}

// Show or hide the side panels to give the plan / 3D view more room.
function PanelToggles() {
  const left = useStore(selectLeftOpen);
  const right = useStore(selectRightOpen);
  const mode = useStore((s) => s.panelMode);
  if (mode === "sheet") return null; // phone: the bottom tab bar does this
  const st = useStore.getState;
  const cls = (on: boolean) => `grid h-8 w-8 place-items-center rounded-lg transition ${on ? "text-stone-700 hover:bg-stone-100" : "bg-stone-100 text-stone-400 hover:text-stone-700"}`;
  return (
    <div className="flex items-center">
      <button onClick={() => st().setLeftOpen(!left)} title={left ? "Hide left panel" : "Show left panel"} className={cls(left)}>
        <PanelLeft size={16} />
      </button>
      <button onClick={() => st().setRightOpen(!right)} title={right ? "Hide right panel" : "Show right panel"} className={cls(right)}>
        <PanelRight size={16} />
      </button>
    </div>
  );
}

function CreditPill() {
  const { usage } = useUsage();
  const active = useStore((s) => selectRightOpen(s) && s.rightTab === "assistant");
  const mode = useStore((s) => s.panelMode);
  if (!usage || mode === "sheet") return null;
  const nearCap = usage.spent / usage.cap > 0.85;
  return (
    <button
      onClick={() => (active ? useStore.getState().setRightTab("design") : useStore.getState().openAssistant())}
      title={usage.keyConfigured ? `Open the AI assistant · spend so far $${usage.spent.toFixed(2)} (hard cap $${usage.cap})` : "AI is off — add an API key to enable"}
      className={`flex items-center gap-2 rounded-lg px-2.5 py-1 transition ${active ? "bg-amber-50 ring-1 ring-amber-200" : "hover:bg-stone-100"}`}
    >
      <Sparkles size={15} className={usage.keyConfigured ? "text-amber-500" : "text-stone-300"} />
      <div className="flex flex-col items-start">
        <span className="text-[12px] font-semibold text-stone-800">
          <span className="xl:hidden">AI</span>
          <span className="hidden whitespace-nowrap xl:inline">AI assistant</span>
        </span>
        <span className={`hidden whitespace-nowrap text-[10px] tabular-nums xl:inline ${nearCap ? "text-red-600" : "text-stone-500"}`}>
          {usage.keyConfigured ? `$${usage.spent.toFixed(2)} of $${usage.cap} used` : "off"}
        </span>
      </div>
    </button>
  );
}

function ExportMenu({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const ref = useClickAway<HTMLDivElement>(open, () => setOpen(false));
  const fileRef = useRef<HTMLInputElement>(null);
  const design = useDesign();
  const run = (fn: () => void | Promise<void>) => async () => {
    setOpen(false);
    try {
      await fn();
    } catch (e) {
      void alertDialog({ title: "Export failed", message: e instanceof Error ? e.message : undefined });
    }
  };
  const exportJson = async () => {
    // Everything for this project, including its images and the AI conversation.
    const backup = { ...(await externaliseImages(project)), chat: useAssistant.getState().threads[project.id] ?? [] };
    const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name}.reno.json`;
    a.click();
  };
  if (!design) return null;
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(!open)} className="flex h-8 items-center gap-1 rounded-lg bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-800">
        <Download size={14} />
          <span className="hidden md:inline">Export</span> <ChevronDown size={12} />
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl">
          <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400">“{design.name}”</div>
          <MenuItem icon={<FileText size={14} />} title="Design report (PDF)" desc="Plan, 3D views, finishes, furniture list, budget & reasons — print or save as PDF" onClick={run(() => openReport(project, design))} />
          <MenuItem icon={<ImageDown size={14} />} title="2D floor plan (PNG)" desc="High-resolution, for IDs and contractors" onClick={run(() => downloadPlanPng(project, design))} />
          <MenuItem
            icon={<Box size={14} />}
            title="Current 3D view (PNG)"
            desc="Tip: use “Add to report” in 3D to collect views"
            onClick={run(() => {
              if (!download3dPng(project, design)) void alertDialog({ title: "No 3D view on screen", message: "Switch to the 3D or Both view first, then try again." });
            })}
          />
          <MenuItem icon={<Sheet size={14} />} title="Furniture & finishes list (CSV)" desc="Opens in Excel / Google Sheets — handy for quotes" onClick={run(() => downloadScheduleCsv(project, design))} />
          <div className="my-1 h-px bg-stone-100" />
          <div className="px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">Whole project</div>
          <MenuItem icon={<FileJson size={14} />} title="Back up project (.json)" desc="All designs, images and AI chats — restore or move to another computer" onClick={run(exportJson)} />
          <MenuItem
            icon={<Upload size={14} />}
            title="Import project file"
            onClick={() => {
              setOpen(false);
              fileRef.current?.click();
            }}
          />
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const text = await f.text();
            const id = useStore.getState().importProject(await internaliseImages(parseProjectFile(text)));
            const chat = parseBackupChat(text);
            if (chat.length) useAssistant.getState().setThread(id, chat);
          } catch (err) {
            void alertDialog({ title: "Couldn't import that file", message: err instanceof Error ? err.message : "That file isn't a Reno Studio backup." });
          }
          e.target.value = "";
        }}
      />
    </div>
  );
}
