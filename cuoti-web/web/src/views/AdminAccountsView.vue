<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { apiGet, apiSend } from '../api/client'
import AdminPager from '../components/AdminPager.vue'
import { askConfirm } from '../lib/confirm'
import {
  ADMIN_TABS,
  accountStatusText,
  adminErrorMessage,
  adminQuery,
  formatAdminDate,
  initialOf,
  isForbiddenError,
  normalizeAdminTab,
  requestStatusText,
  requestTypeText,
  requestUserLine,
  roleText,
  userEmailText,
  type AccountRequestItem,
  type AccountRequestsResponse,
  type AdminTab,
  type AdminUser,
  type AdminUsersResponse,
} from '../lib/admin'
import { isSuperAdmin, session } from '../lib/session'

const route = useRoute()
const router = useRouter()

const allowed = computed(() => isSuperAdmin())
const forbidden = ref(false)
const denied = computed(() => !allowed.value || forbidden.value)

/** 当前 tab 以地址栏 ?tab= 为准（changes | approval | status，默认 changes）。 */
const activeTab = computed<AdminTab>(() => normalizeAdminTab(route.query.tab))

function switchTab(tab: AdminTab) {
  if (tab === activeTab.value) return
  // 保留其它 query 参数，仅替换 tab；地址栏变化后由 watch 触发对应列表加载。
  void router.replace({ query: { ...route.query, tab } })
}

// ===== 顶部消息提示（成功 6 秒自动消失，也可手动关闭；错误保留到关闭或下次提示） =====
const message = ref('')
const messageIsError = ref(false)
let messageTimer: number | undefined

function clearMessageTimer() {
  if (messageTimer !== undefined) {
    window.clearTimeout(messageTimer)
    messageTimer = undefined
  }
}

function clearMessage() {
  clearMessageTimer()
  message.value = ''
  messageIsError.value = false
}

function notify(text: string, isError = false) {
  clearMessageTimer()
  message.value = text
  messageIsError.value = isError
  if (!isError) {
    messageTimer = window.setTimeout(() => {
      message.value = ''
      messageIsError.value = false
      messageTimer = undefined
    }, 6000)
  }
}

function markForbidden(cause: unknown) {
  if (isForbiddenError(cause)) forbidden.value = true
}

function eventValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value
}

// ===== 信息变更（changes）：账号申请 =====
const requestLoaded = ref(false)
const requestsLoading = ref(false)
const requestsError = ref('')
const pendingItems = ref<AccountRequestItem[]>([])
const historyItems = ref<AccountRequestItem[]>([])
const pendingSummary = reactive({ total: 0, page: 1, totalPages: 1 })
const historySummary = reactive({ total: 0, page: 1, totalPages: 1 })
const pendingReqFilter = reactive({ accountId: '', type: 'all', dateFrom: '', dateTo: '' })
const historyReqFilter = reactive({ accountId: '', status: 'all', type: 'all', dateFrom: '', dateTo: '' })
const pendingPage = ref(1)
const historyPage = ref(1)
const requestPageSize = ref(10)
const requestBusyId = ref('')
const rejectingId = ref('')
const rejectNote = ref('')
const historyBatchMode = ref(false)
const historySelected = ref<string[]>([])
let requestTimer: number | undefined
let requestSeq = 0

const hasPendingReqFilter = computed(() => Boolean(
  pendingReqFilter.accountId || pendingReqFilter.type !== 'all' || pendingReqFilter.dateFrom || pendingReqFilter.dateTo,
))
const hasHistoryReqFilter = computed(() => Boolean(
  historyReqFilter.accountId || historyReqFilter.status !== 'all' || historyReqFilter.type !== 'all'
  || historyReqFilter.dateFrom || historyReqFilter.dateTo,
))
const allHistorySelected = computed(() => (
  historyItems.value.length > 0 && historyItems.value.every(item => historySelected.value.includes(item.id))
))

async function loadRequests() {
  if (!allowed.value) return
  const seq = ++requestSeq
  requestsLoading.value = true
  requestsError.value = ''
  try {
    const query = adminQuery({
      pendingPage: pendingPage.value,
      historyPage: historyPage.value,
      pageSize: requestPageSize.value,
      pendingAccountId: pendingReqFilter.accountId,
      pendingType: pendingReqFilter.type === 'all' ? '' : pendingReqFilter.type,
      pendingDateFrom: pendingReqFilter.dateFrom,
      pendingDateTo: pendingReqFilter.dateTo,
      historyAccountId: historyReqFilter.accountId,
      historyStatus: historyReqFilter.status === 'all' ? '' : historyReqFilter.status,
      historyType: historyReqFilter.type === 'all' ? '' : historyReqFilter.type,
      historyDateFrom: historyReqFilter.dateFrom,
      historyDateTo: historyReqFilter.dateTo,
    })
    const data = await apiGet<AccountRequestsResponse>(`/api/superadmin/account-requests?${query}`)
    if (seq !== requestSeq) return
    pendingItems.value = data.pending?.items || []
    historyItems.value = data.history?.items || []
    pendingSummary.total = Number(data.pending?.total) || 0
    pendingSummary.page = Number(data.pending?.page) || 1
    pendingSummary.totalPages = Math.max(1, Number(data.pending?.totalPages) || 1)
    historySummary.total = Number(data.history?.total) || 0
    historySummary.page = Number(data.history?.page) || 1
    historySummary.totalPages = Math.max(1, Number(data.history?.totalPages) || 1)
    pendingPage.value = pendingSummary.page
    historyPage.value = historySummary.page
    requestPageSize.value = Number(data.pageSize) || requestPageSize.value
    requestLoaded.value = true
    // 只保留当前页仍存在的勾选项（与旧版刷新后清理选择一致）。
    const visibleHistory = new Set(historyItems.value.map(item => item.id))
    historySelected.value = historySelected.value.filter(id => visibleHistory.has(id))
    if (rejectingId.value && !pendingItems.value.some(item => item.id === rejectingId.value)) {
      rejectingId.value = ''
      rejectNote.value = ''
    }
  } catch (cause) {
    if (seq !== requestSeq) return
    markForbidden(cause)
    requestsError.value = adminErrorMessage(cause, '读取账号变更申请失败')
  } finally {
    if (seq === requestSeq) requestsLoading.value = false
  }
}

function clearRequestTimer() {
  if (requestTimer !== undefined) {
    window.clearTimeout(requestTimer)
    requestTimer = undefined
  }
}

function runRequests() {
  clearRequestTimer()
  void loadRequests()
}

function scheduleRequests() {
  clearRequestTimer()
  requestTimer = window.setTimeout(() => {
    requestTimer = undefined
    void loadRequests()
  }, 180)
}

function onPendingReqAccountInput(event: Event) {
  pendingReqFilter.accountId = eventValue(event)
  pendingPage.value = 1
  scheduleRequests()
}

function onPendingReqTypeChange(event: Event) {
  pendingReqFilter.type = eventValue(event)
  pendingPage.value = 1
  runRequests()
}

function onPendingReqDateChange(field: 'dateFrom' | 'dateTo', event: Event) {
  pendingReqFilter[field] = eventValue(event)
  pendingPage.value = 1
  runRequests()
}

