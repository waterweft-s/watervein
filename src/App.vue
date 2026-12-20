<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useNovelStore } from './store'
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

function flush(): void {
  store.persistNow()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pagehide', flush)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', flush)
})
</script>

<template>
  <div class="app-shell">
    <TopBar />
    <div class="app-body">
      <Sidebar />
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
