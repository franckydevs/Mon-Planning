// Mon Planning — verify the active Service Worker, its cache AND real fetches
// through that worker before reporting offline readiness.
export const OFFLINE_LABELS = Object.freeze({
  checking: 'Vérification…',
  ready: 'Prêt hors ligne',
  error: 'Non prêt',
  update: 'Mise à jour disponible',
  desktop: 'Intégré à l’application',
  unavailable: 'Indisponible',
});

export function verifyOfflineCache(worker, timeout = 8000) {
  return new Promise(resolve => {
    if (!worker || typeof MessageChannel === 'undefined') return resolve(null);
    const channel = new MessageChannel();
    let completed = false;
    const complete = result => {
      if (completed) return;
      completed = true;
      clearTimeout(timer);
      channel.port1.close();
      channel.port2.close();
      resolve(result);
    };
    const timer = setTimeout(() => complete(null), timeout);
    channel.port1.onmessage = event => {
      if (event.data?.type === 'MON_PLANNING_OFFLINE_CHECK') {
        const info = event.data;
        complete(info.ready === true && typeof info.version === 'string' && Array.isArray(info.files) ? info : null);
      }
    };
    try {
      worker.postMessage({ type: 'MON_PLANNING_OFFLINE_CHECK' }, [channel.port2]);
    } catch { complete(null); }
  });
}

export async function verifyOfflineResourceFetch(files, version, fetcher = fetch) {
  // The probe URL is not in the server's actual build. The correct SW must
  // serve its cached byte-perfect resource, carrying its private cache marker.
  const essentials = files.filter(file => /\.css$|\.js$/i.test(file));
  if (!essentials.some(file => file.endsWith('.js')) || !essentials.some(file => file.endsWith('.css'))) return false;
  try {
    for (const file of essentials) {
      const url = new URL(file, location.href);
      url.searchParams.set('__mp_offline_probe', version);
      const response = await fetcher(url.href, { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok || response.headers.get('X-Mon-Planning-Cache-Version') !== version) return false;
      if (!(await response.arrayBuffer()).byteLength) return false;
    }
    return true;
  } catch { return false; }
}

// The active Service Worker may be upgraded while the page still runs old JS.
// Never reload a running form without the user's action: data already saved
// in IndexedDB is preserved, but partially typed form fields might not be.
export function showUpdateNotice(newVersion) {
  if (typeof document === 'undefined' || document.getElementById('mon-planning-update-notice')) return;
  const notice = document.createElement('section');
  notice.id = 'mon-planning-update-notice';
  notice.className = 'mp-update-notice';
  notice.setAttribute('role', 'status');
  const text = document.createElement('p');
  text.textContent = `Une nouvelle version de Mon Planning (${newVersion}) est disponible. Enregistrez toute saisie en cours avant d'actualiser.`;
  const actions = document.createElement('div');
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = 'Installer la mise à jour';
  apply.addEventListener('click', () => location.reload());
  const later = document.createElement('button');
  later.type = 'button';
  later.className = 'mp-update-later';
  later.textContent = 'Plus tard';
  later.addEventListener('click', () => notice.remove());
  actions.append(apply, later);
  notice.append(text, actions);
  document.body.append(notice);
}

export function shouldOfferRefresh(workerAppVersion, pageAppVersion) {
  return typeof workerAppVersion === 'string' && typeof pageAppVersion === 'string' &&
    workerAppVersion.length > 0 && pageAppVersion.length > 0 && workerAppVersion !== pageAppVersion;
}

export function watchOfflineReadiness(onState) {
  // Ubuntu AppImage bundles the HTML/CSS/JS inside the app, no SW is required.
  if (location.protocol === 'monplanning:') { onState('desktop'); return; }
  if (import.meta.env?.DEV || !('serviceWorker' in navigator) || location.protocol === 'file:') {
    onState('unavailable');
    return;
  }
  const serviceWorkers = navigator.serviceWorker;
  let checking = false;
  let checkAgain = false;
  // Replaced by Vite at build time; undefined in direct Node tests.
  const pageAppVersion = typeof __MON_PLANNING_VERSION__ === 'string'
    ? __MON_PLANNING_VERSION__ : null;
  let registrationForUpdates = null;
  let updating = false;
  const requestUpdate = async () => {
    if (updating || !navigator.onLine || document.hidden || !registrationForUpdates) return;
    updating = true;
    try { await registrationForUpdates.update(); }
    catch { /* Offline operation must never be blocked by a failed update request. */ }
    finally { updating = false; }
  };

  const checkActiveWorker = async () => {
    if (checking) { checkAgain = true; return; }
    checking = true;
    onState('checking');
    try {
      // ready resolves on an active worker; controller may be acquired only
      // after clients.claim() or a page reload.
      const registration = await Promise.race([
        serviceWorkers.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('Activation hors ligne trop longue')), 12000)),
      ]);
      const worker = registration.active;
      const info = await verifyOfflineCache(worker);
      if (!info || !serviceWorkers.controller || serviceWorkers.controller.scriptURL !== worker?.scriptURL) {
        onState('error');
      } else if (shouldOfferRefresh(info.appVersion, pageAppVersion)) {
        onState('update');
        showUpdateNotice(info.appVersion);
      } else {
        onState(await verifyOfflineResourceFetch(info.files, info.version) ? 'ready' : 'error');
      }
    } catch { onState('error'); }
    finally {
      checking = false;
      if (checkAgain) { checkAgain = false; void checkActiveWorker(); }
    }
  };

  serviceWorkers.addEventListener('controllerchange', () => void checkActiveWorker());
  const registerAndCheck = async () => {
    try {
      registrationForUpdates = await serviceWorkers.register('./sw.js', { updateViaCache: 'none' });
    } catch {
      // Already-installed PWA still functions offline when the server is gone.
      // A cached worker may be active even if an update check cannot connect.
    }
    await checkActiveWorker();
  };
  // Detect published versions on launch, when the user returns, and hourly.
  // This requests only the worker script, never uploads personal time records.
  window.addEventListener('focus', () => void requestUpdate());
  window.addEventListener('online', () => void requestUpdate());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void requestUpdate(); });
  setInterval(() => void requestUpdate(), 60 * 60 * 1000);
  // A listener installed after window.load used to leave the indicator stuck.
  if (document.readyState === 'complete') void registerAndCheck();
  else window.addEventListener('load', () => void registerAndCheck(), { once: true });
}
