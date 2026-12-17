#!/usr/bin/env node
// engine-hd2d/scripts/build-hd2d.mjs
// Builds standalone, 100% offline HyperFrames HD-2D composition(s) from JSON spec(s).
// Usage: node c:\Users\Acer\jobjab\story\engine-hd2d\scripts\build-hd2d.mjs <projectDir> <dataName|all> [audioFile]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const THREE_ROOT = path.resolve(ENGINE_ROOT, "..", "engine-3d", "node_modules", "three");
const LOCAL_GSAP = path.join(ENGINE_ROOT, "lib", "gsap.min.js");

const CROWD_EXTRAS = {
  villagers: ["extra-villager-m1", "extra-villager-f1", "extra-elder-m", "extra-elder-f"],
  courtiers: ["extra-maid", "extra-elder-m", "extra-elder-f"],
  soldiers:  ["extra-soldier"]
};

const TITLE_THEMES = {
  default: {
    bg: "linear-gradient(90deg, rgba(12,7,5,0) 10%, rgba(12,7,5,0.74) 30%, rgba(12,7,5,0.74) 70%, rgba(12,7,5,0) 90%)",
    color: "#f7da8d",
    shadow: "0 6px 24px rgba(0,0,0,0.9), 0 0 36px rgba(240,190,82,0.4)",
    subColor: "#fff4dc"
  },
  "emerald-gold": {
    bg: "linear-gradient(90deg, rgba(6,30,22,0) 10%, rgba(6,30,22,0.84) 28%, rgba(6,30,22,0.84) 72%, rgba(6,30,22,0) 90%)",
    color: "#ffe594",
    shadow: "0 6px 24px rgba(0,0,0,0.92), 0 0 42px rgba(64,218,162,0.42)",
    subColor: "#fff4dc"
  },
  "river-amber": {
    bg: "linear-gradient(90deg, rgba(7,26,38,0) 10%, rgba(7,26,38,0.88) 28%, rgba(7,26,38,0.88) 72%, rgba(7,26,38,0) 90%)",
    color: "#ffd97a",
    shadow: "0 6px 24px rgba(0,0,0,0.92), 0 0 42px rgba(48,186,196,0.44)",
    subColor: "#fff4dc"
  },
  T1: {
    bg: "linear-gradient(90deg, rgba(32,18,8,0) 10%, rgba(32,18,8,0.84) 28%, rgba(32,18,8,0.84) 72%, rgba(32,18,8,0) 90%)",
    color: "#ffd875",
    shadow: "0 6px 24px rgba(0,0,0,0.92), 0 0 40px rgba(238,180,68,0.45)",
    subColor: "#fff3d6"
  },
  T2: {
    bg: "linear-gradient(90deg, rgba(16,14,44,0) 10%, rgba(28,16,52,0.88) 28%, rgba(68,14,22,0.88) 72%, rgba(16,14,44,0) 90%)",
    color: "#ffdf7e",
    shadow: "0 6px 24px rgba(0,0,0,0.94), 0 0 42px rgba(212,56,46,0.45)",
    subColor: "#ffecc8"
  },
  T3: {
    bg: "linear-gradient(90deg, rgba(10,15,24,0) 10%, rgba(12,18,30,0.90) 28%, rgba(12,18,30,0.90) 72%, rgba(10,15,24,0) 90%)",
    color: "#ffb07a",
    shadow: "0 6px 26px rgba(0,0,0,0.96), 0 0 44px rgba(216,74,42,0.48)",
    subColor: "#d9e2ec"
  },
  T4: {
    bg: "linear-gradient(90deg, rgba(24,20,17,0) 10%, rgba(28,23,19,0.88) 28%, rgba(28,23,19,0.88) 72%, rgba(24,20,17,0) 90%)",
    color: "#e8d5b5",
    shadow: "0 6px 24px rgba(0,0,0,0.94), 0 0 32px rgba(186,154,108,0.34)",
    subColor: "#f2e9da"
  },
  T5: {
    bg: "linear-gradient(90deg, rgba(16,46,52,0) 10%, rgba(18,54,60,0.84) 28%, rgba(18,54,60,0.84) 72%, rgba(16,46,52,0) 90%)",
    color: "#ffe89a",
    shadow: "0 6px 22px rgba(0,0,0,0.86), 0 0 38px rgba(104,214,196,0.42)",
    subColor: "#f7fffc"
  },
  T6: {
    bg: "linear-gradient(90deg, rgba(8,18,44,0) 10%, rgba(10,24,58,0.90) 28%, rgba(10,24,58,0.90) 72%, rgba(8,18,44,0) 90%)",
    color: "#ffdf6e",
    shadow: "0 6px 26px rgba(0,0,0,0.94), 0 0 46px rgba(72,148,255,0.48)",
    subColor: "#e8f1ff"
  }
};

