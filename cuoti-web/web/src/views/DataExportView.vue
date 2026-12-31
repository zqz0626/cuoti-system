<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { apiGet, apiSend, apiUpload } from '../api/client'
import ExportOptionsPanel from '../components/ExportOptionsPanel.vue'
import TasksPanel from '../components/TasksPanel.vue'
import {
  HISTORY_PAGE_SIZE,
  IMPORT_SET_KEYS,
  WRONG_FILTER_META,
  WRONG_FILTER_ORDER,
  defaultWrongFilter,
  exportFieldList,
  exportQueryTokens,
  filenameFromDisposition,
  filterExportPdfItems,
  filterExportProfiles,
  filterExportStudents,
  filterWrongCards,
  formatAccountDate,
  historyCounts,
  importItemStudentIds,
  normalizeWrongFilter,
  optionalExportFieldKeys,
  pruneSelection,
  selectedExportFields,
  uniqueOptions,
  wrongFilterOptionValues,
  type ExportCard,
  type ExportCatalogData,
  type ExportFieldGroup,
  type ExportHistoryItem,
  type ExportPaper,
  type ExportPrivacyKey,
  type ExportProfile,
  type ExportReport,
  type ExportStudent,
  type ImportCard,
  type ImportDocument,
  type ImportHistoryItem,
  type ImportImportedFile,
  type ImportLinkedItem,
  type ImportPaper,
  type ImportPdf,
  type ImportPreviewData,
  type ImportReport,
  type ImportResult,
  type ImportSelectionPayload,
  type ImportSetKey,
  type ImportStudent,
  type PdfFilter,
  type PdfKind,
  type SuperUserRecord,
  type TransferResult,
  type TransferTarget,
} from '../lib/export-options'
import { exportPageState } from '../lib/export-store'
import { enrichImportPreviewFromZip } from '../lib/import-details'
import { isSuperAdmin, session } from '../lib/session'

const route = useRoute()
const router = useRouter()
const state = exportPageState
const fileInput = ref<HTMLInputElement | null>(null)

// ===== 地址栏 tab 同步 =====

const MODE_TABS = [
  { id: 'export', label: '导出' },
  { id: 'import', label: '导入' },
  { id: 'history', label: '历史记录' },
  { id: 'tasks', label: '后台任务' },
] as const
type ExportMode = (typeof MODE_TABS)[number]['id']
type ExportType = 'students' | 'wrong' | 'papers' | 'reports' | 'profiles'
type ExportTabValue = ExportType | 'import' | 'history' | 'tasks'

/** 导出按数据类型区分：学生资料包、题目、组卷、报告、画像分析各走对应的导出接口。 */
const EXPORT_TYPE_TABS: Array<{ id: ExportType; label: string; superAdminHidden?: boolean }> = [
  { id: 'students', label: '学生' },
  { id: 'wrong', label: '题目' },
  { id: 'papers', label: '组卷' },
  { id: 'reports', label: '报告', superAdminHidden: true },
  { id: 'profiles', label: '画像分析', superAdminHidden: true },
]

const ALL_TAB_IDS: ExportTabValue[] = ['students', 'wrong', 'papers', 'reports', 'profiles', 'import', 'history', 'tasks']
const superAdmin = computed(() => isSuperAdmin())

const requestedTab = computed<ExportTabValue | ''>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' && (ALL_TAB_IDS as string[]).includes(value) ? value as ExportTabValue : ''
})
/** 与旧版一致：超级管理员看不到「报告」「画像分析」导出。 */
const visibleTypeTabs = computed(() => EXPORT_TYPE_TABS.filter(tab => !(tab.superAdminHidden && superAdmin.value)))
const availableTabIds = computed<ExportTabValue[]>(() => [...visibleTypeTabs.value.map(tab => tab.id), 'import', 'history', 'tasks'])
const activeTab = computed<ExportTabValue>(() => {
  const requested = requestedTab.value
  return requested && availableTabIds.value.includes(requested) ? requested : 'students'
})
const exportMode = computed<ExportMode>(() => (
  activeTab.value === 'import' ? 'import'
    : activeTab.value === 'history' ? 'history'
      : activeTab.value === 'tasks' ? 'tasks' : 'export'
))

watch([activeTab, requestedTab], () => {
  if (requestedTab.value === activeTab.value) return
  void router.replace({ query: { ...route.query, tab: activeTab.value } }).catch(() => { /* 导航被取消时忽略 */ })
}, { immediate: true })

function switchTab(tab: ExportTabValue): void {
  if (!availableTabIds.value.includes(tab) || activeTab.value === tab) return
  setMessage('')
  state.historyPage = 1
  void router.replace({ query: { ...route.query, tab } }).catch(() => { /* 导航被取消时忽略 */ })
}

/** 顶层模式切换：进入「导出」时回到上次数据类型（默认学生）；导入/历史/后台任务走各自的 tab。 */
const lastExportType = ref<ExportType>('students')
watch(activeTab, tab => { if (tab !== 'import' && tab !== 'history' && tab !== 'tasks') lastExportType.value = tab })
function switchMode(mode: ExportMode): void {
  if (mode === 'export') {
    if (exportMode.value !== 'export') switchTab(lastExportType.value)
    return
  }
  switchTab(mode)
}

// ===== 消息 / 错误 =====

function setMessage(text: string, error = false): void {
  state.message = text ? { text, error } : null
}

function errorText(cause: unknown, fallback: string): string {
  const text = cause instanceof Error ? cause.message : ''
  return text || fallback
}

// ===== 目录 / 账号列表 =====

function normalizeCatalog(raw: Partial<ExportCatalogData> | null | undefined): ExportCatalogData {
  return {
    fields: Array.isArray(raw?.fields) ? raw.fields : [],
    students: Array.isArray(raw?.students) ? raw.students : [],
    cards: Array.isArray(raw?.cards) ? raw.cards : [],
    papers: Array.isArray(raw?.papers) ? raw.papers : [],
    reports: Array.isArray(raw?.reports) ? raw.reports : [],
    profiles: Array.isArray(raw?.profiles) ? raw.profiles : [],
    importedFiles: Array.isArray(raw?.importedFiles) ? raw.importedFiles : [],
  }
}

async function loadCatalog(force = false): Promise<void> {
  if (state.catalogLoading) return
  if (state.catalog && !force) return
  state.catalogLoading = true
  state.catalogError = ''
  try {
    const raw = await apiGet<Partial<ExportCatalogData>>('/api/data/export/catalog')
    const next = normalizeCatalog(raw)
    state.catalog = next
    const optional = optionalExportFieldKeys(next.fields)
    if (!state.fieldsInitialized) {
      // 首次加载默认全选可选字段（与旧版 loadExportCatalog 一致）。
      state.selectedOptionalFields = [...optional]
      state.fieldsInitialized = true
    } else {
      state.selectedOptionalFields = state.selectedOptionalFields.filter(key => optional.includes(key))
    }
    state.selectedStudentIds = pruneSelection(state.selectedStudentIds, next.students)
    state.selectedCardIds = pruneSelection(state.selectedCardIds, next.cards)
    state.selectedPaperIds = pruneSelection(state.selectedPaperIds, next.papers)
    state.selectedReportIds = pruneSelection(state.selectedReportIds, next.reports)
    state.selectedProfileIds = pruneSelection(state.selectedProfileIds, next.profiles)
    state.wrongFilter = normalizeWrongFilter(state.wrongFilter, next.cards)
    void loadTransferTargets()
  } catch (cause) {
    state.catalogError = errorText(cause, '加载可导出数据失败')
  } finally {
    state.catalogLoading = false
  }
}

function retryCatalog(): void {
  state.catalogError = ''
  void loadCatalog(true)
}

async function loadTransferTargets(force = false): Promise<void> {
  if (!isSuperAdmin()) {
    state.transferTargets = []
    state.transferTargetId = ''
    state.transferTargetsLoaded = true
    return
  }
  if (state.transferTargetsLoading) return
  if (state.transferTargetsLoaded && !force) return
  state.transferTargetsLoading = true
  state.transferTargetsError = ''
  try {
    // 与旧版 loadExportCatalog 一致：普通用户列表其余启用账号作为接收方（排除自己）。
    const data = await apiGet<{ users?: SuperUserRecord[] }>('/api/superadmin/users')
    const selfId = String(session.user?.id ?? '')
    state.transferTargets = (data.users || [])
      .filter(user => String(user.id ?? '') !== selfId && user.status === 'active')
      .map<TransferTarget>(user => ({
        id: String(user.id ?? ''),
        accountId: user.accountId ?? null,
        displayName: user.displayName || '',
        email: user.email || '',
      }))
      .filter(target => Boolean(target.id))
    if (state.transferTargetId && !state.transferTargets.some(target => target.id === state.transferTargetId)) state.transferTargetId = ''
    state.transferTargetsLoaded = true
  } catch (cause) {
    state.transferTargets = []
    state.transferTargetsError = errorText(cause, '加载接收账号失败')
  } finally {
    state.transferTargetsLoading = false
  }
}

// ===== 字段 / 隐私 =====

const catalog = computed(() => state.catalog)
const fieldGroups = computed<ExportFieldGroup[]>(() => state.catalog?.fields || [])
const optionalFieldKeys = computed(() => exportFieldList(fieldGroups.value).filter(field => !field.required).map(field => field.key))
const selectedFieldKeys = computed(() => selectedExportFields(fieldGroups.value, state.selectedOptionalFields))

function toggleOptionalField(key: string, checked: boolean): void {
  const selected = new Set(state.selectedOptionalFields.filter(item => optionalFieldKeys.value.includes(item)))
  if (checked) selected.add(key)
  else selected.delete(key)
  state.selectedOptionalFields = optionalFieldKeys.value.filter(item => selected.has(item))
}

function toggleAllOptionalFields(): void {
  const all = optionalFieldKeys.value
  const allSelected = all.length > 0 && all.every(key => state.selectedOptionalFields.includes(key))
  state.selectedOptionalFields = allSelected ? [] : [...all]
}

function togglePrivacy(key: ExportPrivacyKey, checked: boolean): void {
  state.privacy[key] = checked
}

// ===== 学生 =====

const students = computed<ExportStudent[]>(() => state.catalog?.students || [])
const filteredStudents = computed(() => filterExportStudents(students.value, state.studentFilter))
const studentGradeOptions = computed(() => uniqueOptions(students.value, student => student.grade, '未填写年级'))
const studentGroupOptions = computed(() => uniqueOptions(students.value, student => student.group || student.class_name, '未分组'))
const validSelectedStudentIds = computed(() => pruneSelection(state.selectedStudentIds, students.value))
const selectedStudents = computed(() => {
  const ids = new Set(validSelectedStudentIds.value)
  return students.value.filter(student => ids.has(String(student.id)))
})
const allVisibleStudentsSelected = computed(() => {
  const ids = new Set(validSelectedStudentIds.value)
  return filteredStudents.value.length > 0 && filteredStudents.value.every(student => ids.has(String(student.id)))
})

function toggleStudent(id: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(validSelectedStudentIds.value)
  if (checked) next.add(String(id))
  else next.delete(String(id))
  state.selectedStudentIds = [...next]
}

function toggleAllStudents(): void {
  const next = new Set(validSelectedStudentIds.value)
  if (allVisibleStudentsSelected.value) {
    for (const student of filteredStudents.value) next.delete(String(student.id))
  } else {
    for (const student of filteredStudents.value) next.add(String(student.id))
  }
  state.selectedStudentIds = [...next]
}

function removeStudent(id: string): void {
  state.selectedStudentIds = validSelectedStudentIds.value.filter(item => item !== String(id))
}

const allStudentIncludesOn = computed(() => {
  const sw = state.switches
  return sw.includeStudentCards && sw.includeStudentProfiles && sw.includeStudentPapers && sw.includeStudentReports
    && sw.includeStudentDocuments && sw.includeStudentImportedFiles
})

function toggleAllStudentIncludes(): void {
  const next = !allStudentIncludesOn.value
  state.switches.includeStudentCards = next
  state.switches.includeStudentProfiles = next
  state.switches.includeStudentPapers = next
  state.switches.includeStudentReports = next
  state.switches.includeStudentDocuments = next
  state.switches.includeStudentImportedFiles = next
}

