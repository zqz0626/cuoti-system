<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import type { DashboardData, StudentSummary } from '../types'
import {
  buildPreviewItem,
  composeAll,
  composeOptionValues,
  composeTagOptionValues,
  defaultPaperName,
  errorMessage,
  exportPaperPdf,
  filterComposeCandidates,
  hydrateSavedPaper,
  normalizeAnswerMode,
  paperAnswerBody,
  paperQuestionBody,
  recommendComposeIds,
  renderPaperSheet,
  savedPaperPath,
  todayKey,
} from '../lib/compose'
import type {
  AnswerMode,
  ComposeFilters,
  ComposeItem,
  PaperItem,
  PaperResultRow,
  PaperSheetView,
  SavedPaper,
  ScopeMode,
} from '../lib/compose'

interface PreviewPaper {
  items: PaperItem[]
  title: string
  generatedAt: string
  savedPath: string
  completedAt: string
  results: PaperResultRow[]
  studentName: string
}

type ScopeChoice = 'auto' | ScopeMode

const PREVIEW_DELAY = 260

const route = useRoute()
const data = ref<DashboardData | null>(null)
const loading = ref(true)
const loadError = ref('')
const loadNotice = ref('')

const filters = reactive<ComposeFilters>({
  student: 'all',
  kind: 'all',
  topic: 'all',
  cause: 'all',
  tag: 'all',
  status: 'all',
  query: '',
})

const selectedIds = ref<string[]>([])
/** 历史试卷载入时保留下来的题目快照：即使题卡不在当前候选池里也能预览 / 再次保存。 */
const savedItems = ref<Map<string, PaperItem>>(new Map())

const answerMode = ref<AnswerMode>('end')
const paperDate = ref(todayKey())
const scopeOverride = ref<ScopeChoice>('auto')
const titleCustom = ref(false)
const manualTitle = ref('')

const preview = ref<PreviewPaper | null>(null)
const previewLoading = ref(false)
const previewError = ref('')
const saving = ref(false)
const exporting = ref(false)
const actionError = ref('')
const savedNotice = ref('')
const statusMessage = ref('')
const resultSubmitting = ref(false)
const resultError = ref('')
const resultChoices = ref<Record<number, string>>({})

let previewTimer: number | undefined
let previewSeq = 0

const students = computed<StudentSummary[]>(() => data.value?.students || [])
const allItems = computed<ComposeItem[]>(() => composeAll(data.value, null))
const selectedStudent = computed<StudentSummary | null>(() => {
  if (filters.student === 'all') return null
  return students.value.find(item => item.name === filters.student) || null
})
const scopedItems = computed<ComposeItem[]>(() => composeAll(data.value, selectedStudent.value))
const options = computed(() => ({
  topics: composeOptionValues(allItems.value, 'topic'),
  causes: composeOptionValues(allItems.value, 'cause'),
  statuses: composeOptionValues(allItems.value, 'status'),
  tags: composeTagOptionValues(allItems.value),
}))
const poolById = computed<Map<string, ComposeItem>>(() => new Map(allItems.value.map(item => [item.composeId, item])))
const filteredCandidates = computed<ComposeItem[]>(() => filterComposeCandidates(scopedItems.value, filters))

/** 已在选题篮里的题目（按勾选顺序）；优先取当前题库，其次取历史试卷快照。 */
const selectedEntries = computed<ComposeItem[]>(() => {
  const out: ComposeItem[] = []
  for (const id of selectedIds.value) {
    const pooled = poolById.value.get(id)
    if (pooled) {
      out.push(pooled)
      continue
    }
    const saved = savedItems.value.get(id)
    if (!saved) continue
    out.push({
      composeId: saved.composeId,
      kind: saved.kind,
      type: saved.meta.type || saved.kind,
      studentName: saved.meta.student,
      studentGrade: saved.meta.grade,
      topic: saved.meta.topic,
      point: saved.meta.point,
      date: saved.meta.date,
      reviewCount: saved.meta.reviewCount,
      relPath: saved.relPath,
      tags: saved.meta.tags,
    })
  }
  return out
})
const showStudentInBasket = computed(() => {
  if (filters.student === 'all') return true
  // 换筛选不清空已选：当已选里出现不属于当前筛选学生的题目时，仍然标出学生名。
  return selectedEntries.value.some(item => Boolean(item.studentName) && item.studentName !== filters.student)
})

