import type { ResolvedTimePoint, TimePoint } from '../types'
import { clamp } from './utils'

/** 自动间距：数值差最小的一段至少 200px */
export const MIN_AUTO_GAP = 200
/** 手动拖动时间点时允许的最小间距（内容像素） */
export const MIN_MARKER_GAP = 110
/** 没有数值的时间点之间、或无法按数值计算时的默认间距 */
export const DEFAULT_GAP = 220

/** 数值时间点按数值升序在前；无数值的时间点按创建顺序在后 */
export function sortTimePoints(points: TimePoint[]): TimePoint[] {
  return points
    .map((p, index) => ({ p, index }))
    .sort((a, b) => {
      const an = a.p.value !== null
      const bn = b.p.value !== null
      if (an && bn) {
        const d = (a.p.value as number) - (b.p.value as number)
        if (d !== 0) return d
      } else if (an !== bn) {
        return an ? -1 : 1
      }
      return a.index - b.index
    })
    .map((x) => x.p)
}

function autoScale(points: TimePoint[]): number | null {
  const values = points
    .filter((p) => p.value !== null)
    .map((p) => p.value as number)
    .sort((a, b) => a - b)
  const diffs: number[] = []
  for (let i = 1; i < values.length; i += 1) {
    const d = values[i] - values[i - 1]
    if (d > 0) diffs.push(d)
  }
  if (!diffs.length) return null
  return MIN_AUTO_GAP / Math.min(...diffs)
}

/**
 * 计算每个时间点的横坐标（内容像素）。
 * gapBefore = null 时按数值差比例自动计算；手动拖过的间距保存为显式像素值。
 */
export function resolveTimePoints(input: TimePoint[]): ResolvedTimePoint[] {
  const points = sortTimePoints(input)
  const scale = autoScale(points)
  const out: ResolvedTimePoint[] = []
  let prev: TimePoint | null = null
  let x = 0
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i]
    let gap = 0
    if (i > 0) {
      if (p.gapBefore !== null) {
        gap = Math.max(20, p.gapBefore)
      } else if (p.value !== null && prev !== null && prev.value !== null) {
        const diff = Math.max(0, p.value - prev.value)
        gap = Math.max(MIN_AUTO_GAP, scale === null ? MIN_AUTO_GAP : diff * scale)
      } else {
        gap = DEFAULT_GAP
      }
      x += gap
    }
    out.push({ ...p, x, gap })
    prev = p
  }
  return out
}

/**
 * 拖动第 index 个时间点 delta 像素时，计算新的左右间距。
 * 只改动它与相邻点的两个间距，后续时间点位置保持不变。
 */
export function markerDragGaps(
  resolved: ResolvedTimePoint[],
  index: number,
  delta: number,
): { currentGap: number; nextGap: number | null } | null {
  if (index <= 0 || index >= resolved.length) return null
  const current = resolved[index].gap
  const hasNext = index + 1 < resolved.length
  const next = hasNext ? resolved[index + 1].gap : null

  const minDelta = MIN_MARKER_GAP - current
  const maxDelta = hasNext ? (next as number) - MIN_MARKER_GAP : Number.POSITIVE_INFINITY
  if (minDelta > maxDelta) return null
  const d = clamp(delta, minDelta, maxDelta)
  if (Math.abs(d) < 0.01) return null

  return {
    currentGap: current + d,
    nextGap: hasNext ? (next as number) - d : null,
  }
}
