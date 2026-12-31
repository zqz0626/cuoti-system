<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import { askAiRun } from '../lib/ai-run'
import { gradeGroup } from '../lib/core/bank.js'
import { filterStudents } from '../lib/dashboard'
import { readPageSize, writePageSize } from '../lib/cuoti-page-size'
import { askConfirm } from '../lib/confirm'
import {
  DEFAULT_CAUSES,
  DEFAULT_GRADES,
  RECORD_PAGE_SIZES,
  analyzeStudent,
  buildEditedProfileResult,
  confidenceLabel,
  deleteStudentProfileAnalysis,
  evidenceLines,
  filterProfileHistory,
  formatSavedTime,
  listStudentProfileAnalyses,
  profileDefaultTitle,
  profileEditFormFromRecord,
  profileHistoryCountText,
  profileRecordId,
  profileSortNote,
  runStudentProfileAi,
  saveStudentProfileAnalysis,
  textLines,
} from '../lib/student-profiles'
import type {
  StudentProfileEditForm,
  StudentProfileHistoryBox,
  StudentProfileRecord,
  StudentProfileResult,
} from '../lib/student-profiles'
import BankCardDetailModal from '../components/BankCardDetailModal.vue'
import type { BankCard, DashboardData, StudentSummary } from '../types'

interface TaxonomyData {
  grades: string[]
  causes: string[]
  difficulty: string[]
  aiEnabled?: boolean
}

interface ProfileViewerState {
  name: string
  recordId: string
  record: StudentProfileRecord
  editing: boolean
  saving: boolean
  error: string
}

const data = ref<DashboardData | null>(null)
const taxonomy = ref<TaxonomyData | null>(null)
const loading = ref(true)
const error = ref('')
const query = ref('')
const grade = ref('all')
const groupFilter = ref('all')
const selectedName = ref('')
const tab = ref<'records' | 'profile' | 'ai'>('records')

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await apiGet<DashboardData>('/api/dashboard')
  } catch (cause) {
    error.value = (cause as Error).message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function refresh() {
  try {
    data.value = await apiGet<DashboardData>('/api/dashboard')
  } catch {
    /* 静默刷新失败时保留旧数据 */
  }
}

async function loadTaxonomy() {
  try {
    const result = await apiGet<TaxonomyData>('/api/taxonomy')
    taxonomy.value = {
      grades: Array.isArray(result?.grades) ? result.grades.map(String).filter(Boolean) : [],
      causes: Array.isArray(result?.causes) ? result.causes.map(String).filter(Boolean) : [],
      difficulty: Array.isArray(result?.difficulty) ? result.difficulty.map(String).filter(Boolean) : [],
      aiEnabled: result?.aiEnabled,
    }
  } catch {
    taxonomy.value = null
  }
}

onMounted(() => {
  void load()
  void loadTaxonomy()
})

const allStudents = computed(() => data.value?.students || [])
const grades = computed(() => {
  const set = new Set<string>()
  for (const student of allStudents.value) set.add(gradeGroup(student.grade))
  return [...set]
})
const gradeOptions = computed(() => {
  const base = taxonomy.value?.grades?.length ? [...taxonomy.value.grades] : [...DEFAULT_GRADES]
  const extra = allStudents.value.map(student => student.grade).filter(item => item && !base.includes(item))
  return [...base, ...new Set(extra)]
})
const causes = computed(() => taxonomy.value?.causes?.length ? taxonomy.value.causes : DEFAULT_CAUSES)

const groupOptions = computed(() => {
  const map = new Map<string, number>()
  let ungrouped = 0
  for (const student of allStudents.value) {
    const group = String(student.group || '').trim()
    if (!group) {
      ungrouped += 1
      continue
    }
    map.set(group, (map.get(group) || 0) + 1)
  }
  const named = [...map.entries()]
    .sort((left, right) => left[0].localeCompare(right[0], 'zh-CN'))
    .map(([group, count]) => ({ id: group, label: group, count }))
  return [
    { id: 'all', label: '全部分组', count: allStudents.value.length },
    ...named,
    ...(ungrouped ? [{ id: '__none__', label: '未分组', count: ungrouped }] : []),
  ]
})
const hasNamedGroups = computed(() => groupOptions.value.some(item => item.id !== 'all' && item.id !== '__none__'))
watch(groupOptions, options => {
  if (groupFilter.value !== 'all' && !options.some(item => item.id === groupFilter.value)) groupFilter.value = 'all'
})

const filtered = computed(() => {
  let list = filterStudents(allStudents.value, query.value, grade.value)
  if (groupFilter.value === '__none__') list = list.filter(student => !String(student.group || '').trim())
  else if (groupFilter.value !== 'all') list = list.filter(student => String(student.group || '').trim() === groupFilter.value)
  return list.slice().sort((left, right) => (
    String(right.lastDate || '').localeCompare(String(left.lastDate || ''))
    || left.name.localeCompare(right.name, 'zh-CN')
  ))
})
// ------------------------------------------------------------------ 学生列表分页（旧版 student 槽位：6/12/24/48）
const STUDENT_PAGE_SIZES = [6, 12, 24, 48]
const studentPage = ref(1)
const studentPageSize = ref(readPageSize('student', STUDENT_PAGE_SIZES, 6))
const studentPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / studentPageSize.value)))
const studentPageSafe = computed(() => Math.min(Math.max(1, studentPage.value), studentPages.value))
const studentPageList = computed(() => filtered.value.slice(
  (studentPageSafe.value - 1) * studentPageSize.value,
  studentPageSafe.value * studentPageSize.value,
))
watch([query, grade, groupFilter], () => { studentPage.value = 1 })
watch(studentPages, pages => { if (studentPage.value > pages) studentPage.value = pages })

function onStudentPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (!STUDENT_PAGE_SIZES.includes(value)) return
  studentPageSize.value = value
  studentPage.value = 1
  writePageSize('student', value)
}

// 与旧版一致：选中学生不在当前页时自动选当前页第一位（翻页/筛选后详情跟着可见列表走）
const selected = computed<StudentSummary | null>(() => {
  const list = studentPageList.value
  return list.find(student => student.name === selectedName.value) || list[0] || null
})
watch(studentPageList, list => {
  if (!list.some(student => student.name === selectedName.value)) selectedName.value = list[0]?.name || ''
})

function select(student: StudentSummary) {
  selectedName.value = student.name
}

function nameTone(name: string): number {
  let hash = 0
  for (const char of String(name || '')) hash = (hash * 31 + (char.codePointAt(0) || 0)) % 997
  return (hash % 4) + 1
}

// ------------------------------------------------------------------ 错题记录分页

