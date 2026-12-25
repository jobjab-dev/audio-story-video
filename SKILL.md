---
name: audio-story-video
description: Use when creating a multi-part animated HyperFrames story video from either a story topic/idea (needing script + audio first) or an existing narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast), especially when minimizing AI token usage, staying strictly faithful to the source, avoiding Studio 403 errors on Windows, or rendering long videos on a standard laptop.
---
# Audio-to-Animated-Story Video (HyperFrames Data-Driven Pipeline v3)

## Overview

Turn any long narrated audio file (1–4+ hours) into a studio-grade animated **HyperFrames** video series by separating the **Brain** (Antigravity writing compact JSON & Flow queues), the **Hands** (0-Token Playwright CDP Google Flow batch runner), and the **Renderer** (reusable HD-2D v3 / Pure SVG engine + offline FFmpeg cutscene splicer & `-14 LUFS` audio master).

> **Progressive Disclosure:** For **Option B v3 (Flagship HD-2D Multi-Pose + Google Flow)**, load [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md) at **Step 2** and **Step 4**. For Thai TTS pronunciation locking during **Step 0.5 / Step 7**, load [`references/thai-tts-pronunciation.md`](references/thai-tts-pronunciation.md). For cloned narrator voice synthesis (`openbmb/VoxCPM2`, Apache-2.0, 48 kHz on RunPod GPU), load [`references/voxcpm2-voice-cloning.md`](references/voxcpm2-voice-cloning.md). For science/STEM topics, load [`references/science-storytelling.md`](references/science-storytelling.md) before scripting. For context-matched BGM mixing from the 10-mood Google Drive library, load [`references/bgm-master-library.md`](references/bgm-master-library.md) after Step 1.

---

## Execution Environment Auto-Routing (Local vs. Gemini Cloud)

Detect the active runtime before generating assets or running build/render scripts:

