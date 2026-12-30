<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { apiGet, apiSend } from '../api/client'
import { availableStandards, finalPromptPreview, scenarioList, scenarioTemplates, templatePreview, uniqueCopyName } from '../lib/ai-prompts'
import type { AiConfigItem, AiSettingsData, PromptScenario, PromptStandard, PromptTemplate } from '../types'

const PLACEHOLDERS = ['standard', 'student', 'grade', 'question', 'answer', 'correctAnswer', 'note', 'point', 'cause', 'source', 'count', 'start', 'end', 'topics', 'data', 'images']
const PLACEHOLDER_TAGS = PLACEHOLDERS.map(key => `{{${key}}}`)

const settings = ref<AiSettingsData | null>(null)
const prompts = ref<AiSettingsData['prompts'] | null>(null)
const loading = ref(true)
const loadError = ref('')

// ===== 模型配置 =====
const configMode = ref<'idle' | 'edit' | 'create'>('idle')
const configDraft = reactive({ id: '', name: '', baseUrl: '', model: '', apiKey: '', hasKey: false })
const configBusy = ref(false)
const configTesting = ref(false)
const configMessage = ref('')
const configError = ref('')

function clearConfigMessages() {
  configMessage.value = ''
  configError.value = ''
}

function resetConfigDraftToActive() {
  const list = settings.value?.configs || []
  const item = list.find(entry => entry.id === settings.value?.activeConfigId) || list[0] || null
  configMode.value = 'idle'
  Object.assign(configDraft, item
    ? { id: item.id, name: item.name || '', baseUrl: item.baseUrl || '', model: item.model || '', apiKey: '', hasKey: Boolean(item.hasKey) }
    : { id: '', name: '', baseUrl: '', model: '', apiKey: '', hasKey: false })
}

function startCreateConfig() {
  clearConfigMessages()
  Object.assign(configDraft, { id: '', name: '', baseUrl: '', model: '', apiKey: '', hasKey: false })
  configMode.value = 'create'
}

function startEditConfig(item: AiConfigItem) {
  if (!item.editable) return
  clearConfigMessages()
  Object.assign(configDraft, { id: item.id, name: item.name || '', baseUrl: item.baseUrl || '', model: item.model || '', apiKey: '', hasKey: Boolean(item.hasKey) })
  configMode.value = 'edit'
}

function cancelConfig() {
  clearConfigMessages()
  resetConfigDraftToActive()
}

async function saveConfig() {
  if (configBusy.value) return
  configBusy.value = true
  clearConfigMessages()
  try {
    const data = await apiSend<AiSettingsData>('POST', '/api/settings/ai', {
      id: configMode.value === 'edit' ? configDraft.id : '',
      name: configDraft.name,
      baseUrl: configDraft.baseUrl,
      model: configDraft.model,
      apiKey: configDraft.apiKey,
    })
    applySettings(data)
    configMessage.value = '模型配置已保存，并设为当前使用。'
  } catch (cause) {
    configError.value = (cause as Error).message || '保存配置失败'
  } finally {
    configBusy.value = false
  }
}

async function testConfig() {
  if (configTesting.value) return
  configTesting.value = true
  clearConfigMessages()
  try {
    const data = await apiSend<{ model: string; reply?: string }>('POST', '/api/settings/ai/test', {
      configId: configMode.value === 'edit' ? configDraft.id : '',
      baseUrl: configDraft.baseUrl,
      model: configDraft.model,
      apiKey: configDraft.apiKey,
    })
    configMessage.value = `连接成功：${data.model}${data.reply ? ` · ${data.reply}` : ''}`
  } catch (cause) {
    configError.value = (cause as Error).message || '测试连接失败'
  } finally {
    configTesting.value = false
  }
}

async function activateConfig(item: AiConfigItem) {
  if (!item || item.active) return
  clearConfigMessages()
  try {
    applySettings(await apiSend<AiSettingsData>('POST', '/api/settings/ai/activate', { id: item.id }))
    configMessage.value = '已设为当前使用的模型配置。'
  } catch (cause) {
    configError.value = (cause as Error).message || '切换配置失败'
  }
}

// ===== 提示词与标准 =====
const promptTab = ref('')
const standardSearch = ref('')
const outlineSearch = ref('')
const selectedStandardId = ref('')
const standardViewingId = ref('')
const standardEditingId = ref('')
const standardDraft = reactive({ name: '', value: '' })
const newStandard = reactive({ open: false, name: '', value: '' })
const defaultPick = ref('')
const outlineViewingId = ref('')
const outlineEditingId = ref('')
const outlineDraft = reactive({ id: '', name: '', prompt: '', isNew: false })
const promptBusy = ref(false)
const promptError = ref('')
const promptMessage = ref('')
const previewOpen = ref(false)

