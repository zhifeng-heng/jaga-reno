"use client";

import { useMemo, type ReactNode } from "react";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";
import { fabricWeave, stoneSlab, woodGrain, type SurfaceMaps } from "@/lib/textures";
import type { FurnitureKind, Item, Look } from "@/lib/types";
import { archFrameOutline, archOutline, bulge, bulgeBand, cup, ellipse, quarterRound, reededBand, roundEnd, sector, type P2 } from "@/lib/curves";
import { boxGeometry, facadeGeometry, foliageGeometry, pleatGeometry, prismGeometry } from "./geom";

// Local coords in metres: origin = footprint centre at the item's base.
// Width along X, depth along Z (back at -Z, front at +Z), height along +Y.

type V3 = [number, number, number];
type MeshRotation = ThreeElements["mesh"]["rotation"];

// ---------------------------------------------------------------- materials

const matCache = new Map<string, THREE.Material>();

function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    matCache.set(key, m);
  }
  return m;
}

interface StdOpts {
  emissive?: string;
  emissiveIntensity?: number;
  flat?: boolean;
  opacity?: number;
  doubleSide?: boolean;
}

function std(color: string, roughness = 0.75, metalness = 0, opts: StdOpts = {}): THREE.MeshStandardMaterial {
  const key = `s|${color}|${roughness}|${metalness}|${opts.emissive ?? ""}|${opts.emissiveIntensity ?? 0}|${opts.flat ? 1 : 0}|${opts.opacity ?? 1}|${opts.doubleSide ? 1 : 0}`;
  return cached(key, () => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: !!opts.flat });
    if (opts.emissive) {
      m.emissive = new THREE.Color(opts.emissive);
      m.emissiveIntensity = opts.emissiveIntensity ?? 1;
    }
    if (opts.opacity !== undefined && opts.opacity < 1) {
      m.transparent = true;
      m.opacity = opts.opacity;
    }
    if (opts.doubleSide) m.side = THREE.DoubleSide;
    return m;
  });
}

function applyMaps(m: THREE.MeshStandardMaterial, s: SurfaceMaps | null, normalScale: number) {
  if (!s) return m;
  m.map = s.map;
  if (s.normalMap) {
    m.normalMap = s.normalMap;
    m.normalScale.set(normalScale, normalScale);
  }
  if (s.roughnessMap) {
    m.roughnessMap = s.roughnessMap;
    m.roughness = 1;
  }
  return m;
}

// Wood veneer or wood-grain laminate: grain colour comes from the texture.
function woodMat(color: string, color2?: string, clearcoat = 0) {
  return cached(`wood|${color}|${color2 ?? ""}|${clearcoat}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.55, clearcoat, clearcoatRoughness: 0.35 });
    return applyMaps(m, woodGrain(color, color2), 0.5);
  });
}

// Upholstery: woven detail plus sheen, so fabric reads soft rather than plastic.
function fabricMat(color: string, opts: { opacity?: number; doubleSide?: boolean } = {}) {
  return cached(`fab|${color}|${opts.opacity ?? 1}|${opts.doubleSide ? 1 : 0}`, () => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.9,
      sheen: 0.35,
      sheenRoughness: 0.9,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.2),
    });
    applyMaps(m, fabricWeave(), 0.45);
    if (opts.opacity !== undefined && opts.opacity < 1) {
      m.transparent = true;
      m.opacity = opts.opacity;
    }
    if (opts.doubleSide) m.side = THREE.DoubleSide;
    return m;
  });
}

function glossMat(color: string, roughness: number, clearcoat: number, metalness = 0) {
  return cached(`gloss|${color}|${roughness}|${clearcoat}|${metalness}`, () => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat, clearcoatRoughness: 0.06 }));
}

function cabinetMaterial(l: Look) {
  const f = l.cabinetFinish;
  if (f?.pattern === "wood") return woodMat(l.cabinet, f.color2);
  return cached(`lam|${l.cabinet}`, () => new THREE.MeshPhysicalMaterial({ color: l.cabinet, roughness: 0.48, clearcoat: 0.15, clearcoatRoughness: 0.5 }));
}

function counterMaterial(l: Look) {
  const f = l.counterFinish;
  return cached(`ctr|${f?.id ?? l.counter}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: f?.pattern === "stone" ? "#ffffff" : l.counter, roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.08 });
    if (f?.pattern === "stone") m.map = stoneSlab(f)?.map ?? null;
    return m;
  });
}

function glassMat(color: string, opacity: number): THREE.MeshPhysicalMaterial {
  return cached(
    `g|${color}|${opacity}`,
    () =>
      new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.03,
        metalness: 0,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
  );
}

function mix(a: string, b: string, t: number): string {
  return "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
}

const BOOK_COLOURS = ["#8c6d5a", "#4f6170", "#b9a58a", "#6b7a5e", "#a0574a", "#d6cfc2"];

function makeMats(l: Look) {
  return {
    wood: woodMat(l.wood),
    woodDark: woodMat(l.woodDark),
    fabric: fabricMat(l.fabric),
    fabricDark: fabricMat(mix(l.fabric, "#000000", 0.14)),
    fabric2: fabricMat(l.fabric2),
    fabric2Light: fabricMat(mix(l.fabric2, "#ffffff", 0.35)),
    linen: fabricMat(mix(l.white, "#efe8dc", 0.3)),
    pillow: fabricMat(mix(l.white, l.fabric2, 0.12)),
    metal: std(l.metal, 0.32, 0.8),
    cabinet: cabinetMaterial(l),
    counter: counterMaterial(l),
    white: std(l.white, 0.5),
    plaster: std(l.wall ?? mix(l.white, "#efe9df", 0.3), 0.88),
    porcelain: glossMat(l.white, 0.12, 1),
    gap: std("#2b2926", 0.9),
    black: std("#161616", 0.45),
    screen: glossMat("#07090c", 0.15, 1, 0.2),
    steel: std("#c4c8cc", 0.22, 0.9),
    steelDark: std("#7e848a", 0.3, 0.85),
    glass: glassMat("#dcecef", 0.18),
    darkGlass: glossMat("#1b2026", 0.1, 1, 0.2),
    mirror: std("#e2e8ea", 0.02, 1),
    bulb: std("#fff4dc", 0.4, 0, { emissive: "#ffe7b8", emissiveIntensity: 2.2 }),
    led: std("#fff8ea", 0.4, 0, { emissive: "#ffedcc", emissiveIntensity: 1.6 }),
    shade: std(mix(l.white, "#f2e6cf", 0.4), 0.9, 0, { emissive: "#ffe2b0", emissiveIntensity: 0.35, doubleSide: true }),
    pendantShade: std(l.metal, 0.4, 0.6, { doubleSide: true }),
    leaves: cached("leaves", () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide })),
    trunk: std("#6b5340", 0.9),
    soil: std("#3b3027", 1),
    pot: glossMat(mix(l.accent, "#ffffff", 0.55), 0.45, 0.4),
    sheer: fabricMat(mix(l.fabric2, "#ffffff", 0.45), { opacity: 0.8, doubleSide: true }),
    rug: fabricMat(l.fabric2),
    rugInner: fabricMat(mix(l.fabric2, "#ffffff", 0.35)),
    fridge: std("#d4d7d9", 0.3, 0.6),
    hob: glossMat("#0e0e0f", 0.08, 1, 0.1),
    burner: std("#5a5a5a", 0.4, 0.6),
    panel: std("#d9dbdc", 0.5),
    books: BOOK_COLOURS.map((c) => std(c, 0.8)),
  };
}

type Mats = ReturnType<typeof makeMats>;

// ---------------------------------------------------------------- primitives

const pos = (v: number) => Math.max(v, 0.002);

// soft: upholstery / bedding (big rounded edges); otherwise a small bevel on anything thick enough.
function Box({ p, s, m, r, cast = true, soft }: { p: V3; s: V3; m: THREE.Material; r?: MeshRotation; cast?: boolean; soft?: number }) {
  const [w, h, d] = [pos(s[0]), pos(s[1]), pos(s[2])];
  const mn = Math.min(w, h, d);
  const radius = soft ? Math.min(soft, mn * 0.45) : mn >= 0.015 ? Math.min(0.005, mn * 0.2) : 0;
  return <mesh position={p} rotation={r} material={m} castShadow={cast} receiveShadow geometry={boxGeometry(w, h, d, radius, soft ? 3 : 1)} />;
}

