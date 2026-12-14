#!/usr/bin/env node
/**
 * splice-cutscenes.mjs — Zero Audio-Drift FFmpeg Cutscene Overlay Splicer (v3)
 *
 * Overlays normalized 1920x1080@60fps muted Google Flow MP4 cutscenes onto the
 * HyperFrames base video timeline using Alpha Fade (format=yuva420p + fade=alpha=1)
 * or hard_cut — NEVER uses xfade trimming, so total duration matches narration 100%.
 *
 * Usage:
 *   node scripts/splice-cutscenes.mjs --data data/part01.json --base renders/part01_base.mp4 --output renders/part01_16x9.mp4 [--cutscenes-dir assets/cutscenes] [--fps 60] [--dry-run]
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const MIN_SPEED = 0.75;
export const MAX_SPEED = 1.15;
export const CROSSFADE_DUR = 0.25;

function findBinary(name) {
  const probe = spawnSync(name, ["-version"], { encoding: "utf8", windowsHide: true });
  if (probe.status === 0) return name;
  const localAppData = process.env.LOCALAPPDATA || "";
  if (localAppData) {
    const winGetRoot = path.join(localAppData, "Microsoft", "WinGet", "Packages");
    if (fs.existsSync(winGetRoot)) {
      const pkgs = fs.readdirSync(winGetRoot).filter((d) => /ffmpeg/i.test(d));
      for (const pkg of pkgs) {
        const pkgDir = path.join(winGetRoot, pkg);
        const subs = fs.readdirSync(pkgDir).filter((d) => /ffmpeg/i.test(d));
        for (const sub of subs) {
          const exe = path.join(pkgDir, sub, "bin", `${name}.exe`);
          if (fs.existsSync(exe)) return exe;
        }
      }
    }
  }
  return name;
}

export function probeVideoDuration(videoPath, ffprobeBin = null) {
  const bin = ffprobeBin || findBinary("ffprobe");
  const res = spawnSync(
    bin,
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoPath],
    { encoding: "utf8", windowsHide: true }
  );
  if (res.status !== 0) return null;
  const val = Number((res.stdout || "").trim());
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Clamp speed strictly within [0.75x, 1.15x] so cutscenes never stutter or look sped-up.
 */
export function clampSpeed(clipDur, slotDur) {
  if (!Number.isFinite(clipDur) || clipDur <= 0 || !Number.isFinite(slotDur) || slotDur <= 0) {
    return 1.0;
  }
  const raw = clipDur / slotDur;
  return Number(Math.min(MAX_SPEED, Math.max(MIN_SPEED, raw)).toFixed(4));
}

function normalizeCutsceneRef(rawRef, sceneTransition) {
  if (!rawRef) return null;
  if (typeof rawRef === "string") {
    return {
      id: rawRef,
      file: `${rawRef}.mp4`,
      transition: sceneTransition === "crossfade" ? "crossfade" : "hard_cut",
      fillMode: "kenburns"
    };
  }
  if (typeof rawRef === "object" && (rawRef.id || rawRef.file)) {
    const id = rawRef.id || path.basename(rawRef.file, path.extname(rawRef.file));
    return {
      id,
      file: rawRef.file || `${id}.mp4`,
      transition: (rawRef.transition || sceneTransition) === "crossfade" ? "crossfade" : "hard_cut",
      fillMode: rawRef.fillMode === "cutback" ? "cutback" : "kenburns",
      clipDurHint: Number(rawRef.clipDur) || null
    };
  }
  return null;
}

/**
 * Build deterministic splice plan from data/partXX.json scenes.
 */
