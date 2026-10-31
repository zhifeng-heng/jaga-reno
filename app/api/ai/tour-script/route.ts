import { CONVENTIONS, designText, profileText, ROLE } from "@/lib/ai/context";
import { callClaude, estimateTokens, jsonError } from "@/lib/ai/server";
import type { Design, HouseholdProfile, Plan } from "@/lib/types";

// Writes the narration for the guided tour: one line per stop, in the voice of a friendly designer
// walking the owner through their flat, tied back to what they asked for.

export const maxDuration = 120;

interface Stop {
  title: string;
  subtitle: string;
  kind: "entrance" | "room" | "peek";
  items: string[]; // what's in that room, e.g. "Platform bed (queen) 2000×2300"
}

interface Body {
  plan: Plan;
  design: Design;
  profile: HouseholdProfile;
  stops: Stop[];
  prompts: string[]; // the owner's own words: the brief and change requests behind this design
  projectName: string;
}

const schema = (n: number) => ({
  type: "object",
  additionalProperties: false,
  required: ["lines", "outro"],
  properties: {
    lines: { type: "array", items: { type: "string" }, description: `Exactly ${n} narration lines, one per stop, in order.` },
    outro: { type: "string", description: "1–2 sentence wrap-up after the last stop." },
  },
});

export async function POST(req: Request) {
  try {
    const { plan, design, profile, stops, prompts, projectName } = (await req.json()) as Body;
    if (!stops?.length) return Response.json({ error: "No tour stops." }, { status: 400 });
    const system = `${ROLE}

You are writing the voice-over for a guided video walk-through of the owner's renovated flat. Imagine a friendly Singaporean interior designer walking beside them, room by room.

Rules for each line:
- One line per stop, in the order given. 1–3 short sentences, 20–40 words. It will be read aloud by a text-to-speech voice, so write how people talk: plain words, contractions, no lists, headings, emojis, abbreviations or symbols (write "square metres", not "m²").
- Speak to the owner as "you". Present tense, as if standing in the room together.
- Tie the room back to what they asked for: refer to their brief and requests in your own words ("you wanted…", "since your mum…"). This matters most.
- Mention one practical benefit where it fits naturally: easy cleaning, storage, privacy, light, comfort, cost, or an HDB rule.
- Only mention furniture and finishes listed for that stop, plus the theme's finishes. Never invent features, fittings or materials that aren't listed (for example anti-slip tiles, soft-close hinges, smart switches).
- The first stop is the main entrance: open with a short, warm welcome to their home, then set up the living and dining area.
- For a bathroom glimpse from the doorway, keep it to one or two sentences.
- No prices.

${CONVENTIONS}`;
    const stopText = stops
      .map((s, i) => `${i + 1}. ${s.title} (${s.kind}) — ${s.subtitle}${s.items.length ? `\n   In this room: ${s.items.join("; ")}` : ""}`)
      .join("\n");
    const user = `Project: ${projectName}
${profileText(profile)}

WHAT THE OWNER ASKED FOR (their own words, oldest first)
${prompts.length ? prompts.map((p, i) => `${i + 1}. ${p}`).join("\n\n") : "(No written brief. Use the household profile above.)"}

${designText(plan, design)}
${design.decisions?.length ? `\nKEY DECISIONS\n${design.decisions.map((d) => `- ${d.title}: ${d.text}`).join("\n")}` : ""}

TOUR STOPS (${stops.length})
${stopText}

Write exactly ${stops.length} lines plus the outro.`;
    const { text, usd, spent, cap } = await callClaude(
      { route: "tour-script", system, content: [{ type: "text", text: user }], maxTokens: 3000, effort: "low", schema: schema(stops.length) },
      estimateTokens(system + user),
    );
    const out = JSON.parse(text) as { lines: string[]; outro: string };
    return Response.json({ script: out, usd, spent, cap });
  } catch (err) {
    return jsonError(err);
  }
}
