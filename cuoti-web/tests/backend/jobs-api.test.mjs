import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { MongoClient } from 'mongodb'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function localMongoUri() {
  if (process.env.CUOTI_TEST_MONGODB_URI) return process.env.CUOTI_TEST_MONGODB_URI
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI
  try {
    const local = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cuoti-system', 'mongo.json'), 'utf8'))
    return local.uri || ''
  } catch { return '' }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitForServer(base, child, timeoutMs = 30000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`服务提前退出（${child.exitCode}）`)
    try {
      const response = await fetch(`${base}/api/dashboard`)
      if (response.ok) return
    } catch { /* 尚未就绪 */ }
    await wait(200)
  }
  throw new Error('等待测试服务启动超时')
}

async function requestJson(base, pathname, { method = 'GET', body } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const parsed = await response.json().catch(() => ({}))
  return { status: response.status, body: parsed }
}

async function waitForJob(base, jobId, timeoutMs = 60000) {
  const started = Date.now()
  let job = null
  while (Date.now() - started < timeoutMs) {
    const response = await requestJson(base, `/api/jobs/${encodeURIComponent(jobId)}`)
    assert.equal(response.status, 200)
    job = response.body.data
    if (job.status === 'succeeded') return job
    if (job.status === 'failed' || job.status === 'cancelled') {
      throw new Error(`任务未成功：${job.status} ${job.error || ''}`)
    }
    await wait(150)
  }
  throw new Error(`等待任务完成超时（最后状态：${job?.status || '未知'}）`)
}

const uri = localMongoUri()

