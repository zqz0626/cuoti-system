import { aiConfig, promptSettings } from './ai-config.js'
import { buildAnalysisMessages, listScenarios as listPromptScenarios } from './analysis-prompts.js'

function parseJson(text) {
  const raw = String(text || '').trim()
  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error('模型没有返回 JSON')
  return JSON.parse(unfenced.slice(start, end + 1))
}

export function listScenarios() {
  return listPromptScenarios(promptSettings())
}

export async function runAnalysis(input = {}) {
  const config = aiConfig(input.configId)
  if (!config.enabled) throw new Error('还没有配置分析模型，请先在设置里填写 API 地址、模型和 Key')
  const built = buildAnalysisMessages(input, promptSettings(), input.promptOverride, input.standardId)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120000)
  let response
  try {
    response = await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        messages: built.messages,
        temperature: built.temperature,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('模型分析超时')
    throw new Error(`模型请求失败：${error.message || String(error)}`)
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`模型 HTTP ${response.status}${detail ? `：${detail.slice(0, 300)}` : ''}`)
  }
  const body = await response.json()
  const content = String(body.choices?.[0]?.message?.content || '')
  const data = parseJson(content)
  return {
    ok: true,
    scenario: built.scenario,
    mode: 'ai',
    model: config.model,
    data,
  }
}
