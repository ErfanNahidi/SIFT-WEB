import React, { Component, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Download,
  CalendarDays, Check, ChevronDown, CircleHelp, Database, ExternalLink, Globe2, Info, LayoutGrid, RefreshCw,
  ListFilter, LoaderCircle, Search, Settings, Shield, SlidersHorizontal, Sun, Moon, Monitor, Star, X, Copy, CheckCheck, FileDown, FileJson, ArrowUp,
} from 'lucide-react';
import { databaseBaseUrl, loadDataset, loadPersianTranslations, type LoadedDataset, type SiftRecord } from './database';
import { copy, type Language } from './i18n';
import { autoTranslateText } from './translate';
import './styles.css';

type Destination = 'feed' | 'watchlist' | 'updates' | 'settings';
type ThemeChoice = 'system' | 'light' | 'dark';
type ColorTheme = 'royal' | 'oxford' | 'indigo' | 'emerald' | 'teal' | 'purple' | 'cherry' | 'rose' | 'amber' | 'slate';
const colorThemes: { id: ColorTheme; fa: string; en: string; light: string; dark: string }[] = [
  { id: 'royal', fa: 'آبی سلطنتی', en: 'Royal Blue', light: '#0b6cc4', dark: '#67b8ff' },
  { id: 'oxford', fa: 'آکسفورد', en: 'Oxford Blue', light: '#3d4fae', dark: '#7f9cff' },
  { id: 'indigo', fa: 'لاجوردی', en: 'Indigo', light: '#5b4bd4', dark: '#9a8cff' },
  { id: 'emerald', fa: 'زمردی', en: 'Emerald', light: '#0e9f6e', dark: '#57d9a3' },
  { id: 'teal', fa: 'فیروزه‌ای', en: 'Teal', light: '#0d9488', dark: '#4fd1c5' },
  { id: 'purple', fa: 'بنفش سلطنتی', en: 'Purple', light: '#8d5fb8', dark: '#c9a0ff' },
  { id: 'cherry', fa: 'گیلاسی', en: 'Cherry', light: '#d43f5e', dark: '#ff8fa3' },
  { id: 'rose', fa: 'گلبهی', en: 'Rose', light: '#d64f8b', dark: '#ff9ecb' },
  { id: 'amber', fa: 'کهربایی', en: 'Amber', light: '#c07b10', dark: '#ffc266' },
  { id: 'slate', fa: 'سنگی', en: 'Slate', light: '#4a6076', dark: '#a3b6cc' },
];
type PublishedPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'all';
type SortMode = 'published' | 'updated' | 'cvss';
type Filters = { sourceId: string; minimumCvss: number; product: string; year: string; month: string; day: string; after: string };
type FilterPreset = { name: string; severity: string; filters: Filters };
const emptyFilters: Filters = { sourceId: '', minimumCvss: 0, product: '', year: '', month: '', day: '', after: '' };
const severities = ['critical', 'high', 'medium', 'low', 'unknown'] as const;
const isMacPlatform = /Mac|iPhone|iPad|iPod/.test(navigator.platform || '');
const persianNumbers = '۰۱۲۳۴۵۶۷۸۹';
function digits(value: string) { return value.replace(/[۰-۹]/g, (digit) => String(persianNumbers.indexOf(digit))); }
function normalize(value: string) {
  return digits(value).toLocaleLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200e\u200f]/g, ' ').replace(/\s+/g, ' ').trim();
}
function readArray(key: string): string[] {
  try { const data = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(data) ? data.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
function sanitizePresets(value: unknown): FilterPreset[] {
  if (!Array.isArray(value)) return [];
  const result: FilterPreset[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { name, severity, filters } = item as { name?: unknown; severity?: unknown; filters?: unknown };
    if (typeof name !== 'string' || !name.trim() || !filters || typeof filters !== 'object') continue;
    const raw = filters as Record<string, unknown>;
    result.push({
      name: name.trim(),
      severity: typeof severity === 'string' ? severity : '',
      filters: {
        sourceId: typeof raw.sourceId === 'string' ? raw.sourceId : '',
        minimumCvss: typeof raw.minimumCvss === 'number' && Number.isFinite(raw.minimumCvss) ? Math.min(10, Math.max(0, raw.minimumCvss)) : 0,
        product: typeof raw.product === 'string' ? raw.product : '',
        year: typeof raw.year === 'string' ? raw.year : '',
        month: typeof raw.month === 'string' ? raw.month : '',
        day: typeof raw.day === 'string' ? raw.day : '',
        after: typeof raw.after === 'string' ? raw.after : '',
      },
    });
  }
  return result;
}
function readVisibleSeverities(): string[] {
  try {
    const raw = localStorage.getItem('sift-visible-severity');
    if (raw === null) return [...severities];
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [...severities];
    const valid = value.filter((item): item is string => typeof item === 'string' && (severities as readonly string[]).includes(item));
    return value.length === 0 || valid.length > 0 ? valid : [...severities];
  } catch { return [...severities]; }
}
function appLocale(language: Language) { return language === 'fa' ? 'fa-IR' : 'en-US'; }
function formatDate(value: string, language: Language) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(appLocale(language), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}
function relativeDate(value: string, language: Language) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
  if (language === 'fa') return days === 0 ? 'امروز' : `${new Intl.NumberFormat('fa-IR').format(days)} روز پیش`;
  return days === 0 ? 'Today' : `${days}d ago`;
}
function localDayKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function localDayStart(dayKey: string): number { const [year, month, day] = dayKey.split('-').map(Number); return new Date(year, month - 1, day).getTime(); }
function publishedInRange(publishedAt: string, startMs: number, endMs: number) {
  const publishedMs = Date.parse(publishedAt);
  return !Number.isNaN(publishedMs) && publishedMs >= startMs && publishedMs < endMs;
}
function matchesPublishedPeriod(publishedAt: string, period: PublishedPeriod, language: Language) {
  if (period === 'all') return true;
  const today = new Date();
  const todayStart = localDayStart(localDayKey(today));
  if (period === 'today') return publishedInRange(publishedAt, todayStart, todayStart + 86400000);
  if (period === 'yesterday') return publishedInRange(publishedAt, todayStart - 86400000, todayStart);
  if (period === 'month') return publishedInRange(publishedAt, localDayStart(`${localDayKey(today).slice(0, 7)}-01`), todayStart + 86400000);
  const weekday = today.getDay();
  const daysSinceStart = language === 'fa' ? (weekday + 1) % 7 : (weekday + 6) % 7;
  return publishedInRange(publishedAt, todayStart - daysSinceStart * 86400000, todayStart + 86400000);
}
function severityLabel(severity: string, t: Record<string, string>) { return t[severity] || t.unknown; }

function useDialogA11y(ref: React.RefObject<HTMLElement>, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialog.focus();
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((element) => element.getClientRects().length > 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) { event.preventDefault(); dialog.focus(); return; }
      if (!dialog.contains(document.activeElement)) { event.preventDefault(); items[0].focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener('keydown', onKeyDown);
    return () => {
      dialog.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [ref]);
}

function readTheme(): ThemeChoice {
  const value = localStorage.getItem('sift-theme');
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}
function readColorTheme(): ColorTheme {
  const value = localStorage.getItem('sift-color');
  return colorThemes.some((item) => item.id === value) ? value as ColorTheme : 'royal';
}
function App() {
  const [language, setLanguage] = useState<Language>(() => localStorage.getItem('sift-language') === 'en' ? 'en' : 'fa');
  const [theme, setTheme] = useState<ThemeChoice>(readTheme);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(readColorTheme);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true);
  const [destination, setDestination] = useState<Destination>(() => new URLSearchParams(window.location.search).get('view') === 'watchlist' ? 'watchlist' : 'feed');
  const [dataset, setDataset] = useState<LoadedDataset>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [queryInput, setQueryInput] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  useEffect(() => { const timer = window.setTimeout(() => setQuery(queryInput), 350); return () => window.clearTimeout(timer); }, [queryInput]);
  const [severity, setSeverity] = useState(() => new URLSearchParams(window.location.search).get('sev') || '');
  const [publishedPeriod, setPublishedPeriod] = useState<PublishedPeriod>(() => {
    const value = new URLSearchParams(window.location.search).get('period');
    return value === 'yesterday' || value === 'week' || value === 'month' || value === 'all' ? value : 'today';
  });
  const [sortMode, setSortMode] = useState<SortMode>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('sort');
    if (fromUrl === 'updated' || fromUrl === 'cvss') return fromUrl;
    const stored = localStorage.getItem('sift-sort');
    return stored === 'updated' || stored === 'cvss' ? stored : 'published';
  });
  useEffect(() => { localStorage.setItem('sift-sort', sortMode); }, [sortMode]);
  const [filters, setFilters] = useState<Filters>(() => {
    const params = new URLSearchParams(window.location.search);
    const cvss = Number(params.get('cvss'));
    return {
      sourceId: params.get('source') || '',
      minimumCvss: Number.isFinite(cvss) && cvss > 0 ? Math.min(10, cvss) : 0,
      product: params.get('product') || '',
      year: params.get('year') || '',
      month: params.get('month') || '',
      day: params.get('day') || '',
      after: '',
    };
  });
  const [presets, setPresets] = useState<FilterPreset[]>(() => { try { return sanitizePresets(JSON.parse(localStorage.getItem('sift-filter-presets') || '[]')); } catch { return []; } });
  const [showFilters, setShowFilters] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(emptyFilters);
  const [visible, setVisible] = useState<string[]>(readVisibleSeverities);
  const [bookmarks, setBookmarks] = useState<string[]>(() => readArray('sift-bookmarks'));
  const [read, setRead] = useState<string[]>(() => readArray('sift-read'));
  const [selected, setSelected] = useState<SiftRecord | null>(null);
  const [translationMap, setTranslationMap] = useState<Map<string, { title?: string; description?: string }>>(() => new Map());
  const [translationState, setTranslationState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [visibleCount, setVisibleCount] = useState(30);
  const [toasts, setToasts] = useState<{ id: string; message: string; type: 'success' | 'info' | 'error' }[]>([]);
  const [newSinceRefresh, setNewSinceRefresh] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const t = copy[language];
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);

  const refresh = async (force = false) => {
    setLoading(true); setError(false);
    try {
      const previousIds = dataset ? new Set(dataset.records.map((record) => record.id)) : null;
      const previousVersion = dataset?.version;
      const next = await loadDataset(force);
      setDataset(next);
      if (force && !next.stale) {
        if (previousIds && previousVersion !== next.version) {
          const fresh = next.records.filter((record) => !previousIds.has(record.id) && matchesPublishedPeriod(record.publishedAt, 'week', language)).length;
          setNewSinceRefresh(fresh);
          showToast(fresh > 0 ? `${new Intl.NumberFormat(appLocale(language)).format(fresh)} ${t.newRecords}` : t.refreshSuccess, fresh > 0 ? 'info' : 'success');
        } else {
          showToast(t.refreshSuccess, 'success');
        }
      }
    }
    catch { setError(true); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    let active = true;
    if (language !== 'fa') { setTranslationMap(new Map()); setTranslationState('unavailable'); return () => { active = false; }; }
    setTranslationMap(new Map());
    setTranslationState('loading');
    void loadPersianTranslations().then((map) => { if (active) { setTranslationMap(map); setTranslationState(map.size > 0 ? 'ready' : 'unavailable'); } }).catch(() => { if (active) setTranslationState('unavailable'); });
    return () => { active = false; };
  }, [language]);
  useEffect(() => {
    if (destination !== 'feed' && destination !== 'watchlist') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'j' || event.key === 'k') {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('.record-card .record-main'));
        if (cards.length === 0) return;
        event.preventDefault();
        const current = cards.indexOf(document.activeElement as HTMLElement);
        const next = event.key === 'j' ? Math.min(current + 1, cards.length - 1) : Math.max(current - 1, 0);
        cards[next].focus();
        cards[next].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (event.key === 'Enter' && document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('record-main')) {
        document.activeElement.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [destination]);
  useEffect(() => {
    document.title = language === 'fa' ? 'SIFT — اطلاعات امنیتی' : 'SIFT — Security Intelligence';
  }, [language]);
  useEffect(() => {
    const recordId = new URLSearchParams(window.location.search).get('cve');
    if (!recordId || !dataset) return;
    const record = dataset.records.find((item) => item.id.toLowerCase() === recordId.toLowerCase());
    if (record) {
      setSelected(record);
      setRead((current) => current.includes(record.id) ? current : [...current, record.id]);
    }
  }, [dataset]);
  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (severity) params.set('sev', severity);
    if (publishedPeriod !== 'today') params.set('period', publishedPeriod);
    if (sortMode !== 'published') params.set('sort', sortMode);
    if (destination === 'watchlist') params.set('view', 'watchlist');
    if (filters.sourceId) params.set('source', filters.sourceId);
    if (filters.product) params.set('product', filters.product);
    if (filters.minimumCvss > 0) params.set('cvss', String(filters.minimumCvss));
    if (filters.year) params.set('year', digits(filters.year));
    if (filters.month) params.set('month', digits(filters.month));
    if (filters.day) params.set('day', digits(filters.day));
    const next = params.toString();
    const current = window.location.search.replace(/^\?/, '');
    if (next === current) return;
    window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`);
  }, [query, severity, publishedPeriod, sortMode, destination, filters]);
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: `${import.meta.env.BASE_URL}`, updateViaCache: 'none' }).catch(() => undefined);
  }, []);
  useEffect(() => { document.documentElement.lang = language; document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr'; }, [language]);
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const update = () => setSystemDark(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  useEffect(() => { document.body.dataset.theme = isDark ? 'dark' : 'light'; document.documentElement.dataset.theme = isDark ? 'dark' : 'light'; }, [isDark]);
  useEffect(() => { document.documentElement.dataset.color = colorTheme; localStorage.setItem('sift-color', colorTheme); }, [colorTheme]);
  useEffect(() => { localStorage.setItem('sift-language', language); }, [language]);
  useEffect(() => { localStorage.setItem('sift-theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('sift-bookmarks', JSON.stringify(bookmarks)); }, [bookmarks]);
  useEffect(() => { localStorage.setItem('sift-read', JSON.stringify(read)); }, [read]);
  useEffect(() => { localStorage.setItem('sift-visible-severity', JSON.stringify(visible)); }, [visible]);
  useEffect(() => { localStorage.setItem('sift-filter-presets', JSON.stringify(presets)); }, [presets]);
  useEffect(() => { setVisibleCount(30); }, [query, severity, destination, filters, publishedPeriod]);
  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 600);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const records = useMemo(() => {
    if (!dataset) return [];
    const queryText = normalize(query);
    const filtered = dataset.records.filter((record) => {
      if (destination === 'watchlist' && !bookmarks.includes(record.id)) return false;
      if (!matchesPublishedPeriod(record.publishedAt, publishedPeriod, language)) return false;
      if (!visible.includes(record.severity)) return false;
      if (severity && record.severity !== severity) return false;
      if (filters.sourceId && !record.sourceIds.some((source) => normalize(source).includes(normalize(filters.sourceId)))) return false;
      if (filters.minimumCvss > 0 && (record.cvss === null || record.cvss < filters.minimumCvss)) return false;
      if (filters.product && !normalize(record.products.join(' ')).includes(normalize(filters.product))) return false;
      if (filters.year && record.publishedAt.slice(0, 4) !== digits(filters.year).padStart(4, '0')) return false;
      if (filters.month && record.publishedAt.slice(5, 7) !== digits(filters.month).padStart(2, '0')) return false;
      if (filters.day && record.publishedAt.slice(8, 10) !== digits(filters.day).padStart(2, '0')) return false;
      if (filters.after && record.publishedAt.slice(0, 10) < digits(filters.after)) return false;
      if (queryText) {
        const translated = translationMap.get(record.id);
        const haystack = normalize([record.id, record.title, record.description, record.sourceIds.join(' '), record.publishedAt, record.products.join(' '), language === 'fa' ? translated?.title || '' : '', language === 'fa' ? translated?.description || '' : ''].join(' '));
        if (!haystack.includes(queryText)) return false;
      }
      return true;
    });
    return filtered.sort((a, b) => {
      if (sortMode === 'cvss') return (b.cvss ?? -1) - (a.cvss ?? -1) || b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id);
      if (sortMode === 'updated') return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
      return b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id);
    });
  }, [dataset, destination, query, severity, filters, visible, bookmarks, translationMap, language, publishedPeriod, sortMode]);

  const severityCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!dataset) return counts;
    for (const record of dataset.records) {
      if (!matchesPublishedPeriod(record.publishedAt, publishedPeriod, language)) continue;
      counts.set(record.severity, (counts.get(record.severity) || 0) + 1);
      counts.set('', (counts.get('') || 0) + 1);
    }
    return counts;
  }, [dataset, publishedPeriod, language]);
  const unreadWatchlist = useMemo(() => bookmarks.filter((id) => !read.includes(id)).length, [bookmarks, read]);
  const toggleBookmark = useCallback((id: string) => {
    const adding = !bookmarks.includes(id);
    setBookmarks((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void showToast(adding ? t.saved : t.save, 'success');
  }, [bookmarks, t.saved, t.save]);
  const toggleRead = useCallback((id: string) => {
    const marking = !read.includes(id);
    setRead((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void showToast(marking ? t.read : t.unread, 'info');
  }, [read, t.read, t.unread]);
  const openRecord = useCallback((record: SiftRecord) => { setSelected(record); setRead((current) => current.includes(record.id) ? current : [...current, record.id]); }, []);
  const navigateBack = () => {
    if (selected) setSelected(null);
    else if (showFilters) setShowFilters(false);
    else if (destination !== 'feed') setDestination('feed');
  };
  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((current) => [...current, { id, message, type }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 3000);
  };
  const exportRecords = (format: 'csv' | 'json') => {
    if (records.length === 0) return;
    const rows = records.map((record) => ({
      id: record.id, title: record.title, severity: record.severity, cvss: record.cvss ?? '',
      published: record.publishedAt, updated: record.updatedAt, status: record.status,
      products: record.products.join('; '), sources: record.sourceIds.join('; '),
    }));
    const blob = format === 'json'
      ? new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
      : new Blob([[Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sift-${destination}-${new Date().toISOString().slice(0, 10)}.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
    showToast(t.exported, 'success');
  };
  const nav = [
    { id: 'feed' as const, label: t.feed, icon: LayoutGrid },
    { id: 'watchlist' as const, label: t.watchlist, icon: Bookmark },
    { id: 'updates' as const, label: t.checkUpdates, icon: RefreshCw },
    { id: 'settings' as const, label: t.settings, icon: Settings },
  ];
  const title = destination === 'settings' ? t.settingsTitle : destination === 'updates' ? t.checkUpdates : destination === 'watchlist' ? t.watchlist : t.cve;
  const contentTitle = title;
  const isStale = Boolean(dataset?.stale || (error && dataset));

  return <div className={`app-shell ${isDark ? 'theme-dark' : 'theme-light'}`}>
    <aside className="app-sidebar">
      <Brand language={language} />
      <div className="side-label">{t.overview}</div>
      <nav className="side-nav" aria-label={t.overview}>
        {nav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${destination === id ? 'active' : ''}`} onClick={() => { setDestination(id); setSelected(null); }}>
          <Icon size={18} strokeWidth={destination === id ? 2.2 : 1.8} /><span>{label}</span>
          {id === 'watchlist' && unreadWatchlist > 0 && <b className="nav-badge">{unreadWatchlist > 99 ? '99+' : new Intl.NumberFormat(appLocale(language)).format(unreadWatchlist)}</b>}
        </button>)}
      </nav>
      <div className="sidebar-spacer" />
      <div className="side-source"><span className={`status-dot ${isStale ? 'status-offline' : ''}`} /><span>{isStale ? t.offlineStatus : t.online}</span></div>
      <div className="sidebar-foot"><span>v{__APP_VERSION__}</span><span className="foot-divider" /> <span>SIFT Intelligence</span></div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="breadcrumb">{destination !== 'feed' && <button className="breadcrumb-back" aria-label={t.back} onClick={navigateBack}>{language === 'fa' ? <ArrowRight size={15} /> : <ArrowLeft size={15} />}{t.back}</button>}<span className="breadcrumb-root">SIFT</span><span className="crumb-slash">/</span><span>{title}</span></div>
        <div className="top-actions">
          <span className={`source-status ${isStale ? 'status-offline' : ''}`}><i />{isStale ? t.offlineStatus : t.online}</span>
          <button className="icon-button" aria-label={t.refreshData} title={t.refreshData} onClick={() => void refresh(true)} disabled={loading}><RefreshCw size={18} className={loading ? 'spin' : ''} /></button>
          <button className="icon-button" aria-label={t.settings} onClick={() => setDestination('settings')}><Settings size={18} /></button>
          <button className="icon-button" aria-label={isDark ? t.light : t.dark} title={isDark ? t.light : t.dark} onClick={() => setTheme(isDark ? 'light' : 'dark')}>{isDark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="lang-switch" onClick={() => setLanguage(language === 'fa' ? 'en' : 'fa')}><Globe2 size={16} /><span>{language === 'fa' ? 'EN' : 'فا'}</span></button>
        </div>
      </header>
      {loading && !dataset && destination !== 'settings' && destination !== 'updates' && (
        <>
          <div className="refreshing-banner"><LoaderCircle className="spin" size={15} />{t.loading}</div>
          <div className="record-list" style={{ opacity: 0.55 }}>
            {[0, 1, 2].map((i) => (
              <article key={i} className="record-card record-skeleton">
                <div className="record-main"><div className="record-topline"><span className="record-id skeleton-line"></span><span className="record-time skeleton-line"></span></div><div className="record-title-line"><span className="record-title skeleton-block"></span><span className="severity-tag skeleton-chip"></span></div><div className="record-description skeleton-block"></div><div className="record-footer"><div className="record-chips"><span className="data-chip skeleton-chip"></span><span className="data-chip skeleton-chip"></span></div></div></div>
              </article>
            ))}
          </div>
        </>
      )}

      {destination === 'settings' ? <SettingsView language={language} theme={theme} colorTheme={colorTheme} visible={visible} t={t} setLanguage={setLanguage} setTheme={setTheme} setColorTheme={setColorTheme} setVisible={setVisible} dataset={dataset} error={error} onRefresh={() => void refresh(true)} /> : destination === 'updates' ? <UpdateView t={t} language={language} /> : <>
        <section className="page-heading">
          <div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><Shield size={14} /></span>{t.tagline}</div><h1>{contentTitle}</h1><p>{destination === 'feed' ? t.feedIntro : t.saved}</p></div>
          <div className="heading-meta"><div className="dataset-meta"><span className="meta-label">{t.database}</span><strong>#{dataset?.version ?? '—'}</strong></div><div className="meta-separator" /><div className="dataset-meta"><span className="meta-label">{t.records}</span><strong>{new Intl.NumberFormat(appLocale(language)).format(dataset?.records.length || 0)}</strong></div></div>
        </section>
        {language === 'fa' && translationState === 'unavailable' && dataset && <div className="translations-notice"><Info size={16} />{t.translationsUnavailable}</div>}
        <div className="content-wrap">
          {error && dataset && <div className="refresh-error-banner"><Info size={16} />{t.refreshError}<button onClick={() => void refresh(true)}>{t.retry}</button></div>}
          <section className="search-panel">
            <div className="search-field"><Search size={20} /><input ref={searchInputRef} value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder={t.search} aria-label={t.search} /><kbd>{isMacPlatform ? '⌘ K' : 'Ctrl K'}</kbd>{queryInput && <button className="clear-query" onClick={() => setQueryInput('')} aria-label={t.close}><X size={15} /></button>}</div>
            <button className={`filter-button ${hasFilters(filters) ? 'has-filter' : ''}`} onClick={() => { setDraftFilters(filters); setShowFilters(true); }}><SlidersHorizontal size={17} /><span>{t.filters}</span>{hasFilters(filters) && <b>{activeFilterCount(filters)}</b>}</button>
          </section>
          <div className="filter-row">
            <div className="severity-pills">
              {[['', t.all], ...severities.map((item) => [item, severityLabel(item, t)] as [string, string])].map(([value, label]) => <button key={value || 'all'} className={`severity-pill ${severity === value ? 'selected' : ''} ${value ? `sev-${value}` : ''}`} onClick={() => setSeverity(value)}>{value && <i />}{label}<b className="pill-count">{new Intl.NumberFormat(appLocale(language)).format(severityCounts.get(value) || 0)}</b></button>)}
            </div>
          </div>
          <div className="period-filter" role="group" aria-label={t.publishedPeriod}>
            <span>{t.publishedPeriod}:</span>
            {([['today', t.today], ['yesterday', t.yesterday], ['week', t.thisWeek], ['month', t.thisMonth], ['all', t.all]] as [PublishedPeriod, string][]).map(([period, label]) => <button key={period} type="button" className={publishedPeriod === period ? 'selected' : ''} aria-pressed={publishedPeriod === period} onClick={() => setPublishedPeriod(period)}>{label}</button>)}
          </div>

          {error && !dataset ? <div className="state-panel error-panel"><div className="state-icon error"><Database /></div><h2>{t.failed}</h2><p>{t.dataError}</p><button className="primary-button" onClick={() => void refresh(true)}><ArrowUpRight size={16} />{t.retry}</button></div> : loading && !dataset ? <div className="state-panel"><LoaderCircle className="spin" size={28} /><p>{t.loading}</p></div> : <>
            {dataset?.stale && <div className="stale-banner"><Info size={16} />{t.stale}<button onClick={() => void refresh(true)}>{t.retry}</button>{publishedPeriod === 'today' && <button onClick={() => setPublishedPeriod('all')}>{t.all}</button>}</div>}
            {newSinceRefresh > 0 && destination === 'feed' && <div className="new-records-banner"><CheckCheck size={16} />{new Intl.NumberFormat(appLocale(language)).format(newSinceRefresh)} {t.newRecords}<button onClick={() => { setPublishedPeriod('week'); setSeverity(''); setNewSinceRefresh(0); }}>{t.viewNew}</button><button className="banner-close" aria-label={t.close} onClick={() => setNewSinceRefresh(0)}><X size={14} /></button></div>}
            <div className="results-heading"><div><h2>{destination === 'feed' ? t.cve : title}</h2><span className="result-count">{new Intl.NumberFormat(appLocale(language)).format(records.length)} {t.results}</span></div><div className="results-actions"><span className="updated-at"><span className="status-dot" />{dataset?.generatedAt ? `${t.generated} ${formatDate(dataset.generatedAt, language)}` : ''}</span>{records.length > 0 && <div className="export-buttons"><button className="icon-button" aria-label={t.exportCsv} title={t.exportCsv} onClick={() => exportRecords('csv')}><FileDown size={16} /></button><button className="icon-button" aria-label={t.exportJson} title={t.exportJson} onClick={() => exportRecords('json')}><FileJson size={16} /></button></div>}</div></div>
            {records.length === 0 ? <div className="empty-panel"><div className="empty-symbol"><Search size={22} /></div><h3>{destination === 'watchlist' ? t.emptyWatch : t.noResults}</h3><p>{t.noResultsHint}</p>{(queryInput || hasFilters(filters) || severity || publishedPeriod !== 'today' || visible.length === 0) && <button className="text-button" onClick={() => { setQueryInput(''); setSeverity(''); setFilters(emptyFilters); setPublishedPeriod('all'); setVisible([...severities]); }}>{t.clear}</button>}</div> : <div className="record-list">{records.slice(0, visibleCount).map((record, index) => <RecordCard key={record.id} record={record} index={index} language={language} t={t} read={read.includes(record.id)} bookmarked={bookmarks.includes(record.id)} translation={translationMap.get(record.id)} onOpen={openRecord} onBookmark={toggleBookmark} />)}</div>}
            {records.length > visibleCount && <button className="load-more" onClick={() => setVisibleCount((count) => count + 30)}>{t.showMore}<ChevronDown size={16} /></button>}
          </>}
        </div>
      </>}
      <SiteFooter t={t} />
      {showBackToTop && <button className="back-to-top" aria-label={t.backToTop} title={t.backToTop} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><ArrowUp size={18} /></button>}
      <div className="toast-container">
        {toasts.map(({ id, message, type }) => (
          <div key={id} className={`toast toast-${type}`} role="status" aria-live="polite">{type === 'success' ? <Check size={16} /> : type === 'error' ? <Info size={16} /> : <BookmarkCheck size={16} />}{message}</div>
        ))}
      </div>
    </main>

    <nav className="mobile-nav" aria-label={t.overview}>{nav.map(({ id, label, icon: Icon }) => <button key={id} className={destination === id ? 'active' : ''} onClick={() => { setDestination(id); setSelected(null); }}><span className="mobile-nav-icon"><Icon size={20} />{id === 'watchlist' && unreadWatchlist > 0 && <b className="nav-badge nav-badge-mobile">{unreadWatchlist > 99 ? '99+' : unreadWatchlist}</b>}</span><span>{label}</span></button>)}</nav>

    {selected && <RecordDialog record={selected} language={language} t={t} read={read.includes(selected.id)} bookmarked={bookmarks.includes(selected.id)} translation={translationMap.get(selected.id)} onClose={() => setSelected(null)} onBookmark={() => toggleBookmark(selected.id)} onRead={() => toggleRead(selected.id)} onToast={showToast} />}
    {showFilters && <FilterDialog draft={draftFilters} setDraft={setDraftFilters} presets={presets} sortMode={sortMode} onSortMode={setSortMode} onApply={() => { setFilters(draftFilters); if (hasDateFilters(draftFilters)) setPublishedPeriod('all'); setShowFilters(false); }} onChoosePreset={(preset) => { setFilters(preset.filters); setDraftFilters(preset.filters); setSeverity(preset.severity); if (hasDateFilters(preset.filters)) setPublishedPeriod('all'); setShowFilters(false); }} onSavePreset={(name) => { const preset = { name: name.trim(), severity, filters: draftFilters }; if (preset.name) setPresets((current) => [...current.filter((item) => item.name !== preset.name), preset]); }} onDeletePreset={(name) => setPresets((current) => current.filter((item) => item.name !== name))} onClear={() => { setDraftFilters(emptyFilters); setFilters(emptyFilters); setSeverity(''); setShowFilters(false); }} onClose={() => setShowFilters(false)} t={t} language={language} />}
  </div>;
}
function hasFilters(filters: Filters) { return filters.minimumCvss > 0 || Object.entries(filters).some(([key, value]) => key !== 'minimumCvss' && Boolean(value)); }
function hasDateFilters(filters: Filters) { return Boolean(filters.year || filters.month || filters.day || filters.after); }
function activeFilterCount(filters: Filters) { return Number(filters.minimumCvss > 0) + Object.entries(filters).filter(([key, value]) => key !== 'minimumCvss' && Boolean(value)).length; }
function Brand({ language }: { language: Language }) {
  const [logoFailed, setLogoFailed] = useState(false);
  return <div className="brand">{logoFailed ? <span className="brand-mark">S</span> : <img src={`${import.meta.env.BASE_URL}sift-logo.png`} alt="" onError={() => setLogoFailed(true)} />}<div><strong>SIFT</strong><span>{language === 'fa' ? 'هوشمندی امنیتی' : 'SECURITY INTELLIGENCE'}</span></div></div>;
}
function SiteFooter({ t }: { t: Record<string, string> }) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  return <footer className="site-footer"><div className="footer-creator">{avatarFailed ? <span className="footer-avatar-fallback">EN</span> : <img src={`${import.meta.env.BASE_URL}erfan-avatar.png`} alt="Erfan Nahidi" onError={() => setAvatarFailed(true)} />}<div><span className="footer-kicker">{t.developer}</span><strong>Made with ❤️ by Erfan Nahidi</strong><small>{t.copyright}</small></div></div><div className="footer-links"><a className="footer-contact" href="mailto:contact@siftapp.ir"><ExternalLink size={14} />{t.contact}</a><a className="footer-star" href="https://github.com/ErfanNahidi/SIFT" target="_blank" rel="noreferrer"><Star size={16} />{t.starProject}</a><a className="footer-github" href="https://github.com/ErfanNahidi/SIFT" target="_blank" rel="noreferrer"><ExternalLink size={14} />github.com/ErfanNahidi/SIFT</a><span className="footer-version">v{__APP_VERSION__}</span></div></footer>;
}
function SeverityTag({ severity, t }: { severity: string; t: Record<string, string> }) { return <span className={`severity-tag sev-${severity}`}><i />{severityLabel(severity, t)}</span>; }
function useRecordText(record: SiftRecord, language: Language, translation?: { title?: string; description?: string }) {
  const [auto, setAuto] = useState<{ title?: string; description?: string } | null>(null);
  const needsAuto = language === 'fa' && !translation?.title;
  useEffect(() => {
    if (!needsAuto) return;
    let active = true;
    void Promise.all([
      autoTranslateText(record.title),
      record.description ? autoTranslateText(record.description) : Promise.resolve(null),
    ]).then(([title, description]) => {
      if (active && (title || description)) setAuto({ title: title || undefined, description: description || undefined });
    });
    return () => { active = false; };
  }, [needsAuto, record.title, record.description]);
  if (language !== 'fa') return { title: record.title, description: record.description, translating: false };
  return {
    title: translation?.title || auto?.title || record.title,
    description: translation?.description || auto?.description || record.description,
    translating: needsAuto && !auto,
  };
}
const RecordCard = memo(function RecordCard({ record, index, language, t, read, bookmarked, translation, onOpen, onBookmark }: { record: SiftRecord; index: number; language: Language; t: Record<string, string>; read: boolean; bookmarked: boolean; translation?: { title?: string; description?: string }; onOpen: (record: SiftRecord) => void; onBookmark: (id: string) => void }) {
  const { title, description, translating } = useRecordText(record, language, translation);
  return <article className={`record-card ${read ? 'is-read' : ''}`} style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}>
    <button className="record-main" onClick={() => onOpen(record)}>
      <span className="record-topline"><span className="record-id">{record.id}</span><span className="record-dot">·</span><span className="record-time"><CalendarDays size={13} />{formatDate(record.publishedAt, language)}</span><span className="record-relative">{relativeDate(record.updatedAt, language)}</span>{!read && <span className="unread-dot" aria-label={t.unread} />}</span>
      <span className="record-title-line"><span className={`record-title ${translating ? 'is-translating' : ''}`} role="heading" aria-level={3}>{title}</span><SeverityTag severity={record.severity} t={t} /></span>
      <span className={`record-description ${translating ? 'is-translating' : ''}`}>{description || t.noDescription}</span>
      <span className="record-footer"><span className="record-chips">{record.cvss !== null && <span className="data-chip"><Activity size={13} />CVSS <strong>{record.cvss.toFixed(1)}</strong></span>}{record.products.slice(0, 2).map((product) => <span className="data-chip product-chip" key={product}>{product}</span>)}{record.patchInfo?.fixed_versions?.[0] && <span className="patch-chip"><Check size={12} />{t.fixed}</span>}</span><span className="record-open"><ArrowUpRight size={15} /></span></span>
    </button>
    <button className={`bookmark-button ${bookmarked ? 'bookmarked' : ''}`} aria-label={bookmarked ? t.saved : t.save} title={bookmarked ? t.saved : t.save} onClick={() => onBookmark(record.id)}>{bookmarked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button>
  </article>;
});
function FilterDialog({ draft, setDraft, presets, sortMode, onSortMode, onApply, onClear, onClose, onChoosePreset, onSavePreset, onDeletePreset, t, language }: { draft: Filters; setDraft: (value: Filters) => void; presets: FilterPreset[]; sortMode: SortMode; onSortMode: (mode: SortMode) => void; onApply: () => void; onClear: () => void; onClose: () => void; onChoosePreset: (preset: FilterPreset) => void; onSavePreset: (name: string) => void; onDeletePreset: (name: string) => void; t: Record<string, string>; language: Language }) {
  const [presetName, setPresetName] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y(dialogRef, onClose);
  const field = (key: keyof Filters, label: string, placeholder = '') => <label className="form-field"><span>{label}</span><input value={draft[key]} placeholder={placeholder} onChange={(event) => setDraft({ ...draft, [key]: key === 'minimumCvss' ? Math.min(10, Math.max(0, Number(event.target.value) || 0)) : digits(event.target.value) })} /></label>;
  const validateDate = () => {
    if (draft.month && (!/^\d{1,2}$/.test(draft.month) || Number(draft.month) < 1 || Number(draft.month) > 12)) return false;
    if (draft.day && (!/^\d{1,2}$/.test(draft.day) || Number(draft.day) < 1 || Number(draft.day) > 31)) return false;
    if (draft.year && !/^\d{4}$/.test(draft.year)) return false;
    return true;
  };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="filter-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="filter-title"><div className="modal-heading"><div><span className="modal-kicker"><ListFilter size={14} />SIFT / FILTERS</span><h2 id="filter-title">{t.filters}</h2></div><button className="icon-button" onClick={onClose} aria-label={t.close}><X size={19} /></button></div><p className="modal-intro">{language === 'fa' ? 'برای دقیق‌تر کردن فهرست، چند شرط را با هم ترکیب کنید.' : 'Combine criteria to narrow down the intelligence feed.'}</p><div className="filter-form">{field('sourceId', language === 'fa' ? 'منبع' : 'Source', 'nvd')}<label className="form-field"><span>{t.minCvss}<b>{draft.minimumCvss.toFixed(1)}</b></span><input type="range" min="0" max="10" step="0.5" value={draft.minimumCvss} onChange={(event) => setDraft({ ...draft, minimumCvss: Number(event.target.value) })} /></label>{field('product', t.product, t.productPlaceholder)}<div className="date-fields">{field('year', t.year, '2026')}{field('month', t.month, '01')}{field('day', t.day, '01')}</div>{field('after', t.fromDate, 'YYYY-MM-DD')}<div className="form-field"><span>{t.sortBy}</span><div className="sort-tabs sort-tabs-wide">{([['published', t.sortPublished], ['updated', t.sortUpdated], ['cvss', t.sortCvss]] as [SortMode, string][]).map(([mode, label]) => <button key={mode} type="button" className={sortMode === mode ? 'selected' : ''} aria-pressed={sortMode === mode} onClick={() => onSortMode(mode)}>{label}</button>)}</div></div></div>{presets.length > 0 && <div className="preset-list">{presets.map((preset) => <div className="preset-item" key={preset.name}><button onClick={() => onChoosePreset(preset)}>{preset.name}</button><button aria-label={t.delete} onClick={() => onDeletePreset(preset.name)}><X size={13} /></button></div>)}</div>}<div className="preset-save"><input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder={language === 'fa' ? 'نام گروه فیلتر' : 'Filter group name'} /><button disabled={!presetName.trim()} onClick={() => { onSavePreset(presetName); setPresetName(''); }}>{language === 'fa' ? 'ذخیره گروه' : 'Save group'}</button></div><div className="modal-actions"><button className="text-button" onClick={onClear}>{t.clear}</button><button className="primary-button" disabled={!validateDate()} onClick={onApply}>{t.apply}{language === 'fa' ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}</button></div></section></div>;
}
function RecordDialog({ record, language, t, read, bookmarked, translation, onClose, onBookmark, onRead, onToast }: { record: SiftRecord; language: Language; t: Record<string, string>; read: boolean; bookmarked: boolean; translation?: { title?: string; description?: string }; onClose: () => void; onBookmark: () => void; onRead: () => void; onToast: (message: string, type?: 'success' | 'info' | 'error') => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y(dialogRef, onClose);
  const { title, description, translating } = useRecordText(record, language, translation);
  const copyValue = async (value: string, message: string) => {
    try { await navigator.clipboard.writeText(value); onToast(message, 'success'); }
    catch { onToast(t.copyFailed, 'error'); }
  };
  const versions = record.affectedVersions.filter((item) => item.vulnerable !== false);
  return <div className="modal-backdrop detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><article className="detail-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="detail-title"><header className="detail-top"><button className="back-button" onClick={onClose}>{language === 'fa' ? <ArrowRight size={16} /> : <ArrowLeft size={16} />}{t.back}</button><div className="detail-actions"><button className="icon-button" onClick={() => void copyValue(record.id, t.copiedId)} aria-label={t.copyId} title={t.copyId}><Copy size={17} /></button><button className="icon-button" onClick={() => void copyValue(`${window.location.origin}${window.location.pathname}?cve=${encodeURIComponent(record.id)}`, t.copiedLink)} aria-label={t.copyLink} title={t.copyLink}><ExternalLink size={17} /></button><button className={`icon-button ${bookmarked ? 'bookmarked' : ''}`} onClick={onBookmark} aria-label={bookmarked ? t.saved : t.save}>{bookmarked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button><button className="icon-button" onClick={onClose} aria-label={t.close}><X size={19} /></button></div></header><div className="detail-content"><div className="detail-overline"><SeverityTag severity={record.severity} t={t} /><span className="record-id">{record.id}</span><span className={`status-pill status-${record.status}`}>{record.status.replaceAll('_', ' ')}</span></div><h1 id="detail-title" className={translating ? 'is-translating' : ''}>{title}</h1><p className={`detail-description ${translating ? 'is-translating' : ''}`}>{description || t.noDescription}</p><div className="detail-stats"><div><span>{t.published}</span><strong>{formatDate(record.publishedAt, language)}</strong></div><div><span>{t.updated}</span><strong>{formatDate(record.updatedAt, language)}</strong></div><div><span>{t.source}</span><strong>{record.sourceIds.join(', ') || '—'}</strong></div>{record.cvss !== null && <div><span>{t.cvss}</span><strong className="cvss-value">{record.cvss.toFixed(1)} <small>/ 10</small></strong></div>}</div><section className="detail-section"><h2>{t.products}</h2>{record.products.length ? <div className="detail-tags">{record.products.map((product) => <span key={product}>{product}</span>)}</div> : <p className="detail-muted">—</p>}</section><section className="detail-section"><h2>{t.patch}</h2>{record.patchInfo && (record.patchInfo.status || record.patchInfo.fixed_versions?.length) && <div className="patch-detail"><div className="patch-status-icon"><Check size={17} /></div><div><strong>{record.patchInfo.status?.replaceAll('_', ' ') || t.noPatch}</strong>{record.patchInfo.fixed_versions?.slice(0, 10).map((item, index) => <div className="version-line" key={index}>{formatPatchVersion(item)}{item.range_type === 'GIT' ? ` · ${t.fixCommit}` : ''}</div>)}{record.patchInfo.source_url && <a className="safe-link" href={safeUrl(record.patchInfo.source_url)} target="_blank" rel="noreferrer">{record.patchInfo.source || 'Patch source'}<ExternalLink size={13} /></a>}</div></div>}{versions.length > 0 && <div className="patch-detail"><Info size={18} /><div><strong>{t.versions}</strong>{versions.slice(0, 8).map((item, index) => <div className="version-line" key={index}>{formatVersion(item)}</div>)}</div></div>}{!record.patchInfo?.status && !record.patchInfo?.fixed_versions?.length && versions.length === 0 && <p className="detail-muted">{t.noPatch}</p>}</section>{record.references.length > 0 && <section className="detail-section"><h2>{t.references}<span className="section-count">{record.references.length}</span></h2><div className="reference-list">{record.references.slice(0, 12).map((url) => <a key={url} href={safeUrl(url)} target="_blank" rel="noreferrer"><span>{url.replace(/^https:\/\//, '')}</span><ArrowUpRight size={15} /></a>)}</div></section>}{record.sourceIds.includes('nvd') && <div className="nvd-notice"><Info size={15} />{t.nvdNotice}</div>}<div className="detail-bottom"><button className={`primary-button ${bookmarked ? 'saved-button' : ''}`} onClick={onBookmark}>{bookmarked ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{bookmarked ? t.saved : t.save}</button><button className="text-button" onClick={onRead}>{read ? t.markUnread : t.markRead}</button></div></div></article></div>;
}
function safeUrl(value: string) { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : '#'; } catch { return '#'; } }
function formatVersion(item: Record<string, unknown>) {
  const product = typeof item.product === 'string' ? `${item.product}: ` : '';
  if (typeof item.version === 'string') return `${product}${item.version}`;
  const start = item.start_including ?? item.start_excluding;
  const end = item.end_including ?? item.end_excluding;
  const startSymbol = item.start_including !== undefined ? '≥' : '>';
  const endSymbol = item.end_including !== undefined ? '≤' : '<';
  return `${product}${start ? `${startSymbol} ${start}` : '—'}${end ? ` · ${endSymbol} ${end}` : ''}`;
}
function formatPatchVersion(item: Record<string, unknown>) {
  const version = typeof item.version === 'string' ? item.version : '';
  const packageName = typeof item.package === 'string' ? item.package : '';
  const name = [packageName, version].filter(Boolean).join(' ');
  return name || '—';
}
type AndroidRelease = { tag_name: string; name: string; html_url: string; body: string; published_at: string; prerelease: boolean; apk: { name: string; size: number; url: string }; checksum: { name: string; url: string } | undefined };
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function pickReleaseAssets(assets: unknown[]): { apk: { name: string; size: number; url: string }; checksum: { name: string; url: string } | undefined } | null {
  const objects = assets.filter(isRecord);
  const apks = objects.filter((asset) => typeof asset.name === 'string' && asset.name.toLowerCase().endsWith('.apk') && typeof asset.browser_download_url === 'string' && /^https:\/\/github\.com\/ErfanNahidi\/SIFT\/releases\/download\//i.test(asset.browser_download_url));
  const apk = apks.find((asset) => typeof asset.name === 'string' && /universal/i.test(asset.name)) ?? apks[0];
  if (!apk || typeof apk.name !== 'string' || typeof apk.browser_download_url !== 'string') return null;
  const checksum = objects.find((asset) => typeof asset.name === 'string' && asset.name === `${apk.name}.sha256`)
    ?? objects.find((asset) => typeof asset.name === 'string' && asset.name.toLowerCase().endsWith('.apk.sha256') && typeof asset.browser_download_url === 'string' && /^https:\/\/github\.com\/ErfanNahidi\/SIFT\/releases\/download\//i.test(asset.browser_download_url));
  const checksumValue = checksum && typeof checksum.name === 'string' && typeof checksum.browser_download_url === 'string'
    ? { name: checksum.name, url: checksum.browser_download_url } : undefined;
  return { apk: { name: apk.name, size: Number(apk.size) || 0, url: apk.browser_download_url }, checksum: checksumValue };
}
let releasesCache: { at: number; items: AndroidRelease[] } | undefined;
const RELEASES_TTL_MS = 10 * 60 * 1000;
async function fetchReleases(force = false, signal?: AbortSignal): Promise<AndroidRelease[]> {
  if (!force && releasesCache && Date.now() - releasesCache.at < RELEASES_TTL_MS) return releasesCache.items;
  const response = await fetch('https://api.github.com/repos/ErfanNahidi/SIFT/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal });
  if (!response.ok) throw new Error(`GitHub API ${response.status}`);
  const value: unknown = await response.json();
  if (!Array.isArray(value)) throw new Error('Invalid release list');
  const candidates = value.filter((item): item is Record<string, unknown> => isRecord(item) && item.draft !== true && Array.isArray(item.assets))
    .map((item) => {
      const assets = item.assets;
      if (!Array.isArray(assets)) return null;
      const picked = pickReleaseAssets(assets);
      if (!picked) return null;
      return {
        tag_name: typeof item.tag_name === 'string' ? item.tag_name : '',
        name: typeof item.name === 'string' && item.name ? item.name : typeof item.tag_name === 'string' ? item.tag_name : 'SIFT',
        html_url: typeof item.html_url === 'string' ? item.html_url : 'https://github.com/ErfanNahidi/SIFT/releases',
        body: typeof item.body === 'string' ? item.body : '',
        published_at: typeof item.published_at === 'string' ? item.published_at : typeof item.created_at === 'string' ? item.created_at : '',
        prerelease: item.prerelease === true,
        apk: picked.apk,
        checksum: picked.checksum,
      } satisfies AndroidRelease;
    })
    .filter((item): item is AndroidRelease => item !== null)
    .sort((a, b) => Date.parse(b.published_at || '') - Date.parse(a.published_at || ''));
  releasesCache = { at: Date.now(), items: candidates };
  return candidates;
}
function UpdateView({ t, language }: { t: Record<string, string>; language: Language }) {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [releaseLogoFailed, setReleaseLogoFailed] = useState(false);
  const [loadingRelease, setLoadingRelease] = useState(true);
  const [releaseError, setReleaseError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setLoadingRelease(true); setReleaseError(false);
    fetchReleases(attempt > 0, controller.signal)
      .then((value) => {
        if (!active) return;
        setRelease(value.find((item) => !item.prerelease) ?? value[0] ?? null);
      })
      .catch(() => { if (active) setReleaseError(true); })
      .finally(() => { window.clearTimeout(timer); if (active) setLoadingRelease(false); });
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [attempt]);
  const formattedSize = release ? `${(release.apk.size / (1024 * 1024)).toFixed(1)} MB` : '';
  return <section className="download-page"><div className="page-heading download-heading"><div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><RefreshCw size={14} /></span>SIFT / ANDROID</div><h1>{t.checkUpdates}</h1><p>{t.checkUpdatesDescription}</p></div><a className="all-releases-link" href="https://github.com/ErfanNahidi/SIFT/releases" target="_blank" rel="noreferrer"><ExternalLink size={15} />{t.allReleases}</a></div>
    <div className="download-content">{loadingRelease ? <div className="download-state"><LoaderCircle className="spin" size={27} /><p>{t.checkingUpdates}</p></div> : releaseError ? <div className="download-state"><div className="download-state-icon"><CircleHelp size={20} /></div><h2>{t.releaseError}</h2><p>{language === 'fa' ? 'اتصال به GitHub برقرار نشد.' : 'Could not connect to GitHub.'}</p><button className="primary-button" onClick={() => setAttempt((value) => value + 1)}><Activity size={15} />{t.tryAgain}</button></div> : release ? <>
      <article className="release-card"><div className="release-banner"><div className="release-art">{releaseLogoFailed ? <span className="release-logo-fallback">S</span> : <img src={`${import.meta.env.BASE_URL}sift-logo.png`} alt="SIFT" onError={() => setReleaseLogoFailed(true)} />}</div><div className="release-summary"><span className="release-kicker"><span className="status-dot" />{t.latestVersion}{release.prerelease && <span className="release-prerelease">{t.prerelease}</span>}</span><h2>{release.name}</h2><div className="release-meta"><span className="release-version">{release.tag_name}</span><span>·</span><span>{t.androidApp}</span><span>·</span><span>{formattedSize}</span></div></div><span className="release-badge">ANDROID</span></div><div className="release-details"><div className="release-date"><CalendarDays size={15} /><span>{t.releaseDate}</span><strong>{formatDate(release.published_at, language)}</strong></div><div className="release-buttons"><a className="primary-button download-cta" href={release.apk.url} rel="noreferrer"><Download size={17} />{t.downloadApk}<ArrowDown size={15} /></a>{release.checksum && <a className="checksum-link" href={release.checksum.url} target="_blank" rel="noreferrer"><Shield size={15} />{t.checksum}<ExternalLink size={13} /></a>}</div></div>{release.body.trim() && <div className="release-notes"><h3>{t.releaseNotes}</h3><p>{release.body.trim()}</p></div>}</article>
      <div className="download-source-note"><Shield size={16} /><p>{language === 'fa' ? 'فایل از انتشار رسمی SIFT در GitHub دریافت می‌شود. برای بررسی یکپارچگی، فایل SHA-256 کنار APK در دسترس است.' : 'The APK comes from the official SIFT GitHub release. Its SHA-256 checksum is available beside the APK.'}</p></div>
    </> : <div className="download-state"><div className="download-state-icon"><Download size={20} /></div><h2>{t.noRelease}</h2><a className="all-releases-link" href="https://github.com/ErfanNahidi/SIFT/releases" target="_blank" rel="noreferrer">{t.allReleases}<ArrowUpRight size={15} /></a></div>}</div>
  </section>;
}

function SettingsView({ language, theme, colorTheme, visible, t, setLanguage, setTheme, setColorTheme, setVisible, dataset, error, onRefresh }: { language: Language; theme: ThemeChoice; colorTheme: ColorTheme; visible: string[]; t: Record<string, string>; setLanguage: (value: Language) => void; setTheme: (value: ThemeChoice) => void; setColorTheme: (value: ColorTheme) => void; setVisible: (value: string[]) => void; dataset?: LoadedDataset; error: boolean; onRefresh: () => void }) {
  const themes: [ThemeChoice, string, React.ElementType][] = [['system', t.system, Monitor], ['light', t.light, Sun], ['dark', t.dark, Moon]];
  return <section className="settings-page">{error && <div className="refresh-error-banner"><Info size={16} />{t.refreshError}<button onClick={onRefresh}>{t.retry}</button></div>}<div className="page-heading settings-heading"><div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><Settings size={14} /></span>SIFT / PREFERENCES</div><h1>{t.settingsTitle}</h1><p>{t.settingsText}</p></div></div><div className="settings-grid"><div className="settings-card"><div className="settings-card-title"><div className="settings-icon"><Sun size={18} /></div><div><h2>{t.theme}</h2><p>{language === 'fa' ? 'ظاهر برنامه را مطابق سلیقه تنظیم کنید.' : 'Choose how SIFT looks on this device.'}</p></div></div><div className="segmented-control">{themes.map(([id, label, Icon]) => <button key={id} className={theme === id ? 'selected' : ''} onClick={() => setTheme(id)}><Icon size={16} />{label}</button>)}</div></div><div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Star size={18} /></div><div><h2>{t.colorTheme}</h2><p>{t.colorThemeText}</p></div></div><div className="color-themes" role="group" aria-label={t.colorTheme}>{colorThemes.map((color) => <button key={color.id} type="button" className={`color-swatch ${colorTheme === color.id ? 'selected' : ''}`} aria-pressed={colorTheme === color.id} title={`${color.fa} / ${color.en}`} onClick={() => setColorTheme(color.id)}><span className="color-swatch-preview" style={{ background: `linear-gradient(135deg, ${color.light}, ${color.dark})` }}>{colorTheme === color.id && <Check size={15} strokeWidth={3} />}</span><span className="color-swatch-name">{language === 'fa' ? color.fa : color.en}</span><span className="color-swatch-dots"><i style={{ background: color.light }} title={t.light} /><i style={{ background: color.dark }} title={t.dark} /></span></button>)}</div></div><div className="settings-card"><div className="settings-card-title"><div className="settings-icon"><Globe2 size={18} /></div><div><h2>{t.language}</h2><p>{language === 'fa' ? 'رابط فارسی راست‌چین است.' : 'Persian and English interface.'}</p></div></div><div className="segmented-control language-control"><button className={language === 'fa' ? 'selected' : ''} onClick={() => setLanguage('fa')}>فارسی <span>RTL</span></button><button className={language === 'en' ? 'selected' : ''} onClick={() => setLanguage('en')}>English <span>LTR</span></button></div></div><div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Shield size={18} /></div><div><h2>{t.visibleSeverity}</h2><p>{language === 'fa' ? 'شدت‌هایی را که در فهرست نمایش داده می‌شوند انتخاب کنید.' : 'Choose which severity levels appear in the feed.'}</p></div></div><div className="severity-settings">{severities.map((level) => <label key={level} className="severity-setting"><span className={`severity-setting-dot sev-${level}`} /><span>{severityLabel(level, t)}</span><input type="checkbox" checked={visible.includes(level)} onChange={(event) => setVisible(event.target.checked ? [...visible, level] : visible.filter((item) => item !== level))} /><i className="toggle-track" /></label>)}</div></div><div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Database size={18} /></div><div><h2>{t.database}</h2><p>{language === 'fa' ? 'منبع عمومی و نسخهٔ بارگذاری‌شده روی این دستگاه.' : 'Public source and the dataset loaded on this device.'}</p></div></div><div className="database-info"><div><span>{t.appVersion}</span><strong>v{__APP_VERSION__}</strong></div><div><span>{t.version}</span><strong>{dataset?.version || '—'}</strong></div><div><span>{t.records}</span><strong>{new Intl.NumberFormat(appLocale(language)).format(dataset?.records.length || 0)}</strong></div><div><span>{t.generated}</span><strong>{dataset?.generatedAt ? formatDate(dataset.generatedAt, language) : '—'}</strong></div>{dataset?.skippedRecords ? <p className="database-note">{t.skippedRecords}: {dataset.skippedRecords}</p> : null}</div><div className="source-link-row"><a href={databaseBaseUrl()} target="_blank" rel="noreferrer"><ExternalLink size={15} />GitHub SIFT Database</a><button className="text-button" onClick={onRefresh}><Activity size={15} />{language === 'fa' ? 'تازه‌سازی داده‌ها' : 'Refresh data'}</button></div></div><div className="settings-footnote"><Info size={15} />{t.nvdNotice}</div></div></section>;
}

class AppErrorBoundary extends Component<{ children: React.ReactNode; language: Language }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('SIFT render error', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    const t = copy[this.props.language];
    return <div className="state-panel error-panel" role="alert"><div className="state-icon error"><Database /></div><h2>{t.errorBoundaryTitle}</h2><p>{t.errorBoundaryText}</p><button className="primary-button" onClick={() => window.location.reload()}>{t.reload}</button></div>;
  }
}

function createRootApp() {
  const language: Language = localStorage.getItem('sift-language') === 'en' ? 'en' : 'fa';
  createRoot(document.getElementById('root')!).render(<React.StrictMode><AppErrorBoundary language={language}><App /></AppErrorBoundary></React.StrictMode>);
}
createRootApp();
