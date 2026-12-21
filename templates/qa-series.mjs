#!/usr/bin/env node
/**
 * qa-series.mjs — Comprehensive offline QA suite for HyperFrames SVG audio-story series.
 * Dynamically discovers valid enums from story-config.js, engine.js, characters.svg, and backgrounds.js.
 * Supports both v1 (e.g., srithanonchai) and v2 engines. Pure Node.js ESM (zero npm dependencies).
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const CDN_PATTERNS = [
  /https?:\/\/cdn\.jsdelivr\.net/i,
  /https?:\/\/unpkg\.com/i,
  /https?:\/\/fonts\.googleapis\.com/i,
  /https?:\/\/fonts\.gstatic\.com/i,
  /https?:\/\/cdnjs\.cloudflare\.com/i
];

const REQUIRED_RIG_CLASSES = [
  "rig-root",
  "part-torso",
  "part-head",
  "part-arm-l",
  "part-arm-r",
  "part-leg-l",
  "part-leg-r",
  "part-eyes",
  "part-eyes-blink"
];

const DEFAULT_ACTION_BEATS = new Set([
  "slash",
  "thrust",
  "point",
  "shock-take",
  "laugh-bounce",
  "bow",
  "stagger",
  "celebrate",
  "wai",
  "recoil",
  "sob",
  "whisper"
]);

const VALID_GAZE = new Set(["left", "right", "center", "up", "down"]);
const VALID_BEAT_FX = new Set(["shake", "flash"]);

const DEFAULT_V3_ACTION_MACROS = new Set([
  "strike_clash",
  "throw_prop",
  "recoil_fall",
  "kneel_plead",
  "grab_prop",
  "pass_prop"
]);

const DEFAULT_V3_SHOTS = new Set([
  "over_shoulder",
  "dutch_tilt",
  "whip_pan",
  "insert_prop",
  "push_in",
  "wide_parallax"
]);

const VALID_FLOW_VIDEO_MODES = new Set(["image_to_video", "ingredients_to_video"]);
const VALID_FLOW_TIERS = new Set(["standard", "hero", "omni_flash"]);

function estimateFlowVideoCredits(job) {
  if (!job || job.kind !== "cutscenes") return 0;
  const tier = job.tier || "standard";
  if (tier === "omni_flash") {
    const rawDur = Number(job.durationSec ?? job.duration ?? 8);
    const sec = Math.max(3, Math.min(15, Math.round(rawDur)));
    return sec <= 10 ? sec * 3 : 30 + (sec - 10) * 6;
  }
  if (tier === "hero") return 20;
  return 5;
}

function discoverActionMacros(rootDir) {
  const macros = new Set(DEFAULT_V3_ACTION_MACROS);
  const candidates = [
    path.join(rootDir, "engine-hd2d", "src", "action-macros.js"),
    path.join(path.dirname(rootDir), "engine-hd2d", "src", "action-macros.js"),
    path.join(rootDir, ".agents", "skills", "audio-story-video", "templates", "engine-hd2d", "src", "action-macros.js")
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  if (file) {
    try {
      const src = fs.readFileSync(file, "utf8");
      const m = /ACTION_MACRO_NAMES\s*=\s*\[([\s\S]*?)\]/.exec(src);
      if (m) {
        const names = [...m[1].matchAll(/["']([a-z0-9_]+)["']/gi)].map((x) => x[1]);
        if (names.length > 0) {
          macros.clear();
          for (const n of names) macros.add(n);
        }
      }
    } catch {
      // Keep default set
    }
  }
  return macros;
}

function isHd2dV3Part(data, scenes) {
  if (data && (data.engine === "hd2d" || data.engine === "hd2d-v3")) return true;
  for (const s of scenes || []) {
    if (
      Array.isArray(s.cast) ||
      s.insert ||
      s.videoCutscene ||
      (s.shot && DEFAULT_V3_SHOTS.has(s.shot)) ||
      (Array.isArray(s.beats) && s.beats.some((b) => b && b.macro))
    ) {
      return true;
    }
  }
  return false;
}

function poseExistsOnDisk(rootDir, charId, poseName) {
  if (!poseName || poseName === "default" || poseName === "idle") return true;
  const localPath = path.join(rootDir, "assets", "chars", `${charId}_${poseName}.png`);
  if (fs.existsSync(localPath)) return true;
  const manifestCandidates = [
    path.join(rootDir, "asset-library", "manifest.json"),
    path.join(path.dirname(rootDir), "asset-library", "manifest.json"),
    path.join(path.dirname(path.dirname(rootDir)), "asset-library", "manifest.json")
  ];
  for (const mp of manifestCandidates) {
    if (!fs.existsSync(mp)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(mp, "utf8"));
      const entry = (m.chars || []).find((c) => c.id === charId);
      if (entry && entry.poses && entry.poses[poseName]) {
        const libFile = path.join(path.dirname(mp), entry.poses[poseName]);
        if (fs.existsSync(libFile)) return true;
      }
    } catch {
      // Ignore parse failure
    }
  }
  return false;
}

/**
 * Check 7: Audit flow-queue.json (reject bare Text-to-Video cutscenes & invalid model tiers).
 */
function parseRefStageInfo(refPath) {
  const base = path.basename(String(refPath || ""));
  const stem = base.replace(/\.(png|jpe?g|webp)$/i, "").toLowerCase();
  const cleanStem = stem.replace(/_master$/i, "");
  const m = cleanStem.match(/^(.*?)[_-](infant|child|kid|boy|novice|monk|teen|young[_-]?adult|adult|elder|old)$/i);
  if (!m) return { base, stem, baseChar: cleanStem, stage: null };
  const rawStage = m[2].toLowerCase().replace("-", "_");
  const normStage =
    rawStage === "kid" || rawStage === "boy" || rawStage === "infant"
      ? "child"
      : rawStage === "monk"
        ? "novice"
        : rawStage === "young_adult"
          ? "adult"
          : rawStage === "old"
            ? "elder"
            : rawStage;
  return { base, stem, baseChar: m[1].replace(/[_-]+$/, ""), stage: normStage };
}

function extractJobPartNumber(job) {
  const candidates = [job?.part, job?.id, job?.output];
  for (const c of candidates) {
    if (typeof c === "number" && Number.isInteger(c) && c > 0) return c;
    if (typeof c !== "string") continue;
    const m = c.match(/(?:^|[_/\\-])p(?:art)?0?(\d+)(?:[_/\\.-]|$)/i);
    if (m) return Number(m[1]);
  }
  return null;
}

function resolveProjectStyleMode(dirPath, queueObj = null) {
  const fromQueue = String(queueObj?.styleMode || queueObj?.artStyle || "").trim().toLowerCase();
  if (fromQueue) return fromQueue;
  if (!dirPath) return "";
  for (const fname of ["character-bible.json", "project-intake.json"]) {
    const fp = path.join(dirPath, fname);
    if (!fs.existsSync(fp)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
      const val = String(parsed?.styleMode || parsed?.artStyle || "").trim().toLowerCase();
      if (val) return val;
    } catch {
      // ignore invalid JSON here; dedicated auditors report it
    }
  }
  return "";
}

function stripNegatedStyleClauses(text) {
  let s = String(text || "");
  // Remove explicitly negated style lists (e.g. "NOT anime, NOT oil painting, no brushwork, zero cartoon")
  s = s.replace(/\b(?:not|no|zero|without|never|non[-\s]?)\s+(?:a\s+|an\s+|any\s+)?(?:2d\s+|3d\s+)?(?:theatrical\s+|comic\s+|stylized\s+|storybook\s+|cinematic\s+)?(?:anime|manga|cel[- ]?shad(?:ed|ing)|illustration|animation|oil\s+painting|painting|gouache|watercolor|woodblock|comic\s+ink|cartoon|brushwork|brushstrokes|painterly|cgi(?:\s+render)?|pixar|disney\s+3d)\b/gi, " ");
  // Allow physical real-world architectural murals on palace/temple plaster walls
  s = s.replace(/\b(?:classical|traditional|thai|historical|authentic|background|real|plaster|palace|temple|wall)\s+(?:plaster\s+)?murals?(?:\s+paintings?)?\b/gi, " ");
  return s;
}

const PHOTOREAL_DRIFT_RE = /\b(?:anime|manga|cel[- ]?shad(?:ed|ing)|2d\s+(?:theatrical|comic|stylized|illustration|animation)|cinematic\s+illustration|oil\s+painting|gouache|watercolor|woodblock|storybook\s+illustration|comic\s+ink|cartoon|brushwork|brushstrokes|painterly|3d\s+cgi|pixar|disney\s+3d)\b/i;
const PHOTOREAL_ANCHOR_RE = /\b(?:photorealistic|live[- ]action|35mm|film\s+still|cinema(?:tic)?\s+photography|real\s+human|real-world|arri\s+alexa|anamorphic|studio\s+photograph|wardrobe\s+photograph|casting\s+photograph|location\s+photograph)\b/i;

