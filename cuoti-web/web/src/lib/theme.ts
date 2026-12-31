import { ref } from 'vue'

/** 全站主题状态：App.vue 顶栏图标与 设置 → 页面设置 共用，localStorage 键保持旧版的 cuoti-theme-v2。 */
export type ThemeMode = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'cuoti-theme-v2'
export const theme = ref<ThemeMode>('light')

export function applyTheme(next: ThemeMode, persist = true): void {
  theme.value = next
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = next
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, next) } catch { /* localStorage 不可用时忽略 */ }
  }
}

export function toggleTheme(): void {
  applyTheme(theme.value === 'light' ? 'dark' : 'light')
}

/** 启动时恢复已保存的主题（读取失败按浅色处理）。 */
export function loadTheme(): void {
  let saved: string | null = null
  try { saved = localStorage.getItem(THEME_STORAGE_KEY) } catch { /* 忽略 */ }
  applyTheme(saved === 'dark' ? 'dark' : 'light', false)
}
