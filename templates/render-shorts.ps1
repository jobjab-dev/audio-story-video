# Sequential low-memory offline batch renderer for native 1080x1920 (9:16) HyperFrames Shorts (0 AI tokens!)
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts\render-shorts.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\render-shorts.ps1 -Shorts short01,short02 -Force -MasterAudio
param(
  [string[]]$Shorts = @("short01", "short02", "short03"),
  [switch]$Force,
  [switch]$MasterAudio
)

$ErrorActionPreference = "Stop"

# Auto-detect ffmpeg (PATH or WinGet package install)
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  $wingetRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
  if (Test-Path $wingetRoot) {
    $ffDir = Get-ChildItem -Path $wingetRoot -Recurse -Filter "ffmpeg.exe" -ErrorAction SilentlyContinue |
      Select-Object -First 1 -ExpandProperty DirectoryName
    if ($ffDir) {
      $env:PATH = "$ffDir;$env:PATH"
    }
  }
}

# Auto-detect HyperFrames CLI: local -> parent workspace -> global hyperframes -> npx
$cwd = (Get-Location).Path
$parentDir = Split-Path -Path $cwd -Parent
$grandParentDir = if ($parentDir) { Split-Path -Path $parentDir -Parent } else { $null }

$cliCandidates = @(
  (Join-Path $cwd ".agents\skills\hyperframes\scripts\plugin-cli.mjs")
)
if ($parentDir) {
  $cliCandidates += (Join-Path $parentDir ".agents\skills\hyperframes\scripts\plugin-cli.mjs")
}
if ($grandParentDir) {
  $cliCandidates += (Join-Path $grandParentDir ".agents\skills\hyperframes\scripts\plugin-cli.mjs")
}

$cliMode = "npx"
$cliPath = $null
foreach ($candidate in $cliCandidates) {
  if ($candidate -and (Test-Path $candidate)) {
    $cliMode = "node-script"
    $cliPath = $candidate
    break
  }
}
if ($cliMode -eq "npx" -and (Get-Command hyperframes -ErrorAction SilentlyContinue)) {
  $cliMode = "global"
}

$mixScript = Join-Path $cwd "scripts\mix-soundscape.mjs"
$hasMixScript = Test-Path $mixScript

New-Item -ItemType Directory -Force -Path "renders" | Out-Null

foreach ($s in $Shorts) {
  if ([string]::IsNullOrWhiteSpace($s)) { continue }

  $srcDir = Join-Path "build" $s
  if (-not (Test-Path $srcDir)) {
    Write-Host "[WARN] $srcDir not found; skipping $s." -ForegroundColor Yellow
    continue
  }

  $out = "renders\${s}_9x16.mp4"
  if ((Test-Path $out) -and (-not $Force)) {
    Write-Host "[SKIP] $out already exists (use -Force to re-render)." -ForegroundColor Yellow
  } else {
    Write-Host "[RENDER] $srcDir -> $out (low-memory-mode, mode=$cliMode)..." -ForegroundColor Cyan
    if ($cliMode -eq "node-script") {
      & node $cliPath render $srcDir -o $out --quality looks --low-memory-mode
    } elseif ($cliMode -eq "global") {
      & hyperframes render $srcDir -o $out --quality looks --low-memory-mode
    } else {
      & npx hyperframes render $srcDir -o $out --quality looks --low-memory-mode
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $out)) {
      throw "Render failed for $s (exit code $LASTEXITCODE)"
    }
    Write-Host "[OK] Rendered $out" -ForegroundColor Green
  }

  if ($MasterAudio) {
    if ($hasMixScript) {
      $tmpOut = "renders\${s}_9x16.master.tmp.mp4"
      Write-Host "[MASTER] Running -14 LUFS voice mastering on $out..." -ForegroundColor Cyan
      & node $mixScript --input $out --output $tmpOut
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmpOut)) {
        if (Test-Path $tmpOut) { Remove-Item -Force $tmpOut }
        throw "Audio mastering failed for $s (exit code $LASTEXITCODE)"
      }
      Move-Item -Force -Path $tmpOut -Destination $out
      Write-Host "[OK] Mastered $out (-14 LUFS)" -ForegroundColor Green
    } else {
      Write-Host "[WARN] -MasterAudio set, but scripts\mix-soundscape.mjs not found; skipping mastering." -ForegroundColor Yellow
    }
  }
}

Write-Host "[DONE] Shorts rendering batch finished." -ForegroundColor Green
