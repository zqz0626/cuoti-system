<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ApiError, apiGet, apiRaw, apiSend } from '../api/client'
import { askConfirm } from '../lib/confirm'
import {
  ACCOUNT_AVATAR_MAX_BYTES,
  ACCOUNT_GIF_AVATAR_MAX_BYTES,
  accountAgeFromBirthday,
  accountAvatarBaseCrop,
  accountAvatarCropCss,
  accountAvatarInitial,
  accountAvatarMimeFromFile,
  accountDateText,
  accountFormFromUser,
  accountRequestStatusText,
  accountRequestTypeText,
  accountRoleText,
  accountStatusText,
  asAccountUser,
  clampAccountAvatarCrop,
} from '../lib/account'
import type { AccountAvatarCrop, AccountForm, AccountRequestItem, AccountUser } from '../lib/account'
import { loadSession, session } from '../lib/session'

interface ProfileFact {
  label: string
  value: string
  emptyText?: string
  full?: boolean
}

interface PageNotice {
  text: string
  error: boolean
}

interface AvatarDraft {
  fileName: string
  isGif: boolean
  dataUrl: string
  width: number
  height: number
  zoom: number
  baseCrop: AccountAvatarCrop
  crop: AccountAvatarCrop
}

interface CropDrag {
  startX: number
  startY: number
  left: number
  top: number
  stageSize: number
}

type SecurityModal = 'password' | 'email' | 'delete' | null

// ===== 账号与概览 =====
const user = computed<AccountUser | null>(() => asAccountUser(session.user))
/** 模板中非空使用；真正的空账号判断走 user。 */
const account = computed<AccountUser>(() => user.value ?? {})
const loading = ref(!session.loaded)
const refreshing = ref(false)
const pageError = ref('')
const notice = ref<PageNotice | null>(null)

const emailConfigured = computed(() => {
  const status = session.notification as { emailConfigured?: unknown } | null
  if (!status || typeof status !== 'object') return true
  return typeof status.emailConfigured === 'boolean' ? status.emailConfigured : true
})

const isSuperAdmin = computed(() => account.value.role === 'super_admin')
const hasVerifiedEmail = computed(() => Boolean(account.value.email && account.value.emailVerifiedAt))

const overviewFacts = computed<ProfileFact[]>(() => {
  if (!user.value) return []
  const current = account.value
  return [
    { label: '账号 ID', value: current.accountId !== undefined && current.accountId !== null ? String(current.accountId) : '', emptyText: '—' },
    { label: '显示名', value: current.displayName || current.name || '', emptyText: '未设置' },
    {
      label: '邮箱',
      value: current.email ? `${current.email} · ${current.emailVerifiedAt ? '已验证' : '未验证'}` : '',
      emptyText: '未绑定',
    },
    { label: '角色', value: accountRoleText(current.role) },
    { label: '账号状态', value: accountStatusText(current.status) },
    { label: '注册时间', value: accountDateText(current.createdAt), emptyText: '未知' },
  ]
})

function errorText(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : String(cause ?? '')
  return message || fallback
}

// ===== 个人资料表单 =====
const editing = ref(false)
const saving = ref(false)
const form = reactive<AccountForm>(accountFormFromUser(null))
const ageText = computed(() => {
  const age = accountAgeFromBirthday(form.birthday)
  return age === null ? '' : `${age} 岁`
})

const profileFacts = computed<ProfileFact[]>(() => {
  const age = accountAgeFromBirthday(form.birthday)
  const email = account.value.email ? `${account.value.email}${account.value.emailVerifiedAt ? ' · 已验证' : ''}` : ''
  return [
    { label: '用户名', value: form.displayName || account.value.displayName || '' },
    { label: '邮箱', value: email, emptyText: '未绑定' },
    { label: '生日', value: form.birthday },
    { label: '年龄', value: age === null ? '' : `${age} 岁` },
    { label: '学校', value: form.school },
    { label: '任教学科', value: form.subject },
    { label: '联系方式', value: form.contact },
    { label: '个人简介', value: form.bio, full: true },
  ]
})

