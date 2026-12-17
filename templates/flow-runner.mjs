#!/usr/bin/env node
/**
 * flow-runner.mjs — 0-Token Google Flow Sequential CDP Batch Runner (v3)
 *
 * Connects to an already-open, logged-in Chrome window via CDP (--remote-debugging-port=9222).
 * NEVER runs headless, NEVER opens multiple tabs, NEVER auto-retries past anomalies.
 *
 * Usage:
 *   node scripts/flow-runner.mjs --test-selectors [--cdp http://127.0.0.1:9222]
 *   node scripts/flow-runner.mjs --queue flow-queue.json --phase <1|2|3|all> [--dry-run] [--resume] [--yes]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_KINDS = new Set(["master_char", "char_poses", "bgs", "inserts", "cutscenes"]);
const VALID_VIDEO_MODES = new Set(["image_to_video", "ingredients_to_video"]);
const VALID_TIERS = new Set(["standard", "hero", "omni_flash"]);

/**
 * Estimate Google Flow credit cost for a single video cutscene job:
 * - standard (Veo 3.1 Lite): ~5 credits/clip
 * - hero (Veo 3.1 Fast): ~20 credits/clip
 * - omni_flash (Omni 1.2 Flash 720p, 3–15s):
 *     3–10s -> 3 credits/sec (10s = 30 cr)
 *     11–15s -> 30 + 6 credits/sec above 10s (15s = 60 cr)
 */
export function estimateVideoJobCredits(job) {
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
export const FLOW_SPEED_PRESETS = {
  normal: {
    concurrency: 2,
    videoConcurrency: 1,
    minDelaySec: 10,
    maxDelaySec: 22,
    cooldownEvery: 15,
    cooldownMinSec: 120,
    cooldownMaxSec: 180
  },
  fast: {
    concurrency: 4,
    videoConcurrency: 1,
    minDelaySec: 4,
    maxDelaySec: 8,
    cooldownEvery: 30,
    cooldownMinSec: 45,
    cooldownMaxSec: 60
  }
};

const JITTER_MIN_MS = 15_000;
const JITTER_MAX_MS = 30_000;
const COOLDOWN_EVERY = 15;
const COOLDOWN_MIN_MS = 120_000;
const COOLDOWN_MAX_MS = 180_000;
const MAX_CONSECUTIVE_FAILS = 2;
const ANOMALY_MAX_RETRIES = 2;
const ANOMALY_WAIT_MIN_MS = 45_000;
const ANOMALY_WAIT_MAX_MS = 75_000;
const DEFAULT_UNUSUAL_ACTIVITY_SELECTORS = [
  "text=/เราพบกิจกรรมที่ผิดปกติ|unusual activity/i"
];

export async function loadPlaywrightCore() {
  try {
    return await import("playwright-core");
  } catch {
    const candidates = [
      path.resolve(process.cwd(), "scripts", "node_modules", "playwright-core", "index.js"),
      path.resolve(process.cwd(), "..", "scripts", "node_modules", "playwright-core", "index.js"),
      path.resolve(__dirname, "node_modules", "playwright-core", "index.js"),
      path.resolve(__dirname, "..", "..", "..", "..", "scripts", "node_modules", "playwright-core", "index.js")
    ];
    for (const cand of candidates) {
      if (fs.existsSync(cand)) {
        const req = createRequire(import.meta.url);
        return req(cand);
      }
    }
    throw new Error(
      'Missing dependency "playwright-core". Install it in workspace scripts/ with: npm install --prefix scripts'
    );
  }
}

export function loadSelectors(selectorsPath) {
  const candidates = [
    selectorsPath,
    path.join(__dirname, "flow-selectors.json"),
    path.resolve(process.cwd(), "scripts", "flow-selectors.json")
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8"));
    }
  }
  throw new Error(`Could not locate flow-selectors.json (checked: ${candidates.join(", ")})`);
}

/**
 * Validate flow-queue.json strictly against v3 locked guardrails.
 */
