<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, PersonItem } from '../types'
import { clamp, initialOf } from '../lib/utils'
import { usePinch } from '../lib/pinch'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)

const PAD_LEFT = 156
const AXIS_H = 56
const MAIN_GAP = 34
const LANE_STEP = 74

const zoomX = ref(1)
const zoomY = ref(1)
const panX = ref(0)
const panY = ref(0)

const viewW = ref(1000)
const viewH = ref(640)

/* ---------------- 双指捏合缩放 / 平移（同时作用于横轴与泳道高度） ---------------- */
let pinchBase: { zoomX: number; zoomY: number; panX: number; panY: number } | null = null
const pinch = usePinch(rootEl, {
  onStart: () => {
    pinchBase = { zoomX: zoomX.value, zoomY: zoomY.value, panX: panX.value, panY: panY.value }
    cancelInteractions()
  },
  onMove: (p) => {
    const base = pinchBase
    const rect = rootEl.value?.getBoundingClientRect()
    if (!base || !rect) return
    const nx = clamp(base.zoomX * p.scale, 0.35, 3)
    const ny = clamp(base.zoomY * p.scale, 0.4, 2.4)
    const sx = p.startClientX - rect.left
    const sy = p.startClientY - rect.top
    const cx = p.clientX - rect.left
    const cy = p.clientY - rect.top
    const worldX = (sx - PAD_LEFT - base.panX) / base.zoomX
    panX.value = cx - PAD_LEFT - worldX * nx
    zoomX.value = nx
    const midBase = (viewH.value - AXIS_H) / 2
    const worldY = (sy - midBase - base.panY) / base.zoomY
    const centerY = cy - worldY * ny
    panY.value = centerY - midBase
    zoomY.value = ny
  },
})

const content = computed(() => store.content)
const persons = computed(() => content.value?.persons ?? [])
const resolved = computed(() => store.resolvedTimePoints)

interface Lane {
  person: PersonItem
  y: number
  isMain: boolean
}

const lanes = computed<Lane[]>(() => {
  const list = persons.value
  const mains = list.filter((p) => p.role === '主角')
  const others = list.filter((p) => p.role !== '主角')
  const defaults = new Map<string, number>()
  mains.forEach((p, i) => {
    defaults.set(p.id, (i - (mains.length - 1) / 2) * MAIN_GAP)
  })
  const bandHalf = mains.length ? ((mains.length - 1) / 2) * MAIN_GAP : 0
  const base = mains.length ? bandHalf + 46 : 40
  let below = 0
  let above = 0
  for (const p of others) {
    if (below <= above) {
      defaults.set(p.id, base + below * LANE_STEP)
      below += 1
    } else {
      defaults.set(p.id, -(base + above * LANE_STEP))
      above += 1
    }
  }
  return list.map((person) => ({
    person,
    y: person.chartY ?? defaults.get(person.id) ?? 0,
    isMain: person.role === '主角',
  }))
})

function centerY(): number {
  return (viewH.value - AXIS_H) / 2 + panY.value
}

function laneScreenY(y: number): number {
  return centerY() + y * zoomY.value
}

function timeX(contentX: number): number {
  return PAD_LEFT + contentX * zoomX.value + panX.value
}

interface ChartNode {
  ev: EventItem
  x: number
  y: number
  participants: Lane[]
}

/** 找到离参演者质心最近、同时尽量远离未参演者泳道的汇聚高度 */
function computeNodeY(parts: Lane[], all: Lane[]): number {
  const pIds = new Set(parts.map((p) => p.person.id))
  const pYs = parts.map((p) => p.y)
  const centroid = pYs.reduce((a, b) => a + b, 0) / pYs.length
  const others = all.filter((l) => !pIds.has(l.person.id)).map((l) => l.y)
  if (!others.length) return centroid
  const CLEAR = 26
  let best = centroid
  let bestScore = Number.NEGATIVE_INFINITY
  for (let k = -18; k <= 18; k += 1) {
    const y = centroid + k * 4
    let minOther = Number.POSITIVE_INFINITY
    for (const o of others) minOther = Math.min(minOther, Math.abs(y - o))
    const score = Math.min(minOther, CLEAR) * 10 - Math.abs(y - centroid)
    if (score > bestScore) {
      bestScore = score
      best = y
    }
  }
  return best
}

