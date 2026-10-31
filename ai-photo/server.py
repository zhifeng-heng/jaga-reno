"""Local AI photo service for Reno Studio.

Takes the app's 3D render plus a depth map of the same view and repaints it as a photo-real image
with Stable Diffusion XL + ControlNet (depth). Everything runs on this Mac; nothing is uploaded.

    .venv/bin/python server.py          # listens on http://127.0.0.1:8765
"""

import base64
import io
import os
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODEL = os.environ.get("AI_PHOTO_MODEL", "SG161222/RealVisXL_V5.0")
CONTROLNET = "diffusers/controlnet-depth-sdxl-1.0"
VAE = "madebyollin/sdxl-vae-fp16-fix"
PORT = int(os.environ.get("AI_PHOTO_PORT", "8765"))
IDLE_UNLOAD_S = int(os.environ.get("AI_PHOTO_IDLE_S", "600"))  # free the ~8 GB model after this long unused

# The models were fetched by download.py: load from the local cache only, so a flaky connection or
# Hugging Face rate limit can't stall or fail start-up. (A different AI_PHOTO_MODEL downloads first.)
if (HERE / ".ready").exists() and (HERE / ".ready").read_text().strip() == MODEL:
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

import torch  # noqa: E402  (after the env var)
import uvicorn  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from PIL import Image  # noqa: E402
from pydantic import BaseModel  # noqa: E402

device = "mps" if torch.backends.mps.is_available() else "cpu"
dtype = torch.float16 if device == "mps" else torch.float32

app = FastAPI()
state = {"loaded": False, "loading": False, "error": None, "busy": False, "step": 0, "steps": 0, "phase": "idle", "job": None, "cancel": False}
jobs: dict[str, dict] = {}  # job id -> {"status": "pending" | "done" | "error", ...}
lock = threading.Lock()
pipe = None
last_used = time.time()


def load():
    global pipe
    from diffusers import AutoencoderKL, ControlNetModel, DPMSolverMultistepScheduler, StableDiffusionXLControlNetImg2ImgPipeline

    global last_used
    state["loading"] = True
    state["phase"] = "loading"
    state["error"] = None
    last_used = time.time()
    try:
        vae = AutoencoderKL.from_pretrained(VAE, torch_dtype=dtype)
        controlnet = ControlNetModel.from_pretrained(CONTROLNET, torch_dtype=dtype, variant="fp16", use_safetensors=True)
        p = StableDiffusionXLControlNetImg2ImgPipeline.from_pretrained(
            MODEL, controlnet=controlnet, vae=vae, torch_dtype=dtype, variant="fp16", use_safetensors=True
        )
        p.scheduler = DPMSolverMultistepScheduler.from_config(p.scheduler.config, use_karras_sigmas=True)
        p.to(device)
        # Decode the image in slices/tiles: much less memory on a 16 GB Mac.
        if hasattr(p.vae, "enable_slicing"):
            p.vae.enable_slicing()
            p.vae.enable_tiling()
        else:  # older diffusers
            p.enable_vae_slicing()
            p.enable_vae_tiling()
        p.set_progress_bar_config(disable=True)
        pipe = p
        state["loaded"] = True
    except Exception as e:  # noqa: BLE001
        state["error"] = f"{type(e).__name__}: {e}"
    finally:
        state["loading"] = False
        state["phase"] = "idle"


class Req(BaseModel):
    image: str  # data URL or base64 PNG/JPEG of the 3D render
    depth: str  # data URL or base64 PNG, white = near
    prompt: str
    negative: str = ""
    strength: float = 0.65  # how far from the render the AI may stray (0 = keep, 1 = ignore)
    control: float = 0.7  # how strictly to follow the depth map
    steps: int = 28
    guidance: float = 6.0
    seed: int | None = None
    width: int = 1024
    height: int = 768


def decode(s: str) -> Image.Image:
    if "," in s[:64]:
        s = s.split(",", 1)[1]
    return Image.open(io.BytesIO(base64.b64decode(s))).convert("RGB")


def unload():
    """Drops the model so the machine gets its memory back; the next request reloads it."""
    global pipe
    with lock:
        if pipe is None:
            return
        pipe = None
        state.update(loaded=False, phase="idle")
        import gc

        gc.collect()
        if device == "mps":
            torch.mps.empty_cache()


def idle_watch():
    while True:
        time.sleep(30)
        if state["loaded"] and not state["busy"] and time.time() - last_used > IDLE_UNLOAD_S:
            unload()


