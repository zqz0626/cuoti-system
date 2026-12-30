<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError, apiGet } from '../../api/client'
import {
  AUDIT_SECTION_DEFS,
  auditDateText,
  auditEventLabel,
  auditImportedKindText,
  auditItemTitle,
  auditJsonSafe,
  auditNumber,
  auditRoleText,
  auditSectionLabel,
  auditStatusText,
  defaultCardsFilter,
  defaultDocumentsFilter,
  defaultImportedFilter,
  defaultPapersFilter,
  defaultSectionLogFilter,
  defaultStudentsFilter,
  nonEmptyAuditFacts,
  type AuditAiSectionItem,
  type AuditCardsFilter,
  type AuditCounts,
  type AuditDataRow,
  type AuditDocumentsFilter,
  type AuditFact,
  type AuditFacets,
  type AuditImportedFilter,
  type AuditItemSection,
  type AuditLogEntry,
  type AuditOverview,
  type AuditPapersFilter,
  type AuditSection,
  type AuditSectionDef,
  type AuditSectionLogFilter,
  type AuditSectionResponse,
  type AuditStudentsFilter,
} from '../../lib/audit'
import AuditItemDetail from './AuditItemDetail.vue'
import AuditLogItem from './AuditLogItem.vue'
import AuditPagination from './AuditPagination.vue'

const props = defineProps<{
  kind: 'account' | 'archive'
  targetId: string
}>()

const emit = defineEmits<{ (event: 'back'): void }>()

const isArchive = computed(() => props.kind === 'archive')

// ===== 分栏与概览状态 =====

const section = ref<AuditSection>('overview')
const overview = ref<AuditOverview | null>(null)
const overviewLoading = ref(false)
const overviewError = ref('')
const sectionData = ref<AuditSectionResponse | null>(null)
const sectionLoading = ref(false)
const sectionError = ref('')
const forbidden = ref(false)

// 条目完整内容视图
const itemTarget = ref<{ section: AuditItemSection; id: string; label: string } | null>(null)
const itemData = ref<Record<string, unknown> | null>(null)
const itemLoading = ref(false)
const itemError = ref('')

let overviewSeq = 0
let sectionSeq = 0
let itemSeq = 0

const sectionDefs = computed<AuditSectionDef[]>(() => AUDIT_SECTION_DEFS.filter(def => (
  props.kind === 'account' || (def.key !== 'importedFiles' && def.key !== 'ai')
)))

// ===== 各分栏筛选（字段名与 AuditDetailService 参数一致） =====

const studentsFilter = reactive<AuditStudentsFilter>(defaultStudentsFilter())
const cardsFilter = reactive<AuditCardsFilter>(defaultCardsFilter())
const papersFilter = reactive<AuditPapersFilter>(defaultPapersFilter())
const documentsFilter = reactive<AuditDocumentsFilter>(defaultDocumentsFilter())
const importedFilter = reactive<AuditImportedFilter>(defaultImportedFilter())
const logsFilter = reactive<AuditSectionLogFilter>(defaultSectionLogFilter())

function sectionFilterParams(target: AuditSection): Record<string, unknown> {
  switch (target) {
    case 'students': return { ...studentsFilter }
    case 'cards': return { ...cardsFilter }
    case 'papers': return { ...papersFilter }
    case 'documents': return { ...documentsFilter }
    case 'importedFiles': return { ...importedFilter }
    case 'logs': return { ...logsFilter }
    default: return {}
  }
}

function activeFilter(): { page: number } | null {
  switch (section.value) {
    case 'students': return studentsFilter
    case 'cards': return cardsFilter
    case 'papers': return papersFilter
    case 'documents': return documentsFilter
    case 'importedFiles': return importedFilter
    case 'logs': return logsFilter
    default: return null
  }
}

function endpointFor(kind: 'section' | 'item'): string {
  if (props.kind === 'account') return kind === 'section' ? '/api/superadmin/audit/account' : '/api/superadmin/audit/account-item'
  return kind === 'section' ? '/api/superadmin/audit/archive' : '/api/superadmin/audit/archive-item'
}

function buildSectionQuery(target: AuditSection): string {
  const params = new URLSearchParams()
  params.set(props.kind === 'account' ? 'ownerId' : 'archiveId', props.targetId)
  params.set('section', target)
  if (target !== 'overview' && target !== 'ai') {
    for (const [key, value] of Object.entries(sectionFilterParams(target))) {
      const text = String(value ?? '').trim()
      if (text && text !== 'all') params.set(key, text)
    }
  }
  return params.toString()
}

function errorText(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message
  return fallback
}

function handleForbidden(cause: unknown): boolean {
  if (cause instanceof ApiError && (cause.status === 403 || cause.status === 401)) {
    overviewSeq += 1
    sectionSeq += 1
    itemSeq += 1
    overviewLoading.value = false
    sectionLoading.value = false
    itemLoading.value = false
    forbidden.value = true
    return true
  }
  return false
}

// ===== 数据加载 =====

