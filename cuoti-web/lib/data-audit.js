import crypto from 'node:crypto'
import { mongoDatabase } from './mongo-store.js'
import { getAccountAiAuditSummary } from './ai-config.js'
import { ObjectId } from 'mongodb'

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

async function authorCountMap(db, collection) {
  const rows = await db.collection(collection).aggregate([
    { $group: { _id: '$authorId', count: { $sum: 1 } } },
  ]).toArray()
  return new Map(rows.map(row => [String(row._id || ''), Number(row.count) || 0]))
}

function auditAccountSummary(user, counts) {
  return {
    id: String(user.id || ''),
    accountId: Number.isSafeInteger(user.accountId) ? user.accountId : null,
    displayName: user.displayName || user.username || '未命名账号',
    email: user.email || '',
    role: user.role === 'super_admin' ? 'super_admin' : 'user',
    status: user.status || 'active',
    createdAt: user.createdAt || '',
    lastLoginAt: user.lastLoginAt || '',
    counts,
  }
}

export async function listAccountAuditSummaries() {
  const db = mongoDatabase()
  if (!db) return []
  const [users, students, cards, similarCards, papers, documents, reports, profiles, importedFiles, snapshots, communityPosts, communityComments] = await Promise.all([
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
    authorCountMap(db, 'community_posts'),
    authorCountMap(db, 'community_comments'),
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
        communityPosts: get(communityPosts),
        communityComments: get(communityComments),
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

/* ---------- detailed data audit (accounts, archives, logs) ---------- */

function auditPage(params = {}, defaultSize = 10) {
  const pageSize = Math.min(100, Math.max(5, Number(params.pageSize) || defaultSize))
  const page = Math.max(1, Number(params.page) || 1)
  return { page, pageSize }
}

function auditPaged(items, total, pageState) {
  return { items, total, page: pageState.page, pageSize: pageState.pageSize, totalPages: Math.max(1, Math.ceil(total / pageState.pageSize)) }
}

function auditIso(value) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : String(value)
}

function auditRegex(value, flags = 'i') {
  return new RegExp(String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
}

function auditUnique(values = []) {
  return [...new Set(values.map(value => String(value ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

async function auditDistinct(collection, field, match) {
  try { return auditUnique(await db_collection(collection).distinct(field, match)) } catch { return [] }
}

function db_collection(name) {
  const value = mongoDatabase()
  if (!value) throw new Error('MongoDB 未连接')
  return value.collection(name)
}

function auditClip(value, max = 180) {
  const text = String(value ?? '').replace(/[#>*_`\[\]()!-]/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function auditPlainPreview(value, max = 180) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return auditClip(value, max)
  try { return auditClip(JSON.stringify(value), max) } catch { return '' }
}

function auditDocPreview(doc = {}) {
  const text = doc.content || doc.summary || doc.result?.summary || doc.data?.summary || doc.result || doc.data || doc.body || ''
  return auditPlainPreview(text, 180)
}

function auditCardSummary(doc) {
  const base = cardPreview(doc)
  return {
    ...base,
    id: String(doc._id || ''),
    reviewCount: Number(doc.reviewCount) || 0,
    tags: Array.isArray(doc.tags) ? doc.tags : [],
    source: doc.source || '',
    hasQuestion: Boolean(doc.question),
    hasAnswer: Boolean(doc.answer || doc.correctAnswer || doc.myAnswer),
    hasAnalysis: Boolean(doc.analysis),
    updatedAt: auditIso(doc.updatedAt || doc.createdAt || ''),
  }
}

function auditPaperSummary(doc) {
  return {
    id: String(doc._id || doc.path || ''),
    title: doc.title || '未命名组卷',
    student: doc.student || '',
    scope: doc.scope || 'student',
    date: doc.date || '',
    itemCount: Array.isArray(doc.items) ? doc.items.length : 0,
    resultCount: Array.isArray(doc.results) ? doc.results.length : 0,
    answerMode: doc.answerMode || '',
    createdAt: auditIso(doc.createdAt || ''),
    completedAt: auditIso(doc.completedAt || ''),
    hasResults: Array.isArray(doc.results) && doc.results.length > 0,
  }
}

function auditDocumentSummary(doc) {
  return {
    id: String(doc._id || ''),
    title: doc.title || doc.type || '未命名文档',
    type: doc.type || '',
    kind: doc.kind || '',
    student: doc.student || '',
    grade: doc.grade || '',
    model: doc.model || '',
    confidence: doc.confidence || '',
    excerpt: auditDocPreview(doc),
    size: (() => { try { return JSON.stringify(doc).length } catch { return 0 } })(),
    createdAt: auditIso(doc.createdAt || doc.created_at || ''),
    updatedAt: auditIso(doc.updatedAt || doc.updated_at || ''),
  }
}

function auditStudentSummary(doc) {
  return {
    id: String(doc._id || ''),
    name: doc.name || '',
    grade: doc.grade || '',
    group: doc.group || doc.class_name || '',
    class_name: doc.class_name || '',
    createdAt: auditIso(doc.created_at || doc.createdAt || ''),
  }
}

function auditImportedSummary(doc) {
  return {
    id: String(doc._id || ''),
    kind: doc.kind || '',
    name: doc.name || '',
    title: doc.title || '',
    student: doc.student || '',
    size: Number(doc.size) || 0,
    createdAt: auditIso(doc.createdAt || ''),
  }
}

function auditSnapshotSummary(doc) {
  let keys = []
  try { keys = Object.keys(doc).filter(key => key !== 'ownerId' && key !== '_id') } catch {}
  let size = 0
  try { size = JSON.stringify(doc).length } catch {}
  return {
    id: String(doc._id || ''),
    type: doc.type || '',
    createdAt: auditIso(doc.createdAt || doc.created_at || ''),
    keys,
    size,
    preview: auditPlainPreview(doc.data || doc.snapshot || doc, 160),
  }
}

function auditCommunityPostSummary(doc) {
  return {
    id: doc.id,
    kind: doc.kind || 'help',
    title: doc.title || '',
    excerpt: auditClip(doc.content || '', 180),
    status: doc.status || 'published',
    createdAt: auditIso(doc.createdAt || ''),
    updatedAt: auditIso(doc.updatedAt || ''),
    likesCount: Number(doc.likesCount) || 0,
    commentCount: Number(doc.commentCount) || 0,
    mediaCount: Array.isArray(doc.media) ? doc.media.length : 0,
    reviewNote: doc.reviewNote || '',
    removedReason: doc.removedReason || '',
  }
}

function auditCommunityCommentSummary(doc, postMap = new Map()) {
  return {
    id: doc.id,
    postId: doc.postId,
    postTitle: postMap.get(doc.postId) || '',
    content: doc.content || '',
    status: doc.status || 'published',
    createdAt: auditIso(doc.createdAt || ''),
    likesCount: Number(doc.likesCount) || 0,
  }
}

function auditSafeProfile(profile = {}) {
  return {
    school: profile.school || '',
    subject: profile.subject || '',
    contact: profile.contact || '',
    bio: profile.bio || '',
    birthday: profile.birthday || '',
    hasAvatar: Boolean(profile.avatar),
    avatarCrop: profile.avatarCrop || null,
  }
}

async function accountAuditFacets(ownerId) {
  const id = String(ownerId || '')
  const match = { ownerId: id }
  const [
    studentGrades, studentGroupFields, studentClassFields,
    cardStudents, cardGrades, cardTopics, cardPoints, cardCauses, cardDifficulties, cardStatuses, cardSources, cardTags,
    paperStudents, documentTypes, documentStudents, importedKinds, importedStudents, importedNames,
    postKinds, postStatuses,
  ] = await Promise.all([
    auditDistinct('students', 'grade', match), auditDistinct('students', 'group', match), auditDistinct('students', 'class_name', match),
    auditDistinct('cards', 'student', match), auditDistinct('cards', 'grade', match), auditDistinct('cards', 'topic', match),
    auditDistinct('cards', 'point', match), auditDistinct('cards', 'cause', match), auditDistinct('cards', 'difficulty', match),
    auditDistinct('cards', 'status', match), auditDistinct('cards', 'source', match), auditDistinct('cards', 'tags', match),
    auditDistinct('papers', 'student', match), auditDistinct('documents', 'type', match), auditDistinct('documents', 'student', match),
    auditDistinct('imported_files', 'kind', match), auditDistinct('imported_files', 'student', match), auditDistinct('imported_files', 'name', match),
    auditDistinct('community_posts', 'kind', { authorId: id }), auditDistinct('community_posts', 'status', { authorId: id }),
  ])
  const hasBlank = await Promise.all([
    db_collection('students').countDocuments({ ...match, $or: [{ grade: { $in: ['', null] } }, { grade: { $exists: false } }] }),
    db_collection('students').countDocuments({ ...match, $or: [{ group: { $in: ['', null] } }, { group: { $exists: false } }, { class_name: { $in: ['', null] } }, { class_name: { $exists: false } }] }),
    db_collection('cards').countDocuments({ ...match, $or: [{ student: { $in: ['', null] } }, { student: { $exists: false } }] }),
  ])
  return {
    studentGrades,
    studentGroups: auditUnique([...studentGroupFields, ...studentClassFields]),
    cardStudents,
    cardGrades,
    cardTopics,
    cardPoints,
    cardCauses,
    cardDifficulties,
    cardStatuses,
    cardSources,
    cardTags,
    paperStudents,
    documentTypes,
    documentStudents,
    importedKinds,
    importedStudents,
    importedNames,
    postKinds: auditUnique([...postKinds, ...['help', 'share']]),
    postStatuses: auditUnique([...postStatuses, ...['pending', 'published', 'removed', 'rejected']]),
    blanks: { studentGrade: hasBlank[0] > 0, studentGroup: hasBlank[1] > 0, cardStudent: hasBlank[2] > 0 },
  }
}

export async function getAccountAuditOverview(ownerId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(ownerId || '').trim()
  if (!id) return null
  const user = await db.collection('users').findOne({ id })
  if (!user) return null
  const [students, cards, similarCards, papers, documents, reports, profiles, importedFiles, snapshots, communityPosts, communityComments, accountLogs, dataLogs] = await Promise.all([
    db.collection('students').countDocuments({ ownerId: id }),
    db.collection('cards').countDocuments({ ownerId: id }),
    db.collection('cards').countDocuments({ ownerId: id, type: 'similar' }),
    db.collection('papers').countDocuments({ ownerId: id }),
    db.collection('documents').countDocuments({ ownerId: id }),
    db.collection('documents').countDocuments({ ownerId: id, type: '学习报告' }),
    db.collection('documents').countDocuments({ ownerId: id, type: '学生画像分析' }),
    db.collection('imported_files').countDocuments({ ownerId: id }),
    db.collection('snapshots').countDocuments({ ownerId: id }),
    db.collection('community_posts').countDocuments({ authorId: id }),
    db.collection('community_comments').countDocuments({ authorId: id }),
    db.collection('account_audit').countDocuments({ $or: [{ userId: id }, { actorId: id }] }),
    db.collection('data_audit_log').countDocuments({ $or: [{ actorId: id }, ...(user.accountId != null ? [{ 'details.targetAccountId': user.accountId }] : [])] }),
  ])
  const counts = {
    students, cards, wrongCards: Math.max(0, cards - similarCards), similarCards, papers, documents,
    reports, profiles, importedFiles, snapshots, communityPosts, communityComments,
    accountLogs, dataLogs, logs: accountLogs + dataLogs, aiConfigs: 0,
  }
  const ai = getAccountAiAuditSummary(id)
  counts.aiConfigs = ai.configs?.length || 0
  const recentLogs = (await listAccountAuditLogsFor(user, { page: 1, pageSize: 6 })).items
  return {
    kind: 'account',
    id: user.id,
    accountId: Number.isSafeInteger(user.accountId) ? user.accountId : null,
    displayName: user.displayName || user.username || '未命名账号',
    email: user.email || '',
    status: user.status || 'active',
    role: user.role === 'super_admin' ? 'super_admin' : 'user',
    createdAt: auditIso(user.createdAt || ''),
    updatedAt: auditIso(user.updatedAt || ''),
    lastLoginAt: auditIso(user.lastLoginAt || ''),
    profile: auditSafeProfile(user.profile || {}),
    counts,
    ai: { available: ai.available, configs: ai.configs || [], activeConfigId: ai.activeConfigId || '' },
    recentLogs,
    facets: await accountAuditFacets(id),
  }
}

const ACCOUNT_AUDIT_LABELS = {
  registration_created: '提交注册申请', registration_approved: '注册申请通过', registration_rejected: '注册申请未通过',
  profile_updated: '修改个人资料', password_changed: '修改密码', password_reset: '邮箱重置密码', login_code: '验证码登录',
  login_success: '密码登录成功', logout: '退出登录', email_verified: '验证邮箱', verification_sent: '发送验证码',
  verification_send_failed: '验证码发送失败', account_request_created: '提交账号申请', account_request_updated: '修改账号申请',
  account_request_withdrawn: '撤回账号申请', account_request_deleted: '删除账号申请', account_request_deleted_batch: '批量删除账号申请',
  account_request_rejected: '拒绝账号申请', account_request_approved: '通过账号申请', superadmin_user_updated: '管理员修改账号信息',
  superadmin_user_deleted: '管理员注销账号并归档', superadmin_users_deleted_batch: '管理员批量注销账号',
  super_admin_promoted: '提升为超级管理员', extra_super_admins_demoted: '调整超级管理员', legacy_admin_demoted: '旧管理员角色降级',
  admin_seeded: '创建初始管理员', users_migrated_from_file: '迁移旧版账号',
  data_exported: '导出数据包', data_imported: '导入数据包', data_transferred: '复制数据给账号', account_deleted_archive: '注销账号并归档',
  community_post_created: '发布社区帖子', community_post_reviewed: '审核社区帖子', community_post_removed: '撤下社区帖子',
  community_post_restored: '恢复社区帖子', community_comment_created: '发表社区评论', community_comment_deleted: '删除社区评论',
  community_settings_updated: '更新社区公约与审核设置',
}

function auditEventLabel(source, event) {
  return ACCOUNT_AUDIT_LABELS[event] || event || (source === 'data' ? '数据操作' : '账号操作')
}

function auditRequestTypeLabel(type) {
  return type === 'email_change' ? '邮箱修改' : type === 'account_delete' ? '注销账号' : (type || '账号')
}

function auditEventDescription(source, event, doc = {}) {
  const details = doc.details && typeof doc.details === 'object' ? doc.details : {}
  if (source === 'data') {
    if (event === 'data_transferred') return `把数据复制给 ${details.targetDisplayName || `账号 ${details.targetAccountId ?? ''}`}${details.counts ? `（${Object.entries(details.counts).filter(([, value]) => Number(value)).map(([key, value]) => `${key} ${value}`).join('，')}）` : ''}`
    if (event === 'account_deleted_archive') return `注销账号并归档${details.targetDisplayName ? `：${details.targetDisplayName}` : ''}`
    if (event === 'data_exported') return `导出数据包${details.exportId ? `（${details.exportId}）` : ''}`
    if (event === 'data_imported') return `导入数据包${details.exportId ? `（${details.exportId}）` : ''}`
    if (['community_post_created', 'community_post_removed', 'community_post_restored', 'community_post_reviewed'].includes(event)) return `${auditEventLabel(source, event)}${details.title ? `：${details.title}` : ''}${details.postStatus ? `（${details.postStatus}）` : ''}`
    if (event === 'community_comment_deleted') return `删除社区评论${details.postId ? `（帖子 ${details.postId}）` : ''}`
    if (event === 'community_settings_updated') return '更新社区公约或发帖审核开关'
    return auditEventLabel(source, event)
  }
  if (['account_request_created', 'account_request_updated', 'account_request_withdrawn', 'account_request_rejected', 'account_request_approved'].includes(event)) {
    return `${auditEventLabel(source, event)}（${auditRequestTypeLabel(doc.type)}）`
  }
  if (event === 'account_request_deleted') return `删除账号申请（${auditRequestTypeLabel(doc.type)}）`
  if (event === 'account_request_deleted_batch') return `批量删除账号申请 ${Number(doc.count) || 0} 条`
  if (event === 'superadmin_user_updated') return `管理员更新账号信息${doc.status ? `（状态 ${doc.status}）` : ''}`
  if (event === 'superadmin_user_deleted') return '管理员注销账号并归档'
  if (event === 'superadmin_users_deleted_batch') return `管理员批量注销账号 ${Number(doc.count) || 0} 个`
  if (event === 'login_code') return '使用邮箱验证码登录'
  if (event === 'login_success') return '使用密码登录成功'
  if (event === 'email_verified') return '验证邮箱成功'
  if (event === 'verification_sent') return '发送了邮箱验证码'
  if (event === 'verification_send_failed') return '发送邮箱验证码失败'
  if (event === 'admin_seeded') return '创建初始超级管理员'
  if (event === 'super_admin_promoted') return '提升为超级管理员'
  if (event === 'extra_super_admins_demoted') return `调整多余的超级管理员 ${Number(doc.count) || 0} 个`
  if (event === 'legacy_admin_demoted') return `旧管理员角色降级 ${Number(doc.count) || 0} 个`
  if (event === 'users_migrated_from_file') return `从旧版文件迁移账号 ${Number(doc.count) || 0} 个`
  return auditEventLabel(source, event)
}

async function auditLogUsers(db, ids = [], accountIds = []) {
  const cleanIds = [...new Set(ids.map(value => String(value || '').trim()).filter(Boolean))]
  const cleanAccountIds = [...new Set(accountIds.map(value => Number(value)).filter(value => Number.isFinite(value)))]
  const or = []
  if (cleanIds.length) or.push({ id: { $in: cleanIds } })
  if (cleanAccountIds.length) or.push({ accountId: { $in: cleanAccountIds } })
  if (!or.length) return new Map()
  const rows = await db.collection('users').find({ $or: or }).toArray()
  const map = new Map()
  for (const user of rows) {
    map.set(`id:${user.id}`, user)
    if (user.accountId != null) map.set(`account:${user.accountId}`, user)
  }
  return map
}

function auditLogUserSummary(user) {
  if (!user) return { id: '', accountId: null, displayName: '' }
  return { id: user.id, accountId: user.accountId ?? null, displayName: user.displayName || user.username || '' }
}

async function auditMergeLogs(db, { ownerId = '', accountId = null } = {}) {
  const accountQuery = ownerId ? { $or: [{ userId: ownerId }, { actorId: ownerId }] } : {}
  const dataQuery = ownerId
    ? { $or: [{ actorId: ownerId }, ...(accountId != null ? [{ 'details.targetAccountId': accountId }] : [])] }
    : {}
  const [accountDocs, dataDocs] = await Promise.all([
    db.collection('account_audit').find(accountQuery).sort({ at: -1 }).limit(5000).toArray(),
    db.collection('data_audit_log').find(dataQuery).sort({ at: -1 }).limit(5000).toArray(),
  ])
  const ids = []
  const nums = []
  for (const doc of accountDocs) {
    if (doc.userId) ids.push(doc.userId)
    if (doc.actorId) ids.push(doc.actorId)
  }
  for (const doc of dataDocs) {
    if (doc.actorId) ids.push(doc.actorId)
    if (doc.details?.targetAccountId != null) nums.push(doc.details.targetAccountId)
  }
  const userMap = await auditLogUsers(db, ids, nums)
  const resolve = (userId, accountNum) => userMap.get(`id:${String(userId || '')}`) || (accountNum != null ? userMap.get(`account:${accountNum}`) : null) || null
  const items = []
  const seen = new Set()
  for (const doc of accountDocs) {
    const actor = resolve(doc.actorId || doc.userId, null)
    const subject = resolve(doc.userId, null)
    const at = auditIso(doc.at || '')
    const key = `account:${doc._id || at + ':' + doc.event}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      key, source: 'account', event: doc.event || 'unknown', eventLabel: auditEventLabel('account', doc.event),
      description: auditEventDescription('account', doc.event, doc), at,
      actor: auditLogUserSummary(actor), subject: auditLogUserSummary(subject),
      direction: ownerId ? (doc.actorId === ownerId ? 'actor' : 'subject') : '',
      details: { type: doc.type || '', status: doc.status || '', count: doc.count ?? null, requestId: doc.requestId || '', archiveId: doc.archiveId || '' },
    })
  }
  for (const doc of dataDocs) {
    const actor = resolve(doc.actorId, doc.actorAccountId)
    const target = doc.details?.targetAccountId != null ? resolve('', doc.details.targetAccountId) : null
    const at = auditIso(doc.at || '')
    const key = `data:${doc._id || at + ':' + doc.event}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      key, source: 'data', event: doc.event || 'unknown', eventLabel: auditEventLabel('data', doc.event),
      description: auditEventDescription('data', doc.event, doc), at,
      actor: auditLogUserSummary(actor), subject: auditLogUserSummary(target),
      direction: ownerId ? (doc.actorId === ownerId ? 'actor' : 'subject') : '',
      details: doc.details && typeof doc.details === 'object' ? doc.details : {},
    })
  }
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return items
}

function auditFilterLogItems(items, params = {}) {
  const category = params.category || 'all'
  const event = String(params.event || '').trim()
  const q = String(params.q || '').trim().toLowerCase()
  const direction = params.direction || 'all'
  const from = String(params.dateFrom || '').trim()
  const to = String(params.dateTo || '').trim()
  return items.filter(item => {
    if (category !== 'all' && item.source !== category) return false
    if (event && item.event !== event) return false
    if (direction !== 'all' && item.direction !== direction) return false
    const atDate = String(item.at || '').slice(0, 10)
    if (from && atDate < from) return false
    if (to && atDate > to) return false
    if (q) {
      const hay = [item.event, item.eventLabel, item.description, item.actor?.displayName, item.subject?.displayName, item.details?.type, item.details?.status, item.details?.title, JSON.stringify(item.details || {})].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

function auditLogPage(items, params = {}) {
  const pageState = auditPage(params, 15)
  return { ...auditPaged(items.slice((pageState.page - 1) * pageState.pageSize, pageState.page * pageState.pageSize), items.length, pageState), eventOptions: auditUnique(items.map(item => item.event)) }
}

async function listAccountAuditLogsFor(user, params = {}) {
  const db = mongoDatabase()
  if (!db) return { ...auditPaged([], 0, auditPage(params, 15)), eventOptions: [] }
  const items = await auditMergeLogs(db, { ownerId: user.id, accountId: user.accountId ?? null })
  return auditLogPage(auditFilterLogItems(items, params), params)
}

function auditStudentQuery(ownerId, params) {
  const conditions = [{ ownerId }]
  if (params.grade && params.grade !== 'all') conditions.push({ grade: params.grade })
  if (params.group && params.group !== 'all') {
    if (params.group === '__none__') conditions.push({ $or: [{ group: { $in: ['', null] } }, { group: { $exists: false } }, { class_name: { $in: ['', null] } }, { class_name: { $exists: false } }] })
    else conditions.push({ $or: [{ group: params.group }, { class_name: params.group }] })
  }
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ name: rx }, { grade: rx }, { group: rx }, { class_name: rx }] })
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions }
}

async function auditStudentsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const query = auditStudentQuery(ownerId, params)
  const sort = params.sort === 'newest' ? { created_at: -1 } : params.sort === 'oldest' ? { created_at: 1 } : params.sort === 'nameDesc' ? { name: -1 } : { name: 1 }
  const [total, docs] = await Promise.all([
    db_collection('students').countDocuments(query),
    db_collection('students').find(query).sort(sort).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditStudentSummary), total, state)
}

function auditCardQuery(ownerId, params) {
  const conditions = [{ ownerId }]
  const type = params.cardType || 'all'
  if (type === 'similar') conditions.push({ type: 'similar' })
  else if (type === 'wrong') conditions.push({ type: { $ne: 'similar' } })
  if (params.student && params.student !== 'all') {
    if (params.student === '__none__') conditions.push({ $or: [{ student: { $in: ['', null] } }, { student: { $exists: false } }] })
    else conditions.push({ student: params.student })
  }
  for (const field of ['grade', 'topic', 'point', 'cause', 'difficulty', 'status', 'source']) {
    const value = params[field]
    if (value && value !== 'all') conditions.push({ [field]: value })
  }
  if (params.tag) conditions.push({ tags: params.tag })
  if (params.hasImages === 'yes') conditions.push({ 'images.0': { $exists: true } })
  else if (params.hasImages === 'no') conditions.push({ $or: [{ images: { $exists: false } }, { images: { $size: 0 } }] })
  if (params.dateFrom) conditions.push({ date: { $gte: params.dateFrom } })
  if (params.dateTo) conditions.push({ date: { $lte: params.dateTo } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: ['question', 'body', 'myAnswer', 'correctAnswer', 'answer', 'analysis', 'student', 'topic', 'point', 'cause', 'tags', 'source', 'note'].map(field => ({ [field]: rx })) })
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions }
}

async function auditCardsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const query = auditCardQuery(ownerId, params)
  const sort = params.sort === 'dateAsc' ? { date: 1, createdAt: 1 } : params.sort === 'reviewCountDesc' ? { reviewCount: -1, date: -1 } : params.sort === 'updatedDesc' ? { updatedAt: -1, date: -1 } : { date: -1, createdAt: -1 }
  const [total, docs] = await Promise.all([
    db_collection('cards').countDocuments(query),
    db_collection('cards').find(query).sort(sort).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditCardSummary), total, state)
}

function auditPaperQuery(ownerId, params) {
  const conditions = [{ ownerId }]
  if (params.student && params.student !== 'all') conditions.push({ student: params.student })
  if (params.scope && params.scope !== 'all') conditions.push({ scope: params.scope })
  if (params.dateFrom) conditions.push({ date: { $gte: params.dateFrom } })
  if (params.dateTo) conditions.push({ date: { $lte: params.dateTo } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ title: rx }, { student: rx }, { 'items.question': rx }, { 'items.label': rx }, { 'items.topic': rx }, { 'items.point': rx }, { 'items.answer': rx }] })
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions }
}

async function auditPapersSection(ownerId, params) {
  const state = auditPage(params, 10)
  const query = auditPaperQuery(ownerId, params)
  const sort = params.sort === 'dateAsc' ? { date: 1, createdAt: 1 } : params.sort === 'createdAsc' ? { createdAt: 1 } : params.sort === 'title' ? { title: 1 } : { date: -1, createdAt: -1 }
  const [total, docs] = await Promise.all([
    db_collection('papers').countDocuments(query),
    db_collection('papers').find(query).sort(sort).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditPaperSummary), total, state)
}

function auditDocumentQuery(ownerId, params) {
  const conditions = [{ ownerId }]
  if (params.type && params.type !== 'all') conditions.push({ type: params.type })
  if (params.student && params.student !== 'all') conditions.push({ student: params.student })
  if (params.dateFrom) conditions.push({ createdAt: { $gte: params.dateFrom } })
  if (params.dateTo) conditions.push({ createdAt: { $lte: `${params.dateTo}T23:59:59.999Z` } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ title: rx }, { student: rx }, { type: rx }, { summary: rx }, { content: rx }, { 'result.summary': rx }, { 'data.summary': rx }, { kind: rx }] })
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions }
}

