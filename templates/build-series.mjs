// Usage: node scripts/build-series.mjs [01..NN | all] [--root <dir>] [--mode hd2d] [--fps 60]
// Builds lightweight 16:9 data-driven HyperFrames projects in build/partXX/ from data/partXX.json
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const rawArgs = process.argv.slice(2);
let mode = "";
let fpsFlag = "";
let rootArg = "";
const posArgs = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--mode" && rawArgs[i + 1]) mode = rawArgs[++i];
  else if (rawArgs[i] === "--fps" && rawArgs[i + 1]) fpsFlag = rawArgs[++i];
  else if (rawArgs[i] === "--root" && rawArgs[i + 1]) rootArg = rawArgs[++i];
  else posArgs.push(rawArgs[i]);
}
const arg = posArgs[0] || "all";
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();
const dataDir = path.join(rootDir, "data");
const engineDir = path.join(rootDir, "engine");
const assetsDir = path.join(rootDir, "assets");
const chunksDir = path.join(rootDir, "audio", "chunks");
const buildRoot = path.join(rootDir, "build");

function tryDelegateHd2d() {
  const sampleFile = arg === "all"
    ? (fs.existsSync(dataDir) ? fs.readdirSync(dataDir).find((f) => /^part\d+(?:_hd2d)?\.json$/i.test(f)) : null)
    : `part${arg}.json`;
  let isHd2d = mode === "hd2d";
  if (!isHd2d && sampleFile && fs.existsSync(path.join(dataDir, sampleFile))) {
    try {
      const sample = JSON.parse(fs.readFileSync(path.join(dataDir, sampleFile), "utf8"));
      if (sample && (sample.engine === "hd2d" || sample.engine === "hd2d-v3")) isHd2d = true;
    } catch {
      // Fall through to SVG builder
    }
  }
  if (!isHd2d) return false;
  const hd2dCandidates = [
    path.join(rootDir, "engine-hd2d", "scripts", "build-hd2d.mjs"),
    path.join(path.dirname(rootDir), "engine-hd2d", "scripts", "build-hd2d.mjs"),
    path.join(rootDir, ".agents", "skills", "audio-story-video", "templates", "engine-hd2d", "scripts", "build-hd2d.mjs")
  ];
  const hd2dScript = hd2dCandidates.find((p) => fs.existsSync(p));
  if (!hd2dScript) throw new Error("HD-2D mode requested, but engine-hd2d/scripts/build-hd2d.mjs was not found.");
  const target = arg === "all" ? "all" : `part${arg}`;
  const runArgs = [hd2dScript, rootDir, target];
  if (fpsFlag) runArgs.push("--fps", fpsFlag);
  const res = spawnSync(process.execPath, runArgs, { stdio: "inherit", windowsHide: true });
  process.exit(res.status ?? 0);
}

tryDelegateHd2d();

const XF = 0.4;

function readStoryMeta() {
  const cfgPath = path.join(engineDir, "story-config.js");
  if (!fs.existsSync(cfgPath)) {
    return { hasConfig: false, title: null, defaultBg: null };
  }
  const src = fs.readFileSync(cfgPath, "utf8");
  const titleMatch = src.match(/\btitle\s*:\s*["']([^"']+)["']/);
  const bgMatch = src.match(/\bdefaultBg\s*:\s*["']([^"']+)["']/);
  return {
    hasConfig: true,
    cfgPath,
    title: titleMatch ? titleMatch[1] : null,
    defaultBg: bgMatch ? bgMatch[1] : null
  };
}

const storyMeta = readStoryMeta();