const recordPage = ref(1)
const recordPageSize = ref(readPageSize('records', RECORD_PAGE_SIZES, 5))
const recordCards = computed(() => selected.value?.cards || [])
const recordPages = computed(() => Math.max(1, Math.ceil(recordCards.value.length / recordPageSize.value)))
const recordPageSafe = computed(() => Math.min(Math.max(1, recordPage.value), recordPages.value))
const recordPageList = computed(() => recordCards.value.slice(
  (recordPageSafe.value - 1) * recordPageSize.value,
  recordPageSafe.value * recordPageSize.value,
))

watch(() => selected.value?.name, () => { recordPage.value = 1 })

function onRecordPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (!RECORD_PAGE_SIZES.includes(value)) return
  recordPageSize.value = value
  recordPage.value = 1
  writePageSize('records', value)
}

function cardPathOf(card: BankCard): string {
  return String(card.relPath || card.id || '')
}

function difficultyKind(value: string | undefined): string {
  if (value === '易') return 'easy'
  if (value === '难') return 'hard'
  if (value === '中') return 'medium'
  return ''
}

// ------------------------------------------------------------------ 自动规则画像

const analysis = computed(() => (selected.value ? analyzeStudent(selected.value) : null))

// ------------------------------------------------------------------ 题卡详情

const cardPath = ref('')
const cardNavSource = computed<BankCard[]>(() => {
  const student = selected.value
  if (!student) return []
  const wrong: BankCard[] = (student.cards || []).map(card => ({
    ...card,
    type: 'wrong',
    kind: 'wrong',
    studentName: card.studentName || card.student || student.name,
  }))
  const similar: BankCard[] = (student.similar || []).map(card => ({
    ...card,
    type: 'similar',
    kind: 'similar',
  }))
  return [...wrong, ...similar]
})
const cardWrongSource = computed<BankCard[]>(() => {
  const student = selected.value
  return student ? (student.cards || []).map(card => ({ ...card, studentName: card.studentName || card.student || student.name })) : []
})

function openCard(path: string | undefined) {
  const value = String(path || '')
  if (value) cardPath.value = value
}

// ------------------------------------------------------------------ 新增学生

const newStudentOpen = ref(false)
const newStudentName = ref('')
const newStudentGrade = ref('七上')
const newStudentClass = ref('')
const newStudentGroup = ref('')
const newStudentSaving = ref(false)
const newStudentError = ref('')
const newStudentNameInput = ref<HTMLInputElement | null>(null)

function openNewStudent() {
  newStudentError.value = ''
  if (!gradeOptions.value.includes(newStudentGrade.value)) newStudentGrade.value = gradeOptions.value[0] || '七上'
  newStudentOpen.value = true
  void nextTick(() => { newStudentNameInput.value?.focus() })
}

function closeNewStudent() {
  if (newStudentSaving.value) return
  newStudentOpen.value = false
  newStudentError.value = ''
}

async function createStudent() {
  if (newStudentSaving.value) return
  const name = newStudentName.value.trim()
  if (!name) {
    newStudentError.value = '先填学生姓名'
    newStudentNameInput.value?.focus()
    return
  }
  newStudentSaving.value = true
  newStudentError.value = ''
  try {
    const created = await apiSend<{ name?: string }>('POST', '/api/students', {
      name,
      grade: newStudentGrade.value,
      className: newStudentClass.value,
      group: newStudentGroup.value,
    })
    const createdName = String(created?.name || name)
    newStudentOpen.value = false
    newStudentName.value = ''
    newStudentClass.value = ''
    newStudentGroup.value = ''
    query.value = ''
    grade.value = 'all'
    groupFilter.value = 'all'
    tab.value = 'records'
    await load()
    const index = filtered.value.findIndex(student => student.name === createdName)
    if (index >= 0) studentPage.value = Math.floor(index / studentPageSize.value) + 1
    selectedName.value = createdName
  } catch (cause) {
    newStudentError.value = (cause as Error).message || '创建失败'
  } finally {
    newStudentSaving.value = false
  }
}

// ------------------------------------------------------------------ 修改当前年级

const gradeEditor = reactive({ open: false, name: '', grade: '', saving: false, error: '' })

function openGradeEditor(student: StudentSummary) {
  gradeEditor.open = true
  gradeEditor.name = student.name
  gradeEditor.grade = student.grade || ''
  gradeEditor.saving = false
  gradeEditor.error = ''
}

function closeGradeEditor() {
  if (gradeEditor.saving) return
  gradeEditor.open = false
  gradeEditor.error = ''
}

async function saveGrade() {
  if (gradeEditor.saving) return
  const gradeValue = gradeEditor.grade.trim()
  if (!gradeValue) {
    gradeEditor.error = '请选择当前年级'
    return
  }
  gradeEditor.saving = true
  gradeEditor.error = ''
  try {
    const name = gradeEditor.name
    await apiSend<{ name?: string; grade?: string }>('PATCH', '/api/student', { name, grade: gradeValue })
    gradeEditor.open = false
    await load()
    selectedName.value = name
  } catch (cause) {
    gradeEditor.error = (cause as Error).message || '保存失败'
  } finally {
    gradeEditor.saving = false
  }
}

// ------------------------------------------------------------------ 画像历史

const histories = reactive<Record<string, StudentProfileHistoryBox>>({})
const selectedProfiles = reactive<Record<string, string>>({})
const aiResults = reactive<Record<string, StudentProfileResult | null>>({})
const saveErrors = reactive<Record<string, string>>({})
const deletePending = ref('')

const profileSearch = ref('')
const profileSort = reactive<{
  time: '' | 'asc' | 'desc'
  confidence: '' | 'asc' | 'desc'
  order: Array<'time' | 'confidence'>
}>({ time: 'desc', confidence: '', order: ['time'] })

function historyBox(name: string): StudentProfileHistoryBox {
  if (!histories[name]) histories[name] = { loading: false, loaded: false, error: '', items: [] }
  return histories[name]
}

async function ensureHistory(name: string, force = false) {
  if (!name) return
  const box = historyBox(name)
  if (!force && (box.loading || box.loaded)) return
  const previousItems = Array.isArray(box.items) ? box.items.slice() : []
  box.loading = true
  box.error = ''
  try {
    let items = await listStudentProfileAnalyses(name)
    if (!Array.isArray(items)) items = []
    items = items.slice()
    const selectedId = String(selectedProfiles[name] || '')
    if (selectedId && selectedId !== '__unsaved__' && !items.some(item => profileRecordId(item) === selectedId)) {
      const latestItems = Array.isArray(histories[name]?.items) ? histories[name].items : []
      const local = previousItems.find(item => profileRecordId(item) === selectedId)
        || latestItems.find(item => profileRecordId(item) === selectedId)
      if (local) items = [local, ...items]
    }
    items.sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    histories[name] = { loading: false, loaded: true, error: '', items }
  } catch (cause) {
    histories[name] = {
      loading: false,
      loaded: true,
      error: (cause as Error).message || String(cause),
      items: previousItems,
    }
  }
}

