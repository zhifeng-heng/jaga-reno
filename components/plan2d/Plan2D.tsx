"use client";

import { Copy, Maximize2, Minus, Plus, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { getCatalog } from "@/lib/catalog";
import {
  bboxOf,
  distToSegment,
  effectiveOpenings,
  effectiveWalls,
  fitArch,
  footprintSize,
  freeDistance,
  inflate,
  nearestDoorway,
  itemRect,
  labelPoint,
  planBounds,
  pointOnWall,
  polygonArea,
  projectOnWall,
  snap,
  uid,
  wallDir,
  wallLength,
  wallNormal,
  wallPolygon,
  wallRect,
  type Rect,
} from "@/lib/geometry";
import { resolveLook, roomFloor } from "@/lib/resolve";
import { runChecks } from "@/lib/rules";
import { useDesign, useProject, useStore } from "@/lib/store";
import { shade } from "@/lib/textures";
import type { Design, Item, Material, Opening, Plan, Pt, Wall } from "@/lib/types";
import { Symbol2D } from "./Symbol2D";
import { useImage } from "@/lib/media";

type VB = { x: number; y: number; w: number; h: number };
type Gesture =
  | { kind: "pan"; sx: number; sy: number; vb: VB; moved: boolean; target?: { kind: "room" | "wall" | "opening"; id: string } }
  | { kind: "item"; id: string; dx: number; dy: number; moved: boolean }
  | null;

const PAPER = "#fbfaf8";
const INK = "#2b2a27";

export default function Plan2D() {
  const project = useProject();
  const design = useDesign();
  const selection = useStore((s) => s.selection);
  const tool = useStore((s) => s.tool);
  const select = useStore((s) => s.select);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [vb, setVb] = useState<VB>({ x: -1000, y: -1000, w: 15000, h: 11000 });
  const [pxW, setPxW] = useState(800);
  const gesture = useRef<Gesture>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [draft, setDraft] = useState<Pt[]>([]);
  const [calib, setCalib] = useState<{ a: Pt; b: Pt } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; vb0: { x: number; y: number; w: number; h: number }; c: Pt } | null>(null);
  const [showChecks, setShowChecks] = useState(true);

  const plan = project?.plan;
  const projectId = project?.id;
  const underlay = project?.underlay;
  const underlaySrc = useImage(underlay?.imageId, underlay?.dataUrl);

  // fit to content when the project changes
  const fit = useCallback(() => {
    if (!plan) return;
    let b: Rect = planBounds(plan);
    if (underlay?.visible) {
      const u = { x0: underlay.x, y0: underlay.y, x1: underlay.x + underlay.widthPx * underlay.mmPerPx, y1: underlay.y + underlay.heightPx * underlay.mmPerPx };
      b = plan.walls.length || plan.rooms.length ? bboxOf([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: u.x0, y: u.y0 }, { x: u.x1, y: u.y1 }]) : u;
    }
    const m = Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.08 + 300;
    const el = wrapRef.current;
    if (el && (el.clientWidth < 2 || el.clientHeight < 2)) return; // not laid out yet (hidden or zero-size pane)
    const aspect = el ? el.clientWidth / el.clientHeight : 1.4;
    let w = b.x1 - b.x0 + 2 * m;
    let h = b.y1 - b.y0 + 2 * m;
    if (w / h < aspect) w = h * aspect;
    else h = w / aspect;
    setVb({ x: (b.x0 + b.x1) / 2 - w / 2, y: (b.y0 + b.y1) / 2 - h / 2, w, h });
  }, [plan, underlay]);

  // Auto-fit until the user pans or zooms; after that, keep their view on resize.
  const userMoved = useRef(false);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);
  useEffect(() => {
    userMoved.current = false;
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, underlay?.mmPerPx]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth < 2 || el.clientHeight < 2) return;
      setPxW(el.clientWidth);
      if (!userMoved.current) {
        fitRef.current();
        return;
      }
      setVb((v) => {
        const aspect = el.clientWidth / Math.max(1, el.clientHeight);
        const h = v.w / aspect;
        return { ...v, y: v.y + (v.h - h) / 2, h };
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Abandon half-drawn walls/rooms/calibration when the tool changes.
  const [prevTool, setPrevTool] = useState(tool);
  if (prevTool !== tool) {
    setPrevTool(tool);
    setDraft([]);
    setCalib(null);
  }

  const mmPerPx = vb.w / Math.max(1, pxW);

  const toPlan = useCallback((clientX: number, clientY: number): Pt => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  // wheel zoom (non-passive so we can preventDefault)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userMoved.current = true;
      const p = toPlan(e.clientX, e.clientY);
      const f = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      setVb((v) => {
        const w = Math.min(60000, Math.max(800, v.w * f));
        const k = w / v.w;
        return { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [toPlan]);

  const zoomBy = (f: number) => {
    userMoved.current = true;
    setVb((v) => {
      const cx = v.x + v.w / 2;
      const cy = v.y + v.h / 2;
      return { x: cx - (v.w * f) / 2, y: cy - (v.h * f) / 2, w: v.w * f, h: v.h * f };
    });
  };

  const walls = useMemo(() => (plan && design ? effectiveWalls(plan, design) : []), [plan, design]);
  const openings = useMemo(() => (plan && design ? effectiveOpenings(plan, design) : []), [plan, design]);
  // Checks run after the UI has caught up with the latest change, never in the way of a drag.
  const checkedDesign = useDeferredValue(design);
  const issues = useMemo(
    () => (plan && checkedDesign ? runChecks(plan, checkedDesign, project?.profile) : []),
    [plan, checkedDesign, project?.profile],
  );
  const look = useMemo(() => (design ? resolveLook(design) : null), [design]);

  if (!project || !design || !plan || !look) return null;

  // ---------------------------------------------------------------- snapping helpers

  const isArch = (it: Item) => getCatalog(it.catalogId)?.kind === "archFrame";

  const snapItemPos = (it: Item, x: number, y: number) => {
    // An arch dropped near a doorway clicks into it.
    const door = isArch(it) ? nearestDoorway({ x, y }, walls, openings, 600) : null;
    if (door) return { x: Math.round(door.at.x), y: Math.round(door.at.y) };
    let nx = snap(x, 10);
    let ny = snap(y, 10);
    const { sx, sy } = footprintSize(it);
    const T = Math.max(60, mmPerPx * 10);
    let bx = Infinity;
    let by = Infinity;
    for (const w of walls) {
      const r = wallRect(w);
      if (ny + sy / 2 > r.y0 && ny - sy / 2 < r.y1) {
        for (const d of [r.x1 - (nx - sx / 2), r.x0 - (nx + sx / 2)]) if (Math.abs(d) < T && Math.abs(d) < Math.abs(bx)) bx = d;
      }
      if (nx + sx / 2 > r.x0 && nx - sx / 2 < r.x1) {
        for (const d of [r.y1 - (ny - sy / 2), r.y0 - (ny + sy / 2)]) if (Math.abs(d) < T && Math.abs(d) < Math.abs(by)) by = d;
      }
    }
    if (Number.isFinite(bx)) nx += bx;
    if (Number.isFinite(by)) ny += by;
    return { x: Math.round(nx), y: Math.round(ny) };
  };

  const snapPoint = (p: Pt, from?: Pt, ortho = true): Pt => {
    const T = Math.max(80, mmPerPx * 12);
    const candidates: Pt[] = [];
    for (const w of plan.walls) candidates.push(w.a, w.b);
    for (const r of plan.rooms) candidates.push(...r.poly);
    for (const w of plan.walls) candidates.push(...wallPolygon(w));
    for (const d of draft) candidates.push(d);
    let best: Pt | null = null;
    let bd = T;
    for (const c of candidates) {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (best) return { ...best };
    let q = { x: snap(p.x, 25), y: snap(p.y, 25) };
    if (from && ortho) {
      if (Math.abs(q.x - from.x) > Math.abs(q.y - from.y)) q = { x: q.x, y: from.y };
      else q = { x: from.x, y: q.y };
    }
    return q;
  };

  const nearestWall = (p: Pt) => {
    let best: { w: Wall; t: number; d: number } | null = null;
    for (const w of walls) {
      const d = distToSegment(p, w.a, w.b);
      if (d < Math.max(250, mmPerPx * 14) && (!best || d < best.d)) best = { w, t: projectOnWall(w, p), d };
    }
    return best;
  };

  // ---------------------------------------------------------------- pointer handling

  // Two fingers on a touch screen: pinch to zoom (cancels any drag or pan the first finger started).
  const onTouchDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch") return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      gesture.current = null;
      setDrag(null);
      const [a, b] = [...touches.current.values()];
      pinch.current = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), vb0: vb, c: toPlan((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  };
  const onTouchMove = (e: React.PointerEvent) => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (!p || touches.current.size < 2) return;
    const [a, b] = [...touches.current.values()];
    const w = Math.min(60000, Math.max(800, (p.vb0.w * p.d0) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))));
    const k = w / p.vb0.w;
    userMoved.current = true;
    setVb({ x: p.c.x - (p.c.x - p.vb0.x) * k, y: p.c.y - (p.c.y - p.vb0.y) * k, w, h: p.vb0.h * k });
  };
  const onTouchEnd = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };

  const onItemDown = (e: React.PointerEvent, it: Item) => {
    if (pinch.current) return;
    if (tool !== "select" || e.button !== 0) return;
    e.stopPropagation();
    const p = toPlan(e.clientX, e.clientY);
    select({ kind: "item", id: it.id });
    gesture.current = { kind: "item", id: it.id, dx: p.x - it.x, dy: p.y - it.y, moved: false };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onBgDown = (e: React.PointerEvent, target?: { kind: "room" | "wall" | "opening"; id: string }) => {
    if (pinch.current) return;
    if (e.button !== 0 && e.button !== 1) return;
    const p = toPlan(e.clientX, e.clientY);
    if (tool !== "select" && e.button === 0) {
      handleToolClick(p, e.shiftKey, e.detail);
      return;
    }
    gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vb, moved: false, target };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    if (pinch.current) return;
    const g = gesture.current;
    const p = toPlan(e.clientX, e.clientY);
    if (tool !== "select") setCursor(p);
    if (!g) return;
    if (g.kind === "pan") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
      if (g.moved) {
        userMoved.current = true;
        const k = g.vb.w / Math.max(1, pxW);
        setVb({ ...g.vb, x: g.vb.x - dx * k, y: g.vb.y - dy * k });
      }
    } else if (g.kind === "item") {
      const it = design.items.find((x) => x.id === g.id);
      if (!it) return;
      if (!g.moved) {
        g.moved = true;
        useStore.getState().checkpoint(); // one undo step per drag, taken on the first real move
      }
      const pos = e.altKey ? { x: Math.round(p.x - g.dx), y: Math.round(p.y - g.dy) } : snapItemPos(it, p.x - g.dx, p.y - g.dy);
      // Only this view follows the pointer; the project is updated once, on release.
      setDrag({ id: g.id, ...pos });
    }
  };

  const onUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === "pan" && !g.moved) select(g.target ?? null);
    if (g.kind === "item" && g.moved && drag) {
      const it = design.items.find((x) => x.id === g.id);
      const fitted = it && isArch(it) ? fitArch({ ...it, x: drag.x, y: drag.y }, walls, openings, 10) : null;
      useStore.getState().updateItem(g.id, fitted ? { x: fitted.x, y: fitted.y, rot: fitted.rot, w: fitted.w, h: fitted.h } : { x: drag.x, y: drag.y }, false);
    }
    if (drag) setDrag(null);
  };

  // ---------------------------------------------------------------- plan tools

  const handleToolClick = (raw: Pt, shift: boolean, clicks: number) => {
    const st = useStore.getState();
    if (tool === "wall") {
      const last = draft[draft.length - 1];
      const p = snapPoint(raw, last, !shift);
      if (!last) {
        setDraft([p]);
        return;
      }
      if (Math.hypot(p.x - last.x, p.y - last.y) < 50 || clicks >= 2) {
        setDraft([]);
        return;
      }
      const kind = st.wallKindDraft;
      const w: Wall = { id: uid("w"), a: last, b: p, thickness: kind === "glass" ? 50 : kind === "structural" ? 200 : 100, kind };
      if (kind === "glass") st.addExtraWall(w);
      else st.addWall(w);
      setDraft([p]);
    } else if (tool === "room") {
      const first = draft[0];
      const last = draft[draft.length - 1];
      const p = snapPoint(raw, last, !shift);
      const closing = first && draft.length >= 3 && (Math.hypot(p.x - first.x, p.y - first.y) < Math.max(150, mmPerPx * 12) || clicks >= 2);
      if (closing) {
        const id = uid("r");
        st.addRoom({ id, name: `Room ${plan.rooms.length + 1}`, type: "other", poly: draft });
        setDraft([]);
        st.setTool("select");
        st.select({ kind: "room", id });
        return;
      }
      setDraft([...draft, p]);
    } else if (tool === "door" || tool === "window") {
      const hit = nearestWall(raw);
      if (!hit) return;
      const width = tool === "door" ? 900 : 1200;
      const L = wallLength(hit.w);
      const offset = Math.min(L - width / 2, Math.max(width / 2, snap(hit.t, 10)));
      const n = wallNormal(hit.w);
      const side = (raw.x - hit.w.a.x) * n.x + (raw.y - hit.w.a.y) * n.y >= 0 ? 1 : -1;
      const o: Opening = {
        id: uid("o"),
        wallId: hit.w.id,
        type: tool,
        offset,
        width,
        sill: tool === "door" ? 0 : 900,
        height: tool === "door" ? 2100 : 2200,
        swing: side as 1 | -1,
        hinge: "a",
      };
      st.addOpening(o);
      st.select({ kind: "opening", id: o.id });
    } else if (tool === "calibrate") {
      if (!calib) setCalib({ a: raw, b: raw });
      else if (calib.a === calib.b) setCalib({ a: calib.a, b: raw });
    }
  };

  const finishCalibration = (realMm: number) => {
    const st = useStore.getState();
    if (!calib || !underlay) return;
    const measured = Math.hypot(calib.b.x - calib.a.x, calib.b.y - calib.a.y);
    if (measured < 1 || !(realMm > 0)) return;
    const k = realMm / measured;
    // scale around the image's top-left (x, y) — keeps the drawing anchored
    st.setUnderlay({ mmPerPx: underlay.mmPerPx * k });
    setCalib(null);
    st.setTool("select");
  };

  // ---------------------------------------------------------------- render helpers

  const liveItems = drag ? design.items.map((i) => (i.id === drag.id ? { ...i, x: drag.x, y: drag.y } : i)) : design.items;
  const selItem = selection?.kind === "item" ? liveItems.find((i) => i.id === selection.id) : undefined;
  const hideFill = !!underlay?.visible && tool !== "select";
  const sorted = [...liveItems].sort((a, b) => layerOf(a) - layerOf(b));
  const fontPx = (px: number) => px * mmPerPx;
  const usedFloorMats = new Map<string, Material>();
  for (const r of plan.rooms) {
    const m = roomFloor(design, r);
    if (m) usedFloorMats.set(m.id, m);
  }

  const toolHint: Record<string, string> = {
    wall: "Click to start a wall, click again to place each corner. Double-click or Esc to finish. Shift = free angle.",
    room: "Click each corner of the room. Click the first point (or double-click) to close it.",
    door: "Click on a wall to add a door. Click the side the door should swing into.",
    window: "Click on a wall to add a window.",
    calibrate: calib && calib.a !== calib.b ? "" : "Click two points on the floor plan whose real distance you know (e.g. an overall dimension).",
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden bg-[#f3f2ef]">
      <svg
        id="plan-svg"
        ref={svgRef}
        className={`h-full w-full touch-none select-none ${tool === "select" ? "cursor-default" : "cursor-crosshair"}`}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDownCapture={onTouchDown}
        onPointerMoveCapture={onTouchMove}
        onPointerUpCapture={onTouchEnd}
        onPointerCancelCapture={onTouchEnd}
        onPointerDown={(e) => onBgDown(e)}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setCursor(null)}
        onDoubleClick={() => {
          if (tool === "wall") setDraft([]);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData("text/catalog-id");
          if (!id) return;
          e.preventDefault();
          const p = toPlan(e.clientX, e.clientY);
          useStore.getState().addItem(id, { x: snap(p.x, 10), y: snap(p.y, 10) });
        }}
      >
        <defs>
          <pattern id="grid" width={500} height={500} patternUnits="userSpaceOnUse">
            <path d="M 500 0 L 0 0 0 500" fill="none" stroke="#e4e2dd" strokeWidth={8} />
          </pattern>
          <pattern id="hatch" width={120} height={120} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={120} stroke="#ffffff" strokeWidth={22} />
          </pattern>
          {[...usedFloorMats.values()].map((m) => (
            <FloorPattern key={m.id} m={m} />
          ))}
        </defs>
        <rect x={vb.x - vb.w} y={vb.y - vb.h} width={vb.w * 3} height={vb.h * 3} fill="url(#grid)" />

        {underlay?.visible && (
          <image
            href={underlaySrc}
            x={underlay.x}
            y={underlay.y}
            width={underlay.widthPx * underlay.mmPerPx}
            height={underlay.heightPx * underlay.mmPerPx}
            opacity={underlay.opacity}
            preserveAspectRatio="none"
            style={{ pointerEvents: "none" }}
          />
        )}

        {/* rooms */}
        {plan.rooms.map((r) => {
          const m = roomFloor(design, r);
          const sel = selection?.kind === "room" && selection.id === r.id;
          return (
            <polygon
              key={r.id}
              points={r.poly.map((p) => `${p.x},${p.y}`).join(" ")}
              fill={m ? `url(#pat-${m.id})` : "#eeeae4"}
              fillOpacity={hideFill ? 0.25 : r.type === "ledge" ? 0.5 : 1}
              stroke={sel ? "#0f766e" : "none"}
              strokeWidth={sel ? 2.5 : 0}
              vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => {
                e.stopPropagation();
                onBgDown(e, { kind: "room", id: r.id });
              }}
            />
          );
        })}

        {/* walls */}
        {walls.map((w) => (
          <WallShape
            key={w.id}
            w={w}
            selected={selection?.kind === "wall" && selection.id === w.id}
            onDown={(e) => {
              e.stopPropagation();
              onBgDown(e, { kind: "wall", id: w.id });
            }}
          />
        ))}
        {design.hackedWallIds.map((id) => {
          const w = plan.walls.find((x) => x.id === id);
          if (!w) return null;
          return (
            <polygon
              key={`h-${id}`}
              points={wallPolygon(w).map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke="#c2410c"
              strokeDasharray="5 4"
              strokeWidth={1.4}
              vectorEffect="non-scaling-stroke"
              onPointerDown={(e) => {
                e.stopPropagation();
                onBgDown(e, { kind: "wall", id: w.id });
              }}
            />
          );
        })}

        {/* openings */}
        {openings.map((o) => {
          const w = walls.find((x) => x.id === o.wallId);
          if (!w) return null;
          return (
            <OpeningShape
              key={o.id}
              w={w}
              o={o}
              selected={selection?.kind === "opening" && selection.id === o.id}
              onDown={(e) => {
                e.stopPropagation();
                onBgDown(e, { kind: "opening", id: o.id });
              }}
            />
          );
        })}

        {/* furniture */}
        {sorted.map((it) => {
          const c = getCatalog(it.catalogId);
          if (!c) return null;
          const itemLook = it.color ? { ...look, fabric: it.color, cabinet: it.color } : look;
          const sel = selection?.kind === "item" && selection.id === it.id;
          return (
            <g
              key={it.id}
              transform={`translate(${it.x} ${it.y}) rotate(${it.rot})`}
              onPointerDown={(e) => onItemDown(e, it)}
              style={{ cursor: tool === "select" ? "move" : undefined }}
            >
              <rect x={-it.w / 2} y={-it.d / 2} width={it.w} height={it.d} fill="transparent" />
              <Symbol2D item={it} kind={c.kind} look={itemLook} selected={sel} />
            </g>
          );
        })}

        {/* room labels (above furniture, auto-fitted to the room) */}
        {plan.rooms.map((r) => {
          const p = labelPoint(r.poly);
          const b = bboxOf(r.poly);
          const roomW = b.x1 - b.x0;
          const sub = `${(polygonArea(r.poly) / 1e6).toFixed(1)} m² · ${(roomW / 1000).toFixed(1)} × ${((b.y1 - b.y0) / 1000).toFixed(1)} m`;
          const fs = Math.min(fontPx(11.5), (roomW * 0.86) / (r.name.length * 0.68));
          const fs2 = Math.min(fs * 0.85, (roomW * 0.9) / (sub.length * 0.55));
          const halo = { paintOrder: "stroke" as const, stroke: "#fbfaf8", strokeOpacity: 0.85, strokeWidth: fs * 0.22, strokeLinejoin: "round" as const };
          return (
            <g key={`l-${r.id}`} style={{ pointerEvents: "none" }} textAnchor="middle" opacity={0.92}>
              <text x={p.x} y={p.y - fs * 0.15} fontSize={fs} fontWeight={600} fill="#3a3834" letterSpacing={fs * 0.04} {...halo}>
                {r.name.toUpperCase()}
              </text>
              <text x={p.x} y={p.y + fs2 * 1.25} fontSize={fs2} fill="#6b6862" {...halo} strokeWidth={fs2 * 0.22}>
                {sub}
              </text>
            </g>
          );
        })}

        {selItem && <Measurements item={selItem} design={drag ? { ...design, items: liveItems } : design} plan={plan} walls={walls} fs={fontPx(10.5)} />}

        {/* check markers */}
        {showChecks &&
          issues
            .filter((i) => i.at && i.level !== "tip")
            .map((i) => (
              <g
                key={i.id}
                transform={`translate(${i.at!.x} ${i.at!.y})`}
                style={{ cursor: "pointer" }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (i.itemIds?.[0]) select({ kind: "item", id: i.itemIds[0] });
                }}
              >
                <title>{i.title}</title>
                <circle r={fontPx(9)} fill={i.level === "error" ? "#dc2626" : "#d97706"} stroke="#fff" strokeWidth={fontPx(2)} />
                <text y={fontPx(4)} textAnchor="middle" fontSize={fontPx(12)} fontWeight={700} fill="#fff">
                  !
                </text>
              </g>
            ))}

        {/* tool previews */}
        {(tool === "wall" || tool === "room") && draft.length > 0 && cursor && (
          <DraftPreview tool={tool} draft={draft} cursor={snapPoint(cursor, draft[draft.length - 1])} fs={fontPx(11)} />
        )}
        {(tool === "door" || tool === "window") && cursor && (() => {
          const hit = nearestWall(cursor);
          if (!hit) return null;
          const p = pointOnWall(hit.w, hit.t);
          return <circle cx={p.x} cy={p.y} r={fontPx(6)} fill="#0f766e" />;
        })()}
        {tool === "calibrate" && calib && (
          <g>
            <line
              x1={calib.a.x}
              y1={calib.a.y}
              x2={calib.a === calib.b && cursor ? cursor.x : calib.b.x}
              y2={calib.a === calib.b && cursor ? cursor.y : calib.b.y}
              stroke="#0f766e"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={calib.a.x} cy={calib.a.y} r={fontPx(5)} fill="#0f766e" />
          </g>
        )}
      </svg>

      {/* overlays */}
      {tool !== "select" && toolHint[tool] && (
        <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-lg bg-stone-900/90 px-3 py-2 text-xs text-white shadow">
          {toolHint[tool]}
        </div>
      )}
      {tool === "calibrate" && calib && calib.a !== calib.b && (
        <CalibrateDialog
          measured={Math.hypot(calib.b.x - calib.a.x, calib.b.y - calib.a.y)}
          onCancel={() => setCalib(null)}
          onApply={finishCalibration}
        />
      )}
      {selItem && tool === "select" && <ItemToolbar item={selItem} />}

      <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-lg border border-black/5 bg-white/90 p-1 shadow-sm backdrop-blur">
        <IconBtn onClick={() => zoomBy(1 / 1.25)} title="Zoom in">
          <Plus size={14} />
        </IconBtn>
        <IconBtn onClick={() => zoomBy(1.25)} title="Zoom out">
          <Minus size={14} />
        </IconBtn>
        <IconBtn
          onClick={() => {
            userMoved.current = false;
            fit();
          }}
          title="Fit plan"
        >
          <Maximize2 size={13} />
        </IconBtn>
        <button
          onClick={() => setShowChecks(!showChecks)}
          className={`ml-1 h-7 rounded-md px-2 text-xs font-medium ${showChecks ? "bg-amber-50 text-amber-800" : "text-stone-500 hover:bg-stone-100"}`}
        >
          Check markers
        </button>
      </div>
      <ScaleBar mmPerPx={mmPerPx} />
    </div>
  );
}

