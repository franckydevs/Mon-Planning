'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function atomicInstall(source, destination, expectedHash) {
  if (!path.isAbsolute(source) || source === destination) {
    throw new Error('Invalid update path');
  }
  if (typeof expectedHash !== 'string' || !expectedHash) {
    throw new Error('Missing update checksum');
  }

  const temporary = fs.mkdtempSync(
    path.join(path.dirname(destination), '.mon-planning-')
  );
  const staged = path.join(temporary, 'update.AppImage');
  const previous = path.join(temporary, 'previous.AppImage');

  try {
    fs.copyFileSync(source, staged);
    const actualHash = crypto.createHash('sha512')
      .update(fs.readFileSync(staged)).digest('base64');

    if (actualHash !== expectedHash) {
      throw new Error('Update checksum mismatch');
    }

    fs.chmodSync(staged, 0o755);
    fs.copyFileSync(destination, previous);
    fs.chmodSync(previous, 0o755);
    fs.renameSync(previous, backupPath(destination));
    fs.renameSync(staged, destination);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
const { canAutoUpdate, isPrerelease, backupPath } = require('./updater-policy.cjs');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 30 * 60 * 1000;
const FIRST_CHECK_MS = 12 * 1000;

// Dependencies are injectable so policy, failures and the backup/quit race
// can be exercised without installing Electron or contacting GitHub.
function createUbuntuUpdateService({
  app, updater, appImage = process.env.APPIMAGE, platform = process.platform,
  testMode = false, log = console, install = atomicInstall,
  timers = { setTimeout, setInterval }, now = Date.now,
}) {
  if (!canAutoUpdate({ platform, packaged: app.isPackaged, appImage, testMode })) {
    return { enabled: false, check: () => Promise.resolve(false) };
  }

  updater.autoDownload = true;
  // Do not install a downloaded update until the preceding AppImage has been
  // backed up. In particular, closing the window during copy must be safe.
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = isPrerelease(app.getVersion());
  updater.allowDowngrade = false;

  let checking = false;
  let lastCheck = -Infinity;
  let pending = null;
  const message = (level, text) => {
    const write = typeof log[level] === 'function' ? log[level] : log.log;
    if (typeof write === 'function') write.call(log, `[Mon Planning updater] ${text}`);
  };

  updater.on('error', error => message('warn', `Mise ÃƒÂ  jour indisponible : ${error?.message || 'erreur inconnue'}`));
  updater.on('update-available', info => message('info', `Version ${info?.version || 'nouvelle'} detectee; telechargement automatique.`));
  updater.on('update-not-available', () => message('info', 'Application a jour.'));
  updater.on('update-downloaded', info => {
    const file = info?.files?.find(item =>
      typeof item.url === 'string' &&
      item.url.endsWith('.AppImage')
    );
    if (!info?.downloadedFile || !file?.sha512) {
      message('error', 'Update metadata incomplete.');
      return;
    }
    pending = {
      source: info.downloadedFile,
      hash: file.sha512,
      version: info.version,
    };
    message('info', `Version ${info.version} prete; installation a la fermeture.`);
  });

  app.on('will-quit', () => {
    if (!pending) return;
    const update = pending;
    pending = null;
    try {
      install(update.source, appImage, update.hash);
      message('info', `Version ${update.version} installee.`);
    } catch (error) {
      message('error', `Installation reportee : ${error.message}`);
    }
  });

  async function check(force = false) {
    const time = now();
    if (checking || (!force && time - lastCheck < MIN_CHECK_GAP_MS)) return false;
    lastCheck = time;
    checking = true;
    try {
      await updater.checkForUpdates();
      return true;
    } catch (error) {
      message('warn', `Verification differee (hors ligne ou serveur indisponible) : ${error?.message || error}`);
      return false;
    } finally {
      checking = false;
    }
  }

  const first = timers.setTimeout(() => { void check(); }, FIRST_CHECK_MS);
  const regular = timers.setInterval(() => { void check(); }, CHECK_EVERY_MS);
  first?.unref?.();
  regular?.unref?.();
  return { enabled: true, check, first, regular };
}

function startUbuntuUpdater(app) {
  const appImage = process.env.APPIMAGE;
  if (!canAutoUpdate({ platform: process.platform, packaged: app.isPackaged,
    appImage, testMode: Boolean(process.env.MON_PLANNING_DISABLE_UPDATES) })) return;
  try {
    // Loaded only from a properly packaged AppImage, never by Vite/Chrome.
    const { autoUpdater } = require('electron-updater');
    return createUbuntuUpdateService({ app, updater: autoUpdater, appImage });
  } catch (error) {
    console.warn('[Mon Planning updater] Initialisation impossible :', error?.message || error);
  }
}

module.exports = { createUbuntuUpdateService, startUbuntuUpdater, atomicInstall };
