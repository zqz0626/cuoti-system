import { gradeGroup } from '../../../public/core/bank.js'
import type { BankCard, DashboardData, StudentSummary } from '../types'

/** 学生搜索文本：姓名/年级/分组 + 错题的年级/分组/日期/专题/知识点/错因/来源/难度/状态/标签（不搜题干）。 */
export function studentSearchText(student: StudentSummary): string {
  const parts: string[] = [student.name, student.grade, student.group || '']
  for (const card of student.cards || []) {
    parts.push(
      card.grade || '', card.group || '', card.date || '', card.topic || '', card.point || '', card.cause || '',
      card.source || '', card.difficulty || '', card.status || '', ...(Array.isArray(card.tags) ? card.tags : []),
    )
  }
  return parts.filter(Boolean).join(' ').toLowerCase()
}

export function filterStudents(students: StudentSummary[], query: string, grade: string): StudentSummary[] {
  const q = String(query || '').trim().toLowerCase()
  const gradeFilter = String(grade || 'all')
  return (students || []).filter(student => {
    if (gradeFilter !== 'all' && gradeGroup(student.grade) !== gradeFilter) return false
    if (q && !studentSearchText(student).includes(q)) return false
    return true
  })
}

/** 合并错题摘要与同类型题，供题库页统一筛选和展示。 */
export function mergeBankCards(data: DashboardData | null | undefined): BankCard[] {
  if (!data) return []
  const wrong: BankCard[] = []
  for (const student of data.students || []) {
    for (const card of student.cards || []) {
      wrong.push({
        ...card,
        type: 'wrong',
        kind: 'wrong',
        studentName: card.studentName || card.student || student.name,
        grade: card.grade || card.studentGrade || student.grade || '',
      })
    }
  }
  const similar: BankCard[] = (data.similarQuestions || []).map(card => ({
    ...card,
    type: 'similar',
    kind: 'similar',
    studentName: card.student || '通用',
    grade: card.grade || card.studentGrade || '',
  }))
  return [...wrong, ...similar]
}

export function uniqueValues(values: Array<string | undefined | null>): string[] {
  return [...new Set(values.map(value => String(value || '')).filter(Boolean))]
}
