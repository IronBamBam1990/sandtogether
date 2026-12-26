#!/bin/bash
# ============================================================================
# SandTogether — Linux installer wrapper. Run: bash install-linux.sh
# No Node.js required: uses the game's own Electron binary as the runtime.
# Optional argument: path to the Sandustry game folder (for exotic setups).
# ============================================================================
# CRLF-proof bootstrap (report: PsychoSpark/CachyOS — a download or editor turned LF into CRLF
# and bash died on "set: pipefail\r"). This single line is safe even WITH CRLF (it ends in a
# comment, so the stray \r is swallowed) and re-runs a cleaned copy of the script. It also
# rescues people who run "sh install-linux.sh" — the re-exec always uses bash.
if [ -z "${ST_DIR:-}" ]; then ST_DIR="$(cd "$(dirname "$0")" && pwd)"; export ST_DIR; tr -d '\r' <"$0" >"/tmp/sandtogether-install-$$.sh"; exec bash "/tmp/sandtogether-install-$$.sh" "$@"; fi # crlf-guard
set -euo pipefail
DIR="${ST_DIR:-$(cd "$(dirname "$0")" && pwd)}"

case "${ST_LANG:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}" in
  [zZ][hH]*) export ST_LANG=zh ;;
esac
msg() {
  if [ "${ST_LANG:-}" = zh ]; then printf '%s\n' "$2"; else printf '%s\n' "$1"; fi
}

find_game() {
  # classic install, XDG, Flatpak Steam, old symlink — plus extra libraries
  local roots=(
    "$HOME/.steam/steam"
    "$HOME/.local/share/Steam"
    "$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam"
    "$HOME/.steam/root"
  )
  local root g vdf lib
  for root in "${roots[@]}"; do
    g="$root/steamapps/common/Sandustry"
    [ -d "$g/resources" ] && { echo "$g"; return; }
    vdf="$root/steamapps/libraryfolders.vdf"
    [ -f "$vdf" ] || continue
    while IFS= read -r lib; do
      g="$lib/steamapps/common/Sandustry"
      [ -d "$g/resources" ] && { echo "$g"; return; }
    done < <(grep -o '"path"[[:space:]]*"[^"]*"' "$vdf" | sed 's/.*"path"[[:space:]]*"//; s/"$//')
  done
}

find_bin() {
  # the game executable — NOT the .so libs / crashpad helpers / chrome-sandbox
  local g="$1" f b
  for f in "$g/sandustry" "$g/Sandustry" "$g/sandustry.x86_64" "$g/Sandustry.x86_64"; do
    [ -f "$f" ] && [ -x "$f" ] && { echo "$f"; return; }
  done
  for f in "$g"/*; do
    [ -f "$f" ] && [ -x "$f" ] || continue
    b="$(basename "$f")"
    case "$b" in *.so|*.so.*|*crashpad*|chrome-sandbox|*.sh|*.dat|*.pak|*.exe|*.dll|*.txt|*.html|*.json|*.bin) continue ;; esac
    # ELF magic bytes
    case "$(head -c4 "$f" 2>/dev/null)" in $'\177ELF') echo "$f"; return ;; esac
  done
}

GAME="${1:-$(find_game)}"
if [ -z "${GAME:-}" ] || [ ! -d "$GAME/resources" ]; then
  msg "ERROR: Sandustry not found. Run with the game folder as argument:" \
      "错误：找不到 Sandustry。请按以下格式指定游戏目录后重试。"
  echo "  bash $0 /path/to/steamapps/common/Sandustry"
  exit 1
fi

BIN="$(find_bin "$GAME")"
msg "=== SandTogether installer (Linux) ===" "=== SandTogether 安装程序（Linux）==="
msg "Game: $GAME" "游戏路径：$GAME"
if [ -n "${BIN:-}" ]; then
  msg "Runtime: $BIN (the game's own Electron)" "运行环境：$BIN（游戏自带的 Electron）"
  ELECTRON_RUN_AS_NODE=1 "$BIN" "$DIR/install.js" "$GAME"
elif command -v node >/dev/null 2>&1; then
  # No Linux game binary (e.g. playing the Windows build through Proton) —
  # fall back to system Node. The patched game still runs fine under Proton.
  node_path="$(command -v node)"
  msg "Runtime: system node ($node_path) — no native game binary found (Proton?)" \
      "未找到 Linux 版游戏程序（可能使用了 Proton），将使用系统的 Node.js（$node_path）。"
  node "$DIR/install.js" "$GAME"
else
  msg "ERROR: no game executable found in $GAME and no 'node' on this system." \
      "错误：在 $GAME 中找不到游戏程序，系统中也找不到 node 命令。"
  msg "Install Node.js (e.g. 'sudo apt install nodejs') and re-run, or send" \
      "请先安装 Node.js（例如运行 sudo apt install nodejs），再重新运行安装程序。"
  msg "a screenshot of 'ls -l' of that folder to the mod author for help." \
      "也可以在游戏目录下运行 ls -l，将结果截图发给模组作者寻求帮助。"
  exit 1
fi
