/**
 * 学习报告（生成报告 / 报告历史）的纯逻辑 helper。
 * 迁移自旧版 public/app.js：reportCandidates / runReportAi / reportResultHtml /
 * reportExportHtml / reportHistory* 等，保持请求体与展示字段一致。
 */
import type { BankCard } from '../types'
import { escapeHtml, inlineMarkdown, renderMarkdown } from './markdown'

export type ReportRange = '7' | '14' | '30' | 'all'

export const REPORT_RANGES: Array<{ value: ReportRange; label: string }> = [
  { value: '7', label: '最近 7 天' },
  { value: '14', label: '最近 14 天' },
  { value: '30', label: '最近 30 天' },
  { value: 'all', label: '全部时间' },
]

export function normalizeReportRange(value: unknown): ReportRange {
  const text = String(value ?? '')
  return text === '7' || text === '14' || text === '30' || text === 'all' ? text : '30'
}

export function reportRangeLabel(range: unknown): string {
  const value = normalizeReportRange(range)
  return value === 'all' ? '全部时间' : `最近 ${value} 天`
}

export interface ReportPeriod {
  start?: string
  end?: string
}

export interface ReportResult {
  title?: string
  period?: ReportPeriod
  summary?: string
  confidence?: string
  metrics?: unknown[]
  findings?: unknown[]
  suggestions?: unknown[]
  next_steps?: unknown[]
  unclear?: unknown[]
  [key: string]: unknown
}

export interface SavedReport {
  _id: string
  student?: string
  title?: string
  range?: string
  count?: number
  cardIds?: string[]
  period?: ReportPeriod
  data?: ReportResult
  createdAt?: string
  updatedAt?: string
  [key: string]: unknown
}

/** 生成页 / 查看弹窗统一使用的当前报告快照（对应旧版 state.reportResult）。 */
export interface ReportCurrent {
  result: ReportResult
  count: number
  start: string
  end: string
  studentName: string
  range: ReportRange
  cardIds: string[]
  savedReportId: string
  savedAt: string
  dirty: boolean
}

export interface NormalizedMetric {
  label: string
  value: string
  dense: boolean
}

export interface NormalizedFinding {
  title: string
  detail: string
  evidence: string[]
}

export interface ReportCardPayload {
  date?: string
  grade?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  reviewCount?: number
  tags: string[]
}

export interface ReportAnalysisPayload {
  scenario: 'report'
  student: string
  grade: string
  start: string
  end: string
  data: {
    student: string
    grade: string
    period: { start: string; end: string }
    cards: ReportCardPayload[]
    totals: { cards: number; reviewed: number }
  }
  images: []
  promptOverride: string
  configId: string
  standardId: string
}

// ------------------------------------------------------------------ 展示字段归一化

function itemText(value: unknown): string {
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    return [item.title, item.label, item.detail, item.value]
      .filter(part => part !== undefined && part !== null && String(part).trim())
      .map(part => String(part))
      .join(' ')
  }
  return String(value ?? '')
}

/** 数组或按行文本 → 列表；对象项取 title/label/detail/value 拼接。 */
export function toReportList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(itemText).map(text => text.trim()).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split(/\r?\n/).map(text => text.trim()).filter(Boolean)
  }
  return []
}

function toEvidence(value: unknown): string[] {
  if (Array.isArray(value) || typeof value === 'string') return toReportList(value)
  if (value && typeof value === 'object') return [itemText(value)].filter(Boolean)
  return []
}

export function normalizeReportMetrics(items: unknown): NormalizedMetric[] {
  if (!Array.isArray(items)) return []
  return items.map(item => {
    const metric = item && typeof item === 'object'
      ? item as Record<string, unknown>
      : { label: '', value: item }
    const value = String(metric.value ?? '')
    const label = String(metric.label ?? '')
    return { label, value, dense: value.length > 16 || label.length > 16 }
  })
}

