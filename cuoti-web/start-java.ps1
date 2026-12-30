<#
  一键启动 cuoti-web 的 Java 后端（Spring Boot，唯一后端），同时托管 Vue 3 前端（/app/，唯一前端）；
  访问 / 与旧登录地址会跳转到 /app/ 对应路由。日常开发（当前主工作副本 G:\work\cuoti-web）默认使用本脚本。

  示例：
    .\start-java.ps1                 编译并启动，默认 http://127.0.0.1:8080/app/
    .\start-java.ps1 -Port 8795      指定端口
    .\start-java.ps1 -RebuildWeb     先重新构建 Vue 前端（npm run build:web）再启动

  依赖：JDK 17+（JAVA_HOME 或 PATH 中的 java）与 Maven 3.9+；本机缺少时会回退到 G:\dev-tools\jdk 与
  G:\dev-tools\maven，并使用 G:\dev-tools\m2 本地仓库缓存。
  环境变量按 已有环境变量 → cuoti-web\.env（若存在）→ 默认值 的顺序读取，与 Node 启动脚本口径一致。
#>
[CmdletBinding()]
param(
  [int]$Port = 0,
  [switch]$RebuildWeb
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

# 1) 载入 .env（不覆盖已有环境变量）
$envFile = Join-Path $root '.env'
if (Test-Path -LiteralPath $envFile) {
  foreach ($raw in Get-Content -LiteralPath $envFile -Encoding UTF8) {
    $line = $raw.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $idx = $line.IndexOf('=')
    if ($idx -lt 1) { continue }
    $key = $line.Substring(0, $idx).Trim()
    $value = $line.Substring($idx + 1).Trim()
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    if (-not [Environment]::GetEnvironmentVariable($key, 'Process')) {
      [Environment]::SetEnvironmentVariable($key, $value, 'Process')
    }
  }
}
if ($Port -gt 0) { $env:CUOTI_WEB_PORT = "$Port" }
if (-not $env:CUOTI_WEB_PORT) { $env:CUOTI_WEB_PORT = '8080' }

# 2) 可选：重新构建 Vue 前端
if ($RebuildWeb) {
  $npm = Get-Command npm -ErrorAction SilentlyContinue
  if ($npm) {
    & $npm.Source run build:web
    if ($LASTEXITCODE -ne 0) { throw 'Vue 前端构建失败' }
  } else {
    Write-Warning '未找到 npm，跳过前端构建；将使用 public/app 现有产物'
  }
}

# 3) 找到 JDK 与 Maven（优先环境变量 / PATH，其次 G:\dev-tools）
$javaHome = $env:JAVA_HOME
if (-not $javaHome -and (Test-Path -LiteralPath 'G:\dev-tools\jdk\bin\java.exe')) {
  $javaHome = 'G:\dev-tools\jdk'
  $env:JAVA_HOME = $javaHome
  $env:PATH = (Join-Path $javaHome 'bin') + ';' + $env:PATH
}
if (-not $javaHome) {
  Write-Warning '未设置 JAVA_HOME；如果 Maven 找不到 JDK，请设置 JAVA_HOME（本机可用 G:\dev-tools\jdk）。'
}

$mvn = Get-Command mvn -ErrorAction SilentlyContinue
$mvnExe = ''
if ($mvn) { $mvnExe = $mvn.Source }
elseif (Test-Path -LiteralPath 'G:\dev-tools\maven\bin\mvn.cmd') { $mvnExe = 'G:\dev-tools\maven\bin\mvn.cmd' }
if (-not $mvnExe) { throw '找不到 Maven：请把 Maven 加入 PATH，或保留 G:\dev-tools\maven 目录。' }

$mvnArgs = @('-B', '-DskipTests')
if (Test-Path -LiteralPath 'G:\dev-tools\m2') { $mvnArgs += '-Dmaven.repo.local=G:\dev-tools\m2' }
if (Test-Path -LiteralPath 'G:\dev-tools\tmp') {
  New-Item -ItemType Directory -Force -Path 'G:\dev-tools\tmp' | Out-Null
  $mvnArgs += '-Djava.io.tmpdir=G:\dev-tools\tmp'
  # 本机 %TEMP% 下 Java 创建 Tomcat 临时目录可能受限；仅在未设置时回退到工作区 tmp
  if (-not $env:TEMP) { $env:TEMP = 'G:\dev-tools\tmp' }
  if (-not $env:TMP) { $env:TMP = 'G:\dev-tools\tmp' }
}

Write-Host ''
Write-Host "Java 后端启动中：http://127.0.0.1:$($env:CUOTI_WEB_PORT)/app/" -ForegroundColor Cyan
Write-Host '按 Ctrl+C 停止。首次启动需要编译，请稍等片刻。'
Write-Host ''
Push-Location (Join-Path $root 'backend-java')
try {
  & $mvnExe @mvnArgs 'spring-boot:run'
} finally {
  Pop-Location
}
