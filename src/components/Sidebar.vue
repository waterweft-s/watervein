<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LibraryTab, LocationItem, PersonItem } from '../types'
import { initialOf, rgba } from '../lib/utils'

const store = useNovelStore()

const tabs: { key: LibraryTab; label: string }[] = [
  { key: 'person', label: '人物' },
  { key: 'event', label: '事件' },
  { key: 'location', label: '地点' },
]

const persons = computed<PersonItem[]>(() => store.content?.persons ?? [])
const events = computed<EventItem[]>(() => store.content?.events ?? [])
const locations = computed<LocationItem[]>(() => store.content?.locations ?? [])

const counts = computed<Record<LibraryTab, number>>(() => ({
  person: persons.value.length,
  event: events.value.length,
  location: locations.value.length,
}))

const timePointName = computed(() => {
  const map = new Map(store.resolvedTimePoints.map((t) => [t.id, t.name]))
  return (id: string | null) => (id ? map.get(id) ?? '未知时间' : '未定时间')
})

const locationName = computed(() => {
  const map = new Map(locations.value.map((l) => [l.id, l.name]))
  return (id: string | null) => (id ? map.get(id) ?? '未知地点' : '未定地点')
})

function eventSubtitle(ev: EventItem): string {
  return `${timePointName.value(ev.timePointId)} · ${locationName.value(ev.locationId)}`
}

function isSelected(kind: LibraryTab, id: string): boolean {
  return store.selection?.kind === kind && store.selection.id === id
}

function createCurrent(): void {
  if (store.libraryTab === 'person') store.addPerson()
  else if (store.libraryTab === 'event') store.addEvent()
  else store.addLocation()
}

function createLabel(): string {
  if (store.libraryTab === 'person') return '新建人物'
  if (store.libraryTab === 'event') return '新建事件'
  return '新建地点'
}

function onPersonDragStart(e: DragEvent, person: PersonItem): void {
  if (!e.dataTransfer) return
  e.dataTransfer.effectAllowed = 'copy'
  e.dataTransfer.setData('application/x-watervein', JSON.stringify({ kind: 'person', id: person.id }))
  e.dataTransfer.setData('text/plain', person.name)
}

/* ---------------- 触摸：从侧边栏把人物拖进画布 ---------------- */

const dragGhost = ref<{ x: number; y: number; person: PersonItem } | null>(null)
let suppressClick = false

function dispatchPersonDrag(personId: string, phase: 'move' | 'drop' | 'cancel', x: number, y: number): void {
  window.dispatchEvent(
    new CustomEvent('wv-person-drag', { detail: { personId, phase, clientX: x, clientY: y } }),
  )
}

function onPersonItemDown(e: PointerEvent, person: PersonItem, fromHandle = false): void {
  if (e.pointerType !== 'touch') return
  const startX = e.clientX
  const startY = e.clientY
  const pointerId = e.pointerId
  let active = false

  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return
    const dx = ev.clientX - startX
    const dy = ev.clientY - startY
    if (!active) {
      // 从条目主体按住时，明显的竖向滑动留给列表滚动；按住右侧手柄则任意方向都能拖出
      if (!fromHandle && Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx) * 2) {
        cleanup()
        return
      }
      if (Math.hypot(dx, dy) < 9) return
      if (!fromHandle && Math.abs(dx) < 6) return
      active = true
      suppressClick = true
      // 收起侧栏和遮罩，让画布露出来
      store.mobileSidebarOpen = false
      store.mobileInspectorOpen = false
    }
    dragGhost.value = { x: ev.clientX, y: ev.clientY, person }
    dispatchPersonDrag(person.id, 'move', ev.clientX, ev.clientY)
  }

  const onUp = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return
    const wasActive = active
    const x = ev.clientX
    const y = ev.clientY
    cleanup()
    if (!wasActive) return
    if (store.view === 'event') {
      dispatchPersonDrag(person.id, 'drop', x, y)
    } else {
      store.toast('切到事件线后再把人物拖进画布')
    }
  }

  const onCancel = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return
    if (active) dispatchPersonDrag(person.id, 'cancel', ev.clientX, ev.clientY)
    cleanup()
  }

  const cleanup = (): void => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    dragGhost.value = null
    active = false
  }

  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
}

function onPersonItemClick(person: PersonItem): void {
  if (suppressClick) {
    suppressClick = false
    return
  }
  store.select({ kind: 'person', id: person.id })
}

/* 拖动改变侧边栏宽度 */
const resizing = ref(false)

