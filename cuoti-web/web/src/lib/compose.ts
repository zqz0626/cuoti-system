/**
 * 组卷相关的纯逻辑（从旧版 public/app.js 迁移）以及试卷渲染 / PDF 导出辅助。
 * 只依赖后端已有接口：GET /api/dashboard、GET /api/card、GET /api/papers、POST /api/export/pdf。
 */
import { apiGet } from '../api/client'
import type { BankCard, DashboardData, StudentSummary } from '../types'
import { escapeHtml, renderMarkdown } from './markdown'

export type ComposeKind = 'wrong' | 'similar'
export type AnswerMode = 'end' | 'hints' | 'none'
export type ScopeMode = 'student' | 'all'
export type RawCard = Record<string, unknown>

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause ?? '')
}

function textOf(value: unknown): string {
  return value == null ? '' : String(value)
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = textOf(value).trim()
    if (text) return text
  }
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/* ------------------------------------------------------------------ */
/* 日期与默认卷名                                                      */
/* ------------------------------------------------------------------ */

function dateKeyFromDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 本地时区的 YYYY-MM-DD（新版默认日期）。 */
export function todayKey(): string {
  return dateKeyFromDate(new Date())
}

/** 旧版 localDateKey：已是 YYYY-MM-DD 直接返回，否则按本地时区转换。 */
export function localDateKey(value: unknown): string {
  const text = textOf(value).trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''
  return dateKeyFromDate(date)
}

/** 旧版默认卷名规则：`日期 · N 题`（默认日期取所选试卷日期，未选时即当天）。 */
export function defaultPaperName(count: number, date = todayKey()): string {
  return `${date} · ${count} 题`
}

/* ------------------------------------------------------------------ */
/* 选题池 / 筛选                                                       */
/* ------------------------------------------------------------------ */

export interface ComposeItem extends BankCard {
  composeId: string
  kind: ComposeKind
  type: string
  studentName: string
  studentGrade: string
}

export interface ComposeFilters {
  student: string
  kind: string
  topic: string
  cause: string
  tag: string
  status: string
  query: string
}

/**
 * 旧版 composeAll：学生的错题（kind=wrong）+ 同类型题（kind=similar）。
 * student 为 null 表示全部学生。
 */
export function composeAll(data: DashboardData | null | undefined, student: StudentSummary | null): ComposeItem[] {
  if (!data) return []
  const students: StudentSummary[] = student ? [student] : (data.students || [])
  const wrong: ComposeItem[] = []
  for (const owner of students) {
    for (const card of owner.cards || []) {
      const relPath = textOf(card.relPath)
      if (!relPath) continue
      wrong.push({
        ...card,
        kind: 'wrong',
        type: card.type || 'wrong',
        composeId: relPath,
        studentName: textOf(card.student || card.studentName || owner.name),
        studentGrade: textOf(card.studentGrade || card.grade || owner.grade),
      })
    }
  }

  const allSimilar: BankCard[] = Array.isArray(data.similarQuestions)
    ? data.similarQuestions
    : students.flatMap(owner => (owner.similar || []).map(card => ({
      ...card,
      student: card.student || owner.name,
    })))

  const ownerWrongPaths = new Set<string>()
  if (student) {
    for (const card of student.cards || []) {
      const relPath = textOf(card.relPath)
      if (relPath) ownerWrongPaths.add(relPath)
    }
  }

  const similar: ComposeItem[] = []
  for (const card of allSimilar) {
    if (student) {
      const related = Array.isArray(card.relatedWrongIds) ? card.relatedWrongIds.map(textOf) : []
      const cardStudent = textOf(card.student)
      const relatedToOwner = related.some(id => ownerWrongPaths.has(id))
      if (cardStudent !== student.name && !relatedToOwner) continue
    }
    const meta = isRecord(card.meta) ? card.meta : {}
    const composeId = firstText(card.id, card.relPath, card.name)
    if (!composeId) continue
    similar.push({
      ...card,
      kind: 'similar',
      type: 'similar',
      composeId,
      date: firstText(card.date, meta.date),
      studentName: firstText(card.student, student ? student.name : ''),
      studentGrade: firstText(card.grade, student?.grade),
    })
  }
  return [...wrong, ...similar]
}

