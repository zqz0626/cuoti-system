<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import ReportResultView from '../components/ReportResult.vue'
import { availableStandards, composePromptWithStandard } from '../lib/ai-prompts'
import {
  REPORT_RANGES,
  buildReportAnalysisPayload,
  buildSaveReportPayload,
  exportReportAsPdf,
  normalizeReportFindings,
  normalizeReportMetrics,
  normalizeReportPeriod,
  normalizeReportRange,
  printReportDocument,
  reportCandidates,
  reportConfidenceKey,
  reportRangeLabel,
  reportSavedTime,
  savedReportToCurrent,
  toReportList,
  type ReportCurrent,
  type ReportRange,
  type ReportResult,
  type SavedReport,
} from '../lib/report'
import type {
  AiSettingsData,
  BankCard,
  DashboardData,
  PromptScenario,
  PromptStandard,
  PromptTemplate,
  StudentSummary,
} from '../types'

const route = useRoute()

// ------------------------------------------------------------------ 学生 / 错题范围

const dashboard = ref<DashboardData | null>(null)
const loading = ref(true)
const loadError = ref('')
const students = computed<StudentSummary[]>(() => dashboard.value?.students || [])
const studentName = ref('')
const range = ref<ReportRange>('30')
const currentStudent = computed<StudentSummary | null>(() => (
  students.value.find(student => student.name === studentName.value) || null
))
const grade = computed(() => String(currentStudent.value?.grade || ''))
const selectedPaths = ref<string[]>([])
const selectedSet = computed(() => new Set(selectedPaths.value))
const candidates = computed<BankCard[]>(() => (
  reportCandidates(currentStudent.value?.cards || [], range.value).filter(card => Boolean(card.relPath))
))
const selectedCards = computed<BankCard[]>(() => (
  candidates.value.filter(card => Boolean(card.relPath) && selectedSet.value.has(String(card.relPath)))
))
const selectedCount = computed(() => selectedCards.value.length)
const allSelected = computed(() => (
  candidates.value.length > 0 && candidates.value.every(card => selectedSet.value.has(String(card.relPath)))
))

function resetSelection() {
  selectedPaths.value = candidates.value.map(card => String(card.relPath)).filter(Boolean)
}

function clearReportMessages() {
  error.value = ''
  message.value = ''
}

function onStudentChange(event: Event) {
  if (generating.value || saving.value) return
  studentName.value = (event.target as HTMLSelectElement).value
  currentReport.value = null
  clearReportMessages()
  resetSelection()
}

function onRangeChange(event: Event) {
  if (generating.value || saving.value) return
  range.value = normalizeReportRange((event.target as HTMLSelectElement).value)
  currentReport.value = null
  clearReportMessages()
  resetSelection()
}

function toggleAll() {
  if (generating.value || saving.value) return
  selectedPaths.value = allSelected.value ? [] : candidates.value.map(card => String(card.relPath)).filter(Boolean)
}

// ------------------------------------------------------------------ AI 设置 / 提示词选择

const aiSettings = ref<AiSettingsData | null>(null)
const aiLoading = ref(true)
const aiError = ref('')
const aiConfigId = ref('')
const aiTemplateId = ref('')
const aiStandardId = ref('')
const reportScenario = computed<PromptScenario | null>(() => aiSettings.value?.prompts?.scenarios?.report || null)
const aiConfigs = computed(() => aiSettings.value?.configs || [])
const aiTemplates = computed<PromptTemplate[]>(() => reportScenario.value?.templates || [])
const aiStandards = computed<PromptStandard[]>(() => (
  availableStandards(aiSettings.value?.prompts?.standards || [], 'report')
))
const selectedConfig = computed(() => aiConfigs.value.find(config => config.id === aiConfigId.value) || null)
const selectedTemplate = computed(() => (
  aiTemplates.value.find(template => template.id === aiTemplateId.value) || aiTemplates.value[0] || null
))
const selectedStandard = computed(() => (
  aiStandards.value.find(standard => standard.id === aiStandardId.value) || null
))
// 与旧版一样，promptOverride 传大纲原文；标准由后端在拼装时套用 {{standard}}。
const aiPromptOverride = computed(() => String(selectedTemplate.value?.prompt || ''))
const aiPromptPreview = computed(() => composePromptWithStandard(
  aiPromptOverride.value || String(reportScenario.value?.defaultPrompt || ''),
  selectedStandard.value?.value || '',
))
const aiWarning = computed(() => {
  if (aiLoading.value) return ''
  if (!aiSettings.value) {
    return aiError.value
      ? `无法读取 AI 设置：${aiError.value}。仍可直接尝试生成，若模型未配置会返回中文错误提示。`
      : ''
  }
  if (!aiSettings.value.enabled) return '还没有配置可用的 AI 模型，请先在「AI 设置」里添加模型地址、模型名和 API Key。'
  if (!aiConfigs.value.length) return '还没有模型配置，请先在「AI 设置」里添加。'
  return ''
})

