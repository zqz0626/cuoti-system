import { reactive } from 'vue'
import { apiGet } from '../api/client'
import { availableStandards, composePromptWithStandard } from './ai-prompts'
import type { AiConfigItem, AiSettingsData, PromptScenario, PromptStandard, PromptTemplate } from '../types'

/**
 * AI 运行确认弹窗的全局状态（与 lib/confirm.ts 同思路：调用方 await askAiRun(...)，
 * App.vue 挂载的 AiRunModal 负责渲染并回传选择结果）。
 * 页面内不再内联摆放 AI 生成设置；模型/大纲/标准在这里临时选择，默认值来自「设置 → AI 设置」。
 */
export interface AiRunRequest {
  /** 提示词场景 id（与 GET /api/settings/ai 返回的 scenarios 一致）。 */
  scenario: string
  title?: string
  description?: string
  confirmLabel?: string
  /** 未配置可用模型时仍允许继续的按钮文案（例如录入页的本地规则分析）；不传则禁用确认。 */
  fallbackLabel?: string
}

export interface AiRunSelection {
  configId: string
  standardId: string
  promptOverride: string
  /** true 表示没有可用模型、用户选择了本地兜底（仅 fallbackLabel 场景）。 */
  fallback: boolean
}

export interface AiRunState {
  open: boolean
  loading: boolean
  error: string
  request: AiRunRequest | null
  settings: AiSettingsData | null
  configId: string
  templateId: string
  standardId: string
  previewOpen: boolean
}

export const aiRunState = reactive<AiRunState>({
  open: false,
  loading: false,
  error: '',
  request: null,
  settings: null,
  configId: '',
  templateId: '',
  standardId: '',
  previewOpen: false,
})

let resolver: ((value: AiRunSelection | null) => void) | null = null
let returnFocus: HTMLElement | null = null
let loadToken = 0

export function aiRunScenario(state: AiRunState = aiRunState): PromptScenario | null {
  const id = state.request?.scenario || ''
  return state.settings?.prompts?.scenarios?.[id] || null
}

export function aiRunScenarioLabel(state: AiRunState = aiRunState): string {
  return aiRunScenario(state)?.label || state.request?.title || 'AI 操作'
}

export function aiRunTemplates(state: AiRunState = aiRunState): PromptTemplate[] {
  return aiRunScenario(state)?.templates || []
}

export function aiRunStandards(state: AiRunState = aiRunState): PromptStandard[] {
  const id = state.request?.scenario || ''
  return availableStandards(state.settings?.prompts?.standards || [], id)
}

export function aiRunConfigs(state: AiRunState = aiRunState): AiConfigItem[] {
  return state.settings?.configs || []
}

export function aiRunSelectedConfig(state: AiRunState = aiRunState): AiConfigItem | null {
  return aiRunConfigs(state).find(config => config.id === state.configId) || null
}

export function aiRunSelectedTemplate(state: AiRunState = aiRunState): PromptTemplate | null {
  const templates = aiRunTemplates(state)
  return templates.find(template => template.id === state.templateId) || templates[0] || null
}

export function aiRunSelectedStandard(state: AiRunState = aiRunState): PromptStandard | null {
  const standards = aiRunStandards(state)
  return standards.find(standard => standard.id === state.standardId) || null
}

/** 所选模型配置是否可用：当前配置看 enabled；其他配置要求已保存密钥且填了模型与地址。 */
export function aiRunConfigReady(state: AiRunState = aiRunState): boolean {
  const config = aiRunSelectedConfig(state)
  if (!state.settings || !config) return false
  if (config.id === state.settings.activeConfigId) return state.settings.enabled === true
  return Boolean(config.hasKey && config.model && config.baseUrl)
}

/** 下方“查看最终提示词预览”的内容：所选大纲（或场景默认）套用所选标准。 */
export function aiRunPromptPreview(state: AiRunState = aiRunState): string {
  const scenario = aiRunScenario(state)
  const template = aiRunSelectedTemplate(state)
  const standard = aiRunSelectedStandard(state)
  const base = String(template?.prompt || scenario?.prompt || scenario?.defaultPrompt || '')
  if (!base) return ''
  return composePromptWithStandard(base, String(standard?.value || ''))
}

