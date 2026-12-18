param([int]$Port = 8788)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'start-env.ps1')
Import-CuotiEnv (Join-Path $here '.env')

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node -and $env:DSH_HOME) {
  $candidate = Join-Path $env:DSH_HOME 'dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
  if (Test-Path -LiteralPath $candidate) { $node = $candidate }
}
if (-not $node) { throw '找不到 Node.js，请先安装 Node.js 20+，或把 node 加入 PATH。' }

$env:CUOTI_WEB_HOST = '0.0.0.0'
$env:CUOTI_WEB_PORT = "$Port"
$localUrl = "http://127.0.0.1:$Port"
$running = $false
try {
  $response = Invoke-WebRequest -UseBasicParsing -Uri "$localUrl/api/dashboard" -TimeoutSec 2
  $running = $response.StatusCode -eq 200
} catch {
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $running = $true }
}

if (-not $running) {
  Start-Process -FilePath $node -ArgumentList @("$here\server.js") -WorkingDirectory $here
  Start-Sleep -Seconds 1
}

$addresses = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notmatch '^127\.' -and $_.IPAddress -notmatch '^169\.254\.' } |
  Select-Object -ExpandProperty IPAddress -Unique

$ruleName = "Cuoti Web $Port"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
  if ($isAdmin) {
    try {
      New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private -ErrorAction Stop | Out-Null
      Write-Host "已添加 Windows 防火墙规则：$ruleName（仅专用网络）"
    } catch {
      Write-Host "防火墙规则添加失败，请用管理员 PowerShell 执行："
      Write-Host "New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private"
    }
  } else {
    Write-Host "如果手机打不开，请用管理员 PowerShell 执行一次："
    Write-Host "New-NetFirewallRule -DisplayName '$ruleName' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private"
  }
}

Write-Host ""
Write-Host "电脑本机：$localUrl"
if ($addresses.Count -gt 0) {
  Write-Host "手机访问（同一 Wi-Fi）："
  foreach ($address in $addresses) { Write-Host "  http://${address}:$Port" }
} else {
  Write-Host "没有找到局域网 IPv4 地址，请确认已连接 Wi-Fi 或网线。"
}
Write-Host ""
Write-Host "手机和电脑必须在同一个 Wi-Fi；如果路由器开启了“访客网络隔离”，手机也访问不了。"
Write-Host "公网访问建议用 Tailscale 或 Cloudflare Tunnel，不要直接把端口暴露到公网。"

Start-Process $localUrl
