import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
    aiEnabled: Boolean(process.env.CUOTI_AI_BASE_URL && process.env.CUOTI_AI_API_KEY && process.env.CUOTI_AI_MODEL),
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
    title: bestTopic?.name || '未分类',
  }
}

async function aiAnalysis(payload) {
  const base = String(process.env.CUOTI_AI_BASE_URL || '').replace(/\/+$/, '')
  const key = process.env.CUOTI_AI_API_KEY || ''
  const model = process.env.CUOTI_AI_MODEL || ''
  if (!base || !key || !model) return null
  const topics = (TAXONOMY.topics || []).filter(topic => !payload.grade || topic.grade === payload.grade)
  const prompt = `你是初中数学错题录入助手。只输出 JSON，不要 Markdown。\n学生年级：${payload.grade || ''}\n原题：${payload.question || ''}\n学生答案：${payload.answer || ''}\n来源：${payload.source || ''}\n可选专题：${topics.map(topic => `${topic.id}:${topic.name}(${topic.points.join('、')})`).join('；')}\n返回字段：topic_id, topic, point, cause, difficulty, answer, analysis。\ncause 只能从：计算失误、审题偏差、概念不清、步骤不规范、公式定理记错、思路不会、分类讨论遗漏、数形结合不足 中选。difficulty 只能是易/中/难。`
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
      response_format: { type: 'json_object' },
    }),
  })
  if (!response.ok) throw new Error(`AI HTTP ${response.status}`)
  const body = await response.json()
  const content = body.choices?.[0]?.message?.content || ''
  const parsed = JSON.parse(String(content).replace(/^```json\s*|```$/g, '').trim())
  const topic = topics.find(item => item.id === parsed.topic_id) || topics.find(item => item.name === parsed.topic)
  return {
    mode: 'ai',
    topic_id: topic?.id || parsed.topic_id || '',
    topic: topic?.name || parsed.topic || '',
    point: parsed.point || topic?.points?.[0] || '',
    cause: parsed.cause || '概念不清',
    difficulty: ['易', '中', '难'].includes(parsed.difficulty) ? parsed.difficulty : '中',
    answer: parsed.answer || '',
    analysis: parsed.analysis || '',
  }
}

export async function analyzeDraft(payload) {
  try {
    const ai = await aiAnalysis(payload)
    if (ai) return ai
  } catch (error) {
    return { ...localAnalysis(payload), aiError: error.message || String(error) }
  }
  return localAnalysis(payload)
}

function safeName(value) {
  return String(value || '').replace(/[\\/:*?"<>|]/g, '_').trim() || '错题'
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
  const topic = String(payload.topic || '未分类')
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
      const body = `> 这里只写关键步骤和检查点，不整篇复制解析。\n\n## 原题\n\n${question}${imageName ? `\n\n![题图](${imageName})` : ''}\n\n**我的答案：** ${String(payload.myAnswer || '').trim()}\n\n**正确答案：** ${answer}\n\n## 错因\n\n${String(payload.cause || '待分析')}\n\n## 易错点\n\n- 先看清题目条件和范围\n- 每一步检查符号和依据\n\n## 解题过程\n\n**思路：** ${analysis || '先提取条件，再按对应知识点一步步处理。'}\n\n**答案：** ${answer}\n\n## 总结\n\n- 识别信号：${String(payload.point || topic)}\n- 通法：先列条件，再计算，最后检验\n- 检查点：符合题目所有限制\n- 下次遇到：不要跳步，先写清依据\n`
      const source = String(payload.source || '手机录入').replace(/"/g, "'")
      const frontmatter = `---\nstudent: ${student}\ngrade: ${String(payload.grade || '')}\ndate: ${date}\nrecorded_at: "${new Date().toISOString()}"\ntopic_id: ${String(payload.topic_id || '')}\ntopic: ${topic}\npoint: ${String(payload.point || '')}\ncause: ${String(payload.cause || '待分析')}\ncause_2: \nsource: "${source}"\ndifficulty: ${['易', '中', '难'].includes(payload.difficulty) ? payload.difficulty : '中'}\nstatus: ${payload.status === '待分析' ? '待分析' : '已分析'}\nreview_count: 0\n---\n\n# ${topic} · ${date} · 第${seq}题\n\n${body}`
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