function Cyl({
  p,
  rt,
  rb,
  h,
  m,
  seg = 24,
  r,
  s,
  open = false,
  cast = true,
}: {
  p: V3;
  rt: number;
  rb?: number;
  h: number;
  m: THREE.Material;
  seg?: number;
  r?: MeshRotation;
  s?: V3;
  open?: boolean;
  cast?: boolean;
}) {
  return (
    <mesh position={p} rotation={r} scale={s} material={m} castShadow={cast} receiveShadow>
      <cylinderGeometry args={[pos(rt), pos(rb ?? rt), pos(h), seg, 1, open]} />
    </mesh>
  );
}

function Ico({ p, r, m, detail = 1 }: { p: V3; r: number; m: THREE.Material; detail?: number }) {
  return (
    <mesh position={p} material={m} castShadow receiveShadow>
      <icosahedronGeometry args={[pos(r), detail]} />
    </mesh>
  );
}

function Ring({ p, r, tube, m, rot }: { p: V3; r: number; tube: number; m: THREE.Material; rot?: MeshRotation }) {
  return (
    <mesh position={p} rotation={rot} material={m} castShadow receiveShadow>
      <torusGeometry args={[pos(r), pos(tube), 8, 32]} />
    </mesh>
  );
}

// Vertical shadow-gap lines on a front face (door splits).
function splits(W: number, n: number, y0: number, y1: number, z: number, M: Mats, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 1; i < n; i++) {
    const x = -W / 2 + (i * W) / n;
    out.push(<Box key={`${key}${i}`} p={[x, (y0 + y1) / 2, z]} s={[0.005, y1 - y0, 0.006]} m={M.gap} cast={false} />);
  }
  return out;
}

interface BP {
  W: number;
  D: number;
  H: number;
  M: Mats;
}

// ---------------------------------------------------------------- bedroom

function Bed({ W, D, H, M, platform }: BP & { platform?: boolean }) {
  const hb = !platform && H > 0.55 ? Math.min(0.09, D * 0.05) : 0;
  const len = D - hb;
  const zc = -D / 2 + hb + len / 2;
  const mt = Math.min(0.22, H * 0.4);
  const frameTop = platform ? Math.max(0.12, H - 0.2) : Math.min(0.32, H * 0.35);
  const plinthH = platform ? 0.06 : 0.08;
  const mInset = platform ? 0.1 : 0.05;
  const mLen = len - mInset;
  const mZc = zc;
  const top = frameTop + (platform ? Math.min(0.2, mt) : mt);
  const mH = top - frameTop;
  const dl = mLen * 0.68;
  const nP = W >= 1.2 ? 2 : 1;
  const pw = (W - 0.16 - (nP - 1) * 0.06) / nP;
  const pz = -D / 2 + hb + mInset + 0.2;
  return (
    <group>
      <Box p={[0, plinthH / 2, zc]} s={[W - 0.1, plinthH, len - 0.1]} m={M.woodDark} />
      <Box p={[0, plinthH + (frameTop - plinthH) / 2, zc]} s={[W, frameTop - plinthH, len]} m={M.wood} />
      {platform && (
        <>
          <Box p={[-W / 4, plinthH + (frameTop - plinthH) / 2, D / 2]} s={[0.006, (frameTop - plinthH) * 0.8, 0.006]} m={M.gap} cast={false} />
          <Box p={[W / 4, plinthH + (frameTop - plinthH) / 2, D / 2]} s={[0.006, (frameTop - plinthH) * 0.8, 0.006]} m={M.gap} cast={false} />
        </>
      )}
      <Box p={[0, frameTop + mH / 2, mZc]} s={[W - mInset, mH, mLen]} m={M.linen} soft={0.05} />
      {/* duvet drapes over the mattress sides and foot */}
      <Box p={[0, top + 0.045 - (mH * 0.7 + 0.05) / 2, mZc + mLen / 2 - dl / 2 + 0.02]} s={[W - mInset + 0.06, mH * 0.7 + 0.05, dl + 0.04]} m={M.fabric2} soft={0.045} />
      <Box p={[0, top + 0.06, mZc + mLen / 2 - dl + 0.14]} s={[W - mInset + 0.07, 0.04, 0.26]} m={M.fabric2Light} soft={0.02} />
      {Array.from({ length: nP }, (_, i) => (
        <Box
          key={`p${i}`}
          p={[-W / 2 + 0.08 + pw / 2 + i * (pw + 0.06), top + 0.06, pz]}
          s={[pw, 0.12, 0.36]}
          r={[-0.25, 0, 0]}
          m={M.pillow}
          soft={0.035}
        />
      ))}
      {hb > 0 && (
        <>
          <Box p={[0, H / 2, -D / 2 + hb / 2]} s={[W + 0.02, H, hb]} m={M.fabric} soft={0.03} />
          <Box p={[0, H - 0.015, -D / 2 + hb / 2]} s={[W + 0.04, 0.03, hb + 0.01]} m={M.woodDark} />
        </>
      )}
    </group>
  );
}

function Wardrobe({ W, D, H, M }: BP) {
  const plinth = 0.08;
  const n = Math.max(1, Math.round(W / 0.5));
  const dw = W / n;
  const hy = Math.min(1.05, H * 0.45);
  const fz = D / 2;
  return (
    <group>
      <Box p={[0, plinth / 2, -0.03]} s={[W - 0.02, plinth, D - 0.08]} m={M.gap} />
      <Box p={[0, plinth + (H - plinth) / 2, 0]} s={[W, H - plinth, D]} m={M.cabinet} />
      {splits(W, n, plinth + 0.005, H - 0.005, fz, M, "s")}
      {H > 2.2 && <Box p={[0, H - 0.45, fz]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />}
      {Array.from({ length: n }, (_, i) => {
        const right = n === 1 || i % 2 === 0;
        const x = -W / 2 + i * dw + (right ? dw - 0.05 : 0.05);
        return <Box key={`h${i}`} p={[x, hy, fz + 0.012]} s={[0.012, 0.32, 0.016]} m={M.metal} />;
      })}
    </group>
  );
}

function Bedside({ W, D, H, M }: BP) {
  const plinth = 0.06;
  const bodyH = H - plinth;
  return (
    <group>
      <Box p={[0, plinth / 2, -0.02]} s={[W - 0.06, plinth, D - 0.06]} m={M.woodDark} />
      <Box p={[0, plinth + bodyH / 2, 0]} s={[W, bodyH, D]} m={M.wood} />
      <Box p={[0, plinth + bodyH * 0.55, D / 2]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />
      <Cyl p={[0, plinth + bodyH * 0.78, D / 2 + 0.01]} rt={0.012} h={0.02} r={[Math.PI / 2, 0, 0]} m={M.metal} seg={12} />
      <Cyl p={[0, H + 0.12, -D * 0.1]} rt={0.035} rb={0.05} h={0.24} m={M.white} seg={16} />
      <Cyl p={[0, H + 0.3, -D * 0.1]} rt={0.08} rb={0.11} h={0.15} m={M.shade} seg={20} />
    </group>
  );
}

function Dresser({ W, D, H, M }: BP) {
  const legH = 0.12;
  const bodyH = H - legH;
  const cols = W > 0.9 ? 2 : 1;
  const rows = 3;
  const out: ReactNode[] = [];
  for (let r = 1; r < rows; r++) {
    out.push(<Box key={`r${r}`} p={[0, legH + (bodyH * r) / rows, D / 2]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />);
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x = -W / 2 + (W / cols) * (c + 0.5);
      const y = legH + (bodyH / rows) * (r + 0.5);
      out.push(<Box key={`k${c}${r}`} p={[x, y, D / 2 + 0.008]} s={[0.12, 0.012, 0.012]} m={M.metal} />);
    }
  }
  return (
    <group>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <Box key={`l${sx}${sz}`} p={[sx * (W / 2 - 0.05), legH / 2, sz * (D / 2 - 0.05)]} s={[0.035, legH, 0.035]} m={M.woodDark} />
        )),
      )}
      <Box p={[0, legH + bodyH / 2, 0]} s={[W, bodyH, D]} m={M.wood} />
      {cols === 2 && <Box p={[0, legH + bodyH / 2, D / 2]} s={[0.005, bodyH - 0.01, 0.006]} m={M.gap} cast={false} />}
      {out}
    </group>
  );
}

// ---------------------------------------------------------------- living

