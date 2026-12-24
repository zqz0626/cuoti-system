import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { GridFSBucket, ObjectId } from 'mongodb'
import { mongoDatabase, claimUnownedData } from './mongo-store.js'
import { archiveAndDeleteWorkspace } from './data-audit.js'
import { notificationStatus, sendVerificationMessage } from './notify.js'
import { bindLegacyAiSettings, deleteAccountAiSettings } from './ai-config.js'

const USERNAME_RE = /^[\p{L}\p{N}_.-]{2,32}$/u
const FIELD_LIMITS = { displayName: 40, school: 80, subject: 60, contact: 80, bio: 400 }
const MAX_AVATAR_BYTES = 4 * 1024 * 1024
const MAX_GIF_AVATAR_BYTES = 20 * 1024 * 1024
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128
const CODE_TTL_MS = 10 * 60_000
const CODE_COOLDOWN_MS = 60_000
const CODE_MAX_PER_HOUR = 5
const CODE_MAX_ATTEMPTS = 5
const DUMMY_SALT = 'cuoti-account-password-dummy'
const ADMIN_ROLES = new Set(['super_admin'])
const LEGACY_ELEVATED_ROLES = new Set(['admin', 'super_admin'])
const ACCOUNT_ROLES = new Set(['user', 'super_admin'])
const ACCOUNT_STATUSES = new Set(['active', 'disabled', 'pending', 'rejected'])
const ACCOUNT_REQUEST_TYPES = new Set(['email_change', 'account_delete'])

function isAdminRole(role) {
  return ADMIN_ROLES.has(role)
}

function isLegacyElevatedRole(role) {
  return LEGACY_ELEVATED_ROLES.has(role)
}

let hasUsersCache = false
let adminExistsCache = false

function httpError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function legacyUsersFile() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return process.env.CUOTI_USERS_FILE || path.join(home, 'users.json')
}

function usersCollection() {
  const db = mongoDatabase()
  if (!db) throw httpError(503, '账号数据库未连接，请检查 MongoDB')
  return db.collection('users')
}

function verificationsCollection() {
  const db = mongoDatabase()
  if (!db) throw httpError(503, '账号数据库未连接，请检查 MongoDB')
  return db.collection('account_verifications')
}

function accountRequestsCollection() {
  const db = mongoDatabase()
  if (!db) throw httpError(503, '账号数据库未连接，请检查 MongoDB')
  return db.collection('account_requests')
}

function auditCollection() {
  return mongoDatabase()?.collection('account_audit') || null
}

async function audit(event, data = {}) {
  try {
    const col = auditCollection()
    if (col) await col.insertOne({ at: new Date(), event, ...data })
  } catch {}
}

async function allocateAccountId() {
  const db = mongoDatabase()
  if (!db) throw httpError(503, '账号数据库未连接，请检查 MongoDB')
  const counters = db.collection('account_counters')
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const doc = await counters.findOneAndUpdate(
        { _id: 'accountId' },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      )
      if (doc && Number.isSafeInteger(doc.seq) && doc.seq >= 1) return doc.seq
    } catch (error) {
      if (error?.code !== 11000) throw error
    }
  }
  throw httpError(503, '账号 ID 分配失败，请稍后重试')
}

async function ensureAccountIds(users) {
  const all = await users.find({}).toArray()
  let next = all.reduce((max, user) => Number.isSafeInteger(user.accountId) && user.accountId > max ? user.accountId : max, 0)
  const missing = all
    .filter(user => !Number.isSafeInteger(user.accountId))
    .sort((a, b) => {
      const roleOrder = (isLegacyElevatedRole(a.role) ? 0 : 1) - (isLegacyElevatedRole(b.role) ? 0 : 1)
      if (roleOrder) return roleOrder
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
    })
  let assigned = 0
  for (const user of missing) {
    next += 1
    await users.updateOne({ _id: user._id }, { $set: { accountId: next, updatedAt: new Date() } })
    assigned += 1
  }
  return assigned
}

async function syncAccountCounter(users) {
  const db = mongoDatabase()
  if (!db) return
  const top = await users.find({ accountId: { $type: 'number' } }).sort({ accountId: -1 }).limit(1).toArray()
  const seq = top[0]?.accountId || 0
  const counters = db.collection('account_counters')
  await counters.updateOne({ _id: 'accountId' }, { $max: { seq } }, { upsert: true })
}

function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max)
}

function usernameKey(value) {
  return String(value || '').trim().toLowerCase()
}

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase()
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, '邮箱格式不正确')
  }
  return email
}

function identityFor(type, value) {
  if (type === 'email') {
    const target = normalizeEmail(value)
    return { channel: 'email', type, target, key: target, purpose: 'bind_email' }
  }
  throw httpError(400, '目前只支持邮箱验证')
}

function maskIdentity(channel, target) {
  if (channel === 'email') {
    const [name, domain] = target.split('@')
    return `${name.slice(0, 1)}***@${domain}`
  }
  return `${target.slice(0, 3)}****${target.slice(-4)}`
}

function iso(value) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, passwordHash: crypto.scryptSync(String(password), salt, 64).toString('hex') }
}

function passwordMatches(password, user) {
  const stored = user?.passwordHash || user?.hash
  if (!user?.salt || !stored) return false
  const expected = Buffer.from(stored, 'hex')
  const actual = crypto.scryptSync(String(password ?? ''), user.salt, 64)
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function normalizeBirthday(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) throw httpError(400, '生日格式不正确')
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw httpError(400, '生日日期无效')
  }
  if (date.getTime() > Date.now()) throw httpError(400, '生日不能晚于今天')
  return text
}

function normalizeAvatar(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^\/api\/account\/avatar\/[a-f0-9]{24}$/i.test(text)) return text
  const match = text.match(/^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$/i)
  if (!match) throw httpError(400, '头像仅支持 PNG、JPG、WebP 或 GIF 图片')
  const extension = match[1].toLowerCase()
  const mime = extension === 'jpg' ? 'jpeg' : extension
  const base64 = match[2].replace(/\s+/g, '')
  const bytes = Buffer.from(base64, 'base64')
  if (!bytes.length) throw httpError(400, '头像图片内容为空')
  const limit = mime === 'gif' ? MAX_GIF_AVATAR_BYTES : MAX_AVATAR_BYTES
  if (bytes.length > limit) throw httpError(400, mime === 'gif' ? 'GIF 头像不能超过 20MB' : '头像图片不能超过 4MB')
  return `data:image/${mime};base64,${base64}`
}

