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
| **0. Intake & Style** | Topic/source, audience, narration tone, **visual mode (Option A SVG v2 vs Option B HD-2D v2)**, **art style**, `16:9`, subtitles (`off`) | Always ask user to choose method & style first; if no audio yet, write faithful script before Step 1 |
| **1. Audio & Text** | `audio/chunks/partXX.m4a` + `transcripts/parts_compact/partXX.txt` | **Voice-First Gate** (user approves voiceover first); transcribe **once** (`start-end\|text` `0..300s`) |
| **2. Library & Art** | Option A SVG Code v2 (Default): `story-config.js`, `characters.svg`→`characters.js` (`build-character-rig.mjs`), `backgrounds.js` (**0 AI images**); OR Option B HD-2D v2 (Optional AI): `asset-library/` | **Zero AI image generation by default** (100% original code-drawn SVG per story to avoid YouTube template flags) |
| **3. Pilot Gate** | `build/part01` live in HyperFrames Studio | Real copied `assets/` (no junctions); wait for user approval |
| **4. Author JSON** | `data/part01.json` .. `data/partNN.json` | Single session; batch-read 3–4 transcripts, batch-write 3–4 JSONs (with v2 `beats`, `lighting`, `grade`, `focus`, `shot`, `transition`) |
| **5. Build & QA** | `build/part01/` .. `build/partNN/` | `node scripts/build-series.mjs all` + `node scripts/qa-series.mjs --all --check-rig --check-meta --check-shorts` (**0 Chrome, <2s**) |
| **6. Render & Mix** | `renders/partXX.mp4` + `renders/full_story.mp4` | Offline `render-all.ps1` (`-MasterAudio` `-14 LUFS`, optional `-Theme`/`-AudioLib` via `mix-soundscape.mjs`) + `render-shorts.ps1` (**0 AI tokens**) |
| **7. Publish Pack** | `YOUTUBE_METADATA.md` + `templates/thumbnail-template/` (`1280×720`) + `templates/shorts-template/` (`1080×1920`) | High-CTR thumbnail layouts (`versus-split`, `hero-closeup`, `mystery-reveal`) + deterministic Shorts v2; exact chapter timestamps from `data/partXX.json` |

## Step-by-Step Pipeline

### Step 0: Story Intake, Audience, Length & Style Alignment (Ask First)

