'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

// Exercise the renderer's real strings without launching Electron or starting network timers.
const source = fs.readFileSync(path.join(__dirname, '../../src/sandtogether.js'), 'utf8');
const strings = source.slice(source.indexOf('const AUTHOR ='), source.indexOf('const ST = (window.SandTogether'));
function renderer(language, preferred) {
  return vm.runInNewContext(strings + '\n({ LANG, STRINGS, t, submitKey })', {
    window: { electron: { getPreferredSystemLanguagesSync: preferred } }, navigator: { language },
  });
}

test('language selection uses Electron preferences, then the browser, then English', () => {
  assert.equal(renderer('en-US', () => ['zh-Hans-CN']).LANG, 'zh');
  assert.equal(renderer('zh-CN', () => ['pl-PL']).LANG, 'pl');
  assert.equal(renderer('zh-CN', () => { throw new Error('no bridge'); }).LANG, 'zh');
  assert.equal(renderer('zh').LANG, 'zh');
  assert.equal(renderer('fr').LANG, 'en');
});

test('Simplified Chinese covers every English key, argument and placeholder', () => {
  const { STRINGS: { en, zh }, t } = renderer('zh-CN');
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  const slots = (s) => (s.match(/\{\d+\}/g) || []).sort();
  for (const [key, value] of Object.entries(en)) {
    assert.equal(typeof zh[key], typeof value, key);
    if (typeof value === 'function') {
      assert.equal(zh[key].length, value.length, key);
      const args = Array.from({ length: value.length }, (_, i) => 713 + i);
      for (const arg of args) assert.ok(t(key, ...args).includes(String(arg)), key);
    } else {
      assert.ok(zh[key].trim(), key);
      assert.deepEqual(slots(zh[key]), slots(value), key);
    }
  }
  assert.match(t('reconnecting', 3), /第 3 次/);
  assert.doesNotMatch(t('sync_down', 20, 5, 0), /剩余/);
  assert.match(t('sync_down', 20, 5, 12), /剩余 12 个区块/);
  assert.equal(t('lobby_mask', '123'), '房间号：●●●●●●…123 📋（点击复制）');
  assert.match(t('tf_deploy_host'), /房主/);
  assert.notEqual(t('joining_lobby'), t('creating_lobby'));
});

test('known join errors are translated and unknown details survive', () => {
  const { t } = renderer('zh-CN');
  assert.match(t('error', 'host refused the session code — paste the full address including /code'), /连接码/);
  assert.match(t('error', 'Steam client niedostępny'), /Steam 客户端/);
  assert.match(t('error', 'connect ECONNREFUSED 192.168.0.10:27777'), /连接被拒绝.*ECONNREFUSED/);
  assert.match(t('error', 'other detail'), /other detail/);
  assert.equal(renderer('en').t('error', 'handshake failed'), 'Error: handshake failed');
});

test('Enter confirms IME input without submitting a chat or address', () => {
  const { submitKey } = renderer('zh-CN');
  assert.equal(submitKey({ key: 'Enter', isComposing: true }), false);
  assert.equal(submitKey({ key: 'Enter', keyCode: 229 }), false);
  assert.equal(submitKey({ key: 'Enter' }), true);
  assert.equal(submitKey({ key: 'a' }), false);
});

test('patch descriptions cover every hook and patcher honors the installer language', () => {
  const { bundle } = require('../../src/patches.json');
  for (const item of bundle) assert.match(item.nameZh, /\p{Script=Han}/u, item.id);
  const usage = (lang) => spawnSync(process.execPath, [path.join(__dirname, '../../src/patch.js')], {
    env: { ...process.env, ST_LANG: lang }, encoding: 'utf8',
  }).stderr;
  assert.match(usage('zh_CN.UTF-8'), /^用法：/);
  assert.match(usage('en'), /^Usage: /);
});
