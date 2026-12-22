import crypto from 'node:crypto'
import { mongoDatabase } from './mongo-store.js'
import { createZip, readZip } from './zip.js'
import { logDataAuditEvent } from './data-audit.js'

export const REQUIRED_FIELDS = {
  students: ['学生姓名', '年级', '分组/班级（如有）'],
  cards: ['所属学生', '题目文字或题图（至少一个）', '学生答案', '正确答案', '解析/步骤', '知识点', '错因', '难度', '日期', '题目/答案/解析图片'],
  papers: '仅 PDF，只读查看',
  reports: '仅 PDF，只读查看',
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

function collectExportCards(cards, selectedCards, selectedStudentNames) {
  const selectedIds = new Set(selectedCards.map(String))
  const selectedNames = new Set(selectedStudentNames)
  const seed = cards.filter(card => selectedIds.has(String(card._id)) || selectedNames.has(card.student))
  const seedWrongIds = new Set(seed.filter(card => card.type !== 'similar').map(card => String(card._id)))
  const linkedSimilar = cards.filter(card => card.type === 'similar'
    && (card.relatedWrongIds || []).some(id => seedWrongIds.has(String(id))))
  const map = new Map()
  for (const card of [...seed, ...linkedSimilar]) map.set(String(card._id), card)
  return [...map.values()]
}

export async function exportCatalog(ownerId) {
  const db = mongoDatabase()
  if (!db) return { students: [], cards: [], papers: [], reports: [], importedFiles: [] }
  const [students, cards, papers, reports, importedFiles] = await Promise.all([
    db.collection('students').find({ ownerId }).sort({ name: 1 }).toArray(),
    db.collection('cards').find({ ownerId }).sort({ date: -1, createdAt: -1 }).toArray(),
    db.collection('papers').find({ ownerId }).sort({ createdAt: -1 }).toArray(),
    db.collection('documents').find({ ownerId, type: '学习报告' }).sort({ updatedAt: -1 }).toArray(),
    db.collection('imported_files').find({ ownerId }, { projection: { data: 0 } }).sort({ createdAt: -1 }).toArray(),
  ])
  return {
    students: students.map(student => ({
      id: String(student._id), name: student.name || '', grade: student.grade || '', group: student.group || '',
      cardCount: cards.filter(card => card.student === student.name && card.type !== 'similar').length,
    })),
    cards: cards.map(card => ({
      id: String(card._id), student: card.student || '', date: card.date || '', type: card.type === 'similar' ? 'similar' : 'wrong',
      topic: card.topic || '', point: card.point || '', cause: card.cause || '', difficulty: card.difficulty || '', status: card.status || '',
      preview: String(card.question || card.body || '').replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90),
      imageCount: Array.isArray(card.images) ? card.images.length : 0,
    })),
    papers: papers.map(paper => ({
      id: String(paper._id), title: paper.title || '未命名组卷', date: paper.date || '', student: paper.student || '',
      itemCount: Array.isArray(paper.items) ? paper.items.length : 0,
    })),
    reports: reports.map(report => ({
      id: String(report._id), title: report.title || report.data?.title || '学习报告', student: report.student || '',
      period: report.period || report.data?.period || {}, createdAt: report.createdAt || '',
    })),
    importedFiles: importedFiles.map(file => ({
      id: String(file._id), kind: file.kind || '', name: file.name || '', title: file.title || '', student: file.student || '',
      createdAt: file.createdAt || '',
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
  if (!selectedStudentIds.length && !selectedCardIds.length && !selectedPaperIds.length && !selectedReportIds.length) {
    throw new Error('请至少选择一名学生、一道错题、一份组卷或一份报告')
  }
  const [students, cards, papers, documents] = await Promise.all([
    db.collection('students').find({ ownerId }).toArray(),
    db.collection('cards').find({ ownerId }).toArray(),
    db.collection('papers').find({ ownerId }).toArray(),
    db.collection('documents').find({ ownerId, type: '学习报告' }).toArray(),
  ])
  const chosenStudents = students.filter(student => selectedStudentIds.includes(String(student._id)))
  const chosenNames = chosenStudents.map(student => student.name).filter(Boolean)
  const chosenCards = collectExportCards(cards, selectedCardIds, chosenNames)
  const chosenPapers = papers.filter(paper => selectedPaperIds.includes(String(paper._id)))
  const chosenReports = documents.filter(doc => selectedReportIds.includes(String(doc._id)))
  if ((selectedStudentIds.length && !chosenStudents.length) || (selectedCardIds.length && !chosenCards.some(card => selectedCardIds.includes(String(card._id)))) || (selectedPaperIds.length && !chosenPapers.length) || (selectedReportIds.length && !chosenReports.length)) {
    throw new Error('所选数据不存在或不属于当前账号，请刷新页面后重试')
  }

  const exportStudents = []
  const studentExportByName = new Map()
  const studentExportById = new Map()
  const addStudent = (student, synthetic = false) => {
    const name = String(student?.name || '').trim()
    if (!name || studentExportByName.has(name)) return studentExportByName.get(name)
    const exportId = `student-${exportStudents.length + 1}`
    const record = {
      exportId,
      sourceId: student._id !== undefined ? String(student._id) : '',
      name,
      grade: student.grade || '',
      group: student.group || '',
      ...(!synthetic ? { class_name: student.class_name || '', created_at: student.created_at || '' } : {}),
    }
    exportStudents.push(record)
    studentExportByName.set(name, exportId)
    return exportId
  }
  for (const student of chosenStudents.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))) addStudent(student)
  for (const card of chosenCards) {
    if (card.student && !studentExportByName.has(card.student)) {
      const source = students.find(student => student.name === card.student)
      addStudent(source || { name: card.student, grade: card.grade || card.meta?.grade || '未填写' }, !source)
    }
  }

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
    copy.images = (Array.isArray(card.images) ? card.images : []).map((image, imageIndex) => {
      const parsed = imageDataUrl(image)
      if (!parsed) return image
      const fileName = `images/${exportId}-${imageIndex + 1}.${parsed.ext}`
      imageEntries.push({ name: fileName, data: parsed.data })
      return { ...image, path: fileName, mime: parsed.mime }
    })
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

  const papersManifest = []
  const reportsManifest = []
  let pdfCount = 0
  for (let i = 0; i < chosenPapers.length; i += 1) {
    if (typeof options.pdfForPaper !== 'function') throw new Error('当前环境无法生成组卷 PDF')
    const pdf = await options.pdfForPaper(chosenPapers[i])
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('组卷 PDF 生成失败')
    const file = `papers/paper-${i + 1}.pdf`
    entries.push({ name: file, data: pdf })
    pdfCount += 1
    papersManifest.push({
      file, title: chosenPapers[i].title || '错题重组卷', student: chosenPapers[i].student || '',
      date: chosenPapers[i].date || '', itemCount: Array.isArray(chosenPapers[i].items) ? chosenPapers[i].items.length : 0,
      viewOnly: true,
    })
  }
  for (let i = 0; i < chosenReports.length; i += 1) {
    if (typeof options.pdfForReport !== 'function') throw new Error('当前环境无法生成报告 PDF')
    const pdf = await options.pdfForReport(chosenReports[i])
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('报告 PDF 生成失败')
    const file = `reports/report-${i + 1}.pdf`
    entries.push({ name: file, data: pdf })
    pdfCount += 1
    const period = chosenReports[i].period || chosenReports[i].data?.period || {}
    reportsManifest.push({
      file, title: chosenReports[i].data?.title || chosenReports[i].title || '学习报告', student: chosenReports[i].student || '',
      period, createdAt: chosenReports[i].createdAt || '', viewOnly: true,
    })
  }

  const exportedAt = new Date().toISOString()
  const exportId = `export_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const manifest = {
    format: 'cuoti-export',
    version: 1,
    exportId,
    exportedAt,
    sourceAccount: {
      accountId: options.sourceAccount?.accountId ?? null,
      displayName: options.sourceAccount?.displayName || '',
    },
    counts: {
      students: exportStudents.length,
      cards: exportCards.length,
      images: imageEntries.length,
      papers: papersManifest.length,
      reports: reportsManifest.length,
      pdfs: pdfCount,
    },
    requiredFields: REQUIRED_FIELDS,
    warnings,
    papers: papersManifest,
    reports: reportsManifest,
    note: 'students.json 和 cards.json 可重新导入；papers/ 与 reports/ 只有 PDF，只读查看，不包含可编辑源数据。',
  }
  const readme = [
    'cuoti-web 数据导出包',
    `导出时间：${exportedAt}`,
    '学生与错题：students.json、cards.json（含图片文件 images/），可导入到另一个账号的工作区，导入后是独立副本。',
    '组卷与报告：只包含 PDF，可查看或下载，不能在导入后重新编辑。',
    '必导字段：' + JSON.stringify(REQUIRED_FIELDS, null, 2),
    '本包不包含账号密码、邮箱验证码、模型 API Key、审计日志或未选中的数据。',
  ].join('\n')
  entries.unshift(
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    { name: 'README.txt', data: Buffer.from(readme, 'utf8') },
    { name: 'students.json', data: Buffer.from(JSON.stringify(exportStudents, null, 2), 'utf8') },
    { name: 'cards.json', data: Buffer.from(JSON.stringify(exportCards, null, 2), 'utf8') },
  )
  entries.push(...imageEntries)
  const buffer = createZip(entries)
  await logDataAuditEvent('data_exported', options.sourceAccount || {}, {
    exportId, counts: manifest.counts, studentNames: exportStudents.map(student => student.name),
  })
  return { buffer, manifest }
}

export async function importExportPackage(ownerId, buffer, sourceAccount = {}) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接')
  const zip = readZip(buffer)
  const manifestEntry = zip.get('manifest.json')
  if (!manifestEntry) throw new Error('导出包缺少 manifest.json')
  let manifest
  try { manifest = JSON.parse(manifestEntry.toString('utf8')) } catch { throw new Error('导出包 manifest.json 格式无效') }
  if (manifest?.format !== 'cuoti-export' || Number(manifest.version) !== 1) throw new Error('不支持的导出包格式')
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
  const exportStudents = readJson('students.json')
  const exportCards = readJson('cards.json')
  const existingStudents = await db.collection('students').find({ ownerId }).toArray()
  const usedNames = new Set(existingStudents.map(student => student.name).filter(Boolean))
  const studentMap = new Map()
  const renamedStudents = []
  let studentCount = 0
  for (const raw of exportStudents) {
    const originalName = String(raw?.name || '').trim()
    if (!originalName) continue
    const grade = String(raw?.grade || '').trim()
    if (!grade) throw new Error(`学生「${originalName}」缺少年级，无法导入`)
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
    if (raw?.exportId) studentMap.set(String(raw.exportId), name)
  }
  const cardIdMap = new Map()
  for (const raw of exportCards) {
    if (!raw?.sourceId) continue
    cardIdMap.set(String(raw.sourceId), `import_card_${crypto.randomUUID()}`)
  }
  const fileEntries = []
  for (const meta of Array.isArray(manifest.papers) ? manifest.papers : []) {
    const data = zip.get(String(meta.file || ''))
    if (!data || data.subarray(0, 5).toString() !== '%PDF-') continue
    fileEntries.push({ kind: 'paper_pdf', entry: data, meta })
  }
  for (const meta of Array.isArray(manifest.reports) ? manifest.reports : []) {
    const data = zip.get(String(meta.file || ''))
    if (!data || data.subarray(0, 5).toString() !== '%PDF-') continue
    fileEntries.push({ kind: 'report_pdf', entry: data, meta })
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
  let paperCount = 0
  let reportCount = 0
  for (const file of fileEntries) {
    const id = `import_file_${crypto.randomUUID()}`
    const title = file.meta.title || (file.kind === 'paper_pdf' ? '导入组卷' : '导入报告')
    await db.collection('imported_files').insertOne({
      _id: id, ownerId, kind: file.kind, title, name: `${title}.pdf`, student: file.meta.student || '',
      date: file.meta.date || '', period: file.meta.period || {}, createdAt: new Date(), data: file.entry,
      importedFrom: { exportId, exportedAt: manifest.exportedAt || '', sourceAccountId: manifest.sourceAccount?.accountId ?? null },
    })
    if (file.kind === 'paper_pdf') paperCount += 1
    else reportCount += 1
  }
  const counts = { students: studentCount, cards: cardCount, papers: paperCount, reports: reportCount }
  await db.collection('data_imports').insertOne({
    ownerId, exportId, importedAt: new Date(), counts, renamedStudents, skippedCards,
    importedBy: { accountId: sourceAccount?.accountId ?? null, displayName: sourceAccount?.displayName || '' },
  })
  await logDataAuditEvent('data_imported', sourceAccount || {}, { exportId, counts, renamedStudents })
  return { exportId, counts, renamedStudents, skippedCards }
}

export async function getImportedFile(ownerId, id) {
  const db = mongoDatabase()
  if (!db) return null
  return db.collection('imported_files').findOne({ _id: String(id || ''), ownerId })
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
