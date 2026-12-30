<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError, apiGet } from '../api/client'
import { isSuperAdmin, loadSession, session } from '../lib/session'
import {
  AUDIT_TABS,
  auditCountText,
  auditDateText,
  auditEventLabel,
  auditNumber,
  auditQuery,
  auditRoleText,
  auditStatusText,
  defaultAccountListFilter,
  defaultArchiveFilter,
  defaultGlobalLogFilter,
  filterAuditArchives,
  normalizeAuditTab,
  type AuditAccountListFilter,
  type AuditAccountListResponse,
  type AuditAccountSummary,
  type AuditArchiveFilter,
  type AuditArchiveSummary,
  type AuditCounts,
  type AuditDataAuditsResponse,
  type AuditGlobalLogFilter,
  type AuditLogEntry,
  type AuditLogListResponse,
  type AuditTab,
} from '../lib/audit'
import AuditDetail from '../components/audit/AuditDetail.vue'
import AuditLogItem from '../components/audit/AuditLogItem.vue'
import AuditPagination from '../components/audit/AuditPagination.vue'

const route = useRoute()
const router = useRouter()

// ===== 页签（route.query.tab：accounts | archives | events） =====

const tab = computed<AuditTab>(() => normalizeAuditTab(route.query.tab))
const detail = ref<{ kind: 'account' | 'archive'; id: string } | null>(null)
const sessionReady = ref(session.loaded)
const forbidden = ref(session.loaded && !isSuperAdmin())

function selectTab(next: AuditTab) {
  detail.value = null
  if (next === tab.value) return
  void router.replace({ query: { ...route.query, tab: next } })
}

function openAccount(id: string) {
  if (!id) return
  if (detail.value?.kind === 'account' && detail.value.id === id) return
  detail.value = { kind: 'account', id }
}

function openArchive(id: string) {
  if (!id) return
  if (detail.value?.kind === 'archive' && detail.value.id === id) return
  detail.value = { kind: 'archive', id }
}

function closeDetail() {
  detail.value = null
}

// ===== 通用错误处理 =====

function handleForbidden(cause: unknown): boolean {
  if (cause instanceof ApiError && (cause.status === 403 || cause.status === 401)) {
    forbidden.value = true
    return true
  }
  return false
}

function errorText(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message
  return fallback
}

// ===== 账号数据（/api/superadmin/audit/accounts） =====

const accounts = reactive({
  items: [] as AuditAccountSummary[],
  page: 1,
  total: 0,
  totalPages: 1,
  totalAll: 0,
  totals: {} as Record<string, number>,
  facets: { statuses: [] as string[], roles: [] as string[] },
  loading: false,
  error: '',
  loaded: false,
})
const accountFilter = reactive<AuditAccountListFilter>(defaultAccountListFilter())
let accountsSeq = 0

const ACCOUNT_COUNT_CHIPS: ReadonlyArray<{ key: keyof AuditCounts; label: string }> = [
  { key: 'students', label: '学生' },
  { key: 'wrongCards', label: '错题' },
  { key: 'similarCards', label: '同类型题' },
  { key: 'papers', label: '组卷' },
  { key: 'reports', label: '报告' },
  { key: 'profiles', label: '画像' },
  { key: 'documents', label: '文档' },
  { key: 'importedFiles', label: '导入 PDF' },
]

const accountStatusOptions = computed(() => {
  const values = accounts.facets.statuses.length ? accounts.facets.statuses : ['active', 'disabled', 'pending', 'rejected']
  const seen = new Set<string>()
  const out: Array<{ value: string; label: string }> = []
  for (const value of values) {
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push({ value, label: auditStatusText(value) })
  }
  return out
})

