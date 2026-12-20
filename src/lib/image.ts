import type { MapImage } from '../types'

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('不是有效的图片文件'))
    img.src = src
  })
}

/** 压缩底图后返回可存入 localStorage 的数据 */
export async function processMapFile(file: File): Promise<MapImage> {
  const raw = await readAsDataURL(file)
  const img = await loadImage(raw)
  const maxSide = 1800
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const width = Math.max(1, Math.round(img.naturalWidth * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持画布压缩')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)

  let dataUrl = canvas.toDataURL('image/jpeg', 0.85)
  if (dataUrl.length > 1_400_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.7)
  }
  return { dataUrl, width, height, fileName: file.name }
}

async function compressToDataUrl(
  file: File,
  opts: { maxSide: number; square?: boolean; quality: number; fallbackQuality: number },
): Promise<string> {
  const raw = await readAsDataURL(file)
  const img = await loadImage(raw)
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  let sx = 0
  let sy = 0
  let sw = nw
  let sh = nh
  if (opts.square) {
    const side = Math.min(nw, nh)
    sx = Math.round((nw - side) / 2)
    sy = Math.round((nh - side) / 2)
    sw = side
    sh = side
  }
  const scale = Math.min(1, opts.maxSide / Math.max(sw, sh))
  const width = Math.max(1, Math.round(sw * scale))
  const height = Math.max(1, Math.round(sh * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持画布压缩')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height)

  let dataUrl = canvas.toDataURL('image/webp', opts.quality)
  if (!dataUrl.startsWith('data:image/')) dataUrl = canvas.toDataURL('image/jpeg', opts.quality)
  if (dataUrl.length > 500_000 && opts.fallbackQuality < opts.quality) {
    dataUrl = canvas.toDataURL('image/jpeg', opts.fallbackQuality)
  }
  if (!dataUrl.startsWith('data:image/')) throw new Error('图片压缩失败')
  return dataUrl
}

/** 人物头像：裁成正方形并压缩，适合存入本地存储 */
export function processAvatarFile(file: File): Promise<string> {
  return compressToDataUrl(file, { maxSide: 256, square: true, quality: 0.86, fallbackQuality: 0.86 })
}

/** 事件底图：限制长边并压缩 */
export function processEventBgFile(file: File): Promise<string> {
  return compressToDataUrl(file, { maxSide: 1100, quality: 0.74, fallbackQuality: 0.58 })
}
