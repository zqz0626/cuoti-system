/**
 * 数据审计页面共用的类型、默认筛选、标签和格式化工具。
 * 语义对齐旧版 public/app.js 的 audit* / dataAudit* 辅助函数；
 * 接口结构以 Java 版 AuditDetailService / DataAuditService 为准。
 */
import { normalizeAssetPath } from './markdown'

// ===== 页签与分栏 =====

export type AuditTab = 'accounts' | 'archives' | 'events'

export const AUDIT_TABS: ReadonlyArray<{ id: AuditTab; label: string }> = [
  { id: 'accounts', label: '账号数据' },
  { id: 'archives', label: '注销归档' },
  { id: 'events', label: '操作记录' },
]

export function normalizeAuditTab(value: unknown): AuditTab {
  return value === 'archives' || value === 'events' ? value : 'accounts'
}

export type AuditAccountSection = 'overview' | 'students' | 'cards' | 'papers' | 'documents' | 'importedFiles' | 'ai' | 'logs'
export type AuditArchiveSection = 'overview' | 'students' | 'cards' | 'papers' | 'documents' | 'logs'
export type AuditSection = AuditAccountSection | AuditArchiveSection
export type AuditItemSection = 'students' | 'cards' | 'papers' | 'documents' | 'importedFiles'

export interface AuditSectionDef {
  key: AuditAccountSection
  label: string
  countKey?: keyof AuditCounts
}

/** 账号详情分栏；归档详情只保留 overview/students/cards/papers/documents/logs。 */
export const AUDIT_SECTION_DEFS: AuditSectionDef[] = [
  { key: 'overview', label: '账号概览' },
  { key: 'students', label: '学生', countKey: 'students' },
  { key: 'cards', label: '题库', countKey: 'cards' },
  { key: 'papers', label: '组卷', countKey: 'papers' },
  { key: 'documents', label: '报告与文档', countKey: 'documents' },
  { key: 'importedFiles', label: '导入 PDF', countKey: 'importedFiles' },
  { key: 'ai', label: 'AI 设置', countKey: 'aiConfigs' },
  { key: 'logs', label: '操作日志', countKey: 'logs' },
]

// ===== 数据结构（宽松只读接口，字段来自 AuditDetailService / DataAuditService） =====

export interface AuditCounts {
  students?: number
  cards?: number
  wrongCards?: number
  similarCards?: number
  papers?: number
  documents?: number
  reports?: number
  profiles?: number
  importedFiles?: number
  accountLogs?: number
  dataLogs?: number
  logs?: number
  aiConfigs?: number
  snapshots?: number
  [key: string]: number | undefined
}

export interface AuditFacets {
  studentGrades?: string[]
  studentGroups?: string[]
  cardStudents?: string[]
  cardGrades?: string[]
  cardTopics?: string[]
  cardPoints?: string[]
  cardCauses?: string[]
  cardDifficulties?: string[]
  cardStatuses?: string[]
  cardSources?: string[]
  cardTags?: string[]
  paperStudents?: string[]
  documentTypes?: string[]
  documentStudents?: string[]
  importedKinds?: string[]
  importedStudents?: string[]
  importedNames?: string[]
  blanks?: {
    studentGrade?: boolean
    studentGroup?: boolean
    cardStudent?: boolean
  }
}

export interface AuditProfile {
  school?: string
  subject?: string
  contact?: string
  bio?: string
  birthday?: string
  hasAvatar?: boolean
  avatarCrop?: unknown
}

export interface AuditAiConfig {
  id?: string
  name?: string
  baseUrl?: string
  model?: string
  hasKey?: boolean
}

export interface AuditAiSummary {
  available?: boolean
  configs?: AuditAiConfig[]
  activeConfigId?: string
  prompts?: unknown
}

export interface AuditAiSectionItem extends AuditAiSummary {
  id?: string
}

export interface AuditLogUser {
  id?: string
  accountId?: number | null
  displayName?: string
}

