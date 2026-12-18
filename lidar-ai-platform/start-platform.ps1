param(
    [switch]$OpenBrowser,
    [switch]$Watch
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$LogsDir = Join-Path $RootDir "data\logs"
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

# Resolve exact executables so Windows logon works even before user PATH refreshes
$PythonExe = "C:\Users\Lenovo\AppData\Local\Programs\Python\Python314\python.exe"
if (-not (Test-Path $PythonExe)) {
    $PythonExe = (Get-Command python -ErrorAction Stop).Source
}

$NodeExe = "C:\Program Files\nodejs\node.exe"
if (-not (Test-Path $NodeExe)) {
    $NodeExe = (Get-Command node -ErrorAction Stop).Source
}

$NextBin = Join-Path $FrontendDir "node_modules\next\dist\bin\next"

function Test-PortListening([int]$Port) {
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return $null -ne $conn
}

function Ensure-Backend {
    if (-not (Test-PortListening -Port 8000)) {
        Write-Host "Starting TerraScan AI Backend on http://127.0.0.1:8000 ..."
        $beOut = Join-Path $LogsDir "backend.out.log"
        $beErr = Join-Path $LogsDir "backend.err.log"
        Start-Process -FilePath $PythonExe `
            -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
            -WorkingDirectory $BackendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $beOut `
            -RedirectStandardError $beErr | Out-Null
    }
}

function Ensure-Frontend {
    $BuildIdPath = Join-Path $FrontendDir ".next\BUILD_ID"
    if (-not (Test-Path $BuildIdPath)) {
        Write-Host "Building Next.js production bundle..."
        Push-Location $FrontendDir
        & npm.cmd run build
        Pop-Location
    }

    if (-not (Test-PortListening -Port 3000)) {
        Write-Host "Starting TerraScan AI Frontend on http://localhost:3000 ..."
        $feOut = Join-Path $LogsDir "frontend.out.log"
        $feErr = Join-Path $LogsDir "frontend.err.log"
        Start-Process -FilePath $NodeExe `
            -ArgumentList "`"$NextBin`"", "start", "-p", "3000" `
            -WorkingDirectory $FrontendDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $feOut `
            -RedirectStandardError $feErr | Out-Null
    }
}

Ensure-Backend
Ensure-Frontend

$beOk = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $h = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 2
        if ($h.status -eq "ok") { $beOk = $true; break }
    } catch {}
    Start-Sleep -Seconds 2
}

$feOk = $false
for ($i = 0; $i -lt 15; $i++) {
    try {
        $w = Invoke-WebRequest -Uri "http://localhost:3000/" -UseBasicParsing -TimeoutSec 2
        if ($w.StatusCode -eq 200) { $feOk = $true; break }
    } catch {}
    Start-Sleep -Seconds 1
}

if ($beOk -and $feOk) {
    Write-Host "TerraScan AI Platform is ONLINE at http://localhost:3000 (API: http://127.0.0.1:8000)"
    if ($OpenBrowser) {
        Start-Process "http://localhost:3000"
    }
} else {
    Write-Warning "Startup check incomplete -> BackendOK=$beOk FrontendOK=$feOk. Check logs in $LogsDir"
}

if ($Watch) {
    # Keep Task Scheduler host process alive so child processes are never reaped on exit, and auto-heal if either port drops
    while ($true) {
        Start-Sleep -Seconds 20
        Ensure-Backend
        Ensure-Frontend
    }
}