export function aiRunUnavailableText(state: AiRunState = aiRunState): string {
  if (!state.settings) return ''
  const configs = aiRunConfigs(state)
  if (!state.settings.enabled && !configs.length) return '还没有可用的 AI 模型配置，请先到「设置 → AI 设置」添加模型地址、模型名和 API Key。'
  if (!configs.length) return '还没有可用的 AI 模型配置，请先到「设置 → AI 设置」添加。'
  if (!aiRunConfigReady(state) && configs.length === 1) return '当前模型配置尚未启用或缺少密钥，请到「设置 → AI 设置」检查。'
  return ''
}

function finish(result: AiRunSelection | null): void {
  const focus = returnFocus
  aiRunState.open = false
  aiRunState.loading = false
  aiRunState.error = ''
  aiRunState.request = null
  aiRunState.settings = null
  aiRunState.previewOpen = false
  const resolve = resolver
  resolver = null
  returnFocus = null
  if (focus && typeof focus.focus === 'function') {
    try { focus.focus({ preventScroll: true }) } catch { /* 聚焦失败不影响关闭 */ }
  }
  if (resolve) resolve(result)
}

function applyAiSettings(data: AiSettingsData): void {
  const state = aiRunState
  state.settings = data
  const configs = data.configs || []
  state.configId = configs.find(config => config.id === data.activeConfigId)?.id || configs[0]?.id || ''
  const scenarioId = state.request?.scenario || ''
  const templates = data.prompts?.scenarios?.[scenarioId]?.templates || []
  state.templateId = templates[0]?.id || ''
  const standards = availableStandards(data.prompts?.standards || [], scenarioId)
  const defaultId = data.prompts?.scenarioDefaults?.[scenarioId] || ''
  state.standardId = standards.find(standard => standard.id === defaultId)?.id || standards[0]?.id || ''
  state.previewOpen = false
}

export async function loadAiRunSettings(): Promise<void> {
  const state = aiRunState
  const token = ++loadToken
  state.loading = true
  state.error = ''
  try {
    const data = await apiGet<AiSettingsData>('/api/settings/ai')
    if (token !== loadToken || !state.open) return
    applyAiSettings(data)
  } catch (cause) {
    if (token !== loadToken || !state.open) return
    state.error = (cause as Error).message || '读取 AI 设置失败'
  } finally {
    if (token === loadToken) state.loading = false
  }
}

/** 打开 AI 确认弹窗；确认返回选择结果，取消返回 null。 */
export function askAiRun(request: AiRunRequest): Promise<AiRunSelection | null> {
  if (resolver) finish(null)
  const state = aiRunState
  if (typeof document !== 'undefined') {
    const active = document.activeElement
    returnFocus = active instanceof HTMLElement ? active : null
  }
  state.open = true
  state.loading = true
  state.error = ''
  state.settings = null
  state.configId = ''
  state.templateId = ''
  state.standardId = ''
  state.previewOpen = false
  state.request = { ...request }
  void loadAiRunSettings()
  return new Promise<AiRunSelection | null>(resolve => { resolver = resolve })
}

export function cancelAiRun(): void {
  if (!aiRunState.open) return
  finish(null)
}

/** 确认：可用则返回已选配置/大纲/标准；不可用但有本地兜底文案时返回 fallback。 */
export function acceptAiRun(): void {
  const state = aiRunState
  if (!state.open || state.loading) return
  if (!aiRunConfigReady(state)) {
    if (state.request?.fallbackLabel) {
      finish({ configId: '', standardId: '', promptOverride: '', fallback: true })
    }
    return
  }
  const template = aiRunSelectedTemplate(state)
  finish({
    configId: state.configId,
    standardId: state.standardId,
    promptOverride: template ? String(template.prompt || '') : '',
    fallback: false,
  })
}
