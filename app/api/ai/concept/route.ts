import {
  catalogText,
  conceptSchema,
  CONVENTIONS,
  designText,
  knowledgeText,
  materialsText,
  planText,
  PLACEMENT_RULES,
  profileText,
  ROLE,
  themesText,
} from "@/lib/ai/context";
import { callClaude, estimateTokens, jsonError } from "@/lib/ai/server";
import type { Design, HouseholdProfile, Plan } from "@/lib/types";

export const maxDuration = 800;

interface Body {
  plan: Plan;
  design: Design;
  profile: HouseholdProfile;
  themeId?: string;
  brief?: string;
}

export async function POST(req: Request) {
  try {
    const { plan, design, profile, themeId, brief } = (await req.json()) as Body;
    const system = `${ROLE}

You create complete furnished renovation concepts for the user's actual floor plan, as structured JSON.

${CONVENTIONS}

${PLACEMENT_RULES}
- Furnish every room sensibly: beds, wardrobes, desks where useful, living seating + TV wall, dining set, full kitchen runs (base + sink + hob + wall cabinets + fridge), washer in the service yard, shoe storage near the main door, curtains on bedroom/living windows, ceiling fans in bedrooms and living.
- Explain decisions in terms of practicality, cost, cleaning, durability, climate, HDB rules and comfort.

KNOWLEDGE BASE
${knowledgeText()}

THEMES
${themesText()}

MATERIALS (id | surface | name | tier)
${materialsText()}

CATALOGUE (id | name | kind | WxDxH | flags)
${catalogText()}`;

    const user = `FLOOR PLAN
${planText(plan, design)}

CURRENT DESIGN (for reference — improve on it, don't just copy it)
${designText(plan, design)}

${profileText(profile)}
${themeId ? `Use theme: ${themeId}.` : "Pick the theme that best suits this household."}
${brief ? `User brief: ${brief}` : ""}

Create one complete, buildable concept. Work efficiently: decide the layout room by room, compute coordinates directly, and keep each "why" to one short sentence.`;

    const { text, usd, spent, cap } = await callClaude(
      {
        route: "concept",
        system,
        content: [{ type: "text", text: user }],
        maxTokens: 64000, // includes thinking; a cut-off answer is paid for and wasted, so leave plenty of room
        effort: "medium",
        schema: conceptSchema(plan),
      },
      estimateTokens(system + user),
    );
    return Response.json({ concept: JSON.parse(text), usd, spent, cap });
  } catch (err) {
    return jsonError(err);
  }
}
