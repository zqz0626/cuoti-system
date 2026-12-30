<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { apiGet } from '../api/client'
import { bankFilterOptions, filterBankCards, gradeGroup, sortBankCards } from '../../../public/core/bank.js'
import { mergeBankCards, uniqueValues } from '../lib/dashboard'
import type { BankCard, DashboardData } from '../types'

const PAGE_SIZE = 20

const data = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')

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

onMounted(load)

const cards = computed<BankCard[]>(() => mergeBankCards(data.value))
const options = computed(() => ({
  topics: bankFilterOptions(cards.value, 'topic') as string[],
  points: bankFilterOptions(cards.value, 'point') as string[],
  causes: bankFilterOptions(cards.value, 'cause') as string[],
  tags: uniqueValues(cards.value.flatMap(card => card.tags || [])).sort((a, b) => a.localeCompare(b, 'zh-CN')),
  grades: [...new Set(cards.value.map(card => gradeGroup(card.grade || card.studentGrade || '')))],
}))
const filtered = computed<BankCard[]>(() => sortBankCards(filterBankCards(cards.value, filters), sort.value) as BankCard[])
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const pageList = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
const similarCount = computed(() => filtered.value.filter(card => card.type === 'similar').length)

watch(
  () => [filters.query, filters.type, filters.status, filters.topic, filters.point, filters.cause, filters.tag, filters.grade, sort.value],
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

function difficultyKind(value: string | undefined): string {
  if (value === '易') return 'easy'
  if (value === '难') return 'hard'
  if (value === '中') return 'medium'
  return ''
}
</script>

<template>
  <div class="v2-view v2-bank" data-testid="bank-view">
    <div class="v2-toolbar">
      <input v-model="filters.query" class="v2-input v2-search" type="search" placeholder="检索学生、专题、知识点、错因、标签、同类型题…">
      <span class="v2-count">共 {{ filtered.length }} 道 · 错题 {{ filtered.length - similarCount }} · 同类型题 {{ similarCount }}</span>
    </div>

    <div class="v2-toolbar v2-filter-row">
      <div class="v2-chips" role="group" aria-label="年级筛选">
        <button type="button" class="v2-chip" :data-active="filters.grade === 'all' ? 'true' : 'false'" @click="filters.grade = 'all'">全部年级</button>
        <button
          v-for="item in options.grades"
          :key="item"
          type="button"
          class="v2-chip"
          :data-active="filters.grade === item ? 'true' : 'false'"
          @click="filters.grade = item"
        >{{ item }}</button>
      </div>
      <select v-model="filters.type" class="v2-select" aria-label="类型">
        <option value="all">全部类型</option>
        <option value="wrong">错题</option>
        <option value="similar">同类型题</option>
      </select>
      <select v-model="filters.status" class="v2-select" aria-label="状态">
        <option value="all">全部状态</option>
        <option v-for="item in ['待分析', '已分析']" :key="item" :value="item">{{ item }}</option>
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
      题库还是空的。前往 <a href="/">旧版界面</a> 录入错题或同类型题。
    </div>
    <template v-else>
      <div class="cuoti-panel v2-table-panel">
        <div v-if="!pageList.length" class="cuoti-empty-mini">没有符合筛选条件的题目</div>
        <div v-else class="cuoti-table-wrap">
          <table class="cuoti-table">
            <thead>
              <tr>
                <th>
                  <button type="button" class="v2-sort-button" title="切换日期排序" @click="toggleSort">
                    日期 {{ sort === 'desc' ? '↓' : '↑' }}
                  </button>
                </th>
                <th>类型</th><th>学生</th><th>专题</th><th>知识点</th><th>错因</th><th>标签</th><th>难度</th><th>复习</th><th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="card in pageList" :key="card.relPath || `${card.studentName}-${card.date}-${card.topic}-${card.point}`">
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
                <td>{{ card.reviewCount || 0 }} 次</td>
                <td>{{ card.status === '已分析' ? '已分析' : '待分析' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="v2-pager">
          <button type="button" class="cuoti-btn v2-btn-sm" :disabled="page <= 1" @click="page -= 1">上一页</button>
          <span>第 {{ page }} / {{ pages }} 页</span>
          <button type="button" class="cuoti-btn v2-btn-sm" :disabled="page >= pages" @click="page += 1">下一页</button>
        </div>
      </div>
      <p class="v2-hint">
        新版题库为只读列表：查看完整题卡、编辑、AI 找同类型题和复习次数变更仍请在
        <a href="/">旧版界面</a> 操作。
      </p>
    </template>
  </div>
</template>
