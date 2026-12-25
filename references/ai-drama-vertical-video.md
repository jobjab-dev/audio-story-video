# Vertical AI Drama Production Guide (`9:16` Full-Video Series — Google Flow & Gemini)

> **Progressive Disclosure Reference:** Load this guide when producing **Vertical `9:16` Full-Video AI Drama Series** (e.g., 1–2 hour melodrama / family / revenge series split into 8–10 min Facebook Watch/Reels episodes) using **Google Flow** (Veo 3.1 `4s/6s/8s` or Omni 1.2 Flash `3–15s`) OR **Gemini native video tools** (`10s` + extension).

---

## 1. Core Architecture: Script-First ➔ Face Lock ➔ Keyframe ➔ Last-Frame Chaining

1. **Full-Story Outline First (`10–12 EPs × 8–10 min`):**
   - Lock the entire 1–2 hour story arc, episode-by-episode cliffhangers, and recurring cast BEFORE generating any images or videos.
   - Always check copyright (prefer **100% Original Fiction** for Facebook/YouTube monetization safety).
2. **Batch Script Lock (`faithful-longform-script` Mode B: `ai-drama-shots`):**
   - NEVER improvise dialogue directly inside video prompts without a locked episode script (causes repetitive lines and plot drift).
   - Write scripts **1 Episode per Batch** using `MANIFEST.md`, `RUNNING_STATE.md`, `GLOSSARY.md`, and `STYLE_RULES_AI_DRAMA.md`, verified with `check-compression.mjs` (`exit 0`).
3. **Phase 1 Actor Casting & Wardrobe Lock (`photorealistic-cinema`, `2:3`):**
   - Generate a **3-view studio casting sheet** (front, 3/4, side profile on neutral warm grey backdrop) for EVERY recurring character.
   - Lock exact age, skin tone, wrinkles, moles/scars, hairstyle, jewelry, and wardrobe.
   - **MANDATORY Gate 1 (Human Approval):** Present all Phase 1 casting sheets side-by-side and wait for user approval before generating any `9:16` scene keyframes.

---

## 2. Non-Negotiable Production Laws (Prevent AI Voice-Swap & Mid-Sentence Cutoff)

### Law A — Max 1–2 Characters Per Frame & 1 Primary Speaker Per Shot
- **NEVER stage 3+ speaking characters in a single AI video frame.** Video models with native speech frequently swap voices or attribute mid-sentence dialogue to the wrong character when 3+ faces appear together.
- **Use Shot / Reverse-Shot Framing (Thai Lakorn Style):**
  - **1-Person Dramatic Close-Up:** Ideal for monologues, sharp comebacks, tears, sneers, and cliffhangers (`100%` lip-sync accuracy, maximum mobile `9:16` impact).
  - **2-Person Over-the-Shoulder / Two-Shot:** Designate **1 primary speaker** while the second character stays explicitly silent (reacting via micro-expressions, nodding, flinching, or smirking).

### Law B — Variable Shot Duration & AI Speech Budget (NOT Fixed to 10s!)
Size each clip dynamically to fit the emotional beat and target video generator (**Google Flow Veo 3.1 `4s/6s/8s`**, **Google Flow Omni 1.2 Flash `3–15s`**, or **Gemini native `10s`**). Always subtract `2–3s` for physical action/breath + `1s` reaction hold when budgeting spoken Thai dialogue:

