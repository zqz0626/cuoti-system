import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildDashboard, readCardDetail } from './data.js'

let client = null
let db = null

function localConfig() {
  try {
    const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
    const file = path.join(home, 'mongo.json')
    if (!fs.existsSync(file)) return {}
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

const local = localConfig()
const state = {
  ready: false,
  enabled: Boolean(process.env.MONGODB_URI || local.uri),
  error: '',
  lastSync: '',
  cards: 0,
  uri: process.env.MONGODB_URI || local.uri || '',
  dbName: process.env.MONGODB_DB || local.db || '',
}

export function mongoEnabled() {
  return state.enabled
}

export function mongoStatus() {
  return {
    enabled: state.enabled,
    ready: state.ready,
    error: state.error,
    lastSync: state.lastSync,
    cards: state.cards,
    database: db?.databaseName || '',
  }
}

export async function initMongo() {
  if (!state.enabled) return false
  try {
    const { MongoClient } = await import('mongodb')
    client = new MongoClient(state.uri, { serverSelectionTimeoutMS: 5000 })
    await client.connect()
    db = client.db(state.dbName || undefined)
    await db.command({ ping: 1 })
    await db.collection('cards').createIndex({ relPath: 1 }, { unique: true, sparse: true })
    state.ready = true
    state.cards = await db.collection('cards').estimatedDocumentCount()
    if (state.cards === 0 && process.env.CUOTI_MONGO_AUTOSYNC !== '0') {
      try {
        await syncFromFiles()
      } catch (error) {
        state.error = `初始导入失败：${error.message || error}`
      }
    }
    return true
  } catch (error) {
    state.error = error.message || String(error)
    state.ready = false
    try { await client?.close() } catch {}
    return false
  }
}

export async function syncFromFiles() {
  if (!state.ready) throw new Error(state.error || 'MongoDB 未连接')
  const dashboard = buildDashboard()
  if (!dashboard.configured) throw new Error('错题库尚未配置，无法同步到 MongoDB')
  const root = dashboard.root
  const cards = []
  for (const student of dashboard.students || []) {
    for (const card of student.cards || []) {
      const detail = readCardDetail(root, card.relPath)
      if (!detail) continue
      cards.push({
        _id: detail.relPath,
        relPath: detail.relPath,
        student: student.name,
        grade: detail.meta?.grade || student.grade || '',
        topicId: card.topicId || '',
        topic: card.topic || '未分类',
        point: card.point || '',
        cause: card.cause || '待分析',
        status: card.status || '待分析',
        difficulty: card.difficulty || '',
        reviewCount: card.reviewCount || 0,
        date: card.date || '',
        dir: detail.dir,
        images: detail.images || [],
        meta: detail.meta || {},
        body: detail.body || '',
        similar: detail.similar || [],
        syncedAt: new Date(),
      })
    }
  }
  const ids = cards.map(card => card._id)
  if (ids.length) {
    await db.collection('cards').deleteMany({ _id: { $nin: ids } })
    await db.collection('cards').bulkWrite(cards.map(card => ({
      replaceOne: { filter: { _id: card._id }, replacement: card, upsert: true },
    })), { ordered: false })
  } else {
    await db.collection('cards').deleteMany({})
  }
  await db.collection('students').deleteMany({})
  if (dashboard.students?.length) {
    await db.collection('students').insertMany(dashboard.students.map(student => ({ _id: student.name, ...student })))
  }
  await db.collection('snapshots').replaceOne(
    { _id: 'dashboard' },
    { _id: 'dashboard', data: dashboard, updatedAt: new Date() },
    { upsert: true },
  )
  state.cards = cards.length
  state.lastSync = new Date().toISOString()
  return { cards: cards.length, students: dashboard.students?.length || 0 }
}

function configRoot() {
  try {
    const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
    const config = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    return config.root || ''
  } catch {
    return ''
  }
}

function dateMs(value) {
  const time = new Date(`${value || ''}T00:00:00`).getTime()
  return Number.isFinite(time) ? time : 0
}

function sortedEntries(record, limit) {
  return Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, count]) => ({ name, count }))
}

function startOfWeek() {
  const now = new Date()
  const day = now.getDay() || 7
  const date = new Date(now)
  date.setDate(now.getDate() - day + 1)
  date.setHours(0, 0, 0, 0)
  return date
}

