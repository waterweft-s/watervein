<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useNovelStore } from '../store'
import type { EventItem, ResolvedTimePoint } from '../types'
import { clamp, initialOf } from '../lib/utils'
import { markerDragGaps } from '../lib/time'
import { promptTimePoint } from '../lib/dialogs'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'
import { usePinch } from '../lib/pinch'
import { isTouchInput } from '../lib/touch'

const store = useNovelStore()
const rootEl = ref<HTMLElement | null>(null)

/** 时间轴起点在屏幕上的横坐标（第一个时间点默认落在这里） */
const ORIGIN_X = 170
/** 底部时间轴栏高度 */
const AXIS_H = 84
/** 顶部「未定时间」条高度 */
const UNTIMED_H = 50
const CARD_H = 58
const CARD_STEP = CARD_H + 10

const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)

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
    const next = clamp(base.zoom * p.scale, 0.35, 2.6)
    const wx = (p.startClientX - rect.left - ORIGIN_X - base.panX) / base.zoom
    const mx = p.clientX - rect.left
    panX.value = mx - ORIGIN_X - wx * next
    panY.value = base.panY + p.dy
    zoom.value = next
  },
})

const TOUCH_SLOP = 10
let markerTap: { id: string } | null = null
let markerTapX = 0
let markerTapY = 0

function cancelInteractions(): void {
  if (markerDrag?.txn) store.commitTxn()
  markerDrag = null
  markerTap = null
  panState = null
  cardDrag = null
  dragPreview.value = null
  untimedDrag = null
  ghost.value = null
  pendingCardTap = null
}

const content = computed(() => store.content)
const resolved = computed(() => store.resolvedTimePoints)

function sx(x: number): number {
  return ORIGIN_X + x * zoom.value + panX.value
}

const columns = computed(() => {
  const map = new Map<string, EventItem[]>()
  for (const tp of resolved.value) map.set(tp.id, [])
  for (const ev of content.value?.events ?? []) {
    if (ev.timePointId && map.has(ev.timePointId)) map.get(ev.timePointId)!.push(ev)
  }
  return resolved.value.map((tp) => ({ tp, events: map.get(tp.id) ?? [] }))
})

const untimed = computed(() => {
  const ids = new Set(resolved.value.map((t) => t.id))
  return (content.value?.events ?? []).filter((ev) => !ev.timePointId || !ids.has(ev.timePointId))
})

const locationName = computed(() => {
  const map = new Map((content.value?.locations ?? []).map((l) => [l.id, l.name]))
  return (id: string | null) => (id ? map.get(id) ?? '' : '')
})

function personColor(personId: string): string {
  return content.value?.persons.find((p) => p.id === personId)?.color ?? '#3f7f9e'
}
function personName(personId: string): string {
  return content.value?.persons.find((p) => p.id === personId)?.name ?? '未知'
}
function personAvatar(personId: string): string | null {
  return content.value?.persons.find((p) => p.id === personId)?.avatar ?? null
}

function isEventSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'event' && s.id === id)
}
function isTpSelected(id: string): boolean {
  const s = store.selection
  return Boolean(s && s.kind === 'timePoint' && s.id === id)
}

/* ---------------- 菜单 ---------------- */

const menu = ref<{ x: number; y: number; items: MenuItem[] } | null>(null)

async function addTimePointFlow(): Promise<void> {
  try {
    const res = await promptTimePoint()
    if (!res) return
    const id = store.addTimePoint(res.name, res.value)
    if (!id) {
      store.toast('时间点创建失败，请重试')
      return
    }
    store.toast(`已新建时间点「${store.resolvedTimePoints.find((t) => t.id === id)?.name ?? res.name}」`)
    await nextTick()
    // 新时间点若落在当前视口外，横向平移让它出现在画面内
    const root = rootEl.value
    const tp = store.resolvedTimePoints.find((t) => t.id === id)
    if (root && tp) {
      const screenX = sx(tp.x)
      const width = root.clientWidth
      if (screenX > width - 140) panX.value -= screenX - (width - 180)
      else if (screenX < 90) panX.value += 90 - screenX
    }
  } catch (err) {
    store.toast(`新建时间点失败：${err instanceof Error ? err.message : String(err)}`, 4000)
  }
}

