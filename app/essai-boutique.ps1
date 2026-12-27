# Installe et lance la version du Store fabriquée par boutique.ps1. Le mode développeur de Windows doit être activé (GitHub l’active sur sa machine).
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$url = 'http://localhost:17171'
function Get-Page { (Invoke-WebRequest "$url/" -UseBasicParsing).Content }
function Send-Json($chemin, $json) { Invoke-WebRequest "$url$chemin" -Method Post -Body $json -ContentType 'application/json' -Headers @{ Origin = $url } -UseBasicParsing | Out-Null }

function Wait-Titre($titre) {
  for ($i = 0; ; $i++) { try { $page = Get-Page; break } catch { if ($i -ge 60) { throw }; Start-Sleep 1 } }
  if (-not $page.Contains("<title>$titre</title>")) { throw "Mauvais nom, attendu : $titre" }
}

# L’exe seul garde son nom et marche sans le Store
$seul = Start-Process "$PSScriptRoot\..\Overlay Twitch.exe" -PassThru
Wait-Titre 'Overlay Twitch'; Stop-Process $seul; $seul.WaitForExit()

Add-AppxPackage -Register "$PSScriptRoot\obj\boutique\AppxManifest.xml"
$a = Get-AppxPackage 'Essai.Overlay'; Start-Process "shell:AppsFolder\$($a.PackageFamilyName)!App"
Wait-Titre 'Essai Overlay'
foreach ($on in 'true', 'false') {
  Send-Json '/demarrage' "{`"on`":$on}"
  if (-not (Get-Page).Contains("`"auto`":$on")) { throw "Lancer avec Windows : $on n’a pas marché" }
}
Send-Json '/reglages' '{"essai":1}'
$d = "$env:LOCALAPPDATA\Packages\$($a.PackageFamilyName)\LocalState"
if (-not (Test-Path "$d\reglages.json")) { throw 'Réglages absents du dossier prévu' }
for ($i = 0; -not (Test-Path "$d\Navigateur\EBWebView\Default"); $i++) { if ($i -ge 60) { throw 'La fenêtre reste vide' }; Start-Sleep 1 }
'Exe seul : lancé. Version du Store : installée, lancée, réglages et démarrage vérifiés'
