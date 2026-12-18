$TaskName = "TerraScanAI-Platform"
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

$StartupVbs = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup\TerraScanAI-Autostart.vbs"
if (Test-Path $StartupVbs) {
    Remove-Item $StartupVbs -Force -ErrorAction SilentlyContinue
}

& (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "stop-platform.ps1")
Write-Host "Removed autostart task '$TaskName', removed Startup shortcut, and stopped running services."
