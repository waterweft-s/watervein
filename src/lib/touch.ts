/**
 * 移动端「轻点 vs 长按」全局判定。
 *
 * 规则：移动端属性面板只允许「轻点」（按下后很快抬起）呼出；
 * 按住超过 TAP_MAX_MS 再松手、或已进入长按（视图 300ms 长按 / 合成右键）都不弹面板。
 *
 * 用捕获阶段的 window pointerdown 记录按下时刻——元素自己的 pointerdown 里
 * 常会 stopPropagation()，冒泡监听收不到，但捕获阶段一定先到。
 */
export const TAP_MAX_MS = 380

let downAt = 0
let longPressFlag = false

let lastPointerType = 'mouse'

function onDown(e: PointerEvent): void {
  if (e.pointerType) lastPointerType = e.pointerType
  if (e.pointerType !== 'touch') return
  if (!e.isPrimary) return
  downAt = Date.now()
  longPressFlag = false
}

function onCancel(e: PointerEvent): void {
  if (e.pointerType !== 'touch') return
  downAt = 0
  longPressFlag = false
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointercancel', onCancel, true)
}

/** 标记当前这次触摸已经进入长按（视图自身长按计时或合成右键） */
export function markLongPress(): void {
  longPressFlag = true
}

/** 当前这次触摸是否属于长按（按住太久或已触发长按） */
export function isLongPressTouch(): boolean {
  if (longPressFlag) return true
  return downAt > 0 && Date.now() - downAt >= TAP_MAX_MS
}

/**
 * 最近一次按下是否来自触摸。
 * 移动端长按元素时浏览器会派发原生 contextmenu，元素上的右键菜单（删除事件等）靠它拦掉；
 * 移动端删除统一走属性面板里的按钮。
 */
export function isTouchInput(): boolean {
  return lastPointerType === 'touch'
}
