param([int]$Port = 8788)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$mongoPort = 27017

function Test-Listening([int]$port) {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

if (-not (Test-Listening $mongoPort)) {
  $mongod = $env:CUOTI_MONGOD
  if (-not $mongod) {
    foreach ($candidate in @('G:\dev-tools\mongo\bin\mongod.exe', (Join-Path $here '..\_mongo-build\mongo\bin\mongod.exe'))) {
      if (Test-Path -LiteralPath $candidate) { $mongod = (Resolve-Path -LiteralPath $candidate).Path; break }
    }
  }
  if (-not $mongod -or -not (Test-Path -LiteralPath $mongod)) {
    throw 'mongod.exe not found. Set CUOTI_MONGOD or install MongoDB.'
  }
  $dbpath = $env:CUOTI_MONGO_DBPATH
  if (-not $dbpath) {
    if (Test-Path -LiteralPath 'G:\dev-tools\mongo\prod-data') { $dbpath = 'G:\dev-tools\mongo\prod-data' }
    else { $dbpath = Join-Path $here '..\_mongo-build\prod-data' }
  }
  New-Item -ItemType Directory -Force -Path $dbpath | Out-Null
  $logDir = Join-Path (Split-Path -Parent $dbpath) 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $log = Join-Path $logDir 'mongod.log'
  Write-Host 'Starting MongoDB...'
  Start-Process -FilePath $mongod -ArgumentList @(
    '--dbpath', "`"$dbpath`"",
    '--port', "$mongoPort",
    '--bind_ip', '127.0.0.1',
    '--logpath', "`"$log`"",
    '--logappend'
  ) -WorkingDirectory (Split-Path -Parent $mongod) -WindowStyle Minimized
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Listening $mongoPort) { $ready = $true; break }
  }
  if (-not $ready) { throw "MongoDB did not start on port $mongoPort. See log: $log" }
}

Write-Host 'MongoDB ready. Starting web app...'
& (Join-Path $here 'start-lan.ps1') -Port $Port
