# SIFT Web

A static, responsive SIFT client built with React, TypeScript and Vite. It reads the existing public SIFT JSON database and keeps bookmarks, read state, preferences and a dataset cache in the browser.

## Run locally

```sh
npm ci
npm run dev
```

The production build is `npm run build`; preview it with `npm run preview`.

## Data source

By default, the client reads the manifest and snapshot from:

```text
https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop
```

To use another public mirror/branch, set `VITE_SIFT_DATABASE_BASE_URL` when building. The value is the repository root URL, without a trailing slash. The client reads `manifests/manifest.json`, follows its `latest_snapshot`, and falls back to IndexedDB if refresh fails. Persian record translations are requested from `translations/fa/latest.json`; the current source snapshot has no translations, so original record text is shown.

The dataset is untrusted input. Record descriptions are rendered as text, and external links are limited to HTTPS URLs. This is a read-only client and requires no token or backend.

## GitHub Pages

The included workflow builds and deploys `main` to Pages on push and through manual dispatch. The repository Pages setting must use **GitHub Actions** as the deployment source. The Vite base path is derived from the repository name in Actions.

## Product scope

“Updates” is the Android unread-record view. The current public database snapshot contains vulnerability records and no distinct security-update/advisory dataset. Bookmarks, read state, language, theme and visible severities are stored locally in the browser and do not sync across devices.
