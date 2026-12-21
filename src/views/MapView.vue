<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LocationItem } from '../types'
import { clamp } from '../lib/utils'
import { processMapFile } from '../lib/image'
import { promptLocation } from '../lib/dialogs'
import { isMobile } from '../lib/viewport'
import { usePinch } from '../lib/pinch'
import { isTouchInput } from '../lib/touch'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const zoom = ref(1)
const panX = ref(48)
const panY = ref(36)

/* ---------------- 双指捏合缩放 / 平移 ---------------- */
let pinchBase: { zoom: number; panX: number; panY: number } | null = null
const pinch = usePinch(rootEl, {
  onStart: () => {
    pinchBase = { zoom: zoom.value, panX: panX.value, panY: panY.value }
    cancelInteractions()
  },
  onMove: (p) => {
    const base = pinchBase
    const rect = rootEl.value?.getBoundingClientRect()
    if (!base || !rect) return
    const next = clamp(base.zoom * p.scale, 0.3, 2.6)
    const wx = (p.startClientX - rect.left - base.panX) / base.zoom
    const wy = (p.startClientY - rect.top - base.panY) / base.zoom
    panX.value = p.clientX - rect.left - wx * next
    panY.value = p.clientY - rect.top - wy * next
    zoom.value = next
  },
})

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

const hoveredLocId = ref<string | null>(null)

function pinStyle(loc: LocationItem): Record<string, string> {
  return {
    left: `${panX.value + loc.map.x * zoom.value}px`,
    top: `${panY.value + loc.map.y * zoom.value}px`,
  }
}

function eventsAt(loc: LocationItem): EventItem[] {
  return eventsByLoc.value.get(loc.id) ?? []
}

/** 指针靠右时把事件气泡翻到左侧，避免超出画布 */
function popLeft(loc: LocationItem): boolean {
  const screenX = panX.value + loc.map.x * zoom.value
  const width = rootEl.value?.clientWidth ?? 900
  return screenX > width - 270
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
  if (isMobile.value) fitView()
}

/** 把全部地点指针收进当前视口：移动端初次进入 / 重置时自动适配 */
function fitView(): void {
  const root = rootEl.value
  const locs = locations.value
  if (!root || !locs.length) return
  const vw = root.clientWidth
  const vh = root.clientHeight
  if (!vw || !vh) return
  const pinW = 110
  const padX = 56
  const padY = 30
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const l of locs) {
    minX = Math.min(minX, l.map.x)
    maxX = Math.max(maxX, l.map.x + pinW)
    minY = Math.min(minY, l.map.y - 44)
    maxY = Math.max(maxY, l.map.y + 30)
  }
  const bw = Math.max(1, maxX - minX)
  const bh = Math.max(1, maxY - minY)
  const availW = Math.max(80, vw - padX * 2)
  const availH = Math.max(80, vh - 64 - 48 - padY * 2)
  const z = clamp(Math.min(availW / bw, availH / bh), 0.3, 1)
  zoom.value = z
  panX.value = padX + (availW - bw * z) / 2 - minX * z
  panY.value = 64 + padY + (availH - bh * z) / 2 - minY * z
}

function onResize(): void {
  if (isMobile.value) fitView()
}

/* ---------------- 右键菜单 ---------------- */

const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

function onCanvasContext(e: MouseEvent): void {
  const target = e.target as HTMLElement
  if (target.closest('.map-pin-wrap, .map-tools, .view-tools')) return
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
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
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
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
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
    mapX: Math.max(0, pos.x),
    mapY: Math.max(0, pos.y),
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
  touch: boolean
  threshold: number
  selected: boolean
}
let locDrag: LocDrag | null = null

const TOUCH_SLOP = 10

function cancelInteractions(): void {
  if (locDrag) {
    if (locDrag.txn) store.commitTxn()
    locDrag = null
  }
  panState = null
  hoveredLocId.value = null
}

