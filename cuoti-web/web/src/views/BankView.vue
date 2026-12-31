<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { apiGet } from '../api/client'
import { bankFilterOptions, filterBankCards, gradeGroup, sortBankCards } from '../lib/core/bank.js'
import { mergeBankCards, uniqueValues } from '../lib/dashboard'
import { readPageSize, writePageSize } from '../lib/cuoti-page-size'
import {
  BANK_PAGE_SIZES,
  adjustCardReview,
  difficultyKind,
  normalizeCardStatus,
  statusTone,
  updateCardFields,
} from '../lib/bank-card'
import { DEFAULT_CAUSES } from '../lib/student-profiles'
import BankCardDetailModal from '../components/BankCardDetailModal.vue'
import type { BankCard, DashboardData, StudentSummary } from '../types'

const data = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')
const pageSize = ref(readPageSize('error', BANK_PAGE_SIZES, 10))

const filters = reactive({
  query: '',
  type: 'all',
  status: 'all',
  topic: 'all',
  point: 'all',
  cause: 'all',
  tag: 'all',
  grade: 'all',
})
const sort = ref<'desc' | 'asc'>('desc')
const page = ref(1)

const reviewEdit = ref(false)
const reviewPending = ref('')
const statusPending = ref('')
const reviewNotice = ref('')
const cardPath = ref('')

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
    /* 静默刷新失败时保留本地最新状态 */
  }
}

onMounted(load)

const cards = computed<BankCard[]>(() => mergeBankCards(data.value))

const gradeOptions = computed(() => {
  const counts = new Map<string, number>()
  for (const card of cards.value) {
    const item = gradeGroup(card.grade || card.studentGrade || '')
    counts.set(item, (counts.get(item) || 0) + 1)
  }
  const order = ['七年级', '八年级', '九年级', '其他']
  return [...counts.entries()]
    .sort((left, right) => order.indexOf(left[0]) - order.indexOf(right[0]))
    .map(([id, count]) => ({ id, count }))
})

const options = computed(() => ({
  statuses: bankFilterOptions(cards.value, 'status') as string[],
  topics: bankFilterOptions(cards.value, 'topic') as string[],
  points: bankFilterOptions(cards.value, 'point') as string[],
  causes: bankFilterOptions(cards.value, 'cause') as string[],
  tags: uniqueValues(cards.value.flatMap(card => card.tags || [])).sort((a, b) => a.localeCompare(b, 'zh-CN')),
  grades: gradeOptions.value.map(item => item.id),
}))

watch(options, opts => {
  if (filters.status !== 'all' && !opts.statuses.includes(filters.status)) filters.status = 'all'
  if (filters.topic !== 'all' && !opts.topics.includes(filters.topic)) filters.topic = 'all'
  if (filters.point !== 'all' && !opts.points.includes(filters.point)) filters.point = 'all'
  if (filters.cause !== 'all' && !opts.causes.includes(filters.cause)) filters.cause = 'all'
  if (filters.tag !== 'all' && !opts.tags.includes(filters.tag)) filters.tag = 'all'
  if (filters.grade !== 'all' && !opts.grades.includes(filters.grade)) filters.grade = 'all'
  if (filters.type !== 'all' && !['wrong', 'similar'].includes(filters.type)) filters.type = 'all'
})

const filtered = computed<BankCard[]>(() => sortBankCards(filterBankCards(cards.value, { ...filters }), sort.value) as BankCard[])
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize.value)))
const pageSafe = computed(() => Math.min(Math.max(1, page.value), pages.value))
const pageList = computed(() => filtered.value.slice((pageSafe.value - 1) * pageSize.value, pageSafe.value * pageSize.value))
const similarCount = computed(() => filtered.value.filter(card => card.type === 'similar').length)
const reviewTotal = computed(() => cards.value.reduce((sum, card) => sum + (Number(card.reviewCount) || 0), 0))
const summaryText = computed(() => (
  `共 ${filtered.value.length} 道 · 错题 ${filtered.value.length - similarCount.value} · 同类型题 ${similarCount.value} · 累计复习 ${reviewTotal.value} 次`
))
const hasActiveFilters = computed(() => Boolean(filters.query.trim())
  || filters.grade !== 'all'
  || filters.type !== 'all'
  || filters.status !== 'all'
  || filters.topic !== 'all'
  || filters.point !== 'all'
  || filters.cause !== 'all'
  || filters.tag !== 'all')
