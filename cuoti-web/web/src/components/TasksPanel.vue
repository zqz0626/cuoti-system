<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { apiGet, apiSend } from '../api/client'
import { RouterLink } from 'vue-router'
import { formatFileSize, formatJobTime, isJobActive, jobTypeLabel } from '../lib/job-utils'
import type { ExportCatalog, Job } from '../types'
import StatusPill from './StatusPill.vue'

const jobs = ref<Job[]>([])
const catalog = ref<ExportCatalog | null>(null)
const selectedIds = ref<string[]>([])
const loading = ref(true)
const error = ref('')
const message = ref('')
const messageIsError = ref(false)
const busy = ref(false)
const busyJob = ref('')
let timer: number | undefined

const students = computed(() => catalog.value?.students || [])
const allSelected = computed(() => students.value.length > 0 && students.value.every(student => selectedIds.value.includes(student.id)))
const activeCount = computed(() => jobs.value.filter(isJobActive).length)

async function loadJobs(silent = false) {
  if (!silent) loading.value = true
  try {
    const result = await apiGet<{ jobs: Job[] }>('/api/jobs?limit=30')
    jobs.value = result.jobs || []
    if (!silent) error.value = ''
  } catch (cause) {
    if (!silent) error.value = (cause as Error).message || '加载任务失败'
  } finally {
    if (!silent) loading.value = false
  }
}

async function loadCatalog() {
  try {
    catalog.value = await apiGet<ExportCatalog>('/api/data/export/catalog')
  } catch {
    catalog.value = null
  }
}

onMounted(async () => {
  await Promise.all([loadJobs(), loadCatalog()])
  timer = window.setInterval(() => { if (jobs.value.some(isJobActive)) void loadJobs(true) }, 2000)
})

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer)
})

function toggleAll() {
  if (allSelected.value) selectedIds.value = []
  else selectedIds.value = students.value.map(student => student.id)
}

function replaceJob(updated: Job) {
  jobs.value = jobs.value.map(job => job.id === updated.id ? updated : job)
}

function notify(text: string, isError = false) {
  message.value = text
  messageIsError.value = isError
}

async function createExport() {
  if (busy.value) return
  if (!selectedIds.value.length) {
    notify('请先勾选要导出的学生', true)
    return
  }
  busy.value = true
  notify('')
  try {
    const job = await apiSend<Job>('POST', '/api/jobs', { type: 'data-export', payload: { studentIds: [...selectedIds.value] } })
    jobs.value = [job, ...jobs.value]
    selectedIds.value = []
    notify('已提交后台导出任务，完成后可在下方任务列表下载')
  } catch (cause) {
    notify((cause as Error).message || '提交后台任务失败', true)
  } finally {
    busy.value = false
  }
}

async function cancel(job: Job) {
  if (busyJob.value) return
  busyJob.value = job.id
  try {
    replaceJob(await apiSend<Job>('POST', `/api/jobs/${encodeURIComponent(job.id)}/cancel`))
    notify('任务已取消')
  } catch (cause) {
    notify((cause as Error).message || '取消失败', true)
  } finally {
    busyJob.value = ''
  }
}

async function retry(job: Job) {
  if (busyJob.value) return
  busyJob.value = job.id
  try {
    replaceJob(await apiSend<Job>('POST', `/api/jobs/${encodeURIComponent(job.id)}/retry`))
    notify('已重新排队')
  } catch (cause) {
    notify((cause as Error).message || '重试失败', true)
  } finally {
    busyJob.value = ''
  }
}
</script>

