import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_GLOBAL_STANDARDS, DEFAULT_SCENARIOS, resolvePromptSettings } from './analysis-prompts.js'

function settingsFile() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return process.env.CUOTI_AI_SETTINGS_FILE || path.join(home, 'ai-settings.json')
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

function readFileConfig() {
  const value = readRawConfig()
  return {
    baseUrl: String(value.baseUrl || '').trim(),
    apiKey: String(value.apiKey || '').trim(),
    model: String(value.model || '').trim(),
    prompts: value.prompts && typeof value.prompts === 'object' ? value.prompts : null,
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

export function promptSettings() {
  return resolvePromptSettings(readFileConfig().prompts || {})
}

export function aiConfig() {
  const fromFile = readFileConfig()
  const fromEnv = envConfig()
  const baseUrl = fromFile.baseUrl || fromEnv.baseUrl
  const apiKey = fromFile.apiKey || fromEnv.apiKey
  const model = fromFile.model || fromEnv.model
  return {
    baseUrl,
    apiKey,
    model,
    enabled: Boolean(baseUrl && apiKey && model),
    source: fromFile.baseUrl || fromFile.apiKey || fromFile.model ? 'file' : (fromEnv.baseUrl || fromEnv.apiKey || fromEnv.model ? 'env' : 'none'),
    hasKey: Boolean(apiKey),
  }
}

export function publicAiConfig() {
  const value = aiConfig()
  return {
    baseUrl: value.baseUrl,
    model: value.model,
    enabled: value.enabled,
    source: value.source,
    hasKey: value.hasKey,
    prompts: promptSettings(),
  }
}

function cleanBaseUrl(value) {
  const text = String(value || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s]+$/i.test(text)) throw new Error('API 地址必须以 http:// 或 https:// 开头')
  return text
}

export function saveAiConfig(input) {
  const currentRaw = readRawConfig()
  if (input && input.clear) {
    const file = settingsFile()
    if (currentRaw.prompts && typeof currentRaw.prompts === 'object') writeRawConfig({ prompts: currentRaw.prompts })
    else if (fs.existsSync(file)) fs.rmSync(file, { force: true })
    return publicAiConfig()
  }
  const current = aiConfig()
  const baseUrl = cleanBaseUrl(input.baseUrl)
  const model = String(input.model || '').trim()
  const apiKey = String(input.apiKey || '').trim() || current.apiKey
  if (!model) throw new Error('请填写模型名')
  if (!apiKey) throw new Error('请填写 API Key')
  const next = { baseUrl, model, apiKey }
  if (currentRaw.prompts && typeof currentRaw.prompts === 'object') next.prompts = currentRaw.prompts
  writeRawConfig(next)
  return publicAiConfig()
}

export function saveAiPromptSettings(input = {}) {
  const current = readRawConfig()
  if (input.reset) {
    delete current.prompts
    writeRawConfig(current)
    return publicAiConfig()
  }
  const initial = resolvePromptSettings({})
  const globalValue = typeof input.globalStandards === 'string' ? input.globalStandards : initial.globalStandards.value
  const existingTemplates = current.prompts?.templates && typeof current.prompts.templates === 'object'
    ? current.prompts.templates
    : {}
  const prompts = {
    globalStandards: globalValue !== DEFAULT_GLOBAL_STANDARDS ? globalValue : '',
    scenarios: {},
    templates: existingTemplates,
  }
  const inputScenarios = input.scenarios && typeof input.scenarios === 'object' ? input.scenarios : {}
  for (const [id, definition] of Object.entries(DEFAULT_SCENARIOS)) {
    const value = inputScenarios[id]?.prompt
    if (typeof value === 'string' && value !== definition.defaultPrompt) {
      prompts.scenarios[id] = { prompt: value }
    }
  }
  const hasTemplates = Object.values(existingTemplates).some(list => Array.isArray(list) && list.length)
  // Keep only meaningful prompt changes, so loading a default config stays clean.
  if (!prompts.globalStandards && !Object.keys(prompts.scenarios).length && !hasTemplates) {
    delete current.prompts
  } else {
    current.prompts = prompts
  }
  writeRawConfig(current)
  return publicAiConfig()
}

export function saveAiPromptTemplate(input = {}) {
  const current = readRawConfig()
  const scenario = String(input.scenario || '').trim()
  const name = String(input.name || '').trim()
  const prompt = String(input.prompt || '').trim()
  if (!DEFAULT_SCENARIOS[scenario]) throw new Error('只能给四种内置场景保存模板')
  if (!name || !prompt) throw new Error('请填写模板名称和提示词')
  current.prompts = current.prompts && typeof current.prompts === 'object' ? current.prompts : {}
  current.prompts.templates = current.prompts.templates && typeof current.prompts.templates === 'object' ? current.prompts.templates : {}
  const list = Array.isArray(current.prompts.templates[scenario]) ? current.prompts.templates[scenario] : []
  const id = `tpl_${Date.now().toString(36)}`
  list.push({ id, name, prompt })
  current.prompts.templates[scenario] = list
  writeRawConfig(current)
  return publicAiConfig()
}

export function deleteAiPromptTemplate(input = {}) {
  const current = readRawConfig()
  const scenario = String(input.scenario || '').trim()
  const id = String(input.id || '').trim()
  if (!current.prompts?.templates?.[scenario] || !id) return publicAiConfig()
  const list = current.prompts.templates[scenario].filter(item => item && item.id !== id)
  if (list.length) current.prompts.templates[scenario] = list
  else delete current.prompts.templates[scenario]
  if (!current.prompts.templates || !Object.keys(current.prompts.templates).length) delete current.prompts.templates
  if (!current.prompts.globalStandards && !Object.keys(current.prompts.scenarios || {}).length && !current.prompts.templates) delete current.prompts
  writeRawConfig(current)
  return publicAiConfig()
}

export function resetAiPrompts() {
  const current = readRawConfig()
  delete current.prompts
  writeRawConfig(current)
  return publicAiConfig()
}

export async function testAiConfig() {
  const value = aiConfig()
  if (!value.enabled) throw new Error('先填写并保存 AI 配置')
  const response = await fetch(`${value.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${value.apiKey}` },
    body: JSON.stringify({
      model: value.model,
      messages: [{ role: 'user', content: '回复 OK' }],
      max_tokens: 8,
      temperature: 0,
    }),
  })
  if (!response.ok) throw new Error(`连接失败：HTTP ${response.status}`)
  const body = await response.json().catch(() => ({}))
  return {
    ok: true,
    model: value.model,
    reply: String(body.choices?.[0]?.message?.content || '').slice(0, 40),
  }
}