const emptyText = computed(() => (hasActiveFilters.value ? '没有符合筛选条件的题目' : '题库还是空的'))

const wrongCards = computed<BankCard[]>(() => cards.value
  .filter(card => card.type !== 'similar' && card.kind !== 'similar')
  .slice()
  .sort((left, right) => String(right.date || '').localeCompare(String(left.date || ''))))

watch(
  () => [filters.query, filters.type, filters.status, filters.topic, filters.point, filters.cause, filters.tag, filters.grade, sort.value, pageSize.value],
  () => { page.value = 1 },
)
watch(pages, total => { if (page.value > total) page.value = total })

function resetFilters() {
  filters.query = ''
  filters.type = 'all'
  filters.status = 'all'
  filters.topic = 'all'
  filters.point = 'all'
  filters.cause = 'all'
  filters.tag = 'all'
  filters.grade = 'all'
}

function toggleSort() {
  sort.value = sort.value === 'desc' ? 'asc' : 'desc'
}

function onPageSizeChange(event: Event) {
  const value = Number((event.target as HTMLSelectElement).value)
  if (!BANK_PAGE_SIZES.includes(value)) return
  pageSize.value = value
  writePageSize('error', value)
}

function cardPathOf(card: BankCard): string {
  return String(card.relPath || card.id || '')
}

function openCard(path: string | undefined) {
  const value = String(path || '')
  if (value) cardPath.value = value
}

function flash(message: string) {
  reviewNotice.value = message
}

// ------------------------------------------------------------------ 列表行内：复习次数 / 状态

function applyReviewCount(path: string, count: unknown) {
  const root = data.value
  if (!root || count === null || count === undefined) return
  const next = Math.max(0, Number(count) || 0)
  let first = true
  let delta = 0
  const updateCard = (card: BankCard, student: StudentSummary | null = null) => {
    if (card.relPath !== path) return
    const previous = Math.max(0, Number(card.reviewCount) || 0)
    if (first) {
      delta = next - previous
      first = false
    }
    card.reviewCount = next
    if (student && typeof student.reviewTotal === 'number') {
      student.reviewTotal = Math.max(0, student.reviewTotal + (next - previous))
    }
  }
  for (const student of root.students || []) {
    for (const card of student.cards || []) updateCard(card, student)
    for (const card of student.similar || []) updateCard(card)
  }
  for (const card of root.similarQuestions || []) updateCard(card)
  for (const card of root.recent || []) updateCard(card)
  const isWrongCard = (root.students || []).some(student => (student.cards || []).some(card => card.relPath === path))
  if (isWrongCard && root.totals) {
    root.totals.reviewTotal = Math.max(0, (Number(root.totals.reviewTotal) || 0) + delta)
  }
}

async function stepReview(card: BankCard, delta: number) {
  const path = cardPathOf(card)
  if (!path || !delta || reviewPending.value === path) return
  const current = Math.max(0, Number(card.reviewCount) || 0)
  if (current + delta < 0) return
  reviewPending.value = path
  reviewNotice.value = ''
  try {
    const result = await adjustCardReview(path, delta)
    applyReviewCount(path, result?.reviewCount ?? Math.max(0, current + delta))
    void refresh()
  } catch (cause) {
    flash(`复习次数没有更新：${(cause as Error).message || String(cause)}`)
  } finally {
    reviewPending.value = ''
  }
}

function applyCardStatus(path: string, status: '待分析' | '已分析') {
  const root = data.value
  if (!root) return
  const update = (card: BankCard, student: StudentSummary | null = null) => {
    if (!card || card.relPath !== path) return
    const previous = card.status
    card.status = status
    const isSimilar = card.type === 'similar' || card.kind === 'similar'
    if (student && !isSimilar && previous !== status) {
      const before = previous === '待分析' ? 1 : 0
      const after = status === '待分析' ? 1 : 0
      if (before !== after) {
        student.unanalyzed = Math.max(0, Number(student.unanalyzed || 0) + after - before)
        if (root.totals) root.totals.unanalyzed = Math.max(0, Number(root.totals.unanalyzed || 0) + after - before)
      }
    }
  }
  for (const student of root.students || []) {
    for (const card of student.cards || []) update(card, student)
    for (const card of student.similar || []) update(card)
  }
  for (const card of root.similarQuestions || []) update(card)
  for (const card of root.recent || []) update(card)
}

