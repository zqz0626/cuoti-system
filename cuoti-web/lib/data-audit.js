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
