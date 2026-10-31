import { CATALOG, getCatalog } from "@/lib/catalog";
import {
  bboxOf,
  effectiveOpenings,
  effectiveWalls,
  openingSwingRect,
  pointInPolygon,
  pointOnWall,
  polygonArea,
} from "@/lib/geometry";
import { KNOWLEDGE } from "@/lib/knowledge";
import { MATERIALS } from "@/lib/materials";
import { themeOf } from "@/lib/resolve";
import { THEMES } from "@/lib/themes";
import type { Design, HouseholdProfile, Plan } from "@/lib/types";

// Builds compact, model-readable context about the flat, the design and the knowledge base.

export const ROLE = `You are Reno Studio's interior design advisor for Singapore HDB BTO flats.
You give practical, honest advice and always explain WHY: practicality, cost-effectiveness, ease of cleaning, durability, Singapore's hot and humid climate, comfort, space efficiency, and HDB rules.
Be specific to the user's actual layout and household. Prefer cost-effective choices unless the budget is premium. When an HDB rule is involved, state it as guidance to confirm with HDB or an HDB-registered (DRC) contractor.`;

export function knowledgeText() {
  return KNOWLEDGE.map((k) => `### ${k.title}\n${k.summary}\n${k.points.map((p) => `- ${p}`).join("\n")}`).join("\n\n");
}

export function catalogText() {
  return CATALOG.map(
    (c) =>
      `${c.id} | ${c.name} | kind=${c.kind} | ${c.w}x${c.d}x${c.h}mm${c.elevation ? ` elev=${c.elevation}` : ""}${c.carpentry ? " | carpentry" : ""}${c.resizable ? " | resizable" : ""} | rooms=${(c.rooms ?? []).join(",")}`,
  ).join("\n");
}

export function materialsText() {
  return MATERIALS.filter((m) => m.surface !== "wall")
    .map((m) => `${m.id} | ${m.surface} | ${m.name} | tier ${"$".repeat(m.tier)}${m.wetOk ? " | wet-ok" : ""}`)
    .join("\n");
}

export function themesText() {
  return THEMES.map((t) => `${t.id} | ${t.name} — ${t.tagline}`).join("\n");
}

export const CONVENTIONS = `COORDINATES: millimetres. x increases to the right, y increases downward (like the floor-plan image).
ITEM PLACEMENT: (x, y) is the centre of the item's footprint. w = width, d = depth.
ROTATION (clockwise on plan): rot 0 → back of item toward -y (top), front faces +y. rot 90 → back toward +x (right), front faces -x. rot 180 → back toward +y, front faces -y. rot 270 → back toward -x (left), front faces +x.
At rot 90/270 the footprint is d wide (x) by w tall (y).
To put an item flush against a wall face, its back edge must sit on that face (not inside the wall).`;

export function planText(plan: Plan, design: Design) {
  const walls = effectiveWalls(plan, design);
  const openings = effectiveOpenings(plan, design);
  const rooms = plan.rooms
    .map((r) => {
      const b = bboxOf(r.poly);
      return `${r.id} | ${r.name} | type=${r.type} | area=${(polygonArea(r.poly) / 1e6).toFixed(1)}m² | bbox x ${Math.round(b.x0)}–${Math.round(b.x1)}, y ${Math.round(b.y0)}–${Math.round(b.y1)} | polygon ${r.poly.map((p) => `(${Math.round(p.x)},${Math.round(p.y)})`).join(" ")}`;
    })
    .join("\n");
  const wallLines = walls
    .map(
      (w) =>
        `${w.id} | ${w.kind}${w.wet ? " (wet)" : ""} | (${Math.round(w.a.x)},${Math.round(w.a.y)})→(${Math.round(w.b.x)},${Math.round(w.b.y)}) | t=${w.thickness}`,
    )
    .join("\n");
  const openingLines = openings
    .map((o) => {
      const w = walls.find((x) => x.id === o.wallId);
      if (!w) return "";
      const c = pointOnWall(w, o.offset);
      const zone = openingSwingRect(w, o);
      return `${o.id} | ${o.type} | on ${o.wallId} | centre (${Math.round(c.x)},${Math.round(c.y)}) | width ${o.width}${o.type === "window" ? ` | sill ${o.sill}` : ""}${zone ? ` | KEEP CLEAR x ${Math.round(zone.x0)}–${Math.round(zone.x1)}, y ${Math.round(zone.y0)}–${Math.round(zone.y1)}` : ""}`;
    })
    .filter(Boolean)
    .join("\n");
  return `ROOMS\n${rooms}\n\nWALLS (structural & shelter can never be removed)\n${wallLines}\n\nOPENINGS\n${openingLines}\nCeiling height: ${plan.ceiling}mm.`;
}