function normalizeAvatarCrop(value) {
  if (!value || typeof value !== 'object') return null
  const left = Number(value.left), top = Number(value.top), width = Number(value.width), height = Number(value.height)
  if (![left, top, width, height].every(Number.isFinite)) return null
  if (left < 0 || top < 0 || width <= 0 || height <= 0) return null
  if (left + width > 1.0001 || top + height > 1.0001) return null
  return {
    left: Math.round(Math.max(0, left) * 1e6) / 1e6,
    top: Math.round(Math.max(0, top) * 1e6) / 1e6,
    width: Math.round(width * 1e6) / 1e6,
    height: Math.round(height * 1e6) / 1e6,
  }
}

function avatarFileIdFromUrl(value) {
  const text = String(value || '').trim()
  const match = text.match(/^\/api\/account\/avatar\/([a-f0-9]{24})$/i)
  return match ? match[1] : ''
}

function avatarBucket() {
  const db = mongoDatabase()
  if (!db) throw httpError(503, '账号数据库未连接，请检查 MongoDB')
  return new GridFSBucket(db, { bucketName: 'account_avatars' })
}

async function saveAvatarFile(userId, dataUrl) {
  const match = String(dataUrl || '').match(/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$/i)
  if (!match) throw httpError(400, '头像图片格式无效')
  const contentType = `image/${match[1].toLowerCase()}`
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  if (!buffer.length) throw httpError(400, '头像图片内容为空')
  const bucket = avatarBucket()
  return await new Promise((resolve, reject) => {
    const upload = bucket.openUploadStream(`avatar-${String(userId)}-${Date.now()}`, {
      metadata: { userId: String(userId), contentType },
    })
    upload.on('error', reject)
    upload.on('finish', () => resolve(`/api/account/avatar/${upload.id}`))
    upload.end(buffer)
  })
}

async function deleteAvatarFile(fileId) {
  if (!fileId || !ObjectId.isValid(String(fileId))) return
  try {
    await avatarBucket().delete(new ObjectId(String(fileId)))
  } catch {}
}

export async function getAccountAvatar(userId, fileId) {
  if (!ObjectId.isValid(String(fileId || ''))) return null
  const bucket = avatarBucket()
  const file = await bucket.find({ _id: new ObjectId(String(fileId)), 'metadata.userId': String(userId) }).next()
  if (!file) return null
  return {
    contentType: file.metadata?.contentType || 'application/octet-stream',
    stream: bucket.openDownloadStream(file._id),
  }
}

function profileFromInput(input = {}) {
  return {
    school: cleanText(input.school, FIELD_LIMITS.school),
    subject: cleanText(input.subject, FIELD_LIMITS.subject),
    contact: cleanText(input.contact, FIELD_LIMITS.contact),
    bio: cleanText(input.bio, FIELD_LIMITS.bio),
    birthday: normalizeBirthday(input.birthday),
    avatar: normalizeAvatar(input.avatar),
    avatarCrop: normalizeAvatarCrop(input.avatarCrop),
  }
}

function verificationSecret() {
  return process.env.CUOTI_SESSION_SECRET || 'cuoti-account-verification-dev'
}

function hashCode(purpose, targetKey, code) {
  return crypto.createHmac('sha256', verificationSecret()).update(`${purpose}\n${targetKey}\n${code}`).digest('hex')
}

function safeEqualHex(left, right) {
  const a = Buffer.from(String(left || ''), 'hex')
  const b = Buffer.from(String(right || ''), 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export function publicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    accountId: Number.isSafeInteger(user.accountId) ? user.accountId : null,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role === 'super_admin' ? 'super_admin' : 'user',
    status: user.status || 'active',
    profile: profileFromInput(user.profile || {}),
    email: user.email || '',
    emailVerifiedAt: iso(user.emailVerifiedAt),
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
    lastLoginAt: iso(user.lastLoginAt),
    sessionVersion: Number(user.sessionVersion || 0),
  }
}

export function registrationMode() {
  const value = String(process.env.CUOTI_REGISTRATION_MODE || 'approval').toLowerCase()
  return ['open', 'approval', 'disabled'].includes(value) ? value : 'approval'
}

export function authRequired() {
  return Boolean(process.env.CUOTI_PASSWORD) || hasUsersCache
}

export function registrationAvailable() {
  return authRequired() && adminExistsCache && registrationMode() !== 'disabled'
}

export function accountStoreReady() {
  return Boolean(mongoDatabase())
}

