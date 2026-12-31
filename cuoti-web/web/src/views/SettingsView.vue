<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSettingsPanel from '../components/AccountSettingsPanel.vue'
import AiSettingsView from './AiSettingsView.vue'
import { applyTheme, themeMode } from '../lib/theme'
import { resetUiPrefs, uiPrefs, updateUiPref, type UiDensity, type UiPrefs } from '../lib/ui-prefs'
import { readPageSize, writePageSize, type PageSizeKey } from '../lib/cuoti-page-size'

type SettingsTab = 'account' | 'page' | 'ai'

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'account', label: '账号设置' },
  { id: 'page', label: '页面设置' },
  { id: 'ai', label: 'AI 设置' },
]

const route = useRoute()
const router = useRouter()

const tab = computed<SettingsTab>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return value === 'page' || value === 'ai' || value === 'account' ? value : 'account'
})

function switchTab(id: SettingsTab): void {
  if (id === tab.value) return
  void router.replace({ query: { ...route.query, tab: id } }).catch(() => { /* 导航被取消时忽略 */ })
}

// ===== 页面设置：外观与偏好（主题 cuoti-theme-v2；其余 cuoti-ui-prefs-v1） =====

const THEME_OPTIONS: Array<{ id: 'light' | 'dark' | 'system'; label: string }> = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
]

const DENSITY_OPTIONS: Array<{ id: UiDensity; label: string }> = [
  { id: 'comfortable', label: '舒适' },
  { id: 'compact', label: '紧凑' },
]

function setThemeMode(next: 'light' | 'dark' | 'system'): void {
  if (themeMode.value === next) return
  applyTheme(next)
}

function setDensity(next: UiDensity): void {
  if (uiPrefs.density === next) return
  updateUiPref('density', next)
}

type SwitchPref = 'reduceMotion' | 'showSubtitle' | 'autoExpandNav'

function setSwitch(key: SwitchPref, event: Event): void {
  updateUiPref(key, (event.target as HTMLInputElement).checked)
}

function isSwitchOn(key: UiPrefs[SwitchPref]): boolean {
  return Boolean(key)
}

// ===== 页面设置：默认每页条数（localStorage cuoti-page-sizes-v5，与学生/题库/错题记录页共用） =====

interface PageSizeSetting {
  key: PageSizeKey
  label: string
  sizes: number[]
  fallback: number
}

const PAGE_SIZE_SETTINGS: PageSizeSetting[] = [
  { key: 'student', label: '学生列表', sizes: [6, 12, 24, 48], fallback: 6 },
  { key: 'error', label: '题库', sizes: [5, 10, 20, 50], fallback: 10 },
  { key: 'records', label: '学生错题记录', sizes: [5, 10, 20], fallback: 5 },
]

const pageSizes = ref<Record<PageSizeKey, number>>({
  student: readPageSize('student', PAGE_SIZE_SETTINGS[0].sizes, PAGE_SIZE_SETTINGS[0].fallback),
  error: readPageSize('error', PAGE_SIZE_SETTINGS[1].sizes, PAGE_SIZE_SETTINGS[1].fallback),
  records: readPageSize('records', PAGE_SIZE_SETTINGS[2].sizes, PAGE_SIZE_SETTINGS[2].fallback),
})

function setPageSize(setting: PageSizeSetting, value: number): void {
  if (!setting.sizes.includes(value)) return
  pageSizes.value[setting.key] = value
  writePageSize(setting.key, value)
}

function resetPageSizes(): void {
  for (const setting of PAGE_SIZE_SETTINGS) {
    pageSizes.value[setting.key] = setting.fallback
    writePageSize(setting.key, setting.fallback)
  }
}

/** 恢复默认设置：主题、页面偏好与每页条数一起恢复。 */
function resetPageSettings(): void {
  applyTheme('light')
  resetUiPrefs()
  resetPageSizes()
}
</script>

