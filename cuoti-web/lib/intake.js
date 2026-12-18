import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { aiConfig, promptSettings } from './ai-config.js'
import { buildIntakePrompt } from './analysis-prompts.js'
import { normalizeTags } from './tags.js'
import {
  formatModelEmptyResponse,
  formatModelHttpError,
  formatModelInvalidJson,
  formatModelInvalidResponse,
  formatModelNetworkError,
  formatModelPayloadError,
  formatModelTimeoutError,
} from './model-errors.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TAXONOMY = JSON.parse(fs.readFileSync(path.join(HERE, 'taxonomy.json'), 'utf8'))

export function taxonomyData() {
  return {
    grades: TAXONOMY.grades || [],
    topics: (TAXONOMY.topics || []).map(topic => ({
      id: topic.id,
      name: topic.name,
      grade: topic.grade,
      points: topic.points || [],
      commonErrors: topic.common_errors || [],
    })),
    causes: [
      '计算失误',
      '审题偏差',
      '概念不清',
      '步骤不规范',
      '公式定理记错',
      '思路不会',
      '分类讨论遗漏',
      '数形结合不足',
      '知识迁移不足',
      '时间不够',
    ],
    difficulty: ['易', '中', '难'],
    statuses: ['已分析', '待分析', '拓展'],
    aiEnabled: aiConfig().enabled,
  }
}

function normalize(text) {
  return String(text || '').replace(/\s+/g, '')
}

function localAnalysis(payload) {
  const grade = payload.grade || ''
  const question = String(payload.question || '')
  const q = normalize(question)
  const topics = (TAXONOMY.topics || []).filter(topic => !grade || topic.grade === grade)
  let bestTopic = topics[0] || (TAXONOMY.topics || [])[0] || null
  let bestPoint = bestTopic?.points?.[0] || ''
  let bestScore = 0
  for (const topic of topics) {
    for (const point of topic.points || []) {
      const score = q.includes(normalize(point)) ? normalize(point).length : 0
      if (score > bestScore) {
        bestScore = score
        bestTopic = topic
        bestPoint = point
      }
    }
    for (const alias of [topic.name, ...(topic.aliases || [])]) {
      if (alias && q.includes(normalize(alias))) {
        const score = normalize(alias).length
        if (score > bestScore) {
          bestScore = score
          bestTopic = topic
          bestPoint = topic.points?.[0] || bestPoint
        }
      }
    }
  }
  const causeRules = [
    [/计算|乘方|去括号|移项|化简|代入|消元/, '计算失误'],
    [/审题|看错|条件|单位|范围/, '审题偏差'],
    [/证明|不会|辅助线|判定|构造/, '思路不会'],
    [/公式|定理|判别式|性质/, '公式定理记错'],
    [/分类|多种情况|讨论/, '分类讨论遗漏'],
    [/图像|图象|坐标|数形/, '数形结合不足'],
  ]
  const matched = causeRules.find(([pattern]) => pattern.test(question))
  const cause = matched ? matched[1] : '概念不清'
  const difficulty = /证明|综合|动点|最值|压轴/.test(question) ? '难' : /计算|直接|求值/.test(question) ? '易' : '中'
  return {
    mode: 'local',
    topic_id: bestTopic?.id || '',
    topic: bestTopic?.name || '',
    point: bestPoint,
    cause,
    difficulty,
    answer: payload.answer || '',
    analysis: payload.analysis || '',
    steps: [
      { title: '识别专题', detail: `按${grade || '当前'}年级和题目关键词，匹配到「${bestTopic?.name || '未分类'}」。` },
      { title: '判断错因', detail: `题目里出现了与「${cause}」相关的信号词。` },
    ],
    title: bestTopic?.name || '未分类',
  }
}

async function aiAnalysis(payload) {
  const config = aiConfig(payload.configId)
  const base = config.baseUrl.replace(/\/+$/, '')
  const key = config.apiKey
  const model = config.model
  if (!config.enabled) return null
  const topics = (TAXONOMY.topics || []).filter(topic => !payload.grade || topic.grade === payload.grade)
  const topicsText = topics.map(topic => `${topic.id}:${topic.name}(${topic.points.join('、')})`).join('；')
  const built = buildIntakePrompt({ ...payload, topicsText }, promptSettings(), payload.promptOverride, payload.standardId)
  const messageContent = [{ type: 'text', text: built.text }]
  for (const image of built.images) {
    messageContent.push({ type: 'text', text: `【图片：${image.role === 'student_answer' ? '学生错误答案图片' : '题目图片'}】` })
    messageContent.push({ type: 'image_url', image_url: { url: image.url } })
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120000)
  let response
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: built.system },
          { role: 'user', content: messageContent },
        ],
        temperature: built.temperature,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(formatModelTimeoutError(120))
    throw new Error(formatModelNetworkError(error))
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
  const content = String(body.choices?.[0]?.message?.content || '')
  if (!content.trim()) throw new Error(formatModelEmptyResponse())
  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
  const start = jsonText.indexOf('{')
  const end = jsonText.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error(formatModelInvalidJson())
  let parsed
  try {
    parsed = JSON.parse(jsonText.slice(start, end + 1))
  } catch {
    throw new Error(formatModelInvalidJson())
  }
  const topic = topics.find(item => item.id === parsed.topic_id) || topics.find(item => item.name === parsed.topic)
  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : []
  const steps = rawSteps.map((step, index) => {
    if (typeof step === 'string') return { title: `第 ${index + 1} 步`, detail: step }
    return { title: String(step.title || `第 ${index + 1} 步`), detail: String(step.detail || '') }
  }).filter(step => step.detail)
  return {
    mode: 'ai',
    question: parsed.question || '',
    topic_id: topic?.id || parsed.topic_id || '',
    topic: topic?.name || parsed.topic || '',
    point: parsed.point || topic?.points?.[0] || '',
    cause: parsed.cause || '概念不清',
    difficulty: ['易', '中', '难'].includes(parsed.difficulty) ? parsed.difficulty : '中',
    answer: parsed.answer || '',
    analysis: parsed.analysis || '',
    steps,
    confidence: parsed.confidence || '',
  }
}