function onBackgroundDown(e: PointerEvent): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  const target = e.target as HTMLElement
  if (target.closest('.map-pin-wrap, .map-tools, .view-tools')) return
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
  if (pinch.locked.value) return
  e.stopPropagation()
  hoveredLocId.value = null
  const touch = e.pointerType === 'touch'
  // 触摸：拖动只移动指针，不弹面板；轻点抬起时才选中并弹出面板
  if (!touch) store.select({ kind: 'location', id: loc.id })
  locDrag = {
    id: loc.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: loc.map.x,
    origY: loc.map.y,
    moved: false,
    txn: false,
    touch,
    threshold: touch ? TOUCH_SLOP : 3,
    selected: !touch,
  }
}

function onPopDown(e: PointerEvent): void {
  e.stopPropagation()
}

function onPointerMove(e: PointerEvent): void {
  if (pinch.locked.value) return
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
      if (Math.hypot(dx, dy) < locDrag.threshold) return
      locDrag.moved = true
      if (!locDrag.selected) {
        locDrag.selected = true
        store.select({ kind: 'location', id: locDrag.id }, { openInspector: false })
      }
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
}

function onPointerUp(): void {
  if (pinch.locked.value) return
  if (panState) {
    if (!panState.moved) store.clearSelection()
    panState = null
  }
  if (locDrag) {
    const d = locDrag
    if (d.txn) store.commitTxn()
    locDrag = null
    // 触摸轻点指针：抬起才选中弹面板；拖过则不弹
    if (!d.moved && d.touch) store.select({ kind: 'location', id: d.id })
  }
}

onMounted(() => {
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('resize', onResize)
  if (isMobile.value) {
    // 等布局完成后再量取视口尺寸
    requestAnimationFrame(() => fitView())
  }
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  window.removeEventListener('resize', onResize)
  if (locDrag?.txn) store.commitTxn()
  locDrag = null
  panState = null
})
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

    <!-- 地点指针 -->
    <div
      v-for="loc in locations"
      :key="loc.id"
      class="map-pin-wrap"
      :class="{ selected: isLocSelected(loc.id), open: hoveredLocId === loc.id }"
      :style="pinStyle(loc)"
      @pointerenter="hoveredLocId = loc.id"
      @pointerleave="hoveredLocId = null"
      @pointerdown="onLocDown($event, loc)"
      @contextmenu="onLocContext($event, loc)"
    >
      <div class="map-pin" :style="{ color: loc.color }">
        <svg viewBox="0 0 32 42" width="30" height="40" aria-hidden="true">
          <path
            d="M16 3.2C9.7 3.2 4.6 8.3 4.6 14.6 4.6 23.4 16 38.4 16 38.4s11.4-15 11.4-23.8C27.4 8.3 22.3 3.2 16 3.2Z"
            fill="currentColor"
            fill-opacity="0.16"
            stroke="currentColor"
            stroke-width="2.6"
            stroke-linejoin="round"
          />
          <circle cx="16" cy="14.6" r="4.4" fill="currentColor" />
        </svg>
      </div>
      <div class="map-pin-name">{{ loc.name }}</div>

      <div
        v-if="hoveredLocId === loc.id"
        class="map-pin-pop"
        :class="{ left: popLeft(loc) }"
        @pointerdown="onPopDown"
        @contextmenu.stop.prevent
      >
        <div class="map-pop-head">
          <span class="map-pop-name">{{ loc.name }}</span>
          <span class="map-pop-count">{{ eventsAt(loc).length }} 个事件</span>
        </div>
        <div v-if="!eventsAt(loc).length" class="map-pop-empty">还没有事件落在这里</div>
        <button
          v-for="ev in eventsAt(loc)"
          :key="ev.id"
          type="button"
          class="map-pop-ev"
          :class="{ selected: isEventSelected(ev.id) }"
          @click.stop="store.select({ kind: 'event', id: ev.id })"
          @contextmenu.stop.prevent="onChipContext($event, ev)"
        >
          <span class="map-ev-name">{{ ev.name }}</span>
          <span v-if="timeName(ev.timePointId)" class="map-ev-time">{{ timeName(ev.timePointId) }}</span>
        </button>
      </div>
    </div>

    <div v-if="!locations.length && !mapImage" class="view-empty">
      <h3>地图线</h3>
      <p>上传一张底图（可选），然后右键空白处新建地点；给事件设好地点，它就会收进对应的地点指针里，鼠标移上去展开。</p>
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
