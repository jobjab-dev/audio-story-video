# HD-2D v3 Multi-Pose & Google Flow 0-Token Batch Pipeline

> **Progressive Disclosure Reference:** Load this guide during **Step 2 (Asset Queue & Ingest)** and **Step 4 (Authoring `data/partXX.json`)** whenever using **Option B v3 (HD-2D Multi-Pose + Google Flow 0-Token Batch)**.

---

## 1. Architecture: Brain vs. Hands vs. Renderer

| Role | Component | Responsibility |
|---|---|---|
| **Brain** | Antigravity Agent | Reads transcripts (`transcripts/parts_compact/partXX.txt`), authors `flow-queue.json`, invokes `ingest-flow.mjs`, writes compact `data/partXX.json`, runs 0-Chrome `qa-series.mjs`. |
| **Hands (0 AI Token)** | `scripts/flow-runner.mjs` + `scripts/flow-selectors.json` | Connects to the user's logged-in Chrome via CDP (`--remote-debugging-port=9222`), runs `flow-queue.json` (1 tab, 0 tokens) in `--speed normal` (`conc=2`, `10–22s`, `120–180s` rest/15) or `--speed fast` (`conc=4`, `4–8s`, `45–60s` rest/30, auto-throttling to `normal` on `UNUSUAL_ACTIVITY`), saving directly into `assets/raw_flow/`. |
| **Ingest** | `scripts/ingest-flow.mjs` | Dual Chroma-Key (`#00FF00` / `#FF00FF`) + despill via `sharp` (optional `_grid.png` slicing & `--use-rembg` fallback), Bottom-Center Feet-Baseline normalization, `manifest.json` update, and `qa_assets_sheet.html`. |
| **Renderer** | `engine-hd2d/` + `scripts/render-all.ps1` + `scripts/splice-cutscenes.mjs` | Renders base HD-2D stage at `1920x1080 @ 60fps` (zero `<video>` tags in Chromium), then overlays muted `1920x1080 @ 60fps` Flow MP4 cutscenes via FFmpeg with `0.75x–1.15x` speed clamping and Alpha Fade (`format=yuva420p` + `fade=alpha=1:d=0.25`) for **zero audio drift**. |

---

## 2. 3-Phase Reference Pipeline (`flow-queue.json`)

> **Style-First Hard Rule:** Before authoring `flow-queue.json` or running `flow-runner.mjs`, **always ask the user and lock ONE whole-story visual art style (`styleMode`)** (`2d-theatrical-anime`, `thai-mural-painterly`, `storybook-gouache`, `dark-ink-noir`, **`photorealistic-cinema` (live-action 35mm feature film)**, or `3d-stylized`) in `project-intake.json`, `character-bible.json`, and every `flow-queue*.json` so Phase 1–3 never mix styles or waste credits.

### 2.0 Full-Story Character Lifecycle Audit & Cross-Project Unique Registry (`character-bible.json` + `characters/`)

**NEVER design characters from `part01.txt` alone!** Long stories span years or decades (`child` -> `novice`/`teen` -> `adult` -> `elder`, or magical disguises). Before generating ANY Phase 1 master or ANY scene:

1. **Full-Story Audit First:** Read **ALL** transcripts (`transcripts/parts_compact/part01.txt` .. `partNN.txt`, or the complete script) end-to-end to list every recurring character and every age/form transition.
2. **Globally Unique Cross-Project Filenames (`<= 22`-char stem):**
   - Because `--project-per-part` opens a fresh Flow project per Part, save every approved turnaround master in **`stories/<slug>/characters/<storyCode>_<char>_<stage>.png`** (e.g., `sri_hero_child.png`, `sri_hero_novice.png`, `sri_hero_adult.png`, `sri_king_jetsada.png`).
   - Keep every filename stem **`<= 22` characters** and ensure **no two characters share the same first 16 characters** (prevents Flow's asset-picker `...` ellipsis truncation collisions and allows optional pinning under the exact unique name in Flow's `ตัวละคร` / Characters library across projects).
3. **Age-Up Generation Law (Prevent Frozen-Child Bug):**
   - **NEVER attach a `child` turnaround sheet as the sole direct image reference when generating a `teen`, `adult`, or `elder` master** — Google Flow will freeze the character at child body proportions and child hairstyles (e.g. topknot `จุก`).
   - Instead, generate each older age stage cleanly with explicit **adult/elder anatomy** (`tall 7-head adult proportions, broad shoulders, mature angular jawline, adult hairstyle`) plus explicit **forbidden child traits** (`NO child topknot, NO child anklet, NO toddler proportions`), matching only the story's **art style** and facial heritage notes.
   - Inspect **ALL age stages side-by-side** in `qa_phase1_masters.html` at the Human Character Approval Gate before generating any Part 01..NN scene.
4. **Declare `stories/<slug>/character-bible.json`** (automatically enforced by `qa-series.mjs --check-flow` — wrong age-stage references in any Part fail QA immediately before Flow runs!):

```json
{
  "storyCode": "sri",
  "characters": [
    {
      "id": "sri_hero_child",
      "baseCharacter": "srithanonchai",
      "ageStage": "child",
      "file": "characters/sri_hero_child.png",
      "activeParts": [1, 2],
      "anatomyGuard": "7-9yo boy, short 5-head body, topknot bun (จุก), gold anklet"
    },
    {
      "id": "sri_hero_novice",
      "baseCharacter": "srithanonchai",
      "ageStage": "novice",
      "file": "characters/sri_hero_novice.png",
      "activeParts": [2],
      "anatomyGuard": "10-13yo Buddhist novice, shaved head, saffron robes"
    },
    {
      "id": "sri_hero_adult",
      "baseCharacter": "srithanonchai",
      "ageStage": "adult",
      "file": "characters/sri_hero_adult.png",
      "activeParts": [2, 3, 4, 5, 6, 7, 8, 9],
      "anatomyGuard": "18-25yo young man, tall 7-head adult proportions, mature jawline, Ayutthaya Mahatthai haircut, NO child topknot, NO child anklet"
    }
  ]
}
```

