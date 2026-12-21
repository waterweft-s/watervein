<script setup lang="ts">
import { computed, nextTick, onActivated, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, LocationItem, Participant, PersonBlock, PersonItem, Selection } from '../types'
import { clamp, initialOf, rgba } from '../lib/utils'
import { EVENT_MIN_W, eventMinHeight } from '../lib/geometry'
import { PERSON_BLOCK_H, PERSON_BLOCK_W } from '../lib/placement'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'
import { usePinch } from '../lib/pinch'
import { isTouchInput, markLongPress } from '../lib/touch'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)

const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)

/* ---------------- 双指捏合缩放 / 平移 ---------------- */

let pinchBase: { zoom: number; panX: number; panY: number } | null = null
const pinch = usePinch(rootEl, {
  onStart: () => {
    pinchBase = { zoom: zoom.value, panX: panX.value, panY: panY.value }
    cancelAllInteractions()
  },
  onMove: (p) => {
    const base = pinchBase
    const rect = rootEl.value?.getBoundingClientRect()
    if (!base || !rect) return
    const next = clamp(base.zoom * p.scale, 0.3, 2.4)
    const wx = (p.startClientX - rect.left - base.panX) / base.zoom
    const wy = (p.startClientY - rect.top - base.panY) / base.zoom
    panX.value = p.clientX - rect.left - wx * next
    panY.value = p.clientY - rect.top - wy * next
    zoom.value = next
  },
})

const content = computed(() => store.content)
const events = computed(() => content.value?.events ?? [])

interface BlockView {
  block: PersonBlock
  person: PersonItem
}
const blockViews = computed<BlockView[]>(() => {
  const c = content.value
  if (!c) return []
  const map = new Map(c.persons.map((p) => [p.id, p]))
  const out: BlockView[] = []
  for (const block of c.blocks ?? []) {
    const person = map.get(block.personId)
    if (person) out.push({ block, person })
  }
  return out
})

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

function isSel(kind: 'event' | 'person' | 'block' | 'location' | 'link', id: string): boolean {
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
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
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

function onElementContext(e: MouseEvent, kind: 'event' | 'location', id: string): void {
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind, id } as Selection)
  const labels = { event: '删除事件', location: '删除地点' }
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
  if (pinch.locked.value) return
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
  kind: 'event' | 'location'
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

/* ---- 触摸：轻点选中弹面板 / 长按后拖动 / 拖手柄改大小（后两者不弹面板） ---- */

const TOUCH_SLOP = 10
const LONG_PRESS_MS = 300
const armedEventId = ref<string | null>(null)

interface EventPress {
  id: string
  pointerId: number
  startX: number
  startY: number
  timer: ReturnType<typeof setTimeout> | null
  armed: boolean
}
let eventPress: EventPress | null = null

function clearEventPress(): void {
  if (eventPress?.timer) clearTimeout(eventPress.timer)
  eventPress = null
  armedEventId.value = null
}

/** 双指手势开始时，收掉正在进行的所有单指交互 */
function cancelAllInteractions(): void {
  clearEventPress()
  if (elemDrag) {
    if (elemDrag.txnStarted) store.commitTxn()
    elemDrag = null
  }
  panState = null
  linkDrag.value = null
  ptDrag.value = null
  blockDrag.value = null
  dragOverEventId.value = null
}

function onEventDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  if (e.pointerType !== 'touch') {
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
    return
  }
  // 触摸：不立即选中，等抬起判断轻点；按住超过 300ms 才进入移动
  clearEventPress()
  const press: EventPress = {
    id: ev.id,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    timer: null,
    armed: false,
  }
  press.timer = setTimeout(() => {
    if (eventPress !== press) return
    press.timer = null
    markLongPress()
    const cur = content.value?.events.find((x) => x.id === press.id)
    if (!cur) return
    press.armed = true
    armedEventId.value = cur.id
    store.select({ kind: 'event', id: cur.id }, { openInspector: false })
    elemDrag = {
      mode: 'move',
      kind: 'event',
      id: cur.id,
      startX: press.startX,
      startY: press.startY,
      origX: cur.eventLine.x,
      origY: cur.eventLine.y,
      moved: false,
      txnStarted: false,
    }
    try {
      navigator.vibrate?.(8)
    } catch {
      /* ignore */
    }
  }, LONG_PRESS_MS)
  eventPress = press
}

function onResizeDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  // 拖手柄改大小优先于打开面板：触摸时只高亮选中，不弹面板
  store.select({ kind: 'event', id: ev.id }, { openInspector: e.pointerType !== 'touch' })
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

