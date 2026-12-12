import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  plugins: [react(), {
    name: 'prototype-baseline-assets',
    generateBundle() {
      for (const id of ['heart', 'brain', 'lungs', 'knee']) {
        for (const suffix of ['.glb', '-preview.webp']) {
          const file = id + suffix;
          this.emitFile({ type: 'asset', fileName: `anatomy/${file}`, source: readFileSync(resolve('public/anatomy', file)) });
        }
      }
    },
  }],
  build: {
    outDir: 'prototypes/premium-anatomy/dist',
    rollupOptions: { input: resolve('prototypes/premium-anatomy/index.html') },
  },
});