### 2.0B Multi-Genre Visual Craft & Cinematography Law (0 Extra Credits)

1. **Genre-Neutral Art Style + Matching GPU `grade` Preset:** Lock ONE whole-story art style (`styleMode`) at Step 0 (`2d-theatrical-anime`, `thai-mural-painterly`, `storybook-gouache`, `dark-ink-noir`, **`photorealistic-cinema`**, `3d-stylized`) and pair it with a matching RunPod/Colab GPU `grade` (`cinema-default`, `anime-vibrant`, `noir-dark`, `storybook-warm`, `historical-film`, `scifi-cool`).
2. **Location Bible & Anti-Repetition Location-Ref Cap (`stories/<slug>/locations/<storyCode>_loc_<place>.png`):** Generate 2–4 master 16:9 sheets ONLY for major real physical places, and attach `locations/<loc>.png` **ONLY on 1–2 Wide Establishing Shots per place** (`<= 15%` per single location ref, `<= 30%` of total stills — strictly enforced by `qa-series.mjs --check-flow`). **NEVER** attach `locations/*.png` to Close-ups, Medium character drama shots, Reverse/Over-the-Shoulder shots, Outdoor scenes, different decades/eras, or **Abstract Concept Cutaways** (never create a physical room master for abstract science/fantasy concepts — Nano Banana treats attached location images as rigid inpainting bases and clones identical room geometry/balconies across shots). For character drama shots, attach **ONLY `characters/*.png`** (max **3** ref chips per still, Google Flow hard limit) so Flow locks face/costume/style while generating 100% fresh backgrounds and angles. For pure concept, macro, deep-space, or non-character shots, use **`mode: "image"`, `references: []`** with explicit shot scale & camera angle (`extreme macro`, `top-down`, `deep cosmic void`, `dramatic low-angle`, `overhead`, era-authentic labs).
3. **Mandatory Shot Scale Variety (No Flat Lineup Staging):** Vary framing across every part: **`30%` Intimate Emotional Close-Ups** (eyes & expression), **`30%` Over-the-Shoulder / Foreground Framing** (blurred pillars, foliage, or shoulders in foreground to maximize 2.5D depth!), **`20%` Dramatic Low/High Angles**, and **`20%` Wide Establishing Vistas**.
4. **Directional Rim Lighting in Every Prompt:** Specify directional backlighting / rim light (`golden rim lighting`, `cool moonlight rim`, `volumetric sunbeams`, `atmospheric foreground bokeh`) in every Flow still prompt.
5. **Veo Slot Sizing (`6.5–10.5s`):** Size `videoCutscene` slots to `6.5–10.5s` so 8s Veo clips fit cleanly within `[0.75x–1.15x]` speed clamp without long frozen tails (and Colab GPU applies `unsharp=3:3:0.45` + 2.5D tail parallax automatically).
6. **Supported GPU Cinema Compositor Fields in `data/partXX.json`:**
   - `light`: `day`, `warm`, `sunset`, `golden`, `night`, `storm`, `cold`, `noir`, `mystic`
   - `particles`: `motes`, `embers`, `fireflies`, `petals`, `snow`, `rain`, `mist`
   - `grade` (part-level or scene-level): `cinema-default`, `anime-vibrant`, `noir-dark`, `storybook-warm`, `historical-film`, `scifi-cool`

### 2.0C Photorealistic Live-Action Cinema Mode (`photorealistic-cinema` — Whole-Story Lock)

When the user selects **`photorealistic-cinema` (สไตล์สมจริงแบบภาพยนตร์คนแสดง)** at Step 0, **100% of the entire story** — Phase 1 actor casting & wardrobe sheets, Phase 1 location set-design stills, every Phase 3 `16:9` scene (`part01..partNN`), `9:16` Shorts, Thumbnail, and video prompts — MUST stay strictly inside live-action 35mm cinema photography (visual benchmark: [`examples/photorealistic-cinema-ref.jpg`](examples/photorealistic-cinema-ref.jpg)).

1. **Mandatory Whole-Story Declaration:** Set `"styleMode": "photorealistic-cinema"` in:
   - `stories/<slug>/project-intake.json`
   - `stories/<slug>/character-bible.json`
   - Top-level of **every** `stories/<slug>/flow-queue*.json`
2. **Phase 1 Actor Casting & Wardrobe Sheet (`characters/<storyCode>_<char>_<stage>.png`):**
   - Generate as **real live-action film wardrobe & casting studio photography** (full-body front, 3/4, side, back on a neutral grey/warm studio backdrop, real flesh-and-blood actor with authentic natural skin pores, realistic anatomy, real hair strands, genuine handwoven historical fabrics & metal reflections, shot on 85mm cinema prime lens in soft film-studio lighting).
   - **FORBIDDEN:** drawn turnaround lines, anime/manga eyes, cel-shading, painterly brushstrokes, or 3D CGI plastic skin.
3. **Phase 1 Location Set-Design Master (`locations/<storyCode>_loc_<place>.png`):**
   - Generate as a **real live-action feature-film location scouting / production-set photograph** (authentic carved lacquered teak, real stone floor reflections, practical hanging brass/glass lanterns, volumetric natural sunlight through tall windows cutting through subtle incense smoke haze, authentic period murals ONLY as physical background plaster architecture — **ZERO people**, **ZERO illustration/painting brushstrokes**).
