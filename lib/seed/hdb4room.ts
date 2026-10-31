import { getCatalog } from "@/lib/catalog";
import { uid } from "@/lib/geometry";
import type { Design, HouseholdProfile, Item, Plan, Project, Rot } from "@/lib/types";

// HDB 4-Room Type 1, digitised from floorplans/Floor Plan.pdf (dimensioned HDB plan).
// Grid: 12575 wide × 9140 deep. Walls shaded black on the HDB plan are "structural".
// Accuracy is roughly ±50mm — always re-measure on site after key collection.

export const HDB4_PLAN: Plan = {
  id: "hdb-4rm-type1",
  name: "4-Room Type 1 (HDB plan)",
  ceiling: 2600,
  source: "floorplans/Floor Plan.pdf",
  walls: [
    // façade along the bedrooms
    { id: "w-top", a: { x: 0, y: 70 }, b: { x: 9032, y: 70 }, thickness: 140, kind: "external" },
    // main bedroom
    { id: "w-ml", a: { x: 125, y: 0 }, b: { x: 125, y: 4846 }, thickness: 250, kind: "structural" },
    { id: "w-mbb", a: { x: 0, y: 4846 }, b: { x: 1049, y: 4846 }, thickness: 250, kind: "structural" },
    // bathrooms
    { id: "w-b1l", a: { x: 926, y: 4846 }, b: { x: 926, y: 6672 }, thickness: 246, kind: "structural", wet: true },
    { id: "w-btop", a: { x: 1049, y: 4775 }, b: { x: 5328, y: 4775 }, thickness: 100, kind: "partition", wet: true },
    { id: "w-b12", a: { x: 3349, y: 4825 }, b: { x: 3349, y: 6572 }, thickness: 100, kind: "partition", wet: true },
    { id: "w-b2r", a: { x: 5442, y: 4719 }, b: { x: 5442, y: 6672 }, thickness: 228, kind: "structural", wet: true },
    { id: "w-bbot", a: { x: 926, y: 6622 }, b: { x: 5442, y: 6622 }, thickness: 100, kind: "external", wet: true },
    // service yard + kitchen
    { id: "w-syl", a: { x: 3980, y: 6672 }, b: { x: 3980, y: 9117 }, thickness: 110, kind: "external" },
    { id: "w-syk", a: { x: 5470, y: 6672 }, b: { x: 5470, y: 8863 }, thickness: 100, kind: "partition" },
    { id: "w-kbot", a: { x: 3924, y: 8990 }, b: { x: 9032, y: 8990 }, thickness: 254, kind: "structural" },
    { id: "w-kr", a: { x: 8914, y: 6410 }, b: { x: 8914, y: 9117 }, thickness: 236, kind: "structural" },
    // entrance
    { id: "w-entry", a: { x: 9032, y: 7880 }, b: { x: 10816, y: 7880 }, thickness: 150, kind: "external" },
    // household shelter
    { id: "w-hsl", a: { x: 10943, y: 5159 }, b: { x: 10943, y: 7958 }, thickness: 250, kind: "shelter" },
    { id: "w-hst", a: { x: 10816, y: 5286 }, b: { x: 12575, y: 5286 }, thickness: 250, kind: "shelter" },
    { id: "w-hsr", a: { x: 12457, y: 5159 }, b: { x: 12457, y: 7958 }, thickness: 236, kind: "shelter" },
    { id: "w-hsb", a: { x: 10816, y: 7831 }, b: { x: 12575, y: 7831 }, thickness: 250, kind: "shelter" },
    // living
    { id: "w-lt", a: { x: 9032, y: 1535 }, b: { x: 12575, y: 1535 }, thickness: 110, kind: "external" },
    { id: "w-lr", a: { x: 12457, y: 1535 }, b: { x: 12457, y: 5159 }, thickness: 236, kind: "structural" },
    // bedroom 3
    { id: "w-b3rs", a: { x: 8914, y: 0 }, b: { x: 8914, y: 2266 }, thickness: 236, kind: "structural" },
    { id: "w-b3rp", a: { x: 8987, y: 2266 }, b: { x: 8987, y: 3660 }, thickness: 100, kind: "partition" },
    { id: "w-b3b", a: { x: 6050, y: 3610 }, b: { x: 8987, y: 3610 }, thickness: 100, kind: "partition" },
    // bedroom 2
    { id: "w-b2ls", a: { x: 3209, y: 0 }, b: { x: 3209, y: 2266 }, thickness: 245, kind: "structural" },
    { id: "w-b2lp", a: { x: 3165, y: 2266 }, b: { x: 3165, y: 4725 }, thickness: 100, kind: "partition" },
    { id: "w-b2b", a: { x: 3165, y: 3610 }, b: { x: 6050, y: 3610 }, thickness: 100, kind: "partition" },
    { id: "w-b23", a: { x: 6050, y: 70 }, b: { x: 6050, y: 3610 }, thickness: 110, kind: "partition" },
  ],
  openings: [
    // windows
    { id: "o-win-mb", wallId: "w-top", type: "window", offset: 1632, width: 1793, sill: 900, height: 2200 },
    { id: "o-win-b2", wallId: "w-top", type: "window", offset: 4613, width: 1801, sill: 900, height: 2200 },
    { id: "o-win-b3", wallId: "w-top", type: "window", offset: 7505, width: 1819, sill: 900, height: 2200 },
    { id: "o-win-ml", wallId: "w-ml", type: "window", offset: 2951, width: 2317, sill: 900, height: 2200 },
    { id: "o-win-b1", wallId: "w-bbot", type: "window", offset: 1274, width: 900, sill: 1400, height: 2100 },
    { id: "o-win-b2b", wallId: "w-bbot", type: "window", offset: 2824, width: 600, sill: 1400, height: 2100 },
    { id: "o-win-sy", wallId: "w-syl", type: "window", offset: 1028, width: 1500, sill: 900, height: 2100 },
    { id: "o-win-k", wallId: "w-kr", type: "window", offset: 2094, width: 700, sill: 1000, height: 2100 },
    { id: "o-win-lt", wallId: "w-lt", type: "window", offset: 1628, width: 2393, sill: 900, height: 2200 },
    { id: "o-win-lr", wallId: "w-lr", type: "window", offset: 2761, width: 1725, sill: 900, height: 2200 },
    // doors
    { id: "o-door-main", wallId: "w-entry", type: "main", offset: 868, width: 1000, sill: 0, height: 2100, swing: -1, hinge: "a" },
    { id: "o-door-hs", wallId: "w-hsl", type: "door", offset: 1273, width: 750, sill: 0, height: 2000, swing: 1, hinge: "b" },
    { id: "o-door-mb", wallId: "w-b2lp", type: "door", offset: 1859, width: 850, sill: 0, height: 2100, swing: -1, hinge: "a" },
    { id: "o-door-b2", wallId: "w-b2b", type: "door", offset: 2232, width: 900, sill: 0, height: 2100, swing: -1, hinge: "b" },
    { id: "o-door-b3", wallId: "w-b3b", type: "door", offset: 636, width: 900, sill: 0, height: 2100, swing: -1, hinge: "a" },
    { id: "o-door-bath1", wallId: "w-btop", type: "bifold", offset: 1293, width: 700, sill: 0, height: 2100, swing: 1, hinge: "a" },
    { id: "o-door-bath2", wallId: "w-btop", type: "bifold", offset: 3831, width: 700, sill: 0, height: 2100, swing: 1, hinge: "b" },
    { id: "o-door-sy", wallId: "w-syk", type: "bifold", offset: 1103, width: 700, sill: 0, height: 2100, swing: 1, hinge: "a" },
  ],
  rooms: [
    {
      id: "r-master",
      name: "Main Bedroom",
      type: "master",
      poly: [
        { x: 250, y: 140 }, { x: 3087, y: 140 }, { x: 3087, y: 2266 }, { x: 3115, y: 2266 },
        { x: 3115, y: 4725 }, { x: 250, y: 4725 },
      ],
    },
    {
      id: "r-bed2",
      name: "Bedroom 2",
      type: "bedroom",
      poly: [
        { x: 3331, y: 140 }, { x: 5995, y: 140 }, { x: 5995, y: 3560 }, { x: 3215, y: 3560 },
        { x: 3215, y: 2266 }, { x: 3331, y: 2266 },
      ],
    },
    {
      id: "r-bed3",
      name: "Bedroom 3",
      type: "bedroom",
      poly: [
        { x: 6105, y: 140 }, { x: 8796, y: 140 }, { x: 8796, y: 2266 }, { x: 8937, y: 2266 },
        { x: 8937, y: 3560 }, { x: 6105, y: 3560 },
      ],
    },
    {
      id: "r-living",
      name: "Living / Dining",
      type: "living",
      poly: [
        { x: 3215, y: 3660 }, { x: 9037, y: 3660 }, { x: 9037, y: 1590 }, { x: 12339, y: 1590 },
        { x: 12339, y: 5159 }, { x: 10816, y: 5159 }, { x: 10816, y: 7805 }, { x: 9032, y: 7805 },
        { x: 9032, y: 6410 }, { x: 5556, y: 6410 }, { x: 5556, y: 4725 }, { x: 3215, y: 4725 },
      ],
    },
    {
      id: "r-kitchen",
      name: "Kitchen",
      type: "kitchen",
      poly: [{ x: 5520, y: 6410 }, { x: 8796, y: 6410 }, { x: 8796, y: 8863 }, { x: 5520, y: 8863 }],
    },
    {
      id: "r-service",
      name: "Service Yard",
      type: "service",
      poly: [{ x: 4035, y: 6672 }, { x: 5420, y: 6672 }, { x: 5420, y: 8863 }, { x: 4035, y: 8863 }],
    },
    {
      id: "r-bath1",
      name: "Bath 1 (Ensuite)",
      type: "bath",
      poly: [{ x: 1049, y: 4825 }, { x: 3299, y: 4825 }, { x: 3299, y: 6572 }, { x: 1049, y: 6572 }],
    },
    {
      id: "r-bath2",
      name: "Bath 2 (Common)",
      type: "bath",
      poly: [{ x: 3399, y: 4825 }, { x: 5328, y: 4825 }, { x: 5328, y: 6572 }, { x: 3399, y: 6572 }],
    },
    {
      id: "r-hs",
      name: "Household Shelter",
      type: "shelter",
      poly: [{ x: 11068, y: 5411 }, { x: 12339, y: 5411 }, { x: 12339, y: 7706 }, { x: 11068, y: 7706 }],
    },
    {
      id: "r-ledge",
      name: "Aircon Ledge",
      type: "ledge",
      poly: [{ x: 1049, y: 6672 }, { x: 3399, y: 6672 }, { x: 3399, y: 7662 }, { x: 1049, y: 7662 }],
    },
  ],
};

