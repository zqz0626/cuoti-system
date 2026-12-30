import { describe, expect, it } from 'vitest'
import { availableStandards, composePromptWithStandard, finalPromptPreview, scenarioList, templatePreview, uniqueCopyName } from '../../web/src/lib/ai-prompts'
import type { PromptSettings, PromptStandard } from '../../web/src/types'

const standards: PromptStandard[] = [
  { id: 'std_intake', scenario: 'intake', name: '录入默认标准', value: '默认标准内容', isDefault: true },
  { id: 'std_all', scenario: 'all', name: '通用标准', value: '通用内容', isDefault: false },
  { id: 'std_report', scenario: 'report', name: '报告标准', value: '报告标准内容', isDefault: true },
]

const prompts: PromptSettings = {
  standards,
  scenarioDefaults: { intake: 'std_intake', report: 'std_report' },
  scenarios: {
    intake: {
      id: 'intake', label: '录入分析', prompt: '请分析题目 {{standard}}', templates: [
        { id: 'default', name: '默认大纲', prompt: '请分析题目 {{standard}}', isDefault: true },
      ],
    },
    report: {
      id: 'report', label: '生成报告', prompt: '请生成报告', templates: [
        { id: 'default', name: '默认大纲', prompt: '请生成报告', isDefault: true },
        { id: 'tpl_1', name: '期中讲评', prompt: '请按期中讲评写 {{standard}}' },
      ],
    },
  },
}

describe('AI 提示词纯函数', () => {
  it('合并标准：有 {{standard}} 替换，没有时加到最前；空标准不改动', () => {
    expect(composePromptWithStandard('请按 {{standard}} 分析', '严格标准')).toBe('请按 严格标准 分析')
    expect(composePromptWithStandard('请按 {{ standard }} 分析', '严格标准')).toBe('请按 严格标准 分析')
    expect(composePromptWithStandard('请分析题目', '严格标准')).toBe('严格标准\n\n请分析题目')
    expect(composePromptWithStandard('请分析题目', '')).toBe('请分析题目')
    expect(composePromptWithStandard('', '严格标准')).toBe('严格标准\n\n')
    expect(composePromptWithStandard(null, null)).toBe('')
  })

  it('不重复替换标准里的 {{standard}} 字样（替换值不会被再次处理）', () => {
    expect(composePromptWithStandard('A {{standard}} B', '含 {{standard}} 的值')).toBe('A 含 {{standard}} 的值 B')
  })

  it('摘要压缩空白并截断', () => {
    expect(templatePreview('  a\n\n b  ', 96)).toBe('a b')
    expect(templatePreview('')).toBe('（空模板）')
    expect(templatePreview('1234567890', 5)).toBe('12345…')
  })

  it('场景可用标准：专属场景 + all', () => {
    expect(availableStandards(standards, 'intake').map(item => item.id)).toEqual(['std_intake', 'std_all'])
    expect(availableStandards(standards, 'report').map(item => item.id)).toEqual(['std_all', 'std_report'])
    expect(availableStandards(standards, 'similar_question').map(item => item.id)).toEqual(['std_all'])
    expect(availableStandards(null as unknown as PromptStandard[], 'intake')).toEqual([])
  })

  it('场景列表与模板顺序来自接口数据', () => {
    expect(scenarioList(prompts).map(item => item.id)).toEqual(['intake', 'report'])
    expect(scenarioList(null)).toEqual([])
    expect(prompts.scenarios.report.templates.map(item => item.id)).toEqual(['default', 'tpl_1'])
  })

  it('副本命名：自动避开已有名称', () => {
    expect(uniqueCopyName([], '默认大纲 副本')).toBe('默认大纲 副本')
    expect(uniqueCopyName(['默认大纲 副本'], '默认大纲 副本')).toBe('默认大纲 副本 2')
    expect(uniqueCopyName(['默认大纲 副本', '默认大纲 副本 2'], '默认大纲 副本')).toBe('默认大纲 副本 3')
  })

  it('最终提示词预览：编辑/查看中的大纲优先，标准默认回退', () => {
    expect(finalPromptPreview({
      scenario: prompts.scenarios.intake, standards, defaultStandardId: 'std_intake',
    })).toBe('请分析题目 默认标准内容')
    expect(finalPromptPreview({
      scenario: prompts.scenarios.intake, standards, defaultStandardId: 'std_intake',
      editingOutlinePrompt: '编辑中的大纲',
    })).toBe('默认标准内容\n\n编辑中的大纲')
    expect(finalPromptPreview({
      scenario: prompts.scenarios.report, standards, defaultStandardId: 'std_report',
      viewingOutlinePrompt: '查看中的大纲 {{standard}}',
    })).toBe('查看中的大纲 报告标准内容')
    expect(finalPromptPreview({
      scenario: prompts.scenarios.intake, standards, defaultStandardId: 'std_intake',
      selectedStandardValue: '选中的标准',
    })).toBe('请分析题目 选中的标准')
  })
})