const scenarioChoices = computed<PromptScenario[]>(() => scenarioList(prompts.value))
const currentScenario = computed<PromptScenario | null>(() => prompts.value?.scenarios?.[promptTab.value] || null)
const scenarioStandards = computed<PromptStandard[]>(() => availableStandards(prompts.value?.standards || [], promptTab.value))
const scenarioDefaultId = computed(() => prompts.value?.scenarioDefaults?.[promptTab.value] || scenarioStandards.value[0]?.id || '')
const defaultStandard = computed(() => scenarioStandards.value.find(standard => standard.isDefault && standard.scenario === promptTab.value) || null)
const visibleStandards = computed(() => {
  const query = scenarioStandards.value.length > 2 ? standardSearch.value.trim().toLowerCase() : ''
  if (!query) return scenarioStandards.value
  return scenarioStandards.value.filter(standard => `${standard.name} ${standard.value}`.toLowerCase().includes(query))
})
const outlines = computed<PromptTemplate[]>(() => scenarioTemplates(prompts.value, promptTab.value))
const visibleOutlines = computed(() => {
  const query = outlines.value.length > 2 ? outlineSearch.value.trim().toLowerCase() : ''
  if (!query) return outlines.value
  return outlines.value.filter(outline => `${outline.name} ${outline.prompt}`.toLowerCase().includes(query))
})
const editingStandard = computed(() => (standardEditingId.value ? scenarioStandards.value.find(standard => standard.id === standardEditingId.value) || null : null))
const viewingStandard = computed(() => (standardViewingId.value ? scenarioStandards.value.find(standard => standard.id === standardViewingId.value) || null : null))
const viewingOutline = computed(() => (outlineViewingId.value ? outlines.value.find(outline => outline.id === outlineViewingId.value) || null : null))
const outlineEditorOpen = computed(() => Boolean(outlineEditingId.value))

const previewStandardValue = computed(() => {
  if (standardEditingId.value) return standardDraft.value
  if (newStandard.open) return newStandard.value
  if (viewingStandard.value) return viewingStandard.value.value
  const picked = scenarioStandards.value.find(standard => standard.id === scenarioDefaultId.value) || scenarioStandards.value[0] || null
  return picked?.value || ''
})
const preview = computed(() => finalPromptPreview({
  scenario: currentScenario.value,
  standards: scenarioStandards.value,
  defaultStandardId: scenarioDefaultId.value,
  editingOutlinePrompt: outlineEditorOpen.value ? outlineDraft.prompt : null,
  viewingOutlinePrompt: outlineViewingId.value && viewingOutline.value ? viewingOutline.value.prompt : null,
  selectedStandardValue: previewStandardValue.value,
}))

function normalizePromptUi() {
  const tabs = scenarioChoices.value
  if (tabs.length && !prompts.value?.scenarios?.[promptTab.value]) promptTab.value = tabs[0].id
  const standards = scenarioStandards.value
  if (!standards.some(standard => standard.id === selectedStandardId.value)) {
    selectedStandardId.value = scenarioDefaultId.value
  }
  defaultPick.value = scenarioDefaultId.value
  if (standardEditingId.value) {
    const editing = standards.find(standard => standard.id === standardEditingId.value)
    if (!editing || editing.isDefault) standardEditingId.value = ''
  }
  if (standardViewingId.value && !standards.some(standard => standard.id === standardViewingId.value)) {
    standardViewingId.value = ''
  }
  if (outlineEditingId.value && outlineEditingId.value !== '__new__' && !outlines.value.some(outline => outline.id === outlineEditingId.value && outline.id !== 'default')) {
    outlineEditingId.value = ''
  }
  if (outlineViewingId.value && !outlines.value.some(outline => outline.id === outlineViewingId.value)) {
    outlineViewingId.value = ''
  }
  if (outlineEditingId.value === '__new__' && !outlines.value.length) outlineEditingId.value = ''
}

