$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:ANDROID_SDK_ROOT=(Resolve-Path -LiteralPath 'tools/sdk').Path
$env:ANDROID_HOME=$env:ANDROID_SDK_ROOT
$env:ANDROID_USER_HOME=Join-Path $PWD 'build/device'
$env:ANDROID_EMULATOR_HOME=$env:ANDROID_USER_HOME
$env:ANDROID_AVD_HOME=Join-Path $env:ANDROID_USER_HOME 'avd'
$env:ANDROID_ADB_SERVER_PORT='5047'
$env:ADB_SERVER_SOCKET='tcp:127.0.0.1:5047'
$env:ADB_VENDOR_KEYS=Join-Path $env:ANDROID_USER_HOME 'adbkey'
$env:ANDROID_SERIAL='emulator-5590'
$adb=(Resolve-Path 'tools/platform-tools_r37/platform-tools/adb.exe').Path
$env:Path=(Split-Path -Parent $adb)+';'+$env:Path
$emu=(Resolve-Path 'tools/sdk/emulator/emulator.exe').Path
$env:ANDROID_PREFS_ROOT=$env:ANDROID_USER_HOME
function Invoke-BoatDevice {
    & $adb -P 5047 -s emulator-5590 @args
}
