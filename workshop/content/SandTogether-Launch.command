#!/bin/bash
# ============================================================================
# SandTogether — macOS launcher. Double-click to start the modded game.
# If Steam restored app.asar (update/verify), re-runs the installer first so
# the game never silently starts unmodded. Then launches through Steam so the
# overlay and friend invites (+connect_lobby) keep working.
# ============================================================================
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"

locale_name="${ST_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
if [ -z "$locale_name" ]; then locale_name="$(defaults read -g AppleLocale 2>/dev/null || true)"; fi
case "$locale_name" in
  [zZ][hH]*) export ST_LANG=zh ;;
esac
msg() {
  if [ "${ST_LANG:-}" = zh ]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi
}

GAME="$HOME/Library/Application Support/Steam/steamapps/common/Sandustry/Sandustry.app"
if [ ! -x "$GAME/Contents/MacOS/Sandustry" ]; then
  msg "Sandustry.app not in the default Steam library - run install.command with the path first." \
      "在 Steam 默认库中找不到 Sandustry.app。请先运行 install.command，并指定 Sandustry.app 的路径。"
  read -r -p "$(msg 'Press Enter to close' '按回车键关闭窗口')"; exit 1
fi

if [ -e "$GAME/Contents/Resources/app.asar" ]; then
  msg "Steam restored app.asar - reinstalling the mod so it matches the current build..." \
      "Steam 已还原 app.asar，正在为当前游戏版本重新安装模组……"
  ELECTRON_RUN_AS_NODE=1 "$GAME/Contents/MacOS/Sandustry" "$DIR/install.js" "$GAME"
fi

open "steam://run/2764460"
