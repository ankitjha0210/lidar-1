$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$FrontendDir = Join-Path $RootDir "frontend"

Write-Host "=============================================="
Write-Host "  TerraScan AI - One-Click Vercel Deployment  "
Write-Host "=============================================="
Write-Host ""
Write-Host "Deploying frontend/ to Vercel..."
Write-Host "(If this is your first time, Vercel will open a browser tab to log in.)"
Write-Host ""

Push-Location $FrontendDir
try {
    & npx.cmd --yes vercel@latest --prod
} finally {
    Pop-Location
}
