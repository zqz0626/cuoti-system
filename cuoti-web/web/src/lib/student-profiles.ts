/**
 * 学生画像 / AI 画像历史相关辅助（移植自 public/app.js 的画像历史与 AI 运行逻辑）。
 * 只放本页专用逻辑，不依赖旧 DOM id。
 */
import { ApiError, apiGet, apiSend } from '../api/client'
import type { BankCard, StudentSummary } from '../types'

export const DEFAULT_GRADES = ['七上', '七下', '八上', '八下', '九上', '九下']
export const DEFAULT_CAUSES = [
  '计算失误', '审题偏差', '概念不清', '步骤不规范', '公式定理记错',
  '思路不会', '分类讨论遗漏', '数形结合不足', '知识迁移不足', '时间不够',
]
export const RECORD_PAGE_SIZES = [5, 10, 20]

export interface StudentProfileEvidence {
  point?: string
  data?: string
  [key: string]: unknown
}

export interface StudentProfileResult {
  summary?: string
  confidence?: string
  evidence?: Array<StudentProfileEvidence | string>
  strengths?: unknown[]
  weaknesses?: unknown[]
  priority?: unknown[]
  next_actions?: unknown[]
  unclear?: unknown[]
  [key: string]: unknown
}

export interface StudentProfileSnapshot {
  count?: number
  unanalyzed?: number
  reviewTotal?: number
  [key: string]: unknown
}

export interface StudentProfileRecord {
  _id?: string
  id?: string
  student?: string
  grade?: string
  title?: string
  titleCustomized?: boolean
  summary?: string
  confidence?: string
  model?: string
  snapshot?: StudentProfileSnapshot
  result?: StudentProfileResult
  createdAt?: string
  updatedAt?: string
  [key: string]: unknown
}

export interface StudentProfileHistoryBox {
  loading: boolean
  loaded: boolean
  error: string
  items: StudentProfileRecord[]
}

export interface StudentProfileSortState {
  time: '' | 'asc' | 'desc'
  confidence: '' | 'asc' | 'desc'
  order: Array<'time' | 'confidence'>
}

export interface StudentProfileEditForm {
  title: string
  summary: string
  confidence: string
  evidence: string
  strengths: string
  weaknesses: string
  priority: string
  nextActions: string
  unclear: string
}

export interface StudentProfileAiRun {
  result: StudentProfileResult
  model: string
}

export interface StudentAnalysisBar {
  label: string
  count: number
  pct: number
  width: number
}

export interface StudentAnalysisWeek {
  label: string
  count: number
  height: string
}

export interface StudentAnalysisSummary {
  cardCount: number
  reviewed: number
  reviewedPct: number
  hard: number
  pending: number
  topCause: string
  topTopic: string
  causes: StudentAnalysisBar[]
  topics: StudentAnalysisBar[]
  difficulties: StudentAnalysisBar[]
  causeKinds: number
  topicKinds: number
  suggestions: string[]
  weeks: StudentAnalysisWeek[]
  headline: string
}

export function profileRecordId(record: StudentProfileRecord | null | undefined): string {
  return String(record?._id || record?.id || '')
}

export function confidenceKey(value: unknown): 'high' | 'medium' | 'low' {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'high' || raw === '高') return 'high'
  if (raw === 'low' || raw === '低') return 'low'
  return 'medium'
}

export function confidenceLabel(value: unknown): '高' | '中' | '低' {
  const key = confidenceKey(value)
  return key === 'high' ? '高' : key === 'low' ? '低' : '中'
}