async function auditDocumentsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const query = auditDocumentQuery(ownerId, params)
  const sort = params.sort === 'dateAsc' || params.sort === 'createdAsc' ? { createdAt: 1 } : params.sort === 'updatedDesc' ? { updatedAt: -1, createdAt: -1 } : { createdAt: -1, updatedAt: -1 }
  const [total, docs] = await Promise.all([
    db_collection('documents').countDocuments(query),
    db_collection('documents').find(query).sort(sort).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditDocumentSummary), total, state)
}

async function auditImportedSection(ownerId, params) {
  const state = auditPage(params, 10)
  const conditions = [{ ownerId }]
  if (params.kind && params.kind !== 'all') conditions.push({ kind: params.kind })
  if (params.student && params.student !== 'all') conditions.push({ student: params.student })
  if (params.dateFrom) conditions.push({ createdAt: { $gte: params.dateFrom } })
  if (params.dateTo) conditions.push({ createdAt: { $lte: `${params.dateTo}T23:59:59.999Z` } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ title: rx }, { name: rx }, { student: rx }, { kind: rx }] })
  }
  const query = conditions.length === 1 ? conditions[0] : { $and: conditions }
  const [total, docs] = await Promise.all([
    db_collection('imported_files').countDocuments(query),
    db_collection('imported_files').find(query, { projection: { data: 0 } }).sort({ createdAt: -1 }).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditImportedSummary), total, state)
}

