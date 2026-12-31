<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { apiSend } from '../../api/client'
import { askAiRun } from '../../lib/ai-run'
import type { AiRunSelection } from '../../lib/ai-run'
import { errorText } from '../../lib/intake'
import type { SimilarAnalysisDraft, SimilarAnalyzeResponse, SimilarSource } from '../../lib/intake'
import { renderMarkdown } from '../../lib/markdown'

const props = withDefaults(defineProps<{
  path: string
  title?: string
}>(), { title: '' })

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'changed'): void
}>()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const source = ref<SimilarSource>({})
const model = ref('')
const copy = ref<SimilarAnalysisDraft>({ question: '', answer: '', analysis: '', unclear: [] })
const editing = ref(false)
const saving = ref(false)
const saveError = ref('')
const saveMessage = ref('')
const loadedOnce = ref(false)

const sourceLabel = computed(() => {
  const parts = [source.value.student, source.value.topic, source.value.date].filter(Boolean).map(String)
  return parts.join(' · ') || props.title || '当前同类型题'
})
const unclearList = computed<string[]>(() => (copy.value.unclear || []).map(item => String(item || '').trim()).filter(Boolean))
const unclearText = computed<string>({
  get: () => (copy.value.unclear || []).join('\n'),
  set: value => {
    copy.value.unclear = value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  },
})

function normalizeAnalysis(raw: SimilarAnalysisDraft | null | undefined): SimilarAnalysisDraft {
  const data = raw || {}
  let unclear: string[] = []
  if (Array.isArray(data.unclear)) unclear = data.unclear.map(item => String(item || ''))
  else if (data.unclear) unclear = [String(data.unclear)]
  return {
    question: String(data.question || ''),
    answer: String(data.answer || ''),
    analysis: String(data.analysis || ''),
    unclear,
  }
}

async function requestAnalysis() {
  if (busy.value) return
  const options = await askAiRun({
    scenario: 'similar_analysis',
    title: 'AI 分析同类型题',
    description: '对当前同类型题生成解题思路与答案；结果会先显示，可编辑后再写回题卡。',
    confirmLabel: '开始分析',
  })
  if (!options) {
    if (!loadedOnce.value) emit('close')
    return
  }
  await load(options)
}

async function load(options: AiRunSelection) {
  if (busy.value) return
  busy.value = true
  loading.value = true
  error.value = ''
  saveError.value = ''
  saveMessage.value = ''
  try {
    const data = await apiSend<SimilarAnalyzeResponse>('POST', '/api/similar/analyze', {
      path: props.path,
      configId: options.configId,
      standardId: options.standardId,
      promptOverride: options.promptOverride,
    })
    const analysis = normalizeAnalysis(data?.analysis)
    if (!analysis.answer && !analysis.analysis) throw new Error('模型没有返回可用的题目分析')
    copy.value = analysis
    source.value = data?.source || {}
    model.value = data?.model || ''
    editing.value = false
    loadedOnce.value = true
  } catch (cause) {
    error.value = errorText(cause, '同类型题分析失败')
  } finally {
    loading.value = false
    busy.value = false
  }
}

async function retry() {
  error.value = ''
  await requestAnalysis()
}

async function writeBack() {
  if (saving.value) return
  const payload: Record<string, string> = { path: props.path }
  const question = String(copy.value.question || '').trim()
  const answer = String(copy.value.answer || '').trim()
  const analysis = String(copy.value.analysis || '').trim()
  // 只写回有内容的字段，避免把原题卡里已有的内容清空（旧版用当前题卡兜底，效果一致）。
  if (question) payload.question = question
  if (answer) payload.answer = answer
  if (analysis) payload.analysis = analysis
  if (Object.keys(payload).length <= 1) {
    saveError.value = '没有可写回题卡的内容'
    return
  }
  saving.value = true
  saveError.value = ''
  saveMessage.value = ''
  try {
    await apiSend<{ path?: string }>('PATCH', '/api/card', payload)
    saveMessage.value = '已写回题卡'
    editing.value = false
    emit('changed')
  } catch (cause) {
    saveError.value = errorText(cause, '写回题卡失败')
  } finally {
    saving.value = false
  }
}

