param(
    [switch]$Rebuild,
    [ValidateRange(1, 65535)][int]$Port = 32149,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$rootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $rootDir

$defaultPort = 32149
$lastPort = [Math]::Min(65535, $Port + 15)
$uiIndex = Join-Path $rootDir 'dist\test-center\ui\index.html'
$entry = Join-Path $rootDir 'dist\test-center\entry.cjs'
$worker = Join-Path $rootDir 'dist\test-center\benchmark-worker.cjs'
$buildMarker = Join-Path $rootDir 'dist\test-center\build-id.txt'
$sourcePaths = @(
    (Join-Path $rootDir 'tools\test-center\server'),
    (Join-Path $rootDir 'tools\test-center\shared'),
    (Join-Path $rootDir 'tools\test-center\ui'),
    (Join-Path $rootDir 'src'),
    (Join-Path $rootDir 'tools\test-center\build.mjs'),
    (Join-Path $rootDir 'tools\test-center\vite.config.ts'),
    (Join-Path $rootDir 'package-lock.json')
)
$oldestBuild = @($entry, $worker, $uiIndex, $buildMarker) | ForEach-Object {
    if (Test-Path -LiteralPath $_ -PathType Leaf) { (Get-Item -LiteralPath $_).LastWriteTimeUtc } else { [DateTime]::MinValue }
} | Sort-Object | Select-Object -First 1
$buildIsStale = $null -ne (Get-ChildItem -LiteralPath $sourcePaths -File -Recurse |
    Where-Object { $_.LastWriteTimeUtc -gt $oldestBuild } | Select-Object -First 1)
function Get-LauncherFile([int]$CandidatePort) {
    $identity = [Text.Encoding]::UTF8.GetBytes($rootDir.ToLowerInvariant() + '|' + $CandidatePort)
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $name = [BitConverter]::ToString($hash.ComputeHash($identity)).Replace('-', '').ToLowerInvariant()
        return (Join-Path $env:TEMP "Continuum-TestCenter-$name.key")
    } finally {
        $hash.Dispose()
    }
}

function Open-TestCenterUrl([string]$Url) {
    if (!$NoBrowser) {
        try {
            Start-Process -FilePath $Url
            return
        } catch {
        }
    }
    Write-Host "URL запуску: $Url"
}

function Test-LocalPortAvailable([int]$CandidatePort) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $CandidatePort)
    try {
        $listener.ExclusiveAddressUse = $true
        $listener.Start()
        return $true
    } catch [Net.Sockets.SocketException] {
        return $false
    } finally {
        $listener.Stop()
    }
}

function Open-RunningTestCenter([int]$CandidatePort, [string]$LauncherFile, [string]$ExpectedBuild) {
    $baseUrl = "http://127.0.0.1:$CandidatePort/"
    try {
        $response = Invoke-WebRequest -Uri $baseUrl -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0
        if ($response.Content -notmatch '<title>Continuum Test Center</title>' -or
            ($response.Headers['X-Continuum-Test-Center-Build'] -join ',') -ne $ExpectedBuild) {
            return $false
        }
        $token = [IO.File]::ReadAllText($LauncherFile)
        if ($token -notmatch '\A[0-9a-f]{64}\z') { return $false }
        $access = Invoke-RestMethod -Uri ($baseUrl + 'api/launcher/open') -Method Post -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0 -Headers @{ 'x-test-center-launcher' = $token }
        if ($access.key -notmatch '\A[0-9a-f]{64}\z') { return $false }
    } catch {
        return $false
    }

    Write-Host "Continuum Test Center уже працює на порту $CandidatePort."
    Open-TestCenterUrl ($baseUrl + '#' + $access.key)
    return $true
}

function Resolve-NodeRuntime([string]$Executable) {
    $ErrorActionPreference = 'Continue'
    $resolved = & $Executable -p 'const [major, minor] = process.versions.node.split(String.fromCharCode(46)).map(Number); major > 22 || (major === 22 && minor >= 12) ? process.execPath : undefined' 2>$null
    if ($LASTEXITCODE -eq 0 -and $resolved -and (Test-Path -LiteralPath $resolved -PathType Leaf)) {
        return $resolved
    }
}