export async function analyzeDraft(payload) {
  if (!payload.question && !payload.image) throw new Error('请填写原题，或上传一张题目图片')
  try {
    const ai = await aiAnalysis(payload)
    if (ai) return ai
  } catch (error) {
    if (!payload.question) throw new Error(`图片分析失败：${error.message || String(error)}`)
    return { ...localAnalysis(payload), aiError: error.message || String(error) }
  }
  if (!payload.question) throw new Error('图片分析需要配置多模态模型（CUOTI_AI_*）')
  return localAnalysis(payload)
}

function safeName(value) {
  return String(value || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '错题'
}

function yamlValue(value) {
  return String(value || '').replace(/\r?\n/g, ' ').replace(/"/g, "'").trim()
}

function imageExtension(dataUrl) {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.exec(dataUrl || '')
  if (!match) return ''
  return match[1].toLowerCase().replace('jpeg', 'jpg')
}

export function saveIntakeCard(root, payload) {
  const student = String(payload.student || '').trim()
  const question = String(payload.question || '').trim()
  if (!student) throw new Error('缺少学生')
  if (!question) throw new Error('缺少原题')
  const studentDir = path.join(root, student)
  if (!fs.existsSync(studentDir) || !fs.statSync(studentDir).isDirectory()) throw new Error(`找不到学生目录：${student}`)
  const date = new Date().toLocaleDateString('sv-SE')
  const dayDir = path.join(studentDir, date)
  fs.mkdirSync(dayDir, { recursive: true })
  const topic = String(payload.topic || payload.customTopic || '未分类').trim() || '未分类'
  const point = String(payload.point || '').trim()
  const cause = String(payload.cause || '待分析').trim() || '待分析'
  const tags = normalizeTags(payload.tags)
  const notes = String(payload.notes || '').trim()
  const base = `${safeName(topic)}_${date}`
  let seq = 1
  while (seq < 1000) {
    const name = `${base}_${String(seq).padStart(2, '0')}.md`
    if (!fs.existsSync(path.join(dayDir, name))) {
      let imageName = ''
      const ext = imageExtension(payload.image)
      if (ext) {
        const data = String(payload.image).split(',')[1] || ''
        const buffer = Buffer.from(data, 'base64')
        if (buffer.length > 8 * 1024 * 1024) throw new Error('图片太大，最大 8MB')
        imageName = `题图_${date}_${String(seq).padStart(2, '0')}.${ext}`
        fs.writeFileSync(path.join(dayDir, imageName), buffer)
      }
      const answer = String(payload.correctAnswer || payload.answer || '').trim()
      const analysis = String(payload.analysis || '').trim()
      const steps = Array.isArray(payload.steps)
        ? payload.steps.map((step, index) => {
            const title = String(step?.title || `第 ${index + 1} 步`)
            const detail = String(step?.detail || '')
            return detail ? `${index + 1}. **${title}**：${detail}` : ''
          }).filter(Boolean).join('\n')
        : ''
      const body = `> 这里只写关键步骤和检查点，不整篇复制解析。\n\n## 原题\n\n${question}${imageName ? `\n\n![题图](${imageName})` : ''}\n\n**我的答案：** ${String(payload.myAnswer || '').trim()}\n\n**正确答案：** ${answer}\n\n## 错因\n\n${cause}\n\n## 易错点\n\n- 先看清题目条件和范围\n- 每一步检查符号和依据\n\n## 解题过程\n\n**思路：** ${analysis || '先提取条件，再按对应知识点一步步处理。'}\n\n${steps ? `**分析过程：**\n\n${steps}\n\n` : ''}**答案：** ${answer}\n\n${notes ? `## 补充备注\n\n${notes}\n\n` : ''}## 总结\n\n- 识别信号：${point || topic}\n- 通法：先列条件，再计算，最后检验\n- 检查点：符合题目所有限制\n- 下次遇到：不要跳步，先写清依据\n`
      const source = yamlValue(payload.source || '手动录入')
      const tagLine = tags.length ? `[${tags.map(tag => JSON.stringify(yamlValue(tag))).join(', ')}]` : '[]'
      const frontmatter = `---\nstudent: ${student}\ngrade: ${yamlValue(payload.grade)}\ndate: ${date}\nrecorded_at: "${new Date().toISOString()}"\ntopic_id: ${yamlValue(payload.topic_id)}\ntopic: "${yamlValue(topic)}"\npoint: "${yamlValue(point)}"\ncause: "${yamlValue(cause)}"\ncause_2: \nsource: "${source}"\ndifficulty: ${['易', '中', '难'].includes(payload.difficulty) ? payload.difficulty : '中'}\nstatus: ${payload.status === '已分析' ? '已分析' : '待分析'}\ntags: ${tagLine}\nreview_count: 0\n---\n\n# ${topic} · ${date} · 第${seq}题\n\n${body}`
      fs.writeFileSync(path.join(dayDir, name), frontmatter, 'utf8')
      return {
        path: path.relative(root, path.join(dayDir, name)).split(path.sep).join('/'),
        image: imageName ? path.relative(root, path.join(dayDir, imageName)).split(path.sep).join('/') : '',
        date,
      }
    }
    seq += 1
  }
  throw new Error('同名题卡太多，无法生成文件名')
}
