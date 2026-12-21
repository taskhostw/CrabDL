<#
.SYNOPSIS
  CrabDL Rapor Worker (crabdl-reports) gizli anahtarlarini guvenli bicimde Cloudflare'e yukler
  ve Telegram Bot webhook + komut menusunu tek adimda kaydeder.
.PARAMETER SetupTelegramOnly
  Mevcut GITHUB_TOKEN / TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID / REPORT_ENC_PRIVATE_KEY anahtarlarina
  dokunmadan yalnizca yeni ADMIN_TOKEN ve TELEGRAM_WEBHOOK_SECRET uretir, yukler ve Telegram webhook + / komutlarini kaydeder.
#>
param(
  [switch]$SetupTelegramOnly
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$WorkerName = "crabdl-reports"
$WorkerOrigin = "https://crabdl-reports.crabdl-edge.workers.dev"

function Read-SecretPlain([string]$Prompt) {
  $sec = Read-Host -Prompt $Prompt -AsSecureString
  if (-not $sec -or $sec.Length -eq 0) { return "" }
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try {
    return [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
  } finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

function New-RandomHex([int]$ByteCount = 32) {
  $bytes = New-Object byte[] $ByteCount
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

function Upload-SecretsBulk([hashtable]$SecretMap) {
  if ($SecretMap.Count -eq 0) { return }
  $tmpFile = Join-Path ([System.IO.Path]::GetTempPath()) ("crabdl-secrets-" + (New-RandomHex 8) + ".json")
  try {
    $json = $SecretMap | ConvertTo-Json -Compress
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tmpFile, $json, $utf8NoBom)
    Write-Host ("Gizli anahtarlar tek seferde yukleniyor (" + ($SecretMap.Keys -join ", ") + ")...") -ForegroundColor Cyan
    npx --yes wrangler secret bulk $tmpFile --name $WorkerName
    if ($LASTEXITCODE -ne 0) {
      throw "Worker secret bulk yuklemesi basarisiz oldu."
    }
  } finally {
    if (Test-Path $tmpFile) {
      Remove-Item -LiteralPath $tmpFile -Force -ErrorAction SilentlyContinue
    }
  }
}

Write-Host "=== CrabDL Rapor Backend Gizli Anahtar Kurulumu ===" -ForegroundColor Green

$secrets = @{}

if (-not $SetupTelegramOnly) {
  Write-Host "Bos birakilan alanlar mevcut degerini korur." -ForegroundColor DarkGray
  Write-Host ""
  $ghToken = Read-SecretPlain "1) GitHub Fine-Grained PAT (taskhostw/CrabDL-reports Issues: Read & Write) [bos = atla]"
  $tgToken = Read-SecretPlain "2) Telegram Bot Token (@BotFather) [bos = atla]"
  $tgChatId = (Read-Host "3) Telegram Chat ID (sadece kendi sohbet/grup kimliginiz) [bos = atla]").Trim()

  if ($ghToken) { $secrets["GITHUB_TOKEN"] = $ghToken }
  if ($tgToken) { $secrets["TELEGRAM_BOT_TOKEN"] = $tgToken }
  if ($tgChatId) { $secrets["TELEGRAM_CHAT_ID"] = $tgChatId }
}

$adminToken = New-RandomHex 32
$webhookSecret = New-RandomHex 32
$secrets["ADMIN_TOKEN"] = $adminToken
$secrets["TELEGRAM_WEBHOOK_SECRET"] = $webhookSecret

Upload-SecretsBulk $secrets

Write-Host ""
Write-Host "Cloudflare kenar dagitiminin oturmasini bekliyor (4 sn)..." -ForegroundColor DarkGray
Start-Sleep -Seconds 4

$headers = @{ Authorization = "Bearer $adminToken" }
$adminStats = $null
for ($attempt = 1; $attempt -le 5; $attempt++) {
  try {
    $adminStats = Invoke-RestMethod -Method Get -Uri "$WorkerOrigin/v1/admin/stats" -Headers $headers
    break
  } catch {
    if ($attempt -eq 5) { throw }
    Write-Host "Kenar yayilimi bekleniyor ($attempt/5)..." -ForegroundColor DarkGray
    Start-Sleep -Seconds 3
  }
}

if ($adminStats.integrations.telegram -eq $true) {
  Write-Host "Telegram webhook ve / komut menusu kaydediliyor..." -ForegroundColor Cyan
  $setupResp = Invoke-RestMethod -Method Post -Uri "$WorkerOrigin/v1/admin/telegram/setup" -Headers $headers
  Write-Host ("Telegram hazir: " + ($setupResp | ConvertTo-Json -Compress)) -ForegroundColor Green
} else {
  Write-Host "Telegram anahtarlari tanimli degil, webhook kaydi atlandi." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Entegrasyon durumu (yetkili denetim):" -ForegroundColor Cyan
$adminStats.integrations | ConvertTo-Json -Depth 5
Write-Host ""
Write-Host "Kurulum tamamlandi. Yeni ADMIN_TOKEN yalnizca bu oturumda uretildi (kasa/not uygulamaniza saklayin):" -ForegroundColor Yellow
Write-Host "ADMIN_TOKEN=$adminToken"