export function buildSplicePlan(spec, opts = {}) {
  const fps = Number(opts.fps || spec?.fps || 60);
  const cutscenesDir = path.resolve(opts.cutscenesDir || path.join(opts.projectDir || ".", "assets", "cutscenes"));
  const dryRun = Boolean(opts.dryRun);
  const mockClipDur = Number(opts.mockClipDur || 0);
  const ffprobeBin = opts.ffprobeBin || null;

  const entries = [];
  for (let i = 0; i < (spec?.scenes || []).length; i++) {
    const s = spec.scenes[i];
    if (!s || !s.videoCutscene) continue;
    const ref = normalizeCutsceneRef(s.videoCutscene, s.transition);
    if (!ref) continue;

    const start = Number(s.start);
    const end = Number(s.end);
    const slotDur = Number((end - start).toFixed(4));
    if (slotDur <= 0.05) continue;

    const clipPath = path.isAbsolute(ref.file) ? ref.file : path.join(cutscenesDir, ref.file);
    const exists = fs.existsSync(clipPath);
    let clipDur = exists ? probeVideoDuration(clipPath, ffprobeBin) : null;
    if (!clipDur) {
      if (dryRun) {
        clipDur = mockClipDur || ref.clipDurHint || 5.0;
      } else {
        throw new Error(`Missing or unreadable Flow cutscene MP4: ${clipPath}`);
      }
    }

    const speed = clampSpeed(clipDur, slotDur);
    const scaledDur = Number((clipDur / speed).toFixed(4));
    const needsExtension = scaledDur < slotDur - 0.04;
    const tailDur = needsExtension ? Number((slotDur - scaledDur).toFixed(4)) : 0;
    const overlayDur = needsExtension && ref.fillMode === "cutback" ? scaledDur : slotDur;
    const overlayEnd = Number((start + overlayDur).toFixed(4));
    const fadeDur = ref.transition === "crossfade" ? Number(Math.min(CROSSFADE_DUR, overlayDur / 3).toFixed(4)) : 0;

    entries.push({
      index: entries.length,
      sceneIndex: i,
      id: ref.id,
      clipPath,
      exists,
      start,
      end,
      slotDur,
      clipDur,
      speed,
      scaledDur,
      needsExtension,
      tailDur,
      fillMode: ref.fillMode,
      overlayDur,
      overlayEnd,
      transition: ref.transition,
      fadeDur
    });
  }

  return { fps, entries };
}

/**
 * Build zero-drift FFmpeg overlay filter_complex (ZERO xfade!).
 * Base video [0:v] & audio [0:a?] preserve 100% original length and sync.
 */
export function buildOverlayFilterComplex(plan) {
  const fps = plan.fps || 60;
  const filters = [];
  filters.push(`[0:v]fps=${fps},setsar=1,format=yuv420p[vbase0]`);

  let prevLabel = "vbase0";
  for (let i = 0; i < plan.entries.length; i++) {
    const e = plan.entries[i];
    const inIdx = i + 1;
    const csLabel = `cs${i}`;
    const outLabel = i === plan.entries.length - 1 ? "vout" : `vbase${i + 1}`;
    const ptsFactor = Number((1 / e.speed).toFixed(6));

    const chain = [
      `scale=1920:1080:force_original_aspect_ratio=increase`,
      `crop=1920:1080`,
      `fps=${fps}`,
      `setsar=1`,
      `setpts=${ptsFactor}*PTS`
    ];

    if (e.needsExtension && e.fillMode === "kenburns" && e.tailDur > 0.04) {
      // Hold final frame cleanly + gentle 6% Ken-Burns zoom across tailDur so motion never freezes
      const tStart = e.scaledDur.toFixed(4);
      const tDur = e.tailDur.toFixed(4);
      chain.push(`tpad=stop_mode=clone:stop_duration=${tDur}`);
      chain.push(
        `scale=w='trunc(1920*(1+0.06*max(0,min(1,(t-${tStart})/${tDur})))/2)*2':h='trunc(1080*(1+0.06*max(0,min(1,(t-${tStart})/${tDur})))/2)*2':eval=frame`
      );
      chain.push(`crop=1920:1080`);
    }

    chain.push(`trim=duration=${e.overlayDur.toFixed(4)}`);
    chain.push(`setpts=PTS-STARTPTS`);

    if (e.transition === "crossfade" && e.fadeDur > 0.01) {
      const fadeOutStart = Math.max(0, e.overlayDur - e.fadeDur).toFixed(4);
      const fd = e.fadeDur.toFixed(4);
      chain.push(`format=yuva420p`);
      chain.push(`fade=t=in:st=0:d=${fd}:alpha=1`);
      chain.push(`fade=t=out:st=${fadeOutStart}:d=${fd}:alpha=1`);
    } else {
      chain.push(`format=yuv420p`);
    }

    chain.push(`setpts=PTS+${e.start.toFixed(4)}/TB`);
    filters.push(`[${inIdx}:v]${chain.join(",")}[${csLabel}]`);
    filters.push(
      `[${prevLabel}][${csLabel}]overlay=eof_action=pass:enable='between(t,${e.start.toFixed(4)},${e.overlayEnd.toFixed(4)})'[${outLabel}]`
    );
    prevLabel = outLabel;
  }

  return filters.join(";");
}