const itemStudents = computed<string[]>(() => [
  ...new Set((preview.value?.items || []).map(item => item.meta.student).filter(Boolean)),
])
const autoScope = computed<ScopeMode>(() => (itemStudents.value.length > 1 ? 'all' : 'student'))
const effectiveScope = computed<ScopeMode>(() => (scopeOverride.value === 'auto' ? autoScope.value : scopeOverride.value))
const effectiveStudentName = computed<string>(() => {
  if (effectiveScope.value === 'all') return '跨学生'
  return preview.value?.studentName || itemStudents.value[0] || '跨学生'
})
const effectiveDate = computed(() => paperDate.value || todayKey())
const defaultTitle = computed(() => defaultPaperName(selectedEntries.value.length, effectiveDate.value))
const titleValue = computed(() => {
  if (titleCustom.value && manualTitle.value.trim()) return manualTitle.value
  // 保存成功后选题篮已清空，此时保留刚保存试卷的标题，避免显示成「0 题」。
  if (preview.value?.savedPath && selectedIds.value.length === 0) return preview.value.title
  return defaultTitle.value
})

const sheetView = computed<PaperSheetView | null>(() => {
  const current = preview.value
  if (!current) return null
  return {
    title: titleValue.value || defaultPaperName(current.items.length, effectiveDate.value),
    date: effectiveDate.value,
    scope: effectiveScope.value,
    studentName: effectiveStudentName.value,
    generatedAt: current.generatedAt,
    items: current.items,
  }
})
const previewSheetHtml = computed(() => (sheetView.value ? renderPaperSheet(sheetView.value, answerMode.value) : ''))
const canSave = computed(() => Boolean(
  preview.value && preview.value.items.length && !preview.value.savedPath
  && !saving.value && !previewLoading.value && !previewError.value,
))
const canExport = computed(() => Boolean(
  preview.value && preview.value.items.length && !exporting.value && !previewLoading.value,
))
const emptyCandidatesText = computed(() => (students.value.length ? '没有匹配的题目' : '还没有学生，先建库。'))

watch(students, list => {
  if (filters.student !== 'all' && !list.some(item => item.name === filters.student)) filters.student = 'all'
})

/* ------------------------------------------------------------------ */
/* 加载                                                                */
/* ------------------------------------------------------------------ */

async function load() {
  loading.value = true
  loadError.value = ''
  loadNotice.value = ''
  try {
    data.value = await apiGet<DashboardData>('/api/dashboard')
  } catch (cause) {
    data.value = null
    loadError.value = errorMessage(cause) || '加载题库失败'
    loading.value = false
    return
  }
  loading.value = false
  const path = Array.isArray(route.query.path) ? route.query.path[0] : route.query.path
  if (typeof path === 'string' && path.trim()) {
    await loadFromHistory(path.trim())
  }
}

