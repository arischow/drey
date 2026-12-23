#!/bin/sh
# Builds the page and the Mac app around it, into mac/build/Drey.app.
set -eu
cd "$(dirname "$0")/.."
project=$PWD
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

# Apps opened from the Dock know nothing about your terminal's settings, so the app has to remember these.
plist="$app/Contents/Info.plist"
cp mac/Info.plist "$plist"
plutil -insert DreyProject -string "$project" "$plist"
plutil -insert DreyNode -string "$(node -p process.execPath)" "$plist"
plutil -insert DreyData -string "$(node -p 'path.resolve(process.env.DREY_DATA ?? "data")')" "$plist"

# Signed for this Mac only.
codesign --force --sign - "$app"
echo "Built $project/$app"