function studentMeta(student: ExportStudent): string {
  return [
    student.grade || '未填写年级',
    student.group || '未分组',
    `错题 ${student.wrongCardCount ?? student.cardCount ?? 0}`,
    `同类型题 ${student.similarCardCount ?? 0}`,
    `组卷 ${student.paperCount ?? 0}`,
    `报告 ${student.reportCount ?? 0}`,
    `画像 ${student.profileCount ?? 0}`,
  ].join(' · ')
}

// ===== 题目 =====

const cards = computed<ExportCard[]>(() => state.catalog?.cards || [])
const filteredCards = computed(() => filterWrongCards(cards.value, state.wrongFilter))
const validSelectedCardIds = computed(() => pruneSelection(state.selectedCardIds, cards.value))
const selectedCards = computed(() => {
  const ids = new Set(validSelectedCardIds.value)
  return cards.value.filter(card => ids.has(String(card.id)))
})
const allVisibleCardsSelected = computed(() => {
  const ids = new Set(validSelectedCardIds.value)
  return filteredCards.value.length > 0 && filteredCards.value.every(card => ids.has(String(card.id)))
})
const wrongFilterFields = computed(() => WRONG_FILTER_ORDER.map(key => ({
  key,
  label: WRONG_FILTER_META[key].label,
  all: WRONG_FILTER_META[key].all,
  options: wrongFilterOptionValues(cards.value, key),
})))

function resetWrongFilter(): void {
  state.wrongFilter = defaultWrongFilter()
}

function toggleCard(id: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(validSelectedCardIds.value)
  if (checked) next.add(String(id))
  else next.delete(String(id))
  state.selectedCardIds = [...next]
}

function toggleAllCards(): void {
  const next = new Set(validSelectedCardIds.value)
  if (allVisibleCardsSelected.value) {
    for (const card of filteredCards.value) next.delete(String(card.id))
  } else {
    for (const card of filteredCards.value) next.add(String(card.id))
  }
  state.selectedCardIds = [...next]
}

function removeCard(id: string): void {
  state.selectedCardIds = validSelectedCardIds.value.filter(item => item !== String(id))
}

function cardMeta(card: ExportCard): string {
  return [
    card.topic ? `专题 ${card.topic}` : '',
    card.point ? `知识点 ${card.point}` : '',
    card.cause ? `错因 ${card.cause}` : '',
    card.difficulty ? `难度 ${card.difficulty}` : '',
    card.status ? `状态 ${card.status}` : '',
    card.source ? `来源 ${card.source}` : '',
    ...(Array.isArray(card.tags) ? card.tags.map(tag => `#${tag}`) : []),
  ].filter(Boolean).join(' · ')
}

function cardBasketMeta(card: ExportCard): string {
  return [card.student || '未填写学生', card.grade || '未填写年级', card.type === 'similar' ? '同类型题' : '错题'].join(' · ')
}

// ===== 组卷 / 报告 =====

const pdfKind = computed<PdfKind>(() => activeTab.value === 'papers' ? 'papers' : 'reports')
const pdfItems = computed<Array<ExportPaper | ExportReport>>(() => pdfKind.value === 'papers' ? (state.catalog?.papers || []) : (state.catalog?.reports || []))
const pdfFilter = computed<PdfFilter>(() => pdfKind.value === 'papers' ? state.paperFilter : state.reportFilter)
const filteredPdfItems = computed(() => filterExportPdfItems(pdfKind.value, pdfItems.value, pdfFilter.value))
const pdfStudentOptions = computed(() => uniqueOptions(pdfItems.value, item => item.student, '未填写学生'))
const pdfSelectedRawIds = computed(() => pdfKind.value === 'papers' ? state.selectedPaperIds : state.selectedReportIds)
const validSelectedPdfIds = computed(() => pruneSelection(pdfSelectedRawIds.value, pdfItems.value))
const selectedPdfItems = computed(() => {
  const ids = new Set(validSelectedPdfIds.value)
  return pdfItems.value.filter(item => ids.has(String(item.id)))
})
const allVisiblePdfSelected = computed(() => {
  const ids = new Set(validSelectedPdfIds.value)
  return filteredPdfItems.value.length > 0 && filteredPdfItems.value.every(item => ids.has(String(item.id)))
})
const pdfLabel = computed(() => pdfKind.value === 'papers' ? '组卷' : '报告')

function setPdfFilterField(field: keyof PdfFilter, event: Event): void {
  const value = (event.target as HTMLInputElement | HTMLSelectElement).value
  if (pdfKind.value === 'papers') state.paperFilter[field] = value
  else state.reportFilter[field] = value
}

function setPdfSelection(ids: string[]): void {
  if (pdfKind.value === 'papers') state.selectedPaperIds = ids
  else state.selectedReportIds = ids
}

function togglePdfItem(id: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(validSelectedPdfIds.value)
  if (checked) next.add(String(id))
  else next.delete(String(id))
  setPdfSelection([...next])
}

function toggleAllPdfs(): void {
  const next = new Set(validSelectedPdfIds.value)
  if (allVisiblePdfSelected.value) {
    for (const item of filteredPdfItems.value) next.delete(String(item.id))
  } else {
    for (const item of filteredPdfItems.value) next.add(String(item.id))
  }
  setPdfSelection([...next])
}

function removePdfItem(id: string): void {
  setPdfSelection(validSelectedPdfIds.value.filter(item => item !== String(id)))
}

function pdfRowMeta(kind: PdfKind, item: ExportPaper | ExportReport): string {
  if (kind === 'papers') {
    const paper = item as ExportPaper
    return [paper.student, paper.date, `${paper.itemCount ?? 0} 题`].filter(Boolean).join(' · ')
  }
  const report = item as ExportReport
  return [report.student, formatAccountDate(report.createdAt)].filter(Boolean).join(' · ')
}

// ===== 画像分析 =====

const profiles = computed<ExportProfile[]>(() => state.catalog?.profiles || [])
const filteredProfiles = computed(() => filterExportProfiles(profiles.value, state.profileFilter))
const profileStudentOptions = computed(() => uniqueOptions(profiles.value, profile => profile.student, '未填写学生'))
const profileGradeOptions = computed(() => uniqueOptions(profiles.value, profile => profile.grade, '未填写年级'))
const profileConfidenceOptions = computed(() => uniqueOptions(profiles.value, profile => profile.confidence, '未填写置信度'))
const validSelectedProfileIds = computed(() => pruneSelection(state.selectedProfileIds, profiles.value))
const selectedProfileSet = computed(() => new Set(validSelectedProfileIds.value))
const selectedVisibleProfilesCount = computed(() => filteredProfiles.value.filter(profile => selectedProfileSet.value.has(String(profile.id))).length)
const allVisibleProfilesSelected = computed(() => filteredProfiles.value.length > 0 && filteredProfiles.value.every(profile => selectedProfileSet.value.has(String(profile.id))))

function toggleProfile(id: string, event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const next = new Set(validSelectedProfileIds.value)
  if (checked) next.add(String(id))
  else next.delete(String(id))
  state.selectedProfileIds = [...next]
}

function toggleAllProfiles(): void {
  const next = new Set(validSelectedProfileIds.value)
  if (allVisibleProfilesSelected.value) {
    for (const profile of filteredProfiles.value) next.delete(String(profile.id))
  } else {
    for (const profile of filteredProfiles.value) next.add(String(profile.id))
  }
  state.selectedProfileIds = [...next]
}

function profileMeta(profile: ExportProfile): string {
  return [
    profile.student,
    profile.grade,
    profile.confidence ? `置信度 ${profile.confidence}` : '',
    formatAccountDate(profile.createdAt),
  ].filter(Boolean).join(' · ')
}

// ===== 导出下载 =====

function redirectToLogin(): void {
  if (location.pathname.startsWith('/app')) location.hash = '#/login'
  else location.href = '/app/#/login'
}

/** POST JSON → 二进制 ZIP；失败响应为 JSON 错误；从 Content-Disposition 取文件名并用隐藏链接触发下载。 */
async function downloadZip(url: string, payload: Record<string, unknown>, fallbackName: string): Promise<string> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { accept: 'application/json, application/zip', 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  })
  if (response.status === 401) {
    redirectToLogin()
    throw new Error('需要登录')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string; message?: string }
    throw new Error(body.error || body.message || `导出失败（HTTP ${response.status}）`)
  }
  const blob = await response.blob()
  const filename = filenameFromDisposition(response.headers.get('content-disposition') || '', fallbackName)
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000)
  return filename
}

function studentExportPayload(): Record<string, unknown> {
  const sw = state.switches
  return {
    studentIds: [...validSelectedStudentIds.value],
    cardIds: [],
    fields: [...selectedFieldKeys.value],
    privacy: { ...state.privacy },
    includeStudentCards: sw.includeStudentCards,
    includeStudentProfiles: sw.includeStudentProfiles,
    includeStudentPapers: sw.includeStudentPapers,
    includeStudentReports: sw.includeStudentReports,
    includeStudentDocuments: sw.includeStudentDocuments,
    includeStudentImportedFiles: sw.includeStudentImportedFiles,
    expandLinkedSimilar: sw.expandLinkedSimilar,
  }
}

function wrongExportPayload(cardIds: string[]): Record<string, unknown> {
  return {
    cardIds: [...cardIds],
    fields: [...selectedFieldKeys.value],
    privacy: { ...state.privacy },
    expandLinkedSimilar: false,
  }
}

async function exportStudents(): Promise<void> {
  if (state.busy) return
  if (!validSelectedStudentIds.value.length) {
    setMessage('请至少选择一名要导出的学生', true)
    return
  }
  if (!selectedFieldKeys.value.length) {
    setMessage('请至少保留一个导出字段', true)
    return
  }
  const selected = selectedStudents.value
  const count = validSelectedStudentIds.value.length
  const payload = studentExportPayload()
  const sw = state.switches
  state.busy = 'students'
  setMessage('')
  try {
    await downloadZip('/api/data/export', payload, 'cuoti-students.zip')
    const sum = (key: 'wrongCardCount' | 'similarCardCount' | 'paperCount' | 'reportCount' | 'profileCount' | 'documentCount' | 'importedFileCount') =>
      selected.reduce((total, student) => total + (Number(student[key]) || 0), 0)
    const parts = [`学生 ${count} 名`]
    if (sw.includeStudentCards) parts.push(`题卡 ${sum('wrongCardCount') + sum('similarCardCount')} 道`)
    if (sw.includeStudentPapers) parts.push(`组卷 ${sum('paperCount')} 份`)
    if (sw.includeStudentReports) parts.push(`报告 ${sum('reportCount')} 份`)
    if (sw.includeStudentProfiles) parts.push(`画像分析 ${sum('profileCount')} 份`)
    if (sw.includeStudentDocuments) parts.push(`其他文档 ${sum('documentCount')} 份`)
    if (sw.includeStudentImportedFiles) parts.push(`导入 PDF ${sum('importedFileCount')} 份`)
    setMessage(`学生导出包已生成并开始下载：${parts.join('、')}（包含结构化数据）。`)
    state.exportHistory = null
  } catch (cause) {
    setMessage(errorText(cause, '导出失败'), true)
  } finally {
    state.busy = ''
  }
}

async function exportWrong(): Promise<void> {
  if (state.busy) return
  const ids = [...validSelectedCardIds.value]
  if (!ids.length) {
    setMessage('请至少选择一道要导出的题目', true)
    return
  }
  if (!selectedFieldKeys.value.length) {
    setMessage('请至少保留一个导出字段', true)
    return
  }
  const anonymized = state.privacy.anonymizeName
  const payload = wrongExportPayload(ids)
  state.busy = 'wrong'
  setMessage('')
  try {
    await downloadZip('/api/data/export', payload, 'cuoti-export.zip')
    setMessage(`题目导出包已生成并开始下载：${ids.length} 道。${anonymized ? '学生姓名已匿名处理。' : ''}`)
    state.exportHistory = null
  } catch (cause) {
    setMessage(errorText(cause, '导出失败'), true)
  } finally {
    state.busy = ''
  }
}

