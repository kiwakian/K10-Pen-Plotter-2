param([switch]$FetchDependencies)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$pack = Join-Path $root 'packaging'
$cache = Join-Path $pack 'cache'
if ($FetchDependencies) { & (Join-Path $pack 'Fetch-Dependencies.ps1') }
$sdkFile = Join-Path $cache 'webview2-sdk.nupkg'
$runtime = Join-Path $cache 'WebView2RuntimeX64.exe'
$lockFile = Join-Path $cache 'dependencies.lock.json'
foreach ($file in @($sdkFile,$runtime,$lockFile)) {
    if (-not (Test-Path -LiteralPath $file)) { throw 'Dependencies are missing. Run packaging\Fetch-Dependencies.ps1 while online.' }
}
$lock = Get-Content -LiteralPath $lockFile -Raw | ConvertFrom-Json
if ((Get-FileHash -LiteralPath $sdkFile -Algorithm SHA256).Hash -ne $lock.sdkSha256 -or
    (Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ne $lock.runtimeSha256 -or
    $lock.sdkSha256 -ne '56F7F4B8BF9AEE4B8EFEFBBDD4F67D5F74EBD1B100ED0806DA71BF76AF481AA9') {
    throw 'Dependency hash mismatch. Verify and refresh the dependency cache.'
}
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework 4.x C# compiler is required.' }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stage = Join-Path $cache ('build-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
$sdk = Join-Path $stage 'sdk'
[System.IO.Compression.ZipFile]::ExtractToDirectory($sdkFile, $sdk)
$icon = Join-Path $pack 'K10Plotter.ico'
if (-not (Test-Path -LiteralPath $icon)) { & (Join-Path $pack 'Create-Icon.ps1') }
$core = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $sdk 'lib\net462\Microsoft.Web.WebView2.WinForms.dll'
$hostExe = Join-Path $stage 'K10Plotter.exe'
$setupExe = Join-Path $stage 'SetupStub.exe'
$uninstallExe = Join-Path $stage 'Uninstall.exe'
$common = @('/nologo','/target:winexe','/platform:x64','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',("/win32icon:" + $icon))
& $compiler @common ("/reference:" + $core) ("/reference:" + $forms) ("/out:" + $hostExe) (Join-Path $pack 'DesktopHost.cs')
if ($LASTEXITCODE -ne 0) { throw 'Desktop host compilation failed.' }
$compression = @('/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll')
& $compiler @common @compression ("/out:" + $setupExe) (Join-Path $pack 'Setup.cs')
if ($LASTEXITCODE -ne 0) { throw 'Setup compilation failed.' }
& $compiler @common @compression '/define:UNINSTALL' ("/out:" + $uninstallExe) (Join-Path $pack 'Setup.cs')
if ($LASTEXITCODE -ne 0) { throw 'Uninstaller compilation failed.' }
$payload = @{
    'K10Plotter.exe' = $hostExe
    'Uninstall.exe' = $uninstallExe
    'K10Plotter.ico' = $icon
    'Microsoft.Web.WebView2.Core.dll' = $core
    'Microsoft.Web.WebView2.WinForms.dll' = $forms
    'WebView2Loader.dll' = (Join-Path $sdk 'build\native\x64\WebView2Loader.dll')
    'WebView2-LICENSE.txt' = (Join-Path $sdk 'LICENSE.txt')
    'WebView2-NOTICE.txt' = (Join-Path $sdk 'NOTICE.txt')
    'WebView2RuntimeX64.exe' = $runtime
}
foreach ($name in @('index.html','styles.css','core.js','svg.js','sample.js','trace.js','image-studio.js','app.js','Rosette.svg','README.md')) {
    $payload[$name] = Join-Path $root $name
}
$zipPath = Join-Path $stage 'payload.zip'
$stream = [System.IO.File]::Create($zipPath)
$zip = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create, $true)
try {
    foreach ($name in ($payload.Keys | Sort-Object)) {
        $level = if ($name -eq 'WebView2RuntimeX64.exe') { [System.IO.Compression.CompressionLevel]::NoCompression } else { [System.IO.Compression.CompressionLevel]::Optimal }
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $payload[$name], $name, $level) | Out-Null
    }
} finally { $zip.Dispose(); $stream.Dispose() }
$release = Join-Path $root 'release'
New-Item -ItemType Directory -Path $release -Force | Out-Null
$output = Join-Path $release 'K10Plotter-Setup-x64.exe'
[System.IO.File]::Copy($setupExe, $output, $true)
$dest = [System.IO.File]::Open($output, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write)
try {
    $input = [System.IO.File]::OpenRead($zipPath)
    try { $input.CopyTo($dest) } finally { $input.Dispose() }
    $writer = New-Object System.IO.BinaryWriter($dest, [System.Text.Encoding]::ASCII, $true)
    $writer.Write([int64](Get-Item -LiteralPath $zipPath).Length)
    $writer.Write([System.Text.Encoding]::ASCII.GetBytes('K10PKG01'))
    $writer.Dispose()
} finally { $dest.Dispose() }
Write-Host "Installer built at $output"
$resolvedStage = (Resolve-Path -LiteralPath $stage).Path
$resolvedCache = (Resolve-Path -LiteralPath $cache).Path
if ((Split-Path $resolvedStage -Parent) -ne $resolvedCache -or
    (Split-Path $resolvedStage -Leaf) -notmatch '^build-[0-9a-f]{32}$') {
    throw 'Unexpected staging directory. Cleanup skipped.'
}
Remove-Item -LiteralPath $resolvedStage -Recurse -Force
