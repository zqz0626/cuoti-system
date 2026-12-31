<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { apiSend } from '../api/client'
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
  accountRoleText,
  accountStatusText,
  asAccountUser,
  clampAccountAvatarCrop,
} from '../lib/account'
import type { AccountAvatarCrop, AccountForm, AccountUser } from '../lib/account'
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

// ===== 账号与概览 =====
const user = computed<AccountUser | null>(() => asAccountUser(session.user))
/** 模板中非空使用；真正的空账号判断走 user。 */
const account = computed<AccountUser>(() => user.value ?? {})
const loading = ref(!session.loaded)
const notice = ref<PageNotice | null>(null)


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

// ===== 生命周期与全局事件 =====
async function loadAccount() {
  if (!session.loaded) {
    loading.value = true
    await loadSession(true)
  }
  if (user.value) fillForm(user.value)
  loading.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (draft.value) {
    closeCrop()
    return
  }
  if (previewAvatar.value) previewAvatar.value = false
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  await loadAccount()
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
          <template v-if="session.authRequired">{{ notice?.text || '登录已失效，请重新登录后查看个人资料。' }}</template>
          <template v-else>当前未启用账号登录，可以继续使用本地模式；启用账号后，这里会显示个人资料。</template>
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
          <button class="cuoti-btn cuoti-primary cuoti-profile-edit-btn" type="button" data-testid="profile-edit" @click="startEdit">编辑资料</button>
        </template>
      </div>
    </section>

    <div v-if="notice" class="cuoti-account-message account-page-notice" :data-error="notice.error ? 'true' : 'false'" role="status" data-testid="account-notice">{{ notice.text }}</div>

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
            <span>邮箱 <small>在「设置 → 账号设置」中修改</small></span>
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
.account-page-notice { display: block; margin: -6px 2px 0; }
.account-avatar-file { display: none; }
</style>
