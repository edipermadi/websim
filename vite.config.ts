import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths work under any GitHub Pages project path.
  base: './',
  // Each simulator is its own page; the root page lists them.
  appType: 'mpa',
  build: { rolldownOptions: { input: ['index.html', 'arm-v7/index.html', 'arm-v7/thumb-2/index.html'] } },
  plugins: [vue()],
})