async function exportPdf(): Promise<void> {
  if (state.busy) return
  const kind = pdfKind.value
  const ids = [...validSelectedPdfIds.value]
  if (!ids.length) {
    setMessage(`请至少选择一项${kind === 'papers' ? '组卷' : '报告'}`, true)
    return
  }
  const payload: Record<string, unknown> = kind === 'papers' ? { paperIds: ids } : { reportIds: ids }
  state.busy = kind
  setMessage('')
  try {
    await downloadZip('/api/data/export', payload, 'cuoti-export.zip')
    setMessage(kind === 'papers'
      ? `组卷导出包已生成并开始下载：${ids.length} 份（ZIP 内为 PDF）。`
      : `学习报告导出包已生成并开始下载：${ids.length} 份（ZIP 内为 PDF）。`)
    state.exportHistory = null
  } catch (cause) {
    setMessage(errorText(cause, '导出失败'), true)
  } finally {
    state.busy = ''
  }
}

async function exportProfiles(): Promise<void> {
  if (state.busy) return
  const ids = [...validSelectedProfileIds.value]
  if (!ids.length) {
    setMessage('请至少选择一项学生画像分析', true)
    return
  }
  state.busy = 'profiles'
  setMessage('')
  try {
    await downloadZip('/api/data/export/profiles', { profileIds: ids }, 'cuoti-profiles.zip')
    setMessage(`学生画像分析导出包已生成并开始下载：${ids.length} 份。`)
    state.exportHistory = null
  } catch (cause) {
    setMessage(errorText(cause, '导出失败'), true)
  } finally {
    state.busy = ''
  }
}

// ===== 直接复制给账号（仅超级管理员） =====

const showTransferCard = computed(() => superAdmin.value && exportMode.value === 'export')

const canTransfer = computed(() => {
  if (!state.transferTargetId) return false
  const tab = activeTab.value
  if (tab === 'students') return validSelectedStudentIds.value.length > 0 && selectedFieldKeys.value.length > 0
  if (tab === 'wrong') return validSelectedCardIds.value.length > 0 && selectedFieldKeys.value.length > 0
  if (tab === 'papers' || tab === 'reports') return validSelectedPdfIds.value.length > 0
  return false
})

const transferHint = computed(() => {
  const tab = activeTab.value
  if (tab === 'students') return `将当前已选的学生（${validSelectedStudentIds.value.length} 名）及其所选关联资料直接复制到目标账号。`
  if (tab === 'wrong') return `将当前已选的题目（${validSelectedCardIds.value.length} 道）按所选导出字段与隐私设置直接复制到目标账号。`
  if (tab === 'papers') return `将当前已选的组卷（${validSelectedPdfIds.value.length} 份）直接复制到目标账号。`
  if (tab === 'reports') return `将当前已选的报告（${validSelectedPdfIds.value.length} 份）直接复制到目标账号。`
  return ''
})

function buildTransferPayload(): Record<string, unknown> | null {
  const tab = activeTab.value
  if (tab === 'students') {
    if (!validSelectedStudentIds.value.length || !selectedFieldKeys.value.length) return null
    return studentExportPayload()
  }
  if (tab === 'wrong') {
    const ids = [...validSelectedCardIds.value]
    if (!ids.length || !selectedFieldKeys.value.length) return null
    return wrongExportPayload(ids)
  }
  if (tab === 'papers' || tab === 'reports') {
    const ids = [...validSelectedPdfIds.value]
    if (!ids.length) return null
    return tab === 'papers' ? { paperIds: ids } : { reportIds: ids }
  }
  return null
}

async function transferCurrent(): Promise<void> {
  if (!isSuperAdmin() || state.busy) return
  const target = state.transferTargets.find(item => item.id === state.transferTargetId)
  if (!target) {
    setMessage('请先选择接收数据的目标账号', true)
    return
  }
  if ((activeTab.value === 'students' || activeTab.value === 'wrong') && !selectedFieldKeys.value.length) {
    setMessage('请至少保留一个导出字段', true)
    return
  }
  const payload = buildTransferPayload()
  if (!payload) {
    setMessage(activeTab.value === 'wrong' ? '请至少选择一道要复制的题目' : activeTab.value === 'students' ? '请至少选择一名要复制的学生' : '请至少选择要复制的数据', true)
    return
  }
  state.busy = 'transfer'
  setMessage('')
  try {
    const result = await apiSend<TransferResult>('POST', '/api/data/transfer', { ...payload, targetUserId: target.id })
    const counts = result.counts || {}
    setMessage(`已直接复制给账号 ID ${target.accountId ?? ''}（${target.displayName || result.targetDisplayName || ''}）：学生 ${counts.students || 0} 名、题卡 ${counts.cards || 0} 道、组卷 ${counts.papers || 0} 份、报告 ${counts.reports || 0} 份、画像分析 ${counts.profiles || 0} 份。原账号数据保留。`)
    state.exportHistory = null
    state.importHistory = null
  } catch (cause) {
    setMessage(errorText(cause, '复制失败'), true)
  } finally {
    state.busy = ''
  }
}

// ===== 历史记录 =====

const historyLoading = computed(() => state.historyMode === 'export'
  ? state.exportHistoryLoading && state.exportHistory === null
  : state.importHistoryLoading && state.importHistory === null)
const historyError = computed(() => state.historyMode === 'export' ? state.exportHistoryError : state.importHistoryError)
const historyTokens = computed(() => exportQueryTokens(state.historyQuery))

function matchesHistory(item: ExportHistoryItem | ImportHistoryItem, tokens: string[]): boolean {
  if (!tokens.length) return true
  const counts = item.counts ? Object.entries(item.counts).map(([key, value]) => `${key} ${value}`) : []
  const text = [item.fileName, item.exportId, item.kind, ...counts].filter(Boolean).join(' ').toLowerCase()
  return tokens.every(token => text.includes(token))
}

const filteredHistoryTotal = computed(() => {
  const tokens = historyTokens.value
  const list: Array<ExportHistoryItem | ImportHistoryItem> = state.historyMode === 'export' ? (state.exportHistory || []) : (state.importHistory || [])
  return tokens.length ? list.filter(item => matchesHistory(item, tokens)).length : list.length
})
const historyTotalPages = computed(() => Math.max(1, Math.ceil(filteredHistoryTotal.value / HISTORY_PAGE_SIZE)))
const historyPageSafe = computed(() => Math.min(Math.max(1, state.historyPage), historyTotalPages.value))

function historyPageItems<T extends ExportHistoryItem | ImportHistoryItem>(items: T[]): T[] {
  const tokens = historyTokens.value
  const filtered = tokens.length ? items.filter(item => matchesHistory(item, tokens)) : items
  const start = (historyPageSafe.value - 1) * HISTORY_PAGE_SIZE
  return filtered.slice(start, start + HISTORY_PAGE_SIZE)
}

const pagedExportHistory = computed(() => state.historyMode === 'export' ? historyPageItems(state.exportHistory || []) : [])
const pagedImportHistory = computed(() => state.historyMode === 'import' ? historyPageItems(state.importHistory || []) : [])

function goHistoryPage(page: number): void {
  const next = Number.isFinite(page) ? Math.trunc(page) : 1
  state.historyPage = Math.min(Math.max(1, next), historyTotalPages.value)
}

async function loadExportHistory(force = false): Promise<void> {
  if (state.exportHistoryLoading || (state.exportHistory && !force)) return
  state.exportHistoryLoading = true
  state.exportHistoryError = ''
  try {
    const data = await apiGet<{ exports?: ExportHistoryItem[] }>('/api/data/export/history')
    state.exportHistory = data.exports || []
  } catch (cause) {
    state.exportHistoryError = errorText(cause, '加载导出记录失败')
    if (state.exportHistory === null) state.exportHistory = []
  } finally {
    state.exportHistoryLoading = false
  }
}

async function loadImportHistory(force = false): Promise<void> {
  if (state.importHistoryLoading || (state.importHistory && !force)) return
  state.importHistoryLoading = true
  state.importHistoryError = ''
  try {
    const data = await apiGet<{ imports?: ImportHistoryItem[] }>('/api/data/import/history')
    state.importHistory = data.imports || []
  } catch (cause) {
    state.importHistoryError = errorText(cause, '加载导入记录失败')
    if (state.importHistory === null) state.importHistory = []
  } finally {
    state.importHistoryLoading = false
  }
}

function refreshHistory(): void {
  if (state.historyMode === 'export') void loadExportHistory(true)
  else void loadImportHistory(true)
}

function setHistoryMode(mode: 'import' | 'export'): void {
  if (state.historyMode === mode) return
  state.historyMode = mode
  state.historyPage = 1
}

watch([activeTab, () => state.historyMode], () => {
  if (activeTab.value !== 'history') return
  if (state.historyMode === 'export') void loadExportHistory()
  else void loadImportHistory()
}, { immediate: true })
watch(() => state.historyQuery, () => { state.historyPage = 1 })

function exportHistoryName(item: ExportHistoryItem): string {
  return item.fileName || (item.exportId ? `导出包 ${String(item.exportId).slice(0, 10)}` : '未命名导出包')
}
function exportHistoryKind(item: ExportHistoryItem): string {
  return item.kind === 'profiles' ? '学生画像分析导出' : '学生 / 题目 / 组卷 / 报告导出'
}
function importHistoryName(item: ImportHistoryItem): string {
  return item.fileName || (item.exportId ? `数据包 ${String(item.exportId).slice(0, 10)}` : '未命名数据包')
}
function importHistorySource(item: ImportHistoryItem): string {
  return item.sourceAccount?.displayName || (item.sourceAccount?.accountId ? `账号 ${item.sourceAccount.accountId}` : '')
}
function importRenamedText(item: ImportHistoryItem): string {
  const renamed = Array.isArray(item.renamedStudents) ? item.renamedStudents : []
  return renamed.map(entry => `${entry.from ?? ''} → ${entry.to ?? ''}`).join('；')
}

// ===== 导入预览 / 直接导入 =====

const preview = computed(() => state.importPreview)
const importStudents = computed<ImportStudent[]>(() => state.importPreview?.students || [])
const importCards = computed<ImportCard[]>(() => state.importPreview?.cards || [])
const importPdfs = computed<ImportPdf[]>(() => state.importPreview?.pdfs || [])
const importPapers = computed<ImportPaper[]>(() => state.importPreview?.papers || [])
const importReports = computed<ImportReport[]>(() => state.importPreview?.reports || [])
const importDocuments = computed<ImportDocument[]>(() => state.importPreview?.documents || [])
const importImportedFiles = computed<ImportImportedFile[]>(() => state.importPreview?.importedFiles || [])
const importProfileCount = computed(() => importStudents.value.reduce((sum, student) => sum + (Number(student.profileCount) || 0), 0))
const importSelectionCount = computed(() => IMPORT_SET_KEYS.reduce((sum, key) => sum + state.importSelection[key].length, 0))
const importMetaParts = computed<string[]>(() => {
  const data = state.importPreview
  if (!data) return []
  const parts: string[] = []
  if (data.exportedAt) parts.push(`导出时间 ${formatAccountDate(data.exportedAt) || String(data.exportedAt)}`)
  const sourceName = data.sourceAccount?.displayName || (data.sourceAccount?.accountId ? `账号 ${data.sourceAccount.accountId}` : '')
  if (sourceName) parts.push(`来源账号 ${sourceName}`)
  if (!parts.length) parts.push('由本系统导出的数据包')
  return parts
})

type ImportGroup = 'student' | 'card' | 'paper' | 'report' | 'document' | 'importedFile' | 'pdf'
type ImportPreviewKey = Exclude<ImportSetKey, 'students'>

const IMPORT_GROUP_SET: Record<ImportGroup, ImportSetKey> = {
  student: 'students', card: 'cards', paper: 'papers', report: 'reports', document: 'documents', importedFile: 'importedFiles', pdf: 'pdfs',
}
const IMPORT_GROUP_PREVIEW: Record<Exclude<ImportGroup, 'student'>, ImportPreviewKey> = {
  card: 'cards', paper: 'papers', report: 'reports', document: 'documents', importedFile: 'importedFiles', pdf: 'pdfs',
}
const IMPORT_LINKED_KEYS = ['cards', 'papers', 'reports', 'documents', 'importedFiles', 'pdfs'] as const

function readImportSets(): Record<ImportSetKey, Set<string>> {
  return {
    students: new Set(state.importSelection.students),
    cards: new Set(state.importSelection.cards),
    papers: new Set(state.importSelection.papers),
    reports: new Set(state.importSelection.reports),
    documents: new Set(state.importSelection.documents),
    importedFiles: new Set(state.importSelection.importedFiles),
    pdfs: new Set(state.importSelection.pdfs),
  }
}

