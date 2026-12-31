<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import AiDraftPanel from '../components/intake/AiDraftPanel.vue'
import NewStudentDialog from '../components/intake/NewStudentDialog.vue'
import SimilarAnalysisPanel from '../components/intake/SimilarAnalysisPanel.vue'
import { askAiRun } from '../lib/ai-run'
import StudentPicker from '../components/intake/StudentPicker.vue'
import {
  DEFAULT_CAUSES, DEFAULT_DIFFICULTIES, DEFAULT_STATUSES, MAX_IMAGE_BYTES,
  collectStudents, collectWrongCards, errorText, intakeTopics, normalizeTags, prepareIntakeImage, todayLabel,
} from '../lib/intake'
import type {
  IntakeDraft, IntakeImagePayload, IntakeKind, IntakeStep, SavedWrongCard,
  SimilarAnalyzeResponse, SimilarSaveResponse, StudentCreated, Taxonomy, TaxonomyTopic,
} from '../lib/intake'
import type { BankCard, DashboardData, StudentSummary } from '../types'

// ===== 路由：/intake?kind=wrong|similar（&path= 预选来源错题）=====
const route = useRoute()
const router = useRouter()
const kind = computed<IntakeKind>(() => (route.query.kind === 'similar' ? 'similar' : 'wrong'))
const isSimilar = computed(() => kind.value === 'similar')

function switchKind(next: IntakeKind) {
  if (next === kind.value) return
  void router.replace({ query: { ...route.query, kind: next } })
}

// ===== 基础数据：学生（dashboard）与分类大纲（taxonomy）=====
const dashboard = ref<DashboardData | null>(null)
const taxonomy = ref<Taxonomy | null>(null)
const loading = ref(true)
const dashboardError = ref('')
const taxonomyError = ref('')
const notice = ref('')

const students = computed<StudentSummary[]>(() => collectStudents(dashboard.value))
const wrongCards = computed<BankCard[]>(() => collectWrongCards(dashboard.value))
const causes = computed<string[]>(() => (taxonomy.value?.causes?.length ? taxonomy.value.causes : DEFAULT_CAUSES))
const difficulties = computed<string[]>(() => (taxonomy.value?.difficulty?.length ? taxonomy.value.difficulty : DEFAULT_DIFFICULTIES))
const statusOptions = computed<string[]>(() => {
  const list = taxonomy.value?.statuses?.length ? taxonomy.value.statuses : DEFAULT_STATUSES
  return list.includes('待分析') && list.includes('已分析') ? list : DEFAULT_STATUSES
})

async function loadDashboard() {
  dashboardError.value = ''
  try {
    dashboard.value = await apiGet<DashboardData>('/api/dashboard')
  } catch (cause) {
    dashboardError.value = errorText(cause, '加载学生列表失败')
  }
}

async function loadTaxonomy() {
  taxonomyError.value = ''
  try {
    taxonomy.value = await apiGet<Taxonomy>('/api/taxonomy')
  } catch (cause) {
    taxonomyError.value = errorText(cause, '加载分类数据失败')
  }
}

async function reloadAll() {
  loading.value = true
  await Promise.all([loadDashboard(), loadTaxonomy()])
  loading.value = false
  ensureWrongStudent()
}

onMounted(reloadAll)

// 如果选中学生已不在列表里（被删除）或尚未选择，回退到第一位学生；通用/不指定时清空。
function ensureWrongStudent() {
  if (dashboardError.value) return
  const list = students.value
  if (!list.length) return
  if (!wrongForm.student || !list.some(student => student.name === wrongForm.student)) {
    wrongForm.student = list[0]?.name || ''
  }
  if (similarForm.student && !list.some(student => student.name === similarForm.student)) {
    similarForm.student = ''
    similarForm.topicId = ''
    similarForm.topicName = ''
    similarForm.point = ''
  }
}

// ===== 新增学生 =====
const newStudentOpen = ref(false)
const pickerResetToken = ref(0)
const newStudentGrade = computed(() => (isSimilar.value ? similarStudent.value?.grade : wrongStudent.value?.grade) || '七上')

async function onStudentCreated(student: StudentCreated) {
  const name = String(student?.name || '').trim()
  newStudentOpen.value = false
  pickerResetToken.value += 1
  await loadDashboard()
  if (name) {
    if (isSimilar.value) {
      similarForm.student = name
      similarForm.topicId = ''
      similarForm.topicName = ''
      similarForm.point = ''
    } else {
      wrongForm.student = name
      wrongForm.topicId = ''
      wrongForm.topicName = ''
      wrongForm.point = ''
    }
    notice.value = `已创建学生「${name}」并选中，可以开始录入。`
  }
  ensureWrongStudent()
}

// ===== 错题录入表单 =====
const wrongForm = reactive({
  student: '',
  question: '',
  myAnswer: '',
  correctAnswer: '',
  source: '',
  image: '',
  answerImage: '',
  topicId: '',
  topicName: '',
  customTopic: '',
  point: '',
  cause: '',
  difficulty: '中',
  status: '待分析',
  tags: '',
  notes: '',
  analysis: '',
  steps: [] as IntakeStep[],
})

const wrongError = ref('')
const wrongSaving = ref(false)
const wrongAnalyzing = ref(false)
const wrongSaved = ref<SavedWrongCard | null>(null)
const wrongDraft = ref<IntakeDraft | null>(null)
const wrongDraftModel = ref('')
const wrongAnalyzed = ref<'ai' | 'local' | null>(null)
const wrongToday = todayLabel()

