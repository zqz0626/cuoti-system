<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ApiError, apiGet, apiRaw, apiSend } from '../api/client'
import { askConfirm } from '../lib/confirm'
import {
  accountDateText,
  accountRequestStatusText,
  asAccountUser,
} from '../lib/account'
import type { AccountRequestItem, AccountUser } from '../lib/account'
import { loadSession, session } from '../lib/session'

interface PageNotice {
  text: string
  error: boolean
}

type SecurityModal = 'password' | 'email' | 'delete' | null

// ===== 当前账号 =====
const user = computed<AccountUser | null>(() => asAccountUser(session.user))
const account = computed<AccountUser>(() => user.value ?? {})
const notice = ref<PageNotice | null>(null)

const emailConfigured = computed(() => {
  const status = session.notification as { emailConfigured?: unknown } | null
  if (!status || typeof status !== 'object') return true
  return typeof status.emailConfigured === 'boolean' ? status.emailConfigured : true
})

const isSuperAdmin = computed(() => account.value.role === 'super_admin')
const hasVerifiedEmail = computed(() => Boolean(account.value.email && account.value.emailVerifiedAt))

function errorText(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : String(cause ?? '')
  return message || fallback
}

// ===== 账号申请列表 =====
const requests = ref<AccountRequestItem[]>([])
const requestsLoaded = ref(false)
const requestsLoading = ref(false)
const requestsError = ref('')
let requestsPromise: Promise<void> | null = null

function latestRequest(type: string): AccountRequestItem | null {
  return requests.value.find(item => item.type === type) || null
}

function loadRequests(): Promise<void> {
  if (!user.value) {
    requests.value = []
    requestsLoaded.value = false
    return Promise.resolve()
  }
  if (requestsPromise) return requestsPromise
  requestsLoading.value = true
  requestsError.value = ''
  requestsPromise = (async () => {
    try {
      const data = await apiGet<{ requests?: AccountRequestItem[] }>('/api/account/requests')
      requests.value = Array.isArray(data.requests) ? data.requests : []
    } catch (cause) {
      requestsError.value = errorText(cause, '读取申请信息失败')
      if (!requestsLoaded.value) requests.value = []
    } finally {
      requestsLoaded.value = true
      requestsLoading.value = false
      requestsPromise = null
    }
  })()
  return requestsPromise
}

const emailRequest = computed(() => latestRequest('email_change'))
const deleteRequest = computed(() => latestRequest('account_delete'))

function requestButtonLabel(request: AccountRequestItem | null, idleLabel: string): string {
  if (request?.status === 'pending') return '查看进度'
  if (request?.status === 'rejected') return '查看申请'
  return idleLabel
}

const emailRequestText = computed(() => {
  const request = emailRequest.value
  const current = account.value
  if (request?.status === 'pending') return `修改邮箱申请审核中 · 新邮箱 ${request.newEmail || ''}`
  if (request?.status === 'rejected') return '上次修改邮箱申请未通过'
  return current.email ? `当前邮箱：${current.email}${current.emailVerifiedAt ? ' · 已验证' : ''}` : '尚未绑定邮箱'
})

const emailRequestHint = computed(() => {
  const status = emailRequest.value?.status
  if (status === 'pending') return '可查看进度、修改申请信息或撤回申请'
  if (status === 'rejected') return '点击查看申请详情或重新提交'
  return '提交邮箱修改申请，管理员审核通过后才会生效'
})

const deleteRequestText = computed(() => {
  const status = deleteRequest.value?.status
  if (status === 'pending') return '注销账号申请审核中'
  if (status === 'rejected') return '上次注销账号申请未通过'
  return '申请注销当前账号'
})

const deleteRequestHint = computed(() => {
  if (isSuperAdmin.value) return '超级管理员账号不能申请注销'
  return deleteRequest.value?.status === 'pending'
    ? '可查看进度、修改申请信息或撤回申请'
    : '提交申请后由管理员审核，审核通过前可撤回'
})

// ===== 安全设置：修改密码 / 邮箱申请 / 注销申请 =====
const securityModal = ref<SecurityModal>(null)

const passwordForm = reactive({ currentPassword: '', newPassword: '', confirmPassword: '', emailCode: '' })
const passwordBusy = ref(false)
const passwordSending = ref(false)
const passwordEmailNotice = ref<PageNotice>({ text: '', error: false })
const passwordMessage = ref<PageNotice>({ text: '', error: false })
const passwordNeedLogin = ref(false)

