// Outlines for the curved design pieces, shared by the 2D plan symbols (mm) and the 3D models (metres):
// the maths doesn't care about units. Plan outlines use x across the width (centred) and y towards
// the front (back edge at -d/2, front at +d/2). Front-view outlines use y up from the floor.

export type P2 = { x: number; y: number };

// A point on a circle centred (cx, cy). Angle 0 points to the front (+y) when dir = 1, to the back when -1.
const onArc = (cx: number, cy: number, r: number, a: number, dir: 1 | -1): P2 => ({ x: cx + r * Math.sin(a), y: cy + dir * r * Math.cos(a) });

export function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, dir: 1 | -1, segments: number): P2[] {
  return Array.from({ length: segments + 1 }, (_, i) => onArc(cx, cy, r, a0 + ((a1 - a0) * i) / segments, dir));
}

// The band between two radii from angle a0 to a1, as a closed outline.
export function sector(cx: number, cy: number, r1: number, r2: number, a0: number, a1: number, dir: 1 | -1, segments: number): P2[] {
  return [...arcPoints(cx, cy, r1, a0, a1, dir, segments), ...arcPoints(cx, cy, r2, a1, a0, dir, segments)];
}

// Circle through both ends of a chord of width w whose middle sits s away from it.
export function chordCircle(w: number, s: number) {
  const sag = Math.max(s, 1e-6);
  const R = (w * w) / (8 * sag) + sag / 2;
  return { R, half: Math.asin(Math.min(1, w / 2 / R)) };
}

// A curved wall or panel of the given thickness: middle of its front face on the front edge, and the
// back corners of its ends on the back line, so the whole band stays inside w × d.
export function bulge(w: number, d: number, thickness: number) {
  let c = chordCircle(w, Math.max(d - thickness, 0.05 * d));
  for (let i = 0; i < 6; i++) c = chordCircle(w, Math.max(d - thickness * Math.cos(c.half), 0.05 * d));
  return { R: c.R, half: c.half, cx: 0, cy: d / 2 - c.R };
}

export function bulgeBand(w: number, d: number, thickness: number, segments = 40): P2[] {
  const { R, half, cy } = bulge(w, d, thickness);
  return sector(0, cy, R, Math.max(R - thickness, R * 0.1), -half, half, 1, segments);
}

// A fluted (reeded) curved panel: half-round reeds about `pitch` apart along the front face.
export function reededBand(w: number, d: number, thickness: number, pitch: number, reed: number): P2[] {
  const { R, half, cy } = bulge(w, d, thickness);
  const n = Math.max(3, Math.round((2 * half * R) / pitch));
  const per = 6;
  const front: P2[] = [];
  for (let i = 0; i <= n * per; i++) {
    const f = (i % per) / per;
    const bump = reed * Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
    front.push(onArc(0, cy, R - reed + bump, -half + (2 * half * i) / (n * per), 1));
  }
  return [...front, ...arcPoints(0, cy, R - thickness, half, -half, 1, 40)];
}

// A sofa that curves around the room's centre: the back bulges backwards and the ends come forward.
// `seat` is the seat depth; the curve is chosen so the whole sofa fits in w × d.
export function cup(w: number, d: number, seat: number) {
  let sag = Math.max(d - seat, 0.02 * d);
  let c = chordCircle(w, sag);
  for (let i = 0; i < 6; i++) {
    sag = Math.max(d - seat * Math.cos(c.half), 0.02 * d);
    c = chordCircle(w, sag);
  }
  return { R: c.R, half: c.half, cx: 0, cy: -d / 2 + c.R };
}

// Rectangle with one fully rounded end (on the +x side), shrunk by `inset` all round.
export function roundEnd(w: number, d: number, inset = 0, segments = 24): P2[] {
  const r = Math.max(Math.min(d / 2, w / 2) - inset, 1e-3);
  const xc = w / 2 - Math.min(d / 2, w / 2);
  const x0 = -w / 2 + inset;
  // Back edge, round the end (back → side → front), then the front edge back to the start.
  return [{ x: x0, y: -r }, ...arcPoints(xc, 0, r, Math.PI, 0, 1, segments), { x: x0, y: r }];
}

// Quarter-round: square corner at the back-left, curved face towards the front-right
// (mirrored: corner at the back-right, curve towards the front-left).
export function quarterRound(w: number, d: number, mirror = false, segments = 20): P2[] {
  const s = mirror ? -1 : 1;
  const pts: P2[] = [{ x: (-s * w) / 2, y: -d / 2 }];
  for (let i = 0; i <= segments; i++) {
    const a = ((Math.PI / 2) * i) / segments;
    pts.push({ x: s * (-w / 2 + w * Math.cos(a)), y: -d / 2 + d * Math.sin(a) });
  }
  return pts;
}

export function ellipse(w: number, d: number, segments = 48): P2[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (2 * Math.PI * i) / segments;
    return { x: (w / 2) * Math.cos(a), y: (d / 2) * Math.sin(a) };
  });
}

// Front view of an arch: straight sides and a round top (elliptical if the opening is wider than tall),
// base at y0, total height h. Listed bottom-left, bottom-right, then up and over.
export function archOutline(w: number, h: number, y0 = 0, segments = 28): P2[] {
  const r = Math.min(w / 2, h);
  const spring = y0 + h - r;
  const pts: P2[] = [
    { x: -w / 2, y: y0 },
    { x: w / 2, y: y0 },
  ];
  for (let i = 0; i <= segments; i++) {
    const a = (Math.PI * i) / segments;
    pts.push({ x: (w / 2) * Math.cos(a), y: spring + r * Math.sin(a) });
  }
  return pts;
}

// Front view of an arch fitted into a square doorway: two jambs and the curved head, as one U shape.
export function archFrameOutline(w: number, h: number, jamb: number, crown: number, segments = 28): P2[] {
  const iw = Math.max(w - 2 * jamb, 0.1 * w);
  const r = Math.min(iw / 2, h - crown);
  const spring = h - crown - r;
  const inner: P2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (Math.PI * i) / segments;
    inner.push({ x: (iw / 2) * Math.cos(a), y: spring + r * Math.sin(a) });
  }
  return [{ x: -w / 2, y: 0 }, { x: -iw / 2, y: 0 }, ...inner.reverse(), { x: iw / 2, y: 0 }, { x: w / 2, y: 0 }, { x: w / 2, y: h }, { x: -w / 2, y: h }];
}

export const toPath = (pts: P2[], close = true) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") + (close ? " Z" : "");
