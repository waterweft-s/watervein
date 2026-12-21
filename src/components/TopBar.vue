<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { ViewMode } from '../types'
import { askConfirm } from '../lib/modal'
import { promptNovelTitle } from '../lib/dialogs'
import { isDarkTheme, toggleTheme } from '../lib/theme'

declare const __APP_BUILD__: string

const store = useNovelStore()
const QQ_GROUP = '517682920'
const buildId = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : ''

async function copyGroup(): Promise<void> {
  try {
    await navigator.clipboard.writeText(QQ_GROUP)
    store.toast(`群号已复制：${QQ_GROUP}`)
  } catch {
    store.toast(`QQ 交流群：${QQ_GROUP}`)
  }
}

function hardRefresh(): void {
  store.persistNow()
  const url = new URL(window.location.href)
  url.searchParams.set('v', String(Date.now()))
  window.location.replace(url.toString())
}

const views: { key: ViewMode; label: string }[] = [
  { key: 'timeline', label: '时间线' },
  { key: 'event', label: '事件线' },
  { key: 'map', label: '地图线' },
  { key: 'character', label: '人物线' },
]

const menuOpen = ref(false)
const menuWrapEl = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const novelTitle = computed(() => store.currentNovel?.title ?? '未命名小说')

function toggleMenu(): void {
  menuOpen.value = !menuOpen.value
}

function onDocPointerDown(e: PointerEvent): void {
  if (!menuOpen.value) return
  if (menuWrapEl.value && e.target instanceof Node && menuWrapEl.value.contains(e.target)) return
  menuOpen.value = false
}

async function onNewNovel(): Promise<void> {
  menuOpen.value = false
  const title = await promptNovelTitle('新建小说', '', '创建')
  if (title) store.createNovelWithTitle(title)
}

async function onRenameNovel(): Promise<void> {
  menuOpen.value = false
  const novel = store.currentNovel
  if (!novel) return
  const title = await promptNovelTitle('重命名小说', novel.title, '保存')
  if (title) store.renameCurrentNovel(title)
}

async function onDeleteNovel(): Promise<void> {
  menuOpen.value = false
  const novel = store.currentNovel
  if (!novel) return
  const ok = await askConfirm(
    '删除小说',
    `确定删除《${novel.title}》吗？它的全部元素与底图都会被移除（可用导出文件恢复备份）。`,
    { confirmText: '删除' },
  )
  if (ok) await store.deleteCurrentNovel()
}

function onPickNovel(id: string): void {
  store.switchNovel(id)
  menuOpen.value = false
}

function onImportClick(): void {
  fileInput.value?.click()
}

async function onFileChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    try {
      store.importJson(String(reader.result))
    } catch (err) {
      store.toast(err instanceof Error ? err.message : '导入失败')
    }
  }
  reader.onerror = () => store.toast('读取文件失败')
  reader.readAsText(file)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || '小说'
}

function downloadJson(json: string, fileName: string): void {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 导出当前正在看的这本小说（只含这一本，换浏览器导入后打开的就是它） */
function onExport(): void {
  const novel = store.currentNovel
  if (!novel) {
    store.toast('没有可导出的小说')
    return
  }
  const d = new Date()
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  try {
    downloadJson(store.exportJson(novel.id), `水脉-${safeFileName(novel.title)}-${stamp}.json`)
    store.toast(`已导出《${novel.title}》`)
  } catch (err) {
    store.toast(err instanceof Error ? err.message : '导出失败')
  }
}

/** 整库备份：导出全部小说 */
function onExportAll(): void {
  menuOpen.value = false
  const d = new Date()
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
  try {
    downloadJson(store.exportAllJson(), `水脉-全部小说备份-${stamp}.json`)
    store.toast(`已导出全部 ${store.novels.length} 部小说`)
  } catch (err) {
    store.toast(err instanceof Error ? err.message : '导出失败')
  }
}

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown))
onUnmounted(() => document.removeEventListener('pointerdown', onDocPointerDown))
</script>

