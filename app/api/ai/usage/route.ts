import { CAP_USD, keyConfigured, MODEL, readLedger } from "@/lib/ai/server";

export async function GET() {
  const l = await readLedger();
  return Response.json({
    spent: l.spentUsd,
    cap: CAP_USD,
    model: MODEL,
    keyConfigured: keyConfigured(),
    calls: l.calls.slice(-10).reverse(),
  });
}
