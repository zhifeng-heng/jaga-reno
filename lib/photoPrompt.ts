import * as THREE from "three";
import { cabinetMat, counterMat, roomFloor, roomWallColor, themeOf } from "./resolve";
import type { Design, Room } from "./types";

// Text prompt for the AI photo, built from the design's theme and finishes (no AI call needed).

const COLOUR_NAMES: [string, string][] = [
  ["#ffffff", "white"],
  ["#f5f5f0", "off-white"],
  ["#e8e4dc", "warm light grey"],
  ["#d9d4c7", "greige"],
  ["#c9c4b8", "light taupe"],
  ["#a9b39c", "sage green"],
  ["#8a9a8b", "muted green"],
  ["#9fb0c0", "dusty blue"],
  ["#6b7a8c", "slate blue"],
  ["#5a5a5a", "charcoal grey"],
  ["#3c3d3f", "charcoal"],
  ["#2b2b2c", "near black"],
  ["#c8a27a", "light oak"],
  ["#8b5e3c", "walnut"],
  ["#d8c8b8", "sand"],
  ["#e9d8c6", "cream"],
  ["#f3e6d2", "ivory"],
];

function nearestName(css: string) {
  const c = new THREE.Color();
  try {
    c.set(css);
  } catch {
    return "neutral";
  }
  let best = "neutral";
  let bd = Infinity;
  for (const [h, name] of COLOUR_NAMES) {
    const k = new THREE.Color(h);
    const d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2;
    if (d < bd) {
      bd = d;
      best = name;
    }
  }
  return best;
}

export function buildPhotoPrompt(design: Design, room: Room | undefined, opts: { evening: boolean; isometric: boolean }) {
  const theme = themeOf(design);
  const floor = room ? roomFloor(design, room)?.name : undefined;
  const cabinet = cabinetMat(design)?.name;
  const counter = counterMat(design)?.name;
  const wall = nearestName(roomWallColor(design, room));
  const where = room ? room.name.toLowerCase().replace(/\s*\(.*\)/, "") : "apartment";
  const kitchenish = room?.type === "kitchen" || !room;
  const parts = [
    opts.isometric
      ? `isometric cutaway view of a modern Singapore HDB apartment seen from above, dollhouse style architectural visualisation`
      : `interior photograph of the ${where} in a modern Singapore HDB apartment`,
    `${theme.name} interior design, ${theme.tagline.toLowerCase()}`,
    floor ? `${floor.toLowerCase()} flooring` : null,
    `walls painted ${wall}`,
    kitchenish && cabinet ? `${cabinet.toLowerCase()} kitchen cabinets` : null,
    kitchenish && counter ? `${counter.toLowerCase()} countertop` : null,
    opts.evening ? `evening, warm ${theme.lightTempK}K lighting, cosy, lamps on` : `soft natural daylight through the windows`,
    `realistic furniture, fabric and wood textures`,
    `interior photography, sharp focus`,
  ];
  const negative = [
    "cartoon, illustration, painting, 3d render, low quality, blurry, deformed, distorted geometry",
    "extra windows, extra doors, floating objects, text, watermark, people, pets",
    opts.isometric ? "" : "fisheye, warped walls",
  ].join(", ");
  return { prompt: parts.filter(Boolean).join(", "), negative };
}