const wrongStudent = computed<StudentSummary | null>(() => students.value.find(student => student.name === wrongForm.student) || null)
const wrongTopics = computed<TaxonomyTopic[]>(() => intakeTopics(taxonomy.value, wrongStudent.value))
const wrongPoints = computed<string[]>(() => wrongTopics.value.find(topic => topic.id === wrongForm.topicId)?.points || [])
const wrongPointOptions = computed<string[]>(() => {
  const list = [...wrongPoints.value]
  if (wrongForm.point && !list.includes(wrongForm.point)) list.unshift(wrongForm.point)
  return list
})
const wrongCauseOptions = computed<string[]>(() => {
  const list = [...causes.value]
  if (wrongForm.cause && !list.includes(wrongForm.cause)) list.unshift(wrongForm.cause)
  return list
})
const wrongDifficultyOptions = computed<string[]>(() => {
  const list = [...difficulties.value]
  if (wrongForm.difficulty && !list.includes(wrongForm.difficulty)) list.unshift(wrongForm.difficulty)
  return list
})
const wrongStatusOptions = computed<string[]>(() => {
  const list = [...statusOptions.value]
  if (wrongForm.status && !list.includes(wrongForm.status)) list.unshift(wrongForm.status)
  return list
})
const wrongTags = computed<string[]>(() => normalizeTags(wrongForm.tags))
const wrongTopicPreview = computed(() => wrongForm.customTopic.trim() || wrongForm.topicName || '待分类')
const wrongAnalysisBadge = computed(() => {
  if (wrongAnalyzed.value === 'ai') return '多模态 AI 分析'
  if (wrongAnalyzed.value === 'local') return '规则分析'
  return ''
})
const wrongStepsForDisplay = computed<IntakeStep[]>(() => wrongForm.steps
  .filter(step => String(step.title || '').trim() || String(step.detail || '').trim()))

function onWrongStudentChange(name: string) {
  if (wrongForm.student === name) return
  wrongForm.student = name
  wrongForm.topicId = ''
  wrongForm.topicName = ''
  wrongForm.point = ''
  wrongError.value = ''
}

function onWrongTopicChange() {
  const topic = wrongTopics.value.find(item => item.id === wrongForm.topicId) || null
  wrongForm.topicName = topic?.name || ''
  wrongForm.point = topic?.points?.[0] || ''
}

function clearWrongFields() {
  wrongForm.question = ''
  wrongForm.myAnswer = ''
  wrongForm.correctAnswer = ''
  wrongForm.source = ''
  wrongForm.image = ''
  wrongForm.answerImage = ''
  wrongForm.topicId = ''
  wrongForm.topicName = ''
  wrongForm.customTopic = ''
  wrongForm.point = ''
  wrongForm.cause = ''
  wrongForm.difficulty = '中'
  wrongForm.status = '待分析'
  wrongForm.tags = ''
  wrongForm.notes = ''
  wrongForm.analysis = ''
  wrongForm.steps = []
  wrongError.value = ''
  wrongDraft.value = null
  wrongDraftModel.value = ''
  wrongAnalyzed.value = null
}

function resetWrongForm() {
  clearWrongFields()
  wrongSaved.value = null
}

function addWrongStep() {
  wrongForm.steps.push({ title: '', detail: '' })
}

function removeWrongStep(index: number) {
  wrongForm.steps.splice(index, 1)
}

function moveWrongStep(index: number, offset: number) {
  const target = index + offset
  if (target < 0 || target >= wrongForm.steps.length) return
  const [step] = wrongForm.steps.splice(index, 1)
  if (step) wrongForm.steps.splice(target, 0, step)
}

// ===== 同类型题（手动录入）表单 =====
const similarForm = reactive({
  student: '',
  question: '',
  answer: '',
  source: '',
  image: '',
  answerImage: '',
  topicId: '',
  topicName: '',
  customTopic: '',
  point: '',
  difficulty: '中',
  status: '待分析',
  tags: '',
  notes: '',
  analysis: '',
})

const similarError = ref('')
const similarSaving = ref(false)
const similarAnalyzing = ref(false)
const similarSaved = ref<{ path: string; created: number; merged: number } | null>(null)
const similarDraft = ref<IntakeDraft | null>(null)
const similarDraftModel = ref('')
const similarAnalyzed = ref(false)
const similarStatusTouched = ref(false)
const similarAnalyzePath = ref('')
const similarSourcePath = ref(String(route.query.path || ''))

const similarStudent = computed<StudentSummary | null>(() => students.value.find(student => student.name === similarForm.student) || null)
const similarTopics = computed<TaxonomyTopic[]>(() => intakeTopics(taxonomy.value, similarStudent.value))
const similarPoints = computed<string[]>(() => similarTopics.value.find(topic => topic.id === similarForm.topicId)?.points || [])
const similarPointOptions = computed<string[]>(() => {
  const list = [...similarPoints.value]
  if (similarForm.point && !list.includes(similarForm.point)) list.unshift(similarForm.point)
  return list
})
const similarDifficultyOptions = computed<string[]>(() => {
  const list = [...difficulties.value]
  if (similarForm.difficulty && !list.includes(similarForm.difficulty)) list.unshift(similarForm.difficulty)
  return list
})
const similarStatusOptions = computed<string[]>(() => {
  const list = [...statusOptions.value]
  if (similarForm.status && !list.includes(similarForm.status)) list.unshift(similarForm.status)
  return list
})
const similarTags = computed<string[]>(() => normalizeTags(similarForm.tags))
const similarTopicPreview = computed(() => similarForm.customTopic.trim() || similarForm.topicName || '待分类')
const similarStudentLabel = computed(() => similarStudent.value?.name || '通用')
const similarAnalysisBadge = computed(() => (similarAnalyzed.value ? '多模态 AI 分析' : ''))
const similarSourceCard = computed<BankCard | null>(() => wrongCards.value.find(card => String(card.relPath || '') === similarSourcePath.value) || null)

// 旧版类似：手写答案/解析或完成分析后，默认状态自动变为“已分析”；用户手动改过状态后不再自动覆盖。
watch(
  () => [similarForm.answer, similarForm.analysis, similarAnalyzed.value] as const,
  () => {
    if (similarStatusTouched.value) return
    const hasContent = similarAnalyzed.value || Boolean(similarForm.answer.trim()) || Boolean(similarForm.analysis.trim())
    similarForm.status = hasContent ? '已分析' : '待分析'
  },
)

function onSimilarStudentChange(name: string) {
  if (similarForm.student === name) return
  similarForm.student = name
  similarForm.topicId = ''
  similarForm.topicName = ''
  similarForm.point = ''
  similarError.value = ''
}

