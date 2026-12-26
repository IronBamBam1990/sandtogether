"use strict";
// SandTogether is not a Sandkit mod: it patches the game files and is installed by install.bat /
// install.command / install-linux.sh from this folder. This entry exists so the game's own mod list
// and Workshop uploader recognise the folder. Its only job is to tell a player who subscribed but
// has not run the installer yet what to do.
(function () {
  function notice() {
    try {
      if (typeof window === "undefined" || typeof document === "undefined") return;
      if (window.SandTogether || document.getElementById("st-not-installed")) return;
      var box = document.createElement("div");
      box.id = "st-not-installed";
      box.style.cssText = "position:fixed;top:12px;right:12px;z-index:99999;max-width:420px;padding:12px 14px;" +
        "background:rgba(10,22,34,.94);border:1px solid #f6b73c;border-radius:6px;color:#e8f1f8;" +
        "font:13px/1.45 monospace;cursor:pointer";
      var preferred;
      try { preferred = window.electron && window.electron.getPreferredSystemLanguagesSync()[0]; } catch (e) {}
      var zh = /^zh/i.test(preferred || navigator.language || "");
      box.textContent = zh
        ? "SandTogether 已下载，还需要安装。请先退出游戏，" +
          "打开创意工坊中的模组文件夹（steamapps/workshop/content/2764460/3784750764/）。" +
          "Windows 双击 install.bat，macOS 双击 install.command，Linux 在该目录运行 bash install-linux.sh。" +
          "每次游戏更新后，请重新运行安装程序。（点击关闭）"
        : "SandTogether is downloaded but NOT installed yet. Close the game, open the mod's " +
          "Workshop folder (steamapps/workshop/content/2764460/<item id>) and run install.bat " +
          "(macOS: install.command, Linux: bash install-linux.sh). Run it again after every game update. " +
          "(click to hide)";
      box.onclick = function () { box.remove(); };
      (document.body || document.documentElement).appendChild(box);
    } catch (e) {}
  }
  try { setTimeout(notice, 8000); } catch (e) {}
})();
