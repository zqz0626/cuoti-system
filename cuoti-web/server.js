import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildDashboard, readCardDetail, readAsset, helpDocs } from './lib/data.js'
import { savePaper, listPapers, recordPaperResults, adjustReviewCount, deletePaper } from './lib/paper.js'
import { taxonomyData, analyzeDraft, saveIntakeCard } from './lib/intake.js'
import { publicAiConfig, saveAiConfig, activateAiConfig, deleteAiConfig, saveAiPromptSettings, saveAiPromptStandard, restoreDefaultStandards, setScenarioDefaultStandard, saveAiPromptTemplate, deleteAiPromptTemplate, deleteDefaultPromptOutline, restoreDefaultPromptOutline, resetAiPrompts, testAiConfig, bindLegacyAiSettings } from './lib/ai-config.js'
import { addStudent } from './lib/students.js'
import { initMongo, mongoEnabled, mongoStatus, mongoDatabase, syncFromFiles, readMongoDashboard, readMongoCard, mongoAddStudent, mongoUpdateStudent, mongoSaveCard, mongoUpdateCard, mongoUpdateReviews, mongoAdjustReviewCount, mongoSavePaper, mongoListPapers, mongoDeletePaper, mongoRecordPaperResults, mongoStudentReport, mongoDocuments, mongoListReports, mongoSaveReport, mongoDeleteReport, mongoListProfileAnalyses, mongoSaveProfileAnalysis, mongoUpdateProfileAnalysis, mongoDeleteProfileAnalysis, mongoGetCardDoc, mongoSaveSimilarItems, claimUnownedData } from './lib/mongo-store.js'
import { listDataAudits, getDataAudit, listDataAuditLog, listAccountAuditSummaries, getAccountAudit, listAccountAuditSummariesPage, getAccountAuditOverview, queryAccountAuditSection, getAccountAuditItem, listAllAuditLogs, getDataAuditOverview, queryArchiveAuditSection, getArchiveAuditItem } from './lib/data-audit.js'
import { exportCatalog, buildExportPackage, buildProfileExportPackage, previewImportPackage, importExportPackage, listImportHistory, recordExportHistory, listExportHistory, getImportedFile, transferExportToAccount, paperPdfHtml, reportPdfHtml } from './lib/data-transfer.js'
import { runAnalysis, listScenarios } from './lib/analysis.js'
import { markdownSection, normalizeSimilarAnalysis, normalizeSimilarItems } from './lib/similar.js'
import { initAccounts, authRequired, registrationAvailable, authenticate, changePassword, createRegistration, getSessionUser, listUsers, listUsersAdmin, registrationMode, reviewUser, updateUserBySuperAdmin, deleteUserBySuperAdmin, deleteUsersBySuperAdmin, updateProfile, getAccountAvatar, sendIdentityCode, verifyIdentityCode, sendLoginCode, verifyLoginCode, sendRegistrationEmailCode, requestPasswordReset, resetPassword, accountStoreReady, listAccountRequests, listAccountRequestsPage, createAccountRequest, updateAccountRequest, withdrawAccountRequest, deleteAccountRequest, deleteAccountRequestsBatch, reviewAccountRequest, sendPasswordChangeCode } from './lib/accounts.js'
import { notificationStatus } from './lib/notify.js'
import { enterWorkspace } from './lib/workspace.js'
import { createJobQueue } from './lib/job-queue.js'
import { createConcurrencyLimiter } from './lib/concurrency.js'
import { formatAccessLog } from './lib/access-log.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, 'public')
const PORT = Number(process.env.CUOTI_WEB_PORT || 8787)
const HOST = process.env.CUOTI_WEB_HOST || '127.0.0.1'
const PASSWORD = process.env.CUOTI_PASSWORD || ''
const USERNAME = process.env.CUOTI_USERNAME || 'admin'
const SESSION_SECRET = process.env.CUOTI_SESSION_SECRET || crypto.randomBytes(32).toString('hex')
const SESSION_COOKIE = 'cuoti_session'
const SESSION_TTL = 7 * 24 * 60 * 60
const loginAttempts = new Map()
const registerAttempts = new Map()
const passwordResetAttempts = new Map()
const pendingImportUploads = new Map()
const IMPORT_PREVIEW_TTL_MS = 30 * 60 * 1000
let jobQueue = null
// 同时运行的 Chromium 打印进程上限（所有 PDF 导出入口共用，含后台任务）
const pdfLimiter = createConcurrencyLimiter({ max: Number(process.env.CUOTI_PDF_CONCURRENCY) || 2 })
const ACCESS_LOG_ENABLED = process.env.CUOTI_ACCESS_LOG === '1'
if (PASSWORD && PASSWORD.length < 12) console.warn('警告：CUOTI_PASSWORD 少于 12 个字符，建议使用更强的密码。')

function cleanupPendingImports() {
  const now = Date.now()
  for (const [token, item] of pendingImportUploads) {
    if (!item || now - Number(item.createdAt || 0) > IMPORT_PREVIEW_TTL_MS) pendingImportUploads.delete(token)
  }
}

function jobStringArray(value) {
  return Array.isArray(value) ? [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))] : []
}

function savePendingImport(ownerId, buffer) {
  cleanupPendingImports()
  const token = crypto.randomUUID()
  pendingImportUploads.set(token, { ownerId: String(ownerId), buffer, createdAt: Date.now() })
  return token
}

function getPendingImport(ownerId, token) {
  cleanupPendingImports()
  const item = pendingImportUploads.get(String(token || ''))
  if (!item || String(item.ownerId) !== String(ownerId)) return null
  return item
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function safeEqualText(left, right) {
  const a = crypto.createHash('sha256').update(String(left)).digest()
  const b = crypto.createHash('sha256').update(String(right)).digest()
  return crypto.timingSafeEqual(a, b)
}

function sessionToken(user) {
  const expires = Date.now() + SESSION_TTL * 1000
  const version = Number(user.sessionVersion || 0)
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(`${expires}.${user.id}.${version}`).digest('hex')
  return `${expires}.${user.id}.${version}.${signature}`
}

function cookies(req) {
  const out = {}
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=')
    if (at === -1) continue
    out[part.slice(0, at).trim()] = decodeURIComponent(part.slice(at + 1).trim())
  }
  return out
}

async function sessionUser(req) {
  const token = cookies(req)[SESSION_COOKIE] || ''
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [expires, userId, version, signature] = parts
  if (!/^\d+$/.test(expires) || Number(expires) < Date.now() || !/^\d+$/.test(version)) return null
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(`${expires}.${userId}.${version}`).digest('hex')
  if (!safeEqualText(signature, expected)) return null
  return await getSessionUser(userId, version)
}

async function isAuthenticated(req) {
  return !authRequired() || Boolean(await sessionUser(req))
}