function dateLabel(value: unknown): string {
  const date = new Date(value === undefined ? Date.now() : value as string | number)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** 旧版默认标题：日期 · 置信度{高/中/低} · 学生姓名。 */
export function profileDefaultTitle(name: string, confidence: unknown, createdAt?: unknown): string {
  return [dateLabel(createdAt), `置信度${confidenceLabel(confidence)}`, String(name || '').trim()].filter(Boolean).join(' · ')
}

/** 把 ISO 时间格式化为旧版 reportSavedTime 的本地时间文本。 */
export function formatSavedTime(value: unknown): string {
  if (!value) return ''
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

export function profileHistorySearchText(record: StudentProfileRecord): string {
  const result = record?.result || {}
  const parts: unknown[] = [
    record?.title, record?.summary, record?.model, record?.confidence, result.summary, result.confidence,
    ...(Array.isArray(result.strengths) ? result.strengths : []),
    ...(Array.isArray(result.weaknesses) ? result.weaknesses : []),
    ...(Array.isArray(result.priority) ? result.priority : []),
    ...(Array.isArray(result.next_actions) ? result.next_actions : []),
    ...(Array.isArray(result.unclear) ? result.unclear : []),
    ...(Array.isArray(result.evidence)
      ? result.evidence.map(item => typeof item === 'object' && item ? `${item.point || ''} ${item.data || ''}` : String(item ?? ''))
      : []),
  ]
  return parts.filter(Boolean).map(value => String(value)).join(' ').toLowerCase()
}

export function confidenceScore(value: unknown): number {
  const key = confidenceKey(value)
  return key === 'high' ? 3 : key === 'medium' ? 2 : 1
}

/** 旧版 studentProfileHistoryFilteredItems：搜索 + 多键排序。 */
export function filterProfileHistory(items: StudentProfileRecord[], query: string, sort: StudentProfileSortState): StudentProfileRecord[] {
  const q = String(query || '').trim().toLowerCase()
  const matched = (Array.isArray(items) ? items : []).filter(item => !q || profileHistorySearchText(item).includes(q))
  if (!sort.order.length) return matched
  return matched.slice().sort((left, right) => {
    for (const key of sort.order) {
      const factor = sort[key] === 'asc' ? 1 : -1
      let diff = 0
      if (key === 'confidence') {
        diff = confidenceScore(left.result?.confidence || left.confidence) - confidenceScore(right.result?.confidence || right.confidence)
      } else {
        diff = String(left.createdAt || '').localeCompare(String(right.createdAt || ''))
      }
      if (diff) return diff * factor
    }
    return 0
  })
}

export function profileSortLabel(key: 'time' | 'confidence', direction: string): string {
  if (key === 'confidence') return direction === 'asc' ? '置信度（低→高）' : '置信度（高→低）'
  return direction === 'asc' ? '时间（旧→新）' : '时间（新→旧）'
}

export function profileSortNote(sort: StudentProfileSortState): string {
  if (sort.order.length < 2) return ''
  const [first, second] = sort.order
  return `同时启用：先按${profileSortLabel(first, sort[first])}，再按${profileSortLabel(second, sort[second])}`
}

export function profileHistoryCountText(items: StudentProfileRecord[], visibleItems: StudentProfileRecord[], query: string): string {
  const total = Array.isArray(items) ? items.length : 0
  const q = String(query || '').trim()
  if (!total) return '每次分析自动保存，可保留多份'
  if (q) return `找到 ${visibleItems.length} / 共 ${total} 份`
  return `共 ${total} 份 · 点击查看完整内容`
}

export function normalizeProfileResult(value: unknown): StudentProfileResult {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as StudentProfileResult
  if (typeof value === 'string' && value.trim()) return { summary: value.trim(), confidence: 'low' }
  return { summary: '', confidence: 'low' }
}

/** 画像分析接口请求体（scenario/data 与旧版 runStudentProfileAi 一致）。 */
export interface StudentProfileAiOptions {
  configId?: string
  standardId?: string
  promptOverride?: string
}

export function buildStudentProfilePayload(student: StudentSummary, options?: StudentProfileAiOptions): Record<string, unknown> {
  const cards = student.cards || []
  return {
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
        date: card.date,
        grade: card.grade,
        topic: card.topic,
        point: card.point,
        cause: card.cause,
        difficulty: card.difficulty,
        status: card.status,
        reviewCount: card.reviewCount,
        tags: card.tags || [],
      })),
    },
    images: [],
    promptOverride: options?.promptOverride || '',
    configId: options?.configId || '',
    standardId: options?.standardId || '',
  }
}

/**
 * 调用 POST /api/analysis（学生画像）。该接口与旧版一致返回扁平结构 {ok, scenario, mode, model, data}，
 * 自带 model 供保存画像历史使用；401 时与 client.ts 一样跳转登录页。
 */
