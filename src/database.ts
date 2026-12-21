export type PatchInfo = {
  status?: string;
  source?: string;
  source_url?: string;
  checked_at?: string;
  fixed_versions?: Array<Record<string, unknown>>;
  packages?: Array<Record<string, unknown>>;
};

export type SiftRecord = {
  id: string;
  type: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt: string;
  sourceIds: string[];
  severity: string;
  status: string;
  cvss: number | null;
  products: string[];
  references: string[];
  affectedVersions: Array<Record<string, unknown>>;
  patchInfo: PatchInfo | null;
  titleFa?: string;
  descriptionFa?: string;
};

type Envelope = {
  record_id?: unknown;
  record_type?: unknown;
  source_ids?: unknown;
  published_at?: unknown;
  updated_at?: unknown;
  data?: unknown;
};
type Snapshot = { schema_version?: unknown; dataset_version?: unknown; generated_at?: unknown; records?: unknown };
export type LoadedDataset = { records: SiftRecord[]; version: number; generatedAt: string; stale: boolean; cachedAt?: number };

const DATABASE_REPO_URL = 'https://github.com/ErfanNahidi/SIFT-Database';
const SNAPSHOT_URL = 'https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop/snapshots/latest.json';
const PERSIAN_TRANSLATIONS_URL = 'https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop/translations/fa/latest.json';
const SNAPSHOT_API_URL = 'https://api.github.com/repos/ErfanNahidi/SIFT-Database/contents/snapshots/latest.json?ref=develop';
const PERSIAN_TRANSLATIONS_API_URL = 'https://api.github.com/repos/ErfanNahidi/SIFT-Database/contents/translations/fa/latest.json?ref=develop';
const DB_NAME = 'sift-web-cache';
const STORE = 'datasets';
const CACHE_KEY = 'latest';
const TRANSLATION_CACHE_KEY = 'fa';
const CACHE_TTL_MS = 30 * 60 * 1000;
let inFlight: Promise<LoadedDataset> | undefined;
let memory: LoadedDataset | undefined;
let translationMemory: Map<string, { title?: string; description?: string }> | undefined;
let translationMemoryAt = 0;
let translationInFlight: Promise<Map<string, { title?: string; description?: string }>> | undefined;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
function normalizeRecord(envelope: Envelope): SiftRecord | null {
  if (!isObject(envelope.data) || typeof envelope.record_id !== 'string') return null;
  const data = envelope.data;
  const rawScore = data.cvss;
  const rawSeverity = text(data.severity, 'unknown').toLowerCase();
  const severity = ['critical', 'high', 'medium', 'low', 'unknown'].includes(rawSeverity) ? rawSeverity : 'unknown';
  const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;
  return {
    id: envelope.record_id,
    type: text(envelope.record_type, 'vulnerability'),
    title: text(data.title, envelope.record_id),
    description: text(data.description),
    publishedAt: text(envelope.published_at),
    updatedAt: text(envelope.updated_at),
    sourceIds: strings(envelope.source_ids),
    severity,
    status: text(data.status, 'unknown'),
    cvss: score,
    products: strings(data.affected_products),
    references: strings(data.references).filter((url) => /^https:\/\//i.test(url)),
    affectedVersions: Array.isArray(data.affected_versions) ? data.affected_versions.filter(isObject) : [],
    patchInfo: isObject(data.patch_info) ? data.patch_info as PatchInfo : null,
  };
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains('translations')) db.createObjectStore('translations');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readCache(): Promise<LoadedDataset | undefined> {
  if (!('indexedDB' in window)) return;
  try {
    const db = await openDb();
    const value = await new Promise<LoadedDataset | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(CACHE_KEY);
      req.onsuccess = () => resolve(req.result as LoadedDataset | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch { return; }
}
async function writeCache(dataset: LoadedDataset): Promise<void> {
  if (!('indexedDB' in window)) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(dataset, CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  } catch { /* The in-memory and HTTP caches remain available. */ }
}
async function fetchJson(url: string, cache: RequestCache = 'default', accept = 'application/json'): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: accept }, cache });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}
async function fetchGithubFile(rawUrl: string, apiUrl: string, cache: RequestCache = 'default'): Promise<unknown> {
  try { return await fetchJson(rawUrl, cache); }
  catch { return fetchJson(apiUrl, cache, 'application/vnd.github.raw+json'); }
}
async function fetchFresh(force = false): Promise<LoadedDataset> {
  const cache: RequestCache = force ? 'reload' : 'default';
  const value: unknown = await fetchGithubFile(SNAPSHOT_URL, SNAPSHOT_API_URL, cache);
  if (!isObject(value) || value.schema_version !== '1.0' || !Array.isArray(value.records)) {
    throw new Error('Invalid SIFT database snapshot');
  }
  const rawRecords = value.records;
  const snapshot = value as Snapshot;
  const records = rawRecords.map((item) => isObject(item) ? normalizeRecord(item as Envelope) : null)
    .filter((item): item is SiftRecord => item !== null);
  if (!records.length || records.length !== rawRecords.length) throw new Error('SIFT snapshot records could not be parsed');
  const version = Number(snapshot.dataset_version ?? 0) || 0;
  const generatedAt = text(snapshot.generated_at);
  const dataset = { records, version, generatedAt, stale: false, cachedAt: Date.now() };
  memory = dataset;
  void writeCache(dataset);
  return dataset;
}
export function loadDataset(force = false): Promise<LoadedDataset> {
  if (!force && memory?.cachedAt && Date.now() - memory.cachedAt < CACHE_TTL_MS) return Promise.resolve(memory);
  if (!force && inFlight) return inFlight;
  inFlight = (async () => {
    if (!force) {
      const cached = await readCache();
      if (cached?.records?.length && cached.cachedAt && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
        memory = cached;
        return cached;
      }
    }
    return fetchFresh(force).catch(async (error: unknown) => {
      const cached = await readCache();
      if (cached?.records?.length) {
        memory = { ...cached, stale: true };
        return memory;
      }
      throw error;
    });
  })().finally(() => { inFlight = undefined; });
  return inFlight;
}
export function databaseBaseUrl(): string { return DATABASE_REPO_URL; }
export async function loadPersianTranslations(): Promise<Map<string, { title?: string; description?: string }>> {
  if (translationMemory && Date.now() - translationMemoryAt < CACHE_TTL_MS) return translationMemory;
  if (translationInFlight) return translationInFlight;
  translationInFlight = (async () => {
    try {
      if ('indexedDB' in window) {
        const db = await openDb();
        const cached = await new Promise<{ entries?: Array<[string, { title?: string; description?: string }]>; cachedAt?: number } | undefined>((resolve, reject) => {
          const tx = db.transaction('translations', 'readonly');
          const req = tx.objectStore('translations').get(TRANSLATION_CACHE_KEY);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        db.close();
        if (cached?.entries && cached.cachedAt && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
          translationMemory = new Map(cached.entries);
          translationMemoryAt = cached.cachedAt;
          return translationMemory;
        }
      }
    } catch { /* Continue with the HTTP cache. */ }

    try {
      const translated = new Map<string, { title?: string; description?: string }>();
      const value: unknown = await fetchGithubFile(PERSIAN_TRANSLATIONS_URL, PERSIAN_TRANSLATIONS_API_URL);
      if (!isObject(value) || !Array.isArray(value.translations)) throw new Error('Invalid SIFT translation snapshot');
      for (const item of value.translations) {
        if (!isObject(item) || typeof item.record_id !== 'string') continue;
        translated.set(item.record_id, {
          title: typeof item.title === 'string' && item.title.trim() ? item.title : undefined,
          description: typeof item.description === 'string' && item.description.trim() ? item.description : undefined,
        });
      }
      translationMemory = translated;
      translationMemoryAt = Date.now();
      if ('indexedDB' in window) {
        try {
          const db = await openDb();
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('translations', 'readwrite');
            tx.objectStore('translations').put({ entries: Array.from(translated.entries()), cachedAt: translationMemoryAt }, TRANSLATION_CACHE_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          });
          db.close();
        } catch { /* Keep the in-memory cache. */ }
      }
      return translated;
    } catch {
      return new Map();
    }
  })().finally(() => { translationInFlight = undefined; });
  return translationInFlight;
}
