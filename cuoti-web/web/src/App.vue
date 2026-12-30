<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { loadSession, session } from './lib/session'

type NavLeaf = { to: string; label: string }
type NavGroup = { label: string; children: NavLeaf[] }
type NavEntry = NavLeaf | NavGroup

const route = useRoute()
const refreshKey = ref(0)
const theme = ref<'light' | 'dark'>('light')

const isSuper = computed(() => session.user?.role === 'super_admin')
const loggedIn = computed(() => !!session.user)

const navEntries = computed<NavEntry[]>(() => {
  if (isSuper.value) {
    return [
      { to: '/admin', label: '管理概览' },
      {
        label: '账号管理',
        children: [
          { to: '/admin/accounts?tab=changes', label: '信息变更' },
          { to: '/admin/accounts?tab=approval', label: '账号审批' },
          { to: '/admin/accounts?tab=status', label: '账号状态' },
        ],
      },
      {
        label: '数据审计',
        children: [
          { to: '/admin/audit?tab=accounts', label: '账号数据' },
          { to: '/admin/audit?tab=archives', label: '注销归档' },
          { to: '/admin/audit?tab=events', label: '操作记录' },
        ],
      },
      { to: '/account', label: '个人资料' },
      { to: '/help', label: '超管帮助' },
    ]
  }
  const entries: NavEntry[] = [
    { to: '/overview', label: '总览' },
    { to: '/students', label: '学生' },
    { to: '/bank', label: '题库' },
    {
      label: '录入',
      children: [
        { to: '/intake?kind=wrong', label: '错题' },
        { to: '/intake?kind=similar', label: '同类型题' },
      ],
    },
    {
      label: '组卷',
      children: [
        { to: '/compose', label: '开始组卷' },
        { to: '/compose/history', label: '组卷历史' },
      ],
    },
    {
      label: '报告',
      children: [
        { to: '/report', label: '生成报告' },
        { to: '/report/history', label: '报告历史' },
      ],
    },
    { to: '/settings', label: 'AI 设置' },
    { to: '/tasks', label: '后台任务' },
  ]
  if (loggedIn.value) {
    entries.push({
      label: '导入导出',
      children: [
        { to: '/export?tab=students', label: '学生' },
        { to: '/export?tab=wrong', label: '题目' },
        { to: '/export?tab=papers', label: '组卷' },
        { to: '/export?tab=reports', label: '报告' },
        { to: '/export?tab=history', label: '历史记录' },
      ],
    })
    entries.push({ to: '/account', label: '个人资料' })
  }
  entries.push({ to: '/help', label: '帮助' })
  return entries
})

const isAuthLayout = computed(() => route.meta.layout === 'auth')
const title = computed(() => String(route.meta.title || '总览'))
const accountLabel = computed(() => {
  const user = session.user
  if (!user) return ''
  return user.displayName || user.name || (user.accountId ? `ID ${user.accountId}` : '账号')
})
const brandTarget = computed(() => (isSuper.value ? '/admin' : '/overview'))

function isGroup(entry: NavEntry): entry is NavGroup {
  return 'children' in entry
}

function isLeafActive(to: string): boolean {
  const [path, queryString] = to.split('?')
  if (route.path !== path) return false
  if (!queryString) return true
  const wanted = new URLSearchParams(queryString)
  for (const [key, value] of wanted.entries()) {
    const current = route.query[key]
    if (Array.isArray(current) ? !current.includes(value) : String(current ?? '') !== value) return false
  }
  return true
}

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
      <RouterLink class="cuoti-brand" :to="brandTarget" aria-label="回到首页" :data-active="route.path === brandTarget ? 'true' : 'false'">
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
        <template v-for="(entry, index) in navEntries" :key="index">
          <RouterLink
            v-if="!isGroup(entry)"
            :to="entry.to"
            class="cuoti-side-link"
            :data-active="isLeafActive(entry.to) ? 'true' : 'false'"
          >
            <span>{{ entry.label }}</span>
          </RouterLink>
          <div v-else class="v2-nav-group">
            <span class="v2-nav-group-title">{{ entry.label }}</span>
            <RouterLink
              v-for="child in entry.children"
              :key="child.to"
              :to="child.to"
              class="cuoti-side-link v2-sublink"
              :data-active="isLeafActive(child.to) ? 'true' : 'false'"
            >
              <span>{{ child.label }}</span>
            </RouterLink>
          </div>
        </template>
      </nav>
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
          <RouterLink class="cuoti-btn" to="/help">{{ isSuper ? '超管帮助' : '帮助' }}</RouterLink>
          <RouterLink
            v-if="loggedIn"
            class="cuoti-btn v2-account"
            to="/account"
            :title="`账号与个人资料：${accountLabel}`"
          >{{ accountLabel }}</RouterLink>
          <a class="cuoti-btn cuoti-logout-button" href="/logout">退出</a>
        </div>
      </header>

      <main id="content" class="v2-content">
        <RouterView :key="`${route.fullPath}:${refreshKey}`" />
      </main>
    </div>
  </div>
</template>