async function auditSnapshotsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const conditions = [{ ownerId }]
  if (params.dateFrom) conditions.push({ createdAt: { $gte: params.dateFrom } })
  if (params.dateTo) conditions.push({ createdAt: { $lte: `${params.dateTo}T23:59:59.999Z` } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ type: rx }, { createdAt: rx }] })
  }
  const query = conditions.length === 1 ? conditions[0] : { $and: conditions }
  const [total, docs] = await Promise.all([
    db_collection('snapshots').countDocuments(query),
    db_collection('snapshots').find(query, { projection: { ownerId: 0 } }).sort({ createdAt: -1 }).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditSnapshotSummary), total, state)
}

async function auditCommunityPostsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const conditions = [{ authorId: ownerId }]
  if (params.kind && params.kind !== 'all') conditions.push({ kind: params.kind })
  if (params.status && params.status !== 'all') conditions.push({ status: params.status })
  if (params.dateFrom) conditions.push({ createdAt: { $gte: new Date(`${params.dateFrom}T00:00:00.000+08:00`) } })
  if (params.dateTo) conditions.push({ createdAt: { $lte: new Date(`${params.dateTo}T23:59:59.999+08:00`) } })
  if (params.q) {
    const rx = auditRegex(params.q)
    conditions.push({ $or: [{ title: rx }, { content: rx }, { removedReason: rx }, { reviewNote: rx }] })
  }
  const query = conditions.length === 1 ? conditions[0] : { $and: conditions }
  const [total, docs] = await Promise.all([
    db_collection('community_posts').countDocuments(query),
    db_collection('community_posts').find(query).sort({ createdAt: -1 }).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return auditPaged(docs.map(auditCommunityPostSummary), total, state)
}

async function auditCommunityCommentsSection(ownerId, params) {
  const state = auditPage(params, 10)
  const conditions = [{ authorId: ownerId }]
  if (params.dateFrom) conditions.push({ createdAt: { $gte: new Date(`${params.dateFrom}T00:00:00.000+08:00`) } })
  if (params.dateTo) conditions.push({ createdAt: { $lte: new Date(`${params.dateTo}T23:59:59.999+08:00`) } })
  if (params.q) conditions.push({ content: auditRegex(params.q) })
  const query = conditions.length === 1 ? conditions[0] : { $and: conditions }
  const [total, docs] = await Promise.all([
    db_collection('community_comments').countDocuments(query),
    db_collection('community_comments').find(query).sort({ createdAt: -1 }).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  const postIds = [...new Set(docs.map(doc => doc.postId))]
  const posts = postIds.length ? await db_collection('community_posts').find({ id: { $in: postIds } }, { projection: { id: 1, title: 1 } }).toArray() : []
  const postMap = new Map(posts.map(post => [post.id, post.title || '']))
  return auditPaged(docs.map(doc => auditCommunityCommentSummary(doc, postMap)), total, state)
}

export async function queryAccountAuditSection(ownerId, params = {}) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(ownerId || '').trim()
  if (!id) return null
  const user = await db.collection('users').findOne({ id })
  if (!user) return null
  const section = ['overview', 'students', 'cards', 'papers', 'documents', 'importedFiles', 'snapshots', 'communityPosts', 'communityComments', 'logs', 'ai'].includes(params.section) ? params.section : 'overview'
  if (section === 'overview') return { section, overview: await getAccountAuditOverview(id) }
  if (section === 'ai') {
    const ai = getAccountAiAuditSummary(id)
    return { section, items: [{ id: 'ai', ...ai }], total: 1, page: 1, pageSize: 1, totalPages: 1 }
  }
  if (section === 'logs') return { section, ...(await listAccountAuditLogsFor(user, params)) }
  let result
  if (section === 'students') result = await auditStudentsSection(id, params)
  else if (section === 'cards') result = await auditCardsSection(id, params)
  else if (section === 'papers') result = await auditPapersSection(id, params)
  else if (section === 'documents') result = await auditDocumentsSection(id, params)
  else if (section === 'importedFiles') result = await auditImportedSection(id, params)
  else if (section === 'snapshots') result = await auditSnapshotsSection(id, params)
  else if (section === 'communityPosts') result = await auditCommunityPostsSection(id, params)
  else if (section === 'communityComments') result = await auditCommunityCommentsSection(id, params)
  return { section, ...result }
}

function auditCommunityMediaWithUrls(doc = {}) {
  const media = Array.isArray(doc.media) ? doc.media : []
  return { ...stripOwner(doc), media: media.map(item => ({ ...item, url: `/api/community/media/${item.id}` })) }
}

export async function getAccountAuditItem(ownerId, section, itemId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(ownerId || '').trim()
  const item = String(itemId || '').trim()
  if (!id || !item) return null
  if (section === 'students' || section === 'cards' || section === 'papers' || section === 'documents' || section === 'snapshots') {
    const doc = await db.collection(section).findOne({ _id: item, ownerId: id })
    return doc ? stripOwner(doc) : null
  }
  if (section === 'importedFiles') {
    const doc = await db.collection('imported_files').findOne({ _id: item, ownerId: id }, { projection: { data: 0 } })
    return doc ? stripOwner(doc) : null
  }
  if (section === 'communityPosts') {
    const doc = await db.collection('community_posts').findOne({ id: item, authorId: id })
    return doc ? auditCommunityMediaWithUrls(doc) : null
  }
  if (section === 'communityComments') {
    const doc = await db.collection('community_comments').findOne({ id: item, authorId: id })
    if (!doc) return null
    const post = await db.collection('community_posts').findOne({ id: doc.postId }, { projection: { id: 1, title: 1 } })
    return { ...doc, postTitle: post?.title || '' }
  }
  return null
}

export async function listAccountAuditSummariesPage(params = {}) {
  const all = await listAccountAuditSummaries()
  const state = auditPage(params, 10)
  const accountId = String(params.accountId || '').trim()
  const keyword = String(params.keyword || '').trim().toLowerCase()
  const status = String(params.status || 'all')
  const role = String(params.role || 'all')
  const hasData = String(params.hasData || 'all')
  let items = all.filter(account => {
    if (accountId && String(account.accountId ?? '') !== accountId && account.id !== accountId) return false
    if (status !== 'all' && account.status !== status) return false
    if (role !== 'all' && (account.role || 'user') !== role) return false
    if (hasData !== 'all') {
      const total = Object.values(account.counts || {}).reduce((sum, value) => sum + (Number(value) || 0), 0)
      if (hasData === 'yes' && total <= 0) return false
      if (hasData === 'no' && total > 0) return false
    }
    if (keyword) {
      const hay = [account.displayName, account.email, account.id, account.accountId].join(' ').toLowerCase()
      if (!hay.includes(keyword)) return false
    }
    return true
  })
  const sort = params.sort || 'accountId'
  if (sort === 'lastLoginDesc') items.sort((a, b) => String(b.lastLoginAt || '').localeCompare(String(a.lastLoginAt || '')))
  else if (sort === 'createdDesc') items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  else if (sort === 'name') items.sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || ''), 'zh-CN'))
  else if (sort === 'studentsDesc') items.sort((a, b) => (Number(b.counts?.students) || 0) - (Number(a.counts?.students) || 0))
  else if (sort === 'cardsDesc') items.sort((a, b) => (Number(b.counts?.cards) || 0) - (Number(a.counts?.cards) || 0))
  else if (sort === 'documentsDesc') items.sort((a, b) => (Number(b.counts?.documents) || 0) - (Number(a.counts?.documents) || 0))
  else if (sort === 'papersDesc') items.sort((a, b) => (Number(b.counts?.papers) || 0) - (Number(a.counts?.papers) || 0))
  const total = items.length
  const totals = items.reduce((acc, account) => {
    for (const [key, value] of Object.entries(account.counts || {})) acc[key] = (Number(acc[key]) || 0) + (Number(value) || 0)
    return acc
  }, { accounts: items.length, students: 0, cards: 0, wrongCards: 0, similarCards: 0, papers: 0, documents: 0, reports: 0, profiles: 0, importedFiles: 0, snapshots: 0 })
  items = items.slice((state.page - 1) * state.pageSize, state.page * state.pageSize)
  return {
    ...auditPaged(items, total, state),
    totalAll: all.length,
    totals,
    facets: {
      statuses: auditUnique(all.map(account => account.status)),
      roles: auditUnique(all.map(account => account.role || 'user')),
    },
  }
}

