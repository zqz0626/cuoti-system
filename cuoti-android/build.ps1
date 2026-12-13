param(
  [string]$JdkHome = $env:JAVA_HOME,
  [string]$AndroidHome = $env:ANDROID_HOME
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$build = Join-Path $here 'build'
$res = Join-Path $here 'res'
$manifest = Join-Path $here 'AndroidManifest.xml'
$javaDir = Join-Path $here 'java'

if (-not $JdkHome -and (Test-Path 'C:\Users\zqz06\Desktop\work\_android\jdk')) {
  $JdkHome = 'C:\Users\zqz06\Desktop\work\_android\jdk'
}
if (-not $AndroidHome -and (Test-Path 'C:\Users\zqz06\Desktop\work\_android\sdk')) {
  $AndroidHome = 'C:\Users\zqz06\Desktop\work\_android\sdk'
}
if (-not $JdkHome -or -not (Test-Path (Join-Path $JdkHome 'bin\javac.exe'))) { throw 'Set JAVA_HOME to JDK 17.' }
if (-not $AndroidHome -or -not (Test-Path (Join-Path $AndroidHome 'platforms\android-35\android.jar'))) { throw 'Set ANDROID_HOME with platform 35.' }

$env:JAVA_HOME = $JdkHome
$env:Path = (Join-Path $JdkHome 'bin') + ';' + $env:Path
$javac = Join-Path $JdkHome 'bin\javac.exe'
$jar = Join-Path $JdkHome 'bin\jar.exe'
$keytool = Join-Path $JdkHome 'bin\keytool.exe'
$androidJar = Join-Path $AndroidHome 'platforms\android-35\android.jar'
$buildTools = Join-Path $AndroidHome 'build-tools\35.0.0'
$aapt2 = Join-Path $buildTools 'aapt2.exe'
$zipalign = Join-Path $buildTools 'zipalign.exe'
$apksigner = Join-Path $buildTools 'apksigner.bat'
$d8 = Join-Path $buildTools 'd8.bat'

Remove-Item -LiteralPath $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $build, (Join-Path $build 'classes'), (Join-Path $build 'dex') | Out-Null

& $aapt2 compile --dir $res -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

& $aapt2 link -o (Join-Path $build 'base.apk') -I $androidJar --manifest $manifest -R (Join-Path $build 'res.zip') --min-sdk-version 24 --target-sdk-version 35 --version-code 2 --version-name 1.1.0
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

$sources = Get-ChildItem -LiteralPath $javaDir -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
& $javac -encoding UTF-8 -source 8 -target 8 -bootclasspath $androidJar -d (Join-Path $build 'classes') $sources
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

$classes = Get-ChildItem -LiteralPath (Join-Path $build 'classes') -Recurse -Filter '*.class' | ForEach-Object { $_.FullName }
& $d8 --release --min-api 24 --lib $androidJar --output (Join-Path $build 'dex') $classes
if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }

$unsigned = Join-Path $build 'app-unsigned.apk'
Copy-Item -LiteralPath (Join-Path $build 'base.apk') -Destination $unsigned
& $jar uf $unsigned -C (Join-Path $build 'dex') classes.dex
if ($LASTEXITCODE -ne 0) { throw 'jar failed' }

$aligned = Join-Path $build 'app-aligned.apk'
& $zipalign -f 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

$keystore = Join-Path $build 'debug.keystore'
if (-not (Test-Path $keystore)) {
  & $keytool -genkeypair -keystore $keystore -storepass android -alias androiddebugkey -keypass android -dname 'CN=Android Debug,O=Android,C=US' -keyalg RSA -keysize 2048 -validity 10000
  if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
}

$output = Join-Path $build 'cuoti-android.apk'
& $apksigner sign --ks $keystore --ks-pass pass:android --key-pass pass:android --out $output $aligned
if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }
& $apksigner verify --verbose $output
if ($LASTEXITCODE -ne 0) { throw 'APK verification failed' }
Write-Host "APK: $output"
