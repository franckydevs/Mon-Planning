// Mon Planning RC4 — self-contained, content-addressed offline Service Worker.
// Precaching stores sanitized same-origin responses, not Vite preview HTTP headers.
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CORE_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
];

async function walk(dir, base = dir) {
  const names = await readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of names) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(absolute, base));
    else if (entry.isFile()) out.push(path.relative(base, absolute).split(path.sep).join('/'));
  }
  return out.sort();
}

export async function collectPrecache(distDir) {
  const assets = (await walk(path.join(distDir, 'assets'))).map(f => `./assets/${f}`);
  if (!assets.some(f => f.endsWith('.js'))) throw new Error('Production JavaScript bundle missing in dist/assets.');
  if (!assets.some(f => f.endsWith('.css'))) throw new Error('Production CSS bundle missing in dist/assets.');
  const files = [...CORE_FILES, ...assets];
  for (const file of files) {
    if (file === './') continue;
    const filepath = path.join(distDir, file.slice(2));
    const info = await stat(filepath);
    if (!info.isFile() || info.size === 0) throw new Error(`Missing or empty production asset: ${file}`);
  }
  const html = await readFile(path.join(distDir, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)=["'](?:\.\/|\/)?(assets\/[^"']+)["']/g)];
  for (const [, ref] of references) {
    if (!files.includes(`./${ref}`)) throw new Error(`Uncached HTML dependency: ${ref}`);
  }
  const hasher = createHash('sha256');
  for (const file of files) {
    hasher.update(file);
    if (file !== './') hasher.update(await readFile(path.join(distDir, file.slice(2))));
  }
  return { files, version: hasher.digest('hex').slice(0, 16) };
}

export function renderServiceWorker(files, version, appVersion = 'non-definie') {
  return `/* Mon Planning offline bundle ${version}; all production resources must be available locally. */
const CACHE_VERSION = '${version}';
const APP_VERSION = '${appVersion}';
const CACHE_NAME = 'mon-planning-offline-' + CACHE_VERSION;
const OLD_CACHE_PREFIXES = ['mon-planning-offline-', 'mon-planning-v1-'];
const PRECACHE = ${JSON.stringify(files)};
const urlFor = file => new URL(file, self.registration.scope).href;
const byPathname = new Map(PRECACHE.map(file => [new URL(urlFor(file)).pathname, file]));

// A fresh synthetic response is essential: cached Vite preview responses can
// retain Vary: Origin and transport-specific headers that are not appropriate
// for offline navigation. Only response bytes, MIME and a private marker remain.
async function copyForOffline(response) {
  if (!response.ok || response.type === 'opaque') throw new Error('Precache: invalid HTTP response');
  const body = await response.arrayBuffer();
  if (!body.byteLength) throw new Error('Precache: empty HTTP response');
  const headers = new Headers();
  headers.set('Content-Type', response.headers.get('Content-Type') || 'application/octet-stream');
  headers.set('X-Mon-Planning-Cache-Version', CACHE_VERSION);
  return new Response(body, { status: 200, headers });
}

async function cachedResponse(cache, file) {
  // Match a known, same-origin immutable file by the canonical URL.
  // Never apply ignoreVary to external or user-created requests.
  return cache.match(urlFor(file), { ignoreVary: true });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const file of PRECACHE) {
      const address = urlFor(file);
      const network = await fetch(new Request(address, { cache: 'reload', credentials: 'same-origin' }));
      const safeCopy = await copyForOffline(network);
      await cache.put(address, safeCopy);
    }
    for (const file of PRECACHE) {
      const item = await cachedResponse(cache, file);
      if (!item || item.headers.get('X-Mon-Planning-Cache-Version') !== CACHE_VERSION) {
        throw new Error('Precache file missing after installation: ' + file);
      }
    }
    // Do not activate if even one essential file was not cached successfully.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== CACHE_NAME && OLD_CACHE_PREFIXES.some(prefix => name.startsWith(prefix))).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'MON_PLANNING_OFFLINE_CHECK' || !event.ports?.[0]) return;
  const port = event.ports[0];
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const missing = [];
    for (const file of PRECACHE) {
      const response = await cachedResponse(cache, file);
      if (!response?.ok || response.headers.get('X-Mon-Planning-Cache-Version') !== CACHE_VERSION ||
          !(await response.arrayBuffer()).byteLength) missing.push(file);
    }
    port.postMessage({ type: 'MON_PLANNING_OFFLINE_CHECK', ready: missing.length === 0, missing, version: CACHE_VERSION, appVersion: APP_VERSION, files: PRECACHE });
  })().catch(() => {
    port.postMessage({ type: 'MON_PLANNING_OFFLINE_CHECK', ready: false, missing: ['cache inaccessible'] });
  }));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const requested = new URL(request.url);
  if (requested.origin !== self.location.origin) return;
  const knownFile = byPathname.get(requested.pathname);
  if (knownFile) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const item = await cachedResponse(cache, knownFile);
      if (item) return item;
      // A broken/incomplete cache must fail visibly while offline, never
      // silently serve HTML in place of CSS or JavaScript.
      return fetch(request);
    })());
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cachedResponse(cache, './index.html')) || fetch(request);
    })());
    return;
  }
  // No dynamic data is ever stored in the immutable production precache.
  event.respondWith(fetch(request));
});
`;
}

export async function buildWorker(distDir) {
  const { files, version } = await collectPrecache(distDir);
  const manifest = JSON.parse(await readFile(path.resolve('package.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(manifest.version)) throw new Error('Invalid application version');
  await writeFile(path.join(distDir, 'sw.js'), renderServiceWorker(files, version, manifest.version), 'utf8');
  console.log(`Mon Planning PWA: ${files.length} files precached as normalized responses, ${version}`);
  return { files, version };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await buildWorker(path.resolve('dist'));
}
