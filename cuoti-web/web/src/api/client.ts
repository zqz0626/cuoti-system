/** 统一的前端 API 客户端：JSON 解析、错误包装、401 跳转登录。 */

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface Envelope<T> {
  ok?: boolean
  data?: T
  error?: string
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    location.href = '/login'
    throw new ApiError('需要登录', 401)
  }
  const body = await response.json().catch(() => ({})) as Envelope<T>
  if (!response.ok || body.ok === false) {
    throw new ApiError(body.error || `请求失败（HTTP ${response.status}）`, response.status)
  }
  return body.data as T
}

export async function apiGet<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
  })
  return parse<T>(response)
}

export async function apiSend<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(payload === undefined ? {} : { 'content-type': 'application/json' }) },
    credentials: 'same-origin',
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  return parse<T>(response)
}
