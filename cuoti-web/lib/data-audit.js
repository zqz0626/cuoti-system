import crypto from 'node:crypto'
import { mongoDatabase } from './mongo-store.js'

const DATA_COLLECTIONS = ['students', 'cards', 'papers', 'documents', 'snapshots']

function stripOwner(doc) {
  const { ownerId, ...rest } = doc || {}
  return rest
}

export async function logDataAuditEvent(event, actor, details = {}) {
  try {
    const db = mongoDatabase()
    if (!db) return
    await db.collection('data_audit_log').insertOne({
      event: String(event || 'unknown'),
      actorId: actor?.id || '',
      actorAccountId: actor?.accountId ?? null,
      actorDisplayName: actor?.displayName || '',
      details: details && typeof details === 'object' ? details : {},
      at: new Date(),
    })
  } catch {}
}

export async function listDataAuditLog(limit = 50) {
  const db = mongoDatabase()
  if (!db) return []
  const max = Math.max(1, Math.min(200, Number(limit) || 50))
  return db.collection('data_audit_log').find({}).sort({ at: -1 }).limit(max).toArray()
}

export async function archiveAndDeleteWorkspace(targetUser, actor) {
  const db = mongoDatabase()
  if (!db) throw new Error('MongoDB 未连接，无法归档账号数据')
  if (!targetUser?.id) throw new Error('缺少要归档的账号')
  const ownerId = targetUser.id
  const archiveId = `audit_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
  const counts = {}
  const now = new Date()
  try {
    for (const name of DATA_COLLECTIONS) {
      const docs = await db.collection(name).find({ ownerId }).toArray()
      counts[name] = docs.length
      if (!docs.length) continue
      const records = docs.map(doc => ({
        archiveId,
        collection: name,
        originalId: doc._id ?? null,
        data: stripOwner(doc),
        createdAt: now,
      }))
      for (let i = 0; i < records.length; i += 200) {
        await db.collection('data_audit_records').insertMany(records.slice(i, i + 200), { ordered: true })
      }
    }
    const totalRecords = Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0)
    await db.collection('data_audits').insertOne({
      _id: archiveId,
      type: 'account_deleted',
      hostOwnerId: actor?.id || '',
      hostAccountId: actor?.accountId ?? null,
      hostDisplayName: actor?.displayName || '',
      targetOwnerId: targetUser.id,
      targetAccountId: targetUser.accountId ?? null,
      targetDisplayName: targetUser.displayName || '',
      targetEmail: targetUser.email || '',
      counts,
      totalRecords,
      createdAt: now,
    })
  } catch (error) {
    try { await db.collection('data_audit_records').deleteMany({ archiveId }) } catch {}
    try { await db.collection('data_audits').deleteOne({ _id: archiveId }) } catch {}
    throw error
  }
  for (const name of DATA_COLLECTIONS) {
    await db.collection(name).deleteMany({ ownerId })
  }
  try { await db.collection('data_audits').updateOne({ _id: archiveId }, { $set: { dataDeletedAt: new Date() } }) } catch {}
  await logDataAuditEvent('account_deleted_archive', actor, {
    archiveId,
    targetAccountId: targetUser.accountId ?? null,
    targetDisplayName: targetUser.displayName || '',
    counts,
  })
  return { archiveId, counts, totalRecords: Object.values(counts).reduce((sum, value) => sum + Number(value || 0), 0) }
}

export async function listDataAudits() {
  const db = mongoDatabase()
  if (!db) return []
  return db.collection('data_audits').find({ type: 'account_deleted' }).sort({ createdAt: -1 }).toArray()
}

function cardPreview(doc) {
  const text = String(doc.question || doc.body || '').replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim()
  return {
    originalId: String(doc._id || ''),
    student: doc.student || '',
    date: doc.date || '',
    type: doc.type === 'similar' ? 'similar' : 'wrong',
    topic: doc.topic || '',
    point: doc.point || '',
    cause: doc.cause || '',
    difficulty: doc.difficulty || '',
    status: doc.status || '',
    text: text.slice(0, 140),
    imageCount: Array.isArray(doc.images) ? doc.images.length : 0,
  }
}

export async function getDataAudit(archiveId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(archiveId || '').trim()
  if (!id) return null
  const meta = await db.collection('data_audits').findOne({ _id: id, type: 'account_deleted' })
  if (!meta) return null
  const records = await db.collection('data_audit_records').find({ archiveId: id }).toArray()
  const by = name => records.filter(record => record.collection === name).map(record => record.data || {})
  const students = by('students').map(doc => ({
    name: doc.name || '',
    grade: doc.grade || '',
    group: doc.group || doc.class_name || '',
    createdAt: doc.created_at || doc.createdAt || '',
  })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  const cards = by('cards').map(cardPreview).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  const papers = by('papers').map(doc => ({
    title: doc.title || '未命名组卷',
    student: doc.student || '',
    date: doc.date || '',
    itemCount: Array.isArray(doc.items) ? doc.items.length : 0,
  }))
  const documents = by('documents').map(doc => ({
    title: doc.title || doc.type || '未命名文档',
    type: doc.type || '',
    student: doc.student || '',
    createdAt: doc.createdAt || doc.created_at || '',
  })).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return {
    ...meta,
    preview: { students, cards, papers, documents },
  }
}

async function ownerCountMap(db, collection, match = {}) {
  const pipeline = []
  if (match && Object.keys(match).length) pipeline.push({ $match: match })
  pipeline.push({ $group: { _id: '$ownerId', count: { $sum: 1 } } })
  const rows = await db.collection(collection).aggregate(pipeline).toArray()
  return new Map(rows.map(row => [String(row._id || ''), Number(row.count) || 0]))
}

function auditAccountSummary(user, counts) {
  return {
    id: String(user.id || ''),
    accountId: Number.isSafeInteger(user.accountId) ? user.accountId : null,
    displayName: user.displayName || user.username || '未命名账号',
    email: user.email || '',
    status: user.status || 'active',
    createdAt: user.createdAt || '',
    lastLoginAt: user.lastLoginAt || '',
    counts,
  }
}

export async function listAccountAuditSummaries() {
  const db = mongoDatabase()
  if (!db) return []
  const [users, students, cards, similarCards, papers, documents, reports, profiles, importedFiles, snapshots] = await Promise.all([
    db.collection('users').find({}).toArray(),
    ownerCountMap(db, 'students'),
    ownerCountMap(db, 'cards'),
    ownerCountMap(db, 'cards', { type: 'similar' }),
    ownerCountMap(db, 'papers'),
    ownerCountMap(db, 'documents'),
    ownerCountMap(db, 'documents', { type: '学习报告' }),
    ownerCountMap(db, 'documents', { type: '学生画像分析' }),
    ownerCountMap(db, 'imported_files'),
    ownerCountMap(db, 'snapshots'),
  ])
  return users
    .sort((a, b) => (Number(a.accountId ?? Number.MAX_SAFE_INTEGER) - Number(b.accountId ?? Number.MAX_SAFE_INTEGER)) || String(a.displayName || '').localeCompare(String(b.displayName || ''), 'zh-CN'))
    .map(user => {
      const id = String(user.id || '')
      const get = map => map.get(id) || 0
      const allCards = get(cards)
      const similar = get(similarCards)
      return auditAccountSummary(user, {
        students: get(students),
        cards: allCards,
        wrongCards: Math.max(0, allCards - similar),
        similarCards: similar,
        papers: get(papers),
        reports: get(reports),
        profiles: get(profiles),
        documents: get(documents),
        importedFiles: get(importedFiles),
        snapshots: get(snapshots),
      })
    })
}

export async function getAccountAudit(ownerId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(ownerId || '').trim()
  if (!id) return null
  const user = await db.collection('users').findOne({ id })
  if (!user) return null
  const [students, cards, papers, documents, importedFiles, snapshots] = await Promise.all([
    db.collection('students').find({ ownerId: id }).sort({ name: 1 }).toArray(),
    db.collection('cards').find({ ownerId: id }).sort({ date: -1, createdAt: -1 }).toArray(),
    db.collection('papers').find({ ownerId: id }).sort({ createdAt: -1 }).toArray(),
    db.collection('documents').find({ ownerId: id }).sort({ updatedAt: -1, createdAt: -1 }).toArray(),
    db.collection('imported_files').find({ ownerId: id }, { projection: { data: 0 } }).sort({ createdAt: -1 }).toArray(),
    db.collection('snapshots').countDocuments({ ownerId: id }),
  ])
  const preview = {
    students: students.map(doc => ({
      name: doc.name || '',
      grade: doc.grade || '',
      group: doc.group || doc.class_name || '',
      createdAt: doc.created_at || doc.createdAt || '',
    })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    cards: cards.map(cardPreview).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    papers: papers.map(doc => ({
      title: doc.title || '未命名组卷',
      student: doc.student || '',
      date: doc.date || '',
      itemCount: Array.isArray(doc.items) ? doc.items.length : 0,
    })),
    documents: documents.map(doc => ({
      title: doc.title || doc.type || '未命名文档',
      type: doc.type || '',
      student: doc.student || '',
      createdAt: doc.createdAt || doc.created_at || '',
    })),
    importedFiles: importedFiles.map(file => ({
      kind: file.kind || '',
      name: file.name || '',
      title: file.title || '',
      student: file.student || '',
      createdAt: file.createdAt || '',
    })),
  }
  const similarCards = cards.filter(card => card.type === 'similar').length
  return {
    ...auditAccountSummary(user, {
      students: students.length,
      cards: cards.length,
      wrongCards: Math.max(0, cards.length - similarCards),
      similarCards,
      papers: papers.length,
      reports: documents.filter(doc => doc.type === '学习报告').length,
      profiles: documents.filter(doc => doc.type === '学生画像分析').length,
      documents: documents.length,
      importedFiles: importedFiles.length,
      snapshots,
    }),
    preview,
  }
}
