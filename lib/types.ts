// Shared domain model. All plan units are millimetres.
// Plan coordinates: x → right, y → down (same as the floor-plan image).

export type Pt = { x: number; y: number };

// ---------------------------------------------------------------- plan

export type WallKind =
  | "structural" // shaded black on HDB plan – never hack
  | "partition" // non-structural internal wall – hacking needs HDB approval
  | "external" // façade / non-structural external wall (windows live here)
  | "shelter" // household shelter (HS) – untouchable
  | "glass"; // user-added glass / sliding partition

export interface Wall {
  id: string;
  a: Pt;
  b: Pt;
  thickness: number;
  kind: WallKind;
  wet?: boolean; // wall of a bathroom / wet area (waterproofing)
}

export type OpeningType = "door" | "sliding" | "bifold" | "main" | "window";

export interface Opening {
  id: string;
  wallId: string;
  type: OpeningType;
  offset: number; // mm from wall.a to the opening centre, along the wall
  width: number;
  height: number; // head height from floor
  sill: number; // bottom height from floor (0 for doors)
  swing?: 1 | -1; // side of the wall the leaf swings into (+1 = left-hand normal of a→b)
  hinge?: "a" | "b"; // hinge end, nearer wall.a or wall.b
}

export type RoomType =
  | "living"
  | "dining"
  | "bedroom"
  | "master"
  | "kitchen"
  | "bath"
  | "service"
  | "shelter"
  | "ledge"
  | "foyer"
  | "study"
  | "other";

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  poly: Pt[];
}

export interface Plan {
  id: string;
  name: string;
  ceiling: number; // floor-to-ceiling height
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  source?: string;
}

// ---------------------------------------------------------------- knowledge base

export type RationaleTag =
  | "practical"
  | "cost"
  | "cleaning"
  | "durability"
  | "climate"
  | "hdb"
  | "space"
  | "comfort"
  | "safety";

export interface Reason {
  tag: RationaleTag;
  text: string;
}

export type FurnitureKind =
  | "bed"
  | "platformBed"
  | "wardrobe"
  | "sofa"
  | "sofaL"
  | "armchair"
  | "coffeeTable"
  | "sideTable"
  | "tvConsole"
  | "tv"
  | "featureWall"
  | "diningTable"
  | "diningChair"
  | "bench"
  | "desk"
  | "officeChair"
  | "bookshelf"
  | "kitchenBase"
  | "kitchenSink"
  | "kitchenHob"
  | "kitchenWall"
  | "kitchenTall"
  | "island"
  | "fridge"
  | "washer"
  | "washerDryerStack"
  | "utilityCabinet"
  | "shoeCabinet"
  | "bedside"
  | "dresser"
  | "rug"
  | "plant"
  | "pendant"
  | "ceilingFan"
  | "floorLamp"
  | "toilet"
  | "vanity"
  | "showerScreen"
  | "mirrorCabinet"
  | "curtain"
  | "shelves"
  // curves & arches
  | "archFrame"
  | "archNiche"
  | "curvedWall"
  | "curvedPanel"
  | "sofaCurved"
  | "islandCurved"
  | "shelvesCurved"
  | "shelvesCurvedLeft"
  | "mirrorArch"
  | "rugRound";

export type CatalogCategory =
  | "Living"
  | "Dining"
  | "Bedroom"
  | "Study"
  | "Kitchen"
  | "Bath"
  | "Utility"
  | "Decor"
  | "Lighting"
  | "Curves & arches";

export interface CatalogItem {
  id: string;
  name: string;
  kind: FurnitureKind;
  category: CatalogCategory;
  w: number; // width (local x), mm
  d: number; // depth (local y, front faces +y at rot 0), mm
  h: number; // height, mm
  elevation?: number; // bottom height above floor, mm (wall cabinets, TV, pendants)
  carpentry?: boolean; // custom built-in by contractor
  resizable?: boolean;
  costSGD?: [number, number]; // indicative installed cost range, see costPer
  costPer?: "unit" | "footRun"; // footRun → multiply by width in feet (304.8mm)
  rooms?: RoomType[]; // where it usually goes
  description: string;
  reasons: Reason[];
  tips?: string[];
  clearance?: { front?: number; sides?: number }; // recommended clear space, mm
}

export type MaterialSurface = "floor" | "wall" | "cabinet" | "counter";
export type MaterialPattern =
  | "plain"
  | "wood"
  | "herringbone"
  | "tile"
  | "stone"
  | "concrete"
  | "terrazzo"
  | "slat";

