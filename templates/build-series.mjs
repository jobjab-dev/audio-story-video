// Usage: node scripts/build-series.mjs [01..11 | all]
// Builds lightweight 16:9 data-driven HyperFrames projects in build/partXX/ from data/partXX.json
import fs from "node:fs";
import path from "node:path";

const arg = process.argv[2] || "all";
const rootDir = process.cwd();
const dataDir = path.join(rootDir, "data");
const engineDir = path.join(rootDir, "engine");
const assetsDir = path.join(rootDir, "assets");
const chunksDir = path.join(rootDir, "audio", "chunks");
const buildRoot = path.join(rootDir, "build");

const XF = 0.4;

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

  // Copy engine + shared assets locally (required for HyperFrames Studio preview realpath check)
  for (const f of ["engine.js", "backgrounds.js", "fx.css"]) {
    fs.copyFileSync(path.join(engineDir, f), path.join(outDir, f));
  }
  fs.copyFileSync(path.join(assetsDir, "gsap.min.js"), path.join(outAssets, "gsap.min.js"));
  fs.copyFileSync(path.join(assetsDir, "characters.js"), path.join(outAssets, "characters.js"));
  fs.copyFileSync(path.join(assetsDir, "anim-helpers.js"), path.join(outAssets, "anim-helpers.js"));
  fs.copyFileSync(path.join(assetsDir, "fonts", "NotoSerifThai.ttf"), path.join(outAssets, "fonts", "NotoSerifThai.ttf"));

  const m4aSrc = path.join(chunksDir, `${partId}.m4a`);
  const mp3Src = path.join(assetsDir, "audio", `${partId}.mp3`);
  const audioFile = fs.existsSync(m4aSrc) ? `${partId}.m4a` : `${partId}.mp3`;
  fs.copyFileSync(fs.existsSync(m4aSrc) ? m4aSrc : mp3Src, path.join(outAssets, "audio", audioFile));

  // Normalize scenes
  const norm = scenes.map((s, idx) => ({
    id: `s${String(idx + 1).padStart(4, "0")}`,
    gi: idx,
    start: Number(s.start),
    end: Number(s.end),
    os: Number(s.start),
    oe: Number(s.end),
    cont: Boolean(s.cont),
    bg: s.bg || "suphan-village-day",
    char: Array.isArray(s.char) ? s.char : [],
    pose: Array.isArray(s.pose) ? s.pose : [],
    mood: Array.isArray(s.mood) ? s.mood : undefined,
    enterAt: Array.isArray(s.enterAt) ? s.enterAt : undefined,
    crowd: s.crowd || undefined,
    prop: s.prop || undefined,
    staging: s.staging || undefined,
    shot: s.shot || "wide",
    transition: s.transition || undefined,
    fx: Array.isArray(s.fx) ? s.fx : [],
    cam: s.cam || "zoom-in",
    title: s.title || undefined,
    seed: idx + 1 + Number(num) * 100
  }));

  fs.writeFileSync(
    path.join(outDir, "data.js"),
    `window.SCENES=${JSON.stringify(norm)};\nwindow.PART=${JSON.stringify({ name: partId, start: 0, dur })};\n`,
    "utf8"
  );

  const clipDivs = norm
    .map((s, idx) => {
      const clipDur = Number((Math.min(dur, idx < norm.length - 1 ? s.end + XF : s.end) - s.start).toFixed(2));
      const track = (idx % 2) + 1;
      return `      <div id="${s.id}" class="clip scene" data-start="${s.start}" data-duration="${clipDur}" data-track-index="${track}" data-track-kind="graphics" style="z-index:${idx + 1}" data-layout-allow-overflow data-layout-allow-overlap><div class="scene-inner"></div></div>`;
    })
    .join("\n");

  const html = `<!doctype html>
<html lang="th" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <title>ขุนช้างขุนแผน — ${partId}</title>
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
    <script src="backgrounds.js"></script>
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