export async function listAllAuditLogs(params = {}) {
  const db = mongoDatabase()
  if (!db) return { ...auditPaged([], 0, auditPage(params, 15)), eventOptions: [] }
  const accountRef = String(params.accountId || '').trim()
  let user = null
  if (accountRef) {
    user = /^\d+$/.test(accountRef)
      ? await db.collection('users').findOne({ accountId: Number(accountRef) })
      : await db.collection('users').findOne({ id: accountRef })
    if (!user && /^\d+$/.test(accountRef)) {
      const archive = await db.collection('data_audits').findOne({ type: 'account_deleted', targetAccountId: Number(accountRef) }, { sort: { createdAt: -1 } })
      if (archive) user = { id: archive.targetOwnerId, accountId: archive.targetAccountId, displayName: archive.targetDisplayName || '' }
    }
    if (!user) return { ...auditPaged([], 0, auditPage(params, 15)), eventOptions: [] }
  }
  const items = await auditMergeLogs(db, user ? { ownerId: user.id, accountId: user.accountId ?? null } : {})
  const filtered = auditFilterLogItems(items, params)
  return auditLogPage(filtered, params)
}

async function archiveDistinct(archiveId, collection, field) {
  try {
    return auditUnique(await db_collection('data_audit_records').distinct(`data.${field}`, { archiveId, collection }))
  } catch { return [] }
}