function writeImportSets(sets: Record<ImportSetKey, Set<string>>): void {
  state.importSelection.students = [...sets.students]
  state.importSelection.cards = [...sets.cards]
  state.importSelection.papers = [...sets.papers]
  state.importSelection.reports = [...sets.reports]
  state.importSelection.documents = [...sets.documents]
  state.importSelection.importedFiles = [...sets.importedFiles]
  state.importSelection.pdfs = [...sets.pdfs]
}

function resetImportSelection(data: ImportPreviewData): void {
  state.importSelection.students = (data.students || []).map(item => String(item.id))
  state.importSelection.cards = (data.cards || []).map(item => String(item.id))
  state.importSelection.pdfs = (data.pdfs || []).map(item => String(item.id))
  state.importSelection.papers = (data.papers || []).map(item => String(item.id))
  state.importSelection.reports = (data.reports || []).map(item => String(item.id))
  state.importSelection.documents = (data.documents || []).map(item => String(item.id))
  state.importSelection.importedFiles = (data.importedFiles || []).map(item => String(item.id))
}

function allImportSelected(section: ImportSetKey): boolean {
  const data = state.importPreview
  if (!data) return false
  const items = (data[section] || []) as Array<{ id: string }>
  return items.length > 0 && items.every(item => state.importSelection[section].includes(String(item.id)))
}

/** 与旧版 updateImportPreviewSelection 一致：选学生连带其关联内容，取消学生则清掉失去关联的条目；选题目等会自动选中所属学生。 */
function toggleImportItem(group: ImportGroup, id: string, event: Event): void {
  const data = state.importPreview
  if (!data) return
  const checked = (event.target as HTMLInputElement).checked
  const sets = readImportSets()
  if (group === 'student') {
    const studentId = String(id)
    if (checked) {
      sets.students.add(studentId)
      for (const key of IMPORT_LINKED_KEYS) {
        for (const item of data[key] || []) {
          if (importItemStudentIds(item).includes(studentId)) sets[key].add(String(item.id))
        }
      }
    } else {
      sets.students.delete(studentId)
      for (const key of IMPORT_LINKED_KEYS) {
        for (const item of data[key] || []) {
          const ids = importItemStudentIds(item)
          if (ids.length && !ids.some(linked => sets.students.has(linked))) sets[key].delete(String(item.id))
        }
      }
    }
  } else {
    const setKey = IMPORT_GROUP_SET[group]
    const previewKey = IMPORT_GROUP_PREVIEW[group]
    const list = (data[previewKey] || []) as ImportLinkedItem[]
    const item = list.find(entry => String(entry.id) === String(id))
    if (checked) {
      sets[setKey].add(String(id))
      for (const studentId of importItemStudentIds(item)) sets.students.add(studentId)
    } else {
      sets[setKey].delete(String(id))
    }
  }
  writeImportSets(sets)
}

/** 与旧版 toggleImportSection 一致。 */
function toggleImportSection(section: ImportSetKey): void {
  const data = state.importPreview
  if (!data) return
  const sets = readImportSets()
  if (section === 'students') {
    const items = data.students || []
    const allSelected = items.length > 0 && items.every(item => sets.students.has(String(item.id)))
    if (allSelected) {
      for (const key of IMPORT_SET_KEYS) sets[key].clear()
    } else {
      for (const key of IMPORT_SET_KEYS) {
        for (const item of (data[key] || []) as Array<{ id: string }>) sets[key].add(String(item.id))
      }
    }
  } else {
    const items = (data[section] || []) as ImportLinkedItem[]
    const allSelected = items.length > 0 && items.every(item => sets[section].has(String(item.id)))
    if (allSelected) {
      sets[section].clear()
    } else {
      for (const item of items) {
        sets[section].add(String(item.id))
        for (const studentId of importItemStudentIds(item)) sets.students.add(studentId)
      }
    }
  }
  writeImportSets(sets)
}

function importStudentMeta(student: ImportStudent): string {
  return [
    student.grade || '未填写年级',
    student.group || '',
    `错题 ${student.wrongCardCount ?? student.cardCount ?? 0}`,
    `同类型题 ${student.similarCardCount ?? 0}`,
    `组卷 ${student.paperCount ?? 0}`,
    `报告 ${student.reportCount ?? 0}`,
    `画像 ${student.profileCount ?? 0}`,
  ].filter(Boolean).join(' · ')
}
function importCardMetaLine1(card: ImportCard): string {
  return [card.student || '未填写学生', card.grade || '未填写年级', card.date || '无日期', card.type === 'similar' ? '同类型题' : '错题'].join(' · ')
}
function importCardMetaLine2(card: ImportCard): string {
  return [card.topic, card.point, card.cause, card.difficulty].filter(Boolean).join(' · ')
}
function importPaperMeta(paper: ImportPaper): string {
  return [paper.student || '未指定学生', paper.date || '', `${paper.itemCount || 0} 道题`, paper.scope === 'all' ? '跨学生组卷' : '学生组卷'].filter(Boolean).join(' · ')
}
function importReportMeta(report: ImportReport): string {
  return [report.student || '未指定学生', formatAccountDate(report.createdAt) || ''].filter(Boolean).join(' · ')
}
function importDocumentMeta(doc: ImportDocument): string {
  return [doc.type || '', doc.kind || '', doc.student || '', formatAccountDate(doc.createdAt) || ''].filter(Boolean).join(' · ')
}
function importFileMeta(file: ImportImportedFile): string {
  return [file.kind || '', file.student || '', file.date || ''].filter(Boolean).join(' · ')
}
function importPdfMeta(pdf: ImportPdf): string {
  return [
    pdf.kind === 'paper_pdf' ? '组卷 PDF' : '报告 PDF',
    pdf.companion ? '已同时导入结构化数据，不会重复导入这份 PDF' : '只读 PDF',
    pdf.student || '',
    pdf.date || '',
  ].filter(Boolean).join(' · ')
}

/** 导入预览详情：题目正文（优先未截断题面，其次短预览）。 */
function importCardQuestion(card: ImportCard): string {
  return String(card.questionDetail || card.preview || '').trim()
}
function importCardDetailMeta(card: ImportCard): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = []
  if (card.source) out.push({ label: '来源', value: card.source })
  if (Array.isArray(card.tags) && card.tags.length) out.push({ label: '标签', value: card.tags.join('、') })
  if (Number(card.imageCount) > 0) out.push({ label: '图片', value: `${Number(card.imageCount)} 张` })
  return out
}
function importPaperItemMeta(item: { topic?: string; point?: string; date?: string }): string {
  return [item.topic, item.point, item.date].filter(Boolean).join(' · ')
}
function importReportPeriod(report: ImportReport): string {
  const period = report.period
  if (!period || typeof period !== 'object' || Array.isArray(period)) return ''
  const value = period as Record<string, unknown>
  const parts = [value.start, value.end]
    .filter(part => typeof part === 'string' && part.trim())
    .map(part => String(part).trim())
  return parts.length ? parts.join(' 至 ') : ''
}

function pickImportFile(): void {
  if (state.importBusy) return
  fileInput.value?.click()
}

function onImportFileChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || state.importBusy) return
  void loadImportPreview(file)
}

type ImportPreviewResponse = Omit<ImportPreviewData, 'fileName' | 'error'>

async function loadImportPreview(file: File): Promise<void> {
  if (state.importBusy) return
  state.importBusy = true
  setMessage('正在读取数据包…')
  try {
    const buffer = await file.arrayBuffer()
    const data = await apiUpload<ImportPreviewResponse>('/api/data/import/preview', buffer)
    const basePreview: ImportPreviewData = { ...data, fileName: file.name || '', error: '' }
    // 详情由前端从刚选择的数据包里读取，不修改后端导入预览接口；解析失败时使用原预览。
    const previewData = await enrichImportPreviewFromZip(buffer, basePreview)
    state.importPreview = previewData
    resetImportSelection(previewData)
    setMessage('')
  } catch (cause) {
    setMessage(errorText(cause, '读取数据包失败'), true)
  } finally {
    state.importBusy = false
  }
}

function closeImportPreview(): void {
  if (state.importBusy) return
  state.importPreview = null
}

function notifyImportSuccess(result: ImportResult): void {
  const counts = result.counts || {}
  const renamed = Array.isArray(result.renamedStudents) ? result.renamedStudents : []
  const pdfCount = counts.pdfs ?? counts.importedFiles ?? 0
  setMessage(`导入完成：学生 ${counts.students || 0} 名、题卡 ${counts.cards || 0} 道、组卷 ${counts.papers || 0} 份、学习报告 ${counts.reports || 0} 份、画像分析 ${counts.profiles || 0} 份、其他文档 ${counts.documents || 0} 份、导入 PDF ${pdfCount} 份。${renamed.length ? `同名冲突已自动改名：${renamed.map(item => `${item.from ?? ''}→${item.to ?? ''}`).join('、')}。` : ''}`)
}

async function afterImportSuccess(): Promise<void> {
  state.importPreview = null
  state.importHistory = null
  state.exportHistory = null
  state.historyPage = 1
  // 与旧版一致：导入完成后清空已选，并重新读取目录。
  state.selectedStudentIds = []
  state.selectedCardIds = []
  state.selectedPaperIds = []
  state.selectedReportIds = []
  state.selectedProfileIds = []
  await loadCatalog(true)
}

async function confirmImport(): Promise<void> {
  const data = state.importPreview
  if (!data || state.importBusy) return
  const selection: ImportSelectionPayload = {
    studentIds: [...state.importSelection.students],
    cardIds: [...state.importSelection.cards],
    paperIds: [...state.importSelection.papers],
    reportIds: [...state.importSelection.reports],
    documentIds: [...state.importSelection.documents],
    importedFileIds: [...state.importSelection.importedFiles],
    pdfFiles: [...state.importSelection.pdfs],
  }
  if (!Object.values(selection).some(list => list.length > 0)) {
    data.error = '请至少选择一组要导入的内容'
    return
  }
  state.importBusy = true
  data.error = ''
  try {
    const result = await apiSend<ImportResult>('POST', '/api/data/import/confirm', {
      token: data.token,
      selection,
      fileName: data.fileName || '',
    })
    state.importBusy = false
    notifyImportSuccess(result)
    await afterImportSuccess()
  } catch (cause) {
    if (state.importPreview) state.importPreview.error = errorText(cause, '导入失败')
  } finally {
    state.importBusy = false
  }
}

// ===== 生命周期 =====

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && state.importPreview && !state.importBusy) closeImportPreview()
}