export function buildFfmpegArgs(plan, baseVideoPath, outputVideoPath) {
  const args = ["-y", "-i", baseVideoPath];
  for (const e of plan.entries) {
    args.push("-an", "-i", e.clipPath);
  }
  const filterComplex = buildOverlayFilterComplex(plan);
  args.push(
    "-filter_complex", filterComplex,
    "-map", "[vout]",
    "-map", "0:a?",
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "18",
    "-pix_fmt", "yuv420p",
    "-r", String(plan.fps || 60),
    "-c:a", "copy",
    "-movflags", "+faststart",
    outputVideoPath
  );
  return { args, filterComplex };
}

export function splicePartCutscenes(opts = {}) {
  const dataPath = path.resolve(opts.data);
  const basePath = path.resolve(opts.base);
  const outputPath = path.resolve(opts.output);
  const projectDir = path.resolve(opts.projectDir || path.dirname(path.dirname(dataPath)));
  const dryRun = Boolean(opts.dryRun);

  if (!fs.existsSync(dataPath)) throw new Error(`Missing data JSON: ${dataPath}`);
  const spec = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  const plan = buildSplicePlan(spec, {
    projectDir,
    cutscenesDir: opts.cutscenesDir,
    fps: opts.fps,
    dryRun,
    mockClipDur: opts.mockClipDur
  });

  if (plan.entries.length === 0) {
    if (!dryRun && basePath !== outputPath) {
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.copyFileSync(basePath, outputPath);
    }
    return { spliced: false, plan, filterComplex: "", ffmpegArgs: [] };
  }

  const { args, filterComplex } = buildFfmpegArgs(plan, basePath, outputPath);
  if (dryRun) {
    return { spliced: true, dryRun: true, plan, filterComplex, ffmpegArgs: args };
  }

  if (!fs.existsSync(basePath)) throw new Error(`Missing base video: ${basePath}`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const ffmpegBin = findBinary("ffmpeg");
  const res = spawnSync(ffmpegBin, args, { encoding: "utf8", windowsHide: true });
  if (res.status !== 0) {
    throw new Error(`FFmpeg cutscene overlay failed (exit ${res.status}):\n${res.stderr || res.stdout}`);
  }
  return { spliced: true, dryRun: false, plan, filterComplex, ffmpegArgs: args, outputPath };
}

function parseCliArgs(argv) {
  const opts = {
    data: "",
    base: "",
    output: "",
    cutscenesDir: "",
    projectDir: "",
    fps: 60,
    dryRun: false,
    mockClipDur: 0
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--data") opts.data = argv[++i];
    else if (a === "--base") opts.base = argv[++i];
    else if (a === "--output") opts.output = argv[++i];
    else if (a === "--cutscenes-dir") opts.cutscenesDir = argv[++i];
    else if (a === "--project-dir") opts.projectDir = argv[++i];
    else if (a === "--fps") opts.fps = Number(argv[++i]) || 60;
    else if (a === "--mock-clip-dur") opts.mockClipDur = Number(argv[++i]) || 0;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node splice-cutscenes.mjs --data data/part01.json --base renders/part01_base.mp4 --output renders/part01_16x9.mp4 [--cutscenes-dir assets/cutscenes] [--fps 60] [--dry-run]"
      );
      process.exit(0);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.data || !opts.base || !opts.output) {
    console.error("Required flags: --data <partXX.json> --base <base.mp4> --output <out.mp4>");
    process.exit(1);
  }
  const result = splicePartCutscenes(opts);
  if (opts.dryRun) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `[splice-cutscenes] Done: ${opts.output} (${result.plan.entries.length} cutscene overlay(s) @ ${result.plan.fps}fps, zero audio drift)`
    );
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  main();
}