| Target Clip Duration | Supported Generators | Real Speaking Window | Safe Thai Speech Budget | Best Used For |
|---|---|---|---|---|
| **`4–6s`** | Flow Veo 3.1 / Omni 1.2 Flash | ~2.5–3.5s | `15–28` Thai chars (1 sharp punch) | Shock reactions, quick comebacks, cuts |
| **`8s`** | Flow Veo 3.1 Lite / Standard | ~5.0–5.5s | `25–42` Thai chars (1–2 short lines) | Standard back-and-forth dialogue |
| **`10s`** | Gemini Video Tool / Omni 10s | ~6.5–7.0s | `35–55` Thai chars (1–2 sentences) | Emotional confrontations, key reveals |
| **`12–15s`** | Flow Omni 1.2 Flash (`durationSec: 12..15`) | ~8.5–11.5s | `50–80` Thai chars (2–3 sentences) | Uninterrupted monologues & peak drama |
| **`16–30s+` (Chained)** | Flow Last-Frame Chain / Gemini `video_references` | Multi-clip | Split across 2–3 chained beats | Extended tears, standoffs, rain expulsion, cliffhangers |

### Law C — Keyframe ➔ Last-Frame Chaining & Re-Anchor Rule (Flow + Gemini)
- **Fresh Keyframe (`9:16`):** Generate a fresh `9:16` keyframe anchored to Phase 1 Casting Sheet reference(s) whenever:
  1. Changing camera angle (Shot ➔ Reverse-Shot),
  2. Entering a new location or time of day, or
  3. Introducing a different character.
- **Last-Frame Chaining (Extended Drama Holds):**
  - **Google Flow (`flow-runner.mjs` / Flow UI):** Extract the final frame of the previous clip via FFmpeg and feed it as `startFrame` (optionally paired with Phase 1 character reference in `ingredients_to_video` / Omni):
    ```bash
    ffmpeg -sseof -0.05 -i renders/clips/ep01_s01.mp4 -frames:v 1 -q:v 2 assets/keyframes/ep01_s02_from_last.jpg
    ```
  - **Gemini Cloud Mode:** Pass the previous clip's reference ID in `video_references` to extend seamlessly (`10s -> 20s -> 30s`) while preserving exact face, voice, lighting, and set continuity.
  - **Re-Anchor Rule:** Chain at most **2–3 consecutive clips** before cutting to a Fresh Phase-1-Locked Keyframe to prevent cumulative face or texture drift.

### Law D — Policy-Safe Raw Drama Framing (Avoid Video Safety Blocks)
- Keep raw emotional intensity, biting sarcasm, betrayal, and cathartic revenge intact, **without** triggering video-model safety filters:
  - Always state explicit **adult ages** (`68-year-old Thai grandmother`, `35-year-old woman`, `38-year-old man`) in prompts so models never misclassify characters.
  - Avoid graphic weapon-stabbing, blood splatter, or extreme physical-assault prompts; instead stage high-impact Thai lakorn beats (slamming bowls, sweeping dishes off tables, fake dramatic falls, shouting standoffs, locking iron gates in rain, public exposure, and cold legal/financial payback).

---

### Law E — Continuous 20–30s Scene-Block Chaining (Anti-Choppy Cut Law)
- **NEVER cut to a Fresh Keyframe every single 8–10s shot.** Cutting back and forth on every single clip makes AI drama feel disjointed and choppy.
- **Structure every episode into `20–30s` Continuous Scene Blocks (2–3 Chained Clips per Camera Setup):**
  - Keep the **same 1–2 characters** in one continuous camera setup for **2–3 consecutive clips** using **Last-Frame Chaining** (FFmpeg `startFrame` in Google Flow OR `video_references` extension in Gemini) so emotional momentum builds smoothly without jarring cuts.
  - Example pacing: `Block 1 (20–30s: Grandma + Pim at table)` ➔ `Block 2 (20s: Pim + Somsri bowl crash & fake fall)` ➔ `Block 3 (20s: Keng + Pim confrontation)` ➔ `Block 4 (30s: Keng + Grandma iron gate expulsion in rain)`.
  - Cut to a **Fresh Phase-1-Locked Keyframe** ONLY when moving to a new Scene Block (new character pair, new location/reverse angle, or after max 3 chained clips to re-anchor facial fidelity).

---

---

## 2B. Film Director & Blocking Craft (หลักผู้กำกับหนังมืออาชีพสำหรับละคร AI)

