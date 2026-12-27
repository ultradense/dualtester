import { defineConfig } from 'vite';

export default defineConfig({
  // relative paths, so it works in the subfolder GitHub Pages serves it from
  base: './',
  build: { target: 'es2022', modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
});
