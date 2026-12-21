# SIFT Web

A static, responsive SIFT client built with React, TypeScript and Vite. It reads the existing public SIFT JSON database and keeps bookmarks, read state, preferences and a dataset cache in the browser.

## Run locally

```sh
npm ci
npm run dev
```

The production build is `npm run build`; preview it with `npm run preview`.

## Data source

By default, the client reads the manifest, paginated records and Persian translations from the public API gateway:

```text
https://api.siftapp.ir/v1
```

To use another API base, set `VITE_SIFT_API_BASE_URL` when building. The legacy `VITE_SIFT_DATABASE_BASE_URL` is still accepted. The value is the API gateway root, without a trailing slash. The client reads `/v1/manifest`, then follows the cursor through `/v1/records` and `/v1/translations/fa`. It falls back to IndexedDB if refresh fails. The former `web.siftapp.ir/database/v1` endpoint remains available during migration. The `database.sift.ir` domain is reserved for the restricted data-access boundary and is not the public web client's gateway.

The dataset is untrusted input. Record descriptions are rendered as text, and external links are limited to HTTPS URLs. This is a read-only client and requires no token or backend.

## GitHub Pages

The included workflow builds and deploys `main` to Pages on push and through manual dispatch. The repository Pages setting must use **GitHub Actions** as the deployment source. The Vite base path is derived from the repository name in Actions.

## Product scope

“Updates” is the Android unread-record view. The current public database snapshot contains vulnerability records and no distinct security-update/advisory dataset. Bookmarks, read state, language, theme and visible severities are stored locally in the browser and do not sync across devices.