function applyAiSettings(data: AiSettingsData) {
  aiSettings.value = data
  const configs = data.configs || []
  aiConfigId.value = configs.find(config => config.id === data.activeConfigId)?.id || configs[0]?.id || ''
  const templates = data.prompts?.scenarios?.report?.templates || []
  aiTemplateId.value = templates[0]?.id || ''
  const standards = availableStandards(data.prompts?.standards || [], 'report')
  const defaultId = data.prompts?.scenarioDefaults?.report || ''
  aiStandardId.value = standards.find(standard => standard.id === defaultId)?.id || standards[0]?.id || ''
}

async function loadAiSettings() {
  aiLoading.value = true
  aiError.value = ''
  try {
    applyAiSettings(await apiGet<AiSettingsData>('/api/settings/ai'))
  } catch (cause) {
    aiError.value = (cause as Error).message || '读取 AI 设置失败'
  } finally {
    aiLoading.value = false
  }
}

// ------------------------------------------------------------------ 发送数据预览

const previewPayload = computed(() => buildReportAnalysisPayload({
  studentName: studentName.value,
  grade: grade.value,
  range: range.value,
  cards: selectedCards.value,
  promptOverride: aiPromptOverride.value,
  standardId: aiStandardId.value,
  configId: aiConfigId.value,
}))

const topicSummary = computed(() => {
  const counts = new Map<string, number>()
  for (const card of selectedCards.value) {
    const topic = String(card.topic || '未分类')
    counts.set(topic, (counts.get(topic) || 0) + 1)
  }
  const entries = [...counts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 4)
  return entries.length ? entries.map(([topic, count]) => `${topic} ${count}`).join(' · ') : '—'
})

const dataPreviewJson = computed(() => JSON.stringify({
  ...previewPayload.value.data,
  cards: previewPayload.value.data.cards.slice(0, 5),
}, null, 2))

// ------------------------------------------------------------------ 生成 / 保存 / 导出 / 打印

const currentReport = ref<ReportCurrent | null>(null)
const generating = ref(false)
const saving = ref(false)
const exporting = ref(false)
const printing = ref(false)
const error = ref('')
const message = ref('')
const viewerOpen = ref(false)
const editorOpen = ref(false)
const pendingEdit = ref(false)

const toolbarStatus = computed(() => {
  const current = currentReport.value
  if (!current) return ''
  return current.dirty ? '有未保存的修改' : current.savedReportId ? '已保存' : '尚未保存'
})

const showSave = computed(() => {
  const current = currentReport.value
  return Boolean(current && (!current.savedReportId || current.dirty || saving.value))
})

const currentMeta = computed(() => {
  const current = currentReport.value
  if (!current) return ''
  const start = current.start || current.result?.period?.start || ''
  const end = current.end || current.result?.period?.end || ''
  return `${start}${end ? ` 至 ${end}` : ''}`
})

async function generateReport() {
  if (generating.value || saving.value) return
  const student = currentStudent.value
  const cards = selectedCards.value
  if (!student || !cards.length) {
    error.value = '请先选择学生并勾选至少一道错题'
    return
  }
  if (aiSettings.value && !aiSettings.value.enabled) {
    error.value = '还没有配置可用的 AI 模型，请先在「AI 设置」里添加模型地址、模型名和 API Key。'
    return
  }
  generating.value = true
  error.value = ''
  message.value = ''
  try {
    const payload = buildReportAnalysisPayload({
      studentName: student.name,
      grade: grade.value,
      range: range.value,
      cards,
      promptOverride: aiPromptOverride.value,
      standardId: aiStandardId.value,
      configId: aiConfigId.value,
    })
    const data = await apiSend<ReportResult>('POST', '/api/analysis', payload)
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('模型没有返回有效的报告内容，请重试。')
    }
    currentReport.value = {
      result: data,
      count: cards.length,
      start: payload.start,
      end: payload.end,
      studentName: student.name,
      range: range.value,
      cardIds: cards.map(card => String(card.relPath || '')).filter(Boolean),
      savedReportId: '',
      savedAt: '',
      dirty: false,
    }
    viewerOpen.value = false
    editorOpen.value = false
  } catch (cause) {
    error.value = (cause as Error).message || '生成报告失败'
  } finally {
    generating.value = false
  }
}

