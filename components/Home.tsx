"use client";

import { ArrowRight, FileUp, LayoutGrid, Loader2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { planBounds, wallPolygon } from "@/lib/geometry";
import { useStore } from "@/lib/store";
import FloorPlanTips from "./FloorPlanTips";
import type { Project } from "@/lib/types";
import { fileToUnderlay } from "@/lib/upload";
import { Logo } from "./TopBar";
import { useImage } from "@/lib/media";
import { alertDialog, confirmDialog } from "./dialog";

export default function Home() {
  const projects = useStore((s) => s.projects);
  const st = useStore.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [drag, setDrag] = useState(false);

  const onFile = async (f?: File) => {
    if (!f) return;
    setLoading(true);
    try {
      const u = await fileToUnderlay(f);
      st().createUploadProject(f.name.replace(/\.[^.]+$/, ""), u);
    } catch (e) {
      void alertDialog({ title: "Couldn't read that file", message: e instanceof Error ? e.message : undefined });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f6f3]">
      <header className="mx-auto flex max-w-6xl items-center gap-2.5 px-6 py-6">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">Reno Studio</span>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-20">
        <div className="max-w-2xl pt-6">
          <h1 className="text-4xl font-semibold tracking-tight text-stone-900">Plan your BTO renovation with confidence.</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-stone-600">
            Lay out every room in 2D, walk through it in 3D, try themes side by side — and see <em>why</em> each choice makes
            sense for cost, cleaning, our climate and HDB rules.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <button
            onClick={() => st().createSeedProject()}
            className="group flex items-center gap-4 rounded-2xl bg-white p-5 text-left ring-1 ring-stone-200 transition hover:shadow-lg hover:ring-stone-300"
          >
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-stone-900 text-white">
              <LayoutGrid size={24} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-stone-900">New from 4-Room Type 1 template</div>
              <div className="text-[13px] text-stone-500">Your HDB plan, already digitised with a furnished starter layout.</div>
            </div>
            <ArrowRight size={18} className="text-stone-300 transition group-hover:translate-x-0.5 group-hover:text-stone-700" />
          </button>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              onFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileRef.current?.click()}
            className={`group flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-5 transition ${
              drag ? "border-teal-600 bg-teal-50" : "border-stone-300 bg-white/50 hover:border-stone-400"
            }`}
          >
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-white text-stone-700 ring-1 ring-stone-200">
              {loading ? <Loader2 size={22} className="animate-spin" /> : <FileUp size={22} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-stone-900">Upload another floor plan</div>
              <div className="text-[13px] text-stone-500">Drop a PNG, JPG or PDF. Trace it, or let AI detect the walls.</div>
            </div>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          <FloorPlanTips compact className="md:col-span-2" />
        </div>

        {projects.length > 0 && (
          <>
            <h2 className="mb-4 mt-14 text-[13px] font-semibold uppercase tracking-wider text-stone-500">Your projects</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[...projects]
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map((p) => (
                  <ProjectCard key={p.id} p={p} />
                ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function ProjectCard({ p }: { p: Project }) {
  const st = useStore.getState;
  const b = planBounds(p.plan);
  const pad = 600;
  const hasPlan = p.plan.walls.length > 0;
  return (
    <div className="group relative overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200 transition hover:shadow-lg hover:ring-stone-300">
      <button onClick={() => st().openProject(p.id)} className="block w-full text-left">
        <div className="grid h-44 place-items-center bg-[#f3f2ef] p-4">
          {hasPlan ? (
            <svg viewBox={`${b.x0 - pad} ${b.y0 - pad} ${b.x1 - b.x0 + pad * 2} ${b.y1 - b.y0 + pad * 2}`} className="h-full w-full">
              {p.plan.rooms.map((r) => (
                <polygon key={r.id} points={r.poly.map((q) => `${q.x},${q.y}`).join(" ")} fill="#e7e1d6" />
              ))}
              {p.plan.walls.map((w) => (
                <polygon
                  key={w.id}
                  points={wallPolygon(w).map((q) => `${q.x},${q.y}`).join(" ")}
                  fill={w.kind === "structural" || w.kind === "shelter" ? "#23221f" : "#b9b4ab"}
                />
              ))}
            </svg>
          ) : p.underlay ? (
            <UnderlayThumb u={p.underlay} />
          ) : (
            <span className="text-xs text-stone-400">Empty plan</span>
          )}
        </div>
        <div className="px-4 py-3">
          <div className="font-semibold text-stone-900">{p.name}</div>
          <div className="text-[12px] text-stone-500">
            {p.designs.length} design{p.designs.length > 1 ? "s" : ""} · edited {new Date(p.updatedAt).toLocaleDateString("en-SG", { day: "numeric", month: "short" })}
          </div>
        </div>
      </button>
      <button
        onClick={async () => {
          const ok = await confirmDialog({
            title: `Delete “${p.name}”?`,
            message: "This removes the project and all its designs from this device. It can't be undone. Export a backup first if you might want it later.",
            confirmLabel: "Delete project",
            danger: true,
          });
          if (ok) st().deleteProject(p.id);
        }}
        aria-label="Delete project"
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg bg-white/90 text-stone-400 opacity-0 shadow-sm transition hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100"
        title="Delete project"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function UnderlayThumb({ u }: { u: NonNullable<Project["underlay"]> }) {
  const src = useImage(u.imageId, u.dataUrl);
  // A local data URL from this device's storage: next/image's optimiser has nothing to fetch.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" className="max-h-full max-w-full opacity-70" /> : null;
}
