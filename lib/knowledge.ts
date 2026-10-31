import type { KnowledgeTopic } from "./types";

// General HDB / Singapore renovation guidance. This is practical guidance, not legal advice —
// rules change, so confirm specifics with HDB (renovation guidelines / permits) and your
// HDB-registered (DRC-listed) contractor before starting works.

export const KNOWLEDGE: KnowledgeTopic[] = [
  {
    id: "hs-rules",
    title: "Household shelter (HS)",
    summary: "The HS is a reinforced bomb shelter; its walls, floor, ceiling and door are off-limits for hacking, drilling or modification.",
    points: [
      "Do not hack, drill, nail or modify HS walls, floor, ceiling or the HS door — this includes hanging shelves or TVs on HS walls.",
      "The HS door must be able to swing and close fully; keep furniture and carpentry clear of its swing path.",
      "Keep the ventilation sleeves on the HS walls unblocked.",
      "Free-standing shelving inside is the usual way to use it as a store room — keep contents easy to clear in an emergency.",
      "Painting and plug-in lighting are commonly done, but confirm what's permitted with HDB before any works.",
    ],
    tags: ["hdb", "safety"],
  },
  {
    id: "structural-walls",
    title: "Structural vs non-structural walls",
    summary: "Walls, columns, beams and slabs shaded black on your HDB floor plan are structural and cannot be hacked.",
    points: [
      "Structural elements (shaded black) must not be hacked, removed or tampered with.",
      "Hacking non-structural walls needs HDB approval; your DRC contractor applies for the renovation permit.",
      "Demolishing non-structural reinforced-concrete elements needs Professional Engineer (Civil) supervision.",
      "Avoid chasing (cutting grooves) into structural walls for wiring or pipes — use surface trunking or false ceilings instead.",
      "Opening up a wall is costly once permits, PE fees and making good are added; ask whether furniture layout can achieve the same goal.",
    ],
    tags: ["hdb", "cost", "safety"],
  },
  {
    id: "bathroom-floor-3yr",
    title: "Bathroom floor: 3-year rule",
    summary: "Bathroom floor finishes generally may not be hacked within 3 years of the flat's completion, to protect HDB's waterproofing.",
    points: [
      "Within the first 3 years, overlay new tiles on top of the existing floor instead of hacking.",
      "Keep the toilet, floor trap and shower positions where HDB placed them; relocating them means disturbing the floor.",
      "Overlay raises the floor slightly — check the bathroom door clearance and the threshold step.",
      "After 3 years, hacking typically requires a new waterproofing membrane laid by a registered contractor.",
      "Wall tiles, vanities, shower screens and fittings can be changed without touching the floor.",
    ],
    tags: ["hdb", "durability", "cost"],
  },
  {
    id: "ocs",
    title: "Optional Component Scheme (OCS)",
    summary: "If you opted into OCS, HDB installs selected finishes and fittings before key collection.",
    points: [
      "OCS packages typically include floor finishes for living/dining and bedrooms, internal doors, and sanitary fittings (WC, basin, taps).",
      "Check your sales agreement to confirm exactly what you opted for.",
      "If OCS flooring is installed, you can keep it and spend on carpentry instead — or overlay later if you dislike it.",
      "Skipping OCS gives a blank canvas but means you must budget for floors, doors and sanitary ware yourself.",
    ],
    tags: ["cost", "hdb"],
  },
  {
    id: "open-kitchen",
    title: "Open-concept kitchen",
    summary: "Many new BTO kitchens are open to the dining area; how much you cook decides whether to enclose it.",
    points: [
      "Light cooking (steaming, air-frying, reheating): keep it open for a bigger, brighter living space.",
      "Heavy wok frying: consider a glass sliding partition or full-height door to stop smoke and grease spreading.",
      "Pair an open kitchen with a high-suction cooker hood and consider an induction hob.",
      "Keep fabrics (sofas, curtains) away from the cooking line; grease travels further than you expect.",
      "Adding a partition is new construction — check HDB requirements and get your contractor to confirm.",
    ],
    tags: ["practical", "cleaning", "hdb"],
  },
  {
    id: "wet-mould",
    title: "Humidity, wet areas and mould",
    summary: "Singapore's ~80% humidity makes ventilation and water-resistant materials essential.",
    points: [
      "Use aluminium, PVC or marine-grade plywood for carcasses under sinks and in bathrooms.",
      "Raise cabinets on legs or a sealed plinth so mop water doesn't wick into board edges.",
      "Wardrobes on external walls: add vents or a small gap behind, and use moisture absorbers.",
      "Use anti-mould paint in bathrooms and ensure a working exhaust fan if there's no window.",
      "Leave washing-machine doors and shower screens open to dry after use.",
    ],
    tags: ["climate", "durability", "cleaning"],
  },
  {
    id: "lighting",
    title: "Lighting plan",
    summary: "Layer ambient, task and accent lighting, and choose colour temperature by room.",
    points: [
      "Warm 3000K for living and bedrooms; neutral 4000K for kitchen, study and bathrooms.",
      "Task light over the counter, desk and vanity matters more than extra ceiling downlights.",
      "False ceilings with cove lighting look premium but cost more and lower ceiling height; track lights avoid this.",
      "Fix the dining table position before placing the pendant point.",
      "Smart switches or dimmers in living and master bedroom are cheap to add during reno, expensive later.",
    ],
    tags: ["comfort", "cost", "practical"],
  },
  {
    id: "clearances",
    title: "Comfortable clearances",
    summary: "Rules of thumb that keep a compact flat easy to move around in.",
    points: [
      "Main walkways: ~900mm; minimum squeeze path: ~600mm.",
      "Bed sides: 600mm+; foot of bed: 700mm+.",
      "Swing-door wardrobes: ~900mm clear in front; sliding doors: ~600mm.",
      "Dining: ~900mm from table edge to wall so chairs can pull out.",
      "Kitchen aisle between counters: 1000–1200mm; sofa to coffee table: 400–450mm.",
      "TV viewing distance: roughly 1.2–1.6× the screen diagonal for 4K (65\" ≈ 2.0–2.6m).",
    ],
    tags: ["space", "comfort", "safety"],
  },
  {
    id: "carpentry-vs-loose",
    title: "Carpentry vs loose furniture",
    summary: "Built-ins maximise awkward spaces; loose furniture is cheaper and moves with you.",
    points: [
      "Prioritise carpentry where it fits odd spaces or needs full height: wardrobes, kitchen, shoe cabinet.",
      "Use loose furniture for beds, sofas, desks and dining — easier to replace and often better value.",
      "Specify plywood carcasses with HPL laminate, soft-close hinges and runners; ask for board grade (E1/E0) in the quote.",
      "Full-height carpentry avoids the dusty top gap but costs more per foot run.",
      "Quotes are usually per foot run; compare like-for-like (internal fittings, handles, edge banding).",
    ],
    tags: ["cost", "durability", "practical"],
  },
  {
    id: "aircon",
    title: "Air-conditioning",
    summary: "Plan aircon early — it affects false ceilings, trunking and furniture placement.",
    points: [
      "A 4-room flat typically uses a System 3 or System 4 multi-split with condensers on the air-con ledge.",
      "Don't place fan coils blowing directly onto the bed or sofa; side airflow is more comfortable.",
      "Plan neat trunking or concealed piping routes before carpentry and false ceilings go in.",
      "Choose high NEA tick ratings (inverter) — aircon is usually the biggest electricity cost.",
      "Ceiling fans let you run aircon 2–3°C warmer with similar comfort.",
    ],
    tags: ["climate", "cost", "comfort"],
  },
  {
    id: "electrical-points",
    title: "Power and data points",
    summary: "Decide furniture layout first, then place sockets, switches and data points around it.",
    points: [
      "Add sockets at bedsides (with USB), the TV wall, desk and each kitchen appliance.",
      "High-load appliances (induction hob, oven, water heater) need dedicated circuits.",
      "Electrical works must be done by a Licensed Electrical Worker (LEW).",
      "Run data/Wi-Fi points to the TV wall and study; place the router centrally for coverage.",
      "Keep sockets away from wet zones and sinks.",
    ],
    tags: ["practical", "safety"],
  },
  {
    id: "reno-timeline",
    title: "Renovation timeline",
    summary: "With keys due around Q2 2027, start planning and shortlisting contractors a few months before key collection.",
    points: [
      "Shortlist IDs or contractors 3–6 months before keys; compare quotes using the same scope and drawings.",
      "Use contractors from HDB's Directory of Renovation Contractors (DRC); they apply for permits where needed.",
      "Inspect for defects before works start — the 1-year Defects Liability Period lets HDB fix them free.",
      "Typical BTO renovation takes ~6–10 weeks depending on carpentry and hacking scope.",
      "HDB restricts renovation hours and noisy works (no works on Sundays/public holidays) — confirm current rules with HDB.",
    ],
    tags: ["hdb", "practical", "cost"],
  },
];

const TOPIC_MAP = new Map(KNOWLEDGE.map((t) => [t.id, t]));

export function getTopic(id: string): KnowledgeTopic | undefined {
  return TOPIC_MAP.get(id);
}
