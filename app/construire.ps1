# Fabrique « Overlay Twitch.exe » avec le compilateur déjà présent dans Windows.
# Lancer : powershell -ExecutionPolicy Bypass -File app\construire.ps1
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$v = '1.0.4402.50'; $sha = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$obj = "$PSScriptRoot\obj"; $wv = "$obj\webview2"; $out = "$PSScriptRoot\..\Overlay Twitch.exe"
if (-not (Test-Path "$wv\lib")) {
  New-Item -ItemType Directory -Force $obj | Out-Null
  Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$v/microsoft.web.webview2.$v.nupkg" -OutFile "$obj\webview2.zip" -UseBasicParsing
  if ((Get-FileHash "$obj\webview2.zip").Hash -ne $sha) { throw 'WebView2 : fichier inattendu' }
  Expand-Archive "$obj\webview2.zip" $wv -Force
}
$l = "$wv\lib\net462"; $w = "$env:WINDIR\System32\WinMetadata"; $n = "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL"
$win = @('ApplicationModel', 'Foundation', 'Media', 'Storage' | ForEach-Object { "/r:$w\Windows.$_.winmd" }) + @('System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime' | ForEach-Object { '/r:' + (Get-ChildItem "$n\$_" -Recurse -Filter "$_.dll")[0].FullName })
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$out" "/win32icon:$PSScriptRoot\icone.ico" "/win32manifest:$PSScriptRoot\app.manifest" `
  $win /r:System.Web.Extensions.dll /r:System.Security.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "/r:$l\Microsoft.Web.WebView2.Core.dll" "/r:$l\Microsoft.Web.WebView2.WinForms.dll" `
  "/res:$PSScriptRoot\..\index.html,index.html" "/res:$l\Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core.dll" "/res:$l\Microsoft.Web.WebView2.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll" `
  "/res:$wv\build\native\x64\WebView2Loader.dll,WebView2Loader.dll" "/res:$wv\LICENSE.txt,WebView2-licence.txt" "$PSScriptRoot\Serveur.cs" "$PSScriptRoot\Telephone.cs" "$PSScriptRoot\Distance.cs" "$PSScriptRoot\Musique.cs" "$PSScriptRoot\MiseAJour.cs" "$PSScriptRoot\Fenetre.cs"
if ($LASTEXITCODE) { throw 'Compilation ratée' }
Get-Item $out | Select-Object Name, Length
