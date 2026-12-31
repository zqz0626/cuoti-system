import { describe, expect, it } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { applyImportDetails, enrichImportPreviewFromZip, readImportDetailEntries } from '../../web/src/lib/import-details'
import type { ImportPreviewData } from '../../web/src/lib/export-options'

/** 测试用最小 ZIP 生成器（只写本模块解析所需的字段）。 */
function buildZip(files: Record<string, string>, method: 0 | 8): ArrayBuffer {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8')
    const raw = Buffer.from(content, 'utf8')
    const data = method === 8 ? deflateRawSync(raw) : raw
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    chunks.push(local, nameBytes, data)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(raw.length, 24)
    cd.writeUInt16LE(nameBytes.length, 28)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBytes)
    offset += local.length + nameBytes.length + data.length
  }
  const cdBuffer = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(files).length, 8)
  eocd.writeUInt16LE(Object.keys(files).length, 10)
  eocd.writeUInt32LE(cdBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  const all = Buffer.concat([...chunks, cdBuffer, eocd])
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer
}

const preview: ImportPreviewData = {
  token: 'tok-1',
  fileName: 'pkg.zip',
  cards: [{ id: 'card-1', student: '张三', preview: '计算： 3 + 5 = ?' }],
  papers: [{ id: 'paper-1', title: '试卷', itemCount: 2, items: [] }],
  reports: [{ id: 'report-1', title: '学习报告' }],
  documents: [{ id: 'doc-1', title: '复习计划' }],
}

const files = {
  'cards.json': JSON.stringify([
    {
      question: '计算：(-3) + 5 = ?', answer: '2', analysis: '异号两数相加，取绝对值较大者的符号。',
      source: '期末试卷', notes: '注意符号', tags: ['有理数', '加法'], images: ['a.png'], body: '## 原题\n\n计算：(-3) + 5 = ?',
    },
  ]),
  'papers.json': JSON.stringify([
    {
      title: '试卷',
      items: [
        { question: '第一题：(-3) + 5 = ?', topic: '有理数', point: '加法', date: '2026-12-01' },
        { question: '第二题：2 - 7 = ?', topic: '有理数' },
      ],
    },
  ]),
  'reports.json': JSON.stringify([
    { data: { summary: '本月错题集中在方程。', period: { start: '2026-11-01', end: '2026-11-30' } } },
  ]),
  'documents.json': JSON.stringify([{ body: '每天复习 10 分钟错题，重点回顾符号规则。' }]),
}

describe('导入预览详情补全（纯前端解析 ZIP，不修改后端接口）', () => {
  it('从压缩 ZIP 读取 JSON 并按顺序补全题目、组卷、报告和文档详情', async () => {
    const zip = buildZip(files, 8)
    const entries = await readImportDetailEntries(zip)
    expect(entries.cards?.length).toBe(1)
    expect(entries.papers?.length).toBe(1)

    const enriched = applyImportDetails(preview, entries)
    // 题面保留负号和括号（不修改后端预览的截断文本）
    expect(enriched.cards?.[0].preview).toBe('计算：(-3) + 5 = ?')
    expect(enriched.cards?.[0].questionDetail).toBe('计算：(-3) + 5 = ?')
    expect(enriched.cards?.[0].answer).toBe('2')
    expect(enriched.cards?.[0].analysis).toContain('异号两数相加')
    expect(enriched.cards?.[0].source).toBe('期末试卷')
    expect(enriched.cards?.[0].notes).toBe('注意符号')
    expect(enriched.cards?.[0].tags).toEqual(['有理数', '加法'])
    expect(enriched.cards?.[0].imageCount).toBe(1)

    expect(enriched.papers?.[0].items?.length).toBe(2)
    expect(enriched.papers?.[0].items?.[0]).toMatchObject({
      question: '第一题：(-3) + 5 = ?', topic: '有理数', point: '加法', date: '2026-12-01',
    })
    expect(enriched.papers?.[0].items?.[1].question).toBe('第二题：2 - 7 = ?')

    expect(enriched.reports?.[0].summary).toBe('本月错题集中在方程。')
    expect(enriched.reports?.[0].period).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(enriched.documents?.[0].preview).toContain('每天复习 10 分钟错题')

    // 原预览对象不被修改
    expect(preview.cards?.[0].preview).toBe('计算： 3 + 5 = ?')
    expect(preview.cards?.[0].questionDetail).toBeUndefined()
  })

  it('也支持未压缩（stored）的条目；文件缺失时对应类型保持不变', async () => {
    const zip = buildZip({ 'cards.json': files['cards.json'] }, 0)
    const enriched = await enrichImportPreviewFromZip(zip, preview)
    expect(enriched.cards?.[0].answer).toBe('2')
    expect(enriched.papers).toEqual(preview.papers)
    expect(enriched.reports).toEqual(preview.reports)
    expect(enriched.documents).toEqual(preview.documents)
  })

  it('不是有效 ZIP 或解析异常时原样返回预览', async () => {
    const invalid = new Uint8Array([1, 2, 3]).buffer
    await expect(enrichImportPreviewFromZip(invalid, preview)).resolves.toBe(preview)
  })
})
