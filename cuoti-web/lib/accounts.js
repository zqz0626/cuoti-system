import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

const USERNAME_RE = /^[\p{L}\p{N}_.-]{2,32}$/u
const FIELD_LIMITS = { displayName: 40, school: 80, subject: 60, contact: 80, bio: 400 }
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

function usersFile() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return process.env.CUOTI_USERS_FILE || path.join(home, 'users.json')
}

function httpError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function readStore() {
  const file = usersFile()
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, users: [] }
    throw error
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('账号数据文件格式损坏，请检查 users.json')
  }
  return { version: 1, users: Array.isArray(parsed?.users) ? parsed.users : [] }
}

function writeStore(store) {
  const file = usersFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify({ version: 1, users: store.users }, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temp, file)
  try { fs.chmodSync(file, 0o600) } catch {}
}

function usernameKey(value) {
  return String(value || '').trim().toLowerCase()
}

function cleanText(value, max) {
  return String(value ?? '').trim().slice(0, max)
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

export function publicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role === 'admin' ? 'admin' : 'user',
    status: user.status || 'active',
    profile: profileFromInput(user.profile || {}),
    createdAt: user.createdAt || '',
    updatedAt: user.updatedAt || '',
    sessionVersion: Number(user.sessionVersion || 0),
  }
}

export function registrationMode() {
  const value = String(process.env.CUOTI_REGISTRATION_MODE || 'approval').toLowerCase()
  return ['open', 'approval', 'disabled'].includes(value) ? value : 'approval'
}

export function usersExist() {
  return readStore().users.length > 0
}

export function hasActiveAdmin() {
  return readStore().users.some(user => user.role === 'admin' && user.status === 'active')
}

export function bootstrapAdmin(username, password) {
  if (!password) return null
  const store = readStore()
  if (store.users.some(user => user.role === 'admin' && user.status === 'active')) return null
  const name = cleanText(username || 'admin', 32) || 'admin'
  if (!USERNAME_RE.test(name)) throw new Error('CUOTI_USERNAME 不是合法用户名')
  const key = usernameKey(name)
  const now = new Date().toISOString()
  let user = store.users.find(item => item.usernameKey === key)
  if (!user) {
    user = {
      id: crypto.randomUUID(),
      username: name,
      usernameKey: key,
      displayName: '管理员',
      role: 'admin',
      status: 'active',
      profile: { school: '', subject: '', contact: '', bio: '' },
      createdAt: now,
      updatedAt: now,
      sessionVersion: 0,
    }
    store.users.push(user)
  }
  user.role = 'admin'
  user.status = 'active'
  Object.assign(user, passwordHash(password))
  user.updatedAt = now
  user.sessionVersion = Number(user.sessionVersion || 0) + 1
  writeStore(store)
  return publicUser(user)
}

export function authenticate(username, password) {
  const store = readStore()
  const user = store.users.find(item => item.usernameKey === usernameKey(username))
  if (!user || !passwordMatches(password, user)) return { ok: false, reason: 'invalid' }
  if (user.status === 'pending') return { ok: false, reason: 'pending' }
  if (user.status !== 'active') return { ok: false, reason: 'disabled' }
  return { ok: true, user: publicUser(user) }
}

export function getSessionUser(id, sessionVersion) {
  const user = readStore().users.find(item => item.id === id)
  if (!user || user.status !== 'active' || Number(user.sessionVersion || 0) !== Number(sessionVersion)) return null
  return publicUser(user)
}

export function getAccount(id) {
  return publicUser(readStore().users.find(item => item.id === id))
}

export function listUsers() {
  return readStore().users.map(publicUser)
}

export function createRegistration(input = {}) {
  const mode = registrationMode()
  if (mode === 'disabled') throw httpError(403, '当前未开放注册，请联系管理员')
  const username = cleanText(input.username, 32)
  if (!USERNAME_RE.test(username)) throw httpError(400, '用户名需为 2–32 个字符，只能包含文字、数字、下划线、点和短横线')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '请填写显示名或姓名')
  const password = String(input.password || '')
  if (password.length < MIN_PASSWORD) throw httpError(400, `密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (password.length > MAX_PASSWORD) throw httpError(400, '密码过长')
  const store = readStore()
  if (store.users.some(user => user.usernameKey === usernameKey(username))) throw httpError(409, '用户名已被使用')
  const now = new Date().toISOString()
  const status = mode === 'open' ? 'active' : 'pending'
  const user = {
    id: crypto.randomUUID(),
    username,
    usernameKey: usernameKey(username),
    displayName,
    role: 'user',
    status,
    profile: profileFromInput(input),
    createdAt: now,
    updatedAt: now,
    sessionVersion: 0,
    ...passwordHash(password),
  }
  store.users.push(user)
  writeStore(store)
  return { user: publicUser(user), pending: status === 'pending' }
}

export function updateProfile(id, input = {}) {
  const store = readStore()
  const user = store.users.find(item => item.id === id)
  if (!user || user.status !== 'active') throw httpError(401, '账号不可用，请重新登录')
  const displayName = cleanText(input.displayName, FIELD_LIMITS.displayName)
  if (!displayName) throw httpError(400, '显示名不能为空')
  user.displayName = displayName
  user.profile = profileFromInput(input)
  user.updatedAt = new Date().toISOString()
  writeStore(store)
  return publicUser(user)
}

export function changePassword(id, currentPassword, newPassword) {
  const store = readStore()
  const user = store.users.find(item => item.id === id)
  if (!user || user.status !== 'active') throw httpError(401, '账号不可用，请重新登录')
  if (!passwordMatches(currentPassword, user)) throw httpError(400, '当前密码不正确')
  const next = String(newPassword || '')
  if (next.length < MIN_PASSWORD) throw httpError(400, `新密码至少需要 ${MIN_PASSWORD} 个字符`)
  if (next.length > MAX_PASSWORD) throw httpError(400, '新密码过长')
  Object.assign(user, passwordHash(next))
  user.sessionVersion = Number(user.sessionVersion || 0) + 1
  user.updatedAt = new Date().toISOString()
  writeStore(store)
  return publicUser(user)
}

export function reviewUser(adminId, targetId, action) {
  if (!['approve', 'reject'].includes(action)) throw httpError(400, '无效的处理方式')
  if (adminId === targetId) throw httpError(400, '不能处理自己的账号')
  const store = readStore()
  const admin = store.users.find(item => item.id === adminId)
  if (!admin || admin.role !== 'admin' || admin.status !== 'active') throw httpError(403, '只有管理员可以处理注册申请')
  const user = store.users.find(item => item.id === targetId)
  if (!user) throw httpError(404, '账号不存在')
  if (user.status !== 'pending') throw httpError(409, '该注册申请已处理')
  user.status = action === 'approve' ? 'active' : 'rejected'
  user.updatedAt = new Date().toISOString()
  writeStore(store)
  return publicUser(user)
}
