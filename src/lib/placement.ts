export interface RectBox {
  x: number
  y: number
  width: number
  height: number
}

/** 自动落位时与已有元素保留的间距 */
export const PLACE_GAP = 28
/** 事件线独立人物块尺寸（与 style.css 的 .canvas-person 保持一致） */
export const PERSON_BLOCK_W = 88
export const PERSON_BLOCK_H = 68

/**
 * 在期望落点附近找一个不与 occupied 中任何矩形重叠的位置。
 * 思路：分别尝试“沿同一行往右顺延”和“沿同一列往下顺延”，
 * 哪个离期望落点更近就用哪个，让副本尽量贴近原元素且排布成行/列。
 */
export function findFreeSpot(
  desiredX: number,
  desiredY: number,
  width: number,
  height: number,
  occupied: RectBox[],
  gap = PLACE_GAP,
): { x: number; y: number } {
  const colliding = (x: number, y: number): RectBox[] =>
    occupied.filter(
      (r) =>
        x < r.x + r.width + gap &&
        x + width + gap > r.x &&
        y < r.y + r.height + gap &&
        y + height + gap > r.y,
    )
  if (!occupied.length || !colliding(desiredX, desiredY).length) {
    return { x: Math.round(desiredX), y: Math.round(desiredY) }
  }
  // 同一行向右顺延
  let x = desiredX
  let hits = colliding(x, desiredY)
  while (hits.length) {
    for (const r of hits) x = Math.max(x, r.x + r.width + gap)
    hits = colliding(x, desiredY)
  }
  const right = { x: Math.round(x), y: Math.round(desiredY) }
  // 同一列向下顺延
  let y = desiredY
  hits = colliding(desiredX, y)
  while (hits.length) {
    for (const r of hits) y = Math.max(y, r.y + r.height + gap)
    hits = colliding(desiredX, y)
  }
  const below = { x: Math.round(desiredX), y: Math.round(y) }
  const distRight = right.x - desiredX
  const distBelow = below.y - desiredY
  return distRight <= distBelow ? right : below
}