export async function initAccounts({ username = 'admin', password = '' } = {}) {
  const db = mongoDatabase()
  if (!db) {
    hasUsersCache = false
    adminExistsCache = false
    return { ready: false, migrated: 0, adminSeeded: false }
  }
  const users = db.collection('users')
  const verifications = db.collection('account_verifications')
  const audits = db.collection('account_audit')
  const accountRequests = db.collection('account_requests')
  await users.createIndex({ id: 1 }, { unique: true })
  await users.createIndex({ accountId: 1 }, { unique: true, partialFilterExpression: { accountId: { $type: 'number' } } })
  await users.createIndex({ usernameKey: 1 }, { unique: true })
  await users.createIndex({ emailKey: 1 }, { unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } })
  await users.createIndex({ phoneKey: 1 }, { unique: true, partialFilterExpression: { phoneKey: { $type: 'string' } } })
  await verifications.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 })
  await verifications.createIndex({ purpose: 1, targetKey: 1, createdAt: -1 })
  await verifications.createIndex({ userId: 1, purpose: 1, createdAt: -1 })
  await audits.createIndex({ at: -1 })
  await accountRequests.createIndex({ id: 1 }, { unique: true })
  await accountRequests.createIndex({ userId: 1, type: 1, status: 1 })
  await accountRequests.createIndex({ status: 1, updatedAt: -1 })

  let migrated = 0
  if ((await users.countDocuments()) === 0) {
    const file = legacyUsersFile()
    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
        const legacy = Array.isArray(parsed?.users) ? parsed.users : []
        const docs = legacy.filter(user => user && user.id && user.usernameKey && user.salt && (user.passwordHash || user.hash)).map(user => {
          const doc = { ...user }
          if (!doc.passwordHash && doc.hash) doc.passwordHash = doc.hash
          delete doc._id
          delete doc.hash
          doc.sessionVersion = Number(doc.sessionVersion || 0)
          doc.createdAt = doc.createdAt ? new Date(doc.createdAt) : new Date()
          doc.updatedAt = doc.updatedAt ? new Date(doc.updatedAt) : doc.createdAt
          doc.role = isLegacyElevatedRole(doc.role) ? doc.role : 'user'
          doc.status = ACCOUNT_STATUSES.has(doc.status) ? doc.status : 'active'
          return doc
        })
        if (docs.length) {
          await users.insertMany(docs, { ordered: false })
          migrated = docs.length
          await audit('users_migrated_from_file', { count: migrated })
          try {
            const backup = `${file}.migrated`
            if (!fs.existsSync(backup)) fs.renameSync(file, backup)
          } catch (error) {
            console.warn(`旧账号文件已导入但未能改名归档：${error.message || error}`)
          }
        }
      } catch (error) {
        console.error(`账号文件迁移失败：${error.message || error}`)
      }
    }
  }

  const idsAssigned = await ensureAccountIds(users)
  await syncAccountCounter(users)
  hasUsersCache = (await users.countDocuments()) > 0
  let superAdminPromoted = false
  if (!(await users.findOne({ role: 'super_admin', status: 'active' }))) {
    const firstAdmin = await users.find({ role: 'admin', status: 'active' }).sort({ accountId: 1, createdAt: 1 }).limit(1).toArray()
    if (firstAdmin[0]) {
      await users.updateOne({ _id: firstAdmin[0]._id }, { $set: { role: 'super_admin', updatedAt: new Date() } })
      await audit('super_admin_promoted', { userId: firstAdmin[0].id, accountId: firstAdmin[0].accountId })
      superAdminPromoted = true
    }
  }
  const superAdmins = await users.find({ role: 'super_admin' }).sort({ accountId: 1, createdAt: 1 }).toArray()
  const keptSuperAdmin = superAdmins.find(user => user.status === 'active') || superAdmins[0]
  let extraSuperAdminsDemoted = 0
  for (const superAdmin of superAdmins) {
    if (keptSuperAdmin && superAdmin.id === keptSuperAdmin.id) continue
    await users.updateOne({ _id: superAdmin._id }, { $set: { role: 'user', updatedAt: new Date() } })
    extraSuperAdminsDemoted += 1
  }
  if (extraSuperAdminsDemoted) await audit('extra_super_admins_demoted', { count: extraSuperAdminsDemoted })
  const demotedLegacyAdmins = await users.updateMany({ role: 'admin' }, { $set: { role: 'user', updatedAt: new Date() } })
  if (demotedLegacyAdmins.modifiedCount) await audit('legacy_admin_demoted', { count: demotedLegacyAdmins.modifiedCount })
  adminExistsCache = Boolean(await users.findOne({ role: 'super_admin', status: 'active' }))
  let adminSeeded = false
  if (!adminExistsCache && password) {
    const name = cleanText(username || 'admin', 32) || 'admin'
    if (!USERNAME_RE.test(name)) throw new Error('CUOTI_USERNAME 不是合法用户名')
    const now = new Date()
    const key = usernameKey(name)
    const existing = await users.findOne({ usernameKey: key })
    if (existing) {
      await users.updateOne({ _id: existing._id }, {
        $set: {
          role: 'super_admin', status: 'active', ...passwordHash(password), updatedAt: now,
          sessionVersion: Number(existing.sessionVersion || 0) + 1,
        },
      })
    } else {
      await users.insertOne({
        id: crypto.randomUUID(), accountId: await allocateAccountId(), username: name, usernameKey: key, displayName: '超级管理员',
        role: 'super_admin', status: 'active', profile: { school: '', subject: '', contact: '', bio: '' },
        createdAt: now, updatedAt: now, sessionVersion: 0, ...passwordHash(password),
      })
    }
    await audit('admin_seeded', { username: name })
    adminSeeded = true
    adminExistsCache = true
    hasUsersCache = true
  }
  let claimedData = 0
  let aiSettingsMigrated = false
  const activeSuperAdmin = await users.findOne({ role: 'super_admin', status: 'active' })
  if (activeSuperAdmin) {
    claimedData = await claimUnownedData(activeSuperAdmin.id)
    aiSettingsMigrated = bindLegacyAiSettings(activeSuperAdmin.id)
  }
  return {
    ready: true, migrated, idsAssigned, adminSeeded, superAdminPromoted,
    legacyAdminsDemoted: demotedLegacyAdmins.modifiedCount || 0, extraSuperAdminsDemoted, claimedData,
    aiSettingsMigrated,
  }
}

export async function authenticate(identifier, password) {
  const users = usersCollection()
  const raw = String(identifier || '').trim()
  const clauses = []
  if (/^\d+$/.test(raw)) {
    const accountId = Number(raw)
    if (Number.isSafeInteger(accountId) && accountId >= 1) clauses.push({ accountId })
  }
  if (raw.includes('@')) {
    try { clauses.push({ emailKey: normalizeEmail(raw) }) } catch {}
  }
  const user = clauses.length ? await users.findOne({ $or: clauses }) : null
  if (!user) {
    try { crypto.scryptSync(String(password ?? ''), DUMMY_SALT, 64) } catch {}
    return { ok: false, reason: 'invalid' }
  }
  if (!passwordMatches(password, user)) return { ok: false, reason: 'invalid' }
  if (user.status === 'pending') return { ok: false, reason: 'pending' }
  if (user.status !== 'active') return { ok: false, reason: 'disabled' }
  const lastLoginAt = new Date()
  await users.updateOne({ _id: user._id }, { $set: { lastLoginAt } })
  await audit('login_success', { userId: user.id, channel: 'password' })
  return { ok: true, user: publicUser({ ...user, lastLoginAt }) }
}

export async function getSessionUser(id, sessionVersion) {
  const user = await usersCollection().findOne({ id })
  if (!user || user.status !== 'active' || Number(user.sessionVersion || 0) !== Number(sessionVersion)) return null
  return publicUser(user)
}

export async function getAccount(id) {
  return publicUser(await usersCollection().findOne({ id }))
}

export async function listUsers() {
  return (await usersCollection().find({}).sort({ status: 1, createdAt: 1 }).toArray()).map(publicUser)
}