/** `/compose?path=<已保存试卷 path>`：把历史试卷载入为可编辑 / 可录结果的状态（旧版 loadHistoryPaper）。 */
async function loadFromHistory(path: string) {
  loadNotice.value = ''
  try {
    const result = await apiGet<{ papers?: SavedPaper[] }>('/api/papers')
    const paper = (result.papers || []).find(item => savedPaperPath(item) === path)
    if (!paper) {
      loadNotice.value = '找不到这份试卷，可能已被删除。'
      return
    }
    const hydrated = await hydrateSavedPaper(paper)
    savedItems.value = new Map(hydrated.items.map(item => [item.composeId, item]))
    selectedIds.value = hydrated.items.map(item => item.composeId)
    answerMode.value = hydrated.answerMode
    paperDate.value = hydrated.date || todayKey()
    titleCustom.value = Boolean(String(paper.title || '').trim())
    manualTitle.value = String(paper.title || '')
    scopeOverride.value = hydrated.scope
    filters.student = hydrated.scope === 'all'
      ? 'all'
      : (students.value.some(item => item.name === paper.student) ? String(paper.student) : 'all')
    filters.kind = 'all'
    filters.topic = 'all'
    filters.cause = 'all'
    filters.tag = 'all'
    filters.status = 'all'
    filters.query = ''
    if (previewTimer !== undefined) {
      window.clearTimeout(previewTimer)
      previewTimer = undefined
    }
    previewSeq += 1
    previewError.value = ''
    previewLoading.value = false
    actionError.value = ''
    savedNotice.value = ''
    statusMessage.value = ''
    resultError.value = ''
    resultChoices.value = {}
    preview.value = {
      items: hydrated.items,
      title: hydrated.title,
      generatedAt: hydrated.generatedAt,
      savedPath: hydrated.path,
      completedAt: hydrated.completedAt,
      results: hydrated.results,
      studentName: hydrated.studentName,
    }
  } catch (cause) {
    loadNotice.value = `读取已保存试卷失败：${errorMessage(cause) || '未知错误'}`
  }
}

async function refreshDataSilently() {
  try {
    const next = await apiGet<DashboardData>('/api/dashboard')
    data.value = next
  } catch {
    /* 刷新失败时保留旧数据，结果录入本身已成功 */
  }
}

/* ------------------------------------------------------------------ */
/* 选题篮操作                                                          */
/* ------------------------------------------------------------------ */

function selectionOrder(id: string): string {
  const index = selectedIds.value.indexOf(id)
  return index >= 0 ? String(index + 1) : ''
}

function candidateSubtitle(card: ComposeItem): string {
  const text = card.kind === 'similar' ? (card.question || card.point || '') : (card.point || card.cause || '')
  return String(text).slice(0, 40)
}

function resetSavedState() {
  if (preview.value?.savedPath) preview.value = null
  savedNotice.value = ''
  statusMessage.value = ''
  actionError.value = ''
  resultError.value = ''
  resultChoices.value = {}
}

function schedulePreview() {
  if (previewTimer !== undefined) {
    window.clearTimeout(previewTimer)
    previewTimer = undefined
  }
  previewSeq += 1
  const seq = previewSeq
  previewError.value = ''
  actionError.value = ''
  resultError.value = ''
  resultChoices.value = {}
  if (!selectedEntries.value.length) {
    preview.value = null
    previewLoading.value = false
    return
  }
  preview.value = null
  previewLoading.value = true
  previewTimer = window.setTimeout(() => {
    previewTimer = undefined
    void runPreview(seq)
  }, PREVIEW_DELAY)
}

function retryPreview() {
  if (!selectedEntries.value.length) return
  if (previewTimer !== undefined) {
    window.clearTimeout(previewTimer)
    previewTimer = undefined
  }
  previewSeq += 1
  const seq = previewSeq
  previewError.value = ''
  preview.value = null
  previewLoading.value = true
  void runPreview(seq)
}

async function runPreview(seq: number) {
  if (seq !== previewSeq) return
  const ids = selectedEntries.value.map(item => item.composeId)
  if (!ids.length) {
    preview.value = null
    previewLoading.value = false
    return
  }
  previewLoading.value = true
  try {
    const items = await Promise.all(ids.map(async id => {
      const saved = savedItems.value.get(id)
      if (saved) return saved
      const pooled = poolById.value.get(id)
      if (!pooled) return null
      return await buildPreviewItem(pooled)
    }))
    if (seq !== previewSeq) return
    const clean = items.filter((item): item is PaperItem => item !== null)
    if (!clean.length) throw new Error('所选题目已不存在，请重新选择。')
    const names = [...new Set(clean.map(item => item.meta.student).filter(Boolean))]
    preview.value = {
      items: clean,
      title: titleValue.value,
      generatedAt: new Date().toLocaleDateString('zh-CN'),
      savedPath: '',
      completedAt: '',
      results: [],
      studentName: names.length > 1 ? '跨学生' : (names[0] || '跨学生'),
    }
  } catch (cause) {
    if (seq !== previewSeq) return
    preview.value = null
    previewError.value = errorMessage(cause) || '试卷生成失败'
  } finally {
    if (seq === previewSeq) previewLoading.value = false
  }
}