4. **Canonical Phase 3 Live-Action Prompt Bible (Prepend to EVERY Scene Prompt Across Parts `01..NN`):**
   ```text
   Full-bleed edge-to-edge 35mm live-action feature film still captured on ARRI Alexa with anamorphic cinema lens, ultra-photorealistic period cinema photography, real human actors with authentic natural skin texture and realistic proportions, genuine handwoven historical fabrics and metallic reflections, practical warm tungsten lanterns and volumetric natural sunlight cutting through subtle atmospheric incense haze, real-world architectural set design, shallow cinematic depth of field, organic 35mm film grain, rich theatrical contrast, strictly live-action photography — NOT anime, NOT cartoon, NOT 2D illustration, NOT oil painting, NOT watercolor, NOT cel-shaded, NOT 3D CGI render, no borders, no split panels, no text, no labels, no watermark.
   ```
5. **Video Cutscenes & RunPod GPU `grade` Pairing:**
   - Video prompts (if enabled) MUST describe live-action cinematography (`slow cinema dolly-in`, `natural actor micro-expressions`, `authentic silk & drifting practical lantern smoke`) — NEVER `"2D anime motion"` or `"painterly motion"`.
   - Pair `data/partXX.json` ONLY with `grade`: **`cinema-default`**, **`historical-film`**, or **`noir-dark`** (NEVER `anime-vibrant`).
6. **Automatic Pipeline Enforcement:**
   - `scripts/flow-runner.mjs` detects `styleMode: "photorealistic-cinema"` (and live-action prompt anchors) in `cleanDirectPrompt()` so it **never** prepends `"anime film frame"` or `"cinematic illustration frame"`.
   - `scripts/qa-series.mjs --check-flow` hard-fails with `[flow:style-drift]` if any job affirmatively contains anime/illustration/painting/brushwork/CGI terms, and `[flow:style-missing-lock]` if any job omits a photorealistic/live-action photography anchor.

### 2.0D Per-Shot Prompt & Chapter-Boundary Reference Law (Anti-Bulk-Template)

Audio chunks (`audio/chunks/part01..partNN.m4a`) are sliced strictly every `300s` regardless of chapter or topic transitions. A single 5-minute part often starts at the tail end of Chapter A (Character A) and switches mid-part to Chapter B (Character B). To prevent character/context drift and garbled prompts:

1. **Per-Shot Transcript Grounding (NEVER Bulk-Assign Per Part):**
   - **FORBIDDEN:** Assigning a single lead character (`references[]`) or a single boilerplate `Scene context:` string across all shots of a 5-minute part via a part-level loop or dictionary.
   - **REQUIRED:** Inspect the exact `start-end|text` lines inside `transcripts/parts_compact/partXX.txt` for **each individual shot window**. Attach `references[]` strictly matching the named character(s) physically acting in that specific shot (max 3 refs), and use `mode: "image", references: []` for pure concept, diagram, macro object, or non-character shots.
2. **100% English Bespoke Visual Action Prompts (ZERO Thai Snippet Leakage):**
   - **FORBIDDEN:** Pasting raw or truncated Thai narration text (e.g., `Narrative moment: ...`, partial Thai clauses) into `flow-queue.json` prompts, or repeating an identical `Scene context:` string across shots of a part. Image models do not reliably interpret cut-off Thai prose and may hallucinate garbled Thai text into the frame.
   - **REQUIRED:** Author a concise, concrete **100% English** visual staging description per shot: (a) who is on screen (matching `references[]`), (b) exact physical action & facial expression, (c) key era-accurate prop/object, (d) camera angle & shot scale, (e) period-accurate environment, and (f) directional rim lighting.
3. **Valid `kind` Enum Lock (`bgs`, Never `locations`):**
   - `scripts/flow-runner.mjs` strictly validates `kind` against `VALID_KINDS = ["master_char", "char_poses", "bgs", "inserts", "cutscenes"]`.
   - Phase 1 location masters (`locations/<storyCode>_loc_<place>.png`) MUST declare `"kind": "bgs"` (never `"locations"`).
4. **Pre-Run Queue Hygiene Audit (Mandatory Before Handing Off to `flow-runner.mjs`):**
   - Before delivering `flow-queue.json` to the user or running Phase 3, verify programmatically that:
     - **0 prompts** contain Thai Unicode characters (`[\u0E00-\u0E7F]`).
     - **0 jobs** use an invalid `kind` outside `master_char | char_poses | bgs | inserts | cutscenes`.
     - **0 parts** repeat an identical boilerplate `Scene context:` across all shots in that part, and chapter-boundary shots (`s01`–`s03` and transition beats) match their exact transcript lines.

To guarantee **100% character face and costume consistency** across a 1–4 hour story, always run generation in 3 phases with a mandatory human gate after Phase 1:

1. **Phase 1 (`master_char`):**
   - Generate **1 master character portrait** per named lead character (full body, neutral front-3/4 standing pose, consistent art style bible).
   - **HARD STOP — Human Character Approval Gate:** Wait for the user to approve all Phase 1 master portraits in `assets/raw_flow/master_char/`. For any rejected portrait, user deletes the file and runs `--phase 1 --resume` (Delete-to-Retry).
