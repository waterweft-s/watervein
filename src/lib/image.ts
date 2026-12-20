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
