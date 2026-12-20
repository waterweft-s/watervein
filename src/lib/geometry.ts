import type { EventItem, LocationItem } from '../types'

/* ---------------- 事件线：事件容器 ---------------- */

export const EVENT_MIN_W = 176
export const EVENT_MIN_H = 84
export const EVENT_PAD = 10
export const CHIP_W = 58
export const CHIP_H = 64
export const CHIP_GAP = 8
/** 地址地点标签占用的高度（行高 + 间距） */
export const EVENT_LOC_H = 18

export function eventCols(width: number): number {
  const inner = Math.max(CHIP_W, width - EVENT_PAD * 2)
  return Math.max(1, Math.floor((inner + CHIP_GAP) / (CHIP_W + CHIP_GAP)))
}

export function eventMinHeight(width: number, count: number, hasLocation: boolean): number {
  const cols = eventCols(width)
  const rows = Math.max(1, Math.ceil(Math.max(count, 1) / cols))
  const header = hasLocation ? EVENT_LOC_H : 0
  const content = rows * CHIP_H + (rows - 1) * CHIP_GAP
  return Math.max(EVENT_MIN_H, EVENT_PAD * 2 + header + content)
}

/** 事件变大以包住内容（只增不减） */
export function ensureEventFits(ev: EventItem): void {
  const hasLoc = Boolean(ev.locationId)
  ev.eventLine.width = Math.max(ev.eventLine.width, EVENT_MIN_W)
  const minH = eventMinHeight(ev.eventLine.width, ev.participants.length, hasLoc)
  if (ev.eventLine.height < minH) ev.eventLine.height = minH
}

export function defaultEventHeight(count: number, hasLocation: boolean): number {
  return eventMinHeight(EVENT_MIN_W, count, hasLocation)
}

/* ---------------- 地图线：地点容器 ---------------- */

export const LOC_PAD = 12
/** 地点框顶部标题栏占用的高度 */
export const LOC_HEAD = 34
export const MAP_EVENT_W = 132
export const MAP_EVENT_H = 46
export const LOC_GAP = 8
export const LOC_MIN_W = 300
export const LOC_MIN_H = 112

export function locationCols(width: number): number {
  const inner = Math.max(MAP_EVENT_W, Math.max(width, LOC_MIN_W) - LOC_PAD * 2)
  return Math.max(1, Math.floor((inner + LOC_GAP) / (MAP_EVENT_W + LOC_GAP)))
}

export function locationMinHeight(width: number, count: number): number {
  if (count <= 0) return LOC_MIN_H
  const cols = locationCols(width)
  const rows = Math.ceil(count / cols)
  return Math.max(LOC_MIN_H, LOC_HEAD + LOC_PAD * 2 + rows * MAP_EVENT_H + (rows - 1) * LOC_GAP)
}

export function ensureLocationFits(loc: LocationItem, eventCount: number): void {
  loc.map.width = Math.max(loc.map.width, LOC_MIN_W)
  const minH = locationMinHeight(loc.map.width, eventCount)
  if (loc.map.height < minH) loc.map.height = minH
}

export function locationChildPositions(count: number, width: number): { x: number; y: number }[] {
  const cols = locationCols(width)
  const out: { x: number; y: number }[] = []
  for (let i = 0; i < count; i += 1) {
    out.push({
      x: LOC_PAD + (i % cols) * (MAP_EVENT_W + LOC_GAP),
      y: LOC_HEAD + LOC_PAD + Math.floor(i / cols) * (MAP_EVENT_H + LOC_GAP),
    })
  }
  return out
}
