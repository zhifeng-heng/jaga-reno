"use client";

import { Edges, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  Aperture,
  Box,
  Camera,
  Captions,
  Check,
  Eye,
  Footprints,
  Gauge,
  ImagePlus,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Sparkles,
  Sun,
  Video,
  View,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { getCatalog } from "@/lib/catalog";
import {
  bboxOf,
  distToSegment,
  effectiveOpenings,
  effectiveWalls,
  labelPoint,
  planBounds,
  pointInPolygon,
  pointOnWall,
  polygonArea,
  roomAt,
  wallDir,
  wallLength,
  wallNormal,
} from "@/lib/geometry";
import { resolveLook, roomFloor, roomWallColor, themeOf } from "@/lib/resolve";
import { activeProject, useDesign, useProject, useStore } from "@/lib/store";
import { floorTexture, kelvinToHex, skyBackground, skyEnvironment } from "@/lib/textures";
import type { Design, Look, Material, Opening, Plan, Pt, Room, Wall } from "@/lib/types";
import { Segmented } from "../ui";
import { Effects } from "./Effects";
import { Furniture3D } from "./Furniture3D";
import { wallSlabGeometry } from "./geom";
import { AiPhotoOverlay, useAiPhoto, type AiCapture } from "./AiPhoto";
import { captureDepth, captureImage, photoSize } from "./capture";
import { PathTracer, PHOTO_PRESETS, type PhotoProgress, type PhotoQuality } from "./PathTracer";
import { DWELL, planTour, retimeTour, TourControls, useClearView, type Tour, type TourStop } from "./Tour";
import { lineSeconds, Narrator, silenceAll } from "@/lib/narration";
import { fallbackScript, requestTourScript, tourScriptKey } from "@/lib/tourScript";
import { useUsage } from "@/lib/ai/client";
import type { TourScript } from "@/lib/types";
import { makeStoredSnapshot } from "@/lib/media";

const M = 0.001; // mm → m

type CamReq = { kind: "overview" | "top" | "room"; roomId?: string; n: number };
type PhotoState = PhotoProgress & { run: number; quality: PhotoQuality; startedAt: number; at: number };
type TourState = { data: Tour; playing: boolean; run: number; stop: number; progress: number; recording: boolean };

// Caption burned into the recorded tour video (bottom-left, like a property listing video).
function drawCaption(ctx: CanvasRenderingContext2D, stop: TourStop | null, w: number, h: number) {
  if (!stop) return;
  const k = h / 900;
  const pad = 22 * k;
  ctx.font = `600 ${30 * k}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const tw = ctx.measureText(stop.title).width;
  ctx.font = `400 ${20 * k}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const sw = ctx.measureText(stop.subtitle).width;
  const boxW = Math.max(tw, sw) + pad * 2;
  const boxH = 92 * k;
  const x = 32 * k;
  const y = h - boxH - 32 * k;
  ctx.fillStyle = "rgba(20,20,20,0.62)";
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 14 * k);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${30 * k}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(stop.title, x + pad, y + 40 * k);
  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = `400 ${20 * k}px system-ui, -apple-system, Segoe UI, sans-serif`;
  ctx.fillText(stop.subtitle, x + pad, y + 72 * k);
}



// Speaking speed for a tour speed: follows it, within what still sounds natural.
const speechRate = (speed: number) => Math.min(1.3, Math.max(0.85, speed));

