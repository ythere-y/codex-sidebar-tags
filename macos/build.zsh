#!/bin/zsh
set -eu
root="${0:A:h:h}"
out="$root/dist"
name="Sidebar Tags.app"
mkdir -p "$out"
stage="$(mktemp -d "$out/.build.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
app="$stage/$name"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
xcrun swiftc -parse-as-library -O -target "$(uname -m)-apple-macos14.0" \
    "$root/macos/App.swift" "$root/macos/SidebarTags.swift" -o "$contents/MacOS/SidebarTags"
cp "$root/macos/Info.plist" "$contents/Info.plist"
cp "$root/macos/SidebarTags.icns" "$contents/Resources/"
cp "$root/LICENSE" "$contents/Resources/"
cp -R "$root/desktop" "$root/skills" "$contents/Resources/"
find "$contents/Resources" -name '.DS_Store' -delete
xattr -cr "$app"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ -e "$out/$name" || -L "$out/$name" ]]; then
    [[ ! -L "$out/$name" && "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$out/$name/Contents/Info.plist")" == 'local.sidebar-tags.launcher' ]] || {
        print -u2 '输出位置已有其他文件，已取消构建。'
        exit 1
    }
    mv "$out/$name" "$stage/previous.app"
fi
if ! mv "$app" "$out/$name"; then
    [[ ! -e "$stage/previous.app" ]] || mv "$stage/previous.app" "$out/$name"
    exit 1
fi
print -r -- "$out/$name"