export async function runStudentProfileAi(student: StudentSummary, options?: StudentProfileAiOptions): Promise<StudentProfileAiRun> {
  let response: Response
  try {
    response = await fetch('/api/analysis', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(buildStudentProfilePayload(student, options)),
    })
  } catch (cause) {
    throw new ApiError((cause as Error).message || 'AI 分析请求失败，请检查网络后重试', 0)
  }
  if (response.status === 401) {
    if (location.pathname.startsWith('/app')) location.hash = '#/login'
    else location.href = '/app/#/login'
    throw new ApiError('需要登录', 401)
  }
  const body = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; data?: unknown; model?: string }
  if (!response.ok || body.ok === false) {
    throw new ApiError(body.error || `请求失败（HTTP ${response.status}）`, response.status)
  }
  return { result: normalizeProfileResult(body.data), model: String(body.model || '') }
}

export function listStudentProfileAnalyses(name: string): Promise<StudentProfileRecord[]> {
  return apiGet<StudentProfileRecord[]>(`/api/students/profile-analyses?student=${encodeURIComponent(name)}`)
}

export function saveStudentProfileAnalysis(student: StudentSummary, result: StudentProfileResult, model: string): Promise<StudentProfileRecord> {
  return apiSend<StudentProfileRecord>('POST', '/api/students/profile-analyses', {
    student: student.name,
    grade: student.grade || '',
    result,
    model: model || '',
    snapshot: {
      count: Number(student.count) || 0,
      unanalyzed: Number(student.unanalyzed) || 0,
      reviewTotal: Number(student.reviewTotal) || 0,
    },
  })
}

export function deleteStudentProfileAnalysis(id: string): Promise<{ id?: string }> {
  return apiSend<{ id?: string }>('DELETE', `/api/students/profile-analyses?id=${encodeURIComponent(id)}`)
}

/** 从编辑表单构造 result（保留模型返回的其它字段）。 */
export function buildEditedProfileResult(base: StudentProfileResult, form: StudentProfileEditForm): StudentProfileResult {
  const lines = (value: string): string[] => value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  const evidence = lines(form.evidence).map(line => {
    const match = line.match(/^([\s\S]*?)[｜|]([\s\S]*)$/)
    return match ? { point: match[1].trim(), data: match[2].trim() } : { point: line, data: '' }
  }).filter(item => item.point || item.data)
  return {
    ...base,
    summary: form.summary.trim(),
    confidence: form.confidence || 'medium',
    evidence,
    strengths: lines(form.strengths),
    weaknesses: lines(form.weaknesses),
    priority: lines(form.priority),
    next_actions: lines(form.nextActions),
    unclear: lines(form.unclear),
  }
}

function toFormLine(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    try { return JSON.stringify(value) } catch { return String(value) }
  }
  return String(value)
}

function toFormLines(value: unknown): string {
  if (Array.isArray(value)) return value.map(toFormLine).join('\n')
  return toFormLine(value)
}

/** 旧版 renderStudentProfileViewerModal 的编辑表单初值。 */
export function profileEditFormFromRecord(name: string, record: StudentProfileRecord): StudentProfileEditForm {
  const result = record.result || {}
  const evidenceLines = (Array.isArray(result.evidence) ? result.evidence : []).map(item => {
    if (item && typeof item === 'object') return `${item.point || ''}${item.data ? `｜${item.data}` : ''}`
    return String(item ?? '')
  }).join('\n')
  return {
    title: String(record.title || profileDefaultTitle(name, result.confidence, record.createdAt) || '').trim(),
    summary: String(result.summary || ''),
    confidence: confidenceKey(result.confidence ?? record.confidence),
    evidence: evidenceLines,
    strengths: toFormLines(result.strengths),
    weaknesses: toFormLines(result.weaknesses),
    priority: toFormLines(result.priority),
    nextActions: toFormLines(result.next_actions),
    unclear: toFormLines(result.unclear),
  }
}

/** 画像历史显示用的辅助：把 unknown 数组项转成文本。 */
export function textLines(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map(toFormLine).filter(Boolean)
}

