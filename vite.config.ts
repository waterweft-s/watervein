import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// GitHub Pages 项目站点：https://waterweft-s.github.io/watervein/
export default defineConfig({
  base: '/watervein/',
  plugins: [vue()],
})
