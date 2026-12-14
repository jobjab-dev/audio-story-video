# Sequential low-memory offline batch renderer (0 AI tokens!)
# Supports Option A (Pure SVG), Option C (Hybrid), and Option B v3 (HD-2D 60fps + FFmpeg Overlay Cutscene Splicing).
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 [-ProjectDir "."] [-StartPart 1] [-EndPart 11] [-Fps 0] [-SpliceCutscenes] [-Concat] [-OutName "full_story_16x9.mp4"] [-MasterAudio] [-Theme "T1"] [-BgmFile ""] [-AudioLib ""] [-RenderShorts] [-DryRun]
param(
  [string]$ProjectDir = "",
  [int]$StartPart = 1,
  [int]$EndPart = 11,
  [int]$Fps = 0,
  [switch]$SpliceCutscenes,
  [switch]$Concat,
  [string]$OutName = "full_story_16x9.mp4",
  [switch]$MasterAudio,
  [string]$Theme = "T1",
  [string]$BgmFile = "",
  [string]$AudioLib = "",
  [switch]$RenderShorts,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$pushedDir = $false
if ($ProjectDir) {
  if (-not (Test-Path $ProjectDir)) { throw "ProjectDir not found: $ProjectDir" }
  Push-Location $ProjectDir
  $pushedDir = $true
}
try {

# Portable ffmpeg detection (PATH or WinGet)
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  $ffDir = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter "ffmpeg.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty DirectoryName
  if ($ffDir) { $env:PATH = "$ffDir;$env:PATH" }
}
if (-not $DryRun -and -not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  throw "ffmpeg not found on PATH or in WinGet packages."
}

# Portable HyperFrames CLI detection (local, parent workspace, script workspace, global, npx)
$cwd = (Get-Location).Path
$parentDir = Split-Path -Parent $cwd
$scriptRootParent = Split-Path -Parent $PSScriptRoot
$localCli = Join-Path $cwd ".agents\skills\hyperframes\scripts\plugin-cli.mjs"
$parentCli = if ($parentDir) { Join-Path $parentDir ".agents\skills\hyperframes\scripts\plugin-cli.mjs" } else { "" }
$scriptWorkspaceCli = if ($scriptRootParent) { Join-Path $scriptRootParent ".agents\skills\hyperframes\scripts\plugin-cli.mjs" } else { "" }

$hfMode = "npx"
$hfCliPath = ""
if (Test-Path $localCli) {
  $hfMode = "node"
  $hfCliPath = $localCli
} elseif ($parentCli -and (Test-Path $parentCli)) {
  $hfMode = "node"
  $hfCliPath = $parentCli
} elseif ($scriptWorkspaceCli -and (Test-Path $scriptWorkspaceCli)) {
  $hfMode = "node"
  $hfCliPath = $scriptWorkspaceCli
} elseif (Get-Command hyperframes -ErrorAction SilentlyContinue) {
  $hfMode = "global"
}

function Resolve-PartFps {
  param([string]$ProjectDir, [int]$ExplicitFps)
  if ($ExplicitFps -gt 0) { return $ExplicitFps }
  $hfJson = Join-Path $ProjectDir "hyperframes.json"
  if (Test-Path $hfJson) {
    try {
      $parsed = Get-Content $hfJson -Raw | ConvertFrom-Json
      if ($parsed.fps) { return [int]$parsed.fps }
    } catch {}
  }
  return 0
}

function Resolve-PartDataJson {
  param([string]$PartId)
  $cands = @(
    (Join-Path $cwd "data\${PartId}.json"),
    (Join-Path $cwd "data\${PartId}_hd2d.json")
  )
  foreach ($c in $cands) {
    if (Test-Path $c) { return $c }
  }
  return ""
}

function Test-HasVideoCutscenes {
  param([string]$DataJsonPath)
  if (-not $DataJsonPath -or -not (Test-Path $DataJsonPath)) { return $false }
  try {
    $raw = Get-Content $DataJsonPath -Raw
    return ($raw -match '"videoCutscene"')
  } catch {
    return $false
  }
}

function Resolve-HelperScript {
  param([string]$FileName)
  $candidates = @(
    (Join-Path $PSScriptRoot $FileName),
    (Join-Path $cwd "scripts\$FileName"),
    (Join-Path $cwd ".agents\skills\audio-story-video\templates\$FileName")
  )
  if ($parentDir) {
    $candidates += (Join-Path $parentDir "scripts\$FileName")
    $candidates += (Join-Path $parentDir ".agents\skills\audio-story-video\templates\$FileName")
  }
  foreach ($c in $candidates) {
    if (Test-Path $c) { return $c }
  }
  return ""
}

function Invoke-HyperFramesRender {
  param(
    [string]$ProjectDir,
    [string]$OutputFile,
    [int]$TargetFps = 0
  )
  $fpsArgs = @()
  if ($TargetFps -gt 0) { $fpsArgs = @("--fps", "$TargetFps") }
  if ($DryRun) {
    Write-Host "[DRY-RUN] hyperframes render $ProjectDir -o $OutputFile $($fpsArgs -join ' ') --quality looks --low-memory-mode" -ForegroundColor DarkCyan
    return
  }
  if ($hfMode -eq "node") {
    & node $hfCliPath render $ProjectDir -o $OutputFile @fpsArgs --quality looks --low-memory-mode
  } elseif ($hfMode -eq "global") {
    & hyperframes render $ProjectDir -o $OutputFile @fpsArgs --quality looks --low-memory-mode
  } else {
    & npx hyperframes render $ProjectDir -o $OutputFile @fpsArgs --quality looks --low-memory-mode
  }
}

if (-not $DryRun) {
  New-Item -ItemType Directory -Force -Path "renders" | Out-Null
}

$spliceScript = Resolve-HelperScript -FileName "splice-cutscenes.mjs"

# 1. Sequential part rendering (+ automatic FFmpeg Cutscene Overlay Splicing when videoCutscene is present)
for ($i = $StartPart; $i -le $EndPart; $i++) {
  $p = ("part{0:D2}" -f $i)
  $out = "renders\${p}_16x9.mp4"
  if (-not $DryRun -and (Test-Path $out)) {
    Write-Host "[SKIP] $out already exists." -ForegroundColor Yellow
    continue
  }

  $projDir = if (Test-Path "build\${p}_hd2d") { "build\${p}_hd2d" } else { "build\$p" }
  $partFps = Resolve-PartFps -ProjectDir $projDir -ExplicitFps $Fps
  $dataJson = Resolve-PartDataJson -PartId $p
  $needsSplice = $SpliceCutscenes -or (Test-HasVideoCutscenes -DataJsonPath $dataJson)

  if ($needsSplice) {
    if (-not $spliceScript) {
      throw "splice-cutscenes.mjs not found in scripts\ or .agents\skills\audio-story-video\templates\."
    }
    $spliceFps = if ($partFps -gt 0) { $partFps } else { 60 }
    $baseOut = "renders\${p}_base.mp4"
    Write-Host "[RENDER-BASE] $projDir -> $baseOut (${spliceFps}fps, low-memory-mode)..." -ForegroundColor Cyan
    Invoke-HyperFramesRender -ProjectDir $projDir -OutputFile $baseOut -TargetFps $spliceFps
    if (-not $DryRun -and ($LASTEXITCODE -ne 0 -or -not (Test-Path $baseOut))) {
      throw "Base render failed for $p"
    }

    $spliceArgs = @($spliceScript, "--data", $dataJson, "--base", $baseOut, "--output", $out, "--fps", "$spliceFps")
    if ($DryRun) {
      Write-Host "[DRY-RUN] node $($spliceArgs -join ' ') --dry-run" -ForegroundColor DarkCyan
    } else {
      Write-Host "[SPLICE] Overlaying Flow cutscenes (zero audio drift) -> $out..." -ForegroundColor Cyan
      & node @spliceArgs
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $out)) {
        throw "Cutscene overlay splice failed for $p"
      }
      Remove-Item -Force $baseOut -ErrorAction SilentlyContinue
    }
  } else {
    Write-Host "[RENDER] $projDir -> $out (low-memory-mode)..." -ForegroundColor Cyan
    Invoke-HyperFramesRender -ProjectDir $projDir -OutputFile $out -TargetFps $partFps
    if (-not $DryRun -and ($LASTEXITCODE -ne 0 -or -not (Test-Path $out))) {
      throw "Render failed for $p"
    }
  }
}

