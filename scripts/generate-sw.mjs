import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
const assets = await readdir('dist/assets');
const files = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', ...assets.map((file) => `./assets/${file}`)];
const fingerprint = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12);
const worker = `const CACHE = 'mon-planning-v1-${fingerprint}';\nconst PRECACHE = ${JSON.stringify(files)};\nself.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting())); });\nself.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('mon-planning-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });\nself.addEventListener('fetch', event => { const request = event.request; if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return; event.respondWith((async () => { const cache = await caches.open(CACHE); const stored = await cache.match(request); if (stored) return stored; try { const response = await fetch(request); if (response.ok && new URL(request.url).pathname.startsWith(new URL(self.registration.scope).pathname)) cache.put(request, response.clone()); return response; } catch { if (request.mode === 'navigate') return cache.match('./index.html'); throw new Error('Ressource hors ligne indisponible'); } })()); });\n`;
await writeFile('dist/sw.js', worker, 'utf8');
console.log(`Service worker offline: ${files.length} files, ${fingerprint}`);
