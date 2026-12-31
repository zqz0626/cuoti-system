<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { apiGet, apiSend } from '../../api/client'
import { askAiRun } from '../../lib/ai-run'
import {
  candidateImages, difficultyKind, errorText, mediaSrc,
} from '../../lib/intake'
import type {
  IntakeImagePayload, SimilarCandidate, SimilarFindResult, SimilarSaveResponse,
} from '../../lib/intake'
import { renderMarkdown } from '../../lib/markdown'
import type { BankCard } from '../../types'
import SimilarAnalysisPanel from './SimilarAnalysisPanel.vue'

const props = withDefaults(defineProps<{
  wrongCards: BankCard[]
  modelValue: string
  /** 独立页面使用时隐藏面板内的重复标题，改为一行说明。 */
  standalone?: boolean
}>(), { standalone: false })

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'saved'): void
}>()

const pickPrefix = `intake-similar-pick-${useId()}`

const studentFilter = ref('all')
const query = ref('')
const count = ref(3)
const finding = ref(false)
const findError = ref('')
const findModel = ref('')
const sourceDetail = ref<{ body?: string; relPath?: string; images?: IntakeImagePayload[] } | null>(null)
const sourceDetailLoading = ref(false)
const sourceDetailError = ref('')
const items = ref<SimilarCandidate[]>([])
const selected = ref<number[]>([])
const editing = ref(false)
const saving = ref(false)
const saveError = ref('')
const saveMessage = ref('')
const savedResult = ref<SimilarSaveResponse | null>(null)
const analysisPath = ref('')

