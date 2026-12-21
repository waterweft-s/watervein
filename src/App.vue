<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useNovelStore } from './store'
import { markLongPress } from './lib/touch'
import { modalState } from './lib/modal'
import TopBar from './components/TopBar.vue'
import Sidebar from './components/Sidebar.vue'
import Inspector from './components/Inspector.vue'
import ModalHost from './components/ModalHost.vue'
import ToastHost from './components/ToastHost.vue'
import EventLineView from './views/EventLineView.vue'
import TimelineView from './views/TimelineView.vue'
import MapView from './views/MapView.vue'
import CharacterLineView from './views/CharacterLineView.vue'

const store = useNovelStore()

const viewComp = computed(() => {
  const map = {
    timeline: TimelineView,
    event: EventLineView,
    map: MapView,
    character: CharacterLineView,
  }
  return map[store.view]
})

const keepKey = computed(() => `${store.currentNovelId ?? 'none'}:${store.view}`)

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function onKeydown(e: KeyboardEvent): void {
  if (modalState.config) return
  const target = e.target as HTMLElement | null
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()

  if (mod && key === 'z') {
    if (isEditableTarget(target)) return
    e.preventDefault()
    if (e.shiftKey) store.redo()
    else store.undo()
    return
  }
  if (mod && key === 'y') {
    if (isEditableTarget(target)) return
    e.preventDefault()
    store.redo()
    return
  }
  if (mod && !e.shiftKey && !e.altKey && key === 'c') {
    if (isEditableTarget(target)) return
    const sel = window.getSelection()
    if (sel && sel.toString().trim()) return
    if (store.copySelected()) e.preventDefault()
    return
  }
  if (mod && !e.shiftKey && !e.altKey && key === 'v') {
    if (isEditableTarget(target)) return
    e.preventDefault()
    store.pasteClipboard()
    return
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (isEditableTarget(target)) return
    if (store.selection) {
      e.preventDefault()
      store.deleteSelected()
    }
    return
  }
  if (e.key === 'Escape') {
    if (store.selection) store.clearSelection()
  }
}

/* ---------------- 移动端：长按代替右键 ---------------- */

let lpTimer: ReturnType<typeof setTimeout> | null = null
let lpStart: { x: number; y: number } | null = null
const lpTouchIds = new Set<number>()

function clearLongPress(): void {
  if (lpTimer) {
    clearTimeout(lpTimer)
    lpTimer = null
  }
  lpStart = null
}

/** 长按只对画布空白处生效；可拖拽元素（事件/人物/指针等）自己处理长按，不弹右键菜单 */
const LP_SKIP_SELECTOR = [
  'button', 'input', 'textarea', 'select', 'a', '.context-menu', '.modal-card',
  '.sidebar', '.inspector', '.canvas-ui',
  '.canvas-event', '.ev-chip', '.canvas-person', '.ev-port', '.ev-resize',
  '.map-pin-wrap', '.tl-card', '.tl-marker', '.tl-untimed-chip', '.tl-add-btn',
  '.cl-node', '.cl-label', '.cl-tools',
].join(', ')

function onDocPointerDown(e: PointerEvent): void {
  if (e.pointerType !== 'touch') return
  lpTouchIds.add(e.pointerId)
  if (lpTouchIds.size > 1 || !e.isPrimary) {
    clearLongPress()
    return
  }
  const target = e.target as HTMLElement | null
  if (target && target.closest(LP_SKIP_SELECTOR)) return
  clearLongPress()
  const x = e.clientX
  const y = e.clientY
  lpStart = { x, y }
  lpTimer = setTimeout(() => {
    lpTimer = null
    lpStart = null
    markLongPress()
    const el = document.elementFromPoint(x, y)
    if (!el) return
    const evt = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 2,
    })
    el.dispatchEvent(evt)
  }, 520)
}

function onDocPointerMove(e: PointerEvent): void {
  if (!lpStart) return
  if (Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 10) clearLongPress()
}

function onDocPointerUp(e: PointerEvent): void {
  if (e.pointerType === 'touch') lpTouchIds.delete(e.pointerId)
  clearLongPress()
}

function flush(): void {
  store.persistNow()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pagehide', flush)
  window.addEventListener('pointerdown', onDocPointerDown)
  window.addEventListener('pointermove', onDocPointerMove)
  window.addEventListener('pointerup', onDocPointerUp)
  window.addEventListener('pointercancel', onDocPointerUp)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', flush)
  window.removeEventListener('pointerdown', onDocPointerDown)
  window.removeEventListener('pointermove', onDocPointerMove)
  window.removeEventListener('pointerup', onDocPointerUp)
  window.removeEventListener('pointercancel', onDocPointerUp)
  clearLongPress()
})
</script>

<template>
  <div class="app-shell">
    <TopBar />
    <div class="app-body">
      <Sidebar />
      <div
        v-if="store.mobileSidebarOpen"
        class="mobile-backdrop"
        @pointerdown="store.mobileSidebarOpen = false"
      ></div>
      <main class="app-main">
        <KeepAlive>
          <component :is="viewComp" :key="keepKey" />
        </KeepAlive>
      </main>
      <Inspector />
    </div>
    <ModalHost />
    <ToastHost />
    <div v-if="store.storageError" class="storage-banner" role="alert">
      {{ store.storageError }}
    </div>
  </div>
</template>