const passwordWarning = computed(() => {
  if (!hasVerifiedEmail.value) return '当前账号还没有已验证邮箱，请先完成邮箱验证后再修改密码。'
  if (!emailConfigured.value) return '服务器尚未配置邮件发送服务，暂时无法发送验证码。'
  return ''
})
const passwordEmailReady = computed(() => hasVerifiedEmail.value && emailConfigured.value)

function resetPasswordFields() {
  passwordForm.currentPassword = ''
  passwordForm.newPassword = ''
  passwordForm.confirmPassword = ''
  passwordForm.emailCode = ''
}

function openPasswordModal() {
  if (!user.value) return
  securityModal.value = 'password'
  resetPasswordFields()
  passwordEmailNotice.value = { text: '', error: false }
  passwordMessage.value = { text: '', error: false }
  passwordNeedLogin.value = false
  passwordBusy.value = false
  passwordSending.value = false
}

async function sendPasswordCode() {
  if (passwordSending.value) return
  passwordSending.value = true
  passwordEmailNotice.value = { text: '', error: false }
  try {
    const data = await apiRaw<{ target: string; expiresInMinutes: number }>('POST', '/api/account/password/email-code')
    passwordEmailNotice.value = {
      text: `验证码已发送到 ${data.target}，${data.expiresInMinutes} 分钟内有效`,
      error: false,
    }
  } catch (cause) {
    passwordEmailNotice.value = { text: errorText(cause, '发送验证码失败'), error: true }
  } finally {
    passwordSending.value = false
  }
}

async function changePassword() {
  if (passwordBusy.value) return
  passwordMessage.value = { text: '', error: false }
  passwordNeedLogin.value = false
  const currentPassword = passwordForm.currentPassword
  const newPassword = passwordForm.newPassword
  const confirmPassword = passwordForm.confirmPassword
  const emailCode = passwordForm.emailCode.trim()
  const showError = (text: string) => {
    passwordMessage.value = { text, error: true }
  }
  if (!currentPassword) {
    showError('请输入当前密码')
    return
  }
  if (newPassword.length < 8) {
    showError('新密码至少需要 8 个字符')
    return
  }
  if (newPassword !== confirmPassword) {
    showError('两次输入的新密码不一致')
    return
  }
  if (newPassword === currentPassword) {
    showError('新密码不能和当前密码相同')
    return
  }
  if (!/^\d{6}$/.test(emailCode)) {
    showError('请输入 6 位邮箱验证码')
    return
  }
  passwordBusy.value = true
  try {
    // 用 apiRaw：401 时不整页跳转，而是在弹窗里提示“旧会话失效”。
    await apiRaw<AccountUser>('POST', '/api/account/password', { currentPassword, newPassword, emailCode })
    resetPasswordFields()
    passwordMessage.value = { text: '密码已修改，其他已登录的浏览器需要重新登录', error: false }
    // 后端已更新 sessionVersion 并下发新 cookie；刷新一次登录态以同步。
    await loadSession(true)
    if (!user.value) {
      notice.value = { text: '密码已修改。当前会话已失效，请重新登录。', error: false }
      closeSecurityModal()
    }
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 401) {
      passwordNeedLogin.value = true
      passwordMessage.value = { text: '登录已失效，请重新登录后再修改密码', error: true }
    } else {
      passwordMessage.value = { text: errorText(cause, '修改密码失败'), error: true }
    }
  } finally {
    passwordBusy.value = false
  }
}

// --- 邮箱修改 / 注销申请弹窗 ---
const requestForm = reactive({ newEmail: '', reason: '' })
const requestNotice = ref<PageNotice>({ text: '', error: false })
const requestBusy = ref(false)
const requestRestarting = ref(false)
const withdrawBusyId = ref('')

const requestModalType = computed<'email_change' | 'account_delete' | null>(() => {
  if (securityModal.value === 'email') return 'email_change'
  if (securityModal.value === 'delete') return 'account_delete'
  return null
})

const requestLatest = computed(() => (requestModalType.value ? latestRequest(requestModalType.value) : null))
const requestActive = computed(() => {
  const latest = requestLatest.value
  return !requestRestarting.value && latest && ['pending', 'rejected'].includes(latest.status) ? latest : null
})
const requestPending = computed(() => requestActive.value?.status === 'pending')
const requestRejected = computed(() => requestActive.value?.status === 'rejected')

const requestModalTitle = computed(() => {
  const isDelete = securityModal.value === 'delete'
  const active = requestPending.value || requestRejected.value
  if (isDelete) return active ? '注销账号申请' : '申请注销账号'
  return active ? '修改邮箱申请' : '申请修改邮箱'
})

