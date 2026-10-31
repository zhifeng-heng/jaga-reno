# Reno Studio

Plan a 4-room HDB BTO renovation in 2D and 3D, try themes side by side, and see the reasoning behind every choice: practicality, cost, ease of cleaning, durability, our climate and HDB rules.

Runs locally on your computer. Your projects, designs, images and AI chats are saved twice: in the browser, and as a copy in the project folder under `.data/store/` (the newer copy wins when the app starts). The folder copy survives clearing the browser, switching browsers or changing the port, and `.data/` is never committed to git. For a file you can keep elsewhere or move to another computer, use **Export → Back up project** (includes images and AI chats).

## Run it

```bash
npm install        # first time only
npm run dev        # then open http://localhost:3000
```

## What's inside

| Area | What you can do |
|---|---|
| **Your flat** | The 4-Room Type 1 plan from `floorplans/Floor Plan.pdf` comes pre-digitised: walls, doors, windows, rooms, and which walls are structural (black on the HDB plan). It opens with a furnished starter layout. |
| **2D plan** | Drag furniture (it snaps flush to walls), press R to rotate, ⌘D to duplicate, ⌫ to delete, arrow keys to nudge. When you select a piece, the plan shows live distances to walls and other furniture. |
| **3D view** | Orbit, pan and zoom. Also: Overview / Top views, eye-level views of each room, **Walk** mode (W A S D or arrow keys, drag to look), rotate 90°, Spin, Cutaway walls, Daylight / Evening lighting, **full screen** (F). Real-time shading includes ambient occlusion, soft shadows, textured floors, wood grain, fabric, skirting, ceilings with downlights, and a view of neighbouring blocks out of the windows. |
| **Photo** | Renders the current view with a GPU path tracer in your browser (real light bounces, sunlight through the windows), then cleans the grain with a denoiser guided by the room's surfaces. Choose **Draft** (~25 s), **Standard** (~1–2 min) or **High** (a few minutes); it stops by itself once the image is clean and shows the time left. Brightness can be adjusted at any time. Download it or add it to the report. |
| **AI photo** | Repaints the current 3D view as a photo-real impression using a free image model that runs on your Mac (Stable Diffusion XL + a depth guide, nothing uploaded). One-time setup: `npm run ai-photo:setup` (Python environment + about 10 GB of models, needs [uv](https://docs.astral.sh/uv/)). After that the app starts the service by itself; or run `npm run ai-photo`. About 2–3 minutes per image on an Apple Silicon Mac with 16 GB (faster with fewer apps open). The layout and finishes come from your design; the furniture is illustrative, so don't measure from it. |
| **Tour** | A guided walk-through like a viewing with an agent: in through the main door, living, dining, kitchen, each bedroom, with a look into the bathrooms. Pause, restart, or **Record video** to save it as an MP4/WebM with room captions. |
| **Themes** | Japandi, Scandinavian, Modern Minimalist, Industrial, Modern Luxe, Tropical Resort. Each sets colours, floors, carpentry and countertop. Your own overrides are kept. |
| **Finishes** | Floor per room (wet rooms only offer wet-rated finishes), carpentry laminate, countertop, wall paint. |
| **Why?** | Click any furniture, room, wall or door to see tagged reasons, trade-offs, tips, indicative cost and relevant HDB guidance. |
| **Checks** | Flags blocked door swings (household shelter and main door are errors), tight clearances, furniture clashing with walls, carpentry fixed to shelter walls, finishes that aren't wet-safe, and the bathroom 3-year no-hack rule. |
| **Budget** | Indicative S$ ranges by category and line item. Use them to compare variants, not as quotes. |
| **Variants** | Each tab in the top bar is one design for the same flat. **+ New design** duplicates the current one, adds a fresh HDB suggested layout or an empty plan, or opens the AI to design one, so you can compare ideas. Double-click a tab to rename it. |
| **AI assistant** | Click **AI assistant** (top right) to open it in the right panel. **New design** creates a complete design from your brief (use **Brief template** to fill in the basics), **Change design** edits the current one (undoable), and **Ask** answers questions about the design or the selected item. Your household profile is saved and used for every request. |
| **Layout** | Hide or show the side panels from the top bar. On smaller windows (under ~1280 px) panels float over the canvas one at a time; on phones there's a tab bar at the bottom and panels slide up as sheets, with pinch-to-zoom on the plan. Right-click a design tab (or use its ▾) to rename, duplicate or delete it. |
| **Upload a plan** | PNG, JPG or PDF. Set the scale from a known length, then trace walls and rooms, or use AI auto-detect. |
| **Export** | Design report (print → PDF) with plan, 3D views, finishes, furniture list, budget and reasoning. Also: 2D plan PNG, 3D view PNG, furniture & finishes CSV, and a project backup (.json). |

## AI settings and spend cap

AI features use the Anthropic API key in `.env.local`. This file is gitignored and stays on your machine.

```
ANTHROPIC_API_KEY=...
AI_BUDGET_USD=20          # hard cap; calls that could exceed it are refused
AI_MODEL=claude-opus-5-5
```

- The cap is enforced by the app. Every call's real cost is recorded in `.data/ai-usage.json`. Before each call, the app reserves the worst-case cost (full output budget). A call that could cross the cap is refused before it runs.
- For a second safety net, set a spend limit or keep only $20 of prepaid credit with auto-reload off in the Anthropic Console.
- Typical costs measured on this plan:

| Action | Typical time | Typical cost |
|---|---|---|
| Ask why | ~10s | ~$0.05 |
| Prompt edit | ~40s | ~$0.10–0.30 |
| Full new concept | 2–3 min | ~$0.40 |

- To spend less per call, set `AI_MODEL=claude-sonnet-5-5` (about half the price per token) and restart the dev server.

Everything except the AI designer works without a key. Nothing else uses paid services: the 3D view, textures and exports all run in your browser.

## Notes

- Plan dimensions were read from the HDB PDF (±50mm). Re-measure on site after key collection.
- HDB guidance in the app is indicative. Confirm with HDB and an HDB-registered (DRC) contractor before any works.
- Cost ranges are rough 2026 estimates. Replace them with real quotes.

## Code map

- `lib/seed/hdb4room.ts`: your digitised plan and starter layout
- `lib/catalog.ts`, `lib/materials.ts`, `lib/themes.ts`, `lib/knowledge.ts`: furniture, finishes, themes and HDB topics, with the reasoning text
- `lib/rules.ts`: design checks; `lib/cost.ts`: budget estimate
- `components/plan2d/`: 2D editor; `components/view3d/`: 3D scene, furniture models, photo renderer (`PathTracer.tsx`), guided tour (`Tour.tsx`)
- `lib/textures.ts`: procedural textures (floors, wood, fabric, stone, sky); nothing is downloaded
- `app/api/ai/*`: AI routes; `lib/ai/server.ts`: the spend cap