async function onRowStatusChange(card: BankCard, event: Event) {
  const select = event.target as HTMLSelectElement
  const path = cardPathOf(card)
  const next = normalizeCardStatus(select.value)
  const previous = normalizeCardStatus(card.status)
  if (!path || next === previous) return
  if (statusPending.value) {
    select.value = previous
    return
  }
  statusPending.value = path
  select.disabled = true
  reviewNotice.value = ''
  try {
    await updateCardFields(path, { status: next })
    applyCardStatus(path, next)
    void refresh()
  } catch (cause) {
    select.value = previous
    select.disabled = false
    flash(`题卡状态没有更新：${(cause as Error).message || String(cause)}`)
  } finally {
    statusPending.value = ''
  }
}
</script>

<template>
  <div class="v2-view v2-bank" data-testid="bank-view">
    <div class="v2-toolbar">
      <input v-model="filters.query" class="v2-input v2-search" type="search" placeholder="检索学生、专题、知识点、错因、标签、同类型题…">
      <span class="v2-count">{{ summaryText }}</span>
      <RouterLink class="cuoti-btn" to="/intake?kind=wrong">录入错题</RouterLink>
      <RouterLink class="cuoti-btn" to="/compose">去组卷</RouterLink>
    </div>

    <div class="v2-toolbar v2-filter-row">
      <div class="v2-chips" role="group" aria-label="年级筛选">
        <button type="button" class="v2-chip" :data-active="filters.grade === 'all' ? 'true' : 'false'" @click="filters.grade = 'all'">全部 {{ cards.length }}</button>
        <button
          v-for="item in gradeOptions"
          :key="item.id"
          type="button"
          class="v2-chip"
          :data-active="filters.grade === item.id ? 'true' : 'false'"
          @click="filters.grade = item.id"
        >{{ item.id }} {{ item.count }}</button>
      </div>
      <select v-model="filters.type" class="v2-select" aria-label="类型">
        <option value="all">全部类型</option>
        <option value="wrong">错题</option>
        <option value="similar">同类型题</option>
      </select>
      <select v-model="filters.status" class="v2-select" aria-label="状态">
        <option value="all">全部状态</option>
        <option v-for="item in options.statuses" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-model="filters.topic" class="v2-select" aria-label="专题">
        <option value="all">全部专题</option>
        <option v-for="item in options.topics" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-model="filters.point" class="v2-select" aria-label="知识点">
        <option value="all">全部知识点</option>
        <option v-for="item in options.points" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-model="filters.cause" class="v2-select" aria-label="错因">
        <option value="all">全部错因</option>
        <option v-for="item in options.causes" :key="item" :value="item">{{ item }}</option>
      </select>
      <select v-model="filters.tag" class="v2-select" aria-label="标签">
        <option value="all">全部标签</option>
        <option v-for="item in options.tags" :key="item" :value="item">{{ item }}</option>
      </select>
      <button type="button" class="cuoti-btn v2-btn-sm" @click="resetFilters">重置筛选</button>
    </div>

    <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="!cards.length" class="cuoti-panel cuoti-empty-mini">
      题库还是空的。可以先去<RouterLink to="/intake?kind=wrong">录入错题</RouterLink>，或到<RouterLink to="/intake">录入页</RouterLink>补充同类型题。
    </div>
    <template v-else>
      <div v-if="reviewNotice" class="cuoti-error bank-notice" role="alert">
        {{ reviewNotice }}
        <button class="cuoti-btn v2-btn-sm" type="button" @click="reviewNotice = ''">知道了</button>
      </div>
      <div class="cuoti-panel v2-table-panel">
        <div class="cuoti-panel-head">
          <h3>全部题目</h3>
          <div class="cuoti-bank-head-actions">
            <button
              type="button"
              class="cuoti-review-toggle"
              title="同时开启复习次数和状态改动"
              aria-label="同时开启复习次数和状态改动"
              :data-active="reviewEdit ? 'true' : 'false'"
              @click="reviewEdit = !reviewEdit"
            >{{ reviewEdit ? '锁定' : '开启改动' }}</button>
            <span>点一行看题卡</span>
          </div>
        </div>
        <div v-if="!pageList.length" class="cuoti-empty-mini">{{ emptyText }}</div>
        <div v-else class="cuoti-table-wrap">
          <table class="cuoti-table">
            <thead>
              <tr>
                <th>
                  <button type="button" class="v2-sort-button" title="切换日期排序" @click="toggleSort">
                    日期 {{ sort === 'desc' ? '↓' : '↑' }}
                  </button>
                </th>
                <th>类型</th><th>学生</th><th>专题</th><th>知识点</th><th>错因</th><th>标签</th><th>难度</th><th class="cuoti-review-head">复习</th><th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="card in pageList"
                :key="cardPathOf(card) || `${card.studentName}-${card.date}-${card.topic}-${card.point}`"
                :data-card="cardPathOf(card)"
                @click="openCard(cardPathOf(card))"
              >
                <td>{{ card.date }}</td>
                <td>
                  <span class="cuoti-bank-type" :data-type="card.type === 'similar' ? 'similar' : 'wrong'">
                    {{ card.type === 'similar' ? '同类型题' : '错题' }}
                  </span>
                </td>
                <td>{{ card.studentName || card.student || '通用' }}</td>
                <td>{{ card.topic }}</td>
                <td>{{ card.point || '—' }}</td>
                <td>{{ card.cause }}</td>
                <td>
                  <span v-if="card.tags && card.tags.length" class="cuoti-row-tags">
                    <span v-for="tag in card.tags" :key="tag" class="cuoti-tag-chip">{{ tag }}</span>
                  </span>
                  <span v-else class="cuoti-tags-empty">—</span>
                </td>
                <td><span class="cuoti-pill" :data-kind="difficultyKind(card.difficulty)">{{ card.difficulty }}</span></td>
                <td class="cuoti-review-td">
                  <span v-if="reviewEdit" class="cuoti-review-control">
                    <button
                      type="button"
                      class="cuoti-review-step"
                      :disabled="reviewPending === cardPathOf(card) || (Number(card.reviewCount) || 0) <= 0"
                      aria-label="复习次数减一"
                      @click.stop="stepReview(card, -1)"
                    >−</button>
                    <span class="cuoti-review-value">{{ Number(card.reviewCount) || 0 }} 次</span>
                    <button
                      type="button"
                      class="cuoti-review-step"
                      :disabled="reviewPending === cardPathOf(card)"
                      aria-label="复习次数加一"
                      @click.stop="stepReview(card, 1)"
                    >+</button>
                  </span>
                  <span v-else class="cuoti-review-locked">{{ Number(card.reviewCount) || 0 }} 次</span>
                </td>
                <td class="cuoti-status-td" @click.stop>
                  <select
                    v-if="reviewEdit"
                    class="cuoti-status-select"
                    :data-status-tone="statusTone(card.status)"
                    :value="normalizeCardStatus(card.status)"
                    :disabled="statusPending === cardPathOf(card)"
                    aria-label="切换题目状态"
                    @change="onRowStatusChange(card, $event)"
                  >
                    <option value="待分析">待分析</option>
                    <option value="已分析">已分析</option>
                  </select>
                  <span v-else class="cuoti-pill">{{ card.status === '已分析' ? '已分析' : '待分析' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="cuoti-pager-row">
          <label class="cuoti-page-size">每页
            <select :value="pageSize" aria-label="每页数量" @change="onPageSizeChange">
              <option v-for="size in BANK_PAGE_SIZES" :key="size" :value="size">{{ size }}</option>
            </select> 题
          </label>
          <div v-if="pages > 1" class="cuoti-pagination">
            <button type="button" class="cuoti-page-btn" :disabled="pageSafe <= 1" @click="page = pageSafe - 1">← 上一页</button>
            <span class="cuoti-page-current">第 {{ pageSafe }} / {{ pages }} 页</span>
            <button type="button" class="cuoti-page-btn" :disabled="pageSafe >= pages" @click="page = pageSafe + 1">下一页 →</button>
          </div>
        </div>
      </div>
      <p class="v2-hint">
        默认列表只读。点「开启改动」后可直接在列表调整复习次数和状态；点任意一行查看完整题卡、编辑分类与正文，或对题目使用 AI 分析与 AI 找同类型题。
      </p>
    </template>

    <BankCardDetailModal
      v-if="cardPath"
      :path="cardPath"
      :nav-cards="cards"
      :wrong-cards="wrongCards"
      :causes="DEFAULT_CAUSES"
      @close="cardPath = ''"
      @changed="refresh"
    />
  </div>
</template>

<style scoped>
.bank-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
}
</style>