const requestModalLead = computed(() => {
  if (securityModal.value === 'delete') {
    if (requestPending.value) return '申请正在等待管理员审核。审核通过前可以修改申请原因，或撤回申请。'
    if (requestRejected.value) return '上次注销申请未通过，可以查看申请信息后重新提交。'
    return '提交注销申请后由管理员审核；审核通过前可以随时撤回。'
  }
  if (requestPending.value) return '申请正在等待管理员审核。可以修改新邮箱和申请原因，或撤回申请后重新填写。'
  if (requestRejected.value) return '上次修改邮箱申请未通过，可以查看申请信息后重新提交。'
  return '用户不能直接修改邮箱。请填写新邮箱和修改原因，提交后由管理员审核。'
})

function initRequestForm() {
  const type = requestModalType.value
  if (!type) return
  const request = latestRequest(type)
  if (request && ['pending', 'rejected'].includes(request.status)) {
    Object.assign(requestForm, { newEmail: request.newEmail || '', reason: request.reason || '' })
  } else {
    Object.assign(requestForm, { newEmail: '', reason: '' })
  }
}

async function openRequestModal(kind: 'email' | 'delete') {
  if (!user.value) return
  if (user.value.role === 'super_admin') {
    notice.value = {
      text: kind === 'delete' ? '超级管理员账号不能申请注销' : '超级管理员账号不能提交邮箱修改申请',
      error: true,
    }
    return
  }
  notice.value = null
  securityModal.value = kind
  requestNotice.value = { text: '', error: false }
  requestRestarting.value = false
  requestBusy.value = false
  // 先拉取最新申请，确保“进行中/已驳回”状态和按钮文案准确。
  await loadRequests()
  if (securityModal.value !== kind) return
  initRequestForm()
}

function closeSecurityModal() {
  securityModal.value = null
  requestNotice.value = { text: '', error: false }
  requestRestarting.value = false
  passwordEmailNotice.value = { text: '', error: false }
  passwordMessage.value = { text: '', error: false }
  passwordNeedLogin.value = false
  resetPasswordFields()
}

function restartRequest() {
  requestRestarting.value = true
  Object.assign(requestForm, { newEmail: '', reason: '' })
  requestNotice.value = { text: '', error: false }
  requestBusy.value = false
}

async function submitRequest() {
  if (requestBusy.value) return
  const type = requestModalType.value
  if (!type) return
  const newEmail = requestForm.newEmail.trim()
  const reason = requestForm.reason.trim()
  if (type === 'email_change' && !newEmail) {
    requestNotice.value = { text: '请填写新邮箱', error: true }
    return
  }
  if (!reason) {
    requestNotice.value = { text: '请填写申请原因', error: true }
    return
  }
  const active = requestActive.value
  const editingPending = !requestRestarting.value && active?.status === 'pending'
  requestBusy.value = true
  requestNotice.value = { text: '', error: false }
  try {
    if (editingPending && active) {
      await apiSend<AccountRequestItem>('PATCH', '/api/account/requests', {
        id: active.id,
        reason,
        ...(type === 'email_change' ? { newEmail } : {}),
      })
    } else {
      await apiSend<AccountRequestItem>('POST', '/api/account/requests', {
        type,
        reason,
        ...(type === 'email_change' ? { newEmail } : {}),
      })
    }
    closeSecurityModal()
    await loadRequests()
    notice.value = {
      text: editingPending ? '申请信息已更新，等待管理员审核' : '申请已提交，等待管理员审核',
      error: false,
    }
  } catch (cause) {
    // 409（已有待审核申请 / 申请已处理）等错误直接展示后端中文提示。
    requestNotice.value = { text: errorText(cause, '提交申请失败'), error: true }
    // 申请状态可能已在别处变化（已撤回/已审核），刷新列表让弹窗切到最新状态。
    if (cause instanceof ApiError && cause.status === 409) await loadRequests()
  } finally {
    requestBusy.value = false
  }
}