export function designText(plan: Plan, design: Design) {
  const theme = themeOf(design);
  const items = design.items
    .map((it) => {
      const c = getCatalog(it.catalogId);
      const room = plan.rooms.find((r) => pointInPolygon({ x: it.x, y: it.y }, r.poly));
      return `${it.id} | ${c?.name ?? it.catalogId} [${it.catalogId}] in ${room?.name ?? "?"} at (${Math.round(it.x)},${Math.round(it.y)}) rot ${it.rot}, ${it.w}x${it.d}mm`;
    })
    .join("\n");
  const finishes = Object.entries(design.finishes)
    .map(([rid, f]) => `${plan.rooms.find((r) => r.id === rid)?.name ?? rid}: ${f.floor ?? "theme default"}`)
    .join("; ");
  return `DESIGN "${design.name}" — theme ${theme.name}${design.summary ? `\nSummary: ${design.summary}` : ""}
Cabinet finish: ${design.cabinetMaterial ?? theme.cabinetMaterial}; countertop: ${design.counterMaterial ?? theme.counterMaterial}
Floor overrides: ${finishes || "none (theme defaults)"}
Hacked walls: ${design.hackedWallIds.join(", ") || "none"}
ITEMS\n${items || "(empty)"}`;
}

export function profileText(p: HouseholdProfile) {
  return `Household: ${p.occupants}. Cooking: ${p.cooking}. ${p.wfh ? "Works from home." : ""} ${p.kids ? "Has/plans kids." : ""} ${p.pets ? "Has pets." : ""} ${p.elderly ? "Elderly family members." : ""} Budget: ${p.budget}.${p.notes ? ` Notes: ${p.notes}` : ""}`;
}

// ---------------------------------------------------------------- output schemas

export function conceptSchema(plan: Plan) {
  const roomIds = plan.rooms.map((r) => r.id);
  return {
    type: "object",
    additionalProperties: false,
    required: ["name", "summary", "themeId", "cabinetMaterial", "counterMaterial", "floors", "hackWallIds", "glassPartitions", "items", "decisions"],
    properties: {
      name: { type: "string", description: "Short concept name, 2-4 words" },
      summary: { type: "string", description: "2-3 sentences describing the concept and who it suits" },
      themeId: { type: "string", enum: THEMES.map((t) => t.id) },
      cabinetMaterial: { type: "string", enum: MATERIALS.filter((m) => m.surface === "cabinet").map((m) => m.id) },
      counterMaterial: { type: "string", enum: MATERIALS.filter((m) => m.surface === "counter").map((m) => m.id) },
      floors: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["roomId", "materialId"],
          properties: {
            roomId: { type: "string", enum: roomIds },
            materialId: { type: "string", enum: MATERIALS.filter((m) => m.surface === "floor").map((m) => m.id) },
          },
        },
      },
      hackWallIds: { type: "array", items: { type: "string" }, description: "Only non-structural, non-wet partition walls; usually empty" },
      glassPartitions: {
        type: "array",
        description: "Optional glass sliding partitions, e.g. to close an open kitchen. Endpoints in mm.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["ax", "ay", "bx", "by"],
          properties: { ax: { type: "number" }, ay: { type: "number" }, bx: { type: "number" }, by: { type: "number" } },
        },
      },
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["catalogId", "x", "y", "rot", "w", "d", "why"],
          properties: {
            catalogId: { type: "string", enum: CATALOG.map((c) => c.id) },
            x: { type: "number" },
            y: { type: "number" },
            rot: { type: "integer", enum: [0, 90, 180, 270] },
            w: { type: "number", description: "Width in mm (use catalogue default unless resizable)" },
            d: { type: "number", description: "Depth in mm" },
            why: { type: "string", description: "One sentence: why this piece, here, in this size" },
          },
        },
      },
      decisions: {
        type: "array",
        description: "4-8 key design decisions with reasoning",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "text", "tags"],
          properties: {
            title: { type: "string" },
            text: { type: "string" },
            tags: {
              type: "array",
              items: {
                type: "string",
                enum: ["practical", "cost", "cleaning", "durability", "climate", "hdb", "space", "comfort", "safety"],
              },
            },
          },
        },
      },
    },
  };
}

