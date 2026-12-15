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
  "NVIDIA RTX A4000",
  "NVIDIA L4"
];

const SECURE_GPU_PRIORITY = [
  "NVIDIA RTX 4000 Ada Generation",
  "NVIDIA RTX A4500",
  "NVIDIA RTX A4000",
  "NVIDIA GeForce RTX 3090",
  "NVIDIA L4"
];

/**
 * Split a pronunciation-locked Thai TTS script into natural chunks <= maxChars,
 * preserving paragraph pauses (0.55s) vs sentence pauses (0.30s) without cutting words.
 */
export function chunkThaiNarrationText(
  rawText,
  {
    maxChars = 160,
    pauseSentenceSec = 0.3,
    pauseParagraphSec = 0.55
  } = {}
) {
  const normalized = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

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
        paraSubChunks.push(line);
        continue;
      }
      // Split long line on whitespace boundaries while keeping pieces <= maxChars
      const tokens = line.split(" ");
      let cur = "";
      for (const tok of tokens) {
        if (!cur) {
          if (tok.length <= maxChars) {
            cur = tok;
          } else {
            // Very long unbroken Thai run: slice at maxChars safely
            for (let s = 0; s < tok.length; s += maxChars) {
              const part = tok.slice(s, s + maxChars);
              if (part.length === maxChars) paraSubChunks.push(part);
              else cur = part;
            }
          }
        } else if (cur.length + 1 + tok.length <= maxChars) {
          cur = `${cur} ${tok}`;
        } else {
          paraSubChunks.push(cur);
          if (tok.length <= maxChars) {
            cur = tok;
          } else {
            cur = "";
            for (let s = 0; s < tok.length; s += maxChars) {
              const part = tok.slice(s, s + maxChars);
              if (part.length === maxChars) paraSubChunks.push(part);
              else cur = part;
            }
          }
        }
      }
      if (cur) paraSubChunks.push(cur);
    }

    for (let cIdx = 0; cIdx < paraSubChunks.length; cIdx++) {
      const isLastInPara = cIdx === paraSubChunks.length - 1;
      const isVeryLast = pIdx === paragraphs.length - 1 && isLastInPara;
      chunks.push({
        index: idx++,
        text: paraSubChunks[cIdx],
        pauseAfterSec: isVeryLast ? 0 : isLastInPara ? pauseParagraphSec : pauseSentenceSec
      });
    }
  }

  return chunks;
}

/**
 * Estimate audio duration, RunPod GPU runtime (including ~2.5 min container bootstrap),
 * and USD/THB cost for openbmb/VoxCPM2 on RunPod GPU.
 */
