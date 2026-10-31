// Client side of the local AI photo service (see app/api/photo/route.ts and ai-photo/).

export type AiPhotoStatus =
  | { state: "not-installed" }
  | { state: "starting" }
  | { state: "loading" }
  | { state: "busy"; step: number; steps: number }
  | { state: "ready" }
  | { state: "error"; message: string };

export interface AiPhotoRequest {
  image: string;
  depth: string;
  prompt: string;
  negative: string;
  strength: number;
  control: number;
  steps: number;
  guidance: number;
  seed?: number;
  width: number;
  height: number;
}

export interface AiPhotoResult {
  image: string;
  seed: number;
  seconds: number;
  width: number;
  height: number;
}

const CANT_REACH = "Can't reach the app. Is it still running in Terminal (npm run dev)?";

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { cache: "no-store", signal });
  } catch (e) {
    if (signal?.aborted) throw new Error("Cancelled");
    throw new Error(CANT_REACH, { cause: e });
  }
  try {
    return (await r.json()) as T;
  } catch {
    throw new Error(CANT_REACH);
  }
}

export async function aiPhotoStatus(signal?: AbortSignal): Promise<AiPhotoStatus> {
  return getJson<AiPhotoStatus>("/api/photo", signal);
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("Cancelled"));
    });
  });

// Waits until the service can take a request (up to 12 minutes: another image may be painting).
// Reports what it's doing meanwhile. A failed model load is retried once.
export async function waitForAiPhoto(onState: (s: AiPhotoStatus) => void, signal?: AbortSignal): Promise<AiPhotoStatus> {
  const t0 = Date.now();
  let retried = false;
  while (Date.now() - t0 < 12 * 60_000) {
    const s = await aiPhotoStatus(signal);
    if (s.state === "error" && !retried) {
      retried = true;
      await getJson("/api/photo?reload=1", signal).catch(() => undefined);
      onState({ state: "loading" });
      await sleep(3000, signal);
      continue;
    }
    onState(s);
    if (s.state === "ready" || s.state === "not-installed" || s.state === "error") return s;
    await sleep(s.state === "busy" ? 1000 : 2000, signal);
  }
  return { state: "error", message: "The AI photo service didn't become ready. Check ai-photo/server.log." };
}

export async function cancelAiPhoto(job: string) {
  await fetch(`/api/photo?job=${encodeURIComponent(job)}`, { method: "DELETE", keepalive: true }).catch(() => undefined);
}

// Starts the painting and waits for it (the service works in the background; we poll for the result,
// so a slow image can't hit any request time limit).
export async function generateAiPhoto(req: AiPhotoRequest, signal?: AbortSignal, onJob?: (job: string) => void): Promise<AiPhotoResult> {
  let r: Response;
  try {
    r = await fetch("/api/photo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req), signal });
  } catch (e) {
    throw new Error(signal?.aborted ? "Cancelled" : CANT_REACH, { cause: e });
  }
  const started = (await r.json().catch(() => ({}))) as { job?: string; error?: string; message?: string };
  if (!started.job) throw new Error(started.message ?? "The AI photo service didn't accept the request.");
  if (signal?.aborted) {
    // Cancelled while the request was in flight: the service has the job, so tell it to stop.
    void cancelAiPhoto(started.job);
    throw new Error("Cancelled");
  }
  onJob?.(started.job);
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60_000) {
    await sleep(1500, signal);
    const data = await getJson<{ status: "pending" | "done" | "error"; message?: string } & Partial<AiPhotoResult>>(`/api/photo?job=${started.job}`, signal);
    if (data.status === "done" && data.image) return data as AiPhotoResult;
    if (data.status === "error") throw new Error(data.message ?? "Painting failed.");
  }
  throw new Error("Timed out waiting for the AI photo.");
}

// Looks: how far the AI may stray from the 3D render.
export const AI_PHOTO_LOOKS = {
  faithful: { label: "Faithful", hint: "Keeps the furniture shapes and colours; adds realism", strength: 0.5, control: 0.9 },
  balanced: { label: "Balanced", hint: "Realistic furniture and textures, same layout", strength: 0.65, control: 0.75 },
  creative: { label: "Creative", hint: "Magazine look; furniture may change", strength: 0.8, control: 0.6 },
} as const;
export type AiPhotoLook = keyof typeof AI_PHOTO_LOOKS;