function Sofa({ W, D, H, M, seats }: BP & { seats?: number }) {
  const legH = 0.07;
  const baseTop = 0.3;
  const seatTop = 0.44;
  const armTop = Math.min(0.62, H * 0.8);
  const aw = Math.min(0.17, W * 0.09);
  const bt = Math.min(0.2, D * 0.24);
  const inner = W - 2 * aw;
  const n = seats ?? (W > 1.6 ? 3 : W > 1.1 ? 2 : 1);
  const cw = inner / n;
  const sd = D - bt - 0.03;
  const bh = H - seatTop - 0.04;
  return (
    <group>
      <Box p={[0, legH + (baseTop - legH) / 2, 0]} s={[W, baseTop - legH, D]} m={M.fabricDark} soft={0.025} />
      <Box p={[-W / 2 + aw / 2, legH + (armTop - legH) / 2, 0]} s={[aw, armTop - legH, D]} m={M.fabric} soft={0.045} />
      <Box p={[W / 2 - aw / 2, legH + (armTop - legH) / 2, 0]} s={[aw, armTop - legH, D]} m={M.fabric} soft={0.045} />
      <Box p={[0, legH + (H - legH) / 2, -D / 2 + bt / 2]} s={[inner, H - legH, bt]} m={M.fabric} soft={0.045} />
      {Array.from({ length: n }, (_, i) => (
        <Box
          key={`c${i}`}
          p={[-inner / 2 + cw * (i + 0.5), baseTop + (seatTop - baseTop) / 2, -D / 2 + bt + sd / 2 + 0.005]}
          s={[cw - 0.012, seatTop - baseTop, sd]}
          m={M.fabric}
          soft={0.05}
        />
      ))}
      {Array.from({ length: n }, (_, i) => (
        <Box
          key={`b${i}`}
          p={[-inner / 2 + cw * (i + 0.5), seatTop + bh / 2, -D / 2 + bt + 0.07]}
          s={[cw - 0.02, bh, 0.14]}
          r={[-0.1, 0, 0]}
          m={M.fabric}
          soft={0.05}
        />
      ))}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <Box key={`l${sx}${sz}`} p={[sx * (W / 2 - 0.06), legH / 2, sz * (D / 2 - 0.06)]} s={[0.035, legH, 0.035]} m={M.woodDark} />
        )),
      )}
    </group>
  );
}

function SofaL({ W, D, H, M }: BP) {
  const legH = 0.07;
  const baseTop = 0.3;
  const seatTop = 0.44;
  const armTop = Math.min(0.62, H * 0.8);
  const aw = Math.min(0.17, W * 0.08);
  const bt = Math.min(0.2, D * 0.18);
  const d0 = Math.min(0.95, D * 0.6);
  const cw = Math.min(0.9, Math.max(0.6, W * 0.33));
  const span = W - aw - cw;
  const nMain = span > 1 ? 2 : 1;
  const mcw = span / nMain;
  const msd = d0 - bt - 0.03;
  const inner = W - 2 * aw;
  const bh = H - seatTop - 0.04;
  const legs: [number, number][] = [
    [-W / 2 + 0.06, -D / 2 + 0.06],
    [W / 2 - 0.06, -D / 2 + 0.06],
    [W / 2 - 0.06, D / 2 - 0.06],
    [W / 2 - cw + 0.06, D / 2 - 0.06],
    [-W / 2 + 0.06, -D / 2 + d0 - 0.06],
  ];
  return (
    <group>
      <Box p={[0, legH + (baseTop - legH) / 2, -D / 2 + d0 / 2]} s={[W, baseTop - legH, d0]} m={M.fabricDark} soft={0.025} />
      <Box p={[W / 2 - cw / 2, legH + (baseTop - legH) / 2, -D / 2 + d0 + (D - d0) / 2]} s={[cw, baseTop - legH, D - d0]} m={M.fabricDark} soft={0.025} />
      <Box p={[-W / 2 + aw / 2, legH + (armTop - legH) / 2, -D / 2 + d0 / 2]} s={[aw, armTop - legH, d0]} m={M.fabric} soft={0.045} />
      <Box p={[W / 2 - aw / 2, legH + (armTop - legH) / 2, 0]} s={[aw, armTop - legH, D]} m={M.fabric} soft={0.045} />
      <Box p={[0, legH + (H - legH) / 2, -D / 2 + bt / 2]} s={[inner, H - legH, bt]} m={M.fabric} soft={0.045} />
      {Array.from({ length: nMain }, (_, i) => (
        <Box
          key={`m${i}`}
          p={[-W / 2 + aw + mcw * (i + 0.5), baseTop + (seatTop - baseTop) / 2, -D / 2 + bt + msd / 2 + 0.005]}
          s={[mcw - 0.012, seatTop - baseTop, msd]}
          m={M.fabric}
          soft={0.05}
        />
      ))}
      <Box
        p={[W / 2 - aw - (cw - aw) / 2, baseTop + (seatTop - baseTop) / 2, -D / 2 + bt + (D - bt) / 2 - 0.005]}
        s={[cw - aw - 0.012, seatTop - baseTop, D - bt - 0.02]}
        m={M.fabric}
        soft={0.05}
      />
      {Array.from({ length: 3 }, (_, i) => (
        <Box
          key={`b${i}`}
          p={[-inner / 2 + (inner / 3) * (i + 0.5), seatTop + bh / 2, -D / 2 + bt + 0.07]}
          s={[inner / 3 - 0.02, bh, 0.14]}
          r={[-0.1, 0, 0]}
          m={M.fabric}
          soft={0.05}
        />
      ))}
      {legs.map(([x, z], i) => (
        <Box key={`l${i}`} p={[x, legH / 2, z]} s={[0.035, legH, 0.035]} m={M.woodDark} />
      ))}
    </group>
  );
}

function Table({
  W,
  D,
  H,
  M,
  topT,
  legT,
  inset,
  legMat,
  shelf,
}: BP & { topT: number; legT: number; inset: number; legMat?: THREE.Material; shelf?: boolean }) {
  const round = Math.abs(W - D) < 0.05;
  const lm = legMat ?? M.woodDark;
  if (round) {
    const r = W / 2;
    return (
      <group>
        <Cyl p={[0, H - topT / 2, 0]} rt={r} h={topT} m={M.wood} seg={48} s={[1, 1, D / W]} />
        <Cyl p={[0, (H - topT) / 2, 0]} rt={Math.min(0.045, r * 0.2)} rb={Math.min(0.06, r * 0.25)} h={H - topT} m={lm} seg={16} />
        <Cyl p={[0, 0.012, 0]} rt={Math.min(D, W) * 0.28} h={0.024} m={lm} seg={32} />
      </group>
    );
  }
  return (
    <group>
      <Box p={[0, H - topT / 2, 0]} s={[W, topT, D]} m={M.wood} />
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <Box
            key={`l${sx}${sz}`}
            p={[sx * (W / 2 - inset - legT / 2), (H - topT) / 2, sz * (D / 2 - inset - legT / 2)]}
            s={[legT, H - topT, legT]}
            m={lm}
          />
        )),
      )}
      {shelf && <Box p={[0, Math.min(0.12, H * 0.3), 0]} s={[W - 2 * inset - 0.01, 0.02, D - 2 * inset - 0.01]} m={M.wood} />}
    </group>
  );
}

function TvConsole({ W, D, H, M, floating }: BP & { floating: boolean }) {
  const plinth = floating ? 0 : 0.1;
  const topT = 0.025;
  const bodyH = H - topT - plinth;
  const n = Math.max(2, Math.round(W / 0.6));
  return (
    <group>
      {!floating && <Box p={[0, plinth / 2, -0.05]} s={[W - 0.1, plinth, D - 0.12]} m={M.gap} />}
      <Box p={[0, plinth + bodyH / 2, 0]} s={[W, bodyH, D]} m={M.cabinet} />
      <Box p={[0, H - topT / 2, 0]} s={[W + 0.01, topT, D + 0.01]} m={M.wood} />
      <Box p={[0, H - topT - 0.02, D / 2]} s={[W - 0.01, 0.012, 0.006]} m={M.gap} cast={false} />
      {splits(W, n, plinth + 0.005, H - topT - 0.03, D / 2, M, "s")}
    </group>
  );
}

function Tv({ W, D, H, M }: BP) {
  return (
    <group>
      <Box p={[0, H / 2, 0]} s={[W, H, D]} m={M.black} />
      <Box p={[0, H / 2, D / 2 + 0.0005]} s={[W - 0.012, H - 0.012, 0.003]} m={M.screen} cast={false} />
    </group>
  );
}

function FeatureWall({ W, D, H, M }: BP) {
  const back = Math.min(0.012, D * 0.4);
  const pitch = Math.max(0.055, W / 36);
  const n = Math.max(1, Math.floor(W / pitch));
  const slatW = pitch * 0.55;
  const sd = D - back;
  const off = (W - n * pitch) / 2;
  return (
    <group>
      <Box p={[0, H / 2, -D / 2 + back / 2]} s={[W, H, back]} m={M.woodDark} />
      {Array.from({ length: n }, (_, i) => (
        <Box key={i} p={[-W / 2 + off + pitch * (i + 0.5), H / 2, -D / 2 + back + sd / 2]} s={[slatW, H, sd]} m={M.wood} />
      ))}
    </group>
  );
}