async function archiveFacets(archiveId) {
  const [
    studentGrades, studentGroupFields, studentClassFields,
    cardStudents, cardGrades, cardTopics, cardPoints, cardCauses, cardDifficulties, cardStatuses, cardSources, cardTags,
    paperStudents, documentTypes, documentStudents,
  ] = await Promise.all([
    archiveDistinct(archiveId, 'students', 'grade'), archiveDistinct(archiveId, 'students', 'group'), archiveDistinct(archiveId, 'students', 'class_name'),
    archiveDistinct(archiveId, 'cards', 'student'), archiveDistinct(archiveId, 'cards', 'grade'), archiveDistinct(archiveId, 'cards', 'topic'),
    archiveDistinct(archiveId, 'cards', 'point'), archiveDistinct(archiveId, 'cards', 'cause'), archiveDistinct(archiveId, 'cards', 'difficulty'),
    archiveDistinct(archiveId, 'cards', 'status'), archiveDistinct(archiveId, 'cards', 'source'), archiveDistinct(archiveId, 'cards', 'tags'),
    archiveDistinct(archiveId, 'papers', 'student'), archiveDistinct(archiveId, 'documents', 'type'), archiveDistinct(archiveId, 'documents', 'student'),
  ])
  return {
    studentGrades,
    studentGroups: auditUnique([...studentGroupFields, ...studentClassFields]),
    cardStudents, cardGrades, cardTopics, cardPoints, cardCauses, cardDifficulties, cardStatuses, cardSources, cardTags,
    paperStudents, documentTypes, documentStudents,
    importedKinds: [], importedStudents: [], importedNames: [],
    postKinds: [], postStatuses: [],
    blanks: {},
  }
}

