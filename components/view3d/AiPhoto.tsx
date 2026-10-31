"use client";

import { Camera, Check, Dices, Eye, ImagePlus, Loader2, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AI_PHOTO_LOOKS, aiPhotoStatus, cancelAiPhoto, generateAiPhoto, waitForAiPhoto, type AiPhotoLook, type AiPhotoResult } from "@/lib/aiPhoto";
import { buildPhotoPrompt } from "@/lib/photoPrompt";
import type { Design, Room } from "@/lib/types";
import { Segmented } from "../ui";

// "AI photo": the 3D view repainted by a local image model into a photo-real impression.
// The depth map keeps the room shape and layout; the model adds realistic furniture, fabric and light.

export interface AiCapture {
  image: string; // JPEG data URL of the 3D view
  depth: string; // PNG data URL, white = near
  width: number;
  height: number;
  room?: Room;
  isometric: boolean;
  label: string;
}

type Phase = "checking" | "starting" | "loading" | "queued" | "painting" | "done" | "error" | "setup";

export interface AiPhotoState {
  phase: Phase;
  look: AiPhotoLook;
  capture: AiCapture;
  step: number;
  steps: number;
  startedAt: number;
  message?: string;
  result?: AiPhotoResult;
  showOriginal: boolean;
}

export function useAiPhoto(getCapture: () => AiCapture | null, design: Design | undefined, evening: boolean) {
  const [state, setState] = useState<AiPhotoState | null>(null);
  const token = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const job = useRef<string | null>(null);

  const run = useCallback(
    async (capture: AiCapture, look: AiPhotoLook, seed?: number) => {
      if (!design) return;
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      const my = ++token.current;
      const alive = () => token.current === my && !ac.signal.aborted;
      const patch = (p: Partial<AiPhotoState>) => alive() && setState((s) => (s ? { ...s, ...p } : s));
      setState({ phase: "checking", look, capture, step: 0, steps: 0, startedAt: Date.now(), showOriginal: false });

      let poll: ReturnType<typeof setInterval> | null = null;
      try {
        const status = await waitForAiPhoto((s) => {
          if (s.state === "starting") patch({ phase: "starting" });
          else if (s.state === "loading") patch({ phase: "loading" });
          else if (s.state === "busy") patch({ phase: "queued" });
        }, ac.signal);
        if (!alive()) return;
        if (status.state === "not-installed") return patch({ phase: "setup" });
        if (status.state === "error") return patch({ phase: "error", message: status.message });

        const { prompt, negative } = buildPhotoPrompt(design, capture.room, { evening, isometric: capture.isometric });
        const { strength, control } = AI_PHOTO_LOOKS[look];
        patch({ phase: "painting", startedAt: Date.now() });
        poll = setInterval(async () => {
          const s = await aiPhotoStatus(ac.signal).catch(() => null);
          if (s?.state === "busy") patch({ step: s.step, steps: s.steps });
          else if (s?.state === "loading") patch({ phase: "loading" });
        }, 1000);
        job.current = null;
        const result = await generateAiPhoto(
          { image: capture.image, depth: capture.depth, prompt, negative, strength, control, steps: 28, guidance: 6, seed, width: capture.width, height: capture.height },
          ac.signal,
          (id) => (job.current = id),
        );
        job.current = null;
        patch({ phase: "done", result, showOriginal: false });
      } catch (e) {
        patch({ phase: "error", message: e instanceof Error ? e.message : String(e) });
      } finally {
        if (poll) clearInterval(poll);
      }
    },
    [design, evening],
  );

  const start = useCallback(
    (look?: AiPhotoLook) => {
      const cap = getCapture();
      if (cap) run(cap, look ?? state?.look ?? "balanced");
    },
    [getCapture, run, state?.look],
  );
  const repaint = useCallback((look?: AiPhotoLook) => state && run(state.capture, look ?? state.look), [run, state]);
  const close = useCallback(() => {
    token.current++;
    abort.current?.abort();
    abort.current = null;
    // Also stop the painting itself, so the Mac isn't busy for two minutes on something nobody will see.
    if (job.current) void cancelAiPhoto(job.current);
    job.current = null;
    setState(null);
  }, []);
  const setShowOriginal = useCallback((v: boolean) => setState((s) => (s ? { ...s, showOriginal: v } : s)), []);

  return { state, start, repaint, close, setShowOriginal };
}

const MESSAGES: Record<Phase, string> = {
  checking: "Checking the AI photo service…",
  starting: "Starting the AI photo service…",
  loading: "Loading the image model (first time takes a minute or two)…",
  queued: "Waiting for another image to finish…",
  painting: "Painting your photo…",
  done: "AI photo ready",
  error: "Couldn't make the AI photo",
  setup: "AI photos need a one-time setup",
};

