"use client";

import clsx from "clsx";
import {
  AppWindow,
  Check,
  DoorOpen,
  Eye,
  EyeOff,
  FileUp,
  Layers,
  Loader2,
  MousePointer2,
  Palette,
  PenTool,
  Ruler,
  ScanLine,
  Search,
  Sofa,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { requestDigitise, useAiCall, useUsage } from "@/lib/ai/client";
import { CATALOG } from "@/lib/catalog";
import { materialsFor } from "@/lib/materials";
import { cabinetMat, counterMat, defaultFloorId, resolveLook, themeOf } from "@/lib/resolve";
import { selectLeftOpen, useDesign, useProject, useStore, type LeftTab, type Tool } from "@/lib/store";
import { THEMES } from "@/lib/themes";
import { fileToUnderlay } from "@/lib/upload";
import type { CatalogCategory, CatalogItem, Material, WallKind } from "@/lib/types";
import FloorPlanTips from "./FloorPlanTips";
import { Symbol2D } from "./plan2d/Symbol2D";
import { Button, Section, Sheet, Swatch, Tier } from "./ui";
import { alertDialog, confirmDialog } from "./dialog";

export const LEFT_TABS: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
  { id: "themes", label: "Themes", icon: <Palette size={18} /> },
  { id: "furnish", label: "Furnish", icon: <Sofa size={18} /> },
  { id: "finishes", label: "Finishes", icon: <Layers size={18} /> },
  { id: "plan", label: "Plan", icon: <PenTool size={18} /> },
];

