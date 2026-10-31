import type { ReactNode } from "react";
import { bulgeBand, cup, ellipse, quarterRound, reededBand, roundEnd, sector, toPath } from "@/lib/curves";
import type { FurnitureKind, Item, Look } from "@/lib/types";

// Local plan coords in mm, centred at 0,0. Back at -y, front at +y.

const INK = "#3b3a36";
const SELECT = "#0f766e";
const NSS = "non-scaling-stroke";

function parseHex(hex: string): [number, number, number] | null {
  let h = (hex || "").replace("#", "").trim();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

// Mix a colour toward white (amount 0 = original, 1 = white).
function tint(hex: string, amount: number): string {
  const c = parseHex(hex) ?? [200, 200, 200];
  const [r, g, b] = c.map((v) => Math.round(v + (255 - v) * amount));
  return `rgb(${r}, ${g}, ${b})`;
}

interface Paint {
  fill?: string;
  stroke?: string;
  sw?: number;
  dash?: string;
  opacity?: number;
}

function R({ x, y, w, h, rx, fill, stroke, sw, dash, opacity }: { x: number; y: number; w: number; h: number; rx?: number } & Paint) {
  return (
    <rect
      x={x}
      y={y}
      width={Math.max(w, 1)}
      height={Math.max(h, 1)}
      rx={rx}
      fill={fill ?? "none"}
      stroke={stroke ?? INK}
      strokeWidth={sw ?? 1}
      strokeDasharray={dash}
      opacity={opacity}
      vectorEffect={NSS}
    />
  );
}

function L({ x1, y1, x2, y2, stroke, sw, dash, opacity }: { x1: number; y1: number; x2: number; y2: number } & Paint) {
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={stroke ?? INK}
      strokeWidth={sw ?? 1}
      strokeDasharray={dash}
      opacity={opacity}
      vectorEffect={NSS}
    />
  );
}

function E({ cx, cy, rx, ry, fill, stroke, sw, dash, opacity }: { cx: number; cy: number; rx: number; ry: number } & Paint) {
  return (
    <ellipse
      cx={cx}
      cy={cy}
      rx={Math.max(rx, 1)}
      ry={Math.max(ry, 1)}
      fill={fill ?? "none"}
      stroke={stroke ?? INK}
      strokeWidth={sw ?? 1}
      strokeDasharray={dash}
      opacity={opacity}
      vectorEffect={NSS}
    />
  );
}

function P({ d, fill, stroke, sw, dash, opacity }: { d: string } & Paint) {
  return (
    <path
      d={d}
      fill={fill ?? "none"}
      stroke={stroke ?? INK}
      strokeWidth={sw ?? 1}
      strokeDasharray={dash}
      opacity={opacity}
      strokeLinejoin="round"
      vectorEffect={NSS}
    />
  );
}

const nearSquare = (w: number, d: number) => Math.abs(w - d) < 50;

function bed(w: number, d: number, look: Look, platform: boolean): ReactNode {
  const x0 = -w / 2;
  const y0 = -d / 2;
  const x1 = w / 2;
  const y1 = d / 2;
  const hb = platform ? 0 : Math.min(80, d * 0.05);
  const m = platform ? 70 : 25;
  const mx0 = x0 + m;
  const mx1 = x1 - m;
  const my0 = y0 + hb + (platform ? 60 : 15);
  const my1 = y1 - m;
  const n = w >= 1200 ? 2 : 1;
  const gap = 50;
  const pw = (mx1 - mx0 - gap * (n + 1)) / n;
  const ph = Math.min(320, d * 0.16);
  const dy = my0 + ph + 170;
  const fold = Math.min(260, (mx1 - mx0) * 0.25);
  return (
    <>
      <R x={x0} y={y0} w={w} h={d} rx={20} fill={tint(look.wood, 0.7)} />
      {hb > 0 && <R x={x0} y={y0} w={w} h={hb} fill={tint(look.fabric, 0.4)} />}
      <R x={mx0} y={my0} w={mx1 - mx0} h={my1 - my0} rx={40} fill="#ffffff" />
      {Array.from({ length: n }, (_, i) => (
        <R key={i} x={mx0 + gap + i * (pw + gap)} y={my0 + 40} w={pw} h={ph} rx={60} fill="#fbfaf7" sw={0.9} />
      ))}
      <R x={mx0} y={dy} w={mx1 - mx0} h={my1 - dy} rx={30} fill={tint(look.fabric2, 0.55)} />
      <L x1={mx0} y1={dy + 150} x2={mx1} y2={dy + 150} sw={0.75} opacity={0.6} />
      <P d={`M ${mx1 - fold} ${my1} L ${mx1} ${my1 - fold} L ${mx1} ${my1} Z`} fill="#ffffff" sw={0.9} />
    </>
  );
}

