#!/usr/bin/env node
/**
 * ingest-flow.mjs — Automated Google Flow Asset Ingestion, Dual Chroma-Key (#00FF00 & #FF00FF),
 * Bottom-Center Feet-Baseline Normalization, Manifest Registration & Visual QA Sheet Generator.
 *
 * Usage:
 *   node scripts/ingest-flow.mjs --raw-dir assets/raw_flow --story <slug> [--queue flow-queue.json] [--project-dir .] [--library-dir asset-library] [--grid 2x2|3x2] [--use-rembg] [--dry-run]
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_HEIGHT_RATIOS = {
  idle: 1.0,
  talk: 1.0,
  action: 1.0,
  react: 1.0,
  kneel: 0.65,
  fallen: 0.35
};

export const DEFAULT_HAND_ANCHORS = {
  idle: [0.68, 0.48],
  talk: [0.70, 0.50],
  action: [0.84, 0.58],
  kneel: [0.66, 0.44],
  react: [0.58, 0.52],
  fallen: [0.74, 0.28]
};

export const CHAR_CANVAS_W = 640;
export const CHAR_CANVAS_H = 960;
export const FEET_BASELINE_Y = 912; // 0.95 of 960px

export async function loadSharp() {
  try {
    const mod = await import("sharp");
    return mod.default || mod;
  } catch {
    const candidates = [
      path.resolve(process.cwd(), "scripts", "node_modules", "sharp", "lib", "index.js"),
      path.resolve(process.cwd(), "..", "scripts", "node_modules", "sharp", "lib", "index.js"),
      path.resolve(__dirname, "node_modules", "sharp", "lib", "index.js"),
      path.resolve(__dirname, "..", "..", "..", "..", "scripts", "node_modules", "sharp", "lib", "index.js")
    ];
    for (const cand of candidates) {
      if (fs.existsSync(cand)) {
        const req = createRequire(import.meta.url);
        return req(cand);
      }
    }
    throw new Error(
      'Missing dependency "sharp". Install it in workspace scripts/ with: npm install --prefix scripts'
    );
  }
}

function median(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Detect chroma key color ("green" | "magenta" | "dist") from explicit hint or 4 image corners.
 */
export function detectChromaKey(rgba, w, h, hint = "") {
  const normHint = String(hint || "").trim().toLowerCase();
  const sampleSize = Math.max(2, Math.min(16, Math.floor(Math.min(w, h) / 4)));
  const cR = [];
  const cG = [];
  const cB = [];
  const corners = [
    [0, 0],
    [w - sampleSize, 0],
    [0, h - sampleSize],
    [w - sampleSize, h - sampleSize]
  ];
  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < sampleSize; dy++) {
      for (let dx = 0; dx < sampleSize; dx++) {
        const idx = ((cy + dy) * w + (cx + dx)) * 4;
        cR.push(rgba[idx]);
        cG.push(rgba[idx + 1]);
        cB.push(rgba[idx + 2]);
      }
    }
  }
  const bgR = median(cR);
  const bgG = median(cG);
  const bgB = median(cB);

  if (normHint === "#00ff00" || normHint === "green") {
    return { keyType: "green", bgR, bgG, bgB };
  }
  if (normHint === "#ff00ff" || normHint === "magenta") {
    return { keyType: "magenta", bgR, bgG, bgB };
  }

  const greenDom = bgG - Math.max(bgR, bgB);
  const magDom = Math.min(bgR, bgB) - bgG;
  const keyType = greenDom > 30 ? "green" : magDom > 30 ? "magenta" : "dist";
  return { keyType, bgR, bgG, bgB };
}

/**
 * Dual Chroma-Key (#00FF00 Green & #FF00FF Magenta) removal + enclosed pocket punch + 2px color-matched despill.
 */
