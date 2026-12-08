/* story-config.example.js — Per-story configuration for Core Engine v2 (engine.js).
   Copy to engine/story-config.js and customize for your story.
   Loaded automatically by scripts/build-series.mjs before engine.js when present. */
(function (global) {
  "use strict";

  global.STORY_CONFIG = {
    // Display title used in <title> by scripts/build-series.mjs
    title: "My Folklore Story",

    // Visual theme pack for title card styling:
    // "T1" = Classic Royal Thai Mural (indigo/crimson/gold banner)
    // "T2" = Warm Golden Folktale (warm ochre/gold parchment plaque)
    // "T3" = Dark Folklore / Horror (moonlight slate/teal & amber)
    // "T4" = Underwater / Mythic Water (deep teal/cyan & gold)
    // "T5" = Cozy Flat Storybook (warm cream rounded plaque & terracotta)
    // "T6" = Archival / Historical Chronicle (sepia parchment & charcoal)
    theme: "T1",

    // Fallback background ID when a scene omits `bg` or references an unknown bg
    defaultBg: "village-day",

    // Story-specific enum registries (validated by engine.js / validator)
    enums: {
      bg: [
        "village-day",
        "village-night",
        "riverside-day",
        "palace-hall",
        "deep-forest-night"
      ],
      crowd: [
        "villagers",
        "courtiers",
        "soldiers"
      ],
      prop: [
        "royal-throne",
        "offering-tray",
        "treasure",
        "merchant-boat",
        "bridal-bed"
      ]
    },

    // Optional [eyeY, mouthY] coordinates in viewBox="0 0 320 480" per character ID
    // (defaults to [136, 163] for any character not listed here)
    faceY: {
      "char-hero": [134, 162],
      "char-heroine": [138, 163],
      "char-child": [136, 163]
    },

    // Optional external scale multipliers anchored at GROUND = 930
    // (automatically merged with window.CharacterRig.SCALE_MAP from data-scale="...")
    charScaleMap: {
      "char-child": 0.78
    },

    // Character IDs whose default pose="action" uses "slash" instead of "point"
    warriors: [
      "char-hero"
    ],

    // 4-Zone Prop Classification (see svg-hyperframes-craft SKILL.md):
    // 1. Fixed architectural monuments injected into l-mid (never translated across shots)
    fixedAltars: [
      "royal-throne"
    ],

    // 2. Portable props that auto-offset to x=1240 when paired with a single actor at x=620
    portableProps: [
      "offering-tray",
      "treasure"
    ],

    // 3. Low floor props rendered in front of feet ONLY (y=830..965, below knees)
    floorProps: [
      "offering-tray",
      "treasure"
    ],

    // 4. Full-stage foreground hero creatures or set-pieces (char: [] or explicit staging)
    frontProps: [
      "merchant-boat",
      "bridal-bed"
    ],

    // Optional per-background lighting overrides ("day"|"warm"|"sunset"|"night"|"firelight"|"underwater"|"storm")
    bgLighting: {
      "village-day": "day",
      "village-night": "night",
      "riverside-day": "day",
      "palace-hall": "warm",
      "deep-forest-night": "night"
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
