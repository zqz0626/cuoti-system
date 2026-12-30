import type { PromptScenario, PromptSettings, PromptStandard, PromptTemplate } from '../types'

/** 把分析标准合并进提示词：有 {{standard}} 则替换该占位符，否则把标准加在最前面。 */
export function composePromptWithStandard(
  template: string | null | undefined,
  standard: string | null | undefined,
): string {
  const text = String(template ?? '')
  const value = String(standard ?? '')
  if (/\{\{\s*standard\s*\}\}/.test(text)) {
    return text.replace(/\{\{\s*standard\s*\}\}/g, () => value)
  }
  return value ? `${value}\n\n${text}` : text
}

/** 卡片摘要：压缩空白并截断。 */
export function templatePreview(prompt: string | null | undefined, length = 96): string {
  const text = String(prompt ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return '（空模板）'
  return text.length > length ? `${text.slice(0, length)}…` : text
}

/** 某场景可用的分析标准：专属场景或 all。 */
export function availableStandards(standards: PromptStandard[], scenarioId: string): PromptStandard[] {
  return (standards || []).filter(standard => standard.scenario === scenarioId || standard.scenario === 'all')
}

/** 按 { id: scenario } 的固定顺序列出场景（由后端 resolvePromptSettings 保证顺序）。 */
export function scenarioList(prompts: PromptSettings | null | undefined): PromptScenario[] {
  return Object.values(prompts?.scenarios || {})
}

export function scenarioTemplates(prompts: PromptSettings | null | undefined, scenarioId: string): PromptTemplate[] {
  return prompts?.scenarios?.[scenarioId]?.templates || []
}

/** 生成不重名的“副本”名称：base、base 2、base 3 …；legacy 的 nextOutlineName 是同样规则。 */
export function uniqueCopyName(existingNames: string[], base: string): string {
  const names = new Set((existingNames || []).map(name => String(name || '')))
  let name = base
  let index = 2
  while (names.has(name)) name = `${base} ${index++}`
  return name
}

/** 最终提示词预览：编辑/查看中的大纲或标准优先，否则用场景默认。 */
export function finalPromptPreview(options: {
  scenario: PromptScenario | null | undefined
  standards: PromptStandard[]
  defaultStandardId: string
  editingOutlinePrompt?: string | null
  viewingOutlinePrompt?: string | null
  selectedStandardValue?: string | null
}): string {
  const { scenario, standards, defaultStandardId } = options
  const editing = options.editingOutlinePrompt
  const viewing = options.viewingOutlinePrompt
  let prompt = ''
  if (editing !== undefined && editing !== null) prompt = String(editing)
  else if (viewing !== undefined && viewing !== null) prompt = String(viewing)
  else if (String(scenario?.prompt || '').trim()) prompt = String(scenario?.prompt || '')
  else prompt = String(scenario?.templates?.[0]?.prompt || '')
  const selected = options.selectedStandardValue
  const standard = selected !== undefined && selected !== null
    ? String(selected)
    : String(standards.find(item => item.id === defaultStandardId)?.value || standards[0]?.value || '')
  return composePromptWithStandard(prompt, standard)
}
