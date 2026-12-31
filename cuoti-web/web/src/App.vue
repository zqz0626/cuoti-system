<script setup lang="ts">
import { computed, onMounted, reactive, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import AiRunModal from './components/AiRunModal.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import NavIcon from './components/NavIcon.vue'
import { loadTheme, theme, toggleTheme } from './lib/theme'
import { loadUiPrefs, uiPrefs } from './lib/ui-prefs'
import { loadSession, session } from './lib/session'

type NavLeaf = { to: string; label: string; icon?: string }
type NavGroup = { key: string; label: string; icon?: string; children: NavLeaf[] }
type NavEntry = NavLeaf | NavGroup

const route = useRoute()

const isSuper = computed(() => session.user?.role === 'super_admin')
const loggedIn = computed(() => !!session.user)

// 页面偏好（密度/减少动效/副标题/侧栏自动展开）需在首次导航 watch 之前读取，保证立即生效。
loadUiPrefs()

const navEntries = computed<NavEntry[]>(() => {
  if (isSuper.value) {
    return [
      { to: '/admin', label: '管理概览', icon: 'overview' },
      {
        key: 'accounts',
        label: '账号管理',
        icon: 'accounts',
        children: [
          { to: '/admin/accounts?tab=changes', label: '信息变更' },
          { to: '/admin/accounts?tab=approval', label: '账号审批' },
          { to: '/admin/accounts?tab=status', label: '账号状态' },
        ],
      },
      {
        key: 'audit',
        label: '数据审计',
        icon: 'audit',
        children: [
          { to: '/admin/audit?tab=accounts', label: '账号数据' },
          { to: '/admin/audit?tab=archives', label: '注销归档' },
          { to: '/admin/audit?tab=events', label: '操作记录' },
        ],
      },
      { to: '/export', label: '导入导出', icon: 'export' },
      { to: '/tasks', label: '后台任务', icon: 'tasks' },
    ]
  }
  const entries: NavEntry[] = [
    { to: '/students', label: '学生', icon: 'students' },
    { to: '/bank', label: '题库', icon: 'bank' },
    {
      key: 'intake',
      label: '录入',
      icon: 'intake',
      children: [
        { to: '/intake?kind=wrong', label: '错题' },
        { to: '/intake?kind=similar', label: '同类型题' },
      ],
    },
    {
      key: 'compose',
      label: '组卷',
      icon: 'compose',
      children: [
        { to: '/compose', label: '开始组卷' },
        { to: '/compose/history', label: '组卷历史' },
      ],
    },
    {
      key: 'report',
      label: '报告',
      icon: 'report',
      children: [
        { to: '/report', label: '生成报告' },
        { to: '/report/history', label: '报告历史' },
      ],
    },
    { to: '/export', label: '导入导出', icon: 'export' },
    { to: '/tasks', label: '后台任务', icon: 'tasks' },
  ]
  return entries
})

const isAuthLayout = computed(() => route.meta.layout === 'auth')

// 二级导航默认收起；各组独立展开/收起，点开其他分组不会收起已展开的分组。
const openGroups = reactive<Record<string, boolean>>({
  intake: false,
  compose: false,
  report: false,
  accounts: false,
  audit: false,
})

function groupForPath(path: string): string | null {
  if (path === '/intake') return 'intake'
  if (path === '/compose' || path === '/compose/history') return 'compose'
  if (path === '/report' || path === '/report/history') return 'report'
  if (path === '/admin/accounts') return 'accounts'
  if (path === '/admin/audit') return 'audit'
  return null
}

watch(() => route.path, path => {
  const key = groupForPath(path)
  if (key && uiPrefs.autoExpandNav) openGroups[key] = true
}, { immediate: true })

function toggleGroup(key: string): void {
  openGroups[key] = !openGroups[key]
}

const title = computed(() => {
  const path = route.path
  const tab = String(route.query.tab || '')
  if (path === '/intake') return route.query.kind === 'similar' ? '同类型题录入' : '错题录入'
  if (path === '/account') return '个人资料'
  if (path === '/admin/accounts') {
    return ({ changes: '信息变更', approval: '账号审批', status: '账号状态' } as Record<string, string>)[tab] || '信息变更'
  }
  if (path === '/export') return '导入导出'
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

const accountInitial = computed(() => {
  const label = accountLabel.value.trim()
  return label ? Array.from(label)[0] : '我'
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

onMounted(async () => {
  loadTheme()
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
            <NavIcon :name="entry.icon || 'overview'" />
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
              <NavIcon :name="entry.icon || 'overview'" />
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
          <p v-if="uiPrefs.showSubtitle">初中数学错题分析</p>
        </div>
        <div class="cuoti-head-actions">
          <button
            class="cuoti-btn cuoti-theme cuoti-theme-icon-only"
            type="button"
            :aria-label="theme === 'light' ? '切换到深色' : '切换到浅色'"
            :title="theme === 'light' ? '切换到深色' : '切换到浅色'"
            @click="toggleTheme"
          >
            <svg v-if="theme === 'light'" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
            </svg>
            <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" />
            </svg>
          </button>
          <RouterLink class="cuoti-btn" to="/settings" :data-active="route.path === '/settings' ? 'true' : 'false'">设置</RouterLink>
          <RouterLink class="cuoti-btn" to="/help" :data-active="route.path === '/help' ? 'true' : 'false'">帮助</RouterLink>
          <RouterLink
            v-if="loggedIn"
            class="cuoti-btn cuoti-account-button"
            to="/account"
            :title="`个人资料：${accountLabel}`"
            :data-active="route.path === '/account' ? 'true' : 'false'"
          >
            <img v-if="accountAvatar" class="cuoti-account-button-avatar" :src="accountAvatar" alt="">
            <span v-else class="cuoti-account-button-avatar cuoti-account-button-avatar-fallback" aria-hidden="true">{{ accountInitial }}</span>
            <span>{{ accountLabel }}</span>
          </RouterLink>
        </div>
      </header>

      <main id="content" class="v2-content">
        <RouterView :key="route.fullPath" />
      </main>
    </div>
  </div>
  <ConfirmDialog />
  <AiRunModal />
</template>

<style scoped>
.cuoti-theme-icon-only {
  width: 34px;
  padding: 0;
  justify-content: center;
}
.cuoti-account-button-avatar-fallback {
  display: inline-grid;
  place-items: center;
  color: var(--cuoti-accent);
  background: color-mix(in srgb, var(--cuoti-accent) 11%, transparent);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
</style>
