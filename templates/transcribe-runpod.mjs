#!/usr/bin/env node
/**
 * transcribe-runpod.mjs — Fast Multi-Worker RunPod GPU Whisper Transcription
 *
 * Transcribes `audio/chunks/part*.m4a` (and `short*.m4a`) in ~1–3 minutes (~0.30–0.70 THB)
 * using the container's built-in PyTorch 2.4 + CUDA 12.4 + `openai-whisper` (`turbo` FP16)
 * with automatic multi-worker GPU parallelism (3 workers on >= 16 GB VRAM) and OOM fallback.
 *
 * Outputs:
 *   - `stories/<slug>/transcripts/parts_compact/part01.txt .. partNN.txt` (`start-end|text`)
 *   - `stories/<slug>/audio/durations.json`
 *   - `stories/<slug>/transcripts/transcribe-report.json`
 *
 * Usage:
 *   node scripts/transcribe-runpod.mjs --project stories/<slug> [--dry-run]
 *   node scripts/transcribe-runpod.mjs --project stories/<slug> --model turbo --lang th
 *   node scripts/transcribe-runpod.mjs --cleanup
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const ENV_RUNPOD_PATH = path.join(WORKSPACE_ROOT, ".env.runpod");
const RUNPOD_API_BASE = "https://api.runpod.io/v2";
const THB_PER_USD = 35;
const IMAGE_CU124 = "runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04";

// Cheapest fast CUDA GPUs first — whisper turbo needs only ~2.5 GB VRAM/worker
const COMMUNITY_GPU_PRIORITY = [
  "NVIDIA RTX A4000",
  "NVIDIA RTX A4500",
  "NVIDIA GeForce RTX 3090",
  "NVIDIA RTX 4000 Ada Generation",
  "NVIDIA GeForce RTX 4090",
  "NVIDIA L4"
];

const SECURE_GPU_PRIORITY = [
  "NVIDIA RTX A4000",
  "NVIDIA RTX A4500",
  "NVIDIA RTX 4000 Ada Generation",
  "NVIDIA L4",
  "NVIDIA GeForce RTX 3090"
];

/**
 * Build a concise Thai initial_prompt from pronunciation.json keys so Whisper
 * transcribes story proper nouns accurately.
 */
export function buildInitialPromptFromPronunciation(pronunciationPath, maxChars = 180) {
  if (!pronunciationPath || !fs.existsSync(pronunciationPath)) return "";
  try {
    const raw = JSON.parse(fs.readFileSync(pronunciationPath, "utf8"));
    const map = raw?.replacements && typeof raw.replacements === "object" ? raw.replacements : raw;
    if (!map || typeof map !== "object") return "";
    const keys = Object.keys(map).filter((k) => k && !k.startsWith("_") && k !== "ignoreAudit");
    let out = "";
    for (const k of keys) {
      const next = out ? `${out} ${k}` : k;
      if (next.length > maxChars) break;
      out = next;
    }
    return out;
  } catch {
    return "";
  }
}

export function estimateTranscribeJob(fileCount, estAudioMin = 60, hourlyUsd = 0.22, model = "turbo") {
  const speedX = model === "small" ? 55 : model === "turbo" ? 38 : 22;
  const setupMin = 1.4;
  const estGpuMin = Number((estAudioMin / speedX + setupMin).toFixed(1));
  const estCostUsd = Number(((hourlyUsd * estGpuMin) / 60).toFixed(4));
  const estCostThb = Number((estCostUsd * THB_PER_USD).toFixed(2));
  return { fileCount, estAudioMin: Number(estAudioMin.toFixed(1)), estGpuMin, estCostUsd, estCostThb };
}

/**
 * Return self-contained Python CUDA Whisper multi-worker script for RunPod.
 */