async function loadAccounts() {
  if (forbidden.value) return
  const seq = ++accountsSeq
  accounts.loading = true
  accounts.error = ''
  try {
    const query = auditQuery({
      accountId: accountFilter.accountId,
      keyword: accountFilter.keyword,
      status: accountFilter.status,
      role: accountFilter.role,
      hasData: accountFilter.hasData,
      sort: accountFilter.sort,
      pageSize: accountFilter.pageSize,
      page: accountFilter.page || 1,
    })
    const data = await apiGet<AuditAccountListResponse>(`/api/superadmin/audit/accounts?${query}`)
    if (seq !== accountsSeq) return
    accounts.items = Array.isArray(data.items) ? data.items : []
    accounts.page = Number(data.page) || 1
    accounts.total = Number(data.total) || 0
    accounts.totalPages = Math.max(1, Number(data.totalPages) || 1)
    accounts.totalAll = Number(data.totalAll) || 0
    accounts.totals = data.totals || {}
    accounts.facets = { statuses: data.facets?.statuses || [], roles: data.facets?.roles || [] }
    accounts.loaded = true
  } catch (cause) {
    if (seq !== accountsSeq) return
    if (handleForbidden(cause)) return
    accounts.error = errorText(cause, '加载账号数据失败')
  } finally {
    if (seq === accountsSeq) accounts.loading = false
  }
}

function applyAccountFilters() {
  accountFilter.page = 1
  void loadAccounts()
}

function resetAccountFilters() {
  Object.assign(accountFilter, defaultAccountListFilter())
  void loadAccounts()
}

function changeAccountPage(page: number) {
  accountFilter.page = Math.max(1, Math.floor(page))
  void loadAccounts()
}

// ===== 注销归档（/api/superadmin/data-audits 的 archives，旧版为前端筛选+分页） =====

const archives = reactive({
  list: [] as AuditArchiveSummary[],
  loading: false,
  error: '',
  loaded: false,
})
const archiveFilter = reactive<AuditArchiveFilter>(defaultArchiveFilter())
let archivesSeq = 0

const filteredArchives = computed(() => filterAuditArchives(archives.list, archiveFilter))
const archivePageSize = computed(() => Math.max(1, Number(archiveFilter.pageSize) || 10))
const archivePages = computed(() => Math.max(1, Math.ceil(filteredArchives.value.length / archivePageSize.value)))
const archivePage = computed(() => Math.min(Math.max(1, Number(archiveFilter.page) || 1), archivePages.value))
const pagedArchives = computed(() => {
  const start = (archivePage.value - 1) * archivePageSize.value
  return filteredArchives.value.slice(start, start + archivePageSize.value)
})

watch(
  () => [archiveFilter.accountId, archiveFilter.keyword, archiveFilter.dateFrom, archiveFilter.dateTo, archiveFilter.pageSize],
  () => { archiveFilter.page = 1 },
)
watch(archivePages, pages => {
  if (archiveFilter.page > pages) archiveFilter.page = pages
})

async function loadArchives() {
  if (forbidden.value) return
  const seq = ++archivesSeq
  archives.loading = true
  archives.error = ''
  try {
    const data = await apiGet<AuditDataAuditsResponse>('/api/superadmin/data-audits')
    if (seq !== archivesSeq) return
    archives.list = Array.isArray(data.archives) ? data.archives : []
    archives.loaded = true
  } catch (cause) {
    if (seq !== archivesSeq) return
    if (handleForbidden(cause)) return
    archives.error = errorText(cause, '加载注销归档失败')
  } finally {
    if (seq === archivesSeq) archives.loading = false
  }
}

function changeArchivePage(page: number) {
  archiveFilter.page = Math.max(1, Math.min(archivePages.value, Math.floor(page)))
}

function resetArchiveFilters() {
  Object.assign(archiveFilter, defaultArchiveFilter())
}

// ===== 操作记录（/api/superadmin/audit/logs） =====

const events = reactive({
  items: [] as AuditLogEntry[],
  page: 1,
  total: 0,
  totalPages: 1,
  eventOptions: [] as string[],
  loading: false,
  error: '',
  loaded: false,
})
const eventFilter = reactive<AuditGlobalLogFilter>(defaultGlobalLogFilter())
let eventsSeq = 0

