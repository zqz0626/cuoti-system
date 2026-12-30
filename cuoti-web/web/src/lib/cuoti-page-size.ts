/** 与旧版 public/app.js 共用 localStorage 键 cuoti-page-sizes-v5，按页面读写每页条数。 */

export type PageSizeKey = 'student' | 'error' | 'records'

const STORAGE_KEY = 'cuoti-page-sizes-v5'

function readAll(): Record<string, unknown> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** 读取某一页的每页条数；非法或缺失时回退到 fallback（不写入）。 */
export function readPageSize(key: PageSizeKey, sizes: number[], fallback: number): number {
  const value = Number(readAll()[key])
  return sizes.includes(value) ? value : fallback
}

/** 合并写入某一页的每页条数，保留其他页面已保存的值。 */
export function writePageSize(key: PageSizeKey, value: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [key]: value }))
  } catch {
    /* localStorage 不可用时忽略 */
  }
}
