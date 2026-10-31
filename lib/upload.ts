"use client";

import { downscale } from "@/lib/ai/client";
import { uid } from "@/lib/geometry";
import { putImage } from "@/lib/media";
import type { Underlay } from "@/lib/types";

// Turn an uploaded floor-plan image or PDF into an underlay (image in plan space).

export async function fileToUnderlay(file: File): Promise<Underlay> {
  let dataUrl: string;
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    dataUrl = await pdfFirstPage(file);
  } else {
    dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("Could not read file"));
      r.readAsDataURL(file);
    });
  }
  // Keep stored images reasonably small (≤ 2400px) — plenty for tracing.
  const scaled = await downscale(dataUrl, 2400);
  // Initial guess: a typical HDB plan image spans ~14 m across. Calibrate afterwards.
  const mmPerPx = 14000 / scaled.width;
  const imageId = uid("img");
  await putImage(imageId, scaled.dataUrl);
  return {
    imageId,
    widthPx: scaled.width,
    heightPx: scaled.height,
    mmPerPx,
    x: 0,
    y: 0,
    opacity: 0.6,
    visible: true,
  };
}

async function pdfFirstPage(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL("image/png");
}