function addSelected(ids: string[]) {
  const fresh = ids.filter(id => !selectedIds.value.includes(id))
  if (!fresh.length) return
  resetSavedState()
  selectedIds.value = [...selectedIds.value, ...fresh]
  schedulePreview()
}

function toggleCandidate(id: string) {
  if (selectedIds.value.includes(id)) removeSelected(id)
  else addSelected([id])
}

function removeSelected(id: string) {
  if (!selectedIds.value.includes(id)) return
  resetSavedState()
  selectedIds.value = selectedIds.value.filter(item => item !== id)
  if (!selectedIds.value.length) savedItems.value = new Map()
  schedulePreview()
}

function moveSelected(index: number, delta: number) {
  const next = index + delta
  const copy = selectedIds.value.slice()
  if (index < 0 || index >= copy.length || next < 0 || next >= copy.length) return
  resetSavedState()
  ;[copy[index], copy[next]] = [copy[next], copy[index]]
  selectedIds.value = copy
  schedulePreview()
}

function selectAllCandidates() {
  addSelected(filteredCandidates.value.map(item => item.composeId))
}

function recommend() {
  const ids = recommendComposeIds(filteredCandidates.value)
  if (!ids.length) {
    actionError.value = '当前筛选下没有可推荐的题目。'
    return
  }
  resetSavedState()
  selectedIds.value = ids
  schedulePreview()
}

function clearSelection() {
  if (!selectedIds.value.length && !preview.value) return
  resetSavedState()
  selectedIds.value = []
  savedItems.value = new Map()
  if (previewTimer !== undefined) {
    window.clearTimeout(previewTimer)
    previewTimer = undefined
  }
  previewSeq += 1
  preview.value = null
  previewLoading.value = false
  previewError.value = ''
  resultError.value = ''
  resultChoices.value = {}
}

/** 保存成功后开始一份全新的组卷。 */
function startNewPaper() {
  clearSelection()
  savedNotice.value = ''
  actionError.value = ''
  statusMessage.value = ''
  loadNotice.value = ''
  titleCustom.value = false
  manualTitle.value = ''
  answerMode.value = 'end'
  paperDate.value = todayKey()
  scopeOverride.value = 'auto'
}

/* ------------------------------------------------------------------ */
/* 表单设置                                                            */
/* ------------------------------------------------------------------ */

function onTitleInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  manualTitle.value = value
  titleCustom.value = value.trim().length > 0
}

function onAnswerModeChange(event: Event) {
  answerMode.value = normalizeAnswerMode((event.target as HTMLSelectElement).value)
}

function onScopeChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  scopeOverride.value = value === 'all' || value === 'student' ? value : 'auto'
}

/* ------------------------------------------------------------------ */
/* 保存 / 导出 / 录入结果                                              */
/* ------------------------------------------------------------------ */