2. **Phase 2 (`char_poses`):**
   - Attach each character's approved Phase 1 Turnaround Master as **Reference / Ingredients** in Google Flow AND embed the character's visual description directly in every pose prompt (double-lock against reference drift).
   - **MANDATORY — 1 Full-Resolution Image (`1067×1600`) Per Pose/Angle (NEVER Grid Sheets):** Never pack multiple character poses into a single `_grid.png` sheet (cell crops lose facial/costume detail). Use `flow-runner.mjs --fast` (`4–8s` jitter, `45s` rest every 25 jobs) for 2× faster 0-credit still batches while keeping full detail on every pose + `side` profile + `back` over-the-shoulder angle.
   - Generate **1 pose per image** on a **Solid Flat Chroma-Key Background**:
     - **Default (`#00FF00` Solid Chroma Green):** Use for characters with zero green on clothes, skin, or accessories.
     - **Green-Clad Characters (`#FF00FF` Solid Chroma Magenta):** Whenever a character wears green clothing (e.g., green sabai, green chongkraben, emerald robe, foliage crown), set `"chromaBg": "#FF00FF"` and prompt a solid flat `#FF00FF` magenta background so `ingest-flow.mjs` keys and despills magenta cleanly without eating green garments.
   - **Required Core Poses:**
     - **Main Leads (6 poses):** `idle`, `talk`, `action`, `kneel`, `react`, `fallen`
     - **Minor Extras (2 poses):** `idle`, `react`
     - **Context-Specific Poses:** Add only poses explicitly narrated in the script (e.g., `ride_horse`, `sneak_grab`, `wai_plead`).
3. **Phase 3 (`bgs` + `inserts` + `cutscenes`):**
   - `bgs`: 16:9 painterly backdrops (`assets/raw_flow/bgs/<id>.jpg`) using the story's Style Reference.
   - `inserts`: 16:9 close-up prop insert shots (`assets/raw_flow/inserts/<id>.jpg`) for key objects spotlighted in narration.
   - `cutscenes`: 16:9 MP4 video cutscenes (`assets/raw_flow/cutscenes/<id>.mp4`).

---

## 3. Tool & Model Tier Routing Rules (Enforced by `flow-runner.mjs` & `qa-series.mjs`)

1. **Still Images (`master_char`, `char_poses`, `bgs`, `inserts`):**
   - Use `mode: "image"` (Phase 1) or `mode: "image_with_ref"` (Phase 2 & 3) attaching Style/Character Reference to lock one cohesive illustration style.
2. **Video Cutscenes (`cutscenes`):**
   - **MANDATORY:** `mode` MUST be `"image_to_video"` or `"ingredients_to_video"`, with non-empty `references[]` (approved master character + backdrop) or `startFrame` (still keyframe first, then video prompt specifying camera, subject motion, environment, and constraints).
   - **FORBIDDEN:** Bare `text_to_video` without image references — `flow-runner.mjs` and `qa-series.mjs --check-flow` hard-reject it to prevent character face drift.
3. **Model Tier Routing (`tier`):**
   - `"tier": "lite_low_priority"` (**`Veo 3.1 - Lite [Lower Priority]`**, **`0 credits/clip`** on Ultra 20x / family plan managers, 4s/6s/8s at `720p`): Flagship **0-Credit Full-Video `all-i2v-free`** tier. `flow-runner.mjs` hard-locks `Veo 3.1 - Lite [Lower Priority]` in the model picker (refusing to fall back to paid standard priority) and uses an 8-minute queue timeout (`480s`) with `vidConc=1` safe pacing.
     - **Restrained Calm-Motion Prompt Law (NO Heavy CG):** Always animate from a locked Phase 3 `startFrame` keyframe (`mode: "image_to_video"`) using **simple, low-complexity motion only** — gentle breathing, blinking, slow head turn, subtle hand/prop movement, soft drifting dust/wind/candlelight, slow camera push-in or pan. **STRICTLY FORBIDDEN:** heavy CGI/explosions, complex fluid/cloth physics, fast multi-limb combat, or rapid whip-pans (prevents Lite morphing artifacts).
     - Example `lite_low_priority` queue job:
       ```json
       {
         "id": "p01_s01_vid",
         "phase": 3,
         "kind": "cutscenes",
         "mode": "image_to_video",
         "tier": "lite_low_priority",
         "aspectRatio": "16:9",
         "startFrame": "assets/raw_flow/inserts/p01_s01.jpg",
         "prompt": "Gentle slow camera push-in. The young man blinks softly, takes a quiet breath, and turns his head slightly toward the sunlit window while dust motes drift slowly in warm golden light. Subtle calm motion only, no sudden movement, no heavy effects.",
         "output": "assets/raw_flow/cutscenes/cs-p01-01.mp4"
       }
       ```
   - `"tier": "standard"` (**Veo 3.1 - Lite** standard priority, `5 credits/clip` Ultra / `10 credits/clip` non-Ultra): Faster-queue default for selective action/transition cutscenes (`hybrid-i2v` / paid `all-i2v`).
   - `"tier": "hero"` (**Veo 3.1 Fast / Quality**, `~20 credits/clip`): Reserved for the **Micro-Hook (`0:00–0:10`)** and **2–3 peak climax shots** per film.
   - `"tier": "omni_flash"` (**Omni 1.2 Flash `720p`**, variable **`durationSec: 3..15`**): Flagship **Full-Video `omni-cinema`** mode (works for BOTH `9:16` Reels/Shorts and `16:9` long-form videos) with uncapped credit budget for maximum visual quality & uninterrupted storytelling.
     - **Exact Credit Formula (Enforced in `flow-runner.mjs --dry-run` & `qa-series.mjs --check-flow`):**
       - Seconds **`3–10`**: **`3 credits / second`** (`3s=9`, `4s=12`, `5s=15`, `6s=18`, `7s=21`, `8s=24`, `9s=27`, `10s=30`)
       - Seconds **`11–15`**: **`6 credits / second`** for each second above 10s (`30 + 6 * (sec - 10)` -> `11s=36`, `12s=42`, `13s=48`, `14s=54`, **`15s=60`**)
     - **Context-Matched Duration Sizing:** Match `durationSec` strictly to the narrated beat (`3–5s` punchy hooks/twists, `6–10s` core dialogue/story beats at optimal `3 cr/s`, `11–15s` uninterrupted epic/emotional single takes). Always quote per-scene and total credits for explicit user approval before running Phase 3!
     - Example `omni_flash` queue job:
       ```json
       {
         "id": "p1_s01_omni",
         "phase": 3,
         "kind": "cutscenes",
         "mode": "image_to_video",
         "tier": "omni_flash",
         "durationSec": 12,
         "aspectRatio": "16:9",
         "startFrame": "assets/raw_flow/inserts/p1_s01.jpg",
         "references": ["characters/sri_hero_child.png"],
         "prompt": "Continuous 12-second theatrical cinema shot matching the narrated beat...",
         "output": "assets/raw_flow/cutscenes/cs-p1-01.mp4"
       }
       ```