# 2. Lossless concat with UTF-8 WITHOUT BOM concat_list.txt
$finalOut = ""
if ($Concat) {
  $finalOut = "renders\$OutName"
  if ($DryRun) {
    Write-Host "[DRY-RUN] ffmpeg -y -f concat -safe 0 -i renders\concat_list.txt -c copy $finalOut" -ForegroundColor DarkCyan
  } else {
    $listFile = Join-Path (Resolve-Path "renders").Path "concat_list.txt"
    $lines = New-Object System.Collections.Generic.List[string]
    for ($i = $StartPart; $i -le $EndPart; $i++) {
      $lines.Add(("file 'part{0:D2}_16x9.mp4'" -f $i))
    }
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($listFile, $lines.ToArray(), $utf8NoBom)

    Write-Host "[CONCAT] $listFile -> $finalOut..." -ForegroundColor Cyan
    ffmpeg -y -f concat -safe 0 -i $listFile -c copy $finalOut
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $finalOut)) {
      throw "FFmpeg concat failed for $finalOut"
    }
    Write-Host "[DONE] Full video -> $finalOut" -ForegroundColor Green
  }
}

# 3. Optional broadcast audio mastering (-14 LUFS + real-file soundscape)
if ($MasterAudio) {
  $mixScript = Resolve-HelperScript -FileName "mix-soundscape.mjs"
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
  if (-not $DryRun -and -not (Test-Path $targetIn)) {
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

  if ($DryRun) {
    Write-Host "[DRY-RUN] node $($mixArgs -join ' ')" -ForegroundColor DarkCyan
  } else {
    Write-Host "[MASTER] $targetIn -> $masteredOut (Theme=$Theme)..." -ForegroundColor Cyan
    & node @mixArgs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $masteredOut)) {
      throw "Audio mastering failed for $targetIn"
    }
    Write-Host "[DONE] Mastered video -> $masteredOut" -ForegroundColor Green
  }
}

# 4. Optional native 9:16 Shorts rendering (NEVER lazy FFmpeg center-crop!)
if ($RenderShorts) {
  $shortsScript = Resolve-HelperScript -FileName "render-shorts.ps1"
  if (-not $shortsScript) {
    throw "render-shorts.ps1 not found in scripts\ or .agents\skills\audio-story-video\templates\."
  }

  if ($DryRun) {
    Write-Host "[DRY-RUN] powershell -ExecutionPolicy Bypass -File $shortsScript" -ForegroundColor DarkCyan
  } else {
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
}

if ($DryRun) {
  Write-Host "[DRY-RUN] All render checks completed with 0 errors." -ForegroundColor Green
}
} finally {
  if ($pushedDir) { Pop-Location }
}
