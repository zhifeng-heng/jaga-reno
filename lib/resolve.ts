import { getMaterial } from "./materials";
import { getTheme, THEMES } from "./themes";
import type { Design, Look, Material, Room, Theme } from "./types";

// Resolve what a design actually looks like: theme defaults, overridden by per-design choices.

export function themeOf(design: Design): Theme {
  return getTheme(design.themeId) ?? THEMES[0];
}

export function defaultFloorId(theme: Theme, room: Room): string {
  switch (room.type) {
    case "bedroom":
    case "master":
      return theme.floors.bedroom;
    case "kitchen":
      return theme.floors.kitchen;
    case "bath":
    case "service":
      return theme.floors.wet;
    case "shelter":
    case "ledge":
      return "hdb-original";
    default:
      return theme.floors.living;
  }
}

export function roomFloor(design: Design, room: Room): Material | undefined {
  const id = design.finishes[room.id]?.floor ?? defaultFloorId(themeOf(design), room);
  return getMaterial(id);
}

export function roomWallColor(design: Design, room: Room | undefined): string {
  const theme = themeOf(design);
  if (!room) return theme.palette.wall;
  if (room.type === "bath") return "#ecebe7"; // HDB-supplied wall tiles
  if (room.type === "shelter" || room.type === "ledge") return "#e4e2dd";
  return design.finishes[room.id]?.wallColor ?? theme.palette.wall;
}

export function cabinetMat(design: Design): Material | undefined {
  return getMaterial(design.cabinetMaterial ?? themeOf(design).cabinetMaterial);
}

export function counterMat(design: Design): Material | undefined {
  return getMaterial(design.counterMaterial ?? themeOf(design).counterMaterial);
}

export function resolveLook(design: Design): Look {
  const t = themeOf(design);
  const cab = cabinetMat(design);
  const ctr = counterMat(design);
  return {
    wood: t.palette.wood,
    woodDark: t.palette.woodDark,
    fabric: t.palette.fabric,
    fabric2: t.palette.fabric2,
    metal: t.palette.metal,
    cabinet: cab?.color ?? "#e9e5dd",
    counter: ctr?.color ?? "#f2f0ec",
    accent: t.palette.accent,
    white: "#f6f4f0",
    ceiling: t.palette.ceiling,
    wall: t.palette.wall,
    cabinetFinish: cab,
    counterFinish: ctr,
  };
}
