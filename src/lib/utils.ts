export const PERSON_PALETTE = [
  '#3f7f9e',
  '#c57a5c',
  '#58927a',
  '#9271b3',
  '#c19a45',
  '#b5657d',
  '#6f83b8',
  '#4f918c',
  '#a8714e',
  '#7b9160',
]

export function uid(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12)
  return `${prefix}_${rand}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function nextPersonColor(usedColors: string[]): string {
  const used = new Set(usedColors)
  const free = PERSON_PALETTE.find((c) => !used.has(c))
  if (free) return free
  return PERSON_PALETTE[usedColors.length % PERSON_PALETTE.length]
}

export function initialOf(name: string): string {
  const trimmed = (name || '').trim()
  if (!trimmed) return '?'
  return Array.from(trimmed)[0].toUpperCase()
}

export function rgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const num = Number.parseInt(full.slice(0, 6), 16)
  if (Number.isNaN(num)) return `rgba(63, 127, 158, ${alpha})`
  const r = (num >> 16) & 255
  const g = (num >> 8) & 255
  const b = num & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** 生成不重名的默认名，例如 "新事件"、"新事件 2" */
export function uniqueName(base: string, existing: string[]): string {
  const names = new Set(existing)
  if (!names.has(base)) return base
  let n = 2
  while (names.has(`${base} ${n}`)) n += 1
  return `${base} ${n}`
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
