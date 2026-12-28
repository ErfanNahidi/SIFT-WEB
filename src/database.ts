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
export type LoadedDataset = { records: SiftRecord[]; version: number; generatedAt: string; stale: boolean; cachedAt?: number; skippedRecords?: number };

function resolveDatabasePath(): string {
  const configured = (import.meta.env.VITE_SIFT_DATABASE_BASE_URL as string | undefined)?.trim();
  if (!configured) return 'https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop';
  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:') throw new Error('insecure protocol');
    return url.href.replace(/\/+$/, '');
  } catch {
    console.warn('SIFT: ignoring invalid VITE_SIFT_DATABASE_BASE_URL; falling back to the default database URL.');
    return 'https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop';
  }
}
const DATABASE_BASE_URL = resolveDatabasePath();
const DATABASE_REPO_URL = 'https://github.com/ErfanNahidi/SIFT-Database';
const SNAPSHOT_URL = `${DATABASE_BASE_URL}/snapshots/latest.json`;
const PERSIAN_TRANSLATIONS_URL = `${DATABASE_BASE_URL}/translations/fa/latest.json`;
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
const datasetSeverities = ['critical', 'high', 'medium', 'low', 'none', 'unknown'] as const;
function normalizeTimestamp(value: string): string {
  if (!value) return '';
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const candidate = hasZone ? value : /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : `${value}Z`;
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}
function normalizePatchInfo(value: unknown): PatchInfo | null {
  if (!isObject(value)) return null;
  const patch = value as PatchInfo & Record<string, unknown>;
  return {
    ...patch,
    status: typeof patch.status === 'string' ? patch.status : undefined,
    source: typeof patch.source === 'string' ? patch.source : undefined,
    source_url: typeof patch.source_url === 'string' ? patch.source_url : undefined,
    fixed_versions: Array.isArray(patch.fixed_versions) ? patch.fixed_versions.filter(isObject) : [],
    packages: Array.isArray(patch.packages) ? patch.packages.filter(isObject) : [],
  } as PatchInfo;
}
function isStoredDataset(value: unknown): value is LoadedDataset {
  if (!isObject(value)) return false;
  if (!Array.isArray(value.records) || value.records.length === 0) return false;
  if (typeof value.version !== 'number' || typeof value.generatedAt !== 'string') return false;
  return value.records.every((record) => isObject(record)
    && typeof record.id === 'string'
    && record.id.length > 0
    && typeof record.title === 'string'
    && typeof record.description === 'string'
    && typeof record.publishedAt === 'string'
    && typeof record.updatedAt === 'string'
    && typeof record.severity === 'string'
    && (record.cvss === null || (typeof record.cvss === 'number' && Number.isFinite(record.cvss)))
    && Array.isArray(record.sourceIds)
    && Array.isArray(record.products)
    && Array.isArray(record.references)
    && Array.isArray(record.affectedVersions));
}
function normalizeRecord(envelope: Envelope): SiftRecord | null {
  if (!isObject(envelope.data) || typeof envelope.record_id !== 'string' || envelope.record_id.length === 0) return null;
  const data = envelope.data;
  const rawScore = data.cvss;
  const rawSeverity = text(data.severity, 'unknown').toLowerCase();
  const severity = (datasetSeverities as readonly string[]).includes(rawSeverity) ? rawSeverity : 'unknown';
  const score = typeof rawScore === 'number' && Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 10 ? rawScore : null;
  return {
    id: envelope.record_id,
    type: text(envelope.record_type, 'vulnerability'),
    title: text(data.title) || envelope.record_id,
    description: text(data.description),
    publishedAt: normalizeTimestamp(text(envelope.published_at)),
    updatedAt: normalizeTimestamp(text(envelope.updated_at)),
    sourceIds: strings(envelope.source_ids),
    severity,
    status: text(data.status) || 'unknown',
    cvss: score,
    products: strings(data.affected_products),
    references: strings(data.references).filter((url) => /^https:\/\//i.test(url)),
    affectedVersions: Array.isArray(data.affected_versions) ? data.affected_versions.filter(isObject) : [],
    patchInfo: normalizePatchInfo(data.patch_info),
  };
}
export function openDb(): Promise<IDBDatabase> {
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
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(CACHE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return isStoredDataset(value) ? value : undefined;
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
  catch { return fetchJson(apiUrl, cache === 'reload' ? 'no-store' : cache, 'application/vnd.github.raw+json'); }
}
async function fetchFresh(force = false): Promise<LoadedDataset> {
  const cache: RequestCache = force ? 'reload' : 'default';
  const value: unknown = await fetchGithubFile(SNAPSHOT_URL, SNAPSHOT_API_URL, cache);
  if (!isObject(value) || value.schema_version !== '1.0' || !Array.isArray(value.records)) {
    throw new Error('Invalid SIFT database snapshot');
  }
  const rawRecords = value.records;
  const snapshot = value as Snapshot;
  const seenIds = new Set<string>();
  const records: SiftRecord[] = [];
  for (const item of rawRecords) {
    const normalized = isObject(item) ? normalizeRecord(item as Envelope) : null;
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    records.push(normalized);
  }
  if (records.length === 0) throw new Error('SIFT snapshot records could not be parsed');
  const skippedRecords = rawRecords.length - records.length;
  const version = Number(snapshot.dataset_version ?? 0) || 0;
  const generatedAt = normalizeTimestamp(text(snapshot.generated_at));
  const dataset = { records, version, generatedAt, stale: false, cachedAt: Date.now(), skippedRecords };
  memory = dataset;
  void writeCache(dataset);
  return dataset;
}
export function loadDataset(force = false): Promise<LoadedDataset> {
  if (!force && memory?.cachedAt && Date.now() - memory.cachedAt < CACHE_TTL_MS) return Promise.resolve(memory);
  if (inFlight) return inFlight;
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
type TranslationEntry = { title?: string; description?: string };
type TranslationCache = { entries: Array<[string, TranslationEntry]>; cachedAt: number };
function isTranslationEntry(value: unknown): value is TranslationEntry {
  return isObject(value)
    && (value.title === undefined || typeof value.title === 'string')
    && (value.description === undefined || typeof value.description === 'string');
}
function isTranslationCache(value: unknown): value is TranslationCache {
  return isObject(value)
    && Array.isArray(value.entries)
    && typeof value.cachedAt === 'number'
    && value.entries.every((entry) => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && isTranslationEntry(entry[1]));
}
async function readTranslationCache(): Promise<TranslationCache | undefined> {
  if (!('indexedDB' in window)) return;
  try {
    const db = await openDb();
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction('translations', 'readonly');
      const req = tx.objectStore('translations').get(TRANSLATION_CACHE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return isTranslationCache(value) ? value : undefined;
  } catch { return; }
}
export async function loadPersianTranslations(): Promise<Map<string, TranslationEntry>> {
  if (translationMemory && Date.now() - translationMemoryAt < CACHE_TTL_MS) return translationMemory;
  if (translationInFlight) return translationInFlight;
  translationInFlight = (async () => {
    const cached = await readTranslationCache();
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      translationMemory = new Map(cached.entries);
      translationMemoryAt = cached.cachedAt;
      return translationMemory;
    }
    try {
      const translated = new Map<string, TranslationEntry>();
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
      if (cached) {
        translationMemory = new Map(cached.entries);
        translationMemoryAt = cached.cachedAt;
        return translationMemory;
      }
      return new Map();
    }
  })().finally(() => { translationInFlight = undefined; });
  return translationInFlight;
}
