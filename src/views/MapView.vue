<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LocationItem } from '../types'
import {
  LOC_MIN_W,
  MAP_EVENT_H,
  MAP_EVENT_W,
  locationChildPositions,
  locationMinHeight,
} from '../lib/geometry'
import { clamp } from '../lib/utils'
import { processMapFile } from '../lib/image'
import { promptLocation } from '../lib/dialogs'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const zoom = ref(1)
const panX = ref(48)
const panY = ref(36)

const content = computed(() => store.content)
const locations = computed(() => content.value?.locations ?? [])
const mapImage = computed(() => store.currentNovel?.mapImage ?? null)

const bgStyle = computed(() => {
  const m = mapImage.value
  if (!m) return {}
  return {
    width: `${m.width * zoom.value}px`,
    height: `${m.height * zoom.value}px`,
    transform: `translate(${panX.value}px, ${panY.value}px)`,
  }
})

const eventsByLoc = computed(() => {
  const map = new Map<string, EventItem[]>()
  for (const loc of locations.value) map.set(loc.id, [])
  for (const ev of content.value?.events ?? []) {
    if (ev.locationId && map.has(ev.locationId)) map.get(ev.locationId)!.push(ev)
  }
  return map
})

const unplaced = computed(() => {
  const ids = new Set(locations.value.map((l) => l.id))
  return (content.value?.events ?? []).filter((ev) => !ev.locationId || !ids.has(ev.locationId)).length
})

const timeNameMap = computed(() => {
  const map = new Map<string, string>()
  for (const t of store.resolvedTimePoints) map.set(t.id, t.name)
  return map
})

function timeName(id: string | null): string {
  return id ? timeNameMap.value.get(id) ?? '' : ''
}

function isLocSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'location' && s.id === id)
}
function isEventSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'event' && s.id === id)
}

/* ---------------- 定位计算 ---------------- */

function locStyle(loc: LocationItem): Record<string, string> {
  return {
    left: `${panX.value + loc.map.x * zoom.value}px`,
    top: `${panY.value + loc.map.y * zoom.value}px`,
    width: `${loc.map.width}px`,
    height: `${loc.map.height}px`,
  }
}

const evDrag = ref<{ id: string; dx: number; dy: number } | null>(null)
const dropLocId = ref<string | null>(null)

function chipStyle(loc: LocationItem, list: EventItem[], index: number): Record<string, string> {
  const pos = locationChildPositions(list.length, loc.map.width)[index] ?? { x: 12, y: 46 }
  const ev = list[index]
  const drag = evDrag.value && ev && evDrag.value.id === ev.id ? evDrag.value : null
  return {
    left: `${pos.x + (drag?.dx ?? 0)}px`,
    top: `${pos.y + (drag?.dy ?? 0)}px`,
    width: `${MAP_EVENT_W}px`,
    height: `${MAP_EVENT_H}px`,
  }
}

function toWorld(clientX: number, clientY: number): { x: number; y: number } | null {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return null
  return {
    x: (clientX - rect.left - panX.value) / zoom.value,
    y: (clientY - rect.top - panY.value) / zoom.value,
  }
}

/* ---------------- 缩放 / 平移 ---------------- */

function onWheel(e: WheelEvent): void {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return
  const mx = e.clientX - rect.left
  const my = e.clientY - rect.top
  const old = zoom.value
  const next = clamp(old * Math.exp(-e.deltaY * 0.0012), 0.3, 2.6)
  if (next === old) return
  panX.value = mx - (mx - panX.value) * (next / old)
  panY.value = my - (my - panY.value) * (next / old)
  zoom.value = next
}

function resetView(): void {
  zoom.value = 1
  panX.value = 48
  panY.value = 36
}

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

