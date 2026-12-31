<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { acceptConfirm, cancelConfirm, confirmState } from '../lib/confirm'

const okButton = ref<HTMLButtonElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)

watch(() => confirmState.open, async open => {
  if (!open) return
  await nextTick()
  const target = confirmState.danger ? (cancelButton.value || okButton.value) : (okButton.value || cancelButton.value)
  target?.focus({ preventScroll: true })
})

function onKeydown(event: KeyboardEvent): void {
  if (!confirmState.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelConfirm()
    return
  }
  if (event.key === 'Enter') {
    const tag = (event.target as HTMLElement | null)?.tagName
    if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT') return
    event.preventDefault()
    void acceptConfirm()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="confirmState.open"
      class="cuoti-backdrop cuoti-confirm-backdrop"
      data-confirm-backdrop
      @click.self="cancelConfirm"
    >
      <div
        class="cuoti-modal cuoti-confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cuoti-confirm-title"
        aria-describedby="cuoti-confirm-message"
      >
        <div class="cuoti-student-create-head">
          <div>
            <div class="cuoti-modal-kicker">{{ confirmState.kicker }}</div>
            <div id="cuoti-confirm-title" class="cuoti-modal-title">{{ confirmState.title }}</div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" :disabled="confirmState.busy" @click="cancelConfirm">×</button>
        </div>
        <p id="cuoti-confirm-message" class="cuoti-confirm-message">{{ confirmState.message }}</p>
        <div v-if="confirmState.links.length" class="cuoti-confirm-links">
          <span>常用模型官网（可去官网获取 API Key）</span>
          <div class="cuoti-provider-link-list">
            <a
              v-for="link in confirmState.links"
              :key="link.url"
              class="cuoti-provider-link"
              :href="link.url"
              target="_blank"
              rel="noopener noreferrer"
            >{{ link.name }}</a>
          </div>
        </div>
        <div v-if="confirmState.error" class="cuoti-error cuoti-confirm-error" role="alert">{{ confirmState.error }}</div>
        <div class="cuoti-confirm-actions">
          <button ref="cancelButton" class="cuoti-btn" type="button" :disabled="confirmState.busy" @click="cancelConfirm">
            {{ confirmState.cancelLabel }}
          </button>
          <button
            ref="okButton"
            class="cuoti-btn"
            :class="confirmState.danger ? 'cuoti-ai-danger-solid' : 'cuoti-primary'"
            type="button"
            :disabled="confirmState.busy"
            @click="acceptConfirm"
          >{{ confirmState.busy ? '处理中…' : confirmState.confirmLabel }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