export function auditFlowQueue(queuePath) {
  const report = makeReport();
  if (!queuePath || !fs.existsSync(queuePath)) {
    report.info.push("[flow] No flow-queue.json found; skipping Flow queue audit.");
    return report;
  }
  let q;
  try {
    q = JSON.parse(fs.readFileSync(queuePath, "utf8"));
  } catch (err) {
    report.errors.push(`[flow] Invalid JSON in ${queuePath}: ${err.message}`);
    return report;
  }
  if (!Array.isArray(q.jobs)) {
    report.errors.push(`[flow] flow-queue.json missing 'jobs' array.`);
    return report;
  }

  const queueDir = path.dirname(path.resolve(queuePath));
  const biblePath = path.join(queueDir, "character-bible.json");
  const bibleByBasename = new Map();
  const allRefStems = new Map(); // stem -> basename

  const registerRefStem = (fileRef) => {
    const info = parseRefStageInfo(fileRef);
    if (info.stem && !allRefStems.has(info.stem)) {
      allRefStems.set(info.stem, info.base);
    }
  };

  if (fs.existsSync(biblePath)) {
    try {
      const bible = JSON.parse(fs.readFileSync(biblePath, "utf8"));
      const chars = Array.isArray(bible.characters) ? bible.characters : [];
      const seenIds = new Set();
      for (const ch of chars) {
        if (!ch || typeof ch !== "object") continue;
        if (ch.id) {
          if (seenIds.has(ch.id)) {
            report.errors.push(`[char-bible] Duplicate character id "${ch.id}" in character-bible.json`);
          }
          seenIds.add(ch.id);
        }
        if (ch.file) {
          registerRefStem(ch.file);
          const absFile = path.resolve(queueDir, ch.file);
          if (!fs.existsSync(absFile)) {
            report.errors.push(`[char-bible] Missing master character file on disk: ${ch.file}`);
          }
          const bn = path.basename(ch.file).toLowerCase();
          bibleByBasename.set(bn, ch);
          const stemLen = path.parse(bn).name.length;
          if (stemLen > 26) {
            report.warnings.push(
              `[flow:ref-collision] Character filename stem "${path.parse(bn).name}" is ${stemLen} chars (>26) — keep <=22 chars to prevent Flow picker ellipsis collisions.`
            );
          }
        }
      }
      report.info.push(`[char-bible] Loaded ${chars.length} character-stage definition(s) from character-bible.json.`);
    } catch (err) {
      report.errors.push(`[char-bible] Invalid JSON in character-bible.json: ${err.message}`);
    }
  }

  const ADULT_PROMPT_RE = /\b(?:young man|grown man|adult man|elderly|old man)\b|วัยหนุ่ม|โตเป็นหนุ่ม|วัยชรา/i;
  const CHILD_PROMPT_RE = /\b(?:little boy|young boy|small child|young child)\b|เด็กชาย|วัยเด็ก/i;
  const projectStyleMode = resolveProjectStyleMode(queueDir, q);
  if (projectStyleMode === "photorealistic-cinema") {
    report.info.push(`[flow:style] Enforcing whole-story photorealistic-cinema lock across all queue jobs.`);
  }

  let cutsceneCount = 0;
  let totalVideoCredits = 0;
  let omniClips = 0;
  let omniSec = 0;
  let omniCredits = 0;
  let insertCount = 0;
  let insertWithLocCount = 0;
  const locRefCounts = new Map();
  for (let i = 0; i < q.jobs.length; i++) {
    const j = q.jobs[i];
    const tag = `[flow:jobs[${i}]${j?.id ? `(${j.id})` : ""}]`;
    const isStill = j?.kind === "inserts" || j?.kind === "bgs";
    if (isStill) {
      const stillRefs = Array.isArray(j?.references) ? j.references.filter(Boolean) : [];
      if (stillRefs.length > 3) {
        report.errors.push(
          `[flow:max-refs] ${tag} Attaches ${stillRefs.length} references (Google Flow Nano Banana max is 3 ref chips per still).`
        );
      }
      if (j?.kind === "inserts") {
        insertCount++;
        const locRefs = stillRefs.filter((r) => /(^|[\\/])locations[\\/]/i.test(String(r)));
        if (locRefs.length > 0) {
          insertWithLocCount++;
          for (const lr of locRefs) {
            const lb = path.basename(String(lr));
            locRefCounts.set(lb, (locRefCounts.get(lb) || 0) + 1);
          }
        }
      }
    }
    if (j?.kind === "cutscenes") {
      cutsceneCount++;
      if (!VALID_FLOW_VIDEO_MODES.has(j.mode)) {
        report.errors.push(
          `${tag} Bare Text-to-Video is forbidden; mode must be "image_to_video" or "ingredients_to_video" (got "${j.mode || ""}")`
        );
      }
      const hasRef = (Array.isArray(j.references) && j.references.filter(Boolean).length > 0) || Boolean(j.startFrame);
      if (!hasRef) {
        report.errors.push(`${tag} Video cutscene missing reference image ('references[]' or 'startFrame')`);
      }
      const tier = j.tier || "standard";
      if (!VALID_FLOW_TIERS.has(tier)) {
        report.errors.push(`${tag} Invalid video tier "${tier}" (must be "standard", "hero", or "omni_flash")`);
      }
      if (tier === "omni_flash") {
        const rawDur = j.durationSec ?? j.duration;
        const durNum = Number(rawDur);
        if (rawDur === undefined || !Number.isInteger(durNum) || durNum < 3 || durNum > 15) {
          report.errors.push(
            `${tag} omni_flash job requires integer durationSec between 3 and 15 (got "${rawDur ?? ""}")`
          );
        } else {
          const cr = estimateFlowVideoCredits(j);
          omniClips++;
          omniSec += durNum;
          omniCredits += cr;
          totalVideoCredits += cr;
        }
      } else if (VALID_FLOW_TIERS.has(tier)) {
        totalVideoCredits += estimateFlowVideoCredits(j);
      }
    }

    const refs = Array.isArray(j?.references) ? j.references.filter(Boolean) : [];
    const jobPart = extractJobPartNumber(j);
    const stagesByBase = new Map();
    const promptStr = String(j?.prompt || "");

    if (projectStyleMode === "photorealistic-cinema" && promptStr) {
      const positiveText = stripNegatedStyleClauses(promptStr);
      const driftMatch = PHOTOREAL_DRIFT_RE.exec(positiveText);
      if (driftMatch) {
        report.errors.push(
          `[flow:style-drift] ${tag} Story locks styleMode="photorealistic-cinema" but prompt contains non-photorealistic style term "${driftMatch[0]}".`
        );
      }
      if (!PHOTOREAL_ANCHOR_RE.test(promptStr)) {
        report.errors.push(
          `[flow:style-missing-lock] ${tag} Story locks styleMode="photorealistic-cinema" but prompt is missing a live-action/photorealistic photography anchor.`
        );
      }
    }

    for (const r of refs) {
      registerRefStem(r);
      const info = parseRefStageInfo(r);
      const bibleEntry = bibleByBasename.get(info.base.toLowerCase());
      const effBase = (bibleEntry?.baseCharacter || info.baseChar || "").toLowerCase();
      const effStage = (bibleEntry?.ageStage || info.stage || "").toLowerCase();

      if (effBase && effStage) {
        if (!stagesByBase.has(effBase)) stagesByBase.set(effBase, new Set());
        stagesByBase.get(effBase).add(effStage);
      }

      // Check character-bible activeParts timeline
      if (
        bibleEntry &&
        Array.isArray(bibleEntry.activeParts) &&
        bibleEntry.activeParts.length > 0 &&
        jobPart !== null &&
        !j?.flashback &&
        !j?.allowOutOfRangeStage &&
        !bibleEntry.activeParts.includes(jobPart)
      ) {
        report.errors.push(
          `[char-timeline-violation] ${tag} Part ${jobPart} attaches "${info.base}" (stage=${effStage || "?"}, allowed parts=[${bibleEntry.activeParts.join(",")}]).`
        );
      }

      // Check prompt-vs-ref age-stage mismatch
      if (!j?.allowMixedStages && promptStr && effStage) {
        if (effStage === "child" && ADULT_PROMPT_RE.test(promptStr) && !CHILD_PROMPT_RE.test(promptStr)) {
          report.errors.push(
            `[char-stage-mismatch] ${tag} Prompt describes an adult/elder but attaches child ref "${info.base}".`
          );
        } else if ((effStage === "adult" || effStage === "elder") && CHILD_PROMPT_RE.test(promptStr) && !ADULT_PROMPT_RE.test(promptStr)) {
          report.errors.push(
            `[char-stage-mismatch] ${tag} Prompt describes a child but attaches ${effStage} ref "${info.base}".`
          );
        }
      }
    }

    if (!j?.allowMixedStages) {
      for (const [baseChar, stageSet] of stagesByBase.entries()) {
        if (stageSet.size > 1) {
          report.errors.push(
            `[char-stage-conflict] ${tag} Mixes conflicting age stages [${[...stageSet].join(", ")}] for character "${baseChar}" in one job.`
          );
        }
      }
    }
  }

  // Check Location-Ref Overuse (Nano Banana copies identical room geometry/angle when locations/*.png is spammed)
  if (insertCount >= 6) {
    const maxSingleLoc = Math.max(3, Math.ceil(insertCount * 0.15));
    const maxTotalLoc = Math.ceil(insertCount * 0.30);
    for (const [locFile, cnt] of locRefCounts.entries()) {
      if (cnt > maxSingleLoc) {
        report.errors.push(
          `[flow:loc-ref-overuse] Location ref "${locFile}" attached to ${cnt}/${insertCount} stills (max ${maxSingleLoc}) — Nano Banana clones identical room geometry/angle across shots! Restrict locations/*.png to 1–2 Wide Establishing Shots per place and use character-only or 0-ref prompts for all other angles & concepts.`
        );
      }
    }
    if (insertWithLocCount > maxTotalLoc) {
      report.errors.push(
        `[flow:loc-ref-overuse] ${insertWithLocCount}/${insertCount} stills (>30%) attach locations/*.png refs — strip locations/*.png from close-ups, medium shots, outdoor scenes, and concept cutaways.`
      );
    }
  }

  // Check 16-char filename prefix collisions across all distinct reference stems
  const prefixMap = new Map();
  for (const [stem, base] of allRefStems.entries()) {
    const p16 = stem.slice(0, 16);
    if (!prefixMap.has(p16)) prefixMap.set(p16, []);
    prefixMap.get(p16).push(base);
  }
  for (const [p16, files] of prefixMap.entries()) {
    if (files.length > 1) {
      report.warnings.push(
        `[flow:ref-collision] Multiple ref files share identical 16-char prefix "${p16}": [${files.join(", ")}] — rename to short unique <=22-char stems (<storyCode>_<char>_<stage>.png).`
      );
    }
  }

  const creditSummary = cutsceneCount > 0
    ? `, est. ${totalVideoCredits} credits${omniClips > 0 ? `; omni_flash: ${omniClips} clip(s) / ${omniSec}s = ${omniCredits} credits` : ""}`
    : "";
  report.info.push(`[flow] Audited ${q.jobs.length} queue job(s) (${cutsceneCount} video cutscene(s)${creditSummary}).`);
  return report;
}