export interface Material {
  id: string;
  name: string;
  surface: MaterialSurface;
  pattern: MaterialPattern;
  color: string; // base colour hex
  color2?: string; // grout / grain / veining hex
  roughness: number; // 0..1 for PBR
  metalness?: number;
  tile?: number; // plank / tile module in mm (pattern scale)
  tier: 1 | 2 | 3; // $, $$, $$$
  costPerM2?: [number, number]; // indicative installed SGD per m²
  wetOk?: boolean; // suitable for bathrooms / wet kitchen
  description: string;
  reasons: Reason[];
  cons?: string[];
}

export interface ThemePalette {
  wall: string; // main wall paint
  accentWall: string; // feature wall paint
  wood: string;
  woodDark: string;
  fabric: string; // main upholstery
  fabric2: string; // cushions / bedding accent
  metal: string; // handles, legs, fittings
  accent: string; // decor accent
  ceiling: string;
}

export interface Theme {
  id: string;
  name: string;
  tagline: string;
  description: string;
  palette: ThemePalette;
  floors: { living: string; bedroom: string; kitchen: string; wet: string }; // material ids
  cabinetMaterial: string; // material id (surface "cabinet")
  counterMaterial: string; // material id (surface "counter")
  lightTempK: number; // recommended colour temperature
  reasons: Reason[];
  watchOuts: string[];
  swatches: string[]; // 4-6 hex for previews
}

export interface KnowledgeTopic {
  id: string;
  title: string;
  summary: string;
  points: string[];
  tags: RationaleTag[];
}

// Resolved colours handed to furniture renderers (2D + 3D).
export interface Look {
  wood: string;
  woodDark: string;
  fabric: string;
  fabric2: string;
  metal: string;
  cabinet: string;
  counter: string;
  accent: string;
  white: string;
  ceiling?: string;
  wall?: string; // main wall paint, for plastered pieces like arches and curved walls
  cabinetFinish?: Material; // drives grain / plain laminate in 3D
  counterFinish?: Material; // drives stone veining in 3D
}

// ---------------------------------------------------------------- design (one variant)

export type Rot = 0 | 90 | 180 | 270;

export interface Item {
  id: string;
  catalogId: string;
  x: number; // centre, plan mm
  y: number;
  rot: Rot; // clockwise on plan; at 0 the back is at -y and the front faces +y
  w: number;
  d: number;
  h: number;
  elevation?: number;
  color?: string; // optional override for the main finish
  why?: string; // design-specific reasoning (e.g. from AI)
}

export interface RoomFinish {
  floor?: string; // material id
  wallColor?: string; // hex
}

export interface Decision {
  title: string;
  text: string;
  tags: RationaleTag[];
}

export interface Design {
  id: string;
  name: string;
  themeId: string;
  items: Item[];
  finishes: Record<string, RoomFinish>; // by room id
  cabinetMaterial?: string;
  counterMaterial?: string;
  hackedWallIds: string[];
  extraWalls: Wall[];
  extraOpenings: Opening[];
  summary?: string;
  decisions?: Decision[];
  source: "starter" | "ai" | "manual";
  createdAt: number;
  tourScript?: TourScript; // narration for the guided tour, cached per design
}

export interface TourScript {
  key: string; // which tour stops it was written for
  lines: string[]; // one per stop
  outro: string;
  ai: boolean; // written by the AI (vs the free template)
}

export interface Underlay {
  imageId?: string; // the uploaded plan, in image storage (lib/media.ts)
  dataUrl?: string; // embedded image: only in backups and old saves
  widthPx: number;
  heightPx: number;
  mmPerPx: number;
  x: number; // plan position of the image's top-left, mm
  y: number;
  opacity: number;
  visible: boolean;
}

export interface HouseholdProfile {
  occupants: string; // free text e.g. "Couple, planning kids"
  cooking: "light" | "moderate" | "heavy";
  wfh: boolean;
  pets: boolean;
  kids: boolean;
  elderly: boolean;
  budget: "lean" | "balanced" | "premium";
  notes: string;
}

export interface Snapshot {
  id: string;
  designId: string;
  label: string;
  imageId?: string; // JPEG of a 3D view, in image storage (lib/media.ts)
  dataUrl?: string; // embedded image: only in backups, old saves and transient report views
  at: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  plan: Plan;
  designs: Design[];
  activeDesignId: string;
  underlay?: Underlay;
  profile: HouseholdProfile;
  snapshots?: Snapshot[];
}
