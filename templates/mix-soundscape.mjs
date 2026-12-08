#!/usr/bin/env node
/**
 * mix-soundscape.mjs — Offline broadcast narration mastering (-14 LUFS) + real-file BGM/ambience/SFX mixer.
 * Zero synthetic SFX: NEVER uses anoisesrc/sine. Only mixes real audio files registered in manifest.json
 * that actually exist on disk; if none exist, gracefully runs -14 LUFS voice mastering only.
 *
 * Pure Node.js ESM (zero npm dependencies).
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"]);

const AMBIENCE_MATCHERS = [
  { key: "rain", re: /\b(rain|storm|monsoon|thunder)\b|rain|storm/i },
  { key: "river", re: /\b(river|sea|seashore|water|harbor|shore|boat|underwater|canal|lake)\b|river|seashore|harbor|water/i },
  { key: "night", re: /\b(night|moon|midnight|twilight|evening)\b|night|moon/i },
  { key: "forest", re: /\b(forest|jungle|woods|grove)\b|forest|jungle/i },
  { key: "fire", re: /\b(fire|embers|cremation|flame|burn|inferno|firelight)\b|fire|embers|cremation/i },
  { key: "temple", re: /\b(temple|wat|monk|pagoda|shrine|monastery)\b|temple|wat/i },
  { key: "battle", re: /\b(battle|battlefield|war|arena|combat|duel)\b|battle|war/i }
];

/**
 * Broadcast narration mastering filter chain (-14 LUFS).
 * @returns {string}
 */
export function buildVoiceFilter() {
  return "highpass=f=75,lowshelf=g=2:f=180,equalizer=f=3200:t=q:w=1.2:g=1.5,acompressor=threshold=-18dB:ratio=2.5:attack=15:release=180,loudnorm=I=-14:TP=-1.5:LRA=11";
}

function resolveExistingFile(baseDir, entry) {
  if (!entry) return null;
  const candidates = Array.isArray(entry) ? entry : [entry];
  for (const rel of candidates) {
    if (!rel || typeof rel !== "string") continue;
    const abs = path.isAbsolute(rel) ? rel : path.resolve(baseDir || ".", rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return abs;
    }
  }
  return null;
}

function loadManifest(audioLib, providedManifest) {
  if (providedManifest && typeof providedManifest === "object") return providedManifest;
  if (!audioLib) return null;
  const manifestPath = path.resolve(audioLib, "manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return null;
  }
}