function layerOf(it: Item) {
  const k = getCatalog(it.catalogId)?.kind;
  if (k === "rug" || k === "rugRound") return 0;
  if ((it.elevation ?? 0) >= 400 || k === "pendant" || k === "ceilingFan") return 3;
  if (k === "curtain") return 2;
  return 1;
}

function IconBtn({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} className="grid h-7 w-7 place-items-center rounded-md text-stone-700 hover:bg-stone-100">
      {children}
    </button>
  );
}

function ScaleBar({ mmPerPx }: { mmPerPx: number }) {
  const options = [250, 500, 1000, 2000, 5000];
  const mm = options.find((o) => o / mmPerPx >= 60) ?? 5000;
  return (
    <div className="pointer-events-none absolute bottom-4 left-4 flex flex-col items-start gap-1 text-[10px] font-medium text-stone-500">
      <div className="h-1.5 border-x border-b border-stone-500" style={{ width: mm / mmPerPx }} />
      {mm >= 1000 ? `${mm / 1000} m` : `${mm} mm`}
    </div>
  );
}

function FloorPattern({ m }: { m: Material }) {
  const base = shade(m.color, 0.12);
  const line = shade(m.color2 ?? m.color, -0.18);
  const t = m.tile ?? 600;
  if (m.pattern === "wood" || m.pattern === "slat") {
    return (
      <pattern id={`pat-${m.id}`} width={1220} height={t * 2} patternUnits="userSpaceOnUse">
        <rect width={1220} height={t * 2} fill={base} />
        <path d={`M0 ${t} H1220 M0 ${t * 2} H1220 M700 0 V${t} M250 ${t} V${t * 2}`} stroke={line} strokeOpacity={0.35} strokeWidth={8} />
      </pattern>
    );
  }
  if (m.pattern === "herringbone") {
    const s = t * 4;
    return (
      <pattern id={`pat-${m.id}`} width={s} height={s} patternUnits="userSpaceOnUse">
        <rect width={s} height={s} fill={base} />
        <path d={`M0 ${s} L${s / 2} ${s / 2} L${s} ${s} M0 ${s / 2} L${s / 2} 0 L${s} ${s / 2}`} stroke={line} strokeOpacity={0.35} strokeWidth={10} fill="none" />
      </pattern>
    );
  }
  if (m.pattern === "tile" || m.pattern === "stone" || m.pattern === "terrazzo") {
    return (
      <pattern id={`pat-${m.id}`} width={t} height={t} patternUnits="userSpaceOnUse">
        <rect width={t} height={t} fill={base} />
        <path d={`M0 0 H${t} M0 0 V${t}`} stroke={line} strokeOpacity={0.4} strokeWidth={8} />
      </pattern>
    );
  }
  return (
    <pattern id={`pat-${m.id}`} width={1000} height={1000} patternUnits="userSpaceOnUse">
      <rect width={1000} height={1000} fill={base} />
    </pattern>
  );
}

