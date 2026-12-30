import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { MongoClient } from 'mongodb'
import { buildSeedSpec, isSafeSeedDbName } from '../../scripts/dev-seed.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function localMongoUri() {
  if (process.env.CUOTI_TEST_MONGODB_URI) return process.env.CUOTI_TEST_MONGODB_URI
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI
  try {
    const local = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.cuoti-system', 'mongo.json'), 'utf8'))
    return local.uri || ''
  } catch { return '' }
}

test('种子脚本：只允许测试/种子库名', () => {
  assert.equal(isSafeSeedDbName('cuoti_seed_dev'), true)
  assert.equal(isSafeSeedDbName('cuoti_test_123'), true)
  assert.equal(isSafeSeedDbName('cuoti_dev_abc_9'), true)
  assert.equal(isSafeSeedDbName('cuoti'), false)
  assert.equal(isSafeSeedDbName('cuoti_prod'), false)
  assert.equal(isSafeSeedDbName('admin'), false)
  assert.equal(isSafeSeedDbName('cuoti_seedX'), false)
  assert.equal(isSafeSeedDbName('cuoti_seed_a-b'), false)
  assert.equal(isSafeSeedDbName(''), false)
  assert.equal(isSafeSeedDbName('cuoti_seed_dev;drop'), false)
})

test('种子规格：2 名学生、4 道错题、1 道同类型题、1 份组卷与报告', () => {
  const spec = buildSeedSpec()
  assert.equal(spec.students.length, 2)
  assert.equal(spec.wrongCards.length, 4)
  assert.deepEqual(new Set(spec.students.map(item => item.name)), new Set(['测试学生甲', '测试学生乙']))
  const keys = new Set(spec.wrongCards.map(card => card.key))
  for (const key of spec.similar.fromKeys) assert.ok(keys.has(key))
  for (const key of spec.paper.fromKeys) assert.ok(keys.has(key))
  for (const key of spec.report.cardKeys) assert.ok(keys.has(key))
  assert.ok(spec.report.result.metrics.length > 0)
  assert.ok(spec.report.result.findings.length > 0)
  // 种子规格不包含任何密钥/真实账号字段
  const text = JSON.stringify(spec)
  assert.equal(/apiKey|password|secret/i.test(text), false)
})

const uri = localMongoUri()

test('种子脚本：真实写入临时 Mongo 库、重置幂等、拒绝真实库名、可清理', { skip: !uri ? '未配置 MongoDB' : false, timeout: 120000 }, async t => {
  const dbName = `cuoti_seed_test_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cuoti-seed-test-'))
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  try {
    await client.connect()
  } catch (error) {
    t.skip(`MongoDB 不可达：${error.message}`)
    return
  }
  t.after(async () => {
    try { await client.db(dbName).dropDatabase() } catch {}
    try { await client.close() } catch {}
    try { fs.rmSync(home, { recursive: true, force: true }) } catch {}
  })
  const env = {
    ...process.env,
    CUOTI_SEED_DB: dbName,
    CUOTI_SEED_HOME: home,
    CUOTI_SEED_MONGO_URI: uri,
  }
  const run = (extra = []) => spawnSync(process.execPath, ['scripts/dev-seed.mjs', ...extra], {
    cwd: root, env, encoding: 'utf8', timeout: 90000,
  })

  // 非法库名（真实库 cuoti）必须拒绝，不执行任何写入
  const rejected = run(['--reset'])
  assert.equal(rejected.status, 0, rejected.stderr)
  const unsafe = spawnSync(process.execPath, ['scripts/dev-seed.mjs', '--reset'], {
    cwd: root, env: { ...env, CUOTI_SEED_DB: 'cuoti' }, encoding: 'utf8', timeout: 30000,
  })
  assert.notEqual(unsafe.status, 0)
  assert.match(unsafe.stderr, /拒绝执行/)

  const db = client.db(dbName)
  assert.equal(await db.collection('students').countDocuments(), 2)
  assert.equal(await db.collection('cards').countDocuments(), 5)
  assert.equal(await db.collection('cards').countDocuments({ type: 'similar' }), 1)
  assert.equal(await db.collection('papers').countDocuments(), 1)
  assert.equal(await db.collection('documents').countDocuments({ type: '学习报告' }), 1)
  assert.equal(await db.collection('generation_jobs').countDocuments(), 0)
  const students = await db.collection('students').find({}).toArray()
  assert.ok(students.every(student => student.ownerId === 'local'))
  assert.ok(students.every(student => !['apiKey', 'password'].some(key => key in student)))
  const similar = await db.collection('cards').findOne({ type: 'similar' })
  assert.equal(similar.relatedWrongIds.length, 2)
  const report = await db.collection('documents').findOne({ type: '学习报告' })
  assert.equal(report.cardIds.length, 2)
  assert.equal(report.result ?? report.data ? true : false, true)

  // 重复运行必须带 --reset，且重置后数量不变（幂等）
  const again = run([])
  assert.notEqual(again.status, 0)
  assert.match(again.stderr, /已有数据/)
  const reset = run(['--reset'])
  assert.equal(reset.status, 0, reset.stderr)
  assert.equal(await db.collection('students').countDocuments(), 2)
  assert.equal(await db.collection('cards').countDocuments(), 5)
  assert.equal(await db.collection('papers').countDocuments(), 1)
  assert.equal(await db.collection('documents').countDocuments(), 1)

  // --drop 清理
  const dropped = run(['--drop'])
  assert.equal(dropped.status, 0, dropped.stderr)
  assert.equal((await db.listCollections().toArray()).length, 0)
})
