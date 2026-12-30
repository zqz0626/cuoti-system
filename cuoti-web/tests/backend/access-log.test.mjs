import test from 'node:test'
import assert from 'node:assert/strict'
import { formatAccessLog } from '../../lib/access-log.js'

test('访问日志格式：包含 requestId/方法/路径/状态/耗时，并去掉 query', () => {
  const line = formatAccessLog({ id: 'ab12cd34', method: 'get', pathname: '/api/dashboard', status: 200, durationMs: 12.4 })
  assert.equal(line, '[access] ab12cd34 GET /api/dashboard 200 12ms')

  const withQuery = formatAccessLog({ id: 'x', method: 'POST', pathname: '/api/jobs?token=secret', status: 202, durationMs: 0 })
  assert.equal(withQuery, '[access] x POST /api/jobs 202 0ms')
  assert.equal(withQuery.includes('secret'), false)
})

test('访问日志格式：异常输入不会抛错或注入', () => {
  assert.equal(formatAccessLog(), '[access] - - / 0 0ms')
  assert.equal(formatAccessLog({ id: 'a b\nc', method: '', pathname: '', status: -5, durationMs: -1 }), '[access] abc - / 0 0ms')
  const longPath = formatAccessLog({ pathname: '/' + 'a'.repeat(500) })
  assert.ok(longPath.length < 260)
})
