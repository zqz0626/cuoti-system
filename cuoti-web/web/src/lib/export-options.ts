/**
 * 「导入导出」页（/export）的类型、字段/隐私选项与纯函数。
 * 迁移自 public/app.js 旧版 dataExportPageHtml 及其筛选、字段、隐私、导入预览逻辑。
 */

// ===== 导出目录 =====

export interface ExportField {
  key: string
  label: string
  required?: boolean
  [key: string]: unknown
}

export interface ExportFieldGroup {
  id?: string
  label: string
  fields: ExportField[]
}

export interface ExportStudent {
  id: string
  name?: string
  grade?: string
  group?: string
  class_name?: string
  cardCount?: number
  wrongCardCount?: number
  similarCardCount?: number
  paperCount?: number
  reportCount?: number
  profileCount?: number
  documentCount?: number
  importedFileCount?: number
}

export interface ExportCard {
  id: string
  student?: string
  date?: string
  type?: string
  grade?: string
  group?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  tags?: string[]
  source?: string
  preview?: string
  imageCount?: number
  [key: string]: unknown
}

export interface ExportPaper {
  id: string
  title?: string
  date?: string
  student?: string
  grade?: string
  group?: string
  itemCount?: number
  [key: string]: unknown
}

export interface ExportReport {
  id: string
  title?: string
  student?: string
  grade?: string
  group?: string
  period?: unknown
  createdAt?: string
  [key: string]: unknown
}

export interface ExportProfile {
  id: string
  title?: string
  student?: string
  grade?: string
  confidence?: string
  summary?: string
  createdAt?: string
  updatedAt?: string
  [key: string]: unknown
}

export interface ExportImportedFile {
  id: string
  kind?: string
  name?: string
  title?: string
  student?: string
  createdAt?: string
  [key: string]: unknown
}

export interface ExportCatalogData {
  fields: ExportFieldGroup[]
  students: ExportStudent[]
  cards: ExportCard[]
  papers: ExportPaper[]
  reports: ExportReport[]
  profiles: ExportProfile[]
  importedFiles: ExportImportedFile[]
}

export type ExportTab = 'students' | 'wrong' | 'papers' | 'reports' | 'history'

export const EXPORT_TABS: Array<{ id: ExportTab; label: string; superAdminHidden?: boolean }> = [
  { id: 'students', label: '学生导出' },
  { id: 'wrong', label: '题目导出' },
  { id: 'papers', label: '组卷导出' },
  { id: 'reports', label: '报告导出', superAdminHidden: true },
  { id: 'history', label: '历史记录' },
]

export interface ExportZoneCopy {
  importTitle: string
  importDesc: string
  exportTitle: string
}

/** 旧版 dataExportPageHtml 里各分区的导入区文案。 */
export const EXPORT_ZONES: Record<Exclude<ExportTab, 'history'>, ExportZoneCopy> = {
  students: {
    importTitle: '导入学生',
    importDesc: '上传学生导出包或包含学生的数据包，预览后选择要导入的学生；学生关联的题卡、组卷、报告、画像分析等会一并导入。',
    exportTitle: '导出学生',
  },
  wrong: {
    importTitle: '导入题目',
    importDesc: '上传题目导出包或包含题目的数据包，预览后选择要导入的题目；勾选题目会自动选中所属学生。',
    exportTitle: '导出题目',
  },
  papers: {
    importTitle: '导入组卷',
    importDesc: '上传组卷导出包（PDF 只读），或上传包含该学生的完整资料包（可还原为结构化组卷）。',
    exportTitle: '导出组卷',
  },
  reports: {
    importTitle: '导入报告',
    importDesc: '上传报告导出包（PDF 只读），或上传包含该学生的完整资料包（可还原为结构化学习报告）。',
    exportTitle: '导出报告',
  },
}

// ===== 字段与隐私 =====

export type ExportPrivacyKey =
  | 'anonymizeName'
  | 'hideGrade'
  | 'hideGroup'
  | 'hideQuestion'
  | 'hideMyAnswer'
  | 'hideCorrectAnswer'
  | 'hideAnalysis'
  | 'hideImages'
  | 'hidePoint'
  | 'hideCause'
  | 'hideDifficulty'
  | 'hideDate'

export type ExportPrivacyState = Record<ExportPrivacyKey, boolean>

