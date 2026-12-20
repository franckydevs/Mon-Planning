// Mon Planning Ubuntu launcher: fully local data, opt-in GitHub release updates.
const { startUbuntuUpdater } = require('./updater.cjs');
const { app, BrowserWindow, net, protocol } = require('electron');
const { resolve, sep } = require('node:path');
const { pathToFileURL } = require('node:url');
protocol.registerSchemesAsPrivileged([{ scheme: 'monplanning', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

app.whenReady().then(async () => {
  const root = resolve(__dirname, '..', 'dist');
  protocol.handle('monplanning', async (request) => {
    const requestUrl = new URL(request.url);
    if (requestUrl.hostname !== 'app') return new Response('Not found', { status: 404 });
    let urlPath;
    try { urlPath = decodeURIComponent(requestUrl.pathname); }
    catch { return new Response('Invalid path', { status: 400 }); }
    const target = resolve(root, '.' + urlPath);
    if (target !== root && !target.startsWith(root + sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(target === root ? resolve(root, 'index.html') : target).toString());
  });
  const window = new BrowserWindow({
    width: 1240, height: 840, minWidth: 360, minHeight: 500,
    show: false, backgroundColor: '#f7f6fa',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // The application is fully local; block remote navigation and pop-ups.
  window.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('monplanning://app/')) event.preventDefault(); });
  await window.loadURL('monplanning://app/index.html');
  window.show();
  // Updates run only in the installed, versionless-name Ubuntu AppImage.
  // No prompt, no abrupt restart: download now, replace on normal quit.
  startUbuntuUpdater(app);
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