async function withdrawRequest(id: string) {
  if (!id || withdrawBusyId.value) return
  const confirmed = await askConfirm({
    message: '确定撤回这条申请吗？撤回后管理员将不再审核。',
    danger: true,
    confirmLabel: '撤回申请',
  })
  if (!confirmed) return
  withdrawBusyId.value = id
  try {
    await apiSend<AccountRequestItem>('POST', '/api/account/requests/withdraw', { id })
    if (securityModal.value === 'email' || securityModal.value === 'delete') closeSecurityModal()
    await loadRequests()
    notice.value = { text: '申请已撤回', error: false }
  } catch (cause) {
    const text = errorText(cause, '撤回申请失败')
    if (securityModal.value === 'email' || securityModal.value === 'delete') {
      requestNotice.value = { text, error: true }
    } else {
      notice.value = { text, error: true }
    }
    if (cause instanceof ApiError && cause.status === 409) await loadRequests()
  } finally {
    withdrawBusyId.value = ''
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (securityModal.value) closeSecurityModal()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void loadRequests()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="account-settings-panel" data-testid="account-settings-panel">
    <!-- 未启用账号 / 本地模式 -->
    <section v-if="!user" class="cuoti-account-card" data-testid="account-settings-unavailable">
      <div class="cuoti-profile-section-head">
        <div><h2>账号设置</h2></div>
      </div>
      <div class="cuoti-account-note">当前未启用账号登录，可以继续使用本地模式；启用账号后，这里可以修改密码、申请修改邮箱与注销账号。</div>
    </section>

    <template v-else>
      <!-- 账户安全 -->
      <section class="cuoti-account-card cuoti-profile-security" data-testid="security-card">
        <div class="cuoti-profile-section-head">
          <div><h2>账户安全</h2></div>
          <p>邮箱修改和账号注销需要提交申请并由管理员审核；密码修改需要验证当前邮箱。</p>
        </div>
        <div v-if="!account.email" class="cuoti-account-note cuoti-security-warning">当前账号还没有绑定邮箱。新注册账号必须验证邮箱；邮箱也用于找回密码，请尽快绑定。</div>
        <div class="cuoti-account-security-grid cuoti-security-actions">
          <div class="cuoti-security-action-card">
            <span class="cuoti-security-action-icon" aria-hidden="true">@</span>
            <div class="cuoti-security-action-info">
              <h3>修改邮箱</h3>
              <p data-testid="security-email-text">{{ emailRequestText }}</p>
              <small>{{ emailRequestHint }}</small>
            </div>
            <button
              class="cuoti-btn"
              type="button"
              :disabled="isSuperAdmin || requestsLoading"
              :title="isSuperAdmin ? '超级管理员账号不能提交邮箱修改申请' : undefined"
              data-testid="security-email"
              @click="openRequestModal('email')"
            >{{ requestButtonLabel(emailRequest, '申请修改邮箱') }}</button>
          </div>
          <div class="cuoti-security-action-card">
            <span class="cuoti-security-action-icon" aria-hidden="true">•••</span>
            <div class="cuoti-security-action-info">
              <h3>修改密码</h3>
              <p>登录密码</p>
              <small>修改时需要验证当前邮箱，成功后其他设备需要重新登录</small>
            </div>
            <button class="cuoti-btn" type="button" data-testid="security-password" @click="openPasswordModal">修改密码</button>
          </div>
          <div class="cuoti-security-action-card cuoti-security-action-wide cuoti-security-action-danger">
            <span class="cuoti-security-action-icon" aria-hidden="true">!</span>
            <div class="cuoti-security-action-info">
              <h3>注销账号</h3>
              <p data-testid="security-delete-text">{{ deleteRequestText }}</p>
              <small>{{ deleteRequestHint }}</small>
            </div>
            <button
              class="cuoti-btn cuoti-danger"
              type="button"
              :disabled="isSuperAdmin || requestsLoading"
              :title="isSuperAdmin ? '超级管理员账号不能申请注销' : undefined"
              data-testid="security-delete"
              @click="openRequestModal('delete')"
            >{{ requestButtonLabel(deleteRequest, '申请注销账号') }}</button>
          </div>
        </div>
      </section>

      <div v-if="notice" class="cuoti-account-message account-settings-notice" :data-error="notice.error ? 'true' : 'false'" role="status" data-testid="account-settings-notice">{{ notice.text }}</div>

      <!-- 退出登录 -->
      <section class="cuoti-account-card account-logout-card" data-testid="account-logout-card">
        <div>
          <b>退出登录</b>
          <small>退出后需要重新输入账号和密码；本地模式不受影响。</small>
        </div>
        <a class="cuoti-btn" href="/logout" data-testid="account-logout">退出登录</a>
      </section>

      <!-- 修改密码弹窗 -->
      <div v-if="securityModal === 'password'" class="cuoti-backdrop" @click.self="closeSecurityModal">
        <section class="cuoti-modal cuoti-account-security-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-account-security-title" data-testid="password-modal">
          <div class="cuoti-security-dialog-head">
            <span class="cuoti-security-dialog-icon" aria-hidden="true">•••</span>
            <div class="cuoti-security-dialog-title"><div class="cuoti-modal-kicker">账户安全</div><h2 id="cuoti-account-security-title">修改密码</h2></div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeSecurityModal">×</button>
          </div>
          <p class="cuoti-account-security-lead">修改成功后，其他已登录的浏览器会失效，需要使用新密码重新登录。</p>
          <div class="cuoti-account-security-modal-body">
            <div v-if="passwordWarning" class="cuoti-security-inline-warning">{{ passwordWarning }}</div>
            <form class="cuoti-password-change-form" data-testid="password-form" novalidate @submit.prevent="changePassword">
              <label class="cuoti-security-field">
                <span>当前密码</span>
                <input v-model="passwordForm.currentPassword" name="currentPassword" type="password" autocomplete="current-password" placeholder="请输入当前密码" required>
              </label>
              <div class="cuoti-password-pair">
                <label class="cuoti-security-field">
                  <span>新密码（至少 8 位）</span>
                  <input v-model="passwordForm.newPassword" name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="设置新密码" required data-testid="password-new">
                </label>
                <label class="cuoti-security-field">
                  <span>确认新密码</span>
                  <input v-model="passwordForm.confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="再次输入新密码" required data-testid="password-confirm">
                </label>
              </div>
              <div class="cuoti-password-email-panel">
                <div class="cuoti-password-email-head">
                  <span class="cuoti-password-email-icon" aria-hidden="true">@</span>
                  <div>
                    <strong>邮箱验证</strong>
                    <small>{{ hasVerifiedEmail ? '验证码会发送到 ' + (account.email || '') : '需要先绑定并验证邮箱后才能修改密码' }}</small>
                  </div>
                </div>
                <div class="cuoti-password-email-block">
                  <label class="cuoti-security-field">
                    <span>邮箱验证码</span>
                    <input v-model="passwordForm.emailCode" name="emailCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6 位验证码" required data-testid="password-email-code">
                  </label>
                  <button class="cuoti-btn" type="button" :disabled="!passwordEmailReady || passwordSending" data-testid="password-send-code" @click="sendPasswordCode">{{ passwordSending ? '发送中…' : '发送验证码' }}</button>
                </div>
                <div class="cuoti-account-message cuoti-password-email-message" :data-error="passwordEmailNotice.error ? 'true' : 'false'" data-testid="password-email-message">{{ passwordEmailNotice.text }}</div>
              </div>
              <div class="cuoti-password-foot">
                <span class="cuoti-account-message" :data-error="passwordMessage.error ? 'true' : 'false'" data-testid="password-message">{{ passwordMessage.text }}</span>
                <a v-if="passwordNeedLogin" class="cuoti-btn" href="/app/#/login">重新登录</a>
                <button class="cuoti-btn cuoti-primary" type="submit" :disabled="passwordBusy">{{ passwordBusy ? '修改中…' : '确认修改' }}</button>
              </div>
            </form>
          </div>
        </section>
      </div>

      <!-- 修改邮箱 / 注销账号申请弹窗 -->
      <div v-if="securityModal === 'email' || securityModal === 'delete'" class="cuoti-backdrop" @click.self="closeSecurityModal">
        <section
          class="cuoti-modal cuoti-account-security-modal cuoti-account-request-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cuoti-account-security-title"
          :data-testid="securityModal === 'delete' ? 'delete-request-modal' : 'email-request-modal'"
        >
          <div class="cuoti-security-dialog-head">
            <span class="cuoti-security-dialog-icon" :class="{ 'is-danger': securityModal === 'delete' }" aria-hidden="true">{{ securityModal === 'delete' ? '!' : '@' }}</span>
            <div class="cuoti-security-dialog-title"><div class="cuoti-modal-kicker">账户安全</div><h2 id="cuoti-account-security-title">{{ requestModalTitle }}</h2></div>
            <button class="cuoti-close" type="button" aria-label="关闭" @click="closeSecurityModal">×</button>
          </div>
          <p class="cuoti-account-security-lead">{{ requestModalLead }}</p>
          <div class="cuoti-account-security-modal-body">
            <div v-if="requestsLoading && !requestsLoaded" class="cuoti-account-note">正在读取申请信息…</div>
            <template v-else-if="requestRejected && requestActive">
              <div class="cuoti-request-status-row">
                <span class="cuoti-request-status" :data-status="requestActive?.status">{{ accountRequestStatusText(requestActive?.status) }}</span>
                <small>提交于 {{ accountDateText(requestActive?.createdAt) || '未知时间' }}<template v-if="requestActive?.reviewedAt"> · 处理于 {{ accountDateText(requestActive?.reviewedAt) }}</template></small>
              </div>
              <div class="cuoti-request-summary">
                <div v-if="securityModal === 'email'"><span>申请的新邮箱</span><strong>{{ requestActive?.newEmail }}</strong></div>
                <div><span>申请原因</span><p>{{ requestActive?.reason }}</p></div>
                <div v-if="requestActive?.reviewNote"><span>处理说明</span><p>{{ requestActive?.reviewNote }}</p></div>
              </div>
              <div class="cuoti-account-message cuoti-request-message" :data-error="requestNotice.error ? 'true' : 'false'" data-testid="request-message">{{ requestNotice.text }}</div>
              <div class="cuoti-request-actions">
                <span class="cuoti-request-spacer"></span>
                <button class="cuoti-btn" type="button" @click="closeSecurityModal">关闭</button>
                <button class="cuoti-btn cuoti-primary" type="button" data-testid="request-restart" @click="restartRequest">重新申请</button>
              </div>
            </template>
            <template v-else>
              <div v-if="requestPending && requestActive" class="cuoti-request-status-row">
                <span class="cuoti-request-status" :data-status="requestActive?.status">{{ accountRequestStatusText(requestActive?.status) }}</span>
                <small>提交于 {{ accountDateText(requestActive?.createdAt) || '未知时间' }}</small>
              </div>
              <form class="cuoti-request-form" data-testid="request-form" novalidate @submit.prevent="submitRequest">
                <label v-if="securityModal === 'email'" class="cuoti-security-field">
                  <span>新邮箱</span>
                  <input v-model="requestForm.newEmail" type="email" autocomplete="email" maxlength="254" placeholder="name@example.com" data-testid="request-new-email">
                </label>
                <label class="cuoti-security-field">
                  <span>申请原因</span>
                  <textarea
                    v-model="requestForm.reason"
                    rows="4"
                    maxlength="400"
                    :placeholder="securityModal === 'email' ? '请说明修改邮箱的原因，例如换工作邮箱、原邮箱停用' : '请说明注销账号的原因'"
                    data-testid="request-reason"
                  ></textarea>
                </label>
                <div class="cuoti-account-message cuoti-request-message" :data-error="requestNotice.error ? 'true' : 'false'" data-testid="request-message">{{ requestNotice.text }}</div>
                <div class="cuoti-request-actions">
                  <button
                    v-if="requestPending && requestActive"
                    class="cuoti-btn cuoti-danger"
                    type="button"
                    :disabled="withdrawBusyId === requestActive?.id"
                    data-testid="request-withdraw"
                    @click="withdrawRequest(requestActive?.id || '')"
                  >{{ withdrawBusyId === requestActive?.id ? '撤回中…' : '撤回申请' }}</button>
                  <span class="cuoti-request-spacer"></span>
                  <button class="cuoti-btn" type="button" @click="closeSecurityModal">取消</button>
                  <button class="cuoti-btn cuoti-primary" type="submit" :disabled="requestBusy" data-testid="request-submit">{{ requestBusy ? '提交中…' : (requestPending ? '保存修改' : (securityModal === 'email' ? '提交申请' : '提交注销申请')) }}</button>
                </div>
                <small v-if="requestPending" class="cuoti-request-tip">提交修改后申请仍会保持审核中；管理员审核前可以随时撤回。</small>
              </form>
            </template>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.account-settings-panel { display: grid; gap: 14px; }
.account-settings-panel .cuoti-security-actions { gap: 16px; }
.account-settings-notice {
  display: flex;
  align-items: center;
  min-height: 38px;
  margin: 0;
  padding: 9px 14px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  background: var(--cuoti-surface);
  box-shadow: 0 1px 2px var(--cuoti-shadow-soft);
}
.account-settings-notice[data-error="true"] {
  border-color: color-mix(in srgb, var(--cuoti-danger) 35%, var(--cuoti-border));
  background: var(--cuoti-danger-soft);
  color: var(--cuoti-danger);
}
.account-logout-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px;
}
.account-logout-card b { display: block; font-size: 14px; }
.account-logout-card small { display: block; margin-top: 4px; color: var(--cuoti-muted); font-size: 12px; }
</style>