function onSimilarTopicChange() {
  const topic = similarTopics.value.find(item => item.id === similarForm.topicId) || null
  similarForm.topicName = topic?.name || ''
  similarForm.point = topic?.points?.[0] || ''
}

function clearSimilarFields() {
  similarForm.question = ''
  similarForm.answer = ''
  similarForm.source = ''
  similarForm.image = ''
  similarForm.answerImage = ''
  similarForm.topicId = ''
  similarForm.topicName = ''
  similarForm.customTopic = ''
  similarForm.point = ''
  similarForm.difficulty = '中'
  similarForm.status = '待分析'
  similarForm.tags = ''
  similarForm.notes = ''
  similarForm.analysis = ''
  similarError.value = ''
  similarDraft.value = null
  similarDraftModel.value = ''
  similarAnalyzed.value = false
  similarStatusTouched.value = false
}

function resetSimilarForm() {
  clearSimilarFields()
  similarSaved.value = null
}

// ===== 图片上传：FileReader 转 data URL，>5MB 拒绝，>1.2MB 压缩（旧版规则）=====
async function handleImageFile(event: Event, formKind: 'wrong' | 'similar', which: 'image' | 'answerImage') {
  const input = event.target as HTMLInputElement
  const file = input.files && input.files[0]
  if (!file) return
  const form = formKind === 'wrong' ? wrongForm : similarForm
  const error = formKind === 'wrong' ? wrongError : similarError
  if (file.size > MAX_IMAGE_BYTES) {
    error.value = '图片太大，最大 5MB'
    input.value = ''
    return
  }
  try {
    const dataUrl = await prepareIntakeImage(file)
    form[which] = dataUrl
    error.value = ''
  } catch (cause) {
    error.value = errorText(cause, '读取图片失败')
  } finally {
    input.value = ''
  }
}

// ===== 标签输入：失焦时按旧版规则规范化（每标签≤7字、去重、最多20个）=====
function normalizeTagField(form: { tags: string }) {
  const normalized = normalizeTags(form.tags)
  const joined = normalized.join('，')
  if (form.tags !== joined) form.tags = joined
}

// ===== 错题：AI 分析（POST /api/analyze）=====
async function analyzeWrong() {
  if (wrongAnalyzing.value || wrongSaving.value) return
  const question = wrongForm.question.trim()
  if (!question && !wrongForm.image) {
    wrongError.value = '先填原题，或上传一张题目图片'
    return
  }
  const options = await askAiRun({
    scenario: 'intake',
    title: 'AI 分析错题',
    description: '把当前题目发送给模型，分析结果先填入草稿；确认无误后再保存到题库。',
    confirmLabel: '开始分析',
    fallbackLabel: '用本地规则分析',
  })
  if (!options) return
  wrongAnalyzing.value = true
  wrongError.value = ''
  try {
    const data = await apiSend<IntakeDraft>('POST', '/api/analyze', {
      student: wrongForm.student,
      grade: wrongStudent.value?.grade || '',
      question,
      answer: wrongForm.myAnswer,
      source: wrongForm.source,
      image: wrongForm.image,
      answerImage: wrongForm.answerImage,
      promptOverride: options.promptOverride,
      configId: options.configId,
      standardId: options.standardId,
    })
    if (!data || typeof data !== 'object') throw new Error('模型没有返回可用的分析结果')
    const draft: IntakeDraft = { ...data }
    draft.question = pickText(draft.question, question)
    draft.answer = pickText(draft.answer, wrongForm.correctAnswer)
    draft.analysis = pickText(draft.analysis, wrongForm.analysis)
    draft.steps = Array.isArray(draft.steps)
      ? draft.steps.map(step => ({ title: String(step?.title || ''), detail: String(step?.detail || '') }))
      : []
    wrongDraft.value = draft
    wrongDraftModel.value = ''
  } catch (cause) {
    wrongError.value = errorText(cause, 'AI 分析失败')
  } finally {
    wrongAnalyzing.value = false
  }
}

function pickText(value: unknown, fallback: string): string {
  const text = String(value || '')
  return text || fallback || ''
}

function applyWrongDraft(draft: IntakeDraft) {
  if (draft.question) wrongForm.question = String(draft.question)
  const topicName = String(draft.topic || '').trim()
  const matched = (taxonomy.value?.topics || []).find(topic => topic.name === topicName) || null
  wrongForm.topicName = topicName
  wrongForm.topicId = matched?.id || String(draft.topic_id || draft.topicId || '')
  wrongForm.point = String(draft.point || '')
  wrongForm.cause = String(draft.cause || '')
  const draftDifficulty = String(draft.difficulty || '')
  wrongForm.difficulty = difficulties.value.includes(draftDifficulty) ? draftDifficulty : '中'
  wrongForm.steps = Array.isArray(draft.steps)
    ? draft.steps.map(step => ({ title: String(step?.title || ''), detail: String(step?.detail || '') }))
    : []
  if (draft.answer) wrongForm.correctAnswer = String(draft.answer)
  if (draft.analysis) wrongForm.analysis = String(draft.analysis)
  wrongForm.status = '已分析'
  wrongAnalyzed.value = String(draft.mode || '') === 'local' ? 'local' : 'ai'
  wrongError.value = ''
  wrongDraft.value = null
}

// ===== 错题：保存（POST /api/cards）=====
async function saveWrong() {
  if (wrongSaving.value || wrongAnalyzing.value) return
  const question = wrongForm.question.trim()
  if (!question && !wrongForm.image) {
    wrongError.value = '先填原题，或上传一张题目图片'
    return
  }
  if (!wrongForm.student) {
    wrongError.value = '先选择学生，或新增一个学生'
    return
  }
  const student = wrongStudent.value
  wrongSaving.value = true
  wrongError.value = ''
  notice.value = ''
  try {
    const customTopic = wrongForm.customTopic.trim()
    const saved = await apiSend<SavedWrongCard>('POST', '/api/cards', {
      student: wrongForm.student,
      grade: student?.grade || '',
      question,
      myAnswer: wrongForm.myAnswer,
      correctAnswer: wrongForm.correctAnswer,
      source: wrongForm.source || '手动录入',
      image: wrongForm.image,
      answerImage: wrongForm.answerImage,
      topic_id: customTopic ? '' : wrongForm.topicId,
      topic: customTopic || wrongForm.topicName || '未分类',
      point: wrongForm.point,
      cause: wrongForm.cause,
      difficulty: wrongForm.difficulty,
      analysis: wrongForm.analysis,
      steps: wrongForm.steps.filter(step => String(step.title || '').trim() || String(step.detail || '').trim()),
      tags: wrongTags.value,
      notes: wrongForm.notes,
      status: wrongForm.status,
    })
    clearWrongFields()
    wrongSaved.value = saved || {}
    await loadDashboard()
    ensureWrongStudent()
  } catch (cause) {
    wrongError.value = errorText(cause, '保存错题失败')
  } finally {
    wrongSaving.value = false
  }
}

