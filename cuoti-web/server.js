import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDashboard, readCardDetail, readAsset, helpDocs } from './lib/data.js'
import { savePaper, listPapers, recordPaperResults } from './lib/paper.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, 'public')
const PORT = Number(process.env.CUOTI_WEB_PORT || 8787)
const HOST = '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > 2 * 1024 * 1024) {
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || HOST}`)
  try {
    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      json(res, 200, { ok: true, data: buildDashboard() })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/help') {
      const root = dashboardRoot()
      json(res, 200, { ok: true, data: { configured: Boolean(root), root: root || null, docs: helpDocs(root) } })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/papers') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      json(res, 200, { ok: true, data: { papers: listPapers(root) } })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/card') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const rel = url.searchParams.get('path') || ''
      const detail = rel ? readCardDetail(root, rel) : null
      if (!detail) {
        json(res, 404, { ok: false, error: '找不到这张错题卡' })
        return
      }
      json(res, 200, { ok: true, data: detail })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/asset') {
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
    if (req.method === 'POST' && url.pathname === '/api/paper') {
      const root = dashboardRoot()
      if (!root) {
        json(res, 409, { ok: false, error: '还没有建库，先运行 /错题 建库' })
        return
      }
      const payload = await readBody(req)
      json(res, 200, { ok: true, data: savePaper(root, payload) })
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
      json(res, 200, { ok: true, data: recordPaperResults(root, payload.path, payload.results) })
      return
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      serveStatic(res, url.pathname)
      return
    }
    json(res, 404, { ok: false, error: 'not found' })
  } catch (error) {
    json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`cuoti web: http://${HOST}:${PORT}`)
})