async function loadSection(target: AuditSection = section.value, clear = false) {
  if (forbidden.value) return
  if (target === 'overview') {
    const seq = ++overviewSeq
    overviewLoading.value = true
    overviewError.value = ''
    try {
      const data = await apiGet<AuditSectionResponse>(`${endpointFor('section')}?${buildSectionQuery('overview')}`)
      if (seq !== overviewSeq) return
      overview.value = data.overview || null
    } catch (cause) {
      if (seq !== overviewSeq) return
      if (handleForbidden(cause)) return
      overviewError.value = errorText(cause, props.kind === 'account' ? '加载账号概览失败' : '加载归档概览失败')
    } finally {
      if (seq === overviewSeq) overviewLoading.value = false
    }
    return
  }
  const seq = ++sectionSeq
  if (clear) {
    sectionData.value = null
    sectionError.value = ''
  }
  sectionLoading.value = true
  sectionError.value = ''
  try {
    const data = await apiGet<AuditSectionResponse>(`${endpointFor('section')}?${buildSectionQuery(target)}`)
    if (seq !== sectionSeq) return
    sectionData.value = data
  } catch (cause) {
    if (seq !== sectionSeq) return
    if (handleForbidden(cause)) return
    sectionData.value = null
    sectionError.value = errorText(cause, '加载分栏数据失败')
  } finally {
    if (seq === sectionSeq) sectionLoading.value = false
  }
}

onMounted(() => {
  void loadSection('overview')
})

function selectSection(next: AuditSection) {
  if (next === section.value || forbidden.value) return
  sectionSeq += 1
  section.value = next
  clearItem()
  sectionData.value = null
  sectionError.value = ''
  sectionLoading.value = false
  void loadSection(next, true)
}

function refreshCurrent() {
  if (itemTarget.value) {
    retryItem()
    return
  }
  void loadSection(section.value)
}

const refreshing = computed(() => {
  if (itemTarget.value) return itemLoading.value
  return section.value === 'overview' ? overviewLoading.value : sectionLoading.value
})

function applySectionFilters() {
  if (section.value === 'overview' || section.value === 'ai') return
  const filter = activeFilter()
  if (filter) filter.page = 1
  void loadSection(section.value, true)
}

function resetSectionFilters() {
  switch (section.value) {
    case 'students': Object.assign(studentsFilter, defaultStudentsFilter()); break
    case 'cards': Object.assign(cardsFilter, defaultCardsFilter()); break
    case 'papers': Object.assign(papersFilter, defaultPapersFilter()); break
    case 'documents': Object.assign(documentsFilter, defaultDocumentsFilter()); break
    case 'importedFiles': Object.assign(importedFilter, defaultImportedFilter()); break
    case 'logs': Object.assign(logsFilter, defaultSectionLogFilter()); break
    default: return
  }
  void loadSection(section.value, true)
}

function changeSectionPage(page: number) {
  const filter = activeFilter()
  if (!filter) return
  filter.page = Math.max(1, Math.floor(page))
  void loadSection(section.value, true)
}

// ===== 分栏数据派生 =====

const rows = computed<AuditDataRow[]>(() => {
  if (section.value === 'overview' || section.value === 'logs' || section.value === 'ai') return []
  const items = sectionData.value?.items
  return Array.isArray(items) ? items as AuditDataRow[] : []
})

const logs = computed<AuditLogEntry[]>(() => {
  if (section.value !== 'logs') return []
  const items = sectionData.value?.items
  return Array.isArray(items) ? items as AuditLogEntry[] : []
})

const aiItem = computed<AuditAiSectionItem | null>(() => {
  if (section.value !== 'ai') return null
  const items = sectionData.value?.items
  return Array.isArray(items) && items.length ? items[0] as AuditAiSectionItem : null
})

const aiPromptsText = computed(() => (aiItem.value?.prompts ? auditJsonSafe(aiItem.value.prompts) : ''))

const pageInfo = computed(() => ({
  total: Number(sectionData.value?.total) || 0,
  totalPages: Math.max(1, Number(sectionData.value?.totalPages) || 1),
  page: Math.max(1, Number(sectionData.value?.page) || 1),
}))

const logEventOptions = computed(() => {
  const raw = sectionData.value?.eventOptions
  const values = Array.isArray(raw) ? raw.map(value => String(value)) : []
  if (logsFilter.event !== 'all' && !values.includes(logsFilter.event)) values.unshift(logsFilter.event)
  return values.map(value => ({ value, label: auditEventLabel(value) }))
})

// ===== 概览派生 =====

function facetList(key: keyof AuditFacets): string[] {
  const facets = overview.value?.facets
  const value = facets ? facets[key] : undefined
  return Array.isArray(value) ? value.map(item => String(item)) : []
}

const documentTypeOptions = computed(() => {
  const values = [...facetList('documentTypes')]
  for (const type of ['学习报告', '学生画像分析']) {
    if (!values.includes(type)) values.push(type)
  }
  return values
})

const titleText = computed(() => {
  const detail = overview.value
  if (!detail) return props.kind === 'archive' ? '数据归档' : '账号数据'
  if (props.kind === 'archive') return `数据归档 · ${detail.displayName || '未命名账号'}（原 ID ${detail.accountId ?? ''}）`
  return `账号数据 · ${detail.displayName || '未命名账号'}（ID ${detail.accountId ?? ''}）`
})

