#!/bin/zsh
set -eu
root="${0:A:h:h:h}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
mkdir -p "$temp/home"
cd "$root"
HOME="$temp/home" node - <<'JS'
const fs = require('node:fs'), path = require('node:path');
const {openTags,tagsFile} = require('./desktop/storage.cjs');
fs.mkdirSync(path.dirname(tagsFile()),{recursive:true});
const db = openTags(tagsFile());
const id = '00000000-0000-4000-8000-000000000001';
db.classify([{host:'local',id,category:'开发',tags:['保留'],color:'#123456',progress:'等验证'}]);
db.apply({host:'local',id,add:['未使用'],remove:[]});
db.apply({host:'local',id,add:[],remove:['未使用']});
db.close();
JS
xcrun swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" \
  "$root/macos/SidebarTags.swift" "$root/test/macos/ControlsCheck.swift" -o "$temp/check"
"$temp/check" "$root" "$temp/home"