// ===== 同类型题：手动草稿分析（POST /api/similar/analyze，draft 模式）=====
async function analyzeSimilarDraft() {
  if (similarAnalyzing.value || similarSaving.value) return
  const question = similarForm.question.trim()
  if (!question && !similarForm.image) {
    similarError.value = '先填原题，或上传一张题目图片'
    return
  }
  const options = await askAiRun({
    scenario: 'similar_analysis',
    title: 'AI 分析同类型题',
    description: '对当前同类型题生成解题思路与答案；分析结果会先作为草稿显示，确认后再保存。',
    confirmLabel: '开始分析',
  })
  if (!options) return
  similarAnalyzing.value = true
  similarError.value = ''
  try {
    const customTopic = similarForm.customTopic.trim()
    const data = await apiSend<SimilarAnalyzeResponse>('POST', '/api/similar/analyze', {
      question,
      answer: similarForm.answer,
      image: similarForm.image,
      grade: similarStudent.value?.grade || '',
      topic: customTopic || similarForm.topicName || '未分类',
      topicId: customTopic ? '' : similarForm.topicId,
      point: similarForm.point,
      source: similarForm.source || '手动录入',
      tags: similarTags.value,
      promptOverride: options.promptOverride,
      configId: options.configId,
      standardId: options.standardId,
    })
    const analysis = data?.analysis || {}
    if (!analysis.answer && !analysis.analysis) throw new Error('模型没有返回可用的题目分析')
    const unclear = Array.isArray(analysis.unclear)
      ? analysis.unclear.map(item => String(item || ''))
      : analysis.unclear ? [String(analysis.unclear)] : []
    const draft: IntakeDraft = {
      mode: 'ai',
      question: String(analysis.question || question || ''),
      answer: String(analysis.answer || ''),
      analysis: String(analysis.analysis || ''),
      unclear,
      model: String(data?.model || ''),
    }
    similarDraft.value = draft
    similarDraftModel.value = String(data?.model || '')
  } catch (cause) {
    similarError.value = errorText(cause, '同类型题分析失败')
  } finally {
    similarAnalyzing.value = false
  }
}

function applySimilarDraft(draft: IntakeDraft) {
  if (draft.question) similarForm.question = String(draft.question)
  if (draft.answer) similarForm.answer = String(draft.answer)
  if (draft.analysis) similarForm.analysis = String(draft.analysis)
  similarAnalyzed.value = true
  similarStatusTouched.value = false
  similarForm.status = '已分析'
  similarError.value = ''
  similarDraft.value = null
}

// ===== 同类型题：手动草稿保存（POST /api/similar/save）=====
async function saveSimilarManual() {
  if (similarSaving.value || similarAnalyzing.value) return
  const question = similarForm.question.trim()
  if (!question && !similarForm.image) {
    similarError.value = '先填原题，或上传一张题目图片'
    return
  }
  const student = similarStudent.value
  const customTopic = similarForm.customTopic.trim()
  similarSaving.value = true
  similarError.value = ''
  notice.value = ''
  try {
    const images: IntakeImagePayload[] = []
    if (similarForm.image) images.push({ name: '题目图片 1', path: similarForm.image, role: 'question' })
    if (similarForm.answerImage) images.push({ name: '解答图片 1', path: similarForm.answerImage, role: 'solution' })
    const hasContent = similarStatusTouched.value
      ? similarForm.status === '已分析'
      : similarAnalyzed.value || Boolean(similarForm.answer.trim()) || Boolean(similarForm.analysis.trim())
    const payload: Record<string, unknown> = {
      student: similarForm.student || '',
      grade: student?.grade || '',
      items: [{
        question,
        answer: similarForm.answer,
        analysis: similarForm.analysis,
        topic: customTopic || similarForm.topicName || '未分类',
        topicId: customTopic ? '' : similarForm.topicId,
        point: similarForm.point,
        difficulty: similarForm.difficulty,
        source: similarForm.source || '手动录入',
        tags: similarTags.value,
        notes: similarForm.notes,
        images,
        relatedWrongIds: [],
        status: hasContent ? '已分析' : '待分析',
      }],
    }
    // 若在“AI 找同类型题”里选了来源错题，手动录入也自动关联它（后端会并入 relatedWrongIds 并补年级）。
    if (similarSourceCard.value) payload.sourcePath = similarSourcePath.value
    const result = await apiSend<SimilarSaveResponse>('POST', '/api/similar/save', payload)
    const first = result?.items?.[0]
    similarSaved.value = {
      path: String(first?.relPath || first?.id || ''),
      created: Number(result?.created || 0),
      merged: Number(result?.merged || 0),
    }
    clearSimilarFields()
    await loadDashboard()
    ensureWrongStudent()
  } catch (cause) {
    similarError.value = errorText(cause, '保存同类型题失败')
  } finally {
    similarSaving.value = false
  }
}

async function onSimilarChanged() {
  await loadDashboard()
  ensureWrongStudent()
}

// ===== kind 切换（如果外层没有按 fullPath 重建视图，这里负责复位）=====
watch(kind, () => {
  notice.value = ''
  clearWrongFields()
  wrongSaved.value = null
  clearSimilarFields()
  similarSaved.value = null
  similarAnalyzePath.value = ''
  similarSourcePath.value = String(route.query.path || '')
  pickerResetToken.value += 1
  ensureWrongStudent()
})
</script>

