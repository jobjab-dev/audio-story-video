---
name: audio-story-video
description: Use when creating a multi-part animated HyperFrames story video from either a story topic/idea (needing script + audio first) or an existing narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast), especially when minimizing AI token usage, staying strictly faithful to the source, avoiding Studio 403 errors on Windows, or rendering long videos on a standard laptop.
---

# Audio-to-Animated-Story Video (HyperFrames Data-Driven Pipeline)

## Overview

Turn any long narrated audio file into a complete, narration-synced animated HyperFrames video series using **one reusable data-driven engine + compact per-part JSON**, keeping AI token usage minimal and rendering 100% offline.

**Core principle:** Separate reusable motion/layout code (written once from bundled `templates/`) from per-story art (`characters.svg`, `backgrounds.js`) and per-part story data (`data/partXX.json`). Never hand-write per-scene HTML, never spawn parallel episode subagents, and never burn tokens on PNG snapshot loops or inline batch rendering.

## Quick Reference

| Phase | Artifact Produced | Token / Runtime Rule |
|---|---|---|
| **0. Intake & Style** | Topic/source, audience, narration tone, aspect ratio (`16:9`), art style, subtitles (`off`) | Always ask first; if no audio yet, write faithful start-to-finish script before Step 1 |
| **1. Audio & Text** | `audio/chunks/partXX.m4a` + `transcripts/parts_compact/partXX.txt` | Transcribe **once**; compact `start-end\|text` local `0..300s` |
| **2. Core & Art** | `engine/` + `assets/characters.svg` + `scripts/` | Copy `templates/`; author only story rigs & backgrounds |
| **3. Pilot Gate** | `build/part01` live in HyperFrames Studio | Real copied `assets/` (no junctions); wait for user approval |
| **4. Author JSON** | `data/part01.json` .. `data/partNN.json` | Single session; batch-read 3–4 transcripts, batch-write 3–4 JSONs |
| **5. Build & Check** | `build/part01/` .. `build/partNN/` | `node scripts/build-series.mjs all` + Node validator (`node --check`) |
| **6. Render** | `renders/partXX.mp4` + `renders/full_story.mp4` | Hand user offline `render-all.ps1` (**0 AI tokens**) |
| **7. YouTube Pack** | `YOUTUBE_METADATA.md` + `youtube_thumbnail_*.png` (`1280×720`) | Clean AI art + real Thai font hook overlay; exact chapter timestamps from `data/partXX.json` |

## Step-by-Step Pipeline

### Step 0: Story Intake, Audience, Length & Style Alignment (Ask First)

Whether the user starts with just a **story idea/topic** or already has a **narrated audio file**, ask and confirm these items before writing any script, rigs, or backgrounds:
1. **Story & starting point:** What story, literature, history, or topic? Do they already have a recorded/TTS audio file, or should we write the narration script first?
2. **Target audience & duration:** Who is this video for, and what target duration is expected (default for long-form literature/folklore: **unabridged 35–60 minutes**, NEVER a 10-minute summary unless explicitly requested)?
3. **Narration & storytelling style** (offer the proven default style when unspecified):
   - **Unabridged, visual, and chronological:** Tell the **full canonical story from beginning to end** with rich scene-by-scene detail so listeners clearly picture every event. Never compress a classic epic/folktale into a short summary.
   - **Raw, dark, direct & uncensored:** Keep all canonical dark, tragic, brutal, cruel, or mature plot events intact and direct from the original literature/folklore — do NOT sanitize, skip, or summarize harsh events into one polite sentence (keep video visuals tasteful/symbolic for platform safety, never bowdlerize the narration).
   - **Strictly faithful — zero fabrication, zero personal opinion:** Stick strictly to the canonical source. Never invent new plot twists, filler subplots, or modern jokes, and never inject personal commentary, editorializing, or moralizing lessons ("what we can learn from this...").
4. **Deliverables & video format:**
   - Default deliverable pack from ONE `data/partXX.json`: **Full story in `16:9` (`1920×1080` YouTube video)** + **5–6 `9:16` (`1080×1920`) Highlight Shorts** sliced from the most iconic scenes + **`1280×720` YouTube thumbnail** (only generate full-length `9:16` parts if explicitly requested).
   - Visual art style/period and subtitles (**off** by default — opening title card on Part 01 Scene 1 only).