export function chromaKeyRgba(rgba, w, h, opts = {}) {
  const buf = Buffer.from(rgba);
  const { keyType, bgR, bgG, bgB } = detectChromaKey(buf, w, h, opts.chromaBg || "");
  const total = w * h;
  const isBg = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const distArr = new Float32Array(total);

  function pixelIsBg(p) {
    const idx = p * 4;
    const r = buf[idx];
    const g = buf[idx + 1];
    const b = buf[idx + 2];
    const a = buf[idx + 3];
    if (a < 16) return true;
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    distArr[p] = dist;

    if (keyType === "green") {
      const ge = g - Math.max(r, b);
      return (dist < 115 && ge > 18) || (ge > 48 && g > 95);
    }
    if (keyType === "magenta") {
      const me = Math.min(r, b) - g;
      return (dist < 120 && me > 18) || (me > 48 && r > 100 && b > 100);
    }
    return dist < 48;
  }

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const push = (p) => {
    if (!visited[p] && pixelIsBg(p)) {
      visited[p] = 1;
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + (w - 1));
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x + 1 < w) push(p + 1);
    if (y > 0) push(p - w);
    if (y + 1 < h) push(p + w);
  }

  // Punch enclosed chroma pockets (arm gaps, leg gaps, weapon loops)
  if (keyType === "green") {
    for (let p = 0; p < total; p++) {
      if (isBg[p]) continue;
      const idx = p * 4;
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      const ge = g - Math.max(r, b);
      if ((ge > 26 && g > 85) || (distArr[p] < 95 && ge > 18)) isBg[p] = 1;
    }
  } else if (keyType === "magenta") {
    for (let p = 0; p < total; p++) {
      if (isBg[p]) continue;
      const idx = p * 4;
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      const me = Math.min(r, b) - g;
      if ((me > 26 && r > 90 && b > 90) || (distArr[p] < 95 && me > 18)) isBg[p] = 1;
    }
  }

  // Alpha edge feathering
  const alphaOut = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (isBg[p]) {
      alphaOut[p] = 0;
      continue;
    }
    const x = p % w;
    const y = (p - x) / w;
    let bgN = 0;
    if (x > 0 && isBg[p - 1]) bgN++;
    if (x + 1 < w && isBg[p + 1]) bgN++;
    if (y > 0 && isBg[p - w]) bgN++;
    if (y + 1 < h && isBg[p + w]) bgN++;

    if (bgN > 0) {
      const idx = p * 4;
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      if (keyType === "green" && g - Math.max(r, b) > 18) alphaOut[p] = 0;
      else if (keyType === "magenta" && Math.min(r, b) - g > 18) alphaOut[p] = 0;
      else alphaOut[p] = bgN >= 2 ? 120 : 195;
    } else {
      alphaOut[p] = 255;
    }
  }

  // 2px inward color-matched despill
  for (let p = 0; p < total; p++) {
    const a = alphaOut[p];
    const idx = p * 4;
    buf[idx + 3] = a;
    if (a === 0) {
      buf[idx] = 0;
      buf[idx + 1] = 0;
      buf[idx + 2] = 0;
      continue;
    }
    if (keyType === "dist") continue;

    const x = p % w;
    const y = (p - x) / w;
    let nearEdge = a < 255;
    if (!nearEdge) {
      for (let dy = -2; dy <= 2 && !nearEdge; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w && alphaOut[ny * w + nx] < 250) {
            nearEdge = true;
            break;
          }
        }
      }
    }
    if (nearEdge) {
      const r = buf[idx];
      const g = buf[idx + 1];
      const b = buf[idx + 2];
      if (keyType === "green") {
        const m = Math.max(r, b);
        if (g > m) buf[idx + 1] = Math.min(g, Math.round(m * 0.96 + 4));
      } else if (keyType === "magenta") {
        if (r > g && b > g) {
          const cap = Math.min(255, Math.round(g * 0.98 + 8));
          buf[idx] = Math.min(r, cap);
          buf[idx + 2] = Math.min(b, cap);
        }
      }
    }
  }

  return { buffer: buf, keyType };
}

function tryRunRembg(inputPath, tmpOutPath) {
  const res = spawnSync("rembg", ["i", inputPath, tmpOutPath], {
    encoding: "utf8",
    windowsHide: true
  });
  if (res.error || res.status !== 0 || !fs.existsSync(tmpOutPath)) {
    const msg = res.error?.code === "ENOENT"
      ? 'rembg CLI not found on PATH (install with: pip install "rembg[cli]"). Falling back to sharp chroma-key.'
      : `rembg failed (${(res.stderr || "").trim() || res.status}). Falling back to sharp chroma-key.`;
    return { ok: false, message: msg };
  }
  return { ok: true, output: tmpOutPath };
}

/**
 * Chroma-key + Auto-Trim + Bottom-Center Feet-Baseline normalization onto 640x960 canvas.
 */