export interface ExportPrivacyItem {
  key: ExportPrivacyKey
  label: string
  hint?: string
  field?: string
}

export interface ExportPrivacyGroup {
  label: string
  items: ExportPrivacyItem[]
}

export const EXPORT_PRIVACY_GROUPS: ExportPrivacyGroup[] = [
  {
    label: '学生身份',
    items: [
      { key: 'anonymizeName', label: '匿名学生姓名', hint: '替换为“匿名学生1、匿名学生2…”，PDF 同步替换' },
      { key: 'hideGrade', field: 'student.grade', label: '隐藏年级' },
      { key: 'hideGroup', field: 'student.group', label: '隐藏分组 / 班级' },
    ],
  },
  {
    label: '题目内容',
    items: [
      { key: 'hideQuestion', field: 'card.question', label: '隐藏题目' },
      { key: 'hideMyAnswer', field: 'card.myAnswer', label: '隐藏学生答案' },
      { key: 'hideCorrectAnswer', field: 'card.correctAnswer', label: '隐藏正确答案' },
      { key: 'hideAnalysis', field: 'card.analysis', label: '隐藏解析 / 过程' },
      { key: 'hideImages', field: 'card.images', label: '隐藏图片' },
    ],
  },
  {
    label: '题目属性',
    items: [
      { key: 'hidePoint', field: 'card.point', label: '隐藏知识点' },
      { key: 'hideCause', field: 'card.cause', label: '隐藏错因' },
      { key: 'hideDifficulty', field: 'card.difficulty', label: '隐藏难度' },
      { key: 'hideDate', field: 'card.date', label: '隐藏日期' },
    ],
  },
]

export function defaultPrivacy(): ExportPrivacyState {
  const privacy = {} as ExportPrivacyState
  for (const group of EXPORT_PRIVACY_GROUPS) {
    for (const item of group.items) privacy[item.key] = false
  }
  return privacy
}

/** 学生关联资料导出开关（与后端 includeStudent* / expandLinkedSimilar 对应）。 */
export interface ExportSwitchState {
  includeStudentCards: boolean
  includeStudentProfiles: boolean
  includeStudentPapers: boolean
  includeStudentReports: boolean
  includeStudentDocuments: boolean
  includeStudentImportedFiles: boolean
  expandLinkedSimilar: boolean
}

export function defaultExportSwitches(): ExportSwitchState {
  return {
    includeStudentCards: true,
    includeStudentProfiles: true,
    includeStudentPapers: true,
    includeStudentReports: true,
    includeStudentDocuments: true,
    includeStudentImportedFiles: true,
    expandLinkedSimilar: true,
  }
}

export function exportFieldList(groups: ExportFieldGroup[] | null | undefined): ExportField[] {
  const out: ExportField[] = []
  for (const group of groups || []) {
    for (const field of group.fields || []) out.push(field)
  }
  return out
}

export function optionalExportFieldKeys(groups: ExportFieldGroup[] | null | undefined): string[] {
  return exportFieldList(groups).filter(field => !field.required).map(field => field.key)
}

export function selectedExportFields(groups: ExportFieldGroup[] | null | undefined, selectedOptional: string[]): string[] {
  const selected = new Set(selectedOptional)
  return exportFieldList(groups).filter(field => field.required || selected.has(field.key)).map(field => field.key)
}

export function privacyHiddenFieldKeys(privacy: ExportPrivacyState): Set<string> {
  const keys = new Set<string>()
  for (const group of EXPORT_PRIVACY_GROUPS) {
    for (const item of group.items) {
      if (item.field && privacy[item.key] === true) keys.add(item.field)
    }
  }
  return keys
}

