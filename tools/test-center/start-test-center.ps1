param(
    [switch]$Rebuild,
    [int]$Port = 32149,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$rootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $rootDir

$node = Get-Command node.exe -ErrorAction SilentlyContinue
$runtime = if ($node) { $node.Source }
if ($runtime) {
    $version = & $runtime --version 2>$null
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(2[2-9]|[3-9][0-9])\.') { $runtime = $null }
}
if (!$runtime) {
    $installations = Join-Path $env:LOCALAPPDATA 'Author Software\nvm\installs'
    if (Test-Path $installations) {
        $runtime = Get-ChildItem -LiteralPath $installations -Directory |
            Where-Object { $_.Name -match '^v(2[2-9]|[3-9][0-9])\.' } |
            Sort-Object { [version]$_.Name.TrimStart('v') } -Descending |
            ForEach-Object { Join-Path $_.FullName 'node.exe' } |
            Where-Object { Test-Path $_ } |
            Select-Object -First 1
    }
}
if (!$runtime) {
    throw 'Для Continuum Test Center потрібен Node.js 22.12 або новіший.'
}

$env:Path = "$(Split-Path -Parent $runtime);$env:Path"

$entry = Join-Path $rootDir 'dist\test-center\entry.cjs'
$uiIndex = Join-Path $rootDir 'dist\test-center\ui\index.html'
if ($Rebuild -or !(Test-Path $entry) -or !(Test-Path $uiIndex)) {
    Write-Host 'Збирання Continuum Test Center...'
    & npm.cmd run test-center:build
    if ($LASTEXITCODE -ne 0) {
        throw 'Не вдалося зібрати Continuum Test Center.'
    }
}

$browserCache = Join-Path $rootDir '.cache\playwright'
if (Test-Path $browserCache) {
    $env:PLAYWRIGHT_BROWSERS_PATH = $browserCache
}

$startupDir = Join-Path $env:TEMP ('continuum-test-center-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force $startupDir | Out-Null
$linkFile = Join-Path $startupDir 'open.txt'
$errLog = Join-Path $startupDir 'server.log'

$env:CONTINUUM_ROOT_DIR = $rootDir
$env:CONTINUUM_TEST_CENTER_PORT = [string]$Port
$env:CONTINUUM_TEST_CENTER_LINK = $linkFile

$server = Start-Process -FilePath $runtime -ArgumentList ('"' + $entry + '"') -WorkingDirectory $rootDir -WindowStyle Hidden -PassThru -RedirectStandardError $errLog
try {
    for ($attempt = 0; $attempt -lt 80 -and !$server.HasExited -and !(Test-Path $linkFile); $attempt++) {
        Start-Sleep -Milliseconds 100
    }
    if (!(Test-Path $linkFile)) {
        Get-Content $errLog -ErrorAction SilentlyContinue
        throw 'Не вдалося запустити локальний сервер Continuum Test Center.'
    }
    $launchUrl = [IO.File]::ReadAllText($linkFile).Trim()
    Remove-Item -LiteralPath $linkFile -ErrorAction SilentlyContinue
    Write-Host "Continuum Test Center працює на 127.0.0.1:$Port. Закрийте це вікно для зупинки сервера."
    if (!$NoBrowser) {
        Start-Process -FilePath $launchUrl
    } else {
        Write-Host "URL запуску: $launchUrl"
    }
    $server.WaitForExit()
    exit $server.ExitCode
} finally {
    if ($server -and !$server.HasExited) {
        Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $startupDir -Recurse -Force -ErrorAction SilentlyContinue
}