const WALL_FILL: Record<Wall["kind"], string> = {
  structural: "#23221f",
  shelter: "#23221f",
  partition: "#ece9e3",
  external: "#d7d3cb",
  glass: "#d5e7ec",
};

function WallShape({ w, selected, onDown }: { w: Wall; selected: boolean; onDown?: (e: React.PointerEvent) => void }) {
  const pts = wallPolygon(w).map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <g onPointerDown={onDown} style={{ cursor: "pointer" }}>
      <polygon
        points={pts}
        fill={WALL_FILL[w.kind]}
        stroke={selected ? "#0f766e" : w.kind === "glass" ? "#5b8fa0" : INK}
        strokeWidth={selected ? 2.5 : 1}
        vectorEffect="non-scaling-stroke"
      />
      {w.kind === "shelter" && <polygon points={pts} fill="url(#hatch)" opacity={0.35} />}
    </g>
  );
}

function OpeningShape({ w, o, selected, onDown }: { w: Wall; o: Opening; selected: boolean; onDown?: (e: React.PointerEvent) => void }) {
  const d = wallDir(w);
  const n = wallNormal(w);
  const t = w.thickness / 2 + 2;
  const s = o.offset - o.width / 2;
  const e = o.offset + o.width / 2;
  const gap = wallPolygon({ ...w, thickness: w.thickness + 4 }, s, e);
  const stroke = selected ? "#0f766e" : INK;
  const sw = selected ? 2 : 1;
  const P = (along: number, across: number) => ({
    x: w.a.x + d.x * along + n.x * across,
    y: w.a.y + d.y * along + n.y * across,
  });
  const line = (a: Pt, b: Pt, k?: string, extra?: React.SVGProps<SVGLineElement>) => (
    <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" {...extra} />
  );
  const els: React.ReactNode[] = [];
  if (o.type === "window") {
    for (const k of [-0.35, 0, 0.35]) els.push(line(P(s, t * 2 * k), P(e, t * 2 * k), `g${k}`));
  } else if (o.type === "sliding") {
    const side = o.swing ?? 1;
    els.push(line(P(s, side * t * 0.4), P(o.offset + 40, side * t * 0.4), "s1"));
    els.push(line(P(o.offset - 40, -side * t * 0.4), P(e, -side * t * 0.4), "s2"));
  } else {
    const side = o.swing ?? 1;
    const hingeAt = o.hinge === "b" ? e : s;
    const freeAt = o.hinge === "b" ? s : e;
    const hinge = P(hingeAt, side * t);
    if (o.type === "bifold") {
      const mid = P((hingeAt + freeAt) / 2, side * (t + o.width * 0.38));
      els.push(line(hinge, mid, "b1"), line(mid, P(freeAt, side * t), "b2"));
    } else {
      const leafEnd = P(hingeAt, side * (t + o.width));
      const freeEnd = P(freeAt, side * t);
      els.push(line(hinge, leafEnd, "leaf", { strokeWidth: o.type === "main" ? 2.4 : 1.4 }));
      const sweep = (o.hinge === "b" ? 1 : 0) ^ (side === 1 ? 1 : 0);
      els.push(
        <path
          key="arc"
          d={`M ${leafEnd.x} ${leafEnd.y} A ${o.width} ${o.width} 0 0 ${sweep} ${freeEnd.x} ${freeEnd.y}`}
          fill="none"
          stroke={stroke}
          strokeWidth={0.8}
          strokeDasharray={o.type === "main" ? undefined : "4 3"}
          vectorEffect="non-scaling-stroke"
        />,
      );
    }
  }
  return (
    <g onPointerDown={onDown} style={{ cursor: "pointer" }}>
      <polygon points={gap.map((p) => `${p.x},${p.y}`).join(" ")} fill={PAPER} />
      {line(P(s, -t), P(s, t), "j1")}
      {line(P(e, -t), P(e, t), "j2")}
      {els}
    </g>
  );
}

