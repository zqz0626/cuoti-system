import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptAiRun,
  aiRunConfigReady,
  aiRunPromptPreview,
  aiRunState,
  askAiRun,
  cancelAiRun,
  loadAiRunSettings,
} from '../../web/src/lib/ai-run'

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true, data }),
  } as unknown as Response
}

const settings = {
  enabled: true,
  activeConfigId: 'c1',
  configs: [
    { id: 'c1', name: '主配置', model: 'model-a', baseUrl: 'https://example.invalid/v1', hasKey: true, active: true },
    { id: 'c2', name: '备用', model: 'model-b', baseUrl: 'https://example.invalid/v1', hasKey: false },
  ],
  prompts: {
    scenarioDefaults: { intake: 's2' },
    standards: [
      { id: 's1', scenario: 'intake', name: '标准一', value: '标准一内容', isDefault: true },
      { id: 's2', scenario: 'intake', name: '标准二', value: '标准二内容' },
      { id: 's3', scenario: 'report', name: '报告标准', value: '报告标准内容' },
    ],
    scenarios: {
      intake: {
        id: 'intake', label: '错题录入分析', prompt: '场景默认提示词',
        templates: [
          { id: 't1', name: '大纲一', prompt: '请按{{standard}}分析题目' },
          { id: 't2', name: '大纲二', prompt: '第二套大纲' },
        ],
      },
      report: { id: 'report', label: '学习报告', prompt: '报告提示词', templates: [] },
    },
  },
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(settings)))
})

afterEach(() => {
  if (aiRunState.open) cancelAiRun()
  vi.unstubAllGlobals()
})

describe('AI 运行确认弹窗状态（lib/ai-run）', () => {
  it('打开时读取 AI 设置，默认选中当前模型、第一个大纲与场景默认标准，确认返回选择结果', async () => {
    const pending = askAiRun({ scenario: 'intake', title: 'AI 分析错题', fallbackLabel: '本地规则分析' })
    await vi.waitFor(() => expect(aiRunState.loading).toBe(false))
    expect(aiRunState.settings).not.toBeNull()
    expect(aiRunState.configId).toBe('c1')
    expect(aiRunState.templateId).toBe('t1')
    expect(aiRunState.standardId).toBe('s2')
    expect(aiRunConfigReady()).toBe(true)
    expect(aiRunPromptPreview()).toContain('标准二内容')
    expect(aiRunPromptPreview()).toContain('分析题目')

    acceptAiRun()
    await expect(pending).resolves.toEqual({
      configId: 'c1',
      standardId: 's2',
      promptOverride: '请按{{standard}}分析题目',
      fallback: false,
    })
    expect(aiRunState.open).toBe(false)
  })

  it('取消返回 null；没有可用模型时禁用确认，只有本地兜底场景可选择兜底', async () => {
    const cancelled = askAiRun({ scenario: 'intake', title: 'AI 分析错题' })
    await vi.waitFor(() => expect(aiRunState.loading).toBe(false))
    cancelAiRun()
    await expect(cancelled).resolves.toBeNull()

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ...settings, enabled: false, configs: [] })))
    const noModel = askAiRun({ scenario: 'report', title: 'AI 生成报告' })
    await vi.waitFor(() => expect(aiRunState.loading).toBe(false))
    expect(aiRunConfigReady()).toBe(false)
    acceptAiRun()
    expect(aiRunState.open).toBe(true)
    cancelAiRun()
    await expect(noModel).resolves.toBeNull()

    const fallback = askAiRun({ scenario: 'intake', title: 'AI 分析错题', fallbackLabel: '用本地规则分析' })
    await vi.waitFor(() => expect(aiRunState.loading).toBe(false))
    expect(aiRunConfigReady()).toBe(false)
    acceptAiRun()
    await expect(fallback).resolves.toEqual({ configId: '', standardId: '', promptOverride: '', fallback: true })
  })

  it('读取 AI 设置失败时在状态里保留错误，重试成功后恢复', async () => {
    let attempts = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      attempts += 1
      if (attempts === 1) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ ok: false, error: '模拟读取失败' }),
        } as unknown as Response
      }
      return jsonResponse(settings)
    }))
    const pending = askAiRun({ scenario: 'report', title: 'AI 生成报告' })
    await vi.waitFor(() => expect(aiRunState.loading).toBe(false))
    expect(aiRunState.error).toContain('模拟读取失败')
    await loadAiRunSettings()
    expect(aiRunState.error).toBe('')
    expect(aiRunState.settings).not.toBeNull()
    cancelAiRun()
    await expect(pending).resolves.toBeNull()
  })
})
