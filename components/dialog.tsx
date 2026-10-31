"use client";

import clsx from "clsx";
import { useEffect, useRef } from "react";
import { create } from "zustand";

// In-app replacements for the browser's alert() and confirm(): same look as the rest of the app,
// keyboard-friendly (Enter confirms, Esc cancels) and usable from anywhere, including non-React code.

interface DialogReq {
  id: number;
  kind: "confirm" | "alert";
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

const useDialogs = create<{ queue: DialogReq[] }>(() => ({ queue: [] }));
let nextId = 1;

function open(req: Omit<DialogReq, "id" | "resolve">) {
  return new Promise<boolean>((resolve) => {
    useDialogs.setState((s) => ({ queue: [...s.queue, { ...req, id: nextId++, resolve }] }));
  });
}

export function confirmDialog(opts: { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }) {
  return open({ kind: "confirm", ...opts });
}

export async function alertDialog(opts: { title: string; message?: string }) {
  await open({ kind: "alert", ...opts });
}

export function DialogHost() {
  const current = useDialogs((s) => s.queue[0]);
  const okRef = useRef<HTMLButtonElement>(null);

  const close = (ok: boolean) => {
    if (!current) return;
    current.resolve(ok);
    useDialogs.setState((s) => ({ queue: s.queue.slice(1) }));
  };

  useEffect(() => {
    if (!current) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        current.resolve(false);
        useDialogs.setState((s) => ({ queue: s.queue.slice(1) }));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [current]);

  if (!current) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-stone-900/30 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby={`dlg-${current.id}`} className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-stone-200">
        <h2 id={`dlg-${current.id}`} className="text-[15px] font-semibold text-stone-900">
          {current.title}
        </h2>
        {current.message && <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-stone-600">{current.message}</p>}
        <div className="mt-4 flex justify-end gap-2">
          {current.kind === "confirm" && (
            <button onClick={() => close(false)} className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50">
              {current.cancelLabel ?? "Cancel"}
            </button>
          )}
          <button
            ref={okRef}
            onClick={() => close(true)}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium text-white outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
              current.danger ? "bg-red-600 hover:bg-red-700 focus-visible:ring-red-600" : "bg-stone-900 hover:bg-stone-700 focus-visible:ring-stone-900",
            )}
          >
            {current.kind === "alert" ? "OK" : (current.confirmLabel ?? "OK")}
          </button>
        </div>
      </div>
    </div>
  );
}