/** 候选搜索文本：学生、类型、日期、专题、知识点、错因、状态、难度、标签、题干。 */
export function composeSearchText(card: ComposeItem): string {
  return [
    card.studentName,
    card.kind === 'similar' ? '同类型题' : '错题',
    card.date,
    card.topic,
    card.point,
    card.cause,
    card.status,
    card.difficulty,
    ...(Array.isArray(card.tags) ? card.tags : []),
    card.question,
  ].filter(Boolean).join(' ').toLowerCase()
}

/** 旧版 composeCandidates 的迁移，并增加关键词搜索（query）。 */
export function filterComposeCandidates(items: ComposeItem[], filters: ComposeFilters): ComposeItem[] {
  const q = filters.query.trim().toLowerCase()
  return items.filter(card => {
    if (filters.kind !== 'all' && card.kind !== filters.kind) return false
    if (filters.topic !== 'all' && card.topic !== filters.topic) return false
    if (filters.cause !== 'all' && card.cause !== filters.cause) return false
    if (filters.tag !== 'all' && !(card.tags || []).includes(filters.tag)) return false
    if (filters.status !== 'all' && card.status !== filters.status) return false
    if (q && !composeSearchText(card).includes(q)) return false
    return true
  })
}

function sortedUnique(values: unknown[]): string[] {
  return [...new Set(values.map(value => textOf(value)).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'zh-CN'))
}

export function composeOptionValues(items: ComposeItem[], key: 'topic' | 'cause' | 'status'): string[] {
  return sortedUnique(items.map(item => item[key]))
}

export function composeTagOptionValues(items: ComposeItem[]): string[] {
  return sortedUnique(items.flatMap(item => (Array.isArray(item.tags) ? item.tags : [])))
}

/* ------------------------------------------------------------------ */
/* 智能推荐（旧版 recommendCompose）                                   */
/* ------------------------------------------------------------------ */

export function questionSignature(item: ComposeItem): string {
  const student = item.studentName || item.student || ''
  if (item.kind === 'similar') {
    return `similar:${student}:${String(item.question || '').replace(/\s+/g, '').slice(0, 80)}`
  }
  return `wrong:${student}:${item.topic || ''}|${item.point || ''}|${item.date || ''}`
}

/**
 * 旧版推荐逻辑：按题干/错题去重，复习次数少的优先、日期新的优先；
 * 先每个错因各取一道，再补足到 7 道。
 */
export function recommendComposeIds(candidates: ComposeItem[], limit = 7): string[] {
  const seen = new Set<string>()
  const pool: ComposeItem[] = []
  for (const item of candidates) {
    const signature = questionSignature(item)
    if (seen.has(signature)) continue
    seen.add(signature)
    pool.push(item)
  }
  const sorted = pool.slice().sort((left, right) => (
    (left.reviewCount || 0) - (right.reviewCount || 0)
    || String(right.date || '').localeCompare(String(left.date || ''))
  ))
  const buckets = new Map<string, ComposeItem[]>()
  for (const item of sorted) {
    const key = item.cause || '未分类'
    const bucket = buckets.get(key)
    if (bucket) bucket.push(item)
    else buckets.set(key, [item])
  }
  const picked: ComposeItem[] = []
  const used = new Set<string>()
  for (const bucket of buckets.values()) {
    const first = bucket.find(item => !used.has(item.composeId))
    if (first) {
      picked.push(first)
      used.add(first.composeId)
    }
  }
  for (const item of sorted) {
    if (picked.length >= limit) break
    if (used.has(item.composeId)) continue
    picked.push(item)
    used.add(item.composeId)
  }
  return picked.slice(0, limit).map(item => item.composeId)
}

/* ------------------------------------------------------------------ */
/* 试卷正文分节（旧版 paperSections / paperQuestionBody / paperAnswerBody） */
/* ------------------------------------------------------------------ */

