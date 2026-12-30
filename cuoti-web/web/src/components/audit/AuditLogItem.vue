<script setup lang="ts">
import { computed } from 'vue'
import {
  auditDateText,
  auditJsonSafe,
  auditLogActorText,
  auditLogDirectionText,
  auditLogSourceText,
  auditLogSubjectText,
  hasAuditLogDetails,
  type AuditLogEntry,
} from '../../lib/audit'

const props = withDefaults(defineProps<{
  item: AuditLogEntry
  showDirection?: boolean
}>(), {
  showDirection: false,
})

const isData = computed(() => props.item.source === 'data')
const sourceText = computed(() => auditLogSourceText(props.item.source))
const directionText = computed(() => (props.showDirection ? auditLogDirectionText(props.item.direction) : ''))
const actorText = computed(() => auditLogActorText(props.item.actor))
const subjectText = computed(() => auditLogSubjectText(props.item.subject))
const metaText = computed(() => {
  const at = auditDateText(props.item.at) || props.item.at || ''
  return [actorText.value, subjectText.value, at].filter(Boolean).join(' · ')
})
const hasDetails = computed(() => hasAuditLogDetails(props.item.details))
const detailsText = computed(() => auditJsonSafe(props.item.details ?? {}))
</script>

<template>
  <div class="cuoti-audit-log-item">
    <div class="cuoti-audit-log-mark" :data-source="isData ? 'data' : 'account'">{{ isData ? '数' : '账' }}</div>
    <div class="cuoti-audit-log-main">
      <div class="cuoti-audit-log-title">
        <strong>{{ item.eventLabel || item.event || '未知事件' }}</strong>
        <span class="cuoti-audit-pill" :data-source="isData ? 'data' : 'account'">{{ sourceText }}</span>
        <span v-if="directionText" class="cuoti-audit-pill" :data-direction="item.direction">{{ directionText }}</span>
      </div>
      <p class="cuoti-audit-log-desc">{{ item.description || item.eventLabel || item.event || '' }}</p>
      <div v-if="metaText || item.event" class="cuoti-audit-log-meta">
        <span>{{ metaText }}</span>
        <small>{{ item.event || '' }}</small>
      </div>
      <details v-if="hasDetails" class="cuoti-audit-log-details">
        <summary>查看详情</summary>
        <pre class="cuoti-audit-pre">{{ detailsText }}</pre>
      </details>
    </div>
  </div>
</template>