const currentBox = computed(() => (selected.value ? histories[selected.value.name] : undefined))
const historyItems = computed(() => currentBox.value?.items || [])
const historyLoading = computed(() => {
  const box = currentBox.value
  return Boolean(box?.loading) || (!box?.loading && !box?.loaded && !box?.error)
})
const visibleHistory = computed(() => filterProfileHistory(historyItems.value, profileSearch.value, profileSort))
const historyCount = computed(() => profileHistoryCountText(historyItems.value, visibleHistory.value, profileSearch.value))
const sortNote = computed(() => profileSortNote(profileSort))
const selectedProfileId = computed(() => {
  const name = selected.value?.name || ''
  if (!name) return ''
  const id = String(selectedProfiles[name] || '')
  if (id === '__unsaved__') return ''
  if (id && historyItems.value.some(item => profileRecordId(item) === id)) return id
  return historyItems.value[0] ? profileRecordId(historyItems.value[0]) : ''
})

watch(
  [() => selected.value?.name || '', tab],
  ([name, currentTab]) => {
    if (name && currentTab === 'ai') void ensureHistory(name)
  },
)

function onSortChange(kind: 'time' | 'confidence', event: Event) {
  const raw = (event.target as HTMLSelectElement).value
  const next: '' | 'asc' | 'desc' = raw === 'asc' || raw === 'desc' ? raw : ''
  profileSort[kind] = next
  if (next) {
    if (!profileSort.order.includes(kind)) profileSort.order.push(kind)
  } else {
    profileSort.order = profileSort.order.filter(key => key !== kind)
  }
}

function historyMeta(item: StudentProfileRecord): string {
  const result = item.result || {}
  const confidence = result.confidence || item.confidence || ''
  const snapshot = item.snapshot || {}
  const meta = [
    confidence ? `置信度 ${confidenceLabel(confidence)}` : '',
    snapshot.count ? `${snapshot.count} 道错题` : '',
    item.model ? item.model : '',
  ].filter(Boolean).join(' · ')
  return meta || 'AI 画像分析'
}

async function removeProfile(name: string, id: string, timeText: string) {
  if (!name || !id || deletePending.value) return
  const confirmed = await askConfirm({
    message: `确定删除 ${timeText || '这份'} 的画像分析吗？删除后无法恢复。`,
    danger: true,
    confirmLabel: '删除画像',
  })
  if (!confirmed) return
  const box = historyBox(name)
  const before = box.items.slice()
  const selectedBefore = String(selectedProfiles[name] || '')
  const displayedId = selectedBefore === '__unsaved__' ? '' : (selectedBefore || profileRecordId(before[0]))
  deletePending.value = id
  try {
    await deleteStudentProfileAnalysis(id)
    const items = before.filter(item => profileRecordId(item) !== id)
    histories[name] = { loading: false, loaded: true, error: '', items }
    if (displayedId === id) {
      const next = items[0] || null
      selectedProfiles[name] = next ? profileRecordId(next) : ''
      aiResults[name] = next?.result || null
    }
    delete saveErrors[name]
    if (viewer.value && viewer.value.recordId === id) viewer.value = null
  } catch (cause) {
    histories[name] = { ...box, loading: false, error: (cause as Error).message || String(cause), items: before }
  } finally {
    deletePending.value = ''
  }
}

// ------------------------------------------------------------------ 画像查看 / 编辑

const viewer = ref<ProfileViewerState | null>(null)
const editForm = reactive<StudentProfileEditForm>({
  title: '',
  summary: '',
  confidence: 'medium',
  evidence: '',
  strengths: '',
  weaknesses: '',
  priority: '',
  nextActions: '',
  unclear: '',
})

function openViewer(name: string, recordId: string, recordOverride?: StudentProfileRecord, viewerError = '') {
  if (!name) return
  const record = recordOverride || historyBox(name).items.find(item => profileRecordId(item) === recordId)
  if (!record) return
  viewer.value = {
    name,
    recordId: recordId || profileRecordId(record),
    record,
    editing: false,
    saving: false,
    error: viewerError,
  }
  Object.assign(editForm, profileEditFormFromRecord(name, record))
}

function closeViewer() {
  if (viewer.value?.saving) return
  viewer.value = null
}

function startViewerEdit() {
  const current = viewer.value
  if (!current) return
  Object.assign(editForm, profileEditFormFromRecord(current.name, current.record))
  current.error = ''
  current.editing = true
}

function cancelViewerEdit() {
  const current = viewer.value
  if (!current) return
  current.editing = false
  current.error = ''
}

async function saveViewer() {
  const current = viewer.value
  if (!current || current.saving) return
  const submittedTitle = editForm.title.trim().slice(0, 120).trim()
  if (!submittedTitle) {
    current.error = '分析名称不能为空'
    return
  }
  const record = current.record
  const baseResult = record.result || {}
  const currentTitle = String(record.title || profileDefaultTitle(current.name, baseResult.confidence, record.createdAt) || '').trim()
  const titleChanged = submittedTitle !== currentTitle
  const nextResult = buildEditedProfileResult(baseResult, editForm)
  const payload: Record<string, unknown> = {
    student: current.name,
    grade: record.grade || '',
    model: record.model || '',
    snapshot: record.snapshot || {},
    result: nextResult,
    ...(titleChanged ? { title: submittedTitle } : {}),
  }
  if (current.recordId) payload.id = current.recordId
  current.saving = true
  current.error = ''
  try {
    const saved = current.recordId
      ? await apiSend<StudentProfileRecord>('PATCH', '/api/students/profile-analyses', payload)
      : await apiSend<StudentProfileRecord>('POST', '/api/students/profile-analyses', payload)
    const savedId = profileRecordId(saved)
    const name = current.name
    const box = historyBox(name)
    const items = [saved, ...(box.items || []).filter(item => profileRecordId(item) !== savedId)]
      .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
    histories[name] = { loading: box.loading, loaded: box.loaded, error: '', items }
    selectedProfiles[name] = savedId
    aiResults[name] = saved.result || null
    delete saveErrors[name]
    current.record = saved
    current.recordId = savedId
    current.editing = false
    current.saving = false
    current.error = ''
    if (!box.loaded && !box.loading) void ensureHistory(name, true)
  } catch (cause) {
    current.saving = false
    current.error = (cause as Error).message || '保存失败'
  }
}

const viewerResult = computed<StudentProfileResult>(() => viewer.value?.record?.result || {})
const viewerEvidence = computed(() => evidenceLines(viewerResult.value.evidence))
const viewerStrengths = computed(() => textLines(viewerResult.value.strengths))
const viewerWeaknesses = computed(() => textLines(viewerResult.value.weaknesses))
const viewerPriority = computed(() => textLines(viewerResult.value.priority))
const viewerNextActions = computed(() => textLines(viewerResult.value.next_actions))
const viewerUnclear = computed(() => textLines(viewerResult.value.unclear))
const viewerHasContent = computed(() => Boolean(viewerResult.value.summary)
  || viewerEvidence.value.length > 0
  || viewerStrengths.value.length > 0
  || viewerWeaknesses.value.length > 0
  || viewerPriority.value.length > 0
  || viewerNextActions.value.length > 0
  || viewerUnclear.value.length > 0)