export function paperSections(body: string): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  let current = 'intro'
  for (const line of String(body || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      current = heading[1].trim()
      continue
    }
    if (!map[current]) map[current] = []
    map[current].push(line)
  }
  return map
}

export function paperSectionText(body: string, name: string): string {
  return (paperSections(body)[name] || []).join('\n').trim()
}

export function paperQuestionBody(body: string): string {
  let question = paperSectionText(body, '原题')
  if (!question) question = String(body || '').split(/^##\s+/m)[0] || ''
  return question
    .split('\n')
    .filter(line => !/^\*\*(我的答案|正确答案)[：:]/.test(line.trim()))
    .join('\n')
    .trim()
}

export function paperAnswerBody(body: string, mode: AnswerMode): string {
  if (mode === 'none') return ''
  if (mode === 'hints') {
    return [paperSectionText(body, '易错点'), paperSectionText(body, '总结')].filter(Boolean).join('\n\n')
  }
  return [paperSectionText(body, '解题过程'), paperSectionText(body, '易错点'), paperSectionText(body, '总结')]
    .filter(Boolean)
    .join('\n\n')
}

export function normalizeAnswerMode(value: unknown): AnswerMode {
  return value === 'hints' || value === 'none' ? value : 'end'
}

export function answerModeLabel(mode: AnswerMode | string): string {
  return ({ end: '答案放最后', hints: '只给提示', none: '不带答案' } as Record<string, string>)[mode] || '答案放最后'
}

/* ------------------------------------------------------------------ */
/* 题卡 → 试卷题目                                                     */
/* ------------------------------------------------------------------ */

export interface PaperItemMeta {
  student: string
  grade: string
  date: string
  topic: string
  point: string
  cause: string
  difficulty: string
  status: string
  reviewCount: number
  source: string
  type: string
  similarity: string
  tags: string[]
}

export interface PaperItem {
  composeId: string
  kind: ComposeKind
  relPath: string
  dir: string
  body: string
  meta: PaperItemMeta
}

/** 旧版 meta 在错题卡与同类型题卡上字段位置不同，这里统一归一化。 */
export function normalizePaperMeta(raw: RawCard, fallback: Record<string, unknown> = {}): PaperItemMeta {
  const meta = isRecord(raw.meta) ? raw.meta : {}
  const tags = Array.isArray(raw.tags) ? raw.tags.map(textOf)
    : Array.isArray(meta.tags) ? meta.tags.map(textOf)
      : Array.isArray(fallback.tags) ? fallback.tags.map(textOf)
        : []
  const reviewRaw = Number(raw.reviewCount ?? fallback.reviewCount ?? 0)
  return {
    student: firstText(raw.student, meta.student, fallback.student, fallback.studentName),
    grade: firstText(raw.grade, raw.studentGrade, meta.grade, fallback.grade, fallback.studentGrade),
    date: firstText(raw.date, meta.date, fallback.date),
    topic: firstText(raw.topic, meta.topic, fallback.topic),
    point: firstText(raw.point, meta.point, fallback.point),
    cause: firstText(raw.cause, meta.cause, fallback.cause),
    difficulty: firstText(raw.difficulty, meta.difficulty, fallback.difficulty),
    status: firstText(raw.status, meta.status, fallback.status),
    reviewCount: Number.isFinite(reviewRaw) ? reviewRaw : 0,
    source: firstText(raw.source, meta.source, fallback.source),
    type: firstText(raw.type, meta.type, fallback.kind, 'wrong'),
    similarity: firstText(raw.similarity, meta.similarity, fallback.similarity),
    tags,
  }
}

export function dirname(path: string): string {
  return String(path || '').split('/').slice(0, -1).join('/')
}

/** 同类型题没有可直接读取的题卡正文时的兜底（与旧版 generatePaper 的拼法一致）。 */
export function buildSimilarBody(question: string, answer: string, similarity: string): string {
  let body = `## 原题\n\n${question}`
  if (answer) body += `\n\n## 解题过程\n\n${answer}`
  if (similarity) body += `\n\n## 总结\n\n- 相似点：${similarity}`
  return body
}

function makeSimilarPaperItem(card: ComposeItem): PaperItem {
  const question = firstText(card.question)
  const answer = firstText(card.answer)
  const similarity = firstText(card.similarity)
  const relPath = firstText(card.relPath, card.composeId)
  const meta = normalizePaperMeta(card, card)
  meta.type = 'similar'
  meta.similarity = similarity
  return {
    composeId: card.composeId,
    kind: 'similar',
    relPath,
    dir: dirname(relPath),
    body: buildSimilarBody(question, answer, similarity),
    meta,
  }
}

/**
 * 旧版 generatePaper：用 /api/card?path= 读取完整题卡（错题与同类型题都会带 body）。
 * 同类型题读取失败时用候选池里的 question/answer/similarity 兜底；错题读取失败则抛出。
 */
export async function buildPreviewItem(card: ComposeItem): Promise<PaperItem> {
  const path = firstText(card.relPath, card.composeId)
  try {
    const raw = await apiGet<RawCard>(`/api/card?path=${encodeURIComponent(path)}`)
    const relPath = firstText(raw.relPath, card.relPath, card.composeId)
    return {
      composeId: card.composeId,
      kind: card.kind,
      relPath,
      dir: firstText(raw.dir, dirname(relPath)),
      body: textOf(raw.body),
      meta: normalizePaperMeta(raw, card),
    }
  } catch (cause) {
    if (card.kind !== 'similar') throw cause
    return makeSimilarPaperItem(card)
  }
}

/* ------------------------------------------------------------------ */
/* 已保存试卷（历史 / 编辑 / 查看）                                    */
/* ------------------------------------------------------------------ */

export interface PaperResultRow {
  id?: string
  label?: string
  correct?: boolean
  cause?: string
}

export interface SavedPaperItem {
  id: string
  file?: string
  kind?: string
  label?: string
  topic?: string
  point?: string
  date?: string
  student?: string
  question?: string
  answer?: string
  similarity?: string
  [key: string]: unknown
}

export interface SavedPaper {
  path?: string
  _id?: string
  title?: string
  student?: string
  scope?: string
  date?: string
  createdAt?: string
  completedAt?: string
  answerMode?: string
  results?: PaperResultRow[]
  items?: SavedPaperItem[]
  [key: string]: unknown
}

export function savedPaperPath(paper: SavedPaper): string {
  return firstText(paper.path, paper._id)
}

export interface HydratedPaper extends PaperSheetView {
  path: string
  answerMode: AnswerMode
  createdAt: string
  completedAt: string
  results: PaperResultRow[]
  hasSimilar: boolean
}

async function hydrateSavedItem(saved: SavedPaperItem): Promise<PaperItem> {
  const id = textOf(saved.id)
  const file = textOf(saved.file)
  if (saved.kind === 'similar') {
    const similarity = textOf(saved.similarity)
    return {
      composeId: id,
      kind: 'similar',
      relPath: file,
      dir: dirname(file),
      body: buildSimilarBody(textOf(saved.question || saved.label || ''), textOf(saved.answer || ''), similarity),
      meta: {
        student: textOf(saved.student),
        grade: '',
        date: textOf(saved.date),
        topic: textOf(saved.topic),
        point: textOf(saved.point),
        cause: '',
        difficulty: '',
        status: '候选',
        reviewCount: 0,
        source: '',
        type: 'similar',
        similarity,
        tags: [],
      },
    }
  }
  let raw: RawCard
  try {
    raw = await apiGet<RawCard>(`/api/card?path=${encodeURIComponent(file)}`)
  } catch (cause) {
    throw new Error(`读取题卡失败（${saved.label || file || id}）：${errorMessage(cause)}`)
  }
  const relPath = firstText(raw.relPath, file, id)
  return {
    composeId: id,
    kind: 'wrong',
    relPath,
    dir: firstText(raw.dir, dirname(relPath)),
    body: textOf(raw.body),
    meta: normalizePaperMeta(raw, {
      student: saved.student,
      topic: saved.topic,
      point: saved.point,
      date: saved.date,
      similarity: saved.similarity,
      kind: 'wrong',
    }),
  }
}

/** 旧版 hydrateHistoryPaper：错题重新读取题卡正文，同类型题用保存的 question/answer/similarity 重建。 */
export async function hydrateSavedPaper(paper: SavedPaper): Promise<HydratedPaper> {
  const savedItems = Array.isArray(paper.items) ? paper.items : []
  const items = await Promise.all(savedItems.map(item => hydrateSavedItem(item)))
  const date = paperHistoryDate(paper)
  const created = new Date(paper.createdAt || Date.now())
  const generatedAt = Number.isNaN(created.getTime()) ? '' : created.toLocaleDateString('zh-CN')
  return {
    path: savedPaperPath(paper),
    title: textOf(paper.title) || defaultPaperName(items.length, date),
    date,
    generatedAt,
    scope: paper.scope === 'all' ? 'all' : 'student',
    studentName: textOf(paper.student),
    answerMode: normalizeAnswerMode(paper.answerMode),
    createdAt: textOf(paper.createdAt),
    completedAt: textOf(paper.completedAt),
    results: Array.isArray(paper.results) ? paper.results : [],
    items,
    hasSimilar: items.some(item => item.kind === 'similar'),
  }
}

/** 旧版 paperHistoryDate：优先 date，其次 createdAt。 */
export function paperHistoryDate(paper: SavedPaper): string {
  return localDateKey(paper.date) || localDateKey(paper.createdAt)
}

export function historyDateInRange(value: string, from: string, to: string): boolean {
  if (!from && !to) return true
  if (!value) return false
  if (from && value < from) return false
  if (to && value > to) return false
  return true
}

/** 旧版 paperHistorySearchText：标题、学生、日期、录入状态、答案模式以及题目各字段。 */
export function paperHistorySearchText(paper: SavedPaper): string {
  const items = Array.isArray(paper.items) ? paper.items : []
  return [
    paper.title,
    paper.student,
    paper.scope === 'all' ? '跨学生' : '',
    paper.date,
    paper.completedAt ? '已录入' : '未录入',
    paper.answerMode,
    ...items.flatMap(item => [
      item.label, item.topic, item.point, item.student, item.file, item.question, item.answer, item.similarity,
      item.kind === 'similar' ? '同类型题' : '错题',
    ]),
  ].filter(Boolean).join(' ').toLowerCase()
}

export function filterPaperHistory(papers: SavedPaper[], query: string, from: string, to: string): SavedPaper[] {
  const q = query.trim().toLowerCase()
  return papers.filter(paper => {
    if (q && !paperHistorySearchText(paper).includes(q)) return false
    return historyDateInRange(paperHistoryDate(paper), from, to)
  })
}

/* ------------------------------------------------------------------ */
/* 试卷 HTML 渲染与 PDF 导出                                           */
/* ------------------------------------------------------------------ */

export interface PaperSheetView {
  title: string
  date: string
  scope: ScopeMode
  studentName: string
  generatedAt: string
  items: PaperItem[]
}

/** 旧版 paperSheetHtml 的只读版本（预览、历史查看与 PDF 共用同一份 HTML）。 */
export function renderPaperSheet(paper: PaperSheetView, answerMode: AnswerMode): string {
  const answers = answerMode !== 'none'
  const cross = paper.scope === 'all'
  const questions = paper.items.map((item, index) => {
    const meta = item.meta
    const source = [meta.date, meta.student, meta.topic].filter(Boolean).join(' · ')
    return `<section class="cuoti-paper-question">
      <div class="cuoti-paper-qtitle"><span>第 ${index + 1} 题</span><small>${cross && meta.student ? `${escapeHtml(meta.student)} · ` : ''}${escapeHtml(meta.topic || '')}${meta.point ? ' · ' + escapeHtml(meta.point) : ''}　${escapeHtml(meta.difficulty || '')}</small></div>
      <div class="cuoti-md">${renderMarkdown(paperQuestionBody(item.body), item.dir || '')}</div>
      <div class="cuoti-paper-redo"><span>重做区</span></div>
      <div class="cuoti-paper-result">重做结果：□ 对　□ 错　　错因：________________</div>
      <div class="cuoti-paper-source">来源：${escapeHtml(source)}</div>
    </section>`
  }).join('')
  const answerBlock = answers
    ? `<section class="cuoti-paper-answers"><h2>答案与提示</h2>${paper.items.map((item, index) => `<div class="cuoti-paper-answer"><h3>第 ${index + 1} 题</h3><div class="cuoti-md">${renderMarkdown(paperAnswerBody(item.body, answerMode), item.dir || '')}</div></div>`).join('')}</section>`
    : ''
  return `<article class="cuoti-paper-sheet">
    <header class="cuoti-paper-head">
      <div class="cuoti-paper-kicker">初中数学 · MISTAKE REVIEW PAPER</div>
      <h1>错题重组卷</h1>
      <div class="cuoti-paper-name">${escapeHtml(paper.title || '错题重组卷')}</div>
      <div class="cuoti-paper-meta">题数：${paper.items.length}　·　日期：${escapeHtml(paper.date || '')}　·　生成：${escapeHtml(paper.generatedAt || '')}</div>
      <div class="cuoti-paper-studentline">姓名：${cross ? '________________' : escapeHtml(paper.studentName || '________________')}　　日期：________________　　得分：________</div>
      <p class="cuoti-paper-instruction">先独立重做，不看答案；做完在每题下方记录对错和错因。</p>
    </header>
    ${questions}
    ${answerBlock}
  </article>`
}

/** 旧版 paperExportHtml：把 /styles.css 内联进打印 HTML，供 /api/export/pdf 使用。 */
export function buildPaperExportHtml(paper: PaperSheetView, answerMode: AnswerMode, css: string): string {
  const article = renderPaperSheet(paper, answerMode)
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <base href="${escapeHtml(location.origin)}/">
  <title>${escapeHtml(paper.title || '错题重组卷')}</title>
  <style>${css}</style>
</head>
<body>${article}</body>
</html>`
}

export function sanitizePdfTitle(title: string): string {
  return String(title || '错题重组卷').replace(/[\\/:*?"<>|]/g, '-').trim() || '错题重组卷'
}

/** 解析 Content-Disposition（优先 filename*=UTF-8''…，其次 filename="…"）。 */
export function filenameFromDisposition(header: string | null): string {
  if (!header) return ''
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
  if (star) {
    const raw = star[1].trim().replace(/^"|"$/g, '')
    try { return decodeURIComponent(raw) } catch { return raw }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(header)
  const raw = (plain?.[1] || plain?.[2] || '').trim()
  if (!raw) return ''
  try { return decodeURIComponent(raw) } catch { return raw }
}

function downloadBlob(blob: Blob, filename: string): void {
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

/**
 * 导出 PDF：与旧版一致，POST /api/export/pdf { html, filename }，拿到 PDF 二进制后触发下载。
 * 返回实际下载的文件名。
 */
export async function exportPaperPdf(paper: PaperSheetView, answerMode: AnswerMode): Promise<string> {
  const cssResponse = await fetch('/styles.css', { cache: 'no-store', credentials: 'same-origin' })
  if (!cssResponse.ok) throw new Error(`无法加载试卷打印样式（HTTP ${cssResponse.status}）`)
  const css = await cssResponse.text()
  const html = buildPaperExportHtml(paper, answerMode, css)
  const suggested = `${sanitizePdfTitle(paper.title)}.pdf`
  const response = await fetch('/api/export/pdf', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/pdf' },
    credentials: 'same-origin',
    body: JSON.stringify({ html, filename: suggested }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error || `导出 PDF 失败（HTTP ${response.status}）`)
  }
  const blob = await response.blob()
  const name = filenameFromDisposition(response.headers.get('Content-Disposition')) || suggested
  downloadBlob(blob, name)
  return name
}