### Example `flow-queue.json` (v3.0)

```json
{
  "version": "3.0",
  "story": "sample-epic",
  "styleReference": "assets/raw_flow/master_char/char-hero_master.png",
  "jobs": [
    {
      "id": "p1_hero_master",
      "phase": 1,
      "kind": "master_char",
      "charId": "char-hero",
      "age": "adult",
      "mode": "image",
      "aspectRatio": "2:3",
      "prompt": "Full-body 2D stylized Thai folklore storybook character, brave young prince in crimson silk, warm gouache cel-shading, bold charcoal ink outlines, full head-to-bare-feet margins",
      "output": "assets/raw_flow/master_char/char-hero_master.png"
    },
    {
      "id": "p2_hero_kneel",
      "phase": 2,
      "kind": "char_poses",
      "charId": "char-hero",
      "pose": "kneel",
      "heightRatio": 0.65,
      "chromaBg": "#00FF00",
      "mode": "image_with_ref",
      "references": ["assets/raw_flow/master_char/char-hero_master.png"],
      "aspectRatio": "2:3",
      "prompt": "Same character kneeling humbly with hands raised in wai, full body visible, isolated on solid flat #00FF00 bright chroma green background, no shadows on floor",
      "output": "assets/raw_flow/char_poses/char-hero_kneel.png"
    },
    {
      "id": "p2_lady_idle",
      "phase": 2,
      "kind": "char_poses",
      "charId": "char-emerald-lady",
      "pose": "idle",
      "heightRatio": 1.0,
      "chromaBg": "#FF00FF",
      "mode": "image_with_ref",
      "references": ["assets/raw_flow/master_char/char-emerald-lady_master.png"],
      "aspectRatio": "2:3",
      "prompt": "Same character wearing emerald green sabai standing calmly, full body visible, isolated on solid flat #FF00FF bright chroma magenta background, zero pink on clothes",
      "output": "assets/raw_flow/char_poses/char-emerald-lady_idle.png"
    },
    {
      "id": "p3_bg_palace",
      "phase": 3,
      "kind": "bgs",
      "bgId": "palace-hall",
      "mode": "image_with_ref",
      "references": ["assets/raw_flow/master_char/char-hero_master.png"],
      "aspectRatio": "16:9",
      "prompt": "Wide ground-level interior of ancient Thai royal pavilion, open wooden floor foreground, warm lantern light, painterly gouache storybook style, zero characters",
      "output": "assets/raw_flow/bgs/palace-hall.jpg"
    },
    {
      "id": "p3_insert_dagger",
      "phase": 3,
      "kind": "inserts",
      "insertId": "golden-dagger",
      "mode": "image_with_ref",
      "references": ["assets/raw_flow/bgs/palace-hall.jpg"],
      "aspectRatio": "16:9",
      "prompt": "Extreme macro close-up insert shot of ornate ancient golden dagger resting on dark carved teak table, dramatic rim light, painterly storybook style",
      "output": "assets/raw_flow/inserts/golden-dagger.jpg"
    },
    {
      "id": "p3_cs_hook",
      "phase": 3,
      "kind": "cutscenes",
      "cutsceneId": "cs-micro-hook",
      "mode": "ingredients_to_video",
      "tier": "hero",
      "references": [
        "assets/raw_flow/master_char/char-hero_master.png",
        "assets/raw_flow/bgs/palace-hall.jpg"
      ],
      "aspectRatio": "16:9",
      "prompt": "Slow dramatic push-in camera on the young prince drawing his glowing blade inside the lantern-lit palace hall, swirling embers and silk cape billowing, 2D painterly anime storybook motion, no text, no watermark",
      "output": "assets/raw_flow/cutscenes/cs-micro-hook.mp4"
    }
  ]
}
```

---

## 4. Running the 0-Token Flow Runner & Asset Ingest (Windows PowerShell)

1. **Launch Chrome with CDP enabled (1 dedicated logged-in window, never headless):**
   ```powershell
   & "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="C:\Users\Acer\jobjab\story\.chrome-profile" https://flow.google.com
   ```
   *(Note: Chrome 136+ blocks `--remote-debugging-port` on the default `User Data` directory; using the gitignored `.chrome-profile` persists your Google Flow login cleanly without conflicting with daily Chrome.)*
2. **Verify Google Flow DOM selectors before any batch run (clicks nothing):**
   ```powershell
   node scripts\flow-runner.mjs --test-selectors
   ```
