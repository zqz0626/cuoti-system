<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { loadSession, session } from './lib/session'

const route = useRoute()
const refreshKey = ref(0)
const theme = ref<'light' | 'dark'>('light')

const navItems = [
  { to: '/overview', label: '总览' },
  { to: '/students', label: '学生' },
  { to: '/bank', label: '题库' },
  { to: '/tasks', label: '后台任务' },
  { to: '/settings', label: 'AI 设置' },
  { to: '/help', label: '帮助' },
]

const isAuthLayout = computed(() => route.meta.layout === 'auth')
const title = computed(() => String(route.meta.title || '总览'))
const accountLabel = computed(() => session.user?.displayName || session.user?.name || '')

function applyTheme(next: 'light' | 'dark', persist = true) {
  theme.value = next
  document.documentElement.dataset.theme = next
  if (persist) {
    try { localStorage.setItem('cuoti-theme-v2', next) } catch { /* localStorage 不可用时忽略 */ }
  }
}

function toggleTheme() {
  applyTheme(theme.value === 'light' ? 'dark' : 'light')
}

function refreshView() {
  refreshKey.value += 1
}

onMounted(async () => {
  let saved: string | null = null
  try { saved = localStorage.getItem('cuoti-theme-v2') } catch { /* 忽略 */ }
  applyTheme(saved === 'dark' ? 'dark' : 'light', false)
  await loadSession()
})
</script>

<template>
  <RouterView v-if="isAuthLayout" />
  <div v-else class="cuoti-shell v2-shell">
    <aside class="cuoti-sidebar">
      <RouterLink class="cuoti-brand" to="/overview" aria-label="回到总览" :data-active="route.path === '/overview' ? 'true' : 'false'">
        <span class="cuoti-brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
            <path d="M5 4.5h10a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3V4.5Z" />
            <path d="M8.5 4.5V20" stroke-width="1.2" />
            <path d="M12 15.5v3M15 12.5v6M18 14v4.5" stroke-linecap="round" />
          </svg>
        </span>
        <span class="cuoti-brand-text">
          <span class="cuoti-brand-eyebrow">MISTAKE SYSTEM</span>
          <strong>错题系统</strong>
        </span>
      </RouterLink>

      <nav class="cuoti-side-nav" aria-label="页面导航">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="cuoti-side-link"
          :data-active="route.path === item.to ? 'true' : 'false'"
        >
          <span>{{ item.label }}</span>
        </RouterLink>
        <a class="cuoti-side-link" href="/">
          <span>旧版界面（尚未迁移的页面）</span>
        </a>
      </nav>

      <p class="v2-side-note">
        登录、注册、找回密码、帮助以及总览、学生、题库、后台任务与 AI 设置已在新版界面可用；录入、组卷、报告、导入导出与账号管理仍在迁移中，暂时使用
        <a href="/">旧版界面</a>。
      </p>
    </aside>

    <div class="cuoti-main">
      <header class="cuoti-topbar">
        <div class="cuoti-page-heading">
          <h1 id="view-title">{{ title }}</h1>
          <p>初中数学错题分析</p>
        </div>
        <div class="cuoti-head-actions">
          <button class="cuoti-btn cuoti-theme" type="button" :aria-label="theme === 'light' ? '切换到深色' : '切换到浅色'" @click="toggleTheme">
            <span>{{ theme === 'light' ? '深色' : '浅色' }}</span>
          </button>
          <button class="cuoti-btn" type="button" @click="refreshView">刷新</button>
          <span v-if="accountLabel" class="cuoti-btn v2-account" title="当前账号">{{ accountLabel }}</span>
          <a class="cuoti-btn" href="/">旧版</a>
          <a class="cuoti-btn cuoti-logout-button" href="/logout">退出</a>
        </div>
      </header>

      <main id="content" class="v2-content">
        <RouterView :key="`${route.fullPath}:${refreshKey}`" />
      </main>
    </div>
  </div>
</template>
