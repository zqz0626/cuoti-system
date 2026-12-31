<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { apiGet } from '../api/client'
import SimilarFinder from '../components/intake/SimilarFinder.vue'
import { collectWrongCards, errorText } from '../lib/intake'
import type { BankCard, DashboardData } from '../types'

const route = useRoute()
const dashboard = ref<DashboardData | null>(null)
const loading = ref(true)
const error = ref('')
// 支持 /similar-find?path=... 预选来源错题（不改写地址栏，避免重挂载丢失候选结果）
const similarSourcePath = ref(String(route.query.path || ''))
const wrongCards = computed<BankCard[]>(() => collectWrongCards(dashboard.value))

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    dashboard.value = await apiGet<DashboardData>('/api/dashboard')
  } catch (cause) {
    error.value = errorText(cause, '加载错题失败')
  } finally {
    loading.value = false
  }
}

async function onSaved(): Promise<void> {
  // 写入题库后刷新来源错题数据；刷新失败不打断当前结果
  try {
    dashboard.value = await apiGet<DashboardData>('/api/dashboard')
  } catch {
    /* 忽略刷新失败 */
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="v2-view similar-finder-view" data-testid="similar-finder-view">
    <div v-if="loading" class="cuoti-loading">正在读取错题…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <SimilarFinder v-else v-model="similarSourcePath" :wrong-cards="wrongCards" standalone @saved="onSaved" />
  </div>
</template>

<style scoped>
.similar-finder-view { max-width: 1280px; }
.similar-finder-view :deep(.intake-finder) { padding: 20px; }
</style>