3. **Dry-Run summary & Phase-by-Phase execution:**
   ```powershell
   node scripts\flow-runner.mjs --queue flow-queue.json --phase 1 --dry-run
   node scripts\flow-runner.mjs --queue flow-queue.json --phase 1
   # -> Human Character Approval Gate (delete bad files in assets\raw_flow\master_char\ & run --resume)
   node scripts\flow-runner.mjs --queue flow-queue.json --phase 2 --resume
   node scripts\flow-runner.mjs --queue flow-queue.json --phase 3 --resume
   ```
   - Guardrails built into `flow-runner.mjs`: sequential 1-tab execution, random `15–30s` inter-job jitter, `2–3 min` cooldown every 15 jobs, `flow-state.json` persistence after every job, direct save to `assets/raw_flow/` via CDP `Browser.setDownloadBehavior` + media fallback, and **Hard Pause + Terminal Bell (`\x07`)** on CAPTCHA, Rate Limit, selector failure, or 2 consecutive failures.
4. **Ingest, Chroma-Key, Feet-Baseline Normalization & Visual Review Sheet:**
   ```powershell
   node scripts\ingest-flow.mjs --raw-dir assets\raw_flow --queue flow-queue.json --story <slug> --project-dir .
   ```
   - Optional flags: `--grid 2x2` or `--grid 3x2` (for `_grid.png` sprite sheets), `--use-rembg` (fallback via local `rembg` CLI).
   - Writes `heightRatio` (`idle/talk/action/react: 1.0`, `kneel: 0.65`, `fallen: 0.35`) and default `handAnchor` into `asset-library/manifest.json` with **Bottom-Center Feet-Baseline** locked at `y = 912 / 960` (`baselineY = 0.95`).
   - Generates offline `qa_assets_sheet.html` with dark/light/checkerboard switcher, red baseline guide, and one-click `Remove-Item` copy buttons for 2-minute **Delete-to-Retry**.

---

## 5. Step 4: Context Routing & Studio-Grade Pacing (`data/partXX.json`)

Apply these million-subscriber editing rules when authoring `data/partXX.json`:

