import { aiConfig, promptSettings } from './ai-config.js'
import { buildAnalysisMessages, listScenarios as listPromptScenarios } from './analysis-prompts.js'
import { createConcurrencyLimiter } from './concurrency.js'
import {
  formatModelEmptyResponse,
  formatModelHttpError,
  formatModelInvalidJson,
  formatModelInvalidResponse,
  formatModelNetworkError,
  formatModelPayloadError,
  formatModelTimeoutError,
} from './model-errors.js'

// 同时进行中的上游模型请求上限（按进程计）；排队不影响真正的请求超时计时
const modelLimiter = createConcurrencyLimiter({ max: Number(process.env.CUOTI_AI_CONCURRENCY) || 3 })

function parseJson(text) {
  const raw = String(text || '').trim()
  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = unfenced.indexOf('{')
  const end = unfenced.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error(formatModelInvalidJson())
  try {
    return JSON.parse(unfenced.slice(start, end + 1))
  } catch {
    throw new Error(formatModelInvalidJson())
  }
}

export function listScenarios() {
  return listPromptScenarios(promptSettings())
}

export async function runAnalysis(input = {}) {
  const config = aiConfig(input.configId)
  if (!config.enabled) throw new Error('还没有配置分析模型，请先在设置里填写 API 地址、模型和 Key')
  const built = buildAnalysisMessages(input, promptSettings(), input.promptOverride, input.standardId)
  const controller = new AbortController()
  let response
  try {
    response = await modelLimiter.run(async () => {
      const timer = setTimeout(() => controller.abort(), 120000)
      try {
        return await fetch(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
          body: JSON.stringify({
            model: config.model,
            messages: built.messages,
            temperature: built.temperature,
          }),
          signal: controller.signal,
        })
      } finally {
        clearTimeout(timer)
      }
    })
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(formatModelTimeoutError(120))
    throw new Error(formatModelNetworkError(error))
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
  const content = String(body.choices?.[0]?.message?.content || '')
  if (!content.trim()) throw new Error(formatModelEmptyResponse())
  const data = parseJson(content)
  return {
    ok: true,
    scenario: built.scenario,
    mode: 'ai',
    model: config.model,
    data,
  }
}
