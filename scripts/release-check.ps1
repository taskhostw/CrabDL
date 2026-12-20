# Pre-Release & Patch Verification Gate
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/release-check.ps1

$ErrorActionPreference = "Stop"

Write-Host "=== [1/5] TypeScript Tip Kontrolü ===" -ForegroundColor Cyan
npm run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [2/5] Frontend Birim Testleri (Vitest) ===" -ForegroundColor Cyan
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [3/5] Frontend Production Build (Vite) ===" -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [4/5] Rust Backend Birim Testleri (Cargo Test) ===" -ForegroundColor Cyan
cargo test --manifest-path src-tauri/Cargo.toml
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [5/5] Sürüm Tutarlılığı & Gömülü Binary Kontrolü ===" -ForegroundColor Cyan
$pkgVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tauriVersion = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$extVersion = (Get-Content browser-extension/manifest.json -Raw | ConvertFrom-Json).version
$cargoMatch = Select-String -Path src-tauri/Cargo.toml -Pattern '^version\s*=\s*"([^"]+)"' | Select-Object -First 1
$cargoVersion = $cargoMatch.Matches[0].Groups[1].Value

Write-Host "package.json    : $pkgVersion"
Write-Host "tauri.conf.json : $tauriVersion"
Write-Host "Cargo.toml      : $cargoVersion"
Write-Host "extension       : $extVersion"

if (($pkgVersion -ne $tauriVersion) -or ($pkgVersion -ne $cargoVersion) -or ($pkgVersion -ne $extVersion)) {
    Write-Error "Sürüm uyumsuzluğu! package.json, tauri.conf.json, Cargo.toml ve browser-extension/manifest.json aynı sürümü taşımalıdır."
    exit 1
}

$ytdlpBin = "src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe"
$ffmpegBin = "src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe"
if (-not (Test-Path $ytdlpBin)) { Write-Warning "Gömülü yt-dlp bulunamadı: $ytdlpBin" }
if (-not (Test-Path $ffmpegBin)) { Write-Warning "Gömülü ffmpeg bulunamadı: $ffmpegBin" }

Write-Host "`nTÜM KONTROLLER BAŞARIYLA GEÇTİ (v$pkgVersion)!" -ForegroundColor Green
