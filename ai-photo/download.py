"""Downloads the image models once (about 10 GB). Picks the half-precision (fp16) files where a repo
offers them, which halves the download and is what the Mac GPU runs anyway."""

import os
import sys
from pathlib import Path

from huggingface_hub import HfApi, snapshot_download

HERE = Path(__file__).resolve().parent
MODEL = os.environ.get("AI_PHOTO_MODEL", "SG161222/RealVisXL_V5.0")
CONTROLNET = "diffusers/controlnet-depth-sdxl-1.0"
VAE = "madebyollin/sdxl-vae-fp16-fix"

api = HfApi()


def patterns_for(repo: str) -> list[str]:
    files = api.list_repo_files(repo)
    keep = [f for f in files if not f.endswith((".bin", ".ckpt", ".png", ".jpg", ".md", ".gitattributes"))]
    weights = [f for f in keep if f.endswith(".safetensors")]
    out = [f for f in keep if not f.endswith(".safetensors")]
    # One weight file per folder: prefer the fp16 variant, otherwise the plain (unsharded) file.
    by_dir: dict[str, list[str]] = {}
    for f in weights:
        by_dir.setdefault(str(Path(f).parent), []).append(f)
    # A diffusers-layout repo also ships all-in-one checkpoints at its root (10+ GB): skip those.
    if len(by_dir) > 1:
        by_dir.pop(".", None)
    for d, fs in by_dir.items():
        fp16 = [f for f in fs if ".fp16." in f and "-of-" not in f]
        plain = [f for f in fs if ".fp16." not in f and "-of-" not in f]
        shards = [f for f in fs if "-of-" in f]
        pick = fp16 or plain or shards
        if len(pick) > 1 and not shards:
            # Several names for the same weights (e.g. sdxl_vae.safetensors twice over): take the standard one.
            std = [f for f in pick if Path(f).name.startswith(("diffusion_pytorch_model", "model"))]
            pick = std[:1] or pick[:1]
        out += pick
    return out


def fetch(repo: str):
    pats = patterns_for(repo)
    print(f"→ {repo}: {len(pats)} files", flush=True)
    snapshot_download(repo, allow_patterns=pats, max_workers=4)


for repo in [VAE, CONTROLNET, MODEL]:
    fetch(repo)

(HERE / ".ready").write_text(MODEL)
print("All models downloaded.", flush=True)
sys.exit(0)