export function buildTranscribeWorkerScript() {
  return `#!/usr/bin/env python3
"""
transcribe_worker.py — Fast Multi-Worker RunPod GPU Whisper Transcription (openai-whisper FP16)
"""
import gc, json, multiprocessing as mp, os, queue, shutil, subprocess, sys, time, traceback
from pathlib import Path

os.environ["PYTHONUNBUFFERED"] = "1"
try:
    sys.stdout.reconfigure(line_buffering=True)
except Exception:
    pass


def fmt_sec(sec):
    n = round(float(sec) * 100.0) / 100.0
    if float(n).is_integer():
        return str(int(n))
    s = f"{n:.2f}".rstrip("0").rstrip(".")
    return s


def ffprobe_duration(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=True
    )
    return round(float(r.stdout.strip()), 3)


def is_cuda_oom(err):
    msg = str(err or "").lower()
    return "out of memory" in msg or "cudaerrormemoryallocation" in msg


def resolve_workers(req_workers, vram_gb, file_count, model_name):
    if file_count <= 1:
        return 1
    try:
        n = int(req_workers)
        if 1 <= n <= 4:
            return max(1, min(4, n, file_count))
    except Exception:
        pass
    per_w = 2.8 if model_name in ("turbo", "small", "base", "tiny") else 5.5
    safe = max(1, int((vram_gb - 3.0) // per_w))
    cap = 3 if model_name in ("turbo", "small") else 2
    return max(1, min(cap, safe, file_count))


def _tx_worker(worker_id, cfg, task_q, result_q, remaining, fatal_q):
    try:
        if worker_id > 0:
            time.sleep(worker_id * 1.5)
        import torch
        import whisper

        torch.backends.cuda.matmul.allow_tf32 = True
        torch.backends.cudnn.allow_tf32 = True

        model_name = cfg["model"]
        lang = cfg["lang"]
        init_prompt = cfg.get("initial_prompt") or None
        chunks_dir = Path(cfg["chunks_dir"])
        out_compact = Path(cfg["out_compact"])

        try:
            model = whisper.load_model(model_name, device="cuda")
        except Exception as le:
            if worker_id > 0 and is_cuda_oom(le):
                print(f"[TX-GPU] Worker {worker_id} OOM on load — yielding to Worker 0")
                return
            fatal_q.put((worker_id, f"Model load failed: {le}"))
            return

        while remaining.value > 0:
            try:
                file_name = task_q.get(timeout=0.5)
            except queue.Empty:
                if remaining.value <= 0:
                    break
                continue

            m4a_path = chunks_dir / file_name
            file_id = m4a_path.stem
            try:
                dur_val = ffprobe_duration(m4a_path)
                res = model.transcribe(
                    str(m4a_path),
                    language=lang,
                    fp16=True,
                    beam_size=1,
                    best_of=1,
                    initial_prompt=init_prompt,
                    condition_on_previous_text=True,
                    verbose=False
                )
                lines = []
                for seg in (res.get("segments") or []):
                    txt = str(seg.get("text") or "").replace("\\r", " ").replace("\\n", " ").strip()
                    if not txt:
                        continue
                    s_t = max(0.0, float(seg.get("start") or 0.0))
                    e_t = max(s_t, float(seg.get("end") or s_t))
                    lines.append(f"{fmt_sec(s_t)}-{fmt_sec(e_t)}|{txt}")
                if not lines:
                    raise RuntimeError(f"Empty transcription for {file_name}")
                tmp_txt = out_compact / f"{file_id}.tmp.txt"
                final_txt = out_compact / f"{file_id}.txt"
                tmp_txt.write_text("\\n".join(lines) + "\\n", encoding="utf-8")
                os.replace(str(tmp_txt), str(final_txt))
                with remaining.get_lock():
                    remaining.value -= 1
                result_q.put((file_id, dur_val, len(lines), worker_id))
            except Exception as ge:
                if worker_id > 0 and is_cuda_oom(ge):
                    print(f"[TX-GPU] Worker {worker_id} CUDA OOM on {file_name} — yielding back to queue")
                    task_q.put(file_name)
                    gc.collect()
                    torch.cuda.empty_cache()
                    return
                fatal_q.put((worker_id, f"{file_name}: {ge}\\n{traceback.format_exc()}"))
                return

        del model
        gc.collect()
        torch.cuda.empty_cache()
    except Exception as exc:
        fatal_q.put((worker_id, f"{exc}\\n{traceback.format_exc()}"))


def main():
    t0 = time.time()
    job_path = Path("/workspace/work/tx_job.json")
    cfg = json.loads(job_path.read_text(encoding="utf-8"))
    chunks_dir = Path(cfg["chunks_dir"])
    out_dir = Path(cfg["out_dir"])
    out_compact = Path(cfg["out_compact"])
    out_dir.mkdir(parents=True, exist_ok=True)
    out_compact.mkdir(parents=True, exist_ok=True)

    print("[TX-WORKER] Installing openai-whisper...")
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "openai-whisper"], check=True)

    import torch
    import whisper

    assert torch.cuda.is_available(), "CUDA GPU not detected!"
    gpu_name = torch.cuda.get_device_name(0)
    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
    files = list(cfg["files"])
    model_name = cfg["model"]
    num_workers = resolve_workers(cfg.get("workers", "auto"), vram_gb, len(files), model_name)
    print(f"[TX-GPU] GPU: {gpu_name} ({vram_gb:.1f} GB) | model={model_name} | files={len(files)} | workers={num_workers}")

    # Pre-download model weights once before spawning workers
    print(f"[TX-GPU] Pre-downloading whisper model '{model_name}'...")
    m_pre = whisper.load_model(model_name, device="cpu")
    del m_pre
    gc.collect()

    ctx = mp.get_context("spawn")
    task_q = ctx.Queue()
    result_q = ctx.Queue()
    fatal_q = ctx.Queue()
    remaining = ctx.Value("i", len(files))
    for fn in files:
        task_q.put(fn)

    procs = []
    for wid in range(num_workers):
        p = ctx.Process(target=_tx_worker, args=(wid, cfg, task_q, result_q, remaining, fatal_q))
        p.start()
        procs.append(p)

    durations = {}
    done_count = 0
    while done_count < len(files):
        try:
            fid, dur_val, cue_count, wid = result_q.get(timeout=1.0)
            durations[fid] = dur_val
            done_count += 1
            print(f"[TX-GPU] done {done_count}/{len(files)} (w{wid}) | {fid}.txt ({dur_val:.1f}s, {cue_count} cues) | elapsed={time.time()-t0:.1f}s")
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

    # Preserve exact input ordering in durations.json
    ordered_durations = {}
    for fn in files:
        fid = Path(fn).stem
        if fid not in durations or not (out_compact / f"{fid}.txt").exists():
            raise RuntimeError(f"Missing transcript output for {fid}")
        ordered_durations[fid] = durations[fid]

    (out_dir / "durations.json").write_text(json.dumps(ordered_durations, indent=2) + "\\n", encoding="utf-8")
    elapsed = round(time.time() - t0, 1)
    report = {
        "engine": f"openai-whisper:{model_name}",
        "gpu": gpu_name,
        "vram_gb": round(vram_gb, 1),
        "workers": num_workers,
        "files": len(files),
        "total_audio_sec": round(sum(ordered_durations.values()), 2),
        "elapsed_sec": elapsed
    }
    (out_dir / "transcribe-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))

    remote = os.environ.get("RCLONE_REMOTE", "").strip()
    remote_dir = os.environ.get("REMOTE_OUT_DIR", "").strip()
    if remote and remote_dir:
        dest = f"{remote}:{remote_dir}"
        print(f"[TX-WORKER] Uploading transcripts -> {dest}...")
        subprocess.run(["rclone", "copy", str(out_dir), dest, "--transfers", "4"], check=True)

    print("[RUNPOD-TX-DONE] ALL_TRANSCRIPTS_READY")


if __name__ == "__main__":
    main()
`;
}