function makeReport() {
  return { errors: [], warnings: [], info: [] };
}

function mergeReports(target, src) {
  target.errors.push(...(src.errors || []));
  target.warnings.push(...(src.warnings || []));
  target.info.push(...(src.info || []));
  return target;
}

function findCdnUrls(text) {
  const hits = [];
  for (const re of CDN_PATTERNS) {
    const m = text.match(re);
    if (m) hits.push(m[0]);
  }
  return hits;
}

/**
 * Extract balanced <g ...>...</g> block starting at startIdx (index of '<g').
 */
function extractBalancedGroup(svg, startIdx) {
  const tagRe = /<\/?g\b[^>]*>/gi;
  tagRe.lastIndex = startIdx;
  let depth = 0;
  let match;
  while ((match = tagRe.exec(svg)) !== null) {
    const tok = match[0];
    const isClose = tok.startsWith("</");
    const isSelfClose = tok.endsWith("/>");
    if (isClose) {
      depth--;
      if (depth === 0) {
        return svg.slice(startIdx, match.index + tok.length);
      }
    } else if (!isSelfClose) {
      depth++;
    }
  }
  return svg.slice(startIdx);
}

/**
 * Extract the balanced <g ... class="...clsName...">...</g> block inside markup.
 */
function extractGroupByClass(markup, clsName) {
  const re = new RegExp(`<g\\b[^>]*\\bclass=["'][^"']*\\b${clsName}\\b[^"']*["'][^>]*>`, "i");
  const m = re.exec(markup);
  if (!m) return null;
  return extractBalancedGroup(markup, m.index);
}

function hasClass(markup, clsName) {
  const re = new RegExp(`\\bclass=["'][^"']*\\b${clsName}\\b[^"']*["']`, "i");
  return re.test(markup);
}

