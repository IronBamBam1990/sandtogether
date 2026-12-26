// ============================================================================
// SandTogether — co-op multiplayer mod for Sandustry
// Author / Autor: KAMIL PADULA
// Patcher: applies the mod onto the unpacked game copy (resources/app).
// Idempotent — safe to run repeatedly and after every game update.
// Usage: node patch.js <path-to-resources/app> [--report <file.json>] [--wildcard]
// ============================================================================

'use strict';
const fs = require('fs');
const path = require('path');
const engine = require('./st-patch-engine.js');

// Use the same locale as the calling installer. Keep the patch engine and its manifest language-neutral.
const zh = /^zh/i.test(process.env.ST_LANG || process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '');
const msg = (en, cn) => zh ? cn : en;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const REPORT = opt('--report');
// Wildcard adaptation is OPT-IN. It can bind a hook to another function of the same shape (measured on the
// 0.6.1 bundle: the dig hook landed on a different symbol), and a wrong hook is worse than a reported miss.
// Use check-anchors.js --emit to get reviewed variants for a new build instead.
const WILDCARD = args.includes('--wildcard') || process.env.ST_WILDCARD === '1';
const APP = args.find((a) => !a.startsWith('--'));
const SRC = __dirname;
if (!APP) { console.error(msg('Usage: node patch.js <path-to-resources/app> [--report <file.json>] [--wildcard]',
      '用法：node patch.js <resources/app 的路径> [--report <file.json>] [--wildcard]')); process.exit(1); }

const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, s) => fs.writeFileSync(p, s, 'utf8');
let changes = 0;
const done = (name) => { changes++; console.log('  [+]', name); };
const skip = (name) => console.log('  [=]', name, msg('(already applied)', '（已应用）'));
// install.ps1 reads this file to know the patcher really ran (and how it went)
const report = (o) => { if (REPORT) try { write(REPORT, JSON.stringify(o)); } catch (e) { console.error(msg('report:', '补丁报告：'), e.message); } };

console.log(msg('SandTogether patcher - target:', 'SandTogether 补丁安装目录：'), APP);
report({ ran: true });
if (!fs.existsSync(path.join(APP, 'main.js'))) { console.error(msg('ERROR: main.js not found in ' + APP, '错误：在 ' + APP + ' 中找不到 main.js。')); report({ ran: true, ok: false, error: msg('main.js not found', '找不到 main.js') }); process.exit(1); }

// 1. Copying mod files
for (const [from, to] of [['sandtogether.js', 'dist/js/sandtogether.js'], ['st-main.js', 'st-main.js'], ['st-patch-engine.js', 'st-patch-engine.js']]) {
  fs.copyFileSync(path.join(SRC, from), path.join(APP, to));
  done(msg(to + ' copied', '已复制 ' + to));
}

// 2. index.html — tag <script> przed bundle.js
{
  const p = path.join(APP, 'dist/index.html');
  let s = read(p);
  if (s.includes('js/sandtogether.js')) skip('index.html');
  else {
    s = s.replace('<script type="module" src="js/bundle.js"></script>',
      '<script src="js/sandtogether.js"></script>\n    <script type="module" src="js/bundle.js"></script>');
    if (!s.includes('js/sandtogether.js')) { console.error(msg('ERROR: index.html anchor not found', '错误：在 index.html 中找不到脚本插入位置。')); process.exit(1); }
    write(p, s);
    done(msg('index.html: script tag', 'index.html：添加脚本标签'));
  }
}