function parseArgs(argv) {
  const opts = {
    mode: "run",
    projectDir: "",
    projectSlug: "",
    model: "turbo",
    lang: "th",
    workers: "auto",
    gpu: "auto",
    cloud: "ALL",
    maxPrice: 0.5,
    maxHours: 0.5,
    disk: 30,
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
    } else if (a === "--model" && argv[i + 1]) opts.model = argv[++i].trim();
    else if (a === "--lang" && argv[i + 1]) opts.lang = argv[++i].trim();
    else if (a === "--workers" && argv[i + 1]) opts.workers = argv[++i].trim().toLowerCase();
    else if (a === "--gpu" && argv[i + 1]) opts.gpu = argv[++i].trim();
    else if (a === "--cloud" && argv[i + 1]) opts.cloud = argv[++i].trim().toUpperCase();
    else if (a === "--max-price" && argv[i + 1]) opts.maxPrice = Math.max(0.05, Number(argv[++i]) || 0.5);
    else if (a === "--max-hours" && argv[i + 1]) opts.maxHours = Math.max(0.25, Math.min(2, Number(argv[++i]) || 0.5));
    else if (a === "--rclone-remote" && argv[i + 1]) opts.rcloneRemote = argv[++i].trim();
  }
  return opts;
}

function loadRunpodApiKey() {
  if (process.env.RUNPOD_API_KEY && process.env.RUNPOD_API_KEY.trim()) return process.env.RUNPOD_API_KEY.trim();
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
  const direct = spawnSync("where rclone", { shell: true, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 4000 });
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
  const candidates = [
    path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Links", "rclone.exe"),
    "C:\\ProgramData\\chocolatey\\bin\\rclone.exe",
    "C:\\rclone\\rclone.exe"
  ];
  for (const p of candidates) if (p && fs.existsSync(p)) return p;
  return "";
}

