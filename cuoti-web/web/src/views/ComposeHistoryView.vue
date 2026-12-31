<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import { askConfirm } from '../lib/confirm'
import {
  answerModeLabel,
  errorMessage,
  exportPaperPdf,
  filterPaperHistory,
  hydrateSavedPaper,
  paperHistoryDate,
  renderPaperSheet,
  savedPaperPath,
} from '../lib/compose'
import type { HydratedPaper, SavedPaper } from '../lib/compose'

interface PaperViewerState {
  path: string
  loading: boolean
  error: string
  notice: string
  exporting: boolean
  paper: HydratedPaper | null
}

const PAGE_SIZE = 8

const router = useRouter()
const papers = ref<SavedPaper[]>([])
const loading = ref(true)
const error = ref('')
const query = ref('')
const dateFrom = ref('')
const dateTo = ref('')
const page = ref(1)
const deleting = ref('')
const exporting = ref('')
const message = ref('')
const messageError = ref(false)
const viewer = ref<PaperViewerState | null>(null)

let viewerSeq = 0

const filtered = computed(() => filterPaperHistory(papers.value, query.value, dateFrom.value, dateTo.value))
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)))
const pageList = computed(() => filtered.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
const filterActive = computed(() => Boolean(query.value.trim() || dateFrom.value || dateTo.value))
const viewerPaper = computed<HydratedPaper | null>(() => viewer.value?.paper || null)
const viewerSheetHtml = computed(() => (
  viewerPaper.value ? renderPaperSheet(viewerPaper.value, viewerPaper.value.answerMode) : ''
))

watch([query, dateFrom, dateTo], () => { page.value = 1 })
watch(pages, total => { if (page.value > total) page.value = total })

function notify(text: string, isError = false) {
  message.value = text
  messageError.value = isError
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await apiGet<{ papers?: SavedPaper[] }>('/api/papers')
    papers.value = Array.isArray(result?.papers) ? result.papers : []
  } catch (cause) {
    papers.value = []
    error.value = errorMessage(cause) || '读取组卷历史失败'
  } finally {
    loading.value = false
  }
}

function clearFilters() {
  query.value = ''
  dateFrom.value = ''
  dateTo.value = ''
}

/* ------------------------------------------------------------------ */
/* 查看弹窗                                                            */
/* ------------------------------------------------------------------ */

function openViewer(paper: SavedPaper) {
  const path = savedPaperPath(paper)
  if (!path) return
  const seq = ++viewerSeq
  viewer.value = { path, loading: true, error: '', notice: '', exporting: false, paper: null }
  void (async () => {
    try {
      const hydrated = await hydrateSavedPaper(paper)
      if (seq !== viewerSeq || !viewer.value) return
      viewer.value.paper = hydrated
    } catch (cause) {
      if (seq !== viewerSeq || !viewer.value) return
      viewer.value.error = errorMessage(cause) || '试卷读取失败'
    } finally {
      if (seq === viewerSeq && viewer.value) viewer.value.loading = false
    }
  })()
}

function closeViewer() {
  viewerSeq += 1
  viewer.value = null
}

function editPaper(path: string) {
  viewerSeq += 1
  viewer.value = null
  void router.push({ path: '/compose', query: { path } })
}

async function exportViewer() {
  const current = viewer.value
  if (!current || !current.paper || current.exporting) return
  current.exporting = true
  current.error = ''
  current.notice = ''
  try {
    const name = await exportPaperPdf(current.paper, current.paper.answerMode)
    if (viewer.value === current) current.notice = `已导出 PDF：${name}`
    else notify(`已导出 PDF：${name}`)
  } catch (cause) {
    const text = errorMessage(cause) || '导出 PDF 失败'
    if (viewer.value === current) current.error = text
    else notify(text, true)
  } finally {
    current.exporting = false
  }
}

/* ------------------------------------------------------------------ */
/* 行内导出 / 删除                                                     */
/* ------------------------------------------------------------------ */