interface BlockDragState {
  id: string
  personId: string
  startX: number
  startY: number
  origX: number
  origY: number
  dx: number
  dy: number
  moved: boolean
  targetEventId: string | null
  touch: boolean
  threshold: number
  selected: boolean
}
const blockDrag = ref<BlockDragState | null>(null)

function blockStyle(block: PersonBlock): Record<string, string> {
  const d = blockDrag.value
  if (d && d.id === block.id) {
    return { left: `${block.x + d.dx}px`, top: `${block.y + d.dy}px` }
  }
  return { left: `${block.x}px`, top: `${block.y}px` }
}

function onBlockDown(e: PointerEvent, block: PersonBlock): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  if (!touch) store.select({ kind: 'block', id: block.id })
  blockDrag.value = {
    id: block.id,
    personId: block.personId,
    startX: e.clientX,
    startY: e.clientY,
    origX: block.x,
    origY: block.y,
    dx: 0,
    dy: 0,
    moved: false,
    targetEventId: null,
    touch,
    threshold: touch ? TOUCH_SLOP : 3,
    selected: !touch,
  }
}

function onBlockContext(e: MouseEvent, block: PersonBlock): void {
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind: 'block', id: block.id })
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [{ label: '删除人物副本', danger: true, onClick: () => store.removeBlock(block.id) }],
  }
}

interface PtDragState {
  eventId: string
  ptId: string
  personId: string
  startX: number
  startY: number
  origDx: number
  origDy: number
  dx: number
  dy: number
  moved: boolean
  outside: boolean
  targetEventId: string | null
  clientX: number
  clientY: number
  worldX: number
  worldY: number
  touch: boolean
  threshold: number
  selected: boolean
}
const ptDrag = ref<PtDragState | null>(null)

function onParticipantDown(e: PointerEvent, ev: EventItem, pt: Participant): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  if (!touch) store.select({ kind: 'participant', eventId: ev.id, id: pt.id })
  const pos = toWorld(e.clientX, e.clientY)
  ptDrag.value = {
    eventId: ev.id,
    ptId: pt.id,
    personId: pt.personId,
    startX: e.clientX,
    startY: e.clientY,
    origDx: pt.dx,
    origDy: pt.dy,
    dx: pt.dx,
    dy: pt.dy,
    moved: false,
    outside: false,
    targetEventId: null,
    clientX: e.clientX,
    clientY: e.clientY,
    worldX: pos?.x ?? 0,
    worldY: pos?.y ?? 0,
    touch,
    threshold: touch ? TOUCH_SLOP : 3,
    selected: !touch,
  }
}

const CHIP_W = 58
const CHIP_H = 64

function chipStyle(pt: Participant): Record<string, string> {
  const pd = ptDrag.value
  const live = Boolean(pd && pd.ptId === pt.id && pd.moved)
  const dx = live ? pd!.dx : pt.dx
  const dy = live ? pd!.dy : pt.dy
  const style: Record<string, string> = {}
  if (dx || dy) style.transform = `translate(${dx}px, ${dy}px)`
  if (live && pd!.outside) style.opacity = '0.25'
  return style
}

const ptGhost = computed<{ person: PersonItem; left: number; top: number } | null>(() => {
  const pd = ptDrag.value
  if (!pd || !pd.moved || !pd.outside) return null
  const person = personById(pd.personId)
  if (!person) return null
  return { person, left: pd.worldX - CHIP_W / 2, top: pd.worldY - CHIP_H / 2 }
})

function eventScreenRect(
  ev: EventItem,
): { left: number; top: number; right: number; bottom: number } | null {
  const root = rootEl.value?.getBoundingClientRect()
  if (!root) return null
  const z = zoom.value
  const left = root.left + panX.value + ev.eventLine.x * z
  const top = root.top + panY.value + ev.eventLine.y * z
  return {
    left,
    top,
    right: left + ev.eventLine.width * z,
    bottom: top + ev.eventLine.height * z,
  }
}

