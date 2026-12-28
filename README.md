# SIFT Web

A static, responsive SIFT client built with React, TypeScript and Vite. It reads the existing public SIFT JSON database and keeps bookmarks, read state, preferences and a dataset cache in the browser.

## Run locally

```sh
npm ci
npm run dev
```

The production build is `npm run build`; preview it with `npm run preview`.

## Data source

The client reads the versioned snapshot and Persian translations directly from the public `SIFT-Database` GitHub repository:

```text
https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop/snapshots/latest.json
https://raw.githubusercontent.com/ErfanNahidi/SIFT-Database/develop/translations/fa/latest.json
```

The English snapshot contains the version, generation timestamp and all records. The browser caches the parsed dataset and Persian translations in IndexedDB and uses cached records when GitHub is unavailable. If `raw.githubusercontent.com` is unreachable, the client retries through GitHub's public Contents API with the raw media type. The repository and files must remain publicly readable so the site can load them without credentials.

The dataset is untrusted input. Record descriptions are rendered as text, and external links are limited to HTTPS URLs. This is a read-only client and requires no token or backend.

## GitHub Pages

The included workflow builds and deploys `main` to Pages on push and through manual dispatch. The repository Pages setting must use **GitHub Actions** as the deployment source. The site is served from the custom domain root (see `public/CNAME`); for a GitHub Pages project URL, set `SIFT_BASE_PATH` to `/<repo>/` during the build because the app and service worker are base-relative.

## Product scope

“Check for updates” shows the latest SIFT Android release on GitHub with its APK and SHA-256 checksum. Bookmarks, read state, language, theme, accent color, sort mode and visible severities are stored locally in the browser and do not sync across devices. Records without an official Persian translation fall back to machine translation (Google → MyMemory), cached permanently in IndexedDB.

## Performance

The build code-splits vendor (`react-vendor`), icon (`icons`) and app chunks for long-lived caching, targets `es2020`, and emits a release manifest (`sift-release.json`) consumed by the service worker for offline precaching. Runtime list rendering is windowed by a visible-count limit with `React.memo` cards, and dataset/translation reads are deduplicated through an in-flight promise + IndexedDB cache.

## CI

Two workflows run on GitHub Actions:

- **Deploy** (`deploy.yml`): builds and publishes `main` to GitHub Pages on push and manual dispatch, with a CSP meta tag injected at build time.
- **Validate** (`validate-web.yml`): type-checks, builds and verifies the release manifest and precache assets on pushes to `main` and pull requests.