function Measurements({ item, design, plan, walls, fs }: { item: Item; design: Design; plan: Plan; walls: Wall[]; fs: number }) {
  const r = itemRect(item);
  const obstacles: Rect[] = [
    ...walls.map(wallRect),
    ...design.items
      .filter((x) => x.id !== item.id && (x.elevation ?? 0) < 400 && !["rug", "rugRound", "curtain", "archFrame"].includes(getCatalog(x.catalogId)?.kind ?? ""))
      .map(itemRect),
  ];
  void plan;
  const dirs: { d: Pt; from: Pt }[] = [
    { d: { x: 1, y: 0 }, from: { x: r.x1, y: (r.y0 + r.y1) / 2 } },
    { d: { x: -1, y: 0 }, from: { x: r.x0, y: (r.y0 + r.y1) / 2 } },
    { d: { x: 0, y: 1 }, from: { x: (r.x0 + r.x1) / 2, y: r.y1 } },
    { d: { x: 0, y: -1 }, from: { x: (r.x0 + r.x1) / 2, y: r.y0 } },
  ];
  const thin = inflate(r, -1);
  return (
    <g style={{ pointerEvents: "none" }}>
      {dirs.map(({ d, from }, i) => {
        const dist = freeDistance(thin, d, obstacles, 4000);
        if (dist >= 4000 || dist < 20) return null;
        const to = { x: from.x + d.x * dist, y: from.y + d.y * dist };
        const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
        const tight = dist < 600;
        const color = tight ? "#b45309" : "#0f766e";
        return (
          <g key={i}>
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
            <rect x={mid.x - fs * 1.9} y={mid.y - fs * 0.75} width={fs * 3.8} height={fs * 1.5} rx={fs * 0.3} fill="#fff" stroke={color} strokeWidth={0.8} vectorEffect="non-scaling-stroke" />
            <text x={mid.x} y={mid.y + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={600} fill={color}>
              {Math.round(dist)}
            </text>
          </g>
        );
      })}
      <text x={(r.x0 + r.x1) / 2} y={r.y0 - fs * 0.8} textAnchor="middle" fontSize={fs} fill="#0f766e" fontWeight={600}>
        {item.w} × {item.d} mm
      </text>
    </g>
  );
}

function DraftPreview({ tool, draft, cursor, fs }: { tool: "wall" | "room"; draft: Pt[]; cursor: Pt; fs: number }) {
  const pts = [...draft, cursor];
  const last = draft[draft.length - 1];
  const len = Math.hypot(cursor.x - last.x, cursor.y - last.y);
  return (
    <g style={{ pointerEvents: "none" }}>
      {tool === "room" ? (
        <polygon points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="#0f766e" fillOpacity={0.12} stroke="#0f766e" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      ) : (
        <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#0f766e" strokeWidth={3} vectorEffect="non-scaling-stroke" />
      )}
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={fs * 0.4} fill="#0f766e" />
      ))}
      <text x={(cursor.x + last.x) / 2} y={(cursor.y + last.y) / 2 - fs * 0.6} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#0f766e">
        {Math.round(len)} mm
      </text>
    </g>
  );
}

