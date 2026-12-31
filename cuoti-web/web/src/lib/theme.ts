import { ref } from 'vue'

/**
 * 全站主题状态：App.vue 顶栏图标与 设置 → 页面设置 共用，localStorage 键保持旧版的 cuoti-theme-v2。
 * themeMode 是用户选择（浅色 / 深色 / 跟随系统），theme 是实际生效的浅色或深色。
 */
export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'cuoti-theme-v2'
export const themeMode = ref<ThemeMode>('light')
export const theme = ref<ResolvedTheme>('light')

let systemWatcherBound = false

function systemTheme(): ResolvedTheme {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return 'light'
}

function resolveTheme(next: ThemeMode): ResolvedTheme {
  return next === 'system' ? systemTheme() : next
}

/** 应用主题偏好；persist 时写入 localStorage（system 原样保存，具体深浅在读取时解析）。 */
export function applyTheme(next: ThemeMode, persist = true): void {
  const mode: ThemeMode = next === 'dark' || next === 'system' ? next : 'light'
  const resolved = resolveTheme(mode)
  themeMode.value = mode
  theme.value = resolved
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolved
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, mode) } catch { /* localStorage 不可用时忽略 */ }
  }
}

/** 顶栏图标切换：从当前实际主题切到相反的明确主题（跟随系统模式下也会固定下来）。 */
export function toggleTheme(): void {
  applyTheme(theme.value === 'light' ? 'dark' : 'light')
}

/** 启动时恢复已保存的主题（读取失败按浅色处理），并监听系统深浅变化。 */
export function loadTheme(): void {
  let saved: string | null = null
  try { saved = localStorage.getItem(THEME_STORAGE_KEY) } catch { /* 忽略 */ }
  applyTheme(saved === 'dark' || saved === 'system' ? saved : 'light', false)
  if (!systemWatcherBound && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    systemWatcherBound = true
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    try {
      media.addEventListener('change', () => {
        if (themeMode.value === 'system') applyTheme('system', false)
      })
    } catch { /* 旧浏览器不支持 addEventListener 时忽略 */ }
  }
}