function extractYCoords(markup) {
  const ys = [];
  // cy="...", y="...", y1="...", y2="..."
  const attrRe = /\b(?:cy|y|y1|y2)=["']\s*(-?\d+(?:\.\d+)?)\s*["']/gi;
  let m;
  while ((m = attrRe.exec(markup)) !== null) {
    ys.push(Number(m[1]));
  }
  // Path M x,y or M x y
  const pathRe = /\bd=["']([^"']+)["']/gi;
  while ((m = pathRe.exec(markup)) !== null) {
    const d = m[1];
    const moveRe = /M\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/gi;
    let mm;
    while ((mm = moveRe.exec(d)) !== null) {
      ys.push(Number(mm[2]));
    }
  }
  return ys;
}

function extractStartYCoords(markup) {
  const ys = [];
  const pathRe = /\bd=["']([^"']+)["']/gi;
  let m;
  while ((m = pathRe.exec(markup)) !== null) {
    const d = m[1];
    const moveRe = /M\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/i;
    const mm = moveRe.exec(d);
    if (mm) ys.push(Number(mm[2]));
  }
  if (ys.length === 0) {
    return extractYCoords(markup);
  }
  return ys;
}

/**
 * Check 1: Offline safety (node --check + zero CDN URLs) & SVG transform-origin safety.
 */
export function auditOfflineAndTransformSafety(rootDir, opts = {}) {
  const report = makeReport();
  const root = path.resolve(rootDir || ".");

  const jsFilesToCheck = [];
  const scanFiles = [];

  const engineDir = path.join(root, "engine");
  if (fs.existsSync(engineDir)) {
    for (const f of fs.readdirSync(engineDir)) {
      const full = path.join(engineDir, f);
      if (!fs.statSync(full).isFile()) continue;
      if (f.endsWith(".js") || f.endsWith(".mjs")) {
        jsFilesToCheck.push(full);
        scanFiles.push(full);
      } else if (f.endsWith(".css") || f.endsWith(".html")) {
        scanFiles.push(full);
      }
    }
  }

  const buildDir = path.join(root, "build");
  if (fs.existsSync(buildDir)) {
    const partFilter = opts.part ? `part${String(opts.part).padStart(2, "0")}` : null;
    for (const entry of fs.readdirSync(buildDir)) {
      if (!/^part\d+$/i.test(entry)) continue;
      if (partFilter && entry.toLowerCase() !== partFilter.toLowerCase()) continue;
      const pDir = path.join(buildDir, entry);
      if (!fs.statSync(pDir).isDirectory()) continue;
      for (const f of fs.readdirSync(pDir)) {
        const full = path.join(pDir, f);
        if (!fs.statSync(full).isFile()) continue;
        if (f.endsWith(".js")) {
          jsFilesToCheck.push(full);
          scanFiles.push(full);
        } else if (f.endsWith(".html") || f.endsWith(".css")) {
          scanFiles.push(full);
        }
      }
    }
  }

  // 1a. node --check syntax verification
  for (const jsFile of jsFilesToCheck) {
    const res = spawnSync(process.execPath, ["--check", jsFile], {
      encoding: "utf8",
      windowsHide: true
    });
    if (res.status !== 0) {
      report.errors.push(
        `[syntax] node --check failed on ${path.relative(root, jsFile)}: ${(res.stderr || "").trim()}`
      );
    }
  }

  // 1b. Zero CDN URLs
  for (const file of scanFiles) {
    const text = fs.readFileSync(file, "utf8");
    const hits = findCdnUrls(text);
    if (hits.length > 0) {
      report.errors.push(
        `[offline] CDN URL found in ${path.relative(root, file)}: ${hits.join(", ")}`
      );
    }
  }

  // 1c. Unsafe GSAP tween on static <g transform="translate(...)">
  // Collect classes that appear on the SAME <g> element as transform="translate(...)"
  const translatedClasses = new Map();
  const svgBearingFiles = [
    ...scanFiles.filter((f) => f.endsWith(".js") || f.endsWith(".html")),
    path.join(root, "assets", "characters.svg")
  ].filter((f) => fs.existsSync(f));

  const gTagRe = /<g\b[^>]*>/gi;
  for (const file of svgBearingFiles) {
    const text = fs.readFileSync(file, "utf8");
    let m;
    while ((m = gTagRe.exec(text)) !== null) {
      const tag = m[0];
      if (!/\btransform=["'][^"']*translate\s*\(/i.test(tag)) continue;
      const clsMatch = /\bclass=["']([^"']+)["']/i.exec(tag);
      if (!clsMatch) continue;
      const classes = clsMatch[1].split(/\s+/).filter(Boolean);
      for (const c of classes) {
        if (/^(prop-|bg-|part-|rig-root)/i.test(c)) {
          translatedClasses.set(c, path.relative(root, file));
        }
      }
    }
  }

  // Check if any engine JS tweens those translated classes with GSAP
  for (const jsFile of jsFilesToCheck) {
    const text = fs.readFileSync(jsFile, "utf8");
    for (const [cls, srcFile] of translatedClasses.entries()) {
      const tweenRe = new RegExp(
        `(?:gsap|tl|master)\\.(?:to|fromTo|from)\\s*\\([^;\\n]*\\.${cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`
      );
      if (tweenRe.test(text)) {
        report.errors.push(
          `[transform-safety] Unsafe GSAP tween on ".${cls}" in ${path.relative(root, jsFile)} — element carries static transform="translate(...)" in ${srcFile}. Separate outer translate <g> from inner animated <g>.`
        );
      }
    }
  }

  report.info.push(
    `[offline] Checked ${jsFilesToCheck.length} JS files (syntax) and ${scanFiles.length} files (CDN/transform safety).`
  );
  return report;
}

/**
 * Check 2: Parse assets/characters.svg and verify rig structure, nesting, coordinates, and v2 readiness.
 */
export function auditSvgRig(svgPath) {
  const report = makeReport();
  const v2Summary = { total: 0, hasForearms: 0, hasPupils: 0, hasHairBack: 0, characters: {} };

  if (!svgPath || !fs.existsSync(svgPath)) {
    report.errors.push(`[rig] characters.svg not found at: ${svgPath}`);
    return { ...report, v2Readiness: v2Summary };
  }

  const svg = fs.readFileSync(svgPath, "utf8");
  const charRe = /<g\b[^>]*\bid=["'](char-[^"']+)["'][^>]*>/gi;
  let m;
  const charIds = [];

  while ((m = charRe.exec(svg)) !== null) {
    const cid = m[1];
    charIds.push(cid);
    v2Summary.total++;
    const block = extractBalancedGroup(svg, m.index);

    // Required classes
    const missing = REQUIRED_RIG_CLASSES.filter((cls) => !hasClass(block, cls));
    if (missing.length > 0) {
      report.errors.push(`[rig] ${cid} missing required classes: ${missing.join(", ")}`);
    }

    // Nesting inside .part-torso
    const torsoBlock = extractGroupByClass(block, "part-torso");
    if (torsoBlock) {
      for (const childCls of ["part-head", "part-arm-l", "part-arm-r"]) {
        if (hasClass(block, childCls) && !hasClass(torsoBlock, childCls)) {
          report.errors.push(`[rig] ${cid} .${childCls} MUST be nested inside .part-torso`);
        }
      }
    }

    // Coordinate sanity check (catch squished child rigs)
    const headBlock = extractGroupByClass(block, "part-head");
    if (headBlock) {
      const headYs = extractYCoords(headBlock);
      if (headYs.length > 0) {
        const minHeadY = Math.min(...headYs);
        if (minHeadY > 210) {
          report.errors.push(
            `[rig] ${cid} .part-head min y=${minHeadY} (> 210) — possible squished child rig; use canonical joint coords + CHAR_SCALE_MAP.`
          );
        }
      }
    }

    for (const armCls of ["part-arm-l", "part-arm-r"]) {
      const armBlock = extractGroupByClass(block, armCls);
      if (armBlock) {
        const armYs = extractStartYCoords(armBlock);
        if (armYs.length > 0) {
          const minArmY = Math.min(...armYs);
          if (minArmY > 270) {
            report.errors.push(
              `[rig] ${cid} .${armCls} start y=${minArmY} (> 270) — possible squished child rig; use canonical joint coords + CHAR_SCALE_MAP.`
            );
          }
        }
      }
    }

    // v2 readiness report
    const hasForearms = hasClass(block, "part-forearm-l") && hasClass(block, "part-forearm-r");
    const hasPupils = hasClass(block, "part-pupils");
    const hasHairBack = hasClass(block, "part-hair-back");
    if (hasForearms) v2Summary.hasForearms++;
    if (hasPupils) v2Summary.hasPupils++;
    if (hasHairBack) v2Summary.hasHairBack++;
    v2Summary.characters[cid] = { hasForearms, hasPupils, hasHairBack };
  }

  if (charIds.length === 0) {
    report.errors.push(`[rig] No <g id="char-..."> definitions found in ${svgPath}`);
  } else {
    report.info.push(
      `[rig] Audited ${charIds.length} characters | v2 readiness: forearms=${v2Summary.hasForearms}/${v2Summary.total}, pupils=${v2Summary.hasPupils}/${v2Summary.total}, hairBack=${v2Summary.hasHairBack}/${v2Summary.total}`
    );
  }

  return { ...report, charIds, v2Readiness: v2Summary };
}

/**
 * Dynamically build validation context from engine/story-config.js, engine/engine.js,
 * assets/characters.svg, and engine/backgrounds.js.
 */
export function buildSceneContext(rootDir, opts = {}) {
  const root = path.resolve(rootDir || ".");
  const enums = {};
  const charIds = new Set();
  const bgIds = new Set();
  const actionTypes = new Set(DEFAULT_ACTION_BEATS);

  // 1. engine/engine.js /*ENUMS*/.../*END*/
  const enginePath = path.join(root, "engine", "engine.js");
  if (fs.existsSync(enginePath)) {
    const src = fs.readFileSync(enginePath, "utf8");
    const m = /\/\*ENUMS\*\/([\s\S]*?)\/\*END\*\//.exec(src);
    if (m) {
      try {
        const parsed = JSON.parse(m[1]);
        for (const [k, v] of Object.entries(parsed)) {
          if (Array.isArray(v)) enums[k] = new Set(v);
        }
      } catch {
        // Ignore parse failure; syntax check will catch invalid JS
      }
    }
  }

  // 2. engine/story-config.js (optional v2)
  const cfgPath = path.join(root, "engine", "story-config.js");
  if (fs.existsSync(cfgPath)) {
    try {
      const src = fs.readFileSync(cfgPath, "utf8");
      const sandbox = { window: {}, globalThis: {} };
      sandbox.self = sandbox.window;
      vm.runInNewContext(src, sandbox, { timeout: 500 });
      const cfg = sandbox.window.STORY_CONFIG || sandbox.globalThis.STORY_CONFIG;
      if (cfg && cfg.enums && typeof cfg.enums === "object") {
        for (const [k, v] of Object.entries(cfg.enums)) {
          if (!Array.isArray(v)) continue;
          if (!enums[k]) enums[k] = new Set();
          for (const item of v) enums[k].add(item);
        }
      }
    } catch {
      // Ignore sandbox eval error; syntax check catches malformed JS
    }
  }

  // 3. assets/characters.svg IDs
  const svgPath = path.join(root, "assets", "characters.svg");
  if (fs.existsSync(svgPath)) {
    const svg = fs.readFileSync(svgPath, "utf8");
    const re = /<g\b[^>]*\bid=["'](char-[^"']+)["']/gi;
    let m;
    while ((m = re.exec(svg)) !== null) charIds.add(m[1]);
  }

  // 4. engine/backgrounds.js IDs
  const bgPath = path.join(root, "engine", "backgrounds.js");
  if (fs.existsSync(bgPath)) {
    const bgSrc = fs.readFileSync(bgPath, "utf8");
    // Try safe sandbox evaluation to read KCBackgrounds.ids / StoryBackgrounds.ids
    try {
      const sandbox = { window: {}, globalThis: {} };
      sandbox.self = sandbox.window;
      vm.runInNewContext(bgSrc, sandbox, { timeout: 500 });
      const bgApi = sandbox.window.KCBackgrounds || sandbox.window.StoryBackgrounds;
      if (bgApi && Array.isArray(bgApi.ids)) {
        for (const id of bgApi.ids) bgIds.add(id);
      }
    } catch {
      // Fallback regex extraction of quoted keys inside BG = { ... }
      const keyRe = /["']([a-z0-9-]+)["']\s*:\s*\(/gi;
      let m;
      while ((m = keyRe.exec(bgSrc)) !== null) bgIds.add(m[1]);
    }
  }

  if (bgIds.size > 0) {
    if (!enums.bg) enums.bg = new Set();
    for (const id of bgIds) enums.bg.add(id);
  }

  return {
    rootDir: root,
    enums,
    charIds,
    bgIds,
    actionTypes,
    checkAudio: Boolean(opts.checkAudio),
    strict: Boolean(opts.strict)
  };
}

function probeAudioDuration(audioPath) {
  const res = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath],
    { encoding: "utf8", windowsHide: true }
  );
  if (res.status !== 0) return null;
  const val = Number((res.stdout || "").trim());
  return Number.isFinite(val) ? val : null;
}

/**
 * Check 3: Audit a single data/partXX.json scene file.
 */
export function auditScenePart(partPath, ctx = {}) {
  const report = makeReport();
  const absPart = path.resolve(partPath);
  const label = path.basename(absPart);

  if (!fs.existsSync(absPart)) {
    report.errors.push(`[scene] File not found: ${absPart}`);
    return report;
  }

  let data;
  try {
    data = JSON.parse(fs.readFileSync(absPart, "utf8"));
  } catch (err) {
    report.errors.push(`[scene:${label}] Invalid JSON: ${err.message}`);
    return report;
  }

  const resolvedCtx = ctx.enums ? ctx : buildSceneContext(ctx.rootDir || path.resolve(path.dirname(absPart), ".."), ctx);
  const { enums, charIds, actionTypes, checkAudio, strict, rootDir } = resolvedCtx;
  const scenes = Array.isArray(data.scenes) ? data.scenes : [];
  const isV3Hd2d = isHd2dV3Part(data, scenes);
  const checkPacing = Boolean(ctx.checkPacing || isV3Hd2d);
  const validMacros = discoverActionMacros(rootDir || path.resolve(path.dirname(absPart), ".."));
  const partStyleMode = resolveProjectStyleMode(rootDir || path.resolve(path.dirname(absPart), ".."));
  if (partStyleMode === "photorealistic-cinema" && String(data.grade || "").toLowerCase() === "anime-vibrant") {
    report.warnings.push(
      `[style:grade-mismatch] ${label} uses grade="anime-vibrant" under styleMode="photorealistic-cinema" (use cinema-default, historical-film, or noir-dark).`
    );
  }

  if (scenes.length === 0) {
    report.errors.push(`[scene:${label}] No scenes array or empty scenes.`);
    return report;
  }

  const dur = Number(data.dur);
  if (!Number.isFinite(dur) || dur <= 0) {
    report.errors.push(`[scene:${label}] Invalid or missing part "dur": ${data.dur}`);
  }

  const pushVariety = (msg) => {
    if (strict) report.errors.push(msg);
    else report.warnings.push(msg);
  };

  let prevEnd = 0;
  let sameSigRun = 0;
  let partBounceCount = 0;
  let prevSig = "";
  let hasMediumOrCloseup = false;
  const distinctMoods = new Set();

  scenes.forEach((s, idx) => {
    const tag = `[scene:${label}#${idx + 1}]`;
    const start = Number(s.start);
    const end = Number(s.end);
    const len = end - start;

    // Timestamp continuity
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      report.errors.push(`${tag} Non-numeric start/end (${s.start}..${s.end})`);
    } else {
      if (idx === 0 && Math.abs(start) > 0.05) {
        report.errors.push(`${tag} First scene start=${start} exceeds 0.05s from 0`);
      }
      if (idx > 0 && Math.abs(start - prevEnd) > 0.05) {
        report.errors.push(`${tag} Continuity gap/overlap: start=${start}, prev.end=${prevEnd} (diff=${(start - prevEnd).toFixed(3)}s)`);
      }
      if (len <= 0 || (!isV3Hd2d && len > 20.5)) {
        report.errors.push(`${tag} Scene length ${len.toFixed(2)}s out of bounds (0 < len <= 20.5s)`);
      }
      prevEnd = end;
    }

    // Enum checks (only against enums dynamically discovered from engine/config)
    if (s.bg !== undefined && !isV3Hd2d && enums.bg && enums.bg.size > 0 && !enums.bg.has(s.bg)) {
      report.errors.push(`${tag} Unknown bg "${s.bg}"`);
    }
    if (s.cam !== undefined && enums.cam && enums.cam.size > 0 && !enums.cam.has(s.cam)) {
      report.errors.push(`${tag} Unknown cam "${s.cam}"`);
    }
    if (
      s.shot !== undefined &&
      !DEFAULT_V3_SHOTS.has(s.shot) &&
      enums.shot &&
      enums.shot.size > 0 &&
      !enums.shot.has(s.shot)
    ) {
      report.errors.push(`${tag} Unknown shot "${s.shot}"`);
    }
    if (
      s.transition !== undefined &&
      s.transition !== "hard_cut" &&
      s.transition !== "crossfade" &&
      enums.transition &&
      enums.transition.size > 0 &&
      !enums.transition.has(s.transition)
    ) {
      report.errors.push(`${tag} Unknown transition "${s.transition}"`);
    }
    if (s.lighting !== undefined && enums.lighting && enums.lighting.size > 0 && !enums.lighting.has(s.lighting)) {
      report.errors.push(`${tag} Unknown lighting "${s.lighting}"`);
    }
    const VALID_CINEMA_GRADES = new Set([
      "cinema-default",
      "anime-vibrant",
      "noir-dark",
      "storybook-warm",
      "historical-film",
      "scifi-cool"
    ]);
    if (s.grade !== undefined && enums.grade && enums.grade.size > 0 && !enums.grade.has(s.grade) && !VALID_CINEMA_GRADES.has(s.grade)) {
      report.errors.push(`${tag} Unknown grade "${s.grade}"`);
    }
    if (Array.isArray(s.fx) && enums.fx && enums.fx.size > 0) {
      for (const f of s.fx) {
        if (!enums.fx.has(f)) report.errors.push(`${tag} Unknown fx "${f}"`);
      }
    }

    // Characters & array parity
    const chars = Array.isArray(s.char) ? s.char : [];
    if (charIds && charIds.size > 0) {
      for (const c of chars) {
        if (!charIds.has(c)) report.errors.push(`${tag} Unknown character "${c}"`);
      }
    }

    for (const arrField of ["pose", "mood", "enterAt", "facing", "actionType"]) {
      if (Array.isArray(s[arrField]) && s[arrField].length !== chars.length) {
        report.errors.push(
          `${tag} Array length mismatch: ${arrField}.length (${s[arrField].length}) !== char.length (${chars.length})`
        );
      }
    }

    if (Array.isArray(s.pose) && enums.pose && enums.pose.size > 0) {
      for (const p of s.pose) {
        if (!enums.pose.has(p)) report.errors.push(`${tag} Unknown pose "${p}"`);
      }
    }

    if (Array.isArray(s.mood)) {
      for (const m of s.mood) {
        if (m) distinctMoods.add(m);
        if (enums.mood && enums.mood.size > 0 && !enums.mood.has(m)) {
          report.errors.push(`${tag} Unknown mood "${m}"`);
        }
      }
    }

    // Framing density limits
    const shot = s.shot || "wide";
    if (shot === "closeup" || shot === "medium") hasMediumOrCloseup = true;
    if (shot === "closeup" && chars.length > 2) {
      report.errors.push(`${tag} closeup shot has ${chars.length} chars (max 2)`);
    }
    if (shot === "medium" && chars.length > 3) {
      report.errors.push(`${tag} medium shot has ${chars.length} chars (max 3)`);
    }

    // Focus index bounds
    if (s.focus !== undefined) {
      if (!Number.isInteger(s.focus) || s.focus < 0 || (chars.length > 0 && s.focus >= chars.length)) {
        report.errors.push(`${tag} focus=${s.focus} out of bounds for char.length=${chars.length}`);
      }
    }

    // Mid-scene beats validation (v2 + v3 ACTION_MACROS)
    if (Array.isArray(s.beats)) {
      s.beats.forEach((b, bIdx) => {
        const bTag = `${tag}.beats[${bIdx}]`;
        if (!b || typeof b !== "object") {
          report.errors.push(`${bTag} Beat must be an object`);
          return;
        }
        const at = Number(b.at);
        const relAt = isV3Hd2d && Number.isFinite(start) && at >= start && at <= end ? at - start : at;
        if (!Number.isFinite(at) || relAt < 0 || (Number.isFinite(len) && relAt > len + 0.01) || (!isV3Hd2d && relAt >= len)) {
          report.errors.push(`${bTag} beat.at=${b.at} out of bounds (0 <= at < ${len.toFixed(2)})`);
        }
        if (b.char !== undefined) {
          if (!Number.isInteger(b.char) || b.char < 0 || b.char >= chars.length) {
            report.errors.push(`${bTag} beat.char=${b.char} out of bounds for char.length=${chars.length}`);
          }
        }
        if (b.mood !== undefined) {
          distinctMoods.add(b.mood);
          if (enums.mood && enums.mood.size > 0 && !enums.mood.has(b.mood)) {
            report.errors.push(`${bTag} Unknown beat.mood "${b.mood}"`);
          }
        }
        if (b.action !== undefined && !actionTypes.has(b.action)) {
          report.errors.push(`${bTag} Unknown beat.action "${b.action}"`);
        }
        if (b.macro !== undefined && !validMacros.has(b.macro)) {
          report.errors.push(
            `${bTag} Unknown beat.macro "${b.macro}" (valid ACTION_MACROS: ${[...validMacros].join(", ")})`
          );
        }
        if (b.pose !== undefined && b.actor && typeof b.actor === "string" && rootDir) {
          if (!poseExistsOnDisk(rootDir, b.actor, b.pose)) {
            report.warnings.push(
              `${bTag} Missing pose file for "${b.actor}_${b.pose}.png" — runtime swapPose will auto-fallback to "idle".`
            );
          }
        }
        if (b.gaze !== undefined && !VALID_GAZE.has(b.gaze)) {
          report.errors.push(`${bTag} Unknown beat.gaze "${b.gaze}"`);
        }
        if (b.fx !== undefined && !VALID_BEAT_FX.has(b.fx)) {
          report.errors.push(`${bTag} Unknown beat.fx "${b.fx}"`);
        }
      });
    }

    // v3 On-Disk Asset Verification (insert, videoCutscene, HD-2D cast poses)
    if (isV3Hd2d && rootDir) {
      if (s.insert) {
        const insJpg = path.join(rootDir, "assets", "inserts", `${s.insert}.jpg`);
        const insPng = path.join(rootDir, "assets", "inserts", `${s.insert}.png`);
        if (!fs.existsSync(insJpg) && !fs.existsSync(insPng)) {
          report.errors.push(`${tag} Missing insert image on disk: assets/inserts/${s.insert}.(jpg|png)`);
        }
      }
      if (s.videoCutscene) {
        const csFile = typeof s.videoCutscene === "string"
          ? `${s.videoCutscene}.mp4`
          : (s.videoCutscene.file || `${s.videoCutscene.id}.mp4`);
        const csPath = path.isAbsolute(csFile) ? csFile : path.join(rootDir, "assets", "cutscenes", csFile);
        if (!fs.existsSync(csPath)) {
          report.errors.push(`${tag} Missing videoCutscene MP4 on disk: ${path.relative(rootDir, csPath)}`);
        }
      }
      for (const ch of s.cast || []) {
        for (const act of ch.actions || []) {
          if (act.pose && act.pose !== "default" && !poseExistsOnDisk(rootDir, ch.id, act.pose)) {
            report.warnings.push(
              `${tag} Missing pose file "${ch.id}_${act.pose}.png" — runtime will auto-fallback to "idle".`
            );
          }
        }
      }
    }

    // Global Language-Neutral Visuals Guardrail (YouTube Multi-Language Audio / Auto-Dubbing):
    // Warn if on-screen Thai title or chapter overlays are authored unless allowThaiVisualText=true.
    if (!data.allowThaiVisualText) {
      for (const field of ["title", "chapter"]) {
        const val = typeof s[field] === "string" ? s[field].trim() : "";
        if (val && /[\u0E00-\u0E7F]/.test(val)) {
          report.warnings.push(
            `[global-visuals:${label}#${idx + 1}] Thai text in "${field}" ("${val.slice(0, 40)}") — omit on-screen Thai title/chapter text for Global YouTube Auto-Dubbing (set "allowThaiVisualText": true to opt in).`
          );
        }
      }
    }

    // Anti-Bounce Camera Guardrail: flag periodic punch_zoom / shake spam
    if (Array.isArray(s.beats) && s.beats.length > 0) {
      let bounceCount = 0;
      for (const b of s.beats) {
        const bCam = String(b?.cam || "").toLowerCase();
        if (bCam === "punch_zoom" || bCam === "shake") bounceCount++;
      }
      partBounceCount += bounceCount;
      if (bounceCount >= 2) {
        report.warnings.push(
          `[camera-bounce:${label}#${idx + 1}] ${bounceCount} punch_zoom/shake beats in one scene — causes rubber-band bounce; reserve strictly for rare physical impacts and use one-way 2.5D parallax or cam: "reframe".`
        );
      }
    }

    // v3 Studio Pacing Rule: warn if any non-cutscene/non-title span stays static > 6.0s without a Visual Beat or Camera Change
    if (checkPacing && Number.isFinite(start) && Number.isFinite(end) && len > 6.05 && !s.videoCutscene && !s.cutscene && !s.insert && !s.title) {
      const eventTimes = [start, end];
      for (const ct of s.camTrack || []) {
        const tVal = Number(ct?.at);
        if (Number.isFinite(tVal) && tVal > start + 0.05 && tVal < end - 0.05) eventTimes.push(tVal);
      }
      for (const b of s.beats || []) {
        const rawAt = Number(b?.at);
        if (!Number.isFinite(rawAt)) continue;
        const absAt = rawAt >= start && rawAt <= end ? rawAt : start + rawAt;
        if (absAt > start + 0.05 && absAt < end - 0.05) eventTimes.push(absAt);
      }
      for (const ch of s.cast || []) {
        for (const act of ch.actions || []) {
          const tVal = Number(act?.at);
          if (Number.isFinite(tVal) && tVal > start + 0.05 && tVal < end - 0.05) eventTimes.push(tVal);
        }
      }
      eventTimes.sort((a, b) => a - b);
      for (let ei = 1; ei < eventTimes.length; ei++) {
        const gap = eventTimes[ei] - eventTimes[ei - 1];
        if (gap > 6.05) {
          report.warnings.push(
            `[pacing:${label}#${idx + 1}] Static visual hold of ${gap.toFixed(1)}s (>6.0s) between ${eventTimes[ei - 1].toFixed(1)}s..${eventTimes[ei].toFixed(1)}s — add a camera change, swapPose, or ACTION_MACRO beat.`
          );
        }
      }
    }

    // Visual Variety tracking
    const sig = `${s.bg || ""}|${shot}|${s.cam || "static"}`;
    if (sig === prevSig) {
      sameSigRun++;
      if (sameSigRun === 4) {
        pushVariety(
          `[variety:${label}#${idx + 1}] >3 consecutive scenes share identical bg+shot+cam (${sig})`
        );
      }
    } else {
      prevSig = sig;
      sameSigRun = 1;
    }
  });

  // Anti-Bounce part-level guardrail
  if (partBounceCount >= 5) {
    report.warnings.push(
      `[camera-bounce:${label}] ${partBounceCount} punch_zoom/shake beats in one part — avoid periodic bounce spam; use smooth one-way 2.5D parallax or cam: "reframe".`
    );
  }

  // last.end vs dur
  const lastEnd = Number(scenes[scenes.length - 1].end);
  if (Number.isFinite(dur) && Number.isFinite(lastEnd) && Math.abs(lastEnd - dur) > 0.15) {
    report.errors.push(
      `[scene:${label}] last.end (${lastEnd}) disagrees with part.dur (${dur}) by ${Math.abs(lastEnd - dur).toFixed(3)}s`
    );
  }

  // Optional ffprobe audio duration check
  if (checkAudio && rootDir) {
    const baseName = path.basename(absPart, ".json");
    const audioDir = path.join(rootDir, "audio");
    const exts = [".m4a", ".mp3", ".wav", ".ogg"];
    let audioFile = null;
    for (const ext of exts) {
      const cand = path.join(audioDir, `${baseName}${ext}`);
      if (fs.existsSync(cand)) {
        audioFile = cand;
        break;
      }
    }
    if (!audioFile) {
      report.warnings.push(`[audio:${label}] No matching audio file found in audio/${baseName}.{m4a,mp3,wav,ogg}`);
    } else {
      const audioDur = probeAudioDuration(audioFile);
      if (audioDur === null) {
        report.warnings.push(`[audio:${label}] ffprobe unavailable or failed on ${path.basename(audioFile)}`);
      } else if (Number.isFinite(dur) && Math.abs(audioDur - dur) > 0.25) {
        report.errors.push(
          `[audio:${label}] Audio duration (${audioDur.toFixed(2)}s) disagrees with part.dur (${dur.toFixed(2)}s) by ${Math.abs(audioDur - dur).toFixed(2)}s (>0.25s)`
        );
      }
    }
  }

  // Long-part visual variety checks
  if (Number.isFinite(dur) && dur >= 240) {
    if (!hasMediumOrCloseup) {
      pushVariety(`[variety:${label}] dur=${dur}s (>=240s) has zero medium or closeup shots`);
    }
    if (distinctMoods.size < 3) {
      pushVariety(`[variety:${label}] dur=${dur}s (>=240s) has only ${distinctMoods.size} distinct moods (<3)`);
    }
  }

  report.info.push(
    `[scene:${label}] ${scenes.length} scenes, dur=${dur}s, moods=${distinctMoods.size}, hasCloseOrMed=${hasMediumOrCloseup}`
  );
  return { ...report, dur: Number.isFinite(dur) ? dur : 0, sceneCount: scenes.length };
}

/**
 * Check 4: Verify build/shortXX/ duration sync + data/shortXX.json assets (audio, inserts, cutscenes) + zero CDN URLs.
 */
export function auditShortsSync(rootDir) {
  const report = makeReport();
  const root = path.resolve(rootDir || ".");
  const buildDir = path.join(root, "build");
  const dataDir = path.join(root, "data");

  // 4a. Audit GPU-Cinema / All-I2V data/shortXX.json files (audio + every insert & videoCutscene on disk)
  let jsonShortCount = 0;
  if (fs.existsSync(dataDir)) {
    const shortJsons = fs
      .readdirSync(dataDir)
      .filter((f) => /^short\d+\.json$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    for (const jf of shortJsons) {
      jsonShortCount++;
      const sTag = `[shorts:${jf}]`;
      let spec = null;
      try {
        spec = JSON.parse(fs.readFileSync(path.join(dataDir, jf), "utf8"));
      } catch (err) {
        report.errors.push(`${sTag} Invalid JSON: ${err.message}`);
        continue;
      }
      const scenes = Array.isArray(spec?.scenes) ? spec.scenes : [];
      if (scenes.length === 0) {
        report.errors.push(`${sTag} Empty scenes array`);
      }
      const audioName = spec?.audio || `${jf.replace(/\.json$/i, "")}.m4a`;
      const audioCandidates = [
        path.join(root, "audio", "chunks", audioName),
        path.join(root, "audio", audioName)
      ];
      if (!audioCandidates.some((p) => fs.existsSync(p))) {
        report.errors.push(`${sTag} Missing Short audio on disk: audio/chunks/${audioName}`);
      }
      for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i] || {};
        if (sc.insert) {
          const stem = String(sc.insert).replace(/\.[^.]+$/, "");
          const exts = [".jpg", ".png", ".webp", ".jpeg"];
          const found = exts.some((ext) => fs.existsSync(path.join(root, "assets", "inserts", `${stem}${ext}`)));
          if (!found) {
            report.errors.push(`${sTag} Scene ${i + 1}: Missing insert image on disk: assets/inserts/${stem}.(jpg|png|webp)`);
          }
        }
        if (sc.videoCutscene) {
          const vcFile =
            typeof sc.videoCutscene === "string"
              ? `${sc.videoCutscene.replace(/\.mp4$/i, "")}.mp4`
              : sc.videoCutscene.file || `${sc.videoCutscene.id}.mp4`;
          if (!fs.existsSync(path.join(root, "assets", "cutscenes", vcFile))) {
            report.errors.push(`${sTag} Scene ${i + 1}: Missing videoCutscene MP4 on disk: assets/cutscenes/${vcFile}`);
          }
        }
      }
    }
    if (jsonShortCount > 0) {
      report.info.push(`[shorts] Audited ${jsonShortCount} JSON Short spec(s) (audio, inserts & cutscenes on disk).`);
    }
  }

  if (!fs.existsSync(buildDir)) {
    if (jsonShortCount === 0) {
      report.info.push("[shorts] No build/ or data/shortXX.json found; skipping shorts check.");
    }
    return report;
  }

  const shortDirs = fs
    .readdirSync(buildDir)
    .filter((d) => /^short\d+/i.test(d) && fs.statSync(path.join(buildDir, d)).isDirectory())
    .sort();

  if (shortDirs.length === 0) {
    if (jsonShortCount === 0) {
      report.info.push("[shorts] No build/shortXX/ directories found.");
    }
    return report;
  }

  for (const sName of shortDirs) {
    const sDir = path.join(buildDir, sName);
    const dataPath = path.join(sDir, "data.js");
    const htmlPath = path.join(sDir, "index.html");
    const hfPath = path.join(sDir, "hyperframes.json");

    let dataDur = null;
    let htmlDur = null;
    let hfDur = null;

    if (fs.existsSync(dataPath)) {
      const txt = fs.readFileSync(dataPath, "utf8");
      const m = /\bdur\s*:\s*(\d+(?:\.\d+)?)/.exec(txt);
      if (m) dataDur = Number(m[1]);
      else report.errors.push(`[shorts:${sName}] Could not parse dur in data.js`);
      // Hook text length & auto-fit checks (prevents overflowing YouTube Shorts 2:3 cover thumbnails!)
      const topM = /\bhookTop\s*:\s*["'`]([^"'`]*)["'`]/.exec(txt);
      const botM = /\bhookBottom\s*:\s*["'`]([^"'`]*)["'`]/.exec(txt);
      for (const [label, match] of [["hookTop", topM], ["hookBottom", botM]]) {
        if (match) {
          const val = match[1].trim();
          if (val.length > 28) {
            report.errors.push(
              `[shorts:${sName}] ${label} is too long (${val.length} > 28 chars) and will overflow YouTube Shorts thumbnail: "${val}"`
            );
          } else if (val.length > 22) {
            report.warnings.push(
              `[shorts:${sName}] ${label} (${val.length} chars > 22 recommended) may crowd YouTube Shorts thumbnail: "${val}"`
            );
          }
        }
      }
    } else {
      report.errors.push(`[shorts:${sName}] Missing data.js`);
    }

    const engPath = path.join(sDir, "shorts-engine.js");
    if (fs.existsSync(engPath)) {
      const engTxt = fs.readFileSync(engPath, "utf8");
      if (!engTxt.includes("getComputedTextLength")) {
        report.warnings.push(`[shorts:${sName}] shorts-engine.js missing getComputedTextLength() auto-fit protection`);
      }
    }

    if (fs.existsSync(htmlPath)) {
      const txt = fs.readFileSync(htmlPath, "utf8");
      const m = /data-duration=["'](\d+(?:\.\d+)?)["']/.exec(txt);
      if (m) htmlDur = Number(m[1]);
      else report.errors.push(`[shorts:${sName}] Could not parse data-duration in index.html`);
    } else {
      report.errors.push(`[shorts:${sName}] Missing index.html`);
    }

    if (fs.existsSync(hfPath)) {
      try {
        const json = JSON.parse(fs.readFileSync(hfPath, "utf8"));
        if (typeof json.duration === "number") hfDur = json.duration;
        else report.errors.push(`[shorts:${sName}] Missing numeric "duration" in hyperframes.json`);
      } catch (err) {
        report.errors.push(`[shorts:${sName}] Invalid hyperframes.json: ${err.message}`);
      }
    } else {
      report.errors.push(`[shorts:${sName}] Missing hyperframes.json`);
    }

    const vals = [
      ["data.js", dataDur],
      ["index.html", htmlDur],
      ["hyperframes.json", hfDur]
    ].filter(([, v]) => v !== null);

    if (vals.length >= 2) {
      const minV = Math.min(...vals.map(([, v]) => v));
      const maxV = Math.max(...vals.map(([, v]) => v));
      if (maxV - minV > 0.1) {
        const desc = vals.map(([k, v]) => `${k}=${v}`).join(", ");
        report.errors.push(`[shorts:${sName}] Duration mismatch (>0.1s): ${desc}`);
      }
    }

    // Check Shorts CSS safe-zone & symmetric centering (prevents YouTube 2:3 grid top-crop & off-center captions)
    const cssPath = path.join(sDir, "shorts-fx.css");
    if (fs.existsSync(cssPath)) {
      const css = fs.readFileSync(cssPath, "utf8");
      const hookBlock = /#hook-banner\s*\{([^}]*)\}/i.exec(css);
      if (hookBlock) {
        const pt = /padding-top\s*:\s*(\d+)px/i.exec(hookBlock[1]);
        if (pt && Number(pt[1]) < 200) {
          report.errors.push(
            `[shorts:${sName}] #hook-banner padding-top=${pt[1]}px (<200px) will be sliced on YouTube 2:3 Shorts grid`
          );
        }
      }
      const subBlock = /#subtitle-zone\s*\{([^}]*)\}/i.exec(css);
      if (subBlock) {
        const lm = /\bleft\s*:\s*(\d+)px/i.exec(subBlock[1]);
        const rm = /\bright\s*:\s*(\d+)px/i.exec(subBlock[1]);
        if (lm && rm && Number(lm[1]) !== Number(rm[1])) {
          report.errors.push(
            `[shorts:${sName}] #subtitle-zone is horizontally off-center (left:${lm[1]}px vs right:${rm[1]}px — must be symmetric)`
          );
        }
      }
      const ctaBlock = /#cta-card\s*\{([^}]*)\}/i.exec(css);
      if (ctaBlock) {
        const lm = /\bleft\s*:\s*(\d+)px/i.exec(ctaBlock[1]);
        const rm = /\bright\s*:\s*(\d+)px/i.exec(ctaBlock[1]);
        if (lm && rm && Number(lm[1]) !== Number(rm[1])) {
          report.errors.push(
            `[shorts:${sName}] #cta-card is horizontally off-center (left:${lm[1]}px vs right:${rm[1]}px — must be symmetric)`
          );
        }
      }
    }

    // Check CDN URLs inside short directory
    for (const f of fs.readdirSync(sDir)) {
      const full = path.join(sDir, f);
      if (!fs.statSync(full).isFile()) continue;
      if (!/\.(html|js|css|json)$/i.test(f)) continue;
      const hits = findCdnUrls(fs.readFileSync(full, "utf8"));
      if (hits.length > 0) {
        report.errors.push(`[shorts:${sName}] CDN URL in ${f}: ${hits.join(", ")}`);
      }
    }
  }

  report.info.push(`[shorts] Audited ${shortDirs.length} native Short project(s).`);
  return report;
}

function parseTimestampToSec(ts) {
  const parts = ts.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function cleanTitleText(raw) {
  return raw
    .replace(/^\s*(?:[-*+]|\d+\.)\s*/, "")
    .replace(/\*\*/g, "")
    .replace(/^`+|`+$/g, "")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
}

/**
 * Check 5: Audit YOUTUBE_METADATA.md (title lengths <= 95 UTF-16, YouTube + Facebook sections,
 * zero 00:00 timestamps in Facebook section, and chapter timestamp checks).
 */
export function auditMetadata(metaPath, partsData = null) {
  const report = makeReport();
  if (!metaPath || !fs.existsSync(metaPath)) {
    report.errors.push(`[meta] YOUTUBE_METADATA.md not found at: ${metaPath}`);
    return report;
  }

  const md = fs.readFileSync(metaPath, "utf8");
  const lines = md.split(/\r?\n/);

  // Split into sections by ## / ### headings
  const sections = [];
  let current = { heading: "__top__", lines: [] };
  for (const line of lines) {
    const hm = /^#{2,3}\s+(.+)$/.exec(line);
    if (hm) {
      sections.push(current);
      current = { heading: hm[1].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);

  // 5a. Extract YouTube long titles & Short titles
  const extractedTitles = [];

  for (const sec of sections) {
    const h = sec.heading;
    const isTitleSection = /(ชื่อคลิป|title|titles|ตัวเลือกชื่อ)/i.test(h);
    const isShortsSection = /shorts|คลิปสั้น/i.test(h);

    if (isTitleSection) {
      for (const l of sec.lines) {
        const trimmed = l.trim();
        if (!trimmed || trimmed.startsWith("---") || trimmed.startsWith("```")) continue;
        if (/^(?:\d+\.|[-*+])\s+/.test(trimmed)) {
          const title = cleanTitleText(trimmed);
          if (title) extractedTitles.push({ source: h, title });
        } else if (/^\|/.test(trimmed) && !/^\|[\s-:|]+\|$/.test(trimmed)) {
          const cells = trimmed
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean);
          if (cells.length >= 2 && !/^(ลำดับ|#|no\.?|title|ชื่อ)/i.test(cells[0])) {
            const cand = cleanTitleText(cells[cells.length - 1]);
            if (cand) extractedTitles.push({ source: h, title: cand });
          }
        }
      }
    } else if (isShortsSection) {
      for (const l of sec.lines) {
        const trimmed = l.trim();
        if (!trimmed) continue;
        // Table rows (extract title/hook column, skip header/separator)
        if (/^\|/.test(trimmed)) {
          if (/^\|[\s-:|]+\|$/.test(trimmed)) continue;
          const cells = trimmed
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean);
          if (cells.length >= 2 && /^(ลำดับ|#|no\.?|short)/i.test(cells[0])) continue;
          const lastCell = cleanTitleText(cells[cells.length - 1] || "");
          if (lastCell && !/\.mp4$/i.test(lastCell)) {
            extractedTitles.push({ source: h, title: lastCell });
          }
        } else if (/^(?:\d+\.|[-*+])\s+/.test(trimmed)) {
          // Bullet/numbered short titles like: - **Short 01**: `Title...` or 1. **Title**
          const afterColon = trimmed.includes(":") ? trimmed.split(":").slice(1).join(":") : trimmed;
          const title = cleanTitleText(afterColon);
          if (title && !/\.mp4$/i.test(title)) {
            extractedTitles.push({ source: h, title });
          }
        }
      }
    }
  }

  for (const { source, title } of extractedTitles) {
    if (title.length > 95) {
      report.errors.push(
        `[meta] Title exceeds 95 UTF-16 chars (length=${title.length}) in "${source}": "${title}"`
      );
    }
  }

  // 5b. Confirm BOTH YouTube long description & Facebook long description sections exist
  const ytDescSec = sections.find(
    (s) => /youtube/i.test(s.heading) && /(คำอธิบาย|description|only)/i.test(s.heading)
  );
  const fbDescSec = sections.find((s) => /facebook/i.test(s.heading));

  if (!ytDescSec) {
    report.errors.push(`[meta] Missing YouTube long description section (e.g., "## คำอธิบายคลิป YouTube")`);
  }
  if (!fbDescSec) {
    report.errors.push(`[meta] Missing Facebook long description section (e.g., "## คำอธิบายคลิปยาว Facebook")`);
  } else {
    const fbBody = fbDescSec.lines.join("\n");
    const tsMatches = fbBody.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g);
    if (tsMatches && tsMatches.length > 0) {
      report.errors.push(
        `[meta] Facebook description section must have ZERO chapter timestamps, found: ${tsMatches.join(", ")}`
      );
    }
  }

  // 5c. Check chapter timestamps if partsData provided (or always verify monotonicity if chapter section exists)
  const chapterSec = sections.find((s) => /(สารบัญเวลา|chapters?|timestamps?)/i.test(s.heading));
  if (chapterSec) {
    const chapterTimes = [];
    for (const l of chapterSec.lines) {
      const m = /`?(\d{1,2}:\d{2}(?::\d{2})?)`?/.exec(l);
      if (m) {
        const sec = parseTimestampToSec(m[1]);
        if (sec !== null) chapterTimes.push({ raw: m[1], sec });
      }
    }

    if (chapterTimes.length > 0) {
      if (chapterTimes[0].sec !== 0) {
        report.errors.push(`[meta] First chapter timestamp must be 00:00, got ${chapterTimes[0].raw}`);
      }
      for (let i = 1; i < chapterTimes.length; i++) {
        if (chapterTimes[i].sec < chapterTimes[i - 1].sec) {
          report.errors.push(
            `[meta] Chapter timestamps out of order: ${chapterTimes[i - 1].raw} -> ${chapterTimes[i].raw}`
          );
        }
      }

      if (Array.isArray(partsData) && partsData.length > 0) {
        const totalDur = partsData.reduce((acc, p) => acc + (Number(p?.dur) || 0), 0);
        if (totalDur > 0) {
          const lastCh = chapterTimes[chapterTimes.length - 1];
          if (lastCh.sec > totalDur + 2) {
            report.errors.push(
              `[meta] Last chapter timestamp ${lastCh.raw} (${lastCh.sec}s) exceeds total series duration (${totalDur.toFixed(1)}s)`
            );
          }
        }
      }
    }
  }

  report.info.push(
    `[meta] Checked ${extractedTitles.length} title(s), YouTube desc=${Boolean(ytDescSec)}, Facebook desc=${Boolean(fbDescSec)}.`
  );
  return report;
}

/**
 * Check 6: Cross-Video Diversity Guard against channel_style_history.json.
 * Warns if a Short repeats the exact (hookStyle + openingShot) of any of the last 3 entries
 * in recentShorts (excluding same-slug re-checks of the current project).
 */
export function auditDiversityGuard(rootDir, historyPath) {
  const report = makeReport();
  const root = path.resolve(rootDir || ".");
  const candidates = [
    historyPath,
    path.join(root, "channel_style_history.json"),
    path.join(path.dirname(root), "channel_style_history.json"),
    path.join(path.dirname(path.dirname(root)), "channel_style_history.json")
  ].filter(Boolean);

  const histFile = candidates.find((p) => fs.existsSync(p));
  if (!histFile) {
    return report;
  }

  let hist;
  try {
    hist = JSON.parse(fs.readFileSync(histFile, "utf8"));
  } catch (err) {
    report.warnings.push(`[diversity] Failed to parse ${histFile}: ${err.message}`);
    return report;
  }

  const recentShorts = Array.isArray(hist.recentShorts) ? hist.recentShorts : [];
  const buildDir = path.join(root, "build");
  if (!fs.existsSync(buildDir)) return report;

  const projectSlug = path.basename(root).toLowerCase();
  const shortDirs = fs
    .readdirSync(buildDir)
    .filter((d) => /^short\d+$/i.test(d) && fs.statSync(path.join(buildDir, d)).isDirectory())
    .sort();

  for (const sd of shortDirs) {
    const dataPath = path.join(buildDir, sd, "data.js");
    if (!fs.existsSync(dataPath)) continue;
    const text = fs.readFileSync(dataPath, "utf8");
    const hookMatch = /\bhookStyle\s*:\s*["']([^"']+)["']/.exec(text);
    const shotMatch = /\bshots\s*:\s*\[[\s\S]*?\bshot\s*:\s*["']([^"']+)["']/.exec(text);
    const hookStyle = hookMatch ? hookMatch[1] : "cinematic-serif";
    const openingShot = shotMatch ? shotMatch[1] : "";
    if (!openingShot) continue;

    const currentSlugs = new Set([projectSlug, `${projectSlug}-${sd.toLowerCase()}`, sd.toLowerCase()]);
    const prior = recentShorts
      .filter((entry) => entry && !currentSlugs.has(String(entry.slug || "").toLowerCase()))
      .slice(-3);

    const dup = prior.find(
      (entry) => entry.hookStyle === hookStyle && entry.openingShot === openingShot
    );
    if (dup) {
      report.warnings.push(
        `[diversity] ${sd} repeats recentShort "${dup.slug}" combination (hookStyle="${hookStyle}", openingShot="${openingShot}") — vary opening or hookStyle to avoid YPP template flags.`
      );
    }
  }

  report.info.push(
    `[diversity] Checked ${shortDirs.length} short(s) against ${path.basename(histFile)} (${recentShorts.length} history entries).`
  );
  return report;
}

/**
 * Orchestrate QA checks based on options.
 */
export function runQa(opts = {}) {
  const root = path.resolve(opts.root || ".");
  const strict = Boolean(opts.strict);
  const report = makeReport();

  // 1. Offline & transform safety
  mergeReports(report, auditOfflineAndTransformSafety(root, opts));

  // 2. Rig check
  if (opts.checkRig) {
    const svgPath = path.join(root, "assets", "characters.svg");
    mergeReports(report, auditSvgRig(svgPath));
  }

  // 3. Scene parts
  const dataDir = path.join(root, "data");
  const ctx = buildSceneContext(root, { checkAudio: opts.checkAudio, strict, checkPacing: opts.checkPacing });
  const partsData = [];

  if (opts.part) {
    const partName = /^part/i.test(String(opts.part))
      ? `${opts.part}.json`.replace(/\.json\.json$/i, ".json")
      : `part${String(opts.part).padStart(2, "0")}.json`;
    const pRes = auditScenePart(path.join(dataDir, partName), ctx);
    mergeReports(report, pRes);
    if (pRes.dur) partsData.push({ part: partName, dur: pRes.dur });
  } else if (opts.all || (!opts.checkRig && !opts.checkMeta && !opts.checkShorts && !opts.checkFlow)) {
    if (fs.existsSync(dataDir)) {
      const partFiles = fs
        .readdirSync(dataDir)
        .filter((f) => /^part\d+(?:_hd2d)?\.json$/i.test(f))
        .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
      for (const f of partFiles) {
        const pRes = auditScenePart(path.join(dataDir, f), ctx);
        mergeReports(report, pRes);
        partsData.push({ part: f, dur: pRes.dur });
      }
    }
  }

  // 3B. Flow Queue audit (v3)
  if (opts.checkFlow || opts.all) {
    const qPath = opts.flowQueue ? path.resolve(opts.flowQueue) : path.join(root, "flow-queue.json");
    if (opts.checkFlow || fs.existsSync(qPath)) {
      mergeReports(report, auditFlowQueue(qPath));
    }
  }

  // 4. Shorts sync & Cross-Video Diversity Guard
  if (opts.checkShorts || opts.all) {
    mergeReports(report, auditShortsSync(root));
  }
  if (opts.checkShorts || opts.checkDiversity || opts.all) {
    mergeReports(report, auditDiversityGuard(root, opts.historyPath));
  }

  // 5. Metadata
  if (opts.checkMeta) {
    const metaPath = path.join(root, "YOUTUBE_METADATA.md");
    mergeReports(report, auditMetadata(metaPath, partsData.length > 0 ? partsData : null));
  }

  const failed = report.errors.length > 0 || (strict && report.warnings.length > 0);
  return { ...report, ok: !failed, exitCode: failed ? 1 : 0 };
}

function parseCliArgs(argv) {
  const opts = {
    root: ".",
    part: "",
    all: false,
    checkRig: false,
    checkMeta: false,
    checkAudio: false,
    checkShorts: false,
    checkDiversity: false,
    checkFlow: false,
    checkPacing: false,
    flowQueue: "",
    strict: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") opts.root = argv[++i];
    else if (arg === "--part") opts.part = argv[++i];
    else if (arg === "--all") opts.all = true;
    else if (arg === "--check-rig") opts.checkRig = true;
    else if (arg === "--check-meta") opts.checkMeta = true;
    else if (arg === "--check-audio") opts.checkAudio = true;
    else if (arg === "--check-shorts") opts.checkShorts = true;
    else if (arg === "--check-diversity") opts.checkDiversity = true;
    else if (arg === "--check-flow") opts.checkFlow = true;
    else if (arg === "--check-pacing") opts.checkPacing = true;
    else if (arg === "--flow-queue") opts.flowQueue = argv[++i];
    else if (arg === "--strict") opts.strict = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node qa-series.mjs [--root <dir>] [--part 01 | --all] [--check-rig] [--check-meta] [--check-audio] [--check-shorts] [--check-diversity] [--check-flow] [--check-pacing] [--strict]"
      );
      process.exit(0);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = runQa(opts);

  for (const line of res.info) console.log(`INFO  ${line}`);
  for (const line of res.warnings) console.warn(`WARN  ${line}`);
  for (const line of res.errors) console.error(`ERROR ${line}`);

  console.log(
    `\nQA Summary: ${res.errors.length} error(s), ${res.warnings.length} warning(s) — ${res.ok ? "PASS" : "FAIL"}`
  );
  process.exit(res.exitCode);
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main();
}
