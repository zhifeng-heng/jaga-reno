import {
  catalogText,
  CONVENTIONS,
  designText,
  editSchema,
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
  instruction: string;
}

export async function POST(req: Request) {
  try {
    const { plan, design, profile, instruction } = (await req.json()) as Body;
    if (!instruction?.trim()) return Response.json({ error: "Describe what you'd like to change." }, { status: 400 });
    const system = `${ROLE}

You edit the user's existing renovation design according to their instruction, returning a compact list of changes as JSON.
Make every change the instruction needs (it may be large, e.g. "redo the living room" or "turn bedroom 3 into a nursery") and keep everything else as it is. When you move something, make room for it properly (shift or remove what's in the way). Use "keep" for theme/cabinet/counter unless the instruction asks to change them. Explain each meaningful change in "decisions".

${CONVENTIONS}

${PLACEMENT_RULES}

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

CURRENT DESIGN (item lines start with the item id)
${designText(plan, design)}

${profileText(profile)}

INSTRUCTION: ${instruction}

Work efficiently and return only the changes.`;
    const { text, usd, spent, cap } = await callClaude(
      {
        route: "edit",
        system,
        content: [{ type: "text", text: user }],
        maxTokens: 64000, // includes thinking; a cut-off answer is paid for and wasted, so leave plenty of room
        effort: "medium",
        schema: editSchema(plan),
      },
      estimateTokens(system + user),
    );
    return Response.json({ edit: JSON.parse(text), usd, spent, cap });
  } catch (err) {
    return jsonError(err);
  }
}
