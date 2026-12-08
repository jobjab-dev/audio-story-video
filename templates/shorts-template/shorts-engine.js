/* shorts-engine.js — Reusable Deterministic 1080x1920 (9:16) HyperFrames Shorts Engine v2.2
 * Optical Center: (540, 900) | YouTube 2:3 Grid-Safe Hook Banner: y=215..455 | Dead-Center Subtitles: y=1350..1540 (left/right: 110px)
 * Supports 5 bespoke hook/CTA styles, custom story palettes, getComputedTextLength() auto-fit hook typography,
 * true 2.5D l-front parallax + Auto-DOF + whip-pan blur, deterministic living motion, .part-hand-prop,
 * multi-chunk phrase captions[], hookHideAfter fold-away, and ctaMode: "related-video".
 */
(function () {
  "use strict";

  const DATA = window.SHORT_DATA;
  if (!DATA || !Array.isArray(DATA.shots)) {
    throw new Error("window.SHORT_DATA with shots[] is required before loading shorts-engine.js");
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const LIGHTING_CLASSES = [
    "light-day",
    "light-warm",
    "light-sunset",
    "light-night",
    "light-firelight",
    "light-underwater",
    "light-storm"
  ];
  const RICH_MOODS = new Set(["happy", "love", "sad", "angry", "shock", "smirk", "stern"]);

  const stageEl = document.getElementById("stage");
  const audioEl = document.getElementById("narration-audio");
  const camWorld = document.getElementById("cam-world");
  const bgFar = document.getElementById("bg-far");
  const bgMid = document.getElementById("bg-mid");
  const bgNear = document.getElementById("bg-near");
  const bgFront = document.getElementById("bg-front");
  const gradeOverlay = document.getElementById("grade-overlay");
  const splitLayer = document.getElementById("split-vs-layer");
  const splitTop = document.getElementById("split-top");
  const splitBot = document.getElementById("split-bot");
  const actorLayer = document.getElementById("actor-layer");
  const heroPropLayer = document.getElementById("hero-prop-layer");
  const heroPropSpin = document.getElementById("hero-prop-spin-inner");
  const heroPropCallouts = document.getElementById("hero-prop-callouts");
  const calloutLeftText = document.getElementById("callout-left-text");
  const calloutRightText = document.getElementById("callout-right-text");
  const fxSlash = document.getElementById("fx-slash-group");
  const fxShockBolts = document.getElementById("fx-shock-bolts");
  const comicStamp = document.getElementById("comic-stamp");
  const comicStampInner = document.getElementById("comic-stamp-inner");
  const comicStampText = document.getElementById("comic-stamp-text");
  const flashOverlay = document.getElementById("flash-overlay");
  const hookBanner = document.getElementById("hook-banner");
  const hookLine1 = document.getElementById("hook-line-1");
  const hookLine2 = document.getElementById("hook-line-2");
  const hookRule = document.getElementById("hook-rule");
  const hookPillGroup = document.getElementById("hook-pill-group");
  const hookPillInner = document.getElementById("hook-pill-inner");
  const hookPillOuter = document.getElementById("hook-pill-outer");
  const subtitleBox = document.getElementById("subtitle-box");
  const ctaCard = document.getElementById("cta-card");
  const ctaTopText = document.getElementById("cta-top-text");
  const ctaSubText = document.getElementById("cta-sub-text");
  const relatedVideoCta = document.getElementById("related-video-cta");
  const relatedVideoText = document.getElementById("related-video-text");
  const rvArrow = relatedVideoCta ? relatedVideoCta.querySelector(".rv-arrow") : null;
  const canvas = document.getElementById("fx-canvas");
  const ctx = canvas.getContext("2d");

  // Populate dynamic metadata & copy from window.SHORT_DATA
  if (DATA.title) document.title = DATA.title;
  if (stageEl && DATA.dur) stageEl.setAttribute("data-duration", String(DATA.dur));
  if (audioEl && DATA.audioSrc) audioEl.setAttribute("src", DATA.audioSrc);

  // Bespoke Hook, CTA & Palette Visual Identity (Anti-Template Originality!)
  const HOOK_PRESETS = {
    "cinematic-serif": {
      primary: "#F5F2E6", accent: "#FFE45E", stroke: "#140B08", rule: "#E8C36A",
      showPill: false, tilt: 0,
      ctaBg: "rgba(18, 12, 8, 0.92)", ctaBorder: "#E8C36A", ctaTop: "#F5F2E6", ctaBtnBg: "#8F3224", ctaBtnText: "#FFFDF5"
    },
    "ghost-mist": {
      primary: "#F5F2E6", accent: "#6CF0BE", stroke: "#061417", rule: "#E8C36A",
      showPill: false, tilt: 0,
      ctaBg: "rgba(7, 20, 22, 0.92)", ctaBorder: "#6CF0BE", ctaTop: "#F5F2E6", ctaBtnBg: "#1A6B52", ctaBtnText: "#FFFDF5"
    },
    "parchment-plaque": {
      primary: "#FFF8E6", accent: "#3D1E10", stroke: "#2E1A10", rule: "#D4892A",
      showPill: true, pillBg: "#FFF6E0", pillStroke: "#D4892A", pillOuter: "#2E1A10", tilt: 0,
      ctaBg: "rgba(255, 246, 224, 0.95)", ctaBorder: "#D4892A", ctaTop: "#3D1E10", ctaBtnBg: "#B8422A", ctaBtnText: "#FFFDF5"
    },
    "noir-accent": {
      primary: "#FFFFFF", accent: "#FF6B5E", stroke: "#0B0B0D", rule: "#C92A22",
      showPill: false, tilt: 0,
      ctaBg: "rgba(14, 14, 18, 0.94)", ctaBorder: "#C92A22", ctaTop: "#FFFFFF", ctaBtnBg: "#C92A22", ctaBtnText: "#FFFFFF"
    },
    "comic-ribbon": {
      primary: "#FFE45E", accent: "#FFFFFF", stroke: "#1D1009", rule: "#FFE45E",
      showPill: true, pillBg: "#B82924", pillStroke: "#FFE45E", pillOuter: "#1D1009", tilt: -1.4,
      ctaBg: "rgba(20, 10, 6, 0.92)", ctaBorder: "#FFE45E", ctaTop: "#FFE45E", ctaBtnBg: "#B82924", ctaBtnText: "#FFFDF5"
    }
  };

  const hookStyle = HOOK_PRESETS[DATA.hookStyle] ? DATA.hookStyle : "cinematic-serif";
  const pal = Object.assign({}, HOOK_PRESETS[hookStyle], DATA.palette || {});

  if (hookBanner) {
    hookBanner.className = "hook-style-" + hookStyle;
  }
  if (ctaCard) {
    ctaCard.style.setProperty("--cta-bg", pal.ctaBg);
    ctaCard.style.setProperty("--cta-border", pal.ctaBorder);
    ctaCard.style.setProperty("--cta-top-color", pal.ctaTop || pal.accent);
    ctaCard.style.setProperty("--cta-btn-bg", pal.ctaBtnBg);
    ctaCard.style.setProperty("--cta-btn-text", pal.ctaBtnText || "#FFFDF5");
  }
  if (relatedVideoCta) {
    relatedVideoCta.style.setProperty("--cta-bg", pal.ctaBg);
    relatedVideoCta.style.setProperty("--cta-border", pal.ctaBorder);
    relatedVideoCta.style.setProperty("--cta-btn-bg", pal.ctaBtnBg);
    relatedVideoCta.style.setProperty("--cta-btn-text", pal.ctaBtnText || "#FFFDF5");
    if (relatedVideoText && typeof DATA.relatedVideoText === "string") {
      relatedVideoText.textContent = DATA.relatedVideoText;
    }
  }
  if (splitTop && pal.splitTopBg) splitTop.style.background = pal.splitTopBg;
  if (splitBot && pal.splitBotBg) splitBot.style.background = pal.splitBotBg;

  if (hookLine1 && typeof DATA.hookTop === "string") {
    hookLine1.textContent = DATA.hookTop;
    hookLine1.setAttribute("fill", pal.primary);
    hookLine1.setAttribute("stroke", pal.stroke);
    if (DATA.hookTopSize) hookLine1.setAttribute("font-size", String(DATA.hookTopSize));
  }
  if (hookRule) {
    hookRule.setAttribute("stroke", pal.rule);
    hookRule.setAttribute("opacity", pal.showPill ? "0" : "0.85");
  }
  if (hookPillGroup) {
    const rot = pal.tilt ? ` rotate(${pal.tilt})` : "";
    hookPillGroup.setAttribute("transform", `translate(540, ${pal.showPill ? 178 : 170})${rot}`);
  }
  if (hookPillInner && hookPillOuter) {
    hookPillInner.setAttribute("opacity", pal.showPill ? "1" : "0");
    hookPillOuter.setAttribute("opacity", pal.showPill ? "1" : "0");
    if (pal.pillBg) hookPillInner.setAttribute("fill", pal.pillBg);
    if (pal.pillStroke) hookPillInner.setAttribute("stroke", pal.pillStroke);
    if (pal.pillOuter) hookPillOuter.setAttribute("stroke", pal.pillOuter);
  }
  if (hookLine2 && typeof DATA.hookBottom === "string") {
    hookLine2.textContent = DATA.hookBottom;
    hookLine2.setAttribute("fill", pal.accent);
    hookLine2.setAttribute("stroke", pal.showPill && hookStyle === "parchment-plaque" ? "none" : pal.stroke);
    if (DATA.hookBottomSize) hookLine2.setAttribute("font-size", String(DATA.hookBottomSize));
    if (hookPillGroup && DATA.hookBottom.trim() === "") {
      hookPillGroup.setAttribute("opacity", "0");
    }
  }

  // Auto-fit Hook typography + dynamic pill sizing so text NEVER overflows YouTube Shorts 2:3 thumbnails!
  function fitHookText() {
    function clampLine(el, maxW, minSize) {
      if (!el || !el.textContent || typeof el.getComputedTextLength !== "function") return 0;
      let fs = parseFloat(el.getAttribute("font-size")) || 72;
      let w = el.getComputedTextLength();
      if (w > maxW && w > 0) {
        fs = Math.max(minSize, Math.floor((fs * maxW) / w));
        el.setAttribute("font-size", String(fs));
        w = el.getComputedTextLength();
      }
      return w;
    }
    clampLine(hookLine1, 820, 44);
    const w2 = clampLine(hookLine2, pal.showPill ? 740 : 820, 40);
    if (pal.showPill && hookPillInner && hookPillOuter && w2 > 0) {
      const boxW = Math.min(860, Math.max(420, Math.ceil(w2 + 96)));
      hookPillInner.setAttribute("x", String(-boxW / 2));
      hookPillInner.setAttribute("width", String(boxW));
      hookPillOuter.setAttribute("x", String(-(boxW + 10) / 2));
      hookPillOuter.setAttribute("width", String(boxW + 10));
    }
  }
  fitHookText();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(fitHookText);
  }

  if (ctaTopText && typeof DATA.ctaTop === "string") ctaTopText.textContent = DATA.ctaTop;
  if (ctaSubText && typeof DATA.ctaSub === "string") ctaSubText.textContent = DATA.ctaSub;

  // Optional custom centerpiece hero prop SVG (rendered at local origin 0,0 inside #hero-prop-spin-inner)
  if (DATA.heroPropSvg && heroPropSpin) {
    heroPropSpin.innerHTML = DATA.heroPropSvg;
  }
  const heroPropGlint = document.getElementById("hero-prop-glint");

  // Deterministic PRNG for backgrounds & canvas particles
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Pre-generate deterministic embers & speedline rays
  const rand = mulberry32(DATA.seed || 20261208);
  const EMBERS = Array.from({ length: 48 }, () => ({
    x0: rand() * 1080,
    y0: rand() * 1920,
    vx: (rand() - 0.5) * 90,
    vy: -(110 + rand() * 210),
    r: 2.5 + rand() * 5.5,
    phase: rand() * Math.PI * 2,
    gold: rand() > 0.35
  }));

  const SPEED_RAYS = Array.from({ length: 44 }, (_, i) => ({
    angle: (i / 44) * Math.PI * 2 + (rand() - 0.5) * 0.05,
    innerR: 290 + rand() * 160,
    width: 0.012 + rand() * 0.022,
    alpha: 0.25 + rand() * 0.45,
    gold: rand() > 0.65
  }));

  // Resolve per-character [eyeY, mouthY] in canonical 320x480 rig coordinates
  function getFaceY(charId) {
    const map =
      (DATA.faceY && DATA.faceY[charId]) ||
      (window.STORY_CONFIG && window.STORY_CONFIG.faceY && window.STORY_CONFIG.faceY[charId]) ||
      (window.FACE_Y && window.FACE_Y[charId]);
    return Array.isArray(map) && map.length >= 2 ? map : [138, 164];
  }

  // Build rich FACE_Y-aware SVG mood group (blush, heart, tears, sweat, angry-vein, expressive brows & mouth)
  function buildMoodMarkup(charId, mood) {
    const fy = getFaceY(charId);
    const ey = fy[0];
    const my = fy[1];
    const by = ey - 13;
    let h = "";
    if (mood === "happy") {
      h += `<ellipse cx="131" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.44"/>`;
      h += `<ellipse cx="189" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.44"/>`;
      h += `<path d="M128,${by} Q140,${by - 8} 151,${by - 1}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path d="M169,${by - 1} Q180,${by - 8} 192,${by}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M145,${my - 1} Q160,${my + 13} 175,${my - 1}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
    } else if (mood === "love") {
      h += `<ellipse cx="130" cy="${ey + 13}" rx="12" ry="6.5" fill="#f06292" opacity="0.54"/>`;
      h += `<ellipse cx="190" cy="${ey + 13}" rx="12" ry="6.5" fill="#f06292" opacity="0.54"/>`;
      h += `<path d="M128,${by + 1} Q140,${by - 6} 151,${by - 2}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path d="M169,${by - 2} Q180,${by - 6} 192,${by + 1}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M148,${my} Q160,${my + 10} 172,${my}" fill="none" stroke="#8C2F2B" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path class="mood-accent" d="M210,${ey - 12} C210,${ey - 18} 218,${ey - 18} 218,${ey - 12} C218,${ey - 6} 210,${ey} 210,${ey} C210,${ey} 202,${ey - 6} 202,${ey - 12} C202,${ey - 18} 210,${ey - 18} 210,${ey - 12} Z" fill="#f48fb1" opacity="0.9"/>`;
    } else if (mood === "sad") {
      h += `<path d="M128,${by + 4} Q140,${by - 1} 152,${by - 5}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 5} Q180,${by - 1} 192,${by + 4}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M147,${my + 6} Q160,${my - 5} 173,${my + 6}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path class="mood-tear" d="M137,${ey + 8} Q133,${ey + 18} 137,${ey + 21} Q141,${ey + 18} 137,${ey + 8} Z" fill="#81d4fa" stroke="#29b6f6" stroke-width="1" opacity="0.92"/>`;
      h += `<path class="mood-tear" d="M183,${ey + 8} Q179,${ey + 18} 183,${ey + 21} Q187,${ey + 18} 183,${ey + 8} Z" fill="#81d4fa" stroke="#29b6f6" stroke-width="1" opacity="0.92"/>`;
    } else if (mood === "angry") {
      h += `<path d="M126,${by - 6} L154,${by + 6}" fill="none" stroke="#2A1B14" stroke-width="4.8" stroke-linecap="round"/>`;
      h += `<path d="M194,${by - 6} L166,${by + 6}" fill="none" stroke="#2A1B14" stroke-width="4.8" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M145,${my + 4} Q160,${my - 8} 175,${my + 4} Q160,${my + 12} 145,${my + 4} Z" fill="#6b1a18" stroke="#2A1B14" stroke-width="3"/>`;
      h += `<path class="mood-accent" d="M196,${by - 12} L204,${by - 4} M204,${by - 12} L196,${by - 4}" stroke="#c62828" stroke-width="3.2" stroke-linecap="round" opacity="0.9"/>`;
    } else if (mood === "shock") {
      h += `<path d="M127,${by - 5} Q140,${by - 14} 152,${by - 4}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 4} Q180,${by - 14} 193,${by - 5}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<ellipse class="mood-mouth" cx="160" cy="${my + 3}" rx="9" ry="10.5" fill="#5D221F" stroke="#2A1B14" stroke-width="3"/>`;
      h += `<path class="mood-tear" d="M198,${ey - 10} Q193,${ey + 2} 198,${ey + 6} Q203,${ey + 2} 198,${ey - 10} Z" fill="#81d4fa" stroke="#0288d1" stroke-width="1.2" opacity="0.92"/>`;
    } else if (mood === "smirk") {
      h += `<path d="M128,${by + 1} Q140,${by - 2} 152,${by + 2}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 2} Q180,${by - 11} 192,${by - 2}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M145,${my + 3} Q162,${my + 6} 177,${my - 6}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
    } else if (mood === "stern") {
      h += `<path d="M127,${by + 1} L153,${by + 4}" fill="none" stroke="#2A1B14" stroke-width="4.4" stroke-linecap="round"/>`;
      h += `<path d="M167,${by + 4} L193,${by + 1}" fill="none" stroke="#2A1B14" stroke-width="4.4" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M146,${my + 2} L174,${my + 2}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
    }
    return h;
  }

  // Pre-mount deterministic mood layers (initial + any moodShift target) on an actor's .part-head
  function mountMoodLayers(svgEl, charId, moods) {
    const head = svgEl ? svgEl.querySelector(".part-head") : null;
    if (!head) return { baseFaceEls: [], moodGroups: {} };

    const baseFaceEls = Array.from(head.querySelectorAll('[class*="part-mouth-"], [class*="part-brow"]'));
    const moodGroups = {};
    const uniqueMoods = Array.from(new Set((moods || []).filter((m) => RICH_MOODS.has(m))));

    uniqueMoods.forEach((m) => {
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "part-mood mood-" + m);
      g.setAttribute("opacity", "0");
      g.innerHTML = buildMoodMarkup(charId, m);
      head.appendChild(g);
      moodGroups[m] = g;
    });

    return { baseFaceEls, moodGroups };
  }

  // Schedule exact mood visibility via GSAP timeline .set() (100% seek-reversible)
  function scheduleMoodOnTimeline(tl, actor, mood, time) {
    if (!actor || !actor.moodGroups) return;
    const isCalm = !mood || mood === "calm" || !actor.moodGroups[mood];
    if (actor.baseFaceEls.length) {
      tl.set(actor.baseFaceEls, { opacity: isCalm ? 1 : 0 }, time);
    }
    Object.keys(actor.moodGroups).forEach((m) => {
      tl.set(actor.moodGroups[m], { opacity: !isCalm && m === mood ? 1 : 0 }, time);
    });
  }

  // Enforce exact mood visibility directly inside syncToTime(t) for arbitrary forward/backward seeks
  function enforceActorMood(actor, mood) {
    if (!actor || !actor.moodGroups) return;
    const isCalm = !mood || mood === "calm" || !actor.moodGroups[mood];
    if (actor.baseFaceEls.length) {
      gsap.set(actor.baseFaceEls, { opacity: isCalm ? 1 : 0 });
    }
    Object.keys(actor.moodGroups).forEach((m) => {
      gsap.set(actor.moodGroups[m], { opacity: !isCalm && m === mood ? 1 : 0 });
    });
  }

  // Respect canonical child/short scaling map (if story defines CHAR_SCALE_MAP or DATA.charScaleMap)
  function getCharScale(charId, explicitScale) {
    if (typeof explicitScale === "number") return explicitScale;
    const map =
      DATA.charScaleMap ||
      (window.STORY_CONFIG && window.STORY_CONFIG.charScaleMap) ||
      window.CHAR_SCALE_MAP ||
      (window.CharacterRig && window.CharacterRig.SCALE_MAP);
    return map && typeof map[charId] === "number" ? map[charId] : 1.0;
  }

  // Mount a character inside a foot-anchored wrapper (320x480) with pre-mounted mood layers & optional heldProp
  function createActor(charId, initialMood, flip, extraMoods, heldProp) {
    const wrap = document.createElement("div");
    wrap.className = "actor-wrap";
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 320 480");
    wrap.appendChild(svg);
    window.CharacterRig.mount(svg, charId);
    svg.querySelectorAll(".part-hand-prop").forEach((el) => {
      const match = Boolean(heldProp && el.getAttribute("data-prop") === heldProp);
      gsap.set(el, { opacity: match ? 1 : 0 });
    });
    const moodList = [initialMood].concat(extraMoods || []);
    const { baseFaceEls, moodGroups } = mountMoodLayers(svg, charId, moodList);
    const actor = { wrap, svg, charId, initialMood: initialMood || "calm", baseFaceEls, moodGroups };
    enforceActorMood(actor, actor.initialMood);
    if (flip) {
      svg.style.transform = "scaleX(-1)";
    }
    return actor;
  }

  // Deterministic living motion (breathing, head micro-sway, ~3.4s blinks, hair/sabai sway, forearm breath)
  function scheduleLivingMotion(tl, actor, start, end, seed, skipArmBreath) {
    const spanDur = end - start;
    if (!actor || !actor.svg || spanDur < 0.35) return;
    const r = mulberry32(seed);
    const torso = actor.svg.querySelector(".part-torso");
    const head = actor.svg.querySelector(".part-head");
    const hairBack = actor.svg.querySelector(".part-hair-back");
    const sabaiTail = actor.svg.querySelector(".part-sabai-tail");
    const forearmL = actor.svg.querySelector(".part-forearm-l");
    const forearmR = actor.svg.querySelector(".part-forearm-r");
    const eyes = actor.svg.querySelectorAll(".part-eyes, .part-eye-l, .part-eye-r");

    if (torso) {
      const cyc = 1.45 + r() * 0.45;
      const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
      tl.fromTo(
        torso,
        { scaleY: 1.0, svgOrigin: "160 320" },
        { scaleY: 1.018, svgOrigin: "160 320", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
        start
      );
    }
    if (head) {
      const cyc = 1.7 + r() * 0.5;
      const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
      tl.fromTo(
        head,
        { rotation: -1.6, svgOrigin: "160 185" },
        { rotation: 1.6, svgOrigin: "160 185", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
        start
      );
    }
    if (hairBack) {
      const cyc = 1.6 + r() * 0.4;
      const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
      tl.fromTo(
        hairBack,
        { rotation: -2.8, svgOrigin: "160 150" },
        { rotation: 2.8, svgOrigin: "160 150", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
        start
      );
    }
    if (sabaiTail) {
      const cyc = 1.5 + r() * 0.4;
      const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
      tl.fromTo(
        sabaiTail,
        { rotation: -3.6, svgOrigin: "126 212" },
        { rotation: 3.6, svgOrigin: "126 212", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
        start
      );
    }
    if (!skipArmBreath) {
      if (forearmL) {
        const cyc = 1.8 + r() * 0.4;
        const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
        tl.fromTo(
          forearmL,
          { rotation: -2.5, svgOrigin: "104 256" },
          { rotation: 2.5, svgOrigin: "104 256", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
          start
        );
      }
      if (forearmR) {
        const cyc = 1.9 + r() * 0.4;
        const reps = Math.max(0, Math.floor(spanDur / (cyc * 2)) - 1);
        tl.fromTo(
          forearmR,
          { rotation: 2.5, svgOrigin: "216 256" },
          { rotation: -2.5, svgOrigin: "216 256", duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false },
          start
        );
      }
    }
    if (eyes.length) {
      let bt = start + 0.8 + r() * 1.1;
      while (bt < end - 0.25) {
        tl.to(eyes, { scaleY: 0.08, transformOrigin: "50% 50%", duration: 0.07, ease: "power2.in" }, bt);
        tl.to(eyes, { scaleY: 1, transformOrigin: "50% 50%", duration: 0.09, ease: "power2.out" }, bt + 0.07);
        bt += 3.1 + r() * 0.7;
      }
    }
  }

  // Render deterministic 4-layer (far, mid, near, front) background SVG
  function buildBgLayers(bgId, idx) {
    const bgLib = window.KCBackgrounds || window.StoryBackgrounds;
    if (!bgLib || typeof bgLib.build !== "function") return { far: "", mid: "", near: "", front: "" };
    const built = bgLib.build(bgId, mulberry32(1000 + idx * 77), "sh" + idx + "_");
    return {
      far: built.far || "",
      mid: built.mid || "",
      near: built.near || "",
      front: built.front || ""
    };
  }

  function resolveShotLighting(sh) {
    const raw =
      sh.lighting ||
      (DATA.bgLighting && DATA.bgLighting[sh.bg]) ||
      (window.STORY_CONFIG && window.STORY_CONFIG.bgLighting && window.STORY_CONFIG.bgLighting[sh.bg]) ||
      "";
    if (!raw) return "";
    const cls = "light-" + raw;
    return LIGHTING_CLASSES.indexOf(cls) > -1 ? cls : "";
  }

  function applyActorLighting(lightClass) {
    if (!actorLayer) return;
    LIGHTING_CLASSES.forEach((cls) => {
      if (cls !== lightClass) actorLayer.classList.remove(cls);
    });
    if (lightClass) actorLayer.classList.add(lightClass);
  }

  const shotContainers = [];
  const master = gsap.timeline({ paused: true });
  const BG_PAR = { far: 0.5, mid: 0.78, near: 1.0, front: 1.26 };

  if (relatedVideoCta) {
    master.set(relatedVideoCta, { opacity: 0, y: 20 }, 0);
  }
  if (hookBanner && typeof DATA.hookHideAfter === "number" && DATA.hookHideAfter > 0) {
    master.set(hookBanner, { opacity: 1, y: 0 }, 0);
    master.fromTo(
      hookBanner,
      { opacity: 1, y: 0 },
      { opacity: 0, y: -24, duration: 0.45, ease: "power2.in", immediateRender: false },
      DATA.hookHideAfter
    );
  }

  DATA.shots.forEach((sh, idx) => {
    const dur = sh.end - sh.start;
    const fxSet = new Set(sh.fx || []);
    const shotMoodActors = [];

    // Per-shot 4-layer 2.5D background holders (far/mid/near behind actors, front IN FRONT of actors!)
    const builtBg = buildBgLayers(sh.bg, idx);
    const makeHolder = (parent, html) => {
      const h = document.createElement("div");
      h.style.cssText = "position:absolute;inset:0;opacity:0;";
      h.innerHTML = html;
      if (parent) parent.appendChild(h);
      return h;
    };
    const farHolder = makeHolder(bgFar, builtBg.far);
    const midHolder = makeHolder(bgMid, builtBg.mid);
    const nearHolder = makeHolder(bgNear, builtBg.near);
    const frontHolder = makeHolder(bgFront, builtBg.front);
    const bgHolders = [farHolder, midHolder, nearHolder, frontHolder];

    const shotActors = document.createElement("div");
    shotActors.style.cssText = "position:absolute;inset:0;opacity:0;";
    actorLayer.appendChild(shotActors);

    // Activate shot visibility on [sh.start, sh.end)
    master.set(bgHolders, { opacity: 1 }, sh.start);
    master.set(shotActors, { opacity: 1 }, sh.start);
    if (idx < DATA.shots.length - 1) {
      master.set(bgHolders, { opacity: 0 }, sh.end);
      master.set(shotActors, { opacity: 0 }, sh.end);
    }

    // Subtle 2.5D parallax drift across bg layers
    const driftX = sh.cam === "whip-right" ? -42 : sh.cam === "whip-left" ? 42 : (idx % 2 === 0 ? -24 : 24);
    const driftY = sh.cam === "tilt-down" ? -28 : sh.cam === "tilt-up" ? 28 : 0;
    [
      [farHolder, BG_PAR.far],
      [midHolder, BG_PAR.mid],
      [nearHolder, BG_PAR.near],
      [frontHolder, BG_PAR.front]
    ].forEach(([holder, mult]) => {
      master.fromTo(
        holder,
        { x: -driftX * 0.35 * mult, y: -driftY * 0.35 * mult },
        { x: driftX * 0.65 * mult, y: driftY * 0.65 * mult, duration: Math.max(0.1, dur), ease: "none", immediateRender: false },
        sh.start
      );
    });

    // Crimson dramatic grade
    master.to(gradeOverlay, { opacity: fxSet.has("crimson-grade") ? 1 : 0, duration: 0.22, overwrite: "auto" }, sh.start);

    // Shot type: Split-Screen VS vs Hero Prop Spin vs Character Stage vs CTA
    if (sh.shot === "split-vs") {
      const splitHolderTop = document.createElement("div");
      splitHolderTop.style.cssText = "position:absolute;inset:0;opacity:0;";
      const splitHolderBot = document.createElement("div");
      splitHolderBot.style.cssText = "position:absolute;inset:0;opacity:0;";

      const topActor = createActor(sh.topChar, sh.topMood, false);
      topActor.wrap.style.left = "170px";
      topActor.wrap.style.top = "830px";
      gsap.set(topActor.wrap, { scale: 1.85 * getCharScale(sh.topChar, sh.topScale) });
      splitHolderTop.appendChild(topActor.wrap);

      const botActor = createActor(sh.botChar, sh.botMood, true);
      botActor.wrap.style.left = "590px";
      botActor.wrap.style.top = "1270px";
      gsap.set(botActor.wrap, { scale: 1.85 * getCharScale(sh.botChar, sh.botScale) });
      splitHolderBot.appendChild(botActor.wrap);

      splitTop.appendChild(splitHolderTop);
      splitBot.appendChild(splitHolderBot);

      master.set([splitLayer, splitHolderTop, splitHolderBot], { opacity: 1 }, sh.start);
      master.fromTo(topActor.wrap, { x: -160 }, { x: 20, duration: 0.42, ease: "power3.out" }, sh.start);
      master.fromTo(botActor.wrap, { x: 160 }, { x: -20, duration: 0.42, ease: "power3.out" }, sh.start);
      master.to(topActor.wrap, { x: 52, duration: Math.max(0.1, dur - 0.42), ease: "none" }, sh.start + 0.42);
      master.to(botActor.wrap, { x: -52, duration: Math.max(0.1, dur - 0.42), ease: "none" }, sh.start + 0.42);
      scheduleLivingMotion(master, topActor, sh.start + 0.45, sh.end, 3001 + idx * 31, false);
      scheduleLivingMotion(master, botActor, sh.start + 0.45, sh.end, 3017 + idx * 31, false);
      master.set([splitLayer, splitHolderTop, splitHolderBot], { opacity: 0 }, sh.end);
    } else if (sh.shot === "prop-hero" || sh.shot === "dagger-hero") {
      const targetRot = typeof sh.spinTo === "number" ? sh.spinTo : 180;
      const callouts = Array.isArray(sh.callouts) ? sh.callouts : null;

      master.set(heroPropLayer, { opacity: 1 }, sh.start);
      master.set(heroPropCallouts, { opacity: 0 }, sh.start);
      master.fromTo(
        heroPropSpin,
        { rotation: 0, scale: 0.72, svgOrigin: "0 0" },
        { rotation: targetRot, scale: 1.08, duration: 0.65, ease: "back.out(1.45)", svgOrigin: "0 0" },
        sh.start + 0.12
      );
      master.to(heroPropSpin, { scale: 1.15, duration: Math.max(0.2, dur - 0.8), ease: "sine.inOut", svgOrigin: "0 0" }, sh.start + 0.8);
      if (heroPropGlint) {
        master.fromTo(heroPropGlint, { opacity: 0, x: -140 }, { opacity: 0.9, x: 180, duration: 0.45, ease: "power2.out" }, sh.start + 0.62);
        master.to(heroPropGlint, { opacity: 0, duration: 0.2 }, sh.start + 1.08);
      }
      if (callouts && callouts.length >= 2) {
        master.call(() => {
          if (calloutLeftText) calloutLeftText.textContent = callouts[0] || "";
          if (calloutRightText) calloutRightText.textContent = callouts[1] || "";
        }, [], sh.start + 0.01);
        master.fromTo(heroPropCallouts, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.32, ease: "back.out(1.7)" }, sh.start + 0.78);
      }
      master.set(heroPropLayer, { opacity: 0 }, sh.end);
    } else {
      // Mount 1-2 focal characters cleanly centered in Hero Visual Stage (y=455..1345, optical center (540, 900))
      const isExtreme = sh.shot === "extreme-closeup";
      const isClose = sh.shot === "closeup";
      const isHeroReveal = sh.shot === "hero-reveal" || sh.shot === "world-pan";
      const shotScale = isExtreme ? 3.10 : isClose ? 2.45 : isHeroReveal ? 1.80 : 1.90;
      const baseTop = isExtreme ? 1310 : isClose ? 1070 : isHeroReveal ? 875 : 890;
      const charList = sh.chars || [];

      charList.forEach((c, cIdx) => {
        const baseScale = shotScale * getCharScale(c.id, c.scale);
        const shiftTo = c.moodShift && c.moodShift.to ? c.moodShift.to : null;
        const actor = createActor(c.id, c.mood, c.flip, shiftTo ? [shiftTo] : [], c.heldProp || null);
        const defaultX = charList.length === 1 ? 540 : (cIdx === 0 ? 310 : 770);
        const cx = typeof c.x === "number" ? c.x : defaultX;
        actor.wrap.style.left = (cx - 160) + "px";
        actor.wrap.style.top = (typeof c.y === "number" ? c.y : baseTop) + "px";
        if (isHeroReveal && c.revealOpacity !== undefined) {
          master.fromTo(
            actor.wrap,
            { opacity: c.revealOpacity },
            { opacity: 1, duration: Math.min(1.6, dur * 0.65), ease: "power2.out" },
            sh.start
          );
        }
        shotActors.appendChild(actor.wrap);

        const head = actor.svg.querySelector(".part-head");
        const torso = actor.svg.querySelector(".part-torso");
        const armL = actor.svg.querySelector(".part-arm-l");
        const armR = actor.svg.querySelector(".part-arm-r");
        const forearmL = actor.svg.querySelector(".part-forearm-l");
        const forearmR = actor.svg.querySelector(".part-forearm-r");

        // Snappy amplified acting motions (strictly obeying canonical 320x480 joint pivots!)
        if (c.act === "slide-right") {
          master.fromTo(
            actor.wrap,
            { x: 260, scaleX: baseScale * 1.06, scaleY: baseScale * 0.93 },
            { x: 0, scaleX: baseScale, scaleY: baseScale, duration: 0.48, ease: "back.out(1.4)" },
            sh.start
          );
        } else if (c.act === "slide-left") {
          master.fromTo(
            actor.wrap,
            { x: -260, scaleX: baseScale * 1.06, scaleY: baseScale * 0.93 },
            { x: 0, scaleX: baseScale, scaleY: baseScale, duration: 0.48, ease: "back.out(1.4)" },
            sh.start
          );
        } else if (c.act === "lunge-right") {
          master.fromTo(
            actor.wrap,
            { x: -120, scaleX: baseScale * 1.07, scaleY: baseScale * 0.92 },
            { x: 35, scaleX: baseScale, scaleY: baseScale, duration: 0.36, ease: "power3.out" },
            sh.start
          );
          if (armR) master.fromTo(armR, { rotation: 0, svgOrigin: "202 220" }, { rotation: -62, duration: 0.32, ease: "back.out(1.8)", svgOrigin: "202 220" }, sh.start);
          if (forearmR) master.fromTo(forearmR, { rotation: 0, svgOrigin: "216 256" }, { rotation: -26, duration: 0.30, ease: "back.out(1.8)", svgOrigin: "216 256" }, sh.start + 0.04);
          if (forearmL) master.fromTo(forearmL, { rotation: 0, svgOrigin: "104 256" }, { rotation: 18, duration: 0.32, ease: "power2.out", svgOrigin: "104 256" }, sh.start);
          if (torso) master.fromTo(torso, { rotation: 0, svgOrigin: "160 320" }, { rotation: 8, duration: 0.32, ease: "power2.out", svgOrigin: "160 320" }, sh.start);
        } else if (c.act === "lunge-left") {
          master.fromTo(
            actor.wrap,
            { x: 120, scaleX: baseScale * 1.07, scaleY: baseScale * 0.92 },
            { x: -35, scaleX: baseScale, scaleY: baseScale, duration: 0.36, ease: "power3.out" },
            sh.start
          );
          if (armR) master.fromTo(armR, { rotation: 0, svgOrigin: "202 220" }, { rotation: -58, duration: 0.32, ease: "back.out(1.8)", svgOrigin: "202 220" }, sh.start);
          if (forearmR) master.fromTo(forearmR, { rotation: 0, svgOrigin: "216 256" }, { rotation: -24, duration: 0.30, ease: "back.out(1.8)", svgOrigin: "216 256" }, sh.start + 0.04);
          if (forearmL) master.fromTo(forearmL, { rotation: 0, svgOrigin: "104 256" }, { rotation: 16, duration: 0.32, ease: "power2.out", svgOrigin: "104 256" }, sh.start);
          if (torso) master.fromTo(torso, { rotation: 0, svgOrigin: "160 320" }, { rotation: 8, duration: 0.32, ease: "power2.out", svgOrigin: "160 320" }, sh.start);
        } else if (c.act === "reach") {
          master.fromTo(
            actor.wrap,
            { scaleX: baseScale * 0.96, scaleY: baseScale * 1.04 },
            { scaleX: baseScale * 1.05, scaleY: baseScale * 1.05, x: 28, duration: dur, ease: "power1.out" },
            sh.start
          );
          if (armR) master.fromTo(armR, { rotation: -10, svgOrigin: "202 220" }, { rotation: -84, duration: 0.45, ease: "power3.out", svgOrigin: "202 220" }, sh.start + 0.1);
          if (forearmR) master.fromTo(forearmR, { rotation: -6, svgOrigin: "216 256" }, { rotation: -18, duration: 0.42, ease: "power3.out", svgOrigin: "216 256" }, sh.start + 0.14);
          if (head) master.fromTo(head, { rotation: 0, svgOrigin: "160 185" }, { rotation: 5, duration: 0.4, ease: "power2.out", svgOrigin: "160 185" }, sh.start + 0.1);
        } else if (c.act === "recoil") {
          master.fromTo(
            actor.wrap,
            { x: 40, scaleX: baseScale * 0.94, scaleY: baseScale * 1.07 },
            { x: -38, scaleX: baseScale, scaleY: baseScale, duration: 0.35, ease: "back.out(1.6)" },
            sh.start
          );
          if (head) master.fromTo(head, { rotation: 0, svgOrigin: "160 185" }, { rotation: -9, duration: 0.28, ease: "power3.out", svgOrigin: "160 185" }, sh.start);
          if (armL) master.fromTo(armL, { rotation: 0, svgOrigin: "118 220" }, { rotation: 46, duration: 0.3, ease: "back.out(1.5)", svgOrigin: "118 220" }, sh.start);
          if (armR) master.fromTo(armR, { rotation: 0, svgOrigin: "202 220" }, { rotation: -46, duration: 0.3, ease: "back.out(1.5)", svgOrigin: "202 220" }, sh.start);
          if (forearmL) master.fromTo(forearmL, { rotation: 0, svgOrigin: "104 256" }, { rotation: 32, duration: 0.28, ease: "back.out(1.6)", svgOrigin: "104 256" }, sh.start + 0.03);
          if (forearmR) master.fromTo(forearmR, { rotation: 0, svgOrigin: "216 256" }, { rotation: -32, duration: 0.28, ease: "back.out(1.6)", svgOrigin: "216 256" }, sh.start + 0.03);
        } else if (c.act === "jump") {
          master.fromTo(
            actor.wrap,
            { y: 0, scaleX: baseScale * 1.08, scaleY: baseScale * 0.9 },
            { y: -64, scaleX: baseScale * 0.94, scaleY: baseScale * 1.07, duration: 0.24, ease: "power2.out" },
            sh.start
          );
          master.to(actor.wrap, { y: 0, scaleX: baseScale, scaleY: baseScale, duration: 0.28, ease: "bounce.out" }, sh.start + 0.24);
          if (armL) master.fromTo(armL, { rotation: 0, svgOrigin: "118 220" }, { rotation: 64, duration: 0.26, ease: "back.out(1.8)", svgOrigin: "118 220" }, sh.start);
          if (armR) master.fromTo(armR, { rotation: 0, svgOrigin: "202 220" }, { rotation: -64, duration: 0.26, ease: "back.out(1.8)", svgOrigin: "202 220" }, sh.start);
          if (forearmL) master.fromTo(forearmL, { rotation: 0, svgOrigin: "104 256" }, { rotation: 24, duration: 0.24, ease: "back.out(1.8)", svgOrigin: "104 256" }, sh.start + 0.02);
          if (forearmR) master.fromTo(forearmR, { rotation: 0, svgOrigin: "216 256" }, { rotation: -24, duration: 0.24, ease: "back.out(1.8)", svgOrigin: "216 256" }, sh.start + 0.02);
        } else if (c.act === "tremble") {
          master.set(actor.wrap, { scale: baseScale }, sh.start);
          for (let k = 0; k < Math.floor(dur / 0.12); k++) {
            master.to(actor.wrap, { x: k % 2 === 0 ? -4 : 4, duration: 0.11, ease: "none" }, sh.start + k * 0.12);
          }
          if (head) master.to(head, { rotation: 6, duration: 0.6, ease: "power2.out", svgOrigin: "160 185" }, sh.start + 0.8);
        } else {
          master.set(actor.wrap, { scale: baseScale }, sh.start);
        }

        // Deterministic living motion after initial pose beat
        const skipArmBreath = ["lunge-right", "lunge-left", "reach", "recoil", "jump"].indexOf(c.act) > -1;
        scheduleLivingMotion(master, actor, sh.start + 0.45, sh.end, 5000 + idx * 97 + cIdx * 19, skipArmBreath);

        // Deterministic mid-shot facial expression shift via pre-mounted mood layers + timeline .set()
        scheduleMoodOnTimeline(master, actor, actor.initialMood, sh.start);
        if (c.moodShift && typeof c.moodShift.at === "number" && c.moodShift.to) {
          scheduleMoodOnTimeline(master, actor, c.moodShift.to, sh.start + c.moodShift.at);
        }
        shotMoodActors.push({
          actor,
          initialMood: actor.initialMood,
          moodShift: c.moodShift || null
        });
      });
    }

    // Camera Juice (Punch-Zoom, Whip-Pan + Motion Blur, Trauma Shake)
    master.set(camWorld, { x: 0, y: 0, scale: 1, rotation: 0, filter: "none" }, sh.start);
    if (sh.cam === "punch-zoom") {
      master.fromTo(camWorld, { scale: 1.0 }, { scale: 1.13, duration: 0.28, ease: "power3.out" }, sh.start);
      master.to(camWorld, { scale: 1.18, duration: Math.max(0.2, dur - 0.3), ease: "none" }, sh.start + 0.3);
    } else if (sh.cam === "whip-right") {
      master.fromTo(camWorld, { x: 160, scale: 1.08 }, { x: 0, scale: 1.12, duration: 0.28, ease: "power4.out" }, sh.start);
      master.fromTo(camWorld, { filter: "blur(8px)" }, { filter: "blur(0px)", duration: 0.14, ease: "power2.out", immediateRender: false }, sh.start);
    } else if (sh.cam === "whip-left") {
      master.fromTo(camWorld, { x: -160, scale: 1.08 }, { x: 0, scale: 1.12, duration: 0.28, ease: "power4.out" }, sh.start);
      master.fromTo(camWorld, { filter: "blur(8px)" }, { filter: "blur(0px)", duration: 0.14, ease: "power2.out", immediateRender: false }, sh.start);
    } else if (sh.cam === "zoom-in") {
      master.fromTo(camWorld, { scale: 1.0 }, { scale: 1.11, duration: dur, ease: "none" }, sh.start);
    } else if (sh.cam === "zoom-out") {
      master.fromTo(camWorld, { scale: 1.12 }, { scale: 1.0, duration: dur, ease: "power2.out" }, sh.start);
    } else if (sh.cam === "tilt-down") {
      master.fromTo(camWorld, { scale: 1.08, y: 48 }, { scale: 1.12, y: -42, duration: dur, ease: "sine.inOut" }, sh.start);
    } else if (sh.cam === "tilt-up") {
      master.fromTo(camWorld, { scale: 1.08, y: -42 }, { scale: 1.12, y: 48, duration: dur, ease: "sine.inOut" }, sh.start);
    }

    if (fxSet.has("shake")) {
      const shakeSteps = [
        [-18, 12], [20, -14], [-14, -10], [12, 10], [-8, 6], [6, -5], [0, 0]
      ];
      shakeSteps.forEach(([sx, sy], si) => {
        master.to(camWorld, { x: sx, y: sy, duration: 0.055, ease: "none", overwrite: "auto" }, sh.start + 0.04 + si * 0.055);
      });
    }

    // Impact Flash (immediateRender: false so later shots never turn flash on at t=0!)
    if (fxSet.has("flash")) {
      master.fromTo(flashOverlay, { opacity: 0.88 }, { opacity: 0, duration: 0.22, ease: "power2.out", immediateRender: false }, sh.start + 0.02);
    }

    // Climax Diagonal Slash Arc
    if (fxSet.has("slash")) {
      master.fromTo(fxSlash, { opacity: 0, scale: 0.6, svgOrigin: "540 900" }, { opacity: 1, scale: 1.08, duration: 0.16, ease: "power4.out", svgOrigin: "540 900", immediateRender: false }, sh.start + 0.05);
      master.to(fxSlash, { opacity: 0, duration: 0.45, ease: "power2.in" }, sh.start + 0.45);
    }

    // Comic Shock Bolts
    if (fxSet.has("shock-bolts")) {
      master.fromTo(fxShockBolts, { opacity: 0, scale: 0.7, svgOrigin: "540 640" }, { opacity: 1, scale: 1.05, duration: 0.2, ease: "back.out(2)", svgOrigin: "540 640", immediateRender: false }, sh.start + 0.1);
      master.set(fxShockBolts, { opacity: 0 }, sh.end);
    }

    // Comic Exclamation Stamp
    if (sh.stamp) {
      const tStamp = sh.start + sh.stamp.at;
      master.call(() => { comicStampText.textContent = sh.stamp.text; }, [], tStamp);
      master.fromTo(comicStamp, { opacity: 0 }, { opacity: 1, duration: 0.05, immediateRender: false }, tStamp);
      master.fromTo(
        comicStampInner,
        { scale: 0.2, rotation: -18, svgOrigin: "0 0" },
        { scale: 1.05, rotation: 6, duration: 0.28, ease: "back.out(2.2)", svgOrigin: "0 0", immediateRender: false },
        tStamp
      );
      master.set(comicStamp, { opacity: 0 }, sh.end);
    }

    // CTA End Card (+ optional Related Video pointer when DATA.ctaMode === "related-video")
    if (sh.shot === "cta") {
      master.fromTo(ctaCard, { opacity: 0, scale: 0.84 }, { opacity: 1, scale: 1, duration: 0.35, ease: "back.out(1.7)", immediateRender: false }, sh.start + 0.08);
      if (DATA.ctaMode === "related-video" && relatedVideoCta) {
        master.fromTo(relatedVideoCta, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.35, ease: "back.out(1.5)", immediateRender: false }, sh.start + 0.22);
        if (rvArrow && dur > 0.7) {
          const reps = Math.max(0, Math.floor((dur - 0.4) / 0.7) - 1);
          master.fromTo(rvArrow, { y: 0 }, { y: 8, duration: 0.35, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, sh.start + 0.45);
        }
      }
    }

    // Kinetic Subtitles are rendered deterministically inside syncShotDomState(clamped)
    // to eliminate 1-frame pre-flash / blink / double-pop between DOM swap and GSAP tween start.

    shotContainers.push({
      sh,
      fxSet,
      lightClass: resolveShotLighting(sh),
      moodActors: shotMoodActors
    });
  });

  // Ensure exact total duration
  master.to({}, { duration: 0.01 }, Math.max(0.01, DATA.dur - 0.01));

  // Pure deterministic 30fps Canvas VFX renderer driven strictly by `t`
  function drawCanvasFX(t) {
    ctx.clearRect(0, 0, 1080, 1920);
    const active = shotContainers.find((s) => t >= s.sh.start && t < s.sh.end) || shotContainers[shotContainers.length - 1];
    if (!active) return;

    const { sh, fxSet } = active;
    const localT = Math.max(0, t - sh.start);

    // 1. Rotating Anime Radial Speedlines
    if (fxSet.has("speedlines")) {
      ctx.save();
      ctx.translate(540, 900);
      const rot = t * 1.4;
      for (const ray of SPEED_RAYS) {
        const a = ray.angle + rot;
        const pulse = 0.72 + 0.28 * Math.sin(t * 14 + ray.angle * 7);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * ray.innerR, Math.sin(a) * ray.innerR);
        ctx.lineTo(Math.cos(a - ray.width) * 1250, Math.sin(a - ray.width) * 1250);
        ctx.lineTo(Math.cos(a + ray.width) * 1250, Math.sin(a + ray.width) * 1250);
        ctx.closePath();
        ctx.fillStyle = ray.gold
          ? `rgba(255, 228, 94, ${(ray.alpha * 0.45 * pulse).toFixed(3)})`
          : `rgba(255, 253, 245, ${(ray.alpha * 0.38 * pulse).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Expanding Impact Shockwave Rings
    if (fxSet.has("shockwave") && localT < 0.75) {
      const p = localT / 0.75;
      const r = 60 + p * 680;
      const alpha = (1 - p) * 0.85;
      ctx.save();
      ctx.beginPath();
      ctx.arc(540, 900, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 228, 94, ${alpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(2, 18 * (1 - p));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(540, 900, r * 0.72, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 253, 245, ${(alpha * 0.8).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, 10 * (1 - p));
      ctx.stroke();
      ctx.restore();
    }

    // 3. Floating Gold & Crimson Embers
    if (fxSet.has("embers")) {
      ctx.save();
      for (const e of EMBERS) {
        const x = ((e.x0 + e.vx * t + Math.sin(t * 2.2 + e.phase) * 28) % 1080 + 1080) % 1080;
        const y = ((e.y0 + e.vy * t) % 1920 + 1920) % 1920;
        const flicker = 0.45 + 0.55 * Math.sin(t * 9 + e.phase);
        ctx.beginPath();
        ctx.arc(x, y, e.r, 0, Math.PI * 2);
        ctx.fillStyle = e.gold
          ? `rgba(255, 224, 102, ${(0.75 * flicker).toFixed(3)})`
          : `rgba(255, 92, 77, ${(0.72 * flicker).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Forest / Spirit Fireflies (soft glowing jade & antique gold orbs)
    if (fxSet.has("fireflies")) {
      ctx.save();
      for (let i = 0; i < 32; i++) {
        const e = EMBERS[i % EMBERS.length];
        const x = ((e.x0 + Math.sin(t * 0.9 + e.phase) * 90 + e.vx * t * 0.22) % 1080 + 1080) % 1080;
        const y = ((e.y0 + Math.cos(t * 0.7 + e.phase * 1.4) * 65 - t * 28) % 1920 + 1920) % 1920;
        const glow = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * 3.4 + e.phase * 2), 2);
        const r = e.r * 2.6;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        const col = e.gold ? "255, 232, 128" : "108, 240, 190";
        grad.addColorStop(0, `rgba(${col}, ${(0.88 * glow).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${col}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Layered Drifting Atmospheric Mist (fog-drift)
    if (fxSet.has("fog-drift")) {
      ctx.save();
      for (let i = 0; i < 4; i++) {
        const bx = ((i * 380 + t * (28 + i * 11)) % 1560) - 240;
        const by = 1120 + i * 165 + Math.sin(t * 0.6 + i) * 26;
        const grad = ctx.createRadialGradient(bx, by, 40, bx, by, 380);
        grad.addColorStop(0, "rgba(180, 235, 224, 0.14)");
        grad.addColorStop(1, "rgba(180, 235, 224, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(bx, by, 420, 130, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Slanted Storm Rain Streaks
    if (fxSet.has("rain")) {
      ctx.save();
      ctx.strokeStyle = "rgba(196, 224, 248, 0.36)";
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 48; i++) {
        const e = EMBERS[i % EMBERS.length];
        const x = ((e.x0 - t * 240) % 1080 + 1080) % 1080;
        const y = ((e.y0 + t * 1450) % 1920 + 1920) % 1920;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 14, y + 64);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Drifting Petals / Folklore Ash
    if (fxSet.has("petals") || fxSet.has("ash")) {
      const isAsh = fxSet.has("ash");
      ctx.save();
      for (let i = 0; i < 28; i++) {
        const e = EMBERS[i % EMBERS.length];
        const x = ((e.x0 + Math.sin(t * 1.4 + e.phase) * 70 + t * (isAsh ? 32 : 55)) % 1080 + 1080) % 1080;
        const y = ((e.y0 + t * (isAsh ? 95 : 135)) % 1920 + 1920) % 1920;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(t * 1.6 + e.phase);
        ctx.fillStyle = isAsh
          ? (e.gold ? "rgba(220, 214, 206, 0.52)" : "rgba(255, 110, 82, 0.48)")
          : (e.gold ? "rgba(255, 240, 200, 0.78)" : "rgba(244, 178, 198, 0.78)");
        ctx.beginPath();
        ctx.ellipse(0, 0, isAsh ? 4.5 : 10, isAsh ? 2.8 : 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  let lastSubtitleHtml = null;

  // Enforce deterministic per-shot DOM state (moodShift, lighting, captions, stamp, callouts)
  function syncShotDomState(clamped) {
    const active = shotContainers.find((s) => clamped >= s.sh.start && clamped < s.sh.end) || shotContainers[shotContainers.length - 1];
    if (!active) return;

    applyActorLighting(active.lightClass);

    // Auto-DOF depth blur on closeup / extreme-closeup shots
    if (camWorld) {
      const isDof = active.sh.shot === "closeup" || active.sh.shot === "extreme-closeup";
      camWorld.classList.toggle("dof-active", isDof);
    }

    // Enforce hookHideAfter deterministically on arbitrary seeks
    if (hookBanner && typeof DATA.hookHideAfter === "number" && DATA.hookHideAfter > 0) {
      if (clamped < DATA.hookHideAfter) {
        gsap.set(hookBanner, { opacity: 1, y: 0 });
      } else if (clamped >= DATA.hookHideAfter + 0.45) {
        gsap.set(hookBanner, { opacity: 0, y: -24 });
      }
    }

    const elapsed = clamped - active.sh.start;
    active.moodActors.forEach((entry) => {
      const targetMood =
        entry.moodShift && typeof entry.moodShift.at === "number" && entry.moodShift.to && elapsed >= entry.moodShift.at
          ? entry.moodShift.to
          : entry.initialMood;
      enforceActorMood(entry.actor, targetMood);
    });

    let subText = "";
    let subAbsStart = active.sh.start;
    if (Array.isArray(active.sh.captions) && active.sh.captions.length > 0) {
      for (let i = 0; i < active.sh.captions.length; i++) {
        const ch = active.sh.captions[i];
        const chAt = Number(ch.at) || 0;
        if (elapsed >= chAt) {
          subText = ch.text || "";
          subAbsStart = active.sh.start + chAt;
        }
      }
    } else if (active.sh.caption) {
      subText = active.sh.caption;
      subAbsStart = active.sh.start;
    }

    if (subText !== lastSubtitleHtml) {
      subtitleBox.innerHTML = subText;
      lastSubtitleHtml = subText;
    }
    if (!subText) {
      gsap.set(subtitleBox, { opacity: 0, scale: 1, y: 0 });
    } else if (subAbsStart <= 0.001) {
      gsap.set(subtitleBox, { opacity: 1, scale: 1, y: 0 });
    } else {
      const localT = Math.max(0, clamped - subAbsStart);
      const u = Math.min(1, localT / 0.16);
      const e = 1 - Math.pow(1 - u, 3);
      gsap.set(subtitleBox, {
        opacity: e,
        scale: 0.90 + 0.10 * e,
        y: 14 * (1 - e)
      });
    }
    if (active.sh.stamp) {
      comicStampText.textContent = active.sh.stamp.text;
    }
    if ((active.sh.shot === "prop-hero" || active.sh.shot === "dagger-hero") && Array.isArray(active.sh.callouts)) {
      if (calloutLeftText) calloutLeftText.textContent = active.sh.callouts[0] || "";
      if (calloutRightText) calloutRightText.textContent = active.sh.callouts[1] || "";
    }
  }

  // Sync deterministic UI + Canvas on every arbitrary seek/update
  function syncToTime(t) {
    const clamped = Math.max(0, Math.min(DATA.dur, Number(t) || 0));
    master.seek(clamped, false);
    syncShotDomState(clamped);
    drawCanvasFX(clamped);
  }

  master.eventCallback("onUpdate", () => {
    const t = master.time();
    syncShotDomState(t);
    drawCanvasFX(t);
  });

  // Initial Frame 0 render (viral cover!)
  syncToTime(0);

  window.__timelines = { root: master };
  window.__hf = {
    seek: syncToTime,
    duration: DATA.dur
  };
})();