export async function getDataAuditOverview(archiveId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(archiveId || '').trim()
  if (!id) return null
  const meta = await db.collection('data_audits').findOne({ _id: id, type: 'account_deleted' })
  if (!meta) return null
  const [reports, profiles, accountLogs, dataLogs] = await Promise.all([
    db.collection('data_audit_records').countDocuments({ archiveId: id, collection: 'documents', 'data.type': '学习报告' }),
    db.collection('data_audit_records').countDocuments({ archiveId: id, collection: 'documents', 'data.type': '学生画像分析' }),
    db.collection('account_audit').countDocuments({ $or: [{ userId: meta.targetOwnerId }, { actorId: meta.targetOwnerId }] }),
    db.collection('data_audit_log').countDocuments({ $or: [{ actorId: meta.targetOwnerId }, ...(meta.targetAccountId != null ? [{ 'details.targetAccountId': meta.targetAccountId }] : [])] }),
  ])
  const rawCounts = meta.counts || {}
  const counts = {
    students: Number(rawCounts.students) || 0,
    cards: Number(rawCounts.cards) || 0,
    wrongCards: Math.max(0, (Number(rawCounts.cards) || 0) - 0),
    similarCards: 0,
    papers: Number(rawCounts.papers) || 0,
    documents: Number(rawCounts.documents) || 0,
    reports,
    profiles,
    importedFiles: 0,
    snapshots: Number(rawCounts.snapshots) || 0,
    communityPosts: 0,
    communityComments: 0,
    logs: accountLogs + dataLogs,
    aiConfigs: 0,
  }
  const recentLogs = (await listAccountAuditLogsFor({ id: meta.targetOwnerId, accountId: meta.targetAccountId ?? null }, { page: 1, pageSize: 6 })).items
  return {
    kind: 'archive',
    id,
    accountId: meta.targetAccountId ?? null,
    displayName: meta.targetDisplayName || '未命名账号',
    email: meta.targetEmail || '',
    status: 'deleted',
    role: 'user',
    createdAt: '',
    updatedAt: '',
    lastLoginAt: '',
    archivedAt: auditIso(meta.createdAt || ''),
    archivedBy: { id: meta.hostOwnerId || '', accountId: meta.hostAccountId ?? null, displayName: meta.hostDisplayName || '超级管理员' },
    profile: null,
    counts,
    recentLogs,
    facets: await archiveFacets(id),
  }
}