const viewerTime = computed(() => {
  const current = viewer.value
  if (!current) return ''
  return formatSavedTime(current.record.createdAt) || (current.recordId ? '时间未知' : '尚未保存')
})

// ------------------------------------------------------------------ AI 画像分析

const aiRunning = ref('')
const aiError = ref('')
const aiErrorStudent = ref('')

const unsavedResult = computed<StudentProfileResult | null>(() => {
  const name = selected.value?.name || ''
  if (!name || selectedProfiles[name] !== '__unsaved__') return null
  return aiResults[name] || null
})
const unsavedVisible = computed(() => Boolean(unsavedResult.value))
const unsavedTitle = computed(() => (
  unsavedResult.value ? profileDefaultTitle(selected.value?.name || '', unsavedResult.value.confidence) : ''
))

function openUnsavedPreview() {
  const name = selected.value?.name || ''
  if (!name) return
  const student = selected.value
  const items = historyBox(name).items || []
  const selectedId = String(selectedProfiles[name] || '')
  const selectedRecord = selectedId && selectedId !== '__unsaved__'
    ? items.find(item => profileRecordId(item) === selectedId)
    : null
  if (selectedRecord) {
    openViewer(name, profileRecordId(selectedRecord))
    return
  }
  const result = aiResults[name]
  if (!result) return
  const now = new Date().toISOString()
  const fallback: StudentProfileRecord = {
    _id: '',
    student: name,
    grade: student?.grade || '',
    title: profileDefaultTitle(name, result.confidence, now),
    summary: String(result.summary || ''),
    confidence: String(result.confidence || ''),
    model: '',
    snapshot: {
      count: Number(student?.count) || 0,
      unanalyzed: Number(student?.unanalyzed) || 0,
      reviewTotal: Number(student?.reviewTotal) || 0,
    },
    result,
    createdAt: now,
    updatedAt: now,
  }
  openViewer(name, '', fallback, saveErrors[name] || '')
}

function selectHistory(item: StudentProfileRecord) {
  const name = selected.value?.name || ''
  const id = profileRecordId(item)
  if (!name || !id) return
  selectedProfiles[name] = id
  aiResults[name] = item.result || null
  delete saveErrors[name]
  openViewer(name, id, item)
}

async function runAi() {
  const student = selected.value
  if (!student || aiRunning.value) return
  const options = await askAiRun({
    scenario: 'student_profile',
    title: 'AI 分析学生画像',
    description: `根据 ${student.name} 的错题记录生成学习画像；结果会先显示，可编辑并保存到历史 AI 分析。`,
    confirmLabel: '开始分析',
  })
  if (!options) return
  const name = student.name
  aiRunning.value = name
  aiError.value = ''
  aiErrorStudent.value = ''
  try {
    const { result, model } = await runStudentProfileAi(student, options)
    aiResults[name] = result
    try {
      const record = await saveStudentProfileAnalysis(student, result, model)
      const id = profileRecordId(record)
      const box = historyBox(name)
      const items = [record, ...(box.items || []).filter(item => profileRecordId(item) !== id)]
        .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
      histories[name] = { loading: box.loading, loaded: box.loaded, error: '', items }
      selectedProfiles[name] = id
      delete saveErrors[name]
      if (!box.loaded && !box.loading) void ensureHistory(name, true)
      openViewer(name, id, record)
    } catch (saveCause) {
      const message = (saveCause as Error).message || String(saveCause)
      selectedProfiles[name] = '__unsaved__'
      saveErrors[name] = `本次画像分析已生成，但保存到历史失败：${message}`
      const now = new Date().toISOString()
      const fallback: StudentProfileRecord = {
        _id: '',
        student: name,
        grade: student.grade || '',
        title: profileDefaultTitle(name, result.confidence, now),
        summary: String(result.summary || ''),
        confidence: String(result.confidence || ''),
        model,
        snapshot: {
          count: Number(student.count) || 0,
          unanalyzed: Number(student.unanalyzed) || 0,
          reviewTotal: Number(student.reviewTotal) || 0,
        },
        result,
        createdAt: now,
        updatedAt: now,
      }
      openViewer(name, '', fallback, `本次画像分析已生成，但保存到历史失败：${message}`)
    }
  } catch (cause) {
    aiError.value = (cause as Error).message || 'AI 分析失败，请稍后重试'
    aiErrorStudent.value = name
  } finally {
    aiRunning.value = ''
  }
}

// ------------------------------------------------------------------ 模板辅助

function selectTab(next: 'records' | 'profile' | 'ai') {
  tab.value = next
}
</script>

