<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import ConfirmDialog from './components/ConfirmDialog.vue'
import { loadSession, session } from './lib/session'

type NavLeaf = { to: string; label: string }
type NavGroup = { key: string; label: string; children: NavLeaf[] }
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
        key: 'accounts',
        label: '账号管理',
        children: [
          { to: '/admin/accounts?tab=changes', label: '信息变更' },
          { to: '/admin/accounts?tab=approval', label: '账号审批' },
          { to: '/admin/accounts?tab=status', label: '账号状态' },
        ],
      },
      {
        key: 'audit',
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
      key: 'intake',
      label: '录入',
      children: [
        { to: '/intake?kind=wrong', label: '错题' },
        { to: '/intake?kind=similar', label: '同类型题' },
      ],
    },
    {
      key: 'compose',
      label: '组卷',
      children: [
        { to: '/compose', label: '开始组卷' },
        { to: '/compose/history', label: '组卷历史' },
      ],
    },
    {
      key: 'report',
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
      key: 'export',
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

// 二级导航默认收起；各组独立展开/收起，点开其他分组不会收起已展开的分组。
const openGroups = reactive<Record<string, boolean>>({
  intake: false,
  compose: false,
  report: false,
  export: false,
  accounts: false,
  audit: false,
})

function groupForPath(path: string): string | null {
  if (path === '/intake') return 'intake'
  if (path === '/compose' || path === '/compose/history') return 'compose'
  if (path === '/report' || path === '/report/history') return 'report'
  if (path === '/export') return 'export'
  if (path === '/admin/accounts') return 'accounts'
  if (path === '/admin/audit') return 'audit'
  return null
}

watch(() => route.path, path => {
  const key = groupForPath(path)
  if (key) openGroups[key] = true
}, { immediate: true })

function toggleGroup(key: string): void {
  openGroups[key] = !openGroups[key]
}

const title = computed(() => {
  const path = route.path
  const tab = String(route.query.tab || '')
  if (path === '/intake') return route.query.kind === 'similar' ? '同类型题录入' : '错题录入'
  if (path === '/account') return '账号与个人资料'
  if (path === '/admin/accounts') {
    return ({ changes: '信息变更', approval: '账号审批', status: '账号状态' } as Record<string, string>)[tab] || '信息变更'
  }
  if (path === '/export') {
    return ({
      students: '学生导入导出',
      wrong: '题目导入导出',
      papers: '组卷导入导出',
      reports: '报告导入导出',
      history: '历史记录',
    } as Record<string, string>)[tab] || '学生导入导出'
  }
  if (path === '/admin/audit') {
    return ({ accounts: '账号数据', archives: '注销归档', events: '操作记录' } as Record<string, string>)[tab] || '账号数据'
  }
  if (path === '/help') return isSuper.value ? '超级管理员帮助' : '帮助'
  return String(route.meta.title || '总览')
})

const accountLabel = computed(() => {
  const user = session.user
  if (!user) return ''
  return user.displayName || user.name || (user.accountId ? `ID ${user.accountId}` : '账号')
})

const accountAvatar = computed(() => {
  const profile = session.user?.profile
  if (!profile || typeof profile !== 'object') return ''
  const avatar = (profile as Record<string, unknown>).avatar
  return typeof avatar === 'string' ? avatar : ''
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

function groupActive(group: NavGroup): boolean {
  return group.children.some(child => isLeafActive(child.to))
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
          <div
            v-else
            class="cuoti-nav-group"
            :data-nav-group="entry.key"
            :data-active="groupActive(entry) ? 'true' : 'false'"
            :data-collapsed="openGroups[entry.key] ? 'false' : 'true'"
          >
            <button
              class="cuoti-side-parent"
              type="button"
              :aria-expanded="openGroups[entry.key] ? 'true' : 'false'"
              :aria-controls="`cuoti-nav-${entry.key}`"
              @click="toggleGroup(entry.key)"
            >
              <span>{{ entry.label }}</span>
              <svg class="cuoti-nav-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <div
              v-show="openGroups[entry.key]"
              :id="`cuoti-nav-${entry.key}`"
              class="cuoti-side-subnav"
              :data-nav-sub="entry.key"
              role="group"
              :aria-label="entry.label"
            >
              <RouterLink
                v-for="child in entry.children"
                :key="child.to"
                :to="child.to"
                class="cuoti-side-link cuoti-side-sublink"
                :data-active="isLeafActive(child.to) ? 'true' : 'false'"
              >
                <span>{{ child.label }}</span>
              </RouterLink>
            </div>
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
          <RouterLink class="cuoti-btn" to="/help" :data-active="route.path === '/help' ? 'true' : 'false'">{{ isSuper ? '超管帮助' : '帮助' }}</RouterLink>
          <RouterLink
            v-if="loggedIn"
            class="cuoti-btn cuoti-account-button"
            to="/account"
            :title="`账号与个人资料：${accountLabel}`"
            :data-active="route.path === '/account' ? 'true' : 'false'"
          >
            <img v-if="accountAvatar" class="cuoti-account-button-avatar" :src="accountAvatar" alt="">
            <span>{{ accountLabel }}</span>
          </RouterLink>
          <a class="cuoti-btn cuoti-logout-button" href="/logout">退出</a>
        </div>
      </header>

      <main id="content" class="v2-content">
        <RouterView :key="`${route.fullPath}:${refreshKey}`" />
      </main>
    </div>
  </div>
  <ConfirmDialog />
</template>
