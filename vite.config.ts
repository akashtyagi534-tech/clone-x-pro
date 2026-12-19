import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD__: JSON.stringify(process.env.CX_VERSION_CODE || '0'),
  },
  test: {
    // Imported Replica skill examples are not part of the app test suite.
    exclude: ['**/node_modules/**', '**/dist/**', 'skills/**'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          markdown: ['marked', 'highlight.js'],
          icons: ['lucide-react']
        }
      }
    }
  }
});
