// Mon Planning — verify the active Service Worker, its cache AND real fetches
// through that worker before reporting offline readiness.
export const OFFLINE_LABELS = Object.freeze({
  checking: 'Vérification…',
  ready: 'Prêt hors ligne',
  error: 'Non prêt',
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

export function watchOfflineReadiness(onState) {
  if (import.meta.env?.DEV || !('serviceWorker' in navigator) || location.protocol === 'file:') {
    onState('unavailable');
    return;
  }
  const serviceWorkers = navigator.serviceWorker;
  let checking = false;
  let checkAgain = false;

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
      await serviceWorkers.register('./sw.js', { updateViaCache: 'none' });
    } catch {
      // Already-installed PWA still functions offline when the server is gone.
      // A cached worker may be active even if an update check cannot connect.
    }
    await checkActiveWorker();
  };
  // A listener installed after window.load used to leave the indicator stuck.
  if (document.readyState === 'complete') void registerAndCheck();
  else window.addEventListener('load', () => void registerAndCheck(), { once: true });
}