function normalizeAssetRel(fileUrl) {
  if (!fileUrl || typeof fileUrl !== "string") return null;
  let rel = fileUrl.replace(/\\/g, "/").replace(/^\.\//, "");
  if (rel.startsWith("assets/")) rel = rel.slice("assets/".length);
  if (!rel || rel.startsWith("/") || rel.includes("..")) return null;
  return rel;
}

const rawArgs = process.argv.slice(2);
let explicitFps = 0;
const posArgs = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--fps" && rawArgs[i + 1]) {
    explicitFps = Number(rawArgs[++i]) || 0;
  } else {
    posArgs.push(rawArgs[i]);
  }
}
const projectDir = path.resolve(posArgs[0] || process.cwd());
const targetArg = posArgs[1] || "part01_hd2d";
const explicitAudio = posArgs[2];

function loadManifestPoseMeta(projDir, charIds) {
  const candidates = [
    path.join(projDir, "asset-library", "manifest.json"),
    path.join(path.dirname(projDir), "asset-library", "manifest.json"),
    path.join(ENGINE_ROOT, "..", "asset-library", "manifest.json")
  ];
  const manifestPath = candidates.find((p) => fs.existsSync(p));
  if (!manifestPath) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const out = {};
    for (const entry of manifest.chars || []) {
      if (charIds.has(entry.id) && entry.posesMeta && typeof entry.posesMeta === "object") {
        out[entry.id] = entry.posesMeta;
      }
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

function isV3Spec(spec) {
  if (spec.engine === "hd2d-v3" || spec.fps === 60) return true;
  const v3Shots = new Set(["over_shoulder", "dutch_tilt", "whip_pan", "insert_prop", "push_in", "wide_parallax"]);
  for (const s of spec.scenes || []) {
    if (s.insert || s.videoCutscene || (Array.isArray(s.beats) && s.beats.length > 0) || (s.shot && v3Shots.has(s.shot))) {
      return true;
    }
  }
  return false;
}

function copyIfExists(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required asset: ${src}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function buildOne(dataName, audioOverride) {
  const dataPath = path.join(projectDir, "data", `${dataName}.json`);
  if (!fs.existsSync(dataPath)) {
    throw new Error(`Missing data JSON: ${dataPath}`);
  }

  const spec = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  const dur = Number(spec.dur || 300);
  const outDir = path.join(projectDir, "build", dataName);
  const outAssets = path.join(outDir, "assets");
  const outThree = path.join(outAssets, "lib", "three");
  const outSrc = path.join(outAssets, "src");
  const outAudio = path.join(outAssets, "audio");

  // Clear stale art subdirs so only assets used by this part remain (compact ZIP + fast load)
  for (const sub of ["chars", "props", "bgs", "cutscenes", "inserts"]) {
    const p = path.join(outAssets, sub);
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    fs.mkdirSync(p, { recursive: true });
  }
  fs.mkdirSync(outThree, { recursive: true });
  fs.mkdirSync(outSrc, { recursive: true });
  fs.mkdirSync(outAudio, { recursive: true });

  // 1. Copy local offline Three.js core + module & GSAP (zero CDN dependency!)
  for (const f of ["three.module.js", "three.core.js"]) {
    copyIfExists(path.join(THREE_ROOT, "build", f), path.join(outThree, f));
  }
  const hasLocalGsap = fs.existsSync(LOCAL_GSAP);
  if (hasLocalGsap) {
    fs.copyFileSync(LOCAL_GSAP, path.join(outAssets, "lib", "gsap.min.js"));
  }

  // 2. Copy engine-hd2d runtime (hd2d.js + action-macros.js)
  fs.copyFileSync(path.join(ENGINE_ROOT, "src", "hd2d.js"), path.join(outSrc, "hd2d.js"));
  const macrosSrc = path.join(ENGINE_ROOT, "src", "action-macros.js");
  if (fs.existsSync(macrosSrc)) {
    fs.copyFileSync(macrosSrc, path.join(outSrc, "action-macros.js"));
  }

  // 3. Collect & copy ONLY real project art referenced by this part's scenes (never junctions/symlinks, NEVER .mp4 cutscenes!)
  const usedBgs = new Set();
  const usedCutscenes = new Set();
  const usedInserts = new Set();
  const usedProps = new Set();
  const usedChars = new Set();
  const optionalCharFiles = new Set();
  const castCharIds = new Set();
  const usedAssetFiles = new Set();
  const optionalAssetFiles = new Set();

  const customProps = (spec.props && typeof spec.props === "object") ? spec.props : {};
  const customCrowds = (spec.crowds && typeof spec.crowds === "object") ? spec.crowds : {};

  function addPropRef(propName) {
    const customCfg = customProps[propName];
    if (customCfg && customCfg.file) {
      const rel = normalizeAssetRel(customCfg.file);
      if (rel) usedAssetFiles.add(rel);
    } else {
      usedProps.add(propName);
    }
  }

  for (const s of spec.scenes || []) {
    if (s.bg) usedBgs.add(s.bg);
    if (s.cutscene) usedCutscenes.add(s.cutscene);
    if (s.insert) usedInserts.add(s.insert);
    if (s.prop) addPropRef(s.prop);
    if (s.crowd) {
      if (Array.isArray(customCrowds[s.crowd])) {
        for (const c of customCrowds[s.crowd]) {
          if (c.file) {
            const rel = normalizeAssetRel(c.file);
            if (rel) usedAssetFiles.add(rel);
          } else if (c.id) {
            usedChars.add(`${c.id}.png`);
          }
        }
      } else if (CROWD_EXTRAS[s.crowd]) {
        for (const ex of CROWD_EXTRAS[s.crowd]) usedChars.add(`${ex}.png`);
      }
    }
    if (Array.isArray(s.fgProps)) {
      for (const fg of s.fgProps) {
        if (fg.file) {
          const rel = normalizeAssetRel(fg.file);
          if (rel) usedAssetFiles.add(rel);
        } else if (fg.prop) {
          addPropRef(fg.prop);
        }
      }
    }
    for (const ch of s.cast || []) {
      castCharIds.add(ch.id);
      usedChars.add(`${ch.id}.png`);
      for (const corePose of ["idle", "talk", "action", "kneel", "react", "fallen"]) {
        optionalCharFiles.add(`${ch.id}_${corePose}.png`);
      }
      for (const act of ch.actions || []) {
        if (act.pose && act.pose !== "default") {
          usedChars.add(`${ch.id}_${act.pose}.png`);
        }
      }
    }
    for (const b of s.beats || []) {
      if (b && b.pose && b.actor && typeof b.actor === "string") {
        optionalCharFiles.add(`${b.actor}_${b.pose}.png`);
      }
    }
  }

  // Also collect any additional custom assets declared in spec.props / spec.crowds
  for (const [propName, cfg] of Object.entries(customProps)) {
    const rel = cfg?.file ? normalizeAssetRel(cfg.file) : `props/prop-${propName}.png`;
    if (rel && !usedAssetFiles.has(rel)) optionalAssetFiles.add(rel);
  }
  for (const members of Object.values(customCrowds)) {
    if (!Array.isArray(members)) continue;
    for (const c of members) {
      const rel = c?.file ? normalizeAssetRel(c.file) : (c?.id ? `chars/${c.id}.png` : null);
      if (rel && !usedAssetFiles.has(rel)) optionalAssetFiles.add(rel);
    }
  }

  for (const bg of usedBgs) {
    copyIfExists(path.join(projectDir, "assets", "bgs", `${bg}.jpg`), path.join(outAssets, "bgs", `${bg}.jpg`));
  }
  for (const cs of usedCutscenes) {
    copyIfExists(path.join(projectDir, "assets", "cutscenes", `${cs}.jpg`), path.join(outAssets, "cutscenes", `${cs}.jpg`));
  }
  for (const ins of usedInserts) {
    const jpg = path.join(projectDir, "assets", "inserts", `${ins}.jpg`);
    const png = path.join(projectDir, "assets", "inserts", `${ins}.png`);
    if (fs.existsSync(jpg)) copyIfExists(jpg, path.join(outAssets, "inserts", `${ins}.jpg`));
    else if (fs.existsSync(png)) copyIfExists(png, path.join(outAssets, "inserts", `${ins}.png`));
    else throw new Error(`Missing required insert asset: ${jpg} (or .png)`);
  }
  for (const pr of usedProps) {
    copyIfExists(path.join(projectDir, "assets", "props", `prop-${pr}.png`), path.join(outAssets, "props", `prop-${pr}.png`));
  }
  for (const chFile of usedChars) {
    const src = path.join(projectDir, "assets", "chars", chFile);
    if (fs.existsSync(src)) {
      copyIfExists(src, path.join(outAssets, "chars", chFile));
    } else {
      const idleFallback = chFile.replace(/\.png$/, "_idle.png");
      const idleSrc = path.join(projectDir, "assets", "chars", idleFallback);
      if (fs.existsSync(idleSrc)) {
        copyIfExists(idleSrc, path.join(outAssets, "chars", idleFallback));
      } else {
        throw new Error(`Missing required asset: ${src}`);
      }
    }
  }
  for (const optCh of optionalCharFiles) {
    const src = path.join(projectDir, "assets", "chars", optCh);
    if (fs.existsSync(src)) {
      copyIfExists(src, path.join(outAssets, "chars", optCh));
    }
  }
  for (const rel of usedAssetFiles) {
    copyIfExists(path.join(projectDir, "assets", rel), path.join(outAssets, rel));
  }
  for (const rel of optionalAssetFiles) {
    const src = path.join(projectDir, "assets", rel);
    if (fs.existsSync(src)) {
      copyIfExists(src, path.join(outAssets, rel));
    }
  }

  const fontSrc = path.join(projectDir, "assets", "NotoSerifThai.ttf");
  if (fs.existsSync(fontSrc)) fs.copyFileSync(fontSrc, path.join(outAssets, "NotoSerifThai.ttf"));

  // 4. Copy chunk audio
  const audioFile = audioOverride || spec.audio || `${dataName.replace(/_hd2d$/, "")}.m4a`;
  const audioSrc = path.join(projectDir, "audio", "chunks", audioFile);
  if (fs.existsSync(audioSrc)) {
    fs.copyFileSync(audioSrc, path.join(outAudio, audioFile));
  } else {
    throw new Error(`[build-hd2d] Missing audio file: ${audioSrc}`);
  }

  // 5. Write data.js (with injected poseMeta) + lint-clean 100% offline index.html + hyperframes.json
  const poseMeta = spec.poseMeta || loadManifestPoseMeta(projectDir, castCharIds);
  const outSpec = poseMeta ? { ...spec, poseMeta } : spec;
  const targetFps = explicitFps || Number(spec.fps) || (isV3Spec(spec) ? 60 : 30);
  fs.writeFileSync(path.join(outDir, "data.js"), `window.STORY_HD2D = ${JSON.stringify(outSpec)};\n`, "utf8");

  const audioTag = `\n    <audio id="narration" src="assets/audio/${audioFile}" data-start="0" data-duration="${dur}"></audio>`;
  const gsapTag = hasLocalGsap
    ? `  <script src="assets/lib/gsap.min.js"></script>`
    : `  <!-- gsap omitted; driven via hf-seek -->`;

  const storyTitle = spec.storyTitle || "Story";
  const theme = spec.theme || "default";
  const themeCfg = TITLE_THEMES[theme] || TITLE_THEMES.default;
  const titleBgCss = themeCfg.bg;
  const titleColorCss = themeCfg.color;
  const titleShadowCss = themeCfg.shadow;
  const titleSubColorCss = themeCfg.subColor;

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>${storyTitle} HD-2D - ${dataName}</title>
  <style>
    @font-face { font-family: 'Noto Serif Thai'; src: url('assets/NotoSerifThai.ttf') format('truetype'); font-weight: 400 700; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 1920px; height: 1080px; overflow: hidden; background: #090605; }
    #root { position: relative; width: 1920px; height: 1080px; overflow: hidden; }
    #stage-clip { position: relative; width: 1920px; height: 1080px; }
    #stage3d { position: absolute; inset: 0; width: 1920px; height: 1080px; display: block; }
    #vignette {
      position: absolute; inset: 0; pointer-events: none;
      background: radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 46%, rgba(0,0,0,0.34) 78%, rgba(0,0,0,0.70) 100%);
    }
    #title-card {
      position: absolute; left: 0; right: 0; top: 12%; padding: 38px 40px 44px;
      text-align: center; pointer-events: none; opacity: 0;
      color: ${titleColorCss};
      background: ${titleBgCss};
      font-family: "Noto Serif Thai", serif; font-weight: 800; font-size: 164px; line-height: 1.18;
      -webkit-text-stroke: 5px rgba(5,10,24,0.92); paint-order: stroke fill;
      text-shadow: ${titleShadowCss};
    }
    #title-card small { display: block; font-size: 64px; font-weight: 700; color: ${titleSubColorCss}; margin-top: 18px; -webkit-text-stroke: 2.5px rgba(5,10,24,0.88); paint-order: stroke fill; }
    #fade-black { position: absolute; inset: 0; background: #050303; opacity: 0; pointer-events: none; }
  </style>
  <script type="importmap">
    {
      "imports": {
        "three": "./assets/lib/three/three.module.js"
      }
    }
  </script>
</head>
<body>
  <div id="root" data-composition-id="main" data-width="1920" data-height="1080" data-fps="${targetFps}" data-duration="${dur}">
    <div id="stage-clip" class="clip" data-start="0" data-duration="${dur}">
      <canvas id="stage3d" width="1920" height="1080"></canvas>
      <div id="vignette"></div>
      <div id="title-card">${storyTitle}${spec.storySubtitle ? `<small>${spec.storySubtitle}</small>` : ""}</div>
      <div id="fade-black"></div>
    </div>${audioTag}
  </div>
${gsapTag}
  <script src="data.js"></script>
  <script type="module" src="assets/src/hd2d.js"></script>
</body>
</html>
`;

  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
  fs.writeFileSync(path.join(outDir, "hyperframes.json"), JSON.stringify({ name: dataName, width: 1920, height: 1080, fps: targetFps, duration: dur }, null, 2), "utf8");
  fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify({ title: `${storyTitle} HD-2D ${dataName}`, duration: dur, fps: targetFps, aspect: "16:9", theme }, null, 2), "utf8");
  console.log(`Built HD-2D project build/${dataName}: ${(spec.scenes || []).length} scenes, ${dur}s @ ${targetFps}fps (${usedBgs.size} bgs, ${usedInserts.size} inserts, ${usedProps.size} props, ${usedChars.size} chars)`);
}

if (targetArg === "all") {
  const dataDir = path.join(projectDir, "data");
  let files = fs.readdirSync(dataDir)
    .filter((f) => /^part\d+_hd2d\.json$/.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!files.length) {
    files = fs.readdirSync(dataDir)
      .filter((f) => /^part\d+\.json$/.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }
  if (!files.length) {
    console.error("No part*_hd2d.json or part*.json files found in:", dataDir);
    process.exit(1);
  }
  for (const f of files) {
    buildOne(f.replace(/\.json$/, ""));
  }
  console.log(`ALL_HD2D_BUILT: ${files.length} parts`);
} else {
  buildOne(targetArg, explicitAudio);
}