export default function LeftPanel() {
  const tab = useStore((s) => s.leftTab);
  const setTab = useStore((s) => s.setLeftTab);
  const open = useStore(selectLeftOpen);
  const setOpen = useStore((s) => s.setLeftOpen);
  const mode = useStore((s) => s.panelMode);
  const panels = (
    <>
      {tab === "themes" && <ThemesPanel />}
      {tab === "furnish" && <FurnishPanel />}
      {tab === "finishes" && <FinishesPanel />}
      {tab === "plan" && <PlanPanel />}
    </>
  );
  // Phone: the tab bar at the bottom picks the panel; it opens as a sheet.
  if (mode === "sheet") {
    return open ? (
      <Sheet label={LEFT_TABS.find((t) => t.id === tab)?.label ?? "Panel"} onClose={() => setOpen(false)}>
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">{panels}</div>
      </Sheet>
    ) : null;
  }
  return (
    <aside className="relative z-30 flex h-full shrink-0 border-r border-stone-200/80 bg-white">
      <div className="flex w-16 flex-col items-center gap-1 border-r border-stone-100 py-3">
        {LEFT_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              if (tab === t.id) setOpen(!open);
              else {
                setTab(t.id);
                setOpen(true);
              }
              if (t.id !== "plan") useStore.getState().setTool("select");
            }}
            className={clsx(
              "flex w-12 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium transition",
              tab === t.id && open ? "bg-stone-900 text-white" : "text-stone-500 hover:bg-stone-100 hover:text-stone-800",
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {open &&
        (mode === "docked" ? (
          <div className="flex w-[290px] flex-col overflow-y-auto">{panels}</div>
        ) : (
          // Medium windows: float over the canvas instead of squeezing it.
          <div className="absolute inset-y-0 left-full flex w-[300px] flex-col overflow-y-auto border-r border-stone-200 bg-white shadow-2xl">
            <button
              onClick={() => setOpen(false)}
              aria-label="Close panel"
              title="Close panel"
              className="absolute right-2 top-3 z-10 grid h-7 w-7 place-items-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X size={15} />
            </button>
            {panels}
          </div>
        ))}
    </aside>
  );
}

function PanelHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="px-4 pb-1 pt-4">
      <h2 className="text-[15px] font-semibold tracking-tight text-stone-900">{title}</h2>
      {sub && <p className="mt-0.5 text-xs leading-relaxed text-stone-500">{sub}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- themes

function ThemesPanel() {
  const design = useDesign();
  if (!design) return null;
  return (
    <>
      <PanelHeader title="Themes" sub="Each theme sets colours, floors, carpentry and countertop. Your own overrides are kept." />
      <div className="space-y-2 p-3">
        {THEMES.map((t) => {
          const active = t.id === design.themeId;
          return (
            <button
              key={t.id}
              onClick={() => useStore.getState().setTheme(t.id)}
              className={clsx(
                "group w-full overflow-hidden rounded-xl text-left ring-1 transition",
                active ? "ring-2 ring-stone-900" : "ring-stone-200 hover:ring-stone-300",
              )}
            >
              <div className="flex h-12">
                {t.swatches.map((c, i) => (
                  <span key={i} className="flex-1" style={{ background: c }} />
                ))}
              </div>
              <div className="flex items-start justify-between gap-2 px-3 py-2.5">
                <div>
                  <div className="text-[13px] font-semibold text-stone-900">{t.name}</div>
                  <div className="text-[11px] text-stone-500">{t.tagline}</div>
                </div>
                {active && (
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-stone-900 text-white">
                    <Check size={12} />
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
      <p className="px-4 pb-4 text-[11px] leading-relaxed text-stone-400">
        Tip: make a copy first (top bar → + New design → Duplicate current) to compare themes side by side.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- furnish

const CATS: (CatalogCategory | "All")[] = ["All", "Living", "Dining", "Bedroom", "Study", "Kitchen", "Bath", "Utility", "Decor", "Lighting", "Curves & arches"];

function FurnishPanel() {
  const design = useDesign();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<CatalogCategory | "All">("All");
  const look = useMemo(() => (design ? resolveLook(design) : null), [design]);
  const list = CATALOG.filter(
    (c) => (cat === "All" || c.category === cat) && (!q || `${c.name} ${c.category} ${c.kind}`.toLowerCase().includes(q.toLowerCase())),
  );
  if (!look) return null;
  return (
    <>
      <PanelHeader title="Furnish" sub="Drag onto the 2D plan, or click to add to the selected room." />
      <div className="sticky top-0 z-10 space-y-2 bg-white px-3 pb-2 pt-2">
        <div className="flex items-center gap-2 rounded-lg bg-stone-100 px-2.5">
          <Search size={14} className="text-stone-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search furniture" className="h-8 w-full bg-transparent text-[13px] outline-none" />
        </div>
        <div className="flex flex-wrap gap-1">
          {CATS.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={clsx(
                "rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                cat === c ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200",
              )}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3 pt-1">
        {list.map((c) => (
          <CatalogCard key={c.id} c={c} look={look} />
        ))}
      </div>
    </>
  );
}

function CatalogCard({ c, look }: { c: CatalogItem; look: ReturnType<typeof resolveLook> }) {
  const pad = Math.max(c.w, c.d) * 0.12 + 40;
  return (
    <button
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/catalog-id", c.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => useStore.getState().addItem(c.id)}
      className="group flex flex-col overflow-hidden rounded-xl text-left ring-1 ring-stone-200 transition hover:ring-stone-400"
      title={c.description}
    >
      <div className="grid h-20 place-items-center bg-stone-50">
        <svg viewBox={`${-c.w / 2 - pad} ${-c.d / 2 - pad} ${c.w + pad * 2} ${c.d + pad * 2}`} className="h-16 w-full">
          <Symbol2D item={{ id: c.id, catalogId: c.id, x: 0, y: 0, rot: 0, w: c.w, d: c.d, h: c.h, elevation: c.elevation }} kind={c.kind} look={look} />
        </svg>
      </div>
      <div className="px-2 py-1.5">
        <div className="truncate text-[12px] font-medium text-stone-800">{c.name}</div>
        <div className="flex items-center justify-between text-[10px] text-stone-400">
          <span>
            {c.w}×{c.d}
          </span>
          {c.carpentry && <span className="rounded bg-amber-50 px-1 font-medium text-amber-700">Built-in</span>}
        </div>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------- finishes

function MaterialGrid({ mats, value, onPick }: { mats: Material[]; value?: string; onPick: (id: string) => void }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {mats.map((m) => (
        <button key={m.id} onClick={() => onPick(m.id)} title={m.name} className="flex flex-col items-center gap-1">
          <span
            className={clsx(
              "h-11 w-full rounded-lg ring-1 ring-inset transition",
              value === m.id ? "ring-2 ring-stone-900 ring-offset-1" : "ring-black/10 hover:ring-black/30",
            )}
            style={{ background: materialCss(m) }}
          />
          <span className="line-clamp-1 w-full text-center text-[10px] text-stone-500">{m.name}</span>
        </button>
      ))}
    </div>
  );
}

export function materialCss(m: Material) {
  const c2 = m.color2 ?? m.color;
  switch (m.pattern) {
    case "wood":
    case "slat":
      return `repeating-linear-gradient(0deg, ${m.color} 0 9px, ${c2}55 9px 10px)`;
    case "herringbone":
      return `repeating-linear-gradient(45deg, ${m.color} 0 6px, ${c2}66 6px 7px), ${m.color}`;
    case "tile":
    case "terrazzo":
      return `linear-gradient(${c2}88 1px, transparent 1px) 0 0/50% 50%, linear-gradient(90deg, ${c2}88 1px, transparent 1px) 0 0/50% 50%, ${m.color}`;
    case "stone":
      return `linear-gradient(120deg, transparent 40%, ${c2}55 45%, transparent 50%), ${m.color}`;
    default:
      return m.color;
  }
}

function FinishesPanel() {
  const project = useProject();
  const design = useDesign();
  const [roomId, setRoomId] = useState<string | null>(null);
  if (!project || !design) return null;
  const theme = themeOf(design);
  const rooms = project.plan.rooms.filter((r) => r.type !== "ledge" && r.type !== "shelter");
  const floors = materialsFor("floor");
  const paints = materialsFor("wall").filter((m) => m.pattern === "plain");
  const st = useStore.getState;
  return (
    <>
      <PanelHeader title="Finishes" sub="Pick floors, carpentry and paint. Click a room on the plan to see why each finish suits it." />
      <Section title="Floors">
        <div className="space-y-1">
          {rooms.map((r) => {
            const id = design.finishes[r.id]?.floor ?? defaultFloorId(theme, r);
            const m = floors.find((x) => x.id === id);
            const wet = r.type === "bath" || r.type === "service";
            const open = roomId === r.id;
            return (
              <div key={r.id} className={clsx("rounded-lg", open && "bg-stone-50 ring-1 ring-stone-200")}>
                <button
                  onClick={() => {
                    setRoomId(open ? null : r.id);
                    st().select({ kind: "room", id: r.id });
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50"
                >
                  <span className="h-7 w-7 shrink-0 rounded-md ring-1 ring-inset ring-black/10" style={{ background: m ? materialCss(m) : "#ddd" }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-stone-800">{r.name}</span>
                    <span className="block truncate text-[11px] text-stone-500">{m?.name}</span>
                  </span>
                  {m && <Tier tier={m.tier} />}
                </button>
                {open && (
                  <div className="p-2">
                    <MaterialGrid
                      mats={wet ? floors.filter((f) => f.wetOk) : floors}
                      value={id}
                      onPick={(mid) => st().setFinish(r.id, { floor: mid })}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Carpentry finish">
        <MaterialGrid mats={materialsFor("cabinet")} value={cabinetMat(design)?.id} onPick={(id) => st().setDesignMaterial("cabinetMaterial", id)} />
      </Section>
      <Section title="Kitchen countertop">
        <MaterialGrid mats={materialsFor("counter")} value={counterMat(design)?.id} onPick={(id) => st().setDesignMaterial("counterMaterial", id)} />
      </Section>
      <Section title="Wall paint (all rooms)">
        <div className="flex flex-wrap gap-2">
          {paints.map((p) => (
            <button
              key={p.id}
              title={p.name}
              onClick={() => rooms.forEach((r) => r.type !== "bath" && st().setFinish(r.id, { wallColor: p.color }))}
              className="rounded-full ring-offset-2 hover:ring-2 hover:ring-stone-300"
            >
              <Swatch color={p.color} size={26} />
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-stone-400">Select a room to paint just that room.</p>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- plan tools

function PlanPanel() {
  const project = useProject();
  const tool = useStore((s) => s.tool);
  const kind = useStore((s) => s.wallKindDraft);
  const st = useStore.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const digitise = useAiCall(requestDigitise);
  const { usage } = useUsage();
  if (!project) return null;
  const u = project.underlay;

  const tools: { id: Tool; label: string; icon: React.ReactNode }[] = [
    { id: "select", label: "Select", icon: <MousePointer2 size={15} /> },
    { id: "wall", label: "Wall", icon: <Square size={15} /> },
    { id: "room", label: "Room", icon: <PenTool size={15} /> },
    { id: "door", label: "Door", icon: <DoorOpen size={15} /> },
    { id: "window", label: "Window", icon: <AppWindow size={15} /> },
  ];

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setLoading(true);
    try {
      const und = await fileToUnderlay(f);
      st().setUnderlay(und);
      st().setView("2d");
    } catch (e) {
      void alertDialog({ title: "Couldn't read that file", message: e instanceof Error ? e.message : undefined });
    } finally {
      setLoading(false);
    }
  };

  const runDigitise = async () => {
    if (!u) return;
    if (
      project.plan.walls.length &&
      !(await confirmDialog({
        title: "Replace the current plan?",
        message: "The AI-detected walls, doors and rooms will replace what's there now. You can undo afterwards.",
        confirmLabel: "Replace",
      }))
    )
      return;
    const res = await digitise.run(u);
    if (!res) return;
    st().replacePlan({ ...project.plan, walls: res.walls, openings: res.openings, rooms: res.rooms });
  };

  return (
    <>
      <PanelHeader
        title="Floor plan"
        sub={
          project.plan.source
            ? "Digitised from your HDB plan PDF. Black walls = structural (from HDB's legend). Re-measure on site after key collection."
            : "Upload your plan, set its scale, then trace or auto-detect walls and rooms."
        }
      />
      <Section title="Reference image">
        {!u ? (
          <div className="space-y-2">
            <Button className="w-full" onClick={() => fileRef.current?.click()} disabled={loading}>
              {loading ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />} Upload plan (PNG, JPG or PDF)
            </Button>
            <FloorPlanTips compact />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => st().setUnderlay({ visible: !u.visible })}>
                {u.visible ? <Eye size={13} /> : <EyeOff size={13} />} {u.visible ? "Visible" : "Hidden"}
              </Button>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={u.opacity}
                onChange={(e) => st().setUnderlay({ opacity: parseFloat(e.target.value) })}
                className="flex-1 accent-stone-900"
                title="Opacity"
              />
              <button
                onClick={async () => (await confirmDialog({ title: "Remove the reference image?", message: "Walls and rooms you've traced stay.", confirmLabel: "Remove", danger: true })) && st().setUnderlay(null)}
                className="text-stone-400 hover:text-red-600"
                title="Remove"
                aria-label="Remove the reference image"
              >
                <Trash2 size={14} />
              </button>
            </div>
            <Button size="sm" className="w-full" variant={tool === "calibrate" ? "primary" : "secondary"} onClick={() => st().setTool("calibrate")}>
              <Ruler size={13} /> Set scale from a known length
            </Button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      </Section>

      {u && (
        <Section title="Auto-detect (AI)">
          <p className="mb-2 text-xs leading-relaxed text-stone-500">
            Reads the image and drafts walls, doors, windows and rooms. Set the scale first. Expect to tidy up a few walls.
          </p>
          <Button className="w-full" variant="accent" onClick={runDigitise} disabled={digitise.busy || !usage?.keyConfigured}>
            {digitise.busy ? <Loader2 size={14} className="animate-spin" /> : <ScanLine size={14} />}
            {digitise.busy ? "Reading your plan… (~1 min)" : "Auto-detect (~$0.10–0.40)"}
          </Button>
          {!usage?.keyConfigured && <p className="mt-2 text-[11px] text-stone-400">Needs an API key — see the AI assistant panel.</p>}
          {digitise.error && <p className="mt-2 text-xs text-red-600">{digitise.error}</p>}
        </Section>
      )}

      <Section title="Draw">
        <div className="grid grid-cols-5 gap-1">
          {tools.map((t) => (
            <button
              key={t.id}
              onClick={() => st().setTool(t.id)}
              className={clsx(
                "flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium",
                tool === t.id ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100",
              )}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        {tool === "wall" && (
          <div className="mt-3">
            <div className="mb-1 text-[11px] font-medium text-stone-500">Wall type</div>
            <select
              value={kind}
              onChange={(e) => st().setWallKindDraft(e.target.value as WallKind)}
              className="w-full rounded-lg px-2 py-1.5 text-[13px] ring-1 ring-stone-200 outline-none"
            >
              <option value="partition">Partition (non-structural)</option>
              <option value="structural">Structural (black on HDB plan)</option>
              <option value="external">External / façade</option>
              <option value="shelter">Household shelter</option>
              <option value="glass">Glass partition (design only)</option>
            </select>
          </div>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-stone-400">
          Select a wall, door or room on the plan to edit or delete it. Esc finishes drawing.
        </p>
      </Section>

      <Section title="Ceiling height">
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={project.plan.ceiling}
            onChange={(e) => st().replacePlan({ ...project.plan, ceiling: Math.max(2200, Math.min(3500, parseFloat(e.target.value) || 2600)) })}
            className="w-24 rounded-lg px-2 py-1.5 text-[13px] ring-1 ring-stone-200 outline-none"
          />
          <span className="text-xs text-stone-500">mm (BTO typical ≈ 2600)</span>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- AI
