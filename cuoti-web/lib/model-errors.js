/** Turn provider/network failures into actionable Chinese messages for the UI. */

const STATUS_MESSAGES = {
  400: '模型服务认为这次请求有问题。请检查模型名、接口地址和请求参数是否匹配当前配置。',
  401: '模型服务拒绝了登录凭证。请检查 API Key 是否正确、是否过期，或是否复制完整。',
  402: '模型账户余额不足或额度已用完。请充值、检查账户额度，或换一个可用的模型配置。',
  403: '模型服务拒绝了访问。请检查 API Key 是否有这个模型的权限，以及模型名和接口地址是否正确。',
  404: '找不到模型接口或模型。请检查 API 地址是否写对（兼容 OpenAI 的地址通常以 /v1 结尾），以及模型名是否存在。',
  405: '模型接口不接受当前的请求方式。请检查 API 地址是否填成了网页地址。',
  408: '模型服务响应超时。请稍后重试。',
  413: '请求内容太大。请减少图片数量，或缩短题目和提示词后再试。',
  422: '模型服务无法处理这次的请求参数。请检查模型名和接口配置。',
  429: '模型服务限制了调用。请稍等一会儿再试，并检查账户的调用频率和额度。',
}

const ISSUE_MESSAGES = {
  auth: '模型服务的 API Key 无效、已过期，或没有通过认证。请到“AI 设置”重新填写正确的 API Key 后重试。',
  quota: '模型账户余额不足或调用额度已用完。请充值、检查账户额度，或换一个可用的模型配置。',
  rate: '请求太频繁，模型服务暂时限制了调用。请等一会儿再试；如果一直出现，请检查账户的并发或频率限制。',
  context: '题目或提示词太长了，超出了模型的上下文限制。请减少图片数量或缩短题目，或换一个支持更长上下文的模型。',
  image: '模型无法处理这张图片。请确认当前模型支持图片输入、图片没有损坏；也可以换支持视觉的模型，或改用文字题目。',
  policy: '模型服务拒绝了这次内容。请检查题目或图片是否包含不适合的内容，或调整提示词后再试。',
  model: '模型服务找不到这个模型或可用渠道。请检查模型名是否拼写正确，以及接口地址能否提供这个模型。',
  json: '模型返回的内容不是有效的结构化结果。请重试；如果反复出现，可以换一个更稳定的模型，并确认提示词要求只输出 JSON。',
}

