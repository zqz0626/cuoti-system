<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { apiRaw } from '../../api/client'
import { loadSession } from '../../lib/session'

const route = useRoute()
const router = useRouter()

const tab = ref<'password' | 'code'>('password')
const username = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)

const identifier = ref('')
const code = ref('')
const codeError = ref('')
const codeHint = ref('')
const sending = ref(false)
const verifying = ref(false)

onMounted(() => {
  document.title = '登录 · 错题系统'
})

function switchTab(next: 'password' | 'code') {
  tab.value = next
  codeError.value = ''
  if (next === 'code' && !identifier.value && username.value.trim()) identifier.value = username.value.trim()
}

async function enterSystem() {
  await loadSession(true)
  const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect : '/overview'
  await router.replace(redirect)
}

async function submitPassword() {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    await apiRaw('POST', '/api/login', { username: username.value.trim(), password: password.value })
    await enterSystem()
  } catch (cause) {
    error.value = (cause as Error).message || '登录失败'
    busy.value = false
  }
}

async function sendLoginCode() {
  if (sending.value) return
  codeError.value = ''
  codeHint.value = ''
  const target = identifier.value.trim()
  if (!target) { codeError.value = '请输入已验证的邮箱'; return }
  sending.value = true
  try {
    const data = await apiRaw<{ message?: string }>('POST', '/api/auth/login-code/send', { identifier: target })
    codeHint.value = data?.message || '如果该已验证邮箱已绑定账号，登录验证码已发送'
  } catch (cause) {
    codeError.value = (cause as Error).message || '发送失败'
  } finally {
    sending.value = false
  }
}

async function verifyLoginCode() {
  if (verifying.value) return
  codeError.value = ''
  const target = identifier.value.trim()
  const value = code.value.trim()
  if (!/^\d{6}$/.test(value)) { codeError.value = '请输入 6 位验证码'; return }
  verifying.value = true
  try {
    await apiRaw('POST', '/api/auth/login-code/verify', { identifier: target, code: value })
    await enterSystem()
  } catch (cause) {
    codeError.value = (cause as Error).message || '登录失败'
    verifying.value = false
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-card">
      <div class="auth-mark">错</div>
      <div class="auth-eyebrow">LOCAL MISTAKE SYSTEM</div>
      <h1>错题系统</h1>
      <div class="auth-tabs" role="tablist" aria-label="登录方式">
        <button
          type="button"
          class="auth-tab"
          :class="{ active: tab === 'password' }"
          role="tab"
          :aria-selected="tab === 'password' ? 'true' : 'false'"
          @click="switchTab('password')"
        >密码登录</button>
        <button
          type="button"
          class="auth-tab"
          :class="{ active: tab === 'code' }"
          role="tab"
          :aria-selected="tab === 'code' ? 'true' : 'false'"
          @click="switchTab('code')"
        >验证码登录</button>
      </div>

      <form v-if="tab === 'password'" @submit.prevent="submitPassword">
        <p>请输入账号 ID，或已验证的邮箱，以及密码。账号 ID 由系统分配，从 1 开始。</p>
        <label for="login-username">账号 ID / 已验证邮箱</label>
        <input
          id="login-username"
          v-model="username"
          name="username"
          type="text"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          placeholder="例如：1 或 name@example.com"
          required
        >
        <label for="login-password" style="margin-top: 14px">密码</label>
        <input
          id="login-password"
          v-model="password"
          name="password"
          type="password"
          autocomplete="current-password"
          required
        >
        <button type="submit" :disabled="busy">{{ busy ? '登录中…' : '进入系统' }}</button>
        <div class="auth-error" role="alert">{{ error }}</div>
      </form>

      <form v-else @submit.prevent="verifyLoginCode">
        <p>向已验证的邮箱发送 6 位一次性登录验证码，不需要密码。</p>
        <label for="login-code-identifier">已验证的邮箱</label>
        <input
          id="login-code-identifier"
          v-model="identifier"
          name="identifier"
          type="email"
          autocomplete="email"
          autocapitalize="none"
          spellcheck="false"
          required
        >
        <button type="button" class="auth-secondary" :disabled="sending" @click="sendLoginCode">
          {{ sending ? '发送中…' : '发送登录验证码' }}
        </button>
        <div v-if="codeHint" class="auth-hint">{{ codeHint }}</div>
        <label for="login-code" style="margin-top: 14px; display: block">6 位验证码</label>
        <input
          id="login-code"
          v-model="code"
          name="code"
          type="text"
          inputmode="numeric"
          maxlength="6"
          autocomplete="one-time-code"
          required
        >
        <button type="submit" :disabled="verifying">{{ verifying ? '登录中…' : '验证码登录' }}</button>
        <div class="auth-error" role="alert">{{ codeError }}</div>
      </form>

      <div class="auth-foot">
        只允许授权用户访问。登录状态会在当前浏览器保留 7 天。<br>
        <RouterLink to="/reset-password">忘记密码？</RouterLink> · 还没有账号？<RouterLink to="/register">注册账户</RouterLink>
      </div>
    </div>
  </div>
</template>
