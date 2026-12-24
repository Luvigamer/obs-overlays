# Lance la détection de musique pour serveur.mjs (l’exe n’en a pas besoin).
$ErrorActionPreference = 'Stop'
$w = "$env:WINDIR\System32\WinMetadata"; $n = "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL"
$p = New-Object CodeDom.Compiler.CompilerParameters; $p.GenerateInMemory = $true
# Add-Type refuse les .winmd : on appelle le compilateur directement
@('System.dll', 'System.Core.dll', 'System.Web.Extensions.dll') + @('Foundation', 'Media', 'Storage' | ForEach-Object { "$w\Windows.$_.winmd" }) +
  @('System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime' | ForEach-Object { (Get-ChildItem "$n\$_" -Recurse -Filter "$_.dll")[0].FullName }) |
  ForEach-Object { [void]$p.ReferencedAssemblies.Add($_) }
$r = (New-Object Microsoft.CSharp.CSharpCodeProvider).CompileAssemblyFromSource($p, [IO.File]::ReadAllText("$PSScriptRoot\Musique.cs"))
if ($r.Errors.HasErrors) { throw ($r.Errors | Out-String) }
$r.CompiledAssembly.GetType('Musique').GetMethod('Console').Invoke($null, $null)
