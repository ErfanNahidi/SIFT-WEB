import { openDb } from './database';

const AUTO_CACHE_PREFIX = 'auto:';
const MAX_CONCURRENT = 3;
const REQUEST_TIMEOUT_MS = 10000;
const MYMEMORY_MAX_CHARS = 480;

let activeCount = 0;
const waiting: (() => void)[] = [];
const memoryCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

function hash(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}
function acquire(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) { activeCount += 1; return Promise.resolve(); }
  return new Promise((resolve) => { waiting.push(() => { activeCount += 1; resolve(); }); });
}
function release() {
  activeCount -= 1;
  waiting.shift()?.();
}
function decodeEntities(value: string): string {
  const element = document.createElement('textarea');
  element.innerHTML = value;
  return element.value;
}
function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
    .finally(() => window.clearTimeout(timer));
}
async function googleTranslate(text: string): Promise<string | null> {
  const response = await fetchWithTimeout(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=fa&dt=t&q=${encodeURIComponent(text)}`);
  if (!response.ok) return null;
  const data = (await response.json()) as { 0?: unknown };
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const translated = segments
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''))
    .join('')
    .trim();
  return translated || null;
}
async function myMemoryTranslate(text: string): Promise<string | null> {
  const response = await fetchWithTimeout(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, MYMEMORY_MAX_CHARS))}&langpair=en|fa`);
  if (!response.ok) return null;
  const data = (await response.json()) as { responseData?: { translatedText?: unknown } };
  const translated = data.responseData?.translatedText;
  if (typeof translated !== 'string') return null;
  const cleaned = decodeEntities(translated).trim();
  return cleaned || null;
}
async function readCachedTranslation(key: string): Promise<string | undefined> {
  if (!('indexedDB' in window)) return;
  try {
    const db = await openDb();
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('translations', 'readonly');
      const req = tx.objectStore('translations').get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return typeof value === 'string' ? value : undefined;
  } catch { return; }
}
async function writeCachedTranslation(key: string, text: string): Promise<void> {
  if (!('indexedDB' in window)) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('translations', 'readwrite');
      tx.objectStore('translations').put(text, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  } catch { /* Memory cache still covers this session. */ }
}

export type AutoTranslation = { title?: string; description?: string; auto: true };

export function autoTranslateText(text: string): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed) return Promise.resolve(null);
  const key = `${AUTO_CACHE_PREFIX}${hash(trimmed)}`;
  const cached = memoryCache.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = (async () => {
    await acquire();
    try {
      const stored = await readCachedTranslation(key);
      if (stored) { memoryCache.set(key, stored); return stored; }
      const translated = (await googleTranslate(trimmed)) ?? (await myMemoryTranslate(trimmed));
      if (translated) {
        memoryCache.set(key, translated);
        void writeCachedTranslation(key, translated);
      }
      return translated;
    } catch {
      return null;
    } finally {
      release();
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, promise);
  return promise;
}