export async function listUsersAdmin(params = {}) {
  const users = usersCollection()
  const accountId = String(params.accountId || '').trim()
  const legacyApprovalAccountId = String(params.approvalAccountId || '').trim()
  const pendingAccountId = String(params.pendingAccountId || legacyApprovalAccountId || '').trim()
  const rejectedAccountId = String(params.rejectedAccountId || legacyApprovalAccountId || '').trim()
  const approvalStatus = ['pending', 'rejected'].includes(params.approvalStatus) ? params.approvalStatus : 'all'
  const status = ['active', 'disabled'].includes(params.status) ? params.status : 'all'
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize) || 10))
  const createdAtRange = (fromValue, toValue) => {
    const from = String(fromValue || '').trim()
    const to = String(toValue || '').trim()
    if (!from && !to) return null
    const range = {}
    if (from) range.$gte = new Date(`${from}T00:00:00.000+08:00`)
    if (to) range.$lte = new Date(`${to}T23:59:59.999+08:00`)
    if (!Number.isFinite(range.$gte?.getTime?.()) && !Number.isFinite(range.$lte?.getTime?.())) return null
    return range
  }
  const registeredMatch = { status: status === 'all' ? { $in: ['active', 'disabled'] } : status }
  if (accountId) registeredMatch.accountId = /^\d+$/.test(accountId) ? Number(accountId) : accountId
  const registeredRange = createdAtRange(params.registeredFrom ?? params.createdFrom, params.registeredTo ?? params.createdTo)
  if (registeredRange) registeredMatch.createdAt = registeredRange
  const total = await users.countDocuments(registeredMatch)
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, Number(params.page) || 1), totalPages)
  const registered = await users.find(registeredMatch).sort({ accountId: 1 }).skip((page - 1) * pageSize).limit(pageSize).toArray()
  const pendingAllowed = approvalStatus === 'all' || approvalStatus === 'pending'
  const rejectedAllowed = approvalStatus === 'all' || approvalStatus === 'rejected'
  const pendingMatch = { status: 'pending' }
  if (pendingAccountId) pendingMatch.accountId = /^\d+$/.test(pendingAccountId) ? Number(pendingAccountId) : pendingAccountId
  const pendingRange = createdAtRange(params.pendingFrom, params.pendingTo)
  if (pendingRange) pendingMatch.createdAt = pendingRange
  const rejectedMatch = { status: 'rejected' }
  if (rejectedAccountId) rejectedMatch.accountId = /^\d+$/.test(rejectedAccountId) ? Number(rejectedAccountId) : rejectedAccountId
  const rejectedRange = createdAtRange(params.rejectedFrom, params.rejectedTo)
  if (rejectedRange) rejectedMatch.createdAt = rejectedRange
  const [pendingTotal, rejectedTotal, registeredTotal, pending, rejected] = await Promise.all([
    pendingAllowed ? users.countDocuments(pendingMatch) : 0,
    rejectedAllowed ? users.countDocuments(rejectedMatch) : 0,
    users.countDocuments({ status: { $in: ['active', 'disabled'] } }),
    pendingAllowed ? users.find(pendingMatch).sort({ createdAt: 1, accountId: 1 }).limit(100).toArray() : [],
    rejectedAllowed ? users.find(rejectedMatch).sort({ createdAt: -1 }).limit(50).toArray() : [],
  ])
  return {
    users: registered.map(publicUser),
    total, page, pageSize, totalPages, registeredTotal,
    pendingUsers: pending.map(publicUser), pendingTotal,
    rejectedUsers: rejected.map(publicUser), rejectedTotal,
    accountId, pendingAccountId, rejectedAccountId, approvalStatus, status,
  }
}
export async function sendRegistrationEmailCode(emailInput, ip = '') {
  if (registrationMode() === 'disabled') throw httpError(403, '当前未开放注册，请联系管理员')
  const email = normalizeEmail(emailInput)
  if (!notificationStatus().emailConfigured) throw httpError(503, '邮件发送服务未配置，暂时无法注册')
  const users = usersCollection()
  const existing = await users.findOne({ emailKey: email })
  if (!existing) {
    await issueVerification({ purpose: 'register_email', channel: 'email', target: email, key: email, userId: null, ip })
  }
  return { channel: 'email', expiresInMinutes: 10, resendAfter: 60 }
}

export async function createRegistration(input = {}) {
  const mode = registrationMode()
  if (mode === 'disabled') throw httpError(403, '当前未开放注册，请联系管理员')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '请填写显示名或姓名')
  const email = normalizeEmail(input.email)
  const password = String(input.password || '')
  if (password.length < MIN_PASSWORD) throw httpError(400, `密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (password.length > MAX_PASSWORD) throw httpError(400, '密码过长')
  const users = usersCollection()
  if (await users.findOne({ emailKey: email })) throw httpError(409, '该邮箱已被注册')
  await consumeVerification({ purpose: 'register_email', userId: null, targetKey: email, code: input.emailCode })
  const now = new Date()
  const status = mode === 'open' ? 'active' : 'pending'
  const accountId = await allocateAccountId()
  const username = `user-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
  const user = {
    id: crypto.randomUUID(), accountId, username, usernameKey: usernameKey(username), displayName,
    email, emailKey: email, emailVerifiedAt: now,
    role: 'user', status, profile: profileFromInput(input),
    createdAt: now, updatedAt: now, sessionVersion: 0, ...passwordHash(password),
  }
  try {
    await users.insertOne(user)
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, '注册冲突，请重试')
    throw error
  }
  hasUsersCache = true
  await audit('registration_created', { userId: user.id, accountId })
  return { user: publicUser(user), pending: status === 'pending' }
}

