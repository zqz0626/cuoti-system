<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AccountSettingsPanel from '../components/AccountSettingsPanel.vue'
import AiSettingsView from './AiSettingsView.vue'
import { applyTheme, theme } from '../lib/theme'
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

// ===== 页面设置：默认每页条数（localStorage cuoti-page-sizes-v5，与学生/题库/错题记录页共用） =====

interface PageSizeSetting {
  key: PageSizeKey
  label: string
  hint: string
  sizes: number[]
  fallback: number
}

const PAGE_SIZE_SETTINGS: PageSizeSetting[] = [
  { key: 'student', label: '学生列表', hint: '每页显示的学生数量（默认 6）', sizes: [6, 12, 24, 48], fallback: 6 },
  { key: 'error', label: '题库', hint: '每页显示的题目数量（默认 10）', sizes: [5, 10, 20, 50], fallback: 10 },
  { key: 'records', label: '学生错题记录', hint: '学生页错题记录每页条数（默认 5）', sizes: [5, 10, 20], fallback: 5 },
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

function setThemeMode(next: 'light' | 'dark'): void {
  if (theme.value === next) return
  applyTheme(next)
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
          <div><span class="cuoti-profile-kicker">APPEARANCE</span><h2>主题</h2></div>
          <p>浅色与深色模式，只保存在这台设备上；右上角的太阳 / 月亮图标可随时切换。</p>
        </div>
        <div class="settings-theme-options" role="group" aria-label="主题模式">
          <button
            class="settings-theme-option"
            type="button"
            :data-active="theme === 'light' ? 'true' : 'false'"
            :aria-pressed="theme === 'light'"
            data-testid="settings-theme-light"
            @click="setThemeMode('light')"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
            </svg>
            <span>浅色</span>
          </button>
          <button
            class="settings-theme-option"
            type="button"
            :data-active="theme === 'dark' ? 'true' : 'false'"
            :aria-pressed="theme === 'dark'"
            data-testid="settings-theme-dark"
            @click="setThemeMode('dark')"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
            </svg>
            <span>深色</span>
          </button>
        </div>
      </section>

      <section class="cuoti-account-card settings-card" data-testid="page-size-settings">
        <div class="cuoti-profile-section-head">
          <div><span class="cuoti-profile-kicker">LIST DENSITY</span><h2>默认每页条数</h2></div>
          <p>列表和错题记录会使用这里保存的每页条数；在各页面底部分页处临时切换时也会同步记住。</p>
        </div>
        <div class="settings-grid">
          <label v-for="setting in PAGE_SIZE_SETTINGS" :key="setting.key" class="cuoti-account-field">
            <span>{{ setting.label }} <small>{{ setting.hint }}</small></span>
            <select
              :value="pageSizes[setting.key]"
              :data-testid="`page-size-${setting.key}`"
              @change="setPageSize(setting, Number(($event.target as HTMLSelectElement).value))"
            >
              <option v-for="size in setting.sizes" :key="size" :value="size">{{ size }} 条 / 页</option>
            </select>
          </label>
        </div>
        <div class="settings-actions">
          <button class="cuoti-btn" type="button" data-testid="page-size-reset" @click="resetPageSizes">恢复默认每页条数</button>
        </div>
      </section>
    </template>

    <!-- AI 设置 -->
    <AiSettingsView v-else />
  </div>
</template>

<style scoped>
.settings-tabs { margin-bottom: 16px; }
.settings-card { margin-bottom: 16px; }
.settings-theme-options { display: flex; flex-wrap: wrap; gap: 12px; }
.settings-theme-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  font: inherit;
  cursor: pointer;
}
.settings-theme-option[data-active="true"] {
  border-color: var(--cuoti-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--cuoti-accent) 18%, transparent);
  font-weight: 600;
}
.settings-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.settings-actions { display: flex; justify-content: flex-end; margin-top: 14px; }
</style>
