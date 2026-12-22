import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, Download,
  CalendarDays, Check, ChevronDown, CircleHelp, Database, ExternalLink, Globe2, Info, LayoutGrid, RefreshCw,
  ListFilter, LoaderCircle, Search, Settings, Shield, SlidersHorizontal, Sun, Moon, Monitor, Star, X,
} from 'lucide-react';
import { databaseBaseUrl, loadDataset, loadPersianTranslations, type LoadedDataset, type SiftRecord } from './database';
import { copy, type Language } from './i18n';
import { getNativeNotificationPermission, getNativePlatformInfo, isNativeShell, requestNative, requestNativeNotificationPermission, type NativePlatformInfo } from './native-bridge';
import './styles.css';

type Destination = 'feed' | 'watchlist' | 'updates' | 'settings';
type ThemeChoice = 'system' | 'light' | 'dark';
type PublishedPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'all';
type Filters = { sourceId: string; minimumCvss: number; product: string; year: string; month: string; day: string; after: string };
type FilterPreset = { name: string; severity: string; filters: Filters };
const emptyFilters: Filters = { sourceId: '', minimumCvss: 0, product: '', year: '', month: '', day: '', after: '' };
const severities = ['critical', 'high', 'medium', 'low', 'unknown'] as const;
const persianNumbers = '۰۱۲۳۴۵۶۷۸۹';
function digits(value: string) { return value.replace(/[۰-۹]/g, (digit) => String(persianNumbers.indexOf(digit))); }
function normalize(value: string) {
  return digits(value).toLocaleLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200e\u200f]/g, ' ').replace(/\s+/g, ' ').trim();
}
function readArray(key: string): string[] {
  try { const data = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(data) ? data.filter((x) => typeof x === 'string') : []; } catch { return []; }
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
function utcDayKey(date: Date) { return date.toISOString().slice(0, 10); }
function matchesPublishedPeriod(publishedAt: string, period: PublishedPeriod, language: Language) {
  if (period === 'all') return true;
  const publishedDay = publishedAt.slice(0, 10);
  const today = new Date();
  const todayKey = utcDayKey(today);
  if (period === 'today') return publishedDay === todayKey;
  if (period === 'yesterday') { const yesterday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1)); return publishedDay === utcDayKey(yesterday); }
  if (period === 'month') return publishedDay.slice(0, 7) === todayKey.slice(0, 7);
  const weekday = today.getUTCDay();
  const daysSinceStart = language === 'fa' ? (weekday + 1) % 7 : (weekday + 6) % 7;
  const weekStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysSinceStart));
  return publishedDay >= utcDayKey(weekStart) && publishedDay <= todayKey;
}
function severityLabel(severity: string, t: Record<string, string>) { return t[severity] || t.unknown; }
function activeServiceWorkerRelease(timeoutMs = 1200): Promise<string | null> {
  return new Promise((resolve) => {
    const worker = navigator.serviceWorker.controller;
    if (!worker) { resolve(null); return; }
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => { channel.port1.close(); resolve(null); }, timeoutMs);
    channel.port1.onmessage = (event: MessageEvent<{ release_id?: unknown }>) => {
      window.clearTimeout(timer);
      channel.port1.close();
      resolve(typeof event.data?.release_id === 'string' ? event.data.release_id : null);
    };
    worker.postMessage({ type: 'get_release_id' }, [channel.port2]);
  });
}
async function waitForServiceWorkerRelease(releaseId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await activeServiceWorkerRelease() === releaseId) return true;
    if (attempt < 2) await new Promise<void>((resolve) => {
      const timer = window.setTimeout(done, 1800);
      function done() {
        window.clearTimeout(timer);
        navigator.serviceWorker.removeEventListener('controllerchange', done);
        resolve();
      }
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
    });
  }
  return false;
}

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

