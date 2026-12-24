#!/bin/sh
# Builds the page and the Mac app around it, into mac/build/Drey.app. The app has its own copy of the code,
# so what you change here later only reaches it when it's built again.
set -eu
cd "$(dirname "$0")/.."
app=mac/build/Drey.app

pnpm build --logLevel warn
swift build --package-path mac --configuration release

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$(swift build --package-path mac --configuration release --show-bin-path)/Drey" "$app/Contents/MacOS/Drey"

if [ ! -f mac/build/Drey.icns ] || [ mac/icon.swift -nt mac/build/Drey.icns ]; then
  swift mac/icon.swift mac/build/Drey.iconset
  iconutil --convert icns mac/build/Drey.iconset --output mac/build/Drey.icns
fi
cp mac/build/Drey.icns "$app/Contents/Resources/Drey.icns"

code="$app/Contents/Resources/app"
mkdir -p "$code/mac" "$code/node_modules"
cp -R dist server shared package.json "$code"
cp mac/server.ts "$code/mac"
# The only package the server needs. The page's packages are already in dist.
cp -RL node_modules/fflate "$code/node_modules"

# Apps opened from the Dock know nothing about your terminal's settings, so the app has to remember these.
plist="$app/Contents/Info.plist"
cp mac/Info.plist "$plist"
plutil -insert DreyNode -string "$(node -p process.execPath)" "$plist"
plutil -insert DreyData -string "$(node -p 'path.resolve(process.env.DREY_DATA ?? "data")')" "$plist"
# Tells mac/ship.ts which version of the code is in here.
plutil -insert DreyFingerprint -string "${DREY_FINGERPRINT:-}" "$plist"

# Signed for this Mac only.
codesign --force --sign - "$app"
echo "Built $PWD/$app"