export async function updateProfile(id, input = {}) {
  const users = usersCollection()
  const existing = await users.findOne({ id, status: 'active' })
  if (!existing) throw httpError(401, '账号不可用，请重新登录')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '用户名不能为空')
  const profile = profileFromInput(input)
  const previousAvatarFileId = avatarFileIdFromUrl(existing.profile?.avatar)
  let uploadedAvatarFileId = ''
  if (String(profile.avatar || '').startsWith('data:image/')) {
    profile.avatar = await saveAvatarFile(id, profile.avatar)
    uploadedAvatarFileId = avatarFileIdFromUrl(profile.avatar)
  }
  const updated = await users.findOneAndUpdate(
    { id, status: 'active' },
    { $set: { displayName, profile, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  if (!updated) {
    if (uploadedAvatarFileId) await deleteAvatarFile(uploadedAvatarFileId)
    throw httpError(401, '账号不可用，请重新登录')
  }
  const currentAvatarFileId = avatarFileIdFromUrl(profile.avatar)
  if (previousAvatarFileId && previousAvatarFileId !== currentAvatarFileId) await deleteAvatarFile(previousAvatarFileId)
  await audit('profile_updated', { userId: id })
  return publicUser(updated)
}

function publicAccountRequest(doc) {
  if (!doc) return null
  return {
    id: doc.id,
    userId: doc.userId,
    accountId: doc.accountId ?? null,
    type: doc.type,
    status: doc.status,
    reason: doc.reason || '',
    newEmail: doc.newEmail || '',
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    reviewedAt: iso(doc.reviewedAt),
    reviewedBy: doc.reviewedBy || '',
    reviewNote: doc.reviewNote || '',
    withdrawnAt: iso(doc.withdrawnAt),
  }
}

async function accountRequestInputForUser(user, type, input = {}) {
  if (!ACCOUNT_REQUEST_TYPES.has(type)) throw httpError(400, '无效的申请类型')
  const reason = cleanText(input.reason, 400)
  if (!reason) throw httpError(400, '请填写申请原因')
  if (type === 'account_delete') {
    if (user.role === 'super_admin') throw httpError(400, '超级管理员账号不能申请注销')
    return { reason, newEmail: '' }
  }
  if (user.role === 'super_admin') throw httpError(400, '超级管理员账号不能提交邮箱修改申请')
  const rawEmail = cleanText(input.newEmail, 254)
  if (!rawEmail) throw httpError(400, '请填写新邮箱')
  const newEmail = normalizeEmail(rawEmail)
  if (user.emailKey === newEmail) throw httpError(400, '新邮箱不能和当前邮箱相同')
  const conflict = await usersCollection().findOne({ emailKey: newEmail, id: { $ne: user.id } })
  if (conflict) throw httpError(409, '该邮箱已被其他账号绑定')
  return { reason, newEmail }
}

export async function listAccountRequests(userId) {
  const docs = await accountRequestsCollection()
    .find({ userId: String(userId) })
    .sort({ updatedAt: -1, createdAt: -1 })
    .limit(40)
    .toArray()
  return docs.map(publicAccountRequest)
}

export async function listAllAccountRequests() {
  const docs = await accountRequestsCollection().find({}).limit(200).toArray()
  const userIds = [...new Set(docs.map(doc => String(doc.userId)))]
  const users = userIds.length
    ? await usersCollection().find({ id: { $in: userIds } }).toArray()
    : []
  const userMap = new Map(users.map(user => [user.id, user]))
  const order = { pending: 0, rejected: 1, approved: 2, withdrawn: 3 }
  docs.sort((a, b) => {
    const statusDiff = (order[a.status] ?? 9) - (order[b.status] ?? 9)
    if (statusDiff) return statusDiff
    return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  })
  return docs.map(doc => {
    const user = userMap.get(String(doc.userId))
    return {
      ...publicAccountRequest(doc),
      user: user ? {
        id: user.id,
        accountId: user.accountId ?? null,
        displayName: user.displayName || user.username || '',
        email: user.email || '',
        status: user.status || '',
      } : null,
    }
  })
}

export async function listAccountRequestsPage(params = {}) {
  const requests = accountRequestsCollection()
  const users = usersCollection()
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize) || 10))
  const normalizeType = value => ['email_change', 'account_delete'].includes(value) ? value : 'all'
  const dateRange = (from, to) => {
    if (!from && !to) return null
    const range = {}
    if (from) range.$gte = new Date(`${from}T00:00:00`)
    if (to) range.$lte = new Date(`${to}T23:59:59.999`)
    if (!Number.isFinite(range.$gte?.getTime?.()) && !Number.isFinite(range.$lte?.getTime?.())) return null
    return range
  }
  const makeMatch = scope => {
    const isPending = scope === 'pending'
    const accountId = String(params[`${scope}AccountId`] || params.accountId || '').trim()
    const type = normalizeType(params[`${scope}Type`] || params.type || 'all')
    const status = isPending ? 'pending' : (params[`${scope}Status`] || params.status || 'all')
    const from = params[`${scope}DateFrom`] || params.dateFrom || ''
    const to = params[`${scope}DateTo`] || params.dateTo || ''
    if (isPending) {
      if (status !== 'all' && status !== 'pending') return null
    } else if (status === 'pending') return null
    const match = {}
    if (accountId) match.accountId = /^\d+$/.test(accountId) ? Number(accountId) : accountId
    if (type !== 'all') match.type = type
    const range = dateRange(from, to)
    if (range) match.createdAt = range
    match.status = isPending ? 'pending' : (status === 'all' ? { $ne: 'pending' } : status)
    return match
  }
  const loadScope = async (scope, page) => {
    const match = makeMatch(scope)
    if (!match) return { docs: [], total: 0, page: 1, pageSize, totalPages: 1 }
    const total = await requests.countDocuments(match)
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages)
    const docs = await requests.find(match).sort({ updatedAt: -1, createdAt: -1 }).skip((currentPage - 1) * pageSize).limit(pageSize).toArray()
    return { docs, total, page: currentPage, totalPages, pageSize }
  }
  const [pendingData, historyData] = await Promise.all([
    loadScope('pending', params.pendingPage),
    loadScope('history', params.historyPage),
  ])
  const docs = [...pendingData.docs, ...historyData.docs]
  const userIds = [...new Set(docs.map(doc => String(doc.userId)))]
  const userDocs = userIds.length ? await users.find({ id: { $in: userIds } }).toArray() : []
  const userMap = new Map(userDocs.map(user => [user.id, user]))
  const decorate = list => list.map(doc => {
    const user = userMap.get(String(doc.userId))
    return {
      ...publicAccountRequest(doc),
      user: user ? {
        id: user.id, accountId: user.accountId ?? null, displayName: user.displayName || user.username || '',
        email: user.email || '', status: user.status || '',
      } : null,
    }
  })
  return {
    pending: { items: decorate(pendingData.docs), total: pendingData.total, page: pendingData.page, pageSize, totalPages: pendingData.totalPages },
    history: { items: decorate(historyData.docs), total: historyData.total, page: historyData.page, pageSize, totalPages: historyData.totalPages },
    pageSize,
  }
}
export async function createAccountRequest(userId, input = {}) {
  const users = usersCollection()
  const user = await users.findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  const type = String(input.type || '')
  if (!ACCOUNT_REQUEST_TYPES.has(type)) throw httpError(400, '无效的申请类型')
  const requests = accountRequestsCollection()
  if (await requests.findOne({ userId, type, status: 'pending' })) {
    throw httpError(409, '已有待审核的申请，请查看进度、修改信息或先撤回')
  }
  const data = await accountRequestInputForUser(user, type, input)
  const now = new Date()
  const doc = {
    id: `areq_${crypto.randomUUID()}`,
    userId: user.id,
    accountId: user.accountId ?? null,
    type,
    status: 'pending',
    ...data,
    createdAt: now,
    updatedAt: now,
    reviewedAt: null,
    reviewedBy: '',
    reviewNote: '',
    withdrawnAt: null,
  }
  await requests.insertOne(doc)
  await audit('account_request_created', { userId: user.id, requestId: doc.id, type })
  return publicAccountRequest(doc)
}