export function validateQueue(queue) {
  const errors = [];
  const warnings = [];

  if (!queue || typeof queue !== "object" || !Array.isArray(queue.jobs)) {
    return { ok: false, errors: ["flow-queue.json must contain a top-level 'jobs' array."], warnings };
  }

  const seenIds = new Set();
  for (let i = 0; i < queue.jobs.length; i++) {
    const j = queue.jobs[i];
    const tag = `jobs[${i}]${j?.id ? ` (${j.id})` : ""}`;

    if (!j || typeof j !== "object") {
      errors.push(`${tag}: job must be an object.`);
      continue;
    }
    if (!j.id || typeof j.id !== "string") errors.push(`${tag}: missing string 'id'.`);
    else if (seenIds.has(j.id)) errors.push(`${tag}: duplicate job id '${j.id}'.`);
    else seenIds.add(j.id);

    if (![1, 2, 3].includes(Number(j.phase))) {
      errors.push(`${tag}: 'phase' must be 1, 2, or 3 (got ${j.phase}).`);
    }
    if (!VALID_KINDS.has(j.kind)) {
      errors.push(`${tag}: invalid 'kind' "${j.kind}" (expected one of ${[...VALID_KINDS].join(", ")}).`);
    }
    if (!j.prompt || typeof j.prompt !== "string" || !j.prompt.trim()) {
      errors.push(`${tag}: missing non-empty 'prompt'.`);
    }
    if (!j.output || typeof j.output !== "string") {
      errors.push(`${tag}: missing 'output' path (must point inside assets/raw_flow/).`);
    }

    if (j.kind === "cutscenes") {
      if (!VALID_VIDEO_MODES.has(j.mode)) {
        errors.push(
          `${tag}: video cutscene MUST use mode "image_to_video" or "ingredients_to_video" (bare Text-to-Video is forbidden; got "${j.mode || ""}").`
        );
      }
      const hasRefs = Array.isArray(j.references) && j.references.filter(Boolean).length > 0;
      const hasStart = typeof j.startFrame === "string" && j.startFrame.trim().length > 0;
      if (!hasRefs && !hasStart) {
        errors.push(
          `${tag}: video cutscene MUST attach at least one reference image ('references[]') or 'startFrame' to lock character face consistency.`
        );
      }
      const tier = j.tier || "standard";
      if (!VALID_TIERS.has(tier)) {
        errors.push(`${tag}: invalid video 'tier' "${tier}" (must be "standard", "hero", or "omni_flash").`);
      }
      if (tier === "omni_flash") {
        const rawDur = j.durationSec ?? j.duration;
        const durNum = Number(rawDur);
        if (rawDur === undefined || !Number.isInteger(durNum) || durNum < 3 || durNum > 15) {
          errors.push(
            `${tag}: omni_flash job requires integer 'durationSec' between 3 and 15 (got "${rawDur ?? ""}").`
          );
        }
      }
    }

    if (j.kind === "char_poses") {
      if (!Array.isArray(j.references) || j.references.length === 0) {
        warnings.push(`${tag}: Phase 2 char_poses job has no Master reference attached ('references[]').`);
      }
      if (j.chromaBg) {
        const bg = String(j.chromaBg).toLowerCase();
        if (!["#00ff00", "#ff00ff", "green", "magenta"].includes(bg)) {
          warnings.push(`${tag}: unusual chromaBg "${j.chromaBg}" (recommended "#00FF00" or "#FF00FF").`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function loadState(statePath) {
  if (!statePath || !fs.existsSync(statePath)) {
    return { version: "3.0", updatedAt: null, pausedReason: null, jobs: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
    return { version: "3.0", jobs: {}, ...parsed };
  } catch {
    return { version: "3.0", updatedAt: null, pausedReason: null, jobs: {} };
  }
}

export function saveState(statePath, state) {
  state.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tmp = `${statePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, statePath);
}

/**
 * Resolve which jobs need to run for the requested phase, supporting --resume and Delete-to-Retry.
 */
export function resolveJobsForRun(queue, state, opts = {}) {
  const phaseFilter = opts.phase && opts.phase !== "all" ? Number(opts.phase) : null;
  const baseDir = path.resolve(opts.baseDir || process.cwd());
  const resume = Boolean(opts.resume);

  const selected = [];
  const skippedDone = [];
  const deleteToRetry = [];

  for (const job of queue.jobs || []) {
    if (phaseFilter !== null && Number(job.phase) !== phaseFilter) continue;
    const absOut = path.resolve(baseDir, job.output);
    const existsOnDisk = fs.existsSync(absOut) && fs.statSync(absOut).size > 0;
    const prev = state?.jobs?.[job.id];

    if (resume) {
      if (prev?.status === "done" && existsOnDisk) {
        skippedDone.push(job);
        continue;
      }
      if (prev?.status === "done" && !existsOnDisk) {
        deleteToRetry.push(job);
        selected.push({ ...job, _retryReason: "delete-to-retry" });
        continue;
      }
      if (existsOnDisk && !prev) {
        skippedDone.push(job);
        continue;
      }
    }

    selected.push(job);
  }

  return { selected, skippedDone, deleteToRetry };
}

export function computeDryRunSummary(queue, resolved, opts = {}) {
  const byPhase = { 1: 0, 2: 0, 3: 0 };
  const byKind = { master_char: 0, char_poses: 0, bgs: 0, inserts: 0, cutscenes: 0 };
  const videoTiers = { standard: 0, hero: 0, omni_flash: 0 };
  const estimatedCredits = { standard: 0, hero: 0, omni_flash: 0, total: 0 };

  let totalImages = 0;
  let totalVideos = 0;
  let omniFlashSeconds = 0;

  for (const job of resolved.selected) {
    byPhase[job.phase] = (byPhase[job.phase] || 0) + 1;
    byKind[job.kind] = (byKind[job.kind] || 0) + 1;
    if (job.kind === "cutscenes") {
      totalVideos++;
      const tier = job.tier === "omni_flash" ? "omni_flash" : job.tier === "hero" ? "hero" : "standard";
      videoTiers[tier]++;
      const cr = estimateVideoJobCredits(job);
      estimatedCredits[tier] += cr;
      estimatedCredits.total += cr;
      if (tier === "omni_flash") {
        omniFlashSeconds += Math.max(3, Math.min(15, Math.round(Number(job.durationSec ?? job.duration ?? 8))));
      }
    } else {
      totalImages++;
    }
  }

  const jobCount = resolved.selected.length;
  const speedMode = opts.speed === "fast" || opts.fast ? "fast" : "normal";
  const preset = FLOW_SPEED_PRESETS[speedMode];
  const conc = Number(opts.concurrency) || preset.concurrency;
  const minDelaySec = Number(opts.minDelaySec) || (opts.direct ? preset.minDelaySec : JITTER_MIN_MS / 1000);
  const maxDelaySec = Number(opts.maxDelaySec) || (opts.direct ? preset.maxDelaySec : JITTER_MAX_MS / 1000);
  const cdEvery = Number(opts.cooldownEvery) || preset.cooldownEvery;
  const cdMinSec = Number(opts.cooldownMinSec) || preset.cooldownMinSec;
  const cdMaxSec = Number(opts.cooldownMaxSec) || preset.cooldownMaxSec;
  const avgDelaySec = (minDelaySec + maxDelaySec) / 2;
  const cooldownCount = jobCount > 0 ? Math.floor((jobCount - 1) / cdEvery) : 0;
  const avgCooldownSec = (cdMinSec + cdMaxSec) / 2;
  const imgGenPerJobSec = opts.direct ? 22 / Math.min(2.2, Math.max(1, conc * 0.65)) : 22;
  const genEstSec = totalImages * imgGenPerJobSec + totalVideos * 95;
  const waitEstSec = Math.max(0, jobCount - 1) * avgDelaySec + cooldownCount * avgCooldownSec;
  const estimatedMinutes = Number(((genEstSec + waitEstSec) / 60).toFixed(1));

  return {
    story: queue.story || "unnamed",
    styleMode: String(queue?.styleMode || queue?.artStyle || "").trim() || null,
    speedMode,
    pacing: { concurrency: conc, minDelaySec, maxDelaySec, cooldownEvery: cdEvery, cooldownMinSec: cdMinSec, cooldownMaxSec: cdMaxSec },
    totalQueueJobs: (queue.jobs || []).length,
    toRunCount: jobCount,
    skippedDoneCount: resolved.skippedDone.length,
    deleteToRetryCount: resolved.deleteToRetry.length,
    byPhase,
    byKind,
    totalImages,
    totalVideos,
    videoTiers,
    omniFlashSeconds,
    estimatedCredits,
    cooldownBreaks: cooldownCount,
    estimatedMinutes
  };
}

function printSummary(summary, phaseLabel) {
  console.log("\n========================================================");
  console.log(` Google Flow 0-Token Batch Summary (Story: ${summary.story}, Phase: ${phaseLabel})`);
  console.log("========================================================");
  console.log(`  Phase 1 (master_char) : ${summary.byPhase[1]} job(s)`);
  console.log(`  Phase 2 (char_poses)  : ${summary.byPhase[2]} job(s)`);
  console.log(`  Phase 3 (bg/ins/vid)  : ${summary.byPhase[3]} job(s)`);
  console.log(`  ------------------------------------------------------`);
  console.log(`  Still Images          : ${summary.totalImages}  (master=${summary.byKind.master_char}, poses=${summary.byKind.char_poses}, bgs=${summary.byKind.bgs}, inserts=${summary.byKind.inserts})`);
  console.log(`  Video Cutscenes (MP4) : ${summary.totalVideos}  (standard=${summary.videoTiers.standard}, hero=${summary.videoTiers.hero}, omni_flash=${summary.videoTiers.omni_flash})`);
  if (summary.totalVideos > 0) {
    const cr = summary.estimatedCredits || { standard: 0, hero: 0, omni_flash: 0, total: 0 };
    const omniNote = summary.videoTiers.omni_flash > 0 ? `, omni_flash=${cr.omni_flash} cr/${summary.omniFlashSeconds}s` : "";
    console.log(`  Estimated Credits     : ${cr.total} cr  (standard=${cr.standard}, hero=${cr.hero}${omniNote})`);
  }
  console.log(`  Skipped (already done): ${summary.skippedDoneCount}`);
  console.log(`  Delete-to-Retry queue : ${summary.deleteToRetryCount}`);
  const pc = summary.pacing || FLOW_SPEED_PRESETS.normal;
  if (summary.styleMode) {
    console.log(`  Style Mode            : ${summary.styleMode} (whole-story lock)`);
  }
  console.log(`  Speed Mode            : ${summary.speedMode || "normal"} (conc=${pc.concurrency}, delay=${pc.minDelaySec}-${pc.maxDelaySec}s, rest ${pc.cooldownMinSec}-${pc.cooldownMaxSec}s every ${pc.cooldownEvery} jobs)`);
  console.log(`  Guardrails            : Sequential 1-tab CDP | ${pc.minDelaySec}-${pc.maxDelaySec}s jitter | ${pc.cooldownMinSec}-${pc.cooldownMaxSec}s rest x${summary.cooldownBreaks}`);
  console.log(`  Estimated Duration    : ~${summary.estimatedMinutes} min`);
  console.log("========================================================\n");
}

function ringBellAndHalt(reason, statePath, state) {
  state.pausedReason = reason;
  if (statePath) {
    try {
      saveState(statePath, state);
    } catch {
      // Ignore state write error during emergency halt
    }
  }
  process.stdout.write("\x07\x07\x07");
  console.error(`\n[HARD PAUSE — ANOMALY DETECTED] ${reason}`);
  console.error("Script halted safely. Resolve the issue in Chrome, then re-run with --resume.\n");
  process.exit(2);
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findFirstMatchingLocator(page, selectorList) {
  if (!Array.isArray(selectorList)) return null;
  for (const sel of selectorList) {
    try {
      const loc = page.locator(sel).first();
      if ((await loc.count()) > 0) {
        return { selector: sel, locator: loc };
      }
    } catch {
      // Try next fallback selector
    }
  }
  return null;
}

/**
 * Inspect every selector group in flow-selectors.json on an active Flow page without clicking Generate.
 */
export async function testSelectorsOnPage(page, selectors) {
  const criticalSet = new Set(selectors.criticalKeys || ["promptInput", "generateButton", "referenceUploadInput"]);
  const checks = [];

  const flatEntries = [
    ["promptInput", selectors.promptInput],
    ["modeMenu", selectors.modeMenu],
    ["referenceUploadInput", selectors.referenceUploadInput],
    ["aspectRatioButton", selectors.aspectRatioButton],
    ["tierMenu", selectors.tierMenu],
    ["generateButton", selectors.generateButton],
    ["downloadButton", selectors.downloadButton],
    ["resultMedia.image", selectors.resultMedia?.image],
    ["resultMedia.video", selectors.resultMedia?.video],
    ["anomalies.captcha", selectors.anomalies?.captcha],
    ["anomalies.rateLimit", selectors.anomalies?.rateLimit],
    ["anomalies.errorBanner", selectors.anomalies?.errorBanner]
  ];

  for (const [key, list] of flatEntries) {
    if (!Array.isArray(list)) continue;
    const hit = await findFirstMatchingLocator(page, list);
    checks.push({
      key,
      critical: criticalSet.has(key),
      found: Boolean(hit),
      matchedSelector: hit ? hit.selector : null
    });
  }

  const criticalFailures = checks.filter((c) => c.critical && !c.found);
  return { ok: criticalFailures.length === 0, checks, criticalFailures };
}

export async function detectAnomalyOnPage(page, selectors) {
  const groups = [
    ["CAPTCHA", selectors.anomalies?.captcha],
    ["UNUSUAL_ACTIVITY", selectors.anomalies?.unusualActivity || DEFAULT_UNUSUAL_ACTIVITY_SELECTORS],
    ["RATE_LIMIT", selectors.anomalies?.rateLimit],
    ["ERROR_BANNER", selectors.anomalies?.errorBanner]
  ];
  for (const [kind, list] of groups) {
    const hit = await findFirstMatchingLocator(page, list);
    if (hit) {
      let visible = true;
      try {
        visible = await hit.locator.isVisible();
      } catch {
        visible = true;
      }
      if (visible) {
        return { kind, selector: hit.selector };
      }
    }
  }
  return null;
}

function urlMatchesFlowHost(url, hostMatches) {
  const list = Array.isArray(hostMatches) ? hostMatches : [hostMatches || "labs.google"];
  return list.some((h) => h && String(url || "").includes(h));
}

async function attachCdpSingleTab(cdpUrl, flowUrl, hostMatches) {
  const { chromium } = await loadPlaywrightCore();
  const browser = await chromium.connectOverCDP(cdpUrl);
  const contexts = browser.contexts();
  if (!contexts.length) {
    throw new Error(`Connected to CDP (${cdpUrl}), but no open Chrome browser context was found.`);
  }
  const ctx = contexts[0];
  const pages = ctx.pages();
  let page = pages.find((p) => urlMatchesFlowHost(p.url(), hostMatches)) || pages[0];
  if (!page) {
    throw new Error("No open tab found in Chrome. Open Google Flow in your normal Chrome window first.");
  }
  if (!urlMatchesFlowHost(page.url(), hostMatches) && flowUrl) {
    console.log(`[CDP] Active tab is "${page.url()}" — navigating single tab to ${flowUrl}`);
    await page.goto(flowUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
  }
  return { browser, page };
}

async function configureDirectDownloadDir(page, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  try {
    const client = await page.context().newCDPSession(page);
    try {
      await client.send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: targetDir,
        eventsEnabled: true
      });
    } catch {
      await client.send("Page.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: targetDir
      });
    }
    return client;
  } catch {
    return null;
  }
}

async function countFailedGenerationTiles(page) {
  return await page.evaluate(() => {
    let count = 0;
    const seen = new Set();
    const candidates = document.querySelectorAll("div, section, article, mat-card, span");
    for (const el of candidates) {
      if (el.closest("flow-base-prompt-box, flow-creative-agent-prompt-box")) continue;
      if (el.children.length > 4) continue;
      const txt = (el.innerText || "").trim();
      if (!txt || txt.length > 90) continue;
      const isFail =
        txt === "ล้มเหลว" ||
        /^(?:warning\s*)?ล้มเหลว$/i.test(txt) ||
        /^(?:error\s*)?failed$/i.test(txt) ||
        /generation failed|unable to generate|couldn't generate/i.test(txt);
      if (!isFail) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 14) continue;
      const parentCard = el.closest("[class*='error'], [class*='fail'], [class*='card'], [class*='tile'], [class*='container']") || el;
      if (!seen.has(parentCard)) {
        seen.add(parentCard);
        count++;
      }
    }
    return count;
  }).catch(() => 0);
}

function fileMd5(filePath) {
  return crypto.createHash("md5").update(fs.readFileSync(filePath)).digest("hex");
}

function findDuplicateByMd5(absOut) {
  if (!fs.existsSync(absOut)) return null;
  const targetHash = fileMd5(absOut);
  const dir = path.dirname(absOut);
  const ext = path.extname(absOut).toLowerCase();
  const baseName = path.basename(absOut);
  for (const name of fs.readdirSync(dir)) {
    if (name === baseName) continue;
    if (path.extname(name).toLowerCase() !== ext) continue;
    const full = path.join(dir, name);
    try {
      if (!fs.statSync(full).isFile()) continue;
      if (fileMd5(full) === targetHash) {
        fs.unlinkSync(absOut);
        return name;
      }
    } catch {
      // ignore unreadable peer
    }
  }
  return null;
}

async function collectVideoCardThumbs(page) {
  return await page.evaluate(() => {
    const out = [];
    for (const img of document.querySelectorAll(".video-container.clickable img.video-thumbnail")) {
      const src = img.currentSrc || img.src || "";
      if (src && !out.includes(src)) out.push(src);
    }
    for (const tile of document.querySelectorAll("flow-video-tile")) {
      if (tile.querySelector("flow-error-tile")) continue;
      const img = tile.querySelector("img.thumbnail, img");
      if (!img) continue;
      const src = img.currentSrc || img.src || "";
      if (src && !out.includes(src)) out.push(src);
    }
    return out;
  });
}

async function clickVideoCardByThumb(page, thumbUrl, beforeVidUrls, projectUrlBefore) {
  const clicked = await page.evaluate((targetUrl) => {
    for (const card of document.querySelectorAll(".video-container.clickable")) {
      const img = card.querySelector("img.video-thumbnail");
      if ((img?.currentSrc || img?.src || "") === targetUrl) {
        card.scrollIntoView({ block: "center" });
        card.click();
        return true;
      }
    }
    for (const tile of document.querySelectorAll("flow-video-tile")) {
      if (tile.querySelector("flow-error-tile")) continue;
      const img = tile.querySelector("img.thumbnail, img");
      if ((img?.currentSrc || img?.src || "") === targetUrl) {
        tile.scrollIntoView({ block: "center" });
        (img || tile).click();
        return true;
      }
    }
    return false;
  }, thumbUrl).catch(() => false);
  if (!clicked) return { videoUrl: null, detailText: "" };

  let videoUrl = null;
  const pEnd = Date.now() + 20_000;
  while (Date.now() < pEnd) {
    const vUrls = await collectMediaUrls(page, true);
    const freshV = vUrls.filter((u) => !beforeVidUrls.has(u));
    if (freshV.length > 0) {
      videoUrl = freshV[freshV.length - 1];
      break;
    }
    await sleep(450);
  }
  const detailText = await page.evaluate(() => (document.body.innerText || "").replace(/[^a-z0-9]+/gi, " ").toLowerCase()).catch(() => "");
  return { videoUrl, detailText };
}

async function returnToProjectGrid(page, projectUrlBefore) {
  if (projectUrlBefore && page.url() !== projectUrlBefore) {
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(async () => {
      await page.goto(projectUrlBefore, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => {});
    });
    await sleep(1200);
  } else {
    const hasOverlay = await page.locator(".cdk-overlay-backdrop-showing, button[aria-label='ปิด'], button[aria-label='Close']").count().catch(() => 0);
    if (hasOverlay > 0) {
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(500);
    }
  }
}

async function collectMediaUrls(page, isVideo, expectedAspect = "") {
  return await page.evaluate(({ wantVideo, aspect }) => {
    const urls = [];
    if (wantVideo) {
      for (const v of document.querySelectorAll("video")) {
        const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
        if (src && !urls.includes(src)) urls.push(src);
      }
    } else {
      const candidates = [];
      for (const img of document.querySelectorAll("img")) {
        if (img.closest("flow-base-prompt-box, flow-creative-agent-prompt-box, .cdk-overlay-container, .video-container, video")) continue;
        const cls = String(img.className || "");
        if (/\bthumbnail\b|video-thumbnail|applet-thumbnail/i.test(cls)) continue;
        const alt = (img.alt || "").trim();
        if (alt === "รูปภาพองค์ประกอบ" || alt === "การ์ดแสดงรูปภาพผู้ใช้" || /วิดีโอ|video|^ingredient|^uploaded/i.test(alt)) continue;
        const src = img.currentSrc || img.src || "";
        const nw = img.naturalWidth || 0;
        const nh = img.naturalHeight || 0;
        const rect = img.getBoundingClientRect();
        if (!src || Math.max(nw, nh) < 400 || rect.width < 80 || rect.height < 60) continue;
        if (aspect === "16:9" && nw <= nh) continue;
        if (aspect === "9:16" && nh <= nw) continue;
        candidates.push({ src, area: nw * nh });
      }
      candidates.sort((a, b) => b.area - a.area);
      for (const c of candidates) {
        if (!urls.includes(c.src)) urls.push(c.src);
      }
    }
    return urls;
  }, { wantVideo: Boolean(isVideo), aspect: String(expectedAspect || "") });
}

async function writeImageBufferToTarget(buf, absOut) {
  if (absOut.toLowerCase().endsWith(".png") && !(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) {
    try {
      const req = createRequire(import.meta.url);
      const sharpMod = req(path.resolve(__dirname, "node_modules", "sharp"));
      const sharp = sharpMod.default || sharpMod;
      const pngBuf = await sharp(buf).png().toBuffer();
      if (pngBuf.length >= 1024) {
        fs.writeFileSync(absOut, pngBuf);
        return pngBuf.length;
      }
    } catch {
      // Fallback to raw bytes if sharp unavailable
    }
  }
  fs.writeFileSync(absOut, buf);
  return buf.length;
}

async function fetchMediaUrlToFile(page, mediaUrl, absOut) {
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  if (mediaUrl.startsWith("blob:") || mediaUrl.startsWith("data:")) {
    const b64 = await page.evaluate(async (u) => {
      const resp = await fetch(u);
      const blob = await resp.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || "").split(",")[1] || "");
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }, mediaUrl);
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 1024) throw new Error(`Captured blob too small (${buf.length} bytes)`);
    const bytes = await writeImageBufferToTarget(buf, absOut);
    return { method: "blob-capture", bytes };
  }

  // Upgrade Google Flow ASB URLs to full original resolution (=s0) with automatic fallback
  const isAsb = /\/asb\/[A-Za-z0-9_-]{20,}/i.test(mediaUrl);
  const asbBase = isAsb
    ? mediaUrl.split("=")[0].replace(/^https:\/\/lh3\.googleusercontent\.com\/asb\//i, "https://flow.google.com/asb/")
    : mediaUrl;
  const fetchCandidates = isAsb
    ? [`${asbBase}=s0`, `${asbBase}=s1600`, mediaUrl]
    : /=s\d+-rw$/i.test(mediaUrl)
      ? [mediaUrl.replace(/=s\d+-rw$/i, "=s0"), mediaUrl.replace(/=s\d+-rw$/i, "=s1600"), mediaUrl]
      : [mediaUrl];

  // For /asb/ images, try page.request.get FIRST so Google returns full-res original JPEG (not WebP)
  if (isAsb) {
    for (const candidateUrl of fetchCandidates) {
      try {
        const resp = await page.request.get(candidateUrl, { timeout: 60_000 });
        if (!resp.ok()) continue;
        const buf = await resp.body();
        if (buf.length >= 1024) {
          const bytes = await writeImageBufferToTarget(buf, absOut);
          return { method: "asb-fullres", bytes };
        }
      } catch {
        // Fall through to next candidate or browser-fetch
      }
    }
  }

  // Try authenticated browser fetch first (works with Google cookies/signed URLs), fallback to page.request
  for (const candidateUrl of fetchCandidates) {
    try {
      const b64 = await page.evaluate(async (u) => {
        const resp = await fetch(u, { credentials: "include" });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const blob = await resp.blob();
        return await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || "").split(",")[1] || "");
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }, candidateUrl);
      const buf = Buffer.from(b64, "base64");
      if (buf.length >= 1024) {
        const bytes = await writeImageBufferToTarget(buf, absOut);
        return { method: "browser-fetch", bytes };
      }
    } catch {
      // Try next candidate or fall through to page.request.get
    }
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await page.request.get(mediaUrl, { timeout: 60_000 });
      if (!resp.ok()) throw new Error(`HTTP ${resp.status()} downloading media URL`);
      const buf = await resp.body();
      if (buf.length < 1024) throw new Error(`Downloaded media too small (${buf.length} bytes)`);
      const bytes = await writeImageBufferToTarget(buf, absOut);
      return { method: "url-capture", bytes };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        console.log(`  [DL RETRY ${attempt}/3] ${err.message || err}`);
        await sleep(4000);
      }
    }
  }
  throw lastErr;
}

async function saveGeneratedMediaToTarget(page, selectors, job, absOut, newMediaUrl = null) {
  const outDir = path.dirname(absOut);
  await configureDirectDownloadDir(page, outDir);

  // Strategy 1: If we already detected the exact newly generated media URL, capture it directly into assets/raw_flow/
  if (newMediaUrl) {
    try {
      return await fetchMediaUrlToFile(page, newMediaUrl, absOut);
    } catch {
      // Fall through to download button or selector fallback
    }
  }

  // Strategy 2: Click visible download button and capture Playwright download event directly into absOut
  const dlHit = await findFirstMatchingLocator(page, selectors.downloadButton);
  if (dlHit && (await dlHit.locator.isVisible().catch(() => false))) {
    try {
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 20_000 }),
        dlHit.locator.click({ timeout: 4000 })
      ]);
      await download.saveAs(absOut);
      if (fs.existsSync(absOut) && fs.statSync(absOut).size >= 1024) {
        return { method: "cdp-download", bytes: fs.statSync(absOut).size };
      }
    } catch {
      // Fall through to media URL/blob capture
    }
  }

  // Strategy 3: Capture latest rendered media element directly into absOut
  const isVideo = job.kind === "cutscenes";
  const urls = await collectMediaUrls(page, isVideo);
  const fallbackUrl = isVideo ? urls[urls.length - 1] : urls[0];
  if (!fallbackUrl) {
    throw new Error(`Could not locate download button or result media for job ${job.id}`);
  }
  return await fetchMediaUrlToFile(page, fallbackUrl, absOut);
}

async function safeClickIfVisible(locator, timeout = 2500) {
  try {
    if (await locator.isVisible()) {
      await locator.click({ timeout });
      return true;
    }
  } catch {
    // Ignore optional menu click failures
  }
  return false;
}

async function runSingleJobOnPage(page, selectors, job, baseDir, runOpts = {}) {
  const anomalyBefore = await detectAnomalyOnPage(page, selectors);
  if (anomalyBefore) {
    return { status: "anomaly", anomalyKind: anomalyBefore.kind, reason: `${anomalyBefore.kind} detected (${anomalyBefore.selector})` };
  }

  // Helper: dismiss any lingering Angular Material dialog/overlay backdrop before clicking prompt controls
  async function dismissOverlayIfOpen() {
    const preConsent = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
    if (preConsent && (await safeClickIfVisible(preConsent.locator, 2500))) {
      await sleep(1500);
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const hasBackdrop = await page.locator(".cdk-overlay-backdrop-showing").count().catch(() => 0);
      if (!hasBackdrop) break;
      const consent = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
      if (consent && (await safeClickIfVisible(consent.locator, 2000))) {
        await sleep(1500);
        continue;
      }
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(400);
      const stillBackdrop = await page.locator(".cdk-overlay-backdrop-showing").count().catch(() => 0);
      if (stillBackdrop) {
        await page
          .locator(".cdk-overlay-backdrop-showing")
          .last()
          .click({ position: { x: 10, y: 10 }, force: true })
          .catch(() => {});
        await sleep(400);
      }
    }
    await page.mouse.move(0, 0).catch(() => {});
  }

  await dismissOverlayIfOpen();

  // 1. Select mode if visible (skip redundant settings click for still images in --turbo)
  const modeSelectors = selectors.modes?.[job.mode];
  if (modeSelectors && !(runOpts.turbo && job.kind !== "cutscenes")) {
    const menuHit = await findFirstMatchingLocator(page, selectors.modeMenu);
    if (menuHit && (await safeClickIfVisible(menuHit.locator))) {
      await sleep(400);
      const modeHit = await findFirstMatchingLocator(page, modeSelectors);
      if (modeHit) await safeClickIfVisible(modeHit.locator);
      await sleep(400);
      await dismissOverlayIfOpen();
    }
  }

  // 2. Select model tier for video cutscenes (if visible)
  if (job.kind === "cutscenes" && job.tier && selectors.tiers?.[job.tier]) {
    const tierMenu = await findFirstMatchingLocator(page, selectors.tierMenu);
    if (tierMenu && (await safeClickIfVisible(tierMenu.locator))) {
      await sleep(400);
      const tierHit = await findFirstMatchingLocator(page, selectors.tiers[job.tier]);
      if (tierHit) await safeClickIfVisible(tierHit.locator);
      await sleep(400);
      await dismissOverlayIfOpen();
    }
  }

  // 3. Upload references / startFrame (supports direct <input type="file"> AND dynamic Flow add-menu / filechooser + consent modal)
  const refPaths = [
    ...(Array.isArray(job.references) ? job.references : []),
    ...(job.startFrame ? [job.startFrame] : [])
  ]
    .map((r) => path.resolve(baseDir, r))
    .filter((p) => fs.existsSync(p));

  if (refPaths.length > 0) {
    let idx = 0;
    while (idx < refPaths.length) {
      await dismissOverlayIfOpen();
      const upHit = await findFirstMatchingLocator(page, selectors.referenceUploadInput);
      if (!upHit) {
        return { status: "selector_fail", reason: "referenceUploadInput selector not found" };
      }
      const tagName = await upHit.locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => "");
      if (tagName === "input") {
        const isMulti = await upHit.locator.evaluate((el) => Boolean(el.multiple)).catch(() => false);
        if (isMulti) {
          await upHit.locator.setInputFiles(refPaths.slice(idx));
          idx = refPaths.length;
        } else {
          await upHit.locator.setInputFiles([refPaths[idx]]);
          idx += 1;
        }
        await sleep(1200);
        continue;
      }

      await page.mouse.move(0, 0).catch(() => {});
      await upHit.locator.click({ timeout: 5000, force: true });
      await sleep(runOpts.turbo ? 350 : 600);
      const beforeTopAsset = await page.locator(".asset-item").first().innerText().catch(() => "");
      const beforePromptImgs = await page.locator("flow-base-prompt-box img, flow-creative-agent-prompt-box img").count().catch(() => 0);
      const dynamicInput = page.locator("input[type='file']").first();
      const inputWaitEnd = Date.now() + 1000;
      while ((await dynamicInput.count()) === 0 && Date.now() < inputWaitEnd) {
        await sleep(200);
      }
      if ((await dynamicInput.count()) > 0) {
        const isMulti = await dynamicInput.evaluate((el) => Boolean(el.multiple)).catch(() => false);
        if (isMulti) {
          await dynamicInput.setInputFiles(refPaths.slice(idx));
          idx = refPaths.length;
        } else {
          await dynamicInput.setInputFiles([refPaths[idx]]);
          idx += 1;
        }
      } else {
        const optHit = await findFirstMatchingLocator(page, selectors.referenceUploadMenuOption || []);
        if (optHit && (await optHit.locator.isVisible().catch(() => false))) {
          let chooserHandled = false;
          try {
            const [chooser] = await Promise.all([
              page.waitForEvent("filechooser", { timeout: 8000 }),
              optHit.locator.click({ timeout: 5000, force: true })
            ]);
            if (chooser.isMultiple()) {
              await chooser.setFiles(refPaths.slice(idx));
              idx = refPaths.length;
            } else {
              await chooser.setFiles([refPaths[idx]]);
              idx += 1;
            }
            chooserHandled = true;
          } catch {
            const consentHit = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
            if (consentHit && (await safeClickIfVisible(consentHit.locator, 3000))) {
              await sleep(800);
              const [chooser2] = await Promise.all([
                page.waitForEvent("filechooser", { timeout: 8000 }),
                optHit.locator.click({ timeout: 5000, force: true })
              ]);
              if (chooser2.isMultiple()) {
                await chooser2.setFiles(refPaths.slice(idx));
                idx = refPaths.length;
              } else {
                await chooser2.setFiles([refPaths[idx]]);
                idx += 1;
              }
              chooserHandled = true;
            }
          }
          if (!chooserHandled) {
            return { status: "selector_fail", reason: "filechooser did not trigger on referenceUploadMenuOption" };
          }
        } else {
          return { status: "selector_fail", reason: "referenceUploadMenuOption selector not found after opening add menu" };
        }
      }

      await sleep(runOpts.turbo ? 700 : 1200);
      // Accept first-time upload rights consent dialog ("ฉันยอมรับ" / "I agree") if it appeared
      const postConsent = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
      if (postConsent && (await safeClickIfVisible(postConsent.locator, 2500))) {
        await sleep(2200);
      }
      // Wait for upload to auto-attach OR appear as a genuinely NEW top .asset-item (NEVER click stale detail-add-to-prompt-btn!)
      const addDeadline = Date.now() + (runOpts.turbo ? 1800 : 7000);
      while (Date.now() < addDeadline) {
        const hasBackdrop = await page.locator(".cdk-overlay-backdrop-showing").count().catch(() => 0);
        if (!hasBackdrop) break;
        const curPromptImgs = await page.locator("flow-base-prompt-box img, flow-creative-agent-prompt-box img").count().catch(() => 0);
        if (curPromptImgs > beforePromptImgs) break;
        const curTopAsset = await page.locator(".asset-item").first().innerText().catch(() => "");
        if (curTopAsset && beforeTopAsset && curTopAsset !== beforeTopAsset) {
          await page.locator(".asset-item").first().click({ timeout: 2500, force: true }).catch(() => {});
          await sleep(300);
          const addToPrompt = await findFirstMatchingLocator(page, selectors.addToPromptConfirm || []);
          if (addToPrompt && (await addToPrompt.locator.isVisible().catch(() => false)) && (await addToPrompt.locator.isEnabled().catch(() => false))) {
            await safeClickIfVisible(addToPrompt.locator, 2500);
            await sleep(500);
          }
          break;
        }
        await sleep(300);
      }
      await dismissOverlayIfOpen();
      await sleep(runOpts.turbo ? 250 : 500);
    }
    const attachedCount = await page.locator("flow-base-prompt-box img, flow-creative-agent-prompt-box img").count().catch(() => 0);
    console.log(`  [REF] Uploaded ${refPaths.length} ref(s) (prompt box imgs visible: ${attachedCount})`);
  }

  // 4. Snapshot existing media URLs, video cards, and failure tiles BEFORE submitting
  const isVideo = job.kind === "cutscenes";
  const expectedAspect = job.aspectRatio || "";
  const beforeFailCount = await countFailedGenerationTiles(page);
  const beforeUrls = new Set(await collectMediaUrls(page, isVideo, expectedAspect));
  const beforeVideoCards = isVideo ? new Set(await collectVideoCardThumbs(page)) : new Set();
  const projectUrlBefore = page.url();

  // 5. Fill prompt (supports both ProseMirror contenteditable and standard textarea)
  const promptHit = await findFirstMatchingLocator(page, selectors.promptInput);
  if (!promptHit) {
    return { status: "selector_fail", reason: "promptInput selector not found" };
  }
  const isContentEditable = await promptHit.locator
    .evaluate((el) => el.isContentEditable || el.getAttribute("contenteditable") === "true")
    .catch(() => false);
  await page.mouse.move(0, 0).catch(() => {});
  await promptHit.locator.click({ timeout: 5000, force: true });
  if (isContentEditable) {
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.insertText(job.prompt);
  } else {
    await promptHit.locator.fill(job.prompt);
  }
  await sleep(600);

  // 6. Click Generate (wait briefly if Flow agent is still finishing previous response stream)
  let genHit = null;
  const genDeadline = Date.now() + 25_000;
  while (Date.now() < genDeadline) {
    genHit = await findFirstMatchingLocator(page, selectors.generateButton);
    if (genHit && (await genHit.locator.isVisible().catch(() => false)) && (await genHit.locator.isEnabled().catch(() => false))) {
      break;
    }
    await sleep(600);
  }
  if (!genHit) {
    return { status: "selector_fail", reason: "generateButton selector not found" };
  }
  await page.mouse.move(0, 0).catch(() => {});
  await genHit.locator.click({ timeout: 5000, force: true });

  // 7. Wait for a genuinely NEW generated image/video while watching for anomalies
  const maxWaitMs = isVideo ? 300_000 : 150_000;
  const startWait = Date.now();
  let newMediaUrl = null;
  let approvedVideoPrompt = false;
  await sleep(runOpts.turbo && !isVideo ? 1500 : 4000);

  while (Date.now() - startWait < maxWaitMs) {
    const anomaly = await detectAnomalyOnPage(page, selectors);
    if (anomaly) {
      return { status: "anomaly", anomalyKind: anomaly.kind, reason: `${anomaly.kind} detected during generation (${anomaly.selector})` };
    }
    const curFailCount = await countFailedGenerationTiles(page);
    if (curFailCount > beforeFailCount) {
      throw new Error(`Flow displayed generation failure tile (ล้มเหลว / Failed) for ${job.id}`);
    }
    if (isVideo && !approvedVideoPrompt && Array.isArray(selectors.videoApproveButton)) {
      for (const sel of selectors.videoApproveButton) {
        const loc = page.locator(sel).first();
        if ((await loc.count().catch(() => 0)) > 0 && (await loc.isVisible().catch(() => false)) && (await loc.isEnabled().catch(() => false))) {
          await loc.click({ timeout: 3000, force: true }).catch(() => {});
          approvedVideoPrompt = true;
          console.log(`  [APPROVE] Clicked Flow video confirmation (${sel})`);
          await sleep(2000);
          break;
        }
      }
      if (approvedVideoPrompt) continue;
    }
    if (isVideo) {
      // NEVER trust stray re-mounted <video> tags from older turns; wait for a genuinely NEW video card thumbnail!
      const elapsedMs = Date.now() - startWait;
      const currentCards = await collectVideoCardThumbs(page);
      const freshCards = currentCards.filter((u) => !beforeVideoCards.has(u));
      if (freshCards.length > 0 && elapsedMs >= 12_000) {
        const targetThumb = freshCards[freshCards.length - 1];
        const clickedExact = await page.evaluate((thumbUrl) => {
          const cards = document.querySelectorAll(".video-container.clickable");
          for (const card of cards) {
            const img = card.querySelector("img.video-thumbnail");
            const src = img?.currentSrc || img?.src || "";
            if (src === thumbUrl) {
              card.click();
              return true;
            }
          }
          return false;
        }, targetThumb).catch(() => false);
        if (!clickedExact) {
          await page.locator(".video-container.clickable").last().click({ timeout: 5000, force: true }).catch(() => {});
        }
        const playerDeadline = Date.now() + 20_000;
        while (Date.now() < playerDeadline) {
          const vUrls = await collectMediaUrls(page, true);
          const freshV = vUrls.filter((u) => !beforeUrls.has(u));
          if (freshV.length > 0) {
            newMediaUrl = freshV[freshV.length - 1];
            break;
          }
          await sleep(500);
        }
        if (newMediaUrl) break;
      }
    } else {
      const currentUrls = await collectMediaUrls(page, false, expectedAspect);
      const fresh = currentUrls.filter((u) => !beforeUrls.has(u));
      if (fresh.length > 0) {
        await sleep(runOpts.turbo ? 800 : (runOpts.fast ? 1500 : 2500));
        const settledUrls = await collectMediaUrls(page, false, expectedAspect);
        const settledFresh = settledUrls.filter((u) => !beforeUrls.has(u));
        newMediaUrl = settledFresh[0] || fresh[0];
        break;
      }
    }
    await sleep(runOpts.turbo && !isVideo ? 1000 : 2500);
  }

  if (!newMediaUrl) {
    throw new Error(`Timed out waiting for new ${isVideo ? "video" : "image"} generation (${Math.round(maxWaitMs / 1000)}s)`);
  }

  // 8. Save directly into assets/raw_flow/... and enforce MD5 duplicate guard
  const absOut = path.resolve(baseDir, job.output);
  const saved = await saveGeneratedMediaToTarget(page, selectors, job, absOut, newMediaUrl);
  const dupOf = findDuplicateByMd5(absOut);
  if (dupOf) {
    throw new Error(`Duplicate media captured for ${job.id} (identical MD5 to ${dupOf})`);
  }
  if (isVideo && page.url() !== projectUrlBefore) {
    await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
    await sleep(2500);
  }
  return { status: "done", output: absOut, ...saved };
}

export function cleanDirectPrompt(rawPrompt, isVideo = false, styleMode = "") {
  let p = String(rawPrompt || "").trim();
  if (!isVideo) {
    p = p.replace(/^Generate\s+\d+\s+images?\s+in\s+(?:16:9|9:16|1:1)[^:]*:\s*/i, "");
    const normalizedStyle = String(styleMode || "").trim().toLowerCase();
    const isPhotorealistic =
      normalizedStyle === "photorealistic-cinema" ||
      /\b(?:photorealistic|live[- ]action|35mm\s+(?:feature\s+)?film\s+still|arri\s+alexa|anamorphic\s+cinema|real\s+human\s+actors|cinema(?:tic)?\s+photography|wardrobe\s+photograph|casting\s+photograph|location\s+photograph)\b/i.test(p);
    const isNonAnime =
      isPhotorealistic ||
      /\b(?:not\s+anime|non-anime|no\s+anime|mural\s+painting|oil\s+painting|gouache|watercolor|woodblock|photorealistic|painterly)\b/i.test(p);
    const isTurnaround = /\b(?:turnaround|character\s+sheet|reference\s+sheet|casting\s+sheet|wardrobe\s+sheet|4-view|four-view|three-view)\b/i.test(p);
    if (!isNonAnime) {
      p = p.replace(/\b2D\s+comic\s+anime\s+style\b/gi, "2D theatrical anime film style");
      p = p.replace(/\bcomic\s+ink\s+outlines\b/gi, "clean dark-brown anime ink outlines");
      p = p.replace(/\bcomic\s+anime\b/gi, "theatrical anime film");
    }
    if (!isTurnaround && !/no (?:comic|split) panels/i.test(p)) {
      const prefix = isPhotorealistic
        ? "Full-bleed edge-to-edge 35mm live-action feature film still, authentic cinematic photography, strictly no borders, no split panels, no text, no watermark, NOT illustration, NOT painting, NOT anime."
        : isNonAnime
          ? "Full-bleed edge-to-edge single continuous cinematic illustration frame, strictly no borders, no split panels, no text, no speech bubbles."
          : "Full-bleed edge-to-edge anime film frame, strictly no borders, no comic panels, no sound-effect text, no speech bubbles.";
      p = `${prefix} ${p}`;
    }
  } else {
    p = p.replace(/^Generate\s+\d+\s+(?:vertical\s+9:16|widescreen\s+16:9)?\s*animated\s+video\s+clip\s+using\s+Veo\s+3\.1\s*-\s*(?:Lite|Fast)[^.]*\.\s*/i, "");
  }
  return p.trim() || String(rawPrompt || "").trim();
}

async function ensureMutedVideoSettingOn(page) {
  try {
    const gear = page.locator("button[aria-label='การตั้งค่า'], button[aria-label='Settings']").first();
    if ((await gear.count()) === 0 || !(await gear.isVisible())) return;
    await gear.click({ timeout: 3000, force: true });
    await sleep(600);
    const sw = page.locator(".cdk-overlay-container button[role='switch'][aria-label*='แสดงวิดีโอแบบปิดเสียง'], .cdk-overlay-container button[role='switch'][aria-label*='muted video' i]").first();
    if ((await sw.count()) > 0 && (await sw.isVisible())) {
      const checked = await sw.getAttribute("aria-checked");
      if (checked !== "true") {
        await sw.click({ timeout: 3000, force: true });
        await sleep(350);
        console.log("  [DIRECT-SETTINGS] Enabled 'แสดงวิดีโอแบบปิดเสียง' (Show muted videos ON)");
      }
    }
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(350);
  } catch {
    await page.keyboard.press("Escape").catch(() => {});
  }
}

async function dismissFlowWelcomeOverlays(page) {
  try {
    const startBtn = page.locator(".cdk-overlay-container button:has-text('เริ่มต้นใช้งาน'), .cdk-overlay-container button:has-text('Get started')").first();
    if ((await startBtn.count().catch(() => 0)) > 0 && (await startBtn.isVisible().catch(() => false))) {
      await startBtn.click({ timeout: 3000, force: true }).catch(() => {});
      await sleep(500);
    }
    const skipBtn = page.locator("button.walkthrough-action-button:has-text('ข้าม'), button.walkthrough-action-button:has-text('Skip')").first();
    if ((await skipBtn.count().catch(() => 0)) > 0 && (await skipBtn.isVisible().catch(() => false))) {
      await skipBtn.click({ timeout: 3000, force: true }).catch(() => {});
      await sleep(400);
    }
  } catch {
    // Ignore optional welcome/tour dismissal errors
  }
}

async function ensureDirectCommand(page, slashCmd = "/image") {
  await dismissFlowWelcomeOverlays(page);
  const trig = page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").first();
  const trigVis = (await trig.count().catch(() => 0)) > 0;
  if (trigVis) {
    const trigTxt = (await trig.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    const hasEmptyChip = (await page.locator("button.empty-chip:visible").count().catch(() => 0)) > 0;
    const chipTxt = await page.evaluate(() => {
      const rem = document.querySelector("button.direct-command-chip-remove, button[aria-label='นำคำสั่งออก'], button[aria-label*='Remove command' i]");
      return (rem?.parentElement?.innerText || "").replace(/\s+/g, " ").trim();
    }).catch(() => "");
    const alreadyActive =
      slashCmd === "/image"
        ? !hasEmptyChip && (/รูปภาพ|Image/i.test(chipTxt) || /Nano Banana|Imagen/i.test(trigTxt))
        : slashCmd === "/animate"
          ? hasEmptyChip || /ภาพเคลื่อนไหว|Animate/i.test(chipTxt)
          : !hasEmptyChip && (/วิดีโอ|Video/i.test(chipTxt) || /Veo|Omni/i.test(trigTxt));
    if (alreadyActive) return true;
  }

  const editor = page.locator("flow-rich-text-editor.prompt-input .ProseMirror, div[contenteditable='true'][role='textbox']").first();
  if ((await editor.count().catch(() => 0)) === 0) return false;
  await page.mouse.move(0, 0).catch(() => {});
  await editor.click({ timeout: 4000, force: true });
  await page.keyboard.press("Control+A").catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  await sleep(150);
  await page.keyboard.type("/");

  const optWaitEnd = Date.now() + 3500;
  while (Date.now() < optWaitEnd) {
    if ((await page.locator("button.direct-command-option").count().catch(() => 0)) > 0) break;
    await sleep(150);
  }
  const cmdBtn = page.locator(`button.direct-command-option:has-text("${slashCmd}")`).first();
  if ((await cmdBtn.count().catch(() => 0)) > 0) {
    await cmdBtn.click({ timeout: 3000, force: true });
    const trigEnd = Date.now() + 5000;
    while (Date.now() < trigEnd) {
      if ((await page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").count().catch(() => 0)) > 0) {
        break;
      }
      await sleep(200);
    }
    await sleep(400);
    console.log(`  [DIRECT-MODE] Activated slash command ${slashCmd}`);
  } else {
    await page.keyboard.press("Escape").catch(() => {});
    await page.keyboard.press("Backspace").catch(() => {});
  }
  return (await page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").count().catch(() => 0)) > 0;
}

async function ensureAgentModeOff(page, defaultSlashCmd = "/image") {
  await dismissFlowWelcomeOverlays(page);
  // New Flow UI (2026): Fresh projects land on /project/<id>/chat/new (Agent Chat where settings-trigger-button is hidden).
  // Switch directly to the project's All-Media Direct Grid (/project/<id>) first.
  const m = String(page.url() || "").match(/^(https:\/\/flow\.google\.com\/project\/[a-f0-9-]+)\/(?:chat|tools|trash)/i);
  if (m) {
    const projectUrl = m[1];
    const pathname = new URL(projectUrl).pathname;
    const mediaLink = page.locator(`a[href="${pathname}"]`).first();
    if ((await mediaLink.count().catch(() => 0)) > 0 && (await mediaLink.isVisible().catch(() => false))) {
      await mediaLink.click({ timeout: 4000, force: true });
    } else {
      await page.goto(projectUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    }
    const waitEnd = Date.now() + 15_000;
    while (Date.now() < waitEnd) {
      const trigVis = await page
        .locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible")
        .count()
        .catch(() => 0);
      if (trigVis > 0) break;
      await sleep(300);
    }
    await sleep(500);
    await dismissFlowWelcomeOverlays(page);
    console.log(`  [DIRECT-MODE] Switched from Flow Chat to All-Media Direct Grid: ${page.url()}`);
  }

  const agentBtn = page.locator("button[aria-label='Agent จาก Flow'], button[aria-label*='Flow Agent']").first();
  if ((await agentBtn.count()) > 0 && (await agentBtn.isVisible().catch(() => false))) {
    const pressed = (await agentBtn.getAttribute("aria-pressed")) || (await agentBtn.getAttribute("aria-checked")) || "";
    const txt = (await agentBtn.innerText().catch(() => "")).trim();
    if (pressed === "true" || (pressed !== "false" && !txt.includes("spark_off"))) {
      await agentBtn.click({ timeout: 3000, force: true });
      await sleep(600);
      console.log("  [DIRECT-MODE] Turned Flow Agent OFF (Direct Mode active)");
    }
  }

  if ((await page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").count().catch(() => 0)) === 0) {
    await ensureDirectCommand(page, defaultSlashCmd);
  }
}

async function selectOmniDuration(page, wantSec) {
  const secRe = new RegExp(`^${wantSec}\\s*(?:วินาที|s|sec)\\b`, "i");
  const radios = page.locator(".cdk-overlay-container button[role='radio']");
  const rc = await radios.count().catch(() => 0);
  for (let i = 0; i < rc; i++) {
    const b = radios.nth(i);
    const t = (await b.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    if (secRe.test(t) && (await b.isVisible().catch(() => false))) {
      if ((await b.getAttribute("aria-checked")) !== "true") {
        await b.click({ timeout: 3000, force: true });
        await sleep(300);
      }
      return true;
    }
  }
  const durTriggers = page.locator(
    ".cdk-overlay-container button[aria-label*='ความยาว' i], .cdk-overlay-container button[aria-label*='duration' i], .cdk-overlay-container button:has-text('วินาที')"
  );
  const dtc = await durTriggers.count().catch(() => 0);
  for (let i = 0; i < dtc; i++) {
    const trig = durTriggers.nth(i);
    if (!(await trig.isVisible().catch(() => false))) continue;
    const cur = (await trig.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    if (secRe.test(cur)) return true;
    await trig.click({ timeout: 3000, force: true }).catch(() => {});
    await sleep(350);
    const opts = page.locator(".cdk-overlay-container [role='menuitem'], .cdk-overlay-container [role='option'], .cdk-overlay-container button.mat-mdc-menu-item");
    const oc = await opts.count().catch(() => 0);
    for (let j = 0; j < oc; j++) {
      const o = opts.nth(j);
      const ot = (await o.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      if (secRe.test(ot) && (await o.isVisible().catch(() => false))) {
        await o.click({ timeout: 3000, force: true });
        await sleep(300);
        return true;
      }
    }
  }
  const slider = page.locator(".cdk-overlay-container input[type='range']").first();
  if ((await slider.count().catch(() => 0)) > 0 && (await slider.isVisible().catch(() => false))) {
    await slider.evaluate((el, val) => {
      el.value = String(val);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, wantSec);
    await sleep(300);
    return true;
  }
  return false;
}

async function configureDirectUi(page, job, uiState) {
  const isVideo = job.kind === "cutscenes";
  const aspect = job.aspectRatio || "16:9";
  const tier = isVideo ? (job.tier || "standard") : "nano";
  const subMode = isVideo ? (job.mode === "ingredients_to_video" ? "ingredients" : "frames") : "image";
  const wantSec = isVideo && tier === "omni_flash"
    ? Math.max(3, Math.min(15, Math.round(Number(job.durationSec ?? job.duration ?? 8))))
    : 0;
  const sig = `${isVideo ? "vid" : "img"}|${subMode}|${aspect}|${tier}${wantSec ? `|${wantSec}s` : ""}`;
  const slashCmd = isVideo ? (subMode === "ingredients" ? "/video" : "/animate") : "/image";
  const stillDirect = (await page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").count().catch(() => 0)) > 0;
  if (!stillDirect) uiState.sig = "";
  if (uiState.sig === sig) return;

  await ensureDirectCommand(page, slashCmd);
  let trig = page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").first();
  if ((await trig.count()) === 0) {
    await ensureAgentModeOff(page, slashCmd);
    trig = page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").first();
  }
  if ((await trig.count()) === 0) {
    throw new Error(`Direct Mode visible settings-trigger-button not found on ${page.url()} (is Flow on /project/<id> All-Media Grid?)`);
  }
  await page.mouse.move(0, 0).catch(() => {});
  await trig.click({ timeout: 4000, force: true });
  await sleep(550);

  const clickRadioText = async (exactOrPattern, exact = false) => {
    const btns = page.locator(".cdk-overlay-container button[role='radio']");
    const n = await btns.count();
    for (let i = 0; i < n; i++) {
      const b = btns.nth(i);
      const t = (await b.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      const matched = exact ? t === exactOrPattern : exactOrPattern.test(t);
      if (matched && (await b.isVisible().catch(() => false))) {
        const checked = await b.getAttribute("aria-checked");
        if (checked !== "true") {
          await b.click({ timeout: 3000, force: true });
          await sleep(300);
        }
        return true;
      }
    }
    return false;
  };

  if (isVideo) {
    await clickRadioText(/วิดีโอ|Video/i);
    await sleep(350);
    await clickRadioText(subMode === "ingredients" ? /องค์ประกอบ|Ingredients/i : /เฟรม|Frames/i);
    await clickRadioText(aspect === "9:16" ? /9:16/ : /16:9/);

    // Select Veo 3.1 - Lite (standard), Veo 3.1 - Fast (hero), or Omni 1.2 Flash (omni_flash)
    const modelBtn = page.locator(".cdk-overlay-container button[aria-label='เลือกกลุ่มผลิตภัณฑ์โมเดล'], .cdk-overlay-container button[aria-label*='Model' i]").first();
    if ((await modelBtn.count()) > 0 && (await modelBtn.isVisible().catch(() => false))) {
      const wantModel =
        tier === "omni_flash"
          ? /Omni\s*1\.2\s*[-]?\s*Flash/i
          : tier === "hero"
            ? /Veo 3\.1\s*-\s*Fast/i
            : /Veo 3\.1\s*-\s*Lite/i;
      const curModel = (await modelBtn.innerText().catch(() => "")).trim();
      if (!wantModel.test(curModel)) {
        await modelBtn.click({ timeout: 3000, force: true });
        await sleep(450);
        const menuItems = page.locator(".cdk-overlay-container [role='menuitem'], .cdk-overlay-container [role='option'], .cdk-overlay-container button.mat-mdc-menu-item");
        const mc = await menuItems.count();
        for (let i = 0; i < mc; i++) {
          const mi = menuItems.nth(i);
          const mt = (await mi.innerText().catch(() => "")).trim();
          if (wantModel.test(mt) && (await mi.isVisible().catch(() => false))) {
            await mi.click({ timeout: 3000, force: true });
            await sleep(450);
            break;
          }
        }
      }
    }

    if (tier === "omni_flash") {
      await clickRadioText(/720p/i);
      const okDur = await selectOmniDuration(page, wantSec);
      if (!okDur) {
        throw new Error(`Failed to set Omni 1.2 Flash duration to ${wantSec}s (refusing to risk wrong credit spend)`);
      }
      console.log(`  [DIRECT-UI] Omni 1.2 Flash 720p duration=${wantSec}s (est. ${estimateVideoJobCredits(job)} credits)`);
    }

    const okX1 = await clickRadioText("x1", true);
    if (!okX1) throw new Error("Failed to select x1 output count for Video (refusing to risk 2x credits)");
  } else {
    await clickRadioText(/รูปภาพ|Image/i);
    await sleep(350);

    // Aspect ratio dropdown on Image tab
    const arBtn = page.locator(".cdk-overlay-container button[aria-label^='สัดส่วนภาพ:'], .cdk-overlay-container button.aspect-ratio-menu-trigger").first();
    if ((await arBtn.count()) > 0 && (await arBtn.isVisible().catch(() => false))) {
      const curAr = ((await arBtn.getAttribute("aria-label")) || (await arBtn.innerText().catch(() => ""))).trim();
      if (!curAr.includes(aspect)) {
        await arBtn.click({ timeout: 3000, force: true });
        await sleep(400);
        const arItems = page.locator(".cdk-overlay-container [role='menuitem'], .cdk-overlay-container [role='option'], .cdk-overlay-container button.mat-mdc-menu-item");
        const ac = await arItems.count();
        for (let i = 0; i < ac; i++) {
          const ai = arItems.nth(i);
          const at = (await ai.innerText().catch(() => "")).trim();
          if (at.includes(aspect) && (await ai.isVisible().catch(() => false))) {
            await ai.click({ timeout: 3000, force: true });
            await sleep(350);
            break;
          }
        }
      }
    }

    // Ensure Nano Banana 3 (0 credits)
    const modelBtn = page.locator(".cdk-overlay-container button[aria-label='เลือกกลุ่มผลิตภัณฑ์โมเดล'], .cdk-overlay-container button[aria-label*='Model' i]").first();
    if ((await modelBtn.count()) > 0 && (await modelBtn.isVisible().catch(() => false))) {
      const curModel = (await modelBtn.innerText().catch(() => "")).trim();
      if (!/Nano Banana/i.test(curModel)) {
        await modelBtn.click({ timeout: 3000, force: true });
        await sleep(400);
        const menuItems = page.locator(".cdk-overlay-container [role='menuitem'], .cdk-overlay-container [role='option'], .cdk-overlay-container button.mat-mdc-menu-item");
        const mc = await menuItems.count();
        for (let i = 0; i < mc; i++) {
          const mi = menuItems.nth(i);
          const mt = (await mi.innerText().catch(() => "")).trim();
          if (/Nano Banana 3/i.test(mt) && (await mi.isVisible().catch(() => false))) {
            await mi.click({ timeout: 3000, force: true });
            await sleep(350);
            break;
          }
        }
      }
    }

    await clickRadioText("ต่ำ", true);
    await clickRadioText("x1", true);
  }

  await page.keyboard.press("Escape").catch(() => {});
  await sleep(350);
  uiState.sig = sig;
  console.log(`  [DIRECT-UI] Configured ${sig} (x1, fast-mode)`);
}

const PROMPT_CHIP_SELECTOR = "flow-base-prompt-box img, flow-prompt-box img, flow-ingredient-bar img";

async function countLoadedPromptChips(page) {
  return await page.evaluate(() => {
    const imgs = [...document.querySelectorAll("flow-base-prompt-box img, flow-prompt-box img, flow-ingredient-bar img")];
    const loadedImgs = imgs.filter((img) => {
      const r = img.getBoundingClientRect();
      return img.complete && (img.naturalWidth || 0) >= 16 && r.width >= 16 && r.height >= 16;
    }).length;
    const hasSpinner = document.querySelectorAll(
      "flow-base-prompt-box mat-progress-spinner, flow-base-prompt-box [role='progressbar'], flow-prompt-box mat-progress-spinner, flow-ingredient-bar mat-progress-spinner"
    ).length > 0;
    return { totalImgs: imgs.length, loadedImgs, hasSpinner };
  }).catch(() => ({ totalImgs: 0, loadedImgs: 0, hasSpinner: false }));
}

async function clearPromptRefsIfAny(page) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const st = await countLoadedPromptChips(page);
    if (st.totalImgs === 0) return;
    const clearBtn = page.locator(
      "flow-base-prompt-box button[aria-label='ล้างพรอมต์'], flow-base-prompt-box button[aria-label*='Clear' i], flow-base-prompt-box button:not(.direct-command-chip-remove):not([aria-label='นำคำสั่งออก']):not([aria-label*='Remove command' i]):has(mat-icon:text-is('close'))"
    ).first();
    if ((await clearBtn.count().catch(() => 0)) > 0 && (await clearBtn.isVisible().catch(() => false))) {
      await clearBtn.click({ timeout: 3000, force: true }).catch(() => {});
      await sleep(350);
    } else {
      const chipRemove = page.locator("flow-base-prompt-box button.chip-container, flow-ingredient-bar button.chip-container").first();
      if ((await chipRemove.count().catch(() => 0)) > 0 && (await chipRemove.isVisible().catch(() => false))) {
        await chipRemove.click({ timeout: 2500, force: true }).catch(() => {});
        await sleep(300);
      } else {
        break;
      }
    }
  }
}

async function waitForPreviewAndClickAddToPrompt(page, selectors, beforeLoaded) {
  // First check if clicking the asset-item ALREADY auto-attached the chip
  await sleep(450);
  const quickSt = await countLoadedPromptChips(page);
  if (quickSt.loadedImgs > beforeLoaded && !quickSt.hasSpinner) return true;

  // Otherwise wait for right-side preview image to finish loading AND 'เพิ่มไปยังพรอมต์' to be enabled
  const previewEnd = Date.now() + 8_000;
  while (Date.now() < previewEnd) {
    const previewReady = await page.evaluate(() => {
      const prev = document.querySelector(".cdk-overlay-container img.detail-preview-image");
      return Boolean(prev && prev.complete && (prev.naturalWidth || 0) >= 32);
    }).catch(() => false);
    const addBtn = await findFirstMatchingLocator(page, selectors.addToPromptConfirm || []);
    if (previewReady && addBtn && (await addBtn.locator.isVisible().catch(() => false)) && (await addBtn.locator.isEnabled().catch(() => false))) {
      await addBtn.locator.click({ timeout: 3000, force: true }).catch(() => {});
      return true;
    }
    await sleep(250);
  }
  const addBtnFallback = await findFirstMatchingLocator(page, selectors.addToPromptConfirm || []);
  if (addBtnFallback && (await addBtnFallback.locator.isVisible().catch(() => false)) && (await addBtnFallback.locator.isEnabled().catch(() => false))) {
    await addBtnFallback.locator.click({ timeout: 3000, force: true }).catch(() => {});
    return true;
  }
  return false;
}

async function findMatchingAssetItemIndex(page, fullStem) {
  return await page.evaluate((stem) => {
    const items = [...document.querySelectorAll(".cdk-overlay-container button.asset-item, .cdk-overlay-container .asset-item")];
    const exactMatches = [];
    const prefixMatches = [];
    for (let i = 0; i < items.length; i++) {
      const img = items[i].querySelector("img");
      const ready = !img || (img.complete && (img.naturalWidth || 0) >= 16);
      if (!ready) continue;
      const rawText = (items[i].innerText || "").trim();
      const firstLine = (rawText.split(/\r?\n/)[0] || rawText).replace(/\s+/g, " ").trim().toLowerCase();
      const noExt = firstLine.replace(/\.(png|jpe?g|webp|mp4|mov)$/i, "");
      if (noExt === stem || firstLine === stem || firstLine.startsWith(`${stem}.`)) {
        exactMatches.push(i);
        continue;
      }
      if (firstLine.endsWith("...") || firstLine.endsWith("…")) {
        const vis = firstLine.replace(/(\.{3}|…)+$/, "").trim();
        if (vis.length >= 8 && stem.startsWith(vis)) {
          prefixMatches.push({ idx: i, len: vis.length });
        }
      }
    }
    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length > 1) return exactMatches[0];
    if (prefixMatches.length === 1) return prefixMatches[0].idx;
    if (prefixMatches.length > 1) {
      prefixMatches.sort((a, b) => b.len - a.len);
      // Only accept truncated match if strictly longer than second-best (avoid child/adult prefix collision!)
      if (prefixMatches[0].len > prefixMatches[1].len) return prefixMatches[0].idx;
      return -1;
    }
    return -1;
  }, fullStem).catch(() => -1);
}

async function attachRefsInDirectMode(page, selectors, refPaths, opts = {}) {
  await clearPromptRefsIfAny(page);
  if (!refPaths || refPaths.length === 0) return;
  const isFramesVideo = Boolean(opts.isFramesVideo);
  const pathsToAttach = isFramesVideo ? [refPaths[0]] : refPaths;

  async function dismissOverlay() {
    for (let k = 0; k < 3; k++) {
      const hasPicker = await page.locator(".cdk-overlay-container button.asset-item, .cdk-overlay-container button.sidebar-upload-btn, .cdk-overlay-backdrop-showing").count().catch(() => 0);
      if (!hasPicker) break;
      const consent = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
      if (consent && (await safeClickIfVisible(consent.locator, 1800))) {
        await sleep(1000);
        continue;
      }
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(250);
    }
  }
  await dismissOverlay();

  for (let idx = 0; idx < pathsToAttach.length; idx++) {
    const targetFile = pathsToAttach[idx];
    const fileStem = path.parse(targetFile).name;
    const matchPrefix = fileStem.toLowerCase();
    const beforeLoaded = (await countLoadedPromptChips(page)).loadedImgs;

    // 1. Open '+' Add-Ingredient picker (or Start Frame 'เริ่ม' chip for Frames Video)
    if (isFramesVideo) {
      const startChip = page.locator("button.empty-chip:has-text('เริ่ม'), button.empty-chip:has-text('Start')").first();
      if ((await startChip.count()) > 0 && (await startChip.isVisible().catch(() => false))) {
        await page.mouse.move(0, 0).catch(() => {});
        await startChip.click({ timeout: 5000, force: true });
      } else {
        const addBtn = page.locator("flow-add-menu button.add-menu-trigger, button[aria-label='เพิ่มองค์ประกอบลงในช่องพรอมต์']").first();
        if ((await addBtn.count()) === 0) throw new Error("Start frame button ('เริ่ม') and '+' add button not found");
        await page.mouse.move(0, 0).catch(() => {});
        await addBtn.click({ timeout: 5000, force: true });
      }
    } else {
      const addBtn = page.locator("flow-add-menu button.add-menu-trigger, button[aria-label='เพิ่มองค์ประกอบลงในช่องพรอมต์']").first();
      if ((await addBtn.count()) === 0) throw new Error("'+' add-menu-trigger button not found in Direct Mode");
      await page.mouse.move(0, 0).catch(() => {});
      await addBtn.click({ timeout: 5000, force: true });
    }

    // Wait up to 4s for picker overlay to open
    const pickerOpenEnd = Date.now() + 4000;
    while (Date.now() < pickerOpenEnd) {
      const openCount = await page.locator(".cdk-overlay-container button.sidebar-upload-btn, .cdk-overlay-container button.asset-item, .cdk-overlay-container input.search-input").count().catch(() => 0);
      if (openCount > 0) break;
      await sleep(150);
    }
    await sleep(200);

    // 2. Fast Reuse-by-Filename inside the same Flow project (works for BOTH Image refs AND Video StartFrame!)
    let reusedExisting = false;
    if (!isFramesVideo) {
      const uploadsTab = page.locator(".cdk-overlay-container mat-list-item:has-text('การอัปโหลด'), .cdk-overlay-container mat-list-item:has-text('Uploads')").first();
      if ((await uploadsTab.count().catch(() => 0)) > 0 && (await uploadsTab.isVisible().catch(() => false))) {
        await uploadsTab.click({ timeout: 2500, force: true }).catch(() => {});
        await sleep(300);
      }
    }
    let matchIdx = await findMatchingAssetItemIndex(page, matchPrefix);
    if (matchIdx < 0) {
      const searchInput = page.locator(".cdk-overlay-container input.search-input").first();
      if ((await searchInput.count().catch(() => 0)) > 0 && (await searchInput.isVisible().catch(() => false))) {
        await searchInput.fill(matchPrefix).catch(() => {});
        await sleep(450);
        matchIdx = await findMatchingAssetItemIndex(page, matchPrefix);
      }
    }
    if (matchIdx >= 0) {
      await page.locator(".cdk-overlay-container button.asset-item, .cdk-overlay-container .asset-item").nth(matchIdx).click({ timeout: 3000, force: true }).catch(() => {});
      await waitForPreviewAndClickAddToPrompt(page, selectors, beforeLoaded);
      reusedExisting = true;
    }

    // 3. First-time upload in this project (wait properly for upload + preview + prompt chip!)
    if (!reusedExisting) {
      const overlayFileInput = page.locator(".cdk-overlay-container input[type='file']").first();
      if ((await overlayFileInput.count().catch(() => 0)) > 0) {
        await overlayFileInput.setInputFiles([targetFile]);
      } else {
        const uploadOpt = await findFirstMatchingLocator(page, selectors.referenceUploadMenuOption || []);
        if (!uploadOpt) throw new Error("Upload media button ('อัปโหลดสื่อ') not found in picker overlay");
        const [fc] = await Promise.all([
          page.waitForEvent("filechooser", { timeout: 8000 }).catch(() => null),
          uploadOpt.locator.click({ timeout: 4000, force: true })
        ]);
        if (!fc) throw new Error("File chooser did not trigger when clicking 'อัปโหลดสื่อ'");
        await fc.setFiles([targetFile]);
      }

      // Wait up to 25s for upload to finish (NEVER break early at 1.2s!)
      const uploadDeadline = Date.now() + 25_000;
      let clickedUploaded = false;
      while (Date.now() < uploadDeadline) {
        const consent = await findFirstMatchingLocator(page, selectors.uploadConsentConfirm || []);
        if (consent && (await safeClickIfVisible(consent.locator, 1500))) {
          await sleep(1000);
          continue;
        }
        const curSt = await countLoadedPromptChips(page);
        if (curSt.loadedImgs > beforeLoaded && !curSt.hasSpinner) {
          clickedUploaded = true;
          break;
        }
        const mIdx = await findMatchingAssetItemIndex(page, matchPrefix);
        if (mIdx >= 0) {
          await page.locator(".cdk-overlay-container button.asset-item, .cdk-overlay-container .asset-item").nth(mIdx).click({ timeout: 3000, force: true }).catch(() => {});
          await waitForPreviewAndClickAddToPrompt(page, selectors, beforeLoaded);
          clickedUploaded = true;
          break;
        }
        await sleep(350);
      }
      if (clickedUploaded && opts.uploadedInProject) {
        opts.uploadedInProject.add(fileStem);
      }
    }

    // 4. HARD WAIT for the thumbnail chip to ACTUALLY finish loading inside flow-base-prompt-box!
    const chipDeadline = Date.now() + 15_000;
    let retriedAddBtn = false;
    while (Date.now() < chipDeadline) {
      const curSt = await countLoadedPromptChips(page);
      if (curSt.loadedImgs > beforeLoaded && !curSt.hasSpinner) break;
      if (!retriedAddBtn && chipDeadline - Date.now() < 12_000) {
        const stillAddBtn = await findFirstMatchingLocator(page, selectors.addToPromptConfirm || []);
        if (stillAddBtn && (await stillAddBtn.locator.isVisible().catch(() => false)) && (await stillAddBtn.locator.isEnabled().catch(() => false))) {
          await stillAddBtn.locator.click({ timeout: 2500, force: true }).catch(() => {});
          retriedAddBtn = true;
        }
      }
      await sleep(300);
    }
    await dismissOverlay();
    await sleep(200);
  }

  // 5. HARD ASSERTION — NEVER click Generate with missing or half-loaded character references!
  const finalSt = await countLoadedPromptChips(page);
  console.log(`  [DIRECT-REF] Verified ${finalSt.loadedImgs}/${pathsToAttach.length} loaded ref chip(s) in prompt box${isFramesVideo ? " [StartFrame]" : ""}`);
  if (finalSt.loadedImgs < pathsToAttach.length || finalSt.hasSpinner) {
    await clearPromptRefsIfAny(page);
    throw new Error(
      `Ref attachment FAILED (loaded ${finalSt.loadedImgs}/${pathsToAttach.length}, spinner=${finalSt.hasSpinner}) — refusing to generate un-referenced image!`
    );
  }
}

function getPartGroup(job) {
  const m = String(job?.id || "").match(/^(p\d+|sh)/i);
  return m ? m[1].toLowerCase() : "default";
}

const NEW_PROJECT_SELECTORS = [
  "button.projects-grid-new-project-button",
  "button:has-text('โปรเจ็กต์ใหม่')",
  "button:has-text('โปรเจกต์ใหม่')",
  "button:has-text('สร้างโปรเจ็กต์ใหม่')",
  "button:has-text('สร้างโปรเจกต์ใหม่')",
  "button:has-text('New project')",
  "button:has-text('Create project')",
  "button[aria-label*='โปรเจ็กต์ใหม่']",
  "button[aria-label*='โปรเจกต์ใหม่']",
  "button[aria-label*='New project' i]",
  "a:has-text('โปรเจ็กต์ใหม่')",
  "a:has-text('โปรเจกต์ใหม่')",
  "a:has-text('New project')"
];

async function createNewFlowProject(page) {
  console.log("\n[NEW-PROJECT] Navigating to Flow Home to create a fresh project...");
  const homeBtn = page.locator("a[aria-label='ไปที่หน้าแรก'], a[aria-label='Go to home' i], button[aria-label='หน้าแรก'], button[aria-label='Home']").first();
  if ((await homeBtn.count().catch(() => 0)) > 0 && (await homeBtn.isVisible().catch(() => false))) {
    await homeBtn.click({ timeout: 5000, force: true }).catch(() => {});
  } else {
    await page.goto("https://flow.google.com/", { waitUntil: "domcontentloaded", timeout: 45_000 });
  }

  const switchToProjectsTab = async () => {
    const projTab = page.locator(
      "button[role='tab']:has-text('โปรเจ็กต์'), button[role='tab']:has-text('โปรเจกต์'), button[role='tab']:has-text('Projects'), button.home-tab-pill:has-text('โปรเจ็กต์'), button.home-tab-pill:has-text('Projects')"
    ).first();
    if ((await projTab.count().catch(() => 0)) > 0 && (await projTab.isVisible().catch(() => false))) {
      const sel = (await projTab.getAttribute("aria-selected").catch(() => "")) || "";
      if (sel !== "true") {
        await projTab.click({ timeout: 4000, force: true }).catch(() => {});
        await sleep(900);
      }
    }
  };

  // Wait for home page (URL no longer /project/) or New Project button
  const homeEnd = Date.now() + 25_000;
  let newProjBtn = null;
  while (Date.now() < homeEnd) {
    if (!/\/project\/[a-f0-9-]+/i.test(page.url())) {
      await switchToProjectsTab();
      for (const sel of NEW_PROJECT_SELECTORS) {
        const loc = page.locator(sel).first();
        if ((await loc.count().catch(() => 0)) > 0 && (await loc.isVisible().catch(() => false))) {
          newProjBtn = loc;
          break;
        }
      }
      if (newProjBtn) break;
    }
    await sleep(400);
  }

  if (!newProjBtn) {
    // Fallback: explicit goto root and poll for lazy-hydrated New Project button
    await page.goto("https://flow.google.com/", { waitUntil: "domcontentloaded", timeout: 45_000 });
    const fallbackEnd = Date.now() + 15_000;
    while (Date.now() < fallbackEnd && !newProjBtn) {
      await switchToProjectsTab();
      for (const sel of NEW_PROJECT_SELECTORS) {
        const loc = page.locator(sel).first();
        if ((await loc.count().catch(() => 0)) > 0 && (await loc.isVisible().catch(() => false))) {
          newProjBtn = loc;
          break;
        }
      }
      if (!newProjBtn) await sleep(500);
    }
  }

  if (!newProjBtn) {
    const visibleBtns = await page.evaluate(() =>
      [...document.querySelectorAll("button, a")]
        .filter((el) => el.offsetParent !== null)
        .slice(0, 25)
        .map((el) => `${el.tagName}[aria=${el.getAttribute("aria-label") || ""}]:${(el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)}`)
    ).catch(() => []);
    throw new Error(`Could not find 'New project' button on Flow Home (${page.url()}). Visible buttons: ${visibleBtns.join(" | ")}`);
  }

  await page.mouse.move(0, 0).catch(() => {});
  await newProjBtn.click({ timeout: 6000, force: true });

  const projEnd = Date.now() + 25_000;
  while (Date.now() < projEnd) {
    if (/flow\.google\.com\/project\/[a-f0-9-]+/i.test(page.url())) {
      const hasBox = await page.locator("flow-base-prompt-box, flow-creative-agent-prompt-box").count().catch(() => 0);
      if (hasBox > 0) break;
    }
    await sleep(400);
  }
  if (!/flow\.google\.com\/project\/[a-f0-9-]+/i.test(page.url())) {
    throw new Error(`Timed out waiting for new Flow project URL (stuck at ${page.url()})`);
  }
  await sleep(1000);
  await ensureAgentModeOff(page);
  await ensureMutedVideoSettingOn(page);
  console.log(`[NEW-PROJECT] Fresh Flow project ready: ${page.url()}`);
}

async function reloadFlowPage(page, isDirectMode = false) {
  console.log("\n[RELOAD] Pressing F5 (page.reload) to clear unusual-activity state...");
  await page.reload({ waitUntil: "domcontentloaded", timeout: 45_000 });
  const boxEnd = Date.now() + 25_000;
  while (Date.now() < boxEnd) {
    const hasBox = await page.locator("flow-base-prompt-box, flow-creative-agent-prompt-box").count().catch(() => 0);
    if (hasBox > 0) break;
    await sleep(400);
  }
  await sleep(1500);
  if (isDirectMode) {
    await ensureAgentModeOff(page);
    await ensureMutedVideoSettingOn(page);
  }
  console.log(`[RELOAD] Flow page ready after F5: ${page.url()}`);
}

async function recoverFromUnusualActivity(page, opts, tracker, context = {}) {
  const maxRetries = Math.max(0, Number(opts.anomalyMaxRetries ?? ANOMALY_MAX_RETRIES));
  const action = opts.anomalyAction || "escalate"; // "reload" | "new-project" | "escalate"
  const waitMinMs = Math.max(5_000, Number(opts.anomalyWaitMinSec ?? (ANOMALY_WAIT_MIN_MS / 1000)) * 1000);
  const waitMaxMs = Math.max(waitMinMs + 5_000, Number(opts.anomalyWaitMaxSec ?? (ANOMALY_WAIT_MAX_MS / 1000)) * 1000);

  tracker.strikes = (tracker.strikes || 0) + 1;
  if (tracker.strikes > maxRetries) {
    console.error(
      `[ANOMALY-RECOVERY] Hit UNUSUAL_ACTIVITY ${tracker.strikes} time(s) in a row (limit ${maxRetries}) -> escalating to HARD PAUSE.`
    );
    return { recovered: false, strikes: tracker.strikes };
  }

  const useNewProject =
    action === "new-project" || (action === "escalate" && tracker.strikes >= 2);
  const actionLabel = useNewProject ? "NEW PROJECT" : "F5 RELOAD";

  console.warn(
    `\n[ANOMALY-RECOVERY ${tracker.strikes}/${maxRetries}] ${context.label || "Flow"}: Unusual activity detected -> running ${actionLabel}...`
  );

  if (useNewProject) {
    await createNewFlowProject(page);
    if (context.uploadedInProject) context.uploadedInProject.clear();
  } else {
    await reloadFlowPage(page, Boolean(context.isDirectMode));
  }

  if (context.uiState) context.uiState.sig = "";
  if (context.seenApiUrls) context.seenApiUrls.clear();

  // Progressive backoff: 1st strike = 1x wait, 2nd strike = 2x wait, etc.
  const waitMs = Math.round(randomInt(waitMinMs, waitMaxMs) * tracker.strikes);
  console.warn(
    `[ANOMALY-RECOVERY ${tracker.strikes}/${maxRetries}] Cooling down ${(waitMs / 1000).toFixed(0)}s after ${actionLabel} before retrying...`
  );
  await sleep(waitMs);
  return { recovered: true, strikes: tracker.strikes, action: actionLabel };
}

function safeDecodeForm(str) {
  const plusFixed = String(str || "").replace(/\+/g, " ");
  return plusFixed.replace(/%[0-9A-Fa-f]{2}/g, (m) => {
    try {
      return decodeURIComponent(m);
    } catch {
      return m;
    }
  });
}

const MATCH_STOPWORDS = new Set([
  "thai", "anime", "comic", "style", "with", "from", "that", "this", "into",
  "warm", "text", "watermark", "motion", "camera", "light", "lighting", "cel",
  "shading", "clean", "lines", "frame", "scene", "shot", "vertical", "widescreen",
  "golden", "ayutthaya", "folklore", "cinematic", "smooth", "gentle", "subtle"
]);

function extractDistinctiveWords(promptStr) {
  const words = String(promptStr || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !MATCH_STOPWORDS.has(w));
  const seen = new Set();
  const unique = [];
  for (let i = words.length - 1; i >= 0; i--) {
    if (!seen.has(words[i])) {
      seen.add(words[i]);
      unique.push(words[i]);
    }
    if (unique.length >= 12) break;
  }
  return unique;
}

function normalizeFlowMediaUrl(u) {
  if (/^https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\/[A-Za-z0-9_-]{20,}/i.test(u)) {
    return u.split("=")[0].replace(/^https:\/\/lh3\.googleusercontent\.com\/asb\//i, "https://flow.google.com/asb/") + "=s0";
  }
  return u;
}

function isFlowMediaUrl(u) {
  if (/\/(?:a|ogw)\//i.test(u)) return false;
  return (
    /^https:\/\/flow-content\.google\/(?:image|video)\//i.test(u) ||
    /^https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\/[A-Za-z0-9_-]{20,}/i.test(u) ||
    /^https:\/\/storage\.googleapis\.com\/ai-sandbox-videofx\/video\//i.test(u)
  );
}

function extractFlowUrlsFromBatchexecute(rawText) {
  const urls = [];
  const allStrings = [];
  const pushUrl = (raw) => {
    const norm = normalizeFlowMediaUrl(raw);
    if (!urls.includes(norm)) urls.push(norm);
  };
  const walk = (node) => {
    if (typeof node === "string") {
      allStrings.push(node);
      if (isFlowMediaUrl(node)) {
        pushUrl(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node && typeof node === "object") {
      for (const v of Object.values(node)) walk(v);
    }
  };

  const cleaned = String(rawText || "").replace(/^\)\]\}'\s*/, "");
  for (const line of cleaned.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("[")) continue;
    try {
      const outer = JSON.parse(t);
      if (Array.isArray(outer)) {
        for (const row of outer) {
          if (Array.isArray(row) && row[0] === "wrb.fr" && typeof row[2] === "string") {
            try {
              walk(JSON.parse(row[2]));
            } catch {
              allStrings.push(row[2]);
            }
          }
        }
      }
    } catch {
      // ignore non-JSON chunk length lines
    }
  }

  if (urls.length === 0) {
    const unesc = cleaned
      .replace(/\\+u003d/gi, "=")
      .replace(/\\+u0026/gi, "&")
      .replace(/\\+\//g, "/")
      .replace(/\\+"/g, '"');
    const regexes = [
      /https:\/\/flow-content\.google\/(?:image|video)\/[A-Za-z0-9_-]+(?:\?[^"\\\s\],)]+)?/g,
      /https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\/[A-Za-z0-9_-]{20,}(?:=[A-Za-z0-9_-]+)?/g,
      /https:\/\/storage\.googleapis\.com\/ai-sandbox-videofx\/video\/[^"\\\s\],)]+/g
    ];
    for (const re of regexes) {
      const hits = unesc.match(re) || [];
      for (const h of hits) {
        if (isFlowMediaUrl(h)) pushUrl(h);
      }
    }
  }
  return { urls, allStrings };
}

async function runDirectPipeline(page, selectors, jobs, baseDir, state, statePath, opts) {
  let activeSpeed = opts.speed === "fast" || opts.fast ? "fast" : "normal";
  let maxImgConc = Math.max(1, Math.min(4, Number(opts.concurrency) || FLOW_SPEED_PRESETS[activeSpeed].concurrency));
  const maxVidConc = Math.max(1, Math.min(2, Number(opts.videoConcurrency) || 1));
  const maxFails = Math.max(1, Number(opts.maxFails) || MAX_CONSECUTIVE_FAILS);
  let stillMinMs = Math.max(3_000, (Number(opts.minDelaySec) || FLOW_SPEED_PRESETS[activeSpeed].minDelaySec) * 1000);
  let stillMaxMs = Math.max(stillMinMs + 2_000, (Number(opts.maxDelaySec) || FLOW_SPEED_PRESETS[activeSpeed].maxDelaySec) * 1000);
  const vidMinMs = Math.max(15_000, stillMinMs + 8_000);
  const vidMaxMs = Math.max(vidMinMs + 5_000, stillMaxMs + 10_000);
  let cooldownEvery = Math.max(5, Number(opts.cooldownEvery) || FLOW_SPEED_PRESETS[activeSpeed].cooldownEvery);
  let cooldownMinMs = Math.max(30_000, (Number(opts.cooldownMinSec) || FLOW_SPEED_PRESETS[activeSpeed].cooldownMinSec) * 1000);
  let cooldownMaxMs = Math.max(cooldownMinMs + 10_000, (Number(opts.cooldownMaxSec) || FLOW_SPEED_PRESETS[activeSpeed].cooldownMaxSec) * 1000);
  const uiState = { sig: "" };
  const inFlight = new Map(); // jobId -> { job, absOut, matchKey, matchWords, resolve, reject, resolved, submittedAt }
  const seenApiUrls = new Set();
  const uploadedInProject = new Set();

  function throttleDownToNormalIfFast() {
    if (activeSpeed !== "fast") return;
    const n = FLOW_SPEED_PRESETS.normal;
    activeSpeed = "normal";
    maxImgConc = n.concurrency;
    stillMinMs = n.minDelaySec * 1000;
    stillMaxMs = n.maxDelaySec * 1000;
    cooldownEvery = n.cooldownEvery;
    cooldownMinMs = n.cooldownMinSec * 1000;
    cooldownMaxMs = n.cooldownMaxSec * 1000;
    console.warn(
      `[SPEED-FALLBACK] Unusual activity in fast mode -> auto-throttled to NORMAL pacing (conc=${maxImgConc}, delay=${n.minDelaySec}-${n.maxDelaySec}s, cooldown=${n.cooldownMinSec}-${n.cooldownMaxSec}s every ${cooldownEvery})`
    );
  }

  console.log(
    `[DIRECT-PACING] speed=${activeSpeed} | imgConc=${maxImgConc} | vidConc=${maxVidConc} | stillDelay=${stillMinMs / 1000}-${stillMaxMs / 1000}s | vidDelay=${vidMinMs / 1000}-${vidMaxMs / 1000}s | cooldown=${cooldownMinMs / 1000}-${cooldownMaxMs / 1000}s every ${cooldownEvery} jobs | maxFails=${maxFails}`
  );

  if (!opts.newProject && !opts.projectPerPart) {
    await ensureMutedVideoSettingOn(page);
    await ensureAgentModeOff(page);
  }

function extractPerItemPairsFromZzl0ze(rawText) {
  const pairs = [];
  const cleaned = String(rawText || "").replace(/^\)\]\}'\s*/, "");
  for (const line of cleaned.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("[")) continue;
    try {
      const outer = JSON.parse(t);
      if (!Array.isArray(outer)) continue;
      for (const row of outer) {
        if (!Array.isArray(row) || row[0] !== "wrb.fr" || typeof row[2] !== "string") continue;
        let inner;
        try { inner = JSON.parse(row[2]); } catch { continue; }
        const list = Array.isArray(inner) && Array.isArray(inner[0]) ? inner[0] : inner;
        const items = Array.isArray(list) ? list[2] : null;
        if (!Array.isArray(items)) continue;
        for (const it of items) {
          const s = JSON.stringify(it);
          const rawUrls = s.match(/https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\/[A-Za-z0-9_-]{20,}(?:=[A-Za-z0-9_-]+)?|https:\/\/flow-content\.google\/(?:image|video)\/[^"\\]+|https:\/\/storage\.googleapis\.com\/ai-sandbox-videofx\/video\/[^"\\]+/g) || [];
          const mediaUrls = [...new Set(rawUrls.filter(isFlowMediaUrl).map(normalizeFlowMediaUrl))];
          if (mediaUrls.length === 0) continue;
          const textNorm = s.replace(/[^a-z0-9]+/gi, " ").toLowerCase();
          if (textNorm.length < 80) continue;
          pairs.push({ textNorm, urls: mediaUrls });
        }
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  return pairs;
}

  const isVideoMediaUrl = (mu) => /\/video\//i.test(mu) || /\.mp4(?:\?|$)/i.test(mu);
  const canonUrlKey = (mu) => (mu.includes("/asb/") ? mu.split("=")[0] : mu);

  const onResponse = async (resp) => {
    try {
      const u = resp.url();
      if (!(u.includes("batchexecute") || u.includes("aisandbox")) || resp.status() !== 200) return;
      if (u.includes("rpcids=o30O0e")) return;
      const raw = await resp.text().catch(() => "");
      if (!raw) return;

      // Multi-item project media list (Zzl0ze): ONLY match strictly per-item (never flat urls[0] or single-inflight!)
      if (u.includes("rpcids=Zzl0ze")) {
        const pairs = extractPerItemPairsFromZzl0ze(raw);
        if (pairs.length === 0) return;
        for (const [jid, entry] of inFlight.entries()) {
          if (entry.resolved || !entry.submitted) continue;
          const isVidJob = entry.job.kind === "cutscenes";
          for (const pair of pairs) {
            const keyOk = Boolean(entry.matchKey && pair.textNorm.includes(entry.matchKey));
            let wordsOk = false;
            if (!keyOk && Array.isArray(entry.matchWords) && entry.matchWords.length >= 4) {
              let hits = 0;
              for (const w of entry.matchWords) {
                if (pair.textNorm.includes(w)) hits++;
              }
              if (hits >= Math.min(4, entry.matchWords.length)) wordsOk = true;
            }
            if (!keyOk && !wordsOk) continue;
            const matchingUrl = pair.urls.find((mu) => !seenApiUrls.has(canonUrlKey(mu)) && (isVideoMediaUrl(mu) === isVidJob));
            if (matchingUrl) {
              seenApiUrls.add(canonUrlKey(matchingUrl));
              entry.resolved = true;
              entry.resolvedUrl = matchingUrl;
              console.log(`  [DIRECT-API] matched ${jid} (zzl0ze-${keyOk ? "key" : "words"}) -> ${matchingUrl.slice(0, 88)}`);
              entry.resolve(matchingUrl);
              break;
            }
          }
        }
        return;
      }

      const reqDecoded = safeDecodeForm(resp.request().postData() || "")
        .replace(/\\+["']/g, " ")
        .replace(/[^a-z0-9]+/gi, " ")
        .toLowerCase();

      const { urls, allStrings } = extractFlowUrlsFromBatchexecute(raw);
      if (urls.length > 2) return; // Ignore multi-asset library/picker RPCs
      const bodyNorm = allStrings.join(" ").replace(/[^a-z0-9]+/gi, " ").toLowerCase();

      let matchedAny = false;
      for (const [jid, entry] of inFlight.entries()) {
        if (entry.resolved || !entry.submitted) continue;
        const isVidJob = entry.job.kind === "cutscenes";
        const keyMatched = Boolean(entry.matchKey && (reqDecoded.includes(entry.matchKey) || bodyNorm.includes(entry.matchKey)));
        let wordMatched = false;
        if (!keyMatched && Array.isArray(entry.matchWords) && entry.matchWords.length >= 4) {
          let hits = 0;
          for (const w of entry.matchWords) {
            if (reqDecoded.includes(w) || bodyNorm.includes(w)) hits++;
          }
          if (hits >= Math.min(4, entry.matchWords.length)) wordMatched = true;
        }
        if (!keyMatched && !wordMatched) continue;

        matchedAny = true;
        const matchingUrl = urls.find((mu) => !seenApiUrls.has(canonUrlKey(mu)) && (isVideoMediaUrl(mu) === isVidJob));
        if (matchingUrl) {
          seenApiUrls.add(canonUrlKey(matchingUrl));
          entry.resolved = true;
          entry.resolvedUrl = matchingUrl;
          console.log(`  [DIRECT-API] matched ${jid} (${keyMatched ? "key" : "words"}) -> ${matchingUrl.slice(0, 88)}`);
          entry.resolve(matchingUrl);
        } else if (!isVidJob && u.includes("ogiZ0b")) {
          entry.resolved = true;
          entry.reject(new Error(`Flow ogiZ0b returned no image URL for ${jid} (generation rejected/failed)`));
        }
      }

      // Single-unresolved-inflight fallback ONLY when submitted >=4.5s ago, 1 URL returned, and prompt words appear
      if (!matchedAny && urls.length === 1) {
        const unresolved = [...inFlight.entries()].filter(([, e]) => !e.resolved && e.submitted && Date.now() - (e.submittedAt || 0) >= 4500);
        if (unresolved.length === 1) {
          const [jid, entry] = unresolved[0];
          const isVidJob = entry.job.kind === "cutscenes";
          const combined = `${reqDecoded} ${bodyNorm}`;
          let wordHits = 0;
          for (const w of entry.matchWords || []) {
            if (combined.includes(w)) wordHits++;
          }
          if (wordHits >= 2) {
            const matchingUrl = urls.find((mu) => !seenApiUrls.has(canonUrlKey(mu)) && (isVideoMediaUrl(mu) === isVidJob));
            if (matchingUrl) {
              seenApiUrls.add(canonUrlKey(matchingUrl));
              entry.resolved = true;
              entry.resolvedUrl = matchingUrl;
              console.log(`  [DIRECT-API] matched ${jid} (single-inflight) -> ${matchingUrl.slice(0, 88)}`);
              entry.resolve(matchingUrl);
            }
          }
        }
      }
    } catch {
      // ignore non-text or cancelled responses
    }
  };
  page.on("response", onResponse);

  let consecutiveFails = 0;
  let completedThisSession = 0;
  let submittedThisSession = 0;
  let currentPartGroup = null;
  const anomalyTracker = { strikes: 0 };
  const activePromises = new Set();

  async function drainAll() {
    if (activePromises.size > 0) {
      await Promise.allSettled([...activePromises]);
    }
  }

  async function submitPromptAndClick(cleanPrompt) {
    const promptHit = await findFirstMatchingLocator(page, selectors.promptInput);
    if (!promptHit) throw new Error("promptInput selector not found in Direct Mode");
    await page.mouse.move(0, 0).catch(() => {});
    await promptHit.locator.click({ timeout: 5000, force: true });
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.insertText(cleanPrompt);
    await sleep(randomInt(600, 1400));

    let genHit = null;
    const genReadyEnd = Date.now() + 10_000;
    while (Date.now() < genReadyEnd) {
      genHit = await findFirstMatchingLocator(page, selectors.generateButton);
      if (genHit && (await genHit.locator.isVisible().catch(() => false)) && (await genHit.locator.isEnabled().catch(() => false))) {
        break;
      }
      await sleep(300);
    }
    if (!genHit) throw new Error("generateButton selector not found/enabled in Direct Mode");
    await page.mouse.move(0, 0).catch(() => {});
    await genHit.locator.click({ timeout: 5000, force: true });

    // Wait briefly for Flow to accept & clear the prompt box before next pipelined job starts typing
    const clearEnd = Date.now() + 3500;
    while (Date.now() < clearEnd) {
      const leftTxt = (await promptHit.locator.innerText().catch(() => "")).trim();
      if (leftTxt.length < 5) break;
      await sleep(200);
    }
  }

  try {
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const partGroup = getPartGroup(job);
      const isVideo = job.kind === "cutscenes";

      // Fresh Flow project at start (if --new-project / --project-per-part) or whenever part changes!
      const needFreshProject =
        (i === 0 && (opts.newProject || opts.projectPerPart)) ||
        (opts.projectPerPart && currentPartGroup !== null && partGroup !== currentPartGroup);

      if (needFreshProject) {
        await drainAll();
        await createNewFlowProject(page);
        uiState.sig = "";
        seenApiUrls.clear();
        uploadedInProject.clear();
      }
      currentPartGroup = partGroup;

      const anomaly = await detectAnomalyOnPage(page, selectors);
      if (anomaly) {
        await drainAll();
        if (anomaly.kind === "UNUSUAL_ACTIVITY") {
          const rec = await recoverFromUnusualActivity(page, opts, anomalyTracker, {
            label: job.id,
            isDirectMode: true,
            uiState,
            seenApiUrls,
            uploadedInProject
          });
          if (rec.recovered) {
            throttleDownToNormalIfFast();
            consecutiveFails = 0;
            i--;
            continue;
          }
        }
        ringBellAndHalt(`${job.id}: ${anomaly.kind} (${anomaly.selector})`, statePath, state);
      }

      if (consecutiveFails >= maxFails) {
        await drainAll();
        ringBellAndHalt(`${consecutiveFails} consecutive failures in Direct Mode`, statePath, state);
      }

      // === VIDEO MINI-BATCH PIPELINE (submit up to maxVidConc videos back-to-back without waiting!) ===
      if (isVideo) {
        await drainAll(); // Guarantee all startFrame .jpg files from preceding stills are saved on disk!

        const batchStartIndex = i;
        const batch = [job];
        const refAspect = job.aspectRatio || "16:9";
        const refTier = job.tier || "standard";
        const refMode = job.mode || "image_to_video";
        const refDur = refTier === "omni_flash" ? Number(job.durationSec ?? job.duration ?? 8) : 0;
        while (
          batch.length < maxVidConc &&
          i + 1 < jobs.length &&
          jobs[i + 1].kind === "cutscenes" &&
          getPartGroup(jobs[i + 1]) === partGroup &&
          (jobs[i + 1].aspectRatio || "16:9") === refAspect &&
          (jobs[i + 1].tier || "standard") === refTier &&
          (jobs[i + 1].mode || "image_to_video") === refMode &&
          ((jobs[i + 1].tier || "standard") !== "omni_flash" || Number(jobs[i + 1].durationSec ?? jobs[i + 1].duration ?? 8) === refDur)
        ) {
          i++;
          batch.push(jobs[i]);
        }

        const runnable = [];
        for (const vj of batch) {
          if (vj.startFrame) {
            const absStart = path.resolve(baseDir, vj.startFrame);
            if (!fs.existsSync(absStart)) {
              const msg = `Missing startFrame for ${vj.id}: ${vj.startFrame}`;
              console.error(`  [SKIP-FAIL] ${msg}`);
              consecutiveFails++;
              state.jobs[vj.id] = { status: "failed", error: msg, failedAt: new Date().toISOString() };
              saveState(statePath, state);
              continue;
            }
          }
          runnable.push(vj);
        }
        if (runnable.length === 0) continue;

        await configureDirectUi(page, runnable[0], uiState);
        const beforeFailCount = await countFailedGenerationTiles(page);
        const beforeVideoCards = new Set(await collectVideoCardThumbs(page));
        const beforeVidUrls = new Set(await collectMediaUrls(page, true));
        const projectUrlBefore = page.url();
        const batchStartMs = Date.now();
        const isFramesVideo = refMode !== "ingredients_to_video";
        const batchEntries = [];

        for (let bIdx = 0; bIdx < runnable.length; bIdx++) {
          const vj = runnable[bIdx];
          console.log(`\n[VID-BATCH ${bIdx + 1}/${runnable.length}] DIRECT | cutscenes | ${vj.id} -> ${vj.output}`);
          if (bIdx > 0 && (await page.locator("button.settings-trigger-button:visible, button[aria-label='ทริกเกอร์การตั้งค่า']:visible").count().catch(() => 0)) === 0) {
            uiState.sig = "";
            await configureDirectUi(page, vj, uiState);
          }
          const refPaths = isFramesVideo && vj.startFrame
            ? [path.resolve(baseDir, vj.startFrame)]
            : [
                ...(Array.isArray(vj.references) ? vj.references : []),
                ...(vj.startFrame ? [vj.startFrame] : [])
              ]
                .map((r) => path.resolve(baseDir, r))
                .filter((p) => fs.existsSync(p));
          await attachRefsInDirectMode(page, selectors, refPaths, { isFramesVideo, uploadedInProject });

          const cleanPrompt = cleanDirectPrompt(vj.prompt, true, opts.styleMode || "");
          const alnumTail = cleanPrompt.slice(-90).replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
          const matchKey = alnumTail.slice(0, 36).trim();
          const matchWords = extractDistinctiveWords(cleanPrompt);
          let resolveUrl, rejectUrl;
          const urlPromise = new Promise((res, rej) => { resolveUrl = res; rejectUrl = rej; });
          urlPromise.catch(() => {});
          const absOut = path.resolve(baseDir, vj.output);
          const entry = {
            job: vj,
            absOut,
            matchKey,
            matchWords,
            resolve: resolveUrl,
            reject: rejectUrl,
            resolved: false,
            resolvedUrl: null,
            saved: false,
            submitted: false,
            submittedAt: 0
          };
          inFlight.set(vj.id, entry);
          batchEntries.push(entry);

          await submitPromptAndClick(cleanPrompt);
          entry.submitted = true;
          entry.submittedAt = Date.now();
          submittedThisSession++;
          console.log(`  [SENT-VID] ${vj.id} (${bIdx + 1}/${runnable.length} pipelined)`);
          if (bIdx < runnable.length - 1) {
            await sleep(randomInt(3_500, 6_000));
          }
        }

        // Unified collector loop for all videos in this mini-batch
        const harvestedThumbs = new Set();
        const seenHarvestedUrls = new Set(beforeVidUrls);
        let doneInBatch = 0;
        let failGraceDone = false;
        let recoveredVideoAnomaly = false;
        const vidTimeoutMs = 300_000;

        const saveVideoForEntry = async (entry, videoUrl) => {
          const saved = await fetchMediaUrlToFile(page, videoUrl, entry.absOut);
          const dupOf = findDuplicateByMd5(entry.absOut);
          if (dupOf) {
            throw new Error(`Duplicate media captured for ${entry.job.id} (identical MD5 to ${dupOf})`);
          }
          entry.saved = true;
          entry.resolved = true;
          doneInBatch++;
          consecutiveFails = 0;
          anomalyTracker.strikes = 0;
          completedThisSession++;
          state.jobs[entry.job.id] = {
            status: "done",
            output: entry.job.output,
            method: `direct-${saved.method}`,
            bytes: saved.bytes,
            completedAt: new Date().toISOString()
          };
          state.pausedReason = null;
          saveState(statePath, state);
          console.log(`  [OK] Saved ${entry.job.output} (${saved.bytes} bytes via direct-${saved.method})`);
        };

        while (Date.now() - batchStartMs < vidTimeoutMs && doneInBatch < batchEntries.length) {
          const vidAnomaly = await detectAnomalyOnPage(page, selectors);
          if (vidAnomaly) {
            if (vidAnomaly.kind === "UNUSUAL_ACTIVITY") {
              for (const e of batchEntries) inFlight.delete(e.job.id);
              const rec = await recoverFromUnusualActivity(page, opts, anomalyTracker, {
                label: `Video batch (${partGroup})`,
                isDirectMode: true,
                uiState,
                seenApiUrls,
                uploadedInProject
              });
              if (rec.recovered) {
                throttleDownToNormalIfFast();
                recoveredVideoAnomaly = true;
                break;
              }
            }
            ringBellAndHalt(`Video batch (${partGroup}): ${vidAnomaly.kind} (${vidAnomaly.selector})`, statePath, state);
          }

          // 1. Check any entries resolved directly via batchexecute response
          for (const entry of batchEntries) {
            if (!entry.saved && entry.resolved && entry.resolvedUrl) {
              try {
                await saveVideoForEntry(entry, entry.resolvedUrl);
              } catch (err) {
                console.error(`  [VID-SAVE-ERR] ${entry.job.id}: ${err.message}`);
                entry.resolved = false;
                entry.resolvedUrl = null;
              }
            }
          }
          if (doneInBatch >= batchEntries.length) break;

          // 2. Check new <flow-video-tile> cards on the Direct Mode grid
          if (Date.now() - batchStartMs >= 10_000) {
            const curCards = await collectVideoCardThumbs(page);
            const freshCards = curCards.filter((u) => !beforeVideoCards.has(u) && !harvestedThumbs.has(u));
            for (const thumb of freshCards) {
              const pending = batchEntries.filter((e) => !e.saved);
              if (pending.length === 0) break;
              const { videoUrl, detailText } = await clickVideoCardByThumb(page, thumb, seenHarvestedUrls, projectUrlBefore);
              await returnToProjectGrid(page, projectUrlBefore);
              harvestedThumbs.add(thumb);

              if (!videoUrl) {
                console.warn(`  [VID-CARD] Clicked new video tile but found no fresh <video src>`);
                continue;
              }
              seenHarvestedUrls.add(videoUrl);

              // Match detailText to exact unresolved job via matchKey / matchWords (fallback: FIFO)
              let matchedEntry = null;
              if (pending.length === 1) {
                matchedEntry = pending[0];
              } else if (detailText) {
                matchedEntry = pending.find((e) => e.matchKey && detailText.includes(e.matchKey)) || null;
                if (!matchedEntry) {
                  let bestScore = 0;
                  for (const e of pending) {
                    let hits = 0;
                    for (const w of e.matchWords || []) {
                      if (detailText.includes(w)) hits++;
                    }
                    if (hits >= 3 && hits > bestScore) {
                      bestScore = hits;
                      matchedEntry = e;
                    }
                  }
                }
              }
              if (!matchedEntry) matchedEntry = pending[0];

              try {
                await saveVideoForEntry(matchedEntry, videoUrl);
              } catch (err) {
                console.error(`  [VID-DUP/ERR] ${matchedEntry.job.id}: ${err.message}`);
              }
            }
          }
          if (doneInBatch >= batchEntries.length) break;

          // 3. Fast exit when all remaining videos in mini-batch turned into <flow-error-tile>
          const curFails = await countFailedGenerationTiles(page);
          const newFails = Math.max(0, curFails - beforeFailCount);
          if (doneInBatch + newFails >= batchEntries.length) {
            if (!failGraceDone) {
              failGraceDone = true;
              await sleep(4000);
              continue;
            }
            break;
          }
          await sleep(2500);
        }

        if (recoveredVideoAnomaly) {
          const firstUnsaved = batchEntries.find((e) => !e.saved);
          if (firstUnsaved) {
            const retryIdx = jobs.findIndex((j, idx) => idx >= batchStartIndex && j.id === firstUnsaved.job.id);
            if (retryIdx >= 0) i = retryIdx - 1;
          }
          continue;
        }

        // Mark any unsaved video jobs in this mini-batch as failed (never stall or crash remaining parts)
        for (const entry of batchEntries) {
          inFlight.delete(entry.job.id);
          if (!entry.saved) {
            consecutiveFails++;
            const msg = `Direct video did not complete (failed tile or timeout) for ${entry.job.id}`;
            state.jobs[entry.job.id] = { status: "failed", error: msg, failedAt: new Date().toISOString() };
            saveState(statePath, state);
            console.error(`  [FAIL ${consecutiveFails}/${maxFails}] ${entry.job.id}: ${msg}`);
          }
        }
        if (consecutiveFails >= maxFails) {
          ringBellAndHalt(`${consecutiveFails} consecutive failures in Direct Mode`, statePath, state);
        }
        const postVidAnomaly = await detectAnomalyOnPage(page, selectors);
        if (postVidAnomaly) {
          if (postVidAnomaly.kind === "UNUSUAL_ACTIVITY") {
            const rec = await recoverFromUnusualActivity(page, opts, anomalyTracker, {
              label: `Post-video (${partGroup})`,
              isDirectMode: true,
              uiState,
              seenApiUrls,
              uploadedInProject
            });
            if (rec.recovered) {
              throttleDownToNormalIfFast();
              continue;
            }
          }
          ringBellAndHalt(`Video batch (${partGroup}): ${postVidAnomaly.kind} (${postVidAnomaly.selector})`, statePath, state);
        }
        if (i < jobs.length - 1) {
          const waitMs = randomInt(vidMinMs, vidMaxMs);
          console.log(`  [PACING] Waiting ${(waitMs / 1000).toFixed(1)}s (random ${vidMinMs / 1000}-${vidMaxMs / 1000}s) after video...`);
          await sleep(waitMs);
        }
        continue;
      }

      // === STILL IMAGE PIPELINE (submit up to maxImgConc stills without waiting for generation!) ===
      if (uiState.sig && !uiState.sig.startsWith("img|")) {
        await drainAll();
      }
      while (activePromises.size >= maxImgConc) {
        await Promise.race([...activePromises]);
      }

      console.log(`\n[${i + 1}/${jobs.length}] DIRECT | ${job.kind} | ${job.id} -> ${job.output}`);
      await configureDirectUi(page, job, uiState);

      const refPaths = [
        ...(Array.isArray(job.references) ? job.references : []),
        ...(job.startFrame ? [job.startFrame] : [])
      ]
        .map((r) => path.resolve(baseDir, r))
        .filter((p) => fs.existsSync(p));
      try {
        await attachRefsInDirectMode(page, selectors, refPaths, { isFramesVideo: false, uploadedInProject });
      } catch (refErr) {
        consecutiveFails++;
        state.jobs[job.id] = { status: "failed", error: refErr.message, failedAt: new Date().toISOString() };
        saveState(statePath, state);
        console.error(`  [FAIL ${consecutiveFails}/${maxFails}] ${job.id}: ${refErr.message}`);
        continue;
      }

      const cleanPrompt = cleanDirectPrompt(job.prompt, false, opts.styleMode || "");
      const alnumTail = cleanPrompt.slice(-90).replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
      const matchKey = alnumTail.slice(0, 36).trim();
      const matchWords = extractDistinctiveWords(cleanPrompt);

      let resolveUrl, rejectUrl;
      const urlPromise = new Promise((res, rej) => { resolveUrl = res; rejectUrl = rej; });
      urlPromise.catch(() => {});
      const absOut = path.resolve(baseDir, job.output);
      const entry = { job, absOut, matchKey, matchWords, resolve: resolveUrl, reject: rejectUrl, resolved: false, resolvedUrl: null, submitted: false, submittedAt: 0 };
      inFlight.set(job.id, entry);

      await submitPromptAndClick(cleanPrompt);
      entry.submitted = true;
      entry.submittedAt = Date.now();
      submittedThisSession++;
      console.log(`  [SENT] ${job.id} (in-flight=${activePromises.size + 1}/${maxImgConc})`);

      const taskP = (async () => {
        try {
          const mediaUrl = await Promise.race([
            urlPromise,
            new Promise((_, rej) => setTimeout(() => rej(new Error(`Timed out waiting for direct image API (${job.id})`)), 150_000))
          ]);
          const saved = await fetchMediaUrlToFile(page, mediaUrl, absOut);
          const dupOf = findDuplicateByMd5(absOut);
          if (dupOf) throw new Error(`Duplicate media captured for ${job.id} (identical MD5 to ${dupOf})`);

          consecutiveFails = 0;
          anomalyTracker.strikes = 0;
          completedThisSession++;
          state.jobs[job.id] = {
            status: "done",
            output: job.output,
            method: `direct-${saved.method}`,
            bytes: saved.bytes,
            completedAt: new Date().toISOString()
          };
          state.pausedReason = null;
          saveState(statePath, state);
          console.log(`  [OK] Saved ${job.output} (${saved.bytes} bytes via direct-${saved.method})`);
        } catch (err) {
          consecutiveFails++;
          state.jobs[job.id] = { status: "failed", error: err.message, failedAt: new Date().toISOString() };
          saveState(statePath, state);
          console.error(`  [FAIL ${consecutiveFails}/${maxFails}] ${job.id}: ${err.message}`);
        } finally {
          inFlight.delete(job.id);
        }
      })();

      activePromises.add(taskP);
      taskP.finally(() => activePromises.delete(taskP));

      // Safe randomized pacing & periodic cooldown break (prevents rapid-fire loops & unusual-activity blocks)
      if (i < jobs.length - 1) {
        if (submittedThisSession > 0 && submittedThisSession % cooldownEvery === 0) {
          await drainAll();
          const restMs = randomInt(cooldownMinMs, cooldownMaxMs);
          console.log(`  [COOLDOWN] Submitted ${submittedThisSession} jobs — resting ${Math.round(restMs / 1000)}s (2-3 min) to keep Flow safe...`);
          await sleep(restMs);
        } else {
          const waitMs = randomInt(stillMinMs, stillMaxMs);
          console.log(`  [PACING] Waiting ${(waitMs / 1000).toFixed(1)}s (random ${stillMinMs / 1000}-${stillMaxMs / 1000}s) before next job...`);
          await sleep(waitMs);
        }
      }
    }

    await drainAll();
  } finally {
    page.off("response", onResponse);
  }

  return completedThisSession;
}

function askConfirm(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (ans) => {
      rl.close();
      resolve(/^y(es)?$/i.test(String(ans || "").trim()));
    });
  });
}

export function parseCliArgs(argv) {
  const opts = {
    queue: "",
    phase: "all",
    resume: false,
    dryRun: false,
    testSelectors: false,
    cdp: "http://127.0.0.1:9222",
    selectors: "",
    state: "",
    yes: false,
    speed: "normal",
    fast: false,
    turbo: false,
    direct: false,
    ...FLOW_SPEED_PRESETS.normal,
    newProject: false,
    projectPerPart: false,
    maxFails: 2,
    anomalyAction: "escalate",
    anomalyMaxRetries: ANOMALY_MAX_RETRIES,
    anomalyWaitMinSec: Math.round(ANOMALY_WAIT_MIN_MS / 1000),
    anomalyWaitMaxSec: Math.round(ANOMALY_WAIT_MAX_MS / 1000),
    json: false
  };
  const explicit = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--queue") opts.queue = argv[++i];
    else if (a === "--phase") opts.phase = argv[++i];
    else if (a === "--resume") opts.resume = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--test-selectors") opts.testSelectors = true;
    else if (a === "--cdp") opts.cdp = argv[++i];
    else if (a === "--selectors") opts.selectors = argv[++i];
    else if (a === "--state") opts.state = argv[++i];
    else if (a === "--yes" || a === "-y") opts.yes = true;
    else if (a === "--speed") {
      const val = String(argv[++i] || "").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(FLOW_SPEED_PRESETS, val)) {
        opts.speed = val;
        opts.fast = val === "fast";
      }
    }
    else if (a === "--fast") { opts.fast = true; opts.speed = "fast"; }
    else if (a === "--normal") { opts.fast = false; opts.speed = "normal"; }
    else if (a === "--turbo") opts.turbo = true;
    else if (a === "--direct") opts.direct = true;
    else if (a === "--concurrency") { opts.concurrency = Math.max(1, Math.min(4, Number(argv[++i]) || 2)); explicit.add("concurrency"); }
    else if (a === "--video-concurrency") { opts.videoConcurrency = Math.max(1, Math.min(2, Number(argv[++i]) || 1)); explicit.add("videoConcurrency"); }
    else if (a === "--new-project") opts.newProject = true;
    else if (a === "--project-per-part") opts.projectPerPart = true;
    else if (a === "--max-fails") opts.maxFails = Math.max(1, Number(argv[++i]) || 2);
    else if (a === "--min-delay") { opts.minDelaySec = Math.max(3, Number(argv[++i]) || 10); explicit.add("minDelaySec"); }
    else if (a === "--max-delay") { opts.maxDelaySec = Math.max(5, Number(argv[++i]) || 22); explicit.add("maxDelaySec"); }
    else if (a === "--cooldown-every") { opts.cooldownEvery = Math.max(5, Number(argv[++i]) || 15); explicit.add("cooldownEvery"); }
    else if (a === "--cooldown-min") { opts.cooldownMinSec = Math.max(30, Number(argv[++i]) || 120); explicit.add("cooldownMinSec"); }
    else if (a === "--cooldown-max") { opts.cooldownMaxSec = Math.max(40, Number(argv[++i]) || 180); explicit.add("cooldownMaxSec"); }
    else if (a === "--anomaly-action") {
      const val = String(argv[++i] || "").toLowerCase();
      if (["reload", "new-project", "escalate"].includes(val)) opts.anomalyAction = val;
    }
    else if (a === "--anomaly-max-retries") opts.anomalyMaxRetries = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--anomaly-wait-min") opts.anomalyWaitMinSec = Math.max(5, Number(argv[++i]) || 45);
    else if (a === "--anomaly-wait-max") opts.anomalyWaitMaxSec = Math.max(10, Number(argv[++i]) || 75);
    else if (a === "--json") opts.json = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node flow-runner.mjs [--test-selectors] [--queue flow-queue.json] [--phase 1|2|3|all] [--resume] [--speed normal|fast] [--direct --project-per-part|--new-project] [--concurrency 2|4 --min-delay 10|4 --max-delay 22|8 --cooldown-every 15|30 --cooldown-min 120|45 --cooldown-max 180|60] [--anomaly-action reload|new-project|escalate] [--dry-run] [--cdp http://127.0.0.1:9222] [--yes] [--json]"
      );
      process.exit(0);
    }
  }
  const preset = FLOW_SPEED_PRESETS[opts.speed] || FLOW_SPEED_PRESETS.normal;
  for (const [k, v] of Object.entries(preset)) {
    if (!explicit.has(k)) opts[k] = v;
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const selectors = loadSelectors(opts.selectors);

  // Mode A: --test-selectors (connect to existing Flow tab, report every selector status, never click Generate)
  const hosts = selectors.urlHostMatches || selectors.urlHostMatch || ["flow.google.com", "labs.google"];
  if (opts.testSelectors) {
    console.log(`[test-selectors] Connecting to existing Chrome via CDP: ${opts.cdp}`);
    const { page } = await attachCdpSingleTab(opts.cdp, selectors.flowUrl, hosts);
    const res = await testSelectorsOnPage(page, selectors);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`\nSelector Audit on ${page.url()}:`);
      for (const c of res.checks) {
        const isAnomaly = c.key.startsWith("anomalies.");
        const badge = isAnomaly
          ? (c.found ? "ALERT!" : "CLEAR")
          : (c.found ? "PASS" : c.critical ? "MISS [CRITICAL]" : "MISS");
        console.log(`  [${badge.padEnd(15)}] ${c.key.padEnd(24)} ${c.matchedSelector || "-"}`);
      }
      console.log(`\nResult: ${res.ok ? "ALL CRITICAL SELECTORS READY" : `${res.criticalFailures.length} CRITICAL SELECTOR(S) MISSING`}`);
    }
    process.exit(res.ok ? 0 : 1);
  }

  if (!opts.queue) {
    console.error("Missing --queue <flow-queue.json> (or pass --test-selectors).");
    process.exit(1);
  }
  const absQueue = path.resolve(opts.queue);
  if (!fs.existsSync(absQueue)) {
    console.error(`Queue file not found: ${absQueue}`);
    process.exit(1);
  }

  const baseDir = path.dirname(absQueue);
  const statePath = opts.state ? path.resolve(opts.state) : path.join(baseDir, "flow-state.json");
  const queue = JSON.parse(fs.readFileSync(absQueue, "utf8"));

  const validation = validateQueue(queue);
  for (const w of validation.warnings) console.warn(`WARN  ${w}`);
  if (!validation.ok) {
    for (const e of validation.errors) console.error(`ERROR ${e}`);
    process.exit(1);
  }

  const state = loadState(statePath);
  const resolved = resolveJobsForRun(queue, state, { phase: opts.phase, resume: opts.resume, baseDir });
  const summary = computeDryRunSummary(queue, resolved, opts);

  if (opts.dryRun) {
    if (opts.json) {
      console.log(JSON.stringify({ summary, jobs: resolved.selected.map((j) => ({ id: j.id, phase: j.phase, kind: j.kind, tier: j.tier || null, output: j.output, retry: j._retryReason || null })) }, null, 2));
    } else {
      printSummary(summary, opts.phase);
      console.log("[DRY-RUN] No Chrome connection made. Queue validated cleanly.");
    }
    process.exit(0);
  }

  printSummary(summary, opts.phase);
  if (resolved.selected.length === 0) {
    console.log("Nothing to run for this phase (all jobs already completed on disk).");
    process.exit(0);
  }

  if (!opts.yes) {
    const confirmed = await askConfirm("Proceed with 0-Token Google Flow sequential run on existing Chrome? [y/N]: ");
    if (!confirmed) {
      console.log("Cancelled by user.");
      process.exit(0);
    }
  }

  const { browser, page } = await attachCdpSingleTab(opts.cdp, selectors.flowUrl, hosts);

  if (opts.direct) {
    const doneCount = await runDirectPipeline(page, selectors, resolved.selected, baseDir, state, statePath, {
      ...opts,
      styleMode: String(queue?.styleMode || queue?.artStyle || "").trim()
    });
    console.log(`\n[DONE] Direct Mode completed ${doneCount} job(s). State saved to ${statePath}`);
    await browser.close().catch(() => {});
    process.exit(0);
  }

  let consecutiveFails = 0;
  let completedThisSession = 0;
  const anomalyTracker = { strikes: 0 };

  for (let i = 0; i < resolved.selected.length; i++) {
    const job = resolved.selected[i];
    console.log(`\n[${i + 1}/${resolved.selected.length}] Phase ${job.phase} | ${job.kind} | ${job.id} -> ${job.output}`);

    try {
      const result = await runSingleJobOnPage(page, selectors, job, baseDir, { fast: opts.fast, turbo: opts.turbo });
      if (result.status === "anomaly" && result.anomalyKind === "UNUSUAL_ACTIVITY") {
        const rec = await recoverFromUnusualActivity(page, opts, anomalyTracker, {
          label: job.id,
          isDirectMode: false
        });
        if (rec.recovered) {
          i--;
          continue;
        }
      }
      if (result.status === "anomaly" || result.status === "selector_fail") {
        state.jobs[job.id] = { status: "paused", reason: result.reason, updatedAt: new Date().toISOString() };
        ringBellAndHalt(`${job.id}: ${result.reason}`, statePath, state);
      }

      consecutiveFails = 0;
      anomalyTracker.strikes = 0;
      completedThisSession++;
      state.jobs[job.id] = {
        status: "done",
        output: job.output,
        method: result.method,
        bytes: result.bytes,
        completedAt: new Date().toISOString()
      };
      state.pausedReason = null;
      saveState(statePath, state);
      console.log(`  [OK] Saved ${job.output} (${result.bytes} bytes via ${result.method})`);
    } catch (err) {
      consecutiveFails++;
      state.jobs[job.id] = {
        status: "failed",
        error: err.message,
        failedAt: new Date().toISOString()
      };
      saveState(statePath, state);
      console.error(`  [FAIL ${consecutiveFails}/${MAX_CONSECUTIVE_FAILS}] ${job.id}: ${err.message}`);
      if (consecutiveFails >= MAX_CONSECUTIVE_FAILS) {
        ringBellAndHalt(`2 consecutive failures (last: ${job.id} — ${err.message})`, statePath, state);
      }
    }

    // Human-like pacing & cooldown (supports --fast and --turbo for 0-credit still batches; never loops on failure)
    const jitterMin = opts.turbo ? 1_500 : (opts.fast ? 4_000 : JITTER_MIN_MS);
    const jitterMax = opts.turbo ? 3_000 : (opts.fast ? 8_000 : JITTER_MAX_MS);
    const cooldownEvery = opts.turbo ? 40 : (opts.fast ? 25 : COOLDOWN_EVERY);
    const cooldownMin = opts.turbo ? 18_000 : (opts.fast ? 40_000 : COOLDOWN_MIN_MS);
    const cooldownMax = opts.turbo ? 22_000 : (opts.fast ? 50_000 : COOLDOWN_MAX_MS);
    const paceTag = opts.turbo ? " (turbo)" : (opts.fast ? " (fast)" : "");
    if (i < resolved.selected.length - 1) {
      if (completedThisSession > 0 && completedThisSession % cooldownEvery === 0) {
        const restMs = randomInt(cooldownMin, cooldownMax);
        console.log(`  [COOLDOWN] Completed ${completedThisSession} jobs — resting ${(restMs / 1000).toFixed(0)}s${paceTag || " (2-3 min)"}...`);
        await sleep(restMs);
      } else {
        const waitMs = randomInt(jitterMin, jitterMax);
        console.log(`  [JITTER] Waiting ${(waitMs / 1000).toFixed(1)}s before next job${paceTag}...`);
        await sleep(waitMs);
      }
    }
  }

  console.log(`\n[DONE] Completed ${completedThisSession} job(s). State saved to ${statePath}`);
  await browser.close().catch(() => {});
  process.exit(0);
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error(`[flow-runner] Fatal error: ${err.message}`);
    process.exit(1);
  });
}