export interface AuditLogEntry {
  key?: string
  source?: 'account' | 'data' | string
  event?: string
  eventLabel?: string
  description?: string
  at?: string
  actor?: AuditLogUser
  subject?: AuditLogUser
  direction?: string
  details?: Record<string, unknown> | null
}

export interface AuditOverview {
  kind?: 'account' | 'archive' | string
  id?: string
  accountId?: number | null
  displayName?: string
  email?: string
  status?: string
  role?: string
  createdAt?: string
  updatedAt?: string
  lastLoginAt?: string
  archivedAt?: string
  archivedBy?: AuditLogUser
  profile?: AuditProfile | null
  counts?: AuditCounts
  ai?: AuditAiSummary
  recentLogs?: AuditLogEntry[]
  facets?: AuditFacets
}

export interface AuditAccountSummary {
  id: string
  accountId?: number | null
  displayName?: string
  email?: string
  role?: string
  status?: string
  createdAt?: string
  lastLoginAt?: string
  counts?: AuditCounts
}

export interface AuditAccountListResponse {
  items: AuditAccountSummary[]
  total: number
  page: number
  pageSize?: number
  totalPages: number
  totalAll?: number
  totals?: Record<string, number>
  facets?: { statuses?: string[]; roles?: string[] }
}

export interface AuditArchiveSummary {
  _id: string
  type?: string
  hostOwnerId?: string
  hostAccountId?: number | null
  hostDisplayName?: string
  targetOwnerId?: string
  targetAccountId?: number | null
  targetDisplayName?: string
  targetEmail?: string
  counts?: AuditCounts
  totalRecords?: number
  createdAt?: string
  dataDeletedAt?: string
}

export interface AuditDataAuditsResponse {
  accounts?: AuditAccountSummary[]
  archives?: AuditArchiveSummary[]
  events?: unknown[]
}

export interface AuditLogListResponse {
  items: AuditLogEntry[]
  total: number
  page: number
  pageSize?: number
  totalPages: number
  eventOptions?: string[]
}

/** 分栏列表/日志/概览的统一响应包（按 section 取用 items 或 overview）。 */
export interface AuditSectionResponse {
  section?: string
  overview?: AuditOverview
  items?: unknown[]
  total?: number
  page?: number
  pageSize?: number
  totalPages?: number
  eventOptions?: string[]
}

/** 分栏列表行（学生/题卡/组卷/文档/导入文件）的宽类型，避免模板里按分栏做联合收窄。 */
export interface AuditDataRow {
  id?: string
  originalId?: string
  // students
  name?: string
  grade?: string
  group?: string
  class_name?: string
  createdAt?: string
  // cards
  student?: string
  date?: string
  type?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  text?: string
  imageCount?: number
  reviewCount?: number
  tags?: string[]
  source?: string
  updatedAt?: string
  hasQuestion?: boolean
  hasAnswer?: boolean
  hasAnalysis?: boolean
  // papers
  title?: string
  scope?: string
  itemCount?: number
  resultCount?: number
  answerMode?: string
  completedAt?: string
  hasResults?: boolean
  // documents
  kind?: string
  model?: string
  confidence?: string
  excerpt?: string
  size?: number | string
}

// ===== 筛选默认值（字段名严格对应 AuditDetailService 的参数） =====

export interface AuditAccountListFilter {
  accountId: string
  keyword: string
  status: string
  role: string
  hasData: string
  sort: string
  pageSize: number
  page: number
}

export function defaultAccountListFilter(): AuditAccountListFilter {
  return { accountId: '', keyword: '', status: 'all', role: 'all', hasData: 'all', sort: 'accountId', pageSize: 10, page: 1 }
}

export interface AuditArchiveFilter {
  accountId: string
  keyword: string
  dateFrom: string
  dateTo: string
  pageSize: number
  page: number
}

