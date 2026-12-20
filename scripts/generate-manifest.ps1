# Yerel veya CI build çıktılarından SHA-256 doğrulamalı version.json manifesti üretir.
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/generate-manifest.ps1 -Repo "owner/repo" -Notes "Yama notu"

param(
    [string]$Version = "",
    [string]$Repo = "taskhostw/CrabDL",
    [string]$Notes = "Hata düzeltmeleri ve iyileştirmeler.",
    [switch]$Mandatory,
    [string]$OutFile = "updates/version.json"
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Version)) {
    $Version = (Get-Content "package.json" -Raw | ConvertFrom-Json).version
}

$bundleRoot = "src-tauri/target/release/bundle"
$winInstaller = $null
if (Test-Path $bundleRoot) {
    # Öncelik modern Türkçe/İngilizce NSIS setup (.exe), yoksa MSI (.msi)
    $winInstaller = Get-ChildItem -Path $bundleRoot -Recurse -Filter "*-setup.exe" | Select-Object -First 1
    if ($null -eq $winInstaller) {
        $winInstaller = Get-ChildItem -Path $bundleRoot -Recurse -Include *.exe,*.msi | Select-Object -First 1
    }
}

$winHash = "REPLACE_WITH_SHA256_OF_INSTALLER"
$winFileName = "CrabDL_${Version}_x64-setup.exe"

if ($null -ne $winInstaller) {
    $winHash = (Get-FileHash -Path $winInstaller.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $winFileName = $winInstaller.Name
    Write-Host "Bulunan kurulum paketi: $($winInstaller.FullName)" -ForegroundColor Cyan
    Write-Host "SHA-256               : $winHash" -ForegroundColor Cyan
} else {
    Write-Warning "Bundle bulunamadı ($bundleRoot). Şablon SHA-256 ile manifest oluşturuluyor."
}

$winUrl = "https://github.com/$Repo/releases/download/v$Version/$winFileName"

$manifest = [ordered]@{
    version      = $Version
    pub_date     = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    notes        = $Notes
    mandatory    = [bool]$Mandatory
    sha256       = $winHash
    download_url = $winUrl
    platforms    = [ordered]@{
        "windows-x86_64" = [ordered]@{
            url    = $winUrl
            sha256 = $winHash
        }
    }
}

$outDir = Split-Path -Parent $OutFile
if (-not [string]::IsNullOrWhiteSpace($outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

$manifest | ConvertTo-Json -Depth 5 | Set-Content -Path $OutFile -Encoding UTF8
Write-Host "Güncelleme manifesti üretildi: $OutFile (v$Version)" -ForegroundColor Green
