import crypto from 'node:crypto'
import { mongoDatabase } from './mongo-store.js'
import { createZip, readZip } from './zip.js'
import { logDataAuditEvent } from './data-audit.js'

export const EXPORT_FIELD_GROUPS = [
  {
    id: 'student',
    label: '学生',
    fields: [
      { key: 'student.name', label: '学生姓名', required: true },
      { key: 'student.grade', label: '年级', required: true },
      { key: 'student.group', label: '分组 / 班级', required: true },
    ],
  },
  {
    id: 'card',
    label: '题库',
    fields: [
      { key: 'card.question', label: '题目', required: true },
      { key: 'card.myAnswer', label: '学生答案', required: true },
      { key: 'card.correctAnswer', label: '正确答案', required: true },
      { key: 'card.analysis', label: '解析 / 过程', required: true },
      { key: 'card.topic', label: '专题' },
      { key: 'card.point', label: '知识点', required: true },
      { key: 'card.cause', label: '错因', required: true },
      { key: 'card.difficulty', label: '难度', required: true },
      { key: 'card.date', label: '日期', required: true },
      { key: 'card.tags', label: '标签' },
      { key: 'card.source', label: '来源' },
      { key: 'card.status', label: '状态' },
      { key: 'card.images', label: '图片', required: true },
    ],
  },
]

const EXPORT_FIELD_LIST = EXPORT_FIELD_GROUPS.flatMap(group => group.fields)
const EXPORT_FIELD_KEYS = new Set(EXPORT_FIELD_LIST.map(field => field.key))

function selectedExportFields(value) {
  if (!Array.isArray(value)) return new Set(EXPORT_FIELD_KEYS)
  const keys = value.map(key => String(key || '').trim())
  if (keys.includes('card.content')) keys.push('card.question', 'card.myAnswer', 'card.correctAnswer', 'card.analysis')
  const required = EXPORT_FIELD_LIST.filter(field => field.required).map(field => field.key)
  return new Set([...required, ...keys.filter(key => EXPORT_FIELD_KEYS.has(key))])
}

function replaceNamesDeep(value, aliases) {
  if (typeof value === 'string') {
    let text = value
    for (const [from, to] of aliases) if (from && text.includes(from)) text = text.split(from).join(to)
    return text
  }
  if (Array.isArray(value)) return value.map(item => replaceNamesDeep(item, aliases))
  if (value && typeof value === 'object') {
    const result = {}
    for (const [key, item] of Object.entries(value)) result[key] = replaceNamesDeep(item, aliases)
    return result
  }
  return value
}

function splitCardBody(body) {
  const text = String(body || '')
  const first = text.search(/^##\s+/m)
  if (first < 0) return { prefix: text.trim(), sections: [] }
  const prefix = text.slice(0, first).trim()
  const rest = text.slice(first)
  const sections = []
  const re = /^##\s+([^\n]+)\n?/gm
  let match
  let last = null
  while ((match = re.exec(rest))) {
    if (last) sections.push({ heading: last.heading, content: rest.slice(last.start, match.index).trim() })
    last = { heading: match[1].trim(), start: re.lastIndex }
  }
  if (last) sections.push({ heading: last.heading, content: rest.slice(last.start).trim() })
  return { prefix, sections }
}

function filterWrongCardBody(body, fields) {
  const text = String(body || '')
  if (!text) return ''
  const contentKeys = ['card.question', 'card.myAnswer', 'card.correctAnswer', 'card.analysis']
  if (!contentKeys.some(key => fields.has(key))) return ''
  const { prefix, sections } = splitCardBody(text)
  const parts = []
  if (prefix) parts.push(prefix)
  for (const section of sections) {
    const heading = section.heading
    let content = section.content
    if (heading === '原题') {
      const marker = content.search(/\*\*我的答案：\*\*|\*\*正确答案：\*\*/)
      const questionPart = (marker >= 0 ? content.slice(0, marker) : content).trim()
      const myAnswer = (content.match(/\*\*我的答案：\*\*\s*([\s\S]*?)(?=\n\s*\n|\n\*\*正确答案：\*\*|$)/) || [])[1] || ''
      const correctAnswer = (content.match(/\*\*正确答案：\*\*\s*([\s\S]*?)$/) || [])[1] || ''
      const chunks = []
      if (fields.has('card.question')) chunks.push(questionPart)
      if (fields.has('card.myAnswer')) chunks.push(`**我的答案：** ${myAnswer.trim()}`)
      if (fields.has('card.correctAnswer')) chunks.push(`**正确答案：** ${correctAnswer.trim()}`)
      if (chunks.length) parts.push(`## ${heading}\n\n${chunks.filter(Boolean).join('\n\n')}`)
      continue
    }
    if (heading === '解题过程') {
      if (!fields.has('card.analysis')) continue
      if (!fields.has('card.correctAnswer')) content = content.replace(/\*\*答案：\*\*[^\n]*\n?/g, '').trim()
      if (content) parts.push(`## ${heading}\n\n${content}`)
      continue
    }
    if (heading === '补充备注') {
      if (!fields.has('card.analysis')) continue
      if (content) parts.push(`## ${heading}\n\n${content}`)
      continue
    }
    if (heading === '错因' && !fields.has('card.cause')) continue
    if (heading === '来源' && !fields.has('card.source')) continue
    if (heading === '总结' && (!fields.has('card.point') || !fields.has('card.topic'))) {
      content = content.replace(/^- 识别信号：.*(?:\n|$)/gm, '').trim()
    }
    if (content) parts.push(`## ${heading}\n\n${content}`)
  }
  let result = parts.join('\n\n')
  if (!fields.has('card.images')) result = result.replace(/!\[[^\]]*\]\([^)]*\)\n?/g, '')
  return result.trim()
}

function buildSimilarCardBody(record, fields) {
  const parts = []
  if (fields.has('card.question')) parts.push(`## 原题\n\n${record.question || '（见题图）'}`)
  if (fields.has('card.analysis')) {
    if (record.analysis) parts.push(`## 解题过程\n\n${record.analysis}`)
    if (record.similarity) parts.push(`## 相似点\n\n- ${record.similarity}`)
    if (record.notes) parts.push(`## 补充备注\n\n${record.notes}`)
  }
  if (fields.has('card.correctAnswer') && record.answer) parts.push(`## 答案\n\n${record.answer}`)
  if (fields.has('card.source') && record.source) parts.push(`## 来源\n\n${record.source}`)
  let result = parts.join('\n\n')
  if (!fields.has('card.images')) result = result.replace(/!\[[^\]]*\]\([^)]*\)\n?/g, '')
  return result
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function multiline(value) {
  return escapeHtml(value).replace(/\n/g, '<br>')
}

