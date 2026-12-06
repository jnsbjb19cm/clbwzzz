param(
  [switch]$SkipBuild,
  [switch]$NoFirewall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $NoFirewall) {
  Write-Host '=== 1/3 检查 Windows 防火墙 ===' -ForegroundColor Cyan
  try {
    & (Join-Path $PSScriptRoot 'open-lan-firewall.ps1')
  } catch {
    Write-Warning "防火墙规则未自动添加：$($_.Exception.Message)"
    Write-Warning '请用管理员 PowerShell 执行 scripts/open-lan-firewall.ps1'
  }
}

if (-not $SkipBuild) {
  Write-Host '=== 2/3 构建客户端 ===' -ForegroundColor Cyan
  npm run build:deploy
  if ($LASTEXITCODE -ne 0) { throw '客户端构建失败' }
}

Write-Host '=== 3/3 启动局域网服务 ===' -ForegroundColor Cyan
$ips = @(
  Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
      $_.IPAddress -notlike '127.*' -and
      $_.IPAddress -notlike '169.254.*' -and
      $_.AddressState -eq 'Preferred'
    } |
    Select-Object -ExpandProperty IPAddress -Unique
)

Write-Host ''
Write-Host '同一局域网内，手机/其他电脑访问：' -ForegroundColor Green
if ($ips.Count -eq 0) {
  Write-Host '  未检测到局域网 IPv4 地址，请检查 Wi-Fi/网线连接。'
} else {
  foreach ($ip in $ips) {
    Write-Host "  http://${ip}:3001/" -ForegroundColor Yellow
  }
}
Write-Host ''
Write-Host '开发模式（热更新，另开终端执行）: npm run lan:dev' -ForegroundColor DarkGray
Write-Host '按 Ctrl+C 停止服务。' -ForegroundColor DarkGray
Write-Host ''

node server/index.js
