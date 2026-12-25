# audio-story-video

An AI agent skill for turning any narrated audio file (1–4+ hours) into a studio-grade multi-part animated **HyperFrames** video series with minimal AI token usage and 0-token offline generation & rendering.

## Highlights (v3 — HD-2D Multi-Pose + Google Flow 0-Token Batch)

- **3-Layer Architecture:** Permanent workspace guardrails (`GEMINI.md`), slim Progressive Disclosure skill (`SKILL.md` + `references/flow-hd2d-v3.md`), and 100% automated enforcement in scripts/engine/QA.
- **0-Token Google Flow 3-Phase Pipeline (`templates/flow-runner.mjs` + `templates/flow-selectors.json`):** Connects to your logged-in Chrome via CDP (`--remote-debugging-port=9222`), runs Phase 1 (`master_char` + Human Approval Gate) -> Phase 2 (`char_poses` on `#00FF00` / `#FF00FF`) -> Phase 3 (`bgs`, `inserts`, Image/Ingredients-to-Video `cutscenes` with `standard`/`hero` tier routing), includes `--test-selectors`, direct download saving to `assets/raw_flow/`, Delete-to-Retry `--resume`, human-like jitter/cooldowns, and Hard Pause on anomaly.
- **Auto Asset Ingest & 2-Minute QA Sheet (`templates/ingest-flow.mjs`):** Dual Chroma-Key (`#00FF00` green & `#FF00FF` magenta) + despill via `sharp` (plus `_grid.png` slicing and `--use-rembg` fallback), Bottom-Center Feet-Baseline normalization with `heightRatio` & `handAnchor` written into `asset-library/manifest.json`, and offline `qa_assets_sheet.html`.
- **HD-2D v3 Motion Engine (`templates/engine-hd2d/`):** `action-macros.js` built on Disney 12 Principles & GSAP Nested Timelines (`swapPose`, 6 cross-character `ACTION_MACROS`, procedural 2D VFX Planes with 0 AI images, 6 Camera Choreography Presets + `shake`/`punchZoom`/`trackTo`) + 100% backward-compatible `hd2d.js` and `build-hd2d.mjs`.
- **Zero-Drift FFmpeg Cutscene Splicing (`templates/splice-cutscenes.mjs` + `templates/render-all.ps1`):** Renders base HD-2D at 60fps (zero `<video>` tags in Chromium), overlays muted 1080p60 Flow MP4s with `0.75x–1.15x` speed clamping, Ken-Burns/cutback fill, and Alpha Fade (`format=yuva420p` + `fade=alpha=1:d=0.25`) so audio never drifts.
- **Zero-Chrome QA Gate (`templates/qa-series.mjs`):** Validates syntax, zero CDN, `ACTION_MACROS`, on-disk `pose`/`insert`/`videoCutscene` files, `> 6s` static pacing warnings, `flow-queue.json` I2V/tier rules, SVG rig geometry, Shorts, Diversity Guard, and `YOUTUBE_METADATA.md` (`<= 95` chars) in `< 2s`.
- **Full Backward Compatibility:** Preserves **Option A Pure 2D SVG Code v2.2** (0 AI images), **Option C True Hybrid 80/20**, and all v2 HD-2D projects.

## Contents

- `SKILL.md` — Concise Step 0–7 workflow & Human Gates
- `references/flow-hd2d-v3.md` — Full v3 HD-2D + Google Flow 3-Phase Pipeline, Tier Routing, Pacing & Compact JSON spec
- `references/science-storytelling.md` — Science narrative cognitive ladder & `S1`–`S6` art world rotation
- `templates/flow-selectors.json` — Isolated Google Flow DOM selectors
- `templates/flow-runner.mjs` — 0-Token CDP Playwright sequential Flow runner (`--test-selectors`, `--dry-run`, `--phase`, `--resume`)
- `templates/ingest-flow.mjs` — Dual Chroma-Key (`#00FF00`/`#FF00FF`) + Feet-Baseline normalizer + `qa_assets_sheet.html` generator
- `templates/engine-hd2d/` — HD-2D v3 Three.js + GSAP engine (`src/hd2d.js`, `src/action-macros.js`, `scripts/build-hd2d.mjs`, `lib/gsap.min.js`)
- `templates/splice-cutscenes.mjs` — Zero-drift FFmpeg overlay cutscene splicer (`0.75x–1.15x` clamp + alpha fade)
- `templates/render-all.ps1` — Portable sequential offline batch renderer (`-Fps`, `-SpliceCutscenes`, `-MasterAudio`, `-Concat`, `-DryRun`)
- `templates/qa-series.mjs` — Fast 0-Chrome QA gate (`--all --check-flow --check-rig --check-meta --check-shorts`)
- `templates/engine.js`, `templates/anim-helpers.js`, `templates/fx.css`, `templates/story-config.example.js`, `templates/build-character-rig.mjs`, `templates/build-series.mjs`, `templates/mix-soundscape.mjs`, `templates/render-shorts.ps1`, `templates/shorts-template/`, `templates/thumbnail-template/`

## New in v3.1 — Vertical `9:16` Full-Video AI Drama Mode (`references/ai-drama-vertical-video.md`)

- **Flexible Full-Video AI Drama (`Option E`):** Built for 1–2 hour vertical `9:16` Facebook drama series (8–10 min/EP) supporting **Google Flow** (Veo 3.1 `4–8s` / Omni 1.2 Flash `3–15s`) AND **Gemini native video tools** (`10s` + extension) using `photorealistic-cinema` 3-view Actor Casting Sheets + Fresh Keyframe ➔ Last-Frame Chaining (`16–30s+` extended drama holds).
- **Zero-Drift Anti-Voice-Swap Laws:** Enforces **Max 1–2 Characters/Frame**, **1 Primary Speaker/Shot**, and a **Duration-Matched Thai Speech Budget** (`4–6s`: `15–28` chars, `8s`: `25–42` chars, `10s`: `35–55` chars, `12–15s`: `50–80` chars) so clips finish every line cleanly without mid-sentence cutoff or speaker confusion.
- **Dual Audio Support:** Supports **Native Video Speech** (skip separate TTS when Flow/Gemini video speaks Thai natively) OR **Multi-Voice Gemini TTS + SFX Cue Layer** (`Charon`, `Gacrux`, `Aoede`, `Despina`, `Fenrir`, `Leda` + FFmpeg SFX/BGM mix).
- **Film Director & Blocking Craft (v3.3):** Foreground-to-background Action-with-Target blocking (prevents empty off-camera reaching), Cut-on-Action trim-the-fat editing (never force full 10s when a 4–6s beat is sharper), 180-degree eyeline locks, and 70/30 dialogue-to-action pacing.