export function makeItem(
  catalogId: string,
  x: number,
  y: number,
  rot: Rot = 0,
  over: Partial<Item> = {},
): Item {
  const c = getCatalog(catalogId);
  return {
    id: uid("it"),
    catalogId,
    x,
    y,
    rot,
    w: c?.w ?? 600,
    d: c?.d ?? 600,
    h: c?.h ?? 800,
    elevation: c?.elevation,
    ...over,
  };
}

export function starterItems(): Item[] {
  const m = makeItem;
  return [
    // main bedroom
    m("bed-queen", 2062, 1485, 90),
    m("bedside", 2887, 445, 90),
    m("bedside", 2887, 2525, 90),
    m("wardrobe-sliding", 1100, 4400, 180, { w: 1700 }),
    m("curtain", 1632, 215, 0, { w: 2000 }),
    m("curtain", 325, 2951, 270, { w: 2400 }),
    m("ceiling-fan", 1670, 2400),
    // bedroom 2 (study / guest)
    m("bed-ss", 4331, 720, 270),
    m("wardrobe-swing", 3631, 2760, 270, { w: 1500 }),
    m("desk", 5695, 2000, 90),
    m("office-chair", 5085, 2000, 270),
    m("curtain", 4613, 215, 0, { w: 1900 }),
    m("ceiling-fan", 4663, 1850),
    // bedroom 3
    m("bed-ss", 7796, 720, 90),
    m("wardrobe-swing", 8637, 2900, 90, { w: 1200 }),
    m("desk", 6405, 2000, 270),
    m("office-chair", 7015, 2000, 90),
    m("curtain", 7505, 215, 0, { w: 1900 }),
    m("ceiling-fan", 7450, 1850),
    // living
    m("sofa-3s", 11889, 2625, 90),
    m("feature-wall", 9052, 2625, 270, { w: 2000 }),
    m("tv-console", 9272, 2625, 270),
    m("tv-65", 9102, 2625, 270),
    m("rug-living", 10750, 2625, 90),
    m("coffee-table", 10700, 2625, 90),
    m("plant-tall", 12070, 4910),
    m("armchair", 11829, 4250, 90),
    m("curtain", 10660, 1665, 0, { w: 2600 }),
    m("ceiling-fan", 10700, 2625),
    // dining
    m("dining-6", 7250, 5350, 0),
    m("dining-chair", 6750, 4740, 0),
    m("dining-chair", 7250, 4740, 0),
    m("dining-chair", 7750, 4740, 0),
    m("dining-chair", 6750, 5960, 180),
    m("dining-chair", 7250, 5960, 180),
    m("dining-chair", 7750, 5960, 180),
    m("pendant", 7250, 5350),
    // kitchen (L-shape, sink by the window)
    m("kitchen-base", 5860, 8563, 180, { w: 671 }),
    m("kitchen-hob", 6646, 8563, 180),
    m("kitchen-base", 7496, 8563, 180, { w: 800 }),
    m("kitchen-sink", 8346, 8563, 180, { w: 900 }),
    m("kitchen-wall", 6710, 8688, 180, { w: 2371 }),
    m("fridge", 8436, 6810, 90),
    m("kitchen-tall", 8496, 7460, 90),
    m("kitchen-base", 8496, 8013, 90, { w: 500 }),
    // service yard
    m("washer-dryer", 5120, 8538, 180),
    m("utility-cabinet", 5020, 6897, 0),
    // foyer
    m("shoe-cabinet", 9207, 7145, 270, { w: 1300 }),
    // bath 1
    m("vanity", 3059, 5350, 90),
    m("mirror-cabinet", 3224, 5350, 90),
    m("toilet", 2949, 6150, 90),
    m("shower-screen", 2050, 6072, 90),
    // bath 2
    m("toilet", 3749, 5150, 270),
    m("vanity", 4750, 6332, 180),
    m("mirror-cabinet", 4750, 6497, 180),
    m("shower-screen", 3849, 5650, 0, { w: 900 }),
  ];
}