function CalibrateDialog({ measured, onCancel, onApply }: { measured: number; onCancel: () => void; onApply: (mm: number) => void }) {
  const [val, setVal] = useState("");
  return (
    <div className="absolute left-1/2 top-16 z-10 w-80 -translate-x-1/2 rounded-xl border border-black/5 bg-white p-4 shadow-xl">
      <div className="text-sm font-semibold text-stone-900">Set the real length</div>
      <p className="mt-1 text-xs text-stone-500">
        Currently measures {Math.round(measured)} mm. Enter the true length of the line you drew (in mm, e.g. 12575).
      </p>
      <input
        autoFocus
        inputMode="numeric"
        value={val}
        onChange={(e) => setVal(e.target.value.replace(/[^0-9.]/g, ""))}
        onKeyDown={(e) => e.key === "Enter" && parseFloat(val) > 0 && onApply(parseFloat(val))}
        className="mt-3 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-teal-700"
        placeholder="Length in mm"
      />
      <div className="mt-3 flex justify-end gap-2">
        <button onClick={onCancel} className="rounded-lg px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100">
          Cancel
        </button>
        <button
          onClick={() => onApply(parseFloat(val))}
          disabled={!(parseFloat(val) > 0)}
          className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:opacity-40"
          title={parseFloat(val) > 0 ? "" : "Enter the real length in mm"}
        >
          Apply scale
        </button>
      </div>
    </div>
  );
}