function onCanvasContext(e: MouseEvent): void {
  const target = e.target as HTMLElement
  if (target.closest('.map-loc, .map-tools, .view-tools')) return
  e.preventDefault()
  const cx = e.clientX
  const cy = e.clientY
  const items: MenuItem[] = [
    { label: '新建地点', onClick: () => void addLocAt(cx, cy) },
    {
      label: mapImage.value ? '更换底图' : '上传底图',
      separatorBefore: true,
      onClick: () => fileInput.value?.click(),
    },
  ]
  if (mapImage.value) {
    items.push({
      label: '移除底图',
      onClick: () => {
        store.setMapImage(null)
        store.toast('已移除底图，Ctrl+Z 不可撤销底图更换')
      },
    })
  }
  menu.value = { x: cx, y: cy, items }
}

function onLocContext(e: MouseEvent, loc: LocationItem): void {
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind: 'location', id: loc.id })
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [
      { label: '在此地点新建事件', onClick: () => store.addEvent({ locationId: loc.id }) },
      {
        label: '删除地点',
        danger: true,
        separatorBefore: true,
        onClick: () => {
          store.deleteLocation(loc.id)
          store.toast(`已删除地点「${loc.name}」，其中的事件已变为无地点，Ctrl+Z 可撤销`)
        },
      },
    ],
  }
}

function onChipContext(e: MouseEvent, ev: EventItem): void {
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind: 'event', id: ev.id })
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [
      {
        label: '移出地点（变为无地点）',
        onClick: () => {
          store.setEventLocation(ev.id, null)
          store.toast(`「${ev.name}」已移出地点，Ctrl+Z 可撤销`)
        },
      },
      {
        label: '删除事件',
        danger: true,
        separatorBefore: true,
        onClick: () => {
          store.deleteEvent(ev.id)
          store.toast(`已删除事件「${ev.name}」，Ctrl+Z 可撤销`)
        },
      },
    ],
  }
}

async function addLocAt(clientX: number, clientY: number): Promise<void> {
  const res = await promptLocation()
  if (!res) return
  const pos = toWorld(clientX, clientY)
  if (!pos) return
  const id = store.addLocation({
    mapX: Math.max(0, pos.x - 30),
    mapY: Math.max(0, pos.y - 16),
  })
  store.transact(() => {
    const loc = store.content?.locations.find((l) => l.id === id)
    if (loc) {
      loc.name = res.name
      loc.description = res.description
    }
  })
}

/* ---------------- 底图上传 ---------------- */

function onPickImage(): void {
  fileInput.value?.click()
}

async function onFileChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const img = await processMapFile(file)
    store.setMapImage(img)
    store.toast('底图已更新')
  } catch (err) {
    store.toast(err instanceof Error ? err.message : '读取底图失败')
  }
}

/* ---------------- 拖动 ---------------- */

interface PanState {
  startX: number
  startY: number
  origX: number
  origY: number
  moved: boolean
}
let panState: PanState | null = null

interface LocDrag {
  id: string
  startX: number
  startY: number
  origX: number
  origY: number
  moved: boolean
  txn: boolean
}
let locDrag: LocDrag | null = null

interface ResizeDrag {
  id: string
  startX: number
  startY: number
  origW: number
  origH: number
  moved: boolean
  txn: boolean
}
let resizeDrag: ResizeDrag | null = null

interface ChipDrag {
  id: string
  locationId: string
  startX: number
  startY: number
  moved: boolean
}
let chipDrag: ChipDrag | null = null

function onBackgroundDown(e: PointerEvent): void {
  if (e.button !== 0) return
  const target = e.target as HTMLElement
  if (target.closest('.map-loc, .map-tools, .view-tools')) return
  panState = {
    startX: e.clientX,
    startY: e.clientY,
    origX: panX.value,
    origY: panY.value,
    moved: false,
  }
}

function onLocDown(e: PointerEvent, loc: LocationItem): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'location', id: loc.id })
  locDrag = {
    id: loc.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: loc.map.x,
    origY: loc.map.y,
    moved: false,
    txn: false,
  }
}

