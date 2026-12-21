#!/usr/bin/env node
/**
 * pack-colab.mjs — Package any audio-story-video project for Google Colab L4 GPU rendering.
 *
 * Produces:
 *   1. <projectDir>/project.zip  (POSIX forward-slash paths for Linux unzip; excludes node_modules, renders, .git, raw_flow, caches)
 *      + auto-copies to Google Drive (G:\My Drive\hf-render\<projectName>\) if mounted locally.
 *   2. <projectDir>/render_colab.ipynb  (4-cell notebook: Env+Doctor, Drive/ZIP loader, 60fps L4 GPU render + splice-cutscenes + Auto-Resume, FFmpeg concat + unassign)
 *
 * Usage:
 *   node scripts/pack-colab.mjs --project srithanonchai-hd2d [--quality looks] [--workers 8]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..");

const EXCLUDED_DIRS = new Set([
  "node_modules",
  "renders",
  ".git",
  ".thumbnails",
  ".waveform-cache",
  "raw_flow"
]);

const EXCLUDED_FILE_RE = /\.(zip|bak|log|tmp)$/i;

function parseArgs(argv) {
  const opts = {
    project: ".",
    quality: "looks",
    workers: 8,
    fpsOverride: 0,
    master: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--project" && argv[i + 1]) opts.project = argv[++i];
    else if (a === "--quality" && argv[i + 1]) opts.quality = argv[++i];
    else if (a === "--workers" && argv[i + 1]) opts.workers = Math.max(1, Number(argv[++i]) || 8);
    else if (a === "--fps" && argv[i + 1]) opts.fpsOverride = Number(argv[++i]) || 0;
    else if (a === "--master") opts.master = true;
  }
  return opts;
}

function copyFilteredDir(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return 0;
  let count = 0;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (EXCLUDED_DIRS.has(entry.name)) continue;
    if (entry.name.startsWith(".tmp_")) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      count += copyFilteredDir(srcPath, dstPath);
    } else if (entry.isFile()) {
      if (EXCLUDED_FILE_RE.test(entry.name)) continue;
      fs.copyFileSync(srcPath, dstPath);
      count++;
    }
  }
  return count;
}

function resolveHelperScript(projectDir, fileName) {
  const candidates = [
    path.join(projectDir, "scripts", fileName),
    path.join(__dirname, fileName),
    path.join(WORKSPACE_ROOT, "scripts", fileName),
    path.join(WORKSPACE_ROOT, ".agents", "skills", "audio-story-video", "templates", fileName)
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function findGoogleDriveMount() {
  const home = os.homedir();
  const candidates = [
    "G:\\My Drive",
    "G:\\MyDrive",
    "G:\\ไดรฟ์ของฉัน",
    "H:\\My Drive",
    "H:\\MyDrive",
    path.join(home, "Google Drive", "My Drive"),
    path.join(home, "Google Drive")
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isDirectory()) return c;
    } catch {
      // Ignore inaccessible mount
    }
  }
  return null;
}

function createPosixZip(sourceDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath, { force: true });
  if (process.platform === "win32") {
    const psScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = (Resolve-Path '${sourceDir.replace(/'/g, "''")}').Path
$dst = '${zipPath.replace(/'/g, "''")}'
$zip = [System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($src.Length).TrimStart('\\', '/').Replace('\\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
`;
    const res = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", psScript], {
      encoding: "utf8",
      windowsHide: true
    });
    if (res.status !== 0) {
      throw new Error(`ZIP creation failed: ${res.stderr || res.stdout}`);
    }
  } else {
    const res = spawnSync("zip", ["-rq", zipPath, "."], { cwd: sourceDir, encoding: "utf8" });
    if (res.status !== 0) {
      throw new Error(`zip failed: ${res.stderr || res.stdout}`);
    }
  }
}

function makeCodeCell(sourceLines) {
  return {
    cell_type: "code",
    execution_count: null,
    metadata: {},
    outputs: [],
    source: sourceLines.map((line, i, arr) => (i < arr.length - 1 ? `${line}\n` : line))
  };
}

function makeMarkdownCell(sourceLines) {
  return {
    cell_type: "markdown",
    metadata: {},
    source: sourceLines.map((line, i, arr) => (i < arr.length - 1 ? `${line}\n` : line))
  };
}

function buildNotebook(manifest) {
  const { projectName, parts, shorts, fps, quality, workers, hasVideoCutscenes, cutsceneCount } = manifest;

  const mdHeader = makeMarkdownCell([
    `# HyperFrames Colab L4 GPU Renderer — \`${projectName}\``,
    "",
    `- **Parts detected:** ${parts.length} (${parts.join(", ") || "auto-detect"})`,
    `- **Render profile:** \`${fps}fps\` | \`--quality ${quality}\` | \`--gpu --workers ${workers}\``,
    `- **Zero-Drift Veo Cutscenes:** ${hasVideoCutscenes ? `Enabled (${cutsceneCount} MP4 clip(s) via scripts/splice-cutscenes.mjs)` : "None"}`,
    `- **0-Quota 2.5D Depth Parallax:** Enabled (\`Depth Anything V2\` + PyTorch CUDA 2-step ray-marching parallax + subtle Bokeh DOF — 0 AI quota, runs free on Colab T4/L4 GPU)`,
    `- **Shorts detected:** ${shorts.length}`,
    "",
    "**How to run in Antigravity IDE / Colab:**",
    "1. Click **Select Kernel** (top-right) -> **Colab** -> choose **L4 GPU**.",
    "2. Upload `project.zip` to Google Drive at `MyDrive/hf-render/" + projectName + "/project.zip` (recommended for auto-backup), OR upload directly to `/content/project.zip` if running via IDE Extension without `drive.mount`.",
    "3. Click **Run All**."
  ]);

  const cell1 = makeCodeCell([
    "# Cell 1: Install Node.js 22+, Google Chrome, FFmpeg, Thai fonts & HyperFrames CLI + doctor check",
    "import os, subprocess, sys",
    "",
    "def sh(cmd, check=True):",
    "    print(f'$ {cmd}', flush=True)",
    "    r = subprocess.run(cmd, shell=True)",
    "    if check and r.returncode != 0:",
    "        raise RuntimeError(f'Command failed ({r.returncode}): {cmd}')",
    "    return r.returncode",
    "",
    "print('=== GPU Check ===')",
    "sh('nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || true', check=False)",
    "",
    "print('\\n=== Installing Node.js 22+, FFmpeg, Fonts & Google Chrome ===')",
    "sh('apt-get update -qq')",
    "sh('apt-get install -y -qq ffmpeg curl gnupg unzip fontconfig fonts-noto-core fonts-thai-tlwg libegl1 libgl1 libgbm1 libnss3 libatk-bridge2.0-0 libxkbcommon0 libdrm2 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2')",
    "sh('apt-get install -y -qq libasound2t64 || apt-get install -y -qq libasound2 || true', check=False)",
    "",
    "# Node.js 22+",
    "node_ver = subprocess.run('node -v', shell=True, capture_output=True, text=True).stdout.strip()",
    "major = int(node_ver.lstrip('v').split('.')[0]) if node_ver.startswith('v') else 0",
    "if major < 22:",
    "    sh('curl -fsSL https://deb.nodesource.com/setup_22.x | bash -')",
    "    sh('apt-get install -y -qq nodejs')",
    "",
    "# Google Chrome Stable",
    "if subprocess.run('which google-chrome || which google-chrome-stable', shell=True).returncode != 0:",
    "    sh('wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb')",
    "    sh('apt-get install -y -qq /tmp/chrome.deb && rm -f /tmp/chrome.deb')",
    "",
    "# HyperFrames CLI",
    "if subprocess.run('which hyperframes', shell=True).returncode != 0:",
    "    sh('npm install -g hyperframes')",
    "",
    "print('\\n=== Versions & HyperFrames Doctor ===')",
    "sh('node -v && google-chrome --version && ffmpeg -version | head -n 1')",
    "sh('npx hyperframes doctor || hyperframes doctor', check=False)",
    "",
    "# Ensure transformers DepthAnything V2 support is available for 0-Quota GPU 2.5D Parallax",
    "try:",
    "    from transformers import AutoImageProcessor, AutoModelForDepthEstimation",
    "    print('[OK] transformers DepthAnything support ready (0-Quota 2.5D Parallax)', flush=True)",
    "except Exception:",
    "    sh('pip install -q --upgrade \"transformers>=4.44,<4.50\" accelerate')"
  ]);

  const cell2 = makeCodeCell([
    "# Cell 2: 0-Click RCLONE_CONF (Colab Secrets) OR Mount Google Drive -> unpack to /content/work + install project Thai font",
    "import json, os, re, shutil, subprocess, zipfile",
    "",
    `PROJECT_NAME = ${JSON.stringify(projectName)}`,
    "WORK_DIR = '/content/work'",
    "LOCAL_ZIP = '/content/project.zip'",
    "USE_DRIVE = False",
    "USE_RCLONE = False",
    "RCLONE_REMOTE = ''",
    "ZIP_PATH = None",
    "BACKUP_DIR = '/content/renders_backup'",
    "",
    "# 1. Try 0-Click rclone via Colab Secrets ('RCLONE_CONF') — ZERO drive.mount OAuth popups!",
    "_rclone_conf = ''",
    "try:",
    "    from google.colab import userdata",
    "    _rclone_conf = (userdata.get('RCLONE_CONF') or '').strip()",
    "except Exception:",
    "    pass",
    "",
    "if _rclone_conf:",
    "    os.makedirs('/root/.config/rclone', exist_ok=True)",
    "    _rc_path = '/root/.config/rclone/rclone.conf'",
    "    with open(_rc_path, 'w', encoding='utf-8') as _f:",
    "        _f.write(_rclone_conf + '\\n')",
    "    os.chmod(_rc_path, 0o600)",
    "    if subprocess.run('which rclone', shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:",
    "        subprocess.run('curl -fsSL https://rclone.org/install.sh | bash', shell=True, check=True)",
    "    _cfg_out = subprocess.run(['rclone', 'config', 'dump'], capture_output=True, text=True)",
    "    if _cfg_out.returncode == 0:",
    "        _cfg_obj = json.loads(_cfg_out.stdout or '{}')",
    "        for _rname, _rcfg in _cfg_obj.items():",
    "            if isinstance(_rcfg, dict) and _rcfg.get('type') == 'drive' and _rcfg.get('token'):",
    "                RCLONE_REMOTE = _rname",
    "                break",
    "    if RCLONE_REMOTE:",
    "        USE_RCLONE = True",
    "        print(f'[OK] 0-Click rclone active (remote={RCLONE_REMOTE}:) — skipping drive.mount OAuth!', flush=True)",
    "        if PROJECT_NAME == '__AUTO__':",
    "            _cur_txt = '/content/current_project.txt'",
    "            subprocess.run(['rclone', 'copyto', f'{RCLONE_REMOTE}:hf-render/current_project.txt', _cur_txt], check=True)",
    "            PROJECT_NAME = open(_cur_txt, encoding='utf-8').read().strip()",
    "            print(f'[OK] Master Notebook resolved PROJECT_NAME={PROJECT_NAME}', flush=True)",
    "        print(f'[OK] Downloading project.zip via rclone ({RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/project.zip)...', flush=True)",
    "        subprocess.run(['rclone', 'copyto', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/project.zip', LOCAL_ZIP], check=True)",
    "        ZIP_PATH = LOCAL_ZIP",
    "        os.makedirs(BACKUP_DIR, exist_ok=True)",
    "    else:",
    "        print('[INFO] RCLONE_CONF present but no valid Google Drive remote token found; falling back to drive.mount...')",
    "",
    "DRIVE_ZIP = f'/content/drive/MyDrive/hf-render/{PROJECT_NAME}/project.zip'",
    "",
    "def remote_backup_exists(fname, min_bytes=100_000):",
    "    local_bak = os.path.join(BACKUP_DIR, fname)",
    "    if os.path.exists(local_bak) and os.path.getsize(local_bak) > min_bytes:",
    "        return local_bak",
    "    if USE_RCLONE:",
    "        _r = subprocess.run(['rclone', 'lsjson', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'], capture_output=True, text=True)",
    "        if _r.returncode == 0:",
    "            try:",
    "                _arr = json.loads(_r.stdout or '[]')",
    "                if _arr and int(_arr[0].get('Size') or 0) > min_bytes:",
    "                    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "                    subprocess.run(['rclone', 'copyto', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}', local_bak], check=True)",
    "                    return local_bak",
    "            except Exception:",
    "                pass",
    "    return ''",
    "",
    "def backup_file(local_path, fname):",
    "    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "    local_bak = os.path.join(BACKUP_DIR, fname)",
    "    if os.path.abspath(local_path) != os.path.abspath(local_bak):",
    "        shutil.copy2(local_path, local_bak)",
    "    if USE_RCLONE:",
    "        subprocess.run(['rclone', 'copyto', local_path, f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'], check=True)",
    "        return f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'",
    "    return local_bak",
    "",
    "# 2. Fallback to Google Drive mount when RCLONE_CONF is not configured",
    "if not ZIP_PATH:",
    "    try:",
    "        from google.colab import drive",
    "        drive.mount('/content/drive', force_remount=False)",
    "        if os.path.exists(DRIVE_ZIP):",
    "            USE_DRIVE = True",
    "            ZIP_PATH = DRIVE_ZIP",
    "            BACKUP_DIR = f'/content/drive/MyDrive/hf-render/{PROJECT_NAME}/renders'",
    "            print(f'[OK] Using Google Drive ZIP: {ZIP_PATH}')",
    "        else:",
    "            print(f'[INFO] Drive mounted, but {DRIVE_ZIP} not found. Checking {LOCAL_ZIP}...')",
    "    except Exception as e:",
    "        print(f'[INFO] drive.mount skipped/unavailable (IDE Extension fallback): {e}')",
    "",
    "if not ZIP_PATH:",
    "    if os.path.exists(LOCAL_ZIP):",
    "        ZIP_PATH = LOCAL_ZIP",
    "        print(f'[OK] Using local uploaded ZIP: {ZIP_PATH}')",
    "    else:",
    "        raise FileNotFoundError(",
    "            f'project.zip not found! Upload project.zip to either:\\n'",
    "            f'  1) Google Drive: MyDrive/hf-render/{PROJECT_NAME}/project.zip\\n'",
    "            f'  2) Colab local storage: /content/project.zip'",
    "        )",
    "",
    "if os.path.exists(WORK_DIR):",
    "    shutil.rmtree(WORK_DIR)",
    "os.makedirs(WORK_DIR, exist_ok=True)",
    "os.makedirs(BACKUP_DIR, exist_ok=True)",
    "",
    "with zipfile.ZipFile(ZIP_PATH, 'r') as zf:",
    "    zf.extractall(WORK_DIR)",
    "print(f'[OK] Extracted {ZIP_PATH} -> {WORK_DIR}')",
    "",
    "# Install project Thai font into Linux fontconfig so Chromium renders Thai titles crisply",
    "font_dir = '/usr/share/fonts/truetype/custom'",
    "os.makedirs(font_dir, exist_ok=True)",
    "installed_fonts = 0",
    "for root, _, files in os.walk(os.path.join(WORK_DIR, 'assets')):",
    "    for f in files:",
    "        if f.lower().endswith(('.ttf', '.otf')):",
    "            shutil.copy2(os.path.join(root, f), os.path.join(font_dir, f))",
    "            installed_fonts += 1",
    "if installed_fonts:",
    "    subprocess.run('fc-cache -fv > /dev/null 2>&1', shell=True)",
    "    print(f'[OK] Installed {installed_fonts} project font(s) to {font_dir}')",
    "",
    "print('Work tree:', sorted(os.listdir(WORK_DIR)))",
    "print('Backup dir:', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders' if USE_RCLONE else BACKUP_DIR)"
  ]);

  const cell3 = makeCodeCell([
    "# Cell 3: 1-Pass PyTorch CUDA GPU Cinema Renderer (T4/L4 ~1-2 min!) + HyperFrames Fallback + Auto-Resume",
    "import glob, json, math, os, re, shutil, subprocess, sys, time",
    "from collections import OrderedDict",
    "",
    "# Self-healing globals if you pressed F5 Refresh and jumped straight to Cell 3",
    "if 'WORK_DIR' not in globals():",
    `    PROJECT_NAME = ${JSON.stringify(projectName)}`,
    "    WORK_DIR = '/content/work'",
    "    USE_DRIVE = os.path.exists('/content/drive/MyDrive')",
    "    BACKUP_DIR = f'/content/drive/MyDrive/hf-render/{PROJECT_NAME}/renders' if USE_DRIVE else '/content/renders_backup'",
    "    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "",
    `DEFAULT_FPS = ${fps}`,
    "RENDER_FPS_OVERRIDE = int(os.environ.get('RENDER_FPS') or 0)",
    "RENDER_ONLY = (os.environ.get('RENDER_ONLY') or 'all').strip().lower()",
    `QUALITY = ${JSON.stringify(quality)}`,
    `MAX_WORKERS = ${workers}`,
    "ENABLE_25D_PARALLAX = True       # 0-Quota GPU 2.5D Depth Parallax via Depth Anything V2!",
    "PARALLAX_STRENGTH = 0.024        # Cinematic 2.4% depth displacement (rich 3D depth, zero edge tearing)",
    "PARALLAX_DOF_BLUR = 0.32         # Subtle background Bokeh DOF (0.0 = off, 0.32 = sharp foreground + soft BG)",
    "ENABLE_CINEMA_POST = True        # Theatrical Bloom + Depth Fog + God Rays + Filmic Grade + 35mm Film Grain",
    "BLOOM_STRENGTH = 0.20            # Soft highlight halation glow (theatrical anime/film bloom)",
    "DEPTH_FOG_STRENGTH = 0.13        # Aerial perspective haze using Depth Anything V2 map",
    "GOD_RAYS_STRENGTH = 0.08         # Subtle drifting volumetric sunbeams on sunlit/mystic scenes",
    "FILM_GRAIN_STRENGTH = 0.011      # Ultra-fine 35mm grain (kills plastic AI sheen & YouTube sky banding)",
    "VEO_SHARPEN_AMOUNT = 0.45        # Matches 720p Veo 3.1 Lite sharpness seamlessly to 2K stills",
    "DEPTH_MODEL_ID = 'depth-anything/Depth-Anything-V2-Small-hf'",
    "_DEPTH_CACHE = {'loaded': False, 'proc': None, 'model': None}",
    "",
    "def get_depth_model():",
    "    if not ENABLE_25D_PARALLAX:",
    "        return None, None",
    "    if _DEPTH_CACHE['loaded']:",
    "        return _DEPTH_CACHE['proc'], _DEPTH_CACHE['model']",
    "    _DEPTH_CACHE['loaded'] = True",
    "    try:",
    "        import torch",
    "        from transformers import AutoImageProcessor, AutoModelForDepthEstimation",
    "        print(f'[2.5D-PARALLAX] Loading {DEPTH_MODEL_ID} on CUDA (0 AI quota)...', flush=True)",
    "        proc = AutoImageProcessor.from_pretrained(DEPTH_MODEL_ID)",
    "        model = AutoModelForDepthEstimation.from_pretrained(DEPTH_MODEL_ID, torch_dtype=torch.float16).to('cuda').eval()",
    "        _DEPTH_CACHE['proc'] = proc",
    "        _DEPTH_CACHE['model'] = model",
    "        print(f'[2.5D-PARALLAX] Depth Anything V2 active (strength={PARALLAX_STRENGTH}, dof={PARALLAX_DOF_BLUR})', flush=True)",
    "        return proc, model",
    "    except Exception as e:",
    "        print(f'[WARN] Depth Anything V2 unavailable ({e}) -> falling back to smooth 2D GPU camera', flush=True)",
    "        return None, None",
    "cpu_cnt = os.cpu_count() or 2",
    "try:",
    "    ram_gb = (os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES')) / (1024 ** 3)",
    "except Exception:",
    "    ram_gb = 12.0",
    "WORKERS = MAX_WORKERS if ram_gb >= 24 else max(2, min(4, cpu_cnt))",
    "USE_HIGH_MEM = ram_gb >= 24",
    "print(f'[HARDWARE] CPUs={cpu_cnt} | RAM={ram_gb:.1f} GB -> HF_WORKERS={WORKERS} | no-low-memory-mode={USE_HIGH_MEM}', flush=True)",
    "RENDERS_DIR = os.path.join(WORK_DIR, 'renders')",
    "os.makedirs(RENDERS_DIR, exist_ok=True)",
    "",
    "build_dir = os.path.join(WORK_DIR, 'build')",
    "part_dirs = sorted(",
    "    [d for d in os.listdir(build_dir) if re.match(r'^part\\d+(?:_hd2d)?$', d, re.I) and os.path.isdir(os.path.join(build_dir, d))],",
    "    key=lambda x: int(re.search(r'\\d+', x).group(0))",
    ")",
    "print(f'Found {len(part_dirs)} part(s) to render: {part_dirs}', flush=True)",
    "",
    "def probe_mp4(mp4_path):",
    "    cmd = ['ffprobe', '-v', 'error', '-select_streams', 'v:0',",
    "           '-show_entries', 'stream=width,height,r_frame_rate,duration',",
    "           '-show_entries', 'format=duration,size', '-of', 'json', mp4_path]",
    "    out = subprocess.run(cmd, capture_output=True, text=True).stdout",
    "    try:",
    "        j = json.loads(out)",
    "        st = j['streams'][0]",
    "        fmt = j['format']",
    "        mb = int(fmt.get('size', 0)) / (1024 * 1024)",
    "        print(f\"  [FFPROBE] {st['width']}x{st['height']} @ {st['r_frame_rate']}fps | dur={float(fmt['duration']):.3f}s | {mb:.2f} MB\", flush=True)",
    "    except Exception:",
    "        print('  [FFPROBE] raw:', out[:200], flush=True)",
    "",
    "def probe_dur(media_path):",
    "    cmd = ['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', media_path]",
    "    out = subprocess.run(cmd, capture_output=True, text=True).stdout.strip()",
    "    try:",
    "        v = float(out)",
    "        return v if v > 0 else None",
    "    except Exception:",
    "        return None",
    "",
    "def run_cmd_stream(cmd, cwd=WORK_DIR):",
    "    p = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)",
    "    for line in p.stdout:",
    "        print(line, end='', flush=True)",
    "    return p.wait()",
    "",
    "def run_hf_render(proj_path, out_mp4, fps_val):",
    "    if subprocess.run('which hyperframes', shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0:",
    "        print('  [SETUP] Installing Node.js 22 + Chrome + HyperFrames CLI on demand for non-GPU scenes...', flush=True)",
    "        subprocess.run('apt-get update -qq && apt-get install -y -qq curl gnupg libegl1 libgl1 libgbm1 libnss3 libatk-bridge2.0-0 libxkbcommon0 libdrm2 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2', shell=True, check=True)",
    "        subprocess.run('curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y -qq nodejs', shell=True, check=True)",
    "        subprocess.run('wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && apt-get install -y -qq /tmp/chrome.deb && rm -f /tmp/chrome.deb', shell=True, check=True)",
    "        subprocess.run('npm install -g hyperframes', shell=True, check=True)",
    "    base_cmd = ['hyperframes', 'render', proj_path, '-o', out_mp4,",
    "                '--fps', str(fps_val), '--quality', QUALITY,",
    "                '--workers', str(WORKERS), '--browser-gpu']",
    "    if USE_HIGH_MEM:",
    "        base_cmd.append('--no-low-memory-mode')",
    "    rc = run_cmd_stream(base_cmd + ['--gpu'])",
    "    if rc != 0 or not os.path.exists(out_mp4):",
    "        print('  [WARN] --gpu encode failed/unavailable; retrying with standard H.264 encoder...', flush=True)",
    "        rc2 = run_cmd_stream(base_cmd)",
    "        if rc2 != 0 or not os.path.exists(out_mp4):",
    "            raise RuntimeError(f'HyperFrames render failed for {proj_path}')",
    "",
    "def render_gpu_cinema(spec, proj_path, out_mp4, fps, part_id):",
    "    import numpy as np",
    "    import torch",
    "    import torch.nn.functional as F",
    "    from PIL import Image",
    "",
    "    W = int(spec.get('width') or 1920)",
    "    H = int(spec.get('height') or 1080)",
    "    is_vertical = H > W",
    "    device = torch.device('cuda')",
    "    gpu_name = torch.cuda.get_device_name(0)",
    "    scenes = spec.get('scenes') or []",
    "    if not scenes:",
    "        raise RuntimeError('No scenes found in data JSON')",
    "",
    "    audio_name = spec.get('audio') or f'{part_id}.m4a'",
    "    audio_candidates = [",
    "        os.path.join(proj_path, 'assets', 'audio', audio_name) if proj_path else '',",
    "        os.path.join(WORK_DIR, 'audio', 'chunks', audio_name),",
    "        os.path.join(WORK_DIR, 'audio', audio_name),",
    "    ]",
    "    audio_path = next((p for p in audio_candidates if p and os.path.exists(p)), None)",
    "    if not audio_path:",
    "        raise FileNotFoundError(f'Audio not found: {audio_candidates}')",
    "",
    "    audio_dur = probe_dur(audio_path)",
    "    total_dur = float(spec.get('dur') or audio_dur or scenes[-1]['end'])",
    "    total_frames = int(round(total_dur * fps))",
    "    print(f'[GPU-CINEMA] {gpu_name} | {W}x{H} @ {fps}fps | {len(scenes)} scenes | {total_frames} frames ({total_dur:.3f}s)', flush=True)",
    "",
    "    # Probe NVENC availability on Colab GPU",
    "    nvenc_test = subprocess.run(",
    "        ['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.1', '-c:v', 'h264_nvenc', '-f', 'null', '-'],",
    "        capture_output=True",
    "    )",
    "    if nvenc_test.returncode == 0:",
    "        vcodec_args = ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '22', '-maxrate', '10M', '-bufsize', '20M', '-pix_fmt', 'yuv420p']",
    "        print('  [ENCODER] Hardware NVIDIA NVENC (h264_nvenc CQ22 max 10Mbps) active!', flush=True)",
    "    else:",
    "        vcodec_args = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', '10M', '-bufsize', '20M', '-pix_fmt', 'yuv420p']",
    "        print('  [ENCODER] NVENC unavailable -> using libx264 veryfast', flush=True)",
    "",
    "    # Precompute normalized grids, vignette, and particle buffers on GPU",
    "    ys = torch.linspace(-1.0, 1.0, H, device=device, dtype=torch.float32)",
    "    xs = torch.linspace(-1.0, 1.0, W, device=device, dtype=torch.float32)",
    "    gy, gx = torch.meshgrid(ys, xs, indexing='ij')",
    "",
    "    v_dist = torch.sqrt(gx * gx + (gy + 0.04) * (gy + 0.04))",
    "    v_alpha = torch.clamp((v_dist - 0.58) / 0.88, 0.0, 1.0).pow(1.65) * 0.62",
    "    vignette = (1.0 - v_alpha).view(1, 1, H, W)",
    "",
    "    PW, PH = (270, 480) if is_vertical else (480, 270)",
    "    py_g, px_g = torch.meshgrid(",
    "        torch.linspace(0.0, 1.0, PH, device=device, dtype=torch.float32),",
    "        torch.linspace(0.0, 1.0, PW, device=device, dtype=torch.float32),",
    "        indexing='ij'",
    "    )",
    "    px_g = px_g.unsqueeze(0)",
    "    py_g = py_g.unsqueeze(0)",
    "    gen = torch.Generator(device=device).manual_seed(42)",
    "    grain_gen = torch.Generator(device=device).manual_seed(1337)",
    "    N_PART = 36",
    "    p_x0 = torch.rand((N_PART, 1, 1), generator=gen, device=device)",
    "    p_y0 = torch.rand((N_PART, 1, 1), generator=gen, device=device)",
    "    p_vx = (torch.rand((N_PART, 1, 1), generator=gen, device=device) - 0.5) * 0.022",
    "    p_vy = -(0.014 + torch.rand((N_PART, 1, 1), generator=gen, device=device) * 0.024)",
    "    p_ph = torch.rand((N_PART, 1, 1), generator=gen, device=device) * 6.28318",
    "    p_r2 = (0.0035 + torch.rand((N_PART, 1, 1), generator=gen, device=device) * 0.0045).pow(2)",
    "    p_col_motes = torch.tensor([1.0, 0.88, 0.56], device=device).view(1, 3, 1, 1)",
    "    p_col_embers = torch.tensor([1.0, 0.54, 0.22], device=device).view(1, 3, 1, 1)",
    "    p_col_fireflies = torch.tensor([0.78, 1.0, 0.45], device=device).view(1, 3, 1, 1)",
    "    p_col_petals = torch.tensor([1.0, 0.72, 0.80], device=device).view(1, 3, 1, 1)",
    "    p_col_snow = torch.tensor([0.94, 0.97, 1.0], device=device).view(1, 3, 1, 1)",
    "    p_col_rain = torch.tensor([0.76, 0.86, 0.98], device=device).view(1, 3, 1, 1)",
    "    p_col_mist = torch.tensor([0.86, 0.90, 0.94], device=device).view(1, 3, 1, 1)",
    "    N_RAIN = 56",
    "    r_x0 = torch.rand((N_RAIN, 1, 1), generator=gen, device=device)",
    "    r_y0 = torch.rand((N_RAIN, 1, 1), generator=gen, device=device)",
    "    r_spd = 0.85 + torch.rand((N_RAIN, 1, 1), generator=gen, device=device) * 0.55",
    "",
    "    LIGHT_RGB = {",
    "        'day': torch.tensor([1.00, 1.00, 1.00], device=device).view(1, 3, 1, 1),",
    "        'warm': torch.tensor([1.035, 1.00, 0.945], device=device).view(1, 3, 1, 1),",
    "        'sunset': torch.tensor([1.06, 0.965, 0.88], device=device).view(1, 3, 1, 1),",
    "        'golden': torch.tensor([1.07, 0.99, 0.86], device=device).view(1, 3, 1, 1),",
    "        'night': torch.tensor([0.86, 0.91, 1.06], device=device).view(1, 3, 1, 1),",
    "        'storm': torch.tensor([0.84, 0.90, 0.98], device=device).view(1, 3, 1, 1),",
    "        'cold': torch.tensor([0.88, 0.95, 1.06], device=device).view(1, 3, 1, 1),",
    "        'noir': torch.tensor([0.90, 0.91, 0.95], device=device).view(1, 3, 1, 1),",
    "        'mystic': torch.tensor([0.92, 0.96, 1.05], device=device).view(1, 3, 1, 1),",
    "    }",
    "    FOG_RGB = {",
    "        'day': torch.tensor([0.84, 0.89, 0.95], device=device).view(1, 3, 1, 1),",
    "        'warm': torch.tensor([0.95, 0.84, 0.68], device=device).view(1, 3, 1, 1),",
    "        'sunset': torch.tensor([0.98, 0.70, 0.48], device=device).view(1, 3, 1, 1),",
    "        'golden': torch.tensor([0.98, 0.82, 0.52], device=device).view(1, 3, 1, 1),",
    "        'night': torch.tensor([0.12, 0.17, 0.28], device=device).view(1, 3, 1, 1),",
    "        'storm': torch.tensor([0.22, 0.27, 0.34], device=device).view(1, 3, 1, 1),",
    "        'cold': torch.tensor([0.62, 0.76, 0.90], device=device).view(1, 3, 1, 1),",
    "        'noir': torch.tensor([0.14, 0.15, 0.18], device=device).view(1, 3, 1, 1),",
    "        'mystic': torch.tensor([0.36, 0.48, 0.68], device=device).view(1, 3, 1, 1),",
    "    }",
    "    GRADE_PROFILES = {",
    "        'cinema-default':  (1.04, 1.04, torch.tensor([-0.012, -0.005,  0.014], device=device).view(1,3,1,1), torch.tensor([ 0.014,  0.008, -0.008], device=device).view(1,3,1,1)),",
    "        'anime-vibrant':   (1.05, 1.08, torch.tensor([-0.010, -0.002,  0.016], device=device).view(1,3,1,1), torch.tensor([ 0.018,  0.012, -0.006], device=device).view(1,3,1,1)),",
    "        'noir-dark':       (1.12, 0.86, torch.tensor([-0.016, -0.008,  0.012], device=device).view(1,3,1,1), torch.tensor([ 0.006,  0.004,  0.000], device=device).view(1,3,1,1)),",
    "        'storybook-warm':  (1.02, 1.05, torch.tensor([ 0.008,  0.004, -0.006], device=device).view(1,3,1,1), torch.tensor([ 0.020,  0.012, -0.010], device=device).view(1,3,1,1)),",
    "        'historical-film': (1.06, 0.95, torch.tensor([ 0.006, -0.002, -0.012], device=device).view(1,3,1,1), torch.tensor([ 0.018,  0.010, -0.014], device=device).view(1,3,1,1)),",
    "        'scifi-cool':      (1.07, 1.03, torch.tensor([-0.018,  0.004,  0.022], device=device).view(1,3,1,1), torch.tensor([ 0.006,  0.012,  0.016], device=device).view(1,3,1,1)),",
    "    }",
    "    default_grade = str(spec.get('grade') or 'cinema-default').lower()",
    "",
    "    def apply_cinema_post(frame_bchw, grade_name):",
    "        if not ENABLE_CINEMA_POST:",
    "            return frame_bchw",
    "        out = frame_bchw",
    "        if BLOOM_STRENGTH > 0.0:",
    "            hi = torch.clamp((out - 0.74) / 0.26, 0.0, 1.0)",
    "            b_lo = F.interpolate(hi, size=(max(32, H // 8), max(32, W // 8)), mode='bilinear', align_corners=False)",
    "            b_lo = F.avg_pool2d(b_lo, kernel_size=5, stride=1, padding=2)",
    "            b_lo = F.avg_pool2d(b_lo, kernel_size=5, stride=1, padding=2)",
    "            bloom = F.interpolate(b_lo, size=(H, W), mode='bilinear', align_corners=False)",
    "            out = torch.clamp(out + bloom * BLOOM_STRENGTH, 0.0, 1.0)",
    "        contrast, sat, sh_tint, hi_tint = GRADE_PROFILES.get(grade_name, GRADE_PROFILES['cinema-default'])",
    "        out = torch.clamp((out - 0.5) * contrast + 0.5, 0.0, 1.0)",
    "        luma = 0.2126 * out[:, 0:1] + 0.7152 * out[:, 1:2] + 0.0722 * out[:, 2:3]",
    "        if abs(sat - 1.0) > 1e-3:",
    "            out = torch.clamp(luma + (out - luma) * sat, 0.0, 1.0)",
    "        sh_w = (1.0 - luma).pow(2.0)",
    "        hi_w = luma.pow(2.0)",
    "        out = torch.clamp(out + sh_w * sh_tint + hi_w * hi_tint, 0.0, 1.0)",
    "        if FILM_GRAIN_STRENGTH > 0.0:",
    "            g_lo = (torch.rand((1, 1, H // 2, W // 2), generator=grain_gen, device=device) - 0.5) * 2.0",
    "            g_hi = F.interpolate(g_lo, size=(H, W), mode='bilinear', align_corners=False)",
    "            mid_w = 0.25 + 3.0 * luma * (1.0 - luma)",
    "            out = torch.clamp(out + g_hi * FILM_GRAIN_STRENGTH * mid_w, 0.0, 1.0)",
    "        return out",
    "",
    "    # Render Thai Title Card(s) once via Headless Chrome (crisp NotoSerifThai HarfBuzz shaping)",
    "    font_path = next((p for p in [",
    "        os.path.join(proj_path, 'assets', 'NotoSerifThai.ttf') if proj_path else '',",
    "        os.path.join(WORK_DIR, 'assets', 'NotoSerifThai.ttf')",
    "    ] if p and os.path.exists(p)), '')",
    "    title_overlays = {}",
    "    chrome_bin = shutil.which('google-chrome') or shutil.which('google-chrome-stable') or ''",
    "    for idx, sc in enumerate(scenes):",
    "        title_raw = sc.get('title')",
    "        if not title_raw or not chrome_bin:",
    "            continue",
    "        parts_t = str(title_raw).split('|')",
    "        main_t = parts_t[0].strip()",
    "        sub_t = parts_t[1].strip() if len(parts_t) > 1 else ''",
    "        html_p = f'/tmp/title_card_{part_id}_{idx}.html'",
    "        png_p = f'/tmp/title_card_{part_id}_{idx}.png'",
    "        font_css = f\"@font-face {{ font-family: 'Noto Serif Thai'; src: url('file://{font_path}') format('truetype'); font-weight: 400 700; }}\" if font_path else ''",
    "        sub_html = f'<small>{sub_t}</small>' if sub_t else ''",
    "        tc_top = '10%' if is_vertical else '12%'",
    "        tc_pad = '28px 36px 34px' if is_vertical else '38px 40px 44px'",
    "        tc_fs = '96px' if is_vertical else '164px'",
    "        tc_sfs = '46px' if is_vertical else '64px'",
    "        tc_theme = str(spec.get('theme') or 'T5')",
    "        tc_bg = 'linear-gradient(90deg,rgba(8,18,44,0) 6%,rgba(10,24,58,0.90) 22%,rgba(10,24,58,0.90) 78%,rgba(8,18,44,0) 94%)' if tc_theme == 'T6' else 'linear-gradient(90deg,rgba(16,46,52,0) 6%,rgba(18,54,60,0.86) 22%,rgba(18,54,60,0.86) 78%,rgba(16,46,52,0) 94%)'",
    "        tc_color = '#ffdf6e' if tc_theme == 'T6' else '#ffe89a'",
    "        tc_glow = 'rgba(72,148,255,0.48)' if tc_theme == 'T6' else 'rgba(104,214,196,0.42)'",
    "        tc_sub = '#e8f1ff' if tc_theme == 'T6' else '#f7fffc'",
    "        html_doc = (",
    "            '<!DOCTYPE html><html lang=\"th\"><head><meta charset=\"UTF-8\"><style>'",
    "            + font_css",
    "            + f'html,body{{margin:0;padding:0;width:{W}px;height:{H}px;overflow:hidden;background:transparent !important;}}'",
    "            + f'#tc{{position:absolute;left:0;right:0;top:{tc_top};padding:{tc_pad};text-align:center;color:{tc_color};'",
    "            + f'background:{tc_bg};'",
    "            + f'font-family:\"Noto Serif Thai\",serif;font-weight:800;font-size:{tc_fs};line-height:1.18;'",
    "            + '-webkit-text-stroke:5px rgba(5,10,24,0.92);paint-order:stroke fill;'",
    "            + f'text-shadow:0 6px 26px rgba(0,0,0,0.94),0 0 46px {tc_glow};}}'",
    "            + f'#tc small{{display:block;font-size:{tc_sfs};font-weight:700;color:{tc_sub};margin-top:18px;-webkit-text-stroke:2.5px rgba(5,10,24,0.88);paint-order:stroke fill;}}'",
    "            + f'</style></head><body><div id=\"tc\">{main_t}{sub_html}</div></body></html>'",
    "        )",
    "        with open(html_p, 'w', encoding='utf-8') as f:",
    "            f.write(html_doc)",
    "        subprocess.run([",
    "            chrome_bin, '--headless=new', '--no-sandbox', '--disable-gpu',",
    "            f'--window-size={W},{H}', '--default-background-color=00000000',",
    "            '--hide-scrollbars', f'--screenshot={png_p}', f'file://{html_p}'",
    "        ], capture_output=True)",
    "        if os.path.exists(png_p):",
    "            im = Image.open(png_p).convert('RGBA')",
    "            arr = np.asarray(im, dtype=np.float32) / 255.0",
    "            if arr[:, :, 3].min() < 0.99:",
    "                t_rgb = torch.from_numpy(arr[:, :, :3]).permute(2, 0, 1).unsqueeze(0).to(device)",
    "                t_a = torch.from_numpy(arr[:, :, 3:4]).permute(2, 0, 1).unsqueeze(0).to(device)",
    "                title_overlays[idx] = (t_rgb, t_a)",
    "                print(f'  [TITLE] Rendered crisp Thai title card for scene {idx}', flush=True)",
    "",
    "    img_cache = OrderedDict()",
    "    def resolve_img_path(sc):",
    "        if sc.get('insert'):",
    "            stem = str(sc['insert'])",
    "            bases = [os.path.join(proj_path, 'assets', 'inserts') if proj_path else '', os.path.join(WORK_DIR, 'assets', 'inserts')]",
    "        elif sc.get('bg'):",
    "            stem = str(sc['bg'])",
    "            bases = [os.path.join(proj_path, 'assets', 'bgs') if proj_path else '', os.path.join(WORK_DIR, 'assets', 'bgs')]",
    "        else:",
    "            return None",
    "        for b in bases:",
    "            if not b:",
    "                continue",
    "            for ext in ('.jpg', '.png', '.webp', '.jpeg', ''):",
    "                cand = os.path.join(b, stem + ext)",
    "                if os.path.isfile(cand):",
    "                    return cand",
    "        return None",
    "",
    "    depth_proc, depth_model = get_depth_model()",
    "    def get_img_bundle(path):",
    "        if path in img_cache:",
    "            img_cache.move_to_end(path)",
    "            return img_cache[path]",
    "        im = Image.open(path).convert('RGB')",
    "        arr = np.asarray(im, dtype=np.float32) / 255.0",
    "        t_img = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0).to(device)",
    "        t_blur = None",
    "        t_depth = None",
    "        if depth_model is not None and depth_proc is not None:",
    "            try:",
    "                inp = depth_proc(images=im, return_tensors='pt')",
    "                pv = inp['pixel_values'].to(device, dtype=torch.float16)",
    "                with torch.no_grad():",
    "                    pred = depth_model(pixel_values=pv).predicted_depth",
    "                d_raw = F.interpolate(pred.unsqueeze(1).float(), size=(H, W), mode='bicubic', align_corners=False)",
    "                flat = d_raw.reshape(-1)",
    "                q_lo = torch.quantile(flat, 0.02)",
    "                q_hi = torch.quantile(flat, 0.98)",
    "                d_norm = ((d_raw - q_lo) / (q_hi - q_lo + 1e-6)).clamp(0.0, 1.0)",
    "                # Smooth depth field at 1/4 res to prevent 2D anime ink-line zipper tearing",
    "                d_sm = F.interpolate(d_norm, size=(max(64, H // 4), max(64, W // 4)), mode='bilinear', align_corners=False)",
    "                for _ in range(3):",
    "                    d_sm = F.avg_pool2d(d_sm, kernel_size=5, stride=1, padding=2)",
    "                t_depth = F.interpolate(d_sm, size=(H, W), mode='bilinear', align_corners=False)",
    "                if PARALLAX_DOF_BLUR > 0.0:",
    "                    ih_b, iw_b = t_img.shape[2], t_img.shape[3]",
    "                    b_lo = F.interpolate(t_img, size=(max(64, ih_b // 4), max(64, iw_b // 4)), mode='bilinear', align_corners=False)",
    "                    for _ in range(2):",
    "                        b_lo = F.avg_pool2d(b_lo, kernel_size=5, stride=1, padding=2)",
    "                    t_blur = F.interpolate(b_lo, size=(ih_b, iw_b), mode='bilinear', align_corners=False)",
    "            except Exception as de:",
    "                print(f'  [WARN] Depth pass skipped for {os.path.basename(path)}: {de}', flush=True)",
    "                t_depth = None",
    "                t_blur = None",
    "        bundle = (t_img, t_blur, t_depth)",
    "        img_cache[path] = bundle",
    "        while len(img_cache) > 4:",
    "            img_cache.popitem(last=False)",
    "        return bundle",
    "",
    "    def render_still_scene(sc, t):",
    "        p_path = resolve_img_path(sc)",
    "        if not p_path:",
    "            ins_ref = sc.get('insert') or sc.get('bg') or '(none)'",
    "            raise FileNotFoundError(f\"Missing still image '{ins_ref}' in {part_id} (scene {sc.get('start')}s-{sc.get('end')}s)! Refusing to render black frames.\")",
    "        img_t, img_blur_t, depth_t = get_img_bundle(p_path)",
    "        ih, iw = img_t.shape[2], img_t.shape[3]",
    "        src_ar = iw / float(ih)",
    "        dst_ar = W / float(H)",
    "        sx = dst_ar / src_ar if src_ar > dst_ar else 1.0",
    "        sy = src_ar / dst_ar if src_ar < dst_ar else 1.0",
    "",
    "        s0 = float(sc['start'])",
    "        s1 = float(sc['end'])",
    "        dur = max(0.05, s1 - s0)",
    "        p = max(0.0, min(1.0, (t - s0) / dur))",
    "        ease = p * p * (3.0 - 2.0 * p)",
    "        ease_out = 1.0 - (1.0 - p) ** 2.2",
    "        cam = str(sc.get('insertCam') or sc.get('shot') or 'wide_parallax').lower().replace('_', '-')",
    "",
    "        tx, ty = 0.0, 0.0",
    "        if cam == 'push-in':",
    "            z = 1.02 + 0.11 * p",
    "        elif cam == 'pull-out':",
    "            z = 1.13 - 0.11 * p",
    "        elif cam == 'dramatic-zoom':",
    "            z = 1.03 + 0.16 * ease_out",
    "            ty = -0.025 * ease_out",
    "        elif cam == 'pan-right':",
    "            z = 1.11",
    "            ms = (1.0 - 1.0 / z) * 0.88",
    "            tx = -ms + 2.0 * ms * ease",
    "        elif cam == 'pan-left':",
    "            z = 1.11",
    "            ms = (1.0 - 1.0 / z) * 0.88",
    "            tx = ms - 2.0 * ms * ease",
    "        elif cam == 'tilt-up':",
    "            z = 1.11",
    "            ms = (1.0 - 1.0 / z) * 0.88",
    "            ty = ms - 2.0 * ms * ease",
    "        elif cam == 'tilt-down':",
    "            z = 1.11",
    "            ms = (1.0 - 1.0 / z) * 0.88",
    "            ty = -ms + 2.0 * ms * ease",
    "        elif cam == 'ken-burns-right':",
    "            z = 1.06 + 0.09 * p",
    "            ms = (1.0 - 1.0 / z) * 0.85",
    "            tx = -0.55 * ms + 1.10 * ms * p",
    "            ty = -0.15 * ms + 0.30 * ms * p",
    "        elif cam == 'ken-burns-left':",
    "            z = 1.06 + 0.09 * p",
    "            ms = (1.0 - 1.0 / z) * 0.85",
    "            tx = 0.55 * ms - 1.10 * ms * p",
    "            ty = 0.15 * ms - 0.30 * ms * p",
    "        else:",
    "            z = 1.03 + 0.08 * p",
    "            ms = (1.0 - 1.0 / z) * 0.80",
    "            tx = -0.35 * ms + 0.70 * ms * p",
    "",
    "        for b in (sc.get('beats') or []):",
    "            b_at = float(b.get('at') or -999)",
    "            dt = t - b_at",
    "            b_cam = str(b.get('cam') or '').lower()",
    "            if b_cam == 'reframe' and dt >= 0.0:",
    "                u_r = min(1.0, dt / max(0.35, float(b.get('duration') or 1.4)))",
    "                e_r = u_r * u_r * (3.0 - 2.0 * u_r)",
    "                z += float(b.get('zoom') or 0.055) * e_r",
    "                tx += float(b.get('dx') or 0.0) * e_r",
    "                ty += float(b.get('dy') or 0.0) * e_r",
    "            elif b_cam == 'punch_zoom' and dt >= 0.0:",
    "                u_p = min(1.0, dt / 0.42)",
    "                z += 0.040 * (1.0 - (1.0 - u_p) ** 3)",
    "            elif 0.0 <= dt <= 0.65:",
    "                u = dt / 0.65",
    "                if b_cam == 'shake':",
    "                    inten = float(b.get('intensity') or 0.14)",
    "                    amp = inten * 0.026 * math.exp(-6.0 * u)",
    "                    z = max(z, 1.0 + amp * 2.2)",
    "                    tx += amp * math.sin(46.0 * u)",
    "                    ty += amp * math.cos(61.0 * u)",
    "",
    "        if depth_t is not None:",
    "            z = max(z, 1.0 + PARALLAX_STRENGTH * 2.3)",
    "            ms_x = max(0.0, 1.0 - sx / z - PARALLAX_STRENGTH * 1.1) * 0.94",
    "            ms_y = max(0.0, 1.0 - sy / z - PARALLAX_STRENGTH * 1.1) * 0.94",
    "        else:",
    "            ms_x = max(0.0, 1.0 - sx / z) * 0.96",
    "            ms_y = max(0.0, 1.0 - sy / z) * 0.96",
    "        tx = max(-ms_x, min(ms_x, tx))",
    "        ty = max(-ms_y, min(ms_y, ty))",
    "",
    "        base_grid = torch.stack([(gx * sx) / z + tx, (gy * sy) / z + ty], dim=-1).unsqueeze(0)",
    "        if depth_t is not None:",
    "            if cam in ('pan-right', 'ken-burns-right'):",
    "                cam_dx, cam_dy = -0.85 + 1.70 * ease, 0.08 - 0.16 * ease",
    "            elif cam in ('pan-left', 'ken-burns-left'):",
    "                cam_dx, cam_dy = 0.85 - 1.70 * ease, -0.08 + 0.16 * ease",
    "            elif cam == 'tilt-up':",
    "                cam_dx, cam_dy = -0.20 + 0.40 * ease, 0.75 - 1.50 * ease",
    "            elif cam == 'tilt-down':",
    "                cam_dx, cam_dy = 0.20 - 0.40 * ease, -0.75 + 1.50 * ease",
    "            elif cam == 'pull-out':",
    "                cam_dx, cam_dy = 0.45 - 0.90 * ease, 0.12 - 0.24 * ease",
    "            else:",
    "                cam_dx, cam_dy = -0.55 + 1.10 * ease, 0.10 - 0.20 * ease",
    "            focus_plane = 0.52",
    "            px_s = cam_dx * PARALLAX_STRENGTH",
    "            py_s = cam_dy * PARALLAX_STRENGTH * 0.65",
    "            d1 = F.grid_sample(depth_t, base_grid, mode='bilinear', padding_mode='border', align_corners=False)",
    "            u1 = (base_grid[..., 0] - px_s * (d1[:, 0] - focus_plane)).clamp(-1.0, 1.0)",
    "            v1 = (base_grid[..., 1] - py_s * (d1[:, 0] - focus_plane)).clamp(-1.0, 1.0)",
    "            d2 = F.grid_sample(depth_t, torch.stack([u1, v1], dim=-1), mode='bilinear', padding_mode='border', align_corners=False)",
    "            d_eff = torch.maximum(d1, d2)",
    "            u_fin = (base_grid[..., 0] - px_s * (d_eff[:, 0] - focus_plane)).clamp(-1.0, 1.0)",
    "            v_fin = (base_grid[..., 1] - py_s * (d_eff[:, 0] - focus_plane)).clamp(-1.0, 1.0)",
    "            grid_fin = torch.stack([u_fin, v_fin], dim=-1)",
    "            frame = F.grid_sample(img_t, grid_fin, mode='bilinear', padding_mode='border', align_corners=False)",
    "            if PARALLAX_DOF_BLUR > 0.0 and img_blur_t is not None:",
    "                frame_blur = F.grid_sample(img_blur_t, grid_fin, mode='bilinear', padding_mode='border', align_corners=False)",
    "                dof_w = torch.clamp((0.50 - d_eff) / 0.50, 0.0, 1.0).pow(1.4) * PARALLAX_DOF_BLUR",
    "                frame = frame * (1.0 - dof_w) + frame_blur * dof_w",
    "            if ENABLE_CINEMA_POST and DEPTH_FOG_STRENGTH > 0.0:",
    "                lkey_f = str(sc.get('light') or 'day').lower()",
    "                fog_col = FOG_RGB.get(lkey_f, FOG_RGB['day'])",
    "                fog_w = torch.clamp((0.62 - d_eff) / 0.62, 0.0, 1.0).pow(1.8) * DEPTH_FOG_STRENGTH",
    "                frame = frame * (1.0 - fog_w) + fog_col * fog_w",
    "        else:",
    "            frame = F.grid_sample(img_t, base_grid, mode='bilinear', padding_mode='border', align_corners=False)",
    "        light_key = str(sc.get('light') or 'day').lower()",
    "        lt = LIGHT_RGB.get(light_key, LIGHT_RGB['day'])",
    "        frame = torch.clamp(frame * lt, 0.0, 1.0)",
    "",
    "        if ENABLE_CINEMA_POST and GOD_RAYS_STRENGTH > 0.0 and light_key in ('day', 'warm', 'sunset', 'golden', 'mystic'):",
    "            diag = px_g[0] * 0.85 - py_g[0] * 0.52 + 0.03 * math.sin(t * 0.35)",
    "            rays = (0.5 + 0.5 * torch.sin(diag * 19.0 + t * 0.22)).pow(4.0) * torch.clamp(1.0 - py_g[0] * 1.15, 0.0, 1.0)",
    "            rays_hi = F.interpolate(rays.unsqueeze(0).unsqueeze(0), size=(H, W), mode='bilinear', align_corners=False)",
    "            ray_col = FOG_RGB.get(light_key, FOG_RGB['warm'])",
    "            frame = torch.clamp(frame + rays_hi * ray_col * GOD_RAYS_STRENGTH, 0.0, 1.0)",
    "",
    "        part_kind = str(sc.get('particles') or '').lower()",
    "        if part_kind in ('motes', 'embers', 'fireflies'):",
    "            cx = torch.remainder(p_x0 + p_vx * t, 1.0)",
    "            cy = torch.remainder(p_y0 + p_vy * t, 1.0)",
    "            twk = (0.35 + 0.65 * torch.sin(p_ph + t * 3.6).pow(2)) if part_kind == 'fireflies' else (0.55 + 0.45 * torch.sin(p_ph + t * 2.4))",
    "            d2 = (px_g - cx).pow(2) + ((py_g - cy) * (9.0 / 16.0)).pow(2)",
    "            glow = (torch.exp(-d2 / p_r2) * twk).sum(dim=0, keepdim=True).unsqueeze(0)",
    "            glow_hi = F.interpolate(glow, size=(H, W), mode='bilinear', align_corners=False)",
    "            p_col = p_col_embers if part_kind == 'embers' else (p_col_fireflies if part_kind == 'fireflies' else p_col_motes)",
    "            frame = torch.clamp(frame + glow_hi * p_col * (0.48 if part_kind == 'fireflies' else 0.38), 0.0, 1.0)",
    "        elif part_kind in ('petals', 'snow'):",
    "            sway = 0.035 * torch.sin(p_ph + t * 1.6)",
    "            cx = torch.remainder(p_x0 + sway + (0.018 if part_kind == 'petals' else 0.008) * t, 1.0)",
    "            cy = torch.remainder(p_y0 + (0.055 if part_kind == 'petals' else 0.042) * t, 1.0)",
    "            aspect = 0.48 if part_kind == 'petals' else (9.0 / 16.0)",
    "            d2 = (px_g - cx).pow(2) + ((py_g - cy) * aspect).pow(2)",
    "            glow = torch.exp(-d2 / (p_r2 * 1.65)).sum(dim=0, keepdim=True).unsqueeze(0)",
    "            glow_hi = F.interpolate(glow, size=(H, W), mode='bilinear', align_corners=False)",
    "            p_col = p_col_petals if part_kind == 'petals' else p_col_snow",
    "            frame = torch.clamp(frame + glow_hi * p_col * 0.42, 0.0, 1.0)",
    "        elif part_kind == 'rain':",
    "            cy = torch.remainder(r_y0 + r_spd * t, 1.0)",
    "            cx = torch.remainder(r_x0 - 0.14 * cy, 1.0)",
    "            dx = (px_g - cx) + 0.14 * (py_g - cy)",
    "            dy = (py_g - cy)",
    "            streak = torch.exp(-(dx.pow(2) / 0.0000018) - (dy.pow(2) / 0.0016)).sum(dim=0, keepdim=True).unsqueeze(0)",
    "            streak_hi = F.interpolate(streak, size=(H, W), mode='bilinear', align_corners=False)",
    "            frame = torch.clamp(frame + streak_hi * p_col_rain * 0.32, 0.0, 1.0)",
    "        elif part_kind == 'mist':",
    "            band = torch.clamp((py_g[0] - 0.56) / 0.44, 0.0, 1.0).pow(1.6)",
    "            wave = 0.5 + 0.5 * torch.sin(px_g[0] * 7.5 + t * 0.45) * torch.cos(px_g[0] * 3.8 - t * 0.28)",
    "            mist_hi = F.interpolate((band * wave).unsqueeze(0).unsqueeze(0), size=(H, W), mode='bilinear', align_corners=False)",
    "            frame = torch.clamp(frame * (1.0 - mist_hi * 0.24) + p_col_mist * (mist_hi * 0.24), 0.0, 1.0)",
    "        return frame",
    "",
    "    class CutsceneReader:",
    "        def __init__(self, vc_ref, slot_dur):",
    "            if isinstance(vc_ref, str):",
    "                cid, fname = vc_ref, f'{vc_ref}.mp4'",
    "            else:",
    "                cid = vc_ref.get('id') or os.path.splitext(vc_ref.get('file') or '')[0]",
    "                fname = vc_ref.get('file') or f'{cid}.mp4'",
    "            cpath = os.path.join(WORK_DIR, 'assets', 'cutscenes', fname)",
    "            if not os.path.exists(cpath):",
    "                raise FileNotFoundError(f'Missing Veo cutscene: {cpath}')",
    "            clip_dur = probe_dur(cpath) or 8.0",
    "            self.speed = min(1.15, max(0.75, clip_dur / max(0.1, slot_dur)))",
    "            self.scaled_dur = clip_dur / self.speed",
    "            self.tail_dur = max(0.0, slot_dur - self.scaled_dur)",
    "            pts_f = 1.0 / self.speed",
    "            sharp_f = f',unsharp=3:3:{VEO_SHARPEN_AMOUNT:.2f}:3:3:0.0' if VEO_SHARPEN_AMOUNT > 0 else ''",
    "            vf = f'scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}{sharp_f},setpts={pts_f:.6f}*PTS,fps={fps}'",
    "            self.proc = subprocess.Popen(",
    "                ['ffmpeg', '-v', 'error', '-i', cpath, '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],",
    "                stdout=subprocess.PIPE",
    "            )",
    "            self.frame_bytes = W * H * 3",
    "            self.last_frame = None",
    "            self.last_depth = None",
    "            self.tail_idx = 0",
    "            print(f'  [CUTSCENE] Streaming {cid} (clip={clip_dur:.2f}s, slot={slot_dur:.2f}s, speed={self.speed:.3f}x)', flush=True)",
    "",
    "        def next_frame(self):",
    "            raw = self.proc.stdout.read(self.frame_bytes) if self.proc else b''",
    "            if len(raw) == self.frame_bytes:",
    "                arr = np.frombuffer(raw, dtype=np.uint8).reshape(H, W, 3)",
    "                self.last_frame = torch.from_numpy(arr.copy()).permute(2, 0, 1).unsqueeze(0).to(device, dtype=torch.float32) / 255.0",
    "                return self.last_frame",
    "            if self.last_frame is not None:",
    "                self.tail_idx += 1",
    "                tail_frames = max(1.0, self.tail_dur * fps)",
    "                u = min(1.0, self.tail_idx / tail_frames)",
    "                if self.last_depth is None and depth_model is not None and depth_proc is not None:",
    "                    try:",
    "                        pil_last = Image.fromarray((self.last_frame[0].permute(1, 2, 0).clamp(0, 1).cpu().numpy() * 255).astype(np.uint8))",
    "                        inp_l = depth_proc(images=pil_last, return_tensors='pt')",
    "                        with torch.no_grad():",
    "                            pred_l = depth_model(pixel_values=inp_l['pixel_values'].to(device, dtype=torch.float16)).predicted_depth",
    "                        d_l = F.interpolate(pred_l.unsqueeze(1).float(), size=(H, W), mode='bicubic', align_corners=False)",
    "                        q0, q1 = torch.quantile(d_l.reshape(-1), 0.02), torch.quantile(d_l.reshape(-1), 0.98)",
    "                        self.last_depth = ((d_l - q0) / (q1 - q0 + 1e-6)).clamp(0.0, 1.0)",
    "                    except Exception:",
    "                        self.last_depth = False",
    "                z = 1.0 + 0.055 * u",
    "                base_g = torch.stack([gx / z, gy / z], dim=-1).unsqueeze(0)",
    "                if self.last_depth is not None and self.last_depth is not False:",
    "                    px_t = (-0.35 + 0.70 * u) * PARALLAX_STRENGTH",
    "                    d_t = F.grid_sample(self.last_depth, base_g, mode='bilinear', padding_mode='border', align_corners=False)",
    "                    u_t = (base_g[..., 0] - px_t * (d_t[:, 0] - 0.52)).clamp(-1.0, 1.0)",
    "                    base_g = torch.stack([u_t, base_g[..., 1]], dim=-1)",
    "                return F.grid_sample(self.last_frame, base_g, mode='bilinear', padding_mode='border', align_corners=False)",
    "            return torch.zeros((1, 3, H, W), device=device, dtype=torch.float32)",
    "",
    "        def close(self):",
    "            if self.proc:",
    "                try:",
    "                    self.proc.stdout.close()",
    "                    self.proc.wait(timeout=3)",
    "                except Exception:",
    "                    self.proc.kill()",
    "                self.proc = None",
    "",
    "    def rgb_to_yuv420p_bytes(frame_bchw):",
    "        r = frame_bchw[0, 0]",
    "        g = frame_bchw[0, 1]",
    "        b = frame_bchw[0, 2]",
    "        y = (16.0 + 219.0 * (0.2126 * r + 0.7152 * g + 0.0722 * b)).clamp(16.0, 235.0).to(torch.uint8)",
    "        ds = F.avg_pool2d(frame_bchw, 2, 2)[0]",
    "        r2, g2, b2 = ds[0], ds[1], ds[2]",
    "        u = (128.0 + 224.0 * (-0.114572 * r2 - 0.385428 * g2 + 0.500000 * b2)).clamp(16.0, 240.0).to(torch.uint8)",
    "        v = (128.0 + 224.0 * (0.500000 * r2 - 0.454153 * g2 - 0.045847 * b2)).clamp(16.0, 240.0).to(torch.uint8)",
    "        return torch.cat([y.reshape(-1), u.reshape(-1), v.reshape(-1)]).cpu().numpy().tobytes()",
    "",
    "    enc_cmd = [",
    "        'ffmpeg', '-y', '-v', 'warning',",
    "        '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', f'{W}x{H}', '-r', str(fps),",
    "        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',",
    "        '-i', 'pipe:0',",
    "        '-i', audio_path,",
    "        '-map', '0:v:0', '-map', '1:a:0',",
    "        *vcodec_args,",
    "        '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',",
    "        '-c:a', 'copy', '-movflags', '+faststart', '-shortest',",
    "        out_mp4",
    "    ]",
    "    enc_proc = subprocess.Popen(enc_cmd, stdin=subprocess.PIPE)",
    "",
    "    cur_idx = 0",
    "    active_cs = None",
    "    active_cs_idx = -1",
    "    prev_cs_last_frame = None",
    "    t0_wall = time.time()",
    "    last_log = t0_wall",
    "",
    "    try:",
    "        with torch.no_grad():",
    "            for fi in range(total_frames):",
    "                t = fi / float(fps)",
    "                while cur_idx + 1 < len(scenes) and t >= float(scenes[cur_idx + 1]['start']):",
    "                    if active_cs is not None:",
    "                        prev_cs_last_frame = active_cs.last_frame",
    "                        active_cs.close()",
    "                        active_cs = None",
    "                        active_cs_idx = -1",
    "                    cur_idx += 1",
    "",
    "                sc = scenes[cur_idx]",
    "                if sc.get('videoCutscene'):",
    "                    if active_cs_idx != cur_idx:",
    "                        slot_d = max(0.1, float(sc['end']) - float(sc['start']))",
    "                        active_cs = CutsceneReader(sc['videoCutscene'], slot_d)",
    "                        active_cs_idx = cur_idx",
    "                    frame = active_cs.next_frame()",
    "                else:",
    "                    frame = render_still_scene(sc, t)",
    "",
    "                # Smooth crossfade transition from previous scene",
    "                trans = str(sc.get('transition') or 'hard_cut').lower()",
    "                if isinstance(sc.get('videoCutscene'), dict) and sc['videoCutscene'].get('transition'):",
    "                    trans = str(sc['videoCutscene']['transition']).lower()",
    "                if trans == 'crossfade' and cur_idx > 0:",
    "                    xf_dur = 0.25 if (sc.get('videoCutscene') or scenes[cur_idx - 1].get('videoCutscene')) else 0.45",
    "                    dt_in = t - float(sc['start'])",
    "                    if 0.0 <= dt_in < xf_dur:",
    "                        u = dt_in / xf_dur",
    "                        alpha = u * u * (3.0 - 2.0 * u)",
    "                        prev_sc = scenes[cur_idx - 1]",
    "                        if prev_sc.get('videoCutscene') and prev_cs_last_frame is not None:",
    "                            prev_f = prev_cs_last_frame",
    "                        else:",
    "                            prev_f = render_still_scene(prev_sc, float(prev_sc['end']))",
    "                        frame = prev_f * (1.0 - alpha) + frame * alpha",
    "",
    "                # Apply Theatrical Cinema Post-Processing (Bloom + Filmic Grade + 35mm Film Grain) + Vignette",
    "                sc_grade = str(sc.get('grade') or default_grade).lower()",
    "                frame = apply_cinema_post(frame, sc_grade)",
    "                frame = frame * vignette",
    "",
    "                # Apply Thai Title Card overlay (composited cleanly ON TOP of opening hook!)",
    "                if cur_idx in title_overlays:",
    "                    tc_rgb, tc_a = title_overlays[cur_idx]",
    "                    dt_s = t - float(sc['start'])",
    "                    tc_s0, tc_s1, tc_e0, tc_e1 = (0.3, 0.9, 3.0, 3.8) if is_vertical else (0.5, 1.3, 5.0, 6.0)",
    "                    if tc_s0 <= dt_s <= tc_e1:",
    "                        if dt_s < tc_s1:",
    "                            ta = (dt_s - tc_s0) / (tc_s1 - tc_s0)",
    "                        elif dt_s > tc_e0:",
    "                            ta = (tc_e1 - dt_s) / (tc_e1 - tc_e0)",
    "                        else:",
    "                            ta = 1.0",
    "                        ta = max(0.0, min(1.0, ta))",
    "                        a_eff = tc_a * ta",
    "                        frame = frame * (1.0 - a_eff) + tc_rgb * a_eff",
    "",
    "                # Opening fade-in from black & closing fade-out to black",
    "                if t < 0.45:",
    "                    frame = frame * (t / 0.45)",
    "                elif t > total_dur - 0.80:",
    "                    frame = frame * max(0.0, (total_dur - t) / 0.80)",
    "",
    "                enc_proc.stdin.write(rgb_to_yuv420p_bytes(frame))",
    "",
    "                now = time.time()",
    "                if now - last_log >= 2.0 or fi == total_frames - 1:",
    "                    elapsed = max(0.01, now - t0_wall)",
    "                    cur_fps = (fi + 1) / elapsed",
    "                    eta = max(0.0, (total_frames - fi - 1) / max(0.1, cur_fps))",
    "                    pct = 100.0 * (fi + 1) / total_frames",
    "                    print(f'  [GPU-CINEMA {pct:5.1f}%] frame {fi+1}/{total_frames} | {cur_fps:5.1f} fps | elapsed {elapsed:.0f}s | ETA {eta:.0f}s | scene {cur_idx+1}/{len(scenes)}', flush=True)",
    "                    last_log = now",
    "    finally:",
    "        if active_cs is not None:",
    "            active_cs.close()",
    "        if enc_proc.stdin:",
    "            enc_proc.stdin.close()",
    "    rc = enc_proc.wait()",
    "    if rc != 0 or not os.path.exists(out_mp4):",
    "        raise RuntimeError(f'GPU-CINEMA ffmpeg encode failed (rc={rc})')",
    "    print(f'[GPU-CINEMA DONE] {out_mp4} finished in {time.time() - t0_wall:.1f}s!', flush=True)",
    "",
    "has_cuda = False",
    "try:",
    "    import torch",
    "    has_cuda = torch.cuda.is_available()",
    "except Exception:",
    "    pass",
    "",
    "for part_name in (part_dirs if RENDER_ONLY in ('all', 'long') else []):",
    "    part_id = re.sub(r'_hd2d$', '', part_name, flags=re.I)",
    "    final_name = f'{part_id}_16x9.mp4'",
    "    local_out = os.path.join(RENDERS_DIR, final_name)",
    "    backup_out = os.path.join(BACKUP_DIR, final_name)",
    "",
    "    # Auto-Resume: skip if already rendered and backed up (supports both rclone & Drive mount)",
    "    existing_bak = remote_backup_exists(final_name, 100_000) if 'remote_backup_exists' in globals() else (backup_out if os.path.exists(backup_out) and os.path.getsize(backup_out) > 100_000 else '')",
    "    if existing_bak:",
    "        print(f'[SKIP / AUTO-RESUME] {final_name} already exists in backup ({os.path.getsize(existing_bak)/(1024*1024):.1f} MB)', flush=True)",
    "        if not os.path.exists(local_out):",
    "            shutil.copy2(existing_bak, local_out)",
    "        continue",
    "",
    "    proj_path = os.path.join(build_dir, part_name)",
    "    hf_json = os.path.join(proj_path, 'hyperframes.json')",
    "    part_fps = DEFAULT_FPS",
    "    if os.path.exists(hf_json):",
    "        try:",
    "            part_fps = int(json.load(open(hf_json, encoding='utf-8')).get('fps') or DEFAULT_FPS)",
    "        except Exception:",
    "            pass",
    "    if RENDER_FPS_OVERRIDE > 0:",
    "        part_fps = RENDER_FPS_OVERRIDE",
    "",
    "    data_json = os.path.join(WORK_DIR, 'data', f'{part_id}.json')",
    "    if not os.path.exists(data_json):",
    "        data_json = os.path.join(WORK_DIR, 'data', f'{part_name}.json')",
    "",
    "    spec_obj = None",
    "    if os.path.exists(data_json):",
    "        spec_obj = json.load(open(data_json, encoding='utf-8'))",
    "    scenes_list = (spec_obj or {}).get('scenes') or []",
    "    is_full_frame_cinema = len(scenes_list) > 0 and all(len(s.get('cast') or []) == 0 for s in scenes_list)",
    "",
    "    if is_full_frame_cinema and not has_cuda and os.environ.get('RUNPOD_REQUIRE_CUDA', '0') == '1':",
    "        print('[RUNPOD-BAD-CUDA-HOST] Full-frame cinema requires CUDA, refusing slow CPU HyperFrames fallback!', flush=True)",
    "        sys.exit(42)",
    "",
    "    if is_full_frame_cinema and has_cuda:",
    "        print(f'\\n[FAST-PATH] Full-Frame Anime Cinema detected ({len(scenes_list)} scenes, cast=0) -> 1-Pass CUDA GPU Renderer!', flush=True)",
    "        render_gpu_cinema(spec_obj, proj_path, local_out, part_fps, part_id)",
    "    else:",
    "        has_vc = os.path.exists(data_json) and ('\"videoCutscene\"' in open(data_json, encoding='utf-8').read())",
    "        if has_vc:",
    "            base_mp4 = os.path.join(RENDERS_DIR, f'{part_id}_base.mp4')",
    "            print(f'\\n[RENDER-BASE] {part_name} -> {part_id}_base.mp4 ({part_fps}fps, workers={WORKERS})...', flush=True)",
    "            run_hf_render(proj_path, base_mp4, part_fps)",
    "            splice_js = os.path.join(WORK_DIR, 'scripts', 'splice-cutscenes.mjs')",
    "            print(f'[SPLICE] Overlaying Veo I2V cutscenes (zero audio drift) -> {final_name}...', flush=True)",
    "            sr = run_cmd_stream([",
    "                'node', splice_js,",
    "                '--data', data_json,",
    "                '--base', base_mp4,",
    "                '--output', local_out,",
    "                '--cutscenes-dir', os.path.join(WORK_DIR, 'assets', 'cutscenes'),",
    "                '--fps', str(part_fps)",
    "            ])",
    "            if sr != 0 or not os.path.exists(local_out):",
    "                raise RuntimeError(f'splice-cutscenes.mjs failed for {part_id}')",
    "            if os.path.exists(base_mp4):",
    "                os.remove(base_mp4)",
    "        else:",
    "            print(f'\\n[RENDER] {part_name} -> {final_name} ({part_fps}fps, workers={WORKERS})...', flush=True)",
    "            run_hf_render(proj_path, local_out, part_fps)",
    "",
    "    probe_mp4(local_out)",
    "    saved_dest = backup_file(local_out, final_name) if 'backup_file' in globals() else (shutil.copy2(local_out, backup_out) or backup_out)",
    "    print(f'  [BACKUP OK] Saved immediately -> {saved_dest}', flush=True)"
  ]);

  const cell4 = makeCodeCell([
    "# Cell 4: FFmpeg (-c copy) Concat + Optional Shorts + Auto Runtime Unassign",
    "import os, re, shutil, subprocess",
    "",
    "if 'WORK_DIR' not in globals():",
    `    PROJECT_NAME = ${JSON.stringify(projectName)}`,
    "    WORK_DIR = '/content/work'",
    "    USE_DRIVE = os.path.exists('/content/drive/MyDrive')",
    "    BACKUP_DIR = f'/content/drive/MyDrive/hf-render/{PROJECT_NAME}/renders' if USE_DRIVE else '/content/renders_backup'",
    "    RENDERS_DIR = os.path.join(WORK_DIR, 'renders')",
    "    build_dir = os.path.join(WORK_DIR, 'build')",
    "    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "",
    "AUTO_UNASSIGN = True  # Automatically releases GPU when backed up to Google Drive",
    "RENDER_ONLY = globals().get('RENDER_ONLY') or (os.environ.get('RENDER_ONLY') or 'all').strip().lower()",
    "full_backup = ''",
    "",
    "if RENDER_ONLY in ('all', 'long'):",
    "    part_mp4s = sorted(",
    "        [os.path.join(RENDERS_DIR, f) for f in os.listdir(RENDERS_DIR) if re.match(r'^part\\d+_16x9\\.mp4$', f, re.I)],",
    "        key=lambda p: int(re.search(r'part(\\d+)', os.path.basename(p), re.I).group(1))",
    "    )",
    "    if not part_mp4s:",
    "        raise RuntimeError('No rendered partXX_16x9.mp4 files found in renders/')",
    "",
    "    full_out = os.path.join(RENDERS_DIR, 'full_story_16x9.mp4')",
    "    if len(part_mp4s) == 1:",
    "        shutil.copy2(part_mp4s[0], full_out)",
    "        print(f'[CONCAT] Single part detected -> copied to {full_out}')",
    "    else:",
    "        concat_txt = os.path.join(RENDERS_DIR, 'concat_list.txt')",
    "        with open(concat_txt, 'w', encoding='utf-8') as f:",
    "            for p in part_mp4s:",
    "                f.write(f\"file '{p}'\\n\")",
    "        r = subprocess.run(['ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', concat_txt, '-c', 'copy', '-movflags', '+faststart', full_out])",
    "        if r.returncode != 0:",
    "            raise RuntimeError('FFmpeg concat failed')",
    "        print(f'[CONCAT OK] Combined {len(part_mp4s)} parts -> {full_out}')",
    "",
    "    full_backup = backup_file(full_out, 'full_story_16x9.mp4') if 'backup_file' in globals() else (shutil.copy2(full_out, os.path.join(BACKUP_DIR, 'full_story_16x9.mp4')) or os.path.join(BACKUP_DIR, 'full_story_16x9.mp4'))",
    "    probe_mp4(full_out)",
    "    print(f'[FINAL BACKUP] {full_backup}')",
    "else:",
    "    print(f'[SKIP LONG] RENDER_ONLY={RENDER_ONLY} -> skipping long parts concat', flush=True)",
    "",
    "# Optional Shorts (from build/shortXX OR data/shortXX.json — supports native 9:16 All-I2V GPU Cinema!)",
    "short_ids = set()",
    "if os.path.isdir(build_dir):",
    "    for d in os.listdir(build_dir):",
    "        if re.match(r'^short\\d+$', d, re.I) and os.path.isdir(os.path.join(build_dir, d)):",
    "            short_ids.add(d)",
    "data_dir_c4 = os.path.join(WORK_DIR, 'data')",
    "if os.path.isdir(data_dir_c4):",
    "    for f in os.listdir(data_dir_c4):",
    "        m = re.match(r'^(short\\d+)\\.json$', f, re.I)",
    "        if m:",
    "            short_ids.add(m.group(1))",
    "for sd in (sorted(short_ids, key=lambda x: int(re.search(r'\\d+', x).group(0))) if RENDER_ONLY in ('all', 'shorts') else []):",
    "    s_out = os.path.join(RENDERS_DIR, f'{sd}_9x16.mp4')",
    "    s_bak = os.path.join(BACKUP_DIR, f'{sd}_9x16.mp4')",
    "    s_bak_existing = remote_backup_exists(f'{sd}_9x16.mp4', 50_000) if 'remote_backup_exists' in globals() else (s_bak if os.path.exists(s_bak) and os.path.getsize(s_bak) > 50_000 else '')",
    "    if s_bak_existing:",
    "        print(f'[SKIP SHORT] {sd} already backed up', flush=True)",
    "        continue",
    "    s_json = os.path.join(data_dir_c4, f'{sd}.json')",
    "    s_proj = os.path.join(build_dir, sd) if os.path.isdir(os.path.join(build_dir, sd)) else None",
    "    if os.path.exists(s_json) and 'render_gpu_cinema' in globals() and globals().get('has_cuda'):",
    "        import json as _json",
    "        s_spec = _json.load(open(s_json, encoding='utf-8'))",
    "        s_scenes = s_spec.get('scenes') or []",
    "        if s_scenes and all(len(x.get('cast') or []) == 0 for x in s_scenes):",
    "            s_fps = RENDER_FPS_OVERRIDE if globals().get('RENDER_FPS_OVERRIDE', 0) > 0 else int(s_spec.get('fps') or 60)",
    "            print(f'[GPU-SHORT] Rendering native 9:16 All-I2V Short {sd} @ {s_fps}fps -> {s_out}', flush=True)",
    "            render_gpu_cinema(s_spec, s_proj, s_out, s_fps, sd)",
    "        elif s_proj:",
    "            print(f'[RENDER SHORT] {sd} -> {s_out}', flush=True)",
    "            run_hf_render(s_proj, s_out, 30)",
    "    elif s_proj:",
    "        print(f'[RENDER SHORT] {sd} -> {s_out}', flush=True)",
    "        run_hf_render(s_proj, s_out, 30)",
    "    if os.path.exists(s_out):",
    "        probe_mp4(s_out)",
    "        saved_s = backup_file(s_out, f'{sd}_9x16.mp4') if 'backup_file' in globals() else (shutil.copy2(s_out, s_bak) or s_bak)",
    "        print(f'  [BACKUP SHORT OK] {saved_s}', flush=True)",
    "",
    "# Write completion marker for automated runners (RunPod / Colab rclone)",
    "if globals().get('USE_RCLONE'):",
    "    import json as _json_done, time as _time_done",
    "    _gpu_label = 'unknown'",
    "    try:",
    "        import torch as _t_done",
    "        if _t_done.cuda.is_available():",
    "            _gpu_label = _t_done.cuda.get_device_name(0)",
    "    except Exception:",
    "        pass",
    "    _done_files = (['full_story_16x9.mp4'] if RENDER_ONLY in ('all', 'long') else []) + ([f'{sd}_9x16.mp4' for sd in sorted(short_ids, key=lambda x: int(re.search(r'\\d+', x).group(0)))] if RENDER_ONLY in ('all', 'shorts') else [])",
    "    _done_payload = {",
    "        'projectName': PROJECT_NAME,",
    "        'gpu': _gpu_label,",
    "        'elapsedSec': round(_time_done.time() - globals().get('_WORKER_T0', _time_done.time()), 1),",
    "        'files': _done_files,",
    "        'finishedAt': _time_done.strftime('%Y-%m-%dT%H:%M:%SZ', _time_done.gmtime())",
    "    }",
    "    _done_path = os.path.join(RENDERS_DIR, 'render_done.json')",
    "    with open(_done_path, 'w', encoding='utf-8') as _df:",
    "        _json_done.dump(_done_payload, _df, indent=2)",
    "    backup_file(_done_path, 'render_done.json')",
    "    print('[RUNPOD-DONE] ALL_RENDERS_BACKED_UP', flush=True)",
    "",
    "# Release GPU runtime automatically only when safely backed up to Drive (skip on RunPod which auto-terminates on exit)",
    "if os.environ.get('RUNPOD_POD_ID'):",
    "    print('[DONE] RunPod render complete and backed up via rclone. Exiting so pod auto-terminates.', flush=True)",
    "elif AUTO_UNASSIGN and (USE_DRIVE or globals().get('USE_RCLONE')):",
    "    print('[DONE] All files safely backed up on Google Drive. Releasing Colab L4 GPU runtime...')",
    "    try:",
    "        from google.colab import runtime",
    "        runtime.unassign()",
    "    except Exception as e:",
    "        print('runtime.unassign skipped:', e)",
    "else:",
    "    print(f'\\n[DONE] Download your finished MP4 from: {full_backup}')",
    "    print('Keeping runtime alive because Drive backup is not active. Manually disconnect runtime after downloading!')"
  ]);

  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: {
        display_name: "Python 3",
        language: "python",
        name: "python3"
      },
      language_info: {
        name: "python",
        version: "3.10.0"
      },
      colab: {
        provenance: [],
        gpuType: "L4"
      },
      accelerator: "GPU"
    },
    cells: [mdHeader, cell1, cell2, cell3, cell4]
  };
}

function buildRunpodWorkerScript(manifest, nb) {
  const headerLines = [
    "#!/usr/bin/env python3",
    `# Standalone GPU Cinema Render Worker for RunPod / Linux CUDA — ${manifest.projectName}`,
    "# Auto-generated from scripts/pack-colab.mjs (shares exact Cell 3 + Cell 4 engine)",
    "import json, os, re, shutil, subprocess, sys, time",
    "",
    "_WORKER_T0 = time.time()",
    `PROJECT_NAME = (os.environ.get('PROJECT_NAME') or ${JSON.stringify(manifest.projectName)}).strip()`,
    "WORK_DIR = os.environ.get('WORK_DIR') or '/workspace/work'",
    "BACKUP_DIR = os.environ.get('BACKUP_DIR') or '/workspace/renders_backup'",
    "USE_DRIVE = False",
    "USE_RCLONE = False",
    "RCLONE_REMOTE = (os.environ.get('RCLONE_REMOTE') or '').strip()",
    "os.makedirs(BACKUP_DIR, exist_ok=True)",
    "",
    "print('=== RunPod GPU Cinema Worker ===', flush=True)",
    "subprocess.run('nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader || true', shell=True)",
    "",
    "if not RCLONE_REMOTE:",
    "    _cfg_out = subprocess.run(['rclone', 'config', 'dump'], capture_output=True, text=True)",
    "    if _cfg_out.returncode == 0:",
    "        _cfg_obj = json.loads(_cfg_out.stdout or '{}')",
    "        for _rname, _rcfg in _cfg_obj.items():",
    "            if isinstance(_rcfg, dict) and _rcfg.get('type') == 'drive' and _rcfg.get('token'):",
    "                RCLONE_REMOTE = _rname",
    "                break",
    "",
    "if RCLONE_REMOTE:",
    "    USE_RCLONE = True",
    "    print(f'[OK] rclone Drive backup active -> {RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders', flush=True)",
    "else:",
    "    raise RuntimeError('No valid rclone Google Drive remote configured inside container!')",
    "",
    "def remote_backup_exists(fname, min_bytes=100_000):",
    "    local_bak = os.path.join(BACKUP_DIR, fname)",
    "    if os.path.exists(local_bak) and os.path.getsize(local_bak) > min_bytes:",
    "        return local_bak",
    "    if USE_RCLONE:",
    "        _r = subprocess.run(['rclone', 'lsjson', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'], capture_output=True, text=True)",
    "        if _r.returncode == 0:",
    "            try:",
    "                _arr = json.loads(_r.stdout or '[]')",
    "                if _arr and int(_arr[0].get('Size') or 0) > min_bytes:",
    "                    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "                    subprocess.run(['rclone', 'copyto', f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}', local_bak], check=True)",
    "                    return local_bak",
    "            except Exception:",
    "                pass",
    "    return ''",
    "",
    "def backup_file(local_path, fname):",
    "    os.makedirs(BACKUP_DIR, exist_ok=True)",
    "    local_bak = os.path.join(BACKUP_DIR, fname)",
    "    if os.path.abspath(local_path) != os.path.abspath(local_bak):",
    "        shutil.copy2(local_path, local_bak)",
    "    if USE_RCLONE:",
    "        subprocess.run(['rclone', 'copyto', local_path, f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'], check=True)",
    "        return f'{RCLONE_REMOTE}:hf-render/{PROJECT_NAME}/renders/{fname}'",
    "    return local_bak",
    "",
    "# Install project Thai fonts into Linux fontconfig",
    "font_dir = '/usr/share/fonts/truetype/custom'",
    "os.makedirs(font_dir, exist_ok=True)",
    "installed_fonts = 0",
    "assets_dir = os.path.join(WORK_DIR, 'assets')",
    "if os.path.isdir(assets_dir):",
    "    for root, _, files in os.walk(assets_dir):",
    "        for f in files:",
    "            if f.lower().endswith(('.ttf', '.otf')):",
    "                shutil.copy2(os.path.join(root, f), os.path.join(font_dir, f))",
    "                installed_fonts += 1",
    "if installed_fonts:",
    "    subprocess.run('fc-cache -fv > /dev/null 2>&1', shell=True)",
    "    print(f'[OK] Installed {installed_fonts} project font(s) to {font_dir}', flush=True)",
    ""
  ];
  const cell3Src = (nb.cells[3]?.source || []).join("");
  const cell4Src = (nb.cells[4]?.source || []).join("");
  return `${headerLines.join("\n")}\n# === GPU Cinema Renderer (shared with Colab Cell 3) ===\n${cell3Src}\n\n# === Concat, Shorts & Completion Marker (shared with Colab Cell 4) ===\n${cell4Src}\n`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.master) {
    const masterPath = path.join(WORKSPACE_ROOT, "scripts", "hf_master_renderer.ipynb");
    const masterNb = buildNotebook({
      projectName: "__AUTO__",
      parts: ["part01"],
      shorts: [],
      fps: opts.fpsOverride || 60,
      quality: opts.quality,
      workers: opts.workers,
      hasVideoCutscenes: true,
      cutsceneCount: 0
    });
    fs.writeFileSync(masterPath, JSON.stringify(masterNb, null, 2) + "\n", "utf8");
    console.log(`[pack-colab] Master Notebook -> ${masterPath} (PROJECT_NAME=__AUTO__, 0-Click RCLONE_CONF enabled)`);
    return;
  }
  let projectDir = path.resolve(opts.project);
  if (!fs.existsSync(projectDir)) {
    const storiesCandidate = path.resolve(WORKSPACE_ROOT, "stories", opts.project);
    if (fs.existsSync(storiesCandidate)) {
      projectDir = storiesCandidate;
    } else {
      console.error(`Project directory not found: ${projectDir}`);
      process.exit(1);
    }
  }
  const projectName = path.basename(projectDir);
  const buildDir = path.join(projectDir, "build");
  if (!fs.existsSync(buildDir)) {
    console.error(`Missing build/ directory in ${projectDir}. Run build-series.mjs first.`);
    process.exit(1);
  }

  const parts = fs
    .readdirSync(buildDir)
    .filter((d) => /^part\d+(?:_hd2d)?$/i.test(d) && fs.statSync(path.join(buildDir, d)).isDirectory())
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const shortSet = new Set(
    fs
      .readdirSync(buildDir)
      .filter((d) => /^short\d+$/i.test(d) && fs.statSync(path.join(buildDir, d)).isDirectory())
  );
  const dataDirScan = path.join(projectDir, "data");
  if (fs.existsSync(dataDirScan)) {
    for (const f of fs.readdirSync(dataDirScan)) {
      const m = f.match(/^(short\d+)\.json$/i);
      if (m) shortSet.add(m[1]);
    }
  }
  const shorts = [...shortSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (parts.length === 0) {
    console.error(`No built build/partXX/ directories found in ${buildDir}`);
    process.exit(1);
  }

  let detectedFps = opts.fpsOverride || 0;
  if (!detectedFps) {
    const hfJson = path.join(buildDir, parts[0], "hyperframes.json");
    if (fs.existsSync(hfJson)) {
      try {
        detectedFps = Number(JSON.parse(fs.readFileSync(hfJson, "utf8")).fps) || 60;
      } catch {
        detectedFps = 60;
      }
    } else {
      detectedFps = 60;
    }
  }

  const dataDir = path.join(projectDir, "data");
  let hasVideoCutscenes = false;
  if (fs.existsSync(dataDir)) {
    for (const f of fs.readdirSync(dataDir)) {
      if (!/^part\d+(?:_hd2d)?\.json$/i.test(f)) continue;
      if (fs.readFileSync(path.join(dataDir, f), "utf8").includes('"videoCutscene"')) {
        hasVideoCutscenes = true;
      }
    }
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), `hf-pack-${projectName}-`));
  try {
    let copiedFiles = 0;

    // 1. Copy build/partXX and build/shortXX (excluding caches & node_modules)
    for (const p of [...parts, ...shorts]) {
      const bp = path.join(buildDir, p);
      if (fs.existsSync(bp)) {
        copiedFiles += copyFilteredDir(bp, path.join(stageDir, "build", p));
      }
    }

    // 1b. Copy Short audio & referenced Short inserts when data/shortXX.json exists without build/shortXX
    const audioChunksDir = path.join(projectDir, "audio", "chunks");
    if (fs.existsSync(audioChunksDir)) {
      for (const f of fs.readdirSync(audioChunksDir)) {
        if (/^short\d+\.(m4a|mp3|wav)$/i.test(f)) {
          fs.mkdirSync(path.join(stageDir, "audio", "chunks"), { recursive: true });
          fs.copyFileSync(path.join(audioChunksDir, f), path.join(stageDir, "audio", "chunks", f));
          copiedFiles++;
        }
      }
    }
    const shortInsertStems = new Set();
    if (fs.existsSync(dataDir)) {
      for (const f of fs.readdirSync(dataDir)) {
        if (!/^short\d+\.json$/i.test(f)) continue;
        try {
          const sj = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
          for (const sc of sj.scenes || []) {
            if (sc && sc.insert) shortInsertStems.add(String(sc.insert).replace(/\.[^.]+$/, "").toLowerCase());
          }
        } catch {
          // ignore malformed json here (qa-series validates)
        }
      }
    }
    const insertsDir = path.join(projectDir, "assets", "inserts");
    if (fs.existsSync(insertsDir)) {
      for (const f of fs.readdirSync(insertsDir)) {
        const m = f.match(/^(.+)\.(jpg|jpeg|png|webp)$/i);
        if (!m) continue;
        const stem = m[1].toLowerCase();
        if (shortInsertStems.has(stem) || /^(sh\d+|s\d+_sc\d+)$/i.test(stem)) {
          fs.mkdirSync(path.join(stageDir, "assets", "inserts"), { recursive: true });
          fs.copyFileSync(path.join(insertsDir, f), path.join(stageDir, "assets", "inserts", f));
          copiedFiles++;
        }
      }
    }

    // 2. Copy data/partXX.json
    if (fs.existsSync(dataDir)) {
      fs.mkdirSync(path.join(stageDir, "data"), { recursive: true });
      for (const f of fs.readdirSync(dataDir)) {
        if (/\.json$/i.test(f)) {
          fs.copyFileSync(path.join(dataDir, f), path.join(stageDir, "data", f));
          copiedFiles++;
        }
      }
    }

    // 3. Copy assets/cutscenes/*.mp4 (for splice-cutscenes.mjs)
    let cutsceneCount = 0;
    const csDir = path.join(projectDir, "assets", "cutscenes");
    if (fs.existsSync(csDir)) {
      fs.mkdirSync(path.join(stageDir, "assets", "cutscenes"), { recursive: true });
      for (const f of fs.readdirSync(csDir)) {
        if (/\.(mp4|mov|webm)$/i.test(f)) {
          fs.copyFileSync(path.join(csDir, f), path.join(stageDir, "assets", "cutscenes", f));
          copiedFiles++;
          cutsceneCount++;
        }
      }
    }

    // 4. Copy local Thai font(s)
    const fontCandidates = [
      path.join(projectDir, "assets", "NotoSerifThai.ttf"),
      path.join(projectDir, "assets", "fonts", "NotoSerifThai.ttf")
    ];
    for (const fc of fontCandidates) {
      if (fs.existsSync(fc)) {
        fs.mkdirSync(path.join(stageDir, "assets"), { recursive: true });
        fs.copyFileSync(fc, path.join(stageDir, "assets", path.basename(fc)));
        copiedFiles++;
        break;
      }
    }

    // 5. Copy helper scripts needed on Colab (splice-cutscenes.mjs, mix-soundscape.mjs)
    fs.mkdirSync(path.join(stageDir, "scripts"), { recursive: true });
    for (const helper of ["splice-cutscenes.mjs", "mix-soundscape.mjs"]) {
      const src = resolveHelperScript(projectDir, helper);
      if (src) {
        fs.copyFileSync(src, path.join(stageDir, "scripts", helper));
        copiedFiles++;
      }
    }

    const manifest = {
      projectName,
      parts,
      shorts,
      fps: detectedFps,
      quality: opts.quality,
      workers: opts.workers,
      hasVideoCutscenes,
      cutsceneCount,
      packedFiles: copiedFiles + 1,
      createdAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(stageDir, "render_manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

    // 5b. Generate notebook + standalone RunPod render_worker.py (packed inside project.zip)
    const nb = buildNotebook(manifest);
    fs.writeFileSync(path.join(stageDir, "render_worker.py"), buildRunpodWorkerScript(manifest, nb), "utf8");
    copiedFiles++;

    // 6. Create Linux-safe project.zip (forward slashes)
    const zipPath = path.join(projectDir, "project.zip");
    createPosixZip(stageDir, zipPath);
    const zipMb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);

    // 7. Generate render_colab.ipynb
    const nbPath = path.join(projectDir, "render_colab.ipynb");
    fs.writeFileSync(nbPath, JSON.stringify(nb, null, 2) + "\n", "utf8");

    // 8. Auto-copy to Google Drive if mounted locally
    const driveMount = findGoogleDriveMount();
    let driveDest = null;
    if (driveMount) {
      driveDest = path.join(driveMount, "hf-render", projectName);
      fs.mkdirSync(driveDest, { recursive: true });
      fs.copyFileSync(zipPath, path.join(driveDest, "project.zip"));
      fs.copyFileSync(nbPath, path.join(driveDest, "render_colab.ipynb"));
    }

    console.log(`[pack-colab] Packed ${copiedFiles} file(s) -> ${zipPath} (${zipMb} MB)`);
    console.log(`[pack-colab] Notebook -> ${nbPath} (parts=${parts.length}, fps=${detectedFps}, quality=${opts.quality}, workers=${opts.workers}, cutscenes=${cutsceneCount})`);
    if (driveDest) {
      console.log(`[pack-colab] Copied to Google Drive -> ${driveDest}`);
    } else {
      console.log(`[pack-colab] No local Google Drive mount detected (C:\\ only); files saved in ${projectDir}`);
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