function onPointerMove(e: PointerEvent): void {
  if (pinch.locked.value) return
  if (eventPress && !eventPress.armed) {
    if (eventPress.pointerId === e.pointerId) {
      const moved = Math.hypot(e.clientX - eventPress.startX, e.clientY - eventPress.startY)
      if (moved > TOUCH_SLOP) clearEventPress()
      else return
    } else {
      return
    }
  }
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
  const pd = ptDrag.value
  if (pd) {
    const dx = e.clientX - pd.startX
    const dy = e.clientY - pd.startY
    if (!pd.moved) {
      if (Math.hypot(dx, dy) < pd.threshold) return
      pd.moved = true
      if (!pd.selected) {
        pd.selected = true
        store.select({ kind: 'participant', eventId: pd.eventId, id: pd.ptId }, { openInspector: false })
      }
    }
    const pos = toWorld(e.clientX, e.clientY)
    if (pos) {
      pd.worldX = pos.x
      pd.worldY = pos.y
    }
    pd.clientX = e.clientX
    pd.clientY = e.clientY
    pd.dx = pd.origDx + dx / zoom.value
    pd.dy = pd.origDy + dy / zoom.value
    const ev = content.value?.events.find((x) => x.id === pd.eventId)
    if (ev) {
      const r = eventScreenRect(ev)
      pd.outside = Boolean(
        r && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom),
      )
    }
    if (pd.outside) {
      const hit = eventAtWorld(pd.worldX, pd.worldY, pd.eventId)
      pd.targetEventId = hit ? hit.id : null
    } else {
      pd.targetEventId = null
    }
    return
  }
  const bd = blockDrag.value
  if (bd) {
    const dx = e.clientX - bd.startX
    const dy = e.clientY - bd.startY
    if (!bd.moved) {
      if (Math.hypot(dx, dy) < bd.threshold) return
      bd.moved = true
      if (!bd.selected) {
        bd.selected = true
        store.select({ kind: 'block', id: bd.id }, { openInspector: false })
      }
    }
    bd.dx = dx / zoom.value
    bd.dy = dy / zoom.value
    const cx = bd.origX + bd.dx + PERSON_BLOCK_W / 2
    const cy = bd.origY + bd.dy + PERSON_BLOCK_H / 2
    const hit = eventAtWorld(cx, cy, '')
    bd.targetEventId = hit ? hit.id : null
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

function onPointerUp(e?: PointerEvent): void {
  if (pinch.locked.value) return
  if (eventPress) {
    const press = eventPress
    const samePointer = !e || e.pointerId === press.pointerId
    if (!press.armed) {
      clearEventPress()
      if (samePointer) store.select({ kind: 'event', id: press.id })
      return
    }
    if (samePointer) clearEventPress()
  }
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
  const pd = ptDrag.value
  if (pd) {
    ptDrag.value = null
    if (!pd.moved) {
      // 触摸轻点人物副本：抬起时才选中并弹出面板
      if (pd.touch) store.select({ kind: 'participant', eventId: pd.eventId, id: pd.ptId })
      return
    }
    if (!pd.outside) {
      store.moveParticipant(pd.eventId, pd.ptId, pd.dx, pd.dy)
    } else if (pd.targetEventId) {
      if (!store.moveParticipantToEvent(pd.eventId, pd.ptId, pd.targetEventId)) {
        store.toast('目标事件里已经有这个人物了')
      }
    } else {
      store.detachParticipantToBlock(pd.eventId, pd.ptId, pd.worldX - CHIP_W / 2, pd.worldY - CHIP_H / 2)
    }
    return
  }
  const bd = blockDrag.value
  if (bd) {
    blockDrag.value = null
    if (!bd.moved) {
      // 触摸轻点独立人物：抬起时才选中并弹出面板；拖动过则不弹
      if (bd.touch) store.select({ kind: 'block', id: bd.id })
      return
    }
    let landed = false
    if (bd.targetEventId) {
      if (store.moveBlockToEvent(bd.id, bd.targetEventId)) {
        landed = true
      } else {
        store.toast('这个事件里已经有这个人物了')
      }
    }
    if (!landed) store.moveBlock(bd.id, bd.origX + bd.dx, bd.origY + bd.dy)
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
  store.addBlock(pid, pos.x - PERSON_BLOCK_W / 2, pos.y - PERSON_BLOCK_H / 2)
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
  if (!store.addParticipant(ev.id, pid)) {
    store.toast('这个人物已经在该事件中了')
  }
}

/* ---------------- 从侧边栏触摸拖人物进画布 / 进事件 ---------------- */

interface PersonDropDetail {
  personId: string
  phase: 'move' | 'drop' | 'cancel'
  clientX: number
  clientY: number
}

function onPersonDropEvent(e: Event): void {
  const d = (e as CustomEvent<PersonDropDetail>).detail
  if (!d) return
  const rect = rootEl.value?.getBoundingClientRect()
  const inside = Boolean(
    rect && rect.width > 0 && d.clientX >= rect.left && d.clientX <= rect.right && d.clientY >= rect.top && d.clientY <= rect.bottom,
  )
  if (d.phase === 'move') {
    if (!inside) {
      dragOverEventId.value = null
      return
    }
    const pos = toWorld(d.clientX, d.clientY)
    dragOverEventId.value = pos ? eventAtWorld(pos.x, pos.y, '')?.id ?? null : null
    return
  }
  dragOverEventId.value = null
  if (d.phase !== 'drop' || !inside) return
  const pos = toWorld(d.clientX, d.clientY)
  const person = personById(d.personId)
  if (!pos || !person) return
  const hit = eventAtWorld(pos.x, pos.y, '')
  if (hit) {
    if (!store.addParticipant(hit.id, d.personId)) store.toast('这个人物已经在该事件中了')
    else store.toast(`已把「${person.name}」放进事件「${hit.name}」`)
  } else {
    store.addBlock(d.personId, pos.x - PERSON_BLOCK_W / 2, pos.y - PERSON_BLOCK_H / 2)
    store.toast(`已把「${person.name}」放到事件线`)
  }
}

/** 把被请求定位的事件挪到画布中央 */
function applyEventFocus(): void {
  const req = store.focusEvent
  if (!req) return
  nextTick(() => {
    const el = rootEl.value
    const ev = events.value.find((e) => e.id === req.id)
    if (!el) return
    if (!ev) {
      store.clearFocusEvent()
      return
    }
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return
    const z = zoom.value
    const cx = ev.eventLine.x + ev.eventLine.width / 2
    const cy = ev.eventLine.y + ev.eventLine.height / 2
    panX.value = rect.width / 2 - cx * z
    panY.value = rect.height / 2 - cy * z
    store.clearFocusEvent()
  })
}

onMounted(() => {
  applyEventFocus()
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('wv-person-drag', onPersonDropEvent)
})

onActivated(() => {
  applyEventFocus()
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  window.removeEventListener('wv-person-drag', onPersonDropEvent)
  clearEventPress()
  if (elemDrag?.txnStarted) store.commitTxn()
  elemDrag = null
  panState = null
  linkDrag.value = null
  ptDrag.value = null
  blockDrag.value = null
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

      <!-- 独立人物副本 -->
      <div
        v-for="bv in blockViews"
        :key="bv.block.id"
        class="canvas-person"
        :class="{ selected: isSel('block', bv.block.id), dragging: blockDrag?.id === bv.block.id && blockDrag?.moved }"
        :style="blockStyle(bv.block)"
        @pointerdown="onBlockDown($event, bv.block)"
        @contextmenu="onBlockContext($event, bv.block)"
      >
        <span class="person-avatar" :style="{ background: bv.person.color }">
          <img v-if="bv.person.avatar" :src="bv.person.avatar" alt="" draggable="false" />
          <template v-else>{{ initialOf(bv.person.name) }}</template>
        </span>
        <span class="person-name">{{ bv.person.name }}</span>
      </div>

      <!-- 事件容器 -->
      <div
        v-for="ev in events"
        :key="ev.id"
        class="canvas-event"
        :class="{
          selected: isSel('event', ev.id),
          'drop-target':
            dragOverEventId === ev.id ||
            blockDrag?.targetEventId === ev.id ||
            ptDrag?.targetEventId === ev.id,
          'has-bg': Boolean(ev.bgImage),
          'link-target': linkDrag?.targetId === ev.id,
          'long-press': armedEventId === ev.id,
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
              :class="{
                selected: isPartSel(ev.id, pt.id),
                dragging: ptDrag?.ptId === pt.id && ptDrag?.moved,
              }"
              :style="chipStyle(pt)"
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

      <!-- 从事件中拖出的人物副本 -->
      <div
        v-if="ptGhost"
        class="ev-chip pt-ghost"
        :style="{ left: `${ptGhost.left}px`, top: `${ptGhost.top}px` }"
      >
        <span class="ev-chip-avatar" :style="{ background: ptGhost.person.color }">
          <img v-if="ptGhost.person.avatar" :src="ptGhost.person.avatar" alt="" draggable="false" />
          <template v-else>{{ initialOf(ptGhost.person.name) }}</template>
        </span>
        <span class="ev-chip-name">{{ ptGhost.person.name }}</span>
      </div>

      <!-- 正在拖出的连线 -->
      <svg v-if="linkDrag" class="ev-link-temp" width="1" height="1" aria-hidden="true">
        <path :d="tempLinkPath" class="ev-link-temp-path" marker-end="url(#wv-arrow-temp)" />
      </svg>
    </div>

    <div v-if="!events.length && !blockViews.length" class="view-empty canvas-ui">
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
