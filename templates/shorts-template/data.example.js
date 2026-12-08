/* data.example.js — Copy to data.js and fill ONLY story-specific shots!
 * Checklist when instantiating a new Short from templates/shorts-template/:
 *   1. Copy assets/: gsap.min.js, characters.js, backgrounds.js, fonts/NotoSerifThai.ttf, audio/short01.m4a
 *   2. Update index.html: #stage[data-duration] and #narration-audio[src]
 *   3. Update hyperframes.json: "name" and "duration" (must match SHORT_DATA.dur)
 *   4. Author data.js below (1.8-4.5s fast cuts; NO synthetic SFX; Preview in Studio before rendering!)
 *
 * Supported shot types : "split-vs" | "medium" | "closeup" | "prop-hero" | "cta"
 * Supported acts       : "idle" | "slide-right" | "slide-left" | "lunge-right" | "lunge-left" | "reach" | "recoil" | "jump" | "tremble"
 * Supported moods      : "calm" | "happy" | "love" | "sad" | "angry" | "shock" | "smirk" | "stern"
 * Supported lighting   : "day" | "warm" | "sunset" | "night" | "firelight" | "underwater" | "storm"
 * Supported cam        : "punch-zoom" | "whip-right" | "whip-left" | "zoom-in" | "zoom-out" | "static"
 * Supported fx         : "flash" | "shake" | "speedlines" | "embers" | "shockwave" | "crimson-grade" | "slash" | "shock-bolts"
 */
window.SHORT_DATA = {
  title: "Short 01 — Climax Scene",
  dur: 35.0,
  audioSrc: "./assets/audio/short01.m4a",
  hookTop: "บรรทัดฮุกหลัก 3-5 คำ!",
  hookBottom: "ประโยคหักมุมช็อกคนดู!",
  ctaTop: "ฟังเต็มเรื่อง 45 นาทีจบ",
  ctaSub: "กดเข้าช่องได้เลย! ▶",
  // Optional: override centerpiece SVG inside <g id="hero-prop-spin-inner"> at local origin (0, 0)
  // heroPropSvg: '<circle cx="0" cy="0" r="140" fill="#FFE45E" stroke="#1D1009" stroke-width="8" />',
  // Optional: per-character [eyeY, mouthY] map (also reads window.STORY_CONFIG?.faceY and window.FACE_Y)
  // faceY: { "char-hero": [134, 162], "char-villain": [138, 165] },
  // Optional: external scaling map for child/short canonical rigs (also reads window.CHAR_SCALE_MAP)
  // charScaleMap: { "char-kid": 0.68 },
  shots: [
    {
      start: 0.0,
      end: 3.2,
      bg: "example-bg-id",
      shot: "split-vs",
      topChar: "char-hero",
      topMood: "angry",
      botChar: "char-villain",
      botMood: "smirk",
      fx: ["flash", "shake", "speedlines", "embers", "shockwave"],
      cam: "punch-zoom",
      caption: 'วินาทีที่ <span class="hl-gold">ไม่มีใครคาดคิด!</span>'
    },
    {
      start: 3.2,
      end: 7.0,
      bg: "example-bg-id",
      shot: "medium",
      chars: [
        { id: "char-hero", x: 320, mood: "stern", act: "lunge-right", flip: false },
        { id: "char-villain", x: 750, mood: "angry", act: "lunge-left", flip: true }
      ],
      fx: ["shake", "speedlines", "embers"],
      cam: "punch-zoom",
      caption: 'ทั้งสองปะทะกัน <span class="hl-red">กลางดงเดือด!</span>'
    },
    {
      start: 7.0,
      end: 11.2,
      bg: "example-bg-night",
      lighting: "night",
      shot: "closeup",
      chars: [
        { id: "char-villain", x: 540, mood: "calm", moodShift: { at: 1.4, to: "smirk" }, act: "tremble", flip: false }
      ],
      fx: ["crimson-grade", "shock-bolts", "embers"],
      stamp: { text: "ปัง!", at: 1.5 },
      cam: "punch-zoom",
      caption: 'แต่ความจริงกลับ <span class="hl-red">หักมุมสุดขั้ว...</span>'
    },
    {
      start: 11.2,
      end: 15.8,
      bg: "example-bg-night",
      shot: "prop-hero",
      spinTo: 180,
      callouts: ["ความจริงฝั่งซ้าย!", "กับดักฝั่งขวา!"],
      fx: ["flash", "shake", "speedlines", "embers", "crimson-grade", "shockwave"],
      cam: "punch-zoom",
      caption: '<span class="hl-gold">เฉลยจุดชี้ชะตา</span> ในเสี้ยววินาที!'
    },
    {
      start: 15.8,
      end: 32.5,
      bg: "example-bg-night",
      shot: "closeup",
      chars: [
        { id: "char-hero", x: 520, mood: "shock", act: "recoil", flip: false }
      ],
      fx: ["flash", "shake", "slash", "speedlines", "embers", "crimson-grade", "shock-bolts", "shockwave"],
      stamp: { text: "ช็อก!", at: 0.2 },
      cam: "whip-right",
      caption: 'วินาทีชี้เป็นชี้ตาย <span class="hl-red">ที่เปลี่ยนทุกอย่าง!!</span>'
    },
    {
      start: 32.5,
      end: 35.0,
      bg: "example-bg-night",
      shot: "cta",
      chars: [
        { id: "char-hero", x: 540, mood: "shock", act: "idle", flip: false }
      ],
      fx: ["crimson-grade", "embers"],
      cam: "zoom-out",
      caption: ""
    }
  ]
};
