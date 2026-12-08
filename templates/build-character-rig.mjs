// Usage: node scripts/build-character-rig.mjs [inputSvgPath] [outputJsPath]
// Generic character rig compiler: extracts <defs>, all <g id="char-..."> rigs,
// and optional data-scale="0.78" attributes into assets/characters.js.
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const svgPath = process.argv[2]
  ? path.resolve(rootDir, process.argv[2])
  : path.join(rootDir, "assets", "characters.svg");
const outPath = process.argv[3]
  ? path.resolve(rootDir, process.argv[3])
  : path.join(rootDir, "assets", "characters.js");

const svgText = fs.readFileSync(svgPath, "utf8");

// Extract <defs>...</defs> (optional; empty string if absent)
const defsMatch = svgText.match(/<defs(?:\s[^>]*)?>([\s\S]*?)<\/defs>/);
const defsInner = defsMatch ? defsMatch[1].trim() : "";

// Extract each top-level <g id="char-...">...</g> by tracking nested <g> / </g> tags
const chars = {};
const scaleMap = {};
const startRegex = /<g\b[^>]*\bid="(char-[a-z0-9-]+)"[^>]*>/g;
let match;
let lastEndIdx = -1;

while ((match = startRegex.exec(svgText)) !== null) {
  if (match.index < lastEndIdx) continue;
  const openTag = match[0];
  const charId = match[1];

  const scaleMatch = openTag.match(/\bdata-scale="([0-9.]+)"/);
  if (scaleMatch) {
    const val = parseFloat(scaleMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      scaleMap[charId] = val;
    }
  }

  let idx = match.index;
  let depth = 0;
  let endIdx = -1;
  const tagRegex = /<\/?g(?:\s[^>]*)?>/g;
  tagRegex.lastIndex = idx;
  let tagMatch;
  while ((tagMatch = tagRegex.exec(svgText)) !== null) {
    const tag = tagMatch[0];
    if (tag.startsWith("</g")) {
      depth -= 1;
      if (depth === 0) {
        endIdx = tagMatch.index + tag.length;
        break;
      }
    } else if (!tag.endsWith("/>")) {
      depth += 1;
    }
  }
  if (endIdx === -1) {
    throw new Error(`Unclosed <g> for ${charId}`);
  }
  chars[charId] = svgText.slice(idx, endIdx);
  lastEndIdx = endIdx;
}

const charIds = Object.keys(chars);
if (charIds.length === 0) {
  throw new Error(`No <g id="char-..."> characters extracted from ${svgPath}`);
}