function ItemToolbar({ item }: { item: Item }) {
  const c = getCatalog(item.catalogId);
  const st = useStore.getState();
  return (
    <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 rounded-lg border border-black/5 bg-white/95 p-1 text-xs shadow-md backdrop-blur">
      <span className="px-2 font-semibold text-stone-800">{c?.name}</span>
      <span className="h-4 w-px bg-stone-200" />
      <button className="rounded-md px-2 py-1 font-medium text-stone-700 hover:bg-stone-100" onClick={() => st.rotateItem(item.id, -1)} title="Rotate left (Shift+R)">
        <RotateCcw size={13} className="mr-1 inline" />
        Rotate
      </button>
      <button className="rounded-md px-2 py-1 font-medium text-stone-700 hover:bg-stone-100" onClick={() => st.rotateItem(item.id, 1)} title="Rotate right (R)">
        <RotateCw size={13} />
      </button>
      <button className="rounded-md px-2 py-1 font-medium text-stone-700 hover:bg-stone-100" onClick={() => st.duplicateItem(item.id)} title="Duplicate (⌘D)">
        <Copy size={13} className="mr-1 inline" />
        Duplicate
      </button>
      <button className="rounded-md px-2 py-1 font-medium text-red-700 hover:bg-red-50" onClick={() => st.deleteItem(item.id)} title="Delete (⌫)">
        <Trash2 size={13} className="mr-1 inline" />
        Delete
      </button>
    </div>
  );
}


