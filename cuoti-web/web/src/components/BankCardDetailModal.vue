<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { apiSend } from '../api/client'
import { askAiRun } from '../lib/ai-run'
import { askConfirm } from '../lib/confirm'
import { normalizeTagList } from '../lib/core/tags.js'
import { assetUrl, renderMarkdown } from '../lib/markdown'
import { DEFAULT_CAUSES } from '../lib/student-profiles'
import {
  CARD_DIFFICULTIES,
  CARD_STATUSES,
  adjustCardReview,
  buildAiCardBody,
  buildAiCompareFields,
  buildCardAnalysisPayload,
  buildCardEditDraft,
  buildCardEditPayload,
  cardTags,
  cardCauseText,
  difficultyKind,
  fetchCardDetail,
  imageUrl,
  isSimilarCard,
  mediaExtras,
  normalizeCardStatus,
  relatedWrongPath,
  reviewCountOf,
  similarPath,
  statusTone,
  updateCardFields,
} from '../lib/bank-card'
import type {
  AiCompareField,
  CardDetail,
  CardEditDraft,
  CardImage,
  RelatedWrong,
  SimilarAnalysis,
  SimilarAnalyzeResult,
  SimilarFindResult,
  SimilarItem,
  SimilarPreviewItem,
  SimilarSaveResult,
} from '../lib/bank-card'
import type { BankCard } from '../types'

const props = defineProps<{
  path: string
  navCards?: BankCard[]
  wrongCards?: BankCard[]
  causes?: string[]
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'changed'): void
}>()

interface AiCompareState {
  fields: Array<AiCompareField & { value: string }>
  body: string
  bodyOriginal: string
  append: boolean
  saving: boolean
  error: string
}

interface SimilarPreviewState {
  sourcePath: string
  items: SimilarPreviewItem[]
  selected: number[]
  editing: boolean
  saving: boolean
  error: string
  model: string
  sourceLabel: string
}

interface SimilarAnalysisDraft {
  question: string
  answer: string
  analysis: string
  unclear: string
}

interface SimilarAnalysisState {
  sourcePath: string
  analysis: SimilarAnalysis
  draft: SimilarAnalysisDraft
  editing: boolean
  saving: boolean
  error: string
  model: string
  sourceLabel: string
}

const currentPath = ref(props.path)
const loading = ref(true)
const error = ref('')
const detail = ref<CardDetail | null>(null)
const notice = ref('')
const noticeIsError = ref(false)
const navQuery = ref('')
let loadSeq = 0

const reviewCount = ref(0)
const reviewTarget = ref<number | string>(0)
const reviewBusy = ref(false)
const statusBusy = ref(false)

const editing = ref(false)
const editDraft = reactive<CardEditDraft>({
  topic: '',
  point: '',
  cause: '',
  difficulty: '中',
  status: '待分析',
  tags: '',
  body: '',
  relatedWrongIds: [],
})
const editError = ref('')
const editSaving = ref(false)

const lightbox = ref<{ src: string; alt: string } | null>(null)

const aiBusy = ref(false)
const aiError = ref('')
const aiCompare = ref<AiCompareState | null>(null)
const similarPreview = ref<SimilarPreviewState | null>(null)
const similarAnalysis = ref<SimilarAnalysisState | null>(null)

function flash(message: string, isError = false): void {
  notice.value = message
  noticeIsError.value = isError
}

function closeTransient(): void {
  editing.value = false
  editError.value = ''
  lightbox.value = null
  aiError.value = ''
  aiCompare.value = null
  similarPreview.value = null
  similarAnalysis.value = null
  notice.value = ''
  noticeIsError.value = false
}

async function loadDetail(options: { initial?: boolean } = {}): Promise<boolean> {
  const seq = ++loadSeq
  const path = currentPath.value
  if (options.initial) {
    loading.value = true
    error.value = ''
    closeTransient()
  }
  try {
    const result = await fetchCardDetail(path)
    if (seq !== loadSeq || currentPath.value !== path) return false
    detail.value = result
    reviewCount.value = reviewCountOf(result)
    reviewTarget.value = reviewCount.value
    error.value = ''
    return true
  } catch (cause) {
    if (seq !== loadSeq || currentPath.value !== path) return false
    if (options.initial || !detail.value) {
      detail.value = null
      error.value = (cause as Error).message || '题卡读取失败'
    } else {
      flash(`刷新题卡失败：${(cause as Error).message || String(cause)}`, true)
    }
    return false
  } finally {
    if (seq === loadSeq && options.initial) loading.value = false
  }
}

watch(() => props.path, value => {
  if (value && value !== currentPath.value) {
    currentPath.value = value
    navQuery.value = ''
  }
})
watch(currentPath, () => { void loadDetail({ initial: true }) })
onMounted(() => { void loadDetail({ initial: true }) })

// ------------------------------------------------------------------ 题卡导航

function navStudent(card: BankCard): string {
  return isSimilarCard(card) ? String(card.student || '通用') : String(card.studentName || card.student || '通用')
}

const navList = computed(() => {
  const q = navQuery.value.trim().toLowerCase()
  return (props.navCards || []).filter(card => {
    if (!q) return true
    return [
      navStudent(card), card.topic, card.point, card.cause, card.date, card.status, card.source,
      ...(Array.isArray(card.tags) ? card.tags : []),
    ].filter(Boolean).join(' ').toLowerCase().includes(q)
  })
})
const navIndex = computed(() => navList.value.findIndex(card => String(card.relPath || '') === currentPath.value))
const navGroups = computed(() => {
  const groups: Array<{ date: string; cards: BankCard[] }> = []
  for (const card of navList.value) {
    const date = String(card.date || '')
    let group = groups[groups.length - 1]
    if (!group || group.date !== date) {
      group = { date, cards: [] }
      groups.push(group)
    }
    group.cards.push(card)
  }
  return groups
})

function openPath(path: string): void {
  const next = String(path || '')
  if (!next || next === currentPath.value) return
  currentPath.value = next
}

function navigate(delta: number): void {
  const next = navList.value[navIndex.value + delta]
  if (next && next.relPath) openPath(String(next.relPath))
}

function navTitle(card: BankCard): string {
  return `${navStudent(card)} · ${card.topic || ''}`
}

// ------------------------------------------------------------------ 详情展示

const isSimilar = computed(() => isSimilarCard(detail.value))

