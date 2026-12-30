/**
 * 访问日志格式化：只包含 requestId、方法、路径（不含 query）、状态码与耗时。
 * 不记录请求体、cookie、Authorization、API Key 或路径外的查询参数，避免隐私/密钥进入日志。
 */
export function formatAccessLog({ id = '', method = '', pathname = '/', status = 0, durationMs = 0 } = {}) {
  const safeId = String(id || '-').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || '-'
  const safeMethod = String(method || '-').toUpperCase().slice(0, 12)
  const safePath = String(pathname || '/').split('?')[0].slice(0, 200) || '/'
  const safeStatus = Math.max(0, Math.floor(Number(status) || 0))
  const safeMs = Math.max(0, Math.round(Number(durationMs) || 0))
  return `[access] ${safeId} ${safeMethod} ${safePath} ${safeStatus} ${safeMs}ms`
}
