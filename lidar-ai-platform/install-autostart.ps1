$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptPath = Join-Path $RootDir "start-platform.ps1"
$TaskName = "TerraScanAI-Platform"
$CurrentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

# 1. Register Windows Scheduled Task (runs at logon with watchdog)
$Action = New-ScheduledTaskAction `
    -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`" -Watch"

$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $CurrentUser
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 0) `
    -MultipleInstances IgnoreNew `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -User $CurrentUser `
    -Description "Permanently starts and monitors TerraScan AI LiDAR Backend (8000) and Frontend (3000) at Windows logon." `
    -Force | Out-Null

# 2. Also place a silent launcher in Windows Startup folder as a redundant logon guarantee
$StartupDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Startup"
$StartupVbs = Join-Path $StartupDir "TerraScanAI-Autostart.vbs"
$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$ScriptPath""", 0, False
"@
Set-Content -Path $StartupVbs -Value $VbsContent -Encoding ASCII

Write-Host "Configured permanent autostart for user '$CurrentUser':"
Write-Host "  1) Scheduled Task: $TaskName"
Write-Host "  2) Startup Folder: $StartupVbs"

# Stop any stale instance of the task and start fresh
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName $TaskName
Write-Host "Started '$TaskName' permanently in the background."
