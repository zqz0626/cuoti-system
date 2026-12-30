<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { apiGet } from '../api/client'
import {
  adminErrorMessage,
  isForbiddenError,
  type AccountRequestsResponse,
  type AdminUsersResponse,
  type DataAuditResponse,
} from '../lib/admin'
import { isSuperAdmin } from '../lib/session'

interface OverviewStats {
  pendingRequests: number
  historyRequests: number
  pendingUsers: number
  rejectedUsers: number
  registeredUsers: number
  archives: number
  events: number
}

const router = useRouter()
const loading = ref(true)
const error = ref('')
const forbidden = ref(false)
const stats = ref<OverviewStats | null>(null)
const allowed = computed(() => isSuperAdmin() && !forbidden.value)

/** 与旧版 loadAdminOverview 相同：账号申请摘要 + 账号审批摘要 + 数据审计摘要。 */
async function load() {
  if (!isSuperAdmin()) {
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  try {
    const [requests, users, audits] = await Promise.all([
      apiGet<AccountRequestsResponse>('/api/superadmin/account-requests?pendingPage=1&historyPage=1&pageSize=5'),
      apiGet<AdminUsersResponse>('/api/superadmin/users?adminView=1&page=1&pageSize=5'),
      apiGet<DataAuditResponse>('/api/superadmin/data-audits'),
    ])
    stats.value = {
      pendingRequests: Number(requests.pending?.total) || 0,
      historyRequests: Number(requests.history?.total) || 0,
      pendingUsers: Number(users.pendingTotal) || 0,
      rejectedUsers: Number(users.rejectedTotal) || 0,
      registeredUsers: Number(users.registeredTotal) || 0,
      archives: Array.isArray(audits.archives) ? audits.archives.length : 0,
      events: Array.isArray(audits.events) ? audits.events.length : 0,
    }
  } catch (cause) {
    if (isForbiddenError(cause)) forbidden.value = true
    error.value = adminErrorMessage(cause, '读取管理概览失败')
  } finally {
    loading.value = false
  }
}

onMounted(load)

function gotoAccounts(tab: 'changes' | 'approval' | 'status') {
  void router.push({ path: '/admin/accounts', query: { tab } })
}

function gotoAudit(tab: 'accounts' | 'archives' | 'events') {
  void router.push({ path: '/admin/audit', query: { tab } })
}

function gotoHelp() {
  void router.push('/help')
}
</script>

<template>
  <div class="v2-view" data-testid="admin-overview-view">
    <div v-if="!allowed" class="cuoti-account-page">
      <section class="cuoti-account-card">
        <div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div>
      </section>
    </div>
    <div v-else-if="loading && !stats" class="cuoti-loading">正在读取管理概览…</div>
    <div v-else-if="error && !stats" class="cuoti-account-page">
      <section class="cuoti-account-card">
        <div class="cuoti-account-note" data-error="true">{{ error }}</div>
        <button class="cuoti-btn" type="button" @click="load">重试</button>
      </section>
    </div>
    <template v-else>
      <div v-if="error" class="v2-error" role="alert">
        {{ error }}
        <button class="cuoti-btn" type="button" @click="load">重试</button>
      </div>
      <div class="cuoti-admin-overview cuoti-admin-v2">
        <div class="cuoti-admin-overview-intro">
          <span class="cuoti-admin-panel-label">ADMIN OVERVIEW</span>
          <h2>管理员工作台</h2>
          <p>集中查看账号审批、信息变更、账号状态和数据审计情况，点击卡片进入对应工作区。</p>
        </div>
        <div class="cuoti-admin-overview-stats">
          <button class="cuoti-admin-ov-stat" type="button" data-testid="overview-stat-changes" @click="gotoAccounts('changes')">
            <span>待处理信息变更</span>
            <strong>{{ stats?.pendingRequests ?? 0 }}</strong>
            <small>已处理记录 {{ stats?.historyRequests ?? 0 }} 条</small>
          </button>
          <button class="cuoti-admin-ov-stat" type="button" data-testid="overview-stat-approval" @click="gotoAccounts('approval')">
            <span>待审批注册</span>
            <strong>{{ stats?.pendingUsers ?? 0 }}</strong>
            <small>已拒绝 {{ stats?.rejectedUsers ?? 0 }} 条</small>
          </button>
          <button class="cuoti-admin-ov-stat" type="button" data-testid="overview-stat-status" @click="gotoAccounts('status')">
            <span>正常 / 冻结账号</span>
            <strong>{{ stats?.registeredUsers ?? 0 }}</strong>
            <small>筛选、编辑或批量注销账号</small>
          </button>
          <button class="cuoti-admin-ov-stat" type="button" data-testid="overview-stat-archives" @click="gotoAudit('archives')">
            <span>注销归档</span>
            <strong>{{ stats?.archives ?? 0 }}</strong>
            <small>操作记录 {{ stats?.events ?? 0 }} 条</small>
          </button>
        </div>
        <div class="cuoti-admin-overview-links">
          <span class="cuoti-admin-panel-label">常用入口</span>
          <div class="cuoti-admin-overview-link-row">
            <button class="cuoti-btn" type="button" @click="gotoAccounts('changes')">信息变更</button>
            <button class="cuoti-btn" type="button" @click="gotoAccounts('approval')">账号审批</button>
            <button class="cuoti-btn" type="button" @click="gotoAccounts('status')">账号状态</button>
            <button class="cuoti-btn" type="button" @click="gotoAudit('accounts')">账号数据</button>
            <button class="cuoti-btn" type="button" @click="gotoAudit('archives')">注销归档</button>
            <button class="cuoti-btn" type="button" @click="gotoAudit('events')">操作记录</button>
            <button class="cuoti-btn" type="button" @click="gotoHelp">超管帮助</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
