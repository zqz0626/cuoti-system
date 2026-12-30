<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  page?: number
  totalPages?: number
  total?: number
  disabled?: boolean
}>(), {
  page: 1,
  totalPages: 1,
  total: 0,
  disabled: false,
})

const emit = defineEmits<{ (event: 'change', page: number): void }>()

const pages = computed(() => Math.max(1, Math.floor(props.totalPages || 1)))
const current = computed(() => Math.max(1, Math.min(Math.floor(props.page || 1), pages.value)))
const total = computed(() => Math.max(0, Number(props.total) || 0))

function go(action: 'first' | 'prev' | 'next' | 'last') {
  if (props.disabled) return
  const next = action === 'first'
    ? 1
    : action === 'last'
      ? pages.value
      : action === 'prev'
        ? Math.max(1, current.value - 1)
        : Math.min(pages.value, current.value + 1)
  if (next !== current.value) emit('change', next)
}
</script>

<template>
  <div v-if="total > 0" class="cuoti-audit-pagination">
    <span>第 {{ current }} / {{ pages }} 页 · 共 {{ total }} 条</span>
    <div v-if="pages > 1">
      <button class="cuoti-btn" type="button" :disabled="disabled || current <= 1" @click="go('first')">首页</button>
      <button class="cuoti-btn" type="button" :disabled="disabled || current <= 1" @click="go('prev')">上一页</button>
      <button class="cuoti-btn" type="button" :disabled="disabled || current >= pages" @click="go('next')">下一页</button>
      <button class="cuoti-btn" type="button" :disabled="disabled || current >= pages" @click="go('last')">末页</button>
    </div>
  </div>
</template>