function onHistoryReqAccountInput(event: Event) {
  historyReqFilter.accountId = eventValue(event)
  historyPage.value = 1
  scheduleRequests()
}

function onHistoryReqStatusChange(event: Event) {
  historyReqFilter.status = eventValue(event)
  historyPage.value = 1
  runRequests()
}

function onHistoryReqTypeChange(event: Event) {
  historyReqFilter.type = eventValue(event)
  historyPage.value = 1
  runRequests()
}

function onHistoryReqDateChange(field: 'dateFrom' | 'dateTo', event: Event) {
  historyReqFilter[field] = eventValue(event)
  historyPage.value = 1
  runRequests()
}

function onRequestPageSizeChange(event: Event) {
  requestPageSize.value = Number(eventValue(event)) || 10
  pendingPage.value = 1
  historyPage.value = 1
  runRequests()
}

function changePendingPage(page: number) {
  pendingPage.value = page
  runRequests()
}

function changeHistoryPage(page: number) {
  historyPage.value = page
  runRequests()
}

function resetPendingReqFilter() {
  pendingReqFilter.accountId = ''
  pendingReqFilter.type = 'all'
  pendingReqFilter.dateFrom = ''
  pendingReqFilter.dateTo = ''
  pendingPage.value = 1
  runRequests()
}

function resetHistoryReqFilter() {
  historyReqFilter.accountId = ''
  historyReqFilter.status = 'all'
  historyReqFilter.type = 'all'
  historyReqFilter.dateFrom = ''
  historyReqFilter.dateTo = ''
  historyPage.value = 1
  runRequests()
}

function startReject(item: AccountRequestItem) {
  if (requestBusyId.value) return
  rejectingId.value = item.id
  rejectNote.value = ''
}

function cancelReject() {
  rejectingId.value = ''
  rejectNote.value = ''
}

async function reviewRequest(item: AccountRequestItem, action: 'approve' | 'reject', note = '') {
  if (!allowed.value || requestBusyId.value) return
  requestBusyId.value = item.id
  try {
    const payload: Record<string, string> = { id: item.id, action }
    if (note) payload.note = note
    await apiSend('POST', '/api/superadmin/account-requests/review', payload)
    if (action === 'approve') {
      notify(item.type === 'account_delete' ? '已通过注销申请，账号已注销并归档' : '已通过邮箱修改申请')
    } else {
      notify('已拒绝该申请')
    }
    rejectingId.value = ''
    rejectNote.value = ''
    await loadRequests()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '处理申请失败'), true)
  } finally {
    requestBusyId.value = ''
  }
}

async function approveRequest(item: AccountRequestItem) {
  if (requestBusyId.value) return
  const name = item.user?.displayName || '该账号'
  const confirmed = item.type === 'account_delete'
    ? await askConfirm({
        message: `确定通过「${name}」（ID ${item.user?.accountId ?? item.accountId ?? ''}，${item.user?.email || '未绑定邮箱'}）的注销申请吗？通过后会归档其工作区数据，然后注销该账号，操作不可恢复。`,
        danger: true,
        confirmLabel: '通过并注销',
      })
    : await askConfirm({
        message: `确定把「${name}」的邮箱从 ${item.user?.email || '当前邮箱'} 修改为 ${item.newEmail} 吗？通过后新邮箱立即可用于登录和找回密码。`,
        confirmLabel: '通过申请',
      })
  if (!confirmed) return
  void reviewRequest(item, 'approve')
}

function confirmReject(item: AccountRequestItem) {
  if (requestBusyId.value) return
  const note = rejectNote.value.trim().slice(0, 300)
  void reviewRequest(item, 'reject', note)
}

async function deleteRequest(item: AccountRequestItem) {
  if (!allowed.value || requestBusyId.value) return
  if (item.status === 'pending') {
    notify('正在审核中的申请不能删除，请先处理该申请', true)
    return
  }
  const who = item.user?.displayName || (item.accountId ? `账号 ${item.accountId}` : '该账号')
  if (!(await askConfirm({
    message: `确定删除「${who}」的${requestTypeText(item.type)}申请记录吗？只删除这条记录，不影响账号本身或其他记录。`,
    danger: true,
    confirmLabel: '删除记录',
  }))) return
  requestBusyId.value = item.id
  try {
    await apiSend('POST', '/api/superadmin/account-requests/delete', { id: item.id })
    historySelected.value = historySelected.value.filter(id => id !== item.id)
    notify('申请记录已删除')
    await loadRequests()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '删除申请记录失败'), true)
  } finally {
    requestBusyId.value = ''
  }
}

function enterHistoryBatch() {
  historyBatchMode.value = true
  historySelected.value = []
}

function exitHistoryBatch() {
  historyBatchMode.value = false
  historySelected.value = []
}

function toggleAllHistory() {
  const ids = historyItems.value.map(item => item.id)
  if (allHistorySelected.value) {
    historySelected.value = historySelected.value.filter(id => !ids.includes(id))
  } else {
    historySelected.value = [...new Set([...historySelected.value, ...ids])]
  }
}

async function deleteSelectedRequests() {
  if (!allowed.value || requestBusyId.value) return
  const ids = [...new Set(historySelected.value)]
  if (!ids.length) {
    notify('请选择要删除的申请记录', true)
    return
  }
  if (!(await askConfirm({
    message: `确定删除选中的 ${ids.length} 条已处理申请记录吗？只删除这些记录，不影响账号本身或其他记录。`,
    danger: true,
    confirmLabel: '删除所选',
  }))) return
  requestBusyId.value = '__batch__'
  try {
    await apiSend('POST', '/api/superadmin/account-requests/delete-batch', { ids })
    historySelected.value = []
    historyBatchMode.value = false
    notify(`已删除 ${ids.length} 条申请记录`)
    await loadRequests()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '批量删除申请记录失败'), true)
  } finally {
    requestBusyId.value = ''
  }
}

// ===== 注册审批（approval）与账号状态（status）：共用 /api/superadmin/users?adminView=1 =====
const usersLoaded = ref(false)
const usersLoading = ref(false)
const usersError = ref('')
const registeredUsers = ref<AdminUser[]>([])
const registeredSummary = reactive({ total: 0, page: 1, totalPages: 1, registeredTotal: 0 })
const approvalPendingUsers = ref<AdminUser[]>([])
const approvalPendingTotal = ref(0)
const approvalRejectedUsers = ref<AdminUser[]>([])
const approvalRejectedTotal = ref(0)
const regFilter = reactive({ accountId: '', status: 'all', createdFrom: '', createdTo: '' })
const approvalPendingFilter = reactive({ accountId: '', createdFrom: '', createdTo: '' })
const approvalRejectedFilter = reactive({ accountId: '', createdFrom: '', createdTo: '' })
const regPage = ref(1)
const regPageSize = ref(10)
const editingId = ref('')
const editDraft = reactive({ displayName: '', status: 'active' })
const editMessage = ref('')
const editMessageIsError = ref(false)
const editBusy = ref(false)
const userBatchMode = ref(false)
const selectedUserIds = ref<string[]>([])
const userBusyId = ref('')
const reviewingUserId = ref('')
let usersTimer: number | undefined
let usersSeq = 0

