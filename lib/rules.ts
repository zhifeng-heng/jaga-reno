import { getCatalog } from "./catalog";
import {
  bboxOf,
  effectiveOpenings,
  effectiveWalls,
  freeDistance,
  frontDir,
  itemRect,
  pointInPolygon,
  rectCenter,
  rectsOverlap,
  inflate,
  openingSwingRect,
  wallPolygon,
  wallRect,
  type Rect,
} from "./geometry";
import { getMaterial } from "./materials";
import { roomFloor } from "./resolve";
import type { Design, FurnitureKind, HouseholdProfile, Item, Plan, Pt, RationaleTag } from "./types";

// Live design checks. Rules of thumb, not regulations — each message says why it matters.

export interface Issue {
  id: string;
  level: "error" | "warn" | "tip";
  title: string;
  text: string;
  tags: RationaleTag[];
  itemIds?: string[];
  at?: Pt;
}

const SOFT: FurnitureKind[] = ["rug", "rugRound", "curtain"];
const PASS_THROUGH: FurnitureKind[] = ["archFrame"]; // sits inside a doorway; people walk through it
const OVERHEAD: FurnitureKind[] = ["pendant", "ceilingFan", "kitchenWall", "mirrorCabinet", "shelves", "tv"];
const SEATS_UNDER: FurnitureKind[] = ["diningChair", "officeChair", "bench"];
const TABLES: FurnitureKind[] = ["diningTable", "desk", "island"];
const NOT_BLOCKING: FurnitureKind[] = ["bed", "plant", "showerScreen", "floorLamp", "toilet"];

const kindOf = (it: Item) => getCatalog(it.catalogId)?.kind;
const nameOf = (it: Item) => getCatalog(it.catalogId)?.name ?? "Item";

function isFloorSolid(it: Item) {
  const k = kindOf(it);
  if (!k || SOFT.includes(k) || OVERHEAD.includes(k) || PASS_THROUGH.includes(k)) return false;
  return (it.elevation ?? 0) < 400;
}

