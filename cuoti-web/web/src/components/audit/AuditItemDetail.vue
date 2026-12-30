<script setup lang="ts">
import { computed } from 'vue'
import {
  auditDateText,
  auditImageSources,
  auditImportedKindText,
  auditJsonSafe,
  nonEmptyAuditFacts,
  type AuditFact,
  type AuditItemSection,
} from '../../lib/audit'

const props = defineProps<{
  section: AuditItemSection
  item: Record<string, unknown>
}>()

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const out = text(value)
    if (out) return out
  }
  return ''
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function recordsOf(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.map(recordOf) : []
}

const facts = computed<AuditFact[]>(() => {
  const item = props.item
  if (props.section === 'students') {
    return nonEmptyAuditFacts([
      { label: '姓名', value: text(item.name) },
      { label: '年级', value: text(item.grade) },
      { label: '分组 / 班级', value: firstText(item.group, item.class_name) || '未分组' },
      { label: '学生 ID', value: text(item._id) },
      { label: '创建时间', value: auditDateText(firstText(item.created_at, item.createdAt)) || '未知' },
      { label: '更新时间', value: auditDateText(item.updatedAt) },
    ])
  }
  if (props.section === 'cards') {
    const tags = Array.isArray(item.tags) ? item.tags.map(tag => text(tag)).join('、') : text(item.tags)
    return nonEmptyAuditFacts([
      { label: '题目类型', value: item.type === 'similar' ? '同类型题' : '错题' },
      { label: '学生', value: text(item.student) || '未指定学生' },
      { label: '年级', value: text(item.grade) },
      { label: '日期', value: text(item.date) },
      { label: '专题', value: text(item.topic) },
      { label: '知识点', value: text(item.point) },
      { label: '错因', value: text(item.cause) },
      { label: '难度', value: text(item.difficulty) },
      { label: '分析状态', value: text(item.status) },
      { label: '复习次数', value: text(item.reviewCount ?? 0) },
      { label: '来源', value: text(item.source) },
      { label: '标签', value: tags },
      { label: '原始 ID', value: text(item._id) },
      { label: '创建时间', value: auditDateText(item.createdAt) },
      { label: '更新时间', value: auditDateText(item.updatedAt) },
    ])
  }
  if (props.section === 'papers') {
    const items = recordsOf(item.items)
    const results = recordsOf(item.results)
    return nonEmptyAuditFacts([
      { label: '组卷标题', value: text(item.title) },
      { label: '学生', value: text(item.student) || '未指定学生' },
      { label: '范围', value: item.scope === 'all' ? '跨学生组卷' : '学生组卷' },
      { label: '日期', value: text(item.date) },
      { label: '题目数量', value: items.length },
      { label: '作答记录', value: results.length },
      { label: '答案模式', value: text(item.answerMode) },
      { label: '创建时间', value: auditDateText(item.createdAt) },
      { label: '完成时间', value: auditDateText(item.completedAt) },
      { label: '原始 ID', value: firstText(item._id, item.path) },
    ])
  }
  if (props.section === 'documents') {
    return nonEmptyAuditFacts([
      { label: '标题', value: text(item.title) },
      { label: '文档类型', value: text(item.type) },
      { label: '文档子类型', value: text(item.kind) },
      { label: '学生', value: text(item.student) || '未指定学生' },
      { label: '年级', value: text(item.grade) },
      { label: '模型', value: text(item.model) },
      { label: '置信度', value: text(item.confidence) },
      { label: '创建时间', value: auditDateText(firstText(item.createdAt, item.created_at)) },
      { label: '更新时间', value: auditDateText(firstText(item.updatedAt, item.updated_at)) },
      { label: '原始 ID', value: text(item._id) },
    ])
  }
  if (props.section === 'importedFiles') {
    return nonEmptyAuditFacts([
      { label: '标题', value: text(item.title) },
      { label: '文件名', value: text(item.name) },
      { label: '类型', value: auditImportedKindText(text(item.kind)) },
      { label: '学生', value: text(item.student) || '未关联学生' },
      { label: '大小（字节）', value: text(item.size) },
      { label: '创建时间', value: auditDateText(item.createdAt) },
      { label: '原始 ID', value: text(item._id) },
    ])
  }
  return []
})

const cardTextBlocks = computed(() => {
  if (props.section !== 'cards') return []
  const item = props.item
  return [
    { label: '题目', value: text(item.question) },
    { label: '我的答案', value: text(item.myAnswer) },
    { label: '正确答案', value: text(item.correctAnswer) },
    { label: '答案 / 参考解答', value: text(item.answer) },
    { label: '解析 / 过程', value: text(item.analysis) },
    { label: '解析 / 过程（同类型题）', value: text(item.solution) },
    { label: '备注', value: text(item.note) },
    { label: '正文', value: text(item.body) },
  ].filter(block => block.value.trim() !== '')
})

const documentBlocks = computed(() => {
  if (props.section !== 'documents') return []
  const item = props.item
  return [
    { label: '摘要', value: text(item.summary) },
    { label: '正文', value: text(item.content) },
    { label: '备注', value: text(item.body) },
  ].filter(block => block.value.trim() !== '')
})

const images = computed(() => (props.section === 'cards' ? auditImageSources(props.item.images) : []))

const relatedWrongIds = computed(() => {
  if (props.section !== 'cards' || !Array.isArray(props.item.relatedWrongIds)) return []
  return props.item.relatedWrongIds.map(id => text(id))
})

const similarJson = computed(() => {
  if (props.section !== 'cards') return ''
  const similar = props.item.similar
  if (similar === null || similar === undefined) return ''
  if (typeof similar === 'object' && Object.keys(similar as object).length === 0) return ''
  return auditJsonSafe(similar)
})