function onCanvasContext(e: MouseEvent): void {
  const target = e.target as HTMLElement
  if (target.closest('.tl-card, .tl-marker, .tl-untimed')) return
  e.preventDefault()
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [{ label: '新增时间点', onClick: () => void addTimePointFlow() }],
  }
}

function onMarkerContext(e: MouseEvent, tp: ResolvedTimePoint): void {
  if (isTouchInput()) {
    e.preventDefault()
    e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  store.select({ kind: 'timePoint', id: tp.id })
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    items: [
      { label: '编辑时间点（右侧面板）', onClick: () => store.select({ kind: 'timePoint', id: tp.id }) },
      {
        label: '删除时间点',
        danger: true,
        separatorBefore: true,
        onClick: () => {
          store.deleteTimePoint(tp.id)
          store.toast(`已删除时间点「${tp.name}」，Ctrl+Z 可撤销`)
        },
      },
    ],
  }
}

function onEventContext(e: MouseEvent, ev: EventItem): void {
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
      { label: '在右侧编辑事件', onClick: () => store.select({ kind: 'event', id: ev.id }) },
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

/* ---------------- 缩放与平移 ---------------- */

function onWheel(e: WheelEvent): void {
  const rect = rootEl.value?.getBoundingClientRect()
  if (!rect) return
  const mx = e.clientX - rect.left
  const old = zoom.value
  const next = clamp(old * Math.exp(-e.deltaY * 0.0012), 0.35, 2.6)
  if (next === old) return
  const worldX = (mx - ORIGIN_X - panX.value) / old
  panX.value = mx - ORIGIN_X - worldX * next
  zoom.value = next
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
  const target = e.target as HTMLElement
  if (target.closest('.tl-card, .tl-marker, .tl-untimed, .tl-add-btn, .tl-tools')) return
  panState = {
    startX: e.clientX,
    startY: e.clientY,
    origX: panX.value,
    origY: panY.value,
    moved: false,
  }
}

function resetView(): void {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
}

/* ---------------- 拖动时间点调整间距 ---------------- */

interface MarkerDrag {
  id: string
  index: number
  startX: number
  startY: number
  snapshot: ResolvedTimePoint[]
  txn: boolean
  touch: boolean
  moved: boolean
  selected: boolean
}
let markerDrag: MarkerDrag | null = null

function onMarkerDown(e: PointerEvent, tp: ResolvedTimePoint, index: number): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  if (touch) markerTap = null
  else store.select({ kind: 'timePoint', id: tp.id })
  if (index <= 0) {
    // 第一个时间点不能拖间距；触摸时记录下来，抬起若是轻点再选中
    if (touch) {
      markerTap = { id: tp.id }
      markerTapX = e.clientX
      markerTapY = e.clientY
    }
    return
  }
  markerDrag = {
    id: tp.id,
    index,
    startX: e.clientX,
    startY: e.clientY,
    snapshot: store.resolvedTimePoints.map((t) => ({ ...t })),
    txn: false,
    touch,
    moved: false,
    selected: !touch,
  }
}

/* ---------------- 拖动事件卡片吸附时间点 ---------------- */

const dragPreview = ref<{ id: string; dx: number; dy: number } | null>(null)

interface CardDrag {
  id: string
  timePointId: string
  startX: number
  startY: number
  moved: boolean
  touch: boolean
  threshold: number
  selected: boolean
}
let cardDrag: CardDrag | null = null

function onCardDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  // 触摸：拖动卡片只改所属时间点，不弹面板；轻点抬起才选中并弹面板
  if (!touch) store.select({ kind: 'event', id: ev.id })
  if (!ev.timePointId) {
    if (touch) pendingCardTap = { id: ev.id, x0: e.clientX, y0: e.clientY }
    return
  }
  cardDrag = {
    id: ev.id,
    timePointId: ev.timePointId,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    touch,
    threshold: touch ? TOUCH_SLOP : 4,
    selected: !touch,
  }
}
let pendingCardTap: { id: string; x0: number; y0: number } | null = null

function cardStyle(ev: EventItem, row: number): Record<string, string> {
  const tp = resolved.value.find((t) => t.id === ev.timePointId)
  const baseX = tp ? sx(tp.x) : 0
  const drag = dragPreview.value?.id === ev.id ? dragPreview.value : null
  return {
    left: `${baseX + (drag?.dx ?? 0)}px`,
    bottom: `${AXIS_H + 16 + row * CARD_STEP + (drag?.dy ?? 0)}px`,
  }
}

/* ---------------- 未定时间条 ---------------- */

const ghost = ref<{ id: string; x: number; y: number } | null>(null)
let untimedDrag: { id: string; name: string; startX: number; startY: number; touch: boolean; moved: boolean } | null = null

function onUntimedDown(e: PointerEvent, ev: EventItem): void {
  if (e.button !== 0) return
  if (pinch.locked.value) return
  e.stopPropagation()
  const touch = e.pointerType === 'touch'
  if (!touch) store.select({ kind: 'event', id: ev.id })
  untimedDrag = { id: ev.id, name: ev.name, startX: e.clientX, startY: e.clientY, touch, moved: false }
}

function onUntimedWheel(e: WheelEvent): void {
  const el = e.currentTarget as HTMLElement | null
  if (!el) return
  el.scrollLeft += e.deltaY
}

/* ---------------- 全局指针事件 ---------------- */