const metaView = computed(() => {
  const d = detail.value
  const m = d?.meta || {}
  return {
    student: String(m.student || d?.student || '') || (isSimilar.value ? '通用' : ''),
    grade: String(m.grade || d?.grade || ''),
    date: String(m.date || d?.date || ''),
    topic: String(m.topic || d?.topic || ''),
    point: String(m.point || d?.point || ''),
    cause: String(m.cause || d?.cause || ''),
    difficulty: String(m.difficulty || d?.difficulty || ''),
    status: normalizeCardStatus(d?.status || m.status || '待分析'),
    source: String(m.source || d?.source || ''),
    tags: cardTags(d),
  }
})
const causeText = computed(() => cardCauseText(detail.value))
const displayTags = computed(() => normalizeTagList(metaView.value.tags) as string[])
const bodyHtml = computed(() => renderMarkdown(detail.value?.body || '', detail.value?.dir || ''))

const questionImages = computed<CardImage[]>(() => (detail.value?.images || []).filter(image => !image.role || image.role === 'question'))
const solutionImages = computed<CardImage[]>(() => (detail.value?.images || []).filter(image => image.role === 'solution'))
const questionExtras = computed(() => mediaExtras(questionImages.value, String(detail.value?.body || '')))
const solutionExtras = computed(() => mediaExtras(solutionImages.value, String(detail.value?.body || '')))

function imageSrc(image: CardImage): string {
  const raw = imageUrl(image)
  if (!raw) return ''
  if (/^(?:https?:)?\/\//i.test(raw) || /^data:image\//i.test(raw)) return raw
  return assetUrl(raw)
}

function openLightbox(src: string, alt = ''): void {
  if (src) lightbox.value = { src, alt }
}

function zoomImage(image: CardImage): void {
  openLightbox(imageSrc(image), String(image.name || ''))
}

function onBodyClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  const zoom = target?.closest?.('[data-zoom-src]') as HTMLElement | null
  if (!zoom) return
  const src = zoom.getAttribute('data-zoom-src') || zoom.getAttribute('src') || ''
  openLightbox(src, zoom.getAttribute('data-zoom-alt') || zoom.getAttribute('alt') || '')
}

function similarImages(item: SimilarItem, role: 'question' | 'solution'): CardImage[] {
  return (item.images || []).filter(image => role === 'solution' ? image.role === 'solution' : image.role !== 'solution')
}

function relPathKey(item: RelatedWrong | SimilarItem): string {
  return String(item.relPath || item.id || '')
}

// ------------------------------------------------------------------ 复习次数 / 状态

async function applyReviewDelta(delta: number, successMessage = '复习次数已更新'): Promise<void> {
  const d = detail.value
  if (!d || reviewBusy.value || !Number.isInteger(delta) || delta === 0) return
  const path = currentPath.value
  reviewBusy.value = true
  try {
    const result = await adjustCardReview(path, delta)
    if (currentPath.value !== path) return
    const returned = Number(result?.reviewCount)
    const next = Number.isFinite(returned) ? Math.max(0, returned) : Math.max(0, reviewCount.value + delta)
    reviewCount.value = next
    reviewTarget.value = next
    detail.value = { ...d, reviewCount: next, meta: { ...(d.meta || {}), review_count: String(next) } }
    flash(successMessage)
    emit('changed')
  } catch (cause) {
    reviewTarget.value = reviewCount.value
    flash(`复习次数没有更新：${(cause as Error).message || String(cause)}`, true)
  } finally {
    reviewBusy.value = false
  }
}

function stepReview(delta: number): void {
  if (delta < 0 && reviewCount.value <= 0) return
  void applyReviewDelta(delta)
}

function setReview(): void {
  const target = Number(reviewTarget.value)
  if (!Number.isFinite(target) || target < 0 || !Number.isInteger(target)) {
    flash('请输入不小于 0 的整数', true)
    return
  }
  const delta = target - reviewCount.value
  if (delta === 0) {
    flash('复习次数没有变化')
    return
  }
  void applyReviewDelta(delta, `复习次数已设为 ${target} 次`)
}

async function changeStatus(event: Event): Promise<void> {
  const select = event.target as HTMLSelectElement
  const next = normalizeCardStatus(select.value)
  const d = detail.value
  const previous = normalizeCardStatus(d?.status || d?.meta?.status)
  if (!d || next === previous) return
  if (statusBusy.value) {
    select.value = previous
    return
  }
  statusBusy.value = true
  const path = currentPath.value
  try {
    await updateCardFields(path, { status: next })
    if (currentPath.value !== path) return
    detail.value = { ...d, status: next, meta: { ...(d.meta || {}), status: next } }
    flash(`状态已改为「${next}」`)
    emit('changed')
  } catch (cause) {
    select.value = previous
    flash(`题卡状态没有更新：${(cause as Error).message || String(cause)}`, true)
  } finally {
    statusBusy.value = false
  }
}

// ------------------------------------------------------------------ 编辑题卡

const editCauses = computed(() => {
  const list = [...(props.causes && props.causes.length ? props.causes : DEFAULT_CAUSES)]
  if (editDraft.cause && !list.includes(editDraft.cause)) list.unshift(editDraft.cause)
  return list
})

const wrongChoices = computed(() => (props.wrongCards || [])
  .filter(card => !isSimilarCard(card) && card.relPath)
  .slice()
  .sort((left, right) => String(right.date || '').localeCompare(String(left.date || ''))))

function startEdit(): void {
  const d = detail.value
  if (!d) return
  Object.assign(editDraft, buildCardEditDraft(d))
  if (!CARD_DIFFICULTIES.includes(editDraft.difficulty)) editDraft.difficulty = '中'
  if (!CARD_STATUSES.includes(editDraft.status)) editDraft.status = '待分析'
  editError.value = ''
  aiCompare.value = null
  similarPreview.value = null
  similarAnalysis.value = null
  lightbox.value = null
  editing.value = true
}

function cancelEdit(): void {
  editing.value = false
  editError.value = ''
}

async function saveEdit(): Promise<void> {
  const d = detail.value
  if (!d || editSaving.value) return
  const path = currentPath.value
  editSaving.value = true
  editError.value = ''
  try {
    await updateCardFields(path, buildCardEditPayload(d, editDraft, normalizeTagList))
    if (currentPath.value !== path) {
      editing.value = false
      return
    }
    editing.value = false
    const ok = await loadDetail()
    flash(ok ? '题卡已保存' : '题卡已保存，但刷新详情失败，请重试', !ok)
    emit('changed')
  } catch (cause) {
    editError.value = (cause as Error).message || '保存失败'
  } finally {
    editSaving.value = false
  }
}

