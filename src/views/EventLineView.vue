<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LocationItem, Participant, PersonItem, Selection } from '../types'
import { clamp, initialOf, rgba } from '../lib/utils'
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

function isSel(kind: 'event' | 'person' | 'location' | 'link', id: string): boolean {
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
    '--ev-color': ev.color,
    '--ev-color-soft': rgba(ev.color, 0.16),
  }
}

function pointStyle(pos: { x: number; y: number }): Record<string, string> {
  return { left: `${pos.x}px`, top: `${pos.y}px` }
}

/* ---------------- 因果连线（接出点 → 接入点） ---------------- */

type PortSide = 'in' | 'out'

interface Pt {
  x: number
  y: number
}

function portPos(ev: EventItem, side: PortSide): Pt {
  return {
    x: side === 'in' ? ev.eventLine.x : ev.eventLine.x + ev.eventLine.width,
    y: ev.eventLine.y + ev.eventLine.height / 2,
  }
}

function bezierPath(a: Pt, b: Pt): string {
  const bend = Math.max(42, Math.min(190, Math.abs(b.x - a.x) * 0.5 + Math.abs(b.y - a.y) * 0.16))
  const c1x = a.x + (b.x >= a.x ? bend : bend * 0.75)
  const c2x = b.x - (b.x >= a.x ? bend : bend * 0.75)
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${c1x.toFixed(1)} ${a.y.toFixed(1)}, ${c2x.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
}

interface LinkView {
  id: string
  d: string
  color: string
  markerId: string
}

interface LinkMarker {
  id: string
  color: string
}

/** 生成连线路径、颜色（取自接出事件）以及每种颜色对应的箭头 marker */
const linkGraphics = computed<{ views: LinkView[]; markers: LinkMarker[] }>(() => {
  const c = content.value
  if (!c) return { views: [], markers: [] }
  const byId = new Map(c.events.map((e) => [e.id, e]))
  const markerByColor = new Map<string, string>()
  const markers: LinkMarker[] = []
  const markerFor = (color: string): string => {
    const found = markerByColor.get(color)
    if (found) return found
    const id = `wv-arrow-${markers.length}`
    markerByColor.set(color, id)
    markers.push({ id, color })
    return id
  }
  const views: LinkView[] = []
  for (const link of c.links ?? []) {
    const from = byId.get(link.from)
    const to = byId.get(link.to)
    if (!from || !to) continue
    views.push({
      id: link.id,
      d: bezierPath(portPos(from, 'out'), portPos(to, 'in')),
      color: from.color,
      markerId: markerFor(from.color),
    })
  }
  return { views, markers }
})

interface LinkDragState {
  eventId: string
  side: PortSide
  sx: number
  sy: number
  x: number
  y: number
  targetId: string | null
}

const linkDrag = ref<LinkDragState | null>(null)

const tempLinkPath = computed(() => {
  const d = linkDrag.value
  if (!d) return ''
  const cursor: Pt = { x: d.x, y: d.y }
  const port: Pt = { x: d.sx, y: d.sy }
  return d.side === 'out' ? bezierPath(port, cursor) : bezierPath(cursor, port)
})

const targetNeedSide = computed<PortSide | null>(() => {
  const d = linkDrag.value
  if (!d) return null
  return d.side === 'out' ? 'in' : 'out'
})

function eventAtWorld(x: number, y: number, excludeId: string): EventItem | null {
  const list = content.value?.events ?? []
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const e = list[i]
    if (e.id === excludeId) continue
    const r = e.eventLine
    if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) return e
  }
  return null
}

function onPortDown(e: PointerEvent, ev: EventItem, side: PortSide): void {
  if (e.button !== 0) return
  e.stopPropagation()
  e.preventDefault()
  const p = portPos(ev, side)
  linkDrag.value = {
    eventId: ev.id,
    side,
    sx: p.x,
    sy: p.y,
    x: p.x,
    y: p.y,
    targetId: null,
  }
}

function onLinkDown(e: PointerEvent, linkId: string): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'link', id: linkId })
}

function onLinkContext(e: MouseEvent, linkId: string): void {
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind: 'link', id: linkId })
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [{ label: '删除因果连线', danger: true, onClick: () => store.deleteLink(linkId) }],
  }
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

function onParticipantDown(e: PointerEvent, ev: EventItem, pt: Participant): void {
  if (e.button !== 0) return
  e.stopPropagation()
  store.select({ kind: 'participant', eventId: ev.id, id: pt.id })
}