onMounted(() => {
  void loadCatalog()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="v2-view cuoti-export-page" data-testid="export-view">
    <div class="cuoti-export-tabs cuoti-export-mode-tabs" role="tablist" aria-label="导入导出">
      <button
        v-for="mode in MODE_TABS"
        :key="mode.id"
        class="cuoti-export-tab"
        type="button"
        role="tab"
        :aria-selected="exportMode === mode.id"
        :data-active="exportMode === mode.id ? 'true' : 'false'"
        :data-testid="`export-tab-${mode.id}`"
        @click="switchMode(mode.id)"
      >{{ mode.label }}</button>
    </div>

    <div v-if="exportMode === 'export'" class="cuoti-export-tabs cuoti-export-type-tabs" role="tablist" aria-label="导出数据类型">
      <button
        v-for="tab in visibleTypeTabs"
        :key="tab.id"
        class="cuoti-export-tab"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.id"
        :data-active="activeTab === tab.id ? 'true' : 'false'"
        :data-testid="`export-tab-${tab.id}`"
        @click="switchTab(tab.id)"
      >{{ tab.label }}</button>
    </div>

    <section v-if="state.catalogLoading && !state.catalog" class="cuoti-account-card">
      <div class="cuoti-account-note">正在读取可导出的数据…</div>
    </section>

    <section v-else-if="state.catalogError" class="cuoti-account-card" data-testid="export-catalog-error">
      <div class="cuoti-account-note" data-error="true">{{ state.catalogError }}</div>
      <button class="cuoti-btn" type="button" @click="retryCatalog">重试</button>
    </section>

    <template v-else>
      <section v-if="exportMode === 'import' && catalog" class="cuoti-export-import-zone" data-testid="import-zone">
        <div class="cuoti-export-import-zone-main">
          <span class="cuoti-export-import-zone-icon" aria-hidden="true">↑</span>
          <div>
            <span class="cuoti-export-zone-kicker">导入数据包</span>
            <h2>上传并预览要导入的内容</h2>
            <p>数据包可以包含学生、题目、组卷、报告和画像分析；上传后先预览并勾选，确认后才会写入当前账号。学生关联的题卡、组卷、报告、画像分析等会一并导入。</p>
          </div>
        </div>
        <div class="import-zone-actions">
          <button class="cuoti-btn" type="button" :disabled="state.importBusy" @click="pickImportFile()">
            {{ state.importBusy ? '正在读取…' : '上传数据包' }}
          </button>
        </div>
      </section>

      <input ref="fileInput" type="file" accept=".zip,application/zip,application/x-zip-compressed" hidden @change="onImportFileChange">

      <div v-if="state.message" class="cuoti-export-message-row">
        <div
          class="cuoti-account-message"
          role="status"
          aria-live="polite"
          :data-error="state.message.error ? 'true' : 'false'"
          data-testid="export-message"
        >{{ state.message.text }}</div>
      </div>

      <!-- ===== 历史记录 ===== -->
      <section v-if="activeTab === 'history'" class="cuoti-import-history-panel cuoti-history-panel" data-testid="history-panel">
        <div class="cuoti-history-modes" role="tablist" aria-label="历史记录类型">
          <button
            type="button"
            role="tab"
            :data-active="state.historyMode === 'import' ? 'true' : 'false'"
            :aria-selected="state.historyMode === 'import'"
            @click="setHistoryMode('import')"
          >导入记录<span v-if="state.importHistory">{{ state.importHistory.length }}</span></button>
          <button
            type="button"
            role="tab"
            :data-active="state.historyMode === 'export' ? 'true' : 'false'"
            :aria-selected="state.historyMode === 'export'"
            @click="setHistoryMode('export')"
          >导出记录<span v-if="state.exportHistory">{{ state.exportHistory.length }}</span></button>
        </div>
        <div class="history-toolbar">
          <input
            v-model="state.historyQuery"
            class="v2-input history-search"
            type="search"
            :placeholder="state.historyMode === 'export' ? '搜索文件名、导出编号…' : '搜索文件名、数据包编号…'"
            aria-label="搜索历史记录"
          >
          <span class="v2-count">共 {{ filteredHistoryTotal }} 条</span>
          <button class="cuoti-btn v2-btn-sm" type="button" :disabled="historyLoading" data-testid="history-refresh" @click="refreshHistory">
            {{ historyLoading ? '刷新中…' : '刷新' }}
          </button>
        </div>

        <div v-if="historyLoading" class="cuoti-import-history-empty">
          <p>正在读取{{ state.historyMode === 'export' ? '导出' : '导入' }}记录…</p>
        </div>
        <div v-else-if="historyError" class="cuoti-import-history-empty">
          <p data-error="true">{{ historyError }}</p>
          <button class="cuoti-btn" type="button" @click="refreshHistory">重试</button>
        </div>
        <div v-else-if="filteredHistoryTotal === 0" class="cuoti-import-history-empty">
          <span class="cuoti-import-history-empty-icon" aria-hidden="true">{{ state.historyMode === 'export' ? '↥' : '↧' }}</span>
          <h3>{{ state.historyQuery ? '没有匹配的记录' : `还没有${state.historyMode === 'export' ? '导出' : '导入'}记录` }}</h3>
          <p>{{ state.historyQuery ? '试试更换关键词，或清空搜索框。' : (state.historyMode === 'export' ? '在“导出”里完成一次导出后，记录会出现在这里。' : '在“导入”里上传数据包并确认后，记录会出现在这里。') }}</p>
        </div>
        <template v-else>
          <div v-if="state.historyMode === 'export'" class="cuoti-import-history-list">
            <div v-for="item in pagedExportHistory" :key="String(item.id || item.exportId || item.fileName || '')" class="cuoti-import-history-item cuoti-export-history-item">
              <div class="cuoti-import-history-top">
                <div class="cuoti-import-history-file">
                  <span class="cuoti-import-history-file-icon is-export" aria-hidden="true">ZIP</span>
                  <div>
                    <strong>{{ exportHistoryName(item) }}</strong>
                    <small>导出于 {{ formatAccountDate(item.createdAt) || '未知时间' }} · {{ exportHistoryKind(item) }}</small>
                  </div>
                </div>
                <span class="cuoti-import-history-status is-export" data-status="done">已导出</span>
              </div>
              <div class="cuoti-import-history-stats">
                <span v-for="stat in historyCounts(item.counts)" :key="stat.label"><strong>{{ stat.value }}</strong>{{ stat.label }}</span>
              </div>
            </div>
          </div>
          <div v-else class="cuoti-import-history-list">
            <div v-for="item in pagedImportHistory" :key="String(item.id || item.exportId || item.fileName || '')" class="cuoti-import-history-item">
              <div class="cuoti-import-history-top">
                <div class="cuoti-import-history-file">
                  <span class="cuoti-import-history-file-icon" aria-hidden="true">ZIP</span>
                  <div>
                    <strong>{{ importHistoryName(item) }}</strong>
                    <small>导入于 {{ formatAccountDate(item.importedAt ?? item.createdAt) || '未知时间' }}{{ importHistorySource(item) ? ` · 来源 ${importHistorySource(item)}` : '' }}</small>
                  </div>
                </div>
                <span class="cuoti-import-history-status" data-status="done">已导入</span>
              </div>
              <div class="cuoti-import-history-stats">
                <span v-for="stat in historyCounts(item.counts)" :key="stat.label"><strong>{{ stat.value }}</strong>{{ stat.label }}</span>
              </div>
              <div v-if="(item.renamedStudents || []).length" class="cuoti-import-history-note">同名改名：{{ importRenamedText(item) }}</div>
              <div v-if="(item.skippedCards || []).length" class="cuoti-import-history-note is-warning">有 {{ (item.skippedCards || []).length }} 道题目未导入</div>
            </div>
          </div>
          <div v-if="historyTotalPages > 1" class="cuoti-pager-row history-pager" data-testid="history-pager">
            <div class="cuoti-pagination">
              <button class="cuoti-page-btn" type="button" :disabled="historyPageSafe <= 1" @click="goHistoryPage(historyPageSafe - 1)">← 上一页</button>
              <span class="cuoti-page-current">第 {{ historyPageSafe }} / {{ historyTotalPages }} 页</span>
              <button class="cuoti-page-btn" type="button" :disabled="historyPageSafe >= historyTotalPages" @click="goHistoryPage(historyPageSafe + 1)">下一页 →</button>
            </div>
          </div>
        </template>
      </section>

      <template v-else-if="exportMode === 'export' && catalog">
        <!-- ===== 学生导出 ===== -->
        <div v-if="activeTab === 'students'" class="cuoti-export-zone" data-testid="students-panel">
            <div class="cuoti-export-tab-body">
              <div class="cuoti-export-workbench">
                <div class="cuoti-export-pool">
                  <section class="cuoti-account-card cuoti-export-filter-card">
                    <div class="cuoti-export-section-head">
                      <div>
                        <h3>筛选学生</h3>
                        <p class="cuoti-export-filter-sub">筛选只影响左侧候选区，不影响右侧已选区。</p>
                      </div>
                    </div>
                    <div class="cuoti-export-filter-grid">
                      <label class="cuoti-export-filter-field cuoti-export-filter-search">
                        <span>搜索学生</span>
                        <input v-model="state.studentFilter.query" type="search" placeholder="搜索姓名、年级、分组…">
                      </label>
                      <label class="cuoti-export-filter-field">
                        <span>年级</span>
                        <select v-model="state.studentFilter.grade">
                          <option value="all">全部年级</option>
                          <option v-for="option in studentGradeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                        </select>
                      </label>
                      <label class="cuoti-export-filter-field">
                        <span>分组</span>
                        <select v-model="state.studentFilter.group">
                          <option value="all">全部分组</option>
                          <option v-for="option in studentGroupOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                        </select>
                      </label>
                    </div>
                  </section>

                  <section class="cuoti-account-card cuoti-export-pick-card">
                    <div class="cuoti-export-section-head">
                      <div>
                        <h3>可选学生</h3>
                        <p class="cuoti-export-pick-sub">已选学生不随筛选变化；导出时会一并带走该学生的关联资料。</p>
                      </div>
                      <div class="cuoti-export-head-actions">
                        <button v-if="filteredStudents.length" class="cuoti-export-all" type="button" @click="toggleAllStudents">
                          {{ allVisibleStudentsSelected ? '取消全选' : '全选当前结果' }}
                        </button>
                        <span class="cuoti-export-count-pill">{{ filteredStudents.length }} 名</span>
                      </div>
                    </div>
                    <div v-if="filteredStudents.length" class="cuoti-export-choice-list cuoti-export-student-list">
                      <label v-for="student in filteredStudents" :key="String(student.id)" class="cuoti-export-choice">
                        <input
                          type="checkbox"
                          :value="String(student.id)"
                          :checked="state.selectedStudentIds.includes(String(student.id))"
                          @change="toggleStudent(String(student.id), $event)"
                        >
                        <span>
                          <b>{{ student.name || '未命名学生' }}</b>
                          <small>{{ studentMeta(student) }}</small>
                        </span>
                      </label>
                    </div>
                    <div v-else class="cuoti-account-note">{{ students.length ? '没有符合筛选条件的学生。' : '当前工作区还没有学生。' }}</div>
                  </section>
                </div>

                <aside class="cuoti-export-basket">
                  <div class="cuoti-export-basket-head">
                    <div>
                      <span class="cuoti-export-basket-kicker">已选区</span>
                      <h3>已选学生</h3>
                    </div>
                    <span class="cuoti-export-count-pill">{{ selectedStudents.length }} 名</span>
                  </div>
                  <div class="cuoti-export-basket-list">
                    <template v-if="selectedStudents.length">
                      <div v-for="(student, index) in selectedStudents" :key="String(student.id)" class="cuoti-export-basket-item">
                        <span class="cuoti-export-basket-index">{{ index + 1 }}</span>
                        <div class="cuoti-export-basket-info">
                          <b>{{ student.name || '未命名学生' }}</b>
                          <small>{{ [student.grade || '未填写年级', student.group || '未分组'].join(' · ') }}</small>
                        </div>
                        <button type="button" aria-label="移除" @click="removeStudent(String(student.id))">×</button>
                      </div>
                    </template>
                    <div v-else class="cuoti-export-basket-empty">
                      <b>还没有选择学生</b>
                      <small>在左侧筛选并勾选，已选区不会因筛选变化。</small>
                    </div>
                  </div>
                  <div class="cuoti-export-basket-foot">
                    <button
                      class="cuoti-btn cuoti-primary"
                      type="button"
                      data-testid="export-students-submit"
                      :disabled="!selectedStudents.length || !!state.busy"
                      @click="exportStudents"
                    >{{ state.busy === 'students' ? '正在生成…' : '导出已选学生 ZIP' }}</button>

                    <small class="export-tasks-hint">所选关联资料与对应 PDF 会一并打包；人数较多或资料包较大时，可切到 <RouterLink to="/export?tab=tasks">后台任务</RouterLink> 提交「后台导出所选学生（ZIP）」，完成后在那里下载。</small>
                  </div>
                </aside>
              </div>

              <section class="cuoti-account-card">
                <div class="cuoti-export-section-head">
                  <div>
                    <h3>学生关联资料</h3>
                    <p class="cuoti-export-pick-sub">选择导出学生时要一起带走的资料；“展开关联同类型题”决定是否连同与错题关联的同类型题一并导出。</p>
                  </div>
                  <button class="cuoti-export-all" type="button" @click="toggleAllStudentIncludes">
                    {{ allStudentIncludesOn ? '全部取消' : '全部包含' }}
                  </button>
                </div>
                <div class="export-include-grid">
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentCards" type="checkbox">
                    <span><b>题卡与同类型题</b><small>错题、同类型题及其正文与图片</small></span>
                  </label>
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentProfiles" type="checkbox">
                    <span><b>画像分析</b><small>该学生的学生画像分析文档</small></span>
                  </label>
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentPapers" type="checkbox">
                    <span><b>组卷</b><small>该学生相关的组卷及 PDF</small></span>
                  </label>
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentReports" type="checkbox">
                    <span><b>学习报告</b><small>该学生的学习报告及 PDF</small></span>
                  </label>
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentDocuments" type="checkbox">
                    <span><b>其他文档</b><small>其他归属于该学生的文档</small></span>
                  </label>
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.includeStudentImportedFiles" type="checkbox">
                    <span><b>原导入 PDF</b><small>该学生导入的只读 PDF 文件</small></span>
                  </label>
                </div>
                <div class="export-include-note">
                  <label class="cuoti-export-anon-check">
                    <input v-model="state.switches.expandLinkedSimilar" type="checkbox">
                    <span><b>展开关联同类型题</b><small>导出错题时一并带上通过关联关系指向它的同类型题</small></span>
                  </label>
                </div>
              </section>

              <ExportOptionsPanel
                :groups="fieldGroups"
                :selected-optional="state.selectedOptionalFields"
                :privacy="state.privacy"
                @toggle-optional="toggleOptionalField"
                @toggle-all="toggleAllOptionalFields"
                @toggle-privacy="togglePrivacy"
              />
            </div>
        </div>

        <!-- ===== 画像分析导出 ===== -->
        <div v-else-if="activeTab === 'profiles'" class="cuoti-export-zone" data-testid="profiles-panel">
          <div class="cuoti-export-tab-body">
            <section class="cuoti-account-card cuoti-export-filter-card">
              <div class="cuoti-export-section-head">
                <div>
                  <h3>筛选学生画像分析</h3>
                    <p class="cuoti-export-filter-sub">可以搜索标题、学生、摘要，并按学生、年级、置信度和生成日期筛选。</p>
                  </div>
                </div>
                <div class="cuoti-export-filter-grid">
                  <label class="cuoti-export-filter-field cuoti-export-filter-search">
                    <span>搜索画像分析</span>
                    <input v-model="state.profileFilter.query" type="search" placeholder="搜索标题、学生、摘要…">
                  </label>
                  <label class="cuoti-export-filter-field">
                    <span>学生</span>
                    <select v-model="state.profileFilter.student">
                      <option value="all">全部学生</option>
                      <option v-for="option in profileStudentOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                  </label>
                  <label class="cuoti-export-filter-field">
                    <span>年级</span>
                    <select v-model="state.profileFilter.grade">
                      <option value="all">全部年级</option>
                      <option v-for="option in profileGradeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                  </label>
                  <label class="cuoti-export-filter-field">
                    <span>置信度</span>
                    <select v-model="state.profileFilter.confidence">
                      <option value="all">全部置信度</option>
                      <option v-for="option in profileConfidenceOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                  </label>
                  <label class="cuoti-export-filter-field">
                    <span>开始日期</span>
                    <input v-model="state.profileFilter.dateFrom" type="date">
                  </label>
                  <label class="cuoti-export-filter-field">
                    <span>结束日期</span>
                    <input v-model="state.profileFilter.dateTo" type="date">
                  </label>
                </div>
              </section>

              <section class="cuoti-account-card cuoti-export-pick-card">
                <div class="cuoti-export-section-head">
                  <div>
                    <h3>选择要导出的画像分析</h3>
                    <p class="cuoti-export-pick-sub">导出为 ZIP（内含 profile-analyses.json）；导出只包含当前筛选结果中勾选的画像分析。</p>
                  </div>
                  <button v-if="filteredProfiles.length" class="cuoti-export-all" type="button" @click="toggleAllProfiles">
                    {{ allVisibleProfilesSelected ? '取消全选' : '全选' }}
                  </button>
                </div>
                <div v-if="filteredProfiles.length" class="cuoti-export-pick-list">
                  <label v-for="profile in filteredProfiles" :key="String(profile.id)" class="cuoti-export-pick-row">
                    <input
                      type="checkbox"
                      :value="String(profile.id)"
                      :checked="state.selectedProfileIds.includes(String(profile.id))"
                      @change="toggleProfile(String(profile.id), $event)"
                    >
                    <span>
                      <b>{{ profile.title || '学生画像分析' }}</b>
                      <small>{{ profileMeta(profile) }}</small>
                      <small v-if="profile.summary" class="cuoti-export-pick-summary">{{ profile.summary }}</small>
                    </span>
                  </label>
                </div>
                <div v-else class="cuoti-account-note">{{ profiles.length ? '没有符合筛选条件的学生画像分析。' : '当前工作区还没有学生画像分析。' }}</div>
                <div class="cuoti-export-pick-actions">
                  <span>已选 {{ selectedVisibleProfilesCount }} 份 · 筛选后 {{ filteredProfiles.length }} 份</span>
                  <button
                    class="cuoti-btn cuoti-primary"
                    type="button"
                    data-testid="export-profiles-submit"
                    :disabled="selectedVisibleProfilesCount === 0 || !!state.busy"
                    @click="exportProfiles"
                  >{{ state.busy === 'profiles' ? '正在生成…' : '导出学生画像分析 ZIP' }}</button>
                </div>
              </section>
          </div>
        </div>

        <!-- ===== 题目导出 ===== -->
        <div v-else-if="activeTab === 'wrong'" class="cuoti-export-zone" data-testid="wrong-panel">
          <div class="cuoti-export-tab-body">
            <div class="cuoti-export-workbench">
              <div class="cuoti-export-pool">
                <section class="cuoti-account-card cuoti-export-filter-card">
                  <div class="cuoti-export-section-head">
                    <div>
                      <h3>筛选题目</h3>
                      <p class="cuoti-export-filter-sub">支持关键词、学生、年级、题型、专题、知识点、错因、难度、标签和日期筛选；不影响右侧已选区。</p>
                    </div>
                    <button class="cuoti-export-all" type="button" @click="resetWrongFilter">重置筛选</button>
                  </div>
                  <div class="cuoti-export-filter-grid">
                    <label class="cuoti-export-filter-field cuoti-export-filter-search">
                      <span>关键词</span>
                      <input v-model="state.wrongFilter.query" type="search" placeholder="搜索学生、题目、专题、知识点、错因…">
                    </label>
                    <template v-for="field in wrongFilterFields" :key="field.key">
                      <label class="cuoti-export-filter-field">
                        <span>{{ field.label }}</span>
                        <select v-model="state.wrongFilter[field.key]">
                          <option value="all">{{ field.all }}</option>
                          <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
                        </select>
                      </label>
                      <label v-if="field.key === 'group'" class="cuoti-export-filter-field">
                        <span>题型</span>
                        <select v-model="state.wrongFilter.type">
                          <option value="all">全部题型</option>
                          <option value="wrong">错题</option>
                          <option value="similar">同类型题</option>
                        </select>
                      </label>
                    </template>
                    <label class="cuoti-export-filter-field">
                      <span>开始日期</span>
                      <input v-model="state.wrongFilter.dateFrom" type="date">
                    </label>
                    <label class="cuoti-export-filter-field">
                      <span>结束日期</span>
                      <input v-model="state.wrongFilter.dateTo" type="date">
                    </label>
                  </div>
                </section>

                <section class="cuoti-account-card cuoti-export-pick-card">
                  <div class="cuoti-export-section-head">
                    <div>
                      <h3>可选题目</h3>
                      <p class="cuoti-export-pick-sub">已选题目会保留在右侧已选区，不随筛选变化。</p>
                    </div>
                    <div class="cuoti-export-head-actions">
                      <button v-if="filteredCards.length" class="cuoti-export-all" type="button" @click="toggleAllCards">
                        {{ allVisibleCardsSelected ? '取消全选' : '全选当前结果' }}
                      </button>
                      <span class="cuoti-export-count-pill">{{ filteredCards.length }} 道</span>
                    </div>
                  </div>
                  <div v-if="filteredCards.length" class="cuoti-export-result-list">
                    <label v-for="card in filteredCards" :key="String(card.id)" class="cuoti-export-result-row cuoti-export-result-pick">
                      <input
                        type="checkbox"
                        :value="String(card.id)"
                        :checked="state.selectedCardIds.includes(String(card.id))"
                        @change="toggleCard(String(card.id), $event)"
                      >
                      <span class="cuoti-export-result-body">
                        <span class="cuoti-export-result-top">
                          <strong>{{ card.student || '未填写学生' }}</strong>
                          <span class="cuoti-export-result-grade">{{ card.grade || '未填写年级' }}</span>
                          <span v-if="card.group">{{ card.group }}</span>
                          <span class="cuoti-export-result-type">{{ card.type === 'similar' ? '同类型题' : '错题' }}</span>
                          <span class="cuoti-export-result-date">{{ card.date || '无日期' }}</span>
                        </span>
                        <span class="cuoti-export-result-question">{{ card.preview || '（图片题）' }}</span>
                        <span v-if="cardMeta(card)" class="cuoti-export-result-meta">{{ cardMeta(card) }}</span>
                      </span>
                    </label>
                  </div>
                  <div v-else class="cuoti-account-note">{{ cards.length ? '没有符合筛选条件的题目。' : '当前工作区还没有题目。' }}</div>
                </section>
              </div>

              <aside class="cuoti-export-basket">
                <div class="cuoti-export-basket-head">
                  <div>
                    <span class="cuoti-export-basket-kicker">已选区</span>
                    <h3>已选题目</h3>
                  </div>
                  <span class="cuoti-export-count-pill">{{ selectedCards.length }} 道</span>
                </div>
                <div class="cuoti-export-basket-list">
                  <template v-if="selectedCards.length">
                    <div v-for="(card, index) in selectedCards" :key="String(card.id)" class="cuoti-export-basket-item">
                      <span class="cuoti-export-basket-index">{{ index + 1 }}</span>
                      <div class="cuoti-export-basket-info">
                        <b>{{ card.preview || '（图片题）' }}</b>
                        <small>{{ cardBasketMeta(card) }}</small>
                      </div>
                      <button type="button" aria-label="移除" @click="removeCard(String(card.id))">×</button>
                    </div>
                  </template>
                  <div v-else class="cuoti-export-basket-empty">
                    <b>还没有选择题目</b>
                    <small>在左侧筛选并勾选，已选区不会因筛选变化。</small>
                  </div>
                </div>
                <div class="cuoti-export-basket-foot">
                  <div class="cuoti-export-result-privacy">
                    <label class="cuoti-export-anon-check">
                      <input v-model="state.privacy.anonymizeName" type="checkbox">
                      <span><b>隐藏学生姓名</b><small>匿名学生1、匿名学生2…，PDF 中的学生姓名同步替换</small></span>
                    </label>
                  </div>
                  <div class="cuoti-export-result-actions">
                    <small>导出包包含所选题目、所属学生、年级以及所选导出字段；{{ state.privacy.anonymizeName ? '学生姓名已匿名处理。' : '学生姓名保留原样。' }}</small>
                    <button
                      class="cuoti-btn cuoti-primary"
                      type="button"
                      data-testid="export-wrong-submit"
                      :disabled="!selectedCards.length || !!state.busy"
                      @click="exportWrong"
                    >{{ state.busy === 'wrong' ? '正在生成…' : '导出已选题目 ZIP' }}</button>
                  </div>
                </div>
              </aside>
            </div>

            <ExportOptionsPanel
              :groups="fieldGroups"
              :selected-optional="state.selectedOptionalFields"
              :privacy="state.privacy"
              @toggle-optional="toggleOptionalField"
              @toggle-all="toggleAllOptionalFields"
              @toggle-privacy="togglePrivacy"
            />
          </div>
        </div>

        <!-- ===== 组卷 / 报告导出 ===== -->
        <div v-else class="cuoti-export-zone" data-testid="pdf-panel">
          <div class="cuoti-export-tab-body">
            <div class="cuoti-export-workbench">
              <div class="cuoti-export-pool">
                <section class="cuoti-account-card cuoti-export-filter-card">
                  <div class="cuoti-export-section-head">
                    <div>
                      <h3>筛选{{ pdfLabel }}</h3>
                      <p class="cuoti-export-filter-sub">筛选只影响左侧候选区，不影响右侧已选区。</p>
                    </div>
                  </div>
                  <div class="cuoti-export-filter-grid">
                    <label class="cuoti-export-filter-field cuoti-export-filter-search">
                      <span>搜索{{ pdfLabel }}</span>
                      <input
                        type="search"
                        :value="pdfFilter.query"
                        :placeholder="pdfKind === 'papers' ? '搜索标题、学生、日期…' : '搜索标题、学生、摘要…'"
                        @input="setPdfFilterField('query', $event)"
                      >
                    </label>
                    <label class="cuoti-export-filter-field">
                      <span>学生</span>
                      <select :value="pdfFilter.student" @change="setPdfFilterField('student', $event)">
                        <option value="all">全部学生</option>
                        <option v-for="option in pdfStudentOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                      </select>
                    </label>
                    <label class="cuoti-export-filter-field">
                      <span>开始日期</span>
                      <input type="date" :value="pdfFilter.dateFrom" @input="setPdfFilterField('dateFrom', $event)">
                    </label>
                    <label class="cuoti-export-filter-field">
                      <span>结束日期</span>
                      <input type="date" :value="pdfFilter.dateTo" @input="setPdfFilterField('dateTo', $event)">
                    </label>
                  </div>
                </section>

                <section class="cuoti-account-card cuoti-export-pick-card">
                  <div class="cuoti-export-section-head">
                    <div>
                      <h3>可选{{ pdfLabel }}</h3>
                      <p class="cuoti-export-pick-sub">已选内容会保留在右侧已选区，不随筛选变化。</p>
                    </div>
                    <div class="cuoti-export-head-actions">
                      <button v-if="filteredPdfItems.length" class="cuoti-export-all" type="button" @click="toggleAllPdfs">
                        {{ allVisiblePdfSelected ? '取消全选' : '全选当前结果' }}
                      </button>
                      <span class="cuoti-export-count-pill">{{ filteredPdfItems.length }} 项</span>
                    </div>
                  </div>
                  <div v-if="filteredPdfItems.length" class="cuoti-export-pick-list">
                    <label v-for="item in filteredPdfItems" :key="String(item.id)" class="cuoti-export-pick-row">
                      <input
                        type="checkbox"
                        :value="String(item.id)"
                        :checked="pdfSelectedRawIds.includes(String(item.id))"
                        @change="togglePdfItem(String(item.id), $event)"
                      >
                      <span>
                        <b>{{ item.title || '未命名 PDF' }}</b>
                        <small>{{ pdfRowMeta(pdfKind, item) }}</small>
                      </span>
                    </label>
                  </div>
                  <div v-else class="cuoti-account-note">
                    {{ pdfItems.length ? `没有符合筛选条件的${pdfLabel}。` : `当前工作区还没有${pdfKind === 'papers' ? '组卷' : '学习报告'}。` }}
                  </div>
                </section>
              </div>

              <aside class="cuoti-export-basket">
                <div class="cuoti-export-basket-head">
                  <div>
                    <span class="cuoti-export-basket-kicker">已选区</span>
                    <h3>已选{{ pdfLabel }}</h3>
                  </div>
                  <span class="cuoti-export-count-pill">{{ selectedPdfItems.length }} 项</span>
                </div>
                <div class="cuoti-export-basket-list">
                  <template v-if="selectedPdfItems.length">
                    <div v-for="(item, index) in selectedPdfItems" :key="String(item.id)" class="cuoti-export-basket-item">
                      <span class="cuoti-export-basket-index">{{ index + 1 }}</span>
                      <div class="cuoti-export-basket-info">
                        <b>{{ item.title || '未命名 PDF' }}</b>
                        <small>{{ pdfRowMeta(pdfKind, item) }}</small>
                      </div>
                      <button type="button" aria-label="移除" @click="removePdfItem(String(item.id))">×</button>
                    </div>
                  </template>
                  <div v-else class="cuoti-export-basket-empty">
                    <b>还没有选择{{ pdfLabel }}</b>
                    <small>在左侧筛选并勾选，已选区不会因筛选变化。</small>
                  </div>
                </div>
                <div class="cuoti-export-basket-foot">
                  <button
                    class="cuoti-btn cuoti-primary"
                    type="button"
                    data-testid="export-pdf-submit"
                    :disabled="!selectedPdfItems.length || !!state.busy"
                    @click="exportPdf"
                  >{{ state.busy === 'papers' || state.busy === 'reports' ? '正在生成…' : `导出已选${pdfLabel} ZIP` }}</button>
                  <small>导出为 ZIP，压缩包内是 PDF 文件（只读，不包含可编辑源数据）。</small>
                </div>
              </aside>
            </div>
          </div>
        </div>

        <!-- ===== 直接复制给账号（超级管理员） ===== -->
        <section v-if="showTransferCard" class="cuoti-account-card cuoti-export-share-card" data-testid="transfer-card">
          <div class="cuoti-export-section-head">
            <div>
              <h3>直接复制给账号</h3>
              <p class="cuoti-export-pick-sub">{{ transferHint }}</p>
            </div>
          </div>
          <div class="cuoti-export-share-row cuoti-export-transfer-row">
            <span class="cuoti-export-inline-label">接收账号</span>
            <select v-model="state.transferTargetId" :disabled="state.transferTargetsLoading || state.busy === 'transfer'">
              <option value="">{{ state.transferTargets.length ? '选择接收账号…' : '暂无其他已启用账号' }}</option>
              <option v-for="target in state.transferTargets" :key="target.id" :value="target.id">
                ID {{ target.accountId ?? '' }} · {{ target.displayName || target.email || '' }}
              </option>
            </select>
            <button
              class="cuoti-btn"
              type="button"
              data-testid="transfer-submit"
              :disabled="!!state.busy || !canTransfer"
              @click="transferCurrent"
            >{{ state.busy === 'transfer' ? '正在复制…' : '复制当前所选' }}</button>
            <button v-if="state.transferTargetsError" class="cuoti-btn" type="button" @click="loadTransferTargets(true)">重试加载账号</button>
          </div>
          <p v-if="state.transferTargetsError" class="v2-error transfer-error">加载接收账号失败：{{ state.transferTargetsError }}</p>
          <p v-else-if="state.transferTargetsLoading" class="v2-hint transfer-hint">正在加载接收账号…</p>
          <p v-else-if="!state.transferTargets.length" class="v2-hint transfer-hint">暂无其他已启用账号，无法直接复制。</p>
          <p v-else class="v2-hint transfer-hint">仅超级管理员可见。复制会给目标账号创建一份独立副本，当前账号的数据保留；当前所选字段与隐私设置一并生效。</p>
        </section>

      </template>

        <!-- ===== 已导入的只读 PDF ===== -->
        <section v-if="exportMode === 'import' && catalog?.importedFiles?.length" class="cuoti-imported-files-panel">
          <div class="cuoti-imported-files-head">
            <span class="cuoti-imported-files-icon" aria-hidden="true">PDF</span>
            <div>
              <h3>已导入的只读 PDF</h3>
              <p>导入的 PDF 只能查看，不能还原成可编辑的组卷或报告。</p>
            </div>
          </div>
          <div class="cuoti-imported-files-list">
            <div v-for="file in catalog?.importedFiles || []" :key="String(file.id)" class="cuoti-imported-file-row">
              <div class="cuoti-imported-file-info">
                <strong>{{ file.title || file.name || '导入的 PDF' }}</strong>
                <small>{{ [file.student, file.kind === 'paper_pdf' ? '组卷' : '报告', formatAccountDate(file.createdAt)].filter(Boolean).join(' · ') }}</small>
              </div>
              <a
                class="cuoti-btn"
                :href="`/api/imported-files/${encodeURIComponent(String(file.id))}`"
                target="_blank"
                rel="noopener"
              >查看 PDF</a>
            </div>
          </div>
        </section>
        <!-- 后台任务是导入导出里的一个模式：耗时较长的学生资料包导出与 PDF 生成都走同一个后台队列 -->
        <TasksPanel v-if="exportMode === 'tasks'" />
    </template>

    <!-- ===== 导入预览弹窗 ===== -->
    <Teleport to="body">
      <div
        v-if="preview"
        class="cuoti-backdrop cuoti-import-preview-backdrop"
        @click.self="closeImportPreview"
      >
        <div
          class="cuoti-modal cuoti-import-preview-modal cuoti-import-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cuoti-import-preview-title"
          data-testid="import-preview"
        >
          <div class="cuoti-import-preview-head">
            <span class="cuoti-import-preview-head-icon" aria-hidden="true">↓</span>
            <div class="cuoti-import-preview-head-copy">
              <div class="cuoti-modal-kicker">导入数据包</div>
              <h2 id="cuoti-import-preview-title">确认导入内容</h2>
              <p class="cuoti-import-preview-file">{{ preview.fileName || '已选择数据包' }}</p>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" :disabled="state.importBusy" @click="closeImportPreview">×</button>
          </div>

          <div class="cuoti-import-summary">
            <div class="cuoti-import-summary-meta">
              <span v-for="part in importMetaParts" :key="part">{{ part }}</span>
            </div>
            <div class="cuoti-import-summary-stats">
              <span class="cuoti-import-stat"><b>{{ importStudents.length }}</b><small>学生</small></span>
              <span class="cuoti-import-stat"><b>{{ importCards.length }}</b><small>题卡</small></span>
              <span class="cuoti-import-stat"><b>{{ importPapers.length }}</b><small>组卷</small></span>
              <span class="cuoti-import-stat"><b>{{ importReports.length }}</b><small>学习报告</small></span>
              <span class="cuoti-import-stat"><b>{{ importProfileCount }}</b><small>画像分析</small></span>
              <span class="cuoti-import-stat"><b>{{ importDocuments.length }}</b><small>其他文档</small></span>
              <span class="cuoti-import-stat"><b>{{ importImportedFiles.length }}</b><small>原导入 PDF</small></span>
              <span class="cuoti-import-stat"><b>{{ importPdfs.length }}</b><small>附带 PDF</small></span>
            </div>
          </div>

          <div class="cuoti-import-guide">
            勾选要导入的内容；学生按单个学生分组，勾选学生会同时带上他的题卡、组卷、报告、画像分析等关联资料。点「查看详情」可以核对题目、答案、解析、组卷题目和报告摘要，确认后才会写入当前账号；同名学生会自动加「（导入）」后缀。
          </div>

          <div class="cuoti-import-preview-body">
            <section class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>学生 <span>{{ importStudents.length }}</span></h3>
                <button v-if="importStudents.length" class="cuoti-export-all" type="button" @click="toggleImportSection('students')">
                  {{ allImportSelected('students') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div v-if="importStudents.length" class="cuoti-import-preview-list">
                <div v-for="student in importStudents" :key="String(student.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.students.includes(String(student.id))"
                      @change="toggleImportItem('student', String(student.id), $event)"
                    >
                    <span>
                      <b>{{ student.name || '未命名学生' }}</b>
                      <small>{{ importStudentMeta(student) }}</small>
                    </span>
                  </label>
                </div>
              </div>
              <div v-else class="cuoti-import-preview-empty">数据包里没有学生。</div>
            </section>

            <section class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>题目 <span>{{ importCards.length }}</span></h3>
                <button v-if="importCards.length" class="cuoti-export-all" type="button" @click="toggleImportSection('cards')">
                  {{ allImportSelected('cards') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div v-if="importCards.length" class="cuoti-import-preview-list">
                <div v-for="card in importCards" :key="String(card.id)" class="cuoti-import-preview-group cuoti-import-preview-card">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.cards.includes(String(card.id))"
                      @change="toggleImportItem('card', String(card.id), $event)"
                    >
                    <span>
                      <small class="cuoti-import-preview-meta">{{ importCardMetaLine1(card) }}</small>
                      <b>{{ card.preview || '（图片题）' }}</b>
                      <small class="cuoti-import-preview-meta">{{ importCardMetaLine2(card) }}</small>
                      <small v-if="!card.studentId && card.student" class="cuoti-import-preview-warning">缺少学生关联信息，可能无法导入</small>
                    </span>
                  </label>
                  <details class="cuoti-import-detail">
                    <summary>查看题目详情</summary>
                    <div class="cuoti-import-detail-body">
                      <div v-if="importCardQuestion(card)" class="cuoti-import-detail-block">
                        <span>题目</span>
                        <p class="cuoti-import-detail-text">{{ importCardQuestion(card) }}</p>
                      </div>
                      <div v-if="card.body && !card.questionDetail" class="cuoti-import-detail-block">
                        <span>正文</span>
                        <p class="cuoti-import-detail-text">{{ card.body }}</p>
                      </div>
                      <div v-if="card.answer" class="cuoti-import-detail-block">
                        <span>答案</span>
                        <p class="cuoti-import-detail-text">{{ card.answer }}</p>
                      </div>
                      <div v-if="card.analysis" class="cuoti-import-detail-block">
                        <span>解析</span>
                        <p class="cuoti-import-detail-text">{{ card.analysis }}</p>
                      </div>
                      <div v-if="card.notes" class="cuoti-import-detail-block">
                        <span>备注</span>
                        <p class="cuoti-import-detail-text">{{ card.notes }}</p>
                      </div>
                      <div v-if="importCardDetailMeta(card).length" class="cuoti-import-detail-meta">
                        <span v-for="item in importCardDetailMeta(card)" :key="item.label">{{ item.label }}：<b>{{ item.value }}</b></span>
                      </div>
                      <p v-if="!importCardQuestion(card) && !card.body && !card.answer && !card.analysis && !card.notes && !importCardDetailMeta(card).length" class="cuoti-import-detail-empty">数据包里没有包含这道题的更多内容（导出时可能隐藏了题目、答案等字段）。</p>
                    </div>
                  </details>
                </div>
              </div>
              <div v-else class="cuoti-import-preview-empty">数据包里没有题目。</div>
            </section>

            <section v-if="importPapers.length" class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>组卷 <span>{{ importPapers.length }}</span></h3>
                <button class="cuoti-export-all" type="button" @click="toggleImportSection('papers')">
                  {{ allImportSelected('papers') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div class="cuoti-import-preview-list">
                <div v-for="paper in importPapers" :key="String(paper.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.papers.includes(String(paper.id))"
                      @change="toggleImportItem('paper', String(paper.id), $event)"
                    >
                    <span>
                      <b>{{ paper.title || '未命名组卷' }}</b>
                      <small>{{ importPaperMeta(paper) }}</small>
                    </span>
                  </label>
                  <details v-if="(paper.items || []).length" class="cuoti-import-detail">
                    <summary>查看组卷题目（{{ (paper.items || []).length }} 道）</summary>
                    <div class="cuoti-import-detail-body">
                      <ol class="cuoti-import-detail-list">
                        <li v-for="(item, index) in paper.items || []" :key="index">
                          <span>{{ item.question || '（无题目文字）' }}</span>
                          <small v-if="importPaperItemMeta(item)" class="cuoti-import-detail-sub">{{ importPaperItemMeta(item) }}</small>
                        </li>
                      </ol>
                    </div>
                  </details>
                </div>
              </div>
            </section>

            <section v-if="importReports.length" class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>学习报告 <span>{{ importReports.length }}</span></h3>
                <button class="cuoti-export-all" type="button" @click="toggleImportSection('reports')">
                  {{ allImportSelected('reports') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div class="cuoti-import-preview-list">
                <div v-for="report in importReports" :key="String(report.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.reports.includes(String(report.id))"
                      @change="toggleImportItem('report', String(report.id), $event)"
                    >
                    <span>
                      <b>{{ report.title || '学习报告' }}</b>
                      <small>{{ importReportMeta(report) }}</small>
                    </span>
                  </label>
                  <details v-if="report.summary || importReportPeriod(report)" class="cuoti-import-detail">
                    <summary>查看报告详情</summary>
                    <div class="cuoti-import-detail-body">
                      <div v-if="importReportPeriod(report)" class="cuoti-import-detail-meta">
                        <span>统计周期：<b>{{ importReportPeriod(report) }}</b></span>
                      </div>
                      <div v-if="report.summary" class="cuoti-import-detail-block">
                        <span>报告摘要</span>
                        <p class="cuoti-import-detail-text">{{ report.summary }}</p>
                      </div>
                    </div>
                  </details>
                </div>
              </div>
            </section>

            <section v-if="importDocuments.length" class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>其他文档 <span>{{ importDocuments.length }}</span></h3>
                <button class="cuoti-export-all" type="button" @click="toggleImportSection('documents')">
                  {{ allImportSelected('documents') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div class="cuoti-import-preview-list">
                <div v-for="doc in importDocuments" :key="String(doc.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.documents.includes(String(doc.id))"
                      @change="toggleImportItem('document', String(doc.id), $event)"
                    >
                    <span>
                      <b>{{ doc.title || '未命名文档' }}</b>
                      <small>{{ importDocumentMeta(doc) }}</small>
                    </span>
                  </label>
                  <details v-if="doc.preview" class="cuoti-import-detail">
                    <summary>查看文档摘要</summary>
                    <div class="cuoti-import-detail-body">
                      <div class="cuoti-import-detail-block">
                        <span>内容摘要</span>
                        <p class="cuoti-import-detail-text">{{ doc.preview }}</p>
                      </div>
                    </div>
                  </details>
                </div>
              </div>
            </section>

            <section v-if="importImportedFiles.length" class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>原导入 PDF <span>{{ importImportedFiles.length }}</span></h3>
                <button class="cuoti-export-all" type="button" @click="toggleImportSection('importedFiles')">
                  {{ allImportSelected('importedFiles') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div class="cuoti-import-preview-list">
                <div v-for="file in importImportedFiles" :key="String(file.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.importedFiles.includes(String(file.id))"
                      @change="toggleImportItem('importedFile', String(file.id), $event)"
                    >
                    <span>
                      <b>{{ file.title || file.name || '导入 PDF' }}</b>
                      <small>{{ importFileMeta(file) }}</small>
                    </span>
                  </label>
                </div>
              </div>
            </section>

            <section class="cuoti-import-preview-section">
              <div class="cuoti-import-preview-section-head">
                <h3>附带 PDF <span>{{ importPdfs.length }}</span></h3>
                <button v-if="importPdfs.length" class="cuoti-export-all" type="button" @click="toggleImportSection('pdfs')">
                  {{ allImportSelected('pdfs') ? '取消全选' : '全选' }}
                </button>
              </div>
              <div v-if="importPdfs.length" class="cuoti-import-preview-list">
                <div v-for="pdf in importPdfs" :key="String(pdf.id)" class="cuoti-import-preview-group">
                  <label class="cuoti-import-preview-check">
                    <input
                      type="checkbox"
                      :checked="state.importSelection.pdfs.includes(String(pdf.id))"
                      @change="toggleImportItem('pdf', String(pdf.id), $event)"
                    >
                    <span>
                      <b>{{ pdf.title || '未命名 PDF' }}</b>
                      <small>{{ importPdfMeta(pdf) }}</small>
                    </span>
                  </label>
                </div>
              </div>
              <div v-else class="cuoti-import-preview-empty">数据包里没有附带 PDF。</div>
            </section>
          </div>

          <div v-if="preview.error" class="cuoti-error cuoti-import-preview-error">{{ preview.error }}</div>

          <div class="cuoti-import-preview-footer">
            <div class="cuoti-import-selection-summary">
              <strong>已选 {{ importSelectionCount }} 组</strong>
              <small>导入后会写入当前账号的数据库</small>
            </div>
            <div class="cuoti-import-footer-actions">
              <button class="cuoti-btn" type="button" :disabled="state.importBusy" @click="closeImportPreview">取消</button>
              <button
                class="cuoti-btn cuoti-primary"
                type="button"
                data-testid="import-confirm"
                :disabled="state.importBusy || importSelectionCount === 0"
                @click="confirmImport"
              >{{ state.importBusy ? '正在导入…' : '导入所选' }}</button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.export-intro-head { display: grid; gap: 4px; }
.export-intro-head .cuoti-export-tabs { margin-top: 10px; justify-self: start; }
.cuoti-export-mode-tabs { margin-top: 0; justify-self: start; }
.cuoti-export-type-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  margin-top: 12px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  overflow: visible;
}
.cuoti-export-type-tabs .cuoti-export-tab {
  min-height: 30px;
  padding: 0;
  border-radius: 0;
  background: transparent;
  font-size: 13px;
  box-shadow: none;
}
.cuoti-export-type-tabs .cuoti-export-tab[data-active="true"] {
  background: transparent;
  box-shadow: none;
  color: var(--cuoti-accent);
  font-weight: 650;
}
.export-tasks-hint a { color: var(--cuoti-accent); font-weight: 600; }
.cuoti-import-preview-group { display: grid; gap: 6px; cursor: default; }
.cuoti-import-preview-check { display: flex; align-items: flex-start; gap: 8px; min-width: 0; cursor: pointer; }
.cuoti-import-preview-check > input { flex: none; margin: 2px 0 0; }
.cuoti-import-preview-check > span { display: grid; gap: 2px; min-width: 0; }
.cuoti-import-detail { margin-left: 22px; }
.cuoti-import-detail > summary { width: fit-content; color: var(--cuoti-accent); font-size: 11.5px; line-height: 1.5; cursor: pointer; user-select: none; }
.cuoti-import-detail-body { display: grid; gap: 8px; margin-top: 6px; padding: 10px 12px; border: 1px solid var(--cuoti-border); border-radius: 10px; background: var(--cuoti-surface); }
.cuoti-import-detail-block { display: grid; gap: 3px; }
.cuoti-import-detail-block > span { color: var(--cuoti-muted); font-size: 10.5px; }
.cuoti-import-detail-text { margin: 0; color: var(--cuoti-text); font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.cuoti-import-detail-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--cuoti-muted); font-size: 11px; line-height: 1.6; }
.cuoti-import-detail-meta b { color: var(--cuoti-text); font-weight: 600; }
.cuoti-import-detail-list { display: grid; gap: 8px; margin: 0; padding-left: 18px; color: var(--cuoti-text); font-size: 12px; line-height: 1.6; }
.cuoti-import-detail-list li { padding-left: 2px; }
.cuoti-import-detail-sub { display: block; color: var(--cuoti-muted); font-size: 10.5px; line-height: 1.5; }
.cuoti-import-detail-empty { margin: 0; color: var(--cuoti-muted); font-size: 11.5px; line-height: 1.6; }
.cuoti-import-preview-group { display: grid; gap: 6px; cursor: default; }
.cuoti-import-preview-check { display: flex; align-items: flex-start; gap: 8px; min-width: 0; cursor: pointer; }
.cuoti-import-preview-check > input { flex: none; margin: 2px 0 0; }
.cuoti-import-preview-check > span { display: grid; gap: 2px; min-width: 0; }
.cuoti-import-detail { margin-left: 22px; }
.cuoti-import-detail > summary { width: fit-content; color: var(--cuoti-accent); font-size: 11.5px; line-height: 1.5; cursor: pointer; user-select: none; }
.cuoti-import-detail-body { display: grid; gap: 8px; margin-top: 6px; padding: 10px 12px; border: 1px solid var(--cuoti-border); border-radius: 10px; background: var(--cuoti-surface); }
.cuoti-import-detail-block { display: grid; gap: 3px; }
.cuoti-import-detail-block > span { color: var(--cuoti-muted); font-size: 10.5px; }
.cuoti-import-detail-text { margin: 0; color: var(--cuoti-text); font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.cuoti-import-detail-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--cuoti-muted); font-size: 11px; line-height: 1.6; }
.cuoti-import-detail-meta b { color: var(--cuoti-text); font-weight: 600; }
.cuoti-import-detail-list { display: grid; gap: 8px; margin: 0; padding-left: 18px; color: var(--cuoti-text); font-size: 12px; line-height: 1.6; }
.cuoti-import-detail-list li { padding-left: 2px; }
.cuoti-import-detail-sub { display: block; color: var(--cuoti-muted); font-size: 10.5px; line-height: 1.5; }
.cuoti-import-detail-empty { margin: 0; color: var(--cuoti-muted); font-size: 11.5px; line-height: 1.6; }
.import-zone-actions { flex: none; display: flex; flex-wrap: wrap; gap: 8px; }
.import-zone-actions .cuoti-btn { height: 36px; padding: 0 14px; border-radius: 10px; font-size: 12px; }
.export-include-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; }
.export-include-note { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--cuoti-border); }
.history-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 14px; }
.history-search { flex: 1 1 260px; min-width: 180px; }
.history-toolbar .v2-count { margin-left: auto; }
.history-pager { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 14px; color: var(--cuoti-muted); font-size: 12px; }
.transfer-error { margin-top: 10px; }
.transfer-hint { margin-top: 10px; }

@media (max-width: 900px) {
  .export-include-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .export-include-grid { grid-template-columns: 1fr; }
  .import-zone-actions { width: 100%; }
  .import-zone-actions .cuoti-btn { flex: 1; }
}
</style>
