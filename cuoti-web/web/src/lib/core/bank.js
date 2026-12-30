/**
 * 题库（错题 + 同类型题）纯函数：类型/状态归一、筛选、搜索、排序。
 * 不读写 DOM，不依赖全局 state，原生前端与 Vue 版共用。
 */

/**
 * @param {Record<string, any>} card
 * @returns {'wrong' | 'similar'}
 */
export function cardType(card) {
  return card?.type === 'similar' || card?.kind === 'similar' ? 'similar' : 'wrong'
}

/**
 * 状态列只有两种：已分析 / 待分析（旧状态统一归并为待分析）。
 * @param {unknown} value
 * @returns {'已分析' | '待分析'}
 */
export function normalizeCardStatus(value) {
  return value === '已分析' ? '已分析' : '待分析'
}

/**
 * @param {string} grade 如 "七上"、"八年级"
 * @returns {'七年级' | '八年级' | '九年级' | '其他'}
 */
export function gradeGroup(grade) {
  const first = String(grade || '').charAt(0)
  return { 七: '七年级', 八: '八年级', 九: '九年级' }[first] || '其他'
}

/**
 * 取某个筛选维度上的展示值。
 * @param {Record<string, any>} card
 * @param {'status' | 'topic' | 'point' | 'cause'} field
 * @returns {string}
 */
export function bankFilterValue(card, field) {
  if (field === 'status') return normalizeCardStatus(card?.status)
  if (field === 'topic') return String(card?.topic || '未分类')
  if (field === 'point') return String(card?.point || '未填写')
  if (field === 'cause') return String(card?.cause || '未填写')
  return ''
}

/**
 * 某维度的可选项：状态固定两项；其他去重排序，"未…" 值排在后面。
 * @param {Record<string, any>[]} cards
 * @param {'status' | 'topic' | 'point' | 'cause'} field
 * @returns {string[]}
 */
export function bankFilterOptions(cards, field) {
  if (field === 'status') return ['待分析', '已分析']
  const values = [...new Set((Array.isArray(cards) ? cards : []).map(card => bankFilterValue(card, field)).filter(Boolean))]
  return values.sort((left, right) => {
    const leftMissing = left.startsWith('未') ? 1 : 0
    const rightMissing = right.startsWith('未') ? 1 : 0
    return leftMissing - rightMissing || left.localeCompare(right, 'zh-CN')
  })
}

/**
 * 题库搜索文本：学生/专题/知识点/错因/来源/日期/状态/标签/类型 + 同类型题的题目、答案、解析。
 * 错题摘要没有题干，因此不搜题干。
 * @param {Record<string, any>} card
 * @returns {string}
 */
export function bankSearchText(card) {
  return [
    card?.student, card?.studentName, card?.topic, card?.point, card?.cause, card?.source, card?.date, card?.status,
    card?.question, card?.answer, card?.analysis, card?.similarity,
    cardType(card) === 'similar' ? '同类型题' : '错题',
    ...(Array.isArray(card?.tags) ? card.tags : []),
  ].filter(Boolean).join(' ').toLowerCase()
}

/**
 * 题库筛选：所有条件与搜索取交集。
 * @param {Record<string, any>[]} cards
 * @param {{ query?: string, type?: string, status?: string, topic?: string, point?: string, cause?: string, tag?: string, grade?: string }} [filters]
 * @returns {Record<string, any>[]}
 */
export function filterBankCards(cards, filters = {}) {
  const list = Array.isArray(cards) ? cards : []
  const q = String(filters.query || '').trim().toLowerCase()
  const rawGrade = String(filters.grade || '').trim()
  const grade = rawGrade === 'all' ? '' : rawGrade
  const tag = String(filters.tag || 'all')
  const type = String(filters.type || 'all')
  return list.filter(card => {
    if (grade && gradeGroup(card.grade || card.studentGrade) !== grade) return false
    if (tag !== 'all' && !(Array.isArray(card.tags) ? card.tags : []).includes(tag)) return false
    if (type !== 'all' && cardType(card) !== type) return false
    for (const field of ['status', 'topic', 'point', 'cause']) {
      const value = filters[field]
      if (value && value !== 'all' && bankFilterValue(card, field) !== value) return false
    }
    if (q && !bankSearchText(card).includes(q)) return false
    return true
  })
}

/**
 * 题库排序：日期方向（desc 默认 / asc），次级按学生、专题的中文排序，保持稳定。
 * @param {Record<string, any>[]} cards
 * @param {'desc' | 'asc'} [direction]
 * @returns {Record<string, any>[]}
 */
export function sortBankCards(cards, direction = 'desc') {
  const sign = direction === 'asc' ? 1 : -1
  return [...(Array.isArray(cards) ? cards : [])].sort((a, b) => (
    String(a.date || '').localeCompare(String(b.date || '')) * sign
    || String(a.studentName || a.student || '').localeCompare(String(b.studentName || b.student || ''), 'zh-CN')
    || String(a.topic || '').localeCompare(String(b.topic || ''), 'zh-CN')
  ))
}
