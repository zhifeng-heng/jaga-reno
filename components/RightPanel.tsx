"use client";

import clsx from "clsx";
import {
  CircleAlert,
  CircleCheck,
  Copy,
  Hammer,
  Info,
  Lightbulb,
  Loader2,
  Lock,
  RotateCcw,
  RotateCw,
  PanelRightClose,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useUsage } from "@/lib/ai/client";
import { getCatalog } from "@/lib/catalog";
import { estimate, sgd } from "@/lib/cost";
import { bboxOf, effectiveWalls, polygonArea, wallLength } from "@/lib/geometry";
import { getTopic } from "@/lib/knowledge";
import { getMaterial, materialsFor } from "@/lib/materials";
import { defaultFloorId, roomFloor, roomWallColor, themeOf } from "@/lib/resolve";
import { runChecks, type Issue } from "@/lib/rules";
import { useAssistant } from "@/lib/assistant";
import { selectRightOpen, useDesign, useProject, useStore } from "@/lib/store";
import type { Design, Item, KnowledgeTopic, Plan, Project, Room, RoomType, Wall } from "@/lib/types";
import AssistantPanel from "./AssistantPanel";
import { materialCss } from "./LeftPanel";
import { Button, Empty, NumberField, ReasonList, Section, Segmented, Swatch, TagChip, Tier } from "./ui";

export default function RightPanel() {
  const project = useProject();
  const design = useDesign();
  const selection = useStore((s) => s.selection);
  const open = useStore(selectRightOpen);
  const mode = useStore((s) => s.panelMode);
  const tab = useStore((s) => s.rightTab);
  const busy = useAssistant((s) => s.busy);
  const { usage } = useUsage();
  const checkedDesign = useDeferredValue(design);
  const checkedProject = useDeferredValue(project);
  const issues = useMemo(
    () => (checkedProject && checkedDesign ? runChecks(checkedProject.plan, checkedDesign, checkedProject.profile) : []),
    [checkedProject, checkedDesign],
  );
  if (!project || !design || !open) return null;
  const st = useStore.getState;

  let body: React.ReactNode;
  if (selection?.kind === "item") {
    const it = design.items.find((i) => i.id === selection.id);
    if (it) body = <ItemInspector item={it} issues={issues.filter((i) => i.itemIds?.includes(it.id))} />;
  } else if (selection?.kind === "room") {
    const r = project.plan.rooms.find((x) => x.id === selection.id);
    if (r) body = <RoomInspector room={r} design={design} plan={project.plan} />;
  } else if (selection?.kind === "wall") {
    const w = effectiveWalls(project.plan, design).find((x) => x.id === selection.id) ?? project.plan.walls.find((x) => x.id === selection.id);
    if (w) body = <WallInspector wall={w} design={design} />;
  } else if (selection?.kind === "opening") {
    body = <OpeningInspector id={selection.id} project={project} design={design} />;
  }

  return (
    <>
    {mode === "sheet" && <div className="fixed inset-x-0 top-0 bottom-14 z-30 bg-stone-900/20" onClick={() => st().setRightOpen(false)} aria-hidden />}
    <aside
      aria-label={tab === "assistant" ? "AI assistant" : "Design details"}
      className={clsx(
        "flex flex-col bg-white",
        mode === "docked" && "h-full shrink-0 border-l border-stone-200/80",
        mode === "overlay" && "absolute inset-y-0 right-0 z-30 border-l border-stone-200 shadow-2xl",
        mode === "sheet" && "fixed inset-x-0 bottom-14 z-40 h-[80dvh] overflow-hidden rounded-t-2xl shadow-2xl",
        // Same width for both tabs, so switching doesn't resize the plan / 3D view.
        mode !== "sheet" && "w-[400px]",
      )}
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-stone-100 px-2">
        {(
          [
            ["design", "Design", null],
            ["assistant", "AI assistant", <Sparkles key="s" size={13} className={tab === "assistant" ? "text-amber-300" : "text-amber-500"} />],
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            onClick={() => st().setRightTab(id)}
            className={clsx(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition",
              tab === id ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100",
            )}
          >
            {icon}
            {label}
            {id === "assistant" && busy && tab !== "assistant" && <Loader2 size={12} className="animate-spin text-amber-500" />}
          </button>
        ))}
        <button onClick={() => st().setRightOpen(false)} title="Hide panel" className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700">
          <PanelRightClose size={16} />
        </button>
      </div>
      {tab === "assistant" ? (
        <AssistantPanel />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">{body ?? <Overview project={project} design={design} issues={issues} />}</div>
          {usage?.keyConfigured && (
            <div className="border-t border-stone-100 p-3">
              <button
                onClick={() => st().openAssistant(selection ? "ask" : "edit")}
                className="flex w-full items-center gap-2 rounded-xl bg-stone-50 px-3 py-2.5 text-left text-[13px] text-stone-600 ring-1 ring-stone-200 transition hover:bg-white hover:ring-stone-300"
              >
                <Sparkles size={14} className="text-amber-500" />
                {selection ? "Ask the AI about this" : "Ask the AI to change or explain this design"}
              </button>
            </div>
          )}
        </>
      )}
    </aside>
    </>
  );
}

