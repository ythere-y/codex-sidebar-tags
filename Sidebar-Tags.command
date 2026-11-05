#!/bin/zsh
cd "${0:A:h}" || exit 1
nodebin='/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node'
if [[ ! -x "$nodebin" ]]; then nodebin="$(command -v node)"; fi
if [[ ! -x "$nodebin" ]]; then echo '需要 Node.js 22.13 或以上版本。'; exit 1; fi
exec "$nodebin" desktop/launch.cjs "$@"