function onPointerMove(e: PointerEvent): void {
  if (linkDrag.value) {
    const pos = toWorld(e.clientX, e.clientY)
    if (!pos) return
    const st = linkDrag.value
    st.x = pos.x
    st.y = pos.y
    const hit = eventAtWorld(pos.x, pos.y, st.eventId)
    st.targetId = hit ? hit.id : null
    return
  }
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
  if (linkDrag.value) {
    const st = linkDrag.value
    linkDrag.value = null
    if (st.targetId) {
      const fromId = st.side === 'out' ? st.eventId : st.targetId
      const toId = st.side === 'out' ? st.targetId : st.eventId
      if (store.addEventLink(fromId, toId)) store.toast('已连接因果线')
      else store.toast('这两个事件之间已经有同向的因果线了')
    }
    return
  }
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
  linkDrag.value = null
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
      <!-- 因果连线层（位于事件下方） -->
      <svg class="ev-link-layer" width="1" height="1" aria-hidden="true">
        <defs>
          <marker
            v-for="m in linkGraphics.markers"
            :key="m.id"
            :id="m.id"
            viewBox="0 0 10 10"
            refX="8.6"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path :fill="m.color" d="M0,0 L10,5 L0,10 z" />
          </marker>
          <marker id="wv-arrow-temp" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" />
          </marker>
        </defs>
        <g v-for="lk in linkGraphics.views" :key="lk.id">
          <path
            class="ev-link-hit"
            :d="lk.d"
            @pointerdown="onLinkDown($event, lk.id)"
            @contextmenu="onLinkContext($event, lk.id)"
          />
          <path
            class="ev-link"
            :class="{ selected: isSel('link', lk.id) }"
            :d="lk.d"
            :style="{ stroke: lk.color }"
            :marker-end="`url(#${lk.markerId})`"
          />
        </g>
      </svg>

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
        <span class="person-avatar" :style="{ background: person.color }">
          <img v-if="person.avatar" :src="person.avatar" alt="" draggable="false" />
          <template v-else>{{ initialOf(person.name) }}</template>
        </span>
        <span class="person-name">{{ person.name }}</span>
      </div>

      <!-- 事件容器 -->
      <div
        v-for="ev in events"
        :key="ev.id"
        class="canvas-event"
        :class="{
          selected: isSel('event', ev.id),
          'drop-target': dragOverEventId === ev.id,
          'has-bg': Boolean(ev.bgImage),
          'link-target': linkDrag?.targetId === ev.id,
        }"
        :style="eventStyle(ev)"
        :data-event-id="ev.id"
        @pointerdown="onEventDown($event, ev)"
        @contextmenu="onElementContext($event, 'event', ev.id)"
        @dragover="onEventDragOver($event, ev)"
        @dragleave="onEventDragLeave($event, ev)"
        @drop="onEventDrop($event, ev)"
      >
        <div v-if="ev.bgImage" class="ev-bg" :style="{ backgroundImage: `url(${ev.bgImage})` }"></div>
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
                <img
                  v-if="personById(pt.personId)?.avatar"
                  :src="personById(pt.personId)!.avatar!"
                  alt=""
                  draggable="false"
                />
                <template v-else>{{ initialOf(personById(pt.personId)?.name ?? '') }}</template>
              </span>
              <span class="ev-chip-name">{{ personById(pt.personId)?.name ?? '未知' }}</span>
            </div>
            <div v-if="!ev.participants.length" class="ev-drop-hint">把人物拖进来</div>
          </div>
        </div>
        <div
          class="ev-port ev-port-in"
          :class="{ active: linkDrag?.eventId === ev.id && linkDrag?.side === 'in', hover: linkDrag?.targetId === ev.id && targetNeedSide === 'in' }"
          title="接入点：可接入多个事件的接出点"
          @pointerdown="onPortDown($event, ev, 'in')"
        ></div>
        <div
          class="ev-port ev-port-out"
          :class="{ active: linkDrag?.eventId === ev.id && linkDrag?.side === 'out', hover: linkDrag?.targetId === ev.id && targetNeedSide === 'out' }"
          title="接出点：拖到另一个事件的接入点，表示因果关系"
          @pointerdown="onPortDown($event, ev, 'out')"
        ></div>
        <div class="ev-resize" title="拖动调整大小" @pointerdown="onResizeDown($event, ev)"></div>
      </div>

      <!-- 正在拖出的连线 -->
      <svg v-if="linkDrag" class="ev-link-temp" width="1" height="1" aria-hidden="true">
        <path :d="tempLinkPath" class="ev-link-temp-path" marker-end="url(#wv-arrow-temp)" />
      </svg>
    </div>

    <div v-if="!events.length && !standalonePersons.length" class="view-empty canvas-ui">
      <h3>事件线</h3>
      <p>右键空白处新建事件或人物；把左侧人物拖到事件里，事件会膨胀把人物包住；拖事件两侧的圆点可连接因果线；选中元素后 Ctrl+C 复制、Ctrl+V 粘贴。</p>
    </div>

    <div class="view-tools canvas-ui" @pointerdown.stop>
      <span class="zoom-readout">{{ Math.round(zoom * 100) }}%</span>
      <button type="button" class="tool-mini" title="重置缩放与平移" @click="resetView">重置视图</button>
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