const eventSelectOptions = computed(() => {
  const values = [...events.eventOptions]
  if (eventFilter.event && eventFilter.event !== 'all' && !values.includes(eventFilter.event)) values.unshift(eventFilter.event)
  return values.map(value => ({ value, label: auditEventLabel(value) }))
})

const directionHint = computed(() => eventFilter.direction !== 'all' && !eventFilter.accountId.trim())

async function loadEvents() {
  if (forbidden.value) return
  const seq = ++eventsSeq
  events.loading = true
  events.error = ''
  try {
    const query = auditQuery({
      accountId: eventFilter.accountId,
      category: eventFilter.category,
      event: eventFilter.event,
      direction: eventFilter.direction,
      q: eventFilter.q,
      dateFrom: eventFilter.dateFrom,
      dateTo: eventFilter.dateTo,
      pageSize: eventFilter.pageSize,
      page: eventFilter.page || 1,
    })
    const data = await apiGet<AuditLogListResponse>(`/api/superadmin/audit/logs?${query}`)
    if (seq !== eventsSeq) return
    events.items = Array.isArray(data.items) ? data.items : []
    events.page = Number(data.page) || 1
    events.total = Number(data.total) || 0
    events.totalPages = Math.max(1, Number(data.totalPages) || 1)
    events.eventOptions = Array.isArray(data.eventOptions) ? data.eventOptions.map(value => String(value)) : []
    events.loaded = true
  } catch (cause) {
    if (seq !== eventsSeq) return
    if (handleForbidden(cause)) return
    events.error = errorText(cause, '加载操作记录失败')
  } finally {
    if (seq === eventsSeq) events.loading = false
  }
}

function applyEventFilters() {
  eventFilter.page = 1
  void loadEvents()
}

function resetEventFilters() {
  Object.assign(eventFilter, defaultGlobalLogFilter())
  void loadEvents()
}

function changeEventPage(page: number) {
  eventFilter.page = Math.max(1, Math.floor(page))
  void loadEvents()
}

// ===== 页签切换与初始化 =====

async function ensureTab(next: AuditTab) {
  if (next === 'accounts') {
    if (!accounts.loaded && !accounts.loading) await loadAccounts()
  } else if (next === 'archives') {
    if (!archives.loaded && !archives.loading) await loadArchives()
  } else if (!events.loaded && !events.loading) {
    await loadEvents()
  }
}

onMounted(async () => {
  if (!session.loaded) await loadSession()
  sessionReady.value = true
  if (!isSuperAdmin() || forbidden.value) {
    forbidden.value = true
    return
  }
  await ensureTab(tab.value)
})

watch(tab, next => {
  detail.value = null
  if (!forbidden.value && sessionReady.value) void ensureTab(next)
})
</script>

