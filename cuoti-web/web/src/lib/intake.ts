/**
 * 录入页（错题 / 同类型题）的共享类型与纯函数辅助。
 * 字段与旧版 public/app.js 的 intake / similar 流程及 Java 接口保持一致。
 */
import { gradeGroup } from '../../../public/core/bank.js'
import { normalizeTagList as normalizeTagListRaw } from '../../../public/core/tags.js'
import { assetUrl } from './markdown'
import type { BankCard, DashboardData, StudentSummary } from '../types'

export type IntakeKind = 'wrong' | 'similar'

export interface TaxonomyTopic {
  id: string
  name: string
  grade: string
  points: string[]
  commonErrors?: string[]
}

export interface Taxonomy {
  grades: string[]
  topics: TaxonomyTopic[]
  causes: string[]
  difficulty: string[]
  statuses: string[]
  aiEnabled?: boolean
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const IMAGE_RESIZE_THRESHOLD = 1.2 * 1024 * 1024
export const DEFAULT_GRADES = ['七上', '七下', '八上', '八下', '九上', '九下']
export const DEFAULT_CAUSES = ['计算失误', '审题偏差', '概念不清', '步骤不规范', '公式定理记错', '思路不会', '分类讨论遗漏', '数形结合不足', '知识迁移不足', '时间不够']
export const DEFAULT_DIFFICULTIES = ['易', '中', '难']
export const DEFAULT_STATUSES = ['待分析', '已分析']

export interface IntakeStep {
  title: string
  detail: string
}

/** 服务端 /api/analyze 或 /api/similar/analyze 返回的分析草稿（字段较松，按需读取）。 */
export interface IntakeDraft {
  mode?: string
  question?: string
  topic?: string
  topic_id?: string
  topicId?: string
  point?: string
  cause?: string
  difficulty?: string
  answer?: string
  analysis?: string
  steps?: IntakeStep[]
  title?: string
  confidence?: string
  aiError?: string
  unclear?: string[]
  model?: string
  [key: string]: unknown
}

export interface IntakeImagePayload {
  name?: string
  path?: string
  url?: string
  role?: string
}

/** /api/similar/find 返回的单道同类型题（已由后端规范化，前端可继续编辑后写回）。 */
export interface SimilarCandidate {
  type?: string
  kind?: string
  question?: string
  answer?: string
  analysis?: string
  similarity?: string
  difficulty?: string
  topic?: string
  topicId?: string
  topic_id?: string
  point?: string
  cause?: string
  source?: string
  tags?: string[]
  notes?: string
  images?: IntakeImagePayload[]
  relatedWrongIds?: string[]
  status?: string
  reviewCount?: number
  body?: string
  [key: string]: unknown
}

export interface SimilarSource {
  id?: string
  relPath?: string
  student?: string
  grade?: string
  date?: string
  question?: string
  answer?: string
  analysis?: string
  topic?: string
  point?: string
  cause?: string
  difficulty?: string
  tags?: string[]
  [key: string]: unknown
}

export interface SimilarFindResult {
  items: SimilarCandidate[]
  model?: string
  source?: SimilarSource
}

export interface SavedSimilarItem {
  id?: string
  relPath?: string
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
  tags?: string[]
  source?: string
  question?: string
  answer?: string
  analysis?: string
  similarity?: string
  relatedWrongIds?: string[]
  relatedWrongs?: Array<{ relPath?: string; id?: string; topic?: string; student?: string; date?: string }>
  [key: string]: unknown
}

export interface SimilarSaveResponse {
  items: SavedSimilarItem[]
  created?: number
  merged?: number
}

export interface SimilarAnalysisDraft {
  question?: string
  answer?: string
  analysis?: string
  unclear?: string[]
}

export interface SimilarAnalyzeResponse {
  analysis: SimilarAnalysisDraft
  model?: string
  source?: SimilarSource
}

export interface SavedWrongCard {
  path?: string
  image?: string
  date?: string
}

export interface StudentCreated {
  name?: string
  grade?: string
  [key: string]: unknown
}

export function normalizeTags(value: unknown): string[] {
  return normalizeTagListRaw(value as string | string[] | null | undefined)
}

/** 旧版 nameTone 的移植：按姓名落到 2~4 号头像色。 */
export function nameTone(name: string): number {
  let hash = 0
  for (const char of String(name || '')) hash = (hash * 31 + (char.codePointAt(0) || 0)) % 997
  return (hash % 4) + 1
}

export interface GradeTab {
  id: string
  label: string
  count: number
}

/** 旧版 intakeGradeTabs：全部 + 七/八/九年级 + 其他（仅有学生时显示）。 */
export function intakeGradeTabs(students: StudentSummary[]): GradeTab[] {
  const counts = new Map<string, number>()
  for (const student of students || []) {
    const grade = String(gradeGroup(student.grade))
    counts.set(grade, (counts.get(grade) || 0) + 1)
  }
  const tabs: GradeTab[] = [{ id: 'all', label: '全部', count: (students || []).length }]
  for (const grade of ['七年级', '八年级', '九年级', '其他']) {
    if (grade === '其他' && !counts.get(grade)) continue
    tabs.push({ id: grade, label: grade, count: counts.get(grade) || 0 })
  }
  return tabs
}

/** 旧版 intakeFilteredStudents：年级 + 姓名/年级/分组搜索。 */
export function filterIntakeStudents(students: StudentSummary[], grade: string, query: string): StudentSummary[] {
  const q = String(query || '').trim().toLowerCase()
  return (students || []).filter(student => {
    if (grade !== 'all' && String(gradeGroup(student.grade)) !== grade) return false
    if (!q) return true
    return [student.name, student.grade, student.group].filter(Boolean).join(' ').toLowerCase().includes(q)
  })
}

/** 旧版 intakeTopics：按学生当前年级过滤专题；未选学生（通用）时显示全部。 */
export function intakeTopics(taxonomy: Taxonomy | null, student: StudentSummary | null): TaxonomyTopic[] {
  if (!taxonomy) return []
  return taxonomy.topics.filter(topic => !student?.grade || topic.grade === student.grade)
}

export function collectStudents(data: DashboardData | null | undefined): StudentSummary[] {
  return data?.students || []
}

/** 从 dashboard 汇总所有错题（不含同类型题），供「AI 找同类型题」选择来源。 */
export function collectWrongCards(data: DashboardData | null | undefined): BankCard[] {
  if (!data) return []
  const cards: BankCard[] = []
  for (const student of data.students || []) {
    for (const card of student.cards || []) {
      const cardType = String(card.type || card.kind || '')
      if (cardType === 'similar') continue
      cards.push({
        ...card,
        type: 'wrong',
        kind: 'wrong',
        student: String(card.student || student.name || ''),
        studentName: String(card.studentName || card.student || student.name || ''),
        grade: String(card.grade || card.studentGrade || student.grade || ''),
        relPath: String(card.relPath || ''),
      })
    }
  }
  return cards.sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')))
}

export function todayLabel(): string {
  return new Date().toLocaleDateString('zh-CN')
}

export function difficultyKind(value: string | undefined | null): 'easy' | 'medium' | 'hard' | '' {
  if (value === '易') return 'easy'
  if (value === '难') return 'hard'
  if (value === '中') return 'medium'
  return ''
}

/** 把请求错误统一成中文提示：网络错误改用中文说明，非中文错误信息加中文前缀。 */
export function errorText(cause: unknown, fallback: string): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  const message = raw.trim()
  if (!message) return fallback
  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(message)) {
    return `${fallback}：网络连接失败，请检查网络后重试`
  }
  if (!/[\u4e00-\u9fa5]/.test(message)) return `${fallback}（${message}）`
  return message
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