// Subtitle burned into the recorded tour video (bottom centre).
function drawSubtitle(ctx: CanvasRenderingContext2D, text: string | null, w: number, h: number) {
  if (!text) return;
  const k = h / 900;
  ctx.font = `500 ${26 * k}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const maxW = w * 0.7;
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const t = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = word;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  const lh = 36 * k;
  const boxW = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 40 * k;
  const boxH = lines.length * lh + 22 * k;
  const x = (w - boxW) / 2;
  const y = h - boxH - 150 * k;
  ctx.fillStyle = "rgba(15,15,15,0.66)";
  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 12 * k);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  lines.forEach((l, i) => ctx.fillText(l, w / 2, y + 11 * k + lh * (i + 0.75)));
  ctx.textAlign = "start";
}

export default function Scene3D() {
  const project = useProject();
  const design = useDesign();
  const cutaway = useStore((s) => s.cutaway);
  const setCutaway = useStore((s) => s.setCutaway);
  const [cam, setCam] = useState<CamReq>({ kind: "overview", n: 0 });
  const [evening, setEvening] = useState(false);
  const [walk, setWalk] = useState(false);
  const [spin, setSpin] = useState(false);
  const [turn, setTurn] = useState({ n: 0, dir: 1 as 1 | -1 });
  const [toast, setToast] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PhotoState | null>(null);
  const [photoQuality, setPhotoQuality] = useState<PhotoQuality>("standard");
  const [brightness, setBrightness] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [tour, setTour] = useState<TourState | null>(null);
  const tourVoice = useStore((s) => s.tourVoice);
  const tourSubs = useStore((s) => s.tourSubtitles);
  const tourSpeed = useStore((s) => s.tourSpeed);
  const { usage } = useUsage();
  const [subtitle, setSubtitle] = useState<string | null>(null);
  const [script, setScript] = useState<{ state: "template" | "writing" | "ai" | "error"; message?: string }>({ state: "template" });
  const narrator = useRef<Narrator | null>(null);
  const scriptRef = useRef<TourScript | null>(null);
  const subtitleRef = useRef<string | null>(null);
  const subsOnRef = useRef(tourSubs);
  const narrationOnRef = useRef(tourVoice || tourSubs);
  const tourRunRef = useRef(0);
  const glRef = useRef<HTMLCanvasElement | null>(null);
  const three = useRef<(() => ThreeHandles) | null>(null);
  const viewNameRef = useRef("View");
  const rootRef = useRef<HTMLDivElement>(null);
  const caption = useRef<TourStop | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const videoName = useRef("Tour");

  useEffect(() => {
    const onChange = () => setFullscreen(!!rootRef.current && document.fullscreenElement === rootRef.current);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.key.toLowerCase() !== "f" || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (document.fullscreenElement) document.exitFullscreen();
      else rootRef.current?.requestFullscreen().catch(() => {});
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 860));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onPhotoProgress = useCallback((u: PhotoProgress) => setPhoto((p) => (p ? { ...p, ...u, at: Date.now() } : p)), []);
  // What the AI photo starts from: the view as drawn right now, plus its depth map.
  const getCapture = useCallback((): AiCapture | null => {
    const h = three.current?.();
    const p = activeProject(useStore.getState());
    if (!h || !p) return null;
    const canvas = h.gl.domElement;
    const size = photoSize(canvas.width, canvas.height);
    const image = captureImage(canvas, size.w, size.h);
    const depth = captureDepth(h.gl, h.scene, h.camera, size.w, size.h);
    const c = h.camera.position;
    const b = planBounds(p.plan);
    const inside = c.y < p.plan.ceiling * M - 0.02 && c.x > b.x0 * M && c.x < b.x1 * M && c.z > b.y0 * M && c.z < b.y1 * M;
    const room = inside ? roomAt(p.plan.rooms, { x: c.x / M, y: c.z / M }) : undefined;
    return { image, depth, width: size.w, height: size.h, room, isometric: !inside, label: viewNameRef.current };
  }, []);
  const ai = useAiPhoto(getCapture, design, evening);
  const exitWalk = useCallback(() => setWalk(false), []);
  const finishRecording = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    setTour((t) => (t ? { ...t, recording: false } : t));
  }, []);
  const onTourStop = useCallback((stop: number) => setTour((t) => (t ? { ...t, stop } : t)), []);
  const getNarrator = useCallback(() => {
    narrator.current ??= new Narrator(useStore.getState().tourVoice, (s) => {
      subtitleRef.current = s;
      setSubtitle(s);
    });
    narrator.current.rate = speechRate(useStore.getState().tourSpeed);
    return narrator.current;
  }, []);
  // Narration for a stop starts when we arrive and the slow look-around begins.
  const onTourArrive = useCallback(
    (stop: number) => {
      const sc = scriptRef.current;
      if (!sc || !narrationOnRef.current) return;
      const last = stop === sc.lines.length - 1;
      getNarrator().say(`${sc.lines[stop] ?? ""}${last ? ` ${sc.outro}` : ""}`, stop);
    },
    [getNarrator],
  );
  const tourHold = useCallback((stop: number) => {
    const n = narrator.current;
    return !!n && narrationOnRef.current && n.busy && n.stop_ === stop;
  }, []);
  useEffect(() => {
    subsOnRef.current = tourSubs;
    narrationOnRef.current = tourVoice || tourSubs;
    narrator.current?.setVoice(tourVoice);
    if (narrator.current) narrator.current.rate = speechRate(tourSpeed);
    if (!tourVoice && !tourSubs) narrator.current?.stop();
  }, [tourVoice, tourSubs, tourSpeed]);
  useEffect(() => {
    const n = narrator.current;
    if (!tour) {
      n?.stop();
      silenceAll(); // whatever else might still be talking
      return;
    }
    if (!n) return;
    if (tour.playing) n.resume();
    else n.pause();
  }, [tour, tour?.playing]);
  useEffect(() => {
    if (walk) silenceAll();
  }, [walk]);
  useEffect(
    () => () => {
      narrator.current?.stop();
      silenceAll();
    },
    [],
  );
  // Switching to another tab pauses the tour (and its voice) rather than talking to an empty room.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") setTour((t) => (t && t.playing ? { ...t, playing: false } : t));
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);
  const onTourProgress = useCallback((progress: number) => setTour((t) => (t ? { ...t, progress } : t)), []);
  const onTourDone = useCallback(() => {
    setTour((t) => (t ? { ...t, playing: false, progress: 1 } : t));
    finishRecording();
  }, [finishRecording]);
  useEffect(() => {
    caption.current = tour ? tour.data.stops[tour.stop] ?? null : null;
  }, [tour]);
  // A photo of a layout you've since changed is misleading: start it again.
  const photoDesign = useRef<Design | null>(null);
  useEffect(() => {
    if (!photo) {
      photoDesign.current = null;
      return;
    }
    if (photoDesign.current && photoDesign.current !== design) setPhoto((p) => (p ? { ...p, progress: 0, done: false, ready: false, run: p.run + 1, startedAt: Date.now(), at: Date.now() } : p));
    photoDesign.current = design ?? null;
  }, [design, photo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      setTour((cur) => {
        if (cur) finishRecording();
        return null;
      });
      setPhoto(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finishRecording]);
  useEffect(() => () => finishRecording(), [finishRecording]);

  const rooms = (project?.plan.rooms ?? []).filter((r) => r.type !== "ledge");
  const baseName = tour ? tour.data.stops[tour.stop]?.title ?? "Tour" : walk ? "Walkthrough" : cam.kind === "room" ? rooms.find((r) => r.id === cam.roomId)?.name ?? "View" : cam.kind === "top" ? "Top view" : "Overview";
  const viewName = photo ? `${baseName} (photo)` : baseName;
  useEffect(() => {
    viewNameRef.current = viewName;
  }, [viewName]);

  if (!project || !design) return null;
  const photoDone = !!photo?.done;
  // Time left, extrapolated from how fast the image has been cleaning up so far.
  const photoEta = photo && photo.ready && !photo.done && photo.progress > 0.08 ? ((photo.at - photo.startedAt) / 1000) * ((1 - photo.progress) / photo.progress) : null;

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };
  const download = () => {
    const url = glRef.current?.toDataURL("image/png");
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.name} - ${design.name} - ${viewName}.png`;
    a.click();
  };
  const addToReport = async () => {
    const url = glRef.current?.toDataURL("image/jpeg", 0.9);
    if (!url) return;
    useStore.getState().addSnapshot(await makeStoredSnapshot(design.id, viewName, url));
    const n = (useStore.getState().projects.find((p) => p.id === project.id)?.snapshots ?? []).filter((x) => x.designId === design.id).length;
    flash(`Added “${viewName}” to the design report (${n} view${n === 1 ? "" : "s"})`);
  };
  const stopTour = () => {
    finishRecording();
    setTour(null);
  };
  const go = (c: Omit<CamReq, "n">) => {
    setWalk(false);
    setPhoto(null);
    stopTour();
    setCam({ ...c, n: cam.n + 1 });
  };
  const startPhoto = (quality = photoQuality) => {
    useStore.getState().select(null);
    setWalk(false);
    setSpin(false);
    stopTour();
    setPhotoQuality(quality);
    const now = Date.now();
    setPhoto({ progress: 0, done: false, ready: false, run: (photo?.run ?? 0) + 1, quality, startedAt: now, at: now });
  };

  // Records the canvas (with the room caption drawn on) while the tour plays, then downloads it.
  const startRecording = () => {
    const src = glRef.current;
    if (!src || typeof MediaRecorder === "undefined") {
      flash("This browser can't record video");
      return false;
    }
    const scale = Math.min(1, 1920 / src.width);
    const out = document.createElement("canvas");
    out.width = Math.round((src.width * scale) / 2) * 2;
    out.height = Math.round((src.height * scale) / 2) * 2;
    const ctx = out.getContext("2d");
    if (!ctx) return false;
    let raf = 0;
    const draw = () => {
      ctx.drawImage(src, 0, 0, out.width, out.height);
      drawCaption(ctx, caption.current, out.width, out.height);
      if (subsOnRef.current) drawSubtitle(ctx, subtitleRef.current, out.width, out.height);
      raf = requestAnimationFrame(draw);
    };
    draw();
    const type = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(out.captureStream(30), { mimeType: type, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      cancelAnimationFrame(raf);
      const blob = new Blob(chunks, { type: rec.mimeType });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${videoName.current}.${rec.mimeType.includes("mp4") ? "mp4" : "webm"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
    rec.start(1000);
    recorder.current = rec;
    return true;
  };
  const startTour = (record = false) => {
    const base = planTour(project.plan, design);
    if (!base) {
      flash("Couldn't find a walking route through this layout");
      return;
    }
    // Narration: the AI-written script if this design has one for these stops, else the free template.
    const key = tourScriptKey(base);
    const cached = design.tourScript?.key === key ? design.tourScript : null;
    const sc = cached ?? fallbackScript(project, design, base);
    scriptRef.current = sc;
    const narrate = tourVoice || tourSubs;
    const lineOf = (i: number) => `${sc.lines[i] ?? ""}${i === sc.lines.length - 1 ? ` ${sc.outro}` : ""}`;
    // Long enough at each stop for its narration (the tour also waits if the voice runs slower).
    const data = retimeTour(base, (i) => {
      const kind = base.stops[i]?.kind ?? "room";
      // Timeline seconds: real speaking time stretched by the tour speed.
      return narrate ? Math.max(DWELL[kind], (lineSeconds(lineOf(i)) / speechRate(tourSpeed)) * tourSpeed + 1) : DWELL[kind];
    });
    narrator.current?.stop();
    const run = (tour?.run ?? 0) + 1;
    tourRunRef.current = run;
    setScript({ state: cached?.ai ? "ai" : "template" });
    if (narrate && !cached?.ai && usage?.keyConfigured) {
      // First tour of this design: have the AI write a script that refers back to the owner's brief.
      setScript({ state: "writing" });
      const forDesign = design;
      requestTourScript(project, forDesign, base)
        .then(({ script: written }) => {
          useStore.getState().setTourScript(forDesign.id, written);
          if (tourRunRef.current === run) scriptRef.current = written; // stops not yet reached use it
          setScript({ state: "ai" });
        })
        .catch((e) => setScript({ state: "error", message: e instanceof Error ? e.message : String(e) }));
    }
    finishRecording();
    useStore.getState().select(null);
    setWalk(false);
    setSpin(false);
    setPhoto(null);
    videoName.current = `${project.name} - ${design.name} - tour`;
    const recording = record && startRecording();
    setTour({ data, playing: true, run, stop: 0, progress: 0, recording: !!recording });
  };
  const rewriteScript = () => {
    const base = tour?.data;
    if (!base) return;
    setScript({ state: "writing" });
    const run = tourRunRef.current;
    requestTourScript(project, design, base)
      .then(({ script: written }) => {
        useStore.getState().setTourScript(design.id, written);
        if (tourRunRef.current === run) scriptRef.current = written;
        setScript({ state: "ai" });
      })
      .catch((e) => setScript({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  };
  // Scene changes while rendering start the photo again.
  const restartPhoto = () => photo && startPhoto(photo.quality);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else rootRef.current?.requestFullscreen().catch(() => {});
  };

  return (
    <div ref={rootRef} id="scene-3d" className="relative h-full w-full bg-[#eceae6]">
      <Canvas
        frameloop={walk || spin || (photo && !photo.done) || tour?.playing ? "always" : "demand"}
        shadows="percentage"
        dpr={walk || tour ? 1 : [1, 1.5]}
        gl={{ preserveDrawingBuffer: true, antialias: false }}
        camera={{ fov: 38, near: 0.05, far: 400, position: [6, 14, 18] }}
        onCreated={({ gl }) => {
          glRef.current = gl.domElement;
          gl.toneMapping = THREE.NeutralToneMapping;
          gl.toneMappingExposure = 1;
        }}
        onPointerMissed={() => !walk && !photo && !tour && useStore.getState().select(null)}
      >
        <Bridge handlesRef={three} />
        <SceneContent
          plan={project.plan}
          design={design}
          cutaway={cutaway}
          evening={evening}
          cam={cam}
          walk={walk}
          spin={spin}
          turn={turn}
          onExitWalk={exitWalk}
          photoRun={photo?.run ?? null}
          photoQuality={photo?.quality ?? photoQuality}
          brightness={brightness}
          onPhotoProgress={onPhotoProgress}
          tour={tour?.data ?? null}
          tourPlaying={!!tour?.playing}
          tourSpeed={tourSpeed}
          tourRun={tour?.run ?? 0}
          onTourStop={onTourStop}
          onTourArrive={onTourArrive}
          tourHold={tourHold}
          onTourProgress={onTourProgress}
          onTourDone={onTourDone}
        />
      </Canvas>

      <CompactCtx.Provider value={compact}>
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-black/5 bg-white/90 p-1 shadow-sm backdrop-blur">
          <ToolBtn active={!walk && !tour && cam.kind === "overview"} onClick={() => go({ kind: "overview" })} icon={<Box size={14} />}>
            Overview
          </ToolBtn>
          <ToolBtn active={!walk && !tour && cam.kind === "top"} onClick={() => go({ kind: "top" })} icon={<View size={14} />}>
            Top
          </ToolBtn>
          <div className="relative flex items-center">
            <Eye size={14} className="pointer-events-none absolute left-2 text-stone-500" />
            <select
              aria-label="Eye-level view of a room"
              className="h-7 appearance-none rounded-md bg-transparent pl-7 pr-2 text-xs font-medium text-stone-700 outline-none hover:bg-stone-100"
              value={!walk && !tour && cam.kind === "room" ? cam.roomId : ""}
              onChange={(e) => e.target.value && go({ kind: "room", roomId: e.target.value })}
            >
              <option value="">{compact ? "Room…" : "Eye-level view…"}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <span className="mx-0.5 h-4 w-px bg-stone-200" />
          <ToolBtn
            active={walk}
            onClick={() => {
              useStore.getState().select(null);
              setSpin(false);
              setPhoto(null);
              stopTour();
              setWalk(!walk);
            }}
            icon={<Footprints size={14} />}
            title="Walk through at eye level (W A S D / arrow keys, drag to look)"
          >
            Walk
          </ToolBtn>
          <ToolBtn
            active={!!tour}
            onClick={() => (tour ? stopTour() : startTour())}
            icon={<Play size={14} />}
            title="Guided tour: in through the main door, then every room, like a viewing with an agent"
          >
            Tour
          </ToolBtn>
          <ToolBtn onClick={() => setTurn({ n: turn.n + 1, dir: 1 })} icon={<RotateCcw size={14} />} title="Rotate view 90°" disabled={walk || !!photo || !!tour} />
          <ToolBtn onClick={() => setTurn({ n: turn.n + 1, dir: -1 })} icon={<RotateCw size={14} />} title="Rotate view 90°" disabled={walk || !!photo || !!tour} />
          <ToolBtn active={spin} onClick={() => setSpin(!spin)} icon={<Rotate3d size={14} />} title="Slowly spin around the flat" disabled={walk || !!photo || !!tour}>
            Spin
          </ToolBtn>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-black/5 bg-white/90 p-1 shadow-sm backdrop-blur">
          <ToolBtn
            active={cutaway}
            onClick={() => {
              setCutaway(!cutaway);
              restartPhoto();
            }}
            title="Lower the walls to see into rooms"
          >
            Cutaway
          </ToolBtn>
          <ToolBtn
            active={evening}
            onClick={() => {
              setEvening(!evening);
              restartPhoto();
            }}
            icon={evening ? <Moon size={14} /> : <Sun size={14} />}
            title="Switch between daylight and evening lighting"
          >
            {evening ? "Evening" : "Daylight"}
          </ToolBtn>
          <span className="mx-0.5 h-4 w-px bg-stone-200" />
          <ToolBtn
            active={!!photo}
            onClick={() => (photo ? setPhoto(null) : startPhoto())}
            icon={<Aperture size={14} />}
            title="Render this view with real light bounces (Draft about 25 s, Standard 1–2 min)"
          >
            Photo
          </ToolBtn>
          <ToolBtn
            onClick={() => ai.start()}
            icon={<Wand2 size={14} />}
            title="Repaint this view as a photo-real impression with an AI image model running on this Mac (free, 2–3 minutes)"
            disabled={walk || !!tour}
          >
            AI photo
          </ToolBtn>
          <ToolBtn onClick={addToReport} icon={<ImagePlus size={14} />} title="Add this view to the downloadable design report" />
          <ToolBtn onClick={download} icon={<Camera size={14} />} title="Download this view as PNG" />
          <ToolBtn
            onClick={toggleFullscreen}
            icon={fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            title={fullscreen ? "Exit full screen (F or Esc)" : "Full screen (F)"}
          />
        </div>
      </div>
      </CompactCtx.Provider>
      {ai.state && (
        <AiPhotoOverlay
          state={ai.state}
          onClose={ai.close}
          onRepaint={ai.repaint}
          onShowOriginal={ai.setShowOriginal}
          onDownload={() => {
            const img = ai.state?.result?.image;
            if (!img) return;
            const a = document.createElement("a");
            a.href = img;
            a.download = `${project.name} - ${design.name} - ${ai.state?.capture.label} (AI photo).jpg`;
            a.click();
          }}
          onAddToReport={() => {
            const img = ai.state?.result?.image;
            if (!img) return;
            void makeStoredSnapshot(design.id, `${ai.state?.capture.label} (AI photo)`, img).then((snap) => useStore.getState().addSnapshot(snap));
            flash("Added the AI photo to the design report");
          }}
        />
      )}
      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-lg bg-stone-900/90 px-3 py-1.5 text-xs text-white shadow">{toast}</div>
      )}

      {tour && tour.data.stops[tour.stop] && (
        <div key={tour.stop} className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2 rounded-xl bg-stone-900/70 px-4 py-2 text-center text-white shadow-lg backdrop-blur">
          <div className="text-sm font-semibold">{tour.data.stops[tour.stop].title}</div>
          <div className="text-xs text-white/80">{tour.data.stops[tour.stop].subtitle}</div>
        </div>
      )}

      {tour && !photo && tourSubs && subtitle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[150px] flex justify-center px-4">
          <p className="max-w-[min(720px,100%)] rounded-xl bg-stone-950/70 px-4 py-2 text-center text-[15px] leading-snug text-white shadow-lg backdrop-blur-sm">{subtitle}</p>
        </div>
      )}
      {tour && !photo ? (
        <div className="absolute bottom-3 left-1/2 flex w-[min(560px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2 rounded-xl border border-black/5 bg-white/95 p-3 shadow-lg backdrop-blur">
          <div className="flex items-center gap-2 text-xs font-medium text-stone-800">
            {tour.recording && <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />}
            <span>{tour.recording ? "Recording the tour…" : tour.progress >= 1 ? "Tour finished" : `Guided tour · ${tour.stop + 1} of ${tour.data.stops.length}`}</span>
            <span className="ml-auto truncate font-normal text-stone-500">
              {tour.recording
                ? tourVoice
                  ? "Downloads at the end · the voice isn't recorded, subtitles are"
                  : "The video downloads when the tour ends"
                : script.state === "writing"
                  ? "Writing your tour script with AI…"
                  : script.state === "ai"
                    ? "Script written for your brief"
                    : script.state === "error"
                      ? "Using the basic script"
                      : `${Math.round(tour.data.duration)} s walk-through`}
            </span>
          </div>
          <div className="relative h-1 rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-800" style={{ width: `${tour.progress * 100}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => (tour.progress >= 1 ? startTour() : setTour({ ...tour, playing: !tour.playing }))}
              disabled={tour.recording}
              className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              {tour.playing ? <Pause size={13} /> : <Play size={13} />} {tour.playing ? "Pause" : tour.progress >= 1 ? "Replay" : "Resume"}
            </button>
            <button onClick={() => startTour()} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
              <RotateCcw size={13} /> Restart
            </button>
            <label className="flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100" title="Tour speed">
              <Gauge size={13} />
              <select
                aria-label="Tour speed"
                value={tourSpeed}
                onChange={(e) => useStore.getState().setTourNarration({ speed: Number(e.target.value) })}
                className="cursor-pointer bg-transparent outline-none"
              >
                {[0.75, 1, 1.25, 1.5].map((v) => (
                  <option key={v} value={v}>
                    {v === 1 ? "1× speed" : `${v}×`}
                  </option>
                ))}
              </select>
            </label>
            <span className="mx-0.5 h-4 w-px bg-stone-200" />
            <button
              onClick={() => useStore.getState().setTourNarration({ voice: !tourVoice })}
              aria-pressed={tourVoice}
              title={Narrator.canSpeak ? "Voice-over on or off" : "This browser can't speak; subtitles still work"}
              disabled={!Narrator.canSpeak}
              className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium disabled:opacity-40 ${tourVoice ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"}`}
            >
              {tourVoice ? <Volume2 size={13} /> : <VolumeX size={13} />} Voice
            </button>
            <button
              onClick={() => useStore.getState().setTourNarration({ subtitles: !tourSubs })}
              aria-pressed={tourSubs}
              title="Subtitles on or off"
              className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium ${tourSubs ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"}`}
            >
              <Captions size={13} /> Subtitles
            </button>
            {usage?.keyConfigured && (tourVoice || tourSubs) && script.state !== "writing" && (
              <button
                onClick={rewriteScript}
                title={script.state === "ai" ? "Write a fresh script with AI (about $0.05)" : "Write a script with AI that refers to your brief (about $0.05)"}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-stone-500 hover:bg-stone-100 hover:text-stone-800"
              >
                <Sparkles size={13} className="text-amber-500" /> {script.state === "ai" ? "Rewrite" : "AI script"}
              </button>
            )}
            <div className="ml-auto flex items-center gap-1">
              <button
                onClick={() => (tour.recording ? finishRecording() : startTour(true))}
                className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100"
                title="Play the tour from the start and save it as a video file"
              >
                <Video size={13} /> {tour.recording ? "Stop & save video" : "Record video"}
              </button>
              <button onClick={stopTour} className="flex h-7 items-center rounded-md bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-700">
                Done
              </button>
            </div>
          </div>
        </div>
      ) : photo ? (
        <div className="absolute bottom-3 left-1/2 flex w-[min(560px,calc(100%-24px))] -translate-x-1/2 flex-col gap-2 rounded-xl border border-black/5 bg-white/95 p-3 shadow-lg backdrop-blur">
          <div className="flex items-center gap-2 text-xs font-medium text-stone-800">
            {photoDone ? <Check size={14} className="text-teal-700" /> : <Loader2 size={14} className="animate-spin text-stone-500" />}
            <span>{!photo.ready ? "Preparing the scene…" : photoDone ? "Photo ready" : `Rendering photo… ${Math.round(photo.progress * 100)}%`}</span>
            <span className="ml-auto font-normal text-stone-500">
              {photoDone
                ? "Download it or add it to your report"
                : photoEta !== null
                  ? `about ${photoEta < 60 ? `${Math.max(5, Math.round(photoEta / 5) * 5)} s` : `${Math.round(photoEta / 60)} min`} left · keep still`
                  : "Keep still: it gets sharper as it goes"}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-stone-800 transition-[width] duration-700" style={{ width: `${photo.progress * 100}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-2" title={PHOTO_PRESETS[photo.quality].hint}>
              <span className="text-xs text-stone-600">Quality</span>
              <Segmented
                size="sm"
                value={photo.quality}
                onChange={(q) => q !== photo.quality && startPhoto(q)}
                options={(Object.keys(PHOTO_PRESETS) as PhotoQuality[]).map((q) => ({ value: q, label: PHOTO_PRESETS[q].label, title: PHOTO_PRESETS[q].hint }))}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-stone-600">
              <Sun size={13} />
              Brightness
              <input type="range" min={0.5} max={2} step={0.05} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="w-28 accent-stone-800" />
            </label>
            <div className="ml-auto flex items-center gap-1">
              <button onClick={download} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
                <Camera size={13} /> Download
              </button>
              <button onClick={() => ai.start()} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100" title="Repaint this photo as a photo-real impression">
                <Wand2 size={13} /> AI photo
              </button>
              <button onClick={addToReport} className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-100">
                <ImagePlus size={13} /> Add to report
              </button>
              <button onClick={() => setPhoto(null)} className="flex h-7 items-center rounded-md bg-stone-900 px-3 text-xs font-medium text-white hover:bg-stone-700">
                Done
              </button>
            </div>
          </div>
        </div>
      ) : compact ? null : (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-white/85 px-2 py-1 text-[11px] text-stone-600 backdrop-blur">
          {walk
            ? "Walking · W A S D or arrow keys to move · drag to look around · Shift to go faster · Esc to stop"
            : "Drag to orbit · Right-drag or Shift-drag to pan · Scroll to zoom · Click furniture to inspect · F for full screen"}
        </div>
      )}
    </div>
  );
}

// Narrow 3D pane: buttons show icons only (titles keep the names as tooltips).
const CompactCtx = createContext(false);

function ToolBtn({
  active,
  onClick,
  icon,
  children,
  title,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  title?: string;
  disabled?: boolean;
}) {
  const compact = useContext(CompactCtx);
  return (
    <button
      title={title ?? (typeof children === "string" ? children : undefined)}
      aria-label={compact && typeof children === "string" ? children : undefined}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium transition disabled:opacity-30 ${
        active ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
      }`}
    >
      {icon}
      {(!compact || !icon) && children}
    </button>
  );
}

// ---------------------------------------------------------------- scene

type ThreeHandles = { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera };

// Lets the toolbar (outside the Canvas) reach the renderer, scene and camera for captures.
function Bridge({ handlesRef }: { handlesRef: React.MutableRefObject<(() => ThreeHandles) | null> }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    handlesRef.current = () => {
      const s = get();
      return { gl: s.gl, scene: s.scene, camera: s.camera };
    };
    return () => {
      handlesRef.current = null;
    };
  }, [get, handlesRef]);
  return null;
}

// Which side of a window's wall is indoors: +1 / -1 along the wall normal, 0 if unclear.
function indoorSide(plan: Plan, w: Wall, o: Opening): 1 | -1 | 0 {
  const n = wallNormal(w);
  const c = pointOnWall(w, o.offset);
  const probe = (s: number) => roomAt(plan.rooms, { x: c.x + n.x * s * (w.thickness / 2 + 300), y: c.y + n.y * s * (w.thickness / 2 + 300) });
  const indoor = (r: Room | undefined) => !!r && r.type !== "ledge";
  const plus = indoor(probe(1));
  const minus = indoor(probe(-1));
  return plus && !minus ? 1 : minus && !plus ? -1 : 0;
}

// Which way most window glass faces (plan coordinates), so sunlight comes in through the windows.
function windowFacing(plan: Plan, walls: Wall[], openings: Opening[]): Pt {
  let x = 0;
  let y = 0;
  for (const o of openings) {
    if (o.type !== "window") continue;
    const w = walls.find((k) => k.id === o.wallId);
    if (!w) continue;
    const n = wallNormal(w);
    const s = -indoorSide(plan, w, o);
    x += n.x * s * o.width;
    y += n.y * s * o.width;
  }
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x: 0.45, y: 0.9 };
}

const SceneContent = memo(function SceneContent({
  plan,
  design,
  cutaway,
  evening,
  cam,
  walk,
  spin,
  turn,
  onExitWalk,
  photoRun,
  photoQuality,
  brightness,
  onPhotoProgress,
  tour,
  tourPlaying,
  tourRun,
  tourSpeed,
  onTourStop,
  onTourArrive,
  tourHold,
  onTourProgress,
  onTourDone,
}: {
  plan: Plan;
  design: Design;
  cutaway: boolean;
  evening: boolean;
  cam: CamReq;
  walk: boolean;
  spin: boolean;
  turn: { n: number; dir: 1 | -1 };
  onExitWalk: () => void;
  photoRun: number | null;
  photoQuality: PhotoQuality;
  brightness: number;
  onPhotoProgress: (p: PhotoProgress) => void;
  tour: Tour | null;
  tourPlaying: boolean;
  tourRun: number;
  tourSpeed: number;
  onTourStop: (stop: number) => void;
  onTourArrive: (stop: number) => void;
  tourHold: (stop: number) => boolean;
  onTourProgress: (t: number) => void;
  onTourDone: () => void;
}) {
  const photo = photoRun !== null;
  const getThree = useThree((s) => s.get);
  const b = useMemo(() => planBounds(plan), [plan]);
  const center = useMemo(() => new THREE.Vector3(((b.x0 + b.x1) / 2) * M, 0, ((b.y0 + b.y1) / 2) * M), [b]);
  const span = Math.max(b.x1 - b.x0, b.y1 - b.y0) * M || 10;
  const walls = useMemo(() => effectiveWalls(plan, design), [plan, design]);
  const openings = useMemo(() => effectiveOpenings(plan, design), [plan, design]);
  const look = useMemo(() => resolveLook(design), [design]);
  const theme = themeOf(design);
  const ceilingH = plan.ceiling;
  const wallH = cutaway ? 1100 : ceilingH;
  const lightColor = kelvinToHex(theme.lightTempK);
  const sunRef = useRef<THREE.DirectionalLight>(null);

  // Inside the flat (below the ceiling): show the ceiling, the view out of the windows and low sun.
  const [inside, setInside] = useState(false);
  const insideRef = useRef(false);
  useFrame(({ camera }) => {
    const p = camera.position;
    const now = p.y < ceilingH * M - 0.02 && p.x > b.x0 * M && p.x < b.x1 * M && p.z > b.y0 * M && p.z < b.y1 * M;
    if (now !== insideRef.current) {
      insideRef.current = now;
      setInside(now);
    }
  });
  const interior = inside && !cutaway;

  const facing = useMemo(() => windowFacing(plan, walls, openings), [plan, walls, openings]);
  const sunDir = useMemo(() => {
    // Afternoon sun: swing 35° off the window normal and come in low when we're inside.
    const az = Math.atan2(facing.y, facing.x) + 0.6;
    const el = interior ? 0.5 : 0.95;
    return new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
  }, [facing, interior]);

  useEffect(() => {
    const { scene } = getThree();
    scene.environment = skyEnvironment(evening);
    scene.environmentIntensity = evening ? (photo ? 0.25 : 0.12) : photo ? 1.6 : interior ? 1.0 : 1.05;
    scene.background = interior ? skyBackground(evening) : new THREE.Color(evening ? "#1d2228" : "#eceae6");
    scene.backgroundIntensity = 1;
  }, [getThree, evening, interior, photo]);

  useEffect(() => {
    getThree().gl.toneMappingExposure = photo ? brightness * (evening ? 1.6 : 2.1) : 1;
  }, [getThree, photo, brightness, evening]);

  useEffect(() => {
    if (sunRef.current) {
      sunRef.current.target.position.copy(center);
      sunRef.current.target.updateMatrixWorld();
    }
  }, [center]);

  const sunPos = center.clone().addScaledVector(sunDir, span * 1.2);

  return (
    <>
      <CameraRig cam={cam} plan={plan} center={center} span={span} walk={walk || !!tour} spin={spin} turn={turn} locked={photo} />
      {walk && <WalkControls plan={plan} onExit={onExitWalk} />}
      {tour && (
        <TourControls
          tour={tour}
          playing={tourPlaying}
          speed={tourSpeed}
          run={tourRun}
          onStop={onTourStop}
          onArrive={onTourArrive}
          hold={tourHold}
          onProgress={onTourProgress}
          onDone={onTourDone}
        />
      )}
      {photo ? <PathTracer key={photoRun} quality={photoQuality} lightsOn={evening} onProgress={onPhotoProgress} /> : null}
      <Effects enabled={!photo} />
      {photo && !evening && !cutaway && <WindowPortals plan={plan} walls={walls} openings={openings} ceilingH={ceilingH} />}

      <hemisphereLight args={["#e3ecf7", "#cfc5b4", evening ? 0.05 : interior ? 0.55 : 0.45]} />
      <directionalLight
        ref={sunRef}
        castShadow
        position={sunPos.toArray()}
        intensity={evening ? 0 : interior ? 3.4 : 2.8}
        color="#fff3e0"
        shadow-mapSize={[2048, 2048]}
        shadow-radius={3}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
        shadow-camera-left={-span * 0.75}
        shadow-camera-right={span * 0.75}
        shadow-camera-top={span * 0.75}
        shadow-camera-bottom={-span * 0.75}
        shadow-camera-near={0.5}
        shadow-camera-far={span * 4}
      />

      {evening &&
        plan.rooms
          .filter((r) => r.type !== "ledge" && r.type !== "shelter")
          .map((r) => {
            const p = labelPoint(r.poly);
            return (
              <pointLight
                key={r.id}
                position={[p.x * M, (ceilingH - 250) * M, p.y * M]}
                intensity={photo ? 4 : 2.8}
                distance={7}
                decay={1.6}
                color={lightColor}
              />
            );
          })}

      {/* Outside: a studio floor to cast shadows on. Inside: only the slab under the flat, so the view
          out of the windows isn't a grey plane. */}
      <mesh rotation-x={-Math.PI / 2} position={[center.x, -0.012, center.z]} receiveShadow>
        {interior ? <planeGeometry args={[(b.x1 - b.x0) * M + 0.4, (b.y1 - b.y0) * M + 0.4]} /> : <planeGeometry args={[span * 4, span * 4]} />}
        <meshStandardMaterial color={interior ? "#b9b4ab" : evening ? "#2a2f35" : "#e3e0da"} roughness={1} />
      </mesh>

      {plan.rooms.map((r) => (
        <RoomFloor key={r.id} room={r} design={design} />
      ))}

      {interior && <Ceilings rooms={plan.rooms} height={ceilingH} color={look.ceiling ?? "#f6f4f0"} evening={evening} lightColor={lightColor} />}

      {walls.map((w) => (
        <WallMesh
          key={w.id}
          wall={w}
          openings={openings.filter((o) => o.wallId === w.id)}
          rooms={plan.rooms}
          design={design}
          height={wallH}
          look={look}
        />
      ))}

      {design.items.map((it) => (
        <ItemNode key={it.id} id={it.id} design={design} look={look} ceilingM={ceilingH * M} />
      ))}
    </>
  );
});

function CameraRig({
  cam,
  plan,
  center,
  walk,
  spin,
  turn,
  locked,
}: {
  cam: CamReq;
  plan: Plan;
  center: THREE.Vector3;
  span: number;
  walk: boolean;
  spin: boolean;
  turn: { n: number; dir: 1 | -1 };
  locked: boolean;
}) {
  const size = useThree((st) => st.size);
  const invalidate = useThree((st) => st.invalidate);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; fov: number } | null>(null);
  const sizeKey = `${Math.round(size.width / 50)}x${Math.round(size.height / 50)}`;
  const bounds = planBounds(plan);
  const boundsKey = [bounds.x0, bounds.y0, bounds.x1, bounds.y1].map((v) => Math.round(v / 500)).join(",");

  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const b = planBounds(plan);
    const w = (b.x1 - b.x0) * M;
    const d = (b.y1 - b.y0) * M;
    const fitDist = (fov: number, pad: number) => {
      const vf = (fov * Math.PI) / 180;
      const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
      return Math.max(w / (2 * Math.tan(hf / 2)), d / (2 * Math.tan(vf / 2))) * pad;
    };
    if (cam.kind === "top") {
      goal.current = { pos: new THREE.Vector3(center.x, fitDist(38, 1.08) + 2.6, center.z + 0.01), target: center.clone(), fov: 38 };
    } else if (cam.kind === "room" && cam.roomId) {
      const room = plan.rooms.find((r) => r.id === cam.roomId);
      if (!room) return;
      const view = eyeLevelView(room.poly);
      goal.current = {
        pos: new THREE.Vector3(view.from.x * M, 1.55, view.from.y * M),
        target: new THREE.Vector3(view.to.x * M, 1.05, view.to.y * M),
        fov: 64,
      };
    } else {
      const dir = new THREE.Vector3(-0.22, 0.95, 0.85).normalize();
      goal.current = { pos: center.clone().addScaledVector(dir, fitDist(38, 1.1) + 2), target: center.clone(), fov: 38 };
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam, boundsKey, sizeKey]);

  // Rotate the view 90° around the current target.
  const pendingTurn = useRef(0);
  useEffect(() => {
    if (turn.n) pendingTurn.current = turn.dir;
    invalidate();
  }, [turn, invalidate]);
  // After walking, re-aim orbit controls at whatever the camera is looking at.
  const resync = useRef(false);
  useEffect(() => {
    if (!walk) resync.current = true;
    invalidate();
  }, [walk, invalidate]);

  useFrame((state, dt) => {
    const ctl = state.controls as unknown as OrbitControlsImpl | null;
    if (!ctl) return;
    if (resync.current) {
      resync.current = false;
      const fwd = new THREE.Vector3();
      state.camera.getWorldDirection(fwd);
      if (state.camera.position.y < 2.5) ctl.target.copy(state.camera.position).addScaledVector(fwd, 2.5);
      ctl.update();
    }
    if (pendingTurn.current) {
      const off = state.camera.position.clone().sub(ctl.target);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.PI / 2) * pendingTurn.current);
      goal.current = { pos: ctl.target.clone().add(off), target: ctl.target.clone(), fov: (state.camera as THREE.PerspectiveCamera).fov };
      pendingTurn.current = 0;
    }
    const g = goal.current;
    if (!g || walk) return;
    state.invalidate(); // keep frames coming until the camera settles (the canvas renders on demand)
    const cam = state.camera as THREE.PerspectiveCamera;
    const k = 1 - Math.pow(0.0015, Math.min(dt, 0.1));
    cam.position.lerp(g.pos, k);
    ctl.target.lerp(g.target, k);
    cam.fov += (g.fov - cam.fov) * k;
    cam.updateProjectionMatrix();
    ctl.update();
    if (cam.position.distanceTo(g.pos) < 0.01 && ctl.target.distanceTo(g.target) < 0.01) goal.current = null;
  });

  return (
    <OrbitControls
      makeDefault
      enabled={!walk && !locked}
      autoRotate={spin && !walk && !locked}
      autoRotateSpeed={0.9}
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={Math.PI / 2 - 0.02}
      minDistance={0.3}
      maxDistance={80}
      onStart={() => (goal.current = null)}
    />
  );
}

// Stand in an inside corner of the room, facing the direction that sees the most floor.
function eyeLevelView(poly: Pt[]): { from: Pt; to: Pt } {
  const centre = labelPoint(poly);
  const rayLength = (o: Pt, a: number) => {
    let d = 0;
    while (d < 12000) {
      const p = { x: o.x + Math.cos(a) * (d + 100), y: o.y + Math.sin(a) * (d + 100) };
      if (!pointInPolygon(p, poly)) break;
      d += 100;
    }
    return d;
  };
  let best = { score: -1, from: centre, angle: 0 };
  for (const v of poly) {
    const dx = centre.x - v.x;
    const dy = centre.y - v.y;
    const len = Math.hypot(dx, dy) || 1;
    const c = { x: v.x + (dx / len) * 420, y: v.y + (dy / len) * 420 };
    if (!pointInPolygon(c, poly)) continue;
    const base = Math.atan2(dy, dx);
    // Fan of rays across a ~70° field of view; total visible depth is the score.
    for (let turn = -0.6; turn <= 0.6; turn += 0.3) {
      let score = 0;
      for (let k = -5; k <= 5; k++) score += rayLength(c, base + turn + k * 0.12);
      if (score > best.score) best = { score, from: c, angle: base + turn };
    }
  }
  const from = best.from;
  return { from, to: { x: from.x + Math.cos(best.angle) * 3000, y: from.y + Math.sin(best.angle) * 3000 } };
}

// First-person walkthrough: drag to look, W A S D / arrows to move, at standing eye height.
function WalkControls({ plan, onExit }: { plan: Plan; onExit: () => void }) {
  const gl = useThree((st) => st.gl);
  useClearView(true);
  const keys = useRef(new Set<string>());
  const look = useRef<{ yaw: number; pitch: number } | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const start = useRef<{ from: Pt; to: Pt } | null>(null);

  useEffect(() => {
    const living = [...plan.rooms].sort((a, b) => polygonArea(b.poly) - polygonArea(a.poly))[0];
    start.current = living ? eyeLevelView(living.poly) : null;
    const el = gl.domElement;
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === "Escape") return onExit();
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        keys.current.add(k);
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const pd = (e: PointerEvent) => {
      drag.current = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const pm = (e: PointerEvent) => {
      if (!drag.current || !look.current) return;
      look.current.yaw -= (e.clientX - drag.current.x) * 0.0045;
      look.current.pitch = Math.max(-1.1, Math.min(1.1, look.current.pitch - (e.clientY - drag.current.y) * 0.0035));
      drag.current = { x: e.clientX, y: e.clientY };
    };
    const pu = () => (drag.current = null);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    el.addEventListener("pointerdown", pd);
    el.addEventListener("pointermove", pm);
    el.addEventListener("pointerup", pu);
    const held = keys.current;
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      el.removeEventListener("pointerdown", pd);
      el.removeEventListener("pointermove", pm);
      el.removeEventListener("pointerup", pu);
      held.clear();
    };
  }, [gl, plan, onExit]);

  useFrame((state, dt) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    if (!look.current) {
      // Enter at eye level: keep the spot if already inside, otherwise start in the biggest room.
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      if (cam.position.y > 2.2 && start.current) {
        const { from, to } = start.current;
        cam.position.set(from.x * M, 1.55, from.y * M);
        fwd.set((to.x - from.x) * M, 0, (to.y - from.y) * M);
      }
      look.current = { yaw: Math.atan2(-fwd.x, -fwd.z), pitch: 0 };
      cam.fov = 66;
      cam.updateProjectionMatrix();
    }
    const k = keys.current;
    const speed = (k.has("shift") ? 2.6 : 1.3) * Math.min(dt, 0.1);
    const f = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const r = (k.has("d") ? 1 : 0) - (k.has("a") ? 1 : 0);
    const turnKeys = (k.has("arrowleft") ? 1 : 0) - (k.has("arrowright") ? 1 : 0);
    look.current.yaw += turnKeys * 1.6 * Math.min(dt, 0.1);
    const { yaw, pitch } = look.current;
    cam.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed;
    cam.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed;
    cam.position.y += (1.55 - cam.position.y) * Math.min(1, dt * 6);
    cam.rotation.set(pitch, yaw, 0, "YXZ");
  });
  return null;
}

// Photo mode only: soft area lights just inside each window. Daylight really does arrive through the
// glass; giving the path tracer that light directly makes interiors converge several times faster.
// Only the windows of the room the camera stands in: the tracer picks one light at random per bounce,
// so lights hidden in other rooms would just add noise.
function WindowPortals({ plan, walls, openings, ceilingH }: { plan: Plan; walls: Wall[]; openings: Opening[]; ceilingH: number }) {
  const getThree = useThree((s) => s.get);
  const portals = useMemo(() => {
    RectAreaLightUniformsLib.init();
    const cam = getThree().camera.position;
    const here = roomAt(plan.rooms, { x: cam.x / M, y: cam.z / M });
    const out: { key: string; pos: [number, number, number]; yaw: number; w: number; h: number }[] = [];
    for (const o of openings) {
      if (o.type !== "window") continue;
      const w = walls.find((k) => k.id === o.wallId);
      if (!w) continue;
      const s = indoorSide(plan, w, o);
      if (!s) continue;
      const n = wallNormal(w);
      const c = pointOnWall(w, o.offset);
      if (!here || roomAt(plan.rooms, { x: c.x + n.x * s * (w.thickness / 2 + 300), y: c.y + n.y * s * (w.thickness / 2 + 300) })?.id !== here.id) continue;
      const top = Math.min(o.height, ceilingH);
      const ix = n.x * s;
      const iz = n.y * s;
      const off = w.thickness / 2 + 40;
      out.push({
        key: o.id,
        pos: [(c.x + ix * off) * M, ((o.sill + top) / 2) * M, (c.y + iz * off) * M],
        yaw: Math.atan2(-ix, -iz),
        w: Math.max(0.1, (o.width - 60) * M),
        h: Math.max(0.1, (top - o.sill - 60) * M),
      });
    }
    return out;
  }, [plan, walls, openings, ceilingH, getThree]);
  return (
    <>
      {portals.map((p) => (
        <rectAreaLight key={p.key} args={["#f3f6fb", 2.4, p.w, p.h]} position={p.pos} rotation={[0, p.yaw, 0]} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- shared surface materials

const surfaceCache = new Map<string, THREE.Material>();
function surface<T extends THREE.Material>(key: string, make: () => T): T {
  let m = surfaceCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    surfaceCache.set(key, m);
  }
  return m;
}

const paint = (color: string) => surface(`paint|${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
const satin = (color: string) => surface(`satin|${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, clearcoat: 0.2 }));
const metal = (color: string) => surface(`metal|${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.85 }));
const glass = () =>
  surface(
    "glass",
    () => new THREE.MeshPhysicalMaterial({ color: "#d6e6ec", roughness: 0.02, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
  );

// HDB bathrooms come with full-height wall tiles.
const HDB_WALL_TILE: Material = {
  id: "hdb-wall-tile",
  name: "HDB wall tile",
  surface: "wall",
  pattern: "tile",
  color: "#ecebe7",
  color2: "#d4d1cb",
  roughness: 0.22,
  tile: 300,
  tier: 1,
  description: "",
  reasons: [],
};
const tileWall = () =>
  surface("tile-wall", () => {
    const t = floorTexture(HDB_WALL_TILE);
    const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, map: t?.map ?? null, normalMap: t?.normalMap ?? null, roughnessMap: t?.roughnessMap ?? null });
    if (!t) m.color.set(HDB_WALL_TILE.color);
    return m;
  });

// ---------------------------------------------------------------- floors and ceilings

function RoomFloor({ room, design }: { room: Room; design: Design }) {
  const mat = roomFloor(design, room);
  const geom = useMemo(() => {
    const shape = new THREE.Shape(room.poly.map((p) => new THREE.Vector2(p.x * M, -p.y * M)));
    return new THREE.ShapeGeometry(shape);
  }, [room.poly]);
  useEffect(() => () => geom.dispose(), [geom]);
  const tex = useMemo(() => (mat ? floorTexture(mat) : null), [mat]);
  const select = useStore((s) => s.select);
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    select({ kind: "room", id: room.id });
  };
  const lift = room.type === "ledge" ? -0.06 : 0.001;
  return (
    <mesh geometry={geom} rotation-x={-Math.PI / 2} position={[0, lift, 0]} receiveShadow onClick={onClick}>
      <meshStandardMaterial
        map={tex?.map ?? null}
        normalMap={tex?.normalMap ?? null}
        roughnessMap={tex?.roughnessMap ?? null}
        color={tex ? "#ffffff" : mat?.color ?? "#d9d6d0"}
        roughness={tex?.roughnessMap ? 1 : mat?.roughness ?? 0.8}
        metalness={mat?.metalness ?? 0}
      />
    </mesh>
  );
}

// Recessed downlights on a loose grid, kept clear of the walls.
function downlightSpots(room: Room): Pt[] {
  const bb = bboxOf(room.poly);
  const w = bb.x1 - bb.x0;
  const h = bb.y1 - bb.y0;
  const nx = Math.max(1, Math.round(w / 1900));
  const ny = Math.max(1, Math.round(h / 1900));
  const out: Pt[] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const p = { x: bb.x0 + (w * (i + 0.5)) / nx, y: bb.y0 + (h * (j + 0.5)) / ny };
      if (!pointInPolygon(p, room.poly)) continue;
      let edge = Infinity;
      for (let k = 0; k < room.poly.length; k++) edge = Math.min(edge, distToSegment(p, room.poly[k], room.poly[(k + 1) % room.poly.length]));
      if (edge > 450) out.push(p);
    }
  }
  return out.length ? out : [labelPoint(room.poly)];
}

function Ceilings({ rooms, height, color, evening, lightColor }: { rooms: Room[]; height: number; color: string; evening: boolean; lightColor: string }) {
  const indoor = useMemo(() => rooms.filter((r) => r.type !== "ledge"), [rooms]);
  const geoms = useMemo(() => indoor.map((r) => new THREE.ShapeGeometry(new THREE.Shape(r.poly.map((p) => new THREE.Vector2(p.x * M, p.y * M))))), [indoor]);
  useEffect(() => () => geoms.forEach((g) => g.dispose()), [geoms]);
  const spots = useMemo(() => indoor.filter((r) => r.type !== "shelter").flatMap(downlightSpots), [indoor]);
  // Double-sided so the photo renderer can't leak sunlight through the back of the ceiling.
  const ceiling = surface(`ceiling|${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide }));
  const lamp = surface(`lamp|${evening}|${lightColor}`, () =>
    evening
      ? new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: lightColor, emissiveIntensity: 6 })
      : new THREE.MeshStandardMaterial({ color: "#f2f1ee", emissive: "#fff8ee", emissiveIntensity: 0.15, roughness: 0.3 }),
  );
  const trim = metal("#e8e8e6");
  return (
    <group>
      {indoor.map((r, i) => (
        <mesh key={r.id} geometry={geoms[i]} material={ceiling} rotation-x={Math.PI / 2} position={[0, height * M, 0]} castShadow receiveShadow />
      ))}
      {spots.map((p, i) => (
        <group key={i} position={[p.x * M, height * M - 0.002, p.y * M]} rotation-x={Math.PI / 2}>
          <mesh material={trim}>
            <ringGeometry args={[0.045, 0.058, 32]} />
          </mesh>
          <mesh material={lamp} position={[0, 0, -0.001]}>
            <circleGeometry args={[0.045, 32]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- walls

interface Piece {
  from: number;
  to: number;
  y0: number;
  y1: number;
}

function wallPieces(w: Wall, ops: Opening[], H: number): { pieces: Piece[]; holes: Opening[] } {
  const L = wallLength(w);
  const ext = w.thickness / 2;
  const sorted = [...ops].sort((a, b) => a.offset - b.offset);
  const pieces: Piece[] = [];
  let cursor = 0;
  for (const o of sorted) {
    const s = Math.max(cursor, o.offset - o.width / 2);
    const e = Math.min(L, o.offset + o.width / 2);
    if (e <= s) continue;
    if (s > cursor) pieces.push({ from: cursor, to: s, y0: 0, y1: H });
    if (o.height < H) pieces.push({ from: s, to: e, y0: o.height, y1: H });
    if (o.sill > 0) pieces.push({ from: s, to: e, y0: 0, y1: Math.min(o.sill, H) });
    cursor = e;
  }
  if (cursor < L) pieces.push({ from: cursor, to: L, y0: 0, y1: H });
  for (const p of pieces) {
    if (p.from <= 0.5) p.from = -ext;
    if (p.to >= L - 0.5) p.to = L + ext;
  }
  return { pieces: pieces.filter((p) => p.y1 > p.y0), holes: sorted };
}

const CAP: Record<Wall["kind"], string> = {
  structural: "#2a2927",
  shelter: "#2a2927",
  partition: "#8f8a82",
  external: "#8f8a82",
  glass: "#7f9aa5",
};

const NO_SKIRTING = new Set<Room["type"]>(["bath", "ledge", "shelter"]);

function WallMesh({
  wall,
  openings,
  rooms,
  design,
  height,
  look,
}: {
  wall: Wall;
  openings: Opening[];
  rooms: Room[];
  design: Design;
  height: number;
  look: Look;
}) {
  const select = useStore((s) => s.select);
  const selected = useStore((s) => s.selection?.kind === "wall" && s.selection.id === wall.id);
  const d = wallDir(wall);
  const n = wallNormal(wall);
  const angle = Math.atan2(d.y, d.x);
  const { pieces, holes } = wallPieces(wall, openings, height);
  const t = wall.thickness;
  const mid = pointOnWall(wall, wallLength(wall) / 2);
  const side = (s: 1 | -1) => {
    const room = roomAt(rooms, { x: mid.x + n.x * s * (t / 2 + 120), y: mid.y + n.y * s * (t / 2 + 120) });
    return {
      material: room?.type === "bath" ? tileWall() : paint(room ? roomWallColor(design, room) : "#d8d4cd"),
      skirting: !!room && !NO_SKIRTING.has(room.type),
    };
  };
  const sides = { 1: side(1), [-1]: side(-1) } as Record<1 | -1, ReturnType<typeof side>>;
  const pieceKey = JSON.stringify(pieces);
  const geoms = useMemo(
    () =>
      pieces.map((p) => ({
        p,
        g: wallSlabGeometry((p.to - p.from) * M, (p.y1 - p.y0) * M, (t / 2) * M, p.from * M, p.y0 * M),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pieceKey, t],
  );
  useEffect(() => () => geoms.forEach((x) => x.g.dispose()), [geoms]);
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    e.stopPropagation();
    select({ kind: "wall", id: wall.id });
  };

  if (wall.kind === "glass") {
    const L = wallLength(wall);
    const c = pointOnWall(wall, L / 2);
    return (
      <group position={[c.x * M, 0, c.y * M]} rotation-y={-angle} onClick={onClick}>
        <mesh position={[0, (height * M) / 2, 0]} material={glass()}>
          <boxGeometry args={[L * M, height * M, 0.012]} />
          {selected && <Edges color="#0f766e" />}
        </mesh>
        <mesh position={[0, height * M - 0.02, 0]} material={metal(look.metal)} castShadow>
          <boxGeometry args={[L * M, 0.04, 0.04]} />
        </mesh>
        <mesh position={[0, 0.02, 0]} material={metal(look.metal)}>
          <boxGeometry args={[L * M, 0.04, 0.04]} />
        </mesh>
      </group>
    );
  }

  const skirtMat = satin("#f3f1ec");
  return (
    <group onClick={onClick}>
      {geoms.map(({ p, g }, i) => {
        const cAlong = (p.from + p.to) / 2;
        const base = pointOnWall(wall, cAlong);
        return ([1, -1] as const).map((s) => (
          <group key={`${i}-${s}`}>
            <mesh
              castShadow
              receiveShadow
              geometry={g}
              material={sides[s].material}
              position={[(base.x + n.x * s * (t / 4)) * M, ((p.y0 + p.y1) / 2) * M, (base.y + n.y * s * (t / 4)) * M]}
              rotation-y={-angle}
            >
              {selected && <Edges color="#0f766e" />}
            </mesh>
            {p.y0 === 0 && sides[s].skirting && (
              <mesh
                receiveShadow
                material={skirtMat}
                position={[(base.x + n.x * s * (t / 2 + 6)) * M, 0.04, (base.y + n.y * s * (t / 2 + 6)) * M]}
                rotation-y={-angle}
              >
                <boxGeometry args={[(p.to - p.from) * M, 0.08, 0.012]} />
              </mesh>
            )}
          </group>
        ));
      })}
      {pieces
        .filter((p) => p.y1 >= height - 1)
        .map((p, i) => {
          const base = pointOnWall(wall, (p.from + p.to) / 2);
          return (
            <mesh key={`cap-${i}`} position={[base.x * M, height * M + 0.004, base.y * M]} rotation-y={-angle}>
              <boxGeometry args={[(p.to - p.from) * M, 0.008, t * M + 0.002]} />
              <meshStandardMaterial color={selected ? "#0f766e" : CAP[wall.kind]} roughness={1} />
            </mesh>
          );
        })}
      {holes.map((o) => (
        <OpeningMesh key={o.id} wall={wall} o={o} height={height} look={look} />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- doors and windows

function Handle({ x, y, z, flip }: { x: number; y: number; z: number; flip?: boolean }) {
  const m = metal("#c9cbcd");
  return (
    <group position={[x, y, z]}>
      <mesh material={m} rotation-x={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.026, 0.026, 0.01, 24]} />
      </mesh>
      <mesh material={m} position={[flip ? 0.055 : -0.055, 0, z > 0 ? 0.03 : -0.03]} castShadow>
        <boxGeometry args={[0.12, 0.018, 0.018]} />
      </mesh>
    </group>
  );
}

function OpeningMesh({ wall, o, height, look }: { wall: Wall; o: Opening; height: number; look: Look }) {
  const d = wallDir(wall);
  const n = wallNormal(wall);
  const angle = Math.atan2(d.y, d.x);
  const c = pointOnWall(wall, o.offset);
  const T = wall.thickness * M;
  const frameMat = satin("#f1eee8");

  if (o.type === "window") {
    if (o.sill >= height) return null;
    const top = Math.min(o.height, height);
    const h = (top - o.sill) * M;
    const w = o.width * M;
    const yMid = ((o.sill + top) / 2) * M;
    const alu = metal("#d3d5d4");
    const mullions = o.width > 1300 ? [-w / 6, w / 6] : o.width > 700 ? [0] : [];
    return (
      <group position={[c.x * M, 0, c.y * M]} rotation-y={-angle}>
        <mesh position={[0, yMid, 0]} material={glass()}>
          <boxGeometry args={[w, h, 0.006]} />
        </mesh>
        {[o.sill * M + 0.025, top * M - 0.025].map((y, i) => (
          <mesh key={i} position={[0, y, 0]} material={alu} castShadow>
            <boxGeometry args={[w, 0.05, 0.07]} />
          </mesh>
        ))}
        {[-w / 2 + 0.025, w / 2 - 0.025, ...mullions].map((x, i) => (
          <mesh key={`v${i}`} position={[x, yMid, 0]} material={alu} castShadow>
            <boxGeometry args={[i < 2 ? 0.05 : 0.04, h, i < 2 ? 0.07 : 0.05]} />
          </mesh>
        ))}
        {o.sill > 50 && (
          <mesh position={[0, o.sill * M + 0.012, 0]} material={satin("#efede8")} receiveShadow castShadow>
            <boxGeometry args={[w + 0.06, 0.024, T + 0.05]} />
          </mesh>
        )}
      </group>
    );
  }

  // Door frame: two jambs and a head, proud of the wall on both sides.
  const leafH = Math.min(o.height, height) * M;
  const frame = (
    <group position={[c.x * M, 0, c.y * M]} rotation-y={-angle}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * ((o.width * M) / 2 + 0.02), leafH / 2, 0]} material={frameMat} castShadow receiveShadow>
          <boxGeometry args={[0.04, leafH + 0.04, T + 0.03]} />
        </mesh>
      ))}
      {leafH < height * M - 0.03 && (
        <mesh position={[0, leafH + 0.02, 0]} material={frameMat} castShadow>
          <boxGeometry args={[o.width * M + 0.08, 0.04, T + 0.03]} />
        </mesh>
      )}
    </group>
  );

  const side = o.swing ?? 1;
  const leafW = o.type === "bifold" ? o.width / 2 : o.width;
  const hingeAlong = o.hinge === "b" ? o.offset + o.width / 2 : o.offset - o.width / 2;
  const hinge = pointOnWall(wall, hingeAlong);
  const leafColor = o.type === "main" ? look.woodDark : "#f1eee8";
  const leafMat = satin(leafColor);

  if (o.type === "main") {
    // Main door shown closed, flush in its frame.
    return (
      <>
        {frame}
        <group position={[c.x * M, 0, c.y * M]} rotation-y={-angle}>
          <mesh position={[0, leafH / 2, 0]} material={leafMat} castShadow receiveShadow>
            <boxGeometry args={[(o.width - 20) * M, leafH, 0.05]} />
          </mesh>
          <Handle x={(o.width * M) / 2 - 0.08} y={1.02} z={0.03} />
          <Handle x={(o.width * M) / 2 - 0.08} y={1.02} z={-0.03} />
        </group>
      </>
    );
  }
  if (o.type === "sliding") {
    return (
      <group position={[c.x * M + n.x * side * (wall.thickness / 2 + 30) * M, 0, c.y * M + n.y * side * (wall.thickness / 2 + 30) * M]} rotation-y={-angle}>
        <mesh position={[o.width * 0.25 * M, leafH / 2, 0]} material={leafMat} castShadow receiveShadow>
          <boxGeometry args={[(o.width / 2 + 40) * M, leafH, 0.03]} />
        </mesh>
        <mesh position={[o.width * 0.25 * M, leafH + 0.02, 0]} material={metal(look.metal)}>
          <boxGeometry args={[(o.width + 80) * M, 0.03, 0.05]} />
        </mesh>
      </group>
    );
  }
  const along = o.hinge === "b" ? -1 : 1;
  const leafCenter = {
    x: hinge.x + n.x * side * (wall.thickness / 2 + leafW / 2) + d.x * along * 25,
    y: hinge.y + n.y * side * (wall.thickness / 2 + leafW / 2) + d.y * along * 25,
  };
  const leafAngle = Math.atan2(n.y * side, n.x * side);
  return (
    <>
      {frame}
      <group position={[leafCenter.x * M, 0, leafCenter.y * M]} rotation-y={-leafAngle}>
        <mesh position={[0, leafH / 2, 0]} material={leafMat} castShadow receiveShadow>
          <boxGeometry args={[leafW * M, leafH, 0.04]} />
        </mesh>
        {o.type === "door" && (
          <>
            <Handle x={(leafW * M) / 2 - 0.07} y={1.0} z={0.024} flip />
            <Handle x={(leafW * M) / 2 - 0.07} y={1.0} z={-0.024} flip />
          </>
        )}
      </group>
    </>
  );
}

// ---------------------------------------------------------------- furniture

function ItemNode({ id, design, look, ceilingM }: { id: string; design: Design; look: Look; ceilingM: number }) {
  const it = design.items.find((x) => x.id === id);
  const selected = useStore((s) => s.selection?.kind === "item" && s.selection.id === id);
  const select = useStore((s) => s.select);
  if (!it) return null;
  const cat = getCatalog(it.catalogId);
  if (!cat) return null;
  const itemLook: Look = it.color ? { ...look, fabric: it.color, cabinet: it.color, cabinetFinish: undefined } : look;
  return (
    <group
      userData={{ itemId: id, passThrough: cat.kind === "archFrame" }}
      position={[it.x * M, (it.elevation ?? 0) * M, it.y * M]}
      rotation-y={(-it.rot * Math.PI) / 180}
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        select({ kind: "item", id });
      }}
    >
      <Furniture3D item={it} kind={cat.kind} look={itemLook} ceilingM={ceilingM} />
      {selected && (
        <mesh position={[0, (it.h * M) / 2, 0]}>
          <boxGeometry args={[it.w * M + 0.02, it.h * M + 0.02, it.d * M + 0.02]} />
          <meshBasicMaterial transparent opacity={0.06} color="#0f766e" depthWrite={false} />
          <Edges color="#0f766e" />
        </mesh>
      )}
    </group>
  );
}
