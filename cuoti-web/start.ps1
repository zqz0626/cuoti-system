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

$url = 'http://127.0.0.1:8787'
$running = $false
try {
  $response = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/dashboard" -TimeoutSec 2
  $running = $response.StatusCode -eq 200
} catch {
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $running = $true }
}

if (-not $running) {
  Start-Process -FilePath $node -ArgumentList @("$here\server.js") -WorkingDirectory $here
  Start-Sleep -Seconds 1
}

Start-Process $url
Write-Host "错题系统：$url"
