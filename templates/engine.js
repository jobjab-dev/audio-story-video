/* engine.js — Core Engine v2 (data-driven Pure 2D SVG scene engine).
   Reads window.STORY_CONFIG (optional) + window.SCENES (written by scripts/build-series.mjs)
   and builds ONE deterministic paused GSAP timeline.
   100% offline and deterministic: forward/backward seek-identical GSAP timeline only. */
(function () {
  "use strict";

  const ENUMS = /*ENUMS*/{
    "pose": ["idle-breathing", "talk", "walk-left", "walk-right", "enter-left", "enter-right", "action", "kneel-bow", "wai", "sit", "cry", "laugh", "shock", "run", "sleep"],
    "cam": ["static", "zoom-in", "zoom-out", "pan-left", "pan-right", "push-char", "tilt-up", "tilt-down"],
    "fx": ["vignette", "fog-overlay", "shake", "embers", "rain", "petals", "fireflies", "dust-motes", "snow", "speedlines", "candle-flicker", "flash", "fade-in", "fade-out"],
    "mood": ["calm", "happy", "love", "sad", "angry", "shock", "smirk", "stern"],
    "shot": ["wide", "medium", "closeup"],
    "transition": ["crossfade", "dip", "cut", "dream-dissolve"],
    "lighting": ["day", "warm", "sunset", "night", "firelight", "underwater", "storm"],
    "grade": ["none", "warm", "cold-night", "crimson-danger", "dream-sepia", "mystic-teal"]
  }/*END*/;

  const CFG = window.STORY_CONFIG || {};
  const H = window.AnimHelpers || {};
  const RIG = window.CharacterRig || null;
  const BG = window.KCBackgrounds || window.StoryBackgrounds || null;

  const BG_LIST = (CFG.enums && Array.isArray(CFG.enums.bg)) ? CFG.enums.bg : [];
  const FACE_Y = Object.assign({}, CFG.faceY || {});
  const CHAR_SCALE_MAP = Object.assign({}, (RIG && RIG.SCALE_MAP) || {}, CFG.charScaleMap || {});
  const WARRIORS = Array.isArray(CFG.warriors) ? CFG.warriors : [];
  const FIXED_ALTARS = Array.isArray(CFG.fixedAltars) ? CFG.fixedAltars : [];
  const PORTABLE_PROPS = Array.isArray(CFG.portableProps) ? CFG.portableProps : [];
  const FLOOR_PROPS = Array.isArray(CFG.floorProps) ? CFG.floorProps : ["treasure", "offering-tray", "alms-bowl"];
  const FRONT_PROPS = Array.isArray(CFG.frontProps) ? CFG.frontProps : ["bridal-bed"];
  const BG_LIGHTING = CFG.bgLighting || {};

  const XF = 0.4, GROUND = 930, CHAR_SCALE = 1.15, RIG_W = 320, RIG_FOOT = 455;
  const PAR = { far: 0.35, mid: 0.65, near: 1, chars: 1, front: 1.25 };
  const S = window.SCENES || [];
  const PART = window.PART || { dur: S.length ? S[S.length - 1].end : 1 };
  const tl = gsap.timeline({ paused: true });
  const sineIO = gsap.parseEase("sine.inOut");

  function prng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function pick(list, v, fb, what) {
    if (!list || !list.length) return v || fb;
    if (list.indexOf(v) > -1) return v;
    if (v !== undefined) console.warn("[engine] unknown " + what + ": " + v + " -> " + fb);
    return fb;
  }

  // Tween that stays continuous when a scene is split across a part boundary (os/oe = original start/end, local time).
  function span(target, from, to, s, A, C, extra) {
    const os = s.os !== undefined ? s.os : A;
    const oe = s.oe !== undefined ? s.oe : C;
    const len = Math.max(0.01, oe - os);
    const pA = sineIO(Math.max(0, (A - os) / len));
    const pC = sineIO(Math.min(1, (C - os) / len));
    const lerp = (p) => {
      const o = {};
      for (const k in to) o[k] = from[k] + (to[k] - from[k]) * p;
      return o;
    };
    tl.fromTo(
      target,
      Object.assign(lerp(pA), extra || {}),
      Object.assign(lerp(pC), { duration: Math.max(0.01, C - A), ease: "none", immediateRender: false }),
      A
    );
  }

  function camera(el, s, cam, A, C, originX, bgZoom) {
    const layers = ["far", "mid", "near", "chars", "front"].filter((k) => el.querySelector(".l-" + k));
    layers.forEach((k) => {
      const t = el.querySelector(".l-" + k), m = PAR[k];
      const baseSc = (k === "chars" || !bgZoom) ? 1 : bgZoom;
      const base = { transformOrigin: (cam === "push-char" ? originX : 50) + "% 58%" };
      gsap.set(t, base);
      if (cam === "zoom-in") span(t, { scale: baseSc, x: 0, y: 0 }, { scale: baseSc + 0.12 * m, x: 0, y: 0 }, s, A, C);
      else if (cam === "zoom-out") span(t, { scale: baseSc + 0.12 * m, x: 0, y: 0 }, { scale: baseSc, x: 0, y: 0 }, s, A, C);
      else if (cam === "pan-left") span(t, { scale: baseSc * 1.04, x: 120 * m, y: 0 }, { scale: baseSc * 1.04, x: -120 * m, y: 0 }, s, A, C);
      else if (cam === "pan-right") span(t, { scale: baseSc * 1.04, x: -120 * m, y: 0 }, { scale: baseSc * 1.04, x: 120 * m, y: 0 }, s, A, C);
      else if (cam === "push-char") span(t, { scale: baseSc, x: 0, y: 0 }, { scale: baseSc + 0.20 * m, x: 0, y: 0 }, s, A, C);
      else if (cam === "tilt-up") span(t, { scale: baseSc * 1.05, x: 0, y: -65 * m }, { scale: baseSc * 1.05, x: 0, y: 65 * m }, s, A, C);
      else if (cam === "tilt-down") span(t, { scale: baseSc * 1.05, x: 0, y: 65 * m }, { scale: baseSc * 1.05, x: 0, y: -65 * m }, s, A, C);
      else {
        span(t, { scale: baseSc, x: 0 }, { scale: baseSc + 0.015 + 0.01 * m, x: 0 }, s, A, C);
        if (C - A > 1.2) {
          const cyc = 3.2;
          const reps = Math.max(0, Math.floor((C - A) / (cyc * 2)) - 1);
          tl.fromTo(t, { y: -4 * m }, { y: 4 * m, duration: cyc, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
        }
      }
    });
  }

  function particles(el, s, rand, kind, A, C) {
    const cfg = {
      embers: { n: 34, T: [5, 9], y0: 1120, y1: -40, dx: 60, mk: (r) => `<circle r="${(2 + r() * 3.5).toFixed(1)}" fill="${r() < 0.5 ? "#ff6b35" : "#ffb347"}" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>` },
      rain: { n: 70, T: [0.55, 0.95], y0: -120, y1: 1180, dx: -90, mk: (r) => `<line x1="0" y1="0" x2="-10" y2="${(40 + r() * 30).toFixed(0)}" stroke="#c8d4ec" stroke-width="2" opacity="${(0.25 + r() * 0.35).toFixed(2)}"/>` },
      petals: { n: 24, T: [7, 11], y0: -60, y1: 1140, dx: 160, mk: (r) => `<ellipse rx="${(7 + r() * 5).toFixed(1)}" ry="${(4 + r() * 2).toFixed(1)}" fill="${r() < 0.5 ? "#f2b8c6" : "#fff0c8"}" opacity="0.85"/>` },
      fireflies: { n: 26, T: [6, 12], y0: 1020, y1: 80, dx: 90, pulse: true, mk: (r) => `<circle r="${(2.6 + r() * 3.2).toFixed(1)}" fill="${r() < 0.6 ? "#ffe985" : "#c8ff8c"}" opacity="${(0.45 + r() * 0.45).toFixed(2)}"/>` },
      "dust-motes": { n: 30, T: [9, 15], y0: 960, y1: 100, dx: 110, pulse: true, mk: (r) => `<circle r="${(1.5 + r() * 2.2).toFixed(1)}" fill="#fff6dc" opacity="${(0.22 + r() * 0.30).toFixed(2)}"/>` },
      snow: { n: 56, T: [4.5, 8.5], y0: -60, y1: 1140, dx: 70, mk: (r) => `<circle r="${(2.2 + r() * 3.6).toFixed(1)}" fill="#f2f8ff" opacity="${(0.45 + r() * 0.45).toFixed(2)}"/>` }
    }[kind];
    if (!cfg) return;
    const box = document.createElement("div");
    box.className = "fx fx-" + kind;
    let inner = "";
    for (let i = 0; i < cfg.n; i++) inner += `<g class="p">${cfg.mk(rand)}</g>`;
    box.innerHTML = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">${inner}</svg>`;
    el.appendChild(box);
    const total = C - A;
    box.querySelectorAll(".p").forEach((p) => {
      const x = rand() * 1920, T = cfg.T[0] + rand() * (cfg.T[1] - cfg.T[0]), f = rand();
      const driftX = (kind === "fireflies" || kind === "dust-motes" || kind === "snow") ? (rand() < 0.5 ? -cfg.dx : cfg.dx) : cfg.dx;
      const yAt = (q) => cfg.y0 + (cfg.y1 - cfg.y0) * q;
      gsap.set(p, { x: x, y: yAt(f) });
      const first = T * (1 - f);
      tl.fromTo(p, { x: x, y: yAt(f), rotation: 0 }, { x: x + driftX * (1 - f), y: cfg.y1, rotation: kind === "petals" ? 220 * (1 - f) : 0, duration: Math.min(first, total), ease: "none", immediateRender: false }, A);
      if (first < total) {
        const reps = Math.ceil((total - first) / T) - 1;
        tl.fromTo(p, { x: x, y: cfg.y0, rotation: 0 }, { x: x + driftX, y: cfg.y1, rotation: kind === "petals" ? 220 : 0, duration: T, ease: "none", repeat: Math.max(0, reps), immediateRender: false }, A + first);
      }
      if (cfg.pulse && total > 1.2) {
        const pd = 1.1 + rand() * 1.3;
        const preps = Math.max(0, Math.floor(total / (pd * 2)) - 1);
        tl.fromTo(p, { opacity: 0.2 }, { opacity: 0.95, duration: pd, yoyo: true, repeat: preps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A + rand() * 0.6);
      }
    });
  }

  function addSpeedlines(el, rand, A, C) {
    const box = document.createElement("div");
    box.className = "fx fx-speedlines";
    let lines = "";
    const count = 44;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.05;
      const rIn = 520 + rand() * 180;
      const rOut = 1280;
      const x1 = (960 + Math.cos(ang) * rIn).toFixed(1);
      const y1 = (540 + Math.sin(ang) * rIn).toFixed(1);
      const x2 = (960 + Math.cos(ang) * rOut).toFixed(1);
      const y2 = (540 + Math.sin(ang) * rOut).toFixed(1);
      const sw = (2.5 + rand() * 5.5).toFixed(1);
      const op = (0.35 + rand() * 0.45).toFixed(2);
      lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff6e0" stroke-width="${sw}" stroke-linecap="round" opacity="${op}"/>`;
    }
    box.innerHTML = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice"><g class="sl-inner">${lines}</g></svg>`;
    el.appendChild(box);
    const innerG = box.querySelector(".sl-inner");
    if (innerG && C - A > 0.4) {
      const reps = Math.max(0, Math.floor((C - A) / 0.24) - 1);
      tl.fromTo(innerG, { scale: 0.98, opacity: 0.65, transformOrigin: "50% 50%" }, { scale: 1.03, opacity: 0.95, transformOrigin: "50% 50%", duration: 0.12, yoyo: true, repeat: reps * 2 + 1, ease: "none", immediateRender: false }, A);
    }
  }

  function resolveLighting(s, bg, fx) {
    if (s.lighting && ENUMS.lighting.indexOf(s.lighting) > -1) return s.lighting;
    if (BG_LIGHTING[bg] && ENUMS.lighting.indexOf(BG_LIGHTING[bg]) > -1) return BG_LIGHTING[bg];
    const name = String(bg || "");
    if (/fire|cremation|forge|nightmare|torch/i.test(name) || fx.indexOf("embers") > -1 || fx.indexOf("candle-flicker") > -1) return "firelight";
    if (/storm|thunder|tempest|blood/i.test(name) || (fx.indexOf("rain") > -1 && fx.indexOf("flash") > -1)) return "storm";
    if (/underwater|cave|crystal|ocean|sea-floor/i.test(name)) return "underwater";
    if (/night|moon|prison|dark|midnight/i.test(name)) return "night";
    if (/sunset|twilight|dusk|evening|dawn/i.test(name)) return "sunset";
    if (/chamber|palace|throne|temple|mansion|hall/i.test(name)) return "warm";
    return "day";
  }

  function inferMood(s, cid, pose) {
    if (pose === "cry") return "sad";
    if (pose === "laugh") return "happy";
    if (pose === "shock") return "shock";
    if (s.staging === "courtship" || s.staging === "intimate") return "love";
    const fx = s.fx || [], bg = String(s.bg || "");
    const intense = fx.indexOf("shake") > -1 || fx.indexOf("flash") > -1;
    const darkBg = /storm|fire|nightmare|prison|blood|dark|deep-forest/i.test(bg);
    if (pose === "action") return (intense || darkBg || /battle|court|throne/i.test(bg)) ? "angry" : "stern";
    if (pose === "kneel-bow" || pose === "wai") return intense ? "shock" : (darkBg ? "sad" : "calm");
    if (fx.indexOf("petals") > -1) return "happy";
    if (/cremation|prison|storm|nightmare/i.test(bg)) return "sad";
    if (pose === "talk") return /court|throne|palace/i.test(bg) ? "stern" : "calm";
    return "calm";
  }

  function buildMoodMarkup(mood, ey, my, by) {
    let h = "";
    if (mood === "happy") {
      h += `<ellipse cx="131" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.42"/>`;
      h += `<ellipse cx="189" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.42"/>`;
      h += `<path d="M128,${by} Q140,${by - 8} 151,${by - 1}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path d="M169,${by - 1} Q180,${by - 8} 192,${by}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M145,${my - 1} Q160,${my + 13} 175,${my - 1}" fill="none" stroke="#2A1B14" stroke-width="3.4" stroke-linecap="round"/>`;
    } else if (mood === "love") {
      h += `<ellipse cx="130" cy="${ey + 13}" rx="12" ry="6.5" fill="#f06292" opacity="0.52"/>`;
      h += `<ellipse cx="190" cy="${ey + 13}" rx="12" ry="6.5" fill="#f06292" opacity="0.52"/>`;
      h += `<path d="M128,${by + 1} Q140,${by - 6} 151,${by - 2}" fill="none" stroke="#2A1B14" stroke-width="3.4" stroke-linecap="round"/>`;
      h += `<path d="M169,${by - 2} Q180,${by - 6} 192,${by + 1}" fill="none" stroke="#2A1B14" stroke-width="3.4" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M148,${my} Q160,${my + 10} 172,${my}" fill="none" stroke="#8C2F2B" stroke-width="3.4" stroke-linecap="round"/>`;
      h += `<path class="mood-accent" d="M210,${ey - 12} C210,${ey - 18} 218,${ey - 18} 218,${ey - 12} C218,${ey - 6} 210,${ey} 210,${ey} C210,${ey} 202,${ey - 6} 202,${ey - 12} C202,${ey - 18} 210,${ey - 18} 210,${ey - 12} Z" fill="#f48fb1" opacity="0.88"/>`;
    } else if (mood === "sad") {
      h += `<path d="M128,${by + 4} Q140,${by - 1} 152,${by - 5}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 5} Q180,${by - 1} 192,${by + 4}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M147,${my + 6} Q160,${my - 5} 173,${my + 6}" fill="none" stroke="#2A1B14" stroke-width="3.4" stroke-linecap="round"/>`;
      h += `<path class="mood-tear" d="M137,${ey + 8} Q133,${ey + 18} 137,${ey + 21} Q141,${ey + 18} 137,${ey + 8} Z" fill="#81d4fa" stroke="#29b6f6" stroke-width="1" opacity="0.9"/>`;
      h += `<path class="mood-tear" d="M183,${ey + 8} Q179,${ey + 18} 183,${ey + 21} Q187,${ey + 18} 183,${ey + 8} Z" fill="#81d4fa" stroke="#29b6f6" stroke-width="1" opacity="0.9"/>`;
    } else if (mood === "angry") {
      h += `<path d="M127,${by - 5} L153,${by + 5}" fill="none" stroke="#2A1B14" stroke-width="4.4" stroke-linecap="round"/>`;
      h += `<path d="M193,${by - 5} L167,${by + 5}" fill="none" stroke="#2A1B14" stroke-width="4.4" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M146,${my + 4} Q160,${my - 7} 174,${my + 4} Q160,${my + 11} 146,${my + 4} Z" fill="#6b1a18" stroke="#2A1B14" stroke-width="2.8"/>`;
      h += `<path class="mood-accent" d="M196,${by - 10} L202,${by - 4} M202,${by - 10} L196,${by - 4}" stroke="#c62828" stroke-width="2.8" stroke-linecap="round" opacity="0.85"/>`;
    } else if (mood === "shock") {
      h += `<path d="M127,${by - 4} Q140,${by - 13} 152,${by - 4}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 4} Q180,${by - 13} 193,${by - 4}" fill="none" stroke="#2A1B14" stroke-width="3.6" stroke-linecap="round"/>`;
      h += `<ellipse class="mood-mouth" cx="160" cy="${my + 3}" rx="8.5" ry="10" fill="#5D221F" stroke="#2A1B14" stroke-width="2.8"/>`;
      h += `<path class="mood-tear" d="M198,${ey - 10} Q193,${ey + 2} 198,${ey + 6} Q203,${ey + 2} 198,${ey - 10} Z" fill="#81d4fa" stroke="#0288d1" stroke-width="1.2" opacity="0.9"/>`;
    } else if (mood === "smirk") {
      h += `<path d="M128,${by + 1} Q140,${by - 2} 152,${by + 2}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path d="M168,${by - 2} Q180,${by - 10} 192,${by - 2}" fill="none" stroke="#2A1B14" stroke-width="3.8" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M146,${my + 3} Q162,${my + 5} 176,${my - 5}" fill="none" stroke="#2A1B14" stroke-width="3.5" stroke-linecap="round"/>`;
    } else if (mood === "stern") {
      h += `<path d="M128,${by + 1} L152,${by + 3}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<path d="M168,${by + 3} L192,${by + 1}" fill="none" stroke="#2A1B14" stroke-width="4" stroke-linecap="round"/>`;
      h += `<path class="mood-mouth" d="M147,${my + 2} L173,${my + 2}" fill="none" stroke="#2A1B14" stroke-width="3.4" stroke-linecap="round"/>`;
    }
    return h;
  }

  /**
   * Pre-mounts ALL moods used by actor k (initial + mid-scene beats) and schedules strict
   * deterministic opacity toggles via tl.set() so backward seek is 100% identical.
   */
  function setupMoods(sel, cid, initMood, moodEvents, A, C) {
    const head = document.querySelector(sel + " .part-head");
    if (!head) return;
    const fy = FACE_Y[cid] || [136, 163];
    const ey = fy[0], my = fy[1], by = ey - 13;
    const NS = "http://www.w3.org/2000/svg";

    const needed = [];
    const addNeeded = (m) => {
      if (m && m !== "calm" && ENUMS.mood.indexOf(m) > -1 && needed.indexOf(m) === -1) needed.push(m);
    };
    addNeeded(initMood);
    for (let i = 0; i < moodEvents.length; i++) addNeeded(moodEvents[i].mood);

    if (!needed.length) return;

    const baseEls = Array.from(head.querySelectorAll('[class*="part-mouth-"], [class*="part-brow"]'));
    const moodGroups = {};

    needed.forEach((m) => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "part-mood mood-" + m);
      g.innerHTML = buildMoodMarkup(m, ey, my, by);
      head.appendChild(g);
      moodGroups[m] = g;

      const tears = g.querySelectorAll(".mood-tear");
      if (tears.length && C - A > 1.2) {
        const dur = Math.min(2.6, (C - A) * 0.5);
        const reps = Math.max(0, Math.floor((C - A) / dur) - 1);
        tl.fromTo(tears, { y: 0, opacity: 0.9 }, { y: 20, opacity: 0.15, duration: dur, ease: "sine.in", repeat: reps, immediateRender: false }, A + 0.3);
      }
      const acc = g.querySelector(".mood-accent");
      if (acc && C - A > 1.0) {
        const reps = Math.max(0, Math.floor((C - A) / 1.4) - 1);
        tl.fromTo(acc, { y: 0, scale: 0.9 }, { y: -7, scale: 1.12, duration: 0.7, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A + 0.2);
      }
    });

    const scheduleMoodAt = (activeMood, atTime, applyInitial) => {
      const baseOp = activeMood === "calm" ? 1 : 0;
      if (baseEls.length) {
        if (applyInitial) gsap.set(baseEls, { opacity: baseOp });
        tl.set(baseEls, { opacity: baseOp }, atTime);
      }
      needed.forEach((m) => {
        const op = m === activeMood ? 1 : 0;
        if (applyInitial) gsap.set(moodGroups[m], { opacity: op });
        tl.set(moodGroups[m], { opacity: op }, atTime);
      });
    };

    scheduleMoodAt(initMood, A, true);
    moodEvents.sort((a, b) => a.time - b.time);
    for (let i = 0; i < moodEvents.length; i++) {
      scheduleMoodAt(moodEvents[i].mood, moodEvents[i].time, false);
    }
  }

  function triggerShake(sh, rand, at) {
    if (!sh) return;
    for (let nn = 0; nn < 12; nn++) {
      tl.to(sh, { x: (rand() - 0.5) * 30 * (1 - nn / 12), y: (rand() - 0.5) * 22 * (1 - nn / 12), duration: 0.05, ease: "none" }, at + nn * 0.05);
    }
    tl.to(sh, { x: 0, y: 0, duration: 0.08, ease: "power1.out" }, at + 0.6);
  }

  function triggerFlash(inner, at) {
    const fl = document.createElement("div");
    fl.className = "fx fx-flash";
    inner.appendChild(fl);
    tl.fromTo(fl, { opacity: 0 }, { opacity: 0.85, duration: 0.06, ease: "none", immediateRender: false }, at);
    tl.to(fl, { opacity: 0, duration: 0.5, ease: "power2.out" }, at + 0.06);
  }

  function poseChar(sel, pose, k, sc, flip, s, rand, A, C, cid, moodEvents) {
    const v = (dx) => (flip ? -dx : dx) / sc;
    const ph = rand();
    const delay = (s.enterAt && s.enterAt[k] > 0) ? s.enterAt[k] : 0;
    const t0 = Math.min(C - 0.25, A + delay);
    const initMood = (s.mood && s.mood[k] && ENUMS.mood.indexOf(s.mood[k]) > -1) ? s.mood[k] : inferMood(s, cid, pose);
    setupMoods(sel, cid, initMood, moodEvents, A, C);

    if (delay > 0 && H.hideUntil) {
      H.hideUntil(tl, sel, t0, 0, 0);
      if (pose !== "enter-left" && pose !== "enter-right" && H.reveal) {
        H.reveal(tl, sel, t0, { fromY: 20, duration: 0.7 });
      }
    }

    const idle = (a, b) => { if (b - a > 0.45 && H.idleLife) H.idleLife(tl, sel, a, b, { phase: ph, amp: 0.8 }); };
    const fresh = !s.cont;

    if (pose === "talk") {
      if (H.talkGesture) H.talkGesture(tl, sel, t0, C, { step: 1.05 + rand() * 0.35 });
    } else if (pose === "walk-left" || pose === "walk-right") {
      const cnt = s.char ? s.char.length : 1;
      const maxD = cnt >= 5 ? 50 : cnt >= 3 ? 90 : cnt === 2 ? 150 : 240;
      const w = Math.min(C - t0 - 0.3, 5.5), d = Math.min(maxD, 40 * w), dir = pose === "walk-left" ? -1 : 1;
      if (H.walkCycle) H.walkCycle(tl, sel, t0, t0 + w, v(-dir * d / 2), v(dir * d / 2), { bounce: 3, legAmp: 10, armAmp: 10 });
      idle(t0 + w, C);
    } else if ((pose === "enter-left" || pose === "enter-right") && fresh) {
      const from = pose === "enter-left" ? -320 : 320, w = Math.min(1.8, C - t0 - 0.2);
      if (H.walkCycle) H.walkCycle(tl, sel, t0, t0 + w, v(from), 0, { fadeIn: true, bounce: 3, legAmp: 10, armAmp: 10 });
      idle(t0 + w, C);
    } else if (pose === "action") {
      const customType = s.actionType && s.actionType[k];
      const type = customType || (WARRIORS.indexOf(cid) > -1 ? "slash" : "point");
      const t1 = t0 + (delay > 0 ? 0.85 : 0.6) + k * 0.25;
      if (H.actionBeat) H.actionBeat(tl, sel, t1, type);
      if (C - t0 > 8 && H.actionBeat) {
        const t2 = t0 + (C - t0) * 0.55;
        idle(t1 + 1.2, t2 - 0.1);
        H.actionBeat(tl, sel, t2, type);
        idle(t2 + 1.2, C);
      } else {
        idle(t1 + 1.2, C);
      }
    } else if (pose === "kneel-bow") {
      const kt = t0 + (delay > 0 ? 0.75 : 0.3);
      tl.fromTo(sel + " .rig-root", { y: 0 }, { y: 22, duration: 0.6, ease: "power2.inOut", immediateRender: false }, kt);
      if (H.actionBeat) H.actionBeat(tl, sel, kt, "bow");
    } else if (pose === "wai") {
      const wt = t0 + (delay > 0 ? 0.75 : 0.3);
      if (H.actionBeat) H.actionBeat(tl, sel, wt, "wai");
      idle(wt + 1.5, C);
    } else if (pose === "sit" || pose === "sleep") {
      if (H.setPoseStatic) H.setPoseStatic(tl, sel, pose, t0, C, { phase: ph });
    } else if (pose === "run") {
      const cnt = s.char ? s.char.length : 1;
      const maxD = cnt >= 4 ? 100 : cnt >= 2 ? 190 : 320;
      const w = Math.min(C - t0 - 0.3, 4.5), d = Math.min(maxD, 75 * w), dir = flip ? -1 : 1;
      if (H.setPoseStatic) H.setPoseStatic(tl, sel, "run", t0, t0 + w, { fromX: v(-dir * d / 2), toX: v(dir * d / 2) });
      idle(t0 + w, C);
    } else if (pose === "cry") {
      const ct = t0 + (delay > 0 ? 0.75 : 0.3);
      if (H.actionBeat) H.actionBeat(tl, sel, ct, "sob");
      if (C - ct > 4.2 && H.actionBeat) {
        const ct2 = ct + (C - ct) * 0.5;
        idle(ct + 1.4, ct2 - 0.1);
        H.actionBeat(tl, sel, ct2, "sob");
        idle(ct2 + 1.4, C);
      } else {
        idle(ct + 1.4, C);
      }
    } else if (pose === "laugh") {
      const lt = t0 + (delay > 0 ? 0.75 : 0.3);
      if (H.actionBeat) H.actionBeat(tl, sel, lt, "laugh-bounce");
      if (C - lt > 4.2 && H.actionBeat) {
        const lt2 = lt + (C - lt) * 0.5;
        idle(lt + 1.0, lt2 - 0.1);
        H.actionBeat(tl, sel, lt2, "laugh-bounce");
        idle(lt2 + 1.0, C);
      } else {
        idle(lt + 1.0, C);
      }
    } else if (pose === "shock") {
      const st = t0 + (delay > 0 ? 0.75 : 0.25);
      if (H.actionBeat) H.actionBeat(tl, sel, st, "shock-take");
      idle(st + 1.0, C);
    } else {
      idle(t0, C);
    }
  }

  function buildScene(s, i, prevBg) {
    const host = document.getElementById(s.id);
    if (!host) return prevBg;
    const inner = host.querySelector(".scene-inner");
    const rand = prng((s.seed || (i + 1)) * 7919 + 13);
    const bg = BG_LIST.length ? pick(BG_LIST, s.bg, prevBg, "bg") : (s.bg || prevBg);
    const cam = pick(ENUMS.cam, s.cam || "static", "static", "cam");
    const chars = (s.char || []).filter((c) => RIG && (RIG.getMarkup ? RIG.getMarkup(c) : true));
    const poses = chars.map((c, k) => pick(ENUMS.pose, (s.pose || [])[k] || "idle-breathing", "idle-breathing", "pose"));
    const fx = (s.fx || []).filter((f) => ENUMS.fx.indexOf(f) > -1 || (console.warn("[engine] unknown fx: " + f), false));
    const nextScene = i < S.length - 1 ? S[i + 1] : null;
    const nextHardCut = nextScene && (nextScene.transition === "cut" || nextScene.transition === "dip");
    const A = s.start, B = s.end;
    const C = Math.min(PART.dur, (i < S.length - 1 && !nextHardCut) ? B + XF : B);

    const L = (BG && BG.build) ? BG.build(bg, rand, s.id + "_", s.cutscene) : { far: "", mid: "", near: "" };
    const crowdSvg = s.crowd && BG && BG.crowd ? BG.crowd(s.crowd) : "";
    const propSvg = s.prop && BG && BG.prop ? BG.prop(s.prop) : "";

    const isCourtship = s.staging === "courtship" && chars.length === 2;
    const isIntimate = s.staging === "intimate" && chars.length === 2;
    const n = chars.length;
    const isFixedAltar = Boolean(s.prop && FIXED_ALTARS.indexOf(s.prop) > -1);
    const isPortableProp = Boolean(s.prop && PORTABLE_PROPS.indexOf(s.prop) > -1);
    const isSingleWithProp = n === 1 && (isPortableProp || isFixedAltar);
    const shot = s.cutscene ? "wide" : pick(ENUMS.shot, s.shot || "wide", "wide", "shot");
    const bgZoom = shot === "closeup" ? 1.22 : shot === "medium" ? 1.12 : 1.0;

    const layout = (function () {
      if (n === 0) return [];
      if (shot === "closeup" && n <= 2) {
        if (n === 1) return [{ x: isFixedAltar ? 560 : isSingleWithProp ? 640 : 960, y: 1140, sc: 1.95 }];
        return (isFixedAltar ? [560, 1360] : [610, 1310]).map((x) => ({ x, y: 1115, sc: 1.72 }));
      }
      if (shot === "medium" && n <= 3) {
        if (n === 1) return [{ x: isFixedAltar ? 560 : isSingleWithProp ? 620 : 960, y: 1040, sc: 1.55 }];
        if (n === 2) return (isIntimate ? [835, 1085] : isCourtship ? [760, 1160] : isFixedAltar ? [560, 1360] : [590, 1330]).map((x) => ({ x, y: 1030, sc: 1.44 }));
        return isFixedAltar ? [440, 1270, 1560].map((x) => ({ x, y: 1010, sc: 1.22 })) : [460, 960, 1460].map((x) => ({ x, y: 1010, sc: 1.26 }));
      }
      if (n === 1) return [{ x: isFixedAltar ? 560 : isSingleWithProp ? 620 : 960, y: GROUND, sc: CHAR_SCALE }];
      if (n === 2) {
        const pair = isIntimate ? [835, 1085] : isCourtship ? [760, 1160] : isFixedAltar ? [560, 1360] : [600, 1320];
        return pair.map((x) => ({ x, y: GROUND, sc: CHAR_SCALE }));
      }
      if (n === 3) return (isFixedAltar ? [460, 1280, 1560] : [480, 960, 1440]).map((x) => ({ x, y: GROUND, sc: 1.04 }));
      if (n === 4) return [460, 790, 1130, 1460].map((x) => ({ x, y: GROUND, sc: 0.96 }));
      if (n <= 7) {
        const sc = n === 5 ? 0.92 : n === 6 ? 0.85 : 0.80;
        const pad = 300, spanX = 1920 - pad * 2;
        return Array.from({ length: n }, (_, k) => ({ x: pad + (spanX * k) / (n - 1), y: GROUND, sc }));
      }
      // 8+ characters: 2-row depth staging (back row first, front row second)
      const backN = Math.ceil(n / 2), frontN = n - backN;
      const out = [];
      for (let k = 0; k < backN; k++) out.push({ x: 280 + (1360 * k) / Math.max(1, backN - 1), y: GROUND - 55, sc: 0.74 });
      for (let k = 0; k < frontN; k++) out.push({ x: 340 + (1240 * k) / Math.max(1, frontN - 1), y: GROUND + 8, sc: 0.82 });
      return out;
    })();

    // Focus & dimming resolution
    const hasExplicitFocus = s.focus !== undefined && s.focus !== null;
    let focusIdx = 0;
    if (typeof s.focus === "number" && s.focus >= 0 && s.focus < n) focusIdx = s.focus;
    else if (typeof s.focus === "string" && chars.indexOf(s.focus) > -1) focusIdx = chars.indexOf(s.focus);

    const talkers = [];
    for (let k = 0; k < n; k++) if (poses[k] === "talk") talkers.push(k);
    const featured = hasExplicitFocus ? [focusIdx] : (talkers.length > 0 && talkers.length < n ? talkers : []);

    // Smart facing calculation per character
    const flips = chars.map((c, k) => {
      const p = poses[k], pos = layout[k];
      if (s.facing && (s.facing[k] === 1 || s.facing[k] === -1)) return s.facing[k] === -1;
      if (p === "walk-left" || p === "enter-right") return true;
      if (p === "walk-right" || p === "enter-left") return false;
      if (n === 3 && k === 1) {
        const targetK = hasExplicitFocus && focusIdx !== 1 ? focusIdx : (talkers.length === 1 && talkers[0] !== 1 ? talkers[0] : -1);
        if (targetK === 0) return true;
        if (targetK === 2) return false;
      }
      return n >= 2 && pos.x > 960;
    });

    const isSmallFloorProp = Boolean(s.prop && FLOOR_PROPS.indexOf(s.prop) > -1);
    const isFullFrontProp = Boolean(s.prop && FRONT_PROPS.indexOf(s.prop) > -1);
    const propShiftX = (n === 1 && isPortableProp) ? 280 : 0;
    const wrappedProp = (propSvg && !isFixedAltar) ? (propShiftX ? `<g transform="translate(${propShiftX},0)">${propSvg}</g>` : propSvg) : "";
    const midHtml = (isFixedAltar && propSvg) ? L.mid.replace("</svg>", propSvg + "</svg>") : L.mid;
    const backProp = (isSmallFloorProp || isFullFrontProp || isFixedAltar) ? "" : wrappedProp;
    const frontProp = isSmallFloorProp ? `<g transform="translate(0,48)">${wrappedProp}</g>` : isFullFrontProp ? wrappedProp : "";

    const lighting = resolveLighting(s, bg, fx);
    const shadowFill = lighting === "night" || lighting === "storm" ? "rgba(4,8,18,0.44)"
      : lighting === "firelight" ? "rgba(24,8,2,0.42)"
      : lighting === "underwater" ? "rgba(4,24,34,0.38)"
      : "rgba(18,12,8,0.32)";
    const shadowDx = lighting === "firelight" ? -16 : (lighting === "sunset" || lighting === "night") ? 14 : 0;

    let stage = backProp + crowdSvg;
    chars.forEach((c, k) => {
      const pos = layout[k];
      const charSc = pos.sc * (CHAR_SCALE_MAP[c] || 1);
      const flip = flips[k];
      const dimCls = (n >= 2 && featured.length > 0 && featured.indexOf(k) === -1) ? ' class="char-dim"' : "";
      const tx = (pos.x - (RIG_W / 2) * charSc).toFixed(1), ty = (pos.y - RIG_FOOT * charSc).toFixed(1);
      const sRx = (72 * charSc).toFixed(1), sRy = (16 * charSc).toFixed(1);
      stage += `<ellipse class="char-ground-shadow" cx="${(pos.x + shadowDx).toFixed(1)}" cy="${(pos.y + 4).toFixed(1)}" rx="${sRx}" ry="${sRy}" fill="${shadowFill}"/>`;
      stage += `<g${dimCls} transform="translate(${tx},${ty}) scale(${charSc.toFixed(3)})"><g${flip ? ` transform="translate(${RIG_W},0) scale(-1,1)"` : ""}><g id="${s.id}-c${k}"></g></g></g>`;
    });
    stage += frontProp;

    inner.classList.add("shot-" + shot);
    inner.innerHTML =
      `<div class="shake"><div class="layer l-far">${L.far}</div><div class="layer l-mid">${midHtml}</div><div class="layer l-near">${L.near}</div>` +
      `<div class="layer l-chars light-${lighting}"><svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${stage}</svg></div>` +
      (L.front ? `<div class="layer l-front">${L.front}</div>` : "") + `</div>`;

    chars.forEach((c, k) => {
      try { if (RIG && RIG.mount) RIG.mount("#" + s.id + "-c" + k, c); } catch (e) { console.warn("[engine] mount failed " + c, e); }
      const held = Array.isArray(s.heldProp) ? s.heldProp[k] : null;
      const actorEl = inner.querySelector("#" + s.id + "-c" + k);
      if (actorEl) {
        actorEl.querySelectorAll(".part-hand-prop").forEach((el) => {
          const match = Boolean(held && el.getAttribute("data-prop") === held);
          gsap.set(el, { opacity: match ? 1 : 0 });
        });
      }
    });

    // Dynamic set-piece prop & background animations (all local-origin safe)
    const flames = inner.querySelectorAll(".prop-flame");
    if (flames.length && C - A > 0.6) {
      const reps = Math.max(0, Math.floor((C - A) / 0.45) - 1);
      tl.fromTo(flames, { scaleY: 0.94, opacity: 0.85, transformOrigin: "50% 100%" }, { scaleY: 1.09, opacity: 1, duration: 0.22, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const wisps = inner.querySelectorAll(".prop-wisp");
    if (wisps.length && C - A > 1.0) {
      tl.fromTo(wisps, { y: 35, opacity: 0.35 }, { y: -45, opacity: 0.92, duration: Math.max(1.5, C - A), ease: "sine.inOut", immediateRender: false }, A);
    }
    const croc = inner.querySelectorAll(".prop-croc");
    if (croc.length && C - A > 1.0) {
      const reps = Math.max(0, Math.floor((C - A) / 3.8) - 1);
      tl.fromTo(croc, { x: -22, y: 6 }, { x: 22, y: -6, duration: 1.9, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const jaws = inner.querySelectorAll(".prop-jaw");
    if (jaws.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 2.6) - 1);
      tl.fromTo(jaws, { rotation: 0, transformOrigin: "10% 25%" }, { rotation: 11, transformOrigin: "10% 25%", duration: 1.3, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const splashes = inner.querySelectorAll(".prop-splash");
    if (splashes.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 2.2) - 1);
      tl.fromTo(splashes, { y: 4, opacity: 0.72 }, { y: -5, opacity: 0.96, duration: 1.1, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const droplets = inner.querySelectorAll(".prop-droplets");
    if (droplets.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 1.1) - 1);
      tl.fromTo(droplets, { y: 14, opacity: 0.92 }, { y: -26, opacity: 0.18, duration: 1.1, repeat: reps, ease: "power1.out", immediateRender: false }, A);
    }
    const lightning = inner.querySelectorAll(".prop-lightning");
    if (lightning.length && C - A > 1.2) {
      gsap.set(lightning, { opacity: 0 });
      const hits = [A + 0.6, A + Math.min(C - A - 0.8, (C - A) * 0.52)];
      hits.forEach((ht) => {
        tl.fromTo(lightning, { opacity: 0 }, { opacity: 0.95, duration: 0.08, ease: "none", immediateRender: false }, ht);
        tl.to(lightning, { opacity: 0, duration: 0.32, ease: "power2.out" }, ht + 0.08);
      });
    }
    const creatures = inner.querySelectorAll(".prop-creature");
    if (creatures.length && C - A > 1.0) {
      const reps = Math.max(0, Math.floor((C - A) / 3.4) - 1);
      tl.fromTo(creatures, { y: 4 }, { y: -6, duration: 1.7, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const wings = inner.querySelectorAll(".prop-wings");
    if (wings.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 1.8) - 1);
      tl.fromTo(wings, { scaleY: 0.92, transformOrigin: "50% 60%" }, { scaleY: 1.06, transformOrigin: "50% 60%", duration: 0.9, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const spark = inner.querySelectorAll(".prop-spark");
    if (spark.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 1.0) - 1);
      tl.fromTo(spark, { opacity: 0.78, scale: 0.98 }, { opacity: 1, scale: 1.03, duration: 0.5, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const sparkInner = inner.querySelectorAll(".prop-spark-inner");
    if (sparkInner.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 3.2) - 1);
      tl.fromTo(sparkInner, { scale: 0.985, transformOrigin: "50% 50%" }, { scale: 1.015, transformOrigin: "50% 50%", duration: 1.6, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const glows = inner.querySelectorAll(".prop-glow");
    if (glows.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 3.6) - 1);
      tl.fromTo(glows, { opacity: 0.30 }, { opacity: 0.76, duration: 1.8, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const shimmer = inner.querySelectorAll(".bg-water-shimmer");
    if (shimmer.length && C - A > 1.0) {
      const reps = Math.max(0, Math.floor((C - A) / 6.4) - 1);
      tl.fromTo(shimmer, { x: -20 }, { x: 20, duration: 3.2, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const rays = inner.querySelectorAll(".bg-light-ray");
    if (rays.length && C - A > 1.0) {
      const reps = Math.max(0, Math.floor((C - A) / 5.2) - 1);
      tl.fromTo(rays, { opacity: 0.55 }, { opacity: 1.0, duration: 2.6, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const clouds = inner.querySelectorAll(".bg-cloud-drift");
    if (clouds.length && C - A > 1.0) {
      tl.fromTo(clouds, { x: -36 }, { x: 36, duration: Math.max(2, C - A), ease: "none", immediateRender: false }, A);
    }
    const foliage = inner.querySelectorAll(".bg-foliage-sway");
    if (foliage.length && C - A > 1.0) {
      const reps = Math.max(0, Math.floor((C - A) / 4.4) - 1);
      tl.fromTo(foliage, { rotation: -2.2, transformOrigin: "50% 100%" }, { rotation: 2.2, transformOrigin: "50% 100%", duration: 2.2, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }

    // Courtship & intimate staging choreography
    if (isCourtship && C - A > 1.0) {
      const leftT = inner.querySelector("#" + s.id + "-c0 .part-torso");
      const rightT = inner.querySelector("#" + s.id + "-c1 .part-torso");
      if (leftT) tl.to(leftT, { rotation: 4, svgOrigin: "160 320", duration: 1.6, ease: "sine.inOut", overwrite: "auto" }, A + 0.5);
      if (rightT) tl.to(rightT, { rotation: 4, svgOrigin: "160 320", duration: 1.6, ease: "sine.inOut", overwrite: "auto" }, A + 0.7);
    }
    if (isIntimate && C - A > 1.5) {
      const c0 = inner.querySelector("#" + s.id + "-c0 .rig-root");
      const c1 = inner.querySelector("#" + s.id + "-c1 .rig-root");
      const t0 = inner.querySelector("#" + s.id + "-c0 .part-torso");
      const t1 = inner.querySelector("#" + s.id + "-c1 .part-torso");
      const cl = inner.querySelector(".prop-curtain-l");
      const cr = inner.querySelector(".prop-curtain-r");
      const lamp = inner.querySelectorAll(".prop-lamp-flame");
      const closeT = A + Math.min(3.2, (C - A) * 0.35);
      if (c0) tl.fromTo(c0, { x: -60, y: 20 }, { x: 24, y: 36, duration: 2.0, ease: "sine.inOut", immediateRender: false }, A + 0.3);
      if (c1) tl.fromTo(c1, { x: -60, y: 20 }, { x: 24, y: 36, duration: 2.0, ease: "sine.inOut", immediateRender: false }, A + 0.3);
      if (t0) tl.to(t0, { rotation: 9, svgOrigin: "160 320", duration: 1.8, ease: "sine.inOut", overwrite: "auto" }, A + 0.8);
      if (t1) tl.to(t1, { rotation: 9, svgOrigin: "160 320", duration: 1.8, ease: "sine.inOut", overwrite: "auto" }, A + 0.8);
      if (cl) tl.fromTo(cl, { scaleX: 0.22, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 2.2, ease: "power2.inOut", immediateRender: false }, closeT);
      if (cr) tl.fromTo(cr, { scaleX: 0.22, transformOrigin: "100% 50%" }, { scaleX: 1, duration: 2.2, ease: "power2.inOut", immediateRender: false }, closeT);
      if (lamp.length) tl.to(lamp, { opacity: 0.08, scale: 0.4, duration: 1.6, ease: "power2.in", overwrite: "auto" }, closeT + 1.4);
    }

    // Scene entrance transition
    const trans = pick(ENUMS.transition, s.transition || "crossfade", "crossfade", "transition");
    const fadeIn = fx.indexOf("fade-in") > -1;
    const isDipIn = trans === "dip" && i > 0 && !s.cont;
    const isCutIn = trans === "cut" && i > 0 && !s.cont;
    const isDreamIn = trans === "dream-dissolve" && i > 0 && !s.cont;
    if (i > 0 && !fadeIn && !s.cont && !isDipIn && !isCutIn) {
      tl.fromTo(inner, { opacity: 0 }, { opacity: 1, duration: isDreamIn ? 0.75 : XF, ease: isDreamIn ? "sine.inOut" : "none", immediateRender: false }, A);
    }

    const originX = layout.length ? (layout[focusIdx].x / 1920) * 100 : 50;
    camera(inner, s, cam, A, C, originX, bgZoom);

    // Pre-collect per-character mood beats for deterministic pre-mounting
    const beats = Array.isArray(s.beats) ? s.beats : [];
    const resolveBeatChar = (bChar) => {
      if (typeof bChar === "number" && bChar >= 0 && bChar < n) return bChar;
      if (typeof bChar === "string") return chars.indexOf(bChar);
      return -1;
    };
    const perCharMoodBeats = chars.map(() => []);
    beats.forEach((b) => {
      if (!b || !b.mood || ENUMS.mood.indexOf(b.mood) === -1) return;
      const k = resolveBeatChar(b.char);
      if (k >= 0) {
        const bt = Math.max(A, Math.min(C - 0.05, A + Number(b.at || 0)));
        perCharMoodBeats[k].push({ time: bt, mood: b.mood });
      }
    });

    chars.forEach((c, k) => {
      const pos = layout[k];
      const charSc = pos.sc * (CHAR_SCALE_MAP[c] || 1);
      poseChar("#" + s.id + "-c" + k, poses[k], k, charSc, flips[k], s, rand, A, C, c, perCharMoodBeats[k]);
    });

    // Auto gaze toward partner when n >= 2 and .part-pupils exists
    if (n >= 2 && H.applyGaze) {
      chars.forEach((c, k) => {
        const sel = "#" + s.id + "-c" + k;
        if (!inner.querySelector(sel + " .part-pupils")) return;
        const partnerIdx = (hasExplicitFocus && focusIdx !== k) ? focusIdx : (k === 0 ? 1 : 0);
        const dx = layout[partnerIdx].x - layout[k].x;
        const localDir = (flips[k] ? -dx : dx) >= 0 ? "right" : "left";
        H.applyGaze(tl, sel, A + 0.05, localDir);
      });
    }

    // Automatic Active-Listener Micro-Reactions (zero tokens: idle non-talkers nod gently while partner speaks)
    if (n >= 2 && talkers.length > 0 && (C - A) >= 4.0) {
      const dur = C - A;
      chars.forEach((c, k) => {
        if (talkers.indexOf(k) > -1) return;
        if (poses[k] !== "idle-breathing" && poses[k] !== "sit") return;
        const headEl = inner.querySelector("#" + s.id + "-c" + k + " .part-head");
        if (!headEl) return;
        const nodTimes = dur >= 7.5 ? [A + dur * 0.35, A + dur * 0.72] : [A + dur * 0.45];
        nodTimes.forEach((nt) => {
          tl.to(headEl, { rotation: 3.8, svgOrigin: "160 185", duration: 0.24, ease: "power1.out", overwrite: "auto" }, nt);
          tl.to(headEl, { rotation: 0, svgOrigin: "160 185", duration: 0.34, ease: "sine.inOut", overwrite: "auto" }, nt + 0.24);
        });
      });
    }

    // Schedule mid-scene beats (action, gaze, fx) deterministically
    const shEl = inner.querySelector(".shake");
    beats.forEach((b) => {
      if (!b) return;
      const bt = Math.max(A, Math.min(C - 0.08, A + Number(b.at || 0)));
      const k = resolveBeatChar(b.char);
      if (k >= 0) {
        const sel = "#" + s.id + "-c" + k;
        if (b.action && H.actionBeat) H.actionBeat(tl, sel, bt, b.action);
        if (b.gaze && H.applyGaze) H.applyGaze(tl, sel, bt, b.gaze);
      }
      if (b.fx === "shake" && C - bt > 0.65) triggerShake(shEl, rand, bt);
      if (b.fx === "flash" && C - bt > 0.55) triggerFlash(inner, bt);
    });

    // Overlays & FX
    const add = (cls) => { const d = document.createElement("div"); d.className = "fx " + cls; inner.appendChild(d); return d; };
    const grade = s.grade && ENUMS.grade.indexOf(s.grade) > -1 ? s.grade : "none";
    if (grade !== "none") add("fx-grade-" + grade);
    if (s.staging === "flashback" || s.staging === "dream") {
      if (grade === "none") add("fx-grade-dream-sepia");
      add("fx-letterbox-top");
      add("fx-letterbox-bot");
    }

    if (fx.indexOf("fog-overlay") > -1) {
      const f1 = add("fx-fog"), f2 = add("fx-fog b");
      span(f1, { x: 0 }, { x: -260 }, s, A, C);
      span(f2, { x: -180 }, { x: 120 }, s, A, C);
    }
    ["embers", "rain", "petals", "fireflies", "dust-motes", "snow"].forEach((k) => {
      if (fx.indexOf(k) > -1) particles(inner, s, rand, k, A, C);
    });
    if (fx.indexOf("speedlines") > -1) addSpeedlines(inner, rand, A, C);
    if (fx.indexOf("candle-flicker") > -1) {
      const c = add("fx-candle");
      let t = A;
      while (t < C - 0.1) { const d = 0.12 + rand() * 0.26; tl.to(c, { opacity: 0.55 + rand() * 0.45, duration: d, ease: "sine.inOut" }, t); t += d; }
    }
    if (fx.indexOf("vignette") > -1) add("fx-vignette");

    const shakeT = A + (poses.indexOf("action") > -1 ? 0.95 : 0.4);
    if (fx.indexOf("shake") > -1 && C - shakeT > 0.7) triggerShake(shEl, rand, shakeT);
    if (fx.indexOf("flash") > -1 && C - shakeT > 0.6) triggerFlash(inner, shakeT);

    if (s.title) {
      const tc = document.createElement("div");
      const theme = s.theme || CFG.theme || "T1";
      tc.className = "title-card theme-" + theme;
      const parts = String(s.title).split("|");
      tc.innerHTML = esc(parts[0]) + (parts[1] ? `<small>${esc(parts[1])}</small>` : "");
      inner.appendChild(tc);
      tl.fromTo(tc, { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 1.2, ease: "power2.out", immediateRender: false }, A + 0.4);
      tl.to(tc, { opacity: 0, duration: 0.8, ease: "power1.in" }, Math.max(A + 2, B - 1.0));
    }

    if (s.chapter) {
      const cc = document.createElement("div");
      cc.className = "chapter-card";
      const cParts = String(s.chapter).split("|");
      cc.innerHTML = esc(cParts[0]) + (cParts[1] ? `<small>${esc(cParts[1])}</small>` : "");
      inner.appendChild(cc);
      const outAt = Math.min(B - 0.5, A + 4.8);
      tl.fromTo(cc, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.65, ease: "power2.out", immediateRender: false }, A + 0.6);
      if (outAt > A + 1.4) tl.to(cc, { opacity: 0, x: -12, duration: 0.55, ease: "power1.in" }, outAt);
    }

    if (s.metric) {
      const mc = document.createElement("div");
      mc.className = "metric-card";
      const valEl = document.createElement("div");
      valEl.className = "metric-val";
      const lblEl = document.createElement("div");
      lblEl.className = "metric-label";
      mc.appendChild(valEl);
      mc.appendChild(lblEl);
      inner.appendChild(mc);

      if (typeof s.metric === "string") {
        const mp = s.metric.split("|");
        valEl.textContent = mp[0] || "";
        lblEl.textContent = mp[1] || "";
      } else if (typeof s.metric === "object") {
        const fromV = Number(s.metric.from) || 0;
        const toV = Number(s.metric.to) || 0;
        const dec = Math.max(0, Number(s.metric.decimals) || 0);
        const pfx = s.metric.prefix ? String(s.metric.prefix) : "";
        const sfx = s.metric.suffix ? String(s.metric.suffix) : "";
        const fmt = (n) => pfx + n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + sfx;
        valEl.textContent = fmt(fromV);
        lblEl.textContent = s.metric.label ? String(s.metric.label) : "";
        const proxy = { v: fromV };
        const rollEnd = Math.max(A + 0.8, B - 0.35);
        tl.to(proxy, {
          v: toV,
          duration: Math.max(0.2, rollEnd - (A + 0.35)),
          ease: "power1.inOut",
          onUpdate: () => { valEl.textContent = fmt(proxy.v); }
        }, A + 0.35);
      }

      tl.fromTo(mc, { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.45, ease: "power2.out", immediateRender: false }, A + 0.25);
      const mOut = Math.max(A + 1.0, B - 0.35);
      tl.to(mc, { opacity: 0, duration: 0.35, ease: "power1.in" }, mOut);
    }

    add("fx-grain");

    // Dream-dissolve radial glow overlay
    const isDreamOut = nextScene && nextScene.transition === "dream-dissolve" && !nextScene.cont && B - 0.55 > A;
    if (isDreamIn || isDreamOut) {
      const dg = add("fx-dream-glow");
      if (isDreamIn) {
        tl.fromTo(dg, { opacity: 0.85 }, { opacity: 0, duration: 0.85, ease: "sine.out", immediateRender: false }, A);
      }
      if (isDreamOut) {
        tl.fromTo(dg, { opacity: 0 }, { opacity: 0.82, duration: 0.55, ease: "sine.in", immediateRender: false }, B - 0.55);
      }
    }

    const blk = add("fx-black");
    if (fadeIn && !s.cont) tl.fromTo(blk, { opacity: 1 }, { opacity: 0, duration: 0.9, ease: "power1.out" }, A);
    else if (isDipIn) tl.fromTo(blk, { opacity: 0.95 }, { opacity: 0, duration: 0.38, ease: "power2.out" }, A);

    if (fx.indexOf("fade-out") > -1 && B - 0.9 > A && B <= PART.dur + 0.01) {
      tl.fromTo(blk, { opacity: 0 }, { opacity: 1, duration: 0.9, ease: "power1.in", immediateRender: false }, B - 0.9);
    } else if (nextScene && nextScene.transition === "dip" && !nextScene.cont && B - 0.28 > A) {
      tl.fromTo(blk, { opacity: 0 }, { opacity: 0.95, duration: 0.28, ease: "power2.in", immediateRender: false }, B - 0.28);
    }

    return bg;
  }

  let prev = CFG.defaultBg || (BG_LIST.length ? BG_LIST[0] : (S.length && S[0].bg ? S[0].bg : "default"));
  S.forEach((s, i) => { prev = buildScene(s, i, prev); });
  tl.set({}, {}, PART.dur);
  window.__timelines = window.__timelines || {};
  window.__timelines["main"] = tl;
})();
