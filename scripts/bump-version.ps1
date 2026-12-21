# SemVer Sürüm Yükseltici: package.json, tauri.conf.json, Cargo.toml, eklenti manifesti ve arayüz etiketlerini eşzamanlı günceller.
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/bump-version.ps1 -Version 0.3.1
# Not: Windows PowerShell 5.1 Get-Content/Set-Content ile UTF-8 dosyaları bozar (Türkçe karakterler, BOM).
#      Bu yüzden tüm okuma/yazma işlemleri BOM'suz UTF-8 olarak .NET üzerinden yapılır.

param(
    [Parameter(Mandatory = $true)]
    [string]$Version
)

$ErrorActionPreference = "Stop"

if ($Version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') {
    Write-Error "Geçersiz SemVer sürümü: '$Version'. Örnek: 0.3.1"
    exit 1
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Update-FileText {
    param(
        [string]$Path,
        [string]$Pattern,
        [string]$Replacement,
        [string]$Options = "None"
    )
    if (-not (Test-Path $Path)) { return }
    $full = (Resolve-Path $Path).Path
    $raw = [System.IO.File]::ReadAllText($full, $utf8NoBom)
    $regex = New-Object System.Text.RegularExpressions.Regex($Pattern, [System.Text.RegularExpressions.RegexOptions]$Options)
    $updated = $regex.Replace($raw, $Replacement)
    [System.IO.File]::WriteAllText($full, $updated, $utf8NoBom)
}

$jsonPattern = '("version"\s*:\s*")[^"]+(")'
$jsonReplacement = "`${1}$Version`${2}"

# 1-2, 4. package.json, tauri.conf.json, eklenti manifesti: yalnızca ilk "version" alanı
foreach ($jsonPath in @("package.json", "src-tauri/tauri.conf.json", "browser-extension/manifest.json")) {
    if (-not (Test-Path $jsonPath)) { continue }
    $full = (Resolve-Path $jsonPath).Path
    $raw = [System.IO.File]::ReadAllText($full, $utf8NoBom)
    $regex = New-Object System.Text.RegularExpressions.Regex($jsonPattern)
    $updated = $regex.Replace($raw, $jsonReplacement, 1)
    [System.IO.File]::WriteAllText($full, $updated, $utf8NoBom)
}

# 3. src-tauri/Cargo.toml: yalnızca [package] içindeki ilk version satırı
$cargoFull = (Resolve-Path "src-tauri/Cargo.toml").Path
$cargoRaw = [System.IO.File]::ReadAllText($cargoFull, $utf8NoBom)
$cargoRegex = New-Object System.Text.RegularExpressions.Regex('(?m)^(version\s*=\s*")[^"]+(")')
$cargoUpdated = $cargoRegex.Replace($cargoRaw, "`${1}$Version`${2}", 1)
[System.IO.File]::WriteAllText($cargoFull, $cargoUpdated, $utf8NoBom)

# 5. Ayarlar > Hakkında satırı
Update-FileText -Path "src/components/settings/SettingsPanel.tsx" `
    -Pattern 'CrabDL v\d+\.\d+\.\d+' `
    -Replacement "CrabDL v$Version"

# 6. Kenar çubuğu, açılış ekranı ve Hata Bildirimi ekranındaki sürüm etiketleri
Update-FileText -Path "src/components/layout/Sidebar.tsx" `
    -Pattern '(?m)^(\s+)v\d+\.\d+\.\d+\s*$' `
    -Replacement "`${1}v$Version"
Update-FileText -Path "src/components/common/SplashScreen.tsx" `
    -Pattern '(?m)^(\s+)v\d+\.\d+\.\d+\s*$' `
    -Replacement "`${1}v$Version"
Update-FileText -Path "src/components/bugreport/BugReportView.tsx" `
    -Pattern '<span>v\d+\.\d+\.\d+</span>' `
    -Replacement "<span>v$Version</span>"

Write-Host "Tüm manifest dosyaları v$Version sürümüne senkronize edildi." -ForegroundColor Green
