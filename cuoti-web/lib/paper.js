import fs from 'node:fs'
import path from 'node:path'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function today() {
  return new Date().toLocaleDateString('sv-SE')
}

function safeStudent(value) {
  return String(value || '').replace(/[\\/:*?"<>|]/g, '').trim()
}

function resolveInside(root, rel) {
  const rootResolved = path.resolve(root)
  const full = path.resolve(rootResolved, String(rel || ''))
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : rootResolved + path.sep
  if (full !== rootResolved && !full.startsWith(prefix)) return null
  return full
}

function relative(root, full) {
  return path.relative(root, full).split(path.sep).join('/')
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeAtomic(file, value) {
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, value, 'utf8')
  fs.renameSync(temp, file)
}

function yamlValue(value) {
  return JSON.stringify(String(value ?? ''))
}

function stripId(id) {
  return String(id || '').split('#')[0]
}

function updateReviewCount(root, rel, delta) {
  const full = resolveInside(root, rel)
  if (!full || !full.toLowerCase().endsWith('.md') || !fs.existsSync(full)) return null
  let text = fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '')
  if (!text.startsWith('---')) return null
  const end = text.indexOf('\n---', 3)
  if (end === -1) return null
  const front = text.slice(3, end).replace(/\r\n/g, '\n').split('\n')
  let found = false
  let next = null
  for (let i = 0; i < front.length; i += 1) {
    const match = /^(\s*review_count\s*:\s*)(\d+)\s*$/.exec(front[i])
    if (!match) continue
    next = Math.max(0, Number(match[2]) + delta)
    front[i] = `${match[1]}${next}`
    found = true
  }
  if (!found) {
    next = Math.max(0, delta)
    const at = front.findIndex(line => /^\s*status\s*:/.test(line))
    front.splice(at >= 0 ? at + 1 : front.length, 0, `review_count: ${next}`)
  }
  writeAtomic(full, `---\n${front.join('\n')}\n${text.slice(end)}`)
  return next
}

export function adjustReviewCount(root, rel, delta) {
  return updateReviewCount(root, rel, delta)
}

function bumpReviewCount(root, rel) {
  return updateReviewCount(root, rel, 1) !== null
}

export function savePaper(root, payload, options = {}) {
  const student = safeStudent(payload?.student)
  if (!student) throw new Error('缺少学生')
  const scope = payload?.scope === 'all' ? 'all' : 'student'
  const studentDir = scope === 'all' ? path.join(root, '_组卷', '跨学生') : path.join(root, student)
  if (scope === 'student' && (!fs.existsSync(studentDir) || !fs.statSync(studentDir).isDirectory())) throw new Error(`找不到学生目录：${student}`)
  const date = DATE_RE.test(payload?.date || '') ? payload.date : today()
  const items = (Array.isArray(payload?.items) ? payload.items : [])
    .filter(item => item && item.id)
    .map(item => ({
      id: String(item.id),
      file: stripId(item.file || item.id),
      kind: item.kind === 'similar' ? 'similar' : 'wrong',
      label: String(item.label || ''),
      topic: String(item.topic || ''),
      point: String(item.point || ''),
      date: String(item.date || ''),
      student: String(item.student || ''),
      question: String(item.question || ''),
      answer: String(item.answer || ''),
      similarity: String(item.similarity || ''),
    }))
  if (!items.length) throw new Error('没有选中的题目')
  const dayDir = path.join(studentDir, date)
  fs.mkdirSync(dayDir, { recursive: true })
  let seq = 1
  let base = ''
  while (seq < 1000) {
    base = `重组卷_${date}_${String(seq).padStart(2, '0')}`
    if (!fs.existsSync(path.join(dayDir, `${base}.json`)) && !fs.existsSync(path.join(dayDir, `${base}.md`))) break
    seq += 1
  }
  const manifest = {
    version: 1,
    scope,
    student,
    date,
    title: String(payload.title || (scope === 'all' ? '跨学生 · 同类型重组卷' : `${student} · 重组卷`)),
    answerMode: String(payload.answerMode || 'end'),
    createdAt: new Date().toISOString(),
    completedAt: '',
    results: [],
    items,
  }
  const manifestPath = path.join(dayDir, `${base}.json`)
  const markdownPath = path.join(dayDir, `${base}.md`)
  const markdown = `---\ntype: paper\nstudent: ${yamlValue(student)}\ndate: ${date}\nanswer_mode: ${yamlValue(manifest.answerMode)}\nquestion_count: ${items.length}\ncreated_at: ${yamlValue(manifest.createdAt)}\n---\n\n# ${manifest.title}\n\n> 题数：${items.length}\n\n## 选题\n\n${items.map((item, index) => `${index + 1}. ${item.label || item.topic || item.file}`).join('\n')}\n\n## 使用说明\n\n- 打开浏览器「组卷」页面查看并导出这份卷子。\n- 做完后可在历史记录里录入结果，系统会更新对应错题的复习次数。\n`
  writeAtomic(manifestPath, JSON.stringify(manifest, null, 2))
  if (options.writeMarkdown !== false) writeAtomic(markdownPath, markdown)
  return {
    ...manifest,
    path: relative(root, manifestPath),
    markdownPath: options.writeMarkdown === false ? '' : relative(root, markdownPath),
  }
}

export function listPapers(root) {
  const papers = []
  if (!fs.existsSync(root)) return papers
  const scan = baseDir => {
    if (!fs.existsSync(baseDir)) return
    for (const day of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!day.isDirectory() || !DATE_RE.test(day.name)) continue
      const dayDir = path.join(baseDir, day.name)
      for (const file of fs.readdirSync(dayDir, { withFileTypes: true })) {
        if (!file.isFile() || !file.name.startsWith('重组卷_') || !file.name.endsWith('.json')) continue
        try {
          const manifest = readJson(path.join(dayDir, file.name))
          if (!manifest || !Array.isArray(manifest.items)) continue
          papers.push({ ...manifest, path: relative(root, path.join(dayDir, file.name)) })
        } catch {}
      }
    }
  }
  for (const student of fs.readdirSync(root, { withFileTypes: true })) {
    if (!student.isDirectory()) continue
    if (student.name === '_组卷') {
      scan(path.join(root, '_组卷', '跨学生'))
      continue
    }
    scan(path.join(root, student.name))
  }
  return papers.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 80)
}

