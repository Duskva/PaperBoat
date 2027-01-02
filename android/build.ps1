param(
  [switch]$Enhanced,
  [string]$JavaRoot=$env:JAVA_HOME,
  [string]$SdkTools="tools/build-tools_r36_windows/android-16",
  [string]$JarPath="tools/platform-36_r02/android-36/android.jar"
)
$ErrorActionPreference='Stop'
$env:JAVA_HOME=$JavaRoot
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (!$JavaRoot -or !(Test-Path "$JavaRoot/bin/keytool.exe")) { throw "Java 17 JDK required. Point JAVA_HOME to your JDK." }
$keystore=".private/boat-release.p12"
$passfile=".private/boat-signing.txt"
$dest='build/android'
$apk='release-v1.4.1/纸舟-安卓.apk'
if($Enhanced){
    $dest='build/android-plus'
    $apk='build/android-plus/纸舟-增强实验版.apk'
}
$bt=(Resolve-Path -LiteralPath $SdkTools).Path
$java=Join-Path $JavaRoot 'bin/java.exe'
$jar=Join-Path $JavaRoot 'bin/jar.exe'
$android=(Resolve-Path -LiteralPath $JarPath).Path
foreach($x in @('.private','release-v1.4.1',$dest,"$dest/classes","$dest/dex")){New-Item -Path $x -ItemType Directory -Force | Out-Null}
function Assert-BuildSuccess([string]$step){
  if($LASTEXITCODE -ne 0){throw "Build step failed ($step), code $LASTEXITCODE."}
}
if (!(Test-Path -LiteralPath $keystore)) {
    if(Test-Path -LiteralPath $passfile){throw "Keystore missing. Restore the original file before building an update."}
    $bytes=New-Object byte[] 32
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    [System.IO.File]::WriteAllText((Join-Path $PWD $passfile),[Convert]::ToBase64String($bytes))
    & "$JavaRoot/bin/keytool.exe" -genkeypair -alias paperboat -keystore $keystore -storetype PKCS12 -storepass:file $passfile -keyalg RSA -keysize 3072 -validity 12000 -dname 'CN=PaperBoat Local Release,OU=PaperBoat' -noprompt
    Assert-BuildSuccess 'create signing identity'
}
& "$bt/aapt2.exe" compile --dir 'android/res' -o "$dest/res.zip"
Assert-BuildSuccess 'compile resources'
& "$bt/aapt2.exe" link -o "$dest/base.apk" -I $android --manifest 'android/AndroidManifest.xml' --min-sdk-version 26 --target-sdk-version 36 "$dest/res.zip"
Assert-BuildSuccess 'link resources'
& "$JavaRoot/bin/javac.exe" '-J-Duser.language=en' -encoding UTF-8 --release 8 -classpath $android -d "$dest/classes" android/MainActivity.java android/ShareProvider.java android/CameraProvider.java
Assert-BuildSuccess 'compile java'
& $jar cf "$dest/classes.jar" -C "$dest/classes" .
Assert-BuildSuccess 'jar'
& $java -Xmx768m -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $android --output "$dest/dex" "$dest/classes.jar"
Assert-BuildSuccess 'dex'
# jar normalizes ZIP separators on Windows. AAPT2 can emit pkg\name.bin,
# making individual assets invisible to AssetManager on the phone.
& $jar uf0 "$dest/base.apk" -C "$dest/dex" classes.dex -C build assets
Assert-BuildSuccess 'assemble'
if($Enhanced){
    $dir="$dest/optional/assets/engine"
    New-Item -Path "$dir/bin" -ItemType Directory -Force | Out-Null
    foreach($filename in @('engine.html','coop.js')){
        Copy-Item -LiteralPath "android/office-kit/$filename" -Destination "$dir/$filename" -Force
    }
    foreach($filename in @('LICENSE','SOURCES.txt','licenses/LibreOffice-LICENSE.txt','licenses/LibreOffice-NOTICE.txt')){
        New-Item -Path "$dir/licenses" -ItemType Directory -Force | Out-Null
        Copy-Item -LiteralPath "android/office-kit/$filename" -Destination "$dir/$filename" -Force
    }
    $expected=@{
        'data'='853808776C063A5A9D3268EDEEF8B935C2E8642CB1B39F69136B1C75F72876EB'
        'data.js.metadata'='3FD87295C32661396AFE619810B604761520C1C56061F7A90D1690546C587C30'
        'js'='EDAC977A054D0368BCB888DDE14DD0316DD7B3239B893F1477996D8F44EA1FB6'
        'wasm'='E1C64D5C9B6064165C5DB990F4EC7906C33808DAB7E1E54A77E1F77D7F4B91D4'
    }
    foreach($ext in @('data','wasm','js','data.js.metadata')){
        Copy-Item -LiteralPath "tools/lo/libreoffice-wasm-main/bin/soffice.$ext.gz" -Destination "$dir/bin/soffice.$ext.gz" -Force
        if((Get-FileHash "$dir/bin/soffice.$ext.gz" -Algorithm SHA256).Hash -ne $expected[$ext]){throw "Unexpected engine resource $ext"}
    }
    & $jar uf0 "$dest/base.apk" -C "$dest/optional" assets/engine
    Assert-BuildSuccess 'add experimental module'
}
$entries = & $jar tf "$dest/base.apk"
foreach ($item in (Get-ChildItem -LiteralPath "build/assets/pkg" -File)) {
    if ($entries -cnotcontains ("assets/pkg/" + $item.Name)) { throw "Missing APK resource $($item.Name)" }
}
& "$bt/zipalign.exe" -f -p 4 "$dest/base.apk" "$dest/aligned.apk"
Assert-BuildSuccess 'align'
& $java -jar "$bt/lib/apksigner.jar" sign --ks $keystore --ks-type PKCS12 --ks-key-alias paperboat --ks-pass "file:$passfile" --v4-signing-enabled false --out $apk "$dest/aligned.apk"
Assert-BuildSuccess 'sign'
& $java -jar "$bt/lib/apksigner.jar" verify --verbose --print-certs $apk
Assert-BuildSuccess 'verify'
& "$bt/zipalign.exe" -c -p 4 $apk
Assert-BuildSuccess 'verify alignment'
& "$bt/aapt2.exe" dump badging $apk | Select-String 'package:|sdkVersion:|targetSdkVersion:|application-label:|launchable-activity:|uses-permission'
Assert-BuildSuccess 'inspect'
Get-Item -LiteralPath $apk | Select-Object FullName,Length