function close() {
  if (!saving.value) emit('close')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void requestAnalysis()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="cuoti-backdrop" @click.self="close">
    <section
      class="cuoti-modal cuoti-similar-preview-modal cuoti-similar-analysis-modal"
      role="dialog"
      aria-modal="true"
      aria-label="同类型题分析"
    >
      <header class="cuoti-similar-preview-head">
        <div>
          <div class="cuoti-modal-kicker">SIMILAR QUESTION ANALYSIS</div>
          <div class="cuoti-modal-title">同类型题分析</div>
          <div class="cuoti-modal-sub">
            {{ sourceLabel }} · 普通题目分析，不总结错因{{ editing ? ' · 修改后点“写回题卡”才会生效' : ' · 可先查看，再点“编辑”修改' }}
          </div>
        </div>
        <button class="cuoti-close" type="button" aria-label="关闭" @click="close">×</button>
      </header>

      <div class="cuoti-similar-preview-scroll">
        <div v-if="loading" class="intake-modal-state" role="status">正在分析这道同类型题，请稍候…</div>
        <div v-else-if="error" class="v2-error" role="alert">
          {{ error }}
          <button class="cuoti-btn v2-btn-sm" type="button" @click="retry">重试</button>
        </div>
        <template v-else>
          <div v-if="editing" class="cuoti-similar-analysis-edit">
            <label class="cuoti-similar-edit-field">
              <span>题目</span>
              <textarea v-model="copy.question" rows="4" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>解题思路与步骤</span>
              <textarea v-model="copy.analysis" rows="10" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>最终答案</span>
              <textarea v-model="copy.answer" rows="3" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>看不清或无法判断（每行一条）</span>
              <textarea v-model="unclearText" rows="3"></textarea>
            </label>
          </div>
          <article v-else class="cuoti-similar-analysis-sheet">
            <section v-if="copy.question" class="cuoti-similar-analysis-block">
              <div class="cuoti-similar-preview-label">题目</div>
              <div class="cuoti-md" v-html="renderMarkdown(copy.question)"></div>
            </section>
            <section v-if="copy.analysis" class="cuoti-similar-analysis-block">
              <div class="cuoti-similar-preview-label">解题思路与步骤</div>
              <div class="cuoti-md" v-html="renderMarkdown(copy.analysis)"></div>
            </section>
            <section v-if="copy.answer" class="cuoti-similar-analysis-block cuoti-similar-analysis-answer">
              <div class="cuoti-similar-preview-label">最终答案</div>
              <div class="cuoti-md" v-html="renderMarkdown(copy.answer)"></div>
            </section>
            <section v-if="unclearList.length" class="cuoti-similar-analysis-block cuoti-similar-analysis-unclear">
              <div class="cuoti-similar-preview-label">看不清或无法判断</div>
              <div class="cuoti-md" v-html="renderMarkdown(unclearList.join('\n\n'))"></div>
            </section>
          </article>
          <div v-if="saveError" class="v2-error" role="alert">{{ saveError }}</div>
          <div v-if="saveMessage" class="v2-message" role="status">{{ saveMessage }}</div>
        </template>
      </div>

      <footer class="cuoti-similar-preview-actions">
        <span class="cuoti-similar-preview-count">{{ model ? `模型：${model}` : '' }}</span>
        <div v-if="loading">
          <button class="cuoti-btn" type="button" @click="close">关闭</button>
        </div>
        <div v-else-if="error">
          <button class="cuoti-btn" type="button" @click="close">关闭</button>
          <button class="cuoti-btn cuoti-primary" type="button" @click="retry">重试</button>
        </div>
        <div v-else>
          <button class="cuoti-btn" type="button" :disabled="saving" @click="close">取消</button>
          <button class="cuoti-btn" type="button" :disabled="saving" @click="editing = !editing">{{ editing ? '完成编辑' : '编辑' }}</button>
          <button class="cuoti-btn cuoti-primary" type="button" :disabled="saving" @click="writeBack">{{ saving ? '写入中…' : '写回题卡' }}</button>
        </div>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.intake-modal-state {
  padding: 36px 12px;
  color: var(--cuoti-muted);
  font-size: 13px;
  text-align: center;
}
</style>