const sourcePath = computed<string>({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const students = computed<string[]>(() => {
  const names = props.wrongCards.map(card => String(card.studentName || card.student || '')).filter(Boolean)
  return [...new Set(names)]
})

const filteredCards = computed<BankCard[]>(() => {
  const keyword = query.value.trim().toLowerCase()
  return props.wrongCards.filter(card => {
    if (studentFilter.value !== 'all' && String(card.studentName || card.student || '') !== studentFilter.value) return false
    if (!keyword) return true
    return [card.topic, card.point, card.cause, card.source, card.date, ...(Array.isArray(card.tags) ? card.tags : [])]
      .filter(Boolean).join(' ').toLowerCase().includes(keyword)
  })
})

const selectedCard = computed<BankCard | null>(() => props.wrongCards.find(card => String(card.relPath || '') === props.modelValue) || null)
const selectedCount = computed(() => selected.value.length)
const allSelected = computed(() => items.value.length > 0 && selected.value.length === items.value.length)

async function loadSourceDetail(path: string) {
  sourceDetail.value = null
  sourceDetailError.value = ''
  if (!path) {
    sourceDetailLoading.value = false
    return
  }
  sourceDetailLoading.value = true
  try {
    const data = await apiGet<{ body?: string; relPath?: string; images?: IntakeImagePayload[] }>(`/api/card?path=${encodeURIComponent(path)}`)
    if (props.modelValue !== path) return
    sourceDetail.value = data || null
  } catch (cause) {
    if (props.modelValue !== path) return
    sourceDetailError.value = errorText(cause, '读取来源错题失败')
  } finally {
    if (props.modelValue === path) sourceDetailLoading.value = false
  }
}

onMounted(() => {
  if (props.modelValue) void loadSourceDetail(props.modelValue)
})

watch(() => props.modelValue, path => {
  items.value = []
  selected.value = []
  editing.value = false
  findModel.value = ''
  findError.value = ''
  saveError.value = ''
  saveMessage.value = ''
  savedResult.value = null
  analysisPath.value = ''
  void loadSourceDetail(path)
})

function resetCandidateMessages() {
  findError.value = ''
  saveError.value = ''
  saveMessage.value = ''
}

async function findSimilar() {
  if (finding.value) return
  if (!sourcePath.value) {
    findError.value = '先选择一道来源错题'
    return
  }
  const options = await askAiRun({
    scenario: 'similar_question',
    title: 'AI 找同类型题',
    description: `基于当前错题让 AI 生成 ${count.value} 道同类型题；结果先显示为候选，勾选后再写入题库。`,
    confirmLabel: '开始寻找',
  })
  if (!options) return
  finding.value = true
  findError.value = ''
  saveError.value = ''
  saveMessage.value = ''
  savedResult.value = null
  try {
    const data = await apiSend<SimilarFindResult>('POST', '/api/similar/find', {
      path: sourcePath.value,
      count: count.value,
      configId: options.configId,
      standardId: options.standardId,
      promptOverride: options.promptOverride,
    })
    const list = Array.isArray(data?.items) ? data.items : []
    if (!list.length) throw new Error('模型没有返回可写入题库的同类型题，请检查提示词后重试')
    items.value = list
    selected.value = list.map((_, index) => index)
    findModel.value = data.model || ''
    editing.value = false
  } catch (cause) {
    findError.value = errorText(cause, 'AI 找同类型题失败')
    items.value = []
    selected.value = []
    findModel.value = ''
  } finally {
    finding.value = false
  }
}

function addManualCandidate() {
  const card = selectedCard.value
  const difficultyRaw = String(card?.difficulty || '')
  items.value.push({
    type: 'similar',
    kind: 'similar',
    question: '',
    answer: '',
    analysis: '',
    similarity: '',
    topic: String(card?.topic && card.topic !== '未分类' ? card.topic : ''),
    topicId: card ? String(card.topicId || '') : '',
    point: String(card?.point || ''),
    cause: '',
    difficulty: ['易', '中', '难'].includes(difficultyRaw) ? difficultyRaw : '中',
    source: '手动录入',
    tags: [],
    notes: '',
    images: [],
    relatedWrongIds: [],
  })
  selected.value = [...selected.value, items.value.length - 1]
  editing.value = true
  resetCandidateMessages()
}

function clearCandidates() {
  items.value = []
  selected.value = []
  editing.value = false
  findModel.value = ''
  resetCandidateMessages()
}

function toggleAll() {
  if (editing.value) return
  selected.value = allSelected.value ? [] : items.value.map((_, index) => index)
}

function onTopicInput(item: SimilarCandidate) {
  // 旧版行为：手改专题后不再沿用原 topicId，保存时交给后端按专题判断。
  item.topicId = ''
}

function onDifficultyChange(item: SimilarCandidate) {
  if (!['易', '中', '难'].includes(String(item.difficulty || ''))) item.difficulty = '中'
}

function hasQuestionContent(item: SimilarCandidate): boolean {
  if (String(item.question || '').trim()) return true
  return candidateImages(item, 'question').some(image => mediaSrc(image.path || image.url))
}

async function saveSelected() {
  if (saving.value) return
  if (!items.value.length) {
    saveError.value = '还没有可写入的同类型题，先点“AI 找同类型题”或“手动添加一条”'
    return
  }
  const indexes = [...selected.value]
    .filter(index => Number.isInteger(index) && index >= 0 && index < items.value.length)
    .sort((left, right) => left - right)
  if (!indexes.length) {
    saveError.value = '至少勾选一道同类型题再写入题库'
    return
  }
  for (const index of indexes) {
    const item = items.value[index]
    if (item && !hasQuestionContent(item)) {
      saveError.value = `第 ${index + 1} 道同类型题缺少题目文字或图片`
      return
    }
  }
  saving.value = true
  saveError.value = ''
  saveMessage.value = ''
  savedResult.value = null
  try {
    const picked = indexes.map(index => items.value[index]).filter((item): item is SimilarCandidate => Boolean(item))
    const result = await apiSend<SimilarSaveResponse>('POST', '/api/similar/save', {
      items: picked,
      sourcePath: sourcePath.value || '',
    })
    const created = Number(result?.created || 0)
    const merged = Number(result?.merged || 0)
    savedResult.value = { items: Array.isArray(result?.items) ? result.items : [], created, merged }
    saveMessage.value = `已写入题库：新增 ${created} 道，合并 ${merged} 道`
    items.value = []
    selected.value = []
    editing.value = false
    emit('saved')
  } catch (cause) {
    saveError.value = errorText(cause, '写入题库失败')
  } finally {
    saving.value = false
  }
}

function selectSource(relPath: string) {
  if (finding.value || saving.value) return
  if (relPath === sourcePath.value) return
  sourcePath.value = relPath
}
</script>

<template>
  <section class="cuoti-panel intake-finder" :data-standalone="standalone ? 'true' : 'false'" data-testid="similar-finder">
    <div v-if="!standalone" class="cuoti-panel-head">
      <h3>AI 找同类型题</h3>
      <span>选一道错题作为来源，AI 生成候选题；勾选后写入题库</span>
    </div>
    <p v-else class="intake-finder-lead">选一道错题作为来源，AI 会生成候选题；确认后写入题库，并自动关联来源错题。</p>

    <div v-if="!wrongCards.length" class="cuoti-empty-mini">
      还没有错题可作为来源。先在「录入 → 错题」里录入几道错题，再回来找同类型题。
    </div>
    <template v-else>
      <div class="intake-finder-toolbar">
        <select v-model="studentFilter" class="v2-select" aria-label="按学生筛选来源错题">
          <option value="all">全部学生</option>
          <option v-for="name in students" :key="name" :value="name">{{ name }}</option>
        </select>
        <input
          v-model="query"
          class="v2-input intake-finder-search"
          type="search"
          placeholder="搜索来源错题的专题 / 知识点 / 错因 / 标签…"
          aria-label="搜索来源错题"
        >
        <label class="intake-count-label">
          生成数量
          <select v-model.number="count" class="v2-select" aria-label="AI 生成的同类型题数量" :disabled="finding">
            <option v-for="value in [1, 2, 3, 4, 5]" :key="value" :value="value">{{ value }} 道</option>
          </select>
        </label>
        <button
          type="button"
          class="cuoti-btn cuoti-primary"
          :disabled="finding"
          @click="findSimilar"
        >{{ finding ? 'AI 正在找题…' : 'AI 找同类型题' }}</button>
      </div>

      <div class="intake-finder-grid">
        <div class="intake-finder-list" role="listbox" aria-label="来源错题列表">
          <button
            v-for="card in filteredCards"
            :key="String(card.relPath || `${card.studentName}-${card.date}-${card.topic}-${card.point}`)"
            type="button"
            class="intake-source-card"
            role="option"
            :aria-selected="String(card.relPath || '') === sourcePath ? 'true' : 'false'"
            :data-active="String(card.relPath || '') === sourcePath ? 'true' : 'false'"
            :disabled="finding || saving"
            @click="selectSource(String(card.relPath || ''))"
          >
            <b>{{ card.topic || '未分类' }}<template v-if="card.point"> · {{ card.point }}</template></b>
            <small>{{ card.studentName || card.student || '通用' }} · {{ card.date || '' }} · {{ card.cause || '错因未填' }} · {{ card.difficulty || '难度未定' }}</small>
          </button>
          <div v-if="!filteredCards.length" class="cuoti-student-picker-empty">没有匹配的错题，换个学生或关键词试试。</div>
        </div>

        <div class="intake-source-summary">
          <template v-if="selectedCard">
            <div class="intake-summary-kicker">来源错题</div>
            <h4>{{ selectedCard.topic || '未分类' }}<template v-if="selectedCard.point"> · {{ selectedCard.point }}</template></h4>
            <p class="intake-summary-meta">
              {{ selectedCard.studentName || selectedCard.student || '通用' }} · {{ selectedCard.date || '日期未知' }} · {{ selectedCard.cause || '错因未填' }} · {{ selectedCard.difficulty || '难度未定' }} · {{ selectedCard.status || '待分析' }}
            </p>
            <div class="intake-source-detail">
              <div class="intake-source-detail-head">
                <span>错题摘要</span>
                <small v-if="sourceDetailLoading">读取中…</small>
              </div>
              <div v-if="sourceDetailError" class="v2-error" role="alert">{{ sourceDetailError }}</div>
              <div v-else-if="sourceDetail && sourceDetail.body" class="cuoti-md intake-source-body" v-html="renderMarkdown(sourceDetail.body)"></div>
              <p v-else class="v2-hint">
                {{ selectedCard.point ? `知识点：${selectedCard.point}。` : '' }}{{ selectedCard.source ? `来源：${selectedCard.source}。` : '' }}点“AI 找同类型题”后，AI 会读取这道错题的原题、答案和解析；也可以直接用下方的手动录入。
              </p>
            </div>
          </template>
          <div v-else-if="modelValue" class="cuoti-empty-mini">链接里指定的错题不在当前错题列表中（可能已删除或不是错题），请从左侧重新选择。</div>
          <div v-else class="cuoti-empty-mini">从左侧选一道错题作为来源，再点“AI 找同类型题”。</div>
        </div>
      </div>
    </template>

    <div class="intake-candidates-head">
      <b>候选题</b>
      <span v-if="items.length">共 {{ items.length }} 道，已选 {{ selectedCount }} 道</span>
      <span v-else-if="findError">本次没有可用候选</span>
      <span v-else>AI 返回或手动添加的候选题会出现在这里</span>
      <button type="button" class="cuoti-btn v2-btn-sm intake-manual-add" :disabled="finding || saving" @click="addManualCandidate">+ 手动添加一条</button>
    </div>

    <div v-if="findError" class="v2-error" role="alert">
      {{ findError }}
      <button v-if="sourcePath" class="cuoti-btn v2-btn-sm" type="button" :disabled="finding" @click="findSimilar">重试</button>
    </div>

    <template v-if="items.length">
      <div class="intake-finder-hint">
        <b>{{ editing ? '正在编辑 AI 结果' : '写入前可以先看一眼' }}</b>
        <span v-if="editing">可以修改题目、答案、解析、相似点和来源；点“完成编辑”回到预览，再写入题库。</span>
        <span v-else>结果会保存为题库里的“同类型题”，并自动关联当前错题；取消勾选的不写入。</span>
        <span v-if="findModel" class="intake-finder-model">模型：{{ findModel }}</span>
      </div>

      <div class="intake-candidate-list">
        <article v-for="(item, index) in items" :key="index" class="cuoti-similar-preview-item" :class="{ 'is-editing': editing }">
          <input
            :id="`${pickPrefix}-${index}`"
            v-model="selected"
            type="checkbox"
            :value="index"
            :disabled="editing"
            :aria-label="`选择同类型题 ${index + 1}`"
          >
          <div v-if="editing" class="cuoti-similar-preview-body cuoti-similar-edit-body">
            <div class="cuoti-similar-preview-top"><span class="cuoti-similar-preview-no">同类型题 {{ index + 1 }}</span></div>
            <div class="cuoti-similar-edit-grid">
              <label class="cuoti-similar-edit-field">
                <span>专题</span>
                <input v-model="item.topic" placeholder="专题" @input="onTopicInput(item)">
              </label>
              <label class="cuoti-similar-edit-field">
                <span>知识点</span>
                <input v-model="item.point" placeholder="知识点">
              </label>
              <label class="cuoti-similar-edit-field">
                <span>错因</span>
                <input v-model="item.cause" placeholder="错因">
              </label>
              <label class="cuoti-similar-edit-field">
                <span>难度</span>
                <select v-model="item.difficulty" @change="onDifficultyChange(item)">
                  <option value="易">易</option>
                  <option value="中">中</option>
                  <option value="难">难</option>
                </select>
              </label>
            </div>
            <label class="cuoti-similar-edit-field">
              <span>题目</span>
              <textarea v-model="item.question" rows="5" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>答案</span>
              <textarea v-model="item.answer" rows="3" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>解答 / 解析</span>
              <textarea v-model="item.analysis" rows="7" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>相似点</span>
              <textarea v-model="item.similarity" rows="2" spellcheck="false"></textarea>
            </label>
            <label class="cuoti-similar-edit-field">
              <span>来源</span>
              <input v-model="item.source" placeholder="来源">
            </label>
            <div v-if="candidateImages(item, 'question').length || candidateImages(item, 'solution').length" class="intake-candidate-images">
              <img
                v-for="(image, imageIndex) in candidateImages(item, 'question')"
                :key="`q-${imageIndex}`"
                class="intake-media"
                :src="mediaSrc(image.path || image.url)"
                :alt="image.name || '题目图片'"
                loading="lazy"
              >
              <img
                v-for="(image, imageIndex) in candidateImages(item, 'solution')"
                :key="`s-${imageIndex}`"
                class="intake-media"
                :src="mediaSrc(image.path || image.url)"
                :alt="image.name || '解答图片'"
                loading="lazy"
              >
            </div>
          </div>
          <label v-else :for="`${pickPrefix}-${index}`" class="cuoti-similar-preview-body">
            <div class="cuoti-similar-preview-top">
              <span class="cuoti-similar-preview-no">同类型题 {{ index + 1 }}</span>
              <span class="cuoti-pill" :data-kind="difficultyKind(item.difficulty)">{{ item.difficulty || '难度未定' }}</span>
            </div>
            <div class="cuoti-similar-preview-meta">
              {{ item.topic || '未分类' }}<template v-if="item.point"> · {{ item.point }}</template><template v-if="item.cause"> · {{ item.cause }}</template>
            </div>
            <div class="cuoti-similar-preview-block">
              <div class="cuoti-similar-preview-label">题目</div>
              <div class="cuoti-md" v-html="renderMarkdown(item.question || '（见题目图片）')"></div>
              <img
                v-for="(image, imageIndex) in candidateImages(item, 'question')"
                :key="`q-${imageIndex}`"
                class="intake-media"
                :src="mediaSrc(image.path || image.url)"
                :alt="image.name || '题目图片'"
                loading="lazy"
              >
            </div>
            <div v-if="item.analysis" class="cuoti-similar-preview-block">
              <div class="cuoti-similar-preview-label">解答 / 解析</div>
              <div class="cuoti-md" v-html="renderMarkdown(item.analysis)"></div>
            </div>
            <div v-if="item.answer" class="cuoti-similar-preview-block">
              <div class="cuoti-similar-preview-label">答案</div>
              <div class="cuoti-md" v-html="renderMarkdown(item.answer)"></div>
            </div>
            <img
              v-for="(image, imageIndex) in candidateImages(item, 'solution')"
              :key="`s-${imageIndex}`"
              class="intake-media"
              :src="mediaSrc(image.path || image.url)"
              :alt="image.name || '解答图片'"
              loading="lazy"
            >
            <div v-if="item.similarity" class="cuoti-similar-preview-similarity">
              <b>相似点</b><span>{{ item.similarity }}</span>
            </div>
            <div v-if="item.source" class="cuoti-similar-preview-source">来源：{{ item.source }}</div>
            <div v-if="item.tags && item.tags.length" class="intake-candidate-tags">
              <span v-for="tag in item.tags" :key="tag" class="cuoti-tag-chip">{{ tag }}</span>
            </div>
          </label>
        </article>
      </div>

      <div class="intake-finder-actions">
        <label class="v2-check intake-select-all">
          <input type="checkbox" :checked="allSelected" :disabled="editing" @change="toggleAll">
          <span>已选 <b>{{ selectedCount }}</b> / {{ items.length }} 道</span>
        </label>
        <div class="intake-finder-action-buttons">
          <button type="button" class="cuoti-btn v2-btn-sm" :disabled="saving || finding" @click="clearCandidates">清空候选</button>
          <button type="button" class="cuoti-btn" :disabled="saving" @click="editing = !editing">{{ editing ? '完成编辑' : '编辑' }}</button>
          <button type="button" class="cuoti-btn cuoti-primary" :disabled="saving || finding || editing" @click="saveSelected">
            {{ saving ? '写入中…' : `写入题库（${selectedCount} 道）` }}
          </button>
        </div>
      </div>
      <p v-if="editing" class="v2-hint">编辑状态下暂不能勾选；点“完成编辑”确认修改后再勾选/写入。</p>
    </template>

    <div v-if="saveError" class="v2-error" role="alert">{{ saveError }}</div>
    <div v-if="saveMessage" class="v2-message" role="status">{{ saveMessage }}</div>

    <div v-if="savedResult" class="intake-saved" role="status">
      <div class="intake-saved-head">
        <b>已写入题库</b>
        <span>新增 {{ savedResult.created || 0 }} 道 · 合并 {{ savedResult.merged || 0 }} 道</span>
      </div>
      <ul class="intake-saved-list">
        <li v-for="(saved, index) in savedResult.items" :key="saved.relPath || saved.id || index">
          <div>
            <b>{{ saved.topic || '未分类' }}<template v-if="saved.point"> · {{ saved.point }}</template></b>
            <small>
              {{ saved.relPath || saved.id || '' }}<template v-if="saved.relatedWrongs && saved.relatedWrongs.length"> · 已关联错题 {{ saved.relatedWrongs.length }} 道</template>
            </small>
          </div>
          <button
            v-if="saved.relPath || saved.id"
            type="button"
            class="cuoti-btn v2-btn-sm"
            @click="analysisPath = String(saved.relPath || saved.id)"
          >同类型题分析</button>
        </li>
      </ul>
      <p class="v2-hint">重复的同类型题会自动合并并补上与原错题的关联，不会重复写入。</p>
    </div>

    <SimilarAnalysisPanel
      v-if="analysisPath"
      :path="analysisPath"
      @close="analysisPath = ''"
      @changed="emit('saved')"
    />
  </section>
</template>

<style scoped>
.intake-finder {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.intake-finder-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.intake-finder-search {
  flex: 1 1 220px;
  min-width: 160px;
}
.intake-count-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--cuoti-muted);
  font-size: 12px;
}
.intake-count-label .v2-select {
  width: auto;
}
.intake-finder-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 12px;
  min-width: 0;
}
.intake-finder-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 230px;
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--cuoti-border);
  border-radius: 12px;
  background: var(--cuoti-surface-2);
}
.intake-source-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.intake-source-card:hover {
  border-color: var(--cuoti-border-strong);
}
.intake-source-card[data-active="true"] {
  border-color: var(--cuoti-accent);
  background: color-mix(in srgb, var(--cuoti-accent) 10%, var(--cuoti-surface));
}
.intake-source-card:disabled {
  cursor: default;
  opacity: 0.7;
}
.intake-source-card b {
  font-size: 13px;
}
.intake-source-card small {
  color: var(--cuoti-muted);
  font-size: 11px;
}
.intake-source-summary {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--cuoti-border);
  border-radius: 12px;
  background: var(--cuoti-surface);
}
.intake-source-summary h4 {
  margin: 0;
  font-size: 15px;
}
.intake-source-summary .cuoti-empty-mini {
  padding: 18px 10px;
  margin: 0;
}
.intake-summary-kicker {
  color: var(--cuoti-accent);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .12em;
}
.intake-summary-meta {
  margin: 0;
  color: var(--cuoti-muted);
  font-size: 12px;
  line-height: 1.6;
}
.intake-source-detail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 170px;
  overflow: auto;
  padding-top: 8px;
  border-top: 1px dashed var(--cuoti-border);
}
.intake-source-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--cuoti-muted);
  font-size: 11px;
  font-weight: 600;
}
.intake-source-detail-head small {
  font-weight: 400;
}
.intake-source-body {
  font-size: 12.5px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.intake-source-body h2 {
  margin: 8px 0 4px;
  font-size: 13px;
}
.intake-source-body p {
  margin: 4px 0;
}
.intake-candidates-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--cuoti-border);
  color: var(--cuoti-muted);
  font-size: 12px;
}
.intake-candidates-head b {
  color: var(--cuoti-text);
  font-size: 13px;
}
.intake-manual-add {
  margin-left: auto;
}
.intake-finder-hint {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 13px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 18%, var(--cuoti-border));
  border-radius: 11px;
  background: color-mix(in srgb, var(--cuoti-accent) 5%, var(--cuoti-surface));
  color: var(--cuoti-muted);
  font-size: 12px;
  line-height: 1.65;
}
.intake-finder-hint b {
  color: var(--cuoti-text);
  font-size: 13px;
}
.intake-finder-model {
  font-size: 11px;
}
.intake-candidate-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.intake-candidate-list .cuoti-similar-preview-item {
  padding: 15px 16px;
}
.intake-candidate-images {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.intake-media {
  display: block;
  max-width: 100%;
  max-height: 260px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  object-fit: contain;
  background: var(--cuoti-surface-2);
}
.intake-candidate-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.intake-finder-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.intake-finder-action-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.intake-select-all {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  color: var(--cuoti-muted);
  font-size: 12px;
}
.intake-select-all b {
  color: var(--cuoti-text);
}
.intake-saved {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 13px 15px;
  border: 1px solid color-mix(in srgb, var(--cuoti-green) 35%, var(--cuoti-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--cuoti-green) 6%, var(--cuoti-surface));
}
.intake-saved-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.intake-saved-head b {
  color: var(--cuoti-green);
  font-size: 13px;
}
.intake-saved-head span {
  color: var(--cuoti-muted);
  font-size: 12px;
}
.intake-saved-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.intake-saved-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--cuoti-border);
  border-radius: 9px;
  background: var(--cuoti-surface);
}
.intake-saved-list li > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.intake-saved-list b {
  font-size: 13px;
}
.intake-saved-list small {
  color: var(--cuoti-muted);
  font-size: 11px;
  word-break: break-all;
}
.intake-finder-lead {
  margin: 0 0 14px;
  color: var(--cuoti-muted);
  font-size: 12.5px;
  line-height: 1.65;
}
@media (max-width: 760px) {
  .intake-finder-grid {
    grid-template-columns: 1fr;
  }
  .intake-manual-add {
    margin-left: 0;
  }
  .intake-saved-list li {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