export function paperPdfHtml(paper) {
  const items = Array.isArray(paper?.items) ? paper.items : []
  const questions = items.map((item, index) => `<section class="item">
    <div class="item-head"><b>${index + 1}.</b> <span>${escapeHtml(item.topic || '未分类')}${item.point ? ` · ${escapeHtml(item.point)}` : ''}${item.student ? ` · ${escapeHtml(item.student)}` : ''}</span></div>
    <div class="question">${multiline(item.question || item.label || '（题目内容见原卷）')}</div>
  </section>`).join('')
  const answers = items.map((item, index) => `<section class="answer">
    <div><b>${index + 1}.</b> ${multiline(item.answer || '（未录入答案）')}</div>
  </section>`).join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#222;line-height:1.65;padding:24px;font-size:14px}
    h1{font-size:22px;margin:0 0 6px} .meta{color:#666;font-size:12px;margin-bottom:18px}
    h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:4px;margin:22px 0 12px}
    .item{padding:7px 0;break-inside:avoid} .item-head{font-size:12px;color:#666;margin-bottom:4px}
    .question{white-space:normal} .answer{padding:4px 0;font-size:12px} .answer b{color:#555}
    .footer{margin-top:24px;color:#888;font-size:11px;border-top:1px solid #eee;padding-top:8px}
  </style></head><body>
    <h1>${escapeHtml(paper?.title || '错题重组卷')}</h1>
    <div class="meta">学生：${escapeHtml(paper?.student || '')} · 日期：${escapeHtml(paper?.date || '')} · 共 ${items.length} 题</div>
    <h2>题目</h2>${questions}
    <h2>参考答案</h2>${answers}
    <div class="footer">由 cuoti-web 导出 · 仅 PDF 查看 · 请在系统外妥善保管</div>
  </body></html>`
}

export function reportPdfHtml(doc) {
  const result = doc?.data && typeof doc.data === 'object' ? doc.data : {}
  const period = result.period || doc.period || {}
  const metrics = Array.isArray(result.metrics) ? result.metrics : []
  const findings = Array.isArray(result.findings) ? result.findings : []
  const suggestions = Array.isArray(result.suggestions) ? result.suggestions : []
  const nextSteps = Array.isArray(result.next_steps) ? result.next_steps : []
  const unclear = Array.isArray(result.unclear) ? result.unclear : []
  const metricsHtml = metrics.length ? `<section><h2>关键指标</h2><div class="metrics">${metrics.map(item => {
    const metric = item && typeof item === 'object' ? item : { label: '', value: item }
    return `<div class="metric"><span>${escapeHtml(metric.label || '')}</span><b>${escapeHtml(metric.value ?? '')}</b></div>`
  }).join('')}</div></section>` : ''
  const findingsHtml = findings.length ? `<section><h2>主要发现</h2>${findings.map((item, index) => {
    const finding = item && typeof item === 'object' ? item : { title: item, detail: '', evidence: [] }
    const evidence = Array.isArray(finding.evidence) && finding.evidence.length ? `<ul>${finding.evidence.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` : ''
    return `<article class="finding"><h3>${index + 1}. ${escapeHtml(finding.title || '')}</h3>${finding.detail ? `<p>${multiline(finding.detail)}</p>` : ''}${evidence}</article>`
  }).join('')}</section>` : ''
  const advice = suggestions.length || nextSteps.length ? `<section><h2>建议与下一步</h2>
    ${suggestions.length ? `<h3>建议</h3><ul>${suggestions.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` : ''}
    ${nextSteps.length ? `<h3>下一步</h3><ol>${nextSteps.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ol>` : ''}
  </section>` : ''
  const unclearHtml = unclear.length ? `<section><h2>不确定的点</h2><ul>${unclear.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul></section>` : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#222;line-height:1.7;padding:24px;font-size:14px}
    h1{font-size:22px;margin:0 0 6px} .meta{color:#666;font-size:12px;margin-bottom:18px}
    h2{font-size:16px;border-bottom:1px solid #ddd;padding-bottom:4px;margin:22px 0 10px}
    h3{font-size:14px;margin:12px 0 4px} .overview{border-left:3px solid #c60;background:#fff8f1;padding:10px 12px}
    .metrics{display:grid;grid-template-columns:repeat(2,1fr);gap:8px} .metric{border:1px solid #eee;border-radius:6px;padding:8px 10px}
    .metric span{display:block;color:#777;font-size:11px} .metric b{display:block;font-size:15px;margin-top:3px}
    .finding{margin:10px 0;break-inside:avoid} .finding p{margin:3px 0}
    ul,ol{margin-top:4px;padding-left:22px} .footer{margin-top:24px;color:#888;font-size:11px;border-top:1px solid #eee;padding-top:8px}
  </style></head><body>
    <h1>${escapeHtml(result.title || doc?.title || '学习报告')}</h1>
    <div class="meta">学生：${escapeHtml(doc?.student || '')} · 周期：${escapeHtml(period.start || '')}${period.start || period.end ? ' 至 ' : ''}${escapeHtml(period.end || '')}${result.confidence ? ` · 置信度：${escapeHtml(result.confidence)}` : ''}</div>
    ${result.summary ? `<div class="overview"><p>${multiline(result.summary)}</p></div>` : ''}
    ${metricsHtml}${findingsHtml}${advice}${unclearHtml}
    <div class="footer">由 cuoti-web 导出 · 仅 PDF 查看 · 请在系统外妥善保管</div>
  </body></html>`
}

function stringArray(value) {
  return Array.isArray(value) ? [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))] : []
}

function stripOwner(doc) {
  const { ownerId, ...rest } = doc || {}
  return rest
}

function imageDataUrl(image) {
  const value = String(image?.path || '')
  const match = value.match(/^data:([^;,]+)?;base64,([\s\S]*)$/i)
  if (!match) return null
  const mime = match[1] || 'image/png'
  const ext = (mime.split('/')[1] || 'png').replace(/[^a-z0-9.+-]/gi, '').replace('svg+xml', 'svg') || 'png'
  return { mime, ext, data: Buffer.from(match[2], 'base64') }
}

function collectExportCards(cards, selectedCards, selectedStudentNames, expandLinkedSimilar = true) {
  const selectedIds = new Set(selectedCards.map(String))
  const selectedNames = new Set(selectedStudentNames)
  const seed = cards.filter(card => selectedIds.has(String(card._id)) || selectedNames.has(card.student))
  const seedWrongIds = new Set(seed.filter(card => card.type !== 'similar').map(card => String(card._id)))
  const linkedSimilar = expandLinkedSimilar ? cards.filter(card => card.type === 'similar'
    && (card.relatedWrongIds || []).some(id => seedWrongIds.has(String(id)))) : []
  const map = new Map()
  for (const card of [...seed, ...linkedSimilar]) map.set(String(card._id), card)
  return [...map.values()]
}

export async function exportCatalog(ownerId) {
  const db = mongoDatabase()
  if (!db) return { students: [], cards: [], papers: [], reports: [], importedFiles: [], profiles: [], fields: EXPORT_FIELD_GROUPS }
  const [students, cards, papers, reports, importedFiles, profiles] = await Promise.all([
    db.collection('students').find({ ownerId }).sort({ name: 1 }).toArray(),
    db.collection('cards').find({ ownerId }).sort({ date: -1, createdAt: -1 }).toArray(),
    db.collection('papers').find({ ownerId }).sort({ createdAt: -1 }).toArray(),
    db.collection('documents').find({ ownerId, type: '学习报告' }).sort({ updatedAt: -1 }).toArray(),
    db.collection('imported_files').find({ ownerId }, { projection: { data: 0 } }).sort({ createdAt: -1 }).toArray(),
    db.collection('documents').find({ ownerId, type: '学生画像分析' }).sort({ createdAt: -1 }).toArray(),
  ])
  const studentByName = new Map(students.map(student => [student.name, student]))
  const gradeOf = (name, fallback = '') => String(fallback || studentByName.get(name)?.grade || '')
  const groupOf = name => String(studentByName.get(name)?.group || '')
  const documents = await db.collection('documents').find({ ownerId }).sort({ updatedAt: -1, createdAt: -1 }).toArray()
  const profileDocs = documents.filter(doc => doc.type === '学生画像分析')
  const otherStudentDocs = documents.filter(doc => doc.student && !['学习报告', '学生画像分析'].includes(doc.type))
  const relatedPaperNames = paper => new Set([
    paper.student,
    ...(Array.isArray(paper.items) ? paper.items.map(item => item.student) : []),
  ].map(name => String(name || '').trim()).filter(Boolean))
  return {
    fields: EXPORT_FIELD_GROUPS,
    students: students.map(student => ({
      id: String(student._id), name: student.name || '', grade: student.grade || '', group: student.group || '',
      cardCount: cards.filter(card => card.student === student.name && card.type !== 'similar').length,
      wrongCardCount: cards.filter(card => card.student === student.name && card.type !== 'similar').length,
      similarCardCount: (() => {
        const wrongIds = new Set(cards.filter(card => card.student === student.name && card.type !== 'similar').map(card => String(card._id)))
        return cards.filter(card => card.type === 'similar' && (card.student === student.name || (card.relatedWrongIds || []).some(id => wrongIds.has(String(id))))).length
      })(),
      paperCount: papers.filter(paper => relatedPaperNames(paper).has(student.name)).length,
      reportCount: reports.filter(report => report.student === student.name).length,
      profileCount: profileDocs.filter(profile => profile.student === student.name).length,
      documentCount: otherStudentDocs.filter(doc => doc.student === student.name).length,
      importedFileCount: importedFiles.filter(file => file.student === student.name).length,
    })),
    cards: cards.map(card => ({
      id: String(card._id), student: card.student || '', date: card.date || '', type: card.type === 'similar' ? 'similar' : 'wrong',
      grade: gradeOf(card.student, card.grade || ''), group: groupOf(card.student),
      topic: card.topic || '', point: card.point || '', cause: card.cause || '', difficulty: card.difficulty || '', status: card.status || '',
      tags: Array.isArray(card.tags) ? card.tags : [], source: card.source || card.meta?.source || '',
      preview: String(card.question || card.body || '').replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90),
      imageCount: Array.isArray(card.images) ? card.images.length : 0,
    })),
    papers: papers.map(paper => ({
      id: String(paper._id), title: paper.title || '未命名组卷', date: paper.date || '', student: paper.student || '',
      grade: gradeOf(paper.student), group: groupOf(paper.student),
      itemCount: Array.isArray(paper.items) ? paper.items.length : 0,
    })),
    reports: reports.map(report => ({
      id: String(report._id), title: report.title || report.data?.title || '学习报告', student: report.student || '',
      grade: gradeOf(report.student), group: groupOf(report.student),
      period: report.period || report.data?.period || {}, createdAt: report.createdAt || '',
    })),
    importedFiles: importedFiles.map(file => ({
      id: String(file._id), kind: file.kind || '', name: file.name || '', title: file.title || '', student: file.student || '',
      createdAt: file.createdAt || '',
    })),
    profiles: profiles.map(profile => ({
      id: String(profile._id), title: profile.title || '学生画像分析', student: profile.student || '',
      grade: profile.grade || '', confidence: profile.confidence || profile.result?.confidence || '',
      summary: String(profile.summary || profile.result?.summary || '').slice(0, 160),
      createdAt: profile.createdAt || '', updatedAt: profile.updatedAt || '',
    })),
  }
}

export async function buildExportPackage(ownerId, selection = {}, options = {}) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接')
  const selectedStudentIds = stringArray(selection.studentIds)
  const selectedCardIds = stringArray(selection.cardIds)
  const selectedPaperIds = stringArray(selection.paperIds)
  const selectedReportIds = stringArray(selection.reportIds)
  const fields = selectedExportFields(selection.fields)
  const privacy = selection.privacy && typeof selection.privacy === 'object' ? selection.privacy : null
  const effectiveFields = new Set(fields)
  const privacyHideMap = {
    hideGrade: 'student.grade', hideGroup: 'student.group', hideQuestion: 'card.question',
    hideMyAnswer: 'card.myAnswer', hideCorrectAnswer: 'card.correctAnswer', hideAnalysis: 'card.analysis',
    hideImages: 'card.images', hidePoint: 'card.point', hideCause: 'card.cause',
    hideDifficulty: 'card.difficulty', hideDate: 'card.date',
  }
  if (privacy) for (const [flag, key] of Object.entries(privacyHideMap)) if (privacy[flag] === true) effectiveFields.delete(key)
  const includeField = key => effectiveFields.has(key)
  const showStudentName = privacy ? privacy.anonymizeName !== true : includeField('student.name')
  const includeGrade = includeField('student.grade')
  const includeGroup = includeField('student.group')
  if (!selectedStudentIds.length && !selectedCardIds.length && !selectedPaperIds.length && !selectedReportIds.length) {
    throw new Error('请至少选择一名学生、一道错题、一份组卷或一份报告')
  }
  const includeStudentCards = selection.includeStudentCards !== false
  const includeRelatedStructured = selection.includeStudentRelated !== undefined
    ? selection.includeStudentRelated !== false
    : includeStudentCards
  const includeStudentProfiles = selection.includeStudentProfiles !== undefined
    ? selection.includeStudentProfiles !== false
    : includeRelatedStructured
  const includeStudentPapers = selection.includeStudentPapers !== undefined
    ? selection.includeStudentPapers !== false
    : includeRelatedStructured
  const includeStudentReports = selection.includeStudentReports !== undefined
    ? selection.includeStudentReports !== false
    : includeRelatedStructured
  const includeStudentDocuments = selection.includeStudentDocuments !== undefined
    ? selection.includeStudentDocuments !== false
    : includeRelatedStructured
  const includeStudentImportedFiles = selection.includeStudentImportedFiles !== undefined
    ? selection.includeStudentImportedFiles !== false
    : includeRelatedStructured
  const [students, cards, papers, allDocuments] = await Promise.all([
    db.collection('students').find({ ownerId }).toArray(),
    db.collection('cards').find({ ownerId }).toArray(),
    db.collection('papers').find({ ownerId }).toArray(),
    db.collection('documents').find({ ownerId }).toArray(),
  ])
  const documents = allDocuments.filter(doc => doc.type === '学习报告')
  const chosenStudents = students.filter(student => selectedStudentIds.includes(String(student._id)))
  const chosenNames = chosenStudents.map(student => student.name).filter(Boolean)
  const chosenNameSet = new Set(chosenNames)
  const chosenCardIds = new Set(cards.filter(card => chosenNameSet.has(card.student)).map(card => String(card._id)))
  const chosenCards = collectExportCards(
    cards,
    selectedCardIds,
    includeStudentCards ? chosenNames : [],
    selection.expandLinkedSimilar !== false,
  )
  const paperMatchesChosenStudent = paper => Boolean(paper.student && chosenNameSet.has(paper.student))
    || (Array.isArray(paper.items) && paper.items.some(item =>
      (item.student && chosenNameSet.has(item.student))
      || chosenCardIds.has(String(item.id || item.file || '').split('#')[0])))
  const chosenPaperMap = new Map()
  for (const paper of papers) {
    if (selectedPaperIds.includes(String(paper._id)) || (includeStudentPapers && chosenNames.length && paperMatchesChosenStudent(paper))) {
      chosenPaperMap.set(String(paper._id), paper)
    }
  }
  const chosenPapers = [...chosenPaperMap.values()]
  const chosenReportMap = new Map()
  for (const doc of documents) {
    if (selectedReportIds.includes(String(doc._id)) || (includeStudentReports && chosenNames.length && chosenNameSet.has(doc.student))) {
      chosenReportMap.set(String(doc._id), doc)
    }
  }
  const chosenReports = [...chosenReportMap.values()].sort((a, b) => String(a.updatedAt || a.createdAt || '').localeCompare(String(b.updatedAt || b.createdAt || '')))
  const profileDocuments = includeStudentProfiles && chosenNames.length
    ? allDocuments.filter(doc => doc.type === '学生画像分析' && chosenNameSet.has(doc.student)).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    : []
  const otherStudentDocuments = includeStudentDocuments && chosenNames.length
    ? allDocuments.filter(doc => doc.student && chosenNameSet.has(doc.student) && !['学习报告', '学生画像分析'].includes(doc.type)).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    : []
  const importedFileDocs = includeStudentImportedFiles && chosenNames.length
    ? await db.collection('imported_files').find({ ownerId, student: { $in: chosenNames } }).sort({ createdAt: -1 }).toArray()
    : []
  if ((selectedStudentIds.length && !chosenStudents.length) || (selectedCardIds.length && !chosenCards.some(card => selectedCardIds.includes(String(card._id)))) || (selectedPaperIds.length && !chosenPapers.length) || (selectedReportIds.length && !chosenReports.length)) {
    throw new Error('所选数据不存在或不属于当前账号，请刷新页面后重试')
  }

  const aliases = new Map()
  const aliasFor = name => {
    const original = String(name || '').trim()
    if (!original) return ''
    if (!aliases.has(original)) aliases.set(original, `匿名学生${aliases.size + 1}`)
    return aliases.get(original)
  }

  const exportStudents = []
  const studentExportByName = new Map()
  const studentExportById = new Map()
  const addStudent = (student, synthetic = false) => {
    const sourceName = String(student?.name || '').trim()
    if (!sourceName || studentExportByName.has(sourceName)) return studentExportByName.get(sourceName)
    const name = showStudentName ? sourceName : aliasFor(sourceName)
    const exportId = `student-${exportStudents.length + 1}`
    const record = {
      exportId,
      ...(showStudentName ? { sourceId: student._id !== undefined ? String(student._id) : '' } : {}),
      name,
      ...(includeGrade ? { grade: student.grade || '' } : {}),
      ...(includeGroup ? { group: student.group || '' } : {}),
      ...(!synthetic ? {
        ...(includeGroup ? { class_name: student.class_name || '' } : {}),
        created_at: student.created_at || '',
      } : {}),
    }
    exportStudents.push(record)
    studentExportByName.set(sourceName, exportId)
    return exportId
  }
  for (const student of chosenStudents.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))) addStudent(student)
  for (const card of chosenCards) {
    if (card.student && !studentExportByName.has(card.student)) {
      const source = students.find(student => student.name === card.student)
      addStudent(source || { name: card.student, grade: card.grade || card.meta?.grade || '未填写' }, !source)
    }
  }
  const exportedNameBySource = new Map()
  for (const [sourceName, exportId] of studentExportByName) {
    const record = exportStudents.find(student => student.exportId === exportId)
    if (record) exportedNameBySource.set(sourceName, record.name)
  }
  if (!showStudentName) {
    for (const paper of chosenPapers) {
      aliasFor(paper.student)
      for (const item of Array.isArray(paper.items) ? paper.items : []) aliasFor(item.student)
    }
    for (const doc of [...chosenReports, ...profileDocuments, ...otherStudentDocuments]) aliasFor(doc.student)
    for (const file of importedFileDocs) aliasFor(file.student)
  }
  const exportProfiles = profileDocuments.filter(doc => exportedNameBySource.has(String(doc.student || '').trim())).map((doc, index) => {
    const copy = stripOwner(doc)
    delete copy._id
    const originalStudent = String(doc.student || '').trim()
    copy.student = exportedNameBySource.get(originalStudent) || copy.student || ''
    copy.profileExportId = `profile-${index + 1}`
    if (!showStudentName) {
      if (exportedNameBySource.get(originalStudent)) copy.student = exportedNameBySource.get(originalStudent)
      for (const key of ['title', 'summary', 'result', 'snapshot', 'grade', 'student']) {
        if (copy[key] !== undefined) copy[key] = replaceNamesDeep(copy[key], aliases)
      }
    }
    if (!includeGrade) delete copy.grade
    return copy
  })

  const entries = []
  const imageEntries = []
  const exportCards = chosenCards.map((card, index) => {
    const exportId = `card-${index + 1}`
    const sourceId = String(card._id)
    const copy = stripOwner(card)
    delete copy._id
    delete copy.relPath
    delete copy.syncedAt
    delete copy.legacyKey
    delete copy.dir
    delete copy.similar
    copy.exportId = exportId
    copy.sourceId = sourceId
    copy.studentExportId = studentExportByName.get(card.student) || ''
    if (!showStudentName) copy.student = aliasFor(card.student)
    if (includeField('card.images')) {
      copy.images = (Array.isArray(card.images) ? card.images : []).map((image, imageIndex) => {
        const parsed = imageDataUrl(image)
        if (!parsed) return image
        const fileName = `images/${exportId}-${imageIndex + 1}.${parsed.ext}`
        imageEntries.push({ name: fileName, data: parsed.data })
        return { ...image, path: fileName, mime: parsed.mime }
      })
    } else {
      delete copy.images
    }
    const meta = copy.meta && typeof copy.meta === 'object' ? { ...copy.meta } : copy.meta
    if (!includeGrade) {
      delete copy.grade
      if (meta) delete meta.grade
    }
    if (!includeField('card.topic')) {
      delete copy.topic
      delete copy.topicId
      if (meta) { delete meta.topic; delete meta.topic_id }
    }
    if (!includeField('card.point')) {
      delete copy.point
      if (meta) delete meta.point
    }
    if (!includeField('card.cause')) {
      delete copy.cause
      if (meta) { delete meta.cause; delete meta.cause_2 }
    }
    if (!includeField('card.difficulty')) {
      delete copy.difficulty
      if (meta) delete meta.difficulty
    }
    if (!includeField('card.date')) {
      delete copy.date
      if (meta) { delete meta.date; delete meta.recorded_at }
    }
    if (!includeField('card.tags')) {
      delete copy.tags
      if (meta) delete meta.tags
    }
    if (!includeField('card.source')) {
      delete copy.source
      if (meta) delete meta.source
    }
    if (!includeField('card.status')) {
      delete copy.status
      if (meta) delete meta.status
    }
    copy.body = copy.type === 'similar' ? buildSimilarCardBody(copy, effectiveFields) : filterWrongCardBody(copy.body, effectiveFields)
    if (!includeField('card.question')) {
      delete copy.question
      delete copy.dedupeKey
    }
    if (!includeField('card.myAnswer')) delete copy.myAnswer
    if (!includeField('card.correctAnswer')) delete copy.answer
    if (!includeField('card.analysis')) {
      delete copy.analysis
      delete copy.similarity
      delete copy.notes
    }
    if (!copy.body) delete copy.body
    copy.meta = meta
    if (!showStudentName) {
      for (const key of ['student', 'grade', 'question', 'answer', 'analysis', 'similarity', 'topic', 'topicId', 'point', 'cause', 'source', 'date', 'status', 'difficulty', 'tags', 'body', 'notes', 'dedupeKey']) {
        if (copy[key] !== undefined) copy[key] = replaceNamesDeep(copy[key], aliases)
      }
      if (copy.meta && typeof copy.meta === 'object') copy.meta = replaceNamesDeep(copy.meta, aliases)
    }
    return copy
  })
  const exportIds = new Map()
  for (const card of exportCards) if (card.sourceId) exportIds.set(String(card.sourceId), card.exportId)
  // Keep original relatedWrongIds; import can remap them by sourceId.
  const warnings = []
  for (const card of exportCards) {
    const wrongHasContent = card.question || card.body || (Array.isArray(card.images) && card.images.length)
    if (!wrongHasContent) warnings.push(`${exportIdOf(card)} 缺少题目文字和图片`)
  }
  function exportIdOf(card) { return String(card.sourceId || card.exportId || '') }

  const exportNameFor = name => {
    const original = String(name || '').trim()
    if (!original) return ''
    if (exportedNameBySource.has(original)) return exportedNameBySource.get(original)
    return showStudentName ? original : aliasFor(original)
  }
  const paperRelatedStudentExportIds = paper => [...new Set([
    paper.student,
    ...(Array.isArray(paper.items) ? paper.items.map(item => item.student) : []),
  ].map(name => String(name || '').trim()).filter(name => chosenNameSet.has(name)).map(name => studentExportByName.get(name)).filter(Boolean))]
  const studentStructured = chosenStudents.length > 0
  const exportPaperRecords = []
  const exportReportRecords = []
  const exportDocumentRecords = []
  const exportImportedFiles = []
  const importedFileEntries = []
  const paperExportIds = []
  const reportExportIds = []

  if (studentStructured) {
    chosenPapers.forEach((paper, index) => {
      const recordExportId = `paper-${index + 1}`
      paperExportIds[index] = recordExportId
      let copy = stripOwner(paper)
      const sourceId = String(paper._id)
      delete copy._id
      delete copy.path
      delete copy.savedPath
      copy.exportId = recordExportId
      copy.sourceId = sourceId
      copy.studentExportIds = paperRelatedStudentExportIds(paper)
      copy.student = exportNameFor(paper.student)
      if (Array.isArray(copy.items)) {
        copy.items = copy.items.map(item => ({
          ...item,
          ...(item.student ? { student: exportNameFor(item.student) } : {}),
        }))
        if (!includeField('card.question')) for (const item of copy.items) delete item.question
        if (!includeField('card.correctAnswer')) for (const item of copy.items) delete item.answer
        if (!includeField('card.date')) for (const item of copy.items) delete item.date
        if (!includeField('card.topic')) for (const item of copy.items) delete item.topic
        if (!includeField('card.point')) for (const item of copy.items) delete item.point
        if (!includeField('card.analysis')) for (const item of copy.items) delete item.similarity
      }
      if (!includeGrade) delete copy.grade
      if (!includeGroup) delete copy.group
      if (!showStudentName) copy = replaceNamesDeep(copy, aliases)
      exportPaperRecords.push(copy)
    })
    chosenReports.forEach((doc, index) => {
      const recordExportId = `report-${index + 1}`
      reportExportIds[index] = recordExportId
      let copy = stripOwner(doc)
      const sourceId = String(doc._id)
      delete copy._id
      delete copy.path
      copy.exportId = recordExportId
      copy.sourceId = sourceId
      copy.studentExportIds = studentExportByName.get(String(doc.student || '').trim()) ? [studentExportByName.get(String(doc.student || '').trim())] : []
      copy.student = exportNameFor(doc.student)
      if (!includeGrade) delete copy.grade
      if (!includeGroup) delete copy.group
      if (!showStudentName) copy = replaceNamesDeep(copy, aliases)
      exportReportRecords.push(copy)
    })
    otherStudentDocuments.forEach((doc, index) => {
      let copy = stripOwner(doc)
      const sourceId = String(doc._id)
      delete copy._id
      delete copy.path
      copy.exportId = `document-${index + 1}`
      copy.sourceId = sourceId
      copy.studentExportIds = studentExportByName.get(String(doc.student || '').trim()) ? [studentExportByName.get(String(doc.student || '').trim())] : []
      copy.student = exportNameFor(doc.student)
      if (!includeGrade) delete copy.grade
      if (!includeGroup) delete copy.group
      if (!showStudentName) copy = replaceNamesDeep(copy, aliases)
      exportDocumentRecords.push(copy)
    })
    importedFileDocs.forEach((doc, index) => {
      const rawData = doc.data
      let binary = null
      try {
        binary = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData?.buffer ?? rawData)
      } catch {
        binary = null
      }
      if (!binary || !binary.length) return
      let copy = stripOwner(doc)
      const sourceId = String(doc._id)
      delete copy._id
      delete copy.data
      delete copy.importedFrom
      copy.exportId = `import-file-${index + 1}`
      copy.sourceId = sourceId
      copy.studentExportIds = studentExportByName.get(String(doc.student || '').trim()) ? [studentExportByName.get(String(doc.student || '').trim())] : []
      copy.student = exportNameFor(doc.student)
      copy.file = `imports/import-file-${index + 1}.pdf`
      if (!includeField('card.date')) delete copy.date
      if (!showStudentName) copy = replaceNamesDeep(copy, aliases)
      copy.file = `imports/import-file-${index + 1}.pdf`
      exportImportedFiles.push(copy)
      importedFileEntries.push({ name: copy.file, data: binary })
    })
  }

  const papersManifest = []
  const reportsManifest = []
  let pdfCount = 0
  for (let i = 0; i < chosenPapers.length; i += 1) {
    if (typeof options.pdfForPaper !== 'function') throw new Error('当前环境无法生成组卷 PDF')
    const paper = chosenPapers[i]
    let paperForPdf = paper
    if (!showStudentName) {
      aliasFor(paper.student)
      if (Array.isArray(paper.items)) for (const item of paper.items) aliasFor(item.student)
      paperForPdf = replaceNamesDeep(paper, aliases)
      paperForPdf.student = aliasFor(paper.student)
      if (Array.isArray(paperForPdf.items)) {
        paperForPdf.items = paperForPdf.items.map(item => ({ ...item, student: item.student ? aliasFor(item.student) : item.student }))
      }
    }
    const pdf = await options.pdfForPaper(paperForPdf)
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('组卷 PDF 生成失败')
    const file = `papers/paper-${i + 1}.pdf`
    entries.push({ name: file, data: pdf })
    pdfCount += 1
    papersManifest.push({
      file, title: paper.title || '错题重组卷', student: showStudentName ? (paper.student || '') : aliasFor(paper.student),
      date: paper.date || '', itemCount: Array.isArray(paper.items) ? paper.items.length : 0,
      studentExportId: paper.student ? (studentExportByName.get(paper.student) || '') : '',
      studentExportIds: paperRelatedStudentExportIds(paper),
      companion: Boolean(paperExportIds[i]),
      recordExportId: paperExportIds[i] || '',
      viewOnly: true,
    })
  }
  for (let i = 0; i < chosenReports.length; i += 1) {
    if (typeof options.pdfForReport !== 'function') throw new Error('当前环境无法生成报告 PDF')
    const report = chosenReports[i]
    let reportForPdf = report
    if (!showStudentName) {
      aliasFor(report.student)
      reportForPdf = replaceNamesDeep(report, aliases)
      reportForPdf.student = aliasFor(report.student)
    }
    const pdf = await options.pdfForReport(reportForPdf)
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('报告 PDF 生成失败')
    const file = `reports/report-${i + 1}.pdf`
    entries.push({ name: file, data: pdf })
    pdfCount += 1
    const period = chosenReports[i].period || chosenReports[i].data?.period || {}
    reportsManifest.push({
      file, title: report.data?.title || report.title || '学习报告', student: showStudentName ? (report.student || '') : aliasFor(report.student),
      studentExportId: studentExportByName.get(String(report.student || '').trim()) || '',
      studentExportIds: studentExportByName.get(String(report.student || '').trim()) ? [studentExportByName.get(String(report.student || '').trim())] : [],
      companion: Boolean(reportExportIds[i]),
      recordExportId: reportExportIds[i] || '',
      period, createdAt: report.createdAt || '', viewOnly: true,
    })
  }

  const exportedAt = new Date().toISOString()
  const exportId = `export_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const selectedFieldList = EXPORT_FIELD_LIST.filter(field => effectiveFields.has(field.key))
  const hasStructured = exportStudents.length > 0 || exportCards.length > 0 || exportProfiles.length > 0
    || exportPaperRecords.length > 0 || exportReportRecords.length > 0 || exportDocumentRecords.length > 0
    || exportImportedFiles.length > 0
  const manifest = {
    format: 'cuoti-export',
    version: 2,
    pdfOnly: !hasStructured,
    exportId,
    exportedAt,
    sourceAccount: {
      accountId: options.sourceAccount?.accountId ?? null,
      displayName: options.sourceAccount?.displayName || '',
    },
    counts: {
      students: exportStudents.length,
      cards: exportCards.length,
      profiles: exportProfiles.length,
      images: imageEntries.length,
      papers: studentStructured ? exportPaperRecords.length : papersManifest.length,
      reports: studentStructured ? exportReportRecords.length : reportsManifest.length,
      pdfs: pdfCount,
      paperRecords: exportPaperRecords.length,
      reportRecords: exportReportRecords.length,
      paperPdfs: papersManifest.length,
      reportPdfs: reportsManifest.length,
      documents: exportDocumentRecords.length,
      importedFiles: exportImportedFiles.length,
    },
    selectedFields: selectedFieldList.map(field => ({ key: field.key, label: field.label })),
    anonymous: !showStudentName,
    privacy: {
      anonymizeName: !showStudentName,
      hideGrade: !includeField('student.grade'),
      hideGroup: !includeField('student.group'),
      hideQuestion: !includeField('card.question'),
      hideMyAnswer: !includeField('card.myAnswer'),
      hideCorrectAnswer: !includeField('card.correctAnswer'),
      hideAnalysis: !includeField('card.analysis'),
      hideImages: !includeField('card.images'),
      hidePoint: !includeField('card.point'),
      hideCause: !includeField('card.cause'),
      hideDifficulty: !includeField('card.difficulty'),
      hideDate: !includeField('card.date'),
    },
    warnings,
    papers: papersManifest,
    reports: reportsManifest,
    paperRecords: exportPaperRecords.map(record => ({
      exportId: record.exportId, sourceId: record.sourceId, title: record.title || '错题重组卷',
      student: record.student || '', studentExportIds: record.studentExportIds || [], scope: record.scope || 'student',
      date: record.date || '', itemCount: Array.isArray(record.items) ? record.items.length : 0,
    })),
    reportRecords: exportReportRecords.map(record => ({
      exportId: record.exportId, sourceId: record.sourceId, title: record.title || record.data?.title || '学习报告',
      student: record.student || '', studentExportIds: record.studentExportIds || [],
      createdAt: record.createdAt || '', period: record.period || record.data?.period || {},
    })),
    documents: exportDocumentRecords.map(record => ({
      exportId: record.exportId, sourceId: record.sourceId, type: record.type || '', kind: record.kind || '',
      title: record.title || record.type || '未命名文档', student: record.student || '',
      studentExportIds: record.studentExportIds || [], createdAt: record.createdAt || record.created_at || '',
    })),
    importedFiles: exportImportedFiles.map(record => ({
      exportId: record.exportId, sourceId: record.sourceId, kind: record.kind || '',
      title: record.title || record.name || '导入文件', name: record.name || '', student: record.student || '',
      studentExportIds: record.studentExportIds || [], date: record.date || '',
      createdAt: record.createdAt || '', file: record.file || '',
    })),
    profiles: exportProfiles.map(doc => ({
      title: doc.title || '学生画像分析', student: doc.student || '', grade: doc.grade || '', confidence: doc.confidence || '',
      createdAt: doc.createdAt || '', updatedAt: doc.updatedAt || '',
    })),
    note: '选择学生导出的完整资料包包含 students.json、cards.json、papers.json、reports.json、profile-analyses.json、documents.json 和 imported-files.json，可导入还原为独立副本；只单独选择组卷或报告时仍只导出 PDF，只读查看，不包含可编辑源数据。',
  }
  const privacyNotes = []
  if (!showStudentName) privacyNotes.push('学生姓名：已按匿名编号导出（匿名学生1、匿名学生2…），PDF 中的学生姓名也已同步替换。')
  const hiddenLabels = []
  if (!includeGrade) hiddenLabels.push('年级')
  if (!includeGroup) hiddenLabels.push('分组/班级')
  if (!includeField('card.question')) hiddenLabels.push('题目')
  if (!includeField('card.myAnswer')) hiddenLabels.push('学生答案')
  if (!includeField('card.correctAnswer')) hiddenLabels.push('正确答案')
  if (!includeField('card.analysis')) hiddenLabels.push('解析/过程')
  if (!includeField('card.images')) hiddenLabels.push('图片')
  if (!includeField('card.point')) hiddenLabels.push('知识点')
  if (!includeField('card.cause')) hiddenLabels.push('错因')
  if (!includeField('card.difficulty')) hiddenLabels.push('难度')
  if (!includeField('card.date')) hiddenLabels.push('日期')
  if (hiddenLabels.length) privacyNotes.push('已隐藏：' + hiddenLabels.join('、') + '。')
  const readme = [
    'cuoti-web 数据导出包',
    `导出时间：${exportedAt}`,
    '学生与关联资料：students.json、cards.json（含图片 images/）以及随学生导出的 papers.json、reports.json、profile-analyses.json、documents.json，导入后是独立副本，可继续编辑。',
    ...(exportProfiles.length ? ['学生画像分析：profile-analyses.json，随所选学生一并导出并可按学生导入。'] : []),
    ...(exportImportedFiles.length ? ['原导入 PDF：imported-files.json 和 imports/ 目录随学生一并导出。'] : []),
    '只单独导出组卷或报告时仍为 PDF，可查看或下载，不能在导入后重新编辑；选择学生导出的组卷/报告另附结构化数据和 PDF。',
    '导出字段：' + selectedFieldList.map(field => field.label).join('、'),
    ...privacyNotes,
    '本包不包含账号密码、邮箱验证码、模型 API Key、审计日志或未选中的数据。',
  ].filter(Boolean).join('\n')
  const prefixEntries = [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') }]
  if (hasStructured) {
    prefixEntries.push(
      { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
      { name: 'students.json', data: Buffer.from(JSON.stringify(exportStudents, null, 2), 'utf8') },
      { name: 'cards.json', data: Buffer.from(JSON.stringify(exportCards, null, 2), 'utf8') },
      ...(exportProfiles.length ? [{ name: 'profile-analyses.json', data: Buffer.from(JSON.stringify(exportProfiles, null, 2), 'utf8') }] : []),
      ...(exportPaperRecords.length ? [{ name: 'papers.json', data: Buffer.from(JSON.stringify(exportPaperRecords, null, 2), 'utf8') }] : []),
      ...(exportReportRecords.length ? [{ name: 'reports.json', data: Buffer.from(JSON.stringify(exportReportRecords, null, 2), 'utf8') }] : []),
      ...(exportDocumentRecords.length ? [{ name: 'documents.json', data: Buffer.from(JSON.stringify(exportDocumentRecords, null, 2), 'utf8') }] : []),
      ...(exportImportedFiles.length ? [{ name: 'imported-files.json', data: Buffer.from(JSON.stringify(exportImportedFiles, null, 2), 'utf8') }] : []),
    )
  }
  entries.unshift(...prefixEntries)
  entries.push(...imageEntries)
  entries.push(...importedFileEntries)
  const buffer = createZip(entries)
  await logDataAuditEvent('data_exported', options.sourceAccount || {}, {
    exportId, counts: manifest.counts, anonymous: !showStudentName,
    studentNames: showStudentName ? exportStudents.map(student => student.name) : [],
  })
  return { buffer, manifest }
}

export async function importExportPackage(ownerId, buffer, sourceAccount = {}, selection = null, options = {}) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接')
  const zip = readZip(buffer)
  const manifestEntry = zip.get('manifest.json')
  if (!manifestEntry) throw new Error('导出包缺少 manifest.json')
  let manifest
  try { manifest = JSON.parse(manifestEntry.toString('utf8')) } catch { throw new Error('导出包 manifest.json 格式无效') }
  if (manifest?.format !== 'cuoti-export' || ![1, 2].includes(Number(manifest.version))) throw new Error('不支持的导出包格式')
  const exportId = String(manifest.exportId || '').trim()
  if (!exportId) throw new Error('导出包缺少导出编号')
  const previous = await db.collection('data_imports').findOne({ ownerId, exportId })
  if (previous) throw new Error('这个数据包已经导入过当前账号')
  const readJson = name => {
    const entry = zip.get(name)
    if (!entry) return []
    try {
      const value = JSON.parse(entry.toString('utf8'))
      if (!Array.isArray(value)) throw new Error('not array')
      return value
    } catch { throw new Error(`${name} 格式无效`) }
  }
  const allStudents = readJson('students.json')
  const allCards = readJson('cards.json')
  const allProfiles = readJson('profile-analyses.json')
  const allPapers = readJson('papers.json')
  const allReports = readJson('reports.json')
  const allOtherDocs = readJson('documents.json')
  const allImportedFiles = readJson('imported-files.json')
  const selectionObject = selection && typeof selection === 'object' ? selection : null
  const selectionKeys = ['studentIds', 'cardIds', 'paperIds', 'reportIds', 'documentIds', 'importedFileIds', 'pdfFiles']
  const explicitKeys = new Set(selectionKeys.filter(key => Array.isArray(selectionObject?.[key])))
  const hasSelection = explicitKeys.size > 0
  const selectedSetFor = key => new Set(hasSelection ? stringArray(selectionObject?.[key]) : [])
  const selectedStudentIds = selectedSetFor('studentIds')
  const selectedCardIds = selectedSetFor('cardIds')
  const selectedPaperIds = selectedSetFor('paperIds')
  const selectedReportIds = selectedSetFor('reportIds')
  const selectedDocumentIds = selectedSetFor('documentIds')
  const selectedImportedFileIds = selectedSetFor('importedFileIds')
  const selectedPdfFiles = new Set(hasSelection && Array.isArray(selectionObject?.pdfFiles) ? stringArray(selectionObject.pdfFiles) : [])
  const allStudentGroupIdByExportId = new Map()
  const allStudentGroupIds = allStudents.map((raw, index) => {
    const id = importGroupId(raw, index, 'student')
    if (raw?.exportId) allStudentGroupIdByExportId.set(String(raw.exportId), id)
    return id
  })
  const exportStudents = hasSelection ? allStudents.filter((raw, index) => selectedStudentIds.has(allStudentGroupIds[index])) : allStudents
  const selectedStudentExportIds = new Set(exportStudents.map(raw => String(raw?.exportId || '')).filter(Boolean))
  const selectedStudentNames = new Set(exportStudents.map(raw => String(raw?.name || '').trim()).filter(Boolean))
  const recordMatchesSelectedStudents = raw => {
    const ids = Array.isArray(raw?.studentExportIds) && raw.studentExportIds.length
      ? raw.studentExportIds
      : (raw?.studentExportId ? [raw.studentExportId] : [])
    if (ids.length) return ids.some(id => selectedStudentExportIds.has(String(id)))
    return selectedStudentNames.has(String(raw?.student || '').trim())
  }
  const exportCards = !hasSelection
    ? allCards
    : explicitKeys.has('cardIds')
      ? allCards.filter((raw, index) => selectedCardIds.has(importGroupId(raw, index, 'card')))
      : (() => {
        const wrong = allCards.filter(raw => raw?.type !== 'similar' && raw?.studentExportId && selectedStudentExportIds.has(String(raw.studentExportId)))
        const wrongIds = new Set(wrong.map(raw => String(raw?.sourceId || '')))
        return allCards.filter(raw => {
          if (raw?.type === 'similar') {
            return (raw?.studentExportId && selectedStudentExportIds.has(String(raw.studentExportId)))
              || (raw?.relatedWrongIds || []).some(id => wrongIds.has(String(id)))
          }
          return raw?.studentExportId && selectedStudentExportIds.has(String(raw.studentExportId))
        })
      })()
  const filterByExplicitOrStudent = (list, key, prefix, idSet) => !hasSelection
    ? list
    : explicitKeys.has(key)
      ? list.filter((raw, index) => idSet.has(importGroupId(raw, index, prefix)))
      : list.filter(recordMatchesSelectedStudents)
  const exportPapers = filterByExplicitOrStudent(allPapers, 'paperIds', 'paper', selectedPaperIds)
  const exportReports = filterByExplicitOrStudent(allReports, 'reportIds', 'report', selectedReportIds)
  const exportOtherDocs = filterByExplicitOrStudent(allOtherDocs, 'documentIds', 'document', selectedDocumentIds)
  const exportImportedFiles = filterByExplicitOrStudent(allImportedFiles, 'importedFileIds', 'import-file', selectedImportedFileIds)
  if (hasSelection && !exportStudents.length && !exportCards.length && !exportPapers.length && !exportReports.length && !exportOtherDocs.length && !exportImportedFiles.length && !selectedPdfFiles.size) throw new Error('请至少选择一组要导入的内容')
  const existingStudents = await db.collection('students').find({ ownerId }).toArray()
  const usedNames = new Set(existingStudents.map(student => student.name).filter(Boolean))
  const studentMap = new Map()
  const importedStudentNames = new Map()
  const renamedStudents = []
  let studentCount = 0
    for (const raw of exportStudents) {
    const originalName = String(raw?.name || '').trim()
    if (!originalName) continue
    const grade = String(raw?.grade || '').trim() || '未填写'
    let name = originalName
    let suffix = 1
    while (usedNames.has(name)) {
      suffix += 1
      name = `${originalName}（导入${suffix === 2 ? '' : suffix - 1}）`
    }
    usedNames.add(name)
    const newId = `import_student_${crypto.randomUUID()}`
    const doc = {
      ...stripOwner(raw),
      _id: newId,
      ownerId,
      name,
      grade,
      group: String(raw?.group || ''),
      class_name: String(raw?.class_name || ''),
      importedFrom: {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceStudentExportId: raw?.exportId || '', sourceStudentId: raw?.sourceId || '', originalName,
      },
      importedAt: new Date(),
    }
    delete doc.exportId
    delete doc.sourceId
    await db.collection('students').insertOne(doc)
    studentCount += 1
    if (name !== originalName) renamedStudents.push({ from: originalName, to: name })
    importedStudentNames.set(originalName, name)
      if (raw?.exportId) studentMap.set(String(raw.exportId), name)
    }
    const importNameAliases = new Map([...importedStudentNames.entries()].sort((a, b) => b[0].length - a[0].length))
    const applyImportNames = value => importNameAliases.size ? replaceNamesDeep(value, importNameAliases) : value
    if (hasSelection) {
      for (const raw of exportCards) {
        const studentExportId = String(raw?.studentExportId || '')
        if ((raw?.student || studentExportId) && !studentMap.has(studentExportId)) {
          throw new Error('所选题目缺少所属学生，请同时选择该学生后再导入')
        }
      }
    }
    const cardIdMap = new Map()
  for (const raw of exportCards) {
    if (!raw?.sourceId) continue
    cardIdMap.set(String(raw.sourceId), `import_card_${crypto.randomUUID()}`)
  }
  let cardCount = 0
  const skippedCards = []
  for (const raw of exportCards) {
    const mappedStudent = studentMap.get(String(raw?.studentExportId || ''))
    const studentless = !raw?.student && !raw?.studentExportId
    if (!mappedStudent && !studentless) { skippedCards.push(String(raw?.exportId || '')); continue }
    const studentName = mappedStudent || ''
    const sourceId = String(raw?.sourceId || '')
    const newId = cardIdMap.get(sourceId)
    if (!newId) continue
    const doc = {
      ...stripOwner(raw),
      _id: newId,
      ownerId,
      relPath: newId,
      student: studentName,
      importedFrom: {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceCardId: sourceId, sourceCardExportId: raw?.exportId || '', originalStudent: raw?.student || '',
      },
      importedAt: new Date(),
    }
    delete doc.exportId
    delete doc.sourceId
    delete doc.studentExportId
    delete doc.legacyKey
    delete doc.dir
    delete doc.syncedAt
    if (doc.meta && typeof doc.meta === 'object') doc.meta = { ...doc.meta, student: studentName }
    if (Array.isArray(doc.images)) {
      doc.images = doc.images.map(image => {
        const pathName = String(image?.path || '')
        if (!pathName.startsWith('images/')) return image
        const data = zip.get(pathName)
        if (!data) return image
        const mime = String(image?.mime || 'image/png')
        const next = { ...image, path: `data:${mime};base64,${data.toString('base64')}` }
        delete next.mime
        return next
      })
    }
    if (Array.isArray(doc.relatedWrongIds)) {
      const mapped = doc.relatedWrongIds.map(id => cardIdMap.get(String(id))).filter(Boolean)
      doc.relatedWrongIds = mapped
    }
      await db.collection('cards').insertOne(doc)
      cardCount += 1
    }
    let profileCount = 0
    for (const raw of allProfiles) {
      const originalStudent = String(raw?.student || '').trim()
      const mappedStudent = importedStudentNames.get(originalStudent)
      if (!mappedStudent) continue
      const newId = `import_profile_${crypto.randomUUID()}`
      const doc = applyImportNames(stripOwner(raw))
      doc._id = newId
      doc.ownerId = ownerId
      doc.type = '学生画像分析'
      doc.kind = 'student_profile_analysis'
      doc.student = mappedStudent
      doc.path = `${mappedStudent}/画像分析/${newId}`
      delete doc.profileExportId
      delete doc.exportId
      delete doc.sourceId
      delete doc.studentExportId
      delete doc.studentExportIds
      doc.importedFrom = {
        exportId, exportedAt: manifest.exportedAt || '',
        sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceProfileId: String(raw?._id || raw?.sourceId || ''),
        originalStudent,
      }
      doc.importedAt = new Date()
      await db.collection('documents').insertOne(doc)
      profileCount += 1
    }
    const importedPaperRecordIds = new Set()
    let paperStructuredCount = 0
    for (let index = 0; index < exportPapers.length; index += 1) {
      const raw = exportPapers[index]
      const originalStudent = String(raw?.student || '').trim()
      let doc = applyImportNames(stripOwner(raw))
      const sourceId = String(raw?.sourceId || raw?.exportId || '')
      const oldItemIdToNew = new Map()
      doc.items = (Array.isArray(doc.items) ? doc.items : []).map(item => {
        const oldId = String(item.id || item.file || '')
        const oldFile = String(item.file || oldId).split('#')[0]
        const mappedFile = cardIdMap.get(oldId) || cardIdMap.get(oldFile)
        const newItemId = mappedFile || `import_paper_item_${crypto.randomUUID()}`
        oldItemIdToNew.set(oldId, newItemId)
        return { ...item, id: newItemId, file: mappedFile || newItemId }
      })
      doc.results = (Array.isArray(doc.results) ? doc.results : []).map(result => {
        const newItemId = oldItemIdToNew.get(String(result.id || '')) || cardIdMap.get(String(result.id || ''))
        return newItemId ? { ...result, id: newItemId } : null
      }).filter(Boolean)
      const newId = `import_paper_${crypto.randomUUID()}`
      delete doc._id
      delete doc.path
      doc._id = newId
      doc.ownerId = ownerId
      doc.path = newId
      doc.importedFrom = {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourcePaperId: sourceId, sourcePaperExportId: raw?.exportId || '', originalStudent,
      }
      doc.importedAt = new Date()
      delete doc.exportId
      delete doc.sourceId
      delete doc.studentExportId
      delete doc.studentExportIds
      doc.createdAt = raw?.createdAt || new Date().toISOString()
      doc.updatedAt = raw?.updatedAt || doc.createdAt
      await db.collection('papers').insertOne(doc)
      paperStructuredCount += 1
      const recordId = String(raw?.exportId || importGroupId(raw, index, 'paper'))
      if (recordId) importedPaperRecordIds.add(recordId)
    }
    let reportStructuredCount = 0
    const importedReportRecordIds = new Set()
    for (let index = 0; index < exportReports.length; index += 1) {
      const raw = exportReports[index]
      const originalStudent = String(raw?.student || '').trim()
      const mappedStudent = importedStudentNames.get(originalStudent)
      if (originalStudent && !mappedStudent) return
      const doc = applyImportNames(stripOwner(raw))
      const newId = `import_report_${crypto.randomUUID()}`
      delete doc._id
      delete doc.path
      doc._id = newId
      doc.ownerId = ownerId
      doc.type = '学习报告'
      doc.kind = 'learning_report'
      if (mappedStudent) doc.student = mappedStudent
      doc.cardIds = (Array.isArray(raw?.cardIds) ? raw.cardIds : []).map(id => cardIdMap.get(String(id))).filter(Boolean)
      doc.path = `${doc.student || ''}/学习报告/${newId}`
      doc.createdAt = raw?.createdAt || new Date().toISOString()
      doc.updatedAt = raw?.updatedAt || doc.createdAt
      doc.importedFrom = {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceReportId: String(raw?._id || raw?.sourceId || ''), sourceReportExportId: raw?.exportId || '', originalStudent,
      }
      doc.importedAt = new Date()
      delete doc.exportId
      delete doc.sourceId
      delete doc.studentExportId
      delete doc.studentExportIds
      const recordId = String(raw?.exportId || importGroupId(raw, index, 'report'))
      if (recordId) importedReportRecordIds.add(recordId)
      await db.collection('documents').insertOne(doc)
      reportStructuredCount += 1
    }
    let otherDocumentCount = 0
    for (let index = 0; index < exportOtherDocs.length; index += 1) {
      const raw = exportOtherDocs[index]
      const originalStudent = String(raw?.student || '').trim()
      const mappedStudent = importedStudentNames.get(originalStudent)
      if (originalStudent && !mappedStudent) return
      const doc = applyImportNames(stripOwner(raw))
      const newId = `import_document_${crypto.randomUUID()}`
      delete doc._id
      delete doc.path
      doc._id = newId
      doc.ownerId = ownerId
      if (mappedStudent) doc.student = mappedStudent
      if (Array.isArray(doc.cardIds)) doc.cardIds = doc.cardIds.map(id => cardIdMap.get(String(id))).filter(Boolean)
      if (doc.student) doc.path = `${doc.student}/${doc.type || '文档'}/${newId}`
      doc.importedFrom = {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceDocumentId: String(raw?._id || raw?.sourceId || ''), sourceDocumentExportId: raw?.exportId || '', originalStudent,
      }
      doc.importedAt = new Date()
      delete doc.exportId
      delete doc.sourceId
      delete doc.studentExportId
      delete doc.studentExportIds
      await db.collection('documents').insertOne(doc)
      otherDocumentCount += 1
    }
    let importedFileCount = 0
    for (const raw of exportImportedFiles) {
      const originalStudent = String(raw?.student || '').trim()
      const mappedStudent = importedStudentNames.get(originalStudent)
      if (originalStudent && !mappedStudent) continue
      const file = String(raw?.file || '')
      const data = file ? zip.get(file) : null
      if (!data || !data.length) continue
      const doc = applyImportNames(stripOwner(raw))
      const newId = `import_file_${crypto.randomUUID()}`
      delete doc._id
      delete doc.file
      delete doc.exportId
      delete doc.sourceId
      delete doc.importedFrom
      delete doc.studentExportId
      delete doc.studentExportIds
      doc._id = newId
      doc.ownerId = ownerId
      if (mappedStudent) doc.student = mappedStudent
      doc.kind = raw?.kind || doc.kind || ''
      doc.title = doc.title || doc.name || '导入文件'
      doc.name = doc.name || `${doc.title}.pdf`
      doc.date = raw?.date || ''
      doc.period = raw?.period && typeof raw.period === 'object' ? raw.period : {}
      doc.createdAt = raw?.createdAt || new Date()
      doc.data = data
      doc.importedFrom = {
        exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null,
        sourceImportedFileId: String(raw?.sourceId || ''), originalStudent,
      }
      doc.importedAt = new Date()
      await db.collection('imported_files').insertOne(doc)
      importedFileCount += 1
    }
    const fileEntries = []
    for (const meta of Array.isArray(manifest.papers) ? manifest.papers : []) {
      const file = String(meta.file || '')
      if (hasSelection && !selectedPdfFiles.has(file)) continue
      const recordId = String(meta.recordExportId || '')
      if (meta.companion && recordId && importedPaperRecordIds.has(recordId)) continue
      const data = zip.get(file)
      if (!data || data.subarray(0, 5).toString() !== '%PDF-') continue
      fileEntries.push({ kind: 'paper_pdf', entry: data, meta })
    }
    for (const meta of Array.isArray(manifest.reports) ? manifest.reports : []) {
      const file = String(meta.file || '')
      if (hasSelection && !selectedPdfFiles.has(file)) continue
      const recordId = String(meta.recordExportId || '')
      if (meta.companion && recordId && importedReportRecordIds.has(recordId)) continue
      const data = zip.get(file)
      if (!data || data.subarray(0, 5).toString() !== '%PDF-') continue
      fileEntries.push({ kind: 'report_pdf', entry: data, meta })
    }
    let paperPdfCount = 0
    let reportPdfCount = 0
    for (const file of fileEntries) {
      const id = `import_file_${crypto.randomUUID()}`
      let title = file.meta.title || (file.kind === 'paper_pdf' ? '导入组卷' : '导入报告')
      title = applyImportNames(title)
      const rawStudent = String(file.meta.student || '')
      const student = rawStudent ? (importedStudentNames.get(rawStudent) || applyImportNames(rawStudent)) : ''
      await db.collection('imported_files').insertOne({
        _id: id, ownerId, kind: file.kind, title, name: `${title}.pdf`, student,
        date: file.meta.date || '', period: file.meta.period || {}, createdAt: new Date(), data: file.entry,
        importedFrom: { exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null },
      })
      if (file.kind === 'paper_pdf') paperPdfCount += 1
      else reportPdfCount += 1
      importedFileCount += 1
    }
    const counts = {
      students: studentCount, cards: cardCount, profiles: profileCount,
      papers: paperStructuredCount + paperPdfCount,
      reports: reportStructuredCount + reportPdfCount,
      documents: otherDocumentCount,
      importedFiles: importedFileCount,
      pdfs: importedFileCount,
      paperRecords: paperStructuredCount,
      reportRecords: reportStructuredCount,
    }
  const importRecord = {
    ownerId, exportId, importedAt: new Date(), counts, renamedStudents, skippedCards,
    fileName: String(options.fileName || '').trim().slice(0, 200),
    exportedAt: manifest.exportedAt || '',
    sourceAccount: manifest.sourceAccount && typeof manifest.sourceAccount === 'object'
      ? { accountId: manifest.sourceAccount.accountId ?? null, displayName: manifest.sourceAccount.displayName || '' }
      : null,
    importedBy: { accountId: sourceAccount?.accountId ?? null, displayName: sourceAccount?.displayName || '' },
  }
  await db.collection('data_imports').insertOne(importRecord)
  await logDataAuditEvent('data_imported', sourceAccount || {}, { exportId, counts, renamedStudents })
  return { exportId, counts, renamedStudents, skippedCards }
}

export async function getImportedFile(ownerId, id) {
  const db = mongoDatabase()
  if (!db) return null
  return db.collection('imported_files').findOne({ _id: String(id || ''), ownerId })
}

export async function buildProfileExportPackage(ownerId, profileIds, options = {}) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接')
  const selected = stringArray(profileIds)
  if (!selected.length) throw new Error('请至少选择一份学生画像分析')
  const docs = await db.collection('documents').find({
    ownerId, type: '学生画像分析', _id: { $in: selected },
  }).sort({ createdAt: -1 }).toArray()
  if (!docs.length) throw new Error('所选学生画像分析不存在或不属于当前账号，请刷新页面后重试')
  const exported = docs.map(doc => {
    const { ownerId: _ownerId, ...rest } = doc
    return rest
  })
  const exportedAt = new Date().toISOString()
  const exportId = `profile_export_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const manifest = {
    format: 'cuoti-profile-export',
    version: 1,
    exportId,
    exportedAt,
    counts: { profiles: exported.length },
    profiles: exported.map(doc => ({
      title: doc.title || '学生画像分析', student: doc.student || '', grade: doc.grade || '', createdAt: doc.createdAt || '',
    })),
    note: 'ZIP 内的 profile-analyses.json 为学生画像分析的结构化数据，只包含当前账号所选记录。',
  }
  const readme = [
    'cuoti-web 学生画像分析导出',
    `导出时间：${exportedAt}`,
    `共 ${exported.length} 份学生画像分析，数据在 profile-analyses.json 中。`,
    '本包不包含账号密码、邮箱验证码、模型 API Key 或未选中的画像分析。',
  ].join('\n')
  const buffer = createZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
    { name: 'profile-analyses.json', data: Buffer.from(JSON.stringify(exported, null, 2), 'utf8') },
  ])
  await logDataAuditEvent('data_exported', options.sourceAccount || {}, {
    exportId, kind: 'student_profile_analyses', counts: manifest.counts,
    studentNames: [...new Set(exported.map(doc => doc.student).filter(Boolean))],
  })
  return { buffer, manifest }
}

