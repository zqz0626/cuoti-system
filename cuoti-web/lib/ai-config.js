import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { currentOwnerId } from './workspace.js'
import { DEFAULT_STANDARDS, SCENARIO_DEFAULT_STANDARDS, DEFAULT_SCENARIOS, resolvePromptSettings } from './analysis-prompts.js'
import {
  formatModelHttpError,
  formatModelInvalidResponse,
  formatModelNetworkError,
  formatModelPayloadError,
} from './model-errors.js'

let legacyEnvOwnerId = ''

function legacySettingsFile() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return process.env.CUOTI_AI_SETTINGS_FILE || path.join(home, 'ai-settings.json')
}

function ownerSettingsFile(ownerId) {
  const base = legacySettingsFile()
  const stem = path.basename(base, path.extname(base))
  const directory = path.join(path.dirname(base), `${stem}-accounts`)
  const safeOwner = String(ownerId || 'local').replace(/[^a-zA-Z0-9._-]/g, '_') || 'local'
  return path.join(directory, `${safeOwner}.json`)
}

function settingsFile() {
  return ownerSettingsFile(currentOwnerId() || 'local')
}

export function bindLegacyAiSettings(ownerId) {
  const id = String(ownerId || '').trim()
  legacyEnvOwnerId = id
  if (!id) return false
  const legacy = legacySettingsFile()
  const target = ownerSettingsFile(id)
  if (!fs.existsSync(legacy) || fs.existsSync(target)) return false
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    try {
      fs.renameSync(legacy, target)
    } catch {
      fs.copyFileSync(legacy, target)
      fs.rmSync(legacy, { force: true })
    }
    try { fs.chmodSync(target, 0o600) } catch {}
    return true
  } catch {
    return false
  }
}

export function deleteAccountAiSettings(ownerId) {
  const id = String(ownerId || '').trim()
  if (!id) return false
  try {
    const file = ownerSettingsFile(id)
    if (fs.existsSync(file)) fs.rmSync(file, { force: true })
    return true
  } catch {
    return false
  }
}

function envConfig() {
  return {
    baseUrl: String(process.env.CUOTI_AI_BASE_URL || '').trim(),
    apiKey: String(process.env.CUOTI_AI_API_KEY || '').trim(),
    model: String(process.env.CUOTI_AI_MODEL || '').trim(),
  }
}

function readRawConfig() {
  try {
    const file = settingsFile()
    if (!fs.existsSync(file)) return {}
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function writeRawConfig(value) {
  const file = settingsFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temp, file)
  try { fs.chmodSync(file, 0o600) } catch {}
}

function cleanConfigList(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const list = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const id = String(item.id || '').trim().replace(/[^a-zA-Z0-9_]/g, '_')
    if (!id || seen.has(id)) continue
    seen.add(id)
    list.push({
      id,
      name: String(item.name || '').trim() || String(item.model || '').trim() || '未命名配置',
      baseUrl: String(item.baseUrl || '').trim(),
      model: String(item.model || '').trim(),
      apiKey: String(item.apiKey || '').trim(),
    })
  }
  return list
}

function readConnectionState() {
  const raw = readRawConfig()
  let configs = cleanConfigList(raw.configs)
  if (!configs.length && (raw.baseUrl || raw.model || raw.apiKey)) {
    configs = [{
      id: 'legacy_default',
      name: String(raw.model || '').trim() || '默认配置',
      baseUrl: String(raw.baseUrl || '').trim(),
      model: String(raw.model || '').trim(),
      apiKey: String(raw.apiKey || '').trim(),
    }]
  }
  const env = envConfig()
  const envConfigured = Boolean(env.baseUrl || env.model || env.apiKey)
  const envAvailable = envConfigured && Boolean(legacyEnvOwnerId) && (currentOwnerId() || 'local') === legacyEnvOwnerId
  const publicConfigs = configs.map(config => ({
    id: config.id,
    name: config.name,
    baseUrl: config.baseUrl,
    model: config.model,
    hasKey: Boolean(config.apiKey),
    source: 'file',
    editable: true,
  }))
  if (envAvailable) {
    publicConfigs.push({
      id: 'env',
      name: '环境变量配置',
      baseUrl: env.baseUrl,
      model: env.model,
      hasKey: Boolean(env.apiKey),
      source: 'env',
      editable: false,
    })
  }
  let activeConfigId = String(raw.activeConfigId || '').trim()
  if (!publicConfigs.some(config => config.id === activeConfigId)) {
    activeConfigId = configs[0]?.id || (envAvailable ? 'env' : '')
  }
  return { raw, configs, env, envAvailable, publicConfigs, activeConfigId }
}

