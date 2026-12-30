<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { apiGet, apiRaw } from '../../api/client'

interface AuthConfig {
  authRequired?: boolean
  emailConfigured?: boolean
}

const config = ref<AuthConfig | null>(null)
const note = ref('正在读取账号设置…')
const enabled = ref(true)
const form = reactive({ identifier: '', code: '', newPassword: '', confirmPassword: '' })
const error = ref('')
const sending = ref(false)
const submitting = ref(false)
const done = ref(false)

onMounted(async () => {
  document.title = '找回密码 · 错题系统'
  try {
    const data = await apiGet<AuthConfig>('/api/auth/config')
    config.value = data
    if (!data?.authRequired) {
      enabled.value = false
      note.value = '当前没有启用账号登录，不需要找回密码。'
      return
    }
    if (!data?.emailConfigured) {
      enabled.value = false
      note.value = '管理员尚未配置邮件发送服务，暂时不能找回密码，请联系管理员。'
      return
    }
    note.value = '通过已验证邮箱找回密码。'
  } catch {
    note.value = '正在读取账号设置…'
  }
})

async function sendCode() {
  if (sending.value || !enabled.value) return
  error.value = ''
  const identifier = form.identifier.trim()
  if (!identifier) { error.value = '请填写已验证的邮箱'; return }
  sending.value = true
  try {
    const data = await apiRaw<{ message?: string }>('POST', '/api/auth/password/send', { identifier })
    note.value = data?.message || '如果该已验证邮箱已绑定账号，验证码已发送。'
  } catch (cause) {
    error.value = (cause as Error).message || '发送失败'
  } finally {
    sending.value = false
  }
}

async function submit() {
  if (submitting.value || !enabled.value) return
  error.value = ''
  const identifier = form.identifier.trim()
  if (!/^\d{6}$/.test(form.code.trim())) { error.value = '请输入 6 位验证码'; return }
  if (form.newPassword.length < 8) { error.value = '新密码至少需要 8 个字符'; return }
  if (form.newPassword !== form.confirmPassword) { error.value = '两次输入的新密码不一致'; return }
  submitting.value = true
  try {
    await apiRaw('POST', '/api/auth/password/reset', {
      identifier,
      code: form.code.trim(),
      newPassword: form.newPassword,
    })
    done.value = true
  } catch (cause) {
    error.value = (cause as Error).message || '重置失败'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="auth-page">
    <form v-if="!done" class="auth-card" @submit.prevent="submit">
      <div class="auth-mark">错</div>
      <div class="auth-eyebrow">PASSWORD RECOVERY</div>
      <h1>找回密码</h1>
      <p>请输入已验证的邮箱，我们会发送 6 位验证码。</p>
      <div class="auth-note">{{ note }}</div>
      <div class="auth-field">
        <label for="reset-identifier">已验证的邮箱</label>
        <input id="reset-identifier" v-model="form.identifier" type="email" autocomplete="email" spellcheck="false" :disabled="!enabled" required>
      </div>
      <button type="button" class="auth-secondary" :disabled="sending || !enabled" @click="sendCode">{{ sending ? '发送中…' : '发送验证码' }}</button>
      <div style="margin-top: 16px">
        <div class="auth-field">
          <label for="reset-code">6 位验证码</label>
          <input id="reset-code" v-model="form.code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" :disabled="!enabled" required>
        </div>
        <div class="auth-field">
          <label for="reset-newPassword">新密码（至少 8 位）</label>
          <input id="reset-newPassword" v-model="form.newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" :disabled="!enabled" required>
        </div>
        <div class="auth-field">
          <label for="reset-confirmPassword">确认新密码</label>
          <input id="reset-confirmPassword" v-model="form.confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" :disabled="!enabled" required>
        </div>
        <button type="submit" :disabled="submitting || !enabled">{{ submitting ? '重置中…' : '重置密码' }}</button>
      </div>
      <div class="auth-error" role="alert">{{ error }}</div>
      <div class="auth-foot"><RouterLink to="/login">返回登录</RouterLink></div>
    </form>

    <section v-else class="auth-card auth-success">
      <div class="auth-mark">错</div>
      <div class="auth-eyebrow">PASSWORD RESET</div>
      <strong>密码已重置</strong>
      <p>请使用新密码登录，其他已登录的浏览器会失效。</p>
      <RouterLink class="auth-button-link" to="/login">返回登录</RouterLink>
    </section>
  </div>
</template>
