import { computed, ref, watch } from 'vue'

/**
 * 主题（日间 / 夜间）
 * - 默认跟随系统 prefers-color-scheme；
 * - 用户点过开关后记住手动选择（localStorage）；
 * - 通过 <html data-theme="dark|light"> 覆盖 CSS 变量，不写 data-theme 时走系统媒体查询。
 */
export type ThemePref = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'watervein:theme'
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* 忽略隐私模式等存储不可用情况 */
  }
  return 'system'
}

export const themePref = ref<ThemePref>(typeof window !== 'undefined' ? readPref() : 'system')
export const systemDark = ref(Boolean(media?.matches))

export const isDarkTheme = computed(
  () => themePref.value === 'dark' || (themePref.value === 'system' && systemDark.value),
)

function applyTheme(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (themePref.value === 'system') root.removeAttribute('data-theme')
  else root.dataset.theme = themePref.value
  root.style.colorScheme = isDarkTheme.value ? 'dark' : 'light'
}

watch(
  [themePref, systemDark],
  () => {
    applyTheme()
    try {
      if (themePref.value === 'system') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, themePref.value)
    } catch {
      /* 忽略 */
    }
  },
  { immediate: true },
)

if (media) {
  media.addEventListener('change', (e) => {
    systemDark.value = e.matches
  })
}

/** 在「日间 / 夜间」之间切换（手动切换后不再跟随系统） */
export function toggleTheme(): void {
  themePref.value = isDarkTheme.value ? 'light' : 'dark'
}
