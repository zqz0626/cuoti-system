import { describe, expect, it } from 'vitest'
import { escapeHtml, formatNumber } from '../../web/src/lib/core/text.js'
import { normalizeTagList } from '../../web/src/lib/core/tags.js'
import { bankSearchText, cardType, filterBankCards, gradeGroup, normalizeCardStatus, sortBankCards } from '../../web/src/lib/core/bank.js'

describe('核心文本工具（原生前端与 Vue 共用）', () => {
  it('escapeHtml 转义 HTML 特殊字符并处理空值', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    expect(escapeHtml("a & 'b'")).toBe('a &amp; &#39;b&#39;')
    expect(escapeHtml(null)).toBe('')
    expect(escapeHtml(undefined)).toBe('')
  })

  it('formatNumber 使用千分位，非数字回退为 0', () => {
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber('42')).toBe('42')
    expect(formatNumber('abc')).toBe('0')
  })
})

describe('标签（与后端 lib/tags.js 同规则）', () => {
  it('去重、去空、按 Unicode 码点截断到 7 个字、最多 20 个', () => {
    expect(normalizeTagList(' a,b,,a，c  ')).toEqual(['a', 'b', 'c'])
    expect(normalizeTagList(['一二三四五六七八九十', ' abcdefgh ', 'abcdefg'])).toEqual(['一二三四五六七', 'abcdefg'])
    expect(normalizeTagList(Array.from({ length: 30 }, (_, index) => `t${index + 1}`))).toHaveLength(20)
  })
})

describe('题库纯函数', () => {
  const cards = [
    { relPath: 'a', date: '2026-01-02', studentName: '小明', student: '小明', grade: '七上', topic: '代数', point: '方程', cause: '粗心', difficulty: '中', status: '已分析', tags: ['计算'], type: 'wrong' },
    { relPath: 'b', date: '2026-01-05', studentName: '小红', student: '小红', grade: '八上', topic: '几何', point: '全等', cause: '概念不清', difficulty: '难', status: '待分析', tags: ['证明'], type: 'wrong' },
    { relPath: 'c', date: '2026-01-03', studentName: '通用', student: '', grade: '七上', topic: '几何', point: '全等', cause: '待分析', difficulty: '易', status: '待分析', tags: [], type: 'similar', question: '求全等三角形', answer: 'SAS' },
  ]

  it('类型与状态归一', () => {
    expect(cardType({ type: 'similar' })).toBe('similar')
    expect(cardType({ kind: 'similar' })).toBe('similar')
    expect(cardType({})).toBe('wrong')
    expect(normalizeCardStatus('已分析')).toBe('已分析')
    expect(normalizeCardStatus('拓展')).toBe('待分析')
    expect(normalizeCardStatus(undefined)).toBe('待分析')
  })

  it('年级归组', () => {
    expect(gradeGroup('七上')).toBe('七年级')
    expect(gradeGroup('八年级')).toBe('八年级')
    expect(gradeGroup('九下')).toBe('九年级')
    expect(gradeGroup('')).toBe('其他')
  })

  it('搜索文本包含同类型题的题干与答案，并可命中文档类型', () => {
    expect(bankSearchText(cards[2])).toContain('求全等三角形')
    expect(bankSearchText(cards[2])).toContain('同类型题')
    expect(bankSearchText(cards[0])).toContain('计算')
  })

  it('多条件与搜索取交集', () => {
    expect(filterBankCards(cards, {}).map(card => card.relPath)).toEqual(['a', 'b', 'c'])
    expect(filterBankCards(cards, { type: 'wrong' }).map(card => card.relPath)).toEqual(['a', 'b'])
    expect(filterBankCards(cards, { status: '待分析' }).map(card => card.relPath)).toEqual(['b', 'c'])
    expect(filterBankCards(cards, { grade: '七年级' }).map(card => card.relPath)).toEqual(['a', 'c'])
    expect(filterBankCards(cards, { grade: 'all' })).toHaveLength(3)
    expect(filterBankCards(cards, { topic: '几何', tag: '证明' }).map(card => card.relPath)).toEqual(['b'])
    expect(filterBankCards(cards, { query: 'SAS' }).map(card => card.relPath)).toEqual(['c'])
    expect(filterBankCards(cards, { query: '不存在' })).toEqual([])
    expect(filterBankCards(cards, { point: '全等', cause: '概念不清' }).map(card => card.relPath)).toEqual(['b'])
  })

  it('日期排序支持升降序并保持稳定', () => {
    expect(sortBankCards(cards, 'desc').map(card => card.relPath)).toEqual(['b', 'c', 'a'])
    expect(sortBankCards(cards, 'asc').map(card => card.relPath)).toEqual(['a', 'c', 'b'])
    expect(sortBankCards(cards)).toHaveLength(3)
    expect(cards.map(card => card.relPath)).toEqual(['a', 'b', 'c'])
  })
})
