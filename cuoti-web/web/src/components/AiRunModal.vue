<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  acceptAiRun,
  aiRunConfigReady,
  aiRunConfigs,
  aiRunPromptPreview,
  aiRunScenario,
  aiRunScenarioLabel,
  aiRunStandards,
  aiRunState,
  aiRunTemplates,
  aiRunUnavailableText,
  cancelAiRun,
  loadAiRunSettings,
} from '../lib/ai-run'

const okButton = ref<HTMLButtonElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)

const ready = computed(() => aiRunConfigReady())
const configs = computed(() => aiRunConfigs())
const templates = computed(() => aiRunTemplates())
const standards = computed(() => aiRunStandards())
const scenario = computed(() => aiRunScenario())
const unavailable = computed(() => aiRunUnavailableText())
const preview = computed(() => aiRunPromptPreview())
const canFallback = computed(() => Boolean(aiRunState.request?.fallbackLabel))
const confirmLabel = computed(() => {
  if (ready.value) return aiRunState.request?.confirmLabel || '开始分析'
  return aiRunState.request?.fallbackLabel || '开始分析'
})

watch(() => aiRunState.open, async open => {
  if (!open) return
  await nextTick()
  const target = ready.value ? (okButton.value || cancelButton.value) : (cancelButton.value || okButton.value)
  target?.focus({ preventScroll: true })
})