function sofa(w: number, d: number, look: Look, seats: number): ReactNode {
  const x0 = -w / 2;
  const y0 = -d / 2;
  const x1 = w / 2;
  const y1 = d / 2;
  const aw = Math.min(180, w * 0.1);
  const bt = Math.min(220, d * 0.25);
  const inner = w - 2 * aw;
  const band = tint(look.fabric, 0.45);
  return (
    <>
      <R x={x0} y={y0} w={w} h={d} rx={40} fill={tint(look.fabric, 0.65)} />
      <R x={x0 + aw} y={y0} w={inner} h={bt} rx={20} fill={band} />
      <R x={x0} y={y0} w={aw} h={d} rx={40} fill={band} />
      <R x={x1 - aw} y={y0} w={aw} h={d} rx={40} fill={band} />
      {Array.from({ length: Math.max(0, seats - 1) }, (_, i) => {
        const x = x0 + aw + ((i + 1) * inner) / seats;
        return <L key={i} x1={x} y1={y0 + bt} x2={x} y2={y1 - 15} sw={0.9} />;
      })}
    </>
  );
}

function sofaL(w: number, d: number, look: Look): ReactNode {
  const x0 = -w / 2;
  const y0 = -d / 2;
  const x1 = w / 2;
  const y1 = d / 2;
  const aw = Math.min(180, w * 0.08);
  const bt = Math.min(220, d * 0.18);
  const d0 = Math.min(950, d * 0.6);
  const cw = Math.min(900, Math.max(600, w * 0.33));
  const band = tint(look.fabric, 0.45);
  const midX = x0 + aw + (w - aw - cw) / 2;
  return (
    <>
      <P d={`M ${x0} ${y0} H ${x1} V ${y1} H ${x1 - cw} V ${y0 + d0} H ${x0} Z`} fill={tint(look.fabric, 0.65)} />
      <R x={x0 + aw} y={y0} w={w - 2 * aw} h={bt} rx={20} fill={band} />
      <R x={x0} y={y0} w={aw} h={d0} rx={40} fill={band} />
      <R x={x1 - aw} y={y0} w={aw} h={d} rx={40} fill={band} />
      <L x1={x1 - cw} y1={y0 + bt} x2={x1 - cw} y2={y0 + d0} sw={0.9} />
      <L x1={midX} y1={y0 + bt} x2={midX} y2={y0 + d0 - 15} sw={0.9} />
      <L x1={x1 - cw} y1={y0 + d0} x2={x1 - aw} y2={y0 + d0} sw={0.6} opacity={0.5} />
    </>
  );
}

function table(w: number, d: number, fill: string, inset = 30): ReactNode {
  if (nearSquare(w, d)) {
    return (
      <>
        <E cx={0} cy={0} rx={w / 2} ry={d / 2} fill={fill} />
        <E cx={0} cy={0} rx={w / 2 - inset} ry={d / 2 - inset} sw={0.6} opacity={0.45} />
      </>
    );
  }
  return (
    <>
      <R x={-w / 2} y={-d / 2} w={w} h={d} rx={20} fill={fill} />
      <R x={-w / 2 + inset} y={-d / 2 + inset} w={w - 2 * inset} h={d - 2 * inset} rx={10} sw={0.6} opacity={0.45} />
    </>
  );
}

