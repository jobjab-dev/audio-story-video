---
name: audio-story-video
description: Use when creating a multi-part animated HyperFrames story video OR a vertical 9:16 full-video AI drama series (via Google Flow or Gemini video tools) from either a story topic/idea (needing script + audio/dialogue first) or an existing narrated audio file (MP3, WAV, M4A, audiobook, folklore, history, or podcast), especially when minimizing AI token usage, locking character faces across chained clips, staying strictly faithful to the source, avoiding Studio 403 errors on Windows, or rendering long videos on a standard laptop.
---
# Audio-to-Animated-Story Video & Vertical AI Drama Pipeline (v3.1)

## Overview

Turn any long narrated audio file (1–4+ hours) into a studio-grade animated **HyperFrames** video series — OR produce a **Vertical `9:16` Full-Video AI Drama Series** (8–10 min/EP for Facebook Watch/Reels using **Google Flow** or **Gemini video tools**) — by separating the **Brain** (Antigravity writing compact JSON, batch scripts & Flow queues), the **Hands** (0-Token Playwright CDP Google Flow batch runner or Gemini native image/video tools), and the **Renderer** (reusable HD-2D v3 / Pure SVG engine + offline FFmpeg cutscene splicer & `-14 LUFS` audio master).

> **Progressive Disclosure:**
> - **Vertical `9:16` Full-Video AI Drama (Google Flow Veo 3.1 `4–8s` / Omni `3–15s` OR Gemini `10s`, Face-Lock + Last-Frame Chaining, 1–2 Char/Frame Law, Native Speech OR Multi-Voice Gemini TTS + SFX):** Load [`references/ai-drama-vertical-video.md`](references/ai-drama-vertical-video.md) at **Step 0** and **Step 2**.
> - **Option B v3 (Flagship HD-2D Multi-Pose + Google Flow):** Load [`references/flow-hd2d-v3.md`](references/flow-hd2d-v3.md) at **Step 2** and **Step 4**.
> - **Thai TTS Pronunciation Locking:** Load [`references/thai-tts-pronunciation.md`](references/thai-tts-pronunciation.md) at **Step 0.5 / Step 7**.
> - **Cloned Narrator Voice (`openbmb/VoxCPM2`):** Load [`references/voxcpm2-voice-cloning.md`](references/voxcpm2-voice-cloning.md).
> - **Science/STEM Storytelling:** Load [`references/science-storytelling.md`](references/science-storytelling.md) before scripting.
> - **10-Mood Master BGM Library:** Load [`references/bgm-master-library.md`](references/bgm-master-library.md) after Step 1.

---

## Execution Environment Auto-Routing (Local / Flow vs. Gemini Cloud)

Detect the active runtime before generating assets or running build/render scripts:

