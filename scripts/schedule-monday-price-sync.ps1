# Registers a Windows Task Scheduler job: every Monday 02:00
# Star Tech price sync (our price = Star Tech + ৳100 when PLUS_FIXED is set).
#
# Run once in PowerShell from the project folder (as Administrator if prompted):
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-monday-price-sync.ps1

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $projectRoot 'package.json'))) {
  $projectRoot = $PSScriptRoot
  if (-not (Test-Path (Join-Path $projectRoot 'package.json'))) {
    throw "Could not find project root (package.json)."
  }
}

$taskName = 'LogicBay-StarTech-PriceSync-Monday'
$npxCmd = Get-Command npx -ErrorAction SilentlyContinue
if (-not $npxCmd) {
  throw 'npx not found on PATH. Install Node.js, then re-run this script.'
}
$npx = $npxCmd.Source

$action = New-ScheduledTaskAction `
  -Execute $npx `
  -Argument 'tsx scripts/sync-startech-prices.ts' `
  -WorkingDirectory $projectRoot

$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At 2:00AM
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 4)

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description 'LogicBay BD: sync selling prices from Star Tech (+৳100 PLUS_FIXED). PC must be on; DB is local.' `
  -Force | Out-Null

Write-Host "Scheduled task '$taskName' registered."
Write-Host "  When: every Monday at 02:00"
Write-Host "  Dir:  $projectRoot"
Write-Host "  Cmd:  npx tsx scripts/sync-startech-prices.ts"
Write-Host ""
Write-Host "Manual test now:"
Write-Host "  npm run prices:sync -- --dry-run --limit 3"
Write-Host "  npm run prices:sync"