function detectRcloneDriveRemote(rcloneBin, preferred = "") {
  const pref = preferred.replace(/:$/, "");
  const raw = runRclone(rcloneBin, ["config", "dump"], "config dump", 10_000);
  const cfg = JSON.parse(raw || "{}");
  if (pref && cfg[pref]?.type === "drive" && cfg[pref]?.token) return pref;
  for (const [name, sec] of Object.entries(cfg)) {
    if (sec?.type === "drive" && sec?.token) return name;
  }
  return "";
}

function extractRcloneSectionBase64(rcloneBin, remoteName) {
  const cfgPathRes = spawnSync(rcloneBin, ["config", "file"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 8000 });
  if (cfgPathRes.status !== 0) throw new Error("Failed to locate rclone config file.");
  const lines = cfgPathRes.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const cfgPath = lines[lines.length - 1];
  const raw = fs.readFileSync(cfgPath, "utf8");
  const headerRe = new RegExp(`^\\[${remoteName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\s*$`, "m");
  const m = raw.match(headerRe);
  if (!m) throw new Error(`Remote [${remoteName}] not found in ${cfgPath}`);
  const start = m.index;
  const rest = raw.slice(start + m[0].length);
  const nextSec = rest.search(/^\[[^\]]+\]\s*$/m);
  const section = nextSec === -1 ? raw.slice(start) : raw.slice(start, start + m[0].length + nextSec);
  return Buffer.from(section.trim() + "\n", "utf8").toString("base64");
}

