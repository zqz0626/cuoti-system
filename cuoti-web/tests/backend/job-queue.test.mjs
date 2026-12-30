import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { MongoClient } from 'mongodb'
import { createJobQueue } from '../../lib/job-queue.js'

function localMongoUri() {
  if (process.env.CUOTI_TEST_MONGODB_URI) return process.env.CUOTI_TEST_MONGODB_URI
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI
  try {
    const local = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cuoti-system', 'mongo.json'), 'utf8'))
    return local.uri || ''
  } catch { return '' }
}

const uri = localMongoUri()
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function waitForStatus(queue, ownerId, jobId, statuses, timeoutMs = 5000) {
  const expected = Array.isArray(statuses) ? statuses : [statuses]
  const started = Date.now()
  let job = null
  while (Date.now() - started < timeoutMs) {
    job = await queue.getJob(ownerId, jobId)
    if (job && expected.includes(job.status)) return job
    await wait(25)
  }
  throw new Error(`等待任务状态超时：期望 ${expected.join('/')}，实际 ${job?.status || '不存在'}`)
}

async function readStream(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

test('Mongo 后台任务队列：排队、并发、结果下载、失败重试、权限隔离', { skip: !uri ? '未配置 MongoDB（CUOTI_TEST_MONGODB_URI / MONGODB_URI / mongo.json）' : false }, async t => {
  const dbName = `cuoti_jobs_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
  try {
    await client.connect()
  } catch (error) {
    t.skip(`MongoDB 不可达：${error.message}`)
    return
  }
  const db = client.db(dbName)
  let queue
  t.after(async () => {
    try { await queue?.stop() } catch {}
    try { await db.dropDatabase() } catch {}
    try { await client.close() } catch {}
  })

  queue = createJobQueue({ db, concurrency: 2, pollIntervalMs: 20, logger: { error: () => {} } })
  let failFirst = true
  queue.registerHandler('echo', async ({ updateProgress }) => {
    await updateProgress(25)
    await wait(30)
    await updateProgress(80)
    return { buffer: Buffer.from('hello background job'), filename: 'echo.txt', contentType: 'text/plain', meta: { answer: 42 } }
  })
  queue.registerHandler('flaky', async () => {
    if (failFirst) { failFirst = false; throw new Error('upstream failed with Bearer abc.def sk-secret123') }
    return { buffer: Buffer.from('ok'), filename: 'ok.txt', contentType: 'text/plain' }
  })
  await queue.init()
  await queue.start()

  const queued = await queue.enqueue({ ownerId: 'owner-a', type: 'echo', payload: { x: 1 } })
  assert.equal(queued.status, 'queued')
  assert.equal(queued.result, null)
  assert.equal('ownerId' in queued, false)
  const done = await waitForStatus(queue, 'owner-a', queued.id, 'succeeded')
  assert.equal(done.progress, 100)
  assert.equal(done.result.filename, 'echo.txt')
  assert.equal(done.result.contentType, 'text/plain')
  assert.equal(done.result.meta.answer, 42)
  const download = await queue.getDownload('owner-a', queued.id)
  assert.ok(download)
  assert.equal((await readStream(download.stream)).toString(), 'hello background job')

  // 其他账号不能读取、下载或取消别人的任务
  assert.equal(await queue.getJob('owner-b', queued.id), null)
  assert.equal(await queue.getDownload('owner-b', queued.id), null)
  assert.equal(await queue.cancelJob('owner-b', queued.id), null)

  // 失败任务保存可读错误并脱敏，重试后可恢复
  const flaky = await queue.enqueue({ ownerId: 'owner-a', type: 'flaky', payload: {} })
  const failed = await waitForStatus(queue, 'owner-a', flaky.id, 'failed')
  assert.match(failed.error, /upstream failed/)
  assert.equal(failed.error.includes('abc.def'), false)
  assert.equal(failed.error.includes('secret123'), false)
  const retried = await queue.retryJob('owner-a', flaky.id)
  assert.ok(retried)
  assert.equal(retried.attempts, 0)
  const flakyDone = await waitForStatus(queue, 'owner-a', flaky.id, 'succeeded')
  assert.equal(flakyDone.result.filename, 'ok.txt')

  // 没有 worker 时排队任务可以被取消，且不能下载
  await queue.stop()
  const offline = createJobQueue({ db, concurrency: 1, pollIntervalMs: 20, logger: { error: () => {} } })
  offline.registerHandler('echo', async () => ({ buffer: Buffer.from('offline'), filename: 'offline.txt' }))
  await offline.init()
  const cancelMe = await offline.enqueue({ ownerId: 'owner-a', type: 'echo', payload: {} })
  const cancelled = await offline.cancelJob('owner-a', cancelMe.id)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(await offline.getDownload('owner-a', cancelMe.id), null)
  await offline.stop()

  // 不存在的任务类型与错误输入
  await assert.rejects(() => queue.enqueue({ ownerId: 'owner-a', type: 'unknown', payload: {} }), /不支持的后台任务类型/)
  await assert.rejects(() => queue.enqueue({ ownerId: '', type: 'echo', payload: {} }), /所属账号/)

  // 任务列表只返回当前账号
  const listA = await queue.listJobs('owner-a', { limit: 10 })
  assert.ok(listA.length >= 2)
  assert.ok(listA.every(job => job.id))
  assert.equal((await queue.listJobs('owner-b', { limit: 10 })).length, 0)
  const stats = await queue.getStats()
  assert.equal(stats.succeeded, 2)
  assert.equal(stats.failed, 0)
  assert.equal(stats.cancelled, 1)
})
