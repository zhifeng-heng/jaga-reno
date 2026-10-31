import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

// A copy of the app's saved data in the project folder (.data/store), alongside the browser's own
// storage. It survives clearing the browser, switching browsers or running on another port.
//   GET/PUT  ?kind=state|assistant   projects and designs / AI chats (JSON)
//   GET/PUT/DELETE ?media=<id>       one image (data URL text)
//   GET      ?media=*                ids of all stored images
// .data is gitignored, so none of this goes into the repo.

const ROOT = process.env.RENO_STORE_DIR || path.join(process.cwd(), ".data", "store"); // override for testing
const MEDIA = path.join(ROOT, "media");
const KINDS = new Set(["state", "assistant"]);
const ID = /^[A-Za-z0-9_-]{1,80}$/;

async function atomicWrite(file: string, data: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, data, "utf8");
  await rename(tmp, file);
}

const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
const bad = (msg: string) => NextResponse.json({ error: msg }, { status: 400 });

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind");
  const media = q.get("media");
  try {
    if (kind) {
      if (!KINDS.has(kind)) return bad("Unknown kind");
      // Nothing saved yet is a normal answer, not an error: reply null.
      const text = await readFile(path.join(ROOT, `${kind}.json`), "utf8").catch((e) => (missing(e) ? "null" : Promise.reject(e)));
      return new NextResponse(text, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (media === "*") {
      const names = await readdir(MEDIA).catch((e) => (missing(e) ? [] : Promise.reject(e)));
      return NextResponse.json(names.filter((n) => n.endsWith(".txt")).map((n) => n.slice(0, -4)));
    }
    if (media) {
      if (!ID.test(media)) return bad("Bad id");
      const text = await readFile(path.join(MEDIA, `${media}.txt`), "utf8");
      return new NextResponse(text, { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    }
    return bad("Say what to read");
  } catch (e) {
    if (missing(e)) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind");
  const media = q.get("media");
  const body = await req.text();
  try {
    if (kind) {
      if (!KINDS.has(kind)) return bad("Unknown kind");
      JSON.parse(body); // never replace good data with something unreadable
      const file = path.join(ROOT, `${kind}.json`);
      // Keep the previous version as a safety copy.
      await copyFile(file, path.join(ROOT, `${kind}.prev.json`)).catch((e) => (missing(e) ? undefined : Promise.reject(e)));
      await atomicWrite(file, body);
      return NextResponse.json({ ok: true });
    }
    if (media) {
      if (!ID.test(media)) return bad("Bad id");
      if (!body.startsWith("data:image/")) return bad("Not an image");
      await atomicWrite(path.join(MEDIA, `${media}.txt`), body);
      return NextResponse.json({ ok: true });
    }
    return bad("Say what to write");
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof SyntaxError ? 400 : 500 });
  }
}

export async function DELETE(req: Request) {
  const media = new URL(req.url).searchParams.get("media");
  if (!media || !ID.test(media)) return bad("Bad id");
  await rm(path.join(MEDIA, `${media}.txt`), { force: true });
  return NextResponse.json({ ok: true });
}