function fillForm(source: AccountUser | null | undefined) {
  Object.assign(form, accountFormFromUser(source))
}

function startEdit() {
  if (!user.value) return
  fillForm(user.value)
  editing.value = true
  notice.value = null
}

function cancelEdit() {
  if (saving.value) return
  fillForm(user.value)
  editing.value = false
  notice.value = null
  closeCrop()
}

async function saveProfile() {
  if (saving.value || !user.value) return
  const displayName = form.displayName.trim()
  if (!displayName) {
    notice.value = { text: '用户名不能为空', error: true }
    return
  }
  if (form.birthday && !/^\d{4}-\d{2}-\d{2}$/.test(form.birthday)) {
    notice.value = { text: '生日格式不正确', error: true }
    return
  }
  saving.value = true
  notice.value = null
  try {
    const updated = await apiSend<AccountUser>('PATCH', '/api/account', {
      displayName,
      school: form.school.trim(),
      subject: form.subject.trim(),
      contact: form.contact.trim(),
      bio: form.bio.trim(),
      birthday: form.birthday,
      avatar: form.avatar,
      avatarCrop: form.avatar ? form.avatarCrop : null,
    })
    editing.value = false
    notice.value = { text: '个人资料已保存', error: false }
    if (updated) fillForm(updated)
    // 与旧版一致：保存后强制刷新一次登录态，确保侧边栏/页头使用最新资料。
    await loadSession(true)
    if (user.value) {
      fillForm(user.value)
    } else {
      notice.value = { text: '个人资料已保存，但当前登录状态已失效，请重新登录。', error: true }
    }
  } catch (cause) {
    notice.value = { text: errorText(cause, '保存个人资料失败'), error: true }
  } finally {
    saving.value = false
  }
}

// ===== 头像选择、裁剪与预览 =====
const avatarInput = ref<HTMLInputElement | null>(null)
const draft = ref<AvatarDraft | null>(null)
const previewAvatar = ref(false)
let cropDrag: CropDrag | null = null

function pickAvatar() {
  avatarInput.value?.click()
}

function onAvatarFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void handleAvatarFile(file)
}

function avatarNotice(text: string, error: boolean) {
  notice.value = { text, error }
}

async function handleAvatarFile(file: File): Promise<void> {
  if (!editing.value) return
  const mime = accountAvatarMimeFromFile(file)
  if (!mime) {
    avatarNotice('头像仅支持 PNG、JPG、WebP 或 GIF 图片', true)
    return
  }
  const limit = mime === 'image/gif' ? ACCOUNT_GIF_AVATAR_MAX_BYTES : ACCOUNT_AVATAR_MAX_BYTES
  if (Number(file.size || 0) > limit) {
    avatarNotice(mime === 'image/gif' ? 'GIF 头像不能超过 20MB' : '头像图片不能超过 4MB', true)
    return
  }
  const dataUrl = await readFileAsDataUrl(file, mime)
  if (!dataUrl) {
    avatarNotice('读取头像图片失败，请重新选择', true)
    return
  }
  try {
    const image = await loadImage(dataUrl)
    if (!editing.value) return
    const width = image.naturalWidth || 1
    const height = image.naturalHeight || 1
    const baseCrop = accountAvatarBaseCrop(width, height)
    draft.value = {
      fileName: file.name || '',
      isGif: mime === 'image/gif',
      dataUrl,
      width,
      height,
      zoom: 1,
      baseCrop,
      crop: { ...baseCrop },
    }
  } catch {
    avatarNotice('读取头像图片失败，请重新选择', true)
  }
}

function readFileAsDataUrl(file: File, mime: string): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => resolve('')
    reader.readAsDataURL(file.type ? file : new Blob([file], { type: mime }))
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image load failed'))
    image.src = src
  })
}

function removeAvatar() {
  if (!editing.value) return
  form.avatar = ''
  form.avatarCrop = null
  avatarNotice('头像已移除，点击「保存资料」后生效', false)
}

