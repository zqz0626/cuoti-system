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
    if (process.env.CUOTI_MONGO_AUTOSYNC !== '0') {
      await syncFromFiles()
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
        grade: student.grade || '',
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

export async function readMongoDashboard() {
  if (!state.ready) return null
  const snapshot = await db.collection('snapshots').findOne({ _id: 'dashboard' })
  return snapshot?.data || null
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