export async function buildMongoDashboard() {
  if (!state.ready) return null
  const students = await db.collection('students').find({}).toArray()
  const cardDocs = await db.collection('cards').find({}).toArray()
  const allCards = []
  const byStudent = students.map(student => {
    const cards = cardDocs.filter(card => card.student === student.name).map(card => ({
      student: card.student,
      grade: card.grade || card.meta?.grade || student.grade || '',
      studentGrade: card.grade || card.meta?.grade || student.grade || '',
      currentGrade: student.grade || '',
      group: student.group || '',
      date: card.date || '',
      ts: dateMs(card.date),
      topicId: card.topicId || '',
      topic: card.topic || '未分类',
      point: card.point || '',
      cause: card.cause || '未填写',
      difficulty: card.difficulty || '未标定',
      status: card.status || '待分析',
      reviewCount: Math.max(0, Number(card.reviewCount || 0)),
      source: card.meta?.source || '',
      tags: Array.isArray(card.tags) ? card.tags : (Array.isArray(card.meta?.tags) ? card.meta.tags : []),
      relPath: card.relPath || card._id,
    }))
    allCards.push(...cards)
    const topics = {}
    let unanalyzed = 0
    let reviewTotal = 0
    for (const card of cards) {
      topics[card.topic] = (topics[card.topic] || 0) + 1
      reviewTotal += card.reviewCount
      if (card.status === '待分析') unanalyzed += 1
    }
    const similar = cardDocs.filter(card => card.student === student.name).flatMap(card => (card.similar || []).map(item => {
      const meta = item.meta || {}
      return {
        ...item,
        id: item.id || item.relPath || item.name || '',
        relPath: item.relPath || '',
        date: item.date || meta.date || '',
        student: item.student || meta.student || student.name,
        grade: item.grade || meta.grade || student.grade || '',
        topicId: item.topicId || meta.topic_id || '',
        topic: item.topic || meta.topic || '未分类',
        point: item.point || meta.point || '',
        cause: item.cause || meta.cause || '未填写',
        difficulty: item.difficulty || meta.difficulty || '未标定',
        status: item.status || meta.status || '待分析',
        tags: Array.isArray(item.tags) ? item.tags : (Array.isArray(meta.tags) ? meta.tags : []),
        reviewCount: Math.max(0, Number(item.reviewCount ?? meta.review_count ?? 0)),
      }
    }))
    return {
      name: student.name,
      grade: student.grade || '',
      group: student.group || '',
      count: cards.length,
      unanalyzed,
      reviewTotal,
      topics: sortedEntries(topics, 4),
      lastDate: cards.map(card => card.date).sort().at(-1) || '',
      cards: cards.sort((a, b) => b.ts - a.ts).slice(0, 60),
      similar,
      similarCount: similar.length,
    }
  })

  const topics = {}
  const causes = {}
  for (const card of allCards) {
    topics[card.topic] = (topics[card.topic] || 0) + 1
    causes[card.cause] = (causes[card.cause] || 0) + 1
  }
  const monday = startOfWeek()
  const weekStart = monday.getTime()
  const trend = []
  for (let i = 7; i >= 0; i -= 1) {
    const start = new Date(monday)
    start.setDate(start.getDate() - i * 7)
    const end = new Date(start)
    end.setDate(end.getDate() + 7)
    trend.push({
      label: `${start.getMonth() + 1}.${start.getDate()}`,
      start: start.toISOString().slice(0, 10),
      count: allCards.filter(card => card.ts >= start.getTime() && card.ts < end.getTime()).length,
    })
  }
  return {
    configured: true,
    root: configRoot(),
    groupBy: 'none',
    generatedAt: new Date().toISOString(),
    totals: {
      students: students.length,
      cards: allCards.length,
      thisWeek: allCards.filter(card => card.ts >= weekStart).length,
      unanalyzed: allCards.filter(card => card.status === '待分析').length,
      reviewTotal: allCards.reduce((sum, card) => sum + card.reviewCount, 0),
      similar: byStudent.reduce((sum, student) => sum + student.similarCount, 0),
    },
    topics: sortedEntries(topics, 8),
    causes: sortedEntries(causes, 8),
    trend,
    students: byStudent,
    recent: [...allCards].sort((a, b) => b.ts - a.ts).slice(0, 12),
  }
}

export async function readMongoDashboard() {
  if (!state.ready) return null
  return buildMongoDashboard()
}

