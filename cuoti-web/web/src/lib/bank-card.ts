/** 题库题卡详情 / 编辑 / AI 辅助（移植自 public/app.js 的题卡相关纯逻辑）。 */
import { apiGet, apiSend } from '../api/client'
import type { BankCard } from '../types'

export const BANK_PAGE_SIZES = [5, 10, 20, 50]
export const CARD_DIFFICULTIES = ['易', '中', '难']
export const CARD_STATUSES = ['待分析', '已分析']

export interface CardImage {
  name?: string
  path?: string
  url?: string
  role?: string
  [key: string]: unknown
}

export interface CardMeta {
  student?: string
  grade?: string
  date?: string
  topic?: string
  topic_id?: string
  point?: string
  cause?: string
  cause_2?: string
  source?: string
  difficulty?: string
  status?: string
  tags?: string[]
  review_count?: string | number
  question?: string
  my_answer?: string
  correct_answer?: string
  [key: string]: unknown
}

export interface RelatedWrong {
  id?: string
  relPath?: string
  type?: string
  student?: string
  grade?: string
  date?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  [key: string]: unknown
}

export interface SimilarItem {
  id?: string
  relPath?: string
  name?: string
  type?: string
  kind?: string
  student?: string
  studentName?: string
  grade?: string
  date?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  reviewCount?: number
  tags?: string[]
  source?: string
  question?: string
  answer?: string
  analysis?: string
  similarity?: string
  relatedWrongIds?: string[]
  relatedWrongs?: RelatedWrong[]
  body?: string
  images?: CardImage[]
  dir?: string
  meta?: CardMeta
  [key: string]: unknown
}

export interface CardDetail extends BankCard {
  relPath: string
  id?: string
  type?: string
  kind?: string
  student?: string
  grade?: string
  date?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  status?: string
  reviewCount?: number
  dir?: string
  images?: CardImage[]
  meta?: CardMeta
  body?: string
  similar?: SimilarItem[]
  relatedWrongs?: RelatedWrong[]
  relatedWrongIds?: string[]
  question?: string
  answer?: string
  analysis?: string
  similarity?: string
  tags?: string[]
  source?: string
  notes?: string
}

export interface CardEditDraft {
  topic: string
  point: string
  cause: string
  difficulty: string
  status: string
  tags: string
  body: string
  relatedWrongIds: string[]
}

export interface AiCompareField {
  key: 'topic' | 'point' | 'cause' | 'difficulty'
  label: string
  current: string
  ai: string
}

export interface SimilarAnalysis {
  question?: string
  answer?: string
  analysis?: string
  unclear?: string[]
  [key: string]: unknown
}

export interface SimilarPreviewItem extends SimilarItem {
  [key: string]: unknown
}

export interface SimilarFindResult {
  items: SimilarPreviewItem[]
  model?: string
  source?: { relPath?: string; student?: string; date?: string; topic?: string; point?: string }
}

export interface SimilarAnalyzeResult {
  analysis: SimilarAnalysis
  model?: string
  source?: { relPath?: string; topic?: string; date?: string; student?: string; point?: string; grade?: string }
}

export interface SimilarSaveResult {
  items?: Array<{ relPath?: string; id?: string }>
  created?: number
  merged?: number
}

export function fetchCardDetail(path: string): Promise<CardDetail> {
  return apiGet<CardDetail>(`/api/card?path=${encodeURIComponent(path)}`)
}

/** POST /api/card/review { path, delta }；delta 为非零整数，返回最新 reviewCount。 */
export function adjustCardReview(path: string, delta: number): Promise<{ path?: string; reviewCount?: number }> {
  return apiSend<{ path?: string; reviewCount?: number }>('POST', '/api/card/review', { path, delta })
}

/** PATCH /api/card { path, ...fields }。 */
export function updateCardFields(path: string, fields: Record<string, unknown>): Promise<{ path?: string }> {
  return apiSend<{ path?: string }>('PATCH', '/api/card', { path, ...fields })
}

export function isSimilarCard(card: { type?: unknown; kind?: unknown } | null | undefined): boolean {
  return card?.type === 'similar' || card?.kind === 'similar'
}