function Rug({ W, D, M }: BP) {
  return (
    <group>
      <Box p={[0, 0.006, 0]} s={[W - 0.02, 0.012, D - 0.02]} m={M.rug} cast={false} soft={0.006} />
      <Box p={[0, 0.0065, 0]} s={[Math.max(W - 0.22, 0.01), 0.0125, Math.max(D - 0.22, 0.01)]} m={M.rugInner} cast={false} />
    </group>
  );
}

function Plant({ W, D, H, M }: BP) {
  const r = Math.min(W, D) / 2;
  const potH = Math.min(H * 0.3, 0.45);
  const potR = r * 0.6;
  const tall = H > 1.0;
  let clusters: [number, number, number, number][];
  if (tall) {
    const fr = r * 0.7;
    clusters = [
      [0, H - fr * 0.9, 0, fr],
      [r * 0.3, H - fr * 1.8, r * 0.1, fr * 0.8],
      [-r * 0.35, H - fr * 2.0, -r * 0.08, fr * 0.75],
      [r * 0.05, H - fr * 2.6, r * 0.25, fr * 0.7],
      [-r * 0.12, H - fr * 2.9, -r * 0.25, fr * 0.6],
    ];
  } else {
    const fr = Math.min(r * 0.7, (H - potH) / 2);
    clusters = [
      [0, potH + fr * 0.9, 0, fr],
      [r * 0.3, potH + fr * 0.6, r * 0.1, fr * 0.7],
      [-r * 0.3, potH + fr * 0.65, -r * 0.1, fr * 0.7],
    ];
  }
  const leafLen = tall ? Math.min(0.32, r * 0.75) : Math.min(0.2, r * 0.8);
  const foliage = foliageGeometry(`${W.toFixed(2)}x${H.toFixed(2)}`, clusters, leafLen);
  const trunkH = Math.max(H - potH - r * 0.8, 0.05);
  return (
    <group>
      <Cyl p={[0, potH / 2, 0]} rt={potR} rb={potR * 0.75} h={potH} m={M.pot} seg={32} />
      <Cyl p={[0, potH - 0.015, 0]} rt={potR * 0.92} h={0.012} m={M.soil} seg={24} />
      {tall && <Cyl p={[0, potH + trunkH / 2, 0]} rt={0.012} rb={0.018} h={trunkH} m={M.trunk} seg={8} />}
      <mesh geometry={foliage} material={M.leaves} castShadow receiveShadow />
    </group>
  );
}

function Shelves({ W, D, H, M }: BP) {
  const t = 0.025;
  const n = Math.max(1, Math.round(H / 0.35));
  const ys = n === 1 ? [H - t / 2] : Array.from({ length: n }, (_, i) => t / 2 + (i * (H - t)) / (n - 1));
  return (
    <group>
      {ys.map((y, i) => (
        <Box key={`s${i}`} p={[0, y, 0]} s={[W, t, D]} m={M.wood} />
      ))}
      {n > 1 && (
        <>
          <Box p={[-W * 0.25, ys[0] + t / 2 + 0.1, 0]} s={[Math.min(0.22, W * 0.3), 0.2, D * 0.7]} m={M.books[1]} />
          <Cyl p={[W * 0.25, ys[0] + t / 2 + 0.06, 0]} rt={Math.min(0.06, D * 0.35)} rb={Math.min(0.045, D * 0.3)} h={0.12} m={M.pot} seg={16} />
        </>
      )}
    </group>
  );
}

function Bookshelf({ W, D, H, M }: BP) {
  const t = 0.02;
  const base = 0.06;
  const n = Math.max(2, Math.round(H / 0.34));
  const spacing = (H - base - t) / n;
  const out: ReactNode[] = [];
  for (let i = 1; i < n; i++) {
    out.push(<Box key={`sh${i}`} p={[0, base + spacing * i, 0.005]} s={[W - 2 * t, t, D - 0.01]} m={M.cabinet} />);
  }
  const inner = W - 2 * t;
  for (let i = 0; i < n; i++) {
    const y0 = base + spacing * i + t / 2;
    const bh = spacing * (0.55 + ((i * 37) % 20) / 100);
    const gw = inner * 0.32;
    const x = -inner / 2 + gw / 2 + 0.02 + (i % 2 === 0 ? 0 : inner * 0.4);
    out.push(<Box key={`b${i}`} p={[x, y0 + bh / 2, 0.01]} s={[gw, bh, D * 0.7]} m={M.books[i % M.books.length]} />);
    if (i % 2 === 0 && n > 2) {
      const bh2 = spacing * 0.5;
      out.push(<Box key={`c${i}`} p={[inner / 2 - inner * 0.15, y0 + bh2 / 2, 0.01]} s={[inner * 0.16, bh2, D * 0.65]} m={M.books[(i + 3) % M.books.length]} />);
    }
  }
  return (
    <group>
      <Box p={[-W / 2 + t / 2, H / 2, 0]} s={[t, H, D]} m={M.cabinet} />
      <Box p={[W / 2 - t / 2, H / 2, 0]} s={[t, H, D]} m={M.cabinet} />
      <Box p={[0, H - t / 2, 0]} s={[W, t, D]} m={M.cabinet} />
      <Box p={[0, base / 2, 0]} s={[W, base, D]} m={M.cabinet} />
      <Box p={[0, H / 2, -D / 2 + 0.004]} s={[W - 0.002, H, 0.008]} m={M.woodDark} />
      {W > 1.0 && <Box p={[0, (H + base) / 2, 0.005]} s={[t, H - base - t, D - 0.01]} m={M.cabinet} />}
      {out}
    </group>
  );
}

// ---------------------------------------------------------------- dining / study

function DiningChair({ W, D, H, M }: BP) {
  const seatY = 0.45;
  const legT = 0.03;
  const backH = H - seatY - 0.02;
  const rest = Math.min(0.18, backH * 0.45);
  return (
    <group>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <Box
            key={`l${sx}${sz}`}
            p={[sx * (W / 2 - 0.025), (seatY - 0.02) / 2, sz * (D / 2 - 0.025)]}
            s={[legT, seatY - 0.02, legT]}
            m={M.wood}
          />
        )),
      )}
      <Box p={[0, seatY, 0.01]} s={[W, 0.045, D - 0.02]} m={M.fabric} soft={0.015} />
      <Box p={[-W / 2 + 0.025, seatY + backH / 2, -D / 2 + 0.025]} s={[legT, backH, legT]} m={M.wood} />
      <Box p={[W / 2 - 0.025, seatY + backH / 2, -D / 2 + 0.025]} s={[legT, backH, legT]} m={M.wood} />
      <Box p={[0, H - rest / 2 - 0.02, -D / 2 + 0.03]} s={[W - 0.02, rest, 0.025]} m={M.wood} r={[-0.06, 0, 0]} />
    </group>
  );
}

function Bench({ W, D, H, M }: BP) {
  return (
    <group>
      <Box p={[0, H - 0.02, 0]} s={[W, 0.04, D]} m={M.wood} />
      <Box p={[-W / 2 + 0.08, (H - 0.04) / 2, 0]} s={[0.04, H - 0.04, D - 0.04]} m={M.wood} />
      <Box p={[W / 2 - 0.08, (H - 0.04) / 2, 0]} s={[0.04, H - 0.04, D - 0.04]} m={M.wood} />
      <Box p={[0, H + 0.015, 0]} s={[W - 0.06, 0.035, D - 0.04]} m={M.fabric2} soft={0.015} />
    </group>
  );
}

function Desk({ W, D, H, M }: BP) {
  const sw = Math.min(0.6, W * 0.5);
  return (
    <group>
      <Table W={W} D={D} H={H} M={M} topT={0.03} legT={0.03} inset={0.03} legMat={M.metal} />
      <Box p={[0, H - 0.03 - 0.2, -D / 2 + 0.05]} s={[W - 0.12, 0.3, 0.015]} m={M.cabinet} />
      <Box p={[0, H + 0.005, -D / 2 + 0.15]} s={[0.2, 0.01, 0.15]} m={M.black} />
      <Box p={[0, H + 0.07, -D / 2 + 0.12]} s={[0.035, 0.13, 0.03]} m={M.black} />
      <Box p={[0, H + 0.13 + 0.17, -D / 2 + 0.14]} s={[sw, 0.34, 0.02]} m={M.black} />
      <Box p={[0, H + 0.13 + 0.17, -D / 2 + 0.151]} s={[sw - 0.012, 0.328, 0.002]} m={M.screen} cast={false} />
    </group>
  );
}

