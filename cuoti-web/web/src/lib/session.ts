import { reactive } from 'vue'
import type { AccountInfo } from '../types'

/** 当前登录态与站点配置（/api/account 会同时返回 authRequired / notification）。 */
export const session = reactive({
  loaded: false,
  user: null as AccountInfo | null,
  authRequired: false,
  notification: null as unknown,
})

export type SessionState = typeof session

/**
 * 读取 /api/account（已缓存，force=true 时强制刷新）。
 * 启用账号但未登录时该接口返回 401，这里按未登录处理，不抛错。
 */
export async function loadSession(force = false): Promise<SessionState> {
  if (session.loaded && !force) return session
  try {
    const response = await fetch('/api/account', {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (response.status === 401) {
      session.user = null
      session.authRequired = true
      session.notification = null
    } else {
      const body = await response.json().catch(() => ({})) as {
        data?: AccountInfo | null
        authRequired?: boolean
        notification?: unknown
      }
      session.user = body.data || null
      session.authRequired = body.authRequired === true
      session.notification = body.notification ?? null
    }
  } catch {
    session.user = null
  }
  session.loaded = true
  return session
}

export function clearSession(): void {
  session.loaded = false
  session.user = null
}

/** 本地模式（未启用账号）或当前登录用户是超级管理员。 */
export function isSuperAdmin(): boolean {
  return session.user?.role === 'super_admin'
}