1. **Full-Frame Flow Anime Cinema + User-Selected Video Motion Mode (`hybrid-i2v` vs `all-i2v-free` vs `all-i2v` vs `omni-cinema`):**
   - **Recommended Production Mode:** After locking all named characters in Phase 1 (4-view Turnaround Sheets), generate **Full-Frame 16:9 Composed Anime Shots (`inserts/scXX.jpg`, 0 credits unlimited)** with locked character references + visual bibles so characters have real perspective, grounded shadows, eye contact, and natural interactions. Use **`flow-runner.mjs --direct --project-per-part --concurrency 2 --video-concurrency 1`** (Direct Mode: Agent OFF, `x1` output, Thinking `Medium`, UI aspect ratio `16:9`/`9:16` configured automatically, global "Show muted videos" ON, Hard-Assert ref chip verification + reuse-by-filename per project, safe randomized `10–22s` still pacing / `18–32s` video pacing, `2–3 min` cooldown every 15 jobs, and immediate Hard Pause on unusual-activity / 2 consecutive failures!).
   - **Fresh Flow Project Per Part/Short (`--new-project` / `--project-per-part`):** Always start each Part or Short in a fresh Google Flow project so the project grid stays lightweight (~30–40 tiles instead of 300+), avoiding DOM slowdown and bloated asset pickers.
   - **Mandatory Video Motion Mode Choice (Ask User at Step 0 + Quote Credits Before Phase 3 Video Jobs):**
     - **`hybrid-i2v` (Selective Image-to-Video — Default / Credit-Saver):** Opening Micro-Hook (`0:00–0:08`) ALWAYS uses Image-to-Video (`videoCutscene`), plus **2–4 selective Image-to-Video clips per 5-minute part** (`mode: "image_to_video"`, `tier: "standard"` Veo 3.1 Lite, `5 credits/clip`, `~15–25 credits/part`) on peak emotional/magic/action highlights. All remaining scenes animate at 60fps with **smooth one-way 0-Quota GPU 2.5D Depth Parallax + Optical Bokeh DOF** across 9 camera moves (`push-in`, `pull-out`, `pan-left/right`, `tilt-up/down`, `ken-burns-left/right`, `dramatic-zoom`), optional one-way `cam: "reframe"`, particles & glow. Reserve `punch_zoom` / `shake` **strictly** for rare genuine physical impacts (max 1–2 per 5-min part).
     - **`all-i2v-free` (Full-Video 0-Credit Cinema — `Veo 3.1 - Lite [Lower Priority]` on EVERY Scene, Ultra 20x / Plan Managers):** Generate 0-credit Full-Frame `16:9`/`9:16` keyframes for **every scene** first (locking 100% character faces & art style), then run `mode: "image_to_video"`, `tier: "lite_low_priority"` (**0 credits/clip**, 4s/6s/8s 720p) on **every scene** using **Restrained Calm-Motion prompts only** (subtle breathing, blinking, gentle head/hand movement, slow camera push-in/pan, soft ambient dust/wind — ZERO heavy CG, explosions, or fast action). Note: lower queue priority means slower turnaround during peak traffic; run at `vidConc=1`. For 15–20s beats, split into 2×8s clips or alternate with 2.5D parallax holds.
     - **`all-i2v` (Full AI Drama — Standard Priority Veo 3.1 Lite on EVERY Scene):** Same locked-keyframe `image_to_video` workflow using standard-priority `tier: "standard"` (`5 credits/scene` Ultra / `10 cr` non-Ultra) for faster queue turnaround. Always quote total credit count and wait for explicit user approval before running Phase 3 video jobs.
     - **`omni-cinema` (Omni 1.2 Flash 720p Full-Video Cinema — Max Quality / Uncapped Credits, `9:16` Reels OR `16:9` Long-Form):** Pure video on **EVERY scene** using `"tier": "omni_flash"` + integer `"durationSec": 3..15` matched tightly to each narrated beat (zero static fills, zero forced 8s Veo cuts). Supports both `image_to_video` (StartFrame keyframe) and `ingredients_to_video` (locked Character + Location masters). `pack-colab.mjs` streams variable `3–15s` clips seamlessly with `unsharp=3:3:0.45`, Cinema Post-Processing, and 0.000s audio drift. Always quote exact credits (`3–10s = 3 cr/s`, `11–15s = 30 + 6*(s-10) cr`, `15s = 60 cr`) and obtain explicit user approval before running Phase 3!
   - **Shot Density & Flow Daily Quota Presets (User-Selected at Step 0 — NEVER Hardcode, ZERO Duplicate Scene Reuse!):**
     Google Flow enforces a dynamic rolling daily image cap per model/account (especially on 2K multi-reference Nano Banana 3). Always quote estimated total images + expected Flow days at Step 0 and let the user choose. **Never repeat/reuse the same still image across different scenes** — keep motion alive every 4–6s purely through fewer context-anchored shots + camera reframing `beats[]`:

     | Preset | Unique Images / 5-min Part | 45-min Story (9 Parts) | 60-min Story (12 Parts) | How Visual Motion Stays Dynamic Every 4–6s |
     |---|---|---|---|---|
     | **`quota-saver`** *(Recommended for 45–60m+ 1-day runs)* | **8–12** | ~75–110 | ~100–145 | **Zero duplicate scene reuse** — 1 bespoke context-anchored shot per narrative beat (~25–35s hold) + **smooth one-way 0-Quota GPU 2.5D Depth Parallax + Bokeh DOF** and optional one-way `cam: "reframe"` beats (**ZERO periodic `punch_zoom`/`shake` bounce spam**) |
     | **`balanced`** *(Recommended for 15–45m)* | **14–20** | ~130–185 | ~170–240 | Zero duplicate scene reuse — fresh bespoke shot on every major story shift + `beats[]` camera/VFX every 4–6s |
     | **`cinema-max`** *(Short 5–20m or multi-day Flow runs)* | **28–38** | ~260–340 | ~340–450 | Bespoke unique image nearly every 1–2 sentences (plan for 2+ Flow daily quota windows on long films) |
     | **`custom`** | User-defined | User-defined | User-defined | Honor the user's exact target images/part or total image budget |
   - **Narrative-Synced Variable Shot Pacing Law (NEVER Fixed Equal Intervals!):**
     - Never cut on a robotic equal timer (e.g. every 6.5s). Cut strictly at transcript beat/emotion transitions so narration NEVER runs ahead of a stale image:
       - **Fast action / comedic punchlines / plot twists:** `2.5–4.5s` per shot (minimum `2.5s` so it never feels dizzy/chaotic).
       - **Dialogue / story progression:** `4.5–7.5s` per shot, cutting immediately when the narrator shifts to a new subject or event.
       - **Emotional / dream / atmospheric / I2V holds:** `8.0–11.5s` ONLY when narration lingers poetically on a single moment.
   - **Anti-Bounce Camera Law (Studio Cinema Smoothness — ZERO Rubber-Band Zoom Spam):**
     - **NEVER** put `cam: "punch_zoom"` or `cam: "shake"` on a periodic timer (e.g. every 4–5s) or on calm dialogue/narration scenes — repeated zoom in-and-out bounces look comical and amateurish (automatically flagged by `qa-series.mjs` `[camera-bounce]`).
     - Reserve `punch_zoom` and `shake` **strictly** for real physical impacts, thunderclaps, slaps, or shock reveals (**max 1–2 per 5-min part**).
     - For long full-frame `insert` shots (`12–35s`), rely on continuous **one-way 0-Quota GPU 2.5D Depth Parallax + Bokeh DOF** (`push-in`, `pull-out`, `pan`, `tilt`, `ken-burns`) and optional one-way `beats[].cam = "reframe"` (smooth zoom/pan settle with zero bounce-back). Note that `qa-series.mjs` intentionally exempts full-frame `insert` scenes from the `> 6s` static hold warning so artificial timer beats are never needed.
2. **Prop Insert Shot (`insert`):**
   - Whenever narration spotlights a key object (dagger, poison apple, ring, letter, scroll), cut directly to `"insert": "<id>"` with Slow Zoom/Pan.
3. **HD-2D Multi-Pose Stage + 4–6s Visual Beat Law:**
   - Used for dialogue, travel, tension, and world-building.
   - **MANDATORY:** Trigger at least one visual change every **4–6 seconds** (scene cut, camera shot/track change, `swapPose`, or `beats[].macro`). Never leave a static frame longer than 6 seconds (automatically flagged by `qa-series.mjs`).
4. **Compact JSON Contract (ZERO inline GSAP/HTML; ZERO Thai `title`/`chapter` overlays by default for Global YouTube Auto-Dubbing — set `"allowThaiVisualText": true` only if explicitly opted in):**

```json
{
  "engine": "hd2d-v3",
  "dur": 300,
  "audio": "part01.m4a",
  "storyTitle": "ชื่อเรื่อง",
  "theme": "T2",
  "scenes": [
    {
      "start": 0,
      "end": 9.2,
      "videoCutscene": { "id": "cs-micro-hook", "transition": "hard_cut", "fillMode": "kenburns" },
      "cast": []
    },
    {
      "start": 9.2,
      "end": 14.5,
      "insert": "golden-dagger",
      "insertCam": "push-in",
      "transition": "crossfade",
      "light": "warm",
      "particles": "embers",
      "cast": []
    },
    {
      "start": 14.5,
      "end": 28.0,
      "bg": "palace-hall",
      "light": "warm",
      "particles": "motes",
      "shot": "over_shoulder",
      "transition": "hard_cut",
      "prop": "golden-dagger",
      "cast": [
        { "id": "char-hero", "pos": [-1.25, 0, 0.25] },
        { "id": "char-rival", "pos": [1.25, 0, 0.30], "flip": true }
      ],
      "beats": [
        { "at": 18.0, "macro": "strike_clash", "actor": "char-hero", "target": "char-rival", "intensity": 1.0 },
        { "at": 22.8, "macro": "recoil_fall", "actor": "char-rival", "intensity": 0.9 },
        { "at": 25.5, "shot": "dutch_tilt" }
      ]
    }
  ]
}
```

