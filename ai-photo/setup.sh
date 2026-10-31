#!/bin/sh
# One-off setup for AI photos: a private Python environment plus ~10 GB of free, open image models.
# Needs `uv` (https://docs.astral.sh/uv/) and an internet connection. Nothing runs in the cloud.
set -e
cd "$(dirname "$0")"

echo "1/3 Python environment"
uv venv --python 3.12 --quiet .venv
echo "2/3 Libraries (PyTorch, diffusers)"
uv pip install --python .venv/bin/python --quiet torch torchvision diffusers transformers accelerate safetensors pillow fastapi uvicorn huggingface_hub
echo "3/3 Models (about 10 GB, one time)"
.venv/bin/python download.py
echo "Done. Start it with: npm run ai-photo   (or it starts by itself from the app)"
