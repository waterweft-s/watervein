<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LocationItem, Participant, PersonItem, Selection } from '../types'
import { clamp, initialOf } from '../lib/utils'
import { EVENT_MIN_W, eventMinHeight } from '../lib/geometry'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)

const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)

const content = computed(() => store.content)
const events = computed(() => content.value?.events ?? [])
const standalonePersons = computed(() => (content.value?.persons ?? []).filter((p) => p.eventLine))
const standaloneLocations = computed(() => (content.value?.locations ?? []).filter((l) => l.eventLine))

const worldStyle = computed(() => ({
  transform: `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})`,
}))

const gridStyle = computed(() => ({
  backgroundSize: `${24 * zoom.value}px ${24 * zoom.value}px`,
  backgroundPosition: `${panX.value}px ${panY.value}px`,
}))

function personById(id: string): PersonItem | undefined {
  return content.value?.persons.find((p) => p.id === id)
}

function locationOf(ev: EventItem): LocationItem | undefined {
  return ev.locationId ? content.value?.locations.find((l) => l.id === ev.locationId) : undefined
}

function timeName(id: string | null): string {
  if (!id) return ''
  return store.resolvedTimePoints.find((t) => t.id === id)?.name ?? ''
}

function isSel(kind: 'event' | 'person' | 'location', id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === kind && s.id === id)
}

function isPartSel(eventId: string, pid: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'participant' && s.eventId === eventId && s.id === pid)
}

function eventStyle(ev: EventItem): Record<string, string> {
  return {
    left: `${ev.eventLine.x}px`,
    top: `${ev.eventLine.y}px`,
    width: `${ev.eventLine.width}px`,
    height: `${ev.eventLine.height}px`,
  }
}

function pointStyle(pos: { x: number; y: number }): Record<string, string> {
  return { left: `${pos.x}px`, top: `${pos.y}px` }
}

/* ---------------- 右键菜单 ---------------- */

interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}
const menu = ref<MenuState | null>(null)

function toWorld(clientX: number, clientY: number): { x: number; y: number } | null {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return null
  return {
    x: (clientX - rect.left - panX.value) / zoom.value,
    y: (clientY - rect.top - panY.value) / zoom.value,
  }
}

function onCanvasContext(e: MouseEvent): void {
  e.preventDefault()
  const pos = toWorld(e.clientX, e.clientY)
  if (!pos) return
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [
      { label: '新建事件', onClick: () => store.addEvent({ x: pos.x, y: pos.y }) },
      { label: '新建人物', onClick: () => store.addPerson({ x: pos.x, y: pos.y }) },
      { label: '新建地点', onClick: () => store.addLocation({ x: pos.x, y: pos.y }) },
    ],
  }
}

function onElementContext(e: MouseEvent, kind: 'event' | 'person' | 'location', id: string): void {
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind, id } as Selection)
  const labels = { event: '删除事件', person: '删除人物', location: '删除地点' }
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [{ label: labels[kind], danger: true, onClick: () => store.deleteSelected() }],
  }
}

/* ---------------- 滚轮缩放 / 空白平移 ---------------- */

function onWheel(e: WheelEvent): void {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return
  const mx = e.clientX - rect.left
  const my = e.clientY - rect.top
  const old = zoom.value
  const next = clamp(old * Math.exp(-e.deltaY * 0.0012), 0.3, 2.4)
  if (next === old) return
  panX.value = mx - (mx - panX.value) * (next / old)
  panY.value = my - (my - panY.value) * (next / old)
  zoom.value = next
}

function resetView(): void {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

interface PanState {
  startX: number
  startY: number
  origX: number
  origY: number
  moved: boolean
}
let panState: PanState | null = null

function onBackgroundDown(e: PointerEvent): void {
  if (e.button !== 0) return
  if ((e.target as HTMLElement).closest('.canvas-ui')) return
  panState = {
    startX: e.clientX,
    startY: e.clientY,
    origX: panX.value,
    origY: panY.value,
    moved: false,
  }
}
interface BaseDrag {
  startX: number
  startY: number
  moved: boolean
  txnStarted: boolean
}
interface MoveDrag extends BaseDrag {
  mode: 'move'
  kind: 'event' | 'person' | 'location'
  id: string
  origX: number
  origY: number
}
interface ResizeDrag extends BaseDrag {
  mode: 'resize'
  kind: 'event'
  id: string
  origW: number
  origH: number
}
type ElemDrag = MoveDrag | ResizeDrag
let elemDrag: ElemDrag | null = null

function onEventDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'event', id: ev.id })
  elemDrag = {
    mode: 'move',
    kind: 'event',
    id: ev.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: ev.eventLine.x,
    origY: ev.eventLine.y,
    moved: false,
    txnStarted: false,
  }
}

function onResizeDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'event', id: ev.id })
  elemDrag = {
    mode: 'resize',
    kind: 'event',
    id: ev.id,
    startX: e.clientX,
    startY: e.clientY,
    origW: ev.eventLine.width,
    origH: ev.eventLine.height,
    moved: false,
    txnStarted: false,
  }
}

function onPersonDown(e: PointerEvent, person: PersonItem): void {
  if (e.button !== 0 || !person.eventLine) return
  e.stopPropagation()
  store.select({ kind: 'person', id: person.id })
  elemDrag = {
    mode: 'move',
    kind: 'person',
    id: person.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: person.eventLine.x,
    origY: person.eventLine.y,
    moved: false,
    txnStarted: false,
  }
}

function onLocationDown(e: PointerEvent, loc: LocationItem): void {
  if (e.button !== 0 || !loc.eventLine) return
  e.stopPropagation()
  store.select({ kind: 'location', id: loc.id })
  elemDrag = {
    mode: 'move',
    kind: 'location',
    id: loc.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: loc.eventLine.x,
    origY: loc.eventLine.y,
    moved: false,
    txnStarted: false,
  }
}

function onParticipantDown(e: PointerEvent, ev: EventItem, pt: Participant): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'participant', eventId: ev.id, id: pt.id })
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
  const drag = elemDrag
  if (!drag) return
  const dx = e.clientX - drag.startX
  const dy = e.clientY - drag.startY
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 3) return
    drag.moved = true
  }
  if (!drag.txnStarted) {
    store.beginTxn()
    drag.txnStarted = true
  }
  const z = zoom.value
  if (drag.mode === 'move') {
    if (drag.kind === 'event') {
      const ev = content.value?.events.find((x) => x.id === drag.id)
      if (ev) {
        ev.eventLine.x = drag.origX + dx / z
        ev.eventLine.y = drag.origY + dy / z
      }
    } else if (drag.kind === 'person') {
      const p = content.value?.persons.find((x) => x.id === drag.id)
      if (p?.eventLine) {
        p.eventLine.x = drag.origX + dx / z
        p.eventLine.y = drag.origY + dy / z
      }
    } else {
      const l = content.value?.locations.find((x) => x.id === drag.id)
      if (l?.eventLine) {
        l.eventLine.x = drag.origX + dx / z
        l.eventLine.y = drag.origY + dy / z
      }
    }
  } else {
    const ev = content.value?.events.find((x) => x.id === drag.id)
    if (ev) {
      const newW = Math.max(EVENT_MIN_W, drag.origW + dx / z)
      const minH = eventMinHeight(newW, ev.participants.length, Boolean(ev.locationId))
      ev.eventLine.width = newW
      ev.eventLine.height = Math.max(minH, drag.origH + dy / z)
    }
  }
}

function onPointerUp(): void {
  if (panState) {
    if (!panState.moved) store.clearSelection()
    panState = null
  }
  if (elemDrag) {
    if (elemDrag.txnStarted) store.commitTxn()
    elemDrag = null
  }
}

/* ---------------- 从侧边栏拖人物进画布 / 进事件 ---------------- */

const dragOverEventId = ref<string | null>(null)

function parsePersonDrag(e: DragEvent): string | null {
  try {
    const raw = e.dataTransfer?.getData('application/x-watervein')
    if (!raw) return null
    const data = JSON.parse(raw)
    return data && data.kind === 'person' && typeof data.id === 'string' ? data.id : null
  } catch {
    return null
  }
}

function onCanvasDragOver(e: DragEvent): void {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
}

function onCanvasDrop(e: DragEvent): void {
  dragOverEventId.value = null
  const pid = parsePersonDrag(e)
  if (!pid) return
  e.preventDefault()
  const pos = toWorld(e.clientX, e.clientY)
  if (!pos) return
  store.placeOrMovePerson(pid, pos.x - 44, pos.y - 34)
}

function onEventDragOver(e: DragEvent, ev: EventItem): void {
  e.preventDefault()
  e.stopPropagation()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  dragOverEventId.value = ev.id
}

function onEventDragLeave(e: DragEvent, ev: EventItem): void {
  const current = e.currentTarget as HTMLElement | null
  const related = e.relatedTarget as Node | null
  if (current && related && current.contains(related)) return
  if (dragOverEventId.value === ev.id) dragOverEventId.value = null
}

