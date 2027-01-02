param([ValidateSet('auto','host','swangle','swiftshader','software')][string]$Renderer='auto')
. "$PSScriptRoot/emulator-env.ps1"
$avd=Join-Path $env:ANDROID_AVD_HOME 'BoatAPI35.avd'
New-Item -ItemType Directory -Force -Path $avd | Out-Null
New-Item -ItemType Directory -Force -Path 'build/phone' | Out-Null
if(!(Test-Path 'tools/sdk/platform-tools/adb.exe')){
    Copy-Item -Recurse -LiteralPath 'tools/platform-tools_r37/platform-tools' -Destination 'tools/sdk/platform-tools'
}
@"
avd.ini.encoding=UTF-8
path=$avd
path.rel=avd\BoatAPI35.avd
target=android-35
"@ | Set-Content -Encoding ascii -LiteralPath (Join-Path $env:ANDROID_AVD_HOME 'BoatAPI35.ini')
@"
AvdId=BoatAPI35
PlayStore.enabled=false
abi.type=x86_64
avd.ini.displayname=Boat API 35
avd.ini.encoding=UTF-8
disk.dataPartition.size=3200M
fastboot.forceColdBoot=yes
hw.accelerometer=yes
hw.audioInput=no
hw.audioOutput=no
hw.battery=yes
hw.camera.back=emulated
hw.camera.front=none
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.dPad=no
hw.device.manufacturer=Generic
hw.device.name=generic
hw.gps=no
hw.gpu.enabled=yes
hw.gpu.mode=$Renderer
hw.keyboard=yes
hw.lcd.density=320
hw.lcd.height=1680
hw.lcd.width=780
hw.mainKeys=no
hw.ramSize=2048
hw.sdCard=no
hw.sensors.orientation=yes
hw.trackBall=no
image.sysdir.1=system-images\android-35\default\x86_64\
runtime.network.latency=none
runtime.network.speed=full
showDeviceFrame=no
skin.dynamic=yes
skin.name=780x1680
skin.path=780x1680
tag.display=Default
tag.id=default
vm.heapSize=256
"@ | Set-Content -Encoding ascii -LiteralPath (Join-Path $avd 'config.ini')
if(!(Test-Path -LiteralPath $env:ADB_VENDOR_KEYS)){ & $adb keygen $env:ADB_VENDOR_KEYS }
& $adb -P 5047 start-server
& $emu -list-avds
$flags=@('-avd','BoatAPI35','-port','5590','-no-window','-no-audio','-no-snapshot','-no-boot-anim','-no-metrics','-gpu',$Renderer,'-cores','2','-memory','2048','-accel','on','-camera-front','none','-camera-back','emulated','-no-location-ui','-prop','persist.sys.locale=zh-CN')
$proc=Start-Process -FilePath $emu -ArgumentList $flags -WindowStyle Hidden -PassThru -RedirectStandardOutput "$PWD/build/phone/emulator.log" -RedirectStandardError "$PWD/build/phone/error.log"
Write-Output "Emulator pid $($proc.Id)"
$proc.Id | Set-Content -LiteralPath 'build/phone/emulator.pid'
for($i=0;$i -lt 45;$i++){
    Start-Sleep -Seconds 3
    $ready=& $adb -P 5047 -s emulator-5590 shell getprop sys.boot_completed 2>$null
    if ($ready -eq '1') {
        Invoke-BoatDevice shell svc wifi disable
        Invoke-BoatDevice shell svc data disable
        Invoke-BoatDevice shell getprop ro.build.version.release
        Invoke-BoatDevice shell dumpsys webviewupdate
        Invoke-BoatDevice shell wm size
        break
    }
    if($proc.HasExited){ Write-Output "Process stopped $($proc.ExitCode)";break }
}
Get-Content build/phone/emulator.log -Tail 13
Get-Content build/phone/error.log -Tail 13
