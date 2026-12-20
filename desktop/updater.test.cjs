'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { canAutoUpdate, isPrerelease, backupPath } = require('./updater-policy.cjs');
const { createUbuntuUpdateService } = require('./updater.cjs');
const image = '/home/test/Applications/Mon-Planning.AppImage';
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(overrides = {}) {
  const updater = new EventEmitter();
  let checks = 0;
  let tick = 1_000_000;
  const tasks = [];
  updater.checkForUpdates = async () => { checks += 1; };
  const service = createUbuntuUpdateService({
    app: { isPackaged: true, getVersion: () => '1.0.0-rc.7' },
    updater, platform: 'linux', appImage: image,
    backup: async () => {},
    timers: {
      setTimeout: fn => { tasks.push(fn); return { unref() {} }; },
      setInterval: fn => { tasks.push(fn); return { unref() {} }; },
    },
    now: () => tick,
    log: { log() {}, info() {}, warn() {}, error() {} },
    ...overrides,
  });
  return { updater, service, tasks, checks: () => checks, advance: ms => { tick += ms; } };
}

test('enable only a packaged, stable-name Linux AppImage', () => {
  assert.equal(canAutoUpdate({ platform: 'linux', packaged: true, appImage: image }), true);
  assert.equal(canAutoUpdate({ platform: 'win32', packaged: true, appImage: image }), false);
  assert.equal(canAutoUpdate({ platform: 'linux', packaged: false, appImage: image }), false);
  assert.equal(canAutoUpdate({ platform: 'linux', packaged: true, appImage: '/tmp/Mon-Planning-1.0.0-rc.7-x86_64.AppImage' }), false);
  assert.equal(canAutoUpdate({ platform: 'linux', packaged: true, appImage: image, testMode: true }), false);
  assert.equal(canAutoUpdate({ platform: 'linux', packaged: true, appImage: 'relative.AppImage' }), false);
});

test('recognize RC but not stable', () => {
  assert.equal(isPrerelease('1.0.0-rc.7'), true);
  assert.equal(isPrerelease('1.0.0'), false);
  assert.equal(backupPath(image), `${image}.previous`);
});

test('download is automatic, installation waits for successful backup', async () => {
  let finishBackup;
  const f = fixture({ backup: () => new Promise(resolve => { finishBackup = resolve; }) });
  assert.equal(f.service.enabled, true);
  assert.equal(f.updater.autoDownload, true);
  assert.equal(f.updater.allowPrerelease, true);
  assert.equal(f.updater.allowDowngrade, false);
  assert.equal(f.updater.autoInstallOnAppQuit, false);
  f.updater.emit('update-downloaded', { version: '1.0.0-rc.8' });
  assert.equal(f.updater.autoInstallOnAppQuit, false);
  finishBackup();
  await flush();
  assert.equal(f.updater.autoInstallOnAppQuit, true);
});

test('backup failure never authorizes replacing installed executable', async () => {
  const f = fixture({ backup: async () => { throw Error('disk full'); } });
  f.updater.emit('update-downloaded', { version: '1.0.0-rc.8' });
  await flush();
  assert.equal(f.updater.autoInstallOnAppQuit, false);
});

test('checks are debounced and network errors do not crash the app', async () => {
  const f = fixture();
  await f.service.check();
  await f.service.check();
  assert.equal(f.checks(), 1);
  f.advance(31 * 60 * 1000);
  f.updater.checkForUpdates = async () => { throw Error('offline'); };
  assert.equal(await f.service.check(), false);
});

test('disabled updater does not start timers or requests', () => {
  const f = fixture({ platform: 'win32' });
  assert.equal(f.service.enabled, false);
  assert.equal(f.tasks.length, 0);
});