<template>
  <div class="v2-view cuoti-audit-page" data-testid="data-audit-view">
    <div v-if="!sessionReady" class="cuoti-loading">正在检查权限…</div>

    <div v-else-if="forbidden" class="cuoti-audit-empty" data-testid="audit-forbidden">
      <strong>需要超级管理员权限</strong>
      <p>数据审计仅对超级管理员开放，当前账号不是超级管理员。</p>
    </div>

    <AuditDetail
      v-else-if="detail"
      :key="`${detail.kind}:${detail.id}`"
      :kind="detail.kind"
      :target-id="detail.id"
      @back="closeDetail"
    />

    <template v-else>
      <div class="cuoti-audit-toolbar audit-tabs-toolbar">
        <div>
          <h2 class="audit-page-title">数据审计</h2>
          <p class="cuoti-account-note">只读查看每个账号的业务数据、注销归档与操作记录；所有内容都不会在此页面被修改。</p>
        </div>
        <div class="v2-chips audit-top-tabs" role="tablist" aria-label="数据审计">
          <button
            v-for="item in AUDIT_TABS"
            :key="item.id"
            class="v2-chip"
            type="button"
            role="tab"
            :aria-selected="tab === item.id ? 'true' : 'false'"
            :data-active="tab === item.id ? 'true' : 'false'"
            :data-testid="`audit-tab-${item.id}`"
            @click="selectTab(item.id)"
          >{{ item.label }}</button>
        </div>
      </div>

      <!-- ===== 账号数据 ===== -->
      <div v-if="tab === 'accounts'" class="cuoti-audit-v2" data-testid="audit-accounts-panel">
        <div class="cuoti-audit-toolbar">
          <div>
            <p class="cuoti-account-note">只读查看每个账号的全部业务数据、报告与文档、AI 设置和操作日志；筛选和搜索都在服务端完成，不修改任何数据。</p>
          </div>
          <div>
            <button class="cuoti-btn" type="button" :disabled="accounts.loading" @click="loadAccounts">
              {{ accounts.loading ? '刷新中…' : '刷新' }}
            </button>
          </div>
        </div>

        <div class="cuoti-audit-stat-grid">
          <div class="cuoti-audit-stat"><span>账号总数</span><strong>{{ auditNumber(accounts.totals.accounts ?? accounts.total) }}</strong></div>
          <div class="cuoti-audit-stat"><span>学生总数</span><strong>{{ auditNumber(accounts.totals.students) }}</strong></div>
          <div class="cuoti-audit-stat"><span>错题与同类型题</span><strong>{{ auditNumber(accounts.totals.cards) }}</strong></div>
          <div class="cuoti-audit-stat"><span>组卷</span><strong>{{ auditNumber(accounts.totals.papers) }}</strong></div>
          <div class="cuoti-audit-stat"><span>报告与文档</span><strong>{{ auditNumber(accounts.totals.documents) }}</strong></div>
          <div class="cuoti-audit-stat"><span>导入 PDF</span><strong>{{ auditNumber(accounts.totals.importedFiles) }}</strong></div>
        </div>

        <section class="cuoti-account-card cuoti-audit-panel">
          <div class="cuoti-audit-panel-head">
            <h3>账号列表</h3>
            <small>
              {{ accounts.loaded && accounts.totalAll
                ? `全部 ${accounts.totalAll} 个账号 · 当前筛选 ${accounts.total} 个`
                : '可按账号 ID、姓名、邮箱、状态、角色和数据情况筛选' }}
            </small>
          </div>

          <form class="cuoti-audit-filter-grid" @submit.prevent="applyAccountFilters">
            <label class="cuoti-audit-filter-field">
              <span>账号 ID</span>
              <input v-model="accountFilter.accountId" type="text" placeholder="输入账号 ID" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field cuoti-audit-q-field">
              <span>搜索</span>
              <input v-model="accountFilter.keyword" type="text" placeholder="姓名 / 邮箱 / 账号 ID" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>账号状态</span>
              <select v-model="accountFilter.status" @change="applyAccountFilters">
                <option value="all">全部</option>
                <option v-for="option in accountStatusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>账号角色</span>
              <select v-model="accountFilter.role" @change="applyAccountFilters">
                <option value="all">全部</option>
                <option value="super_admin">超级管理员</option>
                <option value="user">教师</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>数据情况</span>
              <select v-model="accountFilter.hasData" @change="applyAccountFilters">
                <option value="all">全部</option>
                <option value="yes">有业务数据</option>
                <option value="no">暂无业务数据</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>排序</span>
              <select v-model="accountFilter.sort" @change="applyAccountFilters">
                <option value="accountId">账号 ID</option>
                <option value="lastLoginDesc">最近登录</option>
                <option value="createdDesc">最近注册</option>
                <option value="name">显示名</option>
                <option value="studentsDesc">学生最多</option>
                <option value="cardsDesc">题目最多</option>
                <option value="papersDesc">组卷最多</option>
                <option value="documentsDesc">文档最多</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>每页显示</span>
              <select v-model.number="accountFilter.pageSize" @change="applyAccountFilters">
                <option :value="10">10 条</option>
                <option :value="20">20 条</option>
                <option :value="50">50 条</option>
              </select>
            </label>
            <div class="cuoti-audit-filter-actions">
              <button class="cuoti-btn cuoti-primary" type="submit" :disabled="accounts.loading">搜索</button>
              <button class="cuoti-btn" type="button" :disabled="accounts.loading" @click="resetAccountFilters">重置筛选</button>
            </div>
          </form>

          <div v-if="accounts.error" class="cuoti-audit-error">
            {{ accounts.error }}
            <button class="cuoti-btn" type="button" @click="loadAccounts">重试</button>
          </div>
          <div v-else-if="accounts.loading && !accounts.loaded" class="cuoti-loading">正在读取账号数据…</div>
          <div v-else-if="!accounts.items.length" class="cuoti-audit-empty">
            <strong>没有符合条件的账号</strong>
            <p>可以清空账号 ID 或搜索词，或调整状态、角色和数据情况筛选。</p>
          </div>
          <template v-else>
            <div class="cuoti-audit-rows">
              <div
                v-for="account in accounts.items"
                :key="account.id"
                class="cuoti-audit-account-row audit-row-clickable"
                data-testid="audit-account-row"
                :data-account-id="account.id"
                tabindex="0"
                @click="openAccount(account.id)"
                @keydown.enter.self="openAccount(account.id)"
              >
                <div class="cuoti-audit-row-main">
                  <div class="cuoti-audit-row-title">
                    <strong>{{ account.displayName || '未命名账号' }}</strong>
                    <span class="cuoti-account-handle">ID {{ account.accountId ?? '' }}</span>
                    <span class="cuoti-audit-pill" :data-role="account.role || 'user'">{{ auditRoleText(account.role || 'user') }}</span>
                    <span class="cuoti-audit-pill" :data-status="account.status || 'active'">{{ auditStatusText(account.status || 'active') }}</span>
                  </div>
                  <div class="cuoti-audit-row-meta">
                    <span>{{ account.email ? `邮箱 ${account.email}` : '未填写邮箱' }}</span>
                    <span>注册 {{ auditDateText(account.createdAt) || '未知' }}</span>
                    <span>最近登录 {{ auditDateText(account.lastLoginAt) || '从未登录' }}</span>
                  </div>
                  <div class="cuoti-audit-count-chips">
                    <span
                      v-for="chip in ACCOUNT_COUNT_CHIPS"
                      :key="chip.key"
                      class="cuoti-audit-count-chip"
                      :class="{ 'is-empty': !auditNumber(account.counts?.[chip.key]) }"
                    >{{ chip.label }} {{ auditNumber(account.counts?.[chip.key]) }}</span>
                  </div>
                </div>
                <div class="cuoti-audit-row-actions">
                  <button class="cuoti-btn cuoti-primary" type="button" @click.stop="openAccount(account.id)">查看全部数据</button>
                </div>
              </div>
            </div>
            <AuditPagination
              :page="accounts.page"
              :total-pages="accounts.totalPages"
              :total="accounts.total"
              :disabled="accounts.loading"
              @change="changeAccountPage"
            />
          </template>
        </section>
      </div>

      <!-- ===== 注销归档 ===== -->
      <div v-else-if="tab === 'archives'" class="cuoti-audit-v2" data-testid="audit-archives-panel">
        <div class="cuoti-audit-toolbar">
          <div>
            <p class="cuoti-account-note">这里保存账号注销前的完整工作区归档内容、账号轨迹和操作日志，仍可筛选、搜索和逐条查看原始内容。</p>
          </div>
          <div>
            <button class="cuoti-btn" type="button" :disabled="archives.loading" @click="loadArchives">
              {{ archives.loading ? '刷新中…' : '刷新' }}
            </button>
          </div>
        </div>

        <section class="cuoti-account-card cuoti-audit-panel">
          <div class="cuoti-audit-panel-head">
            <h3>注销归档</h3>
            <small>共 {{ archives.list.length }} 份归档 · 当前筛选 {{ filteredArchives.length }} 份 · 仅超级管理员可查看</small>
          </div>

          <form class="cuoti-audit-filter-grid" @submit.prevent>
            <label class="cuoti-audit-filter-field">
              <span>原账号 ID</span>
              <input v-model="archiveFilter.accountId" type="text" placeholder="输入原账号 ID" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field cuoti-audit-q-field">
              <span>搜索</span>
              <input v-model="archiveFilter.keyword" type="text" placeholder="姓名 / 原邮箱 / 归档 ID" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>归档日期从</span>
              <input v-model="archiveFilter.dateFrom" type="date">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>归档日期到</span>
              <input v-model="archiveFilter.dateTo" type="date">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>每页显示</span>
              <select v-model.number="archiveFilter.pageSize">
                <option :value="10">10 条</option>
                <option :value="20">20 条</option>
                <option :value="50">50 条</option>
              </select>
            </label>
            <div class="cuoti-audit-filter-actions">
              <button class="cuoti-btn" type="button" @click="resetArchiveFilters">重置筛选</button>
            </div>
          </form>

          <div v-if="archives.error" class="cuoti-audit-error">
            {{ archives.error }}
            <button class="cuoti-btn" type="button" @click="loadArchives">重试</button>
          </div>
          <div v-else-if="archives.loading && !archives.loaded" class="cuoti-loading">正在读取注销归档…</div>
          <div v-else-if="!pagedArchives.length" class="cuoti-audit-empty">
            <strong>{{ archives.list.length ? '没有符合条件的归档' : '还没有已注销账号的数据归档' }}</strong>
            <p>{{ archives.list.length ? '可以调整原账号 ID、搜索词或归档日期。' : '注销账号时会先保存学生、错题、组卷和文档等工作区内容。' }}</p>
          </div>
          <template v-else>
            <div class="cuoti-audit-rows">
              <div
                v-for="archive in pagedArchives"
                :key="archive._id"
                class="cuoti-audit-account-row audit-row-clickable"
                data-testid="audit-archive-row"
                :data-archive-id="archive._id"
                tabindex="0"
                @click="openArchive(archive._id)"
                @keydown.enter.self="openArchive(archive._id)"
              >
                <div class="cuoti-audit-row-main">
                  <div class="cuoti-audit-row-title">
                    <strong>{{ archive.targetDisplayName || '未命名账号' }}</strong>
                    <span class="cuoti-account-handle">原 ID {{ archive.targetAccountId ?? '' }}</span>
                    <span class="cuoti-audit-pill" data-status="deleted">已注销</span>
                  </div>
                  <div class="cuoti-audit-row-meta">
                    <span>归档于 {{ auditDateText(archive.createdAt) || '' }}</span>
                    <span>操作人 {{ archive.hostDisplayName || '超级管理员' }}</span>
                    <span v-if="archive.targetEmail">原邮箱 {{ archive.targetEmail }}</span>
                  </div>
                  <div class="cuoti-audit-row-meta">
                    <span>{{ auditCountText(archive.counts) }}</span>
                    <span>归档 ID {{ archive._id }}</span>
                  </div>
                </div>
                <div class="cuoti-audit-row-actions">
                  <button class="cuoti-btn cuoti-primary" type="button" @click.stop="openArchive(archive._id)">查看归档全部内容</button>
                </div>
              </div>
            </div>
            <AuditPagination
              :page="archivePage"
              :total-pages="archivePages"
              :total="filteredArchives.length"
              :disabled="archives.loading"
              @change="changeArchivePage"
            />
          </template>
        </section>
      </div>

      <!-- ===== 操作记录 ===== -->
      <div v-else class="cuoti-audit-v2" data-testid="audit-events-panel">
        <div class="cuoti-audit-toolbar">
          <div>
            <p class="cuoti-account-note">集中查看账号登录、资料修改、注册审批、管理员操作、数据导入导出、数据转移等操作轨迹，可按账号、事件、日期和关键词筛选。</p>
          </div>
          <div>
            <button class="cuoti-btn" type="button" :disabled="events.loading" @click="loadEvents">
              {{ events.loading ? '刷新中…' : '刷新' }}
            </button>
          </div>
        </div>

        <section class="cuoti-account-card cuoti-audit-panel">
          <div class="cuoti-audit-panel-head">
            <h3>操作记录</h3>
            <small>{{ events.total ? `当前筛选 ${events.total} 条` : '账号操作与数据操作统一时间线' }}</small>
          </div>

          <form class="cuoti-audit-filter-grid" @submit.prevent="applyEventFilters">
            <label class="cuoti-audit-filter-field">
              <span>账号 ID</span>
              <input v-model="eventFilter.accountId" type="text" placeholder="输入账号 ID" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field cuoti-audit-q-field">
              <span>搜索</span>
              <input v-model="eventFilter.q" type="text" placeholder="事件 / 操作人 / 详情关键词" autocomplete="off">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>日志来源</span>
              <select v-model="eventFilter.category" @change="applyEventFilters">
                <option value="all">全部</option>
                <option value="account">账号操作</option>
                <option value="data">数据操作</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>事件类型</span>
              <select v-model="eventFilter.event" @change="applyEventFilters">
                <option value="all">全部事件</option>
                <option v-for="option in eventSelectOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>方向</span>
              <select v-model="eventFilter.direction" @change="applyEventFilters">
                <option value="all">全部</option>
                <option value="actor">作为操作者</option>
                <option value="subject">作为对象</option>
              </select>
            </label>
            <label class="cuoti-audit-filter-field">
              <span>日期从</span>
              <input v-model="eventFilter.dateFrom" type="date" @change="applyEventFilters">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>日期到</span>
              <input v-model="eventFilter.dateTo" type="date" @change="applyEventFilters">
            </label>
            <label class="cuoti-audit-filter-field">
              <span>每页显示</span>
              <select v-model.number="eventFilter.pageSize" @change="applyEventFilters">
                <option :value="20">20 条</option>
                <option :value="50">50 条</option>
                <option :value="100">100 条</option>
              </select>
            </label>
            <div class="cuoti-audit-filter-actions">
              <button class="cuoti-btn cuoti-primary" type="submit" :disabled="events.loading">搜索</button>
              <button class="cuoti-btn" type="button" :disabled="events.loading" @click="resetEventFilters">重置筛选</button>
            </div>
          </form>

          <p v-if="directionHint" class="v2-hint">
            方向筛选需要同时填写账号 ID：后端只对指定账号的时间线标记“作为操作者 / 作为对象”，不填账号 ID 时选择方向不会匹配到记录。
          </p>

          <div v-if="events.error" class="cuoti-audit-error">
            {{ events.error }}
            <button class="cuoti-btn" type="button" @click="loadEvents">重试</button>
          </div>
          <div v-else-if="events.loading && !events.loaded" class="cuoti-loading">正在读取操作日志…</div>
          <div v-else-if="!events.items.length" class="cuoti-audit-empty">
            <strong>没有符合条件的操作日志</strong>
            <p>可以清空账号 ID、关键字或日期范围后重试。</p>
          </div>
          <template v-else>
            <div class="cuoti-audit-log-list">
              <AuditLogItem
                v-for="(entry, index) in events.items"
                :key="entry.key || index"
                :item="entry"
                show-direction
              />
            </div>
            <AuditPagination
              :page="events.page"
              :total-pages="events.totalPages"
              :total="events.total"
              :disabled="events.loading"
              @change="changeEventPage"
            />
          </template>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.audit-tabs-toolbar {
  align-items: center;
}
.audit-page-title {
  margin: 0 0 4px;
  color: var(--cuoti-text);
  font-size: 19px;
  line-height: 1.4;
}
.audit-top-tabs .v2-chip {
  height: 34px;
  padding: 0 16px;
  font-size: 13px;
}
.audit-row-clickable {
  cursor: pointer;
  border-radius: 10px;
  transition: background .15s ease;
}
.audit-row-clickable:hover {
  background: color-mix(in srgb, var(--cuoti-surface-2) 65%, transparent);
}
.audit-row-clickable:focus-visible {
  outline: 2px solid var(--cuoti-accent);
  outline-offset: -2px;
}
@media (max-width: 720px) {
  .audit-tabs-toolbar {
    align-items: flex-start;
  }
}
</style>
