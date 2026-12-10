/* thumb-data.example.js — Copy to thumb-data.js and customize for your 1280x720 YouTube Thumbnail!
 *
 * Supported layouts : "versus-split" | "hero-closeup" | "mystery-reveal"
 * Supported themes  : "T1" (Royal Epic) | "T2" (Warm Folktale) | "T3" (Dark Horror)
 *                   | "T4" (Archival Sepia) | "T5" (Mythic Action) | "T6" (Forest/River Legend)
 * Supported moods   : "calm" | "happy" | "love" | "sad" | "angry" | "shock" | "smirk" | "stern"
 *
 * Snapshot command (from workspace root):
 *   node .agents/skills/hyperframes/scripts/plugin-cli.mjs snapshot build/thumb01 --at 0.5 --json
 */
window.THUMB_DATA = {
  title: "YouTube Thumbnail — High-CTR Versus Split",
  layout: "versus-split",
  theme: "T1",
  bg: "example-bg-id",
  // Optional hybrid AI-painted background (local file path — zero CDN URLs!):
  // bgImage: "./assets/bg-thumb.png",

  // GIGANTIC 2-4 word shock/curiosity Hook Phrase (<= 12-16 Thai chars/line — NEVER repeat plain story title
  // and NEVER add tiny metadata pills like "93 นาที เต็มเรื่อง"; keep bottom-right x>1060, y>610 clear of YouTube duration badge!)
  hookLine1: "เผาหัวใจทิ้ง!",
  hookLine2: "หลอกโดดกองไฟ!",
  badge: "VS",

  // Large expressive close-up characters (~65-80% viewport height faces, zero dead dark space)
  leftChar: {
    id: "char-hero",
    mood: "angry",
    flip: false,
    // Optional static pose overrides (canonical 320x480 joint pivots; forearms gracefully no-op on v1 rigs):
    armRRot: -48,
    forearmRRot: -22
  },
  rightChar: {
    id: "char-villain",
    mood: "smirk",
    flip: true,
    armLRot: 28,
    forearmLRot: 18
  }

  // Optional centerpiece SVG (rendered at local origin 0,0) for "versus-split" or "mystery-reveal":
  // centerPropSvg: '<circle cx="0" cy="0" r="88" fill="#FFE45E" stroke="#1B0D07" stroke-width="8" />',
  // centerPropScale: 1.0,
  // Optional per-character [eyeY, mouthY] overrides (also reads window.STORY_CONFIG?.faceY and window.FACE_Y):
  // faceY: { "char-hero": [134, 162], "char-villain": [138, 165] },
  // Optional external scale map:
  // charScaleMap: { "char-kid": 0.78 }
};