/** 与旧版 exportSummaryText 一致的“将导出”摘要。 */
export function exportSummaryText(groups: ExportFieldGroup[] | null | undefined, selectedOptional: string[], privacy: ExportPrivacyState): string {
  const fields = exportFieldList(groups)
  const hiddenKeys = privacyHiddenFieldKeys(privacy)
  const requiredLabels = fields.filter(field => field.required).map(field => {
    if (hiddenKeys.has(field.key)) return ''
    if (field.key === 'student.name' && privacy.anonymizeName) return `${field.label}（匿名）`
    return field.label
  }).filter(Boolean)
  const selected = new Set(selectedOptional)
  const optional = fields.filter(field => !field.required && selected.has(field.key)).map(field => field.label)
  const privacyParts: string[] = []
  if (privacy.anonymizeName) privacyParts.push('学生姓名匿名（匿名学生1、匿名学生2…）')
  const hiddenLabels = fields.filter(field => field.required && hiddenKeys.has(field.key)).map(field => field.label)
  if (hiddenLabels.length) privacyParts.push(`已隐藏：${hiddenLabels.join('、')}`)
  if (!privacy.anonymizeName && !hiddenLabels.length) privacyParts.push('不隐藏固定字段，保留原值')
  return `固定导出：${requiredLabels.join('、')}。可选：${optional.length ? optional.join('、') : '未选'}。隐私：${privacyParts.join('；')}。`
}

// ===== 筛选 =====

export interface FilterOption {
  value: string
  label: string
}

export const WRONG_FILTER_META = {
  student: { label: '学生', all: '全部学生', blank: '未填写学生' },
  grade: { label: '年级', all: '全部年级', blank: '未填写年级' },
  group: { label: '分组', all: '全部分组', blank: '未分组' },
  topic: { label: '专题', all: '全部专题', blank: '未填写专题' },
  point: { label: '知识点', all: '全部知识点', blank: '未填写知识点' },
  cause: { label: '错因', all: '全部错因', blank: '未填写错因' },
  difficulty: { label: '难度', all: '全部难度', blank: '未填写难度' },
  status: { label: '状态', all: '全部状态', blank: '未填写状态' },
  tag: { label: '标签', all: '全部标签', blank: '无标签' },
  source: { label: '来源', all: '全部来源', blank: '未填写来源' },
} as const

export type WrongFilterKey = keyof typeof WRONG_FILTER_META

/** 旧版筛选栏顺序：学生、年级、分组、[题型]、专题、知识点、错因、难度、状态、标签、来源。 */
export const WRONG_FILTER_ORDER: WrongFilterKey[] = ['student', 'grade', 'group', 'topic', 'point', 'cause', 'difficulty', 'status', 'tag', 'source']

export interface WrongFilter {
  query: string
  student: string
  grade: string
  group: string
  type: string
  topic: string
  point: string
  cause: string
  difficulty: string
  status: string
  tag: string
  source: string
  dateFrom: string
  dateTo: string
  [key: string]: string
}

export function defaultWrongFilter(): WrongFilter {
  return {
    query: '', student: 'all', grade: 'all', group: 'all', type: 'wrong', topic: 'all', point: 'all',
    cause: 'all', difficulty: 'all', status: 'all', tag: 'all', source: 'all', dateFrom: '', dateTo: '',
  }
}

export interface StudentFilter {
  query: string
  grade: string
  group: string
}

export function defaultStudentFilter(): StudentFilter {
  return { query: '', grade: 'all', group: 'all' }
}

export interface PdfFilter {
  query: string
  student: string
  dateFrom: string
  dateTo: string
}

export function defaultPdfFilter(): PdfFilter {
  return { query: '', student: 'all', dateFrom: '', dateTo: '' }
}

export interface ProfileFilter {
  query: string
  student: string
  grade: string
  confidence: string
  dateFrom: string
  dateTo: string
}

export function defaultProfileFilter(): ProfileFilter {
  return { query: '', student: 'all', grade: 'all', confidence: 'all', dateFrom: '', dateTo: '' }
}

