import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The GitHub Pages project is served from the custom hostname, so assets
  // live at the hostname root rather than under /SIFT-WEB/.
  base: '/',
});
