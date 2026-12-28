const CACHE_PREFIX = 'sift-shell-';
const BASE = new URL('./', self.location.href).pathname;
const ORIGIN = self.location.origin;
const RELEASE_PATH = `${BASE}sift-release.json`;
const INDEX_PATH = new URL(`${BASE}index.html`, ORIGIN).href;
const ASSETS_PATH = `${BASE}assets/`;
const LOGO_PATHS = new Set([`${BASE}sift-logo.png`, `${BASE}erfan-avatar.png`, `${BASE}favicon-32x32.png`, `${BASE}favicon-64x64.png`, `${BASE}apple-touch-icon.png`]);
const RELEASE_CACHE_KEY = new URL(`${BASE}__sift_release_metadata__`, ORIGIN).href;

function releaseAssetPath(path) {
  const pathWithBase = path.startsWith('/') ? `${BASE}${path.slice(1)}` : `${BASE}${path}`;
  return new URL(pathWithBase, ORIGIN).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch(RELEASE_PATH, { cache: 'no-store' });
    if (!response.ok) throw new Error('SIFT release metadata unavailable');
    const release = await response.json();
    if (release.release_status !== 'active' || typeof release.release_id !== 'string' || !Array.isArray(release.assets)) {
      throw new Error('Invalid SIFT release metadata');
    }
    const cache = await caches.open(`${CACHE_PREFIX}${release.release_id}`);
    const assets = [...new Set(release.assets.filter((asset) => typeof asset === 'string' && asset.startsWith('/')).map(releaseAssetPath))];
    const results = await Promise.allSettled(assets.map((asset) => cache.add(asset)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed > 0 && failed === assets.length) throw new Error('SIFT precache failed for all assets');
    await cache.put(RELEASE_CACHE_KEY, new Response(JSON.stringify(release), { headers: { 'content-type': 'application/json' } }));
    await self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'get_release_id' || !event.ports?.[0]) return;
  event.waitUntil((async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
    const releases = await Promise.all(names.map(async (name) => {
      const release = await (await caches.open(name)).match(RELEASE_CACHE_KEY);
      const metadata = release ? await release.json().catch(() => ({})) : {};
      return { releaseId: metadata.release_id, generatedAt: Date.parse(metadata.generated_at || '') || 0 };
    }));
    releases.sort((a, b) => b.generatedAt - a.generatedAt);
    event.ports[0].postMessage({ release_id: releases[0]?.releaseId || null });
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
    const releases = await Promise.all(names.map(async (name) => {
      const cache = await caches.open(name);
      const response = await cache.match(RELEASE_CACHE_KEY);
      const release = response ? await response.json().catch(() => ({})) : {};
      return { name, generatedAt: Date.parse(release.generated_at || '') || 0 };
    }));
    releases.sort((a, b) => b.generatedAt - a.generatedAt);
    await Promise.all(releases.slice(3).map(({ name }) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const requestedRelease = url.searchParams.get('sift_cached');
      if (requestedRelease && /^[A-Za-z0-9._+-]{1,120}$/.test(requestedRelease)) {
        const cacheName = `${CACHE_PREFIX}${requestedRelease}`;
        if ((await caches.has(cacheName))) {
          const preferred = await caches.open(cacheName);
          const previous = await preferred.match(INDEX_PATH);
          if (previous) return previous;
        }
        return new Response('The requested compatible SIFT release is no longer cached.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      try { return await fetch(request); }
      catch {
        const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
        const entries = await Promise.all(names.map(async (name) => {
          const cache = await caches.open(name);
          const response = await cache.match(RELEASE_CACHE_KEY);
          const release = response ? await response.json().catch(() => ({})) : {};
          return { cache, generatedAt: Date.parse(release.generated_at || '') || 0 };
        }));
        entries.sort((a, b) => b.generatedAt - a.generatedAt);
        for (const { cache } of entries) {
          const cached = await cache.match(INDEX_PATH);
          if (cached) return cached;
        }
        return new Response('SIFT is offline and no cached release is available.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  if (url.pathname.startsWith(ASSETS_PATH) || LOGO_PATHS.has(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
          const latest = names.length > 0 ? names[names.length - 1] : `${CACHE_PREFIX}runtime`;
          const cache = await caches.open(latest);
          void cache.put(request, response.clone());
        }
        return response;
      } catch {
        return new Response('', { status: 503 });
      }
    })());
  }
});