export function runChecks(plan: Plan, design: Design, profile?: HouseholdProfile): Issue[] {
  const issues: Issue[] = [];
  const walls = effectiveWalls(plan, design);
  const openings = effectiveOpenings(plan, design);
  const wallRects = walls.map(wallRect);
  const items = design.items;
  const solids = items.filter(isFloorSolid);
  const rectById = new Map(items.map((it) => [it.id, itemRect(it)]));

  // 1. furniture overlapping furniture
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i];
      const b = solids[j];
      const ka = kindOf(a)!;
      const kb = kindOf(b)!;
      const tucked =
        (SEATS_UNDER.includes(ka) && TABLES.includes(kb)) || (SEATS_UNDER.includes(kb) && TABLES.includes(ka));
      if (tucked) continue;
      if (rectsOverlap(rectById.get(a.id)!, rectById.get(b.id)!, 20)) {
        issues.push({
          id: `ov-${a.id}-${b.id}`,
          level: "warn",
          title: `${nameOf(a)} overlaps ${nameOf(b)}`,
          text: "Two pieces occupy the same floor space. Move one, or resize it.",
          tags: ["space"],
          itemIds: [a.id, b.id],
          at: rectCenter(rectById.get(a.id)!),
        });
      }
    }
  }

  // 2. furniture inside walls
  for (const it of items) {
    const k = kindOf(it);
    if (!k || k === "rug" || k === "rugRound" || k === "ceilingFan" || k === "pendant" || PASS_THROUGH.includes(k)) continue;
    const r = rectById.get(it.id)!;
    if (wallRects.some((w) => rectsOverlap(r, w, 25))) {
      issues.push({
        id: `wall-${it.id}`,
        level: "warn",
        title: `${nameOf(it)} clashes with a wall`,
        text: "Part of this piece sits inside a wall. Nudge it until it sits flush against the wall face.",
        tags: ["practical"],
        itemIds: [it.id],
        at: rectCenter(r),
      });
    }
  }

  // 3. door swings blocked
  for (const o of openings) {
    const w = walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const zone = openingSwingRect(w, o);
    if (!zone) continue;
    const blockers = solids.filter((it) => rectsOverlap(rectById.get(it.id)!, zone, 30));
    if (!blockers.length) continue;
    const isHS = w.kind === "shelter";
    const isMain = o.type === "main";
    issues.push({
      id: `door-${o.id}`,
      level: isHS || isMain ? "error" : "warn",
      title: isHS
        ? "Household shelter door is obstructed"
        : isMain
          ? "Main door swing is blocked"
          : `Door swing blocked by ${nameOf(blockers[0])}`,
      text: isHS
        ? "The HS door must be able to open and close fully at all times. Keep its swing zone clear of furniture."
        : isMain
          ? "The main door needs its full swing for daily use and for emergency exit. Keep this zone clear."
          : "The door cannot open fully. Shift the furniture, or switch to a sliding or bi-fold door.",
      tags: isHS ? ["hdb", "safety"] : ["practical", "safety"],
      itemIds: blockers.map((b) => b.id),
      at: rectCenter(zone),
    });
  }

  // 4. clearance in front of furniture (wardrobes, kitchen runs, etc.)
  // Movable seats don't count as obstacles: they get pulled out of the way.
  const fixed = solids.filter((it) => !SEATS_UNDER.includes(kindOf(it)!));
  const obstacleRects: Rect[] = [...wallRects, ...fixed.map((it) => rectById.get(it.id)!)];
  const KITCHEN_RECTS = new Map(
    fixed.filter((it) => /^kitchen|^fridge$/.test(kindOf(it) ?? "")).map((it) => [rectById.get(it.id)!, it] as const),
  );
  for (const it of solids) {
    const c = getCatalog(it.catalogId);
    const need = c?.clearance?.front;
    if (!c || !need || SEATS_UNDER.includes(c.kind)) continue;
    const r = rectById.get(it.id)!;
    const isKitchen = c.kind.startsWith("kitchen") || c.kind === "fridge";
    const f = frontDir(it.rot);
    // In an L-shaped kitchen the other leg of the L sits across this run's corner — that's normal.
    // Facing runs (a galley) still count.
    const others = obstacleRects.filter((o) => {
      if (o === r) return false;
      const other = KITCHEN_RECTS.get(o);
      if (!isKitchen || !other) return true;
      const g = frontDir(other.rot);
      return f.x * g.x + f.y * g.y !== 0;
    });
    const free = freeDistance(r, frontDir(it.rot), others);
    if (free < need * 0.85) {
      const suggestion =
        c.kind === "wardrobe" && !c.id.includes("sliding")
          ? " Consider sliding doors, which need about 600mm instead of 900mm."
          : c.kind.startsWith("kitchen")
            ? " Aim for at least 1000mm so two people can pass and drawers can open."
            : "";
      issues.push({
        id: `front-${it.id}`,
        level: free < need * 0.6 ? "warn" : "tip",
        title: `Tight space in front of ${nameOf(it)}`,
        text: `About ${Math.round(free)}mm clear; ${need}mm is recommended.${suggestion}`,
        tags: ["practical", "space"],
        itemIds: [it.id],
        at: rectCenter(r),
      });
    }
  }

  // 5. bed side access
  const notBedside = [...wallRects, ...fixed.filter((x) => kindOf(x) !== "bedside").map((x) => rectById.get(x.id)!)];
  for (const it of solids.filter((x) => kindOf(x) === "bed" || kindOf(x) === "platformBed")) {
    const r = rectById.get(it.id)!;
    const others = notBedside.filter((o) => o !== r);
    const f = frontDir(it.rot);
    const sides: Pt[] = [
      { x: f.y, y: -f.x },
      { x: -f.y, y: f.x },
    ];
    const free = sides.map((s) => freeDistance(r, s, others));
    const best = Math.max(...free);
    if (best < 450) {
      issues.push({
        id: `bed-${it.id}`,
        level: "warn",
        title: "Bed has no comfortable side access",
        text: `The widest side is ~${Math.round(best)}mm. Allow 600mm on at least one side for getting in and out, and for changing sheets.`,
        tags: ["comfort", "practical"],
        itemIds: [it.id],
        at: rectCenter(r),
      });
    }
  }

  // 6. tall pieces in front of windows
  for (const o of openings.filter((x) => x.type === "window")) {
    const w = walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    // Band hugging the window: the opening span, up to 450mm out from either wall face.
    const span = wallPolygon(w, o.offset - o.width / 2, o.offset + o.width / 2);
    const zone = inflate(bboxOf(span), 450);
    const tall = solids.filter((it) => {
      const k = kindOf(it);
      if (!k || NOT_BLOCKING.includes(k)) return false;
      const top = (it.elevation ?? 0) + it.h;
      const r = rectById.get(it.id)!;
      return top > o.sill + 300 && rectsOverlap(r, zone, 0) && isAgainstOpening(r, w, o);
    });
    if (tall.length) {
      issues.push({
        id: `win-${o.id}`,
        level: "tip",
        title: `${nameOf(tall[0])} blocks part of a window`,
        text: "Tall furniture in front of windows cuts daylight and cross-ventilation, which matters in our humid climate.",
        tags: ["climate", "comfort"],
        itemIds: tall.map((t) => t.id),
      });
    }
  }

  // 7. household shelter: nothing fixed inside or onto it
  const hs = plan.rooms.find((r) => r.type === "shelter");
  for (const it of items) {
    const c = getCatalog(it.catalogId);
    if (!c?.carpentry) continue;
    const r = rectById.get(it.id)!;
    if (hs && pointInPolygon(rectCenter(r), hs.poly)) {
      issues.push({
        id: `hs-in-${it.id}`,
        level: "error",
        title: "Built-in carpentry inside the household shelter",
        text: "HS walls, floor and ceiling must not be drilled or modified. Use free-standing shelving only.",
        tags: ["hdb"],
        itemIds: [it.id],
      });
      continue;
    }
    const touchesHS = walls
      .filter((w) => w.kind === "shelter")
      .some((w) => rectsOverlap(inflate(r, 40), wallRect(w), 0));
    if (touchesHS) {
      issues.push({
        id: `hs-on-${it.id}`,
        level: "warn",
        title: `${c.name} is against a shelter wall`,
        text: "Carpentry must not be fixed or drilled into household shelter walls. Make this piece free-standing, or move it.",
        tags: ["hdb"],
        itemIds: [it.id],
      });
    }
  }

  // 8. wet areas need wet-safe floors; bathroom floors are overlay-only in the first 3 years
  for (const room of plan.rooms) {
    const mat = roomFloor(design, room);
    if (!mat) continue;
    if ((room.type === "bath" || room.type === "service") && !mat.wetOk) {
      issues.push({
        id: `wet-${room.id}`,
        level: "warn",
        title: `${mat.name} in ${room.name}`,
        text: "This finish is not suited to wet areas. Pick a tile rated for wet use.",
        tags: ["durability", "cleaning"],
      });
    }
    if (room.type === "bath" && mat.id !== "hdb-original") {
      issues.push({
        id: `bath3-${room.id}`,
        level: "tip",
        title: `New floor in ${room.name}: overlay, don't hack`,
        text: "Bathroom floor finishes generally cannot be hacked within 3 years of the flat's completion (waterproofing). Ask your contractor for an overlay.",
        tags: ["hdb", "cost"],
      });
    }
  }

  // 9. hacked walls
  for (const id of design.hackedWallIds) {
    const w = plan.walls.find((x) => x.id === id);
    if (!w) continue;
    issues.push({
      id: `hack-${id}`,
      level: "tip",
      title: "Wall removal needs a permit",
      text: w.wet
        ? "This is a bathroom wall: hacking it disturbs waterproofing and plumbing. Expect HDB approval plus extra cost."
        : "Hacking non-structural walls needs HDB approval via your contractor (and PE supervision if reinforced concrete). Budget for hacking, debris and making good.",
      tags: ["hdb", "cost"],
    });
  }

  // 10. lifestyle prompts
  const kitchenOpen = plan.rooms.some((r) => r.type === "kitchen") &&
    !design.extraWalls.some((w) => w.kind === "glass");
  if (profile?.cooking === "heavy" && kitchenOpen) {
    issues.push({
      id: "open-kitchen-heavy",
      level: "tip",
      title: "Heavy cooking with an open kitchen",
      text: "Wok-frying smoke and grease will drift into the living area. Consider a glass sliding partition along the kitchen edge and a strong hood.",
      tags: ["cleaning", "practical"],
    });
  }
  for (const room of plan.rooms.filter((r) => r.type === "bedroom" || r.type === "master")) {
    const has = items.some((it) => kindOf(it) === "wardrobe" && pointInPolygon({ x: it.x, y: it.y }, room.poly));
    if (!has) {
      issues.push({
        id: `wardrobe-${room.id}`,
        level: "tip",
        title: `${room.name} has no wardrobe`,
        text: "Built-in, full-height wardrobes use the space well and leave no dusty gap on top.",
        tags: ["space", "cleaning"],
      });
    }
  }

  // 11. pieces outside the flat
  for (const it of items) {
    const inside = plan.rooms.some((r) => pointInPolygon({ x: it.x, y: it.y }, r.poly));
    if (!inside && plan.rooms.length) {
      issues.push({
        id: `out-${it.id}`,
        level: "warn",
        title: `${nameOf(it)} is outside the floor plan`,
        text: "Drag it back into a room.",
        tags: ["practical"],
        itemIds: [it.id],
      });
    }
  }

  const order = { error: 0, warn: 1, tip: 2 } as const;
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}

function isAgainstOpening(r: Rect, w: { a: Pt; b: Pt }, o: { offset: number; width: number }) {
  // Lateral overlap with the window span along an axis-aligned wall.
  const horizontal = Math.abs(w.a.y - w.b.y) < 1;
  const start = (horizontal ? Math.min(w.a.x, w.b.x) : Math.min(w.a.y, w.b.y)) + o.offset - o.width / 2;
  const end = start + o.width;
  const lo = horizontal ? r.x0 : r.y0;
  const hi = horizontal ? r.x1 : r.y1;
  return hi > start + 100 && lo < end - 100;
}

export function materialName(id?: string) {
  return id ? getMaterial(id)?.name ?? id : "";
}
