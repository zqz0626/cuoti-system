import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_UI_PREFS,
  UI_PREFS_KEY,
  loadUiPrefs,
  resetUiPrefs,
  uiPrefs,
  updateUiPref,
} from '../../web/src/lib/ui-prefs'
import { applyTheme, loadTheme, theme, themeMode, toggleTheme } from '../../web/src/lib/theme'

beforeEach(() => {
  localStorage.clear()
  const root = document.documentElement
  delete root.dataset.density
  delete root.dataset.reduceMotion
  delete root.dataset.theme
  resetUiPrefs()
  applyTheme('light', false)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('页面偏好（lib/ui-prefs）', () => {
  it('默认开启副标题与自动展开，舒适密度、不减少动效；修改会写入 localStorage 并同步到 html', () => {
    loadUiPrefs()
    expect(uiPrefs).toEqual(DEFAULT_UI_PREFS)
    expect(document.documentElement.dataset.density).toBe('comfortable')
    expect(document.documentElement.dataset.reduceMotion).toBe('false')

    updateUiPref('density', 'compact')
    updateUiPref('reduceMotion', true)
    updateUiPref('showSubtitle', false)
    updateUiPref('autoExpandNav', false)
    expect(document.documentElement.dataset.density).toBe('compact')
    expect(document.documentElement.dataset.reduceMotion).toBe('true')
    const stored = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}') as Record<string, unknown>
    expect(stored).toEqual({ density: 'compact', reduceMotion: true, showSubtitle: false, autoExpandNav: false })

    // 重新加载后恢复保存的偏好
    Object.assign(uiPrefs, DEFAULT_UI_PREFS)
    loadUiPrefs()
    expect(uiPrefs.density).toBe('compact')
    expect(uiPrefs.reduceMotion).toBe(true)
    expect(uiPrefs.showSubtitle).toBe(false)
    expect(uiPrefs.autoExpandNav).toBe(false)

    resetUiPrefs()
    expect(uiPrefs).toEqual(DEFAULT_UI_PREFS)
    expect(document.documentElement.dataset.density).toBe('comfortable')
  })

  it('损坏或非法存储值回退默认值', () => {
    localStorage.setItem(UI_PREFS_KEY, 'not-json')
    loadUiPrefs()
    expect(uiPrefs).toEqual(DEFAULT_UI_PREFS)

    localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ density: 'huge', reduceMotion: 'yes', showSubtitle: 0, autoExpandNav: null }))
    loadUiPrefs()
    expect(uiPrefs).toEqual({ density: 'comfortable', reduceMotion: false, showSubtitle: true, autoExpandNav: true })
  })
})

describe('主题偏好（lib/theme）', () => {
  it('支持跟随系统：按系统深浅解析实际主题并保存 system；顶栏切换会固定为相反主题', () => {
    const listeners: Array<() => void> = []
    let systemDark = true
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() { return systemDark },
      addEventListener: (_event: string, listener: () => void) => { listeners.push(listener) },
    })))
    localStorage.clear()
    localStorage.setItem('cuoti-theme-v2', 'system')
    loadTheme()
    expect(themeMode.value).toBe('system')
    expect(theme.value).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('cuoti-theme-v2')).toBe('system')

    // 系统切换为浅色时自动跟随
    systemDark = false
    listeners.forEach(listener => listener())
    expect(theme.value).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')

    // 顶栏图标切换：从当前实际主题切到相反主题，并保存为明确主题
    toggleTheme()
    expect(themeMode.value).toBe('dark')
    expect(theme.value).toBe('dark')
    expect(localStorage.getItem('cuoti-theme-v2')).toBe('dark')

    // 重新加载时恢复保存的 system
    localStorage.setItem('cuoti-theme-v2', 'system')
    loadTheme()
    expect(themeMode.value).toBe('system')
    expect(theme.value).toBe('light')
  })

  it('无保存值时默认浅色，非法保存值回退浅色', () => {
    localStorage.clear()
    loadTheme()
    expect(themeMode.value).toBe('light')
    expect(theme.value).toBe('light')
    localStorage.setItem('cuoti-theme-v2', 'purple')
    loadTheme()
    expect(themeMode.value).toBe('light')
  })
})
