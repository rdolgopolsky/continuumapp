param([switch]$Web)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$cache = Join-Path $PSScriptRoot '.cache'
$packaged = Test-Path (Join-Path $PSScriptRoot 'Continuum.exe')
if (!$env:CONTINUUM_DATA_DIR -and !$packaged) { $env:CONTINUUM_DATA_DIR = Join-Path $PSScriptRoot 'continuum-local' }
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
if ($runtime) {
    $env:CONTINUUM_NODE = $runtime
    $env:Path = "$(Split-Path -Parent $runtime);$env:Path"
}
$browserCache = Join-Path $cache 'playwright'
if (Test-Path $browserCache) { $env:PLAYWRIGHT_BROWSERS_PATH = $browserCache }
elseif (Test-Path (Join-Path $PSScriptRoot 'chromium')) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PSScriptRoot 'chromium' }

function Test-Ollama([int]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        if (!$client.ConnectAsync('127.0.0.1', $Port).Wait(250) -or !$client.Connected) { return $false }
    } catch { return $false } finally { $client.Dispose() }
    try { $null = Invoke-RestMethod "http://127.0.0.1:$Port/api/version" -TimeoutSec 2; return $true }
    catch { return $false }
}

function Start-Web {
    if (!$runtime) { throw 'Для вебрежиму потрібен Node.js 22.12 або новіший.' }
    $entry = if ($packaged) { Join-Path $PSScriptRoot 'resources\app\dist\web.cjs' } else { Join-Path $PSScriptRoot 'dist\web.cjs' }
    if (!(Test-Path $entry)) { throw 'Спочатку зберіть проєкт. Див. README.md.' }
    $startup = Join-Path $env:TEMP ('continuum-web-' + [guid]::NewGuid())
    New-Item -ItemType Directory -Force $startup | Out-Null
    $env:CONTINUUM_WEB_LINK = Join-Path $startup 'open.txt'
    $server = Start-Process -FilePath $runtime -ArgumentList ('"' + $entry + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $startup 'server.log')
    try {
        for ($attempt = 0; $attempt -lt 50 -and !$server.HasExited -and !(Test-Path $env:CONTINUUM_WEB_LINK); $attempt++) {
            Start-Sleep -Milliseconds 100
        }
        if (!(Test-Path $env:CONTINUUM_WEB_LINK)) {
            Get-Content (Join-Path $startup 'server.log') -ErrorAction SilentlyContinue
            throw 'Не вдалося запустити локальний сервер Continuum.'
        }
        $link = [IO.File]::ReadAllText($env:CONTINUUM_WEB_LINK)
        Remove-Item -LiteralPath $env:CONTINUUM_WEB_LINK
        Write-Host 'Continuum працює на 127.0.0.1:32147. Закрийте це вікно для завершення.'
        Start-Process -FilePath $link
        $server.WaitForExit()
        return $server.ExitCode
    } finally {
        if (!$server.HasExited) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
    }
}

$ollama = Get-Command ollama.exe -ErrorAction SilentlyContinue
$processes = @()
try {
    $env:OLLAMA_NO_CLOUD = 'true'
    $env:OLLAMA_NOPRUNE = 'true'
    if ($ollama -and !(Test-Ollama 11434)) {
        $env:OLLAMA_HOST = '127.0.0.1:11434'
        $processes += Start-Process -FilePath $ollama.Source -ArgumentList 'serve' -WindowStyle Hidden -PassThru
    }
    $embeddingCache = Join-Path $cache 'embeddings'
    if ($ollama -and (Test-Path (Join-Path $embeddingCache 'manifests'))) {
        if (!(Test-Ollama 11735)) {
            $env:OLLAMA_HOST = '127.0.0.1:11735'
            $env:OLLAMA_MODELS = $embeddingCache
            $processes += Start-Process -FilePath $ollama.Source -ArgumentList 'serve' -WindowStyle Hidden -PassThru
        }
        $env:CONTINUUM_EMBED_SERVER = '1'
    }
    if ($Web) { exit (Start-Web) }
    if ($packaged) {
        $binary = Join-Path $PSScriptRoot 'Continuum.exe'
        $app = Start-Process -FilePath $binary -WorkingDirectory $PSScriptRoot -WindowStyle Normal -PassThru
    } else {
        $binary = Join-Path $PSScriptRoot 'node_modules\electron\dist\electron.exe'
        if (!(Test-Path $binary) -or !(Test-Path 'dist\main.cjs')) { throw 'Спочатку встановіть залежності та зберіть проєкт. Див. README.md.' }
        $app = Start-Process -FilePath $binary -ArgumentList '.' -WorkingDirectory $PSScriptRoot -WindowStyle Normal -PassThru
    }
    $app.WaitForExit()
    if ($app.ExitCode -eq -2147483645) {
        Write-Warning 'Electron завершився з 0x80000003. Запускаю вебрежим.'
        exit (Start-Web)
    }
    exit $app.ExitCode
} finally {
    foreach ($process in $processes) {
        if (!$process.HasExited) { Stop-Process -Id $process.Id -ErrorAction SilentlyContinue }
    }
}
