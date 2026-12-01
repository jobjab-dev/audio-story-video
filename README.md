# audio-story-video

An AI agent skill for turning any narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast) into a multi-part animated **HyperFrames** video series with minimal AI token usage and 0-token offline rendering.

## Highlights

- **Data-Driven Architecture:** One reusable GSAP/SVG scene engine (`templates/engine.js`) + compact per-part JSON (`data/partXX.json`) instead of hand-written per-scene HTML or parallel episode subagents.
- **Parent-Child Character Rigs:** Head, back-hair, and arms nested inside `.part-torso` so bowing/leaning never detaches limbs.
- **Unlimited Cast & Auto-Staging:** Supports 1–7 characters in a wide row and 8+ in automatic 2-row depth layout, plus 6–8 figure background crowds (`villagers`, `courtiers`, `soldiers`, `bandits`, `monks`).
- **Contextual Emotions (No Constant Mouth-Flapping):** 8 facial moods (`calm`, `happy`, `love`, `sad`, `angry`, `shock`, `smirk`, `stern`) with teardrops, blush, sweat drops, and reusable set-piece staging (`courtship`, `intimate` + `bridal-bed`, rituals, battles).
- **Windows-Safe Preview & 0-Token Offline Render:** Copies real `assets/` per part (no `mklink /J` junctions that trigger HyperFrames Studio `403 Forbidden`) and includes a portable `templates/render-all.ps1` (`--low-memory-mode --quality looks` + FFmpeg `-c copy` concat).

## Install

Using the `skills` CLI:

```bash
npx skills add jobjab-dev/audio-story-video
```

Or copy this repository into your global agent skills directory (`~/.agents/skills/audio-story-video/`).

## Contents

- `SKILL.md` — Complete step-by-step workflow, scene JSON contract, and anti-pattern guardrails
- `templates/engine.js` — Reusable 16:9 (`1920×1080`) data-driven GSAP scene & emotion engine
- `templates/anim-helpers.js` — Deterministic calm choreography helpers (`hideUntil`, `reveal`, `idleLife`, `walkCycle`, `talkGesture`, `actionBeat`)
- `templates/fx.css` — Atmospheric overlays (fog, candle flicker, vignette, flash, title card)
- `templates/build-series.mjs` — Deterministic builder compiling `data/partXX.json` into self-contained `build/partXX/` projects
- `templates/render-all.ps1` — Portable sequential low-memory offline batch renderer & FFmpeg concatenator
