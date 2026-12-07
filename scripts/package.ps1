$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$release = Join-Path $PWD 'release'
$stageRoot = Join-Path $PWD ('.cache\pack-' + [guid]::NewGuid())
$stage = Join-Path $stageRoot 'Continuum-win-x64'
$destination = Join-Path $release 'Continuum-win-x64.zip'
$electron = Join-Path $PWD 'node_modules\electron\dist'
$browser = Join-Path $PWD '.cache\playwright'
if (!(Test-Path (Join-Path $electron 'electron.exe')) -or !(Test-Path 'dist\main.cjs')) { throw 'Потрібна готова збірка Electron.' }
New-Item -ItemType Directory -Force $stage | Out-Null
$application = Join-Path $stage 'resources\app'
$modules = Join-Path $application 'node_modules'
New-Item -ItemType Directory -Force $modules | Out-Null
Get-ChildItem -LiteralPath $electron | Where-Object Name -ne 'resources' | ForEach-Object {
    $target = if ($_.Name -eq 'electron.exe') { 'Continuum.exe' } else { $_.Name }
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $stage $target) -Recurse -Force
}
Copy-Item node_modules\electron\dist\resources\default_app.asar (Join-Path $stage 'resources') -ErrorAction SilentlyContinue
Copy-Item dist (Join-Path $application 'dist') -Recurse -Force
if (Test-Path 'skills') { Copy-Item skills (Join-Path $application 'skills') -Recurse -Force }
Copy-Item node_modules\playwright,node_modules\playwright-core -Destination $modules -Recurse -Force
$ptySource = Join-Path $PWD 'node_modules\node-pty'
$ptyTarget = Join-Path $modules 'node-pty'
if (!(Test-Path -LiteralPath (Join-Path $ptySource 'prebuilds\win32-x64\conpty.node'))) { throw 'Відсутній node-pty для Windows x64.' }
New-Item -ItemType Directory -Force (Join-Path $ptyTarget 'prebuilds') | Out-Null
Copy-Item -LiteralPath (Join-Path $ptySource 'lib'),(Join-Path $ptySource 'package.json') -Destination $ptyTarget -Recurse -Force
Copy-Item -LiteralPath (Join-Path $ptySource 'prebuilds\win32-x64') -Destination (Join-Path $ptyTarget 'prebuilds') -Recurse -Force
[IO.File]::WriteAllText((Join-Path $application 'package.json'),'{"name":"continuum","version":"0.1.0","main":"dist/main.cjs"}')
if (Test-Path $browser) {
    $browserTarget = Join-Path $stage 'chromium'
    New-Item -ItemType Directory -Force $browserTarget | Out-Null
    Get-ChildItem -LiteralPath $browser -Directory | Where-Object Name -Match '^chromium-[0-9]+$' | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $browserTarget -Recurse -Force
    }
}
Copy-Item start-continuum.ps1,start-continuum.cmd,start-continuum.vbs,continuum.ico,README.md,PROJECT_STATUS.md -Destination $stage -Force
tar.exe -a -cf $destination -C $stageRoot 'Continuum-win-x64'
if ($LASTEXITCODE -ne 0) { throw 'Архівування завершилося помилкою.' }
Get-FileHash -LiteralPath $destination -Algorithm SHA256

