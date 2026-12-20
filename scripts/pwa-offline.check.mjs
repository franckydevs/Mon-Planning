import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { collectPrecache, buildWorker, renderServiceWorker } from './generate-sw.mjs';
import { verifyOfflineCache, verifyOfflineResourceFetch, OFFLINE_LABELS } from '../src/pwa-client.js';

async function tempDist() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mp-rc4-'));
  await mkdir(path.join(dir, 'assets'), { recursive: true });
  await mkdir(path.join(dir, 'icons'), { recursive: true });
  const content = {
    'index.html': '<!doctype html><link rel="stylesheet" href="./assets/index-xyz.css"><script type="module" src="./assets/index-abc.js"></script>',
    'manifest.webmanifest': '{"name":"Mon Planning"}',
    'icons/icon-192.png': 'icon192',
    'icons/icon-512.png': 'icon512',
    'assets/index-abc.js': 'document.querySelector("body").dataset.ready = "yes";',
    'assets/index-xyz.css': 'body { display: block; }',
  };
  for (const [file, text] of Object.entries(content)) await writeFile(path.join(dir, file), text);
  return dir;
}

function mockWorker(workerSource, serverFiles) {
  const scope = 'http://localhost:4173/';
  const handlers = {};
  const stores = new Map();
  let online = true;
  let skipped = false;
  let claimed = false;
  function urlKey(input) { return typeof input === 'string' ? input : input.url; }
  function createCache(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const stored = stores.get(name);
    return {
      async addAll(inputs) {
        const fetched = [];
        for (const input of inputs) {
          const response = await simulatedFetch(input);
          if (!response.ok) throw new Error('Bad response');
          fetched.push([urlKey(input), response]);
        }
        for (const [url, response] of fetched) stored.set(url, response.clone());
      },
      async put(input, response) { stored.set(urlKey(input), response.clone()); },
      async match(input, options = {}) {
        const entry = stored.get(urlKey(input));
        if (!entry) return undefined;
        // If a server stores Vary: Origin and the real CSS browser request
        // differs, CacheStorage may refuse the match. RC4 removes Vary.
        if (!options.ignoreVary && entry.headers.get('Vary') === 'Origin' &&
            (input.headers?.get?.('Origin') || '') !== '') return undefined;
        return entry.clone();
      },
    };
  }
  async function simulatedFetch(request) {
    if (!online) throw new Error('ERR_INTERNET_DISCONNECTED');
    const pathname = new URL(urlKey(request)).pathname;
    if (!serverFiles.has(pathname)) return new Response('Not found', { status: 404 });
    return new Response(serverFiles.get(pathname), {
      status: 200,
      headers: { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : pathname.endsWith('.js') ? 'text/javascript' : 'text/html', 'Vary': 'Origin', 'X-Transport-Only': 'should-not-be-cached' },
    });
  }
  const cachesMock = {
    async open(name) { return createCache(name); },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const self = {
    registration: { scope }, location: { origin: 'http://localhost:4173' },
    addEventListener(name, callback) { handlers[name] = callback; },
    async skipWaiting() { skipped = true; },
    clients: { async claim() { claimed = true; } },
  };
  vm.runInNewContext(workerSource, {
    self, caches: cachesMock, URL, Request, Response, Headers, fetch: simulatedFetch, Error, Promise, Map,
  });
  function dispatch(type, data) {
    const tasks = [];
    const event = { ...data, waitUntil(task) { tasks.push(task); }, respondWith(task) { tasks.push(task); } };
    handlers[type](event);
    assert.ok(tasks.length, `${type} supplied async task`);
    return Promise.all(tasks);
  }
  return { dispatch, stores, setOffline() { online = false; }, get skipped() { return skipped; }, get claimed() { return claimed; } };
}

async function realWorkerFixture() {
  const root = await tempDist();
  const { files, version } = await buildWorker(root);
  const sw = await readFile(path.join(root, 'sw.js'), 'utf8');
  const serverFiles = new Map();
  for (const file of files) {
    serverFiles.set(file === './' ? '/' : `/${file.slice(2)}`, file === './'
      ? await readFile(path.join(root, 'index.html')) : await readFile(path.join(root, file.slice(2))));
  }
  return { root, files, version, sw, worker: mockWorker(sw, serverFiles) };
}

test('precache includes HTML, JavaScript, CSS, manifest and icons', async () => {
  const dir = await tempDist();
  try {
    const { files, version } = await collectPrecache(dir);
    for (const file of ['./', './index.html', './assets/index-abc.js', './assets/index-xyz.css', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']) assert.ok(files.includes(file), file);
    assert.match(version, /^[a-f0-9]{16}$/);
    await buildWorker(dir);
    new vm.Script(await readFile(path.join(dir, 'sw.js'), 'utf8'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('cache version changes when file CONTENT changes', async () => {
  const dir = await tempDist();
  try {
    const before = (await collectPrecache(dir)).version;
    await writeFile(path.join(dir, 'assets/index-xyz.css'), 'body { display: flex; }');
    assert.notEqual((await collectPrecache(dir)).version, before);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejects build without essential CSS or JavaScript', async () => {
  const dir = await tempDist();
  try {
    await rm(path.join(dir, 'assets/index-xyz.css'));
    await assert.rejects(collectPrecache(dir), /CSS/);
    await writeFile(path.join(dir, 'assets/index-xyz.css'), 'body{}');
    await rm(path.join(dir, 'assets/index-abc.js'));
    await assert.rejects(collectPrecache(dir), /JavaScript/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rejects uncached asset referenced in index.html', async () => {
  const dir = await tempDist();
  try {
    await writeFile(path.join(dir, 'index.html'), '<script src="./assets/unknown.js"></script>');
    await assert.rejects(collectPrecache(dir), /Uncached HTML dependency/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('online install strips Vary: Origin and transport-specific headers in CSS and JS', async () => {
  const { root, worker, files } = await realWorkerFixture();
  try {
    await worker.dispatch('install', {});
    assert.equal(worker.skipped, true);
    const store = [...worker.stores.values()][0];
    assert.equal(store.size, files.length);
    for (const name of ['index-xyz.css', 'index-abc.js']) {
      const response = [...store].find(([url]) => url.endsWith(name))?.[1];
      assert.ok(response, name);
      assert.equal(response.headers.get('Vary'), null);
      assert.equal(response.headers.get('X-Transport-Only'), null);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('offline CSS and JS served even when browser Origin header differs', async () => {
  const { root, worker, files } = await realWorkerFixture();
  try {
    await worker.dispatch('install', {});
    await worker.dispatch('activate', {});
    assert.equal(worker.claimed, true);
    worker.setOffline();
    for (const file of ['./assets/index-abc.js', './assets/index-xyz.css']) {
      const req = new Request(`http://localhost:4173/${file.slice(2)}`, { headers: { Origin: 'http://localhost:9999' } });
      const [response] = await worker.dispatch('fetch', { request: req });
      assert.equal(response.status, 200);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
    assert.equal(files.length, 7);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('offline fetch probe has genuine Service Worker cache marker without server', async () => {
  const { root, worker, version } = await realWorkerFixture();
  try {
    await worker.dispatch('install', {});
    await worker.dispatch('activate', {});
    worker.setOffline();
    for (const name of ['index-abc.js', 'index-xyz.css']) {
      const req = new Request(`http://localhost:4173/assets/${name}?__mp_offline_probe=${version}`, { cache: 'no-store' });
      const [response] = await worker.dispatch('fetch', { request: req });
      assert.equal(response.headers.get('X-Mon-Planning-Cache-Version'), version);
      assert.ok((await response.arrayBuffer()).byteLength > 0);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('all seven production files, readiness exchange and content remain available offline', async () => {
  const { root, worker, version, files } = await realWorkerFixture();
  try {
    await worker.dispatch('install', {});
    await worker.dispatch('activate', {});
    worker.setOffline();
    let status;
    await worker.dispatch('message', {
      data: { type: 'MON_PLANNING_OFFLINE_CHECK' },
      ports: [{ postMessage(message) { status = message; } }],
    });
    assert.equal(status.ready, true);
    assert.equal(status.version, version);
    assert.deepEqual(Array.from(status.missing), []);
    for (const file of files) {
      const url = file === './' ? 'http://localhost:4173/' : `http://localhost:4173/${file.slice(2)}`;
      const [response] = await worker.dispatch('fetch', {
        request: new Request(url, { method: 'GET' }),
      });
      assert.equal(response.status, 200, file);
      assert.ok((await response.arrayBuffer()).byteLength > 0, file);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('new Service Worker is not activated after an incomplete precache', async () => {
  const root = await tempDist();
  try {
    const { files, version } = await collectPrecache(root);
    const entries = new Map([['/', 'HTML'], ...files.filter(f => f !== './' && f !== './assets/index-xyz.css').map(f => [`/${f.slice(2)}`, `file:${f}`])]);
    const worker = mockWorker(renderServiceWorker(files, version), entries);
    await assert.rejects(worker.dispatch('install', {}), /invalid HTTP response/);
    assert.equal(worker.skipped, false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('client accepts only a versioned, complete Service Worker response', async () => {
  const info = { type: 'MON_PLANNING_OFFLINE_CHECK', ready: true, version: 'aabbcc', files: ['./assets/a.js', './assets/a.css'] };
  const mock = { postMessage(message, ports) {
    assert.equal(message.type, 'MON_PLANNING_OFFLINE_CHECK');
    ports[0].postMessage(info);
  } };
  assert.deepEqual(await verifyOfflineCache(mock, 500), info);
  assert.equal(OFFLINE_LABELS.ready, 'Prêt hors ligne');
  assert.equal(await verifyOfflineCache({ postMessage(_m, ports) { ports[0].postMessage({ type: 'MON_PLANNING_OFFLINE_CHECK', ready: true }); } }, 500), null);
});

test('client rejects missing, silent, incompatible or incomplete Service Workers', async () => {
  assert.equal(await verifyOfflineCache(null, 50), null);
  assert.equal(await verifyOfflineCache({ postMessage() {} }, 25), null);
  assert.equal(await verifyOfflineCache({ postMessage() { throw new Error('unsupported'); } }, 500), null);
  assert.equal(await verifyOfflineCache({ postMessage(_m, ports) { ports[0].postMessage({ type: 'MON_PLANNING_OFFLINE_CHECK', ready: false, files: [], version: 'a' }); } }, 500), null);
});

test('client real fetch probes validate MIME resources and the version marker', async () => {
  const previous = globalThis.location;
  globalThis.location = { href: 'http://localhost:4173/' };
  try {
    const calls = [];
    const fetcher = async (url, opts) => {
      calls.push({url, opts});
      return new Response('content', { status: 200, headers: { 'X-Mon-Planning-Cache-Version': 'aabb' } });
    };
    assert.equal(await verifyOfflineResourceFetch(['./assets/a.js', './assets/a.css'], 'aabb', fetcher), true);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(({url,opts}) => url.includes('__mp_offline_probe=aabb') && opts.cache === 'no-store'));
    assert.equal(await verifyOfflineResourceFetch(['./assets/a.js'], 'aabb', fetcher), false);
    assert.equal(await verifyOfflineResourceFetch(['./assets/a.js', './assets/a.css'], 'aabb', async () => new Response('content', {headers:{}})), false);
    assert.equal(await verifyOfflineResourceFetch(['./assets/a.js', './assets/a.css'], 'aabb', async () => { throw new Error('offline'); }), false);
  } finally { if (previous === undefined) delete globalThis.location; else globalThis.location = previous; }
});
