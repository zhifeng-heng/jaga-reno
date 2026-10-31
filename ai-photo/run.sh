#!/bin/sh
# Starts the local AI photo service on http://127.0.0.1:8765
cd "$(dirname "$0")"
[ -x .venv/bin/python ] || { echo "Run ai-photo/setup.sh first."; exit 1; }
exec .venv/bin/python server.py
