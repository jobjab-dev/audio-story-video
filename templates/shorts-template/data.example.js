/* data.example.js — Copy to data.js and direct a FRESH, story-specific Short every time!
 *
 * ANTI-TEMPLATE ORIGINALITY LAW (YouTube YPP Safe):
 *   - Reuse ONLY the deterministic engine plumbing (shorts-engine.js, CharacterRig, AnimHelpers) to save tokens.
 *   - NEVER start every Short with the same blue/red split-vs shot or the same yellow/red tilted pill banner!
 *   - Rotate creative openings (world-pan, hero-reveal, extreme-closeup, prop-hero, medium confrontation; use split-vs <= 1 in 5 clips with custom palette).
 *   - Match hookStyle, palette, and atmosphere FX (fireflies, fog-drift, rain, petals, ash, embers) to the story's genre & emotion.
 *   - HOOK FIT LAW: Keep hookTop & hookBottom <= 22 Thai characters each so they fit cleanly inside YouTube Shorts 2:3 cover thumbnails (x = 130..950, y = 215..455).
 *
 * Supported shot types : "world-pan" | "hero-reveal" | "extreme-closeup" | "medium" | "closeup" | "prop-hero" | "split-vs" | "cta"
 * Supported hookStyle  : "cinematic-serif" | "ghost-mist" | "parchment-plaque" | "noir-accent" | "comic-ribbon"
 * Supported acts       : "idle" | "slide-right" | "slide-left" | "lunge-right" | "lunge-left" | "reach" | "recoil" | "jump" | "tremble"
 * Supported moods      : "calm" | "happy" | "love" | "sad" | "angry" | "shock" | "smirk" | "stern"
 * Supported cam        : "punch-zoom" | "whip-right" | "whip-left" | "zoom-in" | "zoom-out" | "tilt-down" | "tilt-up" | "static"
 * Supported fx         : "flash" | "shake" | "speedlines" | "embers" | "fireflies" | "fog-drift" | "rain" | "petals" | "ash" | "shockwave" | "crimson-grade" | "slash" | "shock-bolts"
 * Supported lighting   : "day" | "warm" | "sunset" | "night" | "firelight" | "underwater" | "storm"
 * Studio v2.2 options  :
 *   - hookHideAfter    : seconds after which #hook-banner folds away (e.g. 3.4) so Frame 0 works as viral cover while opening the frame for the climax!
 *   - ctaMode          : "standard" | "related-video" (shows bottom-left arrow pointing to YouTube Shorts Related Video link)
 *   - captions         : [{ at: 0.0, text: "..." }, { at: 1.6, text: "..." }] for punchy phrase-chunk subtitles (or fallback single `caption`)
 *   - heldProp         : per-char prop id toggling <g class="part-hand-prop" data-prop="..."> inside the character rig
 */
window.SHORT_DATA = {
  title: "Short 01 — Climax Scene",
  dur: 30.0,
  audioSrc: "./assets/audio/short01.m4a",
  hookStyle: "cinematic-serif",
  hookHideAfter: 3.4,
  ctaMode: "related-video",
  relatedVideoText: "กดดูตัวเต็มด้านล่าง",
  hookTop: "ความลับกลางป่าดึก",
  hookBottom: "ที่ไม่เคยมีใครรอด!",
  ctaTop: "ฟังเต็มเรื่องจบในคลิปเดียว",
  ctaSub: "กดเข้าช่องได้เลย! ▶",
  // Optional bespoke story palette:
  // palette: { primary: "#F5F2E6", accent: "#6CF0BE", rule: "#E8C36A", ctaBg: "rgba(8,22,24,0.92)", ctaBorder: "#6CF0BE", ctaBtnBg: "#1A6B52" },
  shots: [
    {
      start: 0.0,
      end: 3.4,
      bg: "example-bg-night",
      lighting: "night",
      shot: "hero-reveal",
      chars: [
        { id: "char-hero", x: 540, mood: "stern", act: "idle", flip: false, revealOpacity: 0.15 }
      ],
      fx: ["fog-drift", "fireflies"],
      cam: "tilt-down",
      caption: 'วินาทีที่ <span class="hl-gold">ไม่มีใครคาดคิด!</span>'
    },
    {
      start: 3.4,
      end: 7.4,
      bg: "example-bg-night",
      lighting: "night",
      shot: "medium",
      chars: [
        { id: "char-hero", x: 310, mood: "stern", act: "lunge-right", flip: false, heldProp: "axe" },
        { id: "char-villain", x: 770, mood: "angry", act: "lunge-left", flip: true }
      ],
      fx: ["shake", "fog-drift", "ash"],
      cam: "punch-zoom",
      captions: [
        { at: 0.0, text: 'ทั้งสองเผชิญหน้า' },
        { at: 1.8, text: '<span class="hl-red">กลางหมอกมืด!</span>' }
      ]
    },
    {
      start: 7.4,
      end: 11.4,
      bg: "example-bg-night",
      lighting: "firelight",
      shot: "extreme-closeup",
      chars: [
        { id: "char-villain", x: 540, mood: "calm", moodShift: { at: 1.4, to: "smirk" }, act: "tremble", flip: false }
      ],
      fx: ["crimson-grade", "shock-bolts", "ash"],
      stamp: { text: "ปัง!", at: 1.5 },
      cam: "punch-zoom",
      caption: 'แต่ความจริงกลับ <span class="hl-red">หักมุมสุดขั้ว...</span>'
    },
    {
      start: 11.4,
      end: 16.0,
      bg: "example-bg-night",
      shot: "prop-hero",
      spinTo: 180,
      callouts: ["ความจริงฝั่งซ้าย!", "กับดักฝั่งขวา!"],
      fx: ["flash", "shake", "fireflies", "crimson-grade", "shockwave"],
      cam: "punch-zoom",
      caption: '<span class="hl-gold">เฉลยจุดชี้ชะตา</span> ในเสี้ยววินาที!'
    },
    {
      start: 16.0,
      end: 27.4,
      bg: "example-bg-night",
      lighting: "storm",
      shot: "closeup",
      chars: [
        { id: "char-hero", x: 540, mood: "shock", act: "recoil", flip: false }
      ],
      fx: ["flash", "shake", "slash", "rain", "crimson-grade", "shock-bolts"],
      stamp: { text: "ช็อก!", at: 0.2 },
      cam: "whip-right",
      caption: 'วินาทีชี้เป็นชี้ตาย <span class="hl-red">ที่เปลี่ยนทุกอย่าง!!</span>'
    },
    {
      start: 27.4,
      end: 30.0,
      bg: "example-bg-night",
      lighting: "night",
      shot: "cta",
      chars: [
        { id: "char-hero", x: 540, mood: "shock", act: "idle", flip: false }
      ],
      fx: ["fog-drift", "fireflies"],
      cam: "zoom-out",
      caption: ""
    }
  ]
};