@app.post("/reload")
def reload():
    """Clears a failed load and tries again."""
    if not state["loading"]:
        state["error"] = None
        unload()
        threading.Thread(target=load, daemon=True).start()
    return {"ok": True}


@app.post("/cancel/{job}")
def cancel(job: str):
    """Stops that job: now if it's painting, or before it starts if it hasn't yet."""
    if job in jobs and jobs[job].get("status") == "pending":
        jobs[job]["cancelled"] = True
    if state["job"] == job:
        state["cancel"] = True
    return {"ok": True}


@app.get("/health")
def health():
    return {"ok": True, "device": device, "model": MODEL, **{k: state[k] for k in ("loaded", "loading", "error", "busy")}}


@app.get("/progress")
def progress():
    return {k: state[k] for k in ("busy", "step", "steps", "phase", "loaded", "loading", "error", "job")}


@app.get("/result/{job}")
def result(job: str):
    return jobs.get(job) or {"status": "error", "message": "Unknown job (the service may have restarted)."}


@app.post("/generate")
def generate(req: Req):
    """Starts painting in the background and returns a job id to poll with /result/{job}."""
    if not state["loaded"]:
        if not state["loading"]:
            threading.Thread(target=load, daemon=True).start()
        return {"error": "loading", "message": "Loading the image model (first time takes a minute or two)."}
    # Take the lock here (not in the thread) so two quick requests can't both be accepted.
    if not lock.acquire(blocking=False):
        return {"error": "busy", "message": "Already painting another image."}
    job = os.urandom(6).hex()
    jobs[job] = {"status": "pending"}
    for old in list(jobs)[:-8]:  # keep the last few results only
        jobs.pop(old, None)
    # img2img only runs the last strength × steps denoising steps; report that so progress reaches 100%.
    real_steps = max(1, min(req.steps, int(req.steps * max(0.2, min(0.95, req.strength)))))
    state.update(busy=True, step=0, steps=real_steps, phase="painting", job=job, cancel=False)
    threading.Thread(target=paint, args=(job, req), daemon=True).start()
    return {"job": job}


class Cancelled(Exception):
    pass


def paint(job: str, req: Req):
    global last_used
    try:
        if jobs.get(job, {}).get("cancelled"):
            raise Cancelled()
        last_used = time.time()
        t0 = time.time()
        w = max(512, min(1536, req.width // 64 * 64))
        h = max(512, min(1536, req.height // 64 * 64))
        init = decode(req.image).resize((w, h), Image.LANCZOS)
        depth = decode(req.depth).resize((w, h), Image.BILINEAR)
        seed = req.seed if req.seed is not None else int.from_bytes(os.urandom(4), "little")
        gen = torch.Generator(device="cpu").manual_seed(seed)

        def on_step(p, i, t, kw):
            state["step"] = i + 1
            if state["cancel"]:
                p._interrupt = True  # diffusers stops after this step
            return kw

        out = pipe(
            prompt=req.prompt,
            negative_prompt=req.negative or None,
            image=init,
            control_image=depth,
            strength=max(0.2, min(0.95, req.strength)),
            controlnet_conditioning_scale=max(0.0, min(1.5, req.control)),
            num_inference_steps=req.steps,
            guidance_scale=req.guidance,
            generator=gen,
            width=w,
            height=h,
            callback_on_step_end=on_step,
        ).images[0]
        if state["cancel"]:
            raise Cancelled()
        buf = io.BytesIO()
        out.save(buf, format="JPEG", quality=93)
        jobs[job] = {
            "status": "done",
            "image": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(),
            "seed": seed,
            "seconds": round(time.time() - t0, 1),
            "width": w,
            "height": h,
        }
    except Cancelled:
        jobs[job] = {"status": "error", "message": "Cancelled."}
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "out of memory" in msg.lower() or "MPS backend" in msg:
            jobs[job] = {"status": "error", "message": "Ran out of graphics memory. Close other apps or try a smaller 3D view."}
        else:
            jobs[job] = {"status": "error", "message": f"{type(e).__name__}: {msg[:400]}"}
    finally:
        state.update(busy=False, phase="idle", job=None, cancel=False)
        last_used = time.time()
        if device == "mps":
            torch.mps.empty_cache()
        lock.release()


if __name__ == "__main__":
    if not (HERE / ".ready").exists():
        raise SystemExit("Models not downloaded yet. Run setup.sh first.")
    threading.Thread(target=load, daemon=True).start()
    threading.Thread(target=idle_watch, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
