import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const publicDirectory = fileURLToPath(new URL('./public/', import.meta.url));

function publicAssets(directory = publicDirectory): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) return publicAssets(absolute);
    return [relative(publicDirectory, absolute).split(sep).join('/')];
  });
}

function nativeShellRelease(base: string) {
  return {
    name: 'sift-native-shell-release-metadata',
    transformIndexHtml: {
      order: 'pre' as const,
      handler(html: string, context: { server?: unknown }) {
        if (context.server) return html;
        const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://raw.githubusercontent.com https://api.github.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
        return html.replace('</head>', `<meta http-equiv="Content-Security-Policy" content="${policy}">\n  </head>`);
      },
    },
    generateBundle(_options: unknown, bundle: Record<string, { type: string; source?: string | Uint8Array; code?: string }>) {
      const releaseId = `${packageJson.version}-${(process.env.GITHUB_SHA || `local-${Date.now()}`).slice(0, 20)}`;
      const emittedAssets = Object.fromEntries(Object.entries(bundle).map(([fileName, output]) => {
        const content = output.type === 'chunk' ? output.code || '' : output.source || '';
        const size = typeof content === 'string' ? new TextEncoder().encode(content).byteLength : content.byteLength;
        return [fileName, { size_bytes: size }];
      }));
      const shellPublicAssets = publicAssets().filter((name) => ['sw.js', 'sift-logo.png', 'erfan-avatar.png'].includes(name));
      const copiedAssets = Object.fromEntries(shellPublicAssets.map((name) => [name, { size_bytes: readFileSync(join(publicDirectory, name)).byteLength }]));
      const assetManifest = { ...emittedAssets, ...copiedAssets };
      const assets = [...new Set(['/index.html', ...Object.keys(bundle).map((name) => `/${name}`), ...shellPublicAssets.map((name) => `/${name}`), '/sift-release.json'])];
      const releaseSource = JSON.stringify({
        release_id: releaseId,
        frontend_version: packageJson.version,
        minimum_shell_version: '1.0.0',
        supported_api_version: 'v1',
        release_timestamp: new Date().toISOString(),
        generated_at: new Date().toISOString(),
        release_status: 'active',
        assets,
        asset_manifest: assetManifest,
      }, null, 2);
      const emitRelease = (fileName: string) => this.emitFile({ type: 'asset', fileName, source: releaseSource });
      emitRelease('sift-release.json');
      if (base !== '/') {
        const subdirectory = base.replace(/^\//, '').replace(/\/$/, '');
        emitRelease(`${subdirectory}/sift-release.json`);
        for (const name of ['sw.js', 'sift-logo.png', 'erfan-avatar.png']) {
          this.emitFile({ type: 'asset', fileName: `${subdirectory}/${name}`, source: readFileSync(join(publicDirectory, name)) });
        }
      }
    },
  };
}

const base = process.env.SIFT_BASE_PATH ?? '/';

export default defineConfig({
  plugins: [react(), nativeShellRelease(base)],
  base,
});
