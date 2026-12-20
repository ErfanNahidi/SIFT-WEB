# SIFT Web — Phase 0 Technical Audit

**Status:** Phase 0 complete; implementation was authorized by the user on 2026-12-20.  
**Scope:** Read-only inspection of Android and the complete checked-out `SIFT-Database` repository. The only new file produced by this phase is this audit in `SIFT-WEB`.

## 1. Existing Android architecture

- **Platform/UI:** Single Android application module in Kotlin, Jetpack Compose and Material 3. `MainActivity` owns theme selection and app locale context; `SiftApp` owns onboarding, top app bar, destination switching and the main scaffold.
- **State and presentation:** `SiftViewModel` exposes Kotlin `StateFlow`s and combines search and filter state. Feed data is exposed as Paging 3 `PagingData`; record details observe Room as a `Flow`.
- **Local persistence:** Room database `sift.db`, schema version 8, one `sift_records` entity. It stores feed fields plus local bookmark/read state, Persian translation fields, and historical-cache metadata. Migrations preserve older local database versions.
- **Remote sync:** `SiftSyncEngine` uses HTTPS `HttpURLConnection` to fetch the public GitHub raw snapshot and, only when Persian is selected, the Persian translation JSON. It maps envelopes into Room records, merges local read/bookmark state, updates transactionally in batches of 900, and prunes unbookmarked recent-feed records outside its rolling 30-day window.
- **Background work:** `SiftApplication` schedules unique periodic WorkManager sync subject to connectivity, battery and user preferences. The UI also supports manual sync. Android notifications are generated locally from new records and saved keyword/severity preferences.
- **Persistence boundary:** User preferences and state are local to the device. The client does not require user accounts and does not send bookmarks or read state to the public database.
- **Build/dependencies:** Gradle Kotlin DSL, Android Gradle Plugin 8.7.3, Kotlin 2.0.21, compile/target SDK 35, min SDK 26, JDK 17. Main libraries include Compose, Room, Paging and WorkManager.

## 2. Complete database schema and repository structure

### Repository inventory

Tracked repository contents inspected (3,919 individual records):

```text
.github/CODEOWNERS
.github/workflows/nvd-retention.yml
README.md
NOTICE.md
data/vulnerabilities/YYYY/MM/DD/CVE-ID.json (3,919 records; 161 directories)
deltas/update-{1,4,5,6,7,8,9,10}.json
manifests/checksums.txt
manifests/cloudflare-version.txt
manifests/manifest.json
schema/intelligence.schema.json
schema/manifest.schema.json
schema/vulnerability.schema.json
scripts/build_dataset.py
scripts/nvd_connector.py
scripts/sync_persian_translations.py
scripts/sync_retained_news.py
scripts/validate_dataset.py
snapshots/latest.json
sources/sources.json
tests/test_dataset_pipeline.py
tests/test_nvd_connector.py
translations/fa/latest.json
```

`data/vulnerabilities` is partitioned by envelope publication date (`YYYY/MM/DD`). The repository documentation also describes a possible `data/advisories/` path, but no advisory record files exist in the checked-out tree. Every data file inspected is a JSON object; all 3,919 have `record_type: vulnerability`.

### Contract

The intelligence envelope (`schema/intelligence.schema.json`) requires:

- `schema_version` = `1.0`
- `record_id`, `record_type` (`vulnerability` or `advisory`), unique non-empty `source_ids`
- `published_at`, `updated_at`, `collected_at` date-time strings
- 64-character lowercase hex `content_hash`
- `data` object

The vulnerability payload schema (`schema/vulnerability.schema.json`) requires `title`, `description`, `status`, `severity`, `affected_products`, and `references`. Severity is `none|low|medium|high|critical|unknown`; status is `known|under_investigation|resolved|rejected|unknown`. Optional fields include nullable 0–10 `cvss`, `affected_product_details` (CPE/vendor/product/version bounds/status), `weaknesses` (CWE IDs), `affected_versions` with explicit inclusive/exclusive boundaries, `affected_versions_checked_for_updated_at`, `patch_info`, and references. `patch_info` can carry status, source/source URL, check timestamps, fixed versions and packages.