function closeCrop() {
  draft.value = null
  cropDrag = null
}

function finishCropSelection(dataUrl: string, crop: AccountAvatarCrop | null) {
  form.avatar = dataUrl
  form.avatarCrop = crop
  avatarNotice('头像已选择，点击「保存资料」后生效', false)
  closeCrop()
}

function confirmCrop() {
  const current = draft.value
  if (!current) return
  if (current.isGif) {
    // GIF 保留原始 data URL 与裁剪框；圆角裁切只用于展示，动图不会丢帧。
    finishCropSelection(current.dataUrl, { ...current.crop })
    return
  }
  const image = new Image()
  image.onload = () => {
    if (draft.value !== current) return
    const crop = clampAccountAvatarCrop(current.crop)
    const sourceWidth = Math.max(1, crop.width * current.width)
    const sourceHeight = Math.max(1, crop.height * current.height)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 512
    const context = canvas.getContext('2d')
    if (!context) {
      avatarNotice('头像裁切失败，请重新选择', true)
      closeCrop()
      return
    }
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, crop.left * current.width, crop.top * current.height, sourceWidth, sourceHeight, 0, 0, 512, 512)
    finishCropSelection(canvas.toDataURL('image/png'), null)
  }
  image.onerror = () => {
    if (draft.value !== current) return
    avatarNotice('头像裁切失败，请重新选择', true)
    closeCrop()
  }
  image.src = current.dataUrl
}

function startCropDrag(event: PointerEvent) {
  const current = draft.value
  const stage = event.currentTarget as HTMLElement | null
  if (!current || !stage) return
  const rect = stage.getBoundingClientRect()
  if (!rect.width) return
  cropDrag = {
    startX: event.clientX,
    startY: event.clientY,
    left: current.crop.left,
    top: current.crop.top,
    stageSize: rect.width,
  }
  event.preventDefault()
}

function onPointerMove(event: PointerEvent) {
  const current = draft.value
  if (!cropDrag || !current) return
  const dx = event.clientX - cropDrag.startX
  const dy = event.clientY - cropDrag.startY
  const crop = current.crop
  crop.left = Math.min(Math.max(0, cropDrag.left - (dx / cropDrag.stageSize) * crop.width), 1 - crop.width)
  crop.top = Math.min(Math.max(0, cropDrag.top - (dy / cropDrag.stageSize) * crop.height), 1 - crop.height)
}

function onPointerUp() {
  cropDrag = null
}

