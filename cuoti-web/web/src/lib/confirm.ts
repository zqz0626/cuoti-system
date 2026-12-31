import { reactive } from 'vue'

/**
 * 统一页内确认弹窗（对应旧版 public/app.js 的 openConfirmDialog/confirmDialogYes）。
 * 约定：删除、注销、拒绝等危险操作不再使用浏览器原生 confirm/alert，而是走这里，
 * 由 App.vue 挂载的 ConfirmDialog 渲染；支持取消、遮罩、Esc、提交期间禁用按钮与错误回显。
 */
export interface ConfirmLink {
  name: string
  url: string
}

export interface ConfirmOptions {
  title?: string
  message: string
  kicker?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  links?: ConfirmLink[]
  /** 可选：点击确认后执行的异步动作；执行成功才关闭弹窗，失败时在弹窗内显示中文错误。 */
  action?: () => Promise<unknown> | unknown
}

export interface ConfirmState {
  open: boolean
  busy: boolean
  error: string
  kicker: string
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  danger: boolean
  links: ConfirmLink[]
}

export const confirmState = reactive<ConfirmState>({
  open: false,
  busy: false,
  error: '',
  kicker: '确认',
  title: '',
  message: '',
  confirmLabel: '确定',
  cancelLabel: '取消',
  danger: false,
  links: [],
})

let resolver: ((value: boolean) => void) | null = null
let actionRunner: (() => Promise<unknown> | unknown) | null = null
let returnFocus: HTMLElement | null = null

function finish(result: boolean): void {
  const focus = returnFocus
  confirmState.open = false
  confirmState.busy = false
  confirmState.error = ''
  confirmState.links = []
  const resolve = resolver
  resolver = null
  actionRunner = null
  returnFocus = null
  if (focus && typeof focus.focus === 'function') {
    try { focus.focus({ preventScroll: true }) } catch { /* 聚焦失败不影响关闭 */ }
  }
  if (resolve) resolve(result)
}

/** 打开确认弹窗，resolve(true) 表示用户确认（action 模式则动作已成功），false 表示取消。 */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  if (resolver) finish(false)
  if (typeof document !== 'undefined') {
    const active = document.activeElement
    returnFocus = active instanceof HTMLElement ? active : null
  }
  confirmState.open = true
  confirmState.busy = false
  confirmState.error = ''
  confirmState.danger = options.danger === true
  confirmState.kicker = options.kicker || (confirmState.danger ? '请确认' : '确认')
  confirmState.title = options.title || (confirmState.danger ? '请确认操作' : '确认操作')
  confirmState.message = options.message
  confirmState.confirmLabel = options.confirmLabel || '确定'
  confirmState.cancelLabel = options.cancelLabel || '取消'
  confirmState.links = options.links ? [...options.links] : []
  actionRunner = options.action || null
  return new Promise<boolean>(resolve => { resolver = resolve })
}

export function cancelConfirm(): void {
  if (!confirmState.open || confirmState.busy) return
  finish(false)
}

export async function acceptConfirm(): Promise<void> {
  if (!confirmState.open || confirmState.busy) return
  if (!actionRunner) {
    finish(true)
    return
  }
  confirmState.busy = true
  confirmState.error = ''
  try {
    await actionRunner()
    if (confirmState.open) finish(true)
  } catch (cause) {
    if (!confirmState.open) return
    confirmState.busy = false
    const message = cause instanceof Error ? cause.message : String(cause || '')
    confirmState.error = message || '操作失败，请稍后重试'
  }
}