function applySettings(data: AiSettingsData) {
  settings.value = data
  prompts.value = data.prompts ? JSON.parse(JSON.stringify(data.prompts)) as AiSettingsData['prompts'] : null
  normalizePromptUi()
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const data = await apiGet<AiSettingsData>('/api/settings/ai')
    applySettings(data)
    resetConfigDraftToActive()
  } catch (cause) {
    loadError.value = (cause as Error).message || '加载 AI 设置失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)

function selectScenario(id: string) {
  if (id === promptTab.value) return
  promptTab.value = id
  standardSearch.value = ''
  outlineSearch.value = ''
  standardViewingId.value = ''
  standardEditingId.value = ''
  outlineViewingId.value = ''
  outlineEditingId.value = ''
  newStandard.open = false
  promptError.value = ''
  promptMessage.value = ''
  normalizePromptUi()
}

watch(promptTab, () => { if (settings.value) normalizePromptUi() })

function clearPromptMessages() {
  promptError.value = ''
  promptMessage.value = ''
}

function viewStandard(standard: PromptStandard) {
  selectedStandardId.value = standard.id
  standardViewingId.value = standard.id
  standardEditingId.value = ''
  newStandard.open = false
  clearPromptMessages()
}

function editStandard(standard: PromptStandard) {
  if (standard.isDefault) return
  selectedStandardId.value = standard.id
  standardEditingId.value = standard.id
  standardViewingId.value = ''
  newStandard.open = false
  standardDraft.name = standard.name
  standardDraft.value = standard.value
  clearPromptMessages()
}

function closeStandardPanels() {
  standardEditingId.value = ''
  standardViewingId.value = ''
}

function startNewStandard() {
  const fallback = defaultStandard.value
  newStandard.open = true
  newStandard.name = uniqueCopyName(scenarioStandards.value.map(item => item.name), `${fallback?.name || '自定义标准'} 副本`)
  newStandard.value = fallback?.value || ''
  standardEditingId.value = ''
  standardViewingId.value = ''
  clearPromptMessages()
}

async function saveNewStandard() {
  if (promptBusy.value) return
  const name = newStandard.name.trim()
  const value = newStandard.value.trim()
  if (!name || !value) {
    promptError.value = '先填写标准名称和内容'
    return
  }
  promptBusy.value = true
  clearPromptMessages()
  try {
    const scenario = promptTab.value
    const data = await apiSend<AiSettingsData>('POST', '/api/settings/ai/standards', { name, value, scenario })
    applySettings(data)
    const available = availableStandards(data.prompts.standards || [], scenario)
    const created = available.find(standard => !standard.isDefault && standard.name === name)
      || [...available].reverse().find(standard => !standard.isDefault)
      || null
    newStandard.open = false
    if (created) {
      selectedStandardId.value = created.id
      standardEditingId.value = created.id
      standardDraft.name = created.name
      standardDraft.value = created.value
    }
    promptMessage.value = '分析标准已添加，可以继续编辑或设为当前场景默认。'
  } catch (cause) {
    promptError.value = (cause as Error).message || '新增标准失败'
  } finally {
    promptBusy.value = false
  }
}

async function saveStandardEdit() {
  if (promptBusy.value) return
  const current = editingStandard.value
  if (!current || current.isDefault) {
    promptError.value = '默认标准只读，请新增自定义标准'
    return
  }
  const name = standardDraft.name.trim()
  const value = standardDraft.value.trim()
  if (!name) { promptError.value = '请填写标准名称'; return }
  if (!value) { promptError.value = '请填写分析标准内容'; return }
  promptBusy.value = true
  clearPromptMessages()
  try {
    const data = await apiSend<AiSettingsData>('POST', '/api/settings/ai/standards', { id: current.id, name, value })
    applySettings(data)
    const saved = (data.prompts.standards || []).find(standard => standard.id === current.id)
    if (saved) {
      standardEditingId.value = saved.id
      standardViewingId.value = ''
      standardDraft.name = saved.name
      standardDraft.value = saved.value
      selectedStandardId.value = saved.id
    }
    promptMessage.value = '分析标准已保存。'
  } catch (cause) {
    promptError.value = (cause as Error).message || '保存标准失败'
  } finally {
    promptBusy.value = false
  }
}

async function applyDefaultStandard() {
  if (promptBusy.value) return
  promptBusy.value = true
  clearPromptMessages()
  try {
    const data = await apiSend<AiSettingsData>('POST', '/api/settings/ai/scenario-default', { scenario: promptTab.value, standardId: defaultPick.value })
    applySettings(data)
    selectedStandardId.value = defaultPick.value
    standardEditingId.value = ''
    standardViewingId.value = ''
    promptMessage.value = '本场景默认分析标准已更新。'
  } catch (cause) {
    promptError.value = (cause as Error).message || '设置默认标准失败'
  } finally {
    promptBusy.value = false
  }
}

function viewOutline(outline: PromptTemplate) {
  outlineViewingId.value = outline.id
  outlineEditingId.value = ''
  clearPromptMessages()
}

function editOutline(outline: PromptTemplate) {
  if (outline.id === 'default') return
  outlineEditingId.value = outline.id
  outlineViewingId.value = ''
  Object.assign(outlineDraft, { id: outline.id, name: outline.name, prompt: outline.prompt, isNew: false })
  clearPromptMessages()
}

function startNewOutline() {
  const fallback = outlines.value.find(outline => outline.isDefault) || outlines.value[0] || null
  const name = uniqueCopyName(outlines.value.map(outline => outline.name), `${fallback?.name || '默认大纲'} 副本`)
  Object.assign(outlineDraft, { id: '', name, prompt: fallback?.prompt || '', isNew: true })
  outlineEditingId.value = '__new__'
  outlineViewingId.value = ''
  clearPromptMessages()
}

function closeOutlinePanels() {
  outlineEditingId.value = ''
  outlineViewingId.value = ''
}

async function saveOutline() {
  if (promptBusy.value) return
  const name = outlineDraft.name.trim()
  const prompt = outlineDraft.prompt.trim()
  if (!name || !prompt) {
    promptError.value = '请填写大纲名称和内容'
    return
  }
  const isNew = outlineDraft.isNew
  promptBusy.value = true
  clearPromptMessages()
  try {
    const scenario = promptTab.value
    const data = await apiSend<AiSettingsData>('POST', '/api/settings/ai/templates', {
      scenario, id: isNew ? '' : outlineDraft.id, name, prompt,
    })
    applySettings(data)
    const templates = scenarioTemplates(data.prompts, scenario)
    const saved = templates.find(outline => outline.name === name && !outline.isDefault)
      || templates.find(outline => outline.name === name)
      || null
    outlineEditingId.value = ''
    if (saved) outlineViewingId.value = saved.id
    promptMessage.value = isNew ? '提示词大纲已新增。' : '提示词大纲已保存。'
  } catch (cause) {
    promptError.value = (cause as Error).message || '保存大纲失败'
  } finally {
    promptBusy.value = false
  }
}

// ===== 删除确认（页面内弹窗，不使用原生 confirm） =====
const pendingDelete = ref<{ kind: 'config' | 'standard' | 'outline'; id: string; name: string } | null>(null)
const deleteBusy = ref(false)
const deleteMessage = computed(() => {
  const target = pendingDelete.value
  if (!target) return ''
  const label = target.kind === 'config' ? '模型配置' : target.kind === 'standard' ? '分析标准' : '提示词大纲'
  return `确定删除${label}「${target.name}」吗？删除后不可恢复。`
})

function askDeleteConfig(item: AiConfigItem) {
  pendingDelete.value = { kind: 'config', id: item.id, name: item.name || '未命名配置' }
}

function askDelete(kind: 'standard' | 'outline', item: PromptStandard | PromptTemplate) {
  pendingDelete.value = { kind, id: item.id, name: item.name || '未命名' }
}

function cancelDelete() {
  if (deleteBusy.value) return
  pendingDelete.value = null
}

async function confirmDelete() {
  const target = pendingDelete.value
  if (!target || deleteBusy.value) return
  deleteBusy.value = true
  try {
    if (target.kind === 'config') {
      applySettings(await apiSend<AiSettingsData>('POST', '/api/settings/ai/delete', { id: target.id }))
      resetConfigDraftToActive()
      configMessage.value = '模型配置已删除。'
    } else if (target.kind === 'standard') {
      applySettings(await apiSend<AiSettingsData>('POST', '/api/settings/ai/standards', { id: target.id, delete: true }))
      promptMessage.value = '分析标准已删除。'
    } else {
      applySettings(await apiSend<AiSettingsData>('POST', '/api/settings/ai/templates', { scenario: promptTab.value, id: target.id, delete: true }))
      promptMessage.value = '提示词大纲已删除。'
    }
    pendingDelete.value = null
  } catch (cause) {
    const message = (cause as Error).message || '删除失败'
    if (target.kind === 'config') configError.value = message
    else promptError.value = message
    pendingDelete.value = null
  } finally {
    deleteBusy.value = false
  }
}

</script>

<template>
  <div class="v2-view" data-testid="ai-settings-root">
    <div v-if="loading" class="cuoti-loading">正在读取 AI 设置…</div>
    <div v-else-if="loadError && !settings" class="v2-error">
      {{ loadError }}
      <button class="cuoti-btn" type="button" @click="load">重试</button>
    </div>
    <div v-else-if="settings && prompts" class="cuoti-settings cuoti-ai-page" data-testid="ai-settings-view">
      <header class="cuoti-ai-head">
        <div><p>模型连接、分析标准和提示词大纲都可以在这里透明地查看和修改。默认项只读保留；需要调整时请新增自定义标准或大纲。</p></div>
        <div class="cuoti-ai-head-actions">
          <span class="cuoti-ai-status" :data-enabled="settings.enabled ? 'true' : 'false'" data-testid="ai-status">{{ settings.enabled ? '模型已启用' : '模型未启用' }}</span>
        </div>
      </header>

      <section class="cuoti-ai-card cuoti-ai-connection-card">
        <div class="cuoti-ai-card-head">
          <div><h2>模型配置</h2><p>可以保存多套模型配置，点“设为当前”决定默认使用哪套；在 AI 弹窗里也能临时切换。</p></div>
          <button class="cuoti-btn cuoti-ai-config-add" type="button" data-testid="ai-config-add" @click="startCreateConfig">+ 新增配置</button>
        </div>
        <div class="cuoti-ai-config-list" data-testid="ai-config-list">
          <article v-for="item in settings.configs" :key="item.id" class="cuoti-ai-config-card" :data-active="item.active ? 'true' : 'false'" data-testid="ai-config-card">
            <div class="cuoti-ai-config-top"><b>{{ item.name }}</b><span v-if="item.active" class="cuoti-ai-current">当前使用</span></div>
            <div class="cuoti-ai-config-model">{{ item.model || '未填模型' }}</div>
            <div class="cuoti-ai-config-url">{{ item.baseUrl || '未填 API 地址' }}</div>
            <div class="cuoti-ai-config-foot">
              <span>{{ item.source === 'env' ? '环境变量' : (item.hasKey ? '密钥已保存' : '密钥未保存') }}</span>
              <div>
                <button v-if="!item.active" type="button" @click="activateConfig(item)">设为当前</button>
                <template v-if="item.editable">
                  <button type="button" @click="startEditConfig(item)">编辑</button>
                  <button type="button" class="cuoti-ai-danger" @click="askDeleteConfig(item)">删除</button>
                </template>
              </div>
            </div>
          </article>
          <div v-if="!settings.configs.length" class="cuoti-ai-config-empty">还没有模型配置。点右上角“+ 新增配置”添加第一套。</div>
        </div>

        <div v-if="configMode !== 'idle'" class="cuoti-ai-config-editor" data-testid="ai-config-editor">
          <div class="cuoti-ai-config-editor-head">
            <div><b>{{ configMode === 'edit' ? '编辑配置' : '新增配置' }}</b><span>密钥只保存在服务端，不会回传到页面</span></div>
            <span v-if="configMode === 'edit'" class="cuoti-ai-editing-badge">正在编辑</span>
          </div>
          <div class="cuoti-ai-config-grid">
            <label class="cuoti-ai-field"><span>配置名称</span><input v-model="configDraft.name" data-testid="ai-config-name" placeholder="例如：上课用 / 便宜模型"></label>
            <label class="cuoti-ai-field"><span>模型名</span><input v-model="configDraft.model" data-testid="ai-config-model" placeholder="支持图片输入的模型，例如 gpt-4o"></label>
            <label class="cuoti-ai-field cuoti-ai-field-wide"><span>API 地址</span><input v-model="configDraft.baseUrl" data-testid="ai-config-base" placeholder="https://api.openai.com/v1 或兼容地址"></label>
            <label class="cuoti-ai-field cuoti-ai-field-wide"><span>API Key</span><input v-model="configDraft.apiKey" data-testid="ai-config-key" type="password" autocomplete="new-password" :placeholder="configDraft.hasKey ? '已保存，留空不修改' : '填写模型服务商密钥'"></label>
          </div>
          <div class="cuoti-ai-hint">图片会以 image_url 和文字一起发送，所以模型需要支持视觉输入。保存新配置后会自动设为当前；每个 AI 弹窗里也可以临时切换配置。</div>
          <div v-if="configError" class="cuoti-error" data-testid="ai-config-error">{{ configError }}</div>
          <div v-if="configMessage" class="cuoti-settings-success" data-testid="ai-config-message">{{ configMessage }}</div>
          <div class="cuoti-ai-actions">
            <button class="cuoti-btn cuoti-primary" type="button" :disabled="configBusy" data-testid="ai-config-save" @click="saveConfig">{{ configBusy ? '保存中…' : (configMode === 'edit' ? '保存配置' : '保存新配置') }}</button>
            <button class="cuoti-btn" type="button" :disabled="configTesting" data-testid="ai-config-test" @click="testConfig">{{ configTesting ? '测试中…' : '测试连接' }}</button>
            <button class="cuoti-btn" type="button" @click="cancelConfig">{{ configMode === 'create' ? '取消' : '关闭' }}</button>
          </div>
        </div>
        <div v-if="configError && configMode === 'idle'" class="cuoti-error" data-testid="ai-config-error">{{ configError }}</div>
        <div v-if="configMessage && configMode === 'idle'" class="cuoti-settings-success" data-testid="ai-config-message">{{ configMessage }}</div>
      </section>

      <section class="cuoti-ai-card cuoti-ai-prompts-card">
        <div class="cuoti-ai-card-head">
          <div><h2>提示词与标准</h2><p>左边是分析标准，右边是提示词大纲。修改后点对应保存按钮生效；最下面可以查看合并后的最终提示词。</p></div>
        </div>
        <div class="cuoti-ai-scenario-switch">
          <div class="cuoti-ai-scenario-switch-label"><b>1. 先选场景</b><span>场景是大前提；下面只显示当前场景的标准和提示词</span></div>
          <div class="cuoti-ai-scenario-switch-list">
            <button
              v-for="scenario in scenarioChoices"
              :key="scenario.id"
              class="cuoti-ai-scenario-choice"
              type="button"
              :data-active="scenario.id === promptTab ? 'true' : 'false'"
              :data-testid="`ai-scenario-${scenario.id}`"
              @click="selectScenario(scenario.id)"
            >
              <b>{{ scenario.label }}</b><span>{{ scenario.description || '' }}</span>
            </button>
          </div>
        </div>

        <div class="cuoti-ai-settings-workspace">
          <section class="cuoti-ai-settings-col cuoti-ai-standard-col">
            <div class="cuoti-ai-block-head">
              <div><h3>分析标准</h3><p>会替换提示词里的 standard 占位符，像可插拔的技能块；在下方单独设置本场景默认标准。</p></div>
              <div class="cuoti-ai-standard-head-actions"><button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-testid="ai-new-standard" @click="startNewStandard">+ 新增标准</button></div>
            </div>
            <div v-if="scenarioStandards.length > 1" class="cuoti-ai-scenario-default">
              <span>本场景默认分析标准</span>
              <div class="cuoti-ai-scenario-default-pick">
                <select v-model="defaultPick" data-testid="ai-default-pick"><option v-for="standard in scenarioStandards" :key="standard.id" :value="standard.id">{{ standard.name }}</option></select>
                <button type="button" data-testid="ai-default-apply" @click="applyDefaultStandard">设为默认</button>
              </div>
            </div>
            <div v-if="scenarioStandards.length > 2" class="cuoti-ai-standard-search">
              <input v-model="standardSearch" data-testid="ai-standard-search" type="search" placeholder="搜索标准名称 / 内容" aria-label="搜索分析标准">
            </div>
            <div class="cuoti-ai-standard-list">
              <article
                v-for="standard in visibleStandards"
                :key="standard.id"
                class="cuoti-ai-standard-card"
                data-testid="ai-standard-card"
                :data-selected="(standardEditingId === standard.id || standardViewingId === standard.id) ? 'true' : 'false'"
                @click="viewStandard(standard)"
              >
                <div class="cuoti-ai-standard-top"><b>{{ standard.name }}</b><span v-if="standard.id === scenarioDefaultId" class="cuoti-ai-current">本场景默认</span></div>
                <p>{{ templatePreview(standard.value, 100) }}</p>
                <div class="cuoti-ai-standard-actions">
                  <template v-if="!standard.isDefault">
                    <button type="button" @click.stop="editStandard(standard)">编辑</button>
                    <button type="button" class="cuoti-ai-danger" @click.stop="askDelete('standard', standard)">删除</button>
                  </template>
                </div>
              </article>
              <div v-if="!visibleStandards.length" class="cuoti-ai-standard-empty">{{ scenarioStandards.length ? '没有匹配的分析标准' : '本场景标准池为空，可以点“+ 新增标准”' }}</div>
            </div>

            <div v-if="newStandard.open" class="cuoti-ai-standard-editor" data-testid="ai-new-standard-form">
              <div class="cuoti-ai-config-editor-head"><div><b>新增分析标准</b><span>{{ currentScenario?.label }} · 已带入默认标准内容，修改后保存为新的自定义标准</span></div></div>
              <label class="cuoti-ai-field cuoti-ai-standard-name"><span>标准名称</span><input v-model="newStandard.name" data-testid="ai-new-standard-name" placeholder="例如：严格标准 / 快速标准"></label>
              <textarea v-model="newStandard.value" class="cuoti-ai-textarea cuoti-ai-global-text" data-testid="ai-new-standard-value" rows="10" spellcheck="false"></textarea>
              <div class="cuoti-ai-actions">
                <button class="cuoti-btn cuoti-primary" type="button" :disabled="promptBusy" data-testid="ai-new-standard-save" @click="saveNewStandard">保存自定义标准</button>
                <button class="cuoti-btn" type="button" @click="newStandard.open = false">取消</button>
              </div>
            </div>

            <div v-if="editingStandard" class="cuoti-ai-standard-editor" data-testid="ai-standard-editor">
              <div class="cuoti-ai-config-editor-head"><div><b>编辑：{{ editingStandard.name }}</b><span>修改后点“保存标准”才会写入配置；这个标准会插入提示词的 standard 位置</span></div><span v-if="editingStandard.id === scenarioDefaultId" class="cuoti-ai-editing-badge">本场景默认</span></div>
              <label class="cuoti-ai-field cuoti-ai-standard-name"><span>标准名称</span><input v-model="standardDraft.name" data-testid="ai-standard-name" placeholder="例如：严格标准 / 宽松标准"></label>
              <textarea v-model="standardDraft.value" class="cuoti-ai-textarea cuoti-ai-global-text" data-testid="ai-standard-value" rows="10" spellcheck="false"></textarea>
              <div class="cuoti-ai-actions">
                <button class="cuoti-btn cuoti-primary" type="button" :disabled="promptBusy" data-testid="ai-standard-save" @click="saveStandardEdit">保存标准</button>
                <button class="cuoti-btn" type="button" @click="standardEditingId = ''">关闭编辑</button>
              </div>
            </div>

            <div v-if="!standardEditingId && viewingStandard" class="cuoti-ai-standard-viewer" data-testid="ai-standard-viewer">
              <div class="cuoti-ai-config-editor-head">
                <div><b>查看：{{ viewingStandard.name }}</b><span>{{ viewingStandard.isDefault ? '默认标准只读，不可修改；需要改内容请“新增标准”，系统会带入默认内容' : '下面是完整内容；需要修改时再点“编辑”' }}</span></div>
                <div class="cuoti-ai-viewer-actions">
                  <button v-if="!viewingStandard.isDefault" class="cuoti-btn cuoti-ai-mini-btn" type="button" @click="editStandard(viewingStandard)">编辑</button>
                  <button class="cuoti-btn cuoti-ai-mini-btn" type="button" @click="closeStandardPanels">关闭</button>
                </div>
              </div>
              <pre>{{ viewingStandard.value }}</pre>
            </div>
          </section>

          <section class="cuoti-ai-settings-col cuoti-ai-outline-col">
            <div class="cuoti-ai-block-head">
              <div><h3>提示词大纲</h3><p>同一个场景可以保存多套大纲；点“编辑”才展开编辑区，和左边的分析标准一样使用。</p></div>
              <div class="cuoti-ai-standard-head-actions"><button class="cuoti-btn cuoti-ai-mini-btn" type="button" data-testid="ai-new-outline" @click="startNewOutline">+ 新增大纲</button></div>
            </div>
            <div v-if="outlines.length > 2" class="cuoti-ai-standard-search">
              <input v-model="outlineSearch" data-testid="ai-outline-search" type="search" placeholder="搜索大纲名称 / 内容" aria-label="搜索提示词大纲">
            </div>
            <div class="cuoti-ai-standard-list">
              <article
                v-for="outline in visibleOutlines"
                :key="outline.id"
                class="cuoti-ai-standard-card"
                data-testid="ai-outline-card"
                :data-selected="(outlineEditingId === outline.id || outlineViewingId === outline.id) ? 'true' : 'false'"
                @click="viewOutline(outline)"
              >
                <div class="cuoti-ai-standard-top"><b>{{ outline.name }}</b><span v-if="outline.isDefault || outline.id === 'default'" class="cuoti-ai-current">本场景默认</span></div>
                <p>{{ templatePreview(outline.prompt, 100) }}</p>
                <div class="cuoti-ai-standard-actions">
                  <template v-if="outline.id !== 'default'">
                    <button type="button" @click.stop="editOutline(outline)">编辑</button>
                    <button type="button" class="cuoti-ai-danger" @click.stop="askDelete('outline', outline)">删除</button>
                  </template>
                </div>
              </article>
              <div v-if="!visibleOutlines.length" class="cuoti-ai-standard-empty">{{ outlines.length ? '没有匹配的提示词大纲' : '本场景大纲池为空，可以点“+ 新增大纲”' }}</div>
            </div>

            <div v-if="outlineEditorOpen" class="cuoti-ai-outline-editor" data-testid="ai-outline-editor">
              <div class="cuoti-ai-config-editor-head"><div><b>{{ outlineDraft.isNew ? '新增大纲' : `编辑：${outlineDraft.name}` }}</b><span>修改后点“保存大纲”才会写入配置；这个大纲会和选中的分析标准组合成最终提示词</span></div></div>
              <label class="cuoti-ai-field"><span>大纲名称</span><input v-model="outlineDraft.name" data-testid="ai-outline-name" placeholder="例如：基础巩固 / 期中讲评"></label>
              <textarea v-model="outlineDraft.prompt" class="cuoti-ai-textarea cuoti-ai-outline-text" data-testid="ai-outline-prompt" rows="12" spellcheck="false"></textarea>
              <div class="cuoti-ai-placeholders">
                <b>可用占位符</b>
                <code v-for="tag in PLACEHOLDER_TAGS" :key="tag">{{ tag }}</code>。其中 standard 占位符会被替换成选中的分析标准；没有写这个占位符时，标准会自动加在提示词最前面。
              </div>
              <div class="cuoti-ai-actions">
                <button class="cuoti-btn cuoti-primary" type="button" :disabled="promptBusy" data-testid="ai-outline-save" @click="saveOutline">保存大纲</button>
                <button class="cuoti-btn" type="button" @click="outlineEditingId = ''">关闭编辑</button>
              </div>
            </div>

            <div v-if="!outlineEditorOpen && viewingOutline" class="cuoti-ai-outline-viewer" data-testid="ai-outline-viewer">
              <div class="cuoti-ai-config-editor-head">
                <div><b>查看：{{ viewingOutline.name }}</b><span>{{ viewingOutline.id === 'default' ? '默认大纲只读，不可修改；需要改内容请“新增大纲”，系统会带入默认内容' : '下面是完整大纲；需要修改时再点“编辑”' }}</span></div>
                <div class="cuoti-ai-viewer-actions">
                  <button v-if="viewingOutline.id !== 'default'" class="cuoti-btn cuoti-ai-mini-btn" type="button" @click="editOutline(viewingOutline)">编辑</button>
                  <button class="cuoti-btn cuoti-ai-mini-btn" type="button" @click="closeOutlinePanels">关闭</button>
                </div>
              </div>
              <pre>{{ viewingOutline.prompt }}</pre>
            </div>

            <div v-if="promptError" class="cuoti-error" data-testid="ai-prompt-error">{{ promptError }}</div>
            <div v-if="promptMessage" class="cuoti-settings-success" data-testid="ai-prompt-message">{{ promptMessage }}</div>
          </section>
        </div>

        <section class="cuoti-ai-final-preview cuoti-ai-settings-preview" :data-open="previewOpen ? 'true' : 'false'">
          <div class="cuoti-ai-final-preview-head">
            <button class="cuoti-ai-preview-toggle" type="button" data-testid="ai-preview-toggle" :aria-expanded="previewOpen ? 'true' : 'false'" @click="previewOpen = !previewOpen">
              <span class="cuoti-ai-preview-chevron">{{ previewOpen ? '▾' : '▸' }}</span>
              <span class="cuoti-ai-preview-copy">
                <b>最终提示词预览</b>
                <small>{{ previewOpen ? '当前分析标准已插入 standard 位置；其余占位符会在真正发送时替换' : '已收起，点击展开查看标准和大纲合并后的最终提示词' }}</small>
              </span>
            </button>
            <span class="cuoti-ai-preview-tag">user 消息</span>
          </div>
          <pre v-if="previewOpen" data-testid="ai-final-preview">{{ preview }}</pre>
        </section>
      </section>
    </div>

    <div v-if="pendingDelete" class="cuoti-backdrop v2-confirm-backdrop" @click.self="cancelDelete">
      <div class="cuoti-modal cuoti-confirm-modal" role="alertdialog" aria-modal="true">
        <div class="cuoti-student-create-head">
          <div><div class="cuoti-modal-kicker">请确认</div><div class="cuoti-modal-title">删除确认</div></div>
          <button class="cuoti-close" type="button" :disabled="deleteBusy" aria-label="关闭" @click="cancelDelete">×</button>
        </div>
        <p class="cuoti-confirm-message">{{ deleteMessage }}</p>
        <div class="cuoti-confirm-actions">
          <button class="cuoti-btn" type="button" :disabled="deleteBusy" data-testid="ai-delete-cancel" @click="cancelDelete">取消</button>
          <button class="cuoti-btn cuoti-ai-danger-solid" type="button" :disabled="deleteBusy" data-testid="ai-delete-confirm" @click="confirmDelete">{{ deleteBusy ? '处理中…' : '删除' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