export function estimateVoiceJob(chunks, hourlyUsd = 0.34) {
  const totalChars = chunks.reduce((acc, c) => acc + c.text.length, 0);
  const nonWsChars = chunks.reduce((acc, c) => acc + c.text.replace(/\s+/g, "").length, 0);
  const pauseSec = chunks.reduce((acc, c) => acc + (Number(c.pauseAfterSec) || 0), 0);
  // Empirical Thai VoxCPM2 narration speed ~760 non-whitespace chars/min + pauses
  const estAudioMin = Number(((nonWsChars / 760) + pauseSec / 60).toFixed(2));
  // Empirical RTF ~1.2x on RTX A4500 / ~0.6x on RTX 4090 + ~2.5 min container/model setup
  const estGpuMin = Number((estAudioMin * 1.15 + 2.5).toFixed(1));
  const estCostUsd = Number(((hourlyUsd * estGpuMin) / 60).toFixed(4));
  const estCostThb = Number((estCostUsd * THB_PER_USD).toFixed(2));
  return {
    totalChars,
    nonWsChars,
    chunkCount: chunks.length,
    estAudioMin,
    estGpuMin,
    estCostUsd,
    estCostThb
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
import gc, json, os, re, shutil, subprocess, sys, time
from pathlib import Path

os.environ["PYTHONUNBUFFERED"] = "1"
sys.stdout.reconfigure(line_buffering=True)

import numpy as np
import soundfile as sf
import torch
from huggingface_hub import snapshot_download
from voxcpm import VoxCPM

cfg = json.loads(Path("/workspace/work/voice_job.json").read_text(encoding="utf-8"))
REF_WAV = cfg["ref_wav"]
REF_TEXT = cfg["ref_text"]
CHUNKS = cfg["chunks"]
OUT_DIR = Path(cfg["out_dir"])
CHUNK_DIR = Path(cfg["chunk_dir"])
SCRATCH_DIR = Path(cfg["scratch_dir"])
CFG_VALUE = float(cfg.get("cfg_value", 2.0))
STEPS = int(cfg.get("inference_timesteps", 10))
TARGET_LUFS = float(cfg.get("target_lufs", -14.0))
SHORT_ID = str(cfg.get("short_id", "") or "").strip()
STORY_SLUG = str(cfg.get("story_slug", "story") or "story").strip()
SEGMENT_SEC = int(cfg.get("segment_sec", 300))

OUT_DIR.mkdir(parents=True, exist_ok=True)
CHUNK_DIR.mkdir(parents=True, exist_ok=True)
SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

assert torch.cuda.is_available(), "CUDA GPU not detected!"
gpu_name = torch.cuda.get_device_name(0)
cap_major, cap_minor = torch.cuda.get_device_capability(0)
print(f"[VOXCPM2] GPU: {gpu_name} (sm_{cap_major}{cap_minor}) | torch {torch.__version__} | chunks={len(CHUNKS)}")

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

def clean_chunk_wave(wav, sr, max_tail_sil=0.32):
    arr = np.asarray(wav, dtype=np.float32).squeeze()
    if arr.ndim > 1:
        arr = arr.mean(axis=-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(arr))) if len(arr) else 0.0
    if peak < 1e-5:
        return arr
    thresh = max(peak * 0.012, 1e-4)
    idx = np.where(np.abs(arr) > thresh)[0]
    if len(idx) > 0:
        pad_lead = int(0.04 * sr)
        pad_tail = int(min(max_tail_sil, 0.20) * sr)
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

t0 = time.time()
base_dir = snapshot_download("openbmb/VoxCPM2")
cands = [base_dir] if cap_major >= 8 else [make_fp16_dir(base_dir), base_dir]

model = None
first_wav = None
for cand in cands:
    try:
        print(f"[VOXCPM2] Loading model from {cand} (load_denoiser=False, optimize=False)...")
        m = VoxCPM.from_pretrained(cand, load_denoiser=False, optimize=False)
        w0 = m.generate(
            text=CHUNKS[0]["text"],
            prompt_wav_path=REF_WAV,
            prompt_text=REF_TEXT,
            reference_wav_path=REF_WAV,
            cfg_value=CFG_VALUE,
            inference_timesteps=STEPS
        )
        if is_valid_wave(w0):
            model = m
            first_wav = w0
            break
        del m
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as ie:
        print(f"[VOXCPM2] Candidate {cand} failed: {ie}")
        gc.collect()
        torch.cuda.empty_cache()

if model is None:
    raise RuntimeError("VoxCPM2 failed on all dtype candidates.")

sr = int(model.tts_model.sample_rate)
stitched_parts = []
total_audio_sec = 0.0

for i, item in enumerate(CHUNKS):
    tc = time.time()
    w = first_wav if i == 0 else None
    if w is None:
        last_err = None
        for attempt in range(3):
            try:
                cand_w = model.generate(
                    text=item["text"],
                    prompt_wav_path=REF_WAV,
                    prompt_text=REF_TEXT,
                    reference_wav_path=REF_WAV,
                    cfg_value=CFG_VALUE,
                    inference_timesteps=STEPS
                )
                if is_valid_wave(cand_w):
                    w = cand_w
                    break
                last_err = RuntimeError("Empty or NaN waveform")
            except Exception as ge:
                last_err = ge
        if w is None:
            raise RuntimeError(f"Chunk {i} failed after 3 attempts: {last_err}")

    cleaned = clean_chunk_wave(w, sr)
    sf.write(str(CHUNK_DIR / f"c{i:04d}.wav"), cleaned, sr)
    stitched_parts.append(cleaned)
    pause_s = float(item.get("pauseAfterSec", 0.0) or 0.0)
    if pause_s > 0:
        stitched_parts.append(np.zeros(int(pause_s * sr), dtype=np.float32))
    dur_c = len(cleaned) / sr
    total_audio_sec += dur_c + pause_s
    if (i + 1) <= 3 or (i + 1) % 5 == 0 or (i + 1) == len(CHUNKS):
        print(f"[VOXCPM2] chunk {i+1}/{len(CHUNKS)} | chunk={dur_c:.1f}s | total_audio={total_audio_sec:.1f}s | elapsed={time.time()-t0:.1f}s")

full_wav = np.concatenate(stitched_parts)
raw_wav_path = SCRATCH_DIR / "full_raw.wav"
sf.write(str(raw_wav_path), full_wav, sr)

del model
gc.collect()
torch.cuda.empty_cache()

outputs = []
if SHORT_ID:
    short_m4a = OUT_DIR / f"{SHORT_ID}.m4a"
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-i", str(raw_wav_path),
            "-af", f"loudnorm=I={TARGET_LUFS}:TP=-1.0:LRA=11",
            "-ar", str(sr), "-ac", "1",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
            str(short_m4a)
        ],
        check=True
    )
    outputs.append({
        "file": short_m4a.name,
        "duration_sec": round(ffprobe_duration(short_m4a), 2),
        "sample_rate": sr,
        "mean_volume_db": ffmpeg_mean_db(short_m4a)
    })
else:
    full_m4a = OUT_DIR / f"{STORY_SLUG}_full.m4a"
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-i", str(raw_wav_path),
            "-af", f"loudnorm=I={TARGET_LUFS}:TP=-1.0:LRA=11",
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
    chunks_out_dir = OUT_DIR / "chunks"
    chunks_out_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-i", str(full_m4a),
            "-f", "segment", "-segment_time", str(SEGMENT_SEC),
            "-segment_start_number", "1",
            "-reset_timestamps", "1",
            "-c:a", "aac", "-b:a", "192k",
            str(chunks_out_dir / "part%02d.m4a")
        ],
        check=True
    )
    for p in sorted(chunks_out_dir.glob("part*.m4a")):
        outputs.append({
            "file": f"chunks/{p.name}",
            "duration_sec": round(ffprobe_duration(p), 2),
            "sample_rate": sr,
            "mean_volume_db": ffmpeg_mean_db(p)
        })