function isSecureRequest(req) {
  return Boolean(req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' || process.env.CUOTI_SECURE_COOKIE === '1')
}

function setSession(req, res, user) {
  const secure = isSecureRequest(req) ? '; Secure' : ''
  res.setHeader('set-cookie', `${SESSION_COOKIE}=${encodeURIComponent(sessionToken(user))}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL}${secure}`)
}

function clearSession(req, res) {
  const secure = isSecureRequest(req) ? '; Secure' : ''
  res.setHeader('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`)
}

function loginAllowed(ip) {
  const now = Date.now()
  if (loginAttempts.size > 1000) {
    for (const [key, item] of loginAttempts) if (item.reset <= now) loginAttempts.delete(key)
  }
  const item = loginAttempts.get(ip) || { count: 0, reset: now + 60_000 }
  if (item.reset <= now) { item.count = 0; item.reset = now + 60_000 }
  item.count += 1
  loginAttempts.set(ip, item)
  return item.count <= 10
}

function loginClientIp(req) {
  const raw = String(req.socket.remoteAddress || 'unknown')
  const direct = raw.startsWith('::ffff:') ? raw.slice(7) : raw
  const trustedPeer = direct === '::1' || direct === '127.0.0.1' || direct.startsWith('::ffff:127.') ||
    direct.startsWith('10.') || direct.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(direct)
  if (!trustedPeer) return direct
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(value => value.trim()).filter(Boolean)
  return chain.length ? chain[chain.length - 1] : direct
}

function registrationAllowed(ip) {
  const now = Date.now()
  if (registerAttempts.size > 1000) {
    for (const [key, item] of registerAttempts) if (item.reset <= now) registerAttempts.delete(key)
  }
  const item = registerAttempts.get(ip) || { count: 0, reset: now + 10 * 60_000 }
  if (item.reset <= now) { item.count = 0; item.reset = now + 10 * 60_000 }
  item.count += 1
  registerAttempts.set(ip, item)
  return item.count <= 5
}

function passwordResetAllowed(ip) {
  const now = Date.now()
  if (passwordResetAttempts.size > 1000) {
    for (const [key, item] of passwordResetAttempts) if (item.reset <= now) passwordResetAttempts.delete(key)
  }
  const item = passwordResetAttempts.get(ip) || { count: 0, reset: now + 15 * 60_000 }
  if (item.reset <= now) { item.count = 0; item.reset = now + 15 * 60_000 }
  item.count += 1
  passwordResetAttempts.set(ip, item)
  return item.count <= 10
}

function readBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
    if (size > maxBytes) {
        reject(new Error('请求内容太大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
      } catch {
        reject(new Error('请求格式无效'))
      }
    })
    req.on('error', reject)
  })
}

