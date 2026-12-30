import test from 'node:test'
import assert from 'node:assert/strict'
import { createZip, readZip } from '../../lib/zip.js'
import { normalizeTags, MAX_TAG_LENGTH, MAX_TAGS } from '../../lib/tags.js'
import { normalizeSimilarItems, normalizeSimilarItem, similarDedupeKey } from '../../lib/similar.js'
import { DEFAULT_STANDARDS, DEFAULT_PROMPT_SCENARIO_IDS, resolvePromptSettings } from '../../lib/analysis-prompts.js'
import { isNonQuestionMarkdown } from '../../lib/cards.js'

test('ZIP 包：文本、二进制、中文路径和中文内容可往返读取', () => {
  const entries = [
    { name: 'students.json', data: Buffer.from('[{"name":"小明"}]', 'utf8') },
    { name: 'images/题目.png', data: Buffer.from([0, 1, 2, 3, 255]) },
    { name: '中文/说明.txt', data: Buffer.from('中文内容', 'utf8') },
  ]
  const zip = readZip(createZip(entries))
  assert.deepEqual([...zip.keys()], entries.map(entry => entry.name))
  for (const entry of entries) assert.deepEqual(zip.get(entry.name), entry.data)
})

test('标签：去重、去空、Unicode 截断到 7 个字、最多 20 个', () => {
  assert.deepEqual(normalizeTags(' a,b,,a，c  '), ['a', 'b', 'c'])
  assert.deepEqual(normalizeTags(['一二三四五六七八九十', ' abcdefgh ', 'abcdefg']), ['一二三四五六七', 'abcdefg'])
  assert.equal(normalizeTags(Array.from({ length: 30 }, (_, i) => `t${i + 1}`)).length, MAX_TAGS)
  assert.equal(MAX_TAG_LENGTH, 7)
})

test('同类型题规范化：清洗答案/解析/标签、保留关联错题与去重键', () => {
  const record = normalizeSimilarItem({
    question: ' 一道 变式题 ',
    answer: ' 答案 ',
    analysis: '解析',
    topic: '一元二次方程',
    point: '公式法',
    tags: [' 计算 ', '计算', '超长标签超过七个字'],
    relatedWrongIds: ['wrong-1', 'wrong-1', 'wrong-2'],
    steps: ['求根', { title: '代入', detail: '计算' }],
  }, { sourceId: 'wrong-1', source: { topic: '一元二次方程', difficulty: '难' } })
  assert.ok(record)
  assert.equal(record.type, 'similar')
  assert.equal(record.question, '一道 变式题')
  assert.equal(record.answer, '答案')
  assert.equal(record.difficulty, '难')
  assert.deepEqual(record.tags, ['计算', '超长标签超过七'])
  assert.deepEqual(record.relatedWrongIds.sort(), ['wrong-1', 'wrong-2'])
  assert.ok(record.dedupeKey)
  assert.equal(record.dedupeKey, similarDedupeKey(record))
  assert.match(record.analysis, /1\. 求根/)
  assert.match(record.analysis, /2\. \*\*代入\*\*：计算/)
  assert.equal(normalizeSimilarItems({ items: [{ question: '' }, { question: '有效题' }] }).length, 1)
})

test('AI 提示词：场景 ID 冻结且默认标准只读可用', () => {
  assert.deepEqual(DEFAULT_PROMPT_SCENARIO_IDS, ['intake', 'single_question', 'student_profile', 'report', 'similar_question', 'similar_analysis'])
  const defaultIds = DEFAULT_STANDARDS.map(item => item.id)
  assert.deepEqual(defaultIds, ['std_intake', 'std_question', 'std_profile', 'std_report', 'std_similar', 'std_similar_analysis'])
  const resolved = resolvePromptSettings({})
  assert.ok(resolved?.scenarios)
  assert.ok(resolved?.standards)
})

test('非题卡 Markdown 识别：周报/重组卷不应进入题卡列表', () => {
  assert.equal(isNonQuestionMarkdown('周报_2026-12-01.md'), true)
  assert.equal(isNonQuestionMarkdown('重组卷_期中.md'), true)
  assert.equal(isNonQuestionMarkdown('my-note.txt'), false)
})
