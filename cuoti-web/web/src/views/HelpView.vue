<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { apiGet } from '../api/client'
import { renderMarkdown, splitMarkdownSections } from '../lib/markdown'

interface HelpDoc {
  id: string
  title: string
  content: string
}

interface HelpData {
  configured: boolean
  root: string | null
  docs: HelpDoc[]
}

const data = ref<HelpData | null>(null)
const loading = ref(true)
const error = ref('')
const activeId = ref('')
const query = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await apiGet<HelpData>('/api/help')
    if (!activeId.value && data.value?.docs.length) activeId.value = data.value.docs[0].id
  } catch (cause) {
    error.value = (cause as Error).message || '加载帮助失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)

const docs = computed(() => data.value?.docs || [])
const activeDoc = computed(() => docs.value.find(doc => doc.id === activeId.value) || docs.value[0] || null)
const sections = computed(() => {
  const doc = activeDoc.value
  if (!doc) return []
  const keyword = query.value.trim().toLowerCase()
  const all = splitMarkdownSections(doc.content)
  if (!keyword) return all
  return all.filter(section => `${section.heading}\n${section.body}`.toLowerCase().includes(keyword))
})

watch(activeDoc, () => { /* 切换文档时保留搜索词，由 sections 重新计算 */ })

function sectionHtml(section: { heading: string; body: string }): string {
  const source = section.heading ? `## ${section.heading}\n\n${section.body}` : section.body
  return renderMarkdown(source)
}
</script>

<template>
  <div class="v2-view v2-help" data-testid="help-view">
    <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
    <div v-else-if="error" class="v2-error">
      {{ error }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="v2-toolbar">
        <div class="v2-chips" role="tablist" aria-label="帮助文档">
          <button
            v-for="doc in docs"
            :key="doc.id"
            type="button"
            class="v2-chip"
            :data-active="activeDoc?.id === doc.id ? 'true' : 'false'"
            @click="activeId = doc.id"
          >{{ doc.title }}</button>
        </div>
        <input v-model="query" class="v2-input v2-search" type="search" placeholder="在帮助文档中搜索…">
      </div>
      <p class="v2-hint">
        共 {{ docs.length }} 份文档<template v-if="data?.root"> · 题库目录：{{ data.root }}</template>
        <template v-if="query.trim()"> · 匹配 {{ sections.length }} 节</template>
      </p>
      <div v-if="!activeDoc" class="cuoti-empty-mini">暂无帮助文档</div>
      <div v-else-if="!sections.length" class="cuoti-empty-mini">没有找到与「{{ query.trim() }}」相关的内容</div>
      <article v-else class="cuoti-panel v2-help-doc">
        <section v-for="(section, index) in sections" :key="index" class="v2-help-section">
          <div v-html="sectionHtml(section)" />
        </section>
      </article>
    </template>
  </div>
</template>