<template>
  <div class="v2-view cuoti-settings-page" data-testid="settings-view">
    <div class="cuoti-export-tabs settings-tabs" role="tablist" aria-label="设置分类">
      <button
        v-for="item in TABS"
        :key="item.id"
        class="cuoti-export-tab"
        type="button"
        role="tab"
        :aria-selected="tab === item.id"
        :data-active="tab === item.id ? 'true' : 'false'"
        :data-testid="`settings-tab-${item.id}`"
        @click="switchTab(item.id)"
      >{{ item.label }}</button>
    </div>

    <!-- 账号设置 -->
    <AccountSettingsPanel v-if="tab === 'account'" />

    <!-- 页面设置 -->
    <template v-else-if="tab === 'page'">
      <section class="cuoti-account-card settings-card" data-testid="page-settings">
        <div class="cuoti-profile-section-head">
          <div><h2>外观</h2></div>
          <p>只保存在这台设备上；右上角的太阳 / 月亮图标也能随时切换浅色与深色。</p>
        </div>
        <div class="settings-group">
          <div class="settings-row">
            <div class="settings-row-label">
              <b>主题</b>
              <small>跟随系统时会随电脑或手机的浅色 / 深色模式自动切换</small>
            </div>
            <div class="settings-choice-row" role="group" aria-label="主题模式">
              <button
                v-for="option in THEME_OPTIONS"
                :key="option.id"
                class="settings-choice"
                type="button"
                :data-active="themeMode === option.id ? 'true' : 'false'"
                :aria-pressed="themeMode === option.id"
                :data-testid="`settings-theme-${option.id}`"
                @click="setThemeMode(option.id)"
              >{{ option.label }}</button>
            </div>
          </div>

          <div class="settings-row">
            <div class="settings-row-label">
              <b>界面密度</b>
              <small>紧凑模式会缩小卡片、导航和间距，一屏显示更多内容</small>
            </div>
            <div class="settings-choice-row" role="group" aria-label="界面密度">
              <button
                v-for="option in DENSITY_OPTIONS"
                :key="option.id"
                class="settings-choice"
                type="button"
                :data-active="uiPrefs.density === option.id ? 'true' : 'false'"
                :aria-pressed="uiPrefs.density === option.id"
                :data-testid="`settings-density-${option.id}`"
                @click="setDensity(option.id)"
              >{{ option.label }}</button>
            </div>
          </div>

          <label class="settings-row settings-row-switch">
            <div class="settings-row-label">
              <b>减少动效</b>
              <small>关闭页面过渡与动画，让界面切换更干脆</small>
            </div>
            <input
              class="settings-switch"
              type="checkbox"
              :checked="isSwitchOn(uiPrefs.reduceMotion)"
              data-testid="settings-reduce-motion"
              @change="setSwitch('reduceMotion', $event)"
            >
          </label>
        </div>
      </section>

      <section class="cuoti-account-card settings-card" data-testid="page-display-settings">
        <div class="cuoti-profile-section-head">
          <div><h2>页面显示</h2></div>
          <p>调整顶栏与侧栏导航的显示方式。</p>
        </div>
        <div class="settings-group">
          <label class="settings-row settings-row-switch">
            <div class="settings-row-label">
              <b>顶栏副标题</b>
              <small>在页面标题下方显示“初中数学错题分析”</small>
            </div>
            <input
              class="settings-switch"
              type="checkbox"
              :checked="isSwitchOn(uiPrefs.showSubtitle)"
              data-testid="settings-show-subtitle"
              @change="setSwitch('showSubtitle', $event)"
            >
          </label>
          <label class="settings-row settings-row-switch">
            <div class="settings-row-label">
              <b>自动展开当前分组</b>
              <small>进入页面时自动展开侧栏里所在的二级导航分组</small>
            </div>
            <input
              class="settings-switch"
              type="checkbox"
              :checked="isSwitchOn(uiPrefs.autoExpandNav)"
              data-testid="settings-auto-expand-nav"
              @change="setSwitch('autoExpandNav', $event)"
            >
          </label>
        </div>
      </section>

      <section class="cuoti-account-card settings-card" data-testid="page-size-settings">
        <div class="cuoti-profile-section-head">
          <div><h2>默认每页条数</h2></div>
          <p>列表和错题记录会使用这里的设置，在各页面分页处切换也会同步记住。</p>
        </div>
        <div class="settings-grid">
          <label v-for="setting in PAGE_SIZE_SETTINGS" :key="setting.key" class="cuoti-account-field">
            <span>{{ setting.label }}</span>
            <select
              :value="pageSizes[setting.key]"
              :data-testid="`page-size-${setting.key}`"
              @change="setPageSize(setting, Number(($event.target as HTMLSelectElement).value))"
            >
              <option v-for="size in setting.sizes" :key="size" :value="size">{{ size }} 条 / 页</option>
            </select>
          </label>
        </div>
      </section>

      <div class="settings-footer">
        <button class="cuoti-btn" type="button" data-testid="page-size-reset" @click="resetPageSettings">恢复默认设置</button>
      </div>
    </template>

    <!-- AI 设置 -->
    <AiSettingsView v-else />
  </div>
</template>

<style scoped>
.cuoti-settings-page { gap: 14px; }
.settings-tabs { margin-bottom: 0; }
.settings-card { margin-bottom: 0; }
.settings-group { display: grid; }
.settings-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 24px;
  padding: 14px 0;
  border-top: 1px solid var(--cuoti-border);
}
.settings-row:first-child { border-top: 0; padding-top: 2px; }
.settings-row:last-child { padding-bottom: 2px; }
.settings-row-switch { cursor: pointer; }
.settings-row-label { display: grid; gap: 3px; min-width: 0; }
.settings-row-label b { color: var(--cuoti-text); font-size: 13px; font-weight: 600; }
.settings-row-label small { color: var(--cuoti-muted); font-size: 12px; line-height: 1.5; }
.settings-choice-row {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--cuoti-border);
  border-radius: 11px;
  background: var(--cuoti-surface-2);
}
.settings-choice {
  height: 30px;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--cuoti-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background .15s ease, color .15s ease;
}
.settings-choice:hover { color: var(--cuoti-text); }
.settings-choice[data-active="true"] {
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  font-weight: 600;
  box-shadow: 0 1px 2px var(--cuoti-shadow-soft);
}
.settings-switch {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  flex: none;
  width: 40px;
  height: 22px;
  margin: 0;
  border-radius: 999px;
  background: var(--cuoti-border-strong);
  cursor: pointer;
  transition: background .15s ease;
}
.settings-switch::after {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, .25);
  transition: transform .15s ease;
}
.settings-switch:checked { background: var(--cuoti-accent); }
.settings-switch:checked::after { transform: translateX(18px); }
.settings-switch:focus-visible { outline: 2px solid var(--cuoti-accent); outline-offset: 2px; }
.settings-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.settings-footer { display: flex; justify-content: flex-end; margin-top: 0; }
</style>