function OfficeChair({ W, D, H, M }: BP) {
  const seatY = Math.min(0.48, H * 0.45);
  const R = Math.min(W, D) * 0.45;
  const backH = Math.max(H - seatY - 0.12, 0.1);
  const spokes = Array.from({ length: 5 }, (_, i) => (i * 2 * Math.PI) / 5);
  return (
    <group>
      {spokes.map((a, i) => (
        <group key={`s${i}`} rotation={[0, a, 0]}>
          <Box p={[0, 0.06, R / 2]} s={[0.03, 0.025, R]} m={M.black} />
          <Ico p={[0, 0.025, R]} r={0.025} m={M.black} detail={0} />
        </group>
      ))}
      <Cyl p={[0, 0.06 + (seatY - 0.1) / 2, 0]} rt={0.022} h={seatY - 0.1} m={M.steel} seg={12} />
      <Box p={[0, seatY, 0.02]} s={[W * 0.85, 0.08, D * 0.8]} m={M.fabric} soft={0.03} />
      <Box p={[0, seatY + 0.08, -D / 2 + 0.06]} s={[0.04, 0.2, 0.03]} m={M.black} />
      <Box p={[0, seatY + 0.1 + backH / 2, -D / 2 + 0.08]} s={[W * 0.8, backH, 0.05]} r={[-0.08, 0, 0]} m={M.fabricDark} soft={0.025} />
    </group>
  );
}

// ---------------------------------------------------------------- kitchen