/** 旧版 prepareIntakeImage：超过 1.2MB 的图片缩放到最长边 1600 并转 JPEG(0.82)，失败时回退原图。 */
export async function prepareIntakeImage(file: File): Promise<string> {
  if (file.size <= IMAGE_RESIZE_THRESHOLD) return fileToDataUrl(file)
  const raw = await fileToDataUrl(file)
  return new Promise<string>(resolve => {
    const image = new Image()
    image.onload = () => {
      try {
        const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) {
          resolve(raw)
          return
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      } catch {
        resolve(raw)
      }
    }
    image.onerror = () => resolve(raw)
    image.src = raw
  })
}

/** 题卡图片地址：data URL / http(s) 直接使用，其余走 /api/asset。 */
export function mediaSrc(path: string | undefined | null): string {
  const value = String(path || '').trim()
  if (!value) return ''
  if (/^data:image\//i.test(value)) return value
  return assetUrl(value)
}

/** 同类型题候选的题目/解答图片分组（role=solution 为解答图片）。 */
export function candidateImages(item: Pick<SimilarCandidate, 'images'>, role: 'question' | 'solution'): IntakeImagePayload[] {
  return (item.images || []).filter(image => {
    const imageRole = String(image.role || 'question')
    return role === 'solution' ? imageRole === 'solution' : imageRole !== 'solution'
  })
}

/** 类似 structuredClone 的深浅拷贝：草稿只含普通 JSON 数据。 */
export function cloneDraft<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T
}
