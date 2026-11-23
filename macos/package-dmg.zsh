#!/bin/zsh
# Build the Mac download with uv (https://docs.astral.sh/uv/) on macOS 14+.
set -eu
cd "${0:A:h:h}"
zsh macos/build.zsh

stage=$(mktemp -d "$PWD/dist/.dmg.XXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/Sidebar Tags.app"
ditto --noqtn 'dist/Sidebar Tags.app' "$app"
chmod -R a+rX "$app"
codesign --verify --deep --strict "$app"
arch=$(lipo -archs "$app/Contents/MacOS/SidebarTags")
name="Sidebar-Tags-macOS-${arch}.dmg"
uvx --from 'dmgbuild==2.0.0' dmgbuild -s macos/dmg-settings.py -D app="$app" 'Sidebar Tags' "$stage/$name"
hdiutil verify "$stage/$name"
mv -f "$stage/$name" "dist/$name"
print -r -- "$PWD/dist/$name"