export function normalizeReportFindings(items: unknown): NormalizedFinding[] {
  if (!Array.isArray(items)) return []
  return items.map(item => {
    if (item && typeof item === 'object') {
      const finding = item as Record<string, unknown>
      return {
        title: String(finding.title ?? ''),
        detail: String(finding.detail ?? ''),
        evidence: toEvidence(finding.evidence),
      }
    }
    return { title: String(item ?? ''), detail: '', evidence: [] }
  })
}

export function normalizeReportPeriod(value: unknown): { start: string; end: string } {
  const period = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return { start: String(period.start ?? ''), end: String(period.end ?? '') }
}

/** 与旧版一致的周期文案：start 至 end（仅一端有值时也按旧版保留“ 至 ”）。 */
export function reportPeriodText(period: ReportPeriod | null | undefined): string {
  const start = String(period?.start || '')
  const end = String(period?.end || '')
  return `${start}${start || end ? ' 至 ' : ''}${end}`
}

export function reportConfidenceKey(value: unknown): 'high' | 'medium' | 'low' {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'high' || raw === '高') return 'high'
  if (raw === 'low' || raw === '低') return 'low'
  return 'medium'
}

export function reportConfidenceLabel(value: unknown): string {
  return { high: '高', medium: '中', low: '低' }[reportConfidenceKey(value)]
}

// ------------------------------------------------------------------ 日期与候选错题

