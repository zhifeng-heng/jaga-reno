"use client";

import { PlanStatic } from "@/components/plan2d/Plan2D";
import { getCatalog } from "./catalog";
import { estimate, sgd } from "./cost";
import { polygonArea, roomAt } from "./geometry";
import { getTopic } from "./knowledge";
import { getMaterial } from "./materials";
import { cabinetMat, counterMat, roomFloor, roomWallColor, themeOf } from "./resolve";
import { runChecks } from "./rules";
import { alertDialog } from "@/components/dialog";
import { snapshotUrl } from "./media";
import type { Design, Plan, Project } from "./types";

// Exports: design report (print → PDF), plan PNG, furniture schedule CSV.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const slug = (s: string) => s.replace(/[^\w\- ]+/g, "").trim() || "design";

export async function planSvg(plan: Plan, design: Design, title?: string) {
  const { renderToStaticMarkup } = await import("react-dom/server"); // loaded only when exporting
  return renderToStaticMarkup(<PlanStatic plan={plan} design={design} title={title} />);
}

export function svgToPng(svg: string, width: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.onload = () => {
      const scale = width / img.width;
      const c = document.createElement("canvas");
      c.width = width;
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("Canvas unavailable"));
      ctx.fillStyle = "#fbfaf8";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Could not render the plan"));
    img.src = url;
  });
}

function download(href: string, filename: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}

export async function downloadPlanPng(project: Project, design: Design) {
  const png = await svgToPng(await planSvg(project.plan, design, `${project.name} — ${design.name}`), 3200);
  download(png, `${slug(project.name)} - ${slug(design.name)} - plan.png`);
}

export function current3dView(): string | null {
  const canvas = document.querySelector<HTMLCanvasElement>("#scene-3d canvas");
  try {
    return canvas ? canvas.toDataURL("image/jpeg", 0.88) : null;
  } catch {
    return null;
  }
}

export function download3dPng(project: Project, design: Design) {
  const canvas = document.querySelector<HTMLCanvasElement>("#scene-3d canvas");
  if (!canvas) return false;
  download(canvas.toDataURL("image/png"), `${slug(project.name)} - ${slug(design.name)} - 3D.png`);
  return true;
}

export function scheduleRows(plan: Plan, design: Design) {
  return design.items
    .map((it) => {
      const c = getCatalog(it.catalogId);
      const room = roomAt(plan.rooms, { x: it.x, y: it.y });
      const mult = c?.costPer === "footRun" ? it.w / 304.8 : 1;
      return {
        room: room?.name ?? "—",
        item: c?.name ?? it.catalogId,
        category: c?.category ?? "",
        builtIn: !!c?.carpentry,
        size: `${it.w} × ${it.d} × ${it.h}`,
        costLo: c?.costSGD ? Math.round((c.costSGD[0] * mult) / 10) * 10 : 0,
        costHi: c?.costSGD ? Math.round((c.costSGD[1] * mult) / 10) * 10 : 0,
        why: it.why ?? c?.reasons[0]?.text ?? "",
      };
    })
    .sort((a, b) => a.room.localeCompare(b.room) || Number(b.builtIn) - Number(a.builtIn) || a.item.localeCompare(b.item));
}

