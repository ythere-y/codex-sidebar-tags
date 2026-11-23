#!/bin/zsh
set -eu
root="${0:A:h:h:h}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
host="$temp/Fixture.app/Contents"
mkdir -p "$host/MacOS"
id="local.sidebar-tags.fixture.$(uuidgen)"
cat > "$host/Info.plist" <<PLIST
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$id</string>
<key>CFBundleExecutable</key><string>Fixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleName</key><string>Sidebar Tags Test Fixture</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" \
  "$root/macos/SidebarTags.swift" "$root/test/macos/RestartCheck.swift" -o "$temp/check"
cp "$temp/check" "$host/MacOS/Fixture"
codesign --force --sign - "$temp/Fixture.app"
"$temp/check" "$temp/Fixture.app"