The manifest schema defines dataset/schema versions, generation time, SHA-256, latest snapshot/delta, minimum client version and file entries with path/size/hash. Current checked-in manifest: dataset version 10, snapshot `snapshots/latest.json`, delta `deltas/update-10.json`, generated `2026-12-19T20:40:51Z`. It lists snapshot size 9,180,438 bytes and delta size 9,746,905 bytes. Snapshot contains 3,919 records; delta 10 has 3,919 operations. Source metadata currently describes NVD (`nvd`) and its attribution notice.

### Dataset shape and observed coverage

Across all 3,919 checked-in record envelopes, data keys observed are `title`, `description`, `status`, `severity`, `cvss`, `affected_products`, `references`, and for 2,798 records `affected_versions`, `affected_versions_checked_for_updated_at`, and `patch_info`. Published English snapshot has `schema_version`, `dataset_version`, `generated_at`, `records`; delta has `schema_version`, `dataset_version`, `generated_at`, `operations`.

`translations/fa/latest.json` follows `{schema_version, language, generated_at, translations}` but currently has an empty `translations` array. The Android maps available translations by `record_id` to `title` and `description`; this dataset currently provides none. Do not promise translated record content until source coverage is available.

### Publishing/data pipeline relationship

Database README and workflow identify Cloudflare as the source for retained intelligence and Persian translations; the scheduled GitHub workflow mirrors those records, while scripts validate/build snapshots, connect to NVD and synchronize translations. GitHub is the public client distribution boundary and canonical repository as set by `web-design.md`; no client should call private ingestion endpoints or alter this pipeline.

## 3. Existing retrieval and caching

- Android hard-codes raw GitHub URLs in `SiftSyncEngine`: `https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop/snapshots/latest.json` and `.../translations/fa/latest.json`.
- It sends `If-None-Match` from stored ETags and stores returned ETags in SharedPreferences. A 304 avoids normal snapshot parsing/sync; dataset version also short-circuits unchanged content.
- Main feed data is downloaded into Room and paged locally. It keeps recent records (30-day cutoff) except bookmarked records. Search/history can download or refresh the entire snapshot, gzip it to app cache, apply the query locally, then retain up to 250 historical cache records (bookmarked records are excluded from eviction).
- Historical search starts after a 700 ms delay when query/date criteria need historical coverage. Search results are also queried from Room. Failed historical search is swallowed and existing visible/local results remain.
- Persian translations are fetched only while Persian is selected and applied to existing Room records. Translation ETag is independent.
- Snapshot JSON is checked for expected top-level fields while mapping; this client does not apply the repository JSON Schema or manifest checksums at runtime. Do not assume Android and web have identical validation behavior without a deliberate contract decision.
- The checked-out database branch is `publish/date-partitions`, while Android URLs target `develop`. This is a material source-of-truth/deployment question for Web: confirm the intended public Pages/raw branch and keep it configurable. The live branch’s content must not be inferred from this checkout.
- The database README calls deltas deterministic/versioned, but Android consumes full snapshots rather than deltas. Web should initially mirror that known client contract unless a separately reviewed delta requirement is established.

## 4. UI/UX component inventory

### Navigation/screens

1. First-run onboarding with product explanation and Continue.
2. Feed (default): title/intro, search field, advanced-filter entry, severity chips, active date chips, paged record cards, pull/manual refresh affordance and load/empty/error states.
3. Updates: same record-list component constrained to unread records. Opening a record marks it read.
4. Watchlist: same list constrained to bookmarked records.
5. Settings: theme, language, visible severity preferences, notification keywords, sync interval/network condition, notification settings, app update check, data/source information and developer/project links.
6. Record detail: back navigation, severity and ID, title, description, patch/version section, source, CVSS, affected products, attribution notice, publication/update dates, bookmark and read-state actions.

### Reusable visual/interaction elements

