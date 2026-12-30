<script setup lang="ts">
import { computed } from 'vue'
import { inlineMarkdown, renderMarkdown } from '../lib/markdown'
import {
  normalizeReportFindings,
  normalizeReportMetrics,
  normalizeReportPeriod,
  reportConfidenceKey,
  reportConfidenceLabel,
  reportPeriodText,
  toReportList,
  type ReportResult,
} from '../lib/report'

const props = defineProps<{ result?: ReportResult | null }>()

const title = computed(() => String(props.result?.title || '学习报告'))
const period = computed(() => normalizeReportPeriod(props.result?.period))
const periodText = computed(() => reportPeriodText(period.value))
const confidenceKey = computed(() => reportConfidenceKey(props.result?.confidence))
const confidenceLabel = computed(() => reportConfidenceLabel(props.result?.confidence))
const summaryHtml = computed(() => (props.result?.summary ? renderMarkdown(props.result.summary) : ''))
const metrics = computed(() => normalizeReportMetrics(props.result?.metrics))
const findings = computed(() => normalizeReportFindings(props.result?.findings).map((finding, index) => ({
  no: String(index + 1).padStart(2, '0'),
  title: finding.title,
  detailHtml: finding.detail ? renderMarkdown(finding.detail) : '',
  evidenceHtml: finding.evidence.map(line => inlineMarkdown(line)),
})))
const suggestionsHtml = computed(() => toReportList(props.result?.suggestions).map(item => inlineMarkdown(item)))
const nextStepsHtml = computed(() => toReportList(props.result?.next_steps).map(item => inlineMarkdown(item)))
const unclearHtml = computed(() => toReportList(props.result?.unclear).map(item => inlineMarkdown(item)))
</script>

<template>
  <article class="cuoti-report-result">
    <header class="cuoti-report-doc-head">
      <div class="cuoti-report-doc-heading">
        <h2>{{ title }}</h2>
        <p class="cuoti-report-period">{{ periodText }}</p>
      </div>
      <span class="cuoti-report-confidence" :data-level="confidenceKey">置信度 {{ confidenceLabel }}</span>
    </header>

    <section v-if="summaryHtml" class="cuoti-report-overview">
      <div class="cuoti-report-overview-label">阶段总览</div>
      <!-- renderMarkdown 会先转义 HTML，再输出受控的 Markdown 标签 -->
      <div class="report-md" v-html="summaryHtml" />
    </section>

    <section v-if="metrics.length" class="cuoti-report-block">
      <div class="cuoti-report-block-head">
        <h3>关键指标</h3>
        <span>{{ metrics.length }} 项</span>
      </div>
      <div class="cuoti-report-metric-grid">
        <div
          v-for="(metric, index) in metrics"
          :key="index"
          class="cuoti-report-metric"
          :class="{ 'is-dense': metric.dense }"
        >
          <span class="cuoti-report-metric-label">{{ metric.label }}</span>
          <b class="cuoti-report-metric-value">{{ metric.value }}</b>
        </div>
      </div>
    </section>

    <section v-if="findings.length" class="cuoti-report-block">
      <div class="cuoti-report-block-head">
        <h3>主要发现</h3>
        <span>{{ findings.length }} 个</span>
      </div>
      <div class="cuoti-report-findings-list">
        <article v-for="(finding, index) in findings" :key="index" class="cuoti-report-finding-card">
          <div class="cuoti-report-finding-no">{{ finding.no }}</div>
          <div class="cuoti-report-finding-body">
            <h4>{{ finding.title }}</h4>
            <div v-if="finding.detailHtml" class="report-md" v-html="finding.detailHtml" />
            <ul v-if="finding.evidenceHtml.length" class="cuoti-report-evidence">
              <li v-for="(line, lineIndex) in finding.evidenceHtml" :key="lineIndex" v-html="line" />
            </ul>
          </div>
        </article>
      </div>
    </section>

    <div v-if="suggestionsHtml.length || nextStepsHtml.length" class="cuoti-report-advice-grid">
      <section v-if="suggestionsHtml.length" class="cuoti-report-advice">
        <h3>建议</h3>
        <ul>
          <li v-for="(item, index) in suggestionsHtml" :key="index" v-html="item" />
        </ul>
      </section>
      <section v-if="nextStepsHtml.length" class="cuoti-report-advice">
        <h3>下一步</h3>
        <ol>
          <li v-for="(item, index) in nextStepsHtml" :key="index" v-html="item" />
        </ol>
      </section>
    </div>

    <section v-if="unclearHtml.length" class="cuoti-report-unclear-card">
      <h3>不确定的点</h3>
      <ul>
        <li v-for="(item, index) in unclearHtml" :key="index" v-html="item" />
      </ul>
    </section>
  </article>
</template>

<style scoped>
.report-md :deep(p) { margin: 0; }
.report-md :deep(p + p) { margin-top: 6px; }
.report-md :deep(ul),
.report-md :deep(ol) { margin: 6px 0; padding-left: 20px; }
.report-md :deep(li) { margin: 3px 0; }
.report-md :deep(h1),
.report-md :deep(h2),
.report-md :deep(h3) { margin: 8px 0 4px; font-size: 14px; }
.report-md :deep(blockquote) {
  margin: 6px 0;
  padding-left: 10px;
  border-left: 3px solid var(--cuoti-border);
  color: var(--cuoti-muted);
}
.report-md :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--cuoti-surface-2);
  font-size: .92em;
}
.report-md :deep(pre) {
  margin: 6px 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--cuoti-surface-2);
  overflow: auto;
}
</style>