function onZoomInput(event: Event) {
  const current = draft.value
  if (!current) return
  const zoom = Math.min(4, Math.max(1, Number((event.target as HTMLInputElement).value) || 1))
  const centerX = current.crop.left + current.crop.width / 2
  const centerY = current.crop.top + current.crop.height / 2
  const width = current.baseCrop.width / zoom
  const height = current.baseCrop.height / zoom
  current.zoom = zoom
  current.crop = clampAccountAvatarCrop({ left: centerX - width / 2, top: centerY - height / 2, width, height })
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
    // 后端已更新 sessionVersion 并下发新 cookie；强制刷新登录态以同步。
    await loadSession(true)
    if (user.value) {
      fillForm(user.value)
    } else {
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
  securityModal.value = kind
  requestNotice.value = { text: '', error: false }
  requestRestarting.value = false
  requestBusy.value = false
  // 先拉取最新申请，确保“进行中/已驳回”状态和按钮文案准确。
  await loadRequests()
  if (securityModal.value !== kind) return
  initRequestForm()
}

function openRequestFromList(item: AccountRequestItem) {
  void openRequestModal(item.type === 'account_delete' ? 'delete' : 'email')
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

// ===== 身份绑定（旧版邮箱验证入口；当前 Java 后端返回 403 并引导提交邮箱修改申请） =====
const identityEmail = ref('')
const identityCode = ref('')
const identityBusy = ref<'' | 'send' | 'verify'>('')
const identityNotice = reactive<PageNotice>({ text: '', error: false })
const identityGuide = ref(false)

async function sendIdentityCode() {
  if (identityBusy.value) return
  const value = identityEmail.value.trim()
  identityGuide.value = false
  if (!value) {
    identityNotice.text = '请先输入邮箱'
    identityNotice.error = true
    return
  }
  identityBusy.value = 'send'
  identityNotice.text = ''
  identityNotice.error = false
  try {
    const data = await apiRaw<{ target: string; expiresInMinutes: number }>('POST', '/api/account/identities/send-code', {
      type: 'email',
      value,
    })
    identityCode.value = ''
    identityNotice.text = `验证码已发送到 ${data.target}，${data.expiresInMinutes} 分钟内有效`
    identityNotice.error = false
  } catch (cause) {
    identityNotice.text = errorText(cause, '发送验证码失败')
    identityNotice.error = true
    if (cause instanceof ApiError && cause.status === 403) identityGuide.value = true
  } finally {
    identityBusy.value = ''
  }
}

async function verifyIdentityCode() {
  if (identityBusy.value) return
  const value = identityEmail.value.trim()
  const code = identityCode.value.trim()
  identityGuide.value = false
  if (!value) {
    identityNotice.text = '请先输入要绑定的邮箱'
    identityNotice.error = true
    return
  }
  if (!/^\d{6}$/.test(code)) {
    identityNotice.text = '请输入 6 位验证码'
    identityNotice.error = true
    return
  }
  identityBusy.value = 'verify'
  identityNotice.text = ''
  identityNotice.error = false
  try {
    await apiRaw<AccountUser>('POST', '/api/account/identities/verify', { type: 'email', value, code })
    identityEmail.value = ''
    identityCode.value = ''
    identityNotice.text = '邮箱绑定成功，现在可以用它登录'
    identityNotice.error = false
    await loadSession(true)
    if (user.value) fillForm(user.value)
  } catch (cause) {
    identityNotice.text = errorText(cause, '验证失败')
    identityNotice.error = true
    if (cause instanceof ApiError && cause.status === 403) identityGuide.value = true
  } finally {
    identityBusy.value = ''
  }
}

// ===== 生命周期与全局事件 =====
async function refreshAll() {
  if (refreshing.value) return
  refreshing.value = true
  pageError.value = ''
  try {
    await loadSession(true)
    if (user.value) {
      editing.value = false
      closeCrop()
      previewAvatar.value = false
      fillForm(user.value)
      await loadRequests()
    } else {
      editing.value = false
      closeCrop()
      previewAvatar.value = false
      requests.value = []
      requestsLoaded.value = false
      requestsError.value = ''
    }
  } finally {
    loading.value = false
    refreshing.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (draft.value) {
    closeCrop()
    return
  }
  if (securityModal.value) {
    closeSecurityModal()
    return
  }
  if (previewAvatar.value) previewAvatar.value = false
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  await refreshAll()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
})
</script>

<template>
  <!-- 未启用账号 / 登录失效 / 首次加载 -->
  <div v-if="!user" class="cuoti-account-page cuoti-profile-page" data-testid="account-view">
    <section class="cuoti-account-card" data-testid="account-unavailable">
      <h2>个人资料</h2>
      <div v-if="loading" class="cuoti-account-note">正在读取账号信息…</div>
      <template v-else>
        <div class="cuoti-account-note" :data-error="session.authRequired ? 'true' : 'false'">
          <template v-if="session.authRequired">{{ notice?.text || pageError || '登录已失效，请重新登录后查看个人资料。' }}</template>
          <template v-else>当前未启用账号登录。可以继续使用本地模式；启用账号后，这里会显示个人资料、账号安全与账号申请。</template>
        </div>
        <div class="account-actions-row">
          <button class="cuoti-btn cuoti-primary" type="button" :disabled="refreshing" data-testid="account-refresh" @click="refreshAll">{{ refreshing ? '刷新中…' : '刷新' }}</button>
          <a v-if="session.authRequired" class="cuoti-btn" href="/app/#/login" data-testid="account-login-link">重新登录</a>
        </div>
      </template>
    </section>
  </div>

  <div v-else class="cuoti-account-page cuoti-profile-page" data-testid="account-view">
    <!-- 个人资料头部 -->
    <section class="cuoti-profile-hero">
      <div class="cuoti-profile-avatar-wrap">
        <div class="cuoti-profile-avatar">
          <button
            v-if="!editing && form.avatar"
            class="cuoti-profile-avatar-preview-btn"
            type="button"
            aria-label="查看头像"
            title="查看头像"
            data-testid="avatar-preview"
            @click="previewAvatar = true"
          >
            <img class="cuoti-profile-avatar-img" :src="form.avatar" alt="头像" :style="accountAvatarCropCss(form.avatarCrop)">
          </button>
          <template v-else>
            <img v-if="form.avatar" class="cuoti-profile-avatar-img" :src="form.avatar" alt="头像" :style="accountAvatarCropCss(form.avatarCrop)">
            <span v-else class="cuoti-profile-avatar-img cuoti-avatar-fallback">{{ accountAvatarInitial(form.displayName || account.displayName) }}</span>
          </template>
        </div>
        <template v-if="editing">
          <div class="cuoti-profile-avatar-actions">
            <button class="cuoti-btn" type="button" data-testid="avatar-pick" @click="pickAvatar">更换头像</button>
            <button v-if="form.avatar" class="cuoti-btn cuoti-avatar-remove" type="button" data-testid="avatar-remove" @click="removeAvatar">移除</button>
            <input
              ref="avatarInput"
              class="account-avatar-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
              data-testid="avatar-file"
              @change="onAvatarFileChange"
            >
          </div>
          <small>支持 PNG / JPG / WebP / GIF，GIF 动图可保留动画，最大 4MB（GIF 最大 20MB）</small>
        </template>
      </div>
      <div class="cuoti-profile-hero-info">
        <span class="cuoti-profile-kicker">个人资料</span>
        <h2 data-testid="account-hero-name">{{ form.displayName || account.displayName || '未设置用户名' }}</h2>
        <div class="cuoti-account-identity">
          <span>账号 ID</span><strong data-testid="account-id">{{ account.accountId ?? '—' }}</strong>
          <span class="cuoti-account-role">{{ accountRoleText(account.role) }}</span>
          <span class="cuoti-account-status" :data-status="account.status || 'active'">{{ accountStatusText(account.status) }}</span>
        </div>
      </div>
      <div class="cuoti-profile-hero-actions">
        <template v-if="editing">
          <button class="cuoti-btn cuoti-profile-cancel-btn" type="button" :disabled="saving" data-testid="profile-cancel" @click="cancelEdit">取消</button>
          <button class="cuoti-btn cuoti-primary cuoti-profile-edit-btn" type="submit" form="account-profile-form" :disabled="saving" data-testid="profile-save">{{ saving ? '保存中…' : '保存资料' }}</button>
        </template>
        <template v-else>
          <button class="cuoti-btn" type="button" :disabled="refreshing" data-testid="account-refresh" @click="refreshAll">{{ refreshing ? '刷新中…' : '刷新' }}</button>
          <button class="cuoti-btn cuoti-primary cuoti-profile-edit-btn" type="button" data-testid="profile-edit" @click="startEdit">编辑资料</button>
        </template>
        <a class="cuoti-btn" href="/logout" data-testid="account-logout">退出登录</a>
      </div>
    </section>

    <div v-if="notice" class="cuoti-account-message account-page-notice" :data-error="notice.error ? 'true' : 'false'" role="status" data-testid="account-notice">{{ notice.text }}</div>

    <!-- 账号概览 -->
    <section class="cuoti-account-card" data-testid="account-overview">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">ACCOUNT</span><h2>账号概览</h2></div>
        <p>当前登录账号的角色、状态与注册时间；资料在别处变化时可点击“刷新”重新读取。</p>
      </div>
      <div class="cuoti-profile-facts">
        <div v-for="fact in overviewFacts" :key="fact.label" class="cuoti-profile-fact" :class="{ full: fact.full }" data-testid="overview-fact">
          <span>{{ fact.label }}</span>
          <strong v-if="fact.value">{{ fact.value }}</strong>
          <strong v-else class="cuoti-profile-empty">{{ fact.emptyText || '未填写' }}</strong>
        </div>
      </div>
    </section>

    <!-- 基本信息 -->
    <section class="cuoti-account-card cuoti-profile-info-card" data-testid="profile-card">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">PROFILE</span><h2>基本信息</h2></div>
      </div>
      <form v-if="editing" id="account-profile-form" data-testid="profile-form" novalidate @submit.prevent="saveProfile">
        <div class="cuoti-profile-form-grid">
          <label class="cuoti-account-field">
            <span>用户名</span>
            <input v-model="form.displayName" data-account-field="displayName" data-testid="profile-display-name" maxlength="40" placeholder="例如：张老师" required>
          </label>
          <label class="cuoti-account-field">
            <span>生日</span>
            <input v-model="form.birthday" data-account-field="birthday" data-testid="profile-birthday" type="date">
          </label>
          <label class="cuoti-account-field">
            <span>年龄 <small>自动根据生日计算</small></span>
            <input :value="ageText" placeholder="填写生日后自动计算" readonly>
          </label>
          <label class="cuoti-account-field">
            <span>学校</span>
            <input v-model="form.school" data-account-field="school" data-testid="profile-school" maxlength="80" placeholder="选填，例如：某某中学">
          </label>
          <label class="cuoti-account-field">
            <span>任教学科</span>
            <input v-model="form.subject" data-account-field="subject" data-testid="profile-subject" maxlength="60" placeholder="选填">
          </label>
          <label class="cuoti-account-field">
            <span>联系方式（电话 / QQ）</span>
            <input v-model="form.contact" data-account-field="contact" data-testid="profile-contact" maxlength="80" placeholder="选填，手机号或 QQ 号">
          </label>
          <label class="cuoti-account-field">
            <span>邮箱 <small>在账户安全中修改</small></span>
            <input :value="account.email || '未绑定'" readonly>
          </label>
          <label class="cuoti-account-field full">
            <span>个人简介</span>
            <textarea v-model="form.bio" data-account-field="bio" data-testid="profile-bio" rows="4" maxlength="400" placeholder="选填，例如：负责初三数学错题整理"></textarea>
          </label>
        </div>
      </form>
      <div v-else class="cuoti-profile-facts">
        <div v-for="fact in profileFacts" :key="fact.label" class="cuoti-profile-fact" :class="{ full: fact.full }" data-testid="profile-fact">
          <span>{{ fact.label }}</span>
          <strong v-if="fact.value">{{ fact.value }}</strong>
          <strong v-else class="cuoti-profile-empty">{{ fact.emptyText || '未填写' }}</strong>
        </div>
      </div>
    </section>

    <!-- 账户安全 -->
    <section class="cuoti-account-card cuoti-profile-security" data-testid="security-card">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">SECURITY</span><h2>账户安全</h2></div>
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

    <!-- 身份绑定：旧版邮箱验证入口。当前 Java 后端固定返回 403，提示需提交申请。 -->
    <section class="cuoti-account-card cuoti-account-identities" data-testid="identity-section">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">IDENTITY</span><h2>身份绑定</h2></div>
        <p>邮箱验证入口（旧版能力）。当前版本修改邮箱需提交账号变更申请并由管理员审核。</p>
      </div>
      <div class="cuoti-identity-block">
        <div class="cuoti-identity-head">
          <h3>邮箱</h3>
          <span class="cuoti-account-role">{{ account.email ? (account.emailVerifiedAt ? '已验证' : '未验证') : '未绑定' }}</span>
        </div>
        <div class="cuoti-identity-value" :class="{ 'is-empty': !account.email }">{{ account.email || '尚未绑定邮箱' }}</div>
        <div v-if="!emailConfigured" class="cuoti-account-note" data-error="true">服务器尚未配置邮件发送服务，暂时无法发送验证码。</div>
        <div class="cuoti-identity-row">
          <input
            v-model="identityEmail"
            type="email"
            maxlength="254"
            placeholder="输入新的邮箱"
            aria-label="新邮箱"
            data-testid="identity-email"
            :disabled="identityBusy !== ''"
          >
          <button class="cuoti-btn" type="button" :disabled="identityBusy !== ''" data-testid="identity-send" @click="sendIdentityCode">{{ identityBusy === 'send' ? '发送中…' : '发送验证码' }}</button>
        </div>
        <div class="cuoti-identity-row">
          <input
            v-model="identityCode"
            inputmode="numeric"
            maxlength="6"
            placeholder="6 位验证码"
            aria-label="邮箱验证码"
            data-testid="identity-code"
            :disabled="identityBusy !== ''"
          >
          <button class="cuoti-btn cuoti-primary" type="button" :disabled="identityBusy !== ''" data-testid="identity-verify" @click="verifyIdentityCode">{{ identityBusy === 'verify' ? '验证中…' : '确认绑定' }}</button>
        </div>
        <div class="cuoti-account-message" :data-error="identityNotice.error ? 'true' : 'false'" data-testid="identity-message">{{ identityNotice.text }}</div>
        <div v-if="identityGuide && !isSuperAdmin" class="account-identity-guide">
          <button class="cuoti-btn cuoti-primary" type="button" data-testid="identity-guide-request" @click="openRequestModal('email')">提交账号变更申请（修改邮箱）</button>
        </div>
      </div>
    </section>

    <!-- 我的账号申请 -->
    <section class="cuoti-account-card" data-testid="requests-card">
      <div class="cuoti-profile-section-head">
        <div><span class="cuoti-profile-kicker">REQUESTS</span><h2>账号申请</h2></div>
        <button class="cuoti-btn" type="button" :disabled="requestsLoading" data-testid="requests-refresh" @click="loadRequests">{{ requestsLoading ? '读取中…' : '刷新申请列表' }}</button>
      </div>
      <p class="cuoti-account-note">邮箱修改与账号注销需要提交申请并由管理员审核。待审核的申请可以修改或撤回；审核结果与处理说明会显示在这里。</p>
      <div v-if="requestsError" class="cuoti-account-note account-requests-error" data-error="true">
        <span data-testid="requests-error">{{ requestsError }}</span>
        <button class="cuoti-btn account-inline-btn" type="button" :disabled="requestsLoading" @click="loadRequests">重试</button>
      </div>
      <div v-if="!requestsLoaded && requestsLoading" class="cuoti-account-note">正在读取申请信息…</div>
      <div v-else-if="!requests.length" class="cuoti-account-note" data-testid="requests-empty">还没有提交过账号申请。可以在上方“账户安全”中申请修改邮箱或注销账号。</div>
      <div v-else class="cuoti-account-requests" data-testid="request-list">
        <div v-for="item in requests" :key="item.id" class="cuoti-account-request" :data-status="item.status" :data-request-type="item.type" data-testid="request-item">
          <div class="cuoti-account-request-info">
            <strong>
              {{ accountRequestTypeText(item.type) }}
              <span class="cuoti-request-status" :data-status="item.status">{{ accountRequestStatusText(item.status) }}</span>
            </strong>
            <small v-if="item.type === 'email_change' && item.newEmail">新邮箱：{{ item.newEmail }}</small>
            <small>
              提交于 {{ accountDateText(item.createdAt) || '未知时间' }}
              <template v-if="item.updatedAt && item.updatedAt !== item.createdAt"> · 更新于 {{ accountDateText(item.updatedAt) }}</template>
              <template v-if="item.reviewedAt"> · 处理于 {{ accountDateText(item.reviewedAt) }}</template>
              <template v-if="item.withdrawnAt"> · 撤回于 {{ accountDateText(item.withdrawnAt) }}</template>
            </small>
            <small>申请原因：{{ item.reason || '（未填写）' }}</small>
            <small v-if="item.reviewNote" data-testid="request-review-note">处理说明 / 未通过理由：{{ item.reviewNote }}</small>
          </div>
          <div class="cuoti-account-request-actions">
            <button
              v-if="item.status === 'pending' || item.status === 'rejected'"
              class="cuoti-btn"
              type="button"
              :disabled="isSuperAdmin || requestsLoading"
              data-testid="request-open"
              @click="openRequestFromList(item)"
            >{{ item.status === 'pending' ? '查看 / 修改' : '查看申请' }}</button>
            <button
              v-if="item.status === 'pending'"
              class="cuoti-btn cuoti-danger"
              type="button"
              :disabled="withdrawBusyId === item.id"
              data-testid="request-withdraw-list"
              @click="withdrawRequest(item.id)"
            >{{ withdrawBusyId === item.id ? '撤回中…' : '撤回' }}</button>
          </div>
        </div>
      </div>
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

    <!-- 头像裁切弹窗 -->
    <div v-if="draft" class="cuoti-backdrop" @click.self="closeCrop">
      <section class="cuoti-modal cuoti-avatar-crop-modal" role="dialog" aria-modal="true" aria-labelledby="cuoti-avatar-crop-title" data-testid="avatar-crop-modal">
        <div class="cuoti-modal-viewer-head">
          <div><div class="cuoti-modal-kicker">个人资料</div><h2 id="cuoti-avatar-crop-title">裁切头像</h2></div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="closeCrop">×</button>
        </div>
        <p class="cuoti-avatar-crop-lead">拖动图片调整位置，使用滑块缩放。GIF 动图会保留动画，裁切范围会按圆形头像显示。</p>
        <div class="cuoti-avatar-crop-body">
          <div class="cuoti-avatar-crop-stage" data-testid="avatar-crop-stage" @pointerdown="startCropDrag">
            <img :src="draft?.dataUrl" alt="头像裁切预览" draggable="false" :style="accountAvatarCropCss(draft?.crop)">
            <span class="cuoti-avatar-crop-mask" aria-hidden="true"></span>
          </div>
          <div class="cuoti-avatar-crop-side">
            <div class="cuoti-avatar-crop-preview">
              <div class="cuoti-avatar-crop-preview-circle">
                <img :src="draft?.dataUrl" alt="头像预览" draggable="false" :style="accountAvatarCropCss(draft?.crop)">
              </div>
              <small>头像预览</small>
            </div>
            <label class="cuoti-avatar-crop-zoom">
              <span>缩放</span>
              <input type="range" min="1" max="4" step="0.01" :value="draft?.zoom" aria-label="缩放" data-testid="avatar-crop-zoom" @input="onZoomInput">
            </label>
          </div>
        </div>
        <div class="cuoti-avatar-crop-footer">
          <button class="cuoti-btn" type="button" @click="closeCrop">取消</button>
          <button class="cuoti-btn cuoti-primary" type="button" data-testid="avatar-crop-confirm" @click="confirmCrop">使用这张头像</button>
        </div>
      </section>
    </div>

    <!-- 头像大图预览 -->
    <div v-if="previewAvatar && form.avatar" class="cuoti-lightbox cuoti-avatar-lightbox" data-testid="avatar-lightbox">
      <button class="cuoti-avatar-lightbox-backdrop" type="button" aria-label="关闭头像预览" @click="previewAvatar = false"></button>
      <button class="cuoti-lightbox-close" type="button" aria-label="关闭头像预览" @click="previewAvatar = false">×</button>
      <div class="cuoti-avatar-lightbox-inner">
        <div class="cuoti-avatar-preview-large">
          <img :src="form.avatar" alt="头像" draggable="false" :style="accountAvatarCropCss(form.avatarCrop)">
        </div>
        <div class="cuoti-avatar-preview-name">{{ account.displayName || '' }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.account-actions-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.account-page-notice { display: block; margin: -6px 2px 0; }
.account-avatar-file { display: none; }
.account-identity-guide { margin-top: 12px; }
.account-requests-error { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.account-inline-btn { min-height: 28px; padding: 0 10px; font-size: 11px; }
</style>
