import type { Job } from '../types'

const STATUS_LABELS: Record<string, string> = {
  queued: '排队中',
  running: '生成中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
}

const TYPE_LABELS: Record<string, string> = {
  pdf: 'PDF 导出',
  'data-export': '数据导出',
}

export type JobTone = 'pending' | 'done' | 'error' | 'muted'

export function jobStatusLabel(status: string): string {
  return STATUS_LABELS[status] || status || '未知状态'
}

export function jobStatusTone(status: string): JobTone {
  if (status === 'succeeded') return 'done'
  if (status === 'failed') return 'error'
  if (status === 'cancelled') return 'muted'
  return 'pending'
}

export function isJobActive(job: Pick<Job, 'status'> | null | undefined): boolean {
  return job?.status === 'queued' || job?.status === 'running'
}

export function jobTypeLabel(type: string): string {
  return TYPE_LABELS[type] || type || '任务'
}

/** 把任务结果大小格式化为可读文本；用于任务列表，不是计费单位。 */
export function formatFileSize(bytes: number | null | undefined): string {
  const value = Math.max(0, Number(bytes) || 0)
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

export function formatJobTime(value: unknown): string {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
