param([string]$Executable = (Join-Path (Split-Path -Parent $PSScriptRoot) 'node_modules\electron\dist\electron.exe'))
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$run = Join-Path $root ('.cache\electron-probe-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force $run | Out-Null
$env:CONTINUUM_PROBE_DIR = $run
$env:ELECTRON_ENABLE_LOGGING = '1'
$env:CHROME_LOG_FILE = Join-Path $run 'chromium.log'
$env:TEMP = $run
$env:TMP = $run
$profile = Join-Path $run 'profile'
$probe = Join-Path $PSScriptRoot 'electron-probe.cjs'
$version = (Get-Item -LiteralPath $Executable).VersionInfo.ProductVersion
$process = Start-Process -FilePath $Executable -ArgumentList @('"' + $probe + '"', '"--user-data-dir=' + $profile + '"','--enable-logging=stderr','--v=1') -WorkingDirectory $run -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $run 'stdout.log') -RedirectStandardError (Join-Path $run 'stderr.log')
if (!$process.WaitForExit(12000)) {
    Stop-Process -Id $process.Id -ErrorAction SilentlyContinue
    $exitCode = 'timeout'
} else {
    $exitCode = '0x{0:X8}' -f [int]$process.ExitCode
}
[pscustomobject]@{Version=$version; Exit=$exitCode; MainMarker=(Test-Path (Join-Path $run 'stages.jsonl')); Logs=$run}
Get-ChildItem -LiteralPath $run -File | Select-Object Name,Length
if (Test-Path (Join-Path $run 'stages.jsonl')) { Get-Content (Join-Path $run 'stages.jsonl') }
try {
    Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000,1001;StartTime=(Get-Date).AddHours(-1)} -MaxEvents 200 |
        Where-Object Message -Match '\b(?:electron|Continuum|chrome|chrome-headless-shell)\.exe\b' |
        Select-Object -First 15 TimeCreated,Id,Message |
        ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $run 'windows-events.json') -Encoding utf8
} catch {
    $_.Exception.Message | Set-Content -LiteralPath (Join-Path $run 'windows-events-status.txt') -Encoding utf8
}