async function exportRow(paper: SavedPaper) {
  const path = savedPaperPath(paper)
  if (!path || exporting.value) return
  exporting.value = path
  notify('')
  try {
    const hydrated = await hydrateSavedPaper(paper)
    const name = await exportPaperPdf(hydrated, hydrated.answerMode)
    notify(`已导出 PDF：${name}`)
  } catch (cause) {
    notify(errorMessage(cause) || '导出 PDF 失败', true)
  } finally {
    exporting.value = ''
  }
}

async function removePaper(path: string, title?: string) {
  if (!path || deleting.value) return
  const paper = papers.value.find(item => savedPaperPath(item) === path)
  const label = title || paper?.title || viewer.value?.paper?.title || '这份试卷'
  const confirmed = await askConfirm({
    message: `确定删除试卷「${label}」吗？删除后无法恢复。`,
    danger: true,
    confirmLabel: '删除试卷',
  })
  if (!confirmed) return
  deleting.value = path
  notify('')
  try {
    await apiSend<{ id?: string }>('DELETE', `/api/paper?path=${encodeURIComponent(path)}`)
    papers.value = papers.value.filter(item => savedPaperPath(item) !== path)
    if (viewer.value?.path === path) {
      viewerSeq += 1
      viewer.value = null
    }
    notify(`已删除试卷「${label}」`)
  } catch (cause) {
    const text = errorMessage(cause) || '删除试卷失败'
    if (viewer.value?.path === path) viewer.value.error = text
    else notify(text, true)
  } finally {
    deleting.value = ''
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && viewer.value) closeViewer()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  viewerSeq += 1
})
</script>