// Non-interactive plan drawing for exports (PNG, PDF report). Same look as the editor.
export function PlanStatic({ plan, design, title }: { plan: Plan; design: Design; title?: string }) {
  const walls = effectiveWalls(plan, design);
  const openings = effectiveOpenings(plan, design);
  const look = resolveLook(design);
  const b = planBounds(plan);
  const pad = 700;
  const vb = { x: b.x0 - pad, y: b.y0 - pad - (title ? 600 : 0), w: b.x1 - b.x0 + pad * 2, h: b.y1 - b.y0 + pad * 2 + (title ? 600 : 0) };
  const mats = new Map<string, Material>();
  for (const r of plan.rooms) {
    const m = roomFloor(design, r);
    if (m) mats.set(m.id, m);
  }
  const items = [...design.items].sort((a, c) => layerOf(a) - layerOf(c));
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} width={vb.w / 8} height={vb.h / 8} style={{ background: "#fbfaf8" }}>
      <defs>
        <pattern id="hatch" width={120} height={120} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={120} stroke="#ffffff" strokeWidth={22} />
        </pattern>
        {[...mats.values()].map((m) => (
          <FloorPattern key={m.id} m={m} />
        ))}
      </defs>
      <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="#fbfaf8" />
      {title && (
        <text x={vb.x + pad * 0.6} y={vb.y + 520} fontSize={300} fontWeight={600} fill="#2b2a27" fontFamily="system-ui, sans-serif">
          {title}
        </text>
      )}
      {plan.rooms.map((r) => {
        const m = roomFloor(design, r);
        return <polygon key={r.id} points={r.poly.map((p) => `${p.x},${p.y}`).join(" ")} fill={m ? `url(#pat-${m.id})` : "#eeeae4"} fillOpacity={r.type === "ledge" ? 0.5 : 1} />;
      })}
      {walls.map((w) => (
        <WallShape key={w.id} w={w} selected={false} />
      ))}
      {openings.map((o) => {
        const w = walls.find((x) => x.id === o.wallId);
        return w ? <OpeningShape key={o.id} w={w} o={o} selected={false} /> : null;
      })}
      {items.map((it) => {
        const c = getCatalog(it.catalogId);
        if (!c) return null;
        const itemLook = it.color ? { ...look, fabric: it.color, cabinet: it.color } : look;
        return (
          <g key={it.id} transform={`translate(${it.x} ${it.y}) rotate(${it.rot})`}>
            <Symbol2D item={it} kind={c.kind} look={itemLook} />
          </g>
        );
      })}
      {plan.rooms.map((r) => {
        const p = labelPoint(r.poly);
        const bb = bboxOf(r.poly);
        const roomW = bb.x1 - bb.x0;
        const fs = Math.min(150, (roomW * 0.86) / (r.name.length * 0.68));
        return (
          <g key={`l-${r.id}`} textAnchor="middle" fontFamily="system-ui, sans-serif">
            <text x={p.x} y={p.y} fontSize={fs} fontWeight={600} fill="#3a3834" stroke="#fbfaf8" strokeWidth={fs * 0.22} paintOrder="stroke">
              {r.name.toUpperCase()}
            </text>
            <text x={p.x} y={p.y + fs * 1.15} fontSize={fs * 0.75} fill="#6b6862" stroke="#fbfaf8" strokeWidth={fs * 0.18} paintOrder="stroke">
              {(polygonArea(r.poly) / 1e6).toFixed(1)} m²
            </text>
          </g>
        );
      })}
      <g transform={`translate(${b.x0} ${b.y1 + pad * 0.55})`} fontFamily="system-ui, sans-serif">
        <line x1={0} y1={0} x2={1000} y2={0} stroke="#2b2a27" strokeWidth={25} />
        <line x1={0} y1={-60} x2={0} y2={60} stroke="#2b2a27" strokeWidth={20} />
        <line x1={1000} y1={-60} x2={1000} y2={60} stroke="#2b2a27" strokeWidth={20} />
        <text x={1100} y={45} fontSize={130} fill="#6b6862">
          1 m
        </text>
      </g>
    </svg>
  );
}