function archiveSummary(record, section) {
  const doc = record?.data || {}
  const base = { id: String(record?._id || ''), originalId: String(doc._id ?? '') }
  if (section === 'students') return { ...base, ...auditStudentSummary(doc) }
  if (section === 'cards') return { ...base, ...auditCardSummary(doc) }
  if (section === 'papers') return { ...base, ...auditPaperSummary(doc) }
  if (section === 'documents') return { ...base, ...auditDocumentSummary(doc) }
  if (section === 'snapshots') return { ...base, ...auditSnapshotSummary(doc) }
  return base
}

function archiveQuery(archiveId, section, params = {}) {
  const collection = section
  const conditions = [{ archiveId, collection }]
  const q = String(params.q || '').trim()
  const rx = q ? auditRegex(q) : null
  if (section === 'students') {
    if (params.grade && params.grade !== 'all') conditions.push({ 'data.grade': params.grade })
    if (params.group && params.group !== 'all') {
      if (params.group === '__none__') conditions.push({ $or: [{ 'data.group': { $in: ['', null] } }, { 'data.group': { $exists: false } }, { 'data.class_name': { $in: ['', null] } }, { 'data.class_name': { $exists: false } }] })
      else conditions.push({ $or: [{ 'data.group': params.group }, { 'data.class_name': params.group }] })
    }
    if (rx) conditions.push({ $or: [{ 'data.name': rx }, { 'data.grade': rx }, { 'data.group': rx }, { 'data.class_name': rx }] })
  } else if (section === 'cards') {
    const type = params.cardType || 'all'
    if (type === 'similar') conditions.push({ 'data.type': 'similar' })
    else if (type === 'wrong') conditions.push({ 'data.type': { $ne: 'similar' } })
    if (params.student && params.student !== 'all') {
      if (params.student === '__none__') conditions.push({ $or: [{ 'data.student': { $in: ['', null] } }, { 'data.student': { $exists: false } }] })
      else conditions.push({ 'data.student': params.student })
    }
    for (const field of ['grade', 'topic', 'point', 'cause', 'difficulty', 'status', 'source']) {
      if (params[field] && params[field] !== 'all') conditions.push({ [`data.${field}`]: params[field] })
    }
    if (params.tag) conditions.push({ 'data.tags': params.tag })
    if (params.hasImages === 'yes') conditions.push({ 'data.images.0': { $exists: true } })
    else if (params.hasImages === 'no') conditions.push({ $or: [{ 'data.images': { $exists: false } }, { 'data.images': { $size: 0 } }] })
    if (params.dateFrom) conditions.push({ 'data.date': { $gte: params.dateFrom } })
    if (params.dateTo) conditions.push({ 'data.date': { $lte: params.dateTo } })
    if (rx) conditions.push({ $or: ['question', 'body', 'myAnswer', 'correctAnswer', 'answer', 'analysis', 'student', 'topic', 'point', 'cause', 'tags', 'source', 'note'].map(field => ({ [`data.${field}`]: rx })) })
  } else if (section === 'papers') {
    if (params.student && params.student !== 'all') conditions.push({ 'data.student': params.student })
    if (params.scope && params.scope !== 'all') conditions.push({ 'data.scope': params.scope })
    if (params.dateFrom) conditions.push({ 'data.date': { $gte: params.dateFrom } })
    if (params.dateTo) conditions.push({ 'data.date': { $lte: params.dateTo } })
    if (rx) conditions.push({ $or: ['title', 'student', 'items.question', 'items.label', 'items.topic', 'items.point', 'items.answer'].map(field => ({ [`data.${field}`]: rx })) })
  } else if (section === 'documents') {
    if (params.type && params.type !== 'all') conditions.push({ 'data.type': params.type })
    if (params.student && params.student !== 'all') conditions.push({ 'data.student': params.student })
    if (params.dateFrom) conditions.push({ 'data.createdAt': { $gte: params.dateFrom } })
    if (params.dateTo) conditions.push({ 'data.createdAt': { $lte: `${params.dateTo}T23:59:59.999Z` } })
    if (rx) conditions.push({ $or: ['title', 'student', 'type', 'summary', 'content', 'result.summary', 'data.summary', 'kind'].map(field => ({ [`data.${field}`]: rx })) })
  } else if (section === 'snapshots') {
    if (params.dateFrom) conditions.push({ 'data.createdAt': { $gte: params.dateFrom } })
    if (params.dateTo) conditions.push({ 'data.createdAt': { $lte: `${params.dateTo}T23:59:59.999Z` } })
    if (rx) conditions.push({ $or: [{ 'data.type': rx }, { 'data.createdAt': rx }] })
  }
  return conditions.length === 1 ? conditions[0] : { $and: conditions }
}

