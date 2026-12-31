<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import ReportResult from '../components/ReportResult.vue'
import { askConfirm } from '../lib/confirm'
import {
  exportReportAsPdf,
  filterSavedReports,
  localDateKey,
  normalizeReportPeriod,
  printReportDocument,
  reportPeriodText,
  reportSavedTime,
  savedReportToCurrent,
  type SavedReport,
} from '../lib/report'

const reports = ref<SavedReport[]>([])
const loading = ref(true)
const error = ref('')
const actionError = ref('')
const message = ref('')

const query = ref('')
const studentFilter = ref('all')
const dateFrom = ref('')
const dateTo = ref('')
const page = ref(1)
const pageSize = 8

const viewing = ref<SavedReport | null>(null)
const exportingId = ref('')
const printingId = ref('')
const deletingId = ref('')

const studentOptions = computed(() => (
  [...new Set(reports.value.map(item => String(item.student || '')).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'zh-CN'))
))

const filteredReports = computed(() => filterSavedReports(reports.value, {
  query: query.value,
  student: studentFilter.value,
  dateFrom: dateFrom.value,
  dateTo: dateTo.value,
}))

const totalPages = computed(() => Math.max(1, Math.ceil(filteredReports.value.length / pageSize)))
const pagedReports = computed(() => (
  filteredReports.value.slice((page.value - 1) * pageSize, page.value * pageSize)
))
const pageStart = computed(() => (filteredReports.value.length ? (page.value - 1) * pageSize + 1 : 0))
const pageEnd = computed(() => Math.min(page.value * pageSize, filteredReports.value.length))
const hasActiveFilter = computed(() => Boolean(
  query.value.trim() || studentFilter.value !== 'all' || dateFrom.value || dateTo.value,
))

watch([query, studentFilter, dateFrom, dateTo], () => { page.value = 1 })
watch(totalPages, pages => { if (page.value > pages) page.value = pages })
watch(studentOptions, options => {
  if (studentFilter.value !== 'all' && !options.includes(studentFilter.value)) studentFilter.value = 'all'
})

function reportTitle(item: SavedReport): string {
  return String(item.title || item.data?.title || '学习报告')
}

function reportRangeText(item: SavedReport): string {
  const period = item.period || normalizeReportPeriod(item.data?.period)
  return reportPeriodText(period) || `${Math.max(0, Number(item.count) || 0)} 道错题`
}

function reportGenerated(item: SavedReport): string {
  return localDateKey(item.createdAt)
}

function reportUpdated(item: SavedReport): string {
  return item.updatedAt ? reportSavedTime(item.updatedAt) : ''
}

function reportMetaLine(item: SavedReport): string {
  const period = item.period || normalizeReportPeriod(item.data?.period)
  const range = reportPeriodText(period)
  return `学生：${item.student || '未指定学生'} · 基于 ${Math.max(0, Number(item.count) || 0)} 道错题${range ? ` · ${range}` : ''}`
}

function clearFilters() {
  query.value = ''
  studentFilter.value = 'all'
  dateFrom.value = ''
  dateTo.value = ''
}

async function loadReports() {
  loading.value = true
  error.value = ''
  try {
    const data = await apiGet<SavedReport[]>('/api/reports/saved')
    reports.value = Array.isArray(data) ? data : []
  } catch (cause) {
    error.value = (cause as Error).message || '加载报告历史失败'
  } finally {
    loading.value = false
  }
}

function openViewer(item: SavedReport) {
  actionError.value = ''
  message.value = ''
  viewing.value = item
}

function closeViewer() {
  viewing.value = null
}

async function exportOne(item: SavedReport) {
  if (exportingId.value) return
  exportingId.value = item._id
  actionError.value = ''
  message.value = ''
  try {
    await exportReportAsPdf(savedReportToCurrent(item))
    message.value = 'PDF 已导出'
  } catch (cause) {
    actionError.value = (cause as Error).message || '导出 PDF 失败'
  } finally {
    exportingId.value = ''
  }
}

async function printOne(item: SavedReport) {
  if (printingId.value) return
  printingId.value = item._id
  actionError.value = ''
  message.value = ''
  try {
    await printReportDocument(savedReportToCurrent(item))
    message.value = '已打开打印，请在系统打印窗口继续。'
  } catch (cause) {
    actionError.value = (cause as Error).message || '打印报告失败'
  } finally {
    printingId.value = ''
  }
}