function runRclone(rcloneBin, args, label, timeoutMs = 180_000) {
  console.log(`[tx-runpod] rclone ${label}...`);
  const res = spawnSync(rcloneBin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: timeoutMs });
  if (res.status !== 0) throw new Error(`rclone ${label} failed (exit ${res.status}): ${(res.stderr || res.stdout || "").trim()}`);
  return res.stdout || "";
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runpodFetch(apiKey, apiPath, { method = "GET", body, timeoutMs = 30_000 } = {}) {
  const url = `${RUNPOD_API_BASE}${apiPath}`;
  const isIdempotent = method === "GET" || method === "DELETE";
  const maxAttempts = isIdempotent ? 3 : 1;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(body ? { "Content-Type": "application/json" } : {})
        },
        body,
        signal: ac.signal
      });
      clearTimeout(timer);
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      if (!res.ok) {
        const detail = (data && typeof data === "object" && (data.detail || data.title || data.message || JSON.stringify(data))) || String(data || res.statusText);
        const err = new Error(`RunPod API ${method} ${apiPath} -> HTTP ${res.status}: ${detail}`);
        err.status = res.status;
        if (isIdempotent && [429, 502, 503, 504].includes(res.status) && attempt < maxAttempts) {
          await sleep(attempt * 2500);
          continue;
        }
        throw err;
      }
      return { ok: true, status: res.status, data };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxAttempts && /ECONNRESET|ETIMEDOUT|fetch failed/i.test(String(err.message))) {
        await sleep(attempt * 1500);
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
    if (["EXITED", "TERMINATED", "ERROR"].includes(st)) return { ok: false, reason: `pod entered ${st} during boot` };
    if (uptime > 0) return { ok: true };
    if (st === "RUNNING") {
      const sysLog = await peekSseLogs(apiKey, podId, "system", 2500);
      if (/error starting container|OCI runtime create failed|failed to create shim task/i.test(sysLog)) {
        return { ok: false, reason: "broken host container daemon (OCI/runc create failed)" };
      }
      const cLog = await peekSseLogs(apiKey, podId, "container", 2000);
      if (/\[RUNPOD-TX-BOOT\]|\[TX-WORKER\]|data:\s*\{/i.test(cLog)) return { ok: true };
    }
    await sleep(6000);
  }
  return { ok: false, reason: `container never started within ${Math.round(timeoutMs / 1000)}s` };
}

