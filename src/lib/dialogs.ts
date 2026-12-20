import { askForm } from './modal'

export async function promptTimePoint(): Promise<{ name: string; value: number | null } | null> {
  const res = await askForm(
    '新增时间点',
    [
      { key: 'name', label: '名称', placeholder: '例如：1900年', required: true },
      {
        key: 'value',
        label: '数值（可选，用于计算自动间距）',
        type: 'number',
        placeholder: '例如：1900',
      },
    ],
    { confirmText: '添加' },
  )
  if (!res) return null
  const name = String(res.name ?? '').trim()
  if (!name) return null
  const rawVal = res.value as unknown
  const raw = rawVal == null ? '' : String(rawVal).trim()
  const value = raw === '' ? null : Number(raw)
  return { name, value: value !== null && Number.isFinite(value) ? value : null }
}

export async function promptLocation(): Promise<{ name: string; description: string } | null> {
  const res = await askForm(
    '新建地点',
    [
      { key: 'name', label: '名称', placeholder: '例如：B市', required: true },
      { key: 'description', label: '描述（可选）', type: 'textarea' },
    ],
    { confirmText: '创建' },
  )
  if (!res) return null
  const name = String(res.name ?? '').trim()
  if (!name) return null
  return { name, description: String(res.description ?? '').trim() }
}

export async function promptRole(): Promise<string | null> {
  const res = await askForm(
    '新增定位类型',
    [{ key: 'name', label: '定位名称', placeholder: '例如：幕后黑手', required: true }],
    { confirmText: '添加' },
  )
  if (!res) return null
  const name = String(res.name ?? '').trim()
  return name || null
}

export async function promptNovelTitle(
  title: string,
  initial = '',
  confirmText = '确定',
): Promise<string | null> {
  const res = await askForm(
    title,
    [{ key: 'title', label: '小说名称', value: initial, placeholder: '输入小说名称', required: true }],
    { confirmText },
  )
  if (!res) return null
  const name = String(res.title ?? '').trim()
  return name || null
}
