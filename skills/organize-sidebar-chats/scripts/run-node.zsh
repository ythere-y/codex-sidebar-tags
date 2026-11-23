#!/bin/zsh
# The launcher and the skill use the same SQLite-capable Node runtime.
supported() {
  [[ -x "$1" ]] || return 1
  "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null
}
nodebin='/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node'
if ! supported "$nodebin"; then nodebin="$(command -v node)"; fi
if ! supported "$nodebin"; then echo '需要 Node.js 22.13 或以上版本。' >&2; exit 1; fi
exec "$nodebin" "$@"