const editingUser = computed(() => registeredUsers.value.find(user => user.id === editingId.value) || null)
const selectableUsers = computed(() => registeredUsers.value.filter(user => !isSelf(user)))
const allPageSelected = computed(() => (
  selectableUsers.value.length > 0 && selectableUsers.value.every(user => selectedUserIds.value.includes(user.id))
))
const hasApprovalPendingFilter = computed(() => Boolean(
  approvalPendingFilter.accountId || approvalPendingFilter.createdFrom || approvalPendingFilter.createdTo,
))
const hasApprovalRejectedFilter = computed(() => Boolean(
  approvalRejectedFilter.accountId || approvalRejectedFilter.createdFrom || approvalRejectedFilter.createdTo,
))

function isSelf(user: AdminUser): boolean {
  return Boolean(session.user?.id && user.id === session.user.id)
}

async function loadUsers() {
  if (!allowed.value) return
  const seq = ++usersSeq
  usersLoading.value = true
  usersError.value = ''
  try {
    const query = adminQuery({
      adminView: '1',
      page: regPage.value,
      pageSize: regPageSize.value,
      accountId: regFilter.accountId,
      status: regFilter.status === 'all' ? '' : regFilter.status,
      registeredFrom: regFilter.createdFrom,
      registeredTo: regFilter.createdTo,
      pendingAccountId: approvalPendingFilter.accountId,
      pendingFrom: approvalPendingFilter.createdFrom,
      pendingTo: approvalPendingFilter.createdTo,
      rejectedAccountId: approvalRejectedFilter.accountId,
      rejectedFrom: approvalRejectedFilter.createdFrom,
      rejectedTo: approvalRejectedFilter.createdTo,
    })
    const data = await apiGet<AdminUsersResponse>(`/api/superadmin/users?${query}`)
    if (seq !== usersSeq) return
    registeredUsers.value = data.users || []
    registeredSummary.total = Number(data.total) || 0
    registeredSummary.page = Number(data.page) || 1
    registeredSummary.totalPages = Math.max(1, Number(data.totalPages) || 1)
    registeredSummary.registeredTotal = Number(data.registeredTotal) || 0
    regPage.value = registeredSummary.page
    regPageSize.value = Number(data.pageSize) || regPageSize.value
    approvalPendingUsers.value = data.pendingUsers || []
    approvalPendingTotal.value = Number(data.pendingTotal) || 0
    approvalRejectedUsers.value = data.rejectedUsers || []
    approvalRejectedTotal.value = Number(data.rejectedTotal) || 0
    usersLoaded.value = true
    const visibleSelectable = new Set(registeredUsers.value.filter(user => !isSelf(user)).map(user => user.id))
    selectedUserIds.value = selectedUserIds.value.filter(id => visibleSelectable.has(id))
    if (editingId.value && !registeredUsers.value.some(user => user.id === editingId.value)) cancelEdit()
  } catch (cause) {
    if (seq !== usersSeq) return
    markForbidden(cause)
    usersError.value = adminErrorMessage(cause, '读取账号列表失败')
  } finally {
    if (seq === usersSeq) usersLoading.value = false
  }
}

function clearUsersTimer() {
  if (usersTimer !== undefined) {
    window.clearTimeout(usersTimer)
    usersTimer = undefined
  }
}

function runUsers() {
  clearUsersTimer()
  void loadUsers()
}

function scheduleUsers() {
  clearUsersTimer()
  usersTimer = window.setTimeout(() => {
    usersTimer = undefined
    void loadUsers()
  }, 180)
}

// ----- 账号状态筛选（已注册账号） -----
function onRegAccountInput(event: Event) {
  regFilter.accountId = eventValue(event)
  regPage.value = 1
  scheduleUsers()
}

function onRegStatusChange(event: Event) {
  regFilter.status = eventValue(event)
  regPage.value = 1
  runUsers()
}

function onRegDateChange(field: 'createdFrom' | 'createdTo', event: Event) {
  regFilter[field] = eventValue(event)
  regPage.value = 1
  runUsers()
}

function onRegPageSizeChange(event: Event) {
  regPageSize.value = Number(eventValue(event)) || 10
  regPage.value = 1
  runUsers()
}

function changeRegPage(page: number) {
  regPage.value = page
  runUsers()
}

function resetRegFilter() {
  regFilter.accountId = ''
  regFilter.status = 'all'
  regFilter.createdFrom = ''
  regFilter.createdTo = ''
  regPage.value = 1
  runUsers()
}

// ----- 账号审批筛选（待审批 / 已拒绝；各自独立） -----
function onApprovalPendingAccountInput(event: Event) {
  approvalPendingFilter.accountId = eventValue(event)
  scheduleUsers()
}

function onApprovalPendingDateChange(field: 'createdFrom' | 'createdTo', event: Event) {
  approvalPendingFilter[field] = eventValue(event)
  runUsers()
}

function resetApprovalPendingFilter() {
  approvalPendingFilter.accountId = ''
  approvalPendingFilter.createdFrom = ''
  approvalPendingFilter.createdTo = ''
  runUsers()
}

function onApprovalRejectedAccountInput(event: Event) {
  approvalRejectedFilter.accountId = eventValue(event)
  scheduleUsers()
}

function onApprovalRejectedDateChange(field: 'createdFrom' | 'createdTo', event: Event) {
  approvalRejectedFilter[field] = eventValue(event)
  runUsers()
}

function resetApprovalRejectedFilter() {
  approvalRejectedFilter.accountId = ''
  approvalRejectedFilter.createdFrom = ''
  approvalRejectedFilter.createdTo = ''
  runUsers()
}

// ----- 注册审批操作（POST /api/admin/users/review，请求体为 { id, action }） -----
async function reviewRegistration(user: AdminUser, action: 'approve' | 'reject') {
  if (!allowed.value || reviewingUserId.value) return
  if (action === 'reject') {
    const ok = await askConfirm({
      message: `确定不通过「${user.displayName || '该账号'}」（ID ${user.accountId ?? ''}）的注册申请吗？拒绝后会释放邮箱，该账号不能登录。`,
      danger: true,
      confirmLabel: '不通过并释放邮箱',
    })
    if (!ok) return
  }
  reviewingUserId.value = `${user.id}:${action}`
  try {
    await apiSend('POST', '/api/admin/users/review', { id: user.id, action })
    notify(action === 'approve' ? '已批准该账号' : '已拒绝该注册申请')
    await loadUsers()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '处理注册申请失败'), true)
  } finally {
    reviewingUserId.value = ''
  }
}

// ----- 编辑账号 / 冻结与恢复 -----
function openEdit(user: AdminUser) {
  if (!allowed.value || editBusy.value || isSelf(user)) return
  editingId.value = user.id
  editDraft.displayName = user.displayName || ''
  editDraft.status = user.status === 'disabled' ? 'disabled' : 'active'
  editMessage.value = ''
  editMessageIsError.value = false
}

function cancelEdit() {
  editingId.value = ''
  editMessage.value = ''
  editMessageIsError.value = false
}

