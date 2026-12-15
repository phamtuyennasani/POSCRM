# Cài PosCRM chạy như dịch vụ trên Windows (1B.7.3): tự chạy khi bật máy (không cần đăng nhập),
# tự chạy lại khi bị tắt do lỗi. Mở PowerShell bằng quyền quản trị, trong thư mục PosCRM:
#   powershell -ExecutionPolicy Bypass -File scripts\dich-vu\cai-windows.ps1        cài và chạy
#   powershell -ExecutionPolicy Bypass -File scripts\dich-vu\cai-windows.ps1 -Go    gỡ
param([switch]$Go)
$ErrorActionPreference = "Stop"
$TaskName = "PosCRM"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path

if ($Go) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Đã gỡ dịch vụ $TaskName."
  exit 0
}
$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) { throw "Không thấy lệnh node. Cài Node.js theo README.md rồi chạy lại." }
if (-not (Test-Path (Join-Path $Root ".next\BUILD_ID"))) { throw "Chưa build. Chạy pnpm build trước." }

$Action = New-ScheduledTaskAction -Execute $Node -Argument "`"$Root\scripts\dich-vu\chay.mjs`"" -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -AtStartup
# Tài khoản SYSTEM: chạy khi bật máy, không cần ai đăng nhập
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$Settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Principal $Principal `
  -Settings $Settings -Description "PosCRM bán hàng" | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Đã cài dịch vụ $TaskName. Kiểm tra: http://127.0.0.1:3000/api/health"
Write-Host "Nhật ký: $Root\logs\may-chu.log"