async function savePaper() {
  const paper = preview.value
  if (!paper || saving.value || paper.savedPath || !paper.items.length) return
  saving.value = true
  actionError.value = ''
  statusMessage.value = ''
  const usedTitle = titleValue.value || defaultPaperName(paper.items.length, effectiveDate.value)
  const payload = {
    scope: effectiveScope.value,
    student: effectiveStudentName.value,
    date: effectiveDate.value,
    title: usedTitle,
    answerMode: answerMode.value,
    items: paper.items.map(item => ({
      id: item.composeId,
      file: item.relPath,
      kind: item.kind,
      label: `${item.meta.student ? `${item.meta.student} · ` : ''}${item.meta.topic || ''}${item.meta.point ? ` · ${item.meta.point}` : ''} · ${item.meta.date || ''}`,
      topic: item.meta.topic || '',
      point: item.meta.point || '',
      date: item.meta.date || '',
      student: item.meta.student || '',
      question: item.kind === 'similar' ? paperQuestionBody(item.body) : '',
      answer: item.kind === 'similar' ? paperAnswerBody(item.body, 'end') : '',
      similarity: item.kind === 'similar' ? (item.meta.similarity || '') : '',
    })),
  }
  try {
    const result = await apiSend<{ path?: string; _id?: string }>('POST', '/api/paper', payload)
    if (preview.value !== paper) return
    const savedPath = String(result?.path || result?._id || '')
    paper.title = usedTitle
    paper.savedPath = savedPath
    paper.completedAt = ''
    paper.results = []
    resultChoices.value = {}
    resultError.value = ''
    // 按需求：保存成功后清空选题篮；已保存试卷的快照仍用于预览、导出与录入结果。
    selectedIds.value = []
    savedItems.value = new Map()
    savedNotice.value = `已保存试卷「${usedTitle}」，共 ${paper.items.length} 道题。`
  } catch (cause) {
    actionError.value = errorMessage(cause) || '保存试卷失败'
  } finally {
    saving.value = false
  }
}

async function exportPreview() {
  if (!sheetView.value || exporting.value || !preview.value?.items.length) return
  exporting.value = true
  actionError.value = ''
  statusMessage.value = ''
  try {
    const name = await exportPaperPdf(sheetView.value, answerMode.value)
    statusMessage.value = `已导出 PDF：${name}`
  } catch (cause) {
    actionError.value = errorMessage(cause) || '导出 PDF 失败'
  } finally {
    exporting.value = false
  }
}

async function submitResults() {
  const paper = preview.value
  if (!paper || !paper.savedPath || resultSubmitting.value) return
  const results: Array<{ id: string; correct: boolean }> = []
  for (let index = 0; index < paper.items.length; index += 1) {
    const choice = resultChoices.value[index]
    if (choice !== 'correct' && choice !== 'wrong') {
      resultError.value = '请为每题选择「对」或「错」。'
      return
    }
    results.push({ id: paper.items[index].composeId, correct: choice === 'correct' })
  }
  resultSubmitting.value = true
  resultError.value = ''
  try {
    const result = await apiSend<{ completedAt?: string; results?: PaperResultRow[] }>('POST', '/api/paper/result', {
      path: paper.savedPath,
      results,
    })
    if (preview.value !== paper) return
    paper.completedAt = String(result?.completedAt || new Date().toISOString())
    paper.results = Array.isArray(result?.results) ? result.results : results.map(row => ({ ...row }))
    await refreshDataSilently()
  } catch (cause) {
    resultError.value = errorMessage(cause) || '提交结果失败'
  } finally {
    resultSubmitting.value = false
  }
}

onMounted(() => {
  void load()
})

onBeforeUnmount(() => {
  if (previewTimer !== undefined) window.clearTimeout(previewTimer)
  previewSeq += 1
})
</script>