export function downloadScheduleCsv(project: Project, design: Design) {
  const rows = scheduleRows(project.plan, design);
  const head = ["Room", "Item", "Category", "Built-in", "Size W×D×H (mm)", "Indicative low (SGD)", "Indicative high (SGD)", "Why"];
  const q = (v: string | number | boolean) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [head.map(q).join(","), ...rows.map((r) => [r.room, r.item, r.category, r.builtIn ? "Yes" : "No", r.size, r.costLo, r.costHi, r.why].map(q).join(","))];
  const finishes = project.plan.rooms
    .filter((r) => r.type !== "ledge")
    .map((r) => [r.name, `Floor: ${roomFloor(design, r)?.name ?? ""}`, "Finish", "", "", "", "", ""].map(q).join(","));
  const blob = new Blob(["﻿" + [...lines, "", ...finishes].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  download(url, `${slug(project.name)} - ${slug(design.name)} - furniture & finishes.csv`);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const TAG_LABEL: Record<string, string> = {
  practical: "Practical",
  cost: "Cost",
  cleaning: "Easy clean",
  durability: "Durable",
  climate: "Climate",
  hdb: "HDB rule",
  space: "Space",
  comfort: "Comfort",
  safety: "Safety",
};

export async function openReport(project: Project, design: Design) {
  // Open the window straight away (still inside the click), then fill it: opening it after an await
  // gets it treated as a pop-up and blocked.
  const win = window.open("", "_blank");
  if (!win) {
    await alertDialog({ title: "The report window was blocked", message: "Allow pop-ups for this page in your browser, then try again." });
    return;
  }
  win.document.write('<p style="font-family:system-ui;color:#78716c;padding:40px">Preparing your report…</p>');
  const planMarkup = await planSvg(project.plan, design);
  if (win.closed) return; // closed while we were preparing
  const { plan } = project;
  const theme = themeOf(design);
  const est = estimate(plan, design);
  const issues = runChecks(plan, design, project.profile);
  const rows = scheduleRows(plan, design);
  let shots: { label: string; dataUrl: string }[] = [];
  for (const s of (project.snapshots ?? []).filter((x) => x.designId === design.id)) {
    const url = await snapshotUrl(s);
    if (url) shots.push({ label: s.label, dataUrl: url });
  }
  if (!shots.length) {
    const live = current3dView();
    if (live) shots = [{ label: "3D view", dataUrl: live }];
  }
  const date = new Date().toLocaleDateString("en-SG", { day: "numeric", month: "long", year: "numeric" });
  const cab = cabinetMat(design);
  const ctr = counterMat(design);
  const rooms = plan.rooms.filter((r) => r.type !== "ledge");
  const tags = (t: string[]) => t.map((x) => `<span class="tag">${TAG_LABEL[x] ?? x}</span>`).join("");
  const topics = ["structural-walls", "hs-rules", "bathroom-floor-3yr", "reno-timeline"].map(getTopic).filter(Boolean);

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(project.name)} — ${esc(design.name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.45 -apple-system, "Segoe UI", system-ui, sans-serif; color: #1c1917; margin: 0; background: #f3f2ef; }
  .page { max-width: 820px; margin: 0 auto; background: #fff; padding: 36px 40px 48px; }
  .bar { position: sticky; top: 0; display: flex; gap: 8px; justify-content: center; padding: 10px; background: #1c1917; }
  .bar button { font: 600 13px system-ui; padding: 8px 14px; border-radius: 8px; border: 0; cursor: pointer; }
  .bar .primary { background: #fff; color: #1c1917; } .bar .ghost { background: transparent; color: #d6d3d1; }
  h1 { font-size: 24pt; letter-spacing: -0.02em; margin: 0 0 4px; }
  h2 { font-size: 13pt; margin: 30px 0 10px; padding-top: 8px; border-top: 1px solid #e7e5e4; letter-spacing: -0.01em; }
  .muted { color: #78716c; } .small { font-size: 9pt; }
  .swatches { display: flex; gap: 6px; margin: 12px 0; } .swatches span { width: 22px; height: 22px; border-radius: 50%; border: 1px solid rgba(0,0,0,.1); }
  .plan svg { width: 100%; height: auto; border: 1px solid #e7e5e4; border-radius: 8px; }
  .shots { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .shots figure { margin: 0; } .shots img { width: 100%; border-radius: 8px; border: 1px solid #e7e5e4; }
  .shots figcaption { font-size: 9pt; color: #78716c; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; } th { text-align: left; font-weight: 600; color: #57534e; border-bottom: 1px solid #d6d3d1; padding: 5px 6px; }
  td { border-bottom: 1px solid #f0efed; padding: 5px 6px; vertical-align: top; } td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tag { display: inline-block; font-size: 8pt; padding: 1px 6px; margin: 2px 3px 0 0; border-radius: 99px; background: #f0fdfa; color: #115e59; border: 1px solid #99f6e4; }
  .dec { margin-bottom: 10px; } .dec b { display: block; }
  .chip { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: -2px; margin-right: 6px; border: 1px solid rgba(0,0,0,.12); }
  .total { font-size: 18pt; font-weight: 650; letter-spacing: -0.02em; }
  .lvl-error { color: #b91c1c; font-weight: 600; } .lvl-warn { color: #b45309; font-weight: 600; } .lvl-tip { color: #0369a1; font-weight: 600; }
  .avoid { break-inside: avoid; }
  @media print { body { background: #fff; } .bar { display: none; } .page { padding: 0; max-width: none; } h2 { break-after: avoid; } }
</style></head><body>
<div class="bar"><button class="primary" onclick="window.print()">Print / Save as PDF</button><button class="ghost" onclick="window.close()">Close</button></div>
<div class="page">
  <div class="muted small">${esc(project.name)} · ${date}</div>
  <h1>${esc(design.name)}</h1>
  <div class="muted">Theme: <b>${esc(theme.name)}</b> — ${esc(theme.tagline)}</div>
  <div class="swatches">${theme.swatches.map((c) => `<span style="background:${c}"></span>`).join("")}</div>
  ${design.summary ? `<p>${esc(design.summary)}</p>` : ""}

  <h2>Floor plan</h2>
  <div class="plan avoid">${planMarkup}</div>

  ${shots.length ? `<h2>3D views</h2><div class="shots">${shots.map((s) => `<figure class="avoid"><img src="${s.dataUrl}"><figcaption>${esc(s.label)}</figcaption></figure>`).join("")}</div>` : ""}

  ${design.decisions?.length ? `<h2>Key decisions & why</h2>${design.decisions.map((d) => `<div class="dec avoid"><b>${esc(d.title)}</b>${esc(d.text)}<div>${tags(d.tags)}</div></div>`).join("")}` : ""}

  <h2>Why this theme</h2>
  ${theme.reasons.map((r) => `<div class="dec avoid">${esc(r.text)} ${tags([r.tag])}</div>`).join("")}

  <h2>Finishes</h2>
  <table><thead><tr><th>Room</th><th>Area</th><th>Floor</th><th>Walls</th></tr></thead><tbody>
  ${rooms
    .map((r) => {
      const m = roomFloor(design, r);
      const wc = roomWallColor(design, r);
      const paint = [...(["paint-warm-white", "paint-cream", "paint-pale-grey", "paint-greige", "paint-sage", "paint-clay", "paint-charcoal", "paint-navy"] as const)]
        .map((id) => getMaterial(id))
        .find((p) => p?.color === wc);
      return `<tr><td>${esc(r.name)}</td><td class="num">${(polygonArea(r.poly) / 1e6).toFixed(1)} m²</td><td><span class="chip" style="background:${m?.color ?? "#ddd"}"></span>${esc(m?.name ?? "—")}</td><td><span class="chip" style="background:${wc}"></span>${esc(paint?.name ?? (r.type === "bath" ? "Existing wall tiles" : wc))}</td></tr>`;
    })
    .join("")}
  </tbody></table>
  <p class="small">Carpentry: <b>${esc(cab?.name ?? "—")}</b> · Countertop: <b>${esc(ctr?.name ?? "—")}</b></p>

  <h2>Furniture & carpentry schedule</h2>
  <table><thead><tr><th>Room</th><th>Item</th><th>Size (mm)</th><th class="num">Indicative</th><th>Why</th></tr></thead><tbody>
  ${rows.map((r) => `<tr class="avoid"><td>${esc(r.room)}</td><td>${esc(r.item)}${r.builtIn ? ' <span class="tag">Built-in</span>' : ""}</td><td class="num">${r.size}</td><td class="num">${r.costHi ? `${sgd(r.costLo)}–${sgd(r.costHi)}` : "—"}</td><td class="small">${esc(r.why)}</td></tr>`).join("")}
  </tbody></table>

  <h2>Indicative budget</h2>
  <div class="total">${sgd(est.total.lo)} – ${sgd(est.total.hi)}</div>
  <table style="margin-top:8px"><tbody>${est.groups.map((g) => `<tr><td>${g.group}</td><td class="num">${sgd(g.lo)} – ${sgd(g.hi)}</td></tr>`).join("")}</tbody></table>
  <p class="small muted">Rough 2026 ranges for the items and finishes shown. Excludes electrical, plumbing, aircon, lighting and GST. Verify with real quotations.</p>

  <h2>Design checks</h2>
  ${issues.length ? `<table><tbody>${issues.map((i) => `<tr class="avoid"><td class="lvl-${i.level}">${i.level === "error" ? "Must fix" : i.level === "warn" ? "Check" : "Tip"}</td><td><b>${esc(i.title)}</b><br><span class="muted">${esc(i.text)}</span></td></tr>`).join("")}</tbody></table>` : `<p>No issues found — clearances, door swings, HDB rules and wet-area finishes look fine.</p>`}

  <h2>Before you renovate</h2>
  ${topics.map((t) => `<div class="dec avoid"><b>${esc(t!.title)}</b>${esc(t!.summary)}</div>`).join("")}
  <p class="small muted" style="margin-top:24px">Generated with Reno Studio. Plan digitised from the HDB floor plan; dimensions are approximate (±50mm) — re-measure on site. HDB guidance is indicative; confirm with HDB and an HDB-registered (DRC) contractor.</p>
</div></body></html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
