<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { apiGet, apiRaw } from '../../api/client'
import { loadSession } from '../../lib/session'

interface AuthConfig {
  registrationEnabled?: boolean
  registrationMode?: string
  emailConfigured?: boolean
}

interface RegisterResult {
  accountId?: number | string
  pending?: boolean
  message?: string
}

const config = ref<AuthConfig | null>(null)
const note = ref('正在读取注册设置…')
const registrationEnabled = ref(true)
const form = reactive({ displayName: '', email: '', emailCode: '', password: '', confirmPassword: '', contact: '' })
const error = ref('')
const busy = ref(false)
const cooldown = ref(0)
const emailCodeHint = ref('')
const success = ref<{ title: string; message: string } | null>(null)
let cooldownTimer: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
  document.title = '注册账户 · 错题系统'
  try {
    const data = await apiGet<AuthConfig>('/api/auth/config')
    config.value = data
    if (!data?.registrationEnabled) {
      registrationEnabled.value = false
      note.value = data?.registrationMode === 'disabled'
        ? '当前未开放注册，请联系超级管理员。'
        : (!data?.emailConfigured ? '超级管理员尚未配置邮件发送服务，暂时无法注册。' : '当前无法注册，请联系超级管理员。')
      return
    }
    note.value = data.registrationMode === 'open'
      ? '注册时需要验证邮箱，注册后可直接登录使用。'
      : '注册时需要验证邮箱，提交后需要超级管理员批准才能登录。'
  } catch {
    note.value = '正在读取注册设置…'
  }
})

onBeforeUnmount(() => {
  if (cooldownTimer) clearInterval(cooldownTimer)
})

function startCooldown(seconds: number) {
  if (cooldownTimer) clearInterval(cooldownTimer)
  cooldown.value = seconds
  cooldownTimer = setInterval(() => {
    cooldown.value -= 1
    if (cooldown.value <= 0) {
      cooldown.value = 0
      if (cooldownTimer) clearInterval(cooldownTimer)
    }
  }, 1000)
}

function emailButtonText(): string {
  if (cooldown.value > 0) return `${cooldown.value} 秒后重发`
  return '发送验证码'
}

async function sendEmailCode() {
  error.value = ''
  if (!registrationEnabled.value || cooldown.value > 0) return
  const email = form.email.trim()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    error.value = '请填写正确的邮箱'
    return
  }
  try {
    const data = await apiRaw<{ message?: string }>('POST', '/api/register/email/send', { email })
    emailCodeHint.value = data?.message || '如果该邮箱可以注册，验证码已发送'
    startCooldown(60)
  } catch (cause) {
    error.value = (cause as Error).message || '发送失败'
    cooldown.value = 0
    if (cooldownTimer) clearInterval(cooldownTimer)
  }
}

async function submit() {
  if (busy.value || !registrationEnabled.value) return
  error.value = ''
  const emailCode = form.emailCode.trim()
  if (!emailCode || !/^\d{6}$/.test(emailCode)) { error.value = '请填写 6 位邮箱验证码'; return }
  if (form.password !== form.confirmPassword) { error.value = '两次输入的密码不一致'; return }
  if (form.password.length < 8) { error.value = '密码至少需要 8 个字符'; return }
  busy.value = true
  try {
    const data = await apiRaw<RegisterResult>('POST', '/api/register', {
      displayName: form.displayName,
      email: form.email.trim(),
      emailCode,
      password: form.password,
      contact: form.contact,
    })
    const assignedId = data?.accountId ? `你的账号 ID 是 ${data.accountId}，登录时请使用这个 ID。` : ''
    success.value = {
      title: data?.pending ? '注册申请已提交' : '注册成功',
      message: `${assignedId}${data?.message || (data?.pending ? '等待超级管理员批准后即可登录。' : '现在可以登录使用。')}`,
    }
    await loadSession(true)
  } catch (cause) {
    error.value = (cause as Error).message || '注册失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="auth-page">
    <form v-if="!success" class="auth-card auth-card--wide" @submit.prevent="submit">
      <div class="auth-mark">错</div>
      <div class="auth-eyebrow">ACCOUNT REGISTRATION</div>
      <h1>注册账户</h1>
      <p>填写邮箱、邮箱验证码和密码即可注册，系统会自动分配账号 ID（从 1 开始）；账号 ID 用于登录，邮箱用于验证和找回密码。</p>
      <div class="auth-note">{{ note }}</div>
      <div class="auth-field">
        <label for="reg-displayName">显示名 / 姓名</label>
        <input id="reg-displayName" v-model="form.displayName" type="text" autocomplete="name" maxlength="40" :disabled="!registrationEnabled" required>
      </div>
      <div class="auth-field">
        <label for="reg-email">邮箱（必填，用于验证和找回密码）</label>
        <input id="reg-email" v-model="form.email" type="email" autocomplete="email" maxlength="254" :disabled="!registrationEnabled" required>
      </div>
      <div class="auth-code-row">
        <input
          id="reg-emailCode"
          v-model="form.emailCode"
          type="text"
          inputmode="numeric"
          maxlength="6"
          autocomplete="one-time-code"
          placeholder="6 位邮箱验证码"
          aria-label="邮箱验证码"
          :disabled="!registrationEnabled"
          required
        >
        <button type="button" :disabled="!registrationEnabled || cooldown > 0" @click="sendEmailCode">{{ emailButtonText() }}</button>
      </div>
      <div v-if="emailCodeHint" class="auth-hint auth-code-hint">{{ emailCodeHint }}</div>
      <div class="auth-row">
        <div class="auth-field">
          <label for="reg-password">密码（至少 8 位）</label>
          <input id="reg-password" v-model="form.password" type="password" autocomplete="new-password" minlength="8" maxlength="128" :disabled="!registrationEnabled" required>
        </div>
        <div class="auth-field">
          <label for="reg-confirmPassword">确认密码</label>
          <input id="reg-confirmPassword" v-model="form.confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" :disabled="!registrationEnabled" required>
        </div>
      </div>
      <div class="auth-field">
        <label for="reg-contact">其他联系方式（选填，电话或 QQ）</label>
        <input id="reg-contact" v-model="form.contact" type="text" maxlength="80" placeholder="选填，手机号或 QQ 号" :disabled="!registrationEnabled">
      </div>
      <button type="submit" :disabled="busy || !registrationEnabled">{{ busy ? '提交中…' : '提交注册' }}</button>
      <div class="auth-error" role="alert">{{ error }}</div>
      <div class="auth-foot">已有账号？<RouterLink to="/login">返回登录</RouterLink></div>
    </form>

    <section v-else class="auth-card auth-card--wide auth-success">
      <div class="auth-mark">错</div>
      <div class="auth-eyebrow">REGISTRATION SUBMITTED</div>
      <strong>{{ success.title }}</strong>
      <p>{{ success.message }}</p>
      <RouterLink class="auth-button-link" to="/login">返回登录</RouterLink>
    </section>
  </div>
</template>
