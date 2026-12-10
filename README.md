# audio-story-video

An AI agent skill for turning any narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast) into a multi-part animated **HyperFrames** video series with minimal AI token usage and 0-token offline rendering.

## Highlights (Core Engine v2)

- **Data-Driven Core Engine v2 (Ask-First Visual Mode — Pure SVG, True Hybrid 80/20, or HD-2D):** Step 0 always asks the user to choose the visual mode before creating art: **Option A Pure 2D SVG Code v2.2** (0 AI images, reusable GSAP/SVG scene engine `templates/engine.js` + `story-config.example.js` + compact per-part JSON `data/partXX.json`), **Option C True Hybrid 80/20** (articulated SVG Rigs v2.2 over painted 16:9 AI backdrops + animated PNG props + selective Key-Art Action Cutscenes via `cutscene`, staying safely within image-gen quota), or **Option B HD-2D Cinema Diorama v2** (Three.js stage + standee lighting harmonization, subtle `FogExp2`, soft sprite particles, `fgProps`, config-driven `STORY.props`/`crowds`).
- **Articulated Character Rigs v2 (`templates/build-character-rig.mjs`):** Nested `.part-torso` hierarchy with optional 2-joint elbow forearms (`.part-forearm-l` / `.part-forearm-r`), dynamic `.part-pupils` eye-gaze, cel-shading shadow overlays, secondary motion layers (`.part-hair-back`, `.part-sabai-tail`), and `data-scale` → `CharacterRig.SCALE_MAP` so child/short rigs never detach limbs.
- **Rich Storytelling & Mid-Scene Acting (`data/partXX.json`):** Supports unlimited cast (1–7 wide row, 8+ 2-row depth), mid-scene `beats` (`mood`, `action`, `gaze`, `fx`), `lighting` & `grade` harmonization, `focus` speaker emphasis, `facing`, `shot` (`wide` / `medium` / `closeup`), `transition` (`crossfade` / `dip` / `cut` / `dream-dissolve`), Title Card themes (`T1`..`T6`), and expanded `pose` / `cam` / `fx` vocabularies — with zero robotic mouth-flapping.
- **Zero-Chrome QA Gate (`templates/qa-series.mjs`):** Single <2-second Node check (`--all --check-rig --check-meta --check-shorts`) validating syntax, zero CDN URLs, timestamps, rig joint geometry, `YOUTUBE_METADATA.md` (`<= 95` UTF-16 char titles & Facebook description separation), and Shorts structure with 0 Chrome instances and 0 vision tokens.
- **Broadcast Audio Mastering & Real-Audio Soundscape (`templates/mix-soundscape.mjs`):** Offline `render-all.ps1` supports `-MasterAudio` (`-14 LUFS` voice mastering) and optional `-Theme` / `-AudioLib` FFmpeg `sidechaincompress` auto-ducking over real royalty-free audio in `assets/audio-library/` (strictly zero synthetic SFX).
- **Zero-Preamble 5–10s Micro-Hook & Billboard High-CTR Thumbnail Kit:** Long-form scripts open directly at `0:00` with a crisp 5–10s Micro-Hook (`80–150` Thai chars, explicitly naming the story clearly before flowing straight into Act 1 — zero slow preambles and zero 45s spoiler walls); `1280×720` `templates/thumbnail-template/` (`versus-split`, `hero-closeup`, `mystery-reveal`) renders gigantic `110–145px` auto-fitted 2–4 word Thai shock/curiosity hooks with `65–80%` close-up facial framing; plus reusable native `1080×1920` `templates/shorts-template/` + `templates/render-shorts.ps1`.

## Install

Using the `skills` CLI:

```bash
npx skills add jobjab-dev/audio-story-video
```

Or copy this repository into your global agent skills directory (`~/.agents/skills/audio-story-video/`).

## Contents

- `SKILL.md` — Complete step-by-step workflow, v2 scene JSON contract, and anti-pattern guardrails
- `templates/engine.js` — Reusable 16:9 (`1920×1080`) Core Engine v2 (lighting/grade harmonization, `beats`, `focus`, `shot`, `transition`, `T1`..`T6` title cards)
- `templates/story-config.example.js` — Per-story configuration template (`engine/story-config.js`) keeping `engine.js` 100% generic
- `templates/anim-helpers.js` — Deterministic calm choreography helpers (`hideUntil`, `reveal`, `idleLife`, `walkCycle`, `talkGesture`, `actionBeat`, 2-joint forearms & `.part-pupils` gaze)
- `templates/fx.css` — Atmospheric overlays (lighting/grade filters, fog, candle flicker, fireflies, dust-motes, snow, speedlines, vignette, flash, title cards `T1`..`T6`)
- `templates/build-character-rig.mjs` — Compiles `assets/characters.svg` → `assets/characters.js` (including `CharacterRig.SCALE_MAP` from `data-scale`)
- `templates/build-series.mjs` — Deterministic builder compiling `data/partXX.json` into self-contained `build/partXX/` projects (real copied `assets/`, zero CDN URLs)
- `templates/qa-series.mjs` — Fast zero-Chrome QA gate (`--all --check-rig --check-meta --check-shorts --check-audio`)
- `templates/mix-soundscape.mjs` — Offline `-14 LUFS` voice mastering & optional `sidechaincompress` auto-ducking with real royalty-free audio (zero synthetic SFX)
- `templates/render-all.ps1` — Portable sequential low-memory offline batch renderer (`-MasterAudio`, `-Theme`, `-AudioLib`, `-Concat`)
- `templates/render-shorts.ps1` — Offline sequential `1080×1920` Shorts batch renderer
- `templates/shorts-template/` — Reusable deterministic native `9:16` Shorts Engine v2 (`index.html`, `shorts-fx.css`, `shorts-engine.js`, `data.example.js`, `hyperframes.json`)
- `templates/thumbnail-template/` — Reusable `1280×720` High-CTR Thumbnail kit (`versus-split`, `hero-closeup`, `mystery-reveal`)
