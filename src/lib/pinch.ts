import { onMounted, onUnmounted, ref, type Ref } from 'vue'

export interface PinchMove {
  /** 相对双指落下时的缩放倍率 */
  scale: number
  /** 双指中点相对初始位置的位移 */
  dx: number
  dy: number
  /** 当前双指中点（视口坐标） */
  clientX: number
  clientY: number
  /** 双指刚落下时的中点（视口坐标） */
  startClientX: number
  startClientY: number
}

export interface PinchOptions {
  onStart?: () => void
  onMove: (p: PinchMove) => void
  onEnd?: () => void
}

/**
 * 双指捏合缩放 / 平移手势。
 * 在 root 上以捕获阶段监听 pointerdown，保证先于元素自身的拖拽逻辑拿到第二根手指。
 */
export function usePinch(rootEl: Ref<HTMLElement | null>, opts: PinchOptions) {
  const pinching = ref(false)
  /** 一旦进入双指手势，直到所有手指离开前都为 true，期间视图应忽略单指拖拽 */
  const locked = ref(false)
  const pts = new Map<number, { x: number; y: number }>()
  let startDist = 1
  let startMid = { x: 0, y: 0 }
  let endPending = false

  function twoPts(): [{ x: number; y: number }, { x: number; y: number }] {
    const arr = Array.from(pts.values())
    return [arr[0], arr[1]]
  }

  function onDown(e: PointerEvent): void {
    if (e.pointerType !== 'touch') return
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.size === 2 && !pinching.value) {
      const [a, b] = twoPts()
      startDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
      startMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      locked.value = true
      pinching.value = true
      endPending = false
      opts.onStart?.()
    }
  }

  function onMove(e: PointerEvent): void {
    if (!pts.has(e.pointerId)) return
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!pinching.value || pts.size < 2) return
    const [a, b] = twoPts()
    const dist = Math.hypot(a.x - b.x, a.y - b.y)
    const midX = (a.x + b.x) / 2
    const midY = (a.y + b.y) / 2
    opts.onMove({
      scale: dist / startDist,
      dx: midX - startMid.x,
      dy: midY - startMid.y,
      clientX: midX,
      clientY: midY,
      startClientX: startMid.x,
      startClientY: startMid.y,
    })
  }

  function onUp(e: PointerEvent): void {
    if (!pts.has(e.pointerId)) return
    // 双指中有一指先离开：结束本次捏合，但保持锁定直到最后一指抬起
    if (pinching.value && pts.size <= 2) {
      const wasTwo = pts.size === 2
      pts.delete(e.pointerId)
      if (wasTwo) {
        pinching.value = false
        endPending = true
        opts.onEnd?.()
      }
    } else {
      pts.delete(e.pointerId)
    }
    if (pts.size === 0) {
      locked.value = false
      endPending = false
    }
  }

  onMounted(() => {
    const el = rootEl.value
    if (!el) return
    el.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  })

  onUnmounted(() => {
    const el = rootEl.value
    if (el) el.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    pts.clear()
  })

  void endPending

  return { pinching, locked }
}
