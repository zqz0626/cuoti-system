import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { mongoDatabase } from './mongo-store.js'
import { notificationStatus, sendVerificationMessage } from './notify.js'

const USERNAME_RE = /^[\p{L}\p{N}_.-]{2,32}$/u
const FIELD_LIMITS = { displayName: 40, school: 80, subject: 60, contact: 80, bio: 400 }
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128
const CODE_TTL_MS = 10 * 60_000
const CODE_COOLDOWN_MS = 60_000
const CODE_MAX_PER_HOUR = 5
const CODE_MAX_ATTEMPTS = 5
const DUMMY_SALT = 'cuoti-account-password-dummy'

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

function auditCollection() {
  return mongoDatabase()?.collection('account_audit') || null
}

async function audit(event, data = {}) {
  try {
    const col = auditCollection()
    if (col) await col.insertOne({ at: new Date(), event, ...data })
  } catch {}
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

function normalizePhone(value) {
  let phone = String(value || '').trim().replace(/[\s\-()]/g, '')
  if (/^1[3-9]\d{9}$/.test(phone)) phone = `+86${phone}`
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw httpError(400, '手机号格式不正确，请填写 +国家码 和号码，或 11 位大陆手机号')
  return phone
}

function identityFor(type, value) {
  if (type === 'email') {
    const target = normalizeEmail(value)
    return { channel: 'email', type, target, key: target, purpose: 'bind_email' }
  }
  if (type === 'phone') {
    const target = normalizePhone(value)
    return { channel: 'phone', type, target, key: target, purpose: 'bind_phone' }
  }
  throw httpError(400, '只支持绑定邮箱或手机号')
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

function profileFromInput(input = {}) {
  return {
    school: cleanText(input.school, FIELD_LIMITS.school),
    subject: cleanText(input.subject, FIELD_LIMITS.subject),
    contact: cleanText(input.contact, FIELD_LIMITS.contact),
    bio: cleanText(input.bio, FIELD_LIMITS.bio),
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
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role === 'admin' ? 'admin' : 'user',
    status: user.status || 'active',
    profile: profileFromInput(user.profile || {}),
    email: user.email || '',
    emailVerifiedAt: iso(user.emailVerifiedAt),
    phone: user.phone || '',
    phoneVerifiedAt: iso(user.phoneVerifiedAt),
    createdAt: iso(user.createdAt),
    updatedAt: iso(user.updatedAt),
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
  await users.createIndex({ id: 1 }, { unique: true })
  await users.createIndex({ usernameKey: 1 }, { unique: true })
  await users.createIndex({ emailKey: 1 }, { unique: true, partialFilterExpression: { emailKey: { $type: 'string' } } })
  await users.createIndex({ phoneKey: 1 }, { unique: true, partialFilterExpression: { phoneKey: { $type: 'string' } } })
  await verifications.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 })
  await verifications.createIndex({ purpose: 1, targetKey: 1, createdAt: -1 })
  await verifications.createIndex({ userId: 1, purpose: 1, createdAt: -1 })
  await audits.createIndex({ at: -1 })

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
          doc.role = doc.role === 'admin' ? 'admin' : 'user'
          doc.status = ['pending', 'active', 'rejected'].includes(doc.status) ? doc.status : 'active'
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

  hasUsersCache = (await users.countDocuments()) > 0
  adminExistsCache = Boolean(await users.findOne({ role: 'admin', status: 'active' }))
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
          role: 'admin', status: 'active', ...passwordHash(password), updatedAt: now,
          sessionVersion: Number(existing.sessionVersion || 0) + 1,
        },
      })
    } else {
      await users.insertOne({
        id: crypto.randomUUID(), username: name, usernameKey: key, displayName: '管理员',
        role: 'admin', status: 'active', profile: { school: '', subject: '', contact: '', bio: '' },
        createdAt: now, updatedAt: now, sessionVersion: 0, ...passwordHash(password),
      })
    }
    await audit('admin_seeded', { username: name })
    adminSeeded = true
    adminExistsCache = true
    hasUsersCache = true
  }
  return { ready: true, migrated, adminSeeded }
}