export function AiPhotoOverlay({
  state,
  onClose,
  onRepaint,
  onDownload,
  onAddToReport,
  onShowOriginal,
}: {
  state: AiPhotoState;
  onClose: () => void;
  onRepaint: (look?: AiPhotoLook) => void;
  onDownload: () => void;
  onAddToReport: () => void;
  onShowOriginal: (v: boolean) => void;
}) {
  const working = !["done", "error", "setup"].includes(state.phase);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const pct = state.phase === "painting" && state.steps ? state.step / state.steps : 0;
  const shown = state.phase === "done" && !state.showOriginal && state.result ? state.result.image : state.capture.image;
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-[#15130f]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shown} alt="" className={`min-h-0 flex-1 object-contain transition ${working ? "opacity-60" : ""}`} />
      {working && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-2 rounded-xl bg-black/60 px-4 py-2 text-sm text-white backdrop-blur">
            <Loader2 size={16} className="animate-spin" /> {MESSAGES[state.phase]}
          </div>
        </div>
      )}
      {state.phase === "done" && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/60 px-2 py-1 text-[11px] text-white/90 backdrop-blur">
          {state.showOriginal ? "3D view" : "AI impression · layout and finishes from your design, furniture is illustrative"}
        </div>
      )}
      <button onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-lg bg-black/60 text-white hover:bg-black/80" title="Close (Esc)">
        <X size={16} />
      </button>

      <div className="absolute bottom-3 left-1/2 flex w-[min(600px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2 rounded-xl border border-black/5 bg-white/95 p-3 shadow-lg backdrop-blur">
        <div className="flex items-center gap-2 text-xs font-medium text-stone-800">
          {state.phase === "done" ? (
            <Check size={14} className="text-teal-700" />
          ) : state.phase === "error" || state.phase === "setup" ? (
            <TriangleAlert size={14} className="text-amber-600" />
          ) : (
            <Loader2 size={14} className="animate-spin text-stone-500" />
          )}
          <span>
            {MESSAGES[state.phase]}
            {state.phase === "painting" && state.steps > 0 && ` ${Math.round(pct * 100)}%`}
          </span>
          <span className="ml-auto font-normal text-stone-500">
            {state.phase === "done" && state.result ? `${state.result.seconds} s · ${AI_PHOTO_LOOKS[state.look].label}` : state.phase === "painting" ? "usually 2–3 minutes" : ""}
          </span>
        </div>
        {working && (
          <div className="h-1 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-800 transition-[width] duration-700" style={{ width: `${Math.max(3, pct * 100)}%` }} />
          </div>
        )}
        {state.phase === "setup" && (
          <div className="rounded-lg bg-stone-50 p-3 text-[12px] leading-relaxed text-stone-700">
            It runs on this Mac (free, nothing uploaded) but needs a Python environment and about 10 GB of image models. In Terminal, in the project folder, run:
            <code className="mt-1 block rounded bg-stone-900 px-2 py-1 font-mono text-[12px] text-white">npm run ai-photo:setup</code>
            Then click <span className="font-medium">Try again</span>.
          </div>
        )}
        {state.phase === "error" && state.message && <div className="rounded-lg bg-red-50 px-3 py-2 text-[12px] leading-relaxed text-red-800">{state.message}</div>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-2" title="How far the AI may stray from the 3D view">
            <span className="text-xs text-stone-600">Look</span>
            <Segmented
              size="sm"
              value={state.look}
              onChange={(l) => !working && onRepaint(l)}
              options={(Object.keys(AI_PHOTO_LOOKS) as AiPhotoLook[]).map((l) => ({ value: l, label: AI_PHOTO_LOOKS[l].label, title: AI_PHOTO_LOOKS[l].hint }))}
            />
          </div>
          <div className="ml-auto flex items-center gap-1">
            {state.phase === "done" && (
              <>
                <button
                  onClick={() => onShowOriginal(!state.showOriginal)}
                  aria-pressed={state.showOriginal}
                  className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${state.showOriginal ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"}`}
                  title="Switch between the AI photo and the 3D view"
                >
                  <Eye size={13} /> {state.showOriginal ? "Show AI photo" : "Show 3D view"}
                </button>
                <button onClick={() => onRepaint()} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100" title="Paint it again with a different random seed">
                  <Dices size={13} /> Another take
                </button>
                <button onClick={onDownload} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
                  <Camera size={13} /> Download
                </button>
                <button onClick={onAddToReport} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
                  <ImagePlus size={13} /> Add to report
                </button>
              </>
            )}
            {(state.phase === "error" || state.phase === "setup") && (
              <button onClick={() => onRepaint()} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
                <RefreshCw size={13} /> Try again
              </button>
            )}
            <button onClick={onClose} className="flex h-7 items-center rounded-md bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-700">
              {working ? "Cancel" : "Done"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