function readRawBody(req, limit = 200 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('文件太大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function dashboardRoot() {
  const data = buildDashboard()
  return data && data.configured ? data.root : null
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const file = path.resolve(PUBLIC, rel)
  const prefix = PUBLIC.endsWith(path.sep) ? PUBLIC : PUBLIC + path.sep
  if (file !== PUBLIC && !file.startsWith(prefix)) {
    res.writeHead(403)
    res.end('forbidden')
    return
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404)
    res.end('not found')
    return
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
  fs.createReadStream(file).pipe(res)
}

function edgePath() {
  const candidates = [
    process.env.CUOTI_CHROME,
    process.env.CUOTI_EDGE,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean)
  return candidates.find(file => fs.existsSync(file)) || ''
}

function printPdf(html, filename) {
  return pdfLimiter.run(() => printPdfWorker(html, filename))
}

function printPdfWorker(html, filename) {
  return new Promise((resolve, reject) => {
    const edge = edgePath()
    if (!edge) {
      reject(new Error('找不到 Edge，无法导出 PDF'))
      return
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuoti-pdf-'))
    const source = path.join(dir, 'paper.html')
    const target = path.join(dir, 'paper.pdf')
    const profile = path.join(dir, 'profile')
    fs.writeFileSync(source, html, 'utf8')
    const sourceUrl = source.replace(/\\/g, '/')
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profile}`,
      '--no-pdf-header-footer',
      '--run-all-compositor-stages-before-draw',
      '--virtual-time-budget=5000',
      `--print-to-pdf=${target}`,
      sourceUrl.startsWith('/') ? `file://${sourceUrl}` : `file:///${sourceUrl}`,
    ]
    if (process.env.CUOTI_NO_SANDBOX === '1' || process.platform === 'linux') {
      args.unshift('--no-sandbox', '--disable-dev-shm-usage')
    }
    const child = spawn(edge, args, { windowsHide: true, stdio: 'ignore' })
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        if (error) reject(error)
        else {
          const data = fs.readFileSync(target)
          if (data.subarray(0, 5).toString() !== '%PDF-') throw new Error('Edge 没有生成有效 PDF')
          resolve(data)
        }
      } catch (err) {
        reject(err)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(new Error('导出 PDF 超时'))
    }, 30000)
    child.on('error', finish)
    child.on('exit', code => {
      if (code !== 0) finish(new Error(`Edge 导出失败（${code}）`))
      else finish()
    })
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || HOST}`)
  if (ACCESS_LOG_ENABLED) {
    const startedAt = process.hrtime.bigint()
    const requestId = crypto.randomBytes(4).toString('hex')
    res.setHeader('x-request-id', requestId)
    let accessLogged = false
    const writeAccessLog = () => {
      if (accessLogged) return
      accessLogged = true
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
      console.log(formatAccessLog({ id: requestId, method: req.method, pathname: url.pathname, status: res.statusCode, durationMs }))
    }
    res.on('finish', writeAccessLog)
    res.on('close', writeAccessLog)
  }
  try {
    if (url.pathname === '/logout') {
      clearSession(req, res)
      res.writeHead(302, { location: authRequired() ? '/login' : '/' })
      res.end()
      return
    }
    if (authRequired() && (url.pathname === '/login' || url.pathname === '/login.html')) {
      if (await isAuthenticated(req)) {
        res.writeHead(302, { location: '/' })
        res.end()
        return
      }
      serveStatic(res, '/login.html')
      return
    }
    if (url.pathname === '/register' || url.pathname === '/register.html') {
      if (authRequired() && await isAuthenticated(req)) {
        res.writeHead(302, { location: '/' })
        res.end()
        return
      }
      serveStatic(res, '/register.html')
      return
    }
    if (url.pathname === '/reset-password' || url.pathname === '/reset-password.html') {
      if (!authRequired()) {
        res.writeHead(302, { location: '/' })
        res.end()
        return
      }
      serveStatic(res, '/reset-password.html')
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/auth/config') {
      json(res, 200, {
        ok: true,
        data: {
          authRequired: authRequired(), registrationMode: registrationMode(),
          registrationEnabled: registrationAvailable() && notificationStatus().emailConfigured, registrationEmailRequired: true,
          accountsReady: accountStoreReady(), ...notificationStatus(),
        },
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/register/email/send') {
      if (!registrationAvailable()) {
      json(res, 403, { ok: false, error: '当前未开放注册，请联系超级管理员' })
        return
      }
      if (!notificationStatus().emailConfigured) {
        json(res, 503, { ok: false, error: '邮件发送服务未配置，暂时无法注册' })
        return
      }
      const ip = loginClientIp(req)
      if (!registrationAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '操作次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      await sendRegistrationEmailCode(payload.email, String(ip))
      json(res, 200, {
        ok: true,
        data: { sent: true, message: '如果该邮箱可以注册，验证码已发送；已注册邮箱请直接登录或找回密码' },
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/register') {
      if (!registrationAvailable()) {
      json(res, 403, { ok: false, error: '当前未开放注册，请联系超级管理员' })
        return
      }
      if (!notificationStatus().emailConfigured) {
        json(res, 503, { ok: false, error: '邮件发送服务未配置，暂时无法注册' })
        return
      }
      const ip = loginClientIp(req)
      if (!registrationAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '注册尝试次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      const result = await createRegistration(payload)
      json(res, 201, {
        ok: true,
      data: { pending: result.pending, message: result.pending ? '注册申请已提交，等待超级管理员审批' : '注册成功，请登录', accountId: result.user.accountId },
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/password/send') {
      const ip = loginClientIp(req)
      if (!passwordResetAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '操作次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      await requestPasswordReset(payload.identifier, String(ip))
      json(res, 200, { ok: true, data: { sent: true, message: '如果该已验证邮箱已绑定账号，验证码已发送' } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/password/reset') {
      const ip = loginClientIp(req)
      if (!passwordResetAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '操作次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      await resetPassword(payload.identifier, payload.code, payload.newPassword)
      json(res, 200, { ok: true, data: { message: '密码已重置，请使用新密码登录' } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/login-code/send') {
      const ip = loginClientIp(req)
      if (!passwordResetAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '操作次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      await sendLoginCode(payload.identifier, String(ip))
      json(res, 200, { ok: true, data: { sent: true, message: '如果该已验证邮箱已绑定账号，登录验证码已发送' } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/login-code/verify') {
      const ip = loginClientIp(req)
      if (!passwordResetAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '操作次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      const result = await verifyLoginCode(payload.identifier, payload.code)
      setSession(req, res, result.user)
      json(res, 200, { ok: true, data: { user: result.user } })
      return
    }
    if (authRequired() && req.method === 'POST' && url.pathname === '/api/login') {
      const ip = loginClientIp(req)
      if (!loginAllowed(String(ip))) {
        json(res, 429, { ok: false, error: '尝试次数太多，请稍后再试' })
        return
      }
      const payload = await readBody(req)
      const result = await authenticate(payload.username || payload.identifier, payload.password)
      if (!result.ok) {
        if (result.reason === 'pending') {
          json(res, 403, { ok: false, error: '账号正在等待超级管理员审批' })
        } else if (result.reason === 'disabled') {
          json(res, 401, { ok: false, error: '账号不可用，请联系超级管理员' })
        } else {
          json(res, 401, { ok: false, error: '账号 ID、邮箱或密码不正确' })
        }
        return
      }
      loginAttempts.delete(String(ip))
      setSession(req, res, result.user)
      json(res, 200, { ok: true, data: { user: result.user } })
      return
    }
    if (req.method === 'GET' && (url.pathname === '/api/health' || url.pathname === '/healthz')) {
      const mongoReady = mongoStatus().ready
      json(res, 200, {
        ok: true,
        data: {
          status: mongoReady ? 'ok' : 'degraded',
          mongoReady,
          jobQueueReady: Boolean(jobQueue),
          uptimeSeconds: Math.round(process.uptime()),
        },
      })
      return
    }
    if (authRequired()) {
      const activeUser = await sessionUser(req)
      if (!activeUser) {
        if (url.pathname.startsWith('/api/')) json(res, 401, { ok: false, error: '需要登录' })
        else {
          res.writeHead(302, { location: '/login' })
          res.end()
        }
        return
      }
      enterWorkspace(activeUser.id)
    } else {
      enterWorkspace('local')
    }
    if (!authRequired() && url.pathname === '/login') {
      res.writeHead(302, { location: '/' })
      res.end()
      return
    }
    if (url.pathname === '/api/logout') {
      clearSession(req, res)
      json(res, 200, { ok: true })
      return
    }
    const accountAvatarMatch = url.pathname.match(/^\/api\/account\/avatar\/([a-f0-9]{24})$/i)
    if (req.method === 'GET' && accountAvatarMatch) {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const avatar = await getAccountAvatar(current.id, accountAvatarMatch[1])
      if (!avatar) { json(res, 404, { ok: false, error: '头像不存在' }); return }
      res.writeHead(200, {
        'content-type': avatar.contentType,
        'cache-control': 'private, max-age=31536000, immutable',
      })
      avatar.stream.on('error', () => { try { res.end() } catch {} })
      avatar.stream.pipe(res)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/account') {
      json(res, 200, { ok: true, data: await sessionUser(req), authRequired: authRequired(), notification: notificationStatus() })
      return
    }
    if (req.method === 'PATCH' && url.pathname === '/api/account') {
      const current = await sessionUser(req)
      if (!current) {
        json(res, 401, { ok: false, error: '需要登录' })
        return
      }
      const payload = await readBody(req, 32 * 1024 * 1024)
      json(res, 200, { ok: true, data: await updateProfile(current.id, payload) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/account/requests') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      json(res, 200, { ok: true, data: { requests: await listAccountRequests(current.id) } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/requests') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await createAccountRequest(current.id, payload) })
      return
    }
    if (req.method === 'PATCH' && url.pathname === '/api/account/requests') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await updateAccountRequest(current.id, payload.id, payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/requests/withdraw') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await withdrawAccountRequest(current.id, payload.id) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/password/email-code') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      json(res, 200, { ok: true, data: await sendPasswordChangeCode(current.id, loginClientIp(req)) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/password') {
      const current = await sessionUser(req)
      if (!current) {
        json(res, 401, { ok: false, error: '需要登录' })
        return
      }
      const payload = await readBody(req)
      const updated = await changePassword(current.id, payload.currentPassword, payload.newPassword, payload.emailCode)
      setSession(req, res, updated)
      json(res, 200, { ok: true, data: updated })
      return
    }
    if (req.method === 'POST' && (url.pathname === '/api/account/identities/send-code' || url.pathname === '/api/account/identities/verify')) {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      json(res, 403, { ok: false, error: '修改邮箱需要提交申请并由管理员审核' })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/identities/send-code') {
      const current = await sessionUser(req)
      if (!current) {
        json(res, 401, { ok: false, error: '需要登录' })
        return
      }
      const payload = await readBody(req)
      const result = await sendIdentityCode(current.id, payload.type, payload.value, loginClientIp(req))
      json(res, 200, { ok: true, data: result })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/account/identities/verify') {
      const current = await sessionUser(req)
      if (!current) {
        json(res, 401, { ok: false, error: '需要登录' })
        return
      }
      const payload = await readBody(req)
      const updated = await verifyIdentityCode(current.id, payload.type, payload.value, payload.code)
      json(res, 200, { ok: true, data: updated })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/admin/users') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      json(res, 200, { ok: true, data: { users: await listUsers() } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/users/review') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await reviewUser(current.id, String(payload.id || ''), payload.action) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/users') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      if (url.searchParams.get('adminView') === '1') {
        const data = await listUsersAdmin({
          accountId: url.searchParams.get('accountId') || '',
          pendingAccountId: url.searchParams.get('pendingAccountId') || '',
          rejectedAccountId: url.searchParams.get('rejectedAccountId') || '',
          approvalAccountId: url.searchParams.get('approvalAccountId') || '',
          approvalStatus: url.searchParams.get('approvalStatus') || 'all',
          status: url.searchParams.get('status') || 'all',
          registeredFrom: url.searchParams.get('registeredFrom') || '',
          registeredTo: url.searchParams.get('registeredTo') || '',
          pendingFrom: url.searchParams.get('pendingFrom') || '',
          pendingTo: url.searchParams.get('pendingTo') || '',
          rejectedFrom: url.searchParams.get('rejectedFrom') || '',
          rejectedTo: url.searchParams.get('rejectedTo') || '',
          page: url.searchParams.get('page'),
          pageSize: url.searchParams.get('pageSize'),
        })
        json(res, 200, { ok: true, data })
      } else {
        json(res, 200, { ok: true, data: { users: await listUsers() } })
      }
      return
    }
    if (req.method === 'PATCH' && url.pathname === '/api/superadmin/users') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await updateUserBySuperAdmin(current.id, payload) })
      return
    }
    if (req.method === 'DELETE' && url.pathname === '/api/superadmin/users') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      json(res, 200, { ok: true, data: await deleteUserBySuperAdmin(current.id, url.searchParams.get('id')) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/superadmin/users/delete-batch') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await deleteUsersBySuperAdmin(current.id, payload.ids) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/account-requests') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const paged = await listAccountRequestsPage({
        accountId: url.searchParams.get('accountId') || '',
        status: url.searchParams.get('status') || 'all',
        dateFrom: url.searchParams.get('dateFrom') || '',
        dateTo: url.searchParams.get('dateTo') || '',
        pendingAccountId: url.searchParams.get('pendingAccountId') || '',
        pendingType: url.searchParams.get('pendingType') || '',
        pendingDateFrom: url.searchParams.get('pendingDateFrom') || '',
        pendingDateTo: url.searchParams.get('pendingDateTo') || '',
        historyAccountId: url.searchParams.get('historyAccountId') || '',
        historyStatus: url.searchParams.get('historyStatus') || '',
        historyType: url.searchParams.get('historyType') || '',
        historyDateFrom: url.searchParams.get('historyDateFrom') || '',
        historyDateTo: url.searchParams.get('historyDateTo') || '',
        pendingPage: url.searchParams.get('pendingPage'),
        historyPage: url.searchParams.get('historyPage'),
        pageSize: url.searchParams.get('pageSize'),
      })
      json(res, 200, {
        ok: true,
        data: {
          requests: [...paged.pending.items, ...paged.history.items],
          pending: paged.pending,
          history: paged.history,
          pageSize: paged.pageSize,
        },
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/superadmin/account-requests/review') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await reviewAccountRequest(current.id, payload.id, payload.action, payload.note) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/superadmin/account-requests/delete') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await deleteAccountRequest(current.id, payload.id) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/superadmin/account-requests/delete-batch') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await deleteAccountRequestsBatch(current.id, payload.ids) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/data-audits') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      const archiveId = String(url.searchParams.get('archiveId') || '').trim()
      if (archiveId) {
        const detail = await getDataAudit(archiveId)
        if (!detail) { json(res, 404, { ok: false, error: '找不到这份数据归档' }); return }
        json(res, 200, { ok: true, data: detail })
        return
      }
      const ownerId = String(url.searchParams.get('ownerId') || '').trim()
      if (ownerId) {
        const detail = await getAccountAudit(ownerId)
        if (!detail) { json(res, 404, { ok: false, error: '找不到这个账号的数据' }); return }
        json(res, 200, { ok: true, data: detail })
        return
      }
      json(res, 200, { ok: true, data: { accounts: await listAccountAuditSummaries(), archives: await listDataAudits(), events: await listDataAuditLog(80) } })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/accounts') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const params = Object.fromEntries(url.searchParams.entries())
      json(res, 200, { ok: true, data: await listAccountAuditSummariesPage(params) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/logs') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const params = Object.fromEntries(url.searchParams.entries())
      json(res, 200, { ok: true, data: await listAllAuditLogs(params) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/account') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const ownerId = String(url.searchParams.get('ownerId') || '').trim()
      if (!ownerId) { json(res, 400, { ok: false, error: '缺少账号参数' }); return }
      const params = Object.fromEntries(url.searchParams.entries())
      const data = await queryAccountAuditSection(ownerId, params)
      if (!data) { json(res, 404, { ok: false, error: '找不到这个账号的数据' }); return }
      json(res, 200, { ok: true, data })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/account-item') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const ownerId = String(url.searchParams.get('ownerId') || '').trim()
      const section = String(url.searchParams.get('section') || '').trim()
      const itemId = String(url.searchParams.get('itemId') || '').trim()
      if (!ownerId || !section || !itemId) { json(res, 400, { ok: false, error: '缺少查看参数' }); return }
      const item = await getAccountAuditItem(ownerId, section, itemId)
      if (!item) { json(res, 404, { ok: false, error: '找不到这条数据' }); return }
      json(res, 200, { ok: true, data: item })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/archive') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const archiveId = String(url.searchParams.get('archiveId') || '').trim()
      if (!archiveId) { json(res, 400, { ok: false, error: '缺少归档参数' }); return }
      const params = Object.fromEntries(url.searchParams.entries())
      const data = await queryArchiveAuditSection(archiveId, params)
      if (!data) { json(res, 404, { ok: false, error: '找不到这份数据归档' }); return }
      json(res, 200, { ok: true, data })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/superadmin/audit/archive-item') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }
      const archiveId = String(url.searchParams.get('archiveId') || '').trim()
      const section = String(url.searchParams.get('section') || '').trim()
      const itemId = String(url.searchParams.get('itemId') || '').trim()
      if (!archiveId || !section || !itemId) { json(res, 400, { ok: false, error: '缺少查看参数' }); return }
      const item = await getArchiveAuditItem(archiveId, section, itemId)
      if (!item) { json(res, 404, { ok: false, error: '找不到这条归档数据' }); return }
      json(res, 200, { ok: true, data: item })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/data/export/catalog') {
      const current = await sessionUser(req)
      const ownerId = current?.id || 'local'
      json(res, 200, { ok: true, data: await exportCatalog(ownerId) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/data/export/history') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      try {
        json(res, 200, { ok: true, data: { exports: await listExportHistory(current.id) } })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '读取导出记录失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/export/profiles') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const payload = await readBody(req)
      try {
        const result = await buildProfileExportPackage(current.id, payload.profileIds || [], { sourceAccount: current })
        const date = new Date().toLocaleDateString('sv-SE')
        const filename = `cuoti-profiles-${current.accountId || current.id}-${date}.zip`
        await recordExportHistory(current.id, result.manifest, filename)
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${filename}"`,
          'content-length': result.buffer.length,
          'cache-control': 'no-store',
        })
        res.end(result.buffer)
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '导出失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/export') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      const payload = await readBody(req)
      try {
        const result = await buildExportPackage(current.id, payload, {
          sourceAccount: current,
          pdfForPaper: paper => printPdf(paperPdfHtml(paper), `${paper.title || '错题重组卷'}.pdf`),
          pdfForReport: doc => printPdf(reportPdfHtml(doc), `${doc.title || '学习报告'}.pdf`),
        })
        const date = new Date().toLocaleDateString('sv-SE')
        const filename = `cuoti-export-${current.accountId || current.id}-${date}.zip`
        await recordExportHistory(current.id, result.manifest, filename)
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${filename}"`,
          'content-length': result.buffer.length,
          'cache-control': 'no-store',
        })
        res.end(result.buffer)
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '导出失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/import/preview') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      try {
        const buffer = await readRawBody(req)
        if (!buffer.length) { json(res, 400, { ok: false, error: '请选择要导入的数据包' }); return }
        const preview = previewImportPackage(buffer)
        const token = savePendingImport(current.id, buffer)
        json(res, 200, { ok: true, data: { token, ...preview } })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '读取数据包失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/import/confirm') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      try {
        const payload = await readBody(req)
        const token = String(payload.token || '').trim()
        const pending = getPendingImport(current.id, token)
        if (!pending) { json(res, 400, { ok: false, error: '导入预览已过期，请重新选择文件' }); return }
        const result = await importExportPackage(current.id, pending.buffer, current, payload.selection || null, { fileName: payload.fileName || '' })
        pendingImportUploads.delete(token)
        json(res, 200, { ok: true, data: result })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '导入失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/import') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      try {
        const buffer = await readRawBody(req)
        if (!buffer.length) { json(res, 400, { ok: false, error: '请选择要导入的数据包' }); return }
        json(res, 200, { ok: true, data: await importExportPackage(current.id, buffer, current) })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '导入失败' })
      }
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/data/import/history') {
      const current = await sessionUser(req)
      if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }
      try {
        json(res, 200, { ok: true, data: { imports: await listImportHistory(current.id) } })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '读取导入历史失败' })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/data/transfer') {
      const current = await sessionUser(req)
      if (!current || current.role !== 'super_admin') {
        json(res, 403, { ok: false, error: '只有超级管理员可以直接把数据复制给账号' })
        return
      }
      const payload = await readBody(req)
      try {
        const result = await transferExportToAccount(current.id, payload, payload.targetUserId, current, {
          pdfForPaper: paper => printPdf(paperPdfHtml(paper), `${paper.title || '错题重组卷'}.pdf`),
          pdfForReport: doc => printPdf(reportPdfHtml(doc), `${doc.title || '学习报告'}.pdf`),
        })
        json(res, 200, { ok: true, data: result })
      } catch (error) {
        json(res, 400, { ok: false, error: error.message || '复制失败' })
      }
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/jobs') {
      const current = await sessionUser(req)
      const ownerId = current?.id || 'local'
      if (!jobQueue) { json(res, 503, { ok: false, error: '后台任务队列未就绪' }); return }
      const limit = Number(url.searchParams.get('limit') || 20)
      json(res, 200, { ok: true, data: { jobs: await jobQueue.listJobs(ownerId, { limit }) } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/jobs') {
      const current = await sessionUser(req)
      const ownerId = current?.id || 'local'
      if (!jobQueue) { json(res, 503, { ok: false, error: '后台任务队列未就绪' }); return }
      const body = await readBody(req)
      const type = String(body.type || '').trim()
      let taskPayload = body.payload
      if (type === 'pdf') {
        if (!taskPayload || typeof taskPayload !== 'object' || Array.isArray(taskPayload)) {
          json(res, 400, { ok: false, error: 'PDF 任务缺少 payload' }); return
        }
        const html = typeof taskPayload.html === 'string' ? taskPayload.html : ''
        if (!html.trim()) { json(res, 400, { ok: false, error: 'PDF 任务缺少 HTML 内容' }); return }
        if (Buffer.byteLength(html, 'utf8') > 12 * 1024 * 1024) { json(res, 413, { ok: false, error: 'PDF HTML 内容过大' }); return }
        taskPayload = { html, filename: String(taskPayload.filename || 'export.pdf').slice(0, 160) }
      } else if (type === 'data-export') {
        if (!taskPayload || typeof taskPayload !== 'object' || Array.isArray(taskPayload)) {
          json(res, 400, { ok: false, error: '导出任务缺少 selection' }); return
        }
        const selectionKeys = ['studentIds', 'cardIds', 'paperIds', 'reportIds']
        const hasSelection = selectionKeys.some(key => Array.isArray(taskPayload[key]) && taskPayload[key].length > 0)
        if (!hasSelection) { json(res, 400, { ok: false, error: '请至少选择一名学生、一道错题、一份组卷或一份报告' }); return }
        taskPayload = {
          studentIds: jobStringArray(taskPayload.studentIds),
          cardIds: jobStringArray(taskPayload.cardIds),
          paperIds: jobStringArray(taskPayload.paperIds),
          reportIds: jobStringArray(taskPayload.reportIds),
          fields: taskPayload.fields,
          privacy: taskPayload.privacy && typeof taskPayload.privacy === 'object' ? taskPayload.privacy : null,
          includeStudentCards: taskPayload.includeStudentCards,
          includeStudentProfiles: taskPayload.includeStudentProfiles,
          expandLinkedSimilar: taskPayload.expandLinkedSimilar,
          includeStudentRelated: taskPayload.includeStudentRelated,
          includeStudentPapers: taskPayload.includeStudentPapers,
          includeStudentReports: taskPayload.includeStudentReports,
          includeStudentDocuments: taskPayload.includeStudentDocuments,
          includeStudentImportedFiles: taskPayload.includeStudentImportedFiles,
        }
      } else {
        json(res, 400, { ok: false, error: '不支持的后台任务类型' }); return
      }
      try {
        const job = await jobQueue.enqueue({
          ownerId,
          type,
          payload: taskPayload,
          meta: { sourceAccount: { accountId: current?.accountId ?? null, displayName: current?.displayName || '' } },
        })
        json(res, 202, { ok: true, data: job })
      } catch (error) {
        json(res, Number(error?.statusCode) || 400, { ok: false, error: error.message || '创建后台任务失败' })
      }
      return
    }
    const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)(?:\/(download|cancel|retry))?$/)
    if (jobMatch) {
      const current = await sessionUser(req)
      const ownerId = current?.id || 'local'
      if (!jobQueue) { json(res, 503, { ok: false, error: '后台任务队列未就绪' }); return }
      const jobId = decodeURIComponent(jobMatch[1])
      const action = jobMatch[2] || ''
      if (!action) {
        if (req.method !== 'GET') { json(res, 405, { ok: false, error: '不支持的请求方法' }); return }
        const job = await jobQueue.getJob(ownerId, jobId)
        if (!job) { json(res, 404, { ok: false, error: '找不到这个后台任务' }); return }
        json(res, 200, { ok: true, data: job })
        return
      }
      if (action === 'download') {
        if (req.method !== 'GET') { json(res, 405, { ok: false, error: '不支持的请求方法' }); return }
        const job = await jobQueue.getJob(ownerId, jobId)
        if (!job) { json(res, 404, { ok: false, error: '找不到这个后台任务' }); return }
        if (job.status !== 'succeeded') { json(res, 409, { ok: false, error: '后台任务尚未完成' }); return }
        const download = await jobQueue.getDownload(ownerId, jobId)
        if (!download) { json(res, 404, { ok: false, error: '任务结果文件不存在或已过期' }); return }
        res.writeHead(200, {
          'content-type': download.contentType,
          'content-length': download.size,
          'content-disposition': `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(download.filename)}`,
          'cache-control': 'no-store',
        })
        download.stream.on('error', () => { try { res.destroy() } catch {} })
        download.stream.pipe(res)
        return
      }
      if (req.method !== 'POST') { json(res, 405, { ok: false, error: '不支持的请求方法' }); return }
      if (action === 'cancel') {
        const job = await jobQueue.cancelJob(ownerId, jobId)
        if (!job) { json(res, 409, { ok: false, error: '只有排队中的任务可以取消' }); return }
        json(res, 200, { ok: true, data: job })
        return
      }
      if (action === 'retry') {
        const job = await jobQueue.retryJob(ownerId, jobId)
        if (!job) { json(res, 409, { ok: false, error: '只有失败或已取消的任务可以重试' }); return }
        json(res, 200, { ok: true, data: job })
        return
      }
    }
    const importedFileMatch = url.pathname.match(/^\/api\/imported-files\/([^/]+)$/)
    if (req.method === 'GET' && importedFileMatch) {
      const current = await sessionUser(req)
      if (!current) { json(res, 404, { ok: false, error: '文件不存在' }); return }
      let file = null
      try { file = await getImportedFile(current.id, decodeURIComponent(importedFileMatch[1])) } catch {}
      if (!file) { json(res, 404, { ok: false, error: '文件不存在' }); return }
      const name = String(file.name || 'imported.pdf').replace(/[\\/:*?"<>|\r\n]/g, '_')
      const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data?.buffer || file.data)
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-disposition': `inline; filename="imported.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'cache-control': 'no-store',
      })
      res.end(data)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      let data = null
      if (mongoEnabled()) {
        try { data = await readMongoDashboard() } catch {}
      }
      if (!data && mongoEnabled() && authRequired()) {
        json(res, 503, { ok: false, error: 'MongoDB 暂不可用，无法读取账号工作区' })
        return
      }
      json(res, 200, { ok: true, data: data || buildDashboard() })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/analysis/scenarios') {
      json(res, 200, { ok: true, data: { scenarios: listScenarios() } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/analysis') {
      const payload = await readBody(req)
      if (!payload.scenario) {
        json(res, 400, { ok: false, error: '缺少分析场景 scenario' })
        return
      }
      let data = payload.data
      if (!data && payload.student && mongoEnabled()) {
        data = await mongoStudentReport(payload.student, { week: payload.week || '' })
      }
      json(res, 200, await runAnalysis({
        scenario: payload.scenario,
        student: payload.student || '',
        grade: payload.grade || data?.grade || '',
        question: payload.question || '',
        answer: payload.answer || '',
        correctAnswer: payload.correctAnswer || '',
        point: payload.point || '',
        cause: payload.cause || '',
        note: payload.note || '',
        start: payload.start || '',
        end: payload.end || '',
        count: payload.count || 3,
        images: payload.images || [],
        promptOverride: payload.promptOverride || '',
        standardId: payload.standardId || '',
        configId: payload.configId || '',
        data,
      }))
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/similar/find') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '寻找同类型题需要 MongoDB 题库' })
        return
      }
      const payload = await readBody(req)
      const sourcePath = String(payload.path || '').trim()
      if (!sourcePath) {
        json(res, 400, { ok: false, error: '缺少原错题 path' })
        return
      }
      const source = await mongoGetCardDoc(sourcePath)
      if (!source) {
        json(res, 404, { ok: false, error: '找不到这道原错题' })
        return
      }
      if (source.type === 'similar') {
        json(res, 400, { ok: false, error: '请选择一道错题来寻找同类型题' })
        return
      }
      const question = markdownSection(source.body, ['原题', '题目']) || String(source.question || '') || String(source.body || '')
      const answer = markdownSection(source.body, ['答案', '正确答案']) || String(source.answer || '')
      const analysis = markdownSection(source.body, ['解题过程', '解析', '解答', '思路']) || String(source.analysis || '')
      const sourceImages = (Array.isArray(source.images) ? source.images : [])
        .map(image => ({
          role: image?.role === 'solution' ? 'page' : 'question',
          url: String(image?.path || image?.url || ''),
          caption: String(image?.name || image?.caption || ''),
        }))
        .filter(image => /^data:image\//i.test(image.url) || /^https?:\/\//i.test(image.url))
        .slice(0, 8)
      const count = Math.min(5, Math.max(1, Number(payload.count) || 3))
      const result = await runAnalysis({
        scenario: 'similar_question',
        student: source.student || '',
        grade: source.grade || source.meta?.grade || '',
        question,
        answer,
        correctAnswer: answer,
        point: source.point || source.meta?.point || '',
        cause: source.cause || source.meta?.cause || '',
        source: source.meta?.source || '',
        count,
        images: sourceImages,
        data: {
          source: {
            id: String(source._id),
            student: source.student || '',
            grade: source.grade || source.meta?.grade || '',
            question,
            answer,
            analysis,
            topic: source.topic || '',
            point: source.point || '',
            cause: source.cause || '',
            difficulty: source.difficulty || '',
            tags: source.tags || [],
            body: String(source.body || '').slice(0, 30000),
          },
        },
        promptOverride: String(payload.promptOverride || ''),
        standardId: String(payload.standardId || ''),
        configId: String(payload.configId || ''),
      })
      const items = normalizeSimilarItems(result.data, { sourceId: String(source._id), source })
      json(res, 200, {
        ok: true,
        data: {
          items,
          model: result.model || '',
          source: {
            id: String(source._id),
            relPath: source.relPath || String(source._id),
            student: source.student || '',
            date: source.date || '',
            topic: source.topic || '',
            point: source.point || '',
          },
        },
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/similar/save') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '写入同类型题需要 MongoDB 题库' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, {
        ok: true,
        data: await mongoSaveSimilarItems(payload.items, payload.sourcePath || '', {
          student: payload.student,
          grade: payload.grade,
        }),
      })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/similar/analyze') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '分析同类型题需要 MongoDB 题库' })
        return
      }
      const payload = await readBody(req)
      const path = String(payload.path || '').trim()
      let source = null
      if (path) {
        source = await mongoGetCardDoc(path)
        if (!source) {
          json(res, 404, { ok: false, error: '找不到这道同类型题' })
          return
        }
        if (source.type !== 'similar') {
          json(res, 400, { ok: false, error: '这张卡不是同类型题' })
          return
        }
      } else {
        const draftQuestion = String(payload.question || '').trim()
        const draftImage = typeof payload.image === 'string' && /^data:image\//i.test(payload.image) ? payload.image : ''
        if (!draftQuestion && !draftImage) {
          json(res, 400, { ok: false, error: '缺少同类型题题目文字或图片' })
          return
        }
        source = {
          _id: 'draft',
          relPath: '',
          type: 'similar',
          question: draftQuestion,
          answer: String(payload.answer || payload.correctAnswer || '').trim(),
          grade: String(payload.grade || '').trim(),
          topic: String(payload.topic || '').trim(),
          topicId: String(payload.topicId || payload.topic_id || '').trim(),
          point: String(payload.point || '').trim(),
          source: String(payload.source || '手动录入'),
          tags: Array.isArray(payload.tags) ? payload.tags : [],
          images: draftImage ? [{ name: '题目图片 1', path: draftImage, role: 'question' }] : [],
          meta: { source: String(payload.source || '手动录入'), grade: String(payload.grade || '').trim() },
        }
      }
      const question = String(source.question || '').trim() || markdownSection(source.body, ['原题', '题目'])
      const answer = String(source.answer || '').trim() || markdownSection(source.body, ['答案', '正确答案'])
      const questionImages = (Array.isArray(source.images) ? source.images : [])
        .filter(image => !image?.role || image.role === 'question')
        .map(image => ({
          role: 'question',
          url: String(image?.path || image?.url || ''),
          caption: String(image?.name || image?.caption || ''),
        }))
        .filter(image => /^data:image\//i.test(image.url) || /^https?:\/\//i.test(image.url))
        .slice(0, 8)
      const result = await runAnalysis({
        scenario: 'similar_analysis',
        student: '',
        grade: source.grade || source.meta?.grade || '',
        question,
        answer,
        correctAnswer: answer,
        point: source.point || source.meta?.point || '',
        source: source.meta?.source || source.source || '',
        images: questionImages,
        data: {
          question,
          currentAnswer: answer,
          topic: source.topic || '',
          point: source.point || '',
          similarity: source.similarity || '',
          tags: source.tags || [],
        },
        promptOverride: String(payload.promptOverride || ''),
        standardId: String(payload.standardId || ''),
        configId: String(payload.configId || ''),
      })
      const analysis = normalizeSimilarAnalysis(result.data, source)
      if (!analysis) {
        json(res, 422, { ok: false, error: '模型没有返回可用的题目分析' })
        return
      }
      json(res, 200, {
        ok: true,
        data: {
          analysis,
          model: result.model || '',
          source: {
            id: path ? String(source._id) : '',
            relPath: path ? (source.relPath || String(source._id)) : '',
            student: source.student || '',
            date: source.date || '',
            topic: source.topic || '',
            point: source.point || '',
            grade: source.grade || source.meta?.grade || '',
          },
        },
      })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/reports/saved') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '查看报告历史需要 MongoDB' })
        return
      }
      json(res, 200, { ok: true, data: await mongoListReports() })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/reports/saved') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '保存报告需要 MongoDB' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await mongoSaveReport(payload) })
      return
    }
    if (req.method === 'DELETE' && url.pathname === '/api/reports/saved') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '报告历史需要 MongoDB' })
        return
      }
      const reportId = url.searchParams.get('id') || ''
      if (!reportId) {
        json(res, 400, { ok: false, error: '缺少报告编号' })
        return
      }
      json(res, 200, { ok: true, data: await mongoDeleteReport(reportId) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/reports/weekly') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '周报 API 需要 MongoDB' })
        return
      }
      const student = url.searchParams.get('student') || ''
      if (!student) {
        json(res, 400, { ok: false, error: '缺少学生' })
        return
      }
      json(res, 200, { ok: true, data: await mongoStudentReport(student, { week: url.searchParams.get('week') || '' }) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/reports/profile') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '画像 API 需要 MongoDB' })
        return
      }
      const student = url.searchParams.get('student') || ''
      if (!student) {
        json(res, 400, { ok: false, error: '缺少学生' })
        return
      }
      json(res, 200, { ok: true, data: await mongoStudentReport(student, { profile: true }) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/documents') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '文档 API 需要 MongoDB' })
        return
      }
      json(res, 200, { ok: true, data: await mongoDocuments({
        student: url.searchParams.get('student') || '',
        type: url.searchParams.get('type') || '',
        content: url.searchParams.get('content') === '1',
      }) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/mongo/status') {
      json(res, 200, { ok: true, data: mongoStatus() })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/mongo/sync') {
      const current = await sessionUser(req)
      if (authRequired() && (!current || current.role !== 'super_admin')) {
        json(res, 403, { ok: false, error: '需要超级管理员权限' })
        return
      }
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '没有配置 MONGODB_URI' })
        return
      }
      if (mongoStatus().cards > 0 && url.searchParams.get('force') !== '1') {
        json(res, 409, { ok: false, error: 'MongoDB 已有题卡，禁止从文件覆盖；确需重建请加 ?force=1' })
        return
      }
      json(res, 200, { ok: true, data: await syncFromFiles() })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/help') {
      const root = dashboardRoot()
      const current = await sessionUser(req)
      json(res, 200, { ok: true, data: { configured: Boolean(root), root: root || null, docs: helpDocs(root, { admin: current?.role === 'super_admin' }) } })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/students') {
      const payload = await readBody(req)
      const data = mongoEnabled() ? await mongoAddStudent(payload) : addStudent(payload)
      json(res, 200, { ok: true, data })
      return
    }
    if (url.pathname === '/api/students/profile-analyses') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '保存和查看学生画像历史需要 MongoDB' })
        return
      }
      if (req.method === 'GET') {
        const student = url.searchParams.get('student') || ''
        if (!student) {
          json(res, 400, { ok: false, error: '缺少学生姓名' })
          return
        }
        json(res, 200, { ok: true, data: await mongoListProfileAnalyses(student) })
        return
      }
      if (req.method === 'POST') {
        const payload = await readBody(req)
        json(res, 200, { ok: true, data: await mongoSaveProfileAnalysis(payload) })
        return
      }
      if (req.method === 'PATCH') {
        const payload = await readBody(req)
        json(res, 200, { ok: true, data: await mongoUpdateProfileAnalysis(payload) })
        return
      }
      if (req.method === 'DELETE') {
        const id = url.searchParams.get('id') || ''
        if (!id) {
          json(res, 400, { ok: false, error: '缺少画像分析编号' })
          return
        }
        json(res, 200, { ok: true, data: await mongoDeleteProfileAnalysis(id) })
        return
      }
    }
    if (req.method === 'PATCH' && url.pathname === '/api/student') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '修改当前年级需要 MongoDB' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await mongoUpdateStudent(payload) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/settings/ai') {
      json(res, 200, { ok: true, data: publicAiConfig() })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: saveAiConfig(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/activate') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: activateAiConfig(payload.id) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/delete') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: deleteAiConfig(payload.id) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/prompts') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: payload.reset ? resetAiPrompts() : saveAiPromptSettings(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/standards') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: saveAiPromptStandard(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/standards/restore-defaults') {
      json(res, 200, { ok: true, data: restoreDefaultStandards() })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/scenario-default') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: setScenarioDefaultStandard(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/outlines/default/delete') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: deleteDefaultPromptOutline(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/outlines/default/restore') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: restoreDefaultPromptOutline(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/templates') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: payload.delete ? deleteAiPromptTemplate(payload) : saveAiPromptTemplate(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/settings/ai/test') {
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await testAiConfig(payload.configId || '', payload) })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/taxonomy') {
      json(res, 200, { ok: true, data: taxonomyData() })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/analyze') {
      const payload = await readBody(req)
      if ((!payload.question || typeof payload.question !== 'string') && !payload.image) {
        json(res, 400, { ok: false, error: '缺少原题或图片' })
        return
      }
      const data = await analyzeDraft(payload)
      json(res, 200, { ok: true, data })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/cards') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const payload = await readBody(req)
      const data = mongoEnabled() ? await mongoSaveCard(payload) : saveIntakeCard(root, payload)
      json(res, 200, { ok: true, data })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/papers') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      json(res, 200, { ok: true, data: { papers: mongoEnabled() ? await mongoListPapers() : listPapers(root) } })
      return
    }
    if (req.method === 'DELETE' && url.pathname === '/api/paper') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const paperPath = url.searchParams.get('path') || ''
      if (!paperPath) {
        json(res, 400, { ok: false, error: '缺少试卷路径' })
        return
      }
      json(res, 200, { ok: true, data: mongoEnabled() ? await mongoDeletePaper(paperPath) : deletePaper(root, paperPath) })
      return
    }
    if (req.method === 'PATCH' && url.pathname === '/api/card') {
      if (!mongoEnabled()) {
        json(res, 409, { ok: false, error: '编辑题卡需要 MongoDB' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: await mongoUpdateCard(payload) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/card/review') {
      const payload = await readBody(req)
      const rel = String(payload.path || '').trim()
      const delta = Number(payload.delta)
      if (!rel) {
        json(res, 400, { ok: false, error: '缺少题卡路径' })
        return
      }
      if (!Number.isInteger(delta) || delta === 0) {
        json(res, 400, { ok: false, error: '增量必须是非零整数' })
        return
      }
      if (mongoEnabled()) {
        json(res, 200, { ok: true, data: await mongoAdjustReviewCount(rel, delta) })
        return
      }
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const reviewCount = adjustReviewCount(root, rel, delta)
      if (reviewCount === null) {
        json(res, 404, { ok: false, error: '找不到这张题卡' })
        return
      }
      json(res, 200, { ok: true, data: { path: rel, reviewCount } })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/card') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const rel = url.searchParams.get('path') || ''
      let detail = null
      if (mongoEnabled() && rel) {
        try { detail = await readMongoCard(rel) } catch {}
      }
      if (!detail && mongoEnabled() && authRequired()) {
        json(res, 404, { ok: false, error: '找不到这张错题卡' })
        return
      }
      detail = detail || (rel ? readCardDetail(root, rel) : null)
      if (!detail) {
        json(res, 404, { ok: false, error: '找不到这张错题卡' })
        return
      }
      json(res, 200, { ok: true, data: detail })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/asset') {
      if (authRequired() && mongoEnabled() && (await sessionUser(req))?.role !== 'super_admin') {
        res.writeHead(404)
        res.end('not found')
        return
      }
      const root = dashboardRoot()
      const asset = root ? readAsset(root, url.searchParams.get('path') || '') : null
      if (!asset) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      res.writeHead(200, { 'content-type': asset.mime, 'cache-control': 'no-store' })
      fs.createReadStream(asset.file).pipe(res)
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/export/pdf') {
      const payload = await readBody(req)
      if (!payload.html || typeof payload.html !== 'string') {
        json(res, 400, { ok: false, error: '缺少试卷内容' })
        return
      }
      const pdf = await printPdf(payload.html, payload.filename || '错题重组卷.pdf')
      const name = String(payload.filename || '错题重组卷.pdf').replace(/[\\/:*?"<>|]/g, '_').replace(/\.pdf$/i, '')
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${encodeURIComponent(name)}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`,
        'cache-control': 'no-store',
      })
      res.end(pdf)
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/paper') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: mongoEnabled() ? await mongoSavePaper(payload) : savePaper(root, payload, { writeMarkdown: true }) })
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/paper/result') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const payload = await readBody(req)
      if (!payload.path) {
        json(res, 400, { ok: false, error: '缺少试卷路径' })
        return
      }
      const data = mongoEnabled()
        ? await mongoRecordPaperResults(payload.path, payload.results)
        : recordPaperResults(root, payload.path, payload.results, { skipFileBump: false })
      json(res, 200, { ok: true, data })
      return
    }
    if (req.method === 'GET' && (url.pathname === '/app' || url.pathname === '/app/')) {
      serveStatic(res, '/app/index.html')
      return
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      serveStatic(res, url.pathname)
      return
    }
    json(res, 404, { ok: false, error: 'not found' })
  } catch (error) {
    json(res, Number(error?.statusCode) || 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
  }
})

await initMongo()
const accountInit = await initAccounts({ username: USERNAME, password: PASSWORD })
    if (accountInit.ready) {
    if (accountInit.migrated) console.log(`账号系统：已从 users.json 迁移 ${accountInit.migrated} 个账号到 MongoDB`)
    if (accountInit.idsAssigned) console.log(`账号系统：已为 ${accountInit.idsAssigned} 个既有账号分配数字 ID`)
    if (accountInit.superAdminPromoted) console.log('账号系统：已将一个既有管理员升级为超级管理员')
    if (accountInit.legacyAdminsDemoted) console.log(`账号系统：已移除 ${accountInit.legacyAdminsDemoted} 个普通管理员角色`)
    if (accountInit.claimedData) console.log(`账号系统：已将 ${accountInit.claimedData} 条既有数据归入超级管理员工作区`)
    if (accountInit.aiSettingsMigrated) console.log('账号系统：已将既有 AI 设置迁移到当前超级管理员账号')
    if (accountInit.adminSeeded) console.log(`账号系统：已初始化超级管理员账号 ${USERNAME}（密码以哈希保存）`)
  } else {
    console.warn('账号系统：MongoDB 未连接，账号登录与验证码功能暂不可用')
  }
  if (!authRequired() && mongoEnabled()) {
    try { await claimUnownedData('local') } catch {}
  }
  if (!authRequired()) bindLegacyAiSettings('local')
if (mongoEnabled()) {
  const status = mongoStatus()
  if (status.ready) console.log(`MongoDB: ${status.database}, ${status.cards} cards`)
  else console.error(`MongoDB disabled: ${status.error}`)
}
if (mongoStatus().ready) {
  try {
    jobQueue = createJobQueue({ db: mongoDatabase() })
    jobQueue.registerHandler('pdf', async ({ job, updateProgress }) => {
      const html = String(job.payload?.html || '')
      if (!html.trim()) throw new Error('PDF 任务缺少 HTML 内容')
      await updateProgress(10)
      const pdf = await printPdf(html, String(job.payload?.filename || 'export.pdf'))
      await updateProgress(95)
      return { buffer: pdf, filename: String(job.payload?.filename || 'export.pdf'), contentType: 'application/pdf' }
    })
    jobQueue.registerHandler('data-export', async ({ job, updateProgress }) => {
      await updateProgress(5)
      const selection = job.payload || {}
      const result = await buildExportPackage(job.ownerId, selection, {
        sourceAccount: job.meta?.sourceAccount || {},
        pdfForPaper: paper => printPdf(paperPdfHtml(paper), `${paper.title || '错题重组卷'}.pdf`),
        pdfForReport: doc => printPdf(reportPdfHtml(doc), `${doc.title || '学习报告'}.pdf`),
      })
      await updateProgress(90)
      const date = new Date().toLocaleDateString('sv-SE')
      const sourceAccount = job.meta?.sourceAccount || {}
      const filename = `cuoti-export-${sourceAccount.accountId ?? job.ownerId}-${date}.zip`
      await recordExportHistory(job.ownerId, result.manifest, filename)
      return {
        buffer: result.buffer,
        filename,
        contentType: 'application/zip',
        meta: { exportId: result.manifest.exportId, counts: result.manifest.counts },
      }
    })
    await jobQueue.init()
    jobQueue.start()
    console.log(`后台任务队列已启动（并发 ${jobQueue.concurrency}）`)
  } catch (error) {
    jobQueue = null
    console.error(`后台任务队列启动失败：${error.message || error}`)
  }
}
server.listen(PORT, HOST, () => {
  console.log(`cuoti web: http://${HOST}:${PORT}`)
})
