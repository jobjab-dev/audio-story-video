# Sequential low-memory offline batch renderer (0 AI tokens!)
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 [-StartPart 1] [-EndPart 11] [-Concat] [-OutName "full_story_16x9.mp4"] [-MasterAudio] [-Theme "T1"] [-BgmFile ""] [-AudioLib ""] [-RenderShorts]
param(
  [int]$StartPart = 1,
  [int]$EndPart = 11,
  [switch]$Concat,
  [string]$OutName = "full_story_16x9.mp4",
  [switch]$MasterAudio,
  [string]$Theme = "T1",
  [string]$BgmFile = "",
  [string]$AudioLib = "",
  [switch]$RenderShorts
)

$ErrorActionPreference = "Stop"

# Portable ffmpeg detection (PATH or WinGet)
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  $ffDir = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter "ffmpeg.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty DirectoryName
  if ($ffDir) { $env:PATH = "$ffDir;$env:PATH" }
}
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  throw "ffmpeg not found on PATH or in WinGet packages."
}

# Portable HyperFrames CLI detection (local, parent workspace, global, npx)
$cwd = (Get-Location).Path
$parentDir = Split-Path -Parent $cwd
$localCli = Join-Path $cwd ".agents\skills\hyperframes\scripts\plugin-cli.mjs"
$parentCli = if ($parentDir) { Join-Path $parentDir ".agents\skills\hyperframes\scripts\plugin-cli.mjs" } else { "" }

$hfMode = "npx"
$hfCliPath = ""
if (Test-Path $localCli) {
  $hfMode = "node"
  $hfCliPath = $localCli
} elseif ($parentCli -and (Test-Path $parentCli)) {
  $hfMode = "node"
  $hfCliPath = $parentCli
} elseif (Get-Command hyperframes -ErrorAction SilentlyContinue) {
  $hfMode = "global"
}

function Invoke-HyperFramesRender {
  param(
    [string]$ProjectDir,
    [string]$OutputFile
  )
  if ($hfMode -eq "node") {
    node $hfCliPath render $ProjectDir -o $OutputFile --quality looks --low-memory-mode
  } elseif ($hfMode -eq "global") {
    hyperframes render $ProjectDir -o $OutputFile --quality looks --low-memory-mode
  } else {
    npx hyperframes render $ProjectDir -o $OutputFile --quality looks --low-memory-mode
  }
}

function Resolve-MixScript {
  $candidates = @(
    (Join-Path $cwd "scripts\mix-soundscape.mjs"),
    (Join-Path $cwd ".agents\skills\audio-story-video\templates\mix-soundscape.mjs")
  )
  if ($parentDir) {
    $candidates += (Join-Path $parentDir ".agents\skills\audio-story-video\templates\mix-soundscape.mjs")
  }
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return ""
}

New-Item -ItemType Directory -Force -Path "renders" | Out-Null

# 1. Sequential part rendering
for ($i = $StartPart; $i -le $EndPart; $i++) {
  $p = ("part{0:D2}" -f $i)
  $out = "renders\${p}_16x9.mp4"
  if (Test-Path $out) {
    Write-Host "[SKIP] $out already exists." -ForegroundColor Yellow
    continue
  }
  Write-Host "[RENDER] build\$p -> $out (low-memory-mode)..." -ForegroundColor Cyan
  Invoke-HyperFramesRender -ProjectDir "build\$p" -OutputFile $out
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $out)) {
    throw "Render failed for $p"
  }
}

