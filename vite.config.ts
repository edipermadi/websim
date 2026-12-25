import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths work under any GitHub Pages project path.
  base: './',
  plugins: [vue()],
})