<template>
  <div class="tasks-panel" data-testid="tasks-view">
    <p class="v2-hint tasks-intro">
      人数较多或资料包较大时，可在这里提交学生完整资料包（ZIP）后台导出；耗时较长的 PDF 生成也由同一个后台队列执行，离开页面不会中断，完成后在下方下载。
    </p>

    <div class="cuoti-panel">
      <div class="cuoti-panel-head">
        <h3>后台数据导出</h3>
        <span>按学生完整资料包提交，关闭页面也不会中断</span>
      </div>
      <div v-if="!students.length" class="cuoti-empty-mini">
        暂无可导出的学生（需要 MongoDB 工作区已有学生数据）。也可以先前往 <RouterLink to="/students">学生</RouterLink> 新增学生。
      </div>
      <template v-else>
        <div class="v2-toolbar">
          <button type="button" class="cuoti-btn v2-btn-sm" @click="toggleAll">{{ allSelected ? '清空选择' : '全选' }}</button>
          <span class="v2-count">已选 {{ selectedIds.length }} / {{ students.length }} 位学生</span>
        </div>
        <div class="v2-export-students">
          <label v-for="student in students" :key="student.id" class="v2-check">
            <input v-model="selectedIds" type="checkbox" :value="student.id">
            <span>{{ student.name }}</span>
            <small>{{ student.grade }} · 错题 {{ student.wrongCardCount ?? student.cardCount ?? 0 }} · 组卷 {{ student.paperCount ?? 0 }} · 报告 {{ student.reportCount ?? 0 }}</small>
          </label>
        </div>
        <div class="v2-toolbar">
          <button type="button" class="cuoti-btn cuoti-primary" :disabled="busy || !selectedIds.length" @click="createExport">
            {{ busy ? '提交中…' : '后台导出所选学生（ZIP）' }}
          </button>
          <span v-if="message" class="v2-message" :data-error="messageIsError ? 'true' : 'false'" data-testid="task-message">{{ message }}</span>
        </div>
      </template>
    </div>

    <div class="cuoti-panel">
      <div class="cuoti-panel-head">
        <h3>任务列表</h3>
        <span v-if="activeCount">进行中 {{ activeCount }} 个 · 自动刷新</span>
        <span v-else>显示最近 30 条</span>
      </div>
      <div v-if="loading" class="cuoti-empty-mini">加载中…</div>
      <div v-else-if="error" class="v2-error">
        {{ error }}
        <button class="cuoti-btn" type="button" @click="loadJobs()">重试</button>
      </div>
      <div v-else-if="!jobs.length" class="cuoti-empty-mini">还没有后台任务。勾选学生并提交导出后，任务会出现在这里。</div>
      <div v-else class="cuoti-table-wrap">
        <table class="cuoti-table">
          <thead>
            <tr><th>类型</th><th>状态</th><th>进度</th><th>结果 / 错误</th><th>创建时间</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="job in jobs" :key="job.id" :data-job-id="job.id">
              <td>{{ jobTypeLabel(job.type) }}</td>
              <td><StatusPill :status="job.status" /></td>
              <td class="v2-progress-cell">
                <div v-if="job.status === 'running' || job.status === 'queued'" class="v2-progress" role="progressbar" :aria-valuenow="job.progress || 0" aria-valuemin="0" aria-valuemax="100">
                  <i :style="{ width: `${job.progress || 0}%` }" />
                </div>
                <span>{{ job.status === 'succeeded' ? 100 : (job.progress || 0) }}%</span>
              </td>
              <td>
                <template v-if="job.status === 'succeeded' && job.result">
                  <span class="v2-job-file">{{ job.result.filename }}</span>
                  <small class="v2-job-size">{{ formatFileSize(job.result.size) }}</small>
                </template>
                <span v-else-if="job.status === 'failed'" class="v2-job-error">{{ job.error || '任务执行失败' }}</span>
                <span v-else class="v2-hint">—</span>
              </td>
              <td>{{ formatJobTime(job.createdAt) }}</td>
              <td class="v2-job-actions">
                <a
                  v-if="job.status === 'succeeded' && job.result"
                  class="cuoti-btn cuoti-primary v2-btn-sm"
                  :href="job.result.downloadUrl"
                  :download="job.result.filename"
                >下载</a>
                <button
                  v-if="job.status === 'queued'"
                  type="button"
                  class="cuoti-btn v2-btn-sm"
                  :disabled="busyJob === job.id"
                  @click="cancel(job)"
                >取消</button>
                <button
                  v-if="job.status === 'failed' || job.status === 'cancelled'"
                  type="button"
                  class="cuoti-btn v2-btn-sm"
                  :disabled="busyJob === job.id"
                  @click="retry(job)"
                >重试</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <p class="v2-hint tasks-note">
      后台任务由服务端持久化队列执行（默认并发 2），结果文件保存在 MongoDB GridFS 中，默认保留 7 天。
      PDF 导出与数据导出均复用原有的生成逻辑。
    </p>
  </div>
</template>

<style scoped>
.tasks-panel { display: grid; gap: 14px; }
.tasks-panel .v2-hint a { color: var(--cuoti-accent); }
</style>
