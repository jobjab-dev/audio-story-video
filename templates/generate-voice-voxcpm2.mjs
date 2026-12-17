#!/usr/bin/env node
/**
 * generate-voice-voxcpm2.mjs — Production 1-Command RunPod GPU Voice Cloning (openbmb/VoxCPM2)
 *
 * Commercial-safe (Apache-2.0), 48 kHz studio output, Ultimate Cloning from the user's
 * permanent locked voice profile (`myvoice/voice-profile.json` + `myvoice/narrator_ref.wav`).
 *
 * Supports:
 *   - Long-form stories (15 min – 4+ hours): outputs `audio/<slug>_full.m4a` + `audio/chunks/part01.m4a..partNN.m4a` (300s chunks)
 *   - Dedicated Shorts (`--short short01`): outputs `audio/chunks/short01.m4a` directly
 *   - `--dry-run`: quotes chunk count, est. duration, est. THB cost, and candidate GPUs ($0.00 spent)
 *   - `--cleanup`: terminates any leftover `hf-voice-*` RunPod pods
 *
 * Usage:
 *   node scripts/generate-voice-voxcpm2.mjs --project stories/<slug> --dry-run
 *   node scripts/generate-voice-voxcpm2.mjs --project stories/<slug> --in stories/<slug>/script/<slug>_tts.txt
 *   node scripts/generate-voice-voxcpm2.mjs --project stories/<slug> --in stories/<slug>/script/<slug>_short01_tts.txt --short short01
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const ENV_RUNPOD_PATH = path.join(WORKSPACE_ROOT, ".env.runpod");
const DEFAULT_PROFILE_PATH = path.join(WORKSPACE_ROOT, "myvoice", "voice-profile.json");
const RUNPOD_API_BASE = "https://api.runpod.io/v2";
const THB_PER_USD = 35;
const IMAGE_CU124 = "runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04";

const COMMUNITY_GPU_PRIORITY = [
  "NVIDIA GeForce RTX 4090",
  "NVIDIA GeForce RTX 3090",
  "NVIDIA RTX 4000 Ada Generation",
  "NVIDIA RTX A4500",
  "NVIDIA L4",
  "NVIDIA RTX A4000"
];

const SECURE_GPU_PRIORITY = [
  "NVIDIA RTX 4000 Ada Generation",
  "NVIDIA RTX A4500",
  "NVIDIA L4",
  "NVIDIA GeForce RTX 3090",
  "NVIDIA RTX A4000"
];

const THAI_WORD_SEGMENTER =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("th", { granularity: "word" })
    : null;

const THAI_CLAUSE_CONNECTORS = new Set([
  "และ", "แต่", "จึง", "เพื่อ", "จน", "จนกระทั่ง", "ก่อน", "ก่อนจะ", "เมื่อ", "พอ",
  "ราวกับ", "โดย", "พร้อม", "พร้อมทั้ง", "พร้อมกับ", "เพราะ", "หาก", "ถ้า", "แม้",
  "ส่วน", "ฝ่าย", "หรือ", "ซึ่ง", "แล้ว", "กลับ", "ด้วย", "ท่ามกลาง", "ในขณะที่", "ทว่า"
]);

const THAI_DANGLING_PREFIXES = new Set([
  "ของ", "ที่", "ว่า", "อัน", "อย่าง", "ความ", "การ", "พระ", "นาง", "ท้าว", "เจ้า",
  "ท่าน", "ผู้", "ไม่", "ได้", "จะ", "กำลัง", "ค่อย", "ค่อยค่อย", "ใน", "บน", "จาก",
  "สู่", "แห่ง", "กับ", "พวก", "องค์", "เหล่า"
]);

const THAI_CLAUSE_STARTER_RE =
  /^(?:บน|ใน|ที่|เมื่อ|พอ|หาก|ถ้า|ส่วน|ฝ่าย|พวก|นาง|พระ|ท้าว|องค์|เจ้าชาย|ท่าน|แต่|แล้ว)/;
const THAI_DANGLING_END_RE = /(?:ว่า|ๆ|ค่อยค่อย)$/;
const THAI_QUOTATIVE_END_RE = /(?:ว่า|กล่าวว่า|ตรัสว่า|ตรัสสั่งว่า|เอ่ยว่า|ทูลว่า|ในใจว่า)$/;

/**
 * Split an unbroken Thai clause (> maxChars) at a natural Thai word/clause boundary
 * using Intl.Segmenter("th"), avoiding mid-word chops and dangling prefixes.
 */
export function splitLongThaiClause(clause, maxChars = 100) {
  const clean = String(clause || "").trim();
  if (!clean || clean.length <= maxChars) return clean ? [clean] : [];

  const words = THAI_WORD_SEGMENTER
    ? [...THAI_WORD_SEGMENTER.segment(clean)].map((s) => s.segment).filter(Boolean)
    : [...clean];

  const out = [];
  let startIdx = 0;

  while (startIdx < words.length) {
    let curLen = 0;
    let bestEnd = startIdx;
    let bestScore = -1;
    let endIdx = startIdx;

    while (endIdx < words.length) {
      const w = words[endIdx];
      if (curLen + w.length > maxChars) break;
      curLen += w.length;
      endIdx++;

      if (endIdx < words.length) {
        const nextWord = words[endIdx];
        const prevWord = words[endIdx - 1];
        let score = 1;
        if (curLen >= Math.floor(maxChars * 0.4) && THAI_CLAUSE_CONNECTORS.has(nextWord)) {
          score = 3;
        } else if (curLen >= Math.floor(maxChars * 0.5) && !THAI_DANGLING_PREFIXES.has(prevWord)) {
          score = 2;
        }
        if (score >= bestScore) {
          bestScore = score;
          bestEnd = endIdx;
        }
      } else {
        bestEnd = endIdx;
        bestScore = 99;
      }
    }

    if (endIdx === startIdx) {
      // Single segmented token itself exceeds maxChars: fallback slice
      const longTok = words[startIdx];
      for (let s = 0; s < longTok.length; s += maxChars) {
        const part = longTok.slice(s, s + maxChars).trim();
        if (part) out.push(part);
      }
      startIdx++;
      continue;
    }

    const cutAt = bestEnd > startIdx ? bestEnd : endIdx;
    const piece = words.slice(startIdx, cutAt).join("").trim();
    if (piece) out.push(piece);
    startIdx = cutAt;
  }

  return out;
}

/**
 * Split a pronunciation-locked Thai TTS script into natural chunks <= maxChars,
 * using Thai word/clause-aware splitting, anti-stranding packing, orphan tail
 * rebalancing, and 3-tier pauses (clause / sentence / paragraph).
 */
export function chunkThaiNarrationText(
  rawText,
  {
    maxChars = 100,
    pauseClauseSec,
    pauseSentenceSec = 0.3,
    pauseParagraphSec = 0.7
  } = {}
) {
  const normalized = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const effClausePause =
    pauseClauseSec != null && Number.isFinite(Number(pauseClauseSec))
      ? Number(pauseClauseSec)
      : Math.min(Number(pauseSentenceSec), 0.14);

  const paragraphs = normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  let idx = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const lines = paragraphs[pIdx]
      .split(/\n+/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    const paraSubChunks = [];
    for (const line of lines) {
      if (line.length <= maxChars) {
        paraSubChunks.push({ text: line, breakKind: "sentence" });
        continue;
      }

      const linePieces = [];
      const tokens = line.split(" ").filter(Boolean);
      let cur = "";

      const flushCur = (overrideKind = null) => {
        if (!cur) return;
        const kind = overrideKind || (THAI_QUOTATIVE_END_RE.test(cur) ? "clause" : "sentence");
        linePieces.push({ text: cur, breakKind: kind });
        cur = "";
      };

      for (const tok of tokens) {
        if (!cur) {
          if (tok.length <= maxChars) {
            cur = tok;
          } else {
            const parts = splitLongThaiClause(tok, maxChars);
            for (let pi = 0; pi < parts.length; pi++) {
              if (pi < parts.length - 1) {
                linePieces.push({ text: parts[pi], breakKind: "clause" });
              } else {
                cur = parts[pi];
              }
            }
          }
          continue;
        }

        const candLen = cur.length + 1 + tok.length;
        const wouldStrandStarter =
          cur.length >= Math.floor(maxChars * 0.62) &&
          candLen > Math.floor(maxChars * 0.85) &&
          (tok.length <= 28 || THAI_CLAUSE_STARTER_RE.test(tok) || THAI_DANGLING_END_RE.test(tok));

        if (candLen <= maxChars && !wouldStrandStarter) {
          cur = `${cur} ${tok}`;
        } else {
          flushCur();
          if (tok.length <= maxChars) {
            cur = tok;
          } else {
            const parts = splitLongThaiClause(tok, maxChars);
            for (let pi = 0; pi < parts.length; pi++) {
              if (pi < parts.length - 1) {
                linePieces.push({ text: parts[pi], breakKind: "clause" });
              } else {
                cur = parts[pi];
              }
            }
          }
        }
      }
      flushCur("sentence");

      // Rebalance tiny orphan tail (< 26 chars) with preceding chunk so it stays natural and <= maxChars
      if (linePieces.length >= 2) {
        const last = linePieces[linePieces.length - 1];
        const prev = linePieces[linePieces.length - 2];
        if (last.text.length < 26 && prev.text.length > 45) {
          const combined = `${prev.text} ${last.text}`;
          if (combined.length <= maxChars) {
            linePieces.splice(linePieces.length - 2, 2, { text: combined, breakKind: last.breakKind });
          } else {
            const targetMid = Math.ceil(combined.length / 2);
            // Try nearest space boundary where both halves <= maxChars
            let bestSpace = -1;
            let bestDist = Infinity;
            for (let si = 0; si < combined.length; si++) {
              if (combined[si] !== " ") continue;
              const leftLen = si;
              const rightLen = combined.length - si - 1;
              if (leftLen >= 26 && rightLen >= 26 && leftLen <= maxChars && rightLen <= maxChars) {
                const dist = Math.abs(leftLen - targetMid);
                if (dist < bestDist) {
                  bestDist = dist;
                  bestSpace = si;
                }
              }
            }
            if (bestSpace > 0) {
              const leftTxt = combined.slice(0, bestSpace).trim();
              const rightTxt = combined.slice(bestSpace + 1).trim();
              linePieces.splice(
                linePieces.length - 2,
                2,
                { text: leftTxt, breakKind: THAI_QUOTATIVE_END_RE.test(leftTxt) ? "clause" : "sentence" },
                { text: rightTxt, breakKind: last.breakKind }
              );
            } else {
              const reSplit = splitLongThaiClause(combined, Math.min(maxChars, Math.max(targetMid + 12, 40)));
              if (reSplit.length === 2 && reSplit[0].length <= maxChars && reSplit[1].length <= maxChars) {
                linePieces.splice(
                  linePieces.length - 2,
                  2,
                  { text: reSplit[0], breakKind: "clause" },
                  { text: reSplit[1], breakKind: last.breakKind }
                );
              }
            }
          }
        }
      }

      if (linePieces.length > 0) {
        linePieces[linePieces.length - 1].breakKind = "sentence";
        paraSubChunks.push(...linePieces);
      }
    }

    for (let cIdx = 0; cIdx < paraSubChunks.length; cIdx++) {
      const item = paraSubChunks[cIdx];
      const isLastInPara = cIdx === paraSubChunks.length - 1;
      const isVeryLast = pIdx === paragraphs.length - 1 && isLastInPara;
      const pauseAfterSec = isVeryLast
        ? 0
        : isLastInPara
          ? pauseParagraphSec
          : item.breakKind === "clause"
            ? effClausePause
            : pauseSentenceSec;
      chunks.push({
        index: idx++,
        text: item.text,
        pauseAfterSec
      });
    }
  }

  return chunks;
}

