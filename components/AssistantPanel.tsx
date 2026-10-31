"use client";

import clsx from "clsx";
import { ArrowUp, ChevronDown, ClipboardList, Loader2, MessageCircleQuestion, PencilLine, Sparkles, Trash2, Undo2, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useUsage } from "@/lib/ai/client";
import { selectionFocus, useAssistant, type ChatMsg } from "@/lib/assistant";
import { useDesign, useProject, useStore, type AssistantMode } from "@/lib/store";
import { THEMES } from "@/lib/themes";
import type { HouseholdProfile } from "@/lib/types";
import { Segmented } from "./ui";

// One place to talk to the AI designer: create a new design from a brief, change the current one,
// or ask why something is the way it is.

const MODES: Record<AssistantMode, { label: string; icon: React.ReactNode; cost: string; wait: string; expect: number; placeholder: string }> = {
  new: {
    label: "New design",
    icon: <Wand2 size={13} />,
    cost: "≈ $0.20–0.70",
    wait: "1–3 min",
    expect: 150,
    placeholder: "Describe who lives here, how you live, the style you like, your budget, must-haves and things to avoid…",
  },
  edit: {
    label: "Change design",
    icon: <PencilLine size={13} />,
    cost: "≈ $0.05–0.60",
    wait: "30 s–3 min",
    expect: 80,
    placeholder: "Describe the change… e.g. “Move the TV to the other wall and add a reading corner by the window”",
  },
  ask: {
    label: "Ask",
    icon: <MessageCircleQuestion size={13} />,
    cost: "≈ $0.02–0.08",
    wait: "~10 s",
    expect: 12,
    placeholder: "Ask anything about this design…",
  },
};

const EXAMPLES: Record<AssistantMode, string[]> = {
  new: [
    "Couple, both work from home 2–3 days a week, planning a baby in 2 years. Calm Japandi look, balanced budget. Study in bedroom 3 that can become a nursery later, lots of closed storage, big shoe cabinet.",
    "Family with a toddler and a cat. Durable, easy-to-clean finishes, child-safe, as much storage as possible. Keep costs lean.",
    "We host friends often: big dining table, an open kitchen that still copes with heavy cooking, bright Scandinavian feel.",
  ],
  edit: [
    "Turn bedroom 3 into a nursery",
    "More storage in the main bedroom",
    "Cosier living room with an L-shaped sofa",
    "Close the kitchen with a glass sliding partition",
    "Make it lower-maintenance and easier to clean",
  ],
  ask: ["What would you change first?", "Where can I save money?", "Is this practical with kids?", "What will be hardest to keep clean?"],
};

const ASK_SELECTED = ["Why this choice?", "Is there a cheaper alternative?", "How do I keep it clean?"];

function briefTemplate(p: HouseholdProfile) {
  return [
    `Who lives here: ${p.occupants}`,
    `How we cook: ${p.cooking === "heavy" ? "heavy cooking most days" : p.cooking === "light" ? "mostly simple meals" : "some cooking"}`,
    "Style we like: ",
    `Budget: ${p.budget}`,
    "Must-haves: ",
    "Things to avoid: ",
  ].join("\n");
}