export async function updateAccountRequest(userId, requestId, input = {}) {
  const users = usersCollection()
  const user = await users.findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  const requests = accountRequestsCollection()
  const existing = await requests.findOne({ id: String(requestId || ''), userId })
  if (!existing) throw httpError(404, '申请不存在')
  if (existing.status !== 'pending') throw httpError(409, '申请已处理，不能再修改')
  const data = await accountRequestInputForUser(user, existing.type, input)
  const updated = await requests.findOneAndUpdate(
    { _id: existing._id, status: 'pending' },
    { $set: { ...data, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  if (!updated) throw httpError(409, '申请状态已变化，请刷新后重试')
  await audit('account_request_updated', { userId: user.id, requestId: existing.id, type: existing.type })
  return publicAccountRequest(updated)
}

export async function withdrawAccountRequest(userId, requestId) {
  const requests = accountRequestsCollection()
  const now = new Date()
  const updated = await requests.findOneAndUpdate(
    { id: String(requestId || ''), userId, status: 'pending' },
    { $set: { status: 'withdrawn', withdrawnAt: now, updatedAt: now } },
    { returnDocument: 'after' },
  )
  if (!updated) throw httpError(409, '申请不存在或已经处理，请刷新后重试')
  await audit('account_request_withdrawn', { userId, requestId: updated.id, type: updated.type })
  return publicAccountRequest(updated)
}

export async function deleteAccountRequest(actorId, requestId) {
  await requireSuperAdmin(actorId)
  const requests = accountRequestsCollection()
  const request = await requests.findOne({ id: String(requestId || '') })
  if (!request) throw httpError(404, '申请不存在')
  if (request.status === 'pending') throw httpError(409, '正在审核中的申请不能删除，请先处理该申请')
  await requests.deleteOne({ _id: request._id })
  await audit('account_request_deleted', {
    actorId, userId: request.userId, requestId: request.id, type: request.type, status: request.status,
  })
  return { deleted: true, id: request.id, status: request.status }
}

export async function deleteAccountRequestsBatch(actorId, idsInput = []) {
  await requireSuperAdmin(actorId)
  const ids = [...new Set((Array.isArray(idsInput) ? idsInput : []).map(String).filter(Boolean))]
  if (!ids.length) throw httpError(400, '请选择要删除的申请记录')
  const requests = accountRequestsCollection()
  const docs = await requests.find({ id: { $in: ids } }).toArray()
  if (docs.length !== ids.length) throw httpError(404, '部分申请记录不存在，请刷新后重试')
  if (docs.some(doc => doc.status === 'pending')) {
    throw httpError(409, '正在审核中的申请不能删除，请先处理或取消选择')
  }
  const result = await requests.deleteMany({ id: { $in: ids }, status: { $ne: 'pending' } })
  await audit('account_request_deleted_batch', { actorId, requestIds: ids, count: result.deletedCount })
  return { deleted: result.deletedCount, ids }
}

export async function reviewAccountRequest(actorId, requestId, action, note = '') {
  const { users, actor } = await requireSuperAdmin(actorId)
  if (!['approve', 'reject'].includes(action)) throw httpError(400, '无效的处理方式')
  const requests = accountRequestsCollection()
  const request = await requests.findOne({ id: String(requestId || '') })
  if (!request) throw httpError(404, '申请不存在')
  if (request.status !== 'pending') throw httpError(409, '该申请已经处理')
  const target = await users.findOne({ id: request.userId })
  const now = new Date()
  const reviewSet = {
    reviewedAt: now,
    reviewedBy: actor.id,
    reviewNote: cleanText(note, 300),
    updatedAt: now,
  }
  if (action === 'reject') {
    const updated = await requests.findOneAndUpdate(
      { _id: request._id, status: 'pending' },
      { $set: { ...reviewSet, status: 'rejected' } },
      { returnDocument: 'after' },
    )
    if (!updated) throw httpError(409, '该申请已经处理')
    await audit('account_request_rejected', { actorId, userId: request.userId, requestId: request.id, type: request.type })
    return { request: publicAccountRequest(updated) }
  }
  if (!target) throw httpError(404, '申请对应的账号不存在')
  if (request.type === 'email_change') {
    const newEmail = normalizeEmail(request.newEmail)
    const conflict = await users.findOne({ emailKey: newEmail, id: { $ne: target.id } })
    if (conflict) throw httpError(409, '该邮箱已被其他账号绑定，无法通过此申请')
    let updatedUser
    try {
      updatedUser = await users.findOneAndUpdate(
        { _id: target._id },
        { $set: { email: newEmail, emailKey: newEmail, emailVerifiedAt: now, updatedAt: now } },
        { returnDocument: 'after' },
      )
    } catch (error) {
      if (error?.code === 11000) throw httpError(409, '该邮箱已被其他账号绑定，无法通过此申请')
      throw error
    }
    if (!updatedUser) throw httpError(404, '申请对应的账号不存在')
    const updatedRequest = await requests.findOneAndUpdate(
      { _id: request._id, status: 'pending' },
      { $set: { ...reviewSet, status: 'approved' } },
      { returnDocument: 'after' },
    )
    if (!updatedRequest) throw httpError(409, '该申请已经处理')
    await audit('account_request_approved', { actorId, userId: request.userId, requestId: request.id, type: request.type })
    return { request: publicAccountRequest(updatedRequest), user: publicUser(updatedUser) }
  }
  if (request.type === 'account_delete') {
    await deleteUserBySuperAdmin(actorId, request.userId)
    await requests.updateMany(
      { userId: request.userId, status: 'pending', _id: { $ne: request._id } },
      { $set: { status: 'withdrawn', withdrawnAt: now, updatedAt: now, reviewNote: '账号已注销' } },
    )
    const updatedRequest = await requests.findOneAndUpdate(
      { _id: request._id, status: 'pending' },
      { $set: { ...reviewSet, status: 'approved' } },
      { returnDocument: 'after' },
    )
    if (!updatedRequest) throw httpError(409, '该申请已经处理')
    await audit('account_request_approved', { actorId, userId: request.userId, requestId: request.id, type: request.type })
    return { request: publicAccountRequest(updatedRequest), deleted: true }
  }
  throw httpError(400, '无效的申请类型')
}

export async function sendPasswordChangeCode(userId, ip = '') {
  const user = await usersCollection().findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  if (!user.emailKey || !user.emailVerifiedAt) throw httpError(400, '请先绑定并验证邮箱后再修改密码')
  return issueVerification({ purpose: 'password_change', channel: 'email', target: user.email, key: user.emailKey, userId, ip })
}

export async function changePassword(id, currentPassword, newPassword, emailCode = '') {
  const users = usersCollection()
  const user = await users.findOne({ id, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  if (!passwordMatches(currentPassword, user)) throw httpError(400, '当前密码不正确')
  const next = String(newPassword || '')
  if (next.length < MIN_PASSWORD) throw httpError(400, `新密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (next.length > MAX_PASSWORD) throw httpError(400, '新密码过长')
  if (next === String(currentPassword || '')) throw httpError(400, '新密码不能和当前密码相同')
  if (!user.emailKey || !user.emailVerifiedAt) throw httpError(400, '请先绑定并验证邮箱后再修改密码')
  await consumeVerification({ purpose: 'password_change', userId: user.id, targetKey: user.emailKey, code: emailCode })
  const updated = await users.findOneAndUpdate(
    { id, status: 'active' },
    { $set: { ...passwordHash(next), sessionVersion: Number(user.sessionVersion || 0) + 1, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  await audit('password_changed', { userId: id })
  return publicUser(updated)
}

export async function reviewUser(adminId, targetId, action) {
  if (!['approve', 'reject'].includes(action)) throw httpError(400, '无效的处理方式')
  if (adminId === targetId) throw httpError(400, '不能处理自己的账号')
  const users = usersCollection()
  const admin = await users.findOne({ id: adminId })
  if (!admin || admin.role !== 'super_admin' || admin.status !== 'active') throw httpError(403, '只有超级管理员可以处理注册申请')
  const user = await users.findOne({ id: targetId })
  if (!user) throw httpError(404, '账号不存在')
  if (user.status !== 'pending') throw httpError(409, '该注册申请已处理')
  const now = new Date()
  const updated = action === 'approve'
    ? await users.findOneAndUpdate(
      { _id: user._id, status: 'pending' },
      { $set: { status: 'active', updatedAt: now } },
      { returnDocument: 'after' },
    )
    : await users.findOneAndUpdate(
      { _id: user._id, status: 'pending' },
      { $set: { status: 'rejected', updatedAt: now }, $unset: { email: '', emailKey: '', emailVerifiedAt: '' } },
      { returnDocument: 'after' },
    )
  if (!updated) throw httpError(409, '该注册申请已处理')
  await audit(action === 'approve' ? 'registration_approved' : 'registration_rejected', { actorId: adminId, userId: targetId })
  return publicUser(updated)
}

async function requireSuperAdmin(actorId) {
  const users = usersCollection()
  const actor = await users.findOne({ id: actorId, status: 'active' })
  if (!actor || actor.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  return { users, actor }
}

export async function updateUserBySuperAdmin(actorId, input = {}) {
  const { users, actor } = await requireSuperAdmin(actorId)
  const targetId = String(input.id || '')
  const target = await users.findOne({ id: targetId })
  if (!target) throw httpError(404, '账号不存在')
  if (target.id === actor.id) throw httpError(400, '不能在账号管理中修改自己的超级管理员账号；请到个人资料页修改')
  const targetStatus = target.status || 'active'
  if (!['active', 'disabled'].includes(targetStatus)) throw httpError(400, '待审批或已拒绝的注册申请请到账号审批中处理')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '显示名不能为空')
  const emailInput = cleanText(input.email, 254).toLowerCase()
  if (emailInput && emailInput !== String(target.emailKey || '').toLowerCase()) {
    throw httpError(400, '超级管理员不能直接修改账号邮箱，请通过“信息变更”审批')
  }
  if (input.role !== undefined && String(input.role) !== String(target.role)) {
    throw httpError(400, '系统只保留一个超级管理员，已取消普通管理员角色，不能修改角色')
  }
  const status = input.status === undefined ? targetStatus : input.status
  if (!['active', 'disabled'].includes(status)) throw httpError(400, '账号状态只能设为正常或冻结')
  if (status === 'active' && !(target.email && target.emailKey)) throw httpError(400, '该账号没有可用邮箱，无法设为正常')
  const role = target.role === 'super_admin' ? 'super_admin' : 'user'
  const updated = await users.findOneAndUpdate(
    { id: target.id },
    { $set: { displayName, role, status, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  if (!updated) throw httpError(404, '账号不存在')
  await audit('superadmin_user_updated', { actorId, userId: target.id, role, status })
  return publicUser(updated)
}
export async function deleteUserBySuperAdmin(actorId, targetId) {
  const { users, actor } = await requireSuperAdmin(actorId)
  const target = await users.findOne({ id: String(targetId || '') })
  if (!target) throw httpError(404, '账号不存在')
  if (target.id === actor.id) throw httpError(400, '不能注销自己的账号')
  const archive = await archiveAndDeleteWorkspace(target, actor)
  await users.deleteOne({ _id: target._id })
  deleteAccountAiSettings(target.id)
  const avatarFileId = avatarFileIdFromUrl(target.profile?.avatar)
  if (avatarFileId) await deleteAvatarFile(avatarFileId)
  const now = new Date()
  await verificationsCollection().updateMany(
    { userId: target.id, consumedAt: null },
    { $set: { consumedAt: now } },
  )
  await audit('superadmin_user_deleted', { actorId, userId: target.id, accountId: target.accountId, archiveId: archive.archiveId, counts: archive.counts })
  hasUsersCache = (await users.countDocuments()) > 0
  adminExistsCache = Boolean(await users.findOne({ role: { $in: [...ADMIN_ROLES] }, status: 'active' }))
  return { deleted: true, id: target.id, accountId: target.accountId, archiveId: archive.archiveId, archivedCounts: archive.counts }
}

export async function deleteUsersBySuperAdmin(actorId, idsInput = []) {
  const { users, actor } = await requireSuperAdmin(actorId)
  const ids = [...new Set((Array.isArray(idsInput) ? idsInput : []).map(String).filter(Boolean))]
  if (!ids.length) throw httpError(400, '请选择要注销的账号')
  if (ids.includes(actor.id)) throw httpError(400, '不能注销自己的账号')
  const targets = await users.find({ id: { $in: ids } }).toArray()
  if (targets.length !== ids.length) throw httpError(404, '部分账号不存在，请刷新后重试')
  if (targets.some(user => !['active', 'disabled'].includes(user.status || 'active'))) {
    throw httpError(400, '待审批或已拒绝的注册申请请到账号审批中处理')
  }
  for (const target of targets) {
    await deleteUserBySuperAdmin(actorId, target.id)
  }
  await audit('superadmin_users_deleted_batch', { actorId, userIds: ids, count: ids.length })
  return { deleted: ids.length, ids }
}

async function consumeVerification({ purpose, userId, targetKey, code }) {
  if (!/^\d{6}$/.test(String(code || ''))) throw httpError(400, '请输入 6 位验证码')
  const col = verificationsCollection()
  const doc = await col.findOne({ purpose, userId, targetKey, consumedAt: null }, { sort: { createdAt: -1 } })
  if (!doc) throw httpError(400, '验证码不存在或已过期，请重新发送')
  const now = new Date()
  if (!doc.expiresAt || new Date(doc.expiresAt).getTime() <= now.getTime()) {
    await col.updateOne({ _id: doc._id }, { $set: { consumedAt: now } })
    throw httpError(400, '验证码已过期，请重新发送')
  }
  const attempts = Number(doc.attempts || 0) + 1
  if (!safeEqualHex(doc.codeHash, hashCode(purpose, targetKey, code))) {
    const exhausted = attempts >= CODE_MAX_ATTEMPTS
    await col.updateOne({ _id: doc._id }, { $set: { attempts, ...(exhausted ? { consumedAt: now } : {}) } })
    throw httpError(exhausted ? 429 : 400, exhausted ? '验证码尝试次数过多，请重新发送' : '验证码不正确，请检查后重试')
  }
  const result = await col.updateOne({ _id: doc._id, consumedAt: null }, { $set: { consumedAt: now, attempts } })
  if (result.modifiedCount !== 1) throw httpError(400, '验证码已使用，请重新发送')
  return doc
}

async function issueVerification({ purpose, channel, target, key, userId, ip = '' }) {
  const status = notificationStatus()
  if (channel !== 'email') throw httpError(400, '目前只支持邮箱验证')
  if (!status.emailConfigured) throw httpError(503, '邮件发送服务未配置，请联系管理员')
  const col = verificationsCollection()
  const now = new Date()
  const recent = await col.findOne({ purpose, targetKey: key }, { sort: { createdAt: -1 } })
  if (recent) {
    const elapsed = now.getTime() - new Date(recent.createdAt).getTime()
    if (elapsed < CODE_COOLDOWN_MS) {
      throw httpError(429, `验证码刚刚发送过，请 ${Math.ceil((CODE_COOLDOWN_MS - elapsed) / 1000)} 秒后再试`)
    }
  }
  const hourAgo = new Date(now.getTime() - 60 * 60_000)
  if ((await col.countDocuments({ purpose, targetKey: key, createdAt: { $gte: hourAgo } })) >= CODE_MAX_PER_HOUR) {
    throw httpError(429, '验证码发送次数过多，请一小时后再试')
  }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)
  const insert = await col.insertOne({
    purpose, userId, targetType: channel, targetKey: key, codeHash: hashCode(purpose, key, code),
    createdAt: now, expiresAt, expireAt: new Date(expiresAt.getTime() + 24 * 60 * 60_000),
    consumedAt: null, attempts: 0, ip: cleanText(ip, 64),
  })
  await col.updateMany({ purpose, userId, targetKey: key, _id: { $ne: insert.insertedId }, consumedAt: null }, { $set: { consumedAt: now } })
  try {
    await sendVerificationMessage({ channel, target, code, purpose, expiresInMinutes: 10 })
  } catch (error) {
    await col.deleteOne({ _id: insert.insertedId })
    await audit('verification_send_failed', { purpose, channel, userId })
    throw error
  }
  await audit('verification_sent', { purpose, channel, userId })
  return { channel, target: maskIdentity(channel, target), expiresInMinutes: 10, resendAfter: 60 }
}

export async function sendIdentityCode(userId, type, value, ip = '') {
  const identity = identityFor(type, value)
  const users = usersCollection()
  const user = await users.findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  if (user.emailKey === identity.key) throw httpError(400, '该邮箱已经绑定在当前账号')
  const conflict = await users.findOne({ emailKey: identity.key, id: { $ne: userId } })
  if (conflict) throw httpError(409, '该邮箱已被其他账号绑定')
  return issueVerification({ purpose: identity.purpose, channel: identity.channel, target: identity.target, key: identity.key, userId, ip })
}

export async function verifyIdentityCode(userId, type, value, code) {
  const identity = identityFor(type, value)
  const users = usersCollection()
  const user = await users.findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  if (user.emailKey === identity.key) throw httpError(400, '该邮箱已经绑定在当前账号')
  await consumeVerification({ purpose: identity.purpose, userId, targetKey: identity.key, code })
  const conflict = await users.findOne({ emailKey: identity.key, id: { $ne: userId } })
  if (conflict) throw httpError(409, '该邮箱已被其他账号绑定')
  const now = new Date()
  let updated
  try {
    updated = await users.findOneAndUpdate(
      { id: userId, status: 'active' },
      { $set: { email: identity.target, emailKey: identity.key, emailVerifiedAt: now, updatedAt: now } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, '该邮箱已被其他账号绑定')
    throw error
  }
  if (!updated) throw httpError(401, '账号不可用，请重新登录')
  await audit('email_verified', { userId, channel: 'email' })
  return publicUser(updated)
}

export async function sendLoginCode(identifier, ip = '') {
  const raw = String(identifier || '').trim()
  if (!raw) throw httpError(400, '请输入已验证的邮箱')
  if (!raw.includes('@')) throw httpError(400, '登录验证码只支持已验证的邮箱')
  const email = normalizeEmail(raw)
  const status = notificationStatus()
  if (!status.emailConfigured) throw httpError(503, '邮件发送服务未配置，请联系管理员')
  const user = await usersCollection().findOne({ emailKey: email, status: 'active' })
  if (user) {
    await issueVerification({ purpose: 'login_code', channel: 'email', target: email, key: email, userId: user.id, ip })
  }
  return { channel: 'email', expiresInMinutes: 10, resendAfter: 60 }
}

export async function verifyLoginCode(identifier, code) {
  const raw = String(identifier || '').trim()
  if (!raw) throw httpError(400, '请输入已验证的邮箱')
  if (!raw.includes('@')) throw httpError(400, '登录验证码只支持已验证的邮箱')
  const email = normalizeEmail(raw)
  const users = usersCollection()
  const user = await users.findOne({ emailKey: email, status: 'active' })
  if (!user) throw httpError(400, '验证码不正确或已过期，请重新发送')
  await consumeVerification({ purpose: 'login_code', userId: user.id, targetKey: email, code })
  const lastLoginAt = new Date()
  await users.updateOne({ _id: user._id }, { $set: { lastLoginAt } })
  await audit('login_code', { userId: user.id, channel: 'email' })
  return { ok: true, user: publicUser({ ...user, lastLoginAt }) }
}

export async function requestPasswordReset(identifier, ip = '') {
  const raw = String(identifier || '').trim()
  if (!raw.includes('@')) throw httpError(400, '找回密码请填写已验证的邮箱')
  const email = normalizeEmail(raw)
  if (!notificationStatus().emailConfigured) throw httpError(503, '邮件发送服务未配置，请联系管理员')
  const user = await usersCollection().findOne({ emailKey: email, status: 'active' })
  if (user) {
    await issueVerification({ purpose: 'reset_password', channel: 'email', target: email, key: email, userId: user.id, ip })
  }
  return { channel: 'email', expiresInMinutes: 10, resendAfter: 60 }
}

export async function resetPassword(identifier, code, newPassword) {
  const raw = String(identifier || '').trim()
  if (!raw.includes('@')) throw httpError(400, '找回密码请填写已验证的邮箱')
  const email = normalizeEmail(raw)
  const next = String(newPassword || '')
  if (next.length < MIN_PASSWORD) throw httpError(400, `新密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (next.length > MAX_PASSWORD) throw httpError(400, '新密码过长')
  const users = usersCollection()
  const user = await users.findOne({ emailKey: email, status: 'active' })
  if (!user) throw httpError(400, '验证码不正确或已过期，请重新发送')
  await consumeVerification({ purpose: 'reset_password', userId: user.id, targetKey: email, code })
  await users.updateOne(
    { _id: user._id },
    { $set: { ...passwordHash(next), sessionVersion: Number(user.sessionVersion || 0) + 1, updatedAt: new Date() } },
  )
  await audit('password_reset', { userId: user.id, channel: 'email' })
  return { ok: true }
}