<template>
  <header class="topbar">
    <div class="topbar-left">
      <div class="brand" title="水脉 · 故事脉络可视化">
        <svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="brand-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#55a3a7" />
              <stop offset="1" stop-color="#2a6687" />
            </linearGradient>
          </defs>
          <path d="M20 4C20 4 8 18 8 26a12 12 0 0 0 24 0C32 18 20 4 20 4Z" fill="url(#brand-grad)" />
          <path
            d="M13.5 26.5c1.5 2.5 3.8 3.8 6.5 3.8s5-1.3 6.5-3.8"
            fill="none"
            stroke="#ffffff"
            stroke-width="2"
            stroke-linecap="round"
            opacity="0.9"
          />
        </svg>
        <span class="brand-name">水脉</span>
        <span class="brand-sub">故事脉络</span>
      </div>

      <div ref="menuWrapEl" class="novel-menu-wrap">
        <button type="button" class="novel-switch" :class="{ open: menuOpen }" @click="toggleMenu">
          <span class="novel-switch-title">{{ novelTitle }}</span>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <div v-if="menuOpen" class="novel-menu">
          <div class="novel-menu-label">我的小说</div>
          <button
            v-for="novel in store.novels"
            :key="novel.id"
            type="button"
            class="novel-menu-item"
            :class="{ active: novel.id === store.currentNovelId }"
            @click="onPickNovel(novel.id)"
          >
            <span class="novel-menu-item-title">{{ novel.title }}</span>
            <span v-if="novel.id === store.currentNovelId" class="novel-check">当前</span>
          </button>
          <div class="novel-menu-divider"></div>
          <button type="button" class="novel-menu-action" @click="onNewNovel">＋ 新建小说</button>
          <button type="button" class="novel-menu-action" @click="onRenameNovel">重命名当前小说</button>
          <button type="button" class="novel-menu-action" @click="onExportAll">导出全部小说（整库备份）</button>
          <button type="button" class="novel-menu-action danger" @click="onDeleteNovel">删除当前小说</button>
        </div>
      </div>

      <button
        type="button"
        class="theme-switch"
        role="switch"
        :aria-checked="isDarkTheme"
        :title="isDarkTheme ? '当前夜间模式，点击切换到日间' : '当前日间模式，点击切换到夜间'"
        :aria-label="isDarkTheme ? '切换到日间模式' : '切换到夜间模式'"
        @click="toggleTheme"
      >
        <span class="theme-switch-track">
          <svg class="theme-ico theme-ico-sun" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="3.1" fill="currentColor" />
            <path
              d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3.05 3.05l1.27 1.27M11.68 11.68l1.27 1.27M12.95 3.05l-1.27 1.27M4.32 11.68l-1.27 1.27"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
          <svg class="theme-ico theme-ico-moon" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M13.2 9.8A5.6 5.6 0 0 1 6.2 2.8a5.7 5.7 0 1 0 7 7Z"
              fill="currentColor"
            />
          </svg>
          <span class="theme-switch-knob"></span>
        </span>
      </button>

      <button
        type="button"
        class="tool-btn mobile-only mobile-toggle"
        :class="{ active: store.mobileSidebarOpen }"
        @click="store.mobileSidebarOpen = !store.mobileSidebarOpen"
      >
        元素
      </button>
      <button
        v-if="store.selection"
        type="button"
        class="tool-btn mobile-only mobile-toggle"
        @click="store.mobileInspectorOpen = true"
      >
        属性
      </button>
    </div>

    <nav class="view-tabs" aria-label="视图切换">
      <button
        v-for="v in views"
        :key="v.key"
        type="button"
        class="view-tab"
        :class="{ active: store.view === v.key }"
        @click="store.setView(v.key)"
      >
        {{ v.label }}
      </button>
    </nav>

    <div class="topbar-right">
      <button
        type="button"
        class="tool-btn"
        :disabled="!store.canUndo"
        title="撤销 (Ctrl+Z)"
        @click="store.undo()"
      >
        撤销
      </button>
      <button
        type="button"
        class="tool-btn"
        :disabled="!store.canRedo"
        title="重做 (Ctrl+Shift+Z / Ctrl+Y)"
        @click="store.redo()"
      >
        重做
      </button>
      <span class="topbar-sep"></span>
      <button type="button" class="tool-btn" title="导入水脉导出的 JSON 文件（单本或整库备份）" @click="onImportClick">
        导入
      </button>
      <button type="button" class="tool-btn" title="导出当前小说为 JSON 文件（换浏览器导入后打开的就是这一本）" @click="onExport">
        导出
      </button>
      <button
        type="button"
        class="group-tag"
        :title="`QQ 交流群：${QQ_GROUP}（点击复制群号）`"
        @click="copyGroup"
      >
        QQ 交流群 {{ QQ_GROUP }}
      </button>
      <button
        v-if="buildId"
        type="button"
        class="build-tag"
        :title="`当前页面版本：${buildId}。如果刚更新过功能却没用上，点这里强制刷新到最新版本`"
        @click="hardRefresh"
      >
        v{{ buildId }}
      </button>
      <input
        ref="fileInput"
        type="file"
        accept="application/json,.json"
        class="hidden-input"
        @change="onFileChange"
      />
    </div>
  </header>
</template>
