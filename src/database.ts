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
type Manifest = { dataset_version?: unknown; generated_at?: unknown };
export type LoadedDataset = { records: SiftRecord[]; version: number; generatedAt: string; stale: boolean };

const DEFAULT_BASE = 'https://api.siftapp.ir';
const BASE = (import.meta.env.VITE_SIFT_API_BASE_URL || import.meta.env.VITE_SIFT_DATABASE_BASE_URL || DEFAULT_BASE).replace(/\/$/, '');
const DB_NAME = 'sift-web-cache';
const STORE = 'datasets';
const CACHE_KEY = 'latest';
let inFlight: Promise<LoadedDataset> | undefined;
let memory: LoadedDataset | undefined;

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
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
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
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}
async function fetchFresh(): Promise<LoadedDataset> {
  const value: unknown = await fetchJson(`${BASE}/v1/manifest`);
  if (!isObject(value) || value.schema_version !== '1.0') throw new Error('Invalid SIFT manifest');
  const manifest = value as Manifest;
  const records: SiftRecord[] = [];
  let cursor: string | undefined;
  do {
    const params = new URLSearchParams({ limit: '100' });
    if (cursor) params.set('cursor', cursor);
    const page: unknown = await fetchJson(`${BASE}/v1/records?${params}`);
    if (!isObject(page) || !Array.isArray(page.records)) throw new Error('Invalid SIFT records page');
    const parsed = page.records.map((item) => isObject(item) ? normalizeRecord(item as Envelope) : null)
      .filter((item): item is SiftRecord => item !== null);
    if (parsed.length !== page.records.length) throw new Error('SIFT records could not be parsed');
    records.push(...parsed);
    cursor = typeof page.next_cursor === 'string' ? page.next_cursor : undefined;
  } while (cursor);
  const version = Number(manifest.dataset_version ?? 0) || 0;
  const generatedAt = text(manifest.generated_at);
  const dataset = { records, version, generatedAt, stale: false };
  memory = dataset;
  void writeCache(dataset);
  return dataset;
}
export function loadDataset(force = false): Promise<LoadedDataset> {
  if (memory && !force) return Promise.resolve(memory);
  if (!force && inFlight) return inFlight;
  inFlight = fetchFresh().catch(async (error: unknown) => {
    const cached = await readCache();
    if (cached?.records?.length) {
      memory = { ...cached, stale: true };
      return memory;
    }
    throw error;
  }).finally(() => { inFlight = undefined; });
  return inFlight;
}
export function databaseBaseUrl(): string { return BASE; }
export async function loadPersianTranslations(): Promise<Map<string, { title?: string; description?: string }>> {
  try {
    const translated = new Map<string, { title?: string; description?: string }>();
    let cursor: string | undefined;
    do {
      const params = new URLSearchParams({ limit: '500' });
      if (cursor) params.set('cursor', cursor);
      const value: unknown = await fetchJson(`${BASE}/v1/translations/fa?${params}`);
      if (!isObject(value) || !Array.isArray(value.translations)) throw new Error('Invalid translation page');
      for (const item of value.translations) {
        if (!isObject(item) || typeof item.record_id !== 'string') continue;
        translated.set(item.record_id, {
          title: typeof item.title === 'string' && item.title.trim() ? item.title : undefined,
          description: typeof item.description === 'string' && item.description.trim() ? item.description : undefined,
        });
      }
      cursor = typeof value.next_cursor === 'string' ? value.next_cursor : undefined;
    } while (cursor);
    return translated;
  } catch { return new Map(); }
}
