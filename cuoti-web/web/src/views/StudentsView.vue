<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { apiGet } from '../api/client'
import { gradeGroup } from '../../../public/core/bank.js'
import { filterStudents } from '../lib/dashboard'
import type { DashboardData, StudentSummary } from '../types'

const data = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')
const query = ref('')
const grade = ref('all')
const selectedName = ref('')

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

const allStudents = computed(() => data.value?.students || [])
const grades = computed(() => [...new Set(allStudents.value.map(student => gradeGroup(student.grade)))])
const filtered = computed(() => filterStudents(allStudents.value, query.value, grade.value))
const selected = computed<StudentSummary | null>(() => (
  filtered.value.find(student => student.name === selectedName.value) || filtered.value[0] || null
))

function select(student: StudentSummary) {
  selectedName.value = student.name
}

function signature(student: StudentSummary): string {
  return student.name
}
</script>

<template>
  <div class="v2-view" data-testid="students-view">
    <div class="v2-toolbar">
      <input v-model="query" class="v2-input v2-search" type="search" placeholder="搜索学生、年级、分组，或错题的专题/错因/标签…">
      <select v-model="grade" class="v2-select" aria-label="年级筛选">
        <option value="all">全部年级</option>
        <option v-for="item in grades" :key="item" :value="item">{{ item }}</option>
      </select>
      <span class="v2-count">共 {{ filtered.length }} 位学生</span>
    </div>

    <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="!allStudents.length" class="cuoti-panel cuoti-empty-mini">
      还没有学生数据。新增学生请前往 <a href="/">旧版界面</a>。
    </div>
    <template v-else>
      <div class="v2-students-layout">
        <div class="cuoti-panel v2-student-list-panel">
          <div class="cuoti-panel-head"><h3>学生列表</h3><span>点一位查看详情</span></div>
          <div v-if="!filtered.length" class="cuoti-empty-mini">没有符合条件的学生</div>
          <button
            v-for="student in filtered"
            :key="signature(student)"
            type="button"
            class="v2-student-card"
            :data-active="selected?.name === student.name ? 'true' : 'false'"
            @click="select(student)"
          >
            <span class="v2-student-name">{{ student.name }}</span>
            <span class="v2-student-meta">{{ student.grade }}<template v-if="student.group"> · {{ student.group }}</template></span>
            <span class="v2-student-counts">错题 {{ student.count }} · 待分析 {{ student.unanalyzed }} · 同类型题 {{ student.similarCount || 0 }}</span>
          </button>
        </div>

        <div v-if="selected" class="cuoti-panel v2-student-detail" data-testid="student-detail">
          <div class="cuoti-panel-head">
            <h3>{{ selected.name }}</h3>
            <span>{{ selected.grade }}<template v-if="selected.group"> · {{ selected.group }}</template></span>
          </div>
          <div class="v2-detail-stats">
            <div><strong>{{ selected.count }}</strong><span>错题</span></div>
            <div><strong>{{ selected.unanalyzed }}</strong><span>待分析</span></div>
            <div><strong>{{ selected.similarCount || 0 }}</strong><span>同类型题</span></div>
            <div><strong>{{ selected.reviewTotal }}</strong><span>累计复习</span></div>
            <div><strong>{{ selected.lastDate || '—' }}</strong><span>最近录入</span></div>
          </div>
          <div v-if="!selected.cards.length" class="cuoti-empty-mini">这位学生还没有错题，去旧版界面录入。</div>
          <div v-else class="cuoti-table-wrap">
            <table class="cuoti-table">
              <thead>
                <tr><th>日期</th><th>专题</th><th>知识点</th><th>错因</th><th>难度</th><th>状态</th><th>复习</th></tr>
              </thead>
              <tbody>
                <tr v-for="card in selected.cards" :key="card.relPath || `${card.date}-${card.topic}-${card.point}`">
                  <td>{{ card.date }}</td>
                  <td>{{ card.topic }}</td>
                  <td>{{ card.point || '—' }}</td>
                  <td>{{ card.cause }}</td>
                  <td><span class="cuoti-pill" :data-kind="card.difficulty === '易' ? 'easy' : card.difficulty === '难' ? 'hard' : card.difficulty === '中' ? 'medium' : ''">{{ card.difficulty }}</span></td>
                  <td>{{ card.status === '已分析' ? '已分析' : '待分析' }}</td>
                  <td>{{ card.reviewCount || 0 }} 次</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="(selected.cards?.length || 0) >= 60" class="v2-hint">每位学生最多显示最近 60 条错题摘要。</p>
        </div>
      </div>
    </template>
  </div>
</template>
