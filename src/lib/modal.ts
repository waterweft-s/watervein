import { reactive } from 'vue'

export interface ModalField {
  key: string
  label: string
  type?: 'text' | 'number' | 'textarea'
  placeholder?: string
  value?: string
  required?: boolean
}

export interface ModalConfig {
  title: string
  message?: string
  fields: ModalField[]
  confirmText: string
  cancelText: string
  danger: boolean
  /** resolve receives form values (or true/false for confirm-only) */
  resolve: (result: unknown) => void
}

export const modalState = reactive<{ config: ModalConfig | null }>({ config: null })

function open(config: ModalConfig): void {
  if (modalState.config) {
    // 前一个弹窗被新弹窗顶掉时按取消处理
    modalState.config.resolve(null)
  }
  modalState.config = config
}

export function askForm(
  title: string,
  fields: ModalField[],
  opts: { message?: string; confirmText?: string; cancelText?: string; danger?: boolean } = {},
): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    open({
      title,
      message: opts.message,
      fields: fields.map((f) => ({ ...f })),
      confirmText: opts.confirmText ?? '确定',
      cancelText: opts.cancelText ?? '取消',
      danger: Boolean(opts.danger),
      resolve: (r) => resolve((r as Record<string, string> | null) ?? null),
    })
  })
}

export function askConfirm(
  title: string,
  message: string,
  opts: { confirmText?: string; cancelText?: string; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    open({
      title,
      message,
      fields: [],
      confirmText: opts.confirmText ?? '确定',
      cancelText: opts.cancelText ?? '取消',
      danger: opts.danger ?? true,
      resolve: (r) => resolve(Boolean(r)),
    })
  })
}

export function resolveModal(result: unknown): void {
  const config = modalState.config
  if (!config) return
  modalState.config = null
  config.resolve(result)
}