const chartNodes = computed<ChartNode[]>(() => {
  const tpMap = new Map(resolved.value.map((t) => [t.id, t]))
  const all = lanes.value
  const out: ChartNode[] = []
  for (const ev of content.value?.events ?? []) {
    if (!ev.timePointId) continue
    const tp = tpMap.get(ev.timePointId)
    if (!tp) continue
    const parts: Lane[] = []
    for (const pt of ev.participants) {
      const lane = all.find((l) => l.person.id === pt.personId)
      if (lane && !parts.includes(lane)) parts.push(lane)
    }
    if (!parts.length) continue
    out.push({ ev, x: tp.x, y: computeNodeY(parts, all), participants: parts })
  }
  out.sort((a, b) => a.x - b.x || a.y - b.y)
  return out
})

/**
 * 单调三次样条：每段左右控制点的 x 固定在 1/3、2/3 处，
 * y 方向切线用加权调和平均做限幅，数据单调时曲线也单调，
 * 不会 overshoot 回到前面，所以轨迹永远不会打圈交叉。
 */
function smoothPath(pts: { x: number; y: number }[]): string {
  const n = pts.length
  if (n < 2) return ''
  const dx: number[] = []
  const slope: number[] = []
  for (let i = 0; i < n - 1; i += 1) {
    const h = Math.max(0.001, pts[i + 1].x - pts[i].x)
    dx.push(h)
    slope.push((pts[i + 1].y - pts[i].y) / h)
  }
  const m: number[] = new Array(n).fill(0)
  m[0] = slope[0]
  m[n - 1] = slope[n - 2]
  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slope[i - 1]
    const s1 = slope[i]
    if (s0 * s1 <= 0) {
      m[i] = 0
    } else {
      const w1 = 2 * dx[i] + dx[i - 1]
      const w2 = dx[i] + 2 * dx[i - 1]
      m[i] = (w1 + w2) / (w1 / s0 + w2 / s1)
    }
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i]
    const x1 = pts[i].x + h / 3
    const y1 = pts[i].y + (m[i] * h) / 3
    const x2 = pts[i + 1].x - h / 3
    const y2 = pts[i + 1].y - (m[i + 1] * h) / 3
    d += ` C ${x1.toFixed(1)} ${y1.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`
  }
  return d
}

const lanePaths = computed(() => {
  const vw = viewW.value
  const nodes = chartNodes.value
  return lanes.value.map((lane) => {
    const laneS = laneScreenY(lane.y)
    const raw: { x: number; y: number }[] = [{ x: -24, y: laneS }]
    const own = nodes.filter((n) => n.participants.some((p) => p.person.id === lane.person.id))
    for (const n of own) {
      const nx = timeX(n.x)
      if (nx < -20 || nx > vw + 40) continue
      const ny = laneScreenY(n.y)
      const last = raw[raw.length - 1]
      if (nx - 24 > last.x + 2) raw.push({ x: nx - 24, y: laneS })
      if (nx > raw[raw.length - 1].x + 1) raw.push({ x: nx, y: ny })
      if (nx + 24 > raw[raw.length - 1].x + 1) raw.push({ x: nx + 24, y: laneS })
    }
    raw.push({ x: vw + 24, y: laneS })
    return { lane, d: smoothPath(raw) }
  })
})

function isPersonSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'person' && s.id === id)
}
function isEventSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'event' && s.id === id)
}

function nodeX(n: ChartNode): number {
  return timeX(n.x)
}
function nodeY(n: ChartNode): number {
  return laneScreenY(n.y)
}