export function deletePaper(root, paperPath) {
  const full = resolveInside(root, paperPath)
  if (!full || !full.toLowerCase().endsWith('.json') || !fs.existsSync(full)) throw new Error('找不到这份试卷记录')
  if (!/^重组卷_\d{4}-\d{2}-\d{2}_\d{2,3}\.json$/.test(path.basename(full))) throw new Error('只能删除组卷历史里的试卷')
  const markdownPath = full.replace(/\.json$/i, '.md')
  fs.unlinkSync(full)
  if (fs.existsSync(markdownPath)) fs.unlinkSync(markdownPath)
  return { path: paperPath }
}

export function recordPaperResults(root, paperPath, results, options = {}) {
  const full = resolveInside(root, paperPath)
  if (!full || !full.endsWith('.json') || !fs.existsSync(full)) throw new Error('找不到这份试卷记录')
  const manifest = readJson(full)
  const byId = new Map((manifest.items || []).map(item => [item.id, item]))
  const rows = (Array.isArray(results) ? results : []).map(result => {
    const item = byId.get(String(result.id))
    if (!item) return null
    return {
      id: item.id,
      label: item.label || '',
      correct: Boolean(result.correct),
      cause: String(result.cause || '').slice(0, 80),
    }
  }).filter(Boolean)
  if (!rows.length) throw new Error('没有可记录的结果')
  const reviewedFiles = new Set()
  for (const row of rows) {
    const item = byId.get(row.id)
    if (!item) continue
    const file = stripId(item.file || item.id)
    if (reviewedFiles.has(file)) continue
    reviewedFiles.add(file)
    if (!options.skipFileBump) bumpReviewCount(root, file)
  }
  manifest.completedAt = new Date().toISOString()
  manifest.results = rows
  writeAtomic(full, JSON.stringify(manifest, null, 2))
  return {
    path: relative(root, full),
    completedAt: manifest.completedAt,
    updatedFiles: [...reviewedFiles],
    results: rows,
  }
}