async function saveReport(successMessage = '报告已保存') {
  const current = currentReport.value
  if (!current || saving.value) return
  saving.value = true
  error.value = ''
  message.value = ''
  try {
    const saved = await apiSend<SavedReport>('POST', '/api/reports/saved', buildSaveReportPayload(current))
    const savedData = saved?.data
    currentReport.value = {
      ...current,
      result: savedData && typeof savedData === 'object' && !Array.isArray(savedData) ? savedData : current.result,
      savedReportId: String(saved?._id || current.savedReportId || ''),
      savedAt: String(saved?.updatedAt || ''),
      dirty: false,
    }
    message.value = successMessage
  } catch (cause) {
    error.value = (cause as Error).message || '保存报告失败'
  } finally {
    saving.value = false
  }
}

async function exportPdf() {
  const current = currentReport.value
  if (!current || exporting.value) return
  exporting.value = true
  error.value = ''
  message.value = ''
  try {
    await exportReportAsPdf(current)
    message.value = 'PDF 已导出'
  } catch (cause) {
    error.value = (cause as Error).message || '导出 PDF 失败'
  } finally {
    exporting.value = false
  }
}

async function printPdf() {
  const current = currentReport.value
  if (!current || printing.value) return
  printing.value = true
  error.value = ''
  message.value = ''
  try {
    await printReportDocument(current)
    message.value = '已打开打印，请在系统打印窗口继续。'
  } catch (cause) {
    error.value = (cause as Error).message || '打印报告失败'
  } finally {
    printing.value = false
  }
}

function openViewer() {
  if (!currentReport.value) return
  viewerOpen.value = true
}

// ------------------------------------------------------------------ 编辑报告（旧版 reportEditor 的等价移植）

interface MetricDraft { label: string; value: string }
interface FindingDraft { title: string; detail: string; evidence: string }

const editDraft = reactive({
  title: '',
  confidence: 'medium' as 'high' | 'medium' | 'low',
  periodStart: '',
  periodEnd: '',
  summary: '',
  metrics: [] as MetricDraft[],
  findings: [] as FindingDraft[],
  suggestions: '',
  nextSteps: '',
  unclear: '',
})

function openEditor() {
  const current = currentReport.value
  if (!current || generating.value || saving.value) return
  viewerOpen.value = false
  const result = current.result
  const period = normalizeReportPeriod(result.period)
  editDraft.title = String(result.title || '')
  editDraft.confidence = reportConfidenceKey(result.confidence)
  editDraft.periodStart = period.start
  editDraft.periodEnd = period.end
  editDraft.summary = String(result.summary || '')
  const metrics = normalizeReportMetrics(result.metrics)
  editDraft.metrics = metrics.length ? metrics.map(metric => ({ label: metric.label, value: metric.value })) : [{ label: '', value: '' }]
  editDraft.findings = normalizeReportFindings(result.findings).map(finding => ({
    title: finding.title,
    detail: finding.detail,
    evidence: finding.evidence.join('\n'),
  }))
  editDraft.suggestions = toReportList(result.suggestions).join('\n')
  editDraft.nextSteps = toReportList(result.next_steps).join('\n')
  editDraft.unclear = toReportList(result.unclear).join('\n')
  editorOpen.value = true
}

function addMetric() {
  editDraft.metrics.push({ label: '', value: '' })
}

function removeMetric(index: number) {
  editDraft.metrics.splice(index, 1)
}

function addFinding() {
  editDraft.findings.push({ title: '', detail: '', evidence: '' })
}

function removeFinding(index: number) {
  editDraft.findings.splice(index, 1)
}

function splitLines(text: string): string[] {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
}