function App() {
  const [language, setLanguage] = useState<Language>(() => localStorage.getItem('sift-language') === 'en' ? 'en' : 'fa');
  const [theme, setTheme] = useState<ThemeChoice>(() => (localStorage.getItem('sift-theme') as ThemeChoice) || 'system');
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true);
  const [destination, setDestination] = useState<Destination>('feed');
  const [dataset, setDataset] = useState<LoadedDataset>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const timer = window.setTimeout(() => setQuery(queryInput), 350); return () => window.clearTimeout(timer); }, [queryInput]);
  const [severity, setSeverity] = useState('');
  const [publishedPeriod, setPublishedPeriod] = useState<PublishedPeriod>('today');
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [presets, setPresets] = useState<FilterPreset[]>(() => { try { const value = JSON.parse(localStorage.getItem('sift-filter-presets') || '[]'); return Array.isArray(value) ? value.filter((item) => item && typeof item.name === 'string' && item.filters) : []; } catch { return []; } });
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
  const pullStartY = useRef<number | null>(null);
  const t = copy[language];
  const isDark = theme === 'dark' || (theme === 'system' && systemDark);

  const refresh = async (force = false) => {
    setLoading(true); setError(false);
    try { setDataset(await loadDataset(force)); }
    catch { setError(true); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    let active = true;
    if (language !== 'fa') { setTranslationMap(new Map()); setTranslationState('loading'); return () => { active = false; }; }
    setTranslationMap(new Map());
    setTranslationState('loading');
    void loadPersianTranslations().then((map) => { if (active) { setTranslationMap(map); setTranslationState(map.size > 0 ? 'ready' : 'unavailable'); } }).catch(() => { if (active) setTranslationState('unavailable'); });
    return () => { active = false; };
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
    if (!import.meta.env.PROD) return;
    let active = true;
    void (async () => {
      if (!('serviceWorker' in navigator)) return;
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: `${import.meta.env.BASE_URL}`, updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      if (!isNativeShell()) return;
      const response = await fetch(`${import.meta.env.BASE_URL}sift-release.json`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Release metadata unavailable');
      const release = await response.json() as { release_id?: unknown };
      if (typeof release.release_id !== 'string' || !await waitForServiceWorkerRelease(release.release_id)) return;
      if (active) await requestNative('frontendReady', { release_id: release.release_id });
    })().catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => { document.documentElement.lang = language; document.documentElement.dir = language === 'fa' ? 'rtl' : 'ltr'; }, [language]);
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const update = () => setSystemDark(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  useEffect(() => { document.body.dataset.theme = isDark ? 'dark' : 'light'; }, [isDark]);
  useEffect(() => { localStorage.setItem('sift-language', language); }, [language]);
  useEffect(() => { localStorage.setItem('sift-theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('sift-bookmarks', JSON.stringify(bookmarks)); }, [bookmarks]);
  useEffect(() => { localStorage.setItem('sift-read', JSON.stringify(read)); }, [read]);
  useEffect(() => { localStorage.setItem('sift-visible-severity', JSON.stringify(visible)); }, [visible]);
  useEffect(() => { localStorage.setItem('sift-filter-presets', JSON.stringify(presets)); }, [presets]);
  useEffect(() => { setVisibleCount(30); }, [query, severity, destination, filters, publishedPeriod]);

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
      if (filters.year && record.publishedAt.slice(0, 4) !== digits(filters.year)) return false;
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
    return filtered.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  }, [dataset, destination, query, severity, filters, visible, bookmarks, translationMap, language, publishedPeriod]);

  const toggleBookmark = (id: string) => {
    const adding = !bookmarks.includes(id);
    setBookmarks((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void showToast(adding ? t.saved : t.save, 'success');
  };
  const toggleRead = (id: string) => {
    const marking = !read.includes(id);
    setRead((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
    void showToast(marking ? t.read : t.unread, 'info');
  };
  const openRecord = (record: SiftRecord) => { setSelected(record); if (!read.includes(record.id)) setRead((current) => [...current, record.id]); };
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
  useEffect(() => {
    const handleAppBack = () => navigateBack();
    window.addEventListener('sift:back', handleAppBack);
    return () => window.removeEventListener('sift:back', handleAppBack);
  }, [selected, showFilters, destination]);
  const handlePullStart = (event: React.TouchEvent<HTMLElement>) => {
    pullStartY.current = window.scrollY <= 0 && event.touches.length === 1 ? event.touches[0].clientY : null;
  };
  const handlePullEnd = (event: React.TouchEvent<HTMLElement>) => {
    const startY = pullStartY.current;
    pullStartY.current = null;
    const endY = event.changedTouches[0]?.clientY;
    if (startY !== null && endY !== undefined && window.scrollY <= 0 && endY - startY >= 72 && !loading) {
      void refresh(true);
    }
  };
  const nav = [
    { id: 'feed' as const, label: t.feed, icon: LayoutGrid },
    { id: 'watchlist' as const, label: t.watchlist, icon: Bookmark },
    { id: 'updates' as const, label: t.checkUpdates, icon: RefreshCw },
    { id: 'settings' as const, label: t.settings, icon: Settings },
  ];
  const title = destination === 'settings' ? t.settingsTitle : destination === 'updates' ? t.checkUpdates : destination === 'watchlist' ? t.watchlist : t.cve;
  const contentTitle = title;

  return <div className={`app-shell ${isDark ? 'theme-dark' : 'theme-light'}`}>
    <aside className="app-sidebar">
      <Brand language={language} />
      <div className="side-label">{t.overview}</div>
      <nav className="side-nav" aria-label={t.overview}>
        {nav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${destination === id ? 'active' : ''}`} onClick={() => { setDestination(id); setSelected(null); }}>
          <Icon size={18} strokeWidth={destination === id ? 2.2 : 1.8} /><span>{label}</span>
        </button>)}
      </nav>
      <div className="sidebar-spacer" />
      <div className="side-source"><span className="status-dot" /><span>{t.online}</span></div>
      <div className="sidebar-foot"><span>v{dataset?.version || '—'}</span><span className="foot-divider" /> <span>SIFT Intelligence</span></div>
    </aside>

    <main className="main-area" onTouchStart={handlePullStart} onTouchEnd={handlePullEnd} onTouchCancel={() => { pullStartY.current = null; }}>
      <header className="topbar">
        <div className="breadcrumb">{destination !== 'feed' && <button className="breadcrumb-back" aria-label={t.back} onClick={navigateBack}><ArrowRight size={15} />{t.back}</button>}<span className="breadcrumb-root">SIFT</span><span className="crumb-slash">/</span><span>{title}</span></div>
        <div className="top-actions">
          <span className="source-status"><i />{t.online}</span>
          <button className="icon-button" aria-label={t.settings} onClick={() => setDestination('settings')}><Settings size={18} /></button>
          <button className="lang-switch" onClick={() => setLanguage(language === 'fa' ? 'en' : 'fa')}><Globe2 size={16} /><span>{language === 'fa' ? 'EN' : 'فا'}</span></button>
        </div>
      </header>
      {loading && dataset && (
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

      {destination === 'settings' ? <SettingsView language={language} theme={theme} visible={visible} t={t} setLanguage={setLanguage} setTheme={setTheme} setVisible={setVisible} dataset={dataset} error={error} onRefresh={() => void refresh(true)} /> : destination === 'updates' ? <UpdateView t={t} language={language} /> : <>
        <section className="page-heading">
          <div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><Shield size={14} /></span>{t.tagline}</div><h1>{contentTitle}</h1><p>{destination === 'feed' ? t.feedIntro : t.saved}</p></div>
          <div className="heading-meta"><div className="dataset-meta"><span className="meta-label">{t.database}</span><strong>#{dataset?.version ?? '—'}</strong></div><div className="meta-separator" /><div className="dataset-meta"><span className="meta-label">{t.records}</span><strong>{new Intl.NumberFormat(appLocale(language)).format(dataset?.records.length || 0)}</strong></div></div>
        </section>
        {language === 'fa' && translationState === 'unavailable' && dataset && <div className="translations-notice"><Info size={16} />{t.translationsUnavailable}</div>}
        <div className="content-wrap">
          {error && dataset && <div className="refresh-error-banner"><Info size={16} />{t.refreshError}<button onClick={() => void refresh(true)}>{t.retry}</button></div>}
          <section className="search-panel">
            <div className="search-field"><Search size={20} /><input value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder={t.search} aria-label={t.search} /><kbd>⌘ K</kbd>{queryInput && <button className="clear-query" onClick={() => setQueryInput('')} aria-label={t.close}><X size={15} /></button>}</div>
            <button className={`filter-button ${hasFilters(filters) ? 'has-filter' : ''}`} onClick={() => { setDraftFilters(filters); setShowFilters(true); }}><SlidersHorizontal size={17} /><span>{t.filters}</span>{hasFilters(filters) && <b>{activeFilterCount(filters)}</b>}</button>
          </section>
          <div className="filter-row">
            <div className="severity-pills">
              {[['', t.all], ...severities.map((item) => [item, severityLabel(item, t)] as [string, string])].map(([value, label]) => <button key={value || 'all'} className={`severity-pill ${severity === value ? 'selected' : ''} ${value ? `sev-${value}` : ''}`} onClick={() => setSeverity(value)}>{value && <i />}{label}</button>)}
            </div>
            <div className="list-sort"><ArrowDown size={14} />{t.sortPublished}</div>
          </div>
          <div className="period-filter" role="group" aria-label={t.publishedPeriod}>
            <span>{t.publishedPeriod}:</span>
            {([['today', t.today], ['yesterday', t.yesterday], ['week', t.thisWeek], ['month', t.thisMonth], ['all', t.all]] as [PublishedPeriod, string][]).map(([period, label]) => <button key={period} type="button" className={publishedPeriod === period ? 'selected' : ''} aria-pressed={publishedPeriod === period} onClick={() => setPublishedPeriod(period)}>{label}</button>)}
          </div>

          {error && !dataset ? <div className="state-panel error-panel"><div className="state-icon error"><Database /></div><h2>{t.failed}</h2><p>{t.dataError}</p><button className="primary-button" onClick={() => void refresh(true)}><ArrowUpRight size={16} />{t.retry}</button></div> : loading && !dataset ? <div className="state-panel"><LoaderCircle className="spin" size={28} /><p>{t.loading}</p></div> : <>
            {dataset?.stale && <div className="stale-banner"><Info size={16} />{t.stale}<button onClick={() => void refresh(true)}>{t.retry}</button></div>}
            <div className="results-heading"><div><h2>{destination === 'feed' ? t.cve : title}</h2><span className="result-count">{new Intl.NumberFormat(appLocale(language)).format(records.length)} {t.results}</span></div><span className="updated-at"><span className="status-dot" />{dataset?.generatedAt ? `${t.generated} ${formatDate(dataset.generatedAt, language)}` : ''}</span></div>
            {records.length === 0 ? <div className="empty-panel"><div className="empty-symbol"><Search size={22} /></div><h3>{destination === 'watchlist' ? t.emptyWatch : t.noResults}</h3><p>{t.noResultsHint}</p>{(queryInput || hasFilters(filters) || severity || publishedPeriod !== 'today' || visible.length === 0) && <button className="text-button" onClick={() => { setQueryInput(''); setSeverity(''); setFilters(emptyFilters); setPublishedPeriod('today'); setVisible([...severities]); }}>{t.clear}</button>}</div> : <div className="record-list">{records.slice(0, visibleCount).map((record) => <RecordCard key={record.id} record={record} language={language} t={t} read={read.includes(record.id)} bookmarked={bookmarks.includes(record.id)} translation={translationMap.get(record.id)} onOpen={() => openRecord(record)} onBookmark={() => toggleBookmark(record.id)} />)}</div>}
            {records.length > visibleCount && <button className="load-more" onClick={() => setVisibleCount((count) => count + 30)}>{t.showMore}<ChevronDown size={16} /></button>}
          </>}
        </div>
      </>}
      <SiteFooter t={t} />
      <div className="toast-container">
        {toasts.map(({ id, message, type }) => (
          <div key={id} className={`toast toast-${type}`} role="status" aria-live="polite">{message}</div>
        ))}
      </div>
    </main>

    <nav className="mobile-nav" aria-label={t.overview}>{nav.map(({ id, label, icon: Icon }) => <button key={id} className={destination === id ? 'active' : ''} onClick={() => { setDestination(id); setSelected(null); }}><Icon size={20} /><span>{label}</span></button>)}</nav>

    {selected && <RecordDialog record={selected} language={language} t={t} read={read.includes(selected.id)} bookmarked={bookmarks.includes(selected.id)} translation={translationMap.get(selected.id)} onClose={() => setSelected(null)} onBookmark={() => toggleBookmark(selected.id)} onRead={() => toggleRead(selected.id)} />}
    {showFilters && <FilterDialog draft={draftFilters} setDraft={setDraftFilters} presets={presets} onApply={() => { setFilters(draftFilters); if (hasDateFilters(draftFilters)) setPublishedPeriod('all'); setShowFilters(false); }} onChoosePreset={(preset) => { setFilters(preset.filters); setDraftFilters(preset.filters); setSeverity(preset.severity); if (hasDateFilters(preset.filters)) setPublishedPeriod('all'); setShowFilters(false); }} onSavePreset={(name) => { const preset = { name: name.trim(), severity, filters: draftFilters }; if (preset.name) setPresets((current) => [...current.filter((item) => item.name !== preset.name), preset]); }} onDeletePreset={(name) => setPresets((current) => current.filter((item) => item.name !== name))} onClear={() => { setDraftFilters(emptyFilters); setFilters(emptyFilters); setSeverity(''); setShowFilters(false); }} onClose={() => setShowFilters(false)} t={t} language={language} />}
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
  return <footer className="site-footer"><div className="footer-creator">{avatarFailed ? <span className="footer-avatar-fallback">EN</span> : <img src={`${import.meta.env.BASE_URL}erfan-avatar.png`} alt="Erfan Nahidi" onError={() => setAvatarFailed(true)} />}<div><span className="footer-kicker">{t.developer}</span><strong>Made with ❤️ by Erfan Nahidi</strong><small>{t.copyright}</small></div></div><div className="footer-links"><a className="footer-contact" href="mailto:contact@siftapp.ir"><ExternalLink size={14} />{t.contact}</a><a className="footer-star" href="https://github.com/ErfanNahidi/SIFT" target="_blank" rel="noreferrer"><Star size={16} />{t.starProject}</a><a className="footer-github" href="https://github.com/ErfanNahidi/SIFT" target="_blank" rel="noreferrer"><ExternalLink size={14} />github.com/ErfanNahidi/SIFT</a></div></footer>;
}
function SeverityTag({ severity, t }: { severity: string; t: Record<string, string> }) { return <span className={`severity-tag sev-${severity}`}><i />{severityLabel(severity, t)}</span>; }
function RecordCard({ record, language, t, read, bookmarked, translation, onOpen, onBookmark }: { record: SiftRecord; language: Language; t: Record<string, string>; read: boolean; bookmarked: boolean; translation?: { title?: string; description?: string }; onOpen: () => void; onBookmark: () => void }) {
  const title = language === 'fa' ? translation?.title || record.title : record.title;
  const description = language === 'fa' ? translation?.description || record.description : record.description;
  return <article className={`record-card ${read ? 'is-read' : ''}`}>
    <button className="record-main" onClick={onOpen}>
      <span className="record-topline"><span className="record-id">{record.id}</span><span className="record-dot">·</span><span className="record-time"><CalendarDays size={13} />{formatDate(record.publishedAt, language)}</span><span className="record-relative">{relativeDate(record.updatedAt, language)}</span>{!read && <span className="unread-dot" aria-label={t.unread} />}</span>
      <span className="record-title-line"><span className="record-title" role="heading" aria-level={3}>{title}</span><SeverityTag severity={record.severity} t={t} /></span>
      <span className="record-description">{description || t.noDescription}</span>
      <span className="record-footer"><span className="record-chips">{record.cvss !== null && <span className="data-chip"><Activity size={13} />CVSS <strong>{record.cvss.toFixed(1)}</strong></span>}{record.products.slice(0, 2).map((product) => <span className="data-chip product-chip" key={product}>{product}</span>)}{record.patchInfo?.fixed_versions?.[0] && <span className="patch-chip"><Check size={12} />{t.fixed}</span>}</span><span className="record-open"><ArrowUpRight size={15} /></span></span>
    </button>
    <button className={`bookmark-button ${bookmarked ? 'bookmarked' : ''}`} aria-label={bookmarked ? t.saved : t.save} title={bookmarked ? t.saved : t.save} onClick={onBookmark}>{bookmarked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button>
  </article>;
}
function FilterDialog({ draft, setDraft, presets, onApply, onClear, onClose, onChoosePreset, onSavePreset, onDeletePreset, t, language }: { draft: Filters; setDraft: (value: Filters) => void; presets: FilterPreset[]; onApply: () => void; onClear: () => void; onClose: () => void; onChoosePreset: (preset: FilterPreset) => void; onSavePreset: (name: string) => void; onDeletePreset: (name: string) => void; t: Record<string, string>; language: Language }) {
  const [presetName, setPresetName] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y(dialogRef, onClose);
  const field = (key: keyof Filters, label: string, placeholder = '') => <label className="form-field"><span>{label}</span><input value={draft[key]} placeholder={placeholder} onChange={(event) => setDraft({ ...draft, [key]: key === 'minimumCvss' ? Math.min(10, Math.max(0, Number(event.target.value) || 0)) : digits(event.target.value) })} /></label>;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="filter-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="filter-title"><div className="modal-heading"><div><span className="modal-kicker"><ListFilter size={14} />SIFT / FILTERS</span><h2 id="filter-title">{t.filters}</h2></div><button className="icon-button" onClick={onClose} aria-label={t.close}><X size={19} /></button></div><p className="modal-intro">{language === 'fa' ? 'برای دقیق‌تر کردن فهرست، چند شرط را با هم ترکیب کنید.' : 'Combine criteria to narrow down the intelligence feed.'}</p><div className="filter-form">{field('sourceId', language === 'fa' ? 'منبع' : 'Source', 'nvd')}<label className="form-field"><span>{t.minCvss}<b>{draft.minimumCvss.toFixed(1)}</b></span><input type="range" min="0" max="10" step="0.5" value={draft.minimumCvss} onChange={(event) => setDraft({ ...draft, minimumCvss: Number(event.target.value) })} /></label>{field('product', t.product, t.productPlaceholder)}<div className="date-fields">{field('year', t.year, '2026')}{field('month', t.month, '01')}{field('day', t.day, '01')}</div>{field('after', t.fromDate, 'YYYY-MM-DD')}</div>{presets.length > 0 && <div className="preset-list">{presets.map((preset) => <div className="preset-item" key={preset.name}><button onClick={() => onChoosePreset(preset)}>{preset.name}</button><button aria-label={t.close} onClick={() => onDeletePreset(preset.name)}><X size={13} /></button></div>)}</div>}<div className="preset-save"><input value={presetName} onChange={(event) => setPresetName(event.target.value)} placeholder={language === 'fa' ? 'نام گروه فیلتر' : 'Filter group name'} /><button disabled={!presetName.trim()} onClick={() => { onSavePreset(presetName); setPresetName(''); }}>{language === 'fa' ? 'ذخیره گروه' : 'Save group'}</button></div><div className="modal-actions"><button className="text-button" onClick={onClear}>{t.clear}</button><button className="primary-button" onClick={onApply}>{t.apply}<ArrowLeft size={16} /></button></div></section></div>;
}
function RecordDialog({ record, language, t, read, bookmarked, translation, onClose, onBookmark, onRead }: { record: SiftRecord; language: Language; t: Record<string, string>; read: boolean; bookmarked: boolean; translation?: { title?: string; description?: string }; onClose: () => void; onBookmark: () => void; onRead: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y(dialogRef, onClose);
  const title = language === 'fa' ? translation?.title || record.title : record.title;
  const description = language === 'fa' ? translation?.description || record.description : record.description;
  const versions = record.affectedVersions.filter((item) => item.vulnerable !== false);
  return <div className="modal-backdrop detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><article className="detail-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="detail-title"><header className="detail-top"><button className="back-button" onClick={onClose}><ArrowRight size={16} />{t.back}</button><div className="detail-actions"><button className={`icon-button ${bookmarked ? 'bookmarked' : ''}`} onClick={onBookmark} aria-label={bookmarked ? t.saved : t.save}>{bookmarked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button><button className="icon-button" onClick={onClose} aria-label={t.close}><X size={19} /></button></div></header><div className="detail-content"><div className="detail-overline"><SeverityTag severity={record.severity} t={t} /><span className="record-id">{record.id}</span><span className={`status-pill status-${record.status}`}>{record.status.replaceAll('_', ' ')}</span></div><h1 id="detail-title">{title}</h1><p className="detail-description">{description || t.noDescription}</p><div className="detail-stats"><div><span>{t.published}</span><strong>{formatDate(record.publishedAt, language)}</strong></div><div><span>{t.updated}</span><strong>{formatDate(record.updatedAt, language)}</strong></div><div><span>{t.source}</span><strong>{record.sourceIds.join(', ') || '—'}</strong></div>{record.cvss !== null && <div><span>{t.cvss}</span><strong className="cvss-value">{record.cvss.toFixed(1)} <small>/ 10</small></strong></div>}</div><section className="detail-section"><h2>{t.products}</h2>{record.products.length ? <div className="detail-tags">{record.products.map((product) => <span key={product}>{product}</span>)}</div> : <p className="detail-muted">—</p>}</section><section className="detail-section"><h2>{t.patch}</h2>{record.patchInfo && (record.patchInfo.status || record.patchInfo.fixed_versions?.length) && <div className="patch-detail"><div className="patch-status-icon"><Check size={17} /></div><div><strong>{record.patchInfo.status?.replaceAll('_', ' ') || t.noPatch}</strong>{record.patchInfo.fixed_versions?.slice(0, 10).map((item, index) => <div className="version-line" key={index}>{formatPatchVersion(item)}{item.range_type === 'GIT' ? ` · ${t.fixCommit}` : ''}</div>)}{record.patchInfo.source_url && <a className="safe-link" href={safeUrl(record.patchInfo.source_url)} target="_blank" rel="noreferrer">{record.patchInfo.source || 'Patch source'}<ExternalLink size={13} /></a>}</div></div>}{versions.length > 0 && <div className="patch-detail"><Info size={18} /><div><strong>{t.versions}</strong>{versions.slice(0, 8).map((item, index) => <div className="version-line" key={index}>{formatVersion(item)}</div>)}</div></div>}{!record.patchInfo?.status && !record.patchInfo?.fixed_versions?.length && versions.length === 0 && <p className="detail-muted">{t.noPatch}</p>}</section>{record.references.length > 0 && <section className="detail-section"><h2>{t.references}<span className="section-count">{record.references.length}</span></h2><div className="reference-list">{record.references.slice(0, 12).map((url) => <a key={url} href={safeUrl(url)} target="_blank" rel="noreferrer"><span>{url.replace(/^https:\/\//, '')}</span><ArrowUpRight size={15} /></a>)}</div></section>}{record.sourceIds.includes('nvd') && <div className="nvd-notice"><Info size={15} />{t.nvdNotice}</div>}<div className="detail-bottom"><button className={`primary-button ${bookmarked ? 'saved-button' : ''}`} onClick={onBookmark}>{bookmarked ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{bookmarked ? t.saved : t.save}</button><button className="text-button" onClick={onRead}>{read ? t.markUnread : t.markRead}</button></div></div></article></div>;
}
function safeUrl(value: string) { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : '#'; } catch { return '#'; } }
function formatVersion(item: Record<string, unknown>) {
  const product = typeof item.product === 'string' ? `${item.product}: ` : '';
  if (typeof item.version === 'string') return `${product}${item.version}`;
  const start = item.start_including ?? item.start_excluding;
  const end = item.end_including ?? item.end_excluding;
  return `${product}${start ? `${item.start_excluding ? '>' : '≥'} ${start}` : '—'}${end ? ` · ${item.end_excluding ? '<' : '≤'} ${end}` : ''}`;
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
type ParsedVersion = { parts: number[]; prerelease: string[] | null };
function parseVersion(value: string): ParsedVersion | null {
  const match = value.trim().replace(/^v/i, '').match(/^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    parts: match[1].split('.').map(Number),
    prerelease: match[2]?.toLowerCase().split('.') ?? null,
  };
}
function compareVersions(left: string, right: string): number | null {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  for (let index = 0; index < Math.max(a.parts.length, b.parts.length); index++) {
    const difference = (a.parts[index] ?? 0) - (b.parts[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  if (a.prerelease === null || b.prerelease === null) {
    return a.prerelease === b.prerelease ? 0 : a.prerelease === null ? 1 : -1;
  }
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index++) {
    const leftPart = a.prerelease[index];
    const rightPart = b.prerelease[index];
    if (leftPart === undefined || rightPart === undefined) return leftPart === rightPart ? 0 : leftPart === undefined ? -1 : 1;
    const leftNumber = /^\d+$/.test(leftPart) ? Number(leftPart) : null;
    const rightNumber = /^\d+$/.test(rightPart) ? Number(rightPart) : null;
    if (leftNumber !== null && rightNumber !== null) {
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
    } else if (leftNumber !== null || rightNumber !== null) {
      return leftNumber !== null ? -1 : 1;
    } else if (leftPart !== rightPart) {
      return leftPart < rightPart ? -1 : 1;
    }
  }
  return 0;
}
function UpdateView({ t, language }: { t: Record<string, string>; language: Language }) {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [releaseLogoFailed, setReleaseLogoFailed] = useState(false);
  const [loadingRelease, setLoadingRelease] = useState(true);
  const [releaseError, setReleaseError] = useState(false);
  const nativeShell = isNativeShell();
  const [installedVersion, setInstalledVersion] = useState<string | null>(null);
  const [versionLoading, setVersionLoading] = useState(nativeShell);
  const [versionError, setVersionError] = useState(false);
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
  useEffect(() => {
    if (!nativeShell) return;
    let active = true;
    setVersionLoading(true);
    setVersionError(false);
    void getNativePlatformInfo().then((info) => {
      if (!active) return;
      setInstalledVersion(info?.appVersion || null);
      setVersionError(!info?.appVersion);
    }).catch(() => {
      if (active) setVersionError(true);
    }).finally(() => {
      if (active) setVersionLoading(false);
    });
    return () => { active = false; };
  }, [attempt, nativeShell]);
  const versionComparison = nativeShell && installedVersion && release
    ? compareVersions(installedVersion, release.tag_name)
    : null;
  const updateAvailable = !nativeShell || versionComparison !== null && versionComparison < 0;
  const formattedSize = release ? `${(release.apk.size / (1024 * 1024)).toFixed(1)} MB` : '';
  return <section className="download-page"><div className="page-heading download-heading"><div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><RefreshCw size={14} /></span>SIFT / ANDROID</div><h1>{t.checkUpdates}</h1><p>{t.checkUpdatesDescription}</p></div><a className="all-releases-link" href="https://github.com/ErfanNahidi/SIFT/releases" target="_blank" rel="noreferrer"><ExternalLink size={15} />{t.allReleases}</a></div>
    <div className="download-content">{loadingRelease || (nativeShell && versionLoading) ? <div className="download-state"><LoaderCircle className="spin" size={27} /><p>{t.checkingUpdates}</p></div> : releaseError || (nativeShell && versionError) ? <div className="download-state"><div className="download-state-icon"><CircleHelp size={20} /></div><h2>{nativeShell && versionError ? t.appVersionError : t.releaseError}</h2><p>{nativeShell && versionError ? t.appVersionErrorHint : language === 'fa' ? 'اتصال به GitHub برقرار نشد.' : 'Could not connect to GitHub.'}</p><button className="primary-button" onClick={() => setAttempt((value) => value + 1)}><Activity size={15} />{t.tryAgain}</button></div> : release ? <>
      <article className="release-card"><div className="release-banner"><div className="release-art">{releaseLogoFailed ? <span className="release-logo-fallback">S</span> : <img src={`${import.meta.env.BASE_URL}sift-logo.png`} alt="SIFT" onError={() => setReleaseLogoFailed(true)} />}</div><div className="release-summary"><span className="release-kicker"><span className="status-dot" />{t.latestVersion}{release.prerelease && <span className="release-prerelease">{t.prerelease}</span>}</span><h2>{release.name}</h2><div className="release-meta"><span className="release-version">{release.tag_name}</span><span>·</span><span>{t.androidApp}</span><span>·</span><span>{formattedSize}</span></div></div><span className="release-badge">ANDROID</span></div><div className="release-details"><div className="release-date"><CalendarDays size={15} /><span>{t.releaseDate}</span><strong>{formatDate(release.published_at, language)}</strong></div><div className="release-buttons">{nativeShell && installedVersion && <span className="installed-version">{t.installedVersion}: {installedVersion}</span>}{updateAvailable ? <a className="primary-button download-cta" href={release.apk.url} rel="noreferrer"><Download size={17} />{nativeShell ? t.updateApk : t.downloadApk}<ArrowDown size={15} /></a> : nativeShell && versionComparison === null ? <p className="update-status update-status-error">{t.versionCompareError}</p> : <p className="update-status">{t.noUpdateAvailable}</p>}{updateAvailable && release.checksum && <a className="checksum-link" href={release.checksum.url} target="_blank" rel="noreferrer"><Shield size={15} />{t.checksum}<ExternalLink size={13} /></a>}</div></div>{updateAvailable && release.body.trim() && <div className="release-notes"><h3>{t.releaseNotes}</h3><p>{release.body.trim()}</p></div>}</article>
      {updateAvailable && <div className="download-source-note"><Shield size={16} /><p>{language === 'fa' ? 'فایل از انتشار رسمی SIFT در GitHub دریافت می‌شود. برای بررسی یکپارچگی، فایل SHA-256 کنار APK در دسترس است.' : 'The APK comes from the official SIFT GitHub release. Its SHA-256 checksum is available beside the APK.'}</p></div>}
    </> : <div className="download-state"><div className="download-state-icon"><Download size={20} /></div><h2>{t.noRelease}</h2><a className="all-releases-link" href="https://github.com/ErfanNahidi/SIFT/releases" target="_blank" rel="noreferrer">{t.allReleases}<ArrowUpRight size={15} /></a></div>}</div>
  </section>;
}

function SettingsView({ language, theme, visible, t, setLanguage, setTheme, setVisible, dataset, error, onRefresh }: { language: Language; theme: ThemeChoice; visible: string[]; t: Record<string, string>; setLanguage: (value: Language) => void; setTheme: (value: ThemeChoice) => void; setVisible: (value: string[]) => void; dataset?: LoadedDataset; error: boolean; onRefresh: () => void }) {
  const themes: [ThemeChoice, string, React.ElementType][] = [['system', t.system, Monitor], ['light', t.light, Sun], ['dark', t.dark, Moon]];
  return <section className="settings-page">{error && <div className="refresh-error-banner"><Info size={16} />{t.refreshError}<button onClick={onRefresh}>{t.retry}</button></div>}<div className="page-heading settings-heading"><div className="heading-copy"><div className="eyebrow"><span className="eyebrow-icon"><Settings size={14} /></span>SIFT / PREFERENCES</div><h1>{t.settingsTitle}</h1><p>{t.settingsText}</p></div></div><div className="settings-grid"><div className="settings-card"><div className="settings-card-title"><div className="settings-icon"><Sun size={18} /></div><div><h2>{t.theme}</h2><p>{language === 'fa' ? 'ظاهر برنامه را مطابق سلیقه تنظیم کنید.' : 'Choose how SIFT looks on this device.'}</p></div></div><div className="segmented-control">{themes.map(([id, label, Icon]) => <button key={id} className={theme === id ? 'selected' : ''} onClick={() => setTheme(id)}><Icon size={16} />{label}</button>)}</div></div><div className="settings-card"><div className="settings-card-title"><div className="settings-icon"><Globe2 size={18} /></div><div><h2>{t.language}</h2><p>{language === 'fa' ? 'رابط فارسی راست‌چین است.' : 'Persian and English interface.'}</p></div></div><div className="segmented-control language-control"><button className={language === 'fa' ? 'selected' : ''} onClick={() => setLanguage('fa')}>فارسی <span>RTL</span></button><button className={language === 'en' ? 'selected' : ''} onClick={() => setLanguage('en')}>English <span>LTR</span></button></div></div><div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Shield size={18} /></div><div><h2>{t.visibleSeverity}</h2><p>{language === 'fa' ? 'شدت‌هایی را که در فهرست نمایش داده می‌شوند انتخاب کنید.' : 'Choose which severity levels appear in the feed.'}</p></div></div><div className="severity-settings">{severities.map((level) => <label key={level} className="severity-setting"><span className={`severity-setting-dot sev-${level}`} /><span>{severityLabel(level, t)}</span><input type="checkbox" checked={visible.includes(level)} onChange={(event) => setVisible(event.target.checked ? [...visible, level] : visible.filter((item) => item !== level))} /><i className="toggle-track" /></label>)}</div></div>{isNativeShell() && <NativeShellSettings language={language} />}<div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Database size={18} /></div><div><h2>{t.database}</h2><p>{language === 'fa' ? 'منبع عمومی و نسخهٔ بارگذاری‌شده روی این دستگاه.' : 'Public source and the dataset loaded on this device.'}</p></div></div><div className="database-info"><div><span>{t.version}</span><strong>{dataset?.version || '—'}</strong></div><div><span>{t.records}</span><strong>{new Intl.NumberFormat(appLocale(language)).format(dataset?.records.length || 0)}</strong></div><div><span>{t.generated}</span><strong>{dataset?.generatedAt ? formatDate(dataset.generatedAt, language) : '—'}</strong></div>{dataset?.skippedRecords ? <p className="database-note">{t.skippedRecords}: {dataset.skippedRecords}</p> : null}</div><div className="source-link-row"><a href={databaseBaseUrl()} target="_blank" rel="noreferrer"><ExternalLink size={15} />GitHub SIFT Database</a><button className="text-button" onClick={onRefresh}><Activity size={15} />{language === 'fa' ? 'تازه‌سازی داده‌ها' : 'Refresh data'}</button></div></div><div className="settings-footnote"><Info size={15} />{t.nvdNotice}</div></div></section>;
}

function NativeShellSettings({ language }: { language: Language }) {
  const [platform, setPlatform] = useState<NativePlatformInfo | null>(null);
  const [permission, setPermission] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.all([getNativePlatformInfo(), getNativeNotificationPermission()]).then(([info, granted]) => {
      if (active) { setPlatform(info); setPermission(granted); }
    });
    return () => { active = false; };
  }, []);
  const enableNotifications = async () => setPermission(await requestNativeNotificationPermission());
  return <div className="settings-card full-card"><div className="settings-card-title"><div className="settings-icon"><Activity size={18} /></div><div><h2>{language === 'fa' ? 'پوستهٔ اندروید' : 'Android shell'}</h2><p>{language === 'fa' ? 'دسترسی محدود و امن به قابلیت‌های بومی دستگاه.' : 'Secure, limited access to native device capabilities.'}</p></div></div><div className="database-info"><div><span>{language === 'fa' ? 'نسخهٔ پوسته' : 'Shell version'}</span><strong>{platform?.shellVersion || '—'}</strong></div><div><span>{language === 'fa' ? 'نسخهٔ برنامه' : 'App version'}</span><strong>{platform?.appVersion || '—'}</strong></div><div><span>{language === 'fa' ? 'اعلان‌ها' : 'Notifications'}</span><strong>{permission === null ? '—' : permission ? (language === 'fa' ? 'فعال' : 'Allowed') : (language === 'fa' ? 'غیرفعال' : 'Off')}</strong></div></div>{permission === false && <button className="text-button" onClick={() => void enableNotifications()}>{language === 'fa' ? 'درخواست اجازهٔ اعلان' : 'Request notification permission'}</button>}</div>;
}

function createRootApp() { createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>); }
createRootApp();