async function saveEdit() {
  if (editBusy.value || !editingId.value) return
  const target = registeredUsers.value.find(user => user.id === editingId.value)
  if (!target) {
    cancelEdit()
    return
  }
  if (isSelf(target)) {
    editMessage.value = '不能在账号管理中修改自己的超级管理员账号；请到个人资料页修改'
    editMessageIsError.value = true
    return
  }
  editBusy.value = true
  editMessage.value = ''
  editMessageIsError.value = false
  try {
    // 后端只接受 displayName / status（邮箱与角色不可通过此接口修改）。
    const updated = await apiSend<AdminUser>('PATCH', '/api/superadmin/users', {
      id: editingId.value,
      displayName: editDraft.displayName,
      status: editDraft.status,
    })
    editDraft.displayName = updated?.displayName || editDraft.displayName
    editDraft.status = updated?.status === 'disabled' ? 'disabled' : 'active'
    editMessage.value = '账号信息已保存'
    editMessageIsError.value = false
    notify('账号信息已保存')
    await loadUsers()
  } catch (cause) {
    markForbidden(cause)
    editMessage.value = adminErrorMessage(cause, '保存失败')
    editMessageIsError.value = true
  } finally {
    editBusy.value = false
  }
}

// ----- 注销（单条 / 批量） -----
async function removeUser(user: AdminUser) {
  if (!allowed.value || userBusyId.value) return
  if (isSelf(user)) {
    notify('不能注销自己的账号', true)
    return
  }
  const ok = await askConfirm({
    message: `确定注销「${user.displayName || '未命名账号'}」（ID ${user.accountId ?? ''}，${user.email || '未绑定邮箱'}）吗？`
      + '注销后该账号将无法登录，其工作区数据会先归档到“数据审计”（仅超级管理员可查看），然后从正常数据区移除；操作不可恢复。',
    danger: true,
    confirmLabel: '注销账号',
  })
  if (!ok) return
  userBusyId.value = user.id
  try {
    await apiSend('DELETE', `/api/superadmin/users?id=${encodeURIComponent(user.id)}`)
    if (editingId.value === user.id) cancelEdit()
    selectedUserIds.value = selectedUserIds.value.filter(id => id !== user.id)
    notify('账号已注销并归档')
    await loadUsers()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '注销账号失败'), true)
  } finally {
    userBusyId.value = ''
  }
}

function enterUserBatch() {
  userBatchMode.value = true
  selectedUserIds.value = []
  cancelEdit()
}

function exitUserBatch() {
  userBatchMode.value = false
  selectedUserIds.value = []
}

function toggleAllUsers() {
  const ids = selectableUsers.value.map(user => user.id)
  if (allPageSelected.value) {
    selectedUserIds.value = selectedUserIds.value.filter(id => !ids.includes(id))
  } else {
    selectedUserIds.value = [...new Set([...selectedUserIds.value, ...ids])]
  }
}

async function deleteSelectedUsers() {
  if (!allowed.value || userBusyId.value) return
  const ids = [...new Set(selectedUserIds.value)].filter(id => id !== session.user?.id)
  if (!ids.length) {
    notify('请选择要注销的账号', true)
    return
  }
  if (!(await askConfirm({
    message: `确定注销选中的 ${ids.length} 个账号吗？注销前会把每个账号的工作区数据归档到“数据审计”，然后移除账号；操作不可恢复。`,
    danger: true,
    confirmLabel: '批量注销',
  }))) return
  userBusyId.value = '__batch__'
  try {
    await apiSend('POST', '/api/superadmin/users/delete-batch', { ids })
    selectedUserIds.value = []
    userBatchMode.value = false
    cancelEdit()
    notify(`已注销 ${ids.length} 个账号并归档`)
    await loadUsers()
  } catch (cause) {
    markForbidden(cause)
    notify(adminErrorMessage(cause, '批量注销账号失败'), true)
  } finally {
    userBusyId.value = ''
  }
}

// ===== tab 切换：重置临时 UI 状态并加载对应数据 =====
function resetTabUi() {
  clearMessage()
  clearRequestTimer()
  clearUsersTimer()
  rejectingId.value = ''
  rejectNote.value = ''
  historyBatchMode.value = false
  historySelected.value = []
  userBatchMode.value = false
  selectedUserIds.value = []
  editingId.value = ''
  editMessage.value = ''
  editMessageIsError.value = false
}

watch(activeTab, (tab) => {
  resetTabUi()
  if (denied.value) return
  if (tab === 'changes') runRequests()
  else runUsers()
}, { immediate: true })

onBeforeUnmount(() => {
  clearMessageTimer()
  clearRequestTimer()
  clearUsersTimer()
})
</script>