const paperItems = computed(() => (props.section === 'papers' ? recordsOf(props.item.items) : []))
const resultsCount = computed(() => (props.section === 'papers' && Array.isArray(props.item.results) ? props.item.results.length : 0))
const resultsJson = computed(() => (resultsCount.value ? auditJsonSafe(props.item.results) : ''))

const dataJson = computed(() => (props.section === 'documents' && props.item.data ? auditJsonSafe(props.item.data) : ''))
const resultJson = computed(() => (props.section === 'documents' && props.item.result ? auditJsonSafe(props.item.result) : ''))
const snapshotJson = computed(() => (props.section === 'documents' && props.item.snapshot ? auditJsonSafe(props.item.snapshot) : ''))

const fullJson = computed(() => auditJsonSafe(props.item, props.section === 'cards' ? ['images'] : []))
</script>

<template>
  <div v-if="facts.length" class="cuoti-audit-facts">
    <div v-for="fact in facts" :key="fact.label" class="cuoti-audit-fact">
      <span>{{ fact.label }}</span>
      <strong>{{ fact.value }}</strong>
    </div>
  </div>

  <template v-if="section === 'students'">
    <details class="cuoti-audit-json-details" open>
      <summary>完整原始数据（JSON）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>

  <template v-else-if="section === 'cards'">
    <section v-if="images.length" class="cuoti-audit-item-block">
      <h4>图片附件（{{ images.length }} 张）</h4>
      <div class="cuoti-audit-images">
        <img
          v-for="(src, index) in images"
          :key="`${index}-${src.slice(0, 48)}`"
          :src="src"
          :alt="`图片 ${index + 1}`"
          loading="lazy"
        >
      </div>
    </section>
    <section v-for="block in cardTextBlocks" :key="block.label" class="cuoti-audit-item-block">
      <h4>{{ block.label }}</h4>
      <div class="cuoti-audit-item-text">{{ block.value }}</div>
    </section>
    <section v-if="relatedWrongIds.length" class="cuoti-audit-item-block">
      <h4>关联错题</h4>
      <div>
        <span v-for="id in relatedWrongIds" :key="id" class="cuoti-audit-pill">{{ id }}</span>
      </div>
    </section>
    <details v-if="similarJson" class="cuoti-audit-json-details">
      <summary>旧版同类型题候选数据</summary>
      <pre class="cuoti-audit-pre">{{ similarJson }}</pre>
    </details>
    <details class="cuoti-audit-json-details">
      <summary>完整原始数据（JSON，图片见上方）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>

  <template v-else-if="section === 'papers'">
    <section v-if="paperItems.length" class="cuoti-audit-item-block">
      <h4>题目明细（{{ paperItems.length }} 道）</h4>
      <div class="cuoti-audit-paper-items">
        <div v-for="(entry, index) in paperItems" :key="index" class="cuoti-audit-paper-item">
          <div class="cuoti-audit-paper-item-head">
            <strong>{{ index + 1 }}. {{ text(entry.label) || text(entry.topic) || '未命名题目' }}</strong>
            <span>{{ [text(entry.student), text(entry.date), entry.kind === 'similar' ? '同类型题' : '错题'].filter(Boolean).join(' · ') }}</span>
          </div>
          <small>{{ [text(entry.topic), text(entry.point)].filter(Boolean).join(' · ') }}</small>
          <div v-if="text(entry.question)" class="cuoti-audit-item-text">{{ text(entry.question) }}</div>
          <div v-if="text(entry.answer)" class="cuoti-audit-paper-answer">答案：{{ text(entry.answer) }}</div>
          <div v-if="text(entry.similarity)" class="cuoti-audit-paper-answer">相似说明：{{ text(entry.similarity) }}</div>
        </div>
      </div>
    </section>
    <details v-if="resultsJson" class="cuoti-audit-json-details" open>
      <summary>作答结果（{{ resultsCount }} 条）</summary>
      <pre class="cuoti-audit-pre">{{ resultsJson }}</pre>
    </details>
    <details class="cuoti-audit-json-details">
      <summary>完整原始数据（JSON）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>

  <template v-else-if="section === 'documents'">
    <section v-for="block in documentBlocks" :key="block.label" class="cuoti-audit-item-block">
      <h4>{{ block.label }}</h4>
      <div class="cuoti-audit-item-text">{{ block.value }}</div>
    </section>
    <section v-if="dataJson" class="cuoti-audit-item-block">
      <h4>报告数据（完整结果）</h4>
      <pre class="cuoti-audit-pre">{{ dataJson }}</pre>
    </section>
    <section v-if="resultJson" class="cuoti-audit-item-block">
      <h4>分析结果（完整结果）</h4>
      <pre class="cuoti-audit-pre">{{ resultJson }}</pre>
    </section>
    <section v-if="snapshotJson" class="cuoti-audit-item-block">
      <h4>分析时快照</h4>
      <pre class="cuoti-audit-pre">{{ snapshotJson }}</pre>
    </section>
    <details class="cuoti-audit-json-details">
      <summary>完整原始数据（JSON）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>

  <template v-else-if="section === 'importedFiles'">
    <details class="cuoti-audit-json-details" open>
      <summary>完整文件信息（JSON，不含二进制内容）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>

  <template v-else>
    <details class="cuoti-audit-json-details" open>
      <summary>完整原始数据（JSON）</summary>
      <pre class="cuoti-audit-pre">{{ fullJson }}</pre>
    </details>
  </template>
</template>
