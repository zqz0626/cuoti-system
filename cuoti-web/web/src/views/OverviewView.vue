<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { apiGet } from '../api/client'
import type { BankCard, DashboardData, TopicCount } from '../types'

const data = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')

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

const totals = computed(() => data.value?.totals)
const trend = computed(() => data.value?.trend || [])
const trendMax = computed(() => Math.max(1, ...trend.value.map(item => item.count)))
const trendTotal = computed(() => trend.value.reduce((sum, item) => sum + item.count, 0))
const recent = computed(() => (data.value?.recent || []).slice(0, 8))

function trendHeight(item: TopicCount | { count: number }): string {
  return `${Math.max(3, (Number(item.count) || 0) / trendMax.value * 100)}%`
}

function barWidth(item: TopicCount, items: TopicCount[]): string {
  const max = Math.max(1, ...items.map(entry => entry.count))
  return `${Math.max(3, item.count / max * 100)}%`
}

function barPercent(item: TopicCount, items: TopicCount[]): number {
  const total = items.reduce((sum, entry) => sum + entry.count, 0) || 1
  return Math.round(item.count / total * 100)
}

function cardStudent(card: BankCard): string {
  return card.studentName || card.student || '—'
}
</script>

<template>
  <div class="v2-view" data-testid="overview-view">
    <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <template v-else-if="data && totals">
      <div class="cuoti-stats-strip">
        <div class="cuoti-stat" data-kind="users">
          <div class="cuoti-stat-top"><span>学生</span></div>
          <div class="cuoti-stat-value">{{ totals.students }}</div>
          <div class="cuoti-stat-note">正在跟踪的学生</div>
        </div>
        <div class="cuoti-stat" data-kind="book">
          <div class="cuoti-stat-top"><span>错题总数</span></div>
          <div class="cuoti-stat-value">{{ totals.cards }}</div>
          <div class="cuoti-stat-note">已归档的错题卡</div>
        </div>
        <div class="cuoti-stat" data-kind="week">
          <div class="cuoti-stat-top"><span>本周新增</span></div>
          <div class="cuoti-stat-value">{{ totals.thisWeek }}</div>
          <div class="cuoti-stat-note">从周一开始统计</div>
        </div>
        <div class="cuoti-stat" data-kind="alert">
          <div class="cuoti-stat-top"><span>待分析</span></div>
          <div class="cuoti-stat-value">{{ totals.unanalyzed }}</div>
          <div class="cuoti-stat-note">还没写完解析</div>
        </div>
      </div>

      <div class="cuoti-panel">
        <div class="cuoti-panel-head">
          <h3>最近 8 周新增错题</h3>
          <span>8 周共 {{ trendTotal }} 道 · 周均 {{ trend.length ? (trendTotal / trend.length).toFixed(1) : '0.0' }} 道</span>
        </div>
        <div class="cuoti-trend-wrap">
          <div v-for="(item, index) in trend" :key="item.label" class="cuoti-trend-col">
            <div class="cuoti-trend-count">{{ item.count || '' }}</div>
            <div class="cuoti-trend-track">
              <div class="cuoti-trend-bar" :data-current="index === trend.length - 1 ? 'true' : undefined" :style="{ height: trendHeight(item) }" />
            </div>
            <div class="cuoti-trend-label">{{ item.label }}</div>
          </div>
        </div>
      </div>

      <div class="cuoti-cols">
        <div class="cuoti-panel">
          <div class="cuoti-panel-head"><h3>专题分布</h3><span>Top 8</span></div>
          <div v-if="!data.topics.length" class="cuoti-empty-mini">还没有数据</div>
          <div v-for="(item, index) in data.topics" :key="item.name" class="cuoti-rank-row">
            <div class="cuoti-rank">{{ String(index + 1).padStart(2, '0') }}</div>
            <div>
              <div class="cuoti-rank-label">
                <span :title="item.name">{{ item.name }}</span>
                <span>{{ item.count }} · {{ barPercent(item, data.topics) }}%</span>
              </div>
              <div class="cuoti-rank-track">
                <div class="cuoti-rank-fill" :style="{ width: barWidth(item, data.topics), background: 'var(--cuoti-accent)' }" />
              </div>
            </div>
          </div>
        </div>
        <div class="cuoti-panel">
          <div class="cuoti-panel-head"><h3>错因分布</h3><span>Top 8</span></div>
          <div v-if="!data.causes.length" class="cuoti-empty-mini">还没有数据</div>
          <div v-for="(item, index) in data.causes" :key="item.name" class="cuoti-rank-row">
            <div class="cuoti-rank">{{ String(index + 1).padStart(2, '0') }}</div>
            <div>
              <div class="cuoti-rank-label">
                <span :title="item.name">{{ item.name }}</span>
                <span>{{ item.count }} · {{ barPercent(item, data.causes) }}%</span>
              </div>
              <div class="cuoti-rank-track">
                <div class="cuoti-rank-fill" :style="{ width: barWidth(item, data.causes), background: 'var(--cuoti-muted)' }" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="cuoti-panel">
        <div class="cuoti-panel-head">
          <h3>最近错题</h3>
          <span>最新 {{ recent.length }} 条</span>
        </div>
        <div v-if="!recent.length" class="cuoti-empty-mini">还没有错题卡，去旧版界面录入第一道错题吧</div>
        <div v-else class="cuoti-table-wrap">
          <table class="cuoti-table">
            <thead>
              <tr><th>日期</th><th>学生</th><th>专题</th><th>知识点</th><th>错因</th><th>难度</th></tr>
            </thead>
            <tbody>
              <tr v-for="card in recent" :key="card.relPath || `${card.student}-${card.date}-${card.topic}`">
                <td>{{ card.date }}</td>
                <td>{{ cardStudent(card) }}</td>
                <td>{{ card.topic }}</td>
                <td>{{ card.point || '—' }}</td>
                <td>{{ card.cause }}</td>
                <td>{{ card.difficulty }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p class="v2-hint">
        这是新版界面的只读总览。录入题目、组卷、报告、AI 设置与导入导出仍可在
        <a href="/">旧版界面</a> 完成。
      </p>
    </template>
  </div>
</template>