export const DIGITISE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["walls", "openings", "rooms", "notes"],
  properties: {
    walls: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ax", "ay", "bx", "by", "thickness", "kind"],
        properties: {
          ax: { type: "number" },
          ay: { type: "number" },
          bx: { type: "number" },
          by: { type: "number" },
          thickness: { type: "number", description: "Wall thickness in image pixels" },
          kind: { type: "string", enum: ["structural", "partition", "external", "shelter"] },
        },
      },
    },
    openings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "ax", "ay", "bx", "by"],
        properties: {
          type: { type: "string", enum: ["door", "sliding", "bifold", "main", "window"] },
          ax: { type: "number" },
          ay: { type: "number" },
          bx: { type: "number" },
          by: { type: "number" },
        },
      },
    },
    rooms: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "type", "points"],
        properties: {
          name: { type: "string" },
          type: {
            type: "string",
            enum: ["living", "dining", "bedroom", "master", "kitchen", "bath", "service", "shelter", "ledge", "foyer", "study", "other"],
          },
          points: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["x", "y"],
              properties: { x: { type: "number" }, y: { type: "number" } },
            },
          },
        },
      },
    },
    notes: { type: "string" },
  },
};

export function editSchema(plan: Plan) {
  const concept = conceptSchema(plan) as { properties: Record<string, Record<string, unknown>> };
  const P = concept.properties;
  const keep = (ids: string[]) => ({ type: "string", enum: ["keep", ...ids] });
  const placed = {
    type: "object",
    additionalProperties: false,
    required: ["itemId", "x", "y", "rot", "w", "d", "why"],
    properties: {
      itemId: { type: "string" },
      x: { type: "number" },
      y: { type: "number" },
      rot: { type: "integer", enum: [0, 90, 180, 270] },
      w: { type: "number" },
      d: { type: "number" },
      why: { type: "string" },
    },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["summary", "themeId", "cabinetMaterial", "counterMaterial", "floors", "wallPaints", "remove", "update", "add", "hackWallIds", "restoreWallIds", "glassPartitions", "decisions"],
    properties: {
      summary: { type: "string", description: "1-3 sentences: what you changed and why. If part of the request was unsafe or against HDB rules, say what you did instead." },
      themeId: keep(THEMES.map((t) => t.id)),
      cabinetMaterial: keep(MATERIALS.filter((m) => m.surface === "cabinet").map((m) => m.id)),
      counterMaterial: keep(MATERIALS.filter((m) => m.surface === "counter").map((m) => m.id)),
      floors: P.floors,
      wallPaints: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["roomId", "paintId"],
          properties: {
            roomId: { type: "string", enum: plan.rooms.map((r) => r.id) },
            paintId: { type: "string", enum: MATERIALS.filter((m) => m.surface === "wall" && m.pattern === "plain").map((m) => m.id) },
          },
        },
      },
      remove: { type: "array", items: { type: "string" }, description: "Item ids to delete" },
      update: { type: "array", items: placed, description: "Existing items to move / rotate / resize (full new values)" },
      add: P.items,
      hackWallIds: P.hackWallIds,
      restoreWallIds: { type: "array", items: { type: "string" } },
      glassPartitions: P.glassPartitions,
      decisions: P.decisions,
    },
  };
}

export const PLACEMENT_RULES = `PLACEMENT RULES
- Every item must sit fully inside one room polygon, not overlapping walls or other items (dining chairs may tuck 100mm under a table).
- Keep every door/main-door/HS-door "KEEP CLEAR" zone free of floor items. Never put built-in carpentry in or fixed onto the household shelter.
- Keep toilets, vanities, showers and the kitchen sink near their current positions (plumbing points); only restyle wet areas.
- Never remove structural or shelter walls. Do not furnish the aircon ledge.
- Use the catalogue's default sizes unless the item is resizable; resize wall-to-wall carpentry to fit runs exactly.
- Clearances: 600mm beside at least one side of a bed; 900mm in front of swing-door wardrobes (600mm for sliding); 900mm behind dining chairs; 1000mm kitchen aisle; 2.0–3.0m from sofa to a 65" TV.
- Curves & arches (use when the owner asks for curves, arches or a soft/organic style; a few per flat at most):
  - Arched doorway: put its x,y at an interior door's centre and it is fitted to that opening automatically. Never on the main door, a window or the household shelter door, and never add a new opening for it.
  - Arched niche and curved fluted feature: back flush against a wall, like a feature wall.
  - Curved partition / half-height wall: a free-standing divider between zones (e.g. living and dining) with 900mm walkways around it; its front is the bulging side.
  - Curved sofa: placed like a sofa, front facing the coffee table and TV. Island with rounded end: rounded end towards the main walkway.
  - Curved end shelf: at the open end of a wardrobe, TV console or kitchen run, back against the same wall; use the right-end version at the run's right-hand end (as you face it) and the left-end version at its left-hand end.`;