<template>
  <div class="v2-view intake-view" data-testid="intake-view" :data-kind="kind">
    <div v-if="notice" class="v2-message intake-notice-line" role="status">{{ notice }}</div>

    <div v-if="loading" class="cuoti-loading" role="status">正在读取学生与分类数据…</div>
    <template v-else>
      <div v-if="taxonomyError" class="v2-error" role="alert">
        {{ taxonomyError }}
        <button class="cuoti-btn v2-btn-sm" type="button" @click="reloadAll">重试</button>
      </div>
      <div v-if="dashboardError" class="v2-error" role="alert">
        {{ dashboardError }}
        <button class="cuoti-btn v2-btn-sm" type="button" @click="reloadAll">重试</button>
      </div>

      <template v-if="!taxonomyError">
        <!-- ================= 错题录入 ================= -->
        <template v-if="!isSimilar">
          <div v-if="!students.length && !dashboardError" class="intake-notice">
            <span>还没有学生档案。错题必须归属一位学生，请先新增学生（也可以先到「学生」页管理）。</span>
            <button class="cuoti-btn v2-btn-sm" type="button" @click="newStudentOpen = true">+ 新增学生</button>
          </div>

          <div v-if="wrongSaved" class="cuoti-intake-success" role="status">
            <div>
              <b>已保存到错题本</b>
              <span>{{ wrongSaved.path || '' }}</span>
              <span v-if="wrongSaved.date">日期：{{ wrongSaved.date }}</span>
            </div>
            <div class="intake-success-actions">
              <button class="cuoti-btn v2-btn-sm" type="button" @click="wrongSaved = null">继续录入</button>
              <RouterLink class="cuoti-btn cuoti-primary v2-btn-sm" to="/students">查看错题</RouterLink>
            </div>
          </div>

          <div class="cuoti-intake-layout">
            <section class="cuoti-intake-panel">
              <div class="cuoti-intake-section-title">
                <span>01</span><b>题目</b><small>学生 · 原题或题图</small>
              </div>

              <StudentPicker
                :students="students"
                :model-value="wrongForm.student"
                :reset-token="pickerResetToken"
                @update:model-value="onWrongStudentChange"
                @create="newStudentOpen = true"
              />

              <label class="cuoti-intake-field">
                <span>原题 / 图片 <em>至少填一项</em></span>
                <textarea
                  v-model="wrongForm.question"
                  rows="6"
                  placeholder="把题目粘进来；也可以只上传图片直接保存，需要分析时再点下方按钮"
                ></textarea>
              </label>

              <div class="cuoti-intake-uploads">
                <label class="cuoti-intake-dropzone">
                  <input type="file" accept="image/*" @change="handleImageFile($event, 'wrong', 'image')">
                  <span class="cuoti-drop-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7.5 8.5 12 4l4.5 4.5" /><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>
                  </span>
                  <span class="cuoti-drop-copy"><b>添加题图</b><small>题目原图，最大 5MB</small></span>
                </label>
                <label class="cuoti-intake-dropzone">
                  <input type="file" accept="image/*" @change="handleImageFile($event, 'wrong', 'answerImage')">
                  <span class="cuoti-drop-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 0 1 2.8 2.8L9 18.8 6 20Z" /><path d="M13.5 8.5 16 11" /></svg>
                  </span>
                  <span class="cuoti-drop-copy"><b>学生错误答案</b><small>拍学生写的答案/草稿，最大 5MB</small></span>
                </label>
              </div>

              <div v-if="wrongForm.image || wrongForm.answerImage" class="cuoti-intake-uploads-preview">
                <div v-if="wrongForm.image" class="cuoti-intake-image">
                  <img :src="wrongForm.image" alt="题图预览">
                  <div><b>题图</b><button class="cuoti-btn" type="button" @click="wrongForm.image = ''">移除</button></div>
                </div>
                <div v-if="wrongForm.answerImage" class="cuoti-intake-image">
                  <img :src="wrongForm.answerImage" alt="学生错误答案预览">
                  <div><b>学生错误答案</b><button class="cuoti-btn" type="button" @click="wrongForm.answerImage = ''">移除</button></div>
                </div>
              </div>

              <div class="cuoti-intake-actions">
                <button class="cuoti-btn cuoti-primary" type="button" :disabled="wrongSaving || wrongAnalyzing" @click="saveWrong">
                  {{ wrongSaving ? '保存中…' : '直接录入' }}
                </button>
                <button class="cuoti-btn" type="button" :disabled="wrongAnalyzing || wrongSaving" @click="analyzeWrong">
                  {{ wrongAnalyzing ? '分析中…' : 'AI 分析并填入' }}
                </button>
                <button class="cuoti-btn" type="button" :disabled="wrongSaving || wrongAnalyzing" @click="resetWrongForm">清空</button>
                <span class="cuoti-intake-hint">{{ taxonomy?.aiEnabled ? '需要分析再点「AI 分析并填入」' : '直接录入，不需要先分析' }}</span>
              </div>
              <div v-if="wrongError" class="v2-error cuoti-intake-error" role="alert">{{ wrongError }}</div>

              <details class="cuoti-intake-more">
                <summary>更多信息（选填）<small>答案、分类、错因、解析</small></summary>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>来源</span>
                    <input v-model="wrongForm.source" placeholder="作业 / 单元测 / 拍照">
                  </label>
                  <label class="cuoti-intake-field">
                    <span>我的答案</span>
                    <textarea v-model="wrongForm.myAnswer" rows="2" placeholder="学生写错的答案"></textarea>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>正确答案 / 解析</span>
                    <textarea v-model="wrongForm.correctAnswer" rows="2" placeholder="可以先留空"></textarea>
                  </label>
                </div>

                <div class="cuoti-intake-section-title">
                  <span>02</span><b>分类</b>
                  <small>全部选填<span v-if="wrongAnalysisBadge"> · <span class="cuoti-intake-badge" :class="{ ai: wrongAnalyzed === 'ai' }">{{ wrongAnalysisBadge }}</span></span></small>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>专题</span>
                    <select v-model="wrongForm.topicId" @change="onWrongTopicChange">
                      <option value="">不分类也可以</option>
                      <option v-for="item in wrongTopics" :key="item.id" :value="item.id">{{ item.id }} · {{ item.name }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>自定义专题</span>
                    <input v-model="wrongForm.customTopic" placeholder="不在大纲里就自己写">
                  </label>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>知识点</span>
                    <select v-model="wrongForm.point">
                      <option value="">不填也可以</option>
                      <option v-for="item in wrongPointOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>错因</span>
                    <select v-model="wrongForm.cause">
                      <option value="">不填也可以</option>
                      <option v-for="item in wrongCauseOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>难度</span>
                    <select v-model="wrongForm.difficulty">
                      <option v-for="item in wrongDifficultyOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>状态</span>
                    <select v-model="wrongForm.status">
                      <option v-for="item in wrongStatusOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>标签 <em>每个最多 7 个字</em></span>
                    <input
                      v-model="wrongForm.tags"
                      placeholder="逗号分隔，例如：期中,易错"
                      title="每个标签最多 7 个字"
                      @blur="normalizeTagField(wrongForm)"
                    >
                    <span v-if="wrongTags.length" class="intake-tag-preview">
                      <span v-for="tag in wrongTags" :key="tag" class="cuoti-tag-chip">{{ tag }}</span>
                    </span>
                  </label>
                  <div class="cuoti-intake-field cuoti-intake-readonly">
                    <span>日期</span><b>{{ wrongToday }}</b>
                  </div>
                </div>
                <label class="cuoti-intake-field">
                  <span>解题思路</span>
                  <textarea v-model="wrongForm.analysis" rows="2" placeholder="分析后可以改，不写也能保存"></textarea>
                </label>
                <label class="cuoti-intake-field">
                  <span>补充备注</span>
                  <textarea v-model="wrongForm.notes" rows="2" placeholder="课堂表现、订正情况"></textarea>
                </label>

                <div class="intake-steps-editor">
                  <div class="intake-steps-head">
                    <b>分析过程（步骤）</b>
                    <button type="button" class="cuoti-btn v2-btn-sm" @click="addWrongStep">+ 添加步骤</button>
                  </div>
                  <p v-if="!wrongForm.steps.length" class="v2-hint">AI 分析会生成步骤；也可以手动添加，不填不影响保存。</p>
                  <div v-for="(step, index) in wrongForm.steps" :key="index" class="intake-step-row">
                    <div class="intake-step-fields">
                      <input v-model="step.title" class="v2-input" placeholder="步骤标题，例如 识别条件" aria-label="步骤标题">
                      <textarea v-model="step.detail" class="v2-input intake-step-detail" rows="2" placeholder="步骤详情" aria-label="步骤详情"></textarea>
                    </div>
                    <div class="intake-step-actions">
                      <button type="button" class="cuoti-btn v2-btn-sm" :disabled="index === 0" title="上移" aria-label="上移步骤" @click="moveWrongStep(index, -1)">↑</button>
                      <button type="button" class="cuoti-btn v2-btn-sm" :disabled="index === wrongForm.steps.length - 1" title="下移" aria-label="下移步骤" @click="moveWrongStep(index, 1)">↓</button>
                      <button type="button" class="cuoti-btn v2-btn-sm" @click="removeWrongStep(index)">删除</button>
                    </div>
                  </div>
                </div>
              </details>
            </section>

            <aside class="cuoti-intake-preview">
              <div class="cuoti-intake-preview-head">
                <span>预览</span>
                <small>{{ wrongStudent ? `${wrongStudent.name} · ${wrongStudent.grade}` : '未选学生' }}</small>
              </div>
              <div class="cuoti-intake-paper">
                <div class="cuoti-intake-paper-kicker">错题预览</div>
                <h2>{{ wrongTopicPreview }}</h2>
                <div class="cuoti-intake-paper-meta">{{ wrongStudent?.name || '学生' }}　·　{{ wrongForm.point || '知识点待定' }}　·　{{ wrongToday }}</div>
                <div class="cuoti-intake-paper-question">{{ wrongForm.question || '原题会显示在这里。' }}</div>
                <img v-if="wrongForm.image" class="cuoti-intake-paper-image" :src="wrongForm.image" alt="题图预览">
                <img v-if="wrongForm.answerImage" class="cuoti-intake-paper-image" :src="wrongForm.answerImage" alt="学生错误答案预览">
                <div class="cuoti-intake-paper-label">错因</div>
                <p>{{ wrongForm.cause || '分析后填写' }}</p>
                <div class="cuoti-intake-paper-label">解题思路</div>
                <p>{{ wrongForm.analysis || '分析后填写' }}</p>
                <div v-if="wrongStepsForDisplay.length" class="cuoti-intake-steps">
                  <div class="cuoti-intake-paper-label">分析过程</div>
                  <ol>
                    <li v-for="(step, index) in wrongStepsForDisplay" :key="index">
                      <b>{{ step.title || '步骤' }}</b><span>{{ step.detail || '' }}</span>
                    </li>
                  </ol>
                </div>
              </div>
              <div class="cuoti-intake-preview-foot">保存后写入 Mongo，并出现在错题列表里。</div>
            </aside>
          </div>
        </template>

        <!-- ================= 同类型题录入 ================= -->
        <template v-else>
          <div class="intake-ai-callout">
            <div>
              <b>想让 AI 帮你找同类型题？</b>
              <span>选一道错题作为来源，AI 生成候选题，确认后写入题库并自动关联来源错题。</span>
            </div>
            <RouterLink class="cuoti-btn cuoti-primary" to="/similar-find">去 AI 找同类型题</RouterLink>
          </div>

          <div v-if="similarSaved" class="cuoti-intake-success" role="status">
            <div>
              <b>已保存到题库</b>
              <span>{{ similarSaved.path || '' }}</span>
              <span v-if="similarSaved.created || similarSaved.merged">新增 {{ similarSaved.created }} 道 · 合并 {{ similarSaved.merged }} 道</span>
            </div>
            <div class="intake-success-actions">
              <button
                v-if="similarSaved.path"
                class="cuoti-btn v2-btn-sm"
                type="button"
                @click="similarAnalyzePath = similarSaved?.path || ''"
              >同类型题分析</button>
              <button class="cuoti-btn v2-btn-sm" type="button" @click="similarSaved = null">继续录入</button>
              <RouterLink class="cuoti-btn cuoti-primary v2-btn-sm" to="/bank">去题库</RouterLink>
            </div>
          </div>

          <div class="cuoti-intake-layout">
            <section class="cuoti-intake-panel">
              <div class="cuoti-intake-section-title">
                <span>01</span><b>题目</b><small>学生可选 · 原题或题图</small>
              </div>

              <StudentPicker
                :students="students"
                :model-value="similarForm.student"
                allow-generic
                :reset-token="pickerResetToken"
                @update:model-value="onSimilarStudentChange"
                @create="newStudentOpen = true"
              />

              <label class="cuoti-intake-field">
                <span>原题 / 图片 <em>至少填一项</em></span>
                <textarea
                  v-model="similarForm.question"
                  rows="6"
                  placeholder="把题目粘进来；也可以只上传图片直接保存，需要分析时再点下方按钮"
                ></textarea>
              </label>

              <div class="cuoti-intake-uploads">
                <label class="cuoti-intake-dropzone">
                  <input type="file" accept="image/*" @change="handleImageFile($event, 'similar', 'image')">
                  <span class="cuoti-drop-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7.5 8.5 12 4l4.5 4.5" /><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" /></svg>
                  </span>
                  <span class="cuoti-drop-copy"><b>添加题图</b><small>题目原图，最大 5MB</small></span>
                </label>
                <label class="cuoti-intake-dropzone">
                  <input type="file" accept="image/*" @change="handleImageFile($event, 'similar', 'answerImage')">
                  <span class="cuoti-drop-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 0 1 2.8 2.8L9 18.8 6 20Z" /><path d="M13.5 8.5 16 11" /></svg>
                  </span>
                  <span class="cuoti-drop-copy"><b>解答图片</b><small>答案或解析配图，最大 5MB</small></span>
                </label>
              </div>

              <div v-if="similarForm.image || similarForm.answerImage" class="cuoti-intake-uploads-preview">
                <div v-if="similarForm.image" class="cuoti-intake-image">
                  <img :src="similarForm.image" alt="题图预览">
                  <div><b>题图</b><button class="cuoti-btn" type="button" @click="similarForm.image = ''">移除</button></div>
                </div>
                <div v-if="similarForm.answerImage" class="cuoti-intake-image">
                  <img :src="similarForm.answerImage" alt="解答图片预览">
                  <div><b>解答图片</b><button class="cuoti-btn" type="button" @click="similarForm.answerImage = ''">移除</button></div>
                </div>
              </div>

              <div v-if="similarSourceCard" class="intake-assoc-note">
                保存时会自动关联来源错题：{{ similarSourceCard.studentName || similarSourceCard.student || '通用' }} · {{ similarSourceCard.topic || '未分类' }}
              </div>

              <div class="cuoti-intake-actions">
                <button class="cuoti-btn cuoti-primary" type="button" :disabled="similarSaving || similarAnalyzing" @click="saveSimilarManual">
                  {{ similarSaving ? '保存中…' : '直接录入' }}
                </button>
                <button class="cuoti-btn" type="button" :disabled="similarAnalyzing || similarSaving" @click="analyzeSimilarDraft">
                  {{ similarAnalyzing ? '分析中…' : 'AI 分析并填入' }}
                </button>
                <button class="cuoti-btn" type="button" :disabled="similarSaving || similarAnalyzing" @click="resetSimilarForm">清空</button>
                <span class="cuoti-intake-hint">可直接保存；想先要思路和答案，可以用 AI 分析并填入</span>
              </div>
              <div v-if="similarError" class="v2-error cuoti-intake-error" role="alert">{{ similarError }}</div>

              <details class="cuoti-intake-more">
                <summary>更多信息（选填）<small>答案、分类、解析</small></summary>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>来源</span>
                    <input v-model="similarForm.source" placeholder="作业 / 单元测 / AI 生成">
                  </label>
                  <label class="cuoti-intake-field">
                    <span>答案</span>
                    <textarea v-model="similarForm.answer" rows="2" placeholder="可以先留空，保存后再补"></textarea>
                  </label>
                </div>

                <div class="cuoti-intake-section-title">
                  <span>02</span><b>分类</b>
                  <small>全部选填<span v-if="similarAnalysisBadge"> · <span class="cuoti-intake-badge ai">{{ similarAnalysisBadge }}</span></span></small>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>专题</span>
                    <select v-model="similarForm.topicId" @change="onSimilarTopicChange">
                      <option value="">不分类也可以</option>
                      <option v-for="item in similarTopics" :key="item.id" :value="item.id">{{ item.id }} · {{ item.name }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>自定义专题</span>
                    <input v-model="similarForm.customTopic" placeholder="不在大纲里就自己写">
                  </label>
                </div>
                <div class="cuoti-intake-grid three">
                  <label class="cuoti-intake-field">
                    <span>知识点</span>
                    <select v-model="similarForm.point">
                      <option value="">不填也可以</option>
                      <option v-for="item in similarPointOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>难度</span>
                    <select v-model="similarForm.difficulty">
                      <option v-for="item in similarDifficultyOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                  <label class="cuoti-intake-field">
                    <span>状态</span>
                    <select v-model="similarForm.status" @change="similarStatusTouched = true">
                      <option v-for="item in similarStatusOptions" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                </div>
                <div class="cuoti-intake-grid two">
                  <label class="cuoti-intake-field">
                    <span>标签 <em>每个最多 7 个字</em></span>
                    <input
                      v-model="similarForm.tags"
                      placeholder="逗号分隔，例如：期中,易错"
                      title="每个标签最多 7 个字"
                      @blur="normalizeTagField(similarForm)"
                    >
                    <span v-if="similarTags.length" class="intake-tag-preview">
                      <span v-for="tag in similarTags" :key="tag" class="cuoti-tag-chip">{{ tag }}</span>
                    </span>
                  </label>
                  <div class="cuoti-intake-field cuoti-intake-readonly">
                    <span>日期</span><b>{{ todayLabel() }}</b>
                  </div>
                </div>
                <label class="cuoti-intake-field">
                  <span>解题思路</span>
                  <textarea v-model="similarForm.analysis" rows="2" placeholder="分析后可以改，不写也能保存"></textarea>
                </label>
                <label class="cuoti-intake-field">
                  <span>补充备注</span>
                  <textarea v-model="similarForm.notes" rows="2" placeholder="需要记的备注（选填）"></textarea>
                </label>
              </details>
            </section>

            <aside class="cuoti-intake-preview">
              <div class="cuoti-intake-preview-head">
                <span>预览</span>
                <small>{{ similarStudent ? `${similarStudent.name} · ${similarStudent.grade}` : '通用 · 不指定学生' }}</small>
              </div>
              <div class="cuoti-intake-paper">
                <div class="cuoti-intake-paper-kicker">同类型题预览</div>
                <h2>{{ similarTopicPreview }}</h2>
                <div class="cuoti-intake-paper-meta">{{ similarStudentLabel }}　·　{{ similarForm.point || '知识点待定' }}　·　{{ todayLabel() }}</div>
                <div class="cuoti-intake-paper-question">{{ similarForm.question || '原题会显示在这里。' }}</div>
                <img v-if="similarForm.image" class="cuoti-intake-paper-image" :src="similarForm.image" alt="题图预览">
                <img v-if="similarForm.answerImage" class="cuoti-intake-paper-image" :src="similarForm.answerImage" alt="解答图片预览">
                <div class="cuoti-intake-paper-label">答案</div>
                <p>{{ similarForm.answer || '保存后可补充' }}</p>
                <div class="cuoti-intake-paper-label">解题思路</div>
                <p>{{ similarForm.analysis || '分析后填写' }}</p>
              </div>
              <div class="cuoti-intake-preview-foot">保存后写入题库，类型为“同类型题”；学生和关联错题都可以不填。</div>
            </aside>
          </div>
        </template>
      </template>
    </template>

    <NewStudentDialog
      :open="newStudentOpen"
      :grades="taxonomy?.grades || []"
      :initial-grade="newStudentGrade"
      @close="newStudentOpen = false"
      @created="onStudentCreated"
    />

    <AiDraftPanel
      v-if="wrongDraft"
      :draft="wrongDraft"
      variant="wrong"
      :topics="taxonomy?.topics || []"
      :causes="causes"
      :difficulties="difficulties"
      :model="wrongDraftModel"
      @apply="applyWrongDraft"
      @dismiss="wrongDraft = null"
    />
    <AiDraftPanel
      v-if="similarDraft"
      :draft="similarDraft"
      variant="similar"
      :model="similarDraftModel"
      @apply="applySimilarDraft"
      @dismiss="similarDraft = null"
    />

    <SimilarAnalysisPanel
      v-if="similarAnalyzePath"
      :path="similarAnalyzePath"
      @close="similarAnalyzePath = ''"
      @changed="onSimilarChanged"
    />
  </div>
</template>

<style scoped>
.intake-view {
  min-width: 0;
}
.intake-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.intake-kicker {
  color: var(--cuoti-accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .12em;
}
.intake-heading h2 {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 700;
}
.intake-heading p {
  margin: 5px 0 0;
  color: var(--cuoti-muted);
  font-size: 12px;
  line-height: 1.6;
}
.intake-kind-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--cuoti-border);
  border-radius: 999px;
  background: var(--cuoti-surface-2);
}
.intake-kind-tab {
  height: 30px;
  padding: 0 16px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--cuoti-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.intake-kind-tab:hover {
  color: var(--cuoti-text);
}
.intake-kind-tab[data-active="true"] {
  border-color: var(--cuoti-border);
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--cuoti-text) 8%, transparent);
}
.intake-notice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 30%, var(--cuoti-border));
  border-radius: 11px;
  background: color-mix(in srgb, var(--cuoti-accent) 6%, var(--cuoti-surface));
  color: var(--cuoti-text);
  font-size: 12px;
  line-height: 1.6;
}
.intake-notice-line {
  margin: 0;
}
.intake-success-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.intake-tag-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}
.intake-assoc-note {
  margin: 0 0 10px;
  padding: 9px 12px;
  border: 1px dashed var(--cuoti-border-strong);
  border-radius: 10px;
  background: var(--cuoti-surface-2);
  color: var(--cuoti-muted);
  font-size: 12px;
  line-height: 1.6;
}
.intake-steps-editor {
  margin: 6px 0 12px;
  padding: 12px;
  border: 1px solid var(--cuoti-border);
  border-radius: 12px;
  background: var(--cuoti-surface-2);
}
.intake-steps-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.intake-steps-head b {
  font-size: 12.5px;
}
.intake-step-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px dashed var(--cuoti-border);
}
.intake-step-fields {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.intake-step-fields .v2-input {
  width: 100%;
}
.intake-step-detail {
  height: auto;
  padding: 7px 10px;
  line-height: 1.6;
  resize: vertical;
}
.intake-step-actions {
  display: flex;
  flex: none;
  gap: 4px;
}
@media (max-width: 760px) {
  .intake-head {
    align-items: flex-start;
    flex-direction: column;
  }
  .intake-kind-tabs {
    width: 100%;
  }
  .intake-kind-tab {
    flex: 1 1 50%;
  }
  .intake-step-row {
    flex-direction: column;
  }
  .intake-step-actions {
    align-self: flex-end;
  }
  .intake-success-actions {
    width: 100%;
  }
}

.intake-ai-callout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 12px 16px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 22%, var(--cuoti-border));
  border-radius: 14px;
  background: linear-gradient(90deg, color-mix(in srgb, var(--cuoti-accent) 8%, transparent), transparent 70%), var(--cuoti-surface);
}
.intake-ai-callout > div { display: grid; gap: 3px; min-width: 0; }
.intake-ai-callout b { color: var(--cuoti-text); font-size: 13px; }
.intake-ai-callout span { color: var(--cuoti-muted); font-size: 12px; line-height: 1.5; }
.intake-ai-callout .cuoti-btn { flex: none; }
</style>
