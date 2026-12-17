import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'corner-pocket-version',
      transformIndexHtml: (html) => html.replaceAll('{{release}}', pkg.version),
    },
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
});