export function exportDateKey(value: unknown): string {
  if (!value) return ''
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function exportQueryTokens(value: unknown): string[] {
  return String(value || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
}

export function exportQueryMatches(tokens: string[], values: unknown[]): boolean {
  if (!tokens.length) return true
  const text = values.filter(Boolean).join(' ').toLowerCase()
  return tokens.every(token => text.includes(token))
}

/** 从一组条目中收集去重后的选项（空值归为 __none__），按中文排序。 */
export function uniqueOptions<T>(items: T[] | null | undefined, getter: (item: T) => unknown, blankLabel: string): FilterOption[] {
  const values = new Set<string>()
  let hasBlank = false
  for (const item of items || []) {
    const raw = getter(item)
    const list: unknown[] = Array.isArray(raw) ? raw : [raw]
    if (!list.length) hasBlank = true
    for (const entry of list) {
      const text = String(entry || '').trim()
      if (text) values.add(text)
      else hasBlank = true
    }
  }
  const options: FilterOption[] = [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(value => ({ value, label: value }))
  if (hasBlank) options.push({ value: '__none__', label: blankLabel })
  return options
}

export function filterExportStudents(students: ExportStudent[], filter: StudentFilter): ExportStudent[] {
  const tokens = exportQueryTokens(filter.query)
  return students.filter(student => {
    const grade = String(student.grade || '').trim()
    const group = String(student.group || '').trim()
    if (String(filter.grade || 'all') !== 'all') {
      if (filter.grade === '__none__' ? Boolean(grade) : grade !== filter.grade) return false
    }
    if (String(filter.group || 'all') !== 'all') {
      if (filter.group === '__none__' ? Boolean(group) : group !== filter.group) return false
    }
    return exportQueryMatches(tokens, [student.name, grade, group])
  })
}

export function wrongFilterOptionValues(cards: ExportCard[], key: WrongFilterKey): FilterOption[] {
  const values = new Set<string>()
  let hasBlank = false
  for (const card of cards) {
    const raw = key === 'tag' ? (Array.isArray(card.tags) ? card.tags : []) : card[key]
    if (Array.isArray(raw)) {
      if (!raw.length) hasBlank = true
      for (const entry of raw) {
        const text = String(entry || '').trim()
        if (text) values.add(text)
        else hasBlank = true
      }
      continue
    }
    const text = String(raw || '').trim()
    if (text) values.add(text)
    else hasBlank = true
  }
  const options: FilterOption[] = [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(value => ({ value, label: value }))
  if (hasBlank) options.push({ value: '__none__', label: WRONG_FILTER_META[key].blank })
  return options
}

/** 目录刷新后，把已不在候选项里的筛选值重置为 all（与旧版 normalizeWrongFilter 一致）。 */
export function normalizeWrongFilter(filter: WrongFilter, cards: ExportCard[]): WrongFilter {
  const next: WrongFilter = { ...filter }
  next.query = String(next.query || '')
  next.dateFrom = String(next.dateFrom || '')
  next.dateTo = String(next.dateTo || '')
  for (const key of Object.keys(WRONG_FILTER_META) as WrongFilterKey[]) {
    const value = String(next[key] || 'all')
    if (value !== 'all' && value !== '__none__' && !wrongFilterOptionValues(cards, key).some(option => option.value === value)) {
      next[key] = 'all'
    }
  }
  if (!['all', 'wrong', 'similar'].includes(next.type)) next.type = 'wrong'
  return next
}

export function filterWrongCards(cards: ExportCard[], filter: WrongFilter): ExportCard[] {
  const tokens = exportQueryTokens(filter.query)
  return cards.filter(card => {
    const type = card.type === 'similar' ? 'similar' : 'wrong'
    if (filter.type === 'wrong' && type !== 'wrong') return false
    if (filter.type === 'similar' && type !== 'similar') return false
    for (const key of Object.keys(WRONG_FILTER_META) as WrongFilterKey[]) {
      if (key === 'tag') continue
      const selected = String(filter[key] || 'all')
      if (selected === 'all') continue
      const value = String(card[key] || '').trim()
      if (selected === '__none__' ? Boolean(value) : value !== selected) return false
    }
    const tag = String(filter.tag || 'all')
    if (tag !== 'all') {
      const tags = Array.isArray(card.tags) ? card.tags.map(String) : []
      if (tag === '__none__' ? tags.length > 0 : !tags.includes(tag)) return false
    }
    const date = exportDateKey(card.date)
    if (filter.dateFrom && date < filter.dateFrom) return false
    if (filter.dateTo && date > filter.dateTo) return false
    if (tokens.length) {
      const text = [
        card.student, card.grade, card.group, card.date,
        type === 'similar' ? '同类型题' : '错题',
        card.topic, card.point, card.cause, card.difficulty, card.status, card.source,
        (Array.isArray(card.tags) ? card.tags : []).join(' '), card.preview,
      ].filter(Boolean).join(' ').toLowerCase()
      if (!tokens.every(token => text.includes(token))) return false
    }
    return true
  })
}

export type PdfKind = 'papers' | 'reports'

export function pdfDateKey(kind: PdfKind, item: ExportPaper | ExportReport): string {
  return kind === 'papers' ? String(item.date || '').trim().slice(0, 10) : exportDateKey((item as ExportReport).createdAt)
}

export function filterExportPdfItems<T extends ExportPaper | ExportReport>(kind: PdfKind, items: T[], filter: PdfFilter): T[] {
  const tokens = exportQueryTokens(filter.query)
  return items.filter(item => {
    if (String(filter.student || 'all') !== 'all') {
      const student = String(item.student || '').trim()
      if (filter.student === '__none__' ? Boolean(student) : student !== filter.student) return false
    }
    const date = pdfDateKey(kind, item)
    if (filter.dateFrom && date < filter.dateFrom) return false
    if (filter.dateTo && date > filter.dateTo) return false
    const values = kind === 'papers'
      ? [item.title, item.student, (item as ExportPaper).date, (item as ExportPaper).topic, (item as ExportPaper).point]
      : [item.title, item.student, (item as ExportReport).summary, (item as ExportReport).createdAt]
    return exportQueryMatches(tokens, values)
  })
}

export function filterExportProfiles(profiles: ExportProfile[], filter: ProfileFilter): ExportProfile[] {
  const tokens = exportQueryTokens(filter.query)
  return profiles.filter(profile => {
    for (const key of ['student', 'grade', 'confidence'] as const) {
      const selected = String(filter[key] || 'all')
      if (selected === 'all') continue
      const value = String(profile[key] || '').trim()
      if (selected === '__none__' ? Boolean(value) : value !== selected) return false
    }
    const date = exportDateKey(profile.createdAt)
    if (filter.dateFrom && date < filter.dateFrom) return false
    if (filter.dateTo && date > filter.dateTo) return false
    return exportQueryMatches(tokens, [profile.title, profile.student, profile.grade, profile.confidence, profile.summary])
  })
}

// ===== 导入预览 =====

export type ImportSetKey = 'students' | 'cards' | 'pdfs' | 'papers' | 'reports' | 'documents' | 'importedFiles'

export const IMPORT_SET_KEYS: ImportSetKey[] = ['students', 'cards', 'pdfs', 'papers', 'reports', 'documents', 'importedFiles']

export interface ImportLinkedItem {
  id: string
  studentId?: string
  studentIds?: string[]
  linkedStudentIds?: string[]
  [key: string]: unknown
}

export interface ImportStudent {
  id: string
  name?: string
  grade?: string
  group?: string
  cardCount?: number
  wrongCardCount?: number
  similarCardCount?: number
  paperCount?: number
  reportCount?: number
  profileCount?: number
  documentCount?: number
  importedFileCount?: number
  [key: string]: unknown
}

export interface ImportCard extends ImportLinkedItem {
  student?: string
  grade?: string
  date?: string
  type?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  preview?: string
}

export interface ImportPaper extends ImportLinkedItem {
  exportId?: string
  sourceId?: string
  title?: string
  student?: string
  date?: string
  itemCount?: number
  scope?: string
}

export interface ImportReport extends ImportLinkedItem {
  exportId?: string
  sourceId?: string
  title?: string
  student?: string
  createdAt?: string
  period?: unknown
}

export interface ImportDocument extends ImportLinkedItem {
  exportId?: string
  sourceId?: string
  title?: string
  type?: string
  kind?: string
  student?: string
  createdAt?: string
}

export interface ImportImportedFile extends ImportLinkedItem {
  exportId?: string
  sourceId?: string
  title?: string
  name?: string
  kind?: string
  student?: string
  date?: string
  createdAt?: string
  file?: string
}

export interface ImportPdf extends ImportLinkedItem {
  kind?: string
  title?: string
  student?: string
  date?: string
  companion?: boolean
  recordExportId?: string
}

export interface ImportSourceAccount {
  accountId?: number | string | null
  displayName?: string
}

export interface ImportPreviewData {
  token: string
  fileName: string
  exportId?: string
  exportedAt?: string
  sourceAccount?: ImportSourceAccount | null
  counts?: Record<string, number>
  students?: ImportStudent[]
  cards?: ImportCard[]
  pdfs?: ImportPdf[]
  papers?: ImportPaper[]
  reports?: ImportReport[]
  documents?: ImportDocument[]
  importedFiles?: ImportImportedFile[]
  warnings?: unknown[]
  error?: string
}

export interface ImportSelectionPayload {
  studentIds: string[]
  cardIds: string[]
  paperIds: string[]
  reportIds: string[]
  documentIds: string[]
  importedFileIds: string[]
  pdfFiles: string[]
}

export interface ImportSelectionState {
  students: string[]
  cards: string[]
  pdfs: string[]
  papers: string[]
  reports: string[]
  documents: string[]
  importedFiles: string[]
}

export function emptyImportSelection(): ImportSelectionState {
  return { students: [], cards: [], pdfs: [], papers: [], reports: [], documents: [], importedFiles: [] }
}

/** 旧版 importItemStudentIds：汇总条目关联的学生分组 ID（studentIds / linkedStudentIds / studentId）。 */
export function importItemStudentIds(item: ImportLinkedItem | null | undefined): string[] {
  if (!item) return []
  return [...new Set([
    ...(Array.isArray(item.studentIds) ? item.studentIds : []),
    ...(Array.isArray(item.linkedStudentIds) ? item.linkedStudentIds : []),
    item.studentId,
  ].map(value => String(value ?? '')).filter(Boolean))]
}

// ===== 历史记录 / 复制 =====

export interface ImportRename {
  from?: string
  to?: string
}

export interface ExportHistoryItem {
  id?: string
  exportId?: string
  fileName?: string
  kind?: string
  counts?: Record<string, number>
  exportedAt?: string
  createdAt?: unknown
}

export interface ImportHistoryItem {
  id?: string
  exportId?: string
  fileName?: string
  kind?: string
  importedAt?: unknown
  exportedAt?: string
  createdAt?: unknown
  sourceAccount?: ImportSourceAccount | null
  counts?: Record<string, number>
  renamedStudents?: ImportRename[]
  skippedCards?: unknown[]
}

export interface ImportResult {
  exportId?: string
  counts?: Record<string, number>
  renamedStudents?: ImportRename[]
  skippedCards?: unknown[]
}

export interface TransferTarget {
  id: string
  accountId?: number | string | null
  displayName?: string
  email?: string
}

export interface SuperUserRecord {
  id?: string
  accountId?: number | string
  displayName?: string
  email?: string
  status?: string
  [key: string]: unknown
}

export interface TransferResult extends ImportResult {
  targetAccountId?: number | string | null
  targetDisplayName?: string
}

export const HISTORY_PAGE_SIZE = 10

/** 只保留仍在目录中的选择 ID（旧版 pruneExportSelection）。 */
export function pruneSelection(selected: string[], items: Array<{ id: string }>): string[] {
  const valid = new Set(items.map(item => String(item.id)))
  return selected.map(String).filter(id => valid.has(id))
}

/** 历史记录计数展示（与旧版一致：学生、题卡、组卷、报告、画像、文档、PDF）。 */
export function historyCounts(counts: Record<string, number> | null | undefined): Array<{ label: string; value: number }> {
  const c = counts || {}
  return [
    { label: '学生', value: Number(c.students) || 0 },
    { label: '题卡', value: Number(c.cards) || 0 },
    { label: '组卷', value: Number(c.papers) || 0 },
    { label: '报告', value: Number(c.reports) || 0 },
    { label: '画像', value: Number(c.profiles) || 0 },
    { label: '文档', value: Number(c.documents) || 0 },
    { label: 'PDF', value: Number(c.pdfs ?? c.importedFiles) || 0 },
  ]
}

/** 旧版 accountDateText：本地化时间文本，无效时返回空串。 */
export function formatAccountDate(value: unknown): string {
  if (!value) return ''
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

/** 兼容 filename*=UTF-8''... 与 filename="..." 两种 Content-Disposition。 */
export function filenameFromDisposition(disposition: string, fallback: string): string {
  if (!disposition) return fallback
  const star = disposition.match(/filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i)
  if (star && star[2]) {
    const raw = star[2].trim().replace(/^"|"$/g, '')
    try {
      return decodeURIComponent(raw) || fallback
    } catch {
      return raw || fallback
    }
  }
  const plain = disposition.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i)
  if (plain) {
    const raw = String(plain[1] || plain[2] || '').trim()
    if (raw) {
      try {
        return decodeURIComponent(raw)
      } catch {
        return raw
      }
    }
  }
  return fallback
}