const timeNameMap = computed(() => {
  const map = new Map<string, string>()
  for (const t of resolved.value) map.set(t.id, t.name)
  return map
})

const hoverId = ref<string | null>(null)
const hovered = computed<ChartNode | null>(() => chartNodes.value.find((n) => n.ev.id === hoverId.value) ?? null)

function onNodeDblClick(n: ChartNode): void {
  store.focusEventInEventLine(n.ev.id)
}

interface PopRow {
  key: string
  person: PersonItem
  note: string
}

/** 悬浮气泡里的角色列表：以事件参与者为准 */
const popRows = computed<PopRow[]>(() => {
  const n = hovered.value
  const c = content.value
  if (!n || !c) return []
  const pmap = new Map(c.persons.map((p) => [p.id, p]))
  const out: PopRow[] = []
  for (const pt of n.ev.participants) {
    const person = pmap.get(pt.personId)
    if (person) out.push({ key: pt.id, person, note: pt.note })
  }
  return out
})

const popInfo = computed(() => {
  const n = hovered.value
  if (!n) return { style: {} as Record<string, string>, below: false, time: '' }
  const x = nodeX(n)
  const y = nodeY(n)
  const W = 232
  const left = clamp(x - W / 2, 8, Math.max(8, viewW.value - W - 8))
  const below = y < 220
  const top = below ? y + 18 : y - 18
  return {
    style: { left: `${left}px`, top: `${top}px` } as Record<string, string>,
    below,
    time: n.ev.timePointId ? timeNameMap.value.get(n.ev.timePointId) ?? '' : '',
  }
})

let nodePress: { id: string; pointerId: number; startX: number; startY: number } | null = null
const NODE_SLOP = 10

function cancelInteractions(): void {
  nodePress = null
  if (labelDrag) {
    if (labelDrag.txn) store.commitTxn()
    labelDrag = null
  }
  panState = null
  hoverId.value = null
}

function onNodeDown(e: PointerEvent, n: ChartNode): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  if (e.pointerType === 'touch') {
    // 触摸：等抬起判轻点，拖动/缩放不弹面板
    nodePress = { id: n.ev.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY }
    return
  }
  store.select({ kind: 'event', id: n.ev.id })
}

/* ---------------- 缩放 / 平移 / 拖人物名 ---------------- */

function onWheel(e: WheelEvent): void {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return
  const px = e.clientX - rect.left
  const py = e.clientY - rect.top
  if (e.shiftKey) {
    const old = zoomY.value
    const next = clamp(old * Math.exp(-e.deltaY * 0.0012), 0.4, 2.4)
    if (next === old) return
    const mid = (viewH.value - AXIS_H) / 2
    const laneValue = (py - mid - panY.value) / old
    panY.value = py - mid - laneValue * next
    zoomY.value = next
  } else {
    const old = zoomX.value
    const next = clamp(old * Math.exp(-e.deltaY * 0.0012), 0.35, 3)
    if (next === old) return
    const worldX = (px - PAD_LEFT - panX.value) / old
    panX.value = px - PAD_LEFT - worldX * next
    zoomX.value = next
  }
}

function resetView(): void {
  zoomX.value = 1
  zoomY.value = 1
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

interface LabelDrag {
  id: string
  startX: number
  startY: number
  origY: number
  moved: boolean
  txn: boolean
  touch: boolean
  selected: boolean
}
let labelDrag: LabelDrag | null = null
const TOUCH_SLOP = 10

function onBackgroundDown(e: PointerEvent): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  const target = e.target as Element
  if (target.closest('.cl-label, .cl-node, .cl-tools')) return
  panState = {
    startX: e.clientX,
    startY: e.clientY,
    origX: panX.value,
    origY: panY.value,
    moved: false,
  }
}

function onLabelDown(e: PointerEvent, lane: Lane): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  // 触摸：上下拖动只调整泳道高度，不弹面板；轻点抬起时才选中并弹出面板
  if (!touch) store.select({ kind: 'person', id: lane.person.id })
  labelDrag = {
    id: lane.person.id,
    startX: e.clientX,
    startY: e.clientY,
    origY: lane.y,
    moved: false,
    txn: false,
    touch,
    selected: !touch,
  }
}