Whether the user starts with just a **story idea/topic** or already has a **narrated audio file**, ask and confirm these items before writing any script, rigs, or backgrounds:
1. **Story & starting point:** What story, literature, history, or topic? Do they already have a recorded/TTS audio file, or should we write the narration script first? *(If `YEAR_CONTENT_ROADMAP_52WEEKS.md` exists in the workspace root and the user hasn't picked a title yet, suggest the next unchecked `- [ ]` story from the current week.)*
2. **Target audience & duration:** Who is this video for, and what target duration is expected? **No fixed short cap** — the pipeline chunks any audio into 5-minute parts (`12–48+` parts) for **1–4+ hour long-form videos (`60–240+ minutes`)**, NEVER a 10-minute summary unless explicitly requested. For inherently short tales (e.g., Aesop, Sri Thanonchai, Nasreddin, Grimms, Poe, Sherlock short stories), bundle multiple canonical tales into a **1–4 hour Thematic Anthology / Omnibus** rather than short 10–25 minute clips.
3. **Narration & storytelling style** (offer the proven default style when unspecified):
   - **Unabridged, visual, and chronological:** Tell the **full canonical story from beginning to end** with rich scene-by-scene detail so listeners clearly picture every event. Never compress a classic epic/folktale into a short summary.
   - **Raw, dark, direct & uncensored:** Keep all canonical dark, tragic, brutal, cruel, or mature plot events intact and direct from the original literature/folklore — do NOT sanitize, skip, or summarize harsh events into one polite sentence (keep video visuals tasteful/symbolic for platform safety, never bowdlerize the narration).
   - **Strictly faithful — zero fabrication, zero personal opinion:** Stick strictly to the canonical source. Never invent new plot twists, filler subplots, or modern jokes, and never inject personal commentary, editorializing, or moralizing lessons ("what we can learn from this...").
4. **Visual Production Method & Art Style (MUST ASK USER FIRST — NEVER ASSUME):**
   - Ask which visual method the user wants before writing rigs or generating images:
      - **Option A — Pure 2D SVG Code v2.2 (`engine/engine.js` + `engine/story-config.js` + `backgrounds.js` + `characters.svg`/`characters.js` + local offline `gsap.min.js`) [Primary Recommended Default — Zero AI Images, Zero Extra Tokens Per Episode]:** 100% code-drawn **Parametric SVG Character Rigs v2.2** (2-joint forearms, `.part-pupils` eye-gaze, `.part-hand-prop` toggleable props via `heldProp`, cel-shading overlays, 8 dynamic facial moods, secondary hair/sabai motion) + **Studio-Grade Zero-Token Cinema Engine v2.2** (Auto-DOF lens blur on `closeup`/`medium`, directional rim-light `drop-shadow`, grounded floor shadows independent of bounce, automatic active-listener head nods, organic steadicam float, `.bg-cloud-drift`/`.bg-foliage-sway` ambient life, `flashback`/`dream` cinema letterbox bars, and optional `chapter` lower-third cards). **ZERO AI image generation, ZERO reused static AI backdrops/templates across stories (safest against YouTube Inauthentic/Template flags), fastest offline laptop render, tiny portable ZIP.** Always bundle local `assets/gsap.min.js` (never CDN `jsdelivr`) and check `channel_style_history.json` so consecutive stories never repeat the same visual identity.
     - **Option B — HD-2D Cinema Diorama v2 (`engine-hd2d/` + `asset-library/`) [Optional AI Mode]:** Multi-pose 2D AI Storybook Cutouts + 16:9 Painterly AI Cyclorama Backdrops on a Three.js 3D stage with standee lighting harmonization, subtle `FogExp2`, soft procedural sprite particles, and config-driven `STORY.props`/`crowds`. Reuses `asset-library/manifest.json` (Step 2A), NEVER reusing lead characters across stories.
     - **Option C — Hybrid:** AI painterly 16:9 backgrounds paired with code-drawn SVG characters, OR Pure 2D SVG Code v2 video paired with an AI-painted 16:9 Thumbnail background.
     - **Option D — Full 3D Cinema (`engine-3d/` + `asset-library-3d/`):** Advanced pure-3D `.glb` Mixamo characters & 3D sets (best only when custom `.glb` assets are already supplied).
   - **Proactively Recommend Style & Theme Matched to the Story (MANDATORY):** Analyze the story's genre, era, and emotional tone, then **proactively propose a tailored Recommendation** (Method + Art Style + Color Theme + Title Card Mood + Soundscape) plus 1–2 alternatives before asking the user to confirm:

     | Story Genre / Mood | Recommended Method & Art Style | Color Theme & Title Card | Suggested Soundscape (Offline Mix) |
     |---|---|---|---|
     | **Warm / Magical Folktales** (e.g., *Pla Bu Thong*, *Sang Thong*) | **Option A Pure 2D SVG Code v2** (Warm Storybook Palette) OR Option B HD-2D — Cute 2D Storybook Cartoon (~2.5–3 heads) | Warm golden-ochre gouache, ornate gold-trimmed serif card (`T1`/`T2`) | Soft khlui/ranat + river/village birds |
     | **Classic Epics, Literature & Chronicles** (e.g., *Khun Chang Khun Phaen*, *Phra Aphai Mani*, *Sam Kok*) | **Option A Pure 2D SVG Code v2** (Thai Mural / Classic Style) OR Option B HD-2D Thai Mural | Royal indigo, crimson & gold leaf, traditional banner card (`T2`/`T3`) | Piphat / dramatic drums & battle/court ambience |
     | **Ghost Legends, Horror & Dark Folklore** (e.g., *Mae Nak*, *Krasue*, *Pret*) | **Option A Pure 2D SVG Code v2** (Dark Ink-Wash / Moonlight) OR Option B HD-2D — Dark Ink-Wash / Woodcut Folklore | Desaturated moonlight slate/teal + candle-amber glow, stark serif (`T4`) | Low eerie drone + night insects/wind/thunder |
     | **History, Biography & True Stories** | **Option A Pure 2D SVG Code v2** (Clean Flat Vector / Parchment) OR Option B HD-2D Archival/Sepia | Muted parchment sepia & charcoal, editorial chapter card (`T5`) | Subtle acoustic/cello bed + period ambience |
     | **Mythic Action, Sci-Fi & Modern Drama** | **Option A Pure 2D SVG Code v2** (High-Contrast Cel-Shaded) OR Option B HD-2D — Anime / Webtoon Cel-Shaded | High-contrast teal-amber or neon-dusk, bold modern title card (`T6`) | Cinematic synth/orchestral swells + action SFX |
| **Science Narrative Storytelling (`S1`–`S6`)** (Physics, Cosmos, Biology, Mind, Quantum) | **Option A Pure 2D SVG Code v2.2** — Rotate across 6 Art Worlds (`S1`–`S6`) per **`references/science-storytelling.md`** (NEVER reuse one dark-blue AI space/stickman template!) | Topic-matched world palette + `chapter` lower-third + `staging: "dream"` thought-experiment letterbox | Subtle curiosity/ambient bed + real lab/nature/cosmic ambience |
5. **Deliverables & video format:**
   - Default deliverable pack from ONE `data/partXX.json`: **Full story in `16:9` (`1920×1080` YouTube video)** + **5–6 `9:16` (`1080×1920`) Highlight Shorts** sliced from the most iconic scenes + **`1280×720` YouTube thumbnail** (only generate full-length `9:16` parts if explicitly requested).
   - **Subtitles Law:** Full `16:9` long-form videos keep narration subtitles **STRICTLY OFF** (zero burned-in narration captions — opening title card on Part 01 Scene 1 and optional `chapter` lower-third only). Kinetic phrase subtitles are used **ONLY** in vertical `9:16` Shorts.
   - **Science Narrative Mode (`references/science-storytelling.md`):** Whenever the topic is science, physics, cosmos, biology, psychology, math, or technology, **MUST read `references/science-storytelling.md`** before scripting or designing visuals (applies the 4-stage cognitive ladder, Fact-Anchored fictional frame story, `S1`–`S6` anti-template art world rotation, and `channel_style_history.json` diversity guard).

### Step 0.5: Unabridged Canonical Script Protocol (When Starting Without Audio)

**NEVER write a full-length story in a single short pass.** A single write naturally compresses a 45-minute epic into ~7,000 chars (~9 minutes). Follow this mandatory protocol:
1. **Canonical Source Audit First:** Before writing prose, list every canonical act, chapter, character, rebirth/turning point, and dark/crucial beat from the original literature/folklore (use web search if needed to verify canonical details — never guess or invent).
2. **Character-Count Budget Gate:** Thai narration runs at **~750–800 characters/minute** (English ~145–160 words/minute), with zero hard ceiling (sliced into 5-minute chunks):
   - **1 hour (60 min / 12 chunks)** → **~46,500 non-whitespace Thai characters**
   - **2 hours (120 min / 24 chunks)** → **~93,000 non-whitespace Thai characters**
   - **3 hours (180 min / 36 chunks)** → **~140,000 non-whitespace Thai characters**
   - **4 hours (240 min / 48 chunks)** → **~186,000 non-whitespace Thai characters**
   *(For shorter fables/short stories, bundle 5–40 canonical tales into a 1–4 hour Thematic Omnibus with clean verbal chapter transitions — never pad a single short tale with filler!)*
3. **Act-by-Act / Tale-by-Tale Writing (Append Mode):** Write the script in modular **4,500–6,000 char acts or tales** (e.g., 8–10 acts for 1 hr, 16–20 for 2 hr, 24–36+ for 3–4 hr), appending cleanly to `script/<story>_script.txt` with zero markdown headers or stage directions so it is immediately TTS/voiceover-ready. Every act must narrate the concrete actions, dialogue beats, schemes, and raw consequences directly from the source.
4. **Programmatic Length Check Before Handoff:** Count non-whitespace characters (`chars / 775` for Thai) and report the exact estimated duration to the user. If it falls short of the target duration, expand the under-detailed canonical acts BEFORE handing off for audio recording/TTS.

**If the user already has the audio file:** Proceed directly to Step 1.

### Step 1: Voice-First Gate, Audio Split & One-Time Transcription

**Voice-First Gate (MANDATORY):** If generating or recording voiceover, **NEVER** call paid per-chunk cloud TTS or voice-cloning APIs (such as Replicate `minimax/speech-02-turbo` or voice cloning that can reach ~100 THB per episode) without quoting the estimated total cost and obtaining explicit user approval first, and **NEVER** silently substitute a wrong-gender or robotic low-quality fallback TTS (such as female `gTTS` when the user expects male narration) without approval. Offer free/user-supplied voiceover first and confirm the approved master audio file BEFORE slicing audio, running Whisper, or building video.

1. Slice the master audio into ~5-minute chunks (`300s`) using `ffmpeg` into `audio/chunks/part01.m4a` .. `partNN.m4a`.
2. Transcribe **once** and convert to compact part-local text files `transcripts/parts_compact/partXX.txt`, one line per cue with local timestamps (`0` to chunk duration):
   ```text
   0-4.3|Narration line one
   4.3-10.7|Narration line two
   ```
3. Never re-run Whisper or re-slice audio if `audio/chunks/` and `transcripts/parts_compact/` already exist.

### Step 2A: Permanent Shared Asset Library Check & Ask-Before-Generating Protocol (When AI Assets Selected)

When the user chooses **AI-generated characters, props, or backgrounds** (**Option B** HD-2D v2 or **Option C** Hybrid), before generating ANY image:

1. **Inspect `asset-library/manifest.json` First (STRICT LEAD-CHARACTER RULE):** Scan existing shared assets across `asset-library/chars/generic/`, `asset-library/props/`, and `asset-library/bgs/`.
   - **NEVER Reuse Main/Named Lead Characters Across Different Stories:** Every new story MUST generate 100% fresh, unique main/named characters (heroes, heroines, kings, queens, parents, villains, deities) — never recycle another story's leads!
   - **Allowed Reuse ONLY:** Generic unnamed crowd/minor extras (`extra-villager-m1`, `extra-villager-f1`, `extra-elder-m`, `extra-elder-f`, `extra-soldier`, `extra-maid`), neutral props (boat, offering tray, treasure chest, jars, garlands), and common backdrops (palace, river, forest, village house, throne hall).
2. **Present Reuse vs. New Table & Ask User First:** Before calling any image generator, show the user two clear lists:
   - **(A) Reused from `asset-library/`:** existing assets that fit directly.
   - **(B) Missing / Story-Specific Assets to Generate:** only the new cast/props/scenes not yet in the library.
   Wait for the user's confirmation before generating the missing assets.
3. **Save Every New Asset Permanently:** Every newly generated character, extra, prop, or background MUST be copied into `asset-library/` and registered in `asset-library/manifest.json` so future stories grow faster and cheaper.

### Step 2B: Copy Bundled Core Engine v2 Templates & Author Art (Option A — Pure 2D SVG Code v2 Default)

Copy the Core Engine v2 bundled templates from this skill's `templates/` directory into the project:
- **Engine & Styling (`engine/`):** `engine.js`, `story-config.example.js` (copy & customize as `engine/story-config.js`), `anim-helpers.js`, `fx.css`
- **Build, Rig, QA & Audio Scripts (`scripts/`):** `build-character-rig.mjs`, `build-series.mjs`, `qa-series.mjs`, `mix-soundscape.mjs`, `render-all.ps1`, `render-shorts.ps1`
- **Vertical Shorts & High-CTR Thumbnail Kits (`templates/`):** `shorts-template/`, `thumbnail-template/`

Then populate story art in the user's chosen mode:

1. **Option A (Primary Recommended Default) — Pure 2D SVG Code v2 (Zero AI Image Generation):**
   - **MANDATORY:** Read and follow **`svg-hyperframes-craft`** (`SKILL.md`) alongside `hyperframes/references/types/character.md` and `disney-animation-rule-skill`.
   - **Per-Story Config (`engine/story-config.js`):** Configure title card text/theme (`T1`..`T6`), character `FACE_Y` & `SCALE_MAP`, fixed set-pieces, and palette tokens in `story-config.js` (copied from `story-config.example.js`) so `engine.js` stays 100% generic across stories.
   - **100% Custom Parametric SVG Rigs v2 (`assets/characters.svg` → `assets/characters.js` via `build-character-rig.mjs`):** Nest `.part-head`, `.part-hair-back` (pivot `160 150`), `.part-arm-l`, and `.part-arm-r` **inside `.part-torso`** centered around `x=160` in `viewBox="0 0 320 480"` with feet at `y=455`. Add `<g class="part-pupils">` for dynamic eye-gaze, optional 2-joint forearms (`<g class="part-forearm-l">` pivot `104 256` inside `.part-arm-l`; `<g class="part-forearm-r">` pivot `216 256` inside `.part-arm-r`), cel-shading overlays (`opacity 0.14–0.22`), and `.part-sabai-tail` secondary motion. Draw **EVERY** character (including children/toddlers/novices) at canonical joint coordinates (`neck y=185`, `shoulders L=(118,220) R=(202,220)`, `waist y=320`, `hips L=(144,345) R=(176,345)`, head width `~84–88px`), and set `data-scale="0.78"` (compiled by `build-character-rig.mjs` into `CharacterRig.SCALE_MAP[cid]`) instead of squishing child rigs downward inside `viewBox`.
   - **Rich 3-Layer Parallax Procedural SVG Backgrounds (`engine/backgrounds.js`):** Author `l-far`, `l-mid`, and `l-front` foreground edge-framing layers using multi-stop `<linearGradient>`/`<radialGradient>` fills, organic Bézier cave/rock arches, shaded faceted stalactites/crystals, diagonal volumetric light shafts, carved Thai lotus pillar capitals & plinths, and layered water reflections — NEVER bare unfilled triangles, flat single-color rectangles, or colliding solid sun circles behind props.
   - **4-Zone Anti-Overlap Layout & Smart Single-Actor Auto-Offset:** Never render opaque centerpiece props (`crystal-orb`, altars, etc.) in `frontProp` over the Head-Safe Zone (`y=410..700`). Render focal props in `backProp` behind actors, keep low floor props strictly below knees (`y=830..965`), and when `chars.length === 1` + a portable centerpiece prop is active, auto-offset the actor left (`x=620`) and the prop right (`x=1220–1240`) so they NEVER collide.
   - **GSAP + SVG Transform-Origin Law (ZERO Bouncing / Teleporting):** NEVER tween `x`, `y`, `scale`, or `rotation` directly on an SVG `<g transform="translate(...)">` (GSAP scales from SVG `(0,0)` causing "เด้งๆ" bounce, and `fromTo({ x, y })` overwrites `translate(...)`, teleporting props like crocodiles to `y=0`!). Always wrap inside a static outer `<g transform="translate(cx, cy)">` and animate only an inner `<g>` at local `(0,0)` with `transformOrigin: "50% 50%"`; rigid pedestals/orbs animate opacity-only `.prop-glow` breathing (`0.28 ↔ 0.76`).
   - **Hero Creatures & Transformations (NEVER Skip Details):** Whenever narration features a signature creature or transformation (crocodiles, nagas, horses, yakshas, birds, beast↔human shifts), draw full-anatomy hero-scale SVG creatures (`50–70%` width, `y=520..880`) with shaded scales, legs/claws, sculpted head, articulated `.prop-jaw`, glowing eyes, signature traits (e.g., diamond fangs), and explicit before-and-after transformation scenes — NEVER a tiny flat strip at the bottom edge.
   - **100% Offline Local GSAP (`assets/gsap.min.js`):** Always bundle and load local `assets/gsap.min.js` (never `cdn.jsdelivr.net`) and preserve all v2 scene fields (`mood`, `staging`, `beats`, `lighting`, `grade`, `focus`, `facing`, `actionType`, `shot`, `transition`, `theme`) in `build-series.mjs`.
2. **Option B (Optional AI Mode) — Cute 2D Cartoon AI Cutouts + Painterly 16:9 AI Backgrounds (Only When Explicitly Requested):**
   - **Cartoon Proportions (CRITICAL):** Prompt all characters in cohesive **~2.5–3 heads tall cute stylized 2D Thai/folklore cartoon proportions** with bold dark ink outlines and full head-to-bare-feet margins — NEVER tall photorealistic (~6–7 heads) standees, which look stiff and comical like falling cardboard when tilted or animated.
   - **Multi-Pose Hero Action Cutouts:** Alongside each lead's base idle sprite (`<charId>.png`), generate key narrative action/emotion poses (`<charId>_<pose>.png`, e.g., `_cast-net`, `_angry`, `_wai-plead`, `_sad`, `_scheming`) in the exact same style, palette, and cutout framing so characters visibly act out story beats instead of standing statically.
   - **Dual Chroma-Key Isolation:** Use `#00FF00` bright green background (zero green on clothes/skin) for characters and non-green props; use **`#FF00FF` bright magenta background** (zero pink/purple on subject) for green foliage trees, garlands, or green birds.
   - **Cutout Normalization (`asset-library/tools/cutout.mjs`):** Run `node ../asset-library/tools/cutout.mjs <raw> <out.png> --mode adult|child|prop` (auto flood-fill + interior arm/leaf pocket removal + 1px erosion + green/magenta despill; locks adult feet at `y=910` `790px` tall and child at `630px` inside `640×960`). Always verify on an alternating dark/light contact sheet before accepting!
   - **Crouch-Bow Animation:** Never tilt tall/flat cutouts far sideways (`rotation: 14` looks like falling cardboard). Use gentle squash-crouch bows (`scaleY: 0.87, scaleX: 1.05, y: 10, rotation: 3.0`) anchored at feet `svgOrigin: "160 455"`, and skip `.rig-root` `applyMood` eyebrows on `.is-sprite` cutouts.
   - **Painterly 16:9 Backgrounds + Crowds:** Keep foreground lower-center open for actors; render wing `crowd` layers (`villagers`, `courtiers`, `soldiers`, etc.) using depth-scaled `extra-*.png` cutouts from `asset-library/chars/generic/` so background extras match the leads seamlessly.

### Step 2C: HD-2D Cinema Diorama v2 — Three.js Stage, Lighting & Depth Layering Rules (Option B — Optional AI Mode)

Follow these battle-tested rendering and choreography rules whenever using the **HD-2D v2 (`engine-hd2d/`)** hybrid 2D+3D pipeline:
1. **HD-2D Over Procedural Pure-3D:** Never build procedural/low-poly pure-3D characters from scratch when studio-grade rigged `.glb` assets are absent — they look plastic and take many rework cycles. Use **HD-2D v2 (`engine-hd2d/`)**: multi-pose cute 2D AI cutouts + painterly 16:9 AI cyclorama backdrops inside a Three.js 3D stage.
2. **Preserve Painted Colors (`NoToneMapping` + `SRGBColorSpace`) + Standee Lighting Harmonization & Subtle `FogExp2`:** Set `renderer.outputColorSpace = THREE.SRGBColorSpace`, `renderer.toneMapping = THREE.NoToneMapping`, and render 2D cutouts and backdrops with `MeshBasicMaterial`. Never apply `ACESFilmicToneMapping` or harsh colored 3D lights onto painted 2D art (it washes out storybook gouache colors). Instead, apply subtle **standee lighting harmonization** (per-scene `lighting` color tint on standee material `.color` so characters sit naturally in night/sunset/firelight scenes) plus subtle depth-matched **`THREE.FogExp2`** and **procedural soft sprite particles** (radial-gradient canvas textures for fireflies, petals, dust motes, and rain — never raw square `PointsMaterial` pixels). Use directional light + `ShadowMaterial` floor + `customDepthMaterial` strictly to cast real 3D alpha-cutout shadows.
3. **Config-Driven `STORY.props` / `crowds`, `fgProps` Framing & `transition: "dip"`:** Keep `engine-hd2d/src/hd2d.js` 100% generic — drive all prop dimensions, crowd formations, and Title Card themes (`T1`..`T6`) from per-story `STORY.props` and `STORY.crowds` config (zero hardcoded story titles or props). Use **`fgProps`** (foreground edge framing props placed closer to the camera along left/right edges) to add parallax depth without obstructing actors, and use **`transition: "dip"`** (crisp Dip-to-Black) on world-to-world cuts so backdrops never ghost-blend across locations.
4. **Zero Transparent Z-Fighting (`>= 0.20m` Z-Gap + Deterministic `renderOrder`):** Never place a foreground prop (e.g., boat, table, parapet) and a character at the exact same `Z` depth — identical `Z` causes WebGL depth-buffer Z-fighting where prop wood/stripes bleed transparently through clothing. Always separate foreground occluders by at least `0.20m` (e.g., `boat-river` at `z = 0.82`, aboard actors at `z = 0.60`) and assign deterministic `mesh.renderOrder = Math.round((z + 10) * 100)` (`disc.renderOrder = 1`) on all crowds, actors, and props.
5. **Prop Containment Clipping & Water Shadows (`onBoat` / Behind Furniture):** Enable `renderer.localClippingEnabled = true`. For actors standing inside a 2D cutout vessel or behind a foreground barrier (`onBoat: true`):
   - Clip lower legs below the hull/keel waterline using a world-space clipping plane (`new THREE.Plane(new THREE.Vector3(0, 1, 0), -(keelY + rockY))`) so feet and calves never protrude beneath transparent PNG bottom margins.
   - Disable ground shadow ovals (`standee.disc.visible = false`) and `standee.mesh.castShadow = false` so dark oval foot shadows never float on top of water.
   - Reset `disc.visible = true`, `castShadow = true`, and `clippingPlanes = null` whenever an actor is grounded normally.
   - Size multi-character vessels generously (`boat-river` `h: 1.85` -> `w ≈ 2.47m`) so 2-character boat scenes fit inside the hull without overflowing bow or stern.
6. **Calm, Context-Synced Camera & Action Beats (No Erratic Cuts, No Mouth-Flapping):** Sync every pose swap (`actions`) and camera glide (`camTrack`, smooth easing `glide: 1.45s`) directly to exact Whisper transcript cue timestamps. Hold shots calmly (`8–20s`) with slow 3D parallax — never rapid-cut every 1–3 seconds out of context, and never animate synthetic mouth-flapping loops (2D, HD-2D, or 3D).
7. **100% Offline Three.js, Texture-Preload Gate (`texturesReady`) & Deterministic HyperFrames Runtime:** Copy BOTH `three.module.js` and `three.core.js` (plus local `gsap.min.js`) into `build/<part>/assets/lib/` and map `"three"` via `<script type="importmap">` (never load from CDN, and never omit `three.core.js`). Keep `cyclorama.visible = false` until `bgTex` binds, guard `renderAt(rawT, force)` with `if (!texturesReady) return;` (storing `latestRequestedT`), and force-remount (`texturesReady = true; activeSceneIdx = -1; lastRenderedT = -999; renderAt(latestRequestedT, true);`) inside `window.__hf.buildReady["hd2d"]` after `Promise.all` resolves so early `hf-seek` events never lock Scene 0 on a blank white cyclorama with zero characters. Seek deterministically via `hf-seek` + a paused `gsap.timeline` on `window.__timelines["main"]`, and never use `requestAnimationFrame`.
8. **Cyclorama Bounds & Full-Body Camera Frustum Safety (Zero Black Bottom Edge / Zero Head Clipping):** Size and vertically center the curved cyclorama backdrop generously (`R=20, H=14.8, theta=1.56, y=1.15` spanning `y = -6.25m .. +8.55m` at `z = -6.8`) so the bottom/side edges of the cylinder NEVER appear as a curved black bar in any camera shot. Keep `focus-char` (`zDist >= 3.9–4.4`, `lookAt.y >= 1.22`) and `focus-prop` (`zDist >= 4.35`, `lookAt.y >= 1.12`) framed so tall crowned actors (`2.25m`) keep full head-to-feet clearance inside the viewport — NEVER pitch steeply downward onto low props (`lookAt.y = 0.35`) which both exposes the black floor void and decapitates nearby actors' heads. Clamp `camPos.z` to `[3.8, 8.2]` and `lookAt.y >= 1.05`.
9. **Title-Card Separation & Perspective-Matched Backdrops:**
   - **Title Card Scene = Pure Scenery Only (`cast: []`, no `crowd`):** Keep the opening title-card scene strictly scenic (~5–7s, ending right before the first character is introduced) so the title banner fades cleanly away BEFORE any lead character enters — never let a character's crown/head collide with the title banner.
   - **Match BG Perspective to Grounded Actors (No Characters on Aerial Panoramas):** Never place standing actors or `crowd` on high-angle/aerial establishing backdrops (such as `ayutthaya-palace`, where figures end up standing on castle walls or floating on rivers). Reserve aerial panoramas strictly for character-free establishing shots (`cast: []`, no `crowd`), and place standing cast/crowds ONLY on ground-level open-floor backdrops (`court-hall`, `samon-pavilion`, `yaksha-palace`, `noble-chamber`, `teak-house`, `suphan-village-day`, `rice-field`, `wat-temple`, `riverside`, `twilight-village`, `night-house`, `deep-forest-night`, `sky-polo-arena`).

### Step 3: HARD STOP — 2-Minute Pilot Preview Gate (Mandatory Before Part 02+)

**HARD STOP GATE: NEVER author `part02.json` .. `partNN.json` before completing this gate.**

1. Author **ONLY** `data/part01.json` (or a 2-minute pilot) and run `node scripts/build-series.mjs 01`.
2. **Windows Studio Asset Rule:** `build-series.mjs` MUST copy `assets/` as a **real local directory** inside each `build/partXX/assets/`. NEVER use `mklink /J` junctions or `mklink /D` symlinks — HyperFrames Studio rejects realpaths resolving outside the project root with `403 Forbidden`.
3. **Mandatory Part 01 Pilot Visual Self-Check (6–8 Key Frames):** Before handing the Studio link to the user, run `node .agents/skills/hyperframes/scripts/plugin-cli.mjs snapshot build/part01 --at <6-8 key timestamps> --json` (covering Title Card, Scenic Reveal, Hero+Prop, Multi-Char, Action/Creature, Final Beat), inspect `contact-sheet.jpg` ONCE with `read_file`, and fix any prop overlap, SVG pivot bounce, or teleporting prop BEFORE showing Studio to the user.
4. **Start HyperFrames Studio live right now** as a background daemon and hand the user the clickable preview URL (`http://localhost:3007/#project/part01`):
   ```powershell
   node .agents/skills/hyperframes/scripts/plugin-cli.mjs preview build/part01 --foreground --no-open --port 3007
   ```
   *(Or `npx hyperframes preview build/part01 --foreground --port 3007` if installed globally/locally.)*
5. **STOP and wait** for the user to watch Part 01 and explicitly approve the rigs, emotions, pacing, and backgrounds before authoring Parts 02..NN.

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
      "pose": ["talk", "wai", "enter-right"],
      "enterAt": [0, 0, 5.2],
      "mood": ["happy", "love", "angry"],
      "facing": [1, -1, -1],
      "focus": 0,
      "actionType": "plead",
      "shot": "medium",
      "transition": "dip",
      "lighting": "warm",
      "grade": "warm",
      "theme": "T2",
      "crowd": "villagers",
      "prop": "offering-tray",
      "staging": "courtship",
      "fx": ["fade-in", "fireflies", "vignette"],
      "cam": "zoom-in",
      "beats": [
        { "at": 6.0, "char": 1, "mood": "shock", "action": "recoil", "gaze": "right", "fx": "shake" }
      ]
    }
  ]
}
```

**Optional v2 Scene Fields & Expanded Enums (Backwards-Compatible with v1):**
- **`beats`:** `[{ at, char, mood?, action?, gaze?, fx? }]` — mid-scene acting beats (especially for `10s+` scenes) so actors shift emotion, perform an action, change `.part-pupils` gaze, or trigger an accent FX without cutting the scene.
- **`lighting`:** `"day" | "warm" | "sunset" | "night" | "firelight" | "underwater" | "storm"` — harmonizes SVG character & prop tinting with the backdrop's light.
- **`grade`:** `"none" | "warm" | "cold-night" | "crimson-danger" | "dream-sepia" | "mystic-teal"` — subtle atmospheric color-grade pass.
- **`focus`:** character index (`0..n-1`) for speaker emphasis & automatic partner eye-gaze lock.
- **`facing`:** array of `1 | -1` matching `char` length to explicitly override horizontal facing direction.
- **`actionType`:** optional narrative action specifier paired with action poses.
- **`shot`:** `"wide" | "medium" | "closeup"` (cap `closeup` at `<= 2` characters so faces/crowns never crowd or clip).
- **`transition`:** `"crossfade" | "dip" | "cut" | "dream-dissolve"` (`crossfade` uses `0.4s` overlap; `cut` and `dip` use `0s` overlap so different worlds never ghost-blend).
- **`theme`:** `"T1" | "T2" | "T3" | "T4" | "T5" | "T6"` — selects story-matched Title Card theme styling.
- **Expanded `pose`:** core poses (`idle-breathing`, `talk`, `walk-left`, `walk-right`, `enter-left`, `enter-right`, `kneel-bow`, `action`, etc.) **+ `wai`, `sit`, `cry`, `laugh`, `shock`, `run`, `sleep`**.
- **Expanded `cam`:** core moves (`static`, `zoom-in`, `zoom-out`, `pan-left`, `pan-right`) **+ `tilt-up`, `tilt-down`**.
- **Expanded `fx`:** core FX (`fade-in`, `fade-out`, `vignette`, `petals`, `rain`, `mist`, `fog`, `candle`, `flash`, `shake`, `title-card`) **+ `fireflies`, `dust-motes`, `snow`, `speedlines`**.

**Required Scene Authoring Rules:**
- **Granularity:** Aim for **22–28 crisp scenes per 5-minute part** (`avg ~10–13s` each, cap every scene at `<= 20s`). Cut cleanly on every narrated beat, action shift, location change, or beast↔human transformation so visuals stay tightly synced and never stagnate.
- **Unlimited Cast:** Never artificially cap characters at 2 or 4. Include every named character present in the narration; `engine.js` automatically spaces 1–7 characters in a wide row and 8+ characters into a 2-row depth layout.
- **Exact `enterAt` Sync:** Whenever a character is mentioned mid-scene, set `enterAt[k]` to the exact relative seconds (`cueTime - scene.start`). `anim-helpers.js` hides late entrants with `gsap.set(..., { opacity: 0 })` outside the timeline so they never flash visible at `t=0`.
- **Contextual Emotions (No Constant Mouth-Flapping):** Use `mood` (`calm`, `happy`, `love`, `sad`, `angry`, `shock`, `smirk`, `stern`) for eyebrows, mouth shape, blush, teardrops, or sweat drops. Do **NOT** add continuous talking mouth-flap loops.
- **Delicate / Iconic Scenes:** Use reusable `staging` + `prop` combinations:
  - Courtship: `"staging": "courtship"` + warm glow prop (brings pair closer `[760, 1160]`, tender lean-in, `love` mood).
  - Intimate / bridal chamber (tasteful, YouTube-safe): `"staging": "intimate"` + `"prop": "bridal-bed"` (pair moves into embrace, silk bed curtains sweep closed, oil lamp dims).
  - Rituals / trials / battles: use dedicated animated set-piece props (`.prop-flame`, `.prop-wisp`, `.prop-spark`, etc.).
- **Walk & Tween Safety:** Clamp walk travel distance by cast size (`engine.js` enforces `maxD`) so characters never collide; start `kneel-bow` after `reveal` finishes (`t0 + 0.75s`) when `enterAt > 0`.

### Step 5: Deterministic Build & Fast Zero-Chrome QA Gate

Run the builder and the unified zero-Chrome QA gate:
```powershell
node scripts/build-series.mjs all
node scripts/qa-series.mjs --all --check-rig --check-meta --check-shorts
```
`qa-series.mjs` runs programmatically in **<2 seconds** with **0 Chrome instances** and **0 vision tokens**, verifying:
1. `node --check` syntax passes on every `build/partXX/{data,engine,backgrounds,story-config}.js` and zero CDN URLs (`cdn.jsdelivr.net`, etc.) leak into builds.
2. Zero timestamp gaps (`|scene[i].start - scene[i-1].end| <= 0.05`), final `end === dur`, valid `beats[].at` within scene bounds, and visual monotony warnings (`> 3` consecutive identical `bg + shot + cam`).
3. Every `char`, `bg`, `crowd`, `prop`, `pose`, `fx`, `cam`, `mood`, `lighting`, `grade`, `shot`, `transition`, `theme` ID is valid, `enterAt.length === char.length`, and `closeup` never exceeds 2 characters.
4. `--check-rig`: verifies canonical SVG rig joint coordinates (catching squished child rigs with `y > 270` instead of `data-scale`).
5. `--check-meta`: verifies `YOUTUBE_METADATA.md` has every YouTube/Short title `<= 95` UTF-16 chars (counting Thai vowels/tone marks) and Facebook descriptions contain zero `00:00` chapter dumps.
6. `--check-shorts` (and optional `--check-audio`): verifies `build/shortXX/` structure and every `build/partXX/assets/audio/partXX.m4a` exists.

### Step 6: 0-Token Offline Sequential Rendering & Broadcast Audio Mastering

NEVER render all parts inline inside the AI conversation. Give the user the offline script command:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 -StartPart 1 -EndPart 9 -Concat -MasterAudio
```
- **`-MasterAudio` (Recommended):** Runs broadcast voice mastering (`-14 LUFS` integrated loudness normalization via FFmpeg / `mix-soundscape.mjs`) so every episode has consistent, clean YouTube loudness.
- **Optional `-Theme <theme>` & `-AudioLib <path>` Auto-Ducking Soundscape:** Passes real, royalty-free BGM & scene-synced environmental ambience from `assets/audio-library/` into `scripts/mix-soundscape.mjs`, which applies FFmpeg `sidechaincompress` auto-ducking under the narrator voice. **STRICT RULE:** Strictly real recorded/royalty-free audio files ONLY — **zero synthetic SFX** (never `anoisesrc`, `sine`, or procedural noise generators).
- `render-all.ps1` auto-detects FFmpeg & HyperFrames CLI, renders **one part at a time** with `--low-memory-mode --quality looks` (safe for 16 GB RAM laptops), skips already-rendered MP4s for instant resume, writes a **UTF-8 without BOM** `concat.txt`, and concatenates via `ffmpeg -f concat -safe 0 -i concat.txt -c copy`.
- **Offline Shorts Render:** Deliver `scripts/render-shorts.ps1` to batch-render approved `build/short01`..`build/short03` compositions offline at `1080×1920` (with optional `-MasterAudio`).