# 2. Lossless concat with UTF-8 WITHOUT BOM concat_list.txt
$finalOut = ""
if ($Concat) {
  $listFile = Join-Path (Resolve-Path "renders").Path "concat_list.txt"
  $lines = New-Object System.Collections.Generic.List[string]
  for ($i = $StartPart; $i -le $EndPart; $i++) {
    $lines.Add(("file 'part{0:D2}_16x9.mp4'" -f $i))
  }
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($listFile, $lines.ToArray(), $utf8NoBom)

  $finalOut = "renders\$OutName"
  Write-Host "[CONCAT] $listFile -> $finalOut..." -ForegroundColor Cyan
  ffmpeg -y -f concat -safe 0 -i $listFile -c copy $finalOut
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $finalOut)) {
    throw "FFmpeg concat failed for $finalOut"
  }
  Write-Host "[DONE] Full video -> $finalOut" -ForegroundColor Green
}

# 3. Optional broadcast audio mastering (-14 LUFS + real-file soundscape)
if ($MasterAudio) {
  $mixScript = Resolve-MixScript
  if (-not $mixScript) {
    throw "mix-soundscape.mjs not found in scripts\ or .agents\skills\audio-story-video\templates\."
  }

  $resolvedAudioLib = $AudioLib
  if (-not $resolvedAudioLib) {
    $localLib = Join-Path $cwd "assets\audio-library"
    $parentLib = if ($parentDir) { Join-Path $parentDir "assets\audio-library" } else { "" }
    if (Test-Path $localLib) {
      $resolvedAudioLib = $localLib
    } elseif ($parentLib -and (Test-Path $parentLib)) {
      $resolvedAudioLib = $parentLib
    } else {
      $resolvedAudioLib = "..\assets\audio-library"
    }
  }

  $targetIn = if ($finalOut -and (Test-Path $finalOut)) { $finalOut } else { "renders\$OutName" }
  if (-not (Test-Path $targetIn)) {
    throw "Cannot run -MasterAudio: input video not found at $targetIn (pass -Concat first or ensure $targetIn exists)."
  }

  $baseName = [System.IO.Path]::GetFileNameWithoutExtension($targetIn)
  $ext = [System.IO.Path]::GetExtension($targetIn)
  $masteredOut = Join-Path (Split-Path -Parent $targetIn) "${baseName}_mastered${ext}"

  $mixArgs = @(
    $mixScript,
    "--input", $targetIn,
    "--output", $masteredOut,
    "--data-dir", "data",
    "--audio-lib", $resolvedAudioLib,
    "--theme", $Theme
  )
  if ($BgmFile) {
    $mixArgs += @("--bgm", $BgmFile)
  }

  Write-Host "[MASTER] $targetIn -> $masteredOut (Theme=$Theme)..." -ForegroundColor Cyan
  & node @mixArgs
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $masteredOut)) {
    throw "Audio mastering failed for $targetIn"
  }
  Write-Host "[DONE] Mastered video -> $masteredOut" -ForegroundColor Green
}

# 4. Optional native 9:16 Shorts rendering (NEVER lazy FFmpeg center-crop!)
if ($RenderShorts) {
  $shortsScriptCandidates = @(
    (Join-Path $cwd "scripts\render-shorts.ps1"),
    (Join-Path $cwd ".agents\skills\audio-story-video\templates\render-shorts.ps1")
  )
  if ($parentDir) {
    $shortsScriptCandidates += (Join-Path $parentDir ".agents\skills\audio-story-video\templates\render-shorts.ps1")
  }
  $shortsScript = ""
  foreach ($c in $shortsScriptCandidates) {
    if (Test-Path $c) { $shortsScript = $c; break }
  }
  if (-not $shortsScript) {
    throw "render-shorts.ps1 not found in scripts\ or .agents\skills\audio-story-video\templates\."
  }

  Write-Host "[SHORTS] Invoking native Shorts renderer: $shortsScript" -ForegroundColor Cyan
  if ($MasterAudio) {
    & powershell -ExecutionPolicy Bypass -File $shortsScript -MasterAudio
  } else {
    & powershell -ExecutionPolicy Bypass -File $shortsScript
  }
  if ($LASTEXITCODE -ne 0) {
    throw "Native Shorts rendering failed (exit code $LASTEXITCODE)."
  }
}