function onEventDrop(e: DragEvent, ev: EventItem): void {
  e.preventDefault()
  e.stopPropagation()
  dragOverEventId.value = null
  const pid = parsePersonDrag(e)
  if (!pid) return
  const person = personById(pid)
  if (!person) return
  const existed = ev.participants.some((p) => p.personId === pid)
  if (person.eventLine) {
    store.absorbStandalonePerson(ev.id, pid)
    if (existed) store.toast('这个人物已在该事件中，已收起独立人物块')
  } else if (!store.addParticipant(ev.id, pid)) {
    store.toast('这个人物已经在该事件中了')
  }
}

onMounted(() => {
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  if (elemDrag?.txnStarted) store.commitTxn()
  elemDrag = null
  panState = null
})
</script>

<template>
  <div
    ref="rootEl"
    class="view canvas-view"
    @wheel.prevent="onWheel"
    @contextmenu="onCanvasContext"
    @pointerdown="onBackgroundDown"
    @dragover="onCanvasDragOver"
    @drop="onCanvasDrop"
  >
    <div class="view-grid" :style="gridStyle"></div>

    <div class="world" :style="worldStyle">
      <!-- 独立地点 -->
      <div
        v-for="loc in standaloneLocations"
        :key="loc.id"
        class="canvas-location"
        :class="{ selected: isSel('location', loc.id) }"
        :style="pointStyle(loc.eventLine!)"
        @pointerdown="onLocationDown($event, loc)"
        @contextmenu="onElementContext($event, 'location', loc.id)"
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
          />
          <circle cx="12" cy="10" r="2.4" fill="currentColor" />
        </svg>
        <span class="loc-chip-name">{{ loc.name }}</span>
      </div>

      <!-- 独立人物 -->
      <div
        v-for="person in standalonePersons"
        :key="person.id"
        class="canvas-person"
        :class="{ selected: isSel('person', person.id) }"
        :style="pointStyle(person.eventLine!)"
        @pointerdown="onPersonDown($event, person)"
        @contextmenu="onElementContext($event, 'person', person.id)"
      >
        <span class="person-avatar" :style="{ background: person.color }">{{ initialOf(person.name) }}</span>
        <span class="person-name">{{ person.name }}</span>
      </div>

      <!-- 事件容器 -->
      <div
        v-for="ev in events"
        :key="ev.id"
        class="canvas-event"
        :class="{ selected: isSel('event', ev.id), 'drop-target': dragOverEventId === ev.id }"
        :style="eventStyle(ev)"
        @pointerdown="onEventDown($event, ev)"
        @contextmenu="onElementContext($event, 'event', ev.id)"
        @dragover="onEventDragOver($event, ev)"
        @dragleave="onEventDragLeave($event, ev)"
        @drop="onEventDrop($event, ev)"
      >
        <div class="ev-card">
          <div class="ev-head">
            <span class="ev-title">{{ ev.name }}</span>
            <span v-if="timeName(ev.timePointId)" class="ev-tag ev-tag-time">{{ timeName(ev.timePointId) }}</span>
            <span v-if="locationOf(ev)" class="ev-tag ev-tag-loc">{{ locationOf(ev)!.name }}</span>
          </div>
          <div class="ev-chips">
            <div
              v-for="pt in ev.participants"
              :key="pt.id"
              class="ev-chip"
              :class="{ selected: isPartSel(ev.id, pt.id) }"
              :title="personById(pt.personId)?.name ?? '未知人物'"
              @pointerdown="onParticipantDown($event, ev, pt)"
            >
              <span
                class="ev-chip-avatar"
                :style="{ background: personById(pt.personId)?.color ?? '#3f7f9e' }"
              >
                {{ initialOf(personById(pt.personId)?.name ?? '') }}
              </span>
              <span class="ev-chip-name">{{ personById(pt.personId)?.name ?? '未知' }}</span>
            </div>
            <div v-if="!ev.participants.length" class="ev-drop-hint">把人物拖进来</div>
          </div>
        </div>
        <div class="ev-resize" title="拖动调整大小" @pointerdown="onResizeDown($event, ev)"></div>
      </div>
    </div>

    <div v-if="!events.length && !standalonePersons.length && !standaloneLocations.length" class="view-empty canvas-ui">
      <h3>事件线</h3>
      <p>右键空白处新建事件、人物或地点；把左侧人物拖到事件里，事件会膨胀把人物包住。</p>
    </div>

    <div class="view-tools canvas-ui" @pointerdown.stop>
      <span class="zoom-readout">{{ Math.round(zoom * 100) }}%</span>
      <button type="button" class="tool-mini" title="重置缩放与平移" @click="resetView">重置视图</button>
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