<template>
  <div class="v2-view" data-testid="admin-accounts-view">
    <div v-if="denied" class="cuoti-account-page">
      <section class="cuoti-account-card">
        <div class="cuoti-account-note" data-error="true">需要超级管理员权限。</div>
      </section>
    </div>
    <template v-else>
      <nav class="cuoti-admin-inner-tabs admin-tabs" aria-label="账号管理分区">
        <button
          v-for="tab in ADMIN_TABS"
          :key="tab.id"
          class="cuoti-admin-inner-tab"
          type="button"
          :data-active="activeTab === tab.id ? 'true' : 'false'"
          :aria-current="activeTab === tab.id ? 'page' : undefined"
          :data-testid="`admin-tab-${tab.id}`"
          @click="switchTab(tab.id)"
        >
          <span>{{ tab.label }}</span>
          <small>{{ tab.hint }}</small>
        </button>
      </nav>

      <div
        v-if="message"
        class="admin-notice"
        :data-error="messageIsError ? 'true' : 'false'"
        role="status"
        data-testid="admin-message"
      >
        <span>{{ message }}</span>
        <button class="cuoti-btn v2-btn-sm" type="button" @click="clearMessage">关闭</button>
      </div>

      <!-- ================= 信息变更 ================= -->
      <template v-if="activeTab === 'changes'">
        <div v-if="!requestLoaded && requestsLoading" class="cuoti-loading">正在读取账号变更申请…</div>
        <div v-else-if="!requestLoaded && requestsError" class="v2-error">
          {{ requestsError }}
          <button class="cuoti-btn" type="button" @click="runRequests">重试</button>
        </div>
        <template v-else>
          <div v-if="requestsError" class="admin-error-bar" role="alert">
            <span>{{ requestsError }}</span>
            <button class="cuoti-btn v2-btn-sm" type="button" @click="runRequests">重试</button>
          </div>
          <div class="cuoti-admin-view-stack cuoti-admin-redesign cuoti-admin-v2">
            <section class="cuoti-account-card cuoti-admin-operation-card cuoti-admin-actions-panel cuoti-admin-panel-action">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号变更</span>
                  <h2>待处理申请</h2>
                </div>
                <span class="cuoti-admin-panel-count">{{ pendingSummary.total }} 条待处理<template v-if="requestsLoading"> · 加载中…</template></span>
              </div>
              <p class="cuoti-account-note cuoti-admin-panel-desc">
                这里只展示正在处理的账号变更申请；审核通过或拒绝后自动进入下方「已处理记录」。筛选条件只需要账号 ID 和提交时间。
              </p>
              <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
                <div class="cuoti-admin-filter-bar-v2">
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field">
                    <span>账号 ID</span>
                    <input
                      type="search"
                      :value="pendingReqFilter.accountId"
                      placeholder="输入账号 ID"
                      autocomplete="off"
                      data-testid="pending-filter-account"
                      @input="onPendingReqAccountInput"
                    >
                  </label>
                  <label class="cuoti-admin-filter-field">
                    <span>申请类型</span>
                    <select :value="pendingReqFilter.type" aria-label="待处理申请类型筛选" @change="onPendingReqTypeChange">
                      <option value="all">全部类型</option>
                      <option value="email_change">邮箱变更</option>
                      <option value="account_delete">注销账号</option>
                    </select>
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>提交时间从</span>
                    <input type="date" :value="pendingReqFilter.dateFrom" @change="onPendingReqDateChange('dateFrom', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>提交时间到</span>
                    <input type="date" :value="pendingReqFilter.dateTo" @change="onPendingReqDateChange('dateTo', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-page-field">
                    <span>每页显示</span>
                    <select :value="requestPageSize" aria-label="每页显示条数" @change="onRequestPageSizeChange">
                      <option v-for="size in [10, 20, 50]" :key="size" :value="size">{{ size }} 条</option>
                    </select>
                  </label>
                  <button class="cuoti-btn" type="button" @click="resetPendingReqFilter">重置筛选</button>
                </div>
              </div>
              <div class="cuoti-admin-request-zones">
                <div class="cuoti-admin-request-list">
                  <div v-if="!pendingItems.length" class="cuoti-admin-request-empty">
                    {{ hasPendingReqFilter ? '没有符合筛选条件的待处理申请。' : '当前没有待处理的账号变更申请。' }}
                  </div>
                  <div
                    v-for="item in pendingItems"
                    :key="item.id"
                    class="cuoti-admin-request admin-request-card"
                    :data-status="item.status"
                    :data-testid="`request-row-${item.id}`"
                  >
                    <div class="cuoti-admin-request-info">
                      <div class="cuoti-account-row-title">
                        <strong>{{ requestTypeText(item.type) }}申请</strong>
                        <span class="cuoti-request-type" :data-type="item.type">{{ requestTypeText(item.type) }}</span>
                        <span class="cuoti-request-status" :data-status="item.status">{{ requestStatusText(item.status) }}</span>
                      </div>
                      <small>{{ requestUserLine(item) }}</small>
                      <div v-if="item.type === 'email_change'" class="cuoti-admin-request-line">
                        <span>申请改为</span><strong>{{ item.newEmail }}</strong>
                      </div>
                      <div class="cuoti-admin-request-reason">
                        <span>申请原因</span>
                        <p>{{ item.reason || '未填写' }}</p>
                      </div>
                      <small>
                        提交于 {{ formatAdminDate(item.createdAt) || '未知时间' }} · 最近更新 {{ formatAdminDate(item.updatedAt) || '未知时间' }}<template v-if="item.reviewedAt"> · 处理于 {{ formatAdminDate(item.reviewedAt) }}</template>
                      </small>
                      <small v-if="item.reviewNote">处理说明：{{ item.reviewNote }}</small>
                    </div>
                    <div class="cuoti-admin-request-actions">
                      <button class="cuoti-btn" type="button" :disabled="Boolean(requestBusyId)" @click="startReject(item)">拒绝</button>
                      <button
                        class="cuoti-btn"
                        :class="item.type === 'account_delete' ? 'cuoti-danger' : 'cuoti-primary'"
                        type="button"
                        :disabled="Boolean(requestBusyId)"
                        data-testid="request-approve"
                        @click="approveRequest(item)"
                      >{{ item.type === 'account_delete' ? '通过并注销' : '通过' }}</button>
                    </div>
                    <div v-if="rejectingId === item.id" class="admin-reject-panel">
                      <label>
                        <span>拒绝理由（可选，最多 300 字，会记录到处理说明中）</span>
                        <textarea
                          v-model="rejectNote"
                          rows="2"
                          maxlength="300"
                          placeholder="例如：新邮箱无法验证 / 申请原因不充分"
                          :disabled="requestBusyId === item.id"
                          data-testid="reject-note"
                        />
                      </label>
                      <div class="admin-reject-actions">
                        <button
                          class="cuoti-btn cuoti-danger"
                          type="button"
                          :disabled="requestBusyId === item.id"
                          data-testid="reject-confirm"
                          @click="confirmReject(item)"
                        >{{ requestBusyId === item.id ? '处理中…' : '确认拒绝' }}</button>
                        <button class="cuoti-btn" type="button" :disabled="requestBusyId === item.id" @click="cancelReject">取消</button>
                      </div>
                    </div>
                  </div>
                </div>
                <AdminPager :page="pendingSummary.page" :pages="pendingSummary.totalPages" :total="pendingSummary.total" unit="条" @change="changePendingPage" />
              </div>
            </section>

            <section class="cuoti-account-card cuoti-admin-info-panel cuoti-admin-panel-info">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号变更</span>
                  <h2>已处理记录</h2>
                </div>
                <span class="cuoti-admin-panel-count">{{ historySummary.total }} 条记录<template v-if="requestsLoading"> · 加载中…</template></span>
              </div>
              <p class="cuoti-account-note cuoti-admin-panel-desc">
                已处理记录只读留存。需要一次删除多条记录时，先点击「批量删除」进入选择模式，再勾选记录并删除。
              </p>
              <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
                <div class="cuoti-admin-filter-bar-v2">
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field">
                    <span>账号 ID</span>
                    <input
                      type="search"
                      :value="historyReqFilter.accountId"
                      placeholder="输入账号 ID"
                      autocomplete="off"
                      data-testid="history-filter-account"
                      @input="onHistoryReqAccountInput"
                    >
                  </label>
                  <label class="cuoti-admin-filter-field">
                    <span>处理结果</span>
                    <select :value="historyReqFilter.status" aria-label="已处理申请状态筛选" @change="onHistoryReqStatusChange">
                      <option value="all">全部结果</option>
                      <option value="approved">已通过</option>
                      <option value="rejected">未通过</option>
                      <option value="withdrawn">已撤回</option>
                    </select>
                  </label>
                  <label class="cuoti-admin-filter-field">
                    <span>申请类型</span>
                    <select :value="historyReqFilter.type" aria-label="已处理申请类型筛选" @change="onHistoryReqTypeChange">
                      <option value="all">全部类型</option>
                      <option value="email_change">邮箱变更</option>
                      <option value="account_delete">注销账号</option>
                    </select>
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>提交时间从</span>
                    <input type="date" :value="historyReqFilter.dateFrom" @change="onHistoryReqDateChange('dateFrom', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>提交时间到</span>
                    <input type="date" :value="historyReqFilter.dateTo" @change="onHistoryReqDateChange('dateTo', $event)">
                  </label>
                  <button class="cuoti-btn" type="button" @click="resetHistoryReqFilter">重置筛选</button>
                </div>
              </div>
              <div class="cuoti-admin-request-zones">
                <div class="cuoti-admin-request-zone">
                  <div class="cuoti-admin-request-zone-head">
                    <div v-if="!historyBatchMode" class="cuoti-batch-toolbar cuoti-batch-toolbar-v2 cuoti-admin-batch-idle">
                      <span class="cuoti-admin-batch-hint">需要一次删除多条记录时，先进入批量删除模式，再勾选记录。</span>
                      <button class="cuoti-btn" type="button" :disabled="!historyItems.length" data-testid="history-batch-enter" @click="enterHistoryBatch">批量删除</button>
                    </div>
                    <div v-else class="cuoti-batch-toolbar cuoti-batch-toolbar-v2">
                      <span class="cuoti-admin-mode-note">批量删除模式</span>
                      <label class="cuoti-batch-all">
                        <input
                          type="checkbox"
                          :checked="allHistorySelected"
                          :disabled="!historyItems.length || Boolean(requestBusyId)"
                          data-testid="history-select-all"
                          @change="toggleAllHistory"
                        >
                        <span>全选本页</span>
                      </label>
                      <button
                        class="cuoti-btn cuoti-danger"
                        type="button"
                        :disabled="!historySelected.length || Boolean(requestBusyId)"
                        data-testid="history-delete-selected"
                        @click="deleteSelectedRequests"
                      >删除选中{{ historySelected.length ? `（${historySelected.length}）` : '' }}</button>
                      <button class="cuoti-btn" type="button" :disabled="Boolean(requestBusyId)" @click="exitHistoryBatch">退出批量</button>
                    </div>
                  </div>
                  <div class="cuoti-admin-request-list">
                    <div v-if="!historyItems.length" class="cuoti-admin-request-empty">
                      {{ hasHistoryReqFilter ? '没有符合筛选条件的已处理记录。' : '当前没有已处理的账号变更申请。' }}
                    </div>
                    <div
                      v-for="item in historyItems"
                      :key="item.id"
                      class="cuoti-admin-request admin-request-card"
                      :data-status="item.status"
                      :data-testid="`history-row-${item.id}`"
                    >
                      <label v-if="historyBatchMode" class="cuoti-batch-check" title="选择这条记录">
                        <input v-model="historySelected" type="checkbox" :value="item.id" aria-label="选择此申请记录">
                      </label>
                      <div class="cuoti-admin-request-info">
                        <div class="cuoti-account-row-title">
                          <strong>{{ requestTypeText(item.type) }}申请</strong>
                          <span class="cuoti-request-type" :data-type="item.type">{{ requestTypeText(item.type) }}</span>
                          <span class="cuoti-request-status" :data-status="item.status">{{ requestStatusText(item.status) }}</span>
                        </div>
                        <small>{{ requestUserLine(item) }}</small>
                        <div v-if="item.type === 'email_change'" class="cuoti-admin-request-line">
                          <span>申请改为</span><strong>{{ item.newEmail }}</strong>
                        </div>
                        <div class="cuoti-admin-request-reason">
                          <span>申请原因</span>
                          <p>{{ item.reason || '未填写' }}</p>
                        </div>
                        <small>
                          提交于 {{ formatAdminDate(item.createdAt) || '未知时间' }} · 最近更新 {{ formatAdminDate(item.updatedAt) || '未知时间' }}<template v-if="item.reviewedAt"> · 处理于 {{ formatAdminDate(item.reviewedAt) }}</template>
                        </small>
                        <small v-if="item.reviewNote">处理说明：{{ item.reviewNote }}</small>
                      </div>
                      <div v-if="!historyBatchMode" class="cuoti-admin-request-actions">
                        <button
                          class="cuoti-btn cuoti-danger"
                          type="button"
                          :disabled="Boolean(requestBusyId)"
                          data-testid="request-delete"
                          @click="deleteRequest(item)"
                        >删除记录</button>
                      </div>
                    </div>
                  </div>
                </div>
                <AdminPager :page="historySummary.page" :pages="historySummary.totalPages" :total="historySummary.total" unit="条" @change="changeHistoryPage" />
              </div>
            </section>
          </div>
        </template>
      </template>

      <!-- ================= 账号审批 / 账号状态 ================= -->
      <template v-else>
        <div v-if="!usersLoaded && usersLoading" class="cuoti-loading">
          {{ activeTab === 'approval' ? '正在读取账号审批数据…' : '正在读取已注册账号…' }}
        </div>
        <div v-else-if="!usersLoaded && usersError" class="v2-error">
          {{ usersError }}
          <button class="cuoti-btn" type="button" @click="runUsers">重试</button>
        </div>
        <template v-else>
          <div v-if="usersError" class="admin-error-bar" role="alert">
            <span>{{ usersError }}</span>
            <button class="cuoti-btn v2-btn-sm" type="button" @click="runUsers">重试</button>
          </div>

          <!-- ================= 账号审批 ================= -->
          <div v-if="activeTab === 'approval'" class="cuoti-admin-view-stack cuoti-admin-redesign cuoti-admin-v2">
            <section class="cuoti-account-card cuoti-admin-operation-card cuoti-admin-actions-panel cuoti-admin-panel-action">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号审批</span>
                  <h2>待审批账号</h2>
                </div>
                <span class="cuoti-admin-panel-count">{{ approvalPendingTotal }} 条待审批<template v-if="usersLoading"> · 加载中…</template></span>
              </div>
              <p class="cuoti-account-note cuoti-admin-panel-desc">
                通过或不通过新注册账号的申请；通过后进入「账号状态」，不通过后进入下方「已拒绝申请」并释放邮箱。筛选条件只需要账号 ID 和注册时间。
              </p>
              <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
                <div class="cuoti-admin-filter-bar-v2">
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field">
                    <span>账号 ID</span>
                    <input
                      type="search"
                      :value="approvalPendingFilter.accountId"
                      placeholder="输入账号 ID"
                      autocomplete="off"
                      data-testid="approval-filter-account"
                      @input="onApprovalPendingAccountInput"
                    >
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间从</span>
                    <input type="date" :value="approvalPendingFilter.createdFrom" @change="onApprovalPendingDateChange('createdFrom', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间到</span>
                    <input type="date" :value="approvalPendingFilter.createdTo" @change="onApprovalPendingDateChange('createdTo', $event)">
                  </label>
                  <button class="cuoti-btn" type="button" @click="resetApprovalPendingFilter">重置筛选</button>
                </div>
              </div>
              <div class="cuoti-account-approval-workspace">
                <div class="cuoti-super-list">
                  <div v-if="!approvalPendingUsers.length" class="cuoti-admin-request-empty">
                    {{ hasApprovalPendingFilter ? '没有符合筛选条件的待审批注册申请。' : '当前没有待审批的注册申请。' }}
                  </div>
                  <div
                    v-for="user in approvalPendingUsers"
                    :key="user.id"
                    class="cuoti-super-user"
                    :data-testid="`pending-user-${user.id}`"
                  >
                    <div class="cuoti-super-user-info">
                      <div class="cuoti-account-row-title">
                        <strong class="cuoti-admin-name" :data-initial="initialOf(user)">{{ user.displayName || user.username || '未命名账号' }}</strong>
                        <span class="cuoti-account-handle">ID {{ user.accountId ?? '' }}</span>
                        <span class="cuoti-account-status" data-status="pending">{{ accountStatusText('pending') }}</span>
                      </div>
                      <small>邮箱：{{ userEmailText(user) }}</small>
                      <small>注册于 {{ formatAdminDate(user.createdAt) || '未知' }}</small>
                      <small v-if="user.profile?.contact">联系方式：{{ user.profile.contact }}</small>
                      <small v-if="user.profile?.bio">简介：{{ user.profile.bio }}</small>
                    </div>
                    <div class="cuoti-super-user-actions">
                      <button
                        class="cuoti-btn cuoti-primary"
                        type="button"
                        :disabled="Boolean(reviewingUserId)"
                        data-testid="approval-user-approve"
                        @click="reviewRegistration(user, 'approve')"
                      >通过</button>
                      <button
                        class="cuoti-btn"
                        type="button"
                        :disabled="Boolean(reviewingUserId)"
                        data-testid="approval-user-reject"
                        @click="reviewRegistration(user, 'reject')"
                      >不通过</button>
                    </div>
                  </div>
                </div>
                <div v-if="approvalPendingTotal > approvalPendingUsers.length" class="cuoti-admin-request-empty admin-more-note">
                  还有 {{ approvalPendingTotal - approvalPendingUsers.length }} 条待审批申请未显示，请先处理当前列表后刷新。
                </div>
              </div>
            </section>

            <section class="cuoti-account-card cuoti-admin-info-panel cuoti-admin-panel-info">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号审批</span>
                  <h2>已拒绝申请</h2>
                </div>
                <span class="cuoti-admin-panel-count">{{ approvalRejectedTotal }} 条已拒绝<template v-if="usersLoading"> · 加载中…</template></span>
              </div>
              <p class="cuoti-account-note cuoti-admin-panel-desc">
                已拒绝的注册申请会释放邮箱，可改用该邮箱重新注册。筛选条件只需要账号 ID 和注册时间。
              </p>
              <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new">
                <div class="cuoti-admin-filter-bar-v2">
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field">
                    <span>账号 ID</span>
                    <input
                      type="search"
                      :value="approvalRejectedFilter.accountId"
                      placeholder="输入账号 ID"
                      autocomplete="off"
                      data-testid="rejected-filter-account"
                      @input="onApprovalRejectedAccountInput"
                    >
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间从</span>
                    <input type="date" :value="approvalRejectedFilter.createdFrom" @change="onApprovalRejectedDateChange('createdFrom', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间到</span>
                    <input type="date" :value="approvalRejectedFilter.createdTo" @change="onApprovalRejectedDateChange('createdTo', $event)">
                  </label>
                  <button class="cuoti-btn" type="button" @click="resetApprovalRejectedFilter">重置筛选</button>
                </div>
              </div>
              <div class="cuoti-account-approval-rejected">
                <div class="cuoti-super-list">
                  <div v-if="!approvalRejectedUsers.length" class="cuoti-admin-request-empty">
                    {{ hasApprovalRejectedFilter ? '没有符合筛选条件的已拒绝申请。' : '当前没有已拒绝的注册申请。' }}
                  </div>
                  <div
                    v-for="user in approvalRejectedUsers"
                    :key="user.id"
                    class="cuoti-super-user"
                    :data-testid="`rejected-user-${user.id}`"
                  >
                    <div class="cuoti-super-user-info">
                      <div class="cuoti-account-row-title">
                        <strong class="cuoti-admin-name" :data-initial="initialOf(user)">{{ user.displayName || user.username || '未命名账号' }}</strong>
                        <span class="cuoti-account-handle">ID {{ user.accountId ?? '' }}</span>
                        <span class="cuoti-account-status" data-status="rejected">{{ accountStatusText('rejected') }}</span>
                      </div>
                      <small>{{ user.email || '邮箱已释放' }} · 申请于 {{ formatAdminDate(user.createdAt) || '未知' }}</small>
                    </div>
                  </div>
                </div>
                <div v-if="approvalRejectedTotal > approvalRejectedUsers.length" class="cuoti-admin-request-empty admin-more-note">
                  仅显示最近 {{ approvalRejectedUsers.length }} 条已拒绝申请，共 {{ approvalRejectedTotal }} 条。
                </div>
              </div>
            </section>
          </div>

          <!-- ================= 账号状态 ================= -->
          <div v-else class="cuoti-admin-view-stack cuoti-admin-redesign cuoti-admin-v2">
            <section v-if="editingUser" class="cuoti-account-card cuoti-super-edit" data-testid="user-edit-card">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号编辑</span>
                  <h2>编辑账号 · ID {{ editingUser.accountId ?? '' }}</h2>
                </div>
                <span class="cuoti-admin-panel-count">编辑中</span>
              </div>
              <form @submit.prevent="saveEdit">
                <div class="cuoti-super-edit-grid">
                  <label class="cuoti-account-field">
                    <span>显示名 / 姓名</span>
                    <input v-model="editDraft.displayName" maxlength="40" required data-testid="edit-display-name">
                  </label>
                  <label class="cuoti-account-field">
                    <span>邮箱 <small>只能通过“信息变更”审批修改</small></span>
                    <input :value="editingUser.email || '未绑定'" readonly>
                  </label>
                  <label class="cuoti-account-field">
                    <span>角色 <small>系统只保留一个超级管理员，不可修改</small></span>
                    <input :value="roleText(editingUser.role)" readonly>
                  </label>
                  <label class="cuoti-account-field">
                    <span>状态</span>
                    <select v-model="editDraft.status" data-testid="edit-status">
                      <option value="active">正常</option>
                      <option value="disabled">冻结</option>
                    </select>
                  </label>
                </div>
                <p class="cuoti-account-note">
                  「正常」可以登录使用；「冻结」后该账号不能登录。修改邮箱不会解除冻结，必须在状态中明确改为正常。超级管理员不能直接修改账号邮箱、角色，也不能在账号管理中修改自己的账号。
                </p>
                <div class="cuoti-account-form-foot">
                  <button class="cuoti-btn cuoti-primary" type="submit" :disabled="editBusy" data-testid="edit-save">{{ editBusy ? '保存中…' : '保存修改' }}</button>
                  <button class="cuoti-btn" type="button" :disabled="editBusy" @click="cancelEdit">取消</button>
                  <span
                    v-if="editMessage"
                    class="cuoti-account-message"
                    :data-error="editMessageIsError ? 'true' : 'false'"
                    data-testid="edit-message"
                  >{{ editMessage }}</span>
                </div>
              </form>
            </section>

            <section class="cuoti-account-card cuoti-registered-card cuoti-admin-info-panel cuoti-admin-panel-info">
              <div class="cuoti-admin-panel-head">
                <div class="cuoti-admin-panel-heading">
                  <span class="cuoti-admin-panel-label">账号状态</span>
                  <h2>已注册账号</h2>
                </div>
                <span class="cuoti-admin-panel-count">{{ registeredSummary.total }} 条结果<template v-if="usersLoading"> · 加载中…</template></span>
              </div>
              <p class="cuoti-account-note cuoti-admin-panel-desc">
                共 {{ registeredSummary.registeredTotal }} 个正常或冻结账号，当前筛选 {{ registeredSummary.total }} 个。筛选条件为账号 ID、状态和注册时间；编辑、注销或进入批量注销模式后可操作账号。
              </p>
              <div class="cuoti-admin-filter-shell cuoti-admin-filter-shell-new cuoti-admin-shared-filter">
                <div class="cuoti-admin-filter-bar-v2">
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-id-field">
                    <span>账号 ID</span>
                    <input
                      type="search"
                      :value="regFilter.accountId"
                      placeholder="输入账号 ID"
                      autocomplete="off"
                      data-testid="status-filter-account"
                      @input="onRegAccountInput"
                    >
                  </label>
                  <label class="cuoti-admin-filter-field">
                    <span>状态</span>
                    <select :value="regFilter.status" aria-label="账号状态筛选" @change="onRegStatusChange">
                      <option value="all">全部状态</option>
                      <option value="active">正常</option>
                      <option value="disabled">冻结</option>
                    </select>
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间从</span>
                    <input type="date" :value="regFilter.createdFrom" @change="onRegDateChange('createdFrom', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-date-field">
                    <span>注册时间到</span>
                    <input type="date" :value="regFilter.createdTo" @change="onRegDateChange('createdTo', $event)">
                  </label>
                  <label class="cuoti-admin-filter-field cuoti-admin-filter-page-field">
                    <span>每页显示</span>
                    <select :value="regPageSize" aria-label="每页显示条数" @change="onRegPageSizeChange">
                      <option v-for="size in [10, 20, 50]" :key="size" :value="size">{{ size }} 条</option>
                    </select>
                  </label>
                  <button class="cuoti-btn" type="button" @click="resetRegFilter">重置筛选</button>
                </div>
              </div>
              <div class="cuoti-batch-toolbar cuoti-batch-toolbar-list cuoti-batch-toolbar-v2">
                <template v-if="!userBatchMode">
                  <span class="cuoti-admin-batch-hint">需要一次注销多个账号时，先进入批量注销模式，再勾选账号并确认注销；当前登录账号不可选择。</span>
                  <button class="cuoti-btn" type="button" :disabled="!registeredUsers.length" data-testid="user-batch-enter" @click="enterUserBatch">批量注销</button>
                </template>
                <template v-else>
                  <span class="cuoti-admin-mode-note">批量注销模式</span>
                  <label class="cuoti-batch-all">
                    <input
                      type="checkbox"
                      :checked="allPageSelected"
                      :disabled="!selectableUsers.length || Boolean(userBusyId)"
                      data-testid="user-select-all"
                      @change="toggleAllUsers"
                    >
                    <span>全选本页</span>
                  </label>
                  <button
                    class="cuoti-btn cuoti-danger"
                    type="button"
                    :disabled="!selectedUserIds.length || Boolean(userBusyId)"
                    data-testid="user-delete-selected"
                    @click="deleteSelectedUsers"
                  >注销选中{{ selectedUserIds.length ? `（${selectedUserIds.length}）` : '' }}</button>
                  <button class="cuoti-btn" type="button" :disabled="Boolean(userBusyId)" @click="exitUserBatch">退出批量</button>
                </template>
              </div>
              <div class="cuoti-super-list">
                <div v-if="!registeredUsers.length" class="cuoti-admin-request-empty">没有符合条件的已注册账号。</div>
                <div
                  v-for="user in registeredUsers"
                  :key="user.id"
                  class="cuoti-super-user"
                  :data-testid="`user-row-${user.id}`"
                >
                  <label v-if="userBatchMode && !isSelf(user)" class="cuoti-batch-check" title="选择此账号注销">
                    <input v-model="selectedUserIds" type="checkbox" :value="user.id" aria-label="选择此账号">
                  </label>
                  <span v-else-if="userBatchMode && isSelf(user)" class="cuoti-batch-check cuoti-batch-check-disabled" title="当前登录账号不能选择注销"></span>
                  <div class="cuoti-super-user-info">
                    <div class="cuoti-account-row-title">
                      <strong class="cuoti-admin-name" :data-initial="initialOf(user)">{{ user.displayName || user.username || '未命名账号' }}</strong>
                      <span class="cuoti-account-handle">ID {{ user.accountId ?? '' }}</span>
                      <span v-if="isSelf(user)" class="cuoti-account-role">当前登录</span>
                      <span class="cuoti-account-role">{{ roleText(user.role) }}</span>
                      <span class="cuoti-account-status" :data-status="user.status || 'active'">{{ accountStatusText(user.status || 'active') }}</span>
                    </div>
                    <small>邮箱：{{ userEmailText(user) }}</small>
                    <small>审批状态：已通过 · 注册于 {{ formatAdminDate(user.createdAt) || '未知' }} · 最近登录 {{ formatAdminDate(user.lastLoginAt) || '从未登录' }}</small>
                    <small v-if="user.profile?.contact">联系方式：{{ user.profile.contact }}</small>
                    <small v-if="user.profile?.bio">简介：{{ user.profile.bio }}</small>
                  </div>
                  <div v-if="!isSelf(user) && !userBatchMode" class="cuoti-super-user-actions">
                    <button class="cuoti-btn" type="button" :disabled="Boolean(userBusyId)" data-testid="user-edit" @click="openEdit(user)">编辑</button>
                    <button class="cuoti-btn cuoti-danger" type="button" :disabled="Boolean(userBusyId)" data-testid="user-delete" @click="removeUser(user)">注销</button>
                  </div>
                </div>
              </div>
              <AdminPager :page="registeredSummary.page" :pages="registeredSummary.totalPages" :total="registeredSummary.total" unit="个账号" @change="changeRegPage" />
            </section>
          </div>
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.admin-tabs {
  margin-bottom: 2px;
}

