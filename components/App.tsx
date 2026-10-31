"use client";

import dynamic from "next/dynamic";
import clsx from "clsx";
import { Info, Sparkles, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useAssistant } from "@/lib/assistant";
import { getCatalog } from "@/lib/catalog";
import { activeDesign, activeProject, selectRightOpen, useStore, type PanelMode } from "@/lib/store";
import { DialogHost } from "./dialog";
import { LEFT_TABS } from "./LeftPanel";
import Home from "./Home";
import LeftPanel from "./LeftPanel";
import Plan2D from "./plan2d/Plan2D";
import RightPanel from "./RightPanel";
import TopBar, { Logo } from "./TopBar";

const Scene3D = dynamic(() => import("./view3d/Scene3D"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-xs text-stone-400">Loading 3D…</div>,
});

export default function App() {
  const hydrated = useStore((s) => s.hydrated);
  const activeId = useStore((s) => s.activeProjectId);
  const loadError = useStore((s) => s.loadError);

  useEffect(() => {
    Promise.resolve(useStore.persist.rehydrate()).then(() => useStore.getState().setHydrated());
  }, []);

  if (!hydrated) {
    return (
      <div className="grid h-screen place-items-center bg-[#f7f6f3]">
        <div className="flex animate-pulse items-center gap-2 text-sm text-stone-400">
          <Logo size={22} /> Loading your projects…
        </div>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="grid h-screen place-items-center bg-[#f7f6f3] p-6 text-stone-800">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
          <h1 className="text-lg font-semibold">Couldn&apos;t load your saved projects</h1>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            The browser&apos;s storage didn&apos;t respond. Nothing has been changed or deleted. Reloading usually fixes it; if it keeps happening, try another browser or restore a backup.
          </p>
          <pre className="mt-3 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 text-xs text-stone-500">{loadError}</pre>
          <div className="mt-4 flex gap-2">
            <button onClick={() => location.reload()} className="rounded-lg bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700">
              Reload
            </button>
            <button
              onClick={() => useStore.setState({ loadError: null, hydrated: true })}
              className="rounded-lg px-3 py-2 text-sm font-medium text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50"
              title="Continue without the saved projects for this session. They are not deleted."
            >
              Continue anyway
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <>
      {activeId ? <Editor /> : <Home />}
      <DialogHost />
    </>
  );
}

function SaveBanner() {
  const err = useStore((s) => s.saveError);
  if (!err) return null;
  return (
    <div className="flex shrink-0 items-center gap-3 bg-red-600 px-4 py-1.5 text-xs text-white">
      <span className="font-medium">Changes aren&apos;t being saved.</span>
      <span className="truncate opacity-80">{err}</span>
      <span className="ml-auto shrink-0">Export a backup (Export → Back up project), then free up disk space or try another browser.</span>
    </div>
  );
}

// Layout by window width: docked side panels on wide screens, floating panels on medium ones, and a
// bottom tab bar with slide-up sheets on phones.
const PHONE = "(max-width: 767px)";
const MEDIUM = "(max-width: 1279px)";
function subscribeLayout(cb: () => void) {
  const a = window.matchMedia(PHONE);
  const b = window.matchMedia(MEDIUM);
  a.addEventListener("change", cb);
  b.addEventListener("change", cb);
  return () => {
    a.removeEventListener("change", cb);
    b.removeEventListener("change", cb);
  };
}
const layoutNow = (): PanelMode => (window.matchMedia(PHONE).matches ? "sheet" : window.matchMedia(MEDIUM).matches ? "overlay" : "docked");

function Editor() {
  const storeView = useStore((s) => s.view);
  const mode = useSyncExternalStore(subscribeLayout, layoutNow, () => "docked" as PanelMode);
  useEffect(() => {
    useStore.getState().setPanelMode(mode);
  }, [mode]);
  // Phones show one view at a time.
  const view = mode === "sheet" && storeView === "split" ? "2d" : storeView;
  useShortcuts();
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#f7f6f3] text-stone-900">
      <TopBar />
      <SaveBanner />
      {mode === "sheet" && <PhoneNotice />}
      <div className={clsx("relative flex min-h-0 flex-1", mode === "sheet" && "pb-14")}>
        <LeftPanel />
        <main className="relative flex min-w-0 flex-1 flex-col">
          {(view === "2d" || view === "split") && (
            <div className={view === "split" ? "min-h-0 flex-[1.15] border-b border-stone-200" : "min-h-0 flex-1"}>
              <Plan2D />
            </div>
          )}
          {(view === "3d" || view === "split") && (
            <div className="min-h-0 flex-1">
              <Scene3D />
            </div>
          )}
          {mode !== "docked" && <SelectionChip />}
        </main>
        <RightPanel />
      </div>
      {mode === "sheet" && <PhoneNav />}
    </div>
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const st = useStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const sel = st.selection;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        st.redo();
        return;
      }
      if (e.key === "Escape") {
        st.setTool("select");
        st.select(null);
        return;
      }
      if (!sel) return;
      if (sel.kind === "item") {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          st.deleteItem(sel.id);
        } else if (e.key.toLowerCase() === "r" && !mod) {
          st.rotateItem(sel.id, e.shiftKey ? -1 : 1);
        } else if (mod && e.key.toLowerCase() === "d") {
          e.preventDefault();
          st.duplicateItem(sel.id);
        } else if (e.key.startsWith("Arrow")) {
          e.preventDefault();
          const step = e.shiftKey ? 100 : 10;
          const p = st.projects.find((x) => x.id === st.activeProjectId);
          const d = p?.designs.find((x) => x.id === p.activeDesignId);
          const it = d?.items.find((x) => x.id === sel.id);
          if (!it) return;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          st.updateItem(sel.id, { x: it.x + dx, y: it.y + dy });
        }
      } else if ((e.key === "Delete" || e.key === "Backspace") && st.leftTab === "plan") {
        e.preventDefault();
        if (sel.kind === "wall") st.deleteWall(sel.id);
        else if (sel.kind === "opening") st.deleteOpening(sel.id);
        else if (sel.kind === "room") st.deleteRoom(sel.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

// Phone: tabs for every panel along the bottom.
function PhoneNav() {
  const leftTab = useStore((s) => s.leftTab);
  const rightTab = useStore((s) => s.rightTab);
  const showing = useStore((s) => s.compactPanel);
  const busy = useAssistant((s) => s.busy);
  const st = useStore.getState;
  const items = [
    ...LEFT_TABS.map((t) => ({
      key: t.id,
      label: t.label,
      icon: t.icon,
      on: showing === "left" && leftTab === t.id,
      go: () => {
        if (showing === "left" && leftTab === t.id) st().setLeftOpen(false);
        else {
          st().setLeftTab(t.id);
          if (t.id !== "plan") st().setTool("select");
        }
      },
    })),
    {
      key: "design",
      label: "Details",
      icon: <Info size={18} />,
      on: showing === "right" && rightTab === "design",
      go: () => (showing === "right" && rightTab === "design" ? st().setRightOpen(false) : st().setRightTab("design")),
    },
    {
      key: "ai",
      label: "AI",
      icon: <Sparkles size={18} className={busy ? "animate-pulse text-amber-500" : undefined} />,
      on: showing === "right" && rightTab === "assistant",
      go: () => (showing === "right" && rightTab === "assistant" ? st().setRightOpen(false) : st().openAssistant()),
    },
  ];
  return (
    <nav aria-label="Panels" className="fixed inset-x-0 bottom-0 z-50 flex h-14 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)]">
      {items.map((i) => (
        <button
          key={i.key}
          onClick={i.go}
          aria-pressed={i.on}
          className={clsx("flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium", i.on ? "text-stone-900" : "text-stone-500")}
        >
          <span className={clsx("grid h-7 w-10 place-items-center rounded-full", i.on && "bg-stone-900 text-white")}>{i.icon}</span>
          {i.label}
        </button>
      ))}
    </nav>
  );
}

// Medium windows and phones: when something is selected but the details panel is closed, offer it.
function SelectionChip() {
  const sel = useStore((s) => s.selection);
  const open = useStore(selectRightOpen);
  const label = useStore((s) => {
    const p = activeProject(s);
    const d = activeDesign(s);
    if (!s.selection || !p || !d) return null;
    if (s.selection.kind === "item") {
      const it = d.items.find((i) => i.id === s.selection!.id);
      return it ? getCatalog(it.catalogId)?.name ?? "Item" : null;
    }
    if (s.selection.kind === "room") return p.plan.rooms.find((r) => r.id === s.selection!.id)?.name ?? "Room";
    return s.selection.kind === "wall" ? "Wall" : "Door or window";
  });
  if (!sel || open || !label) return null;
  return (
    <button
      onClick={() => useStore.getState().setRightTab("design")}
      className="absolute bottom-3 left-1/2 z-20 max-w-[80%] -translate-x-1/2 truncate rounded-full bg-stone-900 px-4 py-2 text-xs font-medium text-white shadow-lg"
    >
      {label} · Details ›
    </button>
  );
}

// Phone: a one-time note that editing is easier on a bigger screen.
function PhoneNotice() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem("reno-phone-notice") === "1";
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  return (
    <div className="flex shrink-0 items-start gap-2 bg-amber-50 px-3 py-2 text-[12px] leading-snug text-amber-900">
      <span className="flex-1">Detailed editing is easiest on a laptop. On your phone you can look around in 3D, take the tour, make photos, change finishes and ask the AI.</span>
      <button
        aria-label="Dismiss"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem("reno-phone-notice", "1");
          } catch {
            // private mode: it just shows again next time
          }
        }}
        className="shrink-0 text-amber-700"
      >
        <X size={15} />
      </button>
    </div>
  );
}
