"use client";

import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";
import type { PersistStorage, StorageValue } from "zustand/middleware";

// Saved state lives in two places: the browser's storage (fast, always there) and a copy in the
// project folder's .data/store (survives clearing the browser, another browser, another port).
// Writes are coalesced and go to both; on start-up the newer of the two copies wins.

type Stored<S> = StorageValue<S> & { savedAt?: number };

const flushers = new Set<() => void>();
if (typeof window !== "undefined") {
  const flushAll = () => flushers.forEach((f) => f());
  window.addEventListener("pagehide", flushAll);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushAll());
}

async function readDisk(kind: string): Promise<string | null> {
  try {
    const r = await fetch(`/api/storage?kind=${kind}`, { cache: "no-store" });
    return r.ok ? await r.text() : null;
  } catch {
    return null; // app server not reachable: the browser copy still works
  }
}

async function writeDisk(kind: string, json: string) {
  const r = await fetch(`/api/storage?kind=${kind}`, { method: "PUT", body: json, headers: { "content-type": "application/json" } });
  if (!r.ok) throw new Error(`Couldn't save a copy to the project folder (${r.status})`);
}

const parse = <S>(text: string | null | undefined): Stored<S> | null => {
  if (!text) return null;
  try {
    return JSON.parse(text) as Stored<S>;
  } catch {
    return null;
  }
};

export function durableStorage<S>(opts: { kind: "state" | "assistant"; onSaveError?: (message: string | null) => void; delay?: number }): PersistStorage<S> {
  let pending: { name: string; value: Stored<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const w = pending;
    pending = null;
    if (!w) return;
    const json = JSON.stringify(w.value);
    try {
      await idbSet(w.name, json);
      opts.onSaveError?.(null);
    } catch (e) {
      opts.onSaveError?.(e instanceof Error ? e.message : String(e));
    }
    // The folder copy is a safety net: a failure is retried with the next change, not shown as an error.
    writeDisk(opts.kind, json).catch((e) => console.warn(e));
  };
  flushers.add(() => void flush());

  return {
    getItem: async (name) => {
      const [localText, diskText] = await Promise.all([idbGet<string>(name), readDisk(opts.kind)]);
      const local = parse<S>(localText);
      const disk = parse<S>(diskText);
      if (!local && !disk) return null;
      const pick = (disk?.savedAt ?? 0) > (local?.savedAt ?? 0) || !local ? disk! : local;
      // Bring the other copy up to date.
      if (pick === disk && diskText) await idbSet(name, diskText).catch(() => undefined);
      if (pick === local && localText && (!disk || (disk.savedAt ?? 0) < (local.savedAt ?? 0))) writeDisk(opts.kind, localText).catch((e) => console.warn(e));
      return pick;
    },
    setItem: async (name, value) => {
      pending = { name, value: { ...value, savedAt: Date.now() } };
      timer ??= setTimeout(() => void flush(), opts.delay ?? 400);
    },
    removeItem: async (name) => {
      pending = null;
      await idbDel(name);
    },
  };
}
