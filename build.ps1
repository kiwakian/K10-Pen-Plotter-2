$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$output = Join-Path $source 'dist'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
}
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework C# compiler was not found.' }
New-Item -ItemType Directory -Path $output -Force | Out-Null
foreach ($file in @('index.html','styles.css','core.js','svg.js','sample.js','trace.js','image-studio.js','app.js','Rosette.svg','README.md')) {
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination $output -Force
}
& $compiler /nologo /target:winexe /reference:System.Windows.Forms.dll ("/out:" + (Join-Path $output 'K10Plotter.exe')) (Join-Path $source 'launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
Write-Host "Built $output\K10Plotter.exe"