export const DEFAULT_PROFILE: HouseholdProfile = {
  occupants: "Couple",
  cooking: "moderate",
  wfh: true,
  pets: false,
  kids: false,
  elderly: false,
  budget: "balanced",
  notes: "",
};

export function newDesign(name: string, themeId: string, items: Item[], source: Design["source"] = "manual"): Design {
  return {
    id: uid("ds"),
    name,
    themeId,
    items,
    finishes: {},
    hackedWallIds: [],
    extraWalls: [],
    extraOpenings: [],
    source,
    createdAt: Date.now(),
  };
}

export function seedProject(): Project {
  const design = newDesign("HDB suggested layout", "japandi", starterItems(), "starter");
  design.summary =
    "A practical starting point based on HDB's suggested furniture layout: TV wall on the solid bedroom wall, sofa against the structural wall, L-shaped kitchen with the sink by the window, and the second bedroom set up as a study/guest room.";
  const now = Date.now();
  return {
    id: uid("pj"),
    name: "My 4-Room BTO",
    createdAt: now,
    updatedAt: now,
    plan: structuredClone(HDB4_PLAN),
    designs: [design],
    activeDesignId: design.id,
    profile: { ...DEFAULT_PROFILE },
  };
}

export function blankProject(name: string): Project {
  const design = newDesign("Design A", "japandi", [], "manual");
  const now = Date.now();
  return {
    id: uid("pj"),
    name,
    createdAt: now,
    updatedAt: now,
    plan: { id: uid("pl"), name, ceiling: 2600, walls: [], openings: [], rooms: [] },
    designs: [design],
    activeDesignId: design.id,
    profile: { ...DEFAULT_PROFILE },
  };
}
