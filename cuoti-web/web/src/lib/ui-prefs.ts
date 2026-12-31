import { reactive } from 'vue'

/**
 * 页面偏好（设置 → 页面设置）：界面密度、减少动效、顶栏副标题、侧栏自动展开。
 * 只保存在当前设备的 localStorage（键 cuoti-ui-prefs-v1）；主题与每页条数分别沿用 cuoti-theme-v2 / cuoti-page-sizes-v5。
 */
export type UiDensity = 'comfortable' | 'compact'

export interface UiPrefs {
  density: UiDensity
  reduceMotion: boolean
  showSubtitle: boolean
  autoExpandNav: boolean
}

export const UI_PREFS_KEY = 'cuoti-ui-prefs-v1'

export const DEFAULT_UI_PREFS: UiPrefs = {
  density: 'comfortable',
  reduceMotion: false,
  showSubtitle: true,
  autoExpandNav: true,
}

export const uiPrefs = reactive<UiPrefs>({ ...DEFAULT_UI_PREFS })

function applyDom(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.density = uiPrefs.density === 'compact' ? 'compact' : 'comfortable'
  root.dataset.reduceMotion = uiPrefs.reduceMotion ? 'true' : 'false'
}

function persist(): void {
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ ...uiPrefs }))
  } catch { /* localStorage 不可用时忽略 */ }
}

/** 启动时读取已保存的偏好吗；缺失或非法字段回退默认值。 */
export function loadUiPrefs(): void {
  let stored: Partial<UiPrefs> = {}
  try {
    const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') as unknown
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) stored = raw as Partial<UiPrefs>
  } catch { stored = {} }
  uiPrefs.density = stored.density === 'compact' ? 'compact' : 'comfortable'
  uiPrefs.reduceMotion = stored.reduceMotion === true
  uiPrefs.showSubtitle = stored.showSubtitle !== false
  uiPrefs.autoExpandNav = stored.autoExpandNav !== false
  applyDom()
}

export function updateUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]): void {
  uiPrefs[key] = value
  applyDom()
  persist()
}

export function resetUiPrefs(): void {
  Object.assign(uiPrefs, DEFAULT_UI_PREFS)
  applyDom()
  persist()
}