// ------------------------------------------------------------------ AI 分析 / 找同类型题

async function analyzeCard(): Promise<void> {
  const d = detail.value
  if (!d || aiBusy.value) return
  const similar = isSimilar.value
  const options = await askAiRun({
    scenario: similar ? 'similar_analysis' : 'single_question',
    title: similar ? 'AI 分析同类型题' : 'AI 分析题目',
    description: similar ? '对这张同类型题生成解题思路与答案，结果会先显示，确认后再写回题卡。' : '对当前错题做 AI 分析，结果会与本卡字段对照，确认后再应用。',
    confirmLabel: '开始分析',
  })
  if (!options) return
  const path = currentPath.value
  aiBusy.value = true
  aiError.value = ''
  try {
    if (isSimilar.value) {
      const data = await apiSend<SimilarAnalyzeResult>('POST', '/api/similar/analyze', {
        path, configId: options.configId, standardId: options.standardId, promptOverride: options.promptOverride,
      })
      if (currentPath.value !== path) return
      const analysis = data?.analysis || {}
      if (!analysis.answer && !analysis.analysis) throw new Error('模型没有返回可用的题目分析')
      const source = data?.source || {}
      similarAnalysis.value = {
        sourcePath: path,
        analysis,
        draft: {
          question: String(analysis.question || ''),
          answer: String(analysis.answer || ''),
          analysis: String(analysis.analysis || ''),
          unclear: Array.isArray(analysis.unclear) ? analysis.unclear.join('\n') : String(analysis.unclear || ''),
        },
        editing: false,
        saving: false,
        error: '',
        model: String(data?.model || ''),
        sourceLabel: [source.topic, source.date].filter(Boolean).join(' · '),
      }
    } else {
      const result = await apiSend<Record<string, unknown>>('POST', '/api/analysis', {
        ...buildCardAnalysisPayload(d),
        configId: options.configId,
        standardId: options.standardId,
        promptOverride: options.promptOverride,
      })
      if (currentPath.value !== path) return
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('模型没有返回可用的分析结果')
      const current = {
        topic: metaView.value.topic,
        point: metaView.value.point,
        cause: metaView.value.cause,
        difficulty: metaView.value.difficulty,
      }
      aiCompare.value = {
        fields: buildAiCompareFields(current, result).map(field => ({ ...field, value: field.current || field.ai || '' })),
        body: buildAiCardBody(result),
        bodyOriginal: String(detail.value?.body || ''),
        append: false,
        saving: false,
        error: '',
      }
    }
  } catch (cause) {
    if (currentPath.value === path) aiError.value = (cause as Error).message || 'AI 分析失败'
  } finally {
    aiBusy.value = false
  }
}

async function applyAiCompare(): Promise<void> {
  const compare = aiCompare.value
  const d = detail.value
  if (!compare || !d || compare.saving) return
  compare.saving = true
  compare.error = ''
  const payload: Record<string, unknown> = {}
  for (const field of compare.fields) payload[field.key] = field.value.trim()
  if (compare.append) {
    const addition = compare.body.trim()
    if (addition) payload.body = `${compare.bodyOriginal.trimEnd()}\n\n${addition}`
  }
  const path = currentPath.value
  try {
    await updateCardFields(path, payload)
    if (currentPath.value !== path) {
      if (aiCompare.value === compare) aiCompare.value = null
      return
    }
    aiCompare.value = null
    const ok = await loadDetail()
    flash(ok ? '已应用 AI 建议' : '已应用 AI 建议，但刷新详情失败，请重试', !ok)
    emit('changed')
  } catch (cause) {
    compare.saving = false
    compare.error = (cause as Error).message || '应用失败'
  }
}

async function findSimilar(): Promise<void> {
  const d = detail.value
  if (!d || aiBusy.value || isSimilar.value) return
  const options = await askAiRun({
    scenario: 'similar_question',
    title: 'AI 找同类型题',
    description: '基于当前错题让 AI 生成 3 道同类型题；结果先显示为候选，勾选后再写入题库。',
    confirmLabel: '开始寻找',
  })
  if (!options) return
  const path = currentPath.value
  aiBusy.value = true
  aiError.value = ''
  try {
    const data = await apiSend<SimilarFindResult>('POST', '/api/similar/find', {
      path, configId: options.configId, standardId: options.standardId, promptOverride: options.promptOverride, count: 3,
    })
    if (currentPath.value !== path) return
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) throw new Error('模型没有返回可写入题库的同类型题，请检查提示词后重试')
    const source = data?.source || {}
    similarPreview.value = {
      sourcePath: path,
      items: items.map(item => ({ ...item })),
      selected: items.map((_, index) => index),
      editing: false,
      saving: false,
      error: '',
      model: String(data?.model || ''),
      sourceLabel: [source.student, source.topic, source.date].filter(Boolean).join(' · '),
    }
  } catch (cause) {
    if (currentPath.value === path) aiError.value = (cause as Error).message || 'AI 找同类型题失败'
  } finally {
    aiBusy.value = false
  }
}

function previewImages(item: SimilarPreviewItem, role: 'question' | 'solution'): CardImage[] {
  return (item.images || []).filter(image => role === 'solution' ? image.role === 'solution' : image.role !== 'solution')
}

function toggleSimilarPick(index: number, checked: boolean): void {
  const preview = similarPreview.value
  if (!preview) return
  const set = new Set(preview.selected)
  if (checked) set.add(index)
  else set.delete(index)
  preview.selected = [...set].sort((a, b) => a - b)
}

function onSimilarPickChange(index: number, event: Event): void {
  toggleSimilarPick(index, Boolean((event.target as HTMLInputElement).checked))
}

