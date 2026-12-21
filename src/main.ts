import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './style.css'
import { useNovelStore } from './store'
import { modalState } from './lib/modal'
import './lib/theme'

declare const __APP_BUILD__: string

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

const store = useNovelStore(pinia)
store.boot()
store.$subscribe(
  () => {
    store.schedulePersist()
  },
  { detached: true, deep: true },
)

app.mount('#app')

/* ---------------- 自动检测新版本 ---------------- */
// GitHub Pages 会缓存页面，旧标签页可能一直跑旧代码；发现线上构建号变化后自动刷新
const BUILD_ID = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : ''

function isEditingNow(): boolean {
  if (modalState.config) return true
  const el = document.activeElement
  return Boolean(
    el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable),
  )
}

async function checkUpdate(): Promise<void> {
  if (!import.meta.env.PROD || !BUILD_ID) return
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
      cache: 'no-store',
    })
    if (!res.ok) return
    const data = (await res.json()) as { build?: string }
    if (!data.build || data.build === BUILD_ID) return
    // 正在输入或弹窗打开时先不打断，下次再检查
    if (isEditingNow()) return
    // 同一版本短时间内只尝试刷新一次，避免缓存未更新时反复刷新
    const key = 'watervein:reload-try'
    const now = Date.now()
    try {
      const last = JSON.parse(sessionStorage.getItem(key) || 'null') as { build?: string; at?: number } | null
      if (last && last.build === data.build && last.at && now - last.at < 60000) return
      sessionStorage.setItem(key, JSON.stringify({ build: data.build, at: now }))
    } catch {
      // 忽略 sessionStorage 不可用
    }
    store.persistNow()
    const url = new URL(window.location.href)
    url.searchParams.set('v', data.build)
    window.location.replace(url.toString())
  } catch {
    // 网络异常时忽略，下一轮再查
  }
}

window.setInterval(() => void checkUpdate(), 30000)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkUpdate()
})
window.addEventListener('focus', () => void checkUpdate())
void checkUpdate()
