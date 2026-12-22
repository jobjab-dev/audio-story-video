---
name: audio-story-video
description: Use when creating a multi-part animated HyperFrames story video from either a story topic/idea (needing script + audio first) or an existing narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast), especially when minimizing AI token usage, staying strictly faithful to the source, avoiding Studio 403 errors on Windows, or rendering long videos on a standard laptop.
---

# Audio-to-Animated-Story Video (HyperFrames Data-Driven Pipeline v3)

## Overview

Turn any long narrated audio file (1–4+ hours) into a studio-grade animated **HyperFrames** video series by separating the **Brain** (Antigravity writing compact JSON & Flow queues), the **Hands** (0-Token Playwright CDP Google Flow batch runner), and the **Renderer** (reusable HD-2D v3 / Pure SVG engine + offline FFmpeg cutscene splicer & `-14 LUFS` audio master).

> **Progressive Disclosure:** For **Option B v3 (Flagship HD-2D Multi-Pose + Google Flow)**, load [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md) at **Step 2** and **Step 4**. For Thai TTS pronunciation locking during **Step 0.5 / Step 7**, load [`references/thai-tts-pronunciation.md`](references/thai-tts-pronunciation.md). For cloned narrator voice synthesis (`openbmb/VoxCPM2`, Apache-2.0, 48 kHz on RunPod GPU), load [`references/voxcpm2-voice-cloning.md`](references/voxcpm2-voice-cloning.md). For science/STEM topics, load [`references/science-storytelling.md`](references/science-storytelling.md) before scripting.

---

## Execution Environment Auto-Routing (Local vs. Gemini Cloud)

Detect the active runtime before generating assets or running build/render scripts:

- **Local / Antigravity Mode (direct access to user's PC & terminal):** Run `scripts/flow-runner.mjs`, `scripts/ingest-flow.mjs`, `engine-hd2d/scripts/build-hd2d.mjs`, `scripts/qa-series.mjs`, and `scripts/runpod-runner.mjs` directly in the workspace.
- **Gemini Cloud Mode (running in Gemini chat without local PC / Chrome CDP / RunPod key access):**
  - **Direct Image Generation (Skip `flow-runner.mjs`):** Generate Phase 1 (`characters/`, `locations/`) and Phase 3 (`inserts/*.jpg`) directly using native image generation (`image_gen:generate_image`), passing exact Phase 1 master references via `file://` URIs and matching `flow-queue.json` filenames and aspect ratios (`16:9` long-form, `9:16` Shorts). Deliver in extractable ZIP batches (~30–40 images/turn) preserving exact relative paths (`stories/<slug>/assets/raw_flow/inserts/<id>.jpg`).
  - **Pilot Gate Without `localhost:3007` (Step 3):** Keep both human gates — **Gate 1:** approve Phase 1 character & location sheets first; **Gate 2 (`part01` Preview):** generate ONLY `part01` stills first and deliver either a **Canvas HTML Visual Storyboard** (pairing each `part01` shot with its timestamp & narration line) or a `part01` ZIP (so the user can optionally run `build-hd2d.mjs . part01` locally on `localhost:3007`). Wait for explicit approval before generating `part02..partNN`.
  - **Local-Only Steps (`ingest-flow.mjs`, `build-hd2d.mjs`, `runpod-runner.mjs`):** Never request API keys, SSH keys, or OAuth secrets in chat. Provide copy-paste PowerShell commands for local execution (note: `ingest-flow.mjs` and `build-hd2d.mjs` must run from inside `stories/<slug>/`, while `runpod-runner.mjs` runs from the repo root with `--project stories/<slug>`).

---

## Pipeline Map & Mandatory Human Gates (Step 0–7)

| Phase | Artifact Produced | Mandatory Gate / Rule |
|---|---|---|
| **0. Intake & Style** | Topic/source, **Copyright & Source-Type Gate** (`public-domain` / `copyrighted-nonfiction-facts` / `copyrighted-fiction`), audience, duration, **Visual Mode**, **Whole-Story Art Style (`styleMode`)** (`2d-theatrical-anime` / `thai-mural-painterly` / `storybook-gouache` / `dark-ink-noir` / **`photorealistic-cinema`** / `3d-stylized`), **Video Motion Mode** (`hybrid-i2v` / `all-i2v-free` / `all-i2v` / `omni-cinema` / `stills-only-depth-parallax`), **Shot Density / Flow Budget** (`quota-saver` / `balanced` / `cinema-max` / `custom`), `16:9` / `9:16`, **Global Language-Neutral Visuals** (subtitles `off`, ZERO Thai text on Thumbnail & Opening Frame/Overlays for YouTube Auto-Dub) | **HARD GATE:** Check copyright status (global US 70-year post-mortem / pre-1931 standard) & **WARN user at Step 0** whenever any source is modern/copyrighted! Confirm visual mode, **Whole-Story Art Style (`styleMode`)**, **Video Motion Mode**, **Shot Density / Flow Budget** (zero duplicate scene reuse), and **Science Channel Packaging** before authoring `flow-queue.json`, writing rigs, or generating assets. |
| **0.5. Script** *(if no audio)* | `script/<story>_script.txt` | **5–10s Micro-Hook Gate** (`80–150` Thai chars, `<= 160` max) + unabridged act-by-act budget (`~775` Thai chars/min). |
| **1. Audio & Text** | `audio/chunks/partXX.m4a` + `transcripts/parts_compact/partXX.txt` | **Voice-First Gate:** Quote cost / confirm approved master voiceover before slicing (`300s`) and one-time Whisper transcription (`start-end\|text`). |
| **2. Assets & Art** | **Option B v3 (Flagship):** Full-Story `character-bible.json` ➔ `characters/<storyCode>_<char>_<stage>.png` ➔ `flow-queue.json` ➔ `assets/raw_flow/` ➔ `ingest-flow.mjs` ➔ `qa_assets_sheet.html`; **Option A (Backup):** `characters.svg` + `backgrounds.js`; **Option C:** Hybrid 80/20 | **Full-Story Lifecycle + Human Character Approval Gate (Option B v3):** Read ALL transcripts (`part01..partNN`) first to lock every character age/form stage (`child`/`novice`/`teen`/`adult`/`elder`/`disguise`) with unique `<= 22`-char filenames in `characters/` + `character-bible.json`. Stop after Phase 1 (`master_char`) to verify ALL age stages side-by-side before Phase 2/3. Load `references/flow-hd2d-v3.md`. |
| **3. Pilot Gate** | `build/part01` live in HyperFrames Studio (`localhost:3007`) | **HARD STOP:** Author & build ONLY `part01` first; wait for explicit user approval before Part 02+. |
| **4. Author JSON** | `data/part01.json` .. `data/partNN.json` | Single session, batch-read 3–4 transcripts -> batch-write 3–4 compact JSONs (`shot`, `transition`, `beats[].macro`, `insert`, `videoCutscene`). Load `references/flow-hd2d-v3.md`. |
| **5. Build & QA** | `build/part01/` .. `build/partNN/` | `node scripts/build-series.mjs all` (or `build-hd2d.mjs`) + `node scripts/qa-series.mjs --all --check-flow --check-meta` (**0 Chrome, <2s**). |
| **6. Render & Mix** | `renders/partXX_16x9.mp4` + `renders/full_story_mastered.mp4` | Offline `scripts/render-all.ps1` (60fps HD-2D v3 + FFmpeg overlay cutscene splicing + `-MasterAudio` `-14 LUFS`, 0 AI tokens). |
| **7. Publish Pack** | `YOUTUBE_METADATA.md` + Global Zero-Thai-Text `1280×720` Thumbnail + Day-1 Companion `9:16` Short | Titles strictly `<= 95` UTF-16 chars (first 40 chars = Science Paradox Hook); **ZERO Thai text on Thumbnail & Opening Frame** (YouTube Auto-Dub ready); separate YouTube vs Facebook descriptions; auto-check Roadmap. |

---

## Step 0: Story Intake & Visual Mode Hard Gate

Before creating any art, rigs, or queues, confirm:
1. **Story & starting point:** Topic/literature/folklore or existing audio file? *(If `YEAR_CONTENT_ROADMAP_52WEEKS.md` exists, suggest the next unchecked `- [ ]` title. Create every story project folder under `stories/<slug>/` to keep the workspace root clean.)*
1B. **Copyright & Source-Type Warning Gate (MANDATORY BEFORE SCRIPTING OR ASSETS):**
   - Always check source publication year & author death year under **global YouTube/US copyright law** (pre-1931 AND author died > 70 years ago; Thai classic literature > 50 years post-mortem; oral folklore/myths). Classify into 1 of 3 modes and **explicitly WARN the user at Step 0** whenever the source is modern or still under copyright:
     - **`public-domain` (Safe 100% Unabridged):** Oral folklore/mythology, classic Thai literature (> 50y post-mortem), or world literature published pre-1931 with author `d. > 70 years`. Full unabridged adaptation (`faithful-longform-script`) is safe.
     - **`copyrighted-nonfiction-facts` (Modern / Copyrighted Science, History, or Non-Fiction Books — WARN USER AT STEP 0):** Copyright protects the author's prose, structure, and unique metaphors — NOT historical facts, real people, or scientific laws. **WARN the user upfront at Step 0** and enforce:
       - Frame as an **original channel documentary / narrative** written from scratch using verified historical facts & primary science.
       - **NEVER** run sentence-by-sentence unabridged translation/adaptation (`faithful-longform-script`) of a copyrighted book, and **NEVER** copy the author's signature phrasing or unique analogies.
       - **NEVER** title or market the video as `"หนังสือเสียงฉบับเต็มของเล่ม X"` or `"เล่าทั้งเล่ม X"` (DMCA audiobook-substitution risk).
       - Credit any modern book solely at the bottom of the description under **`แหล่งอ้างอิง / หนังสือแนะนำอ่านเพิ่มเติม (Further Reading)`** and keep living/copyrighted author names out of SEO tags.
     - **`copyrighted-fiction` (Copyrighted Novels / Sci-Fi still within 70 years post-mortem — HARD WARN & BLOCK FULL ADAPTATION AT STEP 0):** Applies even if Thai 50-year post-mortem expired while US 70-year protection still holds (e.g., *Alice in Quantumland*, *Mr Tompkins*, modern sci-fi novels). Scene-by-scene retelling risks a **Derivative Work / DMCA Strike**. **WARN the user clearly at Step 0** and offer ONLY safe compliant paths: (a) switch to a worldwide **Public Domain** classic (`pre-1931` & `d. > 70y`), (b) extract ONLY the real underlying scientific concept / thought experiment and create a **100% original fictional protagonist & story world** (`references/science-storytelling.md`), or (c) produce a short transformative analytical commentary / review (NOT a scene-by-scene story replacement).
2. **Target duration:** No short cap — chunk into 5-minute parts (`12–48+` parts) for **1–4+ hour** unabridged videos (bundle inherently short tales into a 1–4 hour Thematic Anthology).
3. **Narration style:**
   - **5–10s Micro-Hook (`0:00–0:10`, `80–150` Thai chars, 2–3 sentences):** (1) Instant curiosity paradox/conflict -> (2) Explicitly name the story -> (3) Smooth half-line bridge straight into Act 1. Zero greetings, zero lectures, zero 45s flashback spoiler walls.
   - **Unabridged, chronological, raw & faithful:** Keep canonical dark/dramatic events intact without sanitizing, fabricating twists, or adding personal morals.
4. **Visual Mode Hard Gate (MUST ASK FIRST — Recommend Option B v3 as Flagship):**
   1. **Option B v3 — Full-Frame Flow Cinema (`engine-hd2d/` + `scripts/flow-runner.mjs`) [Flagship Recommended for Any Genre & 1h+ Cinema]:** Works for **any genre** (folklore, fantasy, horror/mystery, history, biography, sci-fi, bedtime stories) and **any user-selected whole-story art style (`styleMode`)** paired with RunPod/Colab GPU `grade` presets (`cinema-default`, `anime-vibrant`, `noir-dark`, `storybook-warm`, `historical-film`, `scifi-cool`). Lock all named characters via Phase 1 Turnaround/Casting Sheets (`characters/`) + 3–5 recurring locations (`locations/`), then generate **Full-Frame 16:9 Composed Shots (`inserts/scXX.jpg`, 0 credits, safe Direct Mode `--direct --project-per-part --speed normal|fast`, zero floating cutouts!)**. **THREE MANDATORY SUB-GATES (MUST ASK USER BEFORE AUTHORING `flow-queue.json`):**
      - **Whole-Story Art Style (`styleMode` — MUST LOCK FOR THE ENTIRE STORY):**
        - `2d-theatrical-anime` — 2D Theatrical Anime (default all-ages animated film look)
        - `thai-mural-painterly` — Contemporary Thai Classical Mural + Oil/Gouache Painterly
        - `storybook-gouache` — Warm Illustrated Storybook Gouache
        - `dark-ink-noir` — Dark Painted / Ink Noir (horror, gothic, dark folklore)
        - **`photorealistic-cinema` (สไตล์สมจริงแบบภาพยนตร์คนแสดง — Live-Action 35mm Feature Film):** Real human actors, natural skin/silk/wood/stone textures, practical tungsten lanterns & volumetric daylight, shallow anamorphic depth-of-field, subtle 35mm organic film grain (visual benchmark: `references/examples/photorealistic-cinema-ref.jpg`). **Whole-Story Lock Law:** When selected, **100% of the story** — Phase 1 actor casting/wardrobe studio photos (`characters/`), Phase 1 real production-set scouting stills (`locations/`), every Phase 3 `16:9` still (`part01..partNN`), `9:16` Shorts, Thumbnail, and video prompts — MUST remain strictly live-action photorealistic (`"styleMode": "photorealistic-cinema"` in `project-intake.json`, `character-bible.json`, and every `flow-queue*.json`, enforced automatically by `flow-runner.mjs` & `qa-series.mjs --check-flow` with zero anime/illustration/painting/CGI drift!). Pair ONLY with `grade`: `cinema-default`, `historical-film`, or `noir-dark` (never `anime-vibrant`).
        - `3d-stylized` — 3D Stylized Cinema
      - **Video Motion Mode:**
        - **`hybrid-i2v` (Selective Image-to-Video — Recommended Default / Low-Credit):** Opening Micro-Hook (`0:00–0:08`) + **2–4 selective Image-to-Video (`videoCutscene`, Veo 3.1 Lite)** peak scenes per 5-minute part (`~15–25 credits / 5-min part`); remaining scenes animate at 60fps via **smooth one-way 0-Quota GPU 2.5D Depth Parallax + Optical Bokeh DOF** (`push-in`, `pull-out`, `pan`, `tilt`, `ken-burns`), particles & glow (**NEVER spam periodic `punch_zoom`/`shake` on calm scenes** — reserve strictly for rare physical impact/shock moments).
        - **`all-i2v-free` (Full-Video 0-Credit Cinema — `Veo 3.1 - Lite [Lower Priority]` on EVERY Scene, Ultra 20x / Plan Managers):** Generate 0-credit Full-Frame `16:9`/`9:16` keyframes for **every scene** first (so Phase 1 character faces & art style stay 100% locked), then animate **every scene** with `mode: "image_to_video"`, `tier: "lite_low_priority"` (**0 credits/clip**, 4s/6s/8s at 720p; `flow-runner.mjs` hard-locks `[Lower Priority]` and aborts rather than spending standard credits, with 8-min queue timeout and `vidConc=1` pacing). **MANDATORY Restrained Calm-Motion Prompt Law (ZERO Heavy CG):** Write calm, low-complexity motion prompts ONLY — gentle breathing, blinking, slow head turn, subtle hand/prop gesture, drifting dust/wind/candlelight, slow camera push-in or pan. **FORBIDDEN:** complex physics, heavy CGI/explosions, rapid multi-limb combat, or fast whip-pans (which cause Lite morphing). Plan 8s clips for ~8–10s beats (or split 15–20s beats into 2×8s clips / alternate with 2.5D parallax).
        - **`all-i2v` (Full AI Drama — Standard Priority Veo 3.1 Lite on EVERY Scene):** Same locked-keyframe `image_to_video` workflow as `all-i2v-free`, using standard-priority `tier: "standard"` (Veo 3.1 Lite, `5 credits/scene` on Ultra / `10 cr` non-Ultra) for faster queue priority. Always quote total credit budget and get explicit user approval before running Phase 3 video jobs.
        - **`omni-cinema` (Omni 1.2 Flash 720p Full-Video Cinema — Max Quality / Uncapped Credits, `9:16` Reels OR `16:9` Long-Form):** Pure video on **EVERY scene** using **Omni 1.2 Flash (`720p`, `tier: "omni_flash"`)** with **variable clip duration `3–15s`** sized tightly to each narrated beat (zero static fills, maximum cinematic continuity and storytelling). Uses locked `character-bible.json` / `characters/` & `locations/` refs via `image_to_video` or `ingredients_to_video` (never bare Text-to-Video). **MANDATORY Credit Quote Before Phase 3:** Calculate and present exact credits (`3–10s = 3 credits/sec` -> `10s = 30 cr`; `11–15s = 6 credits/sec` above 10s -> `30 + 6*(s-10)`, full `15s = 60 cr`) and wait for explicit user approval!
      - **Shot Density / Flow Daily Quota Preset (NEVER hardcode — let user pick based on length & Flow's daily rolling cap; ZERO duplicate scene/image reuse):**
        - **`quota-saver` (`8–12` unique imgs/5-min part; ~75–110 imgs per 45m / ~100–145 per 60m — Recommended for 45–60m+ 1-day runs):** Zero duplicate image reuse — generate fewer context-anchored bespoke shots (~25–35s hold) animated with **smooth one-way 0-Quota GPU 2.5D Depth Parallax + optional one-way `cam: "reframe"` beats** (ZERO rubber-band `punch_zoom`/`shake` bounce spam!), lighting & particle shifts + selective `videoCutscene`.
        - **`balanced` (`14–20` unique imgs/5-min part; ~130–185 imgs per 45m / ~170–240 per 60m):** Zero duplicate image reuse; fresh bespoke shot on every major narrative beat + `beats[]` camera moves every 4–6s.
        - **`cinema-max` (`28–38` unique imgs/5-min part; ~260–340 imgs per 45m / ~340–450 per 60m):** Maximum storyboard density; best for 5–20m videos or multi-day Flow runs.
        - **`custom`:** User specifies exact target images/part or total image budget.
      - **Flow Speed Mode (`--speed normal | fast` — ALWAYS offer in Step 0):**
        - **`normal` (Default / Safe):** `concurrency=2`, `10–22s` delay, `120–180s` rest every `15` jobs — best for heavy daily streaks or tight rate-limit windows.
        - **`fast` (High Headroom / ~3× Faster):** `concurrency=4`, `4–8s` delay, `45–60s` rest every `30` jobs — best when the account hasn't run Flow recently and rate-limit headroom is fresh; automatically throttles down to `normal` if Google Flow triggers `UNUSUAL_ACTIVITY`.
      - **Variable Narrative-Synced Pacing:** cut strictly on story/emotion beats (`2.5–4.5s` action/twists, `4.5–7.5s` dialogue, `8–11.5s` emotional/I2V holds — NEVER fixed equal intervals, never `< 2.5s`). *(Optional legacy sub-mode: HD-2D Multi-Pose Cutouts on 16:9 BGs when explicitly requested.)*
   2. **Option A — Pure 2D SVG Code v2.2 (`engine/engine.js` + `characters.svg` + `backgrounds.js`) [Zero AI Images Backup]:** 100% code-drawn articulated SVG rigs (2-joint forearms, `.part-pupils`, `.part-hand-prop`, 8 moods) + 3-layer parallax SVG backgrounds. Zero AI images, smallest ZIP, fastest laptop render. Follow `svg-hyperframes-craft`.
   3. **Option C — True Hybrid 80/20 (`engine/engine.js` + SVG Rigs v2.2 + Painted 16:9 BGs + Selective Key-Art Cutscenes):** ~80% articulated SVG acting + ~20% painted Key-Art CGs (~10–20 cutscenes/long film; cap concurrent `image-generator` calls at 3–4). Warn upfront if user asks for 50/50 quota risk.
   4. **Option D — Full 3D Cinema (`engine-3d/`):** Only when custom rigged `.glb` assets are already supplied.
5. **Proactively recommend a story-matched Theme Pack** (`T1`–`T6`, color mood, title card, soundscape) and check `channel_style_history.json` so consecutive stories never repeat the same visual identity.

---

## Step 0.5: Unabridged Canonical Script Protocol (When Starting Without Audio)

1. **Canonical Source Audit:** List every canonical act, character, turning point, and dark/crucial beat first.
2. **Micro-Hook Check:** Verify opening paragraph is `<= 160` non-whitespace Thai chars (`80–150` target) naming the story clearly.
3. **Act-by-Act Append Writing:** Write modular 4,500–6,000 char acts appended cleanly to `script/<story>_script.txt` (zero markdown headers/stage directions). Target `~775` non-whitespace Thai chars/min (`1h ≈ 46.5k`, `2h ≈ 93k`, `3h ≈ 140k`, `4h ≈ 186k`). Verify total char count programmatically before handoff.
4. **Thai TTS Pronunciation Lock (`pronunciation.json` + `scripts/prepare-tts-script.mjs`):** Before generating AI voiceover, create `stories/<slug>/pronunciation.json` mapping every tricky proper noun, Pali/Sanskrit word, archaic vowel (`ฤ/ฤๅ`), abbreviation, or foreign name to unambiguous phonetic Thai (e.g. `"จันทโครพ": "จันทะโครบ"`, `"พระฤๅษี": "พระรือสี"`, `"พราหมณ์": "พราม"`). Run `node scripts\prepare-tts-script.mjs --in script/<story>_script.txt --dict pronunciation.json --out script/<story>_tts.txt --audit` and feed **ONLY `*_tts.txt`** to TTS (keep canonical Thai spelling in `YOUTUBE_METADATA.md`, Title Cards, and Thumbnails). Load `references/thai-tts-pronunciation.md`.

---

## Step 1: Voice-First Gate, Cloned Narrator Synthesis (`VoxCPM2`), Audio Split & One-Time Transcription

1. **Voice-First Gate & Default Cloned Narrator (`openbmb/VoxCPM2`, Apache-2.0, 48 kHz):**
   - When starting from a script (`script/<story>_tts.txt`) without pre-recorded audio, **default to the user's locked cloned voice profile (`myvoice/voice-profile.json` + `myvoice/narrator_ref.wav`)** via `scripts/generate-voice-voxcpm2.mjs` on RunPod GPU (load [`references/voxcpm2-voice-cloning.md`](references/voxcpm2-voice-cloning.md)).
   - **Mandatory Cost Quote First:** Always run `node scripts\generate-voice-voxcpm2.mjs --project stories\<slug> --dry-run` to quote total chunks, estimated audio duration, and estimated RunPod THB cost (~5–9 THB / 45-min story; ~0.35 THB / 60s Short) and receive explicit user approval before provisioning GPU. Never silently swap in wrong-gender or robotic fallback TTS (`edge-tts`).
   - Running `node scripts\generate-voice-voxcpm2.mjs --project stories\<slug>` automatically synthesizes `48 kHz` `-14 LUFS` master audio (`audio/<slug>_full.m4a`), slices `300s` chunks (`audio/chunks/part01.m4a` .. `partNN.m4a`), AND emits exact `transcripts/parts_compact/part01..NN.txt` + `audio/durations.json` at `0s` / `0 THB` (with `--gpus auto` cascading `4 -> 3 -> 2 -> 1` GPUs for `>= 60 min` stories and `2 -> 1` for `30–59 min` stories).
2. If the user supplied an existing master audio file directly, slice into `300s` chunks (`audio/chunks/part01.m4a` .. `partNN.m4a`) via `ffmpeg`.
3. For external audio (when transcripts were not emitted by `VoxCPM2`), transcribe **once** via RunPod GPU (`node scripts\transcribe-runpod.mjs --project stories\<slug>`, ~2–3 min / < 1 THB) to `transcripts/parts_compact/partXX.txt` (`start-end|text` local timestamps). Never re-run Whisper if transcripts already exist.

---

## Step 2: Asset Library, Flow 3-Phase Queue & Art Authoring

1. **Shared Library Check (`asset-library/manifest.json`):** Never reuse named lead characters across different stories. Only generic unnamed extras (`extra-*`), neutral props, and common backdrops may be reused. Present Reuse vs. New list before generating.
2. **If Option B v3 (Flagship HD-2D + Google Flow):**
   - **Read [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md) now.**
   - **MANDATORY — Full-Story Character Lifecycle & Location Audit BEFORE Phase 1:** Read ALL transcripts (`part01..partNN`) end-to-end first (NEVER design characters from `part01` alone!). Identify every character's life/age stages (`child`, `novice`, `teen`, `adult`, `elder`, `disguise`) AND 3–5 recurring locations, write `character-bible.json` (with `styleMode`, `artStyleBible`, and `activeParts` ranges) + optional `location-bible.json`, and store unique turnaround/location masters in `stories/<slug>/characters/<storyCode>_<char>_<stage>.png` (`<= 22`-char stem) and `stories/<slug>/locations/<storyCode>_loc_<place>.png`. *(When `styleMode: "photorealistic-cinema"` is locked, Phase 1 masters MUST be live-action actor casting/wardrobe studio photographs and real architectural production-set photographs — NEVER drawn/illustrated sheets!)* **NEVER attach a `child` sheet as the body ref when generating an `adult`/`elder` master** — visually verify all age stages side-by-side at the Human Character Approval Gate before starting Phase 2/3!
   - Author `flow-queue.json` (Phase 1 `master_char` + optional location masters with `"kind": "bgs"` — **NEVER** `"locations"` -> **Human Character Approval Gate** -> Phase 2 `char_poses` -> Phase 3 `bgs`/`inserts`/`cutscenes`).
   - **MANDATORY — Per-Shot `flow-queue.json` Authoring Law (Anti-Bulk-Template & Zero Thai Leakage):** Because audio chunks are sliced strictly every `300s` regardless of chapter boundaries, **NEVER** generate `flow-queue.json` by bulk-assigning 1 character or 1 generic `Scene context:` template across an entire 5-minute part. Read each shot's exact `start-end|text` transcript window individually, resolve `references[]` strictly for the character(s) acting in that specific shot (or `references: []` for non-character/abstract/diagram shots), and write a bespoke **100% English** visual action prompt for every shot — **NEVER** paste raw or truncated Thai narration text (`Narrative moment: ...`) into prompts. Run a pre-Flow hygiene check (0 Thai chars `[\u0E00-\u0E7F]`, 0 invalid `kind`, 0 identical part-wide boilerplate prompts) before handing off to `flow-runner.mjs` (see `references/flow-hd2d-v3.md` §2.0D).
   - Hand off `scripts/flow-runner.mjs` (`--test-selectors`, `--dry-run`, `--phase <1|2|3>`, `--resume`, **`--direct --project-per-part --speed normal|fast`** — `normal` = `conc=2`, `10–22s` delay, `2–3m` rest/15 jobs; `fast` = `conc=4`, `4–8s` delay, `45–60s` rest/30 jobs with automatic fallback to `normal` on `UNUSUAL_ACTIVITY`; Agent OFF, `x1`, Thinking `ต่ำ`, Hard-Assert ref chip verification + reuse-by-filename per project, muted video ON, and immediate Hard Pause on unrecoverable anomaly / 2 consecutive failures!). **NEVER use grid sheets (`_grid.png`) for character poses** — always generate 1 full-resolution image per pose/angle.
   - Run `scripts/ingest-flow.mjs` to Chroma-Key, Feet-Baseline normalize, update `asset-library/manifest.json`, and generate `qa_assets_sheet.html` for 2-minute Delete-to-Retry screening.
3. **If Option A (Pure SVG v2.2) or Option C (Hybrid 80/20):**
   - Copy bundled `templates/` (`engine.js`, `story-config.example.js`, `anim-helpers.js`, `fx.css`, `build-character-rig.mjs`, `build-series.mjs`, `qa-series.mjs`, `mix-soundscape.mjs`, `render-all.ps1`).
   - Author `assets/characters.svg` (canonical joint coords + `data-scale` compiled via `build-character-rig.mjs`), `engine/backgrounds.js`, and `engine/story-config.js` following `svg-hyperframes-craft`.

---

## Step 3: HARD STOP — Pilot Preview Gate (`part01` Only)

1. Author **ONLY** `data/part01.json` and build it (`node engine-hd2d/scripts/build-hd2d.mjs . part01` or `node scripts/build-series.mjs 01`).
2. Run `node scripts/qa-series.mjs --part 01` (0 Chrome) to catch any structural/asset errors first.
3. Start live HyperFrames Studio as a background daemon and hand the user `http://localhost:3007/#project/part01`:
   ```powershell
   node .agents/skills/hyperframes/scripts/plugin-cli.mjs preview build/part01 --foreground --no-open --port 3007
   ```
4. **STOP and wait** for explicit user approval before authoring Parts `02..NN`.
   - **Gemini Cloud Mode Alternative:** When `localhost:3007` is unavailable in chat, generate ONLY `part01` stills first and present an **HTML Visual Storyboard** in Canvas (or a `part01` ZIP for optional local `build-hd2d.mjs . part01` preview) before proceeding to Parts `02..NN`.

---

## Step 4: Single-Session Compact JSON Authoring (`data/part01.json`..`partNN.json`)

- Author all parts directly in the main session in parallel batches of 3–4 files (never spawn episode subagents).
- **MANDATORY — Transcript-Snapped Scene Timing Law (ZERO Fixed-Interval Grids):** Every scene's `start` and `end` in `data/part01.json..partNN.json` MUST snap directly to actual `start-end|text` sentence cue boundaries in `transcripts/parts_compact/partXX.txt` matching what is being narrated in that shot. **NEVER** divide a 300s part into equal fixed-interval blocks (e.g. `20.0s, 20.0s, 20.0s...`) — `qa-series.mjs` hard-fails on both uniform fixed-interval grids and parts where `< 70%` of internal scene cuts align within `0.6s` of `transcripts/parts_compact/` cue boundaries.
- **Global Opening Frame & Overlay Rule (YouTube Auto-Dub Ready):** By default, **OMIT Thai `title` on `part01.json` scene 1** and **OMIT Thai `chapter` banner overlays** across all `data/partXX.json` files so the film is 100% visually language-neutral for global viewers using YouTube Multi-Language Audio / Auto-Dubbing (put chapter markers solely in `YOUTUBE_METADATA.md`, which YouTube localizes automatically). Only add on-screen Thai title/chapter overlays if the user explicitly opts in (`"allowThaiVisualText": true`).
- **For Option B v3:** Follow Context Routing, Studio-Grade 4–6s Pacing, and Compact JSON Schema (`shot`, `transition`, `beats[].macro`, `insert`, `videoCutscene`) in [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md).
- **For Option A / C:** Aim for 22–28 scenes per 5-minute part (`<= 20s`/scene), unlimited cast, exact `enterAt`, contextual `mood` (zero mouth-flapping), and v2 fields (`beats`, `lighting`, `grade`, `focus`, `facing`, `shot`, `transition`, `cutscene`).

---

## Step 5: Deterministic Build & Zero-Chrome QA Gate

```powershell
# Option B v3 (HD-2D):
node engine-hd2d\scripts\build-hd2d.mjs . all --fps 60
node scripts\qa-series.mjs --all --check-flow --check-meta --check-shorts

# Option A / C (SVG / Hybrid):
node scripts\build-series.mjs all
node scripts\qa-series.mjs --all --check-rig --check-meta --check-shorts
```
`qa-series.mjs` enforces syntax, zero CDN, timestamp continuity, `ACTION_MACROS` validity, on-disk `pose`/`insert`/`videoCutscene` checks (with `idle` fallback warning), `> 6s` static pacing warnings, `flow-queue.json` I2V/tier rules, SVG rig geometry, and `YOUTUBE_METADATA.md` limits in `< 2s` with **0 Chrome**. Before running `flow-runner.mjs` on Phase 3, also verify `flow-queue.json` hygiene programmatically (0 Thai characters `[\u0E00-\u0E7F]` in prompts, 0 invalid `kind` values, and 0 part-wide duplicate `Scene context:` templates).

---

## Step 6: 0-Token Cloud GPU Rendering (RunPod Default) & Broadcast Audio Mastering

Never render all parts inline inside the AI chat. After Flow + Build + Zero-Chrome QA pass, **default directly to RunPod (`scripts/runpod-runner.mjs`)**:

- **#1 Default Renderer — RunPod RTX 4090 / RTX 4000 Ada Auto-Renderer (`scripts/runpod-runner.mjs`, 0 Chrome, Auto-Terminate):**
  - One-time setup: `node scripts\runpod-runner.mjs --init <RUNPOD_API_KEY>` (saves key to gitignored `.env.runpod` and displays live Community/Secure GPU prices).
  - Auto-chain right after Step 5 QA passes:
    ```powershell
    node scripts\runpod-runner.mjs --project stories\<slug>
    # Or add --fps 30 (~5–7 min / ~1–2 THB per 50-min story; 60fps = ~10–15 min / ~2–3 THB)
    ```
  - Automatically packs `project.zip` + `render_worker.py` via `pack-colab.mjs` (packs every `data/short*.json` `insert` stem and fails fast with `FileNotFoundError` if any still is missing — never silently renders black frames), runs a **2-second fail-fast CUDA compute health check** on pod boot with persistent `.runpod-bad-hosts.json` auto-failover (never silently falls back to slow CPU HyperFrames), pins `"transformers>=4.44,<4.50"` so **Depth Anything V2 2.5D Depth Parallax** stays active on PyTorch 2.4, syncs via existing `rclone` Drive remote (0 egress), selects best available value GPU (`RTX 4090 Comm -> RTX 3090 Comm -> RTX 4000 Ada Comm -> A4500/A4000 -> RTX 4000 Ada Secure`, strictly capped at `$0.60/hr`), creates a RunPod REST API v2 pod with `restarts.terminateOnExit=true` + `stopAt` 2h safety cap, supports `--only <all|long|shorts>` and `--overwrite-remote`, streams live SSE logs, deletes the pod immediately on exit, downloads verified MP4s into `stories\<slug>\renders\`, automatically runs `ffmpeg blackdetect` on every Short (failing loudly if any mid-video black scene >= 1.2s appears), includes a **Stuck-Host / Boot Watchdog Guard** (auto-aborts and fails over on 3× `container not found after polling` or 5-minute provisioning/boot timeout), and automatically purges the project folder on Google Drive (`--drive-use-trash=false` + `rclone cleanup`) after verified local download (pass `--keep-remote` to retain Drive backup).
- **Fallback Only — Colab 0-Click (`scripts/colab-runner.mjs`):** Use only if RunPod is out of credits/unavailable or explicitly requested:
  1. Pack bundle: `node scripts\pack-colab.mjs --project stories\<slug>` -> generates `project.zip` + `render_colab.ipynb` (1-Pass PyTorch CUDA + NVIDIA `h264_nvenc` CQ 22 max 10Mbps, 0-Quota GPU 2.5D Depth Parallax + Bokeh DOF + Depth Fog + Bloom + Volumetric God Rays + Filmic Color Grading + 35mm Grain + Weather Particles + Veo 720p→1080p Sharpen + 2.5D Tail Glide, 0-Click `RCLONE_CONF` Colab Secrets + Auto-Resume, 0.000s audio drift).
  2. Run `node scripts\colab-runner.mjs --project stories\<slug>` (NEVER bypasses Google Sign-In, OAuth consent, or CAPTCHA — pauses cleanly with `[WAIT_USER]` / `[ACTION_REQUIRED]` if user action is needed). One-time setup per machine: `node scripts\colab-runner.mjs --init-master`.
- **Fallback Only — Local Sequential Render (`scripts/render-all.ps1`):** Use only when explicitly requested offline:
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 -StartPart 1 -EndPart 12 -Concat -MasterAudio
  ```
  Automatically detects 60fps from `hyperframes.json` and splices any `videoCutscene` entries via `scripts/splice-cutscenes.mjs` (1080p60 muted overlay + `0.75x–1.15x` speed clamp + alpha fade, zero audio drift). `-MasterAudio` masters voiceover to `-14 LUFS` via `scripts/mix-soundscape.mjs` (optional `-Theme` / `-AudioLib` using real royalty-free files only — zero synthetic SFX).

---

## Step 7: Publishing Pack (Thumbnail, HQ Shorts, Metadata & Roadmap)

1. **YouTube YPP Originality:** Unique per-story theme pack, fresh named lead cast per story, clean `-14 LUFS` audio (optional real-file soundscape).
2. **Global Zero-Thai-Text High-CTR Thumbnail (`1280×720` — YouTube Auto-Dub Ready):**
   - **STRICTLY ZERO Thai text** on thumbnails so international viewers served by YouTube Multi-Language Audio / Auto-Dubbing click just as readily as Thai viewers.
   - Rely on iconic, bright, high-contrast visual storytelling (avoid murky dark rooms where faces vanish on mobile): `65–80%` close-up emotional framing, recognizable faces / 2-subject confrontation, or unmistakable cosmic/scientific spectacle.
   - Optional tiny **universal numbers/symbols only** (`VS`, `?`, `1927`, `E=mc²`, `1609`) when they add clarity — NEVER Thai text banners or metadata pills. Keep bottom-right timestamp zone clear (`x > 1060, y > 610`), visually verified once via `read_file`.
3. **Native `9:16` Shorts (`1080×1920 @ 60fps` — Day-1 Companion Funnel, NEVER Chop Long Audio):**
   - **Day-1 Companion Launch:** Always produce and publish at least 1 high-hook companion `short01_9x16.mp4` alongside the `16:9` master (linked via Related Video) to ignite Day-1 discovery momentum.
   - **No Long-Audio Splicing:** **NEVER** cut/stitch Short voiceovers out of `audio/chunks/part01..partNN.m4a` unless the user explicitly asks to clip a raw excerpt. Accept ONLY:
     1. **Dedicated `cliffhanger-teaser` Short Script First (Default):** Write a tight, punchy **45–90s** spoken script (`script/<slug>_short01_script.txt`, `~550–1,100` Thai chars, zero stage directions): `0–3s` instant high-stakes hook ➔ 2–3 escalating peak beats ➔ **Hard Cliffhanger before the resolution (NEVER spoil the ending!)** to pull viewers into the full `16:9` video. Run `scripts/prepare-tts-script.mjs` with `pronunciation.json` to produce `script/<slug>_short01_tts.txt`, then quote `--dry-run` cost (~0.35 THB) and, upon approval, voice directly into `audio/chunks/short01.m4a` using the user's cloned VoxCPM2 narrator (`node scripts\generate-voice-voxcpm2.mjs --project stories\<slug> --in stories\<slug>\script\<slug>_short01_tts.txt --short short01`) — or accept user-recorded audio (zero `edge-tts`).
     2. **User-Supplied Short Audio / External Short:** Use a pre-made Short voiceover or clip supplied by the user.
   - **Visual Production & Mandatory Zero-Black-Frame Gate:** Once approved Short audio is supplied, transcribe once ➔ generate bespoke native `9:16` keyframes (0 credits, locked to `character-bible.json` & `characters/` masters — zero lazy 16:9 crop) ➔ run video generation per user's chosen mode (**`all-i2v-free` `Veo 3.1 - Lite [Lower Priority]` `0 cr/clip`** with calm restrained motion, **Veo 3.1 Lite `all-i2v`** `~5 cr/clip`, **`omni-cinema` Omni 1.2 Flash 720p `3–15s` variable full-video** at `3 cr/s` for `3–10s` & `6 cr/s` for `11–15s`, or `hybrid-i2v`; always quote exact credits first!) ➔ verify every `data/short*.json` `insert`, `videoCutscene`, and `audio` on disk via `node scripts\qa-series.mjs --check-shorts` BEFORE rendering ➔ render via RunPod (`node scripts\runpod-runner.mjs --project stories\<slug> --only shorts`) with **ZERO Thai Hook Banner by default** (language-neutral global visuals for YouTube Auto-Dub; only add text if user explicitly opts in), subtitles OFF by default, 0.000s audio drift ➔ **NEVER publish a Short until `ffmpeg blackdetect` reports 0 mid-video black scenes** (enforced automatically by both `runpod-runner.mjs` and `publisher/publish.mjs`) AND sample frames are visually verified. Optional still-illustrated or SVG Shorts only if explicitly requested.
4. **`YOUTUBE_METADATA.md`:**
   - **Title Packaging Rule (First 40 Chars = Hook):** 3 title options + all Short titles strictly **`<= 95` UTF-16 chars** (including ` #Shorts`). The first 40 UTF-16 characters MUST lead with a curiosity paradox/question + recognizable entity/concept (never lead with obscure historical book titles people do not search for, and avoid sensitive/violent trigger words like `ถูกเผา`).
   - Strictly separate `## คำอธิบายคลิป YouTube` (with exact cumulative `00:00` Chapters) and `## คำอธิบายคลิปยาว Facebook` (2–4 punchy lines, **ZERO `00:00` timestamps**).
   - **Copyrighted-Source Metadata Hygiene:** For `copyrighted-nonfiction-facts` or `copyrighted-fiction`-inspired episodes, **NEVER** market as a book/audiobook replacement (`"หนังสือเสียงฉบับเต็มของเล่ม X"` / `"จากหนังสือ X ทั้งเล่ม"`). Credit modern books ONLY at the bottom under `แหล่งอ้างอิง / หนังสือแนะนำอ่านเพิ่มเติม` and exclude living/copyrighted book authors from SEO tags.
5. **Roadmap Auto-Update:** If `YEAR_CONTENT_ROADMAP_52WEEKS.md` exists, mark the completed story `- [ ]` -> `- [x]`.
