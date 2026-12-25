#!/bin/sh
# Builds the page and the Mac app around it. The app has its own copy of the code, so what you change here later
# only reaches it when it's built again. mac/app.ts runs this and says which app it should be.
set -eu
: "${DREY_APP:?Run “pnpm mac” instead, which knows which app to build}"
cd "$(dirname "$0")/.."
app=mac/build/next/Drey.app

pnpm build --logLevel warn
swift build --package-path mac --configuration release

rm -rf mac/build/next
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$(swift build --package-path mac --configuration release --show-bin-path)/Drey" "$app/Contents/MacOS/Drey"

icon="mac/build/$DREY_ICON"
if [ ! -f "$icon.icns" ] || [ mac/icon.swift -nt "$icon.icns" ]; then
  swift mac/icon.swift "$icon.iconset" "$DREY_ICON"
  iconutil --convert icns "$icon.iconset" --output "$icon.icns"
fi
cp "$icon.icns" "$app/Contents/Resources/Drey.icns"

code="$app/Contents/Resources/app"
mkdir -p "$code/mac" "$code/node_modules"
cp -R dist server shared package.json "$code"
cp mac/server.ts "$code/mac"
# The only package the server needs. The page's packages are already in dist.
cp -RL node_modules/fflate "$code/node_modules"
# What AI assistants use is one file with its packages in it.
pnpm exec vite build --ssr server/mcp.ts --outDir mac/build/mcp --logLevel warn
cp mac/build/mcp/mcp.js "$code/server"
rm "$code/server/mcp.ts" "$code/server/cardText.ts"

# Apps opened from the Dock know nothing about your terminal's settings, so the app has to remember these.
plist="$app/Contents/Info.plist"
cp mac/Info.plist "$plist"
plutil -replace CFBundleIdentifier -string "$DREY_ID" "$plist"
plutil -replace CFBundleName -string "$DREY_NAME" "$plist"
plutil -insert DreyNode -string "$(node -p process.execPath)" "$plist"
plutil -insert DreyData -string "$DREY_DATA" "$plist"
if [ -n "$DREY_PORT" ]; then plutil -insert DreyPort -integer "$DREY_PORT" "$plist"; fi
if [ -n "$DREY_LOG" ]; then plutil -insert DreyLog -string "$DREY_LOG" "$plist"; fi
# Tells ship.ts and try.ts which version of the code is in here.
plutil -insert DreyFingerprint -string "$DREY_FINGERPRINT" "$plist"

# Signed for this Mac only.
codesign --force --sign - "$app"

# Takes its place all at once, because the version before it may be open right now.
mkdir -p "$(dirname "$DREY_APP")"
rm -rf "$DREY_APP"
mv "$app" "$DREY_APP"
