"use client";

import { createStore, delMany, get, keys, set } from "idb-keyval";
import { useEffect, useState } from "react";
import { uid } from "./geometry";
import type { Project, Snapshot, Underlay } from "./types";

// Images (report snapshots, uploaded floor plans) live in their own storage, referenced by id from the
// project. Project data then stays small, so saving after each change is quick and undo history doesn't
// hold copies of megabyte-sized images.

const store = typeof indexedDB === "undefined" ? undefined : createStore("reno-media", "images");
const cache = new Map<string, string>();

export async function putImage(id: string, dataUrl: string) {
  cache.set(id, dataUrl);
  if (store) await set(id, dataUrl, store);
}

export async function getImage(id: string | undefined): Promise<string | undefined> {
  if (!id) return undefined;
  const hit = cache.get(id);
  if (hit) return hit;
  const v = store ? await get<string>(id, store) : undefined;
  if (v) cache.set(id, v);
  return v;
}

export async function deleteImages(ids: string[]) {
  for (const id of ids) cache.delete(id);
  if (store && ids.length) await delMany(ids, store);
}

// React: the image for an id (undefined while loading or if missing).
export function useImage(id: string | undefined, fallback?: string) {
  const [loaded, setLoaded] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id || cache.has(id)) return;
    let alive = true;
    getImage(id).then((url) => alive && url && setLoaded({ id, url }));
    return () => {
      alive = false;
    };
  }, [id]);
  if (!id) return fallback;
  return cache.get(id) ?? (loaded?.id === id ? loaded.url : undefined) ?? fallback;
}

// Smaller JPEG for snapshots: plenty for a printed report, a fraction of a full-resolution capture.
export function shrinkImage(dataUrl: string, maxEdge = 1600, quality = 0.85): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxEdge / Math.max(img.width, img.height));
      if (s >= 1 && dataUrl.startsWith("data:image/jpeg")) return resolve(dataUrl);
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// A report snapshot ready for the store: the picture saved separately, the snapshot holds its id.
export async function makeStoredSnapshot(designId: string, label: string, dataUrl: string): Promise<Snapshot> {
  const id = uid("snap");
  await putImage(id, await shrinkImage(dataUrl));
  return { id, designId, label, imageId: id, at: Date.now() };
}

export async function snapshotUrl(s: Snapshot) {
  return s.dataUrl ?? (await getImage(s.imageId));
}

export async function underlayUrl(u: Underlay | undefined) {
  return u?.dataUrl ?? (await getImage(u?.imageId));
}

// Moves any embedded images (from an old save or an imported backup) into image storage.
export async function internaliseImages(p: Project): Promise<Project> {
  let snapshots = p.snapshots;
  if (snapshots?.some((s) => s.dataUrl)) {
    snapshots = await Promise.all(
      snapshots.map(async (s) => {
        if (!s.dataUrl) return s;
        const id = s.imageId ?? uid("snap");
        await putImage(id, s.dataUrl);
        const { dataUrl: _drop, ...rest } = s;
        void _drop;
        return { ...rest, imageId: id };
      }),
    );
  }
  let underlay = p.underlay;
  if (underlay?.dataUrl) {
    const id = underlay.imageId ?? uid("img");
    await putImage(id, underlay.dataUrl);
    const { dataUrl: _drop, ...rest } = underlay;
    void _drop;
    underlay = { ...rest, imageId: id };
  }
  return snapshots === p.snapshots && underlay === p.underlay ? p : { ...p, snapshots, underlay };
}

// The opposite, for backups: a self-contained project file with its images embedded.
export async function externaliseImages(p: Project): Promise<Project> {
  const snapshots = p.snapshots ? await Promise.all(p.snapshots.map(async (s) => ({ ...s, dataUrl: await snapshotUrl(s) }))) : undefined;
  const underlay = p.underlay ? { ...p.underlay, dataUrl: await underlayUrl(p.underlay) } : undefined;
  return { ...p, snapshots, underlay };
}

// Removes stored images no project refers to any more (run at start-up, when there's no undo history).
export async function collectGarbage(projects: Project[]) {
  if (!store) return;
  const used = new Set<string>();
  for (const p of projects) {
    for (const s of p.snapshots ?? []) if (s.imageId) used.add(s.imageId);
    if (p.underlay?.imageId) used.add(p.underlay.imageId);
  }
  const all = (await keys(store)) as string[];
  const unused = all.filter((k) => !used.has(k));
  if (unused.length) await deleteImages(unused);
}