function importGroupId(raw, index, prefix) {
  return String(raw?.exportId || raw?.sourceId || `${prefix}-${index + 1}`)
}

function importCardPreviewText(raw) {
  let text = String(raw?.question || '').trim()
  if (!text) {
    const body = String(raw?.body || '')
    const match = body.match(/(?:^|\n)##\s*(?:原题|题目)[^\n]*\n+([\s\S]*?)(?=\n\s*\*\*|\n##\s|$)/)
    text = (match ? match[1] : body.replace(/^>\s*[^\n]*\n+/, '')).trim()
  }
  return text.replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
}

export function previewImportPackage(buffer) {
  const zip = readZip(buffer)
  const manifestEntry = zip.get('manifest.json')
  if (!manifestEntry) throw new Error('导出包缺少 manifest.json')
  let manifest
  try { manifest = JSON.parse(manifestEntry.toString('utf8')) } catch { throw new Error('导出包 manifest.json 格式无效') }
  if (manifest?.format !== 'cuoti-export' || ![1, 2].includes(Number(manifest.version))) throw new Error('不支持的导出包格式')
  const readJson = name => {
    const entry = zip.get(name)
    if (!entry) return []
    try {
      const value = JSON.parse(entry.toString('utf8'))
      if (!Array.isArray(value)) throw new Error('not array')
      return value
    } catch { throw new Error(`${name} 格式无效`) }
  }
  const rawStudents = readJson('students.json')
  const rawCards = readJson('cards.json')
  const rawProfiles = readJson('profile-analyses.json')
  const rawPapers = readJson('papers.json')
  const rawReports = readJson('reports.json')
  const rawDocuments = readJson('documents.json')
  const rawImportedFiles = readJson('imported-files.json')
  const studentGroupIdByExportId = new Map()
  const studentIds = rawStudents.map((raw, index) => {
    const id = importGroupId(raw, index, 'student')
    if (raw?.exportId) studentGroupIdByExportId.set(String(raw.exportId), id)
    return id
  })
  const groupIdsForExportIds = value => {
    const list = Array.isArray(value) ? value : (value ? [value] : [])
    return [...new Set(list.map(id => studentGroupIdByExportId.get(String(id)) || String(id)).filter(Boolean))]
  }
  const baseCards = rawCards.map((raw, index) => ({
    id: importGroupId(raw, index, 'card'),
    studentId: raw?.studentExportId ? (studentGroupIdByExportId.get(String(raw.studentExportId)) || String(raw.studentExportId)) : '',
    student: raw?.student || '',
    grade: raw?.grade || raw?.meta?.grade || '',
    type: raw?.type === 'similar' ? 'similar' : 'wrong',
    date: raw?.date || '',
    topic: raw?.topic || '', point: raw?.point || '', cause: raw?.cause || '', difficulty: raw?.difficulty || '',
    status: raw?.status || '',
    preview: importCardPreviewText(raw),
  }))
  const cardGroupIdBySourceId = new Map()
  rawCards.forEach((raw, index) => {
    if (raw?.sourceId) cardGroupIdBySourceId.set(String(raw.sourceId), importGroupId(raw, index, 'card'))
  })
  const cardStudentIdByGroupId = new Map(baseCards.map(card => [card.id, card.studentId]))
  const cards = baseCards.map((card, index) => {
    const raw = rawCards[index]
    const linkedFromWrong = (Array.isArray(raw?.relatedWrongIds) ? raw.relatedWrongIds : [])
      .map(id => cardGroupIdBySourceId.get(String(id)))
      .filter(Boolean)
      .map(id => cardStudentIdByGroupId.get(id))
      .filter(Boolean)
    const linkedStudentIds = [...new Set([card.studentId, ...linkedFromWrong].filter(Boolean))]
    return {
      ...card,
      ownStudentId: card.studentId,
      studentId: card.studentId || linkedStudentIds[0] || '',
      linkedStudentIds,
    }
  })
  const paperRecords = rawPapers.map((raw, index) => {
    const id = importGroupId(raw, index, 'paper')
    const studentIdsForPaper = groupIdsForExportIds(raw?.studentExportIds?.length ? raw.studentExportIds : raw?.studentExportId)
    return {
      id, exportId: raw?.exportId || id, sourceId: raw?.sourceId || '',
      title: raw?.title || (raw?.scope === 'all' ? '跨学生组卷' : '错题重组卷'),
      student: raw?.student || '', studentId: studentIdsForPaper[0] || '', studentIds: studentIdsForPaper,
      date: raw?.date || '', itemCount: Array.isArray(raw?.items) ? raw.items.length : 0,
      scope: raw?.scope === 'all' ? 'all' : 'student',
    }
  })
  const reportRecords = rawReports.map((raw, index) => {
    const id = importGroupId(raw, index, 'report')
    const studentIdsForReport = groupIdsForExportIds(raw?.studentExportIds?.length ? raw.studentExportIds : raw?.studentExportId)
    return {
      id, exportId: raw?.exportId || id, sourceId: raw?.sourceId || '',
      title: raw?.title || raw?.data?.title || '学习报告', student: raw?.student || '',
      studentId: studentIdsForReport[0] || '', studentIds: studentIdsForReport,
      createdAt: raw?.createdAt || '', period: raw?.period || raw?.data?.period || {},
    }
  })
  const documentRecords = rawDocuments.map((raw, index) => {
    const id = importGroupId(raw, index, 'document')
    const studentIdsForDoc = groupIdsForExportIds(raw?.studentExportIds?.length ? raw.studentExportIds : raw?.studentExportId)
    return {
      id, exportId: raw?.exportId || id, sourceId: raw?.sourceId || '',
      title: raw?.title || raw?.type || '未命名文档', type: raw?.type || '', kind: raw?.kind || '',
      student: raw?.student || '', studentId: studentIdsForDoc[0] || '', studentIds: studentIdsForDoc,
      createdAt: raw?.createdAt || raw?.created_at || '',
    }
  })
  const importedFileRecords = rawImportedFiles.map((raw, index) => {
    const id = importGroupId(raw, index, 'import-file')
    const studentIdsForFile = groupIdsForExportIds(raw?.studentExportIds?.length ? raw.studentExportIds : raw?.studentExportId)
    return {
      id, exportId: raw?.exportId || id, sourceId: raw?.sourceId || '',
      title: raw?.title || raw?.name || '导入文件', name: raw?.name || '',
      kind: raw?.kind || 'imported_file', student: raw?.student || '',
      studentId: studentIdsForFile[0] || '', studentIds: studentIdsForFile,
      date: raw?.date || '', createdAt: raw?.createdAt || '',
      file: raw?.file || '',
    }
  })
  const linkedToStudent = (item, studentId) => item.studentId === studentId || (item.studentIds || []).includes(studentId)
  const students = rawStudents.map((raw, index) => {
    const id = studentIds[index]
    const studentCards = cards.filter(card => card.studentId === id || (card.linkedStudentIds || []).includes(id))
    return {
      id,
      name: raw?.name || '',
      grade: raw?.grade || '',
      group: raw?.group || raw?.class_name || '',
      cardCount: studentCards.length,
      wrongCardCount: studentCards.filter(card => card.type !== 'similar').length,
      similarCardCount: studentCards.filter(card => card.type === 'similar').length,
      paperCount: paperRecords.filter(paper => linkedToStudent(paper, id)).length,
      reportCount: reportRecords.filter(report => linkedToStudent(report, id)).length,
      profileCount: rawProfiles.filter(profile => String(profile?.student || '') === String(raw?.name || '')).length,
      documentCount: documentRecords.filter(doc => linkedToStudent(doc, id)).length,
      importedFileCount: importedFileRecords.filter(file => linkedToStudent(file, id)).length,
    }
  })
  const pdfs = []
  for (const [kind, list] of [['paper_pdf', manifest.papers], ['report_pdf', manifest.reports]]) {
    for (const meta of Array.isArray(list) ? list : []) {
      const file = String(meta?.file || '')
      const data = file ? zip.get(file) : null
      if (!data || data.subarray(0, 5).toString() !== '%PDF-') continue
      pdfs.push({
        id: file, kind,
        title: meta?.title || (kind === 'paper_pdf' ? '未命名组卷' : '未命名报告'),
        student: meta?.student || '', date: meta?.date || '',
        studentId: meta?.studentExportId ? (studentGroupIdByExportId.get(String(meta.studentExportId)) || String(meta.studentExportId)) : '',
        studentIds: groupIdsForExportIds(meta?.studentExportIds?.length ? meta.studentExportIds : meta?.studentExportId),
        companion: meta?.companion === true, recordExportId: meta?.recordExportId || '',
      })
    }
  }
  return {
    exportId: String(manifest.exportId || ''),
    exportedAt: manifest.exportedAt || '',
    sourceAccount: manifest.sourceAccount && typeof manifest.sourceAccount === 'object'
      ? { accountId: manifest.sourceAccount.accountId ?? null, displayName: manifest.sourceAccount.displayName || '' }
      : null,
    counts: manifest.counts || {},
    students, cards, pdfs,
    papers: paperRecords,
    reports: reportRecords,
    documents: documentRecords,
    importedFiles: importedFileRecords,
    warnings: Array.isArray(manifest.warnings) ? manifest.warnings : [],
  }
}

export async function listImportHistory(ownerId) {
  const db = mongoDatabase()
  if (!db) return []
  const docs = await db.collection('data_imports')
    .find({ ownerId })
    .sort({ importedAt: -1 })
    .limit(100)
    .toArray()
  return docs.map(doc => ({
    id: String(doc._id),
    exportId: doc.exportId || '',
    fileName: doc.fileName || '',
    importedAt: doc.importedAt || null,
    exportedAt: doc.exportedAt || '',
    sourceAccount: doc.sourceAccount && typeof doc.sourceAccount === 'object'
      ? { accountId: doc.sourceAccount.accountId ?? null, displayName: doc.sourceAccount.displayName || '' }
      : null,
    counts: doc.counts || {},
    renamedStudents: Array.isArray(doc.renamedStudents) ? doc.renamedStudents.slice(0, 50) : [],
    skippedCards: Array.isArray(doc.skippedCards) ? doc.skippedCards.slice(0, 50) : [],
  }))
}

export async function recordExportHistory(ownerId, manifest = {}, fileName = '') {
  try {
    const db = mongoDatabase()
    if (!db) return
    await db.collection('data_exports').insertOne({
      ownerId: String(ownerId),
      exportId: String(manifest.exportId || ''),
      fileName: String(fileName || '').trim().slice(0, 200),
      kind: manifest.format === 'cuoti-profile-export' ? 'profiles' : 'data',
      counts: manifest.counts && typeof manifest.counts === 'object' ? manifest.counts : {},
      exportedAt: manifest.exportedAt || '',
      createdAt: new Date(),
    })
  } catch {}
}

export async function listExportHistory(ownerId) {
  const db = mongoDatabase()
  if (!db) return []
  const docs = await db.collection('data_exports')
    .find({ ownerId: String(ownerId) })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray()
  return docs.map(doc => ({
    id: String(doc._id),
    exportId: doc.exportId || '',
    fileName: doc.fileName || '',
    kind: doc.kind || 'data',
    counts: doc.counts || {},
    exportedAt: doc.exportedAt || '',
    createdAt: doc.createdAt || null,
  }))
}

export async function transferExportToAccount(sourceOwnerId, selection, targetUserId, actor, options = {}) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接')
  const target = await db.collection('users').findOne({ id: String(targetUserId || ''), status: 'active' })
  if (!target) throw new Error('目标账号不存在或不是已启用状态')
  if (target.id === String(sourceOwnerId || '')) throw new Error('不能把数据复制给自己')
  const pkg = await buildExportPackage(sourceOwnerId, selection, {
    sourceAccount: actor,
    pdfForPaper: options.pdfForPaper,
    pdfForReport: options.pdfForReport,
  })
  const imported = await importExportPackage(target.id, pkg.buffer, actor)
  await logDataAuditEvent('data_transferred', actor, {
    exportId: pkg.manifest.exportId,
    targetAccountId: target.accountId ?? null,
    targetDisplayName: target.displayName || '',
    counts: imported.counts,
  })
  return {
    ...imported,
    targetAccountId: target.accountId ?? null,
    targetDisplayName: target.displayName || '',
  }
}