### Step 0.5: Unabridged Canonical Script Protocol (When Starting Without Audio)

**NEVER write a full-length story in a single short pass.** A single write naturally compresses a 45-minute epic into ~7,000 chars (~9 minutes). Follow this mandatory protocol:
1. **Canonical Source Audit First:** Before writing prose, list every canonical act, chapter, character, rebirth/turning point, and dark/crucial beat from the original literature/folklore (use web search if needed to verify canonical details — never guess or invent).
2. **Character-Count Budget Gate:** Thai narration runs at **~750–800 characters/minute** (English ~145–160 words/minute).
   - 35–45 min Thai video → **27,000–35,000 non-whitespace Thai characters**
   - 45–60 min Thai video → **35,000–46,000 non-whitespace Thai characters**
3. **Act-by-Act Writing (Append Mode):** Write the script in **6–10 dedicated acts/chapters** (~4,000–5,500 chars each), appending cleanly to `script/<story>_script.txt` with zero markdown headers or stage directions so it is immediately TTS/voiceover-ready. Every act must narrate the concrete actions, dialogue beats, schemes, and raw consequences directly from the source.
4. **Programmatic Length Check Before Handoff:** Count non-whitespace characters (`chars / 775` for Thai) and report the exact estimated duration to the user. If it falls short of the target duration, expand the under-detailed canonical acts BEFORE handing off for audio recording/TTS.

**If the user already has the audio file:** Proceed directly to Step 1.

### Step 1: One-Time Audio Split & Compact Transcription

1. Slice the master audio into ~5-minute chunks (`300s`) using `ffmpeg` into `audio/chunks/part01.m4a` .. `partNN.m4a`.
2. Transcribe **once** and convert to compact part-local text files `transcripts/parts_compact/partXX.txt`, one line per cue with local timestamps (`0` to chunk duration):
   ```text
   0-4.3|Narration line one
   4.3-10.7|Narration line two
   ```
3. Never re-run Whisper or re-slice audio if `audio/chunks/` and `transcripts/parts_compact/` already exist.

### Step 2: Copy Bundled Templates & Author Story Art

Copy all 5 files from this skill's `templates/` directory into the project:
- `templates/engine.js` → `engine/engine.js`
- `templates/fx.css` → `engine/fx.css`
- `templates/anim-helpers.js` → `assets/anim-helpers.js`
- `templates/build-series.mjs` → `scripts/build-series.mjs`
- `templates/render-all.ps1` → `scripts/render-all.ps1`

Then author ONLY the two story-specific art files:

1. **`assets/characters.svg` (and compiled `assets/characters.js`):**
   - **Mandatory Parent-Child Rig Hierarchy:** Nest `.part-head`, back-hair, `.part-arm-l`, and `.part-arm-r` **inside `.part-torso`** so bowing or tilting never detaches heads, hair, or arms from the body.
   - Center every character around `x=160` in `viewBox="0 0 320 480"` with feet at `y=455`.
   - Record each character's `[eyeY, mouthY]` in `FACE_Y` inside `engine/engine.js` so universal facial emotions align pixel-perfectly.
2. **`engine/backgrounds.js`:**
   - Export `window.KCBackgrounds = { ids, build, crowd, prop }`.
   - Provide **10–16 reusable layered backgrounds** (`{ far, mid, near, front }`).
   - Provide **dense background crowds (`crowd`)** of **6–8 depth-scaled figures** pushed to the far left/right wings (`x=35..360` and `x=1480..1800`, `opacity: 0.74`) so they frame scenes without overlapping foreground actors.
   - Provide **reusable iconic set-piece `prop`s** (rituals, thrones, altars, weapons, vehicles, `bridal-bed`, etc.) instead of writing bespoke per-scene HTML/SVG files.

### Step 3: HARD STOP — 2-Minute Pilot Preview Gate (Mandatory Before Part 02+)

**HARD STOP GATE: NEVER author `part02.json` .. `partNN.json` before completing this gate.**

