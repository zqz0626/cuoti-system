<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  page: number
  pages: number
  total: number
  unit?: string
}>(), { unit: '条' })

const emit = defineEmits<{ change: [page: number] }>()

const safePages = computed(() => Math.max(1, Math.floor(Number(props.pages) || 1)))
const safePage = computed(() => Math.min(safePages.value, Math.max(1, Math.floor(Number(props.page) || 1))))

function go(page: number) {
  const next = Math.min(safePages.value, Math.max(1, page))
  if (next !== safePage.value) emit('change', next)
}
</script>

<template>
  <div class="cuoti-admin-pagination" data-testid="admin-pager">
    <span v-if="safePages > 1">第 {{ safePage }} / {{ safePages }} 页 · 共 {{ total }} {{ unit }}</span>
    <span v-else>共 {{ total }} {{ unit }}</span>
    <div v-if="safePages > 1" class="cuoti-admin-pagination-buttons">
      <button class="cuoti-btn" type="button" :disabled="safePage <= 1" @click="go(1)">首页</button>
      <button class="cuoti-btn" type="button" :disabled="safePage <= 1" @click="go(safePage - 1)">上一页</button>
      <button class="cuoti-btn" type="button" :disabled="safePage >= safePages" @click="go(safePage + 1)">下一页</button>
      <button class="cuoti-btn" type="button" :disabled="safePage >= safePages" @click="go(safePages)">末页</button>
    </div>
  </div>
</template>