async function saveSimilarPreview(): Promise<void> {
  const preview = similarPreview.value
  if (!preview || preview.saving) return
  const indexes = preview.selected.filter(index => Number.isInteger(index) && index >= 0 && index < preview.items.length)
    .slice().sort((a, b) => a - b)
  if (!indexes.length) {
    preview.error = '至少勾选一道同类型题再写入题库'
    return
  }
  preview.saving = true
  preview.error = ''
  const path = preview.sourcePath
  try {
    const items = indexes.map(index => ({ ...preview.items[index] }))
    const data = await apiSend<SimilarSaveResult>('POST', '/api/similar/save', { items, sourcePath: path })
    if (similarPreview.value === preview) similarPreview.value = null
    if (currentPath.value === path) {
      const ok = await loadDetail()
      flash(ok
        ? `已写入题库：新增 ${Number(data?.created || 0)} 道，合并 ${Number(data?.merged || 0)} 道`
        : '已写入题库，但刷新详情失败，请重试', !ok)
    }
    emit('changed')
  } catch (cause) {
    preview.saving = false
    preview.error = (cause as Error).message || '写入题库失败'
  }
}

function toggleSimilarAnalysisEdit(): void {
  const state = similarAnalysis.value
  if (!state) return
  if (state.editing) {
    state.analysis = {
      ...state.analysis,
      question: state.draft.question,
      answer: state.draft.answer,
      analysis: state.draft.analysis,
      unclear: state.draft.unclear.split(/\r?\n/).map(line => line.trim()).filter(Boolean),
    }
  }
  state.editing = !state.editing
}

async function applySimilarAnalysis(): Promise<void> {
  const state = similarAnalysis.value
  if (!state || state.saving) return
  const confirmed = await askConfirm({
    message: '写回后会用上面的内容覆盖当前同类型题的题目、答案和解析，确定继续吗？',
    confirmLabel: '写回题卡',
  })
  if (!confirmed) return
  state.saving = true
  state.error = ''
  const path = state.sourcePath
  const current = detail.value && detail.value.relPath === path ? detail.value : null
  const payload = {
    question: state.draft.question.trim() || String(current?.question || ''),
    answer: state.draft.answer.trim() || String(current?.answer || ''),
    analysis: state.draft.analysis.trim() || String(current?.analysis || ''),
  }
  try {
    await updateCardFields(path, payload)
    if (similarAnalysis.value === state) similarAnalysis.value = null
    if (currentPath.value === path) {
      const ok = await loadDetail()
      flash(ok ? '同类型题已写回' : '已写回，但刷新详情失败，请重试', !ok)
    }
    emit('changed')
  } catch (cause) {
    state.saving = false
    state.error = (cause as Error).message || '写回题卡失败'
  }
}
</script>