let bundleRes = null;
// 3. bundle.js — hooks (multi-version: variants from patches.json, see st-patch-engine.js)
{
  const p = path.join(APP, 'dist/js/bundle.js');
  const defs = JSON.parse(read(path.join(SRC, 'patches.json')));
  const res = engine.patchBundleFile(p, defs, { wildcard: WILDCARD });
  if (res.fhAlias && res.fhAlias !== 'ie') console.log(msg('  [i] FH module alias in this build: "' + res.fhAlias + '" (re-minified bundle - anchors rewritten from "ie.FH")', '  [i] 当前版本的 FH 模块别名为“' + res.fhAlias + '”，已相应调整 ie.FH 的匹配规则。'));
  if (res.wildcardDropped) console.warn(msg('  [!] auto-adapted hooks broke the bundle syntax - applied without them',
      '  [!] 自动适配的补丁会导致语法错误，已跳过这些补丁并应用其余补丁。'));
  const hookNames = new Map(defs.bundle.map((pt) => [pt.id, pt.nameZh]));
  for (const r of res.results) {
    const name = (zh && hookNames.get(r.id)) || r.name;
    if (r.ambiguous) console.error(msg('ERROR: variant "' + name + '" occurrences>1 (' + r.ambiguous + 'x)', '错误：“' + name + '”匹配到 ' + r.ambiguous + ' 处代码，无法确定补丁位置。'));
    if (r.status === 'applied') done('bundle.js: ' + name);
    else if (r.status === 'already') skip('bundle.js ' + name);
    else if (r.status === 'wildcard') { changes++; console.log('  [~] bundle.js: ' + name + msg(' (auto-adapted from variant ' + r.variant + ': ', '（自动适配自方案 ' + r.variant + '：') + Object.entries(r.map).map(([a, b]) => a + '->' + b).join(' ') + msg(')', '）')); }
    else if (r.critical) console.error(msg('  [X] CRITICAL hook "' + name + '" did not match - this game build is not supported yet', '  [X] 关键补丁“' + name + '”未找到匹配的代码，模组暂不支持此游戏版本。'));
    else console.warn(msg('  [!] skipped (feature unavailable on this game build): ', '  [!] 已跳过当前游戏版本不支持的功能：') + name);
  }
  if (res.error) {
    const error = res.error.replace(/^patched bundle does not parse: /, msg('patched bundle does not parse: ', '应用补丁后无法解析 bundle.js：'));
    console.error(msg('ERROR: ', '错误：') + error + msg(' - bundle.js left unpatched', '，未修改 bundle.js'));
    report({ ran: true, ok: false, error });
    process.exit(1);
  }
  if (res.featureMiss > 8) {
    console.error(msg('  WARNING: ' + res.featureMiss + ' hooks did not match this game build - the game is likely NEWER than the mod.', '  警告：有 ' + res.featureMiss + ' 个补丁未能匹配当前游戏版本。游戏可能已更新，模组尚未适配。'));
    console.error(msg('  Co-op will connect, but many tools will NOT sync. Update the mod (Workshop) and run the installer again.',
      '  仍可联机，但多种工具的操作无法同步。请在创意工坊更新模组，再重新运行安装程序。'));
  }
  if (res.criticalFail) {
    const reason = msg('unsupported game build (even after adapting the module alias "' + (res.fhAlias || '?') + '"). Mod supports game: ' + defs.supportedVersions.join(', ') + '. Your game may have updated - watch the Workshop page for a mod update.', '即使调整了模块别名（' + (res.fhAlias || '?') + '），关键补丁仍无法匹配当前游戏版本。模组支持的版本：' + defs.supportedVersions.join('、') + '。游戏可能已自动更新，请留意创意工坊的模组更新。');
    console.error(msg('ERROR: ', '错误：') + reason);
    report({ ran: true, ok: false, critical: true, error: reason });
    process.exit(1);
  }
  bundleRes = res;
}

// 4. preload.js — bridge sieciowy
{
  const p = path.join(APP, 'preload.js');
  let s = read(p);
  // the bridge is REPLACED between markers (not just appended) — otherwise old installations
  // are left without new IPC methods (e.g. hostDirect from 0.9.79).
  const BRIDGE_START = '// --- SandTogether by Kamil Padula: network bridge (appended by patch.js) ---';
  const BRIDGE_END = '// --- /SandTogether ---';
  const fresh = read(path.join(SRC, 'st-preload-append.js'));
  const i0 = s.indexOf(BRIDGE_START), i1 = s.indexOf(BRIDGE_END);
  if (i0 >= 0 && i1 > i0) {
    const cur = s.slice(i0, i1 + BRIDGE_END.length);
    const want = fresh.slice(fresh.indexOf(BRIDGE_START));
    if (cur.trim() === want.trim()) skip('preload.js');
    else { write(p, s.slice(0, i0) + want.trim() + s.slice(i1 + BRIDGE_END.length)); done(msg('preload.js: bridge updated', 'preload.js：已更新网络桥接组件')); }
  }
  else if (s.includes('sandtogetherNet')) skip('preload.js');
  else {
    s += '\n' + read(path.join(SRC, 'st-preload-append.js'));
    write(p, s);
    done(msg('preload.js: sandtogetherNet bridge', 'preload.js：添加 sandtogetherNet 网络桥接组件'));
  }
}

// 5. main.js — networking initialisation (block between markers, replaced on every patch)
{
  const p = path.join(APP, 'main.js');
  let s = read(p);
  const MARK_A = '// --- SandTogether init ---';
  const MARK_B = '// --- /SandTogether init ---';
  const block = `\n\n${MARK_A}\ntry {\n  const _stUd = process.argv.find((a) => a.startsWith('--st-userdata='));\n  if (_stUd) { app.setPath('userData', _stUd.split('=')[1]); console.log('[SandTogether] userData override:', _stUd.split('=')[1]); }\n} catch (e) { console.error('[SandTogether] userdata error:', e); }\ntry {\n  app.whenReady().then(() => {\n    try { require('./st-main.js').init({ getMainWindow: () => mainWindow }); }\n    catch (e) { console.error('[SandTogether] init error:', e); }\n  });\n} catch (e) { console.error('[SandTogether] bootstrap error:', e); }\n${MARK_B}\n`;
  const ia = s.indexOf(MARK_A);
  if (ia !== -1) {
    const ib = s.indexOf(MARK_B);
    s = s.slice(0, ia).replace(/\n+$/, '') + s.slice(ib + MARK_B.length);
  }
  // also remove the old v1 block without markers
  s = s.replace(/\n\/\/ --- SandTogether init \(appended by patch\.js\) ---[\s\S]*?\/\/ --- \/SandTogether ---\n/, '\n');
  s += block;
  write(p, s);
  done(msg('main.js: init block', 'main.js：添加初始化代码'));
}

