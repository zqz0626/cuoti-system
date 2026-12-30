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

function redirectToLogin(): void {
  const target = '/app/#/login'
  if (location.pathname.startsWith('/app')) location.hash = '#/login'
  else location.href = target
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    redirectToLogin()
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

/**
 * 与 apiSend 相同，但 401 时只抛错、不跳转登录页。
 * 用于登录/注册/找回密码等公开接口，避免错误凭据触发整页跳转。
 */
export async function apiRaw<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(payload === undefined ? {} : { 'content-type': 'application/json' }) },
    credentials: 'same-origin',
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({})) as Envelope<T>
  if (!response.ok || body.ok === false) {
    throw new ApiError(body.error || `请求失败（HTTP ${response.status}）`, response.status)
  }
  return body.data as T
}

/** 上传原始二进制（如导入导出 ZIP）。 */
export async function apiUpload<T>(url: string, bytes: Blob | ArrayBuffer, query = ''): Promise<T> {
  const response = await fetch(query ? `${url}?${query}` : url, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/octet-stream' },
    credentials: 'same-origin',
    body: bytes,
  })
  return parse<T>(response)
}