<template>
  <div class="v2-view" data-testid="students-view">
    <div class="v2-toolbar">
      <input v-model="query" class="v2-input v2-search" type="search" placeholder="搜索学生、年级、分组，或错题的专题/错因/标签…">
      <select v-model="grade" class="v2-select" aria-label="年级筛选">
        <option value="all">全部年级</option>
        <option v-for="item in grades" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-if="hasNamedGroups" v-model="groupFilter" class="v2-select" aria-label="分组筛选">
        <option v-for="item in groupOptions" :key="item.id" :value="item.id">{{ item.label }}（{{ item.count }}）</option>
      </select>
      <span class="v2-count">共 {{ filtered.length }} 位学生</span>
      <button class="cuoti-btn cuoti-primary" type="button" data-testid="new-student-button" @click="openNewStudent">+ 新学生</button>
    </div>

    <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="!allStudents.length" class="cuoti-panel empty-first">
      <p>还没有学生数据。新增学生后，可以在本页查看错题记录与画像分析，也可以前往「录入错题」记录第一道错题。</p>
      <button class="cuoti-btn cuoti-primary" type="button" @click="openNewStudent">+ 新学生</button>
    </div>
    <template v-else>
      <div class="v2-students-layout">
        <div class="cuoti-panel v2-student-list-panel">
          <div class="cuoti-panel-head"><h3>学生列表</h3><span>点一位查看详情</span></div>
          <div v-if="!filtered.length" class="cuoti-empty-mini">没有符合条件的学生</div>
          <button
            v-for="student in studentPageList"
            :key="student.name"
            type="button"
            class="v2-student-card"
            :data-active="selected?.name === student.name ? 'true' : 'false'"
            @click="select(student)"
          >
            <span class="v2-student-name">{{ student.name }}</span>
            <span class="v2-student-meta">{{ student.grade || '未设置年级' }}<template v-if="student.group"> · {{ student.group }}</template></span>
            <span class="v2-student-counts">错题 {{ student.count }} · 待分析 {{ student.unanalyzed }} · 同类型题 {{ student.similarCount || 0 }}</span>
          </button>
          <div class="cuoti-pager-row">
            <label class="cuoti-page-size">每页
              <select :value="studentPageSize" aria-label="每页学生数量" @change="onStudentPageSizeChange">
                <option v-for="size in STUDENT_PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
              </select> 人
            </label>
            <div v-if="studentPages > 1" class="cuoti-pagination">
              <button class="cuoti-page-btn" type="button" :disabled="studentPageSafe <= 1" @click="studentPage = studentPageSafe - 1">← 上一页</button>
              <span class="cuoti-page-current">第 {{ studentPageSafe }} / {{ studentPages }} 页</span>
              <button class="cuoti-page-btn" type="button" :disabled="studentPageSafe >= studentPages" @click="studentPage = studentPageSafe + 1">下一页 →</button>
            </div>
          </div>
        </div>

        <div v-if="selected" class="cuoti-panel v2-student-detail" data-testid="student-detail">
          <div class="cuoti-panel-head">
            <h3>{{ selected.name }}</h3>
            <span>{{ selected.grade || '未设置' }}<template v-if="selected.group"> · {{ selected.group }}</template></span>
          </div>

          <div class="student-profile-head">
            <div class="cuoti-avatar cuoti-avatar-large" :data-tone="nameTone(selected.name)">{{ selected.name.slice(0, 1) }}</div>
            <div class="cuoti-profile-main">
              <h2>{{ selected.name }}</h2>
              <p>
                当前年级 {{ selected.grade || '未设置' }}{{ selected.group ? ` · ${selected.group}` : '' }}
                · 最近 {{ selected.lastDate ? selected.lastDate.slice(5) : '—' }}
              </p>
              <div class="student-head-actions">
                <button class="cuoti-btn v2-btn-sm" type="button" data-testid="edit-student-grade" @click="openGradeEditor(selected)">改当前年级</button>
                <RouterLink class="cuoti-btn v2-btn-sm" :to="{ path: '/intake', query: { kind: 'wrong', student: selected.name } }">录入错题</RouterLink>
              </div>
            </div>
            <div class="cuoti-profile-stats">
              <div><b>{{ selected.count }}</b><span>错题</span></div>
              <div><b>{{ selected.unanalyzed }}</b><span>待分析</span></div>
              <div><b>{{ Math.max(0, selected.count - selected.unanalyzed) }}</b><span>已解析</span></div>
              <div><b>{{ selected.reviewTotal || 0 }}</b><span>累计复习</span></div>
              <div><b>{{ selected.similarCount || 0 }}</b><span>同类型题</span></div>
            </div>
          </div>

          <div class="cuoti-profile-progress">
            <div class="cuoti-student-progress-head">
              <span>解析进度</span>
              <span>{{ Math.max(0, selected.count - selected.unanalyzed) }} / {{ selected.count }}</span>
            </div>
            <div class="cuoti-student-progress-track">
              <div
                class="cuoti-student-progress-fill"
                :style="{ width: `${selected.count ? Math.round(Math.max(0, selected.count - selected.unanalyzed) / selected.count * 100) : 100}%`, background: selected.unanalyzed ? 'var(--cuoti-amber)' : undefined }"
              />
            </div>
          </div>

          <div class="cuoti-profile-tags">
            <span v-for="topic in selected.topics || []" :key="topic.name" class="cuoti-tag">{{ topic.name }} {{ topic.count }}</span>
            <span v-if="selected.unanalyzed" class="cuoti-tag">待分析 {{ selected.unanalyzed }}</span>
          </div>

          <div class="cuoti-detail-tabs" role="tablist" aria-label="学生详情">
            <button type="button" role="tab" :aria-selected="tab === 'records' ? 'true' : 'false'" :data-active="tab === 'records' ? 'true' : 'false'" @click="selectTab('records')">错题记录</button>
            <button type="button" role="tab" :aria-selected="tab === 'profile' ? 'true' : 'false'" :data-active="tab === 'profile' ? 'true' : 'false'" @click="selectTab('profile')">画像分析</button>
            <button type="button" role="tab" :aria-selected="tab === 'ai' ? 'true' : 'false'" :data-active="tab === 'ai' ? 'true' : 'false'" @click="selectTab('ai')">AI 分析</button>
          </div>

          <!-- 错题记录 -->
          <div v-if="tab === 'records'" class="student-tab-body">
            <div class="cuoti-record-head">
              <h3>错题记录</h3>
              <span>
                共 {{ selected.count }} 道
                <template v-if="recordCards.length < selected.count">（显示最近 {{ recordCards.length }} 条）</template>
              </span>
            </div>
            <div v-if="!recordCards.length" class="cuoti-empty-mini">
              这位学生还没有错题，<RouterLink :to="{ path: '/intake', query: { kind: 'wrong', student: selected.name } }">去录入错题</RouterLink>。
            </div>
            <template v-else>
              <div class="cuoti-table-wrap">
                <table class="cuoti-table">
                  <thead>
                    <tr><th>日期</th><th>专题</th><th>知识点</th><th>错因</th><th>难度</th><th>状态</th><th>复习</th><th>操作</th></tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="card in recordPageList"
                      :key="cardPathOf(card) || `${card.date}-${card.topic}-${card.point}`"
                      data-card
                      @click="openCard(cardPathOf(card))"
                    >
                      <td>{{ card.date }}</td>
                      <td>{{ card.topic }}</td>
                      <td>{{ card.point || '—' }}</td>
                      <td>{{ card.cause }}</td>
                      <td><span class="cuoti-pill" :data-kind="difficultyKind(card.difficulty)">{{ card.difficulty }}</span></td>
                      <td>{{ card.status === '已分析' ? '已分析' : '待分析' }}</td>
                      <td>{{ card.reviewCount || 0 }} 次</td>
                      <td><button class="cuoti-btn v2-btn-sm" type="button" @click.stop="openCard(cardPathOf(card))">查看</button></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="cuoti-record-pager">
                <div class="cuoti-pager-row">
                  <label class="cuoti-page-size">每页
                    <select :value="recordPageSize" aria-label="每页错题数量" @change="onRecordPageSizeChange">
                      <option v-for="size in RECORD_PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
                    </select> 道
                  </label>
                  <div v-if="recordPages > 1" class="cuoti-pagination">
                    <button class="cuoti-page-btn" type="button" :disabled="recordPageSafe <= 1" @click="recordPage = recordPageSafe - 1">← 上一页</button>
                    <span class="cuoti-page-current">第 {{ recordPageSafe }} / {{ recordPages }} 页</span>
                    <button class="cuoti-page-btn" type="button" :disabled="recordPageSafe >= recordPages" @click="recordPage = recordPageSafe + 1">下一页 →</button>
                  </div>
                </div>
              </div>
              <p v-if="recordCards.length >= 60" class="v2-hint">每位学生最多显示最近 60 条错题摘要。</p>
            </template>

            <div v-if="(selected.similar || []).length" class="student-similar">
              <div class="cuoti-similar-head">
                <h3>同类型题（{{ (selected.similar || []).length }}）</h3>
                <span>与这位学生错题关联的同类型题</span>
              </div>
              <div class="student-similar-list">
                <button
                  v-for="item in selected.similar || []"
                  :key="cardPathOf(item) || `${item.date}-${item.topic}`"
                  type="button"
                  class="cuoti-student-record"
                  @click="openCard(cardPathOf(item))"
                >
                  <span class="cuoti-record-date">{{ String(item.date || '').slice(5) }}</span>
                  <span class="cuoti-record-main"><b>{{ item.topic || '未分类' }}</b><small>{{ item.point || item.question || '同类型题' }}</small></span>
                  <span class="cuoti-record-cause">{{ item.difficulty || '' }}</span>
                  <span class="cuoti-record-review">复习 {{ item.reviewCount || 0 }}</span>
                </button>
              </div>
            </div>
          </div>

          <!-- 自动规则画像 -->
          <div v-else-if="tab === 'profile'" class="cuoti-profile-analysis">
            <div v-if="!analysis || !analysis.cardCount" class="cuoti-analysis-empty">
              <b>还没有错题记录</b>
              <span>录入并分析错题后，这里会汇总错因、专题、难度和复习覆盖情况。</span>
            </div>
            <template v-else>
              <div class="cuoti-analysis-hero">
                <div><span>STUDENT PROFILE</span><h3>{{ selected.name }} 的画像</h3><p>{{ analysis.headline }}</p></div>
                <div class="cuoti-analysis-hero-score"><b>{{ analysis.reviewedPct }}%</b><span>复习覆盖</span></div>
              </div>
              <div class="cuoti-analysis-kpis">
                <div><b>{{ analysis.cardCount }}</b><span>错题</span></div>
                <div><b>{{ selected.reviewTotal || 0 }}</b><span>累计复习</span></div>
                <div><b>{{ analysis.reviewedPct }}%</b><span>已复习覆盖</span></div>
                <div><b>{{ analysis.pending }}</b><span>待分析</span></div>
              </div>
              <div class="cuoti-analysis-grid">
                <section class="cuoti-analysis-card">
                  <div class="cuoti-analysis-card-head"><h3>错因结构</h3><span>{{ analysis.causeKinds }} 类</span></div>
                  <div v-for="bar in analysis.causes" :key="bar.label" class="cuoti-analysis-bar">
                    <span class="cuoti-analysis-bar-label" :title="bar.label">{{ bar.label }}</span>
                    <span class="cuoti-analysis-bar-count">{{ bar.count }}</span>
                    <span class="cuoti-analysis-bar-track"><span :style="{ width: `${bar.width}%` }" /></span>
                    <span class="cuoti-analysis-bar-pct">{{ bar.pct }}%</span>
                  </div>
                  <div v-if="!analysis.causes.length" class="cuoti-empty-mini">暂无数据</div>
                </section>
                <section class="cuoti-analysis-card">
                  <div class="cuoti-analysis-card-head"><h3>专题结构</h3><span>{{ analysis.topicKinds }} 个</span></div>
                  <div v-for="bar in analysis.topics" :key="bar.label" class="cuoti-analysis-bar">
                    <span class="cuoti-analysis-bar-label" :title="bar.label">{{ bar.label }}</span>
                    <span class="cuoti-analysis-bar-count">{{ bar.count }}</span>
                    <span class="cuoti-analysis-bar-track"><span :style="{ width: `${bar.width}%` }" /></span>
                    <span class="cuoti-analysis-bar-pct">{{ bar.pct }}%</span>
                  </div>
                  <div v-if="!analysis.topics.length" class="cuoti-empty-mini">暂无数据</div>
                </section>
              </div>
              <div class="cuoti-analysis-grid">
                <section class="cuoti-analysis-card">
                  <div class="cuoti-analysis-card-head"><h3>难度分布</h3><span>{{ analysis.cardCount }} 道</span></div>
                  <div v-for="bar in analysis.difficulties" :key="bar.label" class="cuoti-analysis-bar">
                    <span class="cuoti-analysis-bar-label" :title="bar.label">{{ bar.label }}</span>
                    <span class="cuoti-analysis-bar-count">{{ bar.count }}</span>
                    <span class="cuoti-analysis-bar-track"><span :style="{ width: `${bar.width}%` }" /></span>
                    <span class="cuoti-analysis-bar-pct">{{ bar.pct }}%</span>
                  </div>
                  <div v-if="!analysis.difficulties.length" class="cuoti-empty-mini">暂无数据</div>
                </section>
                <section class="cuoti-analysis-card">
                  <div class="cuoti-analysis-card-head"><h3>复习状态</h3><span>{{ analysis.reviewed }} / {{ analysis.cardCount }}</span></div>
                  <div class="cuoti-analysis-progress"><div :style="{ width: `${analysis.reviewedPct}%` }" /></div>
                  <div class="cuoti-analysis-progress-note">
                    {{ analysis.reviewedPct }}% 的错题至少复习过一次{{ selected.reviewTotal ? `，累计复习 ${selected.reviewTotal} 次` : '' }}。
                  </div>
                  <div class="cuoti-analysis-tags">
                    <span v-for="bar in analysis.causes.slice(0, 3)" :key="bar.label">{{ bar.label }} {{ bar.count }}</span>
                  </div>
                </section>
              </div>
              <section class="cuoti-analysis-card cuoti-analysis-trend">
                <div class="cuoti-analysis-card-head"><h3>最近 8 周错题量</h3><span>按周</span></div>
                <div class="cuoti-analysis-trend-bars">
                  <div v-for="week in analysis.weeks" :key="week.label" class="cuoti-analysis-trend-item">
                    <span class="cuoti-analysis-trend-value">{{ week.count || '' }}</span>
                    <span class="cuoti-analysis-trend-bar"><i :style="{ height: week.height }" /></span>
                    <small>{{ week.label }}</small>
                  </div>
                </div>
              </section>
              <section class="cuoti-analysis-card cuoti-analysis-suggestions">
                <div class="cuoti-analysis-card-head"><h3>画像建议</h3><span>自动规则</span></div>
                <ul><li v-for="(item, index) in analysis.suggestions" :key="index">{{ item }}</li></ul>
              </section>
            </template>
          </div>

          <!-- AI 分析 -->
          <div v-else class="cuoti-profile-analysis cuoti-ai-analysis">
            <div v-if="unsavedVisible" class="cuoti-ai-unsaved-row">
              <div><b>{{ unsavedTitle }}</b><span>本次分析尚未保存</span></div>
              <button class="cuoti-btn cuoti-ai-summary-view" type="button" @click="openUnsavedPreview">查看</button>
            </div>
            <section class="cuoti-profile-history">
              <div class="cuoti-profile-history-head">
                <div><b>历史 AI 分析</b><span>{{ historyCount }}</span></div>
                <button
                  class="cuoti-btn cuoti-primary cuoti-ai-profile-btn"
                  type="button"
                  data-testid="student-ai-run"
                  :disabled="Boolean(aiRunning)"
                  @click="runAi"
                >{{ aiRunning === selected.name ? 'AI 分析中…' : 'AI 分析' }}</button>
              </div>
              <div v-if="aiError && aiErrorStudent === selected.name" class="cuoti-error cuoti-profile-history-error">
                AI 分析失败：{{ aiError }} <RouterLink to="/settings?tab=ai">去 AI 设置</RouterLink>
              </div>
              <div v-if="saveErrors[selected.name] && !unsavedVisible" class="cuoti-error cuoti-profile-history-error">{{ saveErrors[selected.name] }}</div>
              <div v-if="historyItems.length" class="cuoti-profile-history-tools">
                <input v-model="profileSearch" type="search" placeholder="搜索名称、摘要或内容" aria-label="搜索历史 AI 分析">
                <select :value="profileSort.time" aria-label="按时间排序" @change="onSortChange('time', $event)">
                  <option value="">时间：不排序</option>
                  <option value="desc">时间：新→旧</option>
                  <option value="asc">时间：旧→新</option>
                </select>
                <select :value="profileSort.confidence" aria-label="按置信度排序" @change="onSortChange('confidence', $event)">
                  <option value="">置信度：不排序</option>
                  <option value="desc">置信度：高→低</option>
                  <option value="asc">置信度：低→高</option>
                </select>
              </div>
              <div class="cuoti-profile-sort-note">{{ sortNote }}</div>
              <div v-if="currentBox?.error" class="cuoti-error cuoti-profile-history-error">
                读取历史分析失败：{{ currentBox.error }}
                <button class="cuoti-btn" type="button" @click="ensureHistory(selected.name, true)">重试</button>
              </div>
              <div v-if="aiRunning === selected.name" class="cuoti-profile-history-empty">AI 正在分析这位学生，结果生成后会自动保存到历史并打开查看。</div>
              <div v-if="!visibleHistory.length && !(aiRunning === selected.name && !historyItems.length)">
                <div v-if="historyItems.length && profileSearch.trim()" class="cuoti-profile-history-empty">没有匹配“{{ profileSearch.trim() }}”的 AI 分析，换个关键词试试。</div>
                <div v-else-if="!historyItems.length && historyLoading" class="cuoti-profile-history-empty">正在读取历史分析…</div>
                <div v-else-if="!historyItems.length && !currentBox?.error && !saveErrors[selected.name]" class="cuoti-profile-history-empty">还没有保存的 AI 分析。点上方“AI 分析”，结果会自动保存到这里。</div>
              </div>
              <div v-else class="cuoti-profile-history-list">
                <div
                  v-for="item in visibleHistory"
                  :key="profileRecordId(item)"
                  class="cuoti-profile-history-row"
                  :data-active="profileRecordId(item) === selectedProfileId ? 'true' : 'false'"
                >
                  <button
                    type="button"
                    class="cuoti-profile-history-select"
                    :aria-pressed="profileRecordId(item) === selectedProfileId ? 'true' : 'false'"
                    @click="selectHistory(item)"
                  >
                    <span class="cuoti-profile-history-time">{{ formatSavedTime(item.createdAt) || '时间未知' }}</span>
                    <span class="cuoti-profile-history-title">{{ item.title || profileDefaultTitle(selected.name, item.result?.confidence || item.confidence, item.createdAt) || item.summary || 'AI 画像分析' }}</span>
                    <span class="cuoti-profile-history-meta">{{ historyMeta(item) }}</span>
                  </button>
                  <button
                    type="button"
                    class="cuoti-profile-history-delete"
                    :disabled="deletePending === profileRecordId(item)"
                    @click="removeProfile(selected.name, profileRecordId(item), formatSavedTime(item.createdAt))"
                  >{{ deletePending === profileRecordId(item) ? '删除中…' : '删除' }}</button>
                </div>
              </div>
            </section>
          </div>
        </div>
        <div v-else class="cuoti-panel cuoti-empty-mini">当前筛选没有学生，换个筛选条件试试。</div>
      </div>
    </template>

    <!-- 新增学生 -->
    <div v-if="newStudentOpen" class="cuoti-backdrop" @click.self="closeNewStudent">
      <div class="cuoti-modal cuoti-student-create-modal" role="dialog" aria-modal="true" aria-label="新增学生">
        <form @submit.prevent="createStudent">
          <div class="cuoti-student-create-head">
            <div>
              <div class="cuoti-modal-kicker">NEW STUDENT</div>
              <div class="cuoti-modal-title">新增学生</div>
              <div class="cuoti-modal-sub">创建后会自动选中并显示这个学生。</div>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeNewStudent">×</button>
          </div>
          <div class="cuoti-student-create-grid">
            <label class="cuoti-student-create-field cuoti-student-create-full">
              <span>姓名 <em>必填</em></span>
              <input ref="newStudentNameInput" v-model="newStudentName" placeholder="例如 王小明" autocomplete="off">
            </label>
            <label class="cuoti-student-create-field">
              <span>当前年级 <em>必填</em></span>
              <select v-model="newStudentGrade">
                <option v-for="item in gradeOptions" :key="item" :value="item">{{ item }}</option>
              </select>
            </label>
            <label class="cuoti-student-create-field">
              <span>班级 <small>选填</small></span>
              <input v-model="newStudentClass" placeholder="例如 2 班" autocomplete="off">
            </label>
            <label class="cuoti-student-create-field cuoti-student-create-full">
              <span>分组 <small>选填</small></span>
              <input v-model="newStudentGroup" placeholder="例如 A 组" autocomplete="off">
            </label>
          </div>
          <p class="cuoti-student-create-note">这里只创建学生档案。学生升学后可以在学生详情里改「当前年级」，历史错题的年级不会变。</p>
          <div v-if="newStudentError" class="cuoti-student-grade-error">{{ newStudentError }}</div>
          <div class="cuoti-student-create-actions">
            <button class="cuoti-btn" type="button" :disabled="newStudentSaving" @click="closeNewStudent">取消</button>
            <button class="cuoti-btn cuoti-primary" type="submit" :disabled="newStudentSaving">{{ newStudentSaving ? '创建中…' : '创建并选中' }}</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 修改当前年级 -->
    <div v-if="gradeEditor.open" class="cuoti-backdrop" @click.self="closeGradeEditor">
      <div class="cuoti-modal cuoti-student-grade-modal" role="dialog" aria-modal="true" aria-label="修改当前年级">
        <form @submit.prevent="saveGrade">
          <div class="cuoti-student-grade-head">
            <div>
              <div class="cuoti-modal-title">修改当前年级</div>
              <div class="cuoti-modal-sub">{{ gradeEditor.name }}</div>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeGradeEditor">×</button>
          </div>
          <p class="cuoti-student-grade-note">只改学生现在的年级。以前错题的年级不会变，它们仍按当时出错时的年级统计。</p>
          <label class="cuoti-student-grade-field">
            当前年级
            <select v-model="gradeEditor.grade">
              <option v-for="item in gradeOptions" :key="item" :value="item">{{ item }}</option>
            </select>
          </label>
          <div v-if="gradeEditor.error" class="cuoti-student-grade-error">{{ gradeEditor.error }}</div>
          <div class="cuoti-student-grade-actions">
            <button class="cuoti-btn cuoti-primary" type="submit" :disabled="gradeEditor.saving">{{ gradeEditor.saving ? '保存中…' : '保存' }}</button>
            <button class="cuoti-btn" type="button" :disabled="gradeEditor.saving" @click="closeGradeEditor">取消</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 画像查看 / 编辑 -->
    <div v-if="viewer" class="cuoti-backdrop">
      <section class="cuoti-modal cuoti-profile-viewer-modal" role="dialog" aria-modal="true" aria-label="查看学生画像分析">
        <header class="cuoti-modal-viewer-head">
          <div>
            <div class="cuoti-modal-kicker">AI PROFILE</div>
            <div class="cuoti-modal-title">学生画像分析</div>
            <div class="cuoti-modal-sub">
              {{ viewer.name }} · {{ viewerTime }}{{ viewer.record.model ? ` · ${viewer.record.model}` : '' }}{{ viewer.recordId ? '' : ' · 未保存' }}
            </div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="closeViewer">×</button>
        </header>
        <div v-if="viewer.error" class="cuoti-error">{{ viewer.error }}</div>
        <template v-if="!viewer.editing">
          <div class="cuoti-profile-viewer-body">
            <section class="cuoti-ai-result-card cuoti-student-ai-result">
              <div class="cuoti-ai-result-head">
                <div><span>AI 画像</span><h3>{{ viewerResult.summary || '学生画像建议' }}</h3></div>
                <span class="cuoti-ai-confidence">置信度 {{ confidenceLabel(viewerResult.confidence || viewer.record.confidence) }}</span>
              </div>
              <template v-if="viewerEvidence.length">
                <h4>证据</h4>
                <ul><li v-for="(item, index) in viewerEvidence" :key="index">{{ item.point }}{{ item.data ? `（${item.data}）` : '' }}</li></ul>
              </template>
              <template v-if="viewerStrengths.length">
                <h4>有证据的强项</h4>
                <ul><li v-for="(item, index) in viewerStrengths" :key="index">{{ item }}</li></ul>
              </template>
              <template v-if="viewerWeaknesses.length">
                <h4>需要关注</h4>
                <ul><li v-for="(item, index) in viewerWeaknesses" :key="index">{{ item }}</li></ul>
              </template>
              <template v-if="viewerPriority.length">
                <h4>优先补什么</h4>
                <ol><li v-for="(item, index) in viewerPriority" :key="index">{{ item }}</li></ol>
              </template>
              <template v-if="viewerNextActions.length">
                <h4>下一步动作</h4>
                <ul><li v-for="(item, index) in viewerNextActions" :key="index">{{ item }}</li></ul>
              </template>
              <template v-if="viewerUnclear.length">
                <h4>不确定的点</h4>
                <ul><li v-for="(item, index) in viewerUnclear" :key="index">{{ item }}</li></ul>
              </template>
              <p v-if="!viewerHasContent" class="v2-hint">模型没有返回结构化字段，可点“编辑”手动补充。</p>
            </section>
          </div>
          <div class="cuoti-profile-viewer-toolbar">
            <button class="cuoti-btn" type="button" @click="closeViewer">关闭</button>
            <button class="cuoti-btn cuoti-primary" type="button" @click="startViewerEdit">编辑</button>
          </div>
        </template>
        <form v-else class="cuoti-profile-viewer-form" @submit.prevent="saveViewer">
          <div class="cuoti-profile-viewer-edit">
            <label class="cuoti-report-edit-field"><span>分析名称</span><input v-model="editForm.title" maxlength="120" autocomplete="off" placeholder="输入分析名称"></label>
            <label class="cuoti-report-edit-field"><span>画像摘要</span><textarea v-model="editForm.summary" rows="4"></textarea></label>
            <div class="cuoti-profile-viewer-edit-grid">
              <label class="cuoti-report-edit-field">
                <span>置信度</span>
                <select v-model="editForm.confidence">
                  <option value="high">高</option>
                  <option value="medium">中</option>
                  <option value="low">低</option>
                </select>
              </label>
            </div>
            <label class="cuoti-report-edit-field"><span>证据（每行一条：要点｜数据）</span><textarea v-model="editForm.evidence" rows="5"></textarea></label>
            <label class="cuoti-report-edit-field"><span>有证据的强项（每行一条）</span><textarea v-model="editForm.strengths" rows="4"></textarea></label>
            <label class="cuoti-report-edit-field"><span>需要关注（每行一条）</span><textarea v-model="editForm.weaknesses" rows="4"></textarea></label>
            <label class="cuoti-report-edit-field"><span>优先补什么（每行一条）</span><textarea v-model="editForm.priority" rows="4"></textarea></label>
            <label class="cuoti-report-edit-field"><span>下一步动作（每行一条）</span><textarea v-model="editForm.nextActions" rows="4"></textarea></label>
            <label class="cuoti-report-edit-field"><span>不确定的点（每行一条）</span><textarea v-model="editForm.unclear" rows="4"></textarea></label>
          </div>
          <div class="cuoti-profile-viewer-toolbar">
            <button class="cuoti-btn" type="button" :disabled="viewer.saving" @click="cancelViewerEdit">取消编辑</button>
            <button class="cuoti-btn cuoti-primary" type="submit" :disabled="viewer.saving">{{ viewer.saving ? '保存中…' : '保存修改' }}</button>
          </div>
        </form>
      </section>
    </div>

    <BankCardDetailModal
      v-if="cardPath"
      :path="cardPath"
      :nav-cards="cardNavSource"
      :wrong-cards="cardWrongSource"
      :causes="causes"
      @close="cardPath = ''"
      @changed="refresh"
    />
  </div>
</template>

<style scoped>
.empty-first {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 36px 20px;
  text-align: center;
}
.empty-first p { margin: 0; color: var(--cuoti-muted); font-size: 13px; line-height: 1.7; max-width: 520px; }
.student-profile-head { display: flex; align-items: center; gap: 13px; flex-wrap: wrap; }
.student-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.student-tab-body { display: flex; flex-direction: column; min-height: 0; }
.student-tab-body .cuoti-table-wrap { max-height: 420px; }
.student-similar { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--cuoti-border); }
.student-similar-list { display: grid; gap: 6px; }
.student-similar-list .cuoti-student-record { width: 100%; }
.student-profile-head .cuoti-profile-stats { margin-left: auto; flex-wrap: wrap; }
@media (max-width: 900px) {
  .student-profile-head .cuoti-profile-stats { margin-left: 0; }
}
</style>