export function normalizeCardStatus(value: unknown): '待分析' | '已分析' {
  return value === '已分析' ? '已分析' : '待分析'
}

export function statusTone(value: unknown): 'done' | 'pending' {
  return normalizeCardStatus(value) === '已分析' ? 'done' : 'pending'
}

export function difficultyKind(value: unknown): '' | 'easy' | 'medium' | 'hard' {
  if (value === '易') return 'easy'
  if (value === '难') return 'hard'
  if (value === '中') return 'medium'
  return ''
}

export function reviewCountOf(detail: CardDetail | null | undefined): number {
  const raw = detail?.reviewCount ?? detail?.meta?.review_count ?? 0
  const value = Number(raw)
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

/** 词条为空时回退到题卡顶层字段（比旧版只读 meta 略宽松，兼容历史数据）。 */
export function cardCauseText(detail: CardDetail | null | undefined): string {
  const meta = detail?.meta || {}
  return [meta.cause || detail?.cause, meta.cause_2].filter(Boolean).map(String).join(' / ')
}

export function cardTags(detail: CardDetail | null | undefined): string[] {
  const raw = Array.isArray(detail?.tags) && detail.tags.length ? detail.tags : detail?.meta?.tags
  return Array.isArray(raw) ? raw.map(tag => String(tag ?? '')).filter(Boolean) : []
}

export function imageUrl(image: CardImage | null | undefined): string {
  const raw = String(image?.path || image?.url || '').trim()
  return raw
}

/** 旧版 mediaHtml 的过滤：正文里已经包含图片名的图片不在图片区重复展示。 */
export function mediaExtras(images: CardImage[], body: string): CardImage[] {
  return (images || []).filter(image => {
    const name = String(image?.name || '')
    return !name || !body.includes(name)
  })
}

export function relatedWrongPath(item: RelatedWrong | SimilarItem | null | undefined): string {
  return String(item?.relPath || item?.id || '')
}

export function similarPath(item: SimilarItem | null | undefined): string {
  return String(item?.relPath || item?.id || '')
}

// ------------------------------------------------------------------ AI / 正文解析（旧版 helper 移植）

export function extractCardSection(body: unknown, heading: string): string {
  const text = String(body ?? '')
  const pattern = new RegExp(`##\\s*${heading}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`)
  return (text.match(pattern)?.[1] || '').trim()
}

export function cardQuestionText(data: CardDetail | null | undefined): string {
  return extractCardSection(data?.body, '原题') || String(data?.meta?.question || data?.body || '')
}

export function cardAnswerText(data: CardDetail | null | undefined): string {
  const body = String(data?.body || '')
  const answer = body.match(/\*\*我的答案：\*\*\s*([^\n]+)/)?.[1]?.trim() || ''
  return answer || String(data?.meta?.my_answer || '')
}

export function cardCorrectAnswerText(data: CardDetail | null | undefined): string {
  const body = String(data?.body || '')
  const answer = body.match(/\*\*正确答案：\*\*\s*([^\n]+)/)?.[1]?.trim() || ''
  return answer || String(data?.meta?.correct_answer || '')
}

export function cardImagesForAi(data: CardDetail | null | undefined): Array<{ role: string; url: string }> {
  const out: Array<{ role: string; url: string }> = []
  for (const image of data?.images || []) {
    const url = String(image?.url || image?.path || '')
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url)) continue
    out.push({ role: /答案|作答/.test(String(image?.name || '')) ? 'student_answer' : 'question', url })
  }
  return out
}

