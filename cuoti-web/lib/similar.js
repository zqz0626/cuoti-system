import crypto from 'node:crypto'

const MAX_IMAGES_PER_ROLE = 8
const MAX_IMAGE_LENGTH = 4 * 1024 * 1024
const IMAGE_DATA_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i
const IMAGE_URL_RE = /^https?:\/\/[^\s]+$/i
const MD_IMAGE_RE = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g

function text(value) {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join('\n')
  if (value && typeof value === 'object') {
    return text(value.title ? [value.title, value.detail || value.content].filter(Boolean).join('：') : Object.values(value))
  }
  return String(value ?? '').trim()
}

function list(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) return value.split(/[,，\s]+/)
  return []
}

function normalizeKey(value) {
  return text(value).normalize('NFKC').toLowerCase().replace(/[\s\u3000\p{P}\p{S}]+/gu, '')
}

function imageUrl(value) {
  const raw = text(value).replace(/^<|>$/g, '')
  if (!raw || raw.length > MAX_IMAGE_LENGTH) return ''
  if (IMAGE_DATA_RE.test(raw) || IMAGE_URL_RE.test(raw)) return raw
  return ''
}

function imageObject(value, role, index) {
  let url = ''
  let name = ''
  if (typeof value === 'string') url = imageUrl(value)
  else if (value && typeof value === 'object') {
    url = imageUrl(value.url || value.path || value.dataUrl || value.src || value.image)
    name = text(value.caption || value.alt || value.name || '')
  }
  if (!url) return null
  return {
    name: name || `${role === 'solution' ? '解答图片' : '题目图片'} ${index + 1}`,
    path: url,
    role,
  }
}

function collectImages(target, value, role) {
  for (const item of list(value)) {
    if (target.length >= MAX_IMAGES_PER_ROLE) break
    const image = imageObject(item, role, target.length)
    if (image) target.push(image)
  }
}

function extractMarkdownImages(value, role = 'question') {
  const images = []
  const cleaned = String(value || '').replace(MD_IMAGE_RE, (_, alt, source) => {
    const image = imageObject(source, role, images.length)
    if (image) images.push({ ...image, name: text(alt) || image.name })
    return text(alt) ? `（图片：${text(alt)}）` : '（见图片）'
  })
  return { text: cleaned, images }
}

function uniqueImages(images) {
  const seen = new Set()
  return images.filter(image => {
    if (!image?.path || seen.has(image.path)) return false
    seen.add(image.path)
    return true
  })
}

export function buildSimilarBody(record) {
  const parts = [`## 原题\n\n${record.question || '（见题图）'}`]
  if (record.analysis) parts.push(`## 解题过程\n\n${record.analysis}`)
  if (record.answer) parts.push(`## 答案\n\n${record.answer}`)
  if (record.similarity) parts.push(`## 相似点\n\n- ${record.similarity}`)
  if (record.source) parts.push(`## 来源\n\n${record.source}`)
  if (record.notes) parts.push(`## 补充备注\n\n${record.notes}`)
  return parts.join('\n\n')
}

/**
 * Normalize one AI/client similar-question item into the single shape that can
 * be shown in the preview and persisted directly as a bank card.
 */
export function normalizeSimilarItem(raw, context = {}) {
  if (!raw || typeof raw !== 'object') return null
  const source = context.source || {}
  let question = text(raw.question ?? raw.stem ?? raw.problem ?? '')
  let analysis = text(raw.analysis ?? raw.explanation ?? raw.solutionText ?? raw.solution ?? '')
  let answer = text(raw.answer ?? raw.correctAnswer ?? '')
  const questionImages = []
  const solutionImages = []

  const extractedQuestion = extractMarkdownImages(question, 'question')
  question = extractedQuestion.text
  questionImages.push(...extractedQuestion.images)

  const extractedAnalysis = extractMarkdownImages(analysis, 'solution')
  analysis = extractedAnalysis.text
  solutionImages.push(...extractedAnalysis.images)

  const extractedAnswer = extractMarkdownImages(answer, 'solution')
  answer = extractedAnswer.text
  solutionImages.push(...extractedAnswer.images)

  collectImages(questionImages, raw.questionImages || raw.questionImage, 'question')
  collectImages(solutionImages, raw.solutionImages || raw.solutionImage, 'solution')
  collectImages(solutionImages, raw.answerImages || raw.explanationImages, 'solution')
  for (const rawImage of list(raw.images)) {
    const roleHint = rawImage && typeof rawImage === 'object'
      ? text(rawImage.role || rawImage.kind || rawImage.type || '')
      : ''
    const solutionRole = /^(?:solution|answer|explanation|analysis|解答|答案|解析)$/i.test(roleHint)
    const role = solutionRole ? 'solution' : 'question'
    const image = imageObject(rawImage, role, (role === 'solution' ? solutionImages : questionImages).length)
    if (image) (role === 'solution' ? solutionImages : questionImages).push(image)
  }

  if (!question && !questionImages.length) return null

  if (Array.isArray(raw.steps) && raw.steps.length) {
    const stepText = raw.steps.map((step, index) => {
      if (typeof step === 'string') return `${index + 1}. ${step}`
      const detail = text(step?.detail || step?.content || '')
      return detail ? `${index + 1}. **${text(step?.title) || `第 ${index + 1} 步`}**：${detail}` : ''
    }).filter(Boolean).join('\n')
    if (stepText) analysis = [analysis, stepText].filter(Boolean).join('\n\n')
  }

  const sourceText = text(raw.source) || 'AI 生成同类型题'
  const record = {
    type: 'similar',
    kind: 'similar',
    question,
    answer,
    analysis,
    similarity: text(raw.similarity ?? raw.why ?? raw.commonality ?? ''),
    difficulty: ['易', '中', '难'].includes(text(raw.difficulty)) ? text(raw.difficulty) : (source.difficulty || '中'),
    topic: text(raw.topic) || source.topic || source.meta?.topic || '未分类',
    topicId: text(raw.topicId ?? raw.topic_id) || source.topicId || source.meta?.topic_id || '',
    point: text(raw.point) || source.point || source.meta?.point || '',
    cause: text(raw.cause) || source.cause || source.meta?.cause || '待分析',
    source: sourceText,
    tags: [...new Set(list(raw.tags).map(text).filter(Boolean))].slice(0, 20),
    notes: text(raw.notes),
    images: uniqueImages([...questionImages, ...solutionImages]).map((image, index) => ({ ...image, name: image.name || `图片 ${index + 1}` })),
    relatedWrongIds: [...new Set([...list(raw.relatedWrongIds).map(text).filter(Boolean), context.sourceId].filter(Boolean))],
  }
  record.status = text(raw.status) === '待分析' ? '待分析' : '已分析'
  record.reviewCount = Math.max(0, Number(raw.reviewCount) || 0)
  record.body = buildSimilarBody(record)
  record.dedupeKey = similarDedupeKey(record)
  return record
}