- Material 3 light/dark palettes; system/light/dark choice. App background/surfaces, primary/secondary/tertiary and severity container colors are defined in `MainActivity.kt`.
- SIFT logo, Material outlined icons, top app bar, bottom navigation, cards, severity labels, date badges, filter chips, advanced-filter sheet/dialog, text fields, slider, preset chips, settings sections, buttons, separators, progress indicator and localized empty/error/loading text.
- English and Persian resources exist, with RTL locale support. Direction-aware rendering is explicit for identifiers and dates. Persian content translation is separate from UI language and falls back to original English record text.
- Record cards show publication date, unread marker, severity, title, short description, patch summary if present, synthetic badge when relevant, and bookmark control.

## 5. Search, filtering and sorting behavior

- Query is trimmed; Persian digits are converted to ASCII for query/date inputs. A 700 ms delay is used for historical snapshot search.
- Room matching is case-insensitive substring matching on ID, English title, Persian title, English description, publication string, source ID; year/month/day also match exact date fragments. Historical in-memory matching checks ID/title/description/source/date/affected-products. Persian description is not searched in Room SQL, and translation fields are not searched by the historical loop. This is an existing cross-path semantic gap to resolve explicitly during Web parity design.
- Severity quick filters: All, Critical, High, Medium, Low, Unknown. Separate Settings visibility toggles can hide any of those severities globally. `none` is normalized to `unknown` when mapping.
- Advanced filter predicates: source ID substring in historical path / exact source ID in Room, minimum CVSS (requires non-null score), affected-product substring, publication year/month/day exact matches, and published-on-or-after date. Active filters combine with AND. Filter groups can be named, applied, replaced by same name and deleted; presets include severity/source/CVSS/product/date values but not query.
- Feed includes records newer than UTC today minus 30 days; bookmarks can retain older records. A query/date filter enables historical inclusion and snapshot lookup. Historical cache is capped at 250 unbookmarked records.
- List order is fixed: `updatedAt DESC, id ASC`. There is no user-selectable sorting control. Android does not expose a vendor filter; vendor/product filter is a free-text match over `affected_products`.
- This UI is a CVE feed, not a distinct security-update/advisory catalog. “Updates” means unread records. Do not invent a separate category or product/vendor semantics absent in source data.

## 6. Proposed Web architecture

Use the approved static-first stack from `web-design.md`: React + TypeScript + Vite, deployed to GitHub Pages with GitHub Actions. Keep SIFT Web independent as a client and preserve GitHub JSON as the data source; no new backend, Worker proxy or database.

Suggested boundaries:

```text
src/app/                 app shell, navigation, route/state providers
src/core/database/       raw GitHub client, manifest/snapshot loader, parsing/types, cache
src/core/search/         normalization and indexed search adapter
src/features/feed/       list, cards, detail and feed state
src/features/filters/    parity filters and saved filter state
src/features/settings/   theme/language/visible severity preferences
src/shared/              reusable controls, date/text utilities, safe external links
src/styles/              tokens, themes, RTL/LTR base styles
```

Load the full snapshot as a single ~9 MB dataset initially only if measured acceptable; present the shell and cached/stale records first. Read the manifest for version metadata, then fetch the snapshot and Persian translations separately. Browser HTTP caching plus in-memory request deduplication are the minimal first layer; IndexedDB is justified for offline/history behavior but must not silently overwrite valid cache with malformed data. Search can use a lightweight index only after an equivalence corpus against Android matching paths is defined; the current Android ranking is database-order based, not a relevance score. Keep the public branch/base URL as a build-time setting because checkout branch and Android configured branch differ.

## 7. Reusable components and implementation risks

### Reuse

- Reuse design language, logo artwork and visual token values from Android/design assets, not Android implementation code.
- Reuse the verified JSON envelope/payload types and date/ID semantics. Build a single typed mapper from envelope to UI record.
- Reuse component concepts: navigation shell, record card, severity label, date badge, filter controls, detail metadata rows, patch summary, settings sections and explicit loading/empty/error states.

### Risks / open questions for review