function onKeydown(event: KeyboardEvent): void {
  if (!aiRunState.open) return
  if (event.key === 'Escape') {
    // 阻止 Esc 穿透到下层弹窗（如题卡详情、同类型题分析面板）。
    event.preventDefault()
    event.stopImmediatePropagation()
    cancelAiRun()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown, true))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="aiRunState.open"
      class="cuoti-backdrop ai-run-backdrop"
      data-testid="ai-run-backdrop"
      @click.self="cancelAiRun"
    >
      <div
        class="cuoti-modal ai-run-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-run-title"
        data-testid="ai-run-modal"
      >
        <div class="cuoti-student-create-head">
          <div>
            <div class="cuoti-modal-kicker">AI 确认</div>
            <div id="ai-run-title" class="cuoti-modal-title">{{ aiRunState.request?.title || aiRunScenarioLabel }}</div>
          </div>
          <button class="cuoti-close" type="button" aria-label="关闭" @click="cancelAiRun">×</button>
        </div>

        <div class="ai-run-body">
          <p v-if="aiRunState.request?.description" class="ai-run-desc">{{ aiRunState.request.description }}</p>
          <div v-if="scenario" class="ai-run-scenario">
            <span>分析场景</span>
            <strong>{{ scenario.label }}</strong>
            <small v-if="scenario.description">{{ scenario.description }}</small>
          </div>

          <div v-if="aiRunState.loading" class="ai-run-loading" role="status">正在读取 AI 设置…</div>
          <div v-else-if="aiRunState.error" class="ai-run-error" role="alert">
            <span>读取 AI 设置失败：{{ aiRunState.error }}</span>
            <button class="cuoti-btn v2-btn-sm" type="button" @click="loadAiRunSettings">重试</button>
          </div>
          <template v-else-if="aiRunState.settings">
            <div v-if="unavailable" class="ai-run-warning">
              <span>{{ unavailable }}</span>
              <RouterLink to="/settings?tab=ai" @click="cancelAiRun">去 AI 设置</RouterLink>
            </div>

            <div class="ai-run-grid">
              <label class="ai-run-field">
                <span>模型配置</span>
                <select v-model="aiRunState.configId" data-testid="ai-run-config">
                  <option v-if="!configs.length" value="">（无配置）</option>
                  <option v-for="config in configs" :key="config.id" :value="config.id">
                    {{ config.name || config.model }} · {{ config.model }}{{ config.id === aiRunState.settings.activeConfigId ? '（当前）' : '' }}
                  </option>
                </select>
              </label>
              <label class="ai-run-field">
                <span>提示词大纲</span>
                <select v-model="aiRunState.templateId" :disabled="!templates.length" data-testid="ai-run-template">
                  <option v-if="!templates.length" value="">默认提示词</option>
                  <option v-for="template in templates" :key="template.id" :value="template.id">{{ template.name }}</option>
                </select>
              </label>
              <label class="ai-run-field">
                <span>分析标准</span>
                <select v-model="aiRunState.standardId" :disabled="!standards.length" data-testid="ai-run-standard">
                  <option v-if="!standards.length" value="">场景默认标准</option>
                  <option v-for="standard in standards" :key="standard.id" :value="standard.id">{{ standard.name }}</option>
                </select>
              </label>
            </div>

            <details v-if="preview" class="ai-run-preview" :open="aiRunState.previewOpen" @toggle="aiRunState.previewOpen = ($event.target as HTMLDetailsElement).open">
              <summary>查看最终提示词预览</summary>
              <pre>{{ preview }}</pre>
            </details>

            <p class="ai-run-note">
              模型、提示词大纲与分析标准可在
              <RouterLink to="/settings?tab=ai" @click="cancelAiRun">设置 → AI 设置</RouterLink>
              中管理；这里选择的配置只对本次生成生效。
            </p>
          </template>
        </div>

        <div class="ai-run-actions">
          <button ref="cancelButton" class="cuoti-btn" type="button" @click="cancelAiRun">取消</button>
          <button
            ref="okButton"
            class="cuoti-btn cuoti-primary"
            type="button"
            data-testid="ai-run-confirm"
            :disabled="aiRunState.loading || !aiRunState.settings || (!ready && !canFallback)"
            @click="acceptAiRun"
          >{{ confirmLabel }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ai-run-modal { width: min(620px, calc(100vw - 32px)); }
.ai-run-body { max-height: min(62vh, 560px); overflow: auto; padding: 2px 2px 6px; }
.ai-run-desc { margin: 0 0 12px; color: var(--cuoti-muted); font-size: 13px; line-height: 1.6; }
.ai-run-scenario {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 14px;
  padding: 10px 12px;
  border: 1px solid var(--cuoti-border);
  border-radius: 10px;
  background: var(--cuoti-surface);
  font-size: 12px;
}
.ai-run-scenario span { color: var(--cuoti-muted); }
.ai-run-scenario small { flex-basis: 100%; color: var(--cuoti-muted); line-height: 1.5; }
.ai-run-loading { padding: 22px 0; color: var(--cuoti-muted); font-size: 13px; text-align: center; }
.ai-run-error { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px; border-radius: 10px; background: color-mix(in srgb, #c0392b 10%, transparent); color: #c0392b; font-size: 13px; }
.ai-run-warning {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, #d98b00 12%, transparent);
  color: var(--cuoti-text);
  font-size: 12px;
  line-height: 1.6;
}
.ai-run-warning a { color: var(--cuoti-accent); font-weight: 600; }
.ai-run-grid { display: grid; gap: 12px; grid-template-columns: 1fr; }
.ai-run-field { display: grid; gap: 6px; font-size: 12px; color: var(--cuoti-muted); }
.ai-run-field select { width: 100%; padding: 9px 10px; border: 1px solid var(--cuoti-border); border-radius: 9px; background: var(--cuoti-surface); color: var(--cuoti-text); font: inherit; font-size: 13px; }
.ai-run-preview { margin-top: 12px; border: 1px solid var(--cuoti-border); border-radius: 10px; padding: 8px 12px; font-size: 12px; }
.ai-run-preview summary { cursor: pointer; color: var(--cuoti-muted); }
.ai-run-preview pre { max-height: 220px; overflow: auto; margin: 8px 0 2px; padding: 10px; border-radius: 8px; background: var(--cuoti-bg); white-space: pre-wrap; word-break: break-word; font-size: 12px; line-height: 1.55; }
.ai-run-note { margin: 12px 0 0; color: var(--cuoti-muted); font-size: 12px; line-height: 1.6; }
.ai-run-note a { color: var(--cuoti-accent); font-weight: 600; }
.ai-run-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
</style>
