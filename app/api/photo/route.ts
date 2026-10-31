import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

// Bridge to the local AI photo service (ai-photo/server.py). GET reports its state and starts it when
// it's installed but not running; POST forwards a render + depth map and returns the painted image.

export const maxDuration = 60;

const DIR = path.join(process.cwd(), "ai-photo");
const SERVICE = `http://127.0.0.1:${process.env.AI_PHOTO_PORT ?? "8765"}`;
let child: ReturnType<typeof spawn> | null = null;

type Progress = { busy: boolean; step: number; steps: number; phase: string; loaded: boolean; loading: boolean; error: string | null };

async function progress(): Promise<Progress | null> {
  try {
    const r = await fetch(`${SERVICE}/progress`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    return r.ok ? ((await r.json()) as Progress) : null;
  } catch {
    return null;
  }
}

function installed() {
  return existsSync(path.join(DIR, ".venv", "bin", "python")) && existsSync(path.join(DIR, ".ready"));
}

function start() {
  if (child && child.exitCode === null) return; // still starting (importing torch takes a while)
  const log = openSync(path.join(DIR, "server.log"), "a");
  child = spawn(path.join(DIR, ".venv", "bin", "python"), ["server.py"], { cwd: DIR, detached: true, stdio: ["ignore", log, log] });
  child.on("exit", () => closeSync(log));
  child.unref();
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  if (params.get("reload")) {
    await fetch(`${SERVICE}/reload`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    return NextResponse.json({ state: "loading" });
  }
  const job = params.get("job");
  if (job) {
    try {
      const r = await fetch(`${SERVICE}/result/${encodeURIComponent(job)}`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
      return NextResponse.json(await r.json(), { status: r.status });
    } catch {
      return NextResponse.json({ status: "error", message: "The AI photo service isn't responding." }, { status: 502 });
    }
  }
  const p = await progress();
  if (!p) {
    if (!installed()) return NextResponse.json({ state: "not-installed" });
    start();
    return NextResponse.json({ state: "starting" });
  }
  if (p.error) return NextResponse.json({ state: "error", message: p.error });
  if (!p.loaded) {
    // The service frees the model after a while unused; ask it to load again (it ignores repeats).
    if (!p.loading) await fetch(`${SERVICE}/reload`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    return NextResponse.json({ state: "loading" });
  }
  if (p.busy) return NextResponse.json({ state: "busy", step: p.step, steps: p.steps });
  return NextResponse.json({ state: "ready" });
}

// Stops a painting (the user pressed Cancel).
export async function DELETE(req: Request) {
  const job = new URL(req.url).searchParams.get("job");
  if (job) await fetch(`${SERVICE}/cancel/${encodeURIComponent(job)}`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request) {
  const body = await req.text();
  try {
    const r = await fetch(`${SERVICE}/generate`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(30000) });
    return NextResponse.json(await r.json(), { status: r.status });
  } catch (e) {
    return NextResponse.json({ error: "offline", message: e instanceof Error ? e.message : "The AI photo service isn't responding." }, { status: 502 });
  }
}
