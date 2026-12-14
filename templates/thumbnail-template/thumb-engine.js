/* thumb-engine.js — Reusable Data-Driven 1280x720 High-CTR Thumbnail Engine
 * Supports 3 High-CTR layouts: "versus-split" | "hero-closeup" | "mystery-reveal"
 * 100% offline & deterministic HyperFrames runtime (no CDN, no rAF, no CSS keyframe animations, no Math.random).
 */
(function () {
  "use strict";

  const DATA = window.THUMB_DATA;
  if (!DATA || typeof DATA !== "object") {
    throw new Error("window.THUMB_DATA is required before loading thumb-engine.js");
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const stage = document.getElementById("stage");
  if (!stage) throw new Error("#stage element is required");
  if (DATA.title) document.title = DATA.title;

  // 6 Theme Pack Color Presets (T1..T6) aligned with Story Studio Engine v2
  const THEME_PRESETS = {
    T1: {
      name: "Royal Epic",
      bgA: "#16102b",
      bgB: "#3b1424",
      splitLeftA: "#243b61",
      splitLeftB: "#0f192d",
      splitRightA: "#7a1919",
      splitRightB: "#290709",
      accent: "#FFE45E",
      pillBg: "#B82924",
      text1: "#FFE45E",
      text2: "#FFFDF5",
      stroke: "#1B0D07",
      rim: "#FFCC4D",
      ray: "#FFE45E"
    },
    T2: {
      name: "Warm Magical Folktale",
      bgA: "#2b1708",
      bgB: "#6b3810",
      splitLeftA: "#3d5a3b",
      splitLeftB: "#182819",
      splitRightA: "#8c3b14",
      splitRightB: "#331206",
      accent: "#FFE680",
      pillBg: "#C84B17",
      text1: "#FFE680",
      text2: "#FFFDF5",
      stroke: "#211005",
      rim: "#FFB84D",
      ray: "#FFD966"
    },
    T3: {
      name: "Dark Folklore & Horror",
      bgA: "#091318",
      bgB: "#1a2f38",
      splitLeftA: "#1b3a47",
      splitLeftB: "#09141a",
      splitRightA: "#5c141c",
      splitRightB: "#1c0508",
      accent: "#F5C45E",
      pillBg: "#7A1C1C",
      text1: "#FFF2C2",
      text2: "#F0F7F9",
      stroke: "#080D10",
      rim: "#5EEAD4",
      ray: "#99F6E4"
    },
    T4: {
      name: "Archival History & Sepia",
      bgA: "#1c1510",
      bgB: "#473526",
      splitLeftA: "#3c3228",
      splitLeftB: "#19140f",
      splitRightA: "#6e2318",
      splitRightB: "#290c08",
      accent: "#F2D28B",
      pillBg: "#8C2318",
      text1: "#F8E3B4",
      text2: "#FFFDF5",
      stroke: "#1A120B",
      rim: "#E2B474",
      ray: "#F2D28B"
    },
    T5: {
      name: "Mythic Action & Dusk",
      bgA: "#0d1528",
      bgB: "#2b1638",
      splitLeftA: "#18426b",
      splitLeftB: "#091a2e",
      splitRightA: "#8a231c",
      splitRightB: "#2e0909",
      accent: "#FFD84D",
      pillBg: "#D9381E",
      text1: "#FFD84D",
      text2: "#FFFFFF",
      stroke: "#0B0F1A",
      rim: "#38BDF8",
      ray: "#7DD3FC"
    },
    T6: {
      name: "River & Forest Legend",
      bgA: "#0c2018",
      bgB: "#1d4530",
      splitLeftA: "#1c523b",
      splitLeftB: "#0a2117",
      splitRightA: "#7a3b12",
      splitRightB: "#291205",
      accent: "#FFE066",
      pillBg: "#B84A14",
      text1: "#FFE066",
      text2: "#FFFDF5",
      stroke: "#0B1912",
      rim: "#7AE582",
      ray: "#A7F3D0"
    }
  };

  const baseTheme = THEME_PRESETS[DATA.theme] || THEME_PRESETS.T1;
  const pal = Object.assign({}, baseTheme, DATA.palette || {});

  function esc(str) {
    return String(str == null ? "" : str).replace(/[&<>"]/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    })[ch]);
  }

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

  function getFaceY(charId) {
    const map =
      (DATA.faceY && DATA.faceY[charId]) ||
      (window.STORY_CONFIG && window.STORY_CONFIG.faceY && window.STORY_CONFIG.faceY[charId]) ||
      (window.FACE_Y && window.FACE_Y[charId]);
    return Array.isArray(map) && map.length >= 2 ? map : [138, 164];
  }

  function getCharScale(charId, explicitScale) {
    if (typeof explicitScale === "number") return explicitScale;
    const map =
      DATA.charScaleMap ||
      (window.STORY_CONFIG && window.STORY_CONFIG.charScaleMap) ||
      window.CHAR_SCALE_MAP ||
      (window.CharacterRig && window.CharacterRig.SCALE_MAP);
    return map && typeof map[charId] === "number" ? map[charId] : 1.0;
  }

  // FACE_Y-aware rich SVG applyMood (blush, heart, tears, sweat, angry-vein, expressive brows & mouth)
  function applyMood(svgEl, charId, mood) {
    if (!svgEl || !mood || mood === "calm") return;
    const head = svgEl.querySelector(".part-head");
    if (!head) return;

    const fy = getFaceY(charId);
    const ey = fy[0];
    const my = fy[1];
    const by = ey - 13;

    head.querySelectorAll('[class*="part-mouth-"], [class*="part-brow"]').forEach((el) => {
      el.setAttribute("opacity", "0");
    });

    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "part-mood mood-" + mood);
    let h = "";
    if (mood === "happy") {
      h += `<ellipse cx="131" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.46"/>`;
      h += `<ellipse cx="189" cy="${ey + 13}" rx="10" ry="5.5" fill="#e57373" opacity="0.46"/>`;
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
    if (!h) return;
    g.innerHTML = h;
    head.appendChild(g);
  }

  // Apply optional static pose overrides obeying canonical 320x480 joint pivots
  function applyStaticPose(svgEl, cfg) {
    if (!svgEl || !cfg) return;
    const setRot = (sel, val, origin) => {
      if (typeof val !== "number") return;
      const el = svgEl.querySelector(sel);
      if (el) gsap.set(el, { rotation: val, svgOrigin: origin });
    };
    setRot(".part-head", cfg.headRot, "160 185");
    setRot(".part-torso", cfg.torsoRot, "160 320");
    setRot(".part-arm-l", cfg.armLRot, "118 220");
    setRot(".part-arm-r", cfg.armRRot, "202 220");
    setRot(".part-forearm-l", cfg.forearmLRot, "104 256");
    setRot(".part-forearm-r", cfg.forearmRRot, "216 256");
  }

  // Mount character close-up centered on face (160, 150) at (cx, cy) with scale
  function createThumbActor(cfg, defaults) {
    if (!cfg || !cfg.id || !window.CharacterRig) return null;
    const cx = typeof cfg.x === "number" ? cfg.x : defaults.x;
    const cy = typeof cfg.y === "number" ? cfg.y : defaults.y;
    const baseScale = typeof cfg.scale === "number" ? cfg.scale : defaults.scale;
    const charScale = getCharScale(cfg.id);
    // Keep face close-up prominent even for child rigs (clamp minimum close-up compensation)
    const effectiveScale = baseScale * Math.max(0.86, charScale);
    const flip = typeof cfg.flip === "boolean" ? cfg.flip : Boolean(defaults.flip);

    const wrap = document.createElement("div");
    wrap.className = "thumb-actor-wrap" + (cfg.silhouette ? " is-silhouette" : "");
    wrap.style.left = (cx - 160) + "px";
    wrap.style.top = (cy - 150) + "px";

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 320 480");
    wrap.appendChild(svg);

    window.CharacterRig.mount(svg, cfg.id);
    applyMood(svg, cfg.id, cfg.mood || "calm");
    applyStaticPose(svg, cfg);

    if (flip) {
      svg.style.transform = "scaleX(-1)";
    }
    gsap.set(wrap, { scale: effectiveScale });
    return wrap;
  }

  // Build procedural SVG background (KCBackgrounds / StoryBackgrounds) or hybrid local bgImage
  function createBackgroundLayer(opts) {
    const layer = document.createElement("div");
    layer.className = "thumb-layer";
    const blurCls = opts && opts.blur ? " thumb-bg-blur" : "";

    if (DATA.bgImage) {
      const img = document.createElement("img");
      img.className = "thumb-bg-img" + blurCls;
      img.src = DATA.bgImage;
      img.alt = "";
      layer.appendChild(img);
      return layer;
    }

    const bgLib = window.KCBackgrounds || window.StoryBackgrounds;
    if (DATA.bg && bgLib && typeof bgLib.build === "function") {
      const holder = document.createElement("div");
      holder.className = "thumb-layer thumb-bg-svg" + blurCls;
      const built = bgLib.build(DATA.bg, mulberry32(DATA.seed || 20260720), "th_");
      holder.innerHTML = (built.far || "") + (built.mid || "") + (built.near || "");
      layer.appendChild(holder);
      return layer;
    }

    layer.style.background = `radial-gradient(ellipse at 50% 42%, ${pal.bgB} 0%, ${pal.bgA} 100%)`;
    return layer;
  }

  function createCenterPropLayer(cx, cy, scale) {
    const bgLib = window.KCBackgrounds || window.StoryBackgrounds;
    let inner = "";
    if (DATA.centerPropSvg) {
      inner = `<g transform="translate(${cx}, ${cy}) scale(${scale})">${DATA.centerPropSvg}</g>`;
    } else if (DATA.prop && bgLib && typeof bgLib.prop === "function") {
      // Scale 1920x1080 story prop cleanly into 1280x720 canvas
      inner = `<g transform="scale(0.6667)">${bgLib.prop(DATA.prop)}</g>`;
    }
    if (!inner) return null;
    const layer = document.createElement("div");
    layer.className = "thumb-layer";
    layer.innerHTML = `<svg viewBox="0 0 1280 720" width="1280" height="720" xmlns="${SVG_NS}">${inner}</svg>`;
    return layer;
  }

  function buildBurstPolygon(cx, cy, outerR, innerR, spikes) {
    const pts = [];
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
    }
    return pts.join(" ");
  }

  function buildVolumetricRays(cx, cy, count, maxR) {
    let out = "";
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2;
      const spread = (Math.PI / count) * 0.42;
      const x1 = (cx + Math.cos(a0 - spread) * maxR).toFixed(1);
      const y1 = (cy + Math.sin(a0 - spread) * maxR).toFixed(1);
      const x2 = (cx + Math.cos(a0 + spread) * maxR).toFixed(1);
      const y2 = (cy + Math.sin(a0 + spread) * maxR).toFixed(1);
      const op = i % 2 === 0 ? "0.22" : "0.11";
      out += `<polygon points="${cx},${cy} ${x1},${y1} ${x2},${y2}" fill="${pal.ray}" opacity="${op}" />`;
    }
    return out;
  }

  function estimatePillWidth(text, fontSize, minW, maxW) {
    const len = String(text || "").length;
    const est = Math.round(len * fontSize * 0.56 + 76);
    return Math.max(minW, Math.min(maxW, est));
  }

  // Deterministic SVG auto-fit so gigantic 110-145px Thai billboard hooks never clip off-canvas
  function autoFitSvgText(svgRoot, selector, maxWidth, minSize) {
    const el = svgRoot && svgRoot.querySelector(selector);
    if (!el || typeof el.getComputedTextLength !== "function") return;
    let sz = parseFloat(el.getAttribute("font-size")) || 110;
    const floor = minSize || 58;
    let guard = 0;
    while (el.getComputedTextLength() > maxWidth && sz > floor && guard < 40) {
      sz = Math.max(floor, Math.floor(sz * 0.94));
      el.setAttribute("font-size", String(sz));
      guard++;
    }
    const isGroup = el.parentElement && el.parentElement.tagName && el.parentElement.tagName.toLowerCase() === "g";
    const pillRect = isGroup ? el.parentElement.querySelector("rect.thumb-pill-bg") : null;
    const pillOuter = isGroup ? el.parentElement.querySelector("rect.thumb-pill-outer") : null;
    if (pillRect) {
      const w = Math.min(maxWidth + 84, Math.max(380, Math.round(el.getComputedTextLength() + 88)));
      const align = pillRect.getAttribute("data-align") || "center";
      if (align === "center") {
        pillRect.setAttribute("x", String(-w / 2));
        pillRect.setAttribute("width", String(w));
        if (pillOuter) {
          pillOuter.setAttribute("x", String(-w / 2 - 5));
          pillOuter.setAttribute("width", String(w + 10));
        }
      } else {
        pillRect.setAttribute("x", "0");
        pillRect.setAttribute("width", String(w));
        if (pillOuter) {
          pillOuter.setAttribute("x", "-5");
          pillOuter.setAttribute("width", String(w + 10));
        }
        el.setAttribute("x", String(w / 2));
      }
    }
  }

  // LAYOUT 1: "versus-split" — High-contrast diagonal split + 2 large close-up faces (~60-65% viewport height)
  function renderVersusSplit() {
    // Base procedural/image BG softly behind split panes
    const baseBg = createBackgroundLayer({ blur: true });
    baseBg.style.opacity = "0.28";
    stage.appendChild(baseBg);

    // Left & Right diagonal split panes
    const leftPane = document.createElement("div");
    leftPane.className = "thumb-layer";
    leftPane.style.clipPath = "polygon(0 0, 56% 0, 44% 100%, 0 100%)";
    leftPane.style.background = `linear-gradient(135deg, ${pal.splitLeftA} 0%, ${pal.splitLeftB} 100%)`;
    stage.appendChild(leftPane);

    const rightPane = document.createElement("div");
    rightPane.className = "thumb-layer";
    rightPane.style.clipPath = "polygon(56% 0, 100% 0, 100% 100%, 44% 100%)";
    rightPane.style.background = `linear-gradient(135deg, ${pal.splitRightA} 0%, ${pal.splitRightB} 100%)`;
    stage.appendChild(rightPane);

    // Comic burst radial accents behind left & right faces
    const accentSvg = document.createElement("div");
    accentSvg.className = "thumb-layer";
    accentSvg.innerHTML =
      `<svg viewBox="0 0 1280 720" width="1280" height="720" xmlns="${SVG_NS}">` +
      `<defs>` +
      `<radialGradient id="vsRimL" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${pal.rim}" stop-opacity="0.45"/><stop offset="100%" stop-color="${pal.rim}" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="vsRimR" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${pal.accent}" stop-opacity="0.42"/><stop offset="100%" stop-color="${pal.accent}" stop-opacity="0"/></radialGradient>` +
      `</defs>` +
      `<circle cx="300" cy="310" r="290" fill="url(#vsRimL)" />` +
      `<circle cx="980" cy="310" r="290" fill="url(#vsRimR)" />` +
      `<polygon points="${buildBurstPolygon(300, 310, 320, 210, 14)}" fill="${pal.accent}" opacity="0.10" />` +
      `<polygon points="${buildBurstPolygon(980, 310, 320, 210, 14)}" fill="#FFFDF5" opacity="0.10" />` +
      `</svg>`;
    stage.appendChild(accentSvg);

    // Large expressive close-up hero (left) & foil (right) — 65-75% frame height
    const leftActor = createThumbActor(DATA.leftChar, { x: 285, y: 300, scale: 3.15, flip: false });
    if (leftActor) leftPane.appendChild(leftActor);

    const rightActor = createThumbActor(DATA.rightChar, { x: 995, y: 300, scale: 3.15, flip: true });
    if (rightActor) rightPane.appendChild(rightActor);

    // Diagonal lightning divider slash
    const divider = document.createElement("div");
    divider.className = "thumb-layer";
    divider.innerHTML =
      `<svg viewBox="0 0 1280 720" width="1280" height="720" xmlns="${SVG_NS}">` +
      `<polygon points="700,0 738,0 582,720 544,720" fill="${pal.stroke}" />` +
      `<polygon points="709,0 729,0 573,720 553,720" fill="${pal.accent}" />` +
      `<path d="M652,185 L682,258 L644,274 L688,365 L614,296 L648,278 Z" fill="#FFFDF5" stroke="${pal.stroke}" stroke-width="6" stroke-linejoin="round" />` +
      `</svg>`;
    stage.appendChild(divider);

    // Optional center prop
    const propLayer = createCenterPropLayer(640, 355, DATA.centerPropScale || 0.9);
    if (propLayer) stage.appendChild(propLayer);

    // Bottom contrast scrim for crisp Thai hook legibility
    const scrim = document.createElement("div");
    scrim.className = "thumb-layer";
    scrim.style.background = "linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0) 45%, rgba(10,5,4,0.86) 100%)";
    stage.appendChild(scrim);

    // Gigantic Billboard SVG Typography (110-145px mobile-first CTR scale, paint-order="stroke fill")
    const line1 = DATA.hookLine1 || "";
    const line2 = DATA.hookLine2 || "";
    const s1 = DATA.hookLine1Size || 118;
    const s2 = DATA.hookLine2Size || 84;
    const pillW = estimatePillWidth(line2, s2, 420, 960);

    let textMarkup = "";
    if (DATA.badge) {
      textMarkup +=
        `<g transform="translate(640, 88) rotate(-3)">` +
        `<polygon points="${buildBurstPolygon(0, 0, 76, 54, 10)}" fill="${pal.pillBg}" stroke="${pal.accent}" stroke-width="5" />` +
        `<text x="0" y="17" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="48" font-weight="900" fill="#FFFDF5" stroke="${pal.stroke}" stroke-width="10" stroke-linejoin="round" paint-order="stroke fill">${esc(DATA.badge)}</text>` +
        `</g>`;
    }
    if (line1) {
      textMarkup +=
        `<text class="thumb-line1" x="640" y="536" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="${s1}" font-weight="900" fill="${pal.text1}" stroke="${pal.stroke}" stroke-width="24" stroke-linejoin="round" paint-order="stroke fill">${esc(line1)}</text>`;
    }
    if (line2) {
      textMarkup +=
        `<g transform="translate(640, 636) rotate(-1)">` +
        `<rect class="thumb-pill-bg" data-align="center" x="${-pillW / 2}" y="-54" width="${pillW}" height="102" rx="18" fill="${pal.pillBg}" stroke="${pal.accent}" stroke-width="6" />` +
        `<rect class="thumb-pill-outer" x="${-pillW / 2 - 5}" y="-59" width="${pillW + 10}" height="112" rx="22" fill="none" stroke="${pal.stroke}" stroke-width="7" />` +
        `<text class="thumb-line2" x="0" y="26" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="${s2}" font-weight="900" fill="${pal.text2}" stroke="${pal.stroke}" stroke-width="18" stroke-linejoin="round" paint-order="stroke fill">${esc(line2)}</text>` +
        `</g>`;
    }

    const textLayer = document.createElement("div");
    textLayer.className = "thumb-layer";
    textLayer.innerHTML = `<svg class="thumb-text-svg" viewBox="0 0 1280 720" xmlns="${SVG_NS}">${textMarkup}</svg>`;
    stage.appendChild(textLayer);
    const svgEl = textLayer.querySelector("svg");
    autoFitSvgText(svgEl, ".thumb-line1", 1160, 72);
    autoFitSvgText(svgEl, ".thumb-line2", 900, 58);
  }

  // LAYOUT 2: "hero-closeup" — Asymmetric cinematic BG + rim-lit large hero on right + bold 2-line hook on left
  function renderHeroCloseup() {
    // Blurred procedural BG or crisp hybrid bgImage when heroChar is part of the painted artwork
    const heroCfg = DATA.heroChar || DATA.rightChar || DATA.leftChar;
    stage.appendChild(createBackgroundLayer({ blur: Boolean(heroCfg) }));

    // Asymmetric dark vignette + left text scrim + dramatic right rim glow
    const atmLayer = document.createElement("div");
    atmLayer.className = "thumb-layer";
    atmLayer.innerHTML =
      `<svg viewBox="0 0 1280 720" width="1280" height="720" xmlns="${SVG_NS}">` +
      `<defs>` +
      `<linearGradient id="hcLeftScrim" x1="0%" y1="0%" x2="100%" y2="0%">` +
      `<stop offset="0%" stop-color="#0a0605" stop-opacity="0.86"/>` +
      `<stop offset="52%" stop-color="#0a0605" stop-opacity="0.56"/>` +
      `<stop offset="100%" stop-color="#0a0605" stop-opacity="0.14"/>` +
      `</linearGradient>` +
      `<radialGradient id="hcRimGlow" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="${pal.rim}" stop-opacity="0.72"/>` +
      `<stop offset="55%" stop-color="${pal.rim}" stop-opacity="0.22"/>` +
      `<stop offset="100%" stop-color="${pal.rim}" stop-opacity="0"/>` +
      `</radialGradient>` +
      `</defs>` +
      `<rect x="0" y="0" width="1280" height="720" fill="url(#hcLeftScrim)" />` +
      `<circle cx="940" cy="325" r="355" fill="url(#hcRimGlow)" />` +
      `</svg>`;
    stage.appendChild(atmLayer);

    // Optional centerpiece prop behind/beside hero
    const propLayer = createCenterPropLayer(730, 410, DATA.centerPropScale || 0.85);
    if (propLayer) stage.appendChild(propLayer);

    // Large expressive close-up hero on right (~68-78% viewport height face)
    const heroActor = createThumbActor(heroCfg, { x: 940, y: 315, scale: 3.35, flip: true });
    if (heroActor) stage.appendChild(heroActor);

    // Subtle edge vignette
    const vig = document.createElement("div");
    vig.className = "thumb-layer";
    vig.style.background = "radial-gradient(ellipse at 58% 48%, rgba(0,0,0,0) 48%, rgba(0,0,0,0.72) 100%)";
    stage.appendChild(vig);

    // Gigantic Billboard 2-line Thai hook on left (100% clear of bottom-right YouTube timestamp badge)
    const line1 = DATA.hookLine1 || "";
    const line2 = DATA.hookLine2 || "";
    const s1 = DATA.hookLine1Size || 126;
    const s2 = DATA.hookLine2Size || 86;
    const pillW = estimatePillWidth(line2, s2, 380, 680);

    let textMarkup = "";
    if (DATA.badge) {
      const bw = estimatePillWidth(DATA.badge, 36, 170, 420);
      textMarkup +=
        `<g transform="translate(64, 128)">` +
        `<rect x="0" y="-32" width="${bw}" height="56" rx="28" fill="${pal.accent}" stroke="${pal.stroke}" stroke-width="5" />` +
        `<text x="${bw / 2}" y="9" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="34" font-weight="900" fill="${pal.stroke}">${esc(DATA.badge)}</text>` +
        `</g>`;
    }
    if (line1) {
      textMarkup +=
        `<text class="thumb-line1" x="48" y="318" text-anchor="start" font-family="NotoSerifThai, sans-serif" font-size="${s1}" font-weight="900" fill="${pal.text1}" stroke="${pal.stroke}" stroke-width="24" stroke-linejoin="round" paint-order="stroke fill">${esc(line1)}</text>`;
    }
    if (line2) {
      textMarkup +=
        `<g transform="translate(48, 466) rotate(-1.2)">` +
        `<rect class="thumb-pill-bg" data-align="left" x="0" y="-56" width="${pillW}" height="106" rx="20" fill="${pal.pillBg}" stroke="${pal.accent}" stroke-width="6" />` +
        `<rect class="thumb-pill-outer" x="-5" y="-61" width="${pillW + 10}" height="116" rx="24" fill="none" stroke="${pal.stroke}" stroke-width="7" />` +
        `<text class="thumb-line2" x="${pillW / 2}" y="26" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="${s2}" font-weight="900" fill="${pal.text2}" stroke="${pal.stroke}" stroke-width="18" stroke-linejoin="round" paint-order="stroke fill">${esc(line2)}</text>` +
        `</g>`;
    }

    const textLayer = document.createElement("div");
    textLayer.className = "thumb-layer";
    textLayer.innerHTML = `<svg class="thumb-text-svg" viewBox="0 0 1280 720" xmlns="${SVG_NS}">${textMarkup}</svg>`;
    stage.appendChild(textLayer);
    const svgEl = textLayer.querySelector("svg");
    autoFitSvgText(svgEl, ".thumb-line1", 600, 74);
    autoFitSvgText(svgEl, ".thumb-line2", 560, 58);
  }

  // LAYOUT 3: "mystery-reveal" — Glowing centerpiece prop/creature + volumetric rays + hero/silhouette + top/bottom framing
  function renderMysteryReveal() {
    // Dark atmospheric BG
    stage.appendChild(createBackgroundLayer({ blur: true }));

    // Deep atmospheric overlay + volumetric light rays + center radial glow
    const raysLayer = document.createElement("div");
    raysLayer.className = "thumb-layer";
    raysLayer.innerHTML =
      `<svg viewBox="0 0 1280 720" width="1280" height="720" xmlns="${SVG_NS}">` +
      `<defs>` +
      `<radialGradient id="mrCenterGlow" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="${pal.accent}" stop-opacity="0.72"/>` +
      `<stop offset="45%" stop-color="${pal.rim}" stop-opacity="0.28"/>` +
      `<stop offset="100%" stop-color="${pal.bgA}" stop-opacity="0"/>` +
      `</radialGradient>` +
      `</defs>` +
      `<rect x="0" y="0" width="1280" height="720" fill="${pal.bgA}" opacity="0.62" />` +
      buildVolumetricRays(640, 355, 16, 860) +
      `<circle cx="640" cy="355" r="310" fill="url(#mrCenterGlow)" />` +
      `</svg>`;
    stage.appendChild(raysLayer);

    // Flanking hero / silhouette characters (enlarged for zero dead space)
    const leftActor = createThumbActor(DATA.leftChar, { x: 220, y: 350, scale: 2.85, flip: false });
    if (leftActor) stage.appendChild(leftActor);

    const rightActor = createThumbActor(DATA.rightChar, { x: 1060, y: 350, scale: 2.85, flip: true });
    if (rightActor) stage.appendChild(rightActor);

    // Glowing centerpiece prop/creature
    const propLayer = createCenterPropLayer(640, 360, DATA.centerPropScale || 1.05);
    if (propLayer) stage.appendChild(propLayer);

    // Top & bottom contrast bands for clean framing
    const scrim = document.createElement("div");
    scrim.className = "thumb-layer";
    scrim.style.background =
      "linear-gradient(180deg, rgba(8,5,5,0.82) 0%, rgba(8,5,5,0) 28%, rgba(8,5,5,0) 68%, rgba(8,5,5,0.88) 100%)";
    stage.appendChild(scrim);

    // Gigantic Billboard top & bottom Thai typography
    const line1 = DATA.hookLine1 || "";
    const line2 = DATA.hookLine2 || "";
    const s1 = DATA.hookLine1Size || 116;
    const s2 = DATA.hookLine2Size || 84;
    const pillW = estimatePillWidth(line2, s2, 420, 960);

    let textMarkup = "";
    if (line1) {
      textMarkup +=
        `<text class="thumb-line1" x="640" y="128" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="${s1}" font-weight="900" fill="${pal.text1}" stroke="${pal.stroke}" stroke-width="24" stroke-linejoin="round" paint-order="stroke fill">${esc(line1)}</text>`;
    }
    if (line2) {
      textMarkup +=
        `<g transform="translate(640, 632) rotate(-0.8)">` +
        `<rect class="thumb-pill-bg" data-align="center" x="${-pillW / 2}" y="-54" width="${pillW}" height="102" rx="18" fill="${pal.pillBg}" stroke="${pal.accent}" stroke-width="6" />` +
        `<rect class="thumb-pill-outer" x="${-pillW / 2 - 5}" y="-59" width="${pillW + 10}" height="112" rx="22" fill="none" stroke="${pal.stroke}" stroke-width="7" />` +
        `<text class="thumb-line2" x="0" y="26" text-anchor="middle" font-family="NotoSerifThai, sans-serif" font-size="${s2}" font-weight="900" fill="${pal.text2}" stroke="${pal.stroke}" stroke-width="18" stroke-linejoin="round" paint-order="stroke fill">${esc(line2)}</text>` +
        `</g>`;
    }

    const textLayer = document.createElement("div");
    textLayer.className = "thumb-layer";
    textLayer.innerHTML = `<svg class="thumb-text-svg" viewBox="0 0 1280 720" xmlns="${SVG_NS}">${textMarkup}</svg>`;
    stage.appendChild(textLayer);
    const svgEl = textLayer.querySelector("svg");
    autoFitSvgText(svgEl, ".thumb-line1", 1160, 72);
    autoFitSvgText(svgEl, ".thumb-line2", 900, 58);
  }

  const layout = DATA.layout || "versus-split";
  if (layout === "hero-closeup") {
    renderHeroCloseup();
  } else if (layout === "mystery-reveal") {
    renderMysteryReveal();
  } else {
    renderVersusSplit();
  }

  // Deterministic 1-second HyperFrames timeline contract
  const tl = gsap.timeline({ paused: true });
  tl.to({}, { duration: 1.0 }, 0);
  tl.seek(0, false);

  function seek(t) {
    const clamped = Math.max(0, Math.min(1, Number(t) || 0));
    tl.seek(clamped, false);
  }

  window.__timelines = { thumb: tl };
  window.__hf = {
    seek,
    duration: 1
  };
})();
