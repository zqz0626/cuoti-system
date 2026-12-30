import test from 'node:test'
import assert from 'node:assert/strict'
import { createConcurrencyLimiter } from '../../lib/concurrency.js'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

test('并发上限器：最多同时运行 max 个任务，其余按 FIFO 排队', async () => {
  const limiter = createConcurrencyLimiter({ max: 2 })
  const gates = [deferred(), deferred(), deferred(), deferred()]
  const started = []
  const runs = gates.map((gate, index) => {
    const promise = limiter.run(async () => {
      started.push(index)
      await gate.promise
      return index
    })
    return promise
  })

  await wait(0)
  assert.deepEqual(started, [0, 1])
  assert.equal(limiter.active, 2)
  assert.equal(limiter.pending, 2)

  gates[0].resolve()
  await wait(0)
  assert.deepEqual(started, [0, 1, 2])
  assert.equal(limiter.active, 2)
  assert.equal(limiter.pending, 1)

  gates[1].resolve()
  gates[2].resolve()
  gates[3].resolve()
  assert.deepEqual(await Promise.all(runs), [0, 1, 2, 3])
  assert.equal(limiter.active, 0)
  assert.equal(limiter.pending, 0)
})

test('并发上限器：同步抛错/异步拒绝不会泄漏并发额度', async () => {
  const limiter = createConcurrencyLimiter({ max: 1 })
  await assert.rejects(() => limiter.run(() => { throw new Error('sync boom') }), /sync boom/)
  assert.equal(limiter.active, 0)
  await assert.rejects(() => limiter.run(async () => { throw new Error('async boom') }), /async boom/)
  assert.equal(limiter.active, 0)
  assert.equal(await limiter.run(async () => 'ok'), 'ok')
  assert.equal(limiter.active, 0)
  assert.equal(limiter.pending, 0)
})

test('并发上限器：参数归一化与非法任务', async () => {
  const limiter = createConcurrencyLimiter({ max: 0 })
  assert.equal(limiter.max, 1)
  assert.equal(createConcurrencyLimiter({ max: 'bad' }).max, 1)
  assert.equal(createConcurrencyLimiter().max, 1)
  assert.equal(await limiter.run(() => 42), 42)
  await assert.rejects(() => limiter.run('nope'), /并发任务必须是函数/)
})
