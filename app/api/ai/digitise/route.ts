import { DIGITISE_SCHEMA } from "@/lib/ai/context";
import { AiError, callClaude, jsonError } from "@/lib/ai/server";

export const maxDuration = 800;

interface Body {
  image: string; // data URL (PNG/JPEG), already downscaled by the client
  width: number;
  height: number;
  hint?: string;
}

export async function POST(req: Request) {
  try {
    const { image, width, height, hint } = (await req.json()) as Body;
    const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(image ?? "");
    if (!m) throw new AiError("Expected a PNG, JPEG or WebP image.", 400);
    const mediaType = m[1] as "image/png" | "image/jpeg" | "image/webp";
    const system = `You digitise architectural floor plans (Singapore HDB style) into vector geometry.
Return coordinates in IMAGE PIXELS of the provided image (${width}×${height}, origin top-left, y down).
- walls: centre-line segments. Walls shaded solid black on HDB plans are "structural"; the household shelter (HS) walls are "shelter"; outer façade walls with windows are "external"; thin internal walls are "partition". Make walls meet at corners (shared endpoints). Ignore furniture, dimension lines, text and hatch.
- openings: for each door/window give the two jamb endpoints on its wall (ax,ay)-(bx,by). Use "main" for the entrance door, "bifold" for folding doors (V symbol), "sliding" for sliding doors, "window" for windows.
- rooms: polygon of each room's interior floor area, following wall faces, with name and type (include the household shelter, service yard, bathrooms, aircon ledge).
Be precise; prefer axis-aligned geometry where the drawing is orthogonal.`;
    const { text, usd, spent, cap } = await callClaude(
      {
        route: "digitise",
        system,
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: m[2] } },
          { type: "text", text: `Digitise this floor plan.${hint ? ` Notes from the user: ${hint}` : ""}` },
        ],
        maxTokens: 64000, // includes thinking; a cut-off answer is paid for and wasted, so leave plenty of room
        effort: "high",
        schema: DIGITISE_SCHEMA,
      },
      Math.ceil((width * height) / 750) + 800,
    );
    return Response.json({ result: JSON.parse(text), usd, spent, cap });
  } catch (err) {
    return jsonError(err);
  }
}
