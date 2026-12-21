import { defineStore } from 'pinia'
import type {
  ClipboardData,
  EventItem,
  EventLink,
  ExportBundle,
  LibraryTab,
  LocationItem,
  MapImage,
  Novel,
  NovelContent,
  PersonBlock,
  PersonItem,
  ResolvedTimePoint,
  Selection,
  TimePoint,
  ToastItem,
  ViewMode,
} from '../types'
import { uid, uniqueName, nextPersonColor, nextEventColor, asHexColor, deepClone, DEFAULT_LOCATION_COLOR } from '../lib/utils'
import { resolveTimePoints, sortTimePoints } from '../lib/time'
import {
  EVENT_MIN_W,
  LOC_MIN_H,
  LOC_MIN_W,
  defaultEventHeight,
  ensureEventFits,
  ensureLocationFits,
} from '../lib/geometry'
import { PERSON_BLOCK_H, PERSON_BLOCK_W, PLACE_GAP, findFreeSpot } from '../lib/placement'
import { createNovel, normalizeNovel } from './normalize'
import { isMobile } from '../lib/viewport'
import { isLongPressTouch } from '../lib/touch'

const STORAGE_KEY = 'watervein:v1'
const VALID_VIEWS: ViewMode[] = ['timeline', 'event', 'map', 'character']
const VALID_TABS: LibraryTab[] = ['person', 'event', 'location']

interface Txn {
  novelId: string
  before: string
}

interface HistoryBucket {
  undo: string[]
  redo: string[]
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let toastSeq = 0

export const useNovelStore = defineStore('novel', {
  state: () => ({
    novels: [] as Novel[],
    currentNovelId: null as string | null,

    view: 'event' as ViewMode,
    libraryTab: 'person' as LibraryTab,
    selection: null as Selection | null,
    sidebarWidth: 268,
    inspectorCollapsed: false,
    focusNameNonce: 0,
    /** 移动端：左侧元素库抽屉是否展开 */
    mobileSidebarOpen: false,
    /** 移动端：底部属性面板是否展开 */
    mobileInspectorOpen: false,
    /** 从人物线双击事件跳转到事件线时，请求事件线把该事件居中显示 */
    focusEvent: null as { id: string; nonce: number } | null,
    clipboard: null as ClipboardData | null,

    toasts: [] as ToastItem[],
    storageError: '',

    history: {} as Record<string, HistoryBucket>,
    activeTxn: null as Txn | null,
    booted: false,
  }),

  getters: {
    currentNovel(state): Novel | undefined {
      return state.novels.find((n) => n.id === state.currentNovelId)
    },
    content(): NovelContent | null {
      return this.currentNovel?.content ?? null
    },
    resolvedTimePoints(): ResolvedTimePoint[] {
      const c = this.content
      return c ? resolveTimePoints(c.timePoints) : []
    },
    canUndo(state): boolean {
      if (!state.currentNovelId) return false
      const bucket = state.history[state.currentNovelId]
      return Boolean(bucket && bucket.undo.length > 0)
    },
    canRedo(state): boolean {
      if (!state.currentNovelId) return false
      const bucket = state.history[state.currentNovelId]
      return Boolean(bucket && bucket.redo.length > 0)
    },
  },

  actions: {
    /* ---------------- 启动 / 本地存储 ---------------- */

    boot(): void {
      if (this.booted) return
      let loaded = false
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && Array.isArray(parsed.novels)) {
            const novels: Novel[] = parsed.novels.map((n: unknown) => normalizeNovel(n))
            if (novels.length) {
              this.novels = novels
              const cid = String(parsed.currentNovelId ?? '')
              this.currentNovelId = novels.some((n) => n.id === cid) ? cid : novels[0].id
              if (VALID_VIEWS.includes(parsed.view)) this.view = parsed.view
              if (VALID_TABS.includes(parsed.libraryTab)) this.libraryTab = parsed.libraryTab
              if (typeof parsed.sidebarWidth === 'number') {
                this.sidebarWidth = Math.min(420, Math.max(200, parsed.sidebarWidth))
              }
              this.inspectorCollapsed = Boolean(parsed.inspectorCollapsed)
              loaded = true
            }
          }
        }
      } catch {
        loaded = false
      }
      if (!loaded) {
        const novel = createNovel('未命名小说')
        this.novels = [novel]
        this.currentNovelId = novel.id
      }
      this.booted = true
    },