<template>
  <div class="cuoti-backdrop card-root" @click.self="emit('close')">
    <div class="cuoti-modal cuoti-card-modal" role="dialog" aria-modal="true" aria-label="题卡详情">
      <div v-if="loading" class="cuoti-loading">正在读取题卡…</div>
      <div v-else-if="error" class="card-error-box">
        <div class="cuoti-error">{{ error }}</div>
        <div class="card-error-actions">
          <button class="cuoti-btn" type="button" @click="emit('close')">关闭</button>
          <button class="cuoti-btn cuoti-primary" type="button" @click="loadDetail({ initial: true })">重试</button>
        </div>
      </div>
      <div v-else-if="detail" class="cuoti-card-shell">
        <aside class="cuoti-card-nav" aria-label="题卡导航">
          <div class="cuoti-card-nav-head">
            <div class="cuoti-card-nav-title">题卡导航 <span>{{ navList.length }} 道</span></div>
            <div class="cuoti-card-nav-search">
              <input v-model="navQuery" type="search" placeholder="搜索学生 / 专题 / 错因" aria-label="搜索题卡导航">
            </div>
            <div class="cuoti-card-nav-actions">
              <button class="cuoti-btn cuoti-card-step" type="button" :disabled="navIndex <= 0" @click="navigate(-1)">← 上一张</button>
              <span class="cuoti-card-nav-page">{{ navIndex >= 0 ? `${navIndex + 1} / ${navList.length}` : `— / ${navList.length}` }}</span>
              <button class="cuoti-btn cuoti-card-step" type="button" :disabled="navIndex < 0 || navIndex >= navList.length - 1" @click="navigate(1)">下一张 →</button>
            </div>
          </div>
          <div class="cuoti-card-nav-list">
            <div v-if="!navList.length" class="cuoti-card-nav-empty">没有匹配的题卡</div>
            <div v-for="group in navGroups" :key="group.date" class="cuoti-card-nav-group">
              <div class="cuoti-card-nav-date">{{ group.date.slice(5) }}</div>
              <button
                v-for="card in group.cards"
                :key="card.relPath || `${card.date}-${card.topic}-${card.studentName || card.student}`"
                class="cuoti-card-nav-item"
                type="button"
                :data-active="card.relPath === currentPath ? 'true' : 'false'"
                :title="navTitle(card)"
                @click="openPath(String(card.relPath || ''))"
              >
                <span class="cuoti-card-nav-item-name">{{ navTitle(card) }}</span>
                <span class="cuoti-card-nav-item-meta">{{ card.point || card.cause || '' }}</span>
              </button>
            </div>
          </div>
        </aside>

        <div class="cuoti-card-content">
          <div class="cuoti-modal-head">
            <div>
              <div class="cuoti-modal-title">
                <span class="cuoti-bank-type" :data-type="isSimilar ? 'similar' : 'wrong'">{{ isSimilar ? '同类型题' : '错题' }}</span>
                {{ metaView.topic || currentPath }} · {{ metaView.date || '' }}
              </div>
              <div class="cuoti-modal-sub">{{ detail.relPath || currentPath }}</div>
            </div>
            <div class="cuoti-card-head-actions">
              <button class="cuoti-btn cuoti-ai-card-btn" type="button" :disabled="aiBusy" @click="analyzeCard">{{ aiBusy ? 'AI 处理中…' : 'AI 分析' }}</button>
              <button v-if="!isSimilar" class="cuoti-btn cuoti-ai-card-btn" type="button" :disabled="aiBusy" @click="findSimilar">{{ aiBusy ? 'AI 处理中…' : 'AI 找同类型题' }}</button>
              <button class="cuoti-btn" type="button" @click="startEdit">编辑</button>
              <button class="cuoti-close" type="button" aria-label="关闭" @click="emit('close')">×</button>
            </div>
          </div>

          <div v-if="aiError" class="cuoti-error card-ai-error">
            AI 分析失败：{{ aiError }}
            <RouterLink to="/settings?tab=ai">去 AI 设置</RouterLink>
          </div>
          <div v-if="notice" class="card-notice" :data-error="noticeIsError ? 'true' : 'false'">{{ notice }}</div>

          <table class="cuoti-card-meta-table">
            <tbody>
              <tr><th>学生</th><td>{{ metaView.student || '—' }}</td><th>错题年级</th><td>{{ metaView.grade || '—' }}</td></tr>
              <tr><th>专题</th><td>{{ metaView.topic || '—' }}</td><th>知识点</th><td>{{ metaView.point || '—' }}</td></tr>
              <tr><th>错因</th><td>{{ causeText || '—' }}</td><th>难度</th><td><span class="cuoti-pill" :data-kind="difficultyKind(metaView.difficulty)">{{ metaView.difficulty || '—' }}</span></td></tr>
              <tr><th>复习</th><td>{{ reviewCount }} 次</td><th>状态</th><td>{{ metaView.status }}</td></tr>
              <tr><th>日期</th><td>{{ metaView.date || '—' }}</td><th>来源</th><td>{{ metaView.source || '—' }}</td></tr>
              <tr>
                <th>标签</th>
                <td colspan="3">
                  <template v-if="displayTags.length">
                    <span v-for="tag in displayTags" :key="tag" class="cuoti-pill">{{ tag }}</span>
                  </template>
                  <template v-else>—</template>
                </td>
              </tr>
            </tbody>
          </table>

          <div class="card-controls">
            <span class="card-controls-label">复习次数</span>
            <span class="cuoti-review-control">
              <button class="cuoti-review-step" type="button" :disabled="reviewBusy || reviewCount <= 0" aria-label="复习次数减一" @click="stepReview(-1)">−</button>
              <span class="cuoti-review-value">{{ reviewCount }} 次</span>
              <button class="cuoti-review-step" type="button" :disabled="reviewBusy" aria-label="复习次数加一" @click="stepReview(1)">+</button>
            </span>
            <span class="card-review-set">
              <span>设为</span>
              <input v-model="reviewTarget" class="v2-input card-review-input" type="number" min="0" step="1" aria-label="直接设置复习次数" :disabled="reviewBusy">
              <span>次</span>
              <button class="cuoti-btn v2-btn-sm" type="button" :disabled="reviewBusy" @click="setReview">设置</button>
            </span>
            <label class="card-status-field">
              <span>状态</span>
              <select
                class="cuoti-status-select"
                :data-status-tone="statusTone(metaView.status)"
                :value="metaView.status"
                :disabled="statusBusy"
                aria-label="切换题目状态"
                @change="changeStatus"
              >
                <option v-for="item in CARD_STATUSES" :key="item" :value="item">{{ item }}</option>
              </select>
            </label>
            <span class="card-controls-hint">点左侧导航切换题卡；正文图片可点击放大</span>
          </div>

          <div v-if="questionExtras.length" class="cuoti-media-block">
            <div class="cuoti-media-label">{{ isSimilar ? '题目图片' : '题图 / 图片' }} {{ questionExtras.length }}</div>
            <div class="cuoti-media">
              <button v-for="(image, index) in questionExtras" :key="`q-${index}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                <img :src="imageSrc(image)" :alt="image.name || '题图'" loading="lazy">
              </button>
            </div>
          </div>

          <div class="cuoti-md card-body" v-html="bodyHtml" @click="onBodyClick" />

          <div v-if="solutionExtras.length" class="cuoti-media-block">
            <div class="cuoti-media-label">解答图片 {{ solutionExtras.length }}</div>
            <div class="cuoti-media">
              <button v-for="(image, index) in solutionExtras" :key="`s-${index}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                <img :src="imageSrc(image)" :alt="image.name || '解答图片'" loading="lazy">
              </button>
            </div>
          </div>

          <div v-if="isSimilar" class="cuoti-similar cuoti-related-wrongs">
            <div class="cuoti-similar-head">
              <h3>关联错题（{{ (detail.relatedWrongs || []).length }}）</h3>
              <span>可关联多道错题</span>
            </div>
            <div v-if="!(detail.relatedWrongs || []).length" class="cuoti-similar-empty">这道同类型题还没有关联错题。可以点“编辑”选择关联的错题。</div>
            <div v-else class="cuoti-related-list">
              <button
                v-for="item in detail.relatedWrongs || []"
                :key="relPathKey(item)"
                type="button"
                class="cuoti-related-item"
                @click="openPath(relatedWrongPath(item))"
              >
                <b>{{ item.topic || '未分类' }}</b>
                <span>{{ item.student || '通用' }} · {{ item.date || '' }}{{ item.point ? ` · ${item.point}` : '' }}</span>
                <small>查看错题 →</small>
              </button>
            </div>
          </div>

          <div v-else class="cuoti-similar">
            <div class="cuoti-similar-head">
              <h3>同类型题（{{ (detail.similar || []).length }}）</h3>
              <button type="button" class="cuoti-btn cuoti-ai-mini-btn" :disabled="aiBusy" @click="findSimilar">AI 找同类型题</button>
            </div>
            <div v-if="!(detail.similar || []).length" class="cuoti-similar-empty">这道题还没有同类型题。点“AI 找同类型题”生成并写入题库。</div>
            <div v-for="item in detail.similar || []" :key="relPathKey(item) || item.name" class="cuoti-similar-item">
              <div class="cuoti-similar-item-head">
                <h4>{{ item.name || item.question || '同类型题' }}</h4>
                <button type="button" class="cuoti-btn cuoti-ai-mini-btn" @click="openPath(similarPath(item))">打开题卡</button>
              </div>
              <div v-if="similarImages(item, 'question').length" class="cuoti-media">
                <button v-for="(image, index) in similarImages(item, 'question')" :key="`sq-${index}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                  <img :src="imageSrc(image)" :alt="image.name || '同类型题图片'" loading="lazy">
                </button>
              </div>
              <div class="cuoti-md" v-html="renderMarkdown(item.body || '', item.dir || '')" @click="onBodyClick" />
              <div v-if="similarImages(item, 'solution').length" class="cuoti-media">
                <button v-for="(image, index) in similarImages(item, 'solution')" :key="`ss-${index}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                  <img :src="imageSrc(image)" :alt="image.name || '解答图片'" loading="lazy">
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="lightbox" class="cuoti-lightbox" @click.self="lightbox = null">
      <button class="cuoti-lightbox-close" type="button" aria-label="关闭图片" @click="lightbox = null">×</button>
      <img :src="lightbox.src" :alt="lightbox.alt">
    </div>

    <!-- 编辑题卡 -->
    <div v-if="editing && detail" class="cuoti-backdrop card-sub-backdrop" @click.self="cancelEdit">
      <div class="cuoti-modal cuoti-edit-modal" role="dialog" aria-modal="true" aria-label="编辑题卡">
        <form class="cuoti-edit-form" @submit.prevent="saveEdit">
          <header class="cuoti-edit-top">
            <div class="cuoti-edit-identity">
              <div class="cuoti-edit-kicker">{{ isSimilar ? 'EDIT SIMILAR QUESTION' : 'EDIT MISTAKE CARD' }}</div>
              <h2>{{ isSimilar ? '同类型题' : (metaView.student || '未命名学生') }}<span>·</span>{{ metaView.topic || '未分类' }}</h2>
              <p>{{ metaView.date || '' }}<span>·</span>{{ detail.relPath || currentPath }}</p>
            </div>
            <div class="cuoti-edit-actions">
              <button class="cuoti-btn" type="button" :disabled="editSaving" @click="cancelEdit">取消</button>
              <button class="cuoti-btn cuoti-primary" type="submit" :disabled="editSaving">{{ editSaving ? '保存中…' : '保存修改' }}</button>
            </div>
          </header>
          <div class="cuoti-edit-scroll">
            <div class="cuoti-edit-body">
              <aside class="cuoti-edit-meta">
                <div class="cuoti-edit-section-head"><b>分类信息</b><small>只改需要改的</small></div>
                <label class="cuoti-edit-field"><span>专题</span><input v-model="editDraft.topic" name="topic"></label>
                <label class="cuoti-edit-field"><span>知识点</span><input v-model="editDraft.point" name="point" placeholder="可不填"></label>
                <label class="cuoti-edit-field">
                  <span>错因</span>
                  <select v-model="editDraft.cause" name="cause">
                    <option v-for="item in editCauses" :key="item" :value="item">{{ item }}</option>
                  </select>
                </label>
                <div class="cuoti-edit-pair">
                  <label class="cuoti-edit-field">
                    <span>难度</span>
                    <select v-model="editDraft.difficulty" name="difficulty">
                      <option v-for="item in CARD_DIFFICULTIES" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                  <label class="cuoti-edit-field">
                    <span>状态</span>
                    <select v-model="editDraft.status" name="status">
                      <option v-for="item in CARD_STATUSES" :key="item" :value="item">{{ item }}</option>
                    </select>
                  </label>
                </div>
                <label class="cuoti-edit-field">
                  <span>标签</span>
                  <input v-model="editDraft.tags" name="tags" placeholder="逗号分隔，例如：期中，易错" title="每个标签最多 7 个字">
                  <small>每个标签最多 7 个字，可用逗号或空格分隔</small>
                </label>
                <label v-if="isSimilar" class="cuoti-edit-field cuoti-edit-relations">
                  <span>关联错题 <small>可多选；不关联也可以保存</small></span>
                  <select v-model="editDraft.relatedWrongIds" name="relatedWrongIds" multiple size="8">
                    <option v-for="card in wrongChoices" :key="String(card.relPath)" :value="String(card.relPath)">
                      {{ card.date || '' }} · {{ card.studentName || card.student || '' }} · {{ card.topic || '未分类' }}{{ card.point ? ` · ${card.point}` : '' }}
                    </option>
                  </select>
                  <small>按住 Ctrl / ⌘ 可多选。一道同类型题可以关联多道错题。</small>
                </label>
                <div class="cuoti-edit-tip">保存后直接更新题库；原题、答案和解析都在右侧正文里。来源字段暂不支持在此修改。</div>
              </aside>
              <section class="cuoti-edit-content">
                <div class="cuoti-edit-section-head"><b>题卡正文</b><small>Markdown · 原题 / 答案 / 错因 / 解析 / 总结</small></div>
                <label class="cuoti-edit-body-field"><textarea v-model="editDraft.body" name="body" spellcheck="false"></textarea></label>
                <div class="cuoti-edit-hint">支持 Markdown。保存后题卡详情、组卷和统计都会同步更新。</div>
              </section>
            </div>
            <div v-if="editError" class="cuoti-edit-error">{{ editError }}</div>
          </div>
        </form>
      </div>
    </div>

    <!-- AI 错题分析对比 -->
    <div v-if="aiCompare" class="cuoti-backdrop card-sub-backdrop" @click.self="aiCompare = null">
      <div class="cuoti-modal cuoti-ai-compare-modal" role="dialog" aria-modal="true" aria-label="AI 分析对比">
        <div class="cuoti-student-create-head">
          <div>
            <div class="cuoti-modal-kicker">AI RESULT</div>
            <div class="cuoti-modal-title">AI 分析结果</div>
            <div class="cuoti-modal-sub">逐项选择要采用的内容，最终值可以再手动改；点“应用选中修改”后才会写回题卡。</div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="aiCompare = null">×</button>
        </div>
        <div class="cuoti-compare-table">
          <div v-for="field in aiCompare.fields" :key="field.key" class="cuoti-compare-row">
            <div class="cuoti-compare-label">{{ field.label }}</div>
            <div class="cuoti-compare-side cuoti-compare-current"><span>当前</span><p>{{ field.current || '—' }}</p></div>
            <div class="cuoti-compare-side cuoti-compare-ai"><span>AI 建议</span><p>{{ field.ai || '—' }}</p></div>
            <div class="cuoti-compare-final">
              <span>最终采用 <small>可直接改</small></span>
              <input v-model="field.value" :aria-label="`${field.label}最终采用值`">
              <div class="cuoti-compare-actions">
                <button type="button" @click="field.value = field.ai">用 AI</button>
                <button type="button" @click="field.value = field.current">用原值</button>
              </div>
            </div>
          </div>
        </div>
        <section class="cuoti-compare-body">
          <h3>AI 解析补充</h3>
          <p>改动不会覆盖原题卡；勾选追加后，会加在当前正文末尾。</p>
          <textarea v-model="aiCompare.body" rows="10" spellcheck="false" aria-label="AI 解析补充"></textarea>
          <label class="cuoti-compare-append"><input v-model="aiCompare.append" type="checkbox"><span>把这段追加到题卡正文</span></label>
        </section>
        <div v-if="aiCompare.error" class="cuoti-error">{{ aiCompare.error }}</div>
        <div class="cuoti-student-create-actions">
          <button class="cuoti-btn" type="button" :disabled="aiCompare.saving" @click="aiCompare = null">关闭</button>
          <button class="cuoti-btn cuoti-primary" type="button" :disabled="aiCompare.saving" @click="applyAiCompare">{{ aiCompare.saving ? '应用中…' : '应用选中修改' }}</button>
        </div>
      </div>
    </div>

    <!-- AI 同类型题预览 -->
    <div v-if="similarPreview" class="cuoti-backdrop card-sub-backdrop" @click.self="similarPreview = null">
      <div class="cuoti-modal cuoti-similar-preview-modal" role="dialog" aria-modal="true" aria-label="AI 找到的同类型题">
        <header class="cuoti-similar-preview-head">
          <div>
            <div class="cuoti-modal-kicker">SIMILAR QUESTIONS</div>
            <div class="cuoti-modal-title">AI 找到的同类型题</div>
            <div class="cuoti-modal-sub">
              {{ similarPreview.sourceLabel || '来自当前错题' }} · 共 {{ similarPreview.items.length }} 道 ·
              {{ similarPreview.editing ? '修改会保留在本次预览中，写入题库后生效' : '先查看结果；需要修改时点“编辑”，勾选后写入题库' }}
            </div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="similarPreview = null">×</button>
        </header>
        <div class="cuoti-similar-preview-scroll">
          <div class="cuoti-similar-preview-hint">
            <b>{{ similarPreview.editing ? '正在编辑 AI 结果' : '写入前可以先看一眼' }}</b>
            <span>{{ similarPreview.editing ? '可以修改题目、答案、解析、相似点和来源；点“完成编辑”回到预览，再写入题库。' : '结果会保存为题库里的“同类型题”，并自动关联当前错题；取消勾选的不写入。' }}</span>
          </div>
          <article
            v-for="(item, index) in similarPreview.items"
            :key="index"
            class="cuoti-similar-preview-item"
            :class="{ 'is-editing': similarPreview.editing }"
          >
            <input
              type="checkbox"
              :checked="similarPreview.selected.includes(index)"
              :disabled="similarPreview.editing"
              :aria-label="`选择第 ${index + 1} 道同类型题`"
              @change="onSimilarPickChange(index, $event)"
            >
            <div v-if="!similarPreview.editing" class="cuoti-similar-preview-body">
              <div class="cuoti-similar-preview-top">
                <span class="cuoti-similar-preview-no">同类型题 {{ index + 1 }}</span>
                <span class="cuoti-pill" :data-kind="difficultyKind(item.difficulty)">{{ item.difficulty || '难度未定' }}</span>
              </div>
              <div class="cuoti-similar-preview-meta">
                {{ item.topic || '未分类' }}{{ item.point ? ` · ${item.point}` : '' }}{{ item.cause ? ` · ${item.cause}` : '' }}
              </div>
              <div class="cuoti-similar-preview-block">
                <div class="cuoti-similar-preview-label">题目</div>
                <div class="cuoti-md" v-html="renderMarkdown(item.question || '（见题目图片）')" />
                <div v-if="previewImages(item, 'question').length" class="cuoti-media">
                  <button v-for="(image, imageIndex) in previewImages(item, 'question')" :key="`pq-${imageIndex}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                    <img :src="imageSrc(image)" :alt="image.name || '题目图片'" loading="lazy">
                  </button>
                </div>
              </div>
              <div v-if="item.analysis" class="cuoti-similar-preview-block">
                <div class="cuoti-similar-preview-label">解答 / 解析</div>
                <div class="cuoti-md" v-html="renderMarkdown(item.analysis)" />
              </div>
              <div v-if="item.answer" class="cuoti-similar-preview-block">
                <div class="cuoti-similar-preview-label">答案</div>
                <div class="cuoti-md" v-html="renderMarkdown(item.answer)" />
              </div>
              <div v-if="previewImages(item, 'solution').length" class="cuoti-media">
                <button v-for="(image, imageIndex) in previewImages(item, 'solution')" :key="`ps-${imageIndex}`" class="cuoti-media-item" type="button" @click="zoomImage(image)">
                  <img :src="imageSrc(image)" :alt="image.name || '解答图片'" loading="lazy">
                </button>
              </div>
              <div v-if="item.similarity" class="cuoti-similar-preview-similarity"><b>相似点</b><span>{{ item.similarity }}</span></div>
              <div v-if="item.source" class="cuoti-similar-preview-source">来源：{{ item.source }}</div>
            </div>
            <div v-else class="cuoti-similar-preview-body cuoti-similar-edit-body">
              <div class="cuoti-similar-preview-top"><span class="cuoti-similar-preview-no">同类型题 {{ index + 1 }}</span></div>
              <div class="cuoti-similar-edit-grid">
                <label class="cuoti-similar-edit-field"><span>专题</span><input v-model="item.topic" placeholder="专题"></label>
                <label class="cuoti-similar-edit-field"><span>知识点</span><input v-model="item.point" placeholder="知识点"></label>
                <label class="cuoti-similar-edit-field"><span>错因</span><input v-model="item.cause" placeholder="错因"></label>
                <label class="cuoti-similar-edit-field">
                  <span>难度</span>
                  <select v-model="item.difficulty">
                    <option v-for="level in CARD_DIFFICULTIES" :key="level" :value="level">{{ level }}</option>
                  </select>
                </label>
              </div>
              <label class="cuoti-similar-edit-field"><span>题目</span><textarea v-model="item.question" rows="5" spellcheck="false"></textarea></label>
              <label class="cuoti-similar-edit-field"><span>答案</span><textarea v-model="item.answer" rows="3" spellcheck="false"></textarea></label>
              <label class="cuoti-similar-edit-field"><span>解答 / 解析</span><textarea v-model="item.analysis" rows="7" spellcheck="false"></textarea></label>
              <label class="cuoti-similar-edit-field"><span>相似点</span><textarea v-model="item.similarity" rows="2" spellcheck="false"></textarea></label>
              <label class="cuoti-similar-edit-field"><span>来源</span><input v-model="item.source" placeholder="来源"></label>
            </div>
          </article>
          <div v-if="similarPreview.error" class="cuoti-error">{{ similarPreview.error }}</div>
        </div>
        <footer class="cuoti-similar-preview-actions">
          <span class="cuoti-similar-preview-count">已选 <b>{{ similarPreview.selected.length }}</b> / {{ similarPreview.items.length }} 道</span>
          <div>
            <button class="cuoti-btn" type="button" :disabled="similarPreview.saving" @click="similarPreview = null">取消</button>
            <button class="cuoti-btn" type="button" :disabled="similarPreview.saving" @click="similarPreview.editing = !similarPreview.editing">
              {{ similarPreview.editing ? '完成编辑' : '编辑' }}
            </button>
            <button class="cuoti-btn cuoti-primary" type="button" :disabled="similarPreview.saving" @click="saveSimilarPreview">
              {{ similarPreview.saving ? '写入中…' : '写入题库' }}
            </button>
          </div>
        </footer>
      </div>
    </div>

    <!-- AI 同类型题分析 -->
    <div v-if="similarAnalysis" class="cuoti-backdrop card-sub-backdrop" @click.self="similarAnalysis = null">
      <div class="cuoti-modal cuoti-similar-preview-modal cuoti-similar-analysis-modal" role="dialog" aria-modal="true" aria-label="同类型题分析">
        <header class="cuoti-similar-preview-head">
          <div>
            <div class="cuoti-modal-kicker">SIMILAR QUESTION ANALYSIS</div>
            <div class="cuoti-modal-title">同类型题分析</div>
            <div class="cuoti-modal-sub">
              {{ similarAnalysis.sourceLabel || '当前同类型题' }} · 普通题目分析，不总结错因
              {{ similarAnalysis.editing ? ' · 修改后点“写回题卡”才会生效' : ' · 可先查看，再点“编辑”修改' }}
            </div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="similarAnalysis = null">×</button>
        </header>
        <div class="cuoti-similar-preview-scroll">
          <div v-if="similarAnalysis.editing" class="cuoti-similar-analysis-edit">
            <label class="cuoti-similar-edit-field"><span>题目</span><textarea v-model="similarAnalysis.draft.question" rows="4" spellcheck="false"></textarea></label>
            <label class="cuoti-similar-edit-field"><span>解题思路与步骤</span><textarea v-model="similarAnalysis.draft.analysis" rows="10" spellcheck="false"></textarea></label>
            <label class="cuoti-similar-edit-field"><span>最终答案</span><textarea v-model="similarAnalysis.draft.answer" rows="3" spellcheck="false"></textarea></label>
            <label class="cuoti-similar-edit-field"><span>看不清或无法判断（每行一条）</span><textarea v-model="similarAnalysis.draft.unclear" rows="3" spellcheck="false"></textarea></label>
          </div>
          <article v-else class="cuoti-similar-analysis-sheet">
            <section v-if="similarAnalysis.analysis.question" class="cuoti-similar-analysis-block">
              <div class="cuoti-similar-preview-label">题目</div>
              <div class="cuoti-md" v-html="renderMarkdown(similarAnalysis.analysis.question)" />
            </section>
            <section v-if="similarAnalysis.analysis.analysis" class="cuoti-similar-analysis-block">
              <div class="cuoti-similar-preview-label">解题思路与步骤</div>
              <div class="cuoti-md" v-html="renderMarkdown(similarAnalysis.analysis.analysis)" />
            </section>
            <section v-if="similarAnalysis.analysis.answer" class="cuoti-similar-analysis-block cuoti-similar-analysis-answer">
              <div class="cuoti-similar-preview-label">最终答案</div>
              <div class="cuoti-md" v-html="renderMarkdown(similarAnalysis.analysis.answer)" />
            </section>
            <section v-if="(similarAnalysis.analysis.unclear || []).length" class="cuoti-similar-analysis-block cuoti-similar-analysis-unclear">
              <div class="cuoti-similar-preview-label">看不清或无法判断</div>
              <div class="cuoti-md" v-html="renderMarkdown((similarAnalysis.analysis.unclear || []).join('\n\n'))" />
            </section>
          </article>
          <div v-if="similarAnalysis.error" class="cuoti-error">{{ similarAnalysis.error }}</div>
        </div>
        <footer class="cuoti-similar-preview-actions">
          <span class="cuoti-similar-preview-count">{{ similarAnalysis.model ? `模型：${similarAnalysis.model}` : '' }}</span>
          <div>
            <button class="cuoti-btn" type="button" :disabled="similarAnalysis.saving" @click="similarAnalysis = null">取消</button>
            <button class="cuoti-btn" type="button" :disabled="similarAnalysis.saving" @click="toggleSimilarAnalysisEdit">
              {{ similarAnalysis.editing ? '完成编辑' : '编辑' }}
            </button>
            <button class="cuoti-btn cuoti-primary" type="button" :disabled="similarAnalysis.saving" @click="applySimilarAnalysis">
              {{ similarAnalysis.saving ? '写回中…' : '写回题卡' }}
            </button>
          </div>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.card-notice {
  margin: 8px 0 10px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--cuoti-green) 35%, var(--cuoti-border));
  border-radius: 9px;
  background: color-mix(in srgb, var(--cuoti-green) 8%, var(--cuoti-surface));
  color: var(--cuoti-green);
  font-size: 12px;
}
.card-notice[data-error="true"] {
  border-color: color-mix(in srgb, var(--cuoti-red) 40%, var(--cuoti-border));
  background: color-mix(in srgb, var(--cuoti-red) 7%, var(--cuoti-surface));
  color: var(--cuoti-red);
}
.card-ai-error a { color: inherit; text-decoration: underline; margin-left: 4px; }
.card-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
  margin: 12px 0 16px;
  padding: 10px 12px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  background: var(--cuoti-surface-2);
  color: var(--cuoti-muted);
  font-size: 12px;
}
.card-controls-label { font-weight: 600; color: var(--cuoti-text); }
.card-review-set { display: inline-flex; align-items: center; gap: 6px; }
.card-review-input { width: 74px; height: 28px; padding: 0 8px; font-size: 12px; }
.card-status-field { display: inline-flex; align-items: center; gap: 6px; }
.card-controls-hint { margin-left: auto; }
.card-body { margin-top: 6px; overflow-wrap: anywhere; }
.card-body :deep(img) { cursor: zoom-in; }
.card-error-box { padding: 8px; }
.card-error-actions { display: flex; gap: 8px; justify-content: flex-end; }
@media (max-width: 700px) {
  .card-controls-hint { margin-left: 0; flex-basis: 100%; }
}
</style>