function KitchenBase({ W, D, H, M, variant }: BP & { variant: "base" | "sink" | "hob" }) {
  const kick = 0.1;
  const ct = 0.03;
  const bodyH = H - ct - kick;
  const front = D / 2 - 0.03;
  const n = Math.max(1, Math.round(W / 0.5));
  const extra: ReactNode[] = [];
  if (variant === "sink") {
    const sw = Math.min(0.78, W * 0.8);
    const sd = Math.min(0.45, D * 0.75);
    const dbl = sw >= 0.7;
    extra.push(<Box key="rim" p={[0, H + 0.002, 0.02]} s={[sw, 0.004, sd]} m={M.steel} cast={false} />);
    if (dbl) {
      const bw = (sw - 0.07) / 2;
      extra.push(<Box key="b1" p={[-bw / 2 - 0.0125, H + 0.0045, 0.02]} s={[bw, 0.003, sd - 0.05]} m={M.steelDark} cast={false} />);
      extra.push(<Box key="b2" p={[bw / 2 + 0.0125, H + 0.0045, 0.02]} s={[bw, 0.003, sd - 0.05]} m={M.steelDark} cast={false} />);
    } else {
      extra.push(<Box key="b1" p={[0, H + 0.0045, 0.02]} s={[sw - 0.05, 0.003, sd - 0.05]} m={M.steelDark} cast={false} />);
    }
    extra.push(<Cyl key="tap" p={[0, H + 0.14, -D / 2 + 0.08]} rt={0.015} h={0.28} m={M.steel} seg={12} />);
    extra.push(<Box key="spout" p={[0, H + 0.27, -D / 2 + 0.16]} s={[0.022, 0.022, 0.16]} m={M.steel} />);
  } else if (variant === "hob") {
    const hw = Math.min(0.75, W * 0.85);
    const hd = Math.min(0.5, D * 0.8);
    extra.push(<Box key="glass" p={[0, H + 0.003, 0.01]} s={[hw, 0.006, hd]} m={M.hob} cast={false} />);
    const pts: [number, number, number][] =
      hw < 0.55
        ? [
            [0, -hd * 0.22, 0.07],
            [0, hd * 0.22, 0.06],
          ]
        : [
            [-hw * 0.25, -hd * 0.22, 0.08],
            [hw * 0.25, -hd * 0.22, 0.06],
            [-hw * 0.25, hd * 0.22, 0.06],
            [hw * 0.25, hd * 0.22, 0.08],
          ];
    pts.forEach(([x, z, r], i) =>
      extra.push(<Ring key={`r${i}`} p={[x, H + 0.008, z + 0.01]} r={r} tube={0.006} m={M.burner} rot={[Math.PI / 2, 0, 0]} />),
    );
    for (let i = 0; i < 3; i++) {
      const y = kick + (bodyH * (i + 1)) / 3.2;
      extra.push(<Box key={`dr${i}`} p={[0, y, front]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />);
    }
  }
  return (
    <group>
      <Box p={[0, kick / 2, -0.04]} s={[W, kick, D - 0.08]} m={M.gap} />
      <Box p={[0, kick + bodyH / 2, -0.015]} s={[W, bodyH, D - 0.03]} m={M.cabinet} />
      <Box p={[0, H - ct / 2, 0]} s={[W, ct, D]} m={M.counter} />
      <Box p={[0, H - ct - 0.03, front]} s={[W - 0.004, 0.014, 0.006]} m={M.gap} cast={false} />
      {variant !== "hob" && splits(W, n, kick + 0.005, H - ct - 0.045, front, M, "s")}
      {extra}
    </group>
  );
}

function KitchenWall({ W, D, H, M }: BP) {
  const n = Math.max(1, Math.round(W / 0.5));
  return (
    <group>
      <Box p={[0, H / 2, 0]} s={[W, H, D]} m={M.cabinet} />
      {splits(W, n, 0.005, H - 0.005, D / 2, M, "s")}
      <Box p={[0, 0.035, D / 2]} s={[W - 0.01, 0.012, 0.006]} m={M.gap} cast={false} />
      <Box p={[0, -0.004, D / 2 - 0.05]} s={[W - 0.04, 0.008, 0.02]} m={M.led} cast={false} />
    </group>
  );
}

function TallUnit({ W, D, H, M, oven }: BP & { oven?: boolean }) {
  const plinth = 0.1;
  const n = Math.max(1, Math.round(W / 0.5));
  const split = plinth + (H - plinth) * 0.62;
  const fz = D / 2;
  const ovenOn = oven && W >= 0.55;
  return (
    <group>
      <Box p={[0, plinth / 2, -0.04]} s={[W, plinth, D - 0.08]} m={M.gap} />
      <Box p={[0, plinth + (H - plinth) / 2, 0]} s={[W, H - plinth, D]} m={M.cabinet} />
      <Box p={[0, split, fz]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />
      {!ovenOn && splits(W, n, plinth + 0.005, H - 0.005, fz, M, "s")}
      {ovenOn && (
        <>
          {splits(W, n, split + 0.005, H - 0.005, fz, M, "u")}
          <Box p={[0, plinth + 0.95, fz + 0.002]} s={[W - 0.04, 0.58, 0.006]} m={M.darkGlass} cast={false} />
          <Box p={[0, plinth + 1.2, fz + 0.015]} s={[W - 0.14, 0.015, 0.02]} m={M.steel} />
          <Box p={[0, plinth + 0.62, fz]} s={[W - 0.01, 0.005, 0.006]} m={M.gap} cast={false} />
        </>
      )}
      {Array.from({ length: ovenOn ? 0 : n }, (_, i) => {
        const dw = W / n;
        const x = -W / 2 + i * dw + (n === 1 || i % 2 === 0 ? dw - 0.05 : 0.05);
        return <Box key={`h${i}`} p={[x, split - 0.25, fz + 0.012]} s={[0.012, 0.28, 0.016]} m={M.metal} />;
      })}
    </group>
  );
}

function Island({ W, D, H, M }: BP) {
  const kick = 0.1;
  const ct = 0.04;
  const over = Math.min(0.3, D * 0.35);
  const cd = D - over - 0.02;
  const cz = -D / 2 + 0.02 + cd / 2;
  const n = Math.max(1, Math.round(W / 0.5));
  const back = -D / 2 + 0.02;
  return (
    <group>
      <Box p={[0, kick / 2, cz]} s={[W - 0.1, kick, cd - 0.1]} m={M.gap} />
      <Box p={[0, kick + (H - ct - kick) / 2, cz]} s={[W - 0.04, H - ct - kick, cd]} m={M.cabinet} />
      <Box p={[0, H - ct / 2, 0]} s={[W, ct, D]} m={M.counter} />
      {Array.from({ length: n - 1 }, (_, i) => (
        <Box
          key={`g${i}`}
          p={[-(W - 0.04) / 2 + ((i + 1) * (W - 0.04)) / n, kick + (H - ct - kick) / 2, back]}
          s={[0.005, H - ct - kick - 0.01, 0.006]}
          m={M.gap}
          cast={false}
        />
      ))}
    </group>
  );
}

function Fridge({ W, D, H, M }: BP) {
  const fz = D / 2 - 0.02;
  const french = W >= 0.8;
  const hy = french ? H * 0.38 : H * 0.3;
  return (
    <group>
      <Box p={[0, H / 2, -0.01]} s={[W, H, D - 0.02]} m={M.fridge} />
      <Box p={[0, hy, fz]} s={[W - 0.004, 0.006, 0.006]} m={M.gap} cast={false} />
      {french ? (
        <>
          <Box p={[0, hy + (H - hy) / 2, fz]} s={[0.006, H - hy - 0.004, 0.006]} m={M.gap} cast={false} />
          <Box p={[-0.04, hy + (H - hy) * 0.5, D / 2 - 0.01]} s={[0.02, 0.5, 0.02]} m={M.steelDark} />
          <Box p={[0.04, hy + (H - hy) * 0.5, D / 2 - 0.01]} s={[0.02, 0.5, 0.02]} m={M.steelDark} />
          <Box p={[0, hy - 0.08, D / 2 - 0.01]} s={[W * 0.5, 0.02, 0.02]} m={M.steelDark} />
        </>
      ) : (
        <>
          <Box p={[W / 2 - 0.06, hy + (H - hy) * 0.45, D / 2 - 0.01]} s={[0.02, 0.5, 0.02]} m={M.steelDark} />
          <Box p={[W / 2 - 0.06, hy - 0.15, D / 2 - 0.01]} s={[0.02, 0.22, 0.02]} m={M.steelDark} />
        </>
      )}
    </group>
  );
}

function Washer({ W, D, H, M, y0 = 0 }: BP & { y0?: number }) {
  const r = Math.min(W, H) * 0.3;
  const cy = y0 + H * 0.45;
  return (
    <group>
      <Box p={[0, y0 + H / 2, 0]} s={[W - 0.004, H - 0.004, D]} m={M.white} />
      <Box p={[0, y0 + H - 0.07, D / 2 + 0.001]} s={[W - 0.02, 0.1, 0.004]} m={M.panel} cast={false} />
      <Cyl p={[W / 2 - 0.12, y0 + H - 0.07, D / 2 + 0.01]} rt={0.03} h={0.02} r={[Math.PI / 2, 0, 0]} m={M.steel} seg={16} />
      <Ring p={[0, cy, D / 2 + 0.01]} r={r} tube={0.022} m={M.steel} />
      <Cyl p={[0, cy, D / 2 + 0.006]} rt={r - 0.01} h={0.012} r={[Math.PI / 2, 0, 0]} m={M.darkGlass} seg={32} cast={false} />
    </group>
  );
}

function ShoeCabinet({ W, D, H, M, floating }: BP & { floating: boolean }) {
  const plinth = floating ? 0 : 0.08;
  const topT = H < 1.3 ? 0.02 : 0;
  const bodyH = H - plinth - topT;
  const n = Math.max(1, Math.round(W / 0.45));
  const slats = Math.min(5, Math.max(2, Math.floor(bodyH / 0.15)));
  return (
    <group>
      {!floating && <Box p={[0, plinth / 2, -0.03]} s={[W - 0.04, plinth, D - 0.06]} m={M.gap} />}
      <Box p={[0, plinth + bodyH / 2, 0]} s={[W, bodyH, D]} m={M.cabinet} />
      {topT > 0 && <Box p={[0, H - topT / 2, 0]} s={[W + 0.01, topT, D + 0.01]} m={M.wood} />}
      {splits(W, n, plinth + 0.005, plinth + bodyH - 0.005, D / 2, M, "s")}
      {Array.from({ length: slats }, (_, i) => (
        <Box key={`v${i}`} p={[0, plinth + 0.08 + i * 0.04, D / 2]} s={[W - 0.03, 0.008, 0.006]} m={M.gap} cast={false} />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- bath

function Toilet({ W, D, H, M }: BP) {
  const cd = Math.min(0.2, D * 0.28);
  const bowlR = W * 0.45;
  const bowlD = D - cd;
  const sz = (bowlD * 0.475) / bowlR;
  const bz = -D / 2 + cd + bowlD / 2 - 0.02;
  return (
    <group>
      <Box p={[0, 0.19, -D / 2 + cd * 0.45]} s={[W * 0.5, 0.38, cd * 0.8]} m={M.porcelain} />
      <Cyl p={[0, 0.15, bz]} rt={W * 0.28} rb={W * 0.3} h={0.3} s={[1, 1, sz]} m={M.porcelain} seg={24} />
      <Cyl p={[0, 0.34, bz]} rt={bowlR} rb={W * 0.32} h={0.1} s={[1, 1, sz]} m={M.porcelain} seg={32} />
      <Cyl p={[0, 0.405, bz]} rt={bowlR} h={0.03} s={[1, 1, sz]} m={M.white} seg={32} />
      <Box p={[0, 0.38 + (H - 0.38) / 2, -D / 2 + cd / 2]} s={[W * 0.9, H - 0.38, cd]} m={M.porcelain} />
      <Cyl p={[0, H + 0.004, -D / 2 + cd / 2]} rt={0.025} h={0.008} m={M.steel} seg={16} />
    </group>
  );
}

function Vanity({ W, D, H, M }: BP) {
  const topT = 0.04;
  const cabH = Math.min(0.41, H * 0.5);
  const br = Math.min(0.22, W * 0.3, D * 0.45);
  return (
    <group>
      <Box p={[0, H - topT - cabH / 2, 0]} s={[W, cabH, D]} m={M.cabinet} />
      <Box p={[0, H - topT / 2, 0]} s={[W, topT, D]} m={M.white} />
      {W > 0.6 && <Box p={[0, H - topT - cabH / 2, D / 2]} s={[0.005, cabH - 0.01, 0.006]} m={M.gap} cast={false} />}
      <Box p={[0, H - topT - 0.03, D / 2]} s={[W - 0.01, 0.012, 0.006]} m={M.gap} cast={false} />
      <Cyl p={[0, H + 0.06, 0.02]} rt={br} rb={br * 0.7} h={0.12} s={[1, 1, 0.75]} m={M.porcelain} seg={32} />
      <Cyl p={[0, H + 0.121, 0.02]} rt={br - 0.014} h={0.002} s={[1, 1, 0.75]} m={M.panel} seg={32} cast={false} />
      <Cyl p={[0, H + 0.1, -D / 2 + 0.06]} rt={0.014} h={0.2} m={M.steel} seg={12} />
      <Box p={[0, H + 0.195, -D / 2 + 0.11]} s={[0.02, 0.02, 0.12]} m={M.steel} />
    </group>
  );
}

function ShowerScreen({ W, D, H, M }: BP) {
  const t = Math.min(Math.max(D, 0.008), 0.012);
  return (
    <group>
      <Box p={[0, H / 2, 0]} s={[W, H - 0.02, t]} m={M.glass} cast={false} />
      <Box p={[0, 0.01, 0]} s={[W, 0.02, 0.03]} m={M.steel} cast={false} />
      <Box p={[0, H - 0.0075, 0]} s={[W, 0.015, 0.02]} m={M.steel} cast={false} />
      <Box p={[-W / 2 + 0.0125, H / 2, 0]} s={[0.025, H, 0.03]} m={M.steel} cast={false} />
    </group>
  );
}

function MirrorCabinet({ W, D, H, M }: BP) {
  return (
    <group>
      <Box p={[0, H / 2, 0]} s={[W, H, D]} m={M.cabinet} />
      <Box p={[0, H / 2, D / 2 + 0.002]} s={[W - 0.01, H - 0.01, 0.004]} m={M.mirror} />
      {W > 0.6 && <Box p={[0, H / 2, D / 2 + 0.004]} s={[0.004, H - 0.012, 0.002]} m={M.gap} cast={false} />}
      <Box p={[0, 0.003, D / 2 - 0.04]} s={[W - 0.04, 0.006, 0.02]} m={M.led} cast={false} />
    </group>
  );
}

// ---------------------------------------------------------------- soft furnishing & lighting

function Curtain({ W, D, H, M }: BP) {
  const ph = H - 0.04;
  const depth = Math.min(0.07, Math.max(0.03, D * 0.6));
  return (
    <group>
      <Cyl p={[0, H - 0.015, 0]} rt={0.012} h={W + 0.06} r={[0, 0, Math.PI / 2]} m={M.metal} seg={12} />
      <mesh position={[0, ph / 2, 0]} geometry={pleatGeometry(W, ph, 0.12, depth)} material={M.sheer} castShadow receiveShadow />
    </group>
  );
}

function Pendant({ W, H, M, cord }: BP & { cord: number }) {
  return (
    <group>
      <Cyl p={[0, H / 2, 0]} rt={W * 0.12} rb={W / 2} h={H} m={M.pendantShade} seg={32} open />
      <Cyl p={[0, H - 0.005, 0]} rt={W * 0.12} h={0.01} m={M.pendantShade} seg={24} />
      <Ico p={[0, H * 0.25, 0]} r={Math.min(0.04, W * 0.12)} m={M.bulb} />
      {cord > 0.01 && (
        <>
          <Cyl p={[0, H + cord / 2, 0]} rt={0.003} h={cord} m={M.black} seg={6} cast={false} />
          <Cyl p={[0, H + cord - 0.01, 0]} rt={0.05} h={0.02} m={M.metal} seg={20} />
        </>
      )}
    </group>
  );
}

function CeilingFan({ W, H, M, cord }: BP & { cord: number }) {
  const bl = Math.max(W / 2 - 0.08, 0.1);
  const motorH = Math.min(0.14, H * 0.6);
  return (
    <group>
      <Cyl p={[0, H * 0.5, 0]} rt={0.1} h={motorH} m={M.metal} seg={24} />
      {[0, 1, 2].map((i) => (
        <group key={i} rotation={[0, (i * 2 * Math.PI) / 3, 0]}>
          <Box p={[0, H * 0.45, 0.08 + bl / 2]} s={[0.13, 0.012, bl]} r={[0, 0, 0.12]} m={M.wood} />
        </group>
      ))}
      <Cyl p={[0, H * 0.5 - motorH / 2 - 0.025, 0]} rt={0.08} rb={0.06} h={0.05} m={M.led} seg={24} cast={false} />
      {cord > 0.01 && (
        <>
          <Cyl p={[0, H + cord / 2, 0]} rt={0.012} h={cord} m={M.metal} seg={8} />
          <Cyl p={[0, H + cord - 0.02, 0]} rt={0.07} h={0.04} m={M.metal} seg={20} />
        </>
      )}
      <Cyl p={[0, (H * 0.5 + motorH / 2 + H) / 2, 0]} rt={0.012} h={Math.max(H * 0.5 - motorH / 2, 0.01)} m={M.metal} seg={8} />
    </group>
  );
}

function FloorLamp({ W, D, H, M }: BP) {
  const m = Math.min(W, D);
  const poleH = Math.max(H - 0.32, 0.1);
  return (
    <group>
      <Cyl p={[0, 0.0125, 0]} rt={m * 0.35} h={0.025} m={M.metal} seg={24} />
      <Cyl p={[0, 0.025 + poleH / 2, 0]} rt={0.012} h={poleH} m={M.metal} seg={10} />
      <Cyl p={[0, H - 0.15, 0]} rt={m * 0.38} rb={m * 0.45} h={0.3} m={M.shade} seg={28} open />
      <Ico p={[0, H - 0.2, 0]} r={0.035} m={M.bulb} />
    </group>
  );
}

// ---------------------------------------------------------------- curves & arches

const k = (...n: number[]) => n.map((v) => v.toFixed(4)).join("|");
const rect = (w: number, h: number): P2[] => [
  { x: -w / 2, y: 0 },
  { x: w / 2, y: 0 },
  { x: w / 2, y: h },
  { x: -w / 2, y: h },
];

function Shape({ g, m, y = 0, z = 0, cast = true }: { g: THREE.BufferGeometry; m: THREE.Material; y?: number; z?: number; cast?: boolean }) {
  return <mesh position={[0, y, z]} geometry={g} material={m} castShadow={cast} receiveShadow />;
}

// Plaster arch fitted inside a square doorway: two slim jambs and a curved head.
function ArchFrame({ W, D, H, M }: BP) {
  const jamb = Math.min(0.06, W * 0.08);
  return <Shape g={facadeGeometry(`arch|${k(W, D, H)}`, archFrameOutline(W, H, jamb, 0.04), D)} m={M.plaster} />;
}

function ArchNiche({ W, D, H, M }: BP) {
  const side = Math.min(0.12, W * 0.15);
  const y0 = Math.min(0.15, H * 0.1);
  const ow = W - 2 * side;
  const oh = H - 2 * y0;
  const back = 0.02;
  const spring = y0 + oh - Math.min(ow / 2, oh);
  const n = spring - y0 > 0.9 ? 2 : spring - y0 > 0.45 ? 1 : 0;
  const ys = Array.from({ length: n }, (_, i) => y0 + ((spring - y0) * (i + 1)) / (n + 1));
  const sd = D - back - 0.02;
  const sz = -D / 2 + back + sd / 2;
  return (
    <group>
      <Shape g={facadeGeometry(`niche|${k(W, D, H)}`, rect(W, H), D - back, [archOutline(ow, oh, y0)])} m={M.plaster} z={back / 2} />
      <Box p={[0, H / 2, -D / 2 + back / 2]} s={[W, H, back]} m={M.wood} />
      {ys.map((y, i) => (
        <group key={i}>
          <Box p={[0, y, sz]} s={[ow, 0.025, sd]} m={M.wood} />
          <Box p={[0, y - 0.016, sz + sd / 2 - 0.03]} s={[ow - 0.04, 0.006, 0.012]} m={M.led} cast={false} />
        </group>
      ))}
      {n > 0 && <Cyl p={[ow * 0.2, ys[0] + 0.0125 + 0.09, sz]} rt={Math.min(0.05, sd * 0.3)} rb={Math.min(0.035, sd * 0.25)} h={0.18} m={M.pot} seg={20} />}
    </group>
  );
}

// Curved partition: a plastered board wall on an arc. Low walls get a rounded timber cap.
function CurvedWall({ W, D, H, M }: BP) {
  const t = Math.min(0.1, D * 0.8, W * 0.2);
  const low = H < 1.5;
  const capT = 0.03;
  const bodyH = low ? H - capT : H;
  const { R, half, cy } = bulge(W, D, t);
  const e = 0.015;
  return (
    <group>
      <Shape g={prismGeometry(`cwall|${k(W, D, bodyH, t)}`, bulgeBand(W, D, t), bodyH)} m={M.plaster} />
      {low && <Shape g={prismGeometry(`ccap|${k(W, D, t)}`, sector(0, cy, R + e, R - t - e, -half - e / R, half + e / R, 1, 40), capT, 0.012)} m={M.wood} y={bodyH} />}
    </group>
  );
}

function CurvedPanel({ W, D, H, M }: BP) {
  const t = Math.min(0.06, D * 0.8);
  const reed = Math.min(0.012, t * 0.3);
  return <Shape g={prismGeometry(`flute|${k(W, D, H, t)}`, reededBand(W, D, t, 0.045, reed), H)} m={M.wood} />;
}

// Armless sofa on an arc, wrapping around the coffee table in front of it.
function SofaCurved({ W, D, H, M }: BP) {
  const legH = 0.07;
  const baseTop = 0.3;
  const seatTop = 0.44;
  const seat = Math.min(0.85, D * 0.8);
  const { R, half, cy } = cup(W, D, seat);
  const bt = Math.min(0.2, seat * 0.25);
  const n = W > 2.2 ? 4 : W > 1.5 ? 3 : 2;
  const span = (2 * half) / n;
  const gap = 0.012 / R;
  const key = k(W, D, H);
  const legAt = (r: number, a: number): V3 => [r * Math.sin(a), legH / 2, cy - r * Math.cos(a)];
  const la = half - 0.1 / R;
  return (
    <group>
      <Shape g={prismGeometry(`scb|${key}`, sector(0, cy, R, R - seat, -half, half, -1, 48), baseTop - legH, 0.025)} m={M.fabricDark} y={legH} />
      <Shape g={prismGeometry(`scr|${key}`, sector(0, cy, R, R - bt, -half, half, -1, 48), H - legH, 0.04)} m={M.fabric} y={legH} />
      {Array.from({ length: n }, (_, i) => {
        const a0 = -half + span * i + gap / 2;
        const a1 = a0 + span - gap;
        return (
          <group key={i}>
            <Shape g={prismGeometry(`scs|${key}|${i}`, sector(0, cy, R - bt - 0.005, R - seat + 0.01, a0, a1, -1, 16), seatTop - baseTop, 0.05)} m={M.fabric} y={baseTop} />
            <Shape g={prismGeometry(`scc|${key}|${i}`, sector(0, cy, R - bt, R - bt - 0.14, a0 + gap, a1 - gap, -1, 16), H - seatTop - 0.04, 0.05)} m={M.fabric} y={seatTop} />
          </group>
        );
      })}
      {[R - 0.08, R - seat + 0.08].flatMap((r) => [-la, la].map((a) => <Box key={`${r}${a}`} p={legAt(r, a)} s={[0.035, legH, 0.035]} m={M.woodDark} />))}
    </group>
  );
}

function IslandCurved({ W, D, H, M }: BP) {
  const kick = 0.1;
  const ct = 0.04;
  const key = k(W, D, H);
  const bodyH = H - ct - kick;
  const straight = W - Math.min(D, W);
  const n = Math.max(1, Math.round(straight / 0.5));
  return (
    <group>
      <Shape g={prismGeometry(`ik|${key}`, roundEnd(W, D, 0.08), kick)} m={M.gap} />
      <Shape g={prismGeometry(`ib|${key}`, roundEnd(W, D, 0.03), bodyH)} m={M.cabinet} y={kick} />
      <Shape g={prismGeometry(`it|${key}`, roundEnd(W, D), ct, 0.006)} m={M.counter} y={H - ct} />
      {Array.from({ length: n }, (_, i) => (
        <Box key={i} p={[-W / 2 + 0.03 + ((i + 1) * straight) / n, kick + bodyH / 2, -D / 2 + 0.03]} s={[0.005, bodyH - 0.01, 0.006]} m={M.gap} cast={false} />
      ))}
    </group>
  );
}

// Quarter-round open shelves that finish the end of a cabinet run: flat back, and a flat side against
// the cabinet (the left side, or the right when mirrored).
function ShelvesCurved({ W, D, H, M, mirror = false }: BP & { mirror?: boolean }) {
  const t = 0.025;
  const n = Math.max(2, Math.round(H / 0.4) + 1);
  const ys = Array.from({ length: n }, (_, i) => (i * (H - t)) / (n - 1));
  const g = prismGeometry(`qs|${k(W, D)}|${mirror ? "l" : "r"}`, quarterRound(W, D, mirror), t);
  const p = 0.018;
  const s = mirror ? -1 : 1;
  return (
    <group>
      {ys.map((y, i) => (
        <Shape key={i} g={g} m={M.wood} y={y} />
      ))}
      <Box p={[0, H / 2, -D / 2 + p / 2]} s={[W, H, p]} m={M.cabinet} />
      <Box p={[s * (-W / 2 + p / 2), H / 2, 0]} s={[p, H, D]} m={M.cabinet} />
      {n > 2 && <Cyl p={[s * (-W / 2 + W * 0.32), ys[1] + t + 0.07, -D / 2 + D * 0.32]} rt={Math.min(0.06, W * 0.15)} rb={Math.min(0.045, W * 0.12)} h={0.14} m={M.pot} seg={16} />}
      {n > 3 && <Box p={[s * (-W / 2 + W * 0.25), ys[2] + t + 0.1, -D / 2 + D * 0.25]} s={[Math.min(0.18, W * 0.35), 0.2, Math.min(0.14, D * 0.35)]} m={M.books[3]} />}
    </group>
  );
}

function MirrorArch({ W, D, H, M }: BP) {
  const f = Math.min(0.025, W * 0.05);
  const fd = Math.min(0.03, D);
  const inner = archOutline(W - 2 * f, H - 2 * f, f);
  return (
    <group>
      <Shape g={facadeGeometry(`maf|${k(W, H, fd)}`, archOutline(W, H), fd, [inner])} m={M.metal} />
      <Shape g={facadeGeometry(`mag|${k(W, H)}`, inner, 0.006)} m={M.mirror} cast={false} />
    </group>
  );
}

function RugRound({ W, D, M }: BP) {
  return (
    <group>
      <Shape g={prismGeometry(`rr|${k(W, D)}`, ellipse(W - 0.01, D - 0.01, 64), 0.012, 0.005)} m={M.rug} cast={false} />
      <Shape g={prismGeometry(`rri|${k(W, D)}`, ellipse(Math.max(W - 0.24, 0.02), Math.max(D - 0.24, 0.02), 64), 0.0125)} m={M.rugInner} cast={false} />
    </group>
  );
}

// ---------------------------------------------------------------- entry point

export function Furniture3D({ item, kind, look, ceilingM }: { item: Item; kind: FurnitureKind; look: Look; ceilingM: number }) {
  const M = useMemo(
    () => makeMats(look),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [look.wood, look.woodDark, look.fabric, look.fabric2, look.metal, look.cabinet, look.counter, look.accent, look.white, look.wall, look.cabinetFinish?.id, look.counterFinish?.id],
  );
  const W = Math.max(item.w, 10) / 1000;
  const D = Math.max(item.d, 5) / 1000;
  const H = Math.max(item.h, 5) / 1000;
  const elevM = (item.elevation ?? 0) / 1000;
  const cord = Math.max(ceilingM - elevM - H, 0);
  const p: BP = { W, D, H, M };

  switch (kind) {
    case "bed":
      return <Bed {...p} />;
    case "platformBed":
      return <Bed {...p} platform />;
    case "wardrobe":
      return <Wardrobe {...p} />;
    case "sofa":
      return <Sofa {...p} />;
    case "sofaL":
      return <SofaL {...p} />;
    case "armchair":
      return <Sofa {...p} seats={1} />;
    case "coffeeTable":
      return <Table {...p} topT={0.04} legT={0.04} inset={0.04} shelf />;
    case "sideTable":
      return <Table {...p} topT={0.025} legT={0.025} inset={0.03} />;
    case "bedside":
      return <Bedside {...p} />;
    case "dresser":
      return <Dresser {...p} />;
    case "tvConsole":
      return <TvConsole {...p} floating={elevM > 0.05} />;
    case "tv":
      return <Tv {...p} />;
    case "featureWall":
      return <FeatureWall {...p} />;
    case "diningTable":
      return <Table {...p} topT={0.035} legT={0.055} inset={0.06} />;
    case "diningChair":
      return <DiningChair {...p} />;
    case "bench":
      return <Bench {...p} />;
    case "desk":
      return <Desk {...p} />;
    case "officeChair":
      return <OfficeChair {...p} />;
    case "bookshelf":
      return <Bookshelf {...p} />;
    case "shelves":
      return <Shelves {...p} />;
    case "kitchenBase":
      return <KitchenBase {...p} variant="base" />;
    case "kitchenSink":
      return <KitchenBase {...p} variant="sink" />;
    case "kitchenHob":
      return <KitchenBase {...p} variant="hob" />;
    case "kitchenWall":
      return <KitchenWall {...p} />;
    case "kitchenTall":
      return <TallUnit {...p} oven />;
    case "island":
      return <Island {...p} />;
    case "fridge":
      return <Fridge {...p} />;
    case "washer":
      return <Washer {...p} />;
    case "washerDryerStack":
      return (
        <group>
          <Washer {...p} H={H / 2} />
          <Washer {...p} H={H / 2} y0={H / 2} />
        </group>
      );
    case "utilityCabinet":
      return <TallUnit {...p} />;
    case "shoeCabinet":
      return <ShoeCabinet {...p} floating={elevM > 0.05} />;
    case "rug":
      return <Rug {...p} />;
    case "plant":
      return <Plant {...p} />;
    case "pendant":
      return <Pendant {...p} cord={cord} />;
    case "ceilingFan":
      return <CeilingFan {...p} cord={cord} />;
    case "floorLamp":
      return <FloorLamp {...p} />;
    case "toilet":
      return <Toilet {...p} />;
    case "vanity":
      return <Vanity {...p} />;
    case "showerScreen":
      return <ShowerScreen {...p} />;
    case "mirrorCabinet":
      return <MirrorCabinet {...p} />;
    case "curtain":
      return <Curtain {...p} />;
    case "archFrame":
      return <ArchFrame {...p} />;
    case "archNiche":
      return <ArchNiche {...p} />;
    case "curvedWall":
      return <CurvedWall {...p} />;
    case "curvedPanel":
      return <CurvedPanel {...p} />;
    case "sofaCurved":
      return <SofaCurved {...p} />;
    case "islandCurved":
      return <IslandCurved {...p} />;
    case "shelvesCurved":
      return <ShelvesCurved {...p} />;
    case "shelvesCurvedLeft":
      return <ShelvesCurved {...p} mirror />;
    case "mirrorArch":
      return <MirrorArch {...p} />;
    case "rugRound":
      return <RugRound {...p} />;
    default:
      return <Box p={[0, H / 2, 0]} s={[W, H, D]} m={M.cabinet} />;
  }
}