const bundle = `// AUTO-GENERATED from assets/characters.svg by scripts/build-character-rig.mjs
// Canonical Reusable SVG Character Rig Library
(function (global) {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFS_INNER = ${JSON.stringify(defsInner)};
  const CHARACTERS = ${JSON.stringify(chars, null, 2)};
  const SCALE_MAP = ${JSON.stringify(scaleMap, null, 2)};

  // Collect all gradient/filter IDs inside DEFS_INNER so each mount namespaces cleanly
  const DEF_IDS = [];
  const idScan = /id="([^"]+)"/g;
  let m;
  while ((m = idScan.exec(DEFS_INNER)) !== null) {
    DEF_IDS.push(m[1]);
  }

  let mountSeq = 0;

  function namespaceIds(markup, prefix) {
    let out = markup;
    for (let i = 0; i < DEF_IDS.length; i++) {
      const id = DEF_IDS[i];
      out = out
        .split('id="' + id + '"').join('id="' + prefix + id + '"')
        .split('url(#' + id + ')').join('url(#' + prefix + id + ')');
    }
    return out;
  }

  function parseSvgFragment(markup) {
    const doc = new DOMParser().parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg">' + markup + "</svg>",
      "image/svg+xml"
    );
    return doc.documentElement;
  }

  function mount(svgOrSelector, charId, opts) {
    const options = opts || {};
    const rawChar = CHARACTERS[charId];
    if (!rawChar) {
      throw new Error("CharacterRig.mount: unknown character id: " + charId);
    }

    const hostSvg =
      typeof svgOrSelector === "string"
        ? document.querySelector(svgOrSelector)
        : svgOrSelector;
    if (!hostSvg) {
      throw new Error("CharacterRig.mount: target SVG not found: " + svgOrSelector);
    }

    mountSeq += 1;
    const prefix = "cr" + mountSeq + "_";

    // Inject namespaced <defs> once per mount (or into target <svg>)
    if (DEFS_INNER) {
      let defsEl = hostSvg.querySelector("defs[data-cr-defs='1']");
      if (!defsEl) {
        defsEl = document.createElementNS(SVG_NS, "defs");
        defsEl.setAttribute("data-cr-defs", "1");
        hostSvg.insertBefore(defsEl, hostSvg.firstChild);
      }

      const defsFrag = parseSvgFragment(namespaceIds(DEFS_INNER, prefix));
      const defChildren = Array.from(defsFrag.children);
      for (let i = 0; i < defChildren.length; i++) {
        defsEl.appendChild(document.importNode(defChildren[i], true));
      }
    }

    // Parse & append character <g>
    const charFrag = parseSvgFragment(namespaceIds(rawChar, prefix));
    const charNode = document.importNode(charFrag.firstElementChild, true);

    if (options.id) {
      charNode.setAttribute("id", options.id);
    } else {
      charNode.setAttribute("id", prefix + charId);
    }
    charNode.setAttribute("data-char-id", charId);

    if (options.className) {
      charNode.setAttribute("class", options.className);
    }
    if (options.silhouette) {
      const fills = charNode.querySelectorAll("[fill]");
      for (let i = 0; i < fills.length; i++) {
        const val = fills[i].getAttribute("fill");
        if (val && val !== "none") {
          fills[i].setAttribute("fill", typeof options.silhouette === "string" ? options.silhouette : "#1F1411");
        }
      }
      const strokes = charNode.querySelectorAll("[stroke]");
      for (let i = 0; i < strokes.length; i++) {
        const val = strokes[i].getAttribute("stroke");
        if (val && val !== "none") {
          strokes[i].setAttribute("stroke", typeof options.silhouette === "string" ? options.silhouette : "#1F1411");
        }
      }
    }

    const container = options.container
      ? (typeof options.container === "string" ? hostSvg.querySelector(options.container) : options.container)
      : hostSvg;

    container.appendChild(charNode);

    if (typeof options.x === "number" || typeof options.y === "number" || typeof options.scale === "number" || options.flipX) {
      const x = options.x || 0;
      const y = options.y || 0;
      const s = options.scale || 1;
      const sx = options.flipX ? -s : s;
      const sy = s;
      const tx = options.flipX ? x + 320 * s : x;
      charNode.setAttribute("transform", "translate(" + tx + "," + y + ") scale(" + sx + "," + sy + ")");
    }

    return charNode;
  }

  function setExpression(rootEl, expr) {
    if (!rootEl || !expr) return;
    if (expr.mouth) {
      const mouths = rootEl.querySelectorAll('[class*="part-mouth-"]');
      for (let i = 0; i < mouths.length; i++) {
        const el = mouths[i];
        const isMatch = el.classList.contains("part-mouth-" + expr.mouth);
        el.setAttribute("opacity", isMatch ? "1" : "0");
      }
    }
    if (expr.eyes) {
      const openEyes = rootEl.querySelector(".part-eyes, .part-eyes-calm");
      const blinkEyes = rootEl.querySelector(".part-eyes-blink");
      const narrowEyes = rootEl.querySelector(".part-eyes-narrow");
      const wrathEyes = rootEl.querySelector(".part-eyes-wrath");
      if (openEyes) openEyes.setAttribute("opacity", expr.eyes === "open" || expr.eyes === "calm" ? "1" : "0");
      if (blinkEyes) blinkEyes.setAttribute("opacity", expr.eyes === "blink" ? "1" : "0");
      if (narrowEyes) narrowEyes.setAttribute("opacity", expr.eyes === "narrow" ? "1" : "0");
      if (wrathEyes) wrathEyes.setAttribute("opacity", expr.eyes === "wrath" ? "1" : "0");
    }
  }

  global.CharacterRig = {
    ids: ${JSON.stringify(charIds)},
    mount: mount,
    setExpression: setExpression,
    getMarkup: function (charId) { return CHARACTERS[charId] || null; },
    SCALE_MAP: SCALE_MAP
  };
})(typeof window !== "undefined" ? window : globalThis);
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, bundle, "utf8");
const scaleKeys = Object.keys(scaleMap);
console.log(
  `Generated ${outPath} with ${charIds.length} characters: ${charIds.join(", ")}` +
    (scaleKeys.length ? ` | SCALE_MAP: ${JSON.stringify(scaleMap)}` : "")
);