function doorTicks(w: number, n: number, yTop: number, yBot: number): ReactNode[] {
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
    const x = -w / 2 + ((i + 1) * w) / n;
    return <L key={`t${i}`} x1={x} y1={yTop} x2={x} y2={yBot} sw={0.8} />;
  });
}

function cross(w: number, d: number, fill: string): ReactNode {
  const x0 = -w / 2;
  const y0 = -d / 2;
  return (
    <>
      <R x={x0} y={y0} w={w} h={d} fill={fill} />
      <L x1={x0} y1={y0} x2={-x0} y2={-y0} sw={0.7} opacity={0.7} />
      <L x1={-x0} y1={y0} x2={x0} y2={-y0} sw={0.7} opacity={0.7} />
    </>
  );
}

export function Symbol2D({ item, kind, look, selected }: { item: Item; kind: FurnitureKind; look: Look; selected?: boolean }) {
  const w = Math.max(item.w, 10);
  const d = Math.max(item.d, 5);
  const x0 = -w / 2;
  const y0 = -d / 2;
  const x1 = w / 2;
  const y1 = d / 2;
  const mn = Math.min(w, d);
  let body: ReactNode;

  switch (kind) {
    case "bed":
      body = bed(w, d, look, false);
      break;
    case "platformBed":
      body = bed(w, d, look, true);
      break;
    case "wardrobe": {
      const n = Math.max(1, Math.round(w / 500));
      const fy = y1 - 30;
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.cabinet, 0.55)} />
          <L x1={x0} y1={fy} x2={x1} y2={fy} />
          {doorTicks(w, n, fy, y1)}
          <L x1={x0 + 40} y1={(y0 + fy) / 2} x2={x1 - 40} y2={(y0 + fy) / 2} dash="5 4" sw={0.9} />
          <L x1={x0} y1={y0} x2={x1} y2={fy} sw={0.6} opacity={0.5} />
        </>
      );
      break;
    }
    case "sofa":
      body = sofa(w, d, look, w > 1600 ? 3 : w > 1100 ? 2 : 1);
      break;
    case "sofaL":
      body = sofaL(w, d, look);
      break;
    case "armchair":
      body = sofa(w, d, look, 1);
      break;
    case "coffeeTable":
    case "diningTable":
      body = table(w, d, tint(look.wood, 0.65), kind === "diningTable" ? 40 : 30);
      break;
    case "sideTable":
      body = table(w, d, tint(look.wood, 0.6), 20);
      break;
    case "bedside": {
      const r = mn * 0.26;
      const k = r * 0.7;
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={12} fill={tint(look.wood, 0.62)} />
          <L x1={x0} y1={y1 - 40} x2={x1} y2={y1 - 40} sw={0.8} />
          <E cx={0} cy={-d * 0.05} rx={r} ry={r} fill="#fbf7ee" />
          <L x1={-k} y1={-d * 0.05 - k} x2={k} y2={-d * 0.05 + k} sw={0.6} />
          <L x1={k} y1={-d * 0.05 - k} x2={-k} y2={-d * 0.05 + k} sw={0.6} />
        </>
      );
      break;
    }
    case "dresser": {
      const n = w > 900 ? 2 : 1;
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={12} fill={tint(look.wood, 0.62)} />
          <L x1={x0} y1={y1 - 35} x2={x1} y2={y1 - 35} sw={0.8} />
          {doorTicks(w, n, y1 - 35, y1)}
        </>
      );
      break;
    }
    case "tvConsole": {
      const n = Math.max(2, Math.round(w / 600));
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.cabinet, 0.5)} />
          <L x1={x0} y1={y1 - 25} x2={x1} y2={y1 - 25} sw={0.8} />
          {doorTicks(w, n, y1 - 25, y1)}
        </>
      );
      break;
    }
    case "tv":
      body = <R x={x0} y={y0} w={w} h={d} fill="#2b2b2b" />;
      break;
    case "featureWall": {
      const pitch = Math.max(60, w / 18);
      const n = Math.floor(w / pitch);
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.wood, 0.55)} />
          {Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
            const x = x0 + (i + 1) * pitch;
            return <L key={i} x1={x} y1={y0} x2={x} y2={y1} sw={0.6} />;
          })}
        </>
      );
      break;
    }
    case "diningChair": {
      const bh = Math.min(70, d * 0.15);
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={40} fill={tint(look.fabric, 0.55)} />
          <R x={x0} y={y0} w={w} h={bh} rx={15} fill={tint(look.wood, 0.35)} />
        </>
      );
      break;
    }
    case "bench":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={15} fill={tint(look.wood, 0.6)} />
          <R x={x0 + 30} y={y0 + 30} w={w - 60} h={d - 60} rx={10} sw={0.6} opacity={0.45} />
        </>
      );
      break;
    case "desk": {
      const mw = Math.min(560, w * 0.5);
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={10} fill={tint(look.wood, 0.62)} />
          <R x={-mw / 2} y={y0 + 70} w={mw} h={40} rx={8} fill="#3a3a3a" />
          <R x={-Math.min(220, w * 0.2)} y={y0 + d * 0.45} w={Math.min(440, w * 0.4)} h={Math.min(140, d * 0.22)} rx={10} fill="#f4f4f2" sw={0.8} />
        </>
      );
      break;
    }
    case "officeChair":
      body = (
        <>
          <E cx={0} cy={d * 0.06} rx={w * 0.42} ry={d * 0.4} fill={tint(look.fabric, 0.5)} />
          <R x={-w * 0.38} y={y0 + 10} w={w * 0.76} h={Math.min(80, d * 0.15)} rx={35} fill={tint(look.fabric, 0.3)} />
        </>
      );
      break;
    case "bookshelf": {
      const n = Math.max(1, Math.round(w / 800));
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.cabinet, 0.55)} />
          <L x1={x0} y1={y1 - 20} x2={x1} y2={y1 - 20} sw={0.7} />
          {doorTicks(w, n, y0, y1)}
        </>
      );
      break;
    }
    case "shelves":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} dash="5 4" />
          <L x1={x0} y1={0} x2={x1} y2={0} dash="2 4" sw={0.6} opacity={0.6} />
        </>
      );
      break;
    case "kitchenBase":
    case "kitchenSink":
    case "kitchenHob": {
      const counter = tint(look.counter, 0.35);
      const parts: ReactNode[] = [
        <R key="c" x={x0} y={y0} w={w} h={d} fill={counter} />,
        <L key="f" x1={x0} y1={y1 - 25} x2={x1} y2={y1 - 25} sw={0.7} opacity={0.7} />,
      ];
      if (kind === "kitchenSink") {
        const sw = Math.min(800, w * 0.8);
        const sd = Math.min(420, d * 0.7);
        const dbl = sw >= 700;
        const bw = dbl ? (sw - 40) / 2 : sw;
        for (let i = 0; i < (dbl ? 2 : 1); i++) {
          const bx = -sw / 2 + i * (bw + 40);
          parts.push(<R key={`b${i}`} x={bx} y={-sd / 2 + 20} w={bw} h={sd} rx={40} fill="#e7eaec" />);
          parts.push(<E key={`d${i}`} cx={bx + bw / 2} cy={20} rx={18} ry={18} sw={0.7} />);
        }
        parts.push(<E key="tap" cx={0} cy={y0 + 45} rx={22} ry={22} fill="#d5d9dc" sw={0.8} />);
      } else if (kind === "kitchenHob") {
        const hw = Math.min(750, w * 0.85);
        const hd = Math.min(500, d * 0.8);
        parts.push(<R key="h" x={-hw / 2} y={-hd / 2} w={hw} h={hd} rx={12} fill="#2f2f2f" />);
        const pts: [number, number, number][] =
          hw < 550
            ? [
                [0, -hd * 0.22, 70],
                [0, hd * 0.22, 60],
              ]
            : [
                [-hw * 0.25, -hd * 0.22, 80],
                [hw * 0.25, -hd * 0.22, 60],
                [-hw * 0.25, hd * 0.22, 60],
                [hw * 0.25, hd * 0.22, 80],
              ];
        pts.forEach(([cx, cy, r], i) => parts.push(<E key={`r${i}`} cx={cx} cy={cy} rx={r} ry={r} stroke="#cfcfcf" sw={0.9} />));
      }
      body = <>{parts}</>;
      break;
    }
    case "kitchenWall":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} dash="6 4" />
          <L x1={x0} y1={y0} x2={x1} y2={y1} dash="6 4" sw={0.6} opacity={0.6} />
        </>
      );
      break;
    case "kitchenTall":
    case "utilityCabinet":
      body = cross(w, d, tint(look.cabinet, 0.5));
      break;
    case "island":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={10} fill={tint(look.counter, 0.35)} />
          <L x1={x0} y1={y1 - Math.min(300, d * 0.35)} x2={x1} y2={y1 - Math.min(300, d * 0.35)} dash="5 4" sw={0.8} />
        </>
      );
      break;
    case "fridge":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill="#eceeef" />
          <R x={x0 + 30} y={y0 + 30} w={w - 60} h={d - 60} sw={0.7} />
          <L x1={x0 + 30} y1={y0 + 30} x2={x1 - 30} y2={y1 - 30} sw={0.7} />
        </>
      );
      break;
    case "washer":
    case "washerDryerStack":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={20} fill="#ffffff" />
          <L x1={x0} y1={y0 + 70} x2={x1} y2={y0 + 70} sw={0.7} />
          <E cx={0} cy={35} rx={mn * 0.32} ry={mn * 0.32} fill="#e9ecef" />
          <E cx={0} cy={35} rx={mn * 0.22} ry={mn * 0.22} sw={0.7} />
          {kind === "washerDryerStack" && <E cx={x1 - 70} cy={y0 + 35} rx={18} ry={18} sw={0.7} />}
        </>
      );
      break;
    case "shoeCabinet": {
      const n = Math.max(1, Math.round(w / 450));
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.cabinet, 0.5)} />
          <L x1={x0} y1={y1 - 25} x2={x1} y2={y1 - 25} sw={0.8} />
          {doorTicks(w, n, y1 - 25, y1)}
          <L x1={x0 + 30} y1={0} x2={x1 - 30} y2={0} dash="2 3" sw={0.6} opacity={0.6} />
        </>
      );
      break;
    }
    case "rug":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={10} fill={tint(look.fabric2, 0.72)} stroke={tint(look.fabric2, 0.25)} dash="4 3" sw={0.9} />
          <R x={x0 + 80} y={y0 + 80} w={w - 160} h={d - 160} rx={6} stroke={tint(look.fabric2, 0.4)} sw={0.6} />
        </>
      );
      break;
    case "plant": {
      const r = mn / 2;
      body = (
        <>
          <E cx={0} cy={0} rx={r} ry={r} fill={tint("#5f7d4e", 0.55)} stroke="#5f7d4e" sw={0.8} />
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i * Math.PI) / 3 + 0.3;
            return (
              <L
                key={i}
                x1={Math.cos(a) * r * 0.3}
                y1={Math.sin(a) * r * 0.3}
                x2={Math.cos(a) * r * 0.92}
                y2={Math.sin(a) * r * 0.92}
                stroke="#4d6a40"
                sw={0.8}
              />
            );
          })}
          <E cx={0} cy={0} rx={r * 0.3} ry={r * 0.3} fill={tint(look.accent, 0.5)} sw={0.8} />
        </>
      );
      break;
    }
    case "pendant":
      body = (
        <>
          <E cx={0} cy={0} rx={w / 2} ry={d / 2} dash="5 4" />
          <E cx={0} cy={0} rx={mn * 0.15} ry={mn * 0.15} fill="#fff4d6" sw={0.8} />
        </>
      );
      break;
    case "ceilingFan": {
      const r = mn / 2;
      body = (
        <>
          <E cx={0} cy={0} rx={r} ry={r} dash="5 4" sw={0.8} />
          {[0, 1, 2].map((i) => {
            const a = (i * 2 * Math.PI) / 3 - Math.PI / 2;
            return <L key={i} x1={Math.cos(a) * 70} y1={Math.sin(a) * 70} x2={Math.cos(a) * r * 0.92} y2={Math.sin(a) * r * 0.92} dash="5 4" sw={1.1} />;
          })}
          <E cx={0} cy={0} rx={70} ry={70} fill="#ffffff" sw={0.9} />
        </>
      );
      break;
    }
    case "floorLamp": {
      const r = mn / 2;
      const k = r * 0.5;
      body = (
        <>
          <E cx={0} cy={0} rx={r} ry={r} fill="#f6efe0" />
          <L x1={-k} y1={-k} x2={k} y2={k} sw={0.6} />
          <L x1={k} y1={-k} x2={-k} y2={k} sw={0.6} />
          <E cx={0} cy={0} rx={r * 0.2} ry={r * 0.2} fill="#ffffff" sw={0.7} />
        </>
      );
      break;
    }
    case "toilet": {
      const cd = Math.min(180, d * 0.25);
      const rx = w * 0.42;
      const ry = (d - cd) * 0.47;
      const cy = y0 + cd + (d - cd) / 2;
      body = (
        <>
          <R x={-w * 0.45} y={y0} w={w * 0.9} h={cd} rx={15} fill="#ffffff" />
          <E cx={0} cy={cy} rx={rx} ry={ry} fill="#ffffff" />
          <E cx={0} cy={cy + ry * 0.08} rx={rx * 0.62} ry={ry * 0.6} sw={0.7} />
        </>
      );
      break;
    }
    case "vanity": {
      const rx = Math.min(w * 0.3, 220);
      const ry = Math.min(d * 0.32, 170);
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} rx={10} fill={tint(look.cabinet, 0.55)} />
          <E cx={0} cy={20} rx={rx} ry={ry} fill="#ffffff" />
          <E cx={0} cy={20} rx={rx * 0.75} ry={ry * 0.72} sw={0.6} />
          <E cx={0} cy={y0 + 40} rx={16} ry={16} fill="#d5d9dc" sw={0.7} />
        </>
      );
      break;
    }
    case "showerScreen":
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint("#8ecae6", 0.55)} />
          <L x1={x0} y1={0} x2={x1} y2={0} sw={0.6} />
        </>
      );
      break;
    case "mirrorCabinet":
      body = <R x={x0} y={y0} w={w} h={d} fill="rgba(207, 216, 220, 0.3)" dash="5 4" />;
      break;
    case "curtain": {
      const period = 120;
      const amp = Math.min(d * 0.3, 40);
      const steps = Math.max(2, Math.round(w / (period / 2)));
      const step = w / steps;
      let path = `M ${x0} 0`;
      for (let i = 0; i < steps; i++) {
        const cx = x0 + step * (i + 0.5);
        const ex = x0 + step * (i + 1);
        path += ` Q ${cx} ${i % 2 === 0 ? -amp : amp} ${ex} 0`;
      }
      body = (
        <>
          <L x1={x0} y1={y0 + 10} x2={x1} y2={y0 + 10} sw={0.7} dash="4 3" />
          <P d={path} stroke={tint(look.fabric2, 0.1)} sw={1.1} />
        </>
      );
      break;
    }
    case "archFrame": {
      // Plan of an arch in a doorway: the two jambs, with the curved head overhead shown dashed.
      const j = Math.min(60, w * 0.08);
      const plaster = tint(look.wall ?? "#efe9df", 0.1);
      body = (
        <>
          <R x={x0} y={y0} w={j} h={d} fill={plaster} />
          <R x={x1 - j} y={y0} w={j} h={d} fill={plaster} />
          <L x1={x0 + j} y1={y0} x2={x1 - j} y2={y0} dash="5 4" sw={0.7} />
          <L x1={x0 + j} y1={y1} x2={x1 - j} y2={y1} dash="5 4" sw={0.7} />
          <P d={`M ${x0 + j} 0 A ${w / 2 - j} ${d * 0.45} 0 0 1 ${x1 - j} 0`} dash="5 4" sw={0.8} />
        </>
      );
      break;
    }
    case "archNiche": {
      const side = Math.min(120, w * 0.15);
      const back = 20;
      body = (
        <>
          <R x={x0} y={y0} w={w} h={d} fill={tint(look.wall ?? "#efe9df", 0.1)} />
          <R x={x0 + side} y={y0 + back} w={w - 2 * side} h={d - back} fill={tint(look.wood, 0.6)} />
          <L x1={x0 + side + 20} y1={y1 - 30} x2={x1 - side - 20} y2={y1 - 30} dash="2 3" sw={0.7} stroke="#d9a441" />
        </>
      );
      break;
    }
    case "curvedWall":
      body = <P d={toPath(bulgeBand(w, d, Math.min(100, d * 0.8, w * 0.2)))} fill={tint(look.wall ?? "#efe9df", 0.05)} sw={1.2} />;
      break;
    case "curvedPanel": {
      const t = Math.min(60, d * 0.8);
      body = <P d={toPath(reededBand(w, d, t, 45, Math.min(12, t * 0.3)))} fill={tint(look.wood, 0.55)} sw={0.8} />;
      break;
    }
    case "sofaCurved": {
      const seat = Math.min(850, d * 0.8);
      const { R, half, cy } = cup(w, d, seat);
      const bt = Math.min(200, seat * 0.25);
      const n = w > 2200 ? 4 : w > 1500 ? 3 : 2;
      body = (
        <>
          <P d={toPath(sector(0, cy, R, R - seat, -half, half, -1, 48))} fill={tint(look.fabric, 0.65)} />
          <P d={toPath(sector(0, cy, R, R - bt, -half, half, -1, 48))} fill={tint(look.fabric, 0.45)} />
          {Array.from({ length: n - 1 }, (_, i) => {
            const a = -half + ((i + 1) * 2 * half) / n;
            return <L key={i} x1={(R - bt) * Math.sin(a)} y1={cy - (R - bt) * Math.cos(a)} x2={(R - seat + 15) * Math.sin(a)} y2={cy - (R - seat + 15) * Math.cos(a)} sw={0.9} />;
          })}
        </>
      );
      break;
    }
    case "islandCurved":
      body = (
        <>
          <P d={toPath(roundEnd(w, d))} fill={tint(look.counter, 0.35)} />
          <P d={toPath(roundEnd(w, d, 40))} sw={0.6} opacity={0.45} />
        </>
      );
      break;
    case "shelvesCurved":
    case "shelvesCurvedLeft": {
      const m = kind === "shelvesCurvedLeft";
      body = (
        <>
          <P d={toPath(quarterRound(w, d, m))} fill={tint(look.wood, 0.6)} />
          <P d={toPath(quarterRound(w * 0.6, d * 0.6, m).map((p) => ({ x: p.x + (m ? w : -w) * 0.2, y: p.y - d * 0.2 })))} sw={0.6} opacity={0.45} />
        </>
      );
      break;
    }
    case "mirrorArch":
      body = <R x={x0} y={y0} w={w} h={d} rx={Math.min(10, d / 2)} fill="rgba(207, 216, 220, 0.6)" />;
      break;
    case "rugRound":
      body = (
        <>
          <P d={toPath(ellipse(w, d, 64))} fill={tint(look.fabric2, 0.72)} stroke={tint(look.fabric2, 0.25)} dash="4 3" sw={0.9} />
          <P d={toPath(ellipse(Math.max(w - 160, 20), Math.max(d - 160, 20), 64))} stroke={tint(look.fabric2, 0.4)} sw={0.6} />
        </>
      );
      break;
    default:
      body = cross(w, d, tint(look.cabinet, 0.5));
  }

  return (
    <g>
      {body}
      {selected && (
        <rect
          x={x0 - 40}
          y={y0 - 40}
          width={w + 80}
          height={d + 80}
          rx={20}
          fill="none"
          stroke={SELECT}
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect={NSS}
        />
      )}
    </g>
  );
}