function onLocResizeDown(e: PointerEvent, loc: LocationItem): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'location', id: loc.id })
  resizeDrag = {
    id: loc.id,
    startX: e.clientX,
    startY: e.clientY,
    origW: loc.map.width,
    origH: loc.map.height,
    moved: false,
    txn: false,
  }
}

function onChipDown(e: PointerEvent, ev: EventItem, loc: LocationItem): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'event', id: ev.id })
  chipDrag = {
    id: ev.id,
    locationId: loc.id,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
  }
}

function locAtPoint(clientX: number, clientY: number): LocationItem | null {
  const pos = toWorld(clientX, clientY)
  if (!pos) return null
  for (const loc of locations.value) {
    if (pos.x >= loc.map.x && pos.x <= loc.map.x + loc.map.width && pos.y >= loc.map.y && pos.y <= loc.map.y + loc.map.height) {
      return loc
    }
  }
  return null
}

function onPointerMove(e: PointerEvent): void {
  if (panState) {
    const dx = e.clientX - panState.startX
    const dy = e.clientY - panState.startY
    if (!panState.moved && Math.hypot(dx, dy) < 3) return
    panState.moved = true
    panX.value = panState.origX + dx
    panY.value = panState.origY + dy
    return
  }

  if (locDrag) {
    const dx = e.clientX - locDrag.startX
    const dy = e.clientY - locDrag.startY
    if (!locDrag.moved) {
      if (Math.hypot(dx, dy) < 3) return
      locDrag.moved = true
    }
    if (!locDrag.txn) {
      store.beginTxn()
      locDrag.txn = true
    }
    const loc = content.value?.locations.find((l) => l.id === locDrag!.id)
    if (loc) {
      loc.map.x = Math.max(0, locDrag.origX + dx / zoom.value)
      loc.map.y = Math.max(0, locDrag.origY + dy / zoom.value)
    }
    return
  }

  if (resizeDrag) {
    const dx = e.clientX - resizeDrag.startX
    const dy = e.clientY - resizeDrag.startY
    if (!resizeDrag.moved) {
      if (Math.hypot(dx, dy) < 3) return
      resizeDrag.moved = true
    }
    if (!resizeDrag.txn) {
      store.beginTxn()
      resizeDrag.txn = true
    }
    const loc = content.value?.locations.find((l) => l.id === resizeDrag!.id)
    if (loc) {
      const count = eventsByLoc.value.get(loc.id)?.length ?? 0
      const newW = Math.max(LOC_MIN_W, resizeDrag.origW + dx / zoom.value)
      const minH = locationMinHeight(newW, count)
      loc.map.width = newW
      loc.map.height = Math.max(minH, resizeDrag.origH + dy / zoom.value)
    }
    return
  }

  if (chipDrag) {
    const dx = e.clientX - chipDrag.startX
    const dy = e.clientY - chipDrag.startY
    if (!chipDrag.moved && Math.hypot(dx, dy) < 4) return
    chipDrag.moved = true
    evDrag.value = { id: chipDrag.id, dx, dy }
    const target = locAtPoint(e.clientX, e.clientY)
    dropLocId.value = target && target.id !== chipDrag.locationId ? target.id : null
  }
}

function onPointerUp(): void {
  if (panState) {
    if (!panState.moved) store.clearSelection()
    panState = null
  }
  if (locDrag) {
    if (locDrag.txn) store.commitTxn()
    locDrag = null
  }
  if (resizeDrag) {
    if (resizeDrag.txn) store.commitTxn()
    resizeDrag = null
  }
  if (chipDrag) {
    const drag = chipDrag
    chipDrag = null
    evDrag.value = null
    dropLocId.value = null
    if (drag.moved) {
      const ev = content.value?.events.find((x) => x.id === drag.id)
      const target = locAtPoint(lastClientX, lastClientY)
      if (ev && target && target.id !== drag.locationId) {
        store.setEventLocation(ev.id, target.id)
        store.toast(`已把「${ev.name}」归入地点「${target.name}」`)
      }
    }
  }
}

