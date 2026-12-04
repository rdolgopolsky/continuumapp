param([switch]$BrowserOnly)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$installed = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs'
$directory = if (Test-Path $installed) { Get-ChildItem -LiteralPath $installed -Directory | Where-Object Name -Match '^v(2[2-9]|[3-9][0-9])\.' | Sort-Object { [version]$_.Name.TrimStart('v') } -Descending | Select-Object -First 1 }
if ($directory) { $env:Path = $directory.FullName + ';' + $env:Path }
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD '.cache\playwright'
$env:CONTINUUM_EMBED_SERVER='1'
$env:CONTINUUM_LIVE_TESTS='1'
$env:CONTINUUM_WINDOWS_BROWSER_TESTS='1'
if ($env:CONTINUUM_NODE) {
    $env:Path = (Split-Path -Parent $env:CONTINUUM_NODE) + ';' + $env:Path
}
$env:Path = (Join-Path $PWD 'node_modules\.bin') + ';' + $env:Path
npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($BrowserOnly) {
    npm.cmd run test:e2e -- browser.spec.ts browser-agent-live.spec.ts desktop.spec.ts
    exit $LASTEXITCODE
}
npm.cmd test -- --no-file-parallelism
$unit = $LASTEXITCODE
npm.cmd run test:e2e
$e2e = $LASTEXITCODE
Write-Output "UNIT_EXIT=$unit E2E_EXIT=$e2e"
if ($unit -or $e2e) { exit 1 }

