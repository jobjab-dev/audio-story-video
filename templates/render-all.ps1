# Sequential low-memory offline batch renderer (0 AI tokens!)
# Usage: powershell -ExecutionPolicy Bypass -File scripts\render-all.ps1 [-StartPart 1] [-EndPart 11] [-Concat] [-OutName "full_story_16x9.mp4"]
param(
  [int]$StartPart = 1,
  [int]$EndPart = 11,
  [switch]$Concat,
  [string]$OutName = "full_story_16x9.mp4"
)

$ErrorActionPreference = "Stop"
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  $ffDir = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter "ffmpeg.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty DirectoryName
  if ($ffDir) { $env:PATH = "$ffDir;$env:PATH" }
}

$localCli = Join-Path (Get-Location) ".agents\skills\hyperframes\scripts\plugin-cli.mjs"
$useLocalCli = Test-Path $localCli
New-Item -ItemType Directory -Force -Path "renders" | Out-Null

for ($i = $StartPart; $i -le $EndPart; $i++) {
  $p = ("part{0:D2}" -f $i)
  $out = "renders\${p}_16x9.mp4"
  if (Test-Path $out) {
    Write-Host "[SKIP] $out already exists." -ForegroundColor Yellow
    continue
  }
  Write-Host "[RENDER] build\$p -> $out (low-memory-mode)..." -ForegroundColor Cyan
  if ($useLocalCli) {
    node $localCli render "build\$p" -o $out --quality looks --low-memory-mode
  } else {
    npx hyperframes render "build\$p" -o $out --quality looks --low-memory-mode
  }
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $out)) { throw "Render failed for $p" }
}

if ($Concat) {
  $listFile = "renders\concat_list.txt"
  $lines = for ($i = $StartPart; $i -le $EndPart; $i++) { "file 'part{0:D2}_16x9.mp4'" -f $i }
  Set-Content -Path $listFile -Value $lines -Encoding ASCII
  $finalOut = "renders\$OutName"
  ffmpeg -y -f concat -safe 0 -i $listFile -c copy $finalOut
  Write-Host "[DONE] Full video -> $finalOut" -ForegroundColor Green
}
