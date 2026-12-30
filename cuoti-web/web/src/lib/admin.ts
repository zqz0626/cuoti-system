/** 管理概览 / 账号管理共用的类型、文案与查询参数辅助函数。 */
import { ApiError } from '../api/client'

export interface AdminUserProfile {
  school?: string
  subject?: string
  contact?: string
  bio?: string
  birthday?: string
  avatar?: string
  [key: string]: unknown
}

/** `UserService.publicUser` 的输出结构（账号管理列表使用）。 */
export interface AdminUser {
  id: string
  accountId?: number | null
  username?: string
  displayName?: string
  role?: string
  status?: string
  profile?: AdminUserProfile | null
  email?: string
  emailVerifiedAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  lastLoginAt?: string | null
  [key: string]: unknown
}

export interface AccountRequestUser {
  id?: string
  accountId?: number | null
  displayName?: string
  email?: string
  status?: string
}

export interface AccountRequestItem {
  id: string
  userId?: string
  accountId?: number | null
  type: 'email_change' | 'account_delete' | string
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn' | string
  reason?: string
  newEmail?: string
  createdAt?: string | null
  updatedAt?: string | null
  reviewedAt?: string | null
  reviewedBy?: string
  reviewNote?: string
  withdrawnAt?: string | null
  user?: AccountRequestUser | null
}

export interface PagedAccountRequests {
  items: AccountRequestItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface AccountRequestsResponse {
  requests?: AccountRequestItem[]
  pending: PagedAccountRequests
  history: PagedAccountRequests
  pageSize: number
}

/** `AccountAdminService.listUsersAdmin` 的输出结构。 */
export interface AdminUsersResponse {
  users: AdminUser[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  registeredTotal: number
  pendingUsers: AdminUser[]
  pendingTotal: number
  rejectedUsers: AdminUser[]
  rejectedTotal: number
  [key: string]: unknown
}

export interface DataAuditResponse {
  accounts?: unknown[]
  archives?: unknown[]
  events?: unknown[]
}

export type AdminTab = 'changes' | 'approval' | 'status'

export const ADMIN_TABS: ReadonlyArray<{ id: AdminTab; label: string; hint: string }> = [
  { id: 'changes', label: '信息变更', hint: '邮箱修改与注销申请' },
  { id: 'approval', label: '账号审批', hint: '新注册申请审批' },
  { id: 'status', label: '账号状态', hint: '注册账号筛选与操作' },
]

/** 地址栏 `?tab=` 的取值归一化：只接受 changes / approval / status，默认 changes。 */
export function normalizeAdminTab(value: unknown): AdminTab {
  const raw = Array.isArray(value) ? value[0] : value
  return raw === 'approval' || raw === 'status' ? raw : 'changes'
}

/** 与旧版 accountDateText 一致：本地时间，无效值返回空串。 */
export function formatAdminDate(value: unknown): string {
  if (!value) return ''
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

export function accountStatusText(status?: string | null): string {
  if (status === 'pending') return '待审批'
  if (status === 'rejected') return '已拒绝'
  if (status === 'disabled') return '冻结'
  return '正常'
}

export function roleText(role?: string | null): string {
  return role === 'super_admin' ? '超级管理员' : '普通用户'
}

/** 与旧版 accountRequestTypeText 一致。 */
export function requestTypeText(type?: string | null): string {
  return type === 'email_change' ? '修改邮箱' : '注销账号'
}

/** 与旧版 accountRequestStatusText 一致。 */
export function requestStatusText(status?: string | null): string {
  const labels: Record<string, string> = { pending: '审核中', approved: '已通过', rejected: '未通过', withdrawn: '已撤回' }
  return labels[status || ''] || status || ''
}

/** 账号列表里的邮箱展示（含已验证标记）。 */
export function userEmailText(user: AdminUser): string {
  if (!user.email) return '未绑定'
  return `${user.email}${user.emailVerifiedAt ? '（已验证）' : ''}`
}

export function initialOf(user: { displayName?: string; username?: string }): string {
  return String(user.displayName || user.username || '?').slice(0, 1) || '?'
}

/** 申请卡片中的账号行，与旧版 adminAccountRequestCardHtml 的 userLine 一致。 */
export function requestUserLine(item: AccountRequestItem): string {
  const accountId = item.user?.accountId ?? item.accountId ?? ''
  if (!item.user) return `ID ${accountId} · 账号已注销或不存在`
  const name = item.user.displayName || '未命名账号'
  const emailPart = item.user.email ? ` · 当前邮箱 ${item.user.email}` : ''
  return `ID ${accountId} · ${name}${emailPart}`
}

export function isForbiddenError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 403
}

export function adminErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) return cause.message || fallback
  if (cause instanceof Error && cause.message) return cause.message
  if (typeof cause === 'string' && cause) return cause
  return fallback
}

/** 拼查询串：跳过空值并 trim；调用方用 '' 表示“不筛选”。 */
export function adminQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue
    const text = String(value).trim()
    if (text !== '') search.set(key, text)
  }
  return search.toString()
}
