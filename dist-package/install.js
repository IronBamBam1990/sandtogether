// ============================================================================
// SandTogether — co-op multiplayer mod for Sandustry (macOS + Linux installer)
// Runs under plain Node OR under the game's own Electron binary via
// ELECTRON_RUN_AS_NODE=1 (see install.command / install-linux.sh) —
// no dependencies either way.
//
// Mirrors install.ps1: locate game -> close it -> extract app.asar fresh ->
// sideline app.asar -> run src/patch.js on the unpacked app.
// Idempotent; re-run after every game or mod update.
// Usage: install.js [path-to-Sandustry.app | path-to-game-folder]
// ============================================================================
'use strict';
// Under ELECTRON_RUN_AS_NODE, Electron wraps fs so any path containing
// ".asar" is read as an archive member, not a file. Disable that — this
// script must treat app.asar as a plain file (read, rename, delete).
process.noAsar = true;
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

// The launchers pass ST_LANG to both this installer and patch.js. Also support direct Node invocations.
const zh = /^zh/i.test(process.env.ST_LANG || process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '');
const msg = (en, cn) => zh ? cn : en;

function fail(reason) {
  console.error(msg('\nERROR: ', '\n错误：') + reason);
  console.error(msg('Send a screenshot of this window to the mod author for help.', '如需帮助，请将此窗口的截图发给模组作者。'));
  process.exit(1);
}

// --- 1. Locate the game bundle ----------------------------------------------
// macOS: the game is Sandustry.app; Linux: a plain folder with resources/.
const IS_MAC = process.platform === 'darwin';

function gameValid(dir) {
  if (IS_MAC) return fs.existsSync(path.join(dir, 'Contents/MacOS/Sandustry'));
  return fs.existsSync(path.join(dir, 'resources', 'app.asar')) ||
         fs.existsSync(path.join(dir, 'resources', 'app.asar.bak')) ||
         fs.existsSync(path.join(dir, 'resources', 'app'));
}

function findGame() {
  const arg = process.argv[2];
  if (arg) {
    if (gameValid(arg)) return arg;
    fail(msg('No Sandustry at ' + arg, '在 ' + arg + ' 中找不到 Sandustry。'));
  }
  const roots = IS_MAC
    ? [path.join(os.homedir(), 'Library/Application Support/Steam')]
    : [ // classic install, XDG, Flatpak, old symlink — first hit wins
        path.join(os.homedir(), '.steam/steam'),
        path.join(os.homedir(), '.local/share/Steam'),
        path.join(os.homedir(), '.var/app/com.valvesoftware.Steam/.local/share/Steam'),
        path.join(os.homedir(), '.steam/root'),
      ];
  const sub = IS_MAC ? 'steamapps/common/Sandustry/Sandustry.app' : 'steamapps/common/Sandustry';
  const candidates = [];
  for (const root of roots) {
    candidates.push(path.join(root, sub));
    const vdf = path.join(root, 'steamapps/libraryfolders.vdf');
    if (!fs.existsSync(vdf)) continue;
    for (const m of fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"(.+?)"/g)) {
      candidates.push(path.join(m[1], sub));
    }
  }
  for (const c of candidates) if (gameValid(c)) return c;
  fail(msg('Sandustry not found. Checked:\n  ', '在以下位置均未找到 Sandustry：\n  ') + candidates.join('\n  ') +
       msg('\nPass the path explicitly: install.js ', '\n请手动指定游戏路径：install.js ') +
       (IS_MAC ? '/path/to/Sandustry.app' : '/path/to/steamapps/common/Sandustry'));
}

const gameApp = findGame();
const res = IS_MAC ? path.join(gameApp, 'Contents/Resources') : path.join(gameApp, 'resources');
console.log(msg('Game: ', '游戏路径：') + gameApp);

// --- 2. Close the game -------------------------------------------------------
if (IS_MAC) {
  spawnSync('pkill', ['-x', 'Sandustry']);
} else {
  // Linux: this script RUNS UNDER the game's own binary (ELECTRON_RUN_AS_NODE),
  // so a bare pkill would kill the installer itself — kill only other pids.
  let binName = 'sandustry';
  try {
    for (const name of fs.readdirSync(gameApp)) {
      const st = fs.statSync(path.join(gameApp, name));
      if (st.isFile() && (st.mode & 0o111) && /^sandustry(\.[\w-]+)?$/i.test(name)) { binName = name; break; }
    }
  } catch (e) {}
  const out = spawnSync('pgrep', ['-x', binName], { encoding: 'utf8' });
  for (const p of String(out.stdout || '').trim().split(/\s+/)) {
    const pid = Number(p);
    if (pid && pid !== process.pid && pid !== process.ppid) {
      try { process.kill(pid, 'SIGTERM'); } catch (e) {}
    }
  }
}

