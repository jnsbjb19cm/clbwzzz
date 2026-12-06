param(
  [int[]]$Ports = @(3001, 5173)
)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]$identity
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
  Write-Host '需要管理员权限来添加 Windows 防火墙入站规则，正在请求授权...' -ForegroundColor Yellow
  $argList = @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', ('"{0}"' -f $PSCommandPath),
    '-Ports', ($Ports -join ',')
  )
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList | Out-Null
  Write-Host '如果 UAC 已确认，规则会在新窗口里添加。' -ForegroundColor Green
  exit 0
}

foreach ($port in $Ports) {
  $name = "CLBWZZZ LAN TCP $port"
  $existing = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
  if ($existing) {
    Write-Host "防火墙规则已存在: $name" -ForegroundColor DarkGray
    continue
  }
  New-NetFirewallRule `
    -DisplayName $name `
    -Direction Inbound `
    -Action Allow `
    -Protocol TCP `
    -LocalPort $port `
    -Profile Private,Public | Out-Null
  Write-Host "已放行 TCP $port（入站，专用+公用网络）" -ForegroundColor Green
}

Write-Host ''
Write-Host '完成。删除规则可执行：' -ForegroundColor Cyan
foreach ($port in $Ports) {
  Write-Host "  Remove-NetFirewallRule -DisplayName 'CLBWZZZ LAN TCP $port'"
}
Read-Host '按回车关闭'
