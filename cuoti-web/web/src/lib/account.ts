/** 「个人资料 / 账号」页的纯函数工具：表单映射、头像裁剪、状态文案与日期格式化。 */
import type { AccountInfo } from '../types'

/** 头像裁剪框（相对原图的 0~1 比例）。 */
export interface AccountAvatarCrop {
  left: number
  top: number
  width: number
  height: number
}

/** GET /api/account 返回的 profile 字段（与 UserService.publicUser 对齐）。 */
export interface AccountProfileFields {
  school?: string
  subject?: string
  contact?: string
  bio?: string
  birthday?: string
  avatar?: string
  avatarCrop?: Partial<AccountAvatarCrop> | null
}

/** 账号页使用的用户结构（AccountInfo 的字段在此补充类型）。 */
export interface AccountUser extends AccountInfo {
  username?: string
  displayName?: string
  role?: string
  status?: string
  email?: string
  emailVerifiedAt?: string
  createdAt?: string
  updatedAt?: string
  lastLoginAt?: string
  profile?: AccountProfileFields | null
}

/** PATCH /api/account 的请求体，也用于页面表单。 */
export interface AccountForm {
  displayName: string
  school: string
  subject: string
  contact: string
  bio: string
  birthday: string
  avatar: string
  avatarCrop: AccountAvatarCrop | null
}

/** GET /api/account/requests 与提交/撤回接口返回的申请项。 */
export interface AccountRequestItem {
  id: string
  userId?: string
  accountId?: number
  type: string
  status: string
  reason?: string
  newEmail?: string
  createdAt?: string
  updatedAt?: string
  reviewedAt?: string
  reviewedBy?: string
  reviewNote?: string
  withdrawnAt?: string
}

export const ACCOUNT_AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export const ACCOUNT_AVATAR_MAX_BYTES = 4 * 1024 * 1024
export const ACCOUNT_GIF_AVATAR_MAX_BYTES = 20 * 1024 * 1024

export function asAccountUser(value: AccountInfo | null | undefined): AccountUser | null {
  return value ? value as AccountUser : null
}

/** 把服务端 avatarCrop（可能是空对象）整理为合法裁剪框，不合法时返回 null。 */
export function normalizeAvatarCrop(value: unknown): AccountAvatarCrop | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const left = Number(source.left)
  const top = Number(source.top)
  const width = Number(source.width)
  const height = Number(source.height)
  if (![left, top, width, height].every(Number.isFinite)) return null
  if (left < 0 || top < 0 || width <= 0 || height <= 0) return null
  if (left + width > 1.0001 || top + height > 1.0001) return null
  return clampAccountAvatarCrop({ left, top, width, height })
}

export function accountFormFromUser(user: AccountUser | null | undefined): AccountForm {
  const profile = user?.profile || {}
  return {
    displayName: user?.displayName || user?.name || '',
    school: profile.school || '',
    subject: profile.subject || '',
    contact: profile.contact || '',
    bio: profile.bio || '',
    birthday: profile.birthday || '',
    avatar: profile.avatar || '',
    avatarCrop: normalizeAvatarCrop(profile.avatarCrop),
  }
}

/** 旧版按生日计算年龄：格式或日期不合法、或年龄不在 0~149 时返回 null。 */
export function accountAgeFromBirthday(value: unknown): number | null {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const birth = new Date(year, month - 1, day)
  if (birth.getFullYear() !== year || birth.getMonth() !== month - 1 || birth.getDate() !== day) return null
  const now = new Date()
  let age = now.getFullYear() - year
  const hasHadBirthday = now.getMonth() > month - 1 || (now.getMonth() === month - 1 && now.getDate() >= day)
  if (!hasHadBirthday) age -= 1
  return age >= 0 && age < 150 ? age : null
}

export function accountAvatarInitial(name: unknown): string {
  const text = String(name || '').trim()
  return text ? Array.from(text)[0] || '我' : '我'
}

/** 旧版头像裁剪样式：object-view-box 按比例裁切（不支持该属性的浏览器会显示整图）。 */
export function accountAvatarCropCss(crop: unknown): string {
  if (!crop || typeof crop !== 'object') return ''
  const source = crop as Record<string, unknown>
  const left = Number(source.left)
  const top = Number(source.top)
  const width = Number(source.width)
  const height = Number(source.height)
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return ''
  const right = Math.max(0, 1 - left - width)
  const bottom = Math.max(0, 1 - top - height)
  return `object-fit:fill;object-view-box:inset(${(top * 100).toFixed(4)}% ${(right * 100).toFixed(4)}% ${(bottom * 100).toFixed(4)}% ${(left * 100).toFixed(4)}%)`
}

export function accountAvatarMimeFromFile(file: { name?: string | null; type?: string | null }): string {
  const type = String(file.type || '').toLowerCase()
  if ((ACCOUNT_AVATAR_TYPES as readonly string[]).includes(type)) return type
  const name = String(file.name || '').toLowerCase()
  if (/\.png$/.test(name)) return 'image/png'
  if (/\.jpe?g$/.test(name)) return 'image/jpeg'
  if (/\.webp$/.test(name)) return 'image/webp'
  if (/\.gif$/.test(name)) return 'image/gif'
  return ''
}

/** 居中裁成正方形的基础裁剪框。 */
export function accountAvatarBaseCrop(width: number, height: number): AccountAvatarCrop {
  const w = Math.max(1, Number(width) || 1)
  const h = Math.max(1, Number(height) || 1)
  if (w >= h) {
    const cropWidth = h / w
    return { left: (1 - cropWidth) / 2, top: 0, width: cropWidth, height: 1 }
  }
  const cropHeight = w / h
  return { left: 0, top: (1 - cropHeight) / 2, width: 1, height: cropHeight }
}

export function clampAccountAvatarCrop(crop: AccountAvatarCrop): AccountAvatarCrop {
  const width = Math.min(1, Math.max(0.01, Number(crop.width) || 1))
  const height = Math.min(1, Math.max(0.01, Number(crop.height) || 1))
  const left = Math.min(Math.max(0, Number(crop.left) || 0), Math.max(0, 1 - width))
  const top = Math.min(Math.max(0, Number(crop.top) || 0), Math.max(0, 1 - height))
  return { left, top, width, height }
}

export function accountDateText(value: unknown): string {
  if (!value) return ''
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

export function accountStatusText(status: unknown): string {
  if (status === 'pending') return '待审批'
  if (status === 'rejected') return '已拒绝'
  if (status === 'disabled') return '冻结'
  return '正常'
}

export function accountRoleText(role: unknown): string {
  return role === 'super_admin' ? '超级管理员' : '普通用户'
}

export function accountRequestTypeText(type: unknown): string {
  return type === 'email_change' ? '修改邮箱' : '注销账号'
}

export function accountRequestStatusText(status: unknown): string {
  const map: Record<string, string> = { pending: '审核中', approved: '已通过', rejected: '未通过', withdrawn: '已撤回' }
  return map[String(status || '')] || String(status || '')
}