function onPointerMove(e: PointerEvent): void {
  if (pinch.locked.value) return
  if (pendingCardTap) {
    if (Math.hypot(e.clientX - pendingCardTap.x0, e.clientY - pendingCardTap.y0) > TOUCH_SLOP) pendingCardTap = null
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

  if (markerTap) {
    if (Math.hypot(e.clientX - markerTapX, e.clientY - markerTapY) > TOUCH_SLOP) markerTap = null
    return
  }

  if (markerDrag) {
    const rawDx = e.clientX - markerDrag.startX
    if (!markerDrag.moved) {
      if (Math.hypot(rawDx, e.clientY - markerDrag.startY) < (markerDrag.touch ? TOUCH_SLOP : 2)) return
      markerDrag.moved = true
      if (!markerDrag.selected) {
        markerDrag.selected = true
        store.select({ kind: 'timePoint', id: markerDrag.id }, { openInspector: false })
      }
    }
    const delta = rawDx / zoom.value
    const gaps = markerDragGaps(markerDrag.snapshot, markerDrag.index, delta)
    if (!gaps) return
    if (!markerDrag.txn) {
      store.beginTxn()
      markerDrag.txn = true
    }
    store.applyMarkerGaps(markerDrag.index, gaps.currentGap, gaps.nextGap)
    return
  }

  if (cardDrag) {
    const dx = e.clientX - cardDrag.startX
    const dy = e.clientY - cardDrag.startY
    if (!cardDrag.moved) {
      if (Math.hypot(dx, dy) < cardDrag.threshold) return
      cardDrag.moved = true
      if (!cardDrag.selected) {
        cardDrag.selected = true
        store.select({ kind: 'event', id: cardDrag.id }, { openInspector: false })
      }
    }
    dragPreview.value = { id: cardDrag.id, dx, dy }
    return
  }

  if (untimedDrag && !ghost.value) {
    const dx = e.clientX - untimedDrag.startX
    const dy = e.clientY - untimedDrag.startY
    if (Math.hypot(dx, dy) >= (untimedDrag.touch ? TOUCH_SLOP : 4)) {
      untimedDrag.moved = true
      if (untimedDrag.touch) store.select({ kind: 'event', id: untimedDrag.id }, { openInspector: false })
      ghost.value = { id: untimedDrag.id, x: e.clientX, y: e.clientY }
    }
  }
  if (ghost.value) {
    ghost.value = { ...ghost.value, x: e.clientX, y: e.clientY }
  }
}

function onPointerUp(e: PointerEvent): void {
  if (pinch.locked.value) return
  if (pendingCardTap) {
    const p = pendingCardTap
    pendingCardTap = null
    store.select({ kind: 'event', id: p.id })
    return
  }
  if (markerTap) {
    const p = markerTap
    markerTap = null
    store.select({ kind: 'timePoint', id: p.id })
    return
  }
  if (panState) {
    if (!panState.moved) store.clearSelection()
    panState = null
  }
  if (markerDrag) {
    const d = markerDrag
    if (d.txn) store.commitTxn()
    markerDrag = null
    // 触摸轻点时间点：抬起才选中弹面板；拖过则不弹
    if (!d.moved && d.touch) store.select({ kind: 'timePoint', id: d.id })
    return
  }
  if (cardDrag) {
    const drag = cardDrag
    cardDrag = null
    dragPreview.value = null
    if (!drag.moved) {
      if (drag.touch) store.select({ kind: 'event', id: drag.id })
      return
    }
    if (drag.moved) {
      const ev = content.value?.events.find((x) => x.id === drag.id)
      const originTp = resolved.value.find((t) => t.id === drag.timePointId)
      if (ev && originTp) {
        const centerX = sx(originTp.x) + (e.clientX - drag.startX)
        let best: ResolvedTimePoint | null = null
        let bestDist = Number.POSITIVE_INFINITY
        for (const tp of resolved.value) {
          const d = Math.abs(sx(tp.x) - centerX)
          if (d < bestDist) {
            bestDist = d
            best = tp
          }
        }
        if (best && best.id !== ev.timePointId) {
          store.setEventTime(ev.id, best.id)
        }
      }
    }
    return
  }
  if (untimedDrag) {
    const drag = untimedDrag
    const g = ghost.value
    untimedDrag = null
    ghost.value = null
    if (!g) {
      // 触摸轻点未定时间事件：未拖动，选中并弹面板
      if (drag.touch) store.select({ kind: 'event', id: drag.id })
      return
    }
    const rect = rootEl.value?.getBoundingClientRect()
    if (!rect) return
    if (e.clientY < rect.top + UNTIMED_H) return
    if (!resolved.value.length) {
      store.toast('还没有时间点，先在时间轴右侧点「＋ 时间点」')
      return
    }
    const worldX = (e.clientX - rect.left - ORIGIN_X - panX.value) / zoom.value
    let best: ResolvedTimePoint | null = null
    let bestDist = Number.POSITIVE_INFINITY
    for (const tp of resolved.value) {
      const d = Math.abs(tp.x - worldX)
      if (d < bestDist) {
        bestDist = d
        best = tp
      }
    }
    if (best) {
      store.setEventTime(drag.id, best.id)
      store.toast(`已把「${drag.name}」放到时间点「${best.name}」`)
    }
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
  if (markerDrag?.txn) store.commitTxn()
  markerDrag = null
  markerTap = null
  pendingCardTap = null
  panState = null
  cardDrag = null
  untimedDrag = null
  ghost.value = null
})
</script>

<template>
  <div
    ref="rootEl"
    class="view timeline-view"
    @wheel.prevent="onWheel"
    @pointerdown="onBackgroundDown"
    @contextmenu="onCanvasContext"
  >
    <!-- 未定时间条 -->
    <div class="tl-untimed" @pointerdown.stop @wheel.prevent="onUntimedWheel">
      <span class="tl-untimed-label">未定时间</span>
      <div class="tl-untimed-list">
        <span v-if="!untimed.length" class="tl-untimed-empty">这里会列出还没有时间的事件</span>
        <div
          v-for="ev in untimed"
          :key="ev.id"
          class="tl-untimed-chip"
          :class="{ selected: isEventSelected(ev.id) }"
          :title="`按住拖到时间轴上的某个时间点`"
          @pointerdown="onUntimedDown($event, ev)"
          @contextmenu="onEventContext($event, ev)"
        >
          {{ ev.name }}
        </div>
      </div>
    </div>

    <!-- 事件区 -->
    <div class="tl-main" :style="{ transform: `translateY(${panY}px)` }">
      <div
        v-for="col in columns"
        :key="`guide-${col.tp.id}`"
        class="tl-guide"
        :class="{ active: isTpSelected(col.tp.id) }"
        :style="{ left: `${sx(col.tp.x)}px` }"
      ></div>

      <template v-for="col in columns" :key="`col-${col.tp.id}`">
        <div
          v-for="(ev, row) in col.events"
          :key="ev.id"
          class="tl-card"
          :class="{
            selected: isEventSelected(ev.id),
            dragging: dragPreview?.id === ev.id,
          }"
          :style="cardStyle(ev, row)"
          @pointerdown="onCardDown($event, ev)"
          @contextmenu="onEventContext($event, ev)"
        >
          <div class="tl-card-name">{{ ev.name }}</div>
          <div class="tl-card-meta">
            <span v-if="locationName(ev.locationId)" class="tl-card-loc">@{{ locationName(ev.locationId) }}</span>
            <span v-if="ev.participants.length" class="tl-card-count">{{ ev.participants.length }} 人</span>
          </div>
          <div class="tl-participants">
            <span v-for="pt in ev.participants" :key="pt.id" class="tl-participant">
              <i :style="{ background: personColor(pt.personId) }">
                <img v-if="personAvatar(pt.personId)" :src="personAvatar(pt.personId)!" alt="" draggable="false" />
                <template v-else>{{ initialOf(personName(pt.personId)) }}</template>
              </i>
              {{ personName(pt.personId) }}
            </span>
            <span v-if="!ev.participants.length" class="tl-none">没有人物参与</span>
          </div>
        </div>
      </template>

      <div v-if="!resolved.length" class="view-empty">
        <h3>时间线</h3>
        <p>还没有时间点。点右下角「＋ 时间点」新增，或在事件的时间字段里选「+ 新时间点」，时间轴就会出来。</p>
      </div>
      <div v-else-if="!columns.some((c) => c.events.length) && !untimed.length" class="view-empty">
        <h3>时间线</h3>
        <p>时间轴已经就绪。把事件的时间设为这些时间点，它们就会落到轴上对应的位置。</p>
      </div>
    </div>

    <!-- 时间轴 -->
    <div class="tl-axis">
      <div class="tl-axis-line"></div>
      <div
        v-for="(tp, index) in resolved"
        :key="tp.id"
        class="tl-marker"
        :class="{ selected: isTpSelected(tp.id), draggable: index > 0 }"
        :style="{ left: `${sx(tp.x)}px` }"
        :title="index > 0 ? '左右拖动调整间距' : '第一个时间点作为起点'"
        @pointerdown="onMarkerDown($event, tp, index)"
        @contextmenu="onMarkerContext($event, tp)"
      >
        <span class="tl-marker-tick"></span>
        <span class="tl-marker-dot"></span>
        <span class="tl-marker-label">{{ tp.name }}</span>
      </div>
    </div>

    <div class="view-tools tl-tools" @pointerdown.stop>
      <button type="button" class="tool-mini" @click="addTimePointFlow">＋ 时间点</button>
      <span class="zoom-readout">{{ Math.round(zoom * 100) }}%</span>
      <button type="button" class="tool-mini" title="重置缩放与平移" @click="resetView">重置</button>
    </div>

    <!-- 拖动未定时间事件的跟随块 -->
    <Teleport to="body">
      <div v-if="ghost" class="tl-ghost" :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }">
        {{ untimed.find((e) => e.id === ghost?.id)?.name }}
      </div>
    </Teleport>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" @close="menu = null" />
  </div>
</template>
