# Fabrique le fichier .msix à envoyer au Microsoft Store, qui le signe lui-même.
# Les quatre valeurs sont dans l’Espace partenaires, page « Identité du produit ». Sans elles, le fichier sert seulement aux essais.
param([string]$Nom = 'Essai Overlay', [string]$Identite = 'Essai.Overlay', [string]$Editeur = 'CN=Essai', [string]$EditeurAffiche = 'Essai')
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
if ($Nom -notmatch '^[\p{L}\p{N} .-]+$') { throw 'Nom : lettres, chiffres, espaces, points et tirets seulement' } # il est écrit dans la page
$v = '10.0.28000.3231'; $sha = '8A4264AE5B6294FBE74718F954FE276A5EE88C0DF2B2483A6E5F53CE2BE963D0'
$obj = "$PSScriptRoot\obj"; $kit = "$obj\kit"; $p = "$obj\boutique"
& "$PSScriptRoot\construire.ps1"
if (-not (Test-Path "$kit\bin")) {
  Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.windows.sdk.buildtools/$v/microsoft.windows.sdk.buildtools.$v.nupkg" -OutFile "$obj\kit.zip" -UseBasicParsing
  if ((Get-FileHash "$obj\kit.zip").Hash -ne $sha) { throw 'Outils de Microsoft : fichier inattendu' }
  Expand-Archive "$obj\kit.zip" $kit -Force
}
$outils = "$kit\bin\10.0.28000.0\x64"
if (Test-Path $p) { Remove-Item $p -Recurse -Force }
New-Item -ItemType Directory -Force "$p\Images" | Out-Null
$exe = "$PSScriptRoot\..\Overlay Twitch.exe"
Copy-Item $exe "$p\Overlay.exe"

Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile((Resolve-Path "$PSScriptRoot\..\docs\logo.png"))
function Write-Logo($fichier, $cote, $taille) {
  $b = New-Object Drawing.Bitmap $cote, $cote; $g = [Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $m = ($cote - $taille) / 2; $g.DrawImage($logo, [Drawing.RectangleF]::new($m, $m, $taille, $taille)); $g.Dispose()
  $b.Save("$p\Images\$fichier.png", 'Png'); $b.Dispose()
}
foreach ($k in 1, 2) { $e = 100 * $k; Write-Logo "Store.scale-$e" (50 * $k) (50 * $k); Write-Logo "Tuile.scale-$e" (150 * $k) (100 * $k); Write-Logo "Icone.scale-$e" (44 * $k) (44 * $k) }
foreach ($t in 16, 24, 32, 48, 256) { Write-Logo "Icone.targetsize-$t" $t $t; Write-Logo "Icone.targetsize-${t}_altform-unplated" $t $t }
$logo.Dispose()

$version = ([Version](Get-Item $exe).VersionInfo.FileVersion).ToString(3) + '.0' # le Store garde le dernier chiffre pour lui
$xml = [IO.File]::ReadAllText("$PSScriptRoot\boutique.xml")
foreach ($c in @{ nom = $Nom; identite = $Identite; editeur = $Editeur; editeurAffiche = $EditeurAffiche; version = $version }.GetEnumerator()) { $xml = $xml.Replace("{$($c.Key)}", [Security.SecurityElement]::Escape($c.Value)) }
[IO.File]::WriteAllText("$p\AppxManifest.xml", $xml)
& "$outils\makepri.exe" createconfig /cf "$obj\pri.xml" /dq fr-FR /o | Out-Null; if ($LASTEXITCODE) { throw 'makepri : configuration ratée' }
$c = [xml](Get-Content "$obj\pri.xml"); $c.resources.RemoveChild($c.resources.SelectSingleNode('packaging')) | Out-Null; $c.Save("$obj\pri.xml") # sinon les grandes icônes partent dans un fichier à part
& "$outils\makepri.exe" new /pr $p /cf "$obj\pri.xml" /mn "$p\AppxManifest.xml" /of "$p\resources.pri" /o | Out-Null; if ($LASTEXITCODE) { throw 'makepri : images ratées' }
$msix = "$obj\$($Nom -replace ' ', '-')-$version.msix"
$dit = & "$outils\makeappx.exe" pack /d $p /p $msix /o; if ($LASTEXITCODE) { $dit; throw 'Fichier refusé par makeappx' }
Get-Item $msix | Select-Object FullName, Length | Format-List