function onPointerMove(e: PointerEvent): void {
  if (pinch.locked.value) return
  if (nodePress) {
    if (nodePress.pointerId === e.pointerId && Math.hypot(e.clientX - nodePress.startX, e.clientY - nodePress.startY) > NODE_SLOP) {
      nodePress = null
    }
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
  if (labelDrag) {
    const dy = e.clientY - labelDrag.startY
    if (!labelDrag.moved) {
      const slop = labelDrag.touch ? TOUCH_SLOP : 3
      if (Math.abs(dy) < slop) return
      labelDrag.moved = true
      if (!labelDrag.selected) {
        labelDrag.selected = true
        store.select({ kind: 'person', id: labelDrag.id }, { openInspector: false })
      }
    }
    if (!labelDrag.txn) {
      store.beginTxn()
      labelDrag.txn = true
    }
    const nextY = labelDrag.origY + dy / zoomY.value
    store.setPersonChartY(labelDrag.id, Math.round(nextY))
  }
}

function onPointerUp(): void {
  if (pinch.locked.value) return
  if (nodePress) {
    const p = nodePress
    nodePress = null
    store.select({ kind: 'event', id: p.id })
    return
  }
  if (panState) {
    if (!panState.moved) store.clearSelection()
    panState = null
  }
  if (labelDrag) {
    const d = labelDrag
    if (d.txn) store.commitTxn()
    labelDrag = null
    // 触摸轻点人物名：抬起时才选中弹面板；拖过则不弹
    if (!d.moved && d.touch) store.select({ kind: 'person', id: d.id })
  }
}

let ro: ResizeObserver | null = null

onMounted(() => {
  const el = rootEl.value
  if (el) {
    const measure = (): void => {
      viewW.value = el.clientWidth
      viewH.value = el.clientHeight
    }
    measure()
    ro = new ResizeObserver(measure)
    ro.observe(el)
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
})

onUnmounted(() => {
  ro?.disconnect()
  ro = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  if (labelDrag?.txn) store.commitTxn()
  labelDrag = null
  panState = null
  nodePress = null
})

/** 所有泳道统一蓝色系：主角用饱和深蓝，其余在蓝～靛之间轮换 */
function laneStroke(index: number, isMain: boolean): string {
  if (isMain) return '#4f8bf0'
  const hue = 200 + ((index * 23) % 50)
  return `hsl(${hue} 66% 68%)`
}
</script>

<template>
  <div ref="rootEl" class="view cl-view" @wheel.prevent="onWheel" @pointerdown="onBackgroundDown">
    <div class="view-grid cl-grid"></div>

    <svg class="cl-svg" :width="viewW" :height="viewH" aria-hidden="true">
      <path
        v-for="(lp, i) in lanePaths"
        :key="lp.lane.person.id"
        :d="lp.d"
        class="cl-line"
        :class="{ main: lp.lane.isMain, selected: isPersonSelected(lp.lane.person.id) }"
        fill="none"
        :style="{ stroke: laneStroke(i, lp.lane.isMain) }"
      />
      <g
        v-for="n in chartNodes"
        :key="n.ev.id"
        class="cl-node"
        :class="{ selected: isEventSelected(n.ev.id) }"
        @pointerdown="onNodeDown($event, n)"
        @pointerenter="hoverId = n.ev.id"
        @pointerleave="hoverId = null"
        @dblclick.stop="onNodeDblClick(n)"
      >
        <circle class="cl-node-halo" :cx="nodeX(n)" :cy="nodeY(n)" r="9" />
        <circle class="cl-node-dot" :cx="nodeX(n)" :cy="nodeY(n)" r="3.6" />
        <text class="cl-node-label" :x="nodeX(n)" :y="nodeY(n) - 13" text-anchor="middle">{{ n.ev.name }}</text>
      </g>
    </svg>

    <!-- 悬浮事件气泡：展示参演角色 -->
    <div
      v-if="hovered"
      class="cl-pop"
      :class="{ below: popInfo.below }"
      :style="popInfo.style"
      @pointerdown.stop
      @wheel.prevent.stop
    >
      <div class="map-pop-head">
        <span class="map-pop-name">{{ hovered.ev.name }}</span>
        <span class="map-pop-count">{{ popInfo.time }}</span>
      </div>
      <div v-if="!popRows.length" class="map-pop-empty">还没有参与角色</div>
      <div v-for="row in popRows" :key="row.key" class="cl-pop-row">
        <span class="cl-avatar" :style="{ background: laneStroke(persons.indexOf(row.person), row.person.role === '主角') }">
          <img v-if="row.person.avatar" :src="row.person.avatar" alt="" draggable="false" />
          <template v-else>{{ initialOf(row.person.name) }}</template>
        </span>
        <span class="cl-pop-main">
          <span class="cl-pop-pname">{{ row.person.name }}</span>
          <span v-if="row.note" class="cl-pop-note">{{ row.note }}</span>
        </span>
        <span v-if="row.person.role === '主角'" class="cl-badge">主角</span>
      </div>
      <div class="cl-pop-foot">双击节点跳到事件线</div>
    </div>

    <!-- 左侧人物标签（可上下拖动改高度） -->
    <div
      v-for="lane in lanes"
      :key="lane.person.id"
      class="cl-label"
      :class="{ selected: isPersonSelected(lane.person.id), main: lane.isMain }"
      :style="{ top: `${laneScreenY(lane.y)}px`, '--lane': laneStroke(persons.indexOf(lane.person), lane.isMain) }"
      :title="lane.isMain ? '主角 · 上下拖动调整高度' : '上下拖动调整高度'"
      @pointerdown="onLabelDown($event, lane)"
    >
      <span class="cl-avatar" :style="{ background: laneStroke(persons.indexOf(lane.person), lane.isMain) }">
        <img v-if="lane.person.avatar" :src="lane.person.avatar" alt="" draggable="false" />
        <template v-else>{{ initialOf(lane.person.name) }}</template>
      </span>
      <span class="cl-name">{{ lane.person.name }}</span>
      <span v-if="lane.isMain" class="cl-badge">主角</span>
    </div>

    <div v-if="!persons.length" class="view-empty">
      <h3>人物线</h3>
      <p>还没有人物。在左侧人物库或事件线画布中新建人物，这里就会为每个人画出一条贯穿故事的线。</p>
    </div>
    <div v-else-if="!chartNodes.length" class="view-empty cl-empty-tip">
      <h3>人物线</h3>
      <p>人物已经就位，但还没有「有时间、且有人参与」的事件。给事件设好时间和参与人物，它们的线就会在对应时间点汇聚。</p>
    </div>

    <!-- 时间轴（与时间线共用同一套时间点） -->
    <div class="tl-axis cl-axis">
      <div class="tl-axis-line"></div>
      <div v-for="tp in resolved" :key="tp.id" class="tl-marker" :style="{ left: `${timeX(tp.x)}px` }">
        <span class="tl-marker-tick"></span>
        <span class="tl-marker-dot"></span>
        <span class="tl-marker-label">{{ tp.name }}</span>
      </div>
    </div>

    <div class="view-tools cl-tools" @pointerdown.stop>
      <span class="zoom-readout">{{ Math.round(zoomX * 100) }}% × {{ Math.round(zoomY * 100) }}%</span>
      <button type="button" class="tool-mini" title="重置缩放与平移" @click="resetView">重置</button>
    </div>
    <div class="cl-hint" @pointerdown.stop>滚轮缩放横轴 · Shift + 滚轮缩放纵轴 · 拖动人物名上下调高度 · 双击事件节点跳到事件线</div>
  </div>
</template>