function pickConfig(state, configId = '') {
  const target = String(configId || state.activeConfigId || '').trim()
  if (target === 'env') {
    if (!state.envAvailable) return null
    return { ...state.env, id: 'env', name: '环境变量配置', source: 'env' }
  }
  const saved = state.configs.find(config => config.id === target) || null
  return saved ? { ...saved, source: 'file' } : null
}

export function promptSettings() {
  return resolvePromptSettings(readRawConfig().prompts || {})
}

export function aiConfig(configId = '') {
  const state = readConnectionState()
  const picked = pickConfig(state, configId)
  if (!picked) {
    return {
      baseUrl: '', apiKey: '', model: '', configId: '', configName: '',
      enabled: false, source: 'none', hasKey: false,
    }
  }
  return {
    baseUrl: picked.baseUrl,
    apiKey: picked.apiKey,
    model: picked.model,
    configId: picked.id,
    configName: picked.name,
    enabled: Boolean(picked.baseUrl && picked.apiKey && picked.model),
    source: picked.source,
    hasKey: Boolean(picked.apiKey),
  }
}

export function publicAiConfig() {
  const state = readConnectionState()
  const value = aiConfig()
  return {
    baseUrl: value.baseUrl,
    model: value.model,
    enabled: value.enabled,
    source: value.source,
    hasKey: value.hasKey,
    activeConfigId: state.activeConfigId,
    configs: state.publicConfigs.map(config => ({ ...config, active: config.id === state.activeConfigId })),
    prompts: promptSettings(),
  }
}

function cleanBaseUrl(value) {
  const text = String(value || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s]+$/i.test(text)) throw new Error('API 地址必须以 http:// 或 https:// 开头')
  return text
}

export function saveAiConfig(input = {}) {
  const raw = readRawConfig()
  const state = readConnectionState()
  if (input && input.clear) {
    delete raw.configs
    delete raw.activeConfigId
    delete raw.baseUrl
    delete raw.model
    delete raw.apiKey
    if (Object.keys(raw).length) writeRawConfig(raw)
    else if (fs.existsSync(settingsFile())) fs.rmSync(settingsFile(), { force: true })
    return publicAiConfig()
  }
  const id = String(input.id || '').trim()
  if (id === 'env') throw new Error('环境变量配置不能在这里编辑')
  const existing = id ? state.configs.find(config => config.id === id) : null
  if (id && !existing) throw new Error('找不到这个模型配置')
  const baseUrl = cleanBaseUrl(input.baseUrl)
  const model = String(input.model || '').trim()
  const name = String(input.name || '').trim() || model || '未命名配置'
  const apiKey = String(input.apiKey || '').trim() || existing?.apiKey || ''
  if (!model) throw new Error('请填写模型名')
  if (!apiKey) throw new Error('请填写 API Key')
  if (state.configs.some(config => config.id !== id && config.name === name)) throw new Error('配置名称已经存在')
  const nextId = id || `cfg_${Date.now().toString(36)}`
  const nextConfig = { id: nextId, name, baseUrl, model, apiKey }
  const nextConfigs = existing
    ? state.configs.map(config => config.id === nextId ? nextConfig : config)
    : [...state.configs, nextConfig]
  raw.configs = nextConfigs
  raw.activeConfigId = nextId
  delete raw.baseUrl
  delete raw.model
  delete raw.apiKey
  writeRawConfig(raw)
  return publicAiConfig()
}

export function activateAiConfig(id) {
  const key = String(id || '').trim()
  const raw = readRawConfig()
  const state = readConnectionState()
  if (!key || !state.publicConfigs.some(config => config.id === key)) throw new Error('找不到这个模型配置')
  raw.activeConfigId = key
  delete raw.baseUrl
  delete raw.model
  delete raw.apiKey
  writeRawConfig(raw)
  return publicAiConfig()
}

export function deleteAiConfig(id) {
  const key = String(id || '').trim()
  if (key === 'env') throw new Error('环境变量配置不能删除')
  const raw = readRawConfig()
  const state = readConnectionState()
  if (!state.configs.some(config => config.id === key)) throw new Error('找不到这个模型配置')
  const nextConfigs = state.configs.filter(config => config.id !== key)
  if (nextConfigs.length) raw.configs = nextConfigs
  else delete raw.configs
  if (state.activeConfigId === key) {
    raw.activeConfigId = nextConfigs[0]?.id || (state.envAvailable ? 'env' : '')
    if (!raw.activeConfigId) delete raw.activeConfigId
  }
  delete raw.baseUrl
  delete raw.model
  delete raw.apiKey
  writeRawConfig(raw)
  return publicAiConfig()
}

