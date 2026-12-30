import crypto from 'node:crypto'
import os from 'node:os'
import { GridFSBucket } from 'mongodb'

const COLLECTION = 'generation_jobs'
const FILE_BUCKET = 'job_files'
const DEFAULT_LEASE_MS = 10 * 60 * 1000
const DEFAULT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const DEFAULT_MAX_ATTEMPTS = 2

function envInt(name, fallback) {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function nowIso() {
  return new Date()
}

function cleanError(error) {
  const text = String(error?.message || error || '任务执行失败')
    .replace(/sk-[A-Za-z0-9_-]+/g, 'sk-***')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer ***')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, 500) || '任务执行失败'
}

function safeFileName(value, fallback) {
  const name = String(value || '').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim()
  return (name || fallback).slice(0, 160)
}

function publicJob(job) {
  if (!job) return null
  const result = job.result && typeof job.result === 'object' ? job.result : null
  return {
    id: String(job._id || ''),
    type: job.type || '',
    status: job.status || 'queued',
    progress: Math.max(0, Math.min(100, Number(job.progress) || 0)),
    error: job.error || '',
    attempts: Number(job.attempts) || 0,
    createdAt: job.createdAt || null,
    queuedAt: job.queuedAt || job.createdAt || null,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    expiresAt: job.expiresAt || null,
    result: result && job.status === 'succeeded' ? {
      filename: result.filename || '',
      contentType: result.contentType || 'application/octet-stream',
      size: Number(result.size) || 0,
      meta: result.meta && typeof result.meta === 'object' ? result.meta : undefined,
      downloadUrl: `/api/jobs/${encodeURIComponent(String(job._id || ''))}/download`,
    } : null,
  }
}

/**
 * Persistent Mongo-backed background job queue. One process may run several workers;
 * claims are atomic, so the same queue also works across multiple server instances.
 */
export function createJobQueue({
  db,
  concurrency = envInt('CUOTI_JOB_CONCURRENCY', 2),
  pollIntervalMs = envInt('CUOTI_JOB_POLL_MS', 1000),
  leaseMs = DEFAULT_LEASE_MS,
  retentionMs = DEFAULT_RETENTION_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  logger = console,
} = {}) {
  if (!db) throw new Error('后台任务队列需要 MongoDB 连接')
  const collection = db.collection(COLLECTION)
  const files = new GridFSBucket(db, { bucketName: FILE_BUCKET })
  const handlers = new Map()
  const workerId = `${os.hostname() || 'host'}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  let timer = null
  let stopped = false
  let running = 0
  let initialised = false
  let polling = false
  const active = new Set()

  function assertInit() {
    if (!initialised) throw new Error('后台任务队列尚未初始化')
  }

  function registerHandler(type, handler) {
    if (!type || typeof handler !== 'function') throw new Error('无效的后台任务处理器')
    handlers.set(String(type), handler)
    return api
  }

  async function uploadArtifact(buffer, filename, metadata) {
    return new Promise((resolve, reject) => {
      const upload = files.openUploadStream(filename, { metadata })
      upload.once('error', reject)
      upload.once('finish', () => resolve(upload.id))
      upload.end(buffer)
    })
  }

  async function deleteArtifact(fileId) {
    if (!fileId) return
    try {
      await files.delete(fileId)
    } catch {}
  }

  async function cleanupExpired() {
    const now = new Date()
    const expired = await collection.find({ status: { $in: ['succeeded', 'failed', 'cancelled'] }, expiresAt: { $lte: now } }).limit(50).toArray()
    for (const job of expired) {
      if (job.result?.fileId) await deleteArtifact(job.result.fileId)
      await collection.deleteOne({ _id: job._id })
    }
  }

  async function recoverStale() {
    const cutoff = new Date(Date.now() - leaseMs)
    const stale = await collection.find({ status: 'running', lockedAt: { $lt: cutoff } }).limit(50).toArray()
    const now = new Date()
    for (const job of stale) {
      if ((Number(job.attempts) || 0) >= maxAttempts) {
        await collection.updateOne({ _id: job._id, status: 'running' }, {
          $set: { status: 'failed', error: '任务运行中断且重试次数已用尽', finishedAt: now, updatedAt: now, lockedBy: null, lockedAt: null, expiresAt: new Date(now.getTime() + retentionMs) },
        })
      } else {
        await collection.updateOne({ _id: job._id, status: 'running' }, {
          $set: { status: 'queued', updatedAt: now, lockedBy: null, lockedAt: null, startedAt: null },
        })
      }
    }
  }

  async function init() {
    await collection.createIndexes([
      { key: { status: 1, createdAt: 1 }, name: 'jobs_status_created' },
      { key: { ownerId: 1, createdAt: -1 }, name: 'jobs_owner_created' },
    ])
    await recoverStale()
    initialised = true
    return api
  }

  async function claimNext() {
    const now = new Date()
    const filter = { status: 'queued' }
    const update = {
      $set: { status: 'running', lockedBy: workerId, lockedAt: now, startedAt: now, updatedAt: now, error: '' },
      $inc: { attempts: 1 },
    }
    const result = await collection.findOneAndUpdate(filter, update, { sort: { createdAt: 1 }, returnDocument: 'after' })
    return result?.value ?? result ?? null
  }

  async function updateProgress(jobId, value) {
    const progress = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
    await collection.updateOne({ _id: jobId, status: 'running', lockedBy: workerId }, { $set: { progress, updatedAt: nowIso() } })
  }

  async function runJob(job) {
    const handler = handlers.get(job.type)
    if (!handler) {
      await collection.updateOne({ _id: job._id, status: 'running' }, { $set: { status: 'failed', error: `没有注册任务类型 ${job.type}`, finishedAt: nowIso(), updatedAt: nowIso(), lockedBy: null, lockedAt: null } })
      return
    }
    try {
      const output = await handler({
        job,
        db,
        updateProgress: value => updateProgress(job._id, value),
      })
      if (!output || !Buffer.isBuffer(output.buffer) || !output.buffer.length) throw new Error('后台任务没有生成有效文件')
      const filename = safeFileName(output.filename || 'result.bin', 'result.bin')
      const contentType = String(output.contentType || 'application/octet-stream').slice(0, 120)
      const fileId = await uploadArtifact(output.buffer, filename, { jobId: job._id, ownerId: job.ownerId, type: job.type })
      const now = new Date()
      const result = {
        fileId, filename, contentType, size: output.buffer.length,
        meta: output.meta && typeof output.meta === 'object' ? output.meta : undefined,
      }
      await collection.updateOne({ _id: job._id, status: 'running', lockedBy: workerId }, {
        $set: { status: 'succeeded', progress: 100, result, finishedAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + retentionMs), lockedBy: null, lockedAt: null },
        $unset: { payload: '' },
      })
    } catch (error) {
      const now = new Date()
      await collection.updateOne({ _id: job._id, status: 'running', lockedBy: workerId }, {
        $set: { status: 'failed', error: cleanError(error), finishedAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + retentionMs), lockedBy: null, lockedAt: null },
      }).catch(() => {})
    }
  }

  async function tick() {
    assertInit()
    if (stopped || polling) return
    polling = true
    try {
      while (!stopped && running < concurrency) {
        const job = await claimNext()
        if (!job) break
        running += 1
        const promise = runJob(job).catch(error => logger.error?.('后台任务执行异常', error)).finally(() => {
          running -= 1
          active.delete(promise)
        })
        active.add(promise)
      }
    } catch (error) {
      logger.error?.('后台任务轮询失败', error)
    } finally {
      polling = false
    }
  }

  function start() {
    assertInit()
    if (timer) return api
    stopped = false
    timer = setInterval(() => { void tick() }, Math.max(100, pollIntervalMs))
    timer.unref?.()
    if (timer) void tick()
    const cleanupTimer = setInterval(() => {
      void recoverStale().catch(() => {})
      void cleanupExpired().catch(() => {})
    }, Math.max(60000, pollIntervalMs * 10))
    cleanupTimer.unref?.()
    timers.push(cleanupTimer)
    return api
  }

  const timers = []
  async function stop() {
    stopped = true
    if (timer) clearInterval(timer)
    timer = null
    for (const t of timers.splice(0)) clearInterval(t)
    await Promise.allSettled([...active])
  }

  async function enqueue({ ownerId, type, payload = {}, meta = null }) {
    assertInit()
    if (!ownerId) throw new Error('缺少任务所属账号')
    const taskType = String(type || '').trim()
    if (!handlers.has(taskType)) throw Object.assign(new Error(`不支持的后台任务类型：${taskType || '未指定'}`), { statusCode: 400 })
    const now = new Date()
    const id = `job_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`
    await collection.insertOne({
      _id: id, ownerId: String(ownerId), type: taskType,
      status: 'queued', progress: 0, payload, meta,
      result: null, error: '', attempts: 0,
      createdAt: now, updatedAt: now, queuedAt: now,
      startedAt: null, finishedAt: null, lockedBy: null, lockedAt: null, expiresAt: null,
    })
    if (timer) void tick()
    return publicJob(await collection.findOne({ _id: id, ownerId: String(ownerId) }))
  }

  async function getJob(ownerId, jobId) {
    assertInit()
    return publicJob(await collection.findOne({ _id: String(jobId || ''), ownerId: String(ownerId || '') }))
  }

  async function listJobs(ownerId, { limit = 20 } = {}) {
    assertInit()
    const max = Math.min(100, Math.max(1, Number(limit) || 20))
    const rows = await collection.find({ ownerId: String(ownerId || '') }).sort({ createdAt: -1 }).limit(max).toArray()
    return rows.map(publicJob)
  }

  async function cancelJob(ownerId, jobId) {
    assertInit()
    const now = new Date()
    const result = await collection.findOneAndUpdate(
      { _id: String(jobId || ''), ownerId: String(ownerId || ''), status: 'queued' },
      { $set: { status: 'cancelled', finishedAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + retentionMs) } },
      { returnDocument: 'after' },
    )
    return publicJob(result?.value ?? result ?? null)
  }

  async function retryJob(ownerId, jobId) {
    assertInit()
    const now = new Date()
    const result = await collection.findOneAndUpdate(
      { _id: String(jobId || ''), ownerId: String(ownerId || ''), status: { $in: ['failed', 'cancelled'] } },
      { $set: { status: 'queued', progress: 0, error: '', attempts: 0, updatedAt: now, queuedAt: now, startedAt: null, finishedAt: null, lockedBy: null, lockedAt: null, expiresAt: null } },
      { returnDocument: 'after' },
    )
    const job = result?.value ?? result ?? null
    if (job && timer) void tick()
    return publicJob(job)
  }

  async function getDownload(ownerId, jobId) {
    assertInit()
    const job = await collection.findOne({ _id: String(jobId || ''), ownerId: String(ownerId || '') })
    if (!job || job.status !== 'succeeded' || !job.result?.fileId) return null
    return {
      stream: files.openDownloadStream(job.result.fileId),
      filename: job.result.filename || 'result.bin',
      contentType: job.result.contentType || 'application/octet-stream',
      size: Number(job.result.size) || 0,
    }
  }

  async function getStats() {
    assertInit()
    const rows = await collection.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray()
    const counts = { queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 }
    for (const row of rows) if (row._id in counts) counts[row._id] = Number(row.count) || 0
    return counts
  }

  const api = {
    init, start, stop, tick, registerHandler, enqueue,
    getJob, listJobs, cancelJob, retryJob, getDownload, getStats,
    workerId, concurrency, pollIntervalMs,
  }
  return api
}

export { COLLECTION as JOB_COLLECTION, FILE_BUCKET as JOB_FILE_BUCKET, publicJob as serializeJob }