/**
 * Empirical single-worker RTF, VRAM tier, and safe parallel worker count for openbmb/VoxCPM2.
 */
export function getGpuVoicePerf(gpuId = "", requestedWorkers = "auto", chunkCount = 999) {
  const id = String(gpuId || "").toLowerCase();
  let spec = { vramGb: 24, singleRtf: 0.95, parallelEff: 1.65 };
  if (id.includes("4090")) spec = { vramGb: 24, singleRtf: 0.62, parallelEff: 1.72 };
  else if (id.includes("3090")) spec = { vramGb: 24, singleRtf: 0.95, parallelEff: 1.68 };
  else if (id.includes("4000 ada")) spec = { vramGb: 20, singleRtf: 0.85, parallelEff: 1.68 };
  else if (id.includes("a4500")) spec = { vramGb: 20, singleRtf: 1.25, parallelEff: 1.65 };
  else if (id.includes("a5000")) spec = { vramGb: 24, singleRtf: 1.05, parallelEff: 1.68 };
  else if (id.includes("l40") || id.includes("a100") || id.includes("h100") || id.includes("a6000")) {
    spec = { vramGb: 48, singleRtf: 0.55, parallelEff: 2.3 };
  } else if (id.includes("l4")) spec = { vramGb: 24, singleRtf: 1.05, parallelEff: 1.65 };
  else if (id.includes("a4000")) spec = { vramGb: 16, singleRtf: 1.35, parallelEff: 1.0 };

  let workers = 1;
  if (chunkCount < 6) {
    workers = 1;
  } else {
    const reqNum = Number(requestedWorkers);
    if (Number.isInteger(reqNum) && reqNum >= 1 && reqNum <= 3) {
      workers = Math.max(1, Math.min(3, reqNum, Math.max(1, Math.floor(chunkCount / 3))));
    } else {
      workers = spec.vramGb >= 36 ? 3 : spec.vramGb >= 19 ? 2 : 1;
    }
  }

  const speedup =
    workers <= 1
      ? 1.0
      : workers === 2
        ? Math.max(1.0, spec.parallelEff)
        : Math.max(1.0, Math.min(2.4, spec.parallelEff * 1.32));
  const effectiveRtf = Number((spec.singleRtf / speedup).toFixed(3));
  return {
    vramGb: spec.vramGb,
    singleRtf: spec.singleRtf,
    workers,
    effectiveRtf
  };
}

/**
 * Attach canonical Thai displayText to each TTS chunk by reverse-mapping story pronunciation.json
 * (longest-first) so built-in exact transcripts keep clean dictionary Thai spelling.
 */
export function attachDisplayTexts(chunks, pronunciationPath = "") {
  let revPairs = [];
  if (pronunciationPath && fs.existsSync(pronunciationPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(pronunciationPath, "utf8"));
      const map = raw?.replacements && typeof raw.replacements === "object" ? raw.replacements : raw;
      if (map && typeof map === "object") {
        const seenPhonetic = new Set();
        for (const [canon, phon] of Object.entries(map)) {
          if (!canon || !phon || typeof phon !== "string" || canon === phon || canon.startsWith("_") || canon === "ignoreAudit") continue;
          if (seenPhonetic.has(phon)) continue;
          seenPhonetic.add(phon);
          revPairs.push([phon, canon]);
        }
        revPairs.sort((a, b) => b[0].length - a[0].length);
      }
    } catch {
      revPairs = [];
    }
  }
  return chunks.map((c) => {
    let display = String(c.displayText || c.text || "");
    for (const [phon, canon] of revPairs) {
      if (display.includes(phon)) display = display.split(phon).join(canon);
    }
    return { ...c, displayText: display };
  });
}

/**
 * Estimate audio duration, RunPod GPU runtime (including container/model setup),
 * and USD/THB cost for openbmb/VoxCPM2 on RunPod GPU (supports multi-GPU --gpus).
 */
export function estimateVoiceJob(chunks, hourlyUsd = 0.34, gpuOpts = {}) {
  const totalChars = chunks.reduce((acc, c) => acc + c.text.length, 0);
  const nonWsChars = chunks.reduce((acc, c) => acc + c.text.replace(/\s+/g, "").length, 0);
  const pauseSec = chunks.reduce((acc, c) => acc + (Number(c.pauseAfterSec) || 0), 0);
  // Empirical Thai VoxCPM2 narration speed ~760 non-whitespace chars/min + pauses
  const estAudioMin = Number(((nonWsChars / 760) + pauseSec / 60).toFixed(2));
  const gpuId = gpuOpts?.gpuId || (hourlyUsd >= 0.3 ? "NVIDIA GeForce RTX 4090" : "NVIDIA GeForce RTX 3090");

  let gpuCount = 1;
  const reqGpus = gpuOpts?.gpus ?? 1;
  if (String(reqGpus).toLowerCase() === "auto") {
    if (estAudioMin >= 60 && chunks.length >= 32) gpuCount = 4;
    else if (estAudioMin >= 30 && chunks.length >= 16) gpuCount = 2;
    else gpuCount = 1;
  } else {
    const parsed = Number(reqGpus);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 4) {
      gpuCount = Math.max(1, Math.min(4, parsed, Math.max(1, Math.floor(chunks.length / 6))));
    }
  }

  const perGpuChunks = Math.max(1, Math.floor(chunks.length / gpuCount));
  const perf = getGpuVoicePerf(gpuId, gpuOpts?.workers ?? "auto", perGpuChunks);
  const gpuScale = gpuCount <= 1 ? 1.0 : gpuCount === 2 ? 1.88 : gpuCount === 3 ? 2.75 : 3.55;
  const effectiveRtf = Number((perf.effectiveRtf / gpuScale).toFixed(3));
  const totalWorkers = perf.workers * gpuCount;
  const setupMin = totalWorkers > 1 ? 3.2 : 2.5;
  const estGpuMin = Number((estAudioMin * effectiveRtf + setupMin).toFixed(1));
  const estCostUsd = Number(((hourlyUsd * gpuCount * estGpuMin) / 60).toFixed(4));
  const estCostThb = Number((estCostUsd * THB_PER_USD).toFixed(2));
  return {
    totalChars,
    nonWsChars,
    chunkCount: chunks.length,
    estAudioMin,
    estGpuMin,
    estCostUsd,
    estCostThb,
    workers: perf.workers,
    gpus: gpuCount,
    totalWorkers,
    effectiveRtf,
    gpuId
  };
}

/**
 * Return the self-contained Python worker script executed inside the RunPod CUDA container.
 */