elapsed = round(time.time() - t0, 1)
report = {
    "engine": "openbmb/VoxCPM2",
    "license": "Apache-2.0",
    "commercial_ok": True,
    "gpu": gpu_name,
    "sample_rate": sr,
    "chunks": len(CHUNKS),
    "elapsed_sec": elapsed,
    "outputs": outputs
}
(OUT_DIR / "voice-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report, ensure_ascii=False, indent=2))
print("[VOXCPM2] Synthesis & mastering complete!")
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
  const chunks = chunkThaiNarrationText(scriptText, {
    maxChars: Number(profile.maxCharsPerChunk || 160),
    pauseSentenceSec: Number(profile.pauseBetweenSentencesSec ?? 0.3),
    pauseParagraphSec: Number(profile.pauseBetweenParagraphsSec ?? 0.55)
  });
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
  const est = estimateVoiceJob(chunks, refHourly);

  console.log("\n=== VoxCPM2 Narrator Voice Synthesis (Apache-2.0, 48 kHz) ===");
  console.log(`  Profile    : ${profile.name} (${profile.model}, ${profile.license})`);
  console.log(`  Ref Audio  : ${refAudioPath}`);
  console.log(`  Script     : ${opts.inputScript}`);
  console.log(`  Target Out : ${outDir}${opts.shortId ? ` (${opts.shortId}.m4a)` : ` (${storySlug}_full.m4a + chunks/partXX.m4a)`}`);
  console.log(`  Chunks     : ${est.chunkCount} chunks | ${est.totalChars} chars (${est.nonWsChars} non-ws)`);
  console.log(`  Est. Audio : ~${est.estAudioMin} min | Est. GPU: ~${est.estGpuMin} min | Est. Cost: ~$${est.estCostUsd.toFixed(4)} (~${est.estCostThb.toFixed(2)} THB)`);
  console.log(`  rclone     : ${remote}:hf-render/${storySlug}/`);
  if (candidates.length) {
    console.log("  Candidate GPUs:");
    for (const c of candidates.slice(0, 5)) {
      console.log(`    - ${c.gpuId} [${c.cloud}] $${c.hourlyUsd.toFixed(2)}/hr (~${Math.round(c.hourlyUsd * THB_PER_USD)} THB/hr) | avail=${c.availability}`);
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
        inference_timesteps: Number(profile.inferenceTimesteps ?? 10),
        target_lufs: Number(profile.targetLufs ?? -14),
        short_id: opts.shortId,
        story_slug: storySlug,
        segment_sec: opts.segmentSec
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(workerPyPath, buildVoxCpm2WorkerScript(), "utf8");
  createZipFromFiles(bundleZipPath, [
    { src: refAudioPath, name: "narrator_ref.wav" },
    { src: jobJsonPath, name: "voice_job.json" },
    { src: workerPyPath, name: "voxcpm2_worker.py" }
  ]);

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
  const stopAtIso = new Date(Date.now() + opts.maxHours * 3600_000).toISOString();
  const safePodName = `hf-voice-${storySlug.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 32)}`;

  let createdPod = null;
  let chosen = null;
  for (const cand of candidates) {
    const payload = {
      name: safePodName,
      image: IMAGE_CU124,
      cloud: cand.cloud,
      gpu: {
        id: cand.gpuId,
        count: 1,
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
    try {
      console.log(`\n[voxcpm2-voice] Provisioning pod on ${cand.gpuId} (${cand.cloud}, $${cand.hourlyUsd.toFixed(2)}/hr)...`);
      const { data } = await runpodFetch(apiKey, "/pods", { method: "POST", body: JSON.stringify(payload) });
      if (!data?.id) continue;
      console.log(`[voxcpm2-voice] Pod ${data.id} created — verifying container boot (up to 90s)...`);
      const boot = await verifyPodContainerBooted(apiKey, data.id, 90_000);
      if (!boot.ok) {
        console.warn(`[voxcpm2-voice] [FAILOVER] Pod ${data.id} failed boot: ${boot.reason}`);
        await terminatePodSafe(apiKey, data.id, `boot failover: ${boot.reason}`);
        continue;
      }
      console.log(`[voxcpm2-voice] [OK] Container booted cleanly on ${data.id} (${cand.gpuId})!`);
      createdPod = data;
      chosen = cand;
      break;
    } catch (err) {
      console.warn(`[voxcpm2-voice] [WARN] ${cand.gpuId} (${cand.cloud}) rejected: ${err.message}`);
    }
  }

  if (!createdPod?.id) throw new Error("All RunPod GPU candidates failed to provision.");

  const podId = createdPod.id;
  const tStart = Date.now();
  const hourlyUsd = Number(createdPod.cost || chosen.hourlyUsd || 0);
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