// ---------------------------------------------------------------- overview

function Overview({ project, design, issues }: { project: Project; design: Design; issues: Issue[] }) {
  const [tab, setTab] = useState<"why" | "checks" | "budget">("why");
  const theme = themeOf(design);
  const errors = issues.filter((i) => i.level !== "tip").length;
  return (
    <>
      <div className="sticky top-0 z-10 border-b border-stone-100 bg-white px-4 pb-3 pt-4">
        <div className="mb-3 text-[15px] font-semibold tracking-tight text-stone-900">{design.name}</div>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "why", label: "Why this design" },
            { value: "checks", label: <>Checks {issues.length > 0 && <span className={clsx("rounded-full px-1.5 text-[10px]", errors ? "bg-amber-100 text-amber-800" : "bg-stone-200 text-stone-600")}>{issues.length}</span>}</> },
            { value: "budget", label: "Budget" },
          ]}
        />
      </div>
      {tab === "why" && (
        <>
          {design.summary && (
            <Section title={design.source === "ai" ? <span className="flex items-center gap-1"><Sparkles size={11} className="text-amber-500" /> AI concept</span> : "Concept"}>
              <p className="text-[13px] leading-relaxed text-stone-700">{design.summary}</p>
            </Section>
          )}
          {design.decisions && design.decisions.length > 0 && (
            <Section title="Key decisions">
              <ul className="space-y-3">
                {design.decisions.map((d, i) => (
                  <li key={i}>
                    <div className="text-[13px] font-semibold text-stone-800">{d.title}</div>
                    <p className="mt-0.5 text-[13px] leading-snug text-stone-600">{d.text}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {d.tags.map((t) => (
                        <TagChip key={t} tag={t} small />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title={`Theme · ${theme.name}`}>
            <div className="mb-3 flex gap-1">
              {theme.swatches.map((c, i) => (
                <Swatch key={i} color={c} size={22} />
              ))}
            </div>
            <p className="mb-3 text-[13px] leading-relaxed text-stone-600">{theme.description}</p>
            <ReasonList reasons={theme.reasons} />
            {theme.watchOuts.length > 0 && (
              <div className="mt-4 rounded-lg bg-amber-50/70 p-3">
                <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                  <TriangleAlert size={11} /> Watch out
                </div>
                <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-amber-900">
                  {theme.watchOuts.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="mt-3 text-[11px] text-stone-400">Lighting: {theme.lightTempK}K ({theme.lightTempK <= 3000 ? "warm" : theme.lightTempK <= 4000 ? "neutral" : "cool"} white) suits this palette.</p>
          </Section>
          <Section title="Good to know">
            <TopicList ids={["structural-walls", "hs-rules", "bathroom-floor-3yr", "carpentry-vs-loose", "reno-timeline"]} />
          </Section>
          <div className="px-4 pb-4 text-[11px] text-stone-400">Click any furniture, room or wall to see why it&apos;s designed that way.</div>
        </>
      )}
      {tab === "checks" && <ChecksList issues={issues} />}
      {tab === "budget" && <BudgetView plan={project.plan} design={design} />}
    </>
  );
}

function ChecksList({ issues }: { issues: Issue[] }) {
  const select = useStore((s) => s.select);
  if (!issues.length)
    return (
      <Empty icon={<CircleCheck size={28} />} title="No issues found">
        Clearances, door swings, HDB rules and wet-area finishes all look fine.
      </Empty>
    );
  return (
    <ul className="divide-y divide-stone-100">
      {issues.map((i) => (
        <li key={i.id}>
          <button
            onClick={() => i.itemIds?.[0] && select({ kind: "item", id: i.itemIds[0] })}
            className="flex w-full gap-3 px-4 py-3 text-left hover:bg-stone-50"
          >
            <LevelIcon level={i.level} />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-stone-800">{i.title}</span>
              <span className="mt-0.5 block text-[12px] leading-snug text-stone-500">{i.text}</span>
              <span className="mt-1.5 flex flex-wrap gap-1">
                {i.tags.map((t) => (
                  <TagChip key={t} tag={t} small />
                ))}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function LevelIcon({ level }: { level: Issue["level"] }) {
  if (level === "error") return <CircleAlert size={16} className="mt-0.5 shrink-0 text-red-600" />;
  if (level === "warn") return <TriangleAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />;
  return <Lightbulb size={16} className="mt-0.5 shrink-0 text-sky-600" />;
}

function BudgetView({ plan, design }: { plan: Plan; design: Design }) {
  const est = useMemo(() => estimate(plan, design), [plan, design]);
  const max = Math.max(1, ...est.groups.map((g) => g.hi));
  return (
    <>
      <Section>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Indicative total</div>
        <div className="mt-1 text-2xl font-semibold tracking-tight text-stone-900 tabular-nums">
          {sgd(est.total.lo)} – {sgd(est.total.hi)}
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-stone-400">
          Rough 2026 ranges for the items and finishes in this design. Excludes electrical, plumbing, aircon, lighting and
          GST. Use it to compare variants, then verify with real quotes.
        </p>
      </Section>
      <Section title="By category">
        <div className="space-y-3">
          {est.groups.map((g) => (
            <div key={g.group}>
              <div className="flex justify-between text-[12px]">
                <span className="font-medium text-stone-700">{g.group}</span>
                <span className="tabular-nums text-stone-500">
                  {sgd(g.lo)} – {sgd(g.hi)}
                </span>
              </div>
              <div className="relative mt-1 h-1.5 rounded-full bg-stone-100">
                <div className="absolute h-full rounded-full bg-teal-600/30" style={{ width: `${(g.hi / max) * 100}%` }} />
                <div className="absolute h-full rounded-full bg-teal-600" style={{ width: `${(g.lo / max) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Line items">
        <table className="w-full text-[12px]">
          <tbody>
            {est.lines.map((l) => (
              <tr key={`${l.group}-${l.label}`} className="border-b border-stone-50 last:border-0">
                <td className="py-1.5 pr-2 text-stone-700">{l.label}</td>
                <td className="py-1.5 text-right tabular-nums text-stone-500 whitespace-nowrap">
                  {sgd(l.lo)}–{sgd(l.hi)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section title="Where to save">
        <TopicList ids={["carpentry-vs-loose", "ocs"]} />
      </Section>
    </>
  );
}

function TopicList({ ids }: { ids: string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const topics = ids.map(getTopic).filter(Boolean) as KnowledgeTopic[];
  return (
    <ul className="space-y-1.5">
      {topics.map((t) => (
        <li key={t.id} className="rounded-lg ring-1 ring-stone-100">
          <button onClick={() => setOpen(open === t.id ? null : t.id)} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-stone-50">
            <Info size={14} className="mt-0.5 shrink-0 text-stone-400" />
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-stone-800">{t.title}</span>
              {open !== t.id && <span className="line-clamp-1 block text-[11px] text-stone-500">{t.summary}</span>}
            </span>
          </button>
          {open === t.id && (
            <div className="px-3 pb-3 pl-8">
              <p className="mb-2 text-[12px] leading-snug text-stone-600">{t.summary}</p>
              <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-stone-600">
                {t.points.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- item

function ItemInspector({ item, issues }: { item: Item; issues: Issue[] }) {
  const c = getCatalog(item.catalogId);
  const design = useDesign();
  const st = useStore.getState;
  if (!c || !design) return null;
  const theme = themeOf(design);
  const mult = c.costPer === "footRun" ? item.w / 304.8 : 1;
  const cost = c.costSGD ? [c.costSGD[0] * mult, c.costSGD[1] * mult] : null;
  const colorOptions = [theme.palette.fabric, theme.palette.fabric2, theme.palette.wood, theme.palette.woodDark, theme.palette.accent, "#f3f1ec", "#2f2e2c"];
  return (
    <>
      <div className="border-b border-stone-100 px-4 pb-4 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">{c.category}</div>
            <h2 className="text-[16px] font-semibold tracking-tight text-stone-900">{c.name}</h2>
          </div>
          <div className="flex gap-1">
            {c.carpentry && <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">Built-in</span>}
          </div>
        </div>
        <p className="mt-1.5 text-[13px] leading-snug text-stone-600">{c.description}</p>
        {cost && (
          <div className="mt-2 text-[12px] text-stone-500">
            Indicative: <span className="font-semibold text-stone-800">{sgd(cost[0])} – {sgd(cost[1])}</span>
            {c.costPer === "footRun" && <span className="text-stone-400"> ({(item.w / 304.8).toFixed(1)} ft run)</span>}
          </div>
        )}
      </div>

      {item.why && (
        <Section title={<span className="flex items-center gap-1"><Sparkles size={11} className="text-amber-500" /> Why here</span>}>
          <p className="text-[13px] leading-relaxed text-stone-700">{item.why}</p>
        </Section>
      )}

      {issues.length > 0 && (
        <Section title="Checks">
          <ul className="space-y-2">
            {issues.map((i) => (
              <li key={i.id} className="flex gap-2">
                <LevelIcon level={i.level} />
                <span>
                  <span className="block text-[12px] font-medium text-stone-800">{i.title}</span>
                  <span className="block text-[12px] leading-snug text-stone-500">{i.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Why this choice">
        <ReasonList reasons={c.reasons} />
        {c.tips && c.tips.length > 0 && (
          <div className="mt-4 rounded-lg bg-stone-50 p-3">
            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              <Lightbulb size={11} /> Tips
            </div>
            <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-stone-600">
              {c.tips.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {c.clearance && (c.clearance.front || c.clearance.sides) && (
          <p className="mt-3 text-[11px] text-stone-500">
            Recommended clear space: {c.clearance.front ? `${c.clearance.front}mm in front` : ""}
            {c.clearance.front && c.clearance.sides ? ", " : ""}
            {c.clearance.sides ? `${c.clearance.sides}mm at the sides` : ""}. Live distances show on the 2D plan.
          </p>
        )}
      </Section>

      <Section title="Size & position">
        <div className="grid grid-cols-3 gap-2">
          <NumberField label="Width" value={item.w} onChange={(v) => st().updateItem(item.id, { w: Math.max(50, v) })} />
          <NumberField label="Depth" value={item.d} onChange={(v) => st().updateItem(item.id, { d: Math.max(10, v) })} />
          <NumberField label="Height" value={item.h} onChange={(v) => st().updateItem(item.id, { h: Math.max(10, v) })} />
          <NumberField label="X" value={item.x} onChange={(v) => st().updateItem(item.id, { x: v })} />
          <NumberField label="Y" value={item.y} onChange={(v) => st().updateItem(item.id, { y: v })} />
          <NumberField label="Off floor" value={item.elevation ?? 0} onChange={(v) => st().updateItem(item.id, { elevation: Math.max(0, v) })} />
        </div>
        {(item.w !== c.w || item.d !== c.d || item.h !== c.h) && (
          <button className="mt-2 text-[11px] font-medium text-teal-700 hover:underline" onClick={() => st().updateItem(item.id, { w: c.w, d: c.d, h: c.h })}>
            Reset to standard size ({c.w}×{c.d}×{c.h})
          </button>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => st().rotateItem(item.id, -1)} title="Rotate anticlockwise (⇧R)">
            <RotateCcw size={13} /> Rotate
          </Button>
          <Button size="sm" onClick={() => st().rotateItem(item.id, 1)} title="Rotate clockwise (R)" aria-label="Rotate clockwise">
            <RotateCw size={13} />
          </Button>
          <Button size="sm" onClick={() => st().duplicateItem(item.id)}>
            <Copy size={13} /> Duplicate
          </Button>
          <Button size="sm" variant="danger" onClick={() => st().deleteItem(item.id)}>
            <Trash2 size={13} /> Delete
          </Button>
        </div>
      </Section>

      <Section title="Colour">
        <div className="flex flex-wrap items-center gap-2">
          {colorOptions.map((col) => (
            <button key={col} onClick={() => st().updateItem(item.id, { color: col })} className={clsx("rounded-full ring-offset-2", item.color === col && "ring-2 ring-stone-900")}>
              <Swatch color={col} size={24} />
            </button>
          ))}
          <label className="relative grid h-6 w-6 cursor-pointer place-items-center rounded-full ring-1 ring-stone-200" title="Custom colour">
            <span className="text-[13px] text-stone-500">+</span>
            <input type="color" className="absolute inset-0 opacity-0" value={item.color ?? "#cccccc"} onChange={(e) => st().updateItem(item.id, { color: e.target.value })} />
          </label>
          {item.color && (
            <button onClick={() => st().updateItem(item.id, { color: undefined })} className="text-[11px] font-medium text-stone-500 hover:text-stone-800">
              Theme default
            </button>
          )}
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- room

const ROOM_TOPICS: Partial<Record<RoomType, string[]>> = {
  bath: ["bathroom-floor-3yr", "wet-mould"],
  kitchen: ["open-kitchen", "electrical-points"],
  shelter: ["hs-rules"],
  living: ["lighting", "aircon", "clearances"],
  master: ["aircon", "lighting"],
  bedroom: ["aircon", "lighting"],
  service: ["wet-mould"],
  ledge: ["aircon"],
};

function RoomInspector({ room, design, plan }: { room: Room; design: Design; plan: Plan }) {
  const st = useStore.getState;
  const tab = useStore((s) => s.leftTab);
  const mat = roomFloor(design, room);
  const area = polygonArea(room.poly) / 1e6;
  const b = bboxOf(room.poly);
  const wet = room.type === "bath" || room.type === "service";
  const floors = materialsFor("floor").filter((m) => !wet || m.wetOk);
  const paints = materialsFor("wall").filter((m) => m.pattern === "plain");
  const wallColor = roomWallColor(design, room);
  const isDefault = !design.finishes[room.id]?.floor;
  const editable = room.type !== "ledge" && room.type !== "shelter";
  void plan;
  return (
    <>
      <div className="border-b border-stone-100 px-4 pb-4 pt-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Room</div>
        {tab === "plan" ? (
          <div className="mt-1 flex gap-2">
            <input value={room.name} onChange={(e) => st().updateRoom(room.id, { name: e.target.value })} className="min-w-0 flex-1 rounded-lg px-2 py-1 text-[14px] font-semibold ring-1 ring-stone-200 outline-none" />
            <select value={room.type} onChange={(e) => st().updateRoom(room.id, { type: e.target.value as RoomType })} className="rounded-lg px-2 py-1 text-[12px] ring-1 ring-stone-200 outline-none">
              {["living", "dining", "master", "bedroom", "study", "kitchen", "bath", "service", "shelter", "foyer", "ledge", "other"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        ) : (
          <h2 className="text-[16px] font-semibold tracking-tight text-stone-900">{room.name}</h2>
        )}
        <div className="mt-1 text-[12px] text-stone-500">
          {area.toFixed(1)} m² · approx. {((b.x1 - b.x0) / 1000).toFixed(2)} × {((b.y1 - b.y0) / 1000).toFixed(2)} m
        </div>
        {tab === "plan" && (
          <Button size="sm" variant="danger" className="mt-3" onClick={() => st().deleteRoom(room.id)}>
            <Trash2 size={13} /> Delete room
          </Button>
        )}
      </div>

      {room.type === "shelter" && (
        <Section>
          <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-[12px] leading-snug text-amber-900">
            <Lock size={14} className="mt-0.5 shrink-0" />
            Household shelter: walls, floor, ceiling and door must not be hacked, drilled or modified. Free-standing shelves only.
          </div>
        </Section>
      )}

      {mat && (
        <Section title="Floor">
          <div className="flex items-start gap-3">
            <span className="h-12 w-12 shrink-0 rounded-lg ring-1 ring-inset ring-black/10" style={{ background: materialCss(mat) }} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-stone-900">{mat.name}</span>
                <Tier tier={mat.tier} />
              </div>
              <div className="text-[11px] text-stone-500">
                {isDefault ? "Theme default" : "Your choice"}
                {mat.costPerM2 && mat.costPerM2[1] > 0 && ` · ~${sgd(mat.costPerM2[0] * area)}–${sgd(mat.costPerM2[1] * area)} for this room`}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[13px] leading-snug text-stone-600">{mat.description}</p>
          <div className="mt-3">
            <ReasonList reasons={mat.reasons} />
          </div>
          {mat.cons && mat.cons.length > 0 && (
            <div className="mt-3 rounded-lg bg-stone-50 p-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">Trade-offs</div>
              <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-stone-600">
                {mat.cons.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}
          {editable && (
            <div className="mt-4">
              <div className="mb-2 text-[11px] font-medium text-stone-500">Change floor{wet && " (wet-area rated only)"}</div>
              <div className="grid grid-cols-5 gap-1.5">
                {floors.map((m) => (
                  <button
                    key={m.id}
                    title={m.name}
                    onClick={() => st().setFinish(room.id, { floor: m.id })}
                    className={clsx("h-9 rounded-md ring-1 ring-inset", mat.id === m.id ? "ring-2 ring-stone-900" : "ring-black/10 hover:ring-black/30")}
                    style={{ background: materialCss(m) }}
                  />
                ))}
              </div>
              {!isDefault && (
                <button className="mt-2 text-[11px] font-medium text-teal-700 hover:underline" onClick={() => st().setFinish(room.id, { floor: undefined })}>
                  Use theme default ({getMaterial(defaultFloorId(themeOf(design), room))?.name})
                </button>
              )}
            </div>
          )}
        </Section>
      )}

      {editable && room.type !== "bath" && (
        <Section title="Wall paint">
          <div className="flex flex-wrap gap-2">
            {paints.map((p) => (
              <button key={p.id} title={p.name} onClick={() => st().setFinish(room.id, { wallColor: p.color })} className={clsx("rounded-full ring-offset-2", wallColor === p.color && "ring-2 ring-stone-900")}>
                <Swatch color={p.color} size={26} />
              </button>
            ))}
          </div>
          {(() => {
            const p = paints.find((x) => x.color === wallColor);
            return p ? (
              <div className="mt-3">
                <div className="mb-2 text-[13px] font-medium text-stone-800">{p.name}</div>
                <ReasonList reasons={p.reasons.slice(0, 3)} />
              </div>
            ) : null;
          })()}
        </Section>
      )}

      {ROOM_TOPICS[room.type] && (
        <Section title="Good to know">
          <TopicList ids={ROOM_TOPICS[room.type]!} />
        </Section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- wall & opening

const WALL_INFO: Record<Wall["kind"], { title: string; text: string }> = {
  structural: { title: "Structural wall", text: "Shaded black on your HDB plan. It carries the building's load and can never be hacked, removed or tampered with." },
  shelter: { title: "Household shelter wall", text: "Part of the HS. It must not be hacked, drilled or modified — nothing may be fixed onto it." },
  partition: { title: "Non-structural partition", text: "Can be removed with HDB approval (applied through your contractor). Reinforced concrete walls also need PE supervision." },
  external: { title: "External / façade wall", text: "Part of the building envelope. Windows and façade can't be altered; treat it as fixed." },
  glass: { title: "Glass partition (added)", text: "A design addition — e.g. a sliding glass panel to contain cooking smoke in an open kitchen while keeping light." },
};

function WallInspector({ wall, design }: { wall: Wall; design: Design }) {
  const st = useStore.getState;
  const tab = useStore((s) => s.leftTab);
  const info = WALL_INFO[wall.kind];
  const hacked = design.hackedWallIds.includes(wall.id);
  const isExtra = design.extraWalls.some((w) => w.id === wall.id);
  const locked = wall.kind === "structural" || wall.kind === "shelter";
  return (
    <>
      <div className="border-b border-stone-100 px-4 pb-4 pt-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Wall</div>
        <h2 className="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-stone-900">
          {locked && <Lock size={15} className="text-stone-500" />}
          {info.title}
        </h2>
        <div className="mt-1 text-[12px] text-stone-500">
          {(wallLength(wall) / 1000).toFixed(2)} m long · {wall.thickness} mm thick{wall.wet && " · bathroom wall"}
        </div>
      </div>
      <Section>
        <p className="text-[13px] leading-relaxed text-stone-700">{info.text}</p>
        {wall.wet && !locked && (
          <p className="mt-2 text-[12px] leading-snug text-amber-800">
            This wall encloses a bathroom. Hacking it disturbs waterproofing and pipes — costly, and best avoided.
          </p>
        )}
        {wall.kind === "partition" && !isExtra && (
          <Button className="mt-3 w-full" variant={hacked ? "primary" : "secondary"} onClick={() => st().toggleHack(wall.id)}>
            <Hammer size={14} /> {hacked ? "Restore this wall" : "Remove this wall (in this design)"}
          </Button>
        )}
        {hacked && (
          <p className="mt-2 text-[11px] leading-relaxed text-stone-500">
            Shown dashed on the plan. Budget roughly {sgd(600)}–{sgd(1500)} for hacking, debris removal and making good, plus HDB approval.
          </p>
        )}
        {(isExtra || tab === "plan") && (
          <div className="mt-3 space-y-2">
            {tab === "plan" && !isExtra && (
              <select value={wall.kind} onChange={(e) => st().updateWall(wall.id, { kind: e.target.value as Wall["kind"] })} className="w-full rounded-lg px-2 py-1.5 text-[13px] ring-1 ring-stone-200 outline-none">
                <option value="partition">Partition</option>
                <option value="structural">Structural</option>
                <option value="external">External</option>
                <option value="shelter">Household shelter</option>
              </select>
            )}
            <NumberField label="Thickness" value={wall.thickness} onChange={(v) => st().updateWall(wall.id, { thickness: Math.max(30, Math.min(400, v)) })} />
            <Button size="sm" variant="danger" onClick={() => st().deleteWall(wall.id)}>
              <Trash2 size={13} /> Delete wall
            </Button>
          </div>
        )}
      </Section>
      <Section title="Good to know">
        <TopicList ids={wall.kind === "shelter" ? ["hs-rules"] : ["structural-walls"]} />
      </Section>
    </>
  );
}

function OpeningInspector({ id, project, design }: { id: string; project: Project; design: Design }) {
  const st = useStore.getState;
  const o = [...project.plan.openings, ...design.extraOpenings].find((x) => x.id === id);
  if (!o) return null;
  const names: Record<string, string> = { door: "Swing door", sliding: "Sliding door", bifold: "Bi-fold door", main: "Main door", window: "Window" };
  return (
    <>
      <div className="border-b border-stone-100 px-4 pb-4 pt-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Opening</div>
        <h2 className="text-[16px] font-semibold tracking-tight text-stone-900">{names[o.type]}</h2>
      </div>
      <Section>
        <div className="space-y-3">
          <select value={o.type} onChange={(e) => st().updateOpening(o.id, { type: e.target.value as typeof o.type, sill: e.target.value === "window" ? 900 : 0 })} className="w-full rounded-lg px-2 py-1.5 text-[13px] ring-1 ring-stone-200 outline-none">
            {Object.entries(names).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="Width" value={o.width} onChange={(v) => st().updateOpening(o.id, { width: Math.max(300, v) })} />
            <NumberField label="Position" value={o.offset} onChange={(v) => st().updateOpening(o.id, { offset: v })} />
            {o.type === "window" && <NumberField label="Sill height" value={o.sill} onChange={(v) => st().updateOpening(o.id, { sill: v })} />}
            <NumberField label="Head height" value={o.height} onChange={(v) => st().updateOpening(o.id, { height: v })} />
          </div>
          {o.type !== "window" && (
            <div className="flex gap-1.5">
              <Button size="sm" onClick={() => st().updateOpening(o.id, { swing: o.swing === 1 ? -1 : 1 })}>
                Flip side
              </Button>
              <Button size="sm" onClick={() => st().updateOpening(o.id, { hinge: o.hinge === "b" ? "a" : "b" })}>
                Flip hinge
              </Button>
            </div>
          )}
          {o.type === "door" && (
            <p className="text-[12px] leading-snug text-stone-500">
              Tight spot? A sliding or bi-fold door frees about {Math.round((o.width * o.width * Math.PI) / 4 / 1e4) / 100} m² of swing space.
            </p>
          )}
          <Button size="sm" variant="danger" onClick={() => st().deleteOpening(o.id)}>
            <Trash2 size={13} /> Delete
          </Button>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- ask