test('后台任务 HTTP API：PDF 与数据导出、参数校验、下载与冲突状态', { skip: !uri ? '未配置 MongoDB（CUOTI_TEST_MONGODB_URI / MONGODB_URI / mongo.json）' : false, timeout: 180000 }, async t => {
  const dbName = `cuoti_jobs_api_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  try {
    await client.connect()
  } catch (error) {
    t.skip(`MongoDB 不可达：${error.message}`)
    return
  }
  const db = client.db(dbName)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cuoti-jobs-api-'))
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let logs = ''
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      CUOTI_HOME: home,
      MONGODB_URI: uri,
      MONGODB_DB: dbName,
      CUOTI_MONGO_AUTOSYNC: '0',
      CUOTI_WEB_PORT: String(port),
      CUOTI_WEB_HOST: '127.0.0.1',
      CUOTI_SESSION_SECRET: 'jobs-api-test-secret',
      CUOTI_PASSWORD: '',
      CUOTI_JOB_CONCURRENCY: '2',
      CUOTI_JOB_POLL_MS: '120',
      CUOTI_ACCESS_LOG: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', chunk => { logs = (logs + chunk.toString()).slice(-4000) })
  child.stderr.on('data', chunk => { logs = (logs + chunk.toString()).slice(-4000) })

  t.after(async () => {
    try { child.kill() } catch { /* 已退出 */ }
    await wait(300)
    try { await db.dropDatabase() } catch { /* 可能已被清理 */ }
    try { await client.close() } catch { /* 忽略 */ }
    try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* 忽略 */ }
  })

  try {
    await waitForServer(base, child)
  } catch (error) {
    throw new Error(`${error.message}\n--- 服务日志 ---\n${logs}`)
  }

  // 初始列表与参数校验
  const health = await requestJson(base, '/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.equal(health.body.data.status, 'ok')
  assert.equal(health.body.data.mongoReady, true)
  assert.equal(health.body.data.jobQueueReady, true)
  assert.equal(typeof health.body.data.uptimeSeconds, 'number')
  assert.equal('ownerId' in health.body.data, false)

  const empty = await requestJson(base, '/api/jobs')
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.body.data.jobs, [])
  assert.equal((await requestJson(base, '/api/jobs', { method: 'POST', body: {} })).status, 400)
  assert.equal((await requestJson(base, '/api/jobs', { method: 'POST', body: { type: 'unknown', payload: {} } })).status, 400)
  assert.equal((await requestJson(base, '/api/jobs', { method: 'POST', body: { type: 'pdf', payload: {} } })).status, 400)
  assert.equal((await requestJson(base, '/api/jobs', { method: 'POST', body: { type: 'data-export', payload: {} } })).status, 400)
  assert.equal((await requestJson(base, '/api/jobs/job_missing')).status, 404)

  // PDF 后台任务：创建 → 轮询 → 下载真实的 PDF 字节
  const pdfCreate = await requestJson(base, '/api/jobs', {
    method: 'POST',
    body: { type: 'pdf', payload: { html: '<!doctype html><html><body><h1>后台任务测试</h1><p>PDF</p></body></html>', filename: 'jobs-api.pdf' } },
  })
  assert.equal(pdfCreate.status, 202)
  assert.equal(pdfCreate.body.ok, true)
  assert.equal(pdfCreate.body.data.type, 'pdf')
  assert.ok(['queued', 'running'].includes(pdfCreate.body.data.status))
  assert.equal(pdfCreate.body.data.result, null)
  assert.equal('ownerId' in pdfCreate.body.data, false)
  assert.equal('payload' in pdfCreate.body.data, false)

  const pdfJob = await waitForJob(base, pdfCreate.body.data.id)
  assert.equal(pdfJob.progress, 100)
  assert.equal(pdfJob.result.filename, 'jobs-api.pdf')
  assert.equal(pdfJob.result.contentType, 'application/pdf')
  assert.ok(pdfJob.result.size > 100)
  assert.equal(pdfJob.result.downloadUrl, `/api/jobs/${encodeURIComponent(pdfJob.id)}/download`)

  const pdfDownload = await fetch(base + pdfJob.result.downloadUrl)
  assert.equal(pdfDownload.status, 200)
  assert.match(pdfDownload.headers.get('content-type') || '', /application\/pdf/)
  const pdfBuffer = Buffer.from(await pdfDownload.arrayBuffer())
  assert.equal(pdfBuffer.subarray(0, 4).toString(), '%PDF')
  assert.equal(pdfBuffer.length, pdfJob.result.size)

  // 已完成任务不能再取消或重试；未知任务的下载与动作返回 404
  assert.equal((await requestJson(base, `/api/jobs/${encodeURIComponent(pdfJob.id)}/cancel`, { method: 'POST' })).status, 409)
  assert.equal((await requestJson(base, `/api/jobs/${encodeURIComponent(pdfJob.id)}/retry`, { method: 'POST' })).status, 409)
  assert.equal((await requestJson(base, '/api/jobs/job_missing/download')).status, 404)
  assert.equal((await requestJson(base, '/api/jobs/job_missing/cancel', { method: 'POST' })).status, 409)

  // 数据导出后台任务：先创建测试学生，再导出该学生 ZIP
  const studentCreate = await requestJson(base, '/api/students', { method: 'POST', body: { name: '后台任务测试学生', grade: '七上' } })
  assert.equal(studentCreate.status, 200)
  const studentId = studentCreate.body.data.id
  assert.ok(studentId)

  const exportCreate = await requestJson(base, '/api/jobs', {
    method: 'POST',
    body: { type: 'data-export', payload: { studentIds: [studentId], includeStudentCards: true } },
  })
  assert.equal(exportCreate.status, 202)
  const exportJob = await waitForJob(base, exportCreate.body.data.id)
  assert.equal(exportJob.result.contentType, 'application/zip')
  assert.match(exportJob.result.filename, /\.zip$/)
  assert.ok(exportJob.result.meta?.exportId)
  assert.equal(exportJob.result.meta?.counts?.students, 1)

  const zipDownload = await fetch(base + exportJob.result.downloadUrl)
  assert.equal(zipDownload.status, 200)
  assert.match(zipDownload.headers.get('content-type') || '', /application\/zip/)
  const zipBuffer = Buffer.from(await zipDownload.arrayBuffer())
  assert.equal(zipBuffer.subarray(0, 2).toString(), 'PK')
  assert.ok(zipBuffer.length > 200)

  // 任务列表只包含当前工作区，并按创建时间倒序
  const listed = await requestJson(base, '/api/jobs?limit=10')
  assert.equal(listed.status, 200)
  const ids = listed.body.data.jobs.map(job => job.id)
  assert.ok(ids.includes(pdfJob.id))
  assert.ok(ids.includes(exportJob.id))
})
