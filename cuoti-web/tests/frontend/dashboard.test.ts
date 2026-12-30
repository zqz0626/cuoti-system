import { describe, expect, it } from 'vitest'
import { filterStudents, mergeBankCards, studentSearchText } from '../../web/src/lib/dashboard'
import type { DashboardData, StudentSummary } from '../../web/src/types'

const students: StudentSummary[] = [
  {
    name: '小明', grade: '七上', group: '一班', count: 2, unanalyzed: 1, reviewTotal: 3,
    cards: [
      { student: '小明', studentName: '小明', date: '2026-01-02', topic: '代数', point: '方程', cause: '粗心', difficulty: '中', status: '已分析', tags: ['计算'], grade: '七上', type: 'wrong' },
    ],
  },
  { name: '小红', grade: '八下', group: '', count: 0, unanalyzed: 0, reviewTotal: 0, cards: [] },
]

const dashboard: DashboardData = {
  totals: { students: 2, cards: 1, thisWeek: 0, unanalyzed: 0 },
  topics: [], causes: [], trend: [], recent: [],
  students,
  similarQuestions: [{ relPath: 's1', date: '2026-01-03', student: '', topic: '几何', point: '全等', cause: '待分析', difficulty: '易', status: '待分析', question: '求证全等', type: 'similar' }],
}

describe('学生筛选与题库合并', () => {
  it('学生搜索文本包含分组与错题元数据', () => {
    const text = studentSearchText(students[0])
    expect(text).toContain('小明')
    expect(text).toContain('一班')
    expect(text).toContain('代数')
    expect(text).toContain('计算')
    expect(text).not.toContain('小红')
  })

  it('按年级和关键词筛选学生', () => {
    expect(filterStudents(students, '', 'all').map(item => item.name)).toEqual(['小明', '小红'])
    expect(filterStudents(students, '', '七年级').map(item => item.name)).toEqual(['小明'])
    expect(filterStudents(students, '小红', 'all').map(item => item.name)).toEqual(['小红'])
    expect(filterStudents(students, '一班', 'all').map(item => item.name)).toEqual(['小明'])
    expect(filterStudents(students, '数学', 'all')).toEqual([])
  })

  it('合并错题与同类型题，并补齐展示字段', () => {
    const merged = mergeBankCards(dashboard)
    expect(merged).toHaveLength(2)
    expect(merged[0]).toMatchObject({ type: 'wrong', studentName: '小明' })
    expect(merged[1]).toMatchObject({ type: 'similar', studentName: '通用' })
    expect(mergeBankCards(null)).toEqual([])
  })
})