export function buildVoxCpm2WorkerScript() {
  return `#!/usr/bin/env python3
"""
voxcpm2_worker.py — Production RunPod GPU Narrator Voice Synthesis (openbmb/VoxCPM2, Apache-2.0, 48kHz)
"""
import gc, json, os, re, shutil, subprocess, sys, time, traceback
from pathlib import Path

os.environ["PYTHONUNBUFFERED"] = "1"
try:
    sys.stdout.reconfigure(line_buffering=True)
except Exception:
    pass

WORK_DIR = Path("/workspace/work")
OUT_DIR = Path("/workspace/voice_out")
CHUNK_DIR = Path("/workspace/voice_chunks")
SCRATCH_DIR = Path("/tmp/vox_job")

INNER_SCRIPT = r'''
import gc, inspect, json, multiprocessing as mp, os, queue, re, shutil, subprocess, sys, time, traceback
from pathlib import Path

os.environ["PYTHONUNBUFFERED"] = "1"
try:
    sys.stdout.reconfigure(line_buffering=True)
except Exception:
    pass

import numpy as np
import soundfile as sf
import torch


def make_fp16_dir(src_dir, dst_dir="/tmp/vox_job/voxcpm2_fp16"):
    if os.path.exists(dst_dir):
        shutil.rmtree(dst_dir)
    os.makedirs(dst_dir, exist_ok=True)
    for name in os.listdir(src_dir):
        src = os.path.join(src_dir, name)
        dst = os.path.join(dst_dir, name)
        if name == "config.json":
            c = json.load(open(src, encoding="utf-8"))
            c["dtype"] = "float16"
            json.dump(c, open(dst, "w", encoding="utf-8"), indent=2)
        else:
            os.symlink(src, dst)
    return dst_dir


def is_valid_wave(w):
    if w is None or len(w) < 1000:
        return False
    arr = np.asarray(w, dtype=np.float32)
    return bool(np.isfinite(arr).all() and float(np.max(np.abs(arr))) > 1e-4)


def format_vox_texts(ref_text, target_text):
    r_clean = str(ref_text or "").strip()
    safe_ref = (r_clean + " ") if r_clean else ""
    safe_target = str(target_text or "").strip() + " "
    return safe_ref, safe_target


def compute_thai_min_len(text):
    non_ws = len(re.sub(r"\\s+", "", str(text or "")))
    if non_ws <= 0:
        return 2
    sec_per_char = 0.052 if non_ws >= 15 else 0.045
    step_sec = 0.16
    return max(2, min(80, int(round((non_ws * sec_per_char) / step_sec))))


def check_chunk_truncation(wav, sr, text):
    if wav is None:
        return True, "invalid_wave", {"active_dur": 0.0, "tail_quiet_sec": 0.0, "tail_ratio": 1.0, "non_ws": 0}
    arr = np.asarray(wav, dtype=np.float32).squeeze()
    if arr.ndim > 1:
        arr = arr.mean(axis=-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(arr))) if len(arr) else 0.0
    if len(arr) < 1000 or peak <= 1e-4:
        return True, "invalid_wave", {"active_dur": 0.0, "tail_quiet_sec": 0.0, "tail_ratio": 1.0, "non_ws": 0}
    non_ws = len(re.sub(r"\\s+", "", str(text or "")))
    thresh = max(peak * 0.015, 1e-4)
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) == 0:
        return True, "silent_wave", {"active_dur": 0.0, "tail_quiet_sec": 0.0, "tail_ratio": 1.0, "non_ws": non_ws}
    active_dur = (int(idx[-1]) - int(idx[0]) + 1) / float(sr)
    tail_quiet_sec = (len(arr) - 1 - int(idx[-1])) / float(sr)
    body = arr[int(idx[0]):int(idx[-1]) + 1]
    body_rms = float(np.sqrt(np.mean(body * body)))
    end_win = max(1, min(len(arr), int(0.06 * sr)))
    tail_rms = float(np.sqrt(np.mean(arr[-end_win:] ** 2)))
    tail_ratio = tail_rms / max(body_rms, 1e-6)
    reasons = []
    if non_ws >= 20 and active_dur < (non_ws * 0.056):
        reasons.append("too_short")
    if tail_quiet_sec < 0.025 and tail_ratio > 0.35:
        reasons.append("abrupt_tail")
    return bool(reasons), ",".join(reasons), {
        "active_dur": round(active_dur, 3),
        "tail_quiet_sec": round(tail_quiet_sec, 3),
        "tail_ratio": round(tail_ratio, 3),
        "non_ws": non_ws
    }


def _get_gen_sig_info(model):
    cached = getattr(model, "_gen_sig_info", None)
    if cached is not None:
        return cached
    try:
        sig = inspect.signature(model.generate)
        params = set(sig.parameters.keys())
        has_varkw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
        info = (params, has_varkw)
    except Exception:
        info = (set(), True)
    try:
        model._gen_sig_info = info
    except Exception:
        pass
    return info


def synthesize_chunk_guarded(
    model,
    text,
    ref_wav,
    ref_text,
    sr,
    cfg_value=2.0,
    steps=15,
    chunk_idx=0,
    active_denoise=False,
    max_attempts=4,
    yield_on_oom=False
):
    sig_params, has_varkw = _get_gen_sig_info(model)
    def supports(k):
        return has_varkw or (k in sig_params) or (len(sig_params) == 0)

    safe_ref, safe_target = format_vox_texts(ref_text, text)
    base_min_len = compute_thai_min_len(text)
    best_w = None
    best_score = -1e9
    last_err = None

    for attempt in range(max_attempts):
        kwargs = {
            "text": safe_target,
            "reference_wav_path": ref_wav,
            "inference_timesteps": steps
        }
        if attempt < 3 and safe_ref:
            kwargs["prompt_wav_path"] = ref_wav
            kwargs["prompt_text"] = safe_ref
        if attempt == 0:
            cur_min_len = base_min_len
            cur_cfg = cfg_value
            cur_seed = None
        elif attempt == 1:
            cur_min_len = base_min_len + 2
            cur_cfg = cfg_value
            cur_seed = 1009 + chunk_idx * 37 + attempt * 997
        elif attempt == 2:
            cur_min_len = base_min_len + 2
            cur_cfg = max(1.75, round(cfg_value - 0.2, 2))
            cur_seed = 1009 + chunk_idx * 37 + attempt * 997
        else:
            cur_min_len = base_min_len + 2
            cur_cfg = cfg_value
            cur_seed = 1009 + chunk_idx * 37 + attempt * 997

        kwargs["cfg_value"] = cur_cfg
        if supports("min_len"):
            kwargs["min_len"] = cur_min_len
        if supports("retry_badcase"):
            kwargs["retry_badcase"] = True
        if supports("denoise"):
            kwargs["denoise"] = bool(active_denoise)
        if cur_seed is not None and supports("seed"):
            kwargs["seed"] = cur_seed

        try:
            cand_w = model.generate(**kwargs)
        except Exception as ge:
            last_err = ge
            if yield_on_oom and is_cuda_oom(ge):
                return None, "OOM"
            gc.collect()
            torch.cuda.empty_cache()
            continue

        if is_valid_wave(cand_w):
            is_trunc, reason, m = check_chunk_truncation(cand_w, sr, text)
            score = (0.0 if is_trunc else 1000.0) + min(m["active_dur"], 30.0) - (m["tail_ratio"] * 2.0)
            if score > best_score:
                best_score = score
                best_w = cand_w
            if not is_trunc:
                return cand_w, None
            print(f"[VOXCPM2] [GUARD] chunk {chunk_idx+1} attempt {attempt+1}/{max_attempts} flagged ({reason}: dur={m['active_dur']}s, tail_q={m['tail_quiet_sec']}s, tail_r={m['tail_ratio']}) — retrying...")
        else:
            last_err = RuntimeError("Empty or NaN waveform")

    if best_w is not None:
        print(f"[VOXCPM2] [GUARD] chunk {chunk_idx+1} used best fallback candidate after {max_attempts} attempts")
        return best_w, None
    return None, last_err


def clean_chunk_wave(wav, sr, max_tail_sil=0.35):
    arr = np.asarray(wav, dtype=np.float32).squeeze()
    if arr.ndim > 1:
        arr = arr.mean(axis=-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(arr))) if len(arr) else 0.0
    if peak < 1e-5:
        return arr
    thresh = max(peak * 0.008, 1e-4)
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) > 0:
        pad_lead = int(0.03 * sr)
        pad_tail = int(min(max_tail_sil, 0.15) * sr)
        start = max(0, int(idx[0]) - pad_lead)
        end = min(len(arr), int(idx[-1]) + pad_tail)
        arr = arr[start:end]
    fade = min(int(0.015 * sr), len(arr) // 4)
    if fade > 1:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        arr[:fade] *= ramp
        arr[-fade:] *= ramp[::-1]
    return arr


def ffprobe_duration(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=True
    )
    return float(r.stdout.strip())


def ffmpeg_mean_db(path):
    r = subprocess.run(
        ["ffmpeg", "-i", str(path), "-af", "volumedetect", "-f", "null", "/dev/null"],
        capture_output=True, text=True
    )
    m = re.search(r"mean_volume:\\s*([-\\d.]+)\\s*dB", r.stderr or "")
    return float(m.group(1)) if m else None


def is_cuda_oom(err):
    msg = str(err or "").lower()
    return "out of memory" in msg or "cudaerrormemoryallocation" in msg


def load_vox_model(cands, ref_wav, ref_text, cfg_value, steps, probe_text, worker_id=0, use_denoiser=True):
    from voxcpm import VoxCPM
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
    last_err = None
    for cand in cands:
        try:
            active_denoise = bool(use_denoiser)
            try:
                print(f"[VOXCPM2] [w{worker_id}] Loading model from {cand} (load_denoiser={active_denoise}, optimize=False)...")
                m = VoxCPM.from_pretrained(cand, load_denoiser=active_denoise, optimize=False)
            except Exception as de:
                if active_denoise and not is_cuda_oom(de):
                    print(f"[VOXCPM2] [w{worker_id}] ZipEnhancer denoiser init failed ({de}) — falling back to load_denoiser=False")
                    active_denoise = False
                    m = VoxCPM.from_pretrained(cand, load_denoiser=False, optimize=False)
                else:
                    raise
            m._active_denoise = active_denoise
            if probe_text is not None:
                sr_p = int(m.tts_model.sample_rate)
                w0, probe_err = synthesize_chunk_guarded(
                    m,
                    probe_text,
                    ref_wav,
                    ref_text,
                    sr_p,
                    cfg_value=cfg_value,
                    steps=steps,
                    chunk_idx=0,
                    active_denoise=active_denoise,
                    max_attempts=4,
                    yield_on_oom=False
                )
                if is_valid_wave(w0):
                    return m, w0
                del m
                gc.collect()
                torch.cuda.empty_cache()
                last_err = probe_err or RuntimeError("Probe waveform invalid")
                continue
            return m, None
        except Exception as ie:
            last_err = ie
            print(f"[VOXCPM2] [w{worker_id}] Candidate {cand} failed: {ie}")
            gc.collect()
            torch.cuda.empty_cache()
            if worker_id > 0 and is_cuda_oom(ie):
                return None, "OOM"
    return None, last_err


def fmt_sec(sec):
    n = round(float(sec) * 100.0) / 100.0
    if float(n).is_integer():
        return str(int(n))
    return f"{n:.2f}".rstrip("0").rstrip(".")


def _vox_worker(worker_id, gpu_idx, slot_on_gpu, cands, cfg, task_q, result_q, remaining, fatal_q):
    try:
        if slot_on_gpu > 0:
            time.sleep(slot_on_gpu * 3.0)
        torch.cuda.set_device(gpu_idx)
        ref_wav = cfg["ref_wav"]
        ref_text = cfg["ref_text"]
        chunk_dir = Path(cfg["chunk_dir"])
        cfg_value = float(cfg.get("cfg_value", 2.0))
        steps = int(cfg.get("inference_timesteps", 15))
        use_denoiser = bool(cfg.get("denoise_ref", True))

        model, status = load_vox_model(cands, ref_wav, ref_text, cfg_value, steps, None, worker_id=worker_id, use_denoiser=use_denoiser)
        if model is None:
            if slot_on_gpu > 0 and status == "OOM":
                print(f"[VOXCPM2] Worker {worker_id} (gpu{gpu_idx}) OOM on load — yielding work to primary worker")
                return
            fatal_q.put((worker_id, f"Model load failed on gpu{gpu_idx}: {status}"))
            return

        sr = int(model.tts_model.sample_rate)
        while remaining.value > 0:
            try:
                idx, item = task_q.get(timeout=0.5)
            except queue.Empty:
                if remaining.value <= 0:
                    break
                continue

            w, gen_err = synthesize_chunk_guarded(
                model,
                item["text"],
                ref_wav,
                ref_text,
                sr,
                cfg_value=cfg_value,
                steps=steps,
                chunk_idx=idx,
                active_denoise=bool(getattr(model, "_active_denoise", False)),
                max_attempts=4,
                yield_on_oom=(slot_on_gpu > 0)
            )
            if gen_err == "OOM":
                print(f"[VOXCPM2] Worker {worker_id} (gpu{gpu_idx}) hit CUDA OOM on chunk {idx} — yielding remaining chunks")
                task_q.put((idx, item))
                break
            if w is None:
                fatal_q.put((worker_id, f"Chunk {idx} failed after 4 attempts: {gen_err}"))
                break

            cleaned = clean_chunk_wave(w, sr)
            tmp_path = chunk_dir / f"c{idx:04d}.tmp.wav"
            final_path = chunk_dir / f"c{idx:04d}.wav"
            sf.write(str(tmp_path), cleaned, sr)
            os.replace(str(tmp_path), str(final_path))
            dur_c = len(cleaned) / sr
            with remaining.get_lock():
                remaining.value -= 1
            result_q.put((idx, dur_c, sr, worker_id))

        del model
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as exc:
        fatal_q.put((worker_id, f"{exc}\\n{traceback.format_exc()}"))


def resolve_worker_count(req_workers, total_vram_gb, chunk_count):
    if chunk_count < 6:
        return 1
    try:
        req_int = int(req_workers)
        if 1 <= req_int <= 3:
            return max(1, min(3, req_int, max(1, chunk_count // 2)))
    except Exception:
        pass
    if total_vram_gb >= 36.0:
        return min(3, max(1, chunk_count // 3))
    if total_vram_gb >= 19.0:
        return 2
    return 1


def main():
    from huggingface_hub import snapshot_download

    cfg = json.loads(Path("/workspace/work/voice_job.json").read_text(encoding="utf-8"))
    ref_wav = cfg["ref_wav"]
    ref_text = cfg["ref_text"]
    chunks = cfg["chunks"]
    out_dir = Path(cfg["out_dir"])
    chunk_dir = Path(cfg["chunk_dir"])
    scratch_dir = Path(cfg["scratch_dir"])
    cfg_value = float(cfg.get("cfg_value", 2.0))
    steps = int(cfg.get("inference_timesteps", 15))
    target_lufs = float(cfg.get("target_lufs", -14.0))
    denoise_ref = bool(cfg.get("denoise_ref", True))
    denoise_output = bool(cfg.get("denoise_output", True))
    rnnoise_model = str(cfg.get("rnnoise_model", "") or "").strip()
    short_id = str(cfg.get("short_id", "") or "").strip()
    story_slug = str(cfg.get("story_slug", "story") or "story").strip()
    segment_sec = int(cfg.get("segment_sec", 300))
    req_workers = cfg.get("workers", "auto")

    out_dir.mkdir(parents=True, exist_ok=True)
    chunk_dir.mkdir(parents=True, exist_ok=True)
    scratch_dir.mkdir(parents=True, exist_ok=True)

    assert torch.cuda.is_available(), "CUDA GPU not detected!"
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
    gpu_count = max(1, int(torch.cuda.device_count()))
    gpu_name = torch.cuda.get_device_name(0)
    cap_major, cap_minor = torch.cuda.get_device_capability(0)
    total_vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
    workers_per_gpu = resolve_worker_count(req_workers, total_vram_gb, max(1, len(chunks) // gpu_count))
    num_workers = gpu_count * workers_per_gpu
    print(f"[VOXCPM2] GPU: {gpu_count}x {gpu_name} ({total_vram_gb:.1f} GB/gpu, sm_{cap_major}{cap_minor}) | torch {torch.__version__} | chunks={len(chunks)} | workers={num_workers} ({workers_per_gpu}/gpu)")

    t0 = time.time()
    base_dir = snapshot_download("openbmb/VoxCPM2")
    cands = [base_dir] if cap_major >= 8 else [make_fp16_dir(base_dir), base_dir]

    sr = 48000
    total_audio_sec = 0.0

    if num_workers <= 1:
        model, first_wav = load_vox_model(cands, ref_wav, ref_text, cfg_value, steps, chunks[0]["text"], worker_id=0, use_denoiser=denoise_ref)
        if model is None:
            raise RuntimeError(f"VoxCPM2 failed on all dtype candidates: {first_wav}")
        sr = int(model.tts_model.sample_rate)
        for i, item in enumerate(chunks):
            w = first_wav if i == 0 else None
            if w is None:
                w, gen_err = synthesize_chunk_guarded(
                    model,
                    item["text"],
                    ref_wav,
                    ref_text,
                    sr,
                    cfg_value=cfg_value,
                    steps=steps,
                    chunk_idx=i,
                    active_denoise=bool(getattr(model, "_active_denoise", False)),
                    max_attempts=4,
                    yield_on_oom=False
                )
                if w is None:
                    raise RuntimeError(f"Chunk {i} failed after 4 attempts: {gen_err}")
            cleaned = clean_chunk_wave(w, sr)
            tmp_path = chunk_dir / f"c{i:04d}.tmp.wav"
            final_path = chunk_dir / f"c{i:04d}.wav"
            sf.write(str(tmp_path), cleaned, sr)
            os.replace(str(tmp_path), str(final_path))
            dur_c = len(cleaned) / sr
            pause_s = float(item.get("pauseAfterSec", 0.0) or 0.0)
            total_audio_sec += dur_c + pause_s
            if (i + 1) <= 3 or (i + 1) % 5 == 0 or (i + 1) == len(chunks):
                el = time.time() - t0
                eff_rtf = el / max(total_audio_sec, 0.1)
                print(f"[VOXCPM2] chunk {i+1}/{len(chunks)} (w0) | chunk={dur_c:.1f}s | total_audio={total_audio_sec:.1f}s | rtf={eff_rtf:.2f}x | elapsed={el:.1f}s")
        del model
        gc.collect()
        torch.cuda.empty_cache()
    else:
        ctx = mp.get_context("spawn")
        task_q = ctx.Queue()
        result_q = ctx.Queue()
        fatal_q = ctx.Queue()
        remaining = ctx.Value("i", len(chunks))
        for i, item in enumerate(chunks):
            task_q.put((i, item))

        procs = []
        for wid in range(num_workers):
            gpu_idx = wid % gpu_count
            slot_on_gpu = wid // gpu_count
            p = ctx.Process(
                target=_vox_worker,
                args=(wid, gpu_idx, slot_on_gpu, cands, cfg, task_q, result_q, remaining, fatal_q)
            )
            p.start()
            procs.append(p)

        done_count = 0
        while done_count < len(chunks):
            try:
                idx, dur_c, w_sr, wid = result_q.get(timeout=1.0)
                sr = int(w_sr)
                done_count += 1
                pause_s = float(chunks[idx].get("pauseAfterSec", 0.0) or 0.0)
                total_audio_sec += dur_c + pause_s
                if done_count <= 3 or done_count % 5 == 0 or done_count == len(chunks):
                    el = time.time() - t0
                    eff_rtf = el / max(total_audio_sec, 0.1)
                    print(f"[VOXCPM2] done {done_count}/{len(chunks)} (w{wid}) | chunk={dur_c:.1f}s | total_audio={total_audio_sec:.1f}s | rtf={eff_rtf:.2f}x | elapsed={el:.1f}s")
            except queue.Empty:
                if not fatal_q.empty():
                    wid, msg = fatal_q.get_nowait()
                    for p in procs:
                        if p.is_alive():
                            p.terminate()
                    raise RuntimeError(f"Worker {wid} fatal error: {msg}")
                if all(not p.is_alive() for p in procs):
                    break

        for p in procs:
            p.join(timeout=30)
        if not fatal_q.empty():
            wid, msg = fatal_q.get_nowait()
            raise RuntimeError(f"Worker {wid} fatal error: {msg}")

    stitched_parts = []
    cue_timeline = []
    cur_sec = 0.0
    for i, item in enumerate(chunks):
        cpath = chunk_dir / f"c{i:04d}.wav"
        if not cpath.exists():
            raise RuntimeError(f"Missing synthesized chunk file: {cpath}")
        wav_i, file_sr = sf.read(str(cpath), dtype="float32")
        sr = int(file_sr)
        arr_i = np.asarray(wav_i, dtype=np.float32)
        dur_i = len(arr_i) / float(sr)
        disp_txt = str(item.get("displayText") or item.get("text") or "").replace("\\r", " ").replace("\\n", " ").strip()
        if disp_txt:
            cue_timeline.append((cur_sec, cur_sec + dur_i, disp_txt))
        stitched_parts.append(arr_i)
        cur_sec += dur_i
        pause_s = float(item.get("pauseAfterSec", 0.0) or 0.0)
        if pause_s > 0:
            stitched_parts.append(np.zeros(int(pause_s * sr), dtype=np.float32))
            cur_sec += pause_s

    full_wav = np.concatenate(stitched_parts)
    raw_wav_path = scratch_dir / "full_raw.wav"
    sf.write(str(raw_wav_path), full_wav, sr)

    compact_dir = out_dir / "transcripts" / "parts_compact"
    compact_dir.mkdir(parents=True, exist_ok=True)
    durations_map = {}

    use_rnnoise = False
    if denoise_output and rnnoise_model and Path(rnnoise_model).is_file():
        chk_arn = subprocess.run(["ffmpeg", "-hide_banner", "-h", "filter=arnndn"], capture_output=True, text=True)
        use_rnnoise = chk_arn.returncode == 0 and "Filter arnndn" in (chk_arn.stdout or "")
    if use_rnnoise:
        master_af = f"highpass=f=75,arnndn=m={rnnoise_model}:mix=0.95,loudnorm=I={target_lufs}:TP=-1.0:LRA=11"
        print(f"[VOXCPM2] Mastering audio with 48 kHz RNNoise ({rnnoise_model}) + loudnorm ({target_lufs} LUFS)")
    elif denoise_output:
        master_af = f"highpass=f=75,loudnorm=I={target_lufs}:TP=-1.0:LRA=11"
    else:
        master_af = f"loudnorm=I={target_lufs}:TP=-1.0:LRA=11"
    outputs = []
    if short_id:
        short_m4a = out_dir / f"{short_id}.m4a"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(raw_wav_path),
                "-af", master_af,
                "-ar", str(sr), "-ac", "1",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                str(short_m4a)
            ],
            check=True
        )
        s_dur = round(ffprobe_duration(short_m4a), 3)
        durations_map[short_id] = s_dur
        short_lines = [f"{fmt_sec(s)}-{fmt_sec(e)}|{t}" for (s, e, t) in cue_timeline]
        (compact_dir / f"{short_id}.txt").write_text("\\n".join(short_lines) + "\\n", encoding="utf-8")
        outputs.append({
            "file": short_m4a.name,
            "duration_sec": round(s_dur, 2),
            "sample_rate": sr,
            "mean_volume_db": ffmpeg_mean_db(short_m4a)
        })
    else:
        full_m4a = out_dir / f"{story_slug}_full.m4a"
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(raw_wav_path),
                "-af", master_af,
                "-ar", str(sr), "-ac", "1",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                str(full_m4a)
            ],
            check=True
        )
        full_dur = round(ffprobe_duration(full_m4a), 2)
        outputs.append({
            "file": full_m4a.name,
            "duration_sec": full_dur,
            "sample_rate": sr,
            "mean_volume_db": ffmpeg_mean_db(full_m4a)
        })
        chunks_out_dir = out_dir / "chunks"
        chunks_out_dir.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-i", str(full_m4a),
                "-f", "segment", "-segment_time", str(segment_sec),
                "-segment_start_number", "1",
                "-reset_timestamps", "1",
                "-c:a", "aac", "-b:a", "192k",
                str(chunks_out_dir / "part%02d.m4a")
            ],
            check=True
        )
        part_files = sorted(chunks_out_dir.glob("part*.m4a"))
        part_offset = 0.0
        for p_idx, p in enumerate(part_files, start=1):
            p_dur = round(ffprobe_duration(p), 3)
            pid = p.stem
            durations_map[pid] = p_dur
            p_start = part_offset
            p_end = part_offset + p_dur
            part_lines = []
            for (cs, ce, ct) in cue_timeline:
                if ce <= p_start or cs >= p_end:
                    continue
                ls = max(0.0, cs - p_start)
                le = min(p_dur, ce - p_start)
                if le - ls < 0.05:
                    continue
                part_lines.append(f"{fmt_sec(ls)}-{fmt_sec(le)}|{ct}")
            (compact_dir / f"{pid}.txt").write_text("\\n".join(part_lines) + "\\n", encoding="utf-8")
            part_offset = p_end
            outputs.append({
                "file": f"chunks/{p.name}",
                "duration_sec": round(p_dur, 2),
                "sample_rate": sr,
                "mean_volume_db": ffmpeg_mean_db(p)
            })

    (out_dir / "durations.json").write_text(json.dumps(durations_map, indent=2) + "\\n", encoding="utf-8")

    elapsed = round(time.time() - t0, 1)
    effective_rtf = round(elapsed / max(total_audio_sec, 1.0), 3)
    report = {
        "engine": "openbmb/VoxCPM2",
        "license": "Apache-2.0",
        "commercial_ok": True,
        "gpu": gpu_name,
        "gpus": gpu_count,
        "vram_gb": round(total_vram_gb, 1),
        "workers_per_gpu": workers_per_gpu,
        "workers": num_workers,
        "sample_rate": sr,
        "chunks": len(chunks),
        "elapsed_sec": elapsed,
        "effective_rtf": effective_rtf,
        "exact_transcripts": True,
        "outputs": outputs
    }
    (out_dir / "voice-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print("[VOXCPM2] Synthesis & mastering complete!")


if __name__ == "__main__":
    main()
'''

def run_cmd(cmd, label, check=True):
    print(f"[WORKER] {label}...")
    return subprocess.run(cmd, check=check).returncode

def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    CHUNK_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

    if shutil.which("uv") is None:
        run_cmd(["pip", "install", "-q", "uv"], "Installing uv", check=False)
    use_uv = shutil.which("uv") is not None

    venv_dir = "/tmp/venv_vox"
    venv_py = f"{venv_dir}/bin/python"
    if use_uv:
        run_cmd(["uv", "venv", "--python", sys.executable, venv_dir], "Creating /tmp/venv_vox (uv)")
        run_cmd(
            ["uv", "pip", "install", "--python", venv_py, "torch==2.6.0", "torchaudio==2.6.0", "--index-url", "https://download.pytorch.org/whl/cu124"],
            "Installing torch 2.6.0+cu124"
        )
        run_cmd(
            ["uv", "pip", "install", "--python", venv_py, "voxcpm", "soundfile", "librosa", "huggingface_hub"],
            "Installing voxcpm"
        )
    else:
        run_cmd([sys.executable, "-m", "venv", venv_dir], "Creating /tmp/venv_vox")
        run_cmd(
            [venv_py, "-m", "pip", "install", "-q", "torch==2.6.0", "torchaudio==2.6.0", "--index-url", "https://download.pytorch.org/whl/cu124"],
            "Installing torch 2.6.0+cu124"
        )
        run_cmd([venv_py, "-m", "pip", "install", "-q", "voxcpm", "soundfile", "librosa", "huggingface_hub"], "Installing voxcpm")

    inner_path = SCRATCH_DIR / "run_voxcpm2.py"
    inner_path.write_text(INNER_SCRIPT, encoding="utf-8")
    run_cmd([venv_py, "-u", str(inner_path)], "Running VoxCPM2 synthesis")

    remote = os.environ.get("RCLONE_REMOTE", "").strip()
    remote_dir = os.environ.get("REMOTE_OUT_DIR", "").strip()
    if remote and remote_dir:
        dest = f"{remote}:{remote_dir}"
        run_cmd(["rclone", "copy", str(OUT_DIR), dest, "--transfers", "4"], f"Uploading voice outputs -> {dest}")
    print("[RUNPOD-VOX-DONE] ALL_AUDIO_READY")

if __name__ == "__main__":
    main()
`;
}