function readPartFiles(dataDir) {
  if (!dataDir || !fs.existsSync(dataDir)) return [];
  const entries = fs.readdirSync(dataDir);
  const parts = entries
    .map((name) => {
      const m = /^part(\d+)\.json$/i.exec(name);
      return m ? { num: Number(m[1]), name, fullPath: path.join(dataDir, name) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.num - b.num);

  const loaded = [];
  for (const p of parts) {
    try {
      const json = JSON.parse(fs.readFileSync(p.fullPath, "utf8"));
      loaded.push({ ...p, data: json });
    } catch {
      // Skip malformed JSON silently during planning
    }
  }
  return loaded;
}

/**
 * Plan BGM, ambience, and SFX cues strictly from real files that exist on disk.
 * @param {object} opts
 * @param {string} [opts.dataDir]
 * @param {string} [opts.audioLib]
 * @param {string} [opts.theme="T1"]
 * @param {string} [opts.bgmFile]
 * @param {object} [opts.manifest]
 * @returns {{ bgmPath: string | null, cues: { ambience: Array<object>, sfx: Array<object> }, totalDuration: number }}
 */
export function planSoundscapeCues({
  dataDir = "data",
  audioLib = "../assets/audio-library",
  theme = "T1",
  bgmFile = "",
  manifest = null
} = {}) {
  const libDir = audioLib ? path.resolve(audioLib) : "";
  const mf = loadManifest(libDir, manifest);

  // 1. Resolve BGM (explicit --bgm overrides manifest.bgm[theme])
  let bgmPath = null;
  if (bgmFile) {
    bgmPath = resolveExistingFile(process.cwd(), bgmFile);
  }
  if (!bgmPath && mf && mf.bgm && theme) {
    bgmPath = resolveExistingFile(libDir, mf.bgm[theme]);
  }

  const ambienceCues = [];
  const sfxCues = [];
  let offset = 0;

  const parts = readPartFiles(dataDir);
  const lastSfxAt = new Map();

  const pushSfx = (key, timeSec) => {
    if (!mf || !mf.sfx || !mf.sfx[key]) return;
    const file = resolveExistingFile(libDir, mf.sfx[key]);
    if (!file) return;
    const t = Math.max(0, Number(timeSec.toFixed(3)));
    const prev = lastSfxAt.get(key);
    if (prev !== undefined && Math.abs(t - prev) < 0.5) return;
    lastSfxAt.set(key, t);
    sfxCues.push({ kind: "sfx", key, file, start: t });
  };

  for (const part of parts) {
    const scenes = Array.isArray(part.data?.scenes) ? part.data.scenes : [];
    for (const s of scenes) {
      const sStart = Number(s.start) || 0;
      const sEnd = Number(s.end) || sStart;
      const absStart = Number((offset + sStart).toFixed(3));
      const absEnd = Number((offset + sEnd).toFixed(3));
      const dur = Number(Math.max(0, absEnd - absStart).toFixed(3));

      // Ambience matching against bg + fx + lighting
      if (mf && mf.ambience && dur > 0.2) {
        const hay = [
          String(s.bg || ""),
          Array.isArray(s.fx) ? s.fx.join(" ") : "",
          String(s.lighting || "")
        ].join(" ");

        for (const matcher of AMBIENCE_MATCHERS) {
          if (!matcher.re.test(hay)) continue;
          const file = resolveExistingFile(libDir, mf.ambience[matcher.key]);
          if (!file) continue;

          // Merge contiguous segments of the same ambience key
          const prev = ambienceCues.findLast((c) => c.key === matcher.key && c.file === file);
          if (prev && Math.abs(prev.end - absStart) <= 0.5) {
            prev.end = absEnd;
            prev.duration = Number((prev.end - prev.start).toFixed(3));
          } else {
            ambienceCues.push({
              kind: "ambience",
              key: matcher.key,
              file,
              start: absStart,
              end: absEnd,
              duration: dur
            });
          }
        }
      }

      // SFX matching (title, dip, flash, shake + mid-scene beat.fx)
      if (mf && mf.sfx) {
        const fxList = Array.isArray(s.fx) ? s.fx : [];
        if (s.title) pushSfx("title", absStart);
        if (s.transition === "dip") pushSfx("dip", absStart);
        if (fxList.includes("flash")) pushSfx("flash", absStart);
        if (fxList.includes("shake")) pushSfx("shake", absStart);

        if (Array.isArray(s.beats)) {
          for (const b of s.beats) {
            if (!b || typeof b !== "object") continue;
            const at = Number(b.at);
            if (!Number.isFinite(at) || at < 0) continue;
            if (b.fx === "flash") pushSfx("flash", absStart + at);
            if (b.fx === "shake") pushSfx("shake", absStart + at);
          }
        }
      }
    }

    const partDur =
      typeof part.data?.dur === "number" && part.data.dur > 0
        ? part.data.dur
        : scenes.length > 0
          ? Number(scenes[scenes.length - 1].end) || 0
          : 0;
    offset += partDur;
  }

  return {
    bgmPath,
    cues: {
      ambience: ambienceCues,
      sfx: sfxCues
    },
    totalDuration: Number(offset.toFixed(3))
  };
}

function inferIsVideo(inputPath, explicitIsVideo) {
  if (typeof explicitIsVideo === "boolean") return explicitIsVideo;
  if (!inputPath) return true;
  const ext = path.extname(inputPath).toLowerCase();
  return VIDEO_EXTS.has(ext);
}

function audioEncodeArgs(outputPath) {
  const ext = path.extname(outputPath || "").toLowerCase();
  if (ext === ".mp3") return ["-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000"];
  if (ext === ".wav") return ["-c:a", "pcm_s16le", "-ar", "48000"];
  return ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"];
}

/**
 * Build FFmpeg argument array for voice-only mastering or full real-file soundscape mix.
 * @param {object} opts
 * @returns {string[]}
 */
export function buildFfmpegArgs({
  input,
  output,
  voiceFilter = buildVoiceFilter(),
  bgmPath = null,
  bgmVol = 0.10,
  ambVol = 0.08,
  sfxVol = 0.25,
  cues = { ambience: [], sfx: [] },
  duck = true,
  isVideo
} = {}) {
  const videoMode = inferIsVideo(input, isVideo);
  const ambList = Array.isArray(cues)
    ? cues.filter((c) => c.kind === "ambience")
    : Array.isArray(cues?.ambience)
      ? cues.ambience
      : [];
  const sfxList = Array.isArray(cues)
    ? cues.filter((c) => c.kind === "sfx")
    : Array.isArray(cues?.sfx)
      ? cues.sfx
      : [];

  const hasExtras = Boolean(bgmPath) || ambList.length > 0 || sfxList.length > 0;
  const encArgs = audioEncodeArgs(output);

  // Voice-only mastering path (zero extra inputs)
  if (!hasExtras) {
    const args = ["-y", "-i", input];
    if (videoMode) {
      args.push("-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy");
    }
    args.push("-af", voiceFilter, ...encArgs);
    if (videoMode) {
      args.push("-movflags", "+faststart");
    }
    args.push(output);
    return args;
  }

  // Multi-track real-file mix path
  const args = ["-y", "-i", input];
  let nextIdx = 1;
  let bgmIdx = -1;

  if (bgmPath) {
    bgmIdx = nextIdx++;
    args.push("-stream_loop", "-1", "-i", bgmPath);
  }

  const ambIndexed = ambList.map((cue) => {
    const idx = nextIdx++;
    args.push("-stream_loop", "-1", "-i", cue.file);
    return { ...cue, idx };
  });

  const sfxIndexed = sfxList.map((cue) => {
    const idx = nextIdx++;
    args.push("-i", cue.file);
    return { ...cue, idx };
  });

  const filterParts = [];
  const mixLabels = [];

  // Mastered voice stream
  filterParts.push(`[0:a]${voiceFilter},aformat=sample_rates=48000:channel_layouts=stereo[vraw]`);
  if (bgmPath && duck) {
    filterParts.push("[vraw]asplit=2[voice][sc_key]");
  } else {
    filterParts.push("[vraw]anull[voice]");
  }
  mixLabels.push("[voice]");

  // BGM with 2s fade-in and optional voice-keyed sidechain ducking
  if (bgmPath) {
    filterParts.push(
      `[${bgmIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=2,volume=${bgmVol}[bgm_pre]`
    );
    if (duck) {
      filterParts.push(
        "[bgm_pre][sc_key]sidechaincompress=threshold=0.03:ratio=6:attack=40:release=450[bgm]"
      );
    } else {
      filterParts.push("[bgm_pre]anull[bgm]");
    }
    mixLabels.push("[bgm]");
  }

  // Ambience beds
  ambIndexed.forEach((cue, i) => {
    const dur = Math.max(0.2, Number(cue.duration) || Math.max(0.2, (cue.end || 0) - (cue.start || 0)));
    const fadeIn = Math.min(1.0, dur * 0.25).toFixed(3);
    const fadeOut = Math.min(1.0, dur * 0.25).toFixed(3);
    const fadeOutStart = Math.max(0, dur - Number(fadeOut)).toFixed(3);
    const delayMs = Math.max(0, Math.round((Number(cue.start) || 0) * 1000));
    const label = `[amb${i}]`;
    filterParts.push(
      `[${cue.idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fadeIn},afade=t=out:st=${fadeOutStart}:d=${fadeOut},volume=${ambVol},adelay=${delayMs}|${delayMs}${label}`
    );
    mixLabels.push(label);
  });

  // SFX hits
  sfxIndexed.forEach((cue, j) => {
    const delayMs = Math.max(0, Math.round((Number(cue.start) || 0) * 1000));
    const label = `[sfx${j}]`;
    filterParts.push(
      `[${cue.idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${sfxVol},adelay=${delayMs}|${delayMs}${label}`
    );
    mixLabels.push(label);
  });

  filterParts.push(
    `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2:normalize=0[aout]`
  );

  args.push("-filter_complex", filterParts.join(";"));
  if (videoMode) {
    args.push("-map", "0:v:0", "-map", "[aout]", "-c:v", "copy", ...encArgs, "-shortest", "-movflags", "+faststart");
  } else {
    args.push("-map", "[aout]", ...encArgs);
  }
  args.push(output);
  return args;
}

function findFfmpeg() {
  const probe = spawnSync("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true });
  if (probe.status === 0) return "ffmpeg";

  // Portable WinGet fallback on Windows
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    const wingetRoot = path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
    if (fs.existsSync(wingetRoot)) {
      const stack = [wingetRoot];
      while (stack.length > 0) {
        const dir = stack.pop();
        let entries;
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) stack.push(full);
          else if (e.isFile() && e.name.toLowerCase() === "ffmpeg.exe") return full;
        }
      }
    }
  }
  return "ffmpeg";
}

