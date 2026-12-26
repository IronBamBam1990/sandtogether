#!/bin/bash
# ============================================================================
# SandTogether — macOS installer wrapper. Double-click to run.
# No Node.js required: uses the game's own Electron binary as the runtime.
# Optional argument: path to Sandustry.app (for non-default Steam libraries).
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
close_prompt="$(msg 'Press Enter to close' '按回车键关闭窗口')"

find_game() {
  local steam="$HOME/Library/Application Support/Steam"
  local c="$steam/steamapps/common/Sandustry/Sandustry.app"
  [ -x "$c/Contents/MacOS/Sandustry" ] && { echo "$c"; return; }
  # extra Steam libraries
  local vdf="$steam/steamapps/libraryfolders.vdf"
  if [ -f "$vdf" ]; then
    grep -o '"path"[[:space:]]*"[^"]*"' "$vdf" | sed 's/.*"path"[[:space:]]*"//; s/"$//' | while read -r lib; do
      local g="$lib/steamapps/common/Sandustry/Sandustry.app"
      [ -x "$g/Contents/MacOS/Sandustry" ] && { echo "$g"; return; }
    done
  fi
}

GAME="${1:-$(find_game)}"
if [ -z "${GAME:-}" ] || [ ! -x "$GAME/Contents/MacOS/Sandustry" ]; then
  msg "ERROR: Sandustry.app not found. Run with the path as argument:" \
      "错误：找不到 Sandustry.app。请按以下格式指定应用路径后重试。"
  echo "  $0 /path/to/Sandustry.app"
  read -r -p "$close_prompt"; exit 1
fi

msg "=== SandTogether installer (macOS) ===" "=== SandTogether 安装程序（macOS）==="
ELECTRON_RUN_AS_NODE=1 "$GAME/Contents/MacOS/Sandustry" "$DIR/install.js" "$GAME"
read -r -p "$close_prompt"