- **Local / Antigravity + Google Flow Mode (direct access to user's PC & terminal):** Run `scripts/flow-runner.mjs` (supports Veo 3.1 `4s/6s/8s` & Omni 1.2 Flash `3–15s`, plus FFmpeg Last-Frame extraction chaining for vertical AI drama), `scripts/ingest-flow.mjs`, `engine-hd2d/scripts/build-hd2d.mjs`, `scripts/qa-series.mjs`, and `scripts/runpod-runner.mjs` directly in the workspace.
- **Gemini Cloud Mode (running in Gemini chat without local PC / Chrome CDP / RunPod key access):**
  - **Canonical Output Contract (HARD LAW — Zero Schema Drift):**
    1. **Flat Inserts Only:** Place ALL final scene & hook images flat in `<slug>/assets/inserts/<stem>.jpg` (NEVER split across nested `raw_flow/` or `balanced/` folders in final delivery).
    2. **Native GPU-Cinema `data/partXX.json` Schema:** Author every `data/part01..NN.json` from the start using exact native keys (`engine: "hd2d-v3"`, `storyTitle`, `theme`, `grade`, `audio`, `dur`, `width: 1920`, `height: 1080`, `fps: 30|60`, `allowThaiVisualText: false`, `scenes: [{ start, end, insert, insertCam, transition, light, particles, grade, cast: [] }]`) — NEVER invent custom keys (`t0`/`t1`/`img`/`cam`). Run `node templates/qa-series.mjs --root <slug> --all --check-meta` inside the sandbox and pass **`0 error(s)`** BEFORE packaging ZIPs.
    3. **Never Invent Custom RunPod Renderers:** Deliver native `stories/<slug>/` files ONLY — never write a custom standalone `render_runpod.py`.
    4. **Auto-Split ZIP Rule (`<= 250 MB` per ZIP, Shared `<slug>/` Root):** Split cleanly into `<= 250 MB` ZIPs sharing the exact same `<slug>/` root folder; NEVER pack duplicated `build/` folders.
  - **Direct Image & Video Generation (Cloud Mode & Vertical AI Drama):**
    - Generate Phase 1 (`characters/`, `locations/`) and Fresh Keyframes directly via `image_gen:generate_image` (`2:3` for casting sheets, `9:16` for vertical drama/Shorts, `16:9` for long-form).
    - For **Vertical `9:16` AI Drama (`ai-drama-vertical`)**, animate Fresh Keyframes via **Google Flow (`flow-queue.json` with variable `4–15s` clips)** OR **`video_generation:generate_video_from_inputs`** (`10s` + `video_references` chaining), enforcing **Max 1–2 Characters/Frame**, **1 Primary Speaker/Shot**, and duration-matched Thai speech budgets (see `references/ai-drama-vertical-video.md`).
  - **Pilot Gate Without `localhost:3007` (Step 3):** Keep both human gates — **Gate 1:** approve Phase 1 character & location sheets first; **Gate 2 (`part01` Preview):** deliver ONLY `part01` first and wait for explicit approval before `part02..partNN`.

---

## Pipeline Map & Mandatory Human Gates (Step 0–7)

| Phase | Artifact Produced | Mandatory Gate / Rule |
|---|---|---|
| **0. Intake & Style** | Topic/source, **Copyright Gate** (`public-domain` / `original` / `copyrighted-nonfiction-facts` / `copyrighted-fiction`), audience, duration, **Episode Split** (`single-full` / `multi-ep` / `multi-ep-plus-omnibus` / `fb-vertical-8-10m` / `custom`), **Thumbnail Style**, **Visual Mode** (`Option B v3` / `Option E: Vertical AI Drama 9:16` / `Option A` / `Option C`), **`styleMode`**, **Video Generator & Motion Mode** (`flow-veo-lite-free` / `flow-veo-std` / `flow-omni-3-15s` / `gemini-video-10s` / `hybrid-i2v`), **Audio Mode** (`native-video-speech` / `multi-voice-gemini-tts-sfx` / `voxcpm2-narrator`), `16:9` / `9:16` | **HARD GATE:** Check copyright & warn if copyrighted. Confirm Visual Mode, `styleMode`, Video Generator (Flow vs Gemini), Audio Mode, and Episode Split before generating assets. |
| **0.5. Script** *(if no audio)* | `script/<story>_script.txt` or batch-verified `chunks/chXX.txt` (`faithful-longform-script`) | For narrated stories: 5–10s Micro-Hook (`<= 160` Thai chars) + `~775` chars/min. For **Vertical AI Drama (`ai-drama-shots`)**: lock full 10-EP outline first, then write **1 EP per batch** via `faithful-longform-script` (duration-matched Thai speech budget, 1 speaker/shot, max 1–2 chars/frame) BEFORE generating videos. |
| **1. Audio & Text** | `audio/chunks/partXX.m4a` (+ optional 10-mood BGM / SFX) + `transcripts/parts_compact/partXX.txt` | **Voice-First Gate** (skip separate TTS when using `native-video-speech` in Option E; for multi-voice Gemini TTS + SFX, author `epXX_tts_sfx_cue.json`). |
| **2. Assets & Art** | Full-Story `character-bible.json` ➔ Phase 1 `characters/<storyCode>_<char>_<stage>.png` (3-view Casting Sheets) ➔ Phase 2/3 Keyframes & Videos | **HARD STOP — Gate 1 (Human Character Approval Gate):** Present ALL Phase 1 character sheets side-by-side and wait for approval before any scene keyframes or video clips. |
| **3. Pilot Gate** | `build/part01` or `EP.1` pilot clips | **HARD STOP:** Complete & verify `part01` / opening shots of `EP.1` first; wait for approval before scaling. |
| **4. Author JSON / Chaining** | `data/part01..NN.json` or chained `9:16` clips (`Fresh KF` + `Last-Frame Chain`) | Snap internal cuts strictly to transcript cues (HD-2D) or re-anchor with Fresh Keyframe every 2–3 chained clips (Vertical AI Drama). |
| **5. Build & QA** | `build/part01..NN/` + `qa-series.mjs` | Zero-Chrome QA (`0 error(s)`). |
| **6. Render & Mix** | `renders/partXX.mp4` + `renders/full_story.mp4` / `renders/final_videos/` | RunPod `runpod-runner.mjs` or FFmpeg concat + `-14 LUFS` loudnorm & `-26 LUFS` BGM ducking. |
| **7. Publish Pack** | `YOUTUBE_METADATA.md` / Facebook copy + User-Selected Thumbnails + Companion Shorts | Titles `<= 95` UTF-16 chars; separate YouTube (with timestamps) vs Facebook (ZERO timestamps); update Roadmap. |

---

## Step 0: Story Intake & Visual Mode Hard Gate

Before creating any art, rigs, or queues, confirm:
1. **Story, Copyright & Format:** Check copyright status (global US 70-year post-mortem / pre-1931; Original Fiction is 100% safe). For long series (`>= 45 min`), confirm `publishingFormat` (`single-full`, `multi-ep`, `multi-ep-plus-omnibus`, **`fb-vertical-8-10m`**, or `custom`).
2. **Visual & Video Mode Hard Gate (MUST ASK FIRST):**
   1. **Option B v3 — Full-Frame Flow Cinema (`16:9` Long-Form Narrated):** `engine-hd2d/` + `scripts/flow-runner.mjs`.
   2. **Option E — Vertical `9:16` Full-Video AI Drama Series (`ai-drama-vertical` — Facebook Watch/Reels 8–10 min/EP):** Pure full-video live-action (`photorealistic-cinema`), 3-view Phase 1 Actor Casting Sheets, variable-duration clips (**Google Flow Veo 3.1 `4–8s`**, **Flow Omni 1.2 Flash `3–15s`**, OR **Gemini native `10s`**), Fresh Keyframe ➔ Last-Frame / Video Extension Chaining (`16–30s+` drama holds), **Max 1–2 Characters/Frame**, **1 Speaker/Shot**, supporting either **Native Video Speech** (zero separate TTS) or **Multi-Voice Gemini TTS + SFX**. Load `references/ai-drama-vertical-video.md`.
   3. **Option A — Pure 2D SVG Code v2.2 [Zero AI Images Backup]**
   4. **Option C — True Hybrid 80/20** / **Option D — Full 3D Cinema**
3. **Art Style Lock (`styleMode`):** Lock ONE whole-story style (`photorealistic-cinema`, `2d-theatrical-anime`, `thai-mural-painterly`, `storybook-gouache`, `dark-ink-noir`, `3d-stylized`).
4. **Thumbnail Style (`thumbnailStyle`):** `thai-headline`, `global-zero-text`, `clean-art`, `dual-pack`, or `custom`.

*(For Steps 0.5–7 detailed commands, RunPod GPU rendering, 10-Mood Google Drive BGM Library `19I3fPNVphHTx2eKJnGjkEdMI-fRiemHD`, Multi-EP `concat-episodes.ps1`, and Shorts funnel, follow `references/flow-hd2d-v3.md`, `references/bgm-master-library.md`, and `references/ai-drama-vertical-video.md`.)*
