import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs/promises";
import path from "node:path";

// Server-only helpers: one Claude call path with a hard spend cap recorded on disk.

export const MODEL = process.env.AI_MODEL || "claude-opus-5-5";
export const CAP_USD = Number(process.env.AI_BUDGET_USD || 20);
const LEDGER_PATH = path.join(process.cwd(), ".data", "ai-usage.json");

// USD per million tokens [input, output]. Fallback models are priced at their own rates.
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-5": [5, 25],
  "claude-opus-4-8": [5, 25],
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
const priceOf = (model: string): [number, number] => PRICES[model] ?? [5, 25];

export interface LedgerCall {
  at: string;
  route: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  usd: number;
}
export interface Ledger {
  spentUsd: number;
  calls: LedgerCall[];
}

export async function readLedger(): Promise<Ledger> {
  try {
    return JSON.parse(await fs.readFile(LEDGER_PATH, "utf8")) as Ledger;
  } catch {
    return { spentUsd: 0, calls: [] };
  }
}

let ledgerLock: Promise<unknown> = Promise.resolve();
function updateLedger(fn: (l: Ledger) => Ledger): Promise<Ledger> {
  const run = ledgerLock.then(async () => {
    const next = fn(await readLedger());
    await fs.mkdir(path.dirname(LEDGER_PATH), { recursive: true });
    await fs.writeFile(LEDGER_PATH, JSON.stringify(next, null, 2));
    return next;
  });
  ledgerLock = run.catch(() => undefined);
  return run;
}

// Calls in flight reserve their worst case so parallel requests can't overshoot the cap.
let reservedUsd = 0;

export function keyConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export class AiError extends Error {
  constructor(
    message: string,
    public status = 500,
  ) {
    super(message);
  }
}

export interface CallOpts {
  route: string;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  maxTokens: number;
  effort: "low" | "medium" | "high";
  schema?: Record<string, unknown>;
}

export function estimateTokens(text: string) {
  return Math.ceil(text.length / 3.2);
}

// Spend as last read from the ledger; refreshed after every call so the cap check is synchronous.
let spentKnown: number | null = null;
async function spentSoFar() {
  if (spentKnown === null) spentKnown = (await readLedger()).spentUsd;
  return spentKnown;
}

export async function callClaude(opts: CallOpts, estInputTokens: number) {
  if (!keyConfigured()) {
    throw new AiError("No API key. Add ANTHROPIC_API_KEY to .env.local and restart the app.", 401);
  }
  const [pin, pout] = priceOf(MODEL);
  // Worst case assumes the pricier fallback model and the full output budget.
  const worst = (estInputTokens * Math.max(pin, 5) + opts.maxTokens * Math.max(pout, 25)) / 1e6;
  // Check and reserve with no await in between, so two simultaneous calls can't both slip under the cap.
  const spent = await spentSoFar();
  if (spent + reservedUsd + worst > CAP_USD) {
    throw new AiError(
      `AI budget reached: $${spent.toFixed(2)} of $${CAP_USD.toFixed(2)} used. This call could cost up to $${worst.toFixed(2)}.`,
      402,
    );
  }
  reservedUsd += worst;
  try {
    const client = new Anthropic();
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: opts.maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: {
        effort: opts.effort,
        ...(opts.schema ? { format: { type: "json_schema" as const, schema: opts.schema } } : {}),
      },
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: opts.content }],
    });
    const msg = await stream.finalMessage();

    const u = msg.usage;
    const [mi, mo] = priceOf(msg.model);
    const inputEq =
      (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
    const usd = (inputEq * mi + (u.output_tokens ?? 0) * mo) / 1e6;
    const next = await updateLedger((l) => ({
      spentUsd: l.spentUsd + usd,
      calls: [
        ...l.calls.slice(-199),
        {
          at: new Date().toISOString(),
          route: opts.route,
          model: msg.model,
          inputTokens: Math.round(inputEq),
          outputTokens: u.output_tokens ?? 0,
          usd,
        },
      ],
    }));

    spentKnown = next.spentUsd;

    if (msg.stop_reason === "refusal") throw new AiError("The model declined this request. Try rephrasing.", 422);
    if (msg.stop_reason === "max_tokens") {
      throw new AiError(`The AI ran out of room before finishing, so nothing was changed ($${usd.toFixed(2)} used). Try again, or split the request into one room at a time.`, 502);
    }
    const text = msg.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return { text, usd, spent: next.spentUsd, cap: CAP_USD };
  } catch (err) {
    if (err instanceof AiError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new AiError("The API key was rejected. Check ANTHROPIC_API_KEY.", 401);
    if (err instanceof Anthropic.RateLimitError) throw new AiError("Rate limited by the API. Wait a minute and retry.", 429);
    if (err instanceof Anthropic.BadRequestError) throw new AiError(`Request rejected: ${err.message}`, 400);
    if (err instanceof Anthropic.APIError) throw new AiError(`API error ${err.status}: ${err.message}`, 502);
    throw new AiError(err instanceof Error ? err.message : "Unknown error", 500);
  } finally {
    reservedUsd -= worst;
  }
}

export function jsonError(err: unknown) {
  const e = err instanceof AiError ? err : new AiError(err instanceof Error ? err.message : "Unknown error");
  return Response.json({ error: e.message }, { status: e.status });
}