export async function authenticate(identifier, password) {
  const users = usersCollection()
  const raw = String(identifier || '').trim()
  const key = raw.toLowerCase()
  const clauses = [{ usernameKey: key }]
  if (raw.includes('@')) {
    try { clauses.push({ emailKey: normalizeEmail(raw) }) } catch {}
  } else {
    try { clauses.push({ phoneKey: normalizePhone(raw) }) } catch {}
  }
  const user = await users.findOne({ $or: clauses })
  if (!user) {
    try { crypto.scryptSync(String(password ?? ''), DUMMY_SALT, 64) } catch {}
    return { ok: false, reason: 'invalid' }
  }
  if (!passwordMatches(password, user)) return { ok: false, reason: 'invalid' }
  if (user.status === 'pending') return { ok: false, reason: 'pending' }
  if (user.status !== 'active') return { ok: false, reason: 'disabled' }
  const lastLoginAt = new Date()
  await users.updateOne({ _id: user._id }, { $set: { lastLoginAt } })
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
  const username = cleanText(input.username, 32)
  if (!USERNAME_RE.test(username)) throw httpError(400, '用户名需为 2–32 个字符，只能包含文字、数字、下划线、点和短横线')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '请填写显示名或姓名')
  const email = normalizeEmail(input.email)
  const password = String(input.password || '')
  if (password.length < MIN_PASSWORD) throw httpError(400, `密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (password.length > MAX_PASSWORD) throw httpError(400, '密码过长')
  const users = usersCollection()
  if (await users.findOne({ usernameKey: usernameKey(username) })) throw httpError(409, '用户名已被使用')
  if (await users.findOne({ emailKey: email })) throw httpError(409, '该邮箱已被注册')
  await consumeVerification({ purpose: 'register_email', userId: null, targetKey: email, code: input.emailCode })
  const now = new Date()
  const status = mode === 'open' ? 'active' : 'pending'
  const user = {
    id: crypto.randomUUID(), username, usernameKey: usernameKey(username), displayName,
    email, emailKey: email, emailVerifiedAt: now,
    role: 'user', status, profile: profileFromInput(input),
    createdAt: now, updatedAt: now, sessionVersion: 0, ...passwordHash(password),
  }
  try {
    await users.insertOne(user)
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, '用户名或邮箱已被使用')
    throw error
  }
  hasUsersCache = true
  await audit('registration_created', { userId: user.id, username })
  return { user: publicUser(user), pending: status === 'pending' }
}

export async function updateProfile(id, input = {}) {
  const users = usersCollection()
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '显示名不能为空')
  const updated = await users.findOneAndUpdate(
    { id, status: 'active' },
    { $set: { displayName, profile: profileFromInput(input), updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  if (!updated) throw httpError(401, '账号不可用，请重新登录')
  await audit('profile_updated', { userId: id })
  return publicUser(updated)
}

export async function changePassword(id, currentPassword, newPassword) {
  const users = usersCollection()
  const user = await users.findOne({ id, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  if (!passwordMatches(currentPassword, user)) throw httpError(400, '当前密码不正确')
  const next = String(newPassword || '')
  if (next.length < MIN_PASSWORD) throw httpError(400, `新密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (next.length > MAX_PASSWORD) throw httpError(400, '新密码过长')
  if (next === String(currentPassword || '')) throw httpError(400, '新密码不能和当前密码相同')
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
  if (!admin || admin.role !== 'admin' || admin.status !== 'active') throw httpError(403, '只有管理员可以处理注册申请')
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
  if ((channel === 'email' && !status.emailConfigured) || (channel === 'phone' && !status.smsConfigured)) {
    throw httpError(503, channel === 'email' ? '邮件发送服务未配置，请联系管理员' : '短信发送服务未配置，请联系管理员')
  }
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
  const field = identity.channel === 'email' ? 'email' : 'phone'
  if (user[`${field}Key`] === identity.key) throw httpError(400, `该${identity.channel === 'email' ? '邮箱' : '手机号'}已经绑定在当前账号`)
  const conflict = await users.findOne({ [`${field}Key`]: identity.key, id: { $ne: userId } })
  if (conflict) throw httpError(409, `该${identity.channel === 'email' ? '邮箱' : '手机号'}已被其他账号绑定`)
  return issueVerification({ purpose: identity.purpose, channel: identity.channel, target: identity.target, key: identity.key, userId, ip })
}