function applyEdit() {
  const current = currentReport.value
  if (!current) return
  const base = current.result
  const periodStart = editDraft.periodStart.trim()
  const periodEnd = editDraft.periodEnd.trim()
  const nextResult: ReportResult = {
    ...base,
    title: editDraft.title.trim() || String(base.title || '') || '学习报告',
    confidence: editDraft.confidence,
    period: { ...(base.period || {}), start: periodStart, end: periodEnd },
    summary: editDraft.summary.trim(),
    metrics: editDraft.metrics
      .map(metric => ({ label: metric.label.trim(), value: metric.value.trim() }))
      .filter(metric => metric.label || metric.value),
    findings: editDraft.findings
      .map(finding => ({
        title: finding.title.trim(),
        detail: finding.detail.trim(),
        evidence: splitLines(finding.evidence),
      }))
      .filter(finding => finding.title || finding.detail || finding.evidence.length),
    suggestions: splitLines(editDraft.suggestions),
    next_steps: splitLines(editDraft.nextSteps),
    unclear: splitLines(editDraft.unclear),
  }
  const shouldAutoSave = Boolean(current.savedReportId)
  currentReport.value = {
    ...current,
    result: nextResult,
    start: periodStart,
    end: periodEnd,
    dirty: true,
  }
  editorOpen.value = false
  error.value = ''
  message.value = ''
  if (shouldAutoSave) void saveReport('修改已保存')
}

// ------------------------------------------------------------------ 初始化

function queryText(value: unknown): string {
  if (Array.isArray(value)) return String(value[0] ?? '')
  return value === null || value === undefined ? '' : String(value)
}

async function applyInitialState(data: DashboardData) {
  const list = data.students || []
  const requestedStudent = queryText(route.query.student)
  const requestedRange = normalizeReportRange(queryText(route.query.range))
  const savedId = queryText(route.query.saved)
  let appliedSaved = false
  if (savedId) {
    try {
      const reports = await apiGet<SavedReport[]>('/api/reports/saved')
      const report = (Array.isArray(reports) ? reports : []).find(item => item._id === savedId)
      if (!report) {
        error.value = '找不到要载入的报告，可能已被删除。'
      } else if (!list.some(student => student.name === report.student)) {
        error.value = '这份报告对应的学生已不存在，无法载入生成页；可以在报告历史中查看、导出或删除。'
      } else {
        const current = savedReportToCurrent(report)
        studentName.value = current.studentName
        range.value = current.range
        selectedPaths.value = [...new Set(current.cardIds)]
        currentReport.value = current
        pendingEdit.value = queryText(route.query.edit) === '1'
        appliedSaved = true
      }
    } catch (cause) {
      error.value = `读取报告失败：${(cause as Error).message || '未知错误'}`
    }
  }
  if (!appliedSaved) {
    const requested = list.find(student => student.name === requestedStudent)
    studentName.value = (requested || list[0])?.name || ''
    range.value = requestedRange
    resetSelection()
  }
}