export function buildAiCardBody(result: Record<string, unknown>): string {
  const parts: string[] = []
  if (result.cause_evidence) parts.push(`**错因证据：** ${String(result.cause_evidence)}`)
  const steps: Record<string, unknown>[] = []
  if (Array.isArray(result.solution_steps)) {
    for (const step of result.solution_steps) {
      if (!step || typeof step !== 'object') continue
      const record = step as Record<string, unknown>
      if (record.title || record.detail) steps.push(record)
    }
  }
  if (steps.length) {
    parts.push(`### 解题步骤\n\n${steps.map((step, index) => `${index + 1}. **${String(step.title || '')}** ${String(step.detail || '')}`).join('\n')}`)
  }
  const pitfalls = Array.isArray(result.pitfalls) ? result.pitfalls.filter(Boolean) : []
  if (pitfalls.length) parts.push(`### 易错点\n\n${pitfalls.map(item => `- ${String(item)}`).join('\n')}`)
  const summary = result.summary
  if (summary && typeof summary === 'object') {
    const record = summary as Record<string, unknown>
    const lines = [
      record.signal ? `- 识别信号：${String(record.signal)}` : '',
      record.method ? `- 通法：${String(record.method)}` : '',
      record.check ? `- 检查点：${String(record.check)}` : '',
      record.next ? `- 下次遇到：${String(record.next)}` : '',
    ].filter(Boolean)
    if (lines.length) parts.push(`### 总结\n\n${lines.join('\n')}`)
  } else if (typeof summary === 'string' && summary.trim()) {
    parts.push(`### 总结\n\n${summary.trim()}`)
  }
  return parts.join('\n\n')
}

export function buildAiCompareFields(
  current: { topic?: string; point?: string; cause?: string; difficulty?: string },
  result: Record<string, unknown>,
): AiCompareField[] {
  return [
    { key: 'topic', label: '专题', current: String(current.topic || ''), ai: String(result.topic || '') },
    { key: 'point', label: '知识点', current: String(current.point || ''), ai: String(result.point || '') },
    { key: 'cause', label: '错因', current: String(current.cause || ''), ai: String(result.cause || '') },
    { key: 'difficulty', label: '难度', current: String(current.difficulty || ''), ai: String(result.difficulty || '') },
  ]
}

/** 旧版 runCardAi 的请求体（错题 AI 分析场景 single_question）。 */
export function buildCardAnalysisPayload(detail: CardDetail): Record<string, unknown> {
  const meta = detail.meta || {}
  return {
    scenario: 'single_question',
    student: String(meta.student || ''),
    grade: String(meta.grade || ''),
    question: cardQuestionText(detail),
    answer: cardAnswerText(detail),
    correctAnswer: cardCorrectAnswerText(detail),
    images: cardImagesForAi(detail),
    data: { meta, body: detail.body || '' },
    promptOverride: '',
    configId: '',
    standardId: '',
  }
}

export function buildCardEditDraft(detail: CardDetail): CardEditDraft {
  const meta = detail.meta || {}
  const related = Array.isArray(detail.relatedWrongIds) && detail.relatedWrongIds.length
    ? detail.relatedWrongIds
    : (Array.isArray(detail.relatedWrongs) ? detail.relatedWrongs.map(item => relatedWrongPath(item)) : [])
  return {
    topic: String(meta.topic || detail.topic || '未分类'),
    point: String(meta.point || detail.point || ''),
    cause: String(meta.cause || detail.cause || '待分析'),
    difficulty: String(meta.difficulty || detail.difficulty || '中'),
    status: normalizeCardStatus(meta.status || detail.status || '待分析'),
    tags: cardTags(detail).join('，'),
    body: String(detail.body || ''),
    relatedWrongIds: related.map(String).filter(Boolean),
  }
}

/** PATCH /api/card 支持的常用字段（不含来源：后端 updateCard 不处理 source）。 */
export function buildCardEditPayload(detail: CardDetail, draft: CardEditDraft, normalizeTags: (value: string | string[] | null | undefined) => string[]): Record<string, unknown> {
  const topic = draft.topic.trim() || '未分类'
  const cause = draft.cause.trim() || '待分析'
  const payload: Record<string, unknown> = {
    topic,
    point: draft.point.trim(),
    cause,
    difficulty: CARD_DIFFICULTIES.includes(draft.difficulty) ? draft.difficulty : '中',
    status: normalizeCardStatus(draft.status),
    tags: normalizeTags(draft.tags),
    body: draft.body,
  }
  if (isSimilarCard(detail)) payload.relatedWrongIds = [...draft.relatedWrongIds]
  return payload
}
