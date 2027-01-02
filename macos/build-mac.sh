#!/bin/bash
# Run "npm ci && npm run build:mac-assets" at the project root first.
set -euo pipefail
cd "$(dirname "$0")/.."
app="build/macos/纸舟.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" release-v1.4.1
cp macos/Info.plist "$app/Contents/"
cp build/web/PaperBoat.html build/PaperBoat.icns "$app/Contents/Resources/"
xcrun clang -O2 -fobjc-arc -fblocks -mmacosx-version-min=13.0 \
  -arch arm64 -arch x86_64 macos/main.m \
  -framework Cocoa -framework WebKit -o "$app/Contents/MacOS/PaperBoat"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"
lipo -archs "$app/Contents/MacOS/PaperBoat"
ditto -c -k --keepParent --norsrc "$app" "release-v1.4.1/纸舟-Mac-本地构建.zip"
printf '%s\n' "已在本机构建 $app。本地签名不含 Apple 开发者证书或公证。"
