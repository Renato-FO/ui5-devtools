# Builds the extension and packs dist/ into landing/ui5-debugger.zip for the download page.
# Uses Windows' bsdtar (forward-slash entry names); Compress-Archive and .NET ZipFile on
# Windows PowerShell write backslash paths, which break extraction on macOS/Linux.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

npm run build
if ($LASTEXITCODE -ne 0) { throw 'build failed' }

$zip = Join-Path $root 'landing\ui5-debugger.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
$items = Get-ChildItem (Join-Path $root 'dist') | ForEach-Object { $_.Name }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C (Join-Path $root 'dist') @items
if ($LASTEXITCODE -ne 0) { throw 'zip failed' }

$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
$kb = [math]::Round((Get-Item $zip).Length / 1KB)
$json = @{ version = $version; size = "$kb KB"; file = 'ui5-debugger.zip' } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText((Join-Path $root 'landing\version.json'), $json)

Write-Host "Packed v$version ($kb KB) -> landing/ui5-debugger.zip"