function buildPart(num) {
  const partId = `part${num}`;
  const jsonPath = path.join(dataDir, `${partId}.json`);
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Missing ${jsonPath}`);
  }
  const spec = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const scenes = spec.scenes || spec;
  const dur = Number(spec.dur || (scenes.length ? scenes[scenes.length - 1].end : 300));
  const outDir = path.join(buildRoot, partId);
  const outAssets = path.join(outDir, "assets");

  fs.mkdirSync(path.join(outAssets, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(outAssets, "audio"), { recursive: true });

  // Copy real local painted 16:9 AI backdrops referenced by this part when assets/bgs/ exists (Option C Hybrid; no junctions/symlinks)
  const bgSrcDir = path.join(assetsDir, "bgs");
  if (fs.existsSync(bgSrcDir)) {
    const usedBgs = new Set();
    const fbBg = storyMeta.defaultBg || spec.defaultBg || (scenes[0] && scenes[0].bg);
    if (fbBg) usedBgs.add(fbBg);
    for (const s of scenes) {
      if (s && s.bg) usedBgs.add(s.bg);
    }
    let copiedAnyBg = false;
    for (const bgId of usedBgs) {
      for (const ext of [".jpg", ".png"]) {
        const srcBg = path.join(bgSrcDir, `${bgId}${ext}`);
        if (fs.existsSync(srcBg)) {
          if (!copiedAnyBg) {
            fs.mkdirSync(path.join(outAssets, "bgs"), { recursive: true });
            copiedAnyBg = true;
          }
          fs.copyFileSync(srcBg, path.join(outAssets, "bgs", `${bgId}${ext}`));
          break;
        }
      }
    }
  }

  // Copy real local painted 16:9 Key-Art Cutscenes referenced by this part when assets/cutscenes/ exists (Option C Hybrid)
  const csSrcDir = path.join(assetsDir, "cutscenes");
  const usedCs = new Set();
  for (const s of scenes) {
    if (s && s.cutscene) usedCs.add(s.cutscene);
  }
  if (usedCs.size > 0 && fs.existsSync(csSrcDir)) {
    let copiedAnyCs = false;
    for (const csId of usedCs) {
      for (const ext of [".jpg", ".png"]) {
        const srcCs = path.join(csSrcDir, `${csId}${ext}`);
        if (fs.existsSync(srcCs)) {
          if (!copiedAnyCs) {
            fs.mkdirSync(path.join(outAssets, "cutscenes"), { recursive: true });
            copiedAnyCs = true;
          }
          fs.copyFileSync(srcCs, path.join(outAssets, "cutscenes", `${csId}${ext}`));
          break;
        }
      }
    }
  }

  // Copy real local PNG signature props referenced by this part when assets/props/ exists (Option C Hybrid)
  const propSrcDir = path.join(assetsDir, "props");
  const usedProps = new Set();
  for (const s of scenes) {
    if (s && s.prop) usedProps.add(s.prop);
  }
  if (usedProps.size > 0 && fs.existsSync(propSrcDir)) {
    let copiedAnyProp = false;
    for (const pId of usedProps) {
      for (const fname of [`prop-${pId}.png`, `${pId}.png`]) {
        const srcP = path.join(propSrcDir, fname);
        if (fs.existsSync(srcP)) {
          if (!copiedAnyProp) {
            fs.mkdirSync(path.join(outAssets, "props"), { recursive: true });
            copiedAnyProp = true;
          }
          fs.copyFileSync(srcP, path.join(outAssets, "props", fname));
          break;
        }
      }
    }
  }

  // Copy engine + shared assets locally (required for HyperFrames Studio preview realpath check on Windows)
  for (const f of ["engine.js", "backgrounds.js", "fx.css"]) {
    fs.copyFileSync(path.join(engineDir, f), path.join(outDir, f));
  }
  if (storyMeta.hasConfig) {
    fs.copyFileSync(storyMeta.cfgPath, path.join(outDir, "story-config.js"));
  }
  fs.copyFileSync(path.join(assetsDir, "gsap.min.js"), path.join(outAssets, "gsap.min.js"));
  fs.copyFileSync(path.join(assetsDir, "characters.js"), path.join(outAssets, "characters.js"));
  fs.copyFileSync(path.join(assetsDir, "anim-helpers.js"), path.join(outAssets, "anim-helpers.js"));
  fs.copyFileSync(path.join(assetsDir, "fonts", "NotoSerifThai.ttf"), path.join(outAssets, "fonts", "NotoSerifThai.ttf"));

  const m4aSrc = path.join(chunksDir, `${partId}.m4a`);
  const mp3Src = path.join(assetsDir, "audio", `${partId}.mp3`);
  const audioFile = fs.existsSync(m4aSrc) ? `${partId}.m4a` : `${partId}.mp3`;
  fs.copyFileSync(fs.existsSync(m4aSrc) ? m4aSrc : mp3Src, path.join(outAssets, "audio", audioFile));

  const fallbackBg = storyMeta.defaultBg || spec.defaultBg || (scenes[0] && scenes[0].bg) || "default";
  const pageTitle = storyMeta.title || spec.title || "Animated Story";

  // Normalize scenes while preserving all v2 fields
  const norm = scenes.map((s, idx) => ({
    id: `s${String(idx + 1).padStart(4, "0")}`,
    gi: idx,
    start: Number(s.start),
    end: Number(s.end),
    os: Number(s.start),
    oe: Number(s.end),
    cont: Boolean(s.cont),
    bg: s.bg || fallbackBg,
    cutscene: s.cutscene || undefined,
    insert: s.insert || undefined,
    videoCutscene: s.videoCutscene || undefined,
    char: Array.isArray(s.char) ? s.char : [],
    pose: Array.isArray(s.pose) ? s.pose : [],
    mood: Array.isArray(s.mood) ? s.mood : undefined,
    enterAt: Array.isArray(s.enterAt) ? s.enterAt : undefined,
    crowd: s.crowd || undefined,
    prop: s.prop || undefined,
    heldProp: Array.isArray(s.heldProp) ? s.heldProp : undefined,
    staging: s.staging || undefined,
    shot: s.shot || "wide",
    transition: s.transition || undefined,
    lighting: s.lighting || undefined,
    grade: s.grade || undefined,
    focus: s.focus !== undefined ? s.focus : undefined,
    facing: Array.isArray(s.facing) ? s.facing : undefined,
    actionType: Array.isArray(s.actionType) ? s.actionType : undefined,
    beats: Array.isArray(s.beats) ? s.beats : undefined,
    fx: Array.isArray(s.fx) ? s.fx : [],
    cam: s.cam || "zoom-in",
    title: s.title || undefined,
    chapter: s.chapter || undefined,
    metric: s.metric || undefined,
    theme: s.theme || undefined,
    seed: idx + 1 + Number(num) * 100
  }));

  fs.writeFileSync(
    path.join(outDir, "data.js"),
    `window.SCENES=${JSON.stringify(norm)};\nwindow.PART=${JSON.stringify({ name: partId, start: 0, dur })};\n`,
    "utf8"
  );

  const clipDivs = norm
    .map((s, idx) => {
      const nextScene = idx < norm.length - 1 ? norm[idx + 1] : null;
      const overlap =
        !nextScene || nextScene.transition === "cut" || nextScene.transition === "dip"
          ? 0
          : XF;
      const clipDur = Number((Math.min(dur, s.end + overlap) - s.start).toFixed(2));
      const track = (idx % 2) + 1;
      return `      <div id="${s.id}" class="clip scene" data-start="${s.start}" data-duration="${clipDur}" data-track-index="${track}" data-track-kind="graphics" style="z-index:${idx + 1}" data-layout-allow-overflow data-layout-allow-overlap><div class="scene-inner"></div></div>`;
    })
    .join("\n");

  const configScriptTag = storyMeta.hasConfig ? `\n    <script src="story-config.js"></script>` : "";

  const html = `<!doctype html>
<html lang="th" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <title>${pageTitle} — ${partId}</title>
    <script src="assets/gsap.min.js"></script>
    <script src="assets/characters.js"></script>
    <script src="assets/anim-helpers.js"></script>
    <link rel="stylesheet" href="fx.css" />
    <style>
      @font-face {
        font-family: "NotoSerifThai";
        src: url("assets/fonts/NotoSerifThai.ttf") format("truetype");
        font-weight: 100 900;
        font-style: normal;
        font-display: block;
      }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #0c0811; font-family: "NotoSerifThai", serif; }
      #root { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: #0c0811; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${dur}" data-width="1920" data-height="1080" data-fps="30">
${clipDivs}
      <audio id="narration" class="clip" src="assets/audio/${audioFile}" data-start="0" data-duration="${dur}" data-track-index="10" data-volume="1"></audio>
    </div>
    <script src="data.js"></script>
    <script src="backgrounds.js"></script>${configScriptTag}
    <script src="engine.js"></script>
  </body>
</html>
`;

  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  fs.writeFileSync(
    path.join(outDir, "hyperframes.json"),
    JSON.stringify({ $schema: "https://hyperframes.heygen.com/schema/hyperframes.json", paths: { blocks: "compositions", components: "compositions/components", assets: "assets" }, media: { autoProxy: true }, authoringSkill: "hyperframes" }, null, 2),
    "utf8"
  );
  fs.writeFileSync(
    path.join(outDir, "meta.json"),
    JSON.stringify({ id: partId, name: partId }, null, 2),
    "utf8"
  );
  console.log(`Built build/${partId}: ${norm.length} scenes, duration ${dur}s, audio=${audioFile}`);
}

const targets =
  arg === "all"
    ? fs.readdirSync(dataDir).filter((f) => /^part\d{2}\.json$/.test(f)).sort().map((f) => f.slice(4, 6))
    : [arg];

for (const n of targets) buildPart(n);