export async function mongoAddStudent(input) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const name = String(input.name || '').trim()
  const grade = String(input.grade || '').trim()
  if (!name || !grade) throw new Error('缺少学生姓名或年级')
  if (await db.collection('students').findOne({ name })) throw new Error(`学生「${name}」已经存在`)
  const student = {
    name,
    grade,
    class_name: String(input.className || '').trim(),
    group: String(input.group || '').trim(),
    created_at: new Date().toISOString(),
  }
  const root = configRoot()
  if (root) {
    try {
      const dir = student.group ? path.join(root, student.group, name) : path.join(root, name)
      fs.mkdirSync(dir, { recursive: true })
    } catch {}
  }
  const result = await db.collection('students').insertOne(student)
  return { ...student, _id: undefined, id: String(result.insertedId) }
}

export async function mongoUpdateStudent(input) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const name = String(input.name || '').trim()
  const grade = String(input.grade || '').trim()
  if (!name || !grade) throw new Error('缺少学生姓名或新年级')
  const student = await db.collection('students').findOne({ name })
  if (!student) throw new Error('找不到这个学生')
  await db.collection('students').updateOne(
    { _id: student._id },
    { $set: { grade, updatedAt: new Date() } },
  )
  return { name, grade }
}

export async function mongoSaveCard(payload) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const student = String(payload.student || '').trim()
  const question = String(payload.question || '').trim()
  const image = typeof payload.image === 'string' && /^data:image\//i.test(payload.image) ? payload.image : ''
  const answerImage = typeof payload.answerImage === 'string' && /^data:image\//i.test(payload.answerImage) ? payload.answerImage : ''
  if (!student || (!question && !image)) throw new Error('缺少学生，以及原题或题图')
  if (!await db.collection('students').findOne({ name: student })) throw new Error(`学生「${student}」不存在，先新增学生`)
  const id = `mongo_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const date = new Date().toLocaleDateString('sv-SE')
  const topic = String(payload.topic || payload.customTopic || '未分类').trim() || '未分类'
  const point = String(payload.point || '').trim()
  const cause = String(payload.cause || '待分析').trim() || '待分析'
  const answer = String(payload.correctAnswer || payload.answer || '').trim()
  const analysis = String(payload.analysis || '').trim()
  const notes = String(payload.notes || '').trim()
  const tags = (Array.isArray(payload.tags) ? payload.tags : String(payload.tags || '').split(/[,，\s]+/))
    .map(tag => String(tag || '').trim()).filter(Boolean).slice(0, 20)
  const images = []
  if (image) images.push({ name: '题图', path: image })
  if (answerImage) images.push({ name: '学生错误答案', path: answerImage })
  const steps = Array.isArray(payload.steps)
    ? payload.steps.map((step, index) => {
        const title = String(step?.title || `第 ${index + 1} 步`)
        const detail = String(step?.detail || '')
        return detail ? `${index + 1}. **${title}**：${detail}` : ''
      }).filter(Boolean).join('\n')
    : ''
  const body = `> 这里只写关键步骤和检查点，不整篇复制解析。\n\n## 原题\n\n${question || '（见题图）'}\n\n**我的答案：** ${String(payload.myAnswer || '').trim()}\n\n**正确答案：** ${answer}\n\n## 错因\n\n${cause}\n\n## 易错点\n\n- 先看清题目条件和范围\n- 每一步检查符号和依据\n\n## 解题过程\n\n**思路：** ${analysis || '先提取条件，再按对应知识点一步步处理。'}\n\n${steps ? `**分析过程：**\n\n${steps}\n\n` : ''}**答案：** ${answer}\n\n${notes ? `## 补充备注\n\n${notes}\n\n` : ''}## 总结\n\n- 识别信号：${point || topic}\n- 通法：先列条件，再计算，最后检验\n- 检查点：符合题目所有限制\n- 下次遇到：不要跳步，先写清依据\n`
  const meta = {
    student,
    grade: String(payload.grade || ''),
    date,
    recorded_at: new Date().toISOString(),
    topic_id: String(payload.topic_id || ''),
    topic,
    point,
    cause,
    cause_2: '',
    source: String(payload.source || '手动录入'),
    difficulty: ['易', '中', '难'].includes(payload.difficulty) ? payload.difficulty : '中',
    status: payload.status === '已分析' ? '已分析' : '待分析',
    tags,
    review_count: '0',
  }
  const card = {
    _id: id,
    relPath: id,
    student,
    grade: meta.grade,
    topicId: meta.topic_id,
    topic,
    point,
    cause,
    status: meta.status,
    difficulty: meta.difficulty,
    reviewCount: 0,
    date,
    dir: '',
    images,
    meta,
    body,
    similar: [],
    tags,
    notes,
    createdAt: new Date(),
  }
  await db.collection('cards').insertOne(card)
  state.cards += 1
  return { path: id, image: '', date }
}