// --- 3. Extract app.asar (no-dependency asar reader) --------------------------
// asar layout: u32@4 = header pickle size; u32@12 = JSON length; JSON at 16;
// file offsets are relative to 8 + headerSize. Same math as install.ps1.
function extractAsar(asarPath, outDir, unpackedDir) {
  console.log(msg('Unpacking game code (1-2 minutes)...', '正在解压游戏文件，预计需要 1～2 分钟……'));
  const buf = fs.readFileSync(asarPath);
  const headerSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
  const index = JSON.parse(buf.toString('utf8', 16, 16 + jsonLen));
  const base = 8 + headerSize;
  let extracted = 0;

  (function walk(node, rel) {
    for (const [name, child] of Object.entries(node.files)) {
      const childRel = rel ? path.join(rel, name) : name;
      if (child.files) {
        fs.mkdirSync(path.join(outDir, childRel), { recursive: true });
        walk(child, childRel);
        continue;
      }
      const dest = path.join(outDir, childRel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (child.unpacked) {
        const src = path.join(unpackedDir, childRel);
        if (fs.existsSync(src)) fs.copyFileSync(src, dest);
      } else if (child.link) {
        // rare in this game; keep parity with install.ps1 which skips links
      } else {
        const off = base + Number(child.offset);
        fs.writeFileSync(dest, buf.subarray(off, off + child.size));
        if (child.executable) fs.chmodSync(dest, 0o755);
      }
      if (++extracted % 200 === 0) console.log(msg('  ... ' + extracted + ' files', '  已解压 ' + extracted + ' 个文件……'));
    }
  })(index, '');
  console.log(msg('Unpacked ' + extracted + ' files.', '解压完成，共 ' + extracted + ' 个文件。'));
}

// app.asar PRESENT = fresh install OR Steam restored/updated it. Re-extract
// fresh so app/ matches the CURRENT build, then sideline the asar so Electron
// loads our patched folder instead of it.
const asar = path.join(res, 'app.asar');
const appDir = path.join(res, 'app');
if (fs.existsSync(asar)) {
  if (fs.existsSync(appDir)) {
    console.log(msg('Steam replaced app.asar - re-extracting fresh to match current build...',
                    'Steam 已替换 app.asar，正在重新解压当前版本的游戏文件……'));
    fs.rmSync(appDir, { recursive: true, force: true });
  }
  extractAsar(asar, appDir, path.join(res, 'app.asar.unpacked'));
  fs.rmSync(asar + '.bak', { force: true });
  fs.renameSync(asar, asar + '.bak');
} else if (!fs.existsSync(path.join(appDir, 'main.js'))) {
  if (fs.existsSync(asar + '.bak')) {
    extractAsar(asar + '.bak', appDir, path.join(res, 'app.asar.unpacked'));
  } else {
    fail(msg('app.asar not found in ' + res + ' (Steam: verify integrity of game files first)',
             '在 ' + res + ' 中找不到 app.asar。请先在 Steam 中验证游戏文件的完整性。'));
  }
}

// --- 3b. start from a pristine bundle.js --------------------------------------
// The installer patches bundle.js IN PLACE, so every subsequent run used to find its own earlier
// patches already there, and patches.json would have had to carry anchor variants "per mod version"
// on top of the per-game-version ones. Instead we keep a pristine copy next to it and start from
// that copy every time. When Steam replaces app.asar the "app" folder is unpacked again, so the
// pristine copy disappears with it and is recreated from the current build.
{
  const bjs = path.join(appDir, 'dist', 'js', 'bundle.js');
  const borig = bjs + '.orig';
  if (fs.existsSync(bjs)) {
    if (fs.existsSync(borig)) {
      fs.copyFileSync(borig, bjs);
      console.log(msg('[i] bundle.js restored from the pristine copy', '[i] 已从原始备份还原 bundle.js。'));
    } else if (fs.readFileSync(bjs, 'utf8').includes('window.SandTogether')) {
      // the state from before this change: bundle already patched, no pristine copy yet
      if (fs.existsSync(asar + '.bak')) {
        console.log(msg('[i] bundle.js was already patched and there is no pristine copy - unpacking a clean one from app.asar.bak...',
                        '[i] bundle.js 已打过补丁，但找不到原始备份。正在从 app.asar.bak 中提取原文件……'));
        extractAsar(asar + '.bak', appDir, path.join(res, 'app.asar.unpacked'));
        fs.copyFileSync(bjs, borig);
      } else {
        console.log(msg('[!] bundle.js is patched, no pristine copy and no app.asar.bak - verify the game files and run it again',
                        '[!] bundle.js 已打过补丁，但找不到原始备份和 app.asar.bak。请在 Steam 中验证游戏文件的完整性后重新安装模组。'));
      }
    } else {
      fs.copyFileSync(bjs, borig);
      console.log(msg('[i] pristine bundle.js copy saved', '[i] 已备份原始的 bundle.js 文件。'));
    }
  }
}

// --- 4. Version check ---------------------------------------------------------
const SRC = path.join(__dirname, 'src');
// MOD version from the installed files - shows at once when Steam served up a stale copy.
// Printed outside the game-version block so an unreadable package.json does not hide it.
try {
  const mv = /const VER = "([^"]+)"/.exec(fs.readFileSync(path.join(SRC, 'sandtogether.js'), 'utf8').slice(0, 4000));
  if (mv) console.log(msg('Mod version: ' + mv[1] + '   (installing from ' + __dirname + ')',
                          '模组版本：' + mv[1] + '（安装来源：' + __dirname + '）'));
} catch (e) {}
try {
  const gv = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version;
  const sup = JSON.parse(fs.readFileSync(path.join(SRC, 'patches.json'), 'utf8')).supportedVersions;
  console.log(msg('Game build: ' + gv + ' (mod supports: ' + sup.join(', ') + ')',
                  '游戏版本：' + gv + '（模组支持的版本：' + sup.join('、') + '）'));
} catch (e) {}

