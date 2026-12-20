'use strict';
const { copyFile } = require('node:fs/promises');
const { canAutoUpdate, isPrerelease, backupPath } = require('./updater-policy.cjs');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 30 * 60 * 1000;
const FIRST_CHECK_MS = 12 * 1000;

// Dependencies are injectable so policy, failures and the backup/quit race
// can be exercised without installing Electron or contacting GitHub.
function createUbuntuUpdateService({
  app, updater, appImage = process.env.APPIMAGE, platform = process.platform,
  testMode = false, log = console, backup = copyFile,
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
  let downloadSeen = false;
  const message = (level, text) => {
    const write = typeof log[level] === 'function' ? log[level] : log.log;
    if (typeof write === 'function') write.call(log, `[Mon Planning updater] ${text}`);
  };

  updater.on('error', error => message('warn', `Mise à jour indisponible : ${error?.message || 'erreur inconnue'}`));
  updater.on('update-available', info => message('info', `Version ${info?.version || 'nouvelle'} detectee; telechargement automatique.`));
  updater.on('update-not-available', () => message('info', 'Application a jour.'));
  updater.on('update-downloaded', async info => {
    if (downloadSeen) return;
    downloadSeen = true;
    try {
      await backup(appImage, backupPath(appImage));
      // electron-updater validates the package using the update manifest's
      // sha512; the old AppImage backup stays alongside the installed app.
      updater.autoInstallOnAppQuit = true;
      message('info', `Version ${info?.version || 'nouvelle'} prete; installation a la fermeture.`);
    } catch (error) {
      downloadSeen = false;
      updater.autoInstallOnAppQuit = false;
      message('error', `Installation reportee : sauvegarde AppImage impossible (${error?.message || error}).`);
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

module.exports = { createUbuntuUpdateService, startUbuntuUpdater };