export async function mongoUpdateCard(payload) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const path = String(payload.path || '').trim()
  if (!path) throw new Error('缺少题卡 path')
  const card = await db.collection('cards').findOne({ _id: path })
  if (!card) throw new Error('找不到这张题卡')
  const fields = {}
  for (const key of ['topic', 'point', 'cause', 'difficulty', 'status']) {
    if (payload[key] !== undefined) fields[key] = String(payload[key] || '').trim()
  }
  if (!fields.topic) fields.topic = '未分类'
  if (!fields.cause) fields.cause = '待分析'
  if (!fields.difficulty || !['易', '中', '难'].includes(fields.difficulty)) fields.difficulty = '中'
  if (!fields.status) fields.status = '待分析'
  if (payload.body !== undefined) fields.body = String(payload.body || '')
  if (payload.tags !== undefined) {
    fields.tags = (Array.isArray(payload.tags) ? payload.tags : String(payload.tags || '').split(/[,，\s]+/))
      .map(tag => String(tag || '').trim()).filter(Boolean).slice(0, 20)
  }
  if (payload.topicId !== undefined) fields.topicId = String(payload.topicId || '')
  fields.updatedAt = new Date()
  const metaPatch = {}
  for (const [key, value] of Object.entries(fields)) {
    if (['topic', 'point', 'cause', 'difficulty', 'status', 'tags'].includes(key)) metaPatch[key === 'status' ? 'status' : key] = value
  }
  if (payload.body !== undefined) metaPatch.updated_at = new Date().toISOString()
  await db.collection('cards').updateOne({ _id: path }, {
    $set: {
      ...fields,
      ...(Object.keys(metaPatch).length ? { meta: { ...(card.meta || {}), ...metaPatch } } : {}),
    },
  })
  return { path }
}

async function incrementReviewCounts(filter) {
  await db.collection('cards').updateMany(filter, { $inc: { reviewCount: 1 } })
  const rows = await db.collection('cards').find(filter, { _id: 1, reviewCount: 1 }).toArray()
  if (!rows.length) return
  const now = new Date()
  await db.collection('cards').bulkWrite(rows.map(card => ({
    updateOne: {
      filter: { _id: card._id },
      update: { $set: { 'meta.review_count': String(Math.max(0, Number(card.reviewCount || 0))), updatedAt: now } },
    },
  })))
}

export async function mongoUpdateReviews(paths) {
  if (!state.ready || !Array.isArray(paths) || !paths.length) return
  await incrementReviewCounts({ relPath: { $in: paths } })
}

export async function mongoAdjustReviewCount(path, delta) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const key = String(path || '').trim()
  if (!key) throw new Error('缺少题卡 path')
  const card = await db.collection('cards').findOne({ $or: [{ _id: key }, { relPath: key }] })
  if (!card) throw new Error('找不到这张题卡')
  const next = Math.max(0, Math.max(0, Number(card.reviewCount || 0)) + delta)
  await db.collection('cards').updateOne({ _id: card._id }, {
    $set: {
      reviewCount: next,
      'meta.review_count': String(next),
      updatedAt: new Date(),
    },
  })
  return { path: card.relPath || card._id, reviewCount: next }
}

function weekRange(week) {
  const base = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? new Date(`${week}T00:00:00`) : new Date()
  const day = base.getDay() || 7
  const start = new Date(base)
  start.setDate(base.getDate() - day + 1)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(start.getDate() + 7)
  return { start, end }
}

function summarizeCards(cards) {
  const topics = {}
  const causes = {}
  const difficulty = {}
  const status = {}
  let reviewTotal = 0
  for (const card of cards) {
    topics[card.topic || '未分类'] = (topics[card.topic || '未分类'] || 0) + 1
    causes[card.cause || '未填写'] = (causes[card.cause || '未填写'] || 0) + 1
    difficulty[card.difficulty || '未标定'] = (difficulty[card.difficulty || '未标定'] || 0) + 1
    status[card.status || '待分析'] = (status[card.status || '待分析'] || 0) + 1
    reviewTotal += Math.max(0, Number(card.reviewCount || 0))
  }
  return {
    topics: sortedEntries(topics, 12),
    causes: sortedEntries(causes, 12),
    difficulty: sortedEntries(difficulty, 5),
    status: sortedEntries(status, 5),
    reviewTotal,
  }
}