export async function verifyIdentityCode(userId, type, value, code) {
  const identity = identityFor(type, value)
  const users = usersCollection()
  const user = await users.findOne({ id: userId, status: 'active' })
  if (!user) throw httpError(401, '账号不可用，请重新登录')
  const field = identity.channel === 'email' ? 'email' : 'phone'
  if (user[`${field}Key`] === identity.key) throw httpError(400, `该${identity.channel === 'email' ? '邮箱' : '手机号'}已经绑定在当前账号`)
  await consumeVerification({ purpose: identity.purpose, userId, targetKey: identity.key, code })
  const conflict = await users.findOne({ [`${field}Key`]: identity.key, id: { $ne: userId } })
  if (conflict) throw httpError(409, `该${identity.channel === 'email' ? '邮箱' : '手机号'}已被其他账号绑定`)
  const now = new Date()
  let updated
  try {
    updated = await users.findOneAndUpdate(
      { id: userId, status: 'active' },
      { $set: { [field]: identity.target, [`${field}Key`]: identity.key, [`${field}VerifiedAt`]: now, updatedAt: now } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, `该${identity.channel === 'email' ? '邮箱' : '手机号'}已被其他账号绑定`)
    throw error
  }
  if (!updated) throw httpError(401, '账号不可用，请重新登录')
  await audit(identity.channel === 'email' ? 'email_verified' : 'phone_verified', { userId, channel: identity.channel })
  return publicUser(updated)
}

export async function sendLoginCode(identifier, ip = '') {
  const raw = String(identifier || '').trim()
  if (!raw) throw httpError(400, '请输入已验证的邮箱或手机号')
  const isEmail = raw.includes('@')
  const identity = isEmail
    ? { channel: 'email', target: normalizeEmail(raw), key: normalizeEmail(raw) }
    : { channel: 'phone', target: normalizePhone(raw), key: normalizePhone(raw) }
  const status = notificationStatus()
  if ((identity.channel === 'email' && !status.emailConfigured) || (identity.channel === 'phone' && !status.smsConfigured)) {
    throw httpError(503, identity.channel === 'email' ? '邮件发送服务未配置，请联系管理员' : '短信发送服务未配置，请联系管理员')
  }
  const user = await usersCollection().findOne({ [`${identity.channel}Key`]: identity.key, status: 'active' })
  if (user) {
    await issueVerification({ purpose: 'login_code', channel: identity.channel, target: identity.target, key: identity.key, userId: user.id, ip })
  }
  return { channel: identity.channel, expiresInMinutes: 10, resendAfter: 60 }
}

export async function verifyLoginCode(identifier, code) {
  const raw = String(identifier || '').trim()
  if (!raw) throw httpError(400, '请输入已验证的邮箱或手机号')
  const isEmail = raw.includes('@')
  const identity = isEmail
    ? { channel: 'email', target: normalizeEmail(raw), key: normalizeEmail(raw) }
    : { channel: 'phone', target: normalizePhone(raw), key: normalizePhone(raw) }
  const users = usersCollection()
  const user = await users.findOne({ [`${identity.channel}Key`]: identity.key, status: 'active' })
  if (!user) throw httpError(400, '验证码不正确或已过期，请重新发送')
  await consumeVerification({ purpose: 'login_code', userId: user.id, targetKey: identity.key, code })
  const lastLoginAt = new Date()
  await users.updateOne({ _id: user._id }, { $set: { lastLoginAt } })
  await audit('login_code', { userId: user.id, channel: identity.channel })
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