<template>
  <div class="v2-view compose-view" data-testid="compose-view">
    <div v-if="loading" class="cuoti-loading">正在读取题库…</div>
    <div v-else-if="loadError" class="v2-error">
      {{ loadError }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <template v-else>
      <div v-if="loadNotice" class="cuoti-compose-status" data-error="true">{{ loadNotice }}</div>

      <!-- 第二行：横向筛选，换筛选不影响右侧已选 -->
      <div class="cuoti-compose-filterbar" data-testid="compose-filterbar">
        <span class="compose-filterbar-title">筛选题目</span>
        <label>
          <span>学生</span>
          <select v-model="filters.student" data-testid="compose-filter-student">
            <option value="all">全部学生 · 同类型</option>
            <option v-for="student in students" :key="student.name" :value="student.name">
              {{ student.name }} · {{ student.grade }}
            </option>
          </select>
        </label>
        <label>
          <span>类型</span>
          <select v-model="filters.kind" data-testid="compose-filter-kind">
            <option value="all">错题 + 同类型题</option>
            <option value="wrong">只看错题</option>
            <option value="similar">只看同类型题</option>
          </select>
        </label>
        <label>
          <span>专题</span>
          <select v-model="filters.topic" data-testid="compose-filter-topic">
            <option value="all">全部专题</option>
            <option v-for="item in options.topics" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label>
          <span>错因</span>
          <select v-model="filters.cause" data-testid="compose-filter-cause">
            <option value="all">全部错因</option>
            <option v-for="item in options.causes" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label>
          <span>标签</span>
          <select v-model="filters.tag" data-testid="compose-filter-tag">
            <option value="all">全部标签</option>
            <option v-for="item in options.tags" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label>
          <span>状态</span>
          <select v-model="filters.status" data-testid="compose-filter-status">
            <option value="all">全部状态</option>
            <option v-for="item in options.statuses" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <span class="compose-filterbar-count">{{ filteredCandidates.length }} 道 · 换筛选不影响已选</span>
      </div>

      <div class="cuoti-compose">
        <section class="cuoti-compose-main">
          <div class="cuoti-compose-toolbar">
            <label class="cuoti-compose-name">卷名
              <input
                type="text"
                maxlength="40"
                placeholder="日期 · 题数"
                :value="titleValue"
                data-testid="compose-title"
                @input="onTitleInput"
              >
            </label>
            <label>答案
              <select :value="answerMode" data-testid="compose-answer-mode" @change="onAnswerModeChange">
                <option value="end">放最后</option>
                <option value="hints">只给提示</option>
                <option value="none">不带答案</option>
              </select>
            </label>
            <label>日期
              <input v-model="paperDate" class="compose-date" type="date" data-testid="compose-date">
            </label>
            <label class="compose-scope">范围
              <select :value="scopeOverride" data-testid="compose-scope" @change="onScopeChange">
                <option value="auto">自动（按题目）</option>
                <option value="student">单学生</option>
                <option value="all">跨学生</option>
              </select>
            </label>
            <button
              type="button"
              class="cuoti-btn cuoti-primary"
              :disabled="!canSave"
              data-testid="compose-save"
              @click="savePaper"
            >{{ saving ? '保存中…' : preview?.savedPath ? '已保存' : '保存试卷' }}</button>
            <button
              type="button"
              class="cuoti-btn"
              :disabled="!canExport"
              data-testid="compose-export"
              @click="exportPreview"
            >{{ exporting ? '导出中…' : '导出 PDF' }}</button>
            <RouterLink class="cuoti-btn" to="/compose/history">组卷历史</RouterLink>
          </div>

          <div v-if="actionError" class="cuoti-compose-status" data-error="true">{{ actionError }}</div>
          <div v-if="statusMessage" class="cuoti-compose-status">{{ statusMessage }}</div>
          <div v-if="savedNotice" class="cuoti-compose-status compose-saved-bar" data-testid="compose-saved-notice">
            <span>{{ savedNotice }}</span>
            <RouterLink class="cuoti-btn" to="/compose/history">前往组卷历史</RouterLink>
            <button type="button" class="cuoti-btn" @click="startNewPaper">再组一份</button>
          </div>

          <div class="cuoti-compose-paper" data-testid="compose-preview">
            <div v-if="previewLoading" class="cuoti-loading">正在生成试卷…</div>
            <div v-else-if="previewError" class="cuoti-error">
              {{ previewError }}
              <button class="cuoti-btn" type="button" @click="retryPreview">重试</button>
            </div>
            <div v-else-if="!preview || !preview.items.length" class="cuoti-compose-empty">
              <b>开始选题</b><span>在右侧勾选题目，试卷会实时生成预览。</span>
            </div>
            <template v-else>
              <template v-if="preview">
                <div v-html="previewSheetHtml"></div>

                <div v-if="preview.savedPath" class="cuoti-paper-result-panel" data-testid="compose-result-panel">
                  <template v-if="preview.completedAt">
                    <b>已录入本次结果</b>
                    <span>对应错题和同类型题的复习次数已更新。</span>
                  </template>
                  <template v-else>
                    <div class="cuoti-result-panel-head">
                      <b>录入本次结果</b><span>提交后会把对应题目的复习次数 +1</span>
                    </div>
                    <div
                      v-for="(item, index) in preview.items"
                      :key="`${item.composeId}-${index}`"
                      class="cuoti-result-row"
                    >
                      <span>{{ index + 1 }}. {{ item.meta.topic || '' }}{{ item.meta.point ? ` · ${item.meta.point}` : '' }}</span>
                      <label><input v-model="resultChoices[index]" type="radio" :name="`paper-result-${index}`" value="correct"> 对</label>
                      <label><input v-model="resultChoices[index]" type="radio" :name="`paper-result-${index}`" value="wrong"> 错</label>
                    </div>
                    <div class="cuoti-result-actions">
                      <button
                        type="button"
                        class="cuoti-btn cuoti-primary"
                        :disabled="resultSubmitting"
                        @click="submitResults"
                      >{{ resultSubmitting ? '提交中…' : '提交结果' }}</button>
                      <span v-if="resultError" class="cuoti-result-error">{{ resultError }}</span>
                    </div>
                  </template>
                </div>
              </template>
            </template>
          </div>
        </section>

        <aside class="cuoti-compose-config">
          <div class="cuoti-compose-basket" data-testid="compose-basket">
            <div class="cuoti-compose-basket-head">
              <b>已选题目</b><span data-testid="compose-selected-count">{{ selectedEntries.length ? `${selectedEntries.length} 道` : '还没有选题' }}</span>
            </div>
            <div
              v-for="(item, index) in selectedEntries"
              :key="item.composeId"
              class="cuoti-compose-basket-row"
            >
              <span class="cuoti-compose-basket-index">{{ index + 1 }}</span>
              <span class="cuoti-compose-basket-label">
                <span v-if="showStudentInBasket && item.studentName" class="cuoti-compose-student">{{ item.studentName }}</span>
                <span class="cuoti-compose-kind" :data-kind="item.kind">{{ item.kind === 'similar' ? '同类型题' : '错题' }}</span>{{ item.topic || '未分类' }}{{ item.point ? ` · ${item.point}` : '' }}
              </span>
              <button type="button" :disabled="index === 0" aria-label="上移" @click="moveSelected(index, -1)">↑</button>
              <button type="button" :disabled="index === selectedEntries.length - 1" aria-label="下移" @click="moveSelected(index, 1)">↓</button>
              <button type="button" aria-label="移除" @click="removeSelected(item.composeId)">×</button>
            </div>
          </div>

          <div class="cuoti-compose-title cuoti-compose-list-title">
            题目 <span>{{ filteredCandidates.length }} 道 · 换筛选不影响已选</span>
          </div>

          <div class="cuoti-compose-tools">
            <button type="button" class="cuoti-btn" :disabled="!filteredCandidates.length" @click="recommend">智能推荐</button>
            <button type="button" class="cuoti-btn" :disabled="!filteredCandidates.length" @click="selectAllCandidates">全选</button>
            <button type="button" class="cuoti-btn" title="移除全部已选题目" :disabled="!selectedEntries.length" @click="clearSelection">清空</button>
          </div>

          <div class="cuoti-compose-list" data-testid="compose-candidates">
            <div v-if="!filteredCandidates.length" class="cuoti-empty-mini">{{ emptyCandidatesText }}</div>
            <template v-else>
              <label
                v-for="card in filteredCandidates"
                :key="card.composeId"
                class="cuoti-compose-item"
                :data-compose-id="card.composeId"
              >
                <input
                  type="checkbox"
                  :checked="selectedIds.includes(card.composeId)"
                  @change="toggleCandidate(card.composeId)"
                >
                <span class="cuoti-compose-order">{{ selectionOrder(card.composeId) }}</span>
                <span class="cuoti-compose-date">{{ String(card.date || '').slice(5) }}</span>
                <span class="cuoti-compose-item-main">
                  <b>
                    <span v-if="filters.student === 'all' && card.studentName" class="cuoti-compose-student">{{ card.studentName }}</span>
                    <span class="cuoti-compose-kind" :data-kind="card.kind">{{ card.kind === 'similar' ? '同类型题' : '错题' }}</span>{{ card.topic || '未分类' }}
                  </b>
                  <small>{{ candidateSubtitle(card) }}</small>
                </span>
                <span class="cuoti-compose-count">复习 {{ card.reviewCount || 0 }}</span>
              </label>
            </template>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.compose-view .cuoti-compose {
  flex: none;
  overflow: visible;
  align-items: start;
  grid-template-columns: minmax(0, 1fr) 340px;
}
.compose-view .cuoti-compose-main { min-height: 460px; }
.compose-view .cuoti-compose-config {
  position: sticky;
  top: 10px;
  max-height: calc(100vh - 210px);
}
.compose-view .cuoti-compose-basket { max-height: 150px; }
.compose-view .cuoti-compose-list { max-height: 40vh; }
.compose-view .cuoti-compose-paper { max-height: calc(100vh - 240px); }
.compose-view .cuoti-compose-toolbar .compose-scope { min-width: 140px; }

/* 第二行横向筛选条 */
.cuoti-compose-filterbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
  margin-bottom: 14px;
  padding: 12px 14px;
  border: 1px solid var(--cuoti-border);
  border-radius: 14px;
  background: var(--cuoti-surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--cuoti-shadow) 60%, transparent),
              0 8px 22px color-mix(in srgb, var(--cuoti-shadow) 40%, transparent);
}
.compose-filterbar-title {
  color: var(--cuoti-text);
  font-size: 14px;
  font-weight: 650;
  white-space: nowrap;
}
.cuoti-compose-filterbar label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--cuoti-muted);
  font-size: 12px;
}
.cuoti-compose-filterbar label > span { white-space: nowrap; }
.cuoti-compose-filterbar select {
  height: 34px;
  min-width: 108px;
  max-width: 164px;
  padding: 0 26px 0 10px;
  border: 1px solid var(--cuoti-border);
  border-radius: 9px;
  background: var(--cuoti-surface-2);
  color: var(--cuoti-text);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.cuoti-compose-filterbar select:focus { border-color: var(--cuoti-accent); }
.compose-filterbar-count {
  margin-left: auto;
  color: var(--cuoti-muted);
  font-size: 12px;
  white-space: nowrap;
}
.cuoti-compose-list-title { margin-top: 2px; }

.compose-date {
  width: 138px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--cuoti-border);
  border-radius: 7px;
  background: var(--cuoti-surface-2);
  color: var(--cuoti-text);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.compose-date:focus { border-color: var(--cuoti-accent); }

.compose-search {
  flex: none;
  width: 100%;
  height: 32px;
  margin-bottom: 4px;
  font-size: 12px;
}

.compose-saved-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.compose-saved-bar > span { flex: 1 1 200px; min-width: 0; }
.compose-saved-bar .cuoti-btn { height: 26px; padding: 0 10px; font-size: 12px; }

.compose-view .cuoti-compose-paper .cuoti-error .cuoti-btn {
  height: 26px;
  margin-left: 8px;
  padding: 0 10px;
  font-size: 12px;
}

@media (max-width: 1100px) {
  .compose-view .cuoti-compose { grid-template-columns: 1fr; }
  .compose-view .cuoti-compose-config {
    position: static;
    max-height: none;
  }
  .compose-view .cuoti-compose-list { max-height: 320px; }
  .compose-view .cuoti-compose-paper { max-height: none; }
  .compose-view .cuoti-compose-main { min-height: 420px; }
  .cuoti-compose-filterbar { gap: 10px 12px; padding: 10px 12px; }
  .compose-filterbar-count { margin-left: 0; flex-basis: 100%; }
}
</style>