const noteText = computed(() => {
  const detail = overview.value
  if (props.kind === 'archive') {
    if (!detail) return '只读备份，原账号已注销。'
    return `归档于 ${auditDateText(detail.archivedAt) || '未知'} · 操作人 ${detail.archivedBy?.displayName || '超级管理员'} · 只读备份，原账号已注销。`
  }
  if (!detail) return '只读查看这个账号的全部内容。'
  return `只读查看这个账号的全部内容。账号状态 ${auditStatusText(detail.status || 'active')}${detail.email ? ` · 邮箱 ${detail.email}` : ''} · 包含业务数据、AI 设置和操作日志；API Key 不显示。`
})

const avatarLetter = computed(() => String(overview.value?.displayName || '?').slice(0, 1))

const profileSubtitle = computed(() => {
  const detail = overview.value
  if (!detail) return ''
  if (props.kind === 'archive') return '只读归档 · 原账号已注销'
  return `ID ${detail.accountId ?? ''} · ${auditRoleText(detail.role || 'user')} · ${auditStatusText(detail.status || 'active')}`
})

const profileFacts = computed<AuditFact[]>(() => {
  const detail = overview.value
  if (!detail) return []
  if (props.kind === 'archive') {
    return nonEmptyAuditFacts([
      { label: '原账号 ID', value: detail.accountId ?? '' },
      { label: '原邮箱', value: detail.email || '未填写' },
      { label: '归档时间', value: auditDateText(detail.archivedAt) || '未知' },
      { label: '归档操作人', value: detail.archivedBy?.displayName || '超级管理员' },
      { label: '归档 ID', value: detail.id || props.targetId },
      { label: '账号状态', value: '已注销（只读归档）' },
    ])
  }
  const profile = detail.profile || {}
  return nonEmptyAuditFacts([
    { label: '账号角色', value: auditRoleText(detail.role || 'user') },
    { label: '账号状态', value: auditStatusText(detail.status || 'active') },
    { label: '邮箱', value: detail.email || '未填写' },
    { label: '账号 ID', value: detail.accountId ?? '' },
    { label: '账号注册时间', value: auditDateText(detail.createdAt) || '未知' },
    { label: '最近登录', value: auditDateText(detail.lastLoginAt) || '从未登录' },
    { label: '最近更新', value: auditDateText(detail.updatedAt) || '未知' },
    { label: '学校', value: profile.school || '' },
    { label: '学科', value: profile.subject || '' },
    { label: '联系方式', value: profile.contact || '' },
    { label: '生日', value: profile.birthday || '' },
    { label: '头像', value: profile.hasAvatar ? '已上传头像' : '未上传头像' },
    { label: '个人简介', value: profile.bio || '' },
  ])
})

interface OverviewTile {
  section: AuditSection
  label: string
  value: number
}

const overviewTiles = computed<OverviewTile[]>(() => {
  const counts = overview.value?.counts || {}
  const tiles: OverviewTile[] = [
    { section: 'students', label: '学生', value: auditNumber(counts.students) },
    { section: 'cards', label: '错题与同类型题', value: auditNumber(counts.cards) },
    { section: 'papers', label: '组卷', value: auditNumber(counts.papers) },
    { section: 'documents', label: '报告与文档', value: auditNumber(counts.documents) },
  ]
  if (props.kind === 'account') {
    tiles.push({ section: 'importedFiles', label: '导入 PDF', value: auditNumber(counts.importedFiles) })
    tiles.push({ section: 'ai', label: 'AI 模型配置', value: auditNumber(counts.aiConfigs) })
  }
  tiles.push({ section: 'logs', label: '操作日志', value: auditNumber(counts.logs) })
  return tiles
})

function countOf(key?: keyof AuditCounts): number {
  if (!key) return 0
  return auditNumber(overview.value?.counts?.[key])
}

const sectionHint = computed(() => {
  if (section.value === 'logs') return '账号操作和数据操作统一时间线，点击详情查看原始记录'
  if (section.value === 'ai') return '模型配置与提示词（不会显示 API Key）'
  return '服务端筛选、关键词搜索、分页；点击每一行可查看完整原始字段'
})

// ===== 条目详情 =====

function clearItem() {
  itemSeq += 1
  itemTarget.value = null
  itemData.value = null
  itemError.value = ''
  itemLoading.value = false
}

function openItem(sectionName: AuditItemSection, id: string, label: string) {
  if (forbidden.value || !id) return
  itemSeq += 1
  const seq = itemSeq
  itemTarget.value = { section: sectionName, id, label }
  itemData.value = null
  itemError.value = ''
  void fetchItem(seq)
}

async function fetchItem(seq: number) {
  const target = itemTarget.value
  if (!target) return
  itemLoading.value = true
  itemError.value = ''
  try {
    const params = new URLSearchParams()
    params.set(props.kind === 'account' ? 'ownerId' : 'archiveId', props.targetId)
    params.set('section', target.section)
    params.set('itemId', target.id)
    const data = await apiGet<Record<string, unknown>>(`${endpointFor('item')}?${params.toString()}`)
    if (seq !== itemSeq) return
    itemData.value = data || null
  } catch (cause) {
    if (seq !== itemSeq) return
    if (handleForbidden(cause)) return
    itemData.value = null
    itemError.value = errorText(cause, '加载条目详情失败')
  } finally {
    if (seq === itemSeq) itemLoading.value = false
  }
}

