import type {
  EventItem,
  EventLink,
  LocationItem,
  MapImage,
  Novel,
  NovelContent,
  Participant,
  PersonBlock,
  PersonItem,
  TimePoint,
} from '../types'
import { DEFAULT_LOCATION_COLOR, EVENT_PALETTE, asHexColor, nextPersonColor, uid } from '../lib/utils'
import { sortTimePoints } from '../lib/time'
import {
  EVENT_MIN_W,
  LOC_MIN_H,
  LOC_MIN_W,
  defaultEventHeight,
  ensureEventFits,
  ensureLocationFits,
} from '../lib/geometry'

export const DEFAULT_ROLES = ['主角', '配角', '反派', 'BOSS']

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function asFinite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function asFiniteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function emptyContent(): NovelContent {
  return {
    persons: [],
    blocks: [],
    events: [],
    locations: [],
    timePoints: [],
    roles: [...DEFAULT_ROLES],
    links: [],
  }
}

function asImageDataUrl(v: unknown): string | null {
  return typeof v === 'string' && v.startsWith('data:image/') ? v : null
}

function normalizeLink(raw: any): EventLink | null {
  const from = asString(raw?.from)
  const to = asString(raw?.to)
  if (!from || !to || from === to) return null
  return { id: asString(raw?.id) || uid('ln'), from, to }
}

function normalizePerson(raw: any, index: number): PersonItem {
  return {
    id: asString(raw?.id) || uid('per'),
    name: asString(raw?.name, '未命名人物'),
    role: asString(raw?.role, '配角'),
    identity: asString(raw?.identity),
    faction: asString(raw?.faction),
    description: asString(raw?.description),
    color: asString(raw?.color) || nextPersonColor([]) || ['#3f7f9e', '#c57a5c', '#58927a'][index % 3],
    avatar: asImageDataUrl(raw?.avatar),
    chartY: asFiniteOrNull(raw?.chartY),
  }
}

function normalizeParticipant(raw: any): Participant {
  return {
    id: asString(raw?.id) || uid('pt'),
    personId: asString(raw?.personId),
    note: asString(raw?.note),
    dx: asFinite(raw?.dx, 0),
    dy: asFinite(raw?.dy, 0),
  }
}

function normalizeEvent(raw: any, index: number): EventItem {
  const pos = raw?.eventLine
  const ev: EventItem = {
    id: asString(raw?.id) || uid('ev'),
    name: asString(raw?.name, '未命名事件'),
    description: asString(raw?.description),
    timePointId: raw?.timePointId ? asString(raw.timePointId) : null,
    locationId: raw?.locationId ? asString(raw.locationId) : null,
    bgImage: asImageDataUrl(raw?.bgImage),
    color: asHexColor(raw?.color) ?? EVENT_PALETTE[index % EVENT_PALETTE.length],
    participants: Array.isArray(raw?.participants) ? raw.participants.map(normalizeParticipant) : [],
    eventLine: {
      x: asFinite(pos?.x, 120 + (index % 4) * 240),
      y: asFinite(pos?.y, 110 + Math.floor(index / 4) * 190),
      width: asFinite(pos?.width, EVENT_MIN_W),
      height: asFinite(pos?.height, defaultEventHeight(0, false)),
    },
  }
  ensureEventFits(ev)
  return ev
}

function normalizeLocation(raw: any, index: number): LocationItem {
  const eventLine =
    raw && raw.eventLine && Number.isFinite(raw.eventLine.x) && Number.isFinite(raw.eventLine.y)
      ? { x: raw.eventLine.x, y: raw.eventLine.y }
      : null
  const map = raw?.map
  return {
    id: asString(raw?.id) || uid('loc'),
    name: asString(raw?.name, '未命名地点'),
    description: asString(raw?.description),
    color: asHexColor(raw?.color) ?? DEFAULT_LOCATION_COLOR,
    eventLine,
    map: {
      x: asFinite(map?.x, 80 + (index % 3) * 340),
      y: asFinite(map?.y, 90 + Math.floor(index / 3) * 260),
      width: Math.max(asFinite(map?.width, LOC_MIN_W), LOC_MIN_W),
      height: Math.max(asFinite(map?.height, LOC_MIN_H), LOC_MIN_H),
    },
  }
}

function normalizeTimePoint(raw: any): TimePoint {
  return {
    id: asString(raw?.id) || uid('tp'),
    name: asString(raw?.name, '时间点'),
    value: asFiniteOrNull(raw?.value),
    gapBefore: asFiniteOrNull(raw?.gapBefore),
  }
}