export function saveAiPromptSettings(input = {}) {
  const current = readRawConfig()
  if (input.reset) {
    delete current.prompts
    writeRawConfig(current)
    return publicAiConfig()
  }
  const existingStandards = Array.isArray(current.prompts?.standards) ? current.prompts.standards : []
  const existingScenarioDefaults = current.prompts?.scenarioDefaults && typeof current.prompts.scenarioDefaults === 'object'
    ? current.prompts.scenarioDefaults
    : {}
  const existingDeletedDefaults = Array.isArray(current.prompts?.deletedDefaults) ? current.prompts.deletedDefaults : []
  const existingTemplates = current.prompts?.templates && typeof current.prompts.templates === 'object'
    ? current.prompts.templates
    : {}
  const prompts = {
    standards: existingStandards,
    scenarioDefaults: existingScenarioDefaults,
    deletedDefaults: existingDeletedDefaults,
    scenarios: {},
    templates: existingTemplates,
  }
  if (typeof current.prompts?.globalStandards === 'string' && current.prompts.globalStandards) {
    prompts.globalStandards = current.prompts.globalStandards
  }
  const inputScenarios = input.scenarios && typeof input.scenarios === 'object' ? input.scenarios : {}
  for (const [id, definition] of Object.entries(DEFAULT_SCENARIOS)) {
    const inputScenario = inputScenarios[id] && typeof inputScenarios[id] === 'object' ? inputScenarios[id] : {}
    const value = inputScenario.prompt
    if (typeof value === 'string' && value !== definition.defaultPrompt) {
      throw new Error('默认提示词大纲不能修改，请新建自定义大纲')
    }
  }
  const hasTemplates = Object.values(existingTemplates).some(list => Array.isArray(list) && list.length)
  const hasStandards = prompts.standards.length || prompts.globalStandards || Object.keys(existingScenarioDefaults).length || prompts.deletedDefaults.length
  if (!Object.keys(prompts.scenarios).length && !hasTemplates && !hasStandards) {
    delete current.prompts
  } else {
    current.prompts = prompts
  }
  writeRawConfig(current)
  return publicAiConfig()
}

export function saveAiPromptStandard(input = {}) {
  const current = readRawConfig()
  current.prompts = current.prompts && typeof current.prompts === 'object' ? current.prompts : {}
  const requestedId = String(input.id || '').trim()
  if (requestedId && DEFAULT_STANDARDS.some(item => item.id === requestedId)) {
    throw new Error('默认标准不能修改或删除，请新建自定义标准')
  }
  const deleteId = input.delete ? String(input.id || '').trim() : ''
  if (deleteId) {
    if (DEFAULT_STANDARDS.some(item => item.id === deleteId)) throw new Error('内置默认标准不能删除')
    current.prompts.standards = (Array.isArray(current.prompts.standards) ? current.prompts.standards : [])
      .filter(item => item && item.id !== deleteId)
    if (!current.prompts.standards.length) delete current.prompts.standards
    if (current.prompts.scenarioDefaults && typeof current.prompts.scenarioDefaults === 'object') {
      for (const [scenario, standardId] of Object.entries(current.prompts.scenarioDefaults)) {
        if (standardId === deleteId) delete current.prompts.scenarioDefaults[scenario]
      }
    }
  } else {
    const id = String(input.id || '').trim()
    const name = String(input.name || '').trim()
    const value = String(input.value || '')
    if (!value.trim()) throw new Error('请填写分析标准内容')
    if (id && input.reset) {
      if (DEFAULT_STANDARDS.some(item => item.id === id)) {
        current.prompts.standards = (Array.isArray(current.prompts.standards) ? current.prompts.standards : [])
          .filter(item => item && item.id !== id)
        if (!current.prompts.standards.length) delete current.prompts.standards
        current.prompts.deletedDefaults = (Array.isArray(current.prompts.deletedDefaults) ? current.prompts.deletedDefaults : [])
          .filter(item => item !== id)
        if (!current.prompts.deletedDefaults.length) delete current.prompts.deletedDefaults
      } else {
        throw new Error('只有内置场景标准可以恢复默认')
      }
    } else if (id) {
      let list = Array.isArray(current.prompts.standards) ? current.prompts.standards : []
      const existing = list.find(item => item && item.id === id)
      const builtin = DEFAULT_STANDARDS.find(item => item.id === id)
      const customScenario = DEFAULT_SCENARIOS[input.scenario] ? String(input.scenario) : (existing?.scenario || 'all')
      if (!name) throw new Error('请填写标准名称')
      if (builtin) {
        current.prompts.deletedDefaults = (Array.isArray(current.prompts.deletedDefaults) ? current.prompts.deletedDefaults : [])
          .filter(item => item !== id)
        if (!current.prompts.deletedDefaults.length) delete current.prompts.deletedDefaults
      }
      if (builtin && value === builtin.value) {
        list = list.filter(item => item && item.id !== id)
      } else if (existing) {
        existing.name = name
        existing.value = value
        if (existing.scenario !== 'all') existing.scenario = customScenario
      } else {
        list.push({ id, scenario: builtin ? builtin.scenario : customScenario, name, value })
      }
      if (list.length) current.prompts.standards = list
      else delete current.prompts.standards
    } else {
      if (!name) throw new Error('请填写标准名称')
      const list = Array.isArray(current.prompts.standards) ? current.prompts.standards : []
      list.push({
        id: `std_${Date.now().toString(36)}`,
        scenario: DEFAULT_SCENARIOS[input.scenario] ? String(input.scenario) : 'all',
        name,
        value,
      })
      current.prompts.standards = list
    }
  }
  writeRawConfig(current)
  return publicAiConfig()
}

