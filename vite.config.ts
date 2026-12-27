import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'
import { EARLY_SCRIPT } from './src/theme.ts'

export default defineConfig({
  // Relative asset paths work under any GitHub Pages project path.
  base: './',
  // Each simulator is its own page; the root page lists them.
  appType: 'mpa',
  build: { rolldownOptions: { input: ['index.html', 'arm-v7/index.html', 'arm-v7/learn/index.html', 'arm-v7/arm/index.html', 'arm-v7/thumb-2/index.html', 'arm-v8/index.html', 'arm-v8/learn/index.html', 'arm-v8/reference/index.html', 'rv32/index.html', 'rv32/learn/index.html', 'rv32/reference/index.html'] } },
  // Some tests simulate for seconds, and longer on a busy machine. The default of 5 seconds is too short for them.
  test: { testTimeout: 30_000 },
  plugins: [
    vue(),
    // Applies a saved theme before the first paint, so that pages do not flash in the wrong colours.
    { name: 'early-theme', transformIndexHtml: () => [{ tag: 'script', children: EARLY_SCRIPT, injectTo: 'head-prepend' }] },
  ],
})