let lastClientX = 0
let lastClientY = 0

onMounted(() => {
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('pointermove', trackPointer)
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  window.removeEventListener('pointermove', trackPointer)
  if (locDrag?.txn) store.commitTxn()
  if (resizeDrag?.txn) store.commitTxn()
  locDrag = null
  resizeDrag = null
  chipDrag = null
  panState = null
})

function trackPointer(e: PointerEvent): void {
  lastClientX = e.clientX
  lastClientY = e.clientY
}
</script>

<template>
  <div
    ref="rootEl"
    class="view map-view"
    @wheel.prevent="onWheel"
    @pointerdown="onBackgroundDown"
    @contextmenu="onCanvasContext"
  >
    <div class="view-grid" :style="{ backgroundSize: `${24 * zoom}px ${24 * zoom}px`, backgroundPosition: `${panX}px ${panY}px` }"></div>

    <img v-if="mapImage" class="map-bg" :src="mapImage.dataUrl" :style="bgStyle" alt="地图底图" draggable="false" />

    <!-- 地点容器 -->
    <div
      v-for="loc in locations"
      :key="loc.id"
      class="map-loc"
      :class="{ selected: isLocSelected(loc.id), 'drop-target': dropLocId === loc.id }"
      :style="locStyle(loc)"
      @pointerdown="onLocDown($event, loc)"
      @contextmenu="onLocContext($event, loc)"
    >
      <div class="map-loc-head">
        <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
          <path
            d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
          <circle cx="12" cy="10" r="2.4" fill="currentColor" />
        </svg>
        <span class="map-loc-name">{{ loc.name }}</span>
        <span class="map-loc-count">{{ eventsByLoc.get(loc.id)?.length ?? 0 }} 个事件</span>
      </div>

      <div
        v-for="(ev, index) in eventsByLoc.get(loc.id) ?? []"
        :key="ev.id"
        class="map-ev"
        :class="{ selected: isEventSelected(ev.id), dragging: evDrag?.id === ev.id }"
        :style="chipStyle(loc, eventsByLoc.get(loc.id) ?? [], index)"
        @pointerdown="onChipDown($event, ev, loc)"
        @contextmenu="onChipContext($event, ev)"
      >
        <span class="map-ev-name">{{ ev.name }}</span>
        <span v-if="timeName(ev.timePointId)" class="map-ev-time">{{ timeName(ev.timePointId) }}</span>
      </div>

      <div class="map-loc-empty" v-if="!(eventsByLoc.get(loc.id)?.length ?? 0)">还没有事件落在这里</div>
      <div class="map-loc-resize" title="拖动调整大小" @pointerdown="onLocResizeDown($event, loc)"></div>
    </div>

    <div v-if="!locations.length && !mapImage" class="view-empty">
      <h3>地图线</h3>
      <p>上传一张底图（可选），然后右键空白处新建地点；给事件设好地点，它会自动落进对应的地点框里。</p>
    </div>

    <div class="map-tools canvas-ui" @pointerdown.stop>
      <button type="button" class="tool-mini" @click="onPickImage">{{ mapImage ? '更换底图' : '上传底图' }}</button>
      <button v-if="mapImage" type="button" class="tool-mini" @click="store.setMapImage(null)">移除底图</button>
      <input ref="fileInput" type="file" accept="image/*" class="hidden-input" @change="onFileChange" />
    </div>

    <div v-if="unplaced > 0" class="map-unplaced">
      还有 {{ unplaced }} 个事件未设地点，在事件属性里选好地点就会出现在这里
    </div>

    <div class="view-tools" @pointerdown.stop>
      <span class="zoom-readout">{{ Math.round(zoom * 100) }}%</span>
      <button type="button" class="tool-mini" title="重置缩放与平移" @click="resetView">重置</button>
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