### Step 7: YouTube YPP Uniqueness, Soundscape & Publishing Package

Produce a unique, YPP-compliant, ready-to-paste publishing pack for every story:
1. **YouTube YPP Anti-Inauthentic Uniqueness & Soundscape Checklist:**
   - **Avoid "Mass-Produced Template" Flags (YPP Inauthentic Content Policy):** YouTube evaluates channels at the **channel level**. Never ship every story with the exact same visual theme, framing, and silent narration bed. Give each story its own **Theme Pack** (story-matched art direction, color mood, custom title-card styling, and unique thumbnail composition).
   - **Reuse Generic, Create Signature:** Reuse neutral extras (`extra-*`), common props, and everyday backdrops from `asset-library/`, **but ALWAYS author unique main characters, hero action poses, signature story props, and 2–3 iconic climax backdrops per story**.
   - **Offline BGM & SFX Soundscape (0 AI Tokens):** Layer subtle mood-matched royalty-free BGM + environmental SFX (water, wind, rain, fire, birds, drums) under the voiceover via FFmpeg offline so episodes feel handcrafted instead of bare automated TTS.
   - **Human Editorial Value & Compliance:** Optionally add a brief 15–30s factual origin/literary context intro or outro (strictly factual, no personal preaching) to strengthen editorial authenticity. Stylized cartoon/folklore animation does **not** require YouTube's realistic synthetic-media disclosure toggle (reserved for realistic deepfakes/fake real-world footage); keep dark canonical events visually tasteful/symbolic for Advertiser-Friendly eligibility.