function cleanText(value) {
  return String(value ?? '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim()
}

function truncate(value, limit) {
  const text = cleanText(value)
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

function redactSecrets(value) {
  return String(value ?? '')
    .replace(/\bsk-[A-Za-z0-9_-]{4,}\b/g, 'sk-***')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, 'Bearer ***')
    .replace(/((?:api[_-]?key|access[_-]?token|authorization)["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/=-]{8,}/gi, '$1***')
}

export function parseProviderError(value) {
  if (value && typeof value === 'object') {
    const error = value.error
    if (typeof error === 'string') {
      return { message: cleanText(error), code: cleanText(value.code || value.error_code || ''), type: cleanText(value.type || '') }
    }
    if (error && typeof error === 'object') {
      return {
        message: cleanText(error.message || error.msg || error.detail || (typeof error.error === 'string' ? error.error : '')),
        code: cleanText(error.code || error.type || value.code || ''),
        type: cleanText(error.type || ''),
      }
    }
    return { message: cleanText(value.message || value.msg || value.detail || ''), code: cleanText(value.code || ''), type: cleanText(value.type || '') }
  }
  const text = String(value ?? '').trim()
  if (!text) return { message: '', code: '', type: '' }
  try { return parseProviderError(JSON.parse(text)) } catch {}
  for (const line of text.split(/\r?\n/)) {
    const candidate = line.trim().replace(/^data:\s*/i, '')
    if (!/^[\[{]/.test(candidate)) continue
    try { return parseProviderError(JSON.parse(candidate)) } catch {}
  }
  const plain = text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
  return { message: cleanText(plain).slice(0, 500), code: '', type: '' }
}

function classifyProviderIssue(provider) {
  const text = `${provider.message} ${provider.code} ${provider.type}`.toLowerCase()
  if (/invalid[_ -]?api[_ -]?key|incorrect api key|api key.*(?:invalid|missing|incorrect|not found|empty)|unauthorized|authentication|invalid token|token.*(?:expired|invalid)|expired.*token|未提供.*(?:令牌|token)|令牌.*(?:无效|过期|缺失|错误)|密钥.*(?:无效|过期|错误|缺失)|认证失败/.test(text)) return 'auth'
  if (/insufficient[_ -]?quota|quota|billing|credit|balance|payment|余额不足|额度.*(?:不足|用尽|用完|超)|欠费|请充值|超过.*额度/.test(text)) return 'quota'
  if (/rate[_ -]?limit|too many requests|请求.*(?:频繁|过多)|调用频率|频率限制|限流/.test(text)) return 'rate'
  if (/context[_ -]?length|maximum context|too many tokens|token limit|上下文.*(?:超|长|限制)|内容.*过长|input.*too long/.test(text)) return 'context'
  if (/\bimage|\bvision|multimodal|图片|图像|视觉/.test(text)) return 'image'
  if (/content[_ -]?policy|content[_ -]?filter|safety|moderation|high risk|敏感|违规内容|审核不通过|内容审核/.test(text)) return 'policy'
  if (/model.*(?:does not exist|not found|not exist|unknown|unavailable|not supported)|unknown model|no available.*(?:model|channel)|无可用渠道|模型.*(?:不存在|未找到|不可用|不支持|错误)|找不到.*模型/.test(text)) return 'model'
  if (/\bjson\b|结构化|parse.*(?:error|fail)|解析失败/.test(text)) return 'json'
  return ''
}

export function formatModelHttpError(status, rawBody) {
  const statusNo = Number(status) || 0
  const provider = parseProviderError(rawBody)
  const issue = classifyProviderIssue(provider)
  const fallback = statusNo >= 500
    ? '模型服务暂时出错。请稍后重试，或换一个模型配置。'
    : statusNo >= 400
      ? '模型服务没有接受这次请求。请检查模型名、接口地址和参数设置。'
      : '模型服务返回了错误。'
  let base = (ISSUE_MESSAGES[issue] || STATUS_MESSAGES[statusNo] || fallback).replace(/。$/, '')
  const code = provider.code && provider.code.length <= 48 ? `，${provider.code}` : ''
  let message = statusNo ? `${base}（HTTP ${statusNo}${code}）` : `${base}。`
  if (!issue && provider.message) {
    message += `；服务返回：${truncate(redactSecrets(provider.message), 180)}`
  }
  return message
}

export function formatModelPayloadError(body, status = 200) {
  if (!body || typeof body !== 'object' || !body.error) return ''
  return formatModelHttpError(status, body)
}

export function formatModelNetworkError(error, options = {}) {
  if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') return formatModelTimeoutError(options.timeoutSeconds)
  const code = String(error?.cause?.code || error?.code || '')
  const message = String(error?.message || '')
  if (/ENOTFOUND|EAI_AGAIN/.test(code)) return '找不到模型服务的地址。请检查 API 地址是否写错，或网络/DNS 是否正常。'
  if (/ECONNREFUSED/.test(code)) return '模型服务拒绝了连接。请检查 API 地址和端口是否正确，并确认对应服务正在运行。'
  if (/CERT|SSL|TLS/i.test(code)) return '模型服务的 HTTPS 证书校验失败。请检查 API 地址和网络代理设置。'
  if (/ECONNRESET|ETIMEDOUT|UND_ERR|socket hang up/i.test(`${code} ${message}`)) {
    return '和模型服务的连接超时或被中断。请检查网络或代理后重试；如果经常出现，可能是模型服务暂时不稳定。'
  }
  return '无法连接到模型服务。请检查网络、代理和 API 地址后重试。'
}

export function formatModelTimeoutError(timeoutSeconds) {
  const seconds = Number(timeoutSeconds) || 0
  const within = seconds ? `在 ${seconds} 秒内没有响应` : '响应超时'
  return `模型服务${within}。请稍后重试；如果题目或图片较多，可以精简内容，或换一个更快的模型。`
}

export function formatModelInvalidResponse(status) {
  const code = Number(status) ? `（HTTP ${Number(status)}）` : ''
  return `模型接口返回了无法识别的响应${code}。请检查 API 地址是否填写正确（兼容 OpenAI 的地址通常以 /v1 结尾），或稍后重试。`
}

export function formatModelEmptyResponse() {
  return '模型没有返回任何内容。请稍后重试；如果一直为空，可以换一个模型配置，或检查服务商的接口是否兼容。'
}

export function formatModelInvalidJson() {
  return '模型返回的内容无法解析成所需的结构。请重试；如果反复出现，请换一个更稳定的模型，并检查提示词是否要求只输出 JSON、不要附加说明。'
}