async function init() {
  loading.value = true
  loadError.value = ''
  error.value = ''
  message.value = ''
  const aiTask = loadAiSettings()
  try {
    const data = await apiGet<DashboardData>('/api/dashboard')
    dashboard.value = data
    await applyInitialState(data)
  } catch (cause) {
    loadError.value = (cause as Error).message || '加载学生数据失败'
  } finally {
    await aiTask.catch(() => undefined)
    loading.value = false
    if (pendingEdit.value && currentReport.value) {
      pendingEdit.value = false
      openEditor()
    }
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (editorOpen.value) {
    editorOpen.value = false
    return
  }
  if (viewerOpen.value) viewerOpen.value = false
}

onMounted(() => {
  void init()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="v2-view" data-testid="report-view">
    <div class="report-topline">
      <div class="cuoti-history-tip">选择学生与时间范围，勾选要分析的错题后生成报告。生成结果可直接编辑、保存或导出 PDF。</div>
      <RouterLink class="cuoti-btn v2-btn-sm" to="/report/history">报告历史</RouterLink>
    </div>

    <div v-if="loading" class="cuoti-loading">正在读取学生数据…</div>
    <div v-else-if="loadError" class="v2-error">
      {{ loadError }}
      <button class="cuoti-btn" type="button" @click="init">重试</button>
    </div>
    <div v-else-if="!students.length" class="cuoti-empty-mini">
      还没有学生数据。新增学生请前往 <a href="/">旧版界面</a>。
    </div>

    <div v-else class="cuoti-report-layout">
      <section class="cuoti-report-pick">
        <header class="cuoti-report-section-head">
          <div>
            <span class="cuoti-report-section-kicker">01 · 分析范围</span>
            <h3>选择错题</h3>
          </div>
          <span class="cuoti-report-range-count">{{ selectedCount }} / {{ candidates.length }} 已选</span>
        </header>

        <div class="cuoti-report-filters">
          <label class="cuoti-report-field">
            <span>学生</span>
            <select :value="studentName" :disabled="generating || saving" @change="onStudentChange">
              <option v-for="student in students" :key="student.name" :value="student.name">{{ student.name }} · {{ student.grade }}</option>
            </select>
          </label>
          <label class="cuoti-report-field">
            <span>时间范围</span>
            <select :value="range" :disabled="generating || saving" @change="onRangeChange">
              <option v-for="item in REPORT_RANGES" :key="item.value" :value="item.value">{{ item.label }}</option>
            </select>
          </label>
        </div>

        <div class="report-ai-box">
          <div class="report-ai-box-head">
            <b>AI 生成设置</b>
            <span v-if="selectedConfig">{{ selectedConfig.name || selectedConfig.model }} · {{ selectedConfig.model }}</span>
          </div>
          <div v-if="aiWarning" class="report-ai-warning" :data-error="aiSettings && !aiSettings.enabled ? 'true' : 'false'">
            {{ aiWarning }}
            <RouterLink v-if="aiSettings && (!aiSettings.enabled || !aiConfigs.length)" to="/settings">前往 AI 设置</RouterLink>
            <button v-if="!aiSettings" class="cuoti-btn v2-btn-sm" type="button" @click="loadAiSettings">重试读取</button>
          </div>
          <div v-if="aiSettings" class="report-ai-selects">
            <label class="cuoti-report-field">
              <span>模型配置</span>
              <select v-model="aiConfigId" :disabled="generating || !aiConfigs.length">
                <option v-if="!aiConfigs.length" value="">（无配置）</option>
                <option v-for="config in aiConfigs" :key="config.id" :value="config.id">{{ config.name || config.model }} · {{ config.model }}</option>
              </select>
            </label>
            <label class="cuoti-report-field">
              <span>提示词大纲</span>
              <select v-model="aiTemplateId" :disabled="generating || !aiTemplates.length">
                <option v-if="!aiTemplates.length" value="">默认提示词</option>
                <option v-for="template in aiTemplates" :key="template.id" :value="template.id">{{ template.name }}</option>
              </select>
            </label>
            <label class="cuoti-report-field">
              <span>分析标准</span>
              <select v-model="aiStandardId" :disabled="generating || !aiStandards.length">
                <option v-if="!aiStandards.length" value="">场景默认标准</option>
                <option v-for="standard in aiStandards" :key="standard.id" :value="standard.id">{{ standard.name }}</option>
              </select>
            </label>
          </div>
          <details v-if="aiPromptPreview" class="report-ai-details">
            <summary>查看本次提示词预览</summary>
            <pre>{{ aiPromptPreview }}</pre>
          </details>
        </div>

        <div class="cuoti-report-list-head">
          <div>
            <b>错题范围</b>
            <span>{{ studentName }} · {{ reportRangeLabel(range) }} · {{ candidates.length }} 道</span>
          </div>
          <button class="cuoti-btn cuoti-report-all" type="button" :disabled="generating || saving" @click="toggleAll">
            {{ allSelected && candidates.length ? '取消全选' : '全选' }}
          </button>
        </div>
        <div class="cuoti-report-card-list">
          <label v-for="card in candidates" :key="card.relPath" class="cuoti-report-card-item">
            <input v-model="selectedPaths" type="checkbox" :value="card.relPath" :disabled="generating || saving">
            <span>
              <b>{{ card.topic || '未分类' }}</b>
              <small>{{ card.date || '' }}<template v-if="card.point"> · {{ card.point }}</template><template v-if="card.cause"> · {{ card.cause }}</template></small>
            </span>
          </label>
          <div v-if="!candidates.length" class="report-card-empty">这个时间范围内没有错题，换一个时间范围或学生。</div>
        </div>

        <div class="report-send-summary">
          <div class="report-send-head">
            <b>即将发送给 AI 的数据</b>
            <span>只发送所选错题的摘要，不发送题目原文和图片</span>
          </div>
          <div class="report-send-facts">
            <span><em>学生</em>{{ studentName }}<template v-if="grade"> · {{ grade }}</template></span>
            <span><em>统计周期</em>{{ previewPayload.start }} 至 {{ previewPayload.end }}</span>
            <span><em>错题</em>{{ selectedCount }} 道<template v-if="selectedCount">，已复习 {{ previewPayload.data.totals.reviewed }} 道</template></span>
            <span><em>专题</em>{{ topicSummary }}</span>
            <span><em>字段</em>日期、年级、专题、知识点、错因、难度、状态、复习次数、标签</span>
          </div>
          <details v-if="selectedCount" class="report-ai-details">
            <summary>查看将要发送的错题数据（JSON<template v-if="selectedCount > 5">，仅预览前 5 道</template>）</summary>
            <pre>{{ dataPreviewJson }}</pre>
          </details>
        </div>

        <div class="cuoti-report-generate">
          <div>
            <b>已选 {{ selectedCount }} 道</b>
            <span>{{ selectedCount ? '将用这些错题生成报告' : '先勾选至少一道错题' }}</span>
          </div>
          <button
            class="cuoti-btn cuoti-primary"
            type="button"
            :disabled="generating || saving || !selectedCount"
            @click="generateReport"
          >{{ generating ? '生成中…' : '用 AI 生成报告' }}</button>
        </div>
      </section>

      <section class="cuoti-report-preview">
        <div v-if="error" class="v2-error cuoti-report-action-message" data-testid="report-error">{{ error }}</div>
        <div v-if="message" class="cuoti-report-action-success" data-testid="report-message">{{ message }}</div>
        <div v-if="generating" class="report-generating" role="status">AI 正在生成报告，请稍候…（可能需要几十秒）</div>

        <template v-if="currentReport">
          <ReportResultView :result="currentReport.result" />
          <div class="cuoti-report-result-meta">
            <span>基于 {{ currentReport.count }} 道错题{{ currentMeta ? ` · ${currentMeta}` : '' }}</span>
            <span v-if="currentReport.savedReportId && currentReport.savedAt">保存于 {{ reportSavedTime(currentReport.savedAt) }}</span>
          </div>
          <div class="cuoti-report-result-toolbar">
            <div class="cuoti-report-toolbar-status" :data-dirty="currentReport.dirty ? 'true' : 'false'">{{ toolbarStatus }}</div>
            <div class="cuoti-report-toolbar-actions">
              <button class="cuoti-btn" type="button" :disabled="generating || saving || !selectedCount" @click="generateReport">
                {{ generating ? '生成中…' : '重新生成' }}
              </button>
              <button class="cuoti-btn" type="button" :disabled="generating" @click="openViewer">查看 / 打印</button>
              <button class="cuoti-btn" type="button" :disabled="generating || saving" @click="openEditor">编辑报告</button>
              <button v-if="showSave" class="cuoti-btn" type="button" :disabled="saving" @click="saveReport()">
                {{ saving ? '保存中…' : currentReport.savedReportId ? '保存修改' : '保存报告' }}
              </button>
              <button class="cuoti-btn" type="button" :disabled="exporting" @click="exportPdf">{{ exporting ? '导出中…' : '导出 PDF' }}</button>
            </div>
          </div>
        </template>

        <div v-else class="cuoti-report-placeholder">
          <div class="cuoti-report-placeholder-icon" aria-hidden="true">AI</div>
          <h3>{{ generating ? 'AI 正在生成报告' : '等待生成报告' }}</h3>
          <p>{{ generating ? '正在请求模型，请稍候…' : '在左侧选好范围与错题，点击“用 AI 生成报告”。' }}</p>
          <div class="cuoti-report-placeholder-steps">
            <span><b>01</b>选范围</span>
            <span><b>02</b>勾错题</span>
            <span><b>03</b>生成</span>
          </div>
        </div>
      </section>
    </div>

    <Teleport to="body">
      <div v-if="viewerOpen && currentReport" class="cuoti-backdrop" @click.self="viewerOpen = false">
        <section class="cuoti-modal cuoti-report-viewer-modal" role="dialog" aria-modal="true" aria-label="查看报告">
          <header class="cuoti-modal-viewer-head">
            <div>
              <div class="cuoti-modal-kicker">{{ currentReport.savedReportId ? 'SAVED REPORT' : 'AI REPORT' }}</div>
              <div class="cuoti-modal-title">查看报告</div>
              <div class="cuoti-modal-sub">{{ currentReport.studentName || '' }} · 基于 {{ currentReport.count }} 道错题</div>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="viewerOpen = false">×</button>
          </header>
          <div class="cuoti-report-result-toolbar">
            <div class="cuoti-report-toolbar-status" :data-dirty="currentReport.dirty ? 'true' : 'false'">{{ toolbarStatus }}</div>
            <div class="cuoti-report-toolbar-actions">
              <button class="cuoti-btn" type="button" :disabled="exporting" @click="exportPdf">{{ exporting ? '导出中…' : '导出 PDF' }}</button>
              <button class="cuoti-btn" type="button" :disabled="printing" @click="printPdf">{{ printing ? '准备打印…' : '打印' }}</button>
              <button class="cuoti-btn" type="button" :disabled="generating || saving" @click="openEditor">编辑报告</button>
              <button v-if="showSave" class="cuoti-btn" type="button" :disabled="saving" @click="saveReport()">
                {{ saving ? '保存中…' : currentReport.savedReportId ? '保存修改' : '保存报告' }}
              </button>
            </div>
          </div>
          <div v-if="error" class="v2-error cuoti-report-action-message">{{ error }}</div>
          <div v-if="message" class="cuoti-report-action-success">{{ message }}</div>
          <div class="cuoti-report-viewer-body">
            <div class="cuoti-report-view-sheet"><ReportResultView :result="currentReport.result" /></div>
            <div class="cuoti-report-view-meta">学生：{{ currentReport.studentName || '' }} · 基于 {{ currentReport.count }} 道错题 · {{ currentMeta }}</div>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="editorOpen && currentReport" class="cuoti-backdrop" @click.self="editorOpen = false">
        <div class="cuoti-modal cuoti-report-edit-modal">
          <form class="cuoti-report-edit-form" @submit.prevent="applyEdit">
            <header class="cuoti-report-edit-head">
              <div>
                <div class="cuoti-modal-kicker">EDIT REPORT</div>
                <div class="cuoti-modal-title">编辑报告</div>
                <div class="cuoti-modal-sub">标题、总览、指标、发现、建议和下一步都可以修改；已保存的报告应用后会自动更新，新报告仍需在报告页保存。</div>
              </div>
              <button class="cuoti-close" type="button" aria-label="关闭" @click="editorOpen = false">×</button>
            </header>
            <div class="cuoti-report-edit-body">
              <div class="cuoti-report-edit-grid cuoti-report-edit-grid-2">
                <label class="cuoti-report-edit-field">
                  <span>报告标题</span>
                  <input v-model="editDraft.title" placeholder="学习报告标题">
                </label>
                <label class="cuoti-report-edit-field">
                  <span>置信度</span>
                  <select v-model="editDraft.confidence">
                    <option value="high">高</option>
                    <option value="medium">中</option>
                    <option value="low">低</option>
                  </select>
                </label>
              </div>
              <div class="cuoti-report-edit-grid cuoti-report-edit-grid-2">
                <label class="cuoti-report-edit-field">
                  <span>开始日期</span>
                  <input v-model="editDraft.periodStart" placeholder="例如 2026-10-14">
                </label>
                <label class="cuoti-report-edit-field">
                  <span>结束日期</span>
                  <input v-model="editDraft.periodEnd" placeholder="例如 2026-12-17">
                </label>
              </div>
              <label class="cuoti-report-edit-field">
                <span>阶段总览</span>
                <textarea v-model="editDraft.summary" rows="5" placeholder="这段时间的整体情况"></textarea>
              </label>
              <section class="cuoti-report-edit-section">
                <div class="cuoti-report-edit-section-head">
                  <div><b>关键指标</b><small>每项由名称和值组成；内容长也会自动换行</small></div>
                  <button class="cuoti-btn" type="button" @click="addMetric">+ 添加指标</button>
                </div>
                <div class="cuoti-report-edit-list">
                  <div v-for="(metric, index) in editDraft.metrics" :key="index" class="cuoti-report-edit-row">
                    <input v-model="metric.label" placeholder="指标名称" aria-label="指标名称">
                    <textarea v-model="metric.value" rows="2" placeholder="指标值" aria-label="指标值"></textarea>
                    <button class="cuoti-btn" type="button" @click="removeMetric(index)">移除</button>
                  </div>
                </div>
              </section>
              <section class="cuoti-report-edit-section">
                <div class="cuoti-report-edit-section-head">
                  <div><b>主要发现</b><small>可以补充或修改证据</small></div>
                  <button class="cuoti-btn" type="button" @click="addFinding">+ 添加发现</button>
                </div>
                <div class="cuoti-report-edit-list">
                  <div v-for="(finding, index) in editDraft.findings" :key="index" class="cuoti-report-finding-edit">
                    <div class="cuoti-report-finding-edit-head">
                      <span>主要发现</span>
                      <button class="cuoti-btn" type="button" @click="removeFinding(index)">移除</button>
                    </div>
                    <label class="cuoti-report-edit-field">
                      <span>标题</span>
                      <input v-model="finding.title" placeholder="发现标题">
                    </label>
                    <label class="cuoti-report-edit-field">
                      <span>说明</span>
                      <textarea v-model="finding.detail" rows="3" placeholder="具体说明"></textarea>
                    </label>
                    <label class="cuoti-report-edit-field">
                      <span>证据（每行一条）</span>
                      <textarea v-model="finding.evidence" rows="3" placeholder="支撑这个发现的证据"></textarea>
                    </label>
                  </div>
                  <div v-if="!editDraft.findings.length" class="report-edit-empty">还没有主要发现，可以点“+ 添加发现”。</div>
                </div>
              </section>
              <label class="cuoti-report-edit-field">
                <span>建议（每行一条）</span>
                <textarea v-model="editDraft.suggestions" rows="5" placeholder="给老师 / 学生的可执行建议"></textarea>
              </label>
              <label class="cuoti-report-edit-field">
                <span>下一步（每行一条）</span>
                <textarea v-model="editDraft.nextSteps" rows="5" placeholder="接下来要做什么"></textarea>
              </label>
              <label class="cuoti-report-edit-field">
                <span>不确定的点（每行一条）</span>
                <textarea v-model="editDraft.unclear" rows="4" placeholder="样本不足或无法判断的地方"></textarea>
              </label>
            </div>
            <footer class="cuoti-report-edit-footer">
              <button class="cuoti-btn" type="button" @click="editorOpen = false">取消</button>
              <button class="cuoti-btn cuoti-primary" type="submit">应用修改</button>
            </footer>
          </form>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.report-topline {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.report-topline .cuoti-history-tip { flex: 1 1 480px; margin-bottom: 0; }
.report-topline .cuoti-btn { flex: none; }

.report-ai-box {
  margin-top: 14px;
  padding: 12px 13px;
  border: 1px solid var(--cuoti-border);
  border-radius: 12px;
  background: var(--cuoti-surface-2);
}
.report-ai-box-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 9px;
}
.report-ai-box-head b { font-size: 12px; }
.report-ai-box-head span {
  min-width: 0;
  color: var(--cuoti-muted);
  font-size: 11px;
  text-align: right;
  overflow-wrap: anywhere;
}
.report-ai-warning {
  margin-bottom: 9px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--cuoti-amber) 40%, var(--cuoti-border));
  border-radius: 9px;
  background: color-mix(in srgb, var(--cuoti-amber) 8%, var(--cuoti-surface));
  color: var(--cuoti-text);
  font-size: 12px;
  line-height: 1.65;
}
.report-ai-warning[data-error="true"] {
  border-color: color-mix(in srgb, var(--cuoti-danger) 35%, var(--cuoti-border));
  background: var(--cuoti-danger-soft);
}
.report-ai-warning a {
  margin-left: 6px;
  color: var(--cuoti-accent);
  font-weight: 600;
}
.report-ai-warning .cuoti-btn { margin-left: 6px; }
.report-ai-selects {
  display: grid;
  gap: 8px;
}
.report-ai-selects .cuoti-report-field select { background: var(--cuoti-surface); }
.report-ai-details { margin-top: 9px; }
.report-ai-details summary { color: var(--cuoti-muted); font-size: 11px; cursor: pointer; }
.report-ai-details pre {
  margin: 7px 0 0;
  max-height: 220px;
  overflow: auto;
  padding: 9px 10px;
  border: 1px solid var(--cuoti-border);
  border-radius: 9px;
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  font-size: 11px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.report-card-empty {
  padding: 20px 12px;
  color: var(--cuoti-muted);
  font-size: 12px;
  text-align: center;
}

.report-send-summary {
  margin-top: 14px;
  padding: 12px 13px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 22%, var(--cuoti-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--cuoti-accent) 4%, var(--cuoti-surface));
}
.report-send-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.report-send-head b { font-size: 12px; }
.report-send-head span { color: var(--cuoti-muted); font-size: 11px; text-align: right; }
.report-send-facts {
  display: grid;
  gap: 5px;
  font-size: 12px;
  line-height: 1.6;
}
.report-send-facts span { display: flex; gap: 8px; align-items: baseline; }
.report-send-facts em {
  flex: none;
  width: 54px;
  color: var(--cuoti-muted);
  font-style: normal;
  font-size: 11px;
}

.report-generating {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 28%, var(--cuoti-border));
  border-radius: 10px;
  background: color-mix(in srgb, var(--cuoti-accent) 6%, var(--cuoti-surface));
  color: var(--cuoti-text);
  font-size: 13px;
}
.report-edit-empty {
  padding: 10px 12px;
  border: 1px dashed var(--cuoti-border);
  border-radius: 10px;
  color: var(--cuoti-muted);
  font-size: 12px;
  text-align: center;
}
</style>