export function localDateValue(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function localDateKey(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? '' : localDateValue(date)
}

export function reportSavedTime(value: unknown): string {
  const date = new Date(String(value ?? ''))
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

export function reportCutoff(days: unknown): string {
  const range = normalizeReportRange(days)
  if (range === 'all') return ''
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - Math.max(0, Number(range) - 1))
  return localDateValue(date)
}

/** 旧版 reportCandidates：按时间范围过滤学生错题，按日期倒序。 */
export function reportCandidates(cards: BankCard[] | null | undefined, range: ReportRange | string): BankCard[] {
  const cutoff = reportCutoff(range)
  return (cards || [])
    .filter(card => !cutoff || String(card.date || '') >= cutoff)
    .slice()
    .sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')))
}

// ------------------------------------------------------------------ /api/analysis 请求体

function toReportCardPayload(card: BankCard): ReportCardPayload {
  return {
    date: card.date,
    grade: card.grade,
    topic: card.topic,
    point: card.point,
    cause: card.cause,
    difficulty: card.difficulty,
    status: card.status,
    reviewCount: card.reviewCount,
    tags: Array.isArray(card.tags) ? card.tags.map(tag => String(tag)) : [],
  }
}

/**
 * 旧版 runReportAi 的请求体：scenario=report，data 只带错题摘要与 totals，
 * promptOverride/standardId/configId 交由后端拼装提示词。
 */
export function buildReportAnalysisPayload(input: {
  studentName: string
  grade: string
  range: ReportRange
  cards: BankCard[]
  promptOverride?: string
  standardId?: string
  configId?: string
}): ReportAnalysisPayload {
  const cards = input.cards || []
  const dates = cards.map(card => String(card.date || '')).filter(Boolean).sort()
  const start = input.range === 'all' ? (dates[0] || '') : reportCutoff(input.range)
  const end = localDateValue()
  const payloadCards = cards.map(toReportCardPayload)
  return {
    scenario: 'report',
    student: input.studentName,
    grade: input.grade,
    start,
    end,
    data: {
      student: input.studentName,
      grade: input.grade,
      period: { start, end },
      cards: payloadCards,
      totals: {
        cards: payloadCards.length,
        reviewed: payloadCards.filter(card => (Number(card.reviewCount) || 0) > 0).length,
      },
    },
    images: [],
    promptOverride: input.promptOverride || '',
    configId: input.configId || '',
    standardId: input.standardId || '',
  }
}

// ------------------------------------------------------------------ 保存 / 历史

export function buildSaveReportPayload(current: ReportCurrent): Record<string, unknown> {
  return {
    id: current.savedReportId || undefined,
    student: current.studentName,
    range: current.range,
    count: current.count || 0,
    start: current.start || current.result?.period?.start || '',
    end: current.end || current.result?.period?.end || '',
    cardIds: current.cardIds || [],
    result: current.result,
  }
}

export function savedReportToCurrent(report: SavedReport): ReportCurrent {
  const data = report.data
  const result: ReportResult = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  const period = normalizeReportPeriod(result.period)
  return {
    result,
    count: Math.max(0, Number(report.count) || 0),
    start: String(report.period?.start || period.start || ''),
    end: String(report.period?.end || period.end || ''),
    studentName: String(report.student || ''),
    range: normalizeReportRange(report.range),
    cardIds: Array.isArray(report.cardIds) ? report.cardIds.map(id => String(id)) : [],
    savedReportId: String(report._id || ''),
    savedAt: String(report.updatedAt || ''),
    dirty: false,
  }
}

export function reportHistoryDate(report: SavedReport): string {
  return localDateKey(report.createdAt) || localDateKey(report.updatedAt)
}

/** 旧版 reportHistorySearchText 的等价实现，另把 finding.evidence 纳入搜索。 */
export function reportHistorySearchText(report: SavedReport): string {
  const data = (report?.data || {}) as ReportResult
  const period = report?.period || {}
  const listText = (value: unknown) => {
    if (!Array.isArray(value)) return ''
    return value.map(itemText).join(' ')
  }
  const evidenceText = Array.isArray(data.findings)
    ? data.findings.map(item => (item && typeof item === 'object' ? toReportList((item as Record<string, unknown>).evidence).join(' ') : '')).join(' ')
    : ''
  return [
    report?.title, report?.student, data?.title, data?.summary, data?.confidence, period.start, period.end,
    report?.range, report?.count ? `${report.count} 道错题` : '',
    listText(data?.metrics), listText(data?.findings), listText(data?.suggestions),
    listText(data?.next_steps), listText(data?.unclear), evidenceText,
  ].filter(Boolean).join(' ').toLowerCase()
}

export interface ReportHistoryFilter {
  query?: string
  student?: string
  dateFrom?: string
  dateTo?: string
}

/** 历史页本地筛选：关键词 + 学生 + 生成日期范围（createdAt，缺省用 updatedAt），按更新时间倒序。 */
export function filterSavedReports(reports: SavedReport[] | null | undefined, filter: ReportHistoryFilter): SavedReport[] {
  const q = String(filter.query || '').trim().toLowerCase()
  const student = String(filter.student || 'all')
  const dateFrom = String(filter.dateFrom || '')
  const dateTo = String(filter.dateTo || '')
  return (reports || [])
    .filter(report => {
      if (student !== 'all' && String(report.student || '') !== student) return false
      if (q && !reportHistorySearchText(report).includes(q)) return false
      const date = reportHistoryDate(report)
      if (dateFrom && (!date || date < dateFrom)) return false
      if (dateTo && (!date || date > dateTo)) return false
      return true
    })
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
}

// ------------------------------------------------------------------ 导出 PDF / 打印

function evidenceHtml(lines: string[]): string {
  return `<ul class="cuoti-report-evidence">${lines.map(line => `<li>${inlineMarkdown(line)}</li>`).join('')}</ul>`
}

/** 旧版 reportResultHtml 的等价 HTML（用于 PDF / 打印文档；页面内使用 ReportResult.vue）。 */
export function reportResultHtml(result: ReportResult | null | undefined): string {
  if (!result) return ''
  const period = normalizeReportPeriod(result.period)
  const metrics = normalizeReportMetrics(result.metrics)
  const findings = normalizeReportFindings(result.findings)
  const suggestions = toReportList(result.suggestions)
  const nextSteps = toReportList(result.next_steps)
  const unclear = toReportList(result.unclear)
  const confidence = reportConfidenceKey(result.confidence)
  return `<article class="cuoti-report-result">
    <header class="cuoti-report-doc-head">
      <div class="cuoti-report-doc-heading"><h2>${escapeHtml(result.title || '学习报告')}</h2><p class="cuoti-report-period">${escapeHtml(reportPeriodText(period))}</p></div>
      <span class="cuoti-report-confidence" data-level="${confidence}">置信度 ${reportConfidenceLabel(result.confidence)}</span>
    </header>
    ${result.summary ? `<section class="cuoti-report-overview"><div class="cuoti-report-overview-label">阶段总览</div><div class="report-md">${renderMarkdown(result.summary)}</div></section>` : ''}
    ${metrics.length ? `<section class="cuoti-report-block"><div class="cuoti-report-block-head"><h3>关键指标</h3><span>${metrics.length} 项</span></div><div class="cuoti-report-metric-grid">${metrics.map(metric => `<div class="cuoti-report-metric${metric.dense ? ' is-dense' : ''}"><span class="cuoti-report-metric-label">${escapeHtml(metric.label)}</span><b class="cuoti-report-metric-value">${escapeHtml(metric.value)}</b></div>`).join('')}</div></section>` : ''}
    ${findings.length ? `<section class="cuoti-report-block"><div class="cuoti-report-block-head"><h3>主要发现</h3><span>${findings.length} 个</span></div><div class="cuoti-report-findings-list">${findings.map((finding, index) => `<article class="cuoti-report-finding-card"><div class="cuoti-report-finding-no">${String(index + 1).padStart(2, '0')}</div><div class="cuoti-report-finding-body"><h4>${escapeHtml(finding.title)}</h4>${finding.detail ? `<div class="report-md">${renderMarkdown(finding.detail)}</div>` : ''}${finding.evidence.length ? evidenceHtml(finding.evidence) : ''}</div></article>`).join('')}</div></section>` : ''}
    ${(suggestions.length || nextSteps.length) ? `<div class="cuoti-report-advice-grid">
      ${suggestions.length ? `<section class="cuoti-report-advice"><h3>建议</h3><ul>${suggestions.map(item => `<li>${inlineMarkdown(item)}</li>`).join('')}</ul></section>` : ''}
      ${nextSteps.length ? `<section class="cuoti-report-advice"><h3>下一步</h3><ol>${nextSteps.map(item => `<li>${inlineMarkdown(item)}</li>`).join('')}</ol></section>` : ''}
    </div>` : ''}
    ${unclear.length ? `<section class="cuoti-report-unclear-card"><h3>不确定的点</h3><ul>${unclear.map(item => `<li>${inlineMarkdown(item)}</li>`).join('')}</ul></section>` : ''}
  </article>`
}

const REPORT_PDF_EXTRA_CSS = `
    html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
    body { margin: 0; padding: 30px 34px; color: #202733; }
    .cuoti-report-pdf { max-width: 920px; margin: 0 auto; }
    .cuoti-report-pdf-meta { margin-bottom: 16px; color: #706b62; font-size: 12px; line-height: 1.6; }
    .cuoti-report-result { color: #202733; }
    .cuoti-report-metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
    .cuoti-report-block, .cuoti-report-finding-card, .cuoti-report-advice, .cuoti-report-overview, .cuoti-report-unclear-card { break-inside: avoid; }
    .report-md p { margin: 0; }
    .report-md p + p { margin-top: 6px; }
    .report-md ul, .report-md ol { margin: 6px 0; padding-left: 20px; }
    .report-md li { margin: 3px 0; }
    .report-md h1, .report-md h2, .report-md h3 { margin: 8px 0 4px; font-size: 14px; }
    .report-md blockquote { margin: 6px 0; padding-left: 10px; border-left: 3px solid var(--cuoti-border); color: var(--cuoti-muted); }
    .report-md code { background: var(--cuoti-surface-2); padding: 1px 5px; border-radius: 4px; font-size: .92em; }
    .report-md pre { background: var(--cuoti-surface-2); padding: 8px 10px; border-radius: 8px; overflow: auto; }
`

/** 旧版 reportExportHtml：读取站点样式后拼成完整 HTML。 */
export function buildReportPdfHtml(current: ReportCurrent, css: string): string {
  const result = current.result || {}
  const period = normalizeReportPeriod(result.period)
  const meta = [
    current.studentName,
    current.count ? `基于 ${current.count} 道错题` : '',
    period.start || current.start,
    period.end || current.end,
  ].filter(Boolean).join(' · ')
  const title = String(result.title || '学习报告')
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <base href="${escapeHtml(`${location.origin}/`)}">
  <title>${escapeHtml(title)}</title>
  <style>${css}</style>
  <style>${REPORT_PDF_EXTRA_CSS}</style>
</head>
<body><main class="cuoti-report-pdf"><div class="cuoti-report-pdf-meta">${escapeHtml(meta)}</div>${reportResultHtml(result)}</main></body>
</html>`
}

let stylesPromise: Promise<string> | null = null

export function fetchReportStyles(): Promise<string> {
  if (!stylesPromise) {
    stylesPromise = fetch('/styles.css', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error(`读取报告样式失败（HTTP ${response.status}）`)
        return response.text()
      })
      .catch(error => {
        stylesPromise = null
        throw error
      })
  }
  return stylesPromise
}

export function reportPdfName(result: ReportResult | null | undefined): string {
  const baseTitle = String(result?.title || '学习报告').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) || '学习报告'
  return `${baseTitle}.pdf`
}

/** 优先解析 Content-Disposition 的 filename* / filename，失败时使用兜底文件名。 */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header)
  if (star) {
    const raw = star[1].trim().replace(/^"|"$/g, '')
    try { return decodeURIComponent(raw) } catch { /* 尝试下一个 */ }
  }
  const plain = /filename\s*=\s*"([^"]+)"/i.exec(header) || /filename\s*=\s*([^;]+)/i.exec(header)
  if (plain) {
    const raw = plain[1].trim().replace(/^"|"$/g, '')
    try { return decodeURIComponent(raw) } catch { return raw }
  }
  return fallback
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** POST /api/export/pdf（同步 PDF），响应为二进制，按 Content-Disposition 文件名下载。 */
export async function exportReportAsPdf(current: ReportCurrent): Promise<void> {
  if (!current?.result) throw new Error('还没有可导出的报告')
  const fallbackName = reportPdfName(current.result)
  const css = await fetchReportStyles()
  const html = buildReportPdfHtml(current, css)
  const response = await fetch('/api/export/pdf', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/pdf' },
    credentials: 'same-origin',
    body: JSON.stringify({ html, filename: fallbackName }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error || `导出 PDF 失败（HTTP ${response.status}）`)
  }
  const blob = await response.blob()
  const filename = filenameFromDisposition(response.headers.get('content-disposition'), fallbackName)
  downloadBlob(blob, filename)
}

/** 用隐藏 iframe 打印同一份报告 HTML（不依赖弹窗拦截；打印后清理 iframe）。 */
export async function printReportDocument(current: ReportCurrent): Promise<void> {
  if (!current?.result) throw new Error('还没有可打印的报告')
  const css = await fetchReportStyles()
  const html = buildReportPdfHtml(current, css)
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.setAttribute('tabindex', '-1')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  iframe.style.visibility = 'hidden'
  document.body.appendChild(iframe)
  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) {
    iframe.remove()
    throw new Error('当前浏览器无法创建打印页面')
  }
  await new Promise<void>(resolve => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    iframe.addEventListener('load', done, { once: true })
    window.setTimeout(done, 4000)
    doc.open()
    doc.write(html)
    doc.close()
    if (doc.readyState === 'complete') window.setTimeout(done, 80)
  })
  const cleanup = () => { if (iframe.isConnected) iframe.remove() }
  win.addEventListener('afterprint', cleanup, { once: true })
  window.setTimeout(cleanup, 60000)
  win.focus()
  win.print()
}