2. **High-CTR Thumbnail (`1280×720` PNG) via Reusable `templates/thumbnail-template/`:**
   - Copy `templates/thumbnail-template/` and choose one of its **3 High-CTR layouts** (`versus-split`, `hero-closeup`, or `mystery-reveal`) with 60–65% close-up facial framing.
   - For Option A (Pure 2D SVG Code v2), compose the `1280×720` thumbnail directly from our Pure 2D SVG characters/props + local `NotoSerifThai.ttf` via headless HyperFrames snapshot. For Option C (Hybrid Thumbnail), drop in a clean **text-free** AI-painted 16:9 background behind the template's real Thai typography overlay (never let an image generator render Thai text directly).
   - **Use a punchy curiosity/conflict Hook Phrase (ประโยคเด็ดดึงคลิก)** — do NOT merely repeat the plain story title (which is already in the YouTube video title!). Pair large, expressive close-up character emotions/conflict with bold, high-contrast 2-line Thai typography readable on mobile using real local fonts (`NotoSerifThai.ttf`) and clean dark outlines/neutral shadows (no garish colored dark-glow halos).
2B. **High-Retention Native `9:16` Shorts (`1080×1920`, Deterministic Shorts Engine v2 — Climax Scenes ONLY):**
   - **Preview-First Gate for Shorts Too:** ALWAYS launch live **HyperFrames Studio Preview** for the Short and get user approval BEFORE rendering MP4!
   - **Quantity Cap (`2–3 Shorts` per story, `28–45s` each):** NEVER pad to 5–6 generic filler Shorts. Curate **ONLY the 2–3 most emotionally explosive, shocking, hilarious, or unforgettable climax / plot-twist scenes** in the entire story.
   - **Short Audio Source Rule (NEVER generate replacement `edge-tts` voices!):**
     - **If the user supplies dedicated Short audio(s):** Use those Short audio files directly (when drafting dedicated Short scripts for the user to voice, follow the 4-beat viral influencer structure: `0–2s` Shock/Pattern-Interrupt Hook → `2–8s` Fast Stakes Setup → `8–24s` Escalation & Twist → `24–35s` Cliffhanger + Comment-Bait CTA).
     - **If the user supplies ONLY the long-story audio:** Slice ONLY the 2–3 peak climax scenes from the long narration audio and build native `1080×1920` high-energy Shorts from them.
   - **Clean Audio — NO Synthetic Procedural SFX:** Keep narration clean by default. **NEVER synthesize fake SFX with Python/FFmpeg noise/sine generators** (they sound messy and artificial). Only layer real recorded/royalty-free audio files via `mix-soundscape.mjs` + `assets/audio-library/`.
   - **NO Lazy 16:9 FFmpeg Center-Crop:** NEVER generate Shorts by running `ffmpeg -vf crop=ih*9/16:ih` on the slow `16:9` bedtime video.
   - **Dedicated Native `1080×1920` HyperFrames Compositions (`build/short01`..`build/short03`, Reusing `templates/shorts-template/` + `render-shorts.ps1`):**
     - **Anti-Template Originality Law (Reuse Plumbing ONLY — NEVER Clone Visual Identity!):** Reuse `templates/shorts-template/` (`shorts-engine.js` deterministic timeline/seek runtime + `render-shorts.ps1`) to save tokens, **but NEVER ship cookie-cutter Shorts that share the same opening, banner, or colors (YouTube YPP Ban Risk!):**
        1. **NEVER open every Short with `split-vs`!** Rotate creative openings (`world-pan`, `hero-reveal`, `extreme-closeup`, `prop-hero`, `medium` two-shot in the real painted story world); reserve `split-vs` sparingly (<= 1 in 5 Shorts, with custom story `palette`).
        2. **Bespoke `hookStyle`, `palette`, CTA & Atmosphere FX per story:** Pick story-matched `hookStyle` (`"ghost-mist"`, `"cinematic-serif"`, `"parchment-plaque"`, `"noir-accent"`, `"comic-ribbon"`), custom `palette`, and genre-matched Canvas FX (`fireflies`, `fog-drift`, `rain`, `petals`, `ash`, `embers`) — NEVER reuse the same yellow/red tilted pill on every clip!
         3. **YouTube `2:3` Cover Auto-Fit & `hookHideAfter` Fold-Away:** Keep `hookTop` & `hookBottom` strictly **`<= 22` Thai characters each** (auto-fitted via `getComputedTextLength()` inside `x = 130..950`, `y = 215..455`) and set `hookHideAfter: 3.4` so Frame 0 doubles as a viral `2:3` cover while opening the top of the frame during the climax!
         4. **Studio v2.2 Shorts Cinema Polish & Cross-Video Diversity Guard:** True 2.5D `#bg-front` bokeh layer IN FRONT of actors + Auto-DOF blur on `closeup`/`extreme-closeup` + `whip-left`/`whip-right` motion blur, deterministic `scheduleLivingMotion()` (breathing, ~3.4s blinks, hair/sabai sway, forearm breath) on every shot, toggleable `.part-hand-prop` via `heldProp`, punchy multi-chunk `captions: [{ at, text }]`, `ctaMode: "related-video"` pointing to YouTube Shorts Related Video link, and `qa-series.mjs --check-shorts --check-diversity` checked against `channel_style_history.json`.
      - **0–1.5s Scroll-Stop Hook (YouTube `2:3` Grid Safe):** Permanent bold 2-line Thai hook banner centered at `y = 215..455` (`padding-top: 215px` so YouTube's `2:3` Shorts channel grid top `~180px` crop NEVER slices Line 1!) + instant punch-zoom / impact flash.
      - **Optical-Center Hero Visual Stage (`y = 455..1345`, exact center `(540, 900)`):** Frame focal characters symmetrically (`x = 540` single, `[310, 770]` pair; `medium` `baseTop = 890, sc = 1.90`, `closeup` `baseTop = 1070, sc = 2.45`), Split-Screen VS (`top = 830 / 1270, sc = 1.85`), and centerpiece `prop-hero` around `(540, 900)` with symmetric callouts (`x = 270 / 810`) so nothing overlaps hook or captions.
     - **Fast High-Energy Cut Cadence (`1.8–4.5s` per cut, max `5s`):** `closeup` shock → `punch-zoom` → `whip-pan` → `impact-flash + heavy shake` on the twist/hit.
     - **Amplified Character Acting & Emotional VFX:** 2–3× livelier than the calm `16:9` bedtime edit — snappy `power3.out` / `back.out(1.7)` acting, Split-Screen VS panels, centerpiece prop animations, animated radial speedlines, impact flashes (`0.12s`), comic emotion overlays, and dramatic vignette pulses.
      - **Dead-Center Kinetic Whisper-Synced Thai Subtitles:** Large bold `48–56px` `NotoSerifThai.ttf` phrase captions in `y = 1350..1540` with **symmetric `left: 110px; right: 110px`** (dead-center `x = 540`, clearing right-side platform icons `x > 970`, bottom UI `y > 1580`, and YouTube `2:3` grid bottom crop!). Symmetric CTA Card (`left: 110px; right: 110px; top: 1060px`).
3. **`YOUTUBE_METADATA.md`:**
   - **3 Title options (STRICT `<= 95` chars, NEVER `> 100` chars):** viral hook, canonical unabridged, dark/raw tone. **HARD LAW:** Every single title option AND every Short title (counting UTF-16 `.length` including Thai vowels, tone marks, spaces, and ` #Shorts`) MUST be `<= 95` characters (strictly `< 100` chars — YouTube's hard limit). Verify every title programmatically via Node `.length` before finishing so YouTube never rejects (`400 invalidTitle`) or truncates mid-word.
   - **STRICT PLATFORM SEPARATION FOR LONG-VIDEO DESCRIPTIONS:** NEVER reuse the YouTube description (with `00:00` Chapters) for Facebook or other social platforms. Always author TWO distinct sections:
     1. **`## คำอธิบายคลิป YouTube (YouTube Only)`:** Hook-first strictly faithful summary + **exact clickable YouTube Chapter Timestamps** (`00:00`, `05:00`, ...) computed programmatically from cumulative `data/part01.json`..`partNN.json` durations + YouTube hashtags.
     2. **`## คำอธิบายคลิปยาว Facebook (Facebook Long Video)`:** Dedicated, concise, scroll-stopping Facebook-native caption (2–4 short engaging lines + bullet/hook + clean hashtags — **ZERO** YouTube `00:00` Chapters timestamp dump, strictly faithful to the story without inventing plot or preaching).
   - **Shorts Pack (Quality Over Quantity — `2–3` Native `9:16` Climax Shorts, `25–45s` each):** Filename (`short01_9x16.mp4`..`short03_9x16.mp4`), title (`<= 95` chars including ` #Shorts`), bespoke 2-line hook banner text, caption, and hashtags.
   - **SEO Tags & Hashtags.**
4. **Auto-Update Annual Roadmap Checklist (`YEAR_CONTENT_ROADMAP_52WEEKS.md`):**
   - If `YEAR_CONTENT_ROADMAP_52WEEKS.md` exists in the workspace root, **automatically mark the completed story as done (`- [ ]` → `- [x]`)** as soon as its final build/render-pack and publishing deliverables are finished, and mark the week row `[x]` in Section 3 once all 15 stories in that week are completed.

## Strict Prohibitions & Red Flags

| Temptation / Rationalization | Why It Fails | Required Rule |
|---|---|---|
| "Generate all characters, props, and BGs from scratch on every new story without asking" | Wastes image-gen quota, time, and loses cross-story visual consistency | **Step 2A Mandatory:** Inspect `asset-library/manifest.json` first, list Reusable vs. Missing assets, ask before generating, and save all new assets back into `asset-library/` |
| "Silently swap in wrong-gender or cheap `gTTS` audio when TTS fails" | Ruins audience immersion and wastes downstream animation work | **Voice-First Gate:** Always obtain explicit user approval on the narration voice/audio file before Whisper transcription or animation |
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
| "Call paid per-chunk cloud TTS / voice cloning (`minimax/speech-02-turbo`, etc.) without quoting cost" | Rapidly runs up unexpected per-episode API charges (~100 THB+/ep) or hits silent voice mismatches | Under **Voice-First Gate**, quote total cost upfront and get explicit approval, or use free/user-supplied voiceover first |
| "Generate tall realistic AI standees (~6–7 heads) or tilt cutouts sideways (`rotation: 14`)" | Looks stiff and comical like falling cardboard; static idle pose misses story action | Use ~2.5–3 heads cute 2D cartoon proportions, gentle squash-crouch bows (`±2.5°–3°`), and `_<pose>` multi-pose action cutouts |
| "Build procedural low-poly 3D characters, apply `ACESFilmicToneMapping` to 2D art, or jump-cut rapidly out of context" | Plastic 3D look, washed-out colors, erratic camera motion, and frantic mouth-flapping ruin storytelling | When using Option B HD-2D v2, use `NoToneMapping` + `SRGBColorSpace` + standee lighting harmonization + calm context-synced `camTrack` glides + zero mouth-flapping |
| "Put foreground props (boats/tables) and actors at identical `Z` without `renderOrder`, `clippingPlanes`, or hiding water shadows" | Causes WebGL transparent Z-fighting stripes through pants, feet poking under the hull, and oval shadows floating on water | Enforce `>= 0.20m` Z-gap, deterministic `renderOrder = Math.round((z + 10) * 100)`, `localClippingEnabled = true` at hull keel, and hide `disc`/`castShadow` when `onBoat: true` |
| "Load Three.js from CDN or copy only `three.module.js` without `three.core.js`" | Fails offline / headless HyperFrames render with broken ES module resolution | Bundle both `three.module.js` and `three.core.js` locally into `assets/lib/three/` via `importmap` |
| "Reuse the exact same visual theme, title card, static staging, and bare silent narration across every story" | Triggers YouTube YPP **Inauthentic Content** (mass-produced template / AI slop) rejection during channel review | Recommend a story-matched style & theme pack in Step 0, create unique signature leads/climax assets per story, and mix offline BGM/SFX ambience (Step 7) |
| "Reuse main/named lead characters from a previous story on a new story" | Breaks story uniqueness, confuses viewers, and risks YouTube Inauthentic Content flags | **NEVER reuse lead characters across stories:** always generate 100% fresh main cast per story; only reuse generic unnamed extras (`extra-*`), neutral props, and common backdrops |
| "Allow early `hf-seek` events to run `mountScene()` before `initPromise` finishes preloading textures" | Locks Scene 0 onto a blank white untextured cyclorama with zero characters mounted for the entire opening scene | Keep `cyclorama.visible = false` until textured, guard `renderAt()` with `if (!texturesReady) return;`, and force-remount `renderAt(latestRequestedT, true)` once `Promise.all` resolves |
| "Zoom `focus-prop`/`focus-char` too tightly or pitch downward (`lookAt.y = 0.35`) against a short cyclorama" | Exposes a curved black void at the bottom edge of the frame and slices actors' heads off at the top | Use tall, horizon-centered cyclorama (`R=20, H=14.8, y=1.15`), keep `focus-prop`/`focus-char` `zDist >= 3.9–4.4`, and clamp `lookAt.y >= 1.05` so full crowned heads and backdrops stay cleanly framed |
| "Show foreground cast during the opening Title Card or place standing actors/crowds on aerial panoramic BGs (`ayutthaya-palace`)" | Characters' heads collide with the title banner, and figures appear to stand on castle walls or float on river water | Keep the opening title-card scene purely scenic (`cast: []`, no `crowd`, ending right before the first character enters), and reserve aerial panoramas strictly for character-free establishing shots |
| "Tween `x`/`y`/`scale`/`rotation` directly on an SVG `<g transform="translate(...)">`" | GSAP scales from SVG `(0,0)` causing props to jump/bounce ("เด้งๆ"), and `fromTo({ x, y })` overwrites `translate(...)`, teleporting props like crocodiles to `y=0` | Always separate static outer `<g transform="translate(cx, cy)">` from inner animated `<g>` at local `(0,0)` with explicit `transformOrigin: "50% 50%"`, and animate rigid orbs/pedestals with opacity-only `.prop-glow` |
| "Put opaque centerpiece props (`crystal-orb`, altars) in `frontProp` over `y=410..700` or skip Single-Actor Auto-Offset" | Props cover the centered character's face/head like a lampshade | Follow the 4-Zone layout (`backProp`, `floorProp` below knees, `frontProp`) + auto-offset (`x=620` actor vs `x=1240` prop) and visually verify 6–8 key frames via `hyperframes snapshot` on Part 01 Pilot |
| "Draw bare flat triangles/rectangles or load GSAP from `cdn.jsdelivr.net` in `build-series.mjs`" | Flat geometric backgrounds look amateur, and CDN scripts fail offline rendering | Use multi-stop gradients, organic Bézier silhouettes, volumetric light shafts, local offline `assets/gsap.min.js`, and preserve `mood` + `staging` in `data.js` |
| "Skip beast↔human transformation scenes or draw signature creatures (crocodiles, nagas, horses) as a tiny flat strip" | Misses iconic narration beats and makes key monsters look rushed/unreadable | Draw hero creatures at full scale (`50–70%` width, `y=520..880`) with full shaded anatomy (scales, legs, claws, articulated `.prop-jaw`, signature fangs/eyes) and explicit before/after transformation scenes |
| "Draw child/short SVG rigs squished down near the bottom of `viewBox='0 0 320 480'`" | `anim-helpers.js` pivots (`118 220`, `202 220`, `160 320`, `160 185`) miss the real joints by 60–116px, ripping arms/torso apart during bows/walks and overflowing `applyMood` eyebrows outside narrow heads | Draw ALL rigs at canonical joint coordinates (`neck y=185`, `shoulders y=220`, `waist y=320`, `hips y=345`, `feet y=455`, head width `~84–88px`) and shrink child/short characters externally via `CHAR_SCALE_MAP[cid]` in `engine.js` |
| "Write YouTube long or Short titles longer than 100 characters (forgetting Thai vowels/tone marks count as characters)" | YouTube Data API rejects titles `> 100` UTF-16 chars (`400 invalidTitle`) and auto-truncation slices Thai words mid-syllable | Keep EVERY YouTube title option and every Short title (including ` #Shorts`) strictly `<= 95` UTF-16 chars (NEVER `> 100`), verified programmatically with Node `.length` |
| "Reuse the YouTube long-video description (with 20+ lines of `00:00` Chapters) for Facebook or other social platforms" | YouTube timestamp dumps look cluttered and robotic in Facebook's feed, hurting click-through and watch time | Always author a separate `## คำอธิบายคลิปยาว Facebook` section (concise 2–4 line hook + clean hashtags, ZERO `00:00` Chapters) and route YouTube vs Facebook descriptions separately in `publisher/` |
| "Produce 6 filler Shorts by lazy FFmpeg center-cropping (`crop=ih*9/16:ih`) the slow 16:9 bedtime video" | Slices left/right characters in half, leaves static 12–16s bedtime holds with no hook/captions/impact, and tanks Shorts/Reels/TikTok retention | Author ONLY **2–3 killer native `1080×1920` (`9:16`) HyperFrames Shorts (`28–45s` each)** of the story's peak climax/twist scenes with a permanent top hook banner, `1.8–4.5s` fast cuts, amplified character acting, emotional VFX (speedlines/flash/shake/comic icons), and kinetic Whisper-synced Thai subtitles — always Studio Preview before rendering |
| "Synthesize fake SFX with Python/FFmpeg noise generators or silently re-voice Shorts with `edge-tts`" | Procedural sine/noise SFX sound artificial and messy, and `edge-tts` breaks narrator voice consistency | Keep narration clean by default (only add real recorded/stock SFX if user supplies them), and NEVER use `edge-tts` for Shorts: use user-supplied Short audio if present, otherwise slice the 2–3 peak climax scenes from the user's long narration |
| "Opening every Short with the same blue/red `split-vs` shot, tilted red-pill hook banner, and crimson embers to save tokens" | Triggers YouTube YPP mass-produced template flags and makes every clip look cloned | Reuse deterministic engine plumbing only; give EVERY Short fresh opening choreography (`world-pan`/`hero-reveal`/`extreme-closeup`/`prop-hero`), bespoke `hookStyle`/`palette`, story-matched atmosphere FX, and `<= 22` char auto-fitted hook lines |
