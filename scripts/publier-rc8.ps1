# Run only AFTER RC7 has been installed and validated on Ubuntu.
param([switch]$UbuntuRC7Verifie)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Exe([string]$name, [string[]]$arguments) {
    & $name @arguments
    if ($LASTEXITCODE -ne 0) { throw "$name a echoue (code $LASTEXITCODE)" }
}
if (-not $UbuntuRC7Verifie) { throw 'Refus : ajouter -UbuntuRC7Verifie apres les essais reels de RC7 sur Ubuntu.' }
if ((git remote get-url origin).Trim() -ne 'https://github.com/franckydevs/Mon-Planning.git') { throw 'Mauvais depot.' }
if ((git branch --show-current).Trim() -ne 'develop/rc7-ubuntu-auto-update') { throw 'Mauvaise branche.' }
if ((Get-Content package.json -Raw | ConvertFrom-Json).version -ne '1.0.0-rc.7') { throw 'La version de depart doit etre RC7.' }
if (git status --porcelain) { throw 'Il reste des modifications non commitees.' }
try {
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/franckydevs/Mon-Planning/releases/tags/v1.0.0-rc.7' -Headers @{ 'User-Agent' = 'MonPlanning-RC8-check' }
} catch { throw 'Publication GitHub RC7 indisponible : ne pas lancer RC8.' }
if (-not $release.prerelease -or $release.assets.Count -lt 2) { throw 'La RC7 GitHub n est pas complete.' }
Exe npm @('version','1.0.0-rc.8','--no-git-tag-version')
Exe npm @('test')
Exe npm @('run','test:desktop')
Exe node @('--test','scripts/pwa-offline.check.mjs')
Exe npm @('run','build')
Exe node @('scripts/check-production.mjs')
Exe npm @('audit','--audit-level=high')
Exe git @('add','package.json','package-lock.json')
Exe git @('diff','--cached','--check')
Exe git @('commit','-m','test: preparer la validation automatique Ubuntu RC7 vers RC8')
Exe git @('tag','v1.0.0-rc.8')
Exe git @('push','origin','develop/rc7-ubuntu-auto-update')
Exe git @('push','origin','v1.0.0-rc.8')
Write-Host 'SUCCES : RC8 transmise au workflow GitHub Releases (preversion).' -ForegroundColor Green
Write-Host 'Une fois le workflow vert, ouvrir RC7 sur Ubuntu, laisser telecharger, fermer et rouvrir ; verifier RC8 et les donnees.'
