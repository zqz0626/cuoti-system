/**
 * Read-only data adapter for the standalone browser frontend.
 *
 * Reads the local mistake system written by the cuoti-system skill. It never
 * writes student data, and it does not register DSH routes or plugin services.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isNonQuestionMarkdown } from './cards.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const HERE = path.dirname(fileURLToPath(import.meta.url))
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

function configPath() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return path.join(home, 'config.json')
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function parseFrontmatter(text) {
  const meta = {}
  if (!text.startsWith('---')) return meta
  const end = text.indexOf('\n---', 3)
  if (end === -1) return meta
  for (const raw of text.slice(3, end).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || !line.includes(':')) continue
    const at = line.indexOf(':')
    const key = line.slice(0, at).trim()
    let value = line.slice(at + 1).trim()
    if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === '"' || value[0] === "'")) {
      value = value.slice(1, -1)
    }
    if (key) meta[key] = value
  }
  return meta
}

function bodyAfterFrontmatter(text) {
  if (!text.startsWith('---')) return text
  const end = text.indexOf('\n---', 3)
  if (end === -1) return text
  return text.slice(end + 4).replace(/^\r?\n/, '')
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}

function cardRelative(root, full) {
  return path.relative(root, full).split(path.sep).join('/')
}

function resolveInside(root, rel) {
  const rootResolved = path.resolve(root)
  const full = path.resolve(rootResolved, rel)
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : rootResolved + path.sep
  if (full !== rootResolved && !full.startsWith(prefix)) return null
  return full
}

function imageFiles(root, dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && IMAGE_EXT.has(path.extname(entry.name).toLowerCase()))
    .map(entry => ({
      name: entry.name,
      path: cardRelative(root, path.join(dir, entry.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
}

export function readAsset(root, rel) {
  const ext = path.extname(rel).toLowerCase()
  if (!IMAGE_EXT.has(ext)) return null
  const full = resolveInside(root, rel)
  if (!full || !fs.existsSync(full) || !fs.statSync(full).isFile()) return null
  return { file: full, mime: IMAGE_MIME[ext] }
}

export function readCardDetail(root, rel) {
  const full = resolveInside(root, rel)
  if (!full || !full.toLowerCase().endsWith('.md') || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return null
  }
  const text = readText(full)
  const meta = parseFrontmatter(text)
  const body = bodyAfterFrontmatter(text)
  const dir = path.dirname(full)
  const dirRel = cardRelative(root, dir)
  const cardName = path.basename(full)
  const similar = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md') || !entry.name.startsWith('同类题_')) continue
    const simFull = path.join(dir, entry.name)
    const simText = readText(simFull)
    const simMeta = parseFrontmatter(simText)
    if (simMeta.type && simMeta.type !== 'similar') continue
    const source = simMeta.source_card || ''
    const sourceBase = path.basename(source)
    if (source && sourceBase !== cardName && !source.includes(cardName)) continue
    similar.push({
      name: entry.name,
      relPath: cardRelative(root, simFull),
      meta: simMeta,
      body: bodyAfterFrontmatter(simText),
      dir: dirRel,
      images: imageFiles(root, dir),
    })
  }
  similar.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  return {
    relPath: cardRelative(root, full),
    dir: dirRel,
    images: imageFiles(root, dir),
    meta,
    body,
    similar,
  }
}

export function helpDocs(root, options = {}) {
  if (options.admin) {
    return [{
      id: 'admin',
      title: '超级管理员帮助',
      content: readText(path.join(HERE, 'docs', 'HELP-ADMIN.md')),
    }]
  }
  const docs = [{
    id: 'quick',
    title: '完整使用说明',
    content: readText(path.join(HERE, 'docs', 'HELP.md')),
  }]
  if (root && fs.existsSync(root)) {
    const standards = path.join(root, '_系统', '标准')
    const extras = [
      ['difficulty', '难度标定', path.join(standards, '难度标定.md')],
      ['causes', '错因分类', path.join(standards, '错因分类.md')],
      ['manual', '老师手册', path.join(standards, '使用手册.md')],
    ]
    for (const [id, title, file] of extras) {
      if (fs.existsSync(file)) docs.push({ id, title, content: readText(file) })
    }
  }
  return docs
}

function inc(map, key) {
  if (!key) return
  map[key] = (map[key] || 0) + 1
}

function sortedEntries(map, limit = 6) {
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }))
}

function startOfWeek(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const day = d.getDay() || 7
  d.setDate(d.getDate() - day + 1)
  return d
}

function dateValue(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '')
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? null : d
}

function studentDir(root, student) {
  return student.group ? path.join(root, student.group, student.name) : path.join(root, student.name)
}

function parseSimilarCandidates(body) {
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
      const text = bullet[1].trim()
      const answer = /^(.*?)答案[：:]\s*(.*)$/.exec(text)
      current.question = (answer ? answer[1] : text).trim()
      current.answer = answer ? answer[2].trim() : ''
    }
  }
  push()
  return candidates
}

function readStudentSimilar(root, student) {
  const dir = studentDir(root, student)
  if (!fs.existsSync(dir)) return []
  const result = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !DATE_RE.test(entry.name)) continue
    const dayDir = path.join(dir, entry.name)
    for (const file of fs.readdirSync(dayDir, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.md') || !file.name.startsWith('同类题_')) continue
      const full = path.join(dayDir, file.name)
      const text = readText(full)
      const meta = parseFrontmatter(text)
      if (meta.type !== 'similar') continue
      const relPath = cardRelative(root, full)
      const candidates = parseSimilarCandidates(bodyAfterFrontmatter(text))
      for (let index = 0; index < candidates.length; index += 1) {
        const candidate = candidates[index]
        result.push({
          id: `${relPath}#${index + 1}`,
          kind: 'similar',
          relPath,
          parentCard: meta.source_card || '',
          date: meta.date || entry.name,
          topic: meta.topic || '',
          topicId: meta.topic_id || '',
          point: meta.point || '',
          cause: meta.cause || '',
          student: student.name,
          grade: student.grade || '',
          status: meta.status || '候选',
          difficulty: candidate.difficulty || meta.difficulty || '',
          reviewCount: Math.max(0, Number.parseInt(meta.review_count || '0', 10) || 0),
          source: candidate.source || meta.source || '',
          similarity: candidate.similarity || '',
          title: candidate.title || '',
          question: candidate.question || '',
          answer: candidate.answer || '',
        })
      }
    }
  }
  return result
}

function readStudentCards(root, student) {
  const dir = studentDir(root, student)
  const cards = []
  if (!fs.existsSync(dir)) return cards
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !DATE_RE.test(entry.name)) continue
    const dayDir = path.join(dir, entry.name)
    for (const file of fs.readdirSync(dayDir, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.md') || isNonQuestionMarkdown(file.name)) continue
      const full = path.join(dayDir, file.name)
      const text = readText(full)
      if (!text) continue
      const meta = parseFrontmatter(text)
      if (meta.type === 'similar') continue
      const date = meta.date || entry.name
      const d = dateValue(date)
      if (!d) continue
      cards.push({
        student: student.name,
        studentGrade: meta.grade || student.grade || '',
        group: student.group || '',
        date,
        ts: d.getTime(),
        topicId: meta.topic_id || '',
        topic: meta.topic || meta.topic_id || '未分类',
        point: meta.point || '',
        cause: meta.cause || '未填写',
        difficulty: meta.difficulty || '未标定',
        status: meta.status || '待分析',
        reviewCount: Math.max(0, Number.parseInt(meta.review_count || '0', 10) || 0),
        source: meta.source || '',
        relPath: path.relative(root, full).split(path.sep).join('/'),
      })
    }
  }
  return cards
}

export function buildDashboard(options = {}) {
  const cardLimit = options.cardLimit === undefined ? 60 : Math.max(0, Number(options.cardLimit) || 0)
  const file = configPath()
  if (!fs.existsSync(file)) {
    return {
      configured: false,
      configPath: file,
      message: '还没有建库。先在对话里发 /错题 建库。',
    }
  }

  let cfg
  try {
    cfg = readJson(file)
  } catch (error) {
    return { configured: false, configPath: file, message: `配置读取失败：${error.message}` }
  }

  const root = cfg.root
  const configured = typeof root === 'string' && root.length > 0 && fs.existsSync(root)
  if (!configured) {
    return {
      configured: false,
      configPath: file,
      root: root || null,
      message: root ? `数据目录不存在：${root}` : '配置里没有数据目录。',
    }
  }

  const students = Array.isArray(cfg.students) ? cfg.students : []
  const allCards = []
  const byStudent = students.map(student => {
    const cards = readStudentCards(root, student)
    const similar = readStudentSimilar(root, student)
    allCards.push(...cards)
    const topics = {}
    let unanalyzed = 0
    let reviewTotal = 0
    for (const card of cards) {
      inc(topics, card.topic)
      reviewTotal += card.reviewCount
      if (card.status === '待分析') unanalyzed += 1
    }
    return {
      name: student.name,
      grade: student.grade || '',
      group: student.group || '',
      count: cards.length,
      unanalyzed,
      reviewTotal,
      topics: sortedEntries(topics, 4),
      lastDate: cards.map(c => c.date).sort().at(-1) || '',
      cards: cards.slice().sort((a, b) => b.ts - a.ts).slice(0, cardLimit),
      similar,
      similarCount: similar.length,
    }
  })

  const topics = {}
  const causes = {}
  for (const card of allCards) {
    inc(topics, card.topic)
    inc(causes, card.cause)
  }

  const monday = startOfWeek()
  const weekStart = monday.getTime()
  const thisWeek = allCards.filter(card => card.ts >= weekStart).length
  const unanalyzed = allCards.filter(card => card.status === '待分析').length
  const reviewTotal = allCards.reduce((sum, card) => sum + card.reviewCount, 0)
  const recent = [...allCards].sort((a, b) => b.ts - a.ts).slice(0, 12)

  const trend = []
  for (let i = 7; i >= 0; i -= 1) {
    const start = new Date(monday)
    start.setDate(start.getDate() - i * 7)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    const count = allCards.filter(card => card.ts >= start.getTime() && card.ts < end.getTime()).length
    trend.push({
      label: `${start.getMonth() + 1}.${start.getDate()}`,
      start: start.toISOString().slice(0, 10),
      count,
    })
  }

  return {
    configured: true,
    root,
    groupBy: cfg.group_by || 'none',
    generatedAt: new Date().toISOString(),
    totals: {
      students: students.length,
      cards: allCards.length,
      thisWeek,
      unanalyzed,
      reviewTotal,
      similar: byStudent.reduce((sum, student) => sum + student.similarCount, 0),
    },
    topics: sortedEntries(topics, 8),
    causes: sortedEntries(causes, 8),
    trend,
    students: byStudent,
    recent,
  }
}