<template>
  <div class="v2-view compose-history-view cuoti-compose-history-page" data-testid="compose-history-view">
    <div class="cuoti-history-tip">点“查看”打开试卷；修改、导出 PDF 或记录结果，请在弹窗里点“编辑试卷”。</div>
    <div v-if="message" class="v2-message" :data-error="messageError ? 'true' : 'false'">{{ message }}</div>

    <div v-if="loading" class="cuoti-loading">正在读取组卷历史…</div>
    <template v-else>
      <div v-if="error" class="cuoti-error cuoti-history-error">
        {{ error }} <button class="cuoti-btn" type="button" @click="load">重试</button>
      </div>

      <section class="cuoti-panel cuoti-history-panel">
        <div class="cuoti-history-head">
          <div><h2>已保存试卷</h2><span>共 {{ papers.length }} 份</span></div>
        </div>

        <div class="cuoti-history-filters">
          <label class="cuoti-history-search">
            <input
              v-model="query"
              type="search"
              placeholder="搜索试卷名称、学生、专题、知识点…"
              aria-label="搜索组卷历史"
              data-testid="compose-history-search"
            >
          </label>
          <div class="cuoti-history-dates">
            <span>生成日期</span>
            <input v-model="dateFrom" type="date" aria-label="生成日期开始">
            <span>至</span>
            <input v-model="dateTo" type="date" aria-label="生成日期结束">
          </div>
          <button class="cuoti-btn cuoti-history-clear" type="button" :hidden="!filterActive" @click="clearFilters">清空筛选</button>
          <span class="cuoti-history-count">显示 {{ filtered.length }} / {{ papers.length }} 份</span>
        </div>

        <div v-if="!pageList.length" class="cuoti-empty-mini">
          <template v-if="papers.length">没有符合筛选条件的试卷</template>
          <template v-else>还没有保存过试卷，去 <RouterLink to="/compose">“开始组卷”</RouterLink> 生成一份吧。</template>
        </div>
        <div v-else class="cuoti-history-list">
          <div
            v-for="paper in pageList"
            :key="savedPaperPath(paper)"
            class="cuoti-history-row"
            data-testid="compose-history-row"
          >
            <div class="cuoti-history-main">
              <b>{{ paper.title || paper.student || '错题重组卷' }}</b>
              <span>{{ paper.date || paperHistoryDate(paper) || '' }} · {{ paper.items?.length || 0 }} 道 · {{ paper.scope === 'all' ? '跨学生' : (paper.student || '') }} · {{ paper.completedAt ? '已录入' : '未录入' }}</span>
            </div>
            <div class="cuoti-history-actions">
              <button class="cuoti-btn cuoti-history-view-btn" type="button" @click="openViewer(paper)">查看</button>
              <button
                class="cuoti-btn"
                type="button"
                :disabled="exporting === savedPaperPath(paper)"
                @click="exportRow(paper)"
              >{{ exporting === savedPaperPath(paper) ? '导出中…' : '导出 PDF' }}</button>
              <button
                class="cuoti-btn cuoti-history-delete-btn"
                type="button"
                :disabled="deleting === savedPaperPath(paper)"
                @click="removePaper(savedPaperPath(paper), paper.title || '')"
              >{{ deleting === savedPaperPath(paper) ? '删除中…' : '删除' }}</button>
            </div>
          </div>
        </div>

        <div v-if="filtered.length && pages > 1" class="cuoti-pager-row compose-history-pager">
          <div class="cuoti-pagination">
            <button type="button" class="cuoti-page-btn" :disabled="page <= 1" @click="page -= 1">← 上一页</button>
            <span class="cuoti-page-current">第 {{ page }} / {{ pages }} 页</span>
            <button type="button" class="cuoti-page-btn" :disabled="page >= pages" @click="page += 1">下一页 →</button>
          </div>
        </div>
      </section>
    </template>

    <Teleport to="body">
      <div v-if="viewer" class="cuoti-backdrop" data-testid="paper-viewer-backdrop" @click.self="closeViewer">
        <section class="cuoti-modal cuoti-paper-viewer-modal" role="dialog" aria-modal="true" aria-label="查看试卷">
          <header class="cuoti-modal-viewer-head">
            <div>
              <div class="cuoti-modal-kicker">SAVED PAPER</div>
              <div class="cuoti-modal-title">查看试卷</div>
              <div class="cuoti-modal-sub">
                <template v-if="viewerPaper">{{ viewerPaper.title || '错题重组卷' }} · {{ viewerPaper.items.length }} 道题</template>
                <template v-else-if="viewer.loading">正在读取试卷…</template>
                <template v-else>读取失败</template>
              </div>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeViewer">×</button>
          </header>

          <div class="cuoti-paper-viewer-body">
            <div v-if="viewer.loading" class="cuoti-loading">正在读取试卷…</div>
            <template v-else-if="viewerPaper">
              <div class="cuoti-paper-viewer-bar">
                <div class="cuoti-paper-viewer-meta">
                  <span class="cuoti-paper-view-state">{{ viewerPaper.completedAt ? '已录入结果' : '未录入结果' }}</span>
                  <span>{{ answerModeLabel(viewerPaper.answerMode) }} · 生成于 {{ viewerPaper.generatedAt }}</span>
                </div>
                <div class="cuoti-paper-view-actions">
                  <button class="cuoti-btn" type="button" @click="editPaper(viewer.path)">编辑试卷</button>
                  <button
                    class="cuoti-btn cuoti-primary"
                    type="button"
                    :disabled="viewer.exporting"
                    @click="exportViewer"
                  >{{ viewer.exporting ? '导出中…' : '导出 PDF' }}</button>
                  <button
                    class="cuoti-btn cuoti-history-delete-btn"
                    type="button"
                    :disabled="deleting === viewer.path"
                    @click="removePaper(viewer.path, viewerPaper.title)"
                  >{{ deleting === viewer.path ? '删除中…' : '删除试卷' }}</button>
                </div>
              </div>
              <div v-if="viewer.error" class="cuoti-error cuoti-paper-view-error">{{ viewer.error }}</div>
              <div v-if="viewer.notice" class="v2-message compose-viewer-notice">{{ viewer.notice }}</div>
              <div class="cuoti-paper-view-sheet" v-html="viewerSheetHtml"></div>
            </template>
            <div v-else class="cuoti-error">{{ viewer.error || '试卷读取失败' }}</div>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.compose-history-view { width: 100%; }
.compose-history-pager {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--cuoti-border);
  justify-content: flex-end;
}
.compose-history-view .cuoti-history-main span { overflow-wrap: anywhere; }
.compose-viewer-notice { margin: 0 0 10px; }
</style>
