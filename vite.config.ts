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

function webRelease(base: string) {
  return {
    name: 'sift-web-release-metadata',
    transformIndexHtml: {
      order: 'pre' as const,
      handler(html: string, context: { server?: unknown }) {
        if (context.server) return html;
        const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://raw.githubusercontent.com https://api.github.com https://translate.googleapis.com https://api.mymemory.translated.net; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'";
        return html.replace('</head>', `<meta http-equiv="Content-Security-Policy" content="${policy}">\n  </head>`);
      },
    },
    generateBundle(_options: unknown, bundle: Record<string, { type: string }>) {
      const releaseId = `${packageJson.version}-${(process.env.GITHUB_SHA || `local-${Date.now()}`).slice(0, 20)}`;
      const precachePublicAssets = publicAssets().filter((name) => ['sw.js', 'theme-init.js', 'sift-logo.png', 'erfan-avatar.png', 'favicon-32x32.png', 'favicon-64x64.png', 'apple-touch-icon.png'].includes(name));
      const assets = [...new Set(['/index.html', ...Object.keys(bundle).map((name) => `/${name}`), ...precachePublicAssets.map((name) => `/${name}`), '/sift-release.json'])];
      const releaseSource = JSON.stringify({
        release_id: releaseId,
        generated_at: new Date().toISOString(),
        release_status: 'active',
        assets,
      }, null, 2);
      const emitRelease = (fileName: string) => this.emitFile({ type: 'asset', fileName, source: releaseSource });
      emitRelease('sift-release.json');
      if (base !== '/') {
        const subdirectory = base.replace(/^\//, '').replace(/\/$/, '');
        emitRelease(`${subdirectory}/sift-release.json`);
        for (const name of ['sw.js', 'theme-init.js', 'sift-logo.png', 'erfan-avatar.png', 'favicon-32x32.png', 'favicon-64x64.png', 'apple-touch-icon.png']) {
          this.emitFile({ type: 'asset', fileName: `${subdirectory}/${name}`, source: readFileSync(join(publicDirectory, name)) });
        }
      }
    },
  };
}

const base = process.env.SIFT_BASE_PATH?.trim() || '/';

export default defineConfig({
  plugins: [react(), webRelease(base)],
  base,
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'icons';
            if (id.includes('react') || id.includes('scheduler')) return 'react-vendor';
            return 'vendor';
          }
          return undefined;
        },
      },
    },
  },
});
