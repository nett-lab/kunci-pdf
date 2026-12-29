<#
.SYNOPSIS
  Siapkan paket rilis KunciPDF (naikkan versi, build .exe + NSIS installer, hitung SHA-256).
.EXAMPLE
  .\scripts\prepare-release.ps1 -Version "1.0.1"
#>
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^\d+\.\d+\.\d+$')]
  [string]$Version
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "[1/4] Memperbarui versi ke $Version di package.json, Cargo.toml, dan tauri.conf.json..." -ForegroundColor Cyan

# Update package.json
$pkgPath = Join-Path $root "package.json"
$pkg = Get-Content $pkgPath -Raw
$pkg = [regex]::Replace($pkg, '("version"\s*:\s*")\d+\.\d+\.\d+(")', "`${1}$Version`${2}", 1)
Set-Content -Path $pkgPath -Value $pkg -NoNewline -Encoding UTF8

# Update src-tauri/tauri.conf.json
$confPath = Join-Path $root "src-tauri\tauri.conf.json"
$conf = Get-Content $confPath -Raw
$conf = [regex]::Replace($conf, '("version"\s*:\s*")\d+\.\d+\.\d+(")', "`${1}$Version`${2}", 1)
Set-Content -Path $confPath -Value $conf -NoNewline -Encoding UTF8

# Update src-tauri/Cargo.toml
$cargoPath = Join-Path $root "src-tauri\Cargo.toml"
$cargo = Get-Content $cargoPath -Raw
$cargo = [regex]::Replace($cargo, '(?m)^(version\s*=\s*")\d+\.\d+\.\d+(")', "`${1}$Version`${2}", 1)
Set-Content -Path $cargoPath -Value $cargo -NoNewline -Encoding UTF8

Write-Host "[2/4] Membangun binary produksi Windows (.exe & NSIS installer)..." -ForegroundColor Cyan
npm run tauri build
if ($LASTEXITCODE -ne 0) {
  throw "Build Tauri gagal."
}

Write-Host "[3/4] Menyalin artefak ke release-artifacts\v$Version dan menghitung SHA-256..." -ForegroundColor Cyan
$outDir = Join-Path $root "release-artifacts\v$Version"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$exeSrc = Join-Path $root "src-tauri\target\release\kuncipdf.exe"
$setupSrc = Get-ChildItem (Join-Path $root "src-tauri\target\release\bundle\nsis\*-setup.exe") | Select-Object -First 1

Copy-Item $exeSrc (Join-Path $outDir "kuncipdf.exe") -Force
if ($setupSrc) {
  Copy-Item $setupSrc.FullName (Join-Path $outDir $setupSrc.Name) -Force
}

$hashLines = @()
foreach ($file in Get-ChildItem $outDir -File -Filter "*.exe") {
  $h = (Get-FileHash -Path $file.FullName -Algorithm SHA256).Hash.ToLower()
  $hashLines += "$h  $($file.Name)"
}
$checksumPath = Join-Path $outDir "checksums.sha256"
$hashLines | Set-Content -Path $checksumPath -Encoding ASCII

Write-Host ""
Write-Host "[4/4] Rilis v$Version SIAP DIPUBLIKASIKAN!" -ForegroundColor Green
Write-Host "Folder artefak : $outDir"
Write-Host "Isi checksums.sha256:"
Get-Content $checksumPath | ForEach-Object { Write-Host "  $_" }
Write-Host ""
Write-Host "Langkah publikasi agar semua pengguna mendapat Popup Update otomatis:" -ForegroundColor Yellow
Write-Host "  Opsi A (Otomatis via GitHub Actions):"
Write-Host "    git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json"
Write-Host "    git commit -m `"release: v$Version`""
Write-Host "    git tag v$Version"
Write-Host "    git push origin main --tags"
Write-Host ""
Write-Host "  Opsi B (Manual di web GitHub Releases):"
Write-Host "    1. Buka https://github.com/nett-lab/kunci-pdf/releases/new"
Write-Host "    2. Tag: v$Version, Judul: KunciPDF v$Version, tulis catatan perubahan."
Write-Host "    3. Unggah 3 file dari $outDir (kuncipdf.exe, *-setup.exe, checksums.sha256)."
Write-Host "    4. Klik Publish release."