export default function AssistantPanel() {
  const project = useProject();
  const design = useDesign();
  const selection = useStore((s) => s.selection);
  const mode = useStore((s) => s.assistantMode);
  const setMode = useStore((s) => s.setAssistantMode);
  const { usage } = useUsage();
  const thread = useAssistant((s) => (project ? s.threads[project.id] : undefined)) ?? [];
  const busy = useAssistant((s) => s.busy);
  const drafts = useAssistant((s) => s.drafts);
  const pastLen = useStore((s) => s.past.length);
  const [themeId, setThemeId] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [thread.length, busy]);

  if (!project || !design) return null;
  const text = drafts[mode];
  const setText = (v: string) => useAssistant.getState().setDraft(mode, v);
  const focus = selectionFocus(project, design, selection);
  const m = MODES[mode];
  const lastEdit = [...thread].reverse().find((x) => x.role === "assistant" && x.mode === "edit" && !x.error);

  const submit = (value = text) => {
    if (!value.trim() || busy) return;
    useAssistant.getState().send(mode, value, { themeId: themeId || undefined });
    setText("");
  };

  if (!usage) {
    return (
      <div className="flex items-center gap-2 p-4 text-[13px] text-stone-500">
        <Loader2 size={14} className="animate-spin" /> Checking the AI assistant…
      </div>
    );
  }
  if (!usage.keyConfigured) {
    return (
      <div className="space-y-3 p-4 text-[13px] leading-relaxed text-stone-600">
        <p className="font-medium text-stone-800">The AI assistant is off. Everything else works without it.</p>
        <ol className="list-decimal space-y-1 pl-4 text-xs">
          <li>Create a key at console.anthropic.com (buy $20 of credit, auto-reload off).</li>
          <li>
            Add <code className="rounded bg-stone-100 px-1">ANTHROPIC_API_KEY=…</code> to <code className="rounded bg-stone-100 px-1">.env.local</code>
          </li>
          <li>Restart the app.</li>
        </ol>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* mode + context */}
      <div className="space-y-2.5 border-b border-stone-100 px-4 pb-3 pt-3">
        <Segmented
          value={mode}
          onChange={setMode}
          className="w-full"
          options={(Object.keys(MODES) as AssistantMode[]).map((k) => ({
            value: k,
            label: (
              <>
                {MODES[k].icon} {MODES[k].label}
              </>
            ),
          }))}
        />
        <p className="text-[12px] leading-snug text-stone-500">
          {mode === "new" && "Creates a complete, furnished design as a new tab. Your current design stays as it is."}
          {mode === "edit" && (
            <>
              Changes <span className="font-medium text-stone-700">“{design.name}”</span>. You can undo every change.
            </>
          )}
          {mode === "ask" &&
            (focus ? (
              <>
                Asking about <span className="font-medium text-stone-700">{focus.replace(/ \(.*$/, "")}</span>. Nothing gets changed.
              </>
            ) : (
              "Ask anything about this design. Nothing gets changed. Select an item first to ask about it."
            ))}
        </p>
        {mode !== "ask" && <HouseholdCard profile={project.profile} />}
      </div>

      {/* conversation */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {thread.length === 0 && !busy && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Try</div>
            {(mode === "ask" && focus ? ASK_SELECTED : EXAMPLES[mode]).map((ex) => (
              <button
                key={ex}
                onClick={() => (mode === "ask" ? submit(ex) : (setText(ex), inputRef.current?.focus()))}
                className="block w-full rounded-xl bg-stone-50 px-3 py-2 text-left text-[12px] leading-snug text-stone-700 ring-1 ring-stone-200/70 transition hover:bg-white hover:ring-stone-300"
              >
                {ex}
              </button>
            ))}
            {mode === "new" && (
              <p className="pt-1 text-[11px] leading-relaxed text-stone-400">
                Tip: the more you say about how you live (cooking, working from home, kids, pets, what annoys you in your current home), the better the design.
              </p>
            )}
          </div>
        )}
        {thread.map((msg, i) => {
          // A failed request can go straight back into the box to resend or trim.
          const asked = msg.error && thread[i - 1]?.role === "user" ? thread[i - 1] : null;
          const retry = asked
            ? () => {
                setMode(asked.mode);
                useAssistant.getState().setDraft(asked.mode, asked.text);
                setTimeout(() => inputRef.current?.focus(), 0);
              }
            : undefined;
          return <Message key={msg.id} msg={msg} activeDesignId={design.id} canUndo={msg.id === lastEdit?.id && !msg.undone && msg.histLen === pastLen} onRetry={retry} />;
        })}
        {busy && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50/70 px-3 py-2.5 text-[12px] text-amber-900">
            <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" />
            <div className="flex-1">
              <div className="font-medium">
                {busy.mode === "new" ? "Designing your flat…" : busy.mode === "edit" ? "Working on the change…" : "Thinking…"}{" "}
                <span className="font-normal tabular-nums text-amber-800/70">{Math.max(0, Math.round((now - busy.since) / 1000))}s</span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-amber-100">
                <div
                  className="h-full rounded-full bg-amber-500 transition-[width] duration-1000"
                  style={{ width: `${Math.min(95, ((now - busy.since) / 1000 / MODES[busy.mode].expect) * 80)}%` }}
                />
              </div>
              <div className="mt-1 text-[11px] text-amber-800/70">Usually {MODES[busy.mode].wait}. You can keep browsing while you wait.</div>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* composer */}
      <div className="border-t border-stone-100 bg-stone-50/60 p-3">
        {mode === "new" && (
          <div className="mb-2 flex items-center gap-2">
            <select
              value={themeId}
              onChange={(e) => setThemeId(e.target.value)}
              className="h-7 min-w-0 flex-1 rounded-lg bg-white px-2 text-[12px] ring-1 ring-stone-200 outline-none"
              title="Style"
            >
              <option value="">Style: let the AI choose</option>
              {THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  Style: {t.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                setText(text.trim() ? text : briefTemplate(project.profile));
                inputRef.current?.focus();
              }}
              className="flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white px-2 text-[12px] text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
              title="Fill in a simple brief to complete"
            >
              <ClipboardList size={13} /> Brief template
            </button>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="rounded-2xl bg-white p-1.5 ring-1 ring-stone-200 focus-within:ring-teal-700"
        >
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            rows={mode === "new" ? 6 : 3}
            placeholder={mode === "ask" && focus ? "Ask about the selected item…" : m.placeholder}
            className="block max-h-[45vh] min-h-[72px] w-full resize-none bg-transparent px-2 py-1.5 text-[13px] leading-relaxed outline-none [field-sizing:content] placeholder:text-stone-400"
          />
          <div className="flex items-center gap-2 px-1 pt-1">
            <span className="text-[10px] text-stone-400">
              {m.cost} · {m.wait} · Enter to send, Shift+Enter for a new line
            </span>
            <button
              type="submit"
              disabled={!!busy || !text.trim()}
              className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-stone-900 text-white transition hover:bg-stone-700 disabled:opacity-30"
              title="Send"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowUp size={15} />}
            </button>
          </div>
        </form>
        {thread.length > 0 && (
          <button
            onClick={() => useAssistant.getState().clear(project.id)}
            disabled={!!busy}
            className="mt-2 flex items-center gap-1 text-[11px] text-stone-400 hover:text-stone-700 disabled:opacity-40"
          >
            <Trash2 size={11} /> Clear conversation
          </button>
        )}
      </div>
    </div>
  );
}

function Message({ msg, activeDesignId, canUndo, onRetry }: { msg: ChatMsg; activeDesignId: string; canUndo: boolean; onRetry?: () => void }) {
  const st = useStore.getState;
  if (msg.role === "user") {
    return (
      <div className="ml-8">
        <div className="mb-0.5 text-right text-[10px] font-medium uppercase tracking-wider text-stone-400">{MODES[msg.mode].label}</div>
        <div className="whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-stone-900 px-3 py-2 text-[12.5px] leading-relaxed text-white">{msg.text}</div>
      </div>
    );
  }
  if (msg.error) {
    return (
      <div className="mr-6 rounded-2xl rounded-tl-sm bg-red-50 px-3 py-2 text-[12.5px] leading-relaxed text-red-800">
        {msg.text}
        {onRetry && (
          <button onClick={onRetry} className="mt-1.5 block rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-red-800 ring-1 ring-red-200 hover:bg-red-100">
            Edit and resend
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="mr-4 rounded-2xl rounded-tl-sm bg-white px-3 py-2.5 text-[12.5px] leading-relaxed text-stone-700 ring-1 ring-stone-200">
      {msg.mode === "new" && (
        <div className="mb-1 flex items-center gap-1.5 font-semibold text-stone-900">
          <Sparkles size={13} className="text-amber-500" /> Created “{msg.designName}”
        </div>
      )}
      {msg.mode === "edit" && (
        <div className="mb-1 font-semibold text-stone-900">
          {msg.undone ? "Undone: " : "Updated "}“{msg.designName}” · {msg.changes} change{msg.changes === 1 ? "" : "s"}
        </div>
      )}
      <div className={clsx("whitespace-pre-wrap", msg.undone && "text-stone-400 line-through")}>{msg.text}</div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {msg.mode === "new" && msg.designId && (
          <>
            {msg.designId !== activeDesignId ? (
              <button onClick={() => st().setActiveDesign(msg.designId!)} className="rounded-lg bg-stone-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-stone-700">
                Open this design
              </button>
            ) : (
              <span className="rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-800">Showing now</span>
            )}
            <button
              onClick={() => {
                st().setActiveDesign(msg.designId!);
                st().setRightTab("design");
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
            >
              See the reasoning
            </button>
          </>
        )}
        {msg.mode === "edit" && canUndo && (
          <button
            onClick={() => useAssistant.getState().undo(msg.id)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
          >
            <Undo2 size={11} /> Undo
          </button>
        )}
        {msg.usd !== undefined && <span className="ml-auto text-[10px] tabular-nums text-stone-400">${msg.usd.toFixed(2)}</span>}
      </div>
    </div>
  );
}

// Household profile, shared by every request. Collapsed to one line once filled in.
function HouseholdCard({ profile: p }: { profile: HouseholdProfile }) {
  const [open, setOpen] = useState(false);
  const st = useStore.getState;
  const tags = (["wfh", "kids", "pets", "elderly"] as const).filter((k) => p[k]);
  const label = { wfh: "WFH", kids: "kids", pets: "pets", elderly: "elderly" };
  const summary = [p.occupants || "Household not set", `${p.cooking === "moderate" ? "some" : p.cooking} cooking`, `${p.budget} budget`, ...tags.map((t) => label[t])].join(" · ");
  return (
    <div className="rounded-xl bg-stone-50 ring-1 ring-stone-200/70">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Household</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-stone-700">{summary}</span>
        <ChevronDown size={14} className={clsx("shrink-0 text-stone-400 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2.5 border-t border-stone-200/70 px-3 pb-3 pt-2.5">
          <input
            value={p.occupants}
            onChange={(e) => st().setProfile({ occupants: e.target.value })}
            placeholder="Who lives here? e.g. Couple, 1 toddler"
            className="w-full rounded-lg bg-white px-2.5 py-1.5 text-[13px] ring-1 ring-stone-200 outline-none focus:ring-teal-700"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-stone-600">Cooking</span>
            <Segmented
              size="sm"
              value={p.cooking}
              onChange={(v) => st().setProfile({ cooking: v })}
              options={[
                { value: "light", label: "Light" },
                { value: "moderate", label: "Some" },
                { value: "heavy", label: "Heavy" },
              ]}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-stone-600">Budget</span>
            <Segmented
              size="sm"
              value={p.budget}
              onChange={(v) => st().setProfile({ budget: v })}
              options={[
                { value: "lean", label: "Lean" },
                { value: "balanced", label: "Balanced" },
                { value: "premium", label: "Premium" },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["wfh", "Work from home"],
                ["kids", "Kids"],
                ["pets", "Pets"],
                ["elderly", "Elderly"],
              ] as const
            ).map(([k, text]) => (
              <button
                key={k}
                onClick={() => st().setProfile({ [k]: !p[k] })}
                className={clsx(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset transition",
                  p[k] ? "bg-teal-700 text-white ring-teal-700" : "bg-white text-stone-600 ring-stone-200 hover:bg-stone-50",
                )}
              >
                {text}
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-stone-400">Every AI request uses this, so you don&apos;t have to repeat it.</p>
        </div>
      )}
    </div>
  );
}