async function removeOne(item: SavedReport) {
  if (deletingId.value) return
  const id = String(item._id || '')
  if (!id) return
  const title = String(item.title || item.data?.title || '这份报告')
  const confirmed = await askConfirm({
    message: `确定删除报告「${title}」吗？删除后无法恢复。`,
    danger: true,
    confirmLabel: '删除报告',
  })
  if (!confirmed) return
  deletingId.value = id
  actionError.value = ''
  message.value = ''
  try {
    await apiSend<{ id?: string }>('DELETE', `/api/reports/saved?id=${encodeURIComponent(id)}`)
    reports.value = reports.value.filter(report => report._id !== id)
    if (viewing.value?._id === id) viewing.value = null
    message.value = '报告已删除'
  } catch (cause) {
    actionError.value = (cause as Error).message || '删除报告失败'
  } finally {
    deletingId.value = ''
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && viewing.value) closeViewer()
}

onMounted(() => {
  void loadReports()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="v2-view" data-testid="report-history-view">
    <div class="cuoti-history-tip">查看弹窗只显示报告内容；修改、导出 PDF、删除请使用列表右侧按钮。</div>

    <div v-if="message" class="cuoti-report-action-success" data-testid="history-message">{{ message }}</div>
    <div v-if="actionError" class="v2-error">{{ actionError }}</div>

    <section class="cuoti-panel report-history-panel">
      <div class="cuoti-panel-head">
        <h3>已保存报告</h3>
        <div class="report-history-head-actions">
          <span>{{ loading ? '刷新中…' : `共 ${reports.length} 份报告` }}</span>
          <RouterLink class="cuoti-btn" to="/report">生成报告</RouterLink>
        </div>
      </div>

      <div v-if="loading && !reports.length" class="cuoti-loading">正在读取报告历史…</div>
      <div v-else-if="error && !reports.length" class="v2-error">
        {{ error }}
        <button class="cuoti-btn" type="button" @click="loadReports">重试</button>
      </div>
      <template v-else>
        <div v-if="error" class="v2-error report-history-error">
          {{ error }}
          <button class="cuoti-btn" type="button" @click="loadReports">重试</button>
        </div>

        <div class="cuoti-history-filters">
          <label class="cuoti-history-search">
            <input v-model="query" type="search" placeholder="搜索报告名称、学生、周期、报告内容…" aria-label="搜索报告历史">
          </label>
          <select v-model="studentFilter" class="v2-select" aria-label="按学生筛选">
            <option value="all">全部学生</option>
            <option v-for="name in studentOptions" :key="name" :value="name">{{ name }}</option>
          </select>
          <div class="cuoti-history-dates">
            <span>生成日期</span>
            <input v-model="dateFrom" type="date" aria-label="生成日期开始">
            <span>至</span>
            <input v-model="dateTo" type="date" aria-label="生成日期结束">
          </div>
          <button v-if="hasActiveFilter" type="button" class="cuoti-btn cuoti-history-clear" @click="clearFilters">清空筛选</button>
          <span class="cuoti-history-count">显示 {{ filteredReports.length }} / {{ reports.length }} 份</span>
        </div>

        <div v-if="!reports.length" class="cuoti-empty-mini">
          还没有保存过报告。在「生成报告」里生成后点「保存报告」，这里就会出现报告历史。
          <div class="report-empty-link"><RouterLink to="/report">去生成报告</RouterLink></div>
        </div>
        <div v-else-if="!filteredReports.length" class="cuoti-empty-mini">没有符合筛选条件的报告</div>
        <template v-else>
          <div class="cuoti-report-history-list">
            <div v-for="item in pagedReports" :key="item._id" class="cuoti-report-history-item">
              <button type="button" class="cuoti-report-history-openview" @click="openViewer(item)">
                <span class="cuoti-report-history-main">
                  <span class="cuoti-report-history-student">{{ item.student || '未指定学生' }}</span>
                  <b>{{ reportTitle(item) }}</b>
                  <span class="cuoti-report-history-meta">{{ reportRangeText(item) }}<template v-if="reportGenerated(item)"> · 生成于 {{ reportGenerated(item) }}</template><template v-if="reportUpdated(item)"> · 更新于 {{ reportUpdated(item) }}</template></span>
                </span>
                <span class="cuoti-report-history-open">查看 →</span>
              </button>
              <div class="cuoti-report-history-actions">
                <RouterLink class="cuoti-btn" :to="{ path: '/report', query: { saved: item._id, edit: '1' } }">修改</RouterLink>
                <button class="cuoti-btn" type="button" :disabled="exportingId === item._id" @click="exportOne(item)">
                  {{ exportingId === item._id ? '导出中…' : '导出 PDF' }}
                </button>
                <button
                  class="cuoti-btn cuoti-history-delete-btn"
                  type="button"
                  :disabled="deletingId === item._id"
                  @click="removeOne(item)"
                >{{ deletingId === item._id ? '删除中…' : '删除' }}</button>
              </div>
            </div>
          </div>
          <div class="cuoti-pager-row report-history-pager">
            <span class="cuoti-page-current">第 {{ page }} / {{ totalPages }} 页 · 显示第 {{ pageStart }}–{{ pageEnd }} 条</span>
            <div v-if="totalPages > 1" class="cuoti-pagination">
              <button class="cuoti-page-btn" type="button" :disabled="page <= 1" @click="page -= 1">← 上一页</button>
              <button class="cuoti-page-btn" type="button" :disabled="page >= totalPages" @click="page += 1">下一页 →</button>
            </div>
          </div>
        </template>
      </template>
    </section>

    <Teleport to="body">
      <div v-if="viewing" class="cuoti-backdrop" @click.self="closeViewer">
        <section class="cuoti-modal cuoti-report-viewer-modal" role="dialog" aria-modal="true" aria-label="查看报告">
          <header class="cuoti-modal-viewer-head">
            <div>
              <div class="cuoti-modal-kicker">SAVED REPORT</div>
              <div class="cuoti-modal-title">{{ reportTitle(viewing) }}</div>
              <div class="cuoti-modal-sub">{{ viewing.student || '未指定学生' }} · 基于 {{ viewing.count || 0 }} 道错题</div>
            </div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeViewer">×</button>
          </header>
          <div class="cuoti-report-result-toolbar">
            <div class="cuoti-report-toolbar-status">
              <template v-if="reportGenerated(viewing)">生成于 {{ reportGenerated(viewing) }}</template>
              <template v-if="reportUpdated(viewing)"> · 更新于 {{ reportUpdated(viewing) }}</template>
            </div>
            <div class="cuoti-report-toolbar-actions">
              <button class="cuoti-btn" type="button" :disabled="exportingId === viewing._id" @click="exportOne(viewing)">
                {{ exportingId === viewing._id ? '导出中…' : '导出 PDF' }}
              </button>
              <button class="cuoti-btn" type="button" :disabled="printingId === viewing._id" @click="printOne(viewing)">
                {{ printingId === viewing._id ? '准备打印…' : '打印' }}
              </button>
              <RouterLink class="cuoti-btn" :to="{ path: '/report', query: { saved: viewing._id, edit: '1' } }">修改</RouterLink>
              <button
                class="cuoti-btn cuoti-history-delete-btn"
                type="button"
                :disabled="deletingId === viewing._id"
                @click="removeOne(viewing)"
              >{{ deletingId === viewing._id ? '删除中…' : '删除报告' }}</button>
            </div>
          </div>
          <div v-if="actionError" class="v2-error cuoti-report-action-message">{{ actionError }}</div>
          <div v-if="message" class="cuoti-report-action-success">{{ message }}</div>
          <div class="cuoti-report-viewer-body">
            <div class="cuoti-report-view-sheet"><ReportResult :result="viewing.data || {}" /></div>
            <div class="cuoti-report-view-meta">{{ reportMetaLine(viewing) }}</div>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.report-history-panel { min-width: 0; }
.report-history-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.report-history-head-actions .cuoti-btn { height: 28px; padding: 0 10px; font-size: 12px; }
.report-history-error { margin-bottom: 12px; }
.cuoti-history-filters .v2-select { height: 36px; }
.cuoti-report-history-item { cursor: default; }
.report-history-pager { margin-top: 12px; justify-content: flex-end; flex-wrap: wrap; }
.report-empty-link { margin-top: 8px; }
.report-empty-link a { color: var(--cuoti-accent); font-weight: 600; }
</style>