export function defaultArchiveFilter(): AuditArchiveFilter {
  return { accountId: '', keyword: '', dateFrom: '', dateTo: '', pageSize: 10, page: 1 }
}

export interface AuditGlobalLogFilter {
  accountId: string
  category: string
  event: string
  direction: string
  q: string
  dateFrom: string
  dateTo: string
  pageSize: number
  page: number
}

export function defaultGlobalLogFilter(): AuditGlobalLogFilter {
  return { accountId: '', category: 'all', event: 'all', direction: 'all', q: '', dateFrom: '', dateTo: '', pageSize: 20, page: 1 }
}

export interface AuditStudentsFilter {
  q: string
  grade: string
  group: string
  sort: string
  page: number
  pageSize: number
}

export function defaultStudentsFilter(): AuditStudentsFilter {
  return { q: '', grade: 'all', group: 'all', sort: 'name', page: 1, pageSize: 10 }
}

export interface AuditCardsFilter {
  q: string
  cardType: string
  student: string
  grade: string
  topic: string
  point: string
  cause: string
  difficulty: string
  status: string
  source: string
  tag: string
  hasImages: string
  dateFrom: string
  dateTo: string
  sort: string
  page: number
  pageSize: number
}

export function defaultCardsFilter(): AuditCardsFilter {
  return {
    q: '', cardType: 'all', student: 'all', grade: 'all', topic: 'all', point: 'all', cause: 'all', difficulty: 'all',
    status: 'all', source: 'all', tag: 'all', hasImages: 'all', dateFrom: '', dateTo: '', sort: 'dateDesc', page: 1, pageSize: 10,
  }
}

export interface AuditPapersFilter {
  q: string
  student: string
  scope: string
  dateFrom: string
  dateTo: string
  sort: string
  page: number
  pageSize: number
}

export function defaultPapersFilter(): AuditPapersFilter {
  return { q: '', student: 'all', scope: 'all', dateFrom: '', dateTo: '', sort: 'dateDesc', page: 1, pageSize: 10 }
}

export interface AuditDocumentsFilter {
  q: string
  type: string
  student: string
  dateFrom: string
  dateTo: string
  sort: string
  page: number
  pageSize: number
}

export function defaultDocumentsFilter(): AuditDocumentsFilter {
  return { q: '', type: 'all', student: 'all', dateFrom: '', dateTo: '', sort: 'createdDesc', page: 1, pageSize: 10 }
}

export interface AuditImportedFilter {
  q: string
  kind: string
  student: string
  dateFrom: string
  dateTo: string
  page: number
  pageSize: number
}

export function defaultImportedFilter(): AuditImportedFilter {
  return { q: '', kind: 'all', student: 'all', dateFrom: '', dateTo: '', page: 1, pageSize: 10 }
}

export interface AuditSectionLogFilter {
  q: string
  category: string
  event: string
  direction: string
  dateFrom: string
  dateTo: string
  page: number
  pageSize: number
}

export function defaultSectionLogFilter(): AuditSectionLogFilter {
  return { q: '', category: 'all', event: 'all', direction: 'all', dateFrom: '', dateTo: '', page: 1, pageSize: 15 }
}

// ===== 查询串与列表过滤 =====

/** 组建查询串：跳过 undefined/null、空串和 "all"（"all" 是后端的“不过滤”语义）。 */
export function auditQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    const text = String(value).trim()
    if (!text || text === 'all') continue
    search.set(key, text)
  }
  return search.toString()
}

/** 归档列表在后端没有分页接口，按旧版 filteredAuditArchives 的规则在前端筛选。 */
export function filterAuditArchives(list: AuditArchiveSummary[], filter: AuditArchiveFilter): AuditArchiveSummary[] {
  const accountId = filter.accountId.trim()
  const keyword = filter.keyword.trim().toLowerCase()
  const dateFrom = filter.dateFrom.trim()
  const dateTo = filter.dateTo.trim()
  return list.filter(archive => {
    if (accountId && String(archive.targetAccountId ?? '') !== accountId && String(archive._id || '') !== accountId) return false
    const created = String(archive.createdAt || '')
    if (dateFrom && created.slice(0, 10) < dateFrom) return false
    if (dateTo && created.slice(0, 10) > dateTo) return false
    if (keyword) {
      const hay = [archive.targetDisplayName, archive.targetEmail, archive.targetAccountId, archive._id, archive.hostDisplayName]
        .join(' ').toLowerCase()
      if (!hay.includes(keyword)) return false
    }
    return true
  })
}