function parseArgs(argv) {
  const opts = {
    mode: "run",
    projectDir: "",
    projectSlug: "",
    inputScript: "",
    outDir: "",
    shortId: "",
    profilePath: DEFAULT_PROFILE_PATH,
    gpu: "auto",
    cloud: "ALL",
    maxPrice: 0.6,
    maxHours: 1.5,
    disk: 50,
    segmentSec: 300,
    workers: "auto",
    gpus: "auto",
    rcloneRemote: "",
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--cleanup") opts.mode = "cleanup";
    else if (a === "--project" && argv[i + 1]) {
      const raw = argv[++i];
      let pDir = path.resolve(raw);
      if (!fs.existsSync(pDir)) {
        const cand = path.resolve(WORKSPACE_ROOT, "stories", raw);
        if (fs.existsSync(cand)) pDir = cand;
      }
      opts.projectDir = pDir;
      opts.projectSlug = path.basename(pDir);
    } else if ((a === "--in" || a === "--script") && argv[i + 1]) {
      opts.inputScript = path.resolve(argv[++i]);
    } else if (a === "--out" && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (a === "--short" && argv[i + 1]) {
      opts.shortId = argv[++i].trim();
    } else if (a === "--profile" && argv[i + 1]) {
      opts.profilePath = path.resolve(argv[++i]);
    } else if (a === "--gpu" && argv[i + 1]) {
      opts.gpu = argv[++i].trim();
    } else if (a === "--cloud" && argv[i + 1]) {
      opts.cloud = argv[++i].trim().toUpperCase();
    } else if (a === "--max-price" && argv[i + 1]) {
      opts.maxPrice = Math.max(0.05, Number(argv[++i]) || 0.6);
    } else if (a === "--max-hours" && argv[i + 1]) {
      opts.maxHours = Math.max(0.25, Math.min(6, Number(argv[++i]) || 1.5));
    } else if (a === "--segment-sec" && argv[i + 1]) {
      opts.segmentSec = Math.max(30, Number(argv[++i]) || 300);
    } else if (a === "--workers" && argv[i + 1]) {
      opts.workers = argv[++i].trim().toLowerCase();
    } else if (a === "--gpus" && argv[i + 1]) {
      opts.gpus = argv[++i].trim().toLowerCase();
    } else if (a === "--rclone-remote" && argv[i + 1]) {
      opts.rcloneRemote = argv[++i].trim();
    }
  }
  return opts;
}

function loadRunpodApiKey() {
  if (process.env.RUNPOD_API_KEY && process.env.RUNPOD_API_KEY.trim()) {
    return process.env.RUNPOD_API_KEY.trim();
  }
  if (!fs.existsSync(ENV_RUNPOD_PATH)) return "";
  for (const line of fs.readFileSync(ENV_RUNPOD_PATH, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const m = t.match(/^RUNPOD_API_KEY\s*=\s*(.+)$/);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

function findRcloneBinary() {
  const direct = spawnSync("where rclone", {
    shell: true,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    timeout: 4000
  });
  if (direct.status === 0 && (direct.stdout || "").trim()) {
    const first = (direct.stdout || "").trim().split(/\r?\n/)[0].trim();
    if (first && fs.existsSync(first)) return first;
  }
  const wingetBase = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages");
  if (fs.existsSync(wingetBase)) {
    for (const d of fs.readdirSync(wingetBase)) {
      if (!/^Rclone\.Rclone/i.test(d)) continue;
      const pkgDir = path.join(wingetBase, d);
      for (const sub of fs.readdirSync(pkgDir)) {
        const cand = path.join(pkgDir, sub, "rclone.exe");
        if (fs.existsSync(cand)) return cand;
      }
    }
  }
  return "";
}

function runRclone(rcloneBin, args, label, timeoutMs = 15 * 60_000) {
  const res = spawnSync(rcloneBin, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024
  });
  if (res.status !== 0) {
    throw new Error(`rclone ${label} failed (exit ${res.status}):\n${(res.stderr || res.stdout || "").trim()}`);
  }
  return (res.stdout || "").trim();
}

function detectRcloneDriveRemote(rcloneBin, preferredName = "") {
  const raw = runRclone(rcloneBin, ["config", "dump"], "config dump", 10_000);
  const cfg = JSON.parse(raw || "{}");
  if (preferredName && cfg[preferredName]?.type === "drive" && cfg[preferredName]?.token) {
    return preferredName;
  }
  for (const [name, sec] of Object.entries(cfg)) {
    if (sec && sec.type === "drive" && sec.token) return name;
  }
  return "";
}

function extractRcloneSectionBase64(rcloneBin, remoteName) {
  const out = runRclone(rcloneBin, ["config", "file"], "config file", 10_000);
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cfgPath = lines[lines.length - 1];
  if (!cfgPath || !fs.existsSync(cfgPath)) throw new Error("rclone.conf not found.");
  const targetHeader = `[${remoteName}]`;
  const captured = [];
  let inSection = false;
  for (const l of fs.readFileSync(cfgPath, "utf8").split(/\r?\n/)) {
    const t = l.trim();
    if (t.startsWith("[") && t.endsWith("]")) {
      if (inSection) break;
      if (t === targetHeader) {
        inSection = true;
        captured.push(t);
      }
      continue;
    }
    if (inSection) captured.push(l);
  }
  const sectionText = captured.join("\n").trim() + "\n";
  if (!inSection || sectionText.length < 20) throw new Error(`Remote [${remoteName}] missing in rclone.conf.`);
  return Buffer.from(sectionText, "utf8").toString("base64");
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runpodFetch(apiKey, apiPath, options = {}) {
  const url = `${RUNPOD_API_BASE}${apiPath}`;
  const method = String(options.method || "GET").toUpperCase();
  const isIdempotent = method === "GET" || method === "DELETE";
  const maxAttempts = isIdempotent ? 4 : 2;
  const delays = [1500, 3000, 6000];
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {})
  };
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, { ...options, headers });
      if (res.status === 204) return { ok: true, status: 204, data: null };
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      if (!res.ok) {
        const detail =
          (data && typeof data === "object" && (data.detail || data.title || data.message || JSON.stringify(data))) ||
          String(data || res.statusText);
        const err = new Error(`RunPod API ${method} ${apiPath} -> HTTP ${res.status}: ${detail}`);
        err.status = res.status;
        if (isIdempotent && [429, 502, 503, 504].includes(res.status) && attempt < maxAttempts) {
          await sleep(delays[attempt - 1] || 3000);
          continue;
        }
        throw err;
      }
      return { ok: true, status: res.status, data };
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && /ECONNRESET|ETIMEDOUT|fetch failed/i.test(String(err.message))) {
        await sleep(delays[attempt - 1] || 1500);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function buildGpuCandidates(gpus, opts) {
  const byId = new Map(gpus.map((g) => [g.id, g]));
  const isCustom = Boolean(opts.gpu && opts.gpu.toLowerCase() !== "auto");
  const clouds = opts.cloud === "COMMUNITY" ? ["COMMUNITY"] : opts.cloud === "SECURE" ? ["SECURE"] : ["COMMUNITY", "SECURE"];
  const candidates = [];
  for (const cloud of clouds) {
    const ids = isCustom ? [opts.gpu] : cloud === "COMMUNITY" ? COMMUNITY_GPU_PRIORITY : SECURE_GPU_PRIORITY;
    for (const id of ids) {
      const g = byId.get(id);
      if (!g) continue;
      if (cloud === "COMMUNITY" && !g.community) continue;
      if (cloud === "SECURE" && !g.secure) continue;
      const hourlyUsd = cloud === "COMMUNITY" ? g.price?.community : g.price?.secure;
      if (typeof hourlyUsd !== "number" || hourlyUsd <= 0 || hourlyUsd > opts.maxPrice) continue;
      const avail = String(g.availability || "").toUpperCase();
      if (!avail || ["NONE", "UNAVAILABLE", "OUT_OF_STOCK"].includes(avail)) continue;
      candidates.push({ gpuId: g.id, cloud, hourlyUsd, availability: avail });
    }
  }
  return candidates;
}

async function peekSseLogs(apiKey, podId, source, maxWaitMs = 2500) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), maxWaitMs);
  let out = "";
  try {
    const res = await fetch(`${RUNPOD_API_BASE}/pods/${encodeURIComponent(podId)}/logs?source=${source}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream" },
      signal: ac.signal
    });
    if (!res.ok || !res.body) return "";
    const reader = res.body.getReader();
    const dec = new TextDecoder("utf-8");
    while (out.length < 6000) {
      const { value, done } = await reader.read();
      if (done) break;
      out += dec.decode(value, { stream: true });
    }
  } catch {
    // expected abort
  } finally {
    clearTimeout(timer);
  }
  return out;
}

async function verifyPodContainerBooted(apiKey, podId, timeoutMs = 90_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const { data: pod } = await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`);
    const st = String(pod?.status || "UNKNOWN").toUpperCase();
    const uptime = Number(pod?.runtime?.uptime || 0);
    if (["EXITED", "TERMINATED", "ERROR"].includes(st)) {
      return { ok: false, reason: `pod entered ${st} during boot` };
    }
    if (uptime > 0) return { ok: true };
    if (st === "RUNNING") {
      const sysLog = await peekSseLogs(apiKey, podId, "system", 2500);
      if (/error starting container|OCI runtime create failed|failed to create shim task/i.test(sysLog)) {
        return { ok: false, reason: "broken host container daemon (OCI/runc create failed)" };
      }
      const cLog = await peekSseLogs(apiKey, podId, "container", 2000);
      if (/\[RUNPOD-BOOT\]|\[WORKER\]|data:\s*\{/i.test(cLog)) return { ok: true };
    }
    await sleep(6000);
  }
  return { ok: false, reason: `container never started within ${Math.round(timeoutMs / 1000)}s` };
}