1. **Canonical branch mismatch:** Android targets `develop`, checkout is `publish/date-partitions`; confirm what Pages should fetch.
2. **Dataset size and performance:** snapshot is ~9.18 MB before transfer compression; delta is also ~9.75 MB. Full download and indexing can affect first load. Measure, then decide progressive loading/cache/index strategy.
3. **Translation coverage:** Persian translation file is empty at this snapshot; UI localization can be implemented, but translated record content cannot be demonstrated from current data.
4. **Schema/version validation:** schemas exist but duplicate `affected_versions_checked_for_updated_at` property in the vulnerability schema. Dataset fields have real-world sparsity; strict validation must honor optional fields and not reject legitimate older records.
5. **Search parity:** Android has different Room and historical matching paths and no explicit relevance ranking. Web cannot claim identical semantics until these paths are reconciled or parity is defined to the normal feed path.
6. **Security:** all database text is untrusted; render as text, validate HTTPS links and do not render HTML. Persian/English mixed direction requires explicit bidi handling for CVE IDs, URLs, scores and dates.
7. **Offline semantics:** Android has local per-record bookmarks/read state and a bounded history cache. Static Web can reproduce these locally but cannot sync them cross-device without a new approved service.
8. **Scope mismatch:** no advisory records or distinct security-update data exist in this checked-out database. Treat the Android unread-record screen as “Updates”; richer update records require a documented data-source decision.
9. **GitHub Pages routing:** deep links require a base-path and fallback strategy compatible with Pages. Choose after confirming repository/site URL.
10. **Existing workspace state:** `SIFT-WEB` has no commit/tree in this checkout and is an empty unborn `main` repository. Other pre-existing worktree state observed: `SIFT` has untracked `dist/`; `SIFT-Database` has untracked `.directory`; `SIFT Server` has modified `src/index.js` plus untracked migrations 0006–0008. These were left untouched.

## 8. Exact implementation plan and dependencies

| Phase | Deliverable | Depends on | Gate |
|---|---|---|---|
| 0 — Audit (current) | This verified architecture/data/UX audit; no product code changes | None | Architectural review and resolution of branch/data-contract questions |
| 1 — Foundation | Vite/React/TypeScript setup in `SIFT-WEB`; Pages base config; theme tokens, fonts/locales, shell, responsive navigation and shared primitives | Phase 0 review; confirm site URL/base path and mobile/desktop shell behavior | Build shell locally and compare representative Android screens |
| 2 — Data integration | Typed envelope/payload types; manifest/snapshot/translation client; schema-aware safe parsing; version/error handling; in-memory/HTTP cache, then IndexedDB where validated | Phase 1; Phase 0 branch and validation decisions | Consume unchanged repository snapshot and show cached/stale/error states |
| 3 — Product behavior | Feed/cards/details; settings; search; severity visibility/filtering, advanced AND filters and presets; bookmarks/read/unread and local persistence | Phase 2; agreed parity rules and missing translation/advisory handling | Compare same record fixtures and filter outputs to Android |
| 4 — Performance/reliability | Measure transfer, parse, render and search; progressive state, request dedupe, indexing/worker only if justified, virtualization only if needed, resilient stale cache | Phase 3 with representative full dataset | Record measured budgets and pass behavior under slow/offline/error cases |
| 5 — Quality/release | Unit/integration/UI/cross-platform checks; reproducible CI build; GitHub Actions Pages deploy and route configuration | Phase 4; repository/site settings known | Checks pass and Pages preview verified before production deploy |

Dependency chain: **Phase 0 review → Phase 1 shell → Phase 2 data contract → Phase 3 parity features → Phase 4 measured optimization → Phase 5 validation/deployment**. No Worker or database schema changes are part of this plan.

## Phase 0 completion

The audit was recorded here before implementation. At completion of Phase 0, no Android, Worker, database data/schema, or Web application code had been changed. Implementation subsequently began following the user’s direction, as recorded below.

## Implementation follow-up — 2026-12-20

The user directed implementation to proceed in `SIFT-WEB`. Work now exists in this repository: a React/TypeScript/Vite site, JSON client, local browser state, responsive UI, documentation and GitHub Pages workflow. The original audit findings and no-pipeline-change recommendations remain the architecture basis. The initial local production build completed successfully. GitHub Pages was enabled and the site deployed successfully from `main` at https://erfannahidi.github.io/SIFT-WEB/ (deployment workflow run 50613125206).