function retryItem() {
  if (!itemTarget.value || forbidden.value) return
  itemSeq += 1
  void fetchItem(itemSeq)
}

function closeItem() {
  clearItem()
}
</script>

<template>
  <!-- 权限不足（优先于条目视图：条目请求也可能返回 403） -->
  <div v-if="forbidden" class="cuoti-audit-empty" data-testid="audit-detail-forbidden">
    <strong>需要超级管理员权限</strong>
    <p>当前账号不是超级管理员，无法查看数据审计详情。</p>
    <button class="cuoti-btn" type="button" @click="emit('back')">返回列表</button>
  </div>

  <!-- 条目完整字段视图 -->
  <div v-else-if="itemTarget" class="cuoti-audit-v2" data-testid="audit-item-view">
    <div class="cuoti-audit-toolbar">
      <div class="cuoti-audit-item-title">
        <button class="cuoti-btn" type="button" @click="closeItem">← 返回{{ auditSectionLabel(itemTarget.section, kind) }}列表</button>
        <div>
          <h2>{{ auditSectionLabel(itemTarget.section, kind) }}详情 · {{ itemTarget.label }}</h2>
          <p class="cuoti-account-note">只读查看完整字段与原始数据；不会修改账号内容。</p>
        </div>
      </div>
      <div class="cuoti-audit-detail-actions">
        <button class="cuoti-btn" type="button" :disabled="itemLoading" @click="retryItem">{{ itemLoading ? '刷新中…' : '刷新' }}</button>
      </div>
    </div>
    <section class="cuoti-account-card cuoti-audit-panel cuoti-audit-item-panel">
      <div v-if="itemLoading" class="cuoti-loading">正在读取这条完整内容…</div>
      <div v-else-if="itemError" class="cuoti-audit-error">
        {{ itemError }}
        <button class="cuoti-btn" type="button" @click="retryItem">重试</button>
        <button class="cuoti-btn" type="button" @click="closeItem">返回列表</button>
      </div>
      <div v-else-if="!itemData" class="cuoti-audit-empty">
        <strong>没有找到这条内容</strong>
        <p>可能已被清理，或当前归档未包含这条记录。</p>
      </div>
      <AuditItemDetail v-else :section="itemTarget.section" :item="itemData" />
    </section>
  </div>

  <!-- 详情主视图 -->
  <div v-else class="cuoti-audit-v2" data-testid="audit-detail">
    <div class="cuoti-audit-detail-top">
      <div>
        <h2>{{ titleText }}</h2>
        <p class="cuoti-account-note">{{ noteText }}</p>
      </div>
      <div class="cuoti-audit-detail-actions">
        <button class="cuoti-btn" type="button" :disabled="refreshing" @click="refreshCurrent">{{ refreshing ? '刷新中…' : '刷新' }}</button>
        <button class="cuoti-btn" type="button" @click="emit('back')">{{ isArchive ? '返回归档列表' : '返回账号列表' }}</button>
      </div>
    </div>

    <template v-if="overview">
      <section class="cuoti-account-card cuoti-audit-profile-card">
        <div class="cuoti-audit-profile-head">
          <div class="cuoti-audit-profile-avatar">{{ avatarLetter }}</div>
          <div>
            <h3>{{ overview.displayName || '未命名账号' }}</h3>
            <small>{{ profileSubtitle }}</small>
          </div>
        </div>
        <div class="cuoti-audit-facts">
          <div v-for="fact in profileFacts" :key="fact.label" class="cuoti-audit-fact">
            <span>{{ fact.label }}</span>
            <strong>{{ fact.value }}</strong>
          </div>
        </div>
      </section>

      <nav class="cuoti-audit-tabs" aria-label="数据审计分区">
        <button
          v-for="def in sectionDefs"
          :key="def.key"
          class="cuoti-audit-tab"
          type="button"
          :data-active="section === def.key ? 'true' : 'false'"
          :aria-current="section === def.key ? 'page' : undefined"
          :data-testid="`audit-section-${def.key}`"
          @click="selectSection(def.key)"
        >
          {{ def.key === 'overview' ? (isArchive ? '归档概览' : '账号概览') : def.label }}
          <span v-if="def.countKey">{{ countOf(def.countKey) }}</span>
        </button>
      </nav>

      <section class="cuoti-account-card cuoti-audit-panel">
        <!-- 概览 -->
        <template v-if="section === 'overview'">
          <div v-if="overviewError" class="cuoti-audit-error">
            {{ overviewError }}
            <button class="cuoti-btn" type="button" @click="loadSection('overview')">重试</button>
          </div>
          <div class="cuoti-audit-overview">
            <p class="cuoti-account-note">
              {{ isArchive
                ? '这是账号注销时保存的只读归档；可以继续进入每个分类筛选、搜索、查看完整字段和账号操作轨迹。'
                : '可按分类查看这个账号的全部内容。每个分类都支持服务端筛选、搜索、分页和逐条查看完整原始字段。' }}
            </p>
            <div class="cuoti-audit-overview-grid">
              <button
                v-for="tile in overviewTiles"
                :key="tile.section"
                class="cuoti-audit-overview-tile"
                type="button"
                @click="selectSection(tile.section)"
              >
                <span>{{ tile.label }}</span>
                <strong>{{ tile.value }}</strong>
                <small>点击查看全部</small>
              </button>
            </div>

            <section v-if="!isArchive && overview.ai" class="cuoti-audit-recent">
              <div class="cuoti-audit-section-head">
                <div>
                  <h3>AI 配置</h3>
                  <small>模型配置元信息，不包含 API Key</small>
                </div>
                <button class="cuoti-btn" type="button" @click="selectSection('ai')">查看 AI 设置</button>
              </div>
              <div v-if="overview.ai.configs && overview.ai.configs.length" class="cuoti-audit-ai-configs">
                <div v-for="(config, index) in overview.ai.configs" :key="config.id || index" class="cuoti-audit-ai-config">
                  <div class="cuoti-audit-row-title">
                    <strong>{{ config.name || '未命名配置' }}</strong>
                    <span v-if="String(config.id) === String(overview.ai?.activeConfigId)" class="cuoti-audit-pill" data-status="active">当前使用</span>
                  </div>
                  <small>模型 {{ config.model || '未配置' }}</small>
                  <small>API 地址 {{ config.baseUrl || '未配置' }}</small>
                </div>
              </div>
              <div v-else class="cuoti-audit-empty">
                <strong>还没有模型配置</strong>
              </div>
            </section>

            <section class="cuoti-audit-recent">
              <div class="cuoti-audit-section-head">
                <div>
                  <h3>最近操作</h3>
                  <small>账号操作与数据操作合并时间线</small>
                </div>
                <button class="cuoti-btn" type="button" @click="selectSection('logs')">查看全部操作日志</button>
              </div>
              <div v-if="overview.recentLogs && overview.recentLogs.length" class="cuoti-audit-log-list">
                <AuditLogItem
                  v-for="(entry, index) in overview.recentLogs"
                  :key="entry.key || index"
                  :item="entry"
                  show-direction
                />
              </div>
              <div v-else class="cuoti-audit-empty">
                <strong>暂无操作记录</strong>
              </div>
            </section>
          </div>
        </template>

        <!-- 各分栏 -->
        <template v-else>
          <div class="cuoti-audit-section-head">
            <div>
              <h3>{{ auditSectionLabel(section, kind) }}</h3>
              <small>{{ sectionHint }}</small>
            </div>
            <button
              v-if="section !== 'ai'"
              class="cuoti-btn"
              type="button"
              :disabled="sectionLoading"
              @click="refreshCurrent"
            >{{ sectionLoading ? '刷新中…' : '刷新' }}</button>
          </div>

          <form v-if="section !== 'ai'" class="cuoti-audit-filter-grid" @submit.prevent="applySectionFilters">
            <!-- 学生 -->
            <template v-if="section === 'students'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="studentsFilter.q" type="text" placeholder="姓名 / 年级 / 分组 / 学生 ID" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>年级</span>
                <select v-model="studentsFilter.grade" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('studentGrades')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>分组</span>
                <select v-model="studentsFilter.group" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('studentGroups')" :key="value" :value="value">{{ value }}</option>
                  <option v-if="overview.facets?.blanks?.studentGroup" value="__none__">未分组</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>排序</span>
                <select v-model="studentsFilter.sort" @change="applySectionFilters">
                  <option value="name">姓名 A-Z</option>
                  <option value="nameDesc">姓名 Z-A</option>
                  <option value="newest">最新创建</option>
                  <option value="oldest">最早创建</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="studentsFilter.pageSize" @change="applySectionFilters">
                  <option :value="5">5 条</option>
                  <option :value="10">10 条</option>
                  <option :value="20">20 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <!-- 题库 -->
            <template v-else-if="section === 'cards'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="cardsFilter.q" type="text" placeholder="题目 / 学生 / 知识点 / 错因 / 解析 / 标签 / 来源" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>题目类型</span>
                <select v-model="cardsFilter.cardType" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option value="wrong">错题</option>
                  <option value="similar">同类型题</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>学生</span>
                <select v-model="cardsFilter.student" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardStudents')" :key="value" :value="value">{{ value }}</option>
                  <option v-if="overview.facets?.blanks?.cardStudent" value="__none__">未指定学生</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>年级</span>
                <select v-model="cardsFilter.grade" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardGrades')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>专题</span>
                <select v-model="cardsFilter.topic" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardTopics')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>知识点</span>
                <select v-model="cardsFilter.point" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardPoints')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>错因</span>
                <select v-model="cardsFilter.cause" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardCauses')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>难度</span>
                <select v-model="cardsFilter.difficulty" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardDifficulties')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>分析状态</span>
                <select v-model="cardsFilter.status" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardStatuses')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>来源</span>
                <select v-model="cardsFilter.source" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardSources')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>标签</span>
                <select v-model="cardsFilter.tag" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('cardTags')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>图片附件</span>
                <select v-model="cardsFilter.hasImages" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option value="yes">有图片</option>
                  <option value="no">无图片</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期从</span>
                <input v-model="cardsFilter.dateFrom" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期到</span>
                <input v-model="cardsFilter.dateTo" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>排序</span>
                <select v-model="cardsFilter.sort" @change="applySectionFilters">
                  <option value="dateDesc">日期最新</option>
                  <option value="dateAsc">日期最早</option>
                  <option value="reviewCountDesc">复习次数最多</option>
                  <option value="updatedDesc">最近修改</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="cardsFilter.pageSize" @change="applySectionFilters">
                  <option :value="5">5 条</option>
                  <option :value="10">10 条</option>
                  <option :value="20">20 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <!-- 组卷 -->
            <template v-else-if="section === 'papers'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="papersFilter.q" type="text" placeholder="组卷标题 / 学生 / 题目 / 答案" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>学生</span>
                <select v-model="papersFilter.student" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('paperStudents')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>组卷范围</span>
                <select v-model="papersFilter.scope" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option value="student">学生组卷</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期从</span>
                <input v-model="papersFilter.dateFrom" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期到</span>
                <input v-model="papersFilter.dateTo" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>排序</span>
                <select v-model="papersFilter.sort" @change="applySectionFilters">
                  <option value="dateDesc">日期最新</option>
                  <option value="dateAsc">日期最早</option>
                  <option value="createdAsc">创建时间最早</option>
                  <option value="title">标题</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="papersFilter.pageSize" @change="applySectionFilters">
                  <option :value="5">5 条</option>
                  <option :value="10">10 条</option>
                  <option :value="20">20 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <!-- 报告与文档 -->
            <template v-else-if="section === 'documents'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="documentsFilter.q" type="text" placeholder="标题 / 学生 / 类型 / 摘要 / 正文 / 报告内容" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>文档类型</span>
                <select v-model="documentsFilter.type" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in documentTypeOptions" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>学生</span>
                <select v-model="documentsFilter.student" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('documentStudents')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期从</span>
                <input v-model="documentsFilter.dateFrom" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期到</span>
                <input v-model="documentsFilter.dateTo" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>排序</span>
                <select v-model="documentsFilter.sort" @change="applySectionFilters">
                  <option value="createdDesc">创建时间最新</option>
                  <option value="dateAsc">创建时间最早</option>
                  <option value="updatedDesc">最近修改</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="documentsFilter.pageSize" @change="applySectionFilters">
                  <option :value="5">5 条</option>
                  <option :value="10">10 条</option>
                  <option :value="20">20 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <!-- 导入 PDF -->
            <template v-else-if="section === 'importedFiles'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="importedFilter.q" type="text" placeholder="文件标题 / 文件名 / 学生 / 类型" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>导入类型</span>
                <select v-model="importedFilter.kind" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('importedKinds')" :key="value" :value="value">{{ auditImportedKindText(value) }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>学生</span>
                <select v-model="importedFilter.student" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option v-for="value in facetList('importedStudents')" :key="value" :value="value">{{ value }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期从</span>
                <input v-model="importedFilter.dateFrom" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期到</span>
                <input v-model="importedFilter.dateTo" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="importedFilter.pageSize" @change="applySectionFilters">
                  <option :value="5">5 条</option>
                  <option :value="10">10 条</option>
                  <option :value="20">20 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <!-- 操作日志 -->
            <template v-else-if="section === 'logs'">
              <label class="cuoti-audit-filter-field cuoti-audit-q-field">
                <span>搜索</span>
                <input v-model="logsFilter.q" type="text" placeholder="事件 / 操作人 / 详情关键词" autocomplete="off">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日志来源</span>
                <select v-model="logsFilter.category" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option value="account">账号操作</option>
                  <option value="data">数据操作</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>事件类型</span>
                <select v-model="logsFilter.event" @change="applySectionFilters">
                  <option value="all">全部事件</option>
                  <option v-for="option in logEventOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>方向</span>
                <select v-model="logsFilter.direction" @change="applySectionFilters">
                  <option value="all">全部</option>
                  <option value="actor">本账号发起</option>
                  <option value="subject">作用于本账号</option>
                </select>
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期从</span>
                <input v-model="logsFilter.dateFrom" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>日期到</span>
                <input v-model="logsFilter.dateTo" type="date" @change="applySectionFilters">
              </label>
              <label class="cuoti-audit-filter-field">
                <span>每页显示</span>
                <select v-model.number="logsFilter.pageSize" @change="applySectionFilters">
                  <option :value="10">10 条</option>
                  <option :value="15">15 条</option>
                  <option :value="30">30 条</option>
                  <option :value="50">50 条</option>
                </select>
              </label>
            </template>

            <div class="cuoti-audit-filter-actions">
              <button class="cuoti-btn cuoti-primary" type="submit">搜索</button>
              <button class="cuoti-btn" type="button" @click="resetSectionFilters">重置筛选</button>
            </div>
          </form>

          <!-- 分栏内容 -->
          <div v-if="sectionError" class="cuoti-audit-error">
            {{ sectionError }}
            <button class="cuoti-btn" type="button" @click="loadSection(section, true)">重试</button>
          </div>
          <div v-else-if="sectionLoading && !sectionData" class="cuoti-loading">正在读取这一分类的全部内容…</div>

          <!-- AI 设置 -->
          <template v-else-if="section === 'ai'">
            <div v-if="!aiItem" class="cuoti-audit-empty">
              <strong>没有可读取的 AI 设置</strong>
              <p>该账号没有本地 AI 配置文件。</p>
            </div>
            <div v-else class="cuoti-audit-ai">
              <div v-if="aiItem.configs && aiItem.configs.length" class="cuoti-audit-ai-configs">
                <div v-for="(config, index) in aiItem.configs" :key="config.id || index" class="cuoti-audit-ai-config">
                  <div class="cuoti-audit-row-title">
                    <strong>{{ config.name || '未命名配置' }}</strong>
                    <span v-if="String(config.id) === String(aiItem.activeConfigId)" class="cuoti-audit-pill" data-status="active">当前使用</span>
                  </div>
                  <small>模型 {{ config.model || '未配置' }}</small>
                  <small>API 地址 {{ config.baseUrl || '未配置' }}</small>
                  <small>密钥 {{ config.hasKey ? '已配置（出于安全不显示内容）' : '未配置' }}</small>
                </div>
              </div>
              <div v-else class="cuoti-audit-empty">
                <strong>该账号尚未配置 AI 模型</strong>
              </div>
              <details class="cuoti-audit-json-details">
                <summary>查看该账号保存的提示词、分析与大纲配置</summary>
                <pre v-if="aiPromptsText" class="cuoti-audit-pre">{{ aiPromptsText }}</pre>
                <div v-else class="cuoti-audit-empty">没有保存提示词配置。</div>
              </details>
              <p class="cuoti-account-note">AI 设置来自该账号的本地配置文件。审计页可以查看模型名称、API 地址、是否有密钥以及提示词配置，但不会返回 API Key 明文。</p>
            </div>
          </template>

          <!-- 操作日志 -->
          <template v-else-if="section === 'logs'">
            <div v-if="logs.length" class="cuoti-audit-log-list">
              <AuditLogItem v-for="(entry, index) in logs" :key="entry.key || index" :item="entry" show-direction />
            </div>
            <div v-else class="cuoti-audit-empty">
              <strong>没有符合条件的操作记录</strong>
              <p>可以调整关键词、日志来源、事件类型或日期范围。</p>
            </div>
            <AuditPagination
              :page="pageInfo.page"
              :total-pages="pageInfo.totalPages"
              :total="pageInfo.total"
              :disabled="sectionLoading"
              @change="changeSectionPage"
            />
          </template>

          <!-- 数据分栏（学生 / 题库 / 组卷 / 文档 / 导入 PDF） -->
          <template v-else>
            <div v-if="rows.length" class="cuoti-audit-rows">
              <!-- 学生 -->
              <template v-if="section === 'students'">
                <div v-for="row in rows" :key="row.id || row.originalId" class="cuoti-audit-row" data-testid="audit-row">
                  <div class="cuoti-audit-row-mark">学</div>
                  <div class="cuoti-audit-row-main">
                    <div class="cuoti-audit-row-title">
                      <strong>{{ row.name || '未命名学生' }}</strong>
                      <span class="cuoti-audit-pill">{{ row.grade || '未填写年级' }}</span>
                      <span v-if="row.group" class="cuoti-audit-pill">分组 {{ row.group }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>创建 {{ auditDateText(row.createdAt) || '未知' }}</span>
                      <span>学生 ID {{ row.id }}</span>
                    </div>
                  </div>
                  <div class="cuoti-audit-row-actions">
                    <button class="cuoti-btn" type="button" @click="openItem('students', row.id || '', auditItemTitle('students', row))">查看全部字段</button>
                  </div>
                </div>
              </template>

              <!-- 题库 -->
              <template v-else-if="section === 'cards'">
                <div v-for="row in rows" :key="row.id || row.originalId" class="cuoti-audit-row cuoti-audit-row-card" data-testid="audit-row">
                  <div class="cuoti-audit-row-mark">{{ row.type === 'similar' ? '类' : '题' }}</div>
                  <div class="cuoti-audit-row-main">
                    <div class="cuoti-audit-row-title">
                      <strong>{{ row.student || '未指定学生' }}</strong>
                      <span class="cuoti-audit-pill" :data-kind="row.type === 'similar' ? 'similar' : 'wrong'">{{ row.type === 'similar' ? '同类型题' : '错题' }}</span>
                      <span class="cuoti-audit-pill">{{ row.date || '无日期' }}</span>
                      <span v-if="row.status" class="cuoti-audit-pill">{{ row.status }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>{{ [row.grade, row.topic, row.point, row.cause, row.difficulty].filter(Boolean).join(' · ') || '未填写分类信息' }}</span>
                    </div>
                    <p class="cuoti-audit-row-text">{{ row.text || '（图片题或暂无文字题干）' }}</p>
                    <div class="cuoti-audit-row-meta">
                      <span>{{ row.imageCount ? `图片 ${row.imageCount} 张` : '无图片' }} · 复习 {{ auditNumber(row.reviewCount) }} 次{{ row.tags && row.tags.length ? ` · 标签 ${row.tags.join('、')}` : '' }}{{ row.source ? ` · 来源 ${row.source}` : '' }}</span>
                      <span>ID {{ row.originalId || row.id }}</span>
                    </div>
                  </div>
                  <div class="cuoti-audit-row-actions">
                    <button class="cuoti-btn" type="button" @click="openItem('cards', row.id || '', auditItemTitle('cards', row))">查看全部字段</button>
                  </div>
                </div>
              </template>

              <!-- 组卷 -->
              <template v-else-if="section === 'papers'">
                <div v-for="row in rows" :key="row.id || row.originalId" class="cuoti-audit-row" data-testid="audit-row">
                  <div class="cuoti-audit-row-mark">卷</div>
                  <div class="cuoti-audit-row-main">
                    <div class="cuoti-audit-row-title">
                      <strong>{{ row.title || '未命名组卷' }}</strong>
                      <span class="cuoti-audit-pill">{{ row.scope === 'all' ? '跨学生' : '学生组卷' }}</span>
                      <span class="cuoti-audit-pill">{{ row.date || '无日期' }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>{{ row.student || '未指定学生' }} · {{ auditNumber(row.itemCount) }} 道题 · 作答记录 {{ auditNumber(row.resultCount) }} 条{{ row.answerMode ? ` · 答案 ${row.answerMode}` : '' }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>创建 {{ auditDateText(row.createdAt) || '未知' }}{{ row.completedAt ? ` · 完成 ${auditDateText(row.completedAt)}` : '' }}</span>
                      <span>ID {{ row.id }}</span>
                    </div>
                  </div>
                  <div class="cuoti-audit-row-actions">
                    <button class="cuoti-btn" type="button" @click="openItem('papers', row.id || '', auditItemTitle('papers', row))">查看全部字段</button>
                  </div>
                </div>
              </template>

              <!-- 报告与文档 -->
              <template v-else-if="section === 'documents'">
                <div v-for="row in rows" :key="row.id || row.originalId" class="cuoti-audit-row" data-testid="audit-row">
                  <div class="cuoti-audit-row-mark">{{ row.type === '学生画像分析' ? '像' : row.type === '学习报告' ? '报' : '文' }}</div>
                  <div class="cuoti-audit-row-main">
                    <div class="cuoti-audit-row-title">
                      <strong>{{ row.title || '未命名文档' }}</strong>
                      <span v-if="row.type" class="cuoti-audit-pill">{{ row.type }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>{{ row.student || '未指定学生' }}{{ row.grade ? ` · ${row.grade}` : '' }}{{ row.confidence ? ` · 置信度 ${row.confidence}` : '' }}{{ row.model ? ` · ${row.model}` : '' }}</span>
                    </div>
                    <p v-if="row.excerpt" class="cuoti-audit-row-text">{{ row.excerpt }}</p>
                    <div class="cuoti-audit-row-meta">
                      <span>创建 {{ auditDateText(row.createdAt) || '未知' }}{{ row.updatedAt ? ` · 更新 ${auditDateText(row.updatedAt)}` : '' }} · {{ Math.round(auditNumber(row.size) / 1024) }} KB</span>
                      <span>ID {{ row.originalId || row.id }}</span>
                    </div>
                  </div>
                  <div class="cuoti-audit-row-actions">
                    <button class="cuoti-btn" type="button" @click="openItem('documents', row.id || '', auditItemTitle('documents', row))">查看全部字段</button>
                  </div>
                </div>
              </template>

              <!-- 导入 PDF -->
              <template v-else-if="section === 'importedFiles'">
                <div v-for="row in rows" :key="row.id || row.originalId" class="cuoti-audit-row" data-testid="audit-row">
                  <div class="cuoti-audit-row-mark">PDF</div>
                  <div class="cuoti-audit-row-main">
                    <div class="cuoti-audit-row-title">
                      <strong>{{ row.title || row.name || '导入文件' }}</strong>
                      <span class="cuoti-audit-pill">{{ auditImportedKindText(row.kind) }}</span>
                    </div>
                    <div class="cuoti-audit-row-meta">
                      <span>{{ row.student || '未关联学生' }}{{ row.name ? ` · ${row.name}` : '' }}</span>
                      <span>{{ auditDateText(row.createdAt) }}</span>
                    </div>
                  </div>
                  <div class="cuoti-audit-row-actions">
                    <button class="cuoti-btn" type="button" @click="openItem('importedFiles', row.id || '', auditItemTitle('importedFiles', row))">查看文件信息</button>
                  </div>
                </div>
              </template>
            </div>
            <div v-else class="cuoti-audit-empty">
              <strong>没有符合条件的{{ auditSectionLabel(section, kind) }}</strong>
              <p>可以清空搜索词或放宽筛选条件。</p>
            </div>
            <AuditPagination
              :page="pageInfo.page"
              :total-pages="pageInfo.totalPages"
              :total="pageInfo.total"
              :disabled="sectionLoading"
              @change="changeSectionPage"
            />
          </template>
        </template>
      </section>
    </template>

    <section v-else class="cuoti-account-card cuoti-audit-panel">
      <div v-if="overviewLoading" class="cuoti-loading">正在读取审计概览…</div>
      <div v-else-if="overviewError" class="cuoti-audit-error">
        {{ overviewError }}
        <button class="cuoti-btn" type="button" @click="loadSection('overview')">重试</button>
        <button class="cuoti-btn" type="button" @click="emit('back')">返回列表</button>
      </div>
      <div v-else class="cuoti-audit-empty">
        <strong>没有找到这份数据</strong>
        <p>这份账号或归档可能已被清理。</p>
        <button class="cuoti-btn" type="button" @click="emit('back')">返回列表</button>
      </div>
    </section>
  </div>
</template>