export async function mongoStudentReport(student, options = {}) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const studentDoc = await db.collection('students').findOne({ name: student })
  const rows = await db.collection('cards').find({ student }).sort({ date: -1 }).toArray()
  const { start, end } = weekRange(options.week)
  const summary = cardDoc => ({
    relPath: cardDoc.relPath || cardDoc._id,
    student: cardDoc.student,
    date: cardDoc.date || '',
    topic: cardDoc.topic || '未分类',
    point: cardDoc.point || '',
    cause: cardDoc.cause || '未填写',
    difficulty: cardDoc.difficulty || '未标定',
    status: cardDoc.status || '待分析',
    reviewCount: Math.max(0, Number(cardDoc.reviewCount || 0)),
    tags: cardDoc.tags || [],
  })
  const all = rows.map(summary)
  const startKey = start.toLocaleDateString('sv-SE')
  const endKey = end.toLocaleDateString('sv-SE')
  const weekCards = all.filter(card => card.date >= startKey && card.date < endKey)
  const weekly = summarizeCards(weekCards)
  const profile = summarizeCards(all)
  const byDay = {}
  for (const card of all) byDay[card.date] = (byDay[card.date] || 0) + 1
  const months = {}
  for (const card of all) {
    const key = String(card.date || '').slice(0, 7)
    if (!key) continue
    months[key] = (months[key] || 0) + 1
  }
  return {
    ok: true,
    student,
    grade: studentDoc?.grade || '',
    range: { start: startKey, end: endKey },
    totals: {
      cards: all.length,
      weeklyCards: weekCards.length,
      analyzed: all.filter(card => card.status === '已分析').length,
      pending: all.filter(card => card.status === '待分析').length,
      reviewed: all.filter(card => card.reviewCount > 0).length,
      reviewTotal: profile.reviewTotal,
    },
    topics: profile.topics,
    causes: profile.causes,
    difficulty: profile.difficulty,
    status: profile.status,
    weekly,
    weeks: Object.entries(byDay).sort((a, b) => a[0].localeCompare(b[0])).slice(-30).map(([date, count]) => ({ date, count })),
    months: Object.entries(months).sort((a, b) => a[0].localeCompare(b[0])).map(([month, count]) => ({ month, count })),
    recent: all.slice(0, 60),
  }
}

export async function mongoDocuments(options = {}) {
  if (!state.ready) return []
  const query = {}
  if (options.student) query.student = options.student
  if (options.type) query.type = options.type
  return db.collection('documents').find(query, options.content ? {} : { content: 0 }).sort({ updatedAt: -1 }).toArray()
}

export async function mongoSavePaper(payload) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const items = (Array.isArray(payload.items) ? payload.items : []).filter(item => item && item.id).map(item => ({
    id: String(item.id),
    file: String(item.file || item.id).split('#')[0],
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
  const scope = payload.scope === 'all' ? 'all' : 'student'
  const student = String(payload.student || '')
  const date = /^\d{4}-\d{2}-\d{2}$/.test(payload.date || '') ? payload.date : new Date().toLocaleDateString('sv-SE')
  const id = `paper_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const doc = {
    _id: id,
    path: id,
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
  await db.collection('papers').insertOne(doc)
  return doc
}

export async function mongoListPapers() {
  if (!state.ready) return []
  const rows = await db.collection('papers').find({}).sort({ createdAt: -1 }).toArray()
  return rows.map(row => ({ ...row, path: row._id }))
}

export async function mongoRecordPaperResults(paperId, results) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const paper = await db.collection('papers').findOne({ _id: paperId })
  if (!paper) throw new Error('找不到这份试卷记录')
  const byId = new Map((paper.items || []).map(item => [item.id, item]))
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
  const reviewed = new Set()
  for (const row of rows) {
    const item = byId.get(row.id)
    if (item) reviewed.add(item.file)
  }
  if (reviewed.size) {
    await incrementReviewCounts({
      $or: [{ _id: { $in: [...reviewed] } }, { relPath: { $in: [...reviewed] } }],
    })
  }
  const completedAt = new Date().toISOString()
  await db.collection('papers').updateOne({ _id: paperId }, { $set: { completedAt, results: rows } })
  return {
    path: paperId,
    completedAt,
    updatedFiles: [...reviewed],
    results: rows,
  }
}

export async function readMongoCard(relPath) {
  if (!state.ready) return null
  const card = await db.collection('cards').findOne({ _id: relPath })
  if (!card) return null
  const copy = { ...card }
  delete copy._id
  delete copy.syncedAt
  return copy
}

export async function mongoPing() {
  if (!state.ready) return false
  await db.command({ ping: 1 })
  return true
}

export async function closeMongo() {
  try { await client?.close() } catch {}
  client = null
  db = null
  state.ready = false
}