export function normalizeContent(raw: any): NovelContent {
  const persons: PersonItem[] = Array.isArray(raw?.persons) ? raw.persons.map(normalizePerson) : []
  const personIds = new Set(persons.map((p) => p.id))
  const blocks: PersonBlock[] = []
  const seenBlockIds = new Set<string>()
  if (Array.isArray(raw?.blocks)) {
    for (const r of raw.blocks) {
      const personId = asString(r?.personId)
      if (!personIds.has(personId)) continue
      if (!Number.isFinite(r?.x) || !Number.isFinite(r?.y)) continue
      let id = asString(r?.id) || uid('pb')
      if (seenBlockIds.has(id)) id = uid('pb')
      seenBlockIds.add(id)
      blocks.push({ id, personId, x: r.x, y: r.y })
    }
  }
  // 兼容旧数据：旧版把画布独立人物位置存在 person.eventLine 上，迁移为独立副本
  if (Array.isArray(raw?.persons)) {
    raw.persons.forEach((rp: any, i: number) => {
      const pos = rp?.eventLine
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return
      const personId = persons[i]?.id
      if (!personId || blocks.some((b) => b.personId === personId)) return
      let id = uid('pb')
      while (seenBlockIds.has(id)) id = uid('pb')
      seenBlockIds.add(id)
      blocks.push({ id, personId, x: pos.x, y: pos.y })
    })
  }
  const events: EventItem[] = Array.isArray(raw?.events) ? raw.events.map(normalizeEvent) : []
  const locations: LocationItem[] = Array.isArray(raw?.locations) ? raw.locations.map(normalizeLocation) : []
  const timePoints: TimePoint[] = Array.isArray(raw?.timePoints) ? raw.timePoints.map(normalizeTimePoint) : []
  const roles =
    Array.isArray(raw?.roles) && raw.roles.length
      ? raw.roles.filter((r: unknown) => typeof r === 'string')
      : [...DEFAULT_ROLES]
  if (!roles.length) roles.push(...DEFAULT_ROLES)

  const locationIds = new Set(locations.map((l) => l.id))
  const timeIds = new Set(timePoints.map((t) => t.id))
  for (const ev of events) {
    if (ev.timePointId && !timeIds.has(ev.timePointId)) ev.timePointId = null
    if (ev.locationId && !locationIds.has(ev.locationId)) ev.locationId = null
    ev.participants = ev.participants.filter((p) => personIds.has(p.personId))
  }
  for (const loc of locations) {
    const count = events.filter((e) => e.locationId === loc.id).length
    ensureLocationFits(loc, count)
  }
  const eventIds = new Set(events.map((e) => e.id))
  const links: EventLink[] = []
  const seenPairs = new Set<string>()
  if (Array.isArray(raw?.links)) {
    for (const r of raw.links) {
      const link = normalizeLink(r)
      if (!link) continue
      if (!eventIds.has(link.from) || !eventIds.has(link.to)) continue
      const key = `${link.from}->${link.to}`
      if (seenPairs.has(key)) continue
      seenPairs.add(key)
      links.push(link)
    }
  }
  return { persons, blocks, events, locations, timePoints: sortTimePoints(timePoints), roles, links }
}

function normalizeMapImage(raw: any): MapImage | null {
  if (!raw || typeof raw.dataUrl !== 'string') return null
  if (!raw.dataUrl.startsWith('data:image/')) return null
  return {
    dataUrl: raw.dataUrl,
    width: Math.max(1, asFinite(raw.width, 1000)),
    height: Math.max(1, asFinite(raw.height, 700)),
    fileName: asString(raw.fileName, '地图'),
  }
}

export function normalizeNovel(raw: any, forceNewId = false): Novel {
  const now = Date.now()
  return {
    id: forceNewId || !raw?.id ? uid('novel') : String(raw.id),
    title: asString(raw?.title, '未命名小说'),
    content: normalizeContent(raw?.content),
    mapImage: normalizeMapImage(raw?.mapImage),
    createdAt: asFinite(raw?.createdAt, now),
    updatedAt: asFinite(raw?.updatedAt, now),
  }
}

export function createNovel(title: string): Novel {
  const now = Date.now()
  return {
    id: uid('novel'),
    title,
    content: emptyContent(),
    mapImage: null,
    createdAt: now,
    updatedAt: now,
  }
}