export async function normalizeCharacterPose(inputPath, outputPath, opts = {}) {
  const sharp = await loadSharp();
  const pose = opts.pose || "idle";
  const age = opts.age === "child" ? "child" : "adult";
  const heightRatio = Number(opts.heightRatio ?? DEFAULT_HEIGHT_RATIOS[pose] ?? 1.0);
  const handAnchor = Array.isArray(opts.handAnchor)
    ? opts.handAnchor
    : (DEFAULT_HAND_ANCHORS[pose] || DEFAULT_HAND_ANCHORS.idle);

  let sourcePath = inputPath;
  let usedRembg = false;
  let tmpRembg = null;
  let keyType = "rembg";

  if (opts.useRembg) {
    tmpRembg = path.join(os.tmpdir(), `rembg-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
    const r = tryRunRembg(inputPath, tmpRembg);
    if (r.ok) {
      sourcePath = tmpRembg;
      usedRembg = true;
    } else {
      console.warn(`WARN  [ingest] ${r.message}`);
    }
  }

  try {
    const { data, info } = await sharp(sourcePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = info.width;
    const h = info.height;

    let keyedBuf = data;
    if (!usedRembg) {
      const keyed = chromaKeyRgba(data, w, h, { chromaBg: opts.chromaBg });
      keyedBuf = keyed.buffer;
      keyType = keyed.keyType;
    }

    // Find tight foreground bounding box (alpha > 24)
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (keyedBuf[(y * w + x) * 4 + 3] > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) {
      throw new Error(`No foreground pixels detected after chroma-key in ${inputPath}`);
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const baseMaxH = age === "child" ? 630 : 790;
    const targetH = Math.max(80, Math.round(baseMaxH * heightRatio));
    const maxW = age === "child" ? 560 : 590;
    const scale = Math.min(targetH / cropH, maxW / cropW);
    const scaledW = Math.max(2, Math.round(cropW * scale));
    const scaledH = Math.max(2, Math.round(cropH * scale));
    const left = Math.max(0, Math.round((CHAR_CANVAS_W - scaledW) / 2));
    const top = Math.max(0, FEET_BASELINE_Y - scaledH);

    const croppedPng = await sharp(keyedBuf, { raw: { width: w, height: h, channels: 4 } })
      .extract({ left: minX, top: minY, width: cropW, height: cropH })
      .resize(scaledW, scaledH, { kernel: sharp.kernel.lanczos3 })
      .png()
      .toBuffer();

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    await sharp({
      create: {
        width: CHAR_CANVAS_W,
        height: CHAR_CANVAS_H,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      }
    })
      .composite([{ input: croppedPng, left, top }])
      .png()
      .toFile(outputPath);

    return {
      outputPath,
      keyType,
      heightRatio,
      handAnchor,
      baselineY: Number((FEET_BASELINE_Y / CHAR_CANVAS_H).toFixed(4)),
      canvas: [CHAR_CANVAS_W, CHAR_CANVAS_H],
      scaled: [scaledW, scaledH]
    };
  } finally {
    if (tmpRembg && fs.existsSync(tmpRembg)) {
      try {
        fs.unlinkSync(tmpRembg);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

/**
 * Optional grid slicer for *_grid.png (supports "2x2" or "3x2").
 */
export async function sliceGridImage(inputPath, gridSpec = "2x2", outDir, poseNames = []) {
  const sharp = await loadSharp();
  const m = /^(\d+)x(\d+)$/i.exec(String(gridSpec || "2x2").trim());
  const cols = m ? Number(m[1]) : 2;
  const rows = m ? Number(m[2]) : 2;
  const meta = await sharp(inputPath).metadata();
  const cellW = Math.floor((meta.width || 0) / cols);
  const cellH = Math.floor((meta.height || 0) / rows);
  if (!cellW || !cellH) throw new Error(`Invalid grid dimensions for ${inputPath}`);

  fs.mkdirSync(outDir, { recursive: true });
  const defaultNames = ["idle", "talk", "action", "kneel", "react", "fallen"];
  const cells = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const pose = poseNames[idx] || defaultNames[idx] || `pose${idx + 1}`;
      const cellPath = path.join(outDir, `cell_${idx}_${pose}.png`);
      await sharp(inputPath)
        .extract({ left: c * cellW, top: r * cellH, width: cellW, height: cellH })
        .png()
        .toFile(cellPath);
      cells.push({ pose, filePath: cellPath });
      idx++;
    }
  }
  return cells;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toRelHref(fromDir, targetPath) {
  return path.relative(fromDir, targetPath).replace(/\\/g, "/");
}

/**
 * Generate 100% offline qa_assets_sheet.html for 2-minute Delete-to-Retry screening.
 */
export function generateQaAssetsSheetHtml(summary, opts = {}) {
  const sheetDir = path.dirname(path.resolve(opts.sheetPath || "qa_assets_sheet.html"));
  const charGroups = new Map();
  for (const ch of summary.chars || []) {
    if (!charGroups.has(ch.charId)) charGroups.set(ch.charId, []);
    charGroups.get(ch.charId).push(ch);
  }

  const charSections = [...charGroups.entries()]
    .map(([charId, poses]) => {
      const cards = poses
        .map((p) => {
          const imgSrc = escapeHtml(toRelHref(sheetDir, p.projectPath || p.libraryPath));
          const rawPath = escapeHtml(p.rawPath || "");
          return `
            <div class="card char-card">
              <div class="stage-box">
                <img src="${imgSrc}" alt="${escapeHtml(charId)}_${escapeHtml(p.pose)}" />
                <div class="baseline-line" title="Feet Baseline (y=95%)"></div>
              </div>
              <div class="meta">
                <strong>${escapeHtml(p.pose)}</strong>
                <span class="badge">h=${p.heightRatio}</span>
                <span class="badge key-${escapeHtml(p.keyType)}">${escapeHtml(p.keyType)}</span>
              </div>
              <button class="retry-btn" data-raw="${rawPath}" onclick="copyDeleteCmd(this)">Copy Delete-to-Retry</button>
            </div>`;
        })
        .join("\n");
      return `<div class="char-group"><h3>${escapeHtml(charId)} (${poses.length} poses)</h3><div class="grid chars-grid">${cards}</div></div>`;
    })
    .join("\n");

  const bgCards = (summary.bgs || [])
    .map((b) => {
      const src = escapeHtml(toRelHref(sheetDir, b.destPath));
      const rawPath = escapeHtml(b.rawPath || "");
      return `
        <div class="card media-card">
          <img src="${src}" alt="${escapeHtml(b.id)}" />
          <div class="meta"><strong>${escapeHtml(b.id)}</strong></div>
          <button class="retry-btn" data-raw="${rawPath}" onclick="copyDeleteCmd(this)">Copy Delete-to-Retry</button>
        </div>`;
    })
    .join("\n");

  const insertCards = (summary.inserts || [])
    .map((ins) => {
      const src = escapeHtml(toRelHref(sheetDir, ins.destPath));
      const rawPath = escapeHtml(ins.rawPath || "");
      return `
        <div class="card media-card">
          <img src="${src}" alt="${escapeHtml(ins.id)}" />
          <div class="meta"><strong>${escapeHtml(ins.id)}</strong></div>
          <button class="retry-btn" data-raw="${rawPath}" onclick="copyDeleteCmd(this)">Copy Delete-to-Retry</button>
        </div>`;
    })
    .join("\n");

  const cutsceneCards = (summary.cutscenes || [])
    .map((cs) => {
      const src = escapeHtml(toRelHref(sheetDir, cs.destPath));
      const rawPath = escapeHtml(cs.rawPath || "");
      return `
        <div class="card media-card">
          <video src="${src}" controls muted loop preload="metadata"></video>
          <div class="meta"><strong>${escapeHtml(cs.id)}</strong><span class="badge">${escapeHtml(cs.tier || "standard")}</span></div>
          <button class="retry-btn" data-raw="${rawPath}" onclick="copyDeleteCmd(this)">Copy Delete-to-Retry</button>
        </div>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>QA Assets Sheet — ${escapeHtml(summary.story || "story")}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, sans-serif; background: #121318; color: #eceef4; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 24px; border-bottom: 1px solid #2b2f3c; padding-bottom: 16px; }
    h1 { margin: 0; font-size: 22px; }
    h2 { margin: 28px 0 12px; font-size: 18px; color: #ffd97d; border-left: 4px solid #ffd97d; padding-left: 10px; }
    h3 { margin: 16px 0 10px; font-size: 15px; color: #a7c4ff; }
    .toolbar button { background: #262a36; color: #fff; border: 1px solid #3c4357; padding: 6px 12px; border-radius: 6px; cursor: pointer; margin-left: 6px; }
    .toolbar button.active { background: #3b6ef6; border-color: #6b96ff; }
    .grid { display: grid; gap: 14px; }
    .chars-grid { grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); }
    .media-grid { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); }
    .card { background: #1b1d26; border: 1px solid #2c3140; border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .stage-box { position: relative; width: 100%; aspect-ratio: 2 / 3; border-radius: 6px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    body.bg-checker .stage-box { background-image: linear-gradient(45deg, #2b2e3b 25%, transparent 25%), linear-gradient(-45deg, #2b2e3b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2e3b 75%), linear-gradient(-45deg, transparent 75%, #2b2e3b 75%); background-size: 18px 18px; background-position: 0 0, 0 9px, 9px -9px, -9px 0; background-color: #1f222c; }
    body.bg-dark .stage-box { background: #0a0b0e; }
    body.bg-light .stage-box { background: #f2f4f8; }
    .stage-box img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    .baseline-line { position: absolute; left: 0; right: 0; top: 95%; border-top: 2px dashed rgba(255, 72, 72, 0.85); pointer-events: none; }
    .media-card img, .media-card video { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; background: #000; }
    .meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 13px; }
    .badge { background: #2c3144; color: #cfd7f0; padding: 2px 7px; border-radius: 999px; font-size: 11px; }
    .badge.key-green { background: #16482a; color: #8af7b0; }
    .badge.key-magenta { background: #4a1942; color: #ffa0ec; }
    .retry-btn { background: #2d2024; color: #ff9aa6; border: 1px solid #5c3039; border-radius: 6px; padding: 5px 8px; font-size: 11px; cursor: pointer; }
    .retry-btn:hover { background: #4a242c; }
    .empty { color: #7e8599; font-style: italic; font-size: 13px; }
  </style>
</head>
<body class="bg-checker">
  <header>
    <div>
      <h1>QA Assets Sheet — ${escapeHtml(summary.story || "story")}</h1>
      <div style="font-size:12px;color:#99a3bd;margin-top:4px;">Chars: ${(summary.chars || []).length} | BGs: ${(summary.bgs || []).length} | Inserts: ${(summary.inserts || []).length} | Cutscenes: ${(summary.cutscenes || []).length}</div>
    </div>
    <div class="toolbar">
      <button class="active" onclick="setBg('bg-checker', this)">Checkerboard</button>
      <button onclick="setBg('bg-dark', this)">Dark</button>
      <button onclick="setBg('bg-light', this)">Light</button>
    </div>
  </header>

  <h2>1. Characters &amp; Poses (Bottom-Center Feet-Baseline = Red Line)</h2>
  ${charSections || '<p class="empty">No character poses ingested.</p>'}

  <h2>2. 16:9 Painterly Backdrops (assets/bgs/)</h2>
  <div class="grid media-grid">${bgCards || '<p class="empty">No backgrounds ingested.</p>'}</div>

  <h2>3. Prop Insert Shots (assets/inserts/)</h2>
  <div class="grid media-grid">${insertCards || '<p class="empty">No insert shots ingested.</p>'}</div>

  <h2>4. Flow Video Cutscenes (assets/cutscenes/)</h2>
  <div class="grid media-grid">${cutsceneCards || '<p class="empty">No video cutscenes ingested.</p>'}</div>

  <script>
    function setBg(cls, btn) {
      document.body.className = cls;
      document.querySelectorAll('.toolbar button').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
    }
    function copyDeleteCmd(btn) {
      const p = btn.getAttribute('data-raw');
      if (!p) return;
      const cmd = 'Remove-Item -Force "' + p + '"';
      if (navigator.clipboard) navigator.clipboard.writeText(cmd);
      btn.textContent = 'Copied! Run --resume';
      setTimeout(() => { btn.textContent = 'Copy Delete-to-Retry'; }, 1800);
    }
  </script>
</body>
</html>`;
}

function loadOrInitManifest(manifestPath) {
  if (fs.existsSync(manifestPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      return {
        version: m.version || "1.0.0",
        styleBible: m.styleBible || "",
        chars: Array.isArray(m.chars) ? m.chars : [],
        props: Array.isArray(m.props) ? m.props : [],
        bgs: Array.isArray(m.bgs) ? m.bgs : [],
        inserts: Array.isArray(m.inserts) ? m.inserts : [],
        cutscenes: Array.isArray(m.cutscenes) ? m.cutscenes : [],
        ...m
      };
    } catch {
      // Fallback to fresh manifest
    }
  }
  return { version: "3.0.0", styleBible: "", chars: [], props: [], bgs: [], inserts: [], cutscenes: [] };
}

function parsePoseFilename(filename) {
  const base = path.basename(filename, path.extname(filename));
  if (base.endsWith("_grid")) {
    return { charId: base.slice(0, -5), pose: null, isGrid: true };
  }
  const idx = base.lastIndexOf("_");
  if (idx > 0) {
    const maybePose = base.slice(idx + 1);
    const maybeChar = base.slice(0, idx);
    if (maybePose === "master") return { charId: maybeChar, pose: "idle", isGrid: false };
    return { charId: maybeChar, pose: maybePose, isGrid: false };
  }
  return { charId: base, pose: "idle", isGrid: false };
}

function listFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .sort();
}

export async function ingestFlowAssets(opts = {}) {
  const rawDir = path.resolve(opts.rawDir || path.join(opts.projectDir || ".", "assets", "raw_flow"));
  const projectDir = path.resolve(opts.projectDir || ".");
  const libraryDir = path.resolve(opts.libraryDir || path.join(projectDir, "asset-library"));
  const story = opts.story || path.basename(projectDir);
  const dryRun = Boolean(opts.dryRun);
  const gridDefault = opts.grid || "2x2";

  // Optional queue metadata lookup by normalized output filename
  const queueByFile = new Map();
  if (opts.queue && fs.existsSync(opts.queue)) {
    const q = JSON.parse(fs.readFileSync(opts.queue, "utf8"));
    for (const j of q.jobs || []) {
      if (j.output) queueByFile.set(path.basename(j.output).toLowerCase(), j);
    }
  }

  const summary = {
    story,
    rawDir,
    dryRun,
    chars: [],
    bgs: [],
    inserts: [],
    cutscenes: []
  };

  // 1. Character poses (assets/raw_flow/char_poses/)
  const posesDir = path.join(rawDir, "char_poses");
  const libCharsDir = path.join(libraryDir, "chars", story);
  const projCharsDir = path.join(projectDir, "assets", "chars");

  for (const file of listFiles(posesDir)) {
    if (!/\.(png|jpg|jpeg|webp)$/i.test(file)) continue;
    const rawPath = path.join(posesDir, file);
    const qMeta = queueByFile.get(file.toLowerCase()) || {};
    const parsed = parsePoseFilename(file);
    const charId = qMeta.charId || parsed.charId;

    if (parsed.isGrid || qMeta.grid) {
      const gridSpec = qMeta.grid || gridDefault;
      if (dryRun) {
        summary.chars.push({ charId, pose: `grid(${gridSpec})`, rawPath, keyType: qMeta.chromaBg || "auto", heightRatio: 1.0 });
        continue;
      }
      const tmpGridDir = fs.mkdtempSync(path.join(os.tmpdir(), "flow-grid-"));
      try {
        const cells = await sliceGridImage(rawPath, gridSpec, tmpGridDir, qMeta.gridPoses || []);
        for (const cell of cells) {
          const outName = cell.pose === "idle" ? `${charId}_idle.png` : `${charId}_${cell.pose}.png`;
          const libOut = path.join(libCharsDir, outName);
          const norm = await normalizeCharacterPose(cell.filePath, libOut, {
            pose: cell.pose,
            age: qMeta.age,
            chromaBg: qMeta.chromaBg || opts.chroma,
            useRembg: opts.useRembg
          });
          fs.mkdirSync(projCharsDir, { recursive: true });
          const projOut = path.join(projCharsDir, outName);
          fs.copyFileSync(libOut, projOut);
          if (cell.pose === "idle") {
            fs.copyFileSync(libOut, path.join(libCharsDir, `${charId}.png`));
            fs.copyFileSync(libOut, path.join(projCharsDir, `${charId}.png`));
          }
          summary.chars.push({
            charId,
            pose: cell.pose,
            age: qMeta.age || "adult",
            rawPath,
            libraryPath: libOut,
            projectPath: projOut,
            ...norm
          });
        }
      } finally {
        fs.rmSync(tmpGridDir, { recursive: true, force: true });
      }
      continue;
    }

    const pose = qMeta.pose || parsed.pose || "idle";
    const outName = `${charId}_${pose}.png`;
    const libOut = path.join(libCharsDir, outName);
    const projOut = path.join(projCharsDir, outName);

    if (dryRun) {
      summary.chars.push({
        charId,
        pose,
        age: qMeta.age || "adult",
        rawPath,
        libraryPath: libOut,
        projectPath: projOut,
        keyType: qMeta.chromaBg || "auto",
        heightRatio: Number(qMeta.heightRatio ?? DEFAULT_HEIGHT_RATIOS[pose] ?? 1.0),
        handAnchor: qMeta.handAnchor || DEFAULT_HAND_ANCHORS[pose] || DEFAULT_HAND_ANCHORS.idle
      });
      continue;
    }

    const norm = await normalizeCharacterPose(rawPath, libOut, {
      pose,
      age: qMeta.age,
      heightRatio: qMeta.heightRatio,
      handAnchor: qMeta.handAnchor,
      chromaBg: qMeta.chromaBg || opts.chroma,
      useRembg: opts.useRembg
    });
    fs.mkdirSync(projCharsDir, { recursive: true });
    fs.copyFileSync(libOut, projOut);
    if (pose === "idle") {
      fs.copyFileSync(libOut, path.join(libCharsDir, `${charId}.png`));
      fs.copyFileSync(libOut, path.join(projCharsDir, `${charId}.png`));
    }
    summary.chars.push({
      charId,
      pose,
      age: qMeta.age || "adult",
      rawPath,
      libraryPath: libOut,
      projectPath: projOut,
      ...norm
    });
  }

  // 2. Backgrounds (assets/raw_flow/bgs/) — re-encode via sharp to guarantee genuine JPG/PNG (Flow often serves WebP bytes)
  const sharp = !dryRun ? await loadSharp() : null;
  const bgsDir = path.join(rawDir, "bgs");
  const destBgsDir = path.join(projectDir, "assets", "bgs");
  for (const file of listFiles(bgsDir)) {
    if (!/\.(jpg|jpeg|png|webp)$/i.test(file)) continue;
    const rawPath = path.join(bgsDir, file);
    const id = path.basename(file, path.extname(file));
    const ext = path.extname(file).toLowerCase();
    const outExt = ext === ".png" ? ".png" : ".jpg";
    const destPath = path.join(destBgsDir, `${id}${outExt}`);
    if (!dryRun) {
      fs.mkdirSync(destBgsDir, { recursive: true });
      const pipe = sharp(rawPath);
      if (outExt === ".png") await pipe.png().toFile(destPath);
      else await pipe.jpeg({ quality: 92, mozjpeg: true }).toFile(destPath);
    }
    summary.bgs.push({ id, rawPath, destPath });
  }

  // 3. Prop Inserts (assets/raw_flow/inserts/) — re-encode via sharp to guarantee genuine JPG/PNG
  const insertsDir = path.join(rawDir, "inserts");
  const destInsertsDir = path.join(projectDir, "assets", "inserts");
  for (const file of listFiles(insertsDir)) {
    if (!/\.(jpg|jpeg|png|webp)$/i.test(file)) continue;
    const rawPath = path.join(insertsDir, file);
    const id = path.basename(file, path.extname(file));
    const ext = path.extname(file).toLowerCase();
    const outExt = ext === ".png" ? ".png" : ".jpg";
    const destPath = path.join(destInsertsDir, `${id}${outExt}`);
    if (!dryRun) {
      fs.mkdirSync(destInsertsDir, { recursive: true });
      const pipe = sharp(rawPath);
      if (outExt === ".png") await pipe.png().toFile(destPath);
      else await pipe.jpeg({ quality: 92, mozjpeg: true }).toFile(destPath);
    }
    summary.inserts.push({ id, rawPath, destPath });
  }

  // 4. Video Cutscenes (assets/raw_flow/cutscenes/)
  const cutscenesDir = path.join(rawDir, "cutscenes");
  const destCutscenesDir = path.join(projectDir, "assets", "cutscenes");
  for (const file of listFiles(cutscenesDir)) {
    if (!/\.(mp4|mov|webm)$/i.test(file)) continue;
    const rawPath = path.join(cutscenesDir, file);
    const qMeta = queueByFile.get(file.toLowerCase()) || {};
    const id = qMeta.cutsceneId || path.basename(file, path.extname(file));
    const destPath = path.join(destCutscenesDir, `${id}${path.extname(file).toLowerCase()}`);
    if (!dryRun) {
      fs.mkdirSync(destCutscenesDir, { recursive: true });
      fs.copyFileSync(rawPath, destPath);
    }
    summary.cutscenes.push({ id, tier: qMeta.tier || "standard", rawPath, destPath });
  }

  // 5. Update asset-library/manifest.json non-destructively
  const manifestPath = path.join(libraryDir, "manifest.json");
  if (!dryRun) {
    const manifest = loadOrInitManifest(manifestPath);
    if (!Array.isArray(manifest.chars)) manifest.chars = [];
    if (!Array.isArray(manifest.bgs)) manifest.bgs = [];
    if (!Array.isArray(manifest.inserts)) manifest.inserts = [];
    if (!Array.isArray(manifest.cutscenes)) manifest.cutscenes = [];

    for (const ch of summary.chars) {
      let entry = manifest.chars.find((c) => c.id === ch.charId && c.group === story);
      if (!entry) {
        entry = {
          id: ch.charId,
          group: story,
          age: ch.age || "adult",
          file: `chars/${story}/${ch.charId}.png`,
          poses: {},
          posesMeta: {}
        };
        manifest.chars.push(entry);
      }
      if (!entry.poses) entry.poses = {};
      if (!entry.posesMeta) entry.posesMeta = {};
      const relFile = `chars/${story}/${ch.charId}_${ch.pose}.png`;
      entry.poses[ch.pose] = relFile;
      entry.posesMeta[ch.pose] = {
        file: relFile,
        heightRatio: ch.heightRatio,
        handAnchor: ch.handAnchor,
        baselineY: ch.baselineY ?? Number((FEET_BASELINE_Y / CHAR_CANVAS_H).toFixed(4)),
        canvas: ch.canvas || [CHAR_CANVAS_W, CHAR_CANVAS_H],
        chromaKey: ch.keyType
      };
    }

    for (const bg of summary.bgs) {
      if (!manifest.bgs.some((b) => b.id === bg.id)) {
        manifest.bgs.push({ id: bg.id, story, file: `bgs/${path.basename(bg.destPath)}` });
      }
    }
    for (const ins of summary.inserts) {
      if (!manifest.inserts.some((x) => x.id === ins.id)) {
        manifest.inserts.push({ id: ins.id, story, file: `inserts/${path.basename(ins.destPath)}` });
      }
    }
    for (const cs of summary.cutscenes) {
      if (!manifest.cutscenes.some((x) => x.id === cs.id)) {
        manifest.cutscenes.push({ id: cs.id, story, tier: cs.tier, file: `cutscenes/${path.basename(cs.destPath)}` });
      }
    }

    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  }

  // 6. Generate qa_assets_sheet.html
  const sheetPath = path.resolve(opts.sheetOut || path.join(projectDir, "qa_assets_sheet.html"));
  if (!dryRun) {
    const html = generateQaAssetsSheetHtml(summary, { sheetPath });
    fs.writeFileSync(sheetPath, html, "utf8");
  }

  return { ...summary, manifestPath, sheetPath };
}

function parseCliArgs(argv) {
  const opts = {
    rawDir: "",
    queue: "",
    story: "",
    projectDir: ".",
    libraryDir: "",
    grid: "2x2",
    chroma: "",
    useRembg: false,
    dryRun: false,
    sheetOut: ""
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--raw-dir") opts.rawDir = argv[++i];
    else if (a === "--queue") opts.queue = argv[++i];
    else if (a === "--story") opts.story = argv[++i];
    else if (a === "--project-dir") opts.projectDir = argv[++i];
    else if (a === "--library-dir") opts.libraryDir = argv[++i];
    else if (a === "--grid") opts.grid = argv[++i];
    else if (a === "--chroma") opts.chroma = argv[++i];
    else if (a === "--use-rembg") opts.useRembg = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--sheet-out") opts.sheetOut = argv[++i];
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node ingest-flow.mjs --raw-dir assets/raw_flow --story <slug> [--queue flow-queue.json] [--project-dir .] [--library-dir asset-library] [--grid 2x2|3x2] [--chroma #00FF00|#FF00FF] [--use-rembg] [--dry-run]"
      );
      process.exit(0);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const res = await ingestFlowAssets(opts);
  console.log(
    `[ingest-flow${res.dryRun ? " DRY-RUN" : ""}] story=${res.story} | chars=${res.chars.length} | bgs=${res.bgs.length} | inserts=${res.inserts.length} | cutscenes=${res.cutscenes.length}`
  );
  if (!res.dryRun) {
    console.log(`  Manifest : ${res.manifestPath}`);
    console.log(`  QA Sheet : ${res.sheetPath}`);
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error(`[ingest-flow] Fatal error: ${err.message}`);
    process.exit(1);
  });
}