.admin-notice,
.admin-error-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--cuoti-accent) 24%, var(--cuoti-border));
  border-radius: 10px;
  background: color-mix(in srgb, var(--cuoti-accent) 5%, var(--cuoti-surface));
  color: var(--cuoti-text);
  font-size: 12px;
  line-height: 1.6;
}

.admin-notice[data-error="true"],
.admin-error-bar {
  border-color: color-mix(in srgb, var(--cuoti-danger) 30%, var(--cuoti-border));
  background: color-mix(in srgb, var(--cuoti-danger) 6%, var(--cuoti-surface));
  color: var(--cuoti-danger);
}

.admin-notice > span,
.admin-error-bar > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.admin-error-bar .cuoti-btn,
.admin-notice .cuoti-btn {
  flex: none;
}

.admin-request-card {
  flex-wrap: wrap;
}

.admin-reject-panel {
  flex: 1 1 100%;
  display: grid;
  gap: 8px;
  margin-top: 2px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--cuoti-danger) 26%, var(--cuoti-border));
  border-radius: 12px;
  background: color-mix(in srgb, var(--cuoti-danger) 5%, var(--cuoti-surface));
}

.admin-reject-panel label {
  display: grid;
  gap: 6px;
  color: var(--cuoti-muted);
  font-size: 11px;
  line-height: 1.5;
}

.admin-reject-panel textarea {
  width: 100%;
  min-height: 62px;
  padding: 8px 10px;
  border: 1px solid var(--cuoti-border);
  border-radius: 9px;
  background: var(--cuoti-surface);
  color: var(--cuoti-text);
  font: inherit;
  font-size: 12px;
  line-height: 1.6;
  resize: vertical;
  outline: none;
}

.admin-reject-panel textarea:focus {
  border-color: var(--cuoti-accent);
}

.admin-reject-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.admin-more-note {
  margin-top: 10px;
}
</style>
