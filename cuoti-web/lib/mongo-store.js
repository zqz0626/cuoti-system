import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildDashboard, readCardDetail } from './data.js'
import { buildSimilarBody, normalizeSimilarItem, parseLegacySimilarCandidates, similarDedupeKey } from './similar.js'
import { normalizeTags } from './tags.js'
import { isNonQuestionMarkdown } from './cards.js'
import { currentOwnerId } from './workspace.js'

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

function scopedFilter(filter, ownerId) {
  if (!filter || (typeof filter === 'object' && Object.keys(filter).length === 0)) return { ownerId }
  if (filter && filter.ownerId !== undefined) return filter
  return { $and: [filter, { ownerId }] }
}

function scopedUpdate(update, ownerId, options = {}) {
  if (!options.upsert || Array.isArray(update)) return update
  const next = { ...update }
  next.$setOnInsert = { ...(next.$setOnInsert || {}), ownerId }
  return next
}

function scopedDoc(doc, ownerId) {
  return { ...(doc || {}), ownerId }
}

function workspaceCollection(name) {
  if (!db) throw new Error('MongoDB 未连接')
  const ownerId = currentOwnerId()
  const col = db.collection(name)
  if (!ownerId) return col
  const scope = filter => scopedFilter(filter, ownerId)
  const update = (value, options) => scopedUpdate(value, ownerId, options)
  return {
    find: (filter = {}, options = {}) => col.find(scope(filter), options),
    findOne: (filter = {}, options = {}) => col.findOne(scope(filter), options),
    countDocuments: (filter = {}, options = {}) => col.countDocuments(scope(filter), options),
    insertOne: (doc, options = {}) => col.insertOne(scopedDoc(doc, ownerId), options),
    insertMany: (docs, options = {}) => col.insertMany((docs || []).map(doc => scopedDoc(doc, ownerId)), options),
    updateOne: (filter, value, options = {}) => col.updateOne(scope(filter), update(value, options), options),
    updateMany: (filter, value, options = {}) => col.updateMany(scope(filter), update(value, options), options),
    deleteOne: (filter, options = {}) => col.deleteOne(scope(filter), options),
    deleteMany: (filter = {}, options = {}) => col.deleteMany(scope(filter), options),
    replaceOne: (filter, doc, options = {}) => col.replaceOne(scope(filter), scopedDoc(doc, ownerId), { ...options, upsert: options.upsert === true }),
    bulkWrite: (ops = [], options = {}) => col.bulkWrite((ops || []).map(op => {
      if (op.insertOne) return { ...op, insertOne: { ...op.insertOne, document: scopedDoc(op.insertOne.document, ownerId) } }
      if (op.updateOne) return { ...op, updateOne: { ...op.updateOne, filter: scope(op.updateOne.filter || {}), update: update(op.updateOne.update || {}, { upsert: op.updateOne.upsert }) } }
      if (op.updateMany) return { ...op, updateMany: { ...op.updateMany, filter: scope(op.updateMany.filter || {}), update: update(op.updateMany.update || {}, { upsert: op.updateMany.upsert }) } }
      if (op.replaceOne) return { ...op, replaceOne: { ...op.replaceOne, filter: scope(op.replaceOne.filter || {}), replacement: scopedDoc(op.replaceOne.replacement, ownerId) } }
      if (op.deleteOne) return { ...op, deleteOne: { ...op.deleteOne, filter: scope(op.deleteOne.filter || {}) } }
      if (op.deleteMany) return { ...op, deleteMany: { ...op.deleteMany, filter: scope(op.deleteMany.filter || {}) } }
      return op
    }), options),
    createIndex: (...args) => col.createIndex(...args),
    estimatedDocumentCount: (...args) => col.estimatedDocumentCount(...args),
  }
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

export function mongoDatabase() {
  return state.ready ? db : null
}

export async function initMongo() {
  if (!state.enabled) return false
  try {
    const { MongoClient } = await import('mongodb')
    client = new MongoClient(state.uri, { serverSelectionTimeoutMS: 5000 })
    await client.connect()
    db = client.db(state.dbName || undefined)
    await db.command({ ping: 1 })
    const rawCards = db.collection('cards')
    try {
      const indexes = await rawCards.indexes()
      if (indexes.some(index => index.name === 'relPath_1' && index.unique)) await rawCards.dropIndex('relPath_1')
    } catch {}
    await rawCards.createIndex(
      { ownerId: 1, relPath: 1 },
      { unique: true, partialFilterExpression: { ownerId: { $type: 'string' }, relPath: { $type: 'string' } } },
    )
    await db.collection('students').createIndex(
      { ownerId: 1, name: 1 },
      { unique: true, partialFilterExpression: { ownerId: { $type: 'string' }, name: { $type: 'string' } } },
    )
    for (const name of ['papers', 'documents', 'snapshots', 'imported_files']) {
      await db.collection(name).createIndex({ ownerId: 1 })
    }
    await db.collection('data_audit_records').createIndex({ archiveId: 1, collection: 1 })
    await db.collection('data_audits').createIndex({ createdAt: -1 })
    await db.collection('data_audit_log').createIndex({ at: -1 })
    await db.collection('data_imports').createIndex({ ownerId: 1, exportId: 1 }, { unique: true })
    state.ready = true
    state.cards = await workspaceCollection('cards').estimatedDocumentCount()
    if (state.cards === 0 && process.env.CUOTI_MONGO_AUTOSYNC !== '0') {
      try {
        await syncFromFiles()
      } catch (error) {
        state.error = `初始导入失败：${error.message || error}`
      }
    }
    try {
      await migrateEmbeddedSimilars()
    } catch (error) {
      console.error(`同类题数据迁移失败：${error.message || error}`)
    }
    try {
      await normalizeLegacyCardStatuses()
    } catch (error) {
      console.error(`题卡状态迁移失败：${error.message || error}`)
    }
    try {
      await quarantineNonQuestionCards()
    } catch (error) {
      console.error(`非题卡文档清理失败：${error.message || error}`)
    }
    try {
      await backfillProfileAnalysisTitles()
    } catch (error) {
      console.error(`画像分析默认命名迁移失败：${error.message || error}`)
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
  // 同步必须使用文件题库的全量题卡；看板摘要默认每名学生只保留最近 60 张。
  const dashboard = buildDashboard({ cardLimit: Infinity })
  if (!dashboard.configured) throw new Error('错题库尚未配置，无法同步到 MongoDB')
  await quarantineNonQuestionCards()
  const root = dashboard.root
  const cards = []
  for (const student of dashboard.students || []) {
    for (const card of student.cards || []) {
      const detail = readCardDetail(root, card.relPath)
      if (!detail) continue
      cards.push({
        _id: detail.relPath,
        relPath: detail.relPath,
        type: 'wrong',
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
    await workspaceCollection('cards').deleteMany({ _id: { $nin: ids }, type: { $ne: 'similar' } })
    await workspaceCollection('cards').bulkWrite(cards.map(card => ({
      replaceOne: { filter: { _id: card._id }, replacement: card, upsert: true },
    })), { ordered: false })
  } else {
    await workspaceCollection('cards').deleteMany({ type: { $ne: 'similar' } })
  }
  await workspaceCollection('students').deleteMany({})
  const syncOwner = currentOwnerId()
  if (dashboard.students?.length) {
    await workspaceCollection('students').insertMany(dashboard.students.map(student => ({
      _id: syncOwner ? `${syncOwner}:${student.name}` : student.name,
      ...student,
    })))
  }
  const snapId = syncOwner ? `dashboard:${syncOwner}` : 'dashboard'
  await workspaceCollection('snapshots').replaceOne(
    { _id: snapId },
    { _id: snapId, data: dashboard, updatedAt: new Date() },
    { upsert: true },
  )
  await migrateEmbeddedSimilars()
  await normalizeLegacyCardStatuses()
  state.cards = await workspaceCollection('cards').estimatedDocumentCount()
  state.lastSync = new Date().toISOString()
  return { cards: state.cards, students: dashboard.students?.length || 0 }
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

function isSimilarCard(card) {
  return card?.type === 'similar'
}

function isNonQuestionCardDoc(card) {
  return isNonQuestionMarkdown(card?.relPath || card?._id)
}

/**
 * Older file sync treated 周报_*.md and 重组卷_*.md as wrong cards.
 * Preserve them in documents and remove only those definitely non-card docs.
 */
async function quarantineNonQuestionCards() {
  if (!state.ready) return 0
  const docs = await workspaceCollection('cards').find({}).toArray()
  let moved = 0
  for (const card of docs) {
    if (isSimilarCard(card) || !isNonQuestionCardDoc(card)) continue
    const relPath = card.relPath || String(card._id)
    const body = String(card.body || '')
    const heading = body.split(/\r?\n/).find(line => /^#\s+/.test(line)) || ''
    const title = heading.replace(/^#\s+/, '').trim() || relPath.split('/').pop() || relPath
    const isPaper = /(^|\/)重组卷_/i.test(relPath)
    const docId = `source:${relPath}`
    await workspaceCollection('documents').updateOne(
      { _id: docId },
      {
        $setOnInsert: {
          _id: docId,
          type: isPaper ? '组卷快照' : '学情周报',
          student: card.student || '',
          title,
          path: relPath,
          date: card.date || '',
          content: body,
          source: '从错题卡片中移出的非题卡文档',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      { upsert: true },
    )
    await workspaceCollection('cards').deleteOne({ _id: card._id, type: { $ne: 'similar' } })
    moved += 1
  }
  if (moved) state.cards = await workspaceCollection('cards').estimatedDocumentCount()
  return moved
}

function wrongCardFilter(extra = {}) {
  return { ...extra, type: { $ne: 'similar' } }
}

function wrongSummary(doc) {
  if (!doc) return null
  return {
    id: String(doc._id),
    relPath: doc.relPath || String(doc._id),
    type: 'wrong',
    student: doc.student || '',
    grade: doc.grade || doc.meta?.grade || '',
    date: doc.date || '',
    topic: doc.topic || '未分类',
    point: doc.point || '',
    cause: doc.cause || '待确认',
    difficulty: doc.difficulty || '未标定',
    status: doc.status || '待分析',
  }
}

function similarSummary(doc, wrongMap = new Map()) {
  const relatedWrongIds = Array.isArray(doc.relatedWrongIds) ? doc.relatedWrongIds.map(String) : []
  return {
    id: String(doc._id),
    relPath: doc.relPath || String(doc._id),
    type: 'similar',
    kind: 'similar',
    student: doc.student || '',
    studentName: doc.student || '',
    grade: doc.grade || doc.meta?.grade || '',
    date: doc.date || '',
    topicId: doc.topicId || doc.meta?.topic_id || '',
    topic: doc.topic || '未分类',
    point: doc.point || '',
    cause: doc.cause || '待分析',
    difficulty: doc.difficulty || '未标定',
    status: doc.status || '待分析',
    reviewCount: Math.max(0, Number(doc.reviewCount || 0)),
    tags: Array.isArray(doc.tags) ? doc.tags : (Array.isArray(doc.meta?.tags) ? doc.meta.tags : []),
    source: doc.source || doc.meta?.source || '',
    question: doc.question || '',
    answer: doc.answer || '',
    analysis: doc.analysis || '',
    similarity: doc.similarity || '',
    relatedWrongIds,
    relatedWrongs: relatedWrongIds.map(id => wrongSummary(wrongMap.get(id))).filter(Boolean),
  }
}

function similarForCard(doc) {
  return {
    ...similarSummary(doc),
    name: doc.question
      ? `${doc.topic || '同类型题'}：${String(doc.question).replace(/\s+/g, ' ').slice(0, 40)}`
      : '同类型题',
    body: doc.body || '',
    images: Array.isArray(doc.images) ? doc.images : [],
    dir: doc.dir || '',
    meta: { ...(doc.meta || {}), type: 'similar' },
  }
}

function buildSimilarDocument(id, record, options = {}) {
  const date = options.date || new Date().toLocaleDateString('sv-SE')
  const grade = options.grade || record.grade || options.source?.grade || options.source?.meta?.grade || ''
  const student = options.student !== undefined ? String(options.student || '') : String(record.student || '')
  const tags = normalizeTags(record.tags)
  const meta = {
    type: 'similar',
    student,
    grade,
    date,
    topic_id: record.topicId || '',
    topic: record.topic || '未分类',
    point: record.point || '',
    cause: record.cause || '待分析',
    source: record.source || '同类型题',
    difficulty: record.difficulty || '中',
    status: record.status || '已分析',
    tags,
    review_count: String(Math.max(0, Number(record.reviewCount) || 0)),
    created_at: new Date().toISOString(),
    ...(options.meta || {}),
  }
  return {
    _id: id,
    relPath: id,
    ...record,
    type: 'similar',
    student,
    grade,
    date,
    dir: '',
    reviewCount: Math.max(0, Number(record.reviewCount) || 0),
    meta,
    createdAt: new Date(),
    ...(options.extra || {}),
  }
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
  const students = await workspaceCollection('students').find({}).toArray()
  const cardDocs = await workspaceCollection('cards').find({}).toArray()
  const wrongDocs = cardDocs.filter(card => !isSimilarCard(card) && !isNonQuestionCardDoc(card))
  const similarDocs = cardDocs.filter(isSimilarCard)
  const wrongMap = new Map(wrongDocs.map(card => [String(card._id), card]))
  const similarQuestions = similarDocs
    .slice()
    .sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')))
    .map(card => similarSummary(card, wrongMap))
  const allCards = []
  const byStudent = students.map(student => {
    const studentWrongDocs = wrongDocs.filter(card => card.student === student.name)
    const wrongIds = new Set(studentWrongDocs.map(card => String(card._id)))
    const cards = studentWrongDocs.map(card => ({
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
    const similar = similarQuestions.filter(item => item.relatedWrongIds.some(id => wrongIds.has(id)))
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
      similar: similarQuestions.length,
    },
    topics: sortedEntries(topics, 8),
    causes: sortedEntries(causes, 8),
    trend,
    students: byStudent,
    similarQuestions,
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
  if (await workspaceCollection('students').findOne({ name })) throw new Error(`学生「${name}」已经存在`)
  const student = {
    ...(currentOwnerId() ? { _id: `${currentOwnerId()}:${name}` } : {}),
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
  const result = await workspaceCollection('students').insertOne(student)
  return { ...student, _id: undefined, id: String(result.insertedId) }
}

export async function mongoUpdateStudent(input) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const name = String(input.name || '').trim()
  const grade = String(input.grade || '').trim()
  if (!name || !grade) throw new Error('缺少学生姓名或新年级')
  const student = await workspaceCollection('students').findOne({ name })
  if (!student) throw new Error('找不到这个学生')
  await workspaceCollection('students').updateOne(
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
  if (!await workspaceCollection('students').findOne({ name: student })) throw new Error(`学生「${student}」不存在，先新增学生`)
  const id = `mongo_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const date = new Date().toLocaleDateString('sv-SE')
  const topic = String(payload.topic || payload.customTopic || '未分类').trim() || '未分类'
  const point = String(payload.point || '').trim()
  const cause = String(payload.cause || '待分析').trim() || '待分析'
  const answer = String(payload.correctAnswer || payload.answer || '').trim()
  const analysis = String(payload.analysis || '').trim()
  const notes = String(payload.notes || '').trim()
  const tags = normalizeTags(payload.tags)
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
    type: 'wrong',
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
  await workspaceCollection('cards').insertOne(card)
  state.cards += 1
  return { path: id, image: '', date }
}

export async function mongoUpdateCard(payload) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const path = String(payload.path || '').trim()
  if (!path) throw new Error('缺少题卡 path')
  const card = await workspaceCollection('cards').findOne({ _id: path })
  if (!card) throw new Error('找不到这张题卡')
  const fields = {}
  for (const key of ['topic', 'point', 'cause', 'difficulty', 'status']) {
    if (payload[key] !== undefined) fields[key] = String(payload[key] || '').trim()
  }
  if (fields.topic !== undefined && !fields.topic) fields.topic = '未分类'
  if (fields.cause !== undefined && !fields.cause) fields.cause = '待分析'
  if (fields.difficulty !== undefined && !['易', '中', '难'].includes(fields.difficulty)) fields.difficulty = '中'
  if (fields.status !== undefined) fields.status = ['已分析', '拓展'].includes(fields.status) ? '已分析' : '待分析'
  if (payload.body !== undefined) fields.body = String(payload.body || '')
  let similarCoreChanged = false
  if (isSimilarCard(card)) {
    for (const key of ['question', 'answer', 'analysis']) {
      if (payload[key] !== undefined) {
        fields[key] = String(payload[key] || '')
        similarCoreChanged = true
      }
    }
    if (similarCoreChanged && payload.body === undefined) {
      fields.body = buildSimilarBody({
        question: fields.question !== undefined ? fields.question : (card.question || ''),
        answer: fields.answer !== undefined ? fields.answer : (card.answer || ''),
        analysis: fields.analysis !== undefined ? fields.analysis : (card.analysis || ''),
        similarity: card.similarity || '',
        source: card.source || card.meta?.source || '',
        notes: card.notes || '',
      })
    }
  }
  if (payload.tags !== undefined) {
    fields.tags = normalizeTags(payload.tags)
  }
  if (payload.relatedWrongIds !== undefined && isSimilarCard(card)) {
    const rawIds = Array.isArray(payload.relatedWrongIds)
      ? payload.relatedWrongIds
      : String(payload.relatedWrongIds || '').split(',')
    const ids = [...new Set(rawIds.map(id => String(id || '').trim()).filter(Boolean))]
    const valid = ids.length
      ? await workspaceCollection('cards').find(wrongCardFilter({ _id: { $in: ids } }), { projection: { _id: 1 } }).toArray()
      : []
    fields.relatedWrongIds = valid.map(card => String(card._id))
  }
  if (payload.topicId !== undefined) fields.topicId = String(payload.topicId || '')
  fields.updatedAt = new Date()
  const metaPatch = {}
  for (const [key, value] of Object.entries(fields)) {
    if (['topic', 'point', 'cause', 'difficulty', 'status', 'tags'].includes(key)) metaPatch[key === 'status' ? 'status' : key] = value
  }
  if (payload.body !== undefined || similarCoreChanged) metaPatch.updated_at = new Date().toISOString()
  await workspaceCollection('cards').updateOne({ _id: path }, {
    $set: {
      ...fields,
      ...(Object.keys(metaPatch).length ? { meta: { ...(card.meta || {}), ...metaPatch } } : {}),
    },
  })
  return { path }
}

async function incrementReviewCounts(filter) {
  await workspaceCollection('cards').updateMany(filter, { $inc: { reviewCount: 1 } })
  const rows = await workspaceCollection('cards').find(filter, { _id: 1, reviewCount: 1 }).toArray()
  if (!rows.length) return
  const now = new Date()
  await workspaceCollection('cards').bulkWrite(rows.map(card => ({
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
  const card = await workspaceCollection('cards').findOne({ $or: [{ _id: key }, { relPath: key }] })
  if (!card) throw new Error('找不到这张题卡')
  const next = Math.max(0, Math.max(0, Number(card.reviewCount || 0)) + delta)
  await workspaceCollection('cards').updateOne({ _id: card._id }, {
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
  const studentDoc = await workspaceCollection('students').findOne({ name: student })
  const rows = await workspaceCollection('cards').find(wrongCardFilter({ student })).sort({ date: -1 }).toArray()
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
  return workspaceCollection('documents').find(query, options.content ? {} : { content: 0 }).sort({ updatedAt: -1 }).toArray()
}

export async function mongoListReports() {
  if (!state.ready) return []
  return workspaceCollection('documents').find({ type: '学习报告' }).sort({ updatedAt: -1 }).toArray()
}

export async function mongoDeleteReport(id) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const reportId = String(id || '').trim()
  if (!reportId) throw new Error('缺少报告编号')
  const result = await workspaceCollection('documents').deleteOne({ _id: reportId, type: '学习报告' })
  if (!result.deletedCount) throw new Error('找不到这份报告')
  return { id: reportId }
}

export async function mongoSaveReport(payload = {}) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const student = String(payload.student || '').trim()
  if (!student) throw new Error('缺少报告所属学生')
  if (!await workspaceCollection('students').findOne({ name: student })) throw new Error(`学生「${student}」不存在`)
  if (!payload.result || typeof payload.result !== 'object' || Array.isArray(payload.result)) throw new Error('缺少报告内容')
  const now = new Date().toISOString()
  const requestedId = String(payload.id || '').trim()
  let id = requestedId || `report_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  let createdAt = now
  if (requestedId) {
    const existing = await workspaceCollection('documents').findOne({ _id: requestedId, type: '学习报告' })
    if (!existing) throw new Error('找不到要更新的报告')
    createdAt = existing.createdAt || now
  }
  const result = payload.result
  const resultPeriod = result.period && typeof result.period === 'object' ? result.period : {}
  const doc = {
    _id: id,
    type: '学习报告',
    kind: 'learning_report',
    student,
    title: String(result.title || payload.title || '学习报告').trim() || '学习报告',
    range: String(payload.range || '30'),
    count: Math.max(0, Number(payload.count) || 0),
    cardIds: Array.isArray(payload.cardIds) ? [...new Set(payload.cardIds.map(item => String(item || '').trim()).filter(Boolean))] : [],
    period: {
      start: String(payload.start ?? resultPeriod.start ?? ''),
      end: String(payload.end ?? resultPeriod.end ?? ''),
    },
    data: result,
    path: `${student}/学习报告/${id}`,
    createdAt,
    updatedAt: now,
  }
  await workspaceCollection('documents').updateOne({ _id: id }, { $set: doc }, { upsert: true })
  return doc
}

function profileAnalysisDateLabel(value) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const pick = type => parts.find(part => part.type === type)?.value || ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

function profileAnalysisConfidenceLabel(value) {
  const raw = String(value || '').trim().toLowerCase()
  return {
    high: '高', medium: '中', low: '低',
    高: '高', 中: '中', 低: '低',
  }[raw] || '中'
}

function defaultProfileAnalysisTitle(student, confidence, createdAt) {
  const date = profileAnalysisDateLabel(createdAt)
  return [date, `置信度${profileAnalysisConfidenceLabel(confidence)}`, String(student || '').trim()].filter(Boolean).join(' · ')
}

function previousProfileAnalysisTitle(student, confidence, createdAt) {
  const date = profileAnalysisDateLabel(createdAt)
  return [date, profileAnalysisConfidenceLabel(confidence), String(student || '').trim()].filter(Boolean).join(' · ')
}

async function backfillProfileAnalysisTitles() {
  if (!state.ready || !db) return 0
  const docs = await workspaceCollection('documents').find({ type: '学生画像分析' }).toArray()
  let updated = 0
  for (const doc of docs) {
    if (doc.titleCustomized) continue
    const summary = String(doc.summary || doc.result?.summary || '').trim()
    const oldTitle = String(doc.title || '').trim()
    const oldDefault = summary ? summary.slice(0, 120) : 'AI 画像分析'
    const confidence = doc.confidence || doc.result?.confidence
    const title = defaultProfileAnalysisTitle(doc.student, confidence, doc.createdAt)
    const previousDefault = previousProfileAnalysisTitle(doc.student, confidence, doc.createdAt)
    const recognizableDefault = !oldTitle || oldTitle === oldDefault || oldTitle === 'AI 画像分析' || oldTitle === previousDefault
    if (!recognizableDefault) continue
    if (!title || title === oldTitle) continue
    await workspaceCollection('documents').updateOne(
      { _id: doc._id, type: '学生画像分析' },
      { $set: { title, titleCustomized: false } },
    )
    updated += 1
  }
  return updated
}

export async function mongoListProfileAnalyses(student) {
  if (!state.ready) return []
  const name = String(student || '').trim()
  if (!name) throw new Error('缺少学生姓名')
  return workspaceCollection('documents').find({ type: '学生画像分析', student: name }).sort({ createdAt: -1 }).toArray()
}

export async function mongoSaveProfileAnalysis(payload = {}) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const student = String(payload.student || '').trim()
  if (!student) throw new Error('缺少画像所属学生')
  if (!await workspaceCollection('students').findOne({ name: student })) throw new Error(`学生「${student}」不存在`)
  const result = payload.result
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('缺少画像分析内容')
  const now = new Date().toISOString()
  const id = `profile_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const snapshot = payload.snapshot && typeof payload.snapshot === 'object' && !Array.isArray(payload.snapshot) ? payload.snapshot : {}
  const summary = String(result.summary || '').trim()
  const customTitle = Array.from(String(payload.title || '').trim()).slice(0, 120).join('').trim()
  const doc = {
    _id: id,
    type: '学生画像分析',
    kind: 'student_profile_analysis',
    student,
    grade: String(payload.grade || snapshot.grade || '').trim(),
    title: customTitle || defaultProfileAnalysisTitle(student, result.confidence, now),
    titleCustomized: Boolean(customTitle),
    summary,
    confidence: String(result.confidence || '').trim(),
    model: String(payload.model || '').trim(),
    snapshot: {
      count: Math.max(0, Number(snapshot.count) || 0),
      unanalyzed: Math.max(0, Number(snapshot.unanalyzed) || 0),
      reviewTotal: Math.max(0, Number(snapshot.reviewTotal) || 0),
    },
    result,
    path: `${student}/画像分析/${id}`,
    createdAt: now,
    updatedAt: now,
  }
  await workspaceCollection('documents').insertOne(doc)
  return doc
}

export async function mongoUpdateProfileAnalysis(payload = {}) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const id = String(payload.id || '').trim()
  if (!id) throw new Error('缺少画像分析编号')
  const existing = await workspaceCollection('documents').findOne({ _id: id, type: '学生画像分析' })
  if (!existing) throw new Error('找不到这份画像分析')
  const hasResult = payload.result !== undefined
  const hasTitle = payload.title !== undefined
  if (!hasResult && !hasTitle) throw new Error('缺少要修改的内容')
  const update = { updatedAt: new Date().toISOString() }
  if (hasResult) {
    const result = payload.result
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('缺少画像分析内容')
    update.result = result
    update.summary = String(result.summary || '').trim()
    update.confidence = String(result.confidence || '').trim()
    if (!existing.titleCustomized) {
      update.title = defaultProfileAnalysisTitle(existing.student, update.confidence, existing.createdAt)
    } else if (!hasTitle) {
      update.title = existing.title || defaultProfileAnalysisTitle(existing.student, update.confidence, existing.createdAt)
    }
  }
  if (hasTitle) {
    const title = Array.from(String(payload.title || '').trim()).slice(0, 120).join('').trim()
    if (!title) throw new Error('分析名称不能为空')
    update.title = title
    update.titleCustomized = true
  }
  await workspaceCollection('documents').updateOne({ _id: id, type: '学生画像分析' }, { $set: update })
  return { ...existing, ...update }
}

export async function mongoDeleteProfileAnalysis(id) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const analysisId = String(id || '').trim()
  if (!analysisId) throw new Error('缺少画像分析编号')
  const result = await workspaceCollection('documents').deleteOne({ _id: analysisId, type: '学生画像分析' })
  if (!result.deletedCount) throw new Error('找不到这份画像分析')
  return { id: analysisId }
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
  await workspaceCollection('papers').insertOne(doc)
  return doc
}

export async function mongoListPapers() {
  if (!state.ready) return []
  const rows = await workspaceCollection('papers').find({}).sort({ createdAt: -1 }).toArray()
  return rows.map(row => ({ ...row, path: row._id }))
}

export async function mongoDeletePaper(id) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const paperId = String(id || '').trim()
  if (!paperId) throw new Error('缺少试卷编号')
  const result = await workspaceCollection('papers').deleteOne({ _id: paperId })
  if (!result.deletedCount) throw new Error('找不到这份试卷')
  return { id: paperId }
}

export async function mongoRecordPaperResults(paperId, results) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  const paper = await workspaceCollection('papers').findOne({ _id: paperId })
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
  await workspaceCollection('papers').updateOne({ _id: paperId }, { $set: { completedAt, results: rows } })
  return {
    path: paperId,
    completedAt,
    updatedFiles: [...reviewed],
    results: rows,
  }
}

export async function mongoGetCardDoc(path) {
  if (!state.ready) return null
  const id = String(path || '').trim()
  if (!id) return null
  return workspaceCollection('cards').findOne({ $or: [{ _id: id }, { relPath: id }] })
}

export async function mongoSaveSimilarItems(items, sourcePath = '', options = {}) {
  if (!state.ready) throw new Error('MongoDB 未连接')
  if (!Array.isArray(items) || !items.length) throw new Error('请先选择要写入题库的同类型题')
  const source = sourcePath
    ? await workspaceCollection('cards').findOne({ $or: [{ _id: sourcePath }, { relPath: sourcePath }] })
    : null
  if (sourcePath && !source) throw new Error('找不到原错题')
  if (source && isSimilarCard(source)) throw new Error('只能从错题寻找同类型题')
  const studentName = String(options.student || '').trim()
  let studentDoc = null
  if (studentName) {
    studentDoc = await workspaceCollection('students').findOne({ name: studentName })
    if (!studentDoc) throw new Error(`学生「${studentName}」不存在，先新增学生`)
  }
  const grade = studentDoc?.grade || String(options.grade || '').trim() || source?.grade || source?.meta?.grade || ''

  const allIds = new Set()
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    if (Array.isArray(item.relatedWrongIds)) {
      for (const id of item.relatedWrongIds) {
        const value = String(id || '').trim()
        if (value) allIds.add(value)
      }
    }
  }
  if (source) allIds.add(String(source._id))
  const wrongDocs = allIds.size
    ? await workspaceCollection('cards').find(wrongCardFilter({ _id: { $in: [...allIds] } })).toArray()
    : []
  const wrongMap = new Map(wrongDocs.map(doc => [String(doc._id), doc]))
  const validIds = new Set(wrongMap.keys())
  const saved = []
  let created = 0
  let merged = 0

  for (const raw of items) {
    const record = normalizeSimilarItem(raw, { sourceId: source?._id ? String(source._id) : '', source: source || undefined })
    if (!record) throw new Error('有一条同类型题缺少题目文字或图片')
    record.relatedWrongIds = [...new Set(record.relatedWrongIds.map(String).filter(id => validIds.has(id)))]
    record.dedupeKey = similarDedupeKey(record)

    const existing = await workspaceCollection('cards').findOne({ type: 'similar', dedupeKey: record.dedupeKey })
    if (existing) {
      const oldIds = Array.isArray(existing.relatedWrongIds) ? existing.relatedWrongIds.map(String) : []
      const nextIds = [...new Set([...oldIds, ...record.relatedWrongIds])]
      if (nextIds.length !== oldIds.length) {
        await workspaceCollection('cards').updateOne(
          { _id: existing._id },
          { $set: { relatedWrongIds: nextIds, updatedAt: new Date() } },
        )
      }
      saved.push({ ...existing, relatedWrongIds: nextIds })
      merged += 1
      continue
    }

    const id = `similar_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`
    const doc = buildSimilarDocument(id, record, {
      source: source || {},
      grade,
      ...(options.student !== undefined ? { student: studentName } : {}),
    })
    await workspaceCollection('cards').insertOne(doc)
    state.cards += 1
    saved.push(doc)
    created += 1
  }

  return {
    items: saved.map(doc => similarSummary(doc, wrongMap)),
    created,
    merged,
  }
}

export async function migrateEmbeddedSimilars() {
  if (!state.ready || !db) return { migrated: 0 }
  const parents = await workspaceCollection('cards').find({ 'similar.0': { $exists: true } }).toArray()
  let migrated = 0
  for (const parent of parents) {
    const parentId = String(parent._id)
    const embeddedList = Array.isArray(parent.similar) ? parent.similar : []
    for (const [embeddedIndex, embedded] of embeddedList.entries()) {
      const candidates = parseLegacySimilarCandidates(embedded?.body || '')
      for (const [index, candidate] of candidates.entries()) {
        const legacyKey = `${parentId}|${embedded.relPath || embedded.name || embeddedIndex}|${index}`
        const id = `similar_legacy_${crypto.createHash('sha1').update(legacyKey).digest('hex').slice(0, 20)}`
        const existing = await workspaceCollection('cards').findOne({ _id: id })
        if (existing) {
          const oldIds = Array.isArray(existing.relatedWrongIds) ? existing.relatedWrongIds.map(String) : []
          if (!oldIds.includes(parentId)) {
            await workspaceCollection('cards').updateOne(
              { _id: id },
              { $set: { relatedWrongIds: [...new Set([...oldIds, parentId])], updatedAt: new Date() } },
            )
          }
          continue
        }
        const record = normalizeSimilarItem({
          ...candidate,
          topic: parent.topic,
          topicId: parent.topicId || parent.meta?.topic_id || '',
          point: parent.point,
          cause: parent.cause,
          difficulty: candidate.difficulty || parent.difficulty,
          source: candidate.source || '历史同类型题',
          relatedWrongIds: [parentId],
          reviewCount: embedded?.meta?.review_count,
          status: embedded?.meta?.status === '已分析' ? '已分析' : '待分析',
          tags: embedded?.meta?.tags || [],
          images: embedded?.images || [],
        }, { sourceId: parentId, source: parent })
        if (!record) continue
        record.dedupeKey = similarDedupeKey(record)
        const duplicate = await workspaceCollection('cards').findOne({ type: 'similar', dedupeKey: record.dedupeKey })
        if (duplicate) {
          const oldIds = Array.isArray(duplicate.relatedWrongIds) ? duplicate.relatedWrongIds.map(String) : []
          if (!oldIds.includes(parentId)) {
            await workspaceCollection('cards').updateOne(
              { _id: duplicate._id },
              { $set: { relatedWrongIds: [...new Set([...oldIds, parentId])], updatedAt: new Date() } },
            )
          }
          continue
        }
        const doc = buildSimilarDocument(id, record, {
          source: parent,
          student: embedded?.meta?.student || parent.student || '',
          date: embedded?.meta?.date || parent.date,
          extra: { legacyKey },
        })
        await workspaceCollection('cards').insertOne(doc)
        migrated += 1
      }
    }
  }
  if (migrated) state.cards = await workspaceCollection('cards').estimatedDocumentCount()
  return { migrated }
}

async function normalizeLegacyCardStatuses() {
  if (!state.ready || !db) return { normalized: 0 }
  const docs = await workspaceCollection('cards').find({ status: { $nin: ['待分析', '已分析'] } }).toArray()
  let normalized = 0
  for (const card of docs) {
    const next = card.status === '已分析' || card.status === '拓展' ? '已分析' : '待分析'
    const patch = { status: next, updatedAt: new Date() }
    if (card.meta && typeof card.meta === 'object') patch['meta.status'] = next
    await workspaceCollection('cards').updateOne({ _id: card._id }, { $set: patch })
    normalized += 1
  }
  return { normalized }
}

export async function claimUnownedData(ownerId) {
  if (!state.ready || !db) return 0
  const oid = String(ownerId || '').trim()
  if (!oid) return 0
  let claimed = 0
  for (const name of ['students', 'cards', 'papers', 'documents', 'snapshots']) {
    const result = await db.collection(name).updateMany(
      { $or: [{ ownerId: { $exists: false } }, { ownerId: null }, { ownerId: '' }] },
      { $set: { ownerId: oid } },
    )
    claimed += result.modifiedCount || 0
  }
  return claimed
}

export async function readMongoCard(relPath) {
  if (!state.ready) return null
  const card = await workspaceCollection('cards').findOne({ $or: [{ _id: relPath }, { relPath }] })
  if (!card) return null
  const copy = { ...card }
  delete copy._id
  delete copy.syncedAt
  if (isSimilarCard(card)) {
    const ids = Array.isArray(card.relatedWrongIds) ? card.relatedWrongIds.map(String) : []
    const wrongs = ids.length
      ? await workspaceCollection('cards').find(wrongCardFilter({ _id: { $in: ids } })).toArray()
      : []
    copy.relatedWrongIds = wrongs.map(doc => String(doc._id))
    copy.relatedWrongs = wrongs.map(wrongSummary)
    copy.similar = []
  } else {
    const similarDocs = await workspaceCollection('cards')
      .find({ type: 'similar', relatedWrongIds: card._id })
      .sort({ date: -1, createdAt: -1 })
      .toArray()
    copy.similar = similarDocs.length ? similarDocs.map(similarForCard) : (card.similar || [])
  }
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
