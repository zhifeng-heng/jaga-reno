import { CONVENTIONS, designText, knowledgeText, planText, profileText, ROLE } from "@/lib/ai/context";
import { callClaude, estimateTokens, jsonError } from "@/lib/ai/server";
import type { Design, HouseholdProfile, Plan } from "@/lib/types";

export const maxDuration = 120;

interface Body {
  plan: Plan;
  design: Design;
  profile: HouseholdProfile;
  question: string;
  focus?: string; // description of the selected item/room
  history?: { q: string; a: string }[];
}

export async function POST(req: Request) {
  try {
    const { plan, design, profile, question, focus, history } = (await req.json()) as Body;
    if (!question?.trim()) return Response.json({ error: "Ask a question first." }, { status: 400 });
    const system = `${ROLE}

Answer the user's question about their renovation design. Keep it under 170 words, plain language, no headings. Use short bullets only when listing options. Tie reasons to their actual flat. Mention rough cost direction ($ vs $$$) and cleaning/maintenance where relevant. If something depends on HDB approval, say so.

${CONVENTIONS}

KNOWLEDGE BASE
${knowledgeText()}`;
    const past = (history ?? []).slice(-4).map((h) => `Q: ${h.q}\nA: ${h.a}`).join("\n\n");
    const user = `${planText(plan, design)}

${designText(plan, design)}

${profileText(profile)}
${focus ? `\nThe user is looking at: ${focus}` : ""}
${past ? `\nEarlier in this conversation:\n${past}` : ""}

Question: ${question}`;
    const { text, usd, spent, cap } = await callClaude(
      { route: "ask", system, content: [{ type: "text", text: user }], maxTokens: 3000, effort: "low" },
      estimateTokens(system + user),
    );
    return Response.json({ answer: text, usd, spent, cap });
  } catch (err) {
    return jsonError(err);
  }
}