$nvmRoot = if ($env:NVM_HOME) { $env:NVM_HOME } else { Join-Path $env:LOCALAPPDATA 'Author Software\nvm' }
$installations = Join-Path $nvmRoot 'installs'
$candidates = @(
    if (Test-Path -LiteralPath $installations) {
        Get-ChildItem -LiteralPath $installations -Directory |
            Where-Object Name -Match '^v\d+\.\d+\.\d+$' |
            Sort-Object { [version]$_.Name.TrimStart('v') } -Descending |
            ForEach-Object { Join-Path $_.FullName 'node.exe' } |
            Where-Object { Test-Path -LiteralPath $_ -PathType Leaf }
    }
    Get-Command node.exe -All -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
)
$runtime = $null
foreach ($candidate in $candidates) {
    $runtime = Resolve-NodeRuntime $candidate
    if ($runtime) { break }
}
if (!$runtime) {
    throw 'Для Continuum Test Center потрібен Node.js 22.12 або новіший.'
}

$env:Path = "$(Split-Path -Parent $runtime);$env:Path"

if ($Rebuild -or $buildIsStale) {
    Write-Host 'Збирання Continuum Test Center...'
    & npm.cmd run test-center:build
    if ($LASTEXITCODE -ne 0) {
        throw 'Не вдалося зібрати Continuum Test Center.'
    }
}

$expectedBuild = [IO.File]::ReadAllText($buildMarker).Trim()
if ($expectedBuild -notmatch '\A[0-9a-f-]{36}\z') {
    throw 'Некоректний ідентифікатор збірки Test Center. Перезберіть Test Center.'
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
$env:CONTINUUM_TEST_CENTER_LINK = $linkFile
$baseDataDir = if ($env:CONTINUUM_TEST_CENTER_DATA_DIR) { $env:CONTINUUM_TEST_CENTER_DATA_DIR } else {
    Join-Path $rootDir '.cache\test-center'
}

$server = $null
try {
    foreach ($candidatePort in $Port..$lastPort) {
        $launcherFile = Get-LauncherFile $candidatePort
        if (!(Test-LocalPortAvailable $candidatePort)) {
            if (Open-RunningTestCenter $candidatePort $launcherFile $expectedBuild) { exit 0 }
            continue
        }

        $env:CONTINUUM_TEST_CENTER_PORT = [string]$candidatePort
        $env:CONTINUUM_TEST_CENTER_LAUNCHER_FILE = $launcherFile
        $env:CONTINUUM_TEST_CENTER_DATA_DIR = if ($candidatePort -eq $defaultPort) { $baseDataDir } else {
            Join-Path (Join-Path $baseDataDir 'ports') ([string]$candidatePort)
        }
        $server = Start-Process -FilePath $runtime -ArgumentList ('"' + $entry + '"') -WorkingDirectory $rootDir -WindowStyle Hidden -PassThru -RedirectStandardError $errLog
        $deadline = [Diagnostics.Stopwatch]::StartNew()
        while (!(Test-Path -LiteralPath $linkFile) -and !$server.HasExited -and $deadline.Elapsed.TotalSeconds -lt 20) {
            Start-Sleep -Milliseconds 100
        }
        if (!(Test-Path $linkFile)) {
            if ($server.HasExited) { $server.WaitForExit() }
            $startupError = Get-Content $errLog -Raw -ErrorAction SilentlyContinue
            if ($server.HasExited -and $startupError -match 'EADDRINUSE') {
                if (Open-RunningTestCenter $candidatePort $launcherFile $expectedBuild) { exit 0 }
                continue
            }
            if ($startupError) { Write-Host $startupError }
            if ($server.HasExited) {
                throw "Сервер Continuum Test Center завершився з кодом $($server.ExitCode). Node.js: $runtime"
            }
            throw "Сервер Continuum Test Center не повідомив про готовність за 20 с. Node.js: $runtime"
        }
        $launchUrl = [IO.File]::ReadAllText($linkFile).Trim()
        Remove-Item -LiteralPath $linkFile -ErrorAction SilentlyContinue
        Write-Host "Continuum Test Center працює на 127.0.0.1:$candidatePort. Закрийте це вікно для зупинки сервера."
        Open-TestCenterUrl $launchUrl
        $server.WaitForExit()
        exit $server.ExitCode
    }
    throw "Для Test Center немає вільного порту в діапазоні $Port–$lastPort. Спробуйте інший початковий порт з параметром -Port."
} finally {
    if ($server -and !$server.HasExited) {
        Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
    }
    Remove-Item -LiteralPath $linkFile,$errLog -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $startupDir -Force -ErrorAction SilentlyContinue
}
