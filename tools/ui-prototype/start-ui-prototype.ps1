param(
    [ValidateRange(1, 65535)][int]$Port = 32170,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

$rootDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $rootDir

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
    throw 'Для Continuum UI 2.0 Prototype потрібен Node.js 22.12 або новіший.'
}

$env:Path = "$(Split-Path -Parent $runtime);$env:Path"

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

$chosenPort = $null
for ($candidate = $Port; $candidate -le [Math]::Min(65535, $Port + 20); $candidate++) {
    if (Test-LocalPortAvailable $candidate) {
        $chosenPort = $candidate
        break
    }
}
if (-not $chosenPort) {
    throw "Немає вільного локального порту в діапазоні $Port–$($Port + 20)."
}

$url = "http://127.0.0.1:$chosenPort/"
Write-Host "Запуск Continuum UI 2.0 Prototype на $url"
Write-Host "Для відкриття Component Gallery натисніть Ctrl+Shift+G або кнопку у Demo Scenario Controller."

$viteBin = Join-Path $rootDir 'node_modules\vite\bin\vite.js'
$configPath = Join-Path $rootDir 'tools\ui-prototype\vite.config.ts'
$server = Start-Process -FilePath $runtime -ArgumentList @("`"$viteBin`"", '--config', "`"$configPath`"", '--host', '127.0.0.1', '--port', "$chosenPort", '--strictPort') -WorkingDirectory $rootDir -NoNewWindow -PassThru

try {
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $ready = $false
    while (!$server.HasExited -and $deadline.Elapsed.TotalSeconds -lt 25) {
        if (!(Test-LocalPortAvailable $chosenPort)) {
            $ready = $true
            break
        }
        Start-Sleep -Milliseconds 150
    }
    if ($ready -and !$NoBrowser) {
        try {
            Start-Process -FilePath $url
        } catch {
        }
    }
    $server.WaitForExit()
    exit $server.ExitCode
} finally {
    if ($server -and !$server.HasExited) {
        Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
    }
}