function onResizeDown(e: PointerEvent): void {
  if (e.button !== 0) return
  resizing.value = true
  const startX = e.clientX
  const startWidth = store.sidebarWidth
  const onMove = (ev: PointerEvent) => {
    store.setSidebarWidth(startWidth + (ev.clientX - startX))
  }
  const onUp = () => {
    resizing.value = false
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

onUnmounted(() => {
  resizing.value = false
})
</script>

<template>
  <aside
    class="sidebar"
    :style="{ width: `${store.sidebarWidth}px` }"
    :class="{ resizing, 'mobile-open': store.mobileSidebarOpen }"
  >
    <div class="sidebar-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="sidebar-tab"
        :class="{ active: store.libraryTab === tab.key }"
        @click="store.setLibraryTab(tab.key)"
      >
        <span>{{ tab.label }}</span>
        <span class="tab-count">{{ counts[tab.key] }}</span>
      </button>
    </div>

    <div class="sidebar-body">
      <!-- 人物库 -->
      <template v-if="store.libraryTab === 'person'">
        <p class="sidebar-tip">拖动人物（手机可按住右侧 ⠿）到画布可放在事件线，拖到事件上可成为事件副本。</p>
        <div v-if="!persons.length" class="sidebar-empty">
          <p>还没有人物</p>
          <span>点击下方「新建人物」，或在画布右键创建</span>
        </div>
        <ul v-else class="library-list">
          <li
            v-for="person in persons"
            :key="person.id"
            class="library-item person-item"
            :class="{ selected: isSelected('person', person.id) }"
            draggable="true"
            @click="onPersonItemClick(person)"
            @pointerdown="onPersonItemDown($event, person)"
            @dragstart="onPersonDragStart($event, person)"
          >
            <span class="lib-avatar" :style="{ background: person.color }">
              <img v-if="person.avatar" :src="person.avatar" alt="" draggable="false" />
              <template v-else>{{ initialOf(person.name) }}</template>
            </span>
            <span class="lib-main">
              <span class="lib-name">{{ person.name }}</span>
              <span class="lib-sub">{{ person.role || '未设定位' }}</span>
            </span>
            <span
              class="drag-grip"
              title="拖到画布或事件中"
              @pointerdown.stop="onPersonItemDown($event, person, true)"
            >⠿</span>
          </li>
        </ul>
      </template>

      <!-- 事件库 -->
      <template v-else-if="store.libraryTab === 'event'">
        <p class="sidebar-tip">事件线里的事件都在这里；点击可选中并在右侧编辑。</p>
        <div v-if="!events.length" class="sidebar-empty">
          <p>还没有事件</p>
          <span>点击下方「新建事件」，或在画布右键创建</span>
        </div>
        <ul v-else class="library-list">
          <li
            v-for="event in events"
            :key="event.id"
            class="library-item"
            :class="{ selected: isSelected('event', event.id) }"
            @click="store.select({ kind: 'event', id: event.id })"
          >
            <span class="lib-event-mark" :style="{ background: rgba('#3f7f9e', 0.14), color: '#2d6f8e' }">
              {{ initialOf(event.name) }}
            </span>
            <span class="lib-main">
              <span class="lib-name">{{ event.name }}</span>
              <span class="lib-sub">{{ eventSubtitle(event) }}</span>
            </span>
            <span v-if="event.participants.length" class="lib-badge" :title="`包含 ${event.participants.length} 位人物`">
              {{ event.participants.length }}人
            </span>
          </li>
        </ul>
      </template>

      <!-- 地点库 -->
      <template v-else>
        <p class="sidebar-tip">地点在地图线上是事件容器；点击可选中并在右侧编辑。</p>
        <div v-if="!locations.length" class="sidebar-empty">
          <p>还没有地点</p>
          <span>点击下方「新建地点」，或在画布右键创建</span>
        </div>
        <ul v-else class="library-list">
          <li
            v-for="loc in locations"
            :key="loc.id"
            class="library-item"
            :class="{ selected: isSelected('location', loc.id) }"
            @click="store.select({ kind: 'location', id: loc.id })"
          >
            <span class="lib-loc-mark">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                  d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linejoin="round"
                />
                <circle cx="12" cy="10" r="2.4" fill="currentColor" />
              </svg>
            </span>
            <span class="lib-main">
              <span class="lib-name">{{ loc.name }}</span>
              <span class="lib-sub">
                {{ events.filter((e) => e.locationId === loc.id).length }} 个事件
              </span>
            </span>
          </li>
        </ul>
      </template>
    </div>

    <div class="sidebar-footer">
      <button type="button" class="btn btn-primary sidebar-create" @click="createCurrent">
        ＋ {{ createLabel() }}
      </button>
    </div>

    <div class="sidebar-resizer" title="拖动调整侧边栏宽度" @pointerdown="onResizeDown"></div>
  </aside>

  <Teleport to="body">
    <div v-if="dragGhost" class="lib-drag-ghost" :style="{ left: `${dragGhost.x}px`, top: `${dragGhost.y}px` }">
      <span class="lib-avatar" :style="{ background: dragGhost.person.color }">
        <img v-if="dragGhost.person.avatar" :src="dragGhost.person.avatar" alt="" />
        <template v-else>{{ initialOf(dragGhost.person.name) }}</template>
      </span>
      <span class="lib-drag-name">{{ dragGhost.person.name }}</span>
    </div>
  </Teleport>
</template>