function parseCliArgs(argv) {
  const opts = {
    input: "",
    output: "",
    dataDir: "data",
    audioLib: "../assets/audio-library",
    theme: "T1",
    bgmFile: "",
    bgmVol: 0.10,
    ambVol: 0.08,
    sfxVol: 0.25,
    duck: true,
    dryRun: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === "--input") opts.input = next();
    else if (arg === "--output") opts.output = next();
    else if (arg === "--data-dir") opts.dataDir = next();
    else if (arg === "--audio-lib") opts.audioLib = next();
    else if (arg === "--theme") opts.theme = next();
    else if (arg === "--bgm") opts.bgmFile = next();
    else if (arg === "--bgm-vol") opts.bgmVol = Number(next());
    else if (arg === "--amb-vol") opts.ambVol = Number(next());
    else if (arg === "--sfx-vol") opts.sfxVol = Number(next());
    else if (arg === "--no-duck") opts.duck = false;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node mix-soundscape.mjs --input <file> --output <file> [--data-dir data] [--audio-lib ../assets/audio-library] [--theme T1] [--bgm <file>] [--bgm-vol 0.10] [--amb-vol 0.08] [--sfx-vol 0.25] [--no-duck] [--dry-run]"
      );
      process.exit(0);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.input || !opts.output) {
    console.error("[mix-soundscape] ERROR: --input and --output are required.");
    process.exit(1);
  }

  const voiceFilter = buildVoiceFilter();
  const plan = planSoundscapeCues({
    dataDir: opts.dataDir,
    audioLib: opts.audioLib,
    theme: opts.theme,
    bgmFile: opts.bgmFile
  });

  const ffmpegArgs = buildFfmpegArgs({
    input: opts.input,
    output: opts.output,
    voiceFilter,
    bgmPath: plan.bgmPath,
    bgmVol: opts.bgmVol,
    ambVol: opts.ambVol,
    sfxVol: opts.sfxVol,
    cues: plan.cues,
    duck: opts.duck
  });

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          voiceFilter,
          bgmPath: plan.bgmPath,
          cues: plan.cues,
          ffmpegArgs
        },
        null,
        2
      )
    );
    process.exit(0);
  }

  if (!fs.existsSync(opts.input)) {
    console.error(`[mix-soundscape] ERROR: input file not found: ${opts.input}`);
    process.exit(1);
  }

  const outDir = path.dirname(path.resolve(opts.output));
  fs.mkdirSync(outDir, { recursive: true });

  const ffmpegBin = findFfmpeg();
  const res = spawnSync(ffmpegBin, ffmpegArgs, { stdio: "inherit", windowsHide: true });
  if (res.error) {
    console.error(`[mix-soundscape] ERROR spawning ffmpeg: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main();
}
