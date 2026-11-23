#!/bin/zsh
cd "${0:A:h}" || exit 1
exec /bin/zsh skills/organize-sidebar-chats/scripts/run-node.zsh desktop/launch.cjs "$@"