// --- 5. Patch (reuses the cross-platform patcher) -----------------------------
const r = spawnSync(process.execPath, [path.join(SRC, 'patch.js'), appDir], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});
if (r.status !== 0) {
  console.error('');
  console.error(msg('If the message above says the game build is not supported, try this:',
                    '如果上方提示不支持当前游戏版本，请按以下步骤操作。'));
  console.error(msg('  1. Make sure the mod is up to date: launch the game once through Steam so it\n' +
                    '     downloads the newest Workshop version, then run this installer again.',
                    '  1. 通过 Steam 启动一次游戏，等创意工坊下载最新版模组后，重新运行安装程序。'));
  console.error(msg('  2. Still failing? Clean reinstall: Steam -> Sandustry -> Properties ->\n' +
                    '     Installed Files -> Verify integrity, then DELETE the folder\n' +
                    '     ' + appDir + ' and run this installer again.',
                    '  2. 如果仍然失败，请在 Steam 库中右键单击 Sandustry，选择“属性”→“已安装文件”→“验证游戏文件的完整性”。\n' +
                    '     验证完成后，删除以下文件夹，再重新运行安装程序：\n     ' + appDir));
  fail(msg('patch.js failed (see messages above)', '运行 patch.js 失败，详情见上方提示。'));
}

console.log(msg('\n=== DONE! SandTogether installed. ===', '\n=== SandTogether 安装完成！==='));
if (IS_MAC) {
  console.log(msg('Launch via SandTogether-Launch.command (or Steam; if Steam restores\n' +
                  'app.asar the game runs unmodded - the launcher guards against that).',
                  '建议用 SandTogether-Launch.command 启动游戏。它会在 Steam 还原 app.asar 后自动重装模组。\n' +
                  '也可以从 Steam 直接启动，但如果 app.asar 已还原，模组就不会生效。'));
} else {
  console.log(msg('Launch Sandustry from Steam as usual - the SandTogether panel\n' +
                  'appears in the top-right corner. After a GAME update Steam restores\n' +
                  'app.asar and the game runs unmodded - just re-run install-linux.sh.',
                  '从 Steam 启动 Sandustry 后，右上角会显示 SandTogether 面板。\n' +
                  '游戏更新后，Steam 会还原 app.asar，导致模组失效。重新运行 install-linux.sh 即可。'));
}
const uninstallDir = IS_MAC ? 'Contents/Resources/app' : 'resources/app';
console.log(msg('Uninstall: Steam -> Sandustry -> Properties -> Installed Files ->\n' +
                'Verify integrity, then delete ' + uninstallDir + '.',
                '卸载模组：在 Steam 库中右键单击 Sandustry，选择“属性”→“已安装文件”→“验证游戏文件的完整性”。\n' +
                '验证完成后，删除 ' + uninstallDir + ' 文件夹。'));