Apply real live-action film directing & editing grammar so episodes play like broadcast cinema instead of disconnected talking-head AI clips:

1. **Action-with-Target Blocking Law (ห้ามวิ่ง/ก้มเข้าหาความว่างเปล่านอกเฟรม):**
   - Whenever Character A rushes to help, confront, grab, or hand an object to Character B, **stage BOTH Character B (target in foreground) AND Character A (entering midground/background) inside the SAME keyframe** using foreground-to-background depth.
   - **FORBIDDEN:** Staging an actor kneeling or reaching toward an empty off-camera floor — AI loses spatial context and makes the actor look like they are picking up random objects off the ground.
2. **Cut on Action & Trim-the-Fat Editing Law (ตัดตามบริบท ไม่จำเป็นต้องใช้เต็ม 10 วิ):**
   - **Never force a full 8s or 10s clip onto the timeline** if the dramatic beat ends at 4–6s or the tail starts drifting/wandering.
   - Always trim dead air at the head/tail and **cut on physical action** (cut right as a door slams, right as hands catch someone, or 0.4–0.6s after the final emotional syllable lands). Keep full 10s/20s/30s holds **only** when every second carries genuine tension or acting.
3. **180-Degree Eyeline & Spatial Continuity Law:**
   - Lock a consistent floor plan per scene (e.g., Kitchen: Grandma Jan = Screen Left, Pim = Screen Right, Doorway = Center-Back) so every Shot / Reverse-Shot eyeline matches seamlessly.
4. **Action–Reaction Rhythm (ไม่ให้มีแต่ฉากยืนพูดทุกช็อต):**
   - Balance **70–80% Dialogue Beats** with **20–30% Pure Action / Silent Reaction Beats** (`2–5s` trimmed clips: bursting through doors, knocking over bowls, trembling hands clenching in rain, stunned silence) so the story breathes like a real movie.

---

## 3. Audio Architecture (Native Video Speech vs. Multi-Voice Gemini TTS + SFX)

### Option 1: Native Video Speech (Fastest — Zero Separate TTS Needed)
- Works on both **Google Flow (Veo 3.1 / Omni with audio)** and **Gemini native video tool**:
  - Embed exact Thai dialogue verbatim inside the English cinematography prompt (e.g., `ONLY the 68-year-old grandmother speaks in Thai with a trembling elderly voice: "..."`).
  - Explicitly describe ambient sound (`heavy monsoon rain, distant thunder, clinking spoon, warm quiet room`) so SFX is baked natively.
  - Post-process concatenated episodes with FFmpeg `-af loudnorm=I=-14:TP=-1.5:LRA=11` + subtle BGM ducked to `-26 LUFS`.

### Option 2: Multi-Voice Gemini TTS + SFX Cue Layer (For Muted Video Clips / Fine Audio Control)
- When rendering muted Flow clips (e.g., `all-i2v-free` Veo 3.1 Lite) or when needing studio-exact voice locking across a 2-hour series, pair `chunks/chXX.txt` with a per-line `epXX_tts_sfx_cue.json` mapping characters to distinct **Gemini 2.5 Flash/Pro TTS** voices + `style_prompt`:
  - Narrator: `Charon` / `Orus` (raw, gravelly storyteller)
  - Elderly Female Lead: `Gacrux` / `Sulafat`
  - Sharp Female Antagonist: `Aoede` / `Kore`
  - Older Female Antagonist: `Despina`
  - Harsh Male Lead: `Fenrir`
  - Sincere Young Female: `Leda` / `Zephyr`
- Mix timestamped SFX cues (`sfx_rain_heavy_loop`, `sfx_thunder_crack`, `sfx_bowl_slam_table`, `sfx_ceramic_shatter`, `sfx_gate_slam_iron`, `sfx_heartbeat_tense`) + BGM (`-26 LUFS` sidechain-ducked) via FFmpeg `-filter_complex` before final muxing.
