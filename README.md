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

The English snapshot contains the version, generation timestamp and all records. The browser caches the parsed dataset and Persian translations in IndexedDB and uses cached records when GitHub is unavailable. If `raw.githubusercontent.com` is unreachable, the client retries through GitHub's public Contents API with the raw media type. The repository and files must remain publicly readable so Android WebView clients can load them without credentials.

The dataset is untrusted input. Record descriptions are rendered as text, and external links are limited to HTTPS URLs. This is a read-only client and requires no token or backend.

## GitHub Pages

The included workflow builds and deploys `main` to Pages on push and through manual dispatch. The repository Pages setting must use **GitHub Actions** as the deployment source. The site is served from the custom domain root (see `public/CNAME`); for a GitHub Pages project URL, set `SIFT_BASE_PATH` to `/<repo>/` during the build because the app and service worker are base-relative.

## Product scope

“Check for updates” compares the installed Android version with the latest APK release on GitHub and offers the APK when a newer release exists. Bookmarks, read state, language, theme and visible severities are stored locally in the browser and do not sync across devices.