// 6. main.js — bypass single-instance lock w trybie testowym (--st-*)
{
  const p = path.join(APP, 'main.js');
  let s = read(p);
  const anchor = 'const gotTheLock = app.requestSingleInstanceLock();';
  const patched = "const gotTheLock = process.argv.some((a) => a.startsWith('--st-')) ? true : app.requestSingleInstanceLock();";
  if (s.includes(patched)) skip(msg('main.js single-instance bypass', 'main.js：允许同时运行多个游戏实例'));
  else if (s.includes(anchor)) { s = s.replace(anchor, patched); write(p, s); done(msg('main.js: single-instance bypass', 'main.js：已允许同时运行多个游戏实例')); }
  else { console.error(msg('ERROR: single-instance anchor not found', '错误：找不到限制游戏多开的代码。')); process.exit(1); }
}


// 7. logger.js — separate log file per instance (co-op diagnostics)
{
  const p = path.join(APP, 'logger.js');
  if (!fs.existsSync(p)) skip(msg('logger.js (brak pliku w tym buildzie)', 'logger.js（此版本无此文件）'));
  else {
    let s = read(p);
    const anchor = "_logFile = path.join(dir, 'main.log')";
    const patched = [
      "/* ST_INSTANCE_LOG */ let _stName = 'main.log'",
      "    try {",
      "      const _lock = path.join(dir, 'st-instance.lock')",
      "      let _busy = false",
      "      try {",
      "        const _pid = parseInt(fs.readFileSync(_lock, 'utf8'), 10)",
      "        if (_pid && _pid !== process.pid) { try { process.kill(_pid, 0); _busy = true } catch (_) {} }",
      "      } catch (_) {}",
      "      if (_busy) _stName = 'main-' + process.pid + '.log'",
      "      else { try { fs.writeFileSync(_lock, String(process.pid)) } catch (_) {} }",
      "    } catch (_) {}",
      "    _logFile = path.join(dir, _stName)",
    ].join('\n');
    if (s.includes('ST_INSTANCE_LOG')) skip(msg('logger.js per-instance', 'logger.js：按游戏实例记录日志'));
    else if (s.includes(anchor)) { s = s.replace(anchor, patched); write(p, s); done(msg('logger.js: per-instance log', 'logger.js：为每个游戏实例单独记录日志')); }
    else console.log(msg('  [!] logger.js: anchor did not match (game build changed) - logs stay shared',
      '  [!] logger.js：游戏版本已变更，未找到匹配的代码。多个游戏实例将继续共用日志。'));
  }
}

// 8. main.js — EARLY block: userData override + log file name (must be BEFORE the game code,
//    because logger resolves the path on the first entry)
{
  const p = path.join(APP, 'main.js');
  let s = read(p);
  const START = '// --- SandTogether early ---';
  const END = '// --- /SandTogether early ---';
  const early = [
    START,
    "try {",
    "  const { app: _a } = require('electron');",
    "  const _ud = process.argv.find((a) => a.startsWith('--st-userdata='));",
    "  if (_ud) _a.setPath('userData', _ud.slice('--st-userdata='.length));",
    "} catch (e) { console.error('[SandTogether] early error:', e); }",
    END,  ].join('\n');
  const i0 = s.indexOf(START), i1 = s.indexOf(END);
  if (i0 >= 0 && i1 > i0) {
    const cur = s.slice(i0, i1 + END.length);
    if (cur.trim() === early.trim()) skip(msg('main.js early block', 'main.js：启动前初始化代码'));
    else { write(p, s.slice(0, i0) + early + s.slice(i1 + END.length)); done(msg('main.js: early block updated', 'main.js：已更新启动前初始化代码')); }
  } else {
    write(p, early + '\n' + s);
    done(msg('main.js: early block (per-instance log)', 'main.js：添加启动前初始化代码，分别记录各实例的日志'));
  }
}

report({ ran: true, ok: true, featureMiss: bundleRes.featureMiss, manifest: bundleRes.manifest });
console.log(msg('Done. Changes:', '补丁已应用，修改项数：'), changes);