export function normalizeSimilarItems(data, context = {}) {
  const rawItems = Array.isArray(data?.items) ? data.items
    : Array.isArray(data?.candidates) ? data.candidates
      : Array.isArray(data) ? data
        : []
  const items = []
  for (const raw of rawItems) {
    const item = normalizeSimilarItem(raw, context)
    if (item) items.push(item)
  }
  return items
}

export function similarDedupeKey(record) {
  const questionKey = normalizeKey(record.question)
  const firstQuestionImage = (record.images || []).find(image => image.role === 'question')?.path || ''
  const seed = questionKey || firstQuestionImage
  return crypto.createHash('sha1').update(seed).digest('hex')
}

export function parseLegacySimilarCandidates(body) {
  const candidates = []
  let current = null
  const push = () => {
    if (current && current.question) candidates.push(current)
    current = null
  }
  for (const raw of String(body || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    const heading = /^###\s+(.+)$/.exec(line)
    if (heading) {
      push()
      current = { title: heading[1].trim(), question: '', answer: '', difficulty: '', source: '', similarity: '' }
      continue
    }
    if (!current) continue
    const item = /^-\s*([^：:]+)[：:]\s*(.*)$/.exec(line)
    if (item) {
      const key = item[1].trim()
      const value = item[2].trim()
      if (key === '题目摘录') current.question = value
      else if (key === '答案/提示') current.answer = value
      else if (key === '难度') current.difficulty = value
      else if (key === '来源') current.source = value
      else if (key === '相似点') current.similarity = value
      continue
    }
    const bullet = /^-\s+(.+)$/.exec(line)
    if (bullet && !current.question) {
      const value = bullet[1].trim()
      const answer = /^(.*?)答案[：:]\s*(.*)$/.exec(value)
      current.question = (answer ? answer[1] : value).trim()
      current.answer = answer ? answer[2].trim() : ''
    }
  }
  push()
  return candidates
}

export function markdownSection(body, names = []) {
  const wanted = new Set(names.map(name => String(name).trim()))
  let current = ''
  const picked = []
  for (const raw of String(body || '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(raw)
    if (heading) {
      current = heading[1].trim()
      continue
    }
    if (wanted.has(current)) picked.push(raw)
  }
  return picked.join('\n').trim()
}

/**
 * Normalize a normal (non-diagnostic) solution returned by the
 * `similar_analysis` scenario. No cause/error-diagnosis fields are kept.
 */
export function normalizeSimilarAnalysis(data, source = {}) {
  let raw = data && typeof data === 'object' ? data : {}
  if (raw.analysis && typeof raw.analysis === 'object' && !Array.isArray(raw.analysis)) raw = raw.analysis
  const question = text(raw.question ?? raw.stem ?? raw.problem ?? '') || String(source.question || '').trim() || markdownSection(source.body, ['原题', '题目'])
  const answer = text(raw.answer ?? raw.correctAnswer ?? raw.final_answer ?? '')
  let analysis = text(raw.analysis ?? raw.explanation ?? raw.solution ?? raw.solution_text ?? '')
  const steps = Array.isArray(raw.steps) ? raw.steps : []
  const stepText = steps.map((step, index) => {
    if (typeof step === 'string') return `${index + 1}. ${step}`
    const detail = text(step?.detail || step?.content || '')
    if (!detail) return ''
    return `${index + 1}. **${text(step?.title) || `第 ${index + 1} 步`}**：${detail}`
  }).filter(Boolean).join('\n')
  if (stepText) analysis = [analysis, stepText].filter(Boolean).join('\n\n')
  if (!answer && !analysis) return null
  const unclear = Array.isArray(raw.unclear) ? raw.unclear.map(text).filter(Boolean) : (text(raw.unclear) ? [text(raw.unclear)] : [])
  return {
    question: question || '',
    answer,
    analysis,
    unclear,
  }
}
