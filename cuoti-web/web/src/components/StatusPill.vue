<script setup lang="ts">
import { computed } from 'vue'
import { jobStatusLabel, jobStatusTone } from '../lib/job-utils'

const props = defineProps<{ status: string }>()
const label = computed(() => jobStatusLabel(props.status))
const tone = computed(() => jobStatusTone(props.status))
</script>

<template>
  <span class="v2-status" :data-tone="tone" data-testid="job-status">{{ label }}</span>
</template>
