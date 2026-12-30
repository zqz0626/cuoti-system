import { describe, expect, it } from 'vitest'
import { formatFileSize, formatJobTime, isJobActive, jobStatusLabel, jobStatusTone, jobTypeLabel } from '../../web/src/lib/job-utils'

describe('后台任务展示工具', () => {
  it('状态文案与色调映射', () => {
    expect(jobStatusLabel('queued')).toBe('排队中')
    expect(jobStatusLabel('running')).toBe('生成中')
    expect(jobStatusLabel('succeeded')).toBe('已完成')
    expect(jobStatusLabel('failed')).toBe('失败')
    expect(jobStatusLabel('cancelled')).toBe('已取消')
    expect(jobStatusLabel('unknown-x')).toBe('unknown-x')
    expect(jobStatusLabel('')).toBe('未知状态')
    expect(jobStatusTone('succeeded')).toBe('done')
    expect(jobStatusTone('failed')).toBe('error')
    expect(jobStatusTone('cancelled')).toBe('muted')
    expect(jobStatusTone('queued')).toBe('pending')
    expect(jobStatusTone('running')).toBe('pending')
  })

  it('进行中判断与类型文案', () => {
    expect(isJobActive({ status: 'queued' })).toBe(true)
    expect(isJobActive({ status: 'running' })).toBe(true)
    expect(isJobActive({ status: 'succeeded' })).toBe(false)
    expect(isJobActive({ status: 'failed' })).toBe(false)
    expect(isJobActive(null)).toBe(false)
    expect(jobTypeLabel('pdf')).toBe('PDF 导出')
    expect(jobTypeLabel('data-export')).toBe('数据导出')
    expect(jobTypeLabel('other')).toBe('other')
    expect(jobTypeLabel('')).toBe('任务')
  })

  it('文件大小与时间格式化', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.0 MB')
    expect(formatJobTime(null)).toBe('—')
    expect(formatJobTime('not-a-date')).toBe('—')
    expect(formatJobTime(new Date(2026, 0, 2, 3, 4))).toBe('2026-01-02 03:04')
  })
})