async function terminatePodSafe(apiKey, podId, reason = "cleanup") {
  if (!podId) return;
  try {
    await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`, { method: "DELETE" });
    console.log(`[tx-runpod] [OK] Pod ${podId} terminated (${reason}).`);
  } catch (err) {
    if (err.status === 404) {
      console.log(`[tx-runpod] Pod ${podId} already terminated by terminateOnExit.`);
      return;
    }
    console.error(`[tx-runpod] [WARN] Failed to delete pod ${podId}: ${err.message}`);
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
      console.log(`[tx-runpod] Pod ${podId} status: ${st}`);
      lastStatus = st;
    }
    if (st === "RUNNING") break;
    if (["EXITED", "TERMINATED", "ERROR"].includes(st)) return { finalStatus: st, doneMarkerSeen: false };
    await sleep(4000);
  }

  let stopPolling = false;
  let polledTerminalStatus = "";
  const statusPoller = (async () => {
    while (!stopPolling && Date.now() - startedAt < timeoutMs) {
      await sleep(10_000);
      if (stopPolling) break;
      try {
        const { data: pod } = await runpodFetch(apiKey, `/pods/${encodeURIComponent(podId)}`);
        const st = String(pod?.status || "").toUpperCase();
        if (st && st !== lastStatus) {
          console.log(`[tx-runpod] Pod ${podId} status: ${st}`);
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
        const res = await fetch(`${RUNPOD_API_BASE}/pods/${encodeURIComponent(podId)}/logs?${qs.toString()}`, { headers, signal: ac.signal });
        if (res.status === 404) { polledTerminalStatus = "TERMINATED"; break; }
        if (!res.ok || !res.body) { await sleep(4000); continue; }
        const reader = res.body.getReader();
        const dec = new TextDecoder("utf-8");
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const frames = buf.split(/\r?\n\r?\n/);
          buf = frames.pop() || "";
          for (const frame of frames) {
            let evData = "";
            for (const line of frame.split(/\r?\n/)) {
              if (line.startsWith("id:")) lastEventId = line.slice(3).trim();
              else if (line.startsWith("data:")) evData += (evData ? "\n" : "") + line.slice(5).trim();
            }
            if (!evData) continue;
            let text = evData;
            try {
              const parsed = JSON.parse(evData);
              if (typeof parsed?.message === "string") text = parsed.message;
              else if (typeof parsed?.log === "string") text = parsed.log;
            } catch {}
            for (const l of text.split(/\r?\n/)) {
              if (!l.trim()) continue;
              console.log(`  [pod] ${l}`);
              if (l.includes("[RUNPOD-TX-DONE] ALL_TRANSCRIPTS_READY")) doneMarkerSeen = true;
            }
          }
        }
      } catch (err) {
        if (err.name !== "AbortError") await sleep(3000);
      } finally {
        clearInterval(abortCheck);
      }
      if (doneMarkerSeen || polledTerminalStatus) break;
      await sleep(3000);
    }
  } finally {
    stopPolling = true;
    await statusPoller;
  }
  return { finalStatus: polledTerminalStatus || lastStatus, doneMarkerSeen };
}

function buildBootstrapCommand(remoteJobDir, remoteChunksDir) {
  return [
    "set -euo pipefail",
    'echo "[RUNPOD-TX-BOOT] Whisper GPU container started on $(hostname)"',
    "nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || true",
    "apt-get update -qq && apt-get install -y -qq ffmpeg curl unzip > /dev/null 2>&1",
    "if ! command -v rclone >/dev/null 2>&1; then curl -s https://rclone.org/install.sh | bash > /dev/null 2>&1; fi",
    "mkdir -p /root/.config/rclone /workspace/work /workspace/audio_chunks /workspace/tx_out",
    'printf "%s" "$RCLONE_CONF_B64" | base64 -d > /root/.config/rclone/rclone.conf',
    `rclone copy "\${RCLONE_REMOTE}:${remoteJobDir}" /workspace/work --transfers 4`,
    `rclone copy "\${RCLONE_REMOTE}:${remoteChunksDir}" /workspace/audio_chunks --transfers 8`,
    "python3 -u /workspace/work/transcribe_worker.py"
  ].join(" && ");
}

async function handleCleanup(apiKey) {
  const { data } = await runpodFetch(apiKey, "/pods");
  const pods = Array.isArray(data) ? data : data?.pods || data?.items || [];
  const targets = pods.filter((p) => String(p.name || "").startsWith("hf-tx-"));
  if (!targets.length) {
    console.log("[tx-runpod] No hf-tx-* pods found.");
    return;
  }
  for (const p of targets) await terminatePodSafe(apiKey, p.id, "manual --cleanup");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = loadRunpodApiKey();
  if (!apiKey && !opts.dryRun) throw new Error("RUNPOD_API_KEY not found in .env.runpod");
  if (opts.mode === "cleanup") {
    await handleCleanup(apiKey);
    return;
  }
  if (!opts.projectDir || !fs.existsSync(opts.projectDir)) {
    throw new Error(`Project directory not found. Pass --project stories/<slug>`);
  }

  const chunksDir = path.join(opts.projectDir, "audio", "chunks");
  if (!fs.existsSync(chunksDir)) throw new Error(`Missing audio chunks directory: ${chunksDir}`);
  const allFiles = fs.readdirSync(chunksDir).filter((f) => f.endsWith(".m4a"));
  const partFiles = allFiles.filter((f) => /^part\d+\.m4a$/i.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const shortFiles = allFiles.filter((f) => /^short\d+\.m4a$/i.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const files = [...partFiles, ...shortFiles];
  if (!files.length) throw new Error(`No part*.m4a or short*.m4a files found in ${chunksDir}`);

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
  const refHourly = candidates[0]?.hourlyUsd || 0.22;
  const est = estimateTranscribeJob(files.length, files.length * 5, refHourly, opts.model);
  const pronPath = path.join(opts.projectDir, "pronunciation.json");
  const initialPrompt = buildInitialPromptFromPronunciation(pronPath);

  console.log("\n=== RunPod GPU Whisper Transcription ===");
  console.log(`  Project    : ${opts.projectSlug} (${files.length} audio chunks)`);
  console.log(`  Model      : openai-whisper:${opts.model} (FP16 CUDA) | lang=${opts.lang} | workers=${opts.workers}`);
  console.log(`  Est. Time  : ~${est.estGpuMin} min | Est. Cost: ~$${est.estCostUsd.toFixed(4)} (~${est.estCostThb.toFixed(2)} THB)`);
  if (initialPrompt) console.log(`  Prompt Seed: ${initialPrompt.slice(0, 90)}...`);
  if (candidates.length) {
    console.log("  Candidate GPUs:");
    for (const c of candidates.slice(0, 5)) {
      const cEst = estimateTranscribeJob(files.length, files.length * 5, c.hourlyUsd, opts.model);
      console.log(`    - ${c.gpuId} [${c.cloud}] $${c.hourlyUsd.toFixed(2)}/hr | ~${cEst.estGpuMin}m | ~${cEst.estCostThb.toFixed(2)} THB | avail=${c.availability}`);
    }
  }
  if (opts.dryRun) {
    console.log("\n[DRY-RUN] Verified OK! No RunPod pod created ($0.00 spent).");
    return;
  }
  if (!candidates.length) throw new Error(`No available RunPod GPUs <= $${opts.maxPrice.toFixed(2)}/hr.`);

  const outCompactDir = path.join(opts.projectDir, "transcripts", "parts_compact");
  fs.mkdirSync(outCompactDir, { recursive: true });
  const tmpStage = path.join(opts.projectDir, "transcripts", "_tx_stage");
  fs.mkdirSync(tmpStage, { recursive: true });

  const jobJsonPath = path.join(tmpStage, "tx_job.json");
  const workerPyPath = path.join(tmpStage, "transcribe_worker.py");
  fs.writeFileSync(
    jobJsonPath,
    JSON.stringify(
      {
        model: opts.model,
        lang: opts.lang,
        workers: opts.workers,
        initial_prompt: initialPrompt,
        files,
        chunks_dir: "/workspace/audio_chunks",
        out_dir: "/workspace/tx_out",
        out_compact: "/workspace/tx_out/parts_compact"
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(workerPyPath, buildTranscribeWorkerScript(), "utf8");

  const remoteJobDir = `hf-render/${opts.projectSlug}/tx_job`;
  const remoteChunksDir = `hf-render/${opts.projectSlug}/audio_chunks`;
  const remoteOutDir = `hf-render/${opts.projectSlug}/tx_out`;

  runRclone(rcloneBin, ["mkdir", `${remote}:${remoteJobDir}`], "mkdir remoteJobDir", 60_000);
  try { runRclone(rcloneBin, ["purge", `${remote}:${remoteOutDir}`], "purge stale tx_out", 60_000); } catch {}
  runRclone(rcloneBin, ["copy", tmpStage, `${remote}:${remoteJobDir}`, "--transfers", "4"], "upload tx_job", 120_000);
  runRclone(rcloneBin, ["copy", chunksDir, `${remote}:${remoteChunksDir}`, "--transfers", "8"], "sync audio chunks", 300_000);

  const rcloneConfB64 = extractRcloneSectionBase64(rcloneBin, remote);
  const bootstrapCmd = buildBootstrapCommand(remoteJobDir, remoteChunksDir);
  const stopAtIso = new Date(Date.now() + opts.maxHours * 3600_000).toISOString();
  const safePodName = `hf-tx-${opts.projectSlug.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 32)}`;

  let createdPod = null;
  let chosen = null;
  for (const cand of candidates) {
    const payload = {
      name: safePodName,
      image: IMAGE_CU124,
      cloud: cand.cloud,
      gpu: { id: cand.gpuId, count: 1, minCudaVersion: "12.4", minVcpuCountPerGpu: 4, minRamPerGpu: 16 },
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
      console.log(`\n[tx-runpod] Provisioning pod on ${cand.gpuId} (${cand.cloud}, $${cand.hourlyUsd.toFixed(2)}/hr)...`);
      const { data } = await runpodFetch(apiKey, "/pods", { method: "POST", body: JSON.stringify(payload) });
      if (!data?.id) continue;
      pendingPodId = data.id;
      console.log(`[tx-runpod] Pod ${data.id} created — verifying container boot (up to 90s)...`);
      const boot = await verifyPodContainerBooted(apiKey, data.id, 90_000);
      if (!boot.ok) {
        console.warn(`[tx-runpod] [FAILOVER] Pod ${data.id} failed boot: ${boot.reason}`);
        await terminatePodSafe(apiKey, data.id, `boot failover: ${boot.reason}`);
        pendingPodId = "";
        continue;
      }
      console.log(`[tx-runpod] [OK] Container booted cleanly on ${data.id} (${cand.gpuId})!`);
      createdPod = data;
      chosen = cand;
      pendingPodId = "";
      break;
    } catch (err) {
      console.warn(`[tx-runpod] [WARN] ${cand.gpuId} (${cand.cloud}) rejected: ${err.message}`);
      if (pendingPodId) {
        await terminatePodSafe(apiKey, pendingPodId, `boot check exception: ${err.message}`);
        pendingPodId = "";
      }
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
  const onSig = () => { cleanupOnce("SIGINT").finally(() => process.exit(130)); };
  process.on("SIGINT", onSig);

  try {
    const res = await streamPodLogsUntilDone(apiKey, podId, opts.maxHours * 3600_000 + 60_000);
    if (!res.doneMarkerSeen) {
      throw new Error(`Transcription pod ended (${res.finalStatus}) without ALL_TRANSCRIPTS_READY marker.`);
    }
  } finally {
    process.off("SIGINT", onSig);
    await cleanupOnce("post-run");
  }

  const elapsedSec = Math.round((Date.now() - tStart) / 1000);
  const actualCostUsd = Number(((hourlyUsd * elapsedSec) / 3600).toFixed(4));
  const actualCostThb = Number((actualCostUsd * THB_PER_USD).toFixed(2));
  console.log(`\n[tx-runpod] Runtime: ${(elapsedSec / 60).toFixed(1)} min | Est. cost: $${actualCostUsd.toFixed(4)} (~${actualCostThb.toFixed(2)} THB)`);

  const dlDir = path.join(tmpStage, "dl");
  fs.mkdirSync(dlDir, { recursive: true });
  runRclone(rcloneBin, ["copy", `${remote}:${remoteOutDir}`, dlDir, "--transfers", "4"], "download transcripts", 180_000);

  const dlCompact = path.join(dlDir, "parts_compact");
  for (const f of fs.readdirSync(dlCompact).filter((n) => n.endsWith(".txt"))) {
    fs.copyFileSync(path.join(dlCompact, f), path.join(outCompactDir, f));
  }
  if (fs.existsSync(path.join(dlDir, "durations.json"))) {
    fs.copyFileSync(path.join(dlDir, "durations.json"), path.join(opts.projectDir, "audio", "durations.json"));
  }
  if (fs.existsSync(path.join(dlDir, "transcribe-report.json"))) {
    fs.copyFileSync(path.join(dlDir, "transcribe-report.json"), path.join(opts.projectDir, "transcripts", "transcribe-report.json"));
  }
  fs.rmSync(tmpStage, { recursive: true, force: true });
  console.log(`[tx-runpod] ALL DONE! ${files.length} transcripts saved in: ${outCompactDir}`);
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch((err) => {
    console.error(`\n[tx-runpod] FATAL: ${err.message}`);
    process.exit(1);
  });
}