export function evidenceLines(value: unknown): Array<{ point: string; data: string }> {
  if (!Array.isArray(value)) return []
  return value.map(item => {
    if (item && typeof item === 'object') {
      const evidence = item as StudentProfileEvidence
      return { point: String(evidence.point || ''), data: String(evidence.data || '') }
    }
    return { point: String(item ?? ''), data: '' }
  }).filter(item => item.point || item.data)
}

// ------------------------------------------------------------------ 自动规则画像

function countEntries(cards: BankCard[], key: 'cause' | 'topic' | 'difficulty'): Array<[string, number]> {
  const map = new Map<string, number>()
  for (const card of cards) {
    const raw = card[key]
    const value = String(raw || '未填写')
    map.set(value, (map.get(value) || 0) + 1)
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
}

function analysisBars(entries: Array<[string, number]>, total: number, limit = 6): StudentAnalysisBar[] {
  return entries.slice(0, limit).map(([label, count]) => {
    const pct = Math.round(count / Math.max(1, total) * 100)
    return { label, count, pct, width: Math.max(4, pct) }
  })
}

/** 旧版 studentAnalysisHtml 的自动规则统计与建议。 */
export function analyzeStudent(student: StudentSummary): StudentAnalysisSummary {
  const cards = student.cards || []
  const causes = countEntries(cards, 'cause')
  const topics = countEntries(cards, 'topic')
  const difficulties = countEntries(cards, 'difficulty')
  const total = cards.length
  const reviewed = cards.filter(card => (Number(card.reviewCount) || 0) > 0).length
  const reviewedPct = total ? Math.round(reviewed / total * 100) : 0
  const hard = cards.filter(card => card.difficulty === '难').length
  const topCause = causes[0]?.[0] || '未填写'
  const topTopic = topics[0]?.[0] || '未填写'
  const pending = cards.filter(card => card.status === '待分析').length
  const suggestions: string[] = []
  if (causes[0]) suggestions.push(`「${topCause}」是当前最主要的错因，占 ${Math.round(causes[0][1] / total * 100)}%，优先安排同类变式。`)
  if ((student.unanalyzed || 0) > 0) suggestions.push(`还有 ${student.unanalyzed} 道待分析，建议先补解析再组卷。`)
  if (reviewedPct < 60) suggestions.push(`已复习覆盖 ${reviewedPct}%，可以先用复习次数少的题组一张巩固卷。`)
  if (hard > 0) suggestions.push(`有 ${hard} 道难题，建议单独做提升卷，不要和基础题混在一起。`)
  if ((student.reviewTotal || 0) === 0) suggestions.push('还没有复习记录，建议从最近两周的错题开始。')
  if (!suggestions.length) suggestions.push('目前错题结构比较均衡，可以按专题做小卷保持节奏。')

  const now = new Date()
  const day = now.getDay() || 7
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  monday.setDate(monday.getDate() - day + 1)
  const rawWeeks: Array<{ label: string; count: number }> = []
  for (let i = 7; i >= 0; i -= 1) {
    const start = new Date(monday)
    start.setDate(start.getDate() - i * 7)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    rawWeeks.push({
      label: `${start.getMonth() + 1}.${start.getDate()}`,
      count: cards.filter(card => {
        const date = new Date(`${card.date}T00:00:00`)
        return !Number.isNaN(date.getTime()) && date >= start && date < end
      }).length,
    })
  }
  const maxWeek = Math.max(1, ...rawWeeks.map(week => week.count))
  const weeks: StudentAnalysisWeek[] = rawWeeks.map(week => ({
    ...week,
    height: `${Math.max(4, Math.round(week.count / maxWeek * 100))}%`,
  }))
  const headline = `${student.name} 目前有 ${total} 道错题，主要集中在「${topTopic}」，最常见错因是「${topCause}」。`

  return {
    cardCount: total,
    reviewed,
    reviewedPct,
    hard,
    pending,
    topCause,
    topTopic,
    causes: analysisBars(causes, total),
    topics: analysisBars(topics, total),
    difficulties: analysisBars(difficulties, total, 4),
    causeKinds: causes.length,
    topicKinds: topics.length,
    suggestions,
    weeks,
    headline,
  }
}
