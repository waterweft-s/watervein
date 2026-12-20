import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'

// 构建标识：用于页面自动检测新版本并刷新
const buildId = `${Date.now().toString(36)}`

function versionFile(): Plugin {
  return {
    name: 'watervein-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ build: buildId }),
      })
    },
  }
}

// GitHub Pages 项目站点：https://waterweft-s.github.io/watervein/
export default defineConfig({
  base: '/watervein/',
  define: { __APP_BUILD__: JSON.stringify(buildId) },
  plugins: [vue(), versionFile()],
})
