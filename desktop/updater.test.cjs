'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { canAutoUpdate, isPrerelease, backupPath } = require('./updater-policy.cjs');
const { createUbuntuUpdateService, atomicInstall } = require('./updater.cjs');

const image = path.join(os.homedir(), 'Applications', 'Mon-Planning.AppImage');
const update = {
  version: '1.0.0-rc.10',
  downloadedFile: path.join(os.tmpdir(), 'candidate.AppImage'),
  files: [{ url: 'candidate.AppImage', sha512: 'test-hash' }],
};

function fixture(overrides = {}) {
  const updater = new EventEmitter();
  const app = new EventEmitter();
  app.isPackaged = true;
  app.getVersion = () => '1.0.0-rc.9';
  let checks = 0;
  let tick = 1000000;
  const tasks = [];
  const installs = [];
  updater.checkForUpdates = async () => { checks++; };
  const service = createUbuntuUpdateService({
    app, updater, platform: 'linux', appImage: image,
    install: (...args) => installs.push(args),
    timers: {
      setTimeout: fn => { tasks.push(fn); return { unref() {} }; },
      setInterval: fn => { tasks.push(fn); return { unref() {} }; },
    },
    now: () => tick,
    log: { log() {}, info() {}, warn() {}, error() {} },
    ...overrides,
  });
  return { app, updater, service, installs, tasks,
    checks: () => checks, advance: ms => { tick += ms; } };
}

test('only the personal installed Linux AppImage is eligible', () => {
  const options = { platform: 'linux', packaged: true, appImage: image };
  assert.equal(canAutoUpdate(options), true);
  assert.equal(canAutoUpdate({ ...options, platform: 'win32' }), false);
  assert.equal(canAutoUpdate({ ...options, packaged: false }), false);
  assert.equal(canAutoUpdate({ ...options, testMode: true }), false);
  assert.equal(canAutoUpdate({ ...options,
    appImage: path.join(os.tmpdir(), 'Mon-Planning.AppImage') }), false);
});

test('release policy and backup path', () => {
  assert.equal(isPrerelease('1.0.0-rc.9'), true);
  assert.equal(isPrerelease('1.0.0'), false);
  assert.equal(backupPath(image), `${image}.previous`);
});

test('automatic download but installation only on quit', () => {
  const f = fixture();
  assert.equal(f.updater.autoDownload, true);
  assert.equal(f.updater.autoInstallOnAppQuit, false);
  assert.equal(f.updater.allowPrerelease, true);
  assert.equal(f.updater.allowDowngrade, false);
  f.updater.emit('update-downloaded', update);
  assert.equal(f.installs.length, 0);
  f.app.emit('will-quit');
  assert.deepEqual(f.installs, [[update.downloadedFile, image, 'test-hash']]);
  f.app.emit('will-quit');
  assert.equal(f.installs.length, 1);
});

test('incomplete metadata prevents installation', () => {
  const f = fixture();
  f.updater.emit('update-downloaded', { version: '1.0.0-rc.10' });
  f.app.emit('will-quit');
  assert.equal(f.installs.length, 0);
});

test('installation failure does not crash shutdown', () => {
  const f = fixture({ install: () => { throw Error('disk full'); } });
  f.updater.emit('update-downloaded', update);
  assert.doesNotThrow(() => f.app.emit('will-quit'));
});

test('atomic replacement preserves the previous executable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-planning-test-'));
  try {
    const source = path.join(dir, 'candidate.AppImage');
    const destination = path.join(dir, 'Mon-Planning.AppImage');
    fs.writeFileSync(source, 'new executable');
    fs.writeFileSync(destination, 'old executable');
    const hash = crypto.createHash('sha512')
      .update('new executable').digest('base64');
    atomicInstall(source, destination, hash);
    assert.equal(fs.readFileSync(destination, 'utf8'), 'new executable');
    assert.equal(fs.readFileSync(backupPath(destination), 'utf8'), 'old executable');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid checksum preserves installed executable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-planning-test-'));
  try {
    const source = path.join(dir, 'candidate.AppImage');
    const destination = path.join(dir, 'Mon-Planning.AppImage');
    fs.writeFileSync(source, 'corrupted executable');
    fs.writeFileSync(destination, 'old executable');
    assert.throws(() => atomicInstall(source, destination, 'invalid-hash'));
    assert.equal(fs.readFileSync(destination, 'utf8'), 'old executable');
    assert.equal(fs.existsSync(backupPath(destination)), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('missing update file preserves installed executable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-planning-test-'));
  try {
    const destination = path.join(dir, 'Mon-Planning.AppImage');
    fs.writeFileSync(destination, 'old executable');
    assert.throws(() => atomicInstall(
      path.join(dir, 'missing.AppImage'), destination, 'hash'));
    assert.equal(fs.readFileSync(destination, 'utf8'), 'old executable');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checks are debounced and offline errors are handled', async () => {
  const f = fixture();
  await f.service.check();
  await f.service.check();
  assert.equal(f.checks(), 1);
  f.advance(31 * 60 * 1000);
  f.updater.checkForUpdates = async () => { throw Error('offline'); };
  assert.equal(await f.service.check(), false);
});

test('disabled updater starts no timers', () => {
  const f = fixture({ platform: 'win32' });
  assert.equal(f.service.enabled, false);
  assert.equal(f.tasks.length, 0);
});