1. Author **ONLY** `data/part01.json` (or a 2-minute pilot) and run `node scripts/build-series.mjs part01`.
2. **Windows Studio Asset Rule:** `build-series.mjs` MUST copy `assets/` as a **real local directory** inside each `build/partXX/assets/`. NEVER use `mklink /J` junctions or `mklink /D` symlinks — HyperFrames Studio rejects realpaths resolving outside the project root with `403 Forbidden`.
3. **Start HyperFrames Studio live right now** as a background daemon and hand the user the clickable preview URL (`http://localhost:3003/#project/part01_16x9`):
   ```powershell
   node .agents/skills/hyperframes/scripts/plugin-cli.mjs preview build/part01_16x9 --foreground --port 3003
   ```
   *(Or `npx hyperframes preview build/part01_16x9 --foreground --port 3003` if installed globally/locally.)*
4. **STOP and wait** for the user to watch the first 2 minutes and explicitly approve the rigs, emotions, pacing, and backgrounds before authoring Parts 02..NN.

### Step 4: Single-Session Data-Driven JSON Authoring

Author `data/part01.json` .. `data/partNN.json` **directly in the main session** in parallel batches of 3–4 files (read 3–4 `partXX.txt` files in parallel → write 3–4 `data/partXX.json` files in parallel).

**Scene JSON Contract (`data/partXX.json`):**
```json
{
  "dur": 300,
  "scenes": [
    {
      "start": 0,
      "end": 14.5,
      "bg": "village-day",
      "char": ["char-hero", "char-heroine", "char-rival"],
      "pose": ["talk", "idle-breathing", "enter-right"],
      "enterAt": [0, 0, 5.2],
      "mood": ["happy", "love", "angry"],
      "crowd": "villagers",
      "prop": "offering-tray",
      "staging": "courtship",
      "fx": ["fade-in", "petals", "vignette"],
      "cam": "zoom-in"
    }
  ]
}
```

**Required Scene Authoring Rules:**
- **Granularity:** Aim for **14–24 crisp scenes per 5-minute part** (`~8–20s` each). Split a new scene whenever the location or character group changes — never cram two unrelated locations into one scene.
- **Unlimited Cast:** Never artificially cap characters at 2 or 4. Include every named character present in the narration; `engine.js` automatically spaces 1–7 characters in a wide row and 8+ characters into a 2-row depth layout.
- **Exact `enterAt` Sync:** Whenever a character is mentioned mid-scene, set `enterAt[k]` to the exact relative seconds (`cueTime - scene.start`). `anim-helpers.js` hides late entrants with `gsap.set(..., { opacity: 0 })` outside the timeline so they never flash visible at `t=0`.
- **Contextual Emotions (No Constant Mouth-Flapping):** Use `mood` (`calm`, `happy`, `love`, `sad`, `angry`, `shock`, `smirk`, `stern`) for eyebrows, mouth shape, blush, teardrops, or sweat drops. Do **NOT** add continuous talking mouth-flap loops.
- **Delicate / Iconic Scenes:** Use reusable `staging` + `prop` combinations:
  - Courtship: `"staging": "courtship"` + warm glow prop (brings pair closer `[760, 1160]`, tender lean-in, `love` mood).
  - Intimate / bridal chamber (tasteful, YouTube-safe): `"staging": "intimate"` + `"prop": "bridal-bed"` (pair moves into embrace, silk bed curtains sweep closed, oil lamp dims).
  - Rituals / trials / battles: use dedicated animated set-piece props (`.prop-flame`, `.prop-wisp`, `.prop-spark`, etc.).
- **Walk & Tween Safety:** Clamp walk travel distance by cast size (`engine.js` enforces `maxD`) so characters never collide; start `kneel-bow` after `reveal` finishes (`t0 + 0.75s`) when `enterAt > 0`.

### Step 5: Deterministic Build & Fast Zero-Chrome Verification

Run the builder and a single fast Node verification pass:
```powershell
node scripts/build-series.mjs all
```
Verify programmatically (takes <2 seconds, 0 Chrome instances, 0 vision tokens):
1. `node --check` passes on every `build/partXX/{data,engine,backgrounds}.js`.
2. Zero timestamp gaps (`|scene[i].start - scene[i-1].end| <= 0.05`) and final `end === dur`.
3. Every `char`, `bg`, `crowd`, `prop`, `pose`, `fx`, `cam`, `mood` ID is valid and `enterAt.length === char.length`.
4. Every `build/partXX/assets/audio/partXX.m4a` exists.