async function terminatePodSafe(apiKey, podId, reason = "cleanup") {
  if (!podId) return;
  try {
    await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`, { method: "DELETE" });
    console.log(`[voxcpm2-voice] [OK] Pod ${podId} terminated (${reason}).`);
  } catch (err) {
    if (err.status === 404) {
      console.log(`[voxcpm2-voice] Pod ${podId} already terminated by terminateOnExit.`);
      return;
    }
    console.error(`[voxcpm2-voice] [WARN] Failed to delete pod ${podId}: ${err.message}`);
  }
}

async function streamPodLogsUntilDone(apiKey, podId, timeoutMs) {
  const startedAt = Date.now();
  let lastEventId = "";
  let doneMarkerSeen = false;
  let lastStatus = "PROVISIONING";

  while (Date.now() - startedAt < timeoutMs) {
    const { data: pod } = await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`);
    const st = String(pod?.status || "UNKNOWN").toUpperCase();
    if (st !== lastStatus) {
      console.log(`[voxcpm2-voice] Pod ${podId} status: ${st}`);
      lastStatus = st;
    }
    if (st === "RUNNING") break;
    if (["EXITED", "TERMINATED", "ERROR"].includes(st)) {
      return { finalStatus: st, doneMarkerSeen: false };
    }
    await sleep(4000);
  }

  let stopPolling = false;
  let polledTerminalStatus = "";
  const statusPoller = (async () => {
    while (!stopPolling && Date.now() - startedAt < timeoutMs) {
      await sleep(15_000);
      if (stopPolling) break;
      try {
        const { data: pod } = await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`);
        const st = String(pod?.status || "").toUpperCase();
        if (st && st !== lastStatus) {
          console.log(`[voxcpm2-voice] Pod ${podId} status: ${st}`);
          lastStatus = st;
        }
        if (["EXITED", "TERMINATED", "ERROR"].includes(st)) {
          polledTerminalStatus = st;
          break;
        }
      } catch (err) {
        if (err.status === 404) {
          polledTerminalStatus = "TERMINATED";
          break;
        }
      }
    }
  })();

  try {
    while (Date.now() - startedAt < timeoutMs && !polledTerminalStatus) {
      const ac = new AbortController();
      const abortCheck = setInterval(() => {
        if (polledTerminalStatus || Date.now() - startedAt >= timeoutMs) ac.abort();
      }, 2000);
      try {
        const qs = new URLSearchParams({ source: "container" });
        const headers = { Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream" };
        if (lastEventId) headers["Last-Event-ID"] = lastEventId;
        const res = await fetch(`${RUNPOD_API_BASE}/pods/${encodeURIComponent(podId)}/logs?${qs.toString()}`, {
          headers,
          signal: ac.signal
        });
        if (res.status === 404) {
          polledTerminalStatus = "TERMINATED";
          break;
        }
        if (!res.ok || !res.body) {
          await sleep(4000);
          continue;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() || "";
          for (const rawLine of lines) {
            if (rawLine.startsWith("id:")) {
              lastEventId = rawLine.slice(3).trim();
            } else if (rawLine.startsWith("data:")) {
              const payload = rawLine.slice(5).trim();
              if (!payload) continue;
              let textLine = payload;
              try {
                const obj = JSON.parse(payload);
                if (typeof obj.line === "string") textLine = obj.line;
              } catch {
                // raw text
              }
              console.log(`  [pod] ${textLine}`);
              if (textLine.includes("[RUNPOD-VOX-DONE] ALL_AUDIO_READY")) {
                doneMarkerSeen = true;
              }
            }
          }
          if (doneMarkerSeen) break;
        }
      } catch (err) {
        if (ac.signal.aborted) break;
        await sleep(3000);
      } finally {
        clearInterval(abortCheck);
      }
      if (doneMarkerSeen) break;
    }
  } finally {
    stopPolling = true;
    await statusPoller.catch(() => {});
  }
  return { finalStatus: polledTerminalStatus || lastStatus, doneMarkerSeen };
}

function createZipFromFiles(zipPath, entries) {
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
  const pairs = entries
    .map(({ src, name }) => `@('${src.replace(/'/g, "''")}','${name.replace(/'/g, "''")}')`)
    .join(", ");
  const ps = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open('${zipPath.replace(/'/g, "''")}', [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($pair in @(${pairs})) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $pair[0], $pair[1], [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally { $zip.Dispose() }
`;
  const res = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  if (res.status !== 0) throw new Error(`Zip bundle failed: ${res.stderr || res.stdout}`);
}

function buildBootstrapCommand(remoteBundlePath) {
  return [
    "set -euo pipefail",
    "echo '[RUNPOD-BOOT] VoxCPM2 voice container started on '$(hostname)",
    "nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || true",
    "export DEBIAN_FRONTEND=noninteractive",
    "if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v unzip >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then",
    "  apt-get update -qq && apt-get install -y -qq ffmpeg unzip curl",
    "fi",
    "if ! command -v rclone >/dev/null 2>&1; then",
    "  curl -fsSL https://rclone.org/install.sh | bash",
    "fi",
    "mkdir -p /root/.config/rclone /workspace/work /workspace/voice_out",
    "printf '%s' \"$RCLONE_CONF_B64\" | base64 -d > /root/.config/rclone/rclone.conf",
    "chmod 600 /root/.config/rclone/rclone.conf",
    `rclone copyto "\${RCLONE_REMOTE}:${remoteBundlePath}" /workspace/voice_bundle.zip`,
    "unzip -q -o /workspace/voice_bundle.zip -d /workspace/work",
    "python3 -u /workspace/work/voxcpm2_worker.py"
  ].join("\n");
}

function verifyAudioFilesLocal(dir) {
  const m4as = [];
  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && /\.m4a$/i.test(ent.name)) m4as.push(full);
    }
  }
  walk(dir);
  m4as.sort();
  console.log("\n================ VERIFIED LOCAL VOXCPM2 AUDIO ================");
  for (const full of m4as) {
    const durRes = spawnSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", full],
      { encoding: "utf8", windowsHide: true }
    );
    const dur = Number((durRes.stdout || "").trim()) || 0;
    const volRes = spawnSync(
      "ffmpeg",
      ["-i", full, "-af", "volumedetect", "-f", "null", "NUL"],
      { encoding: "utf8", windowsHide: true }
    );
    const m = (volRes.stderr || "").match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const meanDb = m ? `${m[1]} dB` : "n/a";
    const mb = (fs.statSync(full).size / (1024 * 1024)).toFixed(2);
    console.log(`  ${path.relative(dir, full)} | ${dur.toFixed(2)}s | ${meanDb} | ${mb} MB`);
  }
  return m4as;
}