function archiveSort(section, params = {}) {
  const prefix = 'data.'
  if (section === 'students') {
    if (params.sort === 'newest') return { [`${prefix}created_at`]: -1 }
    if (params.sort === 'oldest') return { [`${prefix}created_at`]: 1 }
    if (params.sort === 'nameDesc') return { [`${prefix}name`]: -1 }
    return { [`${prefix}name`]: 1 }
  }
  if (section === 'cards') {
    if (params.sort === 'dateAsc') return { [`${prefix}date`]: 1 }
    if (params.sort === 'reviewCountDesc') return { [`${prefix}reviewCount`]: -1, [`${prefix}date`]: -1 }
    return { [`${prefix}date`]: -1 }
  }
  if (section === 'papers') {
    if (params.sort === 'dateAsc') return { [`${prefix}date`]: 1 }
    if (params.sort === 'title') return { [`${prefix}title`]: 1 }
    return { [`${prefix}date`]: -1 }
  }
  if (section === 'documents' || section === 'snapshots') {
    if (params.sort === 'dateAsc' || params.sort === 'createdAsc') return { [`${prefix}createdAt`]: 1 }
    return { [`${prefix}createdAt`]: -1 }
  }
  return { _id: 1 }
}

export async function queryArchiveAuditSection(archiveId, params = {}) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(archiveId || '').trim()
  if (!id) return null
  const meta = await db.collection('data_audits').findOne({ _id: id, type: 'account_deleted' })
  if (!meta) return null
  const section = ['overview', 'students', 'cards', 'papers', 'documents', 'snapshots', 'logs'].includes(params.section) ? params.section : 'overview'
  if (section === 'overview') return { section, overview: await getDataAuditOverview(id) }
  if (section === 'logs') {
    const user = { id: meta.targetOwnerId, accountId: meta.targetAccountId ?? null }
    return { section, ...(await listAccountAuditLogsFor(user, params)) }
  }
  const state = auditPage(params, 10)
  const query = archiveQuery(id, section, params)
  const sort = archiveSort(section, params)
  const [total, records] = await Promise.all([
    db.collection('data_audit_records').countDocuments(query),
    db.collection('data_audit_records').find(query).sort(sort).skip((state.page - 1) * state.pageSize).limit(state.pageSize).toArray(),
  ])
  return { section, ...auditPaged(records.map(record => archiveSummary(record, section)), total, state) }
}

function archiveRecordObjectId(value) {
  const text = String(value || '').trim()
  if (ObjectId.isValid(text)) return new ObjectId(text)
  return null
}

export async function getArchiveAuditItem(archiveId, section, itemId) {
  const db = mongoDatabase()
  if (!db) return null
  const id = String(archiveId || '').trim()
  const collection = ['students', 'cards', 'papers', 'documents', 'snapshots'].includes(section) ? section : ''
  if (!id || !collection) return null
  const oid = archiveRecordObjectId(itemId)
  const match = { archiveId: id, collection }
  if (oid) match._id = oid
  else match['data._id'] = String(itemId || '')
  const record = await db.collection('data_audit_records').findOne(match)
  return record?.data || null
}