### Step 6: 0-Token Offline Sequential Rendering

NEVER render all parts inline inside the AI conversation. Give the user the offline script command:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 -StartPart 1 -EndPart 9 -Concat
```
`render-all.ps1` auto-detects FFmpeg & HyperFrames CLI, renders **one part at a time** with `--low-memory-mode --quality looks` (safe for 16 GB RAM laptops), skips already-rendered MP4s for instant resume, writes a **UTF-8 without BOM** `concat.txt`, and concatenates via `ffmpeg -f concat -safe 0 -i concat.txt -c copy`.

### Step 7: YouTube Publishing Package (Thumbnail + Title + Timestamped Description)

Produce a ready-to-paste publishing pack for every story:
1. **High-CTR Thumbnail (`1280×720` PNG) with Crisp Hook Text:**
   - Generate **text-free** 16:9 artwork first (never let an image generator render Thai text directly — it garbles Thai vowels/tone marks).
   - Composite bold, high-contrast **Story Title + punchy Hook badge** onto the `1280×720` artwork using real local fonts (`NotoSerifThai.ttf` / system bold font) via FFmpeg `drawtext` or headless HTML-to-PNG so every letter is razor-sharp and readable on mobile.
2. **`YOUTUBE_METADATA.md`:**
   - **3 Title options** (viral hook, canonical unabridged, dark/raw tone).
   - **Hook-first Description** (strictly faithful summary, no personal preachiness) followed by **exact clickable YouTube Chapter Timestamps** (`00:00`, `05:00`, ...) computed programmatically from cumulative `data/part01.json`..`partNN.json` durations and scene `start` offsets.
   - **Shorts Pack:** Title, hook line, and hashtags for each of the 5–6 `9:16` highlight Shorts.
   - **SEO Tags & Hashtags.**

## Strict Prohibitions & Red Flags

| Temptation / Rationalization | Why It Fails | Required Rule |
|---|---|---|
| "Spawn 4–10 parallel subagents to finish episodes faster" | Burns 5–10x tokens, hits `429 RESOURCE_EXHAUSTED`, causes inconsistent style | Author all `data/partXX.json` in the main session in parallel file-write batches |
| "Write custom HTML/SVG per scene for higher quality" | Explodes token count and breaks maintainability | Keep 1 shared `engine.js` + reusable `prop`/`staging` set-pieces + compact JSON |
| "Run `hyperframes check --snapshots` & inspect 3–4 PNGs per scene" | Spawns 599 Chrome samples per part and burns 100k+ vision tokens | Use `node --check` + Node JSON validator + user Studio preview on Part 01 |
| "Use `mklink /J` junctions to share `assets/` on Windows" | HyperFrames Studio returns `403 Forbidden` for paths resolving outside project root | Always copy real `assets/` directory per `build/partXX/` |
| "Add rhythmic mouth-flapping lip-sync during `talk`" | Looks distracting and robotic over narration | Use static contextual facial `mood` + subtle head/hand gestures only |
| "Render all parts sequentially inside this agent session" | Burns tokens polling/waiting and risks shell timeouts or OOM | Deliver `scripts/render-all.ps1` with `--low-memory-mode` for 0-token offline rendering |
| "Cap characters at 2–4 so layout is simpler" | Drops named characters mentioned in narration, breaking story accuracy | Support unlimited `char` with automatic wide-row (5–7) and 2-row (8+) layout |
| "Soften/censor dark plot beats, invent extra drama, or add personal commentary/morals" | Violates source fidelity and breaks the direct, chronological storytelling style | Tell the canonical story start-to-finish directly without censoring facts, inventing plot, or inserting personal opinions |
| "Write the entire story script in one short 7k-char pass" | Compresses a 45-minute canonical story into a rushed 9-minute summary, losing all raw detail | Follow Step 0.5: audit canonical beats, write act-by-act (6–10 acts), and verify `chars / 775` matches target duration before handoff |
| "Author Parts 02..NN right away to save turns without launching Studio Preview first" | If rigs, emotions, or staging have issues, every part has to be redone — wasting tokens | **HARD STOP at Step 3:** launch live HyperFrames Studio on Part 01 / first 2 minutes and wait for explicit user approval before authoring Part 02+ |