export function restoreDefaultStandards() {
  const current = readRawConfig()
  current.prompts = current.prompts && typeof current.prompts === 'object' ? current.prompts : {}
  delete current.prompts.deletedDefaults
  const builtinIds = new Set(DEFAULT_STANDARDS.map(item => item.id))
  current.prompts.standards = (Array.isArray(current.prompts.standards) ? current.prompts.standards : [])
    .filter(item => item && !builtinIds.has(item.id))
  if (!current.prompts.standards.length) delete current.prompts.standards
  writeRawConfig(current)
  return publicAiConfig()
}

export function setScenarioDefaultStandard(input = {}) {
  const scenario = String(input.scenario || '').trim()
  const standardId = String(input.standardId || '').trim()
  if (!DEFAULT_SCENARIOS[scenario]) throw new Error('未知分析场景')
  const current = readRawConfig()
  const settings = resolvePromptSettings(current.prompts || {})
  if (!standardId || !settings.standards.some(item => (
    item.id === standardId && (item.scenario === scenario || item.scenario === 'all')
  ))) throw new Error('找不到这个场景可用的分析标准')
  current.prompts = current.prompts && typeof current.prompts === 'object' ? current.prompts : {}
  current.prompts.scenarioDefaults = current.prompts.scenarioDefaults && typeof current.prompts.scenarioDefaults === 'object'
    ? current.prompts.scenarioDefaults
    : {}
  current.prompts.scenarioDefaults[scenario] = standardId
  writeRawConfig(current)
  return publicAiConfig()
}

export function saveAiPromptTemplate(input = {}) {
  const current = readRawConfig()
  const scenario = String(input.scenario || '').trim()
  const name = String(input.name || '').trim()
  const prompt = String(input.prompt || '').trim()
  if (!DEFAULT_SCENARIOS[scenario]) throw new Error('只能给六种内置场景保存模板')
  if (!name || !prompt) throw new Error('请填写模板名称和提示词')
  current.prompts = current.prompts && typeof current.prompts === 'object' ? current.prompts : {}
  current.prompts.templates = current.prompts.templates && typeof current.prompts.templates === 'object' ? current.prompts.templates : {}
  const list = Array.isArray(current.prompts.templates[scenario]) ? current.prompts.templates[scenario] : []
  const id = String(input.id || '').trim()
  if (id === 'default') throw new Error('默认提示词大纲不能修改，请新建自定义大纲')
  if (id) {
    const existing = list.find(item => item && item.id === id)
    if (!existing) throw new Error('找不到这个模板')
    existing.name = name
    existing.prompt = prompt
  } else {
    list.push({ id: `tpl_${Date.now().toString(36)}`, name, prompt })
  }
  current.prompts.templates[scenario] = list
  writeRawConfig(current)
  return publicAiConfig()
}