- **Local / Antigravity Mode (direct access to user's PC & terminal):** Run `scripts/flow-runner.mjs`, `scripts/ingest-flow.mjs`, `engine-hd2d/scripts/build-hd2d.mjs`, `scripts/qa-series.mjs`, and `scripts/runpod-runner.mjs` directly in the workspace.
- **Gemini Cloud Mode (running in Gemini chat without local PC / Chrome CDP / RunPod key access):**
  - **Canonical Output Contract (HARD LAW — Zero Schema Drift):**
    1. **Flat Inserts Only:** Place ALL final scene & hook images flat in `<slug>/assets/inserts/<stem>.jpg` (NEVER split across nested `raw_flow/` or `balanced/` folders in final delivery).
    2. **Native GPU-Cinema `data/partXX.json` Schema:** Author every `data/part01..NN.json` from the start using exact native keys (`engine: "hd2d-v3"`, `storyTitle`, `theme`, `grade`, `audio`, `dur`, `width: 1920`, `height: 1080`, `fps: 30|60`, `allowThaiVisualText: false`, `scenes: [{ start, end, insert, insertCam, transition, light, particles, grade, cast: [] }]`) — NEVER invent custom keys (`t0`/`t1`/`img`/`cam`). Run `node templates/qa-series.mjs --root <slug> --all --check-meta` inside the sandbox and pass **`0 error(s)`** BEFORE packaging ZIPs.
    3. **Never Invent Custom RunPod Renderers:** The user already has `scripts/runpod-runner.mjs`, `scripts/pack-colab.mjs`, and `engine-hd2d/scripts/build-hd2d.mjs` locally. Deliver native `stories/<slug>/` files ONLY — never write a custom standalone `render_runpod.py`.
    4. **Auto-Split ZIP Rule (`<= 250 MB` per ZIP, Shared `<slug>/` Root):** When total project size exceeds `250 MB`, split cleanly into `<= 250 MB` ZIPs (`<slug>_01_core_audio_...zip`, `<slug>_02_...zip`, `<slug>_03_inserts_1ofN.zip`, etc.), ALL sharing the exact same `<slug>/` root folder so the user can extract all ZIPs together into `stories\` and get one complete `stories\<slug>\` folder. **NEVER pack duplicated `build/` folders inside delivery ZIPs** (doubles ZIP size; `build-hd2d.mjs` builds `build/` locally in ~3 seconds).
  - **Direct Image Generation (Skip `flow-runner.mjs`):** Generate Phase 1 (`characters/`, `locations/`) and Phase 3 (`assets/inserts/<stem>.jpg`) directly using native image generation (`image_gen:generate_image`), passing exact Phase 1 master references via `file://` URIs and matching aspect ratios (`16:9` long-form, `9:16` Shorts).
  - **Pilot Gate Without `localhost:3007` (Step 3):** Keep both human gates — **Gate 1:** approve Phase 1 character & location sheets first; **Gate 2 (`part01` Preview):** generate ONLY `part01` stills first and deliver either a **Canvas HTML Visual Storyboard** (pairing each `part01` shot with its timestamp & narration line) or a `part01` ZIP (so the user can optionally run `build-hd2d.mjs stories\<slug> part01` locally on `localhost:3007`). Wait for explicit approval before generating `part02..partNN`.
  - **Local-Only Steps (`build-hd2d.mjs`, `runpod-runner.mjs`):** Never request API keys, SSH keys, or OAuth secrets in chat. Provide copy-paste PowerShell commands run from the repo root (`node engine-hd2d\scripts\build-hd2d.mjs stories\<slug> all --fps 30` -> `node scripts\runpod-runner.mjs --project stories\<slug> --fps 30`).

---

## Pipeline Map & Mandatory Human Gates (Step 0–7)

| Phase | Artifact Produced | Mandatory Gate / Rule |
|---|---|---|
| **0. Intake & Style** | Topic/source, **Copyright & Source-Type Gate** (`public-domain` / `copyrighted-nonfiction-facts` / `copyrighted-fiction`), audience, duration, **Episode Split / Publishing Format** (`single-full` / `multi-ep` / `multi-ep-plus-omnibus` / `custom` — MUST ask for long videos `>= 45–60 min`), **Thumbnail Style** (`thai-headline` / `global-zero-text` / `clean-art` / `dual-pack` / `custom`), **Visual Mode**, **Whole-Story Art Style (`styleMode`)**, **Video Motion Mode**, **Shot Density / Flow Budget**, `16:9` / `9:16`, **In-Video Text / Auto-Dub Setting** (subtitles `off`, omit on-screen Thai title/chapter overlays unless `allowThaiVisualText: true`) | **HARD GATE:** Check copyright status (global US 70-year post-mortem / pre-1931 standard) & **WARN user at Step 0** whenever any source is modern/copyrighted! Ask the user to choose **Episode Split** (when video is long) and **Thumbnail Style** alongside visual mode, `styleMode`, Motion Mode, and Shot Density before authoring `flow-queue.json`, writing rigs, or generating assets. |
| **0.5. Script** *(if no audio)* | `script/<story>_script.txt` | **5–10s Micro-Hook Gate** (`80–150` Thai chars, `<= 160` max) + unabridged act-by-act budget (`~775` Thai chars/min). |
| **1. Audio & Text** | `audio/chunks/partXX.m4a` (+ optional pre-mixed 10-mood BGM) + `transcripts/parts_compact/partXX.txt` | **Voice-First Gate:** Quote cost / confirm approved master voiceover before slicing (`300s`) and one-time Whisper transcription (`start-end\|text`). |
| **2. Assets & Art** | **Option B v3 (Flagship):** Full-Story `character-bible.json` ➔ `characters/<storyCode>_<char>_<stage>.png` ➔ `flow-queue.json` ➔ `assets/raw_flow/` ➔ `ingest-flow.mjs` (or flat `assets/inserts/` in Cloud Mode) ➔ `qa_assets_sheet.html`; **Option A (Backup):** `characters.svg` + `backgrounds.js`; **Option C:** Hybrid 80/20 | **Full-Story Lifecycle + Human Character Approval Gate (Option B v3):** Read ALL transcripts (`part01..partNN`) first to lock every character age/form stage (`child`/`novice`/`teen`/`adult`/`elder`/`disguise`) with unique `<= 22`-char filenames in `characters/` + `character-bible.json`. Stop after Phase 1 (`master_char`) to verify ALL age stages side-by-side before Phase 2/3. Load `references/flow-hd2d-v3.md`. |
| **3. Pilot Gate** | `build/part01` live in HyperFrames Studio (`localhost:3007`) | **HARD STOP:** Author & build ONLY `part01` first; wait for explicit user approval before Part 02+. |
| **4. Author JSON** | `data/part01.json` .. `data/partNN.json` | Single session, batch-read 3–4 transcripts -> batch-write 3–4 compact JSONs (`shot`, `transition`, `beats[].macro`, `insert`, `videoCutscene`). Snap internal cuts strictly to transcript cues (never linearly rescale internal cuts). |
| **5. Build & QA** | `build/part01/` .. `build/partNN/` | `node engine-hd2d\scripts\build-hd2d.mjs stories\<slug> all --fps 30|60` + `node scripts\qa-series.mjs --root stories\<slug> --all --check-flow --check-meta` (**0 Chrome, <2s**). |
| **6. Render & Mix** | `renders/partXX_16x9.mp4` + `renders/full_story_16x9.mp4` (+ `renders/final_videos/` for Multi-EP + Omnibus) | Default RunPod `scripts/runpod-runner.mjs` (auto-raises `--max-hours 3` for `>= 15` parts) + optional `scripts/concat-episodes.ps1` (`-c copy`, 0 re-encode). |
| **7. Publish Pack** | `YOUTUBE_METADATA.md` + User-Selected `1280×720` Thumbnail(s) (per chosen `thumbnailStyle`, 1 per EP/Omnibus if split) + Day-1 Companion `9:16` Short | Titles strictly `<= 95` UTF-16 chars (first 40 chars = Hook); generate thumbnail(s) matching the user's chosen `thumbnailStyle` (ask first if not yet chosen); separate YouTube vs Facebook descriptions; auto-check Roadmap. |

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
     - **`copyrighted-fiction` (Copyrighted Novels / Sci-Fi still within 70 years post-mortem — HARD WARN & BLOCK FULL ADAPTATION AT STEP 0):** Applies even if Thai 50-year post-mortem expired while US 70-year protection still holds. Scene-by-scene retelling risks a **Derivative Work / DMCA Strike**. **WARN the user clearly at Step 0** and offer ONLY safe compliant paths: (a) switch to a worldwide **Public Domain** classic (`pre-1931` & `d. > 70y`), (b) extract ONLY the real underlying scientific concept / thought experiment and create a **100% original fictional protagonist & story world** (`references/science-storytelling.md`), or (c) produce a short transformative analytical commentary / review.
2. **Target Duration & Episode Splitting Choice (MANDATORY ASK FOR LONG VIDEOS `>= 45–60 min`):**
   - Internally chunk audio into 5-minute render parts (`part01..partNN`) for stable rendering.
   - **Whenever the story/audio is long (`>= 45–60 min` or multi-chapter / 2h+ books), explicitly ask the user how they want to split & publish it (`publishingFormat`):**
     1. **`single-full` (คลิปเดียวจบ):** Combine all parts into 1 full-length video (`renders/full_story_16x9.mp4`).
     2. **`multi-ep` (แบ่งหลาย EP แยกตอน):** Split into N standalone episodes (e.g., ~45–60 min/EP: EP.1, EP.2, …, EP.N) for daily/weekly release without a combined omnibus.
     3. **`multi-ep-plus-omnibus` (แบ่งหลาย EP + คลิปรวมจบ):** Produce N separate episodes PLUS 1 seamless Full Omnibus video (e.g., 4 EPs + 1 Full Omnibus = 5 YouTube videos).
     4. **`custom` (กำหนดเอง):** User specifies exact number of EPs, target duration per EP, or chapter split points.
   - **Clean Multi-EP Architecture (when `multi-ep` or `multi-ep-plus-omnibus` is chosen):**
     - Keep `part01..partNN` strictly **pure chapter audio & visuals** (NEVER bake EP 2..N recap hooks into `part07`, `part13`, etc. — keeps the Full Omnibus seamless!).
     - Store per-EP opening hooks separately in `audio/episodes/ep01_hook_master.m4a`..`epNN_hook_master.m4a` + **`assets/episodes/ep01_hook.mp4`..`epNN_hook.mp4`** (recommended **30s Seamless Chained Video Intro**: Keyframe 1 locked to Phase 1 refs → 10s Video 1 → extend via `video_references` to 20s → extend to 30s matching the 3 narration beats of `hookScript`; `concat-episodes.ps1` auto-detects `epXX_hook.mp4` first and falls back to `assets/inserts/epXX_hook.jpg` only if no video hook exists), and list each EP's part range in `episodes/ep01.json`..`epNN.json`.
     - Render `part01..partNN` **ONCE** on RunPod, then run `templates/concat-episodes.ps1` locally to render the short ~28s EP hooks in ~5s and stream-copy (`-c copy`, 0 re-encode) the chosen **N Episodes (+ Full Omnibus if selected)** into `renders/final_videos/`.
3. **Narration style:**
   - **5–10s Micro-Hook (`0:00–0:10`, `80–150` Thai chars, 2–3 sentences):** (1) Instant curiosity paradox/conflict -> (2) Explicitly name the story -> (3) Smooth half-line bridge straight into Act 1.
   - **Unabridged, chronological, raw & faithful:** Keep canonical dark/dramatic events intact without sanitizing, fabricating twists, or adding personal morals.
4. **Visual Mode Hard Gate (MUST ASK FIRST — Recommend Option B v3 as Flagship):**
   1. **Option B v3 — Full-Frame Flow Cinema (`engine-hd2d/` + `scripts/flow-runner.mjs`) [Flagship Recommended]:** Lock `styleMode` (`2d-theatrical-anime`, `thai-mural-painterly`, `storybook-gouache`, `dark-ink-noir`, `photorealistic-cinema`, `3d-stylized`), Video Motion Mode (`hybrid-i2v`, `all-i2v-free`, `all-i2v`, `omni-cinema`, `stills-only-depth-parallax`), Shot Density (`quota-saver`, `balanced`, `cinema-max`, `custom`), and Flow Speed Mode (`normal` / `fast`).
   2. **Option A — Pure 2D SVG Code v2.2 [Zero AI Images Backup]**
   3. **Option C — True Hybrid 80/20**
   4. **Option D — Full 3D Cinema (`engine-3d/`)**
5. **Proactively recommend a story-matched Theme Pack** (`T1`–`T6`) and check `channel_style_history.json` so consecutive stories never repeat the same visual identity.
6. **Thumbnail Style Choice (`thumbnailStyle` — MUST ASK USER BEFORE GENERATING THUMBNAILS):**
   - Let the user choose their preferred `1280×720` thumbnail style at Step 0 (or confirm again before Step 7 if skipped earlier):
     1. **`thai-headline` (พาดหัวไทย High-CTR):** Bold, crisp Thai hook headline (2–4 punchy words + optional EP badge) designed for maximum Thai-audience CTR.
     2. **`global-zero-text` (ไร้ภาษาไทย / Auto-Dub Ready):** Strictly ZERO Thai text; pure dramatic visual contrast + optional universal numbers/symbols only (`VS`, `?`, `1884`, `E=mc²`) for YouTube Auto-Dub global audiences.
     3. **`clean-art` (ภาพล้วนไร้ตัวอักษร):** Pure cinematic movie-poster artwork with zero text or symbols.
     4. **`dual-pack` (ทำทั้ง 2 แบบ) / `custom` (กำหนดเอง):** Deliver both `thai-headline` and `global-zero-text` versions, or follow custom text/layout instructions from the user.

---

## Step 0.5: Unabridged Canonical Script Protocol (When Starting Without Audio)

1. **Canonical Source Audit:** List every canonical act, character, turning point, and dark/crucial beat first.
2. **Micro-Hook Check:** Verify opening paragraph is `<= 160` non-whitespace Thai chars (`80–150` target) naming the story clearly.
3. **Act-by-Act Append Writing:** Write modular 4,500–6,000 char acts appended cleanly to `script/<story>_script.txt` (zero markdown headers/stage directions). Target `~775` non-whitespace Thai chars/min.
4. **Thai TTS Pronunciation Lock (`pronunciation.json` + `scripts/prepare-tts-script.mjs`):** Import directly from `faithful-longform-script`'s `GLOSSARY.md` (`TTS Phonetic` column) into `stories/<slug>/pronunciation.json`. Run `node scripts\prepare-tts-script.mjs --in script/<story>_script.txt --dict pronunciation.json --out script/<story>_tts.txt --audit` and feed **ONLY `*_tts.txt`** to TTS. Load `references/thai-tts-pronunciation.md`.

---

## Step 1: Voice-First Gate, Cloned Narrator Synthesis (`VoxCPM2`), Pre-Render BGM Mixing & Transcription

1. **Voice-First Gate & Default Cloned Narrator (`openbmb/VoxCPM2`, Apache-2.0, 48 kHz):**
   - Default to the user's locked cloned voice profile (`myvoice/voice-profile.json` + `myvoice/narrator_ref.wav`) via `scripts/generate-voice-voxcpm2.mjs` on RunPod GPU (load `references/voxcpm2-voice-cloning.md`).
   - **Mandatory Cost Quote First:** Run `--dry-run` and wait for explicit user approval before provisioning GPU.
2. If the user supplied an existing master audio file directly, slice into `300s` chunks (`audio/chunks/part01.m4a` .. `partNN.m4a`) via `ffmpeg`.
3. **Pre-Render Multi-Mood BGM Mixing (Recommended for 1h–5h+ Series with BGM Library):**
   - When using a multi-mood BGM catalog (e.g., 10 moods combining AI instrumentals + CC0 Public Domain tracks normalized to `-16 LUFS` 48 kHz Stereo), mix BGM directly into `audio/chunks/part01..NN.m4a` (and `audio/episodes/epXX_hook_master.m4a`) **BEFORE** `build-hd2d.mjs` using **FFmpeg streaming `-filter_complex`** (`sidechaincompress` ducking BGM `-6 dB` under narration + `0.02s` micro fade-in/out at chunk edges to prevent clicks).
   - **Memory Guard:** NEVER load 60+ minutes of float32 PCM audio into Python RAM (causes OOM kill `-9`); always stream via FFmpeg `-filter_complex` or FFmpeg pipes.
   - When BGM is already baked into `audio/chunks/partXX.m4a`, **skip** post-render `-MasterAudio` / `mix-soundscape.mjs` so BGM is never double-mixed.
4. For external audio without transcripts, transcribe **once** via RunPod GPU (`node scripts\transcribe-runpod.mjs --project stories\<slug>`) to `transcripts/parts_compact/partXX.txt` (`start-end|text`).

---

### Context-Matched Master BGM Library (Google Drive Auto-Sync — Mandatory Pre-Render Mix)
- **Canonical Drive Library:** `master_bgm_library_10moods` (`https://drive.google.com/drive/folders/19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD?usp=sharing`, Folder ID: `19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD`) — 27 pre-normalized tracks (`-16 LUFS`, 48 kHz Stereo) across 10 narrative moods (`01_calm_worldbuilding` .. `10_hopeful_epilogue`).
- **Workflow (Load [`references/bgm-master-library.md`](references/bgm-master-library.md)):**
  1. After Step 1 audio chunks (`audio/chunks/part01..NN.m4a` & `short01..NN.m4a`) and transcripts are ready, read each part's transcript and author `stories/<slug>/audio/bgm/bgm_schedule.json` assigning context-matched mood(s) per part/beat.
  2. **Local PC:** Run `node scripts\apply-bgm-library.mjs --project stories\<slug>` — automatically syncs the Drive folder once via `rclone --drive-root-folder-id 19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD` into `audio-library/master_bgm_library_10moods/`, backs up raw voice to `audio/chunks_raw/`, streams equal-power 4s crossfade BGM at `~-26 LUFS` (`--gain-db -10.0`), and mixes non-destructively into `audio/chunks/*.m4a` BEFORE `pack-colab.mjs` / `runpod-runner.mjs`.
  3. **Gemini Cloud:** Read/download the required mood tracks + `build_episode_bgm.py` directly from Drive folder `19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD` and bake BGM into `audio/chunks/*.m4a` before packaging delivery ZIPs.

---

## Step 2: Asset Library, Flow 3-Phase Queue & Art Authoring

1. **Shared Library Check (`asset-library/manifest.json`):** Never reuse named lead characters across different stories.
2. **If Option B v3 (Flagship HD-2D + Google Flow):**
   - Read [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md).
   - **Full-Story Character Lifecycle & Location Audit BEFORE Phase 1:** Read ALL transcripts (`part01..partNN`) end-to-end first, write `character-bible.json` (with `styleMode`, `artStyleBible`, `activeParts`), and store unique masters in `characters/<storyCode>_<char>_<stage>.png` (`<= 22`-char stem) and `locations/<storyCode>_loc_<place>.png`.
   - **Per-Shot `flow-queue.json` Authoring Law:** Zero Thai characters (`[\u0E00-\u0E7F]`) in prompts, zero invalid `kind`, zero part-wide boilerplate templates.
   - Hand off `scripts/flow-runner.mjs` (`--direct --project-per-part --speed normal|fast`) -> `scripts/ingest-flow.mjs` -> `qa_assets_sheet.html`.
3. **If Option A (Pure SVG v2.2) or Option C (Hybrid 80/20):** Copy bundled `templates/` and follow `svg-hyperframes-craft`.

---

## Step 3: HARD STOP — Pilot Preview Gate (`part01` Only)

1. Author **ONLY** `data/part01.json` and build it (`node engine-hd2d\scripts\build-hd2d.mjs stories\<slug> part01`).
2. Run `node scripts\qa-series.mjs --root stories\<slug> --part 01` (0 Chrome).
3. Start live HyperFrames Studio (`localhost:3007/#project/part01`) or deliver Canvas Visual Storyboard / `part01` ZIP in Gemini Cloud Mode.
4. **STOP and wait** for explicit user approval before authoring Parts `02..NN`.

---

## Step 4: Single-Session Compact JSON Authoring (`data/part01.json`..`partNN.json`)

- Author all parts in parallel batches of 3–4 files (never spawn episode subagents).
- **MANDATORY — Transcript-Snapped Scene Timing Law (ZERO Fixed-Interval Grids & ZERO Linear Drift):**
  - Every scene's `start` and `end` MUST snap directly to actual `start-end|text` cue boundaries in `transcripts/parts_compact/partXX.txt`.
  - When aligning a part's total length to exact `ffprobe` audio `dur`, **NEVER** linearly multiply all internal scene timestamps by a scale factor (even `0.998` shifts cuts > 0.6s away from cues on 15-minute parts and fails `qa-series.mjs`!). Keep internal cuts snapped to real transcript cues and adjust **ONLY** the final scene's `end` to exact `dur`.
- **Global Opening Frame & Overlay Rule (YouTube Auto-Dub Ready):** Omit Thai `title` and `chapter` overlays unless `"allowThaiVisualText": true` is explicitly requested.

---

## Step 5: Deterministic Build & Zero-Chrome QA Gate

```powershell
# Option B v3 (HD-2D):
node engine-hd2d\scripts\build-hd2d.mjs stories\<slug> all --fps 30
node scripts\qa-series.mjs --root stories\<slug> --all --check-flow --check-meta --check-shorts

# Option A / C (SVG / Hybrid):
node scripts\build-series.mjs all
node scripts\qa-series.mjs --all --check-rig --check-meta --check-shorts
```
`qa-series.mjs` enforces syntax, zero CDN, timestamp continuity, transcript cue alignment (`>= 70%`), `ACTION_MACROS`, on-disk `insert`/`videoCutscene` verification, `flow-queue.json` hygiene, and `YOUTUBE_METADATA.md` limits in `< 2s` with **0 Chrome** (legacy SVG `bg+shot+cam` variety warnings are automatically suppressed on GPU-Cinema `insert`-only parts).

---

## Step 6: 0-Token Cloud GPU Rendering (RunPod Default) & Multi-EP Assembly

- **#1 Default Renderer — RunPod Auto-Renderer (`scripts/runpod-runner.mjs`, 0 Chrome, Auto-Terminate):**
  ```powershell
  node scripts\runpod-runner.mjs --project stories\<slug> --fps 30
  ```
  - Automatically packs `project.zip` + `render_worker.py`, uploads via `rclone`, runs 2-second CUDA health check + `.runpod-bad-hosts.json` failover, auto-selects multi-GPU cascade (`4 -> 2 -> 1` for `>= 8` parts), **auto-raises `--max-hours` to `3.0` for long series (`>= 15` parts)**, downloads verified `partXX_16x9.mp4` + local free concat into `renders/full_story_16x9.mp4`, runs `blackdetect` on Shorts, and purges remote Drive space (`--keep-remote` to retain).
- **Multi-EP + Full Omnibus Instant Assembly (when `episodes/ep*.json` exists):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File stories\<slug>\scripts\concat-episodes.ps1
  ```
  Auto-uses animated `assets/episodes/epXX_hook.mp4` (30s chained video intro) if present — or falls back to `epXX_hook.jpg` — matches exact `r_frame_rate` & `video_track_timescale` from `part01_16x9.mp4` (muxing `-map 0:v:0 -map 1:a:0` onto `epXX_hook_master.m4a`), stream-copies (`-c copy`, 0 re-encode) all EP1..N + seamless Full Omnibus MP4s into `stories\<slug>\renders\final_videos\`, and verifies `|video_dur - audio_dur| <= 2.0s` (`[SYNC OK]`).
- **Fallback Only:** Colab 0-Click (`scripts/colab-runner.mjs`) or Local Offline (`scripts/render-all.ps1`).

---

## Step 7: Publishing Pack (Thumbnail, HQ Shorts, Metadata & Roadmap)

1. **YouTube YPP Originality:** Unique theme pack, fresh named lead cast per story, clean `-14` to `-16 LUFS` broadcast audio.
2. **User-Selected High-CTR Thumbnail (`1280×720`):** Match the user's chosen `thumbnailStyle` from Step 0 (`thai-headline` / `global-zero-text` / `clean-art` / `dual-pack` / `custom` — ask first if not yet chosen). When split into multiple EPs (or EPs + Omnibus), generate a distinct cohesive thumbnail for each video, locked to Phase 1 character/location refs, and always keep the bottom-right timestamp zone clear (`x > 1060, y > 610`).
3. **Native `9:16` Shorts (`1080×1920 @ 60fps` — Day-1 Companion Funnel):** Dedicated 45–90s `cliffhanger-teaser` script (NEVER chop long audio unless requested), native `9:16` keyframes, `qa-series.mjs --check-shorts`, RunPod `--only shorts`, mandatory `0` mid-video black scenes via `blackdetect`.
4. **`YOUTUBE_METADATA.md`:** All titles `<= 95` UTF-16 chars (first 40 chars = Hook), separate YouTube description (with `00:00` Chapters) vs Facebook description (**ZERO timestamps**), copyrighted-source hygiene when applicable.
5. **Roadmap Auto-Update:** Mark completed story `- [ ]` -> `- [x]` in `YEAR_CONTENT_ROADMAP_52WEEKS.md`.
