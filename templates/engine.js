/* engine.js — data-driven scene engine. Reads window.SCENES (written by scripts/kc.mjs build) and builds ONE paused GSAP timeline.
   Do not hand-edit per scene. Enum block below is the single source of truth (kc.mjs validate parses it). */
(function () {
  "use strict";
  const ENUMS = /*ENUMS*/{
    "pose": ["idle-breathing", "talk", "walk-left", "walk-right", "enter-left", "enter-right", "action", "kneel-bow"],
    "cam": ["static", "zoom-in", "zoom-out", "pan-left", "pan-right", "push-char"],
    "fx": ["vignette", "fog-overlay", "shake", "embers", "rain", "petals", "candle-flicker", "flash", "fade-in", "fade-out"],
    "bg": ["suphan-village-day", "teak-house", "riverside", "wat-temple", "rice-field", "twilight-village", "night-house", "moon-river", "ayutthaya-palace", "court-hall", "noble-chamber", "prison", "deep-forest-night", "battlefield", "storm-sky", "cremation-fire"],
    "mood": ["calm", "happy", "love", "sad", "angry", "shock", "smirk", "stern"]
  }/*END*/;

  const FACE_Y = {
    "char-plai-kaeo": [138, 166], "char-nang-phim": [139, 165], "char-khun-chang": [140, 166],
    "char-khun-krai": [131, 162], "char-phra-phanwasa": [141, 170], "char-khun-phaen": [131, 160],
    "char-nang-wanthong": [138, 163], "char-khun-chang-adult": [140, 168], "char-monk-plai": [138, 164],
    "char-nang-sai-thong": [138, 163], "char-nang-laothong": [138, 163], "char-kuman-thong": [148, 173],
    "char-phlai-ngam": [138, 166], "char-thong-prasi": [136, 160], "char-khun-sriwichai": [132, 162],
    "char-thep-thong": [137, 161], "char-phan-son": [134, 160], "char-sri-prachan": [136, 160],
    "char-luang-ritthanon": [132, 162]
  };

  const XF = 0.4, GROUND = 930, CHAR_SCALE = 1.15, RIG_W = 320, RIG_FOOT = 455;
  const WARRIORS = ["char-khun-phaen", "char-khun-krai", "char-phan-son", "char-luang-ritthanon"];
  const PAR = { far: 0.35, mid: 0.65, near: 1, chars: 1, front: 1.25 };
  const S = window.SCENES || [];
  const PART = window.PART || { dur: S.length ? S[S.length - 1].end : 1 };
  const tl = gsap.timeline({ paused: true });
  const H = window.AnimHelpers, RIG = window.CharacterRig;
  const sineIO = gsap.parseEase("sine.inOut");

  function prng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function pick(list, v, fb, what) { if (list.indexOf(v) > -1) return v; console.warn("[engine] unknown " + what + ": " + v + " → " + fb); return fb; }

  // Tween that stays continuous when a scene is split across a part boundary (os/oe = original start/end, local time).
  function span(target, from, to, s, A, C, extra) {
    const os = s.os !== undefined ? s.os : A, oe = s.oe !== undefined ? s.oe : C, len = Math.max(0.01, oe - os);
    const pA = sineIO(Math.max(0, (A - os) / len)), pC = sineIO(Math.min(1, (C - os) / len));
    const lerp = (p) => { const o = {}; for (const k in to) o[k] = from[k] + (to[k] - from[k]) * p; return o; };
    tl.fromTo(target, Object.assign(lerp(pA), extra || {}), Object.assign(lerp(pC), { duration: Math.max(0.01, C - A), ease: "none", immediateRender: false }), A);
  }

  function camera(el, s, cam, A, C, originX) {
    const layers = ["far", "mid", "near", "chars", "front"].filter((k) => el.querySelector(".l-" + k));
    layers.forEach((k) => {
      const t = el.querySelector(".l-" + k), m = PAR[k];
      const base = { transformOrigin: (cam === "push-char" ? originX : 50) + "% 58%" };
      gsap.set(t, base);
      if (cam === "zoom-in") span(t, { scale: 1, x: 0 }, { scale: 1 + 0.12 * m, x: 0 }, s, A, C);
      else if (cam === "zoom-out") span(t, { scale: 1 + 0.12 * m, x: 0 }, { scale: 1, x: 0 }, s, A, C);
      else if (cam === "pan-left") span(t, { scale: 1.04, x: 120 * m }, { scale: 1.04, x: -120 * m }, s, A, C);
      else if (cam === "pan-right") span(t, { scale: 1.04, x: -120 * m }, { scale: 1.04, x: 120 * m }, s, A, C);
      else if (cam === "push-char") span(t, { scale: 1, x: 0 }, { scale: 1 + 0.24 * m, x: 0 }, s, A, C);
      else span(t, { scale: 1, x: 0 }, { scale: 1.015 + 0.01 * m, x: 0 }, s, A, C);
    });
  }

  function particles(el, s, rand, kind, A, C) {
    const cfg = {
      embers: { n: 34, T: [5, 9], y0: 1120, y1: -40, dx: 60, mk: (r) => `<circle r="${(2 + r() * 3.5).toFixed(1)}" fill="${r() < 0.5 ? "#ff6b35" : "#ffb347"}" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>` },
      rain: { n: 70, T: [0.55, 0.95], y0: -120, y1: 1180, dx: -90, mk: (r) => `<line x1="0" y1="0" x2="-10" y2="${(40 + r() * 30).toFixed(0)}" stroke="#c8d4ec" stroke-width="2" opacity="${(0.25 + r() * 0.35).toFixed(2)}"/>` },
      petals: { n: 24, T: [7, 11], y0: -60, y1: 1140, dx: 160, mk: (r) => `<ellipse rx="${(7 + r() * 5).toFixed(1)}" ry="${(4 + r() * 2).toFixed(1)}" fill="${r() < 0.5 ? "#f2b8c6" : "#fff0c8"}" opacity="0.85"/>` }
    }[kind];
    const box = document.createElement("div");
    box.className = "fx fx-" + kind;
    let inner = "";
    for (let i = 0; i < cfg.n; i++) inner += `<g class="p">${cfg.mk(rand)}</g>`;
    box.innerHTML = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">${inner}</svg>`;
    el.appendChild(box);
    const total = C - A;
    box.querySelectorAll(".p").forEach((p) => {
      const x = rand() * 1920, T = cfg.T[0] + rand() * (cfg.T[1] - cfg.T[0]), f = rand();
      const yAt = (q) => cfg.y0 + (cfg.y1 - cfg.y0) * q;
      gsap.set(p, { x: x, y: yAt(f) });
      const first = T * (1 - f);
      tl.fromTo(p, { x: x, y: yAt(f), rotation: 0 }, { x: x + cfg.dx * (1 - f), y: cfg.y1, rotation: kind === "petals" ? 220 * (1 - f) : 0, duration: Math.min(first, total), ease: "none", immediateRender: false }, A);
      if (first < total) {
        const reps = Math.ceil((total - first) / T) - 1;
        tl.fromTo(p, { x: x, y: cfg.y0, rotation: 0 }, { x: x + cfg.dx, y: cfg.y1, rotation: kind === "petals" ? 220 : 0, duration: T, ease: "none", repeat: Math.max(0, reps), immediateRender: false }, A + first);
      }
    });
  }

  function inferMood(s, cid, pose) {
    if (s.staging === "courtship" || s.staging === "intimate") return "love";
    const fx = s.fx || [], bg = s.bg || "";
    const intense = fx.indexOf("shake") > -1 || fx.indexOf("flash") > -1;
    const darkBg = bg === "storm-sky" || bg === "cremation-fire" || bg === "prison" || bg === "deep-forest-night";
    const petals = fx.indexOf("petals") > -1;
    const isChang = cid === "char-khun-chang" || cid === "char-khun-chang-adult";
    if (pose === "action") return isChang ? "angry" : (intense || darkBg || bg === "battlefield" || bg === "court-hall" ? "angry" : "stern");
    if (pose === "kneel-bow") {
      if (intense || bg === "storm-sky") return "shock";
      if (darkBg || bg === "night-house" || bg === "twilight-village") return "sad";
      if (bg === "court-hall" || bg === "ayutthaya-palace") return cid === "char-nang-wanthong" ? "sad" : "stern";
      return petals ? "love" : "sad";
    }
    if (isChang) {
      if (s.prop === "treasure" || bg === "noble-chamber" || bg === "twilight-village") return "smirk";
      if (darkBg) return "sad";
    }
    if (cid === "char-phra-phanwasa") return bg === "court-hall" ? "stern" : "calm";
    if (petals) {
      if (bg === "rice-field" || bg === "suphan-village-day" || bg === "teak-house") return (cid === "char-nang-phim" || cid === "char-nang-wanthong" || cid === "char-plai-kaeo" || cid === "char-phlai-ngam" || cid === "char-monk-plai") ? "love" : "happy";
      return "happy";
    }
    if (bg === "cremation-fire" || bg === "prison" || bg === "storm-sky") return "sad";
    if (bg === "night-house" && fx.indexOf("fog-overlay") > -1) return "sad";
    if (bg === "battlefield" || bg === "deep-forest-night") return "stern";
    if (pose === "talk") return bg === "court-hall" ? "stern" : "happy";
    return "calm";
  }

  function applyMood(sel, cid, mood, pose, t0, C) {
    const head = document.querySelector(sel + " .part-head");
    if (!head) return;
    const fy = FACE_Y[cid] || [138, 164];
    const ey = fy[0], my = fy[1], by = ey - 13;
    const NS = "http://www.w3.org/2000/svg";
    if (mood && mood !== "calm") {
      head.querySelectorAll('[class*="part-mouth-"], [class*="part-brow"]').forEach((el) => { el.setAttribute("opacity", "0"); });
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "part-mood mood-" + mood);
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
      g.innerHTML = h;
      head.appendChild(g);
      // Animate tears / sweat drops / floating heart subtly
      const tears = g.querySelectorAll(".mood-tear");
      if (tears.length && C - t0 > 1.2) {
        const dur = Math.min(2.6, (C - t0) * 0.5);
        const reps = Math.max(0, Math.floor((C - t0) / dur) - 1);
        tl.fromTo(tears, { y: 0, opacity: 0.9 }, { y: 20, opacity: 0.15, duration: dur, ease: "sine.in", repeat: reps, immediateRender: false }, t0 + 0.3);
      }
      const acc = g.querySelector(".mood-accent");
      if (acc && C - t0 > 1.0) {
        const reps = Math.max(0, Math.floor((C - t0) / 1.4) - 1);
        tl.fromTo(acc, { y: 0, scale: 0.9 }, { y: -7, scale: 1.12, duration: 0.7, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, t0 + 0.2);
      }
    }
  }

  function poseChar(sel, pose, k, sc, flip, s, rand, A, C, cid) {
    const v = (dx) => (flip ? -dx : dx) / sc; // visual px → rig units
    const ph = rand();
    const delay = (s.enterAt && s.enterAt[k] > 0) ? s.enterAt[k] : 0;
    const t0 = Math.min(C - 0.25, A + delay);
    const mood = (s.mood && s.mood[k] && ENUMS.mood.indexOf(s.mood[k]) > -1) ? s.mood[k] : inferMood(s, cid, pose);
    applyMood(sel, cid, mood, pose, t0, C);
    if (delay > 0 && H.hideUntil) {
      H.hideUntil(tl, sel, t0, 0, 0);
      if (pose !== "enter-left" && pose !== "enter-right" && H.reveal) {
        H.reveal(tl, sel, t0, { fromY: 20, duration: 0.7 });
      }
    }
    const idle = (a, b) => { if (b - a > 0.45) H.idleLife(tl, sel, a, b, { phase: ph, amp: 0.8 }); };
    const fresh = !s.cont;
    if (pose === "talk") H.talkGesture(tl, sel, t0, C, { step: 1.05 + rand() * 0.35 });
    else if (pose === "walk-left" || pose === "walk-right") {
      const cnt = s.char ? s.char.length : 1;
      const maxD = cnt >= 5 ? 50 : cnt >= 3 ? 90 : cnt === 2 ? 150 : 240;
      const w = Math.min(C - t0 - 0.3, 5.5), d = Math.min(maxD, 40 * w), dir = pose === "walk-left" ? -1 : 1;
      H.walkCycle(tl, sel, t0, t0 + w, v(-dir * d / 2), v(dir * d / 2), { bounce: 3, legAmp: 10, armAmp: 10 });
      idle(t0 + w, C);
    } else if ((pose === "enter-left" || pose === "enter-right") && fresh) {
      const from = pose === "enter-left" ? -320 : 320, w = Math.min(1.8, C - t0 - 0.2);
      H.walkCycle(tl, sel, t0, t0 + w, v(from), 0, { fadeIn: true, bounce: 3, legAmp: 10, armAmp: 10 });
      idle(t0 + w, C);
    } else if (pose === "action") {
      const type = WARRIORS.indexOf(cid) > -1 ? "slash" : cid === "char-kuman-thong" ? "celebrate" : "point";
      const t1 = t0 + (delay > 0 ? 0.85 : 0.6) + k * 0.25;
      H.actionBeat(tl, sel, t1, type);
      if (C - t0 > 8) { const t2 = t0 + (C - t0) * 0.55; idle(t1 + 1.2, t2 - 0.1); H.actionBeat(tl, sel, t2, type); idle(t2 + 1.2, C); }
      else idle(t1 + 1.2, C);
    } else if (pose === "kneel-bow") {
      const kt = t0 + (delay > 0 ? 0.75 : 0.3);
      tl.fromTo(sel + " .rig-root", { y: 0 }, { y: 22, duration: 0.6, ease: "power2.inOut", immediateRender: false }, kt);
      H.actionBeat(tl, sel, kt, "bow");
    } else idle(t0, C);
  }

  function buildScene(s, i, prevBg) {
    const host = document.getElementById(s.id);
    if (!host) return prevBg;
    const inner = host.querySelector(".scene-inner");
    const rand = prng(s.seed * 7919 + 13);
    const bg = pick(ENUMS.bg, s.bg, prevBg, "bg");
    const cam = pick(ENUMS.cam, s.cam, "static", "cam");
    const chars = (s.char || []).filter((c) => RIG && (RIG.getMarkup ? RIG.getMarkup(c) : true));
    const poses = chars.map((c, k) => pick(ENUMS.pose, (s.pose || [])[k], "idle-breathing", "pose"));
    const fx = (s.fx || []).filter((f) => ENUMS.fx.indexOf(f) > -1 || (console.warn("[engine] unknown fx: " + f), false));
    const A = s.start, B = s.end, C = Math.min(PART.dur, i < S.length - 1 ? B + XF : B);
    const L = window.KCBackgrounds.build(bg, rand, s.id + "_");
    const crowdSvg = s.crowd && window.KCBackgrounds.crowd ? window.KCBackgrounds.crowd(s.crowd) : "";
    const propSvg = s.prop && window.KCBackgrounds.prop ? window.KCBackgrounds.prop(s.prop) : "";

    const isCourtship = s.staging === "courtship" && chars.length === 2;
    const isIntimate = s.staging === "intimate" && chars.length === 2;
    const n = chars.length;
    const layout = (function () {
      if (n === 0) return [];
      if (n === 1) return [{ x: 960, y: GROUND, sc: CHAR_SCALE }];
      if (n === 2) {
        const pair = isIntimate ? [835, 1085] : isCourtship ? [760, 1160] : [640, 1280];
        return pair.map((x) => ({ x, y: GROUND, sc: CHAR_SCALE }));
      }
      if (n === 3) return [560, 960, 1360].map((x) => ({ x, y: GROUND, sc: 1.06 }));
      if (n === 4) return [490, 800, 1120, 1430].map((x) => ({ x, y: GROUND, sc: 0.98 }));
      if (n <= 7) {
        const sc = n === 5 ? 0.92 : n === 6 ? 0.85 : 0.80;
        const pad = 300, span = 1920 - pad * 2;
        return Array.from({ length: n }, (_, k) => ({ x: pad + (span * k) / (n - 1), y: GROUND, sc }));
      }
      // 8+ characters: 2-row depth staging (back row rendered first, then front row)
      const backN = Math.ceil(n / 2), frontN = n - backN;
      const out = [];
      for (let k = 0; k < backN; k++) out.push({ x: 280 + ((1360) * k) / Math.max(1, backN - 1), y: GROUND - 55, sc: 0.74 });
      for (let k = 0; k < frontN; k++) out.push({ x: 340 + ((1240) * k) / Math.max(1, frontN - 1), y: GROUND + 8, sc: 0.82 });
      return out;
    })();
    const isSmallFloorProp = s.prop === "treasure" || s.prop === "offering-tray" || s.prop === "alms-bowl";
    const isFullFrontProp = s.prop === "kuman-ritual" || s.prop === "forge-sword" || s.prop === "fire-pit" || s.prop === "giant-crocodile" || s.prop === "prison-bars" || s.prop === "bodhi-trees" || s.prop === "dead-bodhi" || s.prop === "execution-tragedy" || s.prop === "bridal-bed";
    const backProp = (isSmallFloorProp || isFullFrontProp) ? "" : propSvg;
    const frontProp = isSmallFloorProp ? `<g transform="translate(0,48)">${propSvg}</g>` : isFullFrontProp ? propSvg : "";
    let stage = backProp + crowdSvg;
    chars.forEach((c, k) => {
      const p = poses[k], pos = layout[k];
      const flip = (n >= 2 && pos.x > 960) || p === "walk-left" || p === "enter-right";
      const tx = (pos.x - (RIG_W / 2) * pos.sc).toFixed(1), ty = (pos.y - RIG_FOOT * pos.sc).toFixed(1);
      stage += `<g transform="translate(${tx},${ty}) scale(${pos.sc})"><g${flip ? ` transform="translate(${RIG_W},0) scale(-1,1)"` : ""}><g id="${s.id}-c${k}"></g></g></g>`;
    });
    stage += frontProp;
    inner.innerHTML =
      `<div class="shake"><div class="layer l-far">${L.far}</div><div class="layer l-mid">${L.mid}</div><div class="layer l-near">${L.near}</div>` +
      `<div class="layer l-chars"><svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${stage}</svg></div>` +
      (L.front ? `<div class="layer l-front">${L.front}</div>` : "") + `</div>`;
    chars.forEach((c, k) => { try { RIG.mount("#" + s.id + "-c" + k, c); } catch (e) { console.warn("[engine] mount failed " + c, e); } });

    // Animate dynamic set-piece props (flames, rising wisps, crocodile surge, sword sparks)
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
      const reps = Math.max(0, Math.floor((C - A) / 2.2) - 1);
      tl.fromTo(croc, { x: -45, y: 8 }, { x: 45, y: -10, duration: 1.1, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    const spark = inner.querySelectorAll(".prop-spark");
    if (spark.length && C - A > 0.8) {
      const reps = Math.max(0, Math.floor((C - A) / 1.0) - 1);
      tl.fromTo(spark, { opacity: 0.78, scale: 0.98 }, { opacity: 1, scale: 1.03, duration: 0.5, yoyo: true, repeat: reps * 2 + 1, ease: "sine.inOut", immediateRender: false }, A);
    }
    // Tender lean-in choreography for courtship staging
    if (isCourtship && C - A > 1.0) {
      const leftT = inner.querySelector("#" + s.id + "-c0 .part-torso");
      const rightT = inner.querySelector("#" + s.id + "-c1 .part-torso");
      if (leftT) tl.to(leftT, { rotation: 4, svgOrigin: "160 320", duration: 1.6, ease: "sine.inOut", overwrite: "auto" }, A + 0.5);
      if (rightT) tl.to(rightT, { rotation: 4, svgOrigin: "160 320", duration: 1.6, ease: "sine.inOut", overwrite: "auto" }, A + 0.7);
    }
    // Classic Thai "บทอัศจรรย์" bridal-chamber choreography: embrace -> silk curtains sweep closed -> oil lamp dims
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

    // entrance crossfade / fade from black
    const fadeIn = fx.indexOf("fade-in") > -1;
    if (i > 0 && !fadeIn && !s.cont) tl.fromTo(inner, { opacity: 0 }, { opacity: 1, duration: XF, ease: "none", immediateRender: false }, A);

    camera(inner, s, cam, A, C, layout.length ? (layout[0].x / 1920) * 100 : 50);
    const shakeT = A + (poses.indexOf("action") > -1 ? 0.95 : 0.4);
    chars.forEach((c, k) => {
      const pos = layout[k];
      poseChar("#" + s.id + "-c" + k, poses[k], k, pos.sc, (n >= 2 && pos.x > 960) || poses[k] === "walk-left" || poses[k] === "enter-right", s, rand, A, C, c);
    });

    // overlays
    const add = (cls) => { const d = document.createElement("div"); d.className = "fx " + cls; inner.appendChild(d); return d; };
    if (fx.indexOf("fog-overlay") > -1) {
      const f1 = add("fx-fog"), f2 = add("fx-fog b");
      span(f1, { x: 0 }, { x: -260 }, s, A, C);
      span(f2, { x: -180 }, { x: 120 }, s, A, C);
    }
    ["embers", "rain", "petals"].forEach((k) => { if (fx.indexOf(k) > -1) particles(inner, s, rand, k, A, C); });
    if (fx.indexOf("candle-flicker") > -1) {
      const c = add("fx-candle");
      let t = A;
      while (t < C - 0.1) { const d = 0.12 + rand() * 0.26; tl.to(c, { opacity: 0.55 + rand() * 0.45, duration: d, ease: "sine.inOut" }, t); t += d; }
    }
    if (fx.indexOf("vignette") > -1) add("fx-vignette");
    if (fx.indexOf("shake") > -1 && C - shakeT > 0.7) {
      const sh = inner.querySelector(".shake");
      for (let n = 0; n < 12; n++) tl.to(sh, { x: (rand() - 0.5) * 30 * (1 - n / 12), y: (rand() - 0.5) * 22 * (1 - n / 12), duration: 0.05, ease: "none" }, shakeT + n * 0.05);
      tl.to(sh, { x: 0, y: 0, duration: 0.08, ease: "power1.out" }, shakeT + 0.6);
    }
    if (fx.indexOf("flash") > -1 && C - shakeT > 0.6) {
      const fl = add("fx-flash");
      tl.fromTo(fl, { opacity: 0 }, { opacity: 0.85, duration: 0.06, ease: "none", immediateRender: false }, shakeT);
      tl.to(fl, { opacity: 0, duration: 0.5, ease: "power2.out" }, shakeT + 0.06);
    }
    if (s.title) {
      const tc = document.createElement("div");
      tc.className = "title-card";
      const parts = String(s.title).split("|");
      tc.innerHTML = esc(parts[0]) + (parts[1] ? `<small>${esc(parts[1])}</small>` : "");
      inner.appendChild(tc);
      tl.fromTo(tc, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 1.2, ease: "power2.out", immediateRender: false }, A + 0.4);
      tl.to(tc, { opacity: 0, duration: 0.8, ease: "power1.in" }, Math.max(A + 2, B - 1.0));
    }
    const blk = add("fx-black");
    if (fadeIn && !s.cont) tl.fromTo(blk, { opacity: 1 }, { opacity: 0, duration: 0.9, ease: "power1.out" }, A);
    if (fx.indexOf("fade-out") > -1 && B - 0.9 > A && B <= PART.dur + 0.01) tl.fromTo(blk, { opacity: 0 }, { opacity: 1, duration: 0.9, ease: "power1.in", immediateRender: false }, B - 0.9);
    return bg;
  }

  let prev = "suphan-village-day";
  S.forEach((s, i) => { prev = buildScene(s, i, prev); });
  tl.set({}, {}, PART.dur);
  window.__timelines = window.__timelines || {};
  window.__timelines["main"] = tl;
})();
