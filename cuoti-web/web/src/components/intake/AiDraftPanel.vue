<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { cloneDraft } from '../../lib/intake'
import type { IntakeDraft, IntakeStep, TaxonomyTopic } from '../../lib/intake'

const props = withDefaults(defineProps<{
  draft: IntakeDraft
  variant: 'wrong' | 'similar'
  topics?: TaxonomyTopic[]
  causes?: string[]
  difficulties?: string[]
  model?: string
}>(), { topics: () => [], causes: () => [], difficulties: () => [], model: '' })

const emit = defineEmits<{
  (e: 'apply', value: IntakeDraft): void
  (e: 'dismiss'): void
}>()

const topicListId = `intake-ai-topics-${useId()}`
const editing = ref(false)
const copy = ref<IntakeDraft>(cloneDraft(props.draft))

watch(() => props.draft, draft => {
  copy.value = cloneDraft(draft)
  editing.value = false
})

const steps = computed<IntakeStep[]>(() => (Array.isArray(copy.value.steps) ? copy.value.steps : [])
  .filter(step => step && (String(step.title || '').trim() || String(step.detail || '').trim())))
const unclearList = computed<string[]>(() => (Array.isArray(copy.value.unclear) ? copy.value.unclear : [])
  .map(item => String(item || '').trim()).filter(Boolean))
const localMode = computed(() => String(copy.value.mode || '') === 'local' && props.variant === 'wrong')
const aiError = computed(() => String(copy.value.aiError || ''))

const causeOptions = computed<string[]>(() => {
  const list = [...props.causes]
  const current = String(copy.value.cause || '')
  if (current && !list.includes(current)) list.push(current)
  return list
})
const difficultyOptions = computed<string[]>(() => {
  const list = [...(props.difficulties.length ? props.difficulties : ['易', '中', '难'])]
  const current = String(copy.value.difficulty || '')
  if (current && !list.includes(current)) list.push(current)
  return list
})

const unclearText = computed<string>({
  get: () => (Array.isArray(copy.value.unclear) ? copy.value.unclear : []).join('\n'),
  set: value => {
    copy.value.unclear = value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  },
})

const modelText = computed(() => {
  const model = String(props.model || copy.value.model || '')
  if (props.variant === 'similar') return model ? `模型：${model}` : ''
  return localMode.value ? '本地规则草稿' : (model ? `模型：${model}` : '')
})

function startEdit() {
  copy.value = cloneDraft(props.draft)
  editing.value = true
}

function cancelEdit() {
  copy.value = cloneDraft(props.draft)
  editing.value = false
}

function saveEdit() {
  if (props.variant === 'wrong') {
    const previousTopic = String(props.draft.topic || '')
    const nextTopic = String(copy.value.topic || '').trim()
    const matched = props.topics.find(topic => topic.name === nextTopic) || null
    if (nextTopic !== previousTopic) copy.value.topic_id = matched?.id || ''
    else if (matched) copy.value.topic_id = matched.id
    copy.value.topic = nextTopic
    copy.value.point = String(copy.value.point || '').trim()
    copy.value.cause = String(copy.value.cause || '').trim()
    copy.value.difficulty = String(copy.value.difficulty || '中') || '中'
    if (nextTopic) copy.value.title = nextTopic
  }
  editing.value = false
}