    schedulePersist(): void {
      if (!this.booted) return
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = null
        this.persistNow()
      }, 350)
    },

    persistNow(): boolean {
      try {
        const payload = {
          version: 1,
          novels: this.novels,
          currentNovelId: this.currentNovelId,
          view: this.view,
          libraryTab: this.libraryTab,
          sidebarWidth: this.sidebarWidth,
          inspectorCollapsed: this.inspectorCollapsed,
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
        if (this.storageError) this.storageError = ''
        return true
      } catch {
        if (!this.storageError) {
          this.storageError = '本地存储写入失败：可能是容量已满，请尽快导出 JSON 备份。'
          this.toast('保存失败：本地存储空间不足，请导出 JSON 备份', 4000)
        }
        return false
      }
    },

    toast(text: string, duration = 2600): void {
      const id = ++toastSeq
      this.toasts.push({ id, text })
      setTimeout(() => {
        this.toasts = this.toasts.filter((t) => t.id !== id)
      }, duration)
    },

    /* ---------------- 事务 / 撤销 / 重做 ---------------- */

    beginTxn(): void {
      if (!this.currentNovel || this.activeTxn) return
      this.activeTxn = {
        novelId: this.currentNovel.id,
        before: JSON.stringify(this.currentNovel.content),
      }
    },

    commitTxn(): void {
      const txn = this.activeTxn
      if (!txn) return
      this.activeTxn = null
      const novel = this.novels.find((n) => n.id === txn.novelId)
      if (!novel) return
      const after = JSON.stringify(novel.content)
      if (after === txn.before) return
      let bucket = this.history[novel.id]
      if (!bucket) {
        bucket = { undo: [], redo: [] }
        this.history[novel.id] = bucket
      }
      bucket.undo.push(txn.before)
      if (bucket.undo.length > 100) bucket.undo.shift()
      bucket.redo = []
      novel.updatedAt = Date.now()
    },

    transact(fn: () => void): void {
      this.beginTxn()
      try {
        fn()
      } finally {
        this.commitTxn()
      }
    },

    undo(): void {
      if (this.activeTxn) this.commitTxn()
      const novel = this.currentNovel
      if (!novel) return
      const bucket = this.history[novel.id]
      if (!bucket || !bucket.undo.length) return
      bucket.redo.push(JSON.stringify(novel.content))
      const before = bucket.undo.pop() as string
      novel.content = JSON.parse(before) as NovelContent
      novel.updatedAt = Date.now()
      this.validateSelection()
    },

    redo(): void {
      if (this.activeTxn) this.commitTxn()
      const novel = this.currentNovel
      if (!novel) return
      const bucket = this.history[novel.id]
      if (!bucket || !bucket.redo.length) return
      bucket.undo.push(JSON.stringify(novel.content))
      const after = bucket.redo.pop() as string
      novel.content = JSON.parse(after) as NovelContent
      novel.updatedAt = Date.now()
      this.validateSelection()
    },

    validateSelection(): void {
      const c = this.content
      const s = this.selection
      if (!c || !s) {
        this.selection = null
        return
      }
      if (s.kind === 'person' && !c.persons.some((p) => p.id === s.id)) this.selection = null
      else if (s.kind === 'block' && !(c.blocks ?? []).some((b) => b.id === s.id)) this.selection = null
      else if (s.kind === 'event' && !c.events.some((e) => e.id === s.id)) this.selection = null
      else if (s.kind === 'location' && !c.locations.some((l) => l.id === s.id)) this.selection = null
      else if (s.kind === 'timePoint' && !c.timePoints.some((t) => t.id === s.id)) this.selection = null
      else if (s.kind === 'link' && !(c.links ?? []).some((l) => l.id === s.id)) this.selection = null
      else if (s.kind === 'participant') {
        const ev = c.events.find((e) => e.id === s.eventId)
        if (!ev || !ev.participants.some((p) => p.id === s.id)) this.selection = null
      }
    },

    /* ---------------- 界面状态 ---------------- */

    setView(view: ViewMode): void {
      this.view = view
      this.mobileSidebarOpen = false
    },

    focusEventInEventLine(eventId: string): void {
      const ev = this.content?.events.find((e) => e.id === eventId)
      if (!ev) return
      this.selection = { kind: 'event', id: eventId }
      this.focusEvent = { id: eventId, nonce: Date.now() + Math.random() }
      this.view = 'event'
    },

    clearFocusEvent(): void {
      this.focusEvent = null
    },

    setLibraryTab(tab: LibraryTab): void {
      this.libraryTab = tab
    },

    setSidebarWidth(width: number): void {
      this.sidebarWidth = Math.min(420, Math.max(200, width))
    },

    /**
     * 选中元素。openInspector=false 用于移动端拖拽中：只高亮选中，不弹出底部属性面板。
     * 移动端面板只由「轻点」呼出：长按（按住超过阈值 / 已进入长按）即使触发了选中也不弹面板。
     */
    select(selection: Selection, opts: { openInspector?: boolean } = {}): void {
      this.selection = selection
      if (isMobile.value) {
        this.mobileInspectorOpen = opts.openInspector !== false && !isLongPressTouch()
        this.mobileSidebarOpen = false
      }
    },

    clearSelection(): void {
      this.selection = null
      if (isMobile.value) this.mobileInspectorOpen = false
    },

    /* ---------------- 小说管理 ---------------- */

    createNovelWithTitle(rawTitle: string): string {
      this.commitTxn()
      const title = uniqueName(rawTitle.trim() || '未命名小说', this.novels.map((n) => n.title))
      const novel = createNovel(title)
      this.novels.push(novel)
      this.currentNovelId = novel.id
      this.selection = null
      this.toast(`已创建《${title}》`)
      return novel.id
    },

    switchNovel(id: string): void {
      if (id === this.currentNovelId) return
      if (!this.novels.some((n) => n.id === id)) return
      this.commitTxn()
      this.currentNovelId = id
      this.selection = null
    },

    renameCurrentNovel(rawTitle: string): void {
      const novel = this.currentNovel
      const title = rawTitle.trim()
      if (!novel || !title) return
      novel.title = title
      novel.updatedAt = Date.now()
    },

    async deleteCurrentNovel(): Promise<void> {
      const novel = this.currentNovel
      if (!novel) return
      this.commitTxn()
      const idx = this.novels.findIndex((n) => n.id === novel.id)
      if (idx < 0) return
      this.novels.splice(idx, 1)
      delete this.history[novel.id]
      if (!this.novels.length) {
        const fresh = createNovel('未命名小说')
        this.novels.push(fresh)
      }
      const next = this.novels[Math.min(idx, this.novels.length - 1)]
      this.currentNovelId = next.id
      this.selection = null
      this.toast(`已删除《${novel.title}》`)
    },

    /* ---------------- 创建元素 ---------------- */

    addPerson(opts: { x?: number; y?: number; select?: boolean } = {}): string {
      const c = this.content
      if (!c) return ''
      const hasPos = typeof opts.x === 'number' && typeof opts.y === 'number'
      const person: PersonItem = {
        id: uid('per'),
        name: uniqueName('新人物', c.persons.map((p) => p.name)),
        role: c.roles.includes('配角') ? '配角' : c.roles[0] ?? '',
        identity: '',
        faction: '',
        description: '',
        color: nextPersonColor(c.persons.map((p) => p.color)),
        avatar: null,
        chartY: null,
      }
      this.transact(() => {
        c.persons.push(person)
        if (hasPos) {
          const block: PersonBlock = {
            id: uid('pb'),
            personId: person.id,
            x: opts.x as number,
            y: opts.y as number,
          }
          c.blocks.push(block)
          if (opts.select !== false) {
            this.selection = { kind: 'block', id: block.id }
            this.libraryTab = 'person'
            this.focusNameNonce += 1
          }
        } else if (opts.select !== false) {
          this.selection = { kind: 'person', id: person.id }
          this.libraryTab = 'person'
          this.focusNameNonce += 1
        }
      })
      return person.id
    },

    addEvent(
      opts: {
        x?: number
        y?: number
        timePointId?: string | null
        locationId?: string | null
        select?: boolean
      } = {},
    ): string {
      const c = this.content
      if (!c) return ''
      const n = c.events.length
      const x = opts.x ?? 120 + (n % 4) * 240
      const y = opts.y ?? 110 + Math.floor(n / 4) * 190
      const locationId = opts.locationId ?? null
      const ev: EventItem = {
        id: uid('ev'),
        name: uniqueName('新事件', c.events.map((e) => e.name)),
        description: '',
        timePointId: opts.timePointId ?? null,
        locationId,
        bgImage: null,
        color: nextEventColor(c.events.map((e) => e.color)),
        participants: [],
        eventLine: {
          x,
          y,
          width: EVENT_MIN_W,
          height: defaultEventHeight(0, Boolean(locationId)),
        },
      }
      ensureEventFits(ev)
      this.transact(() => {
        c.events.push(ev)
        if (locationId) {
          const loc = c.locations.find((l) => l.id === locationId)
          if (loc) ensureLocationFits(loc, c.events.filter((e) => e.locationId === loc.id).length)
        }
        if (opts.select !== false) {
          this.selection = { kind: 'event', id: ev.id }
          this.libraryTab = 'event'
          this.focusNameNonce += 1
        }
      })
      return ev.id
    },

    addLocation(
      opts: { x?: number; y?: number; mapX?: number; mapY?: number; select?: boolean } = {},
    ): string {
      const c = this.content
      if (!c) return ''
      const n = c.locations.length
      const hasPos = typeof opts.x === 'number' && typeof opts.y === 'number'
      const loc: LocationItem = {
        id: uid('loc'),
        name: uniqueName('新地点', c.locations.map((l) => l.name)),
        description: '',
        color: DEFAULT_LOCATION_COLOR,
        eventLine: hasPos ? { x: opts.x as number, y: opts.y as number } : null,
        map: {
          x: opts.mapX ?? 80 + (n % 3) * 340,
          y: opts.mapY ?? 90 + Math.floor(n / 3) * 260,
          width: LOC_MIN_W,
          height: LOC_MIN_H,
        },
      }
      this.transact(() => {
        c.locations.push(loc)
        if (opts.select !== false) {
          this.selection = { kind: 'location', id: loc.id }
          this.libraryTab = 'location'
          this.focusNameNonce += 1
        }
      })
      return loc.id
    },

    /** 把人物库中的人物放到事件线画布上：生成一个独立人物副本 */
    addBlock(personId: string, x: number, y: number, select = true, focusName = false): string {
      const c = this.content
      const person = c?.persons.find((p) => p.id === personId)
      if (!c || !person) return ''
      const block: PersonBlock = { id: uid('pb'), personId, x: Math.round(x), y: Math.round(y) }
      this.transact(() => {
        c.blocks.push(block)
        if (select) {
          this.selection = { kind: 'block', id: block.id }
          this.libraryTab = 'person'
          if (focusName) this.focusNameNonce += 1
        }
      })
      return block.id
    },

    moveBlock(blockId: string, x: number, y: number): void {
      const block = this.content?.blocks.find((b) => b.id === blockId)
      if (!block) return
      const nx = Math.round(x)
      const ny = Math.round(y)
      if (block.x === nx && block.y === ny) return
      this.transact(() => {
        block.x = nx
        block.y = ny
      })
    },

    removeBlock(blockId: string): void {
      const c = this.content
      if (!c) return
      if (!c.blocks.some((b) => b.id === blockId)) return
      this.transact(() => {
        c.blocks = c.blocks.filter((b) => b.id !== blockId)
        if (this.selection?.kind === 'block' && this.selection.id === blockId) this.selection = null
      })
    },

    addParticipant(eventId: string, personId: string): boolean {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      const person = c?.persons.find((p) => p.id === personId)
      if (!c || !ev || !person) return false
      if (ev.participants.some((p) => p.personId === personId)) return false
      const newId = uid('pt')
      this.transact(() => {
        ev.participants.push({ id: newId, personId, note: '', dx: 0, dy: 0 })
        ensureEventFits(ev)
        this.selection = { kind: 'participant', eventId, id: newId }
        this.libraryTab = 'person'
      })
      return true
    },

    /** 把画布独立人物副本拖进事件：副本变成事件内人物副本；事件已含同一人物时返回 false */
    moveBlockToEvent(blockId: string, eventId: string): boolean {
      const c = this.content
      const block = c?.blocks.find((b) => b.id === blockId)
      const ev = c?.events.find((e) => e.id === eventId)
      if (!c || !block || !ev) return false
      if (ev.participants.some((p) => p.personId === block.personId)) return false
      const newId = uid('pt')
      this.transact(() => {
        c.blocks = c.blocks.filter((b) => b.id !== blockId)
        ev.participants.push({ id: newId, personId: block.personId, note: '', dx: 0, dy: 0 })
        ensureEventFits(ev)
        this.selection = { kind: 'participant', eventId, id: newId }
        this.libraryTab = 'person'
      })
      return true
    },

    /** 把事件内的人物副本拖出事件：变成画布上的独立人物副本 */
    detachParticipantToBlock(eventId: string, participantId: string, x: number, y: number): string {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      const pt = ev?.participants.find((p) => p.id === participantId)
      if (!c || !ev || !pt) return ''
      const block: PersonBlock = {
        id: uid('pb'),
        personId: pt.personId,
        x: Math.round(x),
        y: Math.round(y),
      }
      this.transact(() => {
        ev.participants = ev.participants.filter((p) => p.id !== participantId)
        c.blocks.push(block)
        this.selection = { kind: 'block', id: block.id }
        this.libraryTab = 'person'
      })
      return block.id
    },

    /** 把事件内的人物副本拖进另一个事件；目标事件已有同一人物时返回 false */
    moveParticipantToEvent(fromEventId: string, participantId: string, toEventId: string): boolean {
      const c = this.content
      if (!c || fromEventId === toEventId) return false
      const from = c.events.find((e) => e.id === fromEventId)
      const to = c.events.find((e) => e.id === toEventId)
      const pt = from?.participants.find((p) => p.id === participantId)
      if (!from || !to || !pt) return false
      if (to.participants.some((p) => p.personId === pt.personId)) return false
      const newId = uid('pt')
      this.transact(() => {
        from.participants = from.participants.filter((p) => p.id !== participantId)
        to.participants.push({ id: newId, personId: pt.personId, note: pt.note, dx: 0, dy: 0 })
        ensureEventFits(to)
        this.selection = { kind: 'participant', eventId: to.id, id: newId }
        this.libraryTab = 'person'
      })
      return true
    },

    /** 调整事件内人物副本的偏移（在事件框内拖动） */
    moveParticipant(eventId: string, participantId: string, dx: number, dy: number): void {
      const ev = this.content?.events.find((e) => e.id === eventId)
      const pt = ev?.participants.find((p) => p.id === participantId)
      if (!ev || !pt) return
      const nx = Math.round(dx)
      const ny = Math.round(dy)
      if (pt.dx === nx && pt.dy === ny) return
      this.transact(() => {
        pt.dx = nx
        pt.dy = ny
      })
    },

    removeParticipant(eventId: string, participantId: string): void {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      if (!c || !ev) return
      this.transact(() => {
        ev.participants = ev.participants.filter((p) => p.id !== participantId)
        if (this.selection?.kind === 'participant' && this.selection.id === participantId) {
          this.selection = { kind: 'event', id: eventId }
        }
      })
    },

    /* ---------------- 复制 / 粘贴 ---------------- */

    /** 复制当前选中的元素；返回是否真的复制了内容 */
    copySelected(): boolean {
      const c = this.content
      const s = this.selection
      const novel = this.currentNovel
      if (!c || !s || !novel) return false
      let data: ClipboardData | null = null
      if (s.kind === 'person') {
        const p = c.persons.find((x) => x.id === s.id)
        if (p) data = { kind: 'person', item: deepClone(p), blockPos: null, sourceNovelId: novel.id }
      } else if (s.kind === 'block') {
        const b = (c.blocks ?? []).find((x) => x.id === s.id)
        const p = b ? c.persons.find((x) => x.id === b.personId) : null
        if (b && p) {
          data = {
            kind: 'person',
            item: deepClone(p),
            blockPos: { x: b.x, y: b.y },
            sourceNovelId: novel.id,
          }
        }
      } else if (s.kind === 'event') {
        const ev = c.events.find((x) => x.id === s.id)
        if (ev) data = { kind: 'event', item: deepClone(ev), sourceNovelId: novel.id }
      } else if (s.kind === 'location') {
        const loc = c.locations.find((x) => x.id === s.id)
        if (loc) data = { kind: 'location', item: deepClone(loc), sourceNovelId: novel.id }
      } else if (s.kind === 'timePoint') {
        const tp = c.timePoints.find((x) => x.id === s.id)
        if (tp) data = { kind: 'timePoint', item: deepClone(tp), sourceNovelId: novel.id }
      }
      if (!data) {
        this.toast('先选中人物、事件、地点或时间点，再按 Ctrl+C 复制')
        return false
      }
      this.clipboard = data
      const label =
        s.kind === 'block'
          ? '人物副本'
          : { person: '人物', event: '事件', location: '地点', timePoint: '时间点' }[data.kind]
      this.toast(`已复制${label}「${data.item.name}」`)
      return true
    },

    /** 把剪贴板里的元素复制一份到当前小说，并选中新副本 */
    pasteClipboard(): void {
      const c = this.content
      const novel = this.currentNovel
      if (!c || !novel) return
      const clip = this.clipboard
      if (!clip) {
        this.toast('剪贴板为空：先选中元素按 Ctrl+C 复制')
        return
      }
      if (clip.kind === 'person') {
        const src = clip.item
        const blockPos = clip.blockPos
        let blockSpot: { x: number; y: number } | null = null
        if (blockPos) {
          const occupied = [
            ...c.events.map((e) => ({
              x: e.eventLine.x,
              y: e.eventLine.y,
              width: e.eventLine.width,
              height: e.eventLine.height,
            })),
            ...(c.blocks ?? []).map((b) => ({
              x: b.x,
              y: b.y,
              width: PERSON_BLOCK_W,
              height: PERSON_BLOCK_H,
            })),
          ]
          blockSpot = findFreeSpot(
            blockPos.x + PERSON_BLOCK_W + PLACE_GAP,
            blockPos.y,
            PERSON_BLOCK_W,
            PERSON_BLOCK_H,
            occupied,
          )
        }
        const person: PersonItem = {
          ...deepClone(src),
          id: uid('per'),
          name: uniqueName(`${src.name} 副本`, c.persons.map((p) => p.name)),
          chartY: null,
        }
        this.transact(() => {
          c.persons.push(person)
          if (blockSpot) {
            const block: PersonBlock = {
              id: uid('pb'),
              personId: person.id,
              x: blockSpot.x,
              y: blockSpot.y,
            }
            c.blocks.push(block)
            this.selection = { kind: 'block', id: block.id }
          } else {
            this.selection = { kind: 'person', id: person.id }
          }
          this.libraryTab = 'person'
        })
        this.toast(`已粘贴人物「${person.name}」`)
        return
      }

      if (clip.kind === 'event') {
        const src = clip.item
        const dropped: string[] = []
        const participants = src.participants.filter((p) => c.persons.some((pp) => pp.id === p.personId))
        if (participants.length < src.participants.length) dropped.push('人物')
        let timePointId = src.timePointId
        if (timePointId && !c.timePoints.some((t) => t.id === timePointId)) {
          timePointId = null
          dropped.push('时间点')
        }
        let locationId = src.locationId
        if (locationId && !c.locations.some((l) => l.id === locationId)) {
          locationId = null
          dropped.push('地点')
        }
        const ev: EventItem = {
          ...deepClone(src),
          id: uid('ev'),
          name: uniqueName(`${src.name} 副本`, c.events.map((e) => e.name)),
          timePointId,
          locationId,
          participants: participants.map((p) => ({ ...p, id: uid('pt') })),
          eventLine: { ...src.eventLine },
        }
        ensureEventFits(ev)
        const occupiedEvents = [
          ...c.events.map((e) => ({
            x: e.eventLine.x,
            y: e.eventLine.y,
            width: e.eventLine.width,
            height: e.eventLine.height,
          })),
          ...(c.blocks ?? []).map((b) => ({
            x: b.x,
            y: b.y,
            width: PERSON_BLOCK_W,
            height: PERSON_BLOCK_H,
          })),
        ]
        const spot = findFreeSpot(
          src.eventLine.x + src.eventLine.width + PLACE_GAP,
          src.eventLine.y,
          ev.eventLine.width,
          ev.eventLine.height,
          occupiedEvents,
        )
        ev.eventLine.x = spot.x
        ev.eventLine.y = spot.y
        this.transact(() => {
          c.events.push(ev)
          if (locationId) {
            const loc = c.locations.find((l) => l.id === locationId)
            if (loc) ensureLocationFits(loc, c.events.filter((e) => e.locationId === loc.id).length)
          }
          this.selection = { kind: 'event', id: ev.id }
          this.libraryTab = 'event'
        })
        const tail = dropped.length ? `（当前小说缺少对应的${dropped.join('/')}，已忽略）` : ''
        this.toast(`已粘贴事件「${ev.name}」${tail}`)
        return
      }

      if (clip.kind === 'location') {
        const src = clip.item
        const spot = findFreeSpot(
          src.map.x + src.map.width + PLACE_GAP,
          src.map.y,
          src.map.width,
          src.map.height,
          c.locations.map((l) => ({
            x: l.map.x,
            y: l.map.y,
            width: l.map.width,
            height: l.map.height,
          })),
        )
        const loc: LocationItem = {
          ...deepClone(src),
          id: uid('loc'),
          name: uniqueName(`${src.name} 副本`, c.locations.map((l) => l.name)),
          eventLine: src.eventLine ? { ...src.eventLine } : null,
          map: { ...src.map, x: spot.x, y: spot.y },
        }
        this.transact(() => {
          c.locations.push(loc)
          this.selection = { kind: 'location', id: loc.id }
          this.libraryTab = 'location'
        })
        this.toast(`已粘贴地点「${loc.name}」`)
        return
      }

      const src = clip.item
      const tp: TimePoint = {
        id: uid('tp'),
        name: uniqueName(`${src.name} 副本`, c.timePoints.map((t) => t.name)),
        value: src.value,
        gapBefore: null,
      }
      this.transact(() => {
        c.timePoints = sortTimePoints([...c.timePoints, tp])
        this.selection = { kind: 'timePoint', id: tp.id }
      })
      this.toast(`已粘贴时间点「${tp.name}」`)
    },

    /* ---------------- 删除 ---------------- */

    deleteSelected(): void {
      const c = this.content
      const s = this.selection
      if (!c || !s) return
      if (s.kind === 'person') {
        this.transact(() => {
          c.persons = c.persons.filter((p) => p.id !== s.id)
          c.blocks = (c.blocks ?? []).filter((b) => b.personId !== s.id)
          for (const ev of c.events) {
            ev.participants = ev.participants.filter((p) => p.personId !== s.id)
          }
          this.selection = null
        })
      } else if (s.kind === 'block') {
        this.removeBlock(s.id)
      } else if (s.kind === 'event') {
        this.transact(() => {
          c.events = c.events.filter((e) => e.id !== s.id)
          c.links = (c.links ?? []).filter((l) => l.from !== s.id && l.to !== s.id)
          this.selection = null
        })
      } else if (s.kind === 'link') {
        this.deleteLink(s.id)
      } else if (s.kind === 'location') {
        this.transact(() => {
          c.locations = c.locations.filter((l) => l.id !== s.id)
          for (const ev of c.events) {
            if (ev.locationId === s.id) ev.locationId = null
          }
          this.selection = null
        })
      } else if (s.kind === 'participant') {
        this.removeParticipant(s.eventId, s.id)
      } else if (s.kind === 'timePoint') {
        this.deleteTimePoint(s.id)
      }
    },

    deleteEvent(eventId: string): void {
      const c = this.content
      if (!c) return
      this.transact(() => {
        c.events = c.events.filter((e) => e.id !== eventId)
        c.links = (c.links ?? []).filter((l) => l.from !== eventId && l.to !== eventId)
        if (this.selection?.kind === 'event' && this.selection.id === eventId) this.selection = null
        if (this.selection?.kind === 'link') {
          const link = (c.links ?? []).find((l) => l.id === this.selection!.id)
          if (!link) this.selection = null
        }
        if (this.selection?.kind === 'participant' && this.selection.eventId === eventId) {
          this.selection = null
        }
      })
    },

    deleteLocation(locationId: string): void {
      const c = this.content
      if (!c) return
      this.transact(() => {
        c.locations = c.locations.filter((l) => l.id !== locationId)
        for (const ev of c.events) {
          if (ev.locationId === locationId) ev.locationId = null
        }
        if (this.selection?.kind === 'location' && this.selection.id === locationId) {
          this.selection = null
        }
      })
    },

    /* ---------------- 事件的同步字段 ---------------- */

    setEventTime(eventId: string, timePointId: string | null): void {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      if (!c || !ev) return
      if (timePointId && !c.timePoints.some((t) => t.id === timePointId)) return
      if (ev.timePointId === timePointId) return
      this.transact(() => {
        ev.timePointId = timePointId
      })
    },

    setEventLocation(eventId: string, locationId: string | null): void {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      if (!c || !ev) return
      if (locationId && !c.locations.some((l) => l.id === locationId)) return
      if (ev.locationId === locationId) return
      this.transact(() => {
        ev.locationId = locationId
        ensureEventFits(ev)
        if (locationId) {
          const loc = c.locations.find((l) => l.id === locationId)
          if (loc) ensureLocationFits(loc, c.events.filter((e) => e.locationId === loc.id).length)
        }
      })
    },

    /* ---------------- 时间点 ---------------- */

    addTimePoint(rawName: string, value: number | null, select = true): string {
      const c = this.content
      if (!c) return ''
      const name = uniqueName(rawName.trim() || '时间点', c.timePoints.map((t) => t.name))
      const tp: TimePoint = { id: uid('tp'), name, value, gapBefore: null }
      this.transact(() => {
        c.timePoints = sortTimePoints([...c.timePoints, tp])
        if (select) this.selection = { kind: 'timePoint', id: tp.id }
      })
      return tp.id
    },

    /** 为事件新建时间点并立即赋值（同一撤销事务内完成）；失败返回 null */
    addTimePointForEvent(eventId: string, rawName: string, value: number | null): { id: string; name: string } | null {
      const c = this.content
      const ev = c?.events.find((e) => e.id === eventId)
      if (!c || !ev) return null
      const name = uniqueName(rawName.trim() || '时间点', c.timePoints.map((t) => t.name))
      const tp: TimePoint = { id: uid('tp'), name, value, gapBefore: null }
      this.transact(() => {
        c.timePoints = sortTimePoints([...c.timePoints, tp])
        ev.timePointId = tp.id
      })
      return { id: tp.id, name }
    },

    setTimePointName(id: string, name: string): void {
      const tp = this.content?.timePoints.find((t) => t.id === id)
      if (!tp) return
      tp.name = name
    },

    setTimePointValue(id: string, value: number | null): void {
      const c = this.content
      const tp = c?.timePoints.find((t) => t.id === id)
      if (!c || !tp) return
      if (tp.value === value) return
      this.transact(() => {
        tp.value = value
        tp.gapBefore = null
        c.timePoints = sortTimePoints(c.timePoints)
      })
    },

    resetTimePointGaps(): void {
      const c = this.content
      if (!c) return
      this.transact(() => {
        for (const tp of c.timePoints) tp.gapBefore = null
      })
    },

    /** 拖动时间点时实时写入新的左右间距（调用方负责事务） */
    applyMarkerGaps(index: number, currentGap: number, nextGap: number | null): void {
      const c = this.content
      if (!c) return
      const ordered = resolveTimePoints(c.timePoints)
      const cur = ordered[index]
      if (!cur) return
      const curTp = c.timePoints.find((t) => t.id === cur.id)
      if (curTp) curTp.gapBefore = Math.max(20, Math.round(currentGap))
      if (nextGap !== null) {
        const nxt = ordered[index + 1]
        const nxtTp = nxt ? c.timePoints.find((t) => t.id === nxt.id) : undefined
        if (nxtTp) nxtTp.gapBefore = Math.max(20, Math.round(nextGap))
      }
    },

    deleteTimePoint(timePointId: string): void {
      const c = this.content
      if (!c) return
      this.transact(() => {
        c.timePoints = c.timePoints.filter((t) => t.id !== timePointId)
        for (const ev of c.events) {
          if (ev.timePointId === timePointId) ev.timePointId = null
        }
        if (this.selection?.kind === 'timePoint' && this.selection.id === timePointId) {
          this.selection = null
        }
      })
    },

    /* ---------------- 人物头像 / 事件底图 / 因果连线 ---------------- */

    setPersonAvatar(personId: string, dataUrl: string | null): void {
      const person = this.content?.persons.find((p) => p.id === personId)
      if (!person || person.avatar === dataUrl) return
      this.transact(() => {
        person.avatar = dataUrl
      })
    },

    setEventBgImage(eventId: string, dataUrl: string | null): void {
      const ev = this.content?.events.find((e) => e.id === eventId)
      if (!ev || ev.bgImage === dataUrl) return
      this.transact(() => {
        ev.bgImage = dataUrl
      })
    },

    /** 设置事件主题色（该事件接出的因果线；无底图时也作用于事件框） */
    setEventColor(eventId: string, color: string): void {
      const ev = this.content?.events.find((e) => e.id === eventId)
      const hex = asHexColor(color)
      if (!ev || !hex || ev.color === hex) return
      this.transact(() => {
        ev.color = hex
      })
    },

    /** 设置地点在地图线上的指针颜色 */
    setLocationColor(locationId: string, color: string): void {
      const loc = this.content?.locations.find((l) => l.id === locationId)
      const hex = asHexColor(color)
      if (!loc || !hex || loc.color === hex) return
      this.transact(() => {
        loc.color = hex
      })
    },

    /** 从事件的接出点连向另一个事件的接入点；返回是否新建成功 */
    addEventLink(fromId: string, toId: string): boolean {
      const c = this.content
      if (!c || !fromId || !toId || fromId === toId) return false
      if (!c.events.some((e) => e.id === fromId) || !c.events.some((e) => e.id === toId)) return false
      if (!c.links) c.links = []
      if (c.links.some((l) => l.from === fromId && l.to === toId)) return false
      const link: EventLink = { id: uid('ln'), from: fromId, to: toId }
      this.transact(() => {
        c.links.push(link)
      })
      return true
    },

    deleteLink(linkId: string): void {
      const c = this.content
      if (!c) return
      this.transact(() => {
        c.links = (c.links ?? []).filter((l) => l.id !== linkId)
        if (this.selection?.kind === 'link' && this.selection.id === linkId) this.selection = null
      })
    },

    /* ---------------- 人物线 ---------------- */

    setPersonChartY(personId: string, y: number | null): void {
      const person = this.content?.persons.find((p) => p.id === personId)
      if (!person) return
      person.chartY = y
    },

    /* ---------------- 地图底图 ---------------- */

    setMapImage(image: MapImage | null): void {
      const novel = this.currentNovel
      if (!novel) return
      novel.mapImage = image
      novel.updatedAt = Date.now()
    },

    /* ---------------- 导入 / 导出 ---------------- */

    /** 导出当前选中的小说（或指定 id 的小说）为单本 JSON；其他浏览器导入后直接打开的就是这一本 */
    exportJson(novelId?: string): string {
      if (this.activeTxn) this.commitTxn()
      const target = novelId ? this.novels.find((n) => n.id === novelId) : this.currentNovel
      if (!target) throw new Error('没有可导出的小说')
      const bundle: ExportBundle = {
        format: 'watervein',
        version: 1,
        exportedAt: new Date().toISOString(),
        novels: [target],
      }
      return JSON.stringify(bundle, null, 2)
    },

    /** 导出整库（全部小说）作为备份 */
    exportAllJson(): string {
      if (this.activeTxn) this.commitTxn()
      if (!this.novels.length) throw new Error('没有可导出的小说')
      const bundle: ExportBundle = {
        format: 'watervein',
        version: 1,
        exportedAt: new Date().toISOString(),
        novels: this.novels,
      }
      return JSON.stringify(bundle, null, 2)
    },

    importJson(text: string): number {
      let parsed: any
      try {
        parsed = JSON.parse(text)
      } catch {
        throw new Error('文件不是有效的 JSON')
      }
      if (!parsed || parsed.format !== 'watervein' || !Array.isArray(parsed.novels)) {
        throw new Error('不是水脉的备份文件')
      }
      this.commitTxn()
      const imported: Novel[] = parsed.novels.map((raw: any) => normalizeNovel(raw, true))
      if (!imported.length) throw new Error('备份里没有小说数据')
      const titles = this.novels.map((n) => n.title)
      const ids = new Set(this.novels.map((n) => n.id))
      for (const n of imported) {
        if (!n.id || ids.has(n.id)) n.id = uid('novel')
        ids.add(n.id)
        n.title = uniqueName(n.title, titles)
        titles.push(n.title)
        n.updatedAt = Date.now()
        this.novels.push(n)
      }
      // 导入后直接打开导入的第一本（单本导出时就是刚导出的那一本）
      this.currentNovelId = imported[0].id
      this.selection = null
      this.toast(
        imported.length === 1 ? `已导入并打开《${imported[0].title}》` : `已导入 ${imported.length} 部小说，当前打开《${imported[0].title}》`,
      )
      return imported.length
    },
  },
})