### Supported Presets (Single Source of Truth in `action-macros.js`)
- **`shot` presets:** `over_shoulder`, `dutch_tilt`, `whip_pan`, `insert_prop`, `push_in`, `wide_parallax` (plus legacy `wide`, `medium`, `closeup`).
- **`transition`:** `hard_cut`, `crossfade` (plus legacy `dip`).
- **`beats[].macro`:** `strike_clash`, `throw_prop`, `recoil_fall`, `kneel_plead`, `grab_prop`, `pass_prop`.
- **2D VFX Planes (0 AI Images):** Procedural Three.js planes for `SmearGhost`, `SlashArc`, 2-frame `ImpactFlash`, and `GroundDustPuff`.

---

## 6. Offline FFmpeg Cutscene Splicing (Zero Audio Drift)

`render-all.ps1` renders the HD-2D base video at **60fps** (zero `<video>` tags in HyperFrames) and invokes `scripts/splice-cutscenes.mjs`:
- Normalizes every Flow MP4 to `1920x1080 @ 60fps` and **mutes Flow audio (`-an`)**.
- Clamps `setpts` playback speed strictly within **`0.75x–1.15x`** (never slow-mo stutters; if a clip at `0.75x` is still shorter than the narration slot, extends cleanly via Slow Ken-Burns from the final frame or `fillMode: "cutback"` to HD-2D base).
- **Overlay Splicing (NEVER `xfade` trimming):** Composites each cutscene onto the base timeline via `overlay=eof_action=pass:enable='between(t,start,end)'` with `format=yuva420p` + `fade=t=in/out:alpha=1:d=0.25` for `crossfade` (or clean `hard_cut`), keeping `-map 0:a? -c:a copy` so total duration matches narration **100% frame-for-frame**.

### 1-Pass Colab GPU Cinema Renderer (`scripts/pack-colab.mjs` -> `render_colab.ipynb`)
- For Full-Frame Anime Cinema parts (`all scenes have cast: []`) — in **both `hybrid-i2v` and `all-i2v` modes**, including **native `9:16` (`1080×1920 @ 60fps`) Cliffhanger-Teaser Shorts (`data/shortXX.json` with `width: 1080, height: 1920`)** — package the project via `node scripts\pack-colab.mjs --project <dir>` and run `render_colab.ipynb` on Google Colab GPU (free T4 or L4).
- Cell 3 (16:9 parts) and Cell 4 (9:16 Shorts) auto-detect `cast: []` + CUDA and render directly in **1 GPU pass** (`PyTorch CUDA F.grid_sample` + **0-Quota 2.5D Depth Parallax via `Depth Anything V2` (`ENABLE_25D_PARALLAX = True`, pinned `transformers>=4.44,<4.50`) with 2-step ray-marching depth displacement & subtle Optical Bokeh DOF** + BT.709 GPU `yuv420p` + `h264_nvenc` at `~50–85fps` on free T4), streaming Veo MP4 clips with `[0.75x–1.15x]` speed clamp + 6% Ken-Burns tail, optional title overlay (**OFF by default — ZERO Thai text on opening frames & Shorts for Global YouTube Auto-Dubbing unless explicitly opted in**), golden dust motes, crossfades, live progress/ETA, Auto-Resume, and **0.000s audio drift** (falling back automatically to HyperFrames when any scene has 3D `cast.length > 0`).

---

## 7. Native `9:16` Shorts Contract (`cliffhanger-teaser` Full-Video Funnel)

- **No Long-Audio Splicing:** **NEVER** chop or stitch Short voiceover audio out of `audio/chunks/part01..partNN.m4a` (unless the user explicitly requests clipping a raw excerpt).
- **Only 2 Sanctioned Short Audio Sources:**
  1. **Dedicated Cliffhanger-Teaser Script First (Default):** Write `script/<slug>_short01_script.txt` (**45–90s**, `~550–1,100` non-whitespace Thai chars, pure spoken prose with zero stage directions) using the 3-beat funnel:
     - **`0–3s` High-Stakes Paradox Hook:** Open with the story's sharpest conflict/twist on sentence 1.
     - **2–3 Escalating Peak Beats:** Fast, vivid momentum with zero filler chronology.
     - **Hard Cliffhanger Cut:** **NEVER spoil the ending!** Stop right at the climax/turning point so viewers tap YouTube's Related Video link to watch the full `16:9` story.
     - **Handoff Gate:** Deliver the script to the user to voice with their approved narrator (`audio/chunks/short01.m4a`, zero `edge-tts`) before generating Short visuals.
  2. **User-Supplied Short Audio / External Short:** Accept a pre-made Short voiceover or clip provided by the user directly.
- **Visuals & Character Lock:** Lock every `9:16` keyframe strictly to the matching age stage in `character-bible.json` & `stories/<slug>/characters/<storyCode>_<char>_<stage>.png` (zero lazy 16:9 crop; quote Veo credits before `9:16` I2V jobs; **ZERO Thai Hook Banner and subtitles OFF by default** for Global YouTube Auto-Dubbing unless explicitly opted in).
