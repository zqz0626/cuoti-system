import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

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

function readFileConfig() {
  try {
    const file = settingsFile()
    if (!fs.existsSync(file)) return {}
    const value = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {
      baseUrl: String(value.baseUrl || '').trim(),
      apiKey: String(value.apiKey || '').trim(),
      model: String(value.model || '').trim(),
    }
  } catch {
    return {}
  }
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
  }
}

function cleanBaseUrl(value) {
  const text = String(value || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s]+$/i.test(text)) throw new Error('API 地址必须以 http:// 或 https:// 开头')
  return text
}

export function saveAiConfig(input) {
  if (input && input.clear) {
    const file = settingsFile()
    if (fs.existsSync(file)) fs.rmSync(file, { force: true })
    return publicAiConfig()
  }
  const current = aiConfig()
  const baseUrl = cleanBaseUrl(input.baseUrl)
  const model = String(input.model || '').trim()
  const apiKey = String(input.apiKey || '').trim() || current.apiKey
  if (!model) throw new Error('请填写模型名')
  if (!apiKey) throw new Error('请填写 API Key')
  const file = settingsFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify({ baseUrl, model, apiKey }, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temp, file)
  try { fs.chmodSync(file, 0o600) } catch {}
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