export function deleteAiPromptTemplate(input = {}) {
  const current = readRawConfig()
  const scenario = String(input.scenario || '').trim()
  const id = String(input.id || '').trim()
  if (id === 'default') throw new Error('默认提示词大纲不能删除')
  if (!current.prompts?.templates?.[scenario] || !id) return publicAiConfig()
  const list = current.prompts.templates[scenario].filter(item => item && item.id !== id)
  if (list.length) current.prompts.templates[scenario] = list
  else delete current.prompts.templates[scenario]
  if (!current.prompts.templates || !Object.keys(current.prompts.templates).length) delete current.prompts.templates
  if (!current.prompts.globalStandards && !Object.keys(current.prompts.scenarios || {}).length && !current.prompts.templates && !(current.prompts.standards || []).length && !Object.keys(current.prompts.scenarioDefaults || {}).length && !(current.prompts.deletedDefaults || []).length) delete current.prompts
  writeRawConfig(current)
  return publicAiConfig()
}

export function deleteDefaultPromptOutline(input = {}) {
  const scenario = String(input.scenario || '').trim()
  if (!DEFAULT_SCENARIOS[scenario]) throw new Error('未知分析场景')
  throw new Error('默认提示词大纲不能删除')
}

export function restoreDefaultPromptOutline(input = {}) {
  const scenario = String(input.scenario || '').trim()
  if (!DEFAULT_SCENARIOS[scenario]) throw new Error('未知分析场景')
  const current = readRawConfig()
  if (current.prompts?.scenarios?.[scenario] && typeof current.prompts.scenarios[scenario] === 'object') {
    delete current.prompts.scenarios[scenario].defaultOutlineDeleted
    delete current.prompts.scenarios[scenario].prompt
    if (!Object.keys(current.prompts.scenarios[scenario]).length) delete current.prompts.scenarios[scenario]
    if (!Object.keys(current.prompts.scenarios).length) delete current.prompts.scenarios
  }
  writeRawConfig(current)
  return publicAiConfig()
}

export function resetAiPrompts() {
  const current = readRawConfig()
  delete current.prompts
  writeRawConfig(current)
  return publicAiConfig()
}

export async function testAiConfig(configId = '', draft = {}) {
  const saved = configId ? aiConfig(configId) : null
  const hasDraft = (key) => draft && Object.prototype.hasOwnProperty.call(draft, key)
  const baseUrlRaw = hasDraft('baseUrl') ? draft.baseUrl : saved?.baseUrl || ''
  const modelRaw = hasDraft('model') ? draft.model : saved?.model || ''
  const apiKey = String(draft?.apiKey || '').trim() || saved?.apiKey || ''
  if (!String(baseUrlRaw || '').trim() || !String(modelRaw || '').trim()) {
    throw new Error('请先填写 API 地址和模型名')
  }
  const baseUrl = cleanBaseUrl(baseUrlRaw)
  const model = String(modelRaw).trim()
  if (!apiKey) throw new Error('请填写 API Key')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  let response
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '回复 OK' }],
        max_tokens: 8,
        temperature: 0,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    throw new Error(formatModelNetworkError(error, { timeoutSeconds: 30 }))
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(formatModelHttpError(response.status, detail))
  }
  let body
  try {
    body = await response.json()
  } catch {
    throw new Error(formatModelInvalidResponse(response.status))
  }
  if (body?.error) throw new Error(formatModelPayloadError(body, response.status))
  if (!Array.isArray(body?.choices)) throw new Error(formatModelInvalidResponse(response.status))
  return {
    ok: true,
    model,
    reply: String(body.choices?.[0]?.message?.content || '').slice(0, 40),
  }
}

export function getAccountAiAuditSummary(ownerId) {
  const id = String(ownerId || '').trim()
  if (!id) return { available: false, configs: [], activeConfigId: '', prompts: null }
  const file = ownerSettingsFile(id)
  let raw = {}
  try {
    if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8')) || {}
  } catch {
    raw = {}
  }
  const savedConfigs = Array.isArray(raw.configs) ? raw.configs : []
  const configs = savedConfigs.map(item => ({
    id: String(item.id || ''),
    name: String(item.name || '未命名配置'),
    baseUrl: String(item.baseUrl || ''),
    model: String(item.model || ''),
    hasKey: Boolean(item.apiKey),
  }))
  if (!configs.length && (raw.baseUrl || raw.model)) {
    configs.push({ id: 'default', name: '默认配置', baseUrl: String(raw.baseUrl || ''), model: String(raw.model || ''), hasKey: Boolean(raw.apiKey) })
  }
  let prompts = null
  try { prompts = resolvePromptSettings(raw.prompts || {}) } catch { prompts = null }
  return {
    available: fs.existsSync(file),
    configs,
    activeConfigId: String(raw.activeConfigId || configs[0]?.id || ''),
    prompts,
  }
}