function apply() {
  emit('apply', cloneDraft(copy.value))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (editing.value) cancelEdit()
  else emit('dismiss')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div class="cuoti-backdrop" @click.self="emit('dismiss')">
    <section
      class="cuoti-modal cuoti-ai-preview-modal cuoti-intake-ai-result-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="variant === 'similar' ? '同类型题分析结果' : '录入分析结果'"
    >
      <header class="cuoti-modal-viewer-head">
        <div>
          <div class="cuoti-modal-kicker">{{ variant === 'similar' ? 'SIMILAR ANALYSIS' : 'AI INTAKE' }}</div>
          <div class="cuoti-modal-title">{{ variant === 'similar' ? '同类型题分析结果' : '录入分析结果' }}</div>
          <div class="cuoti-modal-sub">
            {{ editing ? '先修改需要的内容，保存后仍可继续检查；点“采用并填入”才会写入录入表单。' : '这是服务端返回的分析结果，还没有写入录入表单；可以当场查看、编辑，确认后再采用。' }}
          </div>
        </div>
        <button class="cuoti-close" type="button" aria-label="关闭" @click="emit('dismiss')">×</button>
      </header>

      <div class="cuoti-ai-preview-body">
        <div v-if="aiError" class="v2-error" role="alert">AI 分析未成功，已使用本地规则草稿：{{ aiError }}</div>
        <div v-else-if="localMode" class="intake-draft-note">当前没有可用的多模态模型，以上为本地规则生成的草稿，可直接编辑后采用。</div>

        <form v-if="editing" class="cuoti-ai-preview-form" @submit.prevent="saveEdit">
          <label class="cuoti-ai-preview-field">
            <span>题目</span>
            <textarea v-model="copy.question" rows="4" spellcheck="false"></textarea>
          </label>
          <template v-if="variant === 'similar'">
            <label class="cuoti-ai-preview-field">
              <span>答案</span>
              <textarea v-model="copy.answer" rows="3" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-ai-preview-field">
              <span>解题思路</span>
              <textarea v-model="copy.analysis" rows="8" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-ai-preview-field">
              <span>看不清或无法判断（每行一条）</span>
              <textarea v-model="unclearText" rows="3"></textarea>
            </label>
          </template>
          <template v-else>
            <div class="cuoti-ai-preview-grid">
              <label class="cuoti-ai-preview-field">
                <span>专题</span>
                <input v-model="copy.topic" :list="topicListId" placeholder="例如：有理数">
                <datalist :id="topicListId">
                  <option v-for="topic in topics" :key="topic.id" :value="topic.name"></option>
                </datalist>
              </label>
              <label class="cuoti-ai-preview-field">
                <span>知识点</span>
                <input v-model="copy.point" placeholder="可不填">
              </label>
              <label class="cuoti-ai-preview-field">
                <span>错因</span>
                <select v-model="copy.cause">
                  <option v-for="item in causeOptions" :key="item" :value="item">{{ item }}</option>
                </select>
              </label>
              <label class="cuoti-ai-preview-field">
                <span>难度</span>
                <select v-model="copy.difficulty">
                  <option v-for="item in difficultyOptions" :key="item" :value="item">{{ item }}</option>
                </select>
              </label>
            </div>
            <label class="cuoti-ai-preview-field">
              <span>正确答案</span>
              <textarea v-model="copy.answer" rows="3" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-ai-preview-field">
              <span>解题思路</span>
              <textarea v-model="copy.analysis" rows="8" spellcheck="false"></textarea>
            </label>
            <p v-if="steps.length" class="cuoti-ai-preview-hint">分析过程会保留原样；需要修改解题思路可直接改上面的内容，采用后会回到录入页继续编辑。</p>
          </template>
        </form>

        <div v-else class="cuoti-ai-preview-view">
          <template v-if="variant === 'similar'">
            <div class="cuoti-ai-preview-field">
              <span>题目</span>
              <div class="cuoti-ai-preview-text">{{ copy.question || '—' }}</div>
            </div>
            <div class="cuoti-ai-preview-field">
              <span>答案</span>
              <div class="cuoti-ai-preview-text">{{ copy.answer || '—' }}</div>
            </div>
            <div class="cuoti-ai-preview-field">
              <span>解题思路</span>
              <div class="cuoti-ai-preview-text">{{ copy.analysis || '—' }}</div>
            </div>
            <div v-if="unclearList.length" class="cuoti-ai-preview-field">
              <span>看不清或无法判断</span>
              <div class="cuoti-ai-preview-text">{{ unclearList.join('\n') }}</div>
            </div>
          </template>
          <template v-else>
            <div class="cuoti-ai-preview-field">
              <span>题目</span>
              <div class="cuoti-ai-preview-text">{{ copy.question || '—' }}</div>
            </div>
            <div class="cuoti-ai-preview-grid">
              <div class="cuoti-ai-preview-field">
                <span>专题</span>
                <div class="cuoti-ai-preview-value">{{ copy.topic || '未分类' }}</div>
              </div>
              <div class="cuoti-ai-preview-field">
                <span>知识点</span>
                <div class="cuoti-ai-preview-value">{{ copy.point || '—' }}</div>
              </div>
              <div class="cuoti-ai-preview-field">
                <span>错因</span>
                <div class="cuoti-ai-preview-value">{{ copy.cause || '—' }}</div>
              </div>
              <div class="cuoti-ai-preview-field">
                <span>难度</span>
                <div class="cuoti-ai-preview-value">{{ copy.difficulty || '中' }}</div>
              </div>
            </div>
            <div class="cuoti-ai-preview-field">
              <span>正确答案</span>
              <div class="cuoti-ai-preview-text">{{ copy.answer || '—' }}</div>
            </div>
            <div class="cuoti-ai-preview-field">
              <span>解题思路</span>
              <div class="cuoti-ai-preview-text">{{ copy.analysis || '—' }}</div>
            </div>
            <div v-if="steps.length" class="cuoti-ai-preview-field">
              <span>分析过程</span>
              <ol class="cuoti-ai-preview-steps">
                <li v-for="(step, index) in steps" :key="index"><b>{{ step.title || '步骤' }}</b> {{ step.detail || '' }}</li>
              </ol>
            </div>
          </template>
        </div>
      </div>

      <footer v-if="editing" class="cuoti-ai-preview-actions">
        <span class="cuoti-ai-preview-count">修改只保留在本次预览中</span>
        <div>
          <button class="cuoti-btn" type="button" @click="cancelEdit">取消编辑</button>
          <button class="cuoti-btn cuoti-primary" type="button" @click="saveEdit">保存修改</button>
        </div>
      </footer>
      <footer v-else class="cuoti-ai-preview-actions">
        <span class="cuoti-ai-preview-count">{{ modelText }}</span>
        <div>
          <button class="cuoti-btn" type="button" @click="emit('dismiss')">取消</button>
          <button class="cuoti-btn" type="button" @click="startEdit">编辑</button>
          <button class="cuoti-btn cuoti-primary" type="button" @click="apply">采用并填入</button>
        </div>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.intake-draft-note {
  padding: 10px 12px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  background: var(--cuoti-surface-2);
  color: var(--cuoti-muted);
  font-size: 12px;
  line-height: 1.6;
}
.cuoti-ai-preview-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