// ===== 文案与格式化（对齐旧版 audit* 辅助） =====

export function auditRoleText(role?: string): string {
  return role === 'super_admin' ? '超级管理员' : '教师'
}

export function auditStatusText(status?: string): string {
  if (status === 'deleted') return '已注销'
  if (status === 'pending') return '待审批'
  if (status === 'rejected') return '已拒绝'
  if (status === 'disabled') return '冻结'
  return '正常'
}

export function auditDateText(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const date = new Date(value as string | number)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

export function auditNumber(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

export function auditImportedKindText(kind?: string): string {
  if (kind === 'paper_pdf') return '组卷 PDF'
  if (kind === 'report_pdf') return '报告 PDF'
  return kind || '导入文件'
}

export function auditSectionLabel(section: string, kind: 'account' | 'archive' = 'account'): string {
  if (section === 'overview') return kind === 'archive' ? '归档概览' : '账号概览'
  const labels: Record<string, string> = {
    students: '学生',
    cards: '题库',
    papers: '组卷',
    documents: '报告与文档',
    importedFiles: '导入 PDF',
    ai: 'AI 设置',
    logs: '操作日志',
  }
  return labels[section] || section
}

/** 归档列表摘要文案（学生/题卡/组卷/文档）。 */
export function auditCountText(counts?: AuditCounts | null): string {
  if (!counts) return '无业务数据'
  const parts = [
    counts.students ? `学生 ${counts.students}` : '',
    counts.cards ? `错题 ${counts.cards}` : '',
    counts.papers ? `组卷 ${counts.papers}` : '',
    counts.documents ? `文档 ${counts.documents}` : '',
  ].filter(Boolean)
  return parts.join(' · ') || '无业务数据'
}

const AUDIT_EVENT_LABELS: Record<string, string> = {
  registration_created: '提交注册申请',
  registration_approved: '注册申请通过',
  registration_rejected: '注册申请未通过',
  profile_updated: '修改个人资料',
  password_changed: '修改密码',
  password_reset: '邮箱重置密码',
  login_code: '验证码登录',
  login_success: '密码登录成功',
  logout: '退出登录',
  email_verified: '验证邮箱',
  verification_sent: '发送验证码',
  verification_send_failed: '验证码发送失败',
  account_request_created: '提交账号申请',
  account_request_updated: '修改账号申请',
  account_request_withdrawn: '撤回账号申请',
  account_request_deleted: '删除账号申请',
  account_request_deleted_batch: '批量删除账号申请',
  account_request_rejected: '拒绝账号申请',
  account_request_approved: '通过账号申请',
  superadmin_user_updated: '管理员修改账号信息',
  superadmin_user_deleted: '管理员注销账号并归档',
  superadmin_users_deleted_batch: '管理员批量注销账号',
  super_admin_promoted: '提升为超级管理员',
  extra_super_admins_demoted: '调整超级管理员',
  legacy_admin_demoted: '旧管理员角色降级',
  admin_seeded: '创建初始管理员',
  users_migrated_from_file: '迁移旧版账号',
  data_exported: '导出数据包',
  data_imported: '导入数据包',
  data_transferred: '复制数据给账号',
  account_deleted_archive: '注销账号并归档',
}

export function auditEventLabel(event?: string): string {
  if (!event) return ''
  return AUDIT_EVENT_LABELS[event] || event
}

export function auditLogSourceText(source?: string): string {
  return source === 'data' ? '数据操作' : '账号操作'
}

export function auditLogDirectionText(direction?: string): string {
  if (direction === 'actor') return '本账号发起'
  if (direction === 'subject') return '作用于本账号'
  return ''
}

function auditLogUserText(prefix: string, user?: AuditLogUser | null): string {
  if (!user?.displayName) return ''
  const accountId = user.accountId
  return `${prefix} ${user.displayName}${accountId !== null && accountId !== undefined ? `（ID ${accountId}）` : ''}`
}

export function auditLogActorText(actor?: AuditLogUser | null): string {
  return auditLogUserText('操作人', actor)
}

export function auditLogSubjectText(subject?: AuditLogUser | null): string {
  return auditLogUserText('关联账号', subject)
}

/** 旧版 auditLogItemHtml 的 hasDetails 判定：至少有一个“非空”字段才显示“查看详情”。 */
export function hasAuditLogDetails(details: unknown): boolean {
  if (!details || typeof details !== 'object') return false
  return Object.values(details as Record<string, unknown>).some(value => !isEmptyDetailValue(value))
}

function isEmptyDetailValue(value: unknown): boolean {
  if (value === '' || value === null || value === undefined) return true
  if (typeof value === 'object') return Object.keys(value as object).length === 0
  return false
}

/**
 * 旧版 auditLogJsonSafe：格式化 JSON，并剔除 ownerId、指定字段与疑似密钥字段（apiKey/authorization/secret/password）。
 */
export function auditJsonSafe(value: unknown, exclude: string[] = []): string {
  const skip = new Set(exclude)
  const seen = new WeakSet<object>()
  const redact = /api[-_]?key|authorization|secret|password/i
  try {
    const out = JSON.stringify(value, (key: string, item: unknown) => {
      if (key === 'ownerId' || skip.has(key) || redact.test(key)) return undefined
      if (item && typeof item === 'object') {
        if (seen.has(item)) return '[重复引用]'
        seen.add(item)
      }
      return item
    }, 2)
    return out ?? ''
  } catch {
    return String(value)
  }
}

// ===== 条目详情辅助 =====

export interface AuditFact {
  label: string
  value: string | number | null | undefined
}

export function nonEmptyAuditFacts(facts: AuditFact[]): AuditFact[] {
  return facts.filter(fact => fact.value !== undefined && fact.value !== null && String(fact.value).trim() !== '')
}

export function auditItemTitle(section: string, item?: AuditDataRow | null): string {
  const row = item || {}
  if (section === 'cards') return `${row.type === 'similar' ? '同类型题' : '错题'} · ${row.student || '未指定学生'}`
  if (section === 'papers') return row.title || '未命名组卷'
  if (section === 'documents') return row.title || row.type || '未命名文档'
  if (section === 'students') return row.name || '未命名学生'
  if (section === 'importedFiles') return row.title || row.name || '导入文件'
  return row.id || section
}

/** 把卡片图片字段（字符串或 {url/dataUrl/src/path}）转成可用的 img src。 */
export function auditImageSrc(image: unknown): string {
  if (typeof image === 'string') return auditAssetUrl(image)
  if (image && typeof image === 'object') {
    const record = image as Record<string, unknown>
    const raw = record.url ?? record.dataUrl ?? record.src ?? record.path
    return typeof raw === 'string' ? auditAssetUrl(raw) : ''
  }
  return ''
}

function auditAssetUrl(value: string): string {
  const text = value.trim()
  if (!text) return ''
  if (/^(?:https?:)?\/\//i.test(text) || /^data:image\//i.test(text) || /^blob:/i.test(text) || /^\/api\/asset\?/i.test(text)) return text
  return `/api/asset?path=${encodeURIComponent(normalizeAssetPath(text))}`
}

export function auditImageSources(images: unknown): string[] {
  if (!Array.isArray(images)) return []
  return images.map(auditImageSrc).filter(Boolean)
}
