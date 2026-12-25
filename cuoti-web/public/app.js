const content = document.getElementById('content')
const modalRoot = document.getElementById('modal-root')
const confirmRoot = document.getElementById('confirm-root')
const lightboxRoot = document.getElementById('lightbox-root')
const sidebar = document.querySelector('.cuoti-sidebar')
const viewTitle = document.getElementById('view-title')
const helpButton = document.getElementById('help-button')
const accountButton = document.getElementById('account-button')
const themeButton = document.getElementById('theme-toggle')
const themeLabel = document.getElementById('theme-label')
const themeIcon = document.getElementById('theme-icon')

const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/></svg>'

const AI_PROVIDER_LINKS = [
  { name: 'DeepSeek 开放平台', url: 'https://platform.deepseek.com/' },
  { name: '阿里云百炼（通义千问）', url: 'https://bailian.console.aliyun.com/' },
  { name: '智谱开放平台（GLM）', url: 'https://open.bigmodel.cn/' },
  { name: 'Kimi 开放平台（Moonshot）', url: 'https://platform.moonshot.cn/' },
  { name: '火山方舟（豆包）', url: 'https://console.volcengine.com/ark' },
  { name: 'OpenAI Platform', url: 'https://platform.openai.com/' },
  { name: 'Google AI Studio（Gemini）', url: 'https://aistudio.google.com/' },
]

function aiProviderLinkAnchors(links = AI_PROVIDER_LINKS) {
  return (links || []).map(link => `<a class="cuoti-provider-link" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${esc(link.name)}</a>`).join('')
}

function applyTheme(theme, persist = true) {
  const light = theme === 'light'
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  themeLabel.textContent = light ? '深色' : '浅色'
  themeIcon.innerHTML = light ? MOON_ICON : SUN_ICON
  themeButton.setAttribute('aria-label', light ? '切换到深色' : '切换到浅色')
  if (persist) {
    try { localStorage.setItem('cuoti-theme-v2', light ? 'light' : 'dark') } catch (_) {}
  }
}

const STUDENT_PAGE_SIZES = [6, 12, 24, 48]
const ERROR_PAGE_SIZES = [5, 10, 20, 50]
const RECORD_PAGE_SIZES = [5, 10, 20]

function savedPageSizes() {
  try {
    const value = JSON.parse(localStorage.getItem('cuoti-page-sizes-v5') || '{}')
    return {
      student: STUDENT_PAGE_SIZES.includes(Number(value.student)) ? Number(value.student) : 6,
      error: ERROR_PAGE_SIZES.includes(Number(value.error)) ? Number(value.error) : 10,
      records: RECORD_PAGE_SIZES.includes(Number(value.records)) ? Number(value.records) : 5,
    }
  } catch (_) {
    return { student: 6, error: 10, records: 5 }
  }
}

const initialPageSizes = savedPageSizes()
let helpComposing = false
let helpSpyFrame = 0

function savePageSizes() {
  try {
    localStorage.setItem('cuoti-page-sizes-v5', JSON.stringify({
      student: state.studentPageSize,
      error: state.errorPageSize,
      records: state.studentRecordPageSize,
    }))
  } catch (_) {}
}

const state = {
  data: null,
  error: '',
  loading: true,
  view: 'overview',
  navCollapsed: { intake: true, compose: true, report: true, export: true, accounts: true, dataAudit: true, community: true },
  reviewEdit: false,
  statusPending: '',
  query: '',
  studentFilter: 'all',
  studentGroupFilter: 'all',
  studentPage: 1,
  studentPageSize: initialPageSizes.student,
  studentRecordPage: 1,
  studentRecordPageSize: initialPageSizes.records,
  studentTab: 'records',
  studentProfileSearch: '',
  studentProfileSort: { time: 'desc', confidence: '', order: ['time'] },
  errorFilter: 'all',
  errorTag: 'all',
  bankType: 'all',
  bankStatus: 'all',
  bankTopic: 'all',
  bankPoint: 'all',
  bankCause: 'all',
  bankSort: 'desc',
  errorPage: 1,
  errorPageSize: initialPageSizes.error,
  composeStudent: 'all',
  composeKind: 'all',
  composeTopic: 'all',
  composeTag: 'all',
  composeCause: 'all',
  composeStatus: 'all',
  composeSelected: [],
  composeAnswerMode: 'end',
  composeTitle: '',
  composeTitleCustom: false,
  paper: null,
  paperLoading: false,
  paperSaving: false,
  paperExporting: false,
  paperSaveError: '',
  paperHistory: [],
  paperHistoryLoading: false,
  paperHistoryError: '',
  paperViewer: null,
  paperDeletePending: '',
  paperHistoryQuery: '',
  paperHistoryDateFrom: '',
  paperHistoryDateTo: '',
  resultSubmitting: false,
  resultError: '',
  selectedStudent: '',
  cardList: [],
  cardNavQuery: '',
  help: null,
  helpLoading: false,
  helpQuery: '',
  taxonomy: null,
  taxonomyLoading: false,
  taxonomyError: '',
  intakeStudent: '',
  intakeKind: 'wrong',
  intakeGradeFilter: 'all',
  intakeStudentQuery: '',
  intakeQuestion: '',
  intakeMyAnswer: '',
  intakeAnswerImage: '',
  intakeCorrectAnswer: '',
  intakeSource: '',
  intakeImage: '',
  intakeTags: '',
  intakeNotes: '',
  intakeCustomTopic: '',
  newStudentOpen: false,
  newStudentName: '',
  newStudentGrade: '七上',
  newStudentClass: '',
  newStudentGroup: '',
  newStudentSaving: false,
  newStudentError: '',
  intakeTopicId: '',
  intakeTopic: '',
  intakePoint: '',
  intakeCause: '',
  intakeDifficulty: '中',
  intakeAnalysis: '',
  intakeSteps: [],
  intakeAnalyzed: null,
  intakeAnalyzing: false,
  intakeSaving: false,
  intakeError: '',
  intakeSaved: null,
  aiSettings: null,
  aiPrompts: null,
  aiStandardId: 'default',
  aiStandardSearch: '',
  aiStandardEditing: false,
  aiStandardViewing: false,
  aiOutlineSearch: '',
  aiOutlineEditing: false,
  aiOutlineId: '',
  aiOutlineViewing: false,
  aiSettingsPreviewOpen: false,
  aiDeleteTarget: null,
  aiRun: null,
  similarPreview: null,
  similarAnalysisPreview: null,
  cardAiCompare: null,
  intakeAiPreview: null,
  studentProfileViewer: null,
  confirmDialog: null,
  reportStudent: '',
  reportRange: '30',
  reportKey: '',
  reportSelected: [],
  reportResult: null,
  reportViewerOpen: false,
  reportHistoryQuery: '',
  reportHistoryDateFrom: '',
  reportHistoryDateTo: '',
  savedReports: null,
  savedReportsLoading: false,
  savedReportsError: '',
  reportDeletePending: '',
  reportSaving: false,
  reportExporting: false,
  reportMessage: '',
  reportError: '',
  reportGenerator: { student: '', range: '30', key: '', selected: [], result: null, message: '', error: '' },
  renderedView: '',
  studentAiResults: {},
  studentProfileHistory: {},
  studentProfileSelected: {},
  studentProfileSaveError: {},
  studentProfileDeletePending: '',
  account: null,
  accountLoading: false,
  accountError: '',
  accountEditing: false,
  accountSecurityModal: null,
  accountAvatarDraft: null,
  accountRequests: null,
  accountRequestsLoading: false,
  accountRequestsError: '',
  accountRequestForm: { newEmail: '', reason: '' },
  accountRequestBusy: false,
  accountRequestNotice: null,
  accountRequestRestarting: false,
  accountPasswordEmailBusy: false,
  accountPasswordEmailNotice: { text: '', error: false },
  accountForm: { displayName: '', school: '', subject: '', contact: '', bio: '', birthday: '', avatar: '', avatarCrop: null },
  accountSaving: false,
  accountNotice: null,
  accountPasswordBusy: false,
  notification: null,
  identityInputs: { email: '' },
  identityCodes: { email: '' },
  identityNotice: { email: { text: '', error: false } },
  identityBusy: { email: '' },
  adminUsers: null,
  adminUsersLoading: false,
  adminUsersError: '',
  adminAccountRequests: null,
  adminAccountRequestsLoading: false,
  adminAccountRequestsError: '',
  adminAccountRequestReviewing: '',
  adminRequestPendingFilter: { accountId: '', dateFrom: '', dateTo: '' },
  adminRequestHistoryFilter: { accountId: '', dateFrom: '', dateTo: '' },
  adminRequestPendingItems: [],
  adminRequestHistoryItems: [],
  adminRequestPendingTotal: 0,
  adminRequestHistoryTotal: 0,
  adminRequestPendingPage: 1,
  adminRequestHistoryPage: 1,
  adminRequestPendingPages: 1,
  adminRequestHistoryPages: 1,
  adminRequestPageSize: 10,
  adminRequestSearchTimer: 0,
  adminRequestReloadPending: false,
  adminHistorySelected: [],
  adminHistoryBatchMode: false,
  adminAccountsPane: 'operations',
  adminAccountsTab: 'changes',
  adminReviewing: '',
  superUsers: null,
  superUsersLoading: false,
  superUsersError: '',
  superUserFilter: { accountId: '', createdFrom: '', createdTo: '' },
  superUserPage: 1,
  superUserPageSize: 10,
  superUserTotal: 0,
  superUserTotalPages: 1,
  superUserRegisteredTotal: 0,
  superPendingUsers: [],
  superPendingTotal: 0,
  superRejectedUsers: [],
  superRejectedTotal: 0,
  superUserSearchTimer: 0,
  superUserReloadPending: false,
  superPendingFilter: { accountId: '', createdFrom: '', createdTo: '' },
  superRejectedFilter: { accountId: '', createdFrom: '', createdTo: '' },
  superPendingSearchTimer: 0,
  superRejectedSearchTimer: 0,
  superUserSelected: [],
  superUserBatchMode: false,
  adminOverviewStats: null,
  adminOverviewLoading: false,
  adminOverviewError: '',
  superEditUser: '',
  superEditForm: null,
  superEditMessage: '',
  superEditBusy: false,
  dataAudits: null,
  dataAuditLog: [],
  dataAuditsLoading: false,
  dataAuditsError: '',
  dataAuditView: '',
  dataAuditDetail: null,
  dataAuditDetailLoading: false,
  dataAuditDetailError: '',
  dataAuditAccounts: null,
  dataAuditAccountView: '',
  dataAuditAccountDetail: null,
  dataAuditAccountLoading: false,
  dataAuditAccountError: '',
  dataAuditTab: 'accounts',
  auditList: { items: null, loading: false, error: '', page: 1, total: 0, totalPages: 1, totalAll: 0, totals: null, facets: null },
  auditListFilter: { accountId: '', status: 'all', role: 'all', keyword: '', hasData: 'all', sort: 'accountId', pageSize: 10 },
  auditGlobalLogs: { items: null, loading: false, error: '', page: 1, total: 0, totalPages: 1, eventOptions: [] },
  auditGlobalFilter: { accountId: '', category: 'all', event: 'all', q: '', dateFrom: '', dateTo: '', pageSize: 20 },
  auditArchiveFilter: { accountId: '', keyword: '', dateFrom: '', dateTo: '', page: 1, pageSize: 10 },
  auditSection: 'overview',
  auditSectionData: null,
  auditSectionLoading: false,
  auditSectionError: '',
  auditSectionFilters: {},
  auditItem: null,
  auditItemLoading: false,
  auditItemError: '',
  communityFeed: { items: null, loading: false, error: '', page: 1, total: 0, totalPages: 1 },
  communityFeedFilter: { kind: 'all', sort: 'latest', pageSize: 6 },
  communityMine: { items: null, loading: false, error: '', page: 1, total: 0, totalPages: 1 },
  communityMineFilter: { kind: 'all', status: 'all', pageSize: 6 },
  communityAdmin: { items: null, loading: false, error: '', page: 1, total: 0, totalPages: 1, counts: null },
  communityAdminFilter: { status: 'pending', kind: 'all', authorAccountId: '', pageSize: 10 },
  communitySettings: null,
  communitySettingsLoading: false,
  communitySettingsError: '',
  communityGuidelinesDraft: '',
  communityReviewRequiredDraft: true,
  communitySettingsSaving: false,
  communitySettingsMessage: null,
  communityComposerOpen: false,
  communityComposer: { kind: 'help', title: '', content: '', media: [] },
  communityComposerBusy: false,
  communityComposerError: '',
  communityComments: {},
  communityCommentsOpen: {},
  communityCommentDrafts: {},
  communityCommentBusy: '',
  communityCommentError: {},
  communityNotice: null,
  communityFocusId: '',
  communityDeepLinkHandled: false,
  exportCatalog: null,
  exportCatalogLoading: false,
  exportCatalogError: '',
  exportStudents: [],
  exportCards: [],
  exportPapers: [],
  exportReports: [],
  exportFields: null,
  exportPrivacy: {
    anonymizeName: false, hideGrade: false, hideGroup: false,
    hideQuestion: false, hideMyAnswer: false, hideCorrectAnswer: false, hideAnalysis: false, hideImages: false,
    hidePoint: false, hideCause: false, hideDifficulty: false, hideDate: false,
  },
  exportQuery: '',
  exportCardType: 'all',
  exportGradeFilter: 'all',
  exportGroupFilter: 'all',
  exportBusy: false,
  exportImportBusy: false,
  importPreview: null,
  importHistory: null,
  importHistoryLoading: false,
  importHistoryError: '',
  exportHistory: null,
  exportHistoryLoading: false,
  exportHistoryError: '',
  historyMode: 'import',
  exportMessage: null,
  exportTab: 'students',
  exportStudentBusy: false,
  exportStudentSelected: null,
  exportStudentFilter: { query: '', grade: 'all', group: 'all' },
  exportProfileFilter: { query: '', student: 'all', grade: 'all', confidence: 'all', dateFrom: '', dateTo: '' },
  exportPaperFilter: { query: '', student: 'all', dateFrom: '', dateTo: '' },
  exportReportFilter: { query: '', student: 'all', dateFrom: '', dateTo: '' },
  exportWrongFilter: {
    query: '', student: 'all', grade: 'all', group: 'all', type: 'wrong',
    topic: 'all', point: 'all', cause: 'all', difficulty: 'all', status: 'all',
    tag: 'all', source: 'all', dateFrom: '', dateTo: '',
  },
  exportWrongAnonymous: false,
  exportWrongBusy: false,
  exportQuestionSelected: [],
  exportProfileSelected: [],
  exportProfileBusy: false,
  exportPaperSelected: [],
  exportPaperBusy: false,
  exportReportSelected: [],
  exportReportBusy: false,
  transferTargets: [],
  transferTargetId: '',
  transferBusy: false,
  aiPromptTab: 'intake',
  aiPromptDirty: false,
  aiPromptSaving: false,
  aiPromptMessage: '',
  aiPromptError: '',
  aiSettingsLoading: false,
  aiSettingsSaving: false,
  aiSettingsTesting: false,
  aiSettingsError: '',
  aiSettingsMessage: '',
  aiBaseUrl: '',
  aiModel: '',
  aiKey: '',
  aiConfigId: '',
  aiConfigName: '',
  aiConfigHasKey: false,
  aiConfigCreating: false,
  aiConfigEditing: false,
  selected: '',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function fmt(n) {
  return new Intl.NumberFormat('zh-CN').format(Number(n) || 0)
}

function icon(kind) {
  const paths = {
    users: ['M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 19c.5-3.2 2.6-5 5.5-5s5 1.8 5.5 5', 'M14 5.5a3 3 0 0 1 0 5.8', 'M15.5 14.5c2.4.3 4 2 4.4 4.5'],
    book: ['M4 4.5h11a3 3 0 0 1 3 3V20H7a3 3 0 0 1-3-3V4.5Z', 'M7 4.5V20', 'M11 9h4'],
    week: ['M4 6.5h16v13H4z', 'M4 10h16', 'M8 3.5v5M16 3.5v5', 'M8 14h3M13 14h3'],
    alert: ['M12 3.5 21 20H3L12 3.5Z', 'M12 9v5', 'M12 17.2v.3'],
  }
  const d = (paths[kind] || paths.book).map(p => `<path d="${p}"/>`).join('')
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
}

function openConfirmDialog(options = {}) {
  state.confirmDialog = {
    title: String(options.title || '请确认'),
    message: String(options.message || ''),
    kicker: String(options.kicker || ''),
    confirmLabel: String(options.confirmLabel || '确认'),
    cancelLabel: String(options.cancelLabel || '取消'),
    danger: options.danger !== false,
    single: Boolean(options.single),
    busy: false,
    error: '',
    action: typeof options.action === 'function' ? options.action : (typeof options.onConfirm === 'function' ? options.onConfirm : null),
    onClose: typeof options.onClose === 'function' ? options.onClose : null,
    returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    links: Array.isArray(options.links) ? options.links : [],
  }
  renderConfirmDialog()
}

function openNoticeDialog(options = {}) {
  openConfirmDialog({
    title: options.title || '提示',
    message: options.message || '',
    confirmLabel: options.confirmLabel || '知道了',
    single: true,
    danger: false,
    onClose: options.onClose,
  })
}

function renderConfirmDialog() {
  const dialog = state.confirmDialog
  if (!dialog) { confirmRoot.innerHTML = ''; return }
  const kicker = dialog.kicker || (dialog.single ? '提示' : (dialog.danger ? '请确认' : '确认'))
  confirmRoot.innerHTML = `<div class="cuoti-backdrop cuoti-confirm-backdrop" data-confirm-backdrop>
    <div class="cuoti-modal cuoti-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="cuoti-confirm-title" aria-describedby="cuoti-confirm-message">
      <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">${esc(kicker)}</div><div class="cuoti-modal-title" id="cuoti-confirm-title">${esc(dialog.title)}</div></div><button class="cuoti-close" type="button" data-confirm-cancel aria-label="关闭"${dialog.busy ? ' disabled' : ''}>×</button></div>
      <p class="cuoti-confirm-message" id="cuoti-confirm-message">${esc(dialog.message)}</p>
      ${dialog.links?.length ? `<div class="cuoti-confirm-links"><span>常用模型官网（可去官网获取 API Key）</span><div class="cuoti-provider-link-list">${aiProviderLinkAnchors(dialog.links)}</div></div>` : ''}
      ${dialog.error ? `<div class="cuoti-error cuoti-confirm-error">${esc(dialog.error)}</div>` : ''}
      <div class="cuoti-confirm-actions">${dialog.single ? '' : `<button class="cuoti-btn" type="button" data-confirm-cancel${dialog.busy ? ' disabled' : ''}>${esc(dialog.cancelLabel)}</button>`}<button class="cuoti-btn ${dialog.danger ? 'cuoti-ai-danger-solid' : 'cuoti-primary'}" type="button" data-confirm-ok${dialog.busy ? ' disabled' : ''}>${esc(dialog.busy ? '处理中…' : dialog.confirmLabel)}</button></div>
    </div>
  </div>`
  const focusTarget = confirmRoot.querySelector(dialog.single ? '[data-confirm-ok]' : (dialog.danger ? '.cuoti-confirm-actions [data-confirm-cancel]' : '[data-confirm-ok]'))
  focusTarget?.focus({ preventScroll: true })
}

function closeConfirmDialog() {
  const dialog = state.confirmDialog
  if (!dialog || dialog.busy) return
  state.confirmDialog = null
  confirmRoot.innerHTML = ''
  const target = dialog.returnFocus
  if (target && target.isConnected) target.focus?.({ preventScroll: true })
  if (typeof dialog.onClose === 'function') dialog.onClose()
}

async function confirmDialogYes() {
  const dialog = state.confirmDialog
  if (!dialog || dialog.busy) return
  if (typeof dialog.action !== 'function') { closeConfirmDialog(); return }
  dialog.busy = true
  dialog.error = ''
  renderConfirmDialog()
  try {
    await dialog.action()
    if (state.confirmDialog === dialog) {
      state.confirmDialog = null
      confirmRoot.innerHTML = ''
      const target = dialog.returnFocus
      if (target && target.isConnected) target.focus?.({ preventScroll: true })
      if (typeof dialog.onClose === 'function') dialog.onClose()
    }
  } catch (error) {
    if (state.confirmDialog === dialog) {
      dialog.busy = false
      dialog.error = error.message || String(error) || '操作失败，请稍后重试'
      renderConfirmDialog()
    }
  }
}

function normalizeAssetPath(value) {
  const out = []
  for (const part of String(value || '').replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

function assetUrl(src, baseDir = '') {
  const value = String(src || '').trim()
  if (!value) return ''
  if (/^(?:https?:)?\/\//i.test(value) || /^data:image\//i.test(value)) return esc(value)
  if (/^\/api\/asset\?/i.test(value)) return value
  const raw = value.startsWith('/') ? value.slice(1) : `${baseDir ? `${baseDir}/` : ''}${value}`
  return `/api/asset?path=${encodeURIComponent(normalizeAssetPath(raw))}`
}

function mediaHtml(images, label = '题图 / 图片', body = '') {
  const extras = (images || []).filter(image => !body.includes(image.name))
  if (!extras.length) return ''
  return `<div class="cuoti-media-block"><div class="cuoti-media-label">${esc(label)} ${extras.length}</div><div class="cuoti-media">${extras.map(image => {
    const url = assetUrl(image.path)
    return `<button class="cuoti-media-item" type="button" data-zoom-src="${url}" data-zoom-alt="${esc(image.name)}"><img src="${url}" alt="${esc(image.name)}" loading="lazy"></button>`
  }).join('')}</div></div>`
}

function normalizeTagList(value) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,，\s]+/)
  const seen = new Set()
  const tags = []
  for (const item of raw) {
    const tag = Array.from(String(item ?? '').trim()).slice(0, 7).join('')
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    tags.push(tag)
    if (tags.length >= 20) break
  }
  return tags
}

function inline(text, baseDir = '') {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
      const url = assetUrl(src, baseDir)
      return `<img class="cuoti-inline-image" src="${url}" alt="${alt}" loading="lazy" data-zoom-src="${url}" data-zoom-alt="${alt}">`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '<span class="cuoti-link">$1</span>')
}

function markdown(text, baseDir = '') {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  let para = []
  let list = null
  let code = null
  const flushPara = () => {
    if (para.length) { out.push(`<p>${inline(para.join(' '), baseDir)}</p>`); para = [] }
  }
  const flushList = () => {
    if (list) { out.push(`<${list.type}>${list.items.map(item => `<li>${inline(item, baseDir)}</li>`).join('')}</${list.type}>`); list = null }
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (code) {
      if (/^```/.test(line)) { out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); code = null } else code.push(raw)
      continue
    }
    if (/^```/.test(line)) { flushPara(); flushList(); code = []; continue }
    if (!line.trim()) { flushPara(); flushList(); continue }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) { flushPara(); flushList(); const level = heading[1].length; out.push(`<h${level}>${inline(heading[2], baseDir)}</h${level}>`); continue }
    if (/^---+$/.test(line.trim())) { flushPara(); flushList(); out.push('<hr>'); continue }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) { flushPara(); flushList(); out.push(`<blockquote>${inline(quote[1], baseDir)}</blockquote>`); continue }
    const li = /^[-*]\s+(.*)$/.exec(line)
    const oli = /^\d+\.\s+(.*)$/.exec(line)
    if (li || oli) {
      flushPara()
      const type = li ? 'ul' : 'ol'
      if (!list || list.type !== type) { flushList(); list = { type, items: [] } }
      list.items.push((li || oli)[1])
      continue
    }
    flushList()
    para.push(line.trim())
  }
  flushPara(); flushList()
  if (code) out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
  return out.join('')
}

function difficultyKind(value) {
  return value === '易' ? 'easy' : value === '难' ? 'hard' : value === '中' ? 'medium' : ''
}

function nameTone(name) {
  let hash = 0
  for (const char of String(name || '')) hash = (hash * 31 + char.codePointAt(0)) % 997
  return (hash % 4) + 1
}

function metric(label, value, note, kind) {
  return `<div class="cuoti-stat" data-kind="${esc(kind)}">
    <div class="cuoti-stat-top"><span class="cuoti-stat-icon">${icon(kind)}</span>${esc(label)}</div>
    <div class="cuoti-stat-value">${fmt(value)}</div>
    <div class="cuoti-stat-note">${esc(note)}</div>
  </div>`
}

function trendHtml(trend) {
  const total = trend.reduce((sum, item) => sum + item.count, 0)
  const max = Math.max(1, ...trend.map(item => item.count))
  const avg = trend.length ? total / trend.length : 0
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>最近 8 周新增错题</h3><span>8 周共 ${total} 道 · 周均 ${avg.toFixed(1)} 道</span></div>
    <div class="cuoti-trend-wrap">
      ${trend.map((item, index) => `<div class="cuoti-trend-col">
        <div class="cuoti-trend-count">${item.count || ''}</div>
        <div class="cuoti-trend-track"><div class="cuoti-trend-bar" ${index === trend.length - 1 ? 'data-current="true"' : ''} style="height:${Math.max(3, item.count / max * 100)}%"></div></div>
        <div class="cuoti-trend-label">${esc(item.label)}</div>
      </div>`).join('')}
    </div>
  </div>`
}

function barsHtml(title, hint, items, color) {
  const max = Math.max(1, ...items.map(item => item.count))
  const total = items.reduce((sum, item) => sum + item.count, 0) || 1
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>${esc(title)}</h3><span>${esc(hint)}</span></div>
    ${items.length === 0 ? '<div class="cuoti-empty-mini">还没有数据</div>' : items.map((item, index) => `<div class="cuoti-rank-row">
      <div class="cuoti-rank">${String(index + 1).padStart(2, '0')}</div>
      <div>
        <div class="cuoti-rank-label"><span title="${esc(item.name)}">${esc(item.name)}</span><span>${item.count} · ${Math.round(item.count / total * 100)}%</span></div>
        <div class="cuoti-rank-track"><div class="cuoti-rank-fill" style="width:${Math.max(3, item.count / max * 100)}%;background:${color}"></div></div>
      </div>
    </div>`).join('')}
  </div>`
}

function cardRow(card, options = {}) {
  const reviewCount = Math.max(0, Number(card.reviewCount) || 0)
  const isSimilar = card.type === 'similar' || card.kind === 'similar'
  const canEditStatus = Boolean(options.showType) && Array.isArray(state.data?.similarQuestions) && state.reviewEdit
  const status = card.status === '已分析' ? '已分析' : '待分析'
  const statusChoices = ['待分析', '已分析']
  const statusTone = status === '已分析' ? 'done' : 'pending'
  const tags = normalizeTagList(card.tags)
  return `<tr data-card="${esc(card.relPath)}">
    <td>${esc(card.date)}</td>${options.showType ? `<td><span class="cuoti-bank-type" data-type="${isSimilar ? 'similar' : 'wrong'}">${isSimilar ? '同类型题' : '错题'}</span></td>` : ''}<td>${esc(isSimilar ? (card.student || '通用') : card.student)}</td><td>${esc(card.topic)}</td><td>${esc(card.point || '—')}</td>
    <td>${esc(card.cause)}</td>${options.showType ? `<td class="cuoti-tags-td">${tags.length ? `<span class="cuoti-row-tags">${tags.map(tag => `<span class="cuoti-tag-chip">${esc(tag)}</span>`).join('')}</span>` : '<span class="cuoti-tags-empty">—</span>'}</td>` : ''}<td><span class="cuoti-pill" data-kind="${difficultyKind(card.difficulty)}">${esc(card.difficulty)}</span></td>
    <td class="cuoti-review-td">${state.reviewEdit ? `<span class="cuoti-review-control">
      <button type="button" class="cuoti-review-step" data-review-step="-1" data-review-path="${esc(card.relPath)}" ${reviewCount <= 0 ? 'disabled' : ''} aria-label="复习次数减一">−</button>
      <span class="cuoti-review-value">${fmt(reviewCount)} 次</span>
      <button type="button" class="cuoti-review-step" data-review-step="1" data-review-path="${esc(card.relPath)}" aria-label="复习次数加一">+</button>
    </span>` : `<span class="cuoti-review-locked">${fmt(reviewCount)} 次</span>`}</td><td class="cuoti-status-td">${canEditStatus ? `<select class="cuoti-status-select" data-card-status="${esc(card.relPath)}" data-status="${esc(status)}" data-status-tone="${statusTone}" aria-label="切换题目状态">${statusChoices.map(item => `<option value="${esc(item)}"${item === status ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select>` : `<span class="cuoti-pill">${esc(status)}</span>`}</td>
  </tr>`
}

function recentHtml(cards, limit, title = '最近错题', options = {}) {
  const list = limit ? cards.slice(0, limit) : cards
  const headActions = options.showType
    ? `<div class="cuoti-bank-head-actions"><button type="button" class="cuoti-review-toggle" data-review-toggle title="同时开启复习次数和状态改动" aria-label="同时开启复习次数和状态改动">${state.reviewEdit ? '锁定' : '开启改动'}</button><span>点一行看题卡</span></div>`
    : '<span>点一行看题卡</span>'
  const dateHeading = options.showType
    ? `<span class="cuoti-sort-head"><span>日期</span><span class="cuoti-bank-sort-buttons" role="group" aria-label="日期排序"><button type="button" class="cuoti-bank-sort-btn" data-bank-sort="asc" data-active="${state.bankSort === 'asc' ? 'true' : 'false'}" title="日期正序（早→晚）" aria-label="日期正序" aria-pressed="${state.bankSort === 'asc' ? 'true' : 'false'}">↑</button><button type="button" class="cuoti-bank-sort-btn" data-bank-sort="desc" data-active="${state.bankSort === 'desc' ? 'true' : 'false'}" title="日期倒序（晚→早）" aria-label="日期倒序" aria-pressed="${state.bankSort === 'desc' ? 'true' : 'false'}">↓</button></span></span>`
    : '日期'
  return `<div class="cuoti-panel">
    <div class="cuoti-panel-head"><h3>${esc(title)}</h3>${headActions}</div>
    ${list.length === 0 ? `<div class="cuoti-empty-mini">${esc(options.empty || '还没有错题卡')}</div>` : `<div class="cuoti-table-wrap"><table class="cuoti-table">
      <thead><tr><th>${dateHeading}</th>${options.showType ? '<th>类型</th>' : ''}<th>学生</th><th>专题</th><th>知识点</th><th>错因</th>${options.showType ? '<th>标签</th>' : ''}<th>难度</th><th class="cuoti-review-head">复习</th><th>状态</th></tr></thead>
      <tbody>${list.map(card => cardRow(card, options)).join('')}</tbody>
    </table></div>`}
  </div>`
}

function overviewHtml(data) {
  const t = data.totals
  return `<div class="cuoti-stats-strip">
      ${metric('学生', t.students, '正在跟踪的学生', 'users')}
      ${metric('错题总数', t.cards, '已归档的错题卡', 'book')}
      ${metric('本周新增', t.thisWeek, '从周一开始统计', 'week')}
      ${metric('待分析', t.unanalyzed, '还没写完解析', 'alert')}
    </div>
    ${trendHtml(data.trend)}
    <div class="cuoti-cols">${barsHtml('专题分布', 'Top 8', data.topics, 'var(--cuoti-accent)')}${barsHtml('错因分布', 'Top 8', data.causes, 'var(--cuoti-muted)')}</div>
    ${recentHtml(data.recent, 5)}`
}

function allCards() {
  const list = []
  for (const student of state.data?.students || []) {
    for (const card of student.cards || []) {
      list.push({
        ...card,
        studentName: student.name,
        grade: card.grade || card.studentGrade || card.meta?.grade || student.grade,
        currentGrade: student.grade,
      })
    }
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.studentName.localeCompare(b.studentName, 'zh-CN') || a.topic.localeCompare(b.topic, 'zh-CN'))
}

function bankCards() {
  const wrong = allCards().map(card => ({ ...card, type: 'wrong', kind: 'wrong' }))
  const similars = Array.isArray(state.data?.similarQuestions)
    ? state.data.similarQuestions.map(card => ({
      ...card,
      type: 'similar',
      kind: 'similar',
      studentName: card.student || '通用',
      grade: card.grade || card.studentGrade || card.meta?.grade || '',
    }))
    : []
  const direction = state.bankSort === 'asc' ? 1 : -1
  return [...wrong, ...similars].sort((a, b) => (
    String(a.date || '').localeCompare(String(b.date || '')) * direction
    || String(a.studentName || '').localeCompare(String(b.studentName || ''), 'zh-CN')
    || String(a.topic || '').localeCompare(String(b.topic || ''), 'zh-CN')
  ))
}

function bankSearchText(card) {
  return [
    card.student, card.studentName, card.topic, card.point, card.cause, card.source, card.date, card.status,
    card.question, card.answer, card.analysis, card.similarity,
    card.type === 'similar' ? '同类型题' : '错题',
    ...(card.tags || []),
  ].filter(Boolean).join(' ').toLowerCase()
}

function cardNavMatches(card, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [card.studentName, card.topic, card.point, card.cause, card.date, card.status, card.source, ...(card.tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(q)
}

function cardNavList() {
  const all = state.cardList?.length ? state.cardList : allCards()
  const q = state.cardNavQuery.trim().toLowerCase()
  if (!q) return all
  return all.filter(card => cardNavMatches(card, q))
}

function cardNavHtml(path) {
  const list = cardNavList()
  const index = list.findIndex(card => card.relPath === path)
  const groups = []
  for (const card of list) {
    let group = groups.at(-1)
    if (!group || group.date !== card.date) {
      group = { date: card.date, cards: [] }
      groups.push(group)
    }
    group.cards.push(card)
  }
  return `<aside class="cuoti-card-nav" aria-label="题卡导航">
    <div class="cuoti-card-nav-head">
      <div class="cuoti-card-nav-title">题卡导航 <span>${list.length} 道</span></div>
      <div class="cuoti-card-nav-search">
        <input id="card-nav-search" type="search" value="${esc(state.cardNavQuery)}" placeholder="搜索学生 / 专题 / 错因" aria-label="搜索题卡导航">
      </div>
      <div class="cuoti-card-nav-actions">
        <button class="cuoti-btn cuoti-card-step" type="button" data-card-prev ${index <= 0 ? 'disabled' : ''}>← 上一张</button>
        <span class="cuoti-card-nav-page">${index >= 0 ? `${index + 1} / ${list.length}` : `— / ${list.length}`}</span>
        <button class="cuoti-btn cuoti-card-step" type="button" data-card-next ${index < 0 || index === list.length - 1 ? 'disabled' : ''}>下一张 →</button>
      </div>
      <div class="cuoti-card-nav-hint">键盘 ← → 切换</div>
    </div>
    <div class="cuoti-card-nav-list" id="card-nav-list">
      ${list.length === 0 ? '<div class="cuoti-card-nav-empty">没有匹配的题卡</div>' : groups.map(group => `<div class="cuoti-card-nav-group">
        <div class="cuoti-card-nav-date">${esc(group.date.slice(5))}</div>
        ${group.cards.map(card => `<button class="cuoti-card-nav-item" type="button" data-card-nav-item="${esc(card.relPath)}" data-active="${card.relPath === path ? 'true' : 'false'}" title="${esc(card.studentName)} · ${esc(card.topic)}">
          <span class="cuoti-card-nav-item-name">${esc(card.studentName)} · ${esc(card.topic)}</span>
          <span class="cuoti-card-nav-item-meta">${esc(card.point || card.cause || '')}</span>
        </button>`).join('')}
      </div>`).join('')}
    </div>
  </aside>`
}

function gradeGroup(grade) {
  const first = String(grade || '').charAt(0)
  return { 七: '七年级', 八: '八年级', 九: '九年级' }[first] || '其他'
}

function studentFilters() {
  const counts = new Map()
  for (const student of state.data.students) {
    const grade = gradeGroup(student.grade)
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  const order = ['七年级', '八年级', '九年级', '其他']
  return [
    { id: 'all', label: '全部', count: state.data.students.length },
    ...[...counts.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([grade, count]) => ({ id: `grade:${grade}`, label: grade, count })),
  ]
}

function studentGroupFilters() {
  const students = state.data?.students || []
  const groups = new Map()
  let ungrouped = 0
  for (const student of students) {
    const group = String(student.group || '').trim()
    if (!group) {
      ungrouped += 1
      continue
    }
    groups.set(group, (groups.get(group) || 0) + 1)
  }
  const namedGroups = [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'))
    .map(([group, count]) => ({ id: group, label: group, count }))
  return [
    { id: 'all', label: '全部分组', count: students.length },
    ...namedGroups,
    ...(ungrouped ? [{ id: '__none__', label: '未分组', count: ungrouped }] : []),
  ]
}

function visibleStudents() {
  let list = state.data.students.slice()
  const groupOptions = studentGroupFilters()
  if (state.studentGroupFilter !== 'all' && !groupOptions.some(item => item.id === state.studentGroupFilter)) {
    state.studentGroupFilter = 'all'
  }
  if (state.studentFilter.startsWith('grade:')) {
    const grade = state.studentFilter.slice('grade:'.length)
    list = list.filter(student => gradeGroup(student.grade) === grade)
  }
  if (state.studentGroupFilter === '__none__') {
    list = list.filter(student => !String(student.group || '').trim())
  } else if (state.studentGroupFilter !== 'all') {
    list = list.filter(student => String(student.group || '').trim() === state.studentGroupFilter)
  }
  list.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name, 'zh-CN'))
  return list
}

function searchMatches(query) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const matches = []
  for (const student of state.data.students) {
    const studentText = [student.name, student.grade, student.group].join(' ').toLowerCase()
    for (const card of student.cards || []) {
      const cardText = [student.name, student.grade, card.grade, student.group, card.date, card.topic, card.point, card.cause, card.source, card.difficulty, card.status, ...(card.tags || [])].join(' ').toLowerCase()
      if (studentText.includes(q) || cardText.includes(q)) matches.push({ student, card })
    }
  }
  matches.sort((a, b) => b.card.date.localeCompare(a.card.date))
  return matches
}

function studentIndexItem(student, active) {
  const analyzed = Math.max(0, student.count - student.unanalyzed)
  const progress = student.count ? Math.round(analyzed / student.count * 100) : 100
  return `<button class="cuoti-student-index-item" type="button" data-student-select="${esc(student.name)}" data-active="${active ? 'true' : 'false'}">
    <span class="cuoti-avatar" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</span>
    <span class="cuoti-student-index-main">
      <span class="cuoti-student-index-name">${esc(student.name)}</span>
      <span class="cuoti-student-index-meta">${esc([student.grade, student.group].filter(Boolean).join(' · ') || '未分组')}</span>
      <span class="cuoti-student-index-progress"><i style="width:${progress}%${student.unanalyzed ? ';background:var(--cuoti-amber)' : ''}"></i></span>
    </span>
    <span class="cuoti-student-index-count"><b>${fmt(student.count)}</b><small>道</small></span>
  </button>`
}

function pageCount(total, size) {
  return Math.max(1, Math.ceil(total / size))
}

function clampPage(page, total, size) {
  return Math.min(Math.max(1, page), pageCount(total, size))
}

function pagerHtml(kind, page, pages, size, sizes, unit) {
  const controls = pages > 1
    ? `<div class="cuoti-pagination">
        <button class="cuoti-page-btn" type="button" data-${kind}-page="prev" ${page <= 1 ? 'disabled' : ''}>← 上一页</button>
        <span class="cuoti-page-current">第 ${page} / ${pages} 页</span>
        <button class="cuoti-page-btn" type="button" data-${kind}-page="next" ${page >= pages ? 'disabled' : ''}>下一页 →</button>
      </div>`
    : ''
  return `<div class="cuoti-pager-row">
    <label class="cuoti-page-size">每页
      <select data-page-size="${kind}" aria-label="每页数量">
        ${sizes.map(value => `<option value="${value}"${value === size ? ' selected' : ''}>${value}</option>`).join('')}
      </select> ${unit}
    </label>
    ${controls}
  </div>`
}

function pageSearchFieldHtml(placeholder) {
  return `<div class="cuoti-search"><input id="page-search" type="search" value="${esc(state.query)}" placeholder="${esc(placeholder)}" aria-label="检索"><button type="button" data-clear-search ${state.query ? '' : 'hidden'}>清空</button></div>`
}

function studentIndexToolbarExtraHtml(searchMode, list, matchCount, visibleCount) {
  if (searchMode) return `<div class="cuoti-student-search-mode"><b>搜索结果</b><span>${matchCount} 道</span></div>`
  const filters = studentFilters()
  const groupFilters = studentGroupFilters()
  const showGroupFilter = groupFilters.some(item => item.id !== 'all' && item.id !== '__none__')
  return `<div class="cuoti-student-filter-label"><span>年级</span><span>${list.length} / ${visibleCount} 人</span></div>
    <div class="cuoti-filter-chips cuoti-student-grade-grid">${filters.map(item => `<button class="cuoti-filter" type="button" data-student-filter="${item.id}" data-active="${state.studentFilter === item.id ? 'true' : 'false'}">${esc(item.label)} <b>${item.count}</b></button>`).join('')}</div>
    ${showGroupFilter ? `<label class="cuoti-student-group-filter"><span>分组</span><select data-student-group-filter aria-label="按分组筛选学生">${groupFilters.map(item => `<option value="${esc(item.id)}"${state.studentGroupFilter === item.id ? ' selected' : ''}>${esc(item.label)}（${item.count}）</option>`).join('')}</select></label>` : ''}`
}

function studentIndexBodyHtml(list, active, searchMode, matchCount, page, pages) {
  return `${searchMode ? `<div class="cuoti-student-index-count">${matchCount} 道匹配</div>` : ''}
    <div class="cuoti-student-index-list">
      ${list.length === 0 ? `<div class="cuoti-empty-mini">${state.data?.students?.length ? '没有匹配的学生' : '还没有学生，可以用上方“+ 新学生”添加。'}</div>` : list.map(student => studentIndexItem(student, !searchMode && student.name === active)).join('')}
    </div>
    ${pagerHtml('student', page, pages, state.studentPageSize, STUDENT_PAGE_SIZES, '人')}`
}

function studentIndexHtml(list, active, searchMode, matchCount, page, pages, visibleCount) {
  return `<aside class="cuoti-student-index">
    <div class="cuoti-student-index-toolbar">
      <div class="cuoti-student-index-top">
        <div class="cuoti-student-list-search">${pageSearchFieldHtml('搜索姓名 / 分组 / 专题…')}</div>
        <button class="cuoti-btn cuoti-student-add" type="button" data-new-student>+ 新学生</button>
      </div>
      <div id="student-index-toolbar-extra" class="cuoti-student-index-toolbar-extra">${studentIndexToolbarExtraHtml(searchMode, list, matchCount, visibleCount)}</div>
    </div>
    <div id="student-index-body">${studentIndexBodyHtml(list, active, searchMode, matchCount, page, pages)}</div>
  </aside>`
}

function studentRecordHtml(card) {
  return `<button class="cuoti-student-record" type="button" data-card="${esc(card.relPath)}">
    <span class="cuoti-record-date">${esc(card.date.slice(5))}</span>
    <span class="cuoti-record-main"><b>${esc(card.topic)}</b><small>${esc(card.point || '未标知识点')}</small></span>
    <span class="cuoti-record-cause">${esc(card.cause)}</span>
    <span class="cuoti-record-review">复习 ${fmt(card.reviewCount || 0)}</span>
    <span class="cuoti-record-diff"><span class="cuoti-pill" data-kind="${difficultyKind(card.difficulty)}">${esc(card.difficulty)}</span></span>
  </button>`
}

function countEntries(cards, key) {
  const map = new Map()
  for (const card of cards) {
    const value = card[key] || '未填写'
    map.set(value, (map.get(value) || 0) + 1)
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
}

function analysisBars(entries, total, limit = 6) {
  if (!entries.length) return '<div class="cuoti-empty-mini">暂无数据</div>'
  return entries.slice(0, limit).map(([label, count]) => `<div class="cuoti-analysis-bar">
    <span class="cuoti-analysis-bar-label" title="${esc(label)}">${esc(label)}</span>
    <span class="cuoti-analysis-bar-count">${count}</span>
    <span class="cuoti-analysis-bar-track"><span style="width:${Math.max(4, Math.round(count / Math.max(1, total) * 100))}%"></span></span>
    <span class="cuoti-analysis-bar-pct">${Math.round(count / Math.max(1, total) * 100)}%</span>
  </div>`).join('')
}

function studentAnalysisHtml(student) {
  const cards = student.cards || []
  if (!cards.length) {
    return `<div class="cuoti-profile-analysis"><div class="cuoti-analysis-empty"><b>还没有错题记录</b><span>录入并分析错题后，这里会汇总错因、专题、难度和复习覆盖情况。</span></div></div>`
  }
  const causes = countEntries(cards, 'cause')
  const topics = countEntries(cards, 'topic')
  const difficulties = countEntries(cards, 'difficulty')
  const causesTotal = cards.length
  const reviewed = cards.filter(card => (card.reviewCount || 0) > 0).length
  const reviewedPct = Math.round(reviewed / cards.length * 100)
  const hard = cards.filter(card => card.difficulty === '难').length
  const topCause = causes[0]?.[0] || '未填写'
  const topTopic = topics[0]?.[0] || '未填写'
  const pending = cards.filter(card => card.status === '待分析').length
  const suggestions = []
  if (causes[0]) suggestions.push(`「${topCause}」是当前最主要的错因，占 ${Math.round(causes[0][1] / causesTotal * 100)}%，优先安排同类变式。`)
  if (student.unanalyzed > 0) suggestions.push(`还有 ${student.unanalyzed} 道待分析，建议先补解析再组卷。`)
  if (reviewedPct < 60) suggestions.push(`已复习覆盖 ${reviewedPct}%，可以先用复习次数少的题组一张巩固卷。`)
  if (hard > 0) suggestions.push(`有 ${hard} 道难题，建议单独做提升卷，不要和基础题混在一起。`)
  if (student.reviewTotal === 0) suggestions.push('还没有复习记录，建议从最近两周的错题开始。')
  if (!suggestions.length) suggestions.push('目前错题结构比较均衡，可以按专题做小卷保持节奏。')

  const now = new Date()
  const day = now.getDay() || 7
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  monday.setDate(monday.getDate() - day + 1)
  const weeks = []
  for (let i = 7; i >= 0; i -= 1) {
    const start = new Date(monday)
    start.setDate(start.getDate() - i * 7)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    weeks.push({
      label: `${start.getMonth() + 1}.${start.getDate()}`,
      count: cards.filter(card => {
        const date = new Date(`${card.date}T00:00:00`)
        return date >= start && date < end
      }).length,
    })
  }
  const maxWeek = Math.max(1, ...weeks.map(week => week.count))
  const headline = `${student.name} 目前有 ${cards.length} 道错题，主要集中在「${topTopic}」，最常见错因是「${topCause}」。`

  return `<div class="cuoti-profile-analysis">
    <div class="cuoti-analysis-hero">
      <div><span>STUDENT PROFILE</span><h3>${esc(student.name)} 的画像</h3><p>${esc(headline)}</p></div>
      <div class="cuoti-analysis-hero-score"><b>${reviewedPct}%</b><span>复习覆盖</span></div>
    </div>
    <div class="cuoti-analysis-kpis">
      <div><b>${fmt(cards.length)}</b><span>错题</span></div>
      <div><b>${fmt(student.reviewTotal || 0)}</b><span>累计复习</span></div>
      <div><b>${reviewedPct}%</b><span>已复习覆盖</span></div>
      <div><b>${fmt(pending)}</b><span>待分析</span></div>
    </div>
    <div class="cuoti-analysis-grid">
      <section class="cuoti-analysis-card"><div class="cuoti-analysis-card-head"><h3>错因结构</h3><span>${causes.length} 类</span></div>${analysisBars(causes, causesTotal)}</section>
      <section class="cuoti-analysis-card"><div class="cuoti-analysis-card-head"><h3>专题结构</h3><span>${topics.length} 个</span></div>${analysisBars(topics, cards.length)}</section>
    </div>
    <div class="cuoti-analysis-grid">
      <section class="cuoti-analysis-card"><div class="cuoti-analysis-card-head"><h3>难度分布</h3><span>${cards.length} 道</span></div>${analysisBars(difficulties, cards.length, 4)}</section>
      <section class="cuoti-analysis-card"><div class="cuoti-analysis-card-head"><h3>复习状态</h3><span>${reviewed} / ${cards.length}</span></div>
        <div class="cuoti-analysis-progress"><div style="width:${reviewedPct}%"></div></div>
        <div class="cuoti-analysis-progress-note">${reviewedPct}% 的错题至少复习过一次${student.reviewTotal ? `，累计复习 ${fmt(student.reviewTotal)} 次` : ''}。</div>
        <div class="cuoti-analysis-tags">${causes.slice(0, 3).map(([cause, count]) => `<span>${esc(cause)} ${count}</span>`).join('')}</div>
      </section>
    </div>
    <section class="cuoti-analysis-card cuoti-analysis-trend"><div class="cuoti-analysis-card-head"><h3>最近 8 周错题量</h3><span>按周</span></div>
      <div class="cuoti-analysis-trend-bars">${weeks.map(week => `<div class="cuoti-analysis-trend-item"><span class="cuoti-analysis-trend-value">${week.count || ''}</span><span class="cuoti-analysis-trend-bar"><i style="height:${Math.max(4, Math.round(week.count / maxWeek * 100))}%"></i></span><small>${week.label}</small></div>`).join('')}</div>
    </section>
    <section class="cuoti-analysis-card cuoti-analysis-suggestions"><div class="cuoti-analysis-card-head"><h3>画像建议</h3><span>自动规则</span></div>
      <ul>${suggestions.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
    </section>
  </div>`
}

function studentProfileDefaultTitle(name, confidence, createdAt = new Date()) {
  const date = new Date(createdAt)
  const dateLabel = Number.isNaN(date.getTime())
    ? ''
    : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return [dateLabel, `置信度${reportConfidenceLabel(confidence)}`, String(name || '').trim()].filter(Boolean).join(' · ')
}

function studentAiAnalysisHtml(student) {
  const profileBox = studentProfileHistoryBox(student.name)
  const profileItems = Array.isArray(profileBox.items) ? profileBox.items : []
  ensureStudentProfileAnalyses(student.name)
  const selectedProfile = studentProfileSelectedRecord(student.name, profileItems)
  const unsavedProfile = state.studentProfileSelected?.[student.name] === '__unsaved__'
  const memoryResult = state.studentAiResults?.[student.name] || null
  return `<div class="cuoti-profile-analysis cuoti-ai-analysis">
    ${unsavedProfile && memoryResult ? `<div class="cuoti-ai-unsaved-row"><div><b>${esc(studentProfileDefaultTitle(student.name, memoryResult.confidence))}</b><span>本次分析尚未保存</span></div><button class="cuoti-btn cuoti-ai-summary-view" type="button" data-profile-viewer-preview="${esc(student.name)}">查看</button></div>` : ''}
    ${studentProfileHistoryHtml(student, profileBox, profileItems, selectedProfile)}
  </div>`
}

function studentDetailHtml(student) {
  if (!student) return `<div class="cuoti-empty-mini">${state.data?.students?.length ? '当前筛选没有学生，换个筛选条件试试。' : '还没有学生，点上方“+ 新学生”添加第一个学生。'}</div>`
  const analyzed = Math.max(0, student.count - student.unanalyzed)
  const progress = student.count ? Math.round(analyzed / student.count * 100) : 100
  const records = student.cards || []
  const recordPages = pageCount(records.length, state.studentRecordPageSize)
  state.studentRecordPage = clampPage(state.studentRecordPage, records.length, state.studentRecordPageSize)
  const recordPage = records.slice((state.studentRecordPage - 1) * state.studentRecordPageSize, state.studentRecordPage * state.studentRecordPageSize)
  return `<section class="cuoti-student-detail" id="student-detail">
    <div class="cuoti-profile">
      <div class="cuoti-avatar cuoti-avatar-large" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</div>
      <div class="cuoti-profile-main">
        <h2>${esc(student.name)}</h2>
        <p>当前年级 ${esc(student.grade || '未设置')}${student.group ? ` · ${esc(student.group)}` : ''} · 最近 ${esc(student.lastDate ? student.lastDate.slice(5) : '—')}</p>
        <button class="cuoti-btn cuoti-profile-grade-btn" type="button" data-edit-student-grade="${esc(student.name)}">改当前年级</button>
      </div>
      <div class="cuoti-profile-stats">
        <div><b>${fmt(student.count)}</b><span>错题</span></div>
        <div><b>${fmt(student.unanalyzed)}</b><span>待分析</span></div>
        <div><b>${analyzed}</b><span>已解析</span></div>
        <div><b>${fmt(student.reviewTotal || 0)}</b><span>复习</span></div>
      </div>
    </div>
    <div class="cuoti-profile-progress">
      <div class="cuoti-student-progress-head"><span>解析进度</span><span>${analyzed} / ${student.count}</span></div>
      <div class="cuoti-student-progress-track"><div class="cuoti-student-progress-fill" style="width:${progress}%${student.unanalyzed ? ';background:var(--cuoti-amber)' : ''}"></div></div>
    </div>
    <div class="cuoti-profile-tags">${student.topics.map(topic => `<span class="cuoti-tag">${esc(topic.name)} ${topic.count}</span>`).join('')}${student.unanalyzed ? `<span class="cuoti-tag">待分析 ${student.unanalyzed}</span>` : ''}</div>
    <div class="cuoti-detail-tabs" role="tablist" aria-label="学生详情">
      <button type="button" role="tab" aria-selected="${state.studentTab === 'records' ? 'true' : 'false'}" data-student-tab="records" data-active="${state.studentTab === 'records' ? 'true' : 'false'}">错题记录</button>
      <button type="button" role="tab" aria-selected="${state.studentTab === 'profile' ? 'true' : 'false'}" data-student-tab="profile" data-active="${state.studentTab === 'profile' ? 'true' : 'false'}">画像分析</button>
      <button type="button" role="tab" aria-selected="${state.studentTab === 'ai' ? 'true' : 'false'}" data-student-tab="ai" data-active="${state.studentTab === 'ai' ? 'true' : 'false'}">AI 分析</button>
    </div>
    ${state.studentTab === 'profile' ? studentAnalysisHtml(student) : state.studentTab === 'ai' ? studentAiAnalysisHtml(student) : `<div class="cuoti-record-head"><h3>错题记录</h3><span>共 ${fmt(student.count)} 道</span></div>
    <div class="cuoti-record-list">${records.length ? recordPage.map(studentRecordHtml).join('') : '<div class="cuoti-empty-mini">还没有错题卡</div>'}</div>
    ${records.length ? `<div class="cuoti-record-pager">${pagerHtml('student-record', state.studentRecordPage, recordPages, state.studentRecordPageSize, RECORD_PAGE_SIZES, '道')}</div>` : ''}`}
  </section>`
}

function cardMetaTable(meta) {
  const cell = value => esc(value || '—')
  const cause = [meta.cause, meta.cause_2].filter(Boolean).join(' / ')
  return `<table class="cuoti-card-meta-table">
    <tbody>
      <tr><th>学生</th><td>${cell(meta.student)}</td><th>错题年级</th><td>${cell(meta.grade)}</td></tr>
      <tr><th>专题</th><td>${cell(meta.topic)}</td><th>知识点</th><td>${cell(meta.point)}</td></tr>
      <tr><th>错因</th><td>${cell(cause)}</td><th>难度</th><td>${cell(meta.difficulty)}</td></tr>
      <tr><th>复习</th><td>${fmt(Number(meta.review_count) || 0)} 次</td><th>状态</th><td>${cell(meta.status)}</td></tr>
      <tr><th>日期</th><td>${cell(meta.date)}</td><th>来源</th><td>${cell(meta.source)}</td></tr>
    <tr><th>标签</th><td colspan="3">${normalizeTagList(meta.tags).map(tag => `<span class="cuoti-pill">${esc(tag)}</span>`).join(' ') || '—'}</td></tr>
    </tbody>
  </table>`
}

function refreshStudentDetail() {
  const student = state.data?.students.find(item => item.name === state.selectedStudent)
  const detail = document.getElementById('student-detail')
  if (student && detail) detail.outerHTML = studentDetailHtml(student)
}

function searchPanelHtml(matches, query) {
  return `<section class="cuoti-student-detail cuoti-search-detail" id="student-detail">
    <div class="cuoti-search-summary"><div><h2>搜索结果</h2><p>关键词「${esc(query.trim())}」 · ${matches.length} 道错题</p></div></div>
    ${matches.length === 0 ? '<div class="cuoti-empty-mini">没有匹配的错题，换个学生名、专题或错因试试。</div>' : `<div class="cuoti-search-list">${matches.map(({ student, card }) => `<button class="cuoti-search-row" type="button" data-card="${esc(card.relPath)}">
      <span class="cuoti-avatar" data-tone="${nameTone(student.name)}">${esc(student.name.slice(0, 1))}</span>
      <span class="cuoti-search-main"><span class="cuoti-search-title">${esc(student.name)} · ${esc(card.topic)}${card.point ? ' · ' + esc(card.point) : ''}</span><span class="cuoti-search-meta">${esc(card.date)} · ${esc(card.cause)} · ${esc(card.status)}</span></span>
      <span class="cuoti-pill" data-kind="${difficultyKind(card.difficulty)}">${esc(card.difficulty)}</span>
    </button>`).join('')}</div>`}
  </section>`
}

function studentLayoutData() {
  const size = state.studentPageSize
  const query = state.query.trim()
  if (query) {
    const matches = searchMatches(query)
    const names = new Set(matches.map(item => item.student.name))
    const list = state.data.students.filter(student => names.has(student.name))
    const pages = pageCount(list.length, size)
    state.studentPage = clampPage(state.studentPage, list.length, size)
    const pageList = list.slice((state.studentPage - 1) * size, state.studentPage * size)
    return { pageList, active: '', searchMode: true, matchCount: matches.length, pages, visibleCount: list.length, detailHtml: searchPanelHtml(matches, query) }
  }
  const list = visibleStudents()
  const pages = pageCount(list.length, size)
  state.studentPage = clampPage(state.studentPage, list.length, size)
  const pageList = list.slice((state.studentPage - 1) * size, state.studentPage * size)
  if (!pageList.some(student => student.name === state.selectedStudent)) state.selectedStudent = pageList[0]?.name || ''
  const selected = pageList.find(student => student.name === state.selectedStudent) || pageList[0] || null
  return { pageList, active: selected?.name || '', searchMode: false, matchCount: 0, pages, visibleCount: list.length, detailHtml: studentDetailHtml(selected) }
}

function studentLayoutHtml() {
  const data = studentLayoutData()
  return studentIndexHtml(data.pageList, data.active, data.searchMode, data.matchCount, state.studentPage, data.pages, data.visibleCount) + data.detailHtml
}

function refreshStudentSearchResults() {
  const data = studentLayoutData()
  const toolbarExtra = document.getElementById('student-index-toolbar-extra')
  if (toolbarExtra) toolbarExtra.innerHTML = studentIndexToolbarExtraHtml(data.searchMode, data.pageList, data.matchCount, data.visibleCount)
  const body = document.getElementById('student-index-body')
  if (body) body.innerHTML = studentIndexBodyHtml(data.pageList, data.active, data.searchMode, data.matchCount, state.studentPage, data.pages)
  const detail = document.getElementById('student-detail')
  if (detail) detail.outerHTML = data.detailHtml
}

function studentsHtml() {
  return `<div class="cuoti-student-layout" id="student-layout">${studentLayoutHtml()}</div>`
}

function errorFilters() {
  const cards = bankCards()
  const counts = new Map()
  for (const card of cards) {
    const grade = gradeGroup(card.grade || card.studentGrade)
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  const order = ['七年级', '八年级', '九年级', '其他']
  return [
    { id: 'all', label: '全部', count: cards.length },
    ...[...counts.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([grade, count]) => ({ id: `grade:${grade}`, label: grade, count })),
  ]
}

function errorCards() {
  const all = bankCards()
  normalizeBankFilters(all)
  const q = state.query.trim().toLowerCase()
  let list = all
  if (state.errorFilter.startsWith('grade:')) {
    const grade = state.errorFilter.slice('grade:'.length)
    list = list.filter(card => gradeGroup(card.grade || card.studentGrade) === grade)
  }
  if (state.errorTag !== 'all') {
    list = list.filter(card => (card.tags || []).includes(state.errorTag))
  }
  if (state.bankType !== 'all') {
    list = list.filter(card => (card.type === 'similar' ? 'similar' : 'wrong') === state.bankType)
  }
  if (state.bankStatus !== 'all') {
    list = list.filter(card => bankFilterValue(card, 'status') === state.bankStatus)
  }
  if (state.bankTopic !== 'all') {
    list = list.filter(card => bankFilterValue(card, 'topic') === state.bankTopic)
  }
  if (state.bankPoint !== 'all') {
    list = list.filter(card => bankFilterValue(card, 'point') === state.bankPoint)
  }
  if (state.bankCause !== 'all') {
    list = list.filter(card => bankFilterValue(card, 'cause') === state.bankCause)
  }
  if (q) {
    list = list.filter(card => bankSearchText(card).includes(q))
  }
  return list
}

function bankFilterValue(card, field) {
  if (field === 'status') return card.status === '已分析' ? '已分析' : '待分析'
  if (field === 'topic') return String(card.topic || '未分类')
  if (field === 'point') return String(card.point || '未填写')
  if (field === 'cause') return String(card.cause || '未填写')
  return ''
}

function bankFilterOptions(cards, field) {
  if (field === 'status') return ['待分析', '已分析']
  const values = [...new Set(cards.map(card => bankFilterValue(card, field)).filter(Boolean))]
  return values.sort((left, right) => {
    const leftMissing = left.startsWith('未') ? 1 : 0
    const rightMissing = right.startsWith('未') ? 1 : 0
    return leftMissing - rightMissing || left.localeCompare(right, 'zh-CN')
  })
}

function normalizeBankFilters(cards) {
  const checks = [
    ['bankStatus', 'status'],
    ['bankTopic', 'topic'],
    ['bankPoint', 'point'],
    ['bankCause', 'cause'],
  ]
  for (const [stateKey, field] of checks) {
    if (state[stateKey] !== 'all' && !bankFilterOptions(cards, field).includes(state[stateKey])) state[stateKey] = 'all'
  }
  if (state.bankType !== 'all' && !['wrong', 'similar'].includes(state.bankType)) state.bankType = 'all'
  if (state.errorTag !== 'all' && !errorTagOptions(cards).includes(state.errorTag)) state.errorTag = 'all'
}

function hasActiveBankFilters() {
  return Boolean(state.query.trim()) || state.errorFilter !== 'all' || state.bankType !== 'all' || state.bankStatus !== 'all' || state.bankTopic !== 'all' || state.bankPoint !== 'all' || state.bankCause !== 'all' || state.errorTag !== 'all'
}

function errorSummaryText(list, all) {
  const reviewTotal = all.reduce((sum, card) => sum + (card.reviewCount || 0), 0)
  const similar = list.filter(card => card.type === 'similar').length
  return `共 ${list.length} 道 · 错题 ${list.length - similar} · 同类型题 ${similar} · 累计复习 ${reviewTotal} 次`
}

function errorPageState() {
  const size = state.errorPageSize
  const all = bankCards()
  const list = errorCards()
  const pages = pageCount(list.length, size)
  state.errorPage = clampPage(state.errorPage, list.length, size)
  return {
    all,
    list,
    pages,
    page: state.errorPage,
    pageList: list.slice((state.errorPage - 1) * size, state.errorPage * size),
  }
}

function bankFilterOptionsHtml(options, current, allLabel) {
  return `<option value="all">${esc(allLabel)}</option>${options.map(item => `<option value="${esc(item)}"${item === current ? ' selected' : ''}>${esc(item)}</option>`).join('')}`
}

function errorsPageHtml() {
  const all = bankCards()
  const filters = errorFilters()
  const statePage = errorPageState()
  const statusOptions = bankFilterOptions(all, 'status')
  const topicOptions = bankFilterOptions(all, 'topic')
  const pointOptions = bankFilterOptions(all, 'point')
  const causeOptions = bankFilterOptions(all, 'cause')
  const emptyText = hasActiveBankFilters() ? '没有符合筛选条件的题目' : '题库还是空的'
  return `<div class="cuoti-errors-page">
    <div class="cuoti-error-toolbar">
      <div class="cuoti-bank-toolbar-main">
        <div class="cuoti-bank-search">${pageSearchFieldHtml('检索题目、学生、专题、错因…')}</div>
        <div class="cuoti-filter-chips">${filters.map(item => `<button class="cuoti-filter" type="button" data-error-filter="${item.id}" data-active="${state.errorFilter === item.id ? 'true' : 'false'}">${esc(item.label)} <b>${item.count}</b></button>`).join('')}</div>
        <span class="cuoti-error-count">${errorSummaryText(statePage.list, all)}</span>
      </div>
      <div class="cuoti-error-tools"><label class="cuoti-error-tag-filter">类型<select data-bank-type><option value="all">全部类型</option><option value="wrong"${state.bankType === 'wrong' ? ' selected' : ''}>错题</option><option value="similar"${state.bankType === 'similar' ? ' selected' : ''}>同类型题</option></select></label><label class="cuoti-error-tag-filter">状态<select data-bank-status>${bankFilterOptionsHtml(statusOptions, state.bankStatus, '全部状态')}</select></label><label class="cuoti-error-tag-filter">专题<select data-bank-topic>${bankFilterOptionsHtml(topicOptions, state.bankTopic, '全部专题')}</select></label><label class="cuoti-error-tag-filter">知识点<select data-bank-point>${bankFilterOptionsHtml(pointOptions, state.bankPoint, '全部知识点')}</select></label><label class="cuoti-error-tag-filter">错因<select data-bank-cause>${bankFilterOptionsHtml(causeOptions, state.bankCause, '全部错因')}</select></label><label class="cuoti-error-tag-filter">标签<select data-error-tag><option value="all">全部标签</option>${errorTagOptions(all).map(tag => `<option value="${esc(tag)}"${state.errorTag === tag ? ' selected' : ''}>${esc(tag)}</option>`).join('')}</select></label></div>
    </div>
    <div class="cuoti-errors-body" id="errors-content">${recentHtml(statePage.pageList, null, '全部题目', { showType: true, empty: emptyText })}</div>
    <div class="cuoti-errors-pager" id="errors-pager">${pagerHtml('error', statePage.page, statePage.pages, state.errorPageSize, ERROR_PAGE_SIZES, '题')}</div>
  </div>`
}

function renderErrorsResults() {
  const statePage = errorPageState()
  const box = document.getElementById('errors-content')
  if (box) box.innerHTML = recentHtml(statePage.pageList, null, '全部题目', { showType: true, empty: hasActiveBankFilters() ? '没有符合筛选条件的题目' : '题库还是空的' })
  const pager = document.getElementById('errors-pager')
  if (pager) pager.innerHTML = pagerHtml('error', statePage.page, statePage.pages, state.errorPageSize, ERROR_PAGE_SIZES, '题')
  const count = document.querySelector('.cuoti-error-count')
  if (count) count.textContent = errorSummaryText(statePage.list, statePage.all)
}

async function changeReviewCount(path, delta, button) {
  if (!path || !delta || state.reviewPending === path) return
  state.reviewPending = path
  if (button) button.disabled = true
  try {
    const response = await fetch('/api/card/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, delta }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    applyReviewCount(path, body.data?.reviewCount)
  } catch (error) {
    if (button) button.disabled = false
    openNoticeDialog({ title: '复习次数没有更新', message: error.message || String(error) })
  } finally {
    state.reviewPending = ''
  }
}

async function changeCardStatus(select) {
  if (!select) return
  const path = select.dataset.cardStatus || ''
  const next = select.value
  const previous = select.dataset.status || ''
  if (!path || !next || next === previous) return
  if (state.statusPending) { select.value = previous; return }
  state.statusPending = path
  select.disabled = true
  try {
    const response = await fetch('/api/card', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, status: next }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    applyCardStatus(path, next)
    state.statusPending = ''
    render()
  } catch (error) {
    state.statusPending = ''
    if (select.isConnected) {
      select.value = previous
      select.disabled = false
    }
    openNoticeDialog({ title: '题卡状态没有更新', message: error.message || String(error) })
  }
}

function applyCardStatus(path, status) {
  if (!state.data) return
  const update = (card, student = null) => {
    if (!card || card.relPath !== path) return false
    const previous = card.status
    card.status = status
    const isSimilar = card.type === 'similar' || card.kind === 'similar'
    if (student && !isSimilar && previous !== status) {
      const before = previous === '待分析' ? 1 : 0
      const after = status === '待分析' ? 1 : 0
      if (before !== after) {
        student.unanalyzed = Math.max(0, Number(student.unanalyzed || 0) + after - before)
        if (state.data.totals) state.data.totals.unanalyzed = Math.max(0, Number(state.data.totals.unanalyzed || 0) + after - before)
      }
    }
    return true
  }
  for (const student of state.data.students || []) {
    for (const card of student.cards || []) update(card, student)
    for (const card of student.similar || []) update(card)
  }
  for (const card of state.data.similarQuestions || []) update(card)
  for (const card of state.data.recent || []) update(card)
  if (state.currentCard?.relPath === path) state.currentCard.status = status
}

function applyReviewCount(path, count) {
  if (!state.data || count === undefined || count === null) return
  const next = Math.max(0, Number(count) || 0)
  const entries = []
  for (const student of state.data.students || []) {
    for (const card of student.cards || []) {
      if (card.relPath === path) entries.push({ card, student })
    }
    for (const card of student.similar || []) {
      if (card.relPath === path) entries.push({ card, student: null })
    }
  }
  for (const card of state.data.similarQuestions || []) {
    if (card.relPath === path) entries.push({ card, student: null })
  }
  for (const card of state.data.recent || []) {
    if (card.relPath === path) entries.push({ card, student: null })
  }
  if (state.currentCard?.relPath === path) {
    state.currentCard.meta = { ...(state.currentCard.meta || {}), review_count: String(next) }
  }
  if (!entries.length) return
  let delta = 0
  let first = true
  for (const { card, student } of entries) {
    const prev = Math.max(0, Number(card.reviewCount) || 0)
    if (first) { delta = next - prev; first = false }
    card.reviewCount = next
    if (student && typeof student.reviewTotal === 'number') {
      student.reviewTotal = Math.max(0, student.reviewTotal + (next - prev))
    }
  }
  const isWrongCard = (state.data.students || []).some(student => (student.cards || []).some(card => card.relPath === path))
  if (isWrongCard && state.data.totals) {
    state.data.totals.reviewTotal = Math.max(0, (Number(state.data.totals.reviewTotal) || 0) + delta)
  }
  if (state.view === 'recent') renderErrorsResults()
  else render()
}

function composeStudentData() {
  if (state.composeStudent === 'all') return null
  if (!state.composeStudent || !state.data.students.some(student => student.name === state.composeStudent)) {
    state.composeStudent = state.data.students[0]?.name || ''
  }
  return state.data.students.find(student => student.name === state.composeStudent) || null
}

function composeAll(student) {
  const students = student ? [student] : state.data.students
  const wrong = students.flatMap(item => (item.cards || []).map(card => ({
    ...card, kind: 'wrong', type: card.type || 'wrong', composeId: card.relPath,
    studentName: card.student || item.name, studentGrade: card.studentGrade || item.grade,
  })))
  const allSimilar = Array.isArray(state.data.similarQuestions)
    ? state.data.similarQuestions
    : students.flatMap(item => (item.similar || []).map(card => ({ ...card, studentName: card.student || item.name })))
  const similar = allSimilar
    .filter(card => !student || card.student === student.name || (card.relatedWrongIds || []).some(id => (student.cards || []).some(wrongCard => wrongCard.relPath === id)))
    .map(card => ({
      ...card,
      kind: 'similar',
      type: 'similar',
      composeId: card.id || card.relPath || card.name,
      date: card.date || card.meta?.date || '',
      studentName: card.student || (student ? student.name : ''),
      studentGrade: card.grade || student?.grade || '',
    }))
  return [...wrong, ...similar]
}

function composeCandidates(student) {
  return composeAll(student).filter(card =>
    (state.composeKind === 'all' || card.kind === state.composeKind) &&
    (state.composeTopic === 'all' || card.topic === state.composeTopic) &&
    (state.composeCause === 'all' || card.cause === state.composeCause) &&
    (state.composeTag === 'all' || (card.tags || []).includes(state.composeTag)) &&
    (state.composeStatus === 'all' || card.status === state.composeStatus))
}

function composeOptions(cards, key) {
  return [...new Set(cards.map(card => card[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

function composeTagOptions(cards) {
  return [...new Set(cards.flatMap(card => Array.isArray(card.tags) ? card.tags : []).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

function errorTagOptions(cards) {
  return [...new Set(cards.flatMap(card => Array.isArray(card.tags) ? card.tags : []).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

function paperSections(body) {
  const map = {}
  let current = 'intro'
  for (const line of String(body || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) { current = heading[1].trim(); continue }
    if (!map[current]) map[current] = []
    map[current].push(line)
  }
  return map
}

function paperSectionText(body, name) {
  return (paperSections(body)[name] || []).join('\n').trim()
}

function paperQuestionBody(body) {
  let question = paperSectionText(body, '原题')
  if (!question) question = String(body || '').split(/^##\s+/m)[0] || ''
  return question.split('\n').filter(line => !/^\*\*(我的答案|正确答案)[：:]/.test(line.trim())).join('\n').trim()
}

function paperAnswerBody(body, mode) {
  if (mode === 'none') return ''
  if (mode === 'hints') return [paperSectionText(body, '易错点'), paperSectionText(body, '总结')].filter(Boolean).join('\n\n')
  return [paperSectionText(body, '解题过程'), paperSectionText(body, '易错点'), paperSectionText(body, '总结')].filter(Boolean).join('\n\n')
}

function defaultPaperName(count) {
  return `${new Date().toLocaleDateString('sv-SE')} · ${count} 题`
}

function syncDefaultPaperTitle() {
  if (state.composeTitleCustom) return
  state.composeTitle = defaultPaperName(state.composeSelected.length)
  const input = document.querySelector('[data-compose-title]')
  if (input) input.value = state.composeTitle
}

function paperEmptyHtml() {
  return `<div class="cuoti-compose-empty"><b>开始选题</b><span>在右侧勾选题目，试卷会实时生成预览。</span></div>`
}

function paperSheetHtml(paper, answerMode = 'end', options = {}) {
  const answers = answerMode !== 'none'
  const cross = paper.scope === 'all'
  const editable = options.editable !== false
  return `<article class="cuoti-paper-sheet">
    <header class="cuoti-paper-head">
      <div class="cuoti-paper-kicker">初中数学 · MISTAKE REVIEW PAPER</div>
      <h1>错题重组卷</h1>
      <div class="cuoti-paper-name">${esc(paper.title || state.composeTitle)}</div>
      <div class="cuoti-paper-meta">题数：${paper.items.length}　·　生成：${esc(paper.generatedAt)}</div>
      <div class="cuoti-paper-studentline">姓名：${cross ? '________________' : esc(paper.studentName)}　　日期：________________　　得分：________</div>
      <p class="cuoti-paper-instruction">先独立重做，不看答案；做完在每题下方记录对错和错因。</p>
    </header>
    ${paper.items.map((item, index) => `<section class="cuoti-paper-question">
      <div class="cuoti-paper-qtitle"><span>第 ${index + 1} 题</span><small>${cross && item.meta.student ? `${esc(item.meta.student)} · ` : ''}${esc(item.meta.topic || '')}${item.meta.point ? ' · ' + esc(item.meta.point) : ''}　${esc(item.meta.difficulty || '')}</small>${editable ? `<span class="cuoti-paper-q-actions"><button type="button" data-compose-move="up" data-compose-id="${esc(item.composeId)}" ${index === 0 ? 'disabled' : ''} aria-label="上移">↑</button><button type="button" data-compose-move="down" data-compose-id="${esc(item.composeId)}" ${index === paper.items.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button><button type="button" data-compose-remove="${esc(item.composeId)}" aria-label="移除">×</button></span>` : ''}</div>
      <div class="cuoti-md">${markdown(paperQuestionBody(item.body), item.dir)}</div>
      <div class="cuoti-paper-redo"><span>重做区</span></div>
      <div class="cuoti-paper-result">重做结果：□ 对　□ 错　　错因：________________</div>
      <div class="cuoti-paper-source">来源：${esc([item.meta.date, item.meta.student, item.meta.topic].filter(Boolean).join(' · '))}</div>
    </section>`).join('')}
    ${answers ? `<section class="cuoti-paper-answers"><h2>答案与提示</h2>${paper.items.map((item, index) => `<div class="cuoti-paper-answer"><h3>第 ${index + 1} 题</h3><div class="cuoti-md">${markdown(paperAnswerBody(item.body, answerMode), item.dir)}</div></div>`).join('')}</section>` : ''}
  </article>`
}

function paperHtml() {
  if (state.paperLoading) return '<div class="cuoti-loading">正在生成试卷…</div>'
  if (!state.paper) return paperEmptyHtml()
  if (state.paper.error) return `<div class="cuoti-error">${esc(state.paper.error)}</div>`
  return `${paperSheetHtml(state.paper, state.composeAnswerMode, { editable: true })}${paperResultHtml()}`
}

function renderComposePaper() {
  const box = document.getElementById('compose-paper')
  if (box) box.innerHTML = paperHtml()
  const selected = state.composeSelected.length
  const count = document.getElementById('compose-selected-count')
  if (count) count.textContent = `已选 ${selected} 道`
  const save = document.querySelector('[data-compose-save]')
  if (save) {
    save.disabled = !state.paper || Boolean(state.paper.error) || Boolean(state.paper.savedPath) || state.paperSaving
    save.textContent = state.paperSaving ? '保存中…' : state.paper?.savedPath ? '已保存' : '保存试卷'
  }
  const exportButton = document.querySelector('[data-compose-export]')
  if (exportButton) {
    exportButton.disabled = !state.paper || Boolean(state.paper.error) || state.paperLoading || state.paperExporting
    exportButton.textContent = state.paperExporting ? '导出中…' : '导出 PDF'
  }
}

let composePreviewTimer = null
let composePreviewRequest = 0

function scheduleComposePreview() {
  clearTimeout(composePreviewTimer)
  composePreviewRequest += 1
  if (!state.composeSelected.length) {
    state.paper = null
    state.paperLoading = false
    state.paperSaveError = ''
    renderComposePaper()
    return
  }
  state.paper = null
  state.paperLoading = true
  state.paperSaveError = ''
  renderComposePaper()
  composePreviewTimer = setTimeout(() => generatePaper(), 260)
}

function updateComposeSelection() {
  document.querySelectorAll('[data-compose-card]').forEach(box => {
    box.checked = state.composeSelected.includes(box.value)
  })
  document.querySelectorAll('[data-compose-order]').forEach(label => {
    const index = state.composeSelected.indexOf(label.dataset.composeOrder)
    label.textContent = index >= 0 ? String(index + 1) : ''
  })
  syncDefaultPaperTitle()
  const basket = document.getElementById('compose-basket')
  if (basket) basket.outerHTML = composeBasketHtml(composeStudentData())
  scheduleComposePreview()
}

function selectedComposeItems(student = composeStudentData()) {
  const byId = new Map(composeAll(student).map(item => [item.composeId, item]))
  return state.composeSelected.map(id => byId.get(id)).filter(Boolean)
}

function composeBasketHtml(student) {
  const items = selectedComposeItems(student)
  return `<div class="cuoti-compose-basket" id="compose-basket">
    <div class="cuoti-compose-basket-head"><b>已选题目</b><span>${items.length ? `${items.length} 道` : '还没有选题'}</span></div>
    ${items.map((item, index) => `<div class="cuoti-compose-basket-row">
      <span class="cuoti-compose-basket-index">${index + 1}</span>
      <span class="cuoti-compose-basket-label">${state.composeStudent === 'all' && item.studentName ? `<span class="cuoti-compose-student">${esc(item.studentName)}</span>` : ''}<span class="cuoti-compose-kind" data-kind="${item.kind}">${item.kind === 'similar' ? '同类型题' : '错题'}</span>${esc(item.topic)}${item.point ? ` · ${esc(item.point)}` : ''}</span>
      <button type="button" data-compose-move="up" data-compose-id="${esc(item.composeId)}" ${index === 0 ? 'disabled' : ''} aria-label="上移">↑</button>
      <button type="button" data-compose-move="down" data-compose-id="${esc(item.composeId)}" ${index === items.length - 1 ? 'disabled' : ''} aria-label="下移">↓</button>
      <button type="button" data-compose-remove="${esc(item.composeId)}" aria-label="移除">×</button>
    </div>`).join('')}
  </div>`
}

function questionSignature(item) {
  const student = item.studentName || item.student || ''
  if (item.kind === 'similar') return `similar:${student}:${String(item.question || '').replace(/\s+/g, '').slice(0, 80)}`
  return `wrong:${student}:${item.topic || ''}|${item.point || ''}|${item.date || ''}`
}

function recommendCompose() {
  const student = state.composeStudent === 'all' ? null : composeStudentData()
  if (state.composeStudent !== 'all' && !student) return
  const candidates = composeCandidates(student)
  const seen = new Set()
  const pool = []
  for (const item of candidates) {
    const signature = questionSignature(item)
    if (seen.has(signature)) continue
    seen.add(signature)
    pool.push(item)
  }
  const sorted = pool.slice().sort((a, b) => (a.reviewCount || 0) - (b.reviewCount || 0) || String(b.date).localeCompare(String(a.date)))
  const buckets = new Map()
  for (const item of sorted) {
    const key = item.cause || '未分类'
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(item)
  }
  const picked = []
  const used = new Set()
  for (const bucket of buckets.values()) {
    const first = bucket.find(item => !used.has(item.composeId))
    if (first) { picked.push(first); used.add(first.composeId) }
  }
  for (const item of sorted) {
    if (picked.length >= 7) break
    if (used.has(item.composeId)) continue
    picked.push(item)
    used.add(item.composeId)
  }
  state.composeSelected = picked.slice(0, 7).map(item => item.composeId)
  state.paper = null
  updateComposeSelection()
}

function paperResultHtml() {
  const paper = state.paper
  if (!paper || !paper.savedPath) return ''
  if (paper.completedAt) return `<div class="cuoti-paper-result-panel"><b>已录入本次结果</b><span>对应错题和同类型题的复习次数已更新。</span></div>`
  return `<div class="cuoti-paper-result-panel">
    <div class="cuoti-result-panel-head"><b>录入本次结果</b><span>提交后会把对应题目的复习次数 +1</span></div>
    ${paper.items.map((item, index) => `<div class="cuoti-result-row"><span>${index + 1}. ${esc(item.meta.topic || '')}${item.meta.point ? ` · ${esc(item.meta.point)}` : ''}</span><label><input type="radio" name="paper-result-${index}" value="correct"> 对</label><label><input type="radio" name="paper-result-${index}" value="wrong"> 错</label></div>`).join('')}
    <div class="cuoti-result-actions"><button type="button" class="cuoti-btn cuoti-primary" data-submit-results ${state.resultSubmitting ? 'disabled' : ''}>${state.resultSubmitting ? '提交中…' : '提交结果'}</button>${state.resultError ? `<span class="cuoti-result-error">${esc(state.resultError)}</span>` : ''}</div>
  </div>`
}

function localDateKey(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('sv-SE')
}

function historyDateInRange(value, from, to) {
  if (!from && !to) return true
  if (!value) return false
  if (from && value < from) return false
  if (to && value > to) return false
  return true
}

function paperHistoryDate(paper) {
  return localDateKey(paper?.date) || localDateKey(paper?.createdAt)
}

function reportHistoryDate(report) {
  return localDateKey(report?.createdAt) || localDateKey(report?.updatedAt)
}

function paperHistorySearchText(paper) {
  const items = Array.isArray(paper?.items) ? paper.items : []
  return [
    paper?.title, paper?.student, paper?.scope === 'all' ? '跨学生' : '', paper?.date,
    paper?.completedAt ? '已录入' : '未录入', paper?.answerMode,
    ...items.flatMap(item => [
      item?.label, item?.topic, item?.point, item?.student, item?.file, item?.question, item?.answer,
      item?.kind === 'similar' ? '同类型题' : '错题',
    ]),
  ].filter(Boolean).join(' ').toLowerCase()
}

function reportHistorySearchText(report) {
  const data = report?.data || {}
  const period = report?.period || {}
  const listText = value => Array.isArray(value) ? value.map(item => typeof item === 'object' ? [item?.title, item?.label, item?.detail, item?.value].filter(Boolean).join(' ') : item).join(' ') : ''
  return [
    report?.title, report?.student, data?.title, data?.summary, data?.confidence, period.start, period.end,
    report?.range, report?.count ? `${report.count} 道错题` : '',
    listText(data?.metrics), listText(data?.findings), listText(data?.suggestions), listText(data?.next_steps), listText(data?.unclear),
  ].filter(Boolean).join(' ').toLowerCase()
}

function filteredPaperHistory() {
  const q = state.paperHistoryQuery.trim().toLowerCase()
  return (state.paperHistory || []).filter(paper => {
    if (q && !paperHistorySearchText(paper).includes(q)) return false
    return historyDateInRange(paperHistoryDate(paper), state.paperHistoryDateFrom, state.paperHistoryDateTo)
  })
}

function filteredReportHistory() {
  const q = state.reportHistoryQuery.trim().toLowerCase()
  return (state.savedReports || [])
    .filter(report => {
      if (q && !reportHistorySearchText(report).includes(q)) return false
      return historyDateInRange(reportHistoryDate(report), state.reportHistoryDateFrom, state.reportHistoryDateTo)
    })
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
}

function historyFilterActive(scope) {
  const prefix = scope === 'paper' ? 'paperHistory' : 'reportHistory'
  return Boolean(String(state[`${prefix}Query`] || '').trim() || state[`${prefix}DateFrom`] || state[`${prefix}DateTo`])
}

function historyFiltersHtml(scope, placeholder, shown, total) {
  const prefix = scope === 'paper' ? 'paperHistory' : 'reportHistory'
  return `<div class="cuoti-history-filters">
    <label class="cuoti-history-search">
      <input type="search" data-history-query="${scope}" value="${esc(state[`${prefix}Query`] || '')}" placeholder="${esc(placeholder)}" aria-label="${scope === 'paper' ? '搜索组卷历史' : '搜索报告历史'}">
    </label>
    <div class="cuoti-history-dates">
      <span>生成日期</span>
      <input type="date" data-history-date="${scope}:from" value="${esc(state[`${prefix}DateFrom`] || '')}" aria-label="生成日期开始">
      <span>至</span>
      <input type="date" data-history-date="${scope}:to" value="${esc(state[`${prefix}DateTo`] || '')}" aria-label="生成日期结束">
    </div>
    <button type="button" class="cuoti-btn cuoti-history-clear" data-history-clear="${scope}"${historyFilterActive(scope) ? '' : ' hidden'}>清空筛选</button>
    <span class="cuoti-history-count" id="${scope}-history-count">显示 ${shown} / ${total} 份</span>
  </div>`
}

function paperHistoryListHtml(papers, total) {
  if (!papers.length) return `<div class="cuoti-empty-mini">${total ? '没有符合筛选条件的试卷' : '还没有保存过试卷，去左侧“开始组卷”生成一份吧。'}</div>`
  return `<div class="cuoti-history-list">${papers.map(paper => `<div class="cuoti-history-row">
    <div class="cuoti-history-main"><b>${esc(paper.title || paper.student)}</b><span>${esc(paper.date || '')} · ${paper.items?.length || 0} 道 · ${paper.scope === 'all' ? '跨学生' : esc(paper.student || '')} · ${paper.completedAt ? '已录入' : '未录入'}</span></div>
    <div class="cuoti-history-actions"><button class="cuoti-btn cuoti-history-view-btn" type="button" data-history-view="${esc(paper.path)}">查看</button><button class="cuoti-btn cuoti-history-delete-btn" type="button" data-history-delete="${esc(paper.path)}" ${state.paperDeletePending === paper.path ? 'disabled' : ''}>${state.paperDeletePending === paper.path ? '删除中…' : '删除'}</button></div>
  </div>`).join('')}</div>`
}

function reportHistoryListHtml(reports, total) {
  if (!reports.length) return `<div class="cuoti-empty-mini">${total ? '没有符合筛选条件的报告' : '还没有保存过报告。在“生成报告”里生成后点“保存报告”，这里就会出现报告历史。'}</div>`
  return `<div class="cuoti-report-history-list">${reports.map(item => {
    const period = item.period || {}
    const rangeText = period.start || period.end ? `${period.start || ''}${period.start || period.end ? ' 至 ' : ''}${period.end || ''}` : ''
    const generated = localDateKey(item.createdAt)
    const updated = item.updatedAt ? reportSavedTime(item.updatedAt) : ''
    return `<div class="cuoti-report-history-item">
      <button type="button" class="cuoti-report-history-openview" data-report-load="${esc(item._id)}">
        <span class="cuoti-report-history-main"><span class="cuoti-report-history-student">${esc(item.student || '未指定学生')}</span><b>${esc(item.title || '学习报告')}</b><span class="cuoti-report-history-meta">${esc(rangeText || `${item.count || 0} 道错题`)}${generated ? ` · 生成于 ${esc(generated)}` : ''}${updated ? ` · 更新于 ${esc(updated)}` : ''}</span></span>
        <span class="cuoti-report-history-open">查看 →</span>
      </button>
      <div class="cuoti-report-history-actions">
        <button class="cuoti-btn cuoti-history-edit-btn" type="button" data-report-edit-saved="${esc(item._id)}">修改</button>
        <button class="cuoti-btn cuoti-history-export-btn" type="button" data-report-export-saved="${esc(item._id)}"${state.reportExporting ? ' disabled' : ''}>${state.reportExporting ? '导出中…' : '导出 PDF'}</button>
        <button class="cuoti-btn cuoti-history-delete-btn" type="button" data-report-delete="${esc(item._id)}" ${state.reportDeletePending === item._id ? 'disabled' : ''}>${state.reportDeletePending === item._id ? '删除中…' : '删除'}</button>
      </div>
    </div>`
  }).join('')}</div>`
}

function renderHistoryResults(scope) {
  const isPaper = scope === 'paper'
  const all = (isPaper ? state.paperHistory : state.savedReports) || []
  const list = isPaper ? filteredPaperHistory() : filteredReportHistory()
  const box = document.getElementById(`${scope}-history-list`)
  if (box) box.innerHTML = isPaper ? paperHistoryListHtml(list, all.length) : reportHistoryListHtml(list, all.length)
  const count = document.getElementById(`${scope}-history-count`)
  if (count) count.textContent = `显示 ${list.length} / ${all.length} 份`
  const clear = document.querySelector(`[data-history-clear="${scope}"]`)
  if (clear) clear.hidden = !historyFilterActive(scope)
}

function composeHistoryPageHtml() {
  const papers = state.paperHistory || []
  if (state.paperHistoryLoading) return '<div class="cuoti-compose-history-page"><div class="cuoti-loading">正在读取组卷历史…</div></div>'
  const list = filteredPaperHistory()
  return `<div class="cuoti-compose-history-page">
    <div class="cuoti-history-tip">点“查看”打开试卷；修改、导出 PDF 或记录结果，请在弹窗里点“编辑试卷”。</div>
    ${state.paperHistoryError ? `<div class="cuoti-error cuoti-history-error">${esc(state.paperHistoryError)} <button class="cuoti-btn" type="button" data-history-retry>重试</button></div>` : ''}
    <section class="cuoti-panel cuoti-history-panel">
      <div class="cuoti-history-head"><div><h2>已保存试卷</h2><span>共 ${papers.length} 份</span></div></div>
      ${historyFiltersHtml('paper', '搜索试卷名称、学生、专题、知识点…', list.length, papers.length)}
      <div id="paper-history-list">${paperHistoryListHtml(list, papers.length)}</div>
    </section>
  </div>`
}

async function loadPaperHistory() {
  if (state.paperHistoryLoading) return
  state.paperHistoryLoading = true
  state.paperHistoryError = ''
  if (state.view === 'composeHistory') render()
  try {
    const response = await fetch('/api/papers', { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.paperHistory = body.data.papers || []
  } catch (error) {
    state.paperHistory = []
    state.paperHistoryError = error.message || String(error)
  } finally {
    state.paperHistoryLoading = false
    if (state.view === 'composeHistory') render()
  }
}

async function hydrateHistoryPaper(paper) {
  const items = await Promise.all((paper.items || []).map(async saved => {
    if (saved.kind === 'similar') {
      const dir = String(saved.file || '').split('/').slice(0, -1).join('/')
      const body = `## 原题\n\n${saved.question || saved.label || ''}\n\n${saved.answer ? `## 解题过程\n\n${saved.answer}` : ''}${saved.similarity ? `\n\n## 总结\n\n- 相似点：${saved.similarity}` : ''}`
      return {
        kind: 'similar',
        composeId: saved.id,
        relPath: saved.file,
        dir,
        body,
        meta: {
          student: saved.student || '',
          grade: '',
          date: saved.date,
          topic: saved.topic,
          point: saved.point,
          cause: '',
          difficulty: '',
          status: '候选',
          review_count: 0,
          source: '',
          type: 'similar',
        },
      }
    }
    const response = await fetch(`/api/card?path=${encodeURIComponent(saved.file)}`, { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok || !result.ok) throw new Error(result.error || `HTTP ${response.status}`)
    return { ...result.data, kind: 'wrong', composeId: saved.id }
  }))
  return {
    studentName: paper.student || '跨学生',
    scope: paper.scope === 'all' ? 'all' : 'student',
    title: paper.title || defaultPaperName(items.length),
    items,
    hasSimilar: items.some(item => item.kind === 'similar'),
    generatedAt: new Date(paper.createdAt || Date.now()).toLocaleDateString('zh-CN'),
    savedPath: paper.path,
    completedAt: paper.completedAt || '',
    results: paper.results || [],
  }
}

async function loadHistoryPaper(path) {
  const paper = (state.paperHistory || []).find(item => item.path === path)
  if (!paper) return
  if (state.paperViewer) {
    state.paperViewer = null
    modalRoot.innerHTML = ''
  }
  composePreviewRequest += 1
  clearTimeout(composePreviewTimer)
  state.composeStudent = paper.scope === 'all' ? 'all' : (paper.student || state.composeStudent)
  state.composeAnswerMode = paper.answerMode || 'end'
  state.composeTitle = paper.title || defaultPaperName(paper.items?.length || 0)
  state.composeTitleCustom = Boolean(paper.title)
  state.composeSelected = (paper.items || []).map(item => item.id)
  state.composeTopic = 'all'
  state.composeCause = 'all'
  state.composeTag = 'all'
  state.composeStatus = 'all'
  state.paper = null
  state.view = 'compose'
  state.paperLoading = true
  render()
  try {
    state.paper = await hydrateHistoryPaper(paper)
  } catch (error) {
    state.paper = { error: error.message || String(error), items: [] }
  } finally {
    state.paperLoading = false
    render()
  }
}

async function viewHistoryPaper(path) {
  const paper = (state.paperHistory || []).find(item => item.path === path)
  if (!paper) return
  const viewer = { loading: true, error: '', exporting: false, answerMode: paper.answerMode || 'end', path: paper.path, paper: null }
  state.paperViewer = viewer
  refreshPaperViewerModal()
  try {
    viewer.paper = await hydrateHistoryPaper(paper)
  } catch (error) {
    viewer.error = error.message || String(error)
  } finally {
    viewer.loading = false
    if (state.paperViewer === viewer) refreshPaperViewerModal()
  }
}

function requestDeleteSavedPaper(path) {
  if (!path || state.paperDeletePending) return
  const paper = (state.paperHistory || []).find(item => item.path === path) || (state.paperViewer?.path === path ? state.paperViewer.paper : null)
  const title = paper?.title || '这份试卷'
  openConfirmDialog({
    title: '删除试卷',
    message: `确定删除试卷「${title}」吗？删除后无法恢复。`,
    confirmLabel: '删除试卷',
    onConfirm: () => deleteSavedPaper(path),
  })
}

async function deleteSavedPaper(path) {
  if (!path || state.paperDeletePending) return
  state.paperDeletePending = path
  render()
  refreshPaperViewerModal()
  try {
    const response = await fetch(`/api/paper?path=${encodeURIComponent(path)}`, { method: 'DELETE' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.paperHistory = (state.paperHistory || []).filter(item => item.path !== path)
    state.paperHistoryError = ''
    if (state.paperViewer?.path === path) {
      state.paperViewer = null
      modalRoot.innerHTML = ''
    }
    if (state.paper?.savedPath === path) state.paper = null
  } catch (error) {
    if (state.paperViewer) state.paperViewer.error = error.message || String(error)
    else state.paperHistoryError = error.message || String(error)
  } finally {
    state.paperDeletePending = ''
    render()
    refreshPaperViewerModal()
  }
}

function paperViewerModalHtml() {
  const viewer = state.paperViewer
  if (!viewer) return ''
  const close = '<button class="cuoti-close" type="button" data-close-paper-viewer aria-label="关闭">×</button>'
  const wrap = (subtitle, body) => `<div class="cuoti-backdrop"><section class="cuoti-modal cuoti-paper-viewer-modal" role="dialog" aria-modal="true" aria-label="查看试卷">
    <header class="cuoti-modal-viewer-head"><div><div class="cuoti-modal-kicker">SAVED PAPER</div><div class="cuoti-modal-title">查看试卷</div><div class="cuoti-modal-sub">${esc(subtitle)}</div></div>${close}</header>
    ${body}
  </section></div>`
  if (viewer.loading) return wrap('正在读取试卷…', '<div class="cuoti-paper-viewer-body"><div class="cuoti-loading">正在读取试卷…</div></div>')
  const paper = viewer.paper
  if (!paper) return wrap('读取失败', `<div class="cuoti-paper-viewer-body"><div class="cuoti-error">${esc(viewer.error || '试卷读取失败')}</div></div>`)
  const answerLabel = { end: '答案放最后', hints: '只给提示', none: '不带答案' }[viewer.answerMode] || '答案放最后'
  return wrap(`${paper.title || '错题重组卷'} · ${paper.items.length} 道题`, `<div class="cuoti-paper-viewer-body">
    <div class="cuoti-paper-viewer-bar">
      <div class="cuoti-paper-viewer-meta"><span class="cuoti-paper-view-state">${paper.completedAt ? '已录入结果' : '未录入结果'}</span><span>${esc(answerLabel)} · 生成于 ${esc(paper.generatedAt)}</span></div>
      <div class="cuoti-paper-view-actions">
        <button class="cuoti-btn" type="button" data-history-load="${esc(viewer.path || '')}">编辑试卷</button>
        <button class="cuoti-btn cuoti-primary" type="button" data-paper-view-export ${viewer.exporting ? 'disabled' : ''}>${viewer.exporting ? '导出中…' : '导出 PDF'}</button>
        <button class="cuoti-btn cuoti-history-delete-btn" type="button" data-paper-delete="${esc(viewer.path || '')}" ${state.paperDeletePending === viewer.path ? 'disabled' : ''}>${state.paperDeletePending === viewer.path ? '删除中…' : '删除试卷'}</button>
      </div>
    </div>
    ${viewer.error ? `<div class="cuoti-error cuoti-paper-view-error">${esc(viewer.error)}</div>` : ''}
    <div class="cuoti-paper-view-sheet">${paperSheetHtml(paper, viewer.answerMode || 'end', { editable: false })}</div>
  </div>`)
}

function refreshPaperViewerModal() {
  if (state.paperViewer) modalRoot.innerHTML = paperViewerModalHtml()
}

function closePaperViewer() {
  state.paperViewer = null
  modalRoot.innerHTML = ''
}

async function exportPaperViewerPdf() {
  const viewer = state.paperViewer
  if (!viewer?.paper || viewer.exporting) return
  const safeTitle = String(viewer.paper.title || '错题重组卷').replace(/[\\/:*?"<>|]/g, '-')
  const name = `${safeTitle}.pdf`
  let handle = null
  if (!window.CuotiAndroid && typeof window.showSaveFilePicker === 'function') {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'PDF 文件', accept: { 'application/pdf': ['.pdf'] } }],
      })
    } catch (error) {
      if (error?.name === 'AbortError') return
      viewer.error = error.message || String(error)
      refreshPaperViewerModal()
      return
    }
  }
  viewer.exporting = true
  viewer.error = ''
  refreshPaperViewerModal()
  try {
    const html = await paperExportHtml(viewer.paper, viewer.answerMode || 'end')
    const response = await fetch('/api/export/pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html, filename: name }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `HTTP ${response.status}`)
    }
    const blob = await response.blob()
    if (window.CuotiAndroid && typeof window.CuotiAndroid.saveFile === 'function') {
      const base64 = await blobToBase64(blob)
      if (base64.length > 500000 && typeof window.CuotiAndroid.startFile === 'function') {
        window.CuotiAndroid.startFile(name)
        for (let offset = 0; offset < base64.length; offset += 240000) {
          window.CuotiAndroid.appendFile(base64.slice(offset, offset + 240000))
        }
        window.CuotiAndroid.finishFile()
      } else {
        window.CuotiAndroid.saveFile(base64, name)
      }
    } else if (handle) {
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } else {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    }
  } catch (error) {
    viewer.error = error.message || String(error)
  } finally {
    viewer.exporting = false
    refreshPaperViewerModal()
  }
}

async function saveComposePaper() {
  if (!state.paper || state.paperSaving) return
  state.paperSaving = true
  state.paperSaveError = ''
  renderComposePaper()
  try {
    const items = state.paper.items.map(item => ({
      id: item.composeId,
      file: item.relPath,
      kind: item.kind,
      label: `${item.meta?.student ? `${item.meta.student} · ` : ''}${item.meta?.topic || ''}${item.meta?.point ? ` · ${item.meta.point}` : ''} · ${item.meta?.date || ''}`,
      topic: item.meta?.topic || '',
      point: item.meta?.point || '',
      date: item.meta?.date || '',
      student: item.meta?.student || '',
      question: item.kind === 'similar' ? paperQuestionBody(item.body) : '',
      answer: item.kind === 'similar' ? paperAnswerBody(item.body, 'end') : '',
    }))
    const response = await fetch('/api/paper', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: state.paper.scope || 'student',
        student: state.paper.studentName,
        answerMode: state.composeAnswerMode,
        title: state.paper.title || state.composeTitle || defaultPaperName(items.length),
        items,
      }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.paper.savedPath = body.data.path
    state.paper.completedAt = ''
    await loadPaperHistory()
  } catch (error) {
    state.paperSaveError = error.message || String(error)
  } finally {
    state.paperSaving = false
    renderComposePaper()
  }
}

async function paperExportHtml(paper = state.paper, answerMode = state.composeAnswerMode) {
  const article = paperSheetHtml(paper, answerMode, { editable: false })
  const css = await fetch('/styles.css', { cache: 'no-store' }).then(response => response.text())
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <base href="${location.origin}/">
  <title>${esc(paper?.title || state.composeTitle || '错题重组卷')}</title>
  <style>${css}</style>
</head>
<body>${article}</body>
</html>`
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error || new Error('读取 PDF 失败'))
    reader.readAsDataURL(blob)
  })
}

async function exportPaperPdf() {
  if (!state.paper || state.paperExporting) return
  const safeTitle = String(state.paper.title || state.composeTitle || defaultPaperName(state.paper.items.length)).replace(/[\\/:*?"<>|]/g, '-')
  const name = `${safeTitle}.pdf`
  let handle = null
  if (!window.CuotiAndroid && typeof window.showSaveFilePicker === 'function') {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'PDF 文件', accept: { 'application/pdf': ['.pdf'] } }],
      })
    } catch (error) {
      if (error?.name === 'AbortError') return
      state.paperSaveError = error.message || String(error)
      renderComposePaper()
      return
    }
  }
  state.paperExporting = true
  state.paperSaveError = ''
  renderComposePaper()
  try {
    const html = await paperExportHtml()
    const response = await fetch('/api/export/pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html, filename: name }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `HTTP ${response.status}`)
    }
    const blob = await response.blob()
    if (window.CuotiAndroid && typeof window.CuotiAndroid.saveFile === 'function') {
      const base64 = await blobToBase64(blob)
      if (base64.length > 500000 && typeof window.CuotiAndroid.startFile === 'function') {
        window.CuotiAndroid.startFile(name)
        for (let offset = 0; offset < base64.length; offset += 240000) {
          window.CuotiAndroid.appendFile(base64.slice(offset, offset + 240000))
        }
        window.CuotiAndroid.finishFile()
      } else {
        window.CuotiAndroid.saveFile(base64, name)
      }
    } else if (handle) {
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } else {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    }
  } catch (error) {
    state.paperSaveError = error.message || String(error)
  } finally {
    state.paperExporting = false
    renderComposePaper()
  }
}

async function submitPaperResults() {
  const paper = state.paper
  if (!paper?.savedPath || state.resultSubmitting) return
  const results = []
  for (let index = 0; index < paper.items.length; index += 1) {
    const checked = document.querySelector(`input[name="paper-result-${index}"]:checked`)
    if (!checked) {
      state.resultError = '请为每题选择「对」或「错」。'
      renderComposePaper()
      return
    }
    results.push({ id: paper.items[index].composeId, correct: checked.value === 'correct' })
  }
  state.resultSubmitting = true
  state.resultError = ''
  renderComposePaper()
  try {
    const response = await fetch('/api/paper/result', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: paper.savedPath, results }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    paper.completedAt = body.data.completedAt
    paper.results = body.data.results
    await loadDashboard()
    await loadPaperHistory()
  } catch (error) {
    state.resultError = error.message || String(error)
  } finally {
    state.resultSubmitting = false
    renderComposePaper()
  }
}

function composePageHtml() {
  const student = state.composeStudent === 'all' ? null : composeStudentData()
  if (state.composeStudent !== 'all' && !student) return '<div class="cuoti-empty-mini">还没有学生，先建库。</div>'
  if (!state.composeTitleCustom) state.composeTitle = defaultPaperName(state.composeSelected.length)
  const allCards = composeAll(student)
  const candidates = composeCandidates(student)
  const selected = state.composeSelected.length
  return `<div class="cuoti-compose">
    <section class="cuoti-compose-main">
      <div class="cuoti-compose-toolbar">
        <label class="cuoti-compose-name">卷名<input data-compose-title type="text" maxlength="40" value="${esc(state.composeTitle)}" placeholder="日期 · 题数"></label>
        <label>答案<select data-compose-answer-mode><option value="end"${state.composeAnswerMode === 'end' ? ' selected' : ''}>放最后</option><option value="hints"${state.composeAnswerMode === 'hints' ? ' selected' : ''}>只给提示</option><option value="none"${state.composeAnswerMode === 'none' ? ' selected' : ''}>不带答案</option></select></label>
        <button type="button" class="cuoti-btn" data-compose-save ${state.paper && !state.paper.savedPath && !state.paperSaving ? '' : 'disabled'}>${state.paperSaving ? '保存中…' : state.paper?.savedPath ? '已保存' : '保存试卷'}</button>
        <button type="button" class="cuoti-btn" data-compose-export ${state.paper ? '' : 'disabled'}>导出 PDF</button>
      </div>
      ${state.paperSaveError ? `<div class="cuoti-compose-status" data-error="true">${esc(state.paperSaveError)}</div>` : ''}
      <div class="cuoti-compose-paper" id="compose-paper">${paperHtml()}</div>
    </section>
    <aside class="cuoti-compose-config">
      <div class="cuoti-compose-title">筛选题目 <span>${candidates.length} 道 · 换筛选不影响已选</span></div>
      ${composeBasketHtml(student)}
      <div class="cuoti-compose-filters">
        <label>学生<select data-compose-filter="student"><option value="all"${state.composeStudent === 'all' ? ' selected' : ''}>全部学生 · 同类型</option>${state.data.students.map(item => `<option value="${esc(item.name)}"${item.name === student?.name ? ' selected' : ''}>${esc(item.name)} · ${esc(item.grade)}</option>`).join('')}</select></label>
        <label>类型<select data-compose-filter="kind"><option value="all">错题 + 同类型题</option><option value="wrong"${state.composeKind === 'wrong' ? ' selected' : ''}>只看错题</option><option value="similar"${state.composeKind === 'similar' ? ' selected' : ''}>只看同类型题</option></select></label>
        <label>专题<select data-compose-filter="topic"><option value="all">全部专题</option>${composeOptions(composeAll(null), 'topic').map(topic => `<option value="${esc(topic)}"${state.composeTopic === topic ? ' selected' : ''}>${esc(topic)}</option>`).join('')}</select></label>
        <label>错因<select data-compose-filter="cause"><option value="all">全部错因</option>${composeOptions(composeAll(null), 'cause').map(cause => `<option value="${esc(cause)}"${state.composeCause === cause ? ' selected' : ''}>${esc(cause)}</option>`).join('')}</select></label>
        <label>标签<select data-compose-filter="tag"><option value="all">全部标签</option>${composeTagOptions(composeAll(null)).map(tag => `<option value="${esc(tag)}"${state.composeTag === tag ? ' selected' : ''}>${esc(tag)}</option>`).join('')}</select></label>
        <label>状态<select data-compose-filter="status"><option value="all">全部状态</option>${composeOptions(composeAll(null), 'status').map(status => `<option value="${esc(status)}"${state.composeStatus === status ? ' selected' : ''}>${esc(status)}</option>`).join('')}</select></label>
      </div>
      <div class="cuoti-compose-tools"><button type="button" class="cuoti-btn" data-compose-recommend>智能推荐</button><button type="button" class="cuoti-btn" data-compose-select-all>全选</button><button type="button" class="cuoti-btn" data-compose-clear>清空</button><span id="compose-selected-count">已选 ${selected} 道</span></div>
      <div class="cuoti-compose-list">${candidates.length === 0 ? '<div class="cuoti-empty-mini">没有匹配的题目</div>' : candidates.map(card => `<label class="cuoti-compose-item"><input type="checkbox" value="${esc(card.composeId)}" data-compose-card${state.composeSelected.includes(card.composeId) ? ' checked' : ''}><span class="cuoti-compose-order" data-compose-order="${esc(card.composeId)}">${state.composeSelected.indexOf(card.composeId) + 1 || ''}</span><span class="cuoti-compose-date">${esc(String(card.date || '').slice(5))}</span><span class="cuoti-compose-item-main"><b>${state.composeStudent === 'all' && card.studentName ? `<span class="cuoti-compose-student">${esc(card.studentName)}</span>` : ''}<span class="cuoti-compose-kind" data-kind="${card.kind}">${card.kind === 'similar' ? '同类型题' : '错题'}</span>${esc(card.topic)}</b><small>${card.kind === 'similar' ? esc((card.question || card.point || '').slice(0, 40)) : esc(card.point || card.cause)}</small></span><span class="cuoti-compose-count">复习 ${fmt(card.reviewCount || 0)}</span></label>`).join('')}</div>
    </aside>
  </div>`
}

async function generatePaper() {
  // The default title follows the current selection until the user edits it.

  const selected = selectedComposeItems(null)
  if (!selected.length) return
  const request = ++composePreviewRequest
  state.paperLoading = true
  state.paper = null
  renderComposePaper()
  try {
    const items = await Promise.all(selected.map(async item => {
      if (item.kind === 'similar' && item.type !== 'similar') {
        const dir = item.relPath.split('/').slice(0, -1).join('/')
        const body = `## 原题\n\n${item.question}\n\n${item.answer ? `## 解题过程\n\n${item.answer}` : ''}${item.similarity ? `\n\n## 总结\n\n- 相似点：${item.similarity}` : ''}`
        return {
          kind: 'similar',
          composeId: item.composeId,
          relPath: item.relPath,
          dir,
          body,
          meta: {
            student: item.student,
            grade: item.grade,
            date: item.date,
            topic: item.topic,
            point: item.point,
            cause: item.cause,
            difficulty: item.difficulty,
            status: item.status,
            review_count: item.reviewCount,
            source: item.source,
            type: 'similar',
          },
        }
      }
      const response = await fetch(`/api/card?path=${encodeURIComponent(item.relPath)}`, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || `HTTP ${response.status}`)
      return { ...result.data, kind: item.kind === 'similar' ? 'similar' : 'wrong', composeId: item.composeId }
    }))
    if (request !== composePreviewRequest) return
    const students = [...new Set(items.map(item => item.meta?.student).filter(Boolean))]
    state.paper = {
      studentName: students.length > 1 ? '跨学生' : (students[0] || '跨学生'),
      scope: students.length > 1 ? 'all' : 'student',
      title: state.composeTitle || defaultPaperName(items.length),
      items,
      hasSimilar: items.some(item => item.kind === 'similar'),
      generatedAt: new Date().toLocaleDateString('zh-CN'),
    }
  } catch (error) {
    if (request !== composePreviewRequest) return
    state.paper = { error: error.message || String(error), items: [] }
  } finally {
    if (request === composePreviewRequest) {
      state.paperLoading = false
      renderComposePaper()
    }
  }
}

function splitHelpDoc(doc) {
  const intro = []
  const sections = []
  let current = null
  for (const raw of String(doc.content || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(raw)
    if (heading) {
      if (current) sections.push(current)
      current = { id: `help-${doc.id}-${sections.length + 1}`, title: heading[1].trim(), lines: [] }
      continue
    }
    if (current) current.lines.push(raw)
    else if (!/^#\s+/.test(raw)) intro.push(raw)
  }
  if (current) sections.push(current)
  return {
    id: `help-${doc.id}`,
    title: doc.title,
    idBase: doc.id,
    intro: intro.join('\n').trim(),
    sections: sections.map(section => ({ ...section, content: section.lines.join('\n').trim() })),
  }
}

function helpData() {
  const rawDocs = state.help?.docs || []
  const query = state.helpQuery.trim()
  if (!query) return rawDocs.map(splitHelpDoc)
  const info = helpSearchInfo(query)
  return rawDocs.map(splitHelpDoc).map(doc => {
    const introScore = helpScoreText(info, doc.title, doc.intro)
    const sections = doc.sections
      .map((section, order) => ({
        ...section,
        score: helpScoreText(info, section.title, helpPlainText(section.content)),
        order,
      }))
      .filter(section => section.score > 0)
      .sort((left, right) => right.score - left.score || left.order - right.order)
      .map(({ order, ...section }) => section)
    if (!introScore && !sections.length) return null
    return { ...doc, sections, introMatch: introScore > 0, introScore }
  }).filter(Boolean).sort((left, right) => (
    right.introScore + (right.sections[0]?.score || 0)
    - left.introScore - (left.sections[0]?.score || 0)
  ))
}

function helpSectionTitle(title) {
  return String(title || '').replace(/^\d+\.\s*/, '')
}

const HELP_SEARCH_RELATIONS = [
  ['录入', '录题', '添加错题', '新增错题', '拍照录入', '保存错题'],
  ['api key', 'apikey', 'api密钥', '密钥', 'key'],
  ['模型配置', '模型', '大模型', 'api', 'api 地址'],
  ['大纲', '提示词', '模板'],
  ['标准', '分析标准'],
  ['同类型题', '同类题', '相似题', '变式题', '变式'],
  ['同类型题分析', '题目分析', '普通题目分析', '题解', '解题分析'],
  ['题库', '错题本', '题目库'],
  ['组卷', '试卷', '出卷', '打印', 'pdf', '导出'],
  ['备份', '数据', '数据库', '迁移', '换电脑', '隐私'],
  ['刷新', '不更新', '没反应', '卡住'],
  ['常见问题', '报错', '错误', '失败'],
  ['当前年级', '错题年级', '年级'],
  ['手机', '局域网', 'wi-fi', 'wifi'],
  ['帮助', '使用说明'],
  ['分组', '学生分组', '小组', '组别', '分组筛选'],
  ['新增学生', '新学生', '添加学生', '创建学生'],
  ['登录', '密码', '退出', '会话', '重新登录'],
  ['注册', '账号', '账户', '账号 ID', '个人信息', '个人资料', '审批', '管理员'],
  ['验证码', '绑定邮箱', '邮箱绑定', '找回密码', '忘记密码'],
  ['快捷键', '方向键', 'esc', '关闭弹窗', '键盘'],
  ['窄屏', '平板', '响应式', '横屏'],
]
const HELP_SEARCH_STOP_BIGRAMS = new Set(['怎么', '如何', '什么', '怎样', '哪里', '哪个', '是否', '可以', '需要', '为什么', '为什', '么是', '能否', '请问'])
const HELP_SEARCH_STOP_WORDS = new Set(['怎么', '如何', '什么', '怎样', '哪里', '哪个', '是否', '可以', '需要', '为什么', '请问', '能否'])
const HELP_SEARCH_RELATION_MAP = new Map()
for (const group of HELP_SEARCH_RELATIONS) {
  const terms = [...new Set(group.map(helpCompact).filter(Boolean))]
  for (const term of terms) {
    if (!HELP_SEARCH_RELATION_MAP.has(term)) HELP_SEARCH_RELATION_MAP.set(term, new Set())
    for (const item of terms) HELP_SEARCH_RELATION_MAP.get(term).add(item)
  }
}

function helpNormalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
}

function helpCompact(value) {
  return helpNormalize(value).replace(/[\s\u3000\p{P}\p{S}]+/gu, '')
}

function helpPlainText(value) {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function helpSearchInfo(query) {
  const normalized = helpNormalize(query).trim()
  const compact = helpCompact(normalized)
  const chunks = normalized.match(/[\u3400-\u9fff]+|[a-z0-9_]+/g) || []
  const tokens = new Set()
  const related = new Set()
  const bigrams = new Set()
  for (const chunk of chunks) {
    if (!chunk) continue
    if (HELP_SEARCH_STOP_WORDS.has(chunk)) continue
    tokens.add(chunk)
    if (/^[\u3400-\u9fff]{4,}$/.test(chunk)) {
      for (let index = 0; index < chunk.length - 1; index++) {
        const bigram = chunk.slice(index, index + 2)
        if (!HELP_SEARCH_STOP_BIGRAMS.has(bigram)) bigrams.add(bigram)
      }
    }
  }
  for (const token of tokens) {
    for (const item of HELP_SEARCH_RELATION_MAP.get(token) || []) related.add(item)
  }
  for (const bigram of bigrams) {
    for (const item of HELP_SEARCH_RELATION_MAP.get(bigram) || []) related.add(item)
  }
  return { normalized, compact, tokens, related, bigrams }
}

function helpScoreText(info, title, content) {
  const titleCompact = helpCompact(title)
  const contentCompact = helpCompact(content)
  if (!info.compact) return 0
  let score = 0
  let compactHit = false
  let tokenHits = 0
  let relatedHit = false
  let bigramMatches = 0
  if (info.compact.length >= 2) {
    if (titleCompact.includes(info.compact)) { score += 70; compactHit = true }
    if (contentCompact.includes(info.compact)) { score += 32; compactHit = true }
  }
  for (const token of info.tokens) {
    let hit = false
    if (titleCompact.includes(token)) { score += 16; hit = true }
    if (contentCompact.includes(token)) { score += 8; hit = true }
    if (hit) tokenHits++
  }
  for (const term of info.related) {
    if (info.tokens.has(term)) continue
    if (titleCompact.includes(term)) { score += 7; relatedHit = true }
    if (contentCompact.includes(term)) { score += 3; relatedHit = true }
  }
  for (const bigram of info.bigrams) {
    if (titleCompact.includes(bigram)) { score += 2; bigramMatches++ }
    else if (contentCompact.includes(bigram)) { score += 1; bigramMatches++ }
  }
  const tokenCount = info.tokens.size
  const tokenCoverage = tokenCount ? tokenHits / tokenCount : 0
  const bigramCoverage = info.bigrams.size ? bigramMatches / info.bigrams.size : 0
  if (!compactHit && !tokenHits && !relatedHit && !bigramMatches) return 0
  const accepted = compactHit || (tokenCount > 1
    ? tokenCoverage >= 0.6
    : (tokenHits > 0 || relatedHit || bigramCoverage >= 0.5))
  if (!accepted) return 0
  if (info.bigrams.size && bigramMatches) score += Math.round(8 * bigramMatches / info.bigrams.size)
  return score
}

function helpHighlightTerms(info) {
  return [...new Set([info.compact, ...info.tokens, ...info.related, ...info.bigrams].filter(Boolean))]
    .sort((a, b) => b.length - a.length)
}

function helpRegexEscape(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function helpBuildHighlightRegex(info) {
  const terms = helpHighlightTerms(info)
  if (!terms.length) return null
  const patterns = terms.map(term => [...term].map(char => helpRegexEscape(char)).join('\\s*'))
  return new RegExp(`(?:${patterns.join('|')})`, 'gi')
}

function helpHighlightText(text, info) {
  const source = String(text || '')
  const regex = helpBuildHighlightRegex(info)
  if (!regex) return esc(source)
  let out = ''
  let last = 0
  let match
  while ((match = regex.exec(source))) {
    out += esc(source.slice(last, match.index)) + `<mark>${esc(match[0])}</mark>`
    last = match.index + match[0].length
    if (match[0] === '') regex.lastIndex++
  }
  return out + esc(source.slice(last))
}

function helpSnippet(text, info) {
  const plain = helpPlainText(text).replace(/\s+/g, ' ').trim()
  if (!plain) return ''
  const regex = helpBuildHighlightRegex(info)
  const match = regex ? regex.exec(plain) : null
  const index = match ? match.index : 0
  const start = Math.max(0, index - 36)
  const end = Math.min(plain.length, start + 150)
  return `${start > 0 ? '…' : ''}${plain.slice(start, end)}${end < plain.length ? '…' : ''}`
}

function helpSearchItems(docs, query) {
  const info = helpSearchInfo(query)
  const items = []
  for (const doc of docs) {
    if (doc.introMatch && doc.intro) {
      items.push({ target: `${doc.id}-intro`, docTitle: doc.title, title: '文档简介', snippet: helpSnippet(doc.intro, info), score: doc.introScore || 0 })
    }
    for (const section of doc.sections) {
      items.push({
        target: section.id,
        docTitle: doc.title,
        title: helpSectionTitle(section.title),
        snippet: helpSnippet(section.content, info),
        score: section.score || 0,
      })
    }
  }
  items.sort((left, right) => right.score - left.score)
  return items
}

function helpSearchResultsHtml(docs, query) {
  const info = helpSearchInfo(query)
  const items = helpSearchItems(docs, query)
  if (!items.length) return '<div class="cuoti-empty-mini">没有匹配的帮助内容，换个关键词试试。</div>'
  return `<div class="cuoti-help-search-results">${items.map(item => `<button type="button" class="cuoti-help-result" data-help-open="${esc(item.target)}">
    <span class="cuoti-help-result-top"><span>${esc(item.docTitle)}</span><span class="cuoti-help-result-arrow">查看完整章节 →</span></span>
    <span class="cuoti-help-result-title">${esc(item.title)}</span>
    <span class="cuoti-help-result-snippet">${helpHighlightText(item.snippet, info)}</span>
  </button>`).join('')}</div>`
}

function helpTocHtml(docs) {
  const showDocTitles = docs.length > 1
  return docs.map(doc => `<div class="cuoti-help-toc-group">
    ${showDocTitles ? `<div class="cuoti-help-toc-group-label">${esc(doc.title)}</div>` : ''}
    ${doc.sections.map((section, index) => `<button type="button" class="cuoti-help-nav-item cuoti-help-toc-item" data-help-target="${section.id}" data-active="${state.helpActive === section.id ? 'true' : 'false'}"><span class="cuoti-help-toc-num">${String(index + 1).padStart(2, '0')}</span><span class="cuoti-help-toc-text">${esc(helpSectionTitle(section.title))}</span></button>`).join('')}
  </div>`).join('')
}

function syncHelpTocFromScroll() {
  if (state.view !== 'help' || state.helpQuery.trim()) return
  const page = document.querySelector('.cuoti-help-page')
  if (!page) return
  const sections = [...page.querySelectorAll('.cuoti-help-section')]
  if (!sections.length) return
  const pageTop = page.getBoundingClientRect().top
  const searchBar = page.querySelector('.cuoti-help-search-bar')
  const offset = (searchBar?.getBoundingClientRect().height || 0) + 24
  let active = sections[0]
  for (const section of sections) {
    if (section.getBoundingClientRect().top - pageTop <= offset) active = section
    else break
  }
  if (page.scrollTop + page.clientHeight >= page.scrollHeight - 3) active = sections[sections.length - 1]
  if (state.helpActive === active.id) return
  state.helpActive = active.id
  page.querySelectorAll('[data-help-target]').forEach(button => {
    button.dataset.active = button.dataset.helpTarget === state.helpActive ? 'true' : 'false'
  })
  const toc = page.querySelector('.cuoti-help-toc')
  const activeLink = toc?.querySelector(`[data-help-target="${active.id}"]`)
  if (!toc || !activeLink) return
  const linkRect = activeLink.getBoundingClientRect()
  const tocRect = toc.getBoundingClientRect()
  if (getComputedStyle(toc).flexDirection === 'row') {
    if (linkRect.left < tocRect.left + 8) toc.scrollLeft -= tocRect.left + 8 - linkRect.left
    else if (linkRect.right > tocRect.right - 8) toc.scrollLeft += linkRect.right - tocRect.right + 8
  } else {
    if (linkRect.top < tocRect.top + 8) toc.scrollTop -= tocRect.top + 8 - linkRect.top
    else if (linkRect.bottom > tocRect.bottom - 8) toc.scrollTop += linkRect.bottom - tocRect.bottom + 8
  }
}

function scheduleHelpSpy() {
  if (helpSpyFrame) return
  helpSpyFrame = requestAnimationFrame(() => {
    helpSpyFrame = 0
    syncHelpTocFromScroll()
  })
}

function helpDocHtml(doc) {
  return `<section class="cuoti-help-doc" id="${doc.id}">
    ${doc.intro && doc.introMatch !== false ? `<div class="cuoti-help-intro cuoti-md" id="${doc.id}-intro">${markdown(doc.intro)}</div>` : ''}
    ${doc.sections.map(section => `<section class="cuoti-help-section" id="${section.id}"><h2>${esc(helpSectionTitle(section.title))}</h2><div class="cuoti-md">${markdown(section.content)}</div></section>`).join('')}
  </section>`
}

function helpHtml() {
  if (state.helpLoading) return '<div class="cuoti-loading">正在读取帮助文档…</div>'
  if (state.help?.error) return `<div class="cuoti-error">${esc(state.help.error)}</div>`
  const adminHelp = isSuperAdmin()
  const docs = helpData()
  const hasQuery = Boolean(state.helpQuery.trim())
  const sectionCount = docs.reduce((count, doc) => count + doc.sections.length, 0)
  const searchResults = hasQuery ? helpSearchItems(docs, state.helpQuery) : []
  if (!state.helpActive && docs[0]?.sections[0]) state.helpActive = docs[0].sections[0].id
  const searchPlaceholder = adminHelp
    ? '搜索：账号审批 / 信息变更 / 批量注销 / 数据审计'
    : '搜索：录入 / AI 分析 / 组卷 / 数据备份'
  return `<div class="cuoti-help-page${adminHelp ? ' cuoti-help-admin' : ''}">
    <div class="cuoti-help-shell">
      ${adminHelp ? `<header class="cuoti-admin-help-banner">
        <span class="cuoti-admin-helper-kicker">SUPER ADMIN HELP</span>
        <h2>超级管理员帮助中心</h2>
        <p>账号审批、信息变更、导入导出与数据审计的专用操作说明。普通教师帮助内容不会显示在这里。</p>
      </header>` : ''}
      <header class="cuoti-help-search-bar">
        <label class="cuoti-help-search">
          <input id="help-search" type="search" value="${esc(state.helpQuery)}" placeholder="${searchPlaceholder}" aria-label="搜索帮助内容">
        </label>
        ${!hasQuery ? `<span class="cuoti-help-search-note">共 ${sectionCount} 个主题</span>` : ''}
      </header>
      <div class="cuoti-help-layout${hasQuery ? ' cuoti-help-layout-search' : ''}">
        ${!hasQuery && docs.length ? `<nav class="cuoti-help-toc" aria-label="帮助目录"><div class="cuoti-help-toc-label">目录</div>${helpTocHtml(docs)}</nav>` : ''}
        <main class="cuoti-help-content">
          ${hasQuery ? `<div class="cuoti-help-search-result">搜索「${esc(state.helpQuery.trim())}」 · 找到 ${searchResults.length} 个相关主题 · 点击结果查看完整章节</div>` : ''}
          ${hasQuery
            ? (searchResults.length ? helpSearchResultsHtml(docs, state.helpQuery) : '<div class="cuoti-empty-mini">没有匹配的帮助内容，换个关键词试试。</div>')
            : `<div class="cuoti-help-doc-list">${docs.length ? docs.map(helpDocHtml).join('') : '<div class="cuoti-empty-mini">没有可用的帮助内容。</div>'}</div>`}
        </main>
      </div>
    </div>
  </div>`
}

function communityKindText(kind) { return kind === 'share' ? '分享' : '求助' }
function communityStatusText(status) {
  if (status === 'pending') return '审核中'
  if (status === 'removed') return '已撤下'
  if (status === 'rejected') return '未通过'
  return '已发布'
}
function communityStatusBadgeHtml(status) {
  return `<span class="cuoti-community-status" data-status="${esc(status)}">${esc(communityStatusText(status))}</span>`
}
function communityTimeText(value) { return accountDateText(value) || '刚刚' }
function communityMentionHtml(text) {
  return esc(text || '')
    .replace(/\n/g, '<br>')
    .replace(/@([^\s@<，,。.！!？?：:；;、()（）\[\]【】]{1,40})/g, '<span class="cuoti-community-mention">@$1</span>')
}
function communityAvatarHtml(author) {
  return `<span class="cuoti-community-avatar" aria-hidden="true">${esc(String(author?.displayName || '?').slice(0, 1))}</span>`
}
function communityNoticeHtml() {
  if (!state.communityNotice) return ''
  return `<div class="cuoti-community-notice"><span>${esc(state.communityNotice)}</span><button type="button" data-community-notice-close aria-label="关闭提示">×</button></div>`
}
function communityRulesHtml() {
  const guidelines = state.communitySettings?.guidelines || '社区公约正在读取中…'
  return `<details class="cuoti-community-rules">
    <summary><span>社区公约</span><small>发帖前请阅读，管理员可定制并维护社区秩序</small></summary>
    <div class="cuoti-community-rules-body">${esc(guidelines)}</div>
  </details>`
}
function communityMediaItemsHtml(media = []) {
  if (!Array.isArray(media) || !media.length) return ''
  return `<div class="cuoti-community-media">${media.map(item => item.type === 'video'
    ? `<video class="cuoti-community-video" src="${esc(item.url || item.dataUrl || '')}" controls preload="metadata" playsinline></video>`
    : `<img class="cuoti-community-image" src="${esc(item.url || item.dataUrl || '')}" alt="${esc(item.name || '帖子图片')}" loading="lazy">`).join('')}</div>`
}
function communityComposerHtml() {
  if (!state.communityComposerOpen) return ''
  const draft = state.communityComposer || { kind: 'help', title: '', content: '', media: [] }
  const review = state.communitySettings?.reviewRequired !== false
  return `<section class="cuoti-community-composer">
    <div class="cuoti-community-composer-head"><h3>发布新帖子</h3><button type="button" class="cuoti-btn" data-community-compose-close>收起</button></div>
    <div class="cuoti-community-compose-row">
      <label class="cuoti-community-field cuoti-community-field-kind"><span>帖子分类</span><select data-community-compose-kind><option value="help"${draft.kind !== 'share' ? ' selected' : ''}>求助</option><option value="share"${draft.kind === 'share' ? ' selected' : ''}>分享</option></select></label>
      <label class="cuoti-community-field cuoti-community-field-title"><span>标题</span><input type="text" data-community-compose-title value="${esc(draft.title || '')}" maxlength="100" placeholder="一句话说清你想求助或分享什么"></label>
    </div>
    <label class="cuoti-community-field"><span>内容</span><textarea data-community-compose-content rows="5" maxlength="5000" placeholder="详细说说背景、已经尝试过什么，或者你的经验与收获。用 @昵称 或 @账号ID 可以提及同学和老师。">${esc(draft.content || '')}</textarea></label>
    <div class="cuoti-community-upload-row">
      <label class="cuoti-community-upload-button"><input type="file" data-community-compose-media accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/ogg" multiple hidden>＋ 添加图片 / 视频</label>
      <small>最多 8 个；图片不超过 8MB，视频不超过 20MB，支持 PNG / JPEG / WebP / GIF / MP4 / WebM / OGG</small>
    </div>
    ${(draft.media || []).length ? `<div class="cuoti-community-compose-media">${draft.media.map((item, index) => `<div class="cuoti-community-compose-media-item">
      ${item.type === 'video' ? `<video src="${esc(item.dataUrl || '')}" controls preload="metadata" playsinline></video>` : `<img src="${esc(item.dataUrl || '')}" alt="${esc(item.name || '待上传图片')}">`}
      <div class="cuoti-community-compose-media-meta"><span>${esc(item.name || item.type)}</span><button type="button" data-community-compose-media-remove="${index}">移除</button></div>
    </div>`).join('')}</div>` : ''}
    <div class="cuoti-community-composer-foot">
      <small>${review ? '提交后需要管理员审核，通过后会在社区广场显示。' : '发布后会立即在社区广场显示。'}</small>
      <div><span>${state.communityComposerError ? `<span class="cuoti-community-error">${esc(state.communityComposerError)}</span>` : ''}</span><button type="button" class="cuoti-btn cuoti-primary" data-community-compose-submit${state.communityComposerBusy ? ' disabled' : ''}>${state.communityComposerBusy ? '发布中…' : '发布帖子'}</button></div>
    </div>
  </section>`
}
function communityFilterBarHtml() {
  const filter = state.communityFeedFilter || {}
  const sizes = [5, 10, 20].map(size => `<option value="${size}"${Number(filter.pageSize) === size ? ' selected' : ''}>${size} 条</option>`).join('')
  return `<div class="cuoti-community-filters">
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>帖子分类</span><select data-community-feed-kind><option value="all"${filter.kind === 'all' ? ' selected' : ''}>全部</option><option value="help"${filter.kind === 'help' ? ' selected' : ''}>求助</option><option value="share"${filter.kind === 'share' ? ' selected' : ''}>分享</option></select></label>
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>排序</span><select data-community-feed-sort><option value="latest"${filter.sort !== 'hot' ? ' selected' : ''}>最新发布</option><option value="hot"${filter.sort === 'hot' ? ' selected' : ''}>最多点赞</option></select></label>
    <label class="cuoti-export-filter-field cuoti-filter-page"><span>每页显示</span><select data-community-feed-page-size>${sizes}</select></label>
    <button class="cuoti-btn" type="button" data-community-feed-refresh>刷新</button>
  </div>`
}
function communityPaginationHtml(target, attr) {
  if (!target || (target.totalPages || 1) <= 1) return target?.total ? `<span class="cuoti-community-total">共 ${target.total} 条</span>` : ''
  const pages = target.totalPages || 1
  const page = target.page || 1
  return `<div class="cuoti-community-pagination"><span>第 ${page} / ${pages} 页 · 共 ${target.total} 条</span><div>
    <button class="cuoti-btn" type="button" data-community-page="${attr}" data-community-page-value="first"${page <= 1 ? ' disabled' : ''}>首页</button>
    <button class="cuoti-btn" type="button" data-community-page="${attr}" data-community-page-value="prev"${page <= 1 ? ' disabled' : ''}>上一页</button>
    <button class="cuoti-btn" type="button" data-community-page="${attr}" data-community-page-value="next"${page >= pages ? ' disabled' : ''}>下一页</button>
    <button class="cuoti-btn" type="button" data-community-page="${attr}" data-community-page-value="last"${page >= pages ? ' disabled' : ''}>末页</button>
  </div></div>`
}
async function loadCommunitySettings(force = false) {
  if (state.communitySettingsLoading) return
  if (state.communitySettings && !force) return
  state.communitySettingsLoading = true
  state.communitySettingsError = ''
  try {
    const response = await fetch('/api/community/settings', { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.communitySettings = body.data || {}
    state.communityGuidelinesDraft = state.communitySettings.guidelines || ''
    state.communityReviewRequiredDraft = state.communitySettings.reviewRequired !== false
  } catch (error) {
    state.communitySettingsError = error.message || String(error)
  } finally {
    state.communitySettingsLoading = false
    if (['community', 'communityMine', 'communityAdmin'].includes(state.view)) render()
  }
}
async function loadCommunityPosts(view = state.view, force = false) {
  if (!state.account) return
  const target = view === 'community' ? state.communityFeed : view === 'communityMine' ? state.communityMine : view === 'communityAdmin' ? state.communityAdmin : null
  if (!target) return
  if (target.loading) return
  if (target.items && !force) return
  target.loading = true
  target.error = ''
  if (state.view === view) render()
  try {
    const filter = view === 'community' ? state.communityFeedFilter : view === 'communityMine' ? state.communityMineFilter : state.communityAdminFilter
    const params = new URLSearchParams({
      view: view === 'community' ? 'feed' : view === 'communityMine' ? 'mine' : 'admin',
      kind: filter.kind || 'all',
      page: String(target.page || 1),
      pageSize: String(filter.pageSize || 6),
    })
    if (view === 'community' && filter.sort === 'hot') params.set('sort', 'hot')
    if (view === 'community' && state.communityFocusId) params.set('postId', state.communityFocusId)
    if (view !== 'community' && filter.status && filter.status !== 'all') params.set('status', filter.status)
    if (view === 'communityAdmin' && filter.authorAccountId) params.set('authorAccountId', filter.authorAccountId)
    const response = await fetch(`/api/community/posts?${params.toString()}`, { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    target.items = data.items || []
    target.page = data.page || 1
    target.total = data.total || 0
    target.totalPages = data.totalPages || 1
    if (view === 'communityAdmin') target.counts = data.counts || null
  } catch (error) {
    target.error = error.message || String(error)
    if (target.items === null) target.items = []
  } finally {
    target.loading = false
    if (state.view === view) render()
  }
}
async function loadCommunityComments(postId, force = false) {
  const current = state.communityComments[postId]
  if (current?.loading) return
  if (current?.items && !force) return
  state.communityComments[postId] = { ...(current || {}), loading: true, error: '' }
  if (state.view === 'community' || state.view === 'communityMine') render()
  try {
    const response = await fetch(`/api/community/comments?postId=${encodeURIComponent(postId)}&pageSize=50`, { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.communityComments[postId] = { items: body.data?.items || [], loading: false, error: '' }
  } catch (error) {
    state.communityComments[postId] = { ...(state.communityComments[postId] || {}), items: [], loading: false, error: error.message || String(error) }
  } finally {
    if (state.view === 'community' || state.view === 'communityMine') render()
  }
}
function updateCommunityPostEverywhere(postId, updater) {
  for (const target of [state.communityFeed, state.communityMine, state.communityAdmin]) {
    for (const post of target.items || []) {
      if (post.id === postId) updater(post)
    }
  }
}
function communityCommentItemHtml(postId, comment) {
  const own = comment.author?.id === state.account?.id
  const canDelete = isSuperAdmin() || own
  return `<div class="cuoti-community-comment" data-community-comment-row="${esc(comment.id)}">
    ${communityAvatarHtml(comment.author)}
    <div class="cuoti-community-comment-body">
      <div class="cuoti-community-comment-meta"><strong>${esc(comment.author?.displayName || '未知用户')}</strong><small>ID ${esc(String(comment.author?.accountId ?? ''))} · ${esc(communityTimeText(comment.createdAt))}</small></div>
      <div class="cuoti-community-comment-text">${communityMentionHtml(comment.content)}</div>
      <div class="cuoti-community-comment-actions"><button type="button" class="cuoti-community-text-btn${comment.liked ? ' is-liked' : ''}" data-community-comment-like="${esc(comment.id)}" data-community-comment-post="${esc(postId)}">${comment.liked ? '已赞' : '赞'} ${Number(comment.likesCount) || 0}</button>${canDelete ? `<button type="button" class="cuoti-community-text-btn cuoti-community-danger-text" data-community-comment-delete="${esc(comment.id)}" data-community-comment-post="${esc(postId)}">删除</button>` : ''}</div>
    </div>
  </div>`
}
function communityCommentsSectionHtml(post) {
  const data = state.communityComments[post.id] || { items: null, loading: false, error: '' }
  const draft = state.communityCommentDrafts[post.id] || ''
  const busy = state.communityCommentBusy === post.id
  const error = state.communityCommentError[post.id] || ''
  let body = ''
  if (data.loading && data.items === null) body = '<div class="cuoti-community-comment-empty">正在读取评论…</div>'
  else if (data.error) body = `<div class="cuoti-community-comment-empty cuoti-community-error">${esc(data.error)}</div>`
  else if (!data.items?.length) body = '<div class="cuoti-community-comment-empty">还没有评论，来说两句吧。</div>'
  else body = data.items.map(comment => communityCommentItemHtml(post.id, comment)).join('')
  return `<section class="cuoti-community-comments" data-community-comments="${esc(post.id)}">
    <div class="cuoti-community-comment-list">${body}</div>
    <div class="cuoti-community-comment-compose">
      <textarea data-community-comment-input="${esc(post.id)}" rows="2" maxlength="1500" placeholder="写评论…… 用 @昵称 或 @账号ID 可以提及他人">${esc(draft)}</textarea>
      <div class="cuoti-community-comment-compose-foot"><small>友善交流，评论会自动展示。</small><div>${error ? `<span class="cuoti-community-error">${esc(error)}</span>` : ''}<button type="button" class="cuoti-btn cuoti-primary" data-community-comment-submit="${esc(post.id)}"${busy ? ' disabled' : ''}>${busy ? '发送中…' : '发送评论'}</button></div></div>
    </div>
  </section>`
}
function communityPostCardHtml(post, context = 'community') {
  const adminView = context === 'admin'
  const active = post.status === 'published'
  const mediaHtml = communityMediaItemsHtml(post.media || [])
  const commentsOpen = Boolean(state.communityCommentsOpen[post.id])
  const commentsSection = !adminView && active && commentsOpen ? communityCommentsSectionHtml(post) : ''
  const moderationActions = adminView ? `<div class="cuoti-community-moderation-actions">
    ${post.status === 'pending' ? `<button class="cuoti-btn cuoti-primary" type="button" data-community-review="${esc(post.id)}" data-community-review-action="approve">通过</button><button class="cuoti-btn" type="button" data-community-review="${esc(post.id)}" data-community-review-action="reject">拒绝</button>` : ''}
    ${post.status === 'published' ? `<button class="cuoti-btn cuoti-danger" type="button" data-community-remove="${esc(post.id)}">撤下稿件</button>` : ''}
    ${post.status === 'removed' || post.status === 'rejected' ? `<button class="cuoti-btn" type="button" data-community-restore="${esc(post.id)}">恢复发布</button>` : ''}
  </div>` : ''
  const interactions = !adminView && active ? `<div class="cuoti-community-actions">
    <button type="button" class="cuoti-community-action${post.liked ? ' is-liked' : ''}" data-community-like="${esc(post.id)}" aria-pressed="${post.liked ? 'true' : 'false'}">${post.liked ? '已赞' : '赞'} ${Number(post.likesCount) || 0}</button>
    <button type="button" class="cuoti-community-action" data-community-comments-toggle="${esc(post.id)}">评论 ${Number(post.commentCount) || 0}</button>
    <button type="button" class="cuoti-community-action" data-community-share="${esc(post.id)}">分享</button>
  </div>` : ''
  const statusLine = post.status !== 'published' ? `<div class="cuoti-community-review-note">${post.status === 'removed' && post.removedReason ? `撤下原因：${esc(post.removedReason)}` : post.status === 'rejected' && post.reviewNote ? `审核说明：${esc(post.reviewNote)}` : post.status === 'pending' ? '帖子正在等待管理员审核。' : '该帖子当前不在社区广场展示。'}</div>` : ''
  return `<article class="cuoti-community-post" data-community-post="${esc(post.id)}" data-status="${esc(post.status)}">
    <div class="cuoti-community-post-head">
      <div class="cuoti-community-author">${communityAvatarHtml(post.author)}<div><div class="cuoti-community-author-line"><strong>${esc(post.author?.displayName || '未知用户')}</strong><small>ID ${esc(String(post.author?.accountId ?? ''))}</small></div><small>${esc(communityTimeText(post.createdAt))}</small></div></div>
      <div class="cuoti-community-post-tags"><span class="cuoti-community-kind" data-kind="${esc(post.kind)}">${esc(communityKindText(post.kind))}</span>${communityStatusBadgeHtml(post.status)}</div>
    </div>
    <h3 class="cuoti-community-post-title">${esc(post.title)}</h3>
    ${post.content ? `<div class="cuoti-community-post-content">${communityMentionHtml(post.content)}</div>` : ''}
    ${mediaHtml}
    ${statusLine}
    ${moderationActions}
    ${interactions}
    ${commentsSection}
  </article>`
}function communityPageHtml() {
  const feed = state.communityFeed
  const focus = state.communityFocusId
  const filter = state.communityFeedFilter || {}
  let body = ''
  if (feed.loading && feed.items === null) body = '<div class="cuoti-loading">正在读取社区帖子…</div>'
  else if (feed.error) body = `<div class="cuoti-community-error-box"><div class="cuoti-community-error">${esc(feed.error)}</div><button class="cuoti-btn" type="button" data-community-feed-refresh>重试</button></div>`
  else if (!feed.items?.length) body = `<div class="cuoti-community-empty"><strong>${focus ? '找不到这条分享的帖子' : '社区里还没有帖子'}</strong><p>${focus ? '它可能已被撤下，或者暂时不在社区广场。' : '来发布第一条求助或分享，让同学和老师一起帮忙。'}</p>${focus ? '<button class="cuoti-btn" type="button" data-community-focus-clear>返回社区广场</button>' : '<button class="cuoti-btn cuoti-primary" type="button" data-community-compose-toggle>发布第一条帖子</button>'}</div>`
  else body = `<div class="cuoti-community-feed">${feed.items.map(post => communityPostCardHtml(post, 'community')).join('')}</div>${communityPaginationHtml(feed, 'feed')}`
  return `<div class="cuoti-community-page">
    ${communityNoticeHtml()}
    <div class="cuoti-community-top">
      <div><p>遇到问题可以求助，有好的方法或经验可以分享；发帖和评论时用 @昵称 或 @账号 ID 可以提及他人。</p></div>
      <div class="cuoti-community-top-actions"><button class="cuoti-btn cuoti-primary" type="button" data-community-compose-toggle>${state.communityComposerOpen ? '收起发布区' : '发布帖子'}</button></div>
    </div>
    ${communityRulesHtml()}
    ${focus ? `<div class="cuoti-community-focus"><span>正在查看分享的帖子</span><button class="cuoti-btn" type="button" data-community-focus-clear>返回社区广场</button></div>` : ''}
    ${communityComposerHtml()}
    ${communityFilterBarHtml()}
    ${body}
  </div>`
}
function communityMineFilterBarHtml() {
  const filter = state.communityMineFilter || {}
  const sizes = [5, 10, 20].map(size => `<option value="${size}"${Number(filter.pageSize) === size ? ' selected' : ''}>${size} 条</option>`).join('')
  const statusOptions = [['all', '全部状态'], ['pending', '审核中'], ['published', '已发布'], ['removed', '已撤下'], ['rejected', '未通过']].map(([value, label]) => `<option value="${value}"${filter.status === value ? ' selected' : ''}>${label}</option>`).join('')
  return `<div class="cuoti-community-filters">
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>帖子分类</span><select data-community-mine-kind><option value="all"${filter.kind === 'all' ? ' selected' : ''}>全部</option><option value="help"${filter.kind === 'help' ? ' selected' : ''}>求助</option><option value="share"${filter.kind === 'share' ? ' selected' : ''}>分享</option></select></label>
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>帖子状态</span><select data-community-mine-status>${statusOptions}</select></label>
    <label class="cuoti-export-filter-field cuoti-filter-page"><span>每页显示</span><select data-community-mine-page-size>${sizes}</select></label>
    <button class="cuoti-btn" type="button" data-community-mine-refresh>刷新</button>
  </div>`
}
function communityMinePageHtml() {
  const mine = state.communityMine
  let body = ''
  if (mine.loading && mine.items === null) body = '<div class="cuoti-loading">正在读取我的帖子…</div>'
  else if (mine.error) body = `<div class="cuoti-community-error-box"><div class="cuoti-community-error">${esc(mine.error)}</div><button class="cuoti-btn" type="button" data-community-mine-refresh>重试</button></div>`
  else if (!mine.items?.length) body = '<div class="cuoti-community-empty"><strong>还没有符合条件的帖子</strong><p>可以到社区广场发布一条求助或分享。</p><button class="cuoti-btn cuoti-primary" type="button" data-community-compose-toggle>发布帖子</button></div>'
  else body = `<div class="cuoti-community-feed">${mine.items.map(post => communityPostCardHtml(post, 'mine')).join('')}</div>${communityPaginationHtml(mine, 'mine')}`
  return `<div class="cuoti-community-page">
    ${communityNoticeHtml()}
    <div class="cuoti-community-top">
      <div><p>这里可以看到自己发布的求助和分享，以及每条帖子的审核、展示和撤下状态。</p></div>
      <div class="cuoti-community-top-actions"><button class="cuoti-btn cuoti-primary" type="button" data-community-compose-toggle>${state.communityComposerOpen ? '收起发布区' : '发布帖子'}</button></div>
    </div>
    ${communityRulesHtml()}
    ${communityComposerHtml()}
    ${communityMineFilterBarHtml()}
    ${body}
  </div>`
}
function communityAdminFilterBarHtml() {
  const filter = state.communityAdminFilter || {}
  const sizes = [10, 20, 50].map(size => `<option value="${size}"${Number(filter.pageSize) === size ? ' selected' : ''}>${size} 条</option>`).join('')
  const statusOptions = [['pending', '待审核'], ['published', '已发布'], ['removed', '已撤下'], ['rejected', '未通过'], ['all', '全部状态']].map(([value, label]) => `<option value="${value}"${filter.status === value ? ' selected' : ''}>${label}</option>`).join('')
  return `<div class="cuoti-community-filters">
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>审核状态</span><select data-community-admin-status>${statusOptions}</select></label>
    <label class="cuoti-export-filter-field cuoti-filter-status"><span>帖子分类</span><select data-community-admin-kind><option value="all"${filter.kind === 'all' ? ' selected' : ''}>全部</option><option value="help"${filter.kind === 'help' ? ' selected' : ''}>求助</option><option value="share"${filter.kind === 'share' ? ' selected' : ''}>分享</option></select></label>
    <label class="cuoti-export-filter-field cuoti-filter-id"><span>作者账号 ID</span><input type="search" data-community-admin-author value="${esc(filter.authorAccountId || '')}" placeholder="输入账号 ID"></label>
    <label class="cuoti-export-filter-field cuoti-filter-page"><span>每页显示</span><select data-community-admin-page-size>${sizes}</select></label>
    <button class="cuoti-btn" type="button" data-community-admin-reset>重置筛选</button>
  </div>`
}
function communityAdminPageHtml() {
  if (!isSuperAdmin()) return '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div></section></div>'
  const admin = state.communityAdmin
  const filter = state.communityAdminFilter || {}
  const settingsMessage = state.communitySettingsMessage ? `<span class="cuoti-community-settings-message" data-error="${state.communitySettingsMessage.error ? 'true' : 'false'}">${esc(state.communitySettingsMessage.text)}</span>` : ''
  let body = ''
  if (admin.loading && admin.items === null) body = '<div class="cuoti-loading">正在读取社区帖子…</div>'
  else if (admin.error) body = `<div class="cuoti-community-error-box"><div class="cuoti-community-error">${esc(admin.error)}</div><button class="cuoti-btn" type="button" data-community-admin-refresh>重试</button></div>`
  else if (!admin.items?.length) body = '<div class="cuoti-community-empty"><strong>当前筛选下没有帖子</strong><p>可以调整审核状态或分类后再查看。</p></div>'
  else body = `<div class="cuoti-community-feed cuoti-community-admin-feed">${admin.items.map(post => communityPostCardHtml(post, 'admin')).join('')}</div>${communityPaginationHtml(admin, 'admin')}`
  const counts = admin.counts || {}
  return `<div class="cuoti-community-page cuoti-community-admin-page">
    ${communityNoticeHtml()}
    <div class="cuoti-community-top">
      <div><p>审查帖子、撤下或恢复所有人的稿件，定制社区公约，并决定发帖是否需要管理员审核。</p></div>
      <div class="cuoti-community-top-actions"><button class="cuoti-btn" type="button" data-community-admin-refresh>刷新</button></div>
    </div>
    <section class="cuoti-community-guidelines-card">
      <div class="cuoti-community-guidelines-head"><div><h3>社区公约</h3><small>会在社区广场和发帖区展示，所有用户都能看到最新内容。</small></div></div>
      <textarea data-community-guidelines-draft rows="7" maxlength="6000" placeholder="写下社区公约……">${esc(state.communityGuidelinesDraft || '')}</textarea>
      <div class="cuoti-community-settings-row">
        <label class="cuoti-community-check"><input type="checkbox" data-community-review-required${state.communityReviewRequiredDraft !== false ? ' checked' : ''}><span>发帖需要管理员审核（关闭后发帖立即展示）</span></label>
        <div><span>${settingsMessage}</span><button class="cuoti-btn cuoti-primary" type="button" data-community-settings-save${state.communitySettingsSaving ? ' disabled' : ''}>${state.communitySettingsSaving ? '保存中…' : '保存设置'}</button></div>
      </div>
    </section>
    <section class="cuoti-community-admin-posts">
      <div class="cuoti-community-section-head"><div><h3>帖子审核与稿件管理</h3><small>待审核 ${esc(String(counts.pending || 0))} · 已发布 ${esc(String(counts.published || 0))} · 已撤下 ${esc(String(counts.removed || 0))} · 未通过 ${esc(String(counts.rejected || 0))} · 全部 ${esc(String(counts.all || 0))}</small></div></div>
      ${communityAdminFilterBarHtml()}
      ${body}
    </section>
  </div>`
}function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}
async function handleCommunityMediaFiles(files) {
  const list = [...files]
  state.communityComposerError = ''
  if (!list.length) return
  const media = state.communityComposer.media || []
  for (const file of list) {
    if (media.length >= 8) { state.communityComposerError = '最多上传 8 个图片或视频'; break }
    const type = String(file.type || '')
    const isImage = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type)
    const isVideo = ['video/mp4', 'video/webm', 'video/ogg'].includes(type)
    if (!isImage && !isVideo) { state.communityComposerError = '只能上传 PNG / JPEG / WebP / GIF 图片或 MP4 / WebM / OGG 视频'; continue }
    const limit = isVideo ? 20 * 1024 * 1024 : 8 * 1024 * 1024
    if (file.size > limit) { state.communityComposerError = `${isVideo ? '视频' : '图片'}不能超过 ${isVideo ? 20 : 8}MB`; continue }
    try {
      const dataUrl = await readFileAsDataUrl(file)
      media.push({ type: isVideo ? 'video' : 'image', name: file.name || (isVideo ? '视频' : '图片'), mime: type, size: file.size, dataUrl })
    } catch (error) {
      state.communityComposerError = error.message || '读取文件失败'
    }
  }
  state.communityComposer.media = media
  render()
}
async function submitCommunityPost() {
  if (state.communityComposerBusy) return
  const draft = state.communityComposer || {}
  const title = String(draft.title || '').trim()
  const content = String(draft.content || '').trim()
  const media = Array.isArray(draft.media) ? draft.media : []
  if (!title) { state.communityComposerError = '请填写帖子标题'; render(); return }
  if (!content && !media.length) { state.communityComposerError = '请填写内容，或上传至少一张图片 / 一个视频'; render(); return }
  state.communityComposerBusy = true
  state.communityComposerError = ''
  render()
  try {
    const response = await fetch('/api/community/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: draft.kind === 'share' ? 'share' : 'help', title, content, media: media.map(item => ({ name: item.name || '', dataUrl: item.dataUrl || '' })) }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const post = body.data || {}
    state.communityComposer = { kind: 'help', title: '', content: '', media: [] }
    state.communityComposerOpen = false
    state.communityNotice = post.status === 'pending' ? '帖子已提交，等待管理员审核。' : '发布成功！'
    state.communityComposerBusy = false
    if (state.view === 'community') {
      state.communityFeed.items = null
      state.communityFeed.page = 1
      await loadCommunityPosts('community', true)
    } else if (state.view === 'communityMine') {
      state.communityMine.items = null
      state.communityMine.page = 1
      await loadCommunityPosts('communityMine', true)
    } else {
      render()
    }
  } catch (error) {
    state.communityComposerError = error.message || '发布失败'
    state.communityComposerBusy = false
    render()
  } finally {
    state.communityComposerBusy = false
  }
}
async function toggleCommunityPostLike(postId) {
  try {
    const response = await fetch('/api/community/posts/like', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: postId }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    updateCommunityPostEverywhere(postId, post => { post.liked = Boolean(body.data?.liked); post.likesCount = Number(body.data?.likesCount) || 0 })
    render()
  } catch (error) {
    state.communityNotice = error.message || '操作失败'
    render()
  }
}
function toggleCommunityComments(postId) {
  const opening = !state.communityCommentsOpen[postId]
  state.communityCommentsOpen[postId] = opening
  if (opening && !state.communityComments[postId]?.items) {
    loadCommunityComments(postId)
  } else {
    render()
  }
}
async function shareCommunityPost(postId) {
  const all = [...(state.communityFeed.items || []), ...(state.communityMine.items || [])]
  const post = all.find(item => item.id === postId)
  if (!post) return
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('post', postId)
  const excerpt = String(post.content || '').replace(/\s+/g, ' ').slice(0, 120)
  const text = `【${communityKindText(post.kind)}】${post.title}${excerpt ? `\n${excerpt}${String(post.content || '').length > 120 ? '…' : ''}` : ''}\n${url.toString()}`
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
    else {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      if (!document.execCommand('copy')) throw new Error('复制失败')
      area.remove()
    }
    state.communityNotice = '分享内容已复制，可以粘贴发送给同学或老师。'
  } catch {
    state.communityNotice = `分享链接：${url.toString()}`
  }
  render()
}
async function submitCommunityComment(postId) {
  if (state.communityCommentBusy) return
  const content = String(state.communityCommentDrafts[postId] || '').trim()
  if (!content) { state.communityCommentError[postId] = '请填写评论内容'; render(); return }
  state.communityCommentBusy = postId
  state.communityCommentError[postId] = ''
  render()
  try {
    const response = await fetch('/api/community/comments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postId, content }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const comment = body.data
    const current = state.communityComments[postId] || { items: [] }
    state.communityComments[postId] = { ...current, items: [...(current.items || []), comment], loading: false, error: '' }
    state.communityCommentDrafts[postId] = ''
    updateCommunityPostEverywhere(postId, post => { post.commentCount = (Number(post.commentCount) || 0) + 1 })
  } catch (error) {
    state.communityCommentError[postId] = error.message || '发送失败'
  } finally {
    state.communityCommentBusy = ''
    if (state.view === 'community' || state.view === 'communityMine') render()
  }
}
async function toggleCommunityCommentLike(commentId, postId) {
  try {
    const response = await fetch('/api/community/comments/like', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: commentId }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const comment = (state.communityComments[postId]?.items || []).find(item => item.id === commentId)
    if (comment) { comment.liked = Boolean(body.data?.liked); comment.likesCount = Number(body.data?.likesCount) || 0 }
    render()
  } catch (error) {
    state.communityCommentError[postId] = error.message || '操作失败'
    render()
  }
}
function requestCommunityCommentDelete(commentId, postId) {
  openConfirmDialog({
    title: '删除评论',
    message: '确定删除这条评论吗？删除后无法恢复。',
    confirmLabel: '删除评论',
    onConfirm: async () => {
      const response = await fetch(`/api/community/comments?id=${encodeURIComponent(commentId)}`, { method: 'DELETE' })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
      const current = state.communityComments[postId]
      if (current?.items) current.items = current.items.filter(item => item.id !== commentId)
      updateCommunityPostEverywhere(postId, post => { post.commentCount = Math.max(0, (Number(post.commentCount) || 0) - 1) })
      state.communityNotice = '评论已删除。'
      render()
    },
  })
}
async function reviewCommunityPostAction(postId, action) {
  try {
    const response = await fetch('/api/community/posts/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: postId, action, note: action === 'reject' ? '不符合社区公约' : '' }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.communityNotice = action === 'approve' ? '帖子已通过审核并发布。' : '已拒绝该帖子。'
    state.communityAdmin.items = null
    await loadCommunityPosts('communityAdmin', true)
  } catch (error) {
    state.communityNotice = error.message || '操作失败'
    render()
  }
}
function requestCommunityReview(postId, action) {
  if (action === 'approve') { reviewCommunityPostAction(postId, 'approve'); return }
  openConfirmDialog({
    title: '拒绝帖子',
    message: '确定拒绝这条帖子吗？帖子会进入未通过列表，之后可以恢复发布。',
    confirmLabel: '拒绝帖子',
    onConfirm: async () => { await reviewCommunityPostAction(postId, 'reject') },
  })
}
function requestCommunityRemove(postId) {
  openConfirmDialog({
    title: '撤下帖子',
    message: '确定撤下这条帖子吗？所有用户都将不再看到它，之后可以从已撤下列表恢复发布。',
    confirmLabel: '撤下稿件',
    onConfirm: async () => {
      const response = await fetch('/api/community/posts/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: postId, reason: '管理员撤下' }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
      state.communityNotice = '帖子已撤下。'
      state.communityAdmin.items = null
      await loadCommunityPosts('communityAdmin', true)
    },
  })
}
async function restoreCommunityPostAction(postId) {
  try {
    const response = await fetch('/api/community/posts/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: postId }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.communityNotice = '帖子已恢复发布。'
    state.communityAdmin.items = null
    await loadCommunityPosts('communityAdmin', true)
  } catch (error) {
    state.communityNotice = error.message || '操作失败'
    render()
  }
}
async function saveCommunitySettingsForm() {
  if (state.communitySettingsSaving) return
  state.communitySettingsSaving = true
  state.communitySettingsMessage = null
  render()
  try {
    const response = await fetch('/api/community/settings', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ guidelines: state.communityGuidelinesDraft, reviewRequired: state.communityReviewRequiredDraft !== false }) })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.communitySettings = body.data || state.communitySettings
    state.communityGuidelinesDraft = state.communitySettings.guidelines || ''
    state.communityReviewRequiredDraft = state.communitySettings.reviewRequired !== false
    state.communitySettingsMessage = { text: '社区设置已保存。', error: false }
  } catch (error) {
    state.communitySettingsMessage = { text: error.message || '保存失败', error: true }
  } finally {
    state.communitySettingsSaving = false
    if (state.view === 'communityAdmin' || state.view === 'community' || state.view === 'communityMine') render()
  }
}function emptyHtml() {
  return `<div class="cuoti-empty"><div class="cuoti-empty-icon">${icon('book')}</div><h2>还没有连接到错题库</h2><p>先确认 MongoDB 和后端已经启动，再回来刷新。</p>
    <div class="cuoti-steps"><div class="cuoti-step"><b>1</b><span>双击 <code>桌面\\启动错题系统.cmd</code></span></div><div class="cuoti-step"><b>2</b><span>确认启动窗口没有报错</span></div><div class="cuoti-step"><b>3</b><span>回到页面点右上角「刷新」</span></div></div>
    <button class="cuoti-btn cuoti-primary" type="button" data-help>先看帮助</button></div>`
}

async function loadAiSettings() {
  state.aiSettingsLoading = true
  state.aiSettingsError = ''
  if (state.view === 'settings') render()
  try {
    const response = await fetch('/api/settings/ai', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = JSON.parse(JSON.stringify(body.data.prompts || null))
    state.aiStandardId = body.data.prompts?.scenarioDefaults?.[state.aiPromptTab] || body.data.prompts?.standards?.[0]?.id || ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiPromptDirty = false
    applyAiConfigDraft(body.data.configs || [], body.data.activeConfigId || '')
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  } finally {
    state.aiSettingsLoading = false
    if (state.view === 'settings') render()
  }
}

function cloneAiPrompts(value) {
  return value ? JSON.parse(JSON.stringify(value)) : null
}

function resetAiConfigDraft() {
  state.aiConfigId = ''
  state.aiConfigName = ''
  state.aiBaseUrl = ''
  state.aiModel = ''
  state.aiKey = ''
  state.aiConfigHasKey = false
}

function applyAiConfigDraft(configs, activeId) {
  const list = Array.isArray(configs) ? configs : []
  const item = list.find(config => config.id === activeId) || list[0] || null
  state.aiConfigCreating = false
  state.aiConfigEditing = false
  if (!item) {
    resetAiConfigDraft()
    return
  }
  state.aiConfigId = item.id || ''
  state.aiConfigName = item.name || ''
  state.aiBaseUrl = item.baseUrl || ''
  state.aiModel = item.model || ''
  state.aiKey = ''
  state.aiConfigHasKey = Boolean(item.hasKey)
}

async function selectAiConfigDraft(id) {
  const item = (state.aiSettings?.configs || []).find(config => config.id === id)
  if (!item) return
  state.aiConfigId = item.id
  state.aiConfigName = item.name || ''
  state.aiBaseUrl = item.baseUrl || ''
  state.aiModel = item.model || ''
  state.aiKey = ''
  state.aiConfigHasKey = Boolean(item.hasKey)
  state.aiConfigCreating = false
  state.aiConfigEditing = true
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  render()
}

async function activateAiConfig(id) {
  try {
    const response = await fetch('/api/settings/ai/activate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    applyAiConfigDraft(body.data.configs || [], body.data.activeConfigId || '')
    state.aiSettingsError = ''
    state.aiSettingsMessage = '已设为当前使用的模型配置。'
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  }
  render()
}

async function deleteAiConfig(id) {
  const item = (state.aiSettings?.configs || []).find(config => config.id === id)
  if (!item) return
  try {
    const response = await fetch('/api/settings/ai/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    applyAiConfigDraft(body.data.configs || [], body.data.activeConfigId || '')
    state.aiSettingsError = ''
    state.aiSettingsMessage = '模型配置已删除。'
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  }
  render()
}

function markAiPromptsDirty() {
  state.aiPromptDirty = true
  const label = document.querySelector('[data-ai-dirty]')
  if (label) label.textContent = '有未保存修改'
}

function aiPromptPayload() {
  const scenarios = {}
  for (const [id, scenario] of Object.entries(state.aiPrompts?.scenarios || {})) {
    scenarios[id] = { prompt: scenario.prompt }
  }
  return { scenarios }
}

async function deleteAiPromptTemplate(templateId) {
  const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
  const template = scenario?.templates?.find(item => item.id === templateId)
  if (!scenario || !template) return
  try {
    const response = await fetch('/api/settings/ai/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: state.aiPromptTab, id: templateId, delete: true }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiPromptMessage = '提示词大纲已删除。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

function openAiStandardModal(scenarioId = state.aiPromptTab, fromRun = false) {
  const scenario = state.aiPrompts?.scenarios?.[scenarioId]
  const defaultStandard = (state.aiPrompts?.standards || []).find(standard => standard.isDefault && standard.scenario === scenarioId)
  const standardNames = new Set((state.aiPrompts?.standards || []).filter(standard => (
    standard.scenario === scenarioId || standard.scenario === 'all'
  )).map(standard => standard.name))
  let prefillName = defaultStandard ? `${defaultStandard.name} 副本` : ''
  let copyIndex = 2
  while (prefillName && standardNames.has(prefillName)) prefillName = `${defaultStandard.name} 副本 ${copyIndex++}`
  const prefillValue = defaultStandard?.value || ''
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-template-modal"><form data-ai-standard-form data-scenario="${esc(scenarioId)}" data-from-run="${fromRun ? 'true' : 'false'}">
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">NEW STANDARD</div><div class="cuoti-modal-title">新增分析标准</div><div class="cuoti-modal-sub">${esc(scenario?.label || '场景')} · ${fromRun ? '已带入默认标准内容，保存后用于本次分析' : '已带入默认标准内容，修改后保存为新的自定义标准'}</div></div><button class="cuoti-close" type="button" data-close-ai-standard aria-label="关闭">×</button></div>
    <div class="cuoti-ai-template-fields">
      <label class="cuoti-ai-template-field"><span>标准名称 <em>必填</em></span><input data-ai-standard-new-name value="${esc(prefillName)}" placeholder="例如：严格标准 / 快速标准"></label>
      <label class="cuoti-ai-template-field"><span>标准内容 <em>必填</em></span><textarea data-ai-standard-new-value rows="14" spellcheck="false" placeholder="写分类标准、证据要求、年级限制、禁止事项等。">${esc(prefillValue)}</textarea></label>
    </div>
    <div class="cuoti-student-grade-error" data-ai-standard-error hidden></div>
    <div class="cuoti-student-create-actions"><button class="cuoti-btn" type="button" data-close-ai-standard>取消</button><button class="cuoti-btn cuoti-primary" type="submit">${fromRun ? '保存并使用' : '保存自定义标准'}</button></div>
  </form></div></div>`
  requestAnimationFrame(() => modalRoot.querySelector('[data-ai-standard-new-name]')?.focus())
}

function closeAiStandardModal() {
  const fromRun = modalRoot.querySelector('[data-ai-standard-form]')?.dataset.fromRun === 'true'
  modalRoot.innerHTML = ''
  if (fromRun && state.aiRun) renderAiRunModal()
}

async function saveAiStandardForm(form) {
  const scenario = form.dataset.scenario || state.aiPromptTab
  const name = String(form.querySelector('[data-ai-standard-new-name]')?.value || '').trim()
  const value = String(form.querySelector('[data-ai-standard-new-value]')?.value || '').trim()
  const errorBox = form.querySelector('[data-ai-standard-error]')
  if (!name || !value) {
    errorBox.textContent = '先填写标准名称和内容'
    errorBox.hidden = false
    return
  }
  const button = form.querySelector('button[type="submit"]')
  button.disabled = true
  errorBox.hidden = true
  try {
    const response = await fetch('/api/settings/ai/standards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, value, scenario }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    const available = (body.data.prompts?.standards || []).filter(item => item.scenario === scenario || item.scenario === 'all')
    const created = available.filter(item => !item.isDefault).at(-1) || null
    const fromRun = form.dataset.fromRun === 'true' && Boolean(state.aiRun)
    state.aiStandardId = created?.id || body.data.prompts?.scenarioDefaults?.[scenario] || ''
    state.aiStandardEditing = !fromRun
    state.aiStandardViewing = false
    state.aiPromptError = ''
    state.aiPromptMessage = '分析标准已添加，可以继续编辑或设为当前场景默认。'
    modalRoot.innerHTML = ''
    if (fromRun) {
      const run = state.aiRun
      run.standards = available
      if (created) {
        run.standardId = created.id
        run.standardView = created.id
        run.notice = `已新增标准：${created.name}`
      }
      run.standardSearch = ''
      run.error = ''
      renderAiRunModal()
      return
    }
    render()
  } catch (error) {
    errorBox.textContent = error.message || String(error)
    errorBox.hidden = false
    button.disabled = false
  }
}

async function saveAiCurrentStandard() {
  const standard = (state.aiPrompts?.standards || []).find(item => item.id === state.aiStandardId)
  if (!standard) return
  const value = String(standard.value || '').trim()
  const name = String(standard.name || '').trim()
  if (!value) {
    state.aiPromptError = '先填写分析标准内容'
    render()
    return
  }
  state.aiPromptError = ''
  state.aiPromptMessage = ''
  try {
    const response = await fetch('/api/settings/ai/standards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: standard.id, name, value }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiStandardId = standard.id
    state.aiPromptDirty = false
    state.aiPromptMessage = '分析标准已保存。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

async function setAiScenarioDefault(scenario, standardId) {
  try {
    const response = await fetch('/api/settings/ai/scenario-default', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario, standardId }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
  state.aiStandardId = standardId
  state.aiStandardEditing = false
  state.aiStandardViewing = false
  state.aiPromptError = ''
  state.aiPromptMessage = '本场景默认分析标准已更新。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

async function restoreAiDefaultStandards() {
  try {
    const response = await fetch('/api/settings/ai/standards/restore-defaults', { method: 'POST' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    const available = (body.data.prompts?.standards || []).filter(item => item.scenario === state.aiPromptTab || item.scenario === 'all')
    state.aiStandardId = body.data.prompts?.scenarioDefaults?.[state.aiPromptTab] || available[0]?.id || ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiPromptError = ''
    state.aiPromptMessage = '默认分析标准已恢复（自定义标准保留）。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

async function deleteAiPromptStandard(id) {
  const standard = (state.aiPrompts?.standards || []).find(item => item.id === id)
  if (!standard) return
  try {
    const response = await fetch('/api/settings/ai/standards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, delete: true }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    const available = (body.data.prompts?.standards || []).filter(item => item.scenario === state.aiPromptTab || item.scenario === 'all')
    state.aiStandardId = body.data.prompts?.scenarioDefaults?.[state.aiPromptTab] || available[0]?.id || ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiPromptError = ''
    state.aiPromptMessage = '分析标准已删除。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

function openAiDeleteModal(target) {
  state.aiDeleteTarget = target || null
  if (!target) return
  const labels = {
    standard: { kicker: 'DELETE STANDARD', title: `删除分析标准「${target.name || ''}」`, button: '删除标准' },
    template: { kicker: 'DELETE OUTLINE', title: `删除提示词大纲「${target.name || ''}」`, button: '删除大纲' },
    'outline-default': { kicker: 'DELETE OUTLINE', title: '删除默认提示词大纲', button: '删除默认大纲' },
    config: { kicker: 'DELETE MODEL', title: `删除模型配置「${target.name || ''}」`, button: '删除配置' },
    'reset-prompts': { kicker: 'RESET PROMPTS', title: '恢复全部默认提示词', button: '恢复默认' },
    'clear-configs': { kicker: 'CLEAR MODELS', title: '清除全部模型配置', button: '清除配置' },
  }
  const text = {
    standard: target.builtin
      ? '这是内置标准。删除后，如果当前场景正把它作为默认标准，会自动改用该场景的其他可用标准；之后可以用“恢复默认标准”找回。'
      : '删除后，如果当前场景正把它作为默认标准，会自动改用该场景的其他可用标准。',
    template: '删除后，这个提示词大纲不会再出现在 AI 弹窗里；其他大纲不受影响。',
    'outline-default': '删除后，当前场景不再有默认大纲；如果还有其他大纲，会优先使用第一个。可以随时用“恢复默认大纲”找回。',
    config: '删除后，这套 API 地址、模型和密钥都会从本机配置里移除，无法恢复。',
    'reset-prompts': '会恢复六套默认分析标准和六种场景提示词，并删除已保存的提示词大纲。自定义标准不会删除。',
    'clear-configs': '会清除页面保存的全部模型配置；服务器环境变量配置不受影响。',
  }[target.type] || '确定要继续吗？'
  const label = labels[target.type] || { kicker: 'CONFIRM', title: '确认操作', button: '确认' }
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-delete-modal">
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">${label.kicker}</div><div class="cuoti-modal-title">${esc(label.title)}</div></div><button class="cuoti-close" type="button" data-close-ai-delete aria-label="关闭">×</button></div>
    <p class="cuoti-ai-delete-text">${esc(text)}</p>
    <div class="cuoti-ai-actions"><button class="cuoti-btn" type="button" data-close-ai-delete>取消</button><button class="cuoti-btn cuoti-ai-danger-solid" type="button" data-ai-delete-confirm>${esc(label.button)}</button></div>
  </div></div>`
}

async function confirmAiDelete() {
  const target = state.aiDeleteTarget
  if (!target) return
  state.aiDeleteTarget = null
  modalRoot.innerHTML = ''
  if (target.fromRun && target.type === 'standard') return deleteAiRunStandard(target.id)
  if (target.fromRun && target.type === 'template') return deleteAiRunTemplate(target.id)
  if (target.type === 'standard') return deleteAiPromptStandard(target.id)
  if (target.type === 'template') return deleteAiPromptTemplate(target.id)
  if (target.type === 'outline-default') return deleteAiDefaultOutline()
  if (target.type === 'config') return deleteAiConfig(target.id)
  if (target.type === 'reset-prompts') return resetAllAiPrompts()
  if (target.type === 'clear-configs') return clearAiSettings()
}

function closeAiDeleteModal() {
  const target = state.aiDeleteTarget
  state.aiDeleteTarget = null
  modalRoot.innerHTML = ''
  if (target?.fromRun && state.aiRun) renderAiRunModal()
}

async function saveAiOutlineInline() {
  const scenarioId = state.aiPromptTab
  const outline = settingsEditingOutline()
  if (!outline) return
  if (outline.id === 'default') {
    state.aiPromptError = '默认提示词大纲不能修改，请新增大纲。'
    state.aiPromptMessage = ''
    state.aiOutlineEditing = false
    render()
    return
  }
  if (!String(outline.name || '').trim() || !String(outline.prompt || '').trim()) {
    state.aiPromptError = '请填写大纲名称和内容'
    state.aiPromptMessage = ''
    render()
    return
  }
  try {
    const response = await fetch('/api/settings/ai/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scenario: scenarioId,
        id: outline.id,
        name: String(outline.name).trim(),
        prompt: String(outline.prompt).trim(),
      }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiPromptDirty = false
    state.aiPromptError = ''
    state.aiPromptMessage = '提示词大纲已保存。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
    state.aiPromptMessage = ''
  }
  render()
}

async function restoreAiDefaultOutline() {
  try {
    const response = await fetch('/api/settings/ai/outlines/default/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: state.aiPromptTab }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiOutlineEditing = false
    state.aiOutlineViewing = false
    state.aiOutlineId = ''
    state.aiPromptError = ''
    state.aiPromptMessage = '默认提示词大纲已恢复。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

async function deleteAiDefaultOutline() {
  try {
    const response = await fetch('/api/settings/ai/outlines/default/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: state.aiPromptTab }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiOutlineEditing = false
    state.aiOutlineViewing = false
    state.aiOutlineId = ''
    state.aiPromptError = ''
    state.aiPromptMessage = '默认大纲已删除；如果场景里还有其他大纲，会优先使用第一个。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  }
  render()
}

async function saveAiPromptSettings(selectTab = '') {
  if (state.aiPromptSaving || !state.aiPrompts) return
  state.aiPromptSaving = true
  state.aiPromptError = ''
  state.aiPromptMessage = ''
  render()
  try {
    const response = await fetch('/api/settings/ai/prompts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(aiPromptPayload()),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiPromptDirty = false
    if (selectTab && state.aiPrompts?.scenarios?.[selectTab]) state.aiPromptTab = selectTab
    state.aiPromptMessage = '提示词已保存，下次分析会使用新设置。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  } finally {
    state.aiPromptSaving = false
    render()
  }
}

function openAiTemplateEditor(scenarioId, templateId = '', fromRun = false) {
  const scenario = state.aiPrompts?.scenarios?.[scenarioId]
  if (!scenario) return
  const template = templateId ? scenario.templates?.find(item => item.id === templateId) : null
  const editing = Boolean(template)
  const defaultOutline = scenario.templates?.find(item => item.isDefault)
  const prefillName = !editing && defaultOutline ? nextOutlineName(scenario.templates, `${defaultOutline.name} 副本`) : ''
  const prefillPrompt = !editing && defaultOutline ? defaultOutline.prompt : ''
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-template-modal"><form data-ai-template-form data-scenario="${esc(scenarioId)}" data-id="${esc(template?.id || '')}" data-from-run="${fromRun ? 'true' : 'false'}">
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">${editing ? 'EDIT OUTLINE' : 'NEW OUTLINE'}</div><div class="cuoti-modal-title">${editing ? '编辑提示词大纲' : '新增提示词大纲'}</div><div class="cuoti-modal-sub">${esc(scenario.label)} · ${fromRun ? '已带入默认大纲内容，保存后用于本次分析' : (editing ? '保存后在 AI 弹窗的大纲卡片里可以选择' : '已带入默认大纲内容，修改后保存为新的自定义大纲')}</div></div><button class="cuoti-close" type="button" data-close-ai-template aria-label="关闭">×</button></div>
    <div class="cuoti-ai-template-fields">
      <label class="cuoti-ai-template-field"><span>大纲名称 <em>必填</em></span><input data-ai-template-name value="${esc(template?.name || prefillName)}" placeholder="例如：基础巩固 / 期中讲评 / 难题拓展"></label>
      <label class="cuoti-ai-template-field"><span>提示词 <em>必填</em></span><textarea data-ai-template-prompt rows="12" spellcheck="false" placeholder="在这里写这套提示词，可以使用 {{standard}}、{{grade}}、{{question}}、{{data}} 等占位符。">${esc(template?.prompt || prefillPrompt)}</textarea></label>
    </div>
    <div class="cuoti-student-grade-error" data-ai-template-error hidden></div>
    <div class="cuoti-student-create-actions"><button class="cuoti-btn" type="button" data-close-ai-template>取消</button><button class="cuoti-btn cuoti-primary" type="submit">${fromRun ? '保存并使用' : (editing ? '保存修改' : '保存自定义大纲')}</button></div>
  </form></div></div>`
  requestAnimationFrame(() => modalRoot.querySelector('[data-ai-template-name]')?.focus())
}

function closeAiTemplateModal() {
  const fromRun = modalRoot.querySelector('[data-ai-template-form]')?.dataset.fromRun === 'true'
  modalRoot.innerHTML = ''
  if (fromRun && state.aiRun) renderAiRunModal()
}

async function saveAiTemplateForm(form) {
  const scenario = form.dataset.scenario
  const id = form.dataset.id
  const name = String(form.querySelector('[data-ai-template-name]')?.value || '').trim()
  const prompt = String(form.querySelector('[data-ai-template-prompt]')?.value || '').trim()
  const errorBox = form.querySelector('[data-ai-template-error]')
  if (!name || !prompt) {
    errorBox.textContent = '先填写大纲名称和提示词'
    errorBox.hidden = false
    return
  }
  const button = form.querySelector('button[type="submit"]')
  button.disabled = true
  errorBox.hidden = true
  try {
    const response = await fetch('/api/settings/ai/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario, id: id || undefined, name, prompt }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiPromptTab = scenario
    state.aiPromptError = ''
    state.aiPromptMessage = id ? '提示词大纲已更新。' : '提示词大纲已添加。'
    modalRoot.innerHTML = ''
    if (form.dataset.fromRun === 'true' && state.aiRun) {
      const run = state.aiRun
      const scenarioData = state.aiPrompts?.scenarios?.[scenario]
      const list = scenarioData?.templates || run.templates || []
      run.templates = list
      const created = (id ? list.find(item => item.id === id) : list.filter(item => !item.isDefault).at(-1)) || null
      if (created) {
        run.templateId = created.id
        run.prompt = created.prompt
        run.notice = id ? `大纲已更新：${created.name}` : `已新增大纲：${created.name}`
      }
      run.templateSearch = ''
      run.templateView = ''
      run.templateEditId = ''
      run.error = ''
      renderAiRunModal()
      return
    }
    render()
  } catch (error) {
    errorBox.textContent = error.message || String(error)
    errorBox.hidden = false
    button.disabled = false
  }
}

async function resetAllAiPrompts() {
  if (state.aiPromptSaving) return
  state.aiPromptSaving = true
  state.aiPromptError = ''
  state.aiPromptMessage = ''
  render()
  try {
    const response = await fetch('/api/settings/ai/prompts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reset: true }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiStandardId = body.data.prompts?.standards?.[0]?.id || ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiPromptTab = 'intake'
    state.aiPromptDirty = false
    state.aiPromptMessage = '已恢复全部默认提示词。'
  } catch (error) {
    state.aiPromptError = error.message || String(error)
  } finally {
    state.aiPromptSaving = false
    render()
  }
}

function openCustomScenarioModal() {
  const roles = [['question', '题目/试卷原图'], ['student_answer', '学生作答/草稿'], ['correct_answer', '标准答案/评分标准'], ['score_sheet', '成绩单/得分统计'], ['chart', '统计图/错因图'], ['page', '试卷页面']]
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-scenario-modal"><form data-custom-scenario-form>
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">CUSTOM SCENARIO</div><div class="cuoti-modal-title">新增分析场景</div><div class="cuoti-modal-sub">保存后可在“场景提示词”里继续编辑。</div></div><button class="cuoti-close" type="button" data-close-custom-scenario aria-label="关闭">×</button></div>
    <div class="cuoti-ai-scenario-fields">
      <label class="cuoti-ai-scenario-field"><span>场景名称 <em>必填</em></span><input name="customLabel" placeholder="例如：单元测试讲评" autofocus></label>
      <label class="cuoti-ai-scenario-field"><span>一句话说明</span><input name="customDescription" placeholder="这个场景用来做什么"></label>
      <div class="cuoti-ai-scenario-field"><span>需要的图片</span><div class="cuoti-ai-role-options">${roles.map(([id, label]) => `<label><input type="checkbox" name="customRequires" value="${id}"><span>${label}</span></label>`).join('')}</div></div>
      <label class="cuoti-ai-scenario-field"><span>提示词模板 <em>必填</em></span><textarea name="customPrompt" rows="9" spellcheck="false" placeholder="场景：自定义分析。&#10;学生年级：{{grade}}&#10;题目：{{question}}&#10;图片清单：{{images}}&#10;&#10;请按以下标准分析并只返回 JSON：..."></textarea></label>
    </div>
    <p class="cuoti-ai-hint">支持 {{student}}、{{grade}}、{{question}}、{{answer}}、{{correctAnswer}}、{{note}}、{{data}}、{{images}} 等占位符。</p>
    <div class="cuoti-student-grade-error" data-custom-scenario-error hidden></div>
    <div class="cuoti-student-create-actions"><button class="cuoti-btn" type="button" data-close-custom-scenario>取消</button><button class="cuoti-btn cuoti-primary" type="submit">创建并保存</button></div>
  </form></div></div>`
}

function closeCustomScenarioModal() {
  modalRoot.innerHTML = ''
}

function setCustomScenarioError(message = '') {
  const box = modalRoot.querySelector('[data-custom-scenario-error]')
  if (!box) return
  box.textContent = message
  box.hidden = !message
}

async function createCustomScenario(form) {
  const label = String(form.querySelector('[name="customLabel"]')?.value || '').trim()
  const description = String(form.querySelector('[name="customDescription"]')?.value || '').trim()
  const prompt = String(form.querySelector('[name="customPrompt"]')?.value || '').trim()
  if (!label || !prompt) {
    setCustomScenarioError('先填场景名称和提示词')
    return
  }
  const requiresImages = Array.from(form.querySelectorAll('[name="customRequires"]:checked')).map(input => input.value)
  const id = `custom_${Date.now().toString(36)}`
  state.aiPrompts.scenarios[id] = {
    id,
    label,
    description: description || '自定义分析场景',
    requiresImages,
    temperature: 0.2,
    imageRoles: {},
    prompt,
    defaultPrompt: '',
    customized: true,
    custom: true,
  }
  state.aiPromptTab = id
  state.aiPromptDirty = true
  closeCustomScenarioModal()
  await saveAiPromptSettings(id)
}

function deleteAiScenario() {
  const current = state.aiPrompts?.scenarios?.[state.aiPromptTab]
  if (!current?.custom) return
  const scenarioId = state.aiPromptTab
  openConfirmDialog({
    title: `删除自定义场景「${current.label}」`,
    message: '删除后这个场景的自定义设置会被移除，已经生成的内容不受影响。',
    confirmLabel: '删除场景',
    onConfirm: async () => {
      const scenario = state.aiPrompts?.scenarios?.[scenarioId]
      if (!scenario?.custom) return
      delete state.aiPrompts.scenarios[scenarioId]
      state.aiPromptTab = 'intake'
      state.aiPromptDirty = true
      await saveAiPromptSettings('intake')
    },
  })
}

function localDateValue(date = new Date()) {
  return date.toLocaleDateString('sv-SE')
}

function reportStudentData() {
  const students = state.data?.students || []
  let student = students.find(item => item.name === state.reportStudent)
  if (!student && students.length) {
    student = students[0]
    state.reportStudent = student.name
  }
  return student || null
}

function reportCutoff(days) {
  if (days === 'all') return ''
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - Math.max(0, Number(days) - 1))
  return localDateValue(date)
}

function reportCandidates() {
  const student = reportStudentData()
  if (!student) return []
  const cutoff = reportCutoff(state.reportRange)
  return (student.cards || [])
    .filter(card => !cutoff || String(card.date || '') >= cutoff)
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
}

function reportConfidenceKey(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (raw === 'high' || raw === '高') return 'high'
  if (raw === 'low' || raw === '低') return 'low'
  return 'medium'
}

function reportConfidenceLabel(value) {
  return { high: '高', medium: '中', low: '低' }[reportConfidenceKey(value)]
}

function reportResultHtml(result) {
  if (!result) return ''
  const period = result.period || {}
  const metrics = Array.isArray(result.metrics) ? result.metrics : []
  const findings = Array.isArray(result.findings) ? result.findings : []
  const suggestions = Array.isArray(result.suggestions) ? result.suggestions : []
  const nextSteps = Array.isArray(result.next_steps) ? result.next_steps : []
  const unclear = Array.isArray(result.unclear) ? result.unclear : []
  return `<article class="cuoti-report-result">
    <header class="cuoti-report-doc-head">
      <div class="cuoti-report-doc-heading"><h2>${esc(result.title || '学习报告')}</h2><p class="cuoti-report-period">${esc(period.start || '')}${period.start || period.end ? ' 至 ' : ''}${esc(period.end || '')}</p></div>
      <span class="cuoti-report-confidence" data-level="${esc(reportConfidenceKey(result.confidence))}">置信度 ${esc(reportConfidenceLabel(result.confidence))}</span>
    </header>
    ${result.summary ? `<section class="cuoti-report-overview"><div class="cuoti-report-overview-label">阶段总览</div><p>${esc(result.summary)}</p></section>` : ''}
    ${metrics.length ? `<section class="cuoti-report-block"><div class="cuoti-report-block-head"><h3>关键指标</h3><span>${metrics.length} 项</span></div><div class="cuoti-report-metric-grid">${metrics.map(item => {
      const metric = item && typeof item === 'object' ? item : { label: '', value: item }
      const value = String(metric.value ?? '')
      const label = String(metric.label || '')
      return `<div class="cuoti-report-metric${value.length > 16 || label.length > 16 ? ' is-dense' : ''}"><span class="cuoti-report-metric-label">${esc(label)}</span><b class="cuoti-report-metric-value">${esc(value)}</b></div>`
    }).join('')}</div></section>` : ''}
    ${findings.length ? `<section class="cuoti-report-block"><div class="cuoti-report-block-head"><h3>主要发现</h3><span>${findings.length} 个</span></div><div class="cuoti-report-findings-list">${findings.map((item, index) => {
      const finding = item && typeof item === 'object' ? item : { title: item, detail: '', evidence: [] }
      return `<article class="cuoti-report-finding-card"><div class="cuoti-report-finding-no">${String(index + 1).padStart(2, '0')}</div><div class="cuoti-report-finding-body"><h4>${esc(finding.title || '')}</h4>${finding.detail ? `<p>${esc(finding.detail)}</p>` : ''}${Array.isArray(finding.evidence) && finding.evidence.length ? `<ul class="cuoti-report-evidence">${finding.evidence.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}</div></article>`
    }).join('')}</div></section>` : ''}
    ${(suggestions.length || nextSteps.length) ? `<div class="cuoti-report-advice-grid">
      ${suggestions.length ? `<section class="cuoti-report-advice"><h3>建议</h3><ul>${suggestions.map(item => `<li>${esc(item)}</li>`).join('')}</ul></section>` : ''}
      ${nextSteps.length ? `<section class="cuoti-report-advice"><h3>下一步</h3><ol>${nextSteps.map(item => `<li>${esc(item)}</li>`).join('')}</ol></section>` : ''}
    </div>` : ''}
    ${unclear.length ? `<section class="cuoti-report-unclear-card"><h3>不确定的点</h3><ul>${unclear.map(item => `<li>${esc(item)}</li>`).join('')}</ul></section>` : ''}
  </article>`
}

async function loadSavedReports(force = false) {
  if (state.savedReportsLoading || (!force && state.savedReports !== null)) return
  state.savedReportsLoading = true
  state.savedReportsError = ''
  if (state.view === 'report' || state.view === 'reportHistory') render()
  try {
    const response = await fetch('/api/reports/saved', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.savedReports = Array.isArray(body.data) ? body.data : []
  } catch (error) {
    state.savedReportsError = error.message || String(error)
  } finally {
    state.savedReportsLoading = false
    if (state.view === 'report' || state.view === 'reportHistory') render()
  }
}

function reportSavedTime(value) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

function reportHistoryPageHtml() {
  const allReports = state.savedReports || []
  if (state.savedReportsLoading && state.savedReports === null) return '<div class="cuoti-report-history-page"><div class="cuoti-loading">正在读取报告历史…</div></div>'
  const reports = filteredReportHistory()
  return `<div class="cuoti-report-history-page">
    <div class="cuoti-history-tip">查看弹窗只显示报告内容；修改、导出 PDF、删除请使用列表右侧按钮。</div>
    ${state.savedReportsError ? `<div class="cuoti-error cuoti-history-error">${esc(state.savedReportsError)} <button class="cuoti-btn" type="button" data-report-saved-retry>重试</button></div>` : ''}
    <div class="cuoti-report-history-head"><span>共 ${allReports.length} 份报告</span></div>
    ${historyFiltersHtml('report', '搜索报告名称、学生、周期、报告内容…', reports.length, allReports.length)}
    <div id="report-history-list">${reportHistoryListHtml(reports, allReports.length)}</div>
  </div>`
}

function loadSavedReport(id, options = {}) {
  const report = (state.savedReports || []).find(item => item._id === id)
  if (!report || !(state.data?.students || []).some(item => item.name === report.student)) return
  state.reportStudent = report.student
  state.reportRange = ['7', '14', '30', 'all'].includes(String(report.range)) ? String(report.range) : '30'
  state.reportKey = `${state.reportStudent}|${state.reportRange}`
  state.reportSelected = Array.isArray(report.cardIds) ? [...report.cardIds] : []
  state.reportResult = {
    result: report.data || {},
    count: Math.max(0, Number(report.count) || 0),
    start: report.period?.start || report.data?.period?.start || '',
    end: report.period?.end || report.data?.period?.end || '',
    studentName: report.student,
    range: state.reportRange,
    cardIds: Array.isArray(report.cardIds) ? [...report.cardIds] : [],
    savedReportId: report._id,
    savedAt: report.updatedAt || '',
    dirty: false,
  }
  state.reportMessage = ''
  state.reportError = ''
  render()
  if (options.export) {
    state.reportViewerOpen = false
    exportReportPdf()
  } else if (options.edit) {
    state.reportViewerOpen = false
    openReportEditor()
  } else {
    state.reportViewerOpen = true
    refreshReportViewerModal()
  }
}

function requestDeleteSavedReport(id) {
  if (!id || state.reportDeletePending) return
  const report = (state.savedReports || []).find(item => item._id === id)
  const title = report?.title || state.reportResult?.result?.title || '这份报告'
  openConfirmDialog({
    title: '删除报告',
    message: `确定删除报告「${title}」吗？删除后无法恢复。`,
    confirmLabel: '删除报告',
    onConfirm: () => deleteSavedReport(id),
  })
}

async function deleteSavedReport(id) {
  if (!id || state.reportDeletePending) return
  state.reportDeletePending = id
  render()
  refreshReportViewerModal()
  try {
    const response = await fetch(`/api/reports/saved?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.savedReports = (state.savedReports || []).filter(item => item._id !== id)
    state.savedReportsError = ''
    state.reportError = ''
    state.reportMessage = ''
    if (state.reportResult?.savedReportId === id) {
      state.reportResult = null
      if (state.reportViewerOpen) closeReportViewer()
    }
  } catch (error) {
    if (state.reportViewerOpen) state.reportError = error.message || String(error)
    else state.savedReportsError = error.message || String(error)
  } finally {
    state.reportDeletePending = ''
    render()
    refreshReportViewerModal()
  }
}

function captureReportGeneratorState() {
  const clone = value => {
    if (value === null || value === undefined) return value
    try { return JSON.parse(JSON.stringify(value)) } catch { return value }
  }
  state.reportGenerator = {
    student: state.reportStudent,
    range: state.reportRange,
    key: state.reportKey,
    selected: Array.isArray(state.reportSelected) ? [...state.reportSelected] : [],
    result: clone(state.reportResult),
    message: state.reportMessage,
    error: state.reportError,
  }
}

function restoreReportGeneratorState() {
  const snapshot = state.reportGenerator
  if (!snapshot) return
  const clone = value => {
    if (value === null || value === undefined) return value
    try { return JSON.parse(JSON.stringify(value)) } catch { return value }
  }
  state.reportStudent = snapshot.student || ''
  state.reportRange = ['7', '14', '30', 'all'].includes(String(snapshot.range)) ? String(snapshot.range) : '30'
  state.reportKey = snapshot.key || ''
  state.reportSelected = Array.isArray(snapshot.selected) ? [...snapshot.selected] : []
  state.reportResult = clone(snapshot.result)
  state.reportMessage = snapshot.message || ''
  state.reportError = snapshot.error || ''
}

function reportPageHtml() {
  const student = reportStudentData()
  if (!student) return '<div class="cuoti-empty-mini">还没有学生，先到“学生”页点“+ 新学生”添加。</div>'
  const key = `${student.name}|${state.reportRange}`
  if (state.reportKey !== key) {
    state.reportKey = key
    state.reportSelected = reportCandidates().map(card => card.relPath)
    state.reportResult = null
  }
  const candidates = reportCandidates()
  const selected = new Set(state.reportSelected)
  const selectedCount = candidates.filter(card => selected.has(card.relPath)).length
  const rangeLabel = state.reportRange === 'all' ? '全部时间' : `最近 ${state.reportRange} 天`
  const currentReport = state.reportResult
  return `<div class="cuoti-report-page">
    <div class="cuoti-history-tip">选择学生与时间范围，勾选要分析的错题后生成报告。生成结果可直接编辑、保存或导出 PDF。</div>
    <div class="cuoti-report-layout">
      <section class="cuoti-report-pick">
        <header class="cuoti-report-section-head">
          <div><span class="cuoti-report-section-kicker">01 · 分析范围</span><h3>选择错题</h3></div>
          <span class="cuoti-report-range-count">${selectedCount} / ${candidates.length} 已选</span>
        </header>
        <div class="cuoti-report-filters">
          <label class="cuoti-report-field"><span>学生</span><select data-report-student>${state.data.students.map(item => `<option value="${esc(item.name)}"${item.name === student.name ? ' selected' : ''}>${esc(item.name)} · ${esc(item.grade)}</option>`).join('')}</select></label>
          <label class="cuoti-report-field"><span>时间范围</span><select data-report-range><option value="7"${state.reportRange === '7' ? ' selected' : ''}>最近 7 天</option><option value="14"${state.reportRange === '14' ? ' selected' : ''}>最近 14 天</option><option value="30"${state.reportRange === '30' ? ' selected' : ''}>最近 30 天</option><option value="all"${state.reportRange === 'all' ? ' selected' : ''}>全部时间</option></select></label>
        </div>
        <div class="cuoti-report-list-head"><div><b>错题范围</b><span>${esc(student.name)} · ${rangeLabel} · ${candidates.length} 道</span></div><button class="cuoti-btn cuoti-report-all" type="button" data-report-all>${selectedCount === candidates.length && candidates.length ? '取消全选' : '全选'}</button></div>
        <div class="cuoti-report-card-list">${candidates.length ? candidates.map(card => `<label class="cuoti-report-card-item"><input type="checkbox" data-report-card value="${esc(card.relPath)}"${selected.has(card.relPath) ? ' checked' : ''}><span><b>${esc(card.topic || '未分类')}</b><small>${esc(card.date || '')}${card.point ? ` · ${esc(card.point)}` : ''}${card.cause ? ` · ${esc(card.cause)}` : ''}</small></span></label>`).join('') : '<div class="cuoti-student-picker-empty">这个时间范围内没有错题，换一个时间范围或学生。</div>'}</div>
        <div class="cuoti-report-generate"><div><b>已选 ${selectedCount} 道</b><span>${selectedCount ? '将用这些错题生成报告' : '先勾选至少一道错题'}</span></div><button class="cuoti-btn cuoti-primary" type="button" data-report-generate${selectedCount ? '' : ' disabled'}>用 AI 生成报告</button></div>
      </section>
      <section class="cuoti-report-preview">
        ${state.reportError ? `<div class="cuoti-error cuoti-report-action-message">${esc(state.reportError)}</div>` : ''}
        ${currentReport ? reportResultHtml(currentReport.result) : `<div class="cuoti-report-placeholder"><div class="cuoti-report-placeholder-icon" aria-hidden="true">AI</div><h3>等待生成报告</h3><p>在左侧选好范围与错题，点击“用 AI 生成报告”。</p><div class="cuoti-report-placeholder-steps"><span><b>01</b>选范围</span><span><b>02</b>勾错题</span><span><b>03</b>生成</span></div></div>`}
        ${currentReport ? `<div class="cuoti-report-result-meta">基于 ${currentReport.count} 道错题${(currentReport.start || currentReport.end) ? ` · ${esc(currentReport.start || '')}${currentReport.end ? ` 至 ${esc(currentReport.end)}` : ''}` : ''}</div>` : ''}
        ${currentReport ? reportResultToolbarHtml(currentReport) : ''}
      </section>
    </div>
  </div>`
}

function reportResultToolbarHtml(currentReport, options = {}) {
  const canSaveReport = Array.isArray(state.data?.similarQuestions)
  const showSave = !currentReport.savedReportId || currentReport.dirty || state.reportSaving
  const statusText = currentReport.dirty ? '有未保存的修改' : currentReport.savedReportId ? '已保存' : '尚未保存'
  return `<div class="cuoti-report-result-toolbar">
    ${statusText ? `<div class="cuoti-report-toolbar-status" data-dirty="${currentReport.dirty ? 'true' : 'false'}">${statusText}</div>` : ''}
    <div class="cuoti-report-toolbar-actions">
      <button class="cuoti-btn" type="button" data-report-edit>编辑报告</button>
      ${showSave ? `<button class="cuoti-btn" type="button" data-report-save${!canSaveReport || state.reportSaving ? ' disabled' : ''} title="${canSaveReport ? '保存报告' : '保存报告需要 MongoDB'}">${state.reportSaving ? '保存中…' : currentReport.savedReportId ? '保存修改' : '保存报告'}</button>` : ''}
      <button class="cuoti-btn" type="button" data-report-export${state.reportExporting ? ' disabled' : ''}>${state.reportExporting ? '导出中…' : '导出 PDF'}</button>
      ${options.allowDelete && currentReport.savedReportId ? `<button class="cuoti-btn cuoti-history-delete-btn" type="button" data-report-delete="${esc(currentReport.savedReportId)}" ${state.reportDeletePending === currentReport.savedReportId ? 'disabled' : ''}>${state.reportDeletePending === currentReport.savedReportId ? '删除中…' : '删除报告'}</button>` : ''}
    </div>
  </div>`
}

function reportViewerModalHtml() {
  const currentReport = state.reportResult
  if (!currentReport?.result) return ''
  const savedReportView = Boolean(currentReport.savedReportId)
  return `<div class="cuoti-backdrop"><section class="cuoti-modal cuoti-report-viewer-modal" role="dialog" aria-modal="true" aria-label="查看报告">
    <header class="cuoti-modal-viewer-head">
      <div><div class="cuoti-modal-kicker">${savedReportView ? 'SAVED REPORT' : 'AI REPORT'}</div><div class="cuoti-modal-title">查看报告</div><div class="cuoti-modal-sub">${esc(currentReport.studentName || '')} · 基于 ${currentReport.count} 道错题</div></div>
      <button class="cuoti-close" type="button" data-close-report-viewer aria-label="关闭">×</button>
    </header>
    ${savedReportView ? '' : reportResultToolbarHtml(currentReport, { allowDelete: true })}
    ${state.reportError ? `<div class="cuoti-error cuoti-report-action-message">${esc(state.reportError)}</div>` : ''}
    ${state.reportMessage ? `<div class="cuoti-report-action-success">${esc(state.reportMessage)}</div>` : ''}
    <div class="cuoti-report-viewer-body">
      <div class="cuoti-report-view-sheet">${reportResultHtml(currentReport.result)}</div>
      <div class="cuoti-report-view-meta">学生：${esc(currentReport.studentName || '')} · 基于 ${currentReport.count} 道错题 · ${esc(currentReport.start || '')}${currentReport.end ? ` 至 ${esc(currentReport.end)}` : ''}</div>
    </div>
  </section></div>`
}

function refreshReportViewerModal() {
  if (state.reportViewerOpen) modalRoot.innerHTML = reportViewerModalHtml()
}

function closeReportViewer() {
  state.reportViewerOpen = false
  modalRoot.innerHTML = ''
}

function reportEditorMetricRow(item = {}) {
  const metric = item && typeof item === 'object' ? item : { label: '', value: item }
  return `<div class="cuoti-report-edit-row" data-report-metric-row>
    <input data-report-metric-label value="${esc(metric.label || '')}" placeholder="指标名称" aria-label="指标名称">
    <textarea data-report-metric-value rows="2" placeholder="指标值" aria-label="指标值">${esc(metric.value ?? '')}</textarea>
    <button class="cuoti-btn" type="button" data-report-metric-remove>移除</button>
  </div>`
}

function reportEditorFindingRow(item = {}) {
  const finding = item && typeof item === 'object' ? item : { title: item, detail: '', evidence: [] }
  const evidence = Array.isArray(finding.evidence) ? finding.evidence.join('\n') : String(finding.evidence || '')
  return `<div class="cuoti-report-finding-edit" data-report-finding-row>
    <div class="cuoti-report-finding-edit-head"><span>主要发现</span><button class="cuoti-btn" type="button" data-report-finding-remove>移除</button></div>
    <label class="cuoti-report-edit-field"><span>标题</span><input data-report-finding-title value="${esc(finding.title || '')}" placeholder="发现标题"></label>
    <label class="cuoti-report-edit-field"><span>说明</span><textarea data-report-finding-detail rows="3" placeholder="具体说明">${esc(finding.detail || '')}</textarea></label>
    <label class="cuoti-report-edit-field"><span>证据（每行一条）</span><textarea data-report-finding-evidence rows="3" placeholder="支撑这个发现的证据">${esc(evidence)}</textarea></label>
  </div>`
}

function openReportEditor() {
  const current = state.reportResult
  if (!current?.result) return
  state.reportViewerOpen = false
  const result = current.result
  const period = result.period || {}
  const confidence = reportConfidenceKey(result.confidence)
  const metrics = Array.isArray(result.metrics) ? result.metrics : []
  const findings = Array.isArray(result.findings) ? result.findings : []
  const lines = value => Array.isArray(value) ? value.join('\n') : String(value || '')
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-report-edit-modal"><form class="cuoti-report-edit-form" data-report-edit-form>
    <header class="cuoti-report-edit-head">
      <div><div class="cuoti-modal-kicker">EDIT REPORT</div><div class="cuoti-modal-title">编辑报告</div><div class="cuoti-modal-sub">标题、总览、指标、发现、建议和下一步都可以修改；已保存的报告应用后会自动更新，新报告仍需在报告页保存。</div></div>
      <button class="cuoti-close" type="button" data-close-report-edit aria-label="关闭">×</button>
    </header>
    <div class="cuoti-report-edit-body">
      <div class="cuoti-report-edit-grid cuoti-report-edit-grid-2">
        <label class="cuoti-report-edit-field"><span>报告标题</span><input name="reportTitle" value="${esc(result.title || '')}" placeholder="学习报告标题"></label>
        <label class="cuoti-report-edit-field"><span>置信度</span><select name="reportConfidence">${[['high', '高'], ['medium', '中'], ['low', '低']].map(([value, label]) => `<option value="${value}"${value === confidence ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      </div>
      <div class="cuoti-report-edit-grid cuoti-report-edit-grid-2">
        <label class="cuoti-report-edit-field"><span>开始日期</span><input name="reportPeriodStart" value="${esc(period.start || '')}" placeholder="例如 2026-10-14"></label>
        <label class="cuoti-report-edit-field"><span>结束日期</span><input name="reportPeriodEnd" value="${esc(period.end || '')}" placeholder="例如 2026-12-17"></label>
      </div>
      <label class="cuoti-report-edit-field"><span>阶段总览</span><textarea name="reportSummary" rows="5" placeholder="这段时间的整体情况">${esc(result.summary || '')}</textarea></label>
      <section class="cuoti-report-edit-section">
        <div class="cuoti-report-edit-section-head"><div><b>关键指标</b><small>每项由名称和值组成；内容长也会自动换行</small></div><button class="cuoti-btn" type="button" data-report-metric-add>+ 添加指标</button></div>
        <div class="cuoti-report-edit-list" data-report-metrics-editor>${metrics.length ? metrics.map(reportEditorMetricRow).join('') : reportEditorMetricRow()}</div>
      </section>
      <section class="cuoti-report-edit-section">
        <div class="cuoti-report-edit-section-head"><div><b>主要发现</b><small>可以补充或修改证据</small></div><button class="cuoti-btn" type="button" data-report-finding-add>+ 添加发现</button></div>
        <div class="cuoti-report-edit-list" data-report-findings-editor>${findings.map(reportEditorFindingRow).join('')}</div>
      </section>
      <label class="cuoti-report-edit-field"><span>建议（每行一条）</span><textarea name="reportSuggestions" rows="5" placeholder="给老师 / 学生的可执行建议">${esc(lines(result.suggestions))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>下一步（每行一条）</span><textarea name="reportNextSteps" rows="5" placeholder="接下来要做什么">${esc(lines(result.next_steps))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>不确定的点（每行一条）</span><textarea name="reportUnclear" rows="4" placeholder="样本不足或无法判断的地方">${esc(lines(result.unclear))}</textarea></label>
    </div>
    <footer class="cuoti-report-edit-footer"><button class="cuoti-btn" type="button" data-close-report-edit>取消</button><button class="cuoti-btn cuoti-primary" type="submit">应用修改</button></footer>
  </form></div></div>`
}

function closeReportEditor() {
  modalRoot.innerHTML = ''
}

function saveReportEditForm(form) {
  const current = state.reportResult
  if (!current?.result) return
  const base = current.result
  const shouldAutoSave = Boolean(current.savedReportId)
  const text = selector => String(form.querySelector(selector)?.value ?? '').trim()
  const lines = selector => text(selector).split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  const metrics = [...form.querySelectorAll('[data-report-metric-row]')].map(row => ({
    label: String(row.querySelector('[data-report-metric-label]')?.value || '').trim(),
    value: String(row.querySelector('[data-report-metric-value]')?.value || '').trim(),
  })).filter(item => item.label || item.value)
  const findings = [...form.querySelectorAll('[data-report-finding-row]')].map(row => ({
    title: String(row.querySelector('[data-report-finding-title]')?.value || '').trim(),
    detail: String(row.querySelector('[data-report-finding-detail]')?.value || '').trim(),
    evidence: String(row.querySelector('[data-report-finding-evidence]')?.value || '').split(/\r?\n/).map(item => item.trim()).filter(Boolean),
  })).filter(item => item.title || item.detail || item.evidence.length)
  const nextResult = {
    ...base,
    title: text('[name="reportTitle"]') || base.title || '学习报告',
    confidence: form.querySelector('[name="reportConfidence"]')?.value || 'medium',
    period: { ...(base.period || {}), start: text('[name="reportPeriodStart"]'), end: text('[name="reportPeriodEnd"]') },
    summary: text('[name="reportSummary"]'),
    metrics,
    findings,
    suggestions: lines('[name="reportSuggestions"]'),
    next_steps: lines('[name="reportNextSteps"]'),
    unclear: lines('[name="reportUnclear"]'),
  }
  state.reportResult = {
    ...current,
    result: nextResult,
    start: nextResult.period.start,
    end: nextResult.period.end,
    dirty: true,
  }
  state.reportMessage = ''
  state.reportError = ''
  modalRoot.innerHTML = ''
  render()
  if (shouldAutoSave) saveReportToLibrary('修改已保存')
}

async function saveReportToLibrary(message = '报告已保存') {
  const current = state.reportResult
  if (!current || state.reportSaving) return
  if (!Array.isArray(state.data?.similarQuestions)) {
    state.reportError = '保存报告需要 MongoDB'
    render()
    refreshReportViewerModal()
    return
  }
  state.reportSaving = true
  state.reportError = ''
  state.reportMessage = ''
  render()
  refreshReportViewerModal()
  try {
    const response = await fetch('/api/reports/saved', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: current.savedReportId || undefined,
        student: current.studentName || state.reportStudent || '',
        range: current.range || state.reportRange,
        count: current.count || 0,
        start: current.start || current.result?.period?.start || '',
        end: current.end || current.result?.period?.end || '',
        cardIds: current.cardIds || [],
        result: current.result,
      }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const saved = body.data
    state.savedReports = [saved, ...(state.savedReports || []).filter(item => item._id !== saved._id)]
      .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
    state.reportResult = {
      ...current,
      result: saved.data || current.result,
      savedReportId: saved._id,
      savedAt: saved.updatedAt || '',
      dirty: false,
    }
    state.reportMessage = message
  } catch (error) {
    state.reportError = error.message || String(error)
  } finally {
    state.reportSaving = false
    render()
    refreshReportViewerModal()
  }
}

async function reportExportHtml() {
  const current = state.reportResult
  if (!current?.result) throw new Error('还没有可导出的报告')
  const css = await fetch('/styles.css', { cache: 'no-store' }).then(response => response.text())
  const result = current.result
  const period = result.period || {}
  const meta = [
    current.studentName || state.reportStudent,
    current.count ? `基于 ${current.count} 道错题` : '',
    period.start || current.start,
    period.end || current.end,
  ].filter(Boolean).join(' · ')
  const title = String(result.title || '学习报告')
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <base href="${location.origin}/">
  <title>${esc(title)}</title>
  <style>${css}</style>
  <style>
    html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
    body { margin: 0; padding: 30px 34px; color: #202733; }
    .cuoti-report-pdf { max-width: 920px; margin: 0 auto; }
    .cuoti-report-pdf-meta { margin-bottom: 16px; color: #706b62; font-size: 12px; line-height: 1.6; }
    .cuoti-report-result { color: #202733; }
    .cuoti-report-metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
    .cuoti-report-block, .cuoti-report-finding-card, .cuoti-report-advice, .cuoti-report-overview, .cuoti-report-unclear-card { break-inside: avoid; }
  </style>
</head>
<body><main class="cuoti-report-pdf"><div class="cuoti-report-pdf-meta">${esc(meta)}</div>${reportResultHtml(result)}</main></body>
</html>`
}

async function exportReportPdf() {
  const current = state.reportResult
  if (!current || state.reportExporting) return
  const baseTitle = String(current.result?.title || '学习报告').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) || '学习报告'
  const name = `${baseTitle}.pdf`
  let handle = null
  if (!window.CuotiAndroid && typeof window.showSaveFilePicker === 'function') {
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'PDF 文件', accept: { 'application/pdf': ['.pdf'] } }],
      })
    } catch (error) {
      if (error?.name === 'AbortError') return
      state.reportError = error.message || String(error)
      render()
      refreshReportViewerModal()
      return
    }
  }
  state.reportExporting = true
  state.reportError = ''
  state.reportMessage = ''
  render()
  refreshReportViewerModal()
  try {
    const html = await reportExportHtml()
    const response = await fetch('/api/export/pdf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html, filename: name }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `HTTP ${response.status}`)
    }
    const blob = await response.blob()
    if (window.CuotiAndroid && typeof window.CuotiAndroid.saveFile === 'function') {
      const base64 = await blobToBase64(blob)
      if (base64.length > 500000 && typeof window.CuotiAndroid.startFile === 'function') {
        window.CuotiAndroid.startFile(name)
        for (let offset = 0; offset < base64.length; offset += 240000) {
          window.CuotiAndroid.appendFile(base64.slice(offset, offset + 240000))
        }
        window.CuotiAndroid.finishFile()
      } else {
        window.CuotiAndroid.saveFile(base64, name)
      }
    } else if (handle) {
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } else {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    }
    state.reportMessage = 'PDF 已导出'
  } catch (error) {
    state.reportError = error.message || String(error)
  } finally {
    state.reportExporting = false
    render()
    refreshReportViewerModal()
  }
}

function templatePreview(prompt, length = 96) {
  const text = String(prompt || '').replace(/\s+/g, ' ').trim()
  return text ? (text.length > length ? `${text.slice(0, length)}…` : text) : '（空模板）'
}

function composePromptWithStandard(template, standard) {
  const text = String(template || '')
  const value = String(standard || '')
  if (/\{\{\s*standard\s*\}\}/.test(text)) {
    return text.replace(/\{\{\s*standard\s*\}\}/g, () => value)
  }
  return value ? `${value}\n\n${text}` : text
}

function composeRunPrompt(run) {
  const standard = (run.standards || []).find(item => item.id === run.standardId)?.value || ''
  return composePromptWithStandard(run.prompt, standard)
}

function refreshAiPromptPreview() {
  const preview = modalRoot.querySelector('[data-ai-final-preview]')
  if (preview && state.aiRun) preview.textContent = composeRunPrompt(state.aiRun)
}

function settingsPreviewStandard() {
  const standards = state.aiPrompts?.standards || []
  const scenario = state.aiPromptTab
  const available = standards.filter(item => item.scenario === scenario || item.scenario === 'all')
  const defaultId = state.aiPrompts?.scenarioDefaults?.[scenario]
  if (state.aiStandardEditing || state.aiStandardViewing) {
    return available.find(item => item.id === state.aiStandardId) || available.find(item => item.id === defaultId) || available[0] || null
  }
  return available.find(item => item.id === defaultId) || available[0] || null
}

function settingsEditingOutline() {
  if (!state.aiOutlineEditing) return null
  const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
  return scenario?.templates?.find(item => item.id === state.aiOutlineId) || null
}

function settingsViewingOutline() {
  if (!state.aiOutlineViewing) return null
  const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
  return scenario?.templates?.find(item => item.id === state.aiOutlineId) || null
}

function settingsPreviewPrompt() {
  const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
  const outline = settingsEditingOutline()
  if (outline && outline.prompt !== undefined) return outline.prompt
  const viewed = settingsViewingOutline()
  if (viewed && viewed.prompt !== undefined) return viewed.prompt
  if (String(scenario?.prompt || '').trim()) return scenario.prompt
  return scenario?.templates?.[0]?.prompt || ''
}

function settingsFinalPromptText() {
  const standard = settingsPreviewStandard()
  return composePromptWithStandard(settingsPreviewPrompt(), standard?.value || '')
}

function refreshSettingsPromptPreview() {
  const preview = document.querySelector('[data-ai-settings-final-preview]')
  if (preview) preview.textContent = settingsFinalPromptText()
}

function renderAiRunModal() {
  const run = state.aiRun
  if (!run) return
  const placeholders = ['standard', 'student', 'grade', 'question', 'answer', 'correctAnswer', 'note', 'point', 'cause', 'source', 'count', 'start', 'end', 'topics', 'data', 'images']
  const standardQuery = (run.standards?.length || 0) > 2 ? String(run.standardSearch || '').trim().toLowerCase() : ''
  const visibleStandards = (run.standards || []).filter(standard => (
    !standardQuery || [standard.name, standard.value].join(' ').toLowerCase().includes(standardQuery)
  ))
  const templateQuery = (run.templates?.length || 0) > 2 ? String(run.templateSearch || '').trim().toLowerCase() : ''
  const visibleTemplates = (run.templates || []).filter(template => (
    !templateQuery || [template.name, template.prompt].join(' ').toLowerCase().includes(templateQuery)
  ))
  const viewingStandard = (run.standards || []).find(standard => standard.id === run.standardView) || null
  const viewingTemplate = (run.templates || []).find(template => template.id === run.templateView) || null
  const standardEditing = (run.standards || []).find(standard => standard.id === run.standardEditId) || null
  const templateEditing = (run.templates || []).find(template => template.id === run.templateEditId) || null
  const runDefaultStandardId = state.aiPrompts?.scenarioDefaults?.[run.scenario] || ''
  const previewOpen = Boolean(run.previewOpen)
  const finalPrompt = composeRunPrompt(run)
  const currentConfig = (run.configs || []).find(config => config.id === run.configId) || run.configs?.[0] || null
  const standardCard = (standard) => `<article class="cuoti-ai-standard-card" data-ai-run-standard="${esc(standard.id)}" data-active="${standard.id === run.standardId ? 'true' : 'false'}"><span class="cuoti-ai-standard-top"><b>${esc(standard.name)}</b>${standard.isDefault ? '<span class="cuoti-ai-current">本场景默认</span>' : ''}</span><span class="cuoti-ai-template-preview">${esc(templatePreview(standard.value, 160))}</span><span class="cuoti-ai-template-radio">${standard.id === run.standardId ? '已选中' : '选择'}</span>${standard.isDefault ? '' : `<span class="cuoti-ai-standard-actions"><button type="button" data-ai-run-edit-standard="${esc(standard.id)}">编辑</button><button type="button" class="cuoti-ai-danger" data-ai-run-delete-standard="${esc(standard.id)}">删除</button></span>`}</article>`
  const outlineCard = (template) => `<article class="cuoti-ai-standard-card" data-ai-run-template="${esc(template.id)}" data-active="${template.id === run.templateId ? 'true' : 'false'}"><span class="cuoti-ai-standard-top"><b>${esc(template.name)}</b>${template.isDefault ? '<span class="cuoti-ai-current">本场景默认</span>' : ''}</span><span class="cuoti-ai-template-preview">${esc(templatePreview(template.prompt, 160))}</span><span class="cuoti-ai-template-radio">${template.id === run.templateId ? '已选中' : '选择'}</span>${template.isDefault ? '' : `<span class="cuoti-ai-standard-actions"><button type="button" data-ai-run-edit-template="${esc(template.id)}">编辑</button><button type="button" class="cuoti-ai-danger" data-ai-run-delete-template="${esc(template.id)}">删除</button></span>`}</article>`
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-run-modal"><form data-ai-run-form>
    <div class="cuoti-ai-run-head"><div class="cuoti-ai-run-head-copy"><div class="cuoti-ai-run-kicker">AI 分析</div><div class="cuoti-ai-run-title">${esc(run.title || 'AI 分析')}</div><div class="cuoti-ai-run-sub">${esc(run.context?.label || run.description || '')}</div></div><button class="cuoti-close" type="button" data-close-ai-run aria-label="关闭">×</button></div>
    <div class="cuoti-ai-run-fields">
      <div class="cuoti-ai-run-field cuoti-ai-run-config-field">
        <span>模型配置 <small>只对这一次分析生效，默认使用当前配置</small></span>
        <div class="cuoti-ai-select" data-ai-run-config-dropdown>
          <button class="cuoti-ai-select-trigger" type="button" data-ai-run-config-toggle aria-haspopup="listbox" aria-expanded="${run.configMenuOpen ? 'true' : 'false'}"${currentConfig ? '' : ' disabled'}>
            <span class="cuoti-ai-select-value">
              <span class="cuoti-ai-select-name">${esc(currentConfig?.name || '还没有模型配置')}</span>
              ${currentConfig ? `<span class="cuoti-ai-select-meta">${esc(currentConfig.model || '未填模型')}${currentConfig.active ? ' · 当前使用' : ''}</span>` : ''}
            </span>
            <span class="cuoti-ai-select-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
          </button>
          ${run.configMenuOpen && (run.configs || []).length ? `<div class="cuoti-ai-select-menu" role="listbox">${run.configs.map(config => `<button type="button" class="cuoti-ai-select-option" data-ai-run-config-option="${esc(config.id)}" role="option" aria-selected="${config.id === currentConfig?.id ? 'true' : 'false'}" data-selected="${config.id === currentConfig?.id ? 'true' : 'false'}"><span class="cuoti-ai-select-option-copy"><span class="cuoti-ai-select-option-name">${esc(config.name)}</span><span class="cuoti-ai-select-option-meta">${esc(config.model || '未填模型')}${config.active ? ' · 当前使用' : ''}</span></span><span class="cuoti-ai-select-option-check">${config.id === currentConfig?.id ? '✓' : ''}</span></button>`).join('')}</div>` : ''}
        </div>
      </div>
      <div class="cuoti-ai-run-workspace">
        <section class="cuoti-ai-run-pane">
          <div class="cuoti-ai-run-pane-head"><div><b>分析标准</b><span>点卡片查看；确认后点“使用这个标准”</span></div><div class="cuoti-ai-run-pane-tools"><span>${run.standards?.length || 0} 套</span><button class="cuoti-btn" type="button" data-ai-run-new-standard>+ 新增标准</button></div></div>
          ${run.standards?.length > 2 ? `<div class="cuoti-ai-standard-search"><input type="search" data-ai-run-standard-search value="${esc(run.standardSearch || '')}" placeholder="搜索标准名称 / 内容" aria-label="搜索分析标准"></div>` : ''}
          <div class="cuoti-ai-run-pool">${visibleStandards.map(standardCard).join('')}${!visibleStandards.length ? `<div class="cuoti-ai-standard-empty">${run.standards?.length ? '没有匹配的分析标准' : '标准池为空，请到“AI 设置”添加标准'}</div>` : ''}</div>
          ${!standardEditing && viewingStandard ? `<div class="cuoti-ai-run-viewer"><div class="cuoti-ai-run-viewer-head"><div><b>查看：${esc(viewingStandard.name)}</b><span>完整内容；确认后用于这次分析</span></div><div class="cuoti-ai-run-viewer-actions"><button class="cuoti-btn" type="button" data-ai-run-use-standard="${esc(viewingStandard.id)}"${viewingStandard.id === run.standardId ? ' disabled' : ''}>${viewingStandard.id === run.standardId ? '已选中' : '使用这个标准'}</button><button class="cuoti-btn" type="button" data-ai-run-view-close="standard">关闭</button></div></div><pre>${esc(viewingStandard.value || '')}</pre></div>` : ''}
          ${standardEditing ? `<div class="cuoti-ai-standard-editor"><div class="cuoti-ai-config-editor-head"><div><b>编辑：${esc(standardEditing.name)}</b><span>修改后点“保存标准”才会写入配置；这个标准会插入提示词的 {{standard}} 位置</span></div>${standardEditing.id === runDefaultStandardId ? '<span class="cuoti-ai-editing-badge">本场景默认</span>' : ''}</div><label class="cuoti-ai-field cuoti-ai-standard-name"><span>标准名称</span><input data-ai-run-standard-name value="${esc(run.standardEditName || '')}" placeholder="例如：严格标准 / 宽松标准"></label><textarea class="cuoti-ai-textarea cuoti-ai-global-text" data-ai-run-standard-value rows="10" spellcheck="false">${esc(run.standardEditValue || '')}</textarea><div class="cuoti-ai-actions"><button class="cuoti-btn cuoti-primary" type="button" data-ai-run-save-standard>保存标准</button><button class="cuoti-btn" type="button" data-ai-run-close-standard-edit>关闭编辑</button></div></div>` : ''}
        </section>
        <section class="cuoti-ai-run-pane">
          <div class="cuoti-ai-run-pane-head"><div><b>提示词大纲</b><span>点卡片查看；确认后点“使用这个大纲”</span></div><div class="cuoti-ai-run-pane-tools"><span>${run.templates.length} 个</span><button class="cuoti-btn" type="button" data-ai-run-new-outline>+ 新增大纲</button></div></div>
          ${run.templates.length > 2 ? `<div class="cuoti-ai-standard-search"><input type="search" data-ai-run-template-search value="${esc(run.templateSearch || '')}" placeholder="搜索大纲名称 / 内容" aria-label="搜索提示词大纲"></div>` : ''}
          <div class="cuoti-ai-run-pool">${visibleTemplates.map(outlineCard).join('')}${!visibleTemplates.length ? '<div class="cuoti-ai-standard-empty">没有匹配的提示词大纲</div>' : ''}</div>
          ${!templateEditing && viewingTemplate ? `<div class="cuoti-ai-run-viewer"><div class="cuoti-ai-run-viewer-head"><div><b>查看：${esc(viewingTemplate.name)}</b><span>完整大纲；确认后用于这次分析</span></div><div class="cuoti-ai-run-viewer-actions"><button class="cuoti-btn" type="button" data-ai-run-use-template="${esc(viewingTemplate.id)}"${viewingTemplate.id === run.templateId ? ' disabled' : ''}>${viewingTemplate.id === run.templateId ? '已选中' : '使用这个大纲'}</button><button class="cuoti-btn" type="button" data-ai-run-view-close="template">关闭</button></div></div><pre>${esc(viewingTemplate.prompt || '')}</pre></div>` : ''}
          ${templateEditing ? `<div class="cuoti-ai-outline-editor"><div class="cuoti-ai-config-editor-head"><div><b>编辑：${esc(templateEditing.name)}</b><span>修改后点“保存大纲”才会写入配置；这个大纲会和选中的分析标准组合成最终提示词</span></div></div><label class="cuoti-ai-field"><span>大纲名称</span><input data-ai-run-template-edit-name value="${esc(run.templateEditName || '')}" placeholder="例如：基础巩固 / 期中讲评"></label><textarea class="cuoti-ai-textarea cuoti-ai-outline-text" data-ai-run-template-edit-prompt rows="12" spellcheck="false">${esc(run.templateEditPrompt || '')}</textarea><div class="cuoti-ai-placeholders"><b>可用占位符</b>${placeholders.map(key => `<code>{{${key}}}</code>`).join('')}。其中 <code>{{standard}}</code> 会被替换成选中的分析标准；没有写这个占位符时，标准会自动加在提示词最前面。</div><div class="cuoti-ai-actions"><button class="cuoti-btn cuoti-primary" type="button" data-ai-run-save-template-edit>保存大纲</button><button class="cuoti-btn" type="button" data-ai-run-close-template-edit>关闭编辑</button></div></div>` : ''}
        </section>
      </div>
      <section class="cuoti-ai-final-preview cuoti-ai-run-preview" data-open="${previewOpen ? 'true' : 'false'}">
        <div class="cuoti-ai-final-preview-head">
          <button class="cuoti-ai-preview-toggle" type="button" data-ai-run-preview-toggle aria-expanded="${previewOpen ? 'true' : 'false'}">
            <span class="cuoti-ai-preview-chevron">${previewOpen ? '▾' : '▸'}</span>
            <span class="cuoti-ai-preview-copy"><b>最终提示词预览</b><small>${previewOpen ? '当前分析标准已插入到 {{standard}} 的位置；其余占位符会在真正发送时替换' : '已收起，点击展开查看标准和大纲合并后的最终提示词'}</small></span>
          </button>
          <span class="cuoti-ai-preview-tag">user 消息</span>
        </div>
        ${previewOpen ? `<pre data-ai-final-preview>${esc(finalPrompt)}</pre>` : ''}
      </section>
      ${run.notice ? `<div class="cuoti-ai-run-notice">${esc(run.notice)}</div>` : ''}
    </div>
    ${run.error ? `<div class="cuoti-error">${esc(run.error)}</div>` : ''}
    <div class="cuoti-student-create-actions"><button class="cuoti-btn" type="button" data-close-ai-run>取消</button><button class="cuoti-btn cuoti-primary" type="submit"${run.running ? ' disabled' : ''}>${run.running ? '分析中…' : '开始分析'}</button></div>
  </form></div></div>`
}

async function saveAiRunStandardEdit() {
  const run = state.aiRun
  if (!run || !run.standardEditId) return
  const name = String(run.standardEditName || '').trim()
  const value = String(run.standardEditValue || '').trim()
  if (!name || !value) {
    run.error = '先填写标准名称和内容'
    renderAiRunModal()
    return
  }
  try {
    const response = await fetch('/api/settings/ai/standards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: run.standardEditId, scenario: run.scenario, name, value }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    run.standards = (body.data.prompts?.standards || []).filter(standard => (
      standard.scenario === run.scenario || standard.scenario === 'all'
    ))
    run.standardEditId = ''
    run.standardView = ''
    run.notice = '标准已更新。'
    run.error = ''
  } catch (error) {
    run.error = error.message || String(error)
  }
  renderAiRunModal()
}

async function saveAiRunTemplateEdit() {
  const run = state.aiRun
  if (!run || !run.templateEditId) return
  const name = String(run.templateEditName || '').trim()
  const prompt = String(run.templateEditPrompt || '').trim()
  if (!name || !prompt) {
    run.error = '先填写大纲名称和内容'
    renderAiRunModal()
    return
  }
  try {
    const response = await fetch('/api/settings/ai/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: run.scenario, id: run.templateEditId, name, prompt }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    const scenario = state.aiPrompts?.scenarios?.[run.scenario]
    run.templates = scenario?.templates || run.templates || []
    if (run.templateId === run.templateEditId) {
      run.prompt = prompt
    }
    run.templateEditId = ''
    run.templateView = ''
    run.notice = '提示词大纲已更新。'
    run.error = ''
  } catch (error) {
    run.error = error.message || String(error)
  }
  renderAiRunModal()
}

async function deleteAiRunStandard(id) {
  const run = state.aiRun
  if (!run) return
  try {
    const response = await fetch('/api/settings/ai/standards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, delete: true }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    run.standards = (body.data.prompts?.standards || []).filter(standard => (
      standard.scenario === run.scenario || standard.scenario === 'all'
    ))
    if (run.standardId === id) {
      const fallback = body.data.prompts?.scenarioDefaults?.[run.scenario]
      run.standardId = run.standards.find(standard => standard.id === fallback)?.id || run.standards[0]?.id || ''
    }
    if (run.standardEditId === id) run.standardEditId = ''
    run.standardView = ''
    run.notice = '标准已删除。'
    run.error = ''
  } catch (error) {
    run.error = error.message || String(error)
  }
  renderAiRunModal()
}

async function deleteAiRunTemplate(id) {
  const run = state.aiRun
  if (!run) return
  try {
    const response = await fetch('/api/settings/ai/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: run.scenario, id, delete: true }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    const scenario = state.aiPrompts?.scenarios?.[run.scenario]
    run.templates = scenario?.templates || run.templates || []
    if (run.templateId === id) {
      const fallback = run.templates[0] || null
      if (fallback) {
        run.templateId = fallback.id
        run.prompt = fallback.prompt
      }
    }
    if (run.templateEditId === id) run.templateEditId = ''
    run.templateView = ''
    run.notice = '提示词大纲已删除。'
    run.error = ''
  } catch (error) {
    run.error = error.message || String(error)
  }
  renderAiRunModal()
}

async function submitAiRun() {
  const run = state.aiRun
  if (!run || run.running) return
  const prompt = String(run.prompt || '').trim()
  if (!prompt) {
    run.error = '先写提示词，或者选择一个大纲'
    renderAiRunModal()
    return
  }
  run.running = true
  run.error = ''
  renderAiRunModal()
  try {
    await executeAiRun({ ...run, prompt })
    if (document.querySelector('[data-ai-run-form]')) closeAiRunModal(false)
    render()
  } catch (error) {
    if (state.aiRun) {
      state.aiRun.running = false
      state.aiRun.error = error.message || String(error)
      renderAiRunModal()
    }
  }
}

function closeAiRunModal(restoreCard = true) {
  const run = state.aiRun
  state.aiRun = null
  modalRoot.innerHTML = ''
  if (restoreCard && run?.context?.cardPath) openCard(run.context.cardPath)
}

function nextOutlineName(templates, base) {
  const names = new Set((templates || []).map(template => template.name))
  let name = base
  let index = 2
  while (names.has(name)) name = `${base} ${index++}`
  return name
}

function promptAddAiConfig() {
  openConfirmDialog({
    title: '还没有配置 AI 模型',
    message: '当前账号还没有绑定 AI API，暂时不能使用 AI 分析。要现在去「AI 设置」添加模型地址、模型名和 API Key 吗？AI 设置只对当前账号可见。',
    confirmLabel: '去添加',
    cancelLabel: '暂不添加',
    danger: false,
    links: AI_PROVIDER_LINKS,
    onConfirm: async () => { await openAiSettingsForNewConfig() },
  })
}

async function openAiSettingsForNewConfig() {
  state.view = 'settings'
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  if (!state.aiSettings || !state.aiPrompts) await loadAiSettings()
  resetAiConfigDraft()
  state.aiConfigCreating = true
  state.aiConfigEditing = true
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  render()
  const card = document.querySelector('.cuoti-ai-connection-card')
  if (card) card.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const input = document.querySelector('[data-ai-config-name]')
  if (input) input.focus({ preventScroll: true })
}

async function openAiRunModal(scenario, context = {}, title = '') {
  if (state.aiRun?.running) return
  if (!state.aiPrompts || !state.aiSettings) await loadAiSettings()
  if (!state.aiSettings) {
    if (state.aiSettingsError) openNoticeDialog({ title: 'AI 设置读取失败', message: `无法读取当前账号的 AI 设置：${state.aiSettingsError}` })
    else promptAddAiConfig()
    return
  }
  if (!state.aiSettings.enabled) {
    promptAddAiConfig()
    return
  }
  const definition = state.aiPrompts?.scenarios?.[scenario]
  if (!definition) {
    openNoticeDialog({ title: 'AI 设置尚未加载', message: 'AI 设置还没有加载，请先打开左侧“AI 设置”，加载后再试。' })
    return
  }
  const templates = definition.templates?.length
    ? definition.templates
    : [{ id: 'default', name: '空白大纲', prompt: '', isDefault: true }]
  const first = templates[0]
  const configs = state.aiSettings?.configs || []
  const activeConfig = configs.find(config => config.id === state.aiSettings?.activeConfigId) || configs[0] || null
  const standards = (state.aiPrompts?.standards || []).filter(standard => (
    standard.scenario === scenario || standard.scenario === 'all'
  ))
  const scenarioDefault = state.aiPrompts?.scenarioDefaults?.[scenario]
  const activeStandard = standards.find(standard => standard.id === scenarioDefault)
    || standards[0]
    || null
  state.aiRun = {
    scenario,
    context,
    title: title || definition.label,
    description: definition.description || '',
    templates,
    templateId: first.id,
    prompt: first.prompt,
    standards,
    standardId: activeStandard?.id || 'default',
    standardSearch: '',
    standardView: '',
    standardEditId: '',
    standardEditName: '',
    standardEditValue: '',
    templateSearch: '',
    templateView: '',
    templateEditId: '',
    templateEditName: '',
    templateEditPrompt: '',
    configId: activeConfig?.id || '',
    configs,
    configMenuOpen: false,
    notice: '',
    previewOpen: false,
    running: false,
    error: '',
  }
  renderAiRunModal()
}

async function executeAiRun(run) {
  if (run.scenario === 'intake') return runIntakeAi(run)
  if (run.scenario === 'single_question') return runCardAi(run)
  if (run.scenario === 'student_profile') return runStudentProfileAi(run)
  if (run.scenario === 'report') return runReportAi(run)
  if (run.scenario === 'similar_question') return runSimilarAi(run)
  if (run.scenario === 'similar_analysis') return run.context?.intakeDraft ? runSimilarIntakeAi(run) : runSimilarAnalysisAi(run)
  throw new Error(`未知 AI 场景：${run.scenario}`)
}

function aiSettingsPageHtml() {
  if (state.aiSettingsLoading) return '<div class="cuoti-loading">正在读取 AI 设置…</div>'
  if (state.aiSettingsError && !state.aiSettings) return `<div class="cuoti-error">${esc(state.aiSettingsError)}</div><button class="cuoti-btn" type="button" data-ai-retry>重试</button>`
  const config = state.aiSettings || {}
  const prompts = state.aiPrompts || config.prompts
  if (!prompts) return '<div class="cuoti-loading">正在读取提示词设置…</div>'
  const configs = Array.isArray(config.configs) ? config.configs : []
  const showConfigEditor = state.aiConfigEditing || state.aiConfigCreating
  const draftIsEnv = state.aiConfigId === 'env'
  const scenarioList = Object.values(prompts.scenarios || {})
  if (!prompts.scenarios?.[state.aiPromptTab] && scenarioList.length) state.aiPromptTab = scenarioList[0].id
  const current = prompts.scenarios?.[state.aiPromptTab] || scenarioList[0] || { id: '', label: '', description: '', prompt: '', custom: false }
  const outlines = current.templates || []
  const outlineQuery = outlines.length > 2 ? state.aiOutlineSearch.trim().toLowerCase() : ''
  const visibleOutlines = outlines.filter(outline => (
    !outlineQuery || [outline.name, outline.prompt].join(' ').toLowerCase().includes(outlineQuery)
  ))
  const editingOutline = settingsEditingOutline()
  const viewingOutline = settingsViewingOutline()
  const standards = Array.isArray(prompts.standards) ? prompts.standards : []
  const scenarioDefaults = prompts.scenarioDefaults || {}
  const scenarioStandards = standards.filter(standard => standard.scenario === current.id || standard.scenario === 'all')
  const currentDefaultStandardId = scenarioDefaults[current.id] || scenarioStandards[0]?.id || ''
  if (!scenarioStandards.some(standard => standard.id === state.aiStandardId)) {
    state.aiStandardId = currentDefaultStandardId
  }
  const selectedStandard = scenarioStandards.find(standard => standard.id === state.aiStandardId) || scenarioStandards[0] || null
  const standardQuery = scenarioStandards.length > 2 ? state.aiStandardSearch.trim().toLowerCase() : ''
  const visibleStandards = scenarioStandards.filter(standard => !standardQuery || [standard.name, standard.value].join(' ').toLowerCase().includes(standardQuery))
  const settingsPreview = composePromptWithStandard(settingsPreviewPrompt(), (settingsPreviewStandard() || selectedStandard)?.value || '')
  const placeholders = ['standard', 'student', 'grade', 'question', 'answer', 'correctAnswer', 'note', 'point', 'cause', 'source', 'count', 'start', 'end', 'topics', 'data', 'images']
  return `<div class="cuoti-settings cuoti-ai-page">
    <header class="cuoti-ai-head">
    <div><p>模型连接、分析标准和提示词大纲都可以在这里透明地查看和修改。默认项只读保留；需要调整时请新增自定义标准或大纲。</p></div>
      <div class="cuoti-ai-head-actions"><span class="cuoti-ai-status" data-enabled="${config.enabled ? 'true' : 'false'}">${config.enabled ? '模型已启用' : '模型未启用'}</span></div>
    </header>

    <section class="cuoti-ai-card cuoti-ai-connection-card">
      <div class="cuoti-ai-card-head">
        <div><h2>模型配置</h2><p>可以保存多套模型配置，点“设为当前”决定默认使用哪套；在 AI 弹窗里也能临时切换。</p></div>
        <button class="cuoti-btn cuoti-ai-config-add" type="button" data-ai-config-new>+ 新增配置</button>
      </div>
      <div class="cuoti-ai-config-list">
        ${configs.length ? configs.map(item => `<article class="cuoti-ai-config-card" data-active="${item.active ? 'true' : 'false'}">
          <div class="cuoti-ai-config-top"><b>${esc(item.name)}</b>${item.active ? '<span class="cuoti-ai-current">当前使用</span>' : ''}</div>
          <div class="cuoti-ai-config-model">${esc(item.model || '未填模型')}</div>
          <div class="cuoti-ai-config-url">${esc(item.baseUrl || '未填 API 地址')}</div>
          <div class="cuoti-ai-config-foot"><span>${item.source === 'env' ? '环境变量' : (item.hasKey ? '密钥已保存' : '密钥未保存')}</span><div>${!item.active ? `<button type="button" data-ai-config-activate="${esc(item.id)}">设为当前</button>` : ''}${item.editable ? `<button type="button" data-ai-config-edit="${esc(item.id)}">编辑</button><button type="button" class="cuoti-ai-danger" data-ai-config-delete="${esc(item.id)}">删除</button>` : ''}</div></div>
        </article>`).join('') : '<div class="cuoti-ai-config-empty">还没有模型配置。点右上角“+ 新增配置”添加第一套。</div>'}
      </div>
      ${!config.enabled ? `<div class="cuoti-ai-provider-panel">
        <div class="cuoti-ai-provider-panel-head"><b>常用模型官网</b><span>去官网获取 API Key，再填到下面的配置里；AI 设置只对当前账号可见。</span></div>
        <div class="cuoti-provider-link-list">${aiProviderLinkAnchors()}</div>
      </div>` : ''}
      ${showConfigEditor ? `<div class="cuoti-ai-config-editor" data-env="${draftIsEnv ? 'true' : 'false'}">
        <div class="cuoti-ai-config-editor-head"><div><b>${draftIsEnv ? '环境变量配置' : (state.aiConfigId ? '编辑配置' : '新增配置')}</b><span>${draftIsEnv ? '由服务器环境变量提供，不能在这里修改' : '密钥只保存在服务端，不会回传到页面'}</span></div>${state.aiConfigId && !draftIsEnv ? `<span class="cuoti-ai-editing-badge">正在编辑</span>` : ''}</div>
        <div class="cuoti-ai-config-grid">
          <label class="cuoti-ai-field"><span>配置名称</span><input data-ai-config-name value="${esc(state.aiConfigName)}" placeholder="例如：上课用 / 便宜模型"${draftIsEnv ? ' disabled' : ''}></label>
          <label class="cuoti-ai-field"><span>模型名</span><input data-ai-model value="${esc(state.aiModel)}" placeholder="支持图片输入的模型，例如 gpt-4o"${draftIsEnv ? ' disabled' : ''}></label>
          <label class="cuoti-ai-field cuoti-ai-field-wide"><span>API 地址</span><input data-ai-base value="${esc(state.aiBaseUrl)}" placeholder="https://api.openai.com/v1 或兼容地址"${draftIsEnv ? ' disabled' : ''}></label>
          <label class="cuoti-ai-field cuoti-ai-field-wide"><span>API Key</span><input data-ai-key type="password" value="" autocomplete="new-password" placeholder="${state.aiConfigHasKey ? '已保存，留空不修改' : '填写模型服务商密钥'}"${draftIsEnv ? ' disabled' : ''}></label>
        </div>
        <div class="cuoti-ai-hint">图片会以 <code>image_url</code> 和文字一起发送，所以模型需要支持视觉输入。保存新配置后会自动设为当前；每个 AI 弹窗里也可以临时切换配置。</div>
        ${state.aiSettingsError ? `<div class="cuoti-error">${esc(state.aiSettingsError)}</div>` : ''}
        ${state.aiSettingsMessage ? `<div class="cuoti-settings-success">${esc(state.aiSettingsMessage)}</div>` : ''}
        <div class="cuoti-ai-actions">
          <button class="cuoti-btn cuoti-primary" type="button" data-ai-save${state.aiSettingsSaving || draftIsEnv ? ' disabled' : ''}>${state.aiSettingsSaving ? '保存中…' : (state.aiConfigId ? '保存配置' : '保存新配置')}</button>
          <button class="cuoti-btn" type="button" data-ai-test${state.aiSettingsTesting || draftIsEnv ? ' disabled' : ''}>${state.aiSettingsTesting ? '测试中…' : '测试连接'}</button>
          <button class="cuoti-btn" type="button" data-ai-config-cancel>${state.aiConfigCreating ? '取消' : '关闭'}</button>
        </div>
      </div>` : ''}
    </section>

    <section class="cuoti-ai-card cuoti-ai-prompts-card">
      <div class="cuoti-ai-card-head">
        <div><h2>提示词与标准</h2><p>左边是分析标准，右边是提示词大纲。修改后点对应保存按钮生效；最下面可以查看合并后的最终提示词。</p></div>
        <span class="cuoti-ai-dirty" data-ai-dirty>${state.aiPromptDirty ? '有未保存修改' : ''}</span>
      </div>
      <div class="cuoti-ai-scenario-switch">
        <div class="cuoti-ai-scenario-switch-label"><b>1. 先选场景</b><span>场景是大前提；下面只显示当前场景的标准和提示词</span></div>
        <div class="cuoti-ai-scenario-switch-list">${scenarioList.map(scenario => `<button class="cuoti-ai-scenario-choice" type="button" data-ai-prompt-tab="${esc(scenario.id)}" data-active="${scenario.id === current.id ? 'true' : 'false'}"><b>${esc(scenario.label)}</b><span>${esc(scenario.description || '')}</span></button>`).join('')}</div>
      </div>
      <div class="cuoti-ai-settings-workspace">
        <section class="cuoti-ai-settings-col cuoti-ai-standard-col">
          <div class="cuoti-ai-block-head">
            <div><h3>分析标准</h3><p>会替换提示词里的 {{standard}} 占位符，像可插拔的技能块；在下方单独设置本场景默认标准。</p></div>
            <div class="cuoti-ai-standard-head-actions"><button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-new-standard>+ 新增标准</button></div>
          </div>
          ${scenarioStandards.length > 1 ? `<div class="cuoti-ai-scenario-default"><span>本场景默认分析标准</span><div class="cuoti-ai-scenario-default-pick"><select data-ai-scenario-default-pick>${scenarioStandards.map(standard => `<option value="${esc(standard.id)}"${currentDefaultStandardId === standard.id ? ' selected' : ''}>${esc(standard.name)}</option>`).join('')}</select><button type="button" data-ai-scenario-default-apply>设为默认</button></div></div>` : ''}
          ${scenarioStandards.length > 2 ? `<div class="cuoti-ai-standard-search"><input type="search" data-ai-standard-search value="${esc(state.aiStandardSearch)}" placeholder="搜索标准名称 / 内容" aria-label="搜索分析标准"></div>` : ''}
          <div class="cuoti-ai-standard-list">${visibleStandards.map(standard => `<article class="cuoti-ai-standard-card" data-ai-standard-view="${esc(standard.id)}" data-selected="${(state.aiStandardEditing || state.aiStandardViewing) && standard.id === state.aiStandardId ? 'true' : 'false'}"><div class="cuoti-ai-standard-top"><b>${esc(standard.name)}</b>${standard.id === currentDefaultStandardId ? '<span class="cuoti-ai-current">本场景默认</span>' : ''}</div><p>${esc(templatePreview(standard.value, 100))}</p><div class="cuoti-ai-standard-actions">${standard.isDefault ? '' : `<button type="button" data-ai-standard-select="${esc(standard.id)}">编辑</button><button type="button" class="cuoti-ai-danger" data-ai-delete-standard="${esc(standard.id)}">删除</button>`}</div></article>`).join('')}${!visibleStandards.length ? `<div class="cuoti-ai-standard-empty">${scenarioStandards.length ? '没有匹配的分析标准' : '本场景标准池为空，可以点“+ 新增标准”'}</div>` : ''}</div>
          ${state.aiStandardEditing && selectedStandard ? `
          <div class="cuoti-ai-standard-editor">
            <div class="cuoti-ai-config-editor-head"><div><b>${selectedStandard ? `编辑：${esc(selectedStandard.name)}` : '分析标准'}</b><span>修改后点“保存标准”才会写入配置；这个标准会插入提示词的 {{standard}} 位置</span></div>${selectedStandard?.id === currentDefaultStandardId ? '<span class="cuoti-ai-editing-badge">本场景默认</span>' : ''}</div>
            <label class="cuoti-ai-field cuoti-ai-standard-name"><span>标准名称</span><input data-ai-standard-name value="${esc(selectedStandard?.name || '')}" placeholder="例如：严格标准 / 宽松标准"${!selectedStandard || selectedStandard.isDefault ? ' disabled' : ''}></label>
            <textarea class="cuoti-ai-textarea cuoti-ai-global-text" data-ai-global-standards rows="10" spellcheck="false">${esc(selectedStandard?.value || '')}</textarea>
            <div class="cuoti-ai-actions"><button class="cuoti-btn cuoti-primary" type="button" data-ai-save-standard>保存标准</button><button class="cuoti-btn" type="button" data-ai-standard-edit-close>关闭编辑</button></div>
          </div>
          ` : ''}
          ${!state.aiStandardEditing && state.aiStandardViewing && selectedStandard ? `
          <div class="cuoti-ai-standard-viewer">
            <div class="cuoti-ai-config-editor-head"><div><b>查看：${esc(selectedStandard.name)}</b><span>${selectedStandard.isDefault ? '默认标准只读，不可修改；需要改内容请“新增标准”，系统会带入默认内容' : '下面是完整内容；需要修改时再点“编辑”'}</span></div><div class="cuoti-ai-viewer-actions">${selectedStandard.isDefault ? '' : `<button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-standard-select="${esc(selectedStandard.id)}">编辑</button>`}<button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-standard-view-close>关闭</button></div></div>
            <pre>${esc(selectedStandard.value || '')}</pre>
          </div>
          ` : ''}
        </section>
        <section class="cuoti-ai-settings-col cuoti-ai-outline-col">
          <div class="cuoti-ai-block-head">
            <div><h3>提示词大纲</h3><p>同一个场景可以保存多套大纲；点“编辑”才展开编辑区，和左边的分析标准一样使用。</p></div>
            <div class="cuoti-ai-standard-head-actions"><button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-new-template>+ 新增大纲</button></div>
          </div>
          ${outlines.length > 2 ? `<div class="cuoti-ai-standard-search"><input type="search" data-ai-outline-search value="${esc(state.aiOutlineSearch)}" placeholder="搜索大纲名称 / 内容" aria-label="搜索提示词大纲"></div>` : ''}
          <div class="cuoti-ai-standard-list">${visibleOutlines.map(outline => `<article class="cuoti-ai-standard-card" data-ai-outline-view="${esc(outline.id)}" data-selected="${(state.aiOutlineEditing || state.aiOutlineViewing) && outline.id === state.aiOutlineId ? 'true' : 'false'}"><div class="cuoti-ai-standard-top"><b>${esc(outline.name)}</b>${outline.isDefault ? '<span class="cuoti-ai-current">本场景默认</span>' : ''}</div><p>${esc(templatePreview(outline.prompt, 100))}</p><div class="cuoti-ai-standard-actions">${outline.id === 'default' ? '' : `<button type="button" data-ai-outline-edit="${esc(outline.id)}">编辑</button><button type="button" class="cuoti-ai-danger" data-ai-outline-delete="${esc(outline.id)}">删除</button>`}</div></article>`).join('')}${!visibleOutlines.length ? `<div class="cuoti-ai-standard-empty">${outlines.length ? '没有匹配的提示词大纲' : '本场景大纲池为空，可以点“+ 新增大纲”'}</div>` : ''}</div>
          ${state.aiOutlineEditing && editingOutline ? `
          <div class="cuoti-ai-outline-editor">
            <div class="cuoti-ai-config-editor-head"><div><b>${editingOutline.id === 'default' ? '编辑：默认大纲' : `编辑：${esc(editingOutline.name)}`}</b><span>修改后点“保存大纲”才会写入配置；这个大纲会和选中的分析标准组合成最终提示词</span></div>${editingOutline.isDefault ? '<span class="cuoti-ai-editing-badge">本场景默认</span>' : ''}</div>
            <label class="cuoti-ai-field"><span>大纲名称</span><input data-ai-outline-name value="${esc(editingOutline.name)}"${editingOutline.id === 'default' ? ' disabled' : ''} placeholder="例如：基础巩固 / 期中讲评"></label>
            <textarea class="cuoti-ai-textarea cuoti-ai-outline-text" data-ai-outline-prompt rows="12" spellcheck="false">${esc(editingOutline.prompt || '')}</textarea>
            <div class="cuoti-ai-placeholders"><b>可用占位符</b>${placeholders.map(key => `<code>{{${key}}}</code>`).join('')}。其中 <code>{{standard}}</code> 会被替换成选中的分析标准；没有写这个占位符时，标准会自动加在提示词最前面。</div>
            <div class="cuoti-ai-actions"><button class="cuoti-btn cuoti-primary" type="button" data-ai-outline-save>保存大纲</button><button class="cuoti-btn" type="button" data-ai-outline-edit-close>关闭编辑</button></div>
          </div>
          ` : ''}
          ${!state.aiOutlineEditing && state.aiOutlineViewing && viewingOutline ? `
          <div class="cuoti-ai-outline-viewer">
            <div class="cuoti-ai-config-editor-head"><div><b>查看：${esc(viewingOutline.name)}</b><span>${viewingOutline.id === 'default' ? '默认大纲只读，不可修改；需要改内容请“新增大纲”，系统会带入默认内容' : '下面是完整大纲；需要修改时再点“编辑”'}</span></div><div class="cuoti-ai-viewer-actions">${viewingOutline.id === 'default' ? '' : `<button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-outline-edit="${esc(viewingOutline.id)}">编辑</button>`}<button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-ai-outline-view-close>关闭</button></div></div>
            <pre>${esc(viewingOutline.prompt || '')}</pre>
          </div>
          ` : ''}
          ${state.aiPromptError ? `<div class="cuoti-error">${esc(state.aiPromptError)}</div>` : ''}
          ${state.aiPromptMessage ? `<div class="cuoti-settings-success">${esc(state.aiPromptMessage)}</div>` : ''}
        </section>
      </div>
      <section class="cuoti-ai-final-preview cuoti-ai-settings-preview" data-open="${state.aiSettingsPreviewOpen ? 'true' : 'false'}">
        <div class="cuoti-ai-final-preview-head">
          <button class="cuoti-ai-preview-toggle" type="button" data-ai-preview-toggle aria-expanded="${state.aiSettingsPreviewOpen ? 'true' : 'false'}">
            <span class="cuoti-ai-preview-chevron">${state.aiSettingsPreviewOpen ? '▾' : '▸'}</span>
            <span class="cuoti-ai-preview-copy"><b>最终提示词预览</b><small>${state.aiSettingsPreviewOpen ? '当前分析标准已插入 {{standard}} 位置；其余占位符会在真正发送时替换' : '已收起，点击展开查看标准和大纲合并后的最终提示词'}</small></span>
          </button>
          <span class="cuoti-ai-preview-tag">user 消息</span>
        </div>
        ${state.aiSettingsPreviewOpen ? `<pre data-ai-settings-final-preview>${esc(settingsPreview)}</pre>` : ''}
      </section>
    </section>
  </div>`
}

async function saveAiSettings() {
  if (state.aiSettingsSaving) return
  state.aiSettingsSaving = true
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  render()
  try {
    const response = await fetch('/api/settings/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: state.aiConfigId, name: state.aiConfigName, baseUrl: state.aiBaseUrl, model: state.aiModel, apiKey: state.aiKey }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    applyAiConfigDraft(body.data.configs || [], body.data.activeConfigId || '')
    state.taxonomy = null
    state.aiSettingsMessage = '模型配置已保存，并设为当前使用。'
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  } finally {
    state.aiSettingsSaving = false
    render()
  }
}

async function testAiConnection() {
  if (state.aiSettingsTesting) return
  const baseUrl = String(state.aiBaseUrl || '').trim()
  const model = String(state.aiModel || '').trim()
  const apiKey = String(state.aiKey || '').trim()
  if (!baseUrl || !model) {
    state.aiSettingsError = '请先填写 API 地址和模型名'
    state.aiSettingsMessage = ''
    render()
    return
  }
  if (!apiKey && !state.aiConfigHasKey) {
    state.aiSettingsError = '请先填写 API Key'
    state.aiSettingsMessage = ''
    render()
    return
  }
  state.aiSettingsTesting = true
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  render()
  try {
    const response = await fetch('/api/settings/ai/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ configId: state.aiConfigId || '', baseUrl, model, apiKey }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettingsMessage = `连接成功：${body.data.model}${body.data.reply ? ` · ${body.data.reply}` : ''}`
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  } finally {
    state.aiSettingsTesting = false
    render()
  }
}

async function clearAiSettings() {
  state.aiSettingsError = ''
  state.aiSettingsMessage = ''
  try {
    const response = await fetch('/api/settings/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clear: true }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.aiSettings = body.data
    state.aiPrompts = cloneAiPrompts(body.data.prompts)
    state.aiStandardId = body.data.prompts?.standards?.[0]?.id || ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiPromptDirty = false
    applyAiConfigDraft(body.data.configs || [], body.data.activeConfigId || '')
    state.taxonomy = null
    state.aiSettingsMessage = body.data.enabled ? '页面保存的模型配置已清除，但服务器环境变量配置仍然生效。' : '页面保存的模型配置已清除。'
  } catch (error) {
    state.aiSettingsError = error.message || String(error)
  }
  render()
}

async function loadTaxonomy() {
  state.taxonomyLoading = true
  state.taxonomyError = ''
  if (state.view === 'intake') render()
  try {
    const response = await fetch('/api/taxonomy', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.taxonomy = body.data
  } catch (error) {
    state.taxonomyError = error.message || String(error)
  } finally {
    state.taxonomyLoading = false
    if (state.view === 'intake') render()
  }
}

function intakeStudentData() {
  return (state.data?.students || []).find(student => student.name === state.intakeStudent) || null
}

function intakeGradeTabs() {
  const students = state.data?.students || []
  const counts = new Map()
  for (const student of students) {
    const grade = gradeGroup(student.grade)
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  return [
    { id: 'all', label: '全部', count: students.length },
    ...['七年级', '八年级', '九年级', '其他'].filter(grade => grade === '其他' ? counts.get(grade) : true).map(grade => ({ id: grade, label: grade, count: counts.get(grade) || 0 })),
  ]
}

function intakeFilteredStudents() {
  const students = state.data?.students || []
  const grade = state.intakeGradeFilter || 'all'
  const query = state.intakeStudentQuery.trim().toLowerCase()
  return students.filter(student => {
    if (grade !== 'all' && gradeGroup(student.grade) !== grade) return false
    if (!query) return true
    return [student.name, student.grade, student.group, student.class_name].filter(Boolean).join(' ').toLowerCase().includes(query)
  })
}

function intakeTopics() {
  const student = intakeStudentData()
  if (!state.taxonomy) return []
  return state.taxonomy.topics.filter(topic => !student?.grade || topic.grade === student.grade)
}

function intakeSelectedTopic() {
  return intakeTopics().find(topic => topic.id === state.intakeTopicId) || null
}

function intakeAnalysisBadge() {
  if (!state.intakeAnalyzed) return ''
  if (state.intakeAnalyzed.mode === 'ai') return '<span class="cuoti-intake-badge ai">多模态 AI 分析</span>'
  return '<span class="cuoti-intake-badge">规则分析</span>'
}

function intakeStepsHtml() {
  if (!state.intakeSteps.length) return ''
  return `<div class="cuoti-intake-steps"><div class="cuoti-intake-paper-label">分析过程</div><ol>${state.intakeSteps.map(step => `<li><b>${esc(step.title || '步骤')}</b><span>${esc(step.detail || '')}</span></li>`).join('')}</ol></div>`
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

async function prepareIntakeImage(file) {
  if (file.size <= 1.2 * 1024 * 1024) return fileToDataUrl(file)
  const raw = await fileToDataUrl(file)
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.82))
    }
    image.onerror = () => resolve(raw)
    image.src = raw
  })
}

function setIntakeKind(kind) {
  const next = kind === 'similar' ? 'similar' : 'wrong'
  if (next === state.intakeKind) return false
  state.intakeKind = next
  state.intakeSaved = null
  state.intakeError = ''
  state.intakeAnalyzed = null
  state.intakeSteps = []
  state.intakeAnswerImage = ''
  state.intakeMyAnswer = ''
  state.intakeCause = ''
  state.intakeTopicId = ''
  state.intakeTopic = ''
  state.intakePoint = ''
  if (next === 'similar') {
    state.intakeStudent = ''
    state.intakeStudentQuery = ''
    state.intakeGradeFilter = 'all'
  } else if (!state.intakeStudent) {
    state.intakeStudent = state.data?.students?.[0]?.name || ''
  }
  return true
}

function intakePageHtml() {
  const students = state.data?.students || []
  const isSimilarKind = state.intakeKind === 'similar'
  if (!isSimilarKind && !state.intakeStudent && students.length) state.intakeStudent = students[0].name
  const student = intakeStudentData()
  const date = new Date().toLocaleDateString('zh-CN')
  if (state.taxonomyLoading) return '<div class="cuoti-loading">正在读取专题大纲…</div>'
  if (state.taxonomyError) return `<div class="cuoti-error">${esc(state.taxonomyError)}</div><button class="cuoti-btn" type="button" data-intake-reload>重试</button>`
  const topics = intakeTopics()
  const topic = intakeSelectedTopic()
  const points = topic?.points || []
  const causes = state.taxonomy?.causes || []
  const difficulties = state.taxonomy?.difficulty || ['易', '中', '难']
  const question = state.intakeQuestion
  const image = state.intakeImage
  const answerImage = state.intakeAnswerImage
  const displayTopic = state.intakeCustomTopic.trim() || topic?.name || '待分类'
  return `<div class="cuoti-intake">
    ${state.intakeSaved ? `<div class="cuoti-intake-success"><div><b>${state.intakeSaved.kind === 'similar' ? '已保存到题库' : '已保存到错题本'}</b><span>${esc(state.intakeSaved.path || '')}</span></div><div><button class="cuoti-btn" type="button" data-intake-again>继续录入</button><button class="cuoti-btn cuoti-primary" type="button" data-intake-view>${state.intakeSaved.kind === 'similar' ? '查看同类型题' : '查看错题'}</button></div></div>` : ''}
    <div class="cuoti-intake-layout">
      <section class="cuoti-intake-panel">
        <div class="cuoti-intake-section-title"><span>01</span><b>题目</b><small>${isSimilarKind ? '学生可选 · 原题或题图' : '学生 · 原题或题图'}</small></div>
        <div class="cuoti-intake-field cuoti-intake-student">
          <span>学生 ${isSimilarKind ? '<em>选填，不选就是通用</em>' : '<em>先按年级筛选，再输入搜索</em>'}</span>
          <div class="cuoti-student-picker">
            <div class="cuoti-student-picker-top">
              <div class="cuoti-student-grade-tabs">${intakeGradeTabs().map(item => `<button type="button" class="cuoti-student-grade-tab" data-intake-grade="${esc(item.id)}" data-active="${(state.intakeGradeFilter || 'all') === item.id ? 'true' : 'false'}">${esc(item.label)} <b>${item.count}</b></button>`).join('')}</div>
              <div class="cuoti-student-search"><input type="search" data-intake-student-search value="${esc(state.intakeStudentQuery)}" placeholder="输入姓名 / 分组搜索" aria-label="搜索学生"></div>
              <button class="cuoti-btn cuoti-student-add" type="button" data-new-student>+ 新学生</button>
            </div>
            <div class="cuoti-student-picker-list">${isSimilarKind ? `<button type="button" class="cuoti-student-pick-item cuoti-student-pick-generic" data-intake-student-pick="" data-active="${state.intakeStudent ? 'false' : 'true'}"><span class="cuoti-pick-avatar">通</span><span><b>通用</b><small>不指定学生</small></span></button>` : ''}${intakeFilteredStudents().map(item => `<button type="button" class="cuoti-student-pick-item" data-intake-student-pick="${esc(item.name)}" data-active="${item.name === state.intakeStudent ? 'true' : 'false'}"><span class="cuoti-pick-avatar" data-tone="${nameTone(item.name)}">${esc(item.name.slice(0, 1))}</span><span><b>${esc(item.name)}</b><small>${esc(item.grade)}${item.group ? ` · ${esc(item.group)}` : ''}</small></span></button>`).join('') || (isSimilarKind ? '' : '<div class="cuoti-student-picker-empty">没有匹配的学生，可以换个年级或点“+ 新学生”。</div>')}</div>
            <div class="cuoti-student-picker-current">当前选择：<b>${esc(student?.name || (isSimilarKind ? '通用（不指定学生）' : '未选择'))}</b>${student ? ` · ${esc(student.grade)}` : ''}</div>
          </div>
        </div>
        <label class="cuoti-intake-field"><span>原题 / 图片 <em>至少填一项</em></span><textarea data-intake-question rows="6" placeholder="把题目粘进来；也可以只上传图片直接保存，需要分析时再点下方按钮">${esc(question)}</textarea></label>
        <div class="cuoti-intake-uploads">
          <label class="cuoti-intake-dropzone">
            <input type="file" accept="image/*" data-intake-image>
            <span class="cuoti-drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg></span>
            <span class="cuoti-drop-copy"><b>添加题图</b><small>题目原图，最大 5MB</small></span>
          </label>
          <label class="cuoti-intake-dropzone">
            <input type="file" accept="image/*" data-intake-answer-image>
            <span class="cuoti-drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 0 1 2.8 2.8L9 18.8 6 20Z"/><path d="M13.5 8.5 16 11"/></svg></span>
            <span class="cuoti-drop-copy"><b>${isSimilarKind ? '解答图片' : '学生错误答案'}</b><small>${isSimilarKind ? '答案或解析配图，最大 5MB' : '拍学生写的答案/草稿，最大 5MB'}</small></span>
          </label>
        </div>
        ${image || answerImage ? `<div class="cuoti-intake-uploads-preview">
          ${image ? `<div class="cuoti-intake-image"><img src="${esc(image)}" alt="题图预览"><div><b>题图</b><button class="cuoti-btn" type="button" data-intake-remove-image>移除</button></div></div>` : ''}
          ${answerImage ? `<div class="cuoti-intake-image"><img src="${esc(answerImage)}" alt="${isSimilarKind ? '解答图片预览' : '学生错误答案预览'}"><div><b>${isSimilarKind ? '解答图片' : '学生错误答案'}</b><button class="cuoti-btn" type="button" data-intake-remove-answer-image>移除</button></div></div>` : ''}
        </div>` : ''}
        <div class="cuoti-intake-actions"><button class="cuoti-btn cuoti-primary" type="button" data-intake-save${state.intakeSaving ? ' disabled' : ''}>${state.intakeSaving ? '保存中…' : '直接录入'}</button><button class="cuoti-btn" type="button" data-intake-analyze${state.intakeAnalyzing ? ' disabled' : ''}>${state.intakeAnalyzing ? '分析中…' : '分析并填入'}</button><button class="cuoti-btn" type="button" data-intake-reset>清空</button><span class="cuoti-intake-hint">${isSimilarKind ? '可直接保存；想先要思路和答案，可以用 AI 分析并填入' : (state.taxonomy?.aiEnabled ? '需要分析再点「分析并填入」' : '直接录入，不需要先分析')}</span></div>
        ${state.intakeError ? `<div class="cuoti-error cuoti-intake-error">${esc(state.intakeError)}</div>` : ''}

        <details class="cuoti-intake-more">
          <summary>更多信息（选填）<small>${isSimilarKind ? '答案、分类、解析' : '答案、分类、错因、解析'}</small></summary>
          <div class="cuoti-intake-grid two">
            <label class="cuoti-intake-field"><span>来源</span><input data-intake-source value="${esc(state.intakeSource)}" placeholder="作业 / 单元测 / 拍照"></label>
            ${isSimilarKind ? '' : `<label class="cuoti-intake-field"><span>我的答案</span><textarea data-intake-my-answer rows="2" placeholder="学生写错的答案">${esc(state.intakeMyAnswer)}</textarea></label>`}
            <label class="cuoti-intake-field"><span>${isSimilarKind ? '答案' : '正确答案 / 解析'}</span><textarea data-intake-correct-answer rows="2" placeholder="${isSimilarKind ? '可以先留空，保存后再补' : '可以先留空'}">${esc(state.intakeCorrectAnswer)}</textarea></label>
          </div>
          <div class="cuoti-intake-section-title"><span>02</span><b>分类</b><small>全部选填 · ${intakeAnalysisBadge()}</small></div>
          <div class="cuoti-intake-grid two">
            <label class="cuoti-intake-field"><span>专题</span><select data-intake-topic><option value="">不分类也可以</option>${topics.map(item => `<option value="${esc(item.id)}"${item.id === state.intakeTopicId ? ' selected' : ''}>${esc(item.id)} · ${esc(item.name)}</option>`).join('')}</select></label>
            <label class="cuoti-intake-field"><span>自定义专题</span><input data-intake-custom-topic value="${esc(state.intakeCustomTopic)}" placeholder="不在大纲里就自己写"></label>
          </div>
          <div class="cuoti-intake-grid ${isSimilarKind ? 'two' : 'three'}">
            <label class="cuoti-intake-field"><span>知识点</span><select data-intake-point><option value="">不填也可以</option>${points.map(item => `<option value="${esc(item)}"${item === state.intakePoint ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
            ${isSimilarKind ? '' : `<label class="cuoti-intake-field"><span>错因</span><select data-intake-cause><option value="">不填也可以</option>${causes.map(item => `<option value="${esc(item)}"${item === state.intakeCause ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>`}
            <label class="cuoti-intake-field"><span>难度</span><select data-intake-difficulty>${difficulties.map(item => `<option value="${esc(item)}"${item === state.intakeDifficulty ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
          </div>
          <div class="cuoti-intake-grid two">
            <label class="cuoti-intake-field"><span>标签 <em>每个最多 7 个字</em></span><input data-intake-tags value="${esc(state.intakeTags)}" placeholder="逗号分隔，例如：期中,易错" title="每个标签最多 7 个字"></label>
            <div class="cuoti-intake-field cuoti-intake-readonly"><span>日期</span><b>${esc(date)}</b></div>
          </div>
          <label class="cuoti-intake-field"><span>解题思路</span><textarea data-intake-analysis rows="2" placeholder="分析后可以改，不写也能保存">${esc(state.intakeAnalysis)}</textarea></label>
          <label class="cuoti-intake-field"><span>补充备注</span><textarea data-intake-notes rows="2" placeholder="${isSimilarKind ? '需要记的备注（选填）' : '课堂表现、订正情况'}">${esc(state.intakeNotes)}</textarea></label>
        </details>
      </section>
      <aside class="cuoti-intake-preview">
        <div class="cuoti-intake-preview-head"><span>预览</span><small>${student ? `${esc(student.name)} · ${esc(student.grade)}` : (isSimilarKind ? '通用 · 不指定学生' : '未选学生')}</small></div>
        <div class="cuoti-intake-paper">
          <div class="cuoti-intake-paper-kicker">${isSimilarKind ? 'SIMILAR QUESTION' : 'MISTAKE CARD'}</div>
          <h2>${esc(displayTopic)}</h2>
          <div class="cuoti-intake-paper-meta">${esc(student?.name || (isSimilarKind ? '通用' : '学生'))}　·　${esc(state.intakePoint || '知识点待定')}　·　${esc(date)}</div>
          <div class="cuoti-intake-paper-question">${question ? esc(question) : '原题会显示在这里。'}</div>
          ${image ? `<img class="cuoti-intake-paper-image" src="${esc(image)}" alt="题图预览">` : ''}
          ${answerImage ? `<img class="cuoti-intake-paper-image" src="${esc(answerImage)}" alt="${isSimilarKind ? '解答图片预览' : '学生错误答案预览'}">` : ''}
          ${isSimilarKind ? `<div class="cuoti-intake-paper-label">答案</div><p>${esc(state.intakeCorrectAnswer || '保存后可补充')}</p>` : `<div class="cuoti-intake-paper-label">错因</div><p>${esc(state.intakeCause || '分析后填写')}</p>`}
          <div class="cuoti-intake-paper-label">解题思路</div><p>${esc(state.intakeAnalysis || '分析后填写')}</p>
          ${intakeStepsHtml()}
        </div>
        <div class="cuoti-intake-preview-foot">${isSimilarKind ? '保存后写入题库，类型为“同类型题”；学生和关联错题都可以不填。' : '保存后写入 Mongo，并出现在错题列表里。'}</div>
      </aside>
    </div>
  </div>`
}

function analyzeIntake() {
  if (state.intakeAnalyzing) return
  const question = state.intakeQuestion.trim()
  if (!question && !state.intakeImage) { state.intakeError = '先填原题，或上传一张题目图片'; render(); return }
  if (state.intakeKind === 'similar') {
    openAiRunModal('similar_analysis', {
      intakeDraft: true,
      label: state.intakeStudent ? `${state.intakeStudent} · 录入同类型题` : '录入同类型题',
    }, '同类型题分析')
    return
  }
  openAiRunModal('intake', { label: state.intakeStudent ? `${state.intakeStudent} · 录入分析` : '录入分析' }, '录入分析')
}

async function runSimilarIntakeAi(run) {
  const question = state.intakeQuestion.trim()
  if (!question && !state.intakeImage) throw new Error('先填原题，或上传一张题目图片')
  const student = intakeStudentData()
  const customTopic = state.intakeCustomTopic.trim()
  const response = await fetch('/api/similar/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      question,
      answer: state.intakeCorrectAnswer,
      image: state.intakeImage,
      grade: student?.grade || '',
      topic: customTopic || state.intakeTopic || intakeSelectedTopic()?.name || '未分类',
      topicId: customTopic ? '' : state.intakeTopicId,
      point: state.intakePoint,
      source: state.intakeSource || '手动录入',
      tags: normalizeTagList(state.intakeTags),
      promptOverride: run.prompt,
      configId: run.configId || '',
      standardId: run.standardId || '',
    }),
  })
  if (response.status === 401) { location.href = '/login'; return }
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  const data = body.data?.analysis || {}
  if (!data.answer && !data.analysis) throw new Error('模型没有返回可用的题目分析')
  state.aiRun = null
  openIntakeAiPreview('similar', data, { model: body.model || '' })
}

async function runIntakeAi(run) {
  const question = state.intakeQuestion.trim()
  if (!question && !state.intakeImage) throw new Error('先填原题，或上传一张题目图片')
  const student = intakeStudentData()
  const response = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      student: state.intakeStudent,
      grade: student?.grade || '',
      question,
      answer: state.intakeMyAnswer,
      source: state.intakeSource,
      image: state.intakeImage,
      answerImage: state.intakeAnswerImage,
      promptOverride: run.prompt,
      configId: run.configId || '',
      standardId: run.standardId || '',
    }),
  })
  if (response.status === 401) { location.href = '/login'; return }
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  state.aiRun = null
  openIntakeAiPreview('wrong', body.data || {}, { model: body.model || '' })
}

function openIntakeAiPreview(kind, data, meta = {}) {
  if (!data || typeof data !== 'object') return
  const payload = { ...data }
  payload.question = payload.question || state.intakeQuestion || ''
  payload.answer = payload.answer || state.intakeCorrectAnswer || ''
  payload.analysis = payload.analysis || state.intakeAnalysis || ''
  if (!Array.isArray(payload.steps)) payload.steps = []
  state.intakeAiPreview = {
    kind: kind === 'similar' ? 'similar' : 'wrong',
    data: payload,
    model: meta.model || '',
    editing: false,
    error: '',
  }
  renderIntakeAiPreviewModal()
}

function renderIntakeAiPreviewModal() {
  const preview = state.intakeAiPreview
  if (!preview) { modalRoot.innerHTML = ''; return }
  const data = preview.data || {}
  const similar = preview.kind === 'similar'
  const editing = Boolean(preview.editing)
  const lines = value => Array.isArray(value) ? value.join('\n') : String(value || '')
  const causes = Array.isArray(state.taxonomy?.causes) && state.taxonomy.causes.length ? state.taxonomy.causes : ['计算失误', '审题偏差', '概念不清', '步骤不规范', '公式定理记错', '思路不会', '分类讨论遗漏', '数形结合不足', '知识迁移不足', '时间不够']
  const difficultyOptions = ['易', '中', '难']
  const selectedCause = causes.includes(data.cause) ? data.cause : (data.cause ? data.cause : '概念不清')
  const selectedDifficulty = difficultyOptions.includes(data.difficulty) ? data.difficulty : '中'
  const stepText = Array.isArray(data.steps) && data.steps.length
    ? `<div class="cuoti-ai-preview-field"><span>分析过程</span><ol class="cuoti-ai-preview-steps">${data.steps.map(step => `<li><b>${esc(step?.title || '步骤')}</b> ${esc(step?.detail || '')}</li>`).join('')}</ol></div>`
    : ''
  const viewHtml = similar
    ? `<div class="cuoti-ai-preview-view">
        <div class="cuoti-ai-preview-field"><span>题目</span><div class="cuoti-ai-preview-text">${esc(data.question || '—')}</div></div>
        <div class="cuoti-ai-preview-field"><span>答案</span><div class="cuoti-ai-preview-text">${esc(data.answer || '—')}</div></div>
        <div class="cuoti-ai-preview-field"><span>解题思路</span><div class="cuoti-ai-preview-text">${esc(data.analysis || '—')}</div></div>
      </div>`
    : `<div class="cuoti-ai-preview-view">
        <div class="cuoti-ai-preview-field"><span>题目</span><div class="cuoti-ai-preview-text">${esc(data.question || '—')}</div></div>
        <div class="cuoti-ai-preview-grid">
          <div class="cuoti-ai-preview-field"><span>专题</span><div class="cuoti-ai-preview-value">${esc(data.topic || '未分类')}</div></div>
          <div class="cuoti-ai-preview-field"><span>知识点</span><div class="cuoti-ai-preview-value">${esc(data.point || '—')}</div></div>
          <div class="cuoti-ai-preview-field"><span>错因</span><div class="cuoti-ai-preview-value">${esc(data.cause || '—')}</div></div>
          <div class="cuoti-ai-preview-field"><span>难度</span><div class="cuoti-ai-preview-value">${esc(data.difficulty || '中')}</div></div>
        </div>
        <div class="cuoti-ai-preview-field"><span>正确答案</span><div class="cuoti-ai-preview-text">${esc(data.answer || '—')}</div></div>
        <div class="cuoti-ai-preview-field"><span>解题思路</span><div class="cuoti-ai-preview-text">${esc(data.analysis || '—')}</div></div>
        ${stepText}
      </div>`
  const editHtml = `<form class="cuoti-ai-preview-form" data-intake-ai-preview-form>
    <label class="cuoti-ai-preview-field"><span>题目</span><textarea name="question" rows="4">${esc(data.question || '')}</textarea></label>
    ${similar ? `
      <label class="cuoti-ai-preview-field"><span>答案</span><textarea name="answer" rows="3">${esc(data.answer || '')}</textarea></label>
      <label class="cuoti-ai-preview-field"><span>解题思路</span><textarea name="analysis" rows="8">${esc(data.analysis || '')}</textarea></label>
    ` : `
      <div class="cuoti-ai-preview-grid">
        <label class="cuoti-ai-preview-field"><span>专题</span><input name="topic" value="${esc(data.topic || '')}" list="cuoti-ai-preview-topics" placeholder="例如：有理数"></label>
        <label class="cuoti-ai-preview-field"><span>知识点</span><input name="point" value="${esc(data.point || '')}" placeholder="可不填"></label>
        <label class="cuoti-ai-preview-field"><span>错因</span><select name="cause">${causes.map(item => `<option value="${esc(item)}"${item === selectedCause ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
        <label class="cuoti-ai-preview-field"><span>难度</span><select name="difficulty">${difficultyOptions.map(item => `<option value="${item}"${item === selectedDifficulty ? ' selected' : ''}>${item}</option>`).join('')}</select></label>
      </div>
      <label class="cuoti-ai-preview-field"><span>正确答案</span><textarea name="answer" rows="3">${esc(data.answer || '')}</textarea></label>
      <label class="cuoti-ai-preview-field"><span>解题思路</span><textarea name="analysis" rows="8">${esc(data.analysis || '')}</textarea></label>
      ${stepText ? `<div class="cuoti-ai-preview-hint">分析过程会保留原样；需要修改解题思路可直接改上面的内容，应用后会回到录入页继续编辑。</div>` : ''}
    `}
    <datalist id="cuoti-ai-preview-topics">${(state.taxonomy?.topics || []).map(item => `<option value="${esc(item.name)}"></option>`).join('')}</datalist>
    ${preview.error ? `<div class="cuoti-error">${esc(preview.error)}</div>` : ''}
    <div class="cuoti-student-create-actions">
      <button class="cuoti-btn" type="button" data-intake-ai-cancel-edit>取消编辑</button>
      <button class="cuoti-btn cuoti-primary" type="submit">保存修改</button>
    </div>
  </form>`
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><section class="cuoti-modal cuoti-ai-preview-modal cuoti-intake-ai-result-modal" role="dialog" aria-modal="true" aria-label="${similar ? '同类型题分析结果' : '录入分析结果'}">
    <header class="cuoti-modal-viewer-head">
      <div><div class="cuoti-modal-kicker">${similar ? 'SIMILAR ANALYSIS' : 'AI INTAKE'}</div><div class="cuoti-modal-title">${similar ? '同类型题分析结果' : '录入分析结果'}</div><div class="cuoti-modal-sub">${editing ? '先修改需要的内容，保存后仍可继续检查；点“应用到录入”才会写入录入表单。' : '这是模型返回的结果，还没有写入录入表单；可以当场查看，也可以进入编辑状态。'}</div></div>
      <button class="cuoti-close" type="button" data-close-intake-ai-preview aria-label="关闭">×</button>
    </header>
    <div class="cuoti-ai-preview-body">${editing ? editHtml : viewHtml}</div>
    ${editing ? '' : `<footer class="cuoti-ai-preview-actions"><span class="cuoti-ai-preview-count">${preview.model ? `模型：${esc(preview.model)}` : ''}</span><div><button class="cuoti-btn" type="button" data-close-intake-ai-preview>取消</button><button class="cuoti-btn" type="button" data-intake-ai-edit>编辑</button><button class="cuoti-btn cuoti-primary" type="button" data-intake-ai-apply>应用到录入</button></div></footer>`}
  </section></div>`
}

function closeIntakeAiPreview() {
  state.intakeAiPreview = null
  modalRoot.innerHTML = ''
}

function saveIntakeAiPreviewEdit(form) {
  const preview = state.intakeAiPreview
  if (!preview) return
  const value = name => String(form.querySelector(`[name="${name}"]`)?.value ?? '').trim()
  const data = { ...preview.data }
  data.question = value('question')
  data.answer = value('answer')
  data.analysis = value('analysis')
  if (preview.kind !== 'similar') {
    const previousTopic = preview.data.topic || ''
    data.topic = value('topic')
    data.point = value('point')
    data.cause = value('cause')
    data.difficulty = value('difficulty') || '中'
    const matched = (state.taxonomy?.topics || []).find(topic => topic.name === data.topic)
    if (data.topic !== previousTopic) data.topic_id = matched?.id || ''
    else if (matched) data.topic_id = matched.id
    if (data.topic) data.title = data.topic
  }
  preview.data = data
  preview.editing = false
  preview.error = ''
  renderIntakeAiPreviewModal()
}

function applyIntakeAiPreview() {
  const preview = state.intakeAiPreview
  if (!preview) return
  const data = preview.data || {}
  if (preview.kind === 'similar') {
    if (data.question) state.intakeQuestion = data.question
    if (data.answer) state.intakeCorrectAnswer = data.answer
    if (data.analysis) state.intakeAnalysis = data.analysis
    state.intakeSteps = []
    state.intakeAnalyzed = { mode: 'ai', scenario: 'similar_analysis' }
  } else {
    if (data.question) state.intakeQuestion = data.question
    const matched = (state.taxonomy?.topics || []).find(topic => topic.name === data.topic)
    state.intakeTopic = data.topic || ''
    state.intakeTopicId = matched?.id || data.topic_id || ''
    state.intakePoint = data.point || ''
    state.intakeCause = data.cause || ''
    state.intakeDifficulty = data.difficulty || '中'
    state.intakeSteps = Array.isArray(data.steps) ? data.steps : []
    if (data.answer) state.intakeCorrectAnswer = data.answer
    if (data.analysis) state.intakeAnalysis = data.analysis
    state.intakeAnalyzed = data
  }
  state.intakeError = ''
  closeIntakeAiPreview()
  render()
}

async function createIntakeStudent() {
  if (state.newStudentSaving) return
  if (!state.newStudentName.trim()) {
    state.newStudentError = '先填学生姓名'
    setNewStudentError(state.newStudentError)
    modalRoot.querySelector('[data-new-student-name]')?.focus()
    return
  }
  const form = modalRoot.querySelector('[data-new-student-form]')
  const button = form?.querySelector('button[type="submit"]')
  state.newStudentSaving = true
  state.newStudentError = ''
  setNewStudentError('')
  if (button) {
    button.disabled = true
    button.textContent = '创建中…'
  }
  try {
    const response = await fetch('/api/students', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: state.newStudentName,
        grade: state.newStudentGrade,
        className: state.newStudentClass,
        group: state.newStudentGroup,
      }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const student = body.data
    closeNewStudentModal()
    state.newStudentName = ''
    state.newStudentClass = ''
    state.newStudentGroup = ''
    state.intakeStudent = student.name
    state.intakeGradeFilter = 'all'
    state.intakeStudentQuery = ''
    state.intakeTopicId = ''
    state.intakeTopic = ''
    state.intakePoint = ''
    await loadDashboard()
    if (state.view === 'students') {
      state.studentFilter = 'all'
      state.studentGroupFilter = 'all'
      state.query = ''
      state.studentTab = 'records'
      state.studentRecordPage = 1
      state.selectedStudent = student.name
      const index = visibleStudents().findIndex(item => item.name === student.name)
      state.studentPage = index >= 0 ? Math.floor(index / state.studentPageSize) + 1 : 1
      render()
    }
  } catch (error) {
    state.newStudentError = error.message || String(error)
    setNewStudentError(state.newStudentError)
    if (button) {
      button.disabled = false
      button.textContent = '创建并选中'
    }
  } finally {
    state.newStudentSaving = false
  }
}

async function saveIntake() {
  if (state.intakeSaving) return
  const question = state.intakeQuestion.trim()
  const isSimilarKind = state.intakeKind === 'similar'
  if (!question && !state.intakeImage) { state.intakeError = '先填原题，或上传一张题目图片'; render(); return }
  if (!isSimilarKind && !state.intakeStudent) { state.intakeError = '先选择学生，或新增一个学生'; render(); return }
  const student = intakeStudentData()
  const customTopic = state.intakeCustomTopic.trim()
  state.intakeSaving = true
  state.intakeError = ''
  render()
  try {
    if (isSimilarKind) {
      const images = []
      if (state.intakeImage) images.push({ name: '题目图片 1', path: state.intakeImage, role: 'question' })
      if (state.intakeAnswerImage) images.push({ name: '解答图片 1', path: state.intakeAnswerImage, role: 'solution' })
      const response = await fetch('/api/similar/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          student: state.intakeStudent || '',
          grade: student?.grade || '',
          items: [{
            question,
            answer: state.intakeCorrectAnswer,
            analysis: state.intakeAnalysis,
            topic: customTopic || state.intakeTopic || intakeSelectedTopic()?.name || '未分类',
            topicId: customTopic ? '' : state.intakeTopicId,
            point: state.intakePoint,
            difficulty: state.intakeDifficulty,
            source: state.intakeSource || '手动录入',
            tags: normalizeTagList(state.intakeTags),
            notes: state.intakeNotes,
            images,
            relatedWrongIds: [],
            status: state.intakeAnalyzed || state.intakeCorrectAnswer.trim() || state.intakeAnalysis.trim() ? '已分析' : '待分析',
          }],
        }),
      })
      if (response.status === 401) { location.href = '/login'; return }
      const result = await response.json()
      if (!response.ok || !result.ok) throw new Error(result.error || `HTTP ${response.status}`)
      state.intakeSaved = {
        ...result.data,
        kind: 'similar',
        path: result.data?.items?.[0]?.relPath || '',
      }
      await loadDashboard()
      return
    }
    const response = await fetch('/api/cards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        student: state.intakeStudent,
        grade: student?.grade || '',
        question,
        myAnswer: state.intakeMyAnswer,
        correctAnswer: state.intakeCorrectAnswer,
        source: state.intakeSource || '手动录入',
        image: state.intakeImage,
        answerImage: state.intakeAnswerImage,
        topic_id: customTopic ? '' : state.intakeTopicId,
        topic: customTopic || state.intakeTopic || intakeSelectedTopic()?.name || '未分类',
        point: state.intakePoint,
        cause: state.intakeCause,
        difficulty: state.intakeDifficulty,
        analysis: state.intakeAnalysis,
        steps: state.intakeSteps,
        tags: normalizeTagList(state.intakeTags),
        notes: state.intakeNotes,
        status: state.intakeAnalyzed ? '已分析' : '待分析',
      }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.intakeSaved = body.data
    await loadDashboard()
  } catch (error) {
    state.intakeError = error.message || String(error)
    render()
  } finally {
    state.intakeSaving = false
    if (state.view === 'intake') render()
  }
}

function resetIntake() {
  state.intakeQuestion = ''
  state.intakeMyAnswer = ''
  state.intakeCorrectAnswer = ''
  state.intakeSource = ''
  state.intakeImage = ''
  state.intakeAnswerImage = ''
  state.intakeTags = ''
  state.intakeNotes = ''
  state.intakeCustomTopic = ''
  state.intakeTopicId = ''
  state.intakeTopic = ''
  state.intakePoint = ''
  state.intakeCause = ''
  state.intakeDifficulty = '中'
  state.intakeAnalysis = ''
  state.intakeSteps = []
  state.intakeAnalyzed = null
  state.intakeError = ''
  state.intakeSaved = null
  render()
}

function render() {
  if (isSuperAdmin() && state.view === 'overview') state.view = 'adminOverview'
  if (isSuperAdmin() && ['report', 'reportHistory', 'dataExport'].includes(state.view)) state.view = 'adminOverview'
  if (isSuperAdmin() && state.view === 'dataExport' && state.exportTab === 'reports') state.exportTab = 'students'
  if (state.renderedView === 'report' && state.view !== 'report') {
    captureReportGeneratorState()
  } else if (state.renderedView !== 'report' && state.view === 'report') {
    restoreReportGeneratorState()
  }
  state.renderedView = state.view
  const data = state.data
  content.dataset.view = state.view
  const activeNavView = state.view
  const activeIntakeKind = state.intakeKind === 'similar' ? 'similar' : 'wrong'
  const exportTabIds = isSuperAdmin() ? ['students', 'wrong', 'papers', 'history'] : ['students', 'wrong', 'papers', 'reports', 'history']
  const activeExportTab = exportTabIds.includes(state.exportTab) ? state.exportTab : 'students'
  const activeAuditTab = state.dataAuditTab || 'accounts'
  document.querySelectorAll('[data-view]').forEach(button => {
    const active = button.dataset.view === activeNavView
      && (!button.dataset.intakeKind || button.dataset.intakeKind === activeIntakeKind)
      && (!button.dataset.exportTab || button.dataset.exportTab === activeExportTab)
      && (!button.dataset.adminTab || button.dataset.adminTab === state.adminAccountsTab)
      && (!button.dataset.auditTab || button.dataset.auditTab === activeAuditTab)
    button.dataset.active = active ? 'true' : 'false'
  })
  document.querySelectorAll('[data-nav-group]').forEach(group => {
    group.dataset.active = group.querySelector('[data-view][data-active="true"]') ? 'true' : 'false'
    const collapsed = Boolean(state.navCollapsed?.[group.dataset.navGroup])
    group.dataset.collapsed = collapsed ? 'true' : 'false'
    const toggle = group.querySelector('[data-nav-toggle]')
    if (toggle) toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
    const subnav = group.querySelector('[data-nav-sub]')
    if (subnav) subnav.hidden = collapsed
  })
  viewTitle.textContent = state.view === 'intake'
    ? (state.intakeKind === 'similar' ? '同类型题录入' : '错题录入')
    : ({ overview: isSuperAdmin() ? '管理概览' : '总览', adminOverview: '管理概览', students: '学生', recent: '题库', compose: '开始组卷', composeHistory: '组卷历史', report: '生成报告', reportHistory: '报告历史', settings: 'AI 设置', help: isSuperAdmin() ? '超级管理员帮助' : '帮助', account: '账号与个人资料', adminAccounts: ({ changes: '信息变更', approval: '账号审批', status: '账号状态' }[state.adminAccountsTab] || '信息变更'), community: '社区广场', communityMine: '我的帖子', communityAdmin: '社区管理', dataExport: ({ students: '学生导入导出', wrong: '题目导入导出', papers: '组卷导入导出', reports: '报告导入导出', history: '历史记录' }[state.exportTab] || '学生导入导出'), dataAudit: ({ accounts: '账号数据', archives: '注销归档', events: '操作记录' }[state.dataAuditTab] || '账号数据') }[state.view] || '总览')
  helpButton.dataset.active = state.view === 'help' ? 'true' : 'false'
  accountButton.dataset.active = state.view === 'account' ? 'true' : 'false'
  updateAdminAccountsNav()
  const searchSlot = document.getElementById('page-search-slot')
  searchSlot.hidden = true
  searchSlot.innerHTML = ''
  if (state.view === 'help') { content.innerHTML = helpHtml(); scheduleHelpSpy(); return }
  if (state.view === 'settings') {
    if (!state.aiSettings && !state.aiSettingsLoading && !state.aiSettingsError) loadAiSettings()
    content.innerHTML = aiSettingsPageHtml()
    return
  }
  if (state.view === 'account') {
    if (state.account && state.accountRequests === null && !state.accountRequestsLoading && !state.accountRequestsError) loadAccountRequests()
    content.innerHTML = accountPageHtml()
    return
  }
  if (state.view === 'adminOverview') {
    if (!isSuperAdmin()) {
      content.innerHTML = '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div></section></div>'
      return
    }
    if (!state.adminOverviewStats && !state.adminOverviewLoading && !state.adminOverviewError) loadAdminOverview()
    content.innerHTML = adminOverviewPageHtml()
    return
  }
  if (state.view === 'adminAccounts') {
    if (!isSuperAdmin()) {
      content.innerHTML = '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div></section></div>'
      return
    }
    if (state.adminAccountsTab !== 'changes') {
      if (state.superUsers === null && !state.superUsersLoading && !state.superUsersError) loadSuperUsers()
    } else if (state.adminAccountRequests === null && !state.adminAccountRequestsLoading && !state.adminAccountRequestsError) {
      loadAdminAccountRequests()
    }
    content.innerHTML = adminAccountsPageHtml()
    return
  }
  if (state.view === 'dataExport') {
    if (!state.account) {
      content.innerHTML = '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">请先登录后使用导入导出。</div></section></div>'
      return
    }
    if (state.exportCatalog === null && !state.exportCatalogLoading && !state.exportCatalogError) loadExportCatalog()
    if (state.importHistory === null && !state.importHistoryLoading && !state.importHistoryError) loadImportHistory()
    if (state.exportTab === 'history' && state.historyMode === 'export' && state.exportHistory === null && !state.exportHistoryLoading && !state.exportHistoryError) loadExportHistory()
    content.innerHTML = dataExportPageHtml()
    applyExportCatalogFilter()
    return
  }
  if (state.view === 'dataAudit') {
    if (!isSuperAdmin()) {
      content.innerHTML = '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div></section></div>'
      return
    }
    if (state.dataAuditAccountView || state.dataAuditView) {
      const detail = state.dataAuditAccountView ? state.dataAuditAccountDetail : state.dataAuditDetail
      if (!detail && !state.auditSectionLoading && !state.auditSectionError && !state.auditSectionData) loadAuditSection('overview')
    } else if (state.dataAuditTab === 'accounts') {
      if (state.auditList.items === null && !state.auditList.loading && !state.auditList.error) loadAuditList()
    } else if (state.dataAuditTab === 'events') {
      if (state.auditGlobalLogs.items === null && !state.auditGlobalLogs.loading && !state.auditGlobalLogs.error) loadAuditGlobalLogs()
    } else if (state.dataAudits === null && !state.dataAuditsLoading && !state.dataAuditsError) {
      loadDataAudits()
    }
    content.innerHTML = dataAuditPageHtml()
    return
  }
  if (state.view === 'community' || state.view === 'communityMine' || state.view === 'communityAdmin') {
    if (!state.account) {
      content.innerHTML = '<div class="cuoti-community-page"><div class="cuoti-community-empty"><strong>请先登录后使用社区</strong></div></div>'
      return
    }
    if (state.view === 'communityAdmin' && !isSuperAdmin()) {
      content.innerHTML = '<div class="cuoti-community-page"><div class="cuoti-community-empty"><strong>需要超级管理员权限</strong></div></div>'
      return
    }
    if (state.communitySettings === null && !state.communitySettingsLoading && !state.communitySettingsError) loadCommunitySettings()
    const target = state.view === 'community' ? state.communityFeed : state.view === 'communityMine' ? state.communityMine : state.communityAdmin
    if (!target.items && !target.loading && !target.error) loadCommunityPosts(state.view)
    content.innerHTML = state.view === 'community' ? communityPageHtml() : state.view === 'communityMine' ? communityMinePageHtml() : communityAdminPageHtml()
    return
  }
  if ((state.view === 'report' || state.view === 'reportHistory') && state.savedReports === null && !state.savedReportsLoading && !state.savedReportsError) loadSavedReports()
  if (state.view === 'intake' && !state.taxonomy && !state.taxonomyLoading && !state.taxonomyError) loadTaxonomy()
  if (state.loading) { content.innerHTML = '<div class="cuoti-loading">正在读取错题库…</div>'; return }
  if (state.error) { content.innerHTML = `<div class="cuoti-error">${esc(state.error)}</div><button class="cuoti-btn" type="button" id="retry">重试</button>`; return }
  if (!data?.configured) { content.innerHTML = emptyHtml(); return }
  content.innerHTML = state.view === 'students' ? studentsHtml() : state.view === 'recent' ? errorsPageHtml() : state.view === 'intake' ? intakePageHtml() : state.view === 'compose' ? composePageHtml() : state.view === 'composeHistory' ? composeHistoryPageHtml() : state.view === 'report' ? reportPageHtml() : state.view === 'reportHistory' ? reportHistoryPageHtml() : overviewHtml(data)
  const search = document.getElementById('page-search')
  if (search) {
    search.addEventListener('input', event => {
      state.query = event.target.value
      state.studentPage = 1
      state.studentRecordPage = 1
      state.errorPage = 1
      if (state.view === 'students') {
        refreshStudentSearchResults()
      } else if (state.view === 'recent') {
        renderErrorsResults()
      }
      const clear = document.querySelector('[data-clear-search]')
      if (clear) clear.hidden = !state.query
    })
  }
  content.querySelectorAll('[data-student-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.studentFilter = button.dataset.studentFilter
      state.studentPage = 1
      state.studentRecordPage = 1
      render()
    })
  })
  content.querySelectorAll('[data-error-filter]').forEach(button => {
    button.addEventListener('click', () => {
      state.errorFilter = button.dataset.errorFilter
      state.errorPage = 1
      render()
    })
  })
  content.querySelectorAll('[data-error-tag]').forEach(select => {
    select.addEventListener('change', () => {
      state.errorTag = select.value
      state.errorPage = 1
      render()
    })
  })
  content.querySelectorAll('[data-bank-type]').forEach(select => {
    select.addEventListener('change', () => {
      state.bankType = select.value
      state.errorPage = 1
      render()
    })
  })
  for (const [attribute, stateKey] of [
    ['[data-bank-status]', 'bankStatus'],
    ['[data-bank-topic]', 'bankTopic'],
    ['[data-bank-point]', 'bankPoint'],
    ['[data-bank-cause]', 'bankCause'],
  ]) {
    content.querySelectorAll(attribute).forEach(select => {
      select.addEventListener('change', () => {
        state[stateKey] = select.value
        state.errorPage = 1
        render()
      })
    })
  }
}

async function loadDashboard() {
  state.loading = true
  state.error = ''
  render()
  try {
    const response = await fetch('/api/dashboard', { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.data = body.data
  } catch (error) {
    state.error = error.message || String(error)
  } finally {
    state.loading = false
    render()
  }
}

function collapseNavGroups() {
  state.navCollapsed = { intake: true, compose: true, report: true, export: true, accounts: true, dataAudit: true, community: true }
}

function showHelp() {
  collapseNavGroups()
  state.view = 'help'
  if (state.help) render()
  else loadHelp()
}

async function loadHelp() {
  if (state.help) { render(); return }
  if (state.helpLoading) { render(); return }
  state.helpLoading = true
  render()
  try {
    const response = await fetch('/api/help', { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.help = { docs: body.data.docs || [] }
  } catch (error) {
    state.help = { error: error.message || String(error), docs: [] }
  } finally {
    state.helpLoading = false
    render()
  }
}

function accountFormFromUser(user) {
  const profile = user?.profile || {}
  return {
    displayName: user?.displayName || '',
    school: profile.school || '',
    subject: profile.subject || '',
    contact: profile.contact || '',
    bio: profile.bio || '',
    birthday: profile.birthday || '',
    avatar: profile.avatar || '',
    avatarCrop: profile.avatarCrop || null,
  }
}

function accountAgeFromBirthday(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  const birth = new Date(year, month - 1, day)
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null
  const now = new Date()
  let age = now.getFullYear() - year
  const hasHadBirthday = now.getMonth() > month - 1 || (now.getMonth() === month - 1 && now.getDate() >= day)
  if (!hasHadBirthday) age -= 1
  return age >= 0 && age < 150 ? age : null
}

function updateAccountAgeDisplay() {
  const input = document.querySelector('[data-account-age]')
  if (!input) return
  const age = accountAgeFromBirthday(state.accountForm?.birthday)
  input.value = age === null ? '' : `${age} 岁`
}

function accountAvatarInitial(name) {
  const text = String(name || '').trim()
  return text ? Array.from(text)[0] : '我'
}

function accountAvatarCropCss(crop) {
  if (!crop || typeof crop !== 'object') return ''
  const left = Number(crop.left), top = Number(crop.top), width = Number(crop.width), height = Number(crop.height)
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return ''
  const right = Math.max(0, 1 - left - width)
  const bottom = Math.max(0, 1 - top - height)
  return `object-fit:fill;object-view-box:inset(${(top * 100).toFixed(4)}% ${(right * 100).toFixed(4)}% ${(bottom * 100).toFixed(4)}% ${(left * 100).toFixed(4)}%)`
}

function accountAvatarCropStyle(crop) {
  const css = accountAvatarCropCss(crop)
  return css ? ` style="${css}"` : ''
}

function accountAvatarHtml(avatar, name, className = '', crop = null) {
  if (avatar) return `<img class="${className}" src="${esc(avatar)}" alt="头像"${accountAvatarCropStyle(crop)}>`
  return `<span class="${className} cuoti-avatar-fallback">${esc(accountAvatarInitial(name))}</span>`
}

function applyAccount(user) {
  state.account = user || null
  state.accountForm = accountFormFromUser(user)
  renderAccountButton()
}

function renderAccountButton() {
  const label = state.account?.displayName || (state.account?.accountId ? `ID ${state.account.accountId}` : '账号')
  const avatar = state.account?.profile?.avatar || ''
  const crop = state.account?.profile?.avatarCrop || null
  if (avatar) {
    accountButton.innerHTML = `<img class="cuoti-account-button-avatar" src="${esc(avatar)}" alt=""${accountAvatarCropStyle(crop)}><span>${esc(label)}</span>`
  } else {
    accountButton.textContent = label
  }
  accountButton.title = state.account ? `账号与个人资料：${label}` : '账号与个人资料'
}

async function loadAccount() {
  if (state.accountLoading) return
  state.accountLoading = true
  state.accountError = ''
  try {
    const response = await fetch('/api/account', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.notification = body.notification || null
    applyAccount(body.data)
  } catch (error) {
    state.accountError = error.message || String(error)
  } finally {
    state.accountLoading = false
    updateAdminAccountsNav()
    if (!state.communityDeepLinkHandled) {
      state.communityDeepLinkHandled = true
      const linkedPost = new URLSearchParams(location.search).get('post')
      if (linkedPost) {
        state.view = 'community'
        state.communityFocusId = linkedPost
        state.navCollapsed.community = false
        render()
        return
      }
    }
    if (state.view === 'account') render()
  }
}

async function loadAccountRequests(force = false) {
  if (state.accountRequestsLoading || (state.accountRequests && !force)) return
  if (!state.account) return
  state.accountRequestsLoading = true
  state.accountRequestsError = ''
  try {
    const response = await fetch('/api/account/requests', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.accountRequests = body.data.requests || []
  } catch (error) {
    state.accountRequestsError = error.message || String(error)
    if (state.accountRequests === null) state.accountRequests = []
  } finally {
    state.accountRequestsLoading = false
    if (state.view === 'account' && !state.accountSecurityModal) render()
  }
}

function latestAccountRequest(type) {
  const requests = Array.isArray(state.accountRequests) ? state.accountRequests : []
  return requests.find(request => request.type === type) || null
}

function accountRequestTypeText(type) {
  return type === 'email_change' ? '修改邮箱' : '注销账号'
}

function accountRequestStatusText(status) {
  return { pending: '审核中', approved: '已通过', rejected: '未通过', withdrawn: '已撤回' }[status] || status || ''
}

function initAccountRequestForm(type) {
  const request = latestAccountRequest(type)
  if (request && ['pending', 'rejected'].includes(request.status)) {
    state.accountRequestForm = { newEmail: request.newEmail || '', reason: request.reason || '' }
  } else {
    state.accountRequestForm = { newEmail: '', reason: '' }
  }
  state.accountRequestNotice = null
}

function openAccountView() {
  collapseNavGroups()
  state.accountEditing = false
  state.view = 'account'
  state.accountNotice = null
  state.accountRequests = null
  if (!state.account && !state.accountLoading) loadAccount()
  if (state.account) loadAccountRequests(true)
  render()
}

async function loadAdminUsers(force = false) {
  if (state.adminUsersLoading || (state.adminUsers && !force)) return
  if (!isAdminRole(state.account?.role)) return
  state.adminUsersLoading = true
  state.adminUsersError = ''
  try {
    const response = await fetch('/api/admin/users', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.adminUsers = body.data.users || []
  } catch (error) {
    state.adminUsersError = error.message || String(error)
  } finally {
    state.adminUsersLoading = false
    if (state.view === 'account') render()
  }
}

async function loadAdminOverview(force = false) {
  if (!isSuperAdmin()) return
  if (state.adminOverviewLoading) return
  if (state.adminOverviewStats && !force) return
  state.adminOverviewLoading = true
  state.adminOverviewError = ''
  if (state.view === 'adminOverview') render()
  try {
    const [requestResponse, userResponse, auditResponse] = await Promise.all([
      fetch('/api/superadmin/account-requests?pendingPage=1&historyPage=1&pageSize=5', { cache: 'no-store' }),
      fetch('/api/superadmin/users?adminView=1&page=1&pageSize=5', { cache: 'no-store' }),
      fetch('/api/superadmin/data-audits', { cache: 'no-store' }),
    ])
    if ([requestResponse, userResponse, auditResponse].some(response => response.status === 401)) { location.href = '/login'; return }
    const [requestBody, userBody, auditBody] = await Promise.all([
      requestResponse.json().catch(() => ({})),
      userResponse.json().catch(() => ({})),
      auditResponse.json().catch(() => ({})),
    ])
    if (!requestResponse.ok || !requestBody.ok) throw new Error(requestBody.error || `HTTP ${requestResponse.status}`)
    if (!userResponse.ok || !userBody.ok) throw new Error(userBody.error || `HTTP ${userResponse.status}`)
    if (!auditResponse.ok || !auditBody.ok) throw new Error(auditBody.error || `HTTP ${auditResponse.status}`)
    state.adminOverviewStats = {
      pendingRequests: Number(requestBody.data?.pending?.total) || 0,
      historyRequests: Number(requestBody.data?.history?.total) || 0,
      pendingUsers: Number(userBody.data?.pendingTotal) || 0,
      rejectedUsers: Number(userBody.data?.rejectedTotal) || 0,
      registeredUsers: Number(userBody.data?.registeredTotal) || 0,
      archives: Array.isArray(auditBody.data?.archives) ? auditBody.data.archives.length : 0,
      events: Array.isArray(auditBody.data?.events) ? auditBody.data.events.length : 0,
    }
  } catch (error) {
    state.adminOverviewError = error.message || String(error)
  } finally {
    state.adminOverviewLoading = false
    if (state.view === 'adminOverview') render()
  }
}

function adminOverviewStatHtml(goto, label, value, note, tab = '') {
  return `<button class="cuoti-admin-ov-stat" type="button" data-admin-goto="${goto}"${tab ? ` data-admin-goto-tab="${tab}"` : ''}>
    <span>${esc(label)}</span>
    <strong>${esc(String(value ?? 0))}</strong>
    <small>${esc(note)}</small>
  </button>`
}

function adminOverviewPageHtml() {
  if (!isSuperAdmin()) return '<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div></section></div>'
  if (state.adminOverviewLoading && !state.adminOverviewStats) return '<div class="cuoti-loading">正在读取管理概览…</div>'
  if (state.adminOverviewError) return `<div class="cuoti-account-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">${esc(state.adminOverviewError)}</div><button class="cuoti-btn" type="button" data-admin-overview-retry>重试</button></section></div>`
  const stats = state.adminOverviewStats || {}
  return `<div class="cuoti-admin-overview cuoti-admin-v2">
    <div class="cuoti-admin-overview-intro">
      <span class="cuoti-admin-panel-label">ADMIN OVERVIEW</span>
      <h2>管理员工作台</h2>
      <p>集中查看账号审批、信息变更、账号状态和数据审计情况，点击卡片进入对应工作区。</p>
    </div>
    <div class="cuoti-admin-overview-stats">
      ${adminOverviewStatHtml('changes', '待处理信息变更', stats.pendingRequests || 0, `已处理记录 ${stats.historyRequests || 0} 条`)}
      ${adminOverviewStatHtml('approval', '待审批注册', stats.pendingUsers || 0, `已拒绝 ${stats.rejectedUsers || 0} 条`)}
      ${adminOverviewStatHtml('status', '正常 / 冻结账号', stats.registeredUsers || 0, '筛选、编辑或批量注销账号')}
      ${adminOverviewStatHtml('dataAudit', '注销归档', stats.archives || 0, `操作记录 ${stats.events || 0} 条`, 'archives')}
    </div>
    <div class="cuoti-admin-overview-links">
      <span class="cuoti-admin-panel-label">常用入口</span>
      <div class="cuoti-admin-overview-link-row">
        <button class="cuoti-btn" type="button" data-admin-goto="changes">信息变更</button>
        <button class="cuoti-btn" type="button" data-admin-goto="approval">账号审批</button>
        <button class="cuoti-btn" type="button" data-admin-goto="status">账号状态</button>
        <button class="cuoti-btn" type="button" data-admin-goto="dataAudit" data-admin-goto-tab="accounts">账号数据</button>
        <button class="cuoti-btn" type="button" data-admin-goto="dataAudit" data-admin-goto-tab="archives">注销归档</button>
        <button class="cuoti-btn" type="button" data-admin-goto="dataAudit" data-admin-goto-tab="events">操作记录</button>
        <button class="cuoti-btn" type="button" data-admin-goto="communityAdmin">社区管理</button>
        <button class="cuoti-btn" type="button" data-admin-goto="help">超管帮助</button>
      </div>
    </div>
  </div>`
}

function scheduleSuperUserLoad() {
  clearTimeout(state.superUserSearchTimer)
  state.superUserSearchTimer = setTimeout(() => {
    state.superUserSearchTimer = 0
    loadSuperUsers(true, { soft: true })
  }, 160)
}

function scheduleAdminRequestLoad() {
  clearTimeout(state.adminRequestSearchTimer)
  state.adminRequestSearchTimer = setTimeout(() => {
    state.adminRequestSearchTimer = 0
    loadAdminAccountRequests(true, { soft: true })
  }, 160)
}

function scheduleSuperPendingLoad() {
  clearTimeout(state.superPendingSearchTimer)
  state.superPendingSearchTimer = setTimeout(() => {
    state.superPendingSearchTimer = 0
    loadSuperUsers(true, { soft: true })
  }, 160)
}

function scheduleSuperRejectedLoad() {
  clearTimeout(state.superRejectedSearchTimer)
  state.superRejectedSearchTimer = setTimeout(() => {
    state.superRejectedSearchTimer = 0
    loadSuperUsers(true, { soft: true })
  }, 160)
}

async function loadSuperUsers(force = false, options = {}) {
  if (!isSuperAdmin()) return
  if (state.superUsersLoading) {
    state.superUserReloadPending = true
    return
  }
  if (!force && state.superUsers) return
  state.superUsersLoading = true
  state.superUsersError = ''
  state.superUserSelected = []
  if (!options.soft && state.view === 'adminAccounts' && state.adminAccountsTab !== 'changes') render()
  try {
    const params = new URLSearchParams({
      adminView: '1',
      page: String(state.superUserPage || 1),
      pageSize: String(state.superUserPageSize || 10),
    })
    const filter = state.superUserFilter || {}
    if (filter.accountId) params.set('accountId', filter.accountId)
    if (filter.status && filter.status !== 'all') params.set('status', filter.status)
    if (filter.createdFrom) params.set('registeredFrom', filter.createdFrom)
    if (filter.createdTo) params.set('registeredTo', filter.createdTo)
    const pending = state.superPendingFilter || {}
    const rejected = state.superRejectedFilter || {}
    if (pending.accountId) params.set('pendingAccountId', pending.accountId)
    if (pending.createdFrom) params.set('pendingFrom', pending.createdFrom)
    if (pending.createdTo) params.set('pendingTo', pending.createdTo)
    if (rejected.accountId) params.set('rejectedAccountId', rejected.accountId)
    if (rejected.createdFrom) params.set('rejectedFrom', rejected.createdFrom)
    if (rejected.createdTo) params.set('rejectedTo', rejected.createdTo)
    const response = await fetch(`/api/superadmin/users?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    state.superUsers = data.users || []
    state.superUserTotal = Number(data.total) || 0
    state.superUserPage = Number(data.page) || 1
    state.superUserTotalPages = Number(data.totalPages) || 1
    state.superUserRegisteredTotal = Number(data.registeredTotal) || 0
    state.superPendingUsers = data.pendingUsers || []
    state.superPendingTotal = Number(data.pendingTotal) || 0
    state.superRejectedUsers = data.rejectedUsers || []
    state.superRejectedTotal = Number(data.rejectedTotal) || 0
    if (state.superEditUser && !state.superUsers.some(user => user.id === state.superEditUser)) {
      state.superEditUser = ''
      state.superEditForm = null
    }
  } catch (error) {
    state.superUsersError = error.message || String(error)
  } finally {
    state.superUsersLoading = false
    if (state.superUserReloadPending) {
      state.superUserReloadPending = false
      loadSuperUsers(true, options.soft ? { soft: true } : {})
    } else if (options.soft) {
      refreshSuperUserDataViews()
    } else if (state.view === 'adminAccounts' && state.adminAccountsTab !== 'changes') {
      render()
    }
  }
}

async function loadAdminAccountRequests(force = false, options = {}) {
  if (!isSuperAdmin()) return
  if (state.adminAccountRequestsLoading) {
    state.adminRequestReloadPending = true
    return
  }
  if (!force && state.adminAccountRequests) return
  state.adminAccountRequestsLoading = true
  state.adminAccountRequestsError = ''
  state.adminHistorySelected = []
  if (!options.soft && state.view === 'adminAccounts' && state.adminAccountsTab === 'changes') render()
  try {
    const params = new URLSearchParams({
      pendingPage: String(state.adminRequestPendingPage || 1),
      historyPage: String(state.adminRequestHistoryPage || 1),
      pageSize: String(state.adminRequestPageSize || 10),
    })
    const pending = state.adminRequestPendingFilter || {}
    const history = state.adminRequestHistoryFilter || {}
    if (pending.accountId) params.set('pendingAccountId', pending.accountId)
    if (pending.type && pending.type !== 'all') params.set('pendingType', pending.type)
    if (pending.dateFrom) params.set('pendingDateFrom', pending.dateFrom)
    if (pending.dateTo) params.set('pendingDateTo', pending.dateTo)
    if (history.accountId) params.set('historyAccountId', history.accountId)
    if (history.status && history.status !== 'all') params.set('historyStatus', history.status)
    if (history.type && history.type !== 'all') params.set('historyType', history.type)
    if (history.dateFrom) params.set('historyDateFrom', history.dateFrom)
    if (history.dateTo) params.set('historyDateTo', history.dateTo)
    const response = await fetch(`/api/superadmin/account-requests?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    state.adminRequestPendingItems = data.pending?.items || []
    state.adminRequestHistoryItems = data.history?.items || []
    state.adminAccountRequests = [...state.adminRequestPendingItems, ...state.adminRequestHistoryItems]
    state.adminRequestPendingTotal = Number(data.pending?.total) || 0
    state.adminRequestHistoryTotal = Number(data.history?.total) || 0
    state.adminRequestPendingPage = Number(data.pending?.page) || 1
    state.adminRequestHistoryPage = Number(data.history?.page) || 1
    state.adminRequestPendingPages = Number(data.pending?.totalPages) || 1
    state.adminRequestHistoryPages = Number(data.history?.totalPages) || 1
    state.adminRequestPageSize = Number(data.pageSize) || state.adminRequestPageSize || 10
  } catch (error) {
    state.adminAccountRequestsError = error.message || String(error)
    if (state.adminAccountRequests === null) state.adminAccountRequests = []
  } finally {
    state.adminAccountRequestsLoading = false
    if (state.adminRequestReloadPending) {
      state.adminRequestReloadPending = false
      loadAdminAccountRequests(true, options.soft ? { soft: true } : {})
    } else if (options.soft) {
      refreshAdminRequestLists()
    } else if (state.view === 'adminAccounts' && state.adminAccountsTab === 'changes') {
      render()
    }
  }
}
function adminAccountRequestCardHtml(request, selectable = false) {
  const pending = request.status === 'pending'
  const busy = Boolean(state.adminAccountRequestReviewing)
  const user = request.user
  const typeLabel = accountRequestTypeText(request.type)
  const userLine = user
    ? `ID ${esc(String(user.accountId ?? request.accountId ?? ''))} · ${esc(user.displayName || '未命名账号')}${user.email ? ` · 当前邮箱 ${esc(user.email)}` : ''}`
    : `ID ${esc(String(request.accountId ?? ''))} · 账号已注销或不存在`
  const newEmail = request.type === 'email_change' ? `<div class="cuoti-admin-request-line"><span>申请改为</span><strong>${esc(request.newEmail)}</strong></div>` : ''
  const actions = pending
    ? `<div class="cuoti-admin-request-actions"><button class="cuoti-btn" type="button" data-admin-request-review="${esc(request.id)}" data-admin-request-action="reject"${busy ? ' disabled' : ''}>拒绝</button><button class="cuoti-btn ${request.type === 'account_delete' ? 'cuoti-danger' : 'cuoti-primary'}" type="button" data-admin-request-review="${esc(request.id)}" data-admin-request-action="approve"${busy ? ' disabled' : ''}>${request.type === 'account_delete' ? '通过并注销' : '通过'}</button></div>`
    : selectable
      ? ''
      : `<div class="cuoti-admin-request-actions"><button class="cuoti-btn cuoti-danger" type="button" data-admin-request-delete="${esc(request.id)}">删除记录</button></div>`
  const selector = selectable
    ? `<label class="cuoti-batch-check" title="选择这条记录"><input type="checkbox" data-admin-history-select="${esc(request.id)}"${(state.adminHistorySelected || []).includes(request.id) ? ' checked' : ''} aria-label="选择此申请记录"></label>`
    : ''
  return `<div class="cuoti-admin-request" data-admin-request-row="${esc(request.id)}" data-status="${esc(request.status)}">
    ${selector}
    <div class="cuoti-admin-request-info">
      <div class="cuoti-account-row-title"><strong>${esc(typeLabel)}申请</strong><span class="cuoti-request-type" data-type="${esc(request.type)}">${esc(typeLabel)}</span>${accountRequestStatusBadge(request)}</div>
      <small>${userLine}</small>
      ${newEmail}
      <div class="cuoti-admin-request-reason"><span>申请原因</span><p>${esc(request.reason || '未填写')}</p></div>
      <small>提交于 ${esc(accountDateText(request.createdAt) || '未知时间')} · 最近更新 ${esc(accountDateText(request.updatedAt) || '未知时间')}${request.reviewedAt ? ` · 处理于 ${esc(accountDateText(request.reviewedAt))}` : ''}</small>
      ${request.reviewNote ? `<small>处理说明：${esc(request.reviewNote)}</small>` : ''}
    </div>
    ${actions}
  </div>`
}

function adminRequestPaginationHtml(scope, page, pages, total) {
  if (pages <= 1) return ''
  return `<div class="cuoti-admin-pagination">
    <span>第 ${page} / ${pages} 页 · 共 ${total} 条</span>
    <div class="cuoti-admin-pagination-buttons">
      <button class="cuoti-btn" type="button" data-admin-request-scope="${scope}" data-admin-request-page="first"${page <= 1 ? ' disabled' : ''}>首页</button>
      <button class="cuoti-btn" type="button" data-admin-request-scope="${scope}" data-admin-request-page="prev"${page <= 1 ? ' disabled' : ''}>上一页</button>
      <button class="cuoti-btn" type="button" data-admin-request-scope="${scope}" data-admin-request-page="next"${page >= pages ? ' disabled' : ''}>下一页</button>
      <button class="cuoti-btn" type="button" data-admin-request-scope="${scope}" data-admin-request-page="last"${page >= pages ? ' disabled' : ''}>末页</button>
    </div>
  </div>`
}

function adminRequestTypeOptions(selected) {
  return [['all', '全部类型'], ['email_change', '邮箱变更'], ['account_delete', '注销账号']]
    .map(([value, label]) => `<option value="${value}"${selected === value ? ' selected' : ''}>${label}</option>`).join('')
}

function adminAccountRequestPendingHtml(overrideNote = '') {
  const pending = state.adminRequestPendingItems || []
  const filter = state.adminRequestPendingFilter || {}
  const filtered = Boolean(filter.accountId || filter.dateFrom || filter.dateTo)
  const empty = filtered
    ? '<div class="cuoti-admin-request-empty">没有符合筛选条件的待处理申请。</div>'
    : '<div class="cuoti-admin-request-empty">当前没有待处理的账号变更申请。</div>'
  return `<div class="cuoti-admin-request-zone cuoti-admin-request-pending">
    <div class="cuoti-admin-request-list">${overrideNote ? overrideNote : pending.length ? pending.map(adminAccountRequestCardHtml).join('') : empty}</div>
    ${overrideNote ? '' : adminRequestPaginationHtml('pending', state.adminRequestPendingPage || 1, state.adminRequestPendingPages || 1, state.adminRequestPendingTotal || 0)}
  </div>`
}

function adminAccountRequestHistoryHtml(overrideNote = '') {
  const history = state.adminRequestHistoryItems || []
  const filter = state.adminRequestHistoryFilter || {}
  const filtered = Boolean(filter.accountId || filter.dateFrom || filter.dateTo)
  const empty = filtered
    ? '<div class="cuoti-admin-request-empty">没有符合筛选条件的已处理记录。</div>'
    : '<div class="cuoti-admin-request-empty">当前没有已处理的账号变更申请。</div>'
  const selected = state.adminHistorySelected || []
  const visibleIds = history.map(request => request.id)
  const allSelected = visibleIds.length > 0 && visibleIds.every(id => selected.includes(id))
  const selectedCount = selected.length
  const batch = Boolean(state.adminHistoryBatchMode)
  const toolbar = batch
    ? `<div class="cuoti-batch-toolbar cuoti-batch-toolbar-v2">
        <span class="cuoti-admin-mode-note">批量删除模式</span>
        <label class="cuoti-batch-all"><input type="checkbox" data-admin-history-select-all${allSelected ? ' checked' : ''}${visibleIds.length && !overrideNote ? '' : ' disabled'}><span>全选本页</span></label>
        <button class="cuoti-btn cuoti-danger" type="button" data-admin-history-delete-selected${selectedCount && !overrideNote ? '' : ' disabled'}>删除选中${selectedCount ? `（${selectedCount}）` : ''}</button>
        <button class="cuoti-btn" type="button" data-admin-history-batch-exit>退出批量</button>
      </div>`
    : `<div class="cuoti-batch-toolbar cuoti-batch-toolbar-v2 cuoti-admin-batch-idle">
        <span class="cuoti-admin-batch-hint">需要一次删除多条记录时，先进入批量删除模式，再勾选记录。</span>
        <button class="cuoti-btn" type="button" data-admin-history-batch-toggle>批量删除</button>
      </div>`
  return `<div class="cuoti-admin-request-zone cuoti-admin-request-history">
    <div class="cuoti-admin-request-zone-head">${toolbar}</div>
    <div class="cuoti-admin-request-list">${overrideNote ? overrideNote : history.length ? history.map(request => adminAccountRequestCardHtml(request, batch)).join('') : empty}</div>
    ${overrideNote ? '' : adminRequestPaginationHtml('history', state.adminRequestHistoryPage || 1, state.adminRequestHistoryPages || 1, state.adminRequestHistoryTotal || 0)}
  </div>`
}

function refreshAdminRequestLists() {
  const pending = document.getElementById('admin-request-pending-zone')
  if (pending) pending.innerHTML = adminAccountRequestPendingHtml()
  const history = document.getElementById('admin-request-history-zone')
  if (history) history.innerHTML = adminAccountRequestHistoryHtml()
}

function adminPanelHeadHtml(_kind, label, title, countText) {
  return `<div class="cuoti-admin-panel-head">
    <div class="cuoti-admin-panel-heading">
      <span class="cuoti-admin-panel-label">${esc(label)}</span>
      <h2>${esc(title)}</h2>
    </div>
    <span class="cuoti-admin-panel-count">${esc(countText)}</span>
  </div>`
}
function adminAccountPaneTabsHtml(operationHint, informationHint) {
  const active = state.adminAccountsPane === 'information' ? 'information' : 'operations'
  return `<nav class="cuoti-admin-inner-tabs" aria-label="账号管理分区切换">
    <button class="cuoti-admin-inner-tab" type="button" data-admin-account-pane="operations"${active === 'operations' ? ' data-active="true" aria-current="page"' : ''}><span>操作区</span><small>${esc(operationHint || '处理待办')}</small></button>
    <button class="cuoti-admin-inner-tab" type="button" data-admin-account-pane="information"${active === 'information' ? ' data-active="true" aria-current="page"' : ''}><span>信息区</span><small>${esc(informationHint || '查看记录与账号')}</small></button>
  </nav>`
}
function adminAccountFilterBarHtml(options = {}) {
  const pageSize = Number(options.pageSize) || 0
  const sizes = pageSize ? [10, 20, 50].map(value => `<option value="${value}"${value === pageSize ? ' selected' : ''}>${value} 条</option>`).join('') : ''
  return `<div class="cuoti-admin-filter-bar-v2">
    <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field"><span>账号 ID</span><input type="search" ${options.idAttr} value="${esc(options.idValue || '')}" placeholder="输入账号 ID" autocomplete="off"></label>
    <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field"><span>${esc(options.fromLabel || '时间从')}</span><input type="date" ${options.fromAttr} value="${esc(options.fromValue || '')}"></label>
    <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field"><span>${esc(options.toLabel || '时间到')}</span><input type="date" ${options.toAttr} value="${esc(options.toValue || '')}"></label>
    ${pageSize ? `<label class="cuoti-admin-filter-field cuoti-admin-filter-page-field"><span>每页显示</span><select ${options.pageSizeAttr}>${sizes}</select></label>` : ''}
    <button class="cuoti-btn" type="button" ${options.resetAttr}>重置筛选</button>
  </div>`
}
function adminAccountRequestsHtml() {
  if (!isSuperAdmin()) return ''
  const pane = state.adminAccountsPane === 'information' ? 'information' : 'operations'
  const pendingFilter = state.adminRequestPendingFilter || {}
  const historyFilter = state.adminRequestHistoryFilter || {}
  const initialLoading = state.adminAccountRequestsLoading && state.adminAccountRequests === null
  const errorNote = `<div class="cuoti-account-note" data-error="true">${esc(state.adminAccountRequestsError || '读取失败')}</div>`
  const loadingNote = '<div class="cuoti-account-note">正在读取账号变更申请…</div>'
  const pendingNote = initialLoading ? loadingNote : state.adminAccountRequestsError ? errorNote : ''
  const historyNote = initialLoading ? loadingNote : state.adminAccountRequestsError ? errorNote : ''
  const pageSize = Number(state.adminRequestPageSize) || 10
  const tabs = adminAccountPaneTabsHtml(`${state.adminRequestPendingTotal || 0} 条待处理`, `${state.adminRequestHistoryTotal || 0} 条已处理`)
  if (pane === 'information') {
    return `<div class="cuoti-admin-view-stack cuoti-admin-redesign cuoti-admin-v2 cuoti-admin-pane-page">
      ${tabs}
      <section class="cuoti-account-card cuoti-admin-requests-card cuoti-admin-info-panel cuoti-admin-panel-info">
        ${adminPanelHeadHtml('info', '账号变更', '已处理记录', `${state.adminRequestHistoryTotal || 0} 条记录`)}
        <p class="cuoti-account-note cuoti-admin-panel-desc">已处理记录只读留存。需要一次删除多条记录时，先点击「批量删除」进入选择模式，再勾选记录并删除。</p>
        <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
          ${adminAccountFilterBarHtml({ idAttr: 'data-admin-request-account', idValue: historyFilter.accountId, fromAttr: 'data-admin-request-date-from', fromValue: historyFilter.dateFrom, toAttr: 'data-admin-request-date-to', toValue: historyFilter.dateTo, fromLabel: '提交时间从', toLabel: '提交时间到', pageSize, pageSizeAttr: 'data-admin-request-page-size', resetAttr: 'data-admin-request-reset' })}
        </div>
        <div id="admin-request-history-zone" class="cuoti-admin-request-zones">${adminAccountRequestHistoryHtml(historyNote)}</div>
      </section>
    </div>`
  }
  return `<div class="cuoti-admin-view-stack cuoti-admin-redesign cuoti-admin-v2 cuoti-admin-pane-page">
    ${tabs}
    <section class="cuoti-account-card cuoti-admin-operation-card cuoti-admin-actions-panel cuoti-admin-panel-action">
      ${adminPanelHeadHtml('action', '账号变更', '待处理申请', `${state.adminRequestPendingTotal || 0} 条待处理`)}
      <p class="cuoti-account-note cuoti-admin-panel-desc">这里只展示正在处理的账号变更申请；审核通过或拒绝后自动进入「信息区」。筛选条件只需要账号 ID 和提交时间。</p>
      <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new cuoti-admin-filter-shell-action">
        ${adminAccountFilterBarHtml({ idAttr: 'data-admin-request-pending-account', idValue: pendingFilter.accountId, fromAttr: 'data-admin-request-pending-date-from', fromValue: pendingFilter.dateFrom, toAttr: 'data-admin-request-pending-date-to', toValue: pendingFilter.dateTo, fromLabel: '提交时间从', toLabel: '提交时间到', pageSize, pageSizeAttr: 'data-admin-request-page-size', resetAttr: 'data-admin-request-pending-reset' })}
      </div>
      <div id="admin-request-pending-zone" class="cuoti-admin-request-zones">${adminAccountRequestPendingHtml(pendingNote)}</div>
    </section>
  </div>`
}
function superEditFormHtml(user) {
  const form = state.superEditForm || {}
  const status = form.status || user.status || 'active'
  const statusOptions = [['active', '正常'], ['disabled', '冻结']]
    .map(([value, label]) => `<option value="${value}"${value === status ? ' selected' : ''}>${label}</option>`).join('')
  const message = state.superEditMessage
    ? `<span class="cuoti-account-message" data-error="${state.superEditMessage.error ? 'true' : 'false'}">${esc(state.superEditMessage.text)}</span>`
    : ''
  return `<section class="cuoti-account-card cuoti-super-edit">
    ${adminPanelHeadHtml('action', '账号编辑', `编辑账号 · ID ${String(user.accountId ?? '')}`, '编辑中')}
    <form data-super-user-form>
      <div class="cuoti-super-edit-grid">
        <label class="cuoti-account-field"><span>显示名 / 姓名</span><input data-super-user-field="displayName" value="${esc(form.displayName || '')}" maxlength="40" required></label>
        <label class="cuoti-account-field"><span>邮箱 <small>只能通过“信息变更”审批修改</small></span><input value="${esc(user.email || '未绑定')}" readonly></label>
        <label class="cuoti-account-field"><span>状态</span><select data-super-user-field="status">${statusOptions}</select></label>
      </div>
      <p class="cuoti-account-note">「正常」可以登录使用；「冻结」后该账号不能登录。修改邮箱不会解除冻结，必须在状态中明确改为正常。超级管理员不能直接修改账号邮箱。</p>
      <div class="cuoti-account-form-foot">
        <button class="cuoti-btn cuoti-primary" type="submit"${state.superEditBusy ? ' disabled' : ''}>${state.superEditBusy ? '保存中…' : '保存修改'}</button>
        <button class="cuoti-btn" type="button" data-super-user-cancel>取消</button>
        ${message}
      </div>
    </form>
  </section>`
}

function superUserRegisteredRowsHtml() {
  if (state.superUsersLoading && state.superUsers === null) return '<div class="cuoti-account-note">正在读取全部账号…</div>'
  if (state.superUsersError) return `<div class="cuoti-account-note" data-error="true">${esc(state.superUsersError)}</div>`
  const users = state.superUsers || []
  if (!users.length) return '<div class="cuoti-admin-request-empty">没有符合条件的已注册账号。</div>'
  return users.map(user => {
    const self = user.id === state.account?.id
    const emailText = user.email ? `${user.email}${user.emailVerifiedAt ? '（已验证）' : ''}` : '未绑定'
    const contact = user.profile?.contact ? `<small>联系方式：${esc(user.profile.contact)}</small>` : ''
    const bio = user.profile?.bio ? `<small>简介：${esc(user.profile.bio)}</small>` : ''
    const status = user.status || 'active'
    const batch = Boolean(state.superUserBatchMode)
    const actions = self || batch ? '' : `<button class="cuoti-btn" type="button" data-super-user-edit="${esc(user.id)}">编辑</button><button class="cuoti-btn cuoti-danger" type="button" data-super-user-delete="${esc(user.id)}">注销</button>`
    const selector = !batch
      ? ''
      : self
        ? '<span class="cuoti-batch-check cuoti-batch-check-disabled" title="当前登录账号不能选择注销"></span>'
        : `<label class="cuoti-batch-check" title="选择此账号注销"><input type="checkbox" data-super-user-select="${esc(user.id)}"${(state.superUserSelected || []).includes(user.id) ? ' checked' : ''} aria-label="选择此账号"></label>`
    return `<div class="cuoti-super-user" data-super-user-row="${esc(user.id)}">
      ${selector}
      <div class="cuoti-super-user-info">
        <div class="cuoti-account-row-title">
          <strong class="cuoti-admin-name" data-initial="${esc(String(user.displayName || '?').slice(0, 1))}">${esc(user.displayName)}</strong>
          <span class="cuoti-account-handle">ID ${esc(String(user.accountId ?? ''))}</span>
          ${self ? '<span class="cuoti-account-role">当前登录</span>' : ''}
          <span class="cuoti-account-status" data-status="${esc(status)}">${esc(accountStatusText(status))}</span>
        </div>
        <small>邮箱：${esc(emailText)}</small>
        <small>注册于 ${esc(accountDateText(user.createdAt) || '未知')} · 最近登录 ${esc(accountDateText(user.lastLoginAt) || '从未登录')}</small>
        ${contact}${bio}
      </div>
      ${actions ? `<div class="cuoti-super-user-actions">${actions}</div>` : ''}
    </div>`
  }).join('')
}

function superUserPaginationHtml() {
  const page = state.superUserPage || 1
  const pages = state.superUserTotalPages || 1
  const total = state.superUserTotal || 0
  if (pages <= 1) return `<span>共 ${total} 个账号</span>`
  return `<span>第 ${page} / ${pages} 页 · 共 ${total} 个账号</span>
    <div class="cuoti-admin-pagination-buttons">
      <button class="cuoti-btn" type="button" data-super-user-page="first"${page <= 1 ? ' disabled' : ''}>首页</button>
      <button class="cuoti-btn" type="button" data-super-user-page="prev"${page <= 1 ? ' disabled' : ''}>上一页</button>
      <button class="cuoti-btn" type="button" data-super-user-page="next"${page >= pages ? ' disabled' : ''}>下一页</button>
      <button class="cuoti-btn" type="button" data-super-user-page="last"${page >= pages ? ' disabled' : ''}>末页</button>
    </div>`
}

function superUserBatchToolbarHtml() {
  if (!state.superUserBatchMode) {
    return `<span class="cuoti-admin-batch-hint">需要一次注销多个账号时，先进入批量注销模式，再勾选账号并确认注销；当前登录账号不可选择。</span>
      <button class="cuoti-btn" type="button" data-super-user-batch-toggle>批量注销</button>`
  }
  const users = state.superUsers || []
  const selectableIds = users.filter(user => user.id !== state.account?.id).map(user => user.id)
  const selected = state.superUserSelected || []
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selected.includes(id))
  const selectedCount = selected.length
  return `<span class="cuoti-admin-mode-note">批量注销模式</span>
    <label class="cuoti-batch-all"><input type="checkbox" data-super-user-select-all${allSelected ? ' checked' : ''}${selectableIds.length && !state.superUsersLoading ? '' : ' disabled'}><span>全选本页</span></label>
    <button class="cuoti-btn cuoti-danger" type="button" data-super-user-delete-selected${selectedCount && !state.superUsersLoading ? '' : ' disabled'}>注销选中${selectedCount ? `（${selectedCount}）` : ''}</button>
    <button class="cuoti-btn" type="button" data-super-user-batch-exit>退出批量</button>`
}

function refreshSuperUserDataViews() {
  const list = document.getElementById('super-user-list')
  if (list) list.innerHTML = superUserRegisteredRowsHtml()
  const pagination = document.getElementById('super-user-pagination')
  if (pagination) pagination.innerHTML = superUserPaginationHtml()
  const approval = document.getElementById('approval-workspace-host')
  if (approval) approval.innerHTML = accountApprovalWorkspaceHtml(state.superPendingUsers || [])
  const rejected = document.getElementById('approval-rejected-host')
  if (rejected) rejected.innerHTML = accountApprovalRejectedHtml(state.superRejectedUsers || [])
  const count = document.getElementById('registered-total-text')
  if (count) count.textContent = `共 ${state.superUserRegisteredTotal || 0} 个正常或冻结账号，当前筛选 ${state.superUserTotal || 0} 个。`
  const toolbar = document.getElementById('super-user-batch-toolbar')
  if (toolbar) toolbar.innerHTML = superUserBatchToolbarHtml()
}

function accountApprovalWorkspaceHtml(pendingUsers) {
  const busy = Boolean(state.adminReviewing)
  const filter = state.superPendingFilter || {}
  const filtered = Boolean(filter.accountId || filter.createdFrom || filter.createdTo)
  const emptyText = filtered ? '没有符合筛选条件的待审批注册申请。' : '当前没有待审批的注册申请。'
  const rows = pendingUsers.length ? pendingUsers.map(user => {
    const emailText = user.email ? `${user.email}${user.emailVerifiedAt ? '（已验证）' : ''}` : '未绑定'
    const contact = user.profile?.contact ? `<small>联系方式：${esc(user.profile.contact)}</small>` : ''
    const bio = user.profile?.bio ? `<small>简介：${esc(user.profile.bio)}</small>` : ''
    return `<div class="cuoti-super-user" data-super-user-row="${esc(user.id)}">
      <div class="cuoti-super-user-info">
        <div class="cuoti-account-row-title"><strong class="cuoti-admin-name" data-initial="${esc(String(user.displayName || '?').slice(0, 1))}">${esc(user.displayName)}</strong><span class="cuoti-account-handle">ID ${esc(String(user.accountId ?? ''))}</span><span class="cuoti-account-status" data-status="pending">${esc(accountStatusText('pending'))}</span></div>
        <small>邮箱：${esc(emailText)}</small>
        <small>注册于 ${esc(accountDateText(user.createdAt) || '未知')}</small>
        ${contact}${bio}
      </div>
      <div class="cuoti-super-user-actions"><button class="cuoti-btn cuoti-primary" type="button" data-super-user-review="${esc(user.id)}" data-super-review-action="approve"${busy ? ' disabled' : ''}>通过</button><button class="cuoti-btn" type="button" data-super-user-review="${esc(user.id)}" data-super-review-action="reject"${busy ? ' disabled' : ''}>不通过</button></div>
    </div>`
  }).join('') : `<div class="cuoti-admin-request-empty">${emptyText}</div>`
  const pendingMore = state.superPendingTotal > pendingUsers.length
    ? `<div class="cuoti-admin-request-empty">还有 ${state.superPendingTotal - pendingUsers.length} 条待审批申请未显示，请先处理当前列表后刷新。</div>` : ''
  return `<div class="cuoti-account-approval-workspace">
    <div class="cuoti-super-list">${rows}</div>
    ${pendingMore}
  </div>`
}

function accountApprovalRejectedHtml(rejectedUsers) {
  const filter = state.superRejectedFilter || {}
  const filtered = Boolean(filter.accountId || filter.createdFrom || filter.createdTo)
  const emptyText = filtered ? '没有符合筛选条件的已拒绝申请。' : '当前没有已拒绝的注册申请。'
  const rows = rejectedUsers.length ? `<div class="cuoti-super-list">${rejectedUsers.map(user => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><div class="cuoti-account-row-title"><strong class="cuoti-admin-name" data-initial="${esc(String(user.displayName || '?').slice(0, 1))}">${esc(user.displayName)}</strong><span class="cuoti-account-handle">ID ${esc(String(user.accountId ?? ''))}</span><span class="cuoti-account-status" data-status="rejected">${esc(accountStatusText('rejected'))}</span></div><small>${esc(user.email || '邮箱已释放')} · 申请于 ${esc(accountDateText(user.createdAt) || '未知')}</small></div></div>`).join('')}</div>` : `<div class="cuoti-admin-request-empty">${emptyText}</div>`
  const total = state.superRejectedTotal || rejectedUsers.length
  const more = total > rejectedUsers.length ? `<div class="cuoti-admin-request-empty">仅显示最近 ${rejectedUsers.length} 条已拒绝申请，共 ${total} 条。</div>` : ''
  return `<div class="cuoti-account-approval-rejected">${rows}${more}</div>`
}

function registeredAccountsFilterHtml() {
  const filter = state.superUserFilter || {}
  return adminAccountFilterBarHtml({
    idAttr: 'data-super-user-account', idValue: filter.accountId,
    fromAttr: 'data-super-user-created-from', fromValue: filter.createdFrom,
    toAttr: 'data-super-user-created-to', toValue: filter.createdTo,
    fromLabel: '注册时间从', toLabel: '注册时间到',
    pageSize: Number(state.superUserPageSize) || 10, pageSizeAttr: 'data-super-user-page-size',
    resetAttr: 'data-super-user-reset',
  })
}

function adminAccountsPageHtml() {
  if (state.adminAccountsTab === 'approval') return adminAccountApprovalPageHtml()
  if (state.adminAccountsTab === 'status') return adminAccountStatusPageHtml()
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-page">${adminAccountRequestsHtml()}</div>`
}

function adminAccountApprovalPageHtml() {
  const pane = state.adminAccountsPane === 'information' ? 'information' : 'operations'
  const pendingUsers = state.superPendingUsers || []
  const rejectedUsers = state.superRejectedUsers || []
  const pendingFilter = state.superPendingFilter || {}
  const rejectedFilter = state.superRejectedFilter || {}
  const tabs = adminAccountPaneTabsHtml(`${state.superPendingTotal || 0} 条待审批`, `${state.superRejectedTotal || 0} 条已拒绝`)
  if (pane === 'information') {
    return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-page cuoti-admin-redesign cuoti-admin-v2">
      <div class="cuoti-admin-view-stack cuoti-admin-pane-page">
        ${tabs}
        <section class="cuoti-account-card cuoti-admin-info-panel cuoti-admin-panel-info">
          ${adminPanelHeadHtml('info', '账号审批', '已拒绝申请', `${state.superRejectedTotal || 0} 条已拒绝`)}
          <p class="cuoti-account-note cuoti-admin-panel-desc">已拒绝的注册申请会释放邮箱，可改用该邮箱重新注册。筛选条件只需要账号 ID 和注册时间。</p>
          <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
            ${adminAccountFilterBarHtml({ idAttr: 'data-super-rejected-account', idValue: rejectedFilter.accountId, fromAttr: 'data-super-rejected-from', fromValue: rejectedFilter.createdFrom, toAttr: 'data-super-rejected-to', toValue: rejectedFilter.createdTo, fromLabel: '注册时间从', toLabel: '注册时间到', resetAttr: 'data-super-rejected-reset' })}
          </div>
          <div id="approval-rejected-host">${accountApprovalRejectedHtml(rejectedUsers)}</div>
        </section>
      </div>
    </div>`
  }
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-page cuoti-admin-redesign cuoti-admin-v2">
    <div class="cuoti-admin-view-stack cuoti-admin-pane-page">
      ${tabs}
      <section class="cuoti-account-card cuoti-admin-operation-card cuoti-admin-actions-panel cuoti-admin-panel-action">
        ${adminPanelHeadHtml('action', '账号审批', '待审批账号', `${state.superPendingTotal || 0} 条待审批`)}
        <p class="cuoti-account-note cuoti-admin-panel-desc">通过或不通过新注册账号的申请；通过后进入「账号状态」，不通过后进入「信息区」的已拒绝记录。筛选条件只需要账号 ID 和注册时间。</p>
        <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new cuoti-admin-filter-shell-action">
          ${adminAccountFilterBarHtml({ idAttr: 'data-super-approval-account', idValue: pendingFilter.accountId, fromAttr: 'data-super-pending-from', fromValue: pendingFilter.createdFrom, toAttr: 'data-super-pending-to', toValue: pendingFilter.createdTo, fromLabel: '注册时间从', toLabel: '注册时间到', resetAttr: 'data-super-approval-reset' })}
        </div>
        <div id="approval-workspace-host">${accountApprovalWorkspaceHtml(pendingUsers)}</div>
      </section>
    </div>
  </div>`
}

function adminAccountStatusPageHtml() {
  const pane = state.adminAccountsPane === 'information' ? 'information' : 'operations'
  const editing = state.superEditUser ? (state.superUsers || []).find(user => user.id === state.superEditUser) : null
  const tabs = adminAccountPaneTabsHtml('批量操作入口', `${state.superUserTotal || 0} 条筛选结果`)
  const filterShell = `<div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new cuoti-admin-shared-filter">${registeredAccountsFilterHtml()}</div>`
  if (pane === 'information') {
    return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-page cuoti-admin-redesign cuoti-admin-v2">
      <div class="cuoti-admin-view-stack cuoti-admin-pane-page">
        ${tabs}
        ${filterShell}
        ${editing ? superEditFormHtml(editing) : ''}
        <section class="cuoti-account-card cuoti-registered-card cuoti-admin-info-panel cuoti-admin-panel-info">
          ${adminPanelHeadHtml('info', '账号状态', '已注册账号', `${state.superUserTotal || 0} 条结果`)}
          <p class="cuoti-account-note cuoti-admin-panel-desc" id="registered-total-text">共 ${state.superUserRegisteredTotal || 0} 个正常或冻结账号，当前筛选 ${state.superUserTotal || 0} 个。筛选条件为账号 ID 和注册时间；编辑、注销或进入批量注销模式后可操作账号。</p>
          <div id="super-user-batch-toolbar" class="cuoti-batch-toolbar cuoti-batch-toolbar-list cuoti-batch-toolbar-v2">${superUserBatchToolbarHtml()}</div>
          <div id="super-user-list" class="cuoti-super-list">${superUserRegisteredRowsHtml()}</div>
          <div id="super-user-pagination" class="cuoti-admin-pagination">${superUserPaginationHtml()}</div>
        </section>
      </div>
    </div>`
  }
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-page cuoti-admin-redesign cuoti-admin-v2">
    <div class="cuoti-admin-view-stack cuoti-admin-pane-page">
      ${tabs}
      ${filterShell}
      <section class="cuoti-account-card cuoti-admin-operation-card cuoti-admin-actions-panel cuoti-admin-panel-action">
        ${adminPanelHeadHtml('action', '账号状态', '批量操作', `${state.superUserTotal || 0} 条结果 · 共 ${state.superUserRegisteredTotal || 0} 个`)}
        <p class="cuoti-account-note cuoti-admin-panel-desc">批量注销是一种独立模式：点击进入后会自动切换到「信息区」，在账号列表中勾选要注销的账号，再点击「注销选中」确认。当前登录账号不可选择。</p>
        <div class="cuoti-admin-batch-entry">
          <div><strong>批量注销模式</strong><p>进入后信息区列表会显示勾选框，并隐藏单条编辑/注销按钮，避免误操作；随时可以点击「退出批量」回到普通查看状态。</p>
            <div class="cuoti-admin-batch-stats"><span>已注册账号 ${state.superUserRegisteredTotal || 0} 个</span><span>当前筛选结果 ${state.superUserTotal || 0} 个</span></div>
          </div>
          <button class="cuoti-btn cuoti-primary" type="button" data-super-user-batch-enter>进入批量注销模式</button>
        </div>
      </section>
    </div>
  </div>`
}
function openSuperUserEdit(userId) {
  if (!isSuperAdmin() || !userId || userId === state.account?.id) return
  const user = (state.superUsers || []).find(item => item.id === userId)
  if (!user) return
  state.superEditUser = userId
  state.superEditForm = {
    displayName: user.displayName || '',
    status: ['active', 'disabled'].includes(user.status) ? user.status : 'active',
  }
  state.superEditMessage = null
  render()
  const form = content.querySelector('[data-super-user-form]')
  if (form) form.scrollIntoView({ block: 'nearest' })
}

async function saveSuperUserEdit() {
  if (!isSuperAdmin() || !state.superEditUser || !state.superEditForm || state.superEditBusy) return
  state.superEditBusy = true
  state.superEditMessage = null
  render()
  try {
    const response = await fetch('/api/superadmin/users', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: state.superEditUser, displayName: state.superEditForm.displayName, status: state.superEditForm.status }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const updated = body.data || {}
    state.superEditForm = {
      displayName: updated.displayName || '',
      status: updated.status || 'active',
    }
    state.superEditMessage = { text: '账号信息已保存', error: false }
    state.superUsers = null
    await loadSuperUsers(true)
    invalidateDataAuditCache()
  } catch (error) {
    state.superEditMessage = { text: error.message || '保存失败', error: true }
    if (state.view === 'adminAccounts') render()
  } finally {
    state.superEditBusy = false
    if (state.view === 'adminAccounts') render()
  }
}

function requestDeleteSuperUser(userId) {
  if (!isSuperAdmin() || !userId || userId === state.account?.id) return
  const user = (state.superUsers || []).find(item => item.id === userId)
  if (!user) return
  openConfirmDialog({
    title: '注销账号',
    message: `确定注销「${user.displayName}」（ID ${user.accountId}，${user.email || '未绑定邮箱'}）吗？注销后该账号将无法登录，其工作区数据会先归档到“数据审计”（仅超级管理员可查看），然后从正常数据区移除；操作不可恢复。`,
    confirmLabel: '确认注销',
    onConfirm: async () => { await deleteSuperUser(userId) },
  })
}

async function deleteSuperUser(userId) {
  if (!isSuperAdmin() || userId === state.account?.id) throw new Error('不能注销自己的账号')
  const response = await fetch(`/api/superadmin/users?id=${encodeURIComponent(userId)}`, { method: 'DELETE' })
  if (response.status === 401) { location.href = '/login'; return }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  if (state.superEditUser === userId) {
    state.superEditUser = ''
    state.superEditForm = null
    state.superEditMessage = null
  }
  state.superUsers = null
  await loadSuperUsers(true)
  invalidateDataAuditCache()
}

async function deleteSuperUsersBatch(ids) {
  const list = [...new Set(ids || [])]
  if (!isSuperAdmin()) throw new Error('需要超级管理员权限')
  if (!list.length) throw new Error('请选择要注销的账号')
  if (list.includes(state.account?.id)) throw new Error('不能注销自己的账号')
  const response = await fetch('/api/superadmin/users/delete-batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids: list }),
  })
  if (response.status === 401) { location.href = '/login'; return }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  state.superUserSelected = []
  state.superUserBatchMode = false
  state.superEditUser = ''
  state.superEditForm = null
  state.superEditMessage = null
  state.superUsers = null
  await loadSuperUsers(true)
  invalidateDataAuditCache()
}

async function processAdminAccountRequest(requestId, action) {
  if (!isSuperAdmin()) throw new Error('需要超级管理员权限')
  const request = (state.adminAccountRequests || []).find(item => item.id === requestId)
  state.adminAccountRequestReviewing = requestId
  if (state.view === 'adminAccounts') render()
  try {
    const response = await fetch('/api/superadmin/account-requests/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: requestId, action }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.superUsers = null
    await loadSuperUsers(true)
    state.adminAccountRequests = null
    await loadAdminAccountRequests(true)
    if (action === 'approve' && request?.type === 'account_delete') invalidateDataAuditCache()
  } finally {
    state.adminAccountRequestReviewing = ''
    if (state.view === 'adminAccounts') render()
  }
}

async function deleteAdminAccountRequest(requestId) {
  if (!isSuperAdmin()) throw new Error('需要超级管理员权限')
  const request = (state.adminAccountRequests || []).find(item => item.id === requestId)
  if (!request) throw new Error('申请记录不存在')
  if (request.status === 'pending') throw new Error('正在审核中的申请不能删除，请先处理该申请')
  state.adminAccountRequestReviewing = requestId
  if (state.view === 'adminAccounts') render()
  try {
    const response = await fetch('/api/superadmin/account-requests/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: requestId }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.adminAccountRequests = null
    await loadAdminAccountRequests(true)
  } finally {
    state.adminAccountRequestReviewing = ''
    if (state.view === 'adminAccounts') render()
  }
}

async function deleteAdminAccountRequestsBatch(ids) {
  const list = [...new Set(ids || [])]
  if (!isSuperAdmin()) throw new Error('需要超级管理员权限')
  if (!list.length) throw new Error('请选择要删除的申请记录')
  const response = await fetch('/api/superadmin/account-requests/delete-batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids: list }),
  })
  if (response.status === 401) { location.href = '/login'; return }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  state.adminHistorySelected = []
  state.adminHistoryBatchMode = false
  state.adminAccountRequests = null
  await loadAdminAccountRequests(true)
}

function requestReviewAdminAccountRequest(requestId, action) {
  if (!isSuperAdmin() || state.adminAccountRequestReviewing) return
  const request = (state.adminAccountRequests || []).find(item => item.id === requestId)
  if (!request) return
  if (action !== 'approve') {
    processAdminAccountRequest(requestId, action).catch(error => {
      state.adminAccountRequestsError = error.message || String(error)
      if (state.view === 'adminAccounts') render()
    })
    return
  }
  if (request.type === 'account_delete') {
    const name = request.user?.displayName || '该账号'
    const email = request.user?.email || '未绑定邮箱'
    openConfirmDialog({
      title: '通过注销账号申请',
      message: `确定通过「${name}」（ID ${request.accountId ?? ''}，${email}）的注销申请吗？通过后会归档其工作区数据，然后注销该账号，操作不可恢复。`,
      confirmLabel: '通过并注销',
      onConfirm: async () => { await processAdminAccountRequest(requestId, action) },
    })
    return
  }
  const name = request.user?.displayName || '该账号'
  openConfirmDialog({
    title: '通过邮箱修改申请',
    message: `确定把「${name}」的邮箱从 ${request.user?.email || '当前邮箱'} 修改为 ${request.newEmail} 吗？通过后新邮箱立即可用于登录和找回密码。`,
    confirmLabel: '确认通过',
    danger: false,
    onConfirm: async () => { await processAdminAccountRequest(requestId, action) },
  })
}

function invalidateDataAuditCache() {
  state.dataAudits = null
  state.dataAuditAccounts = null
  state.dataAuditLog = []
  state.dataAuditsError = ''
  state.exportHistory = null
}

async function loadDataAudits(force = false) {
  if (!isSuperAdmin()) return
  if (state.dataAuditsLoading || (state.dataAudits && !force)) return
  state.dataAuditsLoading = true
  state.dataAuditsError = ''
  if (state.view === 'dataAudit') render()
  try {
    const response = await fetch('/api/superadmin/data-audits', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.dataAuditAccounts = body.data?.accounts || []
    state.dataAudits = body.data?.archives || []
    state.dataAuditLog = body.data?.events || []
  } catch (error) {
    state.dataAuditsError = error.message || String(error)
  } finally {
    state.dataAuditsLoading = false
    if (state.view === 'dataAudit') render()
  }
}

async function loadDataAuditDetail(archiveId) {
  if (!isSuperAdmin() || !archiveId) return
  state.dataAuditDetailLoading = true
  state.dataAuditDetailError = ''
  if (state.view === 'dataAudit') render()
  try {
    const response = await fetch(`/api/superadmin/data-audits?archiveId=${encodeURIComponent(archiveId)}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.dataAuditDetail = body.data
  } catch (error) {
    state.dataAuditDetailError = error.message || String(error)
  } finally {
    state.dataAuditDetailLoading = false
    if (state.view === 'dataAudit') render()
  }
}

async function loadDataAuditAccountDetail(ownerId) {
  if (!isSuperAdmin() || !ownerId) return
  state.dataAuditAccountLoading = true
  state.dataAuditAccountError = ''
  if (state.view === 'dataAudit') render()
  try {
    const response = await fetch(`/api/superadmin/data-audits?ownerId=${encodeURIComponent(ownerId)}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.dataAuditAccountDetail = body.data
  } catch (error) {
    state.dataAuditAccountError = error.message || String(error)
  } finally {
    state.dataAuditAccountLoading = false
    if (state.view === 'dataAudit') render()
  }
}

function openDataAudit(archiveId) {
  if (!isSuperAdmin() || !archiveId) return
  state.dataAuditAccountView = ''
  state.dataAuditAccountDetail = null
  state.dataAuditAccountError = ''
  state.dataAuditView = archiveId
  state.dataAuditDetail = null
  state.dataAuditDetailError = ''
  render()
  loadDataAuditDetail(archiveId)
}

function openDataAuditAccount(ownerId) {
  if (!isSuperAdmin() || !ownerId) return
  state.dataAuditView = ''
  state.dataAuditDetail = null
  state.dataAuditDetailError = ''
  state.dataAuditAccountView = ownerId
  state.dataAuditAccountDetail = null
  state.dataAuditAccountError = ''
  render()
  loadDataAuditAccountDetail(ownerId)
}

function dataAuditEventText(event) {
  return ({ data_exported: '导出数据包', data_imported: '导入数据包', data_transferred: '直接复制数据给账号', account_deleted_archive: '注销账号并归档' }[event] || event || '数据操作')
}

function dataAuditCountText(counts = {}) {
  return [
    counts.students ? `学生 ${counts.students}` : '',
    counts.cards ? `错题 ${counts.cards}` : '',
    counts.papers ? `组卷 ${counts.papers}` : '',
    counts.documents ? `文档 ${counts.documents}` : '',
  ].filter(Boolean).join(' · ') || '无业务数据'
}

function dataAuditAccountCountText(counts = {}) {
  return [
    counts.students ? `学生 ${counts.students}` : '',
    counts.wrongCards ? `错题 ${counts.wrongCards}` : '',
    counts.similarCards ? `同类型题 ${counts.similarCards}` : '',
    counts.papers ? `组卷 ${counts.papers}` : '',
    counts.documents ? `报告与文档 ${counts.documents}` : '',
    counts.importedFiles ? `导入 PDF ${counts.importedFiles}` : '',
  ].filter(Boolean).join(' · ') || '暂无业务数据'
}

function dataAuditAccountDetailHtml(detail) {
  const preview = detail.preview || {}
  const students = preview.students || []
  const cards = preview.cards || []
  const papers = preview.papers || []
  const documents = preview.documents || []
  const importedFiles = preview.importedFiles || []
  const docRows = [
    ...papers.map(paper => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(paper.title)}</strong><small>${esc([paper.student, paper.date, `${paper.itemCount} 题`].filter(Boolean).join(' · '))}</small></div></div>`),
    ...documents.map(doc => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(doc.title || '未命名文档')}</strong><small>${esc([doc.type, doc.student, accountDateText(doc.createdAt)].filter(Boolean).join(' · '))}</small></div></div>`),
  ].join('')
  const importedRows = importedFiles.map(file => {
    const kind = file.kind === 'paper_pdf' ? '组卷 PDF' : (file.kind === 'report_pdf' ? '报告 PDF' : '导入文件')
    return `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(file.title || file.name || '导入文件')}</strong><small>${esc([kind, file.student, file.name, accountDateText(file.createdAt)].filter(Boolean).join(' · '))}</small></div></div>`
  }).join('')
  return `<div class="cuoti-account-page cuoti-super-page">
    <section class="cuoti-account-card cuoti-audit-detail">
      <div class="cuoti-data-audit-head">
        <div>
          <h2>账号数据 · ${esc(detail.displayName || '未命名账号')}（ID ${esc(String(detail.accountId ?? ''))}）</h2>
          <p class="cuoti-account-note">只读查看当前账号的数据 · 账号状态 ${esc(accountStatusText(detail.status || 'active'))}${detail.email ? ` · 邮箱 ${esc(detail.email)}` : ''}</p>
        </div>
        <button class="cuoti-btn" type="button" data-data-audit-back>返回列表</button>
      </div>
      <div class="cuoti-data-audit-counts">
        <span class="cuoti-account-role">学生 ${students.length}</span>
        <span class="cuoti-account-role">错题 ${cards.filter(card => card.type !== 'similar').length}</span>
        <span class="cuoti-account-role">同类型题 ${cards.filter(card => card.type === 'similar').length}</span>
        <span class="cuoti-account-role">组卷 ${papers.length}</span>
        <span class="cuoti-account-role">报告 ${documents.filter(doc => doc.type === '学习报告').length}</span>
        <span class="cuoti-account-role">文档 ${documents.length}</span>
        <span class="cuoti-account-role">导入 PDF ${importedFiles.length}</span>
      </div>
      <div class="cuoti-audit-sections">
        <section class="cuoti-audit-section">
          <h3>学生</h3>
          ${students.length ? `<div class="cuoti-super-list">${students.map(student => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(student.name)}</strong><small>${esc([student.grade || '未填写年级', student.group && `分组 ${student.group}`].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</div>` : '<div class="cuoti-account-note">没有学生数据。</div>'}
        </section>
        <section class="cuoti-audit-section">
          <h3>题库</h3>
          ${cards.length ? `<div class="cuoti-super-list cuoti-data-audit-cards">${cards.map(card => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(card.student || '未填写学生')} <span class="cuoti-account-handle">${esc(card.date || '')} · ${card.type === 'similar' ? '同类型题' : '错题'}</span></strong><small>${esc([card.topic, card.point, card.cause, card.difficulty].filter(Boolean).join(' · '))}</small><small>${esc(card.text || '（图片题）')}${card.imageCount ? ` · 图片 ${card.imageCount} 张` : ''}</small></div></div>`).join('')}</div>` : '<div class="cuoti-account-note">没有题库数据。</div>'}
        </section>
        <section class="cuoti-audit-section">
          <h3>组卷与报告文档</h3>
          ${docRows ? `<div class="cuoti-super-list">${docRows}</div>` : '<div class="cuoti-account-note">没有组卷或报告文档。</div>'}
        </section>
        ${importedRows ? `<section class="cuoti-audit-section"><h3>导入的 PDF</h3><div class="cuoti-super-list">${importedRows}</div></section>` : ''}
      </div>
    </section>
  </div>`
}

function dataAuditDetailHtml(detail) {
  const preview = detail.preview || {}
  const students = preview.students || []
  const cards = preview.cards || []
  const papers = preview.papers || []
  const documents = preview.documents || []
  const docRows = [
    ...papers.map(paper => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(paper.title)}</strong><small>${esc([paper.student, paper.date, `${paper.itemCount} 题`].filter(Boolean).join(' · '))}</small></div></div>`),
    ...documents.map(doc => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(doc.title || '未命名文档')}</strong><small>${esc([doc.type, doc.student, accountDateText(doc.createdAt)].filter(Boolean).join(' · '))}</small></div></div>`),
  ].join('')
  return `<div class="cuoti-account-page cuoti-super-page">
    <section class="cuoti-account-card cuoti-audit-detail">
      <div class="cuoti-data-audit-head">
        <div>
          <h2>数据归档 · ${esc(detail.targetDisplayName || '未命名账号')}（ID ${esc(String(detail.targetAccountId ?? ''))}）</h2>
          <p class="cuoti-account-note">归档于 ${esc(accountDateText(detail.createdAt) || '')} · 操作人 ${esc(detail.hostDisplayName || '超级管理员')} · 只读备份，原账号已注销。</p>
        </div>
        <button class="cuoti-btn" type="button" data-data-audit-back>返回列表</button>
      </div>
      <div class="cuoti-data-audit-counts">
        <span class="cuoti-account-role">学生 ${students.length}</span>
        <span class="cuoti-account-role">错题 ${cards.length}</span>
        <span class="cuoti-account-role">组卷 ${papers.length}</span>
        <span class="cuoti-account-role">文档 ${documents.length}</span>
      </div>
      <div class="cuoti-audit-sections">
        <section class="cuoti-audit-section">
          <h3>归档学生</h3>
          ${students.length ? `<div class="cuoti-super-list">${students.map(student => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(student.name)}</strong><small>${esc([student.grade || '未填写年级', student.group && `分组 ${student.group}`].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</div>` : '<div class="cuoti-account-note">没有学生数据。</div>'}
        </section>
        <section class="cuoti-audit-section">
          <h3>归档错题</h3>
          ${cards.length ? `<div class="cuoti-super-list cuoti-data-audit-cards">${cards.map(card => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(card.student || '未填写学生')} <span class="cuoti-account-handle">${esc(card.date || '')} · ${card.type === 'similar' ? '同类型题' : '错题'}</span></strong><small>${esc([card.topic, card.point, card.cause, card.difficulty].filter(Boolean).join(' · '))}</small><small>${esc(card.text || '（图片题）')}${card.imageCount ? ` · 图片 ${card.imageCount} 张` : ''}</small></div></div>`).join('')}</div>` : '<div class="cuoti-account-note">没有错题数据。</div>'}
        </section>
        <section class="cuoti-audit-section">
          <h3>归档组卷与文档</h3>
          ${docRows ? `<div class="cuoti-super-list">${docRows}</div>` : '<div class="cuoti-account-note">没有组卷或文档。</div>'}
        </section>
      </div>
    </section>
  </div>`
}
function legacyDataAuditPageHtml() {
  if (state.dataAuditAccountView) {
    if (state.dataAuditAccountDetail && state.dataAuditAccountDetail.id === state.dataAuditAccountView) return dataAuditAccountDetailHtml(state.dataAuditAccountDetail)
    return `<div class="cuoti-account-page cuoti-super-page"><section class="cuoti-account-card"><div class="cuoti-data-audit-head"><button class="cuoti-btn" type="button" data-data-audit-back>返回列表</button></div>${state.dataAuditAccountError ? `<div class="cuoti-account-note" data-error="true">${esc(state.dataAuditAccountError)}</div>` : '<div class="cuoti-account-note">正在读取账号数据…</div>'}</section></div>`
  }
  if (state.dataAuditView) {
    if (state.dataAuditDetail && state.dataAuditDetail._id === state.dataAuditView) return dataAuditDetailHtml(state.dataAuditDetail)
    return `<div class="cuoti-account-page cuoti-super-page"><section class="cuoti-account-card"><div class="cuoti-data-audit-head"><button class="cuoti-btn" type="button" data-data-audit-back>返回列表</button></div>${state.dataAuditDetailError ? `<div class="cuoti-account-note" data-error="true">${esc(state.dataAuditDetailError)}</div>` : '<div class="cuoti-account-note">正在读取归档内容…</div>'}</section></div>`
  }
  const tab = ['accounts', 'archives', 'events'].includes(state.dataAuditTab) ? state.dataAuditTab : 'accounts'
  const accounts = state.dataAuditAccounts || []
  const archives = state.dataAudits || []
  const events = state.dataAuditLog || []
  const loading = state.dataAuditsLoading && state.dataAuditAccounts === null
  const error = state.dataAuditsError
  if (tab === 'accounts') {
    let body = ''
    if (loading) body = '<div class="cuoti-account-note">正在读取账号数据…</div>'
    else if (error) body = `<div class="cuoti-account-note" data-error="true">${esc(error)}</div>`
    else if (!accounts.length) body = '<div class="cuoti-account-note">还没有账号数据。</div>'
    else body = accounts.map(account => `<div class="cuoti-super-user" data-data-audit-account-row="${esc(account.id)}">
      <div class="cuoti-super-user-info">
        <div class="cuoti-account-row-title"><strong>${esc(account.displayName || '未命名账号')}</strong><span class="cuoti-account-handle">ID ${esc(String(account.accountId ?? ''))}</span><span class="cuoti-account-role">${esc(accountStatusText(account.status || 'active'))}</span></div>
        <small>${esc(dataAuditAccountCountText(account.counts))}</small>
        ${account.email ? `<small>邮箱：${esc(account.email)}</small>` : ''}
      </div>
      <div class="cuoti-super-user-actions"><button class="cuoti-btn" type="button" data-data-audit-account="${esc(account.id)}">查看</button></div>
    </div>`).join('')
    return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2"><div class="cuoti-admin-view-stack">
      <section class="cuoti-account-card cuoti-admin-panel-info">
        ${adminPanelHeadHtml('info', '账号数据', '账号数据', `${accounts.length} 个账号`)}
        <p class="cuoti-account-note cuoti-admin-panel-desc">查看每个账号当前可见的学生、题库、组卷、报告与文档；AI 设置不在这里显示。</p>
        <div class="cuoti-super-list">${body}</div>
      </section>
    </div></div>`
  }
  if (tab === 'archives') {
    let body = ''
    if (loading) body = '<div class="cuoti-account-note">正在读取数据审计记录…</div>'
    else if (error) body = `<div class="cuoti-account-note" data-error="true">${esc(error)}</div>`
    else if (!archives.length) body = '<div class="cuoti-account-note">还没有已注销账号的数据归档。</div>'
    else body = archives.map(archive => `<div class="cuoti-super-user" data-data-audit-row="${esc(archive._id)}">
      <div class="cuoti-super-user-info">
        <div class="cuoti-account-row-title"><strong>${esc(archive.targetDisplayName || '未命名账号')}</strong><span class="cuoti-account-handle">ID ${esc(String(archive.targetAccountId ?? ''))}</span></div>
        <small>归档于 ${esc(accountDateText(archive.createdAt) || '')} · ${esc(dataAuditCountText(archive.counts))}</small>
        ${archive.targetEmail ? `<small>原邮箱：${esc(archive.targetEmail)}</small>` : ''}
      </div>
      <div class="cuoti-super-user-actions"><button class="cuoti-btn" type="button" data-data-audit-view="${esc(archive._id)}">查看</button></div>
    </div>`).join('')
    return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2"><div class="cuoti-admin-view-stack">
      <section class="cuoti-account-card cuoti-admin-panel-info">
        ${adminPanelHeadHtml('info', '注销归档', '账号注销归档', `${archives.length} 份归档`)}
        <p class="cuoti-account-note cuoti-admin-panel-desc">注销账号时先保存学生、错题、组卷和文档等工作区内容，仅超级管理员可查看。</p>
        <div class="cuoti-super-list">${body}</div>
      </section>
    </div></div>`
  }
  const eventsBody = events.length ? events.map(event => `<div class="cuoti-super-user"><div class="cuoti-super-user-info"><strong>${esc(dataAuditEventText(event.event))}</strong><small>${esc([event.actorDisplayName ? `账号 ${event.actorDisplayName}` : '', accountDateText(event.at), event.details?.targetDisplayName ? `目标 ${event.details.targetDisplayName}` : ''].filter(Boolean).join(' · '))}</small></div></div>`).join('') : '<div class="cuoti-account-note">暂无数据操作记录。</div>'
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2"><div class="cuoti-admin-view-stack">
    <section class="cuoti-account-card cuoti-admin-panel-info">
      ${adminPanelHeadHtml('info', '操作记录', '最近数据操作', `${events.length} 条记录`)}
      <p class="cuoti-account-note cuoti-admin-panel-desc">账号注销、导入导出、数据转移等管理员操作的审计记录。</p>
      <div class="cuoti-super-list">${eventsBody}</div>
    </section>
  </div></div>`
}
/* ---------- detailed data audit UI (accounts, archives, global logs) ---------- */

function auditRoleText(role) { return role === 'super_admin' ? '超级管理员' : '教师' }
function auditStatusText(status) { return status === 'deleted' ? '已注销' : accountStatusText(status || 'active') }
function auditPaginationHtml(target, attr) {
  if (!target || (target.totalPages || 1) <= 1) return target?.total ? `<span class="cuoti-audit-total">共 ${target.total} 条</span>` : ''
  const page = target.page || 1
  const pages = target.totalPages || 1
  const button = (value, label, disabled) => `<button class="cuoti-btn" type="button" data-audit-page="${attr}" data-audit-page-value="${value}"${disabled ? ' disabled' : ''}>${label}</button>`
  return `<div class="cuoti-audit-pagination"><span>第 ${page} / ${pages} 页 · 共 ${target.total} 条</span><div>${button('first', '首页', page <= 1)}${button('prev', '上一页', page <= 1)}${button('next', '下一页', page >= pages)}${button('last', '末页', page >= pages)}</div></div>`
}

function defaultAuditListFilter() {
  return { accountId: '', status: 'all', role: 'all', keyword: '', hasData: 'all', sort: 'accountId', pageSize: 10 }
}
function defaultAuditGlobalFilter() {
  return { accountId: '', category: 'all', event: 'all', q: '', dateFrom: '', dateTo: '', pageSize: 20 }
}
function defaultAuditArchiveFilter() {
  return { accountId: '', keyword: '', dateFrom: '', dateTo: '', page: 1, pageSize: 10 }
}
function defaultAuditSectionFilter(section) {
  const base = { page: 1, pageSize: section === 'logs' ? 15 : 10 }
  if (section === 'students') return { ...base, q: '', grade: 'all', group: 'all', sort: 'name' }
  if (section === 'cards') return { ...base, q: '', cardType: 'all', student: 'all', grade: 'all', topic: 'all', point: 'all', cause: 'all', difficulty: 'all', status: 'all', source: 'all', tag: 'all', hasImages: 'all', dateFrom: '', dateTo: '', sort: 'dateDesc' }
  if (section === 'papers') return { ...base, q: '', student: 'all', scope: 'all', dateFrom: '', dateTo: '', sort: 'dateDesc' }
  if (section === 'documents') return { ...base, q: '', type: 'all', student: 'all', dateFrom: '', dateTo: '', sort: 'createdDesc' }
  if (section === 'importedFiles') return { ...base, q: '', kind: 'all', student: 'all', dateFrom: '', dateTo: '' }
  if (section === 'communityPosts') return { ...base, q: '', kind: 'all', status: 'all', dateFrom: '', dateTo: '' }
  if (section === 'communityComments') return { ...base, q: '', dateFrom: '', dateTo: '' }
  if (section === 'logs') return { ...base, q: '', category: 'all', event: 'all', direction: 'all', dateFrom: '', dateTo: '' }
  return { ...base }
}
function auditSectionFilter(section) {
  if (!state.auditSectionFilters[section]) state.auditSectionFilters[section] = defaultAuditSectionFilter(section)
  return state.auditSectionFilters[section]
}
function auditDetailViewing() {
  return state.view === 'dataAudit' && (state.dataAuditAccountView || state.dataAuditView)
}

async function loadAuditList(force = false) {
  if (!isSuperAdmin()) return
  if (state.auditList.loading || (state.auditList.items && !force)) return
  state.auditList.loading = true
  state.auditList.error = ''
  if (state.view === 'dataAudit' && !auditDetailViewing() && state.dataAuditTab === 'accounts') render()
  try {
    const filter = state.auditListFilter || defaultAuditListFilter()
    const params = new URLSearchParams()
    for (const key of ['accountId', 'keyword', 'status', 'role', 'hasData', 'sort', 'pageSize']) {
      const value = String(filter[key] ?? '').trim()
      if (value && value !== 'all') params.set(key, value)
    }
    params.set('page', String(state.auditList.page || 1))
    const response = await fetch(`/api/superadmin/audit/accounts?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    state.auditList = {
      ...state.auditList, items: data.items || [], page: data.page || 1, total: data.total || 0, totalPages: data.totalPages || 1,
      totalAll: data.totalAll || 0, totals: data.totals || null, facets: data.facets || null, loading: false, error: '',
    }
  } catch (error) {
    state.auditList.error = error.message || String(error)
    if (state.auditList.items === null) state.auditList.items = []
  } finally {
    state.auditList.loading = false
    if (state.view === 'dataAudit' && !auditDetailViewing() && state.dataAuditTab === 'accounts') render()
  }
}

async function loadAuditGlobalLogs(force = false) {
  if (!isSuperAdmin()) return
  if (state.auditGlobalLogs.loading || (state.auditGlobalLogs.items && !force)) return
  state.auditGlobalLogs.loading = true
  state.auditGlobalLogs.error = ''
  if (state.view === 'dataAudit' && !auditDetailViewing() && state.dataAuditTab === 'events') render()
  try {
    const filter = state.auditGlobalFilter || defaultAuditGlobalFilter()
    const params = new URLSearchParams()
    for (const key of ['accountId', 'category', 'event', 'q', 'dateFrom', 'dateTo', 'pageSize']) {
      const value = String(filter[key] ?? '').trim()
      if (value && value !== 'all') params.set(key, value)
    }
    params.set('page', String(state.auditGlobalLogs.page || 1))
    const response = await fetch(`/api/superadmin/audit/logs?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    state.auditGlobalLogs = { ...state.auditGlobalLogs, items: data.items || [], page: data.page || 1, total: data.total || 0, totalPages: data.totalPages || 1, eventOptions: data.eventOptions || [], loading: false, error: '' }
  } catch (error) {
    state.auditGlobalLogs.error = error.message || String(error)
    if (state.auditGlobalLogs.items === null) state.auditGlobalLogs.items = []
  } finally {
    state.auditGlobalLogs.loading = false
    if (state.view === 'dataAudit' && !auditDetailViewing() && state.dataAuditTab === 'events') render()
  }
}

async function loadAuditSection(section = 'overview') {
  if (!isSuperAdmin()) return
  const isAccount = Boolean(state.dataAuditAccountView)
  const targetId = isAccount ? state.dataAuditAccountView : state.dataAuditView
  if (!targetId || state.auditSectionLoading) return
  const nextSection = ['overview', 'students', 'cards', 'papers', 'documents', 'importedFiles', 'communityPosts', 'communityComments', 'logs', 'ai'].includes(section) ? section : 'overview'
  state.auditSection = nextSection
  state.auditSectionLoading = true
  state.auditSectionError = ''
  state.auditItem = null
  state.auditItemError = ''
  state.auditItemLoading = false
  if (state.view === 'dataAudit') render()
  try {
    const params = new URLSearchParams({ section: nextSection })
    params.set(isAccount ? 'ownerId' : 'archiveId', targetId)
    if (nextSection !== 'overview') {
      const filter = auditSectionFilter(nextSection)
      for (const [key, value] of Object.entries(filter)) {
        const text = String(value ?? '').trim()
        if (text && text !== 'all') params.set(key, text)
      }
    }
    const endpoint = isAccount ? '/api/superadmin/audit/account' : '/api/superadmin/audit/archive'
    const response = await fetch(`${endpoint}?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    if (nextSection === 'overview') {
      if (isAccount) state.dataAuditAccountDetail = data.overview
      else state.dataAuditDetail = data.overview
    }
    state.auditSectionData = data
  } catch (error) {
    state.auditSectionError = error.message || String(error)
  } finally {
    state.auditSectionLoading = false
    if (state.view === 'dataAudit') render()
  }
}

async function openAuditAccount(ownerId) {
  if (!isSuperAdmin() || !ownerId) return
  state.dataAuditView = ''
  state.dataAuditDetail = null
  state.dataAuditDetailError = ''
  state.dataAuditAccountView = ownerId
  state.dataAuditAccountDetail = null
  state.dataAuditAccountError = ''
  state.dataAuditAccountLoading = false
  state.auditSection = 'overview'
  state.auditSectionData = null
  state.auditSectionLoading = false
  state.auditSectionError = ''
  state.auditSectionFilters = {}
  state.auditItem = null
  state.auditItemLoading = false
  state.auditItemError = ''
  render()
  await loadAuditSection('overview')
}
async function openAuditArchive(archiveId) {
  if (!isSuperAdmin() || !archiveId) return
  state.dataAuditAccountView = ''
  state.dataAuditAccountDetail = null
  state.dataAuditAccountError = ''
  state.dataAuditView = archiveId
  state.dataAuditDetail = null
  state.dataAuditDetailError = ''
  state.dataAuditDetailLoading = false
  state.auditSection = 'overview'
  state.auditSectionData = null
  state.auditSectionLoading = false
  state.auditSectionError = ''
  state.auditSectionFilters = {}
  state.auditItem = null
  state.auditItemLoading = false
  state.auditItemError = ''
  render()
  await loadAuditSection('overview')
}
function closeAuditDetail() {
  state.dataAuditAccountView = ''
  state.dataAuditAccountDetail = null
  state.dataAuditAccountError = ''
  state.dataAuditView = ''
  state.dataAuditDetail = null
  state.dataAuditDetailError = ''
  state.auditSection = 'overview'
  state.auditSectionData = null
  state.auditSectionLoading = false
  state.auditSectionError = ''
  state.auditSectionFilters = {}
  state.auditItem = null
  state.auditItemError = ''
  state.auditItemLoading = false
  render()
}
async function openAuditItem(section, itemId) {
  if (!isSuperAdmin() || !section || !itemId) return
  const isAccount = Boolean(state.dataAuditAccountView)
  const targetId = isAccount ? state.dataAuditAccountView : state.dataAuditView
  if (!targetId) return
  state.auditItem = null
  state.auditItemError = ''
  state.auditItemLoading = true
  render()
  try {
    const params = new URLSearchParams({ section, itemId })
    params.set(isAccount ? 'ownerId' : 'archiveId', targetId)
    const endpoint = isAccount ? '/api/superadmin/audit/account-item' : '/api/superadmin/audit/archive-item'
    const response = await fetch(`${endpoint}?${params.toString()}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.auditItem = body.data
  } catch (error) {
    state.auditItemError = error.message || String(error)
  } finally {
    state.auditItemLoading = false
    render()
  }
}
function closeAuditItem() {
  state.auditItem = null
  state.auditItemError = ''
  state.auditItemLoading = false
  render()
}
function auditSectionLabel(section) {
  return ({
    overview: '账号概览', students: '学生', cards: '题库', papers: '组卷', documents: '报告与文档',
    importedFiles: '导入 PDF', communityPosts: '社区帖子', communityComments: '社区评论',
    ai: 'AI 设置', logs: '操作日志',
  }[section] || section)
}

function auditLogSourceText(source) { return source === 'data' ? '数据操作' : '账号操作' }
function auditLogDirectionText(direction) {
  if (direction === 'actor') return '本账号发起'
  if (direction === 'subject') return '作用于本账号'
  return ''
}
function auditLogItemHtml(item, options = {}) {
  const details = item.details && typeof item.details === 'object' ? item.details : null
  const hasDetails = details && Object.values(details).some(value => value !== '' && value !== null && value !== undefined && !(typeof value === 'object' && !Object.keys(value).length))
  const actor = item.actor?.displayName ? `操作人 ${item.actor.displayName}${item.actor.accountId != null ? `（ID ${item.actor.accountId}）` : ''}` : ''
  const subject = item.subject?.displayName ? `关联账号 ${item.subject.displayName}${item.subject.accountId != null ? `（ID ${item.subject.accountId}）` : ''}` : ''
  const direction = auditLogDirectionText(item.direction)
  return `<div class="cuoti-audit-log-item">
    <div class="cuoti-audit-log-mark" data-source="${esc(item.source)}">${item.source === 'data' ? '数' : '账'}</div>
    <div class="cuoti-audit-log-main">
      <div class="cuoti-audit-log-title"><strong>${esc(item.eventLabel || item.event)}</strong><span class="cuoti-audit-pill" data-source="${esc(item.source)}">${esc(auditLogSourceText(item.source))}</span>${direction && options.showDirection ? `<span class="cuoti-audit-pill" data-direction="${esc(item.direction)}">${esc(direction)}</span>` : ''}</div>
      <p class="cuoti-audit-log-desc">${esc(item.description || item.eventLabel || '')}</p>
      <div class="cuoti-audit-log-meta"><span>${esc([actor, subject, accountDateText(item.at) || item.at].filter(Boolean).join(' · '))}</span><small>${esc(item.event || '')}</small></div>
      ${hasDetails ? `<details class="cuoti-audit-log-details"><summary>查看详情</summary><pre>${esc(auditJsonString(details))}</pre></details>` : ''}
    </div>
  </div>`
}

function auditLogJsonSafe(value, exclude = []) {
  const skip = new Set(exclude)
  const seen = new WeakSet()
  const redact = /api[-_]?key|authorization|secret|password/i
  return JSON.stringify(value, (key, item) => {
    if (key === 'ownerId' || skip.has(key) || redact.test(key)) return undefined
    if (item && typeof item === 'object') {
      if (seen.has(item)) return '[重复引用]'
      seen.add(item)
    }
    return item
  }, 2)
}
function auditJsonString(value) { try { return auditLogJsonSafe(value) } catch { return String(value) } }
function auditJsonBlockHtml(value, exclude = []) {
  let text = ''
  try { text = auditLogJsonSafe(value, exclude) } catch { text = String(value) }
  return `<pre class="cuoti-audit-pre">${esc(text)}</pre>`
}

function auditOptionHtml(options, current, allLabel = '全部') {
  const first = allLabel ? `<option value="all"${current === 'all' || current === '' ? ' selected' : ''}>${esc(allLabel)}</option>` : ''
  return first + (options || []).map(option => {
    const value = Array.isArray(option) ? option[0] : option
    const label = Array.isArray(option) ? option[1] : option
    return `<option value="${esc(String(value))}"${String(current) === String(value) ? ' selected' : ''}>${esc(String(label))}</option>`
  }).join('')
}
function auditFilterFieldHtml(label, inner, cls = '') {
  return `<label class="cuoti-audit-filter-field ${cls}"><span>${esc(label)}</span>${inner}</label>`
}
function auditSelectControl(attr, current, options, allLabel = '全部', auto = true) {
  return `<select ${attr}${auto ? ' data-audit-auto="1"' : ''}>${auditOptionHtml(options, current, allLabel)}</select>`
}
function auditInputControl(attr, value, placeholder = '', enter = '') {
  return `<input type="text" ${attr}${enter ? ` data-audit-enter="${enter}"` : ''} value="${esc(value || '')}" placeholder="${esc(placeholder)}" autocomplete="off">`
}
function auditFilterActionsHtml(attr) {
  return `<div class="cuoti-audit-filter-actions"><button class="cuoti-btn cuoti-primary" type="button" data-audit-search="${attr}">搜索</button><button class="cuoti-btn" type="button" data-audit-reset="${attr}">重置筛选</button></div>`
}

function auditListFiltersHtml() {
  const f = state.auditListFilter || defaultAuditListFilter()
  const facets = state.auditList.facets || {}
  return `<div class="cuoti-audit-filter-grid">
    ${auditFilterFieldHtml('账号 ID', auditInputControl('data-audit-list-filter="accountId"', f.accountId, '输入账号 ID', 'list'))}
    ${auditFilterFieldHtml('搜索', auditInputControl('data-audit-list-filter="keyword"', f.keyword, '姓名 / 邮箱 / 账号 ID', 'list'))}
    ${auditFilterFieldHtml('账号状态', auditSelectControl('data-audit-list-filter="status"', f.status, (facets.statuses || ['active', 'disabled', 'pending', 'rejected']).map(status => [status, auditStatusText(status)])))}
    ${auditFilterFieldHtml('账号角色', auditSelectControl('data-audit-list-filter="role"', f.role, [['super_admin', '超级管理员'], ['user', '教师']]))}
    ${auditFilterFieldHtml('数据情况', auditSelectControl('data-audit-list-filter="hasData"', f.hasData, [['yes', '有业务数据'], ['no', '暂无业务数据']]))}
    ${auditFilterFieldHtml('排序', auditSelectControl('data-audit-list-filter="sort"', f.sort, [['accountId', '账号 ID'], ['lastLoginDesc', '最近登录'], ['createdDesc', '最近注册'], ['name', '显示名'], ['studentsDesc', '学生最多'], ['cardsDesc', '题目最多'], ['papersDesc', '组卷最多'], ['documentsDesc', '文档最多']]))}
    ${auditFilterFieldHtml('每页显示', auditSelectControl('data-audit-list-filter="pageSize"', String(f.pageSize), [['10', '10 条'], ['20', '20 条'], ['50', '50 条']]))}
    ${auditFilterActionsHtml('list')}
  </div>`
}
function auditAccountsPageHtml() {
  const list = state.auditList
  const totals = list.totals || {}
  let body = ''
  if (list.loading && list.items === null) body = '<div class="cuoti-loading">正在读取账号数据…</div>'
  else if (list.error) body = `<div class="cuoti-audit-error">${esc(list.error)}<button class="cuoti-btn" type="button" data-audit-list-refresh>重试</button></div>`
  else if (!list.items?.length) body = '<div class="cuoti-audit-empty"><strong>没有符合条件的账号</strong><p>可以清空账号 ID 或搜索词，或调整状态、角色和数据情况筛选。</p></div>'
  else body = `<div class="cuoti-audit-rows">${list.items.map(account => `<div class="cuoti-audit-account-row" data-data-audit-account-row="${esc(account.id)}">
    <div class="cuoti-audit-row-main">
      <div class="cuoti-audit-row-title"><strong>${esc(account.displayName || '未命名账号')}</strong><span class="cuoti-account-handle">ID ${esc(String(account.accountId ?? ''))}</span><span class="cuoti-audit-pill" data-role="${esc(account.role || 'user')}">${esc(auditRoleText(account.role || 'user'))}</span><span class="cuoti-audit-pill" data-status="${esc(account.status || 'active')}">${esc(auditStatusText(account.status || 'active'))}</span></div>
      <div class="cuoti-audit-row-meta"><span>${account.email ? `邮箱 ${esc(account.email)}` : '未填写邮箱'}</span><span>注册 ${esc(accountDateText(account.createdAt) || '未知')}</span><span>最近登录 ${esc(accountDateText(account.lastLoginAt) || '从未登录')}</span></div>
      <div class="cuoti-audit-count-chips">${[
        ['students', '学生'], ['wrongCards', '错题'], ['similarCards', '同类型题'], ['papers', '组卷'], ['reports', '报告'], ['profiles', '画像'], ['documents', '文档'], ['importedFiles', '导入 PDF'], ['communityPosts', '社区帖子'], ['communityComments', '社区评论'],
      ].map(([key, label]) => `<span class="cuoti-audit-count-chip${Number(account.counts?.[key]) ? '' : ' is-empty'}">${label} ${Number(account.counts?.[key]) || 0}</span>`).join('')}</div>
    </div>
    <div class="cuoti-audit-row-actions"><button class="cuoti-btn cuoti-primary" type="button" data-data-audit-account="${esc(account.id)}">查看全部数据</button></div>
  </div>`).join('')}</div>${auditPaginationHtml(list, 'list')}`
  const tiles = [
    ['accounts', '账号总数', totalAuditNumber(totals.accounts ?? list.total)], ['students', '学生总数', totals.students], ['cards', '错题与同类型题', totals.cards], ['papers', '组卷', totals.papers], ['documents', '报告与文档', totals.documents], ['communityPosts', '社区帖子', totals.communityPosts],
  ]
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-toolbar"><div><p class="cuoti-account-note">只读查看每个账号的全部业务数据、报告与文档、社区内容、AI 设置和操作日志；筛选和搜索都在服务端完成，不修改任何数据。</p></div><div><button class="cuoti-btn" type="button" data-audit-list-refresh>刷新</button></div></div>
    <div class="cuoti-audit-stat-grid">${tiles.map(([key, label, value]) => `<div class="cuoti-audit-stat"><span>${esc(label)}</span><strong>${esc(String(Number(value) || 0))}</strong></div>`).join('')}</div>
    <section class="cuoti-account-card cuoti-audit-panel">
      <div class="cuoti-audit-panel-head"><h3>账号列表</h3><small>${list.totalAll ? `全部 ${list.totalAll} 个账号 · 当前筛选 ${list.total || 0} 个` : '可按账号 ID、姓名、邮箱、状态、角色和数据情况筛选'}</small></div>
      ${auditListFiltersHtml()}
      ${body}
    </section>
  </div>`
}
function totalAuditNumber(value) { return Number(value) || 0 }

function filteredAuditArchives() {
  const f = state.auditArchiveFilter || defaultAuditArchiveFilter()
  const accountId = String(f.accountId || '').trim()
  const keyword = String(f.keyword || '').trim().toLowerCase()
  return (state.dataAudits || []).filter(archive => {
    if (accountId && String(archive.targetAccountId ?? '') !== accountId && String(archive._id || '') !== accountId) return false
    if (f.dateFrom && String(archive.createdAt || '').slice(0, 10) < f.dateFrom) return false
    if (f.dateTo && String(archive.createdAt || '').slice(0, 10) > f.dateTo) return false
    if (keyword) {
      const hay = [archive.targetDisplayName, archive.targetEmail, archive.targetAccountId, archive._id, archive.hostDisplayName].join(' ').toLowerCase()
      if (!hay.includes(keyword)) return false
    }
    return true
  })
}
function auditArchiveFiltersHtml() {
  const f = state.auditArchiveFilter || defaultAuditArchiveFilter()
  return `<div class="cuoti-audit-filter-grid">
    ${auditFilterFieldHtml('原账号 ID', auditInputControl('data-audit-archive-filter="accountId"', f.accountId, '输入原账号 ID', 'archive'))}
    ${auditFilterFieldHtml('搜索', auditInputControl('data-audit-archive-filter="keyword"', f.keyword, '姓名 / 原邮箱 / 归档 ID', 'archive'))}
    ${auditFilterFieldHtml('归档日期从', `<input type="date" data-audit-archive-filter="dateFrom" data-audit-auto="1" value="${esc(f.dateFrom || '')}">`)}
    ${auditFilterFieldHtml('归档日期到', `<input type="date" data-audit-archive-filter="dateTo" data-audit-auto="1" value="${esc(f.dateTo || '')}">`)}
    ${auditFilterFieldHtml('每页显示', auditSelectControl('data-audit-archive-filter="pageSize"', String(f.pageSize), [['10', '10 条'], ['20', '20 条'], ['50', '50 条']]))}
    ${auditFilterActionsHtml('archive')}
  </div>`
}
function auditArchivesPageHtml() {
  const list = state.dataAudits
  const loading = state.dataAuditsLoading && list === null
  const error = state.dataAuditsError
  const filtered = filteredAuditArchives()
  const filter = state.auditArchiveFilter || defaultAuditArchiveFilter()
  const pageSize = Number(filter.pageSize) || 10
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(Math.max(1, Number(filter.page) || 1), pages)
  filter.page = page
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize)
  let body = ''
  if (loading) body = '<div class="cuoti-loading">正在读取注销归档…</div>'
  else if (error) body = `<div class="cuoti-audit-error">${esc(error)}</div>`
  else if (!rows.length) body = '<div class="cuoti-audit-empty"><strong>没有符合条件的归档</strong><p>可以调整原账号 ID、搜索词或归档日期。</p></div>'
  else body = `<div class="cuoti-audit-rows">${rows.map(archive => `<div class="cuoti-audit-account-row" data-data-audit-row="${esc(archive._id)}">
    <div class="cuoti-audit-row-main">
      <div class="cuoti-audit-row-title"><strong>${esc(archive.targetDisplayName || '未命名账号')}</strong><span class="cuoti-account-handle">原 ID ${esc(String(archive.targetAccountId ?? ''))}</span><span class="cuoti-audit-pill" data-status="deleted">已注销</span></div>
      <div class="cuoti-audit-row-meta"><span>归档于 ${esc(accountDateText(archive.createdAt) || '')}</span><span>操作人 ${esc(archive.hostDisplayName || '超级管理员')}</span>${archive.targetEmail ? `<span>原邮箱 ${esc(archive.targetEmail)}</span>` : ''}</div>
      <div class="cuoti-audit-row-meta"><span>${esc(dataAuditCountText(archive.counts))}</span><span>归档 ID ${esc(archive._id)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions"><button class="cuoti-btn cuoti-primary" type="button" data-data-audit-view="${esc(archive._id)}">查看归档全部内容</button></div>
  </div>`).join('')}</div><div class="cuoti-audit-pagination"><span>第 ${page} / ${pages} 页 · 共 ${filtered.length} 条</span><div><button class="cuoti-btn" type="button" data-audit-archive-page="first"${page <= 1 ? ' disabled' : ''}>首页</button><button class="cuoti-btn" type="button" data-audit-archive-page="prev"${page <= 1 ? ' disabled' : ''}>上一页</button><button class="cuoti-btn" type="button" data-audit-archive-page="next"${page >= pages ? ' disabled' : ''}>下一页</button><button class="cuoti-btn" type="button" data-audit-archive-page="last"${page >= pages ? ' disabled' : ''}>末页</button></div></div>`
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-toolbar"><div><p class="cuoti-account-note">这里保存账号注销前的完整工作区归档内容、账号轨迹和操作日志，仍可筛选、搜索和逐条查看原始内容。</p></div><div><button class="cuoti-btn" type="button" data-audit-archive-refresh>刷新</button></div></div>
    <section class="cuoti-account-card cuoti-audit-panel">
      <div class="cuoti-audit-panel-head"><h3>注销归档</h3><small>共 ${(list || []).length} 份归档 · 当前筛选 ${filtered.length} 份 · 仅超级管理员可查看</small></div>
      ${auditArchiveFiltersHtml()}
      ${body}
    </section>
  </div>`
}

function auditGlobalFiltersHtml() {
  const f = state.auditGlobalFilter || defaultAuditGlobalFilter()
  const events = (state.auditGlobalLogs.eventOptions || []).map(event => [event, accountAuditLabel(event)])
  return `<div class="cuoti-audit-filter-grid">
    ${auditFilterFieldHtml('账号 ID', auditInputControl('data-audit-global-filter="accountId"', f.accountId, '输入账号 ID', 'global'))}
    ${auditFilterFieldHtml('搜索', auditInputControl('data-audit-global-filter="q"', f.q, '事件 / 操作人 / 详情关键词', 'global'))}
    ${auditFilterFieldHtml('日志来源', auditSelectControl('data-audit-global-filter="category"', f.category, [['account', '账号操作'], ['data', '数据操作']]))}
    ${auditFilterFieldHtml('事件类型', auditSelectControl('data-audit-global-filter="event"', f.event, events, '全部事件'))}
    ${auditFilterFieldHtml('日期从', `<input type="date" data-audit-global-filter="dateFrom" data-audit-auto="1" value="${esc(f.dateFrom || '')}">`)}
    ${auditFilterFieldHtml('日期到', `<input type="date" data-audit-global-filter="dateTo" data-audit-auto="1" value="${esc(f.dateTo || '')}">`)}
    ${auditFilterFieldHtml('每页显示', auditSelectControl('data-audit-global-filter="pageSize"', String(f.pageSize), [['20', '20 条'], ['50', '50 条'], ['100', '100 条']]))}
    ${auditFilterActionsHtml('global')}
  </div>`
}
function accountAuditLabel(event) {
  const known = {
    login_success: '密码登录成功', login_code: '验证码登录', logout: '退出登录', registration_created: '提交注册申请', registration_approved: '注册申请通过', registration_rejected: '注册申请未通过', profile_updated: '修改个人资料', password_changed: '修改密码', password_reset: '邮箱重置密码', email_verified: '验证邮箱', verification_sent: '发送验证码', account_request_created: '提交账号申请', account_request_updated: '修改账号申请', account_request_withdrawn: '撤回账号申请', account_request_deleted: '删除账号申请', account_request_deleted_batch: '批量删除账号申请', account_request_rejected: '拒绝账号申请', account_request_approved: '通过账号申请', superadmin_user_updated: '管理员修改账号信息', superadmin_user_deleted: '管理员注销账号并归档', superadmin_users_deleted_batch: '管理员批量注销账号', data_exported: '导出数据包', data_imported: '导入数据包', data_transferred: '复制数据给账号', account_deleted_archive: '注销账号并归档', community_post_created: '发布社区帖子', community_post_reviewed: '审核社区帖子', community_post_removed: '撤下社区帖子', community_post_restored: '恢复社区帖子', community_comment_created: '发表社区评论', community_comment_deleted: '删除社区评论', community_settings_updated: '更新社区公约与审核设置',
  }
  return known[event] || event
}
function auditGlobalEventsPageHtml() {
  const logs = state.auditGlobalLogs
  let body = ''
  if (logs.loading && logs.items === null) body = '<div class="cuoti-loading">正在读取操作日志…</div>'
  else if (logs.error) body = `<div class="cuoti-audit-error">${esc(logs.error)}<button class="cuoti-btn" type="button" data-audit-global-refresh>重试</button></div>`
  else if (!logs.items?.length) body = '<div class="cuoti-audit-empty"><strong>没有符合条件的操作日志</strong><p>可以清空账号 ID、关键字或日期范围后重试。</p></div>'
  else body = `<div class="cuoti-audit-log-list">${logs.items.map(item => auditLogItemHtml(item)).join('')}</div>${auditPaginationHtml(logs, 'global')}`
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-toolbar"><div><p class="cuoti-account-note">集中查看账号登录、资料修改、注册审批、管理员操作、数据导入导出、数据转移、社区发布与审核等操作轨迹，可按账号、事件、日期和关键词筛选。</p></div><div><button class="cuoti-btn" type="button" data-audit-global-refresh>刷新</button></div></div>
    <section class="cuoti-account-card cuoti-audit-panel">
      <div class="cuoti-audit-panel-head"><h3>操作记录</h3><small>${logs.total ? `当前筛选 ${logs.total} 条` : '账号操作与数据操作统一时间线'}</small></div>
      ${auditGlobalFiltersHtml()}
      ${body}
    </section>
  </div>`
}


function auditImportedKindText(kind) { return kind === 'paper_pdf' ? '组卷 PDF' : kind === 'report_pdf' ? '报告 PDF' : (kind || '导入文件') }
function auditCommunityKindText(kind) { return kind === 'share' ? '分享' : '求助' }
function auditCommunityStatusText(status) { return ({ pending: '审核中', published: '已发布', removed: '已撤下', rejected: '未通过' }[status] || status || '未知') }
function auditItemButtonHtml(section, id, label = '查看全部字段') {
  return `<button class="cuoti-btn" type="button" data-audit-item-open="${esc(id)}" data-audit-item-section="${esc(section)}">${esc(label)}</button>`
}

function auditSectionFiltersControlsHtml(overview) {
  const section = state.auditSection
  const f = auditSectionFilter(section)
  const facets = overview?.facets || {}
  const sel = (key, label, options, allLabel = '全部') => auditFilterFieldHtml(label, auditSelectControl(`data-audit-filter="${key}"`, f[key], options, allLabel))
  const input = (key, label, placeholder) => auditFilterFieldHtml(label, auditInputControl(`data-audit-filter="${key}"`, f[key], placeholder, 'section'), key === 'q' ? 'cuoti-audit-q-field' : '')
  const date = (key, label) => auditFilterFieldHtml(label, `<input type="date" data-audit-filter="${key}" data-audit-auto="1" value="${esc(f[key] || '')}">`)
  const pageSizeOptions = (section === 'logs' ? [10, 15, 30, 50] : [5, 10, 20, 50]).map(size => [String(size), `${size} 条`])
  const pageSize = sel('pageSize', '每页显示', pageSizeOptions)
  let fields = []
  if (section === 'students') {
    fields = [
      input('q', '搜索', '姓名 / 年级 / 分组 / 学生 ID'),
      sel('grade', '年级', (facets.studentGrades || []).map(value => [value, value])),
      sel('group', '分组', [...(facets.studentGroups || []).map(value => [value, value]), ...(facets.blanks?.studentGroup ? [['__none__', '未分组']] : [])]),
      sel('sort', '排序', [['name', '姓名 A-Z'], ['nameDesc', '姓名 Z-A'], ['newest', '最新创建'], ['oldest', '最早创建']]),
      pageSize,
    ]
  } else if (section === 'cards') {
    fields = [
      input('q', '搜索', '题目 / 学生 / 知识点 / 错因 / 解析 / 标签 / 来源'),
      sel('cardType', '题目类型', [['wrong', '错题'], ['similar', '同类型题']]),
      sel('student', '学生', [...(facets.cardStudents || []).map(value => [value, value]), ...(facets.blanks?.cardStudent ? [['__none__', '未指定学生']] : [])]),
      sel('grade', '年级', (facets.cardGrades || []).map(value => [value, value])),
      sel('topic', '专题', (facets.cardTopics || []).map(value => [value, value])),
      sel('point', '知识点', (facets.cardPoints || []).map(value => [value, value])),
      sel('cause', '错因', (facets.cardCauses || []).map(value => [value, value])),
      sel('difficulty', '难度', (facets.cardDifficulties || []).map(value => [value, value])),
      sel('status', '分析状态', (facets.cardStatuses || []).map(value => [value, value])),
      sel('source', '来源', (facets.cardSources || []).map(value => [value, value])),
      sel('tag', '标签', (facets.cardTags || []).map(value => [value, value])),
      sel('hasImages', '图片附件', [['yes', '有图片'], ['no', '无图片']]),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      sel('sort', '排序', [['dateDesc', '日期最新'], ['dateAsc', '日期最早'], ['reviewCountDesc', '复习次数最多'], ['updatedDesc', '最近修改']]),
      pageSize,
    ]
  } else if (section === 'papers') {
    fields = [
      input('q', '搜索', '组卷标题 / 学生 / 题目 / 答案'),
      sel('student', '学生', (facets.paperStudents || []).map(value => [value, value])),
      sel('scope', '组卷范围', [['student', '学生组卷'], ['all', '跨学生组卷']]),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      sel('sort', '排序', [['dateDesc', '日期最新'], ['dateAsc', '日期最早'], ['createdAsc', '创建时间最早'], ['title', '标题']]),
      pageSize,
    ]
  } else if (section === 'documents') {
    const types = [...new Set([...(facets.documentTypes || []), '学习报告', '学生画像分析'])]
    fields = [
      input('q', '搜索', '标题 / 学生 / 类型 / 摘要 / 正文 / 报告内容'),
      sel('type', '文档类型', types.map(value => [value, value])),
      sel('student', '学生', (facets.documentStudents || []).map(value => [value, value])),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      sel('sort', '排序', [['createdDesc', '创建时间最新'], ['dateAsc', '创建时间最早'], ['updatedDesc', '最近修改']]),
      pageSize,
    ]
  } else if (section === 'importedFiles') {
    fields = [
      input('q', '搜索', '文件标题 / 文件名 / 学生 / 类型'),
      sel('kind', '导入类型', (facets.importedKinds || []).map(value => [value, auditImportedKindText(value)])),
      sel('student', '学生', (facets.importedStudents || []).map(value => [value, value])),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      pageSize,
    ]
  } else if (section === 'communityPosts') {
    fields = [
      input('q', '搜索', '帖子标题 / 正文 / 审核说明 / 撤下原因'),
      sel('kind', '帖子分类', [['help', '求助'], ['share', '分享']]),
      sel('status', '帖子状态', [['pending', '审核中'], ['published', '已发布'], ['removed', '已撤下'], ['rejected', '未通过']]),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      pageSize,
    ]
  } else if (section === 'communityComments') {
    fields = [
      input('q', '搜索', '评论正文'),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      pageSize,
    ]
  } else if (section === 'logs') {
    const eventOptions = (state.auditSectionData?.eventOptions || []).map(event => [event, accountAuditLabel(event)])
    fields = [
      input('q', '搜索', '事件 / 操作人 / 详情关键词'),
      sel('category', '日志来源', [['account', '账号操作'], ['data', '数据操作']]),
      sel('event', '事件类型', eventOptions, '全部事件'),
      sel('direction', '方向', [['actor', '本账号发起'], ['subject', '作用于本账号']]),
      date('dateFrom', '日期从'), date('dateTo', '日期到'),
      pageSize,
    ]
  }
  return fields.length ? `<div class="cuoti-audit-filter-grid">${fields.join('')}${auditFilterActionsHtml('section')}</div>` : ''
}

function auditStudentsRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">学</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.name || '未命名学生')}</strong><span class="cuoti-audit-pill">${esc(item.grade || '未填写年级')}</span>${item.group ? `<span class="cuoti-audit-pill">分组 ${esc(item.group)}</span>` : ''}</div>
      <div class="cuoti-audit-row-meta"><span>创建 ${esc(accountDateText(item.createdAt) || '未知')}</span><span>学生 ID ${esc(item.id)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('students', item.id)}</div>
  </div>`).join('')
}
function auditCardsRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row cuoti-audit-row-card">
    <div class="cuoti-audit-row-mark">${item.type === 'similar' ? '类' : '题'}</div>
    <div class="cuoti-audit-row-main">
      <div class="cuoti-audit-row-title"><strong>${esc(item.student || '未指定学生')}</strong><span class="cuoti-audit-pill" data-kind="${item.type === 'similar' ? 'similar' : 'wrong'}">${item.type === 'similar' ? '同类型题' : '错题'}</span><span class="cuoti-audit-pill">${esc(item.date || '无日期')}</span>${item.status ? `<span class="cuoti-audit-pill">${esc(item.status)}</span>` : ''}</div>
      <div class="cuoti-audit-row-meta"><span>${esc([item.grade, item.topic, item.point, item.cause, item.difficulty].filter(Boolean).join(' · ') || '未填写分类信息')}</span></div>
      <p class="cuoti-audit-row-text">${esc(item.text || '（图片题或暂无文字题干）')}</p>
      <div class="cuoti-audit-row-meta"><span>${item.imageCount ? `图片 ${item.imageCount} 张` : '无图片'} · 复习 ${Number(item.reviewCount) || 0} 次${item.tags?.length ? ` · 标签 ${esc(item.tags.join('、'))}` : ''}${item.source ? ` · 来源 ${esc(item.source)}` : ''}</span><span>ID ${esc(item.originalId || item.id)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('cards', item.id)}</div>
  </div>`).join('')
}
function auditPapersRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">卷</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.title || '未命名组卷')}</strong><span class="cuoti-audit-pill">${esc(item.scope === 'all' ? '跨学生' : '学生组卷')}</span><span class="cuoti-audit-pill">${esc(item.date || '无日期')}</span></div>
      <div class="cuoti-audit-row-meta"><span>${esc(item.student || '未指定学生')} · ${Number(item.itemCount) || 0} 道题 · 作答记录 ${Number(item.resultCount) || 0} 条${item.answerMode ? ` · 答案 ${esc(item.answerMode)}` : ''}</span></div>
      <div class="cuoti-audit-row-meta"><span>创建 ${esc(accountDateText(item.createdAt) || '未知')}${item.completedAt ? ` · 完成 ${esc(accountDateText(item.completedAt))}` : ''}</span><span>ID ${esc(item.id)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('papers', item.id)}</div>
  </div>`).join('')
}
function auditDocumentsRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">${item.type === '学生画像分析' ? '像' : item.type === '学习报告' ? '报' : '文'}</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.title || '未命名文档')}</strong>${item.type ? `<span class="cuoti-audit-pill">${esc(item.type)}</span>` : ''}</div>
      <div class="cuoti-audit-row-meta"><span>${esc(item.student || '未指定学生')}${item.grade ? ` · ${esc(item.grade)}` : ''}${item.confidence ? ` · 置信度 ${esc(item.confidence)}` : ''}${item.model ? ` · ${esc(item.model)}` : ''}</span></div>
      ${item.excerpt ? `<p class="cuoti-audit-row-text">${esc(item.excerpt)}</p>` : ''}
      <div class="cuoti-audit-row-meta"><span>创建 ${esc(accountDateText(item.createdAt) || '未知')}${item.updatedAt ? ` · 更新 ${esc(accountDateText(item.updatedAt))}` : ''} · ${Math.round((Number(item.size) || 0) / 1024)} KB</span><span>ID ${esc(item.originalId || item.id)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('documents', item.id)}</div>
  </div>`).join('')
}
function auditImportedRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">PDF</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.title || item.name || '导入文件')}</strong><span class="cuoti-audit-pill">${esc(auditImportedKindText(item.kind))}</span></div>
      <div class="cuoti-audit-row-meta"><span>${esc(item.student || '未关联学生')}${item.name ? ` · ${esc(item.name)}` : ''}</span><span>${esc(accountDateText(item.createdAt) || '')}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('importedFiles', item.id, '查看文件信息')}</div>
  </div>`).join('')
}
function auditCommunityPostsRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">${item.kind === 'share' ? '享' : '求'}</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.title || '未命名帖子')}</strong><span class="cuoti-audit-pill" data-kind="${item.kind}">${esc(auditCommunityKindText(item.kind))}</span><span class="cuoti-audit-pill" data-status="${esc(item.status)}">${esc(auditCommunityStatusText(item.status))}</span></div>
      <p class="cuoti-audit-row-text">${esc(item.excerpt || '（无正文）')}</p>
      <div class="cuoti-audit-row-meta"><span>${esc(accountDateText(item.createdAt) || '未知')} · 赞 ${Number(item.likesCount) || 0} · 评论 ${Number(item.commentCount) || 0} · 附件 ${Number(item.mediaCount) || 0} 个</span>${item.reviewNote ? `<span>审核说明：${esc(item.reviewNote)}</span>` : ''}${item.removedReason ? `<span>撤下原因：${esc(item.removedReason)}</span>` : ''}</div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('communityPosts', item.id, '查看帖子全文')}</div>
  </div>`).join('')
}
function auditCommunityCommentsRowsHtml(items) {
  return items.map(item => `<div class="cuoti-audit-row">
    <div class="cuoti-audit-row-mark">评</div>
    <div class="cuoti-audit-row-main"><div class="cuoti-audit-row-title"><strong>${esc(item.postTitle || '未命名帖子')}</strong><span class="cuoti-audit-pill" data-status="${esc(item.status)}">${esc(auditCommunityStatusText(item.status))}</span></div>
      <p class="cuoti-audit-row-text">${esc(item.content || '')}</p>
      <div class="cuoti-audit-row-meta"><span>${esc(accountDateText(item.createdAt) || '未知')} · 赞 ${Number(item.likesCount) || 0}</span><span>帖子 ${esc(item.postId)}</span></div>
    </div>
    <div class="cuoti-audit-row-actions">${auditItemButtonHtml('communityComments', item.id, '查看评论详情')}</div>
  </div>`).join('')
}

function auditAiHtml(summary) {
  if (!summary) return '<div class="cuoti-audit-empty"><strong>没有可读取的 AI 设置</strong><p>该账号没有本地 AI 配置文件。</p></div>'
  const configs = Array.isArray(summary.configs) ? summary.configs : []
  const configCards = configs.length ? `<div class="cuoti-audit-ai-configs">${configs.map(config => `<div class="cuoti-audit-ai-config">
    <div class="cuoti-audit-row-title"><strong>${esc(config.name || '未命名配置')}</strong>${String(config.id) === String(summary.activeConfigId) ? '<span class="cuoti-audit-pill" data-status="active">当前使用</span>' : ''}</div>
    <small>模型 ${esc(config.model || '未配置')}</small><small>API 地址 ${esc(config.baseUrl || '未配置')}</small><small>密钥 ${config.hasKey ? '已配置（出于安全不显示内容）' : '未配置'}</small>
  </div>`).join('')}</div>` : '<div class="cuoti-audit-empty"><strong>该账号尚未配置 AI 模型</strong></div>'
  const prompts = summary.prompts ? auditLogJsonSafe(summary.prompts) : ''
  return `<div class="cuoti-audit-ai">${configCards}
    <details class="cuoti-audit-json-details"><summary>查看该账号保存的提示词、分析与大纲配置</summary>${prompts ? `<pre class="cuoti-audit-pre">${esc(prompts)}</pre>` : '<div class="cuoti-audit-empty">没有保存提示词配置。</div>'}</details>
    <p class="cuoti-account-note">AI 设置来自该账号的本地配置文件。审计页可以查看模型名称、API 地址、是否有密钥以及提示词配置，但不会返回 API Key 明文。</p>
  </div>`
}

function auditSectionRowsHtml(section, items) {
  if (section === 'students') return auditStudentsRowsHtml(items)
  if (section === 'cards') return auditCardsRowsHtml(items)
  if (section === 'papers') return auditPapersRowsHtml(items)
  if (section === 'documents') return auditDocumentsRowsHtml(items)
  if (section === 'importedFiles') return auditImportedRowsHtml(items)
  if (section === 'communityPosts') return auditCommunityPostsRowsHtml(items)
  if (section === 'communityComments') return auditCommunityCommentsRowsHtml(items)
  return ''
}

function auditFactsGridHtml(facts) {
  const rows = facts.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')
  if (!rows.length) return ''
  return `<div class="cuoti-audit-facts">${rows.map(([label, value]) => `<div class="cuoti-audit-fact"><span>${esc(label)}</span><strong>${esc(String(value))}</strong></div>`).join('')}</div>`
}
function auditTextBlockHtml(label, value) {
  if (value === undefined || value === null || String(value).trim() === '') return ''
  return `<section class="cuoti-audit-item-block"><h4>${esc(label)}</h4><div class="cuoti-audit-item-text">${esc(String(value))}</div></section>`
}
function auditImagesHtml(images) {
  const list = Array.isArray(images) ? images : []
  const sources = list.map(item => {
    if (typeof item === 'string') return item
    return item?.url || item?.dataUrl || item?.src || item?.path || ''
  }).filter(Boolean)
  if (!sources.length) return ''
  return `<section class="cuoti-audit-item-block"><h4>图片附件（${sources.length} 张）</h4><div class="cuoti-audit-images">${sources.map((src, index) => `<img src="${esc(src)}" alt="图片 ${index + 1}" loading="lazy">`).join('')}</div></section>`
}

function auditAccountInfoHtml(detail) {
  const profile = detail.profile || {}
  const facts = [
    ['账号角色', auditRoleText(detail.role || 'user')], ['账号状态', auditStatusText(detail.status || 'active')],
    ['邮箱', detail.email || '未填写'], ['账号 ID', String(detail.accountId ?? '')], ['账号注册时间', accountDateText(detail.createdAt) || '未知'],
    ['最近登录', accountDateText(detail.lastLoginAt) || '从未登录'], ['最近更新', accountDateText(detail.updatedAt) || '未知'],
    ['学校', profile.school], ['学科', profile.subject], ['联系方式', profile.contact], ['生日', profile.birthday], ['头像', profile.hasAvatar ? '已上传头像' : '未上传头像'], ['个人简介', profile.bio],
  ]
  return `<section class="cuoti-account-card cuoti-audit-profile-card"><div class="cuoti-audit-profile-head"><div class="cuoti-audit-profile-avatar">${esc(String(detail.displayName || '?').slice(0, 1))}</div><div><h3>${esc(detail.displayName || '未命名账号')}</h3><small>ID ${esc(String(detail.accountId ?? ''))} · ${esc(auditRoleText(detail.role || 'user'))} · ${esc(auditStatusText(detail.status || 'active'))}</small></div></div>${auditFactsGridHtml(facts)}</section>`
}
function auditArchiveInfoHtml(detail) {
  const facts = [
    ['原账号 ID', String(detail.accountId ?? '')], ['原邮箱', detail.email || '未填写'], ['归档时间', accountDateText(detail.archivedAt) || '未知'],
    ['归档操作人', detail.archivedBy?.displayName || '超级管理员'], ['归档 ID', detail.id], ['账号状态', '已注销（只读归档）'],
  ]
  return `<section class="cuoti-account-card cuoti-audit-profile-card"><div class="cuoti-audit-profile-head"><div class="cuoti-audit-profile-avatar">${esc(String(detail.displayName || '?').slice(0, 1))}</div><div><h3>${esc(detail.displayName || '未命名账号')}</h3><small>只读归档 · 原账号已注销</small></div></div>${auditFactsGridHtml(facts)}</section>`
}

function auditTabDefinitions(isArchive = false) {
  const all = [
    ['overview', '账号概览', null], ['students', '学生', 'students'], ['cards', '题库', 'cards'], ['papers', '组卷', 'papers'],
    ['documents', '报告与文档', 'documents'], ['importedFiles', '导入 PDF', 'importedFiles'],
    ['communityPosts', '社区帖子', 'communityPosts'], ['communityComments', '社区评论', 'communityComments'], ['ai', 'AI 设置', 'aiConfigs'], ['logs', '操作日志', 'logs'],
  ]
  if (!isArchive) return all
  return all.filter(([key]) => ['overview', 'students', 'cards', 'papers', 'documents', 'logs'].includes(key))
}
function auditTabsHtml(detail, isArchive = false) {
  const counts = detail.counts || {}
  return `<nav class="cuoti-audit-tabs" aria-label="数据审计分区">${auditTabDefinitions(isArchive).map(([key, label, countKey]) => {
    const count = countKey ? Number(counts[countKey]) || 0 : null
    const active = state.auditSection === key
    return `<button class="cuoti-audit-tab" type="button" data-audit-section="${key}"${active ? ' data-active="true" aria-current="page"' : ''}>${esc(label)}${countKey ? `<span>${count}</span>` : ''}</button>`
  }).join('')}</nav>`
}

function auditOverviewTilesHtml(detail, isArchive = false) {
  const counts = detail.counts || {}
  const tiles = [
    ['students', '学生', counts.students], ['cards', '错题与同类型题', counts.cards], ['papers', '组卷', counts.papers],
    ['documents', '报告与文档', counts.documents], ['importedFiles', '导入 PDF', counts.importedFiles],
    ...(isArchive ? [] : [['communityPosts', '社区帖子', counts.communityPosts], ['communityComments', '社区评论', counts.communityComments], ['ai', 'AI 模型配置', counts.aiConfigs]]),
    ['logs', '操作日志', counts.logs],
  ]
  return `<div class="cuoti-audit-overview-grid">${tiles.map(([section, label, value]) => `<button class="cuoti-audit-overview-tile" type="button" data-audit-section="${section}"><span>${esc(label)}</span><strong>${Number(value) || 0}</strong><small>点击查看全部</small></button>`).join('')}</div>`
}

function auditOverviewSectionHtml(detail, isArchive = false) {
  const recentLogs = detail.recentLogs || []
  return `<div class="cuoti-audit-overview">
    <p class="cuoti-account-note">${isArchive ? '这是账号注销时保存的只读归档；可以继续进入每个分类筛选、搜索、查看完整字段和账号操作轨迹。' : '可按分类查看这个账号的全部内容。每个分类都支持服务端筛选、搜索、分页和逐条查看完整原始字段。'}</p>
    ${auditOverviewTilesHtml(detail, isArchive)}
    <section class="cuoti-audit-recent"><div class="cuoti-audit-section-head"><div><h3>最近操作</h3><small>账号操作与数据操作合并时间线</small></div><button class="cuoti-btn" type="button" data-audit-section="logs">查看全部操作日志</button></div>
      ${recentLogs.length ? `<div class="cuoti-audit-log-list">${recentLogs.map(item => auditLogItemHtml(item, { showDirection: true })).join('')}</div>` : '<div class="cuoti-audit-empty"><strong>暂无操作记录</strong></div>'}
    </section>
  </div>`
}

function auditActiveSectionHtml(detail, isArchive = false) {
  const section = state.auditSection
  if (section === 'overview') return auditOverviewSectionHtml(detail, isArchive)
  const data = state.auditSectionData && state.auditSectionData.section === section ? state.auditSectionData : null
  const loading = state.auditSectionLoading
  let body = ''
  if (loading && !data) body = '<div class="cuoti-loading">正在读取这一分类的全部内容…</div>'
  else if (state.auditSectionError) body = `<div class="cuoti-audit-error">${esc(state.auditSectionError)}<button class="cuoti-btn" type="button" data-audit-section-reload>重试</button></div>`
  else if (!data) body = '<div class="cuoti-audit-empty"><strong>暂无内容</strong></div>'
  else if (section === 'ai') body = auditAiHtml(data.items?.[0])
  else if (section === 'logs') body = data.items?.length ? `<div class="cuoti-audit-log-list">${data.items.map(item => auditLogItemHtml(item, { showDirection: true })).join('')}</div>${auditPaginationHtml(data, 'section')}` : '<div class="cuoti-audit-empty"><strong>没有符合条件的操作记录</strong><p>可以调整关键词、日志来源、事件类型或日期范围。</p></div>'
  else {
    const items = data.items || []
    body = items.length ? `<div class="cuoti-audit-rows">${auditSectionRowsHtml(section, items)}</div>${auditPaginationHtml(data, 'section')}` : `<div class="cuoti-audit-empty"><strong>没有符合条件的${esc(auditSectionLabel(section))}</strong><p>可以清空搜索词或放宽筛选条件。
    </p></div>`
  }
  const filters = state.auditSection === 'ai' ? '' : auditSectionFiltersControlsHtml(detail)
  return `<div class="cuoti-audit-section-head"><div><h3>${esc(auditSectionLabel(section))}</h3><small>${section === 'logs' ? '账号操作和数据操作统一时间线，点击详情查看原始记录' : section === 'ai' ? '模型配置与提示词（不会显示 API Key）' : '服务端筛选、关键词搜索、分页；点击每一行可查看完整原始字段'}</small></div>${section === 'ai' ? '' : '<button class="cuoti-btn" type="button" data-audit-section-reload>刷新</button>'}</div>${filters}${body}`
}

function dataAuditItemTitleHtml(section, item) {
  if (section === 'cards') return `${item.type === 'similar' ? '同类型题' : '错题'} · ${item.student || '未指定学生'}`
  if (section === 'papers') return item.title || '未命名组卷'
  if (section === 'documents') return item.title || item.type || '未命名文档'
  if (section === 'students') return item.name || '未命名学生'
  if (section === 'importedFiles') return item.title || item.name || '导入文件'
  if (section === 'communityPosts') return item.title || '未命名帖子'
  if (section === 'communityComments') return item.postTitle || '评论详情'
  return item.id || section
}
function auditItemDetailBodyHtml(section, item) {
  if (section === 'students') {
    const facts = [['姓名', item.name], ['年级', item.grade], ['分组 / 班级', item.group || item.class_name || '未分组'], ['学生 ID', item._id], ['创建时间', accountDateText(item.created_at || item.createdAt) || '未知'], ['更新时间', accountDateText(item.updatedAt) || '']]
    return `${auditFactsGridHtml(facts)}<details class="cuoti-audit-json-details" open><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item)}</details>`
  }
  if (section === 'cards') {
    const facts = [
      ['题目类型', item.type === 'similar' ? '同类型题' : '错题'], ['学生', item.student || '未指定学生'], ['年级', item.grade || ''], ['日期', item.date || ''],
      ['专题', item.topic || ''], ['知识点', item.point || ''], ['错因', item.cause || ''], ['难度', item.difficulty || ''], ['分析状态', item.status || ''],
      ['复习次数', item.reviewCount ?? 0], ['来源', item.source || ''], ['标签', Array.isArray(item.tags) ? item.tags.join('、') : (item.tags || '')], ['原始 ID', item._id],
      ['创建时间', accountDateText(item.createdAt) || ''], ['更新时间', accountDateText(item.updatedAt) || ''],
    ]
    const answers = [auditTextBlockHtml('题目', item.question), auditTextBlockHtml('我的答案', item.myAnswer), auditTextBlockHtml('正确答案', item.correctAnswer), auditTextBlockHtml('答案 / 参考解答', item.answer), auditTextBlockHtml('解析 / 过程', item.analysis), auditTextBlockHtml('解析 / 过程（同类型题）', item.solution), auditTextBlockHtml('备注', item.note), auditTextBlockHtml('正文', item.body)].filter(Boolean).join('')
    const similar = item.similar && (typeof item.similar !== 'object' || Object.keys(item.similar).length) ? `<details class="cuoti-audit-json-details"><summary>旧版同类型题候选数据</summary>${auditJsonBlockHtml(item.similar)}</details>` : ''
    const related = Array.isArray(item.relatedWrongIds) && item.relatedWrongIds.length ? `<section class="cuoti-audit-item-block"><h4>关联错题</h4><div>${item.relatedWrongIds.map(id => `<span class="cuoti-audit-pill">${esc(String(id))}</span>`).join('')}</div></section>` : ''
    return `${auditFactsGridHtml(facts)}${auditImagesHtml(item.images)}${answers}${related}${similar}<details class="cuoti-audit-json-details"><summary>完整原始数据（JSON，图片见上方）</summary>${auditJsonBlockHtml(item, ['images'])}</details>`
  }
  if (section === 'papers') {
    const facts = [['组卷标题', item.title], ['学生', item.student || '未指定学生'], ['范围', item.scope === 'all' ? '跨学生组卷' : '学生组卷'], ['日期', item.date], ['题目数量', (item.items || []).length], ['作答记录', (item.results || []).length], ['答案模式', item.answerMode || ''], ['创建时间', accountDateText(item.createdAt) || ''], ['完成时间', accountDateText(item.completedAt) || ''], ['原始 ID', item._id || item.path]]
    const items = Array.isArray(item.items) ? item.items : []
    const itemsHtml = items.length ? `<section class="cuoti-audit-item-block"><h4>题目明细（${items.length} 道）</h4><div class="cuoti-audit-paper-items">${items.map((entry, index) => `<div class="cuoti-audit-paper-item"><div class="cuoti-audit-paper-item-head"><strong>${index + 1}. ${esc(entry.label || entry.topic || '未命名题目')}</strong><span>${esc([entry.student, entry.date, entry.kind === 'similar' ? '同类型题' : '错题'].filter(Boolean).join(' · '))}</span></div>
      <small>${esc([entry.topic, entry.point].filter(Boolean).join(' · '))}</small>
      ${entry.question ? `<div class="cuoti-audit-item-text">${esc(entry.question)}</div>` : ''}
      ${entry.answer ? `<div class="cuoti-audit-paper-answer">答案：${esc(entry.answer)}</div>` : ''}
      ${entry.similarity ? `<div class="cuoti-audit-paper-answer">相似说明：${esc(entry.similarity)}</div>` : ''}
    </div>`).join('')}</div></section>` : ''
    const results = Array.isArray(item.results) && item.results.length ? `<details class="cuoti-audit-json-details" open><summary>作答结果（${item.results.length} 条）</summary>${auditJsonBlockHtml(item.results)}</details>` : ''
    return `${auditFactsGridHtml(facts)}${itemsHtml}${results}<details class="cuoti-audit-json-details"><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item)}</details>`
  }
  if (section === 'documents') {
    const facts = [['标题', item.title], ['文档类型', item.type || ''], ['文档子类型', item.kind || ''], ['学生', item.student || '未指定学生'], ['年级', item.grade || ''], ['模型', item.model || ''], ['置信度', item.confidence || ''], ['创建时间', accountDateText(item.createdAt || item.created_at) || ''], ['更新时间', accountDateText(item.updatedAt || item.updated_at) || ''], ['原始 ID', item._id]]
    return `${auditFactsGridHtml(facts)}${auditTextBlockHtml('摘要', item.summary)}${auditTextBlockHtml('正文', item.content)}${auditTextBlockHtml('备注', item.body)}${item.data ? `<section class="cuoti-audit-item-block"><h4>报告数据（完整结果）</h4>${auditJsonBlockHtml(item.data)}</section>` : ''}${item.result ? `<section class="cuoti-audit-item-block"><h4>分析结果（完整结果）</h4>${auditJsonBlockHtml(item.result)}</section>` : ''}${item.snapshot ? `<section class="cuoti-audit-item-block"><h4>分析时快照</h4>${auditJsonBlockHtml(item.snapshot)}</section>` : ''}<details class="cuoti-audit-json-details"><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item)}</details>`
  }
  if (section === 'importedFiles') {
    const facts = [['标题', item.title], ['文件名', item.name], ['类型', auditImportedKindText(item.kind)], ['学生', item.student || '未关联学生'], ['大小（字节）', item.size ?? ''], ['创建时间', accountDateText(item.createdAt) || ''], ['原始 ID', item._id]]
    return `${auditFactsGridHtml(facts)}<details class="cuoti-audit-json-details" open><summary>完整文件信息（JSON，不含二进制内容）</summary>${auditJsonBlockHtml(item)}</details>`
  }
  if (section === 'communityPosts') {
    const facts = [['帖子标题', item.title], ['分类', auditCommunityKindText(item.kind)], ['状态', auditCommunityStatusText(item.status)], ['发布时间', accountDateText(item.createdAt) || ''], ['点赞数', item.likesCount ?? 0], ['评论数', item.commentCount ?? 0], ['审核说明', item.reviewNote || ''], ['撤下原因', item.removedReason || ''], ['帖子 ID', item.id]]
    const media = (item.media || []).map(media => media.type === 'video' ? `<video src="${esc(media.url || '')}" controls preload="metadata" playsinline></video>` : `<img src="${esc(media.url || '')}" alt="${esc(media.name || '帖子图片')}" loading="lazy">`).join('')
    return `${auditFactsGridHtml(facts)}${auditTextBlockHtml('正文', item.content)}${media ? `<section class="cuoti-audit-item-block"><h4>图片与视频附件（${(item.media || []).length} 个）</h4><div class="cuoti-audit-images">${media}</div></section>` : ''}<details class="cuoti-audit-json-details"><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item, ['media'])}</details>`
  }
  if (section === 'communityComments') {
    const facts = [['所属帖子', item.postTitle || ''], ['帖子 ID', item.postId], ['评论 ID', item.id], ['点赞数', item.likesCount ?? 0], ['状态', auditCommunityStatusText(item.status)], ['发布时间', accountDateText(item.createdAt) || '']]
    return `${auditFactsGridHtml(facts)}${auditTextBlockHtml('评论正文', item.content)}<details class="cuoti-audit-json-details" open><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item)}</details>`
  }
  return `<details class="cuoti-audit-json-details" open><summary>完整原始数据（JSON）</summary>${auditJsonBlockHtml(item)}</details>`
}
function auditItemPageHtml() {
  const section = state.auditSection
  let body
  if (state.auditItemLoading) body = '<div class="cuoti-loading">正在读取这条完整内容…</div>'
  else if (state.auditItemError) body = `<div class="cuoti-audit-error">${esc(state.auditItemError)}<button class="cuoti-btn" type="button" data-audit-item-back>返回列表</button></div>`
  else if (!state.auditItem) body = '<div class="cuoti-audit-empty"><strong>没有找到这条内容</strong></div>'
  else body = auditItemDetailBodyHtml(section, state.auditItem)
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-toolbar"><div class="cuoti-audit-item-title"><button class="cuoti-btn" type="button" data-audit-item-back>← 返回${esc(auditSectionLabel(section))}列表</button><div><h2>${esc(auditSectionLabel(section))}详情 · ${esc(dataAuditItemTitleHtml(section, state.auditItem || {}))}</h2><p class="cuoti-account-note">只读查看完整字段与原始数据；不会修改账号内容。</p></div></div></div>
    <section class="cuoti-account-card cuoti-audit-panel cuoti-audit-item-panel">${body}</section>
  </div>`
}

function auditAccountDetailHtml(detail) {
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-detail-top"><div><h2>账号数据 · ${esc(detail.displayName || '未命名账号')}（ID ${esc(String(detail.accountId ?? ''))}）</h2><p class="cuoti-account-note">只读查看这个账号的全部内容。账号状态 ${esc(auditStatusText(detail.status || 'active'))}${detail.email ? ` · 邮箱 ${esc(detail.email)}` : ''} · 包含业务数据、社区内容、AI 设置和操作日志；API Key 不显示。</p></div><div class="cuoti-audit-detail-actions"><button class="cuoti-btn" type="button" data-audit-detail-refresh>刷新</button><button class="cuoti-btn" type="button" data-data-audit-back>返回账号列表</button></div></div>
    ${auditAccountInfoHtml(detail)}
    ${auditTabsHtml(detail, false)}
    <section class="cuoti-account-card cuoti-audit-panel">${auditActiveSectionHtml(detail, false)}</section>
  </div>`
}
function auditArchiveDetailHtml(detail) {
  return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2">
    <div class="cuoti-audit-detail-top"><div><h2>数据归档 · ${esc(detail.displayName || '未命名账号')}（原 ID ${esc(String(detail.accountId ?? ''))}）</h2><p class="cuoti-account-note">归档于 ${esc(accountDateText(detail.archivedAt) || '')} · 操作人 ${esc(detail.archivedBy?.displayName || '超级管理员')} · 只读备份，原账号已注销。</p></div><div class="cuoti-audit-detail-actions"><button class="cuoti-btn" type="button" data-audit-detail-refresh>刷新</button><button class="cuoti-btn" type="button" data-data-audit-back>返回归档列表</button></div></div>
    ${auditArchiveInfoHtml(detail)}
    ${auditTabsHtml(detail, true)}
    <section class="cuoti-account-card cuoti-audit-panel">${auditActiveSectionHtml(detail, true)}</section>
  </div>`
}

function dataAuditPageHtml() {
  if (state.dataAuditAccountView || state.dataAuditView) {
    if (state.auditItemLoading || state.auditItem || state.auditItemError) return auditItemPageHtml()
    const isAccount = Boolean(state.dataAuditAccountView)
    const detail = isAccount ? state.dataAuditAccountDetail : state.dataAuditDetail
    if (!detail) {
      const error = state.auditSectionError || (isAccount ? state.dataAuditAccountError : state.dataAuditDetailError)
      return `<div class="cuoti-account-page cuoti-super-page cuoti-admin-v2 cuoti-audit-v2"><section class="cuoti-account-card cuoti-audit-panel"><div class="cuoti-data-audit-head"><div><h2>${isAccount ? '账号数据' : '数据归档'}</h2><p class="cuoti-account-note">正在读取完整审计概览…</p></div><button class="cuoti-btn" type="button" data-data-audit-back>返回列表</button></div>${error ? `<div class="cuoti-audit-error">${esc(error)}<button class="cuoti-btn" type="button" data-audit-section-reload>重试</button></div>` : '<div class="cuoti-loading">正在读取审计概览…</div>'}</section></div>`
    }
    return isAccount ? auditAccountDetailHtml(detail) : auditArchiveDetailHtml(detail)
  }
  const tab = ['accounts', 'archives', 'events'].includes(state.dataAuditTab) ? state.dataAuditTab : 'accounts'
  if (tab === 'accounts') return auditAccountsPageHtml()
  if (tab === 'archives') return auditArchivesPageHtml()
  return auditGlobalEventsPageHtml()
}

const EXPORT_SELECTION_KEYS = {
  students: 'exportStudents', cards: 'exportCards', papers: 'exportPapers', reports: 'exportReports',
}

function exportSelectionIds(kind) {
  const key = EXPORT_SELECTION_KEYS[kind]
  return key && Array.isArray(state[key]) ? state[key] : []
}

function exportFieldList() {
  return (state.exportCatalog?.fields || []).flatMap(group => group.fields || [])
}

function exportFieldKeys() {
  return exportFieldList().map(field => field.key)
}

function optionalExportFieldKeys() {
  return exportFieldList().filter(field => !field.required).map(field => field.key)
}

function selectedExportFields() {
  return exportFieldList().filter(field => field.required || (state.exportFields || []).includes(field.key)).map(field => field.key)
}

const EXPORT_PRIVACY_GROUPS = [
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

function privacyHiddenFieldKeys(privacy = state.exportPrivacy || {}) {
  const keys = new Set()
  for (const group of EXPORT_PRIVACY_GROUPS) {
    for (const item of group.items) if (item.field && privacy[item.key] === true) keys.add(item.field)
  }
  return keys
}

function exportFilterOptions(field) {
  const catalog = state.exportCatalog || {}
  const items = [...(catalog.students || []), ...(catalog.cards || []), ...(catalog.papers || []), ...(catalog.reports || [])]
  const values = new Set()
  let hasBlank = false
  for (const item of items) {
    const value = String(item[field] || '').trim()
    if (value) values.add(value)
    else hasBlank = true
  }
  const options = [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(value => ({ value, label: value }))
  if (hasBlank) options.push({ value: '__none__', label: field === 'grade' ? '未填写年级' : '未分组' })
  return options
}

function exportSummaryText() {
  const fields = exportFieldList()
  const privacy = state.exportPrivacy || {}
  const hiddenKeys = privacyHiddenFieldKeys(privacy)
  const requiredLabels = fields.filter(field => field.required).map(field => {
    if (hiddenKeys.has(field.key)) return ''
    if (field.key === 'student.name' && privacy.anonymizeName) return `${field.label}（匿名）`
    return field.label
  }).filter(Boolean)
  const optional = fields.filter(field => !field.required && (state.exportFields || []).includes(field.key)).map(field => field.label)
  const privacyParts = []
  if (privacy.anonymizeName) privacyParts.push('学生姓名匿名（匿名学生1、匿名学生2…）')
  const hiddenLabels = fields.filter(field => field.required && hiddenKeys.has(field.key)).map(field => field.label)
  if (hiddenLabels.length) privacyParts.push(`已隐藏：${hiddenLabels.join('、')}`)
  if (!privacy.anonymizeName && !hiddenLabels.length) privacyParts.push('不隐藏固定字段，保留原值')
  return `固定导出：${requiredLabels.join('、')}。可选：${optional.length ? optional.join('、') : '未选'}。隐私：${privacyParts.join('；')}。`
}

function exportFieldsHtml() {
  const fields = exportFieldList()
  if (!fields.length) return ''
  const selectedOptional = new Set((state.exportFields || []).filter(key => optionalExportFieldKeys().includes(key)))
  const optionalFields = fields.filter(field => !field.required)
  const allOptionalSelected = optionalFields.length > 0 && selectedOptional.size === optionalFields.length
  const fixedChip = field => `<label class="cuoti-export-fixed-field" title="固定导出，不可取消"><input type="checkbox" data-export-field="${esc(field.key)}" checked disabled><span>${esc(field.label)}</span></label>`
  const optionalChip = field => `<label class="cuoti-export-field-option"><input type="checkbox" data-export-field="${esc(field.key)}"${selectedOptional.has(field.key) ? ' checked' : ''}><span>${esc(field.label)}</span></label>`
  const studentFixed = fields.filter(field => field.required && field.key.startsWith('student.'))
  const cardFixed = fields.filter(field => field.required && field.key.startsWith('card.'))
  const privacy = state.exportPrivacy || {}
  return `<section class="cuoti-account-card cuoti-export-fields-card">
    <div class="cuoti-export-section-head">
      <div><h3>导出字段</h3><p class="cuoti-export-fields-sub">固定字段始终包含且不可取消；可选字段按需勾选。</p></div>
      <button class="cuoti-export-all" type="button" data-export-fields-all>${allOptionalSelected ? '清空可选' : '全选可选'}</button>
    </div>
    <div class="cuoti-export-fixed-block">
      <div class="cuoti-export-block-head"><b>固定导出</b><span>不可取消</span></div>
      <div class="cuoti-export-fixed-groups">
        <div class="cuoti-export-fixed-row"><span class="cuoti-export-row-label">学生</span><div class="cuoti-export-fixed-fields">${studentFixed.map(fixedChip).join('')}</div></div>
        <div class="cuoti-export-fixed-row"><span class="cuoti-export-row-label">题库</span><div class="cuoti-export-fixed-fields">${cardFixed.map(fixedChip).join('')}</div></div>
      </div>
    </div>
    <div class="cuoti-export-optional-block">
      <div class="cuoti-export-block-head"><b>可选字段</b><span>不勾选不会导出</span></div>
      <div class="cuoti-export-field-options">${optionalFields.map(optionalChip).join('')}</div>
    </div>
    <div class="cuoti-export-privacy-block">
      <div class="cuoti-export-block-head"><b>隐私处理</b><span>擦除固定字段里的敏感内容，导出结构不变；匿名学生姓名同步处理 PDF，其余作用于学生/题库 JSON 与题卡正文</span></div>
      <div class="cuoti-export-privacy-groups">
        ${EXPORT_PRIVACY_GROUPS.map(group => `<div class="cuoti-export-privacy-group">
          <div class="cuoti-export-privacy-group-title">${esc(group.label)}</div>
          <div class="cuoti-export-privacy-options">${group.items.map(item => `<label class="cuoti-export-privacy-option"${item.hint ? ` title="${esc(item.hint)}"` : ''}><input type="checkbox" data-export-privacy="${esc(item.key)}"${privacy[item.key] ? ' checked' : ''}><span>${esc(item.label)}</span></label>`).join('')}</div>
        </div>`).join('')}
      </div>
    </div>
    <div class="cuoti-export-summary"><span>将导出</span><p data-export-summary>${esc(exportSummaryText())}</p></div>
  </section>`
}

function exportChoiceHtml(kind, id, label, meta = '', options = {}) {
  const checked = exportSelectionIds(kind).includes(id)
  const searchText = [label, meta, options.search || ''].join(' ').toLowerCase()
  return `<label class="cuoti-export-choice" data-export-item-kind="${esc(kind)}" data-export-item-type="${esc(options.type || '')}" data-export-item-grade="${esc(options.grade || '')}" data-export-item-group="${esc(options.group || '')}" data-export-search-text="${esc(searchText)}"><input type="checkbox" data-export-choice="${esc(kind)}" value="${esc(id)}"${checked ? ' checked' : ''}><span><b>${esc(label)}</b>${meta ? `<small>${esc(meta)}</small>` : ''}</span></label>`
}

function exportAllSelected(kind) {
  const catalog = state.exportCatalog || {}
  const items = kind === 'students' ? catalog.students : kind === 'cards' ? catalog.cards : kind === 'papers' ? catalog.papers : catalog.reports
  const ids = (items || []).map(item => String(item.id))
  const current = exportSelectionIds(kind)
  return ids.length > 0 && ids.every(id => current.includes(id))
}

const EXPORT_TABS = [
  { id: 'students', label: '学生导出' },
  { id: 'wrong', label: '题目导出' },
  { id: 'papers', label: '组卷导出' },
  { id: 'reports', label: '报告导出' },
]

const WRONG_FILTER_META = {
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
}

function wrongFilterOptionValues(key) {
  const cards = state.exportCatalog?.cards || []
  const values = new Set()
  let hasBlank = false
  for (const card of cards) {
    const raw = key === 'tag' ? (Array.isArray(card.tags) ? card.tags : []) : card[key]
    if (Array.isArray(raw)) {
      if (!raw.length) hasBlank = true
      for (const item of raw) {
        const text = String(item || '').trim()
        if (text) values.add(text)
        else hasBlank = true
      }
      continue
    }
    const text = String(raw || '').trim()
    if (text) values.add(text)
    else hasBlank = true
  }
  const options = [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(value => ({ value, label: value }))
  if (hasBlank) options.push({ value: '__none__', label: WRONG_FILTER_META[key].blank })
  return options
}

function normalizeWrongFilter() {
  const filter = state.exportWrongFilter || (state.exportWrongFilter = { ...state.exportWrongFilter })
  filter.query = String(filter.query || '')
  filter.dateFrom = String(filter.dateFrom || '')
  filter.dateTo = String(filter.dateTo || '')
  for (const key of Object.keys(WRONG_FILTER_META)) {
    const value = String(filter[key] || 'all')
    if (value !== 'all' && value !== '__none__' && !wrongFilterOptionValues(key).some(option => option.value === value)) filter[key] = 'all'
  }
  if (!['all', 'wrong', 'similar'].includes(filter.type)) filter.type = 'wrong'
}

function exportDateKey(value) {
  if (!value) return ''
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function exportQueryTokens(value) {
  return String(value || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
}

function exportQueryMatches(tokens, values) {
  if (!tokens.length) return true
  const text = values.filter(Boolean).join(' ').toLowerCase()
  return tokens.every(token => text.includes(token))
}

function exportUniqueOptions(items, getter, blankLabel) {
  const values = new Set()
  let hasBlank = false
  for (const item of items || []) {
    const raw = getter(item)
    const list = Array.isArray(raw) ? raw : [raw]
    if (!list.length) hasBlank = true
    for (const entry of list) {
      const text = String(entry || '').trim()
      if (text) values.add(text)
      else hasBlank = true
    }
  }
  const options = [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')).map(value => ({ value, label: value }))
  if (hasBlank) options.push({ value: '__none__', label: blankLabel || '未填写' })
  return options
}

function exportSelectFieldHtml(label, current, allLabel, options, attr) {
  const value = String(current || 'all')
  return `<label class="cuoti-export-filter-field"><span>${esc(label)}</span><select ${attr}><option value="all">${esc(allLabel)}</option>${options.map(option => `<option value="${esc(option.value)}"${value === option.value ? ' selected' : ''}>${esc(option.label)}</option>`).join('')}</select></label>`
}

function selectedExportStudentIds() {
  const students = state.exportCatalog?.students || []
  if (state.exportStudentSelected === null || !Array.isArray(state.exportStudentSelected)) return []
  const valid = new Set(students.map(student => String(student.id)))
  return state.exportStudentSelected.map(String).filter(id => valid.has(id))
}

function selectedExportStudents() {
  const selected = new Set(selectedExportStudentIds())
  return (state.exportCatalog?.students || []).filter(student => selected.has(String(student.id)))
}

function filteredExportStudents() {
  const students = state.exportCatalog?.students || []
  const filter = state.exportStudentFilter || {}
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

function wrongFilteredCards() {
  const cards = state.exportCatalog?.cards || []
  const filter = state.exportWrongFilter || {}
  const tokens = String(filter.query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  return cards.filter(card => {
    const type = card.type === 'similar' ? 'similar' : 'wrong'
    if (filter.type === 'wrong' && type !== 'wrong') return false
    if (filter.type === 'similar' && type !== 'similar') return false
    for (const key of Object.keys(WRONG_FILTER_META)) {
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
    if (filter.dateFrom && String(card.date || '') < filter.dateFrom) return false
    if (filter.dateTo && String(card.date || '') > filter.dateTo) return false
    if (tokens.length) {
      const text = [card.student, card.grade, card.group, card.date, type === 'similar' ? '同类型题' : '错题', card.topic, card.point, card.cause, card.difficulty, card.status, card.source, (card.tags || []).join(' '), card.preview].join(' ').toLowerCase()
      if (!tokens.every(token => text.includes(token))) return false
    }
    return true
  })
}

function selectedExportQuestions() {
  const byId = new Map((state.exportCatalog?.cards || []).map(card => [String(card.id), card]))
  return (state.exportQuestionSelected || []).map(String).map(id => byId.get(id)).filter(Boolean)
}

function wrongFilterSelectHtml(key) {
  const meta = WRONG_FILTER_META[key]
  const current = String(state.exportWrongFilter?.[key] || 'all')
  return `<label class="cuoti-export-filter-field"><span>${esc(meta.label)}</span><select data-wrong-filter="${esc(key)}"><option value="all">${esc(meta.all)}</option>${wrongFilterOptionValues(key).map(option => `<option value="${esc(option.value)}"${current === option.value ? ' selected' : ''}>${esc(option.label)}</option>`).join('')}</select></label>`
}

function wrongExportRowHtml(card) {
  const type = card.type === 'similar' ? '同类型题' : '错题'
  const selected = new Set((state.exportQuestionSelected || []).map(String))
  const metaParts = [
    card.topic ? `专题 ${card.topic}` : '', card.point ? `知识点 ${card.point}` : '', card.cause ? `错因 ${card.cause}` : '',
    card.difficulty ? `难度 ${card.difficulty}` : '', card.status ? `状态 ${card.status}` : '', card.source ? `来源 ${card.source}` : '',
    ...(Array.isArray(card.tags) ? card.tags.map(tag => `#${tag}`) : []),
  ].filter(Boolean)
  return `<label class="cuoti-export-result-row cuoti-export-result-pick">
    <input type="checkbox" data-export-question-pick value="${esc(card.id)}"${selected.has(String(card.id)) ? ' checked' : ''}>
    <span class="cuoti-export-result-body">
      <span class="cuoti-export-result-top"><strong>${esc(card.student || '未填写学生')}</strong><span class="cuoti-export-result-grade">${esc(card.grade || '未填写年级')}</span>${card.group ? `<span>${esc(card.group)}</span>` : ''}<span class="cuoti-export-result-type">${type}</span><span class="cuoti-export-result-date">${esc(card.date || '无日期')}</span></span>
      <span class="cuoti-export-result-question">${esc(card.preview || '（图片题）')}</span>
      ${metaParts.length ? `<span class="cuoti-export-result-meta">${esc(metaParts.join(' · '))}</span>` : ''}
    </span>
  </label>`
}

function wrongExportResultsHtml(cards) {
  const total = (state.exportCatalog?.cards || []).length
  const selected = new Set((state.exportQuestionSelected || []).map(String))
  const allSelected = cards.length > 0 && cards.every(card => selected.has(String(card.id)))
  return `<section class="cuoti-account-card cuoti-export-pick-card">
    <div class="cuoti-export-section-head">
      <div><h3>可选题目</h3><p class="cuoti-export-pick-sub">筛选只改变这里显示的候选题目；已选题目会保留在右侧已选区。</p></div>
      <div class="cuoti-export-head-actions">
        ${cards.length ? `<button class="cuoti-export-all" type="button" data-export-questions-all>${allSelected ? '取消全选' : '全选当前结果'}</button>` : ''}
        <span class="cuoti-export-count-pill">${cards.length} 道</span>
      </div>
    </div>
    ${cards.length ? `<div class="cuoti-export-result-list">${cards.map(wrongExportRowHtml).join('')}</div>` : `<div class="cuoti-account-note">${total ? '没有符合筛选条件的题目。' : '当前工作区还没有题目。'}</div>`}
  </section>`
}

function studentExportResultsHtml(students) {
  const totalStudents = (state.exportCatalog?.students || []).length
  const allSelected = new Set(selectedExportStudentIds())
  const allVisibleSelected = students.length > 0 && students.every(student => allSelected.has(String(student.id)))
  return `<section class="cuoti-account-card cuoti-export-pick-card">
    <div class="cuoti-export-section-head">
      <div><h3>可选学生</h3><p class="cuoti-export-pick-sub">筛选只改变这里显示的学生；已选学生不会随筛选变化。导出学生会一起带走该学生的题卡、组卷、报告、画像分析等全部关联资料。</p></div>
      <div class="cuoti-export-head-actions">
        ${students.length ? `<button class="cuoti-export-all" type="button" data-export-students-all>${allVisibleSelected ? '取消全选' : '全选当前结果'}</button>` : ''}
        <span class="cuoti-export-count-pill">${students.length} 名</span>
      </div>
    </div>
    ${students.length ? `<div class="cuoti-export-choice-list cuoti-export-student-list">${students.map(student => `<label class="cuoti-export-choice"><input type="checkbox" data-export-student-pick value="${esc(student.id)}"${allSelected.has(String(student.id)) ? ' checked' : ''}><span><b>${esc(student.name || '未命名学生')}</b><small>${esc([student.grade || '未填写年级', student.group || '未分组', `错题 ${student.wrongCardCount ?? student.cardCount ?? 0}`, `同类型题 ${student.similarCardCount ?? 0}`, `组卷 ${student.paperCount ?? 0}`, `报告 ${student.reportCount ?? 0}`, `画像 ${student.profileCount ?? 0}`].join(' · '))}</small></span></label>`).join('')}</div>` : `<div class="cuoti-account-note">${totalStudents ? '没有符合筛选条件的学生。' : '当前工作区还没有学生。'}</div>`}
  </section>`
}

function studentExportBasketHtml() {
  const students = selectedExportStudents()
  return `<aside class="cuoti-export-basket">
    <div class="cuoti-export-basket-head">
      <div><span class="cuoti-export-basket-kicker">已选区</span><h3>已选学生</h3></div>
      <span class="cuoti-export-count-pill">${students.length} 名</span>
    </div>
    <div class="cuoti-export-basket-list">${students.length ? students.map((student, index) => `<div class="cuoti-export-basket-item"><span class="cuoti-export-basket-index">${index + 1}</span><div class="cuoti-export-basket-info"><b>${esc(student.name || '未命名学生')}</b><small>${esc([student.grade || '未填写年级', student.group || '未分组'].join(' · '))}</small></div><button type="button" data-export-student-remove="${esc(student.id)}" aria-label="移除">×</button></div>`).join('') : '<div class="cuoti-export-basket-empty"><b>还没有选择学生</b><small>在左侧筛选并勾选，已选区不会因筛选变化。</small></div>'}</div>
    <div class="cuoti-export-basket-foot">
      <button class="cuoti-btn cuoti-primary" type="button" data-export-students-start ${!students.length || state.exportStudentBusy ? 'disabled' : ''}>${state.exportStudentBusy ? '正在生成…' : '导出已选学生 ZIP'}</button>
      <small>导出包包含该学生全部关联资料：题卡与同类型题、组卷、学习报告、画像分析、其他文档、原导入 PDF，以及对应的结构化数据和 PDF。</small>
    </div>
  </aside>`
}

function studentExportTabHtml() {
  const filter = state.exportStudentFilter || (state.exportStudentFilter = { query: '', grade: 'all', group: 'all' })
  const students = state.exportCatalog?.students || []
  const gradeOptions = exportUniqueOptions(students, student => student.grade, '未填写年级')
  const groupOptions = exportUniqueOptions(students, student => student.group || student.class_name, '未分组')
  return `<div class="cuoti-export-tab-body">
    <div class="cuoti-export-workbench">
      <div class="cuoti-export-pool">
        <section class="cuoti-account-card cuoti-export-filter-card">
          <div class="cuoti-export-section-head">
            <div><h3>筛选学生</h3><p class="cuoti-export-filter-sub">可以搜索姓名、年级和分组；筛选只改变左侧候选区，不会改变右侧已选区。</p></div>
          </div>
          <div class="cuoti-export-filter-grid">
            <label class="cuoti-export-filter-field cuoti-export-filter-search"><span>搜索学生</span><input type="search" data-export-student-query value="${esc(filter.query || '')}" placeholder="搜索姓名、年级、分组…"></label>
            ${exportSelectFieldHtml('年级', filter.grade, '全部年级', gradeOptions, 'data-export-student-filter="grade"')}
            ${exportSelectFieldHtml('分组', filter.group, '全部分组', groupOptions, 'data-export-student-filter="group"')}
          </div>
        </section>
        <div id="student-export-results">${studentExportResultsHtml(filteredExportStudents())}</div>
      </div>
      <div id="student-export-basket">${studentExportBasketHtml()}</div>
    </div>
  </div>`
}

function questionExportBasketHtml() {
  const cards = selectedExportQuestions()
  const anonymous = Boolean(state.exportWrongAnonymous)
  const targets = state.transferTargets || []
  return `<aside class="cuoti-export-basket">
    <div class="cuoti-export-basket-head">
      <div><span class="cuoti-export-basket-kicker">已选区</span><h3>已选题目</h3></div>
      <span class="cuoti-export-count-pill">${cards.length} 道</span>
    </div>
    <div class="cuoti-export-basket-list">${cards.length ? cards.map((card, index) => `<div class="cuoti-export-basket-item"><span class="cuoti-export-basket-index">${index + 1}</span><div class="cuoti-export-basket-info"><b>${esc(card.preview || '（图片题）')}</b><small>${esc([card.student || '未填写学生', card.grade || '未填写年级', card.type === 'similar' ? '同类型题' : '错题'].join(' · '))}</small></div><button type="button" data-export-question-remove="${esc(card.id)}" aria-label="移除">×</button></div>`).join('') : '<div class="cuoti-export-basket-empty"><b>还没有选择题目</b><small>在左侧筛选并勾选，已选区不会因筛选变化。</small></div>'}</div>
    <div class="cuoti-export-basket-foot">
      <div class="cuoti-export-result-privacy">
        <label class="cuoti-export-anon-check"><input type="checkbox" data-export-wrong-anonymous${anonymous ? ' checked' : ''}><span><b>隐藏学生姓名</b><small>匿名学生1、匿名学生2…，PDF 中的学生姓名同步替换</small></span></label>
      </div>
      <div class="cuoti-export-result-actions">
        <small>导出包包含所选题目、所属学生、年级以及所有其他字段；${anonymous ? '学生姓名已匿名处理。' : '学生姓名保留原样。'}</small>
        <button class="cuoti-btn cuoti-primary" type="button" data-export-wrong-start ${state.exportWrongBusy || !cards.length ? 'disabled' : ''}>${state.exportWrongBusy ? '正在生成…' : '导出已选题目 ZIP'}</button>
      </div>
      ${isSuperAdmin() ? `<div class="cuoti-export-share-row cuoti-export-transfer-row">
        <span class="cuoti-export-inline-label">直接复制给账号</span>
        ${targets.length ? `<select data-transfer-target><option value="">选择接收账号…</option>${targets.map(target => `<option value="${esc(target.id)}"${state.transferTargetId === target.id ? ' selected' : ''}>ID ${esc(String(target.accountId ?? ''))} · ${esc(target.displayName || '')}</option>`).join('')}</select><button class="cuoti-btn" type="button" data-export-wrong-transfer>${state.transferBusy ? '正在复制…' : '复制已选题目'}</button>` : '<span class="cuoti-account-note">暂无其他已启用账号</span>'}
      </div>` : ''}
    </div>
  </aside>`
}

function wrongExportTabHtml() {
  normalizeWrongFilter()
  const filter = state.exportWrongFilter
  return `<div class="cuoti-export-tab-body">
    <div class="cuoti-export-workbench">
      <div class="cuoti-export-pool">
        <section class="cuoti-account-card cuoti-export-filter-card">
          <div class="cuoti-export-section-head">
            <div><h3>筛选题目</h3><p class="cuoti-export-filter-sub">可按关键词、学生、年级、分组、题型、专题、知识点、错因、难度、状态、标签、来源和日期筛选。筛选只改变左侧候选区，不会改变右侧已选区。</p></div>
            <button class="cuoti-export-all" type="button" data-wrong-reset>重置筛选</button>
          </div>
          <div class="cuoti-export-filter-grid">
            <label class="cuoti-export-filter-field cuoti-export-filter-search"><span>关键词</span><input type="search" data-wrong-filter="query" value="${esc(filter.query || '')}" placeholder="搜索学生、题目、专题、知识点、错因…"></label>
            ${wrongFilterSelectHtml('student')}
            ${wrongFilterSelectHtml('grade')}
            ${wrongFilterSelectHtml('group')}
            <label class="cuoti-export-filter-field"><span>题型</span><select data-wrong-filter="type"><option value="all"${filter.type === 'all' ? ' selected' : ''}>全部题型</option><option value="wrong"${filter.type === 'wrong' ? ' selected' : ''}>错题</option><option value="similar"${filter.type === 'similar' ? ' selected' : ''}>同类型题</option></select></label>
            ${wrongFilterSelectHtml('topic')}
            ${wrongFilterSelectHtml('point')}
            ${wrongFilterSelectHtml('cause')}
            ${wrongFilterSelectHtml('difficulty')}
            ${wrongFilterSelectHtml('status')}
            ${wrongFilterSelectHtml('tag')}
            ${wrongFilterSelectHtml('source')}
            <label class="cuoti-export-filter-field"><span>开始日期</span><input type="date" data-wrong-filter="dateFrom" value="${esc(filter.dateFrom || '')}"></label>
            <label class="cuoti-export-filter-field"><span>结束日期</span><input type="date" data-wrong-filter="dateTo" value="${esc(filter.dateTo || '')}"></label>
          </div>
        </section>
        <div id="wrong-export-results">${wrongExportResultsHtml(wrongFilteredCards())}</div>
      </div>
      <div id="question-export-basket">${questionExportBasketHtml()}</div>
    </div>
  </div>`
}

function exportPickCountLabel(kind, count) {
  return kind === 'profiles' ? `已选 ${count} 份` : `已选 ${count} 项`
}

function filteredExportProfiles() {
  const profiles = state.exportCatalog?.profiles || []
  const filter = state.exportProfileFilter || {}
  const tokens = exportQueryTokens(filter.query)
  return profiles.filter(profile => {
    for (const key of ['student', 'grade', 'confidence']) {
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

function profileExportResultsHtml(profiles) {
  const total = (state.exportCatalog?.profiles || []).length
  const selected = new Set((state.exportProfileSelected || []).map(String))
  const selectedVisible = profiles.filter(profile => selected.has(String(profile.id))).length
  const allSelected = profiles.length > 0 && profiles.every(profile => selected.has(String(profile.id)))
  return `<section class="cuoti-account-card cuoti-export-pick-card">
    <div class="cuoti-export-section-head">
      <div><h3>选择要导出的画像分析</h3><p class="cuoti-export-pick-sub">导出为 ZIP（内含 profile-analyses.json）；导出只包含当前筛选结果中勾选的画像分析。</p></div>
      ${profiles.length ? `<button class="cuoti-export-all" type="button" data-export-pick-all="profiles">${allSelected ? '取消全选' : '全选'}</button>` : ''}
    </div>
    ${profiles.length ? `<div class="cuoti-export-pick-list">${profiles.map(profile => `<label class="cuoti-export-pick-row"><input type="checkbox" data-export-pick="profiles" value="${esc(profile.id)}"${selected.has(String(profile.id)) ? ' checked' : ''}><span><b>${esc(profile.title || '学生画像分析')}</b><small>${esc([profile.student, profile.grade, profile.confidence ? `置信度 ${profile.confidence}` : '', accountDateText(profile.createdAt)].filter(Boolean).join(' · '))}</small>${profile.summary ? `<small class="cuoti-export-pick-summary">${esc(profile.summary)}</small>` : ''}</span></label>`).join('')}</div>` : `<div class="cuoti-account-note">${total ? '没有符合筛选条件的学生画像分析。' : '当前工作区还没有学生画像分析。'}</div>`}
    <div class="cuoti-export-pick-actions"><span data-export-pick-count="profiles">已选 ${selectedVisible} 份 · 筛选后 ${profiles.length} 份</span><button class="cuoti-btn cuoti-primary" type="button" data-export-pick-start="profiles" ${selectedVisible === 0 || state.exportProfileBusy ? 'disabled' : ''}>${state.exportProfileBusy ? '正在生成…' : '导出学生画像分析 ZIP'}</button></div>
  </section>`
}

function exportProfilesTabHtml(catalog) {
  const filter = state.exportProfileFilter || (state.exportProfileFilter = { query: '', student: 'all', grade: 'all', confidence: 'all', dateFrom: '', dateTo: '' })
  const profiles = catalog.profiles || []
  const studentOptions = exportUniqueOptions(profiles, profile => profile.student, '未填写学生')
  const gradeOptions = exportUniqueOptions(profiles, profile => profile.grade, '未填写年级')
  const confidenceOptions = exportUniqueOptions(profiles, profile => profile.confidence, '未填写置信度')
  return `<section class="cuoti-account-card cuoti-export-filter-card">
      <div class="cuoti-export-section-head">
        <div><h3>筛选学生画像分析</h3><p class="cuoti-export-filter-sub">可以搜索标题、学生、摘要，并按学生、年级、置信度和生成日期筛选。</p></div>
      </div>
      <div class="cuoti-export-filter-grid">
        <label class="cuoti-export-filter-field cuoti-export-filter-search"><span>搜索画像分析</span><input type="search" data-export-profile-query value="${esc(filter.query || '')}" placeholder="搜索标题、学生、摘要…"></label>
        ${exportSelectFieldHtml('学生', filter.student, '全部学生', studentOptions, 'data-export-profile-filter="student"')}
        ${exportSelectFieldHtml('年级', filter.grade, '全部年级', gradeOptions, 'data-export-profile-filter="grade"')}
        ${exportSelectFieldHtml('置信度', filter.confidence, '全部置信度', confidenceOptions, 'data-export-profile-filter="confidence"')}
        <label class="cuoti-export-filter-field"><span>开始日期</span><input type="date" data-export-profile-filter="dateFrom" value="${esc(filter.dateFrom || '')}"></label>
        <label class="cuoti-export-filter-field"><span>结束日期</span><input type="date" data-export-profile-filter="dateTo" value="${esc(filter.dateTo || '')}"></label>
      </div>
    </section>
    <div id="profile-export-results">${profileExportResultsHtml(filteredExportProfiles())}</div>`
}

function exportPdfFilter(kind) {
  return kind === 'papers' ? (state.exportPaperFilter || (state.exportPaperFilter = { query: '', student: 'all', dateFrom: '', dateTo: '' })) : (state.exportReportFilter || (state.exportReportFilter = { query: '', student: 'all', dateFrom: '', dateTo: '' }))
}

function exportPdfItems(kind) {
  return kind === 'papers' ? (state.exportCatalog?.papers || []) : (state.exportCatalog?.reports || [])
}

function exportPdfDateKey(kind, item) {
  return kind === 'papers' ? String(item?.date || '').trim().slice(0, 10) : exportDateKey(item?.createdAt)
}

function filteredExportPdfItems(kind) {
  const items = exportPdfItems(kind)
  const filter = exportPdfFilter(kind)
  const tokens = exportQueryTokens(filter.query)
  return items.filter(item => {
    if (String(filter.student || 'all') !== 'all') {
      const student = String(item.student || '').trim()
      if (filter.student === '__none__' ? Boolean(student) : student !== filter.student) return false
    }
    const date = exportPdfDateKey(kind, item)
    if (filter.dateFrom && date < filter.dateFrom) return false
    if (filter.dateTo && date > filter.dateTo) return false
    const values = kind === 'papers' ? [item.title, item.student, item.date, item.topic, item.point] : [item.title, item.student, item.summary, item.createdAt]
    return exportQueryMatches(tokens, values)
  })
}

function exportPdfFilterCardHtml(kind) {
  const isPapers = kind === 'papers'
  const filter = exportPdfFilter(kind)
  const items = exportPdfItems(kind)
  const studentOptions = exportUniqueOptions(items, item => item.student, '未填写学生')
  return `<section class="cuoti-account-card cuoti-export-filter-card">
    <div class="cuoti-export-section-head">
      <div><h3>筛选${isPapers ? '组卷' : '报告'}</h3><p class="cuoti-export-filter-sub">可以按标题、学生和日期筛选；筛选只改变左侧候选区，不会改变右侧已选区。</p></div>
    </div>
    <div class="cuoti-export-filter-grid">
      <label class="cuoti-export-filter-field"><span>搜索${isPapers ? '组卷' : '报告'}</span><input type="search" data-export-pdf-query="${kind}" value="${esc(filter.query || '')}" placeholder="搜索标题、学生${isPapers ? '、日期' : '、摘要'}…"></label>
      ${exportSelectFieldHtml('学生', filter.student, '全部学生', studentOptions, `data-export-pdf-filter="${kind}:student"`)}
      <label class="cuoti-export-filter-field"><span>开始日期</span><input type="date" data-export-pdf-filter="${kind}:dateFrom" value="${esc(filter.dateFrom || '')}"></label>
      <label class="cuoti-export-filter-field"><span>结束日期</span><input type="date" data-export-pdf-filter="${kind}:dateTo" value="${esc(filter.dateTo || '')}"></label>
    </div>
  </section>`
}

function exportPdfResultsHtml(kind) {
  const isPapers = kind === 'papers'
  const items = filteredExportPdfItems(kind)
  const total = exportPdfItems(kind).length
  const selected = new Set((isPapers ? state.exportPaperSelected : state.exportReportSelected) || [])
  const allSelected = items.length > 0 && items.every(item => selected.has(String(item.id)))
  return `<section class="cuoti-account-card cuoti-export-pick-card">
    <div class="cuoti-export-section-head">
      <div><h3>可选${isPapers ? '组卷' : '报告'}</h3><p class="cuoti-export-pick-sub">筛选只改变这里显示的候选${isPapers ? '组卷' : '报告'}；已选内容会保留在右侧已选区。</p></div>
      <div class="cuoti-export-head-actions">
        ${items.length ? `<button class="cuoti-export-all" type="button" data-export-pick-all="${kind}">${allSelected ? '取消全选' : '全选当前结果'}</button>` : ''}
        <span class="cuoti-export-count-pill">${items.length} 项</span>
      </div>
    </div>
    ${items.length ? `<div class="cuoti-export-pick-list">${items.map(item => `<label class="cuoti-export-pick-row"><input type="checkbox" data-export-pick="${kind}" value="${esc(item.id)}"${selected.has(String(item.id)) ? ' checked' : ''}><span><b>${esc(item.title || '未命名 PDF')}</b><small>${esc(isPapers ? [item.student, item.date, `${item.itemCount} 题`].filter(Boolean).join(' · ') : [item.student, accountDateText(item.createdAt)].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>` : `<div class="cuoti-account-note">${total ? `没有符合筛选条件的${isPapers ? '组卷' : '报告'}。` : `当前工作区还没有${isPapers ? '组卷' : '学习报告'}。`}</div>`}
  </section>`
}

function exportPdfBasketHtml(kind) {
  const isPapers = kind === 'papers'
  const allItems = exportPdfItems(kind)
  const selectedIds = new Set((isPapers ? state.exportPaperSelected : state.exportReportSelected) || [])
  const selected = allItems.filter(item => selectedIds.has(String(item.id)))
  const busy = isPapers ? state.exportPaperBusy : state.exportReportBusy
  return `<aside class="cuoti-export-basket">
    <div class="cuoti-export-basket-head">
      <div><span class="cuoti-export-basket-kicker">已选区</span><h3>已选${isPapers ? '组卷' : '报告'}</h3></div>
      <span class="cuoti-export-count-pill">${selected.length} 项</span>
    </div>
    <div class="cuoti-export-basket-list">${selected.length ? selected.map((item, index) => `<div class="cuoti-export-basket-item"><span class="cuoti-export-basket-index">${index + 1}</span><div class="cuoti-export-basket-info"><b>${esc(item.title || '未命名 PDF')}</b><small>${esc(isPapers ? [item.student, item.date, `${item.itemCount} 题`].filter(Boolean).join(' · ') : [item.student, accountDateText(item.createdAt)].filter(Boolean).join(' · '))}</small></div><button type="button" data-export-pick-remove="${kind}" value="${esc(item.id)}" aria-label="移除">×</button></div>`).join('') : `<div class="cuoti-export-basket-empty"><b>还没有选择${isPapers ? '组卷' : '报告'}</b><small>在左侧筛选并勾选，已选区不会因筛选变化。</small></div>`}</div>
    <div class="cuoti-export-basket-foot">
      <button class="cuoti-btn cuoti-primary" type="button" data-export-pick-start="${kind}" ${selected.length === 0 || busy ? 'disabled' : ''}>${busy ? '正在生成…' : `导出已选${isPapers ? '组卷' : '报告'} ZIP`}</button>
      <small>导出为 ZIP，压缩包内是 PDF 文件。</small>
    </div>
  </aside>`
}

function exportPdfPickTabHtml(catalog, kind) {
  return `<div class="cuoti-export-tab-body">
    <div class="cuoti-export-workbench">
      <div class="cuoti-export-pool">
        ${exportPdfFilterCardHtml(kind)}
        <div id="${kind}-export-results">${exportPdfResultsHtml(kind)}</div>
      </div>
      <div id="${kind}-export-basket">${exportPdfBasketHtml(kind)}</div>
    </div>
  </div>`
}
function exportImportCardHtml(catalog) {
  const imported = catalog.importedFiles || []
  if (!imported.length) return ''
  return `<section class="cuoti-imported-files-panel">
    <div class="cuoti-imported-files-head">
      <span class="cuoti-imported-files-icon" aria-hidden="true">PDF</span>
      <div><h3>已导入的只读 PDF</h3><p>导入的 PDF 只能查看，不能还原成可编辑的组卷或报告。</p></div>
    </div>
    <div class="cuoti-imported-files-list">${imported.map(file => `<div class="cuoti-imported-file-row"><div class="cuoti-imported-file-info"><strong>${esc(file.title || file.name || '导入的 PDF')}</strong><small>${esc([file.student, file.kind === 'paper_pdf' ? '组卷' : '报告', accountDateText(file.createdAt)].filter(Boolean).join(' · '))}</small></div><a class="cuoti-btn" href="/api/imported-files/${encodeURIComponent(file.id)}" target="_blank" rel="noopener">查看 PDF</a></div>`).join('')}</div>
  </section>`
}
function importHistoryStat(label, value) {
  return `<span><strong>${Number(value) || 0}</strong>${esc(label)}</span>`
}

function historyTabHtml() {
  const mode = state.historyMode === 'export' ? 'export' : 'import'
  const imports = Array.isArray(state.importHistory) ? state.importHistory : []
  const exports = Array.isArray(state.exportHistory) ? state.exportHistory : []
  const loading = mode === 'export'
    ? (state.exportHistoryLoading && state.exportHistory === null)
    : (state.importHistoryLoading && state.importHistory === null)
  const error = mode === 'export' ? state.exportHistoryError : state.importHistoryError
  const importRows = imports.map(item => {
    const counts = item.counts || {}
    const renamed = Array.isArray(item.renamedStudents) ? item.renamedStudents : []
    const skipped = Array.isArray(item.skippedCards) ? item.skippedCards : []
    const fileName = item.fileName || (item.exportId ? `数据包 ${String(item.exportId).slice(0, 10)}` : '未命名数据包')
    const sourceName = item.sourceAccount?.displayName || (item.sourceAccount?.accountId ? `账号 ${item.sourceAccount.accountId}` : '')
    return `<div class="cuoti-import-history-item">
      <div class="cuoti-import-history-top">
        <div class="cuoti-import-history-file"><span class="cuoti-import-history-file-icon" aria-hidden="true">ZIP</span><div><strong>${esc(fileName)}</strong><small>导入于 ${esc(accountDateText(item.importedAt) || '未知时间')}${sourceName ? ` · 来源 ${esc(sourceName)}` : ''}</small></div></div>
        <span class="cuoti-import-history-status" data-status="done">已导入</span>
      </div>
      <div class="cuoti-import-history-stats">
        ${importHistoryStat('学生', counts.students)}
        ${importHistoryStat('题卡', counts.cards)}
        ${importHistoryStat('组卷', counts.papers)}
        ${importHistoryStat('报告', counts.reports)}
        ${importHistoryStat('画像', counts.profiles)}
        ${importHistoryStat('文档', counts.documents)}
        ${importHistoryStat('PDF', counts.pdfs ?? counts.importedFiles)}
      </div>
      ${renamed.length ? `<div class="cuoti-import-history-note">同名改名：${esc(renamed.map(entry => `${entry.from} → ${entry.to}`).join('；'))}</div>` : ''}
      ${skipped.length ? `<div class="cuoti-import-history-note is-warning">有 ${skipped.length} 道题目未导入</div>` : ''}
    </div>`
  }).join('')
  const exportRows = exports.map(item => {
    const counts = item.counts || {}
    const fileName = item.fileName || (item.exportId ? `导出包 ${String(item.exportId).slice(0, 10)}` : '未命名导出包')
    const kindLabel = item.kind === 'profiles' ? '学生画像分析导出' : '学生 / 题目 / 组卷 / 报告导出'
    return `<div class="cuoti-import-history-item cuoti-export-history-item">
      <div class="cuoti-import-history-top">
        <div class="cuoti-import-history-file"><span class="cuoti-import-history-file-icon is-export" aria-hidden="true">ZIP</span><div><strong>${esc(fileName)}</strong><small>导出于 ${esc(accountDateText(item.createdAt) || '未知时间')} · ${esc(kindLabel)}</small></div></div>
        <span class="cuoti-import-history-status is-export" data-status="done">已导出</span>
      </div>
      <div class="cuoti-import-history-stats">
        ${importHistoryStat('学生', counts.students)}
        ${importHistoryStat('题卡', counts.cards)}
        ${importHistoryStat('组卷', counts.papers)}
        ${importHistoryStat('报告', counts.reports)}
        ${importHistoryStat('画像', counts.profiles)}
        ${importHistoryStat('文档', counts.documents)}
        ${importHistoryStat('PDF', counts.pdfs ?? counts.importedFiles)}
      </div>
    </div>`
  }).join('')
  const items = mode === 'export' ? exports : imports
  let body = ''
  if (loading) body = `<div class="cuoti-import-history-empty"><p>正在读取${mode === 'export' ? '导出' : '导入'}记录…</p></div>`
  else if (error) body = `<div class="cuoti-import-history-empty"><p data-error="true">${esc(error)}</p><button class="cuoti-btn" type="button" data-history-refresh>重试</button></div>`
  else if (!items.length) body = `<div class="cuoti-import-history-empty"><span class="cuoti-import-history-empty-icon" aria-hidden="true">${mode === 'export' ? '↥' : '↧'}</span><h3>还没有${mode === 'export' ? '导出' : '导入'}记录</h3><p>${mode === 'export' ? '在导出区完成一次导出后，记录会出现在这里。' : '在导入区上传数据包并完成导入后，记录会出现在这里。'}</p></div>`
  else body = `<div class="cuoti-import-history-list">${mode === 'export' ? exportRows : importRows}</div>`
  return `<section class="cuoti-import-history-panel cuoti-history-panel">
    <div class="cuoti-import-history-head cuoti-history-head">
      <div><span class="cuoti-profile-kicker">ACTIVITY LOG</span><h2>历史记录</h2><p>分别查看当前账号的导入记录和导出记录，按时间倒序排列。</p></div>
      <button class="cuoti-btn" type="button" data-history-refresh${loading ? ' disabled' : ''}>${loading ? '刷新中…' : '刷新'}</button>
    </div>
    <div class="cuoti-history-modes" role="tablist" aria-label="历史记录类型">
      <button type="button" role="tab" data-history-mode="import" data-active="${mode === 'import'}" aria-selected="${mode === 'import'}">导入记录${Array.isArray(state.importHistory) ? `<span>${state.importHistory.length}</span>` : ''}</button>
      <button type="button" role="tab" data-history-mode="export" data-active="${mode === 'export'}" aria-selected="${mode === 'export'}">导出记录${Array.isArray(state.exportHistory) ? `<span>${state.exportHistory.length}</span>` : ''}</button>
    </div>
    ${body}
  </section>`
}
function exportTabsHtml() {
  const tabs = EXPORT_TABS.filter(tab => !(isSuperAdmin() && tab.id === 'reports'))
  const active = tabs.some(tab => tab.id === state.exportTab) ? state.exportTab : 'students'
  return `<div class="cuoti-export-tabs" role="tablist" aria-label="导入导出分类">${tabs.map(tab => `<button class="cuoti-export-tab" type="button" role="tab" data-export-tab="${tab.id}" aria-selected="${active === tab.id}" data-active="${active === tab.id}">${tab.label}</button>`).join('')}</div>`
}

function dataExportPageHtml() {
  if (state.exportCatalogLoading && state.exportCatalog === null) return '<div class="cuoti-account-page cuoti-super-page"><section class="cuoti-account-card"><div class="cuoti-account-note">正在读取可导出的数据…</div></section></div>'
  if (state.exportCatalogError) return `<div class="cuoti-account-page cuoti-super-page"><section class="cuoti-account-card"><div class="cuoti-account-note" data-error="true">${esc(state.exportCatalogError)}</div><button class="cuoti-btn" type="button" data-export-retry>重试</button></section></div>`
  const catalog = state.exportCatalog || { students: [], cards: [], papers: [], reports: [], profiles: [], importedFiles: [] }
  const availableTabs = isSuperAdmin() ? ['students', 'wrong', 'papers', 'history'] : ['students', 'wrong', 'papers', 'reports', 'history']
  const active = availableTabs.includes(state.exportTab) ? state.exportTab : 'students'
  const message = state.exportMessage ? `<div class="cuoti-account-message" data-error="${state.exportMessage.error ? 'true' : 'false'}">${esc(state.exportMessage.text)}</div>` : ''
  const tabBody = active === 'students' ? studentExportTabHtml()
    : active === 'wrong' ? wrongExportTabHtml()
      : active === 'papers' ? exportPdfPickTabHtml(catalog, 'papers')
        : active === 'reports' ? exportPdfPickTabHtml(catalog, 'reports')
          : historyTabHtml()
  const zone = {
    students: { importTitle: '导入学生', importDesc: '上传学生导出包或包含学生的数据包，预览后选择要导入的学生；学生关联的题卡、组卷、报告、画像分析等会一并导入。', exportTitle: '导出学生' },
    wrong: { importTitle: '导入题目', importDesc: '上传题目导出包或包含题目的数据包，预览后选择要导入的题目；勾选题目会自动选中所属学生。', exportTitle: '导出题目' },
    papers: { importTitle: '导入组卷', importDesc: '上传组卷导出包（PDF 只读），或上传包含该学生的完整资料包（可还原为结构化组卷）。', exportTitle: '导出组卷' },
    reports: { importTitle: '导入报告', importDesc: '上传报告导出包（PDF 只读），或上传包含该学生的完整资料包（可还原为结构化学习报告）。', exportTitle: '导出报告' },
  }[active] || null
  return `<div class="cuoti-account-page cuoti-super-page cuoti-export-page">
    ${zone ? `<section class="cuoti-export-import-zone">
      <div class="cuoti-export-import-zone-main">
        <span class="cuoti-export-import-zone-icon" aria-hidden="true">↑</span>
        <div><span class="cuoti-export-zone-kicker">导入区</span><h2>${zone.importTitle}</h2><p>${zone.importDesc}</p></div>
      </div>
      <button class="cuoti-btn" type="button" data-export-import-pick${state.exportImportBusy ? ' disabled' : ''}>${state.exportImportBusy ? '正在读取…' : '上传数据包'}</button>
    </section>` : ''}
    <input id="export-import-file" type="file" accept=".zip,application/zip" hidden>
    ${message ? `<div class="cuoti-export-message-row">${message}</div>` : ''}
    ${zone ? `<section class="cuoti-export-zone">
      <div class="cuoti-export-zone-head"><span class="cuoti-export-zone-kicker">导出区</span><h2>${zone.exportTitle}</h2></div>
      ${tabBody}
      ${exportImportCardHtml(catalog)}
    </section>` : tabBody}
  </div>`
}

function defaultWrongFilter() {
  return { query: '', student: 'all', grade: 'all', group: 'all', type: 'wrong', topic: 'all', point: 'all', cause: 'all', difficulty: 'all', status: 'all', tag: 'all', source: 'all', dateFrom: '', dateTo: '' }
}

function refreshWrongResults() {
  const host = document.getElementById('wrong-export-results')
  if (host) host.innerHTML = wrongExportResultsHtml(wrongFilteredCards())
}

function refreshQuestionExportBasket() {
  const host = document.getElementById('question-export-basket')
  if (host) host.innerHTML = questionExportBasketHtml()
}

function refreshStudentExportResults() {
  const host = document.getElementById('student-export-results')
  if (host) host.innerHTML = studentExportResultsHtml(filteredExportStudents())
}

function refreshStudentExportBasket() {
  const host = document.getElementById('student-export-basket')
  if (host) host.innerHTML = studentExportBasketHtml()
}

function refreshProfileExportResults() {
  const host = document.getElementById('profile-export-results')
  if (host) host.innerHTML = profileExportResultsHtml(filteredExportProfiles())
}

function refreshExportPdfResults(kind) {
  const host = document.getElementById(`${kind}-export-results`)
  if (host) host.innerHTML = exportPdfResultsHtml(kind)
}

function refreshExportPdfBasket(kind) {
  const host = document.getElementById(`${kind}-export-basket`)
  if (host) host.innerHTML = exportPdfBasketHtml(kind)
}

function updateExportStudentsUi() {
  const students = filteredExportStudents()
  const selected = new Set(selectedExportStudentIds())
  const allButton = document.querySelector('[data-export-students-all]')
  if (allButton) allButton.textContent = students.length > 0 && students.every(student => selected.has(String(student.id))) ? '取消全选' : '全选当前结果'
  document.querySelectorAll('[data-export-student-pick]').forEach(input => { input.checked = selected.has(String(input.value)) })
  refreshStudentExportBasket()
}

function toggleAllExportStudents() {
  const students = filteredExportStudents()
  const selected = new Set(selectedExportStudentIds())
  const allSelected = students.length > 0 && students.every(student => selected.has(String(student.id)))
  for (const student of students) {
    if (allSelected) selected.delete(String(student.id))
    else selected.add(String(student.id))
  }
  state.exportStudentSelected = [...selected]
  updateExportStudentsUi()
}

function updateExportQuestionsUi() {
  const cards = wrongFilteredCards()
  const selected = new Set((state.exportQuestionSelected || []).map(String))
  const allButton = document.querySelector('[data-export-questions-all]')
  if (allButton) allButton.textContent = cards.length > 0 && cards.every(card => selected.has(String(card.id))) ? '取消全选' : '全选当前结果'
  document.querySelectorAll('[data-export-question-pick]').forEach(input => { input.checked = selected.has(String(input.value)) })
  refreshQuestionExportBasket()
}

function toggleAllExportQuestions() {
  const cards = wrongFilteredCards()
  const selected = new Set((state.exportQuestionSelected || []).map(String))
  const allSelected = cards.length > 0 && cards.every(card => selected.has(String(card.id)))
  for (const card of cards) {
    if (allSelected) selected.delete(String(card.id))
    else selected.add(String(card.id))
  }
  state.exportQuestionSelected = [...selected]
  updateExportQuestionsUi()
}

function exportPickStateKey(kind) {
  if (kind === 'profiles') return 'exportProfileSelected'
  if (kind === 'papers') return 'exportPaperSelected'
  if (kind === 'reports') return 'exportReportSelected'
  return ''
}

function exportPickBusy(kind) {
  if (kind === 'profiles') return Boolean(state.exportProfileBusy)
  if (kind === 'papers') return Boolean(state.exportPaperBusy)
  if (kind === 'reports') return Boolean(state.exportReportBusy)
  return false
}

function exportPickVisibleItems(kind) {
  if (kind === 'profiles') return filteredExportProfiles()
  if (kind === 'papers' || kind === 'reports') return filteredExportPdfItems(kind)
  return state.exportCatalog?.[kind] || []
}

function updateExportPickUi(kind) {
  const key = exportPickStateKey(kind)
  if (!key) return
  const items = exportPickVisibleItems(kind)
  const selected = new Set((state[key] || []).map(String))
  document.querySelectorAll(`[data-export-pick="${kind}"]`).forEach(input => { input.checked = selected.has(String(input.value)) })
  const allButton = document.querySelector(`[data-export-pick-all="${kind}"]`)
  if (allButton) allButton.textContent = items.length > 0 && items.every(item => selected.has(String(item.id))) ? '取消全选' : '全选当前结果'
  if (kind === 'papers' || kind === 'reports') refreshExportPdfBasket(kind)
}

function toggleExportPick(kind, id, checked) {
  const key = exportPickStateKey(kind)
  if (!key) return
  const next = new Set((state[key] || []).map(String))
  if (checked) next.add(String(id))
  else next.delete(String(id))
  state[key] = [...next]
  updateExportPickUi(kind)
}

function toggleAllExportPicks(kind) {
  const key = exportPickStateKey(kind)
  if (!key) return
  const items = exportPickVisibleItems(kind)
  const current = new Set((state[key] || []).map(String))
  const allSelected = items.length > 0 && items.every(item => current.has(String(item.id)))
  for (const item of items) {
    if (allSelected) current.delete(String(item.id))
    else current.add(String(item.id))
  }
  state[key] = [...current]
  updateExportPickUi(kind)
}

async function downloadExportZipResponse(response, fallbackFilename) {
  if (response.status === 401) {
    location.href = '/login'
    throw new Error('需要登录')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `HTTP ${response.status}`)
  }
  const blob = await response.blob()
  const disposition = response.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/i)
  const filename = match ? decodeURIComponent(match[1]) : fallbackFilename
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return filename
}

async function startStudentRecordsExport() {
  if (state.exportStudentBusy) return
  const studentIds = selectedExportStudentIds()
  if (!studentIds.length) {
    state.exportMessage = { text: '请至少选择一名要导出的学生', error: true }
    render()
    return
  }
  state.exportStudentBusy = true
  state.exportMessage = null
  render()
  try {
    const selectedInfo = selectedExportStudents()
    const sum = key => selectedInfo.reduce((total, student) => total + (Number(student[key]) || 0), 0)
    const response = await fetch('/api/data/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        studentIds,
        cardIds: [],
        includeStudentCards: true,
        includeStudentProfiles: true,
        includeStudentPapers: true,
        includeStudentReports: true,
        includeStudentDocuments: true,
        includeStudentImportedFiles: true,
        expandLinkedSimilar: true,
      }),
    })
    await downloadExportZipResponse(response, 'cuoti-students.zip')
    state.exportMessage = { text: `学生导出包已生成并开始下载：学生 ${studentIds.length} 名、题卡 ${sum('wrongCardCount') + sum('similarCardCount')} 道、组卷 ${sum('paperCount')} 份、报告 ${sum('reportCount')} 份、画像分析 ${sum('profileCount')} 份、其他文档 ${sum('documentCount')} 份、导入 PDF ${sum('importedFileCount')} 份（包含结构化数据）。`, error: false }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '导出失败', error: true }
  } finally {
    state.exportStudentBusy = false
    if (state.view === 'dataExport') render()
  }
}

async function startWrongExport() {
  if (state.exportWrongBusy) return
  const cards = selectedExportQuestions()
  if (!cards.length) {
    state.exportMessage = { text: '请至少选择一道要导出的题目', error: true }
    render()
    return
  }
  state.exportWrongBusy = true
  state.exportMessage = null
  render()
  try {
    const response = await fetch('/api/data/export', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cardIds: cards.map(card => card.id),
        expandLinkedSimilar: false,
        privacy: { anonymizeName: Boolean(state.exportWrongAnonymous) },
      }),
    })
    await downloadExportZipResponse(response, 'cuoti-export.zip')
    state.exportMessage = { text: `题目导出包已生成并开始下载：${cards.length} 道。${state.exportWrongAnonymous ? '学生姓名已匿名处理。' : ''}`, error: false }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '导出失败', error: true }
  } finally {
    state.exportWrongBusy = false
    if (state.view === 'dataExport') render()
  }
}

async function startWrongTransfer() {
  if (!isSuperAdmin() || state.transferBusy) return
  const target = (state.transferTargets || []).find(item => item.id === state.transferTargetId)
  const cards = selectedExportQuestions()
  if (!target) {
    state.exportMessage = { text: '请先选择接收数据的目标账号', error: true }
    render()
    return
  }
  if (!cards.length) {
    state.exportMessage = { text: '请至少选择一道要复制的题目', error: true }
    render()
    return
  }
  state.transferBusy = true
  state.exportMessage = null
  render()
  try {
    const response = await fetch('/api/data/transfer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cardIds: cards.map(card => card.id),
        expandLinkedSimilar: false,
        privacy: { anonymizeName: Boolean(state.exportWrongAnonymous) },
        targetUserId: target.id,
      }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const counts = body.data?.counts || {}
    state.exportMessage = { text: `已直接复制给账号 ID ${target.accountId}（${target.displayName}）：题目 ${counts.cards || 0} 道。原账号数据保留。`, error: false }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '复制失败', error: true }
  } finally {
    state.transferBusy = false
    if (state.view === 'dataExport') render()
  }
}

async function startExportPick(kind) {
  const key = exportPickStateKey(kind)
  if (!key || exportPickBusy(kind)) return
  const items = kind === 'profiles' ? (state.exportCatalog?.profiles || []) : (state.exportCatalog?.[kind] || [])
  const valid = new Set(items.map(item => String(item.id)))
  const ids = (state[key] || []).map(String).filter(id => valid.has(id))
  if (!ids.length) {
    state.exportMessage = { text: `请至少选择一项${kind === 'profiles' ? '学生画像分析' : kind === 'papers' ? '组卷' : '报告'}`, error: true }
    render()
    return
  }
  if (kind === 'profiles') state.exportProfileBusy = true
  else if (kind === 'papers') state.exportPaperBusy = true
  else state.exportReportBusy = true
  state.exportMessage = null
  render()
  try {
    const url = kind === 'profiles' ? '/api/data/export/profiles' : '/api/data/export'
    const body = kind === 'profiles' ? { profileIds: ids } : kind === 'papers' ? { paperIds: ids } : { reportIds: ids }
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    await downloadExportZipResponse(response, kind === 'profiles' ? 'cuoti-profiles.zip' : 'cuoti-export.zip')
    state.exportMessage = {
      text: kind === 'profiles' ? `学生画像分析导出包已生成并开始下载：${ids.length} 份。` : kind === 'papers' ? `组卷导出包已生成并开始下载：${ids.length} 份（ZIP 内为 PDF）。` : `学习报告导出包已生成并开始下载：${ids.length} 份（ZIP 内为 PDF）。`,
      error: false,
    }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '导出失败', error: true }
  } finally {
    if (kind === 'profiles') state.exportProfileBusy = false
    else if (kind === 'papers') state.exportPaperBusy = false
    else state.exportReportBusy = false
    if (state.view === 'dataExport') render()
  }
}

function pruneExportSelection(list, selected) {
  const valid = new Set((list || []).map(item => String(item.id)))
  return (selected || []).filter(id => valid.has(String(id)))
}

async function loadExportCatalog(force = false) {
  if (state.exportCatalogLoading || (state.exportCatalog && !force)) return
  state.exportCatalogLoading = true
  state.exportCatalogError = ''
  if (state.view === 'dataExport') render()
  try {
    const response = await fetch('/api/data/export/catalog', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const catalog = body.data || {}
    state.exportCatalog = {
      students: catalog.students || [], cards: catalog.cards || [], papers: catalog.papers || [],
      reports: catalog.reports || [], importedFiles: catalog.importedFiles || [], profiles: catalog.profiles || [],
      fields: catalog.fields || [],
    }
    const fieldKeys = optionalExportFieldKeys()
    if (!Array.isArray(state.exportFields)) state.exportFields = fieldKeys
    else state.exportFields = state.exportFields.filter(key => fieldKeys.includes(key))
    const studentIds = state.exportCatalog.students.map(student => String(student.id))
    if (!Array.isArray(state.exportStudentSelected)) state.exportStudentSelected = []
    else {
      const valid = new Set(studentIds)
      state.exportStudentSelected = state.exportStudentSelected.map(String).filter(id => valid.has(id))
    }
    if (isSuperAdmin()) {
      const usersResponse = await fetch('/api/superadmin/users', { cache: 'no-store' })
      if (usersResponse.status === 401) { location.href = '/login'; return }
      const usersBody = await usersResponse.json().catch(() => ({}))
      if (!usersResponse.ok || !usersBody.ok) throw new Error(usersBody.error || `HTTP ${usersResponse.status}`)
      state.transferTargets = (usersBody.data?.users || [])
        .filter(user => user.id !== state.account?.id && user.status === 'active')
        .map(user => ({ id: user.id, accountId: user.accountId, displayName: user.displayName || '', email: user.email || '' }))
      if (state.transferTargetId && !state.transferTargets.some(user => user.id === state.transferTargetId)) state.transferTargetId = ''
    } else {
      state.transferTargets = []
      state.transferTargetId = ''
    }
    state.exportStudents = pruneExportSelection(state.exportCatalog.students, state.exportStudents)
    state.exportCards = pruneExportSelection(state.exportCatalog.cards, state.exportCards)
    state.exportPapers = pruneExportSelection(state.exportCatalog.papers, state.exportPapers)
    state.exportReports = pruneExportSelection(state.exportCatalog.reports, state.exportReports)
    state.exportProfileSelected = pruneExportSelection(state.exportCatalog.profiles, state.exportProfileSelected)
    state.exportPaperSelected = pruneExportSelection(state.exportCatalog.papers, state.exportPaperSelected)
    state.exportReportSelected = pruneExportSelection(state.exportCatalog.reports, state.exportReportSelected)
  } catch (error) {
    state.exportCatalogError = error.message || String(error)
  } finally {
    state.exportCatalogLoading = false
    if (state.view === 'dataExport') render()
  }
}

async function loadImportHistory(force = false) {
  if (state.importHistoryLoading || (state.importHistory && !force)) return
  state.importHistoryLoading = true
  state.importHistoryError = ''
  if (state.view === 'dataExport' && state.exportTab === 'history') render()
  try {
    const response = await fetch('/api/data/import/history', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.importHistory = body.data?.imports || []
  } catch (error) {
    state.importHistoryError = error.message || String(error)
    if (state.importHistory === null) state.importHistory = []
  } finally {
    state.importHistoryLoading = false
    if (state.view === 'dataExport') render()
  }
}

async function loadExportHistory(force = false) {
  if (state.exportHistoryLoading || (state.exportHistory && !force)) return
  state.exportHistoryLoading = true
  state.exportHistoryError = ''
  if (state.view === 'dataExport' && state.exportTab === 'history') render()
  try {
    const response = await fetch('/api/data/export/history', { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.exportHistory = body.data?.exports || []
  } catch (error) {
    state.exportHistoryError = error.message || String(error)
    if (state.exportHistory === null) state.exportHistory = []
  } finally {
    state.exportHistoryLoading = false
    if (state.view === 'dataExport' && state.exportTab === 'history') render()
  }
}

function toggleExportChoice(kind, id, checked) {
  const key = EXPORT_SELECTION_KEYS[kind]
  if (!key) return
  const current = new Set(exportSelectionIds(kind))
  if (checked) current.add(String(id))
  else current.delete(String(id))
  state[key] = [...current]
}

function updateExportSelectionUi() {
  const total = ['students', 'cards', 'papers', 'reports'].reduce((sum, kind) => sum + exportSelectionIds(kind).length, 0)
  const fieldCount = selectedExportFields().length
  const count = document.querySelector('[data-export-selected-count]')
  if (count) count.textContent = `已选择 ${total} 项 · ${fieldCount} 个字段`
  const start = document.querySelector('[data-export-start]')
  if (start) start.disabled = Boolean(state.exportBusy) || total === 0 || fieldCount === 0
  const clear = document.querySelector('[data-export-clear]')
  if (clear) clear.disabled = total === 0
  const transfer = document.querySelector('[data-transfer-start]')
  if (transfer) transfer.disabled = Boolean(state.transferBusy) || total === 0 || fieldCount === 0 || !state.transferTargetId
  for (const kind of ['students', 'cards', 'papers', 'reports']) {
    const button = document.querySelector(`[data-export-select-all="${kind}"]`)
    if (button) button.textContent = exportAllSelected(kind) ? '取消全选' : '全选'
  }
}

function updateExportFieldUi() {
  const optional = optionalExportFieldKeys()
  const selected = optional.filter(key => (state.exportFields || []).includes(key))
  const allSelected = optional.length > 0 && selected.length === optional.length
  const allButton = document.querySelector('[data-export-fields-all]')
  if (allButton) allButton.textContent = allSelected ? '清空可选' : '全选可选'
  const summary = document.querySelector('[data-export-summary]')
  if (summary) summary.textContent = exportSummaryText()
}

function toggleAllExportFields() {
  const optional = optionalExportFieldKeys()
  const selected = optional.filter(key => (state.exportFields || []).includes(key))
  state.exportFields = optional.length > 0 && selected.length === optional.length ? [] : optional
  render()
}

function applyExportCatalogFilter() {
  const query = String(state.exportQuery || '').trim().toLowerCase()
  const tokens = query.split(/\s+/).filter(Boolean)
  const cardType = state.exportCardType || 'all'
  const gradeFilter = state.exportGradeFilter || 'all'
  const groupFilter = state.exportGroupFilter || 'all'
  const total = {}
  const visible = {}
  document.querySelectorAll('[data-export-item-kind]').forEach(element => {
    const kind = element.dataset.exportItemKind || ''
    total[kind] = (total[kind] || 0) + 1
    const text = element.dataset.exportSearchText || ''
    const grade = element.dataset.exportItemGrade || ''
    const group = element.dataset.exportItemGroup || ''
    const matchesQuery = !tokens.length || tokens.every(token => text.includes(token))
    const matchesType = kind !== 'cards' || cardType === 'all' || element.dataset.exportItemType === cardType
    const matchesGrade = gradeFilter === 'all' || (gradeFilter === '__none__' ? !grade : grade === gradeFilter)
    const matchesGroup = groupFilter === 'all' || (groupFilter === '__none__' ? !group : group === groupFilter)
    const show = matchesQuery && matchesType && matchesGrade && matchesGroup
    if (show) visible[kind] = (visible[kind] || 0) + 1
    element.style.display = show ? '' : 'none'
  })
  for (const kind of ['students', 'cards', 'papers', 'reports']) {
    const empty = document.querySelector(`[data-export-filter-empty="${kind}"]`)
    if (empty) empty.style.display = (total[kind] || 0) > 0 && !(visible[kind] || 0) ? '' : 'none'
  }
  const totalVisible = Object.values(visible).reduce((sum, value) => sum + value, 0)
  const totalAll = Object.values(total).reduce((sum, value) => sum + value, 0)
  const label = document.querySelector('[data-export-filter-count]')
  if (label) label.textContent = `显示 ${totalVisible} / 共 ${totalAll} 项`
}

function toggleAllExportChoices(kind) {
  const key = EXPORT_SELECTION_KEYS[kind]
  if (!key) return
  const catalog = state.exportCatalog || {}
  const items = kind === 'students' ? catalog.students : kind === 'cards' ? catalog.cards : kind === 'papers' ? catalog.papers : catalog.reports
  const allIds = (items || []).map(item => String(item.id))
  const current = exportSelectionIds(kind)
  state[key] = allIds.length > 0 && allIds.every(id => current.includes(id)) ? [] : allIds
  render()
}

function exportSelectionPayload() {
  return {
    studentIds: state.exportStudents, cardIds: state.exportCards,
    paperIds: state.exportPapers, reportIds: state.exportReports,
    fields: selectedExportFields(),
    privacy: { ...(state.exportPrivacy || {}) },
  }
}

async function startExportPackage() {
  if (state.exportBusy) return
  const selection = exportSelectionPayload()
  if (!selection.studentIds.length && !selection.cardIds.length && !selection.paperIds.length && !selection.reportIds.length) {
    state.exportMessage = { text: '请至少选择一项要导出的数据', error: true }
    render()
    return
  }
  if (!selection.fields.length) {
    state.exportMessage = { text: '请至少保留一个导出字段', error: true }
    render()
    return
  }
  state.exportBusy = true
  state.exportMessage = null
  render()
  try {
    const response = await fetch('/api/data/export', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(selection),
    })
    if (response.status === 401) { location.href = '/login'; return }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `HTTP ${response.status}`)
    }
    const blob = await response.blob()
    const disposition = response.headers.get('content-disposition') || ''
    const match = disposition.match(/filename="?([^";]+)"?/i)
    const filename = match ? decodeURIComponent(match[1]) : 'cuoti-export.zip'
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    state.exportMessage = { text: `导出包已生成并开始下载。选择学生 ${selection.studentIds.length} 名（连同其全部关联资料一起导出）、单独勾选错题 ${selection.cardIds.length} 道、组卷 ${selection.paperIds.length} 份、报告 ${selection.reportIds.length} 份。`, error: false }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '导出失败', error: true }
  } finally {
    state.exportBusy = false
    if (state.view === 'dataExport') render()
  }
}

async function startDirectTransfer() {
  if (!isSuperAdmin() || state.transferBusy) return
  const target = (state.transferTargets || []).find(item => item.id === state.transferTargetId)
  const selection = exportSelectionPayload()
  if (!target) {
    state.exportMessage = { text: '请先选择接收数据的目标账号', error: true }
    render()
    return
  }
  if (!selection.studentIds.length && !selection.cardIds.length && !selection.paperIds.length && !selection.reportIds.length) {
    state.exportMessage = { text: '请至少选择一项要复制的数据', error: true }
    render()
    return
  }
  if (!selection.fields.length) {
    state.exportMessage = { text: '请至少保留一个导出字段', error: true }
    render()
    return
  }
  state.transferBusy = true
  state.exportMessage = null
  render()
  try {
    const response = await fetch('/api/data/transfer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...selection, targetUserId: target.id }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const counts = body.data?.counts || {}
    state.exportMessage = {
      text: `已直接复制给账号 ID ${target.accountId}（${target.displayName}）：学生 ${counts.students || 0} 名、题卡 ${counts.cards || 0} 道、组卷 ${counts.papers || 0} 份、报告 ${counts.reports || 0} 份、画像分析 ${counts.profiles || 0} 份。原账号数据保留。`,
      error: false,
    }
    invalidateDataAuditCache()
  } catch (error) {
    state.exportMessage = { text: error.message || '复制失败', error: true }
  } finally {
    state.transferBusy = false
    if (state.view === 'dataExport') render()
  }
}

function importPreviewSets(preview) {
  const selected = preview?.selected || {}
  return {
    students: new Set((selected.students || []).map(String)),
    cards: new Set((selected.cards || []).map(String)),
    pdfs: new Set((selected.pdfs || []).map(String)),
    papers: new Set((selected.papers || []).map(String)),
    reports: new Set((selected.reports || []).map(String)),
    documents: new Set((selected.documents || []).map(String)),
    importedFiles: new Set((selected.importedFiles || []).map(String)),
  }
}

function importPreviewSetType(group) {
  return ({
    student: 'students', card: 'cards', pdf: 'pdfs', paper: 'papers', report: 'reports',
    document: 'documents', importedFile: 'importedFiles',
  })[group] || ''
}

function writeImportPreviewSelection(preview, sets) {
  preview.selected = {
    students: [...sets.students],
    cards: [...sets.cards],
    pdfs: [...sets.pdfs],
    papers: [...sets.papers],
    reports: [...sets.reports],
    documents: [...sets.documents],
    importedFiles: [...sets.importedFiles],
  }
}

function importItemStudentIds(item) {
  return [...new Set([
    ...(Array.isArray(item?.studentIds) ? item.studentIds : []),
    ...(Array.isArray(item?.linkedStudentIds) ? item.linkedStudentIds : []),
    item?.studentId,
  ].map(String).filter(Boolean))]
}

function importAddRelatedItemsForStudent(sets, preview, studentId) {
  for (const key of ['cards', 'papers', 'reports', 'documents', 'importedFiles', 'pdfs']) {
    for (const item of preview[key] || []) {
      if (importItemStudentIds(item).includes(String(studentId))) sets[key].add(String(item.id))
    }
  }
}

function importPruneDisconnectedItems(sets, preview) {
  for (const key of ['cards', 'papers', 'reports', 'documents', 'importedFiles', 'pdfs']) {
    for (const item of preview[key] || []) {
      const ids = importItemStudentIds(item)
      if (ids.length && !ids.some(id => sets.students.has(String(id)))) sets[key].delete(String(item.id))
    }
  }
}

function syncImportPreviewDom() {
  const preview = state.importPreview
  if (!preview) return
  const sets = importPreviewSets(preview)
  modalRoot.querySelectorAll('[data-import-group]').forEach(input => {
    const setName = importPreviewSetType(input.dataset.importGroup)
    if (setName) input.checked = sets[setName].has(String(input.value))
  })
  const total = Object.values(sets).reduce((sum, set) => sum + set.size, 0)
  const count = modalRoot.querySelector('[data-import-preview-count]')
  if (count) count.textContent = `已选 ${total} 组`
  const confirm = modalRoot.querySelector('[data-import-preview-confirm]')
  if (confirm) confirm.disabled = Boolean(state.exportImportBusy) || total === 0
  const sectionGroups = {
    students: { key: 'students', items: 'students' }, cards: { key: 'cards', items: 'cards' },
    papers: { key: 'papers', items: 'papers' }, reports: { key: 'reports', items: 'reports' },
    documents: { key: 'documents', items: 'documents' }, importedFiles: { key: 'importedFiles', items: 'importedFiles' },
    pdfs: { key: 'pdfs', items: 'pdfs' },
  }
  for (const [section, info] of Object.entries(sectionGroups)) {
    const items = preview[info.items] || []
    const button = modalRoot.querySelector(`[data-import-section-all="${section}"]`)
    if (button) button.textContent = items.length > 0 && items.every(item => sets[info.key].has(String(item.id))) ? '取消全选' : '全选'
  }
}

function updateImportPreviewSelection(type, id, checked) {
  const preview = state.importPreview
  if (!preview) return
  const sets = importPreviewSets(preview)
  const setKey = importPreviewSetType(type)
  if (!setKey) return
  if (type === 'student') {
    if (checked) {
      sets.students.add(String(id))
      importAddRelatedItemsForStudent(sets, preview, id)
    }
    else {
      sets.students.delete(String(id))
      importPruneDisconnectedItems(sets, preview)
    }
  } else {
    const previewKey = ({ card: 'cards', paper: 'papers', report: 'reports', document: 'documents', importedFile: 'importedFiles', pdf: 'pdfs' })[type] || ''
    const item = (preview[previewKey] || []).find(entry => String(entry.id) === String(id))
    if (checked) {
      sets[setKey].add(String(id))
      for (const studentId of importItemStudentIds(item)) sets.students.add(String(studentId))
    } else sets[setKey].delete(String(id))
  }
  writeImportPreviewSelection(preview, sets)
  syncImportPreviewDom()
}

function toggleImportSection(type) {
  const preview = state.importPreview
  if (!preview) return
  const sets = importPreviewSets(preview)
  const key = ({ students: 'students', cards: 'cards', papers: 'papers', reports: 'reports', documents: 'documents', importedFiles: 'importedFiles', pdfs: 'pdfs' })[type] || ''
  if (!key) return
  const items = preview[key] || []
  const allSelected = items.length > 0 && items.every(item => sets[key].has(String(item.id)))
  if (key === 'students') {
    if (allSelected) {
      for (const setName of Object.keys(sets)) sets[setName].clear()
    } else {
      for (const student of preview.students || []) sets.students.add(String(student.id))
      for (const itemSetKey of ['cards', 'papers', 'reports', 'documents', 'importedFiles', 'pdfs']) {
        for (const item of preview[itemSetKey] || []) sets[itemSetKey].add(String(item.id))
      }
    }
  } else if (allSelected) sets[key].clear()
  else {
    for (const item of items) {
      sets[key].add(String(item.id))
      for (const studentId of importItemStudentIds(item)) sets.students.add(String(studentId))
    }
  }
  writeImportPreviewSelection(preview, sets)
  syncImportPreviewDom()
}

function renderImportPreviewModal() {
  const preview = state.importPreview
  if (!preview) { modalRoot.innerHTML = ''; return }
  const sets = importPreviewSets(preview)
  const students = preview.students || []
  const cards = preview.cards || []
  const pdfs = preview.pdfs || []
  const papers = preview.papers || []
  const reports = preview.reports || []
  const documents = preview.documents || []
  const importedFiles = preview.importedFiles || []
  const total = Object.values(sets).reduce((sum, set) => sum + set.size, 0)
  const profileCount = students.reduce((sum, student) => sum + (Number(student.profileCount) || 0), 0)
  const sectionHead = (title, count, section, items) => `<div class="cuoti-import-preview-section-head"><h3>${title} <span>${count}</span></h3>${count ? `<button class="cuoti-export-all" type="button" data-import-section-all="${section}">${items.every(item => sets[section].has(String(item.id))) ? '取消全选' : '全选'}</button>` : ''}</div>`
  const sourceName = preview.sourceAccount?.displayName || (preview.sourceAccount?.accountId ? `账号 ${preview.sourceAccount.accountId}` : '')
  const metaParts = []
  if (preview.exportedAt) metaParts.push(`导出时间 ${accountDateText(preview.exportedAt) || preview.exportedAt}`)
  if (sourceName) metaParts.push(`来源账号 ${sourceName}`)
  if (!metaParts.length) metaParts.push('由本系统导出的数据包')
  const stat = (label, count) => `<span class="cuoti-import-stat"><b>${Number(count) || 0}</b><small>${esc(label)}</small></span>`
  const recordSection = (title, section, items, rowHtml) => items.length
    ? `<section class="cuoti-import-preview-section">
        ${sectionHead(title, items.length, section, items)}
        <div class="cuoti-import-preview-list">${items.map(rowHtml).join('')}</div>
      </section>`
    : ''
  modalRoot.innerHTML = `<div class="cuoti-backdrop cuoti-import-preview-backdrop">
    <div class="cuoti-modal cuoti-import-preview-modal cuoti-import-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-import-preview-title">
      <div class="cuoti-import-preview-head">
        <span class="cuoti-import-preview-head-icon" aria-hidden="true">↓</span>
        <div class="cuoti-import-preview-head-copy"><div class="cuoti-modal-kicker">导入数据包</div><h2 id="cuoti-import-preview-title">确认导入内容</h2><p class="cuoti-import-preview-file">${esc(preview.fileName || '已选择数据包')}</p></div>
        <button class="cuoti-close" type="button" data-import-preview-close aria-label="关闭"${state.exportImportBusy ? ' disabled' : ''}>×</button>
      </div>
      <div class="cuoti-import-summary">
        <div class="cuoti-import-summary-meta">${metaParts.map(part => `<span>${esc(part)}</span>`).join('')}</div>
        <div class="cuoti-import-summary-stats">
          ${stat('学生', students.length)}
          ${stat('题卡', cards.length)}
          ${stat('组卷', papers.length)}
          ${stat('学习报告', reports.length)}
          ${stat('画像分析', profileCount)}
          ${stat('其他文档', documents.length)}
          ${stat('原导入 PDF', importedFiles.length)}
          ${stat('附带 PDF', pdfs.length)}
        </div>
      </div>
      <div class="cuoti-import-guide">勾选要导入的内容：学生按单个学生分组，选择学生会同时选中该学生的题卡、组卷、报告、画像分析和其他关联内容；取消学生会同时取消这些关联内容。组卷和报告可还原为结构化数据继续编辑；旧版 PDF 数据包仍只能导入为只读 PDF。同名学生会自动加“（导入）”后缀。</div>
      <div class="cuoti-import-preview-body">
        <section class="cuoti-import-preview-section">
          ${sectionHead('学生', students.length, 'students', students)}
          ${students.length ? `<div class="cuoti-import-preview-list">${students.map(student => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="student" value="${esc(student.id)}"${sets.students.has(String(student.id)) ? ' checked' : ''}><span><b>${esc(student.name || '未命名学生')}</b><small>${esc([student.grade || '未填写年级', student.group, `错题 ${student.wrongCardCount ?? student.cardCount ?? 0}`, `同类型题 ${student.similarCardCount ?? 0}`, `组卷 ${student.paperCount ?? 0}`, `报告 ${student.reportCount ?? 0}`, `画像 ${student.profileCount ?? 0}`].join(' · '))}</small></span></label>`).join('')}</div>` : '<div class="cuoti-import-preview-empty">数据包里没有学生。</div>'}
        </section>
        <section class="cuoti-import-preview-section">
          ${sectionHead('题目', cards.length, 'cards', cards)}
          ${cards.length ? `<div class="cuoti-import-preview-list">${cards.map(card => `<label class="cuoti-import-preview-group cuoti-import-preview-card"><input type="checkbox" data-import-group="card" value="${esc(card.id)}" data-student-id="${esc(card.studentId || '')}"${sets.cards.has(String(card.id)) ? ' checked' : ''}><span><small class="cuoti-import-preview-meta">${esc([card.student || '未填写学生', card.grade || '未填写年级', card.date || '无日期', card.type === 'similar' ? '同类型题' : '错题'].join(' · '))}</small><b>${esc(card.preview || '（图片题）')}</b><small class="cuoti-import-preview-meta">${esc([card.topic, card.point, card.cause, card.difficulty].filter(Boolean).join(' · '))}</small>${!card.studentId && card.student ? '<small class="cuoti-import-preview-warning">缺少学生关联信息，可能无法导入</small>' : ''}</span></label>`).join('')}</div>` : '<div class="cuoti-import-preview-empty">数据包里没有题目。</div>'}
        </section>
        ${recordSection('组卷', 'papers', papers, paper => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="paper" value="${esc(paper.id)}"${sets.papers.has(String(paper.id)) ? ' checked' : ''}><span><b>${esc(paper.title || '未命名组卷')}</b><small>${esc([paper.student || '未指定学生', paper.date || '', `${paper.itemCount || 0} 道题`, paper.scope === 'all' ? '跨学生组卷' : '学生组卷'].filter(Boolean).join(' · '))}</small></span></label>`)}
        ${recordSection('学习报告', 'reports', reports, report => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="report" value="${esc(report.id)}"${sets.reports.has(String(report.id)) ? ' checked' : ''}><span><b>${esc(report.title || '学习报告')}</b><small>${esc([report.student || '未指定学生', accountDateText(report.createdAt) || ''].filter(Boolean).join(' · '))}</small></span></label>`)}
        ${recordSection('其他文档', 'documents', documents, doc => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="document" value="${esc(doc.id)}"${sets.documents.has(String(doc.id)) ? ' checked' : ''}><span><b>${esc(doc.title || '未命名文档')}</b><small>${esc([doc.type || '', doc.kind || '', doc.student || '', accountDateText(doc.createdAt) || ''].filter(Boolean).join(' · '))}</small></span></label>`)}
        ${recordSection('原导入 PDF', 'importedFiles', importedFiles, file => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="importedFile" value="${esc(file.id)}"${sets.importedFiles.has(String(file.id)) ? ' checked' : ''}><span><b>${esc(file.title || file.name || '导入 PDF')}</b><small>${esc([file.kind || '', file.student || '', file.date || ''].filter(Boolean).join(' · '))}</small></span></label>`)}
        <section class="cuoti-import-preview-section">
          ${sectionHead('附带 PDF', pdfs.length, 'pdfs', pdfs)}
          ${pdfs.length ? `<div class="cuoti-import-preview-list">${pdfs.map(pdf => `<label class="cuoti-import-preview-group"><input type="checkbox" data-import-group="pdf" value="${esc(pdf.id)}"${sets.pdfs.has(String(pdf.id)) ? ' checked' : ''}><span><b>${esc(pdf.title || '未命名 PDF')}</b><small>${esc([pdf.kind === 'paper_pdf' ? '组卷 PDF' : '报告 PDF', pdf.companion ? '已同时导入结构化数据，不会重复导入这份 PDF' : '只读 PDF', pdf.student, pdf.date].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>` : '<div class="cuoti-import-preview-empty">数据包里没有附带 PDF。</div>'}
        </section>
      </div>
      ${preview.error ? `<div class="cuoti-error cuoti-import-preview-error">${esc(preview.error)}</div>` : ''}
      <div class="cuoti-import-preview-footer">
        <div class="cuoti-import-selection-summary"><strong data-import-preview-count>已选 ${total} 组</strong><small>导入后会写入当前账号的数据库</small></div>
        <div class="cuoti-import-footer-actions"><button class="cuoti-btn" type="button" data-import-preview-cancel${state.exportImportBusy ? ' disabled' : ''}>取消</button><button class="cuoti-btn cuoti-primary" type="button" data-import-preview-confirm${state.exportImportBusy || total === 0 ? ' disabled' : ''}>${state.exportImportBusy ? '正在导入…' : '导入所选'}</button></div>
      </div>
    </div>
  </div>`
}
function closeImportPreview() {
  if (state.exportImportBusy) return
  state.importPreview = null
  modalRoot.innerHTML = ''
  const input = document.getElementById('export-import-file')
  if (input) input.value = ''
}

async function handleExportImportFile(file) {
  if (!file || state.exportImportBusy) return
  state.exportImportBusy = true
  state.exportMessage = { text: '正在读取数据包…', error: false }
  render()
  try {
    const buffer = await file.arrayBuffer()
    const response = await fetch('/api/data/import/preview', {
      method: 'POST', headers: { 'content-type': 'application/zip' }, body: buffer,
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const data = body.data || {}
    state.importPreview = {
      ...data,
      fileName: file.name || '',
      selected: {
        students: (data.students || []).map(item => String(item.id)),
        cards: (data.cards || []).map(item => String(item.id)),
        pdfs: (data.pdfs || []).map(item => String(item.id)),
        papers: (data.papers || []).map(item => String(item.id)),
        reports: (data.reports || []).map(item => String(item.id)),
        documents: (data.documents || []).map(item => String(item.id)),
        importedFiles: (data.importedFiles || []).map(item => String(item.id)),
      },
      error: '',
    }
    state.exportMessage = null
    renderImportPreviewModal()
  } catch (error) {
    state.exportMessage = { text: error.message || '读取数据包失败', error: true }
  } finally {
    state.exportImportBusy = false
    const input = document.getElementById('export-import-file')
    if (input) input.value = ''
    if (state.importPreview) renderImportPreviewModal()
    else if (state.view === 'dataExport') render()
  }
}

async function confirmImportPreview() {
  const preview = state.importPreview
  if (!preview || state.exportImportBusy) return
  const sets = importPreviewSets(preview)
  const selection = {
    studentIds: [...sets.students], cardIds: [...sets.cards],
    paperIds: [...sets.papers], reportIds: [...sets.reports],
    documentIds: [...sets.documents], importedFileIds: [...sets.importedFiles],
    pdfFiles: [...sets.pdfs],
  }
  if (!Object.values(selection).some(list => list.length)) {
    preview.error = '请至少选择一组要导入的内容'
    renderImportPreviewModal()
    return
  }
  state.exportImportBusy = true
  preview.error = ''
  renderImportPreviewModal()
  try {
    const response = await fetch('/api/data/import/confirm', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: preview.token, selection, fileName: preview.fileName || '' }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const counts = body.data?.counts || {}
    const renamed = body.data?.renamedStudents || []
    state.importPreview = null
    modalRoot.innerHTML = ''
    state.exportImportBusy = false
    state.exportMessage = {
      text: `导入完成：学生 ${counts.students || 0} 名、题卡 ${counts.cards || 0} 道、组卷 ${counts.papers || 0} 份、学习报告 ${counts.reports || 0} 份、画像分析 ${counts.profiles || 0} 份、其他文档 ${counts.documents || 0} 份、导入 PDF ${counts.pdfs ?? counts.importedFiles ?? 0} 份。${renamed.length ? `同名冲突已自动改名：${renamed.map(item => `${item.from}→${item.to}`).join('、')}。` : ''}`,
      error: false,
    }
    invalidateDataAuditCache()
    state.importHistory = null
    state.exportCatalog = null
    state.exportStudents = []
    state.exportCards = []
    state.exportPapers = []
    state.exportReports = []
    state.exportStudentSelected = null
    state.exportProfileSelected = []
    state.exportPaperSelected = []
    state.exportReportSelected = []
    state.exportQuestionSelected = []
    await loadExportCatalog(true)
  } catch (error) {
    if (state.importPreview) state.importPreview.error = error.message || '导入失败'
  } finally {
    state.exportImportBusy = false
    if (state.importPreview) renderImportPreviewModal()
    else if (state.view === 'dataExport') render()
  }
}

function accountDateText(value) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

function accountStatusText(status) {
  if (status === 'pending') return '待审批'
  if (status === 'rejected') return '已拒绝'
  if (status === 'disabled') return '冻结'
  return '正常'
}

function isAdminRole(role) {
  return role === 'super_admin'
}

function isSuperAdmin() {
  return state.account?.role === 'super_admin'
}

function updateAdminAccountsNav() {
  helpButton.textContent = isSuperAdmin() ? '超管帮助' : '帮助'
  const overviewNav = document.getElementById('admin-overview-nav')
  if (overviewNav) overviewNav.hidden = !isSuperAdmin()
  const personalNav = document.getElementById('personal-nav')
  if (personalNav) personalNav.hidden = !state.account
  const nav = document.getElementById('admin-accounts-nav')
  if (nav) nav.hidden = !isSuperAdmin()
  const exportNav = document.getElementById('data-export-nav')
  if (exportNav) exportNav.hidden = !state.account || isSuperAdmin()
  const auditNav = document.getElementById('data-audit-nav')
  if (auditNav) auditNav.hidden = !isSuperAdmin()
  const communityAdminNav = document.getElementById('community-admin-nav')
  if (communityAdminNav) communityAdminNav.hidden = !isSuperAdmin()
  const teacherOnly = document.querySelectorAll('.cuoti-side-nav [data-view="students"], .cuoti-side-nav [data-view="recent"], .cuoti-side-nav [data-view="settings"], .cuoti-side-nav [data-nav-group="intake"], .cuoti-side-nav [data-nav-group="compose"], .cuoti-side-nav [data-nav-group="report"]')
  for (const item of teacherOnly) item.hidden = isSuperAdmin()
  const reportExport = document.querySelector('.cuoti-side-nav [data-view="dataExport"][data-export-tab="reports"]')
  if (reportExport) reportExport.hidden = isSuperAdmin()
}

function accountProfileSummary(user) {
  const profile = user?.profile || {}
  return [profile.contact].filter(Boolean).join(' · ')
}

function adminUsersHtml() {
  if (!isAdminRole(state.account?.role)) return ''
  const pending = (state.adminUsers || []).filter(user => user.status === 'pending')
  const members = (state.adminUsers || []).filter(user => user.status !== 'pending')
  const requests = pending.map(user => {
    const busy = Boolean(state.adminReviewing)
    const summary = accountProfileSummary(user)
    return `<div class="cuoti-account-request">
      <div class="cuoti-account-request-info">
        <strong>${esc(user.displayName)} <span class="cuoti-account-handle">ID ${esc(String(user.accountId ?? ''))}</span></strong>
        <small>${esc(summary || '未填写联系方式')}</small>
        ${user.email ? `<small>邮箱：${esc(user.email)}（已验证）</small>` : ''}
        ${user.profile?.bio ? `<small>${esc(user.profile.bio)}</small>` : ''}
        <small>申请于 ${esc(accountDateText(user.createdAt) || '未知时间')}</small>
      </div>
      <div class="cuoti-account-request-actions">
        <button class="cuoti-btn cuoti-primary" type="button" data-admin-review="${esc(user.id)}" data-admin-action="approve"${busy ? ' disabled' : ''}>批准</button>
        <button class="cuoti-btn" type="button" data-admin-review="${esc(user.id)}" data-admin-action="reject"${busy ? ' disabled' : ''}>拒绝</button>
      </div>
    </div>`
  }).join('')
  const memberRows = members.map(user => `<div class="cuoti-account-member">
    <div><strong class="cuoti-admin-name" data-initial="${esc(String(user.displayName || '?').slice(0, 1))}">${esc(user.displayName)}</strong> <span class="cuoti-account-handle">ID ${esc(String(user.accountId ?? ''))}</span>${user.status === 'rejected' ? `<span class="cuoti-account-role">${esc(accountStatusText(user.status))}</span>` : ''}</div>
    <small>${esc([accountProfileSummary(user), user.email ? `邮箱 ${user.email}` : ''].filter(Boolean).join(' · ') || '未填写补充资料')}</small>
  </div>`).join('')
  let body = ''
  if (state.adminUsersLoading && state.adminUsers === null) body = '<div class="cuoti-account-note">正在读取账号列表…</div>'
  else if (state.adminUsersError) body = `<div class="cuoti-account-note" data-error="true">${esc(state.adminUsersError)}</div>`
  else {
    body = `<div class="cuoti-account-requests">${requests || '<div class="cuoti-account-note">暂无待审批的注册申请。</div>'}</div>
      <div class="cuoti-account-members">
        <h3>账号列表</h3>
        ${memberRows || '<div class="cuoti-account-note">还没有其他账号。</div>'}
      </div>`
  }
  return `<section class="cuoti-account-card cuoti-account-admin">
    <h2>注册审批</h2>
    <p class="cuoti-account-note">新注册的账号需要在这里批准后才能登录。超级管理员可以批准或拒绝待审批申请；账号列表包含已启用和已拒绝的账号。超级管理员还可以在左侧「账号管理」中查看全部资料、修改账号或注销账号。</p>
    ${body}
  </section>`
}

function identityBlockHtml(channel, label, current, verifiedAt, placeholder) {
  const value = state.identityInputs?.[channel] || ''
  const code = state.identityCodes?.[channel] || ''
  const notice = state.identityNotice?.[channel] || { text: '', error: false }
  const busy = state.identityBusy?.[channel] || ''
  const configured = state.notification ? state.notification.emailConfigured : true
  const status = current ? '已验证' : '未绑定'
  return `<div class="cuoti-identity-block" data-identity-channel="${channel}">
    <div class="cuoti-identity-head"><h3>${esc(label)}</h3><span class="cuoti-account-role">${esc(status)}</span></div>
    ${current ? `<div class="cuoti-identity-value">${esc(current)}</div>` : `<div class="cuoti-identity-value is-empty">尚未绑定${esc(label)}</div>`}
    ${configured ? '' : '<div class="cuoti-account-note" data-error="true">服务器尚未配置邮件发送服务，暂时无法发送验证码。</div>'}
    <div class="cuoti-identity-row">
      <input data-identity-input="${channel}" value="${esc(value)}" maxlength="${channel === 'email' ? 254 : 24}" placeholder="${esc(current ? `输入新的${label}` : placeholder)}" aria-label="${esc(label)}">
      <button class="cuoti-btn" type="button" data-identity-send="${channel}"${busy || !configured ? ' disabled' : ''}>${busy === 'send' ? '发送中…' : '发送验证码'}</button>
    </div>
    <div class="cuoti-identity-row">
      <input data-identity-code="${channel}" value="${esc(code)}" inputmode="numeric" maxlength="6" placeholder="6 位验证码" aria-label="${esc(label)}验证码">
      <button class="cuoti-btn cuoti-primary" type="button" data-identity-verify="${channel}"${busy || !configured ? ' disabled' : ''}>${busy === 'verify' ? '验证中…' : '确认绑定'}</button>
    </div>
    <div class="cuoti-account-message" data-identity-message="${channel}" data-error="${notice.error ? 'true' : 'false'}">${esc(notice.text || '')}</div>
  </div>`
}

function accountRequestStatusBadge(request) {
  if (!request || !request.status) return ''
  return `<span class="cuoti-request-status" data-status="${esc(request.status)}">${esc(accountRequestStatusText(request.status))}</span>`
}

function renderAccountSecurityModal() {
  const type = state.accountSecurityModal
  if (!type) return
  const user = state.account
  if (!user) return
  if (type === 'password') {
    const configured = state.notification ? state.notification.emailConfigured : true
    const hasVerifiedEmail = Boolean(user.email && user.emailVerifiedAt)
    const emailReady = configured && hasVerifiedEmail
    const notice = state.accountPasswordEmailNotice || { text: '', error: false }
    const busy = Boolean(state.accountPasswordEmailBusy)
    const warning = !hasVerifiedEmail
      ? '当前账号还没有已验证邮箱，请先完成邮箱验证后再修改密码。'
      : (!configured ? '服务器尚未配置邮件发送服务，暂时无法发送验证码。' : '')
    modalRoot.innerHTML = `<div class="cuoti-backdrop">
      <section class="cuoti-modal cuoti-account-security-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-account-security-title">
        <div class="cuoti-security-dialog-head">
          <span class="cuoti-security-dialog-icon" aria-hidden="true">•••</span>
          <div class="cuoti-security-dialog-title"><div class="cuoti-modal-kicker">账户安全</div><h2 id="cuoti-account-security-title">修改密码</h2></div>
          <button class="cuoti-close" type="button" data-account-security-close aria-label="关闭">×</button>
        </div>
        <p class="cuoti-account-security-lead">修改成功后，其他已登录的浏览器会失效，需要使用新密码重新登录。</p>
        <div class="cuoti-account-security-modal-body">
          ${warning ? `<div class="cuoti-security-inline-warning">${esc(warning)}</div>` : ''}
          <form data-account-password-form class="cuoti-password-change-form">
            <label class="cuoti-security-field"><span>当前密码</span><input name="currentPassword" type="password" autocomplete="current-password" placeholder="请输入当前密码" required></label>
            <div class="cuoti-password-pair">
              <label class="cuoti-security-field"><span>新密码（至少 8 位）</span><input name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="设置新密码" required></label>
              <label class="cuoti-security-field"><span>确认新密码</span><input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="再次输入新密码" required></label>
            </div>
            <div class="cuoti-password-email-panel">
              <div class="cuoti-password-email-head">
                <span class="cuoti-password-email-icon" aria-hidden="true">@</span>
                <div><strong>邮箱验证</strong><small>${hasVerifiedEmail ? `验证码会发送到 ${esc(user.email)}` : '需要先绑定并验证邮箱后才能修改密码'}</small></div>
              </div>
              <div class="cuoti-password-email-block">
                <label class="cuoti-security-field"><span>邮箱验证码</span><input name="emailCode" data-account-password-email-code type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 位验证码" required></label>
                <button class="cuoti-btn" type="button" data-account-password-send-code${!emailReady || busy ? ' disabled' : ''}>${busy ? '发送中…' : '发送验证码'}</button>
              </div>
              <div class="cuoti-account-message cuoti-password-email-message" data-account-password-email-message data-error="${notice.error ? 'true' : 'false'}">${esc(notice.text || '')}</div>
            </div>
            <div class="cuoti-password-foot">
              <span class="cuoti-account-message" data-account-password-message></span>
              <button class="cuoti-btn cuoti-primary" type="submit">确认修改</button>
            </div>
          </form>
        </div>
      </section>
    </div>`
    return
  }
  const requestType = type === 'delete' ? 'account_delete' : 'email_change'
  const latest = latestAccountRequest(requestType)
  const active = !state.accountRequestRestarting && latest && ['pending', 'rejected'].includes(latest.status) ? latest : null
  const pending = active?.status === 'pending'
  const rejected = active?.status === 'rejected'
  const form = state.accountRequestForm || { newEmail: '', reason: '' }
  const notice = state.accountRequestNotice
    ? `<div class="cuoti-account-message cuoti-request-message" data-account-request-message data-error="${state.accountRequestNotice.error ? 'true' : 'false'}">${esc(state.accountRequestNotice.text)}</div>`
    : '<div class="cuoti-account-message cuoti-request-message" data-account-request-message data-error="false"></div>'
  const title = type === 'delete'
    ? (rejected ? '注销账号申请' : pending ? '注销账号申请' : '申请注销账号')
    : (rejected ? '修改邮箱申请' : pending ? '修改邮箱申请' : '申请修改邮箱')
  const lead = type === 'delete'
    ? (pending ? '申请正在等待管理员审核。审核通过前可以修改申请原因，或撤回申请。' : rejected ? '上次注销申请未通过，可以查看申请信息后重新提交。' : '提交注销申请后由管理员审核；审核通过前可以随时撤回。')
    : (pending ? '申请正在等待管理员审核。可以修改新邮箱和申请原因，或撤回申请后重新填写。' : rejected ? '上次修改邮箱申请未通过，可以查看申请信息后重新提交。' : '用户不能直接修改邮箱。请填写新邮箱和修改原因，提交后由管理员审核。')
  let body = ''
  if (!Array.isArray(state.accountRequests)) {
    body = '<div class="cuoti-account-note">正在读取申请信息…</div>'
  } else if (rejected) {
    body = `<div class="cuoti-request-status-row">${accountRequestStatusBadge(active)}<small>提交于 ${esc(accountDateText(active.createdAt) || '未知时间')}${active.reviewedAt ? ` · 处理于 ${esc(accountDateText(active.reviewedAt))}` : ''}</small></div>
      <div class="cuoti-request-summary">
        ${type === 'email' ? `<div><span>申请的新邮箱</span><strong>${esc(active.newEmail)}</strong></div>` : ''}
        <div><span>申请原因</span><p>${esc(active.reason)}</p></div>
        ${active.reviewNote ? `<div><span>处理说明</span><p>${esc(active.reviewNote)}</p></div>` : ''}
      </div>
      ${notice}
      <div class="cuoti-request-actions"><span class="cuoti-request-spacer"></span><button class="cuoti-btn" type="button" data-account-security-close>关闭</button><button class="cuoti-btn cuoti-primary" type="button" data-account-request-restart>重新申请</button></div>`
  } else {
    const emailField = type === 'email'
      ? `<label class="cuoti-security-field"><span>新邮箱</span><input data-account-request-new-email type="email" autocomplete="email" maxlength="254" placeholder="name@example.com" value="${esc(form.newEmail || '')}"></label>`
      : ''
    const reasonPlaceholder = type === 'email' ? '请说明修改邮箱的原因，例如换工作邮箱、原邮箱停用' : '请说明注销账号的原因'
    body = `${pending ? `<div class="cuoti-request-status-row">${accountRequestStatusBadge(active)}<small>提交于 ${esc(accountDateText(active.createdAt) || '未知时间')}</small></div>` : ''}
      <form data-account-request-form class="cuoti-request-form">
        ${emailField}
        <label class="cuoti-security-field"><span>申请原因</span><textarea data-account-request-reason rows="4" maxlength="400" placeholder="${esc(reasonPlaceholder)}">${esc(form.reason || '')}</textarea></label>
        ${notice}
        <div class="cuoti-request-actions">
          ${pending ? '<button class="cuoti-btn cuoti-danger" type="button" data-account-request-withdraw>撤回申请</button>' : ''}
          <span class="cuoti-request-spacer"></span>
          <button class="cuoti-btn" type="button" data-account-security-close>取消</button>
          <button class="cuoti-btn cuoti-primary" type="submit"${state.accountRequestBusy ? ' disabled' : ''}>${state.accountRequestBusy ? '提交中…' : pending ? '保存修改' : (type === 'email' ? '提交申请' : '提交注销申请')}</button>
        </div>
        ${pending ? '<small class="cuoti-request-tip">提交修改后申请仍会保持审核中；管理员审核前可以随时撤回。</small>' : ''}
      </form>`
  }
  modalRoot.innerHTML = `<div class="cuoti-backdrop">
    <section class="cuoti-modal cuoti-account-security-modal cuoti-account-request-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-account-security-title">
      <div class="cuoti-security-dialog-head">
        <span class="cuoti-security-dialog-icon${type === 'delete' ? ' is-danger' : ''}" aria-hidden="true">${type === 'delete' ? '!' : '@'}</span>
        <div class="cuoti-security-dialog-title"><div class="cuoti-modal-kicker">账户安全</div><h2 id="cuoti-account-security-title">${title}</h2></div>
        <button class="cuoti-close" type="button" data-account-security-close aria-label="关闭">×</button>
      </div>
      <p class="cuoti-account-security-lead">${lead}</p>
      <div class="cuoti-account-security-modal-body">${body}</div>
    </section>
  </div>`
}

async function openAccountSecurityModal(type) {
  if (!state.account) return
  if (type === 'password') {
    state.accountSecurityModal = 'password'
    state.accountPasswordEmailBusy = false
    state.accountPasswordEmailNotice = { text: '', error: false }
    renderAccountSecurityModal()
    return
  }
  if (state.account.role === 'super_admin') {
    state.accountNotice = { text: type === 'delete' ? '超级管理员账号不能申请注销' : '超级管理员账号不能提交邮箱修改申请', error: true }
    render()
    return
  }
  const mode = type === 'delete' ? 'delete' : 'email'
  state.accountSecurityModal = mode
  state.accountRequestNotice = null
  state.accountRequestRestarting = false
  if (!Array.isArray(state.accountRequests)) {
    renderAccountSecurityModal()
    await loadAccountRequests(true)
  }
  if (state.accountSecurityModal !== mode) return
  initAccountRequestForm(mode === 'delete' ? 'account_delete' : 'email_change')
  renderAccountSecurityModal()
}

function closeAccountSecurityModal() {
  state.accountSecurityModal = null
  state.accountRequestNotice = null
  state.accountRequestRestarting = false
  state.accountPasswordEmailNotice = { text: '', error: false }
  if (modalRoot.querySelector('.cuoti-account-security-modal')) modalRoot.innerHTML = ''
}
function accountPageHtml() {
  if (!state.account) {
    const loading = state.accountLoading
    return `<div class="cuoti-account-page cuoti-profile-page"><section class="cuoti-account-card">
      <h2>个人资料</h2>
      <div class="cuoti-account-note">${loading ? '正在读取账号信息…' : esc(state.accountError || '当前未启用账号登录。请先在 .env 配置 CUOTI_PASSWORD 并重启服务。')}</div>
      ${loading ? '' : '<button class="cuoti-btn cuoti-primary" type="button" data-account-retry>重试</button>'}
    </section></div>`
  }
  const user = state.account
  const editing = Boolean(state.accountEditing)
  const form = state.accountForm || accountFormFromUser(user)
  const notice = state.accountNotice
    ? `<span class="cuoti-account-message" data-error="${state.accountNotice.error ? 'true' : 'false'}">${esc(state.accountNotice.text)}</span>`
    : ''
  const field = (name, label, maxlength, placeholder = '', options = {}) => `<label class="cuoti-account-field${options.full ? ' full' : ''}"><span>${esc(label)}</span><input${options.type ? ` type="${options.type}"` : ''} data-account-field="${name}" value="${esc(form[name] || '')}" maxlength="${maxlength}" placeholder="${esc(placeholder)}"></label>`
  const age = accountAgeFromBirthday(form.birthday)
  const ageText = age === null ? '' : `${age} 岁`
  const fact = (label, value, options = {}) => `<div class="cuoti-profile-fact${options.full ? ' full' : ''}"><span>${esc(label)}</span>${value ? `<strong>${esc(value)}</strong>` : '<strong class="cuoti-profile-empty">未填写</strong>'}</div>`
  const profileFacts = `<div class="cuoti-profile-facts">
    ${fact('用户名', form.displayName || user.displayName)}
    ${fact('邮箱', user.email ? `${user.email}${user.emailVerifiedAt ? ' · 已验证' : ''}` : '未绑定')}
    ${fact('生日', form.birthday)}
    ${fact('年龄', ageText)}
    ${fact('任教学科', form.subject)}
    ${fact('联系方式', form.contact)}
    ${fact('个人简介', form.bio, { full: true })}
  </div>`
  const emailRequest = latestAccountRequest('email_change')
  const deleteRequest = latestAccountRequest('account_delete')
  const requestButtonLabel = (request, idleLabel) => request?.status === 'pending' ? '查看进度' : request?.status === 'rejected' ? '查看申请' : idleLabel
  const emailRequestText = emailRequest?.status === 'pending'
    ? `修改邮箱申请审核中 · 新邮箱 ${emailRequest.newEmail}`
    : emailRequest?.status === 'rejected'
      ? '上次修改邮箱申请未通过'
      : user.email ? `当前邮箱：${user.email}${user.emailVerifiedAt ? ' · 已验证' : ''}` : '尚未绑定邮箱'
  const emailRequestHint = emailRequest?.status === 'pending'
    ? '可查看进度、修改申请信息或撤回申请'
    : emailRequest?.status === 'rejected' ? '点击查看申请详情或重新提交' : '提交邮箱修改申请，管理员审核通过后才会生效'
  const deleteRequestText = deleteRequest?.status === 'pending'
    ? '注销账号申请审核中'
    : deleteRequest?.status === 'rejected' ? '上次注销账号申请未通过' : '申请注销当前账号'
  const deleteRequestHint = user.role === 'super_admin'
    ? '超级管理员账号不能申请注销'
    : deleteRequest?.status === 'pending' ? '可查看进度、修改申请信息或撤回申请' : '提交申请后由管理员审核，审核通过前可撤回'
  return `<div class="cuoti-account-page cuoti-profile-page">
    <section class="cuoti-profile-hero">
      <div class="cuoti-profile-avatar-wrap">
        <div class="cuoti-profile-avatar">${!editing && form.avatar
          ? `<button class="cuoti-profile-avatar-preview-btn" type="button" data-account-avatar-preview aria-label="查看头像" title="查看头像">${accountAvatarHtml(form.avatar, form.displayName || user.displayName, 'cuoti-profile-avatar-img', form.avatarCrop)}</button>`
          : accountAvatarHtml(form.avatar, form.displayName || user.displayName, 'cuoti-profile-avatar-img', form.avatarCrop)}</div>
        ${editing ? `<div class="cuoti-profile-avatar-actions">
          <button class="cuoti-btn" type="button" data-account-avatar-pick>更换头像</button>
          ${form.avatar ? '<button class="cuoti-btn cuoti-avatar-remove" type="button" data-account-avatar-remove>移除</button>' : ''}
          <input id="account-avatar-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif" hidden>
        </div>
        <small>支持 PNG / JPG / WebP / GIF，GIF 动图可保留动画，最大 4MB</small>` : ''}
      </div>
      <div class="cuoti-profile-hero-info">
        <span class="cuoti-profile-kicker">个人资料</span>
        <h2>${esc(form.displayName || user.displayName || '未设置用户名')}</h2>
        <div class="cuoti-account-identity">
          <span>账号 ID</span><strong>${esc(String(user.accountId ?? ''))}</strong>
        </div>
      </div>
      <div class="cuoti-profile-hero-actions">
        ${editing ? '<button class="cuoti-btn cuoti-profile-cancel-btn" type="button" data-account-edit-cancel>取消</button>' : ''}
        <button class="cuoti-btn cuoti-profile-edit-btn${editing ? ' cuoti-primary' : ''}" type="${editing ? 'submit' : 'button'}"${editing ? ' form="account-profile-form"' : ' data-account-edit'}${editing && state.accountSaving ? ' disabled' : ''}>${editing ? (state.accountSaving ? '保存中…' : '保存资料') : '编辑资料'}</button>
      </div>
    </section>
    <section class="cuoti-account-card cuoti-profile-info-card">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">PROFILE</span><h2>基本信息</h2></div>
      </div>
      ${editing ? `<form id="account-profile-form" data-account-profile-form>
        <div class="cuoti-profile-form-grid">
          ${field('displayName', '用户名', 40, '例如：张老师')}
          ${field('birthday', '生日', 10, '', { type: 'date' })}
          <label class="cuoti-account-field"><span>年龄 <small>自动根据生日计算</small></span><input data-account-age value="${esc(ageText)}" placeholder="填写生日后自动计算" readonly></label>
          ${field('subject', '任教学科', 60, '选填')}
          ${field('contact', '联系方式（电话 / QQ）', 80, '选填，手机号或 QQ 号')}
          <label class="cuoti-account-field"><span>邮箱 <small>在账户安全中修改</small></span><input value="${esc(user.email || '未绑定')}" readonly></label>
          <label class="cuoti-account-field full"><span>个人简介</span><textarea data-account-field="bio" rows="4" maxlength="400" placeholder="选填，例如：负责初三数学错题整理">${esc(form.bio || '')}</textarea></label>
        </div>
        ${notice ? `<div class="cuoti-profile-save-note">${notice}</div>` : ''}
      </form>` : `${profileFacts}${notice ? `<div class="cuoti-profile-view-notice">${notice}</div>` : ''}`}
    </section>
    <section class="cuoti-account-card cuoti-profile-security">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">SECURITY</span><h2>账户安全</h2></div>
        <p>邮箱修改和账号注销需要提交申请并由管理员审核；密码修改需要验证当前邮箱。</p>
      </div>
      ${user.email ? '' : '<div class="cuoti-account-note cuoti-security-warning">当前账号还没有绑定邮箱。新注册账号必须验证邮箱；邮箱也用于找回密码，请尽快绑定。</div>'}
      <div class="cuoti-account-security-grid cuoti-security-actions">
        <div class="cuoti-security-action-card">
          <span class="cuoti-security-action-icon" aria-hidden="true">@</span>
          <div class="cuoti-security-action-info"><h3>修改邮箱</h3><p>${esc(emailRequestText)}</p><small>${esc(emailRequestHint)}</small></div>
          <button class="cuoti-btn" type="button" data-account-security-email${user.role === 'super_admin' ? ' disabled title="超级管理员账号不能提交邮箱修改申请"' : ''}>${esc(requestButtonLabel(emailRequest, '申请修改邮箱'))}</button>
        </div>
        <div class="cuoti-security-action-card">
          <span class="cuoti-security-action-icon" aria-hidden="true">•••</span>
          <div class="cuoti-security-action-info"><h3>修改密码</h3><p>登录密码</p><small>修改时需要验证当前邮箱，成功后其他设备需要重新登录</small></div>
          <button class="cuoti-btn" type="button" data-account-security-password>修改密码</button>
        </div>
        <div class="cuoti-security-action-card cuoti-security-action-wide cuoti-security-action-danger">
          <span class="cuoti-security-action-icon" aria-hidden="true">!</span>
          <div class="cuoti-security-action-info"><h3>注销账号</h3><p>${esc(deleteRequestText)}</p><small>${esc(deleteRequestHint)}</small></div>
          <button class="cuoti-btn cuoti-danger" type="button" data-account-security-delete${user.role === 'super_admin' ? ' disabled' : ''}>${esc(requestButtonLabel(deleteRequest, '申请注销账号'))}</button>
        </div>
      </div>
    </section>
  </div>`
}

async function saveAccountProfile() {
  if (state.accountSaving || !state.account) return
  state.accountSaving = true
  state.accountNotice = null
  render()
  try {
    const response = await fetch('/api/account', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(state.accountForm),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    applyAccount(body.data)
    state.accountEditing = false
    state.accountNotice = { text: '个人资料已保存', error: false }
  } catch (error) {
    state.accountNotice = { text: error.message || String(error), error: true }
  } finally {
    state.accountSaving = false
    render()
  }
}

const ACCOUNT_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const ACCOUNT_AVATAR_MAX_BYTES = 4 * 1024 * 1024
const ACCOUNT_GIF_AVATAR_MAX_BYTES = 20 * 1024 * 1024

function accountAvatarMimeFromFile(file) {
  const name = String(file.name || '').toLowerCase()
  if (ACCOUNT_AVATAR_TYPES.has(file.type)) return file.type
  if (/\.png$/.test(name)) return 'image/png'
  if (/\.jpe?g$/.test(name)) return 'image/jpeg'
  if (/\.webp$/.test(name)) return 'image/webp'
  if (/\.gif$/.test(name)) return 'image/gif'
  return ''
}

function accountAvatarBaseCrop(width, height) {
  const w = Math.max(1, Number(width) || 1)
  const h = Math.max(1, Number(height) || 1)
  if (w >= h) {
    const cropWidth = h / w
    return { left: (1 - cropWidth) / 2, top: 0, width: cropWidth, height: 1 }
  }
  const cropHeight = w / h
  return { left: 0, top: (1 - cropHeight) / 2, width: 1, height: cropHeight }
}

function clampAccountAvatarCrop(crop) {
  const width = Math.min(1, Math.max(0.01, Number(crop.width) || 1))
  const height = Math.min(1, Math.max(0.01, Number(crop.height) || 1))
  const left = Math.min(Math.max(0, Number(crop.left) || 0), Math.max(0, 1 - width))
  const top = Math.min(Math.max(0, Number(crop.top) || 0), Math.max(0, 1 - height))
  return { left, top, width, height }
}

function renderAccountAvatarCropModal() {
  const draft = state.accountAvatarDraft
  if (!draft) return
  const maxZoom = 4
  modalRoot.innerHTML = `<div class="cuoti-backdrop">
    <section class="cuoti-modal cuoti-avatar-crop-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-avatar-crop-title">
      <div class="cuoti-modal-viewer-head">
        <div><div class="cuoti-modal-kicker">个人资料</div><h2 id="cuoti-avatar-crop-title">裁切头像</h2></div>
        <button class="cuoti-close" type="button" data-avatar-crop-close aria-label="关闭">×</button>
      </div>
      <p class="cuoti-avatar-crop-lead">拖动图片调整位置，使用滑块缩放。GIF 动图会保留动画，裁切范围会按圆形头像显示。</p>
      <div class="cuoti-avatar-crop-body">
        <div class="cuoti-avatar-crop-stage" data-avatar-crop-stage>
          <img src="${esc(draft.dataUrl)}" alt="头像裁切预览" draggable="false"${accountAvatarCropStyle(draft.crop)}>
          <span class="cuoti-avatar-crop-mask" aria-hidden="true"></span>
        </div>
        <div class="cuoti-avatar-crop-side">
          <div class="cuoti-avatar-crop-preview"><div class="cuoti-avatar-crop-preview-circle"><img src="${esc(draft.dataUrl)}" alt="头像预览" draggable="false"${accountAvatarCropStyle(draft.crop)}></div><small>头像预览</small></div>
          <label class="cuoti-avatar-crop-zoom"><span>缩放</span><input type="range" data-avatar-crop-zoom min="1" max="${maxZoom}" step="0.01" value="${Number(draft.zoom || 1)}"></label>
        </div>
      </div>
      <div class="cuoti-avatar-crop-footer">
        <button class="cuoti-btn" type="button" data-avatar-crop-cancel>取消</button>
        <button class="cuoti-btn cuoti-primary" type="button" data-avatar-crop-confirm>使用这张头像</button>
      </div>
    </section>
  </div>`
}

function syncAccountAvatarCropStage() {
  const draft = state.accountAvatarDraft
  if (!draft) return
  const images = modalRoot.querySelectorAll('.cuoti-avatar-crop-stage img, .cuoti-avatar-crop-preview-circle img')
  for (const img of images) img.setAttribute('style', accountAvatarCropCss(draft.crop))
}

function closeAccountAvatarCropModal() {
  state.accountAvatarDraft = null
  state.accountAvatarCropDrag = null
  if (modalRoot.querySelector('.cuoti-avatar-crop-modal')) modalRoot.innerHTML = ''
}

function finishAccountAvatarCropSelection(dataUrl, crop) {
  if (!state.accountForm) state.accountForm = accountFormFromUser(state.account)
  state.accountForm.avatar = dataUrl
  state.accountForm.avatarCrop = crop || null
  state.accountNotice = { text: '头像已选择，点击「保存资料」后生效', error: false }
  state.accountAvatarDraft = null
  state.accountAvatarCropDrag = null
  modalRoot.innerHTML = ''
  render()
}

function confirmAccountAvatarCrop() {
  const draft = state.accountAvatarDraft
  if (!draft) return
  if (draft.isGif) {
    finishAccountAvatarCropSelection(draft.dataUrl, { ...draft.crop })
    return
  }
  const image = new Image()
  image.onload = () => {
    const crop = clampAccountAvatarCrop(draft.crop)
    const sourceWidth = Math.max(1, crop.width * draft.width)
    const sourceHeight = Math.max(1, crop.height * draft.height)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 512
    const context = canvas.getContext('2d')
    if (!context) {
      state.accountNotice = { text: '头像裁切失败，请重新选择', error: true }
      closeAccountAvatarCropModal()
      render()
      return
    }
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, crop.left * draft.width, crop.top * draft.height, sourceWidth, sourceHeight, 0, 0, 512, 512)
    finishAccountAvatarCropSelection(canvas.toDataURL('image/png'), null)
  }
  image.onerror = () => {
    state.accountNotice = { text: '头像裁切失败，请重新选择', error: true }
    closeAccountAvatarCropModal()
    render()
  }
  image.src = draft.dataUrl
}

function handleAccountAvatarFile(file) {
  if (!file) return
  const mime = accountAvatarMimeFromFile(file)
  if (!mime) {
    state.accountNotice = { text: '头像仅支持 PNG、JPG、WebP 或 GIF 图片', error: true }
    render()
    return
  }
  const limit = mime === 'image/gif' ? ACCOUNT_GIF_AVATAR_MAX_BYTES : ACCOUNT_AVATAR_MAX_BYTES
  if (Number(file.size || 0) > limit) {
    state.accountNotice = { text: mime === 'image/gif' ? 'GIF 头像不能超过 20MB' : '头像图片不能超过 4MB', error: true }
    render()
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const dataUrl = String(reader.result || '')
    const image = new Image()
    image.onload = () => {
      const width = image.naturalWidth || 1
      const height = image.naturalHeight || 1
      state.accountAvatarDraft = {
        fileName: file.name || '',
        isGif: mime === 'image/gif',
        dataUrl, width, height,
        zoom: 1,
        baseCrop: accountAvatarBaseCrop(width, height),
        crop: accountAvatarBaseCrop(width, height),
      }
      const input = document.getElementById('account-avatar-file')
      if (input) input.value = ''
      renderAccountAvatarCropModal()
    }
    image.onerror = () => {
      state.accountNotice = { text: '读取头像图片失败，请重新选择', error: true }
      render()
    }
    image.src = dataUrl
  }
  reader.onerror = () => {
    state.accountNotice = { text: '读取头像图片失败，请重新选择', error: true }
    render()
  }
  reader.readAsDataURL(file.type ? file : new Blob([file], { type: mime }))
}

async function submitAccountRequest(form) {
  if (state.accountRequestBusy) return
  const mode = state.accountSecurityModal
  const requestType = mode === 'delete' ? 'account_delete' : 'email_change'
  const latest = latestAccountRequest(requestType)
  const editingPending = !state.accountRequestRestarting && latest?.status === 'pending'
  const newEmail = form.querySelector('[data-account-request-new-email]')?.value.trim() || ''
  const reason = form.querySelector('[data-account-request-reason]')?.value.trim() || ''
  state.accountRequestForm = { newEmail, reason }
  state.accountRequestBusy = true
  state.accountRequestNotice = null
  renderAccountSecurityModal()
  try {
    const response = await fetch('/api/account/requests', {
      method: editingPending ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(editingPending
        ? { id: latest.id, reason, newEmail: requestType === 'email_change' ? newEmail : undefined }
        : { type: requestType, reason, newEmail: requestType === 'email_change' ? newEmail : undefined }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.accountRequestBusy = false
    closeAccountSecurityModal()
    await loadAccountRequests(true)
    state.accountNotice = { text: editingPending ? '申请信息已更新，等待管理员审核' : '申请已提交，等待管理员审核', error: false }
    render()
  } catch (error) {
    state.accountRequestBusy = false
    state.accountRequestNotice = { text: error.message || String(error), error: true }
    if (state.accountSecurityModal === mode) renderAccountSecurityModal()
  }
}

async function withdrawAccountRequestForUser(requestId) {
  if (!requestId || state.accountRequestBusy) return
  const mode = state.accountSecurityModal
  state.accountRequestBusy = true
  try {
    const response = await fetch('/api/account/requests/withdraw', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: requestId }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.accountRequestBusy = false
    closeAccountSecurityModal()
    await loadAccountRequests(true)
    state.accountNotice = { text: '申请已撤回', error: false }
    render()
  } catch (error) {
    state.accountRequestBusy = false
    state.accountRequestNotice = { text: error.message || String(error), error: true }
    if (state.accountSecurityModal === mode) renderAccountSecurityModal()
  }
}

function restartAccountRequest() {
  state.accountRequestRestarting = true
  state.accountRequestForm = { newEmail: '', reason: '' }
  state.accountRequestNotice = null
  state.accountRequestBusy = false
  renderAccountSecurityModal()
}

async function sendAccountPasswordCode() {
  if (state.accountPasswordEmailBusy) return
  const button = modalRoot.querySelector('[data-account-password-send-code]')
  const message = modalRoot.querySelector('[data-account-password-email-message]')
  state.accountPasswordEmailBusy = true
  state.accountPasswordEmailNotice = { text: '', error: false }
  if (button) { button.disabled = true; button.textContent = '发送中…' }
  if (message) { message.textContent = ''; message.dataset.error = 'false' }
  try {
    const response = await fetch('/api/account/password/email-code', { method: 'POST' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json().catch(() => ({}))
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.accountPasswordEmailNotice = { text: `验证码已发送到 ${body.data.target}，10 分钟内有效`, error: false }
  } catch (error) {
    state.accountPasswordEmailNotice = { text: error.message || String(error), error: true }
  } finally {
    state.accountPasswordEmailBusy = false
    if (state.accountSecurityModal === 'password') {
      const currentButton = modalRoot.querySelector('[data-account-password-send-code]')
      const currentMessage = modalRoot.querySelector('[data-account-password-email-message]')
      const configured = state.notification ? state.notification.emailConfigured : true
      const ready = configured && Boolean(state.account?.email && state.account?.emailVerifiedAt)
      if (currentButton) { currentButton.disabled = !ready; currentButton.textContent = '发送验证码' }
      if (currentMessage) {
        currentMessage.textContent = state.accountPasswordEmailNotice.text
        currentMessage.dataset.error = state.accountPasswordEmailNotice.error ? 'true' : 'false'
      }
    }
  }
}

async function changeAccountPassword(form) {
  if (state.accountPasswordBusy) return
  const message = form.querySelector('[data-account-password-message]')
  const button = form.querySelector('button[type="submit"]')
  const currentPassword = form.elements.currentPassword.value
  const newPassword = form.elements.newPassword.value
  const confirmPassword = form.elements.confirmPassword.value
  const emailCode = String(form.elements.emailCode?.value || '').trim()
  const showError = text => {
    message.textContent = text
    message.dataset.error = 'true'
  }
  message.textContent = ''
  message.dataset.error = 'false'
  if (!currentPassword) return showError('请输入当前密码')
  if (newPassword.length < 8) return showError('新密码至少需要 8 个字符')
  if (newPassword !== confirmPassword) return showError('两次输入的新密码不一致')
  if (newPassword === currentPassword) return showError('新密码不能和当前密码相同')
  if (!/^\d{6}$/.test(emailCode)) return showError('请输入 6 位邮箱验证码')
  state.accountPasswordBusy = true
  button.disabled = true
  button.textContent = '修改中…'
  try {
    const response = await fetch('/api/account/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword, emailCode }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    form.reset()
    message.textContent = '密码已修改，其他已登录的浏览器需要重新登录'
    message.dataset.error = 'false'
  } catch (error) {
    showError(error.message || String(error))
  } finally {
    state.accountPasswordBusy = false
    if (button.isConnected) {
      button.disabled = false
      button.textContent = '确认修改'
    }
  }
}

function refreshAccountAfterIdentityChange() {
  if (state.view === 'account') render()
  if (state.accountSecurityModal === 'email') renderAccountSecurityModal()
}

async function sendIdentityCode(channel) {
  if (!state.account || state.identityBusy[channel]) return
  const label = '邮箱'
  const value = String(state.identityInputs[channel] || '').trim()
  if (!value) {
    state.identityNotice[channel] = { text: `请先输入${label}`, error: true }
    refreshAccountAfterIdentityChange()
    return
  }
  state.identityBusy[channel] = 'send'
  state.identityNotice[channel] = { text: '', error: false }
  refreshAccountAfterIdentityChange()
  try {
    const response = await fetch('/api/account/identities/send-code', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: channel, value }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.identityCodes[channel] = ''
    state.identityNotice[channel] = {
      text: `验证码已发送到 ${body.data.target}，${body.data.expiresInMinutes} 分钟内有效`,
      error: false,
    }
  } catch (error) {
    state.identityNotice[channel] = { text: error.message || String(error), error: true }
  } finally {
    state.identityBusy[channel] = ''
    refreshAccountAfterIdentityChange()
  }
}

async function verifyIdentityCode(channel) {
  if (!state.account || state.identityBusy[channel]) return
  const label = '邮箱'
  const value = String(state.identityInputs[channel] || '').trim()
  const code = String(state.identityCodes[channel] || '').trim()
  if (!value) {
    state.identityNotice[channel] = { text: `请先输入要绑定的${label}`, error: true }
    refreshAccountAfterIdentityChange()
    return
  }
  if (!/^\d{6}$/.test(code)) {
    state.identityNotice[channel] = { text: '请输入 6 位验证码', error: true }
    refreshAccountAfterIdentityChange()
    return
  }
  state.identityBusy[channel] = 'verify'
  state.identityNotice[channel] = { text: '', error: false }
  refreshAccountAfterIdentityChange()
  try {
    const response = await fetch('/api/account/identities/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: channel, value, code }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    applyAccount(body.data)
    state.identityInputs[channel] = ''
    state.identityCodes[channel] = ''
    state.identityNotice[channel] = { text: `${label}绑定成功，现在可以用它登录`, error: false }
  } catch (error) {
    state.identityNotice[channel] = { text: error.message || String(error), error: true }
  } finally {
    state.identityBusy[channel] = ''
    refreshAccountAfterIdentityChange()
  }
}

async function reviewAccount(userId, action) {
  if (!isAdminRole(state.account?.role) || state.adminReviewing) return
  state.adminReviewing = `${userId}:${action}`
  state.adminUsersError = ''
  render()
  try {
    const response = await fetch('/api/admin/users/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: userId, action }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.accountNotice = { text: action === 'approve' ? '已批准该账号' : '已拒绝该注册申请', error: false }
    if (state.view === 'adminAccounts') {
      state.superUsers = null
      await loadSuperUsers(true)
    } else {
      state.adminUsers = null
      await loadAdminUsers(true)
    }
  } catch (error) {
    if (state.view === 'adminAccounts') state.superUsersError = error.message || String(error)
    else state.adminUsersError = error.message || String(error)
  } finally {
    state.adminReviewing = ''
    if (state.view === 'account') render()
  }
}

function extractCardSection(body, heading) {
  const text = String(body || '')
  const pattern = new RegExp(`##\\s*${heading}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`)
  return (text.match(pattern)?.[1] || '').trim()
}

function cardQuestionText(data) {
  return extractCardSection(data?.body, '原题') || String(data?.meta?.question || data?.body || '')
}

function cardAnswerText(data) {
  const body = String(data?.body || '')
  const answer = body.match(/\*\*我的答案：\*\*\s*([^\n]+)/)?.[1]?.trim() || ''
  return answer || String(data?.meta?.my_answer || '')
}

function cardCorrectAnswerText(data) {
  const body = String(data?.body || '')
  const answer = body.match(/\*\*正确答案：\*\*\s*([^\n]+)/)?.[1]?.trim() || ''
  return answer || String(data?.meta?.correct_answer || '')
}

function cardImagesForAi(data) {
  return (data?.images || []).map(image => {
    const url = String(image.url || image.path || '')
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url)) return null
    return { role: /答案|作答/.test(String(image.name || '')) ? 'student_answer' : 'question', url }
  }).filter(Boolean)
}

function buildAiCardBody(result) {
  const parts = []
  if (result?.cause_evidence) parts.push(`**错因证据：** ${result.cause_evidence}`)
  const steps = Array.isArray(result?.solution_steps) ? result.solution_steps.filter(step => step && (step.title || step.detail)) : []
  if (steps.length) parts.push(`### 解题步骤\n\n${steps.map((step, index) => `${index + 1}. **${step.title || ''}** ${step.detail || ''}`).join('\n')}`)
  const pitfalls = Array.isArray(result?.pitfalls) ? result.pitfalls.filter(Boolean) : []
  if (pitfalls.length) parts.push(`### 易错点\n\n${pitfalls.map(item => `- ${item}`).join('\n')}`)
  const summary = result?.summary
  if (summary && typeof summary === 'object') {
    const lines = [
      summary.signal ? `- 识别信号：${summary.signal}` : '',
      summary.method ? `- 通法：${summary.method}` : '',
      summary.check ? `- 检查点：${summary.check}` : '',
      summary.next ? `- 下次遇到：${summary.next}` : '',
    ].filter(Boolean)
    if (lines.length) parts.push(`### 总结\n\n${lines.join('\n')}`)
  } else if (typeof summary === 'string' && summary.trim()) {
    parts.push(`### 总结\n\n${summary.trim()}`)
  }
  return parts.join('\n\n')
}

function renderCardAiCompare() {
  const compare = state.cardAiCompare
  if (!compare) return
  const editing = Boolean(compare.editing)
  const rows = Object.entries(compare.fields).map(([field, value]) => `<div class="cuoti-compare-row" data-compare-row="${field}">
    <div class="cuoti-compare-label">${esc(value.label)}</div>
    <div class="cuoti-compare-side cuoti-compare-current"><span>当前</span><p>${esc(value.current || '—')}</p></div>
    <div class="cuoti-compare-side cuoti-compare-ai"><span>AI 建议</span><p>${esc(value.ai || '—')}</p></div>
    <div class="cuoti-compare-final"><span>最终采用 <small>可直接改</small></span><input data-compare-value="${field}" value="${esc(value.current || value.ai || '')}"><div class="cuoti-compare-actions"><button type="button" data-compare-use="ai" data-field="${field}">用 AI</button><button type="button" data-compare-use="original" data-field="${field}">用原值</button></div></div>
  </div>`).join('')
  const viewRows = Object.entries(compare.fields).map(([field, value]) => `<div class="cuoti-ai-preview-field" data-compare-view-row="${field}">
    <span>${esc(value.label)}</span>
    <div class="cuoti-ai-preview-value">AI 建议：${esc(value.ai || '—')}</div>
    <small>当前：${esc(value.current || '—')}</small>
  </div>`).join('')
  const viewBody = `<div class="cuoti-ai-preview-grid">${viewRows}</div>
    <section class="cuoti-compare-body cuoti-ai-preview-section"><h3>AI 解析补充</h3><div class="cuoti-md">${markdown(compare.body || '—')}</div></section>`
  const editBody = `<div class="cuoti-compare-table">${rows}</div>
    <section class="cuoti-compare-body"><h3>AI 解析补充</h3><p>改动不会覆盖原题卡；勾选追加后，会加在当前正文末尾。</p><textarea data-compare-body rows="10" spellcheck="false">${esc(compare.body || '')}</textarea><label class="cuoti-compare-append"><input type="checkbox" data-compare-append-body><span>把这段追加到题卡正文</span></label></section>`
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-ai-compare-modal"><form data-card-ai-compare-form>
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">${editing ? 'AI DIFF' : 'AI RESULT'}</div><div class="cuoti-modal-title">${editing ? 'AI 分析对比' : 'AI 分析结果'}</div><div class="cuoti-modal-sub">${editing ? '逐项选择要采用的内容，最终值可以再手动改；应用后才会写回题卡。' : '先查看模型返回的分析结果；需要修改时点“编辑”，不会立即覆盖原题卡。'}</div></div><button class="cuoti-close" type="button" data-close-ai-compare aria-label="关闭">×</button></div>
    ${editing ? editBody : viewBody}
    ${compare.error ? `<div class="cuoti-error">${esc(compare.error)}</div>` : ''}
    <div class="cuoti-student-create-actions">${editing
      ? '<button class="cuoti-btn" type="button" data-ai-compare-cancel-edit>取消编辑</button><button class="cuoti-btn cuoti-primary" type="submit">应用选中修改</button>'
      : '<button class="cuoti-btn" type="button" data-close-ai-compare>关闭</button><button class="cuoti-btn cuoti-primary" type="button" data-ai-compare-edit>编辑</button>'}</div>
  </form></div></div>`
}

function openCardAiCompare(result, data) {
  const meta = data.meta || {}
  state.cardAiCompare = {
    path: data.relPath || state.currentCard?.relPath || state.selected,
    data,
    result,
    bodyOriginal: String(data.body || ''),
    editing: false,
    fields: {
      topic: { label: '专题', current: meta.topic || '', ai: result.topic || '' },
      point: { label: '知识点', current: meta.point || '', ai: result.point || '' },
      cause: { label: '错因', current: meta.cause || '', ai: result.cause || '' },
      difficulty: { label: '难度', current: meta.difficulty || '', ai: result.difficulty || '' },
    },
    body: buildAiCardBody(result),
    error: '',
  }
  renderCardAiCompare()
}

async function applyCardAiCompare(form) {
  const compare = state.cardAiCompare
  if (!compare) return
  const payload = { path: compare.path }
  for (const field of Object.keys(compare.fields)) {
    payload[field] = String(form.querySelector(`[data-compare-value="${field}"]`)?.value || '').trim()
  }
  if (payload.tags !== undefined) payload.tags = normalizeTagList(payload.tags)
  if (form.querySelector('[data-compare-append-body]')?.checked) {
    const addition = String(form.querySelector('[data-compare-body]')?.value || '').trim()
    if (addition) payload.body = `${compare.bodyOriginal.trimEnd()}\n\n${addition}`
  }
  compare.error = ''
  const button = form.querySelector('button[type="submit"]')
  if (button) button.disabled = true
  try {
    const response = await fetch('/api/card', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    state.cardAiCompare = null
    modalRoot.innerHTML = ''
    await loadDashboard()
    await openCard(compare.path)
  } catch (error) {
    compare.error = error.message || String(error)
    if (button) button.disabled = false
    renderCardAiCompare()
  }
}

function aiStudentResultHtml(result) {
  if (!result) return ''
  const list = (items, ordered = false) => {
    if (!Array.isArray(items) || !items.length) return ''
    return ordered ? `<ol>${items.map(item => `<li>${esc(typeof item === 'object' ? JSON.stringify(item) : item)}</li>`).join('')}</ol>` : `<ul>${items.map(item => `<li>${esc(typeof item === 'object' ? JSON.stringify(item) : item)}</li>`).join('')}</ul>`
  }
  const evidence = Array.isArray(result.evidence)
    ? result.evidence.map(item => `<li>${esc(item.point || '')}${item.data ? `（${esc(item.data)}）` : ''}</li>`).join('')
    : ''
  return `<section class="cuoti-ai-result-card cuoti-student-ai-result"><div class="cuoti-ai-result-head"><div><span>AI 画像</span><h3>${esc(result.summary || '学生画像建议')}</h3></div><span class="cuoti-ai-confidence">置信度 ${esc(result.confidence || 'medium')}</span></div>
    ${evidence ? `<h4>证据</h4><ul>${evidence}</ul>` : ''}
    ${result.strengths?.length ? `<h4>有证据的强项</h4>${list(result.strengths)}` : ''}
    ${result.weaknesses?.length ? `<h4>需要关注</h4>${list(result.weaknesses)}` : ''}
    ${result.priority?.length ? `<h4>优先补什么</h4>${list(result.priority, true)}` : ''}
    ${result.next_actions?.length ? `<h4>下一步动作</h4>${list(result.next_actions)}` : ''}
    ${result.unclear?.length ? `<h4>不确定的点</h4>${list(result.unclear)}` : ''}
  </section>`
}

function studentProfileRecordId(item) {
  return String(item?._id || item?.id || '')
}

function studentProfileHistoryBox(name) {
  return state.studentProfileHistory?.[name] || { loading: false, loaded: false, error: '', items: [] }
}

function studentProfileSelectedRecord(name, items = studentProfileHistoryBox(name).items) {
  const list = Array.isArray(items) ? items : []
  const selected = String(state.studentProfileSelected?.[name] || '')
  if (selected === '__unsaved__') return null
  if (selected) {
    const hit = list.find(item => studentProfileRecordId(item) === selected)
    if (hit) return hit
  }
  return list[0] || null
}

function isStudentProfileActive(name) {
  return state.view === 'students' && state.studentTab === 'ai' && state.selectedStudent === name
}

function ensureStudentProfileAnalyses(name) {
  if (!name) return
  const box = state.studentProfileHistory?.[name]
  if (!box?.loaded && !box?.loading) loadStudentProfileAnalyses(name)
}

async function loadStudentProfileAnalyses(name, { force = false } = {}) {
  if (!name) return
  const existing = studentProfileHistoryBox(name)
  if (!force && (existing.loading || existing.loaded)) return
  state.studentProfileHistory = {
    ...(state.studentProfileHistory || {}),
    [name]: { ...existing, loading: true, error: '' },
  }
  if (isStudentProfileActive(name)) refreshStudentDetail()
  try {
    const response = await fetch(`/api/students/profile-analyses?student=${encodeURIComponent(name)}`, { cache: 'no-store' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    let items = Array.isArray(body.data) ? body.data.slice() : []
    const selected = String(state.studentProfileSelected?.[name] || '')
    if (selected && selected !== '__unsaved__' && !items.some(item => studentProfileRecordId(item) === selected)) {
      const local = (existing.items || []).find(item => studentProfileRecordId(item) === selected)
      if (local) items = [local, ...items]
    }
    items.sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [name]: { loading: false, loaded: true, error: '', items },
    }
  } catch (error) {
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [name]: { loading: false, loaded: true, error: error.message || String(error), items: existing.items || [] },
    }
  }
  if (isStudentProfileActive(name)) refreshStudentDetail()
}

async function saveStudentProfileAnalysis(student, result, model) {
  const response = await fetch('/api/students/profile-analyses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      student: student.name,
      grade: student.grade || '',
      result,
      model: model || '',
      snapshot: {
        count: Number(student.count) || 0,
        unanalyzed: Number(student.unanalyzed) || 0,
        reviewTotal: Number(student.reviewTotal) || 0,
      },
    }),
  })
  if (response.status === 401) { location.href = '/login'; throw new Error('登录已过期，请重新登录') }
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  return body.data
}

function selectStudentProfileAnalysis(name, id) {
  const record = studentProfileHistoryBox(name).items.find(item => studentProfileRecordId(item) === id)
  if (!record) return
  state.studentProfileSelected = { ...(state.studentProfileSelected || {}), [name]: id }
  state.studentAiResults = { ...(state.studentAiResults || {}), [name]: record.result || null }
  const errors = { ...(state.studentProfileSaveError || {}) }
  delete errors[name]
  state.studentProfileSaveError = errors
  if (isStudentProfileActive(name)) refreshStudentDetail()
  openStudentProfileViewer(name, id)
}

function requestDeleteStudentProfileAnalysis(name, id) {
  if (!name || !id || state.studentProfileDeletePending) return
  const box = studentProfileHistoryBox(name)
  const record = (Array.isArray(box.items) ? box.items : []).find(item => studentProfileRecordId(item) === id)
  const label = record ? reportSavedTime(record.createdAt) || '这份' : '这份'
  openConfirmDialog({
    title: '删除画像分析',
    message: `确定删除 ${label} 的画像分析吗？删除后无法恢复。`,
    confirmLabel: '删除分析',
    onConfirm: () => deleteStudentProfileAnalysis(name, id),
  })
}

async function deleteStudentProfileAnalysis(name, id) {
  if (!name || !id || state.studentProfileDeletePending) return
  const box = studentProfileHistoryBox(name)
  const itemsBefore = Array.isArray(box.items) ? box.items.slice() : []
  const selected = String(state.studentProfileSelected?.[name] || '')
  const displayedId = selected === '__unsaved__' ? '' : (selected || studentProfileRecordId(itemsBefore[0]))
  state.studentProfileDeletePending = id
  if (isStudentProfileActive(name)) refreshStudentDetail()
  try {
    const response = await fetch(`/api/students/profile-analyses?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const items = itemsBefore.filter(item => studentProfileRecordId(item) !== id)
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [name]: { loading: false, loaded: true, error: '', items },
    }
    if (displayedId === id) {
      const next = items[0] || null
      state.studentProfileSelected = { ...(state.studentProfileSelected || {}), [name]: next ? studentProfileRecordId(next) : '' }
      state.studentAiResults = { ...(state.studentAiResults || {}), [name]: next?.result || null }
    }
    const errors = { ...(state.studentProfileSaveError || {}) }
    delete errors[name]
    state.studentProfileSaveError = errors
  } catch (error) {
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [name]: { ...box, loading: false, error: error.message || String(error), items: itemsBefore },
    }
  } finally {
    state.studentProfileDeletePending = ''
    if (isStudentProfileActive(name)) refreshStudentDetail()
  }
}

function openStudentProfileViewer(name, recordId = '', options = {}) {
  if (!name) return
  const record = options.record || studentProfileHistoryBox(name).items.find(item => studentProfileRecordId(item) === recordId)
  if (!record) return
  state.studentProfileViewer = {
    name,
    recordId: recordId || studentProfileRecordId(record) || '',
    record,
    editing: false,
    saving: false,
    error: options.error || '',
  }
  renderStudentProfileViewerModal()
}

function closeStudentProfileViewer() {
  state.studentProfileViewer = null
  modalRoot.innerHTML = ''
}

function openStudentProfileViewerPreview(name) {
  const box = studentProfileHistoryBox(name)
  const items = Array.isArray(box.items) ? box.items : []
  const selected = studentProfileSelectedRecord(name, items)
  if (selected && state.studentProfileSelected?.[name] !== '__unsaved__') {
    openStudentProfileViewer(name, studentProfileRecordId(selected))
    return
  }
  const result = state.studentAiResults?.[name]
  if (!result) return
  const student = state.data?.students.find(item => item.name === name) || {}
  const now = new Date().toISOString()
  const fallback = {
    _id: '',
    student: name,
    grade: student.grade || '',
    title: studentProfileDefaultTitle(name, result.confidence),
    summary: String(result.summary || ''),
    confidence: String(result.confidence || ''),
    model: '',
    snapshot: { count: Number(student.count) || 0, unanalyzed: Number(student.unanalyzed) || 0, reviewTotal: Number(student.reviewTotal) || 0 },
    result,
    createdAt: now,
    updatedAt: now,
  }
  openStudentProfileViewer(name, '', { record: fallback, error: state.studentProfileSaveError?.[name] || '' })
}

function renderStudentProfileViewerModal() {
  const viewer = state.studentProfileViewer
  if (!viewer) return
  const record = viewer.record || {}
  const result = record.result || {}
  const editing = Boolean(viewer.editing)
  const time = reportSavedTime(record.createdAt) || (viewer.recordId ? '时间未知' : '尚未保存')
  const currentTitle = String(record.title || studentProfileDefaultTitle(viewer.name, result.confidence, record.createdAt) || '').trim()
  const lines = value => Array.isArray(value) ? value.join('\n') : String(value || '')
  const evidenceLines = (Array.isArray(result.evidence) ? result.evidence : []).map(item => {
    if (item && typeof item === 'object') return `${item.point || ''}${item.data ? `｜${item.data}` : ''}`
    return String(item || '')
  }).join('\n')
  const confidence = reportConfidenceKey(result.confidence)
  const header = `<header class="cuoti-modal-viewer-head">
    <div><div class="cuoti-modal-kicker">AI PROFILE</div><div class="cuoti-modal-title">学生画像分析</div><div class="cuoti-modal-sub">${esc(viewer.name)} · ${esc(time)}${record.model ? ` · ${esc(record.model)}` : ''}${viewer.recordId ? '' : ' · 未保存'}</div></div>
    <button class="cuoti-close" type="button" data-close-student-profile-viewer aria-label="关闭">×</button>
  </header>`
  const view = `<div class="cuoti-profile-viewer-body">${aiStudentResultHtml(result)}</div>
    <div class="cuoti-profile-viewer-toolbar"><button class="cuoti-btn" type="button" data-close-student-profile-viewer>关闭</button><button class="cuoti-btn cuoti-primary" type="button" data-student-profile-viewer-edit>编辑</button></div>`
  const edit = `<form class="cuoti-profile-viewer-form" data-student-profile-viewer-form>
    <div class="cuoti-profile-viewer-edit">
      <label class="cuoti-report-edit-field"><span>分析名称</span><input name="profileTitle" value="${esc(currentTitle)}" maxlength="120" autocomplete="off" placeholder="输入分析名称"></label>
      <label class="cuoti-report-edit-field"><span>画像摘要</span><textarea name="profileSummary" rows="4">${esc(result.summary || '')}</textarea></label>
      <div class="cuoti-profile-viewer-edit-grid">
        <label class="cuoti-report-edit-field"><span>置信度</span><select name="profileConfidence">${[['high', '高'], ['medium', '中'], ['low', '低']].map(([value, label]) => `<option value="${value}"${value === confidence ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      </div>
      <label class="cuoti-report-edit-field"><span>证据（每行一条：要点｜数据）</span><textarea name="profileEvidence" rows="5">${esc(evidenceLines)}</textarea></label>
      <label class="cuoti-report-edit-field"><span>有证据的强项（每行一条）</span><textarea name="profileStrengths" rows="4">${esc(lines(result.strengths))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>需要关注（每行一条）</span><textarea name="profileWeaknesses" rows="4">${esc(lines(result.weaknesses))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>优先补什么（每行一条）</span><textarea name="profilePriority" rows="4">${esc(lines(result.priority))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>下一步动作（每行一条）</span><textarea name="profileNextActions" rows="4">${esc(lines(result.next_actions))}</textarea></label>
      <label class="cuoti-report-edit-field"><span>不确定的点（每行一条）</span><textarea name="profileUnclear" rows="4">${esc(lines(result.unclear))}</textarea></label>
    </div>
    <div class="cuoti-profile-viewer-toolbar"><button class="cuoti-btn" type="button" data-student-profile-viewer-cancel-edit>取消编辑</button><button class="cuoti-btn cuoti-primary" type="submit"${viewer.saving ? ' disabled' : ''}>${viewer.saving ? '保存中…' : '保存修改'}</button></div>
  </form>`
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><section class="cuoti-modal cuoti-profile-viewer-modal" role="dialog" aria-modal="true" aria-label="查看学生画像分析">
    ${header}
    ${viewer.error ? `<div class="cuoti-error">${esc(viewer.error)}</div>` : ''}
    ${editing ? edit : view}
  </section></div>`
}

async function saveStudentProfileViewerEdit(form) {
  const viewer = state.studentProfileViewer
  if (!viewer || viewer.saving) return
  const text = name => String(form.querySelector(`[name="${name}"]`)?.value ?? '').trim()
  const submittedTitle = Array.from(text('profileTitle')).slice(0, 120).join('').trim()
  if (!submittedTitle) {
    viewer.error = '分析名称不能为空'
    renderStudentProfileViewerModal()
    return
  }
  const currentTitle = String(viewer.record.title || studentProfileDefaultTitle(viewer.name, viewer.record.result?.confidence, viewer.record.createdAt) || '').trim()
  const titleChanged = submittedTitle !== currentTitle
  const list = name => text(name).split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  const evidence = list('profileEvidence').map(line => {
    const match = line.match(/^([\s\S]*?)[｜|]([\s\S]*)$/)
    return match ? { point: match[1].trim(), data: match[2].trim() } : { point: line, data: '' }
  }).filter(item => item.point || item.data)
  const result = {
    ...(viewer.record.result || {}),
    summary: text('profileSummary'),
    confidence: form.querySelector('[name="profileConfidence"]')?.value || 'medium',
    evidence,
    strengths: list('profileStrengths'),
    weaknesses: list('profileWeaknesses'),
    priority: list('profilePriority'),
    next_actions: list('profileNextActions'),
    unclear: list('profileUnclear'),
  }
  viewer.saving = true
  viewer.error = ''
  renderStudentProfileViewerModal()
  try {
    const response = await fetch('/api/students/profile-analyses', {
      method: viewer.recordId ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: viewer.recordId || undefined,
        student: viewer.name,
        grade: viewer.record.grade || '',
        model: viewer.record.model || '',
        snapshot: viewer.record.snapshot || {},
        result,
        ...(titleChanged ? { title: submittedTitle } : {}),
      }),
    })
    if (response.status === 401) { location.href = '/login'; return }
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const saved = body.data
    const savedId = studentProfileRecordId(saved)
    const name = viewer.name
    const box = studentProfileHistoryBox(name)
    const items = [saved, ...(box.items || []).filter(item => studentProfileRecordId(item) !== savedId)]
      .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [name]: { loading: false, loaded: true, error: '', items },
    }
    state.studentProfileSelected = { ...(state.studentProfileSelected || {}), [name]: savedId }
    state.studentAiResults = { ...(state.studentAiResults || {}), [name]: saved.result || null }
    const errors = { ...(state.studentProfileSaveError || {}) }
    delete errors[name]
    state.studentProfileSaveError = errors
    viewer.record = saved
    viewer.recordId = savedId
    viewer.editing = false
    viewer.saving = false
    viewer.error = ''
    if (isStudentProfileActive(name)) refreshStudentDetail()
    renderStudentProfileViewerModal()
  } catch (error) {
    viewer.saving = false
    viewer.error = error.message || String(error)
    renderStudentProfileViewerModal()
  }
}

function studentProfileHistorySearchText(record) {
  const result = record?.result || {}
  const parts = [
    record?.title, record?.summary, record?.model, record?.confidence, result.summary, result.confidence,
    ...(Array.isArray(result.strengths) ? result.strengths : []),
    ...(Array.isArray(result.weaknesses) ? result.weaknesses : []),
    ...(Array.isArray(result.priority) ? result.priority : []),
    ...(Array.isArray(result.next_actions) ? result.next_actions : []),
    ...(Array.isArray(result.unclear) ? result.unclear : []),
    ...(Array.isArray(result.evidence) ? result.evidence.map(item => `${item?.point || ''} ${item?.data || ''}`) : []),
  ]
  return parts.filter(Boolean).join(' ').toLowerCase()
}

function studentProfileSortState() {
  const raw = state.studentProfileSort && typeof state.studentProfileSort === 'object'
    ? state.studentProfileSort
    : { time: 'desc', confidence: '', order: ['time'] }
  const stateValue = {
    time: ['asc', 'desc'].includes(raw.time) ? raw.time : '',
    confidence: ['asc', 'desc'].includes(raw.confidence) ? raw.confidence : '',
    order: Array.isArray(raw.order) ? raw.order.filter(key => key === 'time' || key === 'confidence') : [],
  }
  for (const key of ['time', 'confidence']) {
    if (stateValue[key] && !stateValue.order.includes(key)) stateValue.order.push(key)
  }
  stateValue.order = stateValue.order.filter(key => Boolean(stateValue[key]))
  return stateValue
}

function studentProfileConfidenceScore(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (raw === 'high' || raw === '高') return 3
  if (raw === 'medium' || raw === '中') return 2
  if (raw === 'low' || raw === '低') return 1
  return 0
}

function studentProfileSortLabel(key, direction) {
  if (key === 'confidence') {
    return direction === 'asc' ? '置信度（低→高）' : '置信度（高→低）'
  }
  return direction === 'asc' ? '时间（旧→新）' : '时间（新→旧）'
}

function studentProfileSortNote() {
  const sort = studentProfileSortState()
  if (sort.order.length < 2) return ''
  return `同时启用：先按${studentProfileSortLabel(sort.order[0], sort[sort.order[0]])}，再按${studentProfileSortLabel(sort.order[1], sort[sort.order[1]])}`
}

function studentProfileHistoryFilteredItems(items) {
  const query = String(state.studentProfileSearch || '').trim().toLowerCase()
  const matched = (Array.isArray(items) ? items : []).filter(item => !query || studentProfileHistorySearchText(item).includes(query))
  const sort = studentProfileSortState()
  if (!sort.order.length) return matched
  return matched.sort((left, right) => {
    for (const key of sort.order) {
      const factor = sort[key] === 'asc' ? 1 : -1
      let diff = 0
      if (key === 'confidence') {
        const leftConfidence = left.result?.confidence || left.confidence || ''
        const rightConfidence = right.result?.confidence || right.confidence || ''
        diff = studentProfileConfidenceScore(leftConfidence) - studentProfileConfidenceScore(rightConfidence)
      } else {
        diff = String(left.createdAt || '').localeCompare(String(right.createdAt || ''))
      }
      if (diff) return diff * factor
    }
    return 0
  })
}

function updateStudentProfileSort(kind, value) {
  if (kind !== 'time' && kind !== 'confidence') return
  const sort = studentProfileSortState()
  const nextValue = ['asc', 'desc'].includes(value) ? value : ''
  sort[kind] = nextValue
  if (nextValue) {
    if (!sort.order.includes(kind)) sort.order.push(kind)
  } else {
    sort.order = sort.order.filter(key => key !== kind)
  }
  state.studentProfileSort = sort
}

function studentProfileHistoryCountText(items, visibleItems) {
  const total = Array.isArray(items) ? items.length : 0
  const query = String(state.studentProfileSearch || '').trim()
  if (!total) return '每次分析自动保存，可保留多份'
  if (query) return `找到 ${visibleItems.length} / 共 ${total} 份`
  return `共 ${total} 份 · 点击查看完整内容`
}

function studentProfileHistoryBodyHtml(student, box, items, selectedRecord) {
  const name = student.name
  const selectedId = studentProfileRecordId(selectedRecord)
  const saveError = state.studentProfileSaveError?.[name] || ''
  const initialLoading = !box?.loading && !box?.loaded && !box?.error
  const loading = Boolean(box?.loading) || initialLoading
  const query = String(state.studentProfileSearch || '').trim()
  const visibleItems = studentProfileHistoryFilteredItems(items)
  if (!visibleItems.length) {
    if (items.length && query) return `<div class="cuoti-profile-history-empty">没有匹配“${esc(query)}”的 AI 分析，换个关键词试试。</div>`
    if (!items.length && loading) return '<div class="cuoti-profile-history-empty">正在读取历史分析…</div>'
    if (!items.length && !box?.error && !saveError) return '<div class="cuoti-profile-history-empty">还没有保存的 AI 分析。点上方“AI 分析”，结果会自动保存到这里。</div>'
    return ''
  }
  return `<div class="cuoti-profile-history-list">${visibleItems.map(item => {
    const id = studentProfileRecordId(item)
    const result = item.result || {}
    const confidence = result.confidence || item.confidence || ''
    const snapshot = item.snapshot || {}
    const title = item.title || studentProfileDefaultTitle(name, confidence, item.createdAt) || item.summary || 'AI 画像分析'
    const meta = [
      confidence ? `置信度 ${reportConfidenceLabel(confidence)}` : '',
      snapshot.count ? `${fmt(snapshot.count)} 道错题` : '',
      item.model ? item.model : '',
    ].filter(Boolean).join(' · ')
    return `<div class="cuoti-profile-history-row" data-active="${id === selectedId ? 'true' : 'false'}">
      <button type="button" class="cuoti-profile-history-select" data-student-profile-select="${esc(id)}" data-student-profile-name="${esc(name)}" aria-pressed="${id === selectedId ? 'true' : 'false'}">
        <span class="cuoti-profile-history-time">${esc(reportSavedTime(item.createdAt) || '时间未知')}</span>
        <span class="cuoti-profile-history-title">${esc(title)}</span>
        <span class="cuoti-profile-history-meta">${esc(meta || 'AI 画像分析')}</span>
      </button>
      <button type="button" class="cuoti-profile-history-delete" data-student-profile-delete="${esc(id)}" data-student-profile-name="${esc(name)}" ${state.studentProfileDeletePending === id ? 'disabled' : ''}>${state.studentProfileDeletePending === id ? '删除中…' : '删除'}</button>
    </div>`
  }).join('')}</div>`
}

function refreshStudentProfileHistoryResults() {
  const name = state.selectedStudent
  if (!name) return
  const student = state.data?.students.find(item => item.name === name)
  const body = document.getElementById('student-profile-history-body')
  if (!student || !body) return
  const box = studentProfileHistoryBox(name)
  const items = Array.isArray(box.items) ? box.items : []
  const selected = studentProfileSelectedRecord(name, items)
  body.innerHTML = studentProfileHistoryBodyHtml(student, box, items, selected)
  const count = document.querySelector('[data-student-profile-history-count]')
  if (count) count.textContent = studentProfileHistoryCountText(items, studentProfileHistoryFilteredItems(items))
  const note = document.querySelector('[data-student-profile-sort-note]')
  if (note) note.textContent = studentProfileSortNote()
}

function studentProfileHistoryHtml(student, box, items, selectedRecord) {
  const name = student.name
  const saveError = state.studentProfileSaveError?.[name] || ''
  const visibleItems = studentProfileHistoryFilteredItems(items)
  const sort = studentProfileSortState()
  return `<section class="cuoti-profile-history">
    <div class="cuoti-profile-history-head">
      <div><b>历史 AI 分析</b><span data-student-profile-history-count>${esc(studentProfileHistoryCountText(items, visibleItems))}</span></div>
      <button class="cuoti-btn cuoti-primary cuoti-ai-profile-btn" type="button" data-ai-student-profile="${esc(name)}">AI 分析</button>
    </div>
    ${items.length ? `<div class="cuoti-profile-history-tools">
      <input type="search" data-student-profile-search value="${esc(state.studentProfileSearch || '')}" placeholder="搜索名称、摘要或内容" aria-label="搜索历史 AI 分析">
      <select data-student-profile-sort="time" aria-label="按时间排序">
        <option value=""${!sort.time ? ' selected' : ''}>时间：不排序</option>
        <option value="desc"${sort.time === 'desc' ? ' selected' : ''}>时间：新→旧</option>
        <option value="asc"${sort.time === 'asc' ? ' selected' : ''}>时间：旧→新</option>
      </select>
      <select data-student-profile-sort="confidence" aria-label="按置信度排序">
        <option value=""${!sort.confidence ? ' selected' : ''}>置信度：不排序</option>
        <option value="desc"${sort.confidence === 'desc' ? ' selected' : ''}>置信度：高→低</option>
        <option value="asc"${sort.confidence === 'asc' ? ' selected' : ''}>置信度：低→高</option>
      </select>
    </div>` : ''}
    <div class="cuoti-profile-sort-note" data-student-profile-sort-note>${esc(studentProfileSortNote())}</div>
    ${box?.error ? `<div class="cuoti-error cuoti-profile-history-error">读取历史分析失败：${esc(box.error)} <button class="cuoti-btn" type="button" data-student-profile-retry="${esc(name)}">重试</button></div>` : ''}
    ${saveError ? `<div class="cuoti-error cuoti-profile-history-error">${esc(saveError)}</div>` : ''}
    <div id="student-profile-history-body">${studentProfileHistoryBodyHtml(student, box, items, selectedRecord)}</div>
  </section>`
}

async function runCardAi(run) {
  const data = state.currentCard
  if (!data) throw new Error('没有打开题卡')
  const meta = data.meta || {}
  const response = await fetch('/api/analysis', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      scenario: 'single_question',
      student: meta.student || '',
      grade: meta.grade || '',
      question: cardQuestionText(data),
      answer: cardAnswerText(data),
      correctAnswer: cardCorrectAnswerText(data),
      images: cardImagesForAi(data),
      data: { meta, body: data.body || '' },
      promptOverride: run.prompt,
      configId: run.configId || '',
      standardId: run.standardId || '',
    }),
  })
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  closeAiRunModal(false)
  openCardAiCompare(body.data, data)
}

async function runStudentProfileAi(run) {
  const student = state.data?.students.find(item => item.name === run.context.studentName)
  if (!student) throw new Error('找不到这个学生')
  const cards = student.cards || []
  const response = await fetch('/api/analysis', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      scenario: 'student_profile',
      student: student.name,
      grade: student.grade || '',
      data: {
        student: student.name,
        grade: student.grade || '',
        count: student.count,
        unanalyzed: student.unanalyzed,
        reviewTotal: student.reviewTotal,
        topics: student.topics,
        cards: cards.map(card => ({
          date: card.date, grade: card.grade, topic: card.topic, point: card.point,
          cause: card.cause, difficulty: card.difficulty, status: card.status,
          reviewCount: card.reviewCount, tags: card.tags || [],
        })),
      },
      images: [],
      promptOverride: run.prompt,
      configId: run.configId || '',
      standardId: run.standardId || '',
    }),
  })
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  const result = body.data
  state.studentAiResults = { ...(state.studentAiResults || {}), [student.name]: result }
  try {
    const record = await saveStudentProfileAnalysis(student, result, body.model)
    const recordId = studentProfileRecordId(record)
    const latestBox = studentProfileHistoryBox(student.name)
    const items = [record, ...(latestBox.items || []).filter(item => studentProfileRecordId(item) !== recordId)]
      .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    state.studentProfileHistory = {
      ...(state.studentProfileHistory || {}),
      [student.name]: { ...latestBox, loading: Boolean(latestBox.loading), loaded: Boolean(latestBox.loaded), error: '', items },
    }
    state.studentProfileSelected = { ...(state.studentProfileSelected || {}), [student.name]: recordId }
    const errors = { ...(state.studentProfileSaveError || {}) }
    delete errors[student.name]
    state.studentProfileSaveError = errors
    if (!latestBox.loaded) ensureStudentProfileAnalyses(student.name)
    state.aiRun = null
    if (isStudentProfileActive(student.name)) refreshStudentDetail()
    openStudentProfileViewer(student.name, recordId)
  } catch (error) {
    state.studentProfileSelected = { ...(state.studentProfileSelected || {}), [student.name]: '__unsaved__' }
    state.studentProfileSaveError = {
      ...(state.studentProfileSaveError || {}),
      [student.name]: `本次画像分析已生成，但保存到历史失败：${error.message || String(error)}`,
    }
    const snapshot = {
      count: Number(student.count) || 0,
      unanalyzed: Number(student.unanalyzed) || 0,
      reviewTotal: Number(student.reviewTotal) || 0,
    }
    const now = new Date().toISOString()
    const fallback = {
      _id: '',
      student: student.name,
      grade: student.grade || '',
      title: studentProfileDefaultTitle(student.name, result.confidence),
      summary: String(result.summary || ''),
      confidence: String(result.confidence || ''),
      model: body.model || '',
      snapshot,
      result,
      createdAt: now,
      updatedAt: now,
    }
    state.aiRun = null
    if (isStudentProfileActive(student.name)) refreshStudentDetail()
    openStudentProfileViewer(student.name, '', { record: fallback, error: `本次画像分析已生成，但保存到历史失败：${error.message || String(error)}` })
  }
}

async function runReportAi(run) {
  const context = run.context || {}
  const response = await fetch('/api/analysis', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      scenario: 'report',
      student: context.studentName || '',
      grade: context.grade || '',
      start: context.start || '',
      end: context.end || '',
      data: {
        student: context.studentName || '',
        grade: context.grade || '',
        period: { start: context.start || '', end: context.end || '' },
        cards: (context.cards || []).map(card => ({
          date: card.date, grade: card.grade, topic: card.topic, point: card.point,
          cause: card.cause, difficulty: card.difficulty, status: card.status,
          reviewCount: card.reviewCount, tags: card.tags || [],
        })),
        totals: {
          cards: (context.cards || []).length,
          reviewed: (context.cards || []).filter(card => (card.reviewCount || 0) > 0).length,
        },
      },
      images: [],
      promptOverride: run.prompt,
      configId: run.configId || '',
      standardId: run.standardId || '',
    }),
  })
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  state.reportResult = {
    result: body.data,
    count: (context.cards || []).length,
    start: context.start || '',
    end: context.end || '',
    studentName: context.studentName || '',
    range: state.reportRange,
    cardIds: (context.cards || []).map(card => card.relPath).filter(Boolean),
    savedReportId: '',
    savedAt: '',
    dirty: false,
  }
  state.reportMessage = ''
  state.reportError = ''
  state.aiRun = null
  state.reportViewerOpen = false
}

async function runSimilarAi(run) {
  const context = run.context || {}
  const path = context.cardPath || ''
  if (!path) throw new Error('找不到原错题')
  const response = await fetch('/api/similar/find', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path,
      configId: run.configId || '',
      standardId: run.standardId || '',
      promptOverride: run.prompt || '',
      count: context.count || 3,
    }),
  })
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  const items = Array.isArray(body.data?.items) ? body.data.items : []
  if (!items.length) throw new Error('模型没有返回可写入题库的同类型题，请检查提示词后重试')
  state.aiRun = null
  state.similarPreview = {
    sourcePath: context.cardPath || body.data?.source?.relPath || '',
    source: body.data?.source || {},
    model: body.data?.model || '',
    items,
    selected: items.map((_, index) => index),
    editing: false,
    saving: false,
    error: '',
  }
  renderSimilarPreviewModal()
}

function renderSimilarPreviewModal() {
  const preview = state.similarPreview
  if (!preview) return
  const source = preview.source || {}
  const sourceLabel = [source.student, source.topic, source.date].filter(Boolean).join(' · ')
  const editing = Boolean(preview.editing)
  const selected = new Set(Array.isArray(preview.selected) ? preview.selected : preview.items.map((_, index) => index))
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-similar-preview-modal">
    <header class="cuoti-similar-preview-head">
      <div><div class="cuoti-modal-kicker">SIMILAR QUESTIONS</div><div class="cuoti-modal-title">AI 找到的同类型题</div><div class="cuoti-modal-sub">${esc(sourceLabel || '来自当前错题')} · 共 ${preview.items.length} 道 · ${editing ? '修改会保留在本次预览中，写入题库后生效' : '先查看结果；需要修改时点“编辑”，勾选后写入题库'}</div></div>
      <button class="cuoti-close" type="button" data-close-similar-preview aria-label="关闭">×</button>
    </header>
    <div class="cuoti-similar-preview-scroll">
      <div class="cuoti-similar-preview-hint"><b>${editing ? '正在编辑 AI 结果' : '写入前可以先看一眼'}</b><span>${editing ? '可以修改题目、答案、解析、相似点和来源；点“完成编辑”回到预览，再写入题库。' : '结果会保存为题库里的“同类型题”，并自动关联当前错题；取消勾选的不写入。'}</span></div>
      ${preview.items.map((item, index) => {
        const qImages = (item.images || []).filter(image => image.role !== 'solution')
        const sImages = (item.images || []).filter(image => image.role === 'solution')
        const checkbox = `<input type="checkbox" id="similar-pick-${index}" data-similar-preview-item value="${index}"${selected.has(index) ? ' checked' : ''}${editing ? ' disabled' : ''}>`
        const images = `${mediaHtml(qImages, '题目图片')}${mediaHtml(sImages, '解答图片')}`
        const body = editing
          ? `<div class="cuoti-similar-preview-body cuoti-similar-edit-body">
              <div class="cuoti-similar-preview-top"><span class="cuoti-similar-preview-no">同类型题 ${index + 1}</span></div>
              <div class="cuoti-similar-edit-grid">
                <label class="cuoti-similar-edit-field"><span>专题</span><input data-similar-edit-field="topic" data-similar-preview-index="${index}" value="${esc(item.topic || '')}" placeholder="专题"></label>
                <label class="cuoti-similar-edit-field"><span>知识点</span><input data-similar-edit-field="point" data-similar-preview-index="${index}" value="${esc(item.point || '')}" placeholder="知识点"></label>
                <label class="cuoti-similar-edit-field"><span>错因</span><input data-similar-edit-field="cause" data-similar-preview-index="${index}" value="${esc(item.cause || '')}" placeholder="错因"></label>
                <label class="cuoti-similar-edit-field"><span>难度</span><select data-similar-edit-field="difficulty" data-similar-preview-index="${index}">${['易', '中', '难'].map(value => `<option value="${value}"${(item.difficulty || '中') === value ? ' selected' : ''}>${value}</option>`).join('')}</select></label>
              </div>
              <label class="cuoti-similar-edit-field"><span>题目</span><textarea data-similar-edit-field="question" data-similar-preview-index="${index}" rows="5" spellcheck="false">${esc(item.question || '')}</textarea></label>
              <label class="cuoti-similar-edit-field"><span>答案</span><textarea data-similar-edit-field="answer" data-similar-preview-index="${index}" rows="3" spellcheck="false">${esc(item.answer || '')}</textarea></label>
              <label class="cuoti-similar-edit-field"><span>解答 / 解析</span><textarea data-similar-edit-field="analysis" data-similar-preview-index="${index}" rows="7" spellcheck="false">${esc(item.analysis || '')}</textarea></label>
              <label class="cuoti-similar-edit-field"><span>相似点</span><textarea data-similar-edit-field="similarity" data-similar-preview-index="${index}" rows="2" spellcheck="false">${esc(item.similarity || '')}</textarea></label>
              <label class="cuoti-similar-edit-field"><span>来源</span><input data-similar-edit-field="source" data-similar-preview-index="${index}" value="${esc(item.source || '')}" placeholder="来源"></label>
              ${images}
            </div>`
          : `<label for="similar-pick-${index}" class="cuoti-similar-preview-body">
            <div class="cuoti-similar-preview-top"><span class="cuoti-similar-preview-no">同类型题 ${index + 1}</span><span class="cuoti-pill" data-kind="${difficultyKind(item.difficulty)}">${esc(item.difficulty || '难度未定')}</span></div>
            <div class="cuoti-similar-preview-meta">${esc(item.topic || '未分类')}${item.point ? ` · ${esc(item.point)}` : ''}${item.cause ? ` · ${esc(item.cause)}` : ''}</div>
            <div class="cuoti-similar-preview-block"><div class="cuoti-similar-preview-label">题目</div><div class="cuoti-md">${markdown(item.question || '（见题目图片）')}</div>${mediaHtml(qImages, '题目图片')}</div>
            ${item.analysis ? `<div class="cuoti-similar-preview-block"><div class="cuoti-similar-preview-label">解答 / 解析</div><div class="cuoti-md">${markdown(item.analysis)}</div></div>` : ''}
            ${item.answer ? `<div class="cuoti-similar-preview-block"><div class="cuoti-similar-preview-label">答案</div><div class="cuoti-md">${markdown(item.answer)}</div></div>` : ''}
            ${mediaHtml(sImages, '解答图片')}
            ${item.similarity ? `<div class="cuoti-similar-preview-similarity"><b>相似点</b><span>${esc(item.similarity)}</span></div>` : ''}
            ${item.source ? `<div class="cuoti-similar-preview-source">来源：${esc(item.source)}</div>` : ''}
          </label>`
        return `<article class="cuoti-similar-preview-item${editing ? ' is-editing' : ''}">${checkbox}${body}</article>`
      }).join('')}
      ${preview.error ? `<div class="cuoti-error">${esc(preview.error)}</div>` : ''}
    </div>
    <footer class="cuoti-similar-preview-actions">
      <span class="cuoti-similar-preview-count">已选 <b data-similar-selected-count>${selected.size}</b> / ${preview.items.length} 道</span>
      <div><button class="cuoti-btn" type="button" data-close-similar-preview>取消</button><button class="cuoti-btn" type="button" data-similar-edit-toggle${preview.saving ? ' disabled' : ''}>${editing ? '完成编辑' : '编辑'}</button><button class="cuoti-btn cuoti-primary" type="button" data-similar-save${preview.saving ? ' disabled' : ''}>${preview.saving ? '写入中…' : '写入题库'}</button></div>
    </footer>
  </div></div>`
}

function closeSimilarPreview() {
  const sourcePath = state.similarPreview?.sourcePath || ''
  state.similarPreview = null
  modalRoot.innerHTML = ''
  if (sourcePath) openCard(sourcePath)
}

async function saveSimilarPreview() {
  const preview = state.similarPreview
  if (!preview || preview.saving) return
  const indexes = (Array.isArray(preview.selected) ? preview.selected : []).filter(Number.isInteger).slice().sort((a, b) => a - b)
  if (!indexes.length) {
    preview.error = '至少勾选一道同类型题再写入题库'
    renderSimilarPreviewModal()
    return
  }
  preview.saving = true
  preview.error = ''
  renderSimilarPreviewModal()
  try {
    const items = indexes.map(index => preview.items[index])
    const response = await fetch('/api/similar/save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items, sourcePath: preview.sourcePath || '' }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const sourcePath = preview.sourcePath || ''
    state.similarPreview = null
    modalRoot.innerHTML = ''
    await loadDashboard()
    const firstSaved = body.data?.items?.[0]?.relPath || ''
    if (sourcePath) await openCard(sourcePath)
    else if (firstSaved) await openCard(firstSaved)
  } catch (error) {
    preview.saving = false
    preview.error = error.message || String(error)
    renderSimilarPreviewModal()
  }
}

async function runSimilarAnalysisAi(run) {
  const path = run.context?.cardPath || ''
  if (!path) throw new Error('找不到这道同类型题')
  const response = await fetch('/api/similar/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path,
      configId: run.configId || '',
      standardId: run.standardId || '',
      promptOverride: run.prompt || '',
    }),
  })
  const body = await response.json()
  if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
  const analysis = body.data?.analysis
  if (!analysis || (!analysis.answer && !analysis.analysis)) throw new Error('模型没有返回可用的题目分析')
  state.aiRun = null
  state.similarAnalysisPreview = {
    sourcePath: path,
    source: body.data?.source || {},
    model: body.data?.model || '',
    analysis,
    editing: false,
    saving: false,
    error: '',
  }
  renderSimilarAnalysisPreviewModal()
}

function renderSimilarAnalysisPreviewModal() {
  const preview = state.similarAnalysisPreview
  if (!preview) return
  const analysis = preview.analysis || {}
  const source = preview.source || {}
  const sourceLabel = [source.topic, source.date].filter(Boolean).join(' · ')
  const editing = Boolean(preview.editing)
  const lines = value => Array.isArray(value) ? value.join('\n') : String(value || '')
  const sheet = editing
    ? `<div class="cuoti-similar-analysis-edit">
        <label class="cuoti-similar-edit-field"><span>题目</span><textarea data-similar-analysis-field="question" rows="4" spellcheck="false">${esc(analysis.question || '')}</textarea></label>
        <label class="cuoti-similar-edit-field"><span>解题思路与步骤</span><textarea data-similar-analysis-field="analysis" rows="10" spellcheck="false">${esc(analysis.analysis || '')}</textarea></label>
        <label class="cuoti-similar-edit-field"><span>最终答案</span><textarea data-similar-analysis-field="answer" rows="3" spellcheck="false">${esc(analysis.answer || '')}</textarea></label>
        <label class="cuoti-similar-edit-field"><span>看不清或无法判断（每行一条）</span><textarea data-similar-analysis-field="unclear" rows="3" spellcheck="false">${esc(lines(analysis.unclear))}</textarea></label>
      </div>`
    : `<article class="cuoti-similar-analysis-sheet">
        ${analysis.question ? `<section class="cuoti-similar-analysis-block"><div class="cuoti-similar-preview-label">题目</div><div class="cuoti-md">${markdown(analysis.question)}</div></section>` : ''}
        ${analysis.analysis ? `<section class="cuoti-similar-analysis-block"><div class="cuoti-similar-preview-label">解题思路与步骤</div><div class="cuoti-md">${markdown(analysis.analysis)}</div></section>` : ''}
        ${analysis.answer ? `<section class="cuoti-similar-analysis-block cuoti-similar-analysis-answer"><div class="cuoti-similar-preview-label">最终答案</div><div class="cuoti-md">${markdown(analysis.answer)}</div></section>` : ''}
        ${(analysis.unclear || []).length ? `<section class="cuoti-similar-analysis-block cuoti-similar-analysis-unclear"><div class="cuoti-similar-preview-label">看不清或无法判断</div><div class="cuoti-md">${markdown(analysis.unclear.join('\n\n'))}</div></section>` : ''}
      </article>`
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-similar-preview-modal cuoti-similar-analysis-modal">
    <header class="cuoti-similar-preview-head">
      <div><div class="cuoti-modal-kicker">SIMILAR QUESTION ANALYSIS</div><div class="cuoti-modal-title">同类型题分析</div><div class="cuoti-modal-sub">${esc(sourceLabel || '当前同类型题')} · 普通题目分析，不总结错因${editing ? ' · 修改后点“写回题卡”才会生效' : ' · 可先查看，再点“编辑”修改'}</div></div>
      <button class="cuoti-close" type="button" data-close-similar-analysis aria-label="关闭">×</button>
    </header>
    <div class="cuoti-similar-preview-scroll">
      ${sheet}
      ${preview.error ? `<div class="cuoti-error">${esc(preview.error)}</div>` : ''}
    </div>
    <footer class="cuoti-similar-preview-actions">
      <span class="cuoti-similar-preview-count">${preview.model ? `模型：${esc(preview.model)}` : ''}</span>
      <div><button class="cuoti-btn" type="button" data-close-similar-analysis>取消</button><button class="cuoti-btn" type="button" data-similar-analysis-edit-toggle${preview.saving ? ' disabled' : ''}>${editing ? '完成编辑' : '编辑'}</button><button class="cuoti-btn cuoti-primary" type="button" data-similar-analysis-save${preview.saving ? ' disabled' : ''}>${preview.saving ? '写入中…' : '写回题卡'}</button></div>
    </footer>
  </div></div>`
}

function closeSimilarAnalysisPreview() {
  const sourcePath = state.similarAnalysisPreview?.sourcePath || ''
  state.similarAnalysisPreview = null
  modalRoot.innerHTML = ''
  if (sourcePath) openCard(sourcePath)
}

async function saveSimilarAnalysisPreview() {
  const preview = state.similarAnalysisPreview
  if (!preview || preview.saving) return
  const analysis = preview.analysis || {}
  const current = state.currentCard?.relPath === preview.sourcePath ? state.currentCard : {}
  preview.saving = true
  preview.error = ''
  renderSimilarAnalysisPreviewModal()
  try {
    const response = await fetch('/api/card', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        path: preview.sourcePath,
        question: analysis.question || current.question || '',
        answer: analysis.answer || current.answer || '',
        analysis: analysis.analysis || current.analysis || '',
      }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    const sourcePath = preview.sourcePath
    state.similarAnalysisPreview = null
    modalRoot.innerHTML = ''
    await loadDashboard()
    if (sourcePath) await openCard(sourcePath)
  } catch (error) {
    preview.saving = false
    preview.error = error.message || String(error)
    renderSimilarAnalysisPreviewModal()
  }
}

async function openCard(path, options = {}) {
  if (!options.keepNavQuery) state.cardNavQuery = ''
  state.selected = path
  state.cardList = bankCards()
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal"><div class="cuoti-loading">正在读取题卡…</div></div></div>`
  try {
    const response = await fetch(`/api/card?path=${encodeURIComponent(path)}`, { cache: 'no-store' })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    if (state.selected !== path) return
    const data = body.data
    const meta = data.meta || {}
    const isSimilar = data.type === 'similar'
    const relatedSimilar = Array.isArray(data.similar) ? data.similar : []
    const relatedWrongs = Array.isArray(data.relatedWrongs) ? data.relatedWrongs : []
    const questionImages = (data.images || []).filter(image => !image.role || image.role === 'question')
    const solutionImages = (data.images || []).filter(image => image.role === 'solution')
    const canFindSimilar = !isSimilar && Array.isArray(state.data?.similarQuestions)
    state.currentCard = data
    modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-card-modal"><div class="cuoti-card-shell">
      ${cardNavHtml(path)}
      <div class="cuoti-card-content">
        <div class="cuoti-modal-head"><div><div class="cuoti-modal-title"><span class="cuoti-bank-type" data-type="${isSimilar ? 'similar' : 'wrong'}">${isSimilar ? '同类型题' : '错题'}</span>${esc(meta.topic || path)} · ${esc(meta.date || '')}</div><div class="cuoti-modal-sub">${esc(data.relPath)}</div></div><div class="cuoti-card-head-actions">${isSimilar ? '<button class="cuoti-btn cuoti-ai-card-btn" type="button" data-ai-similar-analyze>AI 分析</button>' : '<button class="cuoti-btn cuoti-ai-card-btn" type="button" data-ai-card-analyze>AI 分析</button>'}${canFindSimilar ? '<button class="cuoti-btn cuoti-ai-card-btn" type="button" data-ai-similar-find>AI 找同类型题</button>' : ''}<button class="cuoti-btn" type="button" data-edit-card>编辑</button><button class="cuoti-close" type="button" data-close-card aria-label="关闭">×</button></div></div>
        ${cardMetaTable(meta)}
        ${mediaHtml(questionImages, isSimilar ? '题目图片' : '题图 / 图片', isSimilar ? '' : data.body)}
        <div class="cuoti-md">${markdown(data.body, data.dir)}</div>
        ${mediaHtml(solutionImages, '解答图片', isSimilar ? '' : data.body)}
        ${isSimilar
          ? `<div class="cuoti-similar cuoti-related-wrongs"><div class="cuoti-similar-head"><h3>关联错题（${relatedWrongs.length}）</h3><span>可关联多道错题</span></div>${relatedWrongs.length === 0 ? '<div class="cuoti-similar-empty">这道同类型题还没有关联错题。可以点“编辑”选择关联的错题。</div>' : `<div class="cuoti-related-list">${relatedWrongs.map(item => `<button type="button" class="cuoti-related-item" data-open-card-path="${esc(item.relPath || item.id || '')}"><b>${esc(item.topic || '未分类')}</b><span>${esc(item.student || '通用')} · ${esc(item.date || '')}${item.point ? ` · ${esc(item.point)}` : ''}</span><small>查看错题 →</small></button>`).join('')}</div>`}</div>`
          : `<div class="cuoti-similar"><div class="cuoti-similar-head"><h3>同类型题（${relatedSimilar.length}）</h3>${canFindSimilar ? '<button type="button" class="cuoti-btn cuoti-ai-mini-btn" data-ai-similar-find>AI 找同类型题</button>' : ''}</div>${relatedSimilar.length === 0 ? '<div class="cuoti-similar-empty">这道题还没有同类型题。点“AI 找同类型题”，或者到题库查看已有的同类型题。</div>' : relatedSimilar.map(item => `<div class="cuoti-similar-item"><div class="cuoti-similar-item-head"><h4>${esc(item.name || item.question || '同类型题')}</h4><button type="button" class="cuoti-btn cuoti-ai-mini-btn" data-open-card-path="${esc(item.relPath || item.id || '')}">打开题卡</button></div>${mediaHtml((item.images || []).filter(image => image.role !== 'solution'), '同类型题图片')}<div class="cuoti-md">${markdown(item.body || '', item.dir)}</div>${mediaHtml((item.images || []).filter(image => image.role === 'solution'), '解答图片')}</div>`).join('')}</div>`}
      </div>
    </div></div></div>`
    modalRoot.querySelector('.cuoti-card-content')?.scrollTo(0, 0)
    const active = modalRoot.querySelector('.cuoti-card-nav-item[data-active="true"]')
    if (active) active.scrollIntoView({ block: 'nearest' })
  } catch (error) {
    if (state.selected !== path) return
    modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal"><div class="cuoti-error">${esc(error.message || String(error))}</div><button class="cuoti-btn" type="button" data-close-card>关闭</button></div></div>`
  }
}

function openNewStudentModal() {
  state.newStudentOpen = true
  state.newStudentError = ''
  const grades = state.taxonomy?.grades || ['七上', '七下', '八上', '八下', '九上', '九下']
  const description = state.view === 'students'
    ? '创建后会自动选中并显示这个学生。'
    : '创建后自动选中，可以直接开始录入错题。'
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-student-create-modal"><form data-new-student-form>
    <div class="cuoti-student-create-head"><div><div class="cuoti-modal-kicker">NEW STUDENT</div><div class="cuoti-modal-title">新增学生</div><div class="cuoti-modal-sub">${description}</div></div><button class="cuoti-close" type="button" data-close-new-student aria-label="关闭">×</button></div>
    <div class="cuoti-student-create-grid">
      <label class="cuoti-student-create-field cuoti-student-create-full"><span>姓名 <em>必填</em></span><input data-new-student-name value="${esc(state.newStudentName)}" placeholder="例如 王小明" autofocus></label>
      <label class="cuoti-student-create-field"><span>当前年级 <em>必填</em></span><select data-new-student-grade>${grades.map(item => `<option value="${esc(item)}"${item === state.newStudentGrade ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
      <label class="cuoti-student-create-field"><span>班级 <small>选填</small></span><input data-new-student-class value="${esc(state.newStudentClass)}" placeholder="例如 2 班"></label>
      <label class="cuoti-student-create-field cuoti-student-create-full"><span>分组 <small>选填</small></span><input data-new-student-group value="${esc(state.newStudentGroup)}" placeholder="例如 A 组"></label>
    </div>
    <p class="cuoti-student-create-note">这里只创建学生档案。学生升学后可以在学生详情里改“当前年级”，历史错题的年级不会变。</p>
    <div class="cuoti-student-grade-error" data-new-student-error hidden></div>
    <div class="cuoti-student-create-actions"><button class="cuoti-btn" type="button" data-close-new-student>取消</button><button class="cuoti-btn cuoti-primary" type="submit">创建并选中</button></div>
  </form></div></div>`
  requestAnimationFrame(() => modalRoot.querySelector('[data-new-student-name]')?.focus())
}

function closeNewStudentModal() {
  state.newStudentOpen = false
  state.newStudentError = ''
  modalRoot.innerHTML = ''
}

function setNewStudentError(message = '') {
  const box = modalRoot.querySelector('[data-new-student-error]')
  if (!box) return
  box.textContent = message
  box.hidden = !message
}

function openStudentGradeEditor(name) {
  const student = state.data?.students.find(item => item.name === name)
  if (!student) return
  const grades = state.taxonomy?.grades || ['七上', '七下', '八上', '八下', '九上', '九下']
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-student-grade-modal"><form data-student-grade-form data-name="${esc(student.name)}">
    <div class="cuoti-student-grade-head"><div><div class="cuoti-modal-title">修改当前年级</div><div class="cuoti-modal-sub">${esc(student.name)}</div></div><button class="cuoti-close" type="button" data-close-student-grade aria-label="关闭">×</button></div>
    <p class="cuoti-student-grade-note">只改学生现在的年级。以前错题的年级不会变，它们仍按当时出错时的年级统计。</p>
    <label class="cuoti-student-grade-field">当前年级<select data-student-grade-value>${grades.map(grade => `<option value="${esc(grade)}"${grade === student.grade ? ' selected' : ''}>${esc(grade)}</option>`).join('')}</select></label>
    <div class="cuoti-student-grade-error" data-student-grade-error hidden></div>
    <div class="cuoti-student-grade-actions"><button class="cuoti-btn cuoti-primary" type="submit">保存</button><button class="cuoti-btn" type="button" data-close-student-grade>取消</button></div>
  </form></div></div>`
}

async function saveStudentGrade(form) {
  const name = form.dataset.name
  const grade = form.querySelector('[data-student-grade-value]')?.value || ''
  const errorBox = form.querySelector('[data-student-grade-error]')
  const button = form.querySelector('button[type="submit"]')
  button.disabled = true
  errorBox.hidden = true
  try {
    const response = await fetch('/api/student', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, grade }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    modalRoot.innerHTML = ''
    state.selectedStudent = name
    await loadDashboard()
  } catch (error) {
    errorBox.textContent = error.message || String(error)
    errorBox.hidden = false
    button.disabled = false
  }
}

function openCardEditor() {
  const data = state.currentCard
  if (!data) return
  const meta = data.meta || {}
  const causes = state.taxonomy?.causes || ['计算失误', '审题偏差', '概念不清', '步骤不规范', '公式定理记错', '思路不会', '分类讨论遗漏', '数形结合不足', '知识迁移不足', '时间不够']
  const difficulty = state.taxonomy?.difficulty || ['易', '中', '难']
  const statuses = ['待分析', '已分析']
  const tags = normalizeTagList(data.tags).join('，')
  const isSimilar = data.type === 'similar'
  const relatedWrongIds = new Set(Array.isArray(data.relatedWrongIds) ? data.relatedWrongIds.map(String) : [])
  const wrongChoices = allCards().slice().sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')))
  modalRoot.innerHTML = `<div class="cuoti-backdrop"><div class="cuoti-modal cuoti-edit-modal">
    <form class="cuoti-edit-form" data-card-edit-form data-path="${esc(data.relPath || '')}">
      <header class="cuoti-edit-top">
        <div class="cuoti-edit-identity">
          <div class="cuoti-edit-kicker">${isSimilar ? 'EDIT SIMILAR QUESTION' : 'EDIT MISTAKE CARD'}</div>
          <h2>${esc(isSimilar ? '同类型题' : (data.student || '未命名学生'))}<span>·</span>${esc(meta.topic || '未分类')}</h2>
          <p>${esc(meta.date || '')}<span>·</span>${esc(data.relPath || '')}</p>
        </div>
        <div class="cuoti-edit-actions">
          <button class="cuoti-btn" type="button" data-edit-cancel>取消</button>
          <button class="cuoti-btn cuoti-primary" type="submit">保存修改</button>
        </div>
      </header>
      <div class="cuoti-edit-scroll">
        <div class="cuoti-edit-body">
          <aside class="cuoti-edit-meta">
            <div class="cuoti-edit-section-head"><b>分类信息</b><small>只改需要改的</small></div>
            <label class="cuoti-edit-field"><span>专题</span><input name="topic" value="${esc(meta.topic || '未分类')}"></label>
            <label class="cuoti-edit-field"><span>知识点</span><input name="point" value="${esc(meta.point || '')}" placeholder="可不填"></label>
            <label class="cuoti-edit-field"><span>错因</span><select name="cause">${causes.map(item => `<option value="${esc(item)}"${item === meta.cause ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
            <div class="cuoti-edit-pair">
              <label class="cuoti-edit-field"><span>难度</span><select name="difficulty">${difficulty.map(item => `<option value="${esc(item)}"${item === (meta.difficulty || '中') ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
              <label class="cuoti-edit-field"><span>状态</span><select name="status">${statuses.map(item => `<option value="${esc(item)}"${item === (meta.status || '待分析') ? ' selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
            </div>
            <label class="cuoti-edit-field"><span>标签</span><input name="tags" value="${esc(tags)}" placeholder="逗号分隔，例如：期中，易错" title="每个标签最多 7 个字"><small>每个标签最多 7 个字，可用逗号或空格分隔</small></label>
            ${isSimilar ? `<label class="cuoti-edit-field cuoti-edit-relations"><span>关联错题 <small>可多选；不关联也可以保存</small></span><select name="relatedWrongIds" multiple size="8">${wrongChoices.map(card => `<option value="${esc(card.relPath)}"${relatedWrongIds.has(String(card.relPath)) ? ' selected' : ''}>${esc(card.date || '')} · ${esc(card.studentName || card.student || '')} · ${esc(card.topic || '未分类')}${card.point ? ` · ${esc(card.point)}` : ''}</option>`).join('')}</select><small>按住 Ctrl / ⌘ 可多选。一道同类型题可以关联多道错题。</small></label>` : ''}
            <div class="cuoti-edit-tip">保存后直接更新 Mongo；原题、答案和解析都在右侧正文里。</div>
          </aside>
          <section class="cuoti-edit-content">
            <div class="cuoti-edit-section-head"><b>题卡正文</b><small>Markdown · 原题 / 答案 / 错因 / 解析 / 总结</small></div>
            <label class="cuoti-edit-body-field"><textarea name="body" spellcheck="false">${esc(data.body || '')}</textarea></label>
            <div class="cuoti-edit-hint">支持 Markdown。保存后题卡详情、组卷和统计都会同步更新。</div>
          </section>
        </div>
        <div class="cuoti-edit-error" data-card-edit-error hidden></div>
      </div>
    </form>
  </div></div>`
}

async function saveCardEdit(form) {
  const button = form.querySelector('button[type="submit"]')
  const errorBox = form.querySelector('[data-card-edit-error]')
  const formData = new FormData(form)
  const data = Object.fromEntries(formData.entries())
  if (form.querySelector('select[name="relatedWrongIds"]')) data.relatedWrongIds = formData.getAll('relatedWrongIds')
  if (data.tags !== undefined) data.tags = normalizeTagList(data.tags)
  button.disabled = true
  button.textContent = '保存中…'
  errorBox.hidden = true
  try {
    const response = await fetch('/api/card', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...data, path: form.dataset.path }),
    })
    const body = await response.json()
    if (!response.ok || !body.ok) throw new Error(body.error || `HTTP ${response.status}`)
    await loadDashboard()
    await openCard(form.dataset.path)
  } catch (error) {
    errorBox.textContent = error.message || String(error)
    errorBox.hidden = false
    button.disabled = false
    button.textContent = '保存修改'
  }
}

function navigateCard(delta) {
  const list = cardNavList()
  if (!list.length) return
  const index = list.findIndex(card => card.relPath === state.selected)
  if (index < 0) return
  const next = list[index + delta]
  if (next) openCard(next.relPath, { keepNavQuery: true })
}

function refreshCardNav() {
  const nav = modalRoot.querySelector('.cuoti-card-nav')
  if (!nav) return
  const input = nav.querySelector('#card-nav-search')
  const focused = document.activeElement === input
  const cursor = input?.selectionStart || 0
  nav.outerHTML = cardNavHtml(state.selected)
  if (focused) {
    const next = modalRoot.querySelector('#card-nav-search')
    if (next) {
      next.focus()
      next.setSelectionRange(cursor, cursor)
    }
  }
}

function closeCard() {
  state.selected = ''
  modalRoot.innerHTML = ''
}

function openLightbox(src, alt = '') {
  if (!src) return
  lightboxRoot.innerHTML = `<div class="cuoti-lightbox" data-close-lightbox><button class="cuoti-lightbox-close" type="button" data-close-lightbox aria-label="关闭图片">×</button><img src="${esc(src)}" alt="${esc(alt)}"></div>`
}

function openAccountAvatarPreview() {
  const user = state.account
  const avatar = user?.profile?.avatar || ''
  if (!avatar) return
  lightboxRoot.innerHTML = `<div class="cuoti-lightbox cuoti-avatar-lightbox">
    <button class="cuoti-avatar-lightbox-backdrop" type="button" data-close-lightbox aria-label="关闭头像预览"></button>
    <button class="cuoti-lightbox-close" type="button" data-close-lightbox aria-label="关闭头像预览">×</button>
    <div class="cuoti-avatar-lightbox-inner">
      <div class="cuoti-avatar-preview-large"><img src="${esc(avatar)}" alt="头像" draggable="false"${accountAvatarCropStyle(user.profile.avatarCrop)}></div>
      <div class="cuoti-avatar-preview-name">${esc(user.displayName || '')}</div>
    </div>
  </div>`
}

function closeLightbox() {
  lightboxRoot.innerHTML = ''
}

themeButton.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')
})
applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', false)

sidebar.addEventListener('click', event => {
  const navToggle = event.target.closest('[data-nav-toggle]')
  if (navToggle) {
    const group = navToggle.dataset.navToggle
    const opening = state.navCollapsed?.[group] === false
    collapseNavGroups()
    if (!opening) state.navCollapsed[group] = false
    render()
    return
  }
  const button = event.target.closest('[data-view]')
  if (!button) return
  const parentGroup = button.closest('[data-nav-group]')?.dataset.navGroup
  collapseNavGroups()
  if (parentGroup) state.navCollapsed[parentGroup] = false
  if (button.dataset.view === 'intake' && button.dataset.intakeKind) setIntakeKind(button.dataset.intakeKind)
  if (button.dataset.view === 'dataExport' && button.dataset.exportTab) {
    state.exportTab = button.dataset.exportTab
    state.exportMessage = null
  }
  if (button.dataset.view === 'adminAccounts' && button.dataset.adminTab) {
    const nextTab = ['changes', 'approval', 'status'].includes(button.dataset.adminTab) ? button.dataset.adminTab : 'changes'
    if (state.adminAccountsTab !== nextTab) {
      state.superEditUser = ''
      state.superEditForm = null
      state.superEditMessage = null
    }
    state.adminAccountsTab = nextTab
    state.adminAccountsPane = 'operations'
    state.adminHistoryBatchMode = false
    state.adminHistorySelected = []
    state.superUserBatchMode = false
    state.superUserSelected = []
  }
  if (button.dataset.view === 'dataAudit' && button.dataset.auditTab) {
    const nextTab = ['accounts', 'archives', 'events'].includes(button.dataset.auditTab) ? button.dataset.auditTab : 'accounts'
    state.dataAuditView = ''
    state.dataAuditDetail = null
    state.dataAuditAccountView = ''
    state.dataAuditAccountDetail = null
    state.auditSection = 'overview'
    state.auditSectionData = null
    state.auditSectionError = ''
    state.auditItem = null
    state.auditItemError = ''
    state.dataAuditTab = nextTab
  }
  if (isSuperAdmin() && (button.dataset.view === 'adminOverview' || button.dataset.view === 'overview')) {
    state.adminOverviewStats = null
  }
  state.view = button.dataset.view
  if (state.view === 'account') {
    state.accountEditing = false
    state.accountRequests = null
  }
  if (state.view === 'help') showHelp()
  else if (state.view === 'composeHistory') {
    if (state.paperHistoryLoading) render()
    else loadPaperHistory()
  }
  else render()
})

helpButton.addEventListener('click', showHelp)
accountButton.addEventListener('click', openAccountView)

let refreshLabelTimer = 0
const refreshButton = document.getElementById('refresh')
refreshButton.addEventListener('click', async () => {
  if (refreshButton.disabled) return
  const label = refreshButton.textContent
  refreshButton.disabled = true
  refreshButton.textContent = '刷新中…'
  state.help = null
  let failed = false
  try {
    if (state.view === 'settings') {
      await Promise.all([loadDashboard(), loadAiSettings()])
      failed = Boolean(state.aiSettingsError)
    } else if (state.view === 'account') {
      await loadAccount()
      failed = Boolean(state.accountError)
    } else if (state.view === 'adminAccounts') {
      await loadAccount()
      if (isSuperAdmin()) {
        if (state.adminAccountsTab !== 'changes') await loadSuperUsers(true)
        else await loadAdminAccountRequests(true)
      }
      failed = Boolean(state.accountError) || (state.adminAccountsTab !== 'changes' ? Boolean(state.superUsersError) : Boolean(state.adminAccountRequestsError))
    } else if (state.view === 'adminOverview') {
      await loadAdminOverview(true)
      failed = Boolean(state.adminOverviewError)
    } else if (state.view === 'community' || state.view === 'communityMine' || state.view === 'communityAdmin') {
      await loadCommunitySettings(true)
      await loadCommunityPosts(state.view, true)
      const target = state.view === 'community' ? state.communityFeed : state.view === 'communityMine' ? state.communityMine : state.communityAdmin
      failed = Boolean(state.communitySettingsError) || Boolean(target.error)
    } else if (state.view === 'dataExport') {
      await loadExportCatalog(true)
      failed = Boolean(state.exportCatalogError)
    } else if (state.view === 'dataAudit') {
      if (state.dataAuditAccountView || state.dataAuditView) {
        await loadAuditSection(state.auditSection)
        failed = Boolean(state.auditSectionError)
      } else if (state.dataAuditTab === 'accounts') {
        await loadAuditList(true)
        failed = Boolean(state.auditList.error)
      } else if (state.dataAuditTab === 'events') {
        await loadAuditGlobalLogs(true)
        failed = Boolean(state.auditGlobalLogs.error)
      } else {
        await loadDataAudits(true)
        failed = Boolean(state.dataAuditsError)
      }
    } else {
      await loadDashboard()
      if (state.view === 'intake') await loadTaxonomy()
      if (state.view === 'help') await loadHelp()
      if (state.view === 'report' || state.view === 'reportHistory') await loadSavedReports(true)
      if (state.view === 'composeHistory') await loadPaperHistory()
      if (state.view === 'students' && state.studentTab === 'ai' && state.selectedStudent) await loadStudentProfileAnalyses(state.selectedStudent, { force: true })
      failed = Boolean(state.error) || (state.view === 'intake' && Boolean(state.taxonomyError)) || (state.view === 'reportHistory' && Boolean(state.savedReportsError)) || (state.view === 'composeHistory' && Boolean(state.paperHistoryError)) || (state.view === 'students' && state.studentTab === 'ai' && Boolean(state.studentProfileHistory?.[state.selectedStudent]?.error))
    }
  } catch {
    failed = true
  } finally {
    clearTimeout(refreshLabelTimer)
    refreshButton.disabled = false
    refreshButton.textContent = failed ? '刷新失败' : '已刷新'
    refreshLabelTimer = setTimeout(() => {
      if (!refreshButton.disabled) refreshButton.textContent = label
    }, 500)
  }
})

content.addEventListener('submit', event => {
  if (event.target.matches('[data-account-profile-form]')) {
    event.preventDefault()
    saveAccountProfile()
    return
  }
  if (event.target.matches('[data-account-password-form]')) {
    event.preventDefault()
    changeAccountPassword(event.target)
    return
  }
  if (event.target.matches('[data-super-user-form]')) {
    event.preventDefault()
    saveSuperUserEdit()
  }
})

content.addEventListener('input', event => {
  if (event.target.matches('[data-audit-list-filter]')) {
    state.auditListFilter[event.target.dataset.auditListFilter] = event.target.value
    return
  }
  if (event.target.matches('[data-audit-global-filter]')) {
    state.auditGlobalFilter[event.target.dataset.auditGlobalFilter] = event.target.value
    return
  }
  if (event.target.matches('[data-audit-archive-filter]')) {
    state.auditArchiveFilter[event.target.dataset.auditArchiveFilter] = event.target.value
    return
  }
  if (event.target.matches('[data-audit-filter]')) {
    auditSectionFilter(state.auditSection)[event.target.dataset.auditFilter] = event.target.value
    return
  }
  if (event.target.matches('[data-community-compose-title]')) {
    state.communityComposer.title = event.target.value
    return
  }
  if (event.target.matches('[data-community-compose-content]')) {
    state.communityComposer.content = event.target.value
    return
  }
  if (event.target.matches('[data-community-comment-input]')) {
    state.communityCommentDrafts[event.target.dataset.communityCommentInput] = event.target.value
    return
  }
  if (event.target.matches('[data-community-guidelines-draft]')) {
    state.communityGuidelinesDraft = event.target.value
    return
  }
  if (event.target.matches('[data-admin-request-pending-account]')) {
    state.adminRequestPendingFilter.accountId = event.target.value
    state.adminRequestPendingPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-admin-request-pending-date-from]')) {
    state.adminRequestPendingFilter.dateFrom = event.target.value
    state.adminRequestPendingPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-admin-request-pending-date-to]')) {
    state.adminRequestPendingFilter.dateTo = event.target.value
    state.adminRequestPendingPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-admin-request-account]')) {
    state.adminRequestHistoryFilter.accountId = event.target.value
    state.adminRequestHistoryPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-admin-request-date-from]')) {
    state.adminRequestHistoryFilter.dateFrom = event.target.value
    state.adminRequestHistoryPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-admin-request-date-to]')) {
    state.adminRequestHistoryFilter.dateTo = event.target.value
    state.adminRequestHistoryPage = 1
    scheduleAdminRequestLoad()
    return
  }
  if (event.target.matches('[data-super-user-account]')) {
    state.superUserFilter.accountId = event.target.value
    state.superUserPage = 1
    scheduleSuperUserLoad()
    return
  }
  if (event.target.matches('[data-super-approval-account]')) {
    state.superPendingFilter.accountId = event.target.value
    scheduleSuperPendingLoad()
    return
  }
  if (event.target.matches('[data-super-rejected-account]')) {
    state.superRejectedFilter.accountId = event.target.value
    scheduleSuperRejectedLoad()
    return
  }
  if (event.target.matches('[data-super-user-created-from]')) {
    state.superUserFilter.createdFrom = event.target.value
    state.superUserPage = 1
    scheduleSuperUserLoad()
    return
  }
  if (event.target.matches('[data-super-user-created-to]')) {
    state.superUserFilter.createdTo = event.target.value
    state.superUserPage = 1
    scheduleSuperUserLoad()
    return
  }
  if (event.target.matches('[data-super-pending-from]')) {
    state.superPendingFilter.createdFrom = event.target.value
    scheduleSuperPendingLoad()
    return
  }
  if (event.target.matches('[data-super-pending-to]')) {
    state.superPendingFilter.createdTo = event.target.value
    scheduleSuperPendingLoad()
    return
  }
  if (event.target.matches('[data-super-rejected-from]')) {
    state.superRejectedFilter.createdFrom = event.target.value
    scheduleSuperRejectedLoad()
    return
  }
  if (event.target.matches('[data-super-rejected-to]')) {
    state.superRejectedFilter.createdTo = event.target.value
    scheduleSuperRejectedLoad()
    return
  }
  if (event.target.matches('[data-export-student-query]')) {
    state.exportStudentFilter.query = event.target.value
    refreshStudentExportResults()
    return
  }
  if (event.target.matches('[data-export-profile-query]')) {
    state.exportProfileFilter.query = event.target.value
    refreshProfileExportResults()
    return
  }
  if (event.target.matches('[data-export-pdf-query]')) {
    exportPdfFilter(event.target.dataset.exportPdfQuery).query = event.target.value
    refreshExportPdfResults(event.target.dataset.exportPdfQuery)
    return
  }
  if (event.target.matches('[data-wrong-filter="query"]')) {
    state.exportWrongFilter.query = event.target.value
    refreshWrongResults()
    return
  }
  if (event.target.matches('[data-export-search]')) {
    state.exportQuery = event.target.value
    applyExportCatalogFilter()
    return
  }
  if (event.target.matches('[data-super-user-field]')) {
    if (!state.superEditForm) state.superEditForm = {}
    state.superEditForm[event.target.dataset.superUserField] = event.target.value
    return
  }
  if (event.target.matches('[data-account-field]')) {
    if (!state.accountForm) state.accountForm = accountFormFromUser(state.account)
    state.accountForm[event.target.dataset.accountField] = event.target.value
    if (event.target.dataset.accountField === 'birthday') updateAccountAgeDisplay()
    return
  }
  if (event.target.matches('[data-identity-input]')) {
    state.identityInputs[event.target.dataset.identityInput] = event.target.value
    return
  }
  if (event.target.matches('[data-identity-code]')) {
    state.identityCodes[event.target.dataset.identityCode] = event.target.value
    return
  }
  if (event.target.matches('[data-student-profile-search]')) {
    state.studentProfileSearch = event.target.value
    refreshStudentProfileHistoryResults()
    return
  }
  if (event.target.matches('[data-history-query]')) {
    const scope = event.target.dataset.historyQuery === 'paper' ? 'paper' : 'report'
    if (scope === 'paper') state.paperHistoryQuery = event.target.value
    else state.reportHistoryQuery = event.target.value
    renderHistoryResults(scope)
    return
  }
  if (event.target.matches('[data-intake-tags]')) { state.intakeTags = event.target.value; return }
  if (event.target.matches('[data-intake-notes]')) { state.intakeNotes = event.target.value; return }
  if (event.target.matches('[data-intake-custom-topic]')) { state.intakeCustomTopic = event.target.value; return }
  if (event.target.matches('[data-new-student-name]')) { state.newStudentName = event.target.value; return }
  if (event.target.matches('[data-new-student-class]')) { state.newStudentClass = event.target.value; return }
  if (event.target.matches('[data-new-student-group]')) { state.newStudentGroup = event.target.value; return }
  if (event.target.matches('[data-ai-base]')) { state.aiBaseUrl = event.target.value; return }
  if (event.target.matches('[data-ai-model]')) { state.aiModel = event.target.value; return }
  if (event.target.matches('[data-ai-key]')) { state.aiKey = event.target.value; return }
  if (event.target.matches('[data-ai-config-name]')) { state.aiConfigName = event.target.value; return }
  if (event.target.matches('[data-ai-global-standards]')) {
    const standard = (state.aiPrompts?.standards || []).find(item => item.id === state.aiStandardId)
    if (standard) standard.value = event.target.value
    markAiPromptsDirty()
    refreshSettingsPromptPreview()
    return
  }
  if (event.target.matches('[data-ai-standard-name]')) {
    const standard = (state.aiPrompts?.standards || []).find(item => item.id === state.aiStandardId)
    if (standard && !standard.isDefault) standard.name = event.target.value
    markAiPromptsDirty()
    return
  }
  if (event.target.matches('[data-ai-standard-search]')) {
    state.aiStandardSearch = event.target.value
    render()
    const input = document.querySelector('[data-ai-standard-search]')
    if (input) {
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    }
    return
  }
  if (event.target.matches('[data-ai-outline-search]')) {
    state.aiOutlineSearch = event.target.value
    render()
    const input = document.querySelector('[data-ai-outline-search]')
    if (input) {
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    }
    return
  }
  if (event.target.matches('[data-ai-outline-name]')) {
    const outline = settingsEditingOutline()
    if (outline && outline.id !== 'default') outline.name = event.target.value
    markAiPromptsDirty()
    return
  }
  if (event.target.matches('[data-ai-outline-prompt]')) {
    const outline = settingsEditingOutline()
    if (outline) {
      outline.prompt = event.target.value
      if (outline.id === 'default') {
        const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
        if (scenario) scenario.prompt = event.target.value
      }
    }
    markAiPromptsDirty()
    refreshSettingsPromptPreview()
    return
  }
  if (event.target.matches('[data-ai-run-standard-search]')) {
    if (state.aiRun) {
      state.aiRun.standardSearch = event.target.value
      const scrollTop = modalRoot.querySelector('.cuoti-ai-standard-grid')?.scrollTop || 0
      renderAiRunModal()
      const input = modalRoot.querySelector('[data-ai-run-standard-search]')
      if (input) {
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
      }
      const grid = modalRoot.querySelector('.cuoti-ai-standard-grid')
      if (grid) grid.scrollTop = scrollTop
    }
    return
  }
  if (event.target.matches('[data-ai-scenario-prompt]')) {
    const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
    if (scenario) scenario.prompt = event.target.value
    markAiPromptsDirty()
    refreshSettingsPromptPreview()
    return
  }
  if (event.target.matches('[data-intake-question]')) { state.intakeQuestion = event.target.value; return }
  if (event.target.matches('[data-intake-my-answer]')) { state.intakeMyAnswer = event.target.value; return }
  if (event.target.matches('[data-intake-correct-answer]')) { state.intakeCorrectAnswer = event.target.value; return }
  if (event.target.matches('[data-intake-source]')) { state.intakeSource = event.target.value; return }
  if (event.target.matches('[data-intake-analysis]')) { state.intakeAnalysis = event.target.value; return }
  if (event.target.matches('[data-intake-student-search]')) {
    state.intakeStudentQuery = event.target.value
    render()
    const next = document.querySelector('[data-intake-student-search]')
    if (next) {
      next.focus()
      next.setSelectionRange(next.value.length, next.value.length)
    }
    return
  }
  if (event.target.matches('[data-compose-title]')) {
    state.composeTitle = event.target.value
    state.composeTitleCustom = Boolean(event.target.value.trim())
    if (!state.composeTitleCustom) {
      state.composeTitle = defaultPaperName(state.composeSelected.length)
      event.target.value = state.composeTitle
    }
    if (state.paper) state.paper.title = state.composeTitle
    renderComposePaper()
    return
  }
  if (event.target.id !== 'help-search') return
  if (helpComposing || event.isComposing || event.target.value === state.helpQuery) return
  state.helpQuery = event.target.value
  render()
  const next = document.getElementById('help-search')
  if (next) {
    next.focus()
    next.setSelectionRange(next.value.length, next.value.length)
  }
})

content.addEventListener('compositionstart', event => {
  if (event.target.id === 'help-search') helpComposing = true
})

content.addEventListener('compositionend', event => {
  if (event.target.id !== 'help-search') return
  helpComposing = false
  state.helpQuery = event.target.value
  render()
  const next = document.getElementById('help-search')
  if (next) {
    next.focus()
    next.setSelectionRange(next.value.length, next.value.length)
  }
})

content.addEventListener('scroll', event => {
  if (event.target?.classList?.contains('cuoti-help-page')) scheduleHelpSpy()
}, true)

content.addEventListener('change', event => {
  if (event.target.matches('[data-audit-list-filter][data-audit-auto]')) {
    state.auditListFilter[event.target.dataset.auditListFilter] = event.target.value
    state.auditList.page = 1
    loadAuditList(true)
    return
  }
  if (event.target.matches('[data-audit-global-filter][data-audit-auto]')) {
    state.auditGlobalFilter[event.target.dataset.auditGlobalFilter] = event.target.value
    state.auditGlobalLogs.page = 1
    loadAuditGlobalLogs(true)
    return
  }
  if (event.target.matches('[data-audit-archive-filter][data-audit-auto]')) {
    state.auditArchiveFilter[event.target.dataset.auditArchiveFilter] = event.target.value
    state.auditArchiveFilter.page = 1
    render()
    return
  }
  if (event.target.matches('[data-audit-filter][data-audit-auto]')) {
    const filter = auditSectionFilter(state.auditSection)
    filter[event.target.dataset.auditFilter] = event.target.value
    filter.page = 1
    state.auditSectionData = null
    loadAuditSection(state.auditSection)
    return
  }
  if (event.target.matches('[data-community-compose-kind]')) {
    state.communityComposer.kind = event.target.value === 'share' ? 'share' : 'help'
    return
  }
  if (event.target.matches('[data-community-compose-media]')) {
    if (event.target.files?.length) handleCommunityMediaFiles(event.target.files)
    return
  }
  if (event.target.matches('[data-community-feed-kind]')) {
    state.communityFeedFilter.kind = event.target.value
    state.communityFeed.page = 1
    state.communityFeed.items = null
    loadCommunityPosts('community', true)
    return
  }
  if (event.target.matches('[data-community-feed-sort]')) {
    state.communityFeedFilter.sort = event.target.value === 'hot' ? 'hot' : 'latest'
    state.communityFeed.page = 1
    state.communityFeed.items = null
    loadCommunityPosts('community', true)
    return
  }
  if (event.target.matches('[data-community-feed-page-size]')) {
    state.communityFeedFilter.pageSize = Number(event.target.value) || 6
    state.communityFeed.page = 1
    state.communityFeed.items = null
    loadCommunityPosts('community', true)
    return
  }
  if (event.target.matches('[data-community-mine-kind]')) {
    state.communityMineFilter.kind = event.target.value
    state.communityMine.page = 1
    state.communityMine.items = null
    loadCommunityPosts('communityMine', true)
    return
  }
  if (event.target.matches('[data-community-mine-status]')) {
    state.communityMineFilter.status = event.target.value
    state.communityMine.page = 1
    state.communityMine.items = null
    loadCommunityPosts('communityMine', true)
    return
  }
  if (event.target.matches('[data-community-mine-page-size]')) {
    state.communityMineFilter.pageSize = Number(event.target.value) || 6
    state.communityMine.page = 1
    state.communityMine.items = null
    loadCommunityPosts('communityMine', true)
    return
  }
  if (event.target.matches('[data-community-admin-status]')) {
    state.communityAdminFilter.status = event.target.value
    state.communityAdmin.page = 1
    state.communityAdmin.items = null
    loadCommunityPosts('communityAdmin', true)
    return
  }
  if (event.target.matches('[data-community-admin-kind]')) {
    state.communityAdminFilter.kind = event.target.value
    state.communityAdmin.page = 1
    state.communityAdmin.items = null
    loadCommunityPosts('communityAdmin', true)
    return
  }
  if (event.target.matches('[data-community-admin-author]')) {
    state.communityAdminFilter.authorAccountId = event.target.value.trim()
    state.communityAdmin.page = 1
    state.communityAdmin.items = null
    loadCommunityPosts('communityAdmin', true)
    return
  }
  if (event.target.matches('[data-community-admin-page-size]')) {
    state.communityAdminFilter.pageSize = Number(event.target.value) || 10
    state.communityAdmin.page = 1
    state.communityAdmin.items = null
    loadCommunityPosts('communityAdmin', true)
    return
  }
  if (event.target.matches('[data-community-review-required]')) {
    state.communityReviewRequiredDraft = event.target.checked
    return
  }
  if (event.target.matches('[data-admin-history-select]')) {
    const selected = new Set(state.adminHistorySelected || [])
    if (event.target.checked) selected.add(event.target.dataset.adminHistorySelect)
    else selected.delete(event.target.dataset.adminHistorySelect)
    state.adminHistorySelected = [...selected]
    render()
    return
  }
  if (event.target.matches('[data-admin-history-select-all]')) {
    const selected = new Set(state.adminHistorySelected || [])
    for (const request of state.adminRequestHistoryItems || []) {
      if (event.target.checked) selected.add(request.id)
      else selected.delete(request.id)
    }
    state.adminHistorySelected = [...selected]
    render()
    return
  }
  if (event.target.matches('[data-super-user-select]')) {
    const selected = new Set(state.superUserSelected || [])
    if (event.target.checked) selected.add(event.target.dataset.superUserSelect)
    else selected.delete(event.target.dataset.superUserSelect)
    state.superUserSelected = [...selected]
    render()
    return
  }
  if (event.target.matches('[data-super-user-select-all]')) {
    const selected = new Set(state.superUserSelected || [])
    for (const user of state.superUsers || []) {
      if (user.id === state.account?.id) continue
      if (event.target.checked) selected.add(user.id)
      else selected.delete(user.id)
    }
    state.superUserSelected = [...selected]
    render()
    return
  }
  if (event.target.id === 'account-avatar-file') {
    const file = event.target.files && event.target.files[0]
    if (file) handleAccountAvatarFile(file)
    return
  }
  if (event.target.matches('[data-admin-request-pending-type]')) {
    state.adminRequestPendingFilter.type = event.target.value
    state.adminRequestPendingPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-pending-date-from]')) {
    state.adminRequestPendingFilter.dateFrom = event.target.value
    state.adminRequestPendingPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-pending-date-to]')) {
    state.adminRequestPendingFilter.dateTo = event.target.value
    state.adminRequestPendingPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-status]')) {
    state.adminRequestHistoryFilter.status = event.target.value
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-type]')) {
    state.adminRequestHistoryFilter.type = event.target.value
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-date-from]')) {
    state.adminRequestHistoryFilter.dateFrom = event.target.value
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-date-to]')) {
    state.adminRequestHistoryFilter.dateTo = event.target.value
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-admin-request-page-size]')) {
    state.adminRequestPageSize = Number(event.target.value) || 10
    state.adminRequestPendingPage = 1
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-user-status]')) {
    state.superUserFilter.status = event.target.value
    state.superUserPage = 1
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-user-created-from]')) {
    state.superUserFilter.createdFrom = event.target.value
    state.superUserPage = 1
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-user-created-to]')) {
    state.superUserFilter.createdTo = event.target.value
    state.superUserPage = 1
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-pending-from]')) {
    state.superPendingFilter.createdFrom = event.target.value
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-pending-to]')) {
    state.superPendingFilter.createdTo = event.target.value
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-rejected-from]')) {
    state.superRejectedFilter.createdFrom = event.target.value
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-rejected-to]')) {
    state.superRejectedFilter.createdTo = event.target.value
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-super-user-page-size]')) {
    state.superUserPageSize = Number(event.target.value) || 10
    state.superUserPage = 1
    loadSuperUsers(true, { soft: true })
    return
  }
  if (event.target.matches('[data-export-student-filter]')) {
    state.exportStudentFilter[event.target.dataset.exportStudentFilter] = event.target.value
    refreshStudentExportResults()
    return
  }
  if (event.target.matches('[data-export-profile-filter]')) {
    state.exportProfileFilter[event.target.dataset.exportProfileFilter] = event.target.value
    refreshProfileExportResults()
    return
  }
  if (event.target.matches('[data-export-pdf-filter]')) {
    const [kind, field] = event.target.dataset.exportPdfFilter.split(':')
    if ((kind === 'papers' || kind === 'reports') && field) {
      exportPdfFilter(kind)[field] = event.target.value
      refreshExportPdfResults(kind)
    }
    return
  }
  if (event.target.matches('[data-export-student-pick]')) {
    const next = new Set(selectedExportStudentIds())
    if (event.target.checked) next.add(event.target.value)
    else next.delete(event.target.value)
    state.exportStudentSelected = [...next]
    updateExportStudentsUi()
    return
  }
  if (event.target.matches('[data-export-question-pick]')) {
    const next = new Set((state.exportQuestionSelected || []).map(String))
    if (event.target.checked) next.add(event.target.value)
    else next.delete(event.target.value)
    state.exportQuestionSelected = [...next]
    updateExportQuestionsUi()
    return
  }
  if (event.target.matches('[data-wrong-filter]')) {
    state.exportWrongFilter[event.target.dataset.wrongFilter] = event.target.value
    refreshWrongResults()
    return
  }
  if (event.target.matches('[data-export-wrong-anonymous]')) {
    state.exportWrongAnonymous = Boolean(event.target.checked)
    refreshQuestionExportBasket()
    return
  }
  if (event.target.matches('[data-export-pick]')) {
    toggleExportPick(event.target.dataset.exportPick, event.target.value, Boolean(event.target.checked))
    return
  }
  if (event.target.id === 'export-import-file') {
    const file = event.target.files && event.target.files[0]
    if (file) handleExportImportFile(file)
    return
  }
  if (event.target.matches('[data-export-choice]')) {
    toggleExportChoice(event.target.dataset.exportChoice, event.target.value, Boolean(event.target.checked))
    updateExportSelectionUi()
    return
  }
  if (event.target.matches('[data-export-field]')) {
    const next = new Set((state.exportFields || []).filter(key => optionalExportFieldKeys().includes(key)))
    if (event.target.checked) next.add(event.target.dataset.exportField)
    else next.delete(event.target.dataset.exportField)
    state.exportFields = [...next]
    updateExportFieldUi()
    updateExportSelectionUi()
    return
  }
  if (event.target.matches('[data-export-privacy]')) {
    const defaults = {}
    for (const group of EXPORT_PRIVACY_GROUPS) for (const item of group.items) defaults[item.key] = false
    state.exportPrivacy = { ...defaults, ...(state.exportPrivacy || {}) }
    state.exportPrivacy[event.target.dataset.exportPrivacy] = Boolean(event.target.checked)
    updateExportFieldUi()
    updateExportSelectionUi()
    return
  }
  if (event.target.matches('[data-export-card-type]')) {
    state.exportCardType = event.target.value || 'all'
    applyExportCatalogFilter()
    return
  }
  if (event.target.matches('[data-export-grade-filter]')) {
    state.exportGradeFilter = event.target.value || 'all'
    applyExportCatalogFilter()
    return
  }
  if (event.target.matches('[data-export-group-filter]')) {
    state.exportGroupFilter = event.target.value || 'all'
    applyExportCatalogFilter()
    return
  }
  if (event.target.matches('[data-transfer-target]')) {
    state.transferTargetId = event.target.value
    updateExportSelectionUi()
    return
  }
  if (event.target.matches('[data-super-user-field]')) {
    if (!state.superEditForm) state.superEditForm = {}
    state.superEditForm[event.target.dataset.superUserField] = event.target.value
    return
  }
  if (event.target.matches('[data-student-group-filter]')) {
    state.studentGroupFilter = event.target.value || 'all'
    state.studentPage = 1
    state.studentRecordPage = 1
    render()
    return
  }
  if (event.target.matches('[data-student-profile-sort]')) {
    updateStudentProfileSort(event.target.dataset.studentProfileSort, event.target.value)
    refreshStudentProfileHistoryResults()
    return
  }
  if (event.target.matches('[data-history-date]')) {
    const [scopeRaw, bound] = event.target.dataset.historyDate.split(':')
    const scope = scopeRaw === 'paper' ? 'paper' : 'report'
    const prefix = scope === 'paper' ? 'paperHistory' : 'reportHistory'
    state[`${prefix}Date${bound === 'from' ? 'From' : 'To'}`] = event.target.value
    renderHistoryResults(scope)
    return
  }
  if (event.target.matches('[data-card-status]')) {
    changeCardStatus(event.target)
    return
  }
  if (event.target.matches('[data-intake-tags]')) {
    const normalized = normalizeTagList(event.target.value).join('，')
    if (event.target.value !== normalized) event.target.value = normalized
    state.intakeTags = normalized
    return
  }
  if (event.target.matches('[data-report-student]')) {
    state.reportStudent = event.target.value
    state.reportKey = ''
    state.reportResult = null
    state.reportMessage = ''
    state.reportError = ''
    render()
    return
  }
  if (event.target.matches('[data-report-range]')) {
    state.reportRange = event.target.value
    state.reportKey = ''
    state.reportResult = null
    state.reportMessage = ''
    state.reportError = ''
    render()
    return
  }
  if (event.target.matches('[data-report-card]')) {
    const path = event.target.value
    const selected = new Set(state.reportSelected)
    if (event.target.checked) selected.add(path)
    else selected.delete(path)
    state.reportSelected = [...selected]
    render()
    return
  }
  if (event.target.matches('[data-intake-student]')) {
    state.intakeStudent = event.target.value
    state.intakeTopicId = ''
    state.intakeTopic = ''
    state.intakePoint = ''
    render()
    return
  }
  if (event.target.matches('[data-new-student-grade]')) { state.newStudentGrade = event.target.value; return }
  if (event.target.matches('[data-intake-topic]')) {
    const topic = intakeTopics().find(item => item.id === event.target.value)
    state.intakeTopicId = topic?.id || ''
    state.intakeTopic = topic?.name || ''
    state.intakePoint = topic?.points?.[0] || ''
    render()
    return
  }
  if (event.target.matches('[data-intake-point]')) { state.intakePoint = event.target.value; return }
  if (event.target.matches('[data-intake-cause]')) { state.intakeCause = event.target.value; return }
  if (event.target.matches('[data-intake-difficulty]')) { state.intakeDifficulty = event.target.value; return }
  if (event.target.matches('[data-intake-image]') || event.target.matches('[data-intake-answer-image]')) {
    const answer = event.target.matches('[data-intake-answer-image]')
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      state.intakeError = '图片太大，最大 5MB'
      render()
      return
    }
    prepareIntakeImage(file)
      .then(dataUrl => {
        if (answer) state.intakeAnswerImage = dataUrl
        else state.intakeImage = dataUrl
        state.intakeError = ''
        render()
      })
      .catch(error => {
        state.intakeError = error.message || '读取图片失败'
        render()
      })
    return
  }
  const composeFilter = event.target.closest('[data-compose-filter]')
  if (composeFilter) {
    const key = composeFilter.dataset.composeFilter
    if (key === 'student') {
      state.composeStudent = composeFilter.value
      state.composeTopic = 'all'
      state.composeCause = 'all'
      state.composeTag = 'all'
      state.composeStatus = 'all'
    } else {
      state[`compose${key[0].toUpperCase()}${key.slice(1)}`] = composeFilter.value
    }
    render()
    return
  }
  if (event.target.matches('[data-compose-card]')) {
    const path = event.target.value
    if (event.target.checked) {
      if (!state.composeSelected.includes(path)) state.composeSelected.push(path)
    } else {
      state.composeSelected = state.composeSelected.filter(item => item !== path)
    }
    updateComposeSelection()
    return
  }
  if (event.target.matches('[data-compose-answer-mode]')) {
    state.composeAnswerMode = event.target.value
    if (state.paper) {
      state.paper.savedPath = ''
      state.paper.completedAt = ''
      state.paper.results = []
    }
    renderComposePaper()
    return
  }
  const select = event.target.closest('[data-page-size]')
  if (!select) return
  const size = Number(select.value)
  if (select.dataset.pageSize === 'student') {
    state.studentPageSize = size
    state.studentPage = 1
    savePageSizes()
    render()
    return
  }
  if (select.dataset.pageSize === 'student-record') {
    state.studentRecordPageSize = size
    state.studentRecordPage = 1
    savePageSizes()
    refreshStudentDetail()
    return
  }
  state.errorPageSize = size
  state.errorPage = 1
  savePageSizes()
  renderErrorsResults()
})

content.addEventListener('click', event => {
  const adminOverviewRetry = event.target.closest('[data-admin-overview-retry]')
  if (adminOverviewRetry) { loadAdminOverview(true); return }
  const adminGoto = event.target.closest('[data-admin-goto]')
  if (adminGoto) {
    const target = adminGoto.dataset.adminGoto
    if (target === 'help') { showHelp(); return }
    collapseNavGroups()
    if (['changes', 'approval', 'status'].includes(target)) {
      state.view = 'adminAccounts'
      state.adminAccountsTab = target
      state.superEditUser = ''
      state.superEditForm = null
      state.superEditMessage = null
      state.adminAccountsPane = 'operations'
      state.adminHistoryBatchMode = false
      state.adminHistorySelected = []
      state.superUserBatchMode = false
      state.superUserSelected = []
      state.navCollapsed.accounts = false
    } else if (target === 'dataExport') {
      state.view = 'dataExport'
      state.exportTab = 'students'
      state.exportMessage = null
      state.navCollapsed.export = false
    } else if (target === 'dataAudit') {
      state.view = 'dataAudit'
      state.dataAuditTab = adminGoto.dataset.adminGotoTab || 'accounts'
      state.dataAuditView = ''
      state.dataAuditDetail = null
      state.dataAuditAccountView = ''
      state.dataAuditAccountDetail = null
      state.auditSection = 'overview'
      state.auditSectionData = null
      state.auditSectionError = ''
      state.auditItem = null
      state.auditItemError = ''
      state.auditItemLoading = false
      state.navCollapsed.dataAudit = false
    } else if (target === 'communityAdmin') {
      state.view = 'communityAdmin'
      state.navCollapsed.community = false
    }
    render()
    return
  }
  const communityNoticeClose = event.target.closest('[data-community-notice-close]')
  if (communityNoticeClose) { state.communityNotice = null; render(); return }
  const communityComposeToggle = event.target.closest('[data-community-compose-toggle]')
  if (communityComposeToggle) { state.communityComposerOpen = !state.communityComposerOpen; state.communityComposerError = ''; render(); return }
  const communityComposeClose = event.target.closest('[data-community-compose-close]')
  if (communityComposeClose) { state.communityComposerOpen = false; state.communityComposerError = ''; render(); return }
  const communityMediaRemove = event.target.closest('[data-community-compose-media-remove]')
  if (communityMediaRemove) {
    const index = Number(communityMediaRemove.dataset.communityComposeMediaRemove)
    if (Number.isInteger(index)) state.communityComposer.media.splice(index, 1)
    render()
    return
  }
  const communityComposeSubmit = event.target.closest('[data-community-compose-submit]')
  if (communityComposeSubmit) { submitCommunityPost(); return }
  const communityLike = event.target.closest('[data-community-like]')
  if (communityLike) { toggleCommunityPostLike(communityLike.dataset.communityLike); return }
  const communityCommentsToggle = event.target.closest('[data-community-comments-toggle]')
  if (communityCommentsToggle) { toggleCommunityComments(communityCommentsToggle.dataset.communityCommentsToggle); return }
  const communityShare = event.target.closest('[data-community-share]')
  if (communityShare) { shareCommunityPost(communityShare.dataset.communityShare); return }
  const communityCommentLike = event.target.closest('[data-community-comment-like]')
  if (communityCommentLike) { toggleCommunityCommentLike(communityCommentLike.dataset.communityCommentLike, communityCommentLike.dataset.communityCommentPost); return }
  const communityCommentDelete = event.target.closest('[data-community-comment-delete]')
  if (communityCommentDelete) { requestCommunityCommentDelete(communityCommentDelete.dataset.communityCommentDelete, communityCommentDelete.dataset.communityCommentPost); return }
  const communityCommentSubmit = event.target.closest('[data-community-comment-submit]')
  if (communityCommentSubmit) { submitCommunityComment(communityCommentSubmit.dataset.communityCommentSubmit); return }
  const communityReview = event.target.closest('[data-community-review]')
  if (communityReview) { requestCommunityReview(communityReview.dataset.communityReview, communityReview.dataset.communityReviewAction); return }
  const communityRemove = event.target.closest('[data-community-remove]')
  if (communityRemove) { requestCommunityRemove(communityRemove.dataset.communityRemove); return }
  const communityRestore = event.target.closest('[data-community-restore]')
  if (communityRestore) { restoreCommunityPostAction(communityRestore.dataset.communityRestore); return }
  const communityFeedRefresh = event.target.closest('[data-community-feed-refresh]')
  if (communityFeedRefresh) { state.communityFeed.items = null; loadCommunityPosts('community', true); return }
  const communityMineRefresh = event.target.closest('[data-community-mine-refresh]')
  if (communityMineRefresh) { state.communityMine.items = null; loadCommunityPosts('communityMine', true); return }
  const communityAdminRefresh = event.target.closest('[data-community-admin-refresh]')
  if (communityAdminRefresh) { state.communityAdmin.items = null; loadCommunityPosts('communityAdmin', true); return }
  const communityPageButton = event.target.closest('[data-community-page]')
  if (communityPageButton) {
    const viewMap = { feed: 'community', mine: 'communityMine', admin: 'communityAdmin' }
    const view = viewMap[communityPageButton.dataset.communityPage]
    const target = view === 'community' ? state.communityFeed : view === 'communityMine' ? state.communityMine : state.communityAdmin
    const pages = target.totalPages || 1
    const current = target.page || 1
    const action = communityPageButton.dataset.communityPageValue
    const next = action === 'first' ? 1 : action === 'last' ? pages : action === 'prev' ? Math.max(1, current - 1) : Math.min(pages, current + 1)
    target.page = next
    target.items = null
    loadCommunityPosts(view, true)
    return
  }
  const communityFocusClear = event.target.closest('[data-community-focus-clear]')
  if (communityFocusClear) {
    state.communityFocusId = ''
    const url = new URL(location.href)
    url.searchParams.delete('post')
    history.replaceState(null, '', url.toString())
    state.communityFeed.page = 1
    state.communityFeed.items = null
    loadCommunityPosts('community', true)
    return
  }
  const communitySettingsSave = event.target.closest('[data-community-settings-save]')
  if (communitySettingsSave) { saveCommunitySettingsForm(); return }
  const communityAdminReset = event.target.closest('[data-community-admin-reset]')
  if (communityAdminReset) {
    state.communityAdminFilter = { status: 'pending', kind: 'all', authorAccountId: '', pageSize: state.communityAdminFilter?.pageSize || 10 }
    state.communityAdmin.page = 1
    state.communityAdmin.items = null
    loadCommunityPosts('communityAdmin', true)
    return
  }
  const accountAvatarPreview = event.target.closest('[data-account-avatar-preview]')
  if (accountAvatarPreview) { openAccountAvatarPreview(); return }
  const accountSecurityEmail = event.target.closest('[data-account-security-email]')
  if (accountSecurityEmail) { openAccountSecurityModal('email'); return }
  const accountSecurityPassword = event.target.closest('[data-account-security-password]')
  if (accountSecurityPassword) { openAccountSecurityModal('password'); return }
  const accountSecurityDelete = event.target.closest('[data-account-security-delete]')
  if (accountSecurityDelete) { openAccountSecurityModal('delete'); return }
  const accountEdit = event.target.closest('[data-account-edit]')
  if (accountEdit) {
    state.accountEditing = true
    state.accountForm = accountFormFromUser(state.account)
    state.accountNotice = null
    render()
    return
  }
  const accountEditCancel = event.target.closest('[data-account-edit-cancel]')
  if (accountEditCancel) {
    state.accountEditing = false
    state.accountForm = accountFormFromUser(state.account)
    state.accountNotice = null
    render()
    return
  }
  const accountAvatarPick = event.target.closest('[data-account-avatar-pick]')
  if (accountAvatarPick) { document.getElementById('account-avatar-file')?.click(); return }
  const accountAvatarRemove = event.target.closest('[data-account-avatar-remove]')
  if (accountAvatarRemove) {
    if (!state.accountForm) state.accountForm = accountFormFromUser(state.account)
    state.accountForm.avatar = ''
    state.accountForm.avatarCrop = null
    state.accountNotice = { text: '头像已移除，点击「保存资料」后生效', error: false }
    render()
    return
  }
  const exportStudentRemove = event.target.closest('[data-export-student-remove]')
  if (exportStudentRemove) {
    const next = new Set(selectedExportStudentIds())
    next.delete(String(exportStudentRemove.dataset.exportStudentRemove || ''))
    state.exportStudentSelected = [...next]
    updateExportStudentsUi()
    return
  }
  const exportQuestionsAll = event.target.closest('[data-export-questions-all]')
  if (exportQuestionsAll) { toggleAllExportQuestions(); return }
  const exportQuestionRemove = event.target.closest('[data-export-question-remove]')
  if (exportQuestionRemove) {
    const next = new Set((state.exportQuestionSelected || []).map(String))
    next.delete(String(exportQuestionRemove.dataset.exportQuestionRemove || ''))
    state.exportQuestionSelected = [...next]
    updateExportQuestionsUi()
    return
  }
  const exportPickRemove = event.target.closest('[data-export-pick-remove]')
  if (exportPickRemove) {
    const kind = exportPickRemove.dataset.exportPickRemove
    const key = exportPickStateKey(kind)
    if (key) {
      const next = new Set((state[key] || []).map(String))
      next.delete(String(exportPickRemove.value || ''))
      state[key] = [...next]
      updateExportPickUi(kind)
    }
    return
  }
  const exportStudentsStart = event.target.closest('[data-export-students-start]')
  if (exportStudentsStart) { startStudentRecordsExport(); return }
  const exportStudentsAll = event.target.closest('[data-export-students-all]')
  if (exportStudentsAll) { toggleAllExportStudents(); return }
  const exportTab = event.target.closest('[data-export-tab]')
  if (exportTab) { state.exportTab = exportTab.dataset.exportTab; state.exportMessage = null; render(); return }
  const wrongReset = event.target.closest('[data-wrong-reset]')
  if (wrongReset) { state.exportWrongFilter = defaultWrongFilter(); render(); return }
  const exportPickAll = event.target.closest('[data-export-pick-all]')
  if (exportPickAll) { toggleAllExportPicks(exportPickAll.dataset.exportPickAll); return }
  const exportPickStart = event.target.closest('[data-export-pick-start]')
  if (exportPickStart) { startExportPick(exportPickStart.dataset.exportPickStart); return }
  const wrongStart = event.target.closest('[data-export-wrong-start]')
  if (wrongStart) { startWrongExport(); return }
  const wrongTransfer = event.target.closest('[data-export-wrong-transfer]')
  if (wrongTransfer) { startWrongTransfer(); return }
  const dataAuditAccount = event.target.closest('[data-data-audit-account]')
  if (dataAuditAccount) { openAuditAccount(dataAuditAccount.dataset.dataAuditAccount); return }
  const dataAuditView = event.target.closest('[data-data-audit-view]')
  if (dataAuditView) { openAuditArchive(dataAuditView.dataset.dataAuditView); return }
  const dataAuditBack = event.target.closest('[data-data-audit-back]')
  if (dataAuditBack) {
    closeAuditDetail()
    return
  }
  const auditSectionReload = event.target.closest('[data-audit-section-reload]')
  if (auditSectionReload) {
    if (!state.dataAuditAccountView && !state.dataAuditView) loadAuditSection('overview')
    else loadAuditSection(state.auditSection)
    return
  }
  const auditSectionButton = event.target.closest('[data-audit-section]')
  if (auditSectionButton) {
    const section = auditSectionButton.dataset.auditSection
    if (section && !state.auditSectionLoading) {
      state.auditSection = section
      state.auditSectionData = null
      state.auditSectionError = ''
      state.auditItem = null
      state.auditItemError = ''
      state.auditItemLoading = false
      loadAuditSection(section)
    }
    return
  }
  const auditItemOpen = event.target.closest('[data-audit-item-open]')
  if (auditItemOpen) { openAuditItem(auditItemOpen.dataset.auditItemSection, auditItemOpen.dataset.auditItemOpen); return }
  const auditItemBack = event.target.closest('[data-audit-item-back]')
  if (auditItemBack) { closeAuditItem(); return }
  const auditListRefresh = event.target.closest('[data-audit-list-refresh]')
  if (auditListRefresh) { loadAuditList(true); return }
  const auditGlobalRefresh = event.target.closest('[data-audit-global-refresh]')
  if (auditGlobalRefresh) { loadAuditGlobalLogs(true); return }
  const auditArchiveRefresh = event.target.closest('[data-audit-archive-refresh]')
  if (auditArchiveRefresh) { loadDataAudits(true); return }
  const auditDetailRefresh = event.target.closest('[data-audit-detail-refresh]')
  if (auditDetailRefresh) { loadAuditSection(state.auditSection); return }
  const auditSearch = event.target.closest('[data-audit-search]')
  if (auditSearch) {
    const kind = auditSearch.dataset.auditSearch
    if (kind === 'list') { state.auditList.page = 1; loadAuditList(true) }
    else if (kind === 'global') { state.auditGlobalLogs.page = 1; loadAuditGlobalLogs(true) }
    else if (kind === 'archive') { state.auditArchiveFilter.page = 1; render() }
    else if (kind === 'section') { state.auditSectionData = null; auditSectionFilter(state.auditSection).page = 1; loadAuditSection(state.auditSection) }
    return
  }
  const auditReset = event.target.closest('[data-audit-reset]')
  if (auditReset) {
    const kind = auditReset.dataset.auditReset
    if (kind === 'list') {
      state.auditListFilter = defaultAuditListFilter()
      state.auditList.page = 1
      loadAuditList(true)
    } else if (kind === 'global') {
      state.auditGlobalFilter = defaultAuditGlobalFilter()
      state.auditGlobalLogs.page = 1
      loadAuditGlobalLogs(true)
    } else if (kind === 'archive') {
      state.auditArchiveFilter = defaultAuditArchiveFilter()
      render()
    } else if (kind === 'section') {
      state.auditSectionFilters[state.auditSection] = defaultAuditSectionFilter(state.auditSection)
      state.auditSectionData = null
      loadAuditSection(state.auditSection)
    }
    return
  }
  const auditPageButton = event.target.closest('[data-audit-page]')
  if (auditPageButton) {
    const attr = auditPageButton.dataset.auditPage
    const action = auditPageButton.dataset.auditPageValue
    const target = attr === 'list' ? state.auditList : attr === 'global' ? state.auditGlobalLogs : state.auditSectionData
    if (!target) return
    const pages = target.totalPages || 1
    const page = target.page || 1
    const next = action === 'first' ? 1 : action === 'last' ? pages : action === 'prev' ? Math.max(1, page - 1) : Math.min(pages, page + 1)
    if (attr === 'list') { state.auditList.page = next; loadAuditList(true) }
    else if (attr === 'global') { state.auditGlobalLogs.page = next; loadAuditGlobalLogs(true) }
    else { auditSectionFilter(state.auditSection).page = next; state.auditSectionData = null; loadAuditSection(state.auditSection) }
    return
  }
  const auditArchivePage = event.target.closest('[data-audit-archive-page]')
  if (auditArchivePage) {
    const filtered = filteredAuditArchives()
    const pages = Math.max(1, Math.ceil(filtered.length / (Number(state.auditArchiveFilter.pageSize) || 10)))
    const current = Number(state.auditArchiveFilter.page) || 1
    const action = auditArchivePage.dataset.auditArchivePage
    state.auditArchiveFilter.page = action === 'first' ? 1 : action === 'last' ? pages : action === 'prev' ? Math.max(1, current - 1) : Math.min(pages, current + 1)
    render()
    return
  }
  const exportSelectAll = event.target.closest('[data-export-select-all]')
  if (exportSelectAll) { toggleAllExportChoices(exportSelectAll.dataset.exportSelectAll); return }
  const exportFieldsAll = event.target.closest('[data-export-fields-all]')
  if (exportFieldsAll) { toggleAllExportFields(); return }
  const exportFilterClear = event.target.closest('[data-export-filter-clear]')
  if (exportFilterClear) { state.exportQuery = ''; state.exportCardType = 'all'; state.exportGradeFilter = 'all'; state.exportGroupFilter = 'all'; render(); return }
  const exportClear = event.target.closest('[data-export-clear]')
  if (exportClear) {
    state.exportStudents = []
    state.exportCards = []
    state.exportPapers = []
    state.exportReports = []
    state.exportMessage = null
    render()
    return
  }
  const exportStart = event.target.closest('[data-export-start]')
  if (exportStart) { startExportPackage(); return }
  const transferStart = event.target.closest('[data-transfer-start]')
  if (transferStart) { startDirectTransfer(); return }
  const exportImportPick = event.target.closest('[data-export-import-pick]')
  if (exportImportPick) { document.getElementById('export-import-file')?.click(); return }
  const historyModeButton = event.target.closest('[data-history-mode]')
  if (historyModeButton) {
    state.historyMode = historyModeButton.dataset.historyMode === 'export' ? 'export' : 'import'
    render()
    return
  }
  const historyRefresh = event.target.closest('[data-history-refresh]')
  if (historyRefresh) {
    if (state.historyMode === 'export') loadExportHistory(true)
    else loadImportHistory(true)
    return
  }
  const exportRetry = event.target.closest('[data-export-retry]')
  if (exportRetry) { state.exportCatalogError = ''; render(); loadExportCatalog(true); return }
  const accountRetry = event.target.closest('[data-account-retry]')
  if (accountRetry) {
    loadAccount()
    return
  }
  const adminRequestReset = event.target.closest('[data-admin-request-reset]')
  if (adminRequestReset) {
    state.adminRequestHistoryFilter = { accountId: '', dateFrom: '', dateTo: '' }
    state.adminRequestHistoryPage = 1
    loadAdminAccountRequests(true)
    return
  }
  const adminRequestPendingReset = event.target.closest('[data-admin-request-pending-reset]')
  if (adminRequestPendingReset) {
    state.adminRequestPendingFilter = { accountId: '', dateFrom: '', dateTo: '' }
    state.adminRequestPendingPage = 1
    loadAdminAccountRequests(true)
    return
  }
  const superUserReset = event.target.closest('[data-super-user-reset]')
  if (superUserReset) {
    state.superUserFilter = { accountId: '', createdFrom: '', createdTo: '' }
    state.superUserPage = 1
    loadSuperUsers(true)
    return
  }
  const superApprovalReset = event.target.closest('[data-super-approval-reset]')
  if (superApprovalReset) {
    state.superPendingFilter = { accountId: '', createdFrom: '', createdTo: '' }
    loadSuperUsers(true)
    return
  }
  const superRejectedReset = event.target.closest('[data-super-rejected-reset]')
  if (superRejectedReset) {
    state.superRejectedFilter = { accountId: '', createdFrom: '', createdTo: '' }
    loadSuperUsers(true)
    return
  }
  const adminAccountPaneButton = event.target.closest('[data-admin-account-pane]')
  if (adminAccountPaneButton) {
    const pane = adminAccountPaneButton.dataset.adminAccountPane === 'information' ? 'information' : 'operations'
    if (state.adminAccountsPane !== pane) {
      state.adminAccountsPane = pane
      state.adminHistoryBatchMode = false
      state.adminHistorySelected = []
      state.superUserBatchMode = false
      state.superUserSelected = []
      state.superEditUser = ''
      state.superEditForm = null
      state.superEditMessage = null
      render()
    }
    return
  }
  const adminHistoryBatchToggle = event.target.closest('[data-admin-history-batch-toggle]')
  if (adminHistoryBatchToggle) {
    state.adminHistoryBatchMode = true
    state.adminHistorySelected = []
    render()
    return
  }
  const adminHistoryBatchExit = event.target.closest('[data-admin-history-batch-exit]')
  if (adminHistoryBatchExit) {
    state.adminHistoryBatchMode = false
    state.adminHistorySelected = []
    render()
    return
  }
  const superUserBatchToggle = event.target.closest('[data-super-user-batch-toggle]')
  if (superUserBatchToggle) {
    state.superUserBatchMode = true
    state.superUserSelected = []
    render()
    return
  }
  const superUserBatchExit = event.target.closest('[data-super-user-batch-exit]')
  if (superUserBatchExit) {
    state.superUserBatchMode = false
    state.superUserSelected = []
    render()
    return
  }
  const superUserBatchEnter = event.target.closest('[data-super-user-batch-enter]')
  if (superUserBatchEnter) {
    state.adminAccountsPane = 'information'
    state.superUserBatchMode = true
    state.superUserSelected = []
    state.superEditUser = ''
    state.superEditForm = null
    state.superEditMessage = null
    render()
    return
  }
  const adminHistoryDeleteSelected = event.target.closest('[data-admin-history-delete-selected]')
  if (adminHistoryDeleteSelected) {
    const ids = [...(state.adminHistorySelected || [])]
    if (!ids.length) return
    openConfirmDialog({
      title: '批量删除申请记录',
      message: `确定删除选中的 ${ids.length} 条已处理申请记录吗？只删除这些记录，不影响账号本身或其他记录。`,
      confirmLabel: '批量删除',
      onConfirm: async () => { await deleteAdminAccountRequestsBatch(ids) },
    })
    return
  }
  const adminHistoryClearSelection = event.target.closest('[data-admin-history-clear-selection]')
  if (adminHistoryClearSelection) {
    state.adminHistorySelected = []
    render()
    return
  }
  const superUserDeleteSelected = event.target.closest('[data-super-user-delete-selected]')
  if (superUserDeleteSelected) {
    const ids = [...(state.superUserSelected || [])]
    if (!ids.length) return
    openConfirmDialog({
      title: '批量注销账号',
      message: `确定注销选中的 ${ids.length} 个账号吗？注销前会把每个账号的工作区数据归档到“数据审计”，然后移除账号；操作不可恢复。`,
      confirmLabel: '批量注销',
      onConfirm: async () => { await deleteSuperUsersBatch(ids) },
    })
    return
  }
  const superUserClearSelection = event.target.closest('[data-super-user-clear-selection]')
  if (superUserClearSelection) {
    state.superUserSelected = []
    render()
    return
  }
  const adminRequestPageButton = event.target.closest('[data-admin-request-page]')
  if (adminRequestPageButton) {
    const scope = adminRequestPageButton.dataset.adminRequestScope === 'history' ? 'history' : 'pending'
    const action = adminRequestPageButton.dataset.adminRequestPage
    const current = scope === 'history' ? (state.adminRequestHistoryPage || 1) : (state.adminRequestPendingPage || 1)
    const pages = scope === 'history' ? (state.adminRequestHistoryPages || 1) : (state.adminRequestPendingPages || 1)
    const next = action === 'first' ? 1 : action === 'last' ? pages : action === 'prev' ? Math.max(1, current - 1) : Math.min(pages, current + 1)
    if (scope === 'history') state.adminRequestHistoryPage = next
    else state.adminRequestPendingPage = next
    loadAdminAccountRequests(true, { soft: true })
    return
  }
  const superUserPageButton = event.target.closest('[data-super-user-page]')
  if (superUserPageButton) {
    const action = superUserPageButton.dataset.superUserPage
    const current = state.superUserPage || 1
    const pages = state.superUserTotalPages || 1
    state.superUserPage = action === 'first' ? 1 : action === 'last' ? pages : action === 'prev' ? Math.max(1, current - 1) : Math.min(pages, current + 1)
    loadSuperUsers(true, { soft: true })
    return
  }
  const superUserReview = event.target.closest('[data-super-user-review]')
  if (superUserReview) {
    reviewAccount(superUserReview.dataset.superUserReview, superUserReview.dataset.superReviewAction)
    return
  }
  const adminRequestReview = event.target.closest('[data-admin-request-review]')
  if (adminRequestReview) {
    requestReviewAdminAccountRequest(adminRequestReview.dataset.adminRequestReview, adminRequestReview.dataset.adminRequestAction)
    return
  }
  const adminRequestDelete = event.target.closest('[data-admin-request-delete]')
  if (adminRequestDelete) {
    const requestId = adminRequestDelete.dataset.adminRequestDelete
    const request = (state.adminAccountRequests || []).find(item => item.id === requestId)
    if (request) {
      const who = request.user?.displayName || (request.accountId ? `账号 ${request.accountId}` : '该账号')
      openConfirmDialog({
        title: '删除申请记录',
        message: `确定删除「${who}」的${accountRequestTypeText(request.type)}申请记录吗？只删除这条记录，不影响账号本身或其他记录。`,
        confirmLabel: '删除记录',
        onConfirm: async () => { await deleteAdminAccountRequest(requestId) },
      })
    }
    return
  }
  const superUserEdit = event.target.closest('[data-super-user-edit]')
  if (superUserEdit) {
    openSuperUserEdit(superUserEdit.dataset.superUserEdit)
    return
  }
  const superUserDelete = event.target.closest('[data-super-user-delete]')
  if (superUserDelete) {
    requestDeleteSuperUser(superUserDelete.dataset.superUserDelete)
    return
  }
  const superUserCancel = event.target.closest('[data-super-user-cancel]')
  if (superUserCancel) {
    state.superEditUser = ''
    state.superEditForm = null
    state.superEditMessage = null
    render()
    return
  }
  const reviewButton = event.target.closest('[data-admin-review]')
  if (reviewButton) {
    reviewAccount(reviewButton.dataset.adminReview, reviewButton.dataset.adminAction)
    return
  }
  const identitySend = event.target.closest('[data-identity-send]')
  if (identitySend) {
    sendIdentityCode(identitySend.dataset.identitySend)
    return
  }
  const identityVerify = event.target.closest('[data-identity-verify]')
  if (identityVerify) {
    verifyIdentityCode(identityVerify.dataset.identityVerify)
    return
  }
  const historyClear = event.target.closest('[data-history-clear]')
  if (historyClear) {
    const scope = historyClear.dataset.historyClear === 'paper' ? 'paper' : 'report'
    if (scope === 'paper') {
      state.paperHistoryQuery = ''
      state.paperHistoryDateFrom = ''
      state.paperHistoryDateTo = ''
    } else {
      state.reportHistoryQuery = ''
      state.reportHistoryDateFrom = ''
      state.reportHistoryDateTo = ''
    }
    render()
    return
  }
  const profileRetry = event.target.closest('[data-student-profile-retry]')
  if (profileRetry) {
    loadStudentProfileAnalyses(profileRetry.dataset.studentProfileRetry, { force: true })
    return
  }
  const profileSelect = event.target.closest('[data-student-profile-select]')
  if (profileSelect) {
    selectStudentProfileAnalysis(profileSelect.dataset.studentProfileName, profileSelect.dataset.studentProfileSelect)
    return
  }
  const profileViewerOpen = event.target.closest('[data-profile-viewer-open]')
  if (profileViewerOpen) {
    openStudentProfileViewer(profileViewerOpen.dataset.profileViewerName, profileViewerOpen.dataset.profileViewerOpen)
    return
  }
  const profileViewerPreview = event.target.closest('[data-profile-viewer-preview]')
  if (profileViewerPreview) {
    openStudentProfileViewerPreview(profileViewerPreview.dataset.profileViewerPreview)
    return
  }
  const profileDelete = event.target.closest('[data-student-profile-delete]')
  if (profileDelete) {
    requestDeleteStudentProfileAnalysis(profileDelete.dataset.studentProfileName, profileDelete.dataset.studentProfileDelete)
    return
  }
  const gradeButton = event.target.closest('[data-edit-student-grade]')
  if (gradeButton) {
    openStudentGradeEditor(gradeButton.dataset.editStudentGrade)
    return
  }
  const studentAiButton = event.target.closest('[data-ai-student-profile]')
  if (studentAiButton) {
    openAiRunModal('student_profile', { studentName: studentAiButton.dataset.aiStudentProfile, label: `${studentAiButton.dataset.aiStudentProfile} · 学生画像` }, '学生画像 AI 分析')
    return
  }
  if (event.target.closest('[data-report-all]')) {
    const candidates = reportCandidates()
    const selected = new Set(state.reportSelected)
    const allSelected = candidates.length && candidates.every(card => selected.has(card.relPath))
    state.reportSelected = allSelected ? [] : candidates.map(card => card.relPath)
    render()
    return
  }
  if (event.target.closest('[data-report-generate]')) {
    const student = reportStudentData()
    const candidates = reportCandidates()
    const selected = new Set(state.reportSelected)
    const cards = candidates.filter(card => selected.has(card.relPath))
    if (!student || !cards.length) return
    const start = state.reportRange === 'all' ? String(cards[cards.length - 1]?.date || '') : reportCutoff(state.reportRange)
    const end = localDateValue()
    const rangeLabel = state.reportRange === 'all' ? '全部时间' : `最近 ${state.reportRange} 天`
    openAiRunModal('report', { label: `${student.name} · ${rangeLabel}`, studentName: student.name, grade: student.grade, cards, start, end }, '生成报告')
    return
  }
  if (event.target.closest('[data-report-edit]')) { openReportEditor(); return }
  if (event.target.closest('[data-report-save]')) { saveReportToLibrary(); return }
  if (event.target.closest('[data-report-export]')) { exportReportPdf(); return }
  if (event.target.closest('[data-report-saved-retry]')) { loadSavedReports(true); return }
  const savedReportButton = event.target.closest('[data-report-load]')
  if (savedReportButton) { loadSavedReport(savedReportButton.dataset.reportLoad); return }
  const savedReportEditButton = event.target.closest('[data-report-edit-saved]')
  if (savedReportEditButton) { loadSavedReport(savedReportEditButton.dataset.reportEditSaved, { edit: true }); return }
  const savedReportExportButton = event.target.closest('[data-report-export-saved]')
  if (savedReportExportButton) { loadSavedReport(savedReportExportButton.dataset.reportExportSaved, { export: true }); return }
  const reportDeleteButton = event.target.closest('[data-report-delete]')
  if (reportDeleteButton) { requestDeleteSavedReport(reportDeleteButton.dataset.reportDelete); return }
  const bankSortButton = event.target.closest('[data-bank-sort]')
  if (bankSortButton) {
    const direction = bankSortButton.dataset.bankSort === 'asc' ? 'asc' : 'desc'
    if (state.bankSort !== direction) {
      state.bankSort = direction
      state.errorPage = 1
      render()
    }
    return
  }
  if (event.target.closest('[data-review-toggle]')) {
    event.preventDefault()
    event.stopPropagation()
    state.reviewEdit = !state.reviewEdit
    render()
    return
  }
  const reviewStep = event.target.closest('[data-review-step]')
  if (reviewStep) {
    event.preventDefault()
    event.stopPropagation()
    changeReviewCount(reviewStep.dataset.reviewPath, Number(reviewStep.dataset.reviewStep), reviewStep)
    return
  }
  const gradeTab = event.target.closest('[data-intake-grade]')
  if (gradeTab) {
    state.intakeGradeFilter = gradeTab.dataset.intakeGrade
    render()
    return
  }
  const studentPick = event.target.closest('[data-intake-student-pick]')
  if (studentPick) {
    state.intakeStudent = studentPick.dataset.intakeStudentPick
    state.intakeTopicId = ''
    state.intakeTopic = ''
    state.intakePoint = ''
    state.intakeError = ''
    render()
    return
  }
  if (event.target.closest('[data-new-student]')) {
    openNewStudentModal()
    return
  }
  const aiTab = event.target.closest('[data-ai-prompt-tab]')
  if (aiTab) {
    state.aiPromptTab = aiTab.dataset.aiPromptTab
    const available = (state.aiPrompts?.standards || []).filter(standard => (
      standard.scenario === state.aiPromptTab || standard.scenario === 'all'
    ))
    state.aiStandardId = state.aiPrompts?.scenarioDefaults?.[state.aiPromptTab] || available[0]?.id || ''
    state.aiStandardSearch = ''
    state.aiStandardEditing = false
    state.aiStandardViewing = false
    state.aiOutlineSearch = ''
    state.aiOutlineEditing = false
    state.aiOutlineViewing = false
    state.aiOutlineId = ''
    render()
    return
  }
  if (event.target.closest('[data-ai-reset-global]')) {
    const standard = (state.aiPrompts?.standards || []).find(item => item.id === state.aiStandardId)
    if (standard?.isDefault) standard.value = standard.default
    markAiPromptsDirty()
    render()
    return
  }
  if (event.target.closest('[data-ai-new-standard]')) { openAiStandardModal(); return }
  if (event.target.closest('[data-ai-restore-standards]')) { restoreAiDefaultStandards(); return }
  if (event.target.closest('[data-ai-preview-toggle]')) {
    state.aiSettingsPreviewOpen = !state.aiSettingsPreviewOpen
    render()
    return
  }
  if (event.target.closest('[data-ai-scenario-default-apply]')) {
    const picker = document.querySelector('[data-ai-scenario-default-pick]')
    if (picker) setAiScenarioDefault(state.aiPromptTab, picker.value)
    return
  }
  const standardCard = event.target.closest('[data-ai-standard-view]')
  if (standardCard && !event.target.closest('button')) {
    state.aiStandardId = standardCard.dataset.aiStandardView
    state.aiStandardViewing = true
    state.aiStandardEditing = false
    render()
    return
  }
  const standardSelect = event.target.closest('[data-ai-standard-select]')
  if (standardSelect) {
    state.aiStandardId = standardSelect.dataset.aiStandardSelect
    state.aiStandardEditing = true
    state.aiStandardViewing = false
    render()
    return
  }
  if (event.target.closest('[data-ai-standard-view-close]')) {
    state.aiStandardViewing = false
    render()
    return
  }
  if (event.target.closest('[data-ai-standard-edit-close]')) {
    state.aiStandardEditing = false
    render()
    return
  }
  const outlineCard = event.target.closest('[data-ai-outline-view]')
  if (outlineCard && !event.target.closest('button')) {
    state.aiOutlineId = outlineCard.dataset.aiOutlineView
    state.aiOutlineViewing = true
    state.aiOutlineEditing = false
    render()
    return
  }
  const outlineEdit = event.target.closest('[data-ai-outline-edit]')
  if (outlineEdit) {
    state.aiOutlineEditing = true
    state.aiOutlineViewing = false
    state.aiOutlineId = outlineEdit.dataset.aiOutlineEdit
    render()
    return
  }
  if (event.target.closest('[data-ai-outline-view-close]')) {
    state.aiOutlineViewing = false
    render()
    return
  }
  if (event.target.closest('[data-ai-outline-edit-close]')) {
    state.aiOutlineEditing = false
    render()
    return
  }
  if (event.target.closest('[data-ai-outline-save]')) { saveAiOutlineInline(); return }
  if (event.target.closest('[data-ai-restore-default-outline]')) { restoreAiDefaultOutline(); return }
  const outlineDelete = event.target.closest('[data-ai-outline-delete]')
  if (outlineDelete) {
    const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
    const outline = scenario?.templates?.find(item => item.id === outlineDelete.dataset.aiOutlineDelete)
    if (outline) {
      if (outline.id === 'default') openAiDeleteModal({ type: 'outline-default' })
      else openAiDeleteModal({ type: 'template', id: outline.id, name: outline.name })
    }
    return
  }
  if (event.target.closest('[data-ai-save-standard]')) { saveAiCurrentStandard(); return }
  const standardDelete = event.target.closest('[data-ai-delete-standard]')
  if (standardDelete) {
    const standard = (state.aiPrompts?.standards || []).find(item => item.id === standardDelete.dataset.aiDeleteStandard)
    if (standard) openAiDeleteModal({ type: 'standard', id: standard.id, name: standard.name, builtin: Boolean(standard.isDefault) })
    return
  }
  if (event.target.closest('[data-ai-reset-scenario]')) {
    const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
    if (scenario?.defaultPrompt) scenario.prompt = scenario.defaultPrompt
    markAiPromptsDirty()
    render()
    return
  }
  if (event.target.closest('[data-ai-save-prompts]')) { saveAiPromptSettings(); return }
  if (event.target.closest('[data-ai-reset-all]')) { openAiDeleteModal({ type: 'reset-prompts' }); return }
  if (event.target.closest('[data-ai-config-new]')) {
    resetAiConfigDraft()
    state.aiConfigCreating = true
    state.aiConfigEditing = true
    state.aiSettingsError = ''
    state.aiSettingsMessage = ''
    render()
    return
  }
  if (event.target.closest('[data-ai-config-cancel]')) {
    applyAiConfigDraft(state.aiSettings?.configs || [], state.aiSettings?.activeConfigId || '')
    state.aiSettingsError = ''
    state.aiSettingsMessage = ''
    render()
    return
  }
  const configEdit = event.target.closest('[data-ai-config-edit]')
  if (configEdit) { selectAiConfigDraft(configEdit.dataset.aiConfigEdit); return }
  const configActivate = event.target.closest('[data-ai-config-activate]')
  if (configActivate) { activateAiConfig(configActivate.dataset.aiConfigActivate); return }
  const configDelete = event.target.closest('[data-ai-config-delete]')
  if (configDelete) {
    const config = (state.aiSettings?.configs || []).find(item => item.id === configDelete.dataset.aiConfigDelete)
    if (config) openAiDeleteModal({ type: 'config', id: config.id, name: config.name })
    return
  }
  if (event.target.closest('[data-ai-new-template]')) { openAiTemplateEditor(state.aiPromptTab); return }
  const editTemplate = event.target.closest('[data-ai-edit-template]')
  if (editTemplate) { openAiTemplateEditor(state.aiPromptTab, editTemplate.dataset.aiEditTemplate); return }
  const deleteTemplate = event.target.closest('[data-ai-delete-template]')
  if (deleteTemplate) {
    const scenario = state.aiPrompts?.scenarios?.[state.aiPromptTab]
    const template = scenario?.templates?.find(item => item.id === deleteTemplate.dataset.aiDeleteTemplate)
    if (template) openAiDeleteModal({ type: 'template', id: template.id, name: template.name })
    return
  }
  if (event.target.closest('[data-ai-back]')) { state.view = 'report'; render(); return }
  if (event.target.closest('[data-ai-retry]')) { loadAiSettings(); return }
  if (event.target.closest('[data-ai-save]')) { saveAiSettings(); return }
  if (event.target.closest('[data-ai-test]')) { testAiConnection(); return }
  if (event.target.closest('[data-ai-clear]')) { openAiDeleteModal({ type: 'clear-configs' }); return }
  const intakeKindButton = event.target.closest('[data-intake-kind]')
  if (intakeKindButton) {
    if (setIntakeKind(intakeKindButton.dataset.intakeKind)) render()
    return
  }
  if (event.target.closest('[data-intake-reload]')) { loadTaxonomy(); return }
  if (event.target.closest('[data-intake-analyze]')) { analyzeIntake(); return }
  if (event.target.closest('[data-intake-save]')) { saveIntake(); return }
  if (event.target.closest('[data-intake-reset]') || event.target.closest('[data-intake-again]')) { resetIntake(); return }
  if (event.target.closest('[data-intake-remove-image]')) { state.intakeImage = ''; render(); return }
  if (event.target.closest('[data-intake-remove-answer-image]')) { state.intakeAnswerImage = ''; render(); return }
  if (event.target.closest('[data-intake-view]')) {
    if (state.intakeSaved?.kind === 'similar') {
      state.view = 'recent'
      state.bankType = 'similar'
      state.errorPage = 1
      state.query = ''
      state.selectedStudent = ''
      render()
      return
    }
    state.view = 'students'
    state.selectedStudent = state.intakeStudent
    render()
    return
  }
  const helpTarget = event.target.closest('[data-help-target]')
  if (helpTarget) {
    state.helpActive = helpTarget.dataset.helpTarget
    document.querySelectorAll('[data-help-target]').forEach(button => {
      button.dataset.active = button.dataset.helpTarget === state.helpActive ? 'true' : 'false'
    })
    document.getElementById(helpTarget.dataset.helpTarget)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    return
  }
  const helpOpen = event.target.closest('[data-help-open]')
  if (helpOpen) {
    const targetId = helpOpen.dataset.helpOpen
    state.helpQuery = ''
    state.helpActive = targetId
    render()
    requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ block: 'start' })
      scheduleHelpSpy()
    })
    return
  }
  if (event.target.closest('[data-compose-recommend]')) {
    recommendCompose()
    return
  }
  if (event.target.closest('[data-compose-save]')) {
    saveComposePaper()
    return
  }
  if (event.target.closest('[data-history-retry]')) { loadPaperHistory(); return }
  const historyDelete = event.target.closest('[data-history-delete]')
  if (historyDelete) {
    requestDeleteSavedPaper(historyDelete.dataset.historyDelete)
    return
  }
  const paperDelete = event.target.closest('[data-paper-delete]')
  if (paperDelete) {
    requestDeleteSavedPaper(paperDelete.dataset.paperDelete)
    return
  }
  const historyView = event.target.closest('[data-history-view]')
  if (historyView) {
    viewHistoryPaper(historyView.dataset.historyView)
    return
  }
  const historyLoad = event.target.closest('[data-history-load]')
  if (historyLoad) {
    loadHistoryPaper(historyLoad.dataset.historyLoad)
    return
  }
  if (event.target.closest('[data-paper-view-export]')) { exportPaperViewerPdf(); return }
  const move = event.target.closest('[data-compose-move]')
  if (move) {
    const index = state.composeSelected.indexOf(move.dataset.composeId)
    const next = move.dataset.composeMove === 'up' ? index - 1 : index + 1
    if (index >= 0 && next >= 0 && next < state.composeSelected.length) {
      const copy = state.composeSelected.slice()
      ;[copy[index], copy[next]] = [copy[next], copy[index]]
      state.composeSelected = copy
      updateComposeSelection()
    }
    return
  }
  const remove = event.target.closest('[data-compose-remove]')
  if (remove) {
    state.composeSelected = state.composeSelected.filter(id => id !== remove.dataset.composeRemove)
    updateComposeSelection()
    return
  }
  if (event.target.closest('[data-submit-results]')) {
    submitPaperResults()
    return
  }
  if (event.target.closest('[data-compose-select-all]')) {
    const student = composeStudentData()
    const candidates = composeCandidates(student)
    state.composeSelected = [...new Set([...state.composeSelected, ...candidates.map(card => card.composeId)])]
    updateComposeSelection()
    return
  }
  if (event.target.closest('[data-compose-clear]')) {
    state.composeSelected = []
    updateComposeSelection()
    return
  }
  if (event.target.closest('[data-compose-generate]')) {
    generatePaper()
    return
  }
  if (event.target.closest('[data-compose-export]')) {
    exportPaperPdf()
    return
  }
  if (event.target.closest('[data-card-status]')) return
  const card = event.target.closest('[data-card]')
  if (card) { openCard(card.dataset.card); return }
  const studentPageButton = event.target.closest('[data-student-page]')
  if (studentPageButton) {
    state.studentPage += studentPageButton.dataset.studentPage === 'next' ? 1 : -1
    state.selectedStudent = ''
    state.studentRecordPage = 1
    render()
    return
  }
  const recordPageButton = event.target.closest('[data-student-record-page]')
  if (recordPageButton) {
    state.studentRecordPage += recordPageButton.dataset.studentRecordPage === 'next' ? 1 : -1
    refreshStudentDetail()
    return
  }
  const errorPageButton = event.target.closest('[data-error-page]')
  if (errorPageButton) {
    state.errorPage += errorPageButton.dataset.errorPage === 'next' ? 1 : -1
    renderErrorsResults()
    return
  }
  const studentTab = event.target.closest('[data-student-tab]')
  if (studentTab) {
    state.studentTab = studentTab.dataset.studentTab
    refreshStudentDetail()
    return
  }
  const studentButton = event.target.closest('[data-student-select]')
  if (studentButton) {
    const name = studentButton.dataset.studentSelect
    if (state.selectedStudent !== name) state.studentProfileSearch = ''
    state.selectedStudent = name
    state.studentRecordPage = 1
    if (state.query) {
      state.query = ''
      render()
      return
    }
    const student = state.data.students.find(item => item.name === name)
    if (student) {
      const detail = document.getElementById('student-detail')
      if (detail) detail.outerHTML = studentDetailHtml(student)
      document.querySelectorAll('.cuoti-student-index-item').forEach(item => {
        item.dataset.active = item.dataset.studentSelect === name ? 'true' : 'false'
      })
    }
    return
  }
  if (event.target.closest('[data-help]')) { showHelp(); return }
  if (event.target.closest('[data-clear-search]')) {
    state.query = ''
    state.studentPage = 1
    state.studentRecordPage = 1
    state.errorPage = 1
    render()
    return
  }
  if (event.target.closest('#retry')) { loadDashboard() }
})

modalRoot.addEventListener('click', event => {
  if (event.target.closest('[data-avatar-crop-close]') || event.target.closest('[data-avatar-crop-cancel]') || (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-avatar-crop-modal'))) { closeAccountAvatarCropModal(); return }
  if (event.target.closest('[data-avatar-crop-confirm]')) { confirmAccountAvatarCrop(); return }
  if (event.target.closest('[data-account-security-close]') || (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-account-security-modal'))) { closeAccountSecurityModal(); return }
  const securityIdentitySend = event.target.closest('[data-identity-send]')
  if (securityIdentitySend) { sendIdentityCode(securityIdentitySend.dataset.identitySend); return }
  const securityIdentityVerify = event.target.closest('[data-identity-verify]')
  if (securityIdentityVerify) { verifyIdentityCode(securityIdentityVerify.dataset.identityVerify); return }
  if (event.target.closest('[data-account-request-withdraw]')) {
    const request = latestAccountRequest(state.accountSecurityModal === 'delete' ? 'account_delete' : 'email_change')
    if (request) withdrawAccountRequestForUser(request.id)
    return
  }
  if (event.target.closest('[data-account-request-restart]')) { restartAccountRequest(); return }
  if (event.target.closest('[data-account-password-send-code]')) { sendAccountPasswordCode(); return }
  if (event.target.closest('[data-import-preview-close]') || event.target.closest('[data-import-preview-cancel]')) { closeImportPreview(); return }
  if (event.target.closest('[data-import-preview-confirm]')) { confirmImportPreview(); return }
  const importSectionAll = event.target.closest('[data-import-section-all]')
  if (importSectionAll) { toggleImportSection(importSectionAll.dataset.importSectionAll); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-import-preview-modal')) { closeImportPreview(); return }
  if (event.target.closest('[data-close-intake-ai-preview]')) { closeIntakeAiPreview(); return }
  if (event.target.closest('[data-intake-ai-edit]')) {
    if (state.intakeAiPreview) {
      state.intakeAiPreview.editing = true
      state.intakeAiPreview.error = ''
      renderIntakeAiPreviewModal()
    }
    return
  }
  if (event.target.closest('[data-intake-ai-cancel-edit]')) {
    if (state.intakeAiPreview) {
      state.intakeAiPreview.editing = false
      state.intakeAiPreview.error = ''
      renderIntakeAiPreviewModal()
    }
    return
  }
  if (event.target.closest('[data-intake-ai-apply]')) { applyIntakeAiPreview(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-intake-ai-result-modal')) { closeIntakeAiPreview(); return }
  if (event.target.closest('[data-close-student-profile-viewer]')) { closeStudentProfileViewer(); return }
  if (event.target.closest('[data-student-profile-viewer-edit]')) {
    if (state.studentProfileViewer) {
      state.studentProfileViewer.editing = true
      state.studentProfileViewer.error = ''
      renderStudentProfileViewerModal()
    }
    return
  }
  if (event.target.closest('[data-student-profile-viewer-cancel-edit]')) {
    if (state.studentProfileViewer) {
      state.studentProfileViewer.editing = false
      state.studentProfileViewer.error = ''
      renderStudentProfileViewerModal()
    }
    return
  }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-profile-viewer-modal')) { closeStudentProfileViewer(); return }
  if (event.target.closest('[data-close-report-viewer]') || (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-report-viewer-modal'))) { closeReportViewer(); return }
  if (event.target.closest('[data-close-paper-viewer]') || (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-paper-viewer-modal'))) { closePaperViewer(); return }
  if (event.target.closest('[data-report-edit]')) { openReportEditor(); return }
  if (event.target.closest('[data-report-save]')) { saveReportToLibrary(); return }
  if (event.target.closest('[data-report-export]')) { exportReportPdf(); return }
  const viewerReportDelete = event.target.closest('[data-report-delete]')
  if (viewerReportDelete) { requestDeleteSavedReport(viewerReportDelete.dataset.reportDelete); return }
  if (event.target.closest('[data-paper-view-export]')) { exportPaperViewerPdf(); return }
  const viewerPaperDelete = event.target.closest('[data-paper-delete]')
  if (viewerPaperDelete) { requestDeleteSavedPaper(viewerPaperDelete.dataset.paperDelete); return }
  const viewerHistoryLoad = event.target.closest('[data-history-load]')
  if (viewerHistoryLoad) { loadHistoryPaper(viewerHistoryLoad.dataset.historyLoad); return }
  if (event.target.closest('[data-close-report-edit]')) { closeReportEditor(); return }
  if (event.target.closest('[data-report-metric-add]')) {
    modalRoot.querySelector('[data-report-metrics-editor]')?.insertAdjacentHTML('beforeend', reportEditorMetricRow())
    return
  }
  if (event.target.closest('[data-report-metric-remove]')) {
    const row = event.target.closest('[data-report-metric-row]')
    if (row) row.remove()
    return
  }
  if (event.target.closest('[data-report-finding-add]')) {
    modalRoot.querySelector('[data-report-findings-editor]')?.insertAdjacentHTML('beforeend', reportEditorFindingRow())
    return
  }
  if (event.target.closest('[data-report-finding-remove]')) {
    const row = event.target.closest('[data-report-finding-row]')
    if (row) row.remove()
    return
  }
  if (event.target.closest('[data-close-similar-preview]')) { closeSimilarPreview(); return }
  if (event.target.closest('[data-similar-edit-toggle]')) {
    if (state.similarPreview && !state.similarPreview.saving) {
      state.similarPreview.editing = !state.similarPreview.editing
      renderSimilarPreviewModal()
    }
    return
  }
  if (event.target.closest('[data-similar-save]')) { saveSimilarPreview(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-similar-preview-modal:not(.cuoti-similar-analysis-modal)')) { closeSimilarPreview(); return }
  if (event.target.closest('[data-close-similar-analysis]')) { closeSimilarAnalysisPreview(); return }
  if (event.target.closest('[data-similar-analysis-edit-toggle]')) {
    if (state.similarAnalysisPreview && !state.similarAnalysisPreview.saving) {
      state.similarAnalysisPreview.editing = !state.similarAnalysisPreview.editing
      renderSimilarAnalysisPreviewModal()
    }
    return
  }
  if (event.target.closest('[data-similar-analysis-save]')) { saveSimilarAnalysisPreview(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-similar-analysis-modal')) { closeSimilarAnalysisPreview(); return }
  if (event.target.closest('[data-close-ai-delete]')) {
    closeAiDeleteModal()
    return
  }
  if (event.target.closest('[data-ai-delete-confirm]')) {
    confirmAiDelete()
    return
  }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('.cuoti-ai-delete-modal')) {
    closeAiDeleteModal()
    return
  }
  const zoom = event.target.closest('[data-zoom-src]')
  if (zoom) { openLightbox(zoom.dataset.zoomSrc, zoom.dataset.zoomAlt || ''); return }
  if (state.aiRun?.configMenuOpen && !event.target.closest('[data-ai-run-config-dropdown]')) {
    state.aiRun.configMenuOpen = false
    renderAiRunModal()
    return
  }
  if (event.target.closest('[data-ai-run-config-toggle]') && state.aiRun) {
    if (!state.aiRun.configs?.length) return
    state.aiRun.configMenuOpen = !state.aiRun.configMenuOpen
    renderAiRunModal()
    return
  }
  const configOption = event.target.closest('[data-ai-run-config-option]')
  if (configOption && state.aiRun) {
    state.aiRun.configId = configOption.dataset.aiRunConfigOption
    state.aiRun.configMenuOpen = false
    renderAiRunModal()
    return
  }
  const runStandard = event.target.closest('[data-ai-run-standard]')
  if (runStandard && state.aiRun && !event.target.closest('button')) {
    const pool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[0]
    const scrollTop = pool?.scrollTop || 0
    state.aiRun.standardView = runStandard.dataset.aiRunStandard
    renderAiRunModal()
    const nextPool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[0]
    if (nextPool) nextPool.scrollTop = scrollTop
    return
  }
  const runTemplate = event.target.closest('[data-ai-run-template]')
  if (runTemplate && state.aiRun && !event.target.closest('button')) {
    const pool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[1]
    const scrollTop = pool?.scrollTop || 0
    state.aiRun.templateView = runTemplate.dataset.aiRunTemplate
    renderAiRunModal()
    const nextPool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[1]
    if (nextPool) nextPool.scrollTop = scrollTop
    return
  }
  const useStandard = event.target.closest('[data-ai-run-use-standard]')
  if (useStandard && state.aiRun) {
    state.aiRun.standardId = useStandard.dataset.aiRunUseStandard
    renderAiRunModal()
    return
  }
  const useTemplate = event.target.closest('[data-ai-run-use-template]')
  if (useTemplate && state.aiRun) {
    const template = state.aiRun.templates.find(item => item.id === useTemplate.dataset.aiRunUseTemplate)
    if (template) {
      state.aiRun.templateId = template.id
      state.aiRun.prompt = template.prompt
      state.aiRun.notice = ''
      state.aiRun.error = ''
      renderAiRunModal()
    }
    return
  }
  const closeView = event.target.closest('[data-ai-run-view-close]')
  if (closeView && state.aiRun) {
    if (closeView.dataset.aiRunViewClose === 'standard') state.aiRun.standardView = ''
    else state.aiRun.templateView = ''
    renderAiRunModal()
    return
  }
  const editStandard = event.target.closest('[data-ai-run-edit-standard]')
  if (editStandard && state.aiRun) {
    const standard = state.aiRun.standards.find(item => item.id === editStandard.dataset.aiRunEditStandard)
    if (standard && !standard.isDefault) {
      state.aiRun.standardEditId = standard.id
      state.aiRun.standardEditName = standard.name
      state.aiRun.standardEditValue = standard.value
      state.aiRun.standardView = ''
      state.aiRun.error = ''
      renderAiRunModal()
    }
    return
  }
  if (event.target.closest('[data-ai-run-close-standard-edit]') && state.aiRun) {
    state.aiRun.standardEditId = ''
    renderAiRunModal()
    return
  }
  if (event.target.closest('[data-ai-run-save-standard]') && state.aiRun) {
    saveAiRunStandardEdit()
    return
  }
  const deleteStandard = event.target.closest('[data-ai-run-delete-standard]')
  if (deleteStandard && state.aiRun) {
    const standard = state.aiRun.standards.find(item => item.id === deleteStandard.dataset.aiRunDeleteStandard)
    if (standard && !standard.isDefault) openAiDeleteModal({ type: 'standard', id: standard.id, name: standard.name, builtin: false, fromRun: true })
    return
  }
  const editTemplate = event.target.closest('[data-ai-run-edit-template]')
  if (editTemplate && state.aiRun) {
    const template = state.aiRun.templates.find(item => item.id === editTemplate.dataset.aiRunEditTemplate)
    if (template && !template.isDefault) {
      state.aiRun.templateEditId = template.id
      state.aiRun.templateEditName = template.name
      state.aiRun.templateEditPrompt = template.prompt
      state.aiRun.templateView = ''
      state.aiRun.error = ''
      renderAiRunModal()
    }
    return
  }
  if (event.target.closest('[data-ai-run-close-template-edit]') && state.aiRun) {
    state.aiRun.templateEditId = ''
    renderAiRunModal()
    return
  }
  if (event.target.closest('[data-ai-run-save-template-edit]') && state.aiRun) {
    saveAiRunTemplateEdit()
    return
  }
  const deleteTemplate = event.target.closest('[data-ai-run-delete-template]')
  if (deleteTemplate && state.aiRun) {
    const template = state.aiRun.templates.find(item => item.id === deleteTemplate.dataset.aiRunDeleteTemplate)
    if (template && !template.isDefault) openAiDeleteModal({ type: 'template', id: template.id, name: template.name, fromRun: true })
    return
  }
  if (event.target.closest('[data-ai-run-new-outline]') && state.aiRun) {
    openAiTemplateEditor(state.aiRun.scenario, '', true)
    return
  }
  if (event.target.closest('[data-ai-run-new-standard]') && state.aiRun) {
    openAiStandardModal(state.aiRun.scenario, true)
    return
  }
  if (event.target.closest('[data-ai-run-preview-toggle]') && state.aiRun) {
    state.aiRun.previewOpen = !state.aiRun.previewOpen
    renderAiRunModal()
    return
  }
  if (event.target.closest('[data-ai-card-analyze]')) {
    const card = state.currentCard
    const meta = card?.meta || {}
    if (card) openAiRunModal('single_question', { cardPath: card.relPath, label: `${meta.topic || card.relPath} · ${meta.date || ''}` }, '错题 AI 分析')
    return
  }
  if (event.target.closest('[data-ai-similar-find]')) {
    const card = state.currentCard
    const meta = card?.meta || {}
    if (card && card.type !== 'similar') {
      openAiRunModal('similar_question', {
        cardPath: card.relPath,
        label: `${meta.topic || card.relPath} · ${meta.date || ''}`,
        count: 3,
      }, 'AI 寻找同类型题')
    }
    return
  }
  if (event.target.closest('[data-ai-similar-analyze]')) {
    const card = state.currentCard
    const meta = card?.meta || {}
    if (card && card.type === 'similar') {
      openAiRunModal('similar_analysis', {
        cardPath: card.relPath,
        label: `${meta.topic || card.topic || '同类型题'} · ${meta.date || card.date || ''}`,
      }, '同类型题分析')
    }
    return
  }
  const relatedCard = event.target.closest('[data-open-card-path]')
  if (relatedCard) {
    const targetPath = relatedCard.dataset.openCardPath
    if (targetPath) openCard(targetPath)
    return
  }
  if (event.target.closest('[data-close-ai-run]')) { closeAiRunModal(); return }
  if (event.target.closest('[data-close-ai-compare]')) {
    const path = state.cardAiCompare?.path
    state.cardAiCompare = null
    modalRoot.innerHTML = ''
    if (path) openCard(path)
    return
  }
  if (event.target.closest('[data-ai-compare-edit]')) {
    if (state.cardAiCompare) {
      state.cardAiCompare.editing = true
      state.cardAiCompare.error = ''
      renderCardAiCompare()
    }
    return
  }
  if (event.target.closest('[data-ai-compare-cancel-edit]')) {
    if (state.cardAiCompare) {
      state.cardAiCompare.editing = false
      state.cardAiCompare.error = ''
      renderCardAiCompare()
    }
    return
  }
  const compareUse = event.target.closest('[data-compare-use]')
  if (compareUse && state.cardAiCompare) {
    const field = compareUse.dataset.field
    const value = state.cardAiCompare.fields?.[field]
    const input = modalRoot.querySelector(`[data-compare-value="${field}"]`)
    if (value && input) input.value = compareUse.dataset.compareUse === 'ai' ? value.ai : value.current
    return
  }
  if (event.target.closest('[data-edit-card]')) { openCardEditor(); return }
  if (event.target.closest('[data-edit-cancel]')) { openCard(state.currentCard?.relPath || state.selected); return }
  if (event.target.closest('[data-card-prev]')) { navigateCard(-1); return }
  if (event.target.closest('[data-card-next]')) { navigateCard(1); return }
  const navItem = event.target.closest('[data-card-nav-item]')
  if (navItem) { openCard(navItem.dataset.cardNavItem, { keepNavQuery: true }); return }
  if (event.target.closest('[data-close-ai-template]')) { closeAiTemplateModal(); return }
  if (event.target.closest('[data-close-ai-standard]')) { closeAiStandardModal(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-ai-template-form]')) { closeAiTemplateModal(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-ai-standard-form]')) { closeAiStandardModal(); return }
  if (event.target.closest('[data-close-custom-scenario]')) { closeCustomScenarioModal(); return }
  if (event.target.closest('[data-close-new-student]')) { closeNewStudentModal(); return }
  if (event.target.closest('[data-close-student-grade]')) { modalRoot.innerHTML = ''; return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-ai-run-form]')) { closeAiRunModal(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-card-ai-compare-form]')) {
    const path = state.cardAiCompare?.path
    state.cardAiCompare = null
    modalRoot.innerHTML = ''
    if (path) openCard(path)
    return
  }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-custom-scenario-form]')) { closeCustomScenarioModal(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-new-student-form]')) { closeNewStudentModal(); return }
  if (event.target.classList.contains('cuoti-backdrop') && event.target.querySelector('[data-student-grade-form]')) { modalRoot.innerHTML = ''; return }
  if (event.target.closest('[data-close-card]') || event.target.classList.contains('cuoti-backdrop')) closeCard()
})
modalRoot.addEventListener('submit', event => {
  if (event.target.matches('[data-account-request-form]')) {
    event.preventDefault()
    submitAccountRequest(event.target)
    return
  }
  if (event.target.matches('[data-account-password-form]')) {
    event.preventDefault()
    changeAccountPassword(event.target)
    return
  }
  if (event.target.matches('[data-intake-ai-preview-form]')) {
    event.preventDefault()
    saveIntakeAiPreviewEdit(event.target)
    return
  }
  if (event.target.matches('[data-student-profile-viewer-form]')) {
    event.preventDefault()
    saveStudentProfileViewerEdit(event.target)
    return
  }
  if (event.target.matches('[data-report-edit-form]')) {
    event.preventDefault()
    saveReportEditForm(event.target)
    return
  }
  if (event.target.matches('[data-ai-standard-form]')) {
    event.preventDefault()
    saveAiStandardForm(event.target)
    return
  }
  if (event.target.matches('[data-ai-template-form]')) {
    event.preventDefault()
    saveAiTemplateForm(event.target)
    return
  }
  if (event.target.matches('[data-ai-run-form]')) {
    event.preventDefault()
    submitAiRun()
    return
  }
  if (event.target.matches('[data-card-ai-compare-form]')) {
    event.preventDefault()
    applyCardAiCompare(event.target)
    return
  }
  if (event.target.matches('[data-custom-scenario-form]')) {
    event.preventDefault()
    createCustomScenario(event.target)
    return
  }
  if (event.target.matches('[data-new-student-form]')) {
    event.preventDefault()
    createIntakeStudent()
    return
  }
  if (event.target.matches('[data-student-grade-form]')) {
    event.preventDefault()
    saveStudentGrade(event.target)
    return
  }
  if (!event.target.matches('[data-card-edit-form]')) return
  event.preventDefault()
  saveCardEdit(event.target)
})
modalRoot.addEventListener('input', event => {
  if (event.target.matches('[data-avatar-crop-zoom]')) {
    const draft = state.accountAvatarDraft
    if (!draft) return
    const zoom = Math.min(4, Math.max(1, Number(event.target.value) || 1))
    const centerX = draft.crop.left + draft.crop.width / 2
    const centerY = draft.crop.top + draft.crop.height / 2
    const width = draft.baseCrop.width / zoom
    const height = draft.baseCrop.height / zoom
    draft.zoom = zoom
    draft.crop = clampAccountAvatarCrop({ left: centerX - width / 2, top: centerY - height / 2, width, height })
    syncAccountAvatarCropStage()
    return
  }
  if (event.target.matches('[data-identity-input]')) {
    state.identityInputs[event.target.dataset.identityInput] = event.target.value
    return
  }
  if (event.target.matches('[data-identity-code]')) {
    state.identityCodes[event.target.dataset.identityCode] = event.target.value
    return
  }
  if (event.target.matches('[data-similar-analysis-field]')) {
    const preview = state.similarAnalysisPreview
    const field = event.target.dataset.similarAnalysisField
    if (preview && field) {
      if (!preview.analysis) preview.analysis = {}
      preview.analysis[field] = field === 'unclear'
        ? event.target.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
        : event.target.value
    }
    return
  }
  if (event.target.matches('[data-similar-edit-field][data-similar-preview-index]')) {
    const preview = state.similarPreview
    const index = Number(event.target.dataset.similarPreviewIndex)
    const field = event.target.dataset.similarEditField
    const item = preview?.items?.[index]
    if (item && field) {
      item[field] = event.target.value
      if (field === 'topic') item.topicId = ''
    }
    return
  }
  if (event.target.matches('[data-ai-run-standard-name]')) {
    if (state.aiRun) state.aiRun.standardEditName = event.target.value
    return
  }
  if (event.target.matches('[data-ai-run-standard-value]')) {
    if (state.aiRun) state.aiRun.standardEditValue = event.target.value
    return
  }
  if (event.target.matches('[data-ai-run-template-edit-name]')) {
    if (state.aiRun) state.aiRun.templateEditName = event.target.value
    return
  }
  if (event.target.matches('[data-ai-run-template-edit-prompt]')) {
    if (state.aiRun) state.aiRun.templateEditPrompt = event.target.value
    return
  }
  if (event.target.matches('[data-ai-run-standard-search]')) {
    if (state.aiRun) {
      state.aiRun.standardSearch = event.target.value
      const pool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[0]
      const scrollTop = pool?.scrollTop || 0
      renderAiRunModal()
      const input = modalRoot.querySelector('[data-ai-run-standard-search]')
      if (input) {
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
      }
      const nextPool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[0]
      if (nextPool) nextPool.scrollTop = scrollTop
    }
    return
  }
  if (event.target.matches('[data-ai-run-template-search]')) {
    if (state.aiRun) {
      state.aiRun.templateSearch = event.target.value
      const pool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[1]
      const scrollTop = pool?.scrollTop || 0
      renderAiRunModal()
      const input = modalRoot.querySelector('[data-ai-run-template-search]')
      if (input) {
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
      }
      const nextPool = modalRoot.querySelectorAll('.cuoti-ai-run-pool')[1]
      if (nextPool) nextPool.scrollTop = scrollTop
    }
    return
  }
  if (event.target.matches('[data-new-student-name]')) { state.newStudentName = event.target.value; return }
  if (event.target.matches('[data-new-student-class]')) { state.newStudentClass = event.target.value; return }
  if (event.target.matches('[data-new-student-group]')) { state.newStudentGroup = event.target.value; return }
  if (event.target.id !== 'card-nav-search') return
  state.cardNavQuery = event.target.value
  refreshCardNav()
})
modalRoot.addEventListener('change', event => {
  if (event.target.matches('[data-import-group]')) {
    updateImportPreviewSelection(event.target.dataset.importGroup, event.target.value, Boolean(event.target.checked))
    return
  }
  if (event.target.matches('[data-new-student-grade]')) state.newStudentGrade = event.target.value
  if (event.target.matches('[data-card-edit-form] input[name="tags"]')) {
    event.target.value = normalizeTagList(event.target.value).join('，')
    return
  }
  if (event.target.matches('[data-similar-edit-field][data-similar-preview-index]')) {
    const preview = state.similarPreview
    const index = Number(event.target.dataset.similarPreviewIndex)
    const field = event.target.dataset.similarEditField
    const item = preview?.items?.[index]
    if (item && field) item[field] = event.target.value
    return
  }
  if (event.target.matches('[data-similar-preview-item]')) {
    if (state.similarPreview) {
      state.similarPreview.selected = [...modalRoot.querySelectorAll('[data-similar-preview-item]:checked')]
        .map(input => Number(input.value))
        .filter(Number.isInteger)
    }
    const count = modalRoot.querySelectorAll('[data-similar-preview-item]:checked').length
    const label = modalRoot.querySelector('[data-similar-selected-count]')
    if (label) label.textContent = String(count)
  }
})
modalRoot.addEventListener('pointerdown', event => {
  if (!state.accountAvatarDraft || !event.target.closest('[data-avatar-crop-stage]')) return
  const stage = event.target.closest('.cuoti-avatar-crop-stage')
  const rect = stage.getBoundingClientRect()
  if (!rect.width) return
  state.accountAvatarCropDrag = {
    startX: event.clientX, startY: event.clientY,
    left: state.accountAvatarDraft.crop.left,
    top: state.accountAvatarDraft.crop.top,
    stageSize: rect.width,
  }
  event.preventDefault()
})

window.addEventListener('pointermove', event => {
  const drag = state.accountAvatarCropDrag
  const draft = state.accountAvatarDraft
  if (!drag || !draft) return
  const dx = event.clientX - drag.startX
  const dy = event.clientY - drag.startY
  const crop = draft.crop
  crop.left = Math.min(Math.max(0, drag.left - dx / drag.stageSize * crop.width), 1 - crop.width)
  crop.top = Math.min(Math.max(0, drag.top - dy / drag.stageSize * crop.height), 1 - crop.height)
  syncAccountAvatarCropStage()
})

window.addEventListener('pointerup', () => { state.accountAvatarCropDrag = null })
window.addEventListener('pointercancel', () => { state.accountAvatarCropDrag = null })

content.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !event.target.matches('[data-audit-enter]')) return
  event.preventDefault()
  const button = content.querySelector(`[data-audit-search="${event.target.dataset.auditEnter}"]`)
  if (button) button.click()
})

lightboxRoot.addEventListener('click', event => {
  if (event.target.closest('[data-close-lightbox]')) closeLightbox()
})
confirmRoot.addEventListener('click', event => {
  if (event.target.closest('[data-confirm-cancel]')) { closeConfirmDialog(); return }
  if (event.target.closest('[data-confirm-ok]')) { confirmDialogYes(); return }
  if (event.target.matches('[data-confirm-backdrop]')) closeConfirmDialog()
})
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (state.confirmDialog) closeConfirmDialog()
    else if (state.accountAvatarDraft) closeAccountAvatarCropModal()
    else if (state.accountSecurityModal) closeAccountSecurityModal()
    else if (state.importPreview) closeImportPreview()
    else if (lightboxRoot.childElementCount) closeLightbox()
    else if (state.intakeAiPreview) closeIntakeAiPreview()
    else if (state.studentProfileViewer) closeStudentProfileViewer()
    else if (state.aiRun?.configMenuOpen) { state.aiRun.configMenuOpen = false; renderAiRunModal() }
    else if (modalRoot.querySelector('[data-ai-standard-form][data-from-run="true"]')) closeAiStandardModal()
    else if (modalRoot.querySelector('[data-ai-template-form][data-from-run="true"]')) closeAiTemplateModal()
    else if (state.aiRun) closeAiRunModal()
    else if (modalRoot.querySelector('.cuoti-report-viewer-modal')) closeReportViewer()
    else if (modalRoot.querySelector('.cuoti-paper-viewer-modal')) closePaperViewer()
    else if (modalRoot.querySelector('[data-report-edit-form]')) closeReportEditor()
    else if (state.similarAnalysisPreview) closeSimilarAnalysisPreview()
    else if (state.similarPreview) closeSimilarPreview()
    else if (state.cardAiCompare) { const path = state.cardAiCompare.path; state.cardAiCompare = null; modalRoot.innerHTML = ''; if (path) openCard(path) }
    else closeCard()
    return
  }
  if (state.confirmDialog) return
  if (!modalRoot.querySelector('.cuoti-card-modal') || ['SELECT', 'INPUT', 'TEXTAREA'].includes(event.target.tagName) || event.target.isContentEditable) return
  if (event.key === 'ArrowLeft') { event.preventDefault(); navigateCard(-1) }
  if (event.key === 'ArrowRight') { event.preventDefault(); navigateCard(1) }
})

if ('serviceWorker' in navigator && location.protocol === 'http:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

loadAccount()
loadDashboard()