async function handleCleanup(apiKey) {
  const { data } = await runpodFetch(apiKey, "/pods");
  const pods = Array.isArray(data) ? data : data?.pods || [];
  const targets = pods.filter((p) => /^hf-voice-/i.test(p.name || ""));
  if (!targets.length) {
    console.log("[voxcpm2-voice] No leftover hf-voice-* pods found.");
    return;
  }
  for (const p of targets) {
    await terminatePodSafe(apiKey, p.id, `cleanup (${p.name})`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = loadRunpodApiKey();
  if (!apiKey && !opts.dryRun) {
    throw new Error("RUNPOD_API_KEY not found in .env.runpod");
  }
  if (opts.mode === "cleanup") {
    if (!apiKey) throw new Error("RUNPOD_API_KEY not found in .env.runpod");
    await handleCleanup(apiKey);
    return;
  }

  if (!fs.existsSync(opts.profilePath)) {
    throw new Error(`Voice profile not found: ${opts.profilePath}`);
  }
  const profile = JSON.parse(fs.readFileSync(opts.profilePath, "utf8"));
  const refAudioPath = path.isAbsolute(profile.refAudio)
    ? profile.refAudio
    : path.resolve(WORKSPACE_ROOT, profile.refAudio);
  if (!fs.existsSync(refAudioPath)) {
    throw new Error(`Reference voice WAV not found: ${refAudioPath}`);
  }

  if (!opts.inputScript && opts.projectDir) {
    const slug = opts.projectSlug;
    const cand = opts.shortId
      ? path.join(opts.projectDir, "script", `${slug}_${opts.shortId}_tts.txt`)
      : path.join(opts.projectDir, "script", `${slug}_tts.txt`);
    if (fs.existsSync(cand)) opts.inputScript = cand;
  }
  if (!opts.inputScript || !fs.existsSync(opts.inputScript)) {
    throw new Error(`Input TTS script not found. Pass --in <path/to/*_tts.txt> (got: ${opts.inputScript || "(none)"})`);
  }

  const storySlug = opts.projectSlug || path.basename(opts.inputScript, path.extname(opts.inputScript)).replace(/_tts$/i, "");
  const outDir =
    opts.outDir ||
    (opts.projectDir
      ? opts.shortId
        ? path.join(opts.projectDir, "audio", "chunks")
        : path.join(opts.projectDir, "audio")
      : path.join(path.dirname(opts.inputScript), "..", "audio"));

  const scriptText = fs.readFileSync(opts.inputScript, "utf8");
  const rawChunks = chunkThaiNarrationText(scriptText, {
    maxChars: Number(profile.maxCharsPerChunk || 100),
    pauseClauseSec: Number(profile.pauseBetweenClausesSec ?? 0.14),
    pauseSentenceSec: Number(profile.pauseBetweenSentencesSec ?? 0.3),
    pauseParagraphSec: Number(profile.pauseBetweenParagraphsSec ?? 0.7)
  });
  const pronPath = opts.projectDir ? path.join(opts.projectDir, "pronunciation.json") : "";
  const chunks = attachDisplayTexts(rawChunks, pronPath);
  if (!chunks.length) {
    throw new Error(`Input script is empty: ${opts.inputScript}`);
  }

  const rcloneBin = findRcloneBinary();
  if (!rcloneBin) throw new Error("rclone binary not found.");
  const remote = detectRcloneDriveRemote(rcloneBin, opts.rcloneRemote);
  if (!remote) throw new Error("No Google Drive remote found in rclone config.");

  let candidates = [];
  if (apiKey) {
    const { data: gpuData } = await runpodFetch(apiKey, "/catalog/gpus?include=AVAILABILITY&product=POD");
    const gpus = Array.isArray(gpuData) ? gpuData : gpuData?.gpus || [];
    candidates = buildGpuCandidates(gpus, opts);
  }
  const refHourly = candidates[0]?.hourlyUsd || 0.34;
  const est = estimateVoiceJob(chunks, refHourly, {
    gpuId: candidates[0]?.gpuId || "NVIDIA GeForce RTX 4090",
    workers: opts.workers,
    gpus: opts.gpus
  });

  console.log("\n=== VoxCPM2 Narrator Voice Synthesis (Apache-2.0, 48 kHz) ===");
  console.log(`  Profile    : ${profile.name} (${profile.model}, ${profile.license})`);
  console.log(`  Ref Audio  : ${refAudioPath}`);
  console.log(`  Script     : ${opts.inputScript}`);
  console.log(`  Target Out : ${outDir}${opts.shortId ? ` (${opts.shortId}.m4a)` : ` (${storySlug}_full.m4a + chunks/partXX.m4a + exact transcripts)`}`);
  console.log(`  Chunks     : ${est.chunkCount} chunks | ${est.totalChars} chars (${est.nonWsChars} non-ws)`);
  console.log(`  Scale      : ${est.gpus}x GPU × ${est.workers}w/gpu = ${est.totalWorkers}w parallel (gpus=${opts.gpus}, workers=${opts.workers}) | Est. RTF: ~${est.effectiveRtf}x`);
  console.log(`  Est. Audio : ~${est.estAudioMin} min | Est. Wall: ~${est.estGpuMin} min | Est. Cost: ~$${est.estCostUsd.toFixed(4)} (~${est.estCostThb.toFixed(2)} THB)`);
  console.log(`  Transcripts: Built-in exact timestamps (0s, 0 THB — no Whisper needed!)`);
  console.log(`  rclone     : ${remote}:hf-render/${storySlug}/`);
  if (candidates.length) {
    console.log("  Candidate GPUs:");
    for (const c of candidates.slice(0, 5)) {
      const cEst = estimateVoiceJob(chunks, c.hourlyUsd, { gpuId: c.gpuId, workers: opts.workers, gpus: opts.gpus });
      console.log(
        `    - ${cEst.gpus}x ${c.gpuId} [${c.cloud}] $${(c.hourlyUsd * cEst.gpus).toFixed(2)}/hr | ${cEst.totalWorkers}w | ~${cEst.estGpuMin}m | ~$${cEst.estCostUsd.toFixed(3)} (~${cEst.estCostThb.toFixed(2)} THB) | avail=${c.availability}`
      );
    }
  }

  if (opts.dryRun) {
    console.log("\n[DRY-RUN] Verified OK! No RunPod pod created ($0.00 spent).");
    return;
  }

  if (!candidates.length) {
    throw new Error(`No available RunPod GPUs <= $${opts.maxPrice.toFixed(2)}/hr.`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const tmpStage = path.join(outDir, "_vox_stage");
  fs.mkdirSync(tmpStage, { recursive: true });

  const jobJsonPath = path.join(tmpStage, "voice_job.json");
  const workerPyPath = path.join(tmpStage, "voxcpm2_worker.py");
  const bundleZipPath = path.join(tmpStage, "voice_bundle.zip");

  const rnnoiseLocalPath = path.join(WORKSPACE_ROOT, ".tools", "rnnoise", "sh.rnnn");
  const hasRnnoise = fs.existsSync(rnnoiseLocalPath);

  fs.writeFileSync(
    jobJsonPath,
    JSON.stringify(
      {
        ref_wav: "/workspace/work/narrator_ref.wav",
        ref_text: profile.refText,
        chunks,
        out_dir: "/workspace/voice_out",
        chunk_dir: "/workspace/voice_chunks",
        scratch_dir: "/tmp/vox_job",
        cfg_value: Number(profile.cfgValue ?? 2.0),
        inference_timesteps: Number(profile.inferenceTimesteps ?? 15),
        target_lufs: Number(profile.targetLufs ?? -14),
        denoise_ref: Boolean(profile.denoiseRef ?? true),
        denoise_output: Boolean(profile.denoiseOutput ?? true),
        rnnoise_model: hasRnnoise ? "/workspace/work/rnnoise.rnnn" : "",
        short_id: opts.shortId,
        story_slug: storySlug,
        segment_sec: opts.segmentSec,
        workers: opts.workers
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(workerPyPath, buildVoxCpm2WorkerScript(), "utf8");
  const bundleEntries = [
    { src: refAudioPath, name: "narrator_ref.wav" },
    { src: jobJsonPath, name: "voice_job.json" },
    { src: workerPyPath, name: "voxcpm2_worker.py" }
  ];
  if (hasRnnoise) {
    bundleEntries.push({ src: rnnoiseLocalPath, name: "rnnoise.rnnn" });
  }
  createZipFromFiles(bundleZipPath, bundleEntries);

  const remoteJobDir = `hf-render/${storySlug}/voice_job`;
  const remoteOutDir = `hf-render/${storySlug}/voice_out${opts.shortId ? `_${opts.shortId}` : ""}`;
  runRclone(rcloneBin, ["mkdir", `${remote}:${remoteJobDir}`], "mkdir remoteJobDir", 60_000);
  try {
    runRclone(rcloneBin, ["purge", `${remote}:${remoteOutDir}`], "purge stale voice_out", 60_000);
  } catch {
    // ignore if absent
  }
  runRclone(rcloneBin, ["copyto", bundleZipPath, `${remote}:${remoteJobDir}/voice_bundle.zip`], "upload voice_bundle.zip", 120_000);

  const rcloneConfB64 = extractRcloneSectionBase64(rcloneBin, remote);
  const bootstrapCmd = buildBootstrapCommand(`${remoteJobDir}/voice_bundle.zip`);
  const safeMaxHours = Math.min(6, Math.max(opts.maxHours, Number(((est.estGpuMin * 1.75) / 60).toFixed(2))));
  const stopAtIso = new Date(Date.now() + safeMaxHours * 3600_000).toISOString();
  const safePodName = `hf-voice-${storySlug.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 32)}`;

  const gpuCountsToTry =
    est.gpus >= 4 ? [4, 3, 2, 1] : est.gpus === 3 ? [3, 2, 1] : est.gpus === 2 ? [2, 1] : [1];
  let createdPod = null;
  let chosen = null;
  let chosenGpuCount = 1;
  for (let gi = 0; gi < gpuCountsToTry.length; gi++) {
    const tryCount = gpuCountsToTry[gi];
    if (gi > 0 && !createdPod) {
      console.log(`[voxcpm2-voice] [INFO] ${gpuCountsToTry[gi - 1]}x GPU unavailable — stepping down to ${tryCount}x GPU...`);
    }
    for (const cand of candidates) {
      const payload = {
        name: safePodName,
        image: IMAGE_CU124,
        cloud: cand.cloud,
        gpu: {
          id: cand.gpuId,
          count: tryCount,
          minCudaVersion: "12.4",
          minVcpuCountPerGpu: 4,
          minRamPerGpu: 16
        },
        disk: opts.disk,
        stopAt: stopAtIso,
        restarts: { policy: "NEVER", terminateOnExit: true },
        entrypoint: ["/bin/bash", "-lc"],
        cmd: [bootstrapCmd],
        env: {
          NVIDIA_DRIVER_CAPABILITIES: "all",
          PYTHONUNBUFFERED: "1",
          RCLONE_REMOTE: remote,
          REMOTE_OUT_DIR: remoteOutDir,
          RCLONE_CONF_B64: rcloneConfB64
        }
      };
      let pendingPodId = "";
      try {
        console.log(`\n[voxcpm2-voice] Provisioning ${tryCount}x ${cand.gpuId} (${cand.cloud}, $${(cand.hourlyUsd * tryCount).toFixed(2)}/hr)...`);
        const { data } = await runpodFetch(apiKey, "/pods", { method: "POST", body: JSON.stringify(payload) });
        if (!data?.id) continue;
        pendingPodId = data.id;
        console.log(`[voxcpm2-voice] Pod ${data.id} created — verifying container boot (up to 90s)...`);
        const boot = await verifyPodContainerBooted(apiKey, data.id, 90_000);
        if (!boot.ok) {
          console.warn(`[voxcpm2-voice] [FAILOVER] Pod ${data.id} failed boot: ${boot.reason}`);
          await terminatePodSafe(apiKey, data.id, `boot failover: ${boot.reason}`);
          pendingPodId = "";
          continue;
        }
        console.log(`[voxcpm2-voice] [OK] Container booted cleanly on ${data.id} (${tryCount}x ${cand.gpuId})!`);
        createdPod = data;
        chosen = cand;
        chosenGpuCount = tryCount;
        pendingPodId = "";
        break;
      } catch (err) {
        console.warn(`[voxcpm2-voice] [WARN] ${tryCount}x ${cand.gpuId} (${cand.cloud}) rejected: ${err.message}`);
        if (pendingPodId) {
          await terminatePodSafe(apiKey, pendingPodId, `boot check exception: ${err.message}`);
          pendingPodId = "";
        }
      }
    }
    if (createdPod?.id) break;
  }

  if (!createdPod?.id) throw new Error("All RunPod GPU candidates failed to provision.");

  const podId = createdPod.id;
  const tStart = Date.now();
  const hourlyUsd = Number(createdPod.cost || chosen.hourlyUsd * chosenGpuCount || 0);
  let cleaned = false;
  const cleanupOnce = async (reason) => {
    if (cleaned) return;
    cleaned = true;
    await terminatePodSafe(apiKey, podId, reason);
  };
  const onSig = async (sig) => {
    await cleanupOnce(sig);
    process.exit(130);
  };
  process.once("SIGINT", onSig);
  process.once("SIGTERM", onSig);

  try {
    await streamPodLogsUntilDone(apiKey, podId, opts.maxHours * 3600_000 + 60_000);
  } finally {
    process.removeListener("SIGINT", onSig);
    process.removeListener("SIGTERM", onSig);
    await cleanupOnce("voice synthesis finished");
  }

  const elapsedSec = Math.round((Date.now() - tStart) / 1000);
  const actualCostUsd = Number(((hourlyUsd * elapsedSec) / 3600).toFixed(4));
  const actualCostThb = Number((actualCostUsd * THB_PER_USD).toFixed(2));
  console.log(
    `\n[voxcpm2-voice] Runtime: ${(elapsedSec / 60).toFixed(1)} min | Est. cost: $${actualCostUsd.toFixed(4)} (~${actualCostThb.toFixed(2)} THB)`
  );

  runRclone(rcloneBin, ["copy", `${remote}:${remoteOutDir}`, outDir, "--transfers", "4"], "download voice outputs", 10 * 60_000);
  const dlTxCompact = path.join(outDir, "transcripts", "parts_compact");
  if (opts.projectDir && fs.existsSync(dlTxCompact)) {
    const targetTxCompact = path.join(opts.projectDir, "transcripts", "parts_compact");
    fs.mkdirSync(targetTxCompact, { recursive: true });
    const txFiles = fs.readdirSync(dlTxCompact).filter((f) => f.endsWith(".txt"));
    for (const f of txFiles) {
      fs.copyFileSync(path.join(dlTxCompact, f), path.join(targetTxCompact, f));
    }
    fs.rmSync(path.join(outDir, "transcripts"), { recursive: true, force: true });
    console.log(`[voxcpm2-voice] Synced ${txFiles.length} built-in exact transcript(s) -> ${targetTxCompact}`);
  }
  fs.rmSync(tmpStage, { recursive: true, force: true });
  verifyAudioFilesLocal(outDir);
  console.log(`\n[voxcpm2-voice] ALL DONE! Audio files saved in: ${outDir}`);
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch((err) => {
    console.error(`\n[voxcpm2-voice] FATAL: ${err.message}`);
    process.exit(1);
  